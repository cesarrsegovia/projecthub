import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../common/access/index.js';
import { UserOrganizationsService } from '../../organizations/index.js';
import {
  decideDepartureOutcome,
  type DepartureOutcome,
} from '../domain/departure-outcome.js';

export interface OrganizationDeparture {
  readonly id: string;
  readonly name: string;
  /** The one that the user has in it. */
  readonly role: OrganizationRole;
  readonly outcome: DepartureOutcome;
}

/** The same answer for whoever asks before deleting the account and for the deletion. */
@Injectable()
export class AccountDeparturesService {
  constructor(private readonly organizations: UserOrganizationsService) {}

  /**
   * For each organization where the user is an active member. Inside a
   * transaction, pass its `manager`: the outcomes only last if the
   * organizations are locked as `'exclusive'`.
   */
  async list(
    userId: string,
    manager?: EntityManager,
  ): Promise<OrganizationDeparture[]> {
    const organizations = await this.organizations.listActive(userId, manager);
    return organizations.map(
      ({ id, name, role, archivedAt, isLastOwner, activeMembers }) => ({
        id,
        name,
        role,
        outcome: decideDepartureOutcome({
          isLastOwner,
          activeMembers,
          isArchived: archivedAt !== null,
        }),
      }),
    );
  }
}
