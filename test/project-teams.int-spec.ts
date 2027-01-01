import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { ProjectAccessService } from '../src/modules/projects/index.js';
import { TeamDirectoryService } from '../src/modules/teams/index.js';
import { captureError } from './support/capture-error.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import {
  insertProject,
  insertProjectMembership,
  insertProjectTeam,
} from './support/projects.js';
import { insertTeam, insertTeamMembership } from './support/teams.js';
import { useTestEnv } from './support/test-env.js';
import { sendWhileHolding, waitForLock } from './support/wait-for-lock.js';

interface TeamBody {
  id: string;
  name: string;
  archivedAt: string | null;
  assignedAt: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LOCK_PROJECTS = 'SELECT 1 FROM "projects" FOR UPDATE';
const LOCK_TEAMS = 'SELECT 1 FROM "teams" FOR UPDATE';

describe('Project teams', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  /** Owner of the organization: full control. */
  let ana: TestUser;
  /** Member of the organization and of the team, out of the project. */
  let eva: TestUser;
  let organizationId: string;
  let projectId: string;
  let teamId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganizationFor(app, ana);
    projectId = await insertProject(app, organizationId, ana.id);
    teamId = await insertTeam(app, organizationId, ana.id);
    eva = await join('eva');
    await insertTeamMembership(app, organizationId, teamId, eva.id);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  async function join(
    name: string,
    role: 'ADMIN' | 'PROJECT_MANAGER' | 'MEMBER' = 'MEMBER',
  ): Promise<TestUser> {
    const user = await registerUser(client, name);
    await insertMembership(app, organizationId, user.id, role);
    return user;
  }

  async function participate(
    name: string,
    role: 'LEAD' | 'CONTRIBUTOR' | 'VIEWER',
  ): Promise<TestUser> {
    const user = await join(name);
    await insertProjectMembership(
      app,
      organizationId,
      projectId,
      user.id,
      role,
    );
    return user;
  }

  function projectPath(suffix = '', project = projectId): string {
    return `/organizations/${organizationId}/projects/${project}${suffix}`;
  }

  function add(team = teamId, actor = ana): request.Test {
    return request(client.server)
      .put(projectPath(`/teams/${team}`))
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${actor.token}`);
  }

  function remove(team = teamId, actor = ana): request.Test {
    return client.delete(projectPath(`/teams/${team}`), actor.token);
  }

  function teamAction(action: 'archive' | 'restore'): request.Test {
    return client.post(
      `/organizations/${organizationId}/teams/${teamId}/${action}`,
      {},
      ana.token,
    );
  }

  async function list(query = '', actor = ana): Promise<Page<TeamBody>> {
    const response = await client
      .get(projectPath(`/teams${query}`), actor.token)
      .expect(200);
    return response.body as Page<TeamBody>;
  }

  function readProjectTeams(): Promise<unknown[]> {
    return dataSource.query(
      `SELECT "project_id" AS "projectId", "team_id" AS "teamId"
       FROM "project_teams" ORDER BY "assigned_at"`,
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

  function fact(action: string, actor = ana) {
    return {
      organizationId,
      projectId,
      resourceId: projectId,
      resourceType: 'project',
      actorUserId: actor.id,
      action,
      metadata: { teamId },
    };
  }

  describe('Association', () => {
    it('adds a team once and removes it, recording each change', async () => {
      const added = await add(teamId.toUpperCase()).expect(200);
      expect(added.body).toEqual({
        id: teamId,
        name: 'Backend',
        archivedAt: null,
        assignedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const repeated = await add().expect(200);
      expect(repeated.body).toEqual(added.body);
      expect(await list()).toEqual({ items: [added.body], nextCursor: null });
      await remove(teamId.toUpperCase()).expect(204);

      expect(await readProjectTeams()).toEqual([]);
      expect(await readActivity()).toEqual([
        fact('project.team_added'),
        fact('project.team_removed'),
      ]);
    });

    it('can be done by owners, admins and leads, and seen by whoever sees the project', async () => {
      const admin = await join('admin', 'ADMIN');
      const lead = await participate('lead', 'LEAD');
      const contributor = await participate('contributor', 'CONTRIBUTOR');
      const viewer = await participate('viewer', 'VIEWER');
      const outsider = await join('outsider', 'PROJECT_MANAGER');

      for (const actor of [ana, admin, lead]) {
        await add(teamId, actor).expect(200);
        expect((await list('', actor)).items).toHaveLength(1);
        await remove(teamId, actor).expect(204);
      }
      await add().expect(200);
      for (const actor of [contributor, viewer, eva]) {
        expect((await list('', actor)).items).toHaveLength(1);
        for (const call of [add, remove]) {
          expectError(
            await call(teamId, actor),
            403,
            'INSUFFICIENT_PROJECT_ROLE',
          );
        }
      }
      expectError(await add(teamId, outsider), 404, 'PROJECT_NOT_FOUND');
      expectError(
        await client.get(projectPath('/teams'), outsider.token),
        404,
        'PROJECT_NOT_FOUND',
      );
      await dataSource.query(`UPDATE "projects" SET "visibility" = 'PUBLIC'`);
      expect((await list('', outsider)).items).toHaveLength(1);
      expectError(
        await add(teamId, outsider),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
    });

    it('answers 404 to a team that does not exist or is of another organization', async () => {
      const other = await insertOrganizationFor(app, ana);
      const foreign = await insertTeam(app, other, ana.id);
      for (const id of [foreign, randomUUID(), 'probe', '%00']) {
        expectError(await add(id), 404, 'TEAM_NOT_FOUND');
        expectError(await remove(id), 404, 'TEAM_NOT_FOUND');
      }
      expectError(await remove(), 404, 'PROJECT_TEAM_NOT_FOUND');
      expect(await readProjectTeams()).toEqual([]);
      expect(await readActivity()).toEqual([]);
    });

    it('does not accept an archived team, but removes one', async () => {
      await teamAction('archive').expect(200);
      expectError(await add(), 409, 'TEAM_ARCHIVED');
      expectError(await remove(), 404, 'PROJECT_TEAM_NOT_FOUND');
      await insertProjectTeam(app, organizationId, projectId, teamId);
      expectError(await add(), 409, 'TEAM_ARCHIVED');
      expect((await list()).items).toMatchObject([
        {
          id: teamId,
          archivedAt: expect.stringMatching(ISO_DATE) as unknown,
        },
      ]);
      await remove().expect(204);
      expect(await readProjectTeams()).toEqual([]);
    });

    it('puts the errors of the project before the ones of the team', async () => {
      await dataSource.query(`UPDATE "projects" SET "archived_at" = now()`);
      expectError(await add(randomUUID()), 409, 'PROJECT_ARCHIVED');
      expectError(await remove(randomUUID()), 409, 'PROJECT_ARCHIVED');
    });

    it('only touches the project of the route', async () => {
      const other = await insertProject(app, organizationId, ana.id);
      await insertProjectTeam(app, organizationId, other, teamId);
      expectError(await remove(), 404, 'PROJECT_TEAM_NOT_FOUND');
      await add().expect(200);
      await remove().expect(204);
      expect(await readProjectTeams()).toEqual([{ projectId: other, teamId }]);
    });

    it('saves nothing if the transaction fails', async () => {
      failNextTransaction(app);
      await add().expect(500);
      expect(await readProjectTeams()).toEqual([]);
      await insertProjectTeam(app, organizationId, projectId, teamId);
      failNextTransaction(app);
      await remove().expect(500);
      expect(await readProjectTeams()).toHaveLength(1);
      expect(await readActivity()).toEqual([]);
    });
  });

  describe('Simultaneous changes', () => {
    it('add the same team once', async () => {
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [],
        () => add(),
        () => add(),
      );
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      expect(responses[0]?.body).toEqual(responses[1]?.body);
      expect(await readActivity()).toEqual([fact('project.team_added')]);
    });

    it('do not add a team that is archived while it waits', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_TEAMS,
        [`UPDATE "teams" SET "archived_at" = now()`],
        () => add(),
      );
      expectError(response, 409, 'TEAM_ARCHIVED');
      expect(await readProjectTeams()).toEqual([]);
      expect(await readActivity()).toEqual([]);
    });

    it.each(['archive first', 'add first'])(
      'archive a team and add it at once: %s',
      async (order) => {
        const calls = [() => teamAction('archive'), () => add()];
        const [first, second] = await sendWhileHolding(
          dataSource,
          LOCK_TEAMS,
          [],
          ...(order === 'archive first' ? calls : calls.reverse()),
        );
        const [archived, added] =
          order === 'archive first' ? [first, second] : [second, first];
        expect(archived?.status).toBe(200);
        // PostgreSQL decides who goes first: what matters is that they agree.
        if (added?.status === 200) {
          expect(
            await dataSource.query(
              `SELECT pt."assigned_at" < t."archived_at" AS "inOrder"
               FROM "project_teams" pt JOIN "teams" t ON t."id" = pt."team_id"`,
            ),
          ).toEqual([{ inOrder: true }]);
        } else {
          expectError(added, 409, 'TEAM_ARCHIVED');
          expect(await readProjectTeams()).toEqual([]);
        }
      },
    );

    it('keep a team from being archived until the association is saved', async () => {
      let pending: Promise<request.Response> | undefined;
      await dataSource.transaction(async (manager) => {
        await app
          .get(TeamDirectoryService, { strict: false })
          .lockActive(manager, organizationId, teamId);
        pending = teamAction('archive').then((response) => response);
        await waitForLock(dataSource);
        // Shared: another project can associate it meanwhile.
        await add().expect(200);
      });
      expect((await pending)?.status).toBe(200);
    });

    it.each(['add', 'remove'] as const)(
      'save nothing for %s if the project is archived while it waits',
      async (operation) => {
        if (operation === 'remove') {
          await insertProjectTeam(app, organizationId, projectId, teamId);
        }
        const before = await readProjectTeams();
        const [response] = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [`UPDATE "projects" SET "archived_at" = now()`],
          () => (operation === 'add' ? add() : remove()),
        );
        expectError(response, 409, 'PROJECT_ARCHIVED');
        expect(await readProjectTeams()).toEqual(before);
        expect(await readActivity()).toEqual([]);
      },
    );

    it('wait for the project before locking the team', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        // Fails at once if the request has already locked the team.
        [`${LOCK_TEAMS} NOWAIT`],
        () => add(),
      );
      expect(response?.status, response?.text).toBe(200);
    });

    it('date the association after the wait for the lock', async () => {
      const other = dataSource.createQueryRunner();
      await other.startTransaction();
      try {
        await other.query(LOCK_TEAMS);
        const pending = add().then((response) => response);
        await waitForLock(dataSource);
        const [{ releasedAt }] = (await other.query(
          'SELECT clock_timestamp()::text AS "releasedAt"',
        )) as [{ releasedAt: string }];
        await other.commitTransaction();
        expect((await pending).status).toBe(200);
        expect(
          await dataSource.query(
            `SELECT "assigned_at" > $1::timestamptz AS "isLater" FROM "project_teams"`,
            [releasedAt],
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
      const transactions = app.get(TransactionRunner, { strict: false });
      const run = transactions.run.bind(transactions);
      const connections: number[] = [];
      vi.spyOn(transactions, 'run').mockImplementation((work) =>
        run(async (manager) => {
          const created = vi.spyOn(dataSource, 'createQueryRunner');
          try {
            return await work(manager);
          } finally {
            connections.push(created.mock.calls.length);
            created.mockRestore();
          }
        }),
      );
      await add().expect(200);
      await remove().expect(204);
      expect(connections).toEqual([0, 0]);
    });
  });

  describe('Listing', () => {
    it('goes in order of association without repeating or skipping', async () => {
      const ids: string[] = [];
      for (const [index, name] of ['A', 'B', 'C', 'D'].entries()) {
        const id = await insertTeam(app, organizationId, ana.id, { name });
        ids.push(id);
        // The last ones first, and the two of the middle at the same time.
        await insertProjectTeam(
          app,
          organizationId,
          projectId,
          id,
          `2026-01-01 00:00:0${[3, 2, 2, 1][index] ?? 0}Z`,
        );
      }
      const [a, b, c, d] = ids;
      const pages = await listPages(list, 1);
      expect(pages.flat().map(({ id }) => id)).toEqual([
        d,
        ...[b, c].sort(),
        a,
      ]);
    });

    it.each(['?limit=0', '?cursor=probe', '?unexpected=1'])(
      'rejects %s',
      async (query) => {
        expectError(
          await client.get(projectPath(`/teams${query}`), ana.token),
          400,
          'VALIDATION_ERROR',
        );
      },
    );

    it('makes the same queries whatever the number of teams', async () => {
      const count = async () => {
        const query = vi.spyOn(dataSource, 'query');
        const { items } = await list();
        const calls = query.mock.calls.length;
        query.mockRestore();
        return [items.length, calls];
      };
      await insertProjectTeam(app, organizationId, projectId, teamId);
      const [, one] = await count();
      for (const name of ['A', 'B']) {
        const id = await insertTeam(app, organizationId, ana.id, { name });
        await insertProjectTeam(app, organizationId, projectId, id);
      }
      expect(await count()).toEqual([3, one]);
    });
  });

  describe('Reading through a team (RN-12)', () => {
    const open = (actor = eva, project = projectId) =>
      client.get(projectPath('', project), actor.token);

    async function listProjects(
      actor = eva,
      query = '',
    ): Promise<Page<{ id: string; access: string }>> {
      const response = await client
        .get(`/organizations/${organizationId}/projects${query}`, actor.token)
        .expect(200);
      return response.body as Page<{ id: string; access: string }>;
    }

    async function expectReads(reads: boolean): Promise<void> {
      const { items } = await listProjects();
      const response = await open();
      if (reads) {
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ access: 'READER' });
        expect(items).toEqual([response.body]);
      } else {
        expectError(response, 404, 'PROJECT_NOT_FOUND');
        expect(items).toEqual([]);
      }
    }

    it('starts and ends with each change, in the next request', async () => {
      await expectReads(false);
      await add().expect(200);
      await expectReads(true);

      await teamAction('archive').expect(200);
      await expectReads(false);
      await teamAction('restore').expect(200);
      await expectReads(true);

      const member = `/organizations/${organizationId}/teams/${teamId}/members/${eva.id}`;
      await client.delete(member, ana.token).expect(204);
      await expectReads(false);
      await insertTeamMembership(app, organizationId, teamId, eva.id);
      await expectReads(true);

      await remove().expect(204);
      await expectReads(false);
    });

    it('stays with one of two teams', async () => {
      const second = await insertTeam(app, organizationId, ana.id, {
        name: 'Ops',
      });
      await insertTeamMembership(app, organizationId, second, eva.id);
      await add().expect(200);
      await add(second).expect(200);
      // Once in the listing.
      await expectReads(true);
      await teamAction('archive').expect(200);
      await expectReads(true);
      await remove(second).expect(204);
      await expectReads(false);
    });

    it('is not given by being the lead of the team, nor by another team, project or person', async () => {
      await dataSource.query(`UPDATE "team_memberships" SET "is_lead" = true`);
      await expectReads(false);
      const withoutEva = await insertTeam(app, organizationId, ana.id, {
        name: 'Ops',
      });
      await add(withoutEva).expect(200);
      const other = await insertProject(app, organizationId, ana.id);
      await insertProjectTeam(app, organizationId, other, teamId);

      expectError(await open(), 404, 'PROJECT_NOT_FOUND');
      await open(eva, other).expect(200);
      expect((await listProjects()).items.map(({ id }) => id)).toEqual([other]);
      const outsider = await join('outsider');
      expectError(await open(outsider, other), 404, 'PROJECT_NOT_FOUND');
      expect((await listProjects(outsider)).items).toEqual([]);
    });

    it('ends when the person leaves the organization', async () => {
      await add().expect(200);
      await dataSource.query(
        `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now() WHERE "user_id" = $1`,
        [eva.id],
      );
      expectError(await open(), 404, 'ORGANIZATION_NOT_FOUND');
    });

    it('reads everything of the project, also archived, and never writes', async () => {
      await add().expect(200);
      for (const archived of [false, true]) {
        await dataSource.query(
          `UPDATE "projects" SET "archived_at" = CASE WHEN $1 THEN now() END`,
          [archived],
        );
        for (const suffix of ['', '/members', '/teams', '/activity']) {
          await client.get(projectPath(suffix), eva.token).expect(200);
        }
        const query = `?archived=${archived}`;
        expect((await listProjects(eva, query)).items).toHaveLength(1);

        const member = projectPath(`/members/${eva.id}`);
        for (const response of [
          await client.patch(projectPath(), { name: 'X' }, eva.token),
          await client.post(projectPath('/archive'), {}, eva.token),
          await client.post(projectPath('/restore'), {}, eva.token),
          await request(client.server)
            .put(member)
            .set('Origin', DEFAULT_APP_URL)
            .set('Cookie', `${SESSION_COOKIE}=${eva.token}`)
            .send({ role: 'LEAD' }),
          await client.delete(member, eva.token),
          await add(teamId, eva),
          await remove(teamId, eva),
        ]) {
          expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
        }
      }
    });

    it('does not lower or raise the level of who already has one', async () => {
      await add().expect(200);
      for (const role of ['LEAD', 'CONTRIBUTOR', 'VIEWER'] as const) {
        const user = await participate(role.toLowerCase(), role);
        await insertTeamMembership(app, organizationId, teamId, user.id);
        expect((await open(user).expect(200)).body).toMatchObject({
          access: role,
        });
        expect((await listProjects(user)).items).toMatchObject([
          { access: role },
        ]);
      }
    });

    it('leaves reading, and only that, to who loses their role while writing', async () => {
      const lead = await participate('lead', 'LEAD');
      await insertTeamMembership(app, organizationId, teamId, lead.id);
      await insertProjectTeam(app, organizationId, projectId, teamId);
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        ['DELETE FROM "project_memberships"'],
        () => client.patch(projectPath(), { name: 'X' }, lead.token),
      );
      // Without the team it would be a 404.
      expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
    });

    it.each(['team_memberships', 'project_teams'] as const)(
      'is read in the connection of the transaction: %s',
      async (unsaved) => {
        if (unsaved === 'team_memberships') {
          await insertProjectTeam(app, organizationId, projectId, teamId);
          await dataSource.query('DELETE FROM "team_memberships"');
        }
        const error = await captureError(
          app.get(TransactionRunner, { strict: false }).run(async (manager) => {
            // Only its own connection sees a change that is not saved yet.
            await (unsaved === 'team_memberships'
              ? manager.query(
                  `INSERT INTO "team_memberships" ("organization_id", "team_id", "user_id", "is_lead")
                     VALUES ($1, $2, $3, false)`,
                  [organizationId, teamId, eva.id],
                )
              : manager.query(
                  `INSERT INTO "project_teams" ("organization_id", "project_id", "team_id")
                     VALUES ($1, $2, $3)`,
                  [organizationId, projectId, teamId],
                ));
            await app
              .get(ProjectAccessService, { strict: false })
              .lock(manager, {
                organizationId,
                projectId,
                userId: eva.id,
                action: 'project.update',
              });
          }),
        );
        // In another connection it would be PROJECT_NOT_FOUND.
        expect(error).toMatchObject({
          response: { code: 'INSUFFICIENT_PROJECT_ROLE' },
        });
      },
    );

    it('lists exactly what can be opened one by one', async () => {
      const ids: string[] = [projectId];
      const archivedTeam = await insertTeam(app, organizationId, ana.id, {
        name: 'Archived',
        archived: true,
      });
      const foreignTeam = await insertTeam(app, organizationId, ana.id, {
        name: 'Without Eva',
      });
      await insertTeamMembership(app, organizationId, archivedTeam, eva.id);
      for (const archived of [false, true]) {
        for (const visibility of ['PUBLIC', 'PRIVATE'] as const) {
          for (const teams of [
            [],
            [teamId],
            [archivedTeam],
            [foreignTeam],
            [teamId, archivedTeam, foreignTeam],
          ]) {
            for (const role of [null, 'VIEWER'] as const) {
              const id = await insertProject(app, organizationId, ana.id, {
                archived,
                visibility,
              });
              ids.push(id);
              for (const team of teams) {
                await insertProjectTeam(app, organizationId, id, team);
              }
              if (role !== null) {
                await insertProjectMembership(
                  app,
                  organizationId,
                  id,
                  eva.id,
                  role,
                );
              }
            }
          }
        }
      }

      const opened: unknown[] = [];
      for (const id of ids) {
        const response = await open(eva, id);
        if (response.status === 200) {
          opened.push(response.body);
        } else {
          expectError(response, 404, 'PROJECT_NOT_FOUND');
        }
      }
      // For each state: 10 public, 5 as a viewer and 2 through the team.
      expect(opened).toHaveLength(34);
      const pages = [
        ...(await listPages((query) => listProjects(eva, query), 5)),
        ...(await listPages(
          (query) => listProjects(eva, `${query}&archived=true`),
          5,
        )),
      ];
      expect(pages.flat()).toEqual(opened);
      // The hidden ones do not shorten the pages.
      expect(pages.map(({ length }) => length)).toEqual([
        5, 5, 5, 2, 5, 5, 5, 2,
      ]);
    });

    it('asks for the teams only when they can change the result', async () => {
      await add().expect(200);
      const viewer = await participate('viewer', 'VIEWER');
      const admin = await join('admin', 'ADMIN');
      const publicId = await insertProject(app, organizationId, ana.id, {
        visibility: 'PUBLIC',
      });
      const asked = vi.spyOn(
        app.get(TeamDirectoryService, { strict: false }),
        'findActiveTeamIds',
      );
      for (const actor of [ana, admin]) {
        await open(actor).expect(200);
        await listProjects(actor);
      }
      await open(viewer).expect(200);
      await open(eva, publicId).expect(200);
      await open(eva, randomUUID()).expect(404);
      await client.patch(projectPath(), { name: 'X' }, admin.token).expect(200);
      expect(asked).not.toHaveBeenCalled();

      await open(eva).expect(200);
      expect(asked).toHaveBeenCalledTimes(1);
      await listProjects(eva);
      expect(asked).toHaveBeenCalledTimes(2);
    });
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base = '/organizations/{organizationId}/projects/{projectId}/teams';
    const ids = ['organizationId', 'projectId'];
    expect(describePath(document, base)).toEqual([
      ['get', ['cursor', 'limit', ...ids], ['200', '400', '401', '404']],
    ]);
    expect(describePath(document, `${base}/{teamId}`)).toEqual([
      ['put', [...ids, 'teamId'], ['200', '401', '403', '404', '409']],
      ['delete', [...ids, 'teamId'], ['204', '401', '403', '404', '409']],
    ]);
  });
});
