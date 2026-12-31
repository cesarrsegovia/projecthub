import {
  Injectable,
  type BeforeApplicationShutdown,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { BACKGROUND_SHUTDOWN_TIMEOUT_MS } from './background.timeouts.js';

export type BackgroundTask = () => unknown;

interface PendingTask {
  name: string;
  promise: Promise<void>;
  reported: boolean;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

async function waitForAll(
  promises: readonly Promise<void>[],
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
  });
  const allDone = Promise.all(promises).then(() => true);
  try {
    return await Promise.race([allDone, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs work without making the caller wait, and waits for it at shutdown:
 *
 * 1. In `beforeApplicationShutdown`, for the tasks already running.
 * 2. In `onApplicationShutdown`, for those that the requests in progress added
 *    while the HTTP server was closing.
 *
 * Both share one limit of 10 seconds, counted from the first.
 *
 * The second wait ends before TypeORM closes the database because Nest shuts
 * down global modules, such as TypeORM's, after the others. So BackgroundModule
 * must not be global, nor may a global module inject `BackgroundTasks`.
 */
@Injectable()
export class BackgroundTasks
  implements BeforeApplicationShutdown, OnApplicationShutdown
{
  private readonly pending = new Set<PendingTask>();
  private shutdownDeadline: number | undefined;

  constructor(private readonly logger: Logger) {}

  run(name: string, task: BackgroundTask): void {
    let execution: Promise<unknown>;
    try {
      const result = task();
      if (!isPromiseLike(result)) {
        return;
      }
      execution = Promise.resolve(result);
    } catch (error: unknown) {
      this.logTaskFailure(name, error);
      return;
    }

    const entry: PendingTask = {
      name,
      promise: Promise.resolve(),
      reported: false,
    };
    this.pending.add(entry);

    entry.promise = execution
      .then(
        () => undefined,
        (error: unknown) => {
          this.logTaskFailure(name, error);
        },
      )
      .finally(() => {
        this.pending.delete(entry);
      });
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.waitForPending();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.waitForPending();
  }

  private async waitForPending(): Promise<void> {
    this.shutdownDeadline ??= Date.now() + BACKGROUND_SHUTDOWN_TIMEOUT_MS;

    while (this.pending.size > 0) {
      const remaining = this.shutdownDeadline - Date.now();
      if (remaining <= 0) {
        break;
      }
      const snapshot = Array.from(this.pending, (entry) => entry.promise);
      if (!(await waitForAll(snapshot, remaining))) {
        break;
      }
    }

    // The second wait does not repeat what the first one reported.
    const unreported = Array.from(this.pending).filter(
      (entry) => !entry.reported,
    );
    if (unreported.length > 0) {
      for (const entry of unreported) {
        entry.reported = true;
      }
      const pendingTasks = unreported.map((entry) => entry.name);
      this.logger.warn(
        { pendingTasks, count: pendingTasks.length },
        'Timed out waiting for background tasks during shutdown',
        BackgroundTasks.name,
      );
    }
  }

  private logTaskFailure(name: string, error: unknown): void {
    try {
      this.logger.error(
        { task: name, err: error },
        'Background task failed',
        BackgroundTasks.name,
      );
    } catch {
      // Logging a background failure must never surface as an unhandled error.
    }
  }
}
