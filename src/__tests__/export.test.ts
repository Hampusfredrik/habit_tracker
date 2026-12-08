import { describe, expect, it } from 'vitest';
import type { Entry, Tracker, Variable } from '../db';
import { BOM, buildExport, codeOf, csvFile, columnWidths, exportFileName, sheetName, slug, toCsv } from '../lib/export';

const base = { household_id: null, updated_at: '', deleted_at: null };
const tracker: Tracker = { ...base, id: 't', name: 'Blöjbyte', combine: true, sort: 0 };
const v = (o: Partial<Variable>): Variable => ({
  ...base, id: 'x', tracker_id: 't', label: 'X', type: 'count', unit: null, levels: null, sort: 0, archived: false, ...o,
});
const pee = v({ id: 'pee', label: 'Kiss', sort: 0 });
const poop = v({ id: 'poop', label: 'Bajs', sort: 1 });
const ml = v({ id: 'ml', label: 'Flaska', type: 'number', unit: 'ml', sort: 2 });
const fever = v({ id: 'f', label: 'Feber', type: 'binary', sort: 3 });
const size = v({ id: 's', label: 'Mängd', type: 'ordinal', levels: ['Lite', 'Mellan', 'Mycket'], sort: 4 });
const old = v({ id: 'old', label: 'Gammal', archived: true, sort: 5 });
const unused = v({ id: 'unused', label: 'Oanvänd', archived: true, sort: 6 });
const vars = [pee, poop, ml, fever, size, old, unused];

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const e = (id: string, when: string, vals: Entry['vals'], note: string | null = null): Entry => ({
  ...base, id, tracker_id: 't', at: when, note, created_by: null, vals,
});
const entries: Entry[] = [
  e('e1', at(6, 8, 5), { pee: true, poop: true }, 'Morgon; "tidigt"'),
  e('e2', at(6, 12), { ml: 120.5, f: 'No' }),
  e('e3', at(8, 9, 30), { ml: 80, s: 'Mellan', old: true }),
  e('e0', at(1, 9), { pee: true }), // outside 7 days
];
const today = new Date(2026, 11, 8);

describe('export builders', () => {
  it('per entry: one row per entry, a column per variable, counts 1/0', () => {
    const d = buildExport(tracker, vars, entries, 7, 'entries', today);
    expect(d.header).toEqual(['entry_id', 'date', 'time', 'tracker', 'Kiss', 'Bajs', 'Flaska (ml)', 'Feber', 'Mängd', 'Gammal', 'note']);
    expect(d.rows).toEqual([
      ['e1', '2026-12-06', '08:05', 'Blöjbyte', 1, 1, '', '', '', 0, 'Morgon; "tidigt"'],
      ['e2', '2026-12-06', '12:00', 'Blöjbyte', 0, 0, 120.5, 'No', '', 0, ''],
      ['e3', '2026-12-08', '09:30', 'Blöjbyte', 0, 0, 80, '', 'Mellan', 1, ''],
    ]);
  });

  it('per variable: tidy long format with codes', () => {
    const d = buildExport(tracker, vars, entries, 7, 'variables', today);
    expect(d.header).toEqual(['entry_id', 'date', 'time', 'tracker', 'variable', 'type', 'value', 'code', 'unit', 'note']);
    expect(d.rows).toEqual([
      ['e1', '2026-12-06', '08:05', 'Blöjbyte', 'Kiss', 'count', 1, 1, '', 'Morgon; "tidigt"'],
      ['e1', '2026-12-06', '08:05', 'Blöjbyte', 'Bajs', 'count', 1, 1, '', 'Morgon; "tidigt"'],
      ['e2', '2026-12-06', '12:00', 'Blöjbyte', 'Flaska', 'number', 120.5, 120.5, 'ml', ''],
      ['e2', '2026-12-06', '12:00', 'Blöjbyte', 'Feber', 'binary', 'No', 0, '', ''],
      ['e3', '2026-12-08', '09:30', 'Blöjbyte', 'Flaska', 'number', 80, 80, 'ml', ''],
      ['e3', '2026-12-08', '09:30', 'Blöjbyte', 'Mängd', 'ordinal', 'Mellan', 2, '', ''],
      ['e3', '2026-12-08', '09:30', 'Blöjbyte', 'Gammal', 'count', 1, 1, '', ''],
    ]);
  });

  it('per day: every day in the period, sums and counts', () => {
    const d = buildExport(tracker, vars, entries, 7, 'daily', today);
    expect(d.header).toEqual(['date', 'Kiss', 'Bajs', 'Flaska (ml)', 'Feber (yes count)', 'Mängd (levels)', 'Gammal', 'total_entries']);
    expect(d.rows.length).toBe(7);
    expect(d.rows[0]).toEqual(['2026-12-02', 0, 0, 0, 0, '', 0, 0]);
    expect(d.rows[4]).toEqual(['2026-12-06', 1, 1, 120.5, 0, '', 0, 2]);
    expect(d.rows[6]).toEqual(['2026-12-08', 0, 0, 80, 0, 'Mellan', 1, 1]);
  });

  it('"All" starts at the first entry; archived variables without data are left out', () => {
    const d = buildExport(tracker, vars, entries, 'all', 'daily', today);
    expect(d.rows[0][0]).toBe('2026-12-01');
    expect(d.rows.length).toBe(8);
    expect(d.header).not.toContain('Oanvänd');
  });

  it('codes per type', () => {
    expect(codeOf(pee, true)).toBe(1);
    expect(codeOf(fever, 'Yes')).toBe(1);
    expect(codeOf(fever, 'No')).toBe(0);
    expect(codeOf(size, 'Mycket')).toBe(3);
    expect(codeOf(size, 'Okänd')).toBe('');
    expect(codeOf(ml, 2.5)).toBe(2.5);
  });
});

describe('CSV', () => {
  const data = { header: ['date', 'Flaska (ml)', 'note'], rows: [['2026-12-06', 120.5, 'a;b'], ['2026-12-07', 3, 'säger "hej"\nrad 2']] };

  it('semicolon: decimal comma and RFC 4180 quoting', () => {
    expect(toCsv(data, ';')).toBe('date;Flaska (ml);note\r\n2026-12-06;120,5;"a;b"\r\n2026-12-07;3;"säger ""hej""\nrad 2"\r\n');
  });

  it('quotes a field that holds the separator', () => {
    expect(toCsv({ header: ['a'], rows: [['x,y']] }, ',')).toBe('a\r\n"x,y"\r\n');
    expect(toCsv({ header: ['a'], rows: [['x,y']] }, ';')).toBe('a\r\nx,y\r\n');
  });

  it('comma (for R): decimal point', () => {
    expect(toCsv(data, ',')).toBe('date,Flaska (ml),note\r\n2026-12-06,120.5,a;b\r\n2026-12-07,3,"säger ""hej""\nrad 2"\r\n');
  });

  it('semicolon files (Excel) start with a BOM; comma files (R) do not', () => {
    expect(BOM.charCodeAt(0)).toBe(0xfeff);
    expect(csvFile(data, ';').startsWith(BOM + 'date;')).toBe(true);
    expect(csvFile(data, ',').startsWith('date,')).toBe(true);
  });
});

describe('file names', () => {
  it('slugs and names files as in the brief', () => {
    expect(slug('Diaper change')).toBe('diaper-change');
    expect(slug('Blöjbyte!')).toBe('blojbyte');
    expect(slug('Åsa & Örjan, ärtor')).toBe('asa-orjan-artor');
    expect(slug('***')).toBe('tracker');
    expect(exportFileName('Diaper change', 'entries', today, 'csv')).toBe('diaper-change_entries_2026-12-08.csv');
    expect(exportFileName('Mat', 'daily', today, 'xlsx')).toBe('mat_daily_2026-12-08.xlsx');
  });

  it('makes valid Excel sheet names', () => {
    expect(sheetName('a/b:c')).toBe('a b c');
    expect(sheetName('x'.repeat(40)).length).toBe(31);
    expect(sheetName('[]')).toBe('Data');
  });

  it('sets column widths from content', () => {
    expect(columnWidths({ header: ['date', 'note'], rows: [['2026-12-08', 'x'.repeat(60)]] })).toEqual([12, 40]);
  });
});
