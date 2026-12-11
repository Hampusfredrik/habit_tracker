// Tracker logic, ported from the design's Component class (logTime, ago,
// fmtDur, labels, combined entries). In the real app one entry row holds all
// variables of a logging (entry.vals), instead of the design's grouped records.

import type { Entry, Variable, VariableType } from '../db';
import { dayKey } from './dates';
import { sv } from '../i18n/sv';

/** The ten variable colours, in order (BUILD_BRIEF §4.3). The first is the accent. */
export function variableColors(dark: boolean): string[] {
  return [dark ? '#3B82F6' : '#2563EB', '#EA580C', '#64748B', '#7C3AED', '#0D9488', '#DB2777', '#B45309', '#0891B2', '#4D7C0F', '#DC2626'];
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio between two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Text colour on a filled colour: white if it reaches 4.5:1, otherwise dark ink. */
export function onColor(bg: string): string {
  return contrast('#FFFFFF', bg) >= 4.5 ? '#FFFFFF' : '#111827';
}

/** Parse a number typed with a decimal comma or point. Returns null if it isn't one. */
export function parseDecimal(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

const numFmt = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
/** "1,5" */
export function formatNumber(n: number): string {
  return numFmt.format(n);
}

/** "just nu", "12 min sedan", "2 h 5 min sedan", "3 d sedan" */
export function ago(at: number, now: number): string {
  const m = Math.max(0, Math.round((now - at) / 60000));
  if (m < 1) return sv.trackers.justNow;
  if (m < 60) return sv.trackers.minAgo(m);
  const h = Math.floor(m / 60);
  if (h < 24) return sv.trackers.hAgo(h, m % 60);
  return sv.trackers.dAgo(Math.floor(h / 24));
}

/** Elapsed time for a running timer: "4:07" or "1:02:03". */
export function fmtDur(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return (h ? `${h}:${p(m)}` : String(m)) + ':' + p(x);
}

/**
 * When a new entry is logged: today → now; a past day → that date with the
 * current clock time. Then minus the "when" offset in minutes.
 */
export function logTime(selected: Date, now: Date, backdateMin: number): Date {
  const base = dayKey(selected) === dayKey(now)
    ? now.getTime()
    : new Date(selected.getFullYear(), selected.getMonth(), selected.getDate(), now.getHours(), now.getMinutes()).getTime();
  return new Date(base - backdateMin * 60000);
}

/** Timer minutes when stopped: rounded, at least 1. */
export function timerMinutes(startMs: number, endMs: number): number {
  return Math.max(1, Math.round((endMs - startMs) / 60000));
}

export function levelsOf(v: Pick<Variable, 'levels'>): string[] {
  return (v.levels ?? []).map((x) => x.trim()).filter(Boolean);
}

/** Parse the comma-separated levels field. */
export function parseLevels(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean);
}

/** Binary values are stored language-neutral as "Yes"/"No" and shown in Swedish. */
export const BINARY = ['Yes', 'No'] as const;
export function binaryLabel(v: string): string {
  return v === 'Yes' ? sv.trackers.yes : v === 'No' ? sv.trackers.no : v;
}

/** Choices for a variable when logging, or null if it takes typed input. */
export function choicesOf(v: Pick<Variable, 'type' | 'levels'>): string[] | null {
  if (v.type === 'binary') return [...BINARY];
  if (v.type === 'ordinal') {
    const l = levelsOf(v);
    return l.length ? l : null;
  }
  return null;
}

/** Subline tag for a variable type: "mängd i ml", "timer", … ('' for count). */
export function typeTag(v: Pick<Variable, 'type' | 'unit'>): string {
  const t = sv.trackers.tags;
  if (v.type === 'number') return v.unit ? t.numberUnit(v.unit) : t.number;
  return t[v.type];
}

export type Val = true | number | string;

/** Most times one count can be logged in a single entry. */
export const MAX_QTY = 99;

/** How many times a stored count value stands for: true is once, a number is that many times. */
export function countQty(val: Val | undefined): number {
  if (val === undefined) return 0;
  if (typeof val === 'number') return Math.min(MAX_QTY, Math.max(1, Math.round(val)));
  return 1;
}

/** How many occurrences of a variable an entry holds: a count's quantity, otherwise 1 if it is there. */
export function amountOf(v: Pick<Variable, 'type'>, val: Val | undefined): number {
  if (val === undefined) return 0;
  return v.type === 'count' ? countQty(val) : 1;
}

/**
 * Turn a typed/picked raw value into the stored value for a variable, or null
 * if it is not valid (e.g. not a number, empty text, unknown level).
 */
export function toVal(v: Pick<Variable, 'type' | 'levels'>, raw: string | true | undefined): Val | null {
  switch (v.type) {
    case 'count': {
      // Once is stored as true (as before); more than once as the number of times.
      const n = raw === true || raw === undefined ? 1 : Math.round(Number(raw));
      return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_QTY) : true;
    }
    case 'number':
    case 'duration': {
      const n = parseDecimal(String(raw ?? ''));
      return n === null || (v.type === 'duration' && n < 0) ? null : round2(n);
    }
    case 'binary':
      return raw === 'Yes' || raw === 'No' ? raw : null;
    case 'ordinal': {
      const c = choicesOf(v);
      const s = String(raw ?? '').trim();
      return c ? (c.includes(s) ? s : null) : s || null;
    }
    case 'text': {
      const s = String(raw ?? '').trim();
      return s || null;
    }
  }
}

/** Display a stored value: "120 ml", "12 min", "1 h 25 min", "Ja", "Mellan", "text". Empty for count. */
export function valueLabel(v: Pick<Variable, 'type' | 'unit'>, val: Val): string {
  if (v.type === 'count') return countQty(val) > 1 ? `×${countQty(val)}` : '';
  if (val === true) return '';
  if (typeof val === 'number') {
    // An hour or more reads better as hours and minutes: "1 h 25 min".
    if (v.type === 'duration' && val >= 60) {
      const m = Math.round(val);
      return `${Math.floor(m / 60)} h` + (m % 60 ? ` ${m % 60} ${sv.trackers.min}` : '');
    }
    const unit = v.type === 'duration' ? sv.trackers.min : v.unit || '';
    return formatNumber(val) + (unit ? ` ${unit}` : '');
  }
  return v.type === 'binary' ? binaryLabel(val) : val;
}

/** "Kiss + Bajs", "Flaska 120 ml", in variable order. */
export function entryLabel(e: Pick<Entry, 'vals'>, vars: Variable[]): string {
  const byId = new Map(vars.map((v) => [v.id, v]));
  const ids = Object.keys(e.vals).sort((a, b) => (byId.get(a)?.sort ?? 99) - (byId.get(b)?.sort ?? 99));
  return ids
    .map((id) => {
      const v = byId.get(id);
      if (!v) return sv.trackers.removedVariable;
      const val = valueLabel(v, e.vals[id]);
      return v.label + (val ? ` ${val}` : '');
    })
    .join(' + ');
}

/** Position on a 24-hour line, in percent. */
export function dayPercent(d: Date): number {
  return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
}

export const VARIABLE_TYPES: VariableType[] = ['count', 'number', 'duration', 'binary', 'ordinal', 'text'];
export const MAX_VARIABLES = 10;
