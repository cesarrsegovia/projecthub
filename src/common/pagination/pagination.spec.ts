import { describe, expect, it } from 'vitest';
import { createValidationPipe, ValidationException } from '../errors/index.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import { PageQueryDto, RankedPageQueryDto } from './page-query.dto.js';
import { paginate } from './page.js';

const AT = '2026-12-31T10:20:30.123456Z';
const ID = '018f0a2b-3c4d-7e8f-9a0b-1c2d3e4f5a6b';

function encode(text: string): string {
  return Buffer.from(text).toString('base64url');
}

const INVALID_CURSORS = [
  '',
  'x',
  '%%%',
  encode(''),
  encode(AT),
  encode(`_${ID}`),
  encode(`${AT}_`),
  encode(`${AT}_7`),
  encode(`${AT}_${ID}_${ID}`),
  encode(`2026-12-31T10:20:30.123Z_${ID}`),
  encode(`2026-12-31 10:20:30.123456+00_${ID}`),
  // Dates that PostgreSQL rejects.
  encode(`2026-02-30T10:20:30.123456Z_${ID}`),
  encode(`2026-13-01T10:20:30.123456Z_${ID}`),
  encode(`2026-12-31T24:00:00.000000Z_${ID}`),
  encode(`0000-01-01T00:00:00.000000Z_${ID}`),
  encode(`infinity_${ID}`),
  // The same bytes with something that decoding ignores.
  `${encode(`${AT}_${ID}`)}=`,
  ` ${encode(`${AT}_${ID}`)}`,
  JSON.stringify({ at: AT, id: ID }),
];

const RANKS = 4;

const INVALID_RANKED_CURSORS = [
  ...INVALID_CURSORS,
  // Of a listing without rank.
  encode(`${AT}_${ID}`),
  ...[
    '',
    '0',
    '5',
    '-1',
    '1.5',
    '01',
    '1e0',
    ' 1',
    'x',
    'NaN',
    '9'.repeat(30),
  ].map((rank) => encode(`${rank}_${AT}_${ID}`)),
  encode(`1_2026-02-30T10:20:30.123456Z_${ID}`),
  encode(`1_${AT}_7`),
  encode(`1_${AT}_${ID}_${ID}`),
  encode(`1_1_${AT}_${ID}`),
];

describe('Pagination', () => {
  describe('cursor', () => {
    it('keeps the microseconds and is only made of URL characters', () => {
      const cursor = encodeCursor({ at: AT, id: ID });
      expect(cursor).toMatch(/^[\w-]+$/);
      expect(decodeCursor(cursor)).toEqual({ at: AT, id: ID });
    });

    it.each(INVALID_CURSORS)('is not %j', (cursor) => {
      expect(decodeCursor(cursor)).toBeUndefined();
    });
  });

  describe('cursor with a rank', () => {
    it.each([1, RANKS])('keeps the rank %i', (rank) => {
      const cursor = encodeCursor({ rank, at: AT, id: ID });
      expect(cursor).toMatch(/^[\w-]+$/);
      expect(decodeCursor(cursor, RANKS)).toEqual({ rank, at: AT, id: ID });
      // Nor is it of a listing without rank.
      expect(decodeCursor(cursor)).toBeUndefined();
    });

    it.each(INVALID_RANKED_CURSORS)('is not %j', (cursor) => {
      expect(decodeCursor(cursor, RANKS)).toBeUndefined();
    });
  });

  describe('query', () => {
    const pipe = createValidationPipe();
    const parse = (query: object) =>
      pipe.transform(query, {
        type: 'query',
        metatype: PageQueryDto,
      }) as Promise<PageQueryDto>;

    it('has 50 rows and starts at the beginning by default', async () => {
      expect((await parse({})).toPageRequest()).toEqual({
        limit: 50,
        after: undefined,
      });
    });

    it('accepts a limit from 1 to 100 and a cursor', async () => {
      expect((await parse({ limit: '1' })).limit).toBe(1);
      const query = await parse({
        limit: '100',
        cursor: encodeCursor({ at: AT, id: ID }),
      });
      expect(query.toPageRequest()).toEqual({
        limit: 100,
        after: { at: AT, id: ID },
      });
    });

    it.each(['0', '101', '-1', '1.5', '', ' ', '0x10', '1e1', 'x', ['1', '2']])(
      'rejects the limit %j',
      async (limit) => {
        await expect(parse({ limit })).rejects.toBeInstanceOf(
          ValidationException,
        );
      },
    );

    it.each([...INVALID_CURSORS, ['a', 'b']])(
      'rejects the cursor %j',
      async (cursor) => {
        await expect(parse({ cursor })).rejects.toBeInstanceOf(
          ValidationException,
        );
      },
    );
  });

  describe('query with a rank', () => {
    class RankedQueryDto extends RankedPageQueryDto(RANKS) {}
    const parse = (query: object) =>
      createValidationPipe().transform(query, {
        type: 'query',
        metatype: RankedQueryDto,
      }) as Promise<RankedQueryDto>;

    it('has the same limit and its own cursor', async () => {
      expect((await parse({})).toPageRequest()).toEqual({
        limit: 50,
        after: undefined,
      });
      const after = { rank: 2, at: AT, id: ID };
      const query = await parse({ limit: '7', cursor: encodeCursor(after) });
      expect(query.toPageRequest()).toEqual({ limit: 7, after });
      await expect(parse({ limit: '101' })).rejects.toBeInstanceOf(
        ValidationException,
      );
    });

    it.each([...INVALID_RANKED_CURSORS, ['a', 'b']])(
      'rejects the cursor %j',
      async (cursor) => {
        await expect(parse({ cursor })).rejects.toBeInstanceOf(
          ValidationException,
        );
      },
    );
  });

  it.each([
    [undefined, 1],
    ['"rank"', undefined],
  ])(
    'fails with rank column %s and a cursor of rank %s',
    (rankColumn, rank) => {
      expect(() =>
        paginate({
          ...(rankColumn === undefined ? {} : { rankColumn }),
          dateColumn: '"created_at"',
          idColumn: '"id"',
          direction: 'ASC',
          page: { limit: 1, after: { rank, at: AT, id: ID } },
          parameters: [],
        }),
      ).toThrow('The cursor is not of this listing');
    },
  );

  describe('page', () => {
    const rows = [1, 2, 3].map((value) => ({
      value,
      positionAt: AT,
      positionId: ID.replace(/.$/, String(value)),
    }));

    const toPage = (limit: number, received = rows) =>
      paginate({
        dateColumn: '"created_at"',
        idColumn: '"id"',
        direction: 'ASC',
        page: { limit },
        parameters: [],
      }).toPage(received);

    it('has the cursor of its last row if there are more', () => {
      expect(toPage(2)).toEqual({
        items: [{ value: 1 }, { value: 2 }],
        nextCursor: encodeCursor({ at: AT, id: ID.replace(/.$/, '2') }),
      });
    });

    it('has no cursor if it is the last one', () => {
      expect(toPage(3).nextCursor).toBeNull();
      expect(toPage(3, [])).toEqual({ items: [], nextCursor: null });
    });
  });
});
