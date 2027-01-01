import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { ArchiveTeamUseCase } from '../application/archive-team.use-case.js';
import { CreateTeamUseCase } from '../application/create-team.use-case.js';
import { GetTeamUseCase } from '../application/get-team.use-case.js';
import { ListTeamsUseCase } from '../application/list-teams.use-case.js';
import { MANAGE_TEAMS_ROLES } from '../application/manage-teams.roles.js';
import { RestoreTeamUseCase } from '../application/restore-team.use-case.js';
import type { TeamView } from '../application/teams.types.js';
import { UpdateTeamUseCase } from '../application/update-team.use-case.js';
import { CreateTeamDto } from './dto/create-team.dto.js';
import { ListTeamsQueryDto } from './dto/list-teams-query.dto.js';
import {
  TeamResponseDto,
  TeamsPageResponseDto,
} from './dto/team.response-dto.js';
import { UpdateTeamDto } from './dto/update-team.dto.js';

@ApiTags('teams')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/teams`)
export class TeamsController {
  constructor(
    private readonly createTeamUseCase: CreateTeamUseCase,
    private readonly listTeamsUseCase: ListTeamsUseCase,
    private readonly getTeamUseCase: GetTeamUseCase,
    private readonly updateTeamUseCase: UpdateTeamUseCase,
    private readonly archiveTeamUseCase: ArchiveTeamUseCase,
    private readonly restoreTeamUseCase: RestoreTeamUseCase,
  ) {}

  @Post()
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @RateLimit({ user: { limit: 60, ttl: hours(1) } })
  @ApiOperation({ summary: 'Create a team' })
  @ApiCreatedResponse({ description: 'Team created', type: TeamResponseDto })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({
    description: 'The organization is archived, or the name is taken',
  })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() { name, description = null }: CreateTeamDto,
  ): Promise<TeamView> {
    return this.createTeamUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      name,
      description,
    });
  }

  @Get()
  @ApiOperation({ summary: 'List the teams of an organization' })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: TeamsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit, cursor or archived' })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Query() query: ListTeamsQueryDto,
  ): Promise<Page<TeamView>> {
    return this.listTeamsUseCase.execute(
      organizationId,
      query.archived === 'true',
      query.toPageRequest(),
    );
  }

  @Get(':teamId')
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({ summary: 'Get a team, also an archived one' })
  @ApiOkResponse({ description: 'The team', type: TeamResponseDto })
  @ApiNotFoundResponse({
    description: 'The organization or the team does not exist',
  })
  get(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Param('teamId') teamId: string,
  ): Promise<TeamView> {
    return this.getTeamUseCase.execute(organizationId, teamId);
  }

  @Patch(':teamId')
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({ summary: 'Change the name or the description of a team' })
  @ApiOkResponse({ description: 'The team', type: TeamResponseDto })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'The organization or the team does not exist',
  })
  @ApiConflictResponse({
    description:
      'The organization or the team is archived, or the name is taken',
  })
  update(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId') teamId: string,
    @Body() { name, description }: UpdateTeamDto,
  ): Promise<TeamView> {
    return this.updateTeamUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      teamId,
      changes: { name, description },
    });
  }

  @Post(':teamId/archive')
  @HttpCode(HttpStatus.OK)
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({ summary: 'Archive a team, which becomes read-only' })
  @ApiOkResponse({ description: 'The archived team', type: TeamResponseDto })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'The organization or the team does not exist',
  })
  @ApiConflictResponse({
    description: 'The organization or the team is archived',
  })
  archive(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId') teamId: string,
  ): Promise<TeamView> {
    return this.archiveTeamUseCase.execute(organizationId, teamId, user.userId);
  }

  @Post(':teamId/restore')
  @HttpCode(HttpStatus.OK)
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @ApiParam({ name: 'teamId', format: 'uuid' })
  @ApiOperation({ summary: 'Restore an archived team' })
  @ApiOkResponse({ description: 'The restored team', type: TeamResponseDto })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description: 'The organization or the team does not exist',
  })
  @ApiConflictResponse({
    description:
      'The organization is archived, the team is not, or the name is taken',
  })
  restore(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId') teamId: string,
  ): Promise<TeamView> {
    return this.restoreTeamUseCase.execute(organizationId, teamId, user.userId);
  }
}
