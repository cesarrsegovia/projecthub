import { describe, expect, it, vi } from 'vitest';
import { COMMON_PASSWORDS } from './common-passwords.js';
import {
  commonViolation,
  findPasswordViolations,
  lengthViolation,
  normalizePassword,
  personalDataViolation,
  repeatedBlockViolation,
} from './password-policy.js';

const OWNER = {
  email: 'ana.garcia@example.com',
  firstName: 'Ana',
  lastName: 'García',
};

function check(password: string, owner = OWNER): string[] {
  return findPasswordViolations(password, owner);
}

describe('Password policy', () => {
  it('has at least 100 common passwords that the minimum length does not reject', () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(100);
    for (const password of COMMON_PASSWORDS) {
      expect(check(password)).toContain(commonViolation());
    }
  });

  it.each([
    ['14 characters', 'sol-verde-9-xy', false],
    ['15 characters', 'sol-verde-9-xyz', true],
    ['128 characters', 'sol verde '.repeat(12) + 'mar azul', true],
    ['129 characters', 'sol verde '.repeat(12) + 'mar azul!', false],
    ['15 characters, counting the outer spaces', '  sol-verde-9  ', true],
    ['15 emojis (30 UTF-16 units)', '😀😁😂🤣😃😄😅😆😉😊😋😎😍😘🥰', true],
    ['14 emojis (28 UTF-16 units)', '😀😁😂🤣😃😄😅😆😉😊😋😎😍😘', false],
    ['14 characters after NFC (15 before)', 'sol-verde-9-xe\u0301', false],
  ])('measures %s', (_case, password, valid) => {
    expect(check(password)).toEqual(valid ? [] : [lengthViolation()]);
  });

  // Each of these characters takes 6 UTF-16 units decomposed: the maximum.
  it.each([
    [128, [repeatedBlockViolation()]],
    [129, [lengthViolation()]],
  ])('measures %i decomposed characters after NFC', (length, expected) => {
    const password = '\u{16D6A}'.repeat(length).normalize('NFD');
    expect(password).toHaveLength(length * 6);
    expect(check(password)).toEqual(expected);
  });

  it.each([
    ['alternating', 'a' + '\u0301\u0316'.repeat(24_000)],
    ['grouped', 'a' + '\u0301'.repeat(24_000) + '\u0316'.repeat(24_000)],
  ])('never normalizes a huge password with %s marks', (_case, password) => {
    const normalize = vi.spyOn(String.prototype, 'normalize');
    const violations = check(password);
    const normalized = normalizePassword(password);
    const calls = normalize.mock.calls.length;
    normalize.mockRestore();

    expect(calls).toBe(0);
    expect(violations).toEqual([lengthViolation()]);
    expect(normalized === password).toBe(true);
  });

  it('has no composition rules', () => {
    expect(check('solamenteminusculas')).toEqual([]);
  });

  it('rejects a common password in any case, without quoting it', () => {
    expect(check('CorrectHorseBatteryStaple')).toEqual([commonViolation()]);
  });

  it.each([
    ['aAaAaAaAaAaAaAa', true],
    ['xYxYxYxYxYxYxYxY', true],
    ['x7Kx7kx7kx7kx7k', true],
    ['x7k9X7K9x7k9x7k9', true],
    ['x7k9x7k9x7k9x7k', true],
    ['x7k9qx7k9qx7k9q', false],
  ])('checks the repetition of a block in %s', (password, rejected) => {
    expect(check(password)).toEqual(rejected ? [repeatedBlockViolation()] : []);
  });

  it.each([
    ['ProjectHub-mar9x', true], // Leaves 6.
    ['ProjectHub-mar9xy', true], // Leaves 7.
    ['ProjectHub-mar9xyz', false], // Leaves 8.
    ['ANA.garcia-mar9xy', true],
    ['mar-GARCÍA-ana-9', true],
    ['mar-GARCI\u0301A-ana-9', true],
    ['projecthubPROJECTHUB9x7k2m', true],
  ])(
    'checks what is left without personal data in %s',
    (password, rejected) => {
      expect(check(password)).toEqual(
        rejected ? [personalDataViolation()] : [],
      );
    },
  );

  it('ignores personal data of fewer than 3 characters', () => {
    const owner = { email: 'ab@example.com', firstName: 'Li', lastName: 'Wu' };
    expect(check('li-wu-ab-li-wu-ab', owner)).toEqual([]);
  });

  it('names the requested field in every policy violation', () => {
    expect(findPasswordViolations('short', OWNER, 'newPassword')).toEqual([
      lengthViolation('newPassword'),
    ]);
    expect(
      findPasswordViolations('CorrectHorseBatteryStaple', OWNER, 'newPassword'),
    ).toEqual([commonViolation('newPassword')]);
    expect(
      findPasswordViolations('x7k9x7k9x7k9x7k9', OWNER, 'newPassword'),
    ).toEqual([repeatedBlockViolation('newPassword')]);
    expect(
      findPasswordViolations('ProjectHub-García-9', OWNER, 'newPassword'),
    ).toEqual([personalDataViolation('newPassword')]);
  });
});
