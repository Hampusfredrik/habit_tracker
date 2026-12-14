// What a tracker's bars on the overview measure: the number of entries, or the
// day's total of one of its number or duration variables. A view choice for
// this phone only, so it is kept in localStorage rather than synced.
import { useCallback, useState } from 'react';
import type { Variable } from '../db';

const KEY = 'overviewBarMeasure';
export const COUNT = 'count';

function load(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** The tracker's variables whose values can be summed per day. */
export function measurable(vars: Variable[]): Variable[] {
  return vars.filter((v) => !v.archived && (v.type === 'duration' || v.type === 'number'));
}

/**
 * The measure in use: the saved choice if it still exists, else the first
 * duration or number variable, else the number of entries.
 */
export function measureOf(saved: string | undefined, vars: Variable[]): Variable | null {
  const m = measurable(vars);
  if (saved === COUNT) return null;
  return m.find((v) => v.id === saved) ?? m[0] ?? null;
}

export function useBarMeasures(): [Record<string, string>, (trackerId: string, measure: string) => void] {
  const [map, setMap] = useState(load);
  const set = useCallback((trackerId: string, measure: string) => {
    setMap((cur) => {
      const next = { ...cur, [trackerId]: measure };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Not remembered; still used now.
      }
      return next;
    });
  }, []);
  return [map, set];
}
