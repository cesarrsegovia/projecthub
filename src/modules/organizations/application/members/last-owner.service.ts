import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../../common/access/index.js';
import { OrganizationMembershipsRepository } from '../../persistence/organization-memberships.repository.js';
import { lastOwnerException } from '../organization.exceptions.js';

/** What the organization would lose with one of its active members. */
export interface OwnerStanding {
  /** They are its only active owner. */
  readonly isLastOwner: boolean;
  /** Including them. */
  readonly activeMembers: number;
}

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
    if (role !== 'OWNER') {
      return;
    }
    const [membership] = await this.addStanding(
      [{ id: organizationId, role }],
      manager,
    );
    if (membership?.isLastOwner === true) {
      throw lastOwnerException();
    }
  }

  /**
   * Adds to each organization what an active member, whose current role in it is
   * `role`, means to it. With one query and in the same order. Inside a
   * transaction, pass its `manager`.
   */
  async addStanding<
    T extends { readonly id: string; readonly role: OrganizationRole },
  >(
    organizations: readonly T[],
    manager?: EntityManager,
  ): Promise<Array<T & OwnerStanding>> {
    const counts = await this.memberships.countActive(
      organizations.map(({ id }) => id),
      manager,
    );
    const countsById = new Map(
      counts.map((count) => [count.organizationId, count]),
    );
    return organizations.map((organization) => {
      const { owners = 0, members = 0 } = countsById.get(organization.id) ?? {};
      return {
        ...organization,
        isLastOwner: organization.role === 'OWNER' && owners === 1,
        activeMembers: members,
      };
    });
  }
}
