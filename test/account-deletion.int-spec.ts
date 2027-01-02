import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import type request from 'supertest';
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
import type { OrganizationRole } from '../src/common/access/index.js';
import {
  buildDatabaseOptions,
  migrationFiles,
} from '../src/common/database/database.options.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../src/common/tokens/index.js';
import { UsersRepository } from '../src/modules/identity/persistence/users.repository.js';
import {
  InviteeAnonymizationService,
  UserOrganizationsService,
} from '../src/modules/organizations/index.js';
import { InvitationsRepository } from '../src/modules/organizations/persistence/invitations.repository.js';
import { failActivity, readProjectActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import {
  IdentityClient,
  PASSWORD,
  readSetCookie,
  readToken,
} from './support/identity-client.js';
import { insertInvitation } from './support/invitations.js';
import {
  countOtherConnections,
  findColumnsWith,
  insertDependencies,
  NOTHING_LEFT,
  readBrokenRules,
  readEverything,
  readMembership,
} from './support/offboarding.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type NewTestOrganization,
  type TestUser,
} from './support/organizations.js';
import { createSignal } from './support/signal.js';
import { spyOnHashing } from './support/spy-on-hashing.js';
import { insertComment } from './support/task-comments.js';
import { insertTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendDuringLock,
  sendWhileHolding,
  waitForLock,
} from './support/wait-for-lock.js';

const EMAIL = 'evangelina@example.com';
const FIRST_NAME = 'Evangelina';
const LAST_NAME = 'Zubizarreta';
const NEW_PASSWORD = 'nieve azul sobre el lago';
const ANONYMOUS_EMAIL = /^deleted-[0-9a-f-]{36}@deleted\.invalid$/;

interface SavedUser {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly passwordHash: string | null;
  readonly status: string;
  readonly isDated: boolean;
}

describe('Account deletion', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  /** Who stays. */
  let ana: TestUser;
  /** Whose account is deleted. */
  let eva: TestUser;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    eva = await registerEva();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  async function registerEva(): Promise<TestUser> {
    const token = await client.register({
      email: EMAIL,
      firstName: FIRST_NAME,
      lastName: LAST_NAME,
    });
    const { body } = (await client.me(token).expect(200)) as {
      body: { id: string };
    };
    return { id: body.id, token };
  }

  function preview({ token }: TestUser): request.Test {
    return client.get('/me/deletion', token);
  }

  function deleteAccount(
    { token }: TestUser,
    currentPassword = PASSWORD,
  ): request.Test {
    return client.post('/me/deletion', { currentPassword }, token);
  }

  /** An organization where eva has `role`, and ana another one if there is any. */
  async function insertShared(
    role: OrganizationRole,
    anaRole?: OrganizationRole,
    organization?: NewTestOrganization,
  ): Promise<string> {
    const id = await insertOrganizationFor(app, eva, role, organization);
    if (anaRole !== undefined) {
      await insertMembership(app, id, ana.id, anaRole);
    }
    return id;
  }

  async function readUser({ id }: TestUser): Promise<SavedUser | undefined> {
    const [user] = await dataSource.query<SavedUser[]>(
      `SELECT "email", "first_name" AS "firstName", "last_name" AS "lastName",
         "password_hash" AS "passwordHash", "status",
         "anonymized_at" IS NOT NULL AS "isDated"
       FROM "users" WHERE "id" = $1`,
      [id],
    );
    return user;
  }

  async function expectDeleted(user: TestUser): Promise<void> {
    expect(await readUser(user)).toEqual({
      email: expect.stringMatching(ANONYMOUS_EMAIL) as string,
      firstName: 'Usuario',
      lastName: 'eliminado',
      passwordHash: null,
      status: 'ANONYMIZED',
      isDated: true,
    });
  }

  async function isArchived(organizationId: string): Promise<boolean> {
    const [{ archived }] = await dataSource.query<[{ archived: boolean }]>(
      `SELECT "archived_at" IS NOT NULL AS "archived"
       FROM "organizations" WHERE "id" = $1`,
      [organizationId],
    );
    return archived;
  }

  async function readStatus(
    organizationId: string,
    { id }: TestUser,
  ): Promise<string | undefined> {
    return (await readMembership(app, organizationId, id)).status;
  }

  function readInvitations(): Promise<
    Array<{ id: string; email: string; status: string }>
  > {
    return dataSource.query(
      `SELECT "id", "invited_email" AS "email", "status" FROM "invitations"`,
    );
  }

  describe('Outcomes', () => {
    it.each([
      ['LEAVE', 'MEMBER', 'OWNER', false],
      ['LEAVE', 'OWNER', 'OWNER', false],
      ['LEAVE', 'OWNER', 'OWNER', true],
      ['LEAVE', 'ADMIN', undefined, true],
      ['BLOCKED', 'OWNER', 'ADMIN', false],
      ['ARCHIVE', 'OWNER', undefined, false],
      ['LEAVE_WITHOUT_OWNER', 'OWNER', undefined, true],
      ['LEAVE_WITHOUT_OWNER', 'OWNER', 'ADMIN', true],
    ] as const)(
      '%s: %s, with %s, archived: %s',
      async (outcome, role, anaRole, archived) => {
        const id = await insertShared(role, anaRole, {
          name: 'Shared',
          archived,
        });
        // Nobody who has left counts.
        const leo = await registerUser(client, 'leo');
        await insertMembership(app, id, leo.id, 'OWNER', 'REVOKED');
        const before = await readEverything(app);

        const previewed = await preview(eva).expect(200);

        expect(previewed.body).toEqual({
          canDelete: outcome !== 'BLOCKED',
          organizations: [{ id, name: 'Shared', outcome }],
        });
        expect(await readEverything(app)).toEqual(before);

        const response = await deleteAccount(eva);

        if (outcome === 'BLOCKED') {
          expectError(response, 409, 'ACCOUNT_DELETION_BLOCKED');
          expect(response.headers['set-cookie']).toBeUndefined();
          expect(await readEverything(app)).toEqual(before);
          return;
        }
        expect(response.status, response.text).toBe(204);
        expect(await readStatus(id, eva)).toBe('REVOKED');
        expect(await isArchived(id)).toBe(archived || outcome === 'ARCHIVE');
        if (anaRole !== undefined) {
          expect(await readStatus(id, ana)).toBe('ACTIVE');
        }
        const left = {
          organizationId: id,
          projectId: null,
          actorUserId: eva.id,
          action: 'member.left',
          resourceType: 'member',
          resourceId: eva.id,
          metadata: { role, reason: 'account_deleted' },
        };
        const archivedFact = {
          organizationId: id,
          projectId: null,
          actorUserId: eva.id,
          action: 'organization.archived',
          resourceType: 'organization',
          resourceId: id,
          metadata: { reason: 'last_member_left' },
        };
        expect(await readProjectActivity(dataSource)).toEqual(
          outcome === 'ARCHIVE' ? [left, archivedFact] : [left],
        );
        await expectDeleted(eva);
      },
    );

    it('are different in each organization, from the oldest to the newest', async () => {
      const ids = [
        await insertShared('OWNER', undefined, { createdAt: '2026-01-04' }),
        await insertShared('MEMBER', 'OWNER', { createdAt: '2026-01-03' }),
        await insertShared('OWNER', 'MEMBER', {
          createdAt: '2026-01-02',
          archived: true,
        }),
      ].reverse();
      // Neither where she is no longer a member, nor the ones of others.
      const left = await insertOrganizationFor(app, ana);
      await insertMembership(app, left, eva.id, 'OWNER', 'REVOKED');

      const response = await preview(eva).expect(200);

      expect(response.body).toEqual({
        canDelete: true,
        organizations: [
          { id: ids[0], name: 'Acme', outcome: 'LEAVE_WITHOUT_OWNER' },
          { id: ids[1], name: 'Acme', outcome: 'LEAVE' },
          { id: ids[2], name: 'Acme', outcome: 'ARCHIVE' },
        ],
      });
      await deleteAccount(eva).expect(204);
      for (const id of ids) {
        expect(await readStatus(id, eva)).toBe('REVOKED');
      }
      expect(await Promise.all(ids.map(isArchived))).toEqual([
        true,
        false,
        true,
      ]);
      expect(await isArchived(left)).toBe(false);
    });

    it('change nothing anywhere if only one organization is blocked', async () => {
      const shared = await insertShared('ADMIN', 'OWNER');
      await insertDependencies(app, shared, eva.id, ana.id);
      await insertShared('OWNER');
      const blocked = await insertShared('OWNER', 'MEMBER');
      await insertInvitation(app, {
        organizationId: await insertOrganizationFor(app, ana),
        invitedByUserId: ana.id,
        to: EMAIL,
      });
      const before = await readEverything(app);

      expectError(await deleteAccount(eva), 409, 'ACCOUNT_DELETION_BLOCKED');

      expect(await readEverything(app)).toEqual(before);
      await client.me(eva.token).expect(200);

      // As the consultation says, another owner is enough.
      await client
        .patch(
          `/organizations/${blocked}/members/${ana.id}`,
          { role: 'OWNER' },
          eva.token,
        )
        .expect(200);
      await deleteAccount(eva).expect(204);
    });

    it('are read with the same queries whatever the number of organizations', async () => {
      const query = vi.spyOn(dataSource, 'query');
      const count = async (): Promise<number> => {
        query.mockClear();
        await preview(eva).expect(200);
        return query.mock.calls.length;
      };
      await insertShared('OWNER', 'MEMBER');
      const one = await count();
      for (let index = 0; index < 4; index += 1) {
        await insertShared('OWNER', 'MEMBER');
      }
      expect(await count()).toBe(one);
      // The session, the organizations and their members.
      expect(one).toBe(3);
    });
  });

  describe('What is left', () => {
    it('is no personal data, except in what people wrote', async () => {
      const shared = await insertShared('ADMIN', 'OWNER');
      await insertDependencies(app, shared, eva.id, ana.id);
      const other = await insertOrganizationFor(app, ana);
      for (const status of ['PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED']) {
        await insertInvitation(app, {
          organizationId: other,
          invitedByUserId: ana.id,
          to: EMAIL.toUpperCase(),
          status,
        });
      }
      const ids = {
        organizationId: shared,
        projectId: (await insertDependencies(app, shared, ana.id, ana.id))
          .projectId,
      };
      const taskId = await insertTask(app, ids, eva.id);
      await insertComment(app, ids, taskId, eva.id);
      await dataSource.query(`UPDATE "task_comments" SET "content" = $1`, [
        `Soy ${FIRST_NAME} ${LAST_NAME}, ${EMAIL}`,
      ]);
      expect(await findColumnsWith(app, EMAIL)).toEqual([
        'invitations.invited_email',
        'task_comments.content',
        'users.email',
      ]);

      await deleteAccount(eva).expect(204);

      for (const text of [EMAIL, FIRST_NAME, LAST_NAME]) {
        expect(await findColumnsWith(app, text)).toEqual([
          'task_comments.content',
        ]);
      }
      await expectDeleted(eva);
      // The same replacement everywhere, which does not tell who it was.
      const replacement = (await readUser(eva))?.email ?? '';
      expect(replacement).not.toContain(eva.id);
      const received = (await readInvitations()).filter(
        ({ email }) => email === replacement,
      );
      expect(received.map(({ status }) => status).sort()).toEqual([
        'ACCEPTED',
        'REJECTED',
        'REVOKED',
        'REVOKED',
      ]);

      const author = {
        userId: eva.id,
        firstName: 'Usuario',
        lastName: 'eliminado',
      };
      const path = `/organizations/${shared}/projects/${ids.projectId}/tasks/${taskId}`;
      const task = await client.get(path, ana.token).expect(200);
      expect(task.body).toMatchObject({ createdBy: author });
      const comments = await client
        .get(`${path}/comments`, ana.token)
        .expect(200);
      expect(comments.body).toMatchObject({ items: [{ author }] });
    });

    it('is nothing that depended on the membership, with the facts of any departure', async () => {
      const shared = await insertShared('ADMIN', 'OWNER');
      const mine = await insertDependencies(app, shared, eva.id, ana.id);

      await deleteAccount(eva).expect(204);

      expect(await readMembership(app, shared, eva.id)).toEqual(NOTHING_LEFT);
      const facts = await readProjectActivity(dataSource);
      expect(
        facts.map(({ action, resourceId, metadata }) => ({
          action,
          resourceId,
          metadata,
        })),
      ).toEqual([
        {
          action: 'project.member_tasks_unassigned',
          resourceId: mine.projectId,
          metadata: { userId: eva.id, count: 3, reason: 'member_offboarded' },
        },
        {
          action: 'project.member_removed',
          resourceId: mine.projectId,
          metadata: { userId: eva.id, reason: 'member_offboarded' },
        },
        {
          action: 'team.member_removed',
          resourceId: mine.teamId,
          metadata: { userId: eva.id, reason: 'member_offboarded' },
        },
        {
          action: 'invitation.revoked',
          resourceId: mine.invitationId,
          metadata: { role: 'MEMBER', reason: 'inviter_offboarded' },
        },
        {
          action: 'member.left',
          resourceId: eva.id,
          metadata: { role: 'ADMIN', reason: 'account_deleted' },
        },
      ]);
    });

    it('revokes only the pending invitations that she had received', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const invite = (to: string, options: object = {}) =>
        insertInvitation(app, {
          organizationId,
          invitedByUserId: ana.id,
          to,
          ...options,
        });
      const another = await insertOrganizationFor(app, ana, 'OWNER', {
        archived: true,
      });
      const pending = await invite(EMAIL, { role: 'ADMIN' });
      const expired = await invite(EMAIL, {
        organizationId: another,
        expiresAt: 'yesterday',
      });
      const accepted = await invite(EMAIL, { status: 'ACCEPTED' });
      // `_` and `%` are not patterns.
      const others = [
        await invite(`x${EMAIL}`),
        await invite('leo@example.com'),
      ];

      await deleteAccount(eva).expect(204);

      const saved = new Map(
        (await readInvitations()).map(({ id, email, status }) => [
          id,
          { email, status },
        ]),
      );
      const email = (await readUser(eva))?.email;
      expect(saved.get(pending.id)).toEqual({ email, status: 'REVOKED' });
      expect(saved.get(expired.id)).toEqual({ email, status: 'REVOKED' });
      expect(saved.get(accepted.id)).toEqual({ email, status: 'ACCEPTED' });
      expect(others.map(({ id }) => saved.get(id))).toEqual([
        { email: `x${EMAIL}`, status: 'PENDING' },
        { email: 'leo@example.com', status: 'PENDING' },
      ]);
      const revoked = (id: string, organization: string, role: string) => ({
        organizationId: organization,
        projectId: null,
        actorUserId: null,
        action: 'invitation.revoked',
        resourceType: 'invitation',
        resourceId: id,
        metadata: { role, reason: 'invitee_account_deleted' },
      });
      const facts = await readProjectActivity(dataSource);
      expect(facts).toHaveLength(2);
      expect(facts).toEqual(
        expect.arrayContaining([
          revoked(pending.id, organizationId, 'ADMIN'),
          revoked(expired.id, another, 'MEMBER'),
        ]),
      );
      expectError(
        await client.post('/invitations/preview', { token: pending.token }),
        404,
        'INVITATION_NOT_FOUND',
      );
    });

    it.each(['ACCEPTED', 'REJECTED', 'REVOKED'])(
      'has no email where the only invitation that she received is %s',
      async (status) => {
        // She is not a member, so only the invitation leads to it.
        const { id } = await insertInvitation(app, {
          organizationId: await insertOrganizationFor(app, ana),
          invitedByUserId: ana.id,
          to: EMAIL,
          status,
        });

        await deleteAccount(eva).expect(204);

        expect(await findColumnsWith(app, EMAIL)).toEqual([]);
        const email = (await readUser(eva))?.email;
        expect(await readInvitations()).toEqual([{ id, email, status }]);
        expect(await readProjectActivity(dataSource)).toEqual([]);
      },
    );

    it('gives no access: sessions, reset links, nor the previous login', async () => {
      const other = readToken(await client.login(EMAIL).expect(200));
      const resetToken = generateSecretToken();
      await dataSource.query(
        `INSERT INTO "password_reset_tokens" ("user_id", "token_hash", "expires_at")
         VALUES ($1, $2, now() + interval '30 minutes')`,
        [eva.id, hashSecretToken(resetToken)],
      );

      const response = await deleteAccount(eva).expect(204);

      expect(response.body).toEqual({});
      expect(readSetCookie(response)).toMatchObject({
        name: 'projecthub_session',
        value: '',
        maxAge: 0,
        path: '/',
      });
      for (const token of [eva.token, other]) {
        expectError(await client.me(token), 401, 'UNAUTHENTICATED');
      }
      expectError(
        await client.post('/auth/reset-password', {
          token: resetToken,
          password: NEW_PASSWORD,
        }),
        400,
        'INVALID_RESET_TOKEN',
      );
      const [{ usable }] = await dataSource.query<[{ usable: number }]>(
        `SELECT
           (SELECT count(*)::int FROM "sessions"
            WHERE "user_id" = $1 AND "revoked_at" IS NULL)
           + (SELECT count(*)::int FROM "password_reset_tokens"
              WHERE "user_id" = $1 AND "used_at" IS NULL) AS "usable"`,
        [eva.id],
      );
      expect(usable).toBe(0);
      expectError(await client.login(EMAIL), 401, 'INVALID_CREDENTIALS');
      // Nobody else loses theirs.
      await client.me(ana.token).expect(200);
    });

    it('lets the email be registered again, as a new account with nothing', async () => {
      const shared = await insertShared('ADMIN', 'OWNER');
      const { token } = await insertInvitation(app, {
        organizationId: await insertOrganizationFor(app, ana),
        invitedByUserId: ana.id,
        to: EMAIL,
      });
      await deleteAccount(eva).expect(204);

      const again = await registerEva();

      expect(again.id).not.toBe(eva.id);
      const list = await client.get('/organizations', again.token).expect(200);
      expect(list.body).toEqual({ items: [], nextCursor: null });
      expectError(
        await client.get(`/organizations/${shared}`, again.token),
        404,
        'ORGANIZATION_NOT_FOUND',
      );
      expectError(
        await client.post('/invitations/accept', { token }, again.token),
        404,
        'INVITATION_NOT_FOUND',
      );
      expect((await preview(again).expect(200)).body).toEqual({
        canDelete: true,
        organizations: [],
      });
      await deleteAccount(again).expect(204);
      await expectDeleted(again);
    });
  });

  it('cannot be prevented by registering the addresses of deleted accounts', async () => {
    for (const name of [eva.id, eva.id.replaceAll('-', '')]) {
      await client.register({ email: `deleted-${name}@deleted.invalid` });
    }
    await deleteAccount(eva).expect(204);
    await expectDeleted(eva);
  });

  it('can be restored by nobody once the organization has no owner', async () => {
    const id = await insertShared('OWNER', 'ADMIN', { archived: true });
    await deleteAccount(eva).expect(204);
    expectError(
      await client.post(`/organizations/${id}/restore`, undefined, ana.token),
      403,
      'INSUFFICIENT_ROLE',
    );
  });

  describe('The request', () => {
    it('needs a session', async () => {
      const body = { currentPassword: PASSWORD };
      expectError(
        await client.post('/me/deletion', body),
        401,
        'UNAUTHENTICATED',
      );
    });

    it('needs the current password, and changes nothing without it', async () => {
      await insertShared('OWNER', 'MEMBER');
      const before = await readEverything(app);
      for (const body of [
        {},
        { currentPassword: 1 },
        { currentPassword: PASSWORD, force: true },
      ]) {
        expectError(
          await client.post('/me/deletion', body, eva.token),
          400,
          'VALIDATION_ERROR',
        );
      }
      // Before telling that an organization blocks it.
      const response = await deleteAccount(eva, NEW_PASSWORD);
      expectError(response, 400, 'INVALID_CURRENT_PASSWORD');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await readEverything(app)).toEqual(before);
    });

    it('is limited as the change of password, and counts apart', async () => {
      for (let count = 0; count < 5; count += 1) {
        await deleteAccount(eva, NEW_PASSWORD).expect(400);
      }
      const response = await deleteAccount(eva).expect(429);
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(14 * 60);
      await preview(eva).expect(200);
      await client
        .post(
          '/me/change-password',
          { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
          eva.token,
        )
        .expect(204);
    });

    it('computes Argon2 before the transaction', async () => {
      const { run, transactionsAfterHashing } = spyOnHashing(app);
      await deleteAccount(eva).expect(204);
      expect(transactionsAfterHashing).toEqual([0]);
      expect(run).toHaveBeenCalledTimes(1);
    });

    it('uses only the connection of the transaction', async () => {
      const shared = await insertShared('OWNER', 'OWNER');
      await insertDependencies(app, shared, eva.id, ana.id);
      await insertShared('OWNER');
      await insertInvitation(app, {
        organizationId: await insertOrganizationFor(app, ana),
        invitedByUserId: ana.id,
        to: EMAIL,
      });
      const counts = countOtherConnections(app);
      await deleteAccount(eva).expect(204);
      await client
        .post('/organizations', { name: 'New' }, ana.token)
        .expect(201);
      expect(counts).toEqual([0, 0]);
    });
  });

  describe('All or nothing', () => {
    async function expectNothingSaved(): Promise<void> {
      const before = await readEverything(app);
      await deleteAccount(eva).expect(500);
      expect(await readEverything(app)).toEqual(before);
      await client.me(eva.token).expect(200);
    }

    beforeEach(async () => {
      const shared = await insertShared('ADMIN', 'OWNER');
      await insertDependencies(app, shared, eva.id, ana.id);
      await insertShared('OWNER');
      await insertInvitation(app, {
        organizationId: await insertOrganizationFor(app, ana),
        invitedByUserId: ana.id,
        to: EMAIL,
      });
    });

    it('changes nothing if the user cannot be anonymized, the last step', async () => {
      vi.spyOn(
        app.get(UsersRepository, { strict: false }),
        'anonymize',
      ).mockRejectedValue(new Error('anonymization failed'));
      await expectNothingSaved();
    });

    it('changes nothing if the emails of the invitations cannot be replaced', async () => {
      vi.spyOn(
        app.get(InvitationsRepository, { strict: false }),
        'replaceEmail',
      ).mockRejectedValue(new Error('replacement failed'));
      await expectNothingSaved();
    });

    it.each(['member.left', 'organization.archived', 'invitation.revoked'])(
      'changes nothing if %s cannot be recorded',
      async (action) => {
        failActivity(app, action);
        await expectNothingSaved();
      },
    );

    it('changes nothing if the transaction fails at the end', async () => {
      failNextTransaction(app);
      await expectNothingSaved();
    });
  });

  describe('If the organizations change while it waits', () => {
    /**
     * Runs `change` between the first search and the locks, in the first
     * `times` attempts. Returns how many attempts there were.
     */
    function changeBeforeLocking(
      times: number,
      change: () => Promise<unknown>,
    ): () => number {
      const organizations = app.get(UserOrganizationsService, {
        strict: false,
      });
      const lockAll = organizations.lockAll.bind(organizations);
      let attempts = 0;
      vi.spyOn(organizations, 'lockAll').mockImplementation(
        async (manager, ids) => {
          attempts += 1;
          if (attempts <= times) {
            await change();
          }
          await lockAll(manager, ids);
        },
      );
      return () => attempts;
    }

    it.each([1, 2])('starts again, up to %i times', async (times) => {
      const ids: string[] = [await insertShared('OWNER')];
      const countAttempts = changeBeforeLocking(times, async () => {
        ids.push(await insertShared('OWNER'));
      });

      await deleteAccount(eva).expect(204);

      expect(countAttempts()).toBe(times + 1);
      expect(ids).toHaveLength(times + 1);
      for (const id of ids) {
        expect(await readStatus(id, eva)).toBe('REVOKED');
        expect(await isArchived(id)).toBe(true);
      }
      // Only what the last attempt did.
      expect(await readProjectActivity(dataSource)).toHaveLength(
        2 * ids.length,
      );
    });

    it('starts again for an invitation too', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const countAttempts = changeBeforeLocking(1, () =>
        insertInvitation(app, {
          organizationId,
          invitedByUserId: ana.id,
          to: EMAIL,
        }),
      );

      await deleteAccount(eva).expect(204);

      expect(countAttempts()).toBe(2);
      expect(await findColumnsWith(app, EMAIL)).toEqual([]);
    });

    it('does not start again if there are only fewer', async () => {
      const shared = await insertShared('MEMBER', 'OWNER');
      const countAttempts = changeBeforeLocking(1, () =>
        client
          .post(`/organizations/${shared}/leave`, undefined, eva.token)
          .expect(204),
      );
      await deleteAccount(eva).expect(204);
      expect(countAttempts()).toBe(1);
      expect(await readProjectActivity(dataSource)).toHaveLength(1);
    });

    it('gives up after three attempts, without changing anything', async () => {
      // It goes before the blocked ones, which were not even looked at.
      await insertShared('OWNER', 'MEMBER');
      let latest: unknown;
      const countAttempts = changeBeforeLocking(Infinity, async () => {
        await insertShared('OWNER');
        latest = await readEverything(app);
      });

      const response = await deleteAccount(eva);

      expectError(response, 409, 'ACCOUNT_DELETION_CONFLICT');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(countAttempts()).toBe(3);
      expect(await readEverything(app)).toEqual(latest);
      await client.me(eva.token).expect(200);
    });
  });

  describe('Locks', () => {
    /** Whether someone else has the row locked. */
    async function isLocked(table: string, id: string): Promise<boolean> {
      try {
        await dataSource.query(
          `SELECT 1 FROM "${table}" WHERE "id" = $1 FOR UPDATE NOWAIT`,
          [id],
        );
        return false;
      } catch (error: unknown) {
        expect(error).toMatchObject({ code: '55P03' });
        return true;
      }
    }

    it('go by id, whatever the age of the organizations, and then the user', async () => {
      const ids: string[] = [];
      for (let day = 1; day <= 4; day += 1) {
        ids.push(
          await insertShared('OWNER', undefined, {
            createdAt: `2026-01-0${day}`,
          }),
        );
      }
      const [first = '', second = '', third = '', fourth = ''] = ids.sort();
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(
          `SELECT 1 FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          [third],
        );
        const deletion = deleteAccount(eva).then((response) => response);
        await waitForLock(dataSource);

        expect([
          await isLocked('organizations', first),
          await isLocked('organizations', second),
          await isLocked('organizations', fourth),
          await isLocked('users', eva.id),
        ]).toEqual([true, true, false, false]);

        await other.commitTransaction();
        expect((await deletion).status).toBe(204);
      } finally {
        if (other.isTransactionActive) {
          await other.rollbackTransaction();
        }
        await other.release();
      }
    });
  });

  describe('Simultaneous changes', () => {
    type Calls = [() => request.Test, () => request.Test];
    type Responses = [request.Response, request.Response];

    function toPair([first, second]: request.Response[]): Responses {
      if (first === undefined || second === undefined) {
        throw new Error('Two responses were expected');
      }
      return [first, second];
    }

    /** Both wait for the organizations, and get them in that order. */
    async function raceForOrganizations(...calls: Calls): Promise<Responses> {
      return toPair(
        await sendWhileHolding(dataSource, LOCK_ORGANIZATIONS, [], ...calls),
      );
    }

    /** Both wait for the users, and get them in that order. */
    async function raceForUsers(...calls: Calls): Promise<Responses> {
      return toPair(await sendDuringLock(dataSource, [], ...calls));
    }

    function expectStatus(response: request.Response, status: number): void {
      expect(response.status, response.text).toBe(status);
    }

    afterEach(async () => {
      expect(await readBrokenRules(app)).toEqual({
        ghosts: 0,
        withoutOwner: 0,
      });
    });

    describe('with a new organization', () => {
      const create = () =>
        client.post('/organizations', { name: 'Last' }, eva.token);

      it('take her out of it if it goes first', async () => {
        const [created, deleted] = await raceForUsers(create, () =>
          deleteAccount(eva),
        );
        expectStatus(created, 201);
        expectStatus(deleted, 204);
        const { id } = created.body as { id: string };
        expect(await readStatus(id, eva)).toBe('REVOKED');
        expect(await isArchived(id)).toBe(true);
        await expectDeleted(eva);
      });

      it('do not create it if it goes after', async () => {
        const [deleted, created] = await raceForUsers(
          () => deleteAccount(eva),
          create,
        );
        expectStatus(deleted, 204);
        expectError(created, 401, 'UNAUTHENTICATED');
        expect(await dataSource.query(`SELECT 1 FROM "organizations"`)).toEqual(
          [],
        );
        expect(await readProjectActivity(dataSource)).toEqual([]);
      });
    });

    describe('with an invitation that she accepts', () => {
      let organizationId: string;
      let token: string;
      const accept = () =>
        client.post('/invitations/accept', { token }, eva.token);

      beforeEach(async () => {
        organizationId = await insertOrganizationFor(app, ana);
        ({ token } = await insertInvitation(app, {
          organizationId,
          invitedByUserId: ana.id,
          to: EMAIL,
        }));
      });

      it('take her out of it if it goes first', async () => {
        const [accepted, deleted] = await raceForOrganizations(accept, () =>
          deleteAccount(eva),
        );
        expectStatus(accepted, 200);
        expectStatus(deleted, 204);
        expect(await readStatus(organizationId, eva)).toBe('REVOKED');
        expect(await findColumnsWith(app, EMAIL)).toEqual([]);
      });

      it('do not add her if it goes after', async () => {
        const [deleted, accepted] = await raceForOrganizations(
          () => deleteAccount(eva),
          accept,
        );
        expectStatus(deleted, 204);
        expectError(accepted, 404, 'INVITATION_NOT_FOUND');
        expect(await readStatus(organizationId, eva)).toBeUndefined();
      });
    });

    it('leave pending an invitation saved after the last search, for whoever registers the email', async () => {
      const shared = await insertShared('MEMBER', 'OWNER');
      const inviting = await insertOrganizationFor(app, ana);
      const reached = createSignal();
      const release = createSignal();
      const invitee = app.get(InviteeAnonymizationService, { strict: false });
      const anonymize = invitee.anonymize.bind(invitee);
      // Before its invitations change: only the locked organizations count.
      vi.spyOn(invitee, 'anonymize').mockImplementationOnce(async (...args) => {
        reached.resolve();
        await release.promise;
        await anonymize(...args);
      });

      const deletion = deleteAccount(eva).then((response) => response);
      await reached.promise;
      // Neither organization is locked: the deletion does not know them.
      const invited = await client.post(
        `/organizations/${inviting}/invitations`,
        { email: EMAIL, role: 'MEMBER' },
        ana.token,
      );
      expectStatus(invited, 201);
      const another = await insertOrganizationFor(app, ana);
      const { token, id } = await insertInvitation(app, {
        organizationId: another,
        invitedByUserId: ana.id,
        to: EMAIL,
      });
      // It waits for the user, whose account is no longer there afterwards.
      const accepting = client
        .post('/invitations/accept', { token }, eva.token)
        .then((response) => response);
      await waitForLock(dataSource);
      release.resolve();

      expectStatus(await deletion, 204);
      expectError(await accepting, 401, 'UNAUTHENTICATED');
      expect(await readStatus(another, eva)).toBeUndefined();
      expect(await readStatus(shared, eva)).toBe('REVOKED');
      const pending = (await readInvitations()).filter(
        ({ email }) => email === EMAIL,
      );
      expect(pending).toHaveLength(2);
      expect(pending).toContainEqual({ id, email: EMAIL, status: 'PENDING' });

      const again = await registerEva();
      await client
        .post('/invitations/accept', { token }, again.token)
        .expect(200);
      expect(await readStatus(another, again)).toBe('ACTIVE');
    });

    describe('with a login', () => {
      const login = () => client.login(EMAIL);

      it('end its session if it goes first', async () => {
        const [loggedIn, deleted] = await raceForUsers(login, () =>
          deleteAccount(eva),
        );
        expectStatus(loggedIn, 200);
        expectStatus(deleted, 204);
        expectError(
          await client.me(readToken(loggedIn)),
          401,
          'UNAUTHENTICATED',
        );
      });

      it('reject it if it goes after', async () => {
        const [deleted, loggedIn] = await raceForUsers(
          () => deleteAccount(eva),
          login,
        );
        expectStatus(deleted, 204);
        expectError(loggedIn, 401, 'INVALID_CREDENTIALS');
      });
    });

    describe('with a change of password', () => {
      const change = () =>
        client.post(
          '/me/change-password',
          { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
          eva.token,
        );

      it('do not delete the account if it goes first', async () => {
        const shared = await insertShared('MEMBER', 'OWNER');
        const [changed, deleted] = await raceForUsers(change, () =>
          deleteAccount(eva),
        );
        expectStatus(changed, 204);
        expectError(deleted, 400, 'INVALID_CURRENT_PASSWORD');
        expect(await readStatus(shared, eva)).toBe('ACTIVE');
        await deleteAccount(eva, NEW_PASSWORD).expect(204);
      });

      it('reject it if it goes after', async () => {
        const [deleted, changed] = await raceForUsers(
          () => deleteAccount(eva),
          change,
        );
        expectStatus(deleted, 204);
        expectError(changed, 401, 'UNAUTHENTICATED');
        await expectDeleted(eva);
      });
    });

    it.each([
      [
        'her session ends',
        `UPDATE "sessions" SET "revoked_at" = now()`,
        401,
        'UNAUTHENTICATED',
      ],
      [
        'her account is disabled',
        `UPDATE "users" SET "status" = 'DISABLED'`,
        401,
        'UNAUTHENTICATED',
      ],
      [
        'her password changes',
        `UPDATE "users" SET "password_hash" = 'another'`,
        400,
        'INVALID_CURRENT_PASSWORD',
      ],
    ] as const)(
      'do not delete the account if %s, even if it is also blocked',
      async (_what, change, status, code) => {
        const blocked = await insertShared('OWNER', 'MEMBER');
        const [deleted] = await sendDuringLock(dataSource, [change], () =>
          deleteAccount(eva),
        );
        expectError(deleted, status, code);
        expect(await readStatus(blocked, eva)).toBe('ACTIVE');
        expect((await readUser(eva))?.email).toBe(EMAIL);
      },
    );

    describe('with someone who removes her', () => {
      let shared: string;
      const remove = () =>
        client.delete(`/organizations/${shared}/members/${eva.id}`, ana.token);

      beforeEach(async () => {
        shared = await insertShared('ADMIN', 'OWNER');
        await insertDependencies(app, shared, eva.id, ana.id);
      });

      it('take her out only once if it goes first', async () => {
        const [removed, deleted] = await raceForOrganizations(remove, () =>
          deleteAccount(eva),
        );
        expectStatus(removed, 204);
        expectStatus(deleted, 204);
        const actions = (await readProjectActivity(dataSource)).map(
          ({ action }) => action,
        );
        expect(actions).toContain('member.removed');
        expect(actions).not.toContain('member.left');
        await expectDeleted(eva);
      });

      it('take her out only once if it goes after', async () => {
        const [deleted, removed] = await raceForOrganizations(
          () => deleteAccount(eva),
          remove,
        );
        expectStatus(deleted, 204);
        expectError(removed, 404, 'MEMBER_NOT_FOUND');
        expect(await readMembership(app, shared, eva.id)).toEqual(NOTHING_LEFT);
      });
    });

    describe('with the other owner, who leaves', () => {
      let shared: string;
      const leave = () =>
        client.post(`/organizations/${shared}/leave`, undefined, ana.token);

      beforeEach(async () => {
        shared = await insertShared('OWNER', 'OWNER');
      });

      it('archive the organization if nobody else is left', async () => {
        const [left, deleted] = await raceForOrganizations(leave, () =>
          deleteAccount(eva),
        );
        expectStatus(left, 204);
        expectStatus(deleted, 204);
        expect(await isArchived(shared)).toBe(true);
      });

      it('are blocked if there are other members', async () => {
        const leo = await registerUser(client, 'leo');
        await insertMembership(app, shared, leo.id, 'MEMBER');
        const [left, deleted] = await raceForOrganizations(leave, () =>
          deleteAccount(eva),
        );
        expectStatus(left, 204);
        expectError(deleted, 409, 'ACCOUNT_DELETION_BLOCKED');
        expect(await readStatus(shared, eva)).toBe('ACTIVE');
      });

      it('do not let them leave if they go after', async () => {
        const [deleted, left] = await raceForOrganizations(
          () => deleteAccount(eva),
          leave,
        );
        expectStatus(deleted, 204);
        expectError(left, 409, 'LAST_OWNER');
        expect(await readStatus(shared, ana)).toBe('ACTIVE');
      });
    });

    it.each([
      ['with', true],
      ['without', false],
    ])(
      'delete the same account only once, %s an organization',
      async (_with, shared) => {
        if (shared) {
          await insertShared('OWNER');
        }
        const race = shared ? raceForOrganizations : raceForUsers;
        const [first, second] = await race(
          () => deleteAccount(eva),
          () => deleteAccount(eva),
        );
        expectStatus(first, 204);
        expectError(second, 401, 'UNAUTHENTICATED');
        expect(await readProjectActivity(dataSource)).toHaveLength(
          shared ? 2 : 0,
        );
      },
    );

    describe('of the two owners of the same organizations', () => {
      let ids: string[];

      beforeEach(async () => {
        ids = [
          await insertShared('OWNER', 'OWNER', { createdAt: '2026-01-02' }),
          await insertShared('OWNER', 'OWNER', { createdAt: '2026-01-01' }),
        ];
      });

      it.each([
        ['one', false],
        ['the other', true],
      ])(
        'archive them with the last one, if %s goes first',
        async (_who, reversed) => {
          const users = reversed ? [eva, ana] : [ana, eva];
          const [one = ana, another = eva] = users;
          const [first, second] = await raceForOrganizations(
            () => deleteAccount(one),
            () => deleteAccount(another),
          );
          expectStatus(first, 204);
          expectStatus(second, 204);
          for (const id of ids) {
            expect(await isArchived(id)).toBe(true);
          }
        },
      );

      it('keep the last one if there are other members', async () => {
        const leo = await registerUser(client, 'leo');
        await insertMembership(app, ids[1] ?? '', leo.id, 'MEMBER');
        const [first, second] = await raceForOrganizations(
          () => deleteAccount(ana),
          () => deleteAccount(eva),
        );
        expectStatus(first, 204);
        expectError(second, 409, 'ACCOUNT_DELETION_BLOCKED');
        for (const id of ids) {
          expect(await readStatus(id, eva)).toBe('ACTIVE');
          expect(await isArchived(id)).toBe(false);
        }
      });

      it('do not block each other when nobody orders them', async () => {
        const responses = await Promise.all([
          deleteAccount(ana),
          deleteAccount(eva),
        ]);
        expect(responses.map(({ status }) => status)).toEqual([204, 204]);
      });
    });
  });

  describe('The index of the invited email', () => {
    it('finds the invitations to an email without reading the table', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      await dataSource.query(
        `INSERT INTO "invitations"
           ("organization_id", "invited_email", "role", "token_hash", "invited_by_user_id", "status", "expires_at")
         SELECT $1, 'person' || n || '@example.com', 'MEMBER', 'hash' || n, $2, 'REVOKED', now()
         FROM generate_series(1, 3000) n`,
        [organizationId, ana.id],
      );
      await dataSource.query('ANALYZE "invitations"');
      const invitations = app.get(InvitationsRepository, { strict: false });
      const query = vi.spyOn(dataSource.manager, 'query');
      const email = 'person7@example.com';
      expect(
        await invitations.findOrganizationIdsByEmail(dataSource.manager, email),
      ).toEqual([organizationId]);
      const [sql, parameters] = query.mock.calls[0] ?? [''];
      query.mockRestore();

      const plan = await dataSource.query<Array<{ 'QUERY PLAN': string }>>(
        `EXPLAIN ${sql}`,
        parameters,
      );
      const text = plan.map((line) => line['QUERY PLAN']).join('\n');
      expect(text).toContain('idx_invitations_invited_email_lower');
      expect(text).not.toContain('Seq Scan');
    });

    it('is added and reverted without touching the data', async () => {
      const databaseUrl = inject('databaseUrl');
      const name = `email_index_${randomUUID().replaceAll('-', '')}`;
      const url = new URL(databaseUrl);
      url.pathname = `/${name}`;
      const admin = new pg.Client({ connectionString: databaseUrl });
      await admin.connect();
      let temporary: DataSource | undefined;
      try {
        await admin.query(`CREATE DATABASE "${name}"`);
        const source = await new DataSource({
          ...buildDatabaseOptions(url.toString()),
          migrations: [
            migrationFiles(
              join(import.meta.dirname, '../src/common/database/migrations'),
            ),
          ],
        }).initialize();
        temporary = source;
        const readIndexes = () =>
          source.query<Array<{ indexdef: string }>>(
            `SELECT indexdef FROM pg_indexes
             WHERE indexname = 'idx_invitations_invited_email_lower'`,
          );
        const applied = await source.runMigrations();
        expect(applied.at(-1)?.name).toBe('AddInvitedEmailIndex1798848000000');
        const created = await readIndexes();
        expect(created).toEqual([
          {
            indexdef:
              'CREATE INDEX idx_invitations_invited_email_lower ON public.invitations USING btree (lower(invited_email))',
          },
        ]);
        await source.query(
          `WITH u AS (
             INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
             VALUES ('ana@example.com', 'hash', 'Ana', 'García', 'ACTIVE') RETURNING "id"
           ), o AS (
             INSERT INTO "organizations" ("name", "slug") VALUES ('Acme', 'acme') RETURNING "id"
           ), m AS (
             INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "status")
             SELECT o."id", u."id", 'OWNER', 'ACTIVE' FROM o, u
             RETURNING "organization_id", "user_id"
           )
           INSERT INTO "invitations"
             ("organization_id", "invited_email", "role", "token_hash", "invited_by_user_id", "status", "expires_at")
           SELECT "organization_id", 'Leo@example.com', 'MEMBER', 'hash', "user_id", 'PENDING', now() FROM m`,
        );

        await source.undoLastMigration();
        expect(await readIndexes()).toEqual([]);
        const again = await source.runMigrations();
        expect(again.map((migration) => migration.name)).toEqual([
          'AddInvitedEmailIndex1798848000000',
        ]);
        expect(await readIndexes()).toEqual(created);
        expect(
          await source.query(`SELECT "invited_email" FROM "invitations"`),
        ).toEqual([{ invited_email: 'Leo@example.com' }]);
      } finally {
        await temporary?.destroy();
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.end();
      }
    });
  });

  it('is documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    expect(describePath(document, '/me/deletion')).toEqual([
      ['get', [], ['200', '401']],
      ['post', [], ['204', '400', '401', '403', '409', '429']],
    ]);
    const { outcome } = (document.components.schemas[
      'OrganizationDepartureResponseDto'
    ]?.properties ?? {}) as {
      outcome?: { enum: string[]; description: string };
    };
    expect(outcome?.enum).toEqual([
      'LEAVE',
      'BLOCKED',
      'ARCHIVE',
      'LEAVE_WITHOUT_OWNER',
    ]);
    for (const value of outcome?.enum ?? []) {
      expect(outcome?.description).toContain(`\`${value}\``);
    }
  });
});
