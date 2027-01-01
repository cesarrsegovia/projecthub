import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { requireFreeName } from './free-name.js';
import { TeamAccessService } from './team-access.service.js';
import type { TeamChanges, TeamView } from './teams.types.js';

export interface UpdateTeamInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** It can be any text. */
  readonly teamId: string;
  /** Only the fields that were sent. */
  readonly changes: TeamChanges;
}

/** The fields of `sent` that are not already saved. */
function changedFields(team: TeamView, sent: TeamChanges): TeamChanges {
  const { name, description } = sent;
  return {
    ...(name !== undefined && name !== team.name && { name }),
    ...(description !== undefined &&
      description !== team.description && { description }),
  };
}

@Injectable()
export class UpdateTeamUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly teamAccess: TeamAccessService,
    private readonly teams: TeamsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(input: UpdateTeamInput): Promise<TeamView> {
    const { organizationId, actorUserId, teamId } = input;
    return this.transactions.run(async (manager) => {
      const team = await this.teamAccess.lock(
        manager,
        organizationId,
        teamId,
        actorUserId,
        // Whenever a name is sent, even the saved one: it is not known yet.
        {
          organizationLock:
            input.changes.name === undefined ? 'shared' : 'exclusive',
        },
      );
      const changes = changedFields(team, input.changes);
      const fields = Object.keys(changes);
      if (fields.length === 0) {
        return team;
      }
      const updated = await requireFreeName(
        this.teams.update(manager, organizationId, team.id, changes),
      );
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'team.updated',
        resourceType: 'team',
        resourceId: team.id,
        // Which ones, not their content.
        metadata: { fields },
      });
      return updated;
    });
  }
}
