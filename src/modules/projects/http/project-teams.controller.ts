import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import type {
  AccessibleProject,
  ProjectTeam,
} from '../application/projects.types.js';
import { AddProjectTeamUseCase } from '../application/teams/add-project-team.use-case.js';
import { ListProjectTeamsUseCase } from '../application/teams/list-project-teams.use-case.js';
import { RemoveProjectTeamUseCase } from '../application/teams/remove-project-team.use-case.js';
import {
  INSUFFICIENT_PROJECT_ROLE,
  PROJECT_NOT_FOUND,
} from './api-descriptions.js';
import { AuthorizeProject } from './authorize-project.decorator.js';
import {
  ProjectTeamResponseDto,
  ProjectTeamsPageResponseDto,
} from './dto/project-team.response-dto.js';
import { CurrentProject } from './project-context.js';
import { PROJECT_ID_PARAM } from './project.guard.js';

@ApiTags('projects')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(
  `organizations/:${ORGANIZATION_ID_PARAM}/projects/:${PROJECT_ID_PARAM}/teams`,
)
export class ProjectTeamsController {
  constructor(
    private readonly listProjectTeamsUseCase: ListProjectTeamsUseCase,
    private readonly addProjectTeamUseCase: AddProjectTeamUseCase,
    private readonly removeProjectTeamUseCase: RemoveProjectTeamUseCase,
  ) {}

  @Get()
  @AuthorizeProject('project.view')
  @ApiOperation({
    summary: 'List the teams associated with a project, also the archived ones',
  })
  @ApiOkResponse({
    description: 'In the order in which they were associated',
    type: ProjectTeamsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Query() query: PageQueryDto,
  ): Promise<Page<ProjectTeam>> {
    return this.listProjectTeamsUseCase.execute(
      organizationId,
      id,
      query.toPageRequest(),
    );
  }

  @Put(':teamId')
  @AuthorizeProject('project_team.manage')
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({
    summary: 'Associate a team with a project',
    description:
      'The members of the team can then see the project, but not change it, until the team is archived or dissociated.',
  })
  @ApiOkResponse({
    description: 'The associated team, also if it already was',
    type: ProjectTeamResponseDto,
  })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({
    description: `${PROJECT_NOT_FOUND}. Also if the team does not exist`,
  })
  @ApiConflictResponse({
    description: 'The organization, the project or the team is archived',
  })
  add(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param('teamId') teamId: string,
  ): Promise<ProjectTeam> {
    return this.addProjectTeamUseCase.execute(
      organizationId,
      id,
      teamId,
      userId,
    );
  }

  @Delete(':teamId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AuthorizeProject('project_team.manage')
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({
    summary: 'Dissociate a team from a project, also an archived one',
  })
  @ApiNoContentResponse({ description: 'Dissociated' })
  @ApiForbiddenResponse({ description: INSUFFICIENT_PROJECT_ROLE })
  @ApiNotFoundResponse({
    description: `${PROJECT_NOT_FOUND}. Also if the team does not exist, or is not associated`,
  })
  @ApiConflictResponse({
    description: 'The organization or the project is archived',
  })
  remove(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param('teamId') teamId: string,
  ): Promise<void> {
    return this.removeProjectTeamUseCase.execute(
      organizationId,
      id,
      teamId,
      userId,
    );
  }
}
