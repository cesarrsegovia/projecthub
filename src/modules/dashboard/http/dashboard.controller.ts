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
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import type { Page } from '../../../common/pagination/index.js';
import type {
  Dashboard,
  DashboardProject,
} from '../application/dashboard.types.js';
import { GetDashboardUseCase } from '../application/get-dashboard.use-case.js';
import { ListDashboardProjectsUseCase } from '../application/list-dashboard-projects.use-case.js';
import {
  DashboardQueryDto,
  ListDashboardProjectsQueryDto,
} from './dto/dashboard.query-dto.js';
import {
  DashboardProjectsPageResponseDto,
  DashboardResponseDto,
} from './dto/dashboard.response-dto.js';

@ApiTags('dashboard')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@ApiNotFoundResponse({
  description:
    'The organization does not exist, or the user is not an active member',
})
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/dashboard`)
export class DashboardController {
  constructor(
    private readonly getDashboardUseCase: GetDashboardUseCase,
    private readonly listDashboardProjectsUseCase: ListDashboardProjectsUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Count the projects that the user can see, and their tasks',
    description: 'Without the archived projects or the deleted tasks.',
  })
  @ApiOkResponse({ description: 'The totals', type: DashboardResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid timeZone' })
  get(
    @CurrentOrganization() organization: OrganizationContext,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Query() { timeZone }: DashboardQueryDto,
  ): Promise<Dashboard> {
    return this.getDashboardUseCase.execute({ organization, userId, timeZone });
  }

  @Get('projects')
  @ApiOperation({
    summary: 'Count the tasks of each project that the user can see',
    description: 'Without the archived projects or the deleted tasks.',
  })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: DashboardProjectsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit, cursor or timeZone' })
  listProjects(
    @CurrentOrganization() organization: OrganizationContext,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Query() query: ListDashboardProjectsQueryDto,
  ): Promise<Page<DashboardProject>> {
    return this.listDashboardProjectsUseCase.execute({
      organization,
      userId,
      timeZone: query.timeZone,
      page: query.toPageRequest(),
    });
  }
}
