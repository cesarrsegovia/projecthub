import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface NewTestComment {
  readonly content?: string;
  readonly deleted?: boolean;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

/**
 * Straight into the database, without activity or rate limits. `authorUserId`
 * must have a membership in the organization, active or not. It is not edited.
 */
export async function insertComment(
  app: INestApplication,
  { organizationId }: { readonly organizationId: string },
  taskId: string,
  authorUserId: string,
  {
    content = 'Looks good',
    deleted = false,
    createdAt = 'now',
  }: NewTestComment = {},
): Promise<string> {
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "task_comments"
       ("organization_id", "task_id", "author_user_id", "content",
        "deleted_at", "created_at", "updated_at")
     VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END, $6, $6)
     RETURNING "id"`,
    [organizationId, taskId, authorUserId, content, deleted, createdAt],
  );
  return id;
}
