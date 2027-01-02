import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PasswordResetTokensRepository } from '../persistence/password-reset-tokens.repository.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import { UsersRepository } from '../persistence/users.repository.js';

/** For `offboarding`: what a deleted account has in this module. */
@Injectable()
export class AccountAnonymizationService {
  constructor(
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly resetTokens: PasswordResetTokensRepository,
  ) {}

  /**
   * Ends every session, invalidates the reset links and replaces the personal
   * data. `anonymousEmail` comes from `createAnonymousEmail()`. The caller must
   * have locked the user, with `CurrentPasswordService.lock()`, and taken them
   * out of their organizations.
   */
  async anonymize(
    manager: EntityManager,
    userId: string,
    anonymousEmail: string,
  ): Promise<void> {
    await this.sessions.revokeAll(manager, userId);
    await this.resetTokens.invalidateAll(manager, userId);
    await this.users.anonymize(manager, userId, anonymousEmail);
  }
}
