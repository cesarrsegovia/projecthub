import { encodeCursor, type PagePosition } from './cursor.js';

export interface PageRequest {
  readonly limit: number;
  /** The last row of the previous page. Without it, the first page. */
  readonly after?: PagePosition | undefined;
}

export interface Page<T> {
  readonly items: T[];
  /** `null` in the last page. */
  readonly nextCursor: string | null;
}

/** What `positionColumns` adds to each row. */
export interface PositionedRow {
  /** Only with `rankColumn`. */
  readonly positionRank?: number;
  readonly positionAt: string;
  readonly positionId: string;
}

export interface PaginationOptions {
  /**
   * Sorts before the date, and in the same direction. An integer from 1, never
   * null. The listing receives its page from `RankedPageQueryDto()`.
   */
  readonly rankColumn?: string;
  /** As the query names them: `o."created_at"`. Never a value of the request. */
  readonly dateColumn: string;
  readonly idColumn: string;
  readonly direction: 'ASC' | 'DESC';
  readonly page: PageRequest;
  /** The other parameters of the query, from `$1`. */
  readonly parameters: readonly unknown[];
}

export interface Pagination {
  /** For the end of the `SELECT`. */
  readonly positionColumns: string;
  /**
   * The last condition of the `WHERE`, `ORDER BY` and `LIMIT`, so that none of
   * them can be left out. Nothing goes after it.
   */
  readonly conditionOrderAndLimit: string;
  /** The ones received plus its own: all the ones of the query. */
  readonly parameters: unknown[];
  readonly toPage: <Row extends PositionedRow>(
    rows: readonly Row[],
  ) => Page<Omit<Row, keyof PositionedRow>>;
}

/**
 * Everything that a listing needs to go through the pages, for the same columns
 * and direction. The listing always filters by its organization or user:
 *
 *     const pagination = paginate({ ..., parameters: [userId] });
 *     const rows = await dataSource.query(
 *       `SELECT o."name", ${pagination.positionColumns}
 *        FROM "organizations" o
 *        WHERE o."user_id" = $1 AND ${pagination.conditionOrderAndLimit}`,
 *       pagination.parameters,
 *     );
 *     return pagination.toPage(rows);
 */
export function paginate({
  rankColumn,
  dateColumn,
  idColumn,
  direction,
  page: { limit, after },
  parameters: ownParameters,
}: PaginationOptions): Pagination {
  const parameters = [...ownParameters];
  const addParameter = (value: unknown) => `$${parameters.push(value)}`;

  if (
    after !== undefined &&
    (after.rank === undefined) === (rankColumn !== undefined)
  ) {
    throw new Error('The cursor is not of this listing');
  }

  const comparison = direction === 'ASC' ? '>' : '<';
  const condition =
    after === undefined
      ? 'TRUE'
      : rankColumn === undefined
        ? `(${dateColumn}, ${idColumn}) ${comparison} (${addParameter(after.at)}::timestamptz, ${addParameter(after.id)}::uuid)`
        : `(${rankColumn}, ${dateColumn}, ${idColumn}) ${comparison} (${addParameter(after.rank)}::integer, ${addParameter(after.at)}::timestamptz, ${addParameter(after.id)}::uuid)`;
  // One more row than the page tells whether there is another page.
  const rowLimit = addParameter(limit + 1);

  return {
    // As a text, because a JavaScript `Date` loses the microseconds.
    positionColumns: `${rankColumn === undefined ? '' : `${rankColumn} AS "positionRank", `}to_char(${dateColumn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "positionAt", ${idColumn} AS "positionId"`,
    conditionOrderAndLimit: `${condition}
       ORDER BY ${rankColumn === undefined ? '' : `${rankColumn} ${direction}, `}${dateColumn} ${direction}, ${idColumn} ${direction}
       LIMIT ${rowLimit}`,
    parameters,
    toPage: (rows) => createPage(rows, limit),
  };
}

function createPage<Row extends PositionedRow>(
  rows: readonly Row[],
  limit: number,
): Page<Omit<Row, keyof PositionedRow>> {
  const pageRows = rows.slice(0, limit);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(
      ({
        positionRank: _positionRank,
        positionAt: _positionAt,
        positionId: _positionId,
        ...item
      }) => item,
    ),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeCursor({
            rank: last.positionRank,
            at: last.positionAt,
            id: last.positionId,
          })
        : null,
  };
}
