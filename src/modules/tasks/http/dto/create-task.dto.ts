import type { NewTask } from '../../application/tasks.types.js';
import type { TaskPriority, TaskStatus } from '../../domain/task-attributes.js';
import {
  DescriptionField,
  DueDateField,
  PriorityField,
  StatusField,
  TitleField,
} from './task-fields.decorators.js';

export class CreateTaskDto implements NewTask {
  @TitleField()
  title!: string;

  @DescriptionField()
  description?: string | null;

  @StatusField('`TODO` if it is not sent')
  status?: TaskStatus;

  @PriorityField('`MEDIUM` if it is not sent')
  priority?: TaskPriority;

  @DueDateField()
  dueDate?: string | null;
}
