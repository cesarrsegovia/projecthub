import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthenticatedUser {
  readonly userId: string;
  readonly sessionId: string;
}

const authenticatedUsers = new WeakMap<object, AuthenticatedUser>();

export function unauthenticatedException(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'UNAUTHENTICATED',
    message: 'Authentication required',
  });
}

/** Called by the session guard. */
export function setAuthenticatedUser(
  request: Request,
  user: AuthenticatedUser,
): void {
  authenticatedUsers.set(request, user);
}

export function getAuthenticatedUser(request: object): AuthenticatedUser {
  const user = authenticatedUsers.get(request);
  if (user === undefined) {
    throw unauthenticatedException();
  }
  return user;
}
