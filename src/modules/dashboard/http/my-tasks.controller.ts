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
import type { MyTask } from '../application/dashboard.types.js';
import { ListMyTasksUseCase } from '../application/list-my-tasks.use-case.js';
import { ListMyTasksQueryDto } from './dto/dashboard.query-dto.js';
import { MyTasksPageResponseDto } from './dto/my-task.response-dto.js';

@ApiTags('dashboard')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/my-tasks`)
export class MyTasksController {
  constructor(private readonly listMyTasksUseCase: ListMyTasksUseCase) {}

  @Get()
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'List the tasks assigned to the user that are not done',
    description: 'Without the ones of archived projects.',
  })
  @ApiOkResponse({
    description:
      'By due date, with the ones without it at the end, and then from the oldest to the newest',
    type: MyTasksPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit, cursor or timeZone' })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() { userId }: AuthenticatedUser,
    @Query() query: ListMyTasksQueryDto,
  ): Promise<Page<MyTask>> {
    return this.listMyTasksUseCase.execute({
      organizationId,
      userId,
      timeZone: query.timeZone,
      page: query.toPageRequest(),
    });
  }
}
