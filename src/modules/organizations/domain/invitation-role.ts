import type { OrganizationRole } from '../../../common/access/index.js';

/** Nobody is invited as an owner: a member is promoted instead. */
export const INVITATION_ROLES = [
  'ADMIN',
  'PROJECT_MANAGER',
  'MEMBER',
] as const satisfies readonly OrganizationRole[];

export type InvitationRole = (typeof INVITATION_ROLES)[number];
