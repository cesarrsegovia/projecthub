import { Injectable } from '@nestjs/common';
import { SessionsRepository } from '../persistence/sessions.repository.js';

@Injectable()
export class LogoutUseCase {
  constructor(private readonly sessions: SessionsRepository) {}

  async execute(sessionId: string): Promise<void> {
    await this.sessions.revokeById(sessionId);
  }
}
