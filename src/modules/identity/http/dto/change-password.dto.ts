import { ApiProperty } from '@nestjs/swagger';
import { NewPasswordField } from './new-password.decorator.js';
import { IsWellFormedString } from './well-formed-string.decorator.js';

export class ChangePasswordDto {
  // Without the policy: a password that breaks it is just a wrong one.
  @ApiProperty({ format: 'password', example: 'cielo verde montaña rio' })
  @IsWellFormedString()
  currentPassword!: string;

  @NewPasswordField()
  newPassword!: string;
}
