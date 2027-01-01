import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { UserDirectoryService } from '../../../identity/index.js';
import type { Member, MemberProfile, Membership } from './members.types.js';

function toMember(
  membership: Membership,
  profile: MemberProfile | undefined,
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
   * Personal data of `userIds`, with one query, in no particular order and also
   * for users who are no longer members. Inside a transaction, pass its
   * `manager`.
   */
  async findProfiles(
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<MemberProfile[]> {
    const validIds = userIds.filter((id) => isUUID(id, 'loose'));
    if (validIds.length === 0) {
      return [];
    }
    const profiles = await this.users.findProfiles(validIds, manager);
    return profiles.map(({ id, firstName, lastName, email }) => ({
      userId: id,
      firstName,
      lastName,
      email,
    }));
  }

  /**
   * Adds the personal data, which belongs to `identity`, with one query and in
   * the same order. Inside a transaction, pass its `manager`.
   */
  async addTo(
    memberships: readonly Membership[],
    manager?: EntityManager,
  ): Promise<Member[]> {
    const profiles = await this.findProfiles(
      memberships.map(({ userId }) => userId),
      manager,
    );
    const profilesById = new Map(
      profiles.map((profile) => [profile.userId, profile]),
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
    const [profile] = await this.findProfiles([membership.userId], manager);
    return toMember(membership, profile);
  }
}
