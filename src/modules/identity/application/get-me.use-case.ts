import { Injectable } from '@nestjs/common';
import { unauthenticatedException } from '../../../common/access/index.js';
import { UsersRepository } from '../persistence/users.repository.js';
import type { UserProfile } from './identity.types.js';

@Injectable()
export class GetMeUseCase {
  constructor(private readonly users: UsersRepository) {}

  async execute(userId: string): Promise<UserProfile> {
    const profile = await this.users.findActiveProfile(userId);
    if (profile === undefined) {
      throw unauthenticatedException();
    }
    return profile;
  }
}
