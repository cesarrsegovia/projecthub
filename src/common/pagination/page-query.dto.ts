import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  buildMessage,
  IsInt,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { decodeCursor } from './cursor.js';
import type { PageRequest } from './page.js';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

function IsCursor(): PropertyDecorator {
  return ValidateBy({
    name: 'isCursor',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && decodeCursor(value) !== undefined,
      defaultMessage: buildMessage(
        (prefix) => `${prefix}$property must be the nextCursor of a page`,
      ),
    },
  });
}

/** The query of every listing. */
export class PageQueryDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_PAGE_LIMIT,
    default: DEFAULT_PAGE_LIMIT,
  })
  // Only digits: `Number()` would also accept an empty text or `0x10`.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit: number = DEFAULT_PAGE_LIMIT;

  @ApiPropertyOptional({
    description: 'The `nextCursor` of the previous page',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsCursor()
  cursor?: string;

  toPageRequest(): PageRequest {
    return {
      limit: this.limit,
      after: this.cursor === undefined ? undefined : decodeCursor(this.cursor),
    };
  }
}
