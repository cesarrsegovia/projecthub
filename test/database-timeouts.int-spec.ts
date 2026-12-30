import type { Server } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import { createApp } from '../src/app.setup.js';
import { TransactionRunner } from '../src/common/database/index.js';
import { captureStdout } from './support/capture-stdout.js';
import { DatabaseProxy } from './support/database-proxy.js';

const QUERY_TIMEOUT_MS = 1_000;
const POOL_SIZE = 10;

vi.mock('../src/common/database/database.timeouts.js', () => ({
  CONNECT_TIMEOUT_MS: 2_000,
  STARTUP_TIMEOUT_MS: 500,
  // Same order as the real ones: ping < statement < query <= idle.
  PING_TIMEOUT_MS: 250,
  STATEMENT_TIMEOUT_MS: 700,
  QUERY_TIMEOUT_MS: 1_000,
  IDLE_IN_TRANSACTION_TIMEOUT_MS: 1_500,
}));

describe('Database timeouts', () => {
  const originalEnv = { ...process.env };
  let proxy: DatabaseProxy;
  let app: INestApplication | undefined;
  let stdout: ReturnType<typeof captureStdout>;

  beforeEach(async () => {
    stdout = captureStdout();
    proxy = new DatabaseProxy(inject('databaseUrl'));
    await proxy.start();
    process.env['NODE_ENV'] = 'test';
    process.env['LOG_LEVEL'] = 'info';
    process.env['DATABASE_URL'] = proxy.url;
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    await proxy.stop();
    stdout.restore();
    process.env = { ...originalEnv };
  });

  async function start() {
    app = await createApp();
    await app.init();
    return {
      app,
      server: app.getHttpServer() as Server,
      dataSource: app.get(DataSource),
    };
  }

  async function fillPool(dataSource: DataSource): Promise<void> {
    await Promise.all(
      Array.from({ length: POOL_SIZE }, () =>
        dataSource.query('SELECT pg_sleep(0.2)'),
      ),
    );
    expect(proxy.openConnections).toBe(POOL_SIZE);
  }

  it('recovers on its own when every connection of the pool dies', async () => {
    const { server, dataSource } = await start();
    await fillPool(dataSource);

    proxy.freezeCurrent();
    const lost = Promise.allSettled(
      Array.from({ length: POOL_SIZE }, () => dataSource.query('SELECT 1')),
    );
    await request(server).get('/health/ready').expect(503);
    for (const result of await lost) {
      expect(result).toMatchObject({
        status: 'rejected',
        reason: { message: 'Query read timeout' },
      });
    }

    await request(server).get('/health/ready').expect(200);
    expect(await dataSource.query('SELECT 1 AS one')).toEqual([{ one: 1 }]);
  });

  it('ends a transaction without waiting again for the ROLLBACK', async () => {
    const { app, dataSource } = await start();
    const startedAt = performance.now();

    await expect(
      app.get(TransactionRunner).run(async (manager) => {
        await manager.query('SELECT 1');
        proxy.freezeCurrent();
        await manager.query('SELECT 2');
      }),
    ).rejects.toMatchObject({ message: 'Query read timeout' });

    expect(performance.now() - startedAt).toBeLessThan(QUERY_TIMEOUT_MS * 1.7);
    await vi.waitFor(() => {
      expect(proxy.openConnections).toBe(0);
    });
    expect(await dataSource.query('SELECT 1 AS one')).toEqual([{ one: 1 }]);
  });

  it('logs the readiness timeout and closes its connection without waiting for the general limit', async () => {
    const { server } = await start();

    proxy.freezeCurrent();
    await request(server).get('/health/ready').expect(503);

    const records = stdout.lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    expect(
      records.filter(
        (record) => record['msg'] === 'Database readiness check failed',
      ),
    ).toMatchObject([
      { context: 'DatabaseHealthIndicator', err: { type: 'Error' } },
    ]);
    await vi.waitFor(
      () => {
        expect(proxy.openConnections).toBe(0);
      },
      { timeout: QUERY_TIMEOUT_MS / 2 },
    );
    await request(server).get('/health/ready').expect(200);
  });

  it('closes at once, with nothing left open, while a query hangs', async () => {
    const { app: running, dataSource } = await start();
    proxy.freezeCurrent();
    const hanging = expect(dataSource.query('SELECT 1')).rejects.toThrow(
      'Connection terminated',
    );
    // Long enough for the query to be on its way.
    await setTimeout(50);

    const startedAt = performance.now();
    await running.close();
    app = undefined;

    await hanging;
    expect(performance.now() - startedAt).toBeLessThan(QUERY_TIMEOUT_MS / 2);
    await vi.waitFor(() => {
      expect(proxy.openConnections).toBe(0);
    });
  });

  it('gives up starting when the database logs in and then goes silent', async () => {
    proxy.freezeAfterLogin();
    const startedAt = performance.now();

    await expect(createApp()).rejects.toThrow(
      'Could not connect to the database (timeout expired)',
    );

    expect(performance.now() - startedAt).toBeLessThan(QUERY_TIMEOUT_MS);
    await vi.waitFor(
      () => {
        expect(proxy.openConnections).toBe(0);
      },
      { timeout: QUERY_TIMEOUT_MS * 2 },
    );
  });

  describe('enforced by PostgreSQL', () => {
    let otherSession: pg.Client;

    beforeEach(async () => {
      otherSession = new pg.Client({
        connectionString: inject('databaseUrl'),
        // Fails instead of hanging if the application never frees its locks.
        statement_timeout: 5_000,
      });
      await otherSession.connect();
      await otherSession.query(`
        CREATE TABLE test_stock (units int NOT NULL);
        INSERT INTO test_stock VALUES (10);
      `);
    });

    afterEach(async () => {
      await otherSession.query('ROLLBACK');
      await otherSession.query('DROP TABLE test_stock');
      await otherSession.end();
    });

    async function readUnits(): Promise<unknown> {
      const { rows } = await otherSession.query('SELECT units FROM test_stock');
      return rows;
    }

    it('cancels a blocked write, which is not saved later, and keeps the connection', async () => {
      const { dataSource } = await start();
      const readPid = (): Promise<unknown> =>
        dataSource.query('SELECT pg_backend_pid() AS pid');
      const pid = await readPid();
      await otherSession.query('BEGIN');
      await otherSession.query('SELECT * FROM test_stock FOR UPDATE');

      const [write] = await Promise.allSettled([
        dataSource.query('UPDATE test_stock SET units = 0'),
      ]);
      await otherSession.query('COMMIT');
      // Time for an abandoned write to go through once it is unblocked.
      await setTimeout(200);

      expect(await readUnits()).toEqual([{ units: 10 }]);
      expect(write).toMatchObject({
        status: 'rejected',
        reason: { code: '57014' },
      });
      expect(await readPid()).toEqual(pid);
    });

    it('ends an idle transaction and frees its locks without breaking the application', async () => {
      const { app, server } = await start();

      const [transaction] = await Promise.allSettled([
        app.get(TransactionRunner).run(async (manager) => {
          await manager.query('UPDATE test_stock SET units = 0');
          // Blocked until PostgreSQL ends the idle transaction.
          await otherSession.query('UPDATE test_stock SET units = units + 1');
        }),
      ]);

      expect(await readUnits()).toEqual([{ units: 11 }]);
      expect(transaction.status).toBe('rejected');
      await request(server).get('/health/ready').expect(200);
    });
  });
});
