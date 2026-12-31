import { Injectable } from '@nestjs/common';
import type { Page, PageRequest } from '../../../common/pagination/index.js';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';
import type { MemberOrganization } from './organizations.types.js';

@Injectable()
export class ListOrganizationsUseCase {
  constructor(private readonly organizations: OrganizationsRepository) {}

  execute(
    userId: string,
    page: PageRequest,
  ): Promise<Page<MemberOrganization>> {
    return this.organizations.listForMember(userId, page);
  }
}
