import { Injectable } from '@nestjs/common';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';
import { organizationNotFoundException } from './organization.exceptions.js';
import type { MemberOrganization } from './organizations.types.js';

@Injectable()
export class GetOrganizationUseCase {
  constructor(private readonly organizations: OrganizationsRepository) {}

  async execute(
    organizationId: string,
    userId: string,
  ): Promise<MemberOrganization> {
    const organization = await this.organizations.findForMember(
      organizationId,
      userId,
    );
    // The membership may have been revoked since the guard read it.
    if (organization === undefined) {
      throw organizationNotFoundException();
    }
    return organization;
  }
}
