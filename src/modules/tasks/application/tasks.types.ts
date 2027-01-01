import type { TaskPriority, TaskStatus } from '../domain/task-attributes.js';

/** What `PATCH` can change. */
export interface EditableTask {
  readonly title: string;
  readonly description: string | null;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  /** A day without time: `YYYY-MM-DD`. */
  readonly dueDate: string | null;
}

/** The fields that are `undefined` were not sent. */
export type TaskChanges = {
  readonly [Field in keyof EditableTask]?: EditableTask[Field] | undefined;
};

export interface NewTask extends TaskChanges {
  readonly title: string;
}

/** As it is saved, except what the use cases do not need. */
export interface TaskRecord extends EditableTask {
  readonly id: string;
  readonly projectId: string;
  /** Present only while it is `DONE`. */
  readonly completedAt: Date | null;
  readonly createdByUserId: string;
  /** In the order in which they were assigned. */
  readonly assigneeUserIds: readonly string[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** The listings and the board leave the description out: it can be long. */
export type TaskSummaryRecord = Omit<TaskRecord, 'description'>;

/** Someone to show by their name, also if they are no longer a member. */
export interface Person {
  readonly userId: string;
  readonly firstName: string;
  readonly lastName: string;
}

/** The ids of a task that its responses replace with names. */
export type TaskPeopleIds = Pick<
  TaskRecord,
  'createdByUserId' | 'assigneeUserIds'
>;

export type WithPeople<T extends TaskPeopleIds> = Omit<
  T,
  keyof TaskPeopleIds
> & {
  readonly createdBy: Person;
  readonly assignees: Person[];
};

export type TaskDetails = WithPeople<TaskRecord>;
export type TaskSummary = WithPeople<TaskSummaryRecord>;

export interface TaskAssignee extends Person {
  readonly assignedAt: Date;
}

export interface BoardColumn<T = TaskSummary> {
  readonly status: TaskStatus;
  /** All the ones of the column, not only `items`. */
  readonly total: number;
  /** The first ones. */
  readonly items: T[];
  /** Goes on in the listing with the same `status`; `null` if it is complete. */
  readonly nextCursor: string | null;
}

export interface Board {
  /** Every status, in order, also the empty ones. */
  readonly columns: BoardColumn[];
}

/** The ids of the route. Any text in `taskId`: a malformed one does not exist. */
export interface TaskIds {
  readonly organizationId: string;
  readonly projectId: string;
  readonly taskId: string;
}
