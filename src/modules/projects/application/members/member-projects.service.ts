import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import { ProjectMembershipsRepository } from '../../persistence/project-memberships.repository.js';

export interface RemoveFromProjectsInput {
  readonly organizationId: string;
  /** Who is removed. */
  readonly userId: string;
  readonly actorUserId: string;
  /** For the activity. */
  readonly reason: string;
}

/** For `offboarding`: what a member who leaves has in this module. */
@Injectable()
export class MemberProjectsService {
  constructor(
    private readonly memberships: ProjectMembershipsRepository,
    private readonly activity: ActivityService,
  ) {}

  /**
   * Takes the person out of every project, also the archived ones, and records
   * it in each. The caller must have locked the organization as `'exclusive'`
   * and removed their assignments. It does not run the
   * `ParticipantWithdrawalRegistry`, which would go project by project.
   */
  async removeFromAll(
    manager: EntityManager,
    { organizationId, userId, actorUserId, reason }: RemoveFromProjectsInput,
  ): Promise<void> {
    const projectIds = await this.memberships.removeAllOf(
      manager,
      organizationId,
      userId,
    );
    await this.activity.recordMany(
      manager,
      projectIds.map((projectId) => ({
        organizationId,
        projectId,
        actorUserId,
        action: 'project.member_removed',
        resourceType: 'project',
        resourceId: projectId,
        metadata: { userId, reason },
      })),
    );
  }
}
