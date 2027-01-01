import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { toLockClause, type LockMode } from '../../../common/database/index.js';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  BoardColumn,
  EditableTask,
  TaskRecord,
  TaskSummaryRecord,
} from '../application/tasks.types.js';
import {
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
} from '../domain/task-attributes.js';

const SUMMARY_COLUMNS = `
         t."id",
         t."project_id" AS "projectId",
         t."title",
         t."status",
         t."priority",
         t."due_date" AS "dueDate",
         t."completed_at" AS "completedAt",
         t."created_by_user_id" AS "createdByUserId",
         ARRAY(
           SELECT a."user_id" FROM "task_assignments" a
           WHERE a."organization_id" = t."organization_id"
             AND a."task_id" = t."id"
           ORDER BY a."assigned_at", a."user_id"
         ) AS "assigneeUserIds",
         t."created_at" AS "createdAt",
         t."updated_at" AS "updatedAt"`;

const TASK_COLUMNS = `${SUMMARY_COLUMNS},
         t."description"`;

/** The most urgent first, and then the oldest. */
const TASK_ORDER = {
  rankColumn: `array_position(ARRAY[${TASK_PRIORITIES.map((priority) => `'${priority}'`).join(', ')}], t."priority")`,
  dateColumn: 't."created_at"',
  idColumn: 't."id"',
  direction: 'ASC',
} as const;

export interface TasksQuery {
  readonly organizationId: string;
  readonly projectId: string;
  /** Without them, all. */
  readonly status?: TaskStatus | undefined;
  readonly priority?: TaskPriority | undefined;
  readonly assigneeUserId?: string | undefined;
  readonly page: PageRequest;
}

/** None of these methods decides the access. The deleted ones do not exist. */
@Injectable()
export class TasksRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** The caller must have locked the project. */
  async insert(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    createdByUserId: string,
    task: EditableTask,
  ): Promise<TaskRecord> {
    const [inserted] = await manager.query<[TaskRecord]>(
      `INSERT INTO "tasks" AS t
         ("organization_id", "project_id", "created_by_user_id", "title",
          "description", "status", "priority", "due_date", "completed_at")
       VALUES ($1, $2, $3, $4, $5, $6::text, $7, $8,
         CASE WHEN $6::text = 'DONE' THEN statement_timestamp() END)
       RETURNING ${TASK_COLUMNS}`,
      [
        organizationId,
        projectId,
        createdByUserId,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.dueDate,
      ],
    );
    return inserted;
  }

  /** Inside a transaction, pass its `manager`. */
  async find(
    organizationId: string,
    projectId: string,
    taskId: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<TaskRecord | undefined> {
    const [task] = await executor.query<TaskRecord[]>(
      `SELECT ${TASK_COLUMNS}
       FROM "tasks" t
       WHERE t."organization_id" = $1 AND t."project_id" = $2 AND t."id" = $3
         AND t."deleted_at" IS NULL`,
      [organizationId, projectId, taskId],
    );
    return task;
  }

  async list({
    organizationId,
    projectId,
    status,
    priority,
    assigneeUserId,
    page,
  }: TasksQuery): Promise<Page<TaskSummaryRecord>> {
    const pagination = paginate({
      ...TASK_ORDER,
      page,
      parameters: [
        organizationId,
        projectId,
        status ?? null,
        priority ?? null,
        assigneeUserId ?? null,
      ],
    });
    const rows = await this.dataSource.query<
      Array<TaskSummaryRecord & PositionedRow>
    >(
      `SELECT ${SUMMARY_COLUMNS},
         ${pagination.positionColumns}
       FROM "tasks" t
       WHERE t."organization_id" = $1 AND t."project_id" = $2
         AND t."deleted_at" IS NULL
         AND ($3::text IS NULL OR t."status" = $3)
         AND ($4::text IS NULL OR t."priority" = $4)
         -- An array: with EXISTS, it reads every task of the project.
         AND ($5::uuid IS NULL OR t."id" = ANY(ARRAY(
           SELECT a."task_id" FROM "task_assignments" a
           WHERE a."organization_id" = $1 AND a."project_id" = $2
             AND a."user_id" = $5
         )))
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * The first page of `list()` for each status, and how many there are. With
   * only one statement, so that the columns agree with each other: a task that
   * is being moved is in one of them. The ones without tasks are left out.
   */
  async listFirstByStatus(
    organizationId: string,
    projectId: string,
    limit: number,
  ): Promise<Array<BoardColumn<TaskSummaryRecord>>> {
    const pagination = paginate({
      ...TASK_ORDER,
      page: { limit },
      parameters: [organizationId, projectId],
    });
    // The window counts before the `LIMIT`.
    const rows = await this.dataSource.query<
      Array<TaskSummaryRecord & PositionedRow & { readonly total: number }>
    >(
      `SELECT first.*
       FROM (
         SELECT DISTINCT "status" FROM "tasks"
         WHERE "organization_id" = $1 AND "project_id" = $2
           AND "deleted_at" IS NULL
       ) s
       CROSS JOIN LATERAL (
         SELECT ${SUMMARY_COLUMNS},
           (count(*) OVER ())::integer AS "total",
           ${pagination.positionColumns}
         FROM "tasks" t
         WHERE t."organization_id" = $1 AND t."project_id" = $2
           AND t."deleted_at" IS NULL
           AND t."status" = s."status"
           AND ${pagination.conditionOrderAndLimit}
       ) first
       ORDER BY first."positionRank", first."createdAt", first."positionId"`,
      pagination.parameters,
    );

    return [...Map.groupBy(rows, ({ status }) => status)].map(
      ([status, columnRows]) => {
        const { items, nextCursor } = pagination.toPage(columnRows);
        return {
          status,
          total: columnRows[0]?.total ?? 0,
          items: items.map(({ total: _total, ...task }) => task),
          nextCursor,
        };
      },
    );
  }

  /**
   * Only `TaskAccessService.lock()` calls it, after locking the organization
   * and the project. Locks nothing if the task is not in the project.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    taskId: string,
    mode: LockMode,
  ): Promise<void> {
    await manager.query(
      `SELECT 1 FROM "tasks"
       WHERE "organization_id" = $1 AND "project_id" = $2 AND "id" = $3
       ${toLockClause(mode)}`,
      [organizationId, projectId, taskId],
    );
  }

  /** The caller must have locked the task as `'exclusive'`. */
  async update(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    task: EditableTask,
  ): Promise<TaskRecord> {
    const [[updated]] = await manager.query<[[TaskRecord], number]>(
      `UPDATE "tasks" t
       SET "title" = $3,
           "description" = $4,
           "status" = $5::text,
           "priority" = $6,
           "due_date" = $7,
           -- It has a date only if it was already done: that one stays.
           "completed_at" = CASE WHEN $5::text = 'DONE'
             THEN COALESCE(t."completed_at", statement_timestamp()) END
       WHERE t."organization_id" = $1 AND t."id" = $2
       RETURNING ${TASK_COLUMNS}`,
      [
        organizationId,
        taskId,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.dueDate,
      ],
    );
    return updated;
  }

  /** The caller must have locked the task as `'exclusive'`. */
  async markDeleted(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "tasks" SET "deleted_at" = statement_timestamp()
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, taskId],
    );
  }
}
