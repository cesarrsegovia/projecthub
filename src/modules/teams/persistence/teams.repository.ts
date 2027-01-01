import { Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import { toLockClause, type LockMode } from '../../../common/database/index.js';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  TeamChanges,
  TeamSummary,
  TeamView,
} from '../application/teams.types.js';

const UNIQUE_VIOLATION_CODE = '23505';
const ACTIVE_TEAM_NAME_INDEX = 'uq_teams_org_name_active';

const TEAM_COLUMNS = `
         t."id",
         t."name",
         t."description",
         t."archived_at" AS "archivedAt",
         t."created_at" AS "createdAt",
         t."updated_at" AS "updatedAt"`;

export interface NewTeam {
  readonly organizationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly createdByUserId: string;
}

/** Whether PostgreSQL rejected an active duplicate team name in the same org. */
export function isActiveTeamNameConflict(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const { code, constraint } = error as unknown as {
    code?: unknown;
    constraint?: unknown;
  };
  return (
    code === UNIQUE_VIOLATION_CODE && constraint === ACTIVE_TEAM_NAME_INDEX
  );
}

/**
 * Every date comes from the clock of the database, never from the API's.
 * Every write method expects the caller to have locked the organization first
 * (ADR-0006), and for updates to an existing team, the team row itself.
 */
@Injectable()
export class TeamsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns `undefined` if another unarchived team in the organization uses the
   * same name (case-insensitively). If a simultaneous transaction is saving the
   * same one, PostgreSQL waits for its outcome.
   */
  async insertIfNameIsFree(
    manager: EntityManager,
    team: NewTeam,
  ): Promise<TeamView | undefined> {
    const [created] = await manager.query<TeamView[]>(
      `INSERT INTO "teams" AS t
         ("organization_id", "name", "description", "created_by_user_id")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("organization_id", lower("name")) WHERE "archived_at" IS NULL DO NOTHING
       RETURNING ${TEAM_COLUMNS}`,
      [team.organizationId, team.name, team.description, team.createdByUserId],
    );
    return created;
  }

  /**
   * Returns `undefined` if the team does not exist or belongs to another
   * organization. Also returns archived teams.
   */
  async findById(
    organizationId: string,
    teamId: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<TeamView | undefined> {
    const [team] = await executor.query<TeamView[]>(
      `SELECT ${TEAM_COLUMNS}
       FROM "teams" t
       WHERE t."organization_id" = $1 AND t."id" = $2`,
      [organizationId, teamId],
    );
    return team;
  }

  /** Of `teamIds`, also the archived ones, in no particular order. */
  async findSummaries(
    organizationId: string,
    teamIds: readonly string[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<TeamSummary[]> {
    return executor.query<TeamSummary[]>(
      `SELECT t."id", t."name", t."archived_at" AS "archivedAt"
       FROM "teams" t
       WHERE t."organization_id" = $1 AND t."id" = ANY($2::uuid[])`,
      [organizationId, teamIds],
    );
  }

  /**
   * From the oldest to the newest. Without archived teams unless `archived` is
   * true, in which case only archived teams are returned.
   */
  async list(
    organizationId: string,
    archived: boolean,
    page: PageRequest,
  ): Promise<Page<TeamView>> {
    const pagination = paginate({
      dateColumn: 't."created_at"',
      idColumn: 't."id"',
      direction: 'ASC',
      page,
      parameters: [organizationId],
    });
    const archivedFilter = archived
      ? 't."archived_at" IS NOT NULL'
      : 't."archived_at" IS NULL';
    const rows = await this.dataSource.query<Array<TeamView & PositionedRow>>(
      `SELECT ${TEAM_COLUMNS},
         ${pagination.positionColumns}
       FROM "teams" t
       WHERE t."organization_id" = $1
         AND ${archivedFilter}
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /**
   * Locks the team, `FOR UPDATE` or `FOR SHARE`, if it exists in the
   * organization. The caller must have locked the organization first, and read
   * the team again afterwards, in another statement (ADR-0006).
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    mode: LockMode,
  ): Promise<void> {
    await manager.query(
      `SELECT 1 FROM "teams"
       WHERE "organization_id" = $1 AND "id" = $2
       ${toLockClause(mode)}`,
      [organizationId, teamId],
    );
  }

  /**
   * Updates only the columns present in `changes`. At least one field must be
   * defined. The caller must have locked the organization and the team.
   */
  async update(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    changes: TeamChanges,
  ): Promise<TeamView> {
    const assignments: string[] = [];
    const parameters: unknown[] = [organizationId, teamId];
    if (changes.name !== undefined) {
      assignments.push(`"name" = $${parameters.push(changes.name)}`);
    }
    if (changes.description !== undefined) {
      assignments.push(
        `"description" = $${parameters.push(changes.description)}`,
      );
    }
    const [[updated]] = await manager.query<[[TeamView], number]>(
      `UPDATE "teams" t
       SET ${assignments.join(', ')}
       WHERE t."organization_id" = $1 AND t."id" = $2
       RETURNING ${TEAM_COLUMNS}`,
      parameters,
    );
    return updated;
  }

  /** The caller must have locked the organization and the team. */
  async archive(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
  ): Promise<TeamView> {
    const [[archived]] = await manager.query<[[TeamView], number]>(
      `UPDATE "teams" t
       SET "archived_at" = clock_timestamp()
       WHERE t."organization_id" = $1 AND t."id" = $2
       RETURNING ${TEAM_COLUMNS}`,
      [organizationId, teamId],
    );
    return archived;
  }

  /** The caller must have locked the organization and the team. */
  async restore(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
  ): Promise<TeamView> {
    const [[restored]] = await manager.query<[[TeamView], number]>(
      `UPDATE "teams" t
       SET "archived_at" = NULL
       WHERE t."organization_id" = $1 AND t."id" = $2
       RETURNING ${TEAM_COLUMNS}`,
      [organizationId, teamId],
    );
    return restored;
  }
}
