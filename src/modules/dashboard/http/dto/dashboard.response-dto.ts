import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import {
  PROJECT_STATUSES,
  type ProjectStatus,
} from '../../../projects/index.js';
import type {
  Dashboard,
  DashboardProject,
  ProjectCounts,
  TaskCounts,
} from '../../application/dashboard.types.js';

export class TaskCountsResponseDto implements TaskCounts {
  @ApiProperty({
    type: 'integer',
    description: 'All the ones that are not `DONE`, also the overdue ones',
  })
  pending!: number;

  @ApiProperty({
    type: 'integer',
    description:
      'The pending ones that were due before today. One that is due today is not overdue',
  })
  overdue!: number;

  @ApiProperty({ type: 'integer', description: 'The ones that are `DONE`' })
  completed!: number;
}

export class ProjectCountsResponseDto implements ProjectCounts {
  @ApiProperty({ type: 'integer' })
  total!: number;

  @ApiProperty({ type: 'integer' })
  planned!: number;

  @ApiProperty({ type: 'integer' })
  active!: number;

  @ApiProperty({ type: 'integer' })
  completed!: number;
}

export class DashboardResponseDto implements Dashboard {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-06-30',
    description: 'The current day in `timeZone`',
  })
  today!: string;

  @ApiProperty({ type: ProjectCountsResponseDto })
  projects!: ProjectCountsResponseDto;

  @ApiProperty({ type: TaskCountsResponseDto })
  tasks!: TaskCountsResponseDto;
}

export class DashboardProjectResponseDto implements DashboardProject {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ example: 'Website redesign' })
  name!: string;

  @ApiProperty({ enum: PROJECT_STATUSES })
  status!: ProjectStatus;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    example: '2026-06-30',
  })
  dueDate!: string | null;

  @ApiProperty({ type: TaskCountsResponseDto })
  tasks!: TaskCountsResponseDto;
}

export class DashboardProjectsPageResponseDto extends PageResponseDto(
  DashboardProjectResponseDto,
) {}
