import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { OrganizationMembersService } from '../../../organizations/index.js';
import { TeamMembershipsRepository } from '../../persistence/team-memberships.repository.js';
import { TeamAccessService } from '../team-access.service.js';
import type { TeamMember } from '../teams.types.js';
import { addProfiles } from './add-profiles.js';

@Injectable()
export class ListTeamMembersUseCase {
  constructor(
    private readonly teamAccess: TeamAccessService,
    private readonly memberships: TeamMembershipsRepository,
    private readonly members: OrganizationMembersService,
  ) {}

  /** Only who is still an active member of the organization. */
  async execute(
    organizationId: string,
    teamId: string,
    page: PageRequest,
  ): Promise<Page<TeamMember>> {
    const team = await this.teamAccess.find(organizationId, teamId);
    const userIds = await this.memberships.listUserIds(organizationId, team.id);
    const active = await this.members.findActive(organizationId, userIds);
    const { items, nextCursor } = await this.memberships.list(
      organizationId,
      team.id,
      active.map(({ userId }) => userId),
      page,
    );
    const profiles = await this.members.findProfiles(
      items.map(({ userId }) => userId),
    );
    return { items: addProfiles(items, profiles), nextCursor };
  }
}
