import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

/**
 * The use case opens the transaction and passes `manager` to every service that
 * takes part in it, including those of other modules. It commits when `work`
 * resolves and rolls back when it rejects.
 *
 * - Every participant must use the `manager` it receives. An injected
 *   repository uses another connection: its changes are left out of the
 *   transaction and survive a rollback.
 * - Await the queries on `manager` one by one, never with `Promise.all`: they
 *   share a single connection, which runs one query at a time.
 * - It is always `READ COMMITTED`: after waiting for a lock, the next query sees
 *   what the other transaction saved.
 * - Do not call `run` inside another `run`. It opens an independent transaction
 *   on a second connection while the first one waits, and enough concurrent
 *   requests doing so exhaust the pool.
 * - To go on after a database error, wrap that step in `manager.transaction`,
 *   which uses a savepoint. Catching the error is not enough: PostgreSQL has
 *   already aborted the transaction and `run` rejects.
 * - A timeout during the COMMIT leaves the outcome unknown: `run` rejects, but
 *   the changes may have been saved.
 */
@Injectable()
export class TransactionRunner {
  constructor(private readonly dataSource: DataSource) {}

  run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      const result = await work(manager);
      // PostgreSQL answers COMMIT with a silent ROLLBACK in an aborted
      // transaction. Any other statement fails with 25P02.
      await manager.query('SELECT 1');
      return result;
    });
  }
}
