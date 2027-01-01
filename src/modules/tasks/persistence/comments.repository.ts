import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { CommentRecord } from '../application/comments/comments.types.js';

// An update always dates it later, and only the content is updated while it is
// not deleted.
const COMMENT_COLUMNS = `
         c."id",
         c."task_id" AS "taskId",
         c."author_user_id" AS "authorUserId",
         c."content",
         c."updated_at" <> c."created_at" AS "isEdited",
         c."created_at" AS "createdAt",
         c."updated_at" AS "updatedAt"`;

/**
 * None of these methods decides the access, nor looks at whether the task was
 * deleted. The deleted comments do not exist.
 */
@Injectable()
export class CommentsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** The caller must have locked the task. */
  async insert(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    authorUserId: string,
    content: string,
  ): Promise<CommentRecord> {
    const [inserted] = await manager.query<[CommentRecord]>(
      `INSERT INTO "task_comments" AS c
         ("organization_id", "task_id", "author_user_id", "content")
       VALUES ($1, $2, $3, $4)
       RETURNING ${COMMENT_COLUMNS}`,
      [organizationId, taskId, authorUserId, content],
    );
    return inserted;
  }

  async find(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    commentId: string,
  ): Promise<CommentRecord | undefined> {
    const [comment] = await manager.query<CommentRecord[]>(
      `SELECT ${COMMENT_COLUMNS}
       FROM "task_comments" c
       WHERE c."organization_id" = $1 AND c."task_id" = $2 AND c."id" = $3
         AND c."deleted_at" IS NULL`,
      [organizationId, taskId, commentId],
    );
    return comment;
  }

  /** From the oldest to the newest. */
  async list(
    organizationId: string,
    taskId: string,
    page: PageRequest,
  ): Promise<Page<CommentRecord>> {
    const pagination = paginate({
      dateColumn: 'c."created_at"',
      idColumn: 'c."id"',
      direction: 'ASC',
      page,
      parameters: [organizationId, taskId],
    });
    const rows = await this.dataSource.query<
      Array<CommentRecord & PositionedRow>
    >(
      `SELECT ${COMMENT_COLUMNS},
         ${pagination.positionColumns}
       FROM "task_comments" c
       WHERE c."organization_id" = $1 AND c."task_id" = $2
         AND c."deleted_at" IS NULL
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * Only `CommentAccessService.lock()` calls it, after locking the task. Locks
   * nothing if the comment is not in the task.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    taskId: string,
    commentId: string,
  ): Promise<void> {
    await manager.query(
      `SELECT 1 FROM "task_comments"
       WHERE "organization_id" = $1 AND "task_id" = $2 AND "id" = $3
       FOR UPDATE`,
      [organizationId, taskId, commentId],
    );
  }

  /** The caller must have locked the comment. */
  async update(
    manager: EntityManager,
    organizationId: string,
    commentId: string,
    content: string,
  ): Promise<CommentRecord> {
    const [[updated]] = await manager.query<[[CommentRecord], number]>(
      `UPDATE "task_comments" c SET "content" = $3
       WHERE c."organization_id" = $1 AND c."id" = $2
       RETURNING ${COMMENT_COLUMNS}`,
      [organizationId, commentId, content],
    );
    return updated;
  }

  /** The caller must have locked the comment. */
  async markDeleted(
    manager: EntityManager,
    organizationId: string,
    commentId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "task_comments" SET "deleted_at" = statement_timestamp()
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, commentId],
    );
  }
}
