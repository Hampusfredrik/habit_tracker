// What the overview's averages are taken over, remembered on this phone.
import { useCallback, useState } from 'react';
import { AVG_MODES, type AvgMode } from './describe';

const KEY = 'overviewAvgMode';

function load(): AvgMode {
  try {
    const v = localStorage.getItem(KEY);
    return AVG_MODES.includes(v as AvgMode) ? (v as AvgMode) : 'day';
  } catch {
    return 'day';
  }
}

export function useAvgMode(): [AvgMode, (m: AvgMode) => void] {
  const [mode, setMode] = useState<AvgMode>(load);
  const set = useCallback((m: AvgMode) => {
    setMode(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      // Not remembered; still used now.
    }
  }, []);
  return [mode, set];
}
