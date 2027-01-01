import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentOrganization,
  ORGANIZATION_ID_PARAM,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import {
  ActivityPageResponseDto,
  ListProjectActivityUseCase,
  type ActivityEntry,
} from '../../activity/index.js';
import type { AccessibleProject } from '../application/projects.types.js';
import { PROJECT_NOT_FOUND } from './api-descriptions.js';
import { AuthorizeProject } from './authorize-project.decorator.js';
import { CurrentProject } from './project-context.js';
import { PROJECT_ID_PARAM } from './project.guard.js';

@ApiTags('projects')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(
  `organizations/:${ORGANIZATION_ID_PARAM}/projects/:${PROJECT_ID_PARAM}/activity`,
)
export class ProjectActivityController {
  constructor(
    private readonly listProjectActivityUseCase: ListProjectActivityUseCase,
  ) {}

  @Get()
  @AuthorizeProject('project.view')
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiParam({ name: PROJECT_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'List the activity of a project, also of an archived one',
  })
  @ApiOkResponse({
    description: 'From the newest to the oldest',
    type: ActivityPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({ description: PROJECT_NOT_FOUND })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentProject() { id }: AccessibleProject,
    @Query() query: PageQueryDto,
  ): Promise<Page<ActivityEntry>> {
    return this.listProjectActivityUseCase.execute(
      organizationId,
      id,
      query.toPageRequest(),
    );
  }
}
