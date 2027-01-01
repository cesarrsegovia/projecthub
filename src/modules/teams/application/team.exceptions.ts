import { ConflictException, NotFoundException } from '@nestjs/common';

export function teamNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'TEAM_NOT_FOUND',
    message: 'Team not found',
  });
}

export function teamArchivedException(): ConflictException {
  return new ConflictException({
    code: 'TEAM_ARCHIVED',
    message: 'Team is archived',
  });
}

export function teamNotArchivedException(): ConflictException {
  return new ConflictException({
    code: 'TEAM_NOT_ARCHIVED',
    message: 'Team is not archived',
  });
}

export function teamNameTakenException(): ConflictException {
  return new ConflictException({
    code: 'TEAM_NAME_TAKEN',
    message: 'A team with that name already exists',
  });
}

export function memberNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'MEMBER_NOT_FOUND',
    message: 'Member not found',
  });
}

export function teamMemberNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'TEAM_MEMBER_NOT_FOUND',
    message: 'Team member not found',
  });
}
