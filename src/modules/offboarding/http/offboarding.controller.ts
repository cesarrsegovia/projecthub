import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  AllowArchivedOrganization,
  CurrentOrganization,
  CurrentUser,
  ORGANIZATION_ID_PARAM,
  OrganizationRoles,
  type AuthenticatedUser,
  type OrganizationContext,
} from '../../../common/access/index.js';
import { LeaveOrganizationUseCase } from '../application/leave-organization.use-case.js';
import {
  REMOVE_MEMBER_ROLES,
  RemoveMemberUseCase,
} from '../application/remove-member.use-case.js';

@ApiTags('members')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}`)
export class OffboardingController {
  constructor(
    private readonly removeMemberUseCase: RemoveMemberUseCase,
    private readonly leaveOrganizationUseCase: LeaveOrganizationUseCase,
  ) {}

  @Delete('members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @OrganizationRoles(...REMOVE_MEMBER_ROLES)
  @ApiParam({ name: 'userId', format: 'uuid' })
  @ApiOperation({
    summary: 'Remove a member from an organization',
    description:
      'An owner can remove anyone, themselves included if another owner is left. An admin can only remove project managers and members. The person loses their teams, projects and assignments, and the pending invitations that they sent are revoked. The tasks and comments that they created stay.',
  })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or insufficient role for the one of the member',
  })
  @ApiNotFoundResponse({
    description:
      'The organization or the member does not exist, or either membership is not active',
  })
  @ApiConflictResponse({
    description: 'The organization is archived, or it would have no owner',
  })
  remove(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
  ): Promise<void> {
    return this.removeMemberUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      userId,
    });
  }

  @Post('leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowArchivedOrganization()
  @ApiOperation({
    summary: 'Leave an organization, also an archived one',
    description:
      'The user loses their teams, projects and assignments, and the pending invitations that they sent are revoked. The tasks and comments that they created stay.',
  })
  @ApiNoContentResponse({ description: 'The user is no longer a member' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiNotFoundResponse({
    description: 'It does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({ description: 'The user is the last owner' })
  leave(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.leaveOrganizationUseCase.execute(organizationId, user.userId);
  }
}
