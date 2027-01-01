import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import {
  ProjectParticipantsService,
  type ProjectAccessLevel,
} from '../src/modules/projects/index.js';
import { TaskAssignmentsRepository } from '../src/modules/tasks/persistence/task-assignments.repository.js';
import { readProjectActivity } from './support/activity.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { expectError } from './support/expect-error.js';
import { failNextTransaction } from './support/fail-transaction.js';
import { IdentityClient } from './support/identity-client.js';
import {
  insertMembership,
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
import { insertAssignment, insertTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_PROJECTS,
  LOCK_TASKS,
  LOCK_ORGANIZATIONS,
  sendWhileHolding,
  waitForLock,
} from './support/wait-for-lock.js';

interface PersonBody {
  userId: string;
  firstName: string;
  lastName: string;
}

interface TaskBody {
  id: string;
  createdBy: PersonBody;
  assignees: PersonBody[];
}

type Role = 'LEAD' | 'CONTRIBUTOR' | 'VIEWER';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LEVELS = ['FULL', 'LEAD', 'CONTRIBUTOR', 'VIEWER', 'READER'] as const;
const MAX_ASSIGNEES = 20;

describe('Task assignments', () => {
  useTestEnv();

  let app: INestApplication;
  let client: IdentityClient;
  let dataSource: DataSource;
  /** Admin of the organization, out of the project: full control. */
  let ana: TestUser;
  /** Contributor of the project. */
  let eva: TestUser;
  let ids: TestProjectIds;
  let taskId: string;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    client = new IdentityClient(app);
    dataSource = app.get(DataSource);
    ana = await registerUser(client, 'ana');
    ids = await insertProjectFor(app, ana, 'FULL');
    eva = await addParticipant('eva', 'CONTRIBUTOR');
    taskId = await insertTask(app, ids, ana.id);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  /** A member of the organization, with their name as first name. */
  async function addMember(name: string): Promise<TestUser> {
    const user = await registerUser(client, name);
    await insertMembership(app, ids.organizationId, user.id, 'MEMBER');
    await dataSource.query(
      `UPDATE "users" SET "first_name" = $2 WHERE "id" = $1`,
      [user.id, name],
    );
    return user;
  }

  async function addParticipant(name: string, role: Role): Promise<TestUser> {
    const user = await addMember(name);
    await participate(user, role);
    return user;
  }

  function participate(
    { id }: TestUser,
    role: Role,
    { organizationId, projectId } = ids,
  ): Promise<void> {
    return insertProjectMembership(app, organizationId, projectId, id, role);
  }

  /** Without registering them, which is slow: they cannot log in. */
  async function insertContributors(count: number): Promise<string[]> {
    const users = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
       SELECT 'person' || n || '@example.com', 'none', 'Person ' || n, 'García', 'ACTIVE'
       FROM generate_series(1, $1) n
       RETURNING "id"`,
      [count],
    );
    for (const { id } of users) {
      await insertMembership(app, ids.organizationId, id, 'MEMBER');
      await participate({ id, token: '' }, 'CONTRIBUTOR');
    }
    return users.map(({ id }) => id);
  }

  function projectPath({ organizationId, projectId } = ids): string {
    return `/organizations/${organizationId}/projects/${projectId}`;
  }

  interface Target {
    readonly task?: string;
    readonly actor?: TestUser;
    readonly of?: TestProjectIds;
  }

  function pathOf(
    userId: string,
    { task = taskId, of = ids }: Target = {},
  ): string {
    return `${projectPath(of)}/tasks/${task}/assignees/${userId}`;
  }

  function assign(userId: string, target: Target = {}): request.Test {
    const { token } = target.actor ?? ana;
    return client.put(pathOf(userId, target), undefined, token);
  }

  function unassign(userId: string, target: Target = {}): request.Test {
    return client.delete(pathOf(userId, target), (target.actor ?? ana).token);
  }

  function setRole(userId: string, role: Role): request.Test {
    return client.put(
      `${projectPath()}/members/${userId}`,
      { role },
      ana.token,
    );
  }

  function removeMember(userId: string): request.Test {
    return client.delete(`${projectPath()}/members/${userId}`, ana.token);
  }

  async function readTask(task = taskId): Promise<TaskBody> {
    const response = await client
      .get(`${projectPath()}/tasks/${task}`, ana.token)
      .expect(200);
    return response.body as TaskBody;
  }

  async function list(query = ''): Promise<Page<TaskBody>> {
    const response = await client
      .get(`${projectPath()}/tasks${query}`, ana.token)
      .expect(200);
    return response.body as Page<TaskBody>;
  }

  async function readBoard(): Promise<Array<Page<TaskBody>>> {
    const response = await client
      .get(`${projectPath()}/tasks/board`, ana.token)
      .expect(200);
    return (response.body as { columns: Array<Page<TaskBody>> }).columns;
  }

  function readAssignments(): Promise<
    Array<{ taskId: string; userId: string }>
  > {
    return dataSource.query(
      `SELECT "task_id" AS "taskId", "user_id" AS "userId"
       FROM "task_assignments" ORDER BY "assigned_at", "user_id"`,
    );
  }

  async function readRole(userId: string): Promise<string | undefined> {
    const [row] = await dataSource.query<Array<{ role: string }>>(
      `SELECT "role" FROM "project_memberships"
       WHERE "project_id" = $1 AND "user_id" = $2`,
      [ids.projectId, userId],
    );
    return row?.role;
  }

  function taskFact(action: string, userId: string, actor = ana) {
    return {
      ...ids,
      resourceId: taskId,
      resourceType: 'task',
      actorUserId: actor.id,
      action,
      metadata: { userId },
    };
  }

  function projectFact(action: string, metadata: object) {
    return {
      ...ids,
      resourceId: ids.projectId,
      resourceType: 'project',
      actorUserId: ana.id,
      action,
      metadata,
    };
  }

  function personOf({ id }: TestUser, firstName: string): PersonBody {
    return { userId: id, firstName, lastName: 'García' };
  }

  describe('Access', () => {
    const ALLOWED: readonly ProjectAccessLevel[] = [
      'FULL',
      'LEAD',
      'CONTRIBUTOR',
    ];

    it.each(LEVELS)('lets %s do what the matrix says', async (level) => {
      const actor = await registerUser(client, 'actor');
      const of = await insertProjectFor(app, actor, level);
      await insertMembership(app, of.organizationId, eva.id, 'MEMBER');
      await participate(eva, 'LEAD', of);
      const task = await insertTask(app, of, eva.id);
      const target = { task, actor, of };
      if (ALLOWED.includes(level)) {
        await assign(eva.id, target).expect(200);
        await unassign(eva.id, target).expect(204);
        return;
      }
      expectError(
        await assign(eva.id, target),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      expect(await readAssignments()).toEqual([]);
      await insertAssignment(app, of, task, eva.id);
      expectError(
        await unassign(eva.id, target),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      expect(await readAssignments()).toHaveLength(1);
    });

    it('answers the errors of the project, the task and the person in that order', async () => {
      const outsider = await addMember('outsider');
      const viewer = await addParticipant('viewer', 'VIEWER');
      const deleted = await insertTask(app, ids, ana.id, { deleted: true });
      const sibling = {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      };
      const ofSibling = await insertTask(app, sibling, ana.id);
      const unknown = randomUUID();

      for (const call of [assign, unassign]) {
        for (const task of [unknown, 'probe', '%00', deleted, ofSibling]) {
          expectError(
            await call(unknown, { task, actor: outsider }),
            404,
            'PROJECT_NOT_FOUND',
          );
          expectError(
            await call(unknown, { task, actor: viewer }),
            403,
            'INSUFFICIENT_PROJECT_ROLE',
          );
          // Also with someone who could have it.
          for (const userId of [unknown, 'probe', eva.id]) {
            expectError(await call(userId, { task }), 404, 'TASK_NOT_FOUND');
          }
        }
      }
      expectError(await assign(unknown), 409, 'ASSIGNEE_NOT_ELIGIBLE');
      expectError(await unassign(unknown), 404, 'ASSIGNMENT_NOT_FOUND');

      await dataSource.query(`UPDATE "projects" SET "archived_at" = now()`);
      for (const call of [assign, unassign]) {
        expectError(
          await call(unknown, { task: unknown }),
          409,
          'PROJECT_ARCHIVED',
        );
      }
      await dataSource.query(
        `UPDATE "organizations" SET "archived_at" = now()`,
      );
      for (const call of [assign, unassign]) {
        expectError(await call(unknown), 409, 'ORGANIZATION_ARCHIVED');
      }
      expect(await readAssignments()).toEqual([]);
      expect(await readProjectActivity(dataSource)).toEqual([]);
    });
  });

  describe('Assigning', () => {
    it.each(['LEAD', 'CONTRIBUTOR'] as const)(
      'assigns a %s, only once, and records it',
      async (role) => {
        const leo = await addParticipant('leo', role);
        const before = await readTask();
        const response = await assign(leo.id, { actor: eva });
        expect(response.status, response.text).toBe(200);
        expect(response.body).toEqual({
          ...personOf(leo, 'leo'),
          assignedAt: expect.stringMatching(ISO_DATE) as unknown,
        });
        expect(
          await dataSource.query(
            `SELECT "project_id" AS "projectId",
               "assigned_by_user_id" AS "assignedBy" FROM "task_assignments"`,
          ),
        ).toEqual([{ projectId: ids.projectId, assignedBy: eva.id }]);

        // Not as the route has it, but as it is saved.
        const again = await assign(leo.id.toUpperCase()).expect(200);
        expect(again.body).toEqual(response.body);
        expect(await readAssignments()).toHaveLength(1);
        // It does not count as a change of the task.
        expect(await readTask()).toEqual({
          ...before,
          assignees: [personOf(leo, 'leo')],
        });
        expect(await readProjectActivity(dataSource)).toEqual([
          taskFact('task.assigned', leo.id, eva),
        ]);
      },
    );

    it('answers the same 409 for everyone who cannot have tasks', async () => {
      const viewer = await addParticipant('viewer', 'VIEWER');
      const member = await addMember('member');
      const revoked = await addParticipant('revoked', 'LEAD');
      await dataSource.query(
        `UPDATE "organization_memberships"
         SET "status" = 'REVOKED', "revoked_at" = now() WHERE "user_id" = $1`,
        [revoked.id],
      );
      const stranger = await registerUser(client, 'stranger');
      const elsewhere = await addMember('elsewhere');
      await participate(elsewhere, 'LEAD', {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      });

      for (const [who, userId] of Object.entries({
        viewer: viewer.id,
        // Full control, but not a participant.
        admin: ana.id,
        member: member.id,
        revoked: revoked.id,
        stranger: stranger.id,
        elsewhere: elsewhere.id,
        missing: randomUUID(),
        malformed: 'probe',
        'null character': '%00',
        'almost a UUID': `${eva.id}0`,
      })) {
        const response = await assign(userId);
        const { requestId, ...body } = response.body as Record<string, unknown>;
        expect(requestId).toEqual(expect.any(String));
        expect(body, who).toEqual({
          statusCode: 409,
          code: 'ASSIGNEE_NOT_ELIGIBLE',
          message: 'Only leads and contributors of the project can have tasks',
        });
      }
      expect(await readAssignments()).toEqual([]);
      expect(await readProjectActivity(dataSource)).toEqual([]);
    });

    it('accepts up to 20 people in each task', async () => {
      const people = await insertContributors(MAX_ASSIGNEES);
      for (const userId of people.slice(1)) {
        await insertAssignment(app, ids, taskId, userId);
      }
      await assign(people[0] ?? '').expect(200);
      expectError(await assign(eva.id), 409, 'TOO_MANY_ASSIGNEES');
      // The person goes before the limit, and who is already in is not one more.
      expectError(await assign(ana.id), 409, 'ASSIGNEE_NOT_ELIGIBLE');
      await assign(people[1] ?? '').expect(200);
      expect(await readAssignments()).toHaveLength(MAX_ASSIGNEES);
      // The others have their own limit.
      const task = await insertTask(app, ids, ana.id);
      await assign(eva.id, { task }).expect(200);

      await unassign(people[1] ?? '').expect(204);
      await assign(eva.id).expect(200);
    });
  });

  describe('Unassigning', () => {
    it('removes only that person from that task, and records it', async () => {
      const leo = await addParticipant('leo', 'LEAD');
      const other = await insertTask(app, ids, ana.id);
      await insertAssignment(app, ids, taskId, eva.id);
      await insertAssignment(app, ids, taskId, leo.id);
      await insertAssignment(app, ids, other, eva.id);

      const response = await unassign(eva.id.toUpperCase()).expect(204);
      expect(response.text).toBe('');
      expect(await readAssignments()).toEqual(
        expect.arrayContaining([
          { taskId, userId: leo.id },
          { taskId: other, userId: eva.id },
        ]),
      );
      expect(await readAssignments()).toHaveLength(2);

      for (const userId of [eva.id, ana.id, randomUUID(), 'probe', '%00']) {
        expectError(await unassign(userId), 404, 'ASSIGNMENT_NOT_FOUND');
      }
      expect(await readProjectActivity(dataSource)).toEqual([
        taskFact('task.unassigned', eva.id),
      ]);
    });
  });

  describe('In the tasks', () => {
    it('shows the assignees in every response, in the order of assignment', async () => {
      const created = await client
        .post(`${projectPath()}/tasks`, { title: 'New' }, ana.token)
        .expect(201);
      expect(created.body).toMatchObject({ assignees: [] });

      const leo = await addParticipant('leo', 'LEAD');
      const zoe = await addParticipant('zoe', 'CONTRIBUTOR');
      for (const user of [zoe, eva, leo]) {
        await assign(user.id).expect(200);
      }
      const assignees = [
        personOf(zoe, 'zoe'),
        personOf(eva, 'eva'),
        personOf(leo, 'leo'),
      ];

      expect((await readTask()).assignees).toEqual(assignees);
      for (const body of [{}, { title: 'Landing' }, { status: 'DONE' }]) {
        const changed = await client
          .patch(`${projectPath()}/tasks/${taskId}`, body, ana.token)
          .expect(200);
        expect(changed.body).toMatchObject({ assignees });
      }
      const find = (items: TaskBody[]) => items.find(({ id }) => id === taskId);
      expect(find((await list()).items)?.assignees).toEqual(assignees);
      const onBoard = (await readBoard()).flatMap(({ items }) => items);
      expect(find(onBoard)?.assignees).toEqual(assignees);
    });

    it('filters the listing by assignee, together with the other filters', async () => {
      const leo = await addParticipant('leo', 'LEAD');
      const mine: string[] = [];
      for (const [status, priority] of [
        ['TODO', 'URGENT'],
        ['TODO', 'LOW'],
        ['DONE', 'LOW'],
      ] as const) {
        const id = await insertTask(app, ids, ana.id, { status, priority });
        await insertAssignment(app, ids, id, eva.id);
        mine.push(id);
      }
      await insertAssignment(app, ids, mine[0] ?? '', leo.id);
      await insertAssignment(app, ids, taskId, leo.id);

      const idsOf = async (query: string) =>
        (await list(query)).items.map(({ id }) => id);
      const ofEva = `assigneeId=${eva.id}`;
      const pages = await listPages((query) => list(`${query}&${ofEva}`), 1);
      expect(pages.map((items) => items.map(({ id }) => id))).toEqual(
        mine.map((id) => [id]),
      );
      expect(await idsOf(`?${ofEva}&priority=LOW`)).toEqual(mine.slice(1));
      expect(await idsOf(`?${ofEva}&status=DONE`)).toEqual(mine.slice(2));
      // The others that they have are shown too.
      const [first] = (await list(`?assigneeId=${leo.id.toUpperCase()}`)).items;
      expect(first?.assignees.map(({ userId }) => userId).sort()).toEqual(
        [eva.id, leo.id].sort(),
      );
      expect(await idsOf(`?assigneeId=${randomUUID()}`)).toEqual([]);
    });

    it.each(['', 'probe', '%00', `${randomUUID()}&assigneeId=${randomUUID()}`])(
      'rejects the filter assigneeId=%s',
      async (value) => {
        expectError(
          await client.get(
            `${projectPath()}/tasks?assigneeId=${value}`,
            ana.token,
          ),
          400,
          'VALIDATION_ERROR',
        );
      },
    );

    it('makes the same queries whatever the number of tasks and assignees', async () => {
      const count = async (read: () => Promise<unknown>) => {
        const query = vi.spyOn(dataSource, 'query');
        await read();
        const calls = query.mock.calls.length;
        query.mockRestore();
        return calls;
      };
      const before = [await count(list), await count(readBoard)];
      // The session, the organization, the project, the tasks and the people.
      expect(before).toEqual([5, 5]);

      const people = await insertContributors(4);
      for (const status of ['TODO', 'TODO', 'IN_REVIEW', 'DONE'] as const) {
        const id = await insertTask(app, ids, eva.id, { status });
        for (const userId of people) {
          await insertAssignment(app, ids, id, userId);
        }
      }
      expect([await count(list), await count(readBoard)]).toEqual(before);
      const { items } = await list();
      expect(items.map(({ assignees }) => assignees.length).sort()).toEqual([
        0, 4, 4, 4, 4,
      ]);
    });
  });

  describe('When someone withdraws from the project', () => {
    const WITHDRAWALS = [
      ['becomes a viewer', () => setRole(eva.id, 'VIEWER'), 200],
      ['is removed', () => removeMember(eva.id), 204],
    ] as const;

    it.each(WITHDRAWALS)(
      'deletes all their assignments in it, and no others: %s',
      async (what, withdraw, status) => {
        const leo = await addParticipant('leo', 'LEAD');
        const deleted = await insertTask(app, ids, ana.id, { deleted: true });
        const sibling = {
          ...ids,
          projectId: await insertProject(app, ids.organizationId, ana.id),
        };
        await participate(eva, 'CONTRIBUTOR', sibling);
        const ofSibling = await insertTask(app, sibling, ana.id);
        await insertAssignment(app, ids, taskId, eva.id);
        await insertAssignment(app, ids, deleted, eva.id);
        await insertAssignment(app, ids, taskId, leo.id);
        await insertAssignment(app, sibling, ofSibling, eva.id);

        const response = await withdraw();
        expect(response.status, response.text).toBe(status);

        const left = await readAssignments();
        expect(left).toHaveLength(2);
        expect(left).toEqual(
          expect.arrayContaining([
            { taskId, userId: leo.id },
            { taskId: ofSibling, userId: eva.id },
          ]),
        );
        expect(await readProjectActivity(dataSource)).toEqual([
          projectFact('project.member_tasks_unassigned', {
            userId: eva.id,
            count: 2,
          }),
          what === 'is removed'
            ? projectFact('project.member_removed', { userId: eva.id })
            : projectFact('project.member_role_changed', {
                userId: eva.id,
                from: 'CONTRIBUTOR',
                to: 'VIEWER',
              }),
        ]);
      },
    );

    it('records nothing about tasks if they had none', async () => {
      await setRole(eva.id, 'VIEWER').expect(200);
      await removeMember(eva.id).expect(204);
      expect(await readProjectActivity(dataSource)).toEqual([
        projectFact('project.member_role_changed', {
          userId: eva.id,
          from: 'CONTRIBUTOR',
          to: 'VIEWER',
        }),
        projectFact('project.member_removed', { userId: eva.id }),
      ]);
    });

    it('keeps their assignments between lead and contributor', async () => {
      await insertAssignment(app, ids, taskId, eva.id);
      await setRole(eva.id, 'LEAD').expect(200);
      await setRole(eva.id, 'CONTRIBUTOR').expect(200);
      expect(await readAssignments()).toEqual([{ taskId, userId: eva.id }]);
    });

    it.each(WITHDRAWALS)(
      'keeps the person and the assignments if something fails: %s',
      async (_what, withdraw) => {
        await insertAssignment(app, ids, taskId, eva.id);
        vi.spyOn(
          app.get(TaskAssignmentsRepository, { strict: false }),
          'removeAllOf',
        ).mockRejectedValueOnce(new Error('the deletion failed'));
        await withdraw().expect(500);
        vi.spyOn(
          app.get(ActivityService, { strict: false }),
          'record',
        ).mockRejectedValueOnce(new Error('activity failed'));
        await withdraw().expect(500);
        failNextTransaction(app);
        await withdraw().expect(500);

        expect(await readRole(eva.id)).toBe('CONTRIBUTOR');
        expect(await readAssignments()).toEqual([{ taskId, userId: eva.id }]);
        expect(await readProjectActivity(dataSource)).toEqual([]);
      },
    );
  });

  it('saves nothing if the activity cannot be recorded or the transaction fails', async () => {
    const leo = await addParticipant('leo', 'LEAD');
    await insertAssignment(app, ids, taskId, eva.id);
    const calls = [() => assign(leo.id), () => unassign(eva.id)];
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
    expect(await readAssignments()).toEqual([{ taskId, userId: eva.id }]);
    expect(await readProjectActivity(dataSource)).toEqual([]);
  });

  describe('At once', () => {
    const WITHDRAWALS = [
      ['becomes a viewer', () => setRole(eva.id, 'VIEWER'), 200, 'VIEWER'],
      ['is removed', () => removeMember(eva.id), 204, undefined],
    ] as const;

    it.each(WITHDRAWALS)(
      'assigns nothing to who first %s',
      async (_what, withdraw, status, role) => {
        const [withdrawn, late] = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [],
          withdraw,
          () => assign(eva.id),
        );
        expect(withdrawn?.status, withdrawn?.text).toBe(status);
        expectError(late, 409, 'ASSIGNEE_NOT_ELIGIBLE');
        expect(await readRole(eva.id)).toBe(role);
        expect(await readAssignments()).toEqual([]);
      },
    );

    it.each(WITHDRAWALS)(
      'leaves no assignment of who %s while they are being assigned',
      async (_what, withdraw, status, role) => {
        const assignments = app.get(TaskAssignmentsRepository, {
          strict: false,
        });
        const insert = assignments.insert.bind(assignments);
        let withdrawn: Promise<request.Response> | undefined;
        vi.spyOn(assignments, 'insert').mockImplementationOnce(
          async (...args) => {
            // The assignment is decided, but not saved yet.
            withdrawn = withdraw().then((response) => response);
            await waitForLock(dataSource);
            return insert(...args);
          },
        );
        const response = await assign(eva.id);
        expect(response.status, response.text).toBe(200);
        expect((await withdrawn)?.status).toBe(status);
        expect(await readRole(eva.id)).toBe(role);
        expect(await readAssignments()).toEqual([]);
      },
    );

    it('assigns nothing to who leaves the organization while it waits', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_ORGANIZATIONS,
        [
          `UPDATE "organization_memberships" SET "status" = 'REVOKED',
             "revoked_at" = now() WHERE "user_id" = '${eva.id}'`,
        ],
        () => assign(eva.id),
      );
      expectError(response, 409, 'ASSIGNEE_NOT_ELIGIBLE');
      expect(await readAssignments()).toEqual([]);
    });

    it('does not go over the limit', async () => {
      const people = await insertContributors(MAX_ASSIGNEES);
      for (const userId of people.slice(1)) {
        await insertAssignment(app, ids, taskId, userId);
      }
      const assignments = app.get(TaskAssignmentsRepository, { strict: false });
      const insert = assignments.insert.bind(assignments);
      let second: Promise<request.Response> | undefined;
      vi.spyOn(assignments, 'insert').mockImplementationOnce(
        async (...args) => {
          // The first one has already counted.
          second = assign(eva.id).then((response) => response);
          await waitForLock(dataSource);
          return insert(...args);
        },
      );
      const first = await assign(people[0] ?? '');
      expect(first.status, first.text).toBe(200);
      expectError(await second, 409, 'TOO_MANY_ASSIGNEES');
      expect(await readAssignments()).toHaveLength(MAX_ASSIGNEES);
    });

    it('assigns and unassigns the same person only once', async () => {
      const twice = (call: () => request.Test) =>
        sendWhileHolding(dataSource, LOCK_TASKS, [], call, call);
      const assigned = await twice(() => assign(eva.id));
      expect(assigned.map(({ status }) => status)).toEqual([200, 200]);
      expect(assigned[1]?.body).toEqual(assigned[0]?.body);
      const unassigned = await twice(() => unassign(eva.id));
      expect(unassigned.map(({ status }) => status)).toEqual([204, 404]);
      expect(await readProjectActivity(dataSource)).toEqual([
        taskFact('task.assigned', eva.id),
        taskFact('task.unassigned', eva.id),
      ]);
    });

    it('does not assign a task that is deleted while it waits', async () => {
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [`UPDATE "tasks" SET "deleted_at" = now()`],
        () => assign(eva.id),
      );
      expectError(response, 404, 'TASK_NOT_FOUND');
      expect(await readAssignments()).toEqual([]);
    });

    it('dates the assignment after the wait, so that the order is right', async () => {
      const leo = await addParticipant('leo', 'LEAD');
      await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [
          `INSERT INTO "task_assignments" ("organization_id", "project_id",
             "task_id", "user_id", "assigned_by_user_id", "assigned_at")
           VALUES ('${ids.organizationId}', '${ids.projectId}', '${taskId}',
             '${leo.id}', '${ana.id}', clock_timestamp())`,
        ],
        () => assign(eva.id),
      );
      expect(
        (await readTask()).assignees.map(({ firstName }) => firstName),
      ).toEqual(['leo', 'eva']);
    });

    it('uses only the connection of the transaction', async () => {
      const transactions = app.get(TransactionRunner, { strict: false });
      const run = transactions.run.bind(transactions);
      const connections: number[] = [];
      vi.spyOn(transactions, 'run').mockImplementation((work) =>
        run(async (manager) => {
          // Any query outside `manager` creates its own query runner.
          const created = vi.spyOn(dataSource, 'createQueryRunner');
          try {
            return await work(manager);
          } finally {
            connections.push(created.mock.calls.length);
            created.mockRestore();
          }
        }),
      );
      await assign(eva.id).expect(200);
      await assign(eva.id).expect(200);
      await unassign(eva.id).expect(204);
      await assign(eva.id).expect(200);
      const path = `${projectPath()}/tasks`;
      await client.post(path, { title: 'New' }, ana.token).expect(201);
      for (const body of [{}, { title: 'Landing' }]) {
        await client.patch(`${path}/${taskId}`, body, ana.token).expect(200);
      }
      await setRole(eva.id, 'VIEWER').expect(200);
      await setRole(eva.id, 'LEAD').expect(200);
      await assign(eva.id).expect(200);
      await removeMember(eva.id).expect(204);
      expect(connections).toEqual(Array.from({ length: 11 }, () => 0));
    });
  });

  describe('ProjectParticipantsService.findTaskHolders()', () => {
    it('returns only who can have tasks in that project', async () => {
      const lead = await addParticipant('lead', 'LEAD');
      const viewer = await addParticipant('viewer', 'VIEWER');
      const find = (userIds: string[], { organizationId, projectId } = ids) =>
        app
          .get(ProjectParticipantsService, { strict: false })
          .findTaskHolders(organizationId, projectId, userIds);

      const found = await find([
        lead.id.toUpperCase(),
        eva.id,
        viewer.id,
        ana.id,
        'probe',
      ]);
      expect(found.sort()).toEqual([lead.id, eva.id].sort());
      expect(await find([eva.id])).toEqual([eva.id]);
      expect(await find([])).toEqual([]);
      expect(await find([eva.id], { ...ids, projectId: randomUUID() })).toEqual(
        [],
      );
    });
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const parameters = ['organizationId', 'projectId', 'taskId', 'userId'];
    expect(
      describePath(
        document,
        '/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/assignees/{userId}',
      ),
    ).toEqual([
      ['put', parameters, ['200', '401', '403', '404', '409']],
      ['delete', parameters, ['204', '401', '403', '404', '409']],
    ]);
    expect(
      Object.keys(
        document.components.schemas['TaskAssigneeResponseDto']?.properties ??
          {},
      ).sort(),
    ).toEqual(['assignedAt', 'firstName', 'lastName', 'userId']);
  });
});
