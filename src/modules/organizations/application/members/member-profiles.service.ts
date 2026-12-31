import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { UserDirectoryService } from '../../../identity/index.js';
import type { Member, Membership } from './members.types.js';

type PersonalData = Pick<Member, 'firstName' | 'lastName' | 'email'>;

function toMember(
  membership: Membership,
  profile: PersonalData | undefined,
): Member {
  // The foreign key does not allow it.
  if (profile === undefined) {
    throw new Error('A member has no user');
  }
  const { firstName, lastName, email } = profile;
  return { ...membership, firstName, lastName, email };
}

@Injectable()
export class MemberProfilesService {
  constructor(private readonly users: UserDirectoryService) {}

  /**
   * Adds the personal data, which belongs to `identity`, with one query and in
   * the same order. Inside a transaction, pass its `manager`.
   */
  async addTo(
    memberships: readonly Membership[],
    manager?: EntityManager,
  ): Promise<Member[]> {
    const profiles = await this.users.findProfiles(
      memberships.map(({ userId }) => userId),
      manager,
    );
    const profilesById = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    return memberships.map((membership) =>
      toMember(membership, profilesById.get(membership.userId)),
    );
  }

  /** `addTo()` for only one. */
  async addToOne(
    membership: Membership,
    manager?: EntityManager,
  ): Promise<Member> {
    const [profile] = await this.users.findProfiles(
      [membership.userId],
      manager,
    );
    return toMember(membership, profile);
  }
}
