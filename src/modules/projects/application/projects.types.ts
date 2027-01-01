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
