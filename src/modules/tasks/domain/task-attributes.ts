/** In the order of the columns of the board. */
export const TASK_STATUSES = [
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'DONE',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** In the order of the listings: the most urgent first. */
export const TASK_PRIORITIES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** In each task. */
export const MAX_ASSIGNEES = 20;
