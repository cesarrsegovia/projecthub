import { randomInt } from 'node:crypto';

export const SLUG_MAX_LENGTH = 50;
const FALLBACK_SLUG = 'org';
const SUFFIX_LENGTH = 6;
const SUFFIX_CHARACTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function truncate(slug: string, maxLength: number): string {
  return slug.slice(0, maxLength).replace(/-$/, '');
}

export function createSlug(name: string): string {
  const slug = name
    // Splits each accent from its letter, to remove only the accent, and turns
    // ligatures and full-width letters into plain ones.
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '');
  return truncate(slug, SLUG_MAX_LENGTH) || FALLBACK_SLUG;
}

/** For a slug that is taken. The result does not exceed the maximum either. */
export function addRandomSuffix(slug: string): string {
  const suffix = Array.from(
    { length: SUFFIX_LENGTH },
    () => SUFFIX_CHARACTERS[randomInt(SUFFIX_CHARACTERS.length)],
  ).join('');
  return `${truncate(slug, SLUG_MAX_LENGTH - SUFFIX_LENGTH - 1)}-${suffix}`;
}
