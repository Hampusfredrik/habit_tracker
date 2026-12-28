import type { ReactNode } from 'react';
import { sv } from '../i18n/sv';
import type { Tab } from '../lib/nav';
import { HomeIcon, OverviewIcon, RoutinesIcon, SettingsIcon, TodoIcon, TrackersIcon } from './Icons';

const ITEMS: { tab: Tab; label: string; icon: ReactNode }[] = [
  { tab: 'rutiner', label: sv.tabs.routines, icon: <RoutinesIcon /> },
  { tab: 'trackers', label: sv.tabs.trackers, icon: <TrackersIcon /> },
  { tab: 'attgora', label: sv.tabs.todo, icon: <TodoIcon /> },
  { tab: 'oversikt', label: sv.tabs.overview, icon: <OverviewIcon /> },
  { tab: 'installningar', label: sv.tabs.settings, icon: <SettingsIcon /> },
];

/** On a computer: the menu down the left side, with the start page first. */
export function SideBar({ current, onChange }: { current: Tab; onChange: (t: Tab) => void }) {
  const items = [{ tab: 'start' as Tab, label: sv.tabs.start, icon: <HomeIcon /> }, ...ITEMS];
  return (
    <nav className="sidebar" aria-label={sv.nav.aria}>
      <div className="sidebar-brand">
        <span className="sidebar-logo" aria-hidden="true"><RoutinesIcon /></span>
        {sv.appName}
      </div>
      {items.map((it) => (
        <button key={it.tab} type="button" className="side-item" aria-current={current === it.tab ? 'page' : undefined} onClick={() => onChange(it.tab)}>
          {it.icon}
          {it.label}
        </button>
      ))}
    </nav>
  );
}

export function TabBar({ current, onChange }: { current: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label={sv.nav.aria}>
      {ITEMS.map((it) => (
        <button
          key={it.tab}
          type="button"
          className="tab"
          aria-current={current === it.tab ? 'page' : undefined}
          onClick={() => onChange(it.tab)}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </nav>
  );
}
