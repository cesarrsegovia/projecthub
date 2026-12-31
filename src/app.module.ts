import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessModule, OriginGuard } from './common/access/index.js';
import { AppConfigModule } from './common/config/index.js';
import { DatabaseModule } from './common/database/index.js';
import { ErrorsModule } from './common/errors/index.js';
import { HealthModule } from './common/health/index.js';
import { LoggingModule } from './common/logging/index.js';
import { ActivityModule } from './modules/activity/index.js';
import { IdentityModule, SessionGuard } from './modules/identity/index.js';
import {
  OrganizationGuard,
  OrganizationsModule,
} from './modules/organizations/index.js';

@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    ErrorsModule,
    DatabaseModule,
    AccessModule,
    HealthModule,
    IdentityModule,
    ActivityModule,
    OrganizationsModule,
  ],
  providers: [
    // Global guards run in this order.
    { provide: APP_GUARD, useExisting: OriginGuard },
    { provide: APP_GUARD, useExisting: SessionGuard },
    { provide: APP_GUARD, useExisting: OrganizationGuard },
  ],
})
export class AppModule {}
