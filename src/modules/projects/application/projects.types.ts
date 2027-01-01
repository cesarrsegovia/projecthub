import type { WithProfile } from '../../organizations/index.js';
import type { ProjectAccessLevel } from '../domain/project-access.js';
import type {
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
} from '../domain/project-attributes.js';

/** What `PATCH` can change. */
export interface EditableProject {
  readonly name: string;
  readonly description: string | null;
  readonly visibility: ProjectVisibility;
  readonly status: ProjectStatus;
  /** A day without time: `YYYY-MM-DD`. */
  readonly startDate: string | null;
  readonly dueDate: string | null;
}

export interface ProjectRecord extends EditableProject {
  readonly id: string;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** `null` if the person does not participate in it. */
export interface ProjectWithRole extends ProjectRecord {
  readonly projectRole: ProjectRole | null;
}

/** In a listing, which also knows what the teams of the person give. */
export interface ListedProject extends ProjectWithRole {
  /** Whether one of their teams that is not archived is associated (RN-12). */
  readonly readsThroughTeam: boolean;
}

/** What the totals need of each project that the person can see. */
export type VisibleProject = Pick<ProjectRecord, 'id' | 'status'>;

/** A project as someone who can see it does. */
export interface AccessibleProject extends ProjectRecord {
  /** The level of that person. */
  readonly access: ProjectAccessLevel;
}

/** The fields that are `undefined` were not sent. */
export type ProjectChanges = {
  readonly [Field in keyof EditableProject]?:
    EditableProject[Field] | undefined;
};

export interface NewProject extends ProjectChanges {
  readonly name: string;
}

export interface ProjectMembershipRecord {
  readonly userId: string;
  readonly role: ProjectRole;
  readonly joinedAt: Date;
}

/** A participant. */
export type ProjectMember = WithProfile<ProjectMembershipRecord>;

export interface ProjectTeamRecord {
  readonly teamId: string;
  readonly assignedAt: Date;
}

/** A team associated with a project. */
export interface ProjectTeam {
  readonly id: string;
  readonly name: string;
  readonly archivedAt: Date | null;
  readonly assignedAt: Date;
}
