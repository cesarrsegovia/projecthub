import { recordActivity } from '../../activity/index.js';
import type { OrganizationSummary } from '../../organizations/index.js';
import type { TeamSummary } from '../../teams/index.js';
import { canCreateProject } from '../domain/project.policy.js';
import type { CreateProjectDto } from '../http/create-project.dto.js';
import {
  saveProjectRow,
  type ProjectEntity,
} from '../persistence/project.entity.js';

export function createProject(
  dto: CreateProjectDto,
  org: OrganizationSummary,
  team: TeamSummary,
): ProjectEntity | null {
  if (!canCreateProject(org)) {
    return null;
  }
  recordActivity(`project.created:${team.id}`);
  return saveProjectRow(null, dto.name);
}
