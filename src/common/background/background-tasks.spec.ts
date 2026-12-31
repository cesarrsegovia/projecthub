import type { Logger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKGROUND_SHUTDOWN_TIMEOUT_MS } from './background.timeouts.js';
import { BackgroundTasks } from './background-tasks.service.js';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createLoggerMock() {
  const error = vi.fn();
  const warn = vi.fn();
  const logger = { error, warn } as unknown as Logger;
  return { logger, error, warn };
}

describe('BackgroundTasks', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts the task without making the caller wait', async () => {
    const { logger } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    const gate = createDeferred();
    let started = false;
    let finished = false;

    tasks.run('send-welcome', async () => {
      started = true;
      await gate.promise;
      finished = true;
    });

    expect(started).toBe(true);
    expect(finished).toBe(false);

    gate.resolve();
    await tasks.beforeApplicationShutdown();
    expect(finished).toBe(true);
  });

  it('catches and logs synchronous failures with task name and error object without throwing', () => {
    const { logger, error } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    const failure = new Error('sync boom');

    expect(() => {
      tasks.run('sync-job', () => {
        throw failure;
      });
    }).not.toThrow();

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      { task: 'sync-job', err: failure },
      'Background task failed',
      'BackgroundTasks',
    );
  });

  it('catches and logs asynchronous rejections without triggering unhandledRejection', async () => {
    const { logger, error } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    const failure = new Error('async boom');
    const gate = createDeferred();

    try {
      tasks.run('async-job', async () => {
        await gate.promise;
        throw failure;
      });

      gate.resolve();
      await tasks.beforeApplicationShutdown();
      // Give the event loop a tick to emit unhandledRejection if any escaped.
      await new Promise((resolve) => setImmediate(resolve));

      expect(unhandled).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        { task: 'async-job', err: failure },
        'Background task failed',
        'BackgroundTasks',
      );
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('waits for pending tasks (including tasks spawned during shutdown) before resolving', async () => {
    const { logger, warn } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    const first = createDeferred();
    const second = createDeferred();
    const order: string[] = [];

    tasks.run('first-task', async () => {
      await first.promise;
      order.push('first');
      tasks.run('chained-task', async () => {
        await second.promise;
        order.push('chained');
      });
    });

    let shutdownDone = false;
    const shutdownPromise = tasks.beforeApplicationShutdown().then(() => {
      shutdownDone = true;
    });

    await Promise.resolve();
    expect(shutdownDone).toBe(false);

    first.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(shutdownDone).toBe(false);

    second.resolve();
    await shutdownPromise;
    expect(shutdownDone).toBe(true);
    expect(order).toEqual(['first', 'chained']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stops waiting after the 10-second shutdown limit, logs a warning, and continues', async () => {
    vi.useFakeTimers();
    const { logger, warn } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    const hung = createDeferred();

    tasks.run('stuck-email', () => hung.promise);

    let shutdownDone = false;
    const shutdownPromise = tasks.beforeApplicationShutdown().then(() => {
      shutdownDone = true;
    });

    await vi.advanceTimersByTimeAsync(BACKGROUND_SHUTDOWN_TIMEOUT_MS - 1);
    expect(shutdownDone).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await shutdownPromise;

    expect(shutdownDone).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      { pendingTasks: ['stuck-email'], count: 1 },
      'Timed out waiting for background tasks during shutdown',
      'BackgroundTasks',
    );

    // Even if the hung task rejects later, it must not become unhandled.
    hung.reject(new Error('late failure'));
    await Promise.resolve();
  });

  it('waits again after the HTTP server closes, within the limit counted from the first wait', async () => {
    vi.useFakeTimers();
    const { logger, warn } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    await tasks.beforeApplicationShutdown();

    // The requests in progress take 4 seconds and add two tasks.
    await vi.advanceTimersByTimeAsync(4_000);
    const late = createDeferred();
    tasks.run('late-task', () => late.promise);
    tasks.run('stuck-late-task', () => createDeferred().promise);

    let shutdownDone = false;
    const shutdownPromise = tasks.onApplicationShutdown().then(() => {
      shutdownDone = true;
    });
    late.resolve();
    await vi.advanceTimersByTimeAsync(BACKGROUND_SHUTDOWN_TIMEOUT_MS - 4_001);
    expect(shutdownDone).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await shutdownPromise;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      { pendingTasks: ['stuck-late-task'], count: 1 },
      'Timed out waiting for background tasks during shutdown',
      'BackgroundTasks',
    );
  });

  it('does not wait again nor repeat the warning once the limit has passed', async () => {
    vi.useFakeTimers();
    const { logger, warn } = createLoggerMock();
    const tasks = new BackgroundTasks(logger);
    tasks.run('stuck-email', () => createDeferred().promise);

    const firstWait = tasks.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(BACKGROUND_SHUTDOWN_TIMEOUT_MS);
    await firstWait;
    await tasks.onApplicationShutdown();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
