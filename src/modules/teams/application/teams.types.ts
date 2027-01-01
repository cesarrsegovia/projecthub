/** What the other modules show of a team. */
export interface TeamSummary {
  readonly id: string;
  readonly name: string;
  readonly archivedAt: Date | null;
}

/** `'exclusive'`, to change the team; `'shared'`, so that it does not change. */
export type TeamLockMode = 'exclusive' | 'shared';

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

export interface TeamMember extends TeamMembershipRecord {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
}

export interface TeamChanges {
  readonly name?: string | undefined;
  readonly description?: string | null | undefined;
}
