import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
  PROJECT_ROLES,
  type ProjectRole,
} from '../../domain/project-attributes.js';

export class ProjectMemberDto {
  @ApiProperty({
    enum: PROJECT_ROLES,
    description: 'Only owners and admins of the organization can name a `LEAD`',
  })
  @IsIn(PROJECT_ROLES)
  role!: ProjectRole;
}
