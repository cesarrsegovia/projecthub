import { ApiProperty } from '@nestjs/swagger';
import type { UserProfile } from '../../application/identity.types.js';

export class UserProfileResponseDto implements UserProfile {
  @ApiProperty({
    format: 'uuid',
    example: '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b',
  })
  id!: string;

  @ApiProperty({
    format: 'email',
    example: 'ana.garcia@example.com',
  })
  email!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 100,
    example: 'Ana',
  })
  firstName!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 100,
    example: 'García',
  })
  lastName!: string;
}
