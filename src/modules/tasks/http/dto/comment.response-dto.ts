import { ApiProperty } from '@nestjs/swagger';
import { PageResponseDto } from '../../../../common/pagination/index.js';
import type { CommentDetails } from '../../application/comments/comments.types.js';
import { CONTENT_MAX_LENGTH } from './comment.dto.js';
import { PersonResponseDto } from './task.response-dto.js';

const ID_EXAMPLE = '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b';

export class CommentResponseDto implements CommentDetails {
  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  id!: string;

  @ApiProperty({ format: 'uuid', example: ID_EXAMPLE })
  taskId!: string;

  @ApiProperty({
    type: PersonResponseDto,
    description: 'Also if they are no longer a member',
  })
  author!: PersonResponseDto;

  @ApiProperty({ minLength: 1, maxLength: CONTENT_MAX_LENGTH })
  content!: string;

  @ApiProperty({ description: 'Whether its content was changed' })
  isEdited!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class CommentsPageResponseDto extends PageResponseDto(
  CommentResponseDto,
) {}
