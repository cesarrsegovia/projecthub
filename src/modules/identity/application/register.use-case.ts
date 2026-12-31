import { ConflictException, Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import {
  isEmailTakenError,
  UsersRepository,
} from '../persistence/users.repository.js';
import { assertValidPassword } from './assert-valid-password.js';
import type { StartedSession } from './identity.types.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionStarter } from './session-starter.js';

export interface RegisterInput {
  /** Already normalized. */
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly previousSessionToken: string | undefined;
}

@Injectable()
export class RegisterUseCase {
  constructor(
    private readonly passwordHasher: PasswordHasher,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly sessionStarter: SessionStarter,
  ) {}

  async execute(input: RegisterInput): Promise<StartedSession> {
    const { email, password, firstName, lastName } = input;
    assertValidPassword(password, { email, firstName, lastName });

    const passwordHash = await this.passwordHasher.hash(password);
    try {
      return await this.transactions.run(async (manager) => {
        const profile = await this.users.insertActive(manager, {
          email,
          passwordHash,
          firstName,
          lastName,
        });
        const sessionToken = await this.sessionStarter.start(
          manager,
          profile.id,
          input.previousSessionToken,
        );
        return { profile, sessionToken };
      });
    } catch (error: unknown) {
      // Not checked beforehand: only the unique index covers two at once.
      if (isEmailTakenError(error)) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_REGISTERED',
          message: 'Email is already registered',
        });
      }
      throw error;
    }
  }
}
