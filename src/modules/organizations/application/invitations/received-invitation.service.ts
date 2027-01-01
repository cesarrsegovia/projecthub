import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { normalizeEmail } from '../../../../common/email/index.js';
import { hashSecretToken } from '../../../../common/tokens/index.js';
import { UserDirectoryService } from '../../../identity/index.js';
import {
  InvitationsRepository,
  type ReceivedInvitation,
} from '../../persistence/invitations.repository.js';
import { OrganizationsRepository } from '../../persistence/organizations.repository.js';
import { organizationArchivedException } from '../organization.exceptions.js';
import {
  invitationEmailMismatchException,
  invitationNotFoundException,
} from './invitation.exceptions.js';

export interface LockedInvitation extends ReceivedInvitation {
  readonly organizationId: string;
}

@Injectable()
export class ReceivedInvitationService {
  constructor(
    private readonly organizations: OrganizationsRepository,
    private readonly invitations: InvitationsRepository,
    private readonly users: UserDirectoryService,
  ) {}

  /**
   * Locks the organization and then the invitation, and checks that the user
   * can answer it. The token and the email give the access that others get
   * from their membership, so they are checked before the archived state.
   * `token` can be any text.
   */
  async lock(
    manager: EntityManager,
    token: string,
    userId: string,
  ): Promise<LockedInvitation> {
    const tokenHash = hashSecretToken(token);
    const organizationId = await this.invitations.findOrganizationId(
      manager,
      tokenHash,
    );
    if (organizationId === undefined) {
      throw invitationNotFoundException();
    }
    const organization = await this.organizations.lock(
      manager,
      organizationId,
      'exclusive',
    );
    // In another statement, which sees what was saved while waiting.
    const invitation = await this.invitations.lockReceived(
      manager,
      organizationId,
      tokenHash,
    );
    if (organization === undefined || invitation === undefined) {
      throw invitationNotFoundException();
    }
    const invited = await this.users.findActiveByEmail(
      normalizeEmail(invitation.email),
      manager,
    );
    if (invited?.id !== userId) {
      throw invitationEmailMismatchException();
    }
    if (organization.isArchived) {
      throw organizationArchivedException();
    }
    return { ...invitation, organizationId };
  }
}
