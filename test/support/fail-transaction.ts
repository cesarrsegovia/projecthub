import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { TransactionRunner } from '../../src/common/database/index.js';

/**
 * The next transaction does all its work and then is rolled back, as when the
 * COMMIT fails.
 */
export function failNextTransaction(app: INestApplication): void {
  const transactions = app.get(TransactionRunner, { strict: false });
  const run = transactions.run.bind(transactions);
  vi.spyOn(transactions, 'run').mockImplementationOnce((work) =>
    run(async (manager) => {
      await work(manager);
      throw new Error('The transaction failed after its work');
    }),
  );
}
