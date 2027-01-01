import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import {
  LastOwnerService,
  OrganizationAccessService,
} from '../../organizations/index.js';
import { MemberOffboardingService } from './member-offboarding.service.js';

@Injectable()
export class LeaveOrganizationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly lastOwner: LastOwnerService,
    private readonly offboarding: MemberOffboardingService,
  ) {}

  /** Also from an archived organization, but never its last owner. */
  execute(organizationId: string, userId: string): Promise<void> {
    return this.transactions.run(async (manager) => {
      const { role } = await this.access.lock(manager, organizationId, userId, {
        mode: 'exclusive',
        allowArchived: true,
      });
      await this.lastOwner.assertIsNot(manager, organizationId, role);
      await this.offboarding.offboard(manager, {
        organizationId,
        userId,
        role,
        actorUserId: userId,
      });
    });
  }
}
