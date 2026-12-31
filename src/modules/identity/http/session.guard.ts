import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  IS_PUBLIC_KEY,
  setAuthenticatedUser,
  unauthenticatedException,
} from '../../../common/access/index.js';
import { hashSecretToken } from '../../../common/tokens/index.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import { SessionCookieService } from './session-cookie.service.js';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cookies: SessionCookieService,
    private readonly sessions: SessionsRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.cookies.read(request);
    const user =
      token === undefined
        ? undefined
        : await this.sessions.resolveAndRenew(hashSecretToken(token));
    if (user === undefined) {
      throw unauthenticatedException();
    }
    setAuthenticatedUser(request, user);
    return true;
  }
}
