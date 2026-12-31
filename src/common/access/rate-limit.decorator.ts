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
  /** By the normalized `email` of the body. Ignored if it is not a text. */
  readonly email?: RateLimitWindow;
}

/**
 * Limits a route. Each one counts on its own, and a request rejected by one
 * limit does not count towards the next, in this order: `ip`, `user`, `email`.
 */
export function RateLimit(options: RateLimitOptions) {
  return applyDecorators(
    SkipThrottle({
      ip: options.ip === undefined,
      user: options.user === undefined,
      email: options.email === undefined,
    }),
    Throttle({ ...options }),
    UseGuards(RateLimitGuard),
  );
}
