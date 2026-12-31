import { Injectable, UnauthorizedException } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { UsersRepository } from '../persistence/users.repository.js';
import type { StartedSession } from './identity.types.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionStarter } from './session-starter.js';

export interface LoginInput {
  /** Already normalized. */
  readonly email: string;
  readonly password: string;
  readonly previousSessionToken: string | undefined;
}

// The same answer for every cause, so that it does not tell which one it was.
function invalidCredentialsException(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'INVALID_CREDENTIALS',
    message: 'Invalid email or password',
  });
}

@Injectable()
export class LoginUseCase {
  constructor(
    private readonly passwordHasher: PasswordHasher,
    private readonly transactions: TransactionRunner,
    private readonly users: UsersRepository,
    private readonly sessionStarter: SessionStarter,
  ) {}

  async execute(input: LoginInput): Promise<StartedSession> {
    const credentials = await this.users.findActiveCredentials(input.email);
    if (credentials === undefined) {
      await this.passwordHasher.verifyDummy(input.password);
      throw invalidCredentialsException();
    }
    const { userId, passwordHash } = credentials;
    if (!(await this.passwordHasher.verify(input.password, passwordHash))) {
      throw invalidCredentialsException();
    }

    return this.transactions.run(async (manager) => {
      // The password may have changed while Argon2 was running.
      const profile = await this.users.lockActiveIfPasswordHashIs(
        manager,
        userId,
        passwordHash,
      );
      if (profile === undefined) {
        throw invalidCredentialsException();
      }
      const sessionToken = await this.sessionStarter.start(
        manager,
        userId,
        input.previousSessionToken,
      );
      return { profile, sessionToken };
    });
  }
}
