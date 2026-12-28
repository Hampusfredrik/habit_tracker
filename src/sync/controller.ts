// Runs sync in the app: on start, when the app comes back to the foreground,
// when the network returns, about 2 s after local edits, and on "Synka nu".
// Without the build-time config it does nothing and makes no network calls.

import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { db } from '../db';
import { newId } from '../data/routines';
import { syncConfig } from './config';
import { addContacts, loadAllContacts, mergeRemote, missingEmails, onContactsChange, storeContacts } from './contacts';
import { dirtyCount, ensureHousehold, forgetSync, isNews, loadState, syncOnce, TABLES, type SyncState } from './engine';
import type { Person, Remote, Share, SharedIn, ShareKind } from './remote';
import { getClient, signIn as sbSignIn, supabaseRemote, type SignInError, type SupabaseClient } from './supabase';

export interface SyncStatus {
  configured: boolean;
  ready: boolean; // session checked
  email: string | null; // signed in as
  syncing: boolean;
  lastSyncedAt: string | null;
  error: null | 'offline' | 'other';
  errorText: string | null;
  householdId: string | null;
}

const EDIT_DEBOUNCE_MS = 2000;
/** Changes announced by the server usually come in a burst (one per row): sync once after it. */
const LIVE_DEBOUNCE_MS = 400;

let status: SyncStatus = {
  configured: syncConfig() !== null,
  ready: false,
  email: null,
  syncing: false,
  lastSyncedAt: null,
  error: null,
  errorText: null,
  householdId: null,
};
const listeners = new Set<() => void>();
function set(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

let client: SupabaseClient | null = null;
let remote: Remote | null = null;
let userId: string | null = null;
let state: SyncState | null = null;
let running: Promise<void> | null = null;
let again = false;
let editTimer: number | undefined;
let started = false;

function isOffline(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return err instanceof TypeError || /fetch|network/i.test(String((err as Error)?.message ?? err));
}

async function runOnce(): Promise<void> {
  if (!remote || !userId) return;
  set({ syncing: true });
  try {
    state ??= await ensureHousehold(db, remote, userId, newId);
    await syncOnce(db, remote, state);
    state = await loadState(db);
    await processPendingShares();
    void syncContacts();
    set({ syncing: false, error: null, errorText: null, lastSyncedAt: state?.lastSyncedAt ?? null, householdId: state?.householdId ?? null });
  } catch (err) {
    set({ syncing: false, error: isOffline(err) ? 'offline' : 'other', errorText: err instanceof Error ? err.message : String(err) });
  }
}

/** Sync now; if a sync is already running, run once more after it. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runOnce();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Start sync if it is configured. Safe to call more than once. */
export async function startSync(): Promise<void> {
  const cfg = syncConfig();
  if (!cfg || started) {
    if (!cfg) set({ ready: true });
    return;
  }
  started = true;
  client = await getClient(cfg);
  remote = supabaseRemote(client);
  const saved = await loadState(db);
  set({ lastSyncedAt: saved?.lastSyncedAt ?? null, householdId: saved?.householdId ?? null });

  onContactsChange(() => void syncContacts());
  const onSession = (uid: string | null, email: string | null) => {
    const changed = uid !== userId;
    userId = uid;
    if (changed) state = null;
    set({ email, ready: true });
    if (uid && changed) void syncNow();
    if (changed) listen(uid);
    // Keep this phone's push subscription (and time zone) current for reminders.
    if (uid && changed) void import('../push/push').then((m) => m.refreshDevice());
  };
  const { data } = await client.auth.getSession();
  onSession(data.session?.user.id ?? null, data.session?.user.email ?? null);
  client.auth.onAuthStateChange((_event, session) => {
    // Supabase advises against awaiting other calls inside this callback.
    setTimeout(() => onSession(session?.user.id ?? null, session?.user.email ?? null), 0);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && userId) void syncNow();
  });
  window.addEventListener('online', () => userId && void syncNow());
  // Local edits mark rows dirty; sync a moment after the last one.
  liveQuery(() => dirtyCount(db)).subscribe({
    next: (n) => {
      if (!n || !userId) return;
      window.clearTimeout(editTimer);
      editTimer = window.setTimeout(() => void syncNow(), EDIT_DEBOUNCE_MS);
    },
  });
}

// ---- Live updates -----------------------------------------------------------
// Supabase Realtime announces changes to the synced tables (Postgres Changes,
// which only sends a user the rows their row-level security lets them read).
// An announcement just starts a sync; the sync engine does the merging.
// https://supabase.com/docs/guides/realtime/postgres-changes

let channel: ReturnType<SupabaseClient['channel']> | null = null;
let liveTimer: number | undefined;

function listen(uid: string | null): void {
  if (!client) return;
  if (channel) {
    void client.removeChannel(channel);
    channel = null;
  }
  if (!uid) return;
  let ch = client.channel(`habit-live-${uid}`);
  for (const t of TABLES) {
    ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t.remote }, (payload) => {
      const row = (payload.new && Object.keys(payload.new).length ? payload.new : null) as { id?: unknown; updated_at?: unknown } | null;
      void isNews(db, t.remote, row).then((news) => {
        if (!news || !userId) return;
        window.clearTimeout(liveTimer);
        liveTimer = window.setTimeout(() => void syncNow(), LIVE_DEBOUNCE_MS);
      });
    });
  }
  channel = ch.subscribe();
}

export async function signIn(email: string, password: string): Promise<SignInError | null> {
  if (!client) return 'other';
  return sbSignIn(client, email, password);
}

/** Sign out. The data stays on this phone; it just stops syncing. */
export async function signOut(): Promise<void> {
  if (!client) return;
  // While still signed in: this phone should stop getting the account's reminders.
  await (await import('../push/push')).forgetDevice();
  await client.auth.signOut();
  await forgetSync(db);
  state = null;
  set({ email: null, lastSyncedAt: null, householdId: null, error: null, errorText: null });
}

/** The signed-in client, for reminders (push). */
export function pushContext(): { client: SupabaseClient; userId: string } | null {
  return client && userId ? { client, userId } : null;
}

export function getRemote(): Remote | null {
  return remote;
}

// ---- Sharing single routines and trackers ----------------------------------

export type ShareResult = 'ok' | 'self' | 'exists' | 'offline' | 'failed';

// Shares chosen while creating a routine or tracker. The item has to be on the
// server first, so they wait in a queue (on the phone) and go out after a sync.

export const PENDING_SHARES_KEY = 'pendingShares';
interface PendingShare {
  kind: ShareKind;
  itemId: string;
  email: string;
}
/** Emails that could not be shared (not offline: refused), per item. */
const shareFailures = new Map<string, string[]>();

async function loadPending(): Promise<PendingShare[]> {
  return ((await db.meta.get(PENDING_SHARES_KEY))?.value as PendingShare[] | undefined) ?? [];
}

async function processPendingShares(): Promise<void> {
  const list = await loadPending();
  if (!list.length || !remote || !state) return;
  const left: PendingShare[] = [];
  for (const p of list) {
    const item = await tableFor(p.kind).get(p.itemId);
    if (!item || item.deleted_at) continue;
    if (item.household_id !== state.householdId || item.dirty) {
      left.push(p); // not uploaded yet
      continue;
    }
    try {
      const existing = await remote.shares(p.kind, p.itemId);
      if (!existing.some((x) => x.email === p.email)) await remote.share(p.kind, p.itemId, state.householdId, p.email);
    } catch (err) {
      if (isOffline(err)) left.push(p);
      else shareFailures.set(p.itemId, [...(shareFailures.get(p.itemId) ?? []), p.email]);
    }
  }
  await db.meta.put({ key: PENDING_SHARES_KEY, value: left });
}

/** The local table of a kind of item that can be shared. */
function tableFor(kind: ShareKind) {
  return kind === 'routine' ? db.routines : kind === 'tracker' ? db.trackers : db.todoCategories;
}

export type NewShareResult = { status: 'ok' | 'queued' | 'failed'; emails: string[] };

/**
 * Share a routine or tracker that was just created: queue the emails, sync,
 * and report whether they went out, are waiting for a connection, or failed.
 */
export async function shareNewItem(kind: ShareKind, itemId: string, emails: string[]): Promise<NewShareResult> {
  const own = status.email?.toLowerCase();
  const clean = [...new Set(emails.map((e) => e.trim().toLowerCase()))].filter((e) => e && e !== own);
  if (!clean.length) return { status: 'ok', emails: [] };
  await db.transaction('rw', db.meta, async () => {
    const cur = ((await db.meta.get(PENDING_SHARES_KEY))?.value as PendingShare[] | undefined) ?? [];
    await db.meta.put({ key: PENDING_SHARES_KEY, value: [...cur, ...clean.map((email) => ({ kind, itemId, email }))] });
  });
  if (remote && userId) await syncNow();
  const failed = shareFailures.get(itemId) ?? [];
  shareFailures.delete(itemId);
  if (failed.length) return { status: 'failed', emails: failed };
  const waiting = (await loadPending()).filter((p) => p.itemId === itemId).map((p) => p.email);
  return waiting.length ? { status: 'queued', emails: waiting } : { status: 'ok', emails: clean };
}

/** Share one of your routines or trackers with an email address. */
export async function shareItem(kind: ShareKind, itemId: string, email: string): Promise<ShareResult> {
  const address = email.trim().toLowerCase();
  if (!remote || !userId) return 'failed';
  if (address === status.email?.toLowerCase()) return 'self';
  // The item must be on the server before it can be shared.
  const table = tableFor(kind);
  const before = await table.get(itemId);
  if (!before?.household_id || before.dirty) await syncNow();
  const item = await table.get(itemId);
  const own = state?.householdId;
  if (!item || !own || item.household_id !== own || item.dirty) return status.error === 'offline' ? 'offline' : 'failed';
  try {
    const existing = await remote.shares(kind, itemId);
    if (existing.some((s) => s.email === address)) return 'exists';
    await remote.share(kind, itemId, own, address);
    await addContacts([{ email: address }]);
    return 'ok';
  } catch (err) {
    return isOffline(err) ? 'offline' : 'failed';
  }
}

// ---- Saved people (names for the emails you share with) -------------------

let contactsRun: Promise<void> | null = null;
let contactsAgain = false;

/**
 * Sync the saved people with the server: add everyone you have shared with,
 * push changes made on this phone, take newer ones from your other phones.
 */
export function syncContacts(): Promise<void> {
  if (!remote || !userId) return Promise.resolve();
  if (contactsRun) {
    contactsAgain = true;
    return contactsRun;
  }
  contactsRun = (async () => {
    do {
      contactsAgain = false;
      try {
        await syncContactsOnce(remote!, userId!);
      } catch {
        // Offline or refused: this phone's list stays and is pushed next time.
      }
    } while (contactsAgain && remote && userId);
  })().finally(() => {
    contactsRun = null;
  });
  return contactsRun;
}

async function syncContactsOnce(r: Remote, me: string): Promise<void> {
  const [shared, server] = await Promise.all([r.sharedWith(me), r.contacts()]);
  const local = await loadAllContacts();
  const now = new Date().toISOString();
  const withShared = [...local, ...missingEmails([...local, ...server], shared).map((email) => ({ email, name: '', updated_at: now }))];
  const { push } = mergeRemote(withShared, server);
  if (push.length) await r.putContacts(me, push);
  // Merge again with what is on the phone now, in case it changed meanwhile.
  await db.transaction('rw', db.meta, async () => {
    const latest = await loadAllContacts();
    const extra = withShared.filter((c) => !latest.some((l) => l.email === c.email));
    await storeContacts(mergeRemote([...latest, ...extra], server).merged);
  });
}

/** Who one of your items is shared with. */
export async function listShares(kind: ShareKind, itemId: string): Promise<Share[] | null> {
  if (!remote || !userId) return null;
  try {
    return await remote.shares(kind, itemId);
  } catch {
    return null;
  }
}

/** Stop sharing (owner), or leave something shared with you; it then disappears from this phone. */
export async function unshare(shareId: string, leaving = false): Promise<boolean> {
  if (!remote) return false;
  try {
    await remote.unshare(shareId);
    if (leaving) await syncNow();
    return true;
  } catch {
    return false;
  }
}

/** What others share with you, as of the last sync. */
export function useSharedIn(): SharedIn[] {
  return useLiveQuery(async () => (await loadState(db))?.shared ?? [], []) ?? [];
}

// ---- Feedback ---------------------------------------------------------------

export const FEEDBACK_MAX = 4000;

/** Send feedback written in Settings. Needs sign-in and a connection. */
export async function sendFeedback(message: string): Promise<'ok' | 'offline' | 'failed'> {
  const text = message.trim().slice(0, FEEDBACK_MAX);
  if (!remote || !userId || !text) return 'failed';
  try {
    await remote.sendFeedback(text, __APP_VERSION__);
    return 'ok';
  } catch (err) {
    return isOffline(err) ? 'offline' : 'failed';
  }
}

/** Per shared routine or tracker, the other people in it, as of the last sync. */
export function useSharedPeople(): Record<string, Person[]> {
  return useLiveQuery(async () => (await loadState(db))?.people ?? {}, []) ?? {};
}

/** The signed-in user's id (as of the last sync), or null. */
export function useMyUserId(): string | null {
  return useLiveQuery(async () => (await loadState(db))?.userId ?? null, []) ?? null;
}
