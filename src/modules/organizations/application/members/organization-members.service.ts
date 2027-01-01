import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { MemberProfilesService } from './member-profiles.service.js';
import type { MemberProfile, Membership } from './members.types.js';

/** Read-only view of organization members and user authors for other modules. */
@Injectable()
export class OrganizationMembersService {
  constructor(
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly profiles: MemberProfilesService,
  ) {}

  /**
   * Users from `userIds` who have an `ACTIVE` membership in `organizationId`,
   * with their role, in one query and no particular order. Inside a
   * transaction, pass its `manager`.
   */
  async findActive(
    organizationId: string,
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<Membership[]> {
    if (!isUUID(organizationId, 'loose')) {
      return [];
    }
    const validIds = userIds.filter((id) => isUUID(id, 'loose'));
    if (validIds.length === 0) {
      return [];
    }
    return this.memberships.findActiveByUsers(
      organizationId,
      validIds,
      manager,
    );
  }

  /**
   * `userId`, `firstName`, `lastName` and `email` for `userIds` in one query,
   * also for users who are no longer members, to display authors. Inside a
   * transaction, pass its `manager`.
   */
  findProfiles(
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<MemberProfile[]> {
    return this.profiles.findProfiles(userIds, manager);
  }
}
