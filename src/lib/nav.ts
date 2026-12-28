import { useSyncExternalStore } from 'react';

// Tabs are plain app state, mirrored to location.hash so a reload on
// GitHub Pages never hits a 404 (no router, no path-based URLs).

export const TABS = ['start', 'rutiner', 'trackers', 'attgora', 'oversikt', 'installningar'] as const;
export type Tab = (typeof TABS)[number];
export const DEFAULT_TAB: Tab = 'rutiner';
/** Wide enough for the sidebar and the start page (the dashboard). */
export const WIDE_QUERY = '(min-width: 1024px)';

export function isWide(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(WIDE_QUERY).matches;
}

/** The start page on a computer, Rutiner on a phone. */
export function defaultTab(wide = isWide()): Tab {
  return wide ? 'start' : DEFAULT_TAB;
}

export function tabFromHash(hash: string, wide = isWide()): Tab {
  let key = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if (key === 'loggar') key = 'trackers'; // old name of the tab
  return (TABS as readonly string[]).includes(key) ? (key as Tab) : defaultTab(wide);
}

export function hashForTab(tab: Tab): string {
  return `#/${tab}`;
}

/** Is the window wide enough for the computer layout (follows resizing). */
export function useWide(): boolean {
  return useSyncExternalStore(
    (on) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const m = window.matchMedia(WIDE_QUERY);
      m.addEventListener('change', on);
      return () => m.removeEventListener('change', on);
    },
    isWide,
    () => false,
  );
}
