import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OrganizationMembersService } from '../../../organizations/index.js';
import { TASK_HOLDER_ROLES } from '../../domain/project-access.js';
import { ProjectMembershipsRepository } from '../../persistence/project-memberships.repository.js';

/** Read-only view of the participants of a project for other modules. */
@Injectable()
export class ProjectParticipantsService {
  constructor(
    private readonly memberships: ProjectMembershipsRepository,
    private readonly members: OrganizationMembersService,
  ) {}

  /**
   * Who of `userIds`, which can be any text, can have tasks in the project
   * (RN-14): its leads and contributors that are active members of the
   * organization. In no particular order, and as they are saved. Inside a
   * transaction, pass its `manager`: the answer cannot change until it ends if
   * `ProjectAccessService.lock()` was called before.
   */
  async findTaskHolders(
    organizationId: string,
    projectId: string,
    userIds: readonly string[],
    manager?: EntityManager,
  ): Promise<string[]> {
    const active = await this.members.findActive(
      organizationId,
      userIds,
      manager,
    );
    if (active.length === 0) {
      return [];
    }
    return this.memberships.listUserIdsWithRoles(
      organizationId,
      projectId,
      active.map(({ userId }) => userId),
      TASK_HOLDER_ROLES,
      manager,
    );
  }
}
