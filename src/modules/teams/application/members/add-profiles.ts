import type { MemberProfile } from '../../../organizations/index.js';
import type { TeamMember, TeamMembershipRecord } from '../teams.types.js';

/** `profile` is the one of the same user. */
export function toTeamMember(
  { userId, isLead, joinedAt }: TeamMembershipRecord,
  profile: MemberProfile | undefined,
): TeamMember {
  // The foreign keys do not allow it.
  if (profile === undefined) {
    throw new Error('A team member has no user');
  }
  const { firstName, lastName, email } = profile;
  return { userId, firstName, lastName, email, isLead, joinedAt };
}

/** Adds the personal data to each membership, keeping their order. */
export function addProfiles(
  memberships: readonly TeamMembershipRecord[],
  profiles: readonly MemberProfile[],
): TeamMember[] {
  const profilesById = new Map(
    profiles.map((profile) => [profile.userId, profile]),
  );
  return memberships.map((membership) =>
    toTeamMember(membership, profilesById.get(membership.userId)),
  );
}
