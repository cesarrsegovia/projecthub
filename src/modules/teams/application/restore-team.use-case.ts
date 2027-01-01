import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { requireFreeName } from './free-name.js';
import { TeamAccessService } from './team-access.service.js';
import { teamNotArchivedException } from './team.exceptions.js';
import type { TeamView } from './teams.types.js';

@Injectable()
export class RestoreTeamUseCase {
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
        { allowArchived: true },
      );
      if (team.archivedAt === null) {
        throw teamNotArchivedException();
      }
      const restored = await requireFreeName(
        this.teams.restore(manager, organizationId, team.id),
      );
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'team.restored',
        resourceType: 'team',
        resourceId: team.id,
      });
      return restored;
    });
  }
}
