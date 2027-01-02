import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { OrganizationsRepository } from '../../persistence/organizations.repository.js';
import type { MemberOrganization } from '../organizations.types.js';
import { LastOwnerService, type OwnerStanding } from './last-owner.service.js';

/** One of the organizations of a user, and what they mean to it. */
export type UserOrganization = MemberOrganization & OwnerStanding;

/** For `offboarding`: every organization of a user at once. */
@Injectable()
export class UserOrganizationsService {
  constructor(
    private readonly organizations: OrganizationsRepository,
    private readonly invitations: InvitationsRepository,
    private readonly lastOwner: LastOwnerService,
  ) {}

  /**
   * The ones where they are an active member, also the archived ones, from the
   * oldest to the newest. With two queries. Inside a transaction, pass its
   * `manager`: what it answers only lasts if they are locked.
   */
  async listActive(
    userId: string,
    manager?: EntityManager,
  ): Promise<UserOrganization[]> {
    const organizations = await this.organizations.findAllForMember(
      userId,
      manager,
    );
    return this.lastOwner.addStanding(organizations, manager);
  }

  /**
   * The ones that have data of the user: where they are an active member, and
   * where there is an invitation to their email, whatever its status. Without
   * repeating, and in no particular order.
   */
  async findIdsWithData(
    manager: EntityManager,
    userId: string,
    normalizedEmail: string,
  ): Promise<string[]> {
    const organizations = await this.organizations.findAllForMember(
      userId,
      manager,
    );
    const invitedBy = await this.invitations.findOrganizationIdsByEmail(
      manager,
      normalizedEmail,
    );
    return [...new Set([...organizations.map(({ id }) => id), ...invitedBy])];
  }

  /**
   * As `'exclusive'` and always in the same order, so that two transactions
   * that lock several do not block each other. To call only once in each
   * transaction, and before locking any user (ADR-0006).
   */
  lockAll(
    manager: EntityManager,
    organizationIds: readonly string[],
  ): Promise<void> {
    return this.organizations.lockAll(manager, organizationIds);
  }
}
