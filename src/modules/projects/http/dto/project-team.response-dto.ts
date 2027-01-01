import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { ProjectTeam } from '../../application/projects.types.js';

export class ProjectTeamResponseDto implements ProjectTeam {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 100, example: 'Backend' })
  name!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'An archived team does not give access to the project',
  })
  archivedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  assignedAt!: Date;
}

export class ProjectTeamsPageResponseDto extends PageResponseDto(
  ProjectTeamResponseDto,
) {}
