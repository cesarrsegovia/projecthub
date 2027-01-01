import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { LockMode } from '../../../common/database/index.js';
import {
  ProjectAccessService,
  type AccessibleProject,
  type ProjectWriteAction,
} from '../../projects/index.js';
import { TasksRepository } from '../persistence/tasks.repository.js';
import { taskNotFoundException } from './task.exceptions.js';
import type { TaskIds, TaskRecord } from './tasks.types.js';

/** What is done to a task that exists, or to its assignments or comments. */
export type TaskAction = Extract<
  ProjectWriteAction,
  `task.${string}` | `comment.${string}`
>;

/** Exclusive to change the task or its assignments (ADR-0006). */
const LOCK_MODE_BY_ACTION: Readonly<Record<TaskAction, LockMode>> = {
  'task.write': 'exclusive',
  'task.assign': 'exclusive',
  'task.delete': 'exclusive',
  'comment.create': 'shared',
  'comment.edit_own': 'shared',
  'comment.delete_own': 'shared',
  'comment.delete_any': 'shared',
};

export interface TaskLockRequest extends TaskIds {
  readonly userId: string;
  /** It also decides how the task is locked. */
  readonly action: TaskAction;
}

export interface LockedTask {
  readonly project: AccessibleProject;
  readonly task: TaskRecord;
}

/**
 * Finds the task of a route. `404 TASK_NOT_FOUND` if it does not exist, was
 * deleted or is in another project.
 */
@Injectable()
export class TaskAccessService {
  constructor(
    private readonly projects: ProjectAccessService,
    private readonly tasks: TasksRepository,
  ) {}

  /** To read. The project guard must have let the request in. */
  async find({
    organizationId,
    projectId,
    taskId,
  }: TaskIds): Promise<TaskRecord> {
    const task = isUUID(taskId, 'loose')
      ? await this.tasks.find(organizationId, projectId, taskId)
      : undefined;
    if (task === undefined) {
      throw taskNotFoundException();
    }
    return task;
  }

  /**
   * The first thing that a transaction does to write in a task that exists, and
   * only once. It locks the organization, the project and then the task, and
   * answers the errors of each one in that order. What it returns cannot change
   * until the transaction ends. It replaces `ProjectAccessService.lock()`,
   * which is only for creating tasks: do not call both.
   */
  async lock(
    manager: EntityManager,
    { organizationId, projectId, taskId, userId, action }: TaskLockRequest,
  ): Promise<LockedTask> {
    const project = await this.projects.lock(manager, {
      organizationId,
      projectId,
      userId,
      action,
    });
    if (!isUUID(taskId, 'loose')) {
      throw taskNotFoundException();
    }
    await this.tasks.lock(
      manager,
      organizationId,
      project.id,
      taskId,
      LOCK_MODE_BY_ACTION[action],
    );
    // In another statement, which sees what was saved while waiting.
    const task = await this.tasks.find(
      organizationId,
      project.id,
      taskId,
      manager,
    );
    if (task === undefined) {
      throw taskNotFoundException();
    }
    return { project, task };
  }
}
