import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentUser,
  RateLimit,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import { ChangePasswordUseCase } from '../application/change-password.use-case.js';
import { GetMeUseCase } from '../application/get-me.use-case.js';
import type { UserProfile } from '../application/identity.types.js';
import { UpdateProfileUseCase } from '../application/update-profile.use-case.js';
import { CURRENT_PASSWORD_RATE_LIMIT } from './current-password.rate-limit.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UserProfileResponseDto } from './dto/user-profile.response-dto.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    private readonly getMeUseCase: GetMeUseCase,
    private readonly updateProfileUseCase: UpdateProfileUseCase,
    private readonly changePasswordUseCase: ChangePasswordUseCase,
  ) {}

  @Get()
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get the profile of the authenticated user' })
  @ApiOkResponse({
    description: 'Authenticated user profile',
    type: UserProfileResponseDto,
  })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  getMe(@CurrentUser() user: AuthenticatedUser): Promise<UserProfile> {
    return this.getMeUseCase.execute(user.userId);
  }

  @Patch()
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Change the first name, the last name or both' })
  @ApiOkResponse({
    description: 'Updated profile of the authenticated user',
    type: UserProfileResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Validation error, or nothing to change',
  })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserProfile> {
    return this.updateProfileUseCase.execute(user.userId, {
      firstName: dto.firstName,
      lastName: dto.lastName,
    });
  }

  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit(CURRENT_PASSWORD_RATE_LIMIT)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Change the password and end the other sessions',
  })
  @ApiNoContentResponse({
    description: 'Password changed; the current session goes on',
  })
  @ApiBadRequestResponse({
    description: 'Validation error, or wrong current password',
  })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.changePasswordUseCase.execute({
      ...user,
      currentPassword: dto.currentPassword,
      newPassword: dto.newPassword,
    });
  }
}
