import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityService } from './application/activity.service.js';
import { ListOrganizationActivityUseCase } from './application/list-organization-activity.use-case.js';
import { ActivityController } from './http/activity.controller.js';
import { ActivityLog } from './persistence/activity-log.entity.js';
import { ActivityLogsRepository } from './persistence/activity-logs.repository.js';

@Module({
  imports: [TypeOrmModule.forFeature([ActivityLog])],
  controllers: [ActivityController],
  providers: [
    ActivityLogsRepository,
    ActivityService,
    ListOrganizationActivityUseCase,
  ],
  exports: [ActivityService],
})
export class ActivityModule {}
