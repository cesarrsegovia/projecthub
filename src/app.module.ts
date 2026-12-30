import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config/index.js';
import { ErrorsModule } from './common/errors/index.js';
import { HealthModule } from './common/health/index.js';
import { LoggingModule } from './common/logging/index.js';

@Module({
  imports: [AppConfigModule, LoggingModule, ErrorsModule, HealthModule],
})
export class AppModule {}
