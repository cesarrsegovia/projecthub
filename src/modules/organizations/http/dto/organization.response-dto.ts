import { ApiProperty } from '@nestjs/swagger';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from '../../../../common/access/index.js';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { MemberOrganization } from '../../application/organizations.types.js';

export class OrganizationResponseDto implements MemberOrganization {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 100, example: 'Acme' })
  name!: string;

  @ApiProperty({ example: 'acme' })
  slug!: string;

  @ApiProperty({
    enum: ORGANIZATION_ROLES,
    description: 'The role of the authenticated user',
  })
  role!: OrganizationRole;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  archivedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class OrganizationsPageResponseDto extends PageResponseDto(
  OrganizationResponseDto,
) {}
