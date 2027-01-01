import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { TransactionRunner } from '../../../../common/database/index.js';
import { ActivityService } from '../../../activity/index.js';
import { OrganizationMembersService } from '../../../organizations/index.js';
import type { ProjectRole } from '../../domain/project-attributes.js';
import { ProjectMembershipsRepository } from '../../persistence/project-memberships.repository.js';
import { ProjectAccessService } from '../project-access.service.js';
import { memberNotFoundException } from '../project.exceptions.js';
import type {
  ProjectMember,
  ProjectMembershipRecord,
} from '../projects.types.js';
import { toProjectMember } from './add-profiles.js';
import { ParticipantWithdrawalRegistry } from './participant-withdrawal.registry.js';

export interface PutProjectMemberInput {
  readonly organizationId: string;
  readonly projectId: string;
  readonly actorUserId: string;
  /** Who is added or changed. It can be any text. */
  readonly userId: string;
  readonly role: ProjectRole;
}

@Injectable()
export class PutProjectMemberUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly access: ProjectAccessService,
    private readonly memberships: ProjectMembershipsRepository,
    private readonly members: OrganizationMembersService,
    private readonly withdrawals: ParticipantWithdrawalRegistry,
    private readonly activity: ActivityService,
  ) {}

  execute(input: PutProjectMemberInput): Promise<ProjectMember> {
    const { organizationId, actorUserId, role } = input;
    return this.transactions.run(async (manager) => {
      const project = await this.access.lock(manager, {
        organizationId,
        projectId: input.projectId,
        userId: actorUserId,
        action: 'participant.manage',
      });
      const current = isUUID(input.userId, 'loose')
        ? await this.memberships.find(
            manager,
            organizationId,
            project.id,
            input.userId,
          )
        : undefined;
      // Before looking for the person: the access goes first.
      if (role === 'LEAD' || current?.role === 'LEAD') {
        this.access.assertAllowed(project, 'lead.manage');
      }
      // The lock of the organization keeps the membership until the end.
      const [member] = await this.members.findActive(
        organizationId,
        [input.userId],
        manager,
      );
      if (member === undefined) {
        throw memberNotFoundException();
      }
      const saved = await this.save(
        manager,
        { ...input, projectId: project.id, userId: member.userId },
        current,
      );
      const [profile] = await this.members.findProfiles(
        [member.userId],
        manager,
      );
      return toProjectMember(saved, profile);
    });
  }

  /** Adds the person or changes the role, and records it if it changed. */
  private async save(
    manager: EntityManager,
    {
      organizationId,
      projectId,
      actorUserId,
      userId,
      role,
    }: PutProjectMemberInput,
    current: ProjectMembershipRecord | undefined,
  ): Promise<ProjectMembershipRecord> {
    if (current?.role === role) {
      return current;
    }
    const fact = {
      organizationId,
      projectId,
      actorUserId,
      resourceType: 'project',
      resourceId: projectId,
    };
    if (current === undefined) {
      const added = await this.memberships.insert(
        manager,
        organizationId,
        projectId,
        userId,
        role,
      );
      await this.activity.record(manager, {
        ...fact,
        action: 'project.member_added',
        metadata: { userId, role },
      });
      return added;
    }
    // The current role is another one: lead or contributor.
    if (role === 'VIEWER') {
      await this.withdrawals.run(manager, {
        organizationId,
        projectId,
        userId,
        actorUserId,
      });
    }
    const changed = await this.memberships.setRole(
      manager,
      organizationId,
      projectId,
      userId,
      role,
    );
    await this.activity.record(manager, {
      ...fact,
      action: 'project.member_role_changed',
      metadata: { userId, from: current.role, to: role },
    });
    return changed;
  }
}
