import { Injectable } from '@nestjs/common';
import { TeamAccessService } from './team-access.service.js';
import type { TeamView } from './teams.types.js';

@Injectable()
export class GetTeamUseCase {
  constructor(private readonly teamAccess: TeamAccessService) {}

  execute(organizationId: string, teamId: string): Promise<TeamView> {
    return this.teamAccess.find(organizationId, teamId);
  }
}
