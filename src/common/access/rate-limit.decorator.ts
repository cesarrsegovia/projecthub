import { applyDecorators, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { RateLimitGuard } from './rate-limit.guard.js';

export interface RateLimitWindow {
  readonly limit: number;
  /** In milliseconds: use `minutes()` or `hours()` from `@nestjs/throttler`. */
  readonly ttl: number;
}

export interface RateLimitOptions {
  readonly ip?: RateLimitWindow;
  /** By the authenticated user, so not for `@Public()` routes. */
  readonly user?: RateLimitWindow;
  /**
   * By all the parameters of the path, without distinguishing case: a route
   * without them fails. With `:organizationId` among them, nobody can use up
   * the limit of a resource from another organization.
   */
  readonly resource?: RateLimitWindow;
  /** By the normalized `email` of the body. Ignored if it is not a text. */
  readonly email?: RateLimitWindow;
}

/**
 * Limits a route. Each one counts on its own, and a request rejected by one
 * limit does not count towards the next, in this order: `ip`, `user`, `resource`,
 * `email`.
 */
export function RateLimit(options: RateLimitOptions) {
  if (Object.values(options).every((window) => window === undefined)) {
    throw new Error('@RateLimit() needs at least one limit');
  }
  return applyDecorators(
    SkipThrottle({
      ip: options.ip === undefined,
      user: options.user === undefined,
      resource: options.resource === undefined,
      email: options.email === undefined,
    }),
    Throttle({ ...options }),
    UseGuards(RateLimitGuard),
  );
}
