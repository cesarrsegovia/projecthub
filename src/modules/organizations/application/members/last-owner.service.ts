import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../../common/access/index.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { lastOwnerException } from '../organization.exceptions.js';

/** RN-02: an organization does not lose its last active owner. */
@Injectable()
export class LastOwnerService {
  constructor(
    private readonly memberships: OrganizationMembershipsRepository,
  ) {}

  /**
   * `409 LAST_OWNER` if an active member, whose current role is `role`, is the
   * only owner. To call before they lose the role or leave. The caller must have
   * locked the organization as `'exclusive'`, which keeps the answer valid until
   * the end of the transaction.
   */
  async assertIsNot(
    manager: EntityManager,
    organizationId: string,
    role: OrganizationRole,
  ): Promise<void> {
    if (
      role === 'OWNER' &&
      (await this.memberships.countActiveOwners(manager, organizationId)) === 1
    ) {
      throw lastOwnerException();
    }
  }
}
