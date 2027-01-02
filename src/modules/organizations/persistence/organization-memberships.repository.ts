import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../common/access/index.js';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { Membership } from '../application/members/members.types.js';

const MEMBERSHIP_COLUMNS = `
         m."user_id" AS "userId",
         m."role",
         m."joined_at" AS "joinedAt"`;

export interface ActiveMembersCount {
  readonly organizationId: string;
  readonly members: number;
  /** Also counted in `members`. */
  readonly owners: number;
}

@Injectable()
export class OrganizationMembershipsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async insertActive(
    manager: EntityManager,
    organizationId: string,
    userId: string,
    role: OrganizationRole,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "status")
       VALUES ($1, $2, $3, 'ACTIVE')`,
      [organizationId, userId, role],
    );
  }

  /**
   * Creates the membership, or activates again the revoked one. Returns false,
   * without changing it, if it is already active. The caller must have locked
   * the organization.
   */
  async activate(
    manager: EntityManager,
    organizationId: string,
    userId: string,
    role: OrganizationRole,
  ): Promise<boolean> {
    // `joined_at` is not `now()`, the time when the transaction began: the
    // membership may have been revoked while it was waiting.
    const activated = await manager.query<unknown[]>(
      `INSERT INTO "organization_memberships" AS m
         ("organization_id", "user_id", "role", "status", "joined_at")
       VALUES ($1, $2, $3, 'ACTIVE', clock_timestamp())
       ON CONFLICT ("organization_id", "user_id") DO UPDATE
       SET "role" = EXCLUDED."role",
           "status" = EXCLUDED."status",
           "joined_at" = EXCLUDED."joined_at",
           "revoked_at" = NULL
       WHERE m."status" = 'REVOKED'
       RETURNING m."id"`,
      [organizationId, userId, role],
    );
    return activated.length === 1;
  }

  /** From the oldest to the newest. */
  async listActive(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<Membership>> {
    const pagination = paginate({
      dateColumn: 'm."joined_at"',
      idColumn: 'm."id"',
      direction: 'ASC',
      page,
      parameters: [organizationId],
    });
    const rows = await this.dataSource.query<Array<Membership & PositionedRow>>(
      `SELECT ${MEMBERSHIP_COLUMNS},
         ${pagination.positionColumns}
       FROM "organization_memberships" m
       WHERE m."organization_id" = $1
         AND m."status" = 'ACTIVE'
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * Active memberships of `organizationId` among `userIds`, in no particular
   * order. Inside a transaction, pass its `manager`.
   */
  async findActiveByUsers(
    organizationId: string,
    userIds: readonly string[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<Membership[]> {
    return executor.query<Membership[]>(
      `SELECT ${MEMBERSHIP_COLUMNS}
       FROM "organization_memberships" m
       WHERE m."organization_id" = $1
         AND m."user_id" = ANY($2::uuid[])
         AND m."status" = 'ACTIVE'`,
      [organizationId, userIds],
    );
  }

  /** To change it, the caller must have locked the organization. */
  async findActive(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<Membership | undefined> {
    const [membership] = await this.findActiveByUsers(
      organizationId,
      [userId],
      manager,
    );
    return membership;
  }

  /**
   * How many active members, and how many of them are owners, each organization
   * has. Omits the ones without any. Inside a transaction, pass its `manager`.
   */
  async countActive(
    organizationIds: readonly string[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<ActiveMembersCount[]> {
    return executor.query<ActiveMembersCount[]>(
      `SELECT
         "organization_id" AS "organizationId",
         count(*)::int AS "members",
         (count(*) FILTER (WHERE "role" = 'OWNER'))::int AS "owners"
       FROM "organization_memberships"
       WHERE "organization_id" = ANY($1::uuid[]) AND "status" = 'ACTIVE'
       GROUP BY "organization_id"`,
      [organizationIds],
    );
  }

  /** The caller must have locked the organization. */
  async setRole(
    manager: EntityManager,
    organizationId: string,
    userId: string,
    role: OrganizationRole,
  ): Promise<void> {
    await manager.query(
      `UPDATE "organization_memberships" SET "role" = $3
       WHERE "organization_id" = $1 AND "user_id" = $2`,
      [organizationId, userId, role],
    );
  }

  /** The caller must have locked the organization. */
  async revoke(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<void> {
    // Not `now()`, the time when the transaction began: it may have waited.
    await manager.query(
      `UPDATE "organization_memberships"
       SET "status" = 'REVOKED', "revoked_at" = clock_timestamp()
       WHERE "organization_id" = $1 AND "user_id" = $2`,
      [organizationId, userId],
    );
  }
}
