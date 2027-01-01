import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { UserDirectoryService } from '../../../identity/index.js';
import type { MemberProfile, WithProfile } from './members.types.js';

interface UserRecord {
  readonly userId: string;
}

function addProfile<T extends UserRecord>(
  record: T,
  profile: MemberProfile | undefined,
): WithProfile<T> {
  // The foreign key does not allow it.
  if (profile === undefined) {
    throw new Error('A member has no user');
  }
  const { firstName, lastName, email } = profile;
  return { ...record, firstName, lastName, email };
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
   * Adds to each record the personal data of its user, which belongs to
   * `identity`, with one query and in the same order. Inside a transaction, pass
   * its `manager`.
   */
  async addTo<T extends UserRecord>(
    records: readonly T[],
    manager?: EntityManager,
  ): Promise<Array<WithProfile<T>>> {
    const profiles = await this.findProfiles(
      records.map(({ userId }) => userId),
      manager,
    );
    const profilesById = new Map(
      profiles.map((profile) => [profile.userId, profile]),
    );
    return records.map((record) =>
      addProfile(record, profilesById.get(record.userId)),
    );
  }

  /** `addTo()` for only one. */
  async addToOne<T extends UserRecord>(
    record: T,
    manager?: EntityManager,
  ): Promise<WithProfile<T>> {
    const [profile] = await this.findProfiles([record.userId], manager);
    return addProfile(record, profile);
  }
}
