// Export builders, ported from the design's buildExport / codeOf / toCsv
// (BUILD_BRIEF §1a and §4.5). Column names stay English snake_case so analysis
// scripts are stable; variable names stay as the user typed them.

import type { Entry, Tracker, Variable } from '../db';
import { addDays, dayKey, formatTime, startOfDay } from './dates';
import { countQty, levelsOf, round2 } from './trackers';

export type ExportRange = 7 | 30 | 90 | 'all';
export type ExportLayout = 'entries' | 'variables' | 'daily';
export type CsvSep = ';' | ',';
export type Cell = string | number;

export interface ExportData {
  header: string[];
  rows: Cell[][]; // oldest first
}

/** First day of the export period. "All" starts on the day of the first entry. */
export function exportStart(range: ExportRange, entries: Entry[], today: Date): Date {
  if (range !== 'all') return addDays(today, -(range - 1));
  if (!entries.length) return today;
  const first = Math.min(...entries.map((e) => new Date(e.at).getTime()));
  return startOfDay(new Date(first));
}

/** Variables that get a column: the active ones, plus archived ones used in the exported entries. */
export function exportVariables(vars: Variable[], entries: Entry[]): Variable[] {
  const used = new Set(entries.flatMap((e) => Object.keys(e.vals)));
  return vars.filter((v) => !v.archived || used.has(v.id)).sort((a, b) => Number(a.archived) - Number(b.archived) || a.sort - b.sort);
}

/** Numeric code for the long format: 1 for a count, the number, 1/0 for Yes/No, the rank for a scale. */
export function codeOf(v: Variable, val: true | number | string): Cell {
  switch (v.type) {
    case 'count':
      return countQty(val);
    case 'number':
    case 'duration':
      return typeof val === 'number' ? val : '';
    case 'binary':
      return val === 'Yes' ? 1 : val === 'No' ? 0 : '';
    case 'ordinal': {
      const i = levelsOf(v).indexOf(String(val));
      return i >= 0 ? i + 1 : '';
    }
    default:
      return '';
  }
}

function unitOf(v: Variable): string {
  return v.type === 'number' ? v.unit ?? '' : v.type === 'duration' ? 'min' : '';
}

function columnName(v: Variable, layout: ExportLayout): string {
  if (v.type === 'number') return v.label + (v.unit ? ` (${v.unit})` : '');
  if (v.type === 'duration') return `${v.label} (min)`;
  if (layout === 'daily') {
    if (v.type === 'text') return `${v.label} (notes)`;
    if (v.type === 'binary') return `${v.label} (yes count)`;
    if (v.type === 'ordinal') return `${v.label} (levels)`;
  }
  return v.label;
}

/** A stored value as an export cell: Count → 1, numbers stay numbers, the rest as stored. */
function cellOf(v: Variable, val: true | number | string | undefined): Cell {
  if (val === undefined) return v.type === 'count' ? 0 : '';
  if (v.type === 'count') return countQty(val);
  if (val === true) return 1;
  return val;
}

export function buildExport(
  tracker: Tracker,
  allVars: Variable[],
  allEntries: Entry[],
  range: ExportRange,
  layout: ExportLayout,
  today: Date,
): ExportData {
  const start = exportStart(range, allEntries, today);
  const from = start.getTime();
  const es = allEntries.filter((e) => new Date(e.at).getTime() >= from).sort((a, b) => a.at.localeCompare(b.at));
  const vars = exportVariables(allVars, es);
  const date = (e: Entry) => dayKey(new Date(e.at));
  const time = (e: Entry) => formatTime(new Date(e.at));

  if (layout === 'entries') {
    return {
      header: ['entry_id', 'date', 'time', 'tracker', ...vars.map((v) => columnName(v, layout)), 'note'],
      rows: es.map((e) => [e.id, date(e), time(e), tracker.name, ...vars.map((v) => cellOf(v, e.vals[v.id])), e.note ?? '']),
    };
  }

  if (layout === 'variables') {
    const rows: Cell[][] = [];
    for (const e of es) {
      for (const v of vars) {
        if (!(v.id in e.vals)) continue;
        const val = e.vals[v.id];
        rows.push([e.id, date(e), time(e), tracker.name, v.label, v.type, cellOf(v, val), codeOf(v, val), unitOf(v), e.note ?? '']);
      }
    }
    return { header: ['entry_id', 'date', 'time', 'tracker', 'variable', 'type', 'value', 'code', 'unit', 'note'], rows };
  }

  // Per day, including days with nothing logged.
  const byDay = new Map<string, Entry[]>();
  for (const e of es) {
    const k = date(e);
    const list = byDay.get(k);
    if (list) list.push(e);
    else byDay.set(k, [e]);
  }
  const rows: Cell[][] = [];
  for (let d = start; d.getTime() <= today.getTime(); d = addDays(d, 1)) {
    const list = byDay.get(dayKey(d)) ?? [];
    const cells = vars.map((v): Cell => {
      const vals = list.filter((e) => v.id in e.vals).map((e) => e.vals[v.id]);
      if (v.type === 'number' || v.type === 'duration') return round2(vals.reduce<number>((a, x) => a + (typeof x === 'number' ? x : 0), 0));
      if (v.type === 'text' || v.type === 'ordinal') return vals.map(String).filter(Boolean).join('; ');
      if (v.type === 'binary') return vals.filter((x) => x === 'Yes').length;
      return v.type === 'count' ? vals.reduce<number>((a, x) => a + countQty(x), 0) : vals.length;
    });
    rows.push([dayKey(d), ...cells, list.length]);
  }
  return { header: ['date', ...vars.map((v) => columnName(v, 'daily')), 'total_entries'], rows };
}

/**
 * RFC 4180 CSV with CRLF line ends. With a semicolon separator, numbers use a
 * decimal comma (what Swedish Excel expects); with a comma, a decimal point (R).
 * csvFile adds the BOM where it belongs.
 */
export function toCsv(data: ExportData, sep: CsvSep): string {
  const esc = (c: Cell) => {
    const s = typeof c === 'number' ? (sep === ';' ? String(c).replace('.', ',') : String(c)) : c;
    // Quote only when needed, so "120,5" stays a number for Swedish Excel.
    return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Every line ends with CRLF, the last one too (R warns about an incomplete final line otherwise).
  return [data.header, ...data.rows].map((r) => r.map(esc).join(sep) + '\r\n').join('');
}

/** A UTF-8 byte order mark, so Excel reads å, ä and ö correctly. */
export const BOM = '\uFEFF';

/**
 * The CSV file's text. Semicolon files (for Excel) start with a BOM so Excel
 * reads UTF-8. Comma files (for R) don't: R's read.csv keeps a BOM as part of
 * the first column name ("X...entry_id"), checked with R 4.3.3.
 */
export function csvFile(data: ExportData, sep: CsvSep): string {
  return (sep === ';' ? BOM : '') + toCsv(data, sep);
}

export const LAYOUT_FILE: Record<ExportLayout, string> = { entries: 'entries', variables: 'variables', daily: 'daily' };

/**
 * File-name slug: lower case ASCII letters, digits and dashes ("Blöjbyte" →
 * "blojbyte"). The design kept å, ä and ö, but some browsers then drop the
 * whole name (Chromium saved such files as "download"), and ASCII names are
 * easiest in R scripts.
 */
export function slug(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tracker';
}

/** "diaper-change_entries_2026-12-08.csv" */
export function exportFileName(trackerName: string, layout: ExportLayout, today: Date, ext: 'csv' | 'xlsx'): string {
  return `${slug(trackerName)}_${LAYOUT_FILE[layout]}_${dayKey(today)}.${ext}`;
}

/** Excel sheet names: at most 31 characters and none of : \ / ? * [ ]. */
export function sheetName(name: string): string {
  const s = name.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31);
  return s || 'Data';
}

/** Column widths in characters for the .xlsx: the longest value, 8–40. */
export function columnWidths(data: ExportData): number[] {
  return data.header.map((h, i) => {
    const longest = Math.max(h.length, ...data.rows.map((r) => String(r[i] ?? '').length));
    return Math.min(40, Math.max(8, longest + 2));
  });
}
