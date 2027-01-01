import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import type { ProjectAccessLevel } from '../src/modules/projects/index.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import {
  insertProject,
  insertProjectFor,
  insertProjectMembership,
  type TestProjectIds,
} from './support/projects.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
} from './support/wait-for-lock.js';

interface ProjectBody {
  id: string;
  name: string;
  description: string | null;
  visibility: string;
  status: string;
  startDate: string | null;
  dueDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  access: ProjectAccessLevel;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LOCK_PROJECTS = 'SELECT 1 FROM "projects" FOR UPDATE';

// The one of the process: `useTestEnv()` replaces `process.env` with a copy,
// and only this one changes the time zone.
const nativeEnv = process.env;

describe('Projects', () => {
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

  function create(
    organizationId: string,
    body: object,
    { token } = ana,
  ): request.Test {
    return client.post(
      `/organizations/${organizationId}/projects`,
      body,
      token,
    );
  }

  function pathOf({ organizationId, projectId }: TestProjectIds): string {
    return `/organizations/${organizationId}/projects/${projectId}`;
  }

  function patch(
    ids: TestProjectIds,
    body: object,
    { token } = ana,
  ): request.Test {
    return client.patch(pathOf(ids), body, token);
  }

  function act(
    ids: TestProjectIds,
    action: 'archive' | 'restore',
    { token } = ana,
  ): request.Test {
    return client.post(`${pathOf(ids)}/${action}`, {}, token);
  }

  function readBody(response: request.Response): ProjectBody {
    return response.body as ProjectBody;
  }

  async function read(
    ids: TestProjectIds,
    { token } = ana,
  ): Promise<ProjectBody> {
    return readBody(await client.get(pathOf(ids), token).expect(200));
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

  function activityOf(
    { organizationId, projectId }: TestProjectIds,
    action: string,
    metadata: object | null = null,
  ) {
    return {
      organizationId,
      projectId,
      resourceId: projectId,
      resourceType: 'project',
      actorUserId: ana.id,
      action,
      metadata,
    };
  }

  describe('Creation', () => {
    it.each([
      ['OWNER', 'FULL'],
      ['ADMIN', 'FULL'],
      ['PROJECT_MANAGER', 'LEAD'],
    ] as const)(
      'as %s, makes the user its lead and records it',
      async (role, access) => {
        const organizationId = await insertOrganizationFor(app, ana, role);

        const response = await create(organizationId, {
          name: '  Peña & Núñez  ',
        }).expect(201);

        const ids = { organizationId, projectId: readBody(response).id };
        expect(response.body).toEqual({
          id: expect.any(String) as unknown,
          name: 'Peña & Núñez',
          description: null,
          visibility: 'PRIVATE',
          status: 'PLANNED',
          startDate: null,
          dueDate: null,
          archivedAt: null,
          createdAt: expect.stringMatching(ISO_DATE) as unknown,
          // Equal until it is changed.
          updatedAt: readBody(response).createdAt,
          access,
        });
        expect(await read(ids)).toEqual(response.body);
        expect(
          await dataSource.query(
            `SELECT "organization_id", "project_id", "user_id", "role" FROM "project_memberships"`,
          ),
        ).toEqual([
          {
            organization_id: organizationId,
            project_id: ids.projectId,
            user_id: ana.id,
            role: 'LEAD',
          },
        ]);
        expect(await readActivity()).toEqual([
          activityOf(ids, 'project.created'),
        ]);
      },
    );

    it('saves every field, and names can be repeated', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const body = {
        name: 'Apollo',
        description: 'First line\nSecond line\n\n👩‍🚀',
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        startDate: '2026-03-01',
        dueDate: '2026-03-01',
      };
      const first = await create(organizationId, body).expect(201);
      const second = await create(organizationId, body).expect(201);
      expect(first.body).toMatchObject(body);
      expect(second.body).toMatchObject(body);
      expect(readBody(first).id).not.toBe(readBody(second).id);
    });

    it.each([
      {},
      { name: null },
      { name: '   ' },
      { name: 'A\nB' },
      { name: 'a'.repeat(101) },
      { description: 7 },
      { description: 'a'.repeat(5001) },
      { description: 'null \0 character' },
      { description: '\ud800' },
      { visibility: 'SECRET' },
      { visibility: null },
      { status: 'ARCHIVED' },
      { status: null },
      { startDate: '2026-02-30' },
      { dueDate: '2026-02-01T00:00:00Z' },
      { dueDate: '' },
      { startDate: '0000-01-01' },
      { startDate: '2026-02-02', dueDate: '2026-02-01' },
      { archivedAt: null },
      { access: 'FULL' },
      { organizationId: randomUUID() },
    ])('rejects %j', async (fields) => {
      const organizationId = await insertOrganizationFor(app, ana);
      const body =
        Object.keys(fields).length === 0 ? {} : { name: 'Apollo', ...fields };
      expectError(await create(organizationId, body), 400, 'VALIDATION_ERROR');
      expect(await dataSource.query('SELECT 1 FROM "projects"')).toEqual([]);
    });

    it('accepts the longest texts, and null where there can be nothing', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const body = { name: '🚀a'.repeat(50), description: '🚀'.repeat(5000) };
      const response = await create(organizationId, body).expect(201);
      expect(response.body).toMatchObject(body);
      await create(organizationId, {
        name: 'Apollo',
        description: null,
        startDate: null,
        dueDate: null,
      }).expect(201);
    });

    it('is not for a member', async () => {
      const organizationId = await insertOrganizationFor(app, ana, 'MEMBER');
      expectError(
        await create(organizationId, { name: 'Apollo' }),
        403,
        'INSUFFICIENT_ROLE',
      );
    });

    it('saves nothing if the role is lost while waiting', async () => {
      const organizationId = await insertOrganizationFor(
        app,
        ana,
        'PROJECT_MANAGER',
      );
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [`UPDATE "organization_memberships" SET "role" = 'MEMBER'`],
        () => create(organizationId, { name: 'Apollo' }),
      );
      expectError(response, 403, 'INSUFFICIENT_ROLE');
      expect(await dataSource.query('SELECT 1 FROM "projects"')).toEqual([]);
    });

    it('is dated after what was created while it waited', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `INSERT INTO "projects" ("organization_id", "created_by_user_id",
             "name", "visibility", "status", "created_at")
           VALUES ('${organizationId}', '${ana.id}', 'Earlier', 'PUBLIC',
             'PLANNED', clock_timestamp())`,
        ],
        () => create(organizationId, { name: 'Later' }),
      );
      expect(response?.status).toBe(201);

      const { body } = (await client
        .get(`/organizations/${organizationId}/projects`, ana.token)
        .expect(200)) as { body: Page<ProjectBody> };
      expect(body.items.map(({ name }) => name)).toEqual(['Earlier', 'Later']);
    });

    it('is limited to 60 per hour and user', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const eva = await registerUser(client, 'eva');
      await insertMembership(app, organizationId, eva.id, 'ADMIN');
      for (let created = 0; created < 60; created += 1) {
        await create(organizationId, { name: 'Apollo' }).expect(201);
      }
      await create(organizationId, { name: 'Apollo' }).expect(429);
      await create(organizationId, { name: 'Apollo' }, eva).expect(201);
    });
  });

  describe('Changes', () => {
    it('saves only the fields that are sent, and records which ones', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD', {
        startDate: '2026-01-10',
      });
      const before = await read(ids);

      const response = await patch(ids, {
        name: ' Artemis ',
        status: 'COMPLETED',
        dueDate: '2026-02-10',
      }).expect(200);

      expect(response.body).toEqual({
        ...before,
        name: 'Artemis',
        status: 'COMPLETED',
        dueDate: '2026-02-10',
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(readBody(response).updatedAt).not.toBe(before.updatedAt);
      expect(await read(ids)).toEqual(response.body);
      expect(await readActivity()).toEqual([
        activityOf(ids, 'project.updated', {
          fields: ['name', 'status', 'dueDate'],
        }),
      ]);

      // Completed is not archived. And `null` clears a field.
      const cleared = await patch(ids, {
        description: 'Text',
        startDate: null,
        dueDate: null,
      }).expect(200);
      expect(cleared.body).toMatchObject({
        name: 'Artemis',
        description: 'Text',
        startDate: null,
        dueDate: null,
      });
      expect(
        readBody(await patch(ids, { description: null }).expect(200)),
      ).toMatchObject({ description: null });
    });

    it('records nothing if nothing changes', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD', {
        startDate: '2026-01-10',
      });
      const before = await read(ids);
      const { name, description, visibility, status, startDate, dueDate } =
        before;
      for (const body of [
        {},
        // Also the visibility, which a lead cannot change.
        { name, description, visibility, status, startDate, dueDate },
      ]) {
        const response = await patch(ids, body).expect(200);
        expect(response.body).toEqual(before);
      }
      expect(await read(ids)).toEqual(before);
      expect(await readActivity()).toEqual([]);
    });

    it('rejects null or anything unknown in the fields that need a value', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      for (const body of [
        { name: null },
        { visibility: null },
        { status: null },
        { archivedAt: null },
        { description: 'a'.repeat(5001) },
        { startDate: '2026-02-29' },
      ]) {
        expectError(await patch(ids, body), 400, 'VALIDATION_ERROR');
      }
    });

    it('compares the dates also with the saved one', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD', {
        startDate: '2026-01-10',
        dueDate: '2026-01-20',
      });
      const before = await read(ids);
      for (const body of [
        { dueDate: '2026-01-09' },
        { startDate: '2026-01-21' },
        { name: 'Artemis', startDate: '2026-03-02', dueDate: '2026-03-01' },
      ]) {
        const response = await patch(ids, body);
        expectError(response, 400, 'VALIDATION_ERROR');
        expect(response.body).toMatchObject({
          details: [{ field: 'dueDate' }],
        });
      }
      expect(await read(ids)).toEqual(before);

      await patch(ids, {
        startDate: '2026-03-01',
        dueDate: '2026-03-01',
      }).expect(200);
      await patch(ids, { startDate: null }).expect(200);
      await patch(ids, { dueDate: '2020-01-01' }).expect(200);
    });

    it('lets only owners and admins change the visibility', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const lead = await registerUser(client, 'lead');
      await insertMembership(app, ids.organizationId, lead.id, 'MEMBER');
      await insertProjectMembership(
        app,
        ids.organizationId,
        ids.projectId,
        lead.id,
        'LEAD',
      );
      const before = await read(ids);

      for (const body of [
        { visibility: 'PUBLIC' },
        { name: 'Artemis', visibility: 'PUBLIC' },
        // The access is decided before the dates.
        {
          visibility: 'PUBLIC',
          startDate: '2026-02-02',
          dueDate: '2026-02-01',
        },
      ]) {
        expectError(
          await patch(ids, body, lead),
          403,
          'INSUFFICIENT_PROJECT_ROLE',
        );
      }
      expect(await read(ids)).toEqual(before);
      expect(await readActivity()).toEqual([]);

      const response = await patch(ids, { visibility: 'PUBLIC' }).expect(200);
      expect(response.body).toMatchObject({ visibility: 'PUBLIC' });
      await patch(ids, { name: 'Artemis', visibility: 'PRIVATE' }).expect(200);
      expect(await readActivity()).toEqual([
        activityOf(ids, 'project.visibility_changed', {
          from: 'PRIVATE',
          to: 'PUBLIC',
        }),
        activityOf(ids, 'project.updated', { fields: ['name'] }),
        activityOf(ids, 'project.visibility_changed', {
          from: 'PUBLIC',
          to: 'PRIVATE',
        }),
      ]);
    });

    it('lets a lead send the visibility that it already has with other changes', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const before = await read(ids);

      const response = await patch(ids, {
        name: 'Artemis',
        description: 'To the Moon',
        visibility: before.visibility,
      }).expect(200);

      expect(response.body).toEqual({
        ...before,
        name: 'Artemis',
        description: 'To the Moon',
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(await read(ids)).toEqual(response.body);
      expect(await readActivity()).toEqual([
        activityOf(ids, 'project.updated', { fields: ['name', 'description'] }),
      ]);
    });

    it('keeps the changes of two people who change different fields at once', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [],
        () => patch(ids, { name: 'Artemis' }),
        () => patch(ids, { description: 'To the Moon' }),
      );
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      expect(await read(ids)).toMatchObject({
        name: 'Artemis',
        description: 'To the Moon',
      });
    });

    it('checks the dates with what was saved while waiting', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [`UPDATE "projects" SET "due_date" = '2026-01-01'`],
        () => patch(ids, { startDate: '2026-01-02' }),
      );
      expectError(response, 400, 'VALIDATION_ERROR');
    });

    it('archives it, which leaves it read-only, and restores it', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const lead = await registerUser(client, 'lead');
      await insertMembership(app, ids.organizationId, lead.id, 'MEMBER');
      await insertProjectMembership(
        app,
        ids.organizationId,
        ids.projectId,
        lead.id,
        'LEAD',
      );
      const before = await read(ids);
      const updatedAt = expect.stringMatching(ISO_DATE) as unknown;

      expectError(await act(ids, 'restore'), 409, 'PROJECT_NOT_ARCHIVED');
      const archived = await act(ids, 'archive').expect(200);
      expect(archived.body).toEqual({
        ...before,
        archivedAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt,
      });
      expect(await read(ids)).toEqual(archived.body);
      expect(await read(ids, lead)).toMatchObject({ access: 'LEAD' });

      expectError(await patch(ids, { name: 'B' }), 409, 'PROJECT_ARCHIVED');
      expectError(await act(ids, 'archive'), 409, 'PROJECT_ARCHIVED');
      expectError(
        await act(ids, 'restore', lead),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );

      const restored = await act(ids, 'restore').expect(200);
      expect(restored.body).toEqual({ ...before, updatedAt });
      expect(await read(ids)).toEqual(restored.body);
      expect(await readActivity()).toEqual([
        activityOf(ids, 'project.archived'),
        activityOf(ids, 'project.restored'),
      ]);
    });

    it.each([
      ['archive', false, 'PROJECT_ARCHIVED'],
      ['restore', true, 'PROJECT_NOT_ARCHIVED'],
    ] as const)(
      'does %s only once if it is asked twice',
      async (action, archived, code) => {
        const ids = await insertProjectFor(app, ana, 'FULL', { archived });
        const responses = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [],
          () => act(ids, action),
          () => act(ids, action),
        );
        expect(responses.map(({ status }) => status).sort()).toEqual([
          200, 409,
        ]);
        expect(
          responses.find(({ status }) => status === 409)?.body,
        ).toMatchObject({ code });
        expect(await readActivity()).toHaveLength(1);
      },
    );

    it('does not touch other projects', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const other = {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      };
      const before = await read(other);
      await patch(ids, { name: 'Artemis', visibility: 'PUBLIC' }).expect(200);
      await act(ids, 'archive').expect(200);
      expect(await read(other)).toEqual(before);
      await act(other, 'archive').expect(200);
      await act(ids, 'restore').expect(200);
      expect((await read(other)).archivedAt).not.toBeNull();
    });
  });

  it('saves nothing if the activity cannot be recorded or the transaction fails', async () => {
    const ids = await insertProjectFor(app, ana, 'FULL');
    const archived = await insertProjectFor(app, ana, 'FULL', {
      archived: true,
    });
    const readAll = () =>
      Promise.all(
        ['projects', 'project_memberships', 'activity_logs'].map((table) =>
          dataSource.query<unknown[]>(`SELECT * FROM "${table}" ORDER BY 1, 2`),
        ),
      );
    const before = await readAll();
    const calls = [
      () => create(ids.organizationId, { name: 'New' }),
      () => patch(ids, { name: 'Artemis', visibility: 'PUBLIC' }),
      () => act(ids, 'archive'),
      () => act(archived, 'restore'),
    ];

    for (const call of calls) {
      failNextTransaction(app);
      await call().expect(500);
    }
    vi.spyOn(
      app.get(ActivityService, { strict: false }),
      'record',
    ).mockRejectedValue(new Error('activity failed'));
    for (const call of calls) {
      await call().expect(500);
    }

    expect(await readAll()).toEqual(before);
  });

  describe('Dates in another time zone', () => {
    const originalZone = nativeEnv['TZ'];

    afterEach(() => {
      if (originalZone === undefined) {
        delete nativeEnv['TZ'];
      } else {
        nativeEnv['TZ'] = originalZone;
      }
    });

    it.each([
      ['Pacific/Kiritimati', -14 * 60],
      ['Pacific/Pago_Pago', 11 * 60],
    ])('go in and out the same in %s', async (zone, offset) => {
      nativeEnv['TZ'] = zone;
      // Without this, the test would prove nothing.
      expect(new Date('2026-01-01T00:00:00Z').getTimezoneOffset()).toBe(offset);

      const organizationId = await insertOrganizationFor(app, ana);
      const dates = { startDate: '2024-02-29', dueDate: '2026-12-31' };
      const created = await create(organizationId, {
        name: 'Apollo',
        ...dates,
      }).expect(201);
      expect(created.body).toMatchObject(dates);
      const ids = { organizationId, projectId: readBody(created).id };
      expect(await read(ids)).toMatchObject(dates);

      const changed = await patch(ids, { dueDate: '2024-03-01' }).expect(200);
      expect(changed.body).toMatchObject({
        startDate: '2024-02-29',
        dueDate: '2024-03-01',
      });
      expect(
        await dataSource.query(
          `SELECT "start_date"::text AS "start", "due_date"::text AS "due" FROM "projects"`,
        ),
      ).toEqual([{ start: '2024-02-29', due: '2024-03-01' }]);
      const { body } = (await client
        .get(`/organizations/${organizationId}/projects`, ana.token)
        .expect(200)) as { body: Page<ProjectBody> };
      expect(body.items).toEqual([changed.body]);
    });
  });

  describe('Listing', () => {
    async function list(
      organizationId: string,
      query = '',
      { token } = ana,
    ): Promise<Page<ProjectBody>> {
      const response = await client
        .get(`/organizations/${organizationId}/projects${query}`, token)
        .expect(200);
      return response.body as Page<ProjectBody>;
    }

    const names = ({ items }: Page<ProjectBody>) =>
      items.map(({ name }) => name);

    it('has only the ones that the person can open, each as it is', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const member = await registerUser(client, 'member');
      const manager = await registerUser(client, 'manager');
      await insertMembership(app, organizationId, member.id, 'MEMBER');
      await insertMembership(
        app,
        organizationId,
        manager.id,
        'PROJECT_MANAGER',
      );
      const ids: string[] = [];
      for (const archived of [false, true]) {
        for (const visibility of ['PUBLIC', 'PRIVATE'] as const) {
          for (const role of [null, 'LEAD', 'CONTRIBUTOR', 'VIEWER'] as const) {
            const id = await insertProject(app, organizationId, ana.id, {
              archived,
              visibility,
              name: `${visibility} ${role ?? 'NONE'}`,
            });
            ids.push(id);
            if (role !== null) {
              await insertProjectMembership(
                app,
                organizationId,
                id,
                member.id,
                role,
              );
            }
          }
        }
      }
      // Of the same person, in another organization.
      await insertProjectFor(app, member, 'LEAD', { visibility: 'PUBLIC' });

      for (const [user, visible] of [
        [ana, 16],
        [member, 14],
        [manager, 8],
      ] as const) {
        const opened: unknown[] = [];
        for (const projectId of ids) {
          const response = await client.get(
            pathOf({ organizationId, projectId }),
            user.token,
          );
          if (response.status === 200) {
            opened.push(response.body);
          } else {
            expectError(response, 404, 'PROJECT_NOT_FOUND');
          }
        }
        const active = await list(organizationId, '', user);
        const archived = await list(organizationId, '?archived=true', user);
        expect([...active.items, ...archived.items]).toEqual(opened);
        expect(opened).toHaveLength(visible);
        expect(active.items.every((item) => item.archivedAt === null)).toBe(
          true,
        );
        expect(archived.items.some((item) => item.archivedAt === null)).toBe(
          false,
        );
        expect(await list(organizationId, '?archived=false', user)).toEqual(
          active,
        );
      }
    });

    it('does not reveal in the pages that there are others', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const member = await registerUser(client, 'member');
      await insertMembership(app, organizationId, member.id, 'MEMBER');
      const insert = (
        name: string,
        visibility: 'PUBLIC' | 'PRIVATE',
        createdAt: string,
      ) =>
        insertProject(app, organizationId, ana.id, {
          name,
          visibility,
          createdAt,
        });
      for (const minute of [1, 2, 3, 4]) {
        await insert(`P${minute}`, 'PUBLIC', `2026-01-01 00:0${minute}:00Z`);
        await insert('Hidden', 'PRIVATE', `2026-01-01 00:0${minute}:30Z`);
      }

      const pages = await listPages(
        (query) => list(organizationId, query, member),
        2,
      );
      expect(pages.map((items) => items.map(({ name }) => name))).toEqual([
        ['P1', 'P2'],
        ['P3', 'P4'],
      ]);
      // The private ones that follow do not announce another page.
      expect(
        (await list(organizationId, '?limit=4', member)).nextCursor,
      ).toBeNull();
      expect(
        (await list(organizationId, '?limit=100', ana)).items,
      ).toHaveLength(8);
    });

    it('goes from the oldest to the newest without repeating or skipping', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      const insert = (name: string, createdAt: string) =>
        insertProject(app, organizationId, ana.id, { name, createdAt });
      await insert('last', '2026-01-02 00:00:00.000002Z');
      await insert('second', '2026-01-02 00:00:00.000001Z');
      await insert('first', '2026-01-01 00:00:00Z');
      for (const _ of [1, 2, 3]) {
        await insert('same', '2026-01-01 12:00:00Z');
      }
      const pages = await listPages((query) => list(organizationId, query), 1);
      expect(pages.flat().map(({ name }) => name)).toEqual([
        'first',
        'same',
        'same',
        'same',
        'second',
        'last',
      ]);
      expect(new Set(pages.flat().map(({ id }) => id)).size).toBe(6);
    });

    it.each([
      '?archived=yes',
      '?archived=',
      '?archived=1',
      '?archived=true&archived=true',
      '?limit=0',
      '?cursor=probe',
      '?unexpected=1',
    ])('rejects %s', async (query) => {
      const organizationId = await insertOrganizationFor(app, ana);
      expectError(
        await client.get(
          `/organizations/${organizationId}/projects${query}`,
          ana.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
    });

    it('does not make one query for each project', async () => {
      const organizationId = await insertOrganizationFor(app, ana);
      for (const name of ['A', 'B', 'C']) {
        await insertProject(app, organizationId, ana.id, { name });
      }
      const query = vi.spyOn(dataSource, 'query');
      expect(names(await list(organizationId))).toEqual(['A', 'B', 'C']);
      // The session, the organization and the listing.
      expect(query).toHaveBeenCalledTimes(3);
    });
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base = '/organizations/{organizationId}/projects';
    const ids = ['organizationId', 'projectId'];
    expect(describePath(document, base)).toEqual([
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
    expect(describePath(document, `${base}/{projectId}`)).toEqual([
      ['get', ids, ['200', '401', '404']],
      ['patch', ids, ['200', '400', '401', '403', '404', '409']],
    ]);
    for (const action of ['archive', 'restore']) {
      expect(describePath(document, `${base}/{projectId}/${action}`)).toEqual([
        ['post', ids, ['200', '401', '403', '404', '409']],
      ]);
    }
    expect(
      Object.keys(
        document.components.schemas['ProjectResponseDto']?.properties ?? {},
      ).sort(),
    ).toEqual([
      'access',
      'archivedAt',
      'createdAt',
      'description',
      'dueDate',
      'id',
      'name',
      'startDate',
      'status',
      'updatedAt',
      'visibility',
    ]);
  });
});
