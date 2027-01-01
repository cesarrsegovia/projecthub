import type { OrganizationRole } from '../../../../common/access/index.js';

/** An active membership of an organization. */
export interface Membership {
  readonly userId: string;
  readonly role: OrganizationRole;
  readonly joinedAt: Date;
}

export interface MemberProfile {
  readonly userId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
}

/** Something saved about a user, with their personal data. */
export type WithProfile<T extends { readonly userId: string }> = T &
  MemberProfile;

export type Member = WithProfile<Membership>;
