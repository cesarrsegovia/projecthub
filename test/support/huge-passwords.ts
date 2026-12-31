import { vi } from 'vitest';

// Both take the longest to normalize, and fit in the limit of the body.
export const PATHOLOGICAL_PASSWORDS = [
  ['alternating', 'a' + '\u0301\u0316'.repeat(24_000)],
  ['grouped', 'a' + '\u0301'.repeat(24_000) + '\u0316'.repeat(24_000)],
] as const;

/** The longest text normalized while `action` runs, in UTF-16 units. */
export async function measureNormalized(
  action: () => Promise<unknown>,
): Promise<number> {
  const normalize = vi.spyOn(String.prototype, 'normalize');
  try {
    await action();
    const lengths = normalize.mock.contexts.map((text) => String(text).length);
    return Math.max(0, ...lengths);
  } finally {
    normalize.mockRestore();
  }
}
