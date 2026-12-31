import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import type { OrganizationRole } from '../../../common/access/index.js';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';
import {
  insufficientRoleException,
  organizationArchivedException,
  organizationNotFoundException,
} from './organization.exceptions.js';
import type { MemberOrganization } from './organizations.types.js';

export interface OrganizationAccessRequirement {
  /** Without them, being a member is enough. */
  readonly roles?: readonly OrganizationRole[] | undefined;
  /** To read, or to restore it. */
  readonly allowArchived?: boolean;
}

/** The only place that decides who can do what in an organization. */
function assertAccess(
  organization: MemberOrganization | undefined,
  { roles, allowArchived = false }: OrganizationAccessRequirement,
): MemberOrganization {
  if (organization === undefined) {
    throw organizationNotFoundException();
  }
  if (roles !== undefined && !roles.includes(organization.role)) {
    throw insufficientRoleException();
  }
  if (organization.archivedAt !== null && !allowArchived) {
    throw organizationArchivedException();
  }
  return organization;
}

@Injectable()
export class OrganizationAccessService {
  constructor(private readonly organizations: OrganizationsRepository) {}

  /** For the guard. `organizationId` can be any text. */
  async check(
    organizationId: string,
    userId: string,
    requirement: OrganizationAccessRequirement,
  ): Promise<MemberOrganization> {
    const organization = isUUID(organizationId, 'loose')
      ? await this.organizations.findForMember(organizationId, userId)
      : undefined;
    return assertAccess(organization, requirement);
  }

  /**
   * Every transaction that writes in an organization, even if it only records
   * activity, locks it before anything else: any other order can deadlock. A
   * use case calls this first, because the role, the membership or the
   * organization may have changed since the guard read them, and they cannot
   * change again until the transaction ends. For someone who is not a member,
   * see `OrganizationsRepository.lock()`.
   */
  async lock(
    manager: EntityManager,
    organizationId: string,
    userId: string,
    requirement: OrganizationAccessRequirement,
  ): Promise<MemberOrganization> {
    await this.organizations.lock(manager, organizationId);
    // In another statement, which sees what was saved while waiting. A JOIN in
    // the one that locks would return the membership as it was before.
    const organization = await this.organizations.findForMember(
      organizationId,
      userId,
      manager,
    );
    return assertAccess(organization, requirement);
  }
}
