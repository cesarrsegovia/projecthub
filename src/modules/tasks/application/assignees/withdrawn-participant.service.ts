import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../../activity/index.js';
import {
  ParticipantWithdrawalRegistry,
  type ParticipantWithdrawal,
} from '../../../projects/index.js';
import { TaskAssignmentsRepository } from '../../persistence/task-assignments.repository.js';

/**
 * Who leaves a project or becomes a viewer loses their assignments in it
 * (RN-14), in the transaction of `projects` that makes the change.
 */
@Injectable()
export class WithdrawnParticipantService implements OnModuleInit {
  constructor(
    private readonly withdrawals: ParticipantWithdrawalRegistry,
    private readonly assignments: TaskAssignmentsRepository,
    private readonly activity: ActivityService,
  ) {}

  onModuleInit(): void {
    this.withdrawals.register((manager, withdrawal) =>
      this.unassignAll(manager, withdrawal),
    );
  }

  /** It locks nothing: the caller already has the project as exclusive. */
  private async unassignAll(
    manager: EntityManager,
    { organizationId, projectId, userId, actorUserId }: ParticipantWithdrawal,
  ): Promise<void> {
    const count = await this.assignments.removeAllOf(
      manager,
      organizationId,
      projectId,
      userId,
    );
    if (count === 0) {
      return;
    }
    await this.activity.record(manager, {
      organizationId,
      projectId,
      actorUserId,
      action: 'project.member_tasks_unassigned',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { userId, count },
    });
  }
}
