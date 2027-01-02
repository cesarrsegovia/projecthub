import { describe, expect, it } from 'vitest';
import {
  canDeleteAccount,
  decideDepartureOutcome,
} from './departure-outcome.js';

describe('decideDepartureOutcome', () => {
  it.each([
    [false, 1, false, 'LEAVE'],
    [false, 2, false, 'LEAVE'],
    [false, 1, true, 'LEAVE'],
    [false, 2, true, 'LEAVE'],
    [true, 1, false, 'ARCHIVE'],
    [true, 2, false, 'BLOCKED'],
    [true, 1, true, 'LEAVE_WITHOUT_OWNER'],
    [true, 2, true, 'LEAVE_WITHOUT_OWNER'],
  ] as const)(
    'last owner: %s, active members: %i, archived: %s -> %s',
    (isLastOwner, activeMembers, isArchived, outcome) => {
      expect(
        decideDepartureOutcome({ isLastOwner, activeMembers, isArchived }),
      ).toBe(outcome);
    },
  );
});

describe('canDeleteAccount', () => {
  it('is false only if an organization is blocked', () => {
    expect(canDeleteAccount([])).toBe(true);
    const others = [
      { outcome: 'LEAVE' },
      { outcome: 'ARCHIVE' },
      { outcome: 'LEAVE_WITHOUT_OWNER' },
    ] as const;
    expect(canDeleteAccount(others)).toBe(true);
    expect(canDeleteAccount([...others, { outcome: 'BLOCKED' }])).toBe(false);
  });
});
