import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { TransactionRunner } from '../src/common/database/index.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import type { ProjectAccessLevel } from '../src/modules/projects/index.js';
import {
  TaskAccessService,
  type TaskAction,
} from '../src/modules/tasks/application/task-access.service.js';
import { describePath, readApiDocument } from './support/api-document.js';
import { captureError } from './support/capture-error.js';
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
import { insertTask, type NewTestTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';
import { sendWhileHolding, waitForLock } from './support/wait-for-lock.js';

interface TaskSummaryBody {
  id: string;
  projectId: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  completedAt: string | null;
  createdBy: { userId: string; firstName: string; lastName: string };
  createdAt: string;
  updatedAt: string;
}

interface TaskBody extends TaskSummaryBody {
  description: string | null;
}

interface ColumnBody extends Page<TaskSummaryBody> {
  status: string;
  total: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LOCK_TASKS = 'SELECT 1 FROM "tasks" FOR UPDATE';
const LOCK_PROJECTS = 'SELECT 1 FROM "projects" FOR UPDATE';
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const;
const PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const;
const LEVELS = ['FULL', 'LEAD', 'CONTRIBUTOR', 'VIEWER', 'READER'] as const;

function encode(text: string): string {
  return Buffer.from(text).toString('base64url');
}

describe('Tasks', () => {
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

  function pathOf(
    { organizationId, projectId }: TestProjectIds,
    taskId?: string,
  ): string {
    const path = `/organizations/${organizationId}/projects/${projectId}/tasks`;
    return taskId === undefined ? path : `${path}/${taskId}`;
  }

  function create(
    ids: TestProjectIds,
    body: object,
    { token } = ana,
  ): request.Test {
    return client.post(pathOf(ids), body, token);
  }

  function patch(
    ids: TestProjectIds,
    taskId: string,
    body: object,
    { token } = ana,
  ): request.Test {
    return client.patch(pathOf(ids, taskId), body, token);
  }

  function remove(
    ids: TestProjectIds,
    taskId: string,
    { token } = ana,
  ): request.Test {
    return client.delete(pathOf(ids, taskId), token);
  }

  function readBody(response: request.Response | undefined): TaskBody {
    return response?.body as TaskBody;
  }

  async function read(
    ids: TestProjectIds,
    taskId: string,
    { token } = ana,
  ): Promise<TaskBody> {
    return readBody(await client.get(pathOf(ids, taskId), token).expect(200));
  }

  async function list(
    ids: TestProjectIds,
    query = '',
    { token } = ana,
  ): Promise<Page<TaskSummaryBody>> {
    const response = await client
      .get(`${pathOf(ids)}${query}`, token)
      .expect(200);
    return response.body as Page<TaskSummaryBody>;
  }

  async function readBoard(
    ids: TestProjectIds,
    { token } = ana,
  ): Promise<ColumnBody[]> {
    const response = await client.get(pathOf(ids, 'board'), token).expect(200);
    return (response.body as { columns: ColumnBody[] }).columns;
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
    taskId: string,
    action: string,
    metadata: object | null = null,
  ) {
    return {
      organizationId,
      projectId,
      resourceId: taskId,
      resourceType: 'task',
      actorUserId: ana.id,
      action,
      metadata,
    };
  }

  function readRows(): Promise<unknown[]> {
    return dataSource.query('SELECT * FROM "tasks" ORDER BY "id"');
  }

  /** Another participant of the same project. */
  async function addParticipant(
    { organizationId, projectId }: TestProjectIds,
    name: string,
    role: 'LEAD' | 'CONTRIBUTOR' | 'VIEWER',
  ): Promise<TestUser> {
    const user = await registerUser(client, name);
    await insertMembership(app, organizationId, user.id, 'MEMBER');
    await insertProjectMembership(
      app,
      organizationId,
      projectId,
      user.id,
      role,
    );
    return user;
  }

  describe('Access', () => {
    const allowed: Record<
      'read' | 'write' | 'remove',
      readonly ProjectAccessLevel[]
    > = {
      read: LEVELS,
      write: ['FULL', 'LEAD', 'CONTRIBUTOR'],
      remove: ['FULL', 'LEAD'],
    };

    it.each(LEVELS)(
      'lets %s do what the matrix says to a task of someone else',
      async (level) => {
        const user = await registerUser(client, 'user');
        const ids = await insertProjectFor(app, user, level);
        await insertMembership(app, ids.organizationId, ana.id, 'MEMBER');
        const taskId = await insertTask(app, ids, ana.id);
        const calls = [
          ['read', 200, () => client.get(pathOf(ids), user.token)],
          ['read', 200, () => client.get(pathOf(ids, 'board'), user.token)],
          ['read', 200, () => client.get(pathOf(ids, taskId), user.token)],
          ['write', 201, () => create(ids, { title: 'New' }, user)],
          ['write', 200, () => patch(ids, taskId, { title: 'B' }, user)],
          ['write', 200, () => patch(ids, taskId, { status: 'DONE' }, user)],
          ['remove', 204, () => remove(ids, taskId, user)],
        ] as const;

        for (const [kind, status, call] of calls) {
          const before = await readRows();
          const response = await call();
          if (allowed[kind].includes(level)) {
            expect(response.status, response.text).toBe(status);
          } else {
            expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
            expect(await readRows()).toEqual(before);
          }
        }
      },
    );

    it('answers the same 404 for every task that is not in the project', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL', {
        visibility: 'PUBLIC',
      });
      const sibling = {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      };
      const foreign = await insertProjectFor(app, ana, 'FULL');
      const member = await registerUser(client, 'member');
      await insertMembership(app, ids.organizationId, member.id, 'MEMBER');

      const taskIds = {
        missing: randomUUID(),
        deleted: await insertTask(app, ids, ana.id, { deleted: true }),
        // Private: `member` only sees the other project.
        'of another project': await insertTask(app, sibling, ana.id),
        'of another organization': await insertTask(app, foreign, ana.id),
        malformed: 'probe',
        'null character': '%00',
        'almost a UUID': `${randomUUID()}0`,
      };
      const before = await readRows();
      for (const [which, taskId] of Object.entries(taskIds)) {
        for (const response of [
          await client.get(pathOf(ids, taskId), ana.token),
          await client.get(pathOf(ids, taskId), member.token),
          await patch(ids, taskId, { title: 'Other' }),
          await remove(ids, taskId),
        ]) {
          const { requestId, ...body } = response.body as Record<
            string,
            unknown
          >;
          expect(requestId).toEqual(expect.any(String));
          expect(body, which).toEqual({
            statusCode: 404,
            code: 'TASK_NOT_FOUND',
            message: 'Task not found',
          });
        }
      }
      expect(await readRows()).toEqual(before);
      expect((await list(ids)).items).toEqual([]);
      expect(await readActivity()).toEqual([]);
    });

    it('answers the errors of the project before the ones of the task', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const viewer = await addParticipant(ids, 'viewer', 'VIEWER');
      const member = await registerUser(client, 'member');
      await insertMembership(app, ids.organizationId, member.id, 'MEMBER');

      for (const taskId of [randomUUID(), 'probe']) {
        expectError(
          await client.get(pathOf(ids, taskId), member.token),
          404,
          'PROJECT_NOT_FOUND',
        );
        for (const call of [
          (user: TestUser) => patch(ids, taskId, { title: 'B' }, user),
          (user: TestUser) => remove(ids, taskId, user),
        ]) {
          expectError(await call(member), 404, 'PROJECT_NOT_FOUND');
          expectError(await call(viewer), 403, 'INSUFFICIENT_PROJECT_ROLE');
        }
      }

      const taskId = await insertTask(app, ids, ana.id);
      await dataSource.query(`UPDATE "projects" SET "archived_at" = now()`);
      for (const id of [taskId, randomUUID()]) {
        expectError(
          await patch(ids, id, { title: 'B' }),
          409,
          'PROJECT_ARCHIVED',
        );
        expectError(await remove(ids, id), 409, 'PROJECT_ARCHIVED');
      }
      // It is still read.
      expect(await read(ids, taskId, viewer)).toMatchObject({ id: taskId });
      expect((await list(ids)).items).toHaveLength(1);
      expect((await readBoard(ids))[0]?.total).toBe(1);
    });
  });

  describe('Creation', () => {
    it('has defaults and records it', async () => {
      const ids = await insertProjectFor(app, ana, 'CONTRIBUTOR');
      const response = await create(ids, { title: '  Peña & Núñez  ' });
      expect(response.status, response.text).toBe(201);
      const body = readBody(response);
      expect(body).toEqual({
        id: expect.any(String) as unknown,
        projectId: ids.projectId,
        title: 'Peña & Núñez',
        description: null,
        status: 'TODO',
        priority: 'MEDIUM',
        dueDate: null,
        completedAt: null,
        createdBy: { userId: ana.id, firstName: 'Ana', lastName: 'García' },
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        // Equal until it is changed.
        updatedAt: body.createdAt,
      });
      expect(await read(ids, body.id)).toEqual(body);
      expect(await readActivity()).toEqual([
        activityOf(ids, body.id, 'task.created'),
      ]);
    });

    it('saves every field, with the longest texts', async () => {
      // The due date is not compared with the ones of the project.
      const ids = await insertProjectFor(app, ana, 'LEAD', {
        startDate: '2026-01-01',
        dueDate: '2026-02-01',
      });
      const fields = {
        title: '🚀a'.repeat(100),
        description: `First line\n\n${'🚀'.repeat(9988)}`,
        status: 'DONE',
        priority: 'URGENT',
        dueDate: '2024-02-29',
      };
      const body = readBody(await create(ids, fields).expect(201));
      expect(body).toMatchObject({ ...fields, completedAt: body.createdAt });
      expect(await read(ids, body.id)).toEqual(body);
    });

    it.each([
      {},
      { title: null },
      { title: '  ' },
      { title: 'A\nB' },
      { title: 'a'.repeat(201) },
      { description: 7 },
      { description: 'a'.repeat(10_001) },
      { description: 'null \0 character' },
      { description: '\ud800' },
      { status: 'ARCHIVED' },
      { status: null },
      { priority: 'CRITICAL' },
      { priority: null },
      { dueDate: '2026-02-30' },
      { dueDate: '2026-02-01T00:00:00Z' },
      { dueDate: '' },
      { completedAt: null },
      { projectId: randomUUID() },
      { createdAt: '2020-01-01T00:00:00Z' },
    ])('rejects %j, also when changing it', async (fields) => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const isEmpty = Object.keys(fields).length === 0;
      const body = isEmpty ? {} : { title: 'Launch', ...fields };
      expectError(await create(ids, body), 400, 'VALIDATION_ERROR');
      expect(await readRows()).toEqual([]);
      if (!isEmpty) {
        const taskId = await insertTask(app, ids, ana.id);
        const before = await readRows();
        expectError(await patch(ids, taskId, body), 400, 'VALIDATION_ERROR');
        expect(await readRows()).toEqual(before);
      }
    });

    it('is dated after the wait for the locks', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [
          `INSERT INTO "tasks" ("organization_id", "project_id",
             "created_by_user_id", "title", "status", "priority", "created_at")
           VALUES ('${ids.organizationId}', '${ids.projectId}', '${ana.id}',
             'Earlier', 'TODO', 'MEDIUM', clock_timestamp())`,
        ],
        () => create(ids, { title: 'Later' }),
      );
      expect(response?.status).toBe(201);
      const { items } = await list(ids);
      expect(items.map(({ title }) => title)).toEqual(['Earlier', 'Later']);
    });

    it('is limited to 300 per hour and user', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const eva = await addParticipant(ids, 'eva', 'CONTRIBUTOR');
      for (let batch = 0; batch < 30; batch += 1) {
        const responses = await Promise.all(
          Array.from({ length: 10 }, () => create(ids, { title: 'Launch' })),
        );
        expect(new Set(responses.map(({ status }) => status))).toEqual(
          new Set([201]),
        );
      }
      await create(ids, { title: 'Launch' }).expect(429);
      await create(ids, { title: 'Launch' }, eva).expect(201);
    });
  });

  describe('Changes', () => {
    it('saves only the fields that are sent, and records which ones', async () => {
      const ids = await insertProjectFor(app, ana, 'CONTRIBUTOR');
      const taskId = await insertTask(app, ids, ana.id, {
        description: 'Text',
        dueDate: '2026-01-10',
      });
      const other = await insertTask(app, ids, ana.id);
      const before = await read(ids, taskId);
      const otherBefore = await read(ids, other);

      const response = await patch(ids, taskId, {
        title: ' Landing ',
        priority: 'HIGH',
      }).expect(200);
      expect(response.body).toEqual({
        ...before,
        title: 'Landing',
        priority: 'HIGH',
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(readBody(response).updatedAt).not.toBe(before.updatedAt);
      expect(await read(ids, taskId)).toEqual(response.body);

      // `null` clears a field.
      const cleared = await patch(ids, taskId, {
        description: null,
        dueDate: null,
      }).expect(200);
      expect(cleared.body).toMatchObject({
        title: 'Landing',
        description: null,
        dueDate: null,
      });
      expect(await read(ids, other)).toEqual(otherBefore);
      expect(await readActivity()).toEqual([
        activityOf(ids, taskId, 'task.updated', {
          fields: ['title', 'priority'],
        }),
        activityOf(ids, taskId, 'task.updated', {
          fields: ['description', 'dueDate'],
        }),
      ]);
    });

    it('records the status apart from the other fields', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const taskId = await insertTask(app, ids, ana.id);
      await patch(ids, taskId, { status: 'IN_REVIEW' }).expect(200);
      await patch(ids, taskId, { status: 'DONE', title: 'B' }).expect(200);
      expect(await readActivity()).toEqual([
        activityOf(ids, taskId, 'task.status_changed', {
          from: 'TODO',
          to: 'IN_REVIEW',
        }),
        activityOf(ids, taskId, 'task.updated', { fields: ['title'] }),
        activityOf(ids, taskId, 'task.status_changed', {
          from: 'IN_REVIEW',
          to: 'DONE',
        }),
      ]);
    });

    it('records nothing if nothing changes', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const taskId = await insertTask(app, ids, ana.id, {
        status: 'DONE',
        dueDate: '2026-01-10',
      });
      const before = await read(ids, taskId);
      const { title, description, status, priority, dueDate } = before;
      for (const body of [
        {},
        { title, description, status, priority, dueDate },
      ]) {
        const response = await patch(ids, taskId, body).expect(200);
        expect(response.body).toEqual(before);
      }
      expect(await read(ids, taskId)).toEqual(before);
      expect(await readActivity()).toEqual([]);
    });

    it.each(
      STATUSES.flatMap((from) => STATUSES.map((to) => [from, to] as const)),
    )('keeps completedAt right from %s to %s', async (from, to) => {
      const ids = await insertProjectFor(app, ana, 'CONTRIBUTOR');
      const taskId = await insertTask(app, ids, ana.id, { status: from });
      if (from === 'DONE') {
        await dataSource.query(
          `UPDATE "tasks" SET "completed_at" = '2026-01-01T10:00:00Z'`,
        );
      }

      // With another field, so that the row is saved with any status.
      const body = readBody(
        await patch(ids, taskId, { status: to, title: 'B' }).expect(200),
      );

      expect(body.status).toBe(to);
      if (to !== 'DONE') {
        expect(body.completedAt).toBeNull();
      } else if (from === 'DONE') {
        expect(body.completedAt).toBe('2026-01-01T10:00:00.000Z');
      } else {
        // The time of the database, in the statement that saves it.
        expect(body.completedAt).toBe(body.updatedAt);
      }
      expect(await read(ids, taskId)).toEqual(body);
    });

    it('deletes it only logically, and only once', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const taskId = await insertTask(app, ids, ana.id);
      const other = await insertTask(app, ids, ana.id);

      const response = await remove(ids, taskId).expect(204);
      expect(response.text).toBe('');
      expectError(await remove(ids, taskId), 404, 'TASK_NOT_FOUND');

      expect(
        await dataSource.query(
          `SELECT "id", "deleted_at" = "updated_at" AS "dated" FROM "tasks"
           WHERE "deleted_at" IS NOT NULL`,
        ),
      ).toEqual([{ id: taskId, dated: true }]);
      expect((await list(ids)).items.map(({ id }) => id)).toEqual([other]);
      expect((await readBoard(ids))[0]).toMatchObject({
        total: 1,
        items: [{ id: other }],
      });
      expect(await readActivity()).toEqual([
        activityOf(ids, taskId, 'task.deleted'),
      ]);
    });

    it('saves nothing if the activity cannot be recorded or the transaction fails', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const taskId = await insertTask(app, ids, ana.id);
      const before = await readRows();
      const calls = [
        () => create(ids, { title: 'New' }),
        () => patch(ids, taskId, { title: 'B' }),
        () => patch(ids, taskId, { status: 'DONE' }),
        () => remove(ids, taskId),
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
      expect(await readRows()).toEqual(before);
      expect(await readActivity()).toEqual([]);
    });
  });

  describe('At once', () => {
    it('keeps the changes of two people to different fields', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const eva = await addParticipant(ids, 'eva', 'CONTRIBUTOR');
      const taskId = await insertTask(app, ids, ana.id);
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => patch(ids, taskId, { title: 'Landing' }),
        () => patch(ids, taskId, { status: 'DONE' }, eva),
      );
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      expect(await read(ids, taskId)).toMatchObject({
        title: 'Landing',
        status: 'DONE',
      });
    });

    it('lets two people write in different tasks of a project without waiting', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const eva = await addParticipant(ids, 'eva', 'LEAD');
      const first = await insertTask(app, ids, ana.id);
      const second = await insertTask(app, ids, ana.id);
      const third = await insertTask(app, ids, ana.id);

      await app
        .get(TransactionRunner, { strict: false })
        .run(async (manager) => {
          await app.get(TaskAccessService, { strict: false }).lock(manager, {
            ...ids,
            taskId: first,
            userId: ana.id,
            action: 'task.write',
          });
          // While the first one is still locked.
          await patch(ids, second, { title: 'B' }, eva).expect(200);
          await remove(ids, third, eva).expect(204);
          await create(ids, { title: 'New' }, eva).expect(201);
        });
    });

    it('never leaves a deleted task changed', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const eva = await addParticipant(ids, 'eva', 'CONTRIBUTOR');
      const taskId = await insertTask(app, ids, ana.id);

      // The change waits behind the one who deletes.
      const [deleted, late] = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => remove(ids, taskId),
        () => patch(ids, taskId, { title: 'Late' }, eva),
      );
      expect(deleted?.status).toBe(204);
      expectError(late, 404, 'TASK_NOT_FOUND');
      expect(
        await dataSource.query(
          'SELECT "title", "updated_at" = "deleted_at" AS "last" FROM "tasks"',
        ),
      ).toEqual([{ title: 'Launch', last: true }]);
      expect(await readActivity()).toEqual([
        activityOf(ids, taskId, 'task.deleted'),
      ]);

      // In the other order, both are done.
      const other = await insertTask(app, ids, ana.id);
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => patch(ids, other, { title: 'In time' }, eva),
        () => remove(ids, other),
      );
      expect(responses.map(({ status }) => status)).toEqual([200, 204]);
    });

    const DEMOTED = `UPDATE "project_memberships" SET "role" = 'VIEWER'`;
    it.each([
      [`UPDATE "projects" SET "archived_at" = now()`, 409, 'PROJECT_ARCHIVED'],
      [DEMOTED, 403, 'INSUFFICIENT_PROJECT_ROLE'],
      ['DELETE FROM "project_memberships"', 404, 'PROJECT_NOT_FOUND'],
    ] as const)(
      'saves nothing if, while it waits, %s',
      async (change, status, code) => {
        const ids = await insertProjectFor(app, ana, 'LEAD');
        const taskId = await insertTask(app, ids, ana.id);
        const before = await readRows();
        const responses = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [change],
          () => create(ids, { title: 'New' }),
          () => patch(ids, taskId, { title: 'B', status: 'DONE' }),
          () => remove(ids, taskId),
        );
        expect(responses).toHaveLength(3);
        for (const response of responses) {
          expectError(response, status, code);
        }
        expect(await readRows()).toEqual(before);
        expect(await readActivity()).toEqual([]);
      },
    );
  });

  describe('TaskAccessService.lock()', () => {
    it.each([
      ['comment.create', 'comment.delete_any', false],
      ['comment.create', 'task.assign', true],
      ['task.assign', 'comment.create', true],
      ['task.write', 'task.assign', true],
      ['task.delete', 'comment.edit_own', true],
    ] as const)(
      'while a transaction does %s, another that does %s in the same task waits: %s',
      async (taken, asked, waits) => {
        const ids = await insertProjectFor(app, ana, 'LEAD');
        const taskId = await insertTask(app, ids, ana.id);
        const transactions = app.get(TransactionRunner, { strict: false });
        const lock = (action: TaskAction, work: () => Promise<void>) =>
          transactions.run(async (manager) => {
            const { project, task } = await app
              .get(TaskAccessService, { strict: false })
              .lock(manager, { ...ids, taskId, userId: ana.id, action });
            expect(project.id).toBe(ids.projectId);
            expect(task.id).toBe(taskId);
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
            await waitForLock(dataSource);
            expect(locked).toBe(false);
          } else {
            await second;
          }
        });
        await second;
        expect(locked).toBe(true);
      },
    );

    it('does everything with the connection of the transaction', async () => {
      const ids = await insertProjectFor(app, ana, 'LEAD');
      const taskId = await insertTask(app, ids, ana.id);

      await app
        .get(TransactionRunner, { strict: false })
        .run(async (manager) => {
          // Only this connection sees a change that is not saved yet.
          await manager.query(`UPDATE "tasks" SET "title" = 'Not saved yet'`);
          const createQueryRunner = vi.spyOn(dataSource, 'createQueryRunner');

          const { task } = await app
            .get(TaskAccessService, { strict: false })
            .lock(manager, {
              ...ids,
              taskId,
              userId: ana.id,
              action: 'task.write',
            });

          expect(task.title).toBe('Not saved yet');
          // Any query outside the transaction needs another one.
          expect(createQueryRunner).not.toHaveBeenCalled();
        });
    });

    it('does not lock a task through another project', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      const sibling = {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      };
      const taskId = await insertTask(app, sibling, ana.id);
      const error = await captureError(
        app.get(TransactionRunner, { strict: false }).run((manager) =>
          app.get(TaskAccessService, { strict: false }).lock(manager, {
            ...ids,
            taskId,
            userId: ana.id,
            action: 'comment.create',
          }),
        ),
      );
      expect(error).toMatchObject({ response: { code: 'TASK_NOT_FOUND' } });
    });
  });

  describe('Listing', () => {
    /** In the expected order, saved in another one. */
    async function insertInOrder(
      ids: TestProjectIds,
      status: NewTestTask['status'] = 'TODO',
    ): Promise<string[]> {
      const dates = [
        '2026-01-01 00:00:00Z',
        '2026-01-02 00:00:00.000001Z',
        '2026-01-02 00:00:00.000002Z',
        // The same as the previous one: the id decides.
        '2026-01-02 00:00:00.000002Z',
        '2026-01-02 00:00:00.000002Z',
      ];
      const tasks: Array<{ id: string; key: string }> = [];
      for (const priority of [...PRIORITIES].reverse()) {
        for (const [index, createdAt] of [...dates.entries()].reverse()) {
          const id = await insertTask(app, ids, ana.id, {
            status,
            priority,
            createdAt,
          });
          tasks.push({
            id,
            key: `${PRIORITIES.indexOf(priority)} ${Math.min(index, 2)} ${id}`,
          });
        }
      }
      return tasks.sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ id }) => id);
    }

    it.each([1, 2, 7, 20])(
      'goes by priority, age and id in pages of %i without repeating or skipping',
      async (limit) => {
        const ids = await insertProjectFor(app, ana, 'VIEWER');
        const expected = await insertInOrder(ids);
        const pages = await listPages((query) => list(ids, query), limit);
        expect(pages.flat().map(({ id }) => id)).toEqual(expected);
        expect(pages).toHaveLength(Math.ceil(expected.length / limit));
      },
    );

    it('has every field but the description', async () => {
      const ids = await insertProjectFor(app, ana, 'READER');
      const taskId = await insertTask(app, ids, ana.id, {
        description: 'Long',
        status: 'DONE',
        dueDate: '2026-01-10',
      });
      const { description, ...summary } = await read(ids, taskId);
      expect(description).toBe('Long');
      expect(await list(ids)).toEqual({ items: [summary], nextCursor: null });
      expect((await readBoard(ids))[3]).toEqual({
        status: 'DONE',
        total: 1,
        items: [summary],
        nextCursor: null,
      });
    });

    it('filters by status and priority', async () => {
      const ids = await insertProjectFor(app, ana, 'VIEWER');
      for (const status of STATUSES) {
        for (const priority of PRIORITIES) {
          await insertTask(app, ids, ana.id, { status, priority });
        }
      }
      const readPairs = async (query: string) =>
        (await list(ids, query)).items.map(
          ({ status, priority }) => `${status} ${priority}`,
        );
      expect(await readPairs('')).toHaveLength(16);
      expect(await readPairs('?status=IN_REVIEW')).toEqual(
        PRIORITIES.map((priority) => `IN_REVIEW ${priority}`),
      );
      expect((await readPairs('?priority=HIGH')).sort()).toEqual(
        STATUSES.map((status) => `${status} HIGH`).sort(),
      );
      expect(await readPairs('?status=DONE&priority=LOW')).toEqual([
        'DONE LOW',
      ]);
    });

    it('does not accept the cursor of a listing without priority, nor they accept its own', async () => {
      const ids = await insertProjectFor(app, ana, 'FULL');
      await insertProject(app, ids.organizationId, ana.id);
      for (const _ of [1, 2]) {
        await insertTask(app, ids, ana.id);
      }
      const projects = `/organizations/${ids.organizationId}/projects`;
      const ofProjects = (
        await client.get(`${projects}?limit=1`, ana.token).expect(200)
      ).body as Page<unknown>;
      const ofTasks = await list(ids, '?limit=1');
      expect(ofProjects.nextCursor).not.toBeNull();
      expect(ofTasks.nextCursor).not.toBeNull();

      expectError(
        await client.get(
          `${pathOf(ids)}?cursor=${ofProjects.nextCursor ?? ''}`,
          ana.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
      expectError(
        await client.get(
          `${projects}?cursor=${ofTasks.nextCursor ?? ''}`,
          ana.token,
        ),
        400,
        'VALIDATION_ERROR',
      );
    });

    const AT = '2026-01-01T00:00:00.000000Z';
    it.each([
      '?status=done',
      '?status=',
      '?status=TODO&status=DONE',
      '?priority=CRITICAL',
      '?limit=0',
      '?limit=101',
      '?cursor=probe',
      `?cursor=${encode(`0_${AT}_${randomUUID()}`)}`,
      `?cursor=${encode(`5_${AT}_${randomUUID()}`)}`,
      `?cursor=${encode(`99999999999_${AT}_${randomUUID()}`)}`,
      `?cursor=${encode(`1_2026-02-30T00:00:00.000000Z_${randomUUID()}`)}`,
      `?cursor=${encode(`1_${AT}_7`)}`,
      '?unexpected=1',
    ])('rejects %s', async (query) => {
      const ids = await insertProjectFor(app, ana, 'VIEWER');
      expectError(
        await client.get(`${pathOf(ids)}${query}`, ana.token),
        400,
        'VALIDATION_ERROR',
      );
    });

    describe('Board', () => {
      it('has the four columns in order, also when they are empty', async () => {
        const ids = await insertProjectFor(app, ana, 'VIEWER');
        const empty = { total: 0, items: [], nextCursor: null };
        expect(await readBoard(ids)).toEqual(
          STATUSES.map((status) => ({ status, ...empty })),
        );
        // Of another project, and deleted.
        await insertTask(app, await insertProjectFor(app, ana, 'LEAD'), ana.id);
        await insertTask(app, ids, ana.id, { deleted: true });
        const taskId = await insertTask(app, ids, ana.id, {
          status: 'IN_REVIEW',
        });
        const board = await readBoard(ids);
        expect(board.map(({ status }) => status)).toEqual(STATUSES);
        expect(board.map(({ total }) => total)).toEqual([0, 0, 1, 0]);
        expect(board[2]?.items.map(({ id }) => id)).toEqual([taskId]);
      });

      it('has the first 20 of each column, and its cursor goes on in the listing', async () => {
        const ids = await insertProjectFor(app, ana, 'VIEWER');
        const expected = {
          // 60: the first 20 end among tasks of the same priority and date.
          TODO: [
            ...(await insertInOrder(ids)),
            ...(await insertInOrder(ids)),
            ...(await insertInOrder(ids)),
          ],
          IN_PROGRESS: await insertInOrder(ids, 'IN_PROGRESS'),
        };
        const all = (await list(ids, '?status=TODO&limit=100')).items.map(
          ({ id }) => id,
        );
        expect([...all].sort()).toEqual([...expected.TODO].sort());

        const [todo, inProgress] = await readBoard(ids);
        expect(todo?.total).toBe(60);
        expect(todo?.items.map(({ id }) => id)).toEqual(all.slice(0, 20));
        expect(todo?.nextCursor).not.toBeNull();
        const rest = await listPages(
          (query) => list(ids, `${query}&status=TODO`),
          3,
          todo?.nextCursor,
        );
        expect(rest.flat().map(({ id }) => id)).toEqual(all.slice(20));

        // Exactly 20: there are no more.
        expect(inProgress?.items.map(({ id }) => id)).toEqual(
          expected.IN_PROGRESS,
        );
        expect(inProgress).toMatchObject({ total: 20, nextCursor: null });
      });
    });

    it('shows who created each one, with a fixed number of queries, also if they left', async () => {
      const ids = await insertProjectFor(app, ana, 'VIEWER');
      const people = [ana.id];
      for (const name of ['eva', 'leo']) {
        const user = await registerUser(client, name);
        await insertMembership(
          app,
          ids.organizationId,
          user.id,
          'MEMBER',
          'REVOKED',
        );
        await dataSource.query(
          `UPDATE "users" SET "first_name" = $2 WHERE "id" = $1`,
          [user.id, name],
        );
        people.push(user.id);
      }
      const names = new Map(
        people.map((id, index) => [id, ['Ana', 'eva', 'leo'][index]]),
      );
      for (const status of STATUSES) {
        for (const userId of [...people, ...people]) {
          await insertTask(app, ids, userId, { status });
        }
      }

      const query = vi.spyOn(dataSource, 'query');
      const { items } = await list(ids);
      // The session, the organization, the project, the tasks and the people.
      expect(query).toHaveBeenCalledTimes(5);
      query.mockClear();
      const board = await readBoard(ids);
      expect(query).toHaveBeenCalledTimes(5);

      expect(items).toHaveLength(24);
      const onBoard = board.flatMap((column) => column.items);
      expect(onBoard).toHaveLength(24);
      for (const { createdBy } of [...items, ...onBoard]) {
        expect(createdBy).toEqual({
          userId: createdBy.userId,
          firstName: names.get(createdBy.userId),
          lastName: 'García',
        });
      }
      expect(new Set(items.map(({ createdBy }) => createdBy.userId))).toEqual(
        new Set(people),
      );
    });
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base = '/organizations/{organizationId}/projects/{projectId}/tasks';
    const ids = ['organizationId', 'projectId'];
    expect(describePath(document, base)).toEqual([
      ['post', ids, ['201', '400', '401', '403', '404', '409', '429']],
      [
        'get',
        [
          'cursor',
          'limit',
          'organizationId',
          'priority',
          'projectId',
          'status',
        ],
        ['200', '400', '401', '404'],
      ],
    ]);
    expect(describePath(document, `${base}/board`)).toEqual([
      ['get', ids, ['200', '401', '404']],
    ]);
    expect(describePath(document, `${base}/{taskId}`)).toEqual([
      ['get', [...ids, 'taskId'], ['200', '401', '404']],
      ['patch', [...ids, 'taskId'], ['200', '400', '401', '403', '404', '409']],
      ['delete', [...ids, 'taskId'], ['204', '401', '403', '404', '409']],
    ]);

    const fieldsOf = (schema: string) =>
      Object.keys(document.components.schemas[schema]?.properties ?? {}).sort();
    const summary = [
      'completedAt',
      'createdAt',
      'createdBy',
      'dueDate',
      'id',
      'priority',
      'projectId',
      'status',
      'title',
      'updatedAt',
    ];
    expect(fieldsOf('TaskSummaryResponseDto')).toEqual(summary);
    expect(fieldsOf('TaskResponseDto')).toEqual(
      [...summary, 'description'].sort(),
    );
    expect(fieldsOf('BoardColumnResponseDto')).toEqual([
      'items',
      'nextCursor',
      'status',
      'total',
    ]);
  });
});
