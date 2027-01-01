import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import { BOARD_COLUMN_LIMIT } from '../../application/get-board.use-case.js';
import type {
  Board,
  BoardColumn,
  Person,
  TaskAssignee,
  TaskDetails,
  TaskSummary,
} from '../../application/tasks.types.js';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '../../domain/task-attributes.js';
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from './task-fields.decorators.js';

const ID_EXAMPLE = '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b';

export class PersonResponseDto implements Person {
  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  userId!: string;

  @ApiProperty({ example: 'Ana' })
  firstName!: string;

  @ApiProperty({ example: 'García' })
  lastName!: string;
}

export class TaskAssigneeResponseDto
  extends PersonResponseDto
  implements TaskAssignee
{
  @ApiProperty({ type: String, format: 'date-time' })
  assignedAt!: Date;
}

/** A task in the listing and in the board. */
export class TaskSummaryResponseDto implements TaskSummary {
  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  id!: string;

  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  projectId!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: TITLE_MAX_LENGTH,
    example: 'Write the release notes',
  })
  title!: string;

  @ApiProperty({ enum: TASK_STATUSES })
  status!: TaskStatus;

  @ApiProperty({ enum: TASK_PRIORITIES })
  priority!: TaskPriority;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    example: '2026-06-30',
  })
  dueDate!: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When it was done; `null` with any other status',
  })
  completedAt!: Date | null;

  @ApiProperty({
    type: PersonResponseDto,
    description: 'Also if they are no longer a member',
  })
  createdBy!: PersonResponseDto;

  @ApiProperty({
    type: [PersonResponseDto],
    description: 'In the order in which they were assigned',
  })
  assignees!: PersonResponseDto[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class TaskResponseDto
  extends TaskSummaryResponseDto
  implements TaskDetails
{
  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: DESCRIPTION_MAX_LENGTH,
  })
  description!: string | null;
}

export class TasksPageResponseDto extends PageResponseDto(
  TaskSummaryResponseDto,
) {}

export class BoardColumnResponseDto implements BoardColumn {
  @ApiProperty({ enum: TASK_STATUSES })
  status!: TaskStatus;

  @ApiProperty({
    type: 'integer',
    description: 'How many tasks the column has, not only `items`',
  })
  total!: number;

  @ApiProperty({
    type: [TaskSummaryResponseDto],
    description: `The first ${BOARD_COLUMN_LIMIT}`,
  })
  items!: TaskSummaryResponseDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The `cursor` to go on in the listing with this `status`; `null` if there are no more',
  })
  nextCursor!: string | null;
}

export class BoardResponseDto implements Board {
  @ApiProperty({
    type: [BoardColumnResponseDto],
    description: 'Always the four, in the order of the statuses',
  })
  columns!: BoardColumnResponseDto[];
}
