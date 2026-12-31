import { ApiProperty } from '@nestjs/swagger';
import { EmailField } from './email.decorator.js';
import { IsWellFormedString } from './well-formed-string.decorator.js';

export class LoginDto {
  @EmailField()
  email!: string;

  // Without the policy: a password that breaks it is just a wrong one.
  @ApiProperty({ format: 'password', example: 'cielo verde montaña rio' })
  @IsWellFormedString()
  password!: string;
}
