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
  AllowArchivedOrganization,
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  OrganizationRoles,
  RateLimit,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import {
  ARCHIVE_ORGANIZATION_ROLES,
  ArchiveOrganizationUseCase,
} from '../application/archive-organization.use-case.js';
import { CreateOrganizationUseCase } from '../application/create-organization.use-case.js';
import { GetOrganizationUseCase } from '../application/get-organization.use-case.js';
import { ListOrganizationsUseCase } from '../application/list-organizations.use-case.js';
import type { MemberOrganization } from '../application/organizations.types.js';
import {
  RESTORE_ORGANIZATION_ROLES,
  RestoreOrganizationUseCase,
} from '../application/restore-organization.use-case.js';
import {
  UPDATE_ORGANIZATION_ROLES,
  UpdateOrganizationUseCase,
} from '../application/update-organization.use-case.js';
import { OrganizationNameDto } from './dto/organization-name.dto.js';
import {
  OrganizationResponseDto,
  OrganizationsPageResponseDto,
} from './dto/organization.response-dto.js';

@ApiTags('organizations')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly createOrganizationUseCase: CreateOrganizationUseCase,
    private readonly listOrganizationsUseCase: ListOrganizationsUseCase,
    private readonly getOrganizationUseCase: GetOrganizationUseCase,
    private readonly updateOrganizationUseCase: UpdateOrganizationUseCase,
    private readonly archiveOrganizationUseCase: ArchiveOrganizationUseCase,
    private readonly restoreOrganizationUseCase: RestoreOrganizationUseCase,
  ) {}

  @Post()
  @RateLimit({ user: { limit: 10, ttl: hours(1) } })
  @ApiOperation({ summary: 'Create an organization and become its owner' })
  @ApiCreatedResponse({
    description: 'Organization created',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OrganizationNameDto,
  ): Promise<MemberOrganization> {
    return this.createOrganizationUseCase.execute(user.userId, dto.name);
  }

  @Get()
  @ApiOperation({
    summary: 'List the organizations of the user, also the archived ones',
  })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: OrganizationsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PageQueryDto,
  ): Promise<Page<MemberOrganization>> {
    return this.listOrganizationsUseCase.execute(
      user.userId,
      query.toPageRequest(),
    );
  }

  @Get(`:${ORGANIZATION_ID_PARAM}`)
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Get an organization' })
  @ApiOkResponse({
    description: 'The organization',
    type: OrganizationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  get(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MemberOrganization> {
    return this.getOrganizationUseCase.execute(organizationId, user.userId);
  }

  @Patch(`:${ORGANIZATION_ID_PARAM}`)
  @OrganizationRoles(...UPDATE_ORGANIZATION_ROLES)
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Rename an organization; its slug does not change' })
  @ApiOkResponse({
    description: 'The renamed organization',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({ description: 'The organization is archived' })
  update(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OrganizationNameDto,
  ): Promise<MemberOrganization> {
    return this.updateOrganizationUseCase.execute(
      organizationId,
      user.userId,
      dto.name,
    );
  }

  @Post(`:${ORGANIZATION_ID_PARAM}/archive`)
  @HttpCode(HttpStatus.OK)
  @OrganizationRoles(...ARCHIVE_ORGANIZATION_ROLES)
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Archive an organization, which becomes read-only' })
  @ApiOkResponse({
    description: 'The archived organization',
    type: OrganizationResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({ description: 'The organization is already archived' })
  archive(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MemberOrganization> {
    return this.archiveOrganizationUseCase.execute(organizationId, user.userId);
  }

  @Post(`:${ORGANIZATION_ID_PARAM}/restore`)
  @HttpCode(HttpStatus.OK)
  @OrganizationRoles(...RESTORE_ORGANIZATION_ROLES)
  @AllowArchivedOrganization()
  @ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
  @ApiOperation({ summary: 'Restore an archived organization' })
  @ApiOkResponse({
    description: 'The restored organization',
    type: OrganizationResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({ description: 'The organization is not archived' })
  restore(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MemberOrganization> {
    return this.restoreOrganizationUseCase.execute(organizationId, user.userId);
  }
}
