import type { OrganizationRole } from '../../../common/access/index.js';
import type { ProjectRole, ProjectVisibility } from './project-attributes.js';

/** The columns of the project matrix in docs/domain/permisos.md. */
export const PROJECT_ACCESS_LEVELS = [
  /** Owners and admins of the organization. */
  'FULL',
  'LEAD',
  'CONTRIBUTOR',
  'VIEWER',
  /** Sees it without participating: it is public, or through a team (RN-12). */
  'READER',
] as const;

export type ProjectAccessLevel = (typeof PROJECT_ACCESS_LEVELS)[number];

/** Who can do what: one line for each row of the matrix. */
const LEVELS_BY_ACTION = {
  /** The project, its tasks, its comments and its activity. */
  'project.view': PROJECT_ACCESS_LEVELS,
  'comment.create': ['FULL', 'LEAD', 'CONTRIBUTOR'],
  /** Create and edit tasks, and change their status. */
  'task.write': ['FULL', 'LEAD', 'CONTRIBUTOR'],
  /** Assign participants to tasks, and unassign them. */
  'task.assign': ['FULL', 'LEAD', 'CONTRIBUTOR'],
  'task.delete': ['FULL', 'LEAD'],
  /** Nobody edits the comments of others. The caller checks the author. */
  'comment.edit_own': ['FULL', 'LEAD', 'CONTRIBUTOR'],
  /** The caller checks the author: for others, `comment.delete_any`. */
  'comment.delete_own': ['FULL', 'LEAD', 'CONTRIBUTOR'],
  'comment.delete_any': ['FULL', 'LEAD'],
  /** Not its visibility: `project.change_visibility`. */
  'project.update': ['FULL', 'LEAD'],
  /** Add and remove contributors and viewers. For leads, `lead.manage`. */
  'participant.manage': ['FULL', 'LEAD'],
  /** Name a lead, or change or remove one. */
  'lead.manage': ['FULL'],
  /** Associate teams with the project, and dissociate them. */
  'project_team.manage': ['FULL', 'LEAD'],
  'project.change_visibility': ['FULL'],
  'project.archive': ['FULL', 'LEAD'],
  'project.restore': ['FULL'],
} as const satisfies Readonly<Record<string, readonly ProjectAccessLevel[]>>;

/** The participants that can have tasks (RN-14). */
export const TASK_HOLDER_ROLES = [
  'LEAD',
  'CONTRIBUTOR',
] as const satisfies readonly ProjectRole[];

export type ProjectAction = keyof typeof LEVELS_BY_ACTION;
export type ProjectWriteAction = Exclude<ProjectAction, 'project.view'>;

/**
 * `'exclusive'`, to change the project, its participants or its teams.
 * `'shared'`, to write inside it while it does not change (ADR-0006).
 *
 * It repeats `LockMode` because `domain/` cannot import `common/database`.
 */
export type ProjectLockMode = 'exclusive' | 'shared';

const LOCK_MODE_BY_ACTION: Readonly<
  Record<ProjectWriteAction, ProjectLockMode>
> = {
  'comment.create': 'shared',
  'task.write': 'shared',
  'task.assign': 'shared',
  'task.delete': 'shared',
  'comment.edit_own': 'shared',
  'comment.delete_own': 'shared',
  'comment.delete_any': 'shared',
  'project.update': 'exclusive',
  'participant.manage': 'exclusive',
  'lead.manage': 'exclusive',
  'project_team.manage': 'exclusive',
  'project.change_visibility': 'exclusive',
  'project.archive': 'exclusive',
  'project.restore': 'exclusive',
};

/** How a transaction that does the action locks the project. */
export function lockModeOf(action: ProjectWriteAction): ProjectLockMode {
  return LOCK_MODE_BY_ACTION[action];
}

export const PROJECT_ACTIONS = Object.keys(
  LEVELS_BY_ACTION,
) as readonly ProjectAction[];

export interface ProjectAccessFacts {
  readonly organizationRole: OrganizationRole;
  /** `null` if the person does not participate in the project. */
  readonly projectRole: ProjectRole | null;
  /** Whether a team that is not archived gives them the reading of RN-12. */
  readonly readsThroughTeam: boolean;
  readonly visibility: ProjectVisibility;
}

/** Whether the role gives full control of every project of the organization. */
export function controlsEveryProject(role: OrganizationRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

/** The highest level of an active member, or `undefined` if they cannot see it. */
export function resolveProjectAccess({
  organizationRole,
  projectRole,
  readsThroughTeam,
  visibility,
}: ProjectAccessFacts): ProjectAccessLevel | undefined {
  if (controlsEveryProject(organizationRole)) {
    return 'FULL';
  }
  if (projectRole !== null) {
    return projectRole;
  }
  return visibility === 'PUBLIC' || readsThroughTeam ? 'READER' : undefined;
}

export function allowsProjectAction(
  access: ProjectAccessLevel,
  action: ProjectAction,
): boolean {
  const levels: readonly ProjectAccessLevel[] = LEVELS_BY_ACTION[action];
  return levels.includes(access);
}

/** An archived project is read-only: it can be seen and restored. */
export function isAllowedWhenArchived(action: ProjectAction): boolean {
  return action === 'project.view' || action === 'project.restore';
}
