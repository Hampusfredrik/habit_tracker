import { describe, expect, it } from 'vitest';
import { firstEntryDay, fromFirstLog, rangeDays } from '../lib/overview';
import { dayKey } from '../lib/dates';

describe('fromFirstLog', () => {
  const days = rangeDays(new Date(2026, 11, 19), 7); // 13–19 dec
  const keys = (ds: Date[]) => ds.map(dayKey);

  it('starts at the first logged day', () => {
    expect(keys(fromFirstLog(days, new Date(2026, 11, 16)))).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
  });
  it('keeps the whole range when logging began before it', () => {
    expect(fromFirstLog(days, new Date(2026, 10, 1))).toHaveLength(7);
  });
  it('shows only today with nothing logged', () => {
    expect(keys(fromFirstLog(days, null))).toEqual(['2026-12-19']);
  });
  it('finds the first entry day in local time', () => {
    const d = firstEntryDay([{ at: new Date(2026, 11, 18, 9).toISOString() }, { at: new Date(2026, 11, 15, 23, 30).toISOString() }]);
    expect(d && dayKey(d)).toBe('2026-12-15');
    expect(firstEntryDay([])).toBeNull();
  });
});
