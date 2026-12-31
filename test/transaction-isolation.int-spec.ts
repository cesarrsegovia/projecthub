import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { TransactionRunner } from '../src/common/database/index.js';
import { useTestEnv } from './support/test-env.js';

describe('Transaction isolation', () => {
  // The connections of the application start with another default.
  useTestEnv({
    PGOPTIONS: '-c default_transaction_isolation=serializable',
  });

  let app: INestApplication;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('is READ COMMITTED whatever the default of the connection', async () => {
    const read = `SELECT current_setting('transaction_isolation') AS "level"`;
    expect(await app.get(DataSource).query(read)).toEqual([
      { level: 'serializable' },
    ]);
    expect(
      await app
        .get(TransactionRunner, { strict: false })
        .run((manager) => manager.query<unknown>(read)),
    ).toEqual([{ level: 'read committed' }]);
  });
});
