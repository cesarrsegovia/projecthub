import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  generateSecretToken,
  hashSecretToken,
} from '../../../common/tokens/index.js';
import { SessionsRepository } from '../persistence/sessions.repository.js';

@Injectable()
export class SessionStarter {
  constructor(private readonly sessions: SessionsRepository) {}

  /**
   * Always creates a new session, and revokes the one that the browser had.
   * Returns the token for the cookie.
   */
  async start(
    manager: EntityManager,
    userId: string,
    previousToken: string | undefined,
  ): Promise<string> {
    if (previousToken !== undefined) {
      await this.sessions.revokeByTokenHash(
        manager,
        hashSecretToken(previousToken),
      );
    }
    await this.sessions.deleteExpired(manager, userId);

    const token = generateSecretToken();
    await this.sessions.insert(manager, userId, hashSecretToken(token));
    return token;
  }
}
