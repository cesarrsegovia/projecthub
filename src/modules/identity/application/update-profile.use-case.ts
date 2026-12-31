import { Injectable } from '@nestjs/common';
import { unauthenticatedException } from '../../../common/access/index.js';
import { ValidationException } from '../../../common/errors/index.js';
import {
  UsersRepository,
  type NameChanges,
} from '../persistence/users.repository.js';
import type { UserProfile } from './identity.types.js';

@Injectable()
export class UpdateProfileUseCase {
  constructor(private readonly users: UsersRepository) {}

  async execute(userId: string, changes: NameChanges): Promise<UserProfile> {
    if (changes.firstName === undefined && changes.lastName === undefined) {
      throw new ValidationException([
        {
          field: 'body',
          constraints: ['body must have firstName, lastName or both'],
        },
      ]);
    }
    const profile = await this.users.updateActiveNames(userId, changes);
    if (profile === undefined) {
      throw unauthenticatedException();
    }
    return profile;
  }
}
