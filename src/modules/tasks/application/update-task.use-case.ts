import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { TasksRepository } from '../persistence/tasks.repository.js';
import { PeopleService } from './people.service.js';
import { TaskAccessService } from './task-access.service.js';
import type {
  EditableTask,
  TaskChanges,
  TaskDetails,
  TaskIds,
} from './tasks.types.js';

const EDITABLE_FIELDS: ReadonlyArray<keyof EditableTask> = [
  'title',
  'description',
  'status',
  'priority',
  'dueDate',
];

@Injectable()
export class UpdateTaskUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: TaskAccessService,
    private readonly tasks: TasksRepository,
    private readonly people: PeopleService,
    private readonly activity: ActivityService,
  ) {}

  execute(
    ids: TaskIds,
    userId: string,
    changes: TaskChanges,
  ): Promise<TaskDetails> {
    return this.transactions.run(async (manager) => {
      const { project, task } = await this.access.lock(manager, {
        ...ids,
        userId,
        action: 'task.write',
      });
      const changedFields = EDITABLE_FIELDS.filter(
        (field) =>
          changes[field] !== undefined && changes[field] !== task[field],
      );
      if (changedFields.length === 0) {
        return this.people.addPeopleToOne(task, manager);
      }

      const { title, description, status, priority, dueDate } = changes;
      const updated = await this.tasks.update(
        manager,
        ids.organizationId,
        task.id,
        {
          title: title ?? task.title,
          // `null` is a value: it clears the field.
          description:
            description === undefined ? task.description : description,
          status: status ?? task.status,
          priority: priority ?? task.priority,
          dueDate: dueDate === undefined ? task.dueDate : dueDate,
        },
      );

      const fact = {
        organizationId: ids.organizationId,
        projectId: project.id,
        actorUserId: userId,
        resourceType: 'task',
        resourceId: task.id,
      };
      const otherFields = changedFields.filter((field) => field !== 'status');
      if (otherFields.length > 0) {
        await this.activity.record(manager, {
          ...fact,
          action: 'task.updated',
          // Which ones, not their content.
          metadata: { fields: otherFields },
        });
      }
      if (changedFields.includes('status')) {
        await this.activity.record(manager, {
          ...fact,
          action: 'task.status_changed',
          metadata: { from: task.status, to: updated.status },
        });
      }
      return this.people.addPeopleToOne(updated, manager);
    });
  }
}
