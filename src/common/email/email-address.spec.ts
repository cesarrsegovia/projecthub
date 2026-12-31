import { describe, expect, it } from 'vitest';
import { isDeliverableEmail } from './email-address.js';

// 254 characters, the longest address that SMTP accepts.
const LONGEST = `${'a'.repeat(64)}@${`${'b'.repeat(60)}.`.repeat(3)}c.test`;

describe('isDeliverableEmail', () => {
  it.each(['ana@example.test', "o'neil+tag@sub.example.test", LONGEST])(
    'accepts %s',
    (address) => {
      expect(isDeliverableEmail(address)).toBe(true);
    },
  );

  it.each([
    '"ana"@example.test',
    'ana,eva@example.test',
    'ana;eva@example.test',
    '<ana@example.test>',
    'ana @example.test',
    'ana@example.test\n',
    'aña@example.test',
    'ana\uD800@example.test',
    `a${LONGEST}`,
    'ana',
    '',
    7,
    undefined,
  ])('rejects %j', (value) => {
    expect(isDeliverableEmail(value)).toBe(false);
  });
});
