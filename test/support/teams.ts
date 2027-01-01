import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface NewTestTeam {
  readonly name?: string;
  readonly description?: string | null;
  readonly archived?: boolean;
  /** A PostgreSQL date. */
  readonly createdAt?: string;
}

/**
 * Straight into the database, without activity or rate limits. `createdBy` has
 * to be a member of the organization.
 */
export async function insertTeam(
  app: INestApplication,
  organizationId: string,
  createdBy: string,
  {
    name = 'Backend',
    description = null,
    archived = false,
    createdAt = 'now',
  }: NewTestTeam = {},
): Promise<string> {
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "teams"
       ("organization_id", "name", "description", "created_by_user_id", "archived_at", "created_at")
     VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END, $6)
     RETURNING "id"`,
    [organizationId, name, description, createdBy, archived, createdAt],
  );
  return id;
}

export async function insertTeamMembership(
  app: INestApplication,
  organizationId: string,
  teamId: string,
  userId: string,
  isLead = false,
  /** A PostgreSQL date. */
  joinedAt = 'now',
): Promise<void> {
  await app.get(DataSource).query(
    `INSERT INTO "team_memberships"
       ("organization_id", "team_id", "user_id", "is_lead", "joined_at")
     VALUES ($1, $2, $3, $4, $5)`,
    [organizationId, teamId, userId, isLead, joinedAt],
  );
}
