import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../src/common/access/index.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import type { Page } from '../src/common/pagination/index.js';
import { TransactionRunner } from '../src/common/database/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { readActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganization,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { insertTeam, insertTeamMembership } from './support/teams.js';
import { useTestEnv } from './support/test-env.js';
import { sendWhileHolding, waitForLock } from './support/wait-for-lock.js';

interface TeamBody {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TeamMemberBody {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  isLead: boolean;
  joinedAt: string;
}

const MANAGERS: readonly OrganizationRole[] = ['OWNER', 'ADMIN'];

describe('Teams', () => {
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
    vi.restoreAllMocks();
    await app.close();
  });

  function join(
    user: TestUser,
    role: OrganizationRole = 'MEMBER',
    organization = organizationId,
  ): Promise<void> {
    return insertMembership(app, organization, user.id, role);
  }

  function team(
    options?: Parameters<typeof insertTeam>[3],
    organization = organizationId,
  ): Promise<string> {
    return insertTeam(app, organization, ana.id, options);
  }

  function addToTeam(
    teamId: string,
    user: TestUser,
    isLead = false,
    joinedAt?: string,
  ): Promise<void> {
    return insertTeamMembership(
      app,
      organizationId,
      teamId,
      user.id,
      isLead,
      joinedAt,
    );
  }

  function path(suffix = ''): string {
    return `/organizations/${organizationId}/teams${suffix}`;
  }

  function create(body: object, actor = ana): request.Test {
    return client.post(path(), body, actor.token);
  }

  function update(teamId: string, body: object, actor = ana): request.Test {
    return client.patch(path(`/${teamId}`), body, actor.token);
  }

  function archive(teamId: string, actor = ana): request.Test {
    return client.post(path(`/${teamId}/archive`), {}, actor.token);
  }

  function restore(teamId: string, actor = ana): request.Test {
    return client.post(path(`/${teamId}/restore`), {}, actor.token);
  }

  function put(
    teamId: string,
    userId: string,
    body?: object,
    actor = ana,
  ): request.Test {
    const call = request(client.server)
      .put(path(`/${teamId}/members/${userId}`))
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${actor.token}`);
    return body === undefined ? call : call.send(body);
  }

  function remove(teamId: string, userId: string, actor = ana): request.Test {
    return client.delete(path(`/${teamId}/members/${userId}`), actor.token);
  }

  function get(suffix = '', actor = ana): request.Test {
    return client.get(path(suffix), actor.token);
  }

  async function listTeams(query = ''): Promise<Page<TeamBody>> {
    const response = await get(query).expect(200);
    return response.body as Page<TeamBody>;
  }

  async function listMembers(
    teamId: string,
    query = '',
  ): Promise<Page<TeamMemberBody>> {
    const response = await get(`/${teamId}/members${query}`).expect(200);
    return response.body as Page<TeamMemberBody>;
  }

  function readTeams(): Promise<Array<Record<string, unknown>>> {
    return dataSource.query(
      `SELECT "name", "description", "archived_at" IS NOT NULL AS "archived"
       FROM "teams" ORDER BY "created_at", "id"`,
    );
  }

  function readTeamMemberships(): Promise<
    Array<{ userId: string; isLead: boolean }>
  > {
    return dataSource.query(
      `SELECT "user_id" AS "userId", "is_lead" AS "isLead"
       FROM "team_memberships" ORDER BY "joined_at", "user_id"`,
    );
  }

  function entry(
    action: string,
    teamId: string,
    metadata: object | null = null,
    actor = ana,
  ): Record<string, unknown> {
    return {
      organization_id: organizationId,
      actor_user_id: actor.id,
      action,
      resource_type: 'team',
      resource_id: teamId,
      metadata,
    };
  }

  describe('Permissions', () => {
    it.each(ORGANIZATION_ROLES)('lets %s see the teams', async (role) => {
      await join(ana, role);
      const teamId = await team();

      await get().expect(200);
      await get(`/${teamId}`).expect(200);
      await get(`/${teamId}/members`).expect(200);
    });

    it.each(ORGANIZATION_ROLES)(
      'lets only owners and admins change teams and their members: %s',
      async (role) => {
        await join(ana, role);
        await join(eva);
        const teamId = await team({ name: 'Ops' });
        const allowed = MANAGERS.includes(role);
        const calls: Array<[() => request.Test, number]> = [
          [() => create({ name: 'Backend' }), 201],
          [() => update(teamId, { name: 'Platform' }), 200],
          [() => put(teamId, eva.id), 200],
          [() => remove(teamId, eva.id), 204],
          [() => archive(teamId), 200],
          [() => restore(teamId), 200],
        ];

        for (const [call, status] of calls) {
          const response = await call();
          if (allowed) {
            expect(response.status, response.text).toBe(status);
          } else {
            expectError(response, 403, 'INSUFFICIENT_ROLE');
          }
        }

        if (!allowed) {
          expect(await readTeams()).toEqual([
            { name: 'Ops', description: null, archived: false },
          ]);
          expect(await readTeamMemberships()).toEqual([]);
          expect(await readActivity(dataSource)).toEqual([]);
        }
      },
    );
  });

  describe('Creating and changing', () => {
    beforeEach(async () => {
      await join(ana, 'ADMIN');
    });

    it('creates a team and records it', async () => {
      const response = await create({
        name: '  Backend  ',
        description: 'First line\nSecond line',
      }).expect(201);
      const created = response.body as TeamBody;

      expect(created).toEqual({
        id: expect.any(String) as string,
        name: 'Backend',
        description: 'First line\nSecond line',
        archivedAt: null,
        createdAt: expect.any(String) as string,
        updatedAt: created.createdAt,
      });
      expect((await get(`/${created.id}`).expect(200)).body).toEqual(created);
      expect(await readActivity(dataSource)).toEqual([
        entry('team.created', created.id),
      ]);
    });

    it.each([
      {},
      { name: '' },
      { name: '   ' },
      { name: 'a'.repeat(101) },
      { name: 'Two\nlines' },
      { name: null },
      { name: 'Backend', description: 'a'.repeat(2001) },
      { name: 'Backend', description: 'null \0 character' },
      { name: 'Backend', description: 7 },
      { name: 'Backend', unknown: true },
    ])('rejects the body %o', async (body) => {
      expectError(await create(body), 400, 'VALIDATION_ERROR');
      expect(await readTeams()).toEqual([]);
    });

    it('accepts the longest name and description', async () => {
      await create({
        name: 'a'.repeat(100),
        description: '😀'.repeat(2000),
      }).expect(201);
    });

    it('changes only the fields sent and records which ones', async () => {
      const teamId = await team({ description: 'Old' });

      const renamed = await update(teamId, { name: 'Platform' }).expect(200);
      expect(renamed.body).toMatchObject({
        name: 'Platform',
        description: 'Old',
      });
      await update(teamId, { description: null }).expect(200);
      await update(teamId, { name: 'Core', description: 'New' }).expect(200);

      expect(await readTeams()).toEqual([
        { name: 'Core', description: 'New', archived: false },
      ]);
      expect(await readActivity(dataSource)).toEqual([
        entry('team.updated', teamId, { fields: ['name'] }),
        entry('team.updated', teamId, { fields: ['description'] }),
        entry('team.updated', teamId, { fields: ['name', 'description'] }),
      ]);
    });

    it.each([
      {},
      { name: 'Backend' },
      { description: null },
      { name: ' Backend ', description: null },
    ])('changes and records nothing with %o', async (body) => {
      const teamId = await team();
      const before = (await get(`/${teamId}`).expect(200)).body as TeamBody;

      const response = await update(teamId, body).expect(200);

      expect(response.body).toEqual(before);
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('does not accept a null name when changing', async () => {
      const teamId = await team();
      expectError(
        await update(teamId, { name: null }),
        400,
        'VALIDATION_ERROR',
      );
    });

    it('archives and restores, and records it', async () => {
      const teamId = await team();

      const archived = await archive(teamId).expect(200);
      expect((archived.body as TeamBody).archivedAt).toEqual(
        expect.any(String),
      );
      expect((await get(`/${teamId}`).expect(200)).body).toEqual(archived.body);

      const restored = await restore(teamId).expect(200);
      expect((restored.body as TeamBody).archivedAt).toBeNull();
      expect(await readActivity(dataSource)).toEqual([
        entry('team.archived', teamId),
        entry('team.restored', teamId),
      ]);
    });

    it('saves nothing if the activity cannot be recorded', async () => {
      await join(eva);
      const teamId = await team({ name: 'Ops' });
      await addToTeam(teamId, eva);
      const archivedId = await team({ name: 'Old', archived: true });
      vi.spyOn(
        app.get(ActivityService, { strict: false }),
        'record',
      ).mockRejectedValue(new Error('No activity'));

      for (const call of [
        () => create({ name: 'Backend' }),
        () => update(teamId, { name: 'Platform' }),
        () => put(teamId, eva.id, { isLead: true }),
        () => put(teamId, ana.id),
        () => remove(teamId, eva.id),
        () => archive(teamId),
        () => restore(archivedId),
      ]) {
        await call().expect(500);
      }

      expect(await readTeams()).toEqual([
        { name: 'Ops', description: null, archived: false },
        { name: 'Old', description: null, archived: true },
      ]);
      expect(await readTeamMemberships()).toEqual([
        { userId: eva.id, isLead: false },
      ]);
    });

    it('limits the creations of each user per hour', async () => {
      for (let number = 1; number <= 60; number += 1) {
        await create({ name: `Team ${number}` }).expect(201);
      }
      await create({ name: 'One more' }).expect(429);
    });
  });

  describe('Listing teams', () => {
    beforeEach(async () => {
      await join(ana, 'MEMBER');
    });

    it('goes from the oldest to the newest, separating the archived ones', async () => {
      const newest = await team({ name: 'C', createdAt: '2026-01-03Z' });
      const oldest = await team({ name: 'A', createdAt: '2026-01-01Z' });
      const middle = await team({ name: 'B', createdAt: '2026-01-02Z' });
      const archived = await team({ name: 'D', archived: true });
      // Of another organization of the same person.
      const other = await insertOrganization(app);
      await join(ana, 'OWNER', other);
      await team({ name: 'E' }, other);

      const paged = await listPages(listTeams, 2);
      expect(paged.map((page) => page.map(({ id }) => id))).toEqual([
        [oldest, middle],
        [newest],
      ]);
      for (const query of ['', '?archived=false']) {
        expect((await listTeams(query)).items.map(({ id }) => id)).toEqual([
          oldest,
          middle,
          newest,
        ]);
      }
      expect(
        (await listTeams('?archived=true')).items.map(({ id }) => id),
      ).toEqual([archived]);
    });

    it.each(['archived=yes', 'archived=', 'limit=0', 'cursor=x', 'name=A'])(
      'rejects ?%s',
      async (query) => {
        expectError(await get(`?${query}`), 400, 'VALIDATION_ERROR');
      },
    );

    it('makes the same number of queries for any number of teams', async () => {
      await team({ name: 'A' });
      const query = vi.spyOn(dataSource, 'query');
      const countQueries = async (teams: number): Promise<number> => {
        query.mockClear();
        expect((await listTeams()).items).toHaveLength(teams);
        return query.mock.calls.length;
      };

      const one = await countQueries(1);
      for (const name of ['B', 'C', 'D']) {
        await team({ name });
      }

      expect(await countQueries(4)).toBe(one);
    });
  });

  describe('Members', () => {
    let teamId: string;

    beforeEach(async () => {
      await join(ana, 'OWNER');
      await join(eva);
      teamId = await team();
    });

    it('adds, changes and removes a person, and records it', async () => {
      const added = await put(teamId, eva.id).expect(200);
      const member = added.body as TeamMemberBody;
      expect(member).toEqual({
        userId: eva.id,
        firstName: 'Ana',
        lastName: 'García',
        email: 'eva@example.com',
        isLead: false,
        joinedAt: expect.any(String) as string,
      });

      const lead = await put(teamId, eva.id, { isLead: true }).expect(200);
      expect(lead.body).toEqual({ ...member, isLead: true });
      // Several leads are allowed.
      await put(teamId, ana.id, { isLead: true }).expect(200);
      expect((await listMembers(teamId)).items).toEqual([
        { ...member, isLead: true },
        expect.objectContaining({ userId: ana.id, isLead: true }),
      ]);

      // Without `isLead` it is `false`.
      const plain = await put(teamId, eva.id, {}).expect(200);
      expect(plain.body).toEqual(member);

      await remove(teamId, eva.id).expect(204);
      expect(await readTeamMemberships()).toEqual([
        { userId: ana.id, isLead: true },
      ]);
      const metadata = { userId: eva.id };
      expect(await readActivity(dataSource)).toEqual([
        entry('team.member_added', teamId, metadata),
        entry('team.member_updated', teamId, metadata),
        entry('team.member_added', teamId, { userId: ana.id }),
        entry('team.member_updated', teamId, metadata),
        entry('team.member_removed', teamId, metadata),
      ]);
    });

    it('records nothing if the person is already like that', async () => {
      await addToTeam(teamId, eva, true);

      const response = await put(teamId, eva.id.toUpperCase(), {
        isLead: true,
      }).expect(200);

      expect(response.body).toMatchObject({ userId: eva.id, isLead: true });
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it.each([
      { isLead: 'true' },
      { isLead: null },
      { isLead: 1 },
      { role: 'ADMIN' },
    ])('rejects the body %o', async (body) => {
      expectError(await put(teamId, eva.id, body), 400, 'VALIDATION_ERROR');
      expect(await readTeamMemberships()).toEqual([]);
    });

    it('lists only the active members, with full pages', async () => {
      const people: TestUser[] = [];
      for (const [index, name] of ['leo', 'eli', 'noa', 'max'].entries()) {
        const user = await registerUser(client, name);
        await join(user);
        await addToTeam(teamId, user, false, `2026-01-0${index + 1}Z`);
        people.push(user);
      }
      await dataSource.query(
        `UPDATE "organization_memberships"
         SET "status" = 'REVOKED', "revoked_at" = now()
         WHERE "user_id" = ANY($1::uuid[])`,
        [[people[0]?.id, people[2]?.id]],
      );

      const pages = await listPages(
        (query) => listMembers(teamId, query),
        1,
        null,
      );

      expect(pages.map((page) => page.map(({ userId }) => userId))).toEqual([
        [people[1]?.id],
        [people[3]?.id],
      ]);
      // Their rows stay.
      expect(await readTeamMemberships()).toHaveLength(4);
    });

    it('removes the row of who left the organization', async () => {
      await addToTeam(teamId, eva);
      await dataSource.query(
        `UPDATE "organization_memberships"
         SET "status" = 'REVOKED', "revoked_at" = now() WHERE "user_id" = $1`,
        [eva.id],
      );

      expectError(await put(teamId, eva.id), 404, 'MEMBER_NOT_FOUND');
      await remove(teamId, eva.id).expect(204);
      expect(await readTeamMemberships()).toEqual([]);
    });

    it('makes the same number of queries for any number of members', async () => {
      await addToTeam(teamId, eva);
      const query = vi.spyOn(dataSource, 'query');
      const countQueries = async (members: number): Promise<number> => {
        query.mockClear();
        expect((await listMembers(teamId)).items).toHaveLength(members);
        return query.mock.calls.length;
      };

      const one = await countQueries(1);
      for (const name of ['leo', 'eli', 'noa']) {
        const user = await registerUser(client, name);
        await join(user);
        await addToTeam(teamId, user);
      }

      expect(await countQueries(4)).toBe(one);
    });
  });

  describe('Errors', () => {
    beforeEach(async () => {
      await join(ana, 'OWNER');
      await join(eva);
    });

    /** Every route with a team, with a valid body. */
    function teamCalls(teamId: string): Array<[string, () => request.Test]> {
      return [
        ['get', () => get(`/${teamId}`)],
        ['members', () => get(`/${teamId}/members`)],
        ['update', () => update(teamId, { name: 'Platform' })],
        ['archive', () => archive(teamId)],
        ['restore', () => restore(teamId)],
        ['put', () => put(teamId, eva.id)],
        ['remove', () => remove(teamId, eva.id)],
      ];
    }

    it('answers 404 for a team that is missing, malformed or of another organization', async () => {
      const other = await insertOrganization(app);
      await join(ana, 'OWNER', other);
      // Archived, so that no other error could come first.
      const foreign = await team({ archived: true }, other);

      for (const teamId of [randomUUID(), 'probe', '%00', foreign]) {
        for (const [name, call] of teamCalls(teamId)) {
          const response = await call();
          expect(response.body, `${name} ${teamId}`).toMatchObject({
            statusCode: 404,
            code: 'TEAM_NOT_FOUND',
          });
        }
      }
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('rejects every write but restoring on an archived team', async () => {
      // With an active team of the same name, and a person who is not a member.
      await team({ name: 'Platform' });
      const teamId = await team({ archived: true });

      for (const call of [
        () => update(teamId, { name: 'Platform' }),
        () => update(teamId, {}),
        () => archive(teamId),
        () => put(teamId, randomUUID()),
        () => remove(teamId, randomUUID()),
      ]) {
        expectError(await call(), 409, 'TEAM_ARCHIVED');
      }
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('rejects restoring a team that is not archived', async () => {
      expectError(await restore(await team()), 409, 'TEAM_NOT_ARCHIVED');
    });

    it('puts the errors of the organization first', async () => {
      const teamId = await team({ archived: true });
      await dataSource.query(
        `UPDATE "organizations" SET "archived_at" = now()`,
      );

      expectError(
        await update(teamId, { name: 'Platform' }),
        409,
        'ORGANIZATION_ARCHIVED',
      );
      expectError(await restore(randomUUID()), 409, 'ORGANIZATION_ARCHIVED');
      expectError(
        await update(randomUUID(), {}, eva),
        403,
        'INSUFFICIENT_ROLE',
      );
    });

    it('rejects adding who is not an active member', async () => {
      const teamId = await team();
      const outsider = await registerUser(client, 'outsider');
      const other = await insertOrganization(app);
      await join(outsider, 'OWNER', other);
      const revoked = await registerUser(client, 'revoked');
      await insertMembership(
        app,
        organizationId,
        revoked.id,
        'MEMBER',
        'REVOKED',
      );

      for (const userId of [outsider.id, revoked.id, randomUUID(), 'probe']) {
        expectError(await put(teamId, userId), 404, 'MEMBER_NOT_FOUND');
      }
      expect(await readTeamMemberships()).toEqual([]);
    });

    it('rejects removing who is not in the team', async () => {
      const teamId = await team();

      for (const userId of [eva.id, randomUUID(), 'probe']) {
        expectError(await remove(teamId, userId), 404, 'TEAM_MEMBER_NOT_FOUND');
      }
    });

    it('does not repeat the name of an unarchived team, whatever the case', async () => {
      await team({ name: 'Backend' });
      const other = await team({ name: 'Ops' });
      const archived = await team({ name: 'BACKEND', archived: true });

      expectError(await create({ name: 'backend' }), 409, 'TEAM_NAME_TAKEN');
      expectError(
        await update(other, { name: 'bAckend', description: 'x' }),
        409,
        'TEAM_NAME_TAKEN',
      );
      expectError(await restore(archived), 409, 'TEAM_NAME_TAKEN');
      expect(await readTeams()).toEqual([
        { name: 'Backend', description: null, archived: false },
        { name: 'Ops', description: null, archived: false },
        { name: 'BACKEND', description: null, archived: true },
      ]);
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('lets a team change the case of its name, and reuse an archived one', async () => {
      const teamId = await team({ name: 'Backend' });
      await update(teamId, { name: 'BACKEND' }).expect(200);
      await archive(teamId).expect(200);
      await create({ name: 'backend' }).expect(201);
    });
  });

  describe('Simultaneous changes', () => {
    beforeEach(async () => {
      await join(ana, 'OWNER');
      await join(eva);
    });

    const lockTeam = (teamId: string) =>
      `SELECT 1 FROM "teams" WHERE "id" = '${teamId}' FOR UPDATE`;

    function statusesAndCodes(
      responses: readonly request.Response[],
    ): string[] {
      return responses
        .map(({ status, body }) => {
          const { code = '' } = body as { code?: string };
          return `${status} ${code}`.trim();
        })
        .sort();
    }

    it('create only one team with the same name', async () => {
      const responses = await sendWhileHolding(
        dataSource,
        'SELECT 1 FROM "organizations" FOR UPDATE',
        [],
        () => create({ name: 'Backend' }),
        () => create({ name: 'backend' }),
      );

      expect(statusesAndCodes(responses)).toEqual([
        '201',
        '409 TEAM_NAME_TAKEN',
      ]);
      expect(await readTeams()).toHaveLength(1);
      expect(await readActivity(dataSource)).toHaveLength(1);
    });

    it.each(['create', 'update', 'restore'] as const)(
      'answer 409 to %s when the name is taken by a transaction still open',
      async (operation) => {
        const teamId = await team({
          name: operation === 'restore' ? 'Backend' : 'Ops',
          archived: operation === 'restore',
        });
        const calls = {
          create: () => create({ name: 'Backend' }),
          update: () => update(teamId, { name: 'Backend' }),
          restore: () => restore(teamId),
        };

        // No earlier check can see the name. Renaming waits for the lock of the
        // organization, the others for the unique index.
        const [response] = await sendWhileHolding(
          dataSource,
          `INSERT INTO "teams" ("organization_id", "name", "created_by_user_id")
           VALUES ('${organizationId}', 'Backend', '${ana.id}')`,
          [],
          calls[operation],
        );

        expectError(response, 409, 'TEAM_NAME_TAKEN');
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );

    it.each([
      [false, ['team.member_added']],
      [true, ['team.member_added', 'team.member_updated']],
    ])(
      'add the same person once, the second time with isLead %s',
      async (isLead, actions) => {
        const teamId = await team();

        const responses = await sendWhileHolding(
          dataSource,
          lockTeam(teamId),
          [],
          () => put(teamId, eva.id),
          () => put(teamId, eva.id, { isLead }),
        );

        expect(statusesAndCodes(responses)).toEqual(['200', '200']);
        expect(await readTeamMemberships()).toEqual([
          { userId: eva.id, isLead },
        ]);
        const activity = await readActivity(dataSource);
        expect(activity.map(({ action }) => action)).toEqual(actions);
      },
    );

    it.each(['update', 'archive', 'put', 'remove'] as const)(
      'save nothing for %s if the team is archived while it waits',
      async (operation) => {
        const teamId = await team();
        await addToTeam(teamId, eva);
        const calls = {
          update: () => update(teamId, { name: 'Platform' }),
          archive: () => archive(teamId),
          put: () => put(teamId, eva.id, { isLead: true }),
          remove: () => remove(teamId, eva.id),
        };

        const [response] = await sendWhileHolding(
          dataSource,
          lockTeam(teamId),
          [`UPDATE "teams" SET "archived_at" = now() WHERE "id" = '${teamId}'`],
          calls[operation],
        );

        expectError(response, 409, 'TEAM_ARCHIVED');
        expect(await readTeams()).toEqual([
          { name: 'Backend', description: null, archived: true },
        ]);
        expect(await readTeamMemberships()).toEqual([
          { userId: eva.id, isLead: false },
        ]);
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );

    /**
     * Stops every write of a team between its row and the check of its name,
     * until the advisory lock 1 is free: an index built before the one of the
     * names is filled before it. Returns the function that undoes it.
     */
    async function pauseBeforeNameCheck(): Promise<() => Promise<void>> {
      const [{ definition }] = await dataSource.query<[{ definition: string }]>(
        `SELECT pg_get_indexdef('uq_teams_org_name_active'::regclass) AS "definition"`,
      );
      await dataSource.transaction(async (manager) => {
        await manager.query(
          `CREATE FUNCTION "test_pause"(text) RETURNS int IMMUTABLE LANGUAGE plpgsql
           AS 'BEGIN PERFORM pg_advisory_xact_lock_shared(1); RETURN 1; END'`,
        );
        await manager.query('DROP INDEX "uq_teams_org_name_active"');
        await manager.query(
          'CREATE INDEX "test_pause_index" ON "teams" ("test_pause"("name"))',
        );
        await manager.query(definition);
      });
      return async () => {
        await dataSource.query('DROP INDEX "test_pause_index"');
        await dataSource.query('DROP FUNCTION "test_pause"(text)');
      };
    }

    it('answer 409 to two teams that swap their names, without a deadlock', async () => {
      const first = await team({ name: 'A' });
      const second = await team({ name: 'B' });
      const resume = await pauseBeforeNameCheck();
      try {
        const responses = await sendWhileHolding(
          dataSource,
          'SELECT pg_advisory_xact_lock(1)',
          [],
          () => update(first, { name: 'B' }),
          () => update(second, { name: 'A' }),
        );

        expect(statusesAndCodes(responses)).toEqual([
          '409 TEAM_NAME_TAKEN',
          '409 TEAM_NAME_TAKEN',
        ]);
      } finally {
        await resume();
      }
    });

    it('make a change without name wait only for its own team', async () => {
      const first = await team({ name: 'A' });
      const second = await team({ name: 'B' });
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(lockTeam(first));
        const blocked = update(first, { description: 'x' }).then(
          (response) => response,
        );
        await waitForLock(dataSource);

        await update(second, { description: 'x' }).expect(200);

        await other.commitTransaction();
        expect((await blocked).status).toBe(200);
      } finally {
        if (other.isTransactionActive) {
          await other.rollbackTransaction();
        }
        await other.release();
      }
    });

    it.each(['create', 'archive', 'put'] as const)(
      'date what %s saves after the wait for the lock',
      async (operation) => {
        const teamId = await team({ name: 'Ops' });
        const { lock, call, date } = {
          create: {
            lock: 'SELECT 1 FROM "organizations" FOR UPDATE',
            call: () => create({ name: 'Backend' }),
            date: `SELECT "created_at" FROM "teams" WHERE "name" = 'Backend'`,
          },
          archive: {
            lock: lockTeam(teamId),
            call: () => archive(teamId),
            date: 'SELECT "archived_at" FROM "teams"',
          },
          put: {
            lock: lockTeam(teamId),
            call: () => put(teamId, eva.id),
            date: 'SELECT "joined_at" FROM "team_memberships"',
          },
        }[operation];
        const other = dataSource.createQueryRunner();
        await other.startTransaction();
        try {
          await other.query(lock);
          const pending = call().then((response) => response);
          await waitForLock(dataSource);
          // As a text, which keeps the microseconds.
          const [{ releasedAt }] = (await other.query(
            'SELECT clock_timestamp()::text AS "releasedAt"',
          )) as [{ releasedAt: string }];
          await other.commitTransaction();
          expect((await pending).status).toBeLessThan(300);

          const [{ isLater }] = await dataSource.query<[{ isLater: boolean }]>(
            `SELECT (${date}) > $1::timestamptz AS "isLater"`,
            [releasedAt],
          );
          expect(isLater).toBe(true);
        } finally {
          if (other.isTransactionActive) {
            await other.rollbackTransaction();
          }
          await other.release();
        }
      },
    );

    it('add a person without asking for a second connection in the transaction', async () => {
      const teamId = await team();
      const transactions = app.get(TransactionRunner, { strict: false });
      const run = transactions.run.bind(transactions);
      let connections: number | undefined;
      vi.spyOn(transactions, 'run').mockImplementationOnce((work) =>
        run(async (manager) => {
          // Any query outside `manager` creates its own query runner.
          const created = vi.spyOn(dataSource, 'createQueryRunner');
          const result = await work(manager);
          connections = created.mock.calls.length;
          created.mockRestore();
          return result;
        }),
      );

      await put(teamId, eva.id).expect(200);

      expect(connections).toBe(0);
    });

    it('change two teams without waiting for each other, nor for readers of the organization', async () => {
      const first = await team({ name: 'A' });
      const second = await team({ name: 'B' });
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        // As any write in an inner level does.
        await other.query('SELECT 1 FROM "organizations" FOR SHARE');
        await other.query(lockTeam(first));
        const blocked = update(first, { description: 'x' }).then(
          (response) => response,
        );
        await waitForLock(dataSource);

        await update(second, { description: 'x' }).expect(200);
        await put(second, eva.id).expect(200);
        await create({ name: 'C' }).expect(201);

        await other.commitTransaction();
        expect((await blocked).status).toBe(200);
      } finally {
        if (other.isTransactionActive) {
          await other.rollbackTransaction();
        }
        await other.release();
      }
    });
  });

  it('are documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const describeRoute = (suffix: string) =>
      describePath(document, `/organizations/{organizationId}/teams${suffix}`);
    const team = ['organizationId', 'teamId'];
    const member = ['organizationId', 'teamId', 'userId'];

    expect(describeRoute('')).toEqual([
      [
        'post',
        ['organizationId'],
        ['201', '400', '401', '403', '404', '409', '429'],
      ],
      [
        'get',
        ['archived', 'cursor', 'limit', 'organizationId'],
        ['200', '400', '401', '404'],
      ],
    ]);
    expect(describeRoute('/{teamId}')).toEqual([
      ['get', team, ['200', '401', '404']],
      ['patch', team, ['200', '400', '401', '403', '404', '409']],
    ]);
    for (const action of ['archive', 'restore']) {
      expect(describeRoute(`/{teamId}/${action}`)).toEqual([
        ['post', team, ['200', '401', '403', '404', '409']],
      ]);
    }
    expect(describeRoute('/{teamId}/members')).toEqual([
      ['get', ['cursor', 'limit', ...team], ['200', '400', '401', '404']],
    ]);
    expect(describeRoute('/{teamId}/members/{userId}')).toEqual([
      ['put', member, ['200', '400', '401', '403', '404', '409']],
      ['delete', member, ['204', '401', '403', '404', '409']],
    ]);
  });
});
