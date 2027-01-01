export interface TeamView {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly archivedAt: Date | null;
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
