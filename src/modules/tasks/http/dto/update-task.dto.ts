import type { TaskChanges } from '../../application/tasks.types.js';
import type { TaskPriority, TaskStatus } from '../../domain/task-attributes.js';
import {
  DueDateField,
  PriorityField,
  StatusField,
  TaskDescriptionField,
  TitleField,
} from './task-fields.decorators.js';

/** Only the fields that are sent change. */
export class UpdateTaskDto implements TaskChanges {
  @TitleField({ optional: true })
  title?: string;

  @TaskDescriptionField()
  description?: string | null;

  @StatusField('It can go from any status to any other')
  status?: TaskStatus;

  @PriorityField('It decides the order of the listings')
  priority?: TaskPriority;

  @DueDateField()
  dueDate?: string | null;
}
