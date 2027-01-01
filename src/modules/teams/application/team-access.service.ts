import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { LockMode } from '../../../common/database/index.js';
import { OrganizationAccessService } from '../../organizations/index.js';
import { TeamsRepository } from '../persistence/teams.repository.js';
import { MANAGE_TEAMS_ROLES } from './manage-teams.roles.js';
import {
  teamArchivedException,
  teamNotFoundException,
} from './team.exceptions.js';
import type { TeamView } from './teams.types.js';

/** Finds a team, to read it or to change it. */
@Injectable()
export class TeamAccessService {
  constructor(
    private readonly access: OrganizationAccessService,
    private readonly teams: TeamsRepository,
  ) {}

  /** To read, also an archived one. `teamId` can be any text. */
  async find(
    organizationId: string,
    teamId: string,
    manager?: EntityManager,
  ): Promise<TeamView> {
    const team = isUUID(teamId, 'loose')
      ? await this.teams.findById(organizationId, teamId, manager)
      : undefined;
    if (team === undefined) {
      throw teamNotFoundException();
    }
    return team;
  }

  /**
   * To change a team, as the first step of the transaction: locks the
   * organization and the team (exclusive), in that order (ADR-0006), and checks
   * the access of `userId` and the team. Only restoring accepts an archived one.
   * The organization is locked shared, except to rename: two teams swapping
   * their names would wait for each other in the unique index. It cannot be
   * upgraded later, so the caller decides before.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    userId: string,
    {
      allowArchived = false,
      organizationLock = 'shared',
    }: {
      readonly allowArchived?: boolean;
      readonly organizationLock?: LockMode;
    } = {},
  ): Promise<TeamView> {
    await this.access.lock(manager, organizationId, userId, {
      mode: organizationLock,
      roles: MANAGE_TEAMS_ROLES,
    });
    const team = await this.lockRow(
      manager,
      organizationId,
      teamId,
      'exclusive',
    );
    if (team.archivedAt !== null && !allowArchived) {
      throw teamArchivedException();
    }
    return team;
  }

  /**
   * Locks only the team, and returns it also if it is archived. The caller must
   * have locked the outer levels (ADR-0006) and checked the access.
   */
  async lockRow(
    manager: EntityManager,
    organizationId: string,
    teamId: string,
    mode: LockMode,
  ): Promise<TeamView> {
    if (isUUID(teamId, 'loose')) {
      await this.teams.lock(manager, organizationId, teamId, mode);
    }
    // In another statement, which sees what was saved while waiting.
    return this.find(organizationId, teamId, manager);
  }
}
