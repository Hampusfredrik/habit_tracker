import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitDB, type Variable } from '../db';
import { addEntry, deleteEntry, saveTracker, startTimer, stopTimer, updateEntry } from '../data/trackers';
import {
  ago, contrast, entryLabel, fmtDur, formatNumber, logTime, onColor, parseDecimal, parseLevels, timerMinutes, toVal, valueLabel, variableColors,
} from '../lib/trackers';

const v = (o: Partial<Variable>): Variable => ({
  id: 'x', tracker_id: 't', label: 'X', type: 'count', unit: null, levels: null, sort: 0, archived: false,
  household_id: null, updated_at: '', deleted_at: null, ...o,
});

describe('numbers', () => {
  it('accepts a decimal comma or point', () => {
    expect(parseDecimal('1,5')).toBe(1.5);
    expect(parseDecimal('1.5')).toBe(1.5);
    expect(parseDecimal(' 120 ')).toBe(120);
    expect(parseDecimal('1 200')).toBe(1200);
    expect(parseDecimal(',5')).toBe(0.5);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('1,2,3')).toBeNull();
  });

  it('shows a decimal comma', () => {
    expect(formatNumber(1.5)).toBe('1,5');
    expect(formatNumber(120)).toBe('120');
    expect(formatNumber(2.345)).toBe('2,35');
  });
});

describe('values', () => {
  const ml = v({ id: 'b', label: 'Flaska', type: 'number', unit: 'ml' });
  const dur = v({ id: 'd', label: 'Magläge', type: 'duration' });
  const yn = v({ id: 'y', label: 'Feber', type: 'binary' });
  const sc = v({ id: 's', label: 'Mängd', type: 'ordinal', levels: ['Lite', 'Mellan', 'Mycket'] });
  const tx = v({ id: 'n', label: 'Notis', type: 'text' });

  it('validates input per type', () => {
    expect(toVal(v({}), true)).toBe(true);
    expect(toVal(ml, '120,555')).toBe(120.56);
    expect(toVal(ml, 'mycket')).toBeNull();
    expect(toVal(dur, '-3')).toBeNull();
    expect(toVal(yn, 'Yes')).toBe('Yes');
    expect(toVal(yn, 'Ja')).toBeNull();
    expect(toVal(sc, 'Mellan')).toBe('Mellan');
    expect(toVal(sc, 'Enorm')).toBeNull();
    expect(toVal(tx, '  hej ')).toBe('hej');
    expect(toVal(tx, '   ')).toBeNull();
  });

  it('labels entries in Swedish, in variable order', () => {
    const pee = v({ id: 'p', label: 'Kiss', sort: 0 });
    const poo = v({ id: 'k', label: 'Bajs', sort: 1 });
    expect(entryLabel({ vals: { k: true, p: true } }, [pee, poo])).toBe('Kiss + Bajs');
    expect(entryLabel({ vals: { b: 120.5 } }, [ml])).toBe('Flaska 120,5 ml');
    expect(entryLabel({ vals: { d: 12 } }, [dur])).toBe('Magläge 12 min');
    expect(entryLabel({ vals: { y: 'No' } }, [yn])).toBe('Feber Nej');
    expect(entryLabel({ vals: { gone: true } }, [])).toBe('Borttagen variabel');
    expect(valueLabel(sc, 'Mycket')).toBe('Mycket');
    expect(valueLabel({ type: 'duration', unit: null }, 45)).toBe('45 min');
    expect(valueLabel({ type: 'duration', unit: null }, 85)).toBe('1 h 25 min');
    expect(valueLabel({ type: 'duration', unit: null }, 120)).toBe('2 h');
  });

  it('parses levels', () => {
    expect(parseLevels(' Lite, Mellan ,, Mycket ')).toEqual(['Lite', 'Mellan', 'Mycket']);
  });
});

describe('time', () => {
  it('"ago" in Swedish', () => {
    const now = Date.UTC(2026, 11, 8, 12);
    expect(ago(now - 20_000, now)).toBe('just nu');
    expect(ago(now - 12 * 60_000, now)).toBe('12 min sedan');
    expect(ago(now - 125 * 60_000, now)).toBe('2 h 5 min sedan');
    expect(ago(now - 3 * 86_400_000, now)).toBe('3 d sedan');
  });

  it('timer display and minutes', () => {
    expect(fmtDur(247_000)).toBe('4:07');
    expect(fmtDur(3_723_000)).toBe('1:02:03');
    expect(timerMinutes(0, 20_000)).toBe(1); // at least 1
    expect(timerMinutes(0, 12.6 * 60_000)).toBe(13);
  });

  it('log time: today now, a past day at the current clock time, minus the "when" offset', () => {
    const now = new Date(2026, 11, 8, 21, 48, 30);
    expect(logTime(new Date(2026, 11, 8), now, 0)).toEqual(now);
    expect(logTime(new Date(2026, 11, 8), now, 15)).toEqual(new Date(2026, 11, 8, 21, 33, 30));
    expect(logTime(new Date(2026, 11, 5), now, 0)).toEqual(new Date(2026, 11, 5, 21, 48));
    expect(logTime(new Date(2026, 11, 5), now, 30)).toEqual(new Date(2026, 11, 5, 21, 18));
  });
});

describe('colours', () => {
  it('ten colours, accent first (brighter in dark mode)', () => {
    expect(variableColors(false)).toHaveLength(10);
    expect(variableColors(false)[0]).toBe('#2563EB');
    expect(variableColors(true)[0]).toBe('#3B82F6');
  });

  it('text on a filled colour always reaches 4.5:1', () => {
    for (const c of [...variableColors(false), ...variableColors(true)]) {
      expect(contrast(onColor(c), c), c).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('storage', () => {
  let db: HabitDB;
  beforeEach(() => { db = new HabitDB('trackers-' + Math.random()); });
  afterEach(async () => { await db.delete(); });

  it('creates a tracker with typed variables; empty names are dropped', async () => {
    const id = await saveTracker({
      name: 'Blöjbyte', combine: true,
      variables: [
        { label: 'Kiss', type: 'count', unit: '', levels: '' },
        { label: ' ', type: 'count', unit: '', levels: '' },
        { label: 'Bajs', type: 'ordinal', unit: 'ignored', levels: 'Lite, Mycket' },
      ],
    }, undefined, db);
    const t = (await db.trackers.get(id))!;
    expect(t.combine).toBe(true);
    const vars = await db.variables.where('tracker_id').equals(id).sortBy('sort');
    expect(vars.map((x) => [x.label, x.type, x.unit, x.levels, x.sort])).toEqual([
      ['Kiss', 'count', null, null, 0],
      ['Bajs', 'ordinal', null, ['Lite', 'Mycket'], 1],
    ]);
  });

  it('no named variables → one count variable named after the tracker; combine needs two', async () => {
    const id = await saveTracker({ name: 'D-vitamin', combine: true, variables: [] }, undefined, db);
    expect((await db.trackers.get(id))!.combine).toBe(false);
    const vars = await db.variables.where('tracker_id').equals(id).toArray();
    expect(vars.map((x) => [x.label, x.type])).toEqual([['D-vitamin', 'count']]);
  });

  it('removing a variable archives it, so old entries keep their label', async () => {
    const id = await saveTracker({ name: 'Mat', combine: false, variables: [
      { label: 'Vänster', type: 'count', unit: '', levels: '' },
      { label: 'Höger', type: 'count', unit: '', levels: '' },
    ] }, undefined, db);
    const [left, right] = await db.variables.where('tracker_id').equals(id).sortBy('sort');
    await addEntry(id, new Date(), { [right.id]: true }, null, db);
    await saveTracker({ name: 'Mat', combine: false, variables: [
      { id: left.id, label: 'Vänster', type: 'count', unit: '', levels: '' },
      { label: 'Flaska', type: 'number', unit: 'ml', levels: '' },
    ] }, id, db);
    const vars = await db.variables.where('tracker_id').equals(id).toArray();
    expect(vars.find((x) => x.id === right.id)!.archived).toBe(true);
    expect(vars.filter((x) => !x.archived).map((x) => x.label).sort()).toEqual(['Flaska', 'Vänster']);
    const e = (await db.entries.toArray())[0];
    expect(entryLabel(e, vars)).toBe('Höger');
  });

  it('"Kiss + Bajs" is one entry; editing its time moves it, delete is soft', async () => {
    const id = await addEntry('t1', new Date(2026, 11, 8, 21, 48), { p: true, k: true }, null, db);
    expect(await db.entries.count()).toBe(1);
    await updateEntry(id, { at: new Date(2026, 11, 8, 20, 15).toISOString(), note: 'lite utslag' }, db);
    const e = (await db.entries.get(id))!;
    expect(new Date(e.at).getHours()).toBe(20);
    expect(e.vals).toEqual({ p: true, k: true });
    expect(e.note).toBe('lite utslag');
    await deleteEntry(id, db);
    expect((await db.entries.get(id))!.deleted_at).not.toBeNull();
  });

  it('a timer survives closing and reopening the app, then logs its minutes at the start time', async () => {
    const name = 'timer-' + Math.random();
    const d1 = new HabitDB(name);
    const start = new Date(2026, 11, 8, 10, 0).getTime();
    await startTimer('t1', 'v1', start, d1);
    d1.close(); // app closed

    const d2 = new HabitDB(name); // app reopened
    expect((await d2.meta.get('timers'))!.value).toEqual({ 't1|v1': start });
    const entryId = await stopTimer('t1', 'v1', start + 12 * 60_000 + 20_000, d2);
    const e = (await d2.entries.get(entryId!))!;
    expect(e.vals).toEqual({ v1: 12 });
    expect(Date.parse(e.at)).toBe(start);
    expect((await d2.meta.get('timers'))!.value).toEqual({});
    expect(await stopTimer('t1', 'v1', Date.now(), d2)).toBeNull();
    await d2.delete();
  });
});

describe('archiving a tracker', () => {
  it('hides it with a time, brings it back, and syncs the field', async () => {
    const { db } = await import('../db');
    const { saveTracker, archiveTracker } = await import('../data/trackers');
    const { TABLES, toRemote } = await import('../sync/engine');
    const id = await saveTracker({ name: 'Gammal', combine: false, variables: [{ label: 'Gånger', type: 'count' }] } as never);
    await archiveTracker(id, true);
    const t = (await db.trackers.get(id))!;
    expect(t.archived_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(t.dirty).toBe(1);
    const table = TABLES.find((x) => x.local === 'trackers')!;
    expect(toRemote(table, t as never).archived_at).toBe(t.archived_at);
    await archiveTracker(id, false);
    expect((await db.trackers.get(id))!.archived_at).toBeNull();
    expect(toRemote(table, (await db.trackers.get(id)) as never).archived_at).toBeNull();
  });
});
