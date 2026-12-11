// Runs sync in the app: on start, when the app comes back to the foreground,
// when the network returns, about 2 s after local edits, and on "Synka nu".
// Without the build-time config it does nothing and makes no network calls.

import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { db } from '../db';
import { newId } from '../data/routines';
import { syncConfig } from './config';
import { dirtyCount, ensureHousehold, forgetSync, loadState, syncOnce, type SyncState } from './engine';
import type { Remote, Share, SharedIn, ShareKind } from './remote';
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

  const onSession = (uid: string | null, email: string | null) => {
    const changed = uid !== userId;
    userId = uid;
    if (changed) state = null;
    set({ email, ready: true });
    if (uid && changed) void syncNow();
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

export async function signIn(email: string, password: string): Promise<SignInError | null> {
  if (!client) return 'other';
  return sbSignIn(client, email, password);
}

/** Sign out. The data stays on this phone; it just stops syncing. */
export async function signOut(): Promise<void> {
  if (!client) return;
  await client.auth.signOut();
  await forgetSync(db);
  state = null;
  set({ email: null, lastSyncedAt: null, householdId: null, error: null, errorText: null });
}

export function getRemote(): Remote | null {
  return remote;
}

// ---- Sharing single routines and trackers ----------------------------------

export type ShareResult = 'ok' | 'self' | 'exists' | 'offline' | 'failed';

/** Share one of your routines or trackers with an email address. */
export async function shareItem(kind: ShareKind, itemId: string, email: string): Promise<ShareResult> {
  const address = email.trim().toLowerCase();
  if (!remote || !userId) return 'failed';
  if (address === status.email?.toLowerCase()) return 'self';
  // The item must be on the server before it can be shared.
  const table = kind === 'routine' ? db.routines : db.trackers;
  const before = await table.get(itemId);
  if (!before?.household_id || before.dirty) await syncNow();
  const item = await table.get(itemId);
  const own = state?.householdId;
  if (!item || !own || item.household_id !== own || item.dirty) return status.error === 'offline' ? 'offline' : 'failed';
  try {
    const existing = await remote.shares(kind, itemId);
    if (existing.some((s) => s.email === address)) return 'exists';
    await remote.share(kind, itemId, own, address);
    return 'ok';
  } catch (err) {
    return isOffline(err) ? 'offline' : 'failed';
  }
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
