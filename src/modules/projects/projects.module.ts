import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../../common/database/index.js';
import { ActivityModule } from '../activity/index.js';
import { OrganizationsModule } from '../organizations/index.js';
import { ArchiveProjectUseCase } from './application/archive-project.use-case.js';
import { CreateProjectUseCase } from './application/create-project.use-case.js';
import { ListProjectsUseCase } from './application/list-projects.use-case.js';
import { ProjectAccessService } from './application/project-access.service.js';
import { RestoreProjectUseCase } from './application/restore-project.use-case.js';
import { UpdateProjectUseCase } from './application/update-project.use-case.js';
import { ProjectRoutesCheck } from './http/project-routes.check.js';
import { ProjectsController } from './http/projects.controller.js';
import { ProjectMembership } from './persistence/project-membership.entity.js';
import { ProjectMembershipsRepository } from './persistence/project-memberships.repository.js';
import { ProjectTeam } from './persistence/project-team.entity.js';
import { Project } from './persistence/project.entity.js';
import { ProjectsRepository } from './persistence/projects.repository.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Project, ProjectMembership, ProjectTeam]),
    ActivityModule,
    DatabaseModule,
    DiscoveryModule,
    OrganizationsModule,
  ],
  controllers: [ProjectsController],
  providers: [
    ArchiveProjectUseCase,
    CreateProjectUseCase,
    ListProjectsUseCase,
    ProjectAccessService,
    ProjectMembershipsRepository,
    ProjectRoutesCheck,
    ProjectsRepository,
    RestoreProjectUseCase,
    UpdateProjectUseCase,
  ],
  // Nest creates `ProjectGuard`, which needs it, in the module of each route.
  exports: [ProjectAccessService],
})
export class ProjectsModule {}
