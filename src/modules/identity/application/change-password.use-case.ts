import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../common/access/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import { ValidationException } from '../../../common/errors/index.js';
import { normalizePassword } from '../domain/password-policy.js';
import { PasswordResetTokensRepository } from '../persistence/password-reset-tokens.repository.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import { UsersRepository } from '../persistence/users.repository.js';
import { assertValidPassword } from './assert-valid-password.js';
import { CurrentPasswordService } from './current-password.service.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordMailer } from './password-mailer.js';

export interface ChangePasswordInput extends AuthenticatedUser {
  readonly currentPassword: string;
  readonly newPassword: string;
}

const NEW_PASSWORD_FIELD = 'newPassword';

@Injectable()
export class ChangePasswordUseCase {
  constructor(
    private readonly currentPassword: CurrentPasswordService,
    private readonly passwordHasher: PasswordHasher,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly resetTokens: PasswordResetTokensRepository,
    private readonly passwordMailer: PasswordMailer,
  ) {}

  async execute(input: ChangePasswordInput): Promise<void> {
    const { userId, sessionId, currentPassword, newPassword } = input;
    const account = await this.currentPassword.verify(input, currentPassword);
    if (normalizePassword(newPassword) === normalizePassword(currentPassword)) {
      throw new ValidationException([
        {
          field: NEW_PASSWORD_FIELD,
          constraints: ['newPassword must differ from the current password'],
        },
      ]);
    }
    assertValidPassword(newPassword, account, NEW_PASSWORD_FIELD);
    const newHash = await this.passwordHasher.hash(newPassword);

    const { email } = await this.transactions.run(async (manager) => {
      const locked = await this.currentPassword.lock(manager, account);
      await this.users.setPasswordHash(manager, userId, newHash);
      await this.resetTokens.invalidateAll(manager, userId);
      await this.sessions.revokeAll(manager, userId, sessionId);
      return locked;
    });
    this.passwordMailer.notifyPasswordChanged(email);
  }
}
