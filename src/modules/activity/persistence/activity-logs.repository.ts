import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  ActivityEntry,
  RecordActivityInput,
} from '../application/activity.types.js';

/** Append-only repository: activity entries are never updated or deleted. */
@Injectable()
export class ActivityLogsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** From the newest to the oldest. */
  async listForOrganization(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    const pagination = paginate({
      dateColumn: 'a."created_at"',
      idColumn: 'a."id"',
      direction: 'DESC',
      page,
      parameters: [organizationId],
    });
    const rows = await this.dataSource.query<
      Array<ActivityEntry & PositionedRow>
    >(
      `SELECT
         a."id",
         a."project_id" AS "projectId",
         a."action",
         a."resource_type" AS "resourceType",
         a."resource_id" AS "resourceId",
         a."actor_user_id" AS "actorUserId",
         a."metadata",
         a."created_at" AS "createdAt",
         ${pagination.positionColumns}
       FROM "activity_logs" a
       WHERE a."organization_id" = $1
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * `created_at` is the current time, not `now()`, the one when the transaction
   * began: as the organization is locked, the order by date is the order of the
   * changes.
   */
  async insert(
    manager: EntityManager,
    entry: RecordActivityInput,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "activity_logs" (
         "organization_id",
         "project_id",
         "actor_user_id",
         "action",
         "resource_type",
         "resource_id",
         "metadata",
         "created_at"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, clock_timestamp())`,
      [
        entry.organizationId,
        entry.projectId ?? null,
        entry.actorUserId,
        entry.action,
        entry.resourceType,
        entry.resourceId,
        entry.metadata === undefined ? null : JSON.stringify(entry.metadata),
      ],
    );
  }
}
