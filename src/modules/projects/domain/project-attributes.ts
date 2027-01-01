export const PROJECT_ROLES = ['LEAD', 'CONTRIBUTOR', 'VIEWER'] as const;
/** The role of a participant, in `project_memberships`. */
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const PROJECT_VISIBILITIES = ['PUBLIC', 'PRIVATE'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

/** Informative: only archiving a project prevents writing in it. */
export const PROJECT_STATUSES = ['PLANNED', 'ACTIVE', 'COMPLETED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
