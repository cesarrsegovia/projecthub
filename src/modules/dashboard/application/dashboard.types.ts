import type { AccessibleProject } from '../../projects/index.js';
import type { TaskPriority, TaskStatus } from '../../tasks/index.js';

/** Without the deleted tasks. */
export interface TaskCounts {
  /** All the ones that are not `DONE`, also the overdue ones. */
  readonly pending: number;
  /** Of the pending ones, those that were due before today. */
  readonly overdue: number;
  readonly completed: number;
}

export interface ProjectCounts {
  readonly total: number;
  readonly planned: number;
  readonly active: number;
  readonly completed: number;
}

export interface Dashboard {
  /** `YYYY-MM-DD`, in the time zone of the request. */
  readonly today: string;
  readonly projects: ProjectCounts;
  readonly tasks: TaskCounts;
}

export interface DashboardProject extends Pick<
  AccessibleProject,
  'id' | 'name' | 'status' | 'dueDate'
> {
  readonly tasks: TaskCounts;
}

/** A task that is not `DONE`, assigned to whoever asks. */
export interface MyTask {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly dueDate: string | null;
  readonly overdue: boolean;
  readonly project: { readonly id: string; readonly name: string };
}
