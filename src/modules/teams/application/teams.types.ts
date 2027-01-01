import type { WithProfile } from '../../organizations/index.js';

/** What the other modules show of a team. */
export interface TeamSummary {
  readonly id: string;
  readonly name: string;
  readonly archivedAt: Date | null;
}

export interface TeamView extends TeamSummary {
  readonly description: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TeamMembershipRecord {
  readonly userId: string;
  readonly isLead: boolean;
  readonly joinedAt: Date;
}

export type TeamMember = WithProfile<TeamMembershipRecord>;

export interface TeamChanges {
  readonly name?: string | undefined;
  readonly description?: string | null | undefined;
}
