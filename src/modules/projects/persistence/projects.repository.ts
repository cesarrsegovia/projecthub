import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { toLockClause, type LockMode } from '../../../common/database/index.js';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  EditableProject,
  ListedProject,
  ProjectRecord,
  ProjectWithRole,
  VisibleProject,
} from '../application/projects.types.js';

const PROJECT_COLUMNS = `
         p."id",
         p."name",
         p."description",
         p."visibility",
         p."status",
         p."start_date" AS "startDate",
         p."due_date" AS "dueDate",
         p."archived_at" AS "archivedAt",
         p."created_at" AS "createdAt",
         p."updated_at" AS "updatedAt"`;

/** The user is `$2`. */
const FROM_PROJECTS_WITH_ROLE = `
       FROM "projects" p
       LEFT JOIN "project_memberships" m
         ON m."organization_id" = p."organization_id"
         AND m."project_id" = p."id"
         AND m."user_id" = $2`;

/** The teams are `$4`. */
const READS_THROUGH_TEAM = `EXISTS (
           SELECT 1 FROM "project_teams" pt
           WHERE pt."organization_id" = p."organization_id"
             AND pt."project_id" = p."id"
             AND pt."team_id" = ANY($4::uuid[])
         )`;

/**
 * The only place that says which projects a listing has (RN-11 and RN-12). Its
 * parameters, from `$1` to `$4`, are `visibleProjectsParameters()`.
 */
function fromVisibleProjects(archived: boolean): string {
  return `${FROM_PROJECTS_WITH_ROLE}
       WHERE p."organization_id" = $1
         AND p."archived_at" ${archived ? 'IS NOT NULL' : 'IS NULL'}
         AND (
           $3::boolean
           OR p."visibility" = 'PUBLIC'
           OR m."role" IS NOT NULL
           OR ${READS_THROUGH_TEAM}
         )`;
}

function visibleProjectsParameters({
  organizationId,
  userId,
  seesEveryProject,
  teamIds,
}: VisibleProjectsQuery): unknown[] {
  return [organizationId, userId, seesEveryProject, teamIds];
}

export interface VisibleProjectsQuery {
  readonly organizationId: string;
  readonly userId: string;
  /**
   * Without it, the public ones, the ones where the user participates and the
   * ones associated with any of `teamIds`.
   */
  readonly seesEveryProject: boolean;
  readonly teamIds: readonly string[];
  readonly archived: boolean;
}

/** None of these methods decides the access: `ProjectAccessService` does. */
@Injectable()
export class ProjectsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async insert(
    manager: EntityManager,
    organizationId: string,
    createdByUserId: string,
    project: EditableProject,
  ): Promise<ProjectRecord> {
    const [inserted] = await manager.query<[ProjectRecord]>(
      `INSERT INTO "projects" AS p
         ("organization_id", "created_by_user_id", "name", "description",
          "visibility", "status", "start_date", "due_date")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${PROJECT_COLUMNS}`,
      [
        organizationId,
        createdByUserId,
        project.name,
        project.description,
        project.visibility,
        project.status,
        project.startDate,
        project.dueDate,
      ],
    );
    return inserted;
  }

  /**
   * The project with the role in it of `userId`, whether or not they can see
   * it. Inside a transaction, pass its `manager`.
   */
  async findForUser(
    organizationId: string,
    projectId: string,
    userId: string,
    executor: Pick<EntityManager, 'query'> = this.dataSource,
  ): Promise<ProjectWithRole | undefined> {
    const [project] = await executor.query<ProjectWithRole[]>(
      `SELECT ${PROJECT_COLUMNS},
         m."role" AS "projectRole"
       ${FROM_PROJECTS_WITH_ROLE}
       WHERE p."organization_id" = $1 AND p."id" = $3`,
      [organizationId, userId, projectId],
    );
    return project;
  }

  /** From the oldest to the newest. */
  async listVisible(
    query: VisibleProjectsQuery,
    page: PageRequest,
  ): Promise<Page<ListedProject>> {
    const pagination = paginate({
      dateColumn: 'p."created_at"',
      idColumn: 'p."id"',
      direction: 'ASC',
      page,
      parameters: visibleProjectsParameters(query),
    });
    const rows = await this.dataSource.query<
      Array<ListedProject & PositionedRow>
    >(
      `SELECT ${PROJECT_COLUMNS},
         m."role" AS "projectRole",
         ${READS_THROUGH_TEAM} AS "readsThroughTeam",
         ${pagination.positionColumns}
       ${fromVisibleProjects(query.archived)}
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /** The same ones as `listVisible()`, all of them and in no order. */
  listAllVisible(query: VisibleProjectsQuery): Promise<VisibleProject[]> {
    return this.dataSource.query<VisibleProject[]>(
      `SELECT p."id", p."status"
       ${fromVisibleProjects(query.archived)}`,
      visibleProjectsParameters(query),
    );
  }

  /**
   * Only `ProjectAccessService.lock()` calls it, after locking the
   * organization. Locks nothing if the project does not exist.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    mode: LockMode,
  ): Promise<void> {
    await manager.query(
      `SELECT 1 FROM "projects"
       WHERE "organization_id" = $1 AND "id" = $2
       ${toLockClause(mode)}`,
      [organizationId, projectId],
    );
  }

  /** The caller must have locked the project as `'exclusive'`. */
  async update(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    project: EditableProject,
  ): Promise<ProjectRecord> {
    const [[updated]] = await manager.query<[[ProjectRecord], number]>(
      `UPDATE "projects" p
       SET "name" = $3,
           "description" = $4,
           "visibility" = $5,
           "status" = $6,
           "start_date" = $7,
           "due_date" = $8
       WHERE p."organization_id" = $1 AND p."id" = $2
       RETURNING ${PROJECT_COLUMNS}`,
      [
        organizationId,
        projectId,
        project.name,
        project.description,
        project.visibility,
        project.status,
        project.startDate,
        project.dueDate,
      ],
    );
    return updated;
  }

  /** The caller must have locked the project as `'exclusive'`. */
  async setArchived(
    manager: EntityManager,
    organizationId: string,
    projectId: string,
    archived: boolean,
  ): Promise<ProjectRecord> {
    const [[updated]] = await manager.query<[[ProjectRecord], number]>(
      `UPDATE "projects" p
       SET "archived_at" = CASE WHEN $3::boolean THEN clock_timestamp() END
       WHERE p."organization_id" = $1 AND p."id" = $2
       RETURNING ${PROJECT_COLUMNS}`,
      [organizationId, projectId, archived],
    );
    return updated;
  }
}
