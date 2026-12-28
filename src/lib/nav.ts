// Tabs are plain app state, mirrored to location.hash so a reload on
// GitHub Pages never hits a 404 (no router, no path-based URLs).

export const TABS = ['rutiner', 'trackers', 'attgora', 'oversikt', 'installningar'] as const;
export type Tab = (typeof TABS)[number];
export const DEFAULT_TAB: Tab = 'rutiner';

export function tabFromHash(hash: string): Tab {
  let key = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if (key === 'loggar') key = 'trackers'; // old name of the tab
  return (TABS as readonly string[]).includes(key) ? (key as Tab) : DEFAULT_TAB;
}

export function hashForTab(tab: Tab): string {
  return `#/${tab}`;
}
