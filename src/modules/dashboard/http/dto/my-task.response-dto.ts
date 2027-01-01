import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '../../../tasks/index.js';
import type { MyTask } from '../../application/dashboard.types.js';

const ID_EXAMPLE = '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b';

export class MyTaskProjectResponseDto {
  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  id!: string;

  @ApiProperty({ example: 'Website redesign' })
  name!: string;
}

export class MyTaskResponseDto implements MyTask {
  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  id!: string;

  @ApiProperty({ example: 'Write the release notes' })
  title!: string;

  @ApiProperty({
    enum: TASK_STATUSES.filter((status) => status !== 'DONE'),
  })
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
    description:
      'Whether it was due before today. One that is due today is not overdue',
  })
  overdue!: boolean;

  @ApiProperty({ type: MyTaskProjectResponseDto })
  project!: MyTaskProjectResponseDto;
}

export class MyTasksPageResponseDto extends PageResponseDto(
  MyTaskResponseDto,
) {}
