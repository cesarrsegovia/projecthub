import type { TeamSummary } from '../../../teams/index.js';
import type { ProjectTeam, ProjectTeamRecord } from '../projects.types.js';

/** `team` is the one of the same id. */
export function toProjectTeam(
  { assignedAt }: ProjectTeamRecord,
  team: TeamSummary | undefined,
): ProjectTeam {
  // The foreign key does not allow it.
  if (team === undefined) {
    throw new Error('A team of a project does not exist');
  }
  const { id, name, archivedAt } = team;
  return { id, name, archivedAt, assignedAt };
}
