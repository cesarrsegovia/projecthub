import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { readProjectActivity } from './support/activity.js';
import { readApiDocument } from './support/api-document.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import { insertProject } from './support/projects.js';
import { useTestEnv } from './support/test-env.js';

interface ActivityBody {
  id: string;
  projectId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  actorUserId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface NewFact {
  readonly projectId?: string | null;
  readonly action?: string;
  readonly actorUserId?: string | null;
  readonly metadata?: Record<string, unknown> | null;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

describe('Activity', () => {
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

  /** Straight into the database. Returns its id. */
  async function insertFact(
    organizationId: string,
    {
      projectId = null,
      action = 'test.happened',
      actorUserId = null,
      metadata = null,
      createdAt = 'now',
    }: NewFact = {},
  ): Promise<string> {
    const [{ id }] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "activity_logs"
         ("organization_id", "project_id", "actor_user_id", "action", "resource_type", "resource_id", "metadata", "created_at")
       VALUES ($1, $2, $3, $4, 'organization', $1, $5::jsonb, $6)
       RETURNING "id"`,
      [
        organizationId,
        projectId,
        actorUserId,
        action,
        metadata === null ? null : JSON.stringify(metadata),
        createdAt,
      ],
    );
    return id;
  }

  async function list(
    organizationId: string,
    query = '',
    { token } = ana,
  ): Promise<Page<ActivityBody>> {
    const response = await client
      .get(`/organizations/${organizationId}/activity${query}`, token)
      .expect(200);
    return response.body as Page<ActivityBody>;
  }

  /** The actions in each page, from the one after `cursor`. */
  async function listActions(
    organizationId: string,
    limit: number,
    cursor?: string | null,
  ): Promise<string[][]> {
    const pages = await listPages(
      (query) => list(organizationId, query),
      limit,
      cursor,
    );
    return pages.map((items) => items.map(({ action }) => action));
  }

  it('has the changes made to an organization through the API, with their authors', async () => {
    const eva = await registerUser(client, 'eva');
    const created = await client
      .post('/organizations', { name: 'Acme' }, ana.token)
      .expect(201);
    const { id } = created.body as { id: string };
    await insertMembership(app, id, eva.id, 'ADMIN');
    const path = `/organizations/${id}`;
    await client.patch(path, { name: 'Globex' }, eva.token).expect(200);
    await client.post(`${path}/archive`, {}, ana.token).expect(200);
    await client.post(`${path}/restore`, {}, ana.token).expect(200);

    const { items, nextCursor } = await list(id);

    expect(items).toEqual(
      (
        [
          ['organization.restored', ana],
          ['organization.archived', ana],
          ['organization.updated', eva],
          ['organization.created', ana],
        ] as const
      ).map(([action, actor]) => ({
        id: expect.any(String) as unknown,
        projectId: null,
        action,
        resourceType: 'organization',
        resourceId: id,
        actorUserId: actor.id,
        metadata: null,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
      })),
    );
    expect(nextCursor).toBeNull();
  });

  it('gives the metadata and the facts without an author', async () => {
    const id = await insertOrganizationFor(app, ana);
    const metadata = {
      from: 'MEMBER',
      count: 2,
      forced: false,
      fields: ['name', 'status'],
    };
    const factId = await insertFact(id, {
      metadata,
      createdAt: '2026-01-01T10:20:30.123456Z',
    });

    expect(await list(id)).toEqual({
      items: [
        {
          id: factId,
          projectId: null,
          action: 'test.happened',
          resourceType: 'organization',
          resourceId: id,
          actorUserId: null,
          metadata,
          createdAt: '2026-01-01T10:20:30.123Z',
        },
      ],
      nextCursor: null,
    });
  });

  it('records and returns projectId when present and null otherwise', async () => {
    const id = await insertOrganizationFor(app, ana);
    const [{ id: projectId }] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "projects"
         ("organization_id", "name", "visibility", "status", "created_by_user_id")
       VALUES ($1, 'Apollo', 'PUBLIC', 'ACTIVE', $2)
       RETURNING "id"`,
      [id, ana.id],
    );

    const transactions = app.get(TransactionRunner);
    const activity = app.get(ActivityService);
    await transactions.run(async (manager) => {
      await activity.record(manager, {
        organizationId: id,
        actorUserId: ana.id,
        action: 'organization.updated',
        resourceType: 'organization',
        resourceId: id,
      });
      await activity.record(manager, {
        organizationId: id,
        projectId,
        actorUserId: ana.id,
        action: 'project.created',
        resourceType: 'project',
        resourceId: projectId,
      });
    });

    const { items } = await list(id);
    expect(items).toMatchObject([
      {
        projectId,
        action: 'project.created',
        resourceType: 'project',
        resourceId: projectId,
        actorUserId: ana.id,
      },
      {
        projectId: null,
        action: 'organization.updated',
        resourceType: 'organization',
        resourceId: id,
        actorUserId: ana.id,
      },
    ]);
  });

  it('records many facts at once, each with its own data and in order', async () => {
    const organizationId = await insertOrganizationFor(app, ana);
    const projectId = await insertProject(app, organizationId, ana.id);
    const fact = {
      organizationId,
      resourceType: 'organization',
      resourceId: organizationId,
    };
    const metadata = {
      text: `"quotes", {braces}, \\ and 'NULL'`,
      count: 2,
      fields: ['name', 'NULL'],
    };
    const query = vi.spyOn(dataSource, 'query');

    await app.get(TransactionRunner, { strict: false }).run((manager) =>
      app.get(ActivityService, { strict: false }).recordMany(manager, [
        { ...fact, action: 'test.first', actorUserId: ana.id, metadata },
        { ...fact, action: 'test.second', actorUserId: null, projectId },
        { ...fact, action: 'test.third', actorUserId: null, metadata: {} },
      ]),
    );

    const inserts = query.mock.calls.filter(([sql]) => sql.includes('INSERT'));
    expect(inserts).toHaveLength(1);
    const saved = { ...fact, actorUserId: null, projectId: null };
    expect(await readProjectActivity(dataSource)).toEqual([
      { ...saved, action: 'test.first', actorUserId: ana.id, metadata },
      { ...saved, action: 'test.second', projectId, metadata: null },
      { ...saved, action: 'test.third', metadata: {} },
    ]);
  });

  it('only has the facts of its organization, also with a cursor of another', async () => {
    const id = await insertOrganizationFor(app, ana);
    const other = await insertOrganizationFor(app, ana);
    // Alternated, so that a query without the filter would mix them.
    for (const [organizationId, action, second] of [
      [id, 'mine.first', 1],
      [other, 'other.first', 2],
      [id, 'mine.second', 3],
      [other, 'other.second', 4],
      [id, 'mine.third', 5],
      [other, 'other.third', 6],
    ] as const) {
      await insertFact(organizationId, {
        action,
        createdAt: `2026-01-01T00:00:0${second}Z`,
      });
    }

    expect(await listActions(id, 2)).toEqual([
      ['mine.third', 'mine.second'],
      ['mine.first'],
    ]);
    // It points at `other.second`: only its position counts.
    const { nextCursor } = await list(other, '?limit=2');
    expect((await listActions(id, 50, nextCursor)).flat()).toEqual([
      'mine.second',
      'mine.first',
    ]);
  });

  it('goes from the newest to the oldest without repeating or skipping', async () => {
    const id = await insertOrganizationFor(app, ana);
    // Inserted out of order. A `Date` would see b, c and d as the same.
    for (const [name, createdAt] of [
      ['d', '2026-01-01T00:00:00.000003Z'],
      ['a', '2025-12-31T23:59:59.999999Z'],
      ['c', '2026-01-01T00:00:00.000002Z'],
      ['e', '2026-01-01T00:00:00.001Z'],
      ['b', '2026-01-01T00:00:00.000001Z'],
    ] as const) {
      await insertFact(id, { action: `test.${name}`, createdAt });
    }
    const [e, d, c, b, a] = ['e', 'd', 'c', 'b', 'a'].map(
      (name) => `test.${name}`,
    );

    expect(await listActions(id, 1)).toEqual([[e], [d], [c], [b], [a]]);
    expect(await listActions(id, 2)).toEqual([[e, d], [c, b], [a]]);
    expect(await listActions(id, 5)).toEqual([[e, d, c, b, a]]);
  });

  it('sorts by id the facts with the same date', async () => {
    const id = await insertOrganizationFor(app, ana);
    const facts: string[] = [];
    for (let fact = 0; fact < 5; fact += 1) {
      facts.push(
        await insertFact(id, { createdAt: '2026-01-01T00:00:00.123456Z' }),
      );
    }
    const newestFirst = facts.sort().reverse();

    for (const limit of [1, 2]) {
      const pages = await listPages((query) => list(id, query), limit);
      expect(pages.flat().map((fact) => fact.id)).toEqual(newestFirst);
    }
  });

  it('is not shifted by what happens between one page and the next', async () => {
    const id = await insertOrganizationFor(app, ana);
    for (const second of [1, 2, 3, 4]) {
      await insertFact(id, {
        action: `test.old_${second}`,
        createdAt: `2026-01-01T00:00:0${second}Z`,
      });
    }
    const first = await list(id, '?limit=2');

    await client
      .patch(`/organizations/${id}`, { name: 'Globex' }, ana.token)
      .expect(200);

    expect(first.items.map(({ action }) => action)).toEqual([
      'test.old_4',
      'test.old_3',
    ]);
    expect(await listActions(id, 2, first.nextCursor)).toEqual([
      ['test.old_2', 'test.old_1'],
    ]);
    expect((await list(id, '?limit=1')).items[0]?.action).toBe(
      'organization.updated',
    );
  });

  it('has up to 50 by default', async () => {
    const id = await insertOrganizationFor(app, ana);
    await dataSource.query(
      `INSERT INTO "activity_logs" ("organization_id", "action", "resource_type", "resource_id")
       SELECT $1, 'test.happened', 'organization', $1 FROM generate_series(1, 51)`,
      [id],
    );

    const { items, nextCursor } = await list(id);

    expect(items).toHaveLength(50);
    expect(nextCursor).not.toBeNull();
  });

  it.each(['OWNER', 'ADMIN'] as const)(
    'is readable by %s, also when the organization is archived',
    async (role) => {
      const id = await insertOrganizationFor(app, ana, role, {
        archived: true,
      });
      await insertFact(id);
      expect((await list(id)).items).toHaveLength(1);
    },
  );

  it.each(['PROJECT_MANAGER', 'MEMBER'] as const)(
    'is forbidden to %s',
    async (role) => {
      const id = await insertOrganizationFor(app, ana, role);
      await insertFact(id);

      const response = await client
        .get(`/organizations/${id}/activity`, ana.token)
        .expect(403);

      expect(response.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
    },
  );

  it.each(['limit=0', 'limit=101', 'cursor=x', 'action=test.happened'])(
    'rejects ?%s',
    async (query) => {
      const id = await insertOrganizationFor(app, ana);
      const response = await client
        .get(`/organizations/${id}/activity?${query}`, ana.token)
        .expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    },
  );

  it('is read with the index by organization and date', async () => {
    const id = await insertOrganizationFor(app, ana);
    const other = await insertOrganizationFor(app, ana);
    for (const organizationId of [id, other]) {
      await dataSource.query(
        `INSERT INTO "activity_logs" ("organization_id", "action", "resource_type", "resource_id", "created_at")
         SELECT $1, 'test.happened', 'organization', $1, now() - make_interval(secs => n)
         FROM generate_series(1, 2000) n`,
        [organizationId],
      );
    }
    await dataSource.query('ANALYZE "activity_logs"');
    const { nextCursor } = await list(id, '?limit=10');
    const query = vi.spyOn(dataSource, 'query');

    await list(id, `?limit=10&cursor=${nextCursor ?? ''}`);

    const [sql = '', parameters] =
      query.mock.calls.find(([text]) => text.includes('"activity_logs"')) ?? [];
    query.mockRestore();
    const plan = await dataSource.query<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN ${sql}`,
      parameters,
    );
    const text = plan.map((line) => line['QUERY PLAN']).join('\n');
    expect(text).toContain('idx_activity_logs_org_created_at');
    expect(text).not.toContain('Seq Scan');
  });

  it('is documented in Swagger', async () => {
    const document = await readApiDocument(client.server);

    const route = document.paths['/organizations/{organizationId}/activity'];
    expect(Object.keys(route ?? {})).toEqual(['get']);
    expect(route?.['get']?.parameters.map(({ name }) => name).sort()).toEqual([
      'cursor',
      'limit',
      'organizationId',
    ]);
    expect(
      document.components.schemas['ActivityPageResponseDto']?.properties,
    ).toMatchObject({
      items: {
        type: 'array',
        items: { $ref: '#/components/schemas/ActivityResponseDto' },
      },
      nextCursor: { type: 'string', nullable: true },
    });
    expect(
      Object.keys(
        document.components.schemas['ActivityResponseDto']?.properties ?? {},
      ),
    ).toEqual([
      'id',
      'projectId',
      'action',
      'resourceType',
      'resourceId',
      'actorUserId',
      'metadata',
      'createdAt',
    ]);
    expect(
      document.components.schemas['ActivityResponseDto']?.properties,
    ).toMatchObject({
      projectId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
      },
      metadata: {
        additionalProperties: {
          oneOf: [
            { type: 'string' },
            { type: 'number' },
            { type: 'boolean' },
            { type: 'array', items: { type: 'string' } },
          ],
        },
      },
    });
  });
});
