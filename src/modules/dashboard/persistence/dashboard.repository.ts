import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { MyTask, TaskCounts } from '../application/dashboard.types.js';
import { FIRST_DAY, WITHOUT_DUE_DATE_RANK } from '../domain/due-date-rank.js';

export interface AssignedTasksQuery {
  readonly organizationId: string;
  readonly userId: string;
  /** `YYYY-MM-DD`. */
  readonly today: string;
  readonly page: PageRequest;
}

/**
 * Reads the tables of other modules, which only `dashboard` can do, and never
 * writes. It does not decide the access: `ProjectAccessService` does.
 */
@Injectable()
export class DashboardRepository {
  constructor(private readonly dataSource: DataSource) {}

  async readClock(): Promise<Date> {
    const [{ now }] = await this.dataSource.query<[{ now: Date }]>(
      'SELECT now() AS "now"',
    );
    return now;
  }

  /** By the id of the project. The ones without tasks are left out. */
  async countTasksByProject(
    organizationId: string,
    projectIds: readonly string[],
    today: string,
  ): Promise<Map<string, TaskCounts>> {
    const rows = await this.dataSource.query<
      Array<TaskCounts & { readonly projectId: string }>
    >(
      `SELECT t."project_id" AS "projectId",
         (count(*) FILTER (WHERE t."status" <> 'DONE'))::integer AS "pending",
         (count(*) FILTER (
           WHERE t."status" <> 'DONE' AND t."due_date" < $3::date
         ))::integer AS "overdue",
         (count(*) FILTER (WHERE t."status" = 'DONE'))::integer AS "completed"
       FROM "tasks" t
       WHERE t."organization_id" = $1 AND t."project_id" = ANY($2::uuid[])
         AND t."deleted_at" IS NULL
       GROUP BY t."project_id"`,
      [organizationId, projectIds, today],
    );
    return new Map(rows.map(({ projectId, ...counts }) => [projectId, counts]));
  }

  /**
   * The ones that are not done, in projects that are not archived. By due date,
   * with the ones without it at the end, and then from the oldest to the
   * newest. Whoever has an assignment participates in the project (RN-14), so
   * they can see it.
   */
  async listOpenTasksAssignedTo({
    organizationId,
    userId,
    today,
    page,
  }: AssignedTasksQuery): Promise<Page<MyTask>> {
    const pagination = paginate({
      rankColumn: `COALESCE(t."due_date" - DATE '${FIRST_DAY}' + 1, ${WITHOUT_DUE_DATE_RANK})`,
      dateColumn: 't."created_at"',
      idColumn: 't."id"',
      direction: 'ASC',
      page,
      parameters: [organizationId, userId, today],
    });
    const rows = await this.dataSource.query<Array<MyTask & PositionedRow>>(
      `SELECT t."id",
         t."title",
         t."status",
         t."priority",
         t."due_date" AS "dueDate",
         COALESCE(t."due_date" < $3::date, FALSE) AS "overdue",
         json_build_object('id', p."id", 'name', p."name") AS "project",
         ${pagination.positionColumns}
       FROM "task_assignments" a
       JOIN "tasks" t
         ON t."organization_id" = a."organization_id"
         AND t."project_id" = a."project_id"
         AND t."id" = a."task_id"
       JOIN "projects" p
         ON p."organization_id" = t."organization_id"
         AND p."id" = t."project_id"
       WHERE a."organization_id" = $1 AND a."user_id" = $2
         AND t."deleted_at" IS NULL
         AND t."status" <> 'DONE'
         AND p."archived_at" IS NULL
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }
}
