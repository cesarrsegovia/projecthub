import { ConflictException, Injectable } from '@nestjs/common';
import type { OrganizationRole } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';
import { OrganizationAccessService } from './organization-access.service.js';
import type { MemberOrganization } from './organizations.types.js';

/** Also used by the route, so that both checks ask for the same. */
export const RESTORE_ORGANIZATION_ROLES: readonly OrganizationRole[] = [
  'OWNER',
];

@Injectable()
export class RestoreOrganizationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly organizations: OrganizationsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(organizationId: string, userId: string): Promise<MemberOrganization> {
    return this.transactions.run(async (manager) => {
      const organization = await this.access.lock(
        manager,
        organizationId,
        userId,
        {
          mode: 'exclusive',
          roles: RESTORE_ORGANIZATION_ROLES,
          allowArchived: true,
        },
      );
      if (organization.archivedAt === null) {
        throw new ConflictException({
          code: 'ORGANIZATION_NOT_ARCHIVED',
          message: 'Organization is not archived',
        });
      }
      await this.organizations.restore(manager, organizationId);
      await this.activity.record(manager, {
        organizationId,
        actorUserId: userId,
        action: 'organization.restored',
        resourceType: 'organization',
        resourceId: organizationId,
      });
      return { ...organization, archivedAt: null };
    });
  }
}
