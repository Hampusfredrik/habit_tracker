// Supabase implementation of Remote, plus sign-in with email and password.
// supabase-js is imported lazily, so the app only loads it when sync is on.
// Docs: https://supabase.com/docs/reference/javascript/introduction

import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { SyncConfig } from './config';
import type { Contact } from './contacts';
import type { Access, Cursor, Person, Remote, RemoteTable, Row, Share, ShareKind } from './remote';

let clientPromise: Promise<SupabaseClient> | null = null;

export function getClient(cfg: SyncConfig): Promise<SupabaseClient> {
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(cfg.url, cfg.key, {
      // The session is kept in this app's own storage (the Home Screen app's on iPhone).
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'habit-auth' },
    }),
  );
  return clientPromise;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async upsert(table: RemoteTable, rows: Row[]) {
      const { error } = await sb.from(table).upsert(rows, { onConflict: 'id' });
      fail(error);
    },
    async pull(table: RemoteTable, householdId: string, after: Cursor | null, limit: number) {
      let q = sb.from(table).select('*').eq('household_id', householdId);
      if (after) {
        // Keyset paging on (server_updated_at, id): rows written in one
        // transaction share a server time, so the id breaks ties.
        const ts = JSON.stringify(after.ts);
        q = q.or(`server_updated_at.gt.${ts},and(server_updated_at.eq.${ts},id.gt.${after.id})`);
      }
      const { data, error } = await q.order('server_updated_at').order('id').limit(limit);
      fail(error);
      return (data ?? []) as Row[];
    },
    async access() {
      const { data, error } = await sb.rpc('habit_accept_shares');
      fail(error);
      const a = (data ?? {}) as Partial<Access>;
      return { households: (a.households ?? []).map(String), shared: a.shared ?? [] };
    },
    async createHousehold(id: string) {
      const { error } = await sb.rpc('habit_create_household', { hid: id });
      fail(error);
    },
    async shares(kind: ShareKind, itemId: string) {
      const { data, error } = await sb.from('habit_shares').select('id,email,accepted_at').eq(`${kind}_id`, itemId).order('created_at');
      fail(error);
      return (data ?? []) as Share[];
    },
    async share(kind: ShareKind, itemId: string, householdId: string, email: string) {
      const { data: u } = await sb.auth.getUser();
      const { error } = await sb.from('habit_shares').insert({
        household_id: householdId,
        [`${kind}_id`]: itemId,
        email: email.trim().toLowerCase(),
        from_email: u.user?.email?.toLowerCase() ?? null,
        created_by: u.user?.id,
      });
      fail(error);
    },
    async sharedWith(me: string) {
      const { data, error } = await sb.from('habit_shares').select('email').eq('created_by', me);
      fail(error);
      return [...new Set(((data ?? []) as { email: string }[]).map((r) => r.email))];
    },
    async contacts() {
      const { data, error } = await sb.from('habit_contacts').select('email,name,deleted,updated_at');
      fail(error);
      return (data ?? []) as Contact[];
    },
    async putContacts(me: string, rows: Contact[]) {
      const { error } = await sb.from('habit_contacts').upsert(
        rows.map((c) => ({ user_id: me, email: c.email, name: c.name.slice(0, 80), deleted: !!c.deleted, updated_at: c.updated_at })),
        { onConflict: 'user_id,email' },
      );
      fail(error);
    },
    async unshare(id: string) {
      const { error } = await sb.from('habit_shares').delete().eq('id', id);
      fail(error);
    },
    async sharedPeople(me: string) {
      // Row-level security returns shares of your own items and shares made to you.
      const { data, error } = await sb.from('habit_shares').select('routine_id,tracker_id,todo_category_id,user_id,email,created_by,from_email');
      fail(error);
      return peopleFromShares((data ?? []) as ShareRow[], me);
    },
    async sendFeedback(message: string, appVersion: string) {
      const { data: u } = await sb.auth.getUser();
      // No .select(): the table can't be read back, only written.
      const { error } = await sb.from('habit_feedback').insert({
        message: message.trim(),
        email: u.user?.email?.toLowerCase() ?? null,
        app_version: appVersion.slice(0, 40),
      });
      fail(error);
    },
  };
}

interface ShareRow {
  routine_id: string | null;
  tracker_id?: string | null;
  todo_category_id?: string | null;
  user_id: string | null;
  email: string;
  created_by: string;
  from_email: string | null;
}

/**
 * Per shared routine or tracker (by its id): the other people in it. Shares of
 * your items name who they're shared with; a share made to you names the owner.
 */
export function peopleFromShares(rows: ShareRow[], me: string): Record<string, Person[]> {
  const out: Record<string, Person[]> = {};
  const add = (rid: string, p: Person) => {
    const list = (out[rid] ??= []);
    if (p.userId !== me && !list.some((x) => x.userId === p.userId)) list.push(p);
  };
  for (const r of rows) {
    const item = r.routine_id ?? r.tracker_id ?? r.todo_category_id;
    if (!item) continue;
    out[item] ??= []; // shared, even if nobody has signed in to take it yet
    if (r.user_id === me) add(item, { userId: r.created_by, email: r.from_email });
    else if (r.user_id) add(item, { userId: r.user_id, email: r.email });
  }
  return out;
}

export type SignInError = 'credentials' | 'network' | 'other';

export async function signIn(sb: SupabaseClient, email: string, password: string): Promise<SignInError | null> {
  try {
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) return null;
    // https://supabase.com/docs/guides/auth/debugging/error-codes
    if (error.code === 'invalid_credentials' || error.status === 400) return 'credentials';
    return 'other';
  } catch {
    return 'network';
  }
}

export type { Session, SupabaseClient };
