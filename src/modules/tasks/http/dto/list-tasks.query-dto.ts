import { RankedPageQueryDto } from '../../../../common/pagination/index.js';
import {
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
} from '../../domain/task-attributes.js';
import {
  AssigneeIdField,
  PriorityField,
  StatusField,
} from './task-fields.decorators.js';

export class ListTasksQueryDto extends RankedPageQueryDto(
  TASK_PRIORITIES.length,
) {
  @StatusField('Only the ones with this status')
  status?: TaskStatus;

  @PriorityField('Only the ones with this priority')
  priority?: TaskPriority;

  @AssigneeIdField('Only the ones assigned to this person')
  assigneeId?: string;
}
