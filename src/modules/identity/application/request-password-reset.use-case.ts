import { Injectable } from '@nestjs/common';
import { BackgroundTasks } from '../../../common/background/index.js';
import { TransactionRunner } from '../../../common/database/index.js';
import {
  generateSecretToken,
  hashSecretToken,
} from '../../../common/tokens/index.js';
import { PasswordResetTokensRepository } from '../persistence/password-reset-tokens.repository.js';
import { UsersRepository } from '../persistence/users.repository.js';
import { PasswordMailer } from './password-mailer.js';

@Injectable()
export class RequestPasswordResetUseCase {
  constructor(
    private readonly backgroundTasks: BackgroundTasks,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly resetTokens: PasswordResetTokensRepository,
    private readonly passwordMailer: PasswordMailer,
  ) {}

  /**
   * Everything runs in the background, also the search of the account, so that
   * neither the answer nor its delay tell whether it exists.
   */
  start(normalizedEmail: string): void {
    this.backgroundTasks.run('password-reset-request', () =>
      this.sendLink(normalizedEmail),
    );
  }

  private async sendLink(normalizedEmail: string): Promise<void> {
    const token = generateSecretToken();
    const user = await this.transactions.run(async (manager) => {
      // Locked, so that two requests at once do not leave two valid tokens.
      const profile = await this.users.lockActiveByEmail(
        manager,
        normalizedEmail,
      );
      if (profile !== undefined) {
        await this.resetTokens.deleteExpired(manager, profile.id);
        await this.resetTokens.invalidateAll(manager, profile.id);
        await this.resetTokens.insert(
          manager,
          profile.id,
          hashSecretToken(token),
        );
      }
      return profile;
    });
    if (user !== undefined) {
      await this.passwordMailer.sendResetLink(user.email, token);
    }
  }
}
