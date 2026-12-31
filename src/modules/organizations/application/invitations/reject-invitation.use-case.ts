import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { ReceivedInvitationService } from './received-invitation.service.js';

@Injectable()
export class RejectInvitationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly receivedInvitation: ReceivedInvitationService,
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(token: string, userId: string): Promise<void> {
    return this.transactions.run(async (manager) => {
      const {
        id: invitationId,
        organizationId,
        role,
      } = await this.receivedInvitation.lock(manager, token, userId);
      await this.invitations.reject(manager, organizationId, invitationId);
      await this.activity.record(manager, {
        organizationId,
        // Whoever rejects is not a member.
        actorUserId: null,
        action: 'invitation.rejected',
        resourceType: 'invitation',
        resourceId: invitationId,
        metadata: { role },
      });
    });
  }
}
