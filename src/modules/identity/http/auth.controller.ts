import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { hours, minutes } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  CurrentUser,
  Public,
  RateLimit,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import type { UserProfile } from '../application/identity.types.js';
import { LoginUseCase } from '../application/login.use-case.js';
import { LogoutUseCase } from '../application/logout.use-case.js';
import { RegisterUseCase } from '../application/register.use-case.js';
import { RequestPasswordResetUseCase } from '../application/request-password-reset.use-case.js';
import { ResetPasswordUseCase } from '../application/reset-password.use-case.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { UserProfileResponseDto } from './dto/user-profile.response-dto.js';
import { SessionCookieService } from './session-cookie.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly cookies: SessionCookieService,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ ip: { limit: 10, ttl: hours(1) } })
  @ApiOperation({ summary: 'Register a new user account and start a session' })
  @ApiCreatedResponse({
    description: 'User registered and session cookie issued',
    type: UserProfileResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiConflictResponse({ description: 'Email is already registered' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UserProfile> {
    const { profile, sessionToken } = await this.registerUseCase.execute({
      email: dto.email,
      password: dto.password,
      firstName: dto.firstName,
      lastName: dto.lastName,
      previousSessionToken: this.cookies.read(req),
    });
    this.cookies.write(res, sessionToken);
    return profile;
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @RateLimit({
    ip: { limit: 20, ttl: minutes(1) },
    email: { limit: 10, ttl: minutes(15) },
  })
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiOkResponse({
    description: 'Authenticated user profile and session cookie issued',
    type: UserProfileResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiUnauthorizedResponse({ description: 'Invalid credentials' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UserProfile> {
    const { profile, sessionToken } = await this.loginUseCase.execute({
      email: dto.email,
      password: dto.password,
      previousSessionToken: this.cookies.read(req),
    });
    this.cookies.write(res, sessionToken);
    return profile;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Revoke the current session and clear the cookie' })
  @ApiNoContentResponse({ description: 'Session revoked and cookie cleared' })
  @ApiUnauthorizedResponse({ description: 'No active session' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  async logout(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.logoutUseCase.execute(currentUser.sessionId);
    this.cookies.clear(res);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit({
    ip: { limit: 10, ttl: hours(1) },
    email: { limit: 3, ttl: hours(1) },
  })
  @ApiOperation({ summary: 'Ask for an email to reset the password' })
  @ApiAcceptedResponse({
    description: 'Always the same answer, whether the account exists or not',
  })
  @ApiBadRequestResponse({ description: 'Validation error' })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  forgotPassword(@Body() dto: ForgotPasswordDto): void {
    this.requestPasswordResetUseCase.start(dto.email);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ ip: { limit: 10, ttl: minutes(15) } })
  @ApiOperation({
    summary: 'Set a new password with the emailed token and end every session',
  })
  @ApiNoContentResponse({ description: 'Password changed, without signing in' })
  @ApiBadRequestResponse({
    description: 'Validation error, or invalid reset token',
  })
  @ApiForbiddenResponse({ description: 'Untrusted request origin' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.resetPasswordUseCase.execute(dto.token, dto.password);
  }
}
