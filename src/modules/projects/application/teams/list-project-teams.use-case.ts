import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { TeamDirectoryService } from '../../../teams/index.js';
import { ProjectTeamsRepository } from '../../persistence/project-teams.repository.js';
import type { ProjectTeam } from '../projects.types.js';
import { toProjectTeam } from './to-project-team.js';

@Injectable()
export class ListProjectTeamsUseCase {
  constructor(
    private readonly projectTeams: ProjectTeamsRepository,
    private readonly teams: TeamDirectoryService,
  ) {}

  /**
   * Also the archived ones, which no longer give any access. The caller checks
   * that the project can be seen.
   */
  async execute(
    organizationId: string,
    projectId: string,
    page: PageRequest,
  ): Promise<Page<ProjectTeam>> {
    const { items, nextCursor } = await this.projectTeams.list(
      organizationId,
      projectId,
      page,
    );
    const teams = await this.teams.findSummaries(
      organizationId,
      items.map(({ teamId }) => teamId),
    );
    const teamsById = new Map(teams.map((team) => [team.id, team]));
    return {
      items: items.map((item) =>
        toProjectTeam(item, teamsById.get(item.teamId)),
      ),
      nextCursor,
    };
  }
}
