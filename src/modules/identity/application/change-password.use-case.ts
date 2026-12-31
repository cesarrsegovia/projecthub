import { BadRequestException, Injectable } from '@nestjs/common';
import {
  unauthenticatedException,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { ValidationException } from '../../../common/errors/index.js';
import { normalizePassword } from '../domain/password-policy.js';
import { PasswordResetTokensRepository } from '../persistence/password-reset-tokens.repository.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import { UsersRepository } from '../persistence/users.repository.js';
import { assertValidPassword } from './assert-valid-password.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordMailer } from './password-mailer.js';

export interface ChangePasswordInput extends AuthenticatedUser {
  readonly currentPassword: string;
  readonly newPassword: string;
}

const NEW_PASSWORD_FIELD = 'newPassword';

function invalidCurrentPasswordException(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_CURRENT_PASSWORD',
    message: 'Invalid current password',
  });
}

@Injectable()
export class ChangePasswordUseCase {
  constructor(
    private readonly passwordHasher: PasswordHasher,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly resetTokens: PasswordResetTokensRepository,
    private readonly passwordMailer: PasswordMailer,
  ) {}

  async execute(input: ChangePasswordInput): Promise<void> {
    const { userId, sessionId, currentPassword, newPassword } = input;
    const user = await this.users.findActiveWithPasswordHash(userId);
    if (user === undefined) {
      throw unauthenticatedException();
    }
    if (
      !(await this.passwordHasher.verify(currentPassword, user.passwordHash))
    ) {
      throw invalidCurrentPasswordException();
    }
    if (normalizePassword(newPassword) === normalizePassword(currentPassword)) {
      throw new ValidationException([
        {
          field: NEW_PASSWORD_FIELD,
          constraints: ['newPassword must differ from the current password'],
        },
      ]);
    }
    assertValidPassword(newPassword, user, NEW_PASSWORD_FIELD);
    const newHash = await this.passwordHasher.hash(newPassword);

    const { email } = await this.transactions.run(async (manager) => {
      // The password, the account or the session may have changed while Argon2
      // was running. The lock goes first, so that the session is read after
      // any change in progress.
      const locked = await this.users.lockActiveWithPasswordHash(
        manager,
        userId,
      );
      if (
        locked === undefined ||
        !(await this.sessions.isValid(manager, sessionId))
      ) {
        throw unauthenticatedException();
      }
      if (locked.passwordHash !== user.passwordHash) {
        throw invalidCurrentPasswordException();
      }
      await this.users.setPasswordHash(manager, userId, newHash);
      await this.resetTokens.invalidateAll(manager, userId);
      await this.sessions.revokeAll(manager, userId, sessionId);
      return locked;
    });
    this.passwordMailer.notifyPasswordChanged(email);
  }
}
