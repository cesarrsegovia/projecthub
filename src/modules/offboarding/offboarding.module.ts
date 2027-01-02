import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { IdentityModule } from '../identity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ProjectsModule } from '../projects/index.js';
import { TasksModule } from '../tasks/index.js';
import { TeamsModule } from '../teams/index.js';
import { AccountDeparturesService } from './application/account-departures.service.js';
import { DeleteAccountUseCase } from './application/delete-account.use-case.js';
import { LeaveOrganizationUseCase } from './application/leave-organization.use-case.js';
import { MemberOffboardingService } from './application/member-offboarding.service.js';
import { PreviewAccountDeletionUseCase } from './application/preview-account-deletion.use-case.js';
import { RemoveMemberUseCase } from './application/remove-member.use-case.js';
import { AccountDeletionController } from './http/account-deletion.controller.js';
import { OffboardingController } from './http/offboarding.controller.js';

@Module({
  imports: [
    ActivityModule,
    DatabaseModule,
    IdentityModule,
    OrganizationsModule,
    ProjectsModule,
    TasksModule,
    TeamsModule,
  ],
  controllers: [AccountDeletionController, OffboardingController],
  providers: [
    AccountDeparturesService,
    DeleteAccountUseCase,
    LeaveOrganizationUseCase,
    MemberOffboardingService,
    PreviewAccountDeletionUseCase,
    RemoveMemberUseCase,
  ],
})
export class OffboardingModule {}
