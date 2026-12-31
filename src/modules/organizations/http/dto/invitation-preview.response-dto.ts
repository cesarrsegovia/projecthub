import { ApiProperty } from '@nestjs/swagger';
import type { InvitationPreview } from '../../application/invitations/invitations.types.js';
import {
  INVITATION_ROLES,
  type InvitationRole,
} from '../../domain/invitation-role.js';

export class InvitationPreviewResponseDto implements InvitationPreview {
  @ApiProperty({ example: 'Acme' })
  organizationName!: string;

  @ApiProperty({ example: 'Ana García' })
  inviterName!: string;

  @ApiProperty({ enum: INVITATION_ROLES })
  role!: InvitationRole;

  @ApiProperty({
    format: 'email',
    example: 'eva.lopez@example.com',
    description: 'Only the account with this email can answer',
  })
  email!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: Date;
}
