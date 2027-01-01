import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { ProjectMembershipsRepository } from '../../persistence/project-memberships.repository.js';
import { ProjectAccessService } from '../project-access.service.js';
import { projectMemberNotFoundException } from '../project.exceptions.js';
import { ParticipantWithdrawalRegistry } from './participant-withdrawal.registry.js';

export interface RemoveProjectMemberInput {
  readonly organizationId: string;
  readonly projectId: string;
  readonly actorUserId: string;
  /** Who is removed. It can be any text. */
  readonly userId: string;
}

@Injectable()
export class RemoveProjectMemberUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: ProjectAccessService,
    private readonly memberships: ProjectMembershipsRepository,
    private readonly withdrawals: ParticipantWithdrawalRegistry,
    private readonly activity: ActivityService,
  ) {}

  execute({
    organizationId,
    projectId,
    actorUserId,
    userId,
  }: RemoveProjectMemberInput): Promise<void> {
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId,
        userId: actorUserId,
        action: 'participant.manage',
      });
      // Also who left the organization: the row is still there.
      const current = isUUID(userId, 'loose')
        ? await this.memberships.find(
            manager,
            organizationId,
            project.id,
            userId,
          )
        : undefined;
      if (current === undefined) {
        throw projectMemberNotFoundException();
      }
      if (current.role === 'LEAD') {
        this.access.assertAllowed(project, 'lead.manage');
      }
      await this.withdrawals.run(manager, {
        organizationId,
        projectId: project.id,
        userId: current.userId,
        actorUserId,
      });
      await this.memberships.remove(
        manager,
        organizationId,
        project.id,
        current.userId,
      );
      await this.activity.record(manager, {
        organizationId,
        projectId: project.id,
        actorUserId,
        action: 'project.member_removed',
        resourceType: 'project',
        resourceId: project.id,
        metadata: { userId: current.userId },
      });
    });
  }
}
