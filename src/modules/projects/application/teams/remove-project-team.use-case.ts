import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { TeamDirectoryService } from '../../../teams/index.js';
import { ProjectTeamsRepository } from '../../persistence/project-teams.repository.js';
import { ProjectAccessService } from '../project-access.service.js';
import { projectTeamNotFoundException } from '../project.exceptions.js';

@Injectable()
export class RemoveProjectTeamUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: ProjectAccessService,
    private readonly projectTeams: ProjectTeamsRepository,
    private readonly teams: TeamDirectoryService,
    private readonly activity: ActivityService,
  ) {}

  /** `teamId` can be any text. */
  execute(
    organizationId: string,
    projectId: string,
    teamId: string,
    actorUserId: string,
  ): Promise<void> {
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId,
        userId: actorUserId,
        action: 'project_team.manage',
      });
      // Without locking it: it does not matter if it is archived meanwhile.
      const team = await this.teams.get(organizationId, teamId, manager);
      const removed = await this.projectTeams.remove(
        manager,
        organizationId,
        project.id,
        team.id,
      );
      if (!removed) {
        throw projectTeamNotFoundException();
      }
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId,
        action: 'project.team_removed',
        resourceType: 'project',
        resourceId: project.id,
        metadata: { teamId: team.id },
      });
    });
  }
}
