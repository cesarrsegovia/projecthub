import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export function projectNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'PROJECT_NOT_FOUND',
    message: 'Project not found',
  });
}

export function insufficientProjectRoleException(): ForbiddenException {
  return new ForbiddenException({
    code: 'INSUFFICIENT_PROJECT_ROLE',
    message: 'Your role in the project does not allow this action',
  });
}

export function projectArchivedException(): ConflictException {
  return new ConflictException({
    code: 'PROJECT_ARCHIVED',
    message: 'Project is archived',
  });
}

export function projectNotArchivedException(): ConflictException {
  return new ConflictException({
    code: 'PROJECT_NOT_ARCHIVED',
    message: 'Project is not archived',
  });
}
