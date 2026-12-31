import { describe, expect, it } from 'vitest';
import { addRandomSuffix, createSlug } from './organization-slug.js';

describe('Organization slug', () => {
  it.each([
    ['Acme', 'acme'],
    ['Peña & Núñez, S.A.', 'pena-nunez-s-a'],
    ['Pen\u0303a', 'pena'],
    ['  --Acme__2026!! ', 'acme-2026'],
    ['İstanbul', 'istanbul'],
    ['ﬁnanzas ﬂex', 'finanzas-flex'],
    ['Ａｃｍｅ　２０２６', 'acme-2026'],
    ['Acme™', 'acmetm'],
    ['Straße', 'stra-e'],
    ['Acme 株式会社', 'acme'],
    ['株式会社', 'org'],
    ['Компания', 'org'],
    ['!!! ???', 'org'],
    ['٣٤', 'org'],
  ])('of %j is %j', (name, slug) => {
    expect(createSlug(name)).toBe(slug);
  });

  it('has up to 50 characters and does not end with a hyphen', () => {
    expect(createSlug('a'.repeat(50))).toBe('a'.repeat(50));
    expect(createSlug('a'.repeat(100))).toBe('a'.repeat(50));
    expect(createSlug(`${'a'.repeat(49)} b`)).toBe('a'.repeat(49));
  });

  it('gets a random suffix without exceeding the maximum', () => {
    const suffixed = addRandomSuffix('acme');
    expect(suffixed).toMatch(/^acme-[a-z0-9]{6}$/);
    expect(addRandomSuffix('acme')).not.toBe(suffixed);

    expect(addRandomSuffix('a'.repeat(50))).toMatch(/^a{43}-[a-z0-9]{6}$/);
    expect(addRandomSuffix(`${'a'.repeat(42)}-${'b'.repeat(7)}`)).toMatch(
      /^a{42}-[a-z0-9]{6}$/,
    );
  });
});
