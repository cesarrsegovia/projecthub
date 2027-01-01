import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { AccessibleProject } from '../../application/projects.types.js';
import {
  PROJECT_ACCESS_LEVELS,
  type ProjectAccessLevel,
} from '../../domain/project-access.js';
import {
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
  type ProjectStatus,
  type ProjectVisibility,
} from '../../domain/project-attributes.js';
import { DESCRIPTION_MAX_LENGTH } from './project-fields.decorators.js';

export class ProjectResponseDto implements AccessibleProject {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 100, example: 'Website redesign' })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: DESCRIPTION_MAX_LENGTH,
  })
  description!: string | null;

  @ApiProperty({ enum: PROJECT_VISIBILITIES })
  visibility!: ProjectVisibility;

  @ApiProperty({ enum: PROJECT_STATUSES })
  status!: ProjectStatus;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    example: '2026-03-01',
  })
  startDate!: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    example: '2026-06-30',
  })
  dueDate!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  archivedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;

  @ApiProperty({
    enum: PROJECT_ACCESS_LEVELS,
    description:
      'What the authenticated user can do in it. `FULL`: owners and admins of the organization. `READER`: only sees it, without participating',
  })
  access!: ProjectAccessLevel;
}

export class ProjectsPageResponseDto extends PageResponseDto(
  ProjectResponseDto,
) {}
