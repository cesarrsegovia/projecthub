import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource, type EntityManager } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { OrganizationRole } from '../src/common/access/index.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import {
  ActivityService,
  type ActivityAction,
} from '../src/modules/activity/index.js';
import { OrganizationsRepository } from '../src/modules/organizations/persistence/organizations.repository.js';
import { readActivity } from './support/activity.js';
import { readApiDocument } from './support/api-document.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
} from './support/wait-for-lock.js';

interface OrganizationBody {
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  archivedAt: string | null;
  createdAt: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

describe('Organizations', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  let ana: TestUser;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
  });

  afterEach(async () => {
    await app.close();
  });

  function create(name: unknown, { token } = ana): request.Test {
    return client.post('/organizations', { name }, token);
  }

  function rename(id: string, name: unknown, { token } = ana): request.Test {
    return client.patch(`/organizations/${id}`, { name }, token);
  }

  function act(
    id: string,
    action: 'archive' | 'restore',
    { token } = ana,
  ): request.Test {
    return client.post(`/organizations/${id}/${action}`, {}, token);
  }

  function readBody(response: request.Response): OrganizationBody {
    return response.body as OrganizationBody;
  }

  async function read(id: string, { token } = ana): Promise<OrganizationBody> {
    return readBody(
      await client.get(`/organizations/${id}`, token).expect(200),
    );
  }

  function activityOf(id: string, action: string, actor = ana) {
    return {
      organization_id: id,
      actor_user_id: actor.id,
      action,
      resource_type: 'organization',
      resource_id: id,
      metadata: null,
    };
  }

  describe('Creation', () => {
    it('makes the user its owner and records it', async () => {
      const response = await create('  Peña & Núñez  ').expect(201);

      const { id } = readBody(response);
      expect(response.body).toEqual({
        id: expect.any(String) as unknown,
        name: 'Peña & Núñez',
        slug: 'pena-nunez',
        role: 'OWNER',
        archivedAt: null,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(await read(id)).toEqual(response.body);
      expect(await readActivity(dataSource)).toEqual([
        activityOf(id, 'organization.created'),
      ]);
    });

    it.each([undefined, null, 7, '', '   ', '!!!', 'A\nB', 'a'.repeat(101)])(
      'rejects the name %j',
      async (name) => {
        const response = await create(name).expect(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      },
    );

    it('does not accept a slug', async () => {
      await client
        .post('/organizations', { name: 'Acme', slug: 'mine' }, ana.token)
        .expect(400);
    });

    it('accepts names without ASCII letters and long ones', async () => {
      expect(readBody(await create('株式会社').expect(201)).slug).toBe('org');
      expect(readBody(await create('Компания').expect(201)).slug).toMatch(
        /^org-[a-z0-9]{6}$/,
      );
      expect(readBody(await create('é'.repeat(100)).expect(201)).slug).toBe(
        'e'.repeat(50),
      );
      expect(readBody(await create('é'.repeat(100)).expect(201)).slug).toMatch(
        /^e{43}-[a-z0-9]{6}$/,
      );
    });

    it('reads ligatures and full-width letters in the slug', async () => {
      expect(readBody(await create('Ａｃｍｅ ﬁnanzas').expect(201)).slug).toBe(
        'acme-finanzas',
      );
    });

    it('works for simultaneous ones with the same name', async () => {
      const responses = await sendWhileHolding(
        dataSource,
        `INSERT INTO "organizations" ("name", "slug") VALUES ('Acme', 'acme')`,
        [],
        () => create('Acme'),
        () => create('Acme'),
        () => create('Acme'),
      );

      expect(responses.map(({ status }) => status)).toEqual([201, 201, 201]);
      const slugs = responses.map((response) => readBody(response).slug);
      expect(new Set(slugs).size).toBe(3);
      for (const slug of slugs) {
        expect(slug).toMatch(/^acme-[a-z0-9]{6}$/);
      }
    });

    it('is limited to 10 per hour and user', async () => {
      for (let created = 0; created < 10; created += 1) {
        await create('Acme').expect(201);
      }
      await create('Acme').expect(429);
      await create('Acme', await registerUser(client, 'eva')).expect(201);
    });
  });

  describe('Changes', () => {
    it.each(['OWNER', 'ADMIN'] as const)(
      'as %s, renames it without changing the slug',
      async (role) => {
        const id = await insertOrganizationFor(app, ana, role);
        const before = await read(id);

        const response = await rename(id, ' Globex ').expect(200);

        expect(response.body).toEqual({ ...before, name: 'Globex' });
        expect(await read(id)).toEqual(response.body);
        expect(await readActivity(dataSource)).toEqual([
          activityOf(id, 'organization.updated'),
        ]);
      },
    );

    it('records nothing if the name is the same', async () => {
      const id = await insertOrganizationFor(app, ana);
      const before = await read(id);
      const response = await rename(id, ' Acme ').expect(200);
      expect(response.body).toEqual(before);
      expect(await readActivity(dataSource)).toEqual([]);
    });

    it('validates the name and accepts nothing else', async () => {
      const id = await insertOrganizationFor(app, ana);
      for (const body of [{}, { name: null }, { name: 'B', slug: 'b' }]) {
        const response = await client
          .patch(`/organizations/${id}`, body, ana.token)
          .expect(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    });

    it('archives it, which leaves it read-only, and restores it', async () => {
      const id = await insertOrganizationFor(app, ana);
      const before = await read(id);

      const archived = await act(id, 'archive').expect(200);
      expect(archived.body).toEqual({
        ...before,
        archivedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(await read(id)).toEqual(archived.body);

      for (const call of [rename(id, 'Globex'), act(id, 'archive')]) {
        const response = await call.expect(409);
        expect(response.body).toMatchObject({ code: 'ORGANIZATION_ARCHIVED' });
      }

      const restored = await act(id, 'restore').expect(200);
      expect(restored.body).toEqual(before);
      expect(await read(id)).toEqual(before);

      const again = await act(id, 'restore').expect(409);
      expect(again.body).toMatchObject({ code: 'ORGANIZATION_NOT_ARCHIVED' });
      expect(await readActivity(dataSource)).toEqual([
        activityOf(id, 'organization.archived'),
        activityOf(id, 'organization.restored'),
      ]);
    });

    it('does not touch other organizations', async () => {
      const id = await insertOrganizationFor(app, ana);
      const other = await insertOrganizationFor(app, ana, 'OWNER', {
        name: 'Other',
      });
      const before = await read(other);
      await rename(id, 'Globex').expect(200);
      await act(id, 'archive').expect(200);
      expect(await read(other)).toEqual(before);
      await act(other, 'archive').expect(200);
      await act(id, 'restore').expect(200);
      expect((await read(other)).archivedAt).not.toBeNull();
    });
  });

  it('saves nothing if the activity cannot be recorded', async () => {
    const id = await insertOrganizationFor(app, ana);
    const archivedId = await insertOrganizationFor(app, ana, 'OWNER', {
      archived: true,
    });
    const readAll = () =>
      dataSource.query<unknown[]>('SELECT * FROM "organizations" ORDER BY 1');
    const before = await readAll();
    vi.spyOn(
      app.get(ActivityService, { strict: false }),
      'record',
    ).mockRejectedValue(new Error('activity failed'));

    await create('New').expect(500);
    await rename(id, 'Globex').expect(500);
    await act(id, 'archive').expect(500);
    await act(archivedId, 'restore').expect(500);

    expect(await readAll()).toEqual(before);
  });

  describe('When the access changes between the guard and the transaction', () => {
    const LOSES_ROLE = `UPDATE "organization_memberships" SET "role" = 'MEMBER'`;
    const LOSES_MEMBERSHIP = `UPDATE "organization_memberships" SET "status" = 'REVOKED', "revoked_at" = now()`;
    const ARCHIVED = `UPDATE "organizations" SET "archived_at" = now()`;
    const RESTORED = `UPDATE "organizations" SET "archived_at" = NULL`;
    const CALLS = {
      rename: (id: string) => rename(id, 'Globex'),
      archive: (id: string) => act(id, 'archive'),
      restore: (id: string) => act(id, 'restore'),
    };

    it.each([
      ['rename', LOSES_ROLE, 403, 'INSUFFICIENT_ROLE'],
      ['rename', LOSES_MEMBERSHIP, 404, 'ORGANIZATION_NOT_FOUND'],
      ['rename', ARCHIVED, 409, 'ORGANIZATION_ARCHIVED'],
      ['archive', LOSES_ROLE, 403, 'INSUFFICIENT_ROLE'],
      ['archive', LOSES_MEMBERSHIP, 404, 'ORGANIZATION_NOT_FOUND'],
      ['archive', ARCHIVED, 409, 'ORGANIZATION_ARCHIVED'],
      ['restore', LOSES_ROLE, 403, 'INSUFFICIENT_ROLE'],
      ['restore', LOSES_MEMBERSHIP, 404, 'ORGANIZATION_NOT_FOUND'],
      ['restore', RESTORED, 409, 'ORGANIZATION_NOT_ARCHIVED'],
    ] as const)(
      '%s after %s answers %i %s and saves nothing',
      async (action, change, status, code) => {
        const id = await insertOrganizationFor(app, ana, 'OWNER', {
          archived: action === 'restore',
        });

        const [response] = await sendWhileHolding(
          dataSource,
          LOCK_ORGANIZATIONS,
          [change],
          () => CALLS[action](id),
        );

        expect(response?.status).toBe(status);
        expect(response?.body).toMatchObject({ code });
        const [organization] = await dataSource.query<
          Array<{ name: string; archived: boolean }>
        >(
          `SELECT "name", "archived_at" IS NOT NULL AS "archived" FROM "organizations"`,
        );
        expect(organization).toEqual({
          name: 'Acme',
          archived:
            change === ARCHIVED ||
            (action === 'restore' && change !== RESTORED),
        });
        expect(await readActivity(dataSource)).toEqual([]);
      },
    );

    it('archives only once if it is asked twice', async () => {
      const id = await insertOrganizationFor(app, ana);
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [],
        () => act(id, 'archive'),
        () => act(id, 'archive'),
      );
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await readActivity(dataSource)).toHaveLength(1);
    });
  });

  it('dates the activity by when it is recorded, not by when its transaction began', async () => {
    const id = await insertOrganizationFor(app, ana);
    const repository = app.get(OrganizationsRepository, { strict: false });
    const transactions = app.get(TransactionRunner, { strict: false });
    const activity = app.get(ActivityService, { strict: false });
    const record = async (
      manager: EntityManager,
      action: ActivityAction,
    ): Promise<void> => {
      await repository.lock(manager, id, 'exclusive');
      await activity.record(manager, {
        organizationId: id,
        actorUserId: ana.id,
        action,
        resourceType: 'organization',
        resourceId: id,
      });
    };

    await transactions.run(async (first) => {
      await first.query('SELECT now()');
      await transactions.run((second) => record(second, 'test.earlier'));
      await record(first, 'test.later');
    });

    expect(
      (await readActivity(dataSource)).map(({ action }) => action),
    ).toEqual(['test.earlier', 'test.later']);
  });

  it('dates archived_at by when it is archived, not by when its transaction began', async () => {
    const firstId = await insertOrganizationFor(app, ana, 'OWNER', {
      name: 'First',
    });
    const secondId = await insertOrganizationFor(app, ana, 'OWNER', {
      name: 'Second',
    });
    const repository = app.get(OrganizationsRepository, { strict: false });
    const transactions = app.get(TransactionRunner, { strict: false });

    const dates = await transactions.run(async (outer) => {
      await outer.query('SELECT now()');
      const earlier = await transactions.run((inner) =>
        repository.archive(inner, secondId),
      );
      const later = await repository.archive(outer, firstId);
      return { earlier, later };
    });

    expect(dates.later.getTime()).toBeGreaterThan(dates.earlier.getTime());
  });

  describe('Listing', () => {
    async function list(
      query = '',
      { token } = ana,
    ): Promise<Page<OrganizationBody>> {
      const response = await client
        .get(`/organizations${query}`, token)
        .expect(200);
      return response.body as Page<OrganizationBody>;
    }

    /** The names in each page. */
    async function listNames(limit: number): Promise<string[][]> {
      const pages = await listPages(list, limit);
      return pages.map((items) => items.map(({ name }) => name));
    }

    it('has the ones with an active membership, also the archived ones', async () => {
      const eva = await registerUser(client, 'eva');
      const mine = await insertOrganizationFor(app, ana, 'MEMBER', {
        name: 'Mine',
      });
      const archived = await insertOrganizationFor(app, ana, 'ADMIN', {
        name: 'Archived',
        archived: true,
      });
      await insertMembership(app, mine, eva.id, 'OWNER');
      const revoked = await insertOrganizationFor(app, eva);
      await insertMembership(app, revoked, ana.id, 'OWNER', 'REVOKED');

      const page = await list();

      expect(page).toEqual({
        items: [await read(mine), await read(archived)],
        nextCursor: null,
      });
      expect(page.items.map(({ role }) => role)).toEqual(['MEMBER', 'ADMIN']);
      const nobody = await registerUser(client, 'nobody');
      expect(await list('', nobody)).toEqual({ items: [], nextCursor: null });
    });

    it('goes through the pages without repeating or skipping', async () => {
      // Inserted out of order. A `Date` would see B, C and D as the same.
      for (const [name, createdAt] of [
        ['D', '2026-01-01T00:00:00.000003Z'],
        ['A', '2025-12-31T23:59:59.999999Z'],
        ['C', '2026-01-01T00:00:00.000002Z'],
        ['E', '2026-01-01T00:00:00.001Z'],
        ['B', '2026-01-01T00:00:00.000001Z'],
      ] as const) {
        await insertOrganizationFor(app, ana, 'OWNER', { name, createdAt });
      }
      expect(await listNames(1)).toEqual([['A'], ['B'], ['C'], ['D'], ['E']]);
      expect(await listNames(2)).toEqual([['A', 'B'], ['C', 'D'], ['E']]);
      expect(await listNames(5)).toEqual([['A', 'B', 'C', 'D', 'E']]);
    });

    it('sorts by id the ones with the same date', async () => {
      const createdAt = '2026-01-01T00:00:00.123456Z';
      const created: Array<[id: string, name: string]> = [];
      for (const name of ['A', 'B', 'C', 'D', 'E']) {
        created.push([
          await insertOrganizationFor(app, ana, 'OWNER', { name, createdAt }),
          name,
        ]);
      }
      const names = created
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([, name]) => name);
      expect((await listNames(2)).flat()).toEqual(names);
      expect((await listNames(1)).flat()).toEqual(names);
    });

    it('has up to 50 by default', async () => {
      await dataSource.query(
        `WITH "created" AS (
           INSERT INTO "organizations" ("name", "slug")
           SELECT 'Acme', 'many-' || n FROM generate_series(1, 51) n
           RETURNING "id"
         )
         INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "status")
         SELECT "id", $1, 'MEMBER', 'ACTIVE' FROM "created"`,
        [ana.id],
      );
      const { items, nextCursor } = await list();
      expect(items).toHaveLength(50);
      expect(nextCursor).not.toBeNull();
      expect((await listNames(100)).map(({ length }) => length)).toEqual([51]);
    });

    it('does not give access with the cursor of someone else', async () => {
      const eva = await registerUser(client, 'eva');
      for (const name of ['A', 'B']) {
        await insertOrganizationFor(app, ana, 'OWNER', { name });
      }
      const own = await insertOrganizationFor(app, eva, 'OWNER', {
        name: 'Own',
      });
      const { nextCursor } = await list('?limit=1');

      const page = await list(`?cursor=${nextCursor ?? ''}`, eva);
      expect(page.items.map(({ id }) => id)).toEqual([own]);
    });

    it.each([
      'limit=0',
      'limit=101',
      'limit=x',
      'limit=1&limit=2',
      'cursor=',
      'cursor=x',
      'cursor=x&cursor=y',
      `cursor=${Buffer.from('2026-02-30T00:00:00.000000Z_018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b').toString('base64url')}`,
      'page=2',
    ])('rejects ?%s', async (query) => {
      const response = await client
        .get(`/organizations?${query}`, ana.token)
        .expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });

  it('are documented in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const describeRoute = (path: string) =>
      Object.entries(document.paths[path] ?? {}).map(([method, route]) => [
        method,
        route.parameters.map(({ name }) => name),
      ]);
    expect(describeRoute('/organizations')).toEqual([
      ['post', []],
      ['get', ['limit', 'cursor']],
    ]);
    const withId = ['organizationId'];
    expect(describeRoute('/organizations/{organizationId}')).toEqual([
      ['get', withId],
      ['patch', withId],
    ]);
    for (const action of ['archive', 'restore']) {
      expect(
        describeRoute(`/organizations/{organizationId}/${action}`),
      ).toEqual([['post', withId]]);
    }
    expect(
      document.components.schemas['OrganizationsPageResponseDto']?.properties,
    ).toMatchObject({
      items: {
        type: 'array',
        items: { $ref: '#/components/schemas/OrganizationResponseDto' },
      },
      nextCursor: { type: 'string', nullable: true },
    });
  });
});
