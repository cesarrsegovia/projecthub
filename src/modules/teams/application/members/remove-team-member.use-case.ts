import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { TeamMembershipsRepository } from '../../persistence/team-memberships.repository.js';
import { TeamAccessService } from '../team-access.service.js';
import { teamMemberNotFoundException } from '../team.exceptions.js';

@Injectable()
export class RemoveTeamMemberUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly teamAccess: TeamAccessService,
    private readonly memberships: TeamMembershipsRepository,
    private readonly activity: ActivityService,
  ) {}

  execute(
    organizationId: string,
    teamId: string,
    userId: string,
    actorUserId: string,
  ): Promise<void> {
    return this.transactions.run(async (manager) => {
      const team = await this.teamAccess.lock(
        manager,
        organizationId,
        teamId,
        actorUserId,
      );
      // Also who left the organization: the row is still there.
      const removed = isUUID(userId, 'loose')
        ? await this.memberships.remove(
            manager,
            organizationId,
            team.id,
            userId,
          )
        : undefined;
      if (removed === undefined) {
        throw teamMemberNotFoundException();
      }
      await this.activity.record(manager, {
        organizationId,
        actorUserId,
        action: 'team.member_removed',
        resourceType: 'team',
        resourceId: team.id,
        metadata: { userId: removed },
      });
    });
  }
}
