import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Of a person in a project. */
export interface RemovedAssignments {
  readonly projectId: string;
  readonly count: number;
}

/**
 * What is read of the assignments with each task is in `TasksRepository`. None
 * of these methods decides the access.
 */
@Injectable()
export class TaskAssignmentsRepository {
  /** `undefined` if the person is not assigned to the task. */
  async findAssignedAt(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    userId: string,
  ): Promise<Date | undefined> {
    const [found] = await manager.query<Array<{ assignedAt: Date }>>(
      `SELECT "assigned_at" AS "assignedAt" FROM "task_assignments"
       WHERE "organization_id" = $1 AND "task_id" = $2 AND "user_id" = $3`,
      [organizationId, taskId, userId],
    );
    return found?.assignedAt;
  }

  /**
   * The caller must have locked the task as `'exclusive'`. `assigned_at` is not
   * the time when the transaction began: it may have waited for the lock, and
   * it decides the order of the assignees.
   */
  async insert(
    manager: EntityManager,
    assignment: {
      readonly organizationId: string;
      readonly projectId: string;
      readonly taskId: string;
      readonly userId: string;
      readonly assignedByUserId: string;
    },
  ): Promise<Date> {
    const [{ assignedAt }] = await manager.query<[{ assignedAt: Date }]>(
      `INSERT INTO "task_assignments"
         ("organization_id", "project_id", "task_id", "user_id",
          "assigned_by_user_id", "assigned_at")
       VALUES ($1, $2, $3, $4, $5, statement_timestamp())
       RETURNING "assigned_at" AS "assignedAt"`,
      [
        assignment.organizationId,
        assignment.projectId,
        assignment.taskId,
        assignment.userId,
        assignment.assignedByUserId,
      ],
    );
    return assignedAt;
  }

  /**
   * The caller must have locked the task as `'exclusive'`. Returns the id of the
   * person as it is saved, or `undefined` if they were not assigned.
   */
  async remove(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    userId: string,
  ): Promise<string | undefined> {
    const [[removed]] = await manager.query<
      [Array<{ userId: string }>, number]
    >(
      `DELETE FROM "task_assignments"
       WHERE "organization_id" = $1 AND "task_id" = $2 AND "user_id" = $3
       RETURNING "user_id" AS "userId"`,
      [organizationId, taskId, userId],
    );
    return removed?.userId;
  }

  /**
   * Every assignment of a person in a project, also the ones of deleted tasks,
   * and returns how many there were. The caller must have locked the project as
   * `'exclusive'`: nobody else is writing in its tasks.
   */
  async removeAllOf(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
  ): Promise<number> {
    const [, count] = await manager.query<[unknown[], number]>(
      `DELETE FROM "task_assignments"
       WHERE "organization_id" = $1 AND "project_id" = $2 AND "user_id" = $3`,
      [organizationId, projectId, userId],
    );
    return count;
  }

  /**
   * Every assignment of a person in the organization, also the ones of deleted
   * tasks and archived projects. Returns how many there were in each project
   * that had any. The caller must have locked the organization as `'exclusive'`.
   */
  async removeAllInOrganization(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<RemovedAssignments[]> {
    return manager.query<RemovedAssignments[]>(
      `WITH removed AS (
         DELETE FROM "task_assignments"
         WHERE "organization_id" = $1 AND "user_id" = $2
         RETURNING "project_id"
       )
       SELECT "project_id" AS "projectId", count(*)::int AS "count"
       FROM removed
       GROUP BY "project_id"`,
      [organizationId, userId],
    );
  }
}
