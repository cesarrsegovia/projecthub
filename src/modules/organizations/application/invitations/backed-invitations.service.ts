import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import type { InvitationRole } from '../../domain/invitation-role.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';

export interface RevokeBackedInvitationsInput {
  readonly organizationId: string;
  /** Who created the invitations, or was the last one to resend them. */
  readonly backerUserId: string;
  /** Whoever made the change that causes it. */
  readonly actorUserId: string;
  /** The ones that the backer can no longer invite as. */
  readonly roles: readonly InvitationRole[];
  /** For the activity: `inviter_role_changed` or `inviter_offboarded`. */
  readonly reason: string;
}

/** RN-13: an invitation does not outlive the permission of its backer. */
@Injectable()
export class BackedInvitationsService {
  constructor(
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
  ) {}

  /** The caller must have locked the organization. */
  async revoke(
    manager: EntityManager,
    {
      organizationId,
      backerUserId,
      actorUserId,
      roles,
      reason,
    }: RevokeBackedInvitationsInput,
  ): Promise<void> {
    const revoked = await this.invitations.revokeBackedBy(
      manager,
      organizationId,
      backerUserId,
      roles,
    );
    await this.activity.recordMany(
      manager,
      revoked.map(({ id, role }) => ({
        organizationId,
        actorUserId,
        action: 'invitation.revoked',
        resourceType: 'invitation',
        resourceId: id,
        metadata: { role, reason },
      })),
    );
  }
}
