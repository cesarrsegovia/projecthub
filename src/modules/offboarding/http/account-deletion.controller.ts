import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentUser,
  RateLimit,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import {
  CURRENT_PASSWORD_RATE_LIMIT,
  SessionCookieService,
} from '../../identity/index.js';
import { DeleteAccountUseCase } from '../application/delete-account.use-case.js';
import {
  PreviewAccountDeletionUseCase,
  type AccountDeletionPreview,
} from '../application/preview-account-deletion.use-case.js';
import { AccountDeletionResponseDto } from './dto/account-deletion.response-dto.js';
import { DeleteAccountDto } from './dto/delete-account.dto.js';

@ApiTags('me')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'No active session' })
@Controller('me/deletion')
export class AccountDeletionController {
  constructor(
    private readonly previewAccountDeletionUseCase: PreviewAccountDeletionUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly cookies: SessionCookieService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'See what deleting the account would do to each organization',
    description:
      'It changes nothing. The outcomes are decided again when the account is deleted.',
  })
  @ApiOkResponse({
    description: 'Whether it can be deleted, and the outcomes',
    type: AccountDeletionResponseDto,
  })
  preview(
    @CurrentUser() { userId }: AuthenticatedUser,
  ): Promise<AccountDeletionPreview> {
    return this.previewAccountDeletionUseCase.execute(userId);
  }

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(CURRENT_PASSWORD_RATE_LIMIT)
  @ApiOperation({
    summary: 'Delete the account of the authenticated user, for good',
    description:
      'The user leaves every organization, with the outcomes that `GET /me/deletion` explains, and loses every session. The invitations that they had received are revoked, and their personal data is replaced. The tasks and comments that they created stay, with a fixed name. The email can be registered again, as a new account.',
  })
  @ApiNoContentResponse({ description: 'Deleted, and cookie cleared' })
  @ApiBadRequestResponse({
    description: 'Validation error, or wrong current password',
  })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiConflictResponse({
    description:
      'An organization is `BLOCKED`, or the organizations of the user kept changing. Nothing was changed',
  })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async delete(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.deleteAccountUseCase.execute({
      ...user,
      currentPassword: dto.currentPassword,
    });
    this.cookies.clear(res);
  }
}
