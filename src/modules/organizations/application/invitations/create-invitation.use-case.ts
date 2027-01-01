import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TransactionRunner } from '../../../../common/database/index.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../../../../common/tokens/index.js';
import { ActivityService } from '../../../activity/index.js';
import { UserDirectoryService } from '../../../identity/index.js';
import type { InvitationRole } from '../../domain/invitation-role.js';
import { canManageRole } from '../../domain/manageable-roles.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { OrganizationAccessService } from '../organization-access.service.js';
import { insufficientRoleException } from '../organization.exceptions.js';
import { InvitationMailer } from './invitation-mailer.js';
import { alreadyMemberException } from './invitation.exceptions.js';
import type { PendingInvitation } from './invitations.types.js';
import { MANAGE_INVITATIONS_ROLES } from './manage-invitations.roles.js';

export interface CreateInvitationInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** Already normalized. */
  readonly email: string;
  readonly role: InvitationRole;
}

@Injectable()
export class CreateInvitationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly users: UserDirectoryService,
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
    private readonly invitationMailer: InvitationMailer,
  ) {}

  async execute(input: CreateInvitationInput): Promise<PendingInvitation> {
    const { organizationId, actorUserId, email, role } = input;
    const token = generateSecretToken();
    const invitation = await this.transactions.run(async (manager) => {
      const { role: actorRole } = await this.access.lock(
        manager,
        organizationId,
        actorUserId,
        { mode: 'exclusive', roles: MANAGE_INVITATIONS_ROLES },
      );
      if (!canManageRole(actorRole, role)) {
        throw insufficientRoleException();
      }
      if (await this.isActiveMember(manager, organizationId, email)) {
        throw alreadyMemberException();
      }
      const created = await this.invitations.insertIfNonePending(manager, {
        organizationId,
        email,
        role,
        invitedByUserId: actorUserId,
        tokenHash: hashSecretToken(token),
      });
      if (created === undefined) {
        throw new ConflictException({
          code: 'INVITATION_ALREADY_PENDING',
          message: 'There is already a pending invitation for that email',
        });
      }
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'invitation.created',
        resourceType: 'invitation',
        resourceId: created.id,
        metadata: { role },
      });
      return created;
    });
    this.invitationMailer.sendLink(invitation.email, token);
    return invitation;
  }

  private async isActiveMember(
    manager: EntityManager,
    organizationId: string,
    email: string,
  ): Promise<boolean> {
    const user = await this.users.findActiveByEmail(email, manager);
    return (
      user !== undefined &&
      (await this.memberships.findActive(manager, organizationId, user.id)) !==
        undefined
    );
  }
}
