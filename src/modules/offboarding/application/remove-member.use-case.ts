import { Injectable } from '@nestjs/common';
import type { OrganizationRole } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import {
  canManageRole,
  insufficientRoleException,
  LastOwnerService,
  OrganizationAccessService,
  OrganizationMembersService,
} from '../../organizations/index.js';
import { MemberOffboardingService } from './member-offboarding.service.js';

/** Also used by the route, so that both checks ask for the same. */
export const REMOVE_MEMBER_ROLES: readonly OrganizationRole[] = [
  'OWNER',
  'ADMIN',
];

export interface RemoveMemberInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** Who is removed. It can be any text. */
  readonly userId: string;
}

@Injectable()
export class RemoveMemberUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly members: OrganizationMembersService,
    private readonly lastOwner: LastOwnerService,
    private readonly offboarding: MemberOffboardingService,
  ) {}

  execute({
    organizationId,
    actorUserId,
    userId,
  }: RemoveMemberInput): Promise<void> {
    return this.transactions.run(async (manager) => {
      const { role: actorRole } = await this.access.lock(
        manager,
        organizationId,
        actorUserId,
        { mode: 'exclusive', roles: REMOVE_MEMBER_ROLES },
      );
      const member = await this.members.getActive(
        organizationId,
        userId,
        manager,
      );
      if (!canManageRole(actorRole, member.role)) {
        throw insufficientRoleException();
      }
      await this.lastOwner.assertIsNot(manager, organizationId, member.role);
      await this.offboarding.offboard(manager, {
        organizationId,
        userId: member.userId,
        role: member.role,
        actorUserId,
      });
    });
  }
}
