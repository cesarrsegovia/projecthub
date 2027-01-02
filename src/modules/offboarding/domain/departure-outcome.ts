export const DEPARTURE_OUTCOMES = [
  'LEAVE',
  'BLOCKED',
  'ARCHIVE',
  'LEAVE_WITHOUT_OWNER',
] as const;

/** What happens to an organization when the account of a member is deleted. */
export type DepartureOutcome = (typeof DEPARTURE_OUTCOMES)[number];

export interface DepartureSituation {
  /** The member is its only active owner. */
  readonly isLastOwner: boolean;
  /** Including the member. */
  readonly activeMembers: number;
  readonly isArchived: boolean;
}

/** RN-02, which only asks for an owner while the organization is not archived. */
export function decideDepartureOutcome({
  isLastOwner,
  activeMembers,
  isArchived,
}: DepartureSituation): DepartureOutcome {
  if (!isLastOwner) {
    return 'LEAVE';
  }
  if (isArchived) {
    return 'LEAVE_WITHOUT_OWNER';
  }
  return activeMembers > 1 ? 'BLOCKED' : 'ARCHIVE';
}

/** All or nothing: one blocked organization keeps the account. */
export function canDeleteAccount(
  departures: ReadonlyArray<{ readonly outcome: DepartureOutcome }>,
): boolean {
  return departures.every(({ outcome }) => outcome !== 'BLOCKED');
}
