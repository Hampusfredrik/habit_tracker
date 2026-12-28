import { useCallback, useEffect, useMemo, useState } from 'react';
import { sv } from './i18n/sv';
import { requestPersistence } from './db';
import type { Routine, Tracker } from './db';
import { dayKey, formatLongDate, startOfDay, weekWindow } from './lib/dates';
import { useEntries, useTimers, useTrackers, useVariables } from './data/trackers';
import { useNow } from './lib/useNow';
import { TrackersView } from './components/TrackersView';
import { ArchivedTrackers } from './components/ArchivedTrackers';
import { TrackerSheet } from './components/TrackerSheet';
import { WeekStrip } from './components/WeekStrip';
import { ChevronLeftIcon } from './components/Icons';
import { isDone, planned } from './lib/routines';
import { useDoneSlots, useRoutines } from './data/routines';
import { RoutinesView } from './components/RoutinesView';
import { RoutineSheet } from './components/RoutineSheet';
import { defaultTab, hashForTab, tabFromHash, type Tab } from './lib/nav';
import { Dashboard } from './components/Dashboard';
import { RoutinesSide } from './components/RoutinesSide';
import { loadThemePref, resolveDark, saveThemePref, type ThemePref } from './lib/theme';
import { hideToast, showToast, useToast } from './lib/toast';
import { DayHeader } from './components/DayHeader';
import { EmptyState } from './components/EmptyState';
import { SettingsScreen } from './components/SettingsScreen';
import { OverviewScreen } from './components/OverviewScreen';
import { ExportSheet } from './components/ExportSheet';
import { FULL_CARD_MAX } from './components/TrackersView';
import { SideBar, TabBar } from './components/TabBar';
import { startSync } from './sync/controller';
import { isSharedIn, useAccount } from './data/account';
import { SharedInSheet } from './components/SharedInSheet';
import { NewCategory, TodoView } from './components/TodoView';
import { TodoSheet } from './components/TodoSheet';
import { TodoCategoriesSheet } from './components/TodoCategoriesSheet';
import { fixSubtaskCategories, useTodoCategories, useTodos } from './data/todos';
import { subtasksByParent } from './lib/todos';
import type { Todo } from './db';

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
  const toast = useToast();
  const setToast = (msg: string) => showToast(msg);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const routines = useRoutines();
  const doneSlots = useDoneSlots();
  const trackers = useTrackers();
  const variables = useVariables();
  const entries = useEntries();
  const timers = useTimers() ?? {};
  // Archived trackers are hidden everywhere but in their own section at the end of the Trackers tab.
  const activeTrackers = useMemo(() => trackers?.filter((t) => !t.archived_at), [trackers]);
  const archivedTrackers = useMemo(() => trackers?.filter((t) => !!t.archived_at) ?? [], [trackers]);
  const trackerCount = activeTrackers?.length ?? 0;
  const anyTimer = Object.keys(timers).length > 0;
  // Tick every second while a timer runs (elapsed time), otherwise every 30 s ("2 min sedan").
  const now = useNow(anyTimer ? 1000 : 30_000);
  // Att göra: the list, its categories, and the sheets for one item and for the categories.
  const todos = useTodos();
  const todoCategories = useTodoCategories();
  const [todoSheet, setTodoSheet] = useState<{ todo: Todo | null; category?: string | null } | null>(null);
  const [categorySheet, setCategorySheet] = useState(false);
  // Tracker shown on its own screen (trackers with more than 3 variables).
  const [openTracker, setOpenTracker] = useState<string | null>(null);
  // Add/edit sheet. item null = new.
  const [sheet, setSheet] = useState<
    { kind: 'routine'; item: Routine | null; name?: string } | { kind: 'tracker'; item: Tracker | null; name?: string } | null
  >(null);
  const account = useAccount();
  const sharedIn = !!sheet?.item && isSharedIn(sheet.item, account);
  // Tracker being exported (Overview → Exportera).
  const [exportId, setExportId] = useState<string | null>(null);

  // Tabs <-> location.hash (no router; reloads never 404 on GitHub Pages).
  useEffect(() => {
    const onHash = () => setTab(tabFromHash(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const changeTab = useCallback((t: Tab) => {
    setTab(t);
    setOpenTracker(null);
    const h = t === defaultTab() && !location.hash ? '' : hashForTab(t);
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

  // Sync (only if configured at build time; otherwise no network calls).
  useEffect(() => {
    // Older subtasks get their to-do's category first, so they are uploaded (and shared) with it.
    void fixSubtaskCategories().catch(() => 0).then(() => startSync());
  }, []);

  // First run: open the database and ask for persistent storage.
  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await requestPersistence();
      if (alive) setPersisted(p);
    })().catch(() => alive && setPersisted(false));
    return () => {
      alive = false;
    };
  }, []);

  // If the day rolls over while "today" was selected, follow it.
  useEffect(() => {
    setSelected((s) => (s > today ? today : s));
  }, [today]);

  // A tracker screen whose tracker was deleted closes itself.
  useEffect(() => {
    if (openTracker && activeTrackers && !activeTrackers.some((t) => t.id === openTracker)) setOpenTracker(null);
  }, [openTracker, activeTrackers]);
  const openTrackerObj = activeTrackers?.find((t) => t.id === openTracker);
  const exportTracker = exportId ? trackers?.find((t) => t.id === exportId) : undefined;
  const routineCount = routines?.length ?? 0;

  // Week strip dots: days where every planned routine was done.
  const doneDays = new Set<string>();
  if (routines && doneSlots) {
    for (const d of weekWindow(today, selected)) {
      const p = routines.filter((r) => planned(r, d));
      if (p.length && p.every((r) => isDone(r, doneSlots.get(r.id) ?? new Set(), d))) doneDays.add(dayKey(d));
    }
  }

  return (
    <div className="app">
      <main className={'screen' + (tab === 'start' ? ' wide' : '')} key={tab}>
        {tab === 'start' && routines && doneSlots && todos && todoCategories && activeTrackers && variables && entries && (
          <Dashboard routines={routines} done={doneSlots} todos={todos} categories={todoCategories} trackers={activeTrackers}
            variables={variables} entries={entries} today={today} now={new Date(now)}
            onEditRoutine={(r) => setSheet({ kind: 'routine', item: r })}
            onAddRoutine={() => setSheet({ kind: 'routine', item: null })}
            onAddTodo={() => setTodoSheet({ todo: null })}
            onEditTodo={(t) => setTodoSheet({ todo: t })}
            onOpenTracker={(t) => {
              setSelected(today);
              changeTab('trackers');
              const active = variables.filter((v) => v.tracker_id === t.id && !v.archived).length;
              if (active > FULL_CARD_MAX) setOpenTracker(t.id);
            }}
            onGo={changeTab} />
        )}
        {tab === 'rutiner' && (
          <div className="split">
            <div className="split-main">
            <DayHeader
              section={sv.tabs.routines}
              today={today}
              selected={selected}
              onSelect={setSelected}
              addLabel={sv.header.addRoutine}
              onAdd={() => setSheet({ kind: 'routine', item: null })}
              doneDays={doneDays}
            />
            {routines && routineCount === 0 && <EmptyState title={sv.empty.routinesTitle} body={sv.empty.routinesBody} />}
            {routines && doneSlots && routineCount > 0 && (
              <RoutinesView routines={routines} done={doneSlots} selected={selected} today={today} onEdit={(r) => setSheet({ kind: 'routine', item: r })} />
            )}
            </div>
            {routines && doneSlots && routineCount > 0 && (
              <RoutinesSide routines={routines} done={doneSlots} today={today} onEdit={(r) => setSheet({ kind: 'routine', item: r })} />
            )}
          </div>
        )}
        {tab === 'trackers' && (
          <>
            {openTrackerObj ? (
              <>
                <div className="detail-head">
                  <button type="button" className="back-btn" onClick={() => setOpenTracker(null)}>
                    <ChevronLeftIcon />
                    {sv.trackers.back}
                  </button>
                  <span className="kicker">{formatLongDate(selected)}</span>
                  <h1 className="h1">{openTrackerObj.name}</h1>
                </div>
                <WeekStrip today={today} selected={selected} onSelect={setSelected} doneDays={doneDays} />
              </>
            ) : (
              <DayHeader
                section={sv.tabs.trackers}
                today={today}
                selected={selected}
                onSelect={setSelected}
                addLabel={sv.header.addTracker}
                onAdd={() => setSheet({ kind: 'tracker', item: null })}
                doneDays={doneDays}
              />
            )}
            {activeTrackers && variables && entries && trackerCount > 0 && (
              <TrackersView trackers={activeTrackers} variables={variables} entries={entries} timers={timers} selected={selected} now={now}
                dark={dark} openId={openTrackerObj ? openTrackerObj.id : null}
                onOpen={(id) => setOpenTracker(id)} onEdit={(t) => setSheet({ kind: 'tracker', item: t })} />
            )}
            {trackers && trackerCount === 0 && <EmptyState title={sv.empty.trackersTitle} body={sv.empty.trackersBody} />}
            {!openTrackerObj && <ArchivedTrackers trackers={archivedTrackers} onEdit={(t) => setSheet({ kind: 'tracker', item: t })} />}
          </>
        )}
        {tab === 'attgora' && todos && todoCategories && (
          <>
            <TodoView todos={todos} categories={todoCategories} now={new Date(now)}
              onAdd={(category) => setTodoSheet({ todo: null, category })} onEdit={(t) => setTodoSheet({ todo: t })} onManage={() => setCategorySheet(true)} />
            {todos.length === 0 && todoCategories.length === 0 && <EmptyState title={sv.todo.emptyTitle} body={sv.todo.emptyBody} />}
            {todos.length === 0 && todoCategories.length === 0 && <NewCategory />}
          </>
        )}
        {tab === 'oversikt' && (
          <>
            {routines && trackers && routineCount + trackerCount === 0 && (
              <>
                <h1 className="h1">{sv.tabs.overview}</h1>
                <EmptyState title={sv.empty.overviewTitle} body={sv.empty.overviewBody} />
              </>
            )}
            {routines && doneSlots && trackers && variables && entries && routineCount + trackerCount > 0 && (
              <OverviewScreen routines={routines} done={doneSlots} trackers={activeTrackers ?? []} variables={variables} entries={entries}
                today={today} dark={dark}
                onEditRoutine={(r) => setSheet({ kind: 'routine', item: r })}
                onEditTracker={(t) => setSheet({ kind: 'tracker', item: t })}
                onExport={(t) => setExportId(t.id)}
                onOpenDay={(t, day) => {
                  setSelected(day);
                  changeTab('trackers');
                  const active = (variables ?? []).filter((v) => v.tracker_id === t.id && !v.archived).length;
                  if (active > FULL_CARD_MAX) setOpenTracker(t.id);
                }} />
            )}
          </>
        )}
        {tab === 'installningar' && <SettingsScreen theme={theme} onTheme={chooseTheme} persisted={persisted} />}
      </main>
      <TabBar current={tab} onChange={changeTab} />
      <SideBar current={tab} onChange={changeTab} />
      {todoSheet && todoCategories && (
        <TodoSheet key={'d' + (todoSheet.todo?.id ?? 'new')} todo={todoSheet.todo} categories={todoCategories} today={today}
          subtasks={todoSheet.todo && todos ? (subtasksByParent(todos).get(todoSheet.todo.id) ?? []) : []}
          initialCategory={todoSheet.category ?? null}
          onClose={() => setTodoSheet(null)} />
      )}
      {categorySheet && todoCategories && <TodoCategoriesSheet categories={todoCategories} onClose={() => setCategorySheet(false)} />}
      {sheet?.item && sharedIn && (
        <SharedInSheet key={'s' + sheet.item.id} kind={sheet.kind} item={sheet.item} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'routine' && !sharedIn && (
        <RoutineSheet
          key={'r' + (sheet.item?.id ?? 'new')}
          routine={sheet.item}
          today={today}
          initialName={sheet.name}
          onClose={() => setSheet(null)}
          onSaved={(_, isNew) => { if (isNew && tab !== 'start') { setSelected(today); changeTab('rutiner'); } }}
          onToast={setToast}
        />
      )}
      {sheet?.kind === 'tracker' && !sharedIn && (
        <TrackerSheet
          key={'t' + (sheet.item?.id ?? 'new')}
          tracker={sheet.item}
          variables={sheet.item ? (variables ?? []).filter((v) => v.tracker_id === sheet.item!.id) : []}
          dark={dark}
          initialName={sheet.name}
          onClose={() => setSheet(null)}
          onSaved={(_, isNew) => { if (isNew) { setSelected(today); changeTab('trackers'); } }}
          onToast={setToast}
        />
      )}
      {exportTracker && (
        <ExportSheet
          key={exportTracker.id}
          tracker={exportTracker}
          variables={(variables ?? []).filter((v) => v.tracker_id === exportTracker.id)}
          entries={(entries ?? []).filter((e) => e.tracker_id === exportTracker.id)}
          today={today}
          onClose={() => setExportId(null)}
        />
      )}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" className="toast-action" onClick={() => { const a = toast.action!; hideToast(); void a.run(); }}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
