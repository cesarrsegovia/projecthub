import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export function organizationNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'ORGANIZATION_NOT_FOUND',
    message: 'Organization not found',
  });
}

export function insufficientRoleException(): ForbiddenException {
  return new ForbiddenException({
    code: 'INSUFFICIENT_ROLE',
    message: 'Your role does not allow this action',
  });
}

export function organizationArchivedException(): ConflictException {
  return new ConflictException({
    code: 'ORGANIZATION_ARCHIVED',
    message: 'Organization is archived',
  });
}

export function lastOwnerException(): ConflictException {
  return new ConflictException({
    code: 'LAST_OWNER',
    message: 'The organization needs at least one owner',
  });
}

export function memberNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'MEMBER_NOT_FOUND',
    message: 'Member not found',
  });
}
