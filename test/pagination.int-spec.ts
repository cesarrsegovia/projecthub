import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.setup.js';
import { decodeCursor } from '../src/common/pagination/cursor.js';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../src/common/pagination/index.js';
import { useTestEnv } from './support/test-env.js';

type Direction = 'ASC' | 'DESC';

// In order. A `Date` would see the ones of 2026 as the same, and C and D only
// differ in the id. The one of another owner is in the middle.
const ROWS = `(VALUES
  ('mine', 'A', '00000000-0000-4000-8000-000000000009'::uuid, '2025-12-31T23:59:59.999999Z'::timestamptz),
  ('mine', 'B', '00000000-0000-4000-8000-000000000008'::uuid, '2026-01-01T00:00:00.000001Z'::timestamptz),
  ('mine', 'C', '00000000-0000-4000-8000-000000000001'::uuid, '2026-01-01T00:00:00.000002Z'::timestamptz),
  ('other', 'X', '00000000-0000-4000-8000-000000000002'::uuid, '2026-01-01T00:00:00.000002Z'::timestamptz),
  ('mine', 'D', '00000000-0000-4000-8000-000000000003'::uuid, '2026-01-01T00:00:00.000002Z'::timestamptz),
  ('mine', 'E', '00000000-0000-4000-8000-000000000000'::uuid, '2026-01-01T00:00:00.000003Z'::timestamptz)
) AS r("owner", "name", "id", "at")`;

describe('Pagination against PostgreSQL', () => {
  // The position does not depend on the time zone of the connection.
  useTestEnv({ PGOPTIONS: '-c TimeZone=America/Argentina/Buenos_Aires' });

  let app: INestApplication;

  beforeEach(async () => {
    app = await createApp();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  async function list(
    direction: Direction,
    page: PageRequest,
  ): Promise<Page<{ name: string }>> {
    const pagination = paginate({
      dateColumn: 'r."at"',
      idColumn: 'r."id"',
      direction,
      page,
      parameters: ['mine'],
    });
    const rows = await app
      .get(DataSource)
      .query<Array<{ name: string } & PositionedRow>>(
        `SELECT r."name", ${pagination.positionColumns} FROM ${ROWS} WHERE r."owner" = $1 AND ${pagination.conditionOrderAndLimit}`,
        pagination.parameters,
      );
    return pagination.toPage(rows);
  }

  /** The names in each page. */
  async function listPages(
    direction: Direction,
    limit: number,
  ): Promise<string[]> {
    const pages: string[] = [];
    let page: PageRequest = { limit };
    for (;;) {
      const { items, nextCursor } = await list(direction, page);
      pages.push(items.map(({ name }) => name).join(''));
      if (nextCursor === null || pages.length > 10) {
        return pages;
      }
      page = { limit, after: decodeCursor(nextCursor) };
    }
  }

  it.each([
    ['ASC', 1, ['A', 'B', 'C', 'D', 'E']],
    ['ASC', 2, ['AB', 'CD', 'E']],
    ['ASC', 3, ['ABC', 'DE']],
    ['ASC', 5, ['ABCDE']],
    ['DESC', 1, ['E', 'D', 'C', 'B', 'A']],
    ['DESC', 2, ['ED', 'CB', 'A']],
    ['DESC', 3, ['EDC', 'BA']],
    ['DESC', 5, ['EDCBA']],
  ] as const)(
    '%s in pages of %i neither repeats nor skips',
    async (direction, limit, pages) => {
      expect(await listPages(direction, limit)).toEqual(pages);
    },
  );

  it('is empty after the last row', async () => {
    const after = {
      at: '2026-01-01T00:00:00.000003Z',
      id: '00000000-0000-4000-8000-000000000000',
    };
    expect(await list('ASC', { limit: 2, after })).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
