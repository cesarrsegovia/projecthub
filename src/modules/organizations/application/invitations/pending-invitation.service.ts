import { ConflictException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { InvitationRole } from '../../domain/invitation-role.js';
import { canManageRole } from '../../domain/manageable-roles.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { OrganizationAccessService } from '../organization-access.service.js';
import { insufficientRoleException } from '../organization.exceptions.js';
import { invitationNotFoundException } from './invitation.exceptions.js';
import { MANAGE_INVITATIONS_ROLES } from './manage-invitations.roles.js';

export interface InvitationTarget {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** It can be any text. */
  readonly invitationId: string;
}

@Injectable()
export class PendingInvitationService {
  constructor(
    private readonly access: OrganizationAccessService,
    private readonly invitations: InvitationsRepository,
  ) {}

  /**
   * Locks the organization and checks that the actor can resend or revoke the
   * invitation, which cannot change until the transaction ends. Returns its
   * role.
   */
  async lock(
    manager: EntityManager,
    { organizationId, actorUserId, invitationId }: InvitationTarget,
  ): Promise<InvitationRole> {
    const { role: actorRole } = await this.access.lock(
      manager,
      organizationId,
      actorUserId,
      { mode: 'exclusive', roles: MANAGE_INVITATIONS_ROLES },
    );
    const invitation = isUUID(invitationId, 'loose')
      ? await this.invitations.findRoleAndStatus(
          manager,
          organizationId,
          invitationId,
        )
      : undefined;
    if (invitation === undefined) {
      throw invitationNotFoundException();
    }
    if (!canManageRole(actorRole, invitation.role)) {
      throw insufficientRoleException();
    }
    if (invitation.status !== 'PENDING') {
      throw new ConflictException({
        code: 'INVITATION_NOT_PENDING',
        message: 'Invitation is not pending',
      });
    }
    return invitation.role;
  }
}
