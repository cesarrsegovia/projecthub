import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ActivityService } from '../../activity/index.js';
import { OrganizationsRepository } from '../persistence/organizations.repository.js';

export interface ArchiveOrganizationInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** For the activity, if nobody asked for it. */
  readonly reason?: 'last_member_left';
}

/** Archives an organization and records it, in the transaction of the caller. */
@Injectable()
export class OrganizationArchivingService {
  constructor(
    private readonly organizations: OrganizationsRepository,
    private readonly activity: ActivityService,
  ) {}

  /**
   * It checks nothing: the caller must have locked the organization as
   * `'exclusive'` and checked that it is not archived. Returns the date.
   */
  async archive(
    manager: EntityManager,
    { organizationId, actorUserId, reason }: ArchiveOrganizationInput,
  ): Promise<Date> {
    const archivedAt = await this.organizations.archive(
      manager,
      organizationId,
    );
    await this.activity.record(manager, {
      organizationId,
      actorUserId,
      action: 'organization.archived',
      resourceType: 'organization',
      resourceId: organizationId,
      metadata: reason === undefined ? undefined : { reason },
    });
    return archivedAt;
  }
}
