import { describe, expect, it } from 'vitest';
import { isTimeZone, toCalendarDay } from './time-zone.js';

describe('Time zone', () => {
  it.each([
    'UTC',
    'America/Argentina/Buenos_Aires',
    // Old names, which PostgreSQL may not have.
    'America/Buenos_Aires',
    'Asia/Calcutta',
    'GB',
    'EST',
    'Etc/GMT+3',
    'europe/madrid',
  ])('is %s', (name) => {
    expect(isTimeZone(name)).toBe(true);
  });

  it.each([
    '',
    ' ',
    ' UTC',
    'UTC ',
    'Mars/Olympus',
    'Europe',
    // Offsets, some of which `Intl` accepts.
    '+03:00',
    '-03:00',
    '\u221203:00',
    '+03',
    '-3',
    '+0300',
    '3',
    'UTC+3',
    'UTC+03:00',
    'GMT+3',
    'GMT-03:00',
    // Names that `Intl` accepts, but IANA does not have.
    'BST',
    'pst',
    'IST',
    'SystemV/PST8',
    'localtime',
    'UTC\0',
    'a'.repeat(10_000),
    undefined,
    null,
    3,
    ['UTC'],
    { toString: () => 'UTC' },
  ])('is not %j', (value) => {
    expect(isTimeZone(value)).toBe(false);
  });

  it('gives a day for every name that it accepts', () => {
    const names = Intl.supportedValuesOf('timeZone');
    expect(names.length).toBeGreaterThan(400);
    for (const name of names) {
      expect(isTimeZone(name), name).toBe(true);
      expect(toCalendarDay(new Date('2026-06-15T12:00:00Z'), name)).toMatch(
        /^2026-06-1[456]$/,
      );
    }
  });

  it.each([
    [
      '2026-01-01T02:59:59.999Z',
      'America/Argentina/Buenos_Aires',
      '2025-12-31',
    ],
    [
      '2026-01-01T03:00:00.000Z',
      'America/Argentina/Buenos_Aires',
      '2026-01-01',
    ],
    ['2026-01-01T02:59:59.999Z', 'UTC', '2026-01-01'],
    ['2026-02-28T10:00:00.000Z', 'Pacific/Kiritimati', '2026-03-01'],
    ['2028-02-28T10:00:00.000Z', 'Pacific/Kiritimati', '2028-02-29'],
    // The sign of these names is the opposite: it is three hours behind.
    ['2026-01-01T02:00:00.000Z', 'Etc/GMT+3', '2025-12-31'],
    // In summer and in winter.
    ['2026-07-01T22:30:00.000Z', 'Europe/Madrid', '2026-07-02'],
    ['2026-01-01T22:30:00.000Z', 'Europe/Madrid', '2026-01-01'],
  ])('at %s in %s it is %s', (instant, timeZone, day) => {
    expect(toCalendarDay(new Date(instant), timeZone)).toBe(day);
  });
});
