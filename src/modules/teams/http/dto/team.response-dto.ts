import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { TeamView } from '../../application/teams.types.js';
import { DESCRIPTION_MAX_LENGTH } from './team-description.decorator.js';

export class TeamResponseDto implements TeamView {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 100, example: 'Backend' })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: DESCRIPTION_MAX_LENGTH,
  })
  description!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  archivedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class TeamsPageResponseDto extends PageResponseDto(TeamResponseDto) {}
