import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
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
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  OrganizationRoles,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import {
  CHANGE_MEMBER_ROLE_ROLES,
  ChangeMemberRoleUseCase,
} from '../application/members/change-member-role.use-case.js';
import { ListMembersUseCase } from '../application/members/list-members.use-case.js';
import type { Member } from '../application/members/members.types.js';
import { MemberRoleDto } from './dto/member-role.dto.js';
import {
  MemberResponseDto,
  MembersPageResponseDto,
} from './dto/member.response-dto.js';

@ApiTags('members')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/members`)
export class MembersController {
  constructor(
    private readonly listMembersUseCase: ListMembersUseCase,
    private readonly changeMemberRoleUseCase: ChangeMemberRoleUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the active members of an organization' })
  @ApiOkResponse({
    description: 'From the oldest to the newest',
    type: MembersPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Query() query: PageQueryDto,
  ): Promise<Page<Member>> {
    return this.listMembersUseCase.execute(
      organizationId,
      query.toPageRequest(),
    );
  }

  @Patch(':userId')
  @OrganizationRoles(...CHANGE_MEMBER_ROLE_ROLES)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Change the role of a member',
    description:
      'An owner can give any role to anyone. An admin can only change project managers and members, to one of those two roles. The pending invitations of the member that the new role could not send are revoked.',
  })
  @ApiOkResponse({
    description: 'The member with the new role',
    type: MemberResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or insufficient role for the current or the new one',
  })
  @ApiNotFoundResponse({
    description:
      'The organization or the member does not exist, or either membership is not active',
  })
  @ApiConflictResponse({
    description: 'The organization is archived, or it would have no owner',
  })
  changeRole(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body() { role }: MemberRoleDto,
  ): Promise<Member> {
    return this.changeMemberRoleUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      userId,
      role,
    });
  }
}
