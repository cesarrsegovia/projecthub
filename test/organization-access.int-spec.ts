import { randomUUID } from 'node:crypto';
import {
  Controller,
  Get,
  Module,
  Post,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AllowArchivedOrganization,
  CurrentOrganization,
  isSafeHttpMethod,
  ORGANIZATION_ROLES,
  OrganizationRoles,
  type OrganizationContext,
  type OrganizationRole,
} from '../src/common/access/index.js';
import { DEFAULT_APP_URL } from '../src/common/config/env.validation.js';
import { TransactionRunner } from '../src/common/database/index.js';
import {
  OrganizationAccessService,
  OrganizationGuard,
} from '../src/modules/organizations/index.js';
import { OrganizationsRepository } from '../src/modules/organizations/persistence/organizations.repository.js';
import { captureError } from './support/capture-error.js';
import { createTestApp } from './support/create-test-app.js';
import { IdentityClient, SESSION_COOKIE } from './support/identity-client.js';
import { listRoutesByAccess } from './support/list-routes.js';
import {
  ORGANIZATION_ROUTES,
  WRITES_ALLOWED_WHEN_ARCHIVED,
  type RouteIds,
} from './support/organization-route-roles.js';
import {
  insertMembership,
  insertOrganization,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { createSignal } from './support/signal.js';
import { useTestEnv } from './support/test-env.js';
import { sendWhileHolding, waitForLock } from './support/wait-for-lock.js';

@Module({})
class EmptyModule {}

@Controller('test-organizations')
class ContextController {
  @Get(':organizationId/context')
  context(
    @CurrentOrganization() organization: OrganizationContext,
  ): OrganizationContext {
    return organization;
  }

  @Get('without-id')
  withoutId(
    @CurrentOrganization() organization: OrganizationContext,
  ): OrganizationContext {
    return organization;
  }
}

@Module({ controllers: [ContextController] })
class ContextModule {}

@Controller('test-roles')
class RoleWithoutIdController {
  @OrganizationRoles('OWNER')
  @Get(':organizationIdentifier')
  ignored(): string {
    return 'ignored';
  }
}

@Module({ controllers: [RoleWithoutIdController] })
class RoleWithoutIdModule {}

@OrganizationRoles('OWNER')
@Controller('test-roles')
class RoleOnControllerController {
  @Get(':organizationId')
  protected(): string {
    return 'protected';
  }

  @Get()
  ignored(): string {
    return 'ignored';
  }
}

@Module({ controllers: [RoleOnControllerController] })
class RoleOnControllerModule {}

@Controller('test-roles')
class RoleOnOnePathController {
  @OrganizationRoles('OWNER')
  @Get([':organizationId', 'all'])
  ignored(): string {
    return 'ignored';
  }
}

@Module({ controllers: [RoleOnOnePathController] })
class RoleOnOnePathModule {}

@Controller('test-roles')
class ArchivedWithoutIdController {
  @AllowArchivedOrganization()
  @Post()
  ignored(): string {
    return 'ignored';
  }
}

@Module({ controllers: [ArchivedWithoutIdController] })
class ArchivedWithoutIdModule {}

@OrganizationRoles('OWNER')
@Controller('test-roles')
class HelperMethodController {
  @Get(':organizationId')
  protected(): string {
    return this.helper();
  }

  helper(): string {
    return 'protected';
  }
}

@Module({ controllers: [HelperMethodController] })
class HelperMethodModule {}

const WRITES = Object.entries(ORGANIZATION_ROUTES)
  .filter(([route]) => !isSafeHttpMethod(route.split(' ')[0] ?? ''))
  .map(([route, { roles }]) => [route, roles] as const);

function readCode(response: request.Response | undefined): string | undefined {
  return (response?.body as { code?: string } | undefined)?.code;
}

describe('Organization access', () => {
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

  /**
   * `route` as `listRoutesByAccess()` names it. The ids that are not in `ids`
   * do not exist.
   */
  function callRoute(
    route: string,
    organizationId: string,
    { token }: TestUser,
    body: object | undefined = ORGANIZATION_ROUTES[route]?.body,
    ids: RouteIds = {},
  ): request.Test {
    const [method = '', path = ''] = route.split(' ');
    const url = path
      .replace(/:organizationId(?!\w)/, organizationId)
      .replace(/:(\w+)/g, (_match, name: string) => ids[name] ?? randomUUID());
    // An `@All()` route is named `_ALL`.
    const verb = method === '_ALL' ? 'post' : method.toLowerCase();
    const call = request(client.server)
      [verb as 'post'](url)
      .set('Origin', DEFAULT_APP_URL)
      .set('Cookie', `${SESSION_COOKIE}=${token}`);
    return body === undefined || method === 'GET' ? call : call.send(body);
  }

  /** In the state in which the route is useful, with `user` as `role`. */
  async function insertFor(
    route: string,
    user: TestUser,
    role: OrganizationRole,
  ): Promise<string> {
    if (app === undefined) {
      throw new Error('The application has not started');
    }
    const archived = WRITES_ALLOWED_WHEN_ARCHIVED.includes(route);
    return insertOrganizationFor(app, user, role, { archived });
  }

  function withoutRequestId(response: request.Response): unknown {
    const { requestId, ...body } = response.body as Record<string, unknown>;
    expect(requestId).toEqual(expect.any(String));
    return body;
  }

  it('answers the same 404 on every route to whoever is not an active member', async () => {
    const startedApp = await start();
    const { organization: routes } = await listRoutesByAccess(startedApp);
    expect(routes).not.toEqual([]);

    const outsider = await registerUser(client, 'outsider');
    const revoked = await registerUser(client, 'revoked');
    await insertMembership(
      startedApp,
      await insertOrganization(startedApp),
      outsider.id,
      'OWNER',
    );
    const active = await insertOrganization(startedApp);
    const archived = await insertOrganization(startedApp, { archived: true });
    for (const id of [active, archived]) {
      await insertMembership(startedApp, id, revoked.id, 'OWNER', 'REVOKED');
    }

    for (const route of routes) {
      for (const [who, user, organizationId] of [
        ['outsider', outsider, active],
        ['outsider, archived', outsider, archived],
        ['revoked', revoked, active],
        ['revoked, archived', revoked, archived],
        ['missing', outsider, randomUUID()],
        ['malformed', outsider, 'probe'],
        ['null character', outsider, '%00'],
        ['almost a UUID', outsider, `${active}0`],
      ] as const) {
        const response = await callRoute(route, organizationId, user, {
          unexpected: true,
        }).query({ unexpected: 'x' });
        expect(response.status, `${route}: ${who}`).toBe(404);
        expect(withoutRequestId(response), `${route}: ${who}`).toEqual({
          statusCode: 404,
          code: 'ORGANIZATION_NOT_FOUND',
          message: 'Organization not found',
        });
      }
    }
  });

  it('has every route in the table', async () => {
    const { organization: routes } = await listRoutesByAccess(await start());
    // If this fails, add the route to `ORGANIZATION_ROUTES`.
    expect(routes.sort()).toEqual(Object.keys(ORGANIZATION_ROUTES).sort());
    const writes = WRITES.map(([route]) => route);
    expect(writes).toEqual(
      expect.arrayContaining([...WRITES_ALLOWED_WHEN_ARCHIVED]),
    );
  });

  it('detects a route that is not in the table', async () => {
    const { organization: routes } = await listRoutesByAccess(
      await start(ContextModule),
    );
    const unexpected = 'GET /test-organizations/:organizationId/context';
    expect(routes).toContain(unexpected);
    expect(Object.keys(ORGANIZATION_ROUTES)).not.toContain(unexpected);
  });

  describe.each(
    Object.entries(ORGANIZATION_ROUTES).map(
      ([route, { roles }]) => [route, roles] as const,
    ),
  )('%s', (route, roles) => {
    it('lets in only the expected roles', async () => {
      const startedApp = await start();
      // The use cases that write check the role again, which would hide a route
      // without its decorator: the guard has to be the one that rejects.
      const guard = vi.spyOn(
        startedApp.get(OrganizationGuard, { strict: false }),
        'canActivate',
      );
      for (const role of ORGANIZATION_ROLES) {
        const user = await registerUser(client, role.toLowerCase());
        const id = await insertFor(route, user, role);

        guard.mockClear();
        const response = await callRoute(route, id, user);
        const verdict = guard.mock.settledResults[0]?.type;
        const label = `${role}: ${response.text}`;
        if (roles.includes(role)) {
          expect(verdict, label).toBe('fulfilled');
          // The use case accepts it too. A 400 means that the route needs a
          // valid `body` in `ORGANIZATION_ROUTES`.
          expect([400, 401, 403, 429], label).not.toContain(response.status);
          expect(response.status, label).toBeLessThan(500);
          expect(readCode(response) ?? '', label).not.toMatch(/^ORGANIZATION_/);
        } else {
          expect(verdict, label).toBe('rejected');
          expect(response.status, label).toBe(403);
          expect(readCode(response), label).toBe('INSUFFICIENT_ROLE');
        }
      }
    });
  });

  describe.each(WRITES)('%s, which writes,', (route, roles) => {
    const [role = 'OWNER'] = roles;

    it.skipIf(WRITES_ALLOWED_WHEN_ARCHIVED.includes(route))(
      'is rejected if the organization is archived',
      async () => {
        const startedApp = await start();
        const guard = vi.spyOn(
          startedApp.get(OrganizationGuard, { strict: false }),
          'canActivate',
        );
        const user = await registerUser(client, 'ana');
        const id = await insertOrganization(startedApp, { archived: true });
        await insertMembership(startedApp, id, user.id, role);

        guard.mockClear();
        const response = await callRoute(route, id, user);

        expect(response.status, response.text).toBe(409);
        expect(readCode(response)).toBe('ORGANIZATION_ARCHIVED');
        // Not only by the use case.
        expect(guard.mock.settledResults[0]?.type).toBe('rejected');
      },
    );

    it('waits for the lock of the organization and then checks the access again', async () => {
      const startedApp = await start();
      const user = await registerUser(client, 'ana');
      const changes: Array<[change: string, status: number, code: string]> = [
        ...ORGANIZATION_ROLES.filter((other) => !roles.includes(other)).map(
          (other): [string, number, string] => [
            `UPDATE "organization_memberships" SET "role" = '${other}'`,
            403,
            'INSUFFICIENT_ROLE',
          ],
        ),
        [
          `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now()`,
          404,
          'ORGANIZATION_NOT_FOUND',
        ],
      ];
      if (!WRITES_ALLOWED_WHEN_ARCHIVED.includes(route)) {
        changes.push([
          `UPDATE "organizations" SET "archived_at" = now()`,
          409,
          'ORGANIZATION_ARCHIVED',
        ]);
      }
      for (const [change, status, code] of changes) {
        const id = await insertFor(route, user, role);
        // If no connection waits for the lock, the route may need `insertIds`
        // in `ORGANIZATION_ROUTES`.
        const ids = await ORGANIZATION_ROUTES[route]?.insertIds?.(
          startedApp,
          id,
          user.id,
        );
        const column = change.includes('memberships')
          ? 'organization_id'
          : 'id';
        const [response] = await sendWhileHolding(
          startedApp.get(DataSource),
          `SELECT 1 FROM "organizations" WHERE "id" = '${id}' FOR UPDATE`,
          [`${change} WHERE "${column}" = '${id}'`],
          () => callRoute(route, id, user, undefined, ids),
        );
        const label = `${change}: ${response?.text ?? ''}`;
        expect(response?.status, label).toBe(status);
        expect(readCode(response), label).toBe(code);
      }
    });
  });

  it('evaluates membership, role and archived, in that order, before the body', async () => {
    const startedApp = await start();
    const owner = await registerUser(client, 'owner');
    const member = await registerUser(client, 'member');
    const outsider = await registerUser(client, 'outsider');
    const id = await insertOrganization(startedApp, { archived: true });
    await insertMembership(startedApp, id, owner.id, 'OWNER');
    await insertMembership(startedApp, id, member.id, 'MEMBER');

    const path = `/organizations/${id}`;
    for (const [user, status, code] of [
      [outsider, 404, 'ORGANIZATION_NOT_FOUND'],
      [member, 403, 'INSUFFICIENT_ROLE'],
      [owner, 409, 'ORGANIZATION_ARCHIVED'],
    ] as const) {
      const response = await client.patch(path, { name: 7 }, user.token);
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({ code });
    }
    // Reading is still allowed.
    await client.get(path, member.token).expect(200);
  });

  it('requires a session before anything else', async () => {
    const startedApp = await start();
    const id = await insertOrganization(startedApp);
    await request(client.server).get(`/organizations/${id}`).expect(401);
    await request(client.server).get('/organizations/probe').expect(401);
  });

  it('reads the organization and the membership with one query', async () => {
    const startedApp = await start(ContextModule);
    const user = await registerUser(client, 'admin');
    const id = await insertOrganization(startedApp);
    await insertMembership(startedApp, id, user.id, 'ADMIN');
    const query = vi.spyOn(startedApp.get(DataSource), 'query');

    const response = await client
      .get(`/test-organizations/${id.toUpperCase()}/context`, user.token)
      .expect(200);

    expect(response.body).toEqual({ organizationId: id, role: 'ADMIN' });
    // The one of the session and the one of the organization.
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('is read again inside the transaction of the caller', async () => {
    const startedApp = await start();
    const user = await registerUser(client, 'owner');
    const id = await insertOrganization(startedApp);
    await insertMembership(startedApp, id, user.id, 'OWNER');
    const access = startedApp.get(OrganizationAccessService, { strict: false });

    // Only its own connection sees a change that is not saved yet.
    const error = await captureError(
      startedApp
        .get(TransactionRunner, { strict: false })
        .run(async (manager) => {
          await manager.query(
            `UPDATE "organization_memberships" SET "role" = 'MEMBER'`,
          );
          await access.lock(manager, id, user.id, {
            mode: 'exclusive',
            roles: ['OWNER'],
          });
        }),
    );

    expect(error).toMatchObject({ response: { code: 'INSUFFICIENT_ROLE' } });
  });

  it('can be locked without being a member', async () => {
    const startedApp = await start();
    const active = await insertOrganization(startedApp);
    const archived = await insertOrganization(startedApp, { archived: true });
    const repository = startedApp.get(OrganizationsRepository, {
      strict: false,
    });
    const transactions = startedApp.get(TransactionRunner, { strict: false });
    const lock = (id: string) =>
      transactions.run((manager) => repository.lock(manager, id, 'exclusive'));

    expect(await lock(active)).toEqual({ isArchived: false });
    expect(await lock(archived)).toEqual({ isArchived: true });
    expect(await lock(randomUUID())).toBeUndefined();

    // It answers what the one that had it locked has saved.
    const dataSource = startedApp.get(DataSource);
    const waiting = await transactions.run(async (manager) => {
      await repository.lock(manager, active, 'exclusive');
      const result = lock(active);
      await waitForLock(dataSource);
      await manager.query(
        `UPDATE "organizations" SET "archived_at" = now() WHERE "id" = $1`,
        [active],
      );
      return { result };
    });
    expect(await waiting.result).toEqual({ isArchived: true });
  });

  describe('Shared and exclusive locks', () => {
    it('lets two shared locks coexist at the same time', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const eva = await registerUser(client, 'eva');
      const id = await insertOrganization(startedApp);
      await insertMembership(startedApp, id, ana.id, 'MEMBER');
      await insertMembership(startedApp, id, eva.id, 'ADMIN');
      const access = startedApp.get(OrganizationAccessService);
      const transactions = startedApp.get(TransactionRunner);

      const firstLocked = createSignal();
      const releaseFirst = createSignal();

      const firstTx = transactions.run(async (firstManager) => {
        const org = await access.lock(firstManager, id, ana.id, {
          mode: 'shared',
        });
        firstLocked.resolve();
        await releaseFirst.promise;
        return org;
      });

      await firstLocked.promise;

      // Second shared lock succeeds while the first transaction still holds its shared lock.
      const secondOrg = await transactions.run((secondManager) =>
        access.lock(secondManager, id, eva.id, { mode: 'shared' }),
      );
      expect(secondOrg).toMatchObject({ id, role: 'ADMIN' });

      releaseFirst.resolve();
      expect(await firstTx).toMatchObject({ id, role: 'MEMBER' });
    });

    it('makes an exclusive lock wait for a shared lock and vice versa', async () => {
      const startedApp = await start();
      const ana = await registerUser(client, 'ana');
      const eva = await registerUser(client, 'eva');
      const id = await insertOrganization(startedApp);
      await insertMembership(startedApp, id, ana.id, 'OWNER');
      await insertMembership(startedApp, id, eva.id, 'MEMBER');
      const access = startedApp.get(OrganizationAccessService);
      const transactions = startedApp.get(TransactionRunner);
      const dataSource = startedApp.get(DataSource);

      // 1. Exclusive waits for shared.
      const sharedAcquired = createSignal();
      const releaseShared = createSignal();
      let exclusiveFinished = false;

      const sharedHolder = transactions.run(async (manager) => {
        await access.lock(manager, id, eva.id, { mode: 'shared' });
        sharedAcquired.resolve();
        await releaseShared.promise;
      });
      await sharedAcquired.promise;

      const waitingExclusive = transactions
        .run((manager) =>
          access.lock(manager, id, ana.id, { mode: 'exclusive' }),
        )
        .then((org) => {
          exclusiveFinished = true;
          return org;
        });

      await waitForLock(dataSource, 1);
      expect(exclusiveFinished).toBe(false);

      releaseShared.resolve();
      await sharedHolder;
      expect(await waitingExclusive).toMatchObject({ id, role: 'OWNER' });
      expect(exclusiveFinished).toBe(true);

      // 2. Shared waits for exclusive.
      const exclusiveAcquired = createSignal();
      const releaseExclusive = createSignal();
      let sharedFinished = false;

      const exclusiveHolder = transactions.run(async (manager) => {
        await access.lock(manager, id, ana.id, { mode: 'exclusive' });
        exclusiveAcquired.resolve();
        await releaseExclusive.promise;
      });
      await exclusiveAcquired.promise;

      const waitingShared = transactions
        .run((manager) => access.lock(manager, id, eva.id, { mode: 'shared' }))
        .then((org) => {
          sharedFinished = true;
          return org;
        });

      await waitForLock(dataSource, 1);
      expect(sharedFinished).toBe(false);

      releaseExclusive.resolve();
      await exclusiveHolder;
      expect(await waitingShared).toMatchObject({ id, role: 'MEMBER' });
      expect(sharedFinished).toBe(true);
    });

    it.each([
      [
        'the membership is revoked',
        `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now()`,
        404,
        'ORGANIZATION_NOT_FOUND',
      ],
      [
        'the required role is lost',
        `UPDATE "organization_memberships" SET "role" = 'MEMBER'`,
        403,
        'INSUFFICIENT_ROLE',
      ],
      [
        'the organization is archived',
        `UPDATE "organizations" SET "archived_at" = clock_timestamp()`,
        409,
        'ORGANIZATION_ARCHIVED',
      ],
    ] as const)(
      'rejects a shared lock if, while waiting for it, %s',
      async (_scenario, changeSql, expectedStatus, expectedCode) => {
        const startedApp = await start();
        const ana = await registerUser(client, 'ana');
        const id = await insertOrganization(startedApp);
        await insertMembership(startedApp, id, ana.id, 'ADMIN');
        const access = startedApp.get(OrganizationAccessService);
        const transactions = startedApp.get(TransactionRunner);
        const dataSource = startedApp.get(DataSource);

        const holder = dataSource.createQueryRunner();
        await holder.startTransaction();
        try {
          await holder.query(
            `SELECT 1 FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
            [id],
          );

          const pendingShared = captureError(
            transactions.run((manager) =>
              access.lock(manager, id, ana.id, {
                mode: 'shared',
                roles: ['OWNER', 'ADMIN'],
              }),
            ),
          );

          await waitForLock(dataSource, 1);

          const whereColumn = changeSql.includes('organization_memberships')
            ? 'organization_id'
            : 'id';
          await holder.query(`${changeSql} WHERE "${whereColumn}" = $1`, [id]);
          await holder.commitTransaction();

          const error = await pendingShared;
          expect(error).toMatchObject({
            status: expectedStatus,
            response: { code: expectedCode },
          });
        } finally {
          if (holder.isTransactionActive) {
            await holder.rollbackTransaction();
          }
          await holder.release();
        }
      },
    );
  });

  it('starts if a method that is not a route has no :organizationId', async () => {
    await expect(start(HelperMethodModule)).resolves.toBeDefined();
  });

  it('fails if a route without :organizationId asks for the organization', async () => {
    await start(ContextModule);
    const user = await registerUser(client, 'ana');
    await client.get('/test-organizations/without-id', user.token).expect(500);
  });

  it.each([
    ['a route', RoleWithoutIdModule, 'RoleWithoutIdController.ignored'],
    [
      'a controller',
      RoleOnControllerModule,
      'RoleOnControllerController.ignored',
    ],
    [
      'one of its paths',
      RoleOnOnePathModule,
      'RoleOnOnePathController.ignored',
    ],
    [
      'a write that allows archived',
      ArchivedWithoutIdModule,
      'ArchivedWithoutIdController.ignored',
    ],
  ])(
    'does not start with an organization decorator on %s without :organizationId',
    async (_case, testModule, handler) => {
      await expect(start(testModule)).rejects.toThrow(
        `${handler} has an organization decorator, but its route has no :organizationId`,
      );
    },
  );
});
