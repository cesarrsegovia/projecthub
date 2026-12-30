import { recordActivity } from '../activity/index.js';
import type { ProjectPublicRecord } from '../projects/index.js';
import type { TaskSummary } from '../tasks/index.js';

export function buildDashboard(
  project: ProjectPublicRecord,
  task: TaskSummary,
): string {
  recordActivity('dashboard.viewed');
  return `${project.id}:${task.id}`;
}
