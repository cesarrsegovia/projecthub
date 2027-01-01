import type { ProjectAccessLevel } from '../../src/modules/projects/index.js';

export interface ProjectRoute {
  /** Who can use it, according to docs/domain/permisos.md. */
  readonly levels: readonly ProjectAccessLevel[];
  /** A valid one, if the route writes and needs it. */
  readonly body?: object;
}

const EVERYONE = ['FULL', 'LEAD', 'CONTRIBUTOR', 'VIEWER', 'READER'] as const;

/**
 * Every route with `:projectId`: a new one needs its line here. It is written
 * by hand, not read from the decorators, so that a wrong one fails.
 *
 * The tests call each route as each level, with the body, on a project that
 * exists and with ids that do not exist for the parameters after it, so a `404`
 * of its own is accepted.
 */
export const PROJECT_ROUTES: Readonly<Record<string, ProjectRoute>> = {
  'GET /organizations/:organizationId/projects/:projectId': {
    levels: EVERYONE,
  },
  'PATCH /organizations/:organizationId/projects/:projectId': {
    levels: ['FULL', 'LEAD'],
    body: { name: 'Artemis' },
  },
  'POST /organizations/:organizationId/projects/:projectId/archive': {
    levels: ['FULL', 'LEAD'],
  },
  'POST /organizations/:organizationId/projects/:projectId/restore': {
    levels: ['FULL'],
  },
};

/** The only ones that write while the project is archived. */
export const WRITES_ALLOWED_WHEN_PROJECT_ARCHIVED: readonly string[] = [
  'POST /organizations/:organizationId/projects/:projectId/restore',
];
