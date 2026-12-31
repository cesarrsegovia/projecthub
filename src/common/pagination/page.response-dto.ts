import type { Type } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import type { Page } from './page.js';

/**
 * The response of a listing, for Swagger:
 * `class MembersPageResponseDto extends PageResponseDto(MemberResponseDto) {}`.
 */
export function PageResponseDto<T>(itemType: Type<T>): Type<Page<T>> {
  class PageResponse implements Page<T> {
    @ApiProperty({ type: [itemType] })
    items!: T[];

    @ApiProperty({
      type: String,
      nullable: true,
      description: 'The `cursor` of the next page; `null` in the last one',
    })
    nextCursor!: string | null;
  }
  return PageResponse;
}
