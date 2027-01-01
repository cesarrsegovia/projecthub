import {
  Body,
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
  OrganizationRoles,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import { MANAGE_TEAMS_ROLES } from '../application/manage-teams.roles.js';
import { ListTeamMembersUseCase } from '../application/members/list-team-members.use-case.js';
import { PutTeamMemberUseCase } from '../application/members/put-team-member.use-case.js';
import { RemoveTeamMemberUseCase } from '../application/members/remove-team-member.use-case.js';
import type { TeamMember } from '../application/teams.types.js';
import { TeamMemberDto } from './dto/team-member.dto.js';
import {
  TeamMemberResponseDto,
  TeamMembersPageResponseDto,
} from './dto/team-member.response-dto.js';

@ApiTags('teams')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiParam({ name: 'teamId', format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/teams/:teamId/members`)
export class TeamMembersController {
  constructor(
    private readonly listTeamMembersUseCase: ListTeamMembersUseCase,
    private readonly putTeamMemberUseCase: PutTeamMemberUseCase,
    private readonly removeTeamMemberUseCase: RemoveTeamMemberUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the members of a team' })
  @ApiOkResponse({
    description: 'Only active members, from the oldest to the newest',
    type: TeamMembersPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({
    description: 'The organization or the team does not exist',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Param('teamId') teamId: string,
    @Query() query: PageQueryDto,
  ): Promise<Page<TeamMember>> {
    return this.listTeamMembersUseCase.execute(
      organizationId,
      teamId,
      query.toPageRequest(),
    );
  }

  @Put(':userId')
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({ summary: 'Add a member to a team or change its lead mark' })
  @ApiOkResponse({
    description: 'The member of the team',
    type: TeamMemberResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description:
      'The organization, the team or the active member does not exist',
  })
  @ApiConflictResponse({
    description: 'The organization or the team is archived',
  })
  put(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId') teamId: string,
    @Param('userId') userId: string,
    @Body() { isLead = false }: TeamMemberDto,
  ): Promise<TeamMember> {
    return this.putTeamMemberUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      teamId,
      userId,
      isLead,
    });
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @OrganizationRoles(...MANAGE_TEAMS_ROLES)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({ summary: 'Remove a member from a team' })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description:
      'The organization or the team does not exist, or the user is not in it',
  })
  @ApiConflictResponse({
    description: 'The organization or the team is archived',
  })
  remove(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('teamId') teamId: string,
    @Param('userId') userId: string,
  ): Promise<void> {
    return this.removeTeamMemberUseCase.execute(
      organizationId,
      teamId,
      userId,
      user.userId,
    );
  }
}
