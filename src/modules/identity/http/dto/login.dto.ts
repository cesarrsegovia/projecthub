import { ApiProperty } from '@nestjs/swagger';
import {
  EmailField,
  IsWellFormedString,
} from '../../../../common/validation/index.js';

export class LoginDto {
  @EmailField()
  email!: string;

  // Without the policy: a password that breaks it is just a wrong one.
  @ApiProperty({ format: 'password', example: 'cielo verde montaña rio' })
  @IsWellFormedString()
  password!: string;
}
