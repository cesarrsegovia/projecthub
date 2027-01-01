import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, type EntityManager } from 'typeorm';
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
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../src/common/tokens/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { InvitationsRepository } from '../src/modules/organizations/persistence/invitations.repository.js';
import { OrganizationMembershipsRepository } from '../src/modules/organizations/persistence/organization-memberships.repository.js';
import { readActivity } from './support/activity.js';
import { readApiDocument } from './support/api-document.js';
import {
  captureStdout,
  type CapturedStdout,
} from './support/capture-stdout.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertInvitation as insertTestInvitation,
  readInvitationToken,
  type NewTestInvitation,
} from './support/invitations.js';
import { waitForMessageFor } from './support/mailpit.js';
import {
  insertMembership,
  insertOrganization,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
  waitForLock,
} from './support/wait-for-lock.js';

const ARCHIVE = `UPDATE "organizations" SET "archived_at" = now()`;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const EVA_EMAIL = 'eva@example.com';
const ROUTES = ['preview', 'accept', 'reject'] as const;
const ANSWERS = ['accept', 'reject'] as const;

type Route = (typeof ROUTES)[number];

describe('Received invitations', () => {
  useTestEnv({ LOG_LEVEL: 'trace', SMTP_URL: inject('smtpUrl') });

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let stdout: CapturedStdout;
  /** Owner of the organization. */
  let ana: TestUser;
  /** The one who is invited. */
  let eva: TestUser;
  let organizationId: string;

  beforeEach(async () => {
    stdout = captureStdout();
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    eva = await registerUser(client, 'eva');
    organizationId = await insertOrganization(app, { name: 'Globex' });
    await insertMembership(app, organizationId, ana.id, 'OWNER');
  });

  afterEach(async () => {
    await app.close();
    stdout.restore();
  });

  function call(route: Route, token: unknown, user = eva): request.Test {
    return client.post(
      `/invitations/${route}`,
      { token },
      route === 'preview' ? undefined : user.token,
    );
  }

  const preview = (token: unknown) => call('preview', token);
  const accept = (token: unknown, user?: TestUser) =>
    call('accept', token, user);
  const reject = (token: unknown, user?: TestUser) =>
    call('reject', token, user);

  function manage(method: 'resend' | 'revoke', id: string): request.Test {
    const path = `/organizations/${organizationId}/invitations/${id}`;
    return method === 'resend'
      ? client.post(`${path}/resend`, {}, ana.token)
      : client.delete(path, ana.token);
  }

  /** Straight into the database, without an email. */
  function insertInvitation(
    invitation: Partial<NewTestInvitation> = {},
  ): Promise<{ id: string; token: string }> {
    return insertTestInvitation(app, {
      organizationId,
      invitedByUserId: ana.id,
      to: EVA_EMAIL,
      ...invitation,
    });
  }

  /** Everything that an answer writes. */
  function readSavedState(): Promise<unknown[]> {
    return Promise.all(
      [
        'organizations',
        'organization_memberships',
        'invitations',
        'activity_logs',
      ].map((table) =>
        dataSource.query<unknown>(`SELECT * FROM "${table}" ORDER BY "id"`),
      ),
    );
  }

  async function readStatus(id: string): Promise<string | undefined> {
    const [invitation] = await dataSource.query<Array<{ status: string }>>(
      `SELECT "status" FROM "invitations" WHERE "id" = $1`,
      [id],
    );
    return invitation?.status;
  }

  function readMemberships({ id }: TestUser) {
    return dataSource.query<
      Array<{
        role: OrganizationRole;
        status: string;
        joinedAt: Date;
        revokedAt: Date | null;
      }>
    >(
      `SELECT "role", "status", "joined_at" AS "joinedAt", "revoked_at" AS "revokedAt"
       FROM "organization_memberships"
       WHERE "organization_id" = $1 AND "user_id" = $2`,
      [organizationId, id],
    );
  }

  function joined(invitationId: string, role = 'MEMBER'): object {
    return {
      organization_id: organizationId,
      actor_user_id: eva.id,
      action: 'member.joined',
      resource_type: 'member',
      resource_id: eva.id,
      metadata: { role, invitationId },
    };
  }

  function fact(
    action: string,
    invitationId: string,
    actorUserId: string | null,
  ): object {
    return {
      organization_id: organizationId,
      actor_user_id: actorUserId,
      action,
      resource_type: 'invitation',
      resource_id: invitationId,
      metadata: { role: 'MEMBER' },
    };
  }

  it('go from the email to the membership', async () => {
    const email = `invitada-${randomUUID()}@example.com`;
    await client
      .post(
        `/organizations/${organizationId}/invitations`,
        { email, role: 'PROJECT_MANAGER' },
        ana.token,
      )
      .expect(201);
    const token = readInvitationToken(await waitForMessageFor(email));

    const seen = await preview(token).expect(200);
    expect(seen.body).toEqual({
      organizationName: 'Globex',
      inviterName: 'Ana García',
      role: 'PROJECT_MANAGER',
      email,
      expiresAt: expect.stringMatching(ISO_DATE) as string,
    });

    const session = await client.register({ email });
    const before = await client.get('/organizations', session);
    expect(before.body).toEqual({ items: [], nextCursor: null });
    const accepted = await client
      .post('/invitations/accept', { token }, session)
      .expect(200);

    expect(accepted.body).toEqual({
      id: organizationId,
      name: 'Globex',
      slug: expect.any(String) as string,
      role: 'PROJECT_MANAGER',
      archivedAt: null,
      createdAt: expect.stringMatching(ISO_DATE) as string,
    });
    const after = await client.get('/organizations', session);
    expect(after.body).toEqual({ items: [accepted.body], nextCursor: null });
    await client
      .get(`/organizations/${organizationId}/members`, session)
      .expect(200);
  });

  describe('Preview', () => {
    it('does not change anything, nor needs a session', async () => {
      const { token } = await insertInvitation();
      const before = await readSavedState();
      await preview(token).expect(200);
      await preview(token).expect(200);
      expect(await readSavedState()).toEqual(before);
    });

    it('names the inviter even if they have left', async () => {
      const { token } = await insertInvitation();
      await dataSource.query(
        `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now()`,
      );
      await dataSource.query(
        `UPDATE "users" SET "status" = 'DISABLED' WHERE "id" = $1`,
        [ana.id],
      );
      const response = await preview(token).expect(200);
      expect(response.body).toMatchObject({ inviterName: 'Ana García' });
    });

    it('names whoever resent it last', async () => {
      const to = `invitada-${randomUUID()}@example.com`;
      const { id } = await insertInvitation({ to });
      const leo = await registerUser(client, 'leo');
      await dataSource.query(
        `UPDATE "users" SET "first_name" = 'Leo' WHERE "id" = $1`,
        [leo.id],
      );
      await insertMembership(app, organizationId, leo.id, 'ADMIN');
      await client
        .post(
          `/organizations/${organizationId}/invitations/${id}/resend`,
          {},
          leo.token,
        )
        .expect(200);

      const token = readInvitationToken(await waitForMessageFor(to));
      const response = await preview(token).expect(200);
      expect(response.body).toMatchObject({ inviterName: 'Leo García' });
    });
  });

  describe('Acceptance', () => {
    it('creates the membership with the invited role', async () => {
      const { id, token } = await insertInvitation({ role: 'ADMIN' });

      await accept(token).expect(200);

      expect(await readMemberships(eva)).toEqual([
        {
          role: 'ADMIN',
          status: 'ACTIVE',
          joinedAt: expect.any(Date) as Date,
          revokedAt: null,
        },
      ]);
      expect(await readStatus(id)).toBe('ACCEPTED');
      const [invitation] = await dataSource.query<[{ recent: boolean }]>(
        `SELECT "accepted_at" > now() - interval '1 minute' AS "recent" FROM "invitations"`,
      );
      expect(invitation.recent).toBe(true);
      expect(await readActivity(dataSource)).toEqual([joined(id, 'ADMIN')]);
    });

    it('activates a revoked membership with the invited role and a new date', async () => {
      await insertMembership(
        app,
        organizationId,
        eva.id,
        'ADMIN',
        'REVOKED',
        '2020-01-01T00:00:00Z',
      );
      const { id, token } = await insertInvitation();

      const response = await accept(token).expect(200);

      expect(response.body).toMatchObject({
        id: organizationId,
        role: 'MEMBER',
      });
      const memberships = await readMemberships(eva);
      expect(memberships).toMatchObject([
        { role: 'MEMBER', status: 'ACTIVE', revokedAt: null },
      ]);
      expect(memberships[0]?.joinedAt.getTime()).toBeGreaterThan(
        Date.now() - 60_000,
      );
      expect(await readActivity(dataSource)).toEqual([joined(id)]);
    });

    it('changes nothing for an active member', async () => {
      await insertMembership(app, organizationId, eva.id, 'PROJECT_MANAGER');
      const { token } = await insertInvitation({ role: 'ADMIN' });
      const before = await readSavedState();

      expectError(await accept(token), 409, 'ALREADY_MEMBER');
      expect(await readSavedState()).toEqual(before);
    });

    it('dates the membership by when it is saved, not by when its transaction began', async () => {
      const leo = await registerUser(client, 'leo');
      const transactions = app.get(TransactionRunner, { strict: false });
      const memberships = app.get(OrganizationMembershipsRepository, {
        strict: false,
      });
      const join = (manager: EntityManager, { id }: TestUser) =>
        memberships.activate(manager, organizationId, id, 'MEMBER');

      await transactions.run(async (first) => {
        // It begins here, before the other one.
        await first.query('SELECT now()');
        await transactions.run((second) => join(second, leo));
        await join(first, eva);
      });

      const joinedInOrder = await dataSource.query<unknown[]>(
        `SELECT "user_id" AS "id" FROM "organization_memberships"
         WHERE "user_id" <> $1 ORDER BY "joined_at"`,
        [ana.id],
      );
      expect(joinedInOrder).toEqual([{ id: leo.id }, { id: eva.id }]);
    });

    it('dates accepted_at by when it is accepted, not by when its transaction began', async () => {
      const firstInv = await insertInvitation({ to: 'first@example.com' });
      const secondInv = await insertInvitation({ to: 'second@example.com' });
      const transactions = app.get(TransactionRunner, { strict: false });
      const invitations = app.get(InvitationsRepository, { strict: false });

      await transactions.run(async (outer) => {
        await outer.query('SELECT now()');
        await transactions.run((inner) =>
          invitations.accept(inner, organizationId, secondInv.id),
        );
        await invitations.accept(outer, organizationId, firstInv.id);
      });

      const acceptedInOrder = await dataSource.query<Array<{ id: string }>>(
        `SELECT "id" FROM "invitations"
         WHERE "status" = 'ACCEPTED'
         ORDER BY "accepted_at" ASC`,
      );
      expect(acceptedInOrder).toEqual([
        { id: secondInv.id },
        { id: firstInv.id },
      ]);
    });

    it('joins only that organization', async () => {
      const other = await insertOrganization(app);
      await insertMembership(app, other, eva.id, 'OWNER', 'REVOKED');
      const { token } = await insertInvitation();
      await accept(token).expect(200);
      await client.get(`/organizations/${other}`, eva.token).expect(404);
    });
  });

  it('are rejected without an author, and the same email can be invited again', async () => {
    const { id, token } = await insertInvitation();

    const response = await reject(token).expect(204);

    expect(response.text).toBe('');
    expect(await readStatus(id)).toBe('REJECTED');
    expect(await readMemberships(eva)).toEqual([]);
    expect(await readActivity(dataSource)).toEqual([
      fact('invitation.rejected', id, null),
    ]);
    await accept((await insertInvitation()).token).expect(200);
  });

  describe.each(ROUTES)('%s', (route) => {
    it('answers the same 404 to every token that does not work', async () => {
      const { id, token: replaced } = await insertInvitation();
      await manage('resend', id).expect(200);
      const tokens: Array<[string, string]> = [
        ['replaced', replaced],
        ['unknown', generateSecretToken()],
        ['empty', ''],
        ['malformed', 'probe'],
        ['null character', '\0'],
        ['its hash', hashSecretToken(replaced)],
        [
          'expired',
          (
            await insertInvitation({
              to: 'vencida@example.com',
              expiresAt: 'yesterday',
            })
          ).token,
        ],
      ];
      for (const status of ['ACCEPTED', 'REJECTED', 'REVOKED']) {
        tokens.push([status, (await insertInvitation({ status })).token]);
      }
      const before = await readSavedState();

      for (const archived of [false, true]) {
        if (archived) {
          await dataSource.query(ARCHIVE);
        }
        for (const [name, token] of tokens) {
          const response = await call(route, token);
          const { requestId, ...body } = response.body as Record<
            string,
            unknown
          >;
          expect(requestId, name).toEqual(expect.any(String));
          expect(body, name).toEqual({
            statusCode: 404,
            code: 'INVITATION_NOT_FOUND',
            message: 'Invitation not found',
          });
        }
        if (!archived) {
          expect(await readSavedState()).toEqual(before);
        }
      }
    });

    it('is rejected while the organization is archived, and works once restored', async () => {
      const { token } = await insertInvitation();
      await dataSource.query(ARCHIVE);
      const before = await readSavedState();

      expectError(await call(route, token), 409, 'ORGANIZATION_ARCHIVED');
      expect(await readSavedState()).toEqual(before);

      await client
        .post(`/organizations/${organizationId}/restore`, {}, ana.token)
        .expect(200);
      await call(route, token).expect(route === 'reject' ? 204 : 200);
    });

    it('accepts the token only as a text in the body', async () => {
      const { token } = await insertInvitation();
      for (const body of [{}, { token: null }, { token: [token] }]) {
        expectError(
          await client.post(`/invitations/${route}`, body, eva.token),
          400,
          'VALIDATION_ERROR',
        );
      }
      expectError(
        await client.post(
          `/invitations/${route}?token=${token}`,
          {},
          eva.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
    });

    it('is limited to 30 every 15 minutes', async () => {
      for (let count = 0; count < 30; count += 1) {
        await call(route, 'probe').expect(404);
      }
      const response = await call(route, 'probe', ana).expect(429);
      expect(response.headers['retry-after']).toBeDefined();
      // Each route counts on its own.
      const other = route === 'preview' ? 'accept' : 'preview';
      await call(other, 'probe').expect(404);
    });
  });

  describe.each(ANSWERS)('%s', (route) => {
    it('needs a session', async () => {
      const { token } = await insertInvitation();
      await client.post(`/invitations/${route}`, { token }).expect(401);
    });

    it('is only for the invited email, and does not tell which one it is', async () => {
      const { token } = await insertInvitation();
      const leo = await registerUser(client, 'leo');
      const before = await readSavedState();

      for (const user of [leo, ana]) {
        const response = await call(route, token, user);
        expectError(response, 403, 'INVITATION_EMAIL_MISMATCH');
        expect(response.text).not.toContain('eva');
      }
      expect(await readSavedState()).toEqual(before);
      // Nor does it tell them that the organization is archived.
      await dataSource.query(ARCHIVE);
      expectError(
        await call(route, token, leo),
        403,
        'INVITATION_EMAIL_MISMATCH',
      );
    });

    it('compares the emails without distinguishing case', async () => {
      const { token } = await insertInvitation({ to: 'EVA@Example.com' });
      await dataSource.query(
        `UPDATE "users" SET "email" = 'Eva@example.COM' WHERE "id" = $1`,
        [eva.id],
      );
      await call(route, token).expect(route === 'reject' ? 204 : 200);
    });

    it('saves nothing if the activity cannot be recorded', async () => {
      const { token } = await insertInvitation();
      const before = await readSavedState();
      vi.spyOn(
        app.get(ActivityService, { strict: false }),
        'record',
      ).mockRejectedValue(new Error('activity failed'));
      await call(route, token).expect(500);
      expect(await readSavedState()).toEqual(before);
    });

    it('records nothing if the transaction fails at the end', async () => {
      const { token } = await insertInvitation();
      const before = await readSavedState();
      failNextTransaction(app);
      await call(route, token).expect(500);
      expect(await readSavedState()).toEqual(before);
    });

    it.each([
      [
        'expires',
        `UPDATE "invitations" SET "expires_at" = clock_timestamp()`,
        404,
        'INVITATION_NOT_FOUND',
      ],
      [
        'is revoked',
        `UPDATE "invitations" SET "status" = 'REVOKED'`,
        404,
        'INVITATION_NOT_FOUND',
      ],
      [
        'gets another token',
        `UPDATE "invitations" SET "token_hash" = 'another'`,
        404,
        'INVITATION_NOT_FOUND',
      ],
      [
        'changes its email',
        `UPDATE "invitations" SET "invited_email" = 'leo@example.com'`,
        403,
        'INVITATION_EMAIL_MISMATCH',
      ],
      ['is of an archived one', ARCHIVE, 409, 'ORGANIZATION_ARCHIVED'],
    ])(
      'checks everything again if it %s while waiting',
      async (_change, change, status, code) => {
        const { token } = await insertInvitation();
        const [response] = await sendWhileHolding(
          dataSource,
          LOCK_ORGANIZATIONS,
          [change],
          () => call(route, token),
        );
        expectError(response, status, code);
        expect(await readMemberships(eva)).toEqual([]);
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );
  });

  it('are not shown to whoever registers the email without having the link', async () => {
    const { id } = await insertInvitation();

    const response = await client.get('/organizations', eva.token).expect(200);
    expect(response.body).toEqual({ items: [], nextCursor: null });
    for (const path of ['', '/invitations', '/members']) {
      expectError(
        await client.get(`/organizations/${organizationId}${path}`, eva.token),
        404,
        'ORGANIZATION_NOT_FOUND',
      );
    }
    for (const route of ROUTES) {
      for (const guess of [id, EVA_EMAIL, generateSecretToken()]) {
        expectError(await call(route, guess), 404, 'INVITATION_NOT_FOUND');
      }
    }
    expect(await readStatus(id)).toBe('PENDING');
    expect(await readMemberships(eva)).toEqual([]);
  });

  // Each request is sent when the previous one is already waiting for the
  // organization, so the order is always the one of the test.
  describe('At the same time', () => {
    async function inOrder(
      ...calls: Array<() => request.Test>
    ): Promise<[request.Response, request.Response]> {
      const [first, second] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        ...calls,
      );
      if (first === undefined || second === undefined) {
        throw new Error('Two responses were expected');
      }
      return [first, second];
    }

    it('accepting twice creates one membership and one fact', async () => {
      const { id, token } = await insertInvitation();

      const [first, second] = await inOrder(
        () => accept(token),
        () => accept(token),
      );

      expect(first.status).toBe(200);
      expectError(second, 404, 'INVITATION_NOT_FOUND');
      expect(await readMemberships(eva)).toHaveLength(1);
      expect(await readActivity(dataSource)).toEqual([joined(id)]);
    });

    it.each([
      ['accept', 200, 'ACCEPTED'],
      ['reject', 204, 'REJECTED'],
    ] as const)(
      '%s wins over resending and revoking if it goes first',
      async (route, status, finalStatus) => {
        for (const method of ['resend', 'revoke'] as const) {
          await dataSource.query(
            `DELETE FROM "activity_logs" WHERE "actor_user_id" = $1`,
            [eva.id],
          );
          await dataSource.query(
            `DELETE FROM "organization_memberships" WHERE "user_id" = $1`,
            [eva.id],
          );
          const { id, token } = await insertInvitation();

          const [answered, managed] = await inOrder(
            () => call(route, token),
            () => manage(method, id),
          );

          expect(answered.status).toBe(status);
          expectError(managed, 409, 'INVITATION_NOT_PENDING');
          expect(await readStatus(id)).toBe(finalStatus);
          expect(await readMemberships(eva)).toHaveLength(
            route === 'accept' ? 1 : 0,
          );
        }
      },
    );

    it.each(ANSWERS)(
      '%s loses to resending and revoking if it goes second',
      async (route) => {
        for (const [method, status, finalStatus] of [
          ['revoke', 204, 'REVOKED'],
          ['resend', 200, 'PENDING'],
        ] as const) {
          const { id, token } = await insertInvitation();

          const [managed, answered] = await inOrder(
            () => manage(method, id),
            () => call(route, token),
          );

          expect(managed.status).toBe(status);
          expectError(answered, 404, 'INVITATION_NOT_FOUND');
          expect(await readStatus(id)).toBe(finalStatus);
        }
        expect(await readMemberships(eva)).toEqual([]);
        expect(
          (await readActivity(dataSource)).map(({ action }) => action),
        ).toEqual(['invitation.revoked', 'invitation.resent']);
      },
    );

    it('accepting and archiving respect the order', async () => {
      const archive = () =>
        client.post(`/organizations/${organizationId}/archive`, {}, ana.token);
      const { id, token } = await insertInvitation();

      const [archived, late] = await inOrder(archive, () => accept(token));
      expect(archived.status).toBe(200);
      expectError(late, 409, 'ORGANIZATION_ARCHIVED');
      expect(await readStatus(id)).toBe('PENDING');
      expect(await readMemberships(eva)).toEqual([]);

      await client
        .post(`/organizations/${organizationId}/restore`, {}, ana.token)
        .expect(200);
      const [accepted, archivedAfter] = await inOrder(
        () => accept(token),
        archive,
      );
      expect(accepted.status).toBe(200);
      expect(archivedAfter.status).toBe(200);
      expect(await readStatus(id)).toBe('ACCEPTED');
      expect(await readMemberships(eva)).toHaveLength(1);
    });

    it('accepting and changing the role of the inviter respect the order', async () => {
      const leo = await registerUser(client, 'leo');
      await insertMembership(app, organizationId, leo.id, 'OWNER');
      const setRole = (role: OrganizationRole) =>
        client.patch(
          `/organizations/${organizationId}/members/${ana.id}`,
          { role },
          leo.token,
        );
      const early = await insertInvitation();

      const [accepted, changed] = await inOrder(
        () => accept(early.token),
        () => setRole('MEMBER'),
      );
      expect(accepted.status).toBe(200);
      expect(changed.status).toBe(200);
      expect(await readStatus(early.id)).toBe('ACCEPTED');
      expect(await readMemberships(eva)).toMatchObject([{ status: 'ACTIVE' }]);

      await setRole('OWNER').expect(200);
      const noa = await registerUser(client, 'noa');
      const late = await insertInvitation({ to: 'noa@example.com' });
      const [changedFirst, rejected] = await inOrder(
        () => setRole('MEMBER'),
        () => accept(late.token, noa),
      );
      expect(changedFirst.status).toBe(200);
      expectError(rejected, 404, 'INVITATION_NOT_FOUND');
      expect(await readStatus(late.id)).toBe('REVOKED');
      expect(await readMemberships(noa)).toEqual([]);
    });

    it('locks the organization before the invitation', async () => {
      const { id, token } = await insertInvitation();
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(LOCK_ORGANIZATIONS);
        const answer = reject(token).then((response) => response);
        await waitForLock(dataSource);
        // It would fail if the one that waits had it: a deadlock.
        await other.query(
          `SELECT 1 FROM "invitations" WHERE "id" = $1 FOR UPDATE NOWAIT`,
          [id],
        );
        await other.commitTransaction();
        expect((await answer).status).toBe(204);
      } finally {
        if (other.isTransactionActive) {
          await other.rollbackTransaction();
        }
        await other.release();
      }
    });
  });

  it('never show the token in the logs, the errors or the activity', async () => {
    const leo = await registerUser(client, 'leo');
    const { token } = await insertInvitation();
    const responses = [
      await preview(token).expect(200),
      await accept(token, leo).expect(403),
    ];
    vi.spyOn(
      app.get(ActivityService, { strict: false }),
      'record',
    ).mockRejectedValueOnce(new Error('activity failed'));
    responses.push(
      await reject(token).expect(500),
      await accept(token).expect(200),
      await accept(token).expect(404),
      await client.post('/invitations/accept', { token, extra: token }),
      // Badly formed JSON.
      await request(client.server)
        .post('/invitations/preview')
        .set('Origin', DEFAULT_APP_URL)
        .set('Content-Type', 'application/json')
        .send(`{"token": "${token}"`)
        .expect(400),
    );

    const logs = stdout.lines.join('\n');
    // So that the logs being checked are the ones of the requests.
    expect(logs).toContain('/invitations/accept');
    expect(logs).toContain('activity failed');
    for (const text of [
      ...responses.map(
        (response) => response.text + JSON.stringify(response.headers),
      ),
      JSON.stringify(await readActivity(dataSource)),
      logs,
    ]) {
      expect(text).not.toContain(token);
      expect(text).not.toContain(hashSecretToken(token));
    }
    expect(logs).not.toContain('@example.com');
    expect(JSON.stringify(await readActivity(dataSource))).not.toContain(
      '@example.com',
    );
  });

  it('are documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const describeRoute = (route: Route) => {
      const operation = document.paths[`/invitations/${route}`]?.['post'];
      return [
        Object.keys(operation?.responses ?? {}).sort(),
        operation?.security !== undefined,
      ];
    };
    expect(describeRoute('preview')).toEqual([
      ['200', '400', '403', '404', '409', '429'],
      false,
    ]);
    expect(describeRoute('accept')).toEqual([
      ['200', '400', '401', '403', '404', '409', '429'],
      true,
    ]);
    expect(describeRoute('reject')).toEqual([
      ['204', '400', '401', '403', '404', '409', '429'],
      true,
    ]);
    expect(
      Object.keys(
        document.components.schemas['InvitationPreviewResponseDto']
          ?.properties ?? {},
      ),
    ).toEqual([
      'organizationName',
      'inviterName',
      'role',
      'email',
      'expiresAt',
    ]);
  });
});
