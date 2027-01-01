import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { TeamAccessService } from './team-access.service.js';
import type { TeamView } from './teams.types.js';

@Injectable()
export class ArchiveTeamUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly teamAccess: TeamAccessService,
    private readonly teams: TeamsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(
    organizationId: string,
    teamId: string,
    actorUserId: string,
  ): Promise<TeamView> {
    return this.transactions.run(async (manager) => {
      const team = await this.teamAccess.lock(
        manager,
        organizationId,
        teamId,
        actorUserId,
      );
      const archived = await this.teams.archive(
        manager,
        organizationId,
        team.id,
      );
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'team.archived',
        resourceType: 'team',
        resourceId: team.id,
      });
      return archived;
    });
  }
}
