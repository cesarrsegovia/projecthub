import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { ProjectMembershipRecord } from '../application/projects.types.js';
import type { ProjectRole } from '../domain/project-attributes.js';

const PROJECT_MEMBERSHIP_COLUMNS = `
         pm."user_id" AS "userId",
         pm."role",
         pm."joined_at" AS "joinedAt"`;

/**
 * Every write method expects the caller to have locked the organization
 * (shared) and the project (exclusive) first, or to have just created the
 * project (ADR-0006). `removeAllOf()` needs only the organization (exclusive).
 */
@Injectable()
export class ProjectMembershipsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async find(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
  ): Promise<ProjectMembershipRecord | undefined> {
    const [found] = await manager.query<ProjectMembershipRecord[]>(
      `SELECT ${PROJECT_MEMBERSHIP_COLUMNS}
       FROM "project_memberships" pm
       WHERE pm."organization_id" = $1
         AND pm."project_id" = $2
         AND pm."user_id" = $3`,
      [organizationId, projectId, userId],
    );
    return found;
  }

  /** `joined_at` is the current time: the transaction may have waited. */
  async insert(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMembershipRecord> {
    const [inserted] = await manager.query<[ProjectMembershipRecord]>(
      `INSERT INTO "project_memberships" AS pm
         ("organization_id", "project_id", "user_id", "role", "joined_at")
       VALUES ($1, $2, $3, $4, clock_timestamp())
       RETURNING ${PROJECT_MEMBERSHIP_COLUMNS}`,
      [organizationId, projectId, userId, role],
    );
    return inserted;
  }

  /** The person must participate in the project. */
  async setRole(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
    role: ProjectRole,
  ): Promise<ProjectMembershipRecord> {
    const [[updated]] = await manager.query<
      [[ProjectMembershipRecord], number]
    >(
      `UPDATE "project_memberships" pm
       SET "role" = $4
       WHERE pm."organization_id" = $1
         AND pm."project_id" = $2
         AND pm."user_id" = $3
       RETURNING ${PROJECT_MEMBERSHIP_COLUMNS}`,
      [organizationId, projectId, userId, role],
    );
    return updated;
  }

  async remove(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    userId: string,
  ): Promise<void> {
    await manager.query(
      `DELETE FROM "project_memberships"
       WHERE "organization_id" = $1 AND "project_id" = $2 AND "user_id" = $3`,
      [organizationId, projectId, userId],
    );
  }

  /**
   * Takes the person out of every project of the organization, also the
   * archived ones, and returns the ids of those projects. Their assignments
   * must have been removed before.
   */
  async removeAllOf(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<string[]> {
    const [removed] = await manager.query<
      [Array<{ projectId: string }>, number]
    >(
      `DELETE FROM "project_memberships"
       WHERE "organization_id" = $1 AND "user_id" = $2
       RETURNING "project_id" AS "projectId"`,
      [organizationId, userId],
    );
    return removed.map(({ projectId }) => projectId);
  }

  /** Everyone in the project, in no particular order. */
  async listUserIds(
    organizationId: string,
    projectId: string,
  ): Promise<string[]> {
    const rows = await this.dataSource.query<Array<{ userId: string }>>(
      `SELECT "user_id" AS "userId"
       FROM "project_memberships"
       WHERE "organization_id" = $1 AND "project_id" = $2`,
      [organizationId, projectId],
    );
    return rows.map(({ userId }) => userId);
  }

  /** Who of `userIds` has one of `roles`. Inside a transaction, pass its `manager`. */
  async listUserIdsWithRoles(
    organizationId: string,
    projectId: string,
    userIds: readonly string[],
    roles: readonly ProjectRole[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<string[]> {
    const rows = await executor.query<Array<{ userId: string }>>(
      `SELECT "user_id" AS "userId"
       FROM "project_memberships"
       WHERE "organization_id" = $1
         AND "project_id" = $2
         AND "user_id" = ANY($3::uuid[])
         AND "role" = ANY($4::text[])`,
      [organizationId, projectId, userIds, roles],
    );
    return rows.map(({ userId }) => userId);
  }

  /**
   * The memberships of `userIds` in the project, from the oldest to the newest.
   * The filter is part of the query, so that every page but the last one is
   * full.
   */
  async list(
    organizationId: string,
    projectId: string,
    userIds: readonly string[],
    page: PageRequest,
  ): Promise<Page<ProjectMembershipRecord>> {
    const pagination = paginate({
      dateColumn: 'pm."joined_at"',
      idColumn: 'pm."user_id"',
      direction: 'ASC',
      page,
      parameters: [organizationId, projectId, userIds],
    });
    const rows = await this.dataSource.query<
      Array<ProjectMembershipRecord & PositionedRow>
    >(
      `SELECT ${PROJECT_MEMBERSHIP_COLUMNS},
         ${pagination.positionColumns}
       FROM "project_memberships" pm
       WHERE pm."organization_id" = $1
         AND pm."project_id" = $2
         AND pm."user_id" = ANY($3::uuid[])
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }
}
