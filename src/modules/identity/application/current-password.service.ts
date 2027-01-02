import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  unauthenticatedException,
  type AuthenticatedUser,
} from '../../../common/access/index.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';
import {
  UsersRepository,
  type UserWithPasswordHash,
} from '../persistence/users.repository.js';
import type { UserProfile } from './identity.types.js';
import { PasswordHasher } from './password-hasher.js';

/** Who gave their current password, and from which session. */
export interface VerifiedAccount extends UserWithPasswordHash {
  readonly sessionId: string;
}

function invalidCurrentPasswordException(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_CURRENT_PASSWORD',
    message: 'Invalid current password',
  });
}

/** For what needs the password besides the session, in two steps. */
@Injectable()
export class CurrentPasswordService {
  constructor(
    private readonly passwordHasher: PasswordHasher,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
  ) {}

  /** Before the transaction, because Argon2 is slow. */
  async verify(
    { userId, sessionId }: AuthenticatedUser,
    currentPassword: string,
  ): Promise<VerifiedAccount> {
    const user = await this.users.findActiveWithPasswordHash(userId);
    if (user === undefined) {
      throw unauthenticatedException();
    }
    if (
      !(await this.passwordHasher.verify(currentPassword, user.passwordHash))
    ) {
      throw invalidCurrentPasswordException();
    }
    return { ...user, sessionId };
  }

  /**
   * Inside the transaction: locks the user and checks that what `verify()` saw
   * is still true. Lock first any organization that the transaction needs.
   */
  async lock(
    manager: EntityManager,
    account: VerifiedAccount,
  ): Promise<UserProfile> {
    // The password, the account or the session may have changed while Argon2
    // was running. The lock goes first, so that the session is read after any
    // change in progress.
    const locked = await this.users.lockActiveWithPasswordHash(
      manager,
      account.id,
    );
    if (
      locked === undefined ||
      !(await this.sessions.isValid(manager, account.sessionId))
    ) {
      throw unauthenticatedException();
    }
    const { passwordHash, ...profile } = locked;
    if (passwordHash !== account.passwordHash) {
      throw invalidCurrentPasswordException();
    }
    return profile;
  }
}
