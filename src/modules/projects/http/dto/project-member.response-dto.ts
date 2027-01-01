import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { ProjectMember } from '../../application/projects.types.js';
import {
  PROJECT_ROLES,
  type ProjectRole,
} from '../../domain/project-attributes.js';

export class ProjectMemberResponseDto implements ProjectMember {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  userId!: string;

  @ApiProperty({ example: 'Ana' })
  firstName!: string;

  @ApiProperty({ example: 'García' })
  lastName!: string;

  @ApiProperty({ format: 'email', example: 'ana.garcia@example.com' })
  email!: string;

  @ApiProperty({ enum: PROJECT_ROLES })
  role!: ProjectRole;

  @ApiProperty({ type: String, format: 'date-time' })
  joinedAt!: Date;
}

export class ProjectMembersPageResponseDto extends PageResponseDto(
  ProjectMemberResponseDto,
) {}
