import { BadRequestException, Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { hashSecretToken } from '../../../common/tokens/index.js';
import { PasswordResetTokensRepository } from '../persistence/password-reset-tokens.repository.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import { UsersRepository } from '../persistence/users.repository.js';
import { assertValidPassword } from './assert-valid-password.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordMailer } from './password-mailer.js';

// The same answer for every cause, so that it does not tell which one it was.
function invalidResetTokenException(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_RESET_TOKEN',
    message: 'Invalid or expired reset token',
  });
}

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    private readonly passwordHasher: PasswordHasher,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly resetTokens: PasswordResetTokensRepository,
    private readonly passwordMailer: PasswordMailer,
  ) {}

  async execute(token: string, password: string): Promise<void> {
    const tokenHash = hashSecretToken(token);
    // The policy needs the owner, and an invalid token must not cost a hash.
    const owner = await this.resetTokens.findOwner(tokenHash);
    if (owner === undefined) {
      throw invalidResetTokenException();
    }
    assertValidPassword(password, owner);
    const passwordHash = await this.passwordHasher.hash(password);

    const { email } = await this.transactions.run(async (manager) => {
      // First of all: it makes the logins, resets and changes of the same user
      // wait for each other, and always in the same order.
      const user = await this.users.lockActiveWithPasswordHash(
        manager,
        owner.id,
      );
      if (
        user === undefined ||
        !(await this.resetTokens.consume(manager, user.id, tokenHash))
      ) {
        throw invalidResetTokenException();
      }
      await this.users.setPasswordHash(manager, user.id, passwordHash);
      await this.resetTokens.invalidateAll(manager, user.id);
      await this.sessions.revokeAll(manager, user.id);
      return user;
    });
    this.passwordMailer.notifyPasswordChanged(email);
  }
}
