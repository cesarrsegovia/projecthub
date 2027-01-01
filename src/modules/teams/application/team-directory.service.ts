import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TeamMembershipsRepository } from '../persistence/team-memberships.repository.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { TeamAccessService } from './team-access.service.js';
import { teamArchivedException } from './team.exceptions.js';
import type { TeamSummary } from './teams.types.js';

/**
 * The teams, for the other modules. It only reads, and it does not decide who
 * can see them: the caller does. Inside a transaction, pass its `manager`.
 */
@Injectable()
export class TeamDirectoryService {
  constructor(
    private readonly teamAccess: TeamAccessService,
    private readonly teams: TeamsRepository,
    private readonly memberships: TeamMembershipsRepository,
  ) {}

  /**
   * The ids of the teams of the organization that `userId` is in, without the
   * archived ones, with one query and in no particular order. It does not check
   * that the person is still an active member of the organization.
   */
  findActiveTeamIds(
    organizationId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    return this.memberships.listActiveTeamIds(organizationId, userId, manager);
  }

  /**
   * With one query, in no particular order. It includes the archived ones, and
   * omits the ids that do not exist in the organization.
   */
  findSummaries(
    organizationId: string,
    teamIds: readonly string[],
    manager?: EntityManager,
  ): Promise<TeamSummary[]> {
    return this.teams.findSummaries(organizationId, teamIds, manager);
  }

  /** Also an archived one. `teamId` can be any text: `404 TEAM_NOT_FOUND`. */
  get(
    organizationId: string,
    teamId: string,
    manager?: EntityManager,
  ): Promise<TeamSummary> {
    return this.teamAccess.find(organizationId, teamId, manager);
  }

  /**
   * Keeps the team as it is, and not archived, until the transaction ends. The
   * caller must have locked the organization before, and the project if it
   * changes one (ADR-0006). `teamId` can be any text.
   *
   * Answers `404 TEAM_NOT_FOUND` or `409 TEAM_ARCHIVED`.
   */
  async lockActive(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
  ): Promise<TeamSummary> {
    const team = await this.teamAccess.lockRow(
      manager,
      organizationId,
      teamId,
      'shared',
    );
    if (team.archivedAt !== null) {
      throw teamArchivedException();
    }
    return team;
  }
}
