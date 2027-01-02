import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackgroundModule } from '../../common/background/index.js';
import { DatabaseModule } from '../../common/database/index.js';
import { MailModule } from '../../common/mail/index.js';
import { AccountAnonymizationService } from './application/account-anonymization.service.js';
import { ActiveUserLockService } from './application/active-user-lock.service.js';
import { ChangePasswordUseCase } from './application/change-password.use-case.js';
import { CurrentPasswordService } from './application/current-password.service.js';
import { GetMeUseCase } from './application/get-me.use-case.js';
import { LoginUseCase } from './application/login.use-case.js';
import { LogoutUseCase } from './application/logout.use-case.js';
import { PasswordHasher } from './application/password-hasher.js';
import { PasswordMailer } from './application/password-mailer.js';
import { RegisterUseCase } from './application/register.use-case.js';
import { RequestPasswordResetUseCase } from './application/request-password-reset.use-case.js';
import { ResetPasswordUseCase } from './application/reset-password.use-case.js';
import { SessionStarter } from './application/session-starter.js';
import { UpdateProfileUseCase } from './application/update-profile.use-case.js';
import { UserDirectoryService } from './application/user-directory.service.js';
import { AuthController } from './http/auth.controller.js';
import { MeController } from './http/me.controller.js';
import { SessionCookieService } from './http/session-cookie.service.js';
import { SessionGuard } from './http/session.guard.js';
import { PasswordResetToken } from './persistence/password-reset-token.entity.js';
import { PasswordResetTokensRepository } from './persistence/password-reset-tokens.repository.js';
import { Session } from './persistence/session.entity.js';
import { SessionsRepository } from './persistence/sessions.repository.js';
import { User } from './persistence/user.entity.js';
import { UsersRepository } from './persistence/users.repository.js';

// Not global: it uses `BackgroundTasks`, and the database could then close
// before the tasks finish.
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Session, PasswordResetToken]),
    DatabaseModule,
    MailModule,
    BackgroundModule,
  ],
  controllers: [AuthController, MeController],
  providers: [
    AccountAnonymizationService,
    ActiveUserLockService,
    ChangePasswordUseCase,
    CurrentPasswordService,
    GetMeUseCase,
    LoginUseCase,
    LogoutUseCase,
    PasswordHasher,
    PasswordMailer,
    PasswordResetTokensRepository,
    RegisterUseCase,
    RequestPasswordResetUseCase,
    ResetPasswordUseCase,
    SessionCookieService,
    SessionGuard,
    SessionStarter,
    SessionsRepository,
    UpdateProfileUseCase,
    UserDirectoryService,
    UsersRepository,
  ],
  exports: [
    AccountAnonymizationService,
    ActiveUserLockService,
    CurrentPasswordService,
    SessionCookieService,
    SessionGuard,
    UserDirectoryService,
  ],
})
export class IdentityModule {}
