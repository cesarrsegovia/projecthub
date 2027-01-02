import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../common/access/index.js';
import { ActivityService } from '../../activity/index.js';
import { MembershipRevocationService } from '../../organizations/index.js';
import { MemberProjectsService } from '../../projects/index.js';
import { MemberAssignmentsService } from '../../tasks/index.js';
import { MemberTeamsService } from '../../teams/index.js';

const REASON = 'member_offboarded';

export interface OffboardMemberInput {
  readonly organizationId: string;
  /** Who leaves, as it is saved: an active member. */
  readonly userId: string;
  /** The one that they have in the organization. */
  readonly role: OrganizationRole;
  /** The same as `userId` if they leave on their own. */
  readonly actorUserId: string;
  /** Why they left, if it was not only to leave. For the fact about them. */
  readonly reason?: 'account_deleted';
}

/**
 * Takes a member out of an organization, with everything that depends on their
 * membership. The tasks and comments that they created stay as they are.
 */
@Injectable()
export class MemberOffboardingService {
  constructor(
    private readonly assignments: MemberAssignmentsService,
    private readonly projects: MemberProjectsService,
    private readonly teams: MemberTeamsService,
    private readonly memberships: MembershipRevocationService,
    private readonly activity: ActivityService,
  ) {}

  /**
   * It checks nothing. The caller must have locked the organization as
   * `'exclusive'` and then checked that the person is an active member who can
   * leave. Every write in an organization locks it at least as shared, so
   * nothing else has to be locked (ADR-0006).
   */
  async offboard(
    manager: EntityManager,
    { organizationId, userId, role, actorUserId, reason }: OffboardMemberInput,
  ): Promise<void> {
    const departure = { organizationId, userId, actorUserId, reason: REASON };
    // First the assignments: their foreign key needs the participation.
    await this.assignments.removeAll(manager, departure);
    await this.projects.removeFromAll(manager, departure);
    await this.teams.removeFromAll(manager, departure);
    await this.memberships.revoke(manager, {
      organizationId,
      userId,
      actorUserId,
    });
    await this.activity.record(manager, {
      organizationId,
      actorUserId,
      action: actorUserId === userId ? 'member.left' : 'member.removed',
      resourceType: 'member',
      resourceId: userId,
      metadata: reason === undefined ? { role } : { role, reason },
    });
  }
}
