import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { UsersRepository } from '../persistence/users.repository.js';
import type { UserProfile } from './identity.types.js';

/** Who the users are, for the other modules. It only reads. */
@Injectable()
export class UserDirectoryService {
  constructor(private readonly users: UsersRepository) {}

  /**
   * With one query, in no particular order. It includes the accounts that are
   * no longer active, and omits the ids that do not exist. Inside a
   * transaction, pass its `manager`.
   */
  findProfiles(
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<UserProfile[]> {
    return this.users.findProfiles(userIds, manager);
  }

  /** Inside a transaction, pass its `manager`. */
  findActiveByEmail(
    normalizedEmail: string,
    manager?: EntityManager,
  ): Promise<UserProfile | undefined> {
    return this.users.findActiveByEmail(normalizedEmail, manager);
  }
}
