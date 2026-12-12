// Which trackers are minimised on the Trackers tab. A layout choice for this
// phone only, so it is kept in localStorage rather than synced.
import { useCallback, useState } from 'react';

const KEY = 'trackerCollapsed';

function load(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function useCollapsedTrackers(): [Set<string>, (id: string) => void] {
  const [set, setSet] = useState(load);
  const toggle = useCallback((id: string) => {
    setSet((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]));
      } catch {
        // Storage full or blocked: it just isn't remembered.
      }
      return next;
    });
  }, []);
  return [set, toggle];
}
