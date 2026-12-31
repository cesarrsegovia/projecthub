import type { OrganizationRole } from '../../../../common/access/index.js';

/** An active membership of an organization. */
export interface Membership {
  readonly userId: string;
  readonly role: OrganizationRole;
  readonly joinedAt: Date;
}

export interface Member extends Membership {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
}
