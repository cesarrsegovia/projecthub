import type { Response, Test } from 'supertest';
import type { DataSource } from 'typeorm';
import { vi } from 'vitest';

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
 * Sends the requests while another transaction holds the users, and commits its
 * `changes` once all of them are waiting.
 */
export async function sendDuringLock(
  dataSource: DataSource,
  changes: readonly string[],
  ...calls: Array<() => Test>
): Promise<Response[]> {
  const other = dataSource.createQueryRunner();
  await other.startTransaction();
  try {
    await other.query('SELECT 1 FROM "users" FOR UPDATE');
    const responses = calls.map((call) => call().then((response) => response));
    await waitForLock(dataSource, calls.length);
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
