import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { hours } from '@nestjs/throttler';
import {
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  OrganizationRoles,
  RateLimit,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import type { Page } from '../../../common/pagination/index.js';
import { ArchiveProjectUseCase } from '../application/archive-project.use-case.js';
import {
  CREATE_PROJECT_ROLES,
  CreateProjectUseCase,
} from '../application/create-project.use-case.js';
import { ListProjectsUseCase } from '../application/list-projects.use-case.js';
import type { AccessibleProject } from '../application/projects.types.js';
import { RestoreProjectUseCase } from '../application/restore-project.use-case.js';
import { UpdateProjectUseCase } from '../application/update-project.use-case.js';
import { AuthorizeProject } from './authorize-project.decorator.js';
import { CreateProjectDto } from './dto/create-project.dto.js';
import { ListProjectsQueryDto } from './dto/list-projects.query-dto.js';
import {
  ProjectResponseDto,
  ProjectsPageResponseDto,
} from './dto/project.response-dto.js';
import { UpdateProjectDto } from './dto/update-project.dto.js';
import { CurrentProject } from './project-context.js';
import { PROJECT_ID_PARAM } from './project.guard.js';

const ORGANIZATION_NOT_FOUND =
  'The organization does not exist, or the user is not an active member';
const PROJECT_NOT_FOUND =
  'The organization or the project does not exist, or the user cannot see it';
const INSUFFICIENT_PROJECT_ROLE =
  'Untrusted request origin, or insufficient role in the project';

@ApiTags('projects')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/projects`)
export class ProjectsController {
  constructor(
    private readonly createProjectUseCase: CreateProjectUseCase,
    private readonly listProjectsUseCase: ListProjectsUseCase,
    private readonly updateProjectUseCase: UpdateProjectUseCase,
    private readonly archiveProjectUseCase: ArchiveProjectUseCase,
    private readonly restoreProjectUseCase: RestoreProjectUseCase,
  ) {}

  @Post()
  @OrganizationRoles(...CREATE_PROJECT_ROLES)
  @RateLimit({ user: { limit: 60, ttl: hours(1) } })
  @ApiOperation({ summary: 'Create a project and become its lead' })
  @ApiCreatedResponse({
    description: 'Project created',
    type: ProjectResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({ description: ORGANIZATION_NOT_FOUND })
  @ApiConflictResponse({ description: 'The organization is archived' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Body() dto: CreateProjectDto,
  ): Promise<AccessibleProject> {
    return this.createProjectUseCase.execute(organizationId, userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List the projects that the user can see' })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: ProjectsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit, cursor or archived' })
  @ApiNotFoundResponse({ description: ORGANIZATION_NOT_FOUND })
  list(
    @CurrentOrganization() organization: OrganizationContext,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Query() query: ListProjectsQueryDto,
  ): Promise<Page<AccessibleProject>> {
    return this.listProjectsUseCase.execute({
      organization,
      userId,
      archived: query.archived,
      page: query.toPageRequest(),
    });
  }

  @Get(`:${PROJECT_ID_PARAM}`)
  @AuthorizeProject('project.view')
  @ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Get a project, also if it is archived' })
  @ApiOkResponse({ description: 'The project', type: ProjectResponseDto })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  get(@CurrentProject() project: AccessibleProject): AccessibleProject {
    return project;
  }

  @Patch(`:${PROJECT_ID_PARAM}`)
  @AuthorizeProject('project.update')
  @ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'Change the fields that are sent',
    description:
      'For owners and admins of the organization, and for leads. A lead cannot change the visibility: if it is sent with another value, nothing is saved.',
  })
  @ApiOkResponse({
    description: 'The changed project',
    type: ProjectResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  @ApiConflictResponse({
    description: 'The organization or the project is archived',
  })
  update(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Body() dto: UpdateProjectDto,
  ): Promise<AccessibleProject> {
    return this.updateProjectUseCase.execute(organizationId, id, userId, dto);
  }

  @Post(`:${PROJECT_ID_PARAM}/archive`)
  @HttpCode(HttpStatus.OK)
  @AuthorizeProject('project.archive')
  @ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Archive a project, which becomes read-only' })
  @ApiOkResponse({
    description: 'The archived project',
    type: ProjectResponseDto,
  })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  @ApiConflictResponse({
    description: 'The organization is archived, or the project already is',
  })
  archive(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
  ): Promise<AccessibleProject> {
    return this.archiveProjectUseCase.execute(organizationId, id, userId);
  }

  @Post(`:${PROJECT_ID_PARAM}/restore`)
  @HttpCode(HttpStatus.OK)
  @AuthorizeProject('project.restore')
  @ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'Restore an archived project',
    description: 'Only for owners and admins of the organization.',
  })
  @ApiOkResponse({
    description: 'The restored project',
    type: ProjectResponseDto,
  })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  @ApiConflictResponse({
    description: 'The organization is archived, or the project is not',
  })
  restore(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
  ): Promise<AccessibleProject> {
    return this.restoreProjectUseCase.execute(organizationId, id, userId);
  }
}
