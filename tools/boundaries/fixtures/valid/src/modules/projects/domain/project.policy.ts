import { logBoundaryEvent } from '../../../common/logger.js';
import type { OrganizationSummary } from '../../organizations/index.js';

export function canCreateProject(org: OrganizationSummary): boolean {
  logBoundaryEvent(`project.check:${org.id}`);
  return org.ownerActive;
}
