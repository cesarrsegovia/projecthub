import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { TeamMembershipRecord } from '../application/teams.types.js';

const TEAM_MEMBERSHIP_COLUMNS = `
         tm."user_id" AS "userId",
         tm."is_lead" AS "isLead",
         tm."joined_at" AS "joinedAt"`;

/**
 * Every write method expects the caller to have locked the organization
 * (shared) and the team (exclusive) first (ADR-0006), or only the organization
 * (exclusive) for `removeAllOf()`.
 */
@Injectable()
export class TeamMembershipsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** Returns `undefined` if the user is not in the team. */
  async findByTeamAndUser(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    userId: string,
  ): Promise<TeamMembershipRecord | undefined> {
    const [membership] = await manager.query<TeamMembershipRecord[]>(
      `SELECT ${TEAM_MEMBERSHIP_COLUMNS}
       FROM "team_memberships" tm
       WHERE tm."organization_id" = $1
         AND tm."team_id" = $2
         AND tm."user_id" = $3`,
      [organizationId, teamId, userId],
    );
    return membership;
  }

  /**
   * Inserts a new team membership, using `clock_timestamp()` so `joined_at`
   * reflects when the row is saved even if the transaction waited for a lock.
   */
  async insert(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    userId: string,
    isLead: boolean,
  ): Promise<TeamMembershipRecord> {
    const [created] = await manager.query<[TeamMembershipRecord]>(
      `INSERT INTO "team_memberships" AS tm
         ("organization_id", "team_id", "user_id", "is_lead", "joined_at")
       VALUES ($1, $2, $3, $4, clock_timestamp())
       RETURNING ${TEAM_MEMBERSHIP_COLUMNS}`,
      [organizationId, teamId, userId, isLead],
    );
    return created;
  }

  /** Updates `is_lead` for an existing team membership. */
  async setIsLead(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    userId: string,
    isLead: boolean,
  ): Promise<TeamMembershipRecord> {
    const [[updated]] = await manager.query<[[TeamMembershipRecord], number]>(
      `UPDATE "team_memberships" tm
       SET "is_lead" = $4
       WHERE tm."organization_id" = $1
         AND tm."team_id" = $2
         AND tm."user_id" = $3
       RETURNING ${TEAM_MEMBERSHIP_COLUMNS}`,
      [organizationId, teamId, userId, isLead],
    );
    return updated;
  }

  /**
   * Physically deletes the team membership (ADR-0002) and returns the canonical
   * `userId`, or `undefined` if the user was not in the team.
   */
  async remove(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    userId: string,
  ): Promise<string | undefined> {
    const [[removed]] = await manager.query<
      [Array<{ userId: string }>, number]
    >(
      `DELETE FROM "team_memberships"
       WHERE "organization_id" = $1
         AND "team_id" = $2
         AND "user_id" = $3
       RETURNING "user_id" AS "userId"`,
      [organizationId, teamId, userId],
    );
    return removed?.userId;
  }

  /**
   * Takes the person out of every team of the organization, also the archived
   * ones, and returns the ids of those teams.
   */
  async removeAllOf(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<string[]> {
    const [removed] = await manager.query<[Array<{ teamId: string }>, number]>(
      `DELETE FROM "team_memberships"
       WHERE "organization_id" = $1 AND "user_id" = $2
       RETURNING "team_id" AS "teamId"`,
      [organizationId, userId],
    );
    return removed.map(({ teamId }) => teamId);
  }

  /** Everyone in the team, in no particular order. */
  async listUserIds(organizationId: string, teamId: string): Promise<string[]> {
    const rows = await this.dataSource.query<Array<{ userId: string }>>(
      `SELECT "user_id" AS "userId"
       FROM "team_memberships"
       WHERE "organization_id" = $1 AND "team_id" = $2`,
      [organizationId, teamId],
    );
    return rows.map(({ userId }) => userId);
  }

  /** The teams that the person is in, without the archived ones. */
  async listActiveTeamIds(
    organizationId: string,
    userId: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<string[]> {
    const rows = await executor.query<Array<{ teamId: string }>>(
      `SELECT tm."team_id" AS "teamId"
       FROM "team_memberships" tm
       JOIN "teams" t
         ON t."organization_id" = tm."organization_id"
         AND t."id" = tm."team_id"
       WHERE tm."organization_id" = $1
         AND tm."user_id" = $2
         AND t."archived_at" IS NULL`,
      [organizationId, userId],
    );
    return rows.map(({ teamId }) => teamId);
  }

  /**
   * The memberships of `userIds` in the team, from the oldest to the newest.
   * The filter is part of the query, so that every page but the last one is
   * full.
   */
  async list(
    organizationId: string,
    teamId: string,
    userIds: readonly string[],
    page: PageRequest,
  ): Promise<Page<TeamMembershipRecord>> {
    const pagination = paginate({
      dateColumn: 'tm."joined_at"',
      idColumn: 'tm."user_id"',
      direction: 'ASC',
      page,
      parameters: [organizationId, teamId, userIds],
    });
    const rows = await this.dataSource.query<
      Array<TeamMembershipRecord & PositionedRow>
    >(
      `SELECT ${TEAM_MEMBERSHIP_COLUMNS},
         ${pagination.positionColumns}
       FROM "team_memberships" tm
       WHERE tm."organization_id" = $1
         AND tm."team_id" = $2
         AND tm."user_id" = ANY($3::uuid[])
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }
}
