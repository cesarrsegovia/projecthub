import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { OrganizationAccessService } from '../../organizations/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { MANAGE_TEAMS_ROLES } from './manage-teams.roles.js';
import { teamNameTakenException } from './team.exceptions.js';
import type { TeamView } from './teams.types.js';

export interface CreateTeamInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly name: string;
  readonly description: string | null;
}

@Injectable()
export class CreateTeamUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: OrganizationAccessService,
    private readonly teams: TeamsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(input: CreateTeamInput): Promise<TeamView> {
    const { organizationId, actorUserId, name, description } = input;
    return this.transactions.run(async (manager) => {
      await this.access.lock(manager, organizationId, actorUserId, {
        mode: 'shared',
        roles: MANAGE_TEAMS_ROLES,
      });
      const team = await this.teams.insertIfNameIsFree(manager, {
        organizationId,
        name,
        description,
        createdByUserId: actorUserId,
      });
      if (team === undefined) {
        throw teamNameTakenException();
      }
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'team.created',
        resourceType: 'team',
        resourceId: team.id,
      });
      return team;
    });
  }
}
