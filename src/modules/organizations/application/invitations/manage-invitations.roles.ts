import type { OrganizationRole } from '../../../../common/access/index.js';

/** Also used by the routes, so that both checks ask for the same. */
export const MANAGE_INVITATIONS_ROLES: readonly OrganizationRole[] = [
  'OWNER',
  'ADMIN',
];
