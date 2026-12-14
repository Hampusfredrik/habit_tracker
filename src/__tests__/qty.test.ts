import { describe, expect, it } from 'vitest';
import type { Entry, Tracker, Variable } from '../db';
import { buildExport } from '../lib/export';
import { rangeDays, trackerStat } from '../lib/overview';
import { amountOf, countQty, entryLabel, toVal, valueLabel } from '../lib/trackers';

const base = { household_id: null, updated_at: '', deleted_at: null };
const v = (o: Partial<Variable>): Variable => ({ ...base, id: 'x', tracker_id: 't', label: 'X', type: 'count', unit: null, levels: null, sort: 0, archived: false, ...o });
const right = v({ id: 'r', label: 'Höger' });
const left = v({ id: 'l', label: 'Vänster', sort: 1 });
const mins = v({ id: 'm', label: 'Tid', type: 'duration', sort: 2 });
const tracker: Tracker = { ...base, id: 't', name: 'Amning', combine: true, sort: 0 };
const e = (id: string, d: number, h: number, vals: Entry['vals']): Entry => ({ ...base, id, tracker_id: 't', at: new Date(2026, 11, d, h).toISOString(), note: null, created_by: null, vals });

describe('several of one count in an entry', () => {
  it('stores once as true and more than once as the number of times', () => {
    expect(toVal(right, true)).toBe(true);
    expect(toVal(right, '1')).toBe(true);
    expect(toVal(right, '2')).toBe(2);
    expect(toVal(right, '500')).toBe(99);
    expect(toVal(right, 'x')).toBe(true);
    expect([countQty(undefined), countQty(true), countQty(3)]).toEqual([0, 1, 3]);
    expect(amountOf(mins, 25)).toBe(1);
  });

  it('shows the number of times in labels', () => {
    expect(valueLabel(right, true)).toBe('');
    expect(valueLabel(right, 2)).toBe('×2');
    expect(entryLabel({ vals: { r: 2, l: true } }, [right, left])).toBe('Höger ×2 + Vänster');
  });

  it('counts every time in the overview and the export', () => {
    const entries = [e('1', 7, 8, { r: 2, m: 20 }), e('2', 7, 12, { l: true, r: true })];
    const s = trackerStat([right, left, mins], entries, rangeDays(new Date(2026, 11, 8), 7));
    expect(s.total).toBe(2);
    expect(s.bars[5].segments).toEqual([{ variableId: 'r', count: 3 }, { variableId: 'l', count: 1 }, { variableId: 'm', count: 1 }]);
    expect(s.vars[0]).toMatchObject({ count: 3, pct: 100 });
    const rows = buildExport(tracker, [right, left, mins], entries, 7, 'entries', new Date(2026, 11, 8)).rows;
    expect(rows.map((r) => r.slice(4, 6))).toEqual([[2, 0], [1, 1]]);
    const daily = buildExport(tracker, [right, left, mins], entries, 7, 'daily', new Date(2026, 11, 8)).rows;
    expect(daily.find((r) => r[0] === '2026-12-07')?.slice(1, 3)).toEqual([3, 1]);
    const long = buildExport(tracker, [right, left, mins], entries, 7, 'variables', new Date(2026, 11, 8)).rows;
    expect(long[0].slice(4, 8)).toEqual(['Höger', 'count', 2, 2]);
  });
});

describe('daySummary', () => {
  it('sums a day per variable for the bar info', async () => {
    const { daySummary } = await import('../lib/overview');
    const ml = v({ id: 'ml', label: 'Flaska', type: 'number', unit: 'ml', sort: 3 });
    const fever = v({ id: 'f', label: 'Feber', type: 'binary', sort: 4 });
    const list = [e('1', 7, 8, { r: 2, m: 75, ml: 100 }), e('2', 7, 12, { r: true, ml: 50.5, f: 'Yes' })];
    expect(daySummary([right, left, mins, ml, fever], list).map((x) => [x.variable.label, x.value])).toEqual([
      ['Höger', '3'], ['Tid', '1 h 15 min'], ['Flaska', '150,5 ml'], ['Feber', 'ja 1, nej 0'],
    ]);
  });
});

describe('bar measure', () => {
  it('gives each day its total per duration or number variable', async () => {
    const { trackerStat } = await import('../lib/overview');
    const { measureOf, measurable, COUNT } = await import('../lib/barMeasure');
    const days = [new Date(2026, 11, 7), new Date(2026, 11, 8)];
    const list = [e('1', 7, 8, { m: 30 }), e('2', 7, 18, { m: 15, r: true }), e('3', 8, 9, { m: 50 })];
    const st = trackerStat([right, mins], list, days);
    expect(st.bars.map((b) => [b.entries, b.sums.m])).toEqual([[2, 45], [1, 50]]);
    expect(measurable([right, mins]).map((x) => x.id)).toEqual(['m']);
    expect(measureOf(undefined, [right, mins])?.id).toBe('m');
    expect(measureOf(COUNT, [right, mins])).toBeNull();
    expect(measureOf('gone', [right])).toBeNull();
  });
});
