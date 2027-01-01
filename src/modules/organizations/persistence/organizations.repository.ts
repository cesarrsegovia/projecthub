import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  MemberOrganization,
  OrganizationLockMode,
} from '../application/organizations.types.js';

const MEMBER_ORGANIZATION_COLUMNS = `
         o."id",
         o."name",
         o."slug",
         m."role",
         o."archived_at" AS "archivedAt",
         o."created_at" AS "createdAt"`;

export type NewOrganization = Pick<MemberOrganization, 'name' | 'slug'>;
export type InsertedOrganization = Omit<MemberOrganization, 'role'>;

export interface LockedOrganization {
  readonly isArchived: boolean;
}

@Injectable()
export class OrganizationsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns `undefined` if the slug is taken. If a simultaneous transaction is
   * saving the same one, it waits for the outcome.
   */
  async insertIfSlugIsFree(
    manager: EntityManager,
    { name, slug }: NewOrganization,
  ): Promise<InsertedOrganization | undefined> {
    const [organization] = await manager.query<InsertedOrganization[]>(
      `INSERT INTO "organizations" ("name", "slug")
       VALUES ($1, $2)
       ON CONFLICT ("slug") DO NOTHING
       RETURNING
         "id",
         "name",
         "slug",
         "archived_at" AS "archivedAt",
         "created_at" AS "createdAt"`,
      [name, slug],
    );
    return organization;
  }

  /**
   * Returns `undefined` if the organization does not exist or the user is not
   * an active member. Inside a transaction, pass its `manager`.
   */
  async findForMember(
    organizationId: string,
    userId: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<MemberOrganization | undefined> {
    const [organization] = await executor.query<MemberOrganization[]>(
      `SELECT ${MEMBER_ORGANIZATION_COLUMNS}
       FROM "organizations" o
       JOIN "organization_memberships" m ON m."organization_id" = o."id"
       WHERE o."id" = $1 AND m."user_id" = $2 AND m."status" = 'ACTIVE'`,
      [organizationId, userId],
    );
    return organization;
  }

  /** From the oldest to the newest, including the archived ones. */
  async listForMember(
    userId: string,
    page: PageRequest,
  ): Promise<Page<MemberOrganization>> {
    const pagination = paginate({
      dateColumn: 'o."created_at"',
      idColumn: 'o."id"',
      direction: 'ASC',
      page,
      parameters: [userId],
    });
    const rows = await this.dataSource.query<
      Array<MemberOrganization & PositionedRow>
    >(
      `SELECT ${MEMBER_ORGANIZATION_COLUMNS},
         ${pagination.positionColumns}
       FROM "organizations" o
       JOIN "organization_memberships" m ON m."organization_id" = o."id"
       WHERE m."user_id" = $1
         AND m."status" = 'ACTIVE'
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * `'exclusive'` (`FOR UPDATE`) waits for whoever has it locked, shared or
   * exclusive. `'shared'` (`FOR SHARE`) waits only for an exclusive lock or a
   * change not yet saved: shared locks do not wait for each other. Returns
   * `undefined` if it does not exist. The lock lasts until the transaction
   * ends. It does not check any membership:
   * `OrganizationAccessService.lock()` does.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    mode: OrganizationLockMode,
  ): Promise<LockedOrganization | undefined> {
    const lockClause = mode === 'exclusive' ? 'FOR UPDATE' : 'FOR SHARE';
    const [organization] = await manager.query<LockedOrganization[]>(
      `SELECT "archived_at" IS NOT NULL AS "isArchived"
       FROM "organizations" WHERE "id" = $1
       ${lockClause}`,
      [organizationId],
    );
    return organization;
  }

  /** The caller must have locked the organization. */
  async setName(
    manager: EntityManager,
    organizationId: string,
    name: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "organizations" SET "name" = $2 WHERE "id" = $1`,
      [organizationId, name],
    );
  }

  /** The caller must have locked the organization. Returns the date. */
  async archive(manager: EntityManager, organizationId: string): Promise<Date> {
    const [[{ archivedAt }]] = await manager.query<
      [[{ archivedAt: Date }], number]
    >(
      `UPDATE "organizations" SET "archived_at" = clock_timestamp()
       WHERE "id" = $1
       RETURNING "archived_at" AS "archivedAt"`,
      [organizationId],
    );
    return archivedAt;
  }

  /** The caller must have locked the organization. */
  async restore(manager: EntityManager, organizationId: string): Promise<void> {
    await manager.query(
      `UPDATE "organizations" SET "archived_at" = NULL WHERE "id" = $1`,
      [organizationId],
    );
  }
}
