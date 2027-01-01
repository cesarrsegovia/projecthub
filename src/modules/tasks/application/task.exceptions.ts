import { NotFoundException } from '@nestjs/common';

export function taskNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'TASK_NOT_FOUND',
    message: 'Task not found',
  });
}
