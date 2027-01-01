import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { TeamDirectoryService } from '../../../teams/index.js';
import { ProjectTeamsRepository } from '../../persistence/project-teams.repository.js';
import { ProjectAccessService } from '../project-access.service.js';
import type { ProjectTeam } from '../projects.types.js';
import { toProjectTeam } from './to-project-team.js';

@Injectable()
export class AddProjectTeamUseCase {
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
  ): Promise<ProjectTeam> {
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId,
        userId: actorUserId,
        action: 'project_team.manage',
      });
      const team = await this.teams.lockActive(manager, organizationId, teamId);
      const current = await this.projectTeams.find(
        manager,
        organizationId,
        project.id,
        team.id,
      );
      if (current !== undefined) {
        return toProjectTeam(current, team);
      }
      const added = await this.projectTeams.insert(
        manager,
        organizationId,
        project.id,
        team.id,
      );
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId,
        action: 'project.team_added',
        resourceType: 'project',
        resourceId: project.id,
        metadata: { teamId: team.id },
      });
      return toProjectTeam(added, team);
    });
  }
}
