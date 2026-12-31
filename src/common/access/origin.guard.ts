import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppConfigService } from '../config/index.js';
import { isSafeHttpMethod } from './safe-http-methods.js';

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: AppConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (isSafeHttpMethod(request.method)) {
      return true;
    }

    if (
      request.headers['sec-fetch-site'] === 'same-origin' ||
      request.headers.origin === this.config.appUrl
    ) {
      return true;
    }

    throw new ForbiddenException({
      code: 'UNTRUSTED_ORIGIN',
      message: 'Untrusted request origin',
    });
  }
}
