import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { PasswordHasher } from '../src/modules/identity/application/password-hasher.js';
import { hashSecretToken } from '../src/modules/identity/application/secret-token.js';
import { LENGTH_VIOLATION } from '../src/modules/identity/domain/password-policy.js';
import {
  captureStdout,
  type CapturedStdout,
} from './support/capture-stdout.js';
import {
  measureNormalized,
  PATHOLOGICAL_PASSWORDS,
} from './support/huge-passwords.js';
import {
  ANA,
  IdentityClient,
  PASSWORD,
  readSetCookie,
  readToken,
} from './support/identity-client.js';
import { spyOnHashing } from './support/spy-on-hashing.js';
import { useTestEnv } from './support/test-env.js';
import { waitForLock } from './support/wait-for-lock.js';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PROFILE = {
  id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
  email: 'ana.garcia@example.com',
  firstName: 'Ana',
  lastName: 'García',
};
const INVALID_CREDENTIALS = {
  statusCode: 401,
  code: 'INVALID_CREDENTIALS',
  message: 'Invalid email or password',
};

describe('Register, login and logout', () => {
  useTestEnv({ LOG_LEVEL: 'trace' });

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let stdout: CapturedStdout;

  async function start(): Promise<void> {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
  }

  beforeEach(async () => {
    stdout = captureStdout();
    await start();
  });

  afterEach(async () => {
    await app.close();
    stdout.restore();
  });

  function listSessions() {
    return dataSource.query<Array<{ tokenHash: string; revoked: boolean }>>(
      `SELECT "token_hash" AS "tokenHash", "revoked_at" IS NOT NULL AS "revoked"
       FROM "sessions" ORDER BY "created_at"`,
    );
  }

  it('registers, starts a session and closes it', async () => {
    const registered = await client.post('/auth/register', {
      ...ANA,
      email: '  Ana.GARCIA@Example.com ',
      firstName: ' Ana ',
      lastName: ' García ',
    });
    expect(registered.status).toBe(201);
    expect(registered.body).toEqual(PROFILE);
    expect(registered.headers['cache-control']).toBe('no-store');

    const cookie = readSetCookie(registered);
    expect(cookie).toEqual({
      name: 'projecthub_session',
      value: expect.stringMatching(TOKEN_PATTERN) as unknown,
      maxAge: 30 * 24 * 60 * 60,
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
    });
    const token = readToken(registered);
    expect(await listSessions()).toEqual([
      { tokenHash: hashSecretToken(token), revoked: false },
    ]);

    const me = await client.me(token).expect(200);
    expect(me.body).toEqual(registered.body);
    expect(me.headers['cache-control']).toBe('no-store');

    const loggedOut = await client.post('/auth/logout', {}, token).expect(204);
    expect(loggedOut.headers['cache-control']).toBe('no-store');
    expect(readSetCookie(loggedOut)).toEqual({
      ...cookie,
      value: '',
      maxAge: 0,
    });
    expect(await listSessions()).toMatchObject([{ revoked: true }]);
    const rejected = await client.me(token).expect(401);
    expect(rejected.headers['cache-control']).toBe('no-store');
  });

  it('uses the __Host- cookie with Secure in production', async () => {
    await app.close();
    process.env['NODE_ENV'] = 'production';
    process.env['APP_URL'] = 'https://app.projecthub.example';
    process.env['SMTP_URL'] = 'smtps://smtp.projecthub.example:465';
    process.env['MAIL_FROM'] = 'no-reply@projecthub.example';
    await start();

    const registered = await client
      .post('/auth/register', ANA)
      .set('Origin', 'https://app.projecthub.example')
      .expect(201);
    expect(readSetCookie(registered)).toMatchObject({
      name: '__Host-projecthub_session',
      path: '/',
      secure: true,
    });
    expect(registered.get('Set-Cookie')?.[0]).not.toContain('Domain');

    const token = readToken(registered);
    await client.me(token).expect(401);
    await client
      .me(token)
      .set('Cookie', `__Host-projecthub_session=${token}`)
      .expect(200);
  });

  it('stores the password as an Argon2id hash of its NFC form, without trimming it', async () => {
    await client.register({ password: ' cafe\u0301 con leche caliente ' });

    expect(
      await dataSource.query('SELECT "password_hash" FROM "users"'),
    ).toEqual([
      {
        password_hash: expect.stringMatching(
          /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[^$]{22}\$[^$]{43}$/,
        ) as unknown,
      },
    ]);
    await client.login(ANA.email, ' caf\u00e9 con leche caliente ').expect(200);
    await client.login(ANA.email, 'caf\u00e9 con leche caliente').expect(401);
  });

  it('accepts a password of 128 characters sent decomposed', async () => {
    const password = Array.from({ length: 128 }, (_, at) =>
      String.fromCodePoint(0x1f80 + (at % 48)),
    ).join('');
    const decomposed = password.normalize('NFD');
    expect(decomposed.length).toBeGreaterThan(400);

    await client.register({ password: decomposed });
    await client.login(ANA.email, decomposed).expect(200);
    await client.login(ANA.email, password).expect(200);
  });

  it('does not register an address that could not receive any email', async () => {
    const response = await client.post('/auth/register', {
      ...ANA,
      email: '"ana"@example.com',
    });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'email' }],
    });
    expect(await dataSource.query('SELECT 1 FROM "users"')).toEqual([]);
  });

  /** As text: `JSON.stringify` is recursive too. */
  function postRaw(json: string): request.Test {
    return request(client.server)
      .post('/auth/register')
      .set('Origin', DEFAULT_APP_URL)
      .set('Content-Type', 'application/json')
      .send(json);
  }

  it.each([21, 3000])(
    'rejects a body with %i nested levels before transforming it',
    async (levels) => {
      const arrays = levels - 1;
      const response = await postRaw(
        `{"email":${'['.repeat(arrays)}${']'.repeat(arrays)}}`,
      );

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'body' }],
      });
    },
  );

  it('validates field by field a body with 20 nested levels', async () => {
    const response = await postRaw(
      `{"email":${'['.repeat(19)}${']'.repeat(19)}}`,
    );

    expect(response.status).toBe(400);
    expect(response.body).not.toMatchObject({ details: [{ field: 'body' }] });
  });

  it('answers at most 50 details', async () => {
    const response = await postRaw(
      `[${Array.from({ length: 30_000 }, () => '{}').join()}]`,
    );

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect((response.body as { details: unknown[] }).details).toHaveLength(50);
    expect(response.text.length).toBeLessThan(10_000);
  });

  it.each(PATHOLOGICAL_PASSWORDS)(
    'does not normalize a huge password with %s marks when registering',
    async (_case, password) => {
      const hash = vi.spyOn(app.get(PasswordHasher, { strict: false }), 'hash');
      const longest = await measureNormalized(async () => {
        const response = await client.post('/auth/register', {
          ...ANA,
          password,
        });
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [{ field: 'password', constraints: [LENGTH_VIOLATION] }],
        });
      });
      expect(longest).toBeLessThanOrEqual(1024);
      expect(hash).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['is short', 'sol-verde-9-xy'],
    ['is long', 'sol verde '.repeat(13)],
    ['is common', 'CorrectHorseBatteryStaple'],
    ['repeats a block', 'x7k9x7k9x7k9x7k9'],
    ['is made of personal data', 'ProjectHub-García-9'],
  ])(
    'rejects a password that %s, without repeating it',
    async (_case, password) => {
      const response = await client.post('/auth/register', {
        ...ANA,
        password,
      });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [
          {
            field: 'password',
            constraints: [expect.stringMatching(/^password /)],
          },
        ],
      });
      expect(response.text).not.toContain(password);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await dataSource.query('SELECT 1 FROM "users"')).toEqual([]);
    },
  );

  it.each([
    ['email', 'not-an-email'],
    ['email', `ana@${'a'.repeat(60)}.${`${'b'.repeat(60)}.`.repeat(4)}com`],
    ['email', ['ana@example.com']],
    ['firstName', '   '],
    ['firstName', 'a'.repeat(101)],
    ['firstName', 'a' + '\uFE0F'.repeat(100)],
    ['firstName', 'Ana\0'],
    ['firstName', 'Ana\uD800'],
    ['lastName', '\uDC00García'],
    ['password', `${PASSWORD}\uD800`],
    ['firstName', '\u200B\u2060'],
    ['firstName', '\u3164'],
    ['lastName', '-- . --'],
    ['lastName', '😀'],
    ['lastName', '\u0301'],
    ['lastName', 7],
    ['password', 123456789012345],
    ['password', undefined],
    ['role', 'admin'],
  ])('rejects an invalid %s when registering: %j', async (field, value) => {
    const response = await client.post('/auth/register', {
      ...ANA,
      [field]: value,
    });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field }],
    });
  });

  // They would reach the account of `ana.kent@example.com`, or look like it.
  it.each([
    'ana.kent\uD800@example.com',
    '\uDC00ana.kent@example.com',
    'ana.kent@exam\uD800ple.com',
    'ana.\u200Bkent@example.com',
    'ana.\u212Aent@example.com',
    'ana.kent@example.com\u00A0',
    '\uFEFFana.kent@example.com',
    'aña.kent@example.com',
    'ana.kent@exámple.com',
    '"ana kent"@example.com',
  ])('rejects the email %j when registering and on login', async (email) => {
    await client.register({ email: 'ana.kent@example.com' });
    for (const response of [
      await client.post('/auth/register', { ...ANA, email }),
      await client.login(email),
    ]) {
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'email' }],
      });
    }
  });

  it('rejects a malformed password on login', async () => {
    await client.register();
    const response = await client.login(ANA.email, `${PASSWORD}\uDC00`);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'password' }],
    });
  });

  it('accepts names of 100 characters', async () => {
    await client.register({ firstName: '𠮷'.repeat(100) });
  });

  it.each([
    ['李', '小龙'],
    ['Мария', 'Іваненко'],
    ['محمد', 'الفارسي'],
    ['नरेंद्र', 'शर्मा'],
    ['יוסף', 'כהן'],
    ['さくら', '김'],
    ['Zoe\u0308', "O'Neill-Peña"],
    ['3', '٣'],
  ])('accepts the name %s %s', async (firstName, lastName) => {
    const response = await client.post('/auth/register', {
      ...ANA,
      firstName,
      lastName,
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ firstName, lastName });
  });

  it('answers 409 when the email is already registered', async () => {
    await client.register();
    const response = await client.post('/auth/register', {
      ...ANA,
      email: 'ANA.garcia@example.com',
    });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED' });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('accepts only one of two simultaneous registrations', async () => {
    const responses = await Promise.all([
      client.post('/auth/register', ANA),
      client.post('/auth/register', ANA),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await dataSource.query('SELECT 1 FROM "users"')).toHaveLength(1);
    expect(await listSessions()).toHaveLength(1);
  });

  it('answers the same to every failed login, after computing one hash', async () => {
    await client.register();
    await client.register({ email: 'disabled@example.com' });
    await dataSource.query(
      `UPDATE "users" SET "status" = 'DISABLED' WHERE "email" = 'disabled@example.com'`,
    );
    const verify = vi.spyOn(
      app.get(PasswordHasher, { strict: false }),
      'verify',
    );

    const attempts = [
      ['nobody@example.com', PASSWORD],
      [ANA.email, 'otra clave cualquiera'],
      [ANA.email, 'x'.repeat(5_000)],
      ...PATHOLOGICAL_PASSWORDS.flatMap(([, password]) => [
        ['nobody@example.com', password] as const,
        [ANA.email, password] as const,
      ]),
      ['disabled@example.com', PASSWORD],
    ] as const;
    for (const [email, password] of attempts) {
      verify.mockClear();
      const longest = await measureNormalized(async () => {
        const response = await client.login(email, password);
        expect(response.status).toBe(401);
        expect(response.body).toEqual({
          ...INVALID_CREDENTIALS,
          requestId: response.headers['x-request-id'],
        });
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.headers['set-cookie']).toBeUndefined();
      });
      expect(longest).toBeLessThanOrEqual(1024);
      expect(verify).toHaveBeenCalledOnce();
      expect(verify.mock.calls[0]?.[1]).toContain('$m=19456,t=2,p=1$');
    }
  });

  it('starts a new session on login, revokes the one of the cookie and deletes the expired ones', async () => {
    const expired = await client.register();
    const other = readToken(await client.login().expect(200));
    const current = readToken(await client.login().expect(200));
    await dataSource.query(
      `UPDATE "sessions" SET "expires_at" = now() - interval '1 second' WHERE "token_hash" = $1`,
      [hashSecretToken(expired)],
    );

    const response = await client
      .login(' ANA.garcia@example.com ', PASSWORD, current)
      .expect(200);
    expect(response.body).toEqual(PROFILE);
    const started = readToken(response);
    expect(started).not.toBe(current);

    expect(await listSessions()).toEqual([
      { tokenHash: hashSecretToken(other), revoked: false },
      { tokenHash: hashSecretToken(current), revoked: true },
      { tokenHash: hashSecretToken(started), revoked: false },
    ]);
  });

  it('revokes the session of the cookie when registering another account', async () => {
    const token = await client.register();
    await client
      .post('/auth/register', { ...ANA, email: 'otra@example.com' }, token)
      .expect(201);
    await client.me(token).expect(401);
  });

  it.each([
    ['the password changes', `"password_hash" = 'changed'`],
    ['the account is disabled', `"status" = 'DISABLED'`],
  ])('rejects a login in progress when %s', async (_case, change) => {
    await client.register();
    await dataSource.query('DELETE FROM "sessions"');

    // Already changed but not committed: the login still reads the old values.
    const other = dataSource.createQueryRunner();
    await other.startTransaction();
    try {
      await other.query(`UPDATE "users" SET ${change}`);
      const login = client.login().then((response) => response);
      await waitForLock(dataSource);
      await other.commitTransaction();

      const response = await login;
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject(INVALID_CREDENTIALS);
      expect(await listSessions()).toEqual([]);
    } finally {
      await other.release();
    }
  });

  it('computes Argon2 before opening the transaction', async () => {
    const { run, transactionsAfterHashing } = spyOnHashing(app);

    await client.register();
    await client.login().expect(200);
    expect(transactionsAfterHashing).toEqual([0, 1]);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('never logs passwords, tokens, cookies or emails', async () => {
    const wrongPassword = 'clave equivocada reconocible';
    const token = await client.register();
    await client.post('/auth/register', ANA).expect(409);
    await client
      .post('/auth/register', { ...ANA, password: 'corta-visible' })
      .expect(400);
    await client.login(ANA.email, wrongPassword).expect(401);
    const second = readToken(
      await client.login(ANA.email, PASSWORD, token).expect(200),
    );
    await client.me(second).expect(200);
    await client.post('/auth/logout', {}, second).expect(204);

    // A damaged hash is an error of the server, not a wrong password.
    await dataSource.query(`UPDATE "users" SET "password_hash" = 'damaged'`);
    await client.login().expect(500);
    // Fails with the email and the hash among the parameters of the query.
    vi.spyOn(
      app.get(PasswordHasher, { strict: false }),
      'hash',
    ).mockResolvedValue('hash-visible\0');
    await client
      .post('/auth/register', { ...ANA, email: 'visible@example.com' })
      .expect(500);

    const output = stdout.lines.join('\n');
    expect(output).toContain('"url":"/auth/login"');
    expect(output).toContain('InvalidPasswordHashError');
    expect(output).toContain('QueryFailedError');
    const headers = stdout
      .records()
      .map((record) => record['res'] as { headers?: object } | undefined)
      .filter((res) => res?.headers && 'set-cookie' in res.headers);
    expect(headers.length).toBeGreaterThan(0);

    for (const secret of [
      PASSWORD,
      wrongPassword,
      'corta-visible',
      token,
      second,
      hashSecretToken(token),
      hashSecretToken(second),
      'projecthub_session=',
      '@example.com',
      'argon2id$',
      'damaged',
      'hash-visible',
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it('documents its routes in Swagger', async () => {
    const docs = await request(client.server).get('/docs-json').expect(200);
    const profile = {
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UserProfileResponseDto' },
        },
      },
    };
    expect(docs.body).toMatchObject({
      paths: {
        '/auth/register': { post: { responses: { 201: profile, 409: {} } } },
        '/auth/login': { post: { responses: { 200: profile, 429: {} } } },
        '/auth/logout': {
          post: { responses: { 204: {} }, security: [{ cookie: [] }] },
        },
        '/me': {
          get: { responses: { 200: profile }, security: [{ cookie: [] }] },
        },
      },
      components: {
        securitySchemes: {
          cookie: { in: 'cookie', name: 'projecthub_session' },
        },
      },
    });
  });
});
