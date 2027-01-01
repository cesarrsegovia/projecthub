import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { DeclaredRoutesService } from './declared-routes.service.js';
import { OrganizationRoutesCheck } from './organization-routes.check.js';
import { OriginGuard } from './origin.guard.js';
import {
  hasNoEmail,
  trackByEmail,
  trackByResource,
  trackByUser,
} from './rate-limit.guard.js';

// Each route sets its own limit and ttl with `@RateLimit()`: these are never
// used, and the equal ttl keeps the order. Without a block duration, a request
// is accepted again as soon as the oldest one leaves the window.
const SET_BY_EACH_ROUTE = { limit: 0, ttl: 0, blockDuration: 0 };

@Global()
@Module({
  imports: [
    DiscoveryModule,
    ThrottlerModule.forRoot({
      setHeaders: false,
      errorMessage: 'Too many requests',
      throttlers: [
        { name: 'ip', ...SET_BY_EACH_ROUTE },
        { name: 'user', ...SET_BY_EACH_ROUTE, getTracker: trackByUser },
        {
          name: 'resource',
          ...SET_BY_EACH_ROUTE,
          getTracker: trackByResource,
        },
        {
          name: 'email',
          ...SET_BY_EACH_ROUTE,
          skipIf: hasNoEmail,
          getTracker: trackByEmail,
        },
      ],
    }),
  ],
  providers: [DeclaredRoutesService, OrganizationRoutesCheck, OriginGuard],
  exports: [DeclaredRoutesService, OriginGuard, ThrottlerModule],
})
export class AccessModule {}
