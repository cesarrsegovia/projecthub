import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { Request } from 'express';
import { normalizeEmail } from '../email/index.js';
import { getAuthenticatedUser } from './authenticated-user.js';

function findEmail(request: object): string | undefined {
  const { body } = request as { body?: unknown };
  if (typeof body !== 'object' || body === null || !('email' in body)) {
    return undefined;
  }
  return typeof body.email === 'string'
    ? normalizeEmail(body.email)
    : undefined;
}

/** Without a text to count by, only the validation of the DTO applies. */
export function hasNoEmail(context: ExecutionContext): boolean {
  return findEmail(context.switchToHttp().getRequest<Request>()) === undefined;
}

export function trackByEmail(request: object): string {
  return findEmail(request) ?? '';
}

export function trackByUser(request: object): string {
  return getAuthenticatedUser(request).userId;
}

/** A UUID is the same in upper case. */
export function trackByResource(request: object): string {
  const { params } = request as Request;
  if (Object.keys(params).length === 0) {
    throw new Error('A limit by resource needs a route with parameters');
  }
  return JSON.stringify(params).toLowerCase();
}

/** Applied by `@RateLimit()`. Runs after the global guards and before pipes. */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  // The library names the header after the exceeded limit: `Retry-After-ip`.
  protected override throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    const seconds = Math.max(1, detail.timeToBlockExpire);
    this.setResponseHeader(res, 'Retry-After', seconds);
    return super.throwThrottlingException(context, detail);
  }
}
