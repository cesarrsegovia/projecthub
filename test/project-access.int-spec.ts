import { randomUUID } from 'node:crypto';
import {
  All,
  Controller,
  Get,
  Module,
  Post,
  UseGuards,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isSafeHttpMethod,
  ORGANIZATION_ROLES,
} from '../src/common/access/index.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import {
  AuthorizeProject,
  CurrentProject,
  ProjectAccessService,
  ProjectGuard,
  ProjectsModule,
  type AccessibleProject,
  type ProjectAccessLevel,
  type ProjectWriteAction,
} from '../src/modules/projects/index.js';
import { captureError } from './support/capture-error.js';
import { createTestApp } from './support/create-test-app.js';
import { expectError } from './support/expect-error.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import { listRoutesByAccess } from './support/list-routes.js';
import {
  insertMembership,
  insertOrganization,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import {
  PROJECT_ROUTES,
  WRITES_ALLOWED_WHEN_PROJECT_ARCHIVED,
} from './support/project-route-access.js';
import {
  insertProject,
  insertProjectFor,
  insertProjectMembership,
  type TestProjectIds,
} from './support/projects.js';
import { useTestEnv } from './support/test-env.js';
import { sendWhileHolding, waitForLock } from './support/wait-for-lock.js';

const LEVELS: readonly ProjectAccessLevel[] = [
  'FULL',
  'LEAD',
  'CONTRIBUTOR',
  'VIEWER',
  'READER',
];
const HAS_PROJECT_ID = /:projectId(?!\w)/;

@Module({})
class EmptyModule {}

const PROBE_PATH = 'organizations/:organizationId/probe/:projectId';

// In a module that imports only `ProjectsModule`, as `tasks` will do.
@Controller(PROBE_PATH)
class ProbeController {
  @Get()
  @AuthorizeProject('project.view')
  read(@CurrentProject() project: AccessibleProject): AccessibleProject {
    return project;
  }

  helper(): string {
    return 'not a route';
  }
}

@Module({ imports: [ProjectsModule], controllers: [ProbeController] })
class ProbeModule {}

@Controller('organizations/:organizationId/probe')
class WithoutGuardController {
  @Get()
  read(@CurrentProject() project: AccessibleProject): AccessibleProject {
    return project;
  }

  @Get('guard-alone')
  @UseGuards(ProjectGuard)
  guardAlone(): string {
    return 'open';
  }
}

@Module({ imports: [ProjectsModule], controllers: [WithoutGuardController] })
class WithoutGuardModule {}

@Controller(PROBE_PATH)
class UndeclaredController {
  @Get()
  read(): string {
    return 'open';
  }
}

@Controller('organizations/:organizationId/probe')
class UndeclaredOnOnePathController {
  @Get(['all', ':projectId'])
  read(): string {
    return 'open';
  }
}

@Controller('organizations/:organizationId/probe')
class WithoutProjectIdController {
  @Get(':projectIdentifier')
  @AuthorizeProject('project.view')
  read(): string {
    return 'open';
  }
}

@Controller('probe')
class WithoutOrganizationIdController {
  @Get(':projectId')
  @AuthorizeProject('project.view')
  read(): string {
    return 'open';
  }
}

@Controller(PROBE_PATH)
class WriteThatOnlyViewsController {
  @Post()
  @AuthorizeProject('project.view')
  write(): string {
    return 'open';
  }
}

@Controller(PROBE_PATH)
class AllThatOnlyViewsController {
  @All()
  @AuthorizeProject('project.view')
  write(): string {
    return 'open';
  }
}

function moduleWith(controller: Type): Type {
  @Module({ imports: [ProjectsModule], controllers: [controller] })
  class ProblemModule {}
  return ProblemModule;
}

const PROJECTS_PATH = 'organizations/:organizationId/projects';

@Controller(PROJECTS_PATH)
class EvasiveController {
  @Get([':id', ':id/tasks', ':projectIdentifier', '*rest', '{:id}'])
  read(): string {
    return 'open';
  }

  @Get('fixed/:id')
  fixed(): string {
    return 'not a project';
  }
}

@Module({ controllers: [EvasiveController] })
class EvasiveModule {}

@Controller()
class PrefixedController {
  @Get(['prefixed', 'prefixed/:id'])
  read(): string {
    return 'open';
  }
}

@Module({ controllers: [PrefixedController] })
class PrefixedModule {}

/** Its prefix, which the check at the start does not see, has the id. */
@Module({
  imports: [
    PrefixedModule,
    RouterModule.register([
      { path: `${PROJECTS_PATH}/:projectId`, module: PrefixedModule },
    ]),
  ],
})
class PrefixedWithProjectIdModule {}

@Module({ controllers: [PrefixedController] })
class PrefixedWithOtherIdInnerModule {}

@Module({
  imports: [
    PrefixedWithOtherIdInnerModule,
    RouterModule.register([
      { path: `${PROJECTS_PATH}/:id`, module: PrefixedWithOtherIdInnerModule },
    ]),
  ],
})
class PrefixedWithOtherIdModule {}

/**
 * Whether what follows `/projects/` is a parameter or a wildcard other than
 * `:projectId`: it would receive the id of a project without its guard.
 */
function evadesProjectGuard(route: string): boolean {
  // Express does not distinguish case, and `{/:id}` is an optional segment.
  const segments = route.matchAll(/\/projects(?=\{?\/)\{?\/([^/]*)/gi);
  return Array.from(segments).some(
    ([, next = '']) => /[:*{]/.test(next) && next !== ':projectId',
  );
}

const WRITES = Object.entries(PROJECT_ROUTES)
  .filter(([route]) => !isSafeHttpMethod(route.split(' ')[0] ?? ''))
  .map(([route, { levels }]) => [route, levels] as const);

function readCode(response: request.Response | undefined): string | undefined {
  return (response?.body as { code?: string } | undefined)?.code;
}

describe('Project access', () => {
  useTestEnv();

  let app: INestApplication | undefined;
  let client: IdentityClient;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function start(
    testModule: Type = EmptyModule,
  ): Promise<INestApplication> {
    app = await createTestApp(testModule);
    client = new IdentityClient(app);
    return app;
  }

  /** The ones that Express has registered, whatever their module. */
  async function listRoutes(from: INestApplication): Promise<string[]> {
    const routes = await listRoutesByAccess(from);
    return Object.values(routes as unknown as Record<string, string[]>).flat();
  }

  async function listProjectRoutes(from: INestApplication): Promise<string[]> {
    const routes = await listRoutes(from);
    return routes.filter((route) => HAS_PROJECT_ID.test(route));
  }

  /** Its ids after `:projectId` do not exist. */
  function callRoute(
    route: string,
    { organizationId, projectId }: TestProjectIds,
    { token }: TestUser,
    body: object | undefined = PROJECT_ROUTES[route]?.body,
  ): request.Test {
    const [method = '', path = ''] = route.split(' ');
    const url = path
      .replace(/:organizationId(?!\w)/, organizationId)
      .replace(HAS_PROJECT_ID, projectId)
      .replace(/:\w+/g, () => randomUUID());
    const call = request(client.server)
      [method.toLowerCase() as 'post'](url)
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${token}`);
    return body === undefined || method === 'GET' ? call : call.send(body);
  }

  /** In the state in which the route is useful. */
  function isUsefulArchived(route: string): boolean {
    return WRITES_ALLOWED_WHEN_PROJECT_ARCHIVED.includes(route);
  }

  function withoutRequestId(response: request.Response): unknown {
    const { requestId, ...body } = response.body as Record<string, unknown>;
    expect(requestId).toEqual(expect.any(String));
    return body;
  }

  it('has every route in the table', async () => {
    const routes = await listProjectRoutes(await start());
    // If this fails, add the route to `PROJECT_ROUTES`.
    expect(routes.sort()).toEqual(Object.keys(PROJECT_ROUTES).sort());
    expect(WRITES.map(([route]) => route)).toEqual(
      expect.arrayContaining([...WRITES_ALLOWED_WHEN_PROJECT_ARCHIVED]),
    );
  });

  it('detects a route that is not in the table', async () => {
    const routes = await listProjectRoutes(await start(ProbeModule));
    expect(routes).toContain(`GET /${PROBE_PATH}`);
    expect(Object.keys(PROJECT_ROUTES)).not.toContain(`GET /${PROBE_PATH}`);
  });

  it('has no route under /projects/ with another parameter or a wildcard', async () => {
    const routes = await listRoutes(await start());
    expect(routes).toContain(`GET /${PROJECTS_PATH}/:projectId`);
    // If this fails, name the parameter `:projectId`.
    expect(routes.filter(evadesProjectGuard)).toEqual([]);
  });

  it('detects the routes under /projects/ that evade the guard', async () => {
    const routes = await listRoutes(await start(EvasiveModule));
    const base = `GET /${PROJECTS_PATH}`;
    expect(routes).toContain(`${base}/fixed/:id`);
    expect(routes.filter(evadesProjectGuard).sort()).toEqual(
      [
        `${base}/*rest`,
        `${base}/:id`,
        `${base}/:id/tasks`,
        `${base}/:projectIdentifier`,
        `${base}/{:id}`,
      ].sort(),
    );
  });

  it('detects the routes that get their id from RouterModule', async () => {
    const prefixed = await listProjectRoutes(
      await start(PrefixedWithProjectIdModule),
    );
    await app?.close();
    for (const route of ['prefixed', 'prefixed/:id']) {
      const name = `GET /${PROJECTS_PATH}/:projectId/${route}`;
      expect(prefixed).toContain(name);
      expect(Object.keys(PROJECT_ROUTES)).not.toContain(name);
    }

    const routes = await listRoutes(await start(PrefixedWithOtherIdModule));
    expect(routes.filter(evadesProjectGuard).sort()).toEqual([
      `GET /${PROJECTS_PATH}/:id/prefixed`,
      `GET /${PROJECTS_PATH}/:id/prefixed/:id`,
    ]);
  });

  it('answers the same 404 on every route to whoever cannot see the project', async () => {
    const startedApp = await start();
    const routes = await listProjectRoutes(startedApp);
    expect(routes).not.toEqual([]);

    const eva = await registerUser(client, 'eva');
    const ana = await registerUser(client, 'ana');
    // Ana controls the other organization, and is only a member of this one.
    const own = await insertProjectFor(startedApp, ana, 'FULL');
    const organizationId = await insertOrganizationFor(startedApp, eva);
    await insertMembership(
      startedApp,
      organizationId,
      ana.id,
      'PROJECT_MANAGER',
    );
    const hidden = await insertProject(startedApp, organizationId, eva.id);
    const archived = await insertProject(startedApp, organizationId, eva.id, {
      archived: true,
    });

    for (const route of routes) {
      for (const [which, projectId] of [
        ['missing', randomUUID()],
        ['private', hidden],
        ['private and archived', archived],
        ['of another organization', own.projectId],
        ['malformed', 'probe'],
        ['null character', '%00'],
        ['almost a UUID', `${hidden}0`],
      ] as const) {
        for (const body of [{ unexpected: true }, undefined]) {
          const response = await callRoute(
            route,
            { organizationId, projectId },
            ana,
            body,
          ).query(body === undefined ? {} : { unexpected: 'x' });
          expect(response.status, `${route}: ${which}`).toBe(404);
          expect(withoutRequestId(response), `${route}: ${which}`).toEqual({
            statusCode: 404,
            code: 'PROJECT_NOT_FOUND',
            message: 'Project not found',
          });
        }
      }
    }
  });

  describe.each(
    Object.entries(PROJECT_ROUTES).map(
      ([route, { levels }]) => [route, levels] as const,
    ),
  )('%s', (route, levels) => {
    it('lets in only the expected levels', async () => {
      // Nest creates the guard once per module. The use cases that write check
      // the access again, which would hide a route with the wrong action.
      const guard = vi.spyOn(ProjectGuard.prototype, 'canActivate');
      const startedApp = await start();
      for (const level of LEVELS) {
        const user = await registerUser(client, level.toLowerCase());
        const ids = await insertProjectFor(startedApp, user, level, {
          archived: isUsefulArchived(route),
        });

        guard.mockClear();
        const response = await callRoute(route, ids, user);
        const verdict = guard.mock.settledResults[0]?.type;
        const label = `${level}: ${response.text}`;
        if (levels.includes(level)) {
          expect(verdict, label).toBe('fulfilled');
          // The use case accepts it too. A 400 means that the route needs a
          // valid `body` in `PROJECT_ROUTES`.
          expect([400, 401, 403, 429], label).not.toContain(response.status);
          expect(response.status, label).toBeLessThan(500);
          expect(readCode(response) ?? '', label).not.toMatch(
            /^(ORGANIZATION|PROJECT)_(NOT_FOUND|ARCHIVED|NOT_ARCHIVED)$/,
          );
        } else {
          expect(verdict, label).toBe('rejected');
          expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
        }
      }
    });
  });

  describe.each(WRITES)('%s, which writes,', (route, levels) => {
    it.skipIf(isUsefulArchived(route))(
      'is rejected if the project is archived',
      async () => {
        const guard = vi.spyOn(ProjectGuard.prototype, 'canActivate');
        const startedApp = await start();
        for (const level of levels) {
          const user = await registerUser(client, level.toLowerCase());
          const ids = await insertProjectFor(startedApp, user, level, {
            archived: true,
          });
          guard.mockClear();
          expectError(
            await callRoute(route, ids, user),
            409,
            'PROJECT_ARCHIVED',
          );
          // Not only by the use case.
          expect(guard.mock.settledResults[0]?.type).toBe('rejected');
        }
      },
    );

    it('leaves the project free while it waits for the organization', async () => {
      const startedApp = await start();
      const user = await registerUser(client, 'ana');
      const [level = 'FULL'] = levels;
      const ids = await insertProjectFor(startedApp, user, level, {
        archived: isUsefulArchived(route),
      });

      const [response] = await sendWhileHolding(
        startedApp.get(DataSource),
        `SELECT 1 FROM "organizations" WHERE "id" = '${ids.organizationId}' FOR UPDATE`,
        // Fails at once if the request has already locked the project.
        [
          `SELECT 1 FROM "projects" WHERE "id" = '${ids.projectId}' FOR UPDATE NOWAIT`,
        ],
        () => callRoute(route, ids, user),
      );

      expect([400, 401, 403, 429], response?.text).not.toContain(
        response?.status,
      );
      expect(response?.status, response?.text).toBeLessThan(500);
    });

    it('waits for the locks and then checks the access again, saving nothing', async () => {
      const startedApp = await start();
      const dataSource = startedApp.get(DataSource);
      const user = await registerUser(client, 'ana');
      const archives = isUsefulArchived(route);

      const DEMOTED = `UPDATE "organization_memberships" SET "role" = 'MEMBER' WHERE "organization_id" = `;
      const REVOKED = `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now() WHERE "organization_id" = `;
      const ORGANIZATION_ARCHIVED = `UPDATE "organizations" SET "archived_at" = now() WHERE "id" = `;
      const REMOVED = `DELETE FROM "project_memberships" WHERE "project_id" = `;
      const ARCHIVED = `UPDATE "projects" SET "archived_at" = now() WHERE "id" = `;

      interface Case {
        level: ProjectAccessLevel;
        locks: 'organizations' | 'projects';
        change: string;
        visibility?: 'PUBLIC';
        status: number;
        code: string;
      }
      const cases: Case[] = [];
      if (levels.includes('FULL')) {
        const base = { level: 'FULL', locks: 'organizations' } as const;
        cases.push(
          { ...base, change: DEMOTED, status: 404, code: 'PROJECT_NOT_FOUND' },
          {
            ...base,
            change: REVOKED,
            status: 404,
            code: 'ORGANIZATION_NOT_FOUND',
          },
          {
            ...base,
            change: ORGANIZATION_ARCHIVED,
            status: 409,
            code: 'ORGANIZATION_ARCHIVED',
          },
        );
        if (!levels.includes('READER')) {
          cases.push({
            ...base,
            change: DEMOTED,
            visibility: 'PUBLIC',
            status: 403,
            code: 'INSUFFICIENT_PROJECT_ROLE',
          });
        }
      }
      for (const level of levels) {
        if (!archives) {
          cases.push({
            level,
            locks: 'projects',
            change: ARCHIVED,
            status: 409,
            code: 'PROJECT_ARCHIVED',
          });
        }
        if (level === 'FULL' || level === 'READER') {
          continue;
        }
        cases.push({
          level,
          locks: 'projects',
          change: REMOVED,
          status: 404,
          code: 'PROJECT_NOT_FOUND',
        });
        for (const lower of ['CONTRIBUTOR', 'VIEWER'] as const) {
          if (!levels.includes(lower)) {
            cases.push({
              level,
              locks: 'projects',
              change: `UPDATE "project_memberships" SET "role" = '${lower}' WHERE "project_id" = `,
              status: 403,
              code: 'INSUFFICIENT_PROJECT_ROLE',
            });
          }
        }
      }
      expect(cases).not.toEqual([]);

      for (const { level, locks, change, visibility, status, code } of cases) {
        const ids = await insertProjectFor(startedApp, user, level, {
          archived: archives,
          ...(visibility === undefined ? {} : { visibility }),
        });
        const read = () =>
          dataSource.query<Array<{ project: object; archived: boolean }>>(
            `SELECT to_jsonb(p) - 'archived_at' - 'updated_at' AS "project",
               "archived_at" IS NOT NULL AS "archived"
             FROM "projects" p WHERE "id" = $1`,
            [ids.projectId],
          );
        const [before] = await read();
        const lockedId =
          locks === 'organizations' ? ids.organizationId : ids.projectId;
        const changedId = change.includes('"organization')
          ? ids.organizationId
          : ids.projectId;

        const [response] = await sendWhileHolding(
          dataSource,
          `SELECT 1 FROM "${locks}" WHERE "id" = '${lockedId}' FOR UPDATE`,
          [`${change}'${changedId}'`],
          () => callRoute(route, ids, user),
        );

        const label = `${level}, ${change}: ${response?.text ?? ''}`;
        expect(response?.status, label).toBe(status);
        expect(readCode(response), label).toBe(code);
        expect(await read(), label).toEqual([
          {
            project: before?.project,
            archived: archives || change === ARCHIVED,
          },
        ]);
        expect(
          await dataSource.query('SELECT 1 FROM "activity_logs"'),
          label,
        ).toEqual([]);
      }
    });
  });

  it('evaluates organization, project, role and archived, in that order, before the body', async () => {
    const startedApp = await start();
    const outsider = await registerUser(client, 'outsider');
    const member = await registerUser(client, 'member');
    const viewer = await registerUser(client, 'viewer');
    const lead = await registerUser(client, 'lead');
    const { organizationId, projectId } = await insertProjectFor(
      startedApp,
      lead,
      'LEAD',
      { archived: true },
    );
    await insertMembership(startedApp, organizationId, member.id, 'MEMBER');
    await insertMembership(startedApp, organizationId, viewer.id, 'MEMBER');
    await insertProjectMembership(
      startedApp,
      organizationId,
      projectId,
      viewer.id,
      'VIEWER',
    );
    const path = `/organizations/${organizationId}/projects/${projectId}`;
    const patch = (user: TestUser) =>
      client.patch(path, { name: 7 }, user.token);

    expectError(await patch(outsider), 404, 'ORGANIZATION_NOT_FOUND');
    expectError(await patch(member), 404, 'PROJECT_NOT_FOUND');
    expectError(await patch(viewer), 403, 'INSUFFICIENT_PROJECT_ROLE');
    expectError(await patch(lead), 409, 'PROJECT_ARCHIVED');
    await client.get(path, viewer.token).expect(200);
    await client.get(path, member.token).expect(404);

    // In an archived organization, the project is not even looked at.
    await startedApp
      .get(DataSource)
      .query(`UPDATE "organizations" SET "archived_at" = now()`);
    for (const user of [member, viewer, lead]) {
      expectError(await patch(user), 409, 'ORGANIZATION_ARCHIVED');
    }
    await client.get(path, viewer.token).expect(200);
  });

  describe('ProjectAccessService', () => {
    it('checks the project and the access with one query', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const { organizationId, projectId } = await insertProjectFor(
        startedApp,
        ana,
        'VIEWER',
      );
      const query = vi.spyOn(startedApp.get(DataSource), 'query');

      const project = await startedApp.get(ProjectAccessService).check({
        organization: { organizationId, role: 'MEMBER' },
        projectId: projectId.toUpperCase(),
        userId: ana.id,
        action: 'project.view',
      });

      expect(project).toMatchObject({ id: projectId, access: 'VIEWER' });
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('does not take the role of another person or project', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const eva = await registerUser(client, 'eva');
      const { organizationId, projectId } = await insertProjectFor(
        startedApp,
        ana,
        'LEAD',
      );
      await insertMembership(startedApp, organizationId, eva.id, 'MEMBER');
      const other = await insertProject(startedApp, organizationId, ana.id);
      await insertProjectMembership(
        startedApp,
        organizationId,
        other,
        eva.id,
        'VIEWER',
      );
      const check = (userId: string, id: string) =>
        startedApp.get(ProjectAccessService).check({
          organization: { organizationId, role: 'MEMBER' },
          projectId: id,
          userId,
          action: 'project.view',
        });

      expect(await check(ana.id, projectId)).toMatchObject({ access: 'LEAD' });
      expect(await check(eva.id, other)).toMatchObject({ access: 'VIEWER' });
      for (const [userId, id] of [
        [ana.id, other],
        [eva.id, projectId],
      ] as const) {
        expect(await captureError(check(userId, id))).toMatchObject({
          response: { code: 'PROJECT_NOT_FOUND' },
        });
      }
    });

    it('is read again inside the transaction of the caller', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const ids = await insertProjectFor(startedApp, ana, 'LEAD');

      // Only its own connection sees a change that is not saved yet.
      const error = await captureError(
        startedApp
          .get(TransactionRunner, { strict: false })
          .run(async (manager) => {
            await manager.query(
              `UPDATE "project_memberships" SET "role" = 'VIEWER'`,
            );
            await startedApp.get(ProjectAccessService).lock(manager, {
              ...ids,
              userId: ana.id,
              action: 'task.write',
            });
          }),
      );

      expect(error).toMatchObject({
        response: { code: 'INSUFFICIENT_PROJECT_ROLE' },
      });
    });

    it.each(['missing', 'probe', '\0'])(
      'answers 404 when locking the project %j',
      async (projectId) => {
        const startedApp = await start();
        const ana = await registerUser(client, 'ana');
        const { organizationId } = await insertProjectFor(
          startedApp,
          ana,
          'FULL',
        );
        const error = await captureError(
          startedApp.get(TransactionRunner, { strict: false }).run((manager) =>
            startedApp.get(ProjectAccessService).lock(manager, {
              organizationId,
              projectId: projectId === 'missing' ? randomUUID() : projectId,
              userId: ana.id,
              action: 'project.update',
            }),
          ),
        );
        expect(error).toMatchObject({
          response: { code: 'PROJECT_NOT_FOUND' },
        });
      },
    );

    it.each([
      ['task.write', 'comment.create', false],
      ['task.write', 'project.update', true],
      ['project.update', 'task.write', true],
      ['participant.manage', 'project.update', true],
    ] as const)(
      'while a transaction does %s, another that does %s waits: %s',
      async (taken, asked, waits) => {
        const startedApp = await start();
        const ana = await registerUser(client, 'ana');
        const ids = await insertProjectFor(startedApp, ana, 'LEAD');
        const transactions = startedApp.get(TransactionRunner, {
          strict: false,
        });
        const lock = (action: ProjectWriteAction, work: () => Promise<void>) =>
          transactions.run(async (manager) => {
            await startedApp
              .get(ProjectAccessService)
              .lock(manager, { ...ids, userId: ana.id, action });
            await work();
          });

        let second: Promise<void> | undefined;
        let locked = false;
        await lock(taken, async () => {
          second = lock(asked, () => {
            locked = true;
            return Promise.resolve();
          });
          if (waits) {
            await waitForLock(startedApp.get(DataSource));
            expect(locked).toBe(false);
          } else {
            await second;
          }
        });
        await second;
        expect(locked).toBe(true);
      },
    );

    it('lets two projects of an organization be changed at once', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const { organizationId, projectId } = await insertProjectFor(
        startedApp,
        ana,
        'FULL',
      );
      const other = await insertProject(startedApp, organizationId, ana.id);
      const transactions = startedApp.get(TransactionRunner, { strict: false });

      await transactions.run(async (manager) => {
        await startedApp.get(ProjectAccessService).lock(manager, {
          organizationId,
          projectId,
          userId: ana.id,
          action: 'project.update',
        });
        await client
          .patch(
            `/organizations/${organizationId}/projects/${other}`,
            { name: 'Artemis' },
            ana.token,
          )
          .expect(200);
      });
    });
  });

  it('gives the project to the routes of a module that imports only ProjectsModule', async () => {
    const startedApp = await start(ProbeModule);
    const ana = await registerUser(client, 'ana');
    for (const role of ORGANIZATION_ROLES) {
      const organizationId = await insertOrganization(startedApp);
      await insertMembership(startedApp, organizationId, ana.id, role);
      const projectId = await insertProject(
        startedApp,
        organizationId,
        ana.id,
        { visibility: 'PUBLIC' },
      );
      const response = await client
        .get(`/organizations/${organizationId}/probe/${projectId}`, ana.token)
        .expect(200);
      expect(response.body).toMatchObject({
        id: projectId,
        access: role === 'OWNER' || role === 'ADMIN' ? 'FULL' : 'READER',
      });
    }
  });

  it('reads the session, the organization and the project with one query each', async () => {
    const startedApp = await start();
    const ana = await registerUser(client, 'ana');
    const { organizationId, projectId } = await insertProjectFor(
      startedApp,
      ana,
      'VIEWER',
    );
    const query = vi.spyOn(startedApp.get(DataSource), 'query');
    await client
      .get(`/organizations/${organizationId}/projects/${projectId}`, ana.token)
      .expect(200);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('fails if a route without the decorator uses the guard or asks for the project', async () => {
    const startedApp = await start(WithoutGuardModule);
    const ana = await registerUser(client, 'ana');
    const id = await insertOrganizationFor(startedApp, ana);
    await client.get(`/organizations/${id}/probe`, ana.token).expect(500);
    await client
      .get(`/organizations/${id}/probe/guard-alone`, ana.token)
      .expect(500);
  });

  it.each([
    [UndeclaredController, 'read has :projectId, but no @AuthorizeProject()'],
    [
      UndeclaredOnOnePathController,
      'read has :projectId, but no @AuthorizeProject()',
    ],
    [
      WithoutProjectIdController,
      'read has @AuthorizeProject(), but its route has no :organizationId or no :projectId',
    ],
    [
      WithoutOrganizationIdController,
      'read has @AuthorizeProject(), but its route has no :organizationId or no :projectId',
    ],
    [
      WriteThatOnlyViewsController,
      'write writes, but only asks for project.view',
    ],
    [
      AllThatOnlyViewsController,
      'write writes, but only asks for project.view',
    ],
  ])('does not start with %o', async (controller, problem) => {
    await expect(start(moduleWith(controller))).rejects.toThrow(
      `${controller.name}.${problem}`,
    );
  });
});
