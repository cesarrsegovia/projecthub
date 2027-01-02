import { describe, expect, it } from 'vitest';
import { createAnonymousEmail } from './anonymous-user.js';

describe('createAnonymousEmail', () => {
  it('returns a different address of a domain that cannot exist each time', () => {
    const emails = Array.from({ length: 50 }, createAnonymousEmail);
    expect(new Set(emails).size).toBe(50);
    for (const email of emails) {
      expect(email).toMatch(/^deleted-[0-9a-f-]{36}@deleted\.invalid$/);
    }
  });
});
