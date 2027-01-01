import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { TeamMember } from '../../application/teams.types.js';

export class TeamMemberResponseDto implements TeamMember {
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

  @ApiProperty()
  isLead!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  joinedAt!: Date;
}

export class TeamMembersPageResponseDto extends PageResponseDto(
  TeamMemberResponseDto,
) {}
