import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ProjectAccessLevel } from '../../src/modules/projects/index.js';
import type { IdentityClient } from './identity-client.js';
import {
  insertMembership,
  insertOrganization,
  registerUser,
  type TestUser,
} from './organizations.js';

export interface NewTestProject {
  readonly name?: string;
  readonly visibility?: 'PUBLIC' | 'PRIVATE';
  readonly startDate?: string | null;
  readonly dueDate?: string | null;
  readonly archived?: boolean;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

/**
 * Straight into the database, without activity, rate limits or participants.
 * `createdByUserId` must have a membership, active or not.
 */
export async function insertProject(
  app: INestApplication,
  organizationId: string,
  createdByUserId: string,
  {
    name = 'Apollo',
    visibility = 'PRIVATE',
    startDate = null,
    dueDate = null,
    archived = false,
    createdAt = 'now',
  }: NewTestProject = {},
): Promise<string> {
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "projects"
       ("organization_id", "created_by_user_id", "name", "visibility", "status",
        "start_date", "due_date", "archived_at", "created_at")
     VALUES ($1, $2, $3, $4, 'PLANNED', $5, $6, CASE WHEN $7 THEN now() END, $8)
     RETURNING "id"`,
    [
      organizationId,
      createdByUserId,
      name,
      visibility,
      startDate,
      dueDate,
      archived,
      createdAt,
    ],
  );
  return id;
}

export async function insertProjectMembership(
  app: INestApplication,
  organizationId: string,
  projectId: string,
  userId: string,
  role: 'LEAD' | 'CONTRIBUTOR' | 'VIEWER',
  /** A PostgreSQL date. */
  joinedAt = 'now',
): Promise<void> {
  await app.get(DataSource).query(
    `INSERT INTO "project_memberships"
       ("organization_id", "project_id", "user_id", "role", "joined_at")
     VALUES ($1, $2, $3, $4, $5)`,
    [organizationId, projectId, userId, role, joinedAt],
  );
}

export async function insertProjectTeam(
  app: INestApplication,
  organizationId: string,
  projectId: string,
  teamId: string,
  /** A PostgreSQL date. */
  assignedAt = 'now',
): Promise<void> {
  await app.get(DataSource).query(
    `INSERT INTO "project_teams"
       ("organization_id", "project_id", "team_id", "assigned_at")
     VALUES ($1, $2, $3, $4)`,
    [organizationId, projectId, teamId, assignedAt],
  );
}

export interface TestProjectIds {
  readonly organizationId: string;
  readonly projectId: string;
}

/**
 * A project, in an organization of its own, where `user` has that level. It is
 * private, except for a reader.
 */
export async function insertProjectFor(
  app: INestApplication,
  user: TestUser,
  level: ProjectAccessLevel,
  project?: NewTestProject,
): Promise<TestProjectIds> {
  const organizationId = await insertOrganization(app);
  await insertMembership(
    app,
    organizationId,
    user.id,
    level === 'FULL' ? 'ADMIN' : 'MEMBER',
  );
  const projectId = await insertProject(app, organizationId, user.id, {
    visibility: level === 'READER' ? 'PUBLIC' : 'PRIVATE',
    ...project,
  });
  if (level !== 'FULL' && level !== 'READER') {
    await insertProjectMembership(
      app,
      organizationId,
      projectId,
      user.id,
      level,
    );
  }
  return { organizationId, projectId };
}

/** Registers someone else, a member of the organization, in the project. */
export async function registerParticipant(
  app: INestApplication,
  client: IdentityClient,
  { organizationId, projectId }: TestProjectIds,
  name: string,
  role: 'LEAD' | 'CONTRIBUTOR' | 'VIEWER',
): Promise<TestUser> {
  const user = await registerUser(client, name);
  await insertMembership(app, organizationId, user.id, 'MEMBER');
  await insertProjectMembership(app, organizationId, projectId, user.id, role);
  return user;
}
