import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { Page } from '../src/common/pagination/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import type { ProjectAccessLevel } from '../src/modules/projects/index.js';
import { CreateCommentUseCase } from '../src/modules/tasks/application/comments/create-comment.use-case.js';
import { DeleteCommentUseCase } from '../src/modules/tasks/application/comments/delete-comment.use-case.js';
import { UpdateCommentUseCase } from '../src/modules/tasks/application/comments/update-comment.use-case.js';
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
  registerParticipant,
  type TestProjectIds,
} from './support/projects.js';
import { createSignal } from './support/signal.js';
import { insertComment } from './support/task-comments.js';
import { insertTask } from './support/tasks.js';
import { useTestEnv } from './support/test-env.js';
import {
  LOCK_PROJECTS,
  LOCK_TASKS,
  sendWhileHolding,
} from './support/wait-for-lock.js';

interface CommentBody {
  id: string;
  taskId: string;
  author: { userId: string; firstName: string; lastName: string };
  content: string;
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TestTaskIds extends TestProjectIds {
  readonly taskId: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const LOCK_COMMENTS = 'SELECT 1 FROM "task_comments" FOR UPDATE';
const LEVELS = ['FULL', 'LEAD', 'CONTRIBUTOR', 'VIEWER', 'READER'] as const;
const DEMOTED = `UPDATE "project_memberships" SET "role" = 'VIEWER'`;

describe('Task comments', () => {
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

  function tasksPath({ organizationId, projectId }: TestProjectIds): string {
    return `/organizations/${organizationId}/projects/${projectId}/tasks`;
  }

  function pathOf(ids: TestTaskIds, commentId?: string): string {
    const path = `${tasksPath(ids)}/${ids.taskId}/comments`;
    return commentId === undefined ? path : `${path}/${commentId}`;
  }

  function create(
    ids: TestTaskIds,
    body: object = { content: 'New' },
    { token } = ana,
  ): request.Test {
    return client.post(pathOf(ids), body, token);
  }

  function patch(
    ids: TestTaskIds,
    commentId: string,
    body: object = { content: 'Changed' },
    { token } = ana,
  ): request.Test {
    return client.patch(pathOf(ids, commentId), body, token);
  }

  function remove(
    ids: TestTaskIds,
    commentId: string,
    { token } = ana,
  ): request.Test {
    return client.delete(pathOf(ids, commentId), token);
  }

  function removeTask(ids: TestTaskIds): request.Test {
    return client.delete(`${tasksPath(ids)}/${ids.taskId}`, ana.token);
  }

  function readBody(response: request.Response | undefined): CommentBody {
    return response?.body as CommentBody;
  }

  async function list(
    ids: TestTaskIds,
    query = '',
    { token } = ana,
  ): Promise<Page<CommentBody>> {
    const response = await client
      .get(`${pathOf(ids)}${query}`, token)
      .expect(200);
    return response.body as Page<CommentBody>;
  }

  function readRows(): Promise<unknown[]> {
    return dataSource.query('SELECT * FROM "task_comments" ORDER BY "id"');
  }

  /** Only the one of the comments. */
  async function readActivity(): Promise<unknown[]> {
    const activity = await readProjectActivity(dataSource);
    return activity.filter(({ resourceType }) => resourceType === 'comment');
  }

  function activityOf(
    { organizationId, projectId, taskId }: TestTaskIds,
    commentId: string,
    action: string,
    actor = ana,
  ) {
    return {
      organizationId,
      projectId,
      resourceId: commentId,
      resourceType: 'comment',
      actorUserId: actor.id,
      action,
      metadata: { taskId },
    };
  }

  /** A task of a project where ana has that level. */
  async function insertTaskFor(
    level: ProjectAccessLevel,
    user: TestUser = ana,
  ): Promise<TestTaskIds> {
    const ids = await insertProjectFor(app, user, level);
    return { ...ids, taskId: await insertTask(app, ids, user.id) };
  }

  describe('Access', () => {
    const WRITERS: readonly ProjectAccessLevel[] = [
      'FULL',
      'LEAD',
      'CONTRIBUTOR',
    ];
    const allowed = {
      read: LEVELS,
      create: WRITERS,
      editOwn: WRITERS,
      editOther: [],
      deleteOwn: WRITERS,
      deleteOther: ['FULL', 'LEAD'],
    } satisfies Record<string, readonly ProjectAccessLevel[]>;

    it.each(LEVELS)('lets %s do what the matrix says', async (level) => {
      const user = await registerUser(client, 'user');
      const ids = await insertTaskFor(level, user);
      await insertMembership(app, ids.organizationId, ana.id, 'MEMBER');
      const own = await insertComment(app, ids, ids.taskId, user.id);
      const other = await insertComment(app, ids, ids.taskId, ana.id);
      const calls = [
        ['read', 200, () => client.get(pathOf(ids), user.token)],
        ['create', 201, () => create(ids, { content: 'New' }, user)],
        ['editOwn', 200, () => patch(ids, own, { content: 'B' }, user)],
        ['editOther', 200, () => patch(ids, other, { content: 'B' }, user)],
        ['deleteOwn', 204, () => remove(ids, own, user)],
        ['deleteOther', 204, () => remove(ids, other, user)],
      ] as const;

      for (const [kind, status, call] of calls) {
        const before = await readRows();
        const response = await call();
        const levels: readonly ProjectAccessLevel[] = allowed[kind];
        if (levels.includes(level)) {
          expect(response.status, `${kind}: ${response.text}`).toBe(status);
        } else {
          expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
          expect(await readRows()).toEqual(before);
        }
      }
    });

    it('answers the same 404 on every route for a task that is not in the project', async () => {
      const ids = await insertTaskFor('FULL');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const sibling = {
        ...ids,
        projectId: await insertProject(app, ids.organizationId, ana.id),
      };
      const taskIds = {
        missing: randomUUID(),
        deleted: await insertTask(app, ids, ana.id, { deleted: true }),
        'of another project': await insertTask(app, sibling, ana.id),
        malformed: 'probe',
        'null character': '%00',
      };
      const before = await readRows();
      for (const [which, taskId] of Object.entries(taskIds)) {
        const wrong = { ...ids, taskId };
        for (const call of [
          () => client.get(pathOf(wrong), ana.token),
          () => create(wrong),
          () => patch(wrong, commentId),
          () => remove(wrong, commentId),
        ]) {
          const response = await call();
          expect(response.status, which).toBe(404);
          expect(response.body, which).toMatchObject({
            code: 'TASK_NOT_FOUND',
          });
        }
      }
      expect(await readRows()).toEqual(before);
    });

    it('answers the same 404 for every comment that is not in the task', async () => {
      const ids = await insertTaskFor('LEAD');
      // Someone else can only see the 404, not a 403.
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const otherTask = await insertTask(app, ids, ana.id);
      const commentIds = {
        missing: randomUUID(),
        deleted: await insertComment(app, ids, ids.taskId, ana.id, {
          deleted: true,
        }),
        'of another task': await insertComment(app, ids, otherTask, ana.id),
        malformed: 'probe',
        'null character': '%00',
        'almost a UUID': `${randomUUID()}0`,
      };
      const before = await readRows();
      for (const [which, commentId] of Object.entries(commentIds)) {
        for (const call of [
          (user: TestUser) => patch(ids, commentId, { content: 'B' }, user),
          (user: TestUser) => remove(ids, commentId, user),
        ]) {
          for (const user of [ana, eva]) {
            const { requestId, ...body } = (await call(user)).body as Record<
              string,
              unknown
            >;
            expect(requestId).toEqual(expect.any(String));
            expect(body, which).toEqual({
              statusCode: 404,
              code: 'COMMENT_NOT_FOUND',
              message: 'Comment not found',
            });
          }
        }
      }
      expect(await readRows()).toEqual(before);
      expect((await list(ids)).items).toEqual([]);
    });

    it('answers the errors in order: project, task, comment and author', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const viewer = await registerParticipant(
        app,
        client,
        ids,
        'viewer',
        'VIEWER',
      );
      const member = await registerUser(client, 'member');
      await insertMembership(app, ids.organizationId, member.id, 'MEMBER');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const noTask = { ...ids, taskId: randomUUID() };

      expectError(
        await client.get(pathOf(noTask), member.token),
        404,
        'PROJECT_NOT_FOUND',
      );
      for (const call of [
        (user: TestUser) => create(noTask, { content: 'B' }, user),
        (user: TestUser) => patch(noTask, 'probe', { content: 'B' }, user),
        (user: TestUser) => remove(noTask, 'probe', user),
      ]) {
        expectError(await call(member), 404, 'PROJECT_NOT_FOUND');
        expectError(await call(viewer), 403, 'INSUFFICIENT_PROJECT_ROLE');
        expectError(await call(eva), 404, 'TASK_NOT_FOUND');
      }
      expectError(
        await patch(ids, randomUUID(), { content: 'B' }, eva),
        404,
        'COMMENT_NOT_FOUND',
      );
      expectError(
        await patch(ids, commentId, { content: 'B' }, eva),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      // Also with the same content, which would change nothing.
      expectError(
        await patch(ids, commentId, { content: 'Looks good' }, eva),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );
      expectError(
        await remove(ids, commentId, eva),
        403,
        'INSUFFICIENT_PROJECT_ROLE',
      );

      await dataSource.query(`UPDATE "projects" SET "archived_at" = now()`);
      for (const taskId of [ids.taskId, randomUUID()]) {
        const wrong = { ...ids, taskId };
        expectError(await create(wrong), 409, 'PROJECT_ARCHIVED');
        expectError(await patch(wrong, commentId), 409, 'PROJECT_ARCHIVED');
        expectError(await remove(wrong, randomUUID()), 409, 'PROJECT_ARCHIVED');
      }
      // It is still read.
      expect((await list(ids, '', viewer)).items).toHaveLength(1);
    });
  });

  describe('Writing', () => {
    it('creates a comment with its line breaks and records it', async () => {
      const ids = await insertTaskFor('CONTRIBUTOR');
      const content = '  First line\r\n\n\tSecond 🚀\n';

      const response = await create(ids, { content });

      expect(response.status, response.text).toBe(201);
      const body = readBody(response);
      expect(body).toEqual({
        id: expect.any(String) as unknown,
        taskId: ids.taskId,
        author: { userId: ana.id, firstName: 'Ana', lastName: 'García' },
        content,
        isEdited: false,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: body.createdAt,
      });
      expect(await list(ids)).toEqual({ items: [body], nextCursor: null });
      expect(await readActivity()).toEqual([
        activityOf(ids, body.id, 'comment.created'),
      ]);
    });

    it('accepts 5000 characters', async () => {
      const ids = await insertTaskFor('LEAD');
      const content = '🚀'.repeat(5000);
      const body = readBody(await create(ids, { content }).expect(201));
      expect(body.content).toBe(content);
      await patch(ids, body.id, { content: 'a'.repeat(5000) }).expect(200);
    });

    it.each([
      {},
      { content: null },
      { content: '' },
      { content: '   ' },
      { content: ' \n\t\r\u00a0\u3000' },
      { content: 'a'.repeat(5001) },
      { content: 7 },
      { content: ['a'] },
      { content: 'null \0 character' },
      { content: '\ud800' },
      { content: 'A', authorUserId: randomUUID() },
      { content: 'A', isEdited: true },
    ])('rejects %j, also when changing it', async (body) => {
      const ids = await insertTaskFor('LEAD');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const before = await readRows();
      expectError(await create(ids, body), 400, 'VALIDATION_ERROR');
      expectError(await patch(ids, commentId, body), 400, 'VALIDATION_ERROR');
      expect(await readRows()).toEqual(before);
    });

    it('marks it as edited and records it, without the content', async () => {
      const ids = await insertTaskFor('CONTRIBUTOR');
      const before = readBody(await create(ids).expect(201));

      const response = await patch(ids, before.id, { content: 'A\nB' });

      expect(response.status, response.text).toBe(200);
      const body = readBody(response);
      expect(body).toEqual({
        ...before,
        content: 'A\nB',
        isEdited: true,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      expect(body.updatedAt).not.toBe(before.updatedAt);
      expect((await list(ids)).items).toEqual([body]);
      expect(await readActivity()).toEqual([
        activityOf(ids, before.id, 'comment.created'),
        activityOf(ids, before.id, 'comment.updated'),
      ]);
    });

    it('does nothing if the content is the same', async () => {
      const ids = await insertTaskFor('LEAD');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const rows = await readRows();

      const response = await patch(ids, commentId, { content: 'Looks good' });

      expect(response.status, response.text).toBe(200);
      expect(readBody(response)).toMatchObject({ isEdited: false });
      expect(await readRows()).toEqual(rows);
      expect(await readActivity()).toEqual([]);
    });

    it('deletes it only logically, and only once', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const commentId = await insertComment(app, ids, ids.taskId, eva.id);
      const other = await insertComment(app, ids, ids.taskId, eva.id);

      const response = await remove(ids, commentId).expect(204);
      expect(response.text).toBe('');
      expectError(await remove(ids, commentId), 404, 'COMMENT_NOT_FOUND');

      expect(
        await dataSource.query(
          `SELECT "id", "deleted_at" = "updated_at" AS "dated"
           FROM "task_comments" WHERE "deleted_at" IS NOT NULL`,
        ),
      ).toEqual([{ id: commentId, dated: true }]);
      expect((await list(ids)).items.map(({ id }) => id)).toEqual([other]);
      expect(await readActivity()).toEqual([
        activityOf(ids, commentId, 'comment.deleted'),
      ]);
    });

    it('saves nothing if the activity cannot be recorded or the transaction fails', async () => {
      const ids = await insertTaskFor('LEAD');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const before = await readRows();
      const calls = [
        () => create(ids),
        () => patch(ids, commentId),
        () => remove(ids, commentId),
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

    it('is limited to 300 per hour and user', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      for (let batch = 0; batch < 30; batch += 1) {
        const responses = await Promise.all(
          Array.from({ length: 10 }, () => create(ids)),
        );
        expect(new Set(responses.map(({ status }) => status))).toEqual(
          new Set([201]),
        );
      }
      await create(ids).expect(429);
      await create(ids, { content: 'A' }, eva).expect(201);
    });

    it('does everything with the connection of the transaction', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const own = await insertComment(app, ids, ids.taskId, ana.id);
      const other = await insertComment(app, ids, ids.taskId, eva.id);
      const update = app.get(UpdateCommentUseCase, { strict: false });
      const destroy = app.get(DeleteCommentUseCase, { strict: false });
      const calls = {
        create: () =>
          app
            .get(CreateCommentUseCase, { strict: false })
            .execute(ids, ana.id, 'New'),
        update: () => update.execute(ids, own, ana.id, 'Changed'),
        'update without changes': () =>
          update.execute(ids, own, ana.id, 'Changed'),
        'delete own': () => destroy.execute(ids, own, ana.id),
        'delete of another': () => destroy.execute(ids, other, ana.id),
      };
      const createQueryRunner = vi.spyOn(dataSource, 'createQueryRunner');

      for (const [which, call] of Object.entries(calls)) {
        createQueryRunner.mockClear();
        await call();
        // Any query outside the transaction needs another one.
        expect(createQueryRunner, which).toHaveBeenCalledTimes(1);
      }
    });
  });

  describe('At once', () => {
    it('never leaves a new comment in a deleted task', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );

      // The comment waits behind the one who deletes.
      const [deleted, late] = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => removeTask(ids),
        () => create(ids, { content: 'Late' }, eva),
      );
      expect(deleted?.status).toBe(204);
      expectError(late, 404, 'TASK_NOT_FOUND');
      expect(await readRows()).toEqual([]);
      expect(await readActivity()).toEqual([]);

      // In the other order, both are done.
      const other = { ...ids, taskId: await insertTask(app, ids, ana.id) };
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => create(other, { content: 'In time' }, eva),
        () => removeTask(other),
      );
      expect(responses.map(({ status }) => status)).toEqual([201, 204]);
      // It is no longer shown.
      expectError(
        await client.get(pathOf(other), ana.token),
        404,
        'TASK_NOT_FOUND',
      );
    });

    it('does not change or delete the comments of a task deleted while it waits', async () => {
      const ids = await insertTaskFor('LEAD');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);
      const before = await readRows();
      const [deleted, ...late] = await sendWhileHolding(
        dataSource,
        LOCK_TASKS,
        [],
        () => removeTask(ids),
        () => patch(ids, commentId),
        () => remove(ids, commentId),
      );
      expect(deleted?.status).toBe(204);
      expect(late).toHaveLength(2);
      for (const response of late) {
        expectError(response, 404, 'TASK_NOT_FOUND');
      }
      expect(await readRows()).toEqual(before);
    });

    it('never leaves a deleted comment changed', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const commentId = await insertComment(app, ids, ids.taskId, eva.id);

      // The change waits behind the one who deletes.
      const [deleted, ...late] = await sendWhileHolding(
        dataSource,
        LOCK_COMMENTS,
        [],
        () => remove(ids, commentId),
        () => patch(ids, commentId, { content: 'Late' }, eva),
        () => remove(ids, commentId, eva),
      );
      expect(deleted?.status).toBe(204);
      expect(late).toHaveLength(2);
      for (const response of late) {
        expectError(response, 404, 'COMMENT_NOT_FOUND');
      }
      expect(
        await dataSource.query(
          `SELECT "content", "updated_at" = "deleted_at" AS "last"
           FROM "task_comments"`,
        ),
      ).toEqual([{ content: 'Looks good', last: true }]);
      expect(await readActivity()).toEqual([
        activityOf(ids, commentId, 'comment.deleted'),
      ]);

      // In the other order, both are done.
      const other = await insertComment(app, ids, ids.taskId, eva.id);
      const responses = await sendWhileHolding(
        dataSource,
        LOCK_COMMENTS,
        [],
        () => patch(ids, other, { content: 'In time' }, eva),
        () => remove(ids, other),
      );
      expect(responses.map(({ status }) => status)).toEqual([200, 204]);
    });

    it('compares with the content saved while it waited', async () => {
      const ids = await insertTaskFor('LEAD');
      const commentId = await insertComment(app, ids, ids.taskId, ana.id);

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_COMMENTS,
        [`UPDATE "task_comments" SET "content" = 'Same'`],
        () => patch(ids, commentId, { content: 'Same' }),
      );

      expect(response?.status, response?.text).toBe(200);
      expect(await readActivity()).toEqual([]);
    });

    it.each([
      [`UPDATE "projects" SET "archived_at" = now()`, 409, 'PROJECT_ARCHIVED'],
      [DEMOTED, 403, 'INSUFFICIENT_PROJECT_ROLE'],
      ['DELETE FROM "project_memberships"', 404, 'PROJECT_NOT_FOUND'],
    ] as const)(
      'saves nothing if, while it waits, %s',
      async (change, status, code) => {
        const ids = await insertTaskFor('LEAD');
        const commentId = await insertComment(app, ids, ids.taskId, ana.id);
        const before = await readRows();
        const responses = await sendWhileHolding(
          dataSource,
          LOCK_PROJECTS,
          [change],
          () => create(ids),
          () => patch(ids, commentId),
          () => remove(ids, commentId),
        );
        expect(responses).toHaveLength(3);
        for (const response of responses) {
          expectError(response, status, code);
        }
        expect(await readRows()).toEqual(before);
        expect(await readActivity()).toEqual([]);
      },
    );

    it('does not delete the comment of another if, while it waits, they stop being lead', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const commentId = await insertComment(app, ids, ids.taskId, eva.id);
      const before = await readRows();

      const [response] = await sendWhileHolding(
        dataSource,
        LOCK_PROJECTS,
        [
          `UPDATE "project_memberships" SET "role" = 'CONTRIBUTOR'
           WHERE "user_id" = '${ana.id}'`,
        ],
        () => remove(ids, commentId),
      );

      expectError(response, 403, 'INSUFFICIENT_PROJECT_ROLE');
      expect(await readRows()).toEqual(before);
    });

    it.each([
      ['creates', 201, (ids: TestTaskIds) => create(ids)],
      ['edits', 200, (ids: TestTaskIds, id: string) => patch(ids, id)],
      ['deletes', 204, (ids: TestTaskIds, id: string) => remove(ids, id)],
    ] as const)(
      '%s a comment while another transaction shares the task',
      async (_what, status, call) => {
        const ids = await insertTaskFor('LEAD');
        const commentId = await insertComment(app, ids, ids.taskId, ana.id);
        // As whoever is writing another comment: it only stops who needs the
        // task for themselves.
        const other = dataSource.createQueryRunner();
        await other.startTransaction();
        try {
          await other.query('SELECT 1 FROM "tasks" FOR SHARE');
          await call(ids, commentId).timeout(5_000).expect(status);
        } finally {
          await other.rollbackTransaction();
          await other.release();
        }
      },
    );

    it('lets two people comment the same task without waiting', async () => {
      const ids = await insertTaskFor('LEAD');
      const eva = await registerParticipant(
        app,
        client,
        ids,
        'eva',
        'CONTRIBUTOR',
      );
      const activity = app.get(ActivityService, { strict: false });
      const record = activity.record.bind(activity);
      const written = createSignal();
      const finish = createSignal();
      // The first one stays open, with its comment already saved.
      vi.spyOn(activity, 'record').mockImplementationOnce(
        async (manager, input) => {
          await record(manager, input);
          written.resolve();
          await finish.promise;
        },
      );
      const first = create(ids).then((response) => response);
      await written.promise;
      try {
        await create(ids, { content: 'Second' }, eva)
          .timeout(5_000)
          .expect(201);
      } finally {
        finish.resolve();
      }
      expect((await first).status).toBe(201);
    });
  });

  describe('Listing', () => {
    it.each([1, 2, 5])(
      'goes from the oldest to the newest in pages of %i without repeating or skipping',
      async (limit) => {
        const ids = await insertTaskFor('VIEWER');
        const dates = [
          '2026-01-02 00:00:00.000002Z',
          '2026-01-01 00:00:00Z',
          // The same as the first one: the id decides.
          '2026-01-02 00:00:00.000002Z',
          '2026-01-02 00:00:00.000001Z',
          '2026-01-02 00:00:00.000002Z',
        ];
        const comments: Array<{ id: string; key: string }> = [];
        for (const createdAt of dates) {
          const id = await insertComment(app, ids, ids.taskId, ana.id, {
            createdAt,
          });
          comments.push({ id, key: `${createdAt.padEnd(28)} ${id}` });
        }
        const expected = comments
          .sort((a, b) => (a.key < b.key ? -1 : 1))
          .map(({ id }) => id);
        await insertComment(
          app,
          ids,
          await insertTask(app, ids, ana.id),
          ana.id,
        );

        const pages = await listPages((query) => list(ids, query), limit);

        expect(pages.flat().map(({ id }) => id)).toEqual(expected);
        expect(pages).toHaveLength(Math.ceil(expected.length / limit));
      },
    );

    it('shows every author, also if they left, with a fixed number of queries', async () => {
      const ids = await insertTaskFor('VIEWER');
      const eva = await registerUser(client, 'eva');
      // No longer in the organization, and one that only left the project.
      await insertMembership(
        app,
        ids.organizationId,
        eva.id,
        'MEMBER',
        'REVOKED',
      );
      const leo = await registerUser(client, 'leo');
      await insertMembership(app, ids.organizationId, leo.id, 'MEMBER');
      const authors = [ana.id, eva.id, leo.id];
      for (const authorId of [...authors, ...authors]) {
        await insertComment(app, ids, ids.taskId, authorId);
      }

      const query = vi.spyOn(dataSource, 'query');
      const { items } = await list(ids);

      // The session, the organization, the project, the task, the comments and
      // the authors.
      expect(query).toHaveBeenCalledTimes(6);
      expect(items.map(({ author }) => author)).toEqual(
        [...authors, ...authors].map((userId) => ({
          userId,
          firstName: 'Ana',
          lastName: 'García',
        })),
      );
    });

    it.each(['?limit=0', '?limit=101', '?cursor=probe', '?unexpected=1'])(
      'rejects %s',
      async (query) => {
        const ids = await insertTaskFor('VIEWER');
        expectError(
          await client.get(`${pathOf(ids)}${query}`, ana.token),
          400,
          'VALIDATION_ERROR',
        );
      },
    );
  });

  it('is in Swagger', async () => {
    const document = await readApiDocument(client.server);
    const base =
      '/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}/comments';
    const ids = ['organizationId', 'projectId', 'taskId'];
    const withComment = ['commentId', ...ids];
    expect(describePath(document, base)).toEqual([
      ['post', ids, ['201', '400', '401', '403', '404', '409', '429']],
      ['get', ['cursor', 'limit', ...ids], ['200', '400', '401', '404']],
    ]);
    expect(describePath(document, `${base}/{commentId}`)).toEqual([
      ['patch', withComment, ['200', '400', '401', '403', '404', '409']],
      ['delete', withComment, ['204', '401', '403', '404', '409']],
    ]);
    expect(
      Object.keys(
        document.components.schemas.CommentResponseDto?.properties ?? {},
      ).sort(),
    ).toEqual([
      'author',
      'content',
      'createdAt',
      'id',
      'isEdited',
      'taskId',
      'updatedAt',
    ]);
  });
});
