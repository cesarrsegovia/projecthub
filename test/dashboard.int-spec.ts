import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { OrganizationRole } from '../src/common/access/index.js';
import { DashboardRepository } from '../src/modules/dashboard/persistence/dashboard.repository.js';
import { ProjectAccessService } from '../src/modules/projects/index.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { DashboardClient, setDatabaseClock } from './support/dashboard.js';
import { expectError } from './support/expect-error.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
  insertOrganization,
  insertOrganizationFor,
  registerUser,
  type TestUser,
} from './support/organizations.js';
import { listPages } from './support/pages.js';
import {
  insertProject,
  insertProjectMembership,
  insertProjectTeam,
  type NewTestProject,
} from './support/projects.js';
import { insertTask, type NewTestTask } from './support/tasks.js';
import { insertTeam, insertTeamMembership } from './support/teams.js';
import { useTestEnv } from './support/test-env.js';

const NO_TASKS = { pending: 0, overdue: 0, completed: 0 };
const ROUTES = ['dashboard', 'dashboard/projects', 'my-tasks'] as const;
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

describe('Dashboard', () => {
  // The day does not depend on the time zone of the connection.
  useTestEnv({ PGOPTIONS: '-c TimeZone=Pacific/Kiritimati' });

  let app: INestApplication;
  let client: IdentityClient;
  let api: DashboardClient;
  let dataSource: DataSource;
  let ana: TestUser;
  let organizationId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    api = new DashboardClient(client);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    organizationId = await insertOrganizationFor(app, ana);
  });

  afterEach(async () => {
    await app.close();
  });

  async function join(
    name: string,
    role: OrganizationRole = 'MEMBER',
  ): Promise<TestUser> {
    const user = await registerUser(client, name);
    await insertMembership(app, organizationId, user.id, role);
    return user;
  }

  /** With as many pending tasks as `tasks` says, or with those ones. */
  async function addProject(
    project: NewTestProject,
    tasks: number | readonly NewTestTask[] = 0,
  ): Promise<string> {
    const projectId = await insertProject(app, organizationId, ana.id, project);
    const list =
      typeof tasks === 'number'
        ? Array.from({ length: tasks }, (): NewTestTask => ({}))
        : tasks;
    for (const task of list) {
      await insertTask(app, { organizationId, projectId }, ana.id, task);
    }
    return projectId;
  }

  async function setStatus(projectId: string, status: string): Promise<void> {
    await dataSource.query(
      `UPDATE "projects" SET "status" = $2 WHERE "id" = $1`,
      [projectId, status],
    );
  }

  describe('Visibility', () => {
    it('counts for each person only the projects that they can see', async () => {
      // Each one adds another digit to the tasks that are counted.
      const publicId = await addProject(
        { name: 'Public', visibility: 'PUBLIC', createdAt: '2026-01-01' },
        1,
      );
      const privateId = await addProject(
        { name: 'Private', createdAt: '2026-01-02' },
        2,
      );
      const teamProjectId = await addProject(
        { name: 'Of the team', createdAt: '2026-01-03' },
        4,
      );
      const archivedTeamProjectId = await addProject(
        { name: 'Of the archived team', createdAt: '2026-01-04' },
        8,
      );
      const admin = await join('admin', 'ADMIN');
      const manager = await join('manager', 'PROJECT_MANAGER');
      const outsider = await join('outsider');
      const viewer = await join('viewer');
      const teammate = await join('teammate');
      const formerTeammate = await join('former');
      await insertProjectMembership(
        app,
        organizationId,
        privateId,
        viewer.id,
        'VIEWER',
      );
      const teamId = await insertTeam(app, organizationId, ana.id);
      await insertTeamMembership(app, organizationId, teamId, teammate.id);
      await insertProjectTeam(app, organizationId, teamProjectId, teamId);
      // The same project through two teams is counted once.
      const secondTeamId = await insertTeam(app, organizationId, ana.id, {
        name: 'Frontend',
      });
      await insertTeamMembership(
        app,
        organizationId,
        secondTeamId,
        teammate.id,
      );
      await insertProjectTeam(app, organizationId, teamProjectId, secondTeamId);
      const archivedTeamId = await insertTeam(app, organizationId, ana.id, {
        name: 'Former',
        archived: true,
      });
      await insertTeamMembership(
        app,
        organizationId,
        archivedTeamId,
        formerTeammate.id,
      );
      await insertProjectTeam(
        app,
        organizationId,
        archivedTeamProjectId,
        archivedTeamId,
      );

      const everything = [
        'Public',
        'Private',
        'Of the team',
        'Of the archived team',
      ];
      for (const [who, user, names, pending] of [
        ['owner', ana, everything, 15],
        ['admin', admin, everything, 15],
        ['project manager', manager, ['Public'], 1],
        ['participant', viewer, ['Public', 'Private'], 3],
        ['through a team', teammate, ['Public', 'Of the team'], 5],
        ['archived team', formerTeammate, ['Public'], 1],
        ['only the public one', outsider, ['Public'], 1],
      ] as const) {
        const { today: _today, ...totals } = await api.dashboard(
          organizationId,
          user,
        );
        expect(totals, who).toEqual({
          projects: {
            total: names.length,
            planned: names.length,
            active: 0,
            completed: 0,
          },
          tasks: { pending, overdue: 0, completed: 0 },
        });
        const { items } = await api.projects(organizationId, user);
        expect(
          items.map(({ name }) => name),
          who,
        ).toEqual(names);
      }

      // Without the public one, nothing says that there are others.
      await dataSource.query(
        `UPDATE "projects" SET "archived_at" = now() WHERE "id" = $1`,
        [publicId],
      );
      expect(await api.dashboard(organizationId, outsider)).toMatchObject({
        projects: { total: 0, planned: 0, active: 0, completed: 0 },
        tasks: NO_TASKS,
      });
      expect(await api.projects(organizationId, outsider)).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it('has for the totals the same projects as the listing', async () => {
      await addProject({ visibility: 'PUBLIC' });
      await addProject({ visibility: 'PUBLIC', archived: true });
      await addProject({});
      const eva = await join('eva');
      const access = app.get(ProjectAccessService, { strict: false });
      for (const [userId, role] of [
        [ana.id, 'OWNER'],
        [eva.id, 'MEMBER'],
      ] as const) {
        for (const archived of [true, false]) {
          const request = {
            organization: { organizationId, role },
            userId,
            archived,
          };
          const { items } = await access.list({
            ...request,
            page: { limit: 10 },
          });
          const all = await access.listAll(request);
          expect(all.map(({ id }) => id).sort()).toEqual(
            items.map(({ id }) => id).sort(),
          );
        }
      }
    });

    it('has nothing of another organization of the same person', async () => {
      await addProject({ name: 'Mine' }, 1);
      const otherId = await insertOrganizationFor(app, ana);
      const foreignId = await insertProject(app, otherId, ana.id, {
        name: 'Other',
        visibility: 'PUBLIC',
      });
      for (let task = 0; task < 3; task += 1) {
        await insertTask(
          app,
          { organizationId: otherId, projectId: foreignId },
          ana.id,
        );
      }

      for (const [id, name, pending] of [
        [organizationId, 'Mine', 1],
        [otherId, 'Other', 3],
      ] as const) {
        expect(await api.dashboard(id, ana)).toMatchObject({
          projects: { total: 1 },
          tasks: { pending },
        });
        expect((await api.projects(id, ana)).items).toMatchObject([
          { name, tasks: { pending } },
        ]);
      }
    });

    it('does not count the tasks of a project of another organization', async () => {
      const projectId = await addProject({}, 2);
      const otherId = await insertOrganizationFor(app, ana);
      const repository = app.get(DashboardRepository, { strict: false });
      const count = (id: string) =>
        repository.countTasksByProject(id, [projectId], '2026-03-10');

      expect(await count(otherId)).toEqual(new Map());
      expect(await count(organizationId)).toEqual(
        new Map([[projectId, { pending: 2, overdue: 0, completed: 0 }]]),
      );
    });

    it.each(ROUTES)('%s is only for active members', async (route) => {
      const eva = await registerUser(client, 'eva');
      const path = (id: string) => `/organizations/${id}/${route}`;
      const code = 'ORGANIZATION_NOT_FOUND';
      expectError(await client.get(path(organizationId), eva.token), 404, code);
      expectError(await client.get(path(randomUUID()), ana.token), 404, code);
      await insertMembership(app, organizationId, eva.id, 'MEMBER', 'REVOKED');
      expectError(await client.get(path(organizationId), eva.token), 404, code);
      await client.get(path(organizationId), 'x').expect(401);
    });

    it.each(ROUTES)('%s is available if it is archived', async (route) => {
      const archivedId = await insertOrganization(app, { archived: true });
      await insertMembership(app, archivedId, ana.id, 'MEMBER');
      await client
        .get(`/organizations/${archivedId}/${route}`, ana.token)
        .expect(200);
    });
  });

  describe('Numbers', () => {
    it('is all zero without projects', async () => {
      setDatabaseClock(app, '2026-03-10T12:00:00Z');
      expect(await api.dashboard(organizationId, ana)).toEqual({
        today: '2026-03-10',
        projects: { total: 0, planned: 0, active: 0, completed: 0 },
        tasks: NO_TASKS,
      });
      expect(await api.projects(organizationId, ana)).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it('leaves out the archived projects and the deleted tasks', async () => {
      await addProject({ archived: true }, 2);
      await addProject({}, [
        { status: 'TODO' },
        { status: 'TODO', deleted: true, dueDate: '2020-01-01' },
        { status: 'DONE', deleted: true },
      ]);
      expect(await api.dashboard(organizationId, ana)).toMatchObject({
        projects: { total: 1, planned: 1 },
        tasks: { pending: 1, overdue: 0, completed: 0 },
      });
    });

    it('counts by status and by due date, and adds up', async () => {
      setDatabaseClock(app, '2026-03-10T12:00:00Z');
      const first = await addProject(
        { name: 'First', dueDate: '2026-04-01', createdAt: '2026-01-01' },
        [
          { status: 'TODO', dueDate: '2026-03-09' },
          { status: 'IN_PROGRESS', dueDate: '2026-03-10' },
          { status: 'IN_REVIEW', dueDate: '2026-03-11' },
          { status: 'TODO' },
          { status: 'DONE', dueDate: '2026-03-09' },
        ],
      );
      const second = await addProject(
        { name: 'Second', createdAt: '2026-01-02' },
        [
          { status: 'IN_REVIEW', dueDate: '0001-01-01' },
          { status: 'IN_PROGRESS', dueDate: '9999-12-31' },
          { status: 'DONE' },
          { status: 'DONE' },
        ],
      );
      const third = await addProject({
        name: 'Third',
        createdAt: '2026-01-03',
      });
      await setStatus(second, 'ACTIVE');
      await setStatus(third, 'COMPLETED');

      const { items } = await api.projects(organizationId, ana);
      expect(items).toEqual([
        {
          id: first,
          name: 'First',
          status: 'PLANNED',
          dueDate: '2026-04-01',
          tasks: { pending: 4, overdue: 1, completed: 1 },
        },
        {
          id: second,
          name: 'Second',
          status: 'ACTIVE',
          dueDate: null,
          tasks: { pending: 2, overdue: 1, completed: 2 },
        },
        {
          id: third,
          name: 'Third',
          status: 'COMPLETED',
          dueDate: null,
          tasks: NO_TASKS,
        },
      ]);
      expect(await api.dashboard(organizationId, ana)).toEqual({
        today: '2026-03-10',
        projects: { total: 3, planned: 1, active: 1, completed: 1 },
        tasks: { pending: 6, overdue: 2, completed: 3 },
      });
    });

    it('goes through the pages without repeating or skipping', async () => {
      for (const [index, createdAt] of [
        '2026-01-02T00:00:00.000002Z',
        '2026-01-02T00:00:00.000001Z',
        '2026-01-01T00:00:00Z',
      ].entries()) {
        await addProject({ name: `${index}`, createdAt }, index + 1);
      }
      const pages = await listPages(
        (query) => api.projects(organizationId, ana, query),
        2,
      );
      expect(
        pages.map((page) =>
          page.map(({ name, tasks }) => [name, tasks.pending]),
        ),
      ).toEqual([
        [
          ['2', 3],
          ['1', 2],
        ],
        [['0', 1]],
      ]);
    });
  });

  describe('Today', () => {
    it('depends on the time zone, and is UTC by default', async () => {
      // In Buenos Aires it is still the 9th.
      setDatabaseClock(app, '2026-03-10T02:00:00Z');
      await addProject({}, [{ dueDate: '2026-03-09' }]);
      for (const [query, today, overdue] of [
        ['', '2026-03-10', 1],
        ['?timeZone=UTC', '2026-03-10', 1],
        ['?timeZone=America/Argentina/Buenos_Aires', '2026-03-09', 0],
        ['?timeZone=Pacific%2FKiritimati', '2026-03-10', 1],
      ] as const) {
        expect(
          await api.dashboard(organizationId, ana, query),
          query,
        ).toMatchObject({ today, tasks: { pending: 1, overdue } });
        expect(
          (await api.projects(organizationId, ana, query)).items,
          query,
        ).toMatchObject([{ tasks: { pending: 1, overdue } }]);
      }
    });

    it('comes from the clock of the database, not from the one of Node', async () => {
      const readDay = async () => {
        const [{ day }] = await dataSource.query<[{ day: string }]>(
          `SELECT (now() AT TIME ZONE 'UTC')::date AS "day"`,
        );
        return day;
      };
      const before = await readDay();
      await addProject({}, [{ dueDate: before }]);
      vi.useFakeTimers({
        toFake: ['Date'],
        now: Date.now() + 3 * DAY_IN_MILLISECONDS,
      });
      try {
        const { today } = await api.dashboard(organizationId, ana);
        // Two, in case midnight passes in the middle.
        expect([before, await readDay()]).toContain(today);
      } finally {
        vi.useRealTimers();
      }
    });

    it('is different at the same instant at both ends of the world', async () => {
      // 26 hours apart: there is never a moment when they share the day.
      const readToday = async (timeZone: string) =>
        (await api.dashboard(organizationId, ana, `?timeZone=${timeZone}`))
          .today;
      const [east, west] = await Promise.all([
        readToday('Pacific/Kiritimati'),
        readToday('Etc/GMT%2B12'),
      ]);
      expect(east > west).toBe(true);
    });

    it('accepts names that PostgreSQL may not have', async () => {
      for (const timeZone of ['America/Buenos_Aires', 'asia/calcutta', 'GB']) {
        for (const route of ROUTES) {
          await client
            .get(
              `/organizations/${organizationId}/${route}?timeZone=${timeZone}`,
              ana.token,
            )
            .expect(200);
        }
      }
    });

    it.each(
      ROUTES.flatMap((route) =>
        [
          'timeZone=',
          'timeZone=Mars/Olympus',
          'timeZone=%2B03:00',
          'timeZone=+03:00',
          'timeZone=-03:00',
          'timeZone=-3',
          'timeZone=BST',
          'timeZone=UTC%00',
          'timeZone=UTC&timeZone=UTC',
          'timeZone[]=UTC',
          'timeZone[a]=UTC',
          'timezone=UTC',
        ].map((query) => [route, query] as const),
      ),
    )('%s rejects ?%s', async (route, query) => {
      expectError(
        await client.get(
          `/organizations/${organizationId}/${route}?${query}`,
          ana.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
    });
  });

  it('makes the same number of queries for any number of projects', async () => {
    const eva = await join('eva');
    const query = vi.spyOn(dataSource, 'query');
    const countQueries = async (projects: number): Promise<number[]> => {
      const counts: number[] = [];
      for (const call of [
        async () => (await api.dashboard(organizationId, eva)).projects.total,
        async () => (await api.projects(organizationId, eva)).items.length,
      ]) {
        query.mockClear();
        expect(await call()).toBe(projects);
        counts.push(query.mock.calls.length);
      }
      return counts;
    };

    // Session, access, clock, teams, projects and tasks.
    expect(await countQueries(0)).toEqual([6, 6]);
    for (let project = 0; project < 5; project += 1) {
      await addProject({ visibility: 'PUBLIC' }, 2);
    }
    expect(await countQueries(5)).toEqual([6, 6]);
  });

  it('is documented', async () => {
    const document = await readApiDocument(client.server);
    const path = '/organizations/{organizationId}';
    expect(describePath(document, `${path}/dashboard`)).toEqual([
      ['get', ['organizationId', 'timeZone'], ['200', '400', '401', '404']],
    ]);
    expect(describePath(document, `${path}/dashboard/projects`)).toEqual([
      [
        'get',
        ['cursor', 'limit', 'organizationId', 'timeZone'],
        ['200', '400', '401', '404'],
      ],
    ]);
    expect(describePath(document, `${path}/my-tasks`)).toEqual([
      [
        'get',
        ['cursor', 'limit', 'organizationId', 'timeZone'],
        ['200', '400', '401', '404'],
      ],
    ]);
  });
});
