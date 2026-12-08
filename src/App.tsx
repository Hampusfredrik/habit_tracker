import { useCallback, useEffect, useState } from 'react';
import { sv } from './i18n/sv';
import { db, requestPersistence } from './db';
import { startOfDay } from './lib/dates';
import { DEFAULT_TAB, hashForTab, tabFromHash, type Tab } from './lib/nav';
import { loadThemePref, resolveDark, saveThemePref, type ThemePref } from './lib/theme';
import { DayHeader } from './components/DayHeader';
import { EmptyState } from './components/EmptyState';
import { SettingsScreen } from './components/SettingsScreen';
import { TabBar } from './components/TabBar';

function useSystemDark(): boolean {
  const q = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

/** Keeps "today" current if the app stays open past midnight. */
function useToday(): Date {
  const [today, setToday] = useState(() => startOfDay(new Date()));
  useEffect(() => {
    const tick = () => {
      const t = startOfDay(new Date());
      setToday((prev) => (prev.getTime() === t.getTime() ? prev : t));
    };
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
}

export default function App() {
  const [tab, setTab] = useState<Tab>(() => tabFromHash(location.hash));
  const [theme, setTheme] = useState<ThemePref>(() => loadThemePref());
  const systemDark = useSystemDark();
  const dark = resolveDark(theme, systemDark);
  const today = useToday();
  const [selected, setSelected] = useState<Date>(today);
  const [editMode, setEditMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [counts, setCounts] = useState({ routines: 0, trackers: 0 });

  // Tabs <-> location.hash (no router; reloads never 404 on GitHub Pages).
  useEffect(() => {
    const onHash = () => setTab(tabFromHash(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const changeTab = useCallback((t: Tab) => {
    setTab(t);
    setEditMode(false);
    const h = t === DEFAULT_TAB && !location.hash ? '' : hashForTab(t);
    if (h && location.hash !== h) history.replaceState(null, '', h);
  }, []);

  // Theme class on <html>, and the browser UI colour.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('ht-dark', dark);
    root.classList.toggle('ht-light', !dark);
    if (theme !== 'system') {
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#0E1014' : '#F6F7F9'));
    } else {
      const metas = document.querySelectorAll('meta[name="theme-color"]');
      metas[0]?.setAttribute('content', '#F6F7F9');
      metas[1]?.setAttribute('content', '#0E1014');
    }
  }, [dark, theme]);

  const chooseTheme = (t: ThemePref) => {
    setTheme(t);
    saveThemePref(t);
  };

  // First run: open the database and ask for persistent storage.
  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await requestPersistence();
      const [r, t] = await Promise.all([
        db.routines.filter((x) => !x.deleted_at).count(),
        db.trackers.filter((x) => !x.deleted_at).count(),
      ]);
      if (alive) {
        setPersisted(p);
        setCounts({ routines: r, trackers: t });
      }
    })().catch(() => alive && setPersisted(false));
    return () => {
      alive = false;
    };
  }, []);

  // If the day rolls over while "today" was selected, follow it.
  useEffect(() => {
    setSelected((s) => (s > today ? today : s));
  }, [today]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const onAdd = () => setToast(sv.comingSoon);

  return (
    <div className="app">
      <main className="screen" key={tab}>
        {tab === 'rutiner' && (
          <>
            <DayHeader
              section={sv.tabs.routines}
              today={today}
              selected={selected}
              onSelect={setSelected}
              editMode={editMode}
              onToggleEdit={() => setEditMode((e) => !e)}
              addLabel={sv.header.addRoutine}
              onAdd={onAdd}
            />
            {counts.routines === 0 && <EmptyState title={sv.empty.routinesTitle} body={sv.empty.routinesBody} />}
          </>
        )}
        {tab === 'loggar' && (
          <>
            <DayHeader
              section={sv.tabs.trackers}
              today={today}
              selected={selected}
              onSelect={setSelected}
              editMode={editMode}
              onToggleEdit={() => setEditMode((e) => !e)}
              addLabel={sv.header.addTracker}
              onAdd={onAdd}
            />
            {counts.trackers === 0 && <EmptyState title={sv.empty.trackersTitle} body={sv.empty.trackersBody} />}
          </>
        )}
        {tab === 'oversikt' && (
          <>
            <h1 className="h1">{sv.tabs.overview}</h1>
            {counts.routines + counts.trackers === 0 && <EmptyState title={sv.empty.overviewTitle} body={sv.empty.overviewBody} />}
          </>
        )}
        {tab === 'installningar' && <SettingsScreen theme={theme} onTheme={chooseTheme} persisted={persisted} />}
      </main>
      <TabBar current={tab} onChange={changeTab} />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
