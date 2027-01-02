import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';

export interface AnonymizeInviteeInput {
  /** Only the invitations of these ones change. */
  readonly organizationIds: readonly string[];
  /** Of the account that is being deleted, normalized. */
  readonly email: string;
  /** The same one that replaces it in the account. */
  readonly anonymousEmail: string;
}

/** For `offboarding`: the invitations that a deleted account had received. */
@Injectable()
export class InviteeAnonymizationService {
  constructor(
    private readonly invitations: InvitationsRepository,
    private readonly activity: ActivityService,
  ) {}

  /**
   * Revokes the pending ones, and replaces the email in all of them. The caller
   * must have locked the organizations as `'exclusive'`.
   */
  async anonymize(
    manager: EntityManager,
    { organizationIds, email, anonymousEmail }: AnonymizeInviteeInput,
  ): Promise<void> {
    const revoked = await this.invitations.revokeSentTo(
      manager,
      organizationIds,
      email,
    );
    await this.activity.recordMany(
      manager,
      revoked.map(({ id, organizationId, role }) => ({
        organizationId,
        // Whoever was invited may not be a member.
        actorUserId: null,
        action: 'invitation.revoked',
        resourceType: 'invitation',
        resourceId: id,
        metadata: { role, reason: 'invitee_account_deleted' },
      })),
    );
    await this.invitations.replaceEmail(
      manager,
      organizationIds,
      email,
      anonymousEmail,
    );
  }
}
