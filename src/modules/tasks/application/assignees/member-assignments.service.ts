import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import { TaskAssignmentsRepository } from '../../persistence/task-assignments.repository.js';

export interface UnassignMemberInput {
  readonly organizationId: string;
  /** Who is unassigned. */
  readonly userId: string;
  readonly actorUserId: string;
  /** For the activity. */
  readonly reason: string;
}

/** For `offboarding`: what a member who leaves has in this module. */
@Injectable()
export class MemberAssignmentsService {
  constructor(
    private readonly assignments: TaskAssignmentsRepository,
    private readonly activity: ActivityService,
  ) {}

  /**
   * Unassigns the person from every task of the organization, also the deleted
   * ones and those of archived projects, and records it once in each project.
   * The caller must have locked the organization as `'exclusive'`.
   */
  async removeAll(
    manager: EntityManager,
    { organizationId, userId, actorUserId, reason }: UnassignMemberInput,
  ): Promise<void> {
    const removed = await this.assignments.removeAllInOrganization(
      manager,
      organizationId,
      userId,
    );
    await this.activity.recordMany(
      manager,
      removed.map(({ projectId, count }) => ({
        organizationId,
        projectId,
        actorUserId,
        action: 'project.member_tasks_unassigned',
        resourceType: 'project',
        resourceId: projectId,
        metadata: { userId, count, reason },
      })),
    );
  }
}
