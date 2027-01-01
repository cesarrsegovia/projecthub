import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { IsCalendarDate } from './calendar-date.decorator.js';

class Probe {
  @IsCalendarDate()
  date: unknown;
}

function isValid(date: unknown): boolean {
  return validateSync(Object.assign(new Probe(), { date })).length === 0;
}

describe('IsCalendarDate', () => {
  it.each([
    '2026-01-31',
    '2024-02-29',
    '2000-02-29',
    '0001-01-01',
    '9999-12-31',
  ])('accepts %s', (date) => {
    expect(isValid(date)).toBe(true);
  });

  it.each([
    '2026-02-29',
    '1900-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '2026-01-32',
    '0000-01-01',
    '2026-1-1',
    '+002026-01-01',
    '2026-01-01T00:00:00Z',
    ' 2026-01-01',
    '2026-01-01\n',
    '01/02/2026',
    'infinity',
    'today',
    '',
    20260101,
    null,
    ['2026-01-01'],
  ])('rejects %j', (date) => {
    expect(isValid(date)).toBe(false);
  });
});
