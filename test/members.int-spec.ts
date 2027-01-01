import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../src/common/access/index.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { UserDirectoryService } from '../src/modules/identity/index.js';
import { OrganizationMembersService } from '../src/modules/organizations/index.js';
import { readActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertInvitation,
  type NewTestInvitation,
} from './support/invitations.js';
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

interface MemberBody {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: OrganizationRole;
  joinedAt: string;
}

describe('Members', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let ana: TestUser;
  let eva: TestUser;
  let organizationId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    eva = await registerUser(client, 'eva');
    organizationId = await insertOrganization(app);
  });

  afterEach(async () => {
    await app.close();
  });

  function join(
    user: TestUser,
    role: OrganizationRole,
    joinedAt?: string,
  ): Promise<void> {
    return insertMembership(
      app,
      organizationId,
      user.id,
      role,
      'ACTIVE',
      joinedAt,
    );
  }

  function changeRole(
    actor: TestUser,
    userId: string,
    role: unknown,
  ): request.Test {
    return client.patch(
      `/organizations/${organizationId}/members/${userId}`,
      { role },
      actor.token,
    );
  }

  async function list(query = '', { token } = ana): Promise<Page<MemberBody>> {
    const response = await client
      .get(`/organizations/${organizationId}/members${query}`, token)
      .expect(200);
    return response.body as Page<MemberBody>;
  }

  async function readRole(
    { id }: TestUser,
    organization = organizationId,
  ): Promise<OrganizationRole | undefined> {
    const [membership] = await dataSource.query<
      Array<{ role: OrganizationRole }>
    >(
      `SELECT "role" FROM "organization_memberships"
       WHERE "organization_id" = $1 AND "user_id" = $2`,
      [organization, id],
    );
    return membership?.role;
  }

  describe('Listing', () => {
    it.each(ORGANIZATION_ROLES)('shows the active ones to %s', async (role) => {
      const revoked = await registerUser(client, 'revoked');
      await join(ana, role, '2026-01-02T00:00:00Z');
      await join(eva, 'OWNER', '2026-01-01T00:00:00Z');
      await insertMembership(
        app,
        organizationId,
        revoked.id,
        'ADMIN',
        'REVOKED',
      );
      // Of another organization.
      const other = await insertOrganization(app);
      await insertMembership(app, other, revoked.id, 'OWNER');
      await insertMembership(app, other, eva.id, 'MEMBER');

      expect(await list()).toEqual({
        items: [
          {
            userId: eva.id,
            firstName: 'Ana',
            lastName: 'García',
            email: 'eva@example.com',
            role: 'OWNER',
            joinedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            userId: ana.id,
            firstName: 'Ana',
            lastName: 'García',
            email: 'ana@example.com',
            role,
            joinedAt: '2026-01-02T00:00:00.000Z',
          },
        ],
        nextCursor: null,
      });
    });

    it('is available if the organization is archived', async () => {
      await join(ana, 'MEMBER');
      await dataSource.query(
        `UPDATE "organizations" SET "archived_at" = now()`,
      );
      expect((await list()).items).toHaveLength(1);
    });

    it('goes through the pages without repeating or skipping', async () => {
      // A `Date` would see the first three as the same, and two of them are.
      await join(ana, 'OWNER', '2026-01-01T00:00:00.000003Z');
      await join(eva, 'MEMBER', '2026-01-01T00:00:00.000001Z');
      const leo = await registerUser(client, 'leo');
      await join(leo, 'MEMBER', '2026-01-01T00:00:00.000001Z');
      const eli = await registerUser(client, 'eli');
      await join(eli, 'MEMBER', '2026-01-02T00:00:00Z');

      const pages = await listPages(list, 1);

      expect(pages.map(({ length }) => length)).toEqual([1, 1, 1, 1]);
      const ids = pages.flat().map(({ userId }) => userId);
      expect(ids.slice(0, 2).sort()).toEqual([eva.id, leo.id].sort());
      expect(ids.slice(2)).toEqual([ana.id, eli.id]);
    });

    it('does not give access with the cursor of another organization', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');
      const { nextCursor } = await list('?limit=1');
      const leo = await registerUser(client, 'leo');
      organizationId = await insertOrganization(app);
      await join(leo, 'OWNER');

      const page = await list(`?cursor=${nextCursor ?? ''}`, leo);
      expect(page.items.map(({ userId }) => userId)).toEqual([leo.id]);
    });

    it('makes the same number of queries for any number of members', async () => {
      await join(ana, 'OWNER');
      const query = vi.spyOn(dataSource, 'query');
      const countQueries = async (members: number): Promise<number> => {
        query.mockClear();
        expect((await list()).items).toHaveLength(members);
        return query.mock.calls.length;
      };

      const alone = await countQueries(1);
      await join(eva, 'MEMBER');
      for (const name of ['leo', 'eli', 'noa']) {
        await join(await registerUser(client, name), 'MEMBER');
      }

      expect(await countQueries(5)).toBe(alone);
      // Session, access, memberships and users.
      expect(alone).toBe(4);
    });

    it.each(['limit=0', 'cursor=x', 'role=OWNER'])(
      'rejects ?%s',
      async (query) => {
        await join(ana, 'OWNER');
        const response = await client
          .get(`/organizations/${organizationId}/members?${query}`, ana.token)
          .expect(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      },
    );
  });

  it('identity describes several users at once, whatever their status', async () => {
    await dataSource.query(
      `UPDATE "users" SET "status" = 'DISABLED' WHERE "id" = $1`,
      [eva.id],
    );
    const users = app.get(UserDirectoryService, { strict: false });

    const profiles = await users.findProfiles([ana.id, eva.id, randomUUID()]);

    expect(profiles).toHaveLength(2);
    const names = { firstName: 'Ana', lastName: 'García' };
    expect(profiles).toEqual(
      expect.arrayContaining([
        { id: ana.id, email: 'ana@example.com', ...names },
        { id: eva.id, email: 'eva@example.com', ...names },
      ]),
    );
    expect(await users.findProfiles([])).toEqual([]);
  });

  describe('OrganizationMembersService (public read-only API)', () => {
    it('returns only ACTIVE memberships of the requested organization with their role, using manager and one query', async () => {
      const revoked = await registerUser(client, 'revoked');
      const otherOrgOnly = await registerUser(client, 'other-org');
      await join(ana, 'OWNER');
      await join(eva, 'PROJECT_MANAGER');
      await insertMembership(
        app,
        organizationId,
        revoked.id,
        'ADMIN',
        'REVOKED',
      );

      const otherOrgId = await insertOrganization(app);
      await insertMembership(app, otherOrgId, otherOrgOnly.id, 'OWNER');
      await insertMembership(app, otherOrgId, revoked.id, 'OWNER');
      await insertMembership(app, otherOrgId, eva.id, 'ADMIN');

      const membersService = app.get(OrganizationMembersService);
      const query = vi.spyOn(dataSource, 'query');

      const active = await membersService.findActive(organizationId, [
        ana.id,
        eva.id,
        revoked.id,
        otherOrgOnly.id,
        randomUUID(),
        'not-a-uuid',
      ]);

      expect(query).toHaveBeenCalledTimes(1);
      query.mockRestore();

      expect(active).toHaveLength(2);
      expect(active).toEqual(
        expect.arrayContaining([
          {
            userId: ana.id,
            role: 'OWNER',
            joinedAt: expect.any(Date) as Date,
          },
          {
            userId: eva.id,
            role: 'PROJECT_MANAGER',
            joinedAt: expect.any(Date) as Date,
          },
        ]),
      );

      expect(await membersService.findActive(organizationId, [])).toEqual([]);
      expect(await membersService.findActive('not-a-uuid', [ana.id])).toEqual(
        [],
      );

      // Sees uncommitted changes when a transaction manager is passed.
      const transactions = app.get(TransactionRunner);
      await expect(
        transactions.run(async (manager) => {
          await manager.query(
            `UPDATE "organization_memberships"
             SET "role" = 'ADMIN'
             WHERE "organization_id" = $1 AND "user_id" = $2`,
            [organizationId, eva.id],
          );
          await manager.query(
            `UPDATE "organization_memberships"
             SET "status" = 'REVOKED', "revoked_at" = now()
             WHERE "organization_id" = $1 AND "user_id" = $2`,
            [organizationId, ana.id],
          );
          const insideTx = await membersService.findActive(
            organizationId,
            [ana.id, eva.id],
            manager,
          );
          expect(insideTx).toEqual([
            {
              userId: eva.id,
              role: 'ADMIN',
              joinedAt: expect.any(Date) as Date,
            },
          ]);
          throw new Error('rollback test');
        }),
      ).rejects.toThrow('rollback test');
    });

    it('returns userId, firstName, lastName and email in one query even for revoked or non-member authors', async () => {
      const revoked = await registerUser(client, 'revoked');
      const outsider = await registerUser(client, 'outsider');
      await join(ana, 'OWNER');
      await insertMembership(
        app,
        organizationId,
        revoked.id,
        'MEMBER',
        'REVOKED',
      );
      await dataSource.query(
        `UPDATE "users"
         SET "first_name" = 'Ex', "last_name" = 'Miembro', "status" = 'DISABLED'
         WHERE "id" = $1`,
        [revoked.id],
      );

      const membersService = app.get(OrganizationMembersService);
      const query = vi.spyOn(dataSource, 'query');

      const profiles = await membersService.findProfiles([
        ana.id,
        revoked.id,
        outsider.id,
        randomUUID(),
        'invalid-uuid',
      ]);

      expect(query).toHaveBeenCalledTimes(1);
      query.mockRestore();

      expect(profiles).toHaveLength(3);
      expect(profiles).toEqual(
        expect.arrayContaining([
          {
            userId: ana.id,
            firstName: 'Ana',
            lastName: 'García',
            email: 'ana@example.com',
          },
          {
            userId: revoked.id,
            firstName: 'Ex',
            lastName: 'Miembro',
            email: 'revoked@example.com',
          },
          {
            userId: outsider.id,
            firstName: 'Ana',
            lastName: 'García',
            email: 'outsider@example.com',
          },
        ]),
      );

      expect(await membersService.findProfiles([])).toEqual([]);
      expect(await membersService.findProfiles(['not-a-uuid'])).toEqual([]);
    });
  });

  describe('Change of role', () => {
    const CHANGES = ORGANIZATION_ROLES.flatMap((from) =>
      ORGANIZATION_ROLES.map((to) => [from, to] as const),
    );
    const isLower = (role: OrganizationRole) =>
      role === 'PROJECT_MANAGER' || role === 'MEMBER';

    it.each(CHANGES)('an owner changes %s to %s', async (from, to) => {
      await join(ana, 'OWNER');
      await join(eva, from);
      const before = (await list()).items.find(
        ({ userId }) => userId === eva.id,
      );

      const response = await changeRole(ana, eva.id, to).expect(200);

      expect(response.body).toEqual({ ...before, role: to });
      expect((await list()).items).toContainEqual(response.body);
      expect(await readRole(ana)).toBe('OWNER');
      expect(await readActivity(dataSource)).toEqual(
        from === to
          ? []
          : [
              {
                organization_id: organizationId,
                actor_user_id: ana.id,
                action: 'member.role_changed',
                resource_type: 'member',
                resource_id: eva.id,
                metadata: { from, to },
              },
            ],
      );
    });

    it.each(CHANGES)('an admin changing %s to %s', async (from, to) => {
      await join(ana, 'ADMIN');
      await join(eva, from);
      const allowed = isLower(from) && isLower(to);

      const response = await changeRole(ana, eva.id, to);

      expect(response.status).toBe(allowed ? 200 : 403);
      expect(response.body).toMatchObject(
        allowed ? { role: to } : { code: 'INSUFFICIENT_ROLE' },
      );
      expect(await readRole(eva)).toBe(allowed ? to : from);
      expect(await readActivity(dataSource)).toHaveLength(
        allowed && from !== to ? 1 : 0,
      );
    });

    it('does not let an admin change their own role', async () => {
      await join(ana, 'ADMIN');
      for (const role of ['OWNER', 'MEMBER']) {
        const response = await changeRole(ana, ana.id, role).expect(403);
        expect(response.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
      }
    });

    it('takes effect in the next request of the member', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');
      await changeRole(ana, eva.id, 'MEMBER').expect(200);

      const response = await changeRole(eva, ana.id, 'MEMBER').expect(403);
      expect(response.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
      await client
        .post(`/organizations/${organizationId}/archive`, {}, eva.token)
        .expect(403);
      expect((await list('', eva)).items).toHaveLength(2);
    });

    it('lets an owner step down only if another active one is left', async () => {
      await join(ana, 'OWNER');
      await insertMembership(app, organizationId, eva.id, 'OWNER', 'REVOKED');
      // Nor does an owner of another organization count.
      await insertMembership(
        app,
        await insertOrganization(app),
        eva.id,
        'OWNER',
      );

      const rejected = await changeRole(ana, ana.id, 'ADMIN').expect(409);
      expect(rejected.body).toMatchObject({ code: 'LAST_OWNER' });
      expect(await readRole(ana)).toBe('OWNER');
      // It is not a change.
      await changeRole(ana, ana.id, 'OWNER').expect(200);
      expect(await readActivity(dataSource)).toEqual([]);

      await join(await registerUser(client, 'leo'), 'OWNER');
      await changeRole(ana, ana.id, 'ADMIN').expect(200);
      expect(await readRole(ana)).toBe('ADMIN');
    });

    it.each(['OWNER', 'ADMIN'] as const)(
      'answers the same 404 to %s for whoever is not an active member',
      async (role) => {
        await join(ana, role);
        const other = await insertOrganization(app);
        await insertMembership(app, other, ana.id, 'OWNER');
        await insertMembership(app, other, eva.id, 'MEMBER');
        const revoked = await registerUser(client, 'revoked');
        await insertMembership(
          app,
          organizationId,
          revoked.id,
          'MEMBER',
          'REVOKED',
        );

        for (const userId of [
          eva.id,
          revoked.id,
          randomUUID(),
          'probe',
          '%00',
          `${ana.id}0`,
        ]) {
          // Not even for a role that an admin cannot give.
          const response = await changeRole(ana, userId, 'OWNER');
          expect(response.status, userId).toBe(404);
          expect(response.body).toMatchObject({
            code: 'MEMBER_NOT_FOUND',
            message: 'Member not found',
          });
        }
        expect(await readRole(eva, other)).toBe('MEMBER');
        expect(await readRole(revoked)).toBe('MEMBER');
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );

    it('changes only the role in that organization', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');
      const other = await insertOrganization(app);
      await insertMembership(app, other, eva.id, 'MEMBER');
      await changeRole(ana, eva.id.toUpperCase(), 'ADMIN').expect(200);
      expect(await readRole(eva)).toBe('ADMIN');
      expect(await readRole(eva, other)).toBe('MEMBER');
    });

    it('validates the role and accepts nothing else', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');
      for (const body of [
        {},
        { role: null },
        { role: 'owner' },
        { role: ['ADMIN'] },
        { role: 'ADMIN', status: 'REVOKED' },
      ]) {
        const response = await client
          .patch(
            `/organizations/${organizationId}/members/${eva.id}`,
            body,
            ana.token,
          )
          .expect(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    });

    it('saves nothing if the activity cannot be recorded', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'MEMBER');
      vi.spyOn(
        app.get(ActivityService, { strict: false }),
        'record',
      ).mockRejectedValue(new Error('activity failed'));
      await changeRole(ana, eva.id, 'ADMIN').expect(500);
      expect(await readRole(eva)).toBe('MEMBER');
    });
  });

  describe('Invitations of whoever changes role', () => {
    let leo: TestUser;

    beforeEach(async () => {
      leo = await registerUser(client, 'leo');
      await join(ana, 'OWNER');
    });

    async function insertBacked(
      by: TestUser,
      role: OrganizationRole = 'MEMBER',
      options: Partial<NewTestInvitation> = {},
    ): Promise<string> {
      const { id } = await insertInvitation(app, {
        organizationId,
        invitedByUserId: by.id,
        role,
        ...options,
      });
      return id;
    }

    /** Sorted, because they have no order. */
    async function readRevoked(): Promise<string[]> {
      const rows = await dataSource.query<Array<{ id: string }>>(
        `SELECT "id" FROM "invitations" WHERE "status" = 'REVOKED'`,
      );
      return rows.map(({ id }) => id).sort();
    }

    async function readRevocations(): Promise<unknown[]> {
      return (await readActivity(dataSource)).filter(
        ({ action }) => action === 'invitation.revoked',
      );
    }

    function revocation(id: string, role: OrganizationRole): object {
      return {
        organization_id: organizationId,
        actor_user_id: ana.id,
        action: 'invitation.revoked',
        resource_type: 'invitation',
        resource_id: id,
        metadata: { role, reason: 'inviter_role_changed' },
      };
    }

    it('revokes only the ones of admin if an owner becomes admin', async () => {
      await join(eva, 'OWNER');
      const admin = await insertBacked(eva, 'ADMIN');
      const expired = await insertBacked(eva, 'ADMIN', {
        expiresAt: 'yesterday',
      });
      await insertBacked(eva, 'PROJECT_MANAGER');
      await insertBacked(eva, 'MEMBER');

      await changeRole(ana, eva.id, 'ADMIN').expect(200);

      expect(await readRevoked()).toEqual([admin, expired].sort());
      const revocations = await readRevocations();
      expect(revocations).toHaveLength(2);
      expect(revocations).toEqual(
        expect.arrayContaining([
          revocation(admin, 'ADMIN'),
          revocation(expired, 'ADMIN'),
        ]),
      );
    });

    it.each(['PROJECT_MANAGER', 'MEMBER'] as const)(
      'revokes all of them if an admin becomes %s',
      async (role) => {
        await join(eva, 'ADMIN');
        const manager = await insertBacked(eva, 'PROJECT_MANAGER');
        const member = await insertBacked(eva, 'MEMBER', {
          expiresAt: 'yesterday',
        });

        await changeRole(ana, eva.id, role).expect(200);

        expect(await readRevoked()).toEqual([manager, member].sort());
        const revocations = await readRevocations();
        expect(revocations).toHaveLength(2);
        expect(revocations).toEqual(
          expect.arrayContaining([
            revocation(manager, 'PROJECT_MANAGER'),
            revocation(member, 'MEMBER'),
          ]),
        );
      },
    );

    it('also revokes them if an owner steps down', async () => {
      await join(eva, 'OWNER');
      const id = await insertBacked(ana, 'ADMIN');
      await changeRole(ana, ana.id, 'MEMBER').expect(200);
      expect(await readRevocations()).toEqual([revocation(id, 'ADMIN')]);
    });

    it('leaves the ones of others, of other organizations and already answered', async () => {
      await join(eva, 'ADMIN');
      await join(leo, 'ADMIN');
      const other = await insertOrganization(app);
      await insertMembership(app, other, eva.id, 'ADMIN');
      await insertBacked(eva, 'MEMBER', { organizationId: other });
      await insertBacked(leo);
      await insertBacked(ana, 'ADMIN');
      for (const status of ['ACCEPTED', 'REJECTED']) {
        await insertBacked(eva, 'MEMBER', { status });
      }
      const own = await insertBacked(eva);

      await changeRole(ana, eva.id, 'MEMBER').expect(200);

      expect(await readRevoked()).toEqual([own]);
      expect(await readRevocations()).toEqual([revocation(own, 'MEMBER')]);
    });

    it('goes by who resent them last', async () => {
      await join(eva, 'ADMIN');
      await join(leo, 'ADMIN');
      const givenAway = await insertBacked(eva);
      const taken = await insertBacked(leo);
      for (const [id, { token }] of [
        [givenAway, leo],
        [taken, eva],
      ] as const) {
        await client
          .post(
            `/organizations/${organizationId}/invitations/${id}/resend`,
            {},
            token,
          )
          .expect(200);
      }

      await changeRole(ana, eva.id, 'MEMBER').expect(200);
      expect(await readRevoked()).toEqual([taken]);
    });

    it('revokes nothing if the role goes up, stays or is not changed', async () => {
      await join(eva, 'ADMIN');
      await insertBacked(eva, 'PROJECT_MANAGER');
      await insertBacked(eva, 'MEMBER');
      await insertBacked(ana, 'ADMIN');

      await changeRole(ana, eva.id, 'ADMIN').expect(200);
      // The last owner, and someone whom an admin cannot change.
      await changeRole(ana, ana.id, 'MEMBER').expect(409);
      await changeRole(eva, eva.id, 'MEMBER').expect(403);
      await changeRole(ana, eva.id, 'OWNER').expect(200);

      expect(await readRevoked()).toEqual([]);
      expect(await readRevocations()).toEqual([]);
    });

    it.each(['member.role_changed', 'invitation.revoked'])(
      'changes neither the role nor them if %s cannot be recorded',
      async (failing) => {
        await join(eva, 'ADMIN');
        await insertBacked(eva);
        await insertBacked(eva);
        const activity = app.get(ActivityService, { strict: false });
        const record = activity.record.bind(activity);
        vi.spyOn(activity, 'record').mockImplementation(
          async (manager, entry) => {
            if (entry.action === failing) {
              throw new Error('activity failed');
            }
            await record(manager, entry);
          },
        );

        await changeRole(ana, eva.id, 'MEMBER').expect(500);

        expect(await readRole(eva)).toBe('ADMIN');
        expect(await readRevoked()).toEqual([]);
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );
  });

  describe('Simultaneous changes', () => {
    it('leave an owner if the only two step down', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');

      const responses = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => changeRole(ana, ana.id, 'MEMBER'),
        () => changeRole(eva, eva.id, 'MEMBER'),
      );

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(
        responses.find(({ status }) => status === 409)?.body,
      ).toMatchObject({ code: 'LAST_OWNER' });
      expect([await readRole(ana), await readRole(eva)].sort()).toEqual([
        'MEMBER',
        'OWNER',
      ]);
      expect(await readActivity(dataSource)).toHaveLength(1);
    });

    it('leave an owner if the only two demote each other', async () => {
      await join(ana, 'OWNER');
      await join(eva, 'OWNER');

      const responses = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => changeRole(ana, eva.id, 'MEMBER'),
        () => changeRole(eva, ana.id, 'MEMBER'),
      );

      // The second one is no longer an owner.
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 403]);
      expect([await readRole(ana), await readRole(eva)].sort()).toEqual([
        'MEMBER',
        'OWNER',
      ]);
      expect(await readActivity(dataSource)).toHaveLength(1);
    });

    it('save nothing for an admin who is demoted while waiting', async () => {
      await join(ana, 'ADMIN');
      await join(eva, 'MEMBER');

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `UPDATE "organization_memberships" SET "role" = 'MEMBER' WHERE "user_id" = '${ana.id}'`,
        ],
        () => changeRole(ana, eva.id, 'PROJECT_MANAGER'),
      );

      expect(response?.status).toBe(403);
      expect(response?.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
      expect(await readRole(eva)).toBe('MEMBER');
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('are decided with the roles saved while waiting', async () => {
      await join(ana, 'ADMIN');
      await join(eva, 'MEMBER');

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `UPDATE "organization_memberships" SET "role" = 'ADMIN' WHERE "user_id" = '${eva.id}'`,
        ],
        () => changeRole(ana, eva.id, 'PROJECT_MANAGER'),
      );

      expect(response?.status).toBe(403);
      expect(response?.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
      expect(await readRole(eva)).toBe('ADMIN');
    });
  });

  it('are documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    expect(
      describePath(document, '/organizations/{organizationId}/members'),
    ).toEqual([
      [
        'get',
        ['cursor', 'limit', 'organizationId'],
        ['200', '400', '401', '404'],
      ],
    ]);
    expect(
      describePath(
        document,
        '/organizations/{organizationId}/members/{userId}',
      ),
    ).toEqual([
      [
        'patch',
        ['organizationId', 'userId'],
        ['200', '400', '401', '403', '404', '409'],
      ],
    ]);
    expect(
      Object.keys(
        document.components.schemas['MemberResponseDto']?.properties ?? {},
      ),
    ).toEqual(['userId', 'firstName', 'lastName', 'email', 'role', 'joinedAt']);
  });
});
