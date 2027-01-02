import { Injectable } from '@nestjs/common';
import type { OrganizationRole } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { OrganizationAccessService } from './organization-access.service.js';
import { OrganizationArchivingService } from './organization-archiving.service.js';
import type { MemberOrganization } from './organizations.types.js';

/** Also used by the route, so that both checks ask for the same. */
export const ARCHIVE_ORGANIZATION_ROLES: readonly OrganizationRole[] = [
  'OWNER',
];

@Injectable()
export class ArchiveOrganizationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly archiving: OrganizationArchivingService,
  ) {}

  execute(organizationId: string, userId: string): Promise<MemberOrganization> {
    return this.transactions.run(async (manager) => {
      const organization = await this.access.lock(
        manager,
        organizationId,
        userId,
        { mode: 'exclusive', roles: ARCHIVE_ORGANIZATION_ROLES },
      );
      const archivedAt = await this.archiving.archive(manager, {
        organizationId,
        actorUserId: userId,
      });
      return { ...organization, archivedAt };
    });
  }
}
