import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { TasksRepository } from '../persistence/tasks.repository.js';
import { TaskAccessService } from './task-access.service.js';
import type { TaskIds } from './tasks.types.js';

@Injectable()
export class DeleteTaskUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: TaskAccessService,
    private readonly tasks: TasksRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(ids: TaskIds, userId: string): Promise<void> {
    return this.transactions.run(async (manager) => {
      const { project, task } = await this.access.lock(manager, {
        ...ids,
        userId,
        action: 'task.delete',
      });
      await this.tasks.markDeleted(manager, ids.organizationId, task.id);
      await this.activity.record(manager, {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'task.deleted',
        resourceType: 'task',
        resourceId: task.id,
      });
    });
  }
}
