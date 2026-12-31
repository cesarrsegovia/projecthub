import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { PendingInvitation } from '../../application/invitations/invitations.types.js';
import {
  INVITATION_ROLES,
  type InvitationRole,
} from '../../domain/invitation-role.js';

export class InvitationResponseDto implements PendingInvitation {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({ format: 'email', example: 'ana.garcia@example.com' })
  email!: string;

  @ApiProperty({ enum: INVITATION_ROLES })
  role!: InvitationRole;

  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  invitedByUserId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: Date;

  @ApiProperty({
    description: 'If it has expired, it can still be resent or revoked',
  })
  expired!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class InvitationsPageResponseDto extends PageResponseDto(
  InvitationResponseDto,
) {}
