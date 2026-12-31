import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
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
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { hashSecretToken } from '../src/common/tokens/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { UserDirectoryService } from '../src/modules/identity/index.js';
import { InvitationsRepository } from '../src/modules/organizations/persistence/invitations.repository.js';
import { readActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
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
import { findMessagesFor, waitForMessageFor } from './support/mailpit.js';
import {
  insertMembership,
  insertOrganization,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
} from './support/wait-for-lock.js';

interface InvitationBody {
  id: string;
  email: string;
  role: OrganizationRole;
  invitedByUserId: string;
  expiresAt: string;
  expired: boolean;
  createdAt: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const SEVEN_DAYS_IN_SECONDS = 7 * 24 * 60 * 60;

describe('Invitations', () => {
  useTestEnv({ LOG_LEVEL: 'trace', SMTP_URL: inject('smtpUrl') });

  let app: INestApplication | undefined;
  let client: IdentityClient;
  let dataSource: DataSource;
  let stdout: CapturedStdout;
  let ana: TestUser;
  let organizationId: string;
  // Mailpit keeps the messages of every test, so each one has its own address.
  let email: string;

  beforeEach(async () => {
    stdout = captureStdout();
    email = `invitada-${randomUUID()}@example.com`;
    await start();
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganization(running(), { name: 'Globex' });
  });

  afterEach(async () => {
    await stop();
    stdout.restore();
  });

  async function start(): Promise<void> {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
  }

  /** It also waits for the background tasks, so no email is left to come. */
  async function stop(): Promise<void> {
    const running = app;
    app = undefined;
    await running?.close();
  }

  function running(): INestApplication {
    if (app === undefined) {
      throw new Error('The application is not running');
    }
    return app;
  }

  function join(
    user: TestUser,
    role: OrganizationRole,
    organization = organizationId,
    status: 'ACTIVE' | 'REVOKED' = 'ACTIVE',
  ): Promise<void> {
    return insertMembership(running(), organization, user.id, role, status);
  }

  function path(organization = organizationId): string {
    return `/organizations/${organization}/invitations`;
  }

  function invite(
    role: unknown = 'MEMBER',
    { to = email, actor = ana, organization = organizationId } = {},
  ): request.Test {
    return client.post(path(organization), { email: to, role }, actor.token);
  }

  async function create(
    role: OrganizationRole = 'MEMBER',
    options?: Parameters<typeof invite>[1],
  ): Promise<InvitationBody> {
    const response = await invite(role, options).expect(201);
    return response.body as InvitationBody;
  }

  function resend(
    id: string,
    actor = ana,
    organization?: string,
  ): request.Test {
    return client.post(`${path(organization)}/${id}/resend`, {}, actor.token);
  }

  function revoke(
    id: string,
    actor = ana,
    organization?: string,
  ): request.Test {
    return client.delete(`${path(organization)}/${id}`, actor.token);
  }

  async function list(query = ''): Promise<Page<InvitationBody>> {
    const response = await client
      .get(`${path()}${query}`, ana.token)
      .expect(200);
    return response.body as Page<InvitationBody>;
  }

  /** Straight into the database, without an email. Returns its id. */
  async function insertInvitation({
    organization = organizationId,
    ...invitation
  }: Partial<NewTestInvitation> & {
    organization?: string;
  } = {}): Promise<string> {
    const { id } = await insertTestInvitation(running(), {
      organizationId: organization,
      invitedByUserId: ana.id,
      ...invitation,
    });
    return id;
  }

  function readRows() {
    return dataSource.query<
      Array<{
        id: string;
        email: string;
        status: string;
        tokenHash: string;
        secondsLeft: number;
      }>
    >(
      `SELECT "id", "invited_email" AS "email", "status", "token_hash" AS "tokenHash",
         EXTRACT(EPOCH FROM "expires_at" - now())::float8 AS "secondsLeft"
       FROM "invitations" ORDER BY "created_at", "id"`,
    );
  }

  /** Every column, to check that nothing has changed. */
  function readEverything(): Promise<unknown[]> {
    return dataSource.query(`SELECT * FROM "invitations" ORDER BY "id"`);
  }

  function fact(action: string, id: string, role: string): object {
    return {
      organization_id: organizationId,
      actor_user_id: ana.id,
      action,
      resource_type: 'invitation',
      resource_id: id,
      metadata: { role },
    };
  }

  function expectSevenDays(secondsLeft: number | undefined): void {
    expect(secondsLeft).toBeGreaterThan(SEVEN_DAYS_IN_SECONDS - 60);
    expect(secondsLeft).toBeLessThanOrEqual(SEVEN_DAYS_IN_SECONDS);
  }

  describe('Creation', () => {
    it('saves the hash of the token and emails the link', async () => {
      await join(ana, 'OWNER');

      const response = await invite('ADMIN', {
        to: ` ${email.toUpperCase()} `,
      }).expect(201);

      const invitation = response.body as InvitationBody;
      expect(invitation).toEqual({
        id: expect.any(String) as string,
        email,
        role: 'ADMIN',
        invitedByUserId: ana.id,
        expiresAt: expect.stringMatching(ISO_DATE) as string,
        expired: false,
        createdAt: expect.stringMatching(ISO_DATE) as string,
      });
      const message = await waitForMessageFor(email);
      expect(message.to.map(({ address }) => address)).toEqual([email]);
      const [row] = await readRows();
      expect(row).toMatchObject({
        id: invitation.id,
        email,
        status: 'PENDING',
        tokenHash: hashSecretToken(readInvitationToken(message)),
      });
      expectSevenDays(row?.secondsLeft);
      expect(await readActivity(dataSource)).toEqual([
        fact('invitation.created', invitation.id, 'ADMIN'),
      ]);
    });

    it('sends an email without texts chosen by the users', async () => {
      await join(ana, 'OWNER');
      await create();

      const { subject, text, html } = await waitForMessageFor(email);

      expect(html).toBe('');
      expect(text).toContain('Para ver cuál es y quién te invita');
      expect(text).toContain('vence a los 7 días');
      expect(text).toContain('podés ignorar este correo');
      for (const chosen of ['Globex', 'Ana', 'García', 'ana@example.com']) {
        expect(`${subject}\n${text}`).not.toContain(chosen);
      }
    });

    it.each([
      ['OWNER', 'ADMIN', 201],
      ['OWNER', 'PROJECT_MANAGER', 201],
      ['OWNER', 'MEMBER', 201],
      ['ADMIN', 'ADMIN', 403],
      ['ADMIN', 'PROJECT_MANAGER', 201],
      ['ADMIN', 'MEMBER', 201],
      ['PROJECT_MANAGER', 'MEMBER', 403],
      ['MEMBER', 'MEMBER', 403],
    ] as const)('%s inviting as %s: %i', async (actorRole, role, status) => {
      await join(ana, actorRole);
      const response = await invite(role);
      if (status === 403) {
        expectError(response, 403, 'INSUFFICIENT_ROLE');
        expect(await readRows()).toEqual([]);
        expect(await readActivity(dataSource)).toEqual([]);
      } else {
        expect(response.status).toBe(status);
        expect(response.body).toMatchObject({ role });
      }
    });

    it('validates the body and accepts nothing else', async () => {
      await join(ana, 'OWNER');
      for (const body of [
        {},
        { email },
        { role: 'MEMBER' },
        { email, role: 'OWNER' },
        { email, role: 'member' },
        { email, role: ['MEMBER'] },
        { email: 'nobody', role: 'MEMBER' },
        { email: [email], role: 'MEMBER' },
        { email, role: 'MEMBER', status: 'ACCEPTED' },
      ]) {
        const response = await client.post(path(), body, ana.token);
        expectError(response, 400, 'VALIDATION_ERROR');
      }
      expect(await readRows()).toEqual([]);
    });

    it('rejects the email of an active member', async () => {
      await join(ana, 'ADMIN');
      const token = await client.register({ email });
      const { body } = (await client.me(token)) as { body: { id: string } };
      await join({ id: body.id, token }, 'MEMBER');

      expectError(
        await invite('MEMBER', { to: email.toUpperCase() }),
        409,
        'ALREADY_MEMBER',
      );
      // The role that the actor cannot give goes first.
      expectError(await invite('ADMIN'), 403, 'INSUFFICIENT_ROLE');
      expect(await readRows()).toEqual([]);
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('accepts the email of a revoked member and of a member of another organization', async () => {
      await join(ana, 'OWNER');
      const eva = await registerUser(client, 'eva');
      const leo = await registerUser(client, 'leo');
      await join(eva, 'MEMBER', organizationId, 'REVOKED');
      await join(leo, 'MEMBER', await insertOrganization(running()));

      await create('MEMBER', { to: 'eva@example.com' });
      await create('MEMBER', { to: 'leo@example.com' });
    });

    it('allows only one pending invitation per email and organization', async () => {
      await join(ana, 'OWNER');
      await create();
      expectError(
        await invite('ADMIN', { to: email.toUpperCase() }),
        409,
        'INVITATION_ALREADY_PENDING',
      );
      await dataSource.query(
        `UPDATE "invitations" SET "expires_at" = now() - interval '1 day'`,
      );
      expectError(await invite(), 409, 'INVITATION_ALREADY_PENDING');
      expect(await readRows()).toHaveLength(1);
      expect(await readActivity(dataSource)).toHaveLength(1);

      const other = await insertOrganization(running());
      await join(ana, 'OWNER', other);
      await create('MEMBER', { organization: other });
      await stop();
      expect(await findMessagesFor(email)).toHaveLength(2);
    });

    it('creates only one of two simultaneous invitations for the same email', async () => {
      await join(ana, 'OWNER');

      const responses = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => invite(),
        () => invite(),
      );

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expectError(
        responses.find(({ status }) => status === 409),
        409,
        'INVITATION_ALREADY_PENDING',
      );
      expect(await readRows()).toHaveLength(1);
      expect(await readActivity(dataSource)).toHaveLength(1);
      await stop();
      expect(await findMessagesFor(email)).toHaveLength(1);
    });

    it('does not save nor send anything if the activity cannot be recorded', async () => {
      await join(ana, 'OWNER');
      vi.spyOn(
        running().get(ActivityService, { strict: false }),
        'record',
      ).mockRejectedValue(new Error('activity failed'));

      await invite().expect(500);

      expect(await readRows()).toEqual([]);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
    });
  });

  it('is kept if the mail server is down, and can be sent again', async () => {
    await stop();
    // Nothing listens on port 1.
    process.env['SMTP_URL'] = 'smtp://127.0.0.1:1';
    await start();
    await join(ana, 'OWNER');

    const { id } = await create();
    await resend(id).expect(200);
    expect((await list()).items).toHaveLength(1);
    await stop();

    const failures = stdout
      .records()
      .filter(({ msg }) => msg === 'Background task failed');
    expect(failures).toHaveLength(2);
    for (const failure of failures) {
      expect(failure).toMatchObject({
        task: 'invitation-email',
        err: { type: 'MailDeliveryError' },
      });
    }
    expect(stdout.lines.join('\n')).not.toContain(email);
  });

  describe('Listing', () => {
    it('shows the pending ones, also expired, from the newest to the oldest', async () => {
      await join(ana, 'ADMIN');
      const expired = await insertInvitation({
        role: 'ADMIN',
        to: email,
        createdAt: '2026-01-01T00:00:00Z',
        expiresAt: '2026-01-08T00:00:00Z',
      });
      const current = await insertInvitation({
        createdAt: '2026-01-02T00:00:00Z',
      });
      for (const status of ['ACCEPTED', 'REJECTED', 'REVOKED']) {
        await insertInvitation({ status });
      }
      const other = await insertOrganization(running());
      await join(ana, 'OWNER', other);
      await insertInvitation({ organization: other });

      const { items, nextCursor } = await list();

      expect(nextCursor).toBeNull();
      expect(items.map(({ id }) => id)).toEqual([current, expired]);
      expect(items[0]?.expired).toBe(false);
      expect(items[1]).toEqual({
        id: expired,
        email,
        role: 'ADMIN',
        invitedByUserId: ana.id,
        expiresAt: '2026-01-08T00:00:00.000Z',
        expired: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    });

    it('goes through the pages without repeating or skipping', async () => {
      await join(ana, 'OWNER');
      // A `Date` would see the three as the same, and two of them are.
      const oldest = [
        await insertInvitation({ createdAt: '2026-01-01T00:00:00.000001Z' }),
        await insertInvitation({ createdAt: '2026-01-01T00:00:00.000001Z' }),
      ];
      const newest = await insertInvitation({
        createdAt: '2026-01-01T00:00:00.000002Z',
      });

      const ids = (await listPages(list, 1)).flat().map(({ id }) => id);

      expect(ids).toHaveLength(3);
      expect(ids[0]).toBe(newest);
      expect(ids.slice(1).sort()).toEqual(oldest.sort());
    });

    it('is available if the organization is archived', async () => {
      await join(ana, 'OWNER');
      await insertInvitation();
      await dataSource.query(
        `UPDATE "organizations" SET "archived_at" = now()`,
      );
      expect((await list()).items).toHaveLength(1);
    });
  });

  describe('Resending', () => {
    it('replaces the token, gives 7 more days and sends another email', async () => {
      await join(ana, 'OWNER');
      const created = await create('PROJECT_MANAGER');
      const first = readInvitationToken(await waitForMessageFor(email));
      await dataSource.query(
        `UPDATE "invitations" SET "expires_at" = now() - interval '1 day'`,
      );

      const response = await resend(created.id).expect(200);

      const second = readInvitationToken(
        await waitForMessageFor(email, {
          predicate: (message) => readInvitationToken(message) !== first,
        }),
      );
      expect(response.body).toEqual({
        ...created,
        expiresAt: expect.stringMatching(ISO_DATE) as string,
      });
      const rows = await readRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: 'PENDING',
        tokenHash: hashSecretToken(second),
      });
      expectSevenDays(rows[0]?.secondsLeft);
      expect(await readActivity(dataSource)).toEqual([
        fact('invitation.created', created.id, 'PROJECT_MANAGER'),
        fact('invitation.resent', created.id, 'PROJECT_MANAGER'),
      ]);
    });

    it('makes whoever resends it the inviter', async () => {
      const eva = await registerUser(client, 'eva');
      await join(ana, 'OWNER');
      await join(eva, 'ADMIN');
      const id = await insertInvitation();

      const response = await resend(id, eva).expect(200);

      expect(response.body).toMatchObject({ invitedByUserId: eva.id });
      expect((await list()).items).toMatchObject([
        { id, invitedByUserId: eva.id },
      ]);
    });
  });

  describe('Revoking', () => {
    it('answers without a body and lets the same email be invited again', async () => {
      await join(ana, 'OWNER');
      const { id } = await create();

      const response = await revoke(id).expect(204);

      expect(response.text).toBe('');
      expect((await list()).items).toEqual([]);
      expect(await readActivity(dataSource)).toEqual([
        fact('invitation.created', id, 'MEMBER'),
        fact('invitation.revoked', id, 'MEMBER'),
      ]);
      const again = await create('ADMIN');
      expect(again.id).not.toBe(id);
      expect((await readRows()).map(({ status }) => status)).toEqual([
        'REVOKED',
        'PENDING',
      ]);
    });

    it('works on an expired one', async () => {
      await join(ana, 'OWNER');
      await revoke(await insertInvitation({ expiresAt: 'yesterday' })).expect(
        204,
      );
      expect((await readRows())[0]?.status).toBe('REVOKED');
    });
  });

  describe.each([
    ['Resending', () => resend, 200],
    ['Revoking', () => revoke, 204],
  ] as const)('%s', (_name, getAction, success) => {
    const act = (...args: Parameters<typeof resend>) => getAction()(...args);

    it('answers the same 404 for one that is not of the organization', async () => {
      await join(ana, 'OWNER');
      const other = await insertOrganization(running());
      await join(ana, 'OWNER', other);
      const foreign = await insertInvitation({ organization: other });
      const own = await insertInvitation();
      const before = await readEverything();

      for (const id of [foreign, randomUUID(), 'probe', '%00', `${own}0`]) {
        const response = await act(id);
        expectError(response, 404, 'INVITATION_NOT_FOUND');
        expect(response.body).toMatchObject({
          message: 'Invitation not found',
        });
      }
      expect(await readEverything()).toEqual(before);
      expect(await readActivity(dataSource)).toEqual([]);

      await act(foreign, ana, other).expect(success);
    });

    it('lets an admin act only on project managers and members', async () => {
      await join(ana, 'ADMIN');
      const admin = await insertInvitation({ role: 'ADMIN' });
      const before = await readEverything();
      expectError(await act(admin), 403, 'INSUFFICIENT_ROLE');
      expect(await readEverything()).toEqual(before);

      for (const role of ['PROJECT_MANAGER', 'MEMBER']) {
        await act(await insertInvitation({ role })).expect(success);
      }
    });

    it.each(['ACCEPTED', 'REJECTED', 'REVOKED'])(
      'rejects one that is %s, after checking the role',
      async (status) => {
        await join(ana, 'ADMIN');
        const member = await insertInvitation({ status });
        const admin = await insertInvitation({ status, role: 'ADMIN' });
        const before = await readEverything();

        expectError(await act(member), 409, 'INVITATION_NOT_PENDING');
        expectError(await act(admin), 403, 'INSUFFICIENT_ROLE');
        expect(await readEverything()).toEqual(before);
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );
  });

  describe('Resending and revoking at once', () => {
    it('sends a link that no longer works if it is resent first', async () => {
      await join(ana, 'OWNER');
      const id = await insertInvitation({ to: email });
      const [before] = await readRows();

      const [resent, revoked] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => resend(id),
        () => revoke(id),
      );

      expect(resent?.status).toBe(200);
      expect(revoked?.status).toBe(204);
      const [after] = await readRows();
      expect(after?.status).toBe('REVOKED');
      expect(after?.tokenHash).not.toBe(before?.tokenHash);
      expect(await readActivity(dataSource)).toEqual([
        fact('invitation.resent', id, 'MEMBER'),
        fact('invitation.revoked', id, 'MEMBER'),
      ]);
      await stop();
      expect(await findMessagesFor(email)).toHaveLength(1);
    });

    it('does not renew nor send anything if it is revoked first', async () => {
      await join(ana, 'OWNER');
      const id = await insertInvitation({ to: email });
      const [before] = await readRows();

      const [revoked, resent] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => revoke(id),
        () => resend(id),
      );

      expect(revoked?.status).toBe(204);
      expectError(resent, 409, 'INVITATION_NOT_PENDING');
      const [after] = await readRows();
      expect(after?.status).toBe('REVOKED');
      expect(after?.tokenHash).toBe(before?.tokenHash);
      expect(await readActivity(dataSource)).toEqual([
        fact('invitation.revoked', id, 'MEMBER'),
      ]);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
    });
  });

  it.each([
    ['creates', () => invite('ADMIN')],
    ['resends', (id: string) => resend(id)],
    ['revokes', (id: string) => revoke(id)],
  ])(
    'uses the role read after the lock when an owner %s one of admin',
    async (_action, act) => {
      await join(ana, 'OWNER');
      const id = await insertInvitation({
        role: 'ADMIN',
        // The one that is created is for `email`.
        to: `admin-${email}`,
      });
      const before = await readEverything();

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [`UPDATE "organization_memberships" SET "role" = 'ADMIN'`],
        () => act(id),
      );

      expectError(response, 403, 'INSUFFICIENT_ROLE');
      expect(await readEverything()).toEqual(before);
      expect(await readActivity(dataSource)).toEqual([]);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
      expect(await findMessagesFor(`admin-${email}`)).toEqual([]);
    },
  );

  it.each([
    ['created', () => invite()],
    ['resent', (id: string) => resend(id)],
  ])(
    'is not emailed when it is %s and the transaction fails at the end',
    async (_action, act) => {
      await join(ana, 'OWNER');
      const id = await insertInvitation({ to: `previa-${email}` });
      const before = await readEverything();
      failNextTransaction(running());

      expect((await act(id)).status).toBe(500);

      // Also the hash of the previous token.
      expect(await readEverything()).toEqual(before);
      expect(await readActivity(dataSource)).toEqual([]);
      await stop();
      expect(await findMessagesFor(email)).toEqual([]);
      expect(await findMessagesFor(`previa-${email}`)).toEqual([]);
    },
  );

  describe('The repository', () => {
    it.each([
      ['renew', (...ids) => repository().renew(...ids, 'new-hash', ana.id)],
      ['revoke', (...ids) => repository().revoke(...ids)],
      ['accept', (...ids) => repository().accept(...ids)],
      ['reject', (...ids) => repository().reject(...ids)],
    ] satisfies Array<
      [string, (...ids: [EntityManager, string, string]) => Promise<unknown>]
    >)(
      'does not change one with %s() and another organization',
      async (_method, write) => {
        await join(ana, 'OWNER');
        const id = await insertInvitation();
        const other = await insertOrganization(running());
        const before = await readEverything();

        await write(dataSource.manager, other, id);
        expect(await readEverything()).toEqual(before);
        await write(dataSource.manager, organizationId, id);
        expect(await readEverything()).not.toEqual(before);
      },
    );

    it('does not find a received one with another organization', async () => {
      await join(ana, 'OWNER');
      const id = await insertInvitation();
      const [row] = await readRows();
      const other = await insertOrganization(running());
      const lock = (organization: string) =>
        running()
          .get(TransactionRunner, { strict: false })
          .run((manager) =>
            repository().lockReceived(
              manager,
              organization,
              row?.tokenHash ?? '',
            ),
          );

      expect(await lock(other)).toBeUndefined();
      expect(await lock(organizationId)).toMatchObject({ id });
    });

    function repository(): InvitationsRepository {
      return running().get(InvitationsRepository, { strict: false });
    }
  });

  it('never shows the token, nor the email in the activity and the logs', async () => {
    await join(ana, 'OWNER');
    const created = await invite().expect(201);
    const { id } = created.body as InvitationBody;
    const resent = await resend(id).expect(200);
    const duplicated = await invite().expect(409);
    const listed = await client.get(path(), ana.token).expect(200);
    const revoked = await revoke(id).expect(204);
    const activity = await client
      .get(`/organizations/${organizationId}/activity`, ana.token)
      .expect(200);
    expect((activity.body as { items: unknown[] }).items).toHaveLength(3);
    const savedActivity = JSON.stringify(await readActivity(dataSource));
    await stop();

    const messages = await findMessagesFor(email);
    expect(messages).toHaveLength(2);
    const logs = stdout.lines.join('\n');
    // So that the logs being checked are the ones of the requests.
    expect(logs).toContain(`${id}/resend`);
    for (const message of messages) {
      const token = readInvitationToken(message);
      for (const secret of [token, hashSecretToken(token)]) {
        for (const text of [
          ...[created, resent, duplicated, listed, revoked, activity].map(
            (response) => response.text + JSON.stringify(response.headers),
          ),
          savedActivity,
          logs,
        ]) {
          expect(text).not.toContain(secret);
        }
      }
    }
    for (const text of [activity.text, savedActivity, logs]) {
      expect(text).not.toContain(email);
    }
  });

  describe('Limits', () => {
    it('creates up to 5 per hour for an email, whoever invites', async () => {
      const eva = await registerUser(client, 'eva');
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');
      for (const actor of [ana, eva, ana, eva, ana]) {
        const { id } = await create('MEMBER', { actor });
        await revoke(id, actor).expect(204);
      }
      const response = await invite('MEMBER', {
        actor: eva,
        to: email.toUpperCase(),
      }).expect(429);
      expect(response.headers['retry-after']).toBeDefined();
      await invite('MEMBER', { to: `otra-${email}` }).expect(201);
    });

    it('resends one up to 5 times per hour, whoever does it', async () => {
      const eva = await registerUser(client, 'eva');
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');
      const id = await insertInvitation({ to: email });
      const other = await insertOrganization(running());
      await join(eva, 'OWNER', other);
      // From another organization, nobody can use up its limit.
      for (let count = 0; count < 5; count += 1) {
        await resend(id, eva, other).expect(404);
      }

      for (const [actor, sameId] of [
        [ana, id],
        [eva, id],
        [ana, id.toUpperCase()],
        [eva, id],
        [ana, id],
      ] as const) {
        await resend(sameId, actor).expect(200);
      }
      const response = await resend(id, eva).expect(429);
      expect(response.headers['retry-after']).toBeDefined();
      await resend(id.toUpperCase(), ana).expect(429);
      await resend(id, ana, organizationId.toUpperCase()).expect(429);

      await resend(await insertInvitation()).expect(200);
      await stop();
      expect(await findMessagesFor(email)).toHaveLength(5);
    });

    it('creates and resends up to 30 per hour for a user', async () => {
      const eva = await registerUser(client, 'eva');
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');
      // A rejected one counts too, and is faster.
      for (let count = 0; count < 30; count += 1) {
        await invite('OWNER', { to: `${count}-${email}` }).expect(400);
        await resend(randomUUID()).expect(404);
      }
      await invite().expect(429);
      await resend(randomUUID()).expect(429);

      const { id } = await create('MEMBER', { actor: eva });
      await resend(id, eva).expect(200);
      await revoke(id).expect(204);
    });
  });

  it('identity finds an active user by email', async () => {
    const users = running().get(UserDirectoryService, { strict: false });
    expect(await users.findActiveByEmail('ana@example.com')).toEqual({
      id: ana.id,
      email: 'ana@example.com',
      firstName: 'Ana',
      lastName: 'García',
    });
    expect(await users.findActiveByEmail(email)).toBeUndefined();
    await dataSource.query(`UPDATE "users" SET "status" = 'DISABLED'`);
    expect(await users.findActiveByEmail('ana@example.com')).toBeUndefined();
  });

  it('are documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base = '/organizations/{organizationId}/invitations';
    expect(describePath(document, base)).toEqual([
      [
        'post',
        ['organizationId'],
        ['201', '400', '401', '403', '404', '409', '429'],
      ],
      [
        'get',
        ['cursor', 'limit', 'organizationId'],
        ['200', '400', '401', '403', '404'],
      ],
    ]);
    expect(describePath(document, `${base}/{invitationId}/resend`)).toEqual([
      [
        'post',
        ['invitationId', 'organizationId'],
        ['200', '401', '403', '404', '409', '429'],
      ],
    ]);
    expect(describePath(document, `${base}/{invitationId}`)).toEqual([
      [
        'delete',
        ['invitationId', 'organizationId'],
        ['204', '401', '403', '404', '409'],
      ],
    ]);
    expect(
      Object.keys(
        document.components.schemas['InvitationResponseDto']?.properties ?? {},
      ),
    ).toEqual([
      'id',
      'email',
      'role',
      'invitedByUserId',
      'expiresAt',
      'expired',
      'createdAt',
    ]);
    expect(
      document.components.schemas['CreateInvitationDto']?.properties,
    ).toMatchObject({ role: { enum: ['ADMIN', 'PROJECT_MANAGER', 'MEMBER'] } });
  });
});
