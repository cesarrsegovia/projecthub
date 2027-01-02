import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { buildDatabaseOptions } from '../src/common/database/database.options.js';
import { TransactionRunner } from '../src/common/database/index.js';
import * as activityPublicApi from '../src/modules/activity/index.js';
import { ActivityService } from '../src/modules/activity/index.js';
import { ActivityLog } from '../src/modules/activity/persistence/activity-log.entity.js';
import { ActivityLogsRepository } from '../src/modules/activity/persistence/activity-logs.repository.js';
import * as organizationsPublicApi from '../src/modules/organizations/index.js';
import { Invitation } from '../src/modules/organizations/persistence/invitation.entity.js';
import { InvitationsRepository } from '../src/modules/organizations/persistence/invitations.repository.js';
import { OrganizationMembership } from '../src/modules/organizations/persistence/organization-membership.entity.js';
import { OrganizationMembershipsRepository } from '../src/modules/organizations/persistence/organization-memberships.repository.js';
import { Organization } from '../src/modules/organizations/persistence/organization.entity.js';
import { OrganizationsRepository } from '../src/modules/organizations/persistence/organizations.repository.js';
import { captureError } from './support/capture-error.js';
import { runMigrations } from './support/run-migrations.js';
import { useTestEnv } from './support/test-env.js';

describe('Organizations and activity schema, constraints, triggers, migrations, and service', () => {
  useTestEnv();

  let app: INestApplication;
  let dataSource: DataSource;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await app.close();
  });

  async function insertUser(email = 'ana@example.com'): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
       VALUES ($1, '$argon2id$v=19$m=19456,t=2,p=1$salt$hash', 'Ana', 'García', 'ACTIVE')
       RETURNING "id"`,
      [email],
    );
    return row.id;
  }

  async function insertOrganization(
    slug = 'acme-corp',
    name = 'Acme Corp',
  ): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "organizations" ("name", "slug")
       VALUES ($1, $2)
       RETURNING "id"`,
      [name, slug],
    );
    return row.id;
  }

  async function insertMembership(
    organizationId: string,
    userId: string,
    role = 'OWNER',
    status = 'ACTIVE',
    revokedAt: Date | null = null,
  ): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "organization_memberships" (
         "organization_id",
         "user_id",
         "role",
         "status",
         "revoked_at"
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING "id"`,
      [organizationId, userId, role, status, revokedAt],
    );
    return row.id;
  }

  async function backdateUpdatedAt(
    ds: DataSource,
    table:
      'users' | 'organizations' | 'organization_memberships' | 'invitations',
    whereSql: string,
    params: unknown[],
  ): Promise<void> {
    await ds.transaction(async (manager) => {
      await manager.query(
        `ALTER TABLE "${table}" DISABLE TRIGGER "trg_${table}_set_updated_at"`,
      );
      await manager.query(
        `UPDATE "${table}" SET "updated_at" = now() - interval '1 hour' WHERE ${whereSql}`,
        params,
      );
      await manager.query(
        `ALTER TABLE "${table}" ENABLE TRIGGER "trg_${table}_set_updated_at"`,
      );
    });
  }

  it('does not export persistence entities or repositories from organizations or activity module indexes', () => {
    for (const internal of [
      Organization,
      OrganizationMembership,
      Invitation,
      OrganizationsRepository,
      OrganizationMembershipsRepository,
      InvitationsRepository,
    ]) {
      expect(Object.values(organizationsPublicApi)).not.toContain(internal);
    }
    expect(Object.values(activityPublicApi)).not.toContain(ActivityLog);
    expect(Object.values(activityPublicApi)).not.toContain(
      ActivityLogsRepository,
    );
  });

  it('registers entities with expected relations, cross-module foreign keys, select:false on tokenHash, and zero schema drift', async () => {
    const orgMeta = dataSource.getMetadata(Organization);
    const membershipMeta = dataSource.getMetadata(OrganizationMembership);
    const invitationMeta = dataSource.getMetadata(Invitation);
    const activityMeta = dataSource.getMetadata(ActivityLog);

    expect(orgMeta.relations).toHaveLength(0);
    expect(activityMeta.relations).toHaveLength(0);
    expect(
      activityMeta.columns.some((col) => col.databaseName === 'project_id'),
    ).toBe(true);
    expect(
      activityMeta.columns.some((col) => col.databaseName === 'updated_at'),
    ).toBe(false);

    for (const meta of [membershipMeta, invitationMeta]) {
      expect(meta.relations).toHaveLength(1);
      const relation = meta.relations[0];
      expect(relation?.propertyName).toBe('organization');
      expect(relation?.isEager).toBe(false);
      expect(relation?.isCascadeInsert).toBe(false);
      expect(relation?.isCascadeUpdate).toBe(false);
      expect(relation?.isCascadeRemove).toBe(false);
      expect(relation?.isCascadeSoftRemove).toBe(false);
      expect(relation?.isCascadeRecover).toBe(false);
      expect(relation?.onDelete).toBe('RESTRICT');
    }

    const schemaDiff = await dataSource.driver.createSchemaBuilder().log();
    expect(schemaDiff.upQueries).toEqual([]);

    const userId = await insertUser('inviter@example.com');
    const orgId = await insertOrganization('select-false-org');
    await insertMembership(orgId, userId, 'OWNER');

    const invitationRepo = dataSource.getRepository(Invitation);
    const inserted = await invitationRepo.insert({
      organizationId: orgId,
      invitedEmail: 'guest@example.com',
      role: 'MEMBER',
      tokenHash: 'sha256-invitation-secret-hash',
      invitedByUserId: userId,
      status: 'PENDING',
      expiresAt: new Date('2027-01-15T00:00:00Z'),
      acceptedAt: null,
    });
    const invitationId = inserted.identifiers[0]?.['id'] as string;

    const loaded = await invitationRepo.findOneByOrFail({ id: invitationId });
    expect(loaded.tokenHash).toBeUndefined();
    expect(loaded.organization).toBeUndefined();
  });

  it('enforces uniqueness and allowed characters on organization slugs', async () => {
    await insertOrganization('a');
    await insertOrganization('acme-123-org');

    const duplicateSlug = await captureError(
      insertOrganization('acme-123-org'),
    );
    expect(duplicateSlug).toMatchObject({
      code: '23505',
      constraint: 'uq_organizations_slug',
    });

    for (const invalidSlug of [
      '',
      '-',
      '---',
      '-acme',
      'acme-',
      'Acme',
      'acme_corp',
      'acme corp',
      'ñandu',
      'acme/corp',
    ]) {
      const error = await captureError(insertOrganization(invalidSlug));
      expect(error).toMatchObject({
        code: '23514',
        constraint: 'chk_organizations_slug',
      });
    }
  });

  it('enforces organization_memberships uniqueness, roles, status, revoked_at, and ON DELETE RESTRICT foreign keys', async () => {
    const userId = await insertUser('member@example.com');
    const otherUserId = await insertUser('other@example.com');
    const orgId = await insertOrganization('memberships-org');
    const otherOrgId = await insertOrganization('other-memberships-org');

    await insertMembership(orgId, userId, 'OWNER', 'ACTIVE', null);
    await insertMembership(otherOrgId, userId, 'ADMIN', 'ACTIVE', null);
    await insertMembership(
      orgId,
      otherUserId,
      'PROJECT_MANAGER',
      'REVOKED',
      new Date(),
    );

    const duplicateMembership = await captureError(
      insertMembership(orgId, userId, 'MEMBER', 'ACTIVE', null),
    );
    expect(duplicateMembership).toMatchObject({
      code: '23505',
      constraint: 'uq_organization_memberships_org_user',
    });

    const thirdUserId = await insertUser('third@example.com');
    const invalidRole = await captureError(
      insertMembership(orgId, thirdUserId, 'SUPERADMIN', 'ACTIVE', null),
    );
    expect(invalidRole).toMatchObject({
      code: '23514',
      constraint: 'chk_organization_memberships_role',
    });

    const invalidStatus = await captureError(
      insertMembership(orgId, thirdUserId, 'MEMBER', 'PENDING', null),
    );
    expect(invalidStatus).toMatchObject({
      code: '23514',
      constraint: 'chk_organization_memberships_status',
    });

    const activeWithRevokedAt = await captureError(
      insertMembership(orgId, thirdUserId, 'MEMBER', 'ACTIVE', new Date()),
    );
    expect(activeWithRevokedAt).toMatchObject({
      code: '23514',
      constraint: 'chk_organization_memberships_revoked_at',
    });

    const revokedWithoutRevokedAt = await captureError(
      insertMembership(orgId, thirdUserId, 'MEMBER', 'REVOKED', null),
    );
    expect(revokedWithoutRevokedAt).toMatchObject({
      code: '23514',
      constraint: 'chk_organization_memberships_revoked_at',
    });

    const missingId = '00000000-0000-4000-8000-000000000000';
    const orphanOrg = await captureError(
      insertMembership(missingId, thirdUserId, 'MEMBER', 'ACTIVE', null),
    );
    expect(orphanOrg).toMatchObject({
      code: '23503',
      constraint: 'fk_organization_memberships_organization_id',
    });

    const orphanUser = await captureError(
      insertMembership(orgId, missingId, 'MEMBER', 'ACTIVE', null),
    );
    expect(orphanUser).toMatchObject({
      code: '23503',
      constraint: 'fk_organization_memberships_user_id',
    });

    const deleteOrgError = await captureError(
      dataSource.query(`DELETE FROM "organizations" WHERE "id" = $1`, [orgId]),
    );
    expect(deleteOrgError).toMatchObject({
      code: '23001',
      constraint: 'fk_organization_memberships_organization_id',
    });

    const deleteUserError = await captureError(
      dataSource.query(`DELETE FROM "users" WHERE "id" = $1`, [userId]),
    );
    expect(deleteUserError).toMatchObject({
      code: '23001',
      constraint: 'fk_organization_memberships_user_id',
    });
  });

  it('enforces invitations constraints, pending case-insensitive uniqueness, cross-org inviter rejection, and ON DELETE RESTRICT', async () => {
    const userOrgA = await insertUser('owner-a@example.com');
    const userOrgB = await insertUser('owner-b@example.com');
    const orgA = await insertOrganization('org-a');
    const orgB = await insertOrganization('org-b');
    const membershipAId = await insertMembership(orgA, userOrgA, 'OWNER');
    await insertMembership(orgB, userOrgB, 'OWNER');

    const insertInvitation = (params: {
      organizationId?: string;
      invitedEmail?: string;
      role?: string;
      tokenHash?: string;
      invitedByUserId?: string;
      status?: string;
      acceptedAt?: Date | null;
    }) =>
      dataSource.query(
        `INSERT INTO "invitations" (
           "organization_id",
           "invited_email",
           "role",
           "token_hash",
           "invited_by_user_id",
           "status",
           "expires_at",
           "accepted_at"
         )
         VALUES ($1, $2, $3, $4, $5, $6, now() + interval '7 days', $7)`,
        [
          params.organizationId ?? orgA,
          params.invitedEmail ?? 'guest@example.com',
          params.role ?? 'MEMBER',
          params.tokenHash ?? `hash-${randomUUID()}`,
          params.invitedByUserId ?? userOrgA,
          params.status ?? 'PENDING',
          params.acceptedAt ?? null,
        ],
      );

    await insertInvitation({
      invitedEmail: 'Invitado@Example.COM',
      tokenHash: 'unique-token-hash-1',
    });

    // Rejects a second PENDING invitation in the same org differing only in letter case.
    const duplicatePendingEmail = await captureError(
      insertInvitation({
        invitedEmail: 'invitado@example.com',
      }),
    );
    expect(duplicatePendingEmail).toMatchObject({
      code: '23505',
      constraint: 'uq_invitations_org_email_pending',
    });

    // Allows PENDING for the same email in another organization, and non-PENDING rows in the same org.
    await expect(
      insertInvitation({
        organizationId: orgB,
        invitedByUserId: userOrgB,
        invitedEmail: 'invitado@example.com',
      }),
    ).resolves.toBeDefined();
    await expect(
      insertInvitation({
        invitedEmail: 'invitado@example.com',
        status: 'REVOKED',
      }),
    ).resolves.toBeDefined();
    await expect(
      insertInvitation({
        invitedEmail: 'invitado@example.com',
        status: 'REJECTED',
      }),
    ).resolves.toBeDefined();
    await expect(
      insertInvitation({
        invitedEmail: 'accepted@example.com',
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        role: 'ADMIN',
      }),
    ).resolves.toBeDefined();

    // Rejects duplicate token_hash.
    const duplicateHash = await captureError(
      insertInvitation({
        invitedEmail: 'another@example.com',
        tokenHash: 'unique-token-hash-1',
      }),
    );
    expect(duplicateHash).toMatchObject({
      code: '23505',
      constraint: 'uq_invitations_token_hash',
    });

    // Rejects OWNER and unknown roles.
    for (const badRole of ['OWNER', 'VIEWER']) {
      const roleError = await captureError(
        insertInvitation({
          invitedEmail: `${badRole.toLowerCase()}@example.com`,
          role: badRole,
        }),
      );
      expect(roleError).toMatchObject({
        code: '23514',
        constraint: 'chk_invitations_role',
      });
    }

    // Rejects unknown status and inconsistent accepted_at.
    const statusError = await captureError(
      insertInvitation({
        invitedEmail: 'expired@example.com',
        status: 'EXPIRED',
      }),
    );
    expect(statusError).toMatchObject({
      code: '23514',
      constraint: 'chk_invitations_status',
    });

    const acceptedWithoutDate = await captureError(
      insertInvitation({
        invitedEmail: 'nodate@example.com',
        status: 'ACCEPTED',
        acceptedAt: null,
      }),
    );
    expect(acceptedWithoutDate).toMatchObject({
      code: '23514',
      constraint: 'chk_invitations_accepted_at',
    });

    const pendingWithDate = await captureError(
      insertInvitation({
        invitedEmail: 'withdate@example.com',
        status: 'PENDING',
        acceptedAt: new Date(),
      }),
    );
    expect(pendingWithDate).toMatchObject({
      code: '23514',
      constraint: 'chk_invitations_accepted_at',
    });

    // Rejects inviter who is a member only of another organization.
    const crossOrgInviter = await captureError(
      insertInvitation({
        organizationId: orgA,
        invitedByUserId: userOrgB,
        invitedEmail: 'cross@example.com',
      }),
    );
    expect(crossOrgInviter).toMatchObject({
      code: '23503',
      constraint: 'fk_invitations_invited_by_membership',
    });

    // Prevents deleting the inviter's membership (ON DELETE RESTRICT).
    const restrictMembershipDelete = await captureError(
      dataSource.query(
        `DELETE FROM "organization_memberships" WHERE "id" = $1`,
        [membershipAId],
      ),
    );
    expect(restrictMembershipDelete).toMatchObject({
      code: '23001',
      constraint: 'fk_invitations_invited_by_membership',
    });
  });

  it('enforces activity_logs cross-org actor rejection, system null actor, organization FK, and ON DELETE RESTRICT', async () => {
    const userOrgA = await insertUser('actor-a@example.com');
    const userOrgB = await insertUser('actor-b@example.com');
    const orgA = await insertOrganization('activity-org-a');
    const orgB = await insertOrganization('activity-org-b');
    const membershipAId = await insertMembership(orgA, userOrgA, 'OWNER');
    await insertMembership(orgB, userOrgB, 'OWNER');

    // Rejects activity whose actor is a member only of another organization.
    const crossOrgActor = await captureError(
      dataSource.query(
        `INSERT INTO "activity_logs" (
           "organization_id",
           "actor_user_id",
           "action",
           "resource_type",
           "resource_id"
         )
         VALUES ($1, $2, 'organization.updated', 'organization', $1)`,
        [orgA, userOrgB],
      ),
    );
    expect(crossOrgActor).toMatchObject({
      code: '23503',
      constraint: 'fk_activity_logs_actor_membership',
    });

    // Rejects non-existent organization even when actor_user_id is NULL.
    const missingOrgId = '00000000-0000-4000-8000-000000000000';
    const orphanOrgSystemLog = await captureError(
      dataSource.query(
        `INSERT INTO "activity_logs" (
           "organization_id",
           "actor_user_id",
           "action",
           "resource_type",
           "resource_id"
         )
         VALUES ($1, NULL, 'invitation.rejected', 'invitation', $1)`,
        [missingOrgId],
      ),
    );
    expect(orphanOrgSystemLog).toMatchObject({
      code: '23503',
      constraint: 'fk_activity_logs_organization_id',
    });

    // Allows system activity (actor_user_id = NULL) and member activity.
    await expect(
      dataSource.query(
        `INSERT INTO "activity_logs" (
           "organization_id",
           "actor_user_id",
           "action",
           "resource_type",
           "resource_id"
         )
         VALUES
           ($1, NULL, 'invitation.rejected', 'invitation', $1),
           ($1, $2, 'organization.created', 'organization', $1)`,
        [orgA, userOrgA],
      ),
    ).resolves.toBeDefined();

    const restrictMembershipDelete = await captureError(
      dataSource.query(
        `DELETE FROM "organization_memberships" WHERE "id" = $1`,
        [membershipAId],
      ),
    );
    expect(restrictMembershipDelete).toMatchObject({
      code: '23001',
      constraint: 'fk_activity_logs_actor_membership',
    });

    // Organization with only a system log still cannot be deleted.
    await dataSource.query(
      `INSERT INTO "activity_logs" (
         "organization_id",
         "actor_user_id",
         "action",
         "resource_type",
         "resource_id"
       )
       VALUES ($1, NULL, 'invitation.rejected', 'invitation', $1)`,
      [orgB],
    );
    await dataSource.query(
      `DELETE FROM "organization_memberships" WHERE "organization_id" = $1`,
      [orgB],
    );
    const restrictOrgDelete = await captureError(
      dataSource.query(`DELETE FROM "organizations" WHERE "id" = $1`, [orgB]),
    );
    expect(restrictOrgDelete).toMatchObject({
      code: '23001',
      constraint: 'fk_activity_logs_organization_id',
    });
  });

  it('creates all expected indexes on the phase 2 tables including activity project_id index', async () => {
    const rows = await dataSource.query<
      Array<{ tablename: string; indexname: string }>
    >(
      `SELECT tablename, indexname
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND tablename IN (
           'organizations',
           'organization_memberships',
           'invitations',
           'activity_logs'
         )`,
    );

    expect(rows).toEqual(
      expect.arrayContaining([
        { tablename: 'organizations', indexname: 'pk_organizations' },
        { tablename: 'organizations', indexname: 'uq_organizations_slug' },
        {
          tablename: 'organization_memberships',
          indexname: 'pk_organization_memberships',
        },
        {
          tablename: 'organization_memberships',
          indexname: 'uq_organization_memberships_org_user',
        },
        {
          tablename: 'organization_memberships',
          indexname: 'idx_organization_memberships_user_id',
        },
        { tablename: 'invitations', indexname: 'pk_invitations' },
        { tablename: 'invitations', indexname: 'uq_invitations_token_hash' },
        {
          tablename: 'invitations',
          indexname: 'uq_invitations_org_email_pending',
        },
        {
          tablename: 'invitations',
          indexname: 'idx_invitations_invited_email_lower',
        },
        { tablename: 'activity_logs', indexname: 'pk_activity_logs' },
        {
          tablename: 'activity_logs',
          indexname: 'idx_activity_logs_org_created_at',
        },
        {
          tablename: 'activity_logs',
          indexname: 'idx_activity_logs_org_project_created_at',
        },
        {
          tablename: 'activity_logs',
          indexname: 'idx_activity_logs_org_resource',
        },
      ]),
    );
  });

  it('updates updated_at via trigger on users, organizations, organization_memberships, and invitations without mentioning it', async () => {
    const userId = await insertUser('trigger@example.com');
    const orgId = await insertOrganization('trigger-org');
    const membershipId = await insertMembership(orgId, userId, 'OWNER');
    const [invitation] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "invitations" (
         "organization_id",
         "invited_email",
         "role",
         "token_hash",
         "invited_by_user_id",
         "status",
         "expires_at"
       )
       VALUES ($1, 'invitee@example.com', 'MEMBER', 'trigger-token-hash', $2, 'PENDING', now() + interval '7 days')
       RETURNING "id"`,
      [orgId, userId],
    );

    const targets = [
      {
        table: 'users',
        id: userId,
        updateSql: `UPDATE "users" SET "first_name" = 'Eva' WHERE "id" = $1`,
      },
      {
        table: 'organizations',
        id: orgId,
        updateSql: `UPDATE "organizations" SET "name" = 'Renamed Org' WHERE "id" = $1`,
      },
      {
        table: 'organization_memberships',
        id: membershipId,
        updateSql: `UPDATE "organization_memberships" SET "role" = 'ADMIN' WHERE "id" = $1`,
      },
      {
        table: 'invitations',
        id: invitation.id,
        updateSql: `UPDATE "invitations" SET "status" = 'REVOKED' WHERE "id" = $1`,
      },
    ] as const;

    for (const target of targets) {
      await backdateUpdatedAt(dataSource, target.table, '"id" = $1', [
        target.id,
      ]);
      const [before] = await dataSource.query<
        [{ created_at: Date; updated_at: Date }]
      >(
        `SELECT "created_at", "updated_at" FROM "${target.table}" WHERE "id" = $1`,
        [target.id],
      );

      await dataSource.query(target.updateSql, [target.id]);

      const [after] = await dataSource.query<
        [{ created_at: Date; updated_at: Date }]
      >(
        `SELECT "created_at", "updated_at" FROM "${target.table}" WHERE "id" = $1`,
        [target.id],
      );
      expect(after.created_at.getTime()).toBe(before.created_at.getTime());
      expect(after.updated_at.getTime()).toBeGreaterThan(
        before.updated_at.getTime() + 30 * 60 * 1000,
      );
    }
  });

  it('ignores an explicit updated_at value in UPDATE statements on all triggered tables', async () => {
    const userId = await insertUser('explicit-trigger@example.com');
    const orgId = await insertOrganization('explicit-trigger-org');
    const membershipId = await insertMembership(orgId, userId, 'OWNER');
    const [invitation] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "invitations" (
         "organization_id",
         "invited_email",
         "role",
         "token_hash",
         "invited_by_user_id",
         "status",
         "expires_at"
       )
       VALUES ($1, 'explicit-invitee@example.com', 'MEMBER', 'explicit-trigger-token-hash', $2, 'PENDING', now() + interval '7 days')
       RETURNING "id"`,
      [orgId, userId],
    );

    const explicitTimestamp = '2000-01-01T00:00:00.000Z';
    const targets = [
      { table: 'users', id: userId },
      { table: 'organizations', id: orgId },
      { table: 'organization_memberships', id: membershipId },
      { table: 'invitations', id: invitation.id },
    ] as const;

    for (const target of targets) {
      await backdateUpdatedAt(dataSource, target.table, '"id" = $1', [
        target.id,
      ]);
      const [before] = await dataSource.query<[{ updated_at: Date }]>(
        `SELECT "updated_at" FROM "${target.table}" WHERE "id" = $1`,
        [target.id],
      );

      const [[updated]] = await dataSource.query<
        [[{ updated_at: Date; db_now: Date }], number]
      >(
        `UPDATE "${target.table}"
         SET "updated_at" = $2::timestamptz
         WHERE "id" = $1
         RETURNING "updated_at", now() AS "db_now"`,
        [target.id, explicitTimestamp],
      );

      expect(updated.updated_at.getTime()).toBe(updated.db_now.getTime());
      expect(updated.updated_at.toISOString()).not.toBe(explicitTimestamp);
      expect(updated.updated_at.getTime()).toBeGreaterThan(
        before.updated_at.getTime() + 30 * 60 * 1000,
      );
    }
  });

  it('records activity inside the caller transaction and discards it on rollback', async () => {
    const transactions = app.get(TransactionRunner);
    const activity = app.get(ActivityService);
    const userId = await insertUser('activity@example.com');
    const orgId = await insertOrganization('activity-service-org');
    await insertMembership(orgId, userId, 'OWNER');

    const invitationId = randomUUID();
    await transactions.run(async (manager) => {
      await activity.record(manager, {
        organizationId: orgId,
        actorUserId: userId,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: orgId,
        metadata: {
          plan: 'free',
          seats: 5,
          verified: true,
        },
      });
      await activity.record(manager, {
        organizationId: orgId,
        actorUserId: null,
        action: 'invitation.rejected',
        resourceType: 'invitation',
        resourceId: invitationId,
      });
    });

    const saved = await dataSource.query<
      Array<{
        organizationId: string;
        actorUserId: string | null;
        action: string;
        resourceType: string;
        resourceId: string;
        metadata: Record<string, unknown> | null;
        createdAt: Date;
      }>
    >(
      `SELECT
         "organization_id" AS "organizationId",
         "actor_user_id" AS "actorUserId",
         "action",
         "resource_type" AS "resourceType",
         "resource_id" AS "resourceId",
         "metadata",
         "created_at" AS "createdAt"
       FROM "activity_logs"
       ORDER BY "action" ASC`,
    );

    expect(saved).toEqual([
      {
        organizationId: orgId,
        actorUserId: null,
        action: 'invitation.rejected',
        resourceType: 'invitation',
        resourceId: invitationId,
        metadata: null,
        createdAt: expect.any(Date) as Date,
      },
      {
        organizationId: orgId,
        actorUserId: userId,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: orgId,
        metadata: {
          plan: 'free',
          seats: 5,
          verified: true,
        },
        createdAt: expect.any(Date) as Date,
      },
    ]);

    await expect(
      transactions.run(async (manager) => {
        await activity.record(manager, {
          organizationId: orgId,
          actorUserId: userId,
          action: 'organization.archived',
          resourceType: 'organization',
          resourceId: orgId,
        });
        throw new Error('Abort use case after recording activity');
      }),
    ).rejects.toThrow('Abort use case after recording activity');

    const countAfterRollback = await dataSource.query<[{ count: number }]>(
      `SELECT COUNT(*)::int AS "count" FROM "activity_logs"`,
    );
    expect(countAfterRollback).toEqual([{ count: 2 }]);
  });

  it('applies phase 2 migration on a database with existing users, reverts it cleanly including users trigger, and re-applies without losing users', async () => {
    const baseDatabaseUrl = inject('databaseUrl');
    const tempDbName = `org_migrations_${randomUUID().replaceAll('-', '')}`;
    const tempUrl = new URL(baseDatabaseUrl);
    tempUrl.pathname = `/${tempDbName}`;
    const tempDatabaseUrl = tempUrl.toString();

    const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
    await adminClient.connect();

    let identityOnlyDs: DataSource | undefined;
    let fullDs: DataSource | undefined;
    try {
      await adminClient.query(`CREATE DATABASE "${tempDbName}"`);

      identityOnlyDs = await new DataSource({
        ...buildDatabaseOptions(tempDatabaseUrl),
        migrations: [
          join(
            import.meta.dirname,
            '../src/common/database/migrations/1798588800000-CreateIdentityTables.{ts,js}',
          ),
        ],
      }).initialize();

      await identityOnlyDs.runMigrations();
      await identityOnlyDs.query(
        `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
         VALUES
           ('ana@example.com', 'hash-ana', 'Ana', 'García', 'ACTIVE'),
           ('luis@example.com', 'hash-luis', 'Luis', 'Pérez', 'ACTIVE')`,
      );
      await identityOnlyDs.destroy();
      identityOnlyDs = undefined;

      const activeDs = await new DataSource({
        ...buildDatabaseOptions(tempDatabaseUrl),
        migrations: [
          join(
            import.meta.dirname,
            '../src/common/database/migrations/1798588800000-CreateIdentityTables.{ts,js}',
          ),
          join(
            import.meta.dirname,
            '../src/common/database/migrations/1798675200000-CreateOrganizationsAndActivityTables.{ts,js}',
          ),
        ],
      }).initialize();
      fullDs = activeDs;

      const readUsers = () =>
        activeDs.query<Array<{ email: string; first_name: string }>>(
          `SELECT "email", "first_name" FROM "users" ORDER BY "email"`,
        );

      // Apply phase 2 migration over existing users.
      const applied = await activeDs.runMigrations();
      expect(applied.map((m) => m.name)).toEqual([
        'CreateOrganizationsAndActivityTables1798675200000',
      ]);
      expect(await readUsers()).toEqual([
        { email: 'ana@example.com', first_name: 'Ana' },
        { email: 'luis@example.com', first_name: 'Luis' },
      ]);

      // Revert phase 2 migration only.
      await activeDs.undoLastMigration();

      expect(await readUsers()).toEqual([
        { email: 'ana@example.com', first_name: 'Ana' },
        { email: 'luis@example.com', first_name: 'Luis' },
      ]);

      const remainingObjects = await activeDs.query<
        Array<{
          orgs: string | null;
          memberships: string | null;
          invitations: string | null;
          activity: string | null;
          fn_count: number;
          users_triggers: number;
        }>
      >(
        `SELECT
           to_regclass('public.organizations')::text AS orgs,
           to_regclass('public.organization_memberships')::text AS memberships,
           to_regclass('public.invitations')::text AS invitations,
           to_regclass('public.activity_logs')::text AS activity,
           (SELECT COUNT(*)::int FROM pg_proc WHERE proname = 'set_updated_at') AS fn_count,
           (SELECT COUNT(*)::int FROM pg_trigger WHERE tgname = 'trg_users_set_updated_at') AS users_triggers`,
      );
      expect(remainingObjects).toEqual([
        {
          orgs: null,
          memberships: null,
          invitations: null,
          activity: null,
          fn_count: 0,
          users_triggers: 0,
        },
      ]);

      // Re-apply via production-like migration runner without losing users.
      await runMigrations({
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        NODE_ENV: 'production',
        DATABASE_URL: tempDatabaseUrl,
      });

      expect(await readUsers()).toEqual([
        { email: 'ana@example.com', first_name: 'Ana' },
        { email: 'luis@example.com', first_name: 'Luis' },
      ]);

      await backdateUpdatedAt(
        fullDs,
        'users',
        `"email" = 'ana@example.com'`,
        [],
      );
      const [beforeUpdate] = await fullDs.query<[{ updated_at: Date }]>(
        `SELECT "updated_at" FROM "users" WHERE "email" = 'ana@example.com'`,
      );
      await fullDs.query(
        `UPDATE "users" SET "first_name" = 'Ana María' WHERE "email" = 'ana@example.com'`,
      );
      const [afterUpdate] = await fullDs.query<[{ updated_at: Date }]>(
        `SELECT "updated_at" FROM "users" WHERE "email" = 'ana@example.com'`,
      );
      expect(afterUpdate.updated_at.getTime()).toBeGreaterThan(
        beforeUpdate.updated_at.getTime() + 30 * 60 * 1000,
      );
    } finally {
      try {
        if (identityOnlyDs?.isInitialized === true) {
          await identityOnlyDs.destroy();
        }
        if (fullDs?.isInitialized === true) {
          await fullDs.destroy();
        }
      } finally {
        try {
          await adminClient.query(
            `DROP DATABASE IF EXISTS "${tempDbName}" WITH (FORCE)`,
          );
        } finally {
          await adminClient.end();
        }
      }
    }
  });
});
