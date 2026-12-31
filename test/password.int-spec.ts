import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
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
import { BackgroundModule } from '../src/common/background/index.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../src/common/tokens/index.js';
import { PasswordHasher } from '../src/modules/identity/application/password-hasher.js';
import { SessionStarter } from '../src/modules/identity/application/session-starter.js';
import {
  commonViolation,
  lengthViolation,
  personalDataViolation,
  repeatedBlockViolation,
} from '../src/modules/identity/domain/password-policy.js';
import { SessionsRepository } from '../src/modules/identity/persistence/sessions.repository.js';
import { UsersRepository } from '../src/modules/identity/persistence/users.repository.js';
import {
  captureStdout,
  type CapturedStdout,
} from './support/capture-stdout.js';
import { DatabaseProxy } from './support/database-proxy.js';
import { expectError } from './support/expect-error.js';
import {
  measureNormalized,
  PATHOLOGICAL_PASSWORDS,
} from './support/huge-passwords.js';
import {
  ANA,
  IdentityClient,
  PASSWORD,
  readToken,
} from './support/identity-client.js';
import {
  findMessagesFor,
  waitForMessageFor,
  type MailpitMessage,
} from './support/mailpit.js';
import { createSignal } from './support/signal.js';
import { spyOnHashing } from './support/spy-on-hashing.js';
import { useTestEnv } from './support/test-env.js';
import { sendDuringLock, waitForLock } from './support/wait-for-lock.js';

const NEW_PASSWORD = 'nieve azul sobre el lago';
const OTHER_PASSWORD = 'puente rojo hacia el sur';
const RESET_SUBJECT = 'Recuperá tu contraseña de ProjectHub';
const CHANGED_SUBJECT = 'Tu contraseña de ProjectHub cambió';
const LINK_PATTERN =
  /^http:\/\/localhost:5173\/reset-password#token=([A-Za-z0-9_-]{43})$/m;
const INVALID_RESET_TOKEN = {
  statusCode: 400,
  code: 'INVALID_RESET_TOKEN',
  message: 'Invalid or expired reset token',
};

function readResetToken(message: MailpitMessage): string {
  const token = LINK_PATTERN.exec(message.text.replaceAll('\r\n', '\n'))?.[1];
  if (token === undefined) {
    throw new Error('The email has no reset link');
  }
  return token;
}

describe('Password recovery and change', () => {
  useTestEnv({ LOG_LEVEL: 'trace', SMTP_URL: inject('smtpUrl') });

  let app: INestApplication | undefined;
  let client: IdentityClient;
  let dataSource: DataSource;
  let stdout: CapturedStdout;
  let proxy: DatabaseProxy | undefined;
  // Mailpit keeps the messages of every test, so each one has its own address.
  let email: string;

  beforeEach(() => {
    stdout = captureStdout();
    email = `persona-${randomUUID()}@example.com`;
  });

  afterEach(async () => {
    await stop();
    await proxy?.stop();
    proxy = undefined;
    stdout.restore();
  });

  async function start(): Promise<INestApplication> {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    return app;
  }

  /** It also waits for the background tasks, so no email is left to come. */
  async function stop(): Promise<void> {
    const running = app;
    app = undefined;
    await running?.close();
  }

  function get<T>(type: new (...args: never[]) => T): T {
    if (app === undefined) {
      throw new Error('The application is not running');
    }
    return app.get<T>(type, { strict: false });
  }

  function forgot(to = email): request.Test {
    return client.post('/auth/forgot-password', { email: to });
  }

  function reset(token: string, password = NEW_PASSWORD): request.Test {
    return client.post('/auth/reset-password', { token, password });
  }

  function change(
    session: string,
    newPassword = NEW_PASSWORD,
    currentPassword = PASSWORD,
  ): request.Test {
    return client.post(
      '/me/change-password',
      { currentPassword, newPassword },
      session,
    );
  }

  const usedTokens = new Set<string>();

  /** Asks for a link and returns the token that arrives by email. */
  async function requestToken(): Promise<string> {
    await forgot().expect(202);
    const message = await waitForMessageFor(email, {
      predicate: (received) =>
        received.subject === RESET_SUBJECT &&
        !usedTokens.has(readResetToken(received)),
    });
    const token = readResetToken(message);
    usedTokens.add(token);
    return token;
  }

  function waitForNotice(to = email): Promise<MailpitMessage> {
    return waitForMessageFor(to, {
      predicate: ({ subject }) => subject === CHANGED_SUBJECT,
    });
  }

  /** Without an email, for the tests where it cannot be sent. */
  async function insertToken(): Promise<string> {
    const token = generateSecretToken();
    await dataSource.query(
      `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
       SELECT "id", $2, now() + interval '30 minutes' FROM "users" WHERE "email" = $1`,
      [email, hashSecretToken(token)],
    );
    return token;
  }

  function listTokens() {
    return dataSource.query<Array<{ tokenHash: string; used: boolean }>>(
      `SELECT "token_hash" AS "tokenHash", "used_at" IS NOT NULL AS "used"
       FROM "password_reset_tokens" ORDER BY "created_at"`,
    );
  }

  async function countActiveSessions(): Promise<number> {
    const sessions = await dataSource.query<unknown[]>(
      'SELECT 1 FROM "sessions" WHERE "revoked_at" IS NULL',
    );
    return sessions.length;
  }

  /** Everything that a reset or a change of password writes. */
  async function readSavedState(): Promise<unknown[]> {
    const tables = ['users', 'sessions', 'password_reset_tokens'];
    return Promise.all(
      tables.map((table) =>
        dataSource.query<unknown>(`SELECT * FROM "${table}" ORDER BY "id"`),
      ),
    );
  }

  /** The last write of the transaction is made, and then it fails. */
  function failAfterRevokingSessions(): void {
    const sessions = get(SessionsRepository);
    const revoke = sessions.revokeAll.bind(sessions);
    vi.spyOn(sessions, 'revokeAll').mockImplementationOnce(async (...args) => {
      await revoke(...args);
      throw new Error('Failure after the last write');
    });
  }

  function expectValidationError(
    response: request.Response,
    field: string,
    constraint?: string,
  ): void {
    expectError(response, 400, 'VALIDATION_ERROR');
    expect(response.body).toMatchObject({
      details: [
        constraint === undefined
          ? { field }
          : { field, constraints: [constraint] },
      ],
    });
  }

  describe('Recovery', () => {
    it('sends a link that sets a new password once and ends every session', async () => {
      await start();
      const first = await client.register({ email });
      const second = readToken(await client.login(email).expect(200));

      const asked = await forgot(` ${email.toUpperCase()} `).expect(202);
      expect(asked.text).toBe('');
      expect(asked.headers['cache-control']).toBe('no-store');

      const message = await waitForMessageFor(email);
      expect(message.subject).toBe(RESET_SUBJECT);
      expect(message.to.map(({ address }) => address)).toEqual([email]);
      expect(message.html).toBe('');
      expect(message.text).toContain('30 minutos');
      expect(message.text).toContain('Si no lo pediste');
      // Whoever registered the address chose the name.
      expect(message.text).not.toContain(ANA.firstName);
      const token = readResetToken(message);
      expect(await listTokens()).toEqual([
        { tokenHash: hashSecretToken(token), used: false },
      ]);
      const [row] = await dataSource.query<[{ left: number }]>(
        `SELECT EXTRACT(EPOCH FROM "expires_at" - now())::float8 AS "left"
         FROM "password_reset_tokens"`,
      );
      expect(row.left).toBeGreaterThan(29 * 60);
      expect(row.left).toBeLessThanOrEqual(30 * 60);

      const done = await reset(token).expect(204);
      expect(done.headers['set-cookie']).toBeUndefined();
      expect(done.headers['cache-control']).toBe('no-store');

      await client.me(first).expect(401);
      await client.me(second).expect(401);
      expect(await countActiveSessions()).toBe(0);
      expectError(
        await reset(token, OTHER_PASSWORD),
        400,
        'INVALID_RESET_TOKEN',
      );
      await client.login(email, PASSWORD).expect(401);
      await client.login(email, NEW_PASSWORD).expect(200);

      const notice = await waitForNotice();
      expect(notice.html).toBe('');
      expect(notice.text).toContain('Si no fuiste vos');
      for (const { text } of [message, notice]) {
        expect(text).not.toContain(PASSWORD);
        expect(text).not.toContain(NEW_PASSWORD);
      }
    });

    it('answers the same whether the account exists or not, and only writes to the active ones', async () => {
      await start();
      const disabled = `baja-${randomUUID()}@example.com`;
      const unknown = `nadie-${randomUUID()}@example.com`;
      await client.register({ email });
      await client.register({ email: disabled });
      await dataSource.query(
        `UPDATE "users" SET "status" = 'DISABLED' WHERE "email" = $1`,
        [disabled],
      );

      const answers = [];
      for (const to of [email, disabled, unknown]) {
        const { status, text, headers } = await forgot(to);
        // They change with every request.
        const {
          date,
          'x-request-id': requestId,
          ...fixed
        } = headers as Record<string, unknown>;
        expect(date).toBeDefined();
        expect(requestId).toBeDefined();
        answers.push({ status, text, headers: fixed });
      }
      expect(answers[0]).toMatchObject({ status: 202, text: '' });
      expect(answers[1]).toEqual(answers[0]);
      expect(answers[2]).toEqual(answers[0]);

      await stop();
      expect(await findMessagesFor(email)).toHaveLength(1);
      expect(await findMessagesFor(disabled)).toEqual([]);
      expect(await findMessagesFor(unknown)).toEqual([]);
    });

    it('answers before looking for the account', async () => {
      await start();
      await client.register({ email });
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query('SELECT 1 FROM "users" FOR UPDATE');
        // It would not answer until the lock is released.
        await forgot().timeout(5_000).expect(202);
        await waitForLock(dataSource);
        expect(await listTokens()).toEqual([]);
        await other.commitTransaction();
      } finally {
        await other.release();
      }
      await waitForMessageFor(email);
    });

    it('answers the same while the database is down, and recovers', async () => {
      proxy = new DatabaseProxy(inject('databaseUrl'));
      await proxy.start();
      process.env['DATABASE_URL'] = proxy.url;
      await start();
      await client.register({ email });
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on('unhandledRejection', onUnhandled);
      try {
        await proxy.stop();
        for (const to of [email, `nadie-${randomUUID()}@example.com`]) {
          expect((await forgot(to).expect(202)).text).toBe('');
        }
        await vi.waitFor(() => {
          const failures = stdout
            .records()
            .filter(({ msg }) => msg === 'Background task failed');
          expect(failures).toHaveLength(2);
          expect(failures[0]).toMatchObject({ task: 'password-reset-request' });
        });

        await proxy.start();
        await requestToken();
        expect(unhandled).toEqual([]);
        expect(stdout.lines.join('\n')).not.toContain('@example.com');
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    });

    it('finishes a request that was being received when the shutdown started', async () => {
      const running = await start();
      await client.register({ email });
      await running.listen(0, '127.0.0.1');
      const { server } = client;
      const { port } = server.address() as AddressInfo;
      const body = JSON.stringify({ email });
      // As when the pool is busy. With a connection already taken, the pool
      // would wait for the task even if the application did not.
      const transactions = get(TransactionRunner);
      const run = transactions.run.bind(transactions);
      vi.spyOn(transactions, 'run').mockImplementationOnce(async (work) => {
        await delay(300);
        return run(work);
      });

      const received = once(server, 'request');
      const call = httpRequest({
        host: '127.0.0.1',
        port,
        path: '/auth/forgot-password',
        method: 'POST',
        headers: {
          Origin: DEFAULT_APP_URL,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      });
      const answered = once(call, 'response') as Promise<[IncomingMessage]>;
      call.write(body.slice(0, 5));
      await received;

      const stopping = stop();
      // Nest closes the server after waiting for the tasks already running.
      while (server.listening) {
        await delay(10);
      }
      call.end(body.slice(5));
      const [response] = await answered;
      response.resume();
      expect(response.statusCode).toBe(202);
      await stopping;

      expect(await findMessagesFor(email)).toHaveLength(1);
      expect(stdout.lines.join('\n')).not.toContain('Background task failed');
    });

    // Depending on the order of registration, the database could close first.
    it('uses the background tasks only from modules that are not global', async () => {
      const modules = [...(await start()).get(ModulesContainer).values()];
      const background = modules.find(
        ({ metatype }) => metatype === BackgroundModule,
      );
      const names = modules
        .filter(
          (module) =>
            module === background ||
            [...module.imports].some((imported) => imported === background),
        )
        .map(({ name, isGlobal }) => ({ name, isGlobal }));

      expect(names).toContainEqual({
        name: 'BackgroundModule',
        isGlobal: false,
      });
      expect(names).toContainEqual({ name: 'IdentityModule', isGlobal: false });
      expect(names.filter(({ isGlobal }) => isGlobal)).toEqual([]);
    });

    it('invalidates the previous links and deletes the expired ones', async () => {
      await start();
      await client.register({ email });
      const expired = await requestToken();
      await dataSource.query(
        `UPDATE "password_reset_tokens" SET "expires_at" = now() - interval '1 second'`,
      );
      const previous = await requestToken();
      const last = await requestToken();

      expect(await listTokens()).toEqual([
        { tokenHash: hashSecretToken(previous), used: true },
        { tokenHash: hashSecretToken(last), used: false },
      ]);
      expectError(await reset(expired), 400, 'INVALID_RESET_TOKEN');
      expectError(await reset(previous), 400, 'INVALID_RESET_TOKEN');
      await reset(last).expect(204);
    });

    it('does not touch the links nor the sessions of other accounts', async () => {
      await start();
      const otherEmail = `otra-${randomUUID()}@example.com`;
      const otherSession = await client.register({ email: otherEmail });
      await forgot(otherEmail).expect(202);
      const otherToken = readResetToken(await waitForMessageFor(otherEmail));

      const session = await client.register({ email });
      await reset(await requestToken()).expect(204);
      await client.me(session).expect(401);
      const again = readToken(
        await client.login(email, NEW_PASSWORD).expect(200),
      );
      await change(again, OTHER_PASSWORD, NEW_PASSWORD).expect(204);

      await client.me(otherSession).expect(200);
      await reset(otherToken).expect(204);
    });

    it('leaves a single valid link after two simultaneous requests', async () => {
      await start();
      await client.register({ email });
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query('SELECT 1 FROM "users" FOR UPDATE');
        await Promise.all([forgot().expect(202), forgot().expect(202)]);
        await waitForLock(dataSource, 2);
        await other.commitTransaction();
      } finally {
        await other.release();
      }
      await vi.waitFor(async () => {
        expect(await listTokens()).toHaveLength(2);
      });
      const tokens = await listTokens();
      expect(tokens.filter(({ used }) => !used)).toHaveLength(1);
    });

    it.each<[string, string | undefined, string | undefined]>([
      ['does not exist', undefined, generateSecretToken()],
      ['is not a token', undefined, 'ñandú\0'],
      ['is empty', undefined, ''],
      [
        'is expired',
        `UPDATE "password_reset_tokens" SET "expires_at" = now()`,
        undefined,
      ],
      [
        'is used',
        `UPDATE "password_reset_tokens" SET "used_at" = now()`,
        undefined,
      ],
      [
        'is of a disabled account',
        `UPDATE "users" SET "status" = 'DISABLED'`,
        undefined,
      ],
      [
        'is of an anonymized account',
        `UPDATE "users" SET "status" = 'ANONYMIZED', "password_hash" = NULL`,
        undefined,
      ],
    ])(
      'rejects a token that %s, without computing Argon2',
      async (_case, statement, token) => {
        await start();
        await client.register({ email });
        const valid = await insertToken();
        if (statement !== undefined) {
          await dataSource.query(statement);
        }
        const readUsers = () =>
          dataSource.query<unknown>('SELECT * FROM "users"');
        const before = await readUsers();
        const hash = vi.spyOn(get(PasswordHasher), 'hash');

        const response = await reset(token ?? valid);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({
          ...INVALID_RESET_TOKEN,
          requestId: response.headers['x-request-id'],
        });
        expect(hash).not.toHaveBeenCalled();
        expect(await readUsers()).toEqual(before);
        expect(await countActiveSessions()).toBe(1);
      },
    );

    it('does not consume the token if the password breaks the policy', async () => {
      await start();
      await client.register({ email });
      const token = await insertToken();

      expectValidationError(
        await reset(token, 'corta'),
        'password',
        lengthViolation(),
      );
      expectValidationError(
        await reset(token, 'ProjectHub-García-9'),
        'password',
        personalDataViolation(),
      );
      expectValidationError(
        await reset(token, `${NEW_PASSWORD}\uD800`),
        'password',
      );
      expect(await listTokens()).toMatchObject([{ used: false }]);
      await reset(token).expect(204);
    });

    it('accepts only one of two simultaneous uses', async () => {
      await start();
      await client.register({ email });
      const token = await insertToken();

      const responses = await sendDuringLock(
        dataSource,
        [],
        () => reset(token, NEW_PASSWORD),
        () => reset(token, OTHER_PASSWORD),
      );

      expect(responses.map(({ status }) => status).sort()).toEqual([204, 400]);
      expectError(
        responses.find(({ status }) => status === 400),
        400,
        'INVALID_RESET_TOKEN',
      );
      const [saved, rejected] =
        responses[0]?.status === 204
          ? [NEW_PASSWORD, OTHER_PASSWORD]
          : [OTHER_PASSWORD, NEW_PASSWORD];
      await client.login(email, saved).expect(200);
      await client.login(email, rejected).expect(401);
    });

    // The first two would end in a deadlock, or be ignored, if the reset did
    // not lock the user before anything else.
    it.each([
      [
        'another link is requested',
        `UPDATE "password_reset_tokens" SET "used_at" = now()`,
      ],
      ['the account is disabled', `UPDATE "users" SET "status" = 'DISABLED'`],
      [
        'the token expires',
        `UPDATE "password_reset_tokens" SET "expires_at" = now() - interval '1 hour'`,
      ],
    ])('rejects a reset in progress when %s', async (_case, statement) => {
      await start();
      await client.register({ email });
      const token = await insertToken();

      const [response] = await sendDuringLock(dataSource, [statement], () =>
        reset(token),
      );

      expectError(response, 400, 'INVALID_RESET_TOKEN');
      expect(await countActiveSessions()).toBe(1);
    });

    it('rolls everything back if a step fails', async () => {
      await start();
      const session = await client.register({ email });
      const token = await insertToken();
      vi.spyOn(get(PasswordHasher), 'hash').mockResolvedValueOnce('damaged\0');

      await reset(token).expect(500);

      await client.me(session).expect(200);
      await client.login(email).expect(200);
      await reset(token).expect(204);
    });

    it('rolls everything back, without any email, if the last write fails', async () => {
      await start();
      await client.register({ email });
      await client.login(email).expect(200);
      const token = await insertToken();
      await insertToken();
      const before = await readSavedState();
      failAfterRevokingSessions();

      await reset(token).expect(500);

      expect(await readSavedState()).toEqual(before);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
    });
  });

  describe('Login with the previous password', () => {
    it('is rejected if the reset finishes while it checks the password', async () => {
      await start();
      await client.register({ email });
      const token = await insertToken();
      const verified = createSignal();
      const release = createSignal();
      const hasher = get(PasswordHasher);
      const verify = hasher.verify.bind(hasher);
      vi.spyOn(hasher, 'verify').mockImplementationOnce(async (...args) => {
        const matches = await verify(...args);
        verified.resolve();
        await release.promise;
        return matches;
      });

      const login = client.login(email).then((response) => response);
      await verified.promise;
      await reset(token).expect(204);
      release.resolve();

      expectError(await login, 401, 'INVALID_CREDENTIALS');
      expect(await countActiveSessions()).toBe(0);
    });

    it('loses its session if the reset waits for it to finish', async () => {
      await start();
      await client.register({ email });
      const token = await insertToken();
      const started = createSignal();
      const release = createSignal();
      const starter = get(SessionStarter);
      const startSession = starter.start.bind(starter);
      // The session is saved but not committed: the reset cannot see it yet.
      vi.spyOn(starter, 'start').mockImplementationOnce(async (...args) => {
        const sessionToken = await startSession(...args);
        started.resolve();
        await release.promise;
        return sessionToken;
      });

      const login = client.login(email).then((response) => response);
      await started.promise;
      const resetting = reset(token).then((response) => response);
      await waitForLock(dataSource);
      release.resolve();

      const session = readToken(await login);
      expect((await login).status).toBe(200);
      expect((await resetting).status).toBe(204);
      await client.me(session).expect(401);
      expect(await countActiveSessions()).toBe(0);
    });
  });

  describe('Change', () => {
    it('saves the new password, ends the other sessions and invalidates the links', async () => {
      await start();
      const other = await client.register({ email });
      const current = readToken(await client.login(email).expect(200));
      const token = await requestToken();

      const done = await change(current).expect(204);
      expect(done.headers['cache-control']).toBe('no-store');
      expect(done.headers['set-cookie']).toBeUndefined();

      await client.me(current).expect(200);
      await client.me(other).expect(401);
      expect(await countActiveSessions()).toBe(1);
      expectError(
        await reset(token, OTHER_PASSWORD),
        400,
        'INVALID_RESET_TOKEN',
      );
      await client.login(email, PASSWORD).expect(401);
      await client.login(email, NEW_PASSWORD).expect(200);

      const notice = await waitForNotice();
      expect(notice.text).not.toContain(PASSWORD);
      expect(notice.text).not.toContain(NEW_PASSWORD);
    });

    it('rolls everything back, without any email, if the last write fails', async () => {
      await start();
      await client.register({ email });
      const current = readToken(await client.login(email).expect(200));
      await insertToken();
      const before = await readSavedState();
      failAfterRevokingSessions();

      await change(current).expect(500);

      expect(await readSavedState()).toEqual(before);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
    });

    it('requires a session', async () => {
      await start();
      expectError(
        await client.post('/me/change-password', {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
        401,
        'UNAUTHENTICATED',
      );
    });

    it('rejects a wrong current password and changes nothing', async () => {
      await start();
      const other = await client.register({ email });
      const current = readToken(await client.login(email).expect(200));

      expectError(
        await change(current, NEW_PASSWORD, OTHER_PASSWORD),
        400,
        'INVALID_CURRENT_PASSWORD',
      );
      await client.me(other).expect(200);
      await client.login(email).expect(200);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
    });

    it('rejects a new password that is the current one or breaks the policy', async () => {
      await start();
      const session = await client.register({ email });
      const otherEmail = `otra-${randomUUID()}@example.com`;
      const otherSession = await client.register({ email: otherEmail });

      for (const same of [PASSWORD, PASSWORD.normalize('NFD')]) {
        expectValidationError(
          await change(session, same),
          'newPassword',
          'newPassword must differ from the current password',
        );
      }
      expectValidationError(
        await change(session, 'corta'),
        'newPassword',
        lengthViolation('newPassword'),
      );
      expectValidationError(
        await change(session, 'ProjectHub-García-9'),
        'newPassword',
        personalDataViolation('newPassword'),
      );
      // A second user stays within the 5-per-15-minute change-password limit.
      expectValidationError(
        await change(otherSession, 'CorrectHorseBatteryStaple'),
        'newPassword',
        commonViolation('newPassword'),
      );
      const repeatedAndPersonal = await change(
        otherSession,
        'ana.ana.ana.ana.',
      );
      expectError(repeatedAndPersonal, 400, 'VALIDATION_ERROR');
      expect(repeatedAndPersonal.body).toMatchObject({
        details: [
          {
            field: 'newPassword',
            constraints: [
              repeatedBlockViolation('newPassword'),
              personalDataViolation('newPassword'),
            ],
          },
        ],
      });
      await client.login(email).expect(200);
      await client.login(otherEmail).expect(200);
    });

    it.each([
      [
        'the password changes',
        `UPDATE "users" SET "password_hash" = 'changed'`,
        400,
        'INVALID_CURRENT_PASSWORD',
      ],
      [
        'the session is revoked',
        `UPDATE "sessions" SET "revoked_at" = now()`,
        401,
        'UNAUTHENTICATED',
      ],
      [
        'the session expires',
        `UPDATE "sessions" SET "expires_at" = now() - interval '1 hour'`,
        401,
        'UNAUTHENTICATED',
      ],
      [
        'the account is disabled',
        `UPDATE "users" SET "status" = 'DISABLED'`,
        401,
        'UNAUTHENTICATED',
      ],
    ])(
      'is rejected if %s while it is in progress',
      async (_case, statement, status, code) => {
        await start();
        const session = await client.register({ email });
        const readHash = () =>
          dataSource.query<Array<{ hash: string }>>(
            'SELECT "password_hash" AS "hash" FROM "users"',
          );
        const [before] = await readHash();

        const [response] = await sendDuringLock(dataSource, [statement], () =>
          change(session),
        );

        expectError(response, status, code);
        expect(await readHash()).toEqual([
          code === 'INVALID_CURRENT_PASSWORD' ? { hash: 'changed' } : before,
        ]);
      },
    );
  });

  it('keeps both changes when the mail server is down', async () => {
    // Nothing listens on port 1.
    process.env['SMTP_URL'] = 'smtp://127.0.0.1:1';
    await start();
    await client.register({ email });

    await reset(await insertToken()).expect(204);
    const session = readToken(
      await client.login(email, NEW_PASSWORD).expect(200),
    );
    await change(session, OTHER_PASSWORD, NEW_PASSWORD).expect(204);
    await client.login(email, OTHER_PASSWORD).expect(200);
    await stop();

    const failures = stdout
      .records()
      .filter(({ msg }) => msg === 'Background task failed');
    expect(failures).toHaveLength(2);
    for (const failure of failures) {
      expect(failure).toMatchObject({
        task: 'password-changed-email',
        err: { type: 'MailDeliveryError' },
      });
    }
    expect(stdout.lines.join('\n')).not.toContain(email);
  });

  it('computes Argon2 outside the transactions', async () => {
    const running = await start();
    const session = await client.register({ email });
    const token = await insertToken();
    const { run, transactionsAfterHashing } = spyOnHashing(running);

    await change(session).expect(204);
    expect(transactionsAfterHashing).toEqual([0, 0]);
    expect(run).toHaveBeenCalledTimes(1);

    await dataSource.query(
      'UPDATE "password_reset_tokens" SET "used_at" = NULL',
    );
    await reset(token, OTHER_PASSWORD).expect(204);
    expect(transactionsAfterHashing).toEqual([0, 0, 1]);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('applies the rules of the registration to every text it receives', async () => {
    await start();
    const session = await client.register({ email });
    const token = await insertToken();

    for (const invalid of [
      'ana\uD800@example.com',
      'ana\u200B@example.com',
      'aña@example.com',
      `${'a'.repeat(250)}@example.com`,
      7,
      undefined,
    ]) {
      expectValidationError(
        await client.post('/auth/forgot-password', { email: invalid }),
        'email',
      );
    }
    expectValidationError(await reset(`${token}\uD800`), 'token');
    expectValidationError(
      await client.post('/auth/reset-password', { password: NEW_PASSWORD }),
      'token',
    );
    expectValidationError(
      await change(session, `${NEW_PASSWORD}\uD800`),
      'newPassword',
    );
    expectValidationError(
      await change(session, NEW_PASSWORD, `${PASSWORD}\uDC00`),
      'currentPassword',
    );
  });

  it.each(PATHOLOGICAL_PASSWORDS)(
    'never normalizes a huge password with %s marks',
    async (_case, huge) => {
      await start();
      const session = await client.register({ email });
      const token = await insertToken();

      const longest = await measureNormalized(async () => {
        expectValidationError(
          await reset(token, huge),
          'password',
          lengthViolation(),
        );
        expectValidationError(
          await change(session, huge),
          'newPassword',
          lengthViolation('newPassword'),
        );
        expectError(
          await change(session, NEW_PASSWORD, huge),
          400,
          'INVALID_CURRENT_PASSWORD',
        );
      });
      expect(longest).toBeLessThanOrEqual(1024);
    },
  );

  it('never logs passwords, tokens or emails', async () => {
    await start();
    const session = await client.register({ email });
    const token = await requestToken();
    await reset(token, 'corta-visible').expect(400);
    await change(session, NEW_PASSWORD, 'equivocada-visible').expect(400);
    await change(session).expect(204);
    await reset(token).expect(400);
    const unusedToken = await requestToken();

    // Both fail with the secrets among the parameters of the query.
    vi.spyOn(get(PasswordHasher), 'hash').mockResolvedValueOnce(
      'hash-visible\0',
    );
    await reset(unusedToken, OTHER_PASSWORD).expect(500);
    const users = get(UsersRepository);
    const lock = users.lockActiveByEmail.bind(users);
    vi.spyOn(users, 'lockActiveByEmail').mockImplementationOnce(
      (manager, address) => lock(manager, `${address}\0`),
    );
    await forgot().expect(202);
    await stop();

    const output = stdout.lines.join('\n');
    expect(output).toContain('"url":"/auth/reset-password"');
    expect(output).toContain('Background task failed');
    expect(output.match(/"type":"QueryFailedError"/g)).toHaveLength(2);
    for (const secret of [
      PASSWORD,
      NEW_PASSWORD,
      OTHER_PASSWORD,
      'corta-visible',
      'equivocada-visible',
      'hash-visible',
      'argon2id$',
      token,
      unusedToken,
      hashSecretToken(token),
      hashSecretToken(unusedToken),
      '#token=',
      '@example.com',
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it('documents its routes in Swagger', async () => {
    await start();
    const docs = await request(client.server).get('/docs-json').expect(200);
    const body = (name: string) => ({
      content: {
        'application/json': {
          schema: { $ref: `#/components/schemas/${name}` },
        },
      },
    });
    expect(docs.body).toMatchObject({
      paths: {
        '/auth/forgot-password': {
          post: {
            requestBody: body('ForgotPasswordDto'),
            responses: { 202: {}, 400: {}, 403: {}, 429: {} },
          },
        },
        '/auth/reset-password': {
          post: {
            requestBody: body('ResetPasswordDto'),
            responses: { 204: {}, 400: {}, 403: {}, 429: {} },
          },
        },
        '/me/change-password': {
          post: {
            requestBody: body('ChangePasswordDto'),
            responses: { 204: {}, 400: {}, 401: {}, 403: {}, 429: {} },
            security: [{ cookie: [] }],
          },
        },
      },
    });
  });
});
