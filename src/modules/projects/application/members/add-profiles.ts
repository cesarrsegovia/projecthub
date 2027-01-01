import type { MemberProfile } from '../../../organizations/index.js';
import type {
  ProjectMember,
  ProjectMembershipRecord,
} from '../projects.types.js';

/** `profile` is the one of the same user. */
export function toProjectMember(
  { userId, role, joinedAt }: ProjectMembershipRecord,
  profile: MemberProfile | undefined,
): ProjectMember {
  // The foreign keys do not allow it.
  if (profile === undefined) {
    throw new Error('A project member has no user');
  }
  const { firstName, lastName, email } = profile;
  return { userId, firstName, lastName, email, role, joinedAt };
}

/** Adds the personal data to each membership, keeping their order. */
export function addProfiles(
  memberships: readonly ProjectMembershipRecord[],
  profiles: readonly MemberProfile[],
): ProjectMember[] {
  const profilesById = new Map(
    profiles.map((profile) => [profile.userId, profile]),
  );
  return memberships.map((membership) =>
    toProjectMember(membership, profilesById.get(membership.userId)),
  );
}
