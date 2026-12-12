import { describe, expect, it } from 'vitest';
import { WEEKDAY_LETTERS, daysBetween, weekWindow, addDays, dayKey, formatLongDate, formatTime, lastSevenDays, weekdayIndex, capitalize, formatWeekday } from '../lib/dates';

describe('dates (sv-SE, Monday-first)', () => {
  const tue = new Date(2026, 11, 8, 21, 48); // Tuesday 8 December 2026

  it('weekdayIndex: Monday = 0, Sunday = 6', () => {
    expect(weekdayIndex(new Date(2026, 11, 7))).toBe(0); // Monday
    expect(weekdayIndex(tue)).toBe(1);
    expect(weekdayIndex(new Date(2026, 11, 13))).toBe(6); // Sunday
  });

  it('weekday letters are M T O T F L S', () => {
    expect(WEEKDAY_LETTERS.join(' ')).toBe('M T O T F L S');
  });

  it('formats dates like "tisdag 8 december"', () => {
    expect(formatLongDate(tue)).toBe('tisdag 8 december');
    expect(capitalize(formatWeekday(tue))).toBe('Tisdag');
  });

  it('uses 24-hour time', () => {
    expect(formatTime(tue)).toBe('21:48');
    expect(formatTime(new Date(2026, 11, 8, 7, 5))).toBe('07:05');
  });

  it('dayKey is the local calendar date', () => {
    expect(dayKey(new Date(2026, 0, 3, 23, 59))).toBe('2026-01-03');
  });

  it('lastSevenDays ends today, oldest first, across a month boundary', () => {
    const days = lastSevenDays(new Date(2026, 2, 3, 15));
    expect(days.map(dayKey)).toEqual([
      '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03',
    ]);
  });

  it('addDays keeps local midnight across DST changes', () => {
    // Sweden switches to summer time on 29 March 2026.
    const d = addDays(new Date(2026, 2, 28), 1);
    expect(d.getHours()).toBe(0);
    expect(dayKey(d)).toBe('2026-03-29');
  });
});

describe('weekWindow', () => {
  const today = new Date(2026, 11, 11); // Friday
  it('is the last 7 days while the selected day is in them', () => {
    const w = weekWindow(today, new Date(2026, 11, 8));
    expect(w.map(dayKey)).toEqual(lastSevenDays(today).map(dayKey));
  });
  it('moves back a whole block of 7 days for older days', () => {
    const w = weekWindow(today, new Date(2026, 11, 4));
    expect(dayKey(w[0])).toBe('2026-11-28');
    expect(dayKey(w[6])).toBe('2026-12-04');
    expect(dayKey(weekWindow(today, new Date(2026, 10, 27))[6])).toBe('2026-11-27');
  });
  it('counts whole days across a DST change', () => {
    expect(daysBetween(new Date(2026, 2, 28), new Date(2026, 2, 30))).toBe(2);
  });
});

describe('fromDayAndTime', () => {
  it('builds a local date from a day and a time', async () => {
    const { fromDayAndTime } = await import('../lib/dates');
    const d = fromDayAndTime('2026-12-10', '07:45')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 10, 7, 45]);
    expect(fromDayAndTime('2026-02-30', '07:45')).toBeNull();
    expect(fromDayAndTime('', '07:45')).toBeNull();
    expect(fromDayAndTime('2026-12-10', '25:00')).toBeNull();
  });
});
