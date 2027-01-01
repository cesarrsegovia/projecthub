import { applyDecorators, type Type } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { buildMessage, IsInt, Max, Min, ValidateBy } from 'class-validator';
import { CanBeLeftOut } from '../validation/index.js';
import { decodeCursor } from './cursor.js';
import type { PageRequest } from './page.js';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

/** `ranks` as `decodeCursor()` receives it. */
function CursorField(ranks?: number): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      description: 'The `nextCursor` of the previous page',
    }),
    CanBeLeftOut(),
    IsCursor(ranks),
  );
}

function IsCursor(ranks?: number): PropertyDecorator {
  return ValidateBy({
    name: 'isCursor',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && decodeCursor(value, ranks) !== undefined,
      defaultMessage: buildMessage(
        (prefix) => `${prefix}$property must be the nextCursor of a page`,
      ),
    },
  });
}

class LimitQueryDto {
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
}

/** The query of every listing, except the ones that sort by a rank. */
export class PageQueryDto extends LimitQueryDto {
  @CursorField()
  cursor?: string;

  toPageRequest(): PageRequest {
    return {
      limit: this.limit,
      after: this.cursor === undefined ? undefined : decodeCursor(this.cursor),
    };
  }
}

/**
 * The query of a listing that uses `rankColumn`, whose values go from 1 to
 * `ranks`: `class ListTasksQueryDto extends RankedPageQueryDto(4) {}`. It
 * rejects the cursors without a rank, or with one greater than `ranks`, and the
 * listings without ranks reject its own. The cursor of another listing with
 * ranks is accepted if its rank fits: the page starts at a position that means
 * nothing here, but it only has rows that the listing would show anyway.
 */
export function RankedPageQueryDto(ranks: number): Type<PageQueryDto> {
  class RankedPageQuery extends LimitQueryDto implements PageQueryDto {
    @CursorField(ranks)
    cursor?: string;

    toPageRequest(): PageRequest {
      return {
        limit: this.limit,
        after:
          this.cursor === undefined
            ? undefined
            : decodeCursor(this.cursor, ranks),
      };
    }
  }
  return RankedPageQuery;
}
