import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import type { TeamView } from './teams.types.js';

@Injectable()
export class ListTeamsUseCase {
  constructor(private readonly teams: TeamsRepository) {}

  execute(
    organizationId: string,
    archived: boolean,
    page: PageRequest,
  ): Promise<Page<TeamView>> {
    return this.teams.list(organizationId, archived, page);
  }
}
