// Date helpers. Weeks start on Monday; weekday index 0 = Monday … 6 = Sunday
// (the same convention as routine.days in the data model).

const LOCALE = 'sv-SE';

/** Weekday letters in Swedish, Monday first. */
export const WEEKDAY_LETTERS = ['M', 'T', 'O', 'T', 'F', 'L', 'S'] as const;

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Local calendar date as YYYY-MM-DD (not UTC). */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** A local date ('YYYY-MM-DD') and time ('HH:MM') as a Date, or null if either is not valid. */
export function fromDayAndTime(day: string, time: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return null;
  const [y, mo, d, h, mi] = [+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]];
  if (h > 23 || mi > 59) return null;
  const out = new Date(y, mo - 1, d, h, mi);
  // Reject dates that roll over (e.g. 2026-02-30).
  return out.getFullYear() === y && out.getMonth() === mo - 1 && out.getDate() === d ? out : null;
}

export function isSameDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b);
}

/** Whole days from a to b (local calendar days; DST-safe). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);
}

/**
 * The 7 days shown in the week strip for a selected day: the last 7 days when
 * it is within them, otherwise the 7-day block before that it falls in.
 */
export function weekWindow(today: Date, selected: Date): Date[] {
  const back = Math.max(0, Math.floor(daysBetween(selected, today) / 7));
  return lastSevenDays(addDays(startOfDay(today), -7 * back));
}

/** The last 7 days, oldest first, ending with `today`. */
export function lastSevenDays(today: Date): Date[] {
  const t = startOfDay(today);
  return Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
}

const longDate = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
const weekdayName = new Intl.DateTimeFormat(LOCALE, { weekday: 'long' });
const time24 = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "tisdag 8 december" */
export function formatLongDate(d: Date): string {
  return longDate.format(d);
}

/** "tisdag" */
export function formatWeekday(d: Date): string {
  return weekdayName.format(d);
}

/** "Tisdag" */
export function capitalize(s: string): string {
  return s.charAt(0).toLocaleUpperCase(LOCALE) + s.slice(1);
}

/** "21:48" */
export function formatTime(d: Date): string {
  return time24.format(d);
}

const SHORT_MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** "8 dec" */
export function formatShortDate(d: Date): string {
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}
