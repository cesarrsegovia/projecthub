import { recordActivity } from '../activity/index.js';
import type { OrganizationSummary } from '../organizations/index.js';

export interface TeamSummary {
  readonly id: string;
  readonly organizationId: string;
}

export function createTeamSummary(
  id: string,
  org: OrganizationSummary,
): TeamSummary {
  recordActivity('team.created');
  return { id, organizationId: org.id };
}
