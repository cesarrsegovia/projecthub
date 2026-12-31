import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../../src/common/access/index.js';

export interface OrganizationRoute {
  /** Who can use it, according to docs/domain/permisos.md. */
  readonly roles: readonly OrganizationRole[];
  /** A valid one, if the route writes and needs it. */
  readonly body?: object;
}

/**
 * Every route with `:organizationId`: a new one needs its line here. It is
 * written by hand, not read from the decorators, so that a wrong one fails.
 *
 * The tests call each route as each role, with the body and with ids that do
 * not exist for the other parameters, so a `404` of its own is accepted.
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
    'POST /organizations/:organizationId/archive': { roles: ['OWNER'] },
    'POST /organizations/:organizationId/restore': { roles: ['OWNER'] },
  };

/** The only ones that write while the organization is archived. */
export const WRITES_ALLOWED_WHEN_ARCHIVED: readonly string[] = [
  'POST /organizations/:organizationId/restore',
];
