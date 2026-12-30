import { logBoundaryEvent } from './common/logger.js';
import { recordActivity } from './modules/activity/index.js';
import { buildDashboard } from './modules/dashboard/index.js';
import { isActiveUser } from './modules/identity/index.js';
import { executeOffboarding } from './modules/offboarding/index.js';
import { createOrganizationSummary } from './modules/organizations/index.js';
import { createProject } from './modules/projects/index.js';
import { createTaskSummary } from './modules/tasks/index.js';
import { createTeamSummary } from './modules/teams/index.js';

export const APP_COMPOSITION = {
  logBoundaryEvent,
  recordActivity,
  buildDashboard,
  isActiveUser,
  executeOffboarding,
  createOrganizationSummary,
  createProject,
  createTaskSummary,
  createTeamSummary,
};
