import { ApiProperty } from '@nestjs/swagger';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../../../../common/access/index.js';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { Member } from '../../application/members/members.types.js';

export class MemberResponseDto implements Member {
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

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  role!: OrganizationRole;

  @ApiProperty({ type: String, format: 'date-time' })
  joinedAt!: Date;
}

export class MembersPageResponseDto extends PageResponseDto(
  MemberResponseDto,
) {}
