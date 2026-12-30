import { recordActivity } from '../activity/index.js';
import type { IdentityPublicContract } from '../identity/index.js';
import type { OrganizationSummary } from '../organizations/index.js';
import type { ProjectPublicRecord } from '../projects/index.js';
import type { TaskSummary } from '../tasks/index.js';
import type { TeamSummary } from '../teams/index.js';

export function executeOffboarding(
  user: IdentityPublicContract,
  org: OrganizationSummary,
  team: TeamSummary,
  project: ProjectPublicRecord,
  task: TaskSummary,
): string {
  recordActivity('member.offboarded');
  return `${user.id}:${org.id}:${team.id}:${project.id}:${task.id}`;
}
