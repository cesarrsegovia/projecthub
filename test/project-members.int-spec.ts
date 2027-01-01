import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, type EntityManager } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import {
  ParticipantWithdrawalRegistry,
  type ParticipantWithdrawal,
} from '../src/modules/projects/index.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganization,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { insertProject, insertProjectMembership } from './support/projects.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
  waitForLock,
} from './support/wait-for-lock.js';

interface MemberBody {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  joinedAt: string;
}

const ROLES = ['LEAD', 'CONTRIBUTOR', 'VIEWER'] as const;
type Role = (typeof ROLES)[number];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LOCK_PROJECTS = 'SELECT 1 FROM "projects" FOR UPDATE';

describe('Project members', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  /** Owner of the organization: full control. */
  let ana: TestUser;
  let lead: TestUser;
  /** Member of the organization, out of the project. */
  let eva: TestUser;
  let organizationId: string;
  let projectId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganizationFor(app, ana);
    projectId = await insertProject(app, organizationId, ana.id);
    lead = await join('lead');
    await participate(lead, 'LEAD');
    eva = await join('eva');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  async function join(name: string): Promise<TestUser> {
    const user = await registerUser(client, name);
    await insertMembership(app, organizationId, user.id, 'MEMBER');
    return user;
  }

  function participate(
    user: TestUser,
    role: Role,
    joinedAt?: string,
  ): Promise<void> {
    return insertProjectMembership(
      app,
      organizationId,
      projectId,
      user.id,
      role,
      joinedAt,
    );
  }

  function path(suffix = ''): string {
    return `/organizations/${organizationId}/projects/${projectId}/members${suffix}`;
  }

  function put(userId: string, body: object, actor = ana): request.Test {
    return request(client.server)
      .put(path(`/${userId}`))
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${actor.token}`)
      .send(body);
  }

  function remove(userId: string, actor = ana): request.Test {
    return client.delete(path(`/${userId}`), actor.token);
  }

  async function list(query = '', actor = ana): Promise<Page<MemberBody>> {
    const response = await client.get(path(query), actor.token).expect(200);
    return response.body as Page<MemberBody>;
  }

  /** Without the lead of every test. */
  function readMemberships(): Promise<Array<{ userId: string; role: Role }>> {
    return dataSource.query(
      `SELECT "user_id" AS "userId", "role" FROM "project_memberships"
       WHERE "user_id" <> $1 ORDER BY "joined_at", "user_id"`,
      [lead.id],
    );
  }

  function readActivity(): Promise<unknown[]> {
    return dataSource.query(
      `SELECT "organization_id" AS "organizationId",
         "project_id" AS "projectId", "resource_id" AS "resourceId",
         "resource_type" AS "resourceType", "actor_user_id" AS "actorUserId",
         "action", "metadata"
       FROM "activity_logs" ORDER BY "created_at"`,
    );
  }

  function fact(action: string, metadata: object, actor = ana) {
    return {
      organizationId,
      projectId,
      resourceId: projectId,
      resourceType: 'project',
      actorUserId: actor.id,
      action,
      metadata,
    };
  }

  /** Records what the registered handler receives, and what it sees. */
  function spyOnWithdrawals(
    work: (manager: EntityManager) => Promise<unknown> = () =>
      Promise.resolve(),
  ): Array<ParticipantWithdrawal & { roleBefore: Role | undefined }> {
    const calls: Array<
      ParticipantWithdrawal & { roleBefore: Role | undefined }
    > = [];
    app
      .get(ParticipantWithdrawalRegistry, { strict: false })
      .register(async (manager, withdrawal) => {
        const [row] = await manager.query<Array<{ role: Role }>>(
          `SELECT "role" FROM "project_memberships"
           WHERE "project_id" = $1 AND "user_id" = $2`,
          [withdrawal.projectId, withdrawal.userId],
        );
        calls.push({ ...withdrawal, roleBefore: row?.role });
        await work(manager);
      });
    return calls;
  }

  describe('Changes', () => {
    it('adds a person, changes their role and removes them, recording each change', async () => {
      const added = await put(eva.id, { role: 'CONTRIBUTOR' }).expect(200);
      expect(added.body).toEqual({
        userId: eva.id,
        firstName: 'Ana',
        lastName: 'García',
        email: 'eva@example.com',
        role: 'CONTRIBUTOR',
        joinedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const changed = await put(eva.id.toUpperCase(), {
        role: 'LEAD',
      }).expect(200);
      // The date is the one when they joined.
      expect(changed.body).toEqual({
        ...(added.body as MemberBody),
        role: 'LEAD',
      });
      expect((await list()).items).toContainEqual(changed.body);
      await remove(eva.id.toUpperCase()).expect(204);

      expect(await readMemberships()).toEqual([]);
      expect(await readActivity()).toEqual([
        fact('project.member_added', {
          userId: eva.id,
          role: 'CONTRIBUTOR',
        }),
        fact('project.member_role_changed', {
          userId: eva.id,
          from: 'CONTRIBUTOR',
          to: 'LEAD',
        }),
        fact('project.member_removed', { userId: eva.id }),
      ]);
    });

    it.each(ROLES)(
      'changes and records nothing with the same role: %s',
      async (role) => {
        await participate(eva, role);
        const withdrawals = spyOnWithdrawals();

        const response = await put(eva.id, { role }).expect(200);

        expect(response.body).toMatchObject({ userId: eva.id, role });
        expect(withdrawals).toEqual([]);
        expect(await readActivity()).toEqual([]);
      },
    );

    it.each(ROLES)(
      'records with which role a person is added: %s',
      async (role) => {
        await put(eva.id, { role }).expect(200);
        expect(await readActivity()).toEqual([
          fact('project.member_added', { userId: eva.id, role }),
        ]);
      },
    );

    it('only touches the project of the route', async () => {
      const other = await insertProject(app, organizationId, ana.id);
      await insertProjectMembership(
        app,
        organizationId,
        other,
        eva.id,
        'CONTRIBUTOR',
      );
      await participate(eva, 'CONTRIBUTOR');
      const readOther = () =>
        dataSource.query<unknown[]>(
          `SELECT "user_id", "role" FROM "project_memberships" WHERE "project_id" = $1`,
          [other],
        );
      const before = await readOther();

      await put(eva.id, { role: 'VIEWER' }).expect(200);
      await remove(eva.id).expect(204);

      expect(await readOther()).toEqual(before);
    });

    it.each([
      {},
      { role: null },
      { role: 'OWNER' },
      { role: 'lead' },
      { role: ['LEAD'] },
      { role: 'VIEWER', unknown: true },
    ])('rejects the body %o', async (body) => {
      expectError(await put(eva.id, body), 400, 'VALIDATION_ERROR');
      expect(await readMemberships()).toEqual([]);
    });

    it('gives the person the access at once, and takes it away', async () => {
      const project = `/organizations/${organizationId}/projects/${projectId}`;
      await client.get(project, eva.token).expect(404);
      await put(eva.id, { role: 'VIEWER' }).expect(200);
      expect(
        (await client.get(project, eva.token).expect(200)).body,
      ).toMatchObject({ access: 'VIEWER' });
      await remove(eva.id).expect(204);
      await client.get(project, eva.token).expect(404);
    });
  });

  describe('Permissions', () => {
    const NEXT: Record<Role, Role> = {
      LEAD: 'VIEWER',
      CONTRIBUTOR: 'VIEWER',
      VIEWER: 'CONTRIBUTOR',
    };

    /** The change, and whether it names, changes or removes a lead. */
    const CHANGES: Array<
      [name: string, before: Role | null, after: Role | null]
    > = [
      ...ROLES.map((role): [string, null, Role] => [
        `add a ${role}`,
        null,
        role,
      ]),
      ...ROLES.map((role): [string, Role, Role] => [
        `change a ${role}`,
        role,
        NEXT[role],
      ]),
      ['name a CONTRIBUTOR lead', 'CONTRIBUTOR', 'LEAD'],
      ['repeat the role of a LEAD', 'LEAD', 'LEAD'],
      ...ROLES.map((role): [string, Role, null] => [
        `remove a ${role}`,
        role,
        null,
      ]),
    ];

    it.each(CHANGES)('only who should can %s', async (_name, before, after) => {
      const contributor = await join('contributor');
      await participate(contributor, 'CONTRIBUTOR');
      const viewer = await join('viewer');
      await participate(viewer, 'VIEWER');
      const admin = await registerUser(client, 'admin');
      await insertMembership(app, organizationId, admin.id, 'ADMIN');
      const outsider = await join('outsider');
      const needsFull = before === 'LEAD' || after === 'LEAD';
      const readRole = async () =>
        (await readMemberships()).find(({ userId }) => userId === eva.id)
          ?.role ?? null;
      const call = (actor: TestUser) =>
        after === null
          ? remove(eva.id, actor)
          : put(eva.id, { role: after }, actor);

      for (const [actor, allowed] of [
        [ana, true],
        [admin, true],
        [lead, !needsFull],
        [contributor, false],
        [viewer, false],
      ] as const) {
        await dataSource.query(
          'DELETE FROM "project_memberships" WHERE "user_id" = $1',
          [eva.id],
        );
        if (before !== null) {
          await participate(eva, before);
        }
        const response = await call(actor);
        if (allowed) {
          expect(response.status, response.text).toBe(
            after === null ? 204 : 200,
          );
          expect(await readRole()).toBe(after);
        } else {
          expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
          expect(await readRole()).toBe(before);
        }
      }
      expectError(await call(outsider), 404, 'PROJECT_NOT_FOUND');
      await dataSource.query(`UPDATE "projects" SET "visibility" = 'PUBLIC'`);
      expectError(await call(outsider), 403, 'INSUFFICIENT_PROJECT_ROLE');
    });

    it('does not let a lead leave, nor lower their own role', async () => {
      expectError(
        await remove(lead.id, lead),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      for (const role of ROLES) {
        expectError(
          await put(lead.id, { role }, lead),
          403,
          'INSUFFICIENT_PROJECT_ROLE',
        );
      }
      expect(await readActivity()).toEqual([]);
      // The project can stay without a lead.
      await remove(lead.id).expect(204);
    });

    it('lets everyone who sees the project list its participants', async () => {
      await participate(eva, 'VIEWER');
      const outsider = await join('outsider');
      const expected = await list();
      expect(expected.items).toHaveLength(2);
      expect(await list('', lead)).toEqual(expected);
      expect(await list('', eva)).toEqual(expected);
      expectError(
        await client.get(path(), outsider.token),
        404,
        'PROJECT_NOT_FOUND',
      );
      await dataSource.query(
        `UPDATE "projects" SET "visibility" = 'PUBLIC', "archived_at" = now()`,
      );
      expect(await list('', outsider)).toEqual(expected);
    });
  });

  describe('Errors', () => {
    it('rejects adding who is not an active member, also if they have a role', async () => {
      const outsider = await registerUser(client, 'outsider');
      const other = await insertOrganization(app);
      await insertMembership(app, other, outsider.id, 'OWNER');
      const revoked = await registerUser(client, 'revoked');
      await insertMembership(
        app,
        organizationId,
        revoked.id,
        'MEMBER',
        'REVOKED',
      );
      await participate(revoked, 'CONTRIBUTOR');
      const withdrawals = spyOnWithdrawals();

      for (const userId of [
        outsider.id,
        revoked.id,
        randomUUID(),
        'probe',
        '%00',
      ]) {
        for (const actor of [ana, lead]) {
          expectError(
            await put(userId, { role: 'VIEWER' }, actor),
            404,
            'MEMBER_NOT_FOUND',
          );
        }
      }
      expect(await readMemberships()).toEqual([
        { userId: revoked.id, role: 'CONTRIBUTOR' },
      ]);
      expect(withdrawals).toEqual([]);
      expect(await readActivity()).toEqual([]);

      // The row of who left can be removed.
      await remove(revoked.id).expect(204);
    });

    it('rejects removing who does not participate', async () => {
      const withdrawals = spyOnWithdrawals();
      for (const userId of [eva.id, randomUUID(), 'probe', '%00']) {
        expectError(await remove(userId), 404, 'PROJECT_MEMBER_NOT_FOUND');
      }
      expect(withdrawals).toEqual([]);
      expect(await readActivity()).toEqual([]);
    });

    it('puts the access before the person', async () => {
      expectError(
        await put(randomUUID(), { role: 'LEAD' }, lead),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      await dataSource.query(`UPDATE "projects" SET "archived_at" = now()`);
      expectError(
        await put(randomUUID(), { role: 'VIEWER' }),
        409,
        'PROJECT_ARCHIVED',
      );
      expectError(await remove(randomUUID()), 409, 'PROJECT_ARCHIVED');
    });
  });

  describe('Withdrawals', () => {
    it.each([
      ['LEAD', 'VIEWER', true],
      ['CONTRIBUTOR', 'VIEWER', true],
      ['LEAD', null, true],
      ['CONTRIBUTOR', null, true],
      ['VIEWER', null, true],
      ['LEAD', 'CONTRIBUTOR', false],
      ['CONTRIBUTOR', 'LEAD', false],
      ['VIEWER', 'CONTRIBUTOR', false],
      ['VIEWER', 'LEAD', false],
      [null, 'VIEWER', false],
      [null, 'CONTRIBUTOR', false],
    ] as const)(
      'from %s to %s calls the handler: %s',
      async (before, after, called) => {
        if (before !== null) {
          await participate(eva, before);
        }
        const withdrawals = spyOnWithdrawals();
        // Not as the route has it, but as it is saved.
        const userId = eva.id.toUpperCase();
        if (after === null) {
          await remove(userId).expect(204);
        } else {
          await put(userId, { role: after }).expect(200);
        }
        expect(withdrawals).toEqual(
          called
            ? [
                {
                  organizationId,
                  projectId,
                  userId: eva.id,
                  actorUserId: ana.id,
                  roleBefore: before,
                },
              ]
            : [],
        );
      },
    );

    it.each(['remove', 'put'] as const)(
      'reverts everything if the handler fails: %s',
      async (operation) => {
        await participate(eva, 'CONTRIBUTOR');
        spyOnWithdrawals((manager) =>
          manager.query(`UPDATE "projects" SET "name" = 'Changed'`),
        );
        spyOnWithdrawals(() => Promise.reject(new Error('handler failed')));

        await (
          operation === 'remove'
            ? remove(eva.id)
            : put(eva.id, { role: 'VIEWER' })
        ).expect(500);

        expect(await readMemberships()).toEqual([
          { userId: eva.id, role: 'CONTRIBUTOR' },
        ]);
        expect(await readActivity()).toEqual([]);
        expect(await dataSource.query(`SELECT "name" FROM "projects"`)).toEqual(
          [{ name: 'Apollo' }],
        );
      },
    );

    it.each(['remove', 'put'] as const)(
      'reverts the handler if what follows fails: %s',
      async (operation) => {
        await participate(eva, 'CONTRIBUTOR');
        spyOnWithdrawals((manager) =>
          manager.query(`UPDATE "projects" SET "name" = 'Changed'`),
        );
        failNextTransaction(app);

        await (
          operation === 'remove'
            ? remove(eva.id)
            : put(eva.id, { role: 'VIEWER' })
        ).expect(500);

        expect(await readMemberships()).toEqual([
          { userId: eva.id, role: 'CONTRIBUTOR' },
        ]);
        expect(await readActivity()).toEqual([]);
        expect(await dataSource.query(`SELECT "name" FROM "projects"`)).toEqual(
          [{ name: 'Apollo' }],
        );
      },
    );
  });

  describe('Simultaneous changes', () => {
    const actions = async () =>
      (
        await dataSource.query<Array<{ action: string }>>(
          'SELECT "action" FROM "activity_logs" ORDER BY "created_at"',
        )
      ).map(({ action }) => action);

    it.each([
      ['CONTRIBUTOR', ['project.member_added']],
      ['VIEWER', ['project.member_added', 'project.member_role_changed']],
    ] as const)(
      'add the same person once, the second time as %s',
      async (second, expected) => {
        const responses = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [],
          () => put(eva.id, { role: 'CONTRIBUTOR' }),
          () => put(eva.id, { role: second }),
        );
        expect(responses.map(({ status }) => status)).toEqual([200, 200]);
        expect(await readMemberships()).toHaveLength(1);
        expect((await actions()).sort()).toEqual([...expected].sort());
      },
    );

    it('remove the same person once', async () => {
      await participate(eva, 'CONTRIBUTOR');
      const withdrawals = spyOnWithdrawals();
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [],
        () => remove(eva.id),
        () => remove(eva.id),
      );
      expect(responses.map(({ status }) => status).sort()).toEqual([204, 404]);
      expect(withdrawals).toHaveLength(1);
      expect(await actions()).toEqual(['project.member_removed']);
    });

    it.each(['put', 'remove'] as const)(
      'do not let a lead %s who becomes a lead while it waits',
      async (operation) => {
        await participate(eva, 'CONTRIBUTOR');
        const [response] = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [
            `UPDATE "project_memberships" SET "role" = 'LEAD' WHERE "user_id" = '${eva.id}'`,
          ],
          () =>
            operation === 'put'
              ? put(eva.id, { role: 'VIEWER' }, lead)
              : remove(eva.id, lead),
        );
        expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
        expect(await readMemberships()).toEqual([
          { userId: eva.id, role: 'LEAD' },
        ]);
      },
    );

    it.each(['add', 'change', 'remove'] as const)(
      'save nothing for %s if the project is archived while it waits',
      async (operation) => {
        if (operation !== 'add') {
          await participate(eva, 'CONTRIBUTOR');
        }
        const before = await readMemberships();
        const withdrawals = spyOnWithdrawals();
        const [response] = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [`UPDATE "projects" SET "archived_at" = now()`],
          () =>
            operation === 'remove'
              ? remove(eva.id)
              : put(eva.id, { role: 'VIEWER' }),
        );
        expectError(response, 409, 'PROJECT_ARCHIVED');
        expect(await readMemberships()).toEqual(before);
        expect(withdrawals).toEqual([]);
        expect(await actions()).toEqual([]);
      },
    );

    it('do not add who leaves the organization while it waits', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now() WHERE "user_id" = '${eva.id}'`,
        ],
        () => put(eva.id, { role: 'CONTRIBUTOR' }),
      );
      expectError(response, 404, 'MEMBER_NOT_FOUND');
      expect(await readMemberships()).toEqual([]);
    });

    it('date who joins after the wait for the lock', async () => {
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(LOCK_PROJECTS);
        const pending = put(eva.id, { role: 'VIEWER' }).then(
          (response) => response,
        );
        await waitForLock(dataSource);
        const [{ releasedAt }] = (await other.query(
          'SELECT clock_timestamp()::text AS "releasedAt"',
        )) as [{ releasedAt: string }];
        await other.commitTransaction();
        expect((await pending).status).toBe(200);
        expect(
          await dataSource.query(
            `SELECT "joined_at" > $1::timestamptz AS "isLater"
             FROM "project_memberships" WHERE "user_id" = $2`,
            [releasedAt, eva.id],
          ),
        ).toEqual([{ isLater: true }]);
      } finally {
        if (other.isTransactionActive) {
          await other.rollbackTransaction();
        }
        await other.release();
      }
    });

    it('use only the connection of the transaction', async () => {
      await participate(eva, 'CONTRIBUTOR');
      const transactions = app.get(TransactionRunner, { strict: false });
      const run = transactions.run.bind(transactions);
      const connections: number[] = [];
      vi.spyOn(transactions, 'run').mockImplementation((work) =>
        run(async (manager) => {
          // Any query outside `manager` creates its own query runner.
          const created = vi.spyOn(dataSource, 'createQueryRunner');
          const result = await work(manager);
          connections.push(created.mock.calls.length);
          created.mockRestore();
          return result;
        }),
      );
      await put(eva.id, { role: 'VIEWER' }).expect(200);
      await remove(eva.id).expect(204);
      await put(eva.id, { role: 'VIEWER' }).expect(200);
      expect(connections).toEqual([0, 0, 0]);
    });
  });

  describe('Listing', () => {
    beforeEach(async () => {
      await dataSource.query('DELETE FROM "project_memberships"');
    });

    it('has only the active members, in full pages, from the oldest to the newest', async () => {
      const users: TestUser[] = [];
      for (const [index, name] of ['a', 'b', 'c', 'd', 'e'].entries()) {
        const user = await join(name);
        users.push(user);
        // `b` and `c` joined at the same time.
        await participate(
          user,
          'VIEWER',
          `2026-01-01 00:00:0${index === 2 ? 1 : index}Z`,
        );
      }
      const [a, b, c, d, e] = users.map(({ id }) => id);
      await dataSource.query(
        `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now() WHERE "user_id" = $1`,
        [d],
      );

      const pages = await listPages(list, 2);

      const tied = [b, c].sort();
      expect(pages.map((items) => items.map(({ userId }) => userId))).toEqual([
        [a, tied[0]],
        [tied[1], e],
      ]);
    });

    it.each(['?limit=0', '?cursor=probe', '?unexpected=1'])(
      'rejects %s',
      async (query) => {
        expectError(
          await client.get(path(query), ana.token),
          400,
          'VALIDATION_ERROR',
        );
      },
    );

    it('makes the same queries whatever the number of participants', async () => {
      const count = async () => {
        const query = vi.spyOn(dataSource, 'query');
        const { items } = await list();
        const calls = query.mock.calls.length;
        query.mockRestore();
        return [items.length, calls];
      };
      await participate(lead, 'LEAD');
      const [, one] = await count();
      await participate(eva, 'VIEWER');
      await participate(ana, 'CONTRIBUTOR');
      expect(await count()).toEqual([3, one]);
    });
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base = '/organizations/{organizationId}/projects/{projectId}/members';
    const ids = ['organizationId', 'projectId'];
    expect(describePath(document, base)).toEqual([
      ['get', ['cursor', 'limit', ...ids], ['200', '400', '401', '404']],
    ]);
    expect(describePath(document, `${base}/{userId}`)).toEqual([
      ['put', [...ids, 'userId'], ['200', '400', '401', '403', '404', '409']],
      ['delete', [...ids, 'userId'], ['204', '401', '403', '404', '409']],
    ]);
  });
});
