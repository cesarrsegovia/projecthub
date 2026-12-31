import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export function invitationNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'INVITATION_NOT_FOUND',
    message: 'Invitation not found',
  });
}

/** It does not tell which email was invited. */
export function invitationEmailMismatchException(): ForbiddenException {
  return new ForbiddenException({
    code: 'INVITATION_EMAIL_MISMATCH',
    message: 'The invitation is for another email',
  });
}

export function alreadyMemberException(): ConflictException {
  return new ConflictException({
    code: 'ALREADY_MEMBER',
    message: 'The user is already a member of the organization',
  });
}
