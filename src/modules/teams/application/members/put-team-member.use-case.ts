import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TransactionRunner } from '../../../../common/database/index.js';
import {
  ActivityService,
  type ActivityAction,
} from '../../../activity/index.js';
import { OrganizationMembersService } from '../../../organizations/index.js';
import { TeamMembershipsRepository } from '../../persistence/team-memberships.repository.js';
import { TeamAccessService } from '../team-access.service.js';
import { memberNotFoundException } from '../team.exceptions.js';
import type { TeamMember, TeamMembershipRecord } from '../teams.types.js';
import { toTeamMember } from './add-profiles.js';

export interface PutTeamMemberInput {
  readonly organizationId: string;
  readonly actorUserId: string;
  /** Both can be any text. */
  readonly teamId: string;
  readonly userId: string;
  readonly isLead: boolean;
}

@Injectable()
export class PutTeamMemberUseCase {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly teamAccess: TeamAccessService,
    private readonly memberships: TeamMembershipsRepository,
    private readonly members: OrganizationMembersService,
    private readonly activity: ActivityService,
  ) {}

  execute(input: PutTeamMemberInput): Promise<TeamMember> {
    const { organizationId, actorUserId, teamId } = input;
    return this.transactions.run(async (manager) => {
      const team = await this.teamAccess.lock(
        manager,
        organizationId,
        teamId,
        actorUserId,
      );
      // The lock of the organization keeps the membership until the end.
      const [member] = await this.members.findActive(
        organizationId,
        [input.userId],
        manager,
      );
      if (member === undefined) {
        throw memberNotFoundException();
      }
      const membership = await this.save(
        manager,
        input,
        team.id,
        member.userId,
      );
      const [profile] = await this.members.findProfiles(
        [member.userId],
        manager,
      );
      return toTeamMember(membership, profile);
    });
  }

  /** Adds the person or changes `isLead`, and records it if anything changed. */
  private async save(
    manager: EntityManager,
    { organizationId, actorUserId, isLead }: PutTeamMemberInput,
    teamId: string,
    userId: string,
  ): Promise<TeamMembershipRecord> {
    const current = await this.memberships.findByTeamAndUser(
      manager,
      organizationId,
      teamId,
      userId,
    );
    if (current?.isLead === isLead) {
      return current;
    }
    let action: ActivityAction;
    let saved: TeamMembershipRecord;
    if (current === undefined) {
      action = 'team.member_added';
      saved = await this.memberships.insert(
        manager,
        organizationId,
        teamId,
        userId,
        isLead,
      );
    } else {
      action = 'team.member_updated';
      saved = await this.memberships.setIsLead(
        manager,
        organizationId,
        teamId,
        userId,
        isLead,
      );
    }
    await this.activity.record(manager, {
      organizationId,
      actorUserId,
      action,
      resourceType: 'team',
      resourceId: teamId,
      metadata: { userId },
    });
    return saved;
  }
}
