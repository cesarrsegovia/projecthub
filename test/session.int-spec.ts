import type { INestApplication } from '@nestjs/common';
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
import { DatabaseProxy } from './support/database-proxy.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import { useTestEnv } from './support/test-env.js';
import { waitForLock } from './support/wait-for-lock.js';

const DAY = 24 * 60 * 60;

describe('Session', () => {
  useTestEnv();

  let proxy: DatabaseProxy;
  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let token: string;

  beforeEach(async () => {
    proxy = new DatabaseProxy(inject('databaseUrl'));
    await proxy.start();
    process.env['DATABASE_URL'] = proxy.url;
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    token = await client.register();
  });

  afterEach(async () => {
    await proxy.stop();
    await app.close();
  });

  async function setDates(created: string, expires: string): Promise<void> {
    await dataSource.query(
      `UPDATE "sessions" SET
         "created_at" = now() + $1::interval,
         "expires_at" = now() + $2::interval`,
      [created, expires],
    );
  }

  /** Seconds until the only session expires. */
  async function readTimeLeft(): Promise<number> {
    const [row] = await dataSource.query<[{ left: number }]>(
      `SELECT EXTRACT(EPOCH FROM "expires_at" - now())::float8 AS "left" FROM "sessions"`,
    );
    return row.left;
  }

  async function expectUnauthenticated(call: request.Test): Promise<void> {
    const response = await call;
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
    });
  }

  it('lasts 7 days from the start', async () => {
    const left = await readTimeLeft();
    expect(left).toBeGreaterThan(7 * DAY - 60);
    expect(left).toBeLessThanOrEqual(7 * DAY);
  });

  it.each([
    ['without use', '-8 days', '-1 second'],
    ['30 days after it was created', '-30 days', '1 day'],
  ])('expires %s', async (_case, created, expires) => {
    await setDates(created, expires);
    const before = await dataSource.query<unknown>('SELECT * FROM "sessions"');

    await expectUnauthenticated(client.me(token));
    expect(await dataSource.query('SELECT * FROM "sessions"')).toEqual(before);
  });

  it.each([
    ['extends it to 7 days', '-10 days', '5 days', 7 * DAY],
    ['does not go beyond 30 days in all', '-27 days', '1 day', 3 * DAY],
    ['does not write to gain a day or less', '-1 day', '145 hours', 145 * 3600],
    ['does not shorten it at the end', '-29 days', '1 day', DAY],
  ])('when used, %s', async (_case, created, expires, expected) => {
    await setDates(created, expires);

    await client.me(token).expect(200);

    const left = await readTimeLeft();
    expect(left).toBeGreaterThan(expected - 60);
    expect(left).toBeLessThanOrEqual(expected);
  });

  it.each([
    ['revoked', `"revoked_at" = now()`, '5 days'],
    ['expired', `"expires_at" = now() - interval '1 hour'`, '-1 hour'],
  ])(
    'does not revive a session %s during the renewal',
    async (_case, change, expires) => {
      await setDates('-10 days', '5 days');
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(`UPDATE "sessions" SET ${change}`);
        const call = client.me(token).then((response) => response);
        await waitForLock(dataSource);
        await other.commitTransaction();
        await call;
      } finally {
        await other.release();
      }

      expect(await readTimeLeft()).toBeLessThanOrEqual(
        expires === '5 days' ? 5 * DAY : -3600,
      );
      await expectUnauthenticated(client.me(token));
    },
  );

  it('stops working as soon as the account is not active', async () => {
    await dataSource.query(`UPDATE "users" SET "status" = 'DISABLED'`);
    await expectUnauthenticated(client.me(token));
    await expectUnauthenticated(client.post('/auth/logout', {}, token));
  });

  it('is resolved with a single query', async () => {
    const query = vi.spyOn(dataSource, 'query');
    await client.post('/auth/logout', {}, token).expect(204);
    // The session and its revocation.
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('answers 401 to a missing, repeated or malformed cookie', async () => {
    const valid = `${SESSION_COOKIE}=${token}`;
    await expectUnauthenticated(request(client.server).get('/me'));
    for (const cookie of [
      '',
      ';;=;',
      SESSION_COOKIE,
      `${SESSION_COOKIE}=`,
      `${valid}; ${valid}`,
      `${valid}; ${SESSION_COOKIE}=`,
      `${valid}x`,
      `"${valid}"`,
      `${SESSION_COOKIE}="${token}"`,
      `${SESSION_COOKIE}=%E0%A4%A`,
      `${SESSION_COOKIE}=${'A'.repeat(43)}`,
      `__Host-${valid}`,
    ]) {
      await expectUnauthenticated(
        request(client.server).get('/me').set('Cookie', cookie),
      );
    }

    await request(client.server)
      .get('/me')
      .set('Cookie', `theme=dark; ${valid}; locale=es`)
      .expect(200);
  });

  it('answers 500, not 401, when the database fails', async () => {
    await proxy.stop();
    const response = await client.me(token);
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
  });
});
