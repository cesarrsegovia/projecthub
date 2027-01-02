import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { buildDatabaseOptions } from '../src/common/database/database.options.js';
import * as projectsPublicApi from '../src/modules/projects/index.js';
import { ProjectMembership } from '../src/modules/projects/persistence/project-membership.entity.js';
import { ProjectTeam } from '../src/modules/projects/persistence/project-team.entity.js';
import { Project } from '../src/modules/projects/persistence/project.entity.js';
import * as tasksPublicApi from '../src/modules/tasks/index.js';
import { TaskAssignment } from '../src/modules/tasks/persistence/task-assignment.entity.js';
import { TaskComment } from '../src/modules/tasks/persistence/task-comment.entity.js';
import { Task } from '../src/modules/tasks/persistence/task.entity.js';
import * as teamsPublicApi from '../src/modules/teams/index.js';
import { TeamMembership } from '../src/modules/teams/persistence/team-membership.entity.js';
import { Team } from '../src/modules/teams/persistence/team.entity.js';
import { captureError } from './support/capture-error.js';
import { runMigrations } from './support/run-migrations.js';
import { useTestEnv } from './support/test-env.js';

describe('Teams, projects, tasks, and project activity schema, constraints, triggers, and migration', () => {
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

  async function insertUser(email: string): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
       VALUES ($1, '$argon2id$v=19$m=19456,t=2,p=1$salt$hash', 'Ana', 'García', 'ACTIVE')
       RETURNING "id"`,
      [email],
    );
    return row.id;
  }

  async function insertOrganization(
    slug: string,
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

  async function insertOrgMembership(
    organizationId: string,
    userId: string,
    role = 'OWNER',
  ): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "status")
       VALUES ($1, $2, $3, 'ACTIVE')
       RETURNING "id"`,
      [organizationId, userId, role],
    );
    return row.id;
  }

  async function insertTeam(params: {
    organizationId: string;
    createdByUserId: string;
    name?: string;
    description?: string | null;
    archivedAt?: Date | null;
  }): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "teams" (
         "organization_id",
         "name",
         "description",
         "created_by_user_id",
         "archived_at"
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING "id"`,
      [
        params.organizationId,
        params.name ?? 'Platform',
        params.description ?? null,
        params.createdByUserId,
        params.archivedAt ?? null,
      ],
    );
    return row.id;
  }

  async function insertProject(params: {
    organizationId: string;
    createdByUserId: string;
    name?: string;
    description?: string | null;
    visibility?: string;
    status?: string;
    startDate?: string | null;
    dueDate?: string | null;
    archivedAt?: Date | null;
  }): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "projects" (
         "organization_id",
         "name",
         "description",
         "visibility",
         "status",
         "start_date",
         "due_date",
         "created_by_user_id",
         "archived_at"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING "id"`,
      [
        params.organizationId,
        params.name ?? 'Apollo',
        params.description ?? null,
        params.visibility ?? 'PUBLIC',
        params.status ?? 'ACTIVE',
        params.startDate ?? null,
        params.dueDate ?? null,
        params.createdByUserId,
        params.archivedAt ?? null,
      ],
    );
    return row.id;
  }

  async function insertProjectMembership(
    organizationId: string,
    projectId: string,
    userId: string,
    role = 'CONTRIBUTOR',
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO "project_memberships" ("organization_id", "project_id", "user_id", "role")
       VALUES ($1, $2, $3, $4)`,
      [organizationId, projectId, userId, role],
    );
  }

  async function insertTask(params: {
    organizationId: string;
    projectId: string;
    createdByUserId: string;
    title?: string;
    description?: string | null;
    status?: string;
    priority?: string;
    dueDate?: string | null;
    completedAt?: Date | null;
    deletedAt?: Date | null;
  }): Promise<string> {
    const [row] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "tasks" (
         "organization_id",
         "project_id",
         "title",
         "description",
         "status",
         "priority",
         "due_date",
         "created_by_user_id",
         "completed_at",
         "deleted_at"
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING "id"`,
      [
        params.organizationId,
        params.projectId,
        params.title ?? 'Ship schema',
        params.description ?? null,
        params.status ?? 'TODO',
        params.priority ?? 'MEDIUM',
        params.dueDate ?? null,
        params.createdByUserId,
        params.completedAt ?? null,
        params.deletedAt ?? null,
      ],
    );
    return row.id;
  }

  async function backdateUpdatedAt(
    ds: DataSource,
    table: 'teams' | 'projects' | 'tasks' | 'task_comments',
    id: string,
  ): Promise<void> {
    await ds.transaction(async (manager) => {
      await manager.query(
        `ALTER TABLE "${table}" DISABLE TRIGGER "trg_${table}_set_updated_at"`,
      );
      await manager.query(
        `UPDATE "${table}" SET "updated_at" = now() - interval '1 hour' WHERE "id" = $1`,
        [id],
      );
      await manager.query(
        `ALTER TABLE "${table}" ENABLE TRIGGER "trg_${table}_set_updated_at"`,
      );
    });
  }

  it('registers phase 3 modules without exporting entities, without ORM relations, without timestamps on join tables, and with zero schema drift', async () => {
    for (const exported of [
      ...Object.values(teamsPublicApi),
      ...Object.values(projectsPublicApi),
      ...Object.values(tasksPublicApi),
    ]) {
      for (const entity of [
        Team,
        TeamMembership,
        Project,
        ProjectMembership,
        ProjectTeam,
        Task,
        TaskAssignment,
        TaskComment,
      ]) {
        expect(exported).not.toBe(entity);
      }
    }

    for (const entity of [
      Team,
      TeamMembership,
      Project,
      ProjectMembership,
      ProjectTeam,
      Task,
      TaskAssignment,
      TaskComment,
    ]) {
      expect(dataSource.getMetadata(entity).relations).toHaveLength(0);
    }

    for (const joinEntity of [
      TeamMembership,
      ProjectMembership,
      ProjectTeam,
      TaskAssignment,
    ]) {
      const columns = dataSource
        .getMetadata(joinEntity)
        .columns.map((col) => col.databaseName);
      expect(columns).not.toContain('id');
      expect(columns).not.toContain('created_at');
      expect(columns).not.toContain('updated_at');
    }

    const schemaDiff = await dataSource.driver.createSchemaBuilder().log();
    expect(schemaDiff.upQueries).toEqual([]);
  });

  it('keeps start_date and due_date as YYYY-MM-DD strings (never Date) in raw SQL and TypeORM entities', async () => {
    const userId = await insertUser('dates@example.com');
    const orgId = await insertOrganization('dates-org');
    await insertOrgMembership(orgId, userId);

    const projectId = await insertProject({
      organizationId: orgId,
      createdByUserId: userId,
      startDate: '2026-03-29',
      dueDate: '2026-10-18',
    });
    const taskId = await insertTask({
      organizationId: orgId,
      projectId,
      createdByUserId: userId,
      dueDate: '2026-12-31',
    });

    const [rawProject] = await dataSource.query<
      [{ startDate: unknown; dueDate: unknown; dateArray: unknown }]
    >(
      `SELECT
         "start_date" AS "startDate",
         "due_date" AS "dueDate",
         ARRAY["start_date", "due_date", NULL::date] AS "dateArray"
       FROM "projects"
       WHERE "id" = $1`,
      [projectId],
    );
    expect(typeof rawProject.startDate).toBe('string');
    expect(typeof rawProject.dueDate).toBe('string');
    expect(rawProject.startDate).not.toBeInstanceOf(Date);
    expect(rawProject.dueDate).not.toBeInstanceOf(Date);
    expect(rawProject).toEqual({
      startDate: '2026-03-29',
      dueDate: '2026-10-18',
      dateArray: ['2026-03-29', '2026-10-18', null],
    });

    const loadedProject = await dataSource
      .getRepository(Project)
      .findOneByOrFail({ id: projectId });
    expect(loadedProject.startDate).toBe('2026-03-29');
    expect(loadedProject.dueDate).toBe('2026-10-18');
    expect(loadedProject.startDate).not.toBeInstanceOf(Date);
    expect(loadedProject.dueDate).not.toBeInstanceOf(Date);

    const loadedTask = await dataSource
      .getRepository(Task)
      .findOneByOrFail({ id: taskId });
    expect(loadedTask.dueDate).toBe('2026-12-31');
    expect(loadedTask.dueDate).not.toBeInstanceOf(Date);
  });

  it('enforces teams and team_memberships constraints, case-insensitive active name uniqueness, cross-org FKs, and ON DELETE RESTRICT', async () => {
    const userA = await insertUser('team-a@example.com');
    const userA2 = await insertUser('team-a2@example.com');
    const userB = await insertUser('team-b@example.com');
    const orgA = await insertOrganization('teams-org-a');
    const orgB = await insertOrganization('teams-org-b');
    const membershipAId = await insertOrgMembership(orgA, userA);
    const membershipA2Id = await insertOrgMembership(orgA, userA2, 'MEMBER');
    await insertOrgMembership(orgB, userB);

    const teamAId = await insertTeam({
      organizationId: orgA,
      createdByUserId: userA,
      name: 'Backend Core',
    });
    const teamBId = await insertTeam({
      organizationId: orgB,
      createdByUserId: userB,
      name: 'backend core',
    });

    // Rejects two unarchived teams in the same org with the same name in different letter case.
    const duplicateActiveName = await captureError(
      insertTeam({
        organizationId: orgA,
        createdByUserId: userA,
        name: 'backend CORE',
      }),
    );
    expect(duplicateActiveName).toMatchObject({
      code: '23505',
      constraint: 'uq_teams_org_name_active',
    });

    // Allows the same name in the same org if one (or more) is archived.
    await expect(
      insertTeam({
        organizationId: orgA,
        createdByUserId: userA,
        name: 'backend CORE',
        archivedAt: new Date(),
      }),
    ).resolves.toBeDefined();
    await dataSource.query(
      `UPDATE "teams" SET "archived_at" = now() WHERE "id" = $1`,
      [teamAId],
    );
    const activeReplacementTeamId = await insertTeam({
      organizationId: orgA,
      createdByUserId: userA,
      name: 'BACKEND core',
    });
    expect(activeReplacementTeamId).toEqual(expect.any(String));

    // Rejects missing organization and cross-organization creator on teams.
    const missingId = '00000000-0000-4000-8000-000000000000';
    const orphanOrgTeam = await captureError(
      insertTeam({
        organizationId: missingId,
        createdByUserId: userA,
      }),
    );
    expect(orphanOrgTeam).toMatchObject({
      code: '23503',
      constraint: 'fk_teams_organization_id',
    });

    const crossOrgCreatorTeam = await captureError(
      insertTeam({
        organizationId: orgA,
        createdByUserId: userB,
      }),
    );
    expect(crossOrgCreatorTeam).toMatchObject({
      code: '23503',
      constraint: 'fk_teams_created_by_membership',
    });

    // team_memberships: valid insert and duplicate PK rejection.
    await dataSource.query(
      `INSERT INTO "team_memberships" ("organization_id", "team_id", "user_id", "is_lead")
       VALUES ($1, $2, $3, true)`,
      [orgA, activeReplacementTeamId, userA2],
    );
    const duplicateTeamMember = await captureError(
      dataSource.query(
        `INSERT INTO "team_memberships" ("organization_id", "team_id", "user_id", "is_lead")
         VALUES ($1, $2, $3, false)`,
        [orgA, activeReplacementTeamId, userA2],
      ),
    );
    expect(duplicateTeamMember).toMatchObject({
      code: '23505',
      constraint: 'pk_team_memberships',
    });

    // team_memberships: rejects cross-org team_id and cross-org user_id.
    const crossOrgTeam = await captureError(
      dataSource.query(
        `INSERT INTO "team_memberships" ("organization_id", "team_id", "user_id", "is_lead")
         VALUES ($1, $2, $3, false)`,
        [orgA, teamBId, userA],
      ),
    );
    expect(crossOrgTeam).toMatchObject({
      code: '23503',
      constraint: 'fk_team_memberships_team',
    });

    const crossOrgTeamUser = await captureError(
      dataSource.query(
        `INSERT INTO "team_memberships" ("organization_id", "team_id", "user_id", "is_lead")
         VALUES ($1, $2, $3, false)`,
        [orgA, activeReplacementTeamId, userB],
      ),
    );
    expect(crossOrgTeamUser).toMatchObject({
      code: '23503',
      constraint: 'fk_team_memberships_membership',
    });

    // ON DELETE RESTRICT on teams, organization_memberships, and organizations.
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "teams" WHERE "id" = $1`, [
          activeReplacementTeamId,
        ]),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_team_memberships_team',
    });
    expect(
      await captureError(
        dataSource.query(
          `DELETE FROM "organization_memberships" WHERE "id" = $1`,
          [membershipA2Id],
        ),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_team_memberships_membership',
    });
    expect(
      await captureError(
        dataSource.query(
          `DELETE FROM "organization_memberships" WHERE "id" = $1`,
          [membershipAId],
        ),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_teams_created_by_membership',
    });
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "organizations" WHERE "id" = $1`, [orgA]),
      ),
    ).toMatchObject({
      code: '23001',
    });
  });

  it('enforces projects, project_memberships, and project_teams constraints, date ordering, cross-org FKs, and ON DELETE RESTRICT', async () => {
    const userA = await insertUser('proj-a@example.com');
    const userA2 = await insertUser('proj-a2@example.com');
    const userB = await insertUser('proj-b@example.com');
    const orgA = await insertOrganization('projects-org-a');
    const orgB = await insertOrganization('projects-org-b');
    const membershipAId = await insertOrgMembership(orgA, userA);
    const membershipA2Id = await insertOrgMembership(orgA, userA2, 'MEMBER');
    await insertOrgMembership(orgB, userB);

    const teamAId = await insertTeam({
      organizationId: orgA,
      createdByUserId: userA,
      name: 'Design',
    });
    const teamBId = await insertTeam({
      organizationId: orgB,
      createdByUserId: userB,
      name: 'Design B',
    });

    // Valid visibilities, statuses, and date combinations.
    const projectAId = await insertProject({
      organizationId: orgA,
      createdByUserId: userA,
      visibility: 'PRIVATE',
      status: 'PLANNED',
      startDate: '2026-05-10',
      dueDate: '2026-05-10',
    });
    await expect(
      insertProject({
        organizationId: orgA,
        createdByUserId: userA,
        visibility: 'PUBLIC',
        status: 'COMPLETED',
        startDate: '2026-05-10',
        dueDate: null,
      }),
    ).resolves.toBeDefined();
    await expect(
      insertProject({
        organizationId: orgA,
        createdByUserId: userA,
        startDate: null,
        dueDate: '2026-05-10',
      }),
    ).resolves.toBeDefined();

    const projectBId = await insertProject({
      organizationId: orgB,
      createdByUserId: userB,
    });

    // Rejects due_date earlier than start_date on INSERT and UPDATE.
    const dueBeforeStart = await captureError(
      insertProject({
        organizationId: orgA,
        createdByUserId: userA,
        startDate: '2026-05-10',
        dueDate: '2026-05-09',
      }),
    );
    expect(dueBeforeStart).toMatchObject({
      code: '23514',
      constraint: 'chk_projects_dates',
    });

    const updateDueBeforeStart = await captureError(
      dataSource.query(
        `UPDATE "projects" SET "due_date" = '2026-05-01' WHERE "id" = $1`,
        [projectAId],
      ),
    );
    expect(updateDueBeforeStart).toMatchObject({
      code: '23514',
      constraint: 'chk_projects_dates',
    });

    // Rejects invalid visibility and status.
    expect(
      await captureError(
        insertProject({
          organizationId: orgA,
          createdByUserId: userA,
          visibility: 'INTERNAL',
        }),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_projects_visibility',
    });
    expect(
      await captureError(
        insertProject({
          organizationId: orgA,
          createdByUserId: userA,
          status: 'ARCHIVED',
        }),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_projects_status',
    });

    // Rejects missing organization and cross-org creator on projects.
    const missingId = '00000000-0000-4000-8000-000000000000';
    expect(
      await captureError(
        insertProject({
          organizationId: missingId,
          createdByUserId: userA,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_projects_organization_id',
    });
    expect(
      await captureError(
        insertProject({
          organizationId: orgA,
          createdByUserId: userB,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_projects_created_by_membership',
    });

    // project_memberships: valid roles, invalid role, duplicate PK, and cross-org FKs.
    await insertProjectMembership(orgA, projectAId, userA, 'LEAD');
    await insertProjectMembership(orgA, projectAId, userA2, 'VIEWER');

    expect(
      await captureError(
        insertProjectMembership(orgA, projectAId, userA2, 'CONTRIBUTOR'),
      ),
    ).toMatchObject({
      code: '23505',
      constraint: 'pk_project_memberships',
    });

    const userA3 = await insertUser('proj-a3@example.com');
    await insertOrgMembership(orgA, userA3, 'MEMBER');
    expect(
      await captureError(
        insertProjectMembership(orgA, projectAId, userA3, 'OWNER'),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_project_memberships_role',
    });

    expect(
      await captureError(
        insertProjectMembership(orgA, projectBId, userA, 'LEAD'),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_project_memberships_project',
    });
    expect(
      await captureError(
        insertProjectMembership(orgA, projectAId, userB, 'LEAD'),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_project_memberships_membership',
    });

    // project_teams: valid link, duplicate PK, cross-org project, and cross-org team.
    await dataSource.query(
      `INSERT INTO "project_teams" ("organization_id", "project_id", "team_id")
       VALUES ($1, $2, $3)`,
      [orgA, projectAId, teamAId],
    );
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "project_teams" ("organization_id", "project_id", "team_id")
           VALUES ($1, $2, $3)`,
          [orgA, projectAId, teamAId],
        ),
      ),
    ).toMatchObject({
      code: '23505',
      constraint: 'pk_project_teams',
    });
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "project_teams" ("organization_id", "project_id", "team_id")
           VALUES ($1, $2, $3)`,
          [orgA, projectBId, teamAId],
        ),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_project_teams_project',
    });
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "project_teams" ("organization_id", "project_id", "team_id")
           VALUES ($1, $2, $3)`,
          [orgA, projectAId, teamBId],
        ),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_project_teams_team',
    });

    // ON DELETE RESTRICT on teams, projects, and organization_memberships.
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "teams" WHERE "id" = $1`, [teamAId]),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_project_teams_team',
    });
    expect(
      await captureError(
        dataSource.query(
          `DELETE FROM "organization_memberships" WHERE "id" = $1`,
          [membershipA2Id],
        ),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_project_memberships_membership',
    });
    expect(
      await captureError(
        dataSource.query(
          `DELETE FROM "organization_memberships" WHERE "id" = $1`,
          [membershipAId],
        ),
      ),
    ).toMatchObject({
      code: '23001',
    });
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "projects" WHERE "id" = $1`, [
          projectAId,
        ]),
      ),
    ).toMatchObject({
      code: '23001',
    });
  });

  it('enforces tasks, task_assignments, task_comments, and activity_logs.project_id constraints, cross-org/project FKs, and ON DELETE RESTRICT', async () => {
    const ownerA = await insertUser('tasks-owner-a@example.com');
    const participantA = await insertUser('tasks-participant-a@example.com');
    const nonParticipantA = await insertUser('tasks-outsider-a@example.com');
    const ownerB = await insertUser('tasks-owner-b@example.com');

    const orgA = await insertOrganization('tasks-org-a');
    const orgB = await insertOrganization('tasks-org-b');
    await insertOrgMembership(orgA, ownerA, 'OWNER');
    await insertOrgMembership(orgA, participantA, 'MEMBER');
    await insertOrgMembership(orgA, nonParticipantA, 'MEMBER');
    await insertOrgMembership(orgB, ownerB, 'OWNER');

    const projectA1 = await insertProject({
      organizationId: orgA,
      createdByUserId: ownerA,
      name: 'Project A1',
    });
    const projectA2 = await insertProject({
      organizationId: orgA,
      createdByUserId: ownerA,
      name: 'Project A2',
    });
    const projectB = await insertProject({
      organizationId: orgB,
      createdByUserId: ownerB,
      name: 'Project B',
    });

    await insertProjectMembership(orgA, projectA1, participantA, 'CONTRIBUTOR');
    await insertProjectMembership(orgA, projectA2, participantA, 'CONTRIBUTOR');
    await insertProjectMembership(orgB, projectB, ownerB, 'LEAD');

    // Valid tasks across statuses and priorities.
    const taskA1 = await insertTask({
      organizationId: orgA,
      projectId: projectA1,
      createdByUserId: ownerA,
      status: 'IN_PROGRESS',
      priority: 'HIGH',
    });
    await expect(
      insertTask({
        organizationId: orgA,
        projectId: projectA1,
        createdByUserId: ownerA,
        status: 'DONE',
        priority: 'URGENT',
        completedAt: new Date(),
      }),
    ).resolves.toBeDefined();
    const taskB = await insertTask({
      organizationId: orgB,
      projectId: projectB,
      createdByUserId: ownerB,
    });

    // Rejects completed_at without DONE, and DONE without completed_at.
    for (const nonDoneStatus of ['TODO', 'IN_PROGRESS', 'IN_REVIEW']) {
      expect(
        await captureError(
          insertTask({
            organizationId: orgA,
            projectId: projectA1,
            createdByUserId: ownerA,
            status: nonDoneStatus,
            completedAt: new Date(),
          }),
        ),
      ).toMatchObject({
        code: '23514',
        constraint: 'chk_tasks_completed_at',
      });
    }
    expect(
      await captureError(
        insertTask({
          organizationId: orgA,
          projectId: projectA1,
          createdByUserId: ownerA,
          status: 'DONE',
          completedAt: null,
        }),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_tasks_completed_at',
    });

    // Rejects invalid status, invalid priority, cross-org project, and cross-org creator on tasks.
    expect(
      await captureError(
        insertTask({
          organizationId: orgA,
          projectId: projectA1,
          createdByUserId: ownerA,
          status: 'OPEN',
        }),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_tasks_status',
    });
    expect(
      await captureError(
        insertTask({
          organizationId: orgA,
          projectId: projectA1,
          createdByUserId: ownerA,
          priority: 'CRITICAL',
        }),
      ),
    ).toMatchObject({
      code: '23514',
      constraint: 'chk_tasks_priority',
    });
    expect(
      await captureError(
        insertTask({
          organizationId: orgA,
          projectId: projectB,
          createdByUserId: ownerA,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_tasks_project',
    });
    expect(
      await captureError(
        insertTask({
          organizationId: orgA,
          projectId: projectA1,
          createdByUserId: ownerB,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_tasks_created_by_membership',
    });

    // task_assignments: valid assignment to a project participant.
    const insertAssignment = (params: {
      organizationId?: string;
      projectId?: string;
      taskId?: string;
      userId?: string;
      assignedByUserId?: string;
    }) =>
      dataSource.query(
        `INSERT INTO "task_assignments" (
           "organization_id",
           "project_id",
           "task_id",
           "user_id",
           "assigned_by_user_id"
         )
         VALUES ($1, $2, $3, $4, $5)`,
        [
          params.organizationId ?? orgA,
          params.projectId ?? projectA1,
          params.taskId ?? taskA1,
          params.userId ?? participantA,
          params.assignedByUserId ?? ownerA,
        ],
      );

    await insertAssignment({});

    // Duplicate assignment PK is rejected.
    expect(await captureError(insertAssignment({}))).toMatchObject({
      code: '23505',
      constraint: 'pk_task_assignments',
    });

    // Rejects assignment to an organization member who does NOT participate in the project.
    expect(
      await captureError(insertAssignment({ userId: nonParticipantA })),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_project_membership',
    });

    // Rejects assignment with a project_id different from the task's project_id (even when user participates in that other project).
    const taskA1Second = await insertTask({
      organizationId: orgA,
      projectId: projectA1,
      createdByUserId: ownerA,
      title: 'Second task in A1',
    });
    expect(
      await captureError(
        insertAssignment({
          projectId: projectA2,
          taskId: taskA1Second,
          userId: participantA,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_task',
    });

    // Rejects cross-org task, cross-org project_membership, and cross-org assigner.
    // The first two rows also break the project membership key, and PostgreSQL
    // reports the task key, which is declared first. Without `organization_id`
    // in the task key, it would report the other one.
    expect(
      await captureError(
        insertAssignment({
          organizationId: orgA,
          projectId: projectB,
          taskId: taskB,
          userId: participantA,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_task',
    });
    expect(
      await captureError(
        insertAssignment({
          organizationId: orgB,
          projectId: projectA1,
          taskId: taskA1Second,
          userId: ownerB,
          assignedByUserId: ownerB,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_task',
    });
    // A person of another organization, on a task of this one.
    expect(
      await captureError(
        insertAssignment({ taskId: taskA1Second, userId: ownerB }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_project_membership',
    });
    expect(
      await captureError(
        insertAssignment({
          taskId: taskA1Second,
          userId: participantA,
          assignedByUserId: ownerB,
        }),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_assignments_assigned_by_membership',
    });

    // Prevents deleting a project_membership that still has task_assignments (ON DELETE RESTRICT).
    expect(
      await captureError(
        dataSource.query(
          `DELETE FROM "project_memberships"
           WHERE "project_id" = $1 AND "user_id" = $2`,
          [projectA1, participantA],
        ),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_task_assignments_project_membership',
    });

    // task_comments: valid comment, cross-org task, cross-org author, and ON DELETE RESTRICT.
    await dataSource.query(
      `INSERT INTO "task_comments" ("organization_id", "task_id", "author_user_id", "content")
       VALUES ($1, $2, $3, 'Looks good')`,
      [orgA, taskA1, nonParticipantA],
    );
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "task_comments" ("organization_id", "task_id", "author_user_id", "content")
           VALUES ($1, $2, $3, 'Cross-org task')`,
          [orgA, taskB, ownerA],
        ),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_comments_task',
    });
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "task_comments" ("organization_id", "task_id", "author_user_id", "content")
           VALUES ($1, $2, $3, 'Cross-org author')`,
          [orgA, taskA1, ownerB],
        ),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_task_comments_author_membership',
    });
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "tasks" WHERE "id" = $1`, [taskA1]),
      ),
    ).toMatchObject({
      code: '23001',
    });

    // activity_logs.project_id: allows same-org project, rejects cross-org project, and prevents deleting referenced project.
    await dataSource.query(
      `INSERT INTO "activity_logs" (
         "organization_id",
         "project_id",
         "actor_user_id",
         "action",
         "resource_type",
         "resource_id"
       )
       VALUES ($1, $2, $3, 'project.created', 'project', $2)`,
      [orgA, projectA2, ownerA],
    );
    expect(
      await captureError(
        dataSource.query(
          `INSERT INTO "activity_logs" (
             "organization_id",
             "project_id",
             "actor_user_id",
             "action",
             "resource_type",
             "resource_id"
           )
           VALUES ($1, $2, $3, 'project.updated', 'project', $2)`,
          [orgA, projectB, ownerA],
        ),
      ),
    ).toMatchObject({
      code: '23503',
      constraint: 'fk_activity_logs_project',
    });

    await dataSource.query(
      `DELETE FROM "project_memberships" WHERE "project_id" = $1`,
      [projectA2],
    );
    expect(
      await captureError(
        dataSource.query(`DELETE FROM "projects" WHERE "id" = $1`, [projectA2]),
      ),
    ).toMatchObject({
      code: '23001',
      constraint: 'fk_activity_logs_project',
    });
  });

  it('creates all expected indexes on the phase 3 tables and activity_logs', async () => {
    const rows = await dataSource.query<
      Array<{ tablename: string; indexname: string }>
    >(
      `SELECT tablename, indexname
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND tablename IN (
           'teams',
           'team_memberships',
           'projects',
           'project_memberships',
           'project_teams',
           'tasks',
           'task_assignments',
           'task_comments',
           'activity_logs'
         )`,
    );

    expect(rows).toEqual(
      expect.arrayContaining([
        { tablename: 'teams', indexname: 'pk_teams' },
        { tablename: 'teams', indexname: 'uq_teams_org_id' },
        { tablename: 'teams', indexname: 'uq_teams_org_name_active' },
        { tablename: 'team_memberships', indexname: 'pk_team_memberships' },
        {
          tablename: 'team_memberships',
          indexname: 'idx_team_memberships_org_user',
        },
        { tablename: 'projects', indexname: 'pk_projects' },
        { tablename: 'projects', indexname: 'uq_projects_org_id' },
        {
          tablename: 'projects',
          indexname: 'idx_projects_org_created_at_active',
        },
        {
          tablename: 'project_memberships',
          indexname: 'pk_project_memberships',
        },
        {
          tablename: 'project_memberships',
          indexname: 'uq_project_memberships_org_project_user',
        },
        {
          tablename: 'project_memberships',
          indexname: 'idx_project_memberships_org_user',
        },
        { tablename: 'project_teams', indexname: 'pk_project_teams' },
        {
          tablename: 'project_teams',
          indexname: 'idx_project_teams_org_team',
        },
        { tablename: 'tasks', indexname: 'pk_tasks' },
        { tablename: 'tasks', indexname: 'uq_tasks_org_id' },
        { tablename: 'tasks', indexname: 'uq_tasks_org_project_id' },
        {
          tablename: 'tasks',
          indexname: 'idx_tasks_org_project_status_active',
        },
        { tablename: 'tasks', indexname: 'idx_tasks_org_due_date_open' },
        { tablename: 'task_assignments', indexname: 'pk_task_assignments' },
        {
          tablename: 'task_assignments',
          indexname: 'idx_task_assignments_org_user_project',
        },
        { tablename: 'task_comments', indexname: 'pk_task_comments' },
        {
          tablename: 'task_comments',
          indexname: 'idx_task_comments_org_task_created_at_active',
        },
        {
          tablename: 'activity_logs',
          indexname: 'idx_activity_logs_org_project_created_at',
        },
      ]),
    );
  });

  it('updates updated_at via trigger on teams, projects, tasks, and task_comments and ignores explicit updated_at values', async () => {
    const userId = await insertUser('triggers-p3@example.com');
    const orgId = await insertOrganization('triggers-p3-org');
    await insertOrgMembership(orgId, userId);

    const teamId = await insertTeam({
      organizationId: orgId,
      createdByUserId: userId,
      name: 'Core',
    });
    const projectId = await insertProject({
      organizationId: orgId,
      createdByUserId: userId,
      name: 'Vega',
    });
    const taskId = await insertTask({
      organizationId: orgId,
      projectId,
      createdByUserId: userId,
      title: 'Initial title',
    });
    const [comment] = await dataSource.query<[{ id: string }]>(
      `INSERT INTO "task_comments" ("organization_id", "task_id", "author_user_id", "content")
       VALUES ($1, $2, $3, 'Initial comment')
       RETURNING "id"`,
      [orgId, taskId, userId],
    );

    const targets = [
      {
        table: 'teams',
        id: teamId,
        updateSql: `UPDATE "teams" SET "name" = 'Core Renamed' WHERE "id" = $1`,
      },
      {
        table: 'projects',
        id: projectId,
        updateSql: `UPDATE "projects" SET "name" = 'Vega Renamed' WHERE "id" = $1`,
      },
      {
        table: 'tasks',
        id: taskId,
        updateSql: `UPDATE "tasks" SET "title" = 'Updated title' WHERE "id" = $1`,
      },
      {
        table: 'task_comments',
        id: comment.id,
        updateSql: `UPDATE "task_comments" SET "content" = 'Updated comment' WHERE "id" = $1`,
      },
    ] as const;

    const explicitTimestamp = '2000-01-01T00:00:00.000Z';

    for (const target of targets) {
      await backdateUpdatedAt(dataSource, target.table, target.id);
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

      await backdateUpdatedAt(dataSource, target.table, target.id);
      const [[overridden]] = await dataSource.query<
        [[{ updated_at: Date; db_now: Date }], number]
      >(
        `UPDATE "${target.table}"
         SET "updated_at" = $2::timestamptz
         WHERE "id" = $1
         RETURNING "updated_at", statement_timestamp() AS "db_now"`,
        [target.id, explicitTimestamp],
      );
      expect(overridden.updated_at.getTime()).toBe(overridden.db_now.getTime());
      expect(overridden.updated_at.toISOString()).not.toBe(explicitTimestamp);
    }
  });

  it('dates a new row with one time, the one of its statement, and moves only updated_at when it changes', async () => {
    const userId = await insertUser('dates-p3@example.com');
    const orgId = await insertOrganization('dates-p3-org');
    await insertOrgMembership(orgId, userId);
    const projectId = await insertProject({
      organizationId: orgId,
      createdByUserId: userId,
    });
    const taskId = await insertTask({
      organizationId: orgId,
      projectId,
      createdByUserId: userId,
    });

    for (const [table, insertSql, parameters, updateSql] of [
      [
        'teams',
        `INSERT INTO "teams" ("organization_id", "created_by_user_id", "name")
         VALUES ($1, $2, 'Core')`,
        [orgId, userId],
        `UPDATE "teams" SET "name" = 'Core 2'`,
      ],
      [
        'projects',
        `INSERT INTO "projects" ("organization_id", "created_by_user_id", "name", "visibility", "status")
         VALUES ($1, $2, 'Vega', 'PUBLIC', 'ACTIVE')`,
        [orgId, userId],
        `UPDATE "projects" SET "name" = 'Vega 2'`,
      ],
      [
        'tasks',
        `INSERT INTO "tasks" ("organization_id", "created_by_user_id", "project_id", "title", "status", "priority")
         VALUES ($1, $2, $3, 'Title', 'TODO', 'MEDIUM')`,
        [orgId, userId, projectId],
        `UPDATE "tasks" SET "title" = 'Title 2'`,
      ],
      [
        'task_comments',
        `INSERT INTO "task_comments" ("organization_id", "author_user_id", "task_id", "content")
         VALUES ($1, $2, $3, 'Comment')`,
        [orgId, userId, taskId],
        `UPDATE "task_comments" SET "content" = 'Comment 2'`,
      ],
    ] as const) {
      await dataSource.transaction(async (manager) => {
        // `now()` is fixed here, before the row exists.
        await manager.query('SELECT now()');
        // Compared by PostgreSQL: a `Date` loses the microseconds.
        const [created] = await manager.query<
          [{ id: string; created: string }]
        >(
          `${insertSql}
           RETURNING "id", "created_at"::text AS "created",
             "created_at" = "updated_at" AS "equal",
             "created_at" = statement_timestamp() AS "ofStatement",
             "created_at" > now() AS "afterBegin"`,
          [...parameters],
        );
        expect(created, table).toMatchObject({
          equal: true,
          ofStatement: true,
          afterBegin: true,
        });

        const [[changed]] = await manager.query<[[object], number]>(
          `${updateSql} WHERE "id" = $1
           RETURNING "created_at"::text AS "created",
             "updated_at" > "created_at" AS "advanced"`,
          [created.id],
        );
        expect(changed, table).toEqual({
          created: created.created,
          advanced: true,
        });
      });
    }
  });

  it('applies phase 3 migration on a database with organizations and activity, reverts cleanly, and re-applies without losing existing data', async () => {
    const baseDatabaseUrl = inject('databaseUrl');
    const tempDbName = `work_migrations_${randomUUID().replaceAll('-', '')}`;
    const tempUrl = new URL(baseDatabaseUrl);
    tempUrl.pathname = `/${tempDbName}`;
    const tempDatabaseUrl = tempUrl.toString();

    const adminClient = new pg.Client({ connectionString: baseDatabaseUrl });
    await adminClient.connect();

    let phase2Ds: DataSource | undefined;
    let fullDs: DataSource | undefined;
    try {
      await adminClient.query(`CREATE DATABASE "${tempDbName}"`);

      phase2Ds = await new DataSource({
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

      await phase2Ds.runMigrations();
      const [user] = await phase2Ds.query<[{ id: string }]>(
        `INSERT INTO "users" ("email", "password_hash", "first_name", "last_name", "status")
         VALUES ('ana@example.com', 'hash-ana', 'Ana', 'García', 'ACTIVE')
         RETURNING "id"`,
      );
      const [org] = await phase2Ds.query<[{ id: string }]>(
        `INSERT INTO "organizations" ("name", "slug")
         VALUES ('Acme', 'acme')
         RETURNING "id"`,
      );
      await phase2Ds.query(
        `INSERT INTO "organization_memberships" ("organization_id", "user_id", "role", "status")
         VALUES ($1, $2, 'OWNER', 'ACTIVE')`,
        [org.id, user.id],
      );
      const [existingLog] = await phase2Ds.query<[{ id: string }]>(
        `INSERT INTO "activity_logs" (
           "organization_id",
           "actor_user_id",
           "action",
           "resource_type",
           "resource_id",
           "metadata"
         )
         VALUES ($1, $2, 'organization.created', 'organization', $1, '{"seed":true}'::jsonb)
         RETURNING "id"`,
        [org.id, user.id],
      );
      const readTriggerFunction = (ds: DataSource) =>
        ds.query<[{ definition: string }]>(
          `SELECT pg_get_functiondef('set_updated_at'::regproc) AS "definition"`,
        );
      const phase2Function = await readTriggerFunction(phase2Ds);
      expect(phase2Function[0].definition).toContain(':= now()');
      await phase2Ds.destroy();
      phase2Ds = undefined;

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
          join(
            import.meta.dirname,
            '../src/common/database/migrations/1798761600000-CreateTeamsProjectsAndTasksTables.{ts,js}',
          ),
        ],
      }).initialize();
      fullDs = activeDs;

      const readExisting = () =>
        activeDs.query<
          Array<{
            orgSlug: string;
            logId: string;
            action: string;
          }>
        >(
          `SELECT
             o."slug" AS "orgSlug",
             a."id" AS "logId",
             a."action"
           FROM "organizations" o
           JOIN "activity_logs" a ON a."organization_id" = o."id"`,
        );

      // Apply phase 3 migration over existing organizations and activity.
      const applied = await fullDs.runMigrations();
      expect(applied.map((m) => m.name)).toEqual([
        'CreateTeamsProjectsAndTasksTables1798761600000',
      ]);
      expect(await readExisting()).toEqual([
        {
          orgSlug: 'acme',
          logId: existingLog.id,
          action: 'organization.created',
        },
      ]);
      expect(
        await fullDs.query(
          `SELECT "project_id" AS "projectId" FROM "activity_logs" WHERE "id" = $1`,
          [existingLog.id],
        ),
      ).toEqual([{ projectId: null }]);

      expect((await readTriggerFunction(fullDs))[0].definition).toContain(
        ':= statement_timestamp()',
      );

      // Revert phase 3 migration only.
      await fullDs.undoLastMigration();

      expect(await readTriggerFunction(fullDs)).toEqual(phase2Function);

      expect(await readExisting()).toEqual([
        {
          orgSlug: 'acme',
          logId: existingLog.id,
          action: 'organization.created',
        },
      ]);

      const remainingPhase3 = await fullDs.query<
        Array<{
          teams: string | null;
          team_memberships: string | null;
          projects: string | null;
          project_memberships: string | null;
          project_teams: string | null;
          tasks: string | null;
          task_assignments: string | null;
          task_comments: string | null;
          project_id_cols: number;
          project_idx_count: number;
          phase3_triggers: number;
          fn_count: number;
        }>
      >(
        `SELECT
           to_regclass('public.teams')::text AS teams,
           to_regclass('public.team_memberships')::text AS team_memberships,
           to_regclass('public.projects')::text AS projects,
           to_regclass('public.project_memberships')::text AS project_memberships,
           to_regclass('public.project_teams')::text AS project_teams,
           to_regclass('public.tasks')::text AS tasks,
           to_regclass('public.task_assignments')::text AS task_assignments,
           to_regclass('public.task_comments')::text AS task_comments,
           (SELECT COUNT(*)::int FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'activity_logs' AND column_name = 'project_id') AS project_id_cols,
           (SELECT COUNT(*)::int FROM pg_indexes
            WHERE schemaname = 'public' AND indexname = 'idx_activity_logs_org_project_created_at') AS project_idx_count,
           (SELECT COUNT(*)::int FROM pg_trigger
            WHERE tgname IN (
              'trg_teams_set_updated_at',
              'trg_projects_set_updated_at',
              'trg_tasks_set_updated_at',
              'trg_task_comments_set_updated_at'
            )) AS phase3_triggers,
           (SELECT COUNT(*)::int FROM pg_proc WHERE proname = 'set_updated_at') AS fn_count`,
      );
      expect(remainingPhase3).toEqual([
        {
          teams: null,
          team_memberships: null,
          projects: null,
          project_memberships: null,
          project_teams: null,
          tasks: null,
          task_assignments: null,
          task_comments: null,
          project_id_cols: 0,
          project_idx_count: 0,
          phase3_triggers: 0,
          fn_count: 1,
        },
      ]);

      // Re-apply via production migration runner without losing organizations or activity.
      await runMigrations({
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
        NODE_ENV: 'production',
        DATABASE_URL: tempDatabaseUrl,
      });

      expect(await readExisting()).toEqual([
        {
          orgSlug: 'acme',
          logId: existingLog.id,
          action: 'organization.created',
        },
      ]);
      expect(
        await fullDs.query(
          `SELECT "project_id" AS "projectId" FROM "activity_logs" WHERE "id" = $1`,
          [existingLog.id],
        ),
      ).toEqual([{ projectId: null }]);
    } finally {
      try {
        if (phase2Ds?.isInitialized === true) {
          await phase2Ds.destroy();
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
