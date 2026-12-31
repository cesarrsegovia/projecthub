import { isUUID } from 'class-validator';

/** Date and id of a row. Together they sort the rows without ties. */
export interface PagePosition {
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

export function encodeCursor({ at, id }: PagePosition): string {
  return Buffer.from(`${at}${SEPARATOR}${id}`).toString('base64url');
}

/** Returns `undefined` if `encodeCursor()` could not have created it. */
export function decodeCursor(cursor: string): PagePosition | undefined {
  const [at = '', id = '', ...rest] = Buffer.from(cursor, 'base64url')
    .toString()
    .split(SEPARATOR);
  const position = { at, id };
  // Decoding ignores what is not base64url: only the exact text is accepted.
  return rest.length === 0 &&
    isStorableDate(at) &&
    isUUID(id, 'loose') &&
    encodeCursor(position) === cursor
    ? position
    : undefined;
}
