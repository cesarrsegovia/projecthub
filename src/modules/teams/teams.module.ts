import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ArchiveTeamUseCase } from './application/archive-team.use-case.js';
import { CreateTeamUseCase } from './application/create-team.use-case.js';
import { GetTeamUseCase } from './application/get-team.use-case.js';
import { ListTeamsUseCase } from './application/list-teams.use-case.js';
import { ListTeamMembersUseCase } from './application/members/list-team-members.use-case.js';
import { MemberTeamsService } from './application/members/member-teams.service.js';
import { PutTeamMemberUseCase } from './application/members/put-team-member.use-case.js';
import { RemoveTeamMemberUseCase } from './application/members/remove-team-member.use-case.js';
import { RestoreTeamUseCase } from './application/restore-team.use-case.js';
import { TeamAccessService } from './application/team-access.service.js';
import { TeamDirectoryService } from './application/team-directory.service.js';
import { UpdateTeamUseCase } from './application/update-team.use-case.js';
import { TeamMembersController } from './http/team-members.controller.js';
import { TeamsController } from './http/teams.controller.js';
import { TeamMembership } from './persistence/team-membership.entity.js';
import { TeamMembershipsRepository } from './persistence/team-memberships.repository.js';
import { Team } from './persistence/team.entity.js';
import { TeamsRepository } from './persistence/teams.repository.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Team, TeamMembership]),
    DatabaseModule,
    ActivityModule,
    OrganizationsModule,
  ],
  controllers: [TeamsController, TeamMembersController],
  providers: [
    ArchiveTeamUseCase,
    CreateTeamUseCase,
    GetTeamUseCase,
    ListTeamMembersUseCase,
    ListTeamsUseCase,
    MemberTeamsService,
    PutTeamMemberUseCase,
    RemoveTeamMemberUseCase,
    RestoreTeamUseCase,
    TeamAccessService,
    TeamDirectoryService,
    TeamMembershipsRepository,
    TeamsRepository,
    UpdateTeamUseCase,
  ],
  exports: [MemberTeamsService, TeamDirectoryService],
})
export class TeamsModule {}
