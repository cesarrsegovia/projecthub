import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { OrganizationMembersService } from '../../../organizations/index.js';
import { ProjectMembershipsRepository } from '../../persistence/project-memberships.repository.js';
import type { ProjectMember } from '../projects.types.js';
import { addProfiles } from './add-profiles.js';

@Injectable()
export class ListProjectMembersUseCase {
  constructor(
    private readonly memberships: ProjectMembershipsRepository,
    private readonly members: OrganizationMembersService,
  ) {}

  /**
   * Only who is still an active member of the organization. The caller checks
   * that the project can be seen.
   */
  async execute(
    organizationId: string,
    projectId: string,
    page: PageRequest,
  ): Promise<Page<ProjectMember>> {
    const userIds = await this.memberships.listUserIds(
      organizationId,
      projectId,
    );
    const active = await this.members.findActive(organizationId, userIds);
    const { items, nextCursor } = await this.memberships.list(
      organizationId,
      projectId,
      active.map(({ userId }) => userId),
      page,
    );
    const profiles = await this.members.findProfiles(
      items.map(({ userId }) => userId),
    );
    return { items: addProfiles(items, profiles), nextCursor };
  }
}
