import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { ProjectParticipantsService } from '../../../projects/index.js';
import { MAX_ASSIGNEES } from '../../domain/task-attributes.js';
import { TaskAssignmentsRepository } from '../../persistence/task-assignments.repository.js';
import { PeopleService } from '../people.service.js';
import { TaskAccessService, type LockedTask } from '../task-access.service.js';
import {
  assigneeNotEligibleException,
  tooManyAssigneesException,
} from '../task.exceptions.js';
import type { TaskAssignee, TaskIds } from '../tasks.types.js';

@Injectable()
export class AssignTaskUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: TaskAccessService,
    private readonly participants: ProjectParticipantsService,
    private readonly assignments: TaskAssignmentsRepository,
    private readonly people: PeopleService,
    private readonly activity: ActivityService,
  ) {}

  /** `userId` is who is assigned: it can be any text. */
  execute(
    ids: TaskIds,
    actorUserId: string,
    userId: string,
  ): Promise<TaskAssignee> {
    return this.transactions.run(async (manager) => {
      const locked = await this.access.lock(manager, {
        ...ids,
        userId: actorUserId,
        action: 'task.assign',
      });
      // After the locks, which keep their role and membership until the end.
      const [assigneeId] = await this.participants.findTaskHolders(
        ids.organizationId,
        locked.project.id,
        [userId],
        manager,
      );
      if (assigneeId === undefined) {
        throw assigneeNotEligibleException();
      }
      const assignedAt =
        (await this.assignments.findAssignedAt(
          manager,
          ids.organizationId,
          locked.task.id,
          assigneeId,
        )) ??
        (await this.assign(
          manager,
          ids.organizationId,
          locked,
          actorUserId,
          assigneeId,
        ));

      const person = await this.people.findOne(assigneeId, manager);
      return { ...person, assignedAt };
    });
  }

  private async assign(
    manager: EntityManager,
    organizationId: string,
    { project, task }: LockedTask,
    actorUserId: string,
    assigneeId: string,
  ): Promise<Date> {
    if (task.assigneeUserIds.length >= MAX_ASSIGNEES) {
      throw tooManyAssigneesException();
    }
    const assignedAt = await this.assignments.insert(manager, {
      organizationId,
      projectId: project.id,
      taskId: task.id,
      userId: assigneeId,
      assignedByUserId: actorUserId,
    });
    await this.activity.record(manager, {
      organizationId,
      projectId: project.id,
      actorUserId,
      action: 'task.assigned',
      resourceType: 'task',
      resourceId: task.id,
      metadata: { userId: assigneeId },
    });
    return assignedAt;
  }
}
