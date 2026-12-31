import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { TransactionRunner } from '../../src/common/database/index.js';
import { PasswordHasher } from '../../src/modules/identity/application/password-hasher.js';

/**
 * `transactionsAfterHashing` has, for each password hashed or verified, how
 * many transactions had been opened by the time it finished.
 */
export function spyOnHashing(app: INestApplication) {
  const run = vi.spyOn(app.get(TransactionRunner, { strict: false }), 'run');
  const hasher = app.get(PasswordHasher, { strict: false });
  const hash = hasher.hash.bind(hasher);
  const verify = hasher.verify.bind(hasher);
  const transactionsAfterHashing: number[] = [];
  vi.spyOn(hasher, 'hash').mockImplementation(async (...args) => {
    const result = await hash(...args);
    transactionsAfterHashing.push(run.mock.calls.length);
    return result;
  });
  vi.spyOn(hasher, 'verify').mockImplementation(async (...args) => {
    const result = await verify(...args);
    transactionsAfterHashing.push(run.mock.calls.length);
    return result;
  });
  return { run, transactionsAfterHashing };
}
