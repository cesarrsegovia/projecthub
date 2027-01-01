import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { TaskAssignmentsRepository } from '../../persistence/task-assignments.repository.js';
import { TaskAccessService } from '../task-access.service.js';
import { assignmentNotFoundException } from '../task.exceptions.js';
import type { TaskIds } from '../tasks.types.js';

@Injectable()
export class UnassignTaskUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: TaskAccessService,
    private readonly assignments: TaskAssignmentsRepository,
    private readonly activity: ActivityService,
  ) {}

  /** `userId` is who is unassigned: it can be any text. */
  execute(ids: TaskIds, actorUserId: string, userId: string): Promise<void> {
    return this.transactions.run(async (manager) => {
      const { project, task } = await this.access.lock(manager, {
        ...ids,
        userId: actorUserId,
        action: 'task.assign',
      });
      const removedUserId = isUUID(userId, 'loose')
        ? await this.assignments.remove(
            manager,
            ids.organizationId,
            task.id,
            userId,
          )
        : undefined;
      if (removedUserId === undefined) {
        throw assignmentNotFoundException();
      }
      await this.activity.record(manager, {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId,
        action: 'task.unassigned',
        resourceType: 'task',
        resourceId: task.id,
        metadata: { userId: removedUserId },
      });
    });
  }
}
