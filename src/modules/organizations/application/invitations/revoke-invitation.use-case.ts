import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import {
  PendingInvitationService,
  type InvitationTarget,
} from './pending-invitation.service.js';

@Injectable()
export class RevokeInvitationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly pendingInvitation: PendingInvitationService,
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(target: InvitationTarget): Promise<void> {
    const { organizationId, actorUserId, invitationId } = target;
    return this.transactions.run(async (manager) => {
      const role = await this.pendingInvitation.lock(manager, target);
      await this.invitations.revoke(manager, organizationId, invitationId);
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'invitation.revoked',
        resourceType: 'invitation',
        resourceId: invitationId,
        metadata: { role },
      });
    });
  }
}
