import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { TestProjectIds } from './projects.js';

export interface NewTestTask {
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
  readonly priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  readonly dueDate?: string | null;
  readonly deleted?: boolean;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

/**
 * Straight into the database, without activity or rate limits. `createdBy` must
 * have a membership in the organization, active or not.
 */
export async function insertTask(
  app: INestApplication,
  { organizationId, projectId }: TestProjectIds,
  createdBy: string,
  {
    title = 'Launch',
    description = null,
    status = 'TODO',
    priority = 'MEDIUM',
    dueDate = null,
    deleted = false,
    createdAt = 'now',
  }: NewTestTask = {},
): Promise<string> {
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "tasks"
       ("organization_id", "project_id", "created_by_user_id", "title",
        "description", "status", "priority", "due_date", "completed_at",
        "deleted_at", "created_at")
     VALUES ($1, $2, $3, $4, $5, $6::text, $7, $8,
       CASE WHEN $6::text = 'DONE' THEN now() END,
       CASE WHEN $9 THEN now() END, $10)
     RETURNING "id"`,
    [
      organizationId,
      projectId,
      createdBy,
      title,
      description,
      status,
      priority,
      dueDate,
      deleted,
      createdAt,
    ],
  );
  return id;
}

/**
 * Straight into the database, without activity. `userId` must participate in
 * the project, and assigns the task to themselves.
 */
export async function insertAssignment(
  app: INestApplication,
  { organizationId, projectId }: TestProjectIds,
  taskId: string,
  userId: string,
  /** A PostgreSQL date. */
  assignedAt = 'now',
): Promise<void> {
  await app.get(DataSource).query(
    `INSERT INTO "task_assignments"
       ("organization_id", "project_id", "task_id", "user_id",
        "assigned_by_user_id", "assigned_at")
     VALUES ($1, $2, $3, $4, $4, $5)`,
    [organizationId, projectId, taskId, userId, assignedAt],
  );
}
