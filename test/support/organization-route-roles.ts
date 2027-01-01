import type { INestApplication } from '@nestjs/common';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../../src/common/access/index.js';
import { insertProject } from './projects.js';

/** By the name of their parameter: `{ projectId: '...' }`. */
export type RouteIds = Readonly<Record<string, string>>;

export interface OrganizationRoute {
  /** Who can use it, according to docs/domain/permisos.md. */
  readonly roles: readonly OrganizationRole[];
  /** A valid one, if the route writes and needs it. */
  readonly body?: object;
  /**
   * Creates what a route that writes needs to reach the lock of the
   * organization, and returns its ids. Only for what is looked for before the
   * lock, as the project guard does. `userId` is a member of the organization.
   */
  readonly insertIds?: (
    app: INestApplication,
    organizationId: string,
    userId: string,
  ) => Promise<RouteIds>;
}

/** For every route with `:projectId` that writes. */
async function insertProjectId(
  app: INestApplication,
  organizationId: string,
  userId: string,
): Promise<RouteIds> {
  return { projectId: await insertProject(app, organizationId, userId) };
}

/**
 * Every route with `:organizationId`: a new one needs its line here. It is
 * written by hand, not read from the decorators, so that a wrong one fails.
 *
 * The tests call each route as each role, with the body and with ids that do
 * not exist for the other parameters, so a `404` of its own is accepted. Only
 * the test of the lock uses the ids of `insertIds`.
 */
export const ORGANIZATION_ROUTES: Readonly<Record<string, OrganizationRoute>> =
  {
    'GET /organizations/:organizationId': { roles: ORGANIZATION_ROLES },
    'GET /organizations/:organizationId/activity': {
      roles: ['OWNER', 'ADMIN'],
    },
    'PATCH /organizations/:organizationId': {
      roles: ['OWNER', 'ADMIN'],
      body: { name: 'Globex' },
    },
    'GET /organizations/:organizationId/members': { roles: ORGANIZATION_ROLES },
    'PATCH /organizations/:organizationId/members/:userId': {
      roles: ['OWNER', 'ADMIN'],
      body: { role: 'MEMBER' },
    },
    'DELETE /organizations/:organizationId/members/:userId': {
      roles: ['OWNER', 'ADMIN'],
    },
    'POST /organizations/:organizationId/leave': { roles: ORGANIZATION_ROLES },
    'GET /organizations/:organizationId/invitations': {
      roles: ['OWNER', 'ADMIN'],
    },
    'POST /organizations/:organizationId/invitations': {
      roles: ['OWNER', 'ADMIN'],
      body: { email: 'invited@example.com', role: 'MEMBER' },
    },
    'POST /organizations/:organizationId/invitations/:invitationId/resend': {
      roles: ['OWNER', 'ADMIN'],
    },
    'DELETE /organizations/:organizationId/invitations/:invitationId': {
      roles: ['OWNER', 'ADMIN'],
    },
    'POST /organizations/:organizationId/projects': {
      roles: ['OWNER', 'ADMIN', 'PROJECT_MANAGER'],
      body: { name: 'Apollo' },
    },
    'GET /organizations/:organizationId/projects': {
      roles: ORGANIZATION_ROLES,
    },
    // The role in the project decides: see `PROJECT_ROUTES`.
    'GET /organizations/:organizationId/projects/:projectId': {
      roles: ORGANIZATION_ROLES,
    },
    'PATCH /organizations/:organizationId/projects/:projectId': {
      roles: ORGANIZATION_ROLES,
      body: { name: 'Artemis' },
      insertIds: insertProjectId,
    },
    'POST /organizations/:organizationId/projects/:projectId/archive': {
      roles: ORGANIZATION_ROLES,
      insertIds: insertProjectId,
    },
    'POST /organizations/:organizationId/projects/:projectId/restore': {
      roles: ORGANIZATION_ROLES,
      insertIds: insertProjectId,
    },
    'GET /organizations/:organizationId/projects/:projectId/members': {
      roles: ORGANIZATION_ROLES,
    },
    'PUT /organizations/:organizationId/projects/:projectId/members/:userId': {
      roles: ORGANIZATION_ROLES,
      body: { role: 'VIEWER' },
      insertIds: insertProjectId,
    },
    'DELETE /organizations/:organizationId/projects/:projectId/members/:userId':
      {
        roles: ORGANIZATION_ROLES,
        insertIds: insertProjectId,
      },
    'GET /organizations/:organizationId/projects/:projectId/teams': {
      roles: ORGANIZATION_ROLES,
    },
    'PUT /organizations/:organizationId/projects/:projectId/teams/:teamId': {
      roles: ORGANIZATION_ROLES,
      insertIds: insertProjectId,
    },
    'DELETE /organizations/:organizationId/projects/:projectId/teams/:teamId': {
      roles: ORGANIZATION_ROLES,
      insertIds: insertProjectId,
    },
    'GET /organizations/:organizationId/projects/:projectId/activity': {
      roles: ORGANIZATION_ROLES,
    },
    'POST /organizations/:organizationId/projects/:projectId/tasks': {
      roles: ORGANIZATION_ROLES,
      body: { title: 'Launch' },
      insertIds: insertProjectId,
    },
    'GET /organizations/:organizationId/projects/:projectId/tasks': {
      roles: ORGANIZATION_ROLES,
    },
    'GET /organizations/:organizationId/projects/:projectId/tasks/board': {
      roles: ORGANIZATION_ROLES,
    },
    'GET /organizations/:organizationId/projects/:projectId/tasks/:taskId': {
      roles: ORGANIZATION_ROLES,
    },
    'PATCH /organizations/:organizationId/projects/:projectId/tasks/:taskId': {
      roles: ORGANIZATION_ROLES,
      body: { title: 'Landing' },
      insertIds: insertProjectId,
    },
    'DELETE /organizations/:organizationId/projects/:projectId/tasks/:taskId': {
      roles: ORGANIZATION_ROLES,
      insertIds: insertProjectId,
    },
    'PUT /organizations/:organizationId/projects/:projectId/tasks/:taskId/assignees/:userId':
      {
        roles: ORGANIZATION_ROLES,
        insertIds: insertProjectId,
      },
    'DELETE /organizations/:organizationId/projects/:projectId/tasks/:taskId/assignees/:userId':
      {
        roles: ORGANIZATION_ROLES,
        insertIds: insertProjectId,
      },
    'GET /organizations/:organizationId/projects/:projectId/tasks/:taskId/comments':
      {
        roles: ORGANIZATION_ROLES,
      },
    'POST /organizations/:organizationId/projects/:projectId/tasks/:taskId/comments':
      {
        roles: ORGANIZATION_ROLES,
        body: { content: 'Looks good' },
        insertIds: insertProjectId,
      },
    'PATCH /organizations/:organizationId/projects/:projectId/tasks/:taskId/comments/:commentId':
      {
        roles: ORGANIZATION_ROLES,
        body: { content: 'Looks great' },
        insertIds: insertProjectId,
      },
    'DELETE /organizations/:organizationId/projects/:projectId/tasks/:taskId/comments/:commentId':
      {
        roles: ORGANIZATION_ROLES,
        insertIds: insertProjectId,
      },
    'GET /organizations/:organizationId/dashboard': {
      roles: ORGANIZATION_ROLES,
    },
    'GET /organizations/:organizationId/dashboard/projects': {
      roles: ORGANIZATION_ROLES,
    },
    'GET /organizations/:organizationId/my-tasks': {
      roles: ORGANIZATION_ROLES,
    },
    'POST /organizations/:organizationId/archive': { roles: ['OWNER'] },
    'POST /organizations/:organizationId/restore': { roles: ['OWNER'] },
    'POST /organizations/:organizationId/teams': {
      roles: ['OWNER', 'ADMIN'],
      body: { name: 'Backend' },
    },
    'GET /organizations/:organizationId/teams': { roles: ORGANIZATION_ROLES },
    'GET /organizations/:organizationId/teams/:teamId': {
      roles: ORGANIZATION_ROLES,
    },
    'PATCH /organizations/:organizationId/teams/:teamId': {
      roles: ['OWNER', 'ADMIN'],
      body: { name: 'Frontend' },
    },
    'POST /organizations/:organizationId/teams/:teamId/archive': {
      roles: ['OWNER', 'ADMIN'],
    },
    'POST /organizations/:organizationId/teams/:teamId/restore': {
      roles: ['OWNER', 'ADMIN'],
    },
    'GET /organizations/:organizationId/teams/:teamId/members': {
      roles: ORGANIZATION_ROLES,
    },
    'PUT /organizations/:organizationId/teams/:teamId/members/:userId': {
      roles: ['OWNER', 'ADMIN'],
      body: { isLead: true },
    },
    'DELETE /organizations/:organizationId/teams/:teamId/members/:userId': {
      roles: ['OWNER', 'ADMIN'],
    },
  };

/** The only ones that write while the organization is archived. */
export const WRITES_ALLOWED_WHEN_ARCHIVED: readonly string[] = [
  'POST /organizations/:organizationId/restore',
  'POST /organizations/:organizationId/leave',
];
