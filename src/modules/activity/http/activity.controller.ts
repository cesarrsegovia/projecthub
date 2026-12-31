import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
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
  OrganizationRoles,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import type { ActivityEntry } from '../application/activity.types.js';
import { ListOrganizationActivityUseCase } from '../application/list-organization-activity.use-case.js';
import { ActivityPageResponseDto } from './dto/activity.response-dto.js';

@ApiTags('activity')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/activity`)
export class ActivityController {
  constructor(
    private readonly listOrganizationActivityUseCase: ListOrganizationActivityUseCase,
  ) {}

  @Get()
  @OrganizationRoles('OWNER', 'ADMIN')
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({
    summary: 'List the activity of an organization, also of an archived one',
  })
  @ApiOkResponse({
    description: 'From the newest to the oldest',
    type: ActivityPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiForbiddenResponse({ description: 'Insufficient role' })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Query() query: PageQueryDto,
  ): Promise<Page<ActivityEntry>> {
    return this.listOrganizationActivityUseCase.execute(
      organizationId,
      query.toPageRequest(),
    );
  }
}
