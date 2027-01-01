import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { DashboardClient, setDatabaseClock } from './support/dashboard.js';
import { expectError } from './support/expect-error.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import {
  insertProject,
  insertProjectMembership,
  registerParticipant,
  type NewTestProject,
  type TestProjectIds,
} from './support/projects.js';
import {
  insertAssignment,
  insertTask,
  type NewTestTask,
} from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';

describe('My tasks', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let api: DashboardClient;
  let dataSource: DataSource;
  let ana: TestUser;
  let organizationId: string;
  let apollo: TestProjectIds;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    api = new DashboardClient(client);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganizationFor(app, ana);
    apollo = await addProject(organizationId);
  });

  afterEach(async () => {
    await app.close();
  });

  /** With Ana as a contributor. */
  async function addProject(
    organization: string,
    project?: NewTestProject,
  ): Promise<TestProjectIds> {
    const projectId = await insertProject(app, organization, ana.id, project);
    await insertProjectMembership(
      app,
      organization,
      projectId,
      ana.id,
      'CONTRIBUTOR',
    );
    return { organizationId: organization, projectId };
  }

  async function addTask(
    title: string,
    task: NewTestTask = {},
    { ids = apollo, assignee = ana } = {},
  ): Promise<string> {
    const taskId = await insertTask(app, ids, ana.id, { title, ...task });
    await insertAssignment(app, ids, taskId, assignee.id);
    return taskId;
  }

  async function titles(user = ana, organization = organizationId) {
    const { items } = await api.myTasks(organization, user);
    return items.map(({ title }) => title);
  }

  it('shows each task with its project', async () => {
    setDatabaseClock(app, '2026-03-10T12:00:00Z');
    const id = await addTask('Launch', {
      description: 'Not in the listing',
      status: 'IN_REVIEW',
      priority: 'HIGH',
      dueDate: '2026-03-09',
    });
    expect(await api.myTasks(organizationId, ana)).toEqual({
      items: [
        {
          id,
          title: 'Launch',
          status: 'IN_REVIEW',
          priority: 'HIGH',
          dueDate: '2026-03-09',
          overdue: true,
          project: { id: apollo.projectId, name: 'Apollo' },
        },
      ],
      nextCursor: null,
    });
  });

  it('is empty without assignments', async () => {
    await insertTask(app, apollo, ana.id);
    expect(await api.myTasks(organizationId, ana)).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('leaves out the done, the deleted and the ones of archived projects', async () => {
    const archived = await addProject(organizationId, { archived: true });
    await addTask('To do', { createdAt: '2026-01-01' });
    await addTask('In progress', {
      status: 'IN_PROGRESS',
      createdAt: '2026-01-02',
    });
    await addTask('Done', { status: 'DONE' });
    await addTask('Deleted', { deleted: true });
    await addTask('Archived', {}, { ids: archived });
    expect(await titles()).toEqual(['To do', 'In progress']);
  });

  it('has only the ones of whoever asks, in that organization', async () => {
    const eva = await registerParticipant(
      app,
      client,
      apollo,
      'eva',
      'CONTRIBUTOR',
    );
    await addTask('Of Ana');
    await addTask('Of Eva', {}, { assignee: eva });
    const shared = await addTask('Of both', { dueDate: '2026-01-01' });
    await insertAssignment(app, apollo, shared, eva.id);
    const otherId = await insertOrganizationFor(app, ana);
    await addTask('Elsewhere', {}, { ids: await addProject(otherId) });

    // Ana is an owner, but only her own count.
    expect(await titles()).toEqual(['Of both', 'Of Ana']);
    expect(await titles(eva)).toEqual(['Of both', 'Of Eva']);
    expect(await titles(ana, otherId)).toEqual(['Elsewhere']);
  });

  it('loses the ones that are unassigned, and all when leaving the project', async () => {
    const eva = await registerParticipant(
      app,
      client,
      apollo,
      'eva',
      'CONTRIBUTOR',
    );
    const first = await addTask('First', {}, { assignee: eva });
    await addTask('Second', {}, { assignee: eva });
    const path = `/organizations/${organizationId}/projects/${apollo.projectId}`;

    await client
      .delete(`${path}/tasks/${first}/assignees/${eva.id}`, ana.token)
      .expect(204);
    expect(await titles(eva)).toEqual(['Second']);

    await client.delete(`${path}/members/${eva.id}`, ana.token).expect(204);
    expect(await titles(eva)).toEqual([]);
  });

  it('is overdue only if it was due before today, in the time zone', async () => {
    // In Buenos Aires it is still the 9th.
    setDatabaseClock(app, '2026-03-10T02:00:00Z');
    for (const dueDate of [
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
      '2026-03-11',
      null,
    ]) {
      await addTask(`${dueDate}`, { dueDate });
    }
    for (const [query, overdue] of [
      ['', ['2026-03-08', '2026-03-09']],
      ['?timeZone=America/Argentina/Buenos_Aires', ['2026-03-08']],
    ] as const) {
      const { items } = await api.myTasks(organizationId, ana, query);
      expect(items).toHaveLength(5);
      expect(
        items.filter((item) => item.overdue).map(({ title }) => title),
        query,
      ).toEqual(overdue);
    }
  });

  describe('Order', () => {
    // Inserted in another order. C and D only differ in the microseconds, and
    // the same for the ones without date. The first and last possible days too.
    const TASKS: ReadonlyArray<[string, string | null, string]> = [
      ['A', '0001-01-01', '2026-01-09T00:00:00Z'],
      ['B', '2026-02-28', '2026-01-08T00:00:00Z'],
      ['C', '2026-03-01', '2026-01-02T00:00:00.000001Z'],
      ['D', '2026-03-01', '2026-01-02T00:00:00.000002Z'],
      ['E', '2026-03-01', '2026-01-03T00:00:00Z'],
      ['F', '9999-12-31', '2026-01-01T00:00:00Z'],
      ['G', null, '2025-01-01T00:00:00.000001Z'],
      ['H', null, '2025-01-01T00:00:00.000002Z'],
      ['I', null, '2026-01-01T00:00:00Z'],
    ];

    beforeEach(async () => {
      const artemis = await addProject(organizationId, { name: 'Artemis' });
      for (const [index, [title, dueDate, createdAt]] of [
        ...TASKS.entries(),
      ].reverse()) {
        await addTask(
          title,
          { dueDate, createdAt },
          { ids: index % 2 === 0 ? apollo : artemis },
        );
      }
    });

    it.each([1, 2, 3, 4, 6, 9])(
      'goes through pages of %i without repeating or skipping',
      async (limit) => {
        const pages = await listPages(
          (query) => api.myTasks(organizationId, ana, query),
          limit,
        );
        expect(pages.flat().map(({ title }) => title)).toEqual(
          TASKS.map(([title]) => title),
        );
        expect(pages).toHaveLength(Math.ceil(TASKS.length / limit));
      },
    );

    it('uses the id if the two dates are the same', async () => {
      await dataSource.query(
        `UPDATE "tasks" SET "due_date" = CASE WHEN "title" < 'E' THEN DATE '2026-01-01' END, "created_at" = '2026-01-01'`,
      );
      const rows = await dataSource.query<Array<{ id: string }>>(
        `SELECT "id" FROM "tasks" ORDER BY "title" >= 'E', "id"`,
      );
      const pages = await listPages(
        (query) => api.myTasks(organizationId, ana, query),
        1,
      );
      expect(pages.flat().map(({ id }) => id)).toEqual(
        rows.map(({ id }) => id),
      );
    });

    it('keeps the cursor if the time zone changes', async () => {
      const { nextCursor } = await api.myTasks(organizationId, ana, '?limit=2');
      const { items } = await api.myTasks(
        organizationId,
        ana,
        `?limit=2&timeZone=Asia/Tokyo&cursor=${nextCursor ?? ''}`,
      );
      expect(items.map(({ title }) => title)).toEqual(['C', 'D']);
    });

    it('does not accept the cursor of another listing', async () => {
      const { nextCursor } = await api.projects(
        organizationId,
        ana,
        '?limit=1',
      );
      expectError(
        await client.get(
          `/organizations/${organizationId}/my-tasks?cursor=${nextCursor ?? ''}`,
          ana.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
    });

    it('makes the same number of queries for any number of tasks', async () => {
      const query = vi.spyOn(dataSource, 'query');
      for (const limit of [1, 9]) {
        query.mockClear();
        const { items } = await api.myTasks(
          organizationId,
          ana,
          `?limit=${limit}`,
        );
        expect(items).toHaveLength(limit);
        // Session, access, clock and tasks.
        expect(query).toHaveBeenCalledTimes(4);
      }
    });
  });
});
