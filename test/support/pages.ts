import type { Page } from '../../src/common/pagination/index.js';

const MAX_PAGES = 20;

/**
 * Follows `nextCursor` to the last page and returns the items of each one.
 * `list` receives the query: `?limit=2&cursor=...`. Starts after `cursor`, or
 * from the first page.
 */
export async function listPages<T>(
  list: (query: string) => Promise<Page<T>>,
  limit: number,
  cursor: string | null = null,
): Promise<T[][]> {
  const pages: T[][] = [];
  let next = cursor;
  do {
    if (pages.length === MAX_PAGES) {
      throw new Error(`The listing does not end after ${MAX_PAGES} pages`);
    }
    const { items, nextCursor } = await list(
      `?limit=${limit}${next === null ? '' : `&cursor=${next}`}`,
    );
    pages.push(items);
    next = nextCursor;
  } while (next !== null);
  return pages;
}
