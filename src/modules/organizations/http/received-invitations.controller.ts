import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { minutes } from '@nestjs/throttler';
import {
  CurrentUser,
  Public,
  RateLimit,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import { AcceptInvitationUseCase } from '../application/invitations/accept-invitation.use-case.js';
import type { InvitationPreview } from '../application/invitations/invitations.types.js';
import { PreviewInvitationUseCase } from '../application/invitations/preview-invitation.use-case.js';
import { RejectInvitationUseCase } from '../application/invitations/reject-invitation.use-case.js';
import type { MemberOrganization } from '../application/organizations.types.js';
import { InvitationPreviewResponseDto } from './dto/invitation-preview.response-dto.js';
import { InvitationTokenDto } from './dto/invitation-token.dto.js';
import { OrganizationResponseDto } from './dto/organization.response-dto.js';

const LIMIT = { ip: { limit: 30, ttl: minutes(15) } };

/**
 * For whoever receives an invitation, who is not a member yet. The token always
 * goes in the body, because URLs end up in logs and histories: that is why
 * `preview`, which only reads, is a `POST`.
 */
@ApiTags('invitations')
@ApiBadRequestResponse({ description: 'Validation error' })
@ApiNotFoundResponse({
  description: 'The token is invalid, expired, replaced or already used',
})
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@Controller('invitations')
export class ReceivedInvitationsController {
  constructor(
    private readonly previewInvitationUseCase: PreviewInvitationUseCase,
    private readonly acceptInvitationUseCase: AcceptInvitationUseCase,
    private readonly rejectInvitationUseCase: RejectInvitationUseCase,
  ) {}

  @Public()
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @RateLimit(LIMIT)
  @ApiOperation({ summary: 'See an invitation with its emailed token' })
  @ApiOkResponse({
    description: 'The invitation, which does not change',
    type: InvitationPreviewResponseDto,
  })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiConflictResponse({ description: 'The organization is archived' })
  preview(@Body() { token }: InvitationTokenDto): Promise<InvitationPreview> {
    return this.previewInvitationUseCase.execute(token);
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  @RateLimit(LIMIT)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Accept an invitation and join the organization' })
  @ApiOkResponse({
    description: 'The organization, with the invited role',
    type: OrganizationResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or the invitation is for another email',
  })
  @ApiConflictResponse({
    description:
      'The organization is archived, or the user is already an active member',
  })
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body() { token }: InvitationTokenDto,
  ): Promise<MemberOrganization> {
    return this.acceptInvitationUseCase.execute(token, user.userId);
  }

  @Post('reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(LIMIT)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Reject an invitation' })
  @ApiNoContentResponse({ description: 'Invitation rejected' })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  @ApiForbiddenResponse({
    description:
      'Untrusted request origin, or the invitation is for another email',
  })
  @ApiConflictResponse({ description: 'The organization is archived' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Body() { token }: InvitationTokenDto,
  ): Promise<void> {
    return this.rejectInvitationUseCase.execute(token, user.userId);
  }
}
