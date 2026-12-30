import { recordActivity } from '../activity/index.js';
import type { ProjectPublicRecord } from '../projects/index.js';

export interface TaskSummary {
  readonly id: string;
  readonly projectId: string;
}

export function createTaskSummary(
  id: string,
  project: ProjectPublicRecord,
): TaskSummary {
  recordActivity('task.created');
  return { id, projectId: project.id };
}
