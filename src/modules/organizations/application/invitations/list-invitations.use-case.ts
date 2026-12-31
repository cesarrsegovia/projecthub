import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { InvitationsRepository } from '../../persistence/invitations.repository.js';
import type { PendingInvitation } from './invitations.types.js';

@Injectable()
export class ListInvitationsUseCase {
  constructor(private readonly invitations: InvitationsRepository) {}

  execute(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<PendingInvitation>> {
    return this.invitations.listPending(organizationId, page);
  }
}
