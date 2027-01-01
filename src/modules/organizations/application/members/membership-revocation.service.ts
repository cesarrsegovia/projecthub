import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { INVITATION_ROLES } from '../../domain/invitation-role.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { BackedInvitationsService } from '../invitations/backed-invitations.service.js';

export interface RevokeMembershipInput {
  readonly organizationId: string;
  /** Who leaves: an active member. */
  readonly userId: string;
  readonly actorUserId: string;
}

/** For `offboarding`: what a member who leaves has in this module. */
@Injectable()
export class MembershipRevocationService {
  constructor(
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly backedInvitations: BackedInvitationsService,
  ) {}

  /**
   * Revokes the membership and the pending invitations that it backed (RN-13).
   * It checks nothing: the caller must have locked the organization as
   * `'exclusive'` and checked that the person can leave. That they left is for
   * the caller to record.
   */
  async revoke(
    manager: EntityManager,
    { organizationId, userId, actorUserId }: RevokeMembershipInput,
  ): Promise<void> {
    await this.backedInvitations.revoke(manager, {
      organizationId,
      backerUserId: userId,
      actorUserId,
      roles: INVITATION_ROLES,
      reason: 'inviter_offboarded',
    });
    await this.memberships.revoke(manager, organizationId, userId);
  }
}
