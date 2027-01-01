import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type { ProjectTeamRecord } from '../application/projects.types.js';

const PROJECT_TEAM_COLUMNS = `
         pt."team_id" AS "teamId",
         pt."assigned_at" AS "assignedAt"`;

/**
 * Every write method expects the caller to have locked the organization
 * (shared) and the project (exclusive) first (ADR-0006).
 */
@Injectable()
export class ProjectTeamsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** Whether any of `teamIds` is associated with the project. */
  async hasAny(
    organizationId: string,
    projectId: string,
    teamIds: readonly string[],
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<boolean> {
    const rows = await executor.query<unknown[]>(
      `SELECT 1 FROM "project_teams" pt
       WHERE pt."organization_id" = $1
         AND pt."project_id" = $2
         AND pt."team_id" = ANY($3::uuid[])
       LIMIT 1`,
      [organizationId, projectId, teamIds],
    );
    return rows.length > 0;
  }

  async find(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    teamId: string,
  ): Promise<ProjectTeamRecord | undefined> {
    const [found] = await manager.query<ProjectTeamRecord[]>(
      `SELECT ${PROJECT_TEAM_COLUMNS}
       FROM "project_teams" pt
       WHERE pt."organization_id" = $1
         AND pt."project_id" = $2
         AND pt."team_id" = $3`,
      [organizationId, projectId, teamId],
    );
    return found;
  }

  /** From the one associated first to the last one. */
  async list(
    organizationId: string,
    projectId: string,
    page: PageRequest,
  ): Promise<Page<ProjectTeamRecord>> {
    const pagination = paginate({
      dateColumn: 'pt."assigned_at"',
      idColumn: 'pt."team_id"',
      direction: 'ASC',
      page,
      parameters: [organizationId, projectId],
    });
    const rows = await this.dataSource.query<
      Array<ProjectTeamRecord & PositionedRow>
    >(
      `SELECT ${PROJECT_TEAM_COLUMNS},
         ${pagination.positionColumns}
       FROM "project_teams" pt
       WHERE pt."organization_id" = $1
         AND pt."project_id" = $2
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /** `assigned_at` is the current time: the transaction may have waited. */
  async insert(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    teamId: string,
  ): Promise<ProjectTeamRecord> {
    const [inserted] = await manager.query<[ProjectTeamRecord]>(
      `INSERT INTO "project_teams" AS pt
         ("organization_id", "project_id", "team_id", "assigned_at")
       VALUES ($1, $2, $3, clock_timestamp())
       RETURNING ${PROJECT_TEAM_COLUMNS}`,
      [organizationId, projectId, teamId],
    );
    return inserted;
  }

  /** Returns false if it was not associated. */
  async remove(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    teamId: string,
  ): Promise<boolean> {
    const [, removed] = await manager.query<[unknown[], number]>(
      `DELETE FROM "project_teams"
       WHERE "organization_id" = $1 AND "project_id" = $2 AND "team_id" = $3`,
      [organizationId, projectId, teamId],
    );
    return removed === 1;
  }
}
