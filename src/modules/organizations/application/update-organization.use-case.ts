import { Injectable } from '@nestjs/common';
import type { OrganizationRole } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';
import { OrganizationAccessService } from './organization-access.service.js';
import type { MemberOrganization } from './organizations.types.js';

/** Also used by the route, so that both checks ask for the same. */
export const UPDATE_ORGANIZATION_ROLES: readonly OrganizationRole[] = [
  'OWNER',
  'ADMIN',
];

@Injectable()
export class UpdateOrganizationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly organizations: OrganizationsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(
    organizationId: string,
    userId: string,
    name: string,
  ): Promise<MemberOrganization> {
    return this.transactions.run(async (manager) => {
      const organization = await this.access.lock(
        manager,
        organizationId,
        userId,
        { mode: 'exclusive', roles: UPDATE_ORGANIZATION_ROLES },
      );
      if (organization.name === name) {
        return organization;
      }
      await this.organizations.setName(manager, organizationId, name);
      await this.activity.record(manager, {
        organizationId,
        actorUserId: userId,
        action: 'organization.updated',
        resourceType: 'organization',
        resourceId: organizationId,
      });
      return { ...organization, name };
    });
  }
}
