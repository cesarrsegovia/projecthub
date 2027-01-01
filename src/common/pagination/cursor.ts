import { isUUID } from 'class-validator';

/** Date and id of a row. Together they sort the rows without ties. */
export interface PagePosition {
  /** What sorts before the date, from 1, in the listings that have it. */
  readonly rank?: number | undefined;
  /** In UTC and with microseconds: `2026-12-31T10:20:30.123456Z`. */
  readonly at: string;
  readonly id: string;
}

const SEPARATOR = '_';
const DATE_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})\d{3}Z$/;

// PostgreSQL fails with a date that does not exist, like February 30, and with
// the year 0, which JavaScript accepts.
function isStorableDate(text: string): boolean {
  const milliseconds = DATE_PATTERN.exec(text)?.[1];
  if (milliseconds === undefined || milliseconds.startsWith('0000')) {
    return false;
  }
  const date = new Date(`${milliseconds}Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString() === `${milliseconds}Z`
  );
}

function isRank(rank: number | undefined, ranks: number | undefined): boolean {
  return (
    rank === undefined ||
    ranks === undefined ||
    (Number.isInteger(rank) && rank >= 1 && rank <= ranks)
  );
}

export function encodeCursor({ rank, at, id }: PagePosition): string {
  const parts = rank === undefined ? [at, id] : [rank, at, id];
  return Buffer.from(parts.join(SEPARATOR)).toString('base64url');
}

/**
 * Returns `undefined` if `encodeCursor()` could not have created it for this
 * listing: with a rank from 1 to `ranks`, or without rank if it has none.
 */
export function decodeCursor(
  cursor: string,
  ranks?: number,
): PagePosition | undefined {
  const parts = Buffer.from(cursor, 'base64url').toString().split(SEPARATOR);
  const rank = ranks === undefined ? undefined : Number(parts.shift());
  const [at = '', id = '', ...rest] = parts;
  const position = rank === undefined ? { at, id } : { rank, at, id };
  // Decoding ignores what is not base64url: only the exact text is accepted.
  return rest.length === 0 &&
    isRank(rank, ranks) &&
    isStorableDate(at) &&
    isUUID(id, 'loose') &&
    encodeCursor(position) === cursor
    ? position
    : undefined;
}
