import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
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
import { PageQueryDto, type Page } from '../../../common/pagination/index.js';
import { CreateInvitationUseCase } from '../application/invitations/create-invitation.use-case.js';
import type { PendingInvitation } from '../application/invitations/invitations.types.js';
import { ListInvitationsUseCase } from '../application/invitations/list-invitations.use-case.js';
import { MANAGE_INVITATIONS_ROLES } from '../application/invitations/manage-invitations.roles.js';
import { ResendInvitationUseCase } from '../application/invitations/resend-invitation.use-case.js';
import { RevokeInvitationUseCase } from '../application/invitations/revoke-invitation.use-case.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import {
  InvitationResponseDto,
  InvitationsPageResponseDto,
} from './dto/invitation.response-dto.js';

@ApiTags('invitations')
@ApiCookieAuth()
@ApiParam({ name: ORGANIZATION_ID_PARAM, format: 'uuid' })
@ApiUnauthorizedResponse({ description: 'No active session' })
@OrganizationRoles(...MANAGE_INVITATIONS_ROLES)
@Controller(`organizations/:${ORGANIZATION_ID_PARAM}/invitations`)
export class InvitationsController {
  constructor(
    private readonly createInvitationUseCase: CreateInvitationUseCase,
    private readonly listInvitationsUseCase: ListInvitationsUseCase,
    private readonly resendInvitationUseCase: ResendInvitationUseCase,
    private readonly revokeInvitationUseCase: RevokeInvitationUseCase,
  ) {}

  @Post()
  @RateLimit({
    user: { limit: 30, ttl: hours(1) },
    email: { limit: 5, ttl: hours(1) },
  })
  @ApiOperation({
    summary: 'Invite someone by email',
    description:
      'An admin can only invite project managers and members. The link is only in the email, which is sent in the background.',
  })
  @ApiCreatedResponse({
    description: 'Invitation created',
    type: InvitationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({
    description: 'Untrusted request origin, or insufficient role',
  })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({
    description:
      'The organization is archived, or the email belongs to an active member or has a pending invitation',
  })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  create(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() { email, role }: CreateInvitationDto,
  ): Promise<PendingInvitation> {
    return this.createInvitationUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      email,
      role,
    });
  }

  @Get()
  @ApiOperation({
    summary: 'List the pending invitations, also the expired ones',
  })
  @ApiOkResponse({
    description: 'From the newest to the oldest',
    type: InvitationsPageResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid limit or cursor' })
  @ApiForbiddenResponse({ description: 'Insufficient role' })
  @ApiNotFoundResponse({
    description:
      'The organization does not exist, or the user is not an active member',
  })
  list(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @Query() query: PageQueryDto,
  ): Promise<Page<PendingInvitation>> {
    return this.listInvitationsUseCase.execute(
      organizationId,
      query.toPageRequest(),
    );
  }

  @Post(':invitationId/resend')
  @HttpCode(HttpStatus.OK)
  @RateLimit({
    user: { limit: 30, ttl: hours(1) },
    // For the mailbox of whoever receives it.
    resource: { limit: 5, ttl: hours(1) },
  })
  @ApiParam({ name: 'invitationId', format: 'uuid' })
  @ApiOperation({
    summary: 'Send an invitation again, with a new link for 7 more days',
    description:
      'The previous link stops working, and whoever resends it becomes the inviter.',
  })
  @ApiOkResponse({
    description: 'The renewed invitation',
    type: InvitationResponseDto,
  })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or insufficient role for the one of the invitation',
  })
  @ApiNotFoundResponse({
    description:
      'The organization or the invitation does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({
    description: 'The organization is archived, or the invitation not pending',
  })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  resend(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('invitationId') invitationId: string,
  ): Promise<PendingInvitation> {
    return this.resendInvitationUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      invitationId,
    });
  }

  @Delete(':invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'invitationId', format: 'uuid' })
  @ApiOperation({ summary: 'Revoke an invitation: its link stops working' })
  @ApiNoContentResponse({ description: 'Invitation revoked' })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or insufficient role for the one of the invitation',
  })
  @ApiNotFoundResponse({
    description:
      'The organization or the invitation does not exist, or the user is not an active member',
  })
  @ApiConflictResponse({
    description: 'The organization is archived, or the invitation not pending',
  })
  revoke(
    @CurrentOrganization() { organizationId }: OrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Param('invitationId') invitationId: string,
  ): Promise<void> {
    return this.revokeInvitationUseCase.execute({
      organizationId,
      actorUserId: user.userId,
      invitationId,
    });
  }
}
