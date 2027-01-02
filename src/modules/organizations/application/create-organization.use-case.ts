import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TransactionRunner } from '../../../common/database/index.js';
import { ActivityService } from '../../activity/index.js';
import { ActiveUserLockService } from '../../identity/index.js';
import { addRandomSuffix, createSlug } from '../domain/organization-slug.js';
import { OrganizationMembershipsRepository } from '../persistence/organization-memberships.repository.js';
import {
  OrganizationsRepository,
  type InsertedOrganization,
} from '../persistence/organizations.repository.js';
import type { MemberOrganization } from './organizations.types.js';

const CREATOR_ROLE = 'OWNER';
// There are over two billion suffixes: more than one collision is a defect.
const MAX_SUFFIXED_ATTEMPTS = 5;

@Injectable()
export class CreateOrganizationUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly activeUser: ActiveUserLockService,
    private readonly organizations: OrganizationsRepository,
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(userId: string, name: string): Promise<MemberOrganization> {
    return this.transactions.run(async (manager) => {
      const organization = await this.insert(manager, name);
      await this.activeUser.lock(manager, userId);
      await this.memberships.insertActive(
        manager,
        organization.id,
        userId,
        CREATOR_ROLE,
      );
      await this.activity.record(manager, {
        organizationId: organization.id,
        actorUserId: userId,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: organization.id,
      });
      return { ...organization, role: CREATOR_ROLE };
    });
  }

  private async insert(
    manager: EntityManager,
    name: string,
  ): Promise<InsertedOrganization> {
    const baseSlug = createSlug(name);
    let slug = baseSlug;
    for (let attempt = 0; attempt <= MAX_SUFFIXED_ATTEMPTS; attempt += 1) {
      const organization = await this.organizations.insertIfSlugIsFree(
        manager,
        { name, slug },
      );
      if (organization !== undefined) {
        return organization;
      }
      slug = addRandomSuffix(baseSlug);
    }
    throw new Error('Could not find a free slug for the organization');
  }
}
