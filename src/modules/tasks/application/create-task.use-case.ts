import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { ProjectAccessService } from '../../projects/index.js';
import { TasksRepository } from '../persistence/tasks.repository.js';
import { PeopleService } from './people.service.js';
import type { NewTask, TaskDetails } from './tasks.types.js';

@Injectable()
export class CreateTaskUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly projects: ProjectAccessService,
    private readonly tasks: TasksRepository,
    private readonly people: PeopleService,
    private readonly activity: ActivityService,
  ) {}

  execute(
    organizationId: string,
    projectId: string,
    userId: string,
    {
      title,
      description = null,
      status = 'TODO',
      priority = 'MEDIUM',
      dueDate = null,
    }: NewTask,
  ): Promise<TaskDetails> {
    return this.transactions.run(async (manager) => {
      const project = await this.projects.lock(manager, {
        organizationId,
        projectId,
        userId,
        action: 'task.write',
      });
      const task = await this.tasks.insert(
        manager,
        organizationId,
        project.id,
        userId,
        { title, description, status, priority, dueDate },
      );
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId: userId,
        action: 'task.created',
        resourceType: 'task',
        resourceId: task.id,
      });
      return this.people.addPeopleToOne(task, manager);
    });
  }
}
