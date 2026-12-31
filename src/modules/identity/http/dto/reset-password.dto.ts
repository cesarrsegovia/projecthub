import { ApiProperty } from '@nestjs/swagger';
import { IsWellFormedString } from '../../../../common/validation/index.js';
import { NewPasswordField } from './new-password.decorator.js';

export class ResetPasswordDto {
  // Without its format: a text that cannot be a token is just an invalid one.
  @ApiProperty({ description: 'The one in the fragment of the emailed link' })
  @IsWellFormedString()
  token!: string;

  @NewPasswordField()
  password!: string;
}
