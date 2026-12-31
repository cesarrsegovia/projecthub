import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOrganizationsAndActivityTables1798675200000 implements MigrationInterface {
  name = 'CreateOrganizationsAndActivityTables1798675200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "organizations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "slug" text NOT NULL,
        "archived_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_organizations_slug" CHECK ("slug" ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'),
        CONSTRAINT "uq_organizations_slug" UNIQUE ("slug"),
        CONSTRAINT "pk_organizations" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "organization_memberships" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "role" text NOT NULL,
        "status" text NOT NULL,
        "joined_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "revoked_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_organization_memberships_role" CHECK ("role" IN ('OWNER', 'ADMIN', 'PROJECT_MANAGER', 'MEMBER')),
        CONSTRAINT "chk_organization_memberships_status" CHECK ("status" IN ('ACTIVE', 'REVOKED')),
        CONSTRAINT "chk_organization_memberships_revoked_at" CHECK (("status" = 'REVOKED') = ("revoked_at" IS NOT NULL)),
        CONSTRAINT "uq_organization_memberships_org_user" UNIQUE ("organization_id", "user_id"),
        CONSTRAINT "pk_organization_memberships" PRIMARY KEY ("id"),
        CONSTRAINT "fk_organization_memberships_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_organization_memberships_user_id" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_organization_memberships_user_id" ON "organization_memberships" ("user_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "invitations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "invited_email" text NOT NULL,
        "role" text NOT NULL,
        "token_hash" text NOT NULL,
        "invited_by_user_id" uuid NOT NULL,
        "status" text NOT NULL,
        "expires_at" TIMESTAMPTZ NOT NULL,
        "accepted_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_invitations_role" CHECK ("role" IN ('ADMIN', 'PROJECT_MANAGER', 'MEMBER')),
        CONSTRAINT "chk_invitations_status" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED')),
        CONSTRAINT "chk_invitations_accepted_at" CHECK (("status" = 'ACCEPTED') = ("accepted_at" IS NOT NULL)),
        CONSTRAINT "uq_invitations_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "pk_invitations" PRIMARY KEY ("id"),
        CONSTRAINT "fk_invitations_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_invitations_invited_by_membership" FOREIGN KEY ("organization_id", "invited_by_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_invitations_org_email_pending" ON "invitations" ("organization_id", lower("invited_email")) WHERE "status" = 'PENDING'
    `);

    await queryRunner.query(`
      CREATE TABLE "activity_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "actor_user_id" uuid,
        "action" text NOT NULL,
        "resource_type" text NOT NULL,
        "resource_id" uuid NOT NULL,
        "metadata" jsonb,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_activity_logs" PRIMARY KEY ("id"),
        CONSTRAINT "fk_activity_logs_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_activity_logs_actor_membership" FOREIGN KEY ("organization_id", "actor_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_activity_logs_org_created_at" ON "activity_logs" ("organization_id", "created_at" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_activity_logs_org_resource" ON "activity_logs" ("organization_id", "resource_type", "resource_id")
    `);

    await queryRunner.query(`
      CREATE FUNCTION "set_updated_at"() RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW."updated_at" := now();
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_users_set_updated_at"
      BEFORE UPDATE ON "users"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_organizations_set_updated_at"
      BEFORE UPDATE ON "organizations"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_organization_memberships_set_updated_at"
      BEFORE UPDATE ON "organization_memberships"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_invitations_set_updated_at"
      BEFORE UPDATE ON "invitations"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER "trg_invitations_set_updated_at" ON "invitations"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_organization_memberships_set_updated_at" ON "organization_memberships"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_organizations_set_updated_at" ON "organizations"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_users_set_updated_at" ON "users"',
    );
    await queryRunner.query('DROP FUNCTION "set_updated_at"()');

    await queryRunner.query('DROP TABLE "activity_logs"');
    await queryRunner.query('DROP TABLE "invitations"');
    await queryRunner.query('DROP TABLE "organization_memberships"');
    await queryRunner.query('DROP TABLE "organizations"');
  }
}
