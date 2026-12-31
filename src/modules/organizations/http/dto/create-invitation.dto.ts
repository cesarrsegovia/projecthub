import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { EmailField } from '../../../../common/validation/index.js';
import {
  INVITATION_ROLES,
  type InvitationRole,
} from '../../domain/invitation-role.js';

export class CreateInvitationDto {
  @EmailField()
  email!: string;

  @ApiProperty({ enum: INVITATION_ROLES })
  @IsIn(INVITATION_ROLES)
  role!: InvitationRole;
}
