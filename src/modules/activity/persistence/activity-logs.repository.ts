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

  /** From the newest to the oldest, also the ones of its projects. */
  listForOrganization(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    return this.list('a."organization_id" = $1', [organizationId], page);
  }

  /** From the newest to the oldest. */
  listForProject(
    organizationId: string,
    projectId: string,
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    return this.list(
      'a."organization_id" = $1 AND a."project_id" = $2',
      [organizationId, projectId],
      page,
    );
  }

  async insert(
    manager: EntityManager,
    entry: RecordActivityInput,
  ): Promise<void> {
    await this.insertMany(manager, [entry]);
  }

  /**
   * One statement for any number of entries. `created_at` is the current time,
   * not `now()`, the one when the transaction began, which may have waited for a
   * lock since then. The order by date is the one in which the facts were
   * recorded. It is also the order of the changes only between transactions that
   * exclude each other: most lock the organization as shared (ADR-0006), so two
   * at once may be committed in another order.
   */
  async insertMany(
    manager: EntityManager,
    entries: readonly RecordActivityInput[],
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
       SELECT e.*, clock_timestamp()
       FROM unnest(
         $1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::uuid[],
         $7::jsonb[]
       ) e`,
      [
        entries.map(({ organizationId }) => organizationId),
        entries.map(({ projectId }) => projectId ?? null),
        entries.map(({ actorUserId }) => actorUserId),
        entries.map(({ action }) => action),
        entries.map(({ resourceType }) => resourceType),
        entries.map(({ resourceId }) => resourceId),
        entries.map(({ metadata }) =>
          metadata === undefined ? null : JSON.stringify(metadata),
        ),
      ],
    );
  }

  /** `filter` is never a value of the request: those go in `parameters`. */
  private async list(
    filter: string,
    parameters: readonly unknown[],
    page: PageRequest,
  ): Promise<Page<ActivityEntry>> {
    const pagination = paginate({
      dateColumn: 'a."created_at"',
      idColumn: 'a."id"',
      direction: 'DESC',
      page,
      parameters,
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
       WHERE ${filter}
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }
}
