import { ConflictException, NotFoundException } from '@nestjs/common';
import { MAX_ASSIGNEES } from '../domain/task-attributes.js';

export function taskNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'TASK_NOT_FOUND',
    message: 'Task not found',
  });
}

/** The same one for everybody, so that it does not tell who exists. */
export function assigneeNotEligibleException(): ConflictException {
  return new ConflictException({
    code: 'ASSIGNEE_NOT_ELIGIBLE',
    message: 'Only leads and contributors of the project can have tasks',
  });
}

export function tooManyAssigneesException(): ConflictException {
  return new ConflictException({
    code: 'TOO_MANY_ASSIGNEES',
    message: `A task can have up to ${MAX_ASSIGNEES} assignees`,
  });
}

export function assignmentNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'ASSIGNMENT_NOT_FOUND',
    message: 'The person is not assigned to the task',
  });
}
