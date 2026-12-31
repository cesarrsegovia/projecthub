import { describe, expect, it } from 'vitest';
import {
  generateSecretToken,
  hashSecretToken,
  isSecretToken,
} from './index.js';

describe('Secret tokens', () => {
  it('generates unique 256-bit base64url tokens without padding', () => {
    const first = generateSecretToken();
    const second = generateSecretToken();

    expect(first).toHaveLength(43);
    expect(second).toHaveLength(43);
    expect(first).not.toBe(second);
    expect(isSecretToken(first)).toBe(true);
    expect(isSecretToken(second)).toBe(true);
    expect(Buffer.from(first, 'base64url')).toHaveLength(32);
  });

  it('hashes tokens deterministically with SHA-256 in lowercase hex', () => {
    const token = generateSecretToken();
    const hash = hashSecretToken(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecretToken(token)).toBe(hash);
    const lastCharacter = token.endsWith('A') ? 'B' : 'A';
    const altered = `${token.slice(0, -1)}${lastCharacter}`;
    expect(hashSecretToken(altered)).not.toBe(hash);
  });

  it.each([
    ['a'.repeat(43), true],
    ['AZaz09_-'.repeat(5) + 'abc', true],
    ['', false],
    ['a'.repeat(42), false],
    ['a'.repeat(44), false],
    ['a'.repeat(42) + '=', false],
    ['a'.repeat(42) + '+', false],
    ['a'.repeat(42) + '/', false],
    ['a'.repeat(42) + ' ', false],
    ['a'.repeat(42) + '\0', false],
    ['a'.repeat(42) + 'ñ', false],
  ])('validates token format for %j -> %s', (candidate, valid) => {
    expect(isSecretToken(candidate)).toBe(valid);
  });
});
