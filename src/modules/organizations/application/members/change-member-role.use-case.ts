import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../../common/access/index.js';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { INVITATION_ROLES } from '../../domain/invitation-role.js';
import { canManageRole } from '../../domain/manageable-roles.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { BackedInvitationsService } from '../invitations/backed-invitations.service.js';
import { OrganizationAccessService } from '../organization-access.service.js';
import { insufficientRoleException } from '../organization.exceptions.js';
import { MemberProfilesService } from './member-profiles.service.js';
import type { Member, Membership } from './members.types.js';

/** Also used by the route, so that both checks ask for the same. */
export const CHANGE_MEMBER_ROLE_ROLES: readonly OrganizationRole[] = [
  'OWNER',
  'ADMIN',
];

export interface ChangeMemberRoleInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** Whose role changes. It can be any text. */
  readonly userId: string;
  readonly role: OrganizationRole;
}

@Injectable()
export class ChangeMemberRoleUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly profiles: MemberProfilesService,
    private readonly backedInvitations: BackedInvitationsService,
    private readonly activity: ActivityService,
  ) {}

  execute(input: ChangeMemberRoleInput): Promise<Member> {
    const { organizationId, actorUserId, userId, role } = input;
    return this.transactions.run(async (manager) => {
      const { role: actorRole } = await this.access.lock(
        manager,
        organizationId,
        actorUserId,
        { mode: 'exclusive', roles: CHANGE_MEMBER_ROLE_ROLES },
      );
      const membership = isUUID(userId, 'loose')
        ? await this.memberships.findActive(manager, organizationId, userId)
        : undefined;
      if (membership === undefined) {
        throw new NotFoundException({
          code: 'MEMBER_NOT_FOUND',
          message: 'Member not found',
        });
      }
      if (
        !canManageRole(actorRole, membership.role) ||
        !canManageRole(actorRole, role)
      ) {
        throw insufficientRoleException();
      }
      if (membership.role !== role) {
        await this.change(manager, input, membership);
      }
      return this.profiles.addToOne({ ...membership, role }, manager);
    });
  }

  private async change(
    manager: EntityManager,
    { organizationId, actorUserId, role }: ChangeMemberRoleInput,
    { userId, role: currentRole }: Membership,
  ): Promise<void> {
    // The lock of the organization keeps the count valid until the end.
    if (
      currentRole === 'OWNER' &&
      (await this.memberships.countActiveOwners(manager, organizationId)) === 1
    ) {
      throw new ConflictException({
        code: 'LAST_OWNER',
        message: 'The organization needs at least one owner',
      });
    }
    await this.memberships.setRole(manager, organizationId, userId, role);
    await this.activity.record(manager, {
      organizationId,
      actorUserId,
      action: 'member.role_changed',
      resourceType: 'member',
      resourceId: userId,
      metadata: { from: currentRole, to: role },
    });
    await this.backedInvitations.revoke(manager, {
      organizationId,
      backerUserId: userId,
      actorUserId,
      roles: INVITATION_ROLES.filter(
        (invited) => !canManageRole(role, invited),
      ),
      reason: 'inviter_role_changed',
    });
  }
}
