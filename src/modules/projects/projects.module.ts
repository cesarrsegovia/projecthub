import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { TeamsModule } from '../teams/index.js';
import { ArchiveProjectUseCase } from './application/archive-project.use-case.js';
import { CreateProjectUseCase } from './application/create-project.use-case.js';
import { ListProjectsUseCase } from './application/list-projects.use-case.js';
import { ListProjectMembersUseCase } from './application/members/list-project-members.use-case.js';
import { MemberProjectsService } from './application/members/member-projects.service.js';
import { ParticipantWithdrawalRegistry } from './application/members/participant-withdrawal.registry.js';
import { ProjectParticipantsService } from './application/members/project-participants.service.js';
import { PutProjectMemberUseCase } from './application/members/put-project-member.use-case.js';
import { RemoveProjectMemberUseCase } from './application/members/remove-project-member.use-case.js';
import { ProjectAccessService } from './application/project-access.service.js';
import { RestoreProjectUseCase } from './application/restore-project.use-case.js';
import { AddProjectTeamUseCase } from './application/teams/add-project-team.use-case.js';
import { ListProjectTeamsUseCase } from './application/teams/list-project-teams.use-case.js';
import { RemoveProjectTeamUseCase } from './application/teams/remove-project-team.use-case.js';
import { UpdateProjectUseCase } from './application/update-project.use-case.js';
import { ProjectActivityController } from './http/project-activity.controller.js';
import { ProjectMembersController } from './http/project-members.controller.js';
import { ProjectRoutesCheck } from './http/project-routes.check.js';
import { ProjectTeamsController } from './http/project-teams.controller.js';
import { ProjectsController } from './http/projects.controller.js';
import { ProjectMembership } from './persistence/project-membership.entity.js';
import { ProjectMembershipsRepository } from './persistence/project-memberships.repository.js';
import { ProjectTeam } from './persistence/project-team.entity.js';
import { ProjectTeamsRepository } from './persistence/project-teams.repository.js';
import { Project } from './persistence/project.entity.js';
import { ProjectsRepository } from './persistence/projects.repository.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Project, ProjectMembership, ProjectTeam]),
    ActivityModule,
    DatabaseModule,
    OrganizationsModule,
    TeamsModule,
  ],
  controllers: [
    ProjectsController,
    ProjectMembersController,
    ProjectTeamsController,
    ProjectActivityController,
  ],
  providers: [
    AddProjectTeamUseCase,
    ArchiveProjectUseCase,
    CreateProjectUseCase,
    ListProjectMembersUseCase,
    ListProjectTeamsUseCase,
    ListProjectsUseCase,
    MemberProjectsService,
    ParticipantWithdrawalRegistry,
    ProjectAccessService,
    ProjectMembershipsRepository,
    ProjectParticipantsService,
    ProjectRoutesCheck,
    ProjectTeamsRepository,
    ProjectsRepository,
    PutProjectMemberUseCase,
    RemoveProjectMemberUseCase,
    RemoveProjectTeamUseCase,
    RestoreProjectUseCase,
    UpdateProjectUseCase,
  ],
  // Nest creates `ProjectGuard`, which needs it, in the module of each route.
  exports: [
    MemberProjectsService,
    ParticipantWithdrawalRegistry,
    ProjectAccessService,
    ProjectParticipantsService,
  ],
})
export class ProjectsModule {}
