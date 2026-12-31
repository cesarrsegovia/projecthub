import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../../common/pagination/index.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { MemberProfilesService } from './member-profiles.service.js';
import type { Member } from './members.types.js';

@Injectable()
export class ListMembersUseCase {
  constructor(
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly profiles: MemberProfilesService,
  ) {}

  async execute(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<Member>> {
    const { items, nextCursor } = await this.memberships.listActive(
      organizationId,
      page,
    );
    return { items: await this.profiles.addTo(items), nextCursor };
  }
}
