import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import {
  CodePointLength,
  IsWellFormedString,
} from '../../../../common/validation/index.js';

export const CONTENT_MAX_LENGTH = 5_000;

/** To create a comment and to change it. It is saved as it is sent. */
export class CommentDto {
  @ApiProperty({
    minLength: 1,
    maxLength: CONTENT_MAX_LENGTH,
    description: 'It cannot be only spaces',
    example: 'Looks good.\nOnly the title is missing.',
  })
  @CodePointLength(1, CONTENT_MAX_LENGTH)
  @IsWellFormedString()
  @Matches(/\S/u, { message: '$property must not be only spaces' })
  content!: string;
}
