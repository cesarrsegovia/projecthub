import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../../../../common/tokens/index.js';
import { ActivityService } from '../../../activity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { InvitationMailer } from './invitation-mailer.js';
import type { PendingInvitation } from './invitations.types.js';
import {
  PendingInvitationService,
  type InvitationTarget,
} from './pending-invitation.service.js';

@Injectable()
export class ResendInvitationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly pendingInvitation: PendingInvitationService,
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
    private readonly invitationMailer: InvitationMailer,
  ) {}

  async execute(target: InvitationTarget): Promise<PendingInvitation> {
    const { organizationId, actorUserId, invitationId } = target;
    const token = generateSecretToken();
    const invitation = await this.transactions.run(async (manager) => {
      const role = await this.pendingInvitation.lock(manager, target);
      const renewed = await this.invitations.renew(
        manager,
        organizationId,
        invitationId,
        hashSecretToken(token),
        actorUserId,
      );
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'invitation.resent',
        resourceType: 'invitation',
        resourceId: invitationId,
        metadata: { role },
      });
      return renewed;
    });
    this.invitationMailer.sendLink(invitation.email, token);
    return invitation;
  }
}
