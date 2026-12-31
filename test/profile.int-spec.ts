import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import {
  ANA,
  IdentityClient,
  SESSION_COOKIE,
} from './support/identity-client.js';
import { useTestEnv } from './support/test-env.js';
import { sendDuringLock } from './support/wait-for-lock.js';

describe('Profile', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await app.close();
  });

  function update(body: object, session?: string): request.Test {
    return client.patch('/me', body, session);
  }

  function readUsers() {
    return dataSource.query<Array<Record<string, unknown>>>(
      'SELECT * FROM "users" ORDER BY "email"',
    );
  }

  it('saves the names, trimmed, and answers the profile', async () => {
    const session = await client.register();

    const response = await update(
      { firstName: ' Ana María ', lastName: ' Pérez ' },
      session,
    ).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      email: ANA.email,
      firstName: 'Ana María',
      lastName: 'Pérez',
    });
    expect((await client.me(session).expect(200)).body).toEqual(response.body);
  });

  it.each([
    ['firstName', { firstName: 'Eva', lastName: ANA.lastName }],
    ['lastName', { firstName: ANA.firstName, lastName: 'Eva' }],
  ])('changes only %s if it is the only one sent', async (field, expected) => {
    const session = await client.register();

    const response = await update({ [field]: 'Eva' }, session).expect(200);

    expect(response.body).toMatchObject(expected);
  });

  it.each([
    ['is null', null],
    ['is empty', ''],
    ['has only spaces', '   '],
    ['is too long', 'a'.repeat(101)],
    ['has no letter or number', '---'],
    ['has a null character', 'Ana\0'],
    ['has a lone surrogate', 'Ana\uD800'],
    ['is not a text', 7],
  ])('rejects a name that %s', async (_case, value) => {
    const session = await client.register();
    const before = await readUsers();

    for (const field of ['firstName', 'lastName']) {
      const response = await update({ [field]: value }, session).expect(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field }],
      });
      expect(response.headers['cache-control']).toBe('no-store');
    }
    expect(await readUsers()).toEqual(before);
  });

  it.each([
    ['nothing', {}],
    ['an array', []],
  ])('rejects a body with %s', async (_case, body) => {
    const session = await client.register();
    const before = await readUsers();

    const response = await update(body, session).expect(400);

    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await readUsers()).toEqual(before);
  });

  it('rejects a request without any body', async () => {
    const session = await client.register();

    const response = await request(client.server)
      .patch('/me')
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${session}`)
      .expect(400);

    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it.each(['email', 'status', 'id', 'passwordHash'])(
    'does not allow to change %s, not even along with a name',
    async (field) => {
      const session = await client.register();
      const before = await readUsers();

      const response = await update(
        { firstName: 'Eva', [field]: 'eva@example.com' },
        session,
      ).expect(400);

      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field }],
      });
      expect(await readUsers()).toEqual(before);
    },
  );

  it('only changes the user of the session', async () => {
    await client.register({ email: 'eva@example.com' });
    const session = await client.register();
    // Apart from the clock, whose milliseconds could be the same.
    await dataSource.transaction(async (manager) => {
      await manager.query(
        'ALTER TABLE "users" DISABLE TRIGGER "trg_users_set_updated_at"',
      );
      await manager.query(
        `UPDATE "users" SET "updated_at" = now() - interval '1 hour'`,
      );
      await manager.query(
        'ALTER TABLE "users" ENABLE TRIGGER "trg_users_set_updated_at"',
      );
    });
    const [ana, eva] = await readUsers();

    await update({ firstName: 'Otra' }, session).expect(200);

    const saved = await readUsers();
    expect(saved).toEqual([
      {
        ...ana,
        first_name: 'Otra',
        updated_at: expect.any(Date) as unknown,
      },
      eva,
    ]);
    expect(Number(saved[0]?.['updated_at'])).toBeGreaterThan(
      Number(ana?.['updated_at']),
    );
  });

  it('keeps two simultaneous changes of different fields', async () => {
    const session = await client.register();

    const responses = await sendDuringLock(
      dataSource,
      [],
      () => update({ firstName: 'Eva' }, session),
      () => update({ lastName: 'Ruiz' }, session),
    );

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(await readUsers()).toMatchObject([
      { first_name: 'Eva', last_name: 'Ruiz' },
    ]);
  });

  it.each(['DISABLED', 'ANONYMIZED'])(
    'changes nothing if the account becomes %s while it is in progress',
    async (status) => {
      const session = await client.register();

      // The session guard has already accepted the request when it waits.
      const [response] = await sendDuringLock(
        dataSource,
        [`UPDATE "users" SET "status" = '${status}'`],
        () => update({ firstName: 'Eva' }, session),
      );

      expect(response?.status).toBe(401);
      expect(response?.body).toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(await readUsers()).toMatchObject([{ first_name: ANA.firstName }]);
    },
  );

  it('requires a session', async () => {
    const response = await update({ firstName: 'Eva' }).expect(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('requires a trusted origin', async () => {
    const session = await client.register();

    const response = await update({ firstName: 'Eva' }, session)
      .set('Origin', 'https://evil.example')
      .expect(403);

    expect(response.body).toMatchObject({ code: 'UNTRUSTED_ORIGIN' });
  });

  it('is documented in Swagger', async () => {
    const docs = await request(client.server).get('/docs-json').expect(200);

    expect(docs.body).toMatchObject({
      paths: {
        '/me': {
          patch: {
            requestBody: {
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/UpdateProfileDto' },
                },
              },
            },
            responses: { 200: {}, 400: {}, 401: {}, 403: {} },
            security: [{ cookie: [] }],
          },
        },
      },
    });
    const { components } = docs.body as {
      components: { schemas: Record<string, { required?: string[] }> };
    };
    expect(components.schemas['UpdateProfileDto']?.required).toBeUndefined();
  });
});
