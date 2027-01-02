import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { unauthenticatedException } from '../../../common/access/index.js';
import { UsersRepository } from '../persistence/users.repository.js';

/** For the other modules, when they give something to a user. */
@Injectable()
export class ActiveUserLockService {
  constructor(private readonly users: UsersRepository) {}

  /**
   * Keeps the account from being deleted until the transaction ends, or answers
   * `401` if it is no longer active, as with a closed session. A foreign key is
   * not enough: the row of a deleted account still exists. To call before
   * saving a membership, and after locking its organization (ADR-0006).
   */
  async lock(manager: EntityManager, userId: string): Promise<void> {
    if (!(await this.users.lockIfActive(manager, userId))) {
      throw unauthenticatedException();
    }
  }
}
