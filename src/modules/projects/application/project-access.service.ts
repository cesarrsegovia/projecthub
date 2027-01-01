import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type {
  OrganizationContext,
  OrganizationRole,
} from '../../../common/access/index.js';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { OrganizationAccessService } from '../../organizations/index.js';
import { TeamDirectoryService } from '../../teams/index.js';
import {
  allowsProjectAction,
  controlsEveryProject,
  isAllowedWhenArchived,
  lockModeOf,
  resolveProjectAccess,
  type ProjectAction,
  type ProjectWriteAction,
} from '../domain/project-access.js';
import { ProjectTeamsRepository } from '../persistence/project-teams.repository.js';
import {
  ProjectsRepository,
  type VisibleProjectsQuery,
} from '../persistence/projects.repository.js';
import {
  insufficientProjectRoleException,
  projectArchivedException,
  projectNotFoundException,
} from './project.exceptions.js';
import type {
  AccessibleProject,
  ListedProject,
  ProjectWithRole,
  VisibleProject,
} from './projects.types.js';

export interface ProjectCheckRequest {
  /** As the organization guard resolved it. */
  readonly organization: OrganizationContext;
  /** Any text: a malformed one is a project that does not exist. */
  readonly projectId: string;
  readonly userId: string;
  readonly action: ProjectAction;
}

export interface ProjectLockRequest {
  readonly organizationId: string;
  /** Any text: a malformed one is a project that does not exist. */
  readonly projectId: string;
  readonly userId: string;
  /** It also decides how the project is locked. */
  readonly action: ProjectWriteAction;
}

export interface VisibleProjectsRequest {
  /** As the organization guard resolved it. */
  readonly organization: OrganizationContext;
  readonly userId: string;
  /** Only the archived ones, or only the others. */
  readonly archived: boolean;
}

export interface ProjectListRequest extends VisibleProjectsRequest {
  readonly page: PageRequest;
}

interface DecisionRequest {
  readonly organizationId: string;
  /** In the organization. */
  readonly role: OrganizationRole;
  readonly userId: string;
  readonly action: ProjectAction;
}

function toAccessibleProject(
  organizationRole: OrganizationRole,
  { projectRole, readsThroughTeam, ...project }: ListedProject,
): AccessibleProject | undefined {
  const access = resolveProjectAccess({
    organizationRole,
    projectRole,
    readsThroughTeam,
    visibility: project.visibility,
  });
  return access === undefined ? undefined : { ...project, access };
}

/**
 * The only place that decides who can do what in a project. The guard uses
 * `check()`, and every transaction that writes in a project uses `lock()`. Both
 * answer, in this order:
 *
 * 1. `404 PROJECT_NOT_FOUND`: it does not exist in the organization, or the
 *    person cannot see it.
 * 2. `403 INSUFFICIENT_PROJECT_ROLE`: they see it, but cannot do the action.
 * 3. `409 PROJECT_ARCHIVED`: they could, but it is archived.
 */
@Injectable()
export class ProjectAccessService {
  constructor(
    private readonly projects: ProjectsRepository,
    private readonly projectTeams: ProjectTeamsRepository,
    private readonly organizations: OrganizationAccessService,
    private readonly teams: TeamDirectoryService,
  ) {}

  /** To read, and for the guard. It locks nothing: to write, use `lock()`. */
  async check({
    organization: { organizationId, role },
    projectId,
    userId,
    action,
  }: ProjectCheckRequest): Promise<AccessibleProject> {
    const project = isUUID(projectId, 'loose')
      ? await this.projects.findForUser(organizationId, projectId, userId)
      : undefined;
    return this.decide({ organizationId, role, userId, action }, project);
  }

  /**
   * The first thing a transaction that writes in a project does. It locks the
   * organization, always shared, and then the project (ADR-0006), so the caller
   * must not have locked anything else, nor the organization itself. What it
   * returns cannot change until the transaction ends: teams are not locked, but
   * they only give reading (RN-12), which does not pass this check.
   *
   * The action decides the mode: exclusive if it changes the project, its
   * participants or its teams; shared if it writes tasks, assignments or
   * comments. Call it once in each transaction: going from shared to exclusive
   * causes deadlocks. It also answers the errors of the organization, before
   * the ones of the project.
   */
  async lock(
    manager: EntityManager,
    { organizationId, projectId, userId, action }: ProjectLockRequest,
  ): Promise<AccessibleProject> {
    const { role } = await this.organizations.lock(
      manager,
      organizationId,
      userId,
      { mode: 'shared' },
    );
    if (!isUUID(projectId, 'loose')) {
      throw projectNotFoundException();
    }
    await this.projects.lock(
      manager,
      organizationId,
      projectId,
      lockModeOf(action),
    );
    // In another statement, which sees what was saved while waiting.
    const project = await this.projects.findForUser(
      organizationId,
      projectId,
      userId,
      manager,
    );
    return this.decide(
      { organizationId, role, userId, action },
      project,
      manager,
    );
  }

  /**
   * For an action that depends on what the request says or on what the
   * transaction reads, besides the one already given to `lock()`: changing the
   * visibility, or deleting the comment of someone else.
   */
  assertAllowed(project: AccessibleProject, action: ProjectAction): void {
    if (!allowsProjectAction(project.access, action)) {
      throw insufficientProjectRoleException();
    }
    if (project.archivedAt !== null && !isAllowedWhenArchived(action)) {
      throw projectArchivedException();
    }
  }

  /** The projects that the person can see, from the oldest to the newest. */
  async list({
    page,
    ...request
  }: ProjectListRequest): Promise<Page<AccessibleProject>> {
    const { items, nextCursor } = await this.projects.listVisible(
      await this.toVisibleProjectsQuery(request),
      page,
    );
    return {
      items: items.map((item) => {
        const project = toAccessibleProject(request.organization.role, item);
        if (project === undefined) {
          // The query and the policy disagree: better to fail than to show it.
          throw new Error('The listing has a project that the user cannot see');
        }
        return project;
      }),
      nextCursor,
    };
  }

  /**
   * The same projects as `list()`, without pages and in no order. For totals:
   * to show them, use `list()`.
   */
  async listAll(request: VisibleProjectsRequest): Promise<VisibleProject[]> {
    return this.projects.listAllVisible(
      await this.toVisibleProjectsQuery(request),
    );
  }

  /** Asks for the teams only if the role does not already show everything. */
  private async toVisibleProjectsQuery({
    organization: { organizationId, role },
    userId,
    archived,
  }: VisibleProjectsRequest): Promise<VisibleProjectsQuery> {
    const seesEveryProject = controlsEveryProject(role);
    return {
      organizationId,
      userId,
      seesEveryProject,
      teamIds: seesEveryProject
        ? []
        : await this.teams.findActiveTeamIds(organizationId, userId),
      archived,
    };
  }

  private async decide(
    request: DecisionRequest,
    found: ProjectWithRole | undefined,
    manager?: EntityManager,
  ): Promise<AccessibleProject> {
    const project =
      found === undefined
        ? undefined
        : await this.resolve(request, found, manager);
    if (project === undefined) {
      throw projectNotFoundException();
    }
    this.assertAllowed(project, request.action);
    return project;
  }

  /** Asks for the teams only if nothing else lets the person see it. */
  private async resolve(
    { organizationId, role, userId }: DecisionRequest,
    found: ProjectWithRole,
    manager: EntityManager | undefined,
  ): Promise<AccessibleProject | undefined> {
    const project = toAccessibleProject(role, {
      ...found,
      readsThroughTeam: false,
    });
    if (project !== undefined) {
      return project;
    }
    const teamIds = await this.teams.findActiveTeamIds(
      organizationId,
      userId,
      manager,
    );
    const readsThroughTeam =
      teamIds.length > 0 &&
      (await this.projectTeams.hasAny(
        organizationId,
        found.id,
        teamIds,
        manager,
      ));
    return toAccessibleProject(role, { ...found, readsThroughTeam });
  }
}
