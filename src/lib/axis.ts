// The y-axis of the overview's bar charts: a rounded top value and a few
// evenly spaced ticks, so a bar's height can be read off roughly.
import { formatNumber } from './trackers';

export interface Axis {
  max: number; // the value at the top of the chart
  ticks: number[]; // from 0 up to max, evenly spaced
}

// Steps for minutes, so ticks fall on whole quarters, hours and days.
const MINUTE_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440];

function niceStep(raw: number, minutes: boolean): number {
  if (minutes) {
    const s = MINUTE_STEPS.find((x) => x >= raw);
    if (s) return s;
  }
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/**
 * An axis for values up to `max`, with at most `count` steps above zero.
 * With `whole`, steps are whole numbers, so a count never gets a "1,5" tick.
 */
export function niceAxis(max: number, minutes = false, whole = true, count = 3): Axis {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const raw = niceStep(max / count, minutes);
  const step = whole ? Math.max(1, raw) : raw;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
  return { max: top, ticks };
}

/** A tick label: "45 min", "2 h", "1,5 h" for minutes; the number otherwise. */
export function tickLabel(v: number, minutes: boolean): string {
  if (!minutes || v === 0) return formatNumber(v);
  if (v < 60) return `${formatNumber(v)} min`;
  return `${formatNumber(Math.round((v / 60) * 10) / 10)} h`;
}
