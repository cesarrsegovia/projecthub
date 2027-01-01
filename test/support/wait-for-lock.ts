import type { Response, Test } from 'supertest';
import type { DataSource } from 'typeorm';
import { vi } from 'vitest';

/** For `sendWhileHolding()`: every write in an organization waits for it. */
export const LOCK_ORGANIZATIONS = 'SELECT 1 FROM "organizations" FOR UPDATE';

/** Every write in a project, or in its tasks and comments, waits for it. */
export const LOCK_PROJECTS = 'SELECT 1 FROM "projects" FOR UPDATE';
/** Every write in a task that exists, or in its comments, waits for it. */
export const LOCK_TASKS = 'SELECT 1 FROM "tasks" FOR UPDATE';

/** Resolves when `count` connections are waiting for locks held by others. */
export async function waitForLock(
  dataSource: DataSource,
  count = 1,
): Promise<void> {
  await vi.waitFor(
    async () => {
      const waiting = await dataSource.query<unknown[]>(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (waiting.length < count) {
        throw new Error(
          `${waiting.length} connections are waiting for a lock, not ${count}`,
        );
      }
    },
    { timeout: 10_000, interval: 20 },
  );
}

/**
 * Runs `lock` in another transaction, sends the requests, and commits its
 * `changes` once all of them are waiting. Each request is sent when the
 * previous one is already in the queue, so they get the lock in that order.
 */
export async function sendWhileHolding(
  dataSource: DataSource,
  lock: string,
  changes: readonly string[],
  ...calls: Array<() => Test>
): Promise<Response[]> {
  const other = dataSource.createQueryRunner();
  await other.startTransaction();
  try {
    await other.query(lock);
    const responses: Array<Promise<Response>> = [];
    for (const call of calls) {
      responses.push(call().then((response) => response));
      await waitForLock(dataSource, responses.length);
    }
    for (const statement of changes) {
      await other.query(statement);
    }
    await other.commitTransaction();
    return await Promise.all(responses);
  } finally {
    if (other.isTransactionActive) {
      await other.rollbackTransaction();
    }
    await other.release();
  }
}

/** `sendWhileHolding()` the lock of the users. */
export function sendDuringLock(
  dataSource: DataSource,
  changes: readonly string[],
  ...calls: Array<() => Test>
): Promise<Response[]> {
  return sendWhileHolding(
    dataSource,
    'SELECT 1 FROM "users" FOR UPDATE',
    changes,
    ...calls,
  );
}
