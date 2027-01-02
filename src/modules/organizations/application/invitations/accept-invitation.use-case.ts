import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { ActiveUserLockService } from '../../../identity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { OrganizationsRepository } from '../../persistence/organizations.repository.js';
import type { MemberOrganization } from '../organizations.types.js';
import { alreadyMemberException } from './invitation.exceptions.js';
import { ReceivedInvitationService } from './received-invitation.service.js';

@Injectable()
export class AcceptInvitationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly receivedInvitation: ReceivedInvitationService,
    private readonly activeUser: ActiveUserLockService,
    private readonly invitations: InvitationsRepository,
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly organizations: OrganizationsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(token: string, userId: string): Promise<MemberOrganization> {
    return this.transactions.run(async (manager) => {
      const {
        id: invitationId,
        organizationId,
        role,
      } = await this.receivedInvitation.lock(manager, token, userId);
      await this.activeUser.lock(manager, userId);
      if (
        !(await this.memberships.activate(
          manager,
          organizationId,
          userId,
          role,
        ))
      ) {
        throw alreadyMemberException();
      }
      await this.invitations.accept(manager, organizationId, invitationId);
      await this.activity.record(manager, {
        organizationId,
        actorUserId: userId,
        action: 'member.joined',
        resourceType: 'member',
        resourceId: userId,
        metadata: { role, invitationId },
      });
      const organization = await this.organizations.findForMember(
        organizationId,
        userId,
        manager,
      );
      // Its membership has just been saved.
      if (organization === undefined) {
        throw new Error('A new member has no organization');
      }
      return organization;
    });
  }
}
