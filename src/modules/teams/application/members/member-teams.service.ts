import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import { TeamMembershipsRepository } from '../../persistence/team-memberships.repository.js';

export interface RemoveFromTeamsInput {
  readonly organizationId: string;
  /** Who is removed. */
  readonly userId: string;
  readonly actorUserId: string;
  /** For the activity. */
  readonly reason: string;
}

/** For `offboarding`: what a member who leaves has in this module. */
@Injectable()
export class MemberTeamsService {
  constructor(
    private readonly memberships: TeamMembershipsRepository,
    private readonly activity: ActivityService,
  ) {}

  /**
   * Takes the person out of every team, also the archived ones, and records it
   * in each. The caller must have locked the organization as `'exclusive'`.
   */
  async removeFromAll(
    manager: EntityManager,
    { organizationId, userId, actorUserId, reason }: RemoveFromTeamsInput,
  ): Promise<void> {
    const teamIds = await this.memberships.removeAllOf(
      manager,
      organizationId,
      userId,
    );
    await this.activity.recordMany(
      manager,
      teamIds.map((teamId) => ({
        organizationId,
        actorUserId,
        action: 'team.member_removed',
        resourceType: 'team',
        resourceId: teamId,
        metadata: { userId, reason },
      })),
    );
  }
}
