import type { OrganizationRole } from '../../../common/access/index.js';

/** An organization as one of its active members sees it. */
export interface MemberOrganization {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  /** The role of that member. */
  readonly role: OrganizationRole;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
}
