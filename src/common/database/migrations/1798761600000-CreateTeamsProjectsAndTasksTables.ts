import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `created_at` and `updated_at` are `statement_timestamp()`:
 *
 * - Not `now()`, the time when the transaction began: it may have waited for a
 *   lock since then. Locks are asked for in previous statements, so the time of
 *   the one that writes is after the wait.
 * - Not `clock_timestamp()`, which changes inside the statement: the two
 *   columns of a new row could differ, and when they are equal it means that it
 *   has never been changed.
 */
export class CreateTeamsProjectsAndTasksTables1798761600000 implements MigrationInterface {
  name = 'CreateTeamsProjectsAndTasksTables1798761600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "teams" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "created_by_user_id" uuid NOT NULL,
        "archived_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        CONSTRAINT "uq_teams_org_id" UNIQUE ("organization_id", "id"),
        CONSTRAINT "pk_teams" PRIMARY KEY ("id"),
        CONSTRAINT "fk_teams_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_teams_created_by_membership" FOREIGN KEY ("organization_id", "created_by_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_teams_org_name_active" ON "teams" ("organization_id", lower("name")) WHERE "archived_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "team_memberships" (
        "organization_id" uuid NOT NULL,
        "team_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "is_lead" boolean NOT NULL,
        "joined_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_team_memberships" PRIMARY KEY ("team_id", "user_id"),
        CONSTRAINT "fk_team_memberships_team" FOREIGN KEY ("organization_id", "team_id") REFERENCES "teams" ("organization_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_team_memberships_membership" FOREIGN KEY ("organization_id", "user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_team_memberships_org_user" ON "team_memberships" ("organization_id", "user_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "projects" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "name" text NOT NULL,
        "description" text,
        "visibility" text NOT NULL,
        "status" text NOT NULL,
        "start_date" date,
        "due_date" date,
        "created_by_user_id" uuid NOT NULL,
        "archived_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        CONSTRAINT "chk_projects_visibility" CHECK ("visibility" IN ('PUBLIC', 'PRIVATE')),
        CONSTRAINT "chk_projects_status" CHECK ("status" IN ('PLANNED', 'ACTIVE', 'COMPLETED')),
        CONSTRAINT "chk_projects_dates" CHECK ("due_date" >= "start_date"),
        CONSTRAINT "uq_projects_org_id" UNIQUE ("organization_id", "id"),
        CONSTRAINT "pk_projects" PRIMARY KEY ("id"),
        CONSTRAINT "fk_projects_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_projects_created_by_membership" FOREIGN KEY ("organization_id", "created_by_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_projects_org_created_at_active" ON "projects" ("organization_id", "created_at") WHERE "archived_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE "project_memberships" (
        "organization_id" uuid NOT NULL,
        "project_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "role" text NOT NULL,
        "joined_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "chk_project_memberships_role" CHECK ("role" IN ('LEAD', 'CONTRIBUTOR', 'VIEWER')),
        CONSTRAINT "uq_project_memberships_org_project_user" UNIQUE ("organization_id", "project_id", "user_id"),
        CONSTRAINT "pk_project_memberships" PRIMARY KEY ("project_id", "user_id"),
        CONSTRAINT "fk_project_memberships_project" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_project_memberships_membership" FOREIGN KEY ("organization_id", "user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_project_memberships_org_user" ON "project_memberships" ("organization_id", "user_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "project_teams" (
        "organization_id" uuid NOT NULL,
        "project_id" uuid NOT NULL,
        "team_id" uuid NOT NULL,
        "assigned_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_project_teams" PRIMARY KEY ("project_id", "team_id"),
        CONSTRAINT "fk_project_teams_project" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_project_teams_team" FOREIGN KEY ("organization_id", "team_id") REFERENCES "teams" ("organization_id", "id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_project_teams_org_team" ON "project_teams" ("organization_id", "team_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "tasks" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "project_id" uuid NOT NULL,
        "title" text NOT NULL,
        "description" text,
        "status" text NOT NULL,
        "priority" text NOT NULL,
        "due_date" date,
        "created_by_user_id" uuid NOT NULL,
        "completed_at" TIMESTAMPTZ,
        "deleted_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        CONSTRAINT "chk_tasks_status" CHECK ("status" IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE')),
        CONSTRAINT "chk_tasks_priority" CHECK ("priority" IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
        CONSTRAINT "chk_tasks_completed_at" CHECK (("status" = 'DONE') = ("completed_at" IS NOT NULL)),
        CONSTRAINT "uq_tasks_org_id" UNIQUE ("organization_id", "id"),
        CONSTRAINT "uq_tasks_org_project_id" UNIQUE ("organization_id", "project_id", "id"),
        CONSTRAINT "pk_tasks" PRIMARY KEY ("id"),
        CONSTRAINT "fk_tasks_project" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_tasks_created_by_membership" FOREIGN KEY ("organization_id", "created_by_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_tasks_org_project_status_active" ON "tasks" ("organization_id", "project_id", "status") WHERE "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_tasks_org_due_date_open" ON "tasks" ("organization_id", "due_date") WHERE "deleted_at" IS NULL AND "status" <> 'DONE'
    `);

    await queryRunner.query(`
      CREATE TABLE "task_assignments" (
        "organization_id" uuid NOT NULL,
        "project_id" uuid NOT NULL,
        "task_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "assigned_by_user_id" uuid NOT NULL,
        "assigned_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "pk_task_assignments" PRIMARY KEY ("task_id", "user_id"),
        CONSTRAINT "fk_task_assignments_task" FOREIGN KEY ("organization_id", "project_id", "task_id") REFERENCES "tasks" ("organization_id", "project_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_task_assignments_project_membership" FOREIGN KEY ("organization_id", "project_id", "user_id") REFERENCES "project_memberships" ("organization_id", "project_id", "user_id") ON DELETE RESTRICT,
        CONSTRAINT "fk_task_assignments_assigned_by_membership" FOREIGN KEY ("organization_id", "assigned_by_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_task_assignments_org_user_project" ON "task_assignments" ("organization_id", "user_id", "project_id")
    `);

    await queryRunner.query(`
      CREATE TABLE "task_comments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organization_id" uuid NOT NULL,
        "task_id" uuid NOT NULL,
        "author_user_id" uuid NOT NULL,
        "content" text NOT NULL,
        "deleted_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
        CONSTRAINT "pk_task_comments" PRIMARY KEY ("id"),
        CONSTRAINT "fk_task_comments_task" FOREIGN KEY ("organization_id", "task_id") REFERENCES "tasks" ("organization_id", "id") ON DELETE RESTRICT,
        CONSTRAINT "fk_task_comments_author_membership" FOREIGN KEY ("organization_id", "author_user_id") REFERENCES "organization_memberships" ("organization_id", "user_id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_task_comments_org_task_created_at_active" ON "task_comments" ("organization_id", "task_id", "created_at") WHERE "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "activity_logs"
      ADD COLUMN "project_id" uuid,
      ADD CONSTRAINT "fk_activity_logs_project" FOREIGN KEY ("organization_id", "project_id") REFERENCES "projects" ("organization_id", "id") ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_activity_logs_org_project_created_at" ON "activity_logs" ("organization_id", "project_id", "created_at" DESC) WHERE "project_id" IS NOT NULL
    `);

    // Also for the tables of the previous migrations that use it.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "set_updated_at"() RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW."updated_at" := statement_timestamp();
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_teams_set_updated_at"
      BEFORE UPDATE ON "teams"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_projects_set_updated_at"
      BEFORE UPDATE ON "projects"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_tasks_set_updated_at"
      BEFORE UPDATE ON "tasks"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_task_comments_set_updated_at"
      BEFORE UPDATE ON "task_comments"
      FOR EACH ROW EXECUTE FUNCTION "set_updated_at"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TRIGGER "trg_task_comments_set_updated_at" ON "task_comments"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_tasks_set_updated_at" ON "tasks"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_projects_set_updated_at" ON "projects"',
    );
    await queryRunner.query(
      'DROP TRIGGER "trg_teams_set_updated_at" ON "teams"',
    );
    // As the previous migration created it.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "set_updated_at"() RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW."updated_at" := now();
        RETURN NEW;
      END;
      $$
    `);

    await queryRunner.query(
      'DROP INDEX "idx_activity_logs_org_project_created_at"',
    );
    await queryRunner.query(
      'ALTER TABLE "activity_logs" DROP CONSTRAINT "fk_activity_logs_project", DROP COLUMN "project_id"',
    );

    await queryRunner.query('DROP TABLE "task_comments"');
    await queryRunner.query('DROP TABLE "task_assignments"');
    await queryRunner.query('DROP TABLE "tasks"');
    await queryRunner.query('DROP TABLE "project_teams"');
    await queryRunner.query('DROP TABLE "project_memberships"');
    await queryRunner.query('DROP TABLE "projects"');
    await queryRunner.query('DROP TABLE "team_memberships"');
    await queryRunner.query('DROP TABLE "teams"');
  }
}
