import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ProjectsModule } from '../projects/index.js';
import { TasksModule } from '../tasks/index.js';
import { TeamsModule } from '../teams/index.js';
import { LeaveOrganizationUseCase } from './application/leave-organization.use-case.js';
import { MemberOffboardingService } from './application/member-offboarding.service.js';
import { RemoveMemberUseCase } from './application/remove-member.use-case.js';
import { OffboardingController } from './http/offboarding.controller.js';

@Module({
  imports: [
    ActivityModule,
    DatabaseModule,
    OrganizationsModule,
    ProjectsModule,
    TasksModule,
    TeamsModule,
  ],
  controllers: [OffboardingController],
  providers: [
    LeaveOrganizationUseCase,
    MemberOffboardingService,
    RemoveMemberUseCase,
  ],
})
export class OffboardingModule {}
