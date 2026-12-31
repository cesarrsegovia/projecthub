import { Global, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { OriginGuard } from './origin.guard.js';
import { hasNoEmail, trackByEmail, trackByUser } from './rate-limit.guard.js';

// Each route sets its own limit and ttl with `@RateLimit()`: these are never
// used, and the equal ttl keeps the order. Without a block duration, a request
// is accepted again as soon as the oldest one leaves the window.
const SET_BY_EACH_ROUTE = { limit: 0, ttl: 0, blockDuration: 0 };

@Global()
@Module({
  imports: [
    ThrottlerModule.forRoot({
      setHeaders: false,
      throttlers: [
        { name: 'ip', ...SET_BY_EACH_ROUTE },
        { name: 'user', ...SET_BY_EACH_ROUTE, getTracker: trackByUser },
        {
          name: 'email',
          ...SET_BY_EACH_ROUTE,
          skipIf: hasNoEmail,
          getTracker: trackByEmail,
        },
      ],
    }),
  ],
  providers: [OriginGuard],
  exports: [OriginGuard, ThrottlerModule],
})
export class AccessModule {}
