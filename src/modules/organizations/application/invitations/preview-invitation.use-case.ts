import { Injectable } from '@nestjs/common';
import { hashSecretToken } from '../../../../common/tokens/index.js';
import { UserDirectoryService } from '../../../identity/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import { organizationArchivedException } from '../organization.exceptions.js';
import { invitationNotFoundException } from './invitation.exceptions.js';
import type { InvitationPreview } from './invitations.types.js';

@Injectable()
export class PreviewInvitationUseCase {
  constructor(
    private readonly invitations: InvitationsRepository,
    private readonly users: UserDirectoryService,
  ) {}

  /** `token` can be any text. */
  async execute(token: string): Promise<InvitationPreview> {
    const invitation = await this.invitations.findToPreview(
      hashSecretToken(token),
    );
    if (invitation === undefined) {
      throw invitationNotFoundException();
    }
    if (invitation.isOrganizationArchived) {
      throw organizationArchivedException();
    }
    const { organizationName, role, email, expiresAt } = invitation;
    const [inviter] = await this.users.findProfiles([
      invitation.invitedByUserId,
    ]);
    // The foreign keys do not allow it.
    if (inviter === undefined) {
      throw new Error('An invitation has no inviter');
    }
    return {
      organizationName,
      inviterName: `${inviter.firstName} ${inviter.lastName}`,
      role,
      email,
      expiresAt,
    };
  }
}
