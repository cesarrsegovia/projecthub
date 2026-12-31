import type { OrganizationRole } from '../../../common/access/index.js';

/**
 * Whether someone with `actorRole` can give `role` to others, or take it away.
 * A change of role needs both the current one and the new one.
 */
export function canManageRole(
  actorRole: OrganizationRole,
  role: OrganizationRole,
): boolean {
  switch (actorRole) {
    case 'OWNER':
      return true;
    case 'ADMIN':
      return role === 'PROJECT_MANAGER' || role === 'MEMBER';
    case 'PROJECT_MANAGER':
    case 'MEMBER':
      return false;
  }
}
