import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityService } from './application/activity.service.js';
import { ListOrganizationActivityUseCase } from './application/list-organization-activity.use-case.js';
import { ListProjectActivityUseCase } from './application/list-project-activity.use-case.js';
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
    ListProjectActivityUseCase,
  ],
  exports: [ActivityService, ListProjectActivityUseCase],
})
export class ActivityModule {}
