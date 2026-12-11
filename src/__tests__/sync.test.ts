import { afterEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { checkId, deleteRoutine, saveRoutine, setSlot } from '../data/routines';
import { addEntry, saveTracker, updateEntry } from '../data/trackers';
import { dirtyCount, ensureHousehold, loadState, PULL_PAGE, syncOnce, TABLES, type SyncState } from '../sync/engine';
import type { Cursor, Remote, RemoteTable, Row } from '../sync/remote';
import { syncConfig } from '../sync/config';

/**
 * In-memory stand-in for the Supabase tables, with the same rules as the
 * migration: last write wins on updated_at (habit_touch), every write gets a
 * server time (one per upsert call, like a transaction), and a user only sees
 * and writes rows of households they belong to (RLS).
 */
class FakeServer {
  tables = new Map<RemoteTable, Map<string, Row>>();
  members = new Map<string, Set<string>>(); // household → users
  clock = Date.UTC(2026, 11, 11, 12, 0, 0);
  failNext = 0;

  tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString().replace('Z', '+00:00'); // Postgres-style offset
  }

  remoteFor(userId: string): Remote {
    const s = this;
    const mine = (hid: unknown) => s.members.get(String(hid))?.has(userId) ?? false;
    const table = (t: RemoteTable) => {
      if (!s.tables.has(t)) s.tables.set(t, new Map());
      return s.tables.get(t)!;
    };
    return {
      async upsert(t, rows) {
        if (s.failNext > 0) {
          s.failNext--;
          throw new TypeError('Failed to fetch');
        }
        const ts = s.tick();
        for (const r of rows) {
          if (!mine(r.household_id)) throw new Error('new row violates row-level security policy');
          const old = table(t).get(r.id);
          if (old && String(r.updated_at) < String(old.updated_at)) continue;
          table(t).set(r.id, { ...structuredClone(r), server_updated_at: ts });
        }
      },
      async pull(t, hid, after: Cursor | null, limit) {
        const key = (r: Row) => [new Date(String(r.server_updated_at)).getTime(), r.id] as const;
        return [...table(t).values()]
          .filter((r) => r.household_id === hid && mine(hid))
          .filter((r) => {
            if (!after) return true;
            const [ts, id] = key(r);
            const a = new Date(after.ts).getTime();
            return ts > a || (ts === a && id > after.id);
          })
          .sort((x, y) => key(x)[0] - key(y)[0] || (key(x)[1] < key(y)[1] ? -1 : 1))
          .slice(0, limit)
          .map((r) => structuredClone(r));
      },
      async myHouseholds() {
        return [...s.members].filter(([, u]) => u.has(userId)).map(([h]) => h);
      },
      async createHousehold(id) {
        s.members.set(id, new Set([userId]));
      },
      async members() { return []; },
      async invites() { return []; },
      async invite() {},
      async withdrawInvite() {},
    };
  }

  rows(t: RemoteTable): Row[] {
    return [...(this.tables.get(t)?.values() ?? [])];
  }
}

const dbs: HabitDB[] = [];
const device = () => {
  const d = new HabitDB('sync-test-' + Math.random());
  dbs.push(d);
  return d;
};
afterEach(async () => {
  for (const d of dbs.splice(0)) await d.delete();
});

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const today = new Date(2026, 11, 11);

async function signIn(d: HabitDB, server: FakeServer, user: string): Promise<{ remote: Remote; state: SyncState }> {
  const remote = server.remoteFor(user);
  return { remote, state: await ensureHousehold(d, remote, user, newId) };
}
const run = async (d: HabitDB, r: { remote: Remote; state: SyncState }) => syncOnce(d, r.remote, (await loadState(d)) ?? r.state);
const wait = () => new Promise((r) => setTimeout(r, 5)); // so updated_at differs

describe('sync engine', () => {
  it('first sign-in makes a household and uploads what is already on the phone', async () => {
    const server = new FakeServer();
    const a = device();
    const rid = await saveRoutine({ name: 'Vitaminer', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: ['08:00'], paused: false }, today, undefined, a);
    await setSlot(rid, '2026-12-11', 0, true, a);
    const tid = await saveTracker({ name: 'Mat', combine: true, variables: [{ label: 'Vänster', type: 'count', unit: '', levels: '' }, { label: 'Flaska', type: 'number', unit: 'ml', levels: '' }] }, undefined, a);
    const [v1, v2] = await a.variables.where('tracker_id').equals(tid).sortBy('sort');
    await addEntry(tid, new Date(2026, 11, 11, 7), { [v1.id]: true, [v2.id]: 90.5 }, 'Notis', a);

    const sa = await signIn(a, server, 'userA');
    const res = await run(a, sa);
    expect(res.pushed).toBe(6);
    expect(await dirtyCount(a)).toBe(0);
    for (const t of TABLES) expect(server.rows(t.remote).every((r) => r.household_id === sa.state.householdId)).toBe(true);
    expect(server.rows('habit_routines')[0]).toMatchObject({ name: 'Vitaminer', times: ['08:00'], time_overrides: [] });
    // A grouped entry stays one row with both variables.
    expect(server.rows('habit_entries')[0].vals).toEqual({ [v1.id]: true, [v2.id]: 90.5 });
    expect((await a.routines.get(rid))?.household_id).toBe(sa.state.householdId);
  });

  it('a second phone in the household gets everything, with times in the app format', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const tid = await saveTracker({ name: 'Blöjbyte', combine: true, variables: [{ label: 'Kiss', type: 'count', unit: '', levels: '' }, { label: 'Bajs', type: 'count', unit: '', levels: '' }] }, undefined, a);
    const vars = await a.variables.where('tracker_id').equals(tid).sortBy('sort');
    const eid = await addEntry(tid, new Date(2026, 11, 11, 9, 15), { [vars[0].id]: true, [vars[1].id]: true }, null, a);
    await run(a, sa);

    server.members.get(sa.state.householdId)!.add('userB'); // B accepted an invite
    const b = device();
    const sb = await signIn(b, server, 'userB');
    expect(sb.state.householdId).toBe(sa.state.householdId);
    const res = await run(b, sb);
    expect(res.pulled).toBe(4);
    const e = await b.entries.get(eid);
    expect(e?.at).toBe(new Date(2026, 11, 11, 9, 15).toISOString());
    expect(e?.vals).toEqual({ [vars[0].id]: true, [vars[1].id]: true });
    expect(e?.dirty).toBe(0);
    expect(await dirtyCount(b)).toBe(0);
  });

  it('last write wins, on both phones and on the server', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const tid = await saveTracker({ name: 'Mat', combine: false, variables: [{ label: 'Flaska', type: 'number', unit: 'ml', levels: '' }] }, undefined, a);
    const [v] = await a.variables.where('tracker_id').equals(tid).toArray();
    const eid = await addEntry(tid, new Date(2026, 11, 11, 7), { [v.id]: 100 }, null, a);
    await run(a, sa);
    server.members.get(sa.state.householdId)!.add('userB');
    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);

    // Both edit offline; B's edit is later.
    await updateEntry(eid, { vals: { [v.id]: 120 } }, a);
    await wait();
    await updateEntry(eid, { vals: { [v.id]: 150 } }, b);
    await run(b, sb); // B first
    await run(a, sa); // A's older edit must not overwrite
    expect(server.rows('habit_entries')[0].vals).toEqual({ [v.id]: 150 });
    expect((await a.entries.get(eid))?.vals).toEqual({ [v.id]: 150 });
    await run(b, sb);
    expect((await b.entries.get(eid))?.vals).toEqual({ [v.id]: 150 });
  });

  it('soft deletes sync like any change', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const rid = await saveRoutine({ name: 'Gå', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    await run(a, sa);
    server.members.get(sa.state.householdId)!.add('userB');
    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);
    expect((await b.routines.get(rid))?.deleted_at).toBeNull();
    await wait();
    await deleteRoutine(rid, a);
    await run(a, sa);
    await run(b, sb);
    expect((await b.routines.get(rid))?.deleted_at).toBeTruthy();
  });

  it('offline: changes wait on the phone and go up when the network is back', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    await saveRoutine({ name: 'Läsa', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    server.failNext = 1;
    await expect(run(a, sa)).rejects.toThrow('Failed to fetch');
    expect(await dirtyCount(a)).toBe(1);
    expect(server.rows('habit_routines')).toHaveLength(0);
    await run(a, sa);
    expect(await dirtyCount(a)).toBe(0);
    expect(server.rows('habit_routines')).toHaveLength(1);
  });

  it('pages through many rows written at the same server time', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const tid = await saveTracker({ name: 'T', combine: false, variables: [] }, undefined, a);
    const [v] = await a.variables.where('tracker_id').equals(tid).toArray();
    const total = PULL_PAGE + 20;
    await a.entries.bulkAdd(Array.from({ length: total }, (_, i) => ({
      id: newId(), tracker_id: tid, at: new Date(2026, 11, 1, 0, i).toISOString(), note: null, created_by: null, vals: { [v.id]: true as const },
      household_id: null, updated_at: new Date().toISOString(), deleted_at: null, dirty: 1 as const,
    })));
    await run(a, sa); // pushed in one batch of 500 + 20: two server times
    server.members.get(sa.state.householdId)!.add('userB');
    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);
    expect(await b.entries.count()).toBe(total);
  });

  it('keeps a change made while it was being uploaded', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const rid = await saveRoutine({ name: 'Före', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    const remote = sa.remote;
    const slow: Remote = {
      ...remote,
      async upsert(t, rows) {
        await remote.upsert(t, rows);
        if (t === 'habit_routines') await a.routines.update(rid, { name: 'Efter', updated_at: new Date(Date.now() + 1000).toISOString(), dirty: 1 });
      },
    };
    await syncOnce(a, slow, sa.state);
    expect((await a.routines.get(rid))?.dirty).toBe(1);
    await run(a, sa);
    expect(server.rows('habit_routines')[0].name).toBe('Efter');
  });

  it('the same routine checked on two phones becomes one row', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const rid = await saveRoutine({ name: 'Medicin', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, paused: false }, today, undefined, a);
    await run(a, sa);
    server.members.get(sa.state.householdId)!.add('userB');
    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);
    await setSlot(rid, '2026-12-11', 0, true, a);
    await wait();
    await setSlot(rid, '2026-12-11', 0, true, b);
    await run(a, sa);
    await run(b, sb);
    await run(a, sa);
    expect(server.rows('habit_routine_checks')).toHaveLength(1);
    expect(server.rows('habit_routine_checks')[0].id).toBe(await checkId(rid, '2026-12-11', 0));
    expect(await a.routineChecks.count()).toBe(1);
    expect(await b.routineChecks.count()).toBe(1);
  });

  it('an older duplicate check from before ids were derived is replaced by the newer one', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const rid = await saveRoutine({ name: 'X', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    await a.routineChecks.add({ id: newId(), routine_id: rid, day: '2026-12-07', slot: 0, done: true, household_id: null, updated_at: '2026-12-07T08:00:00.000Z', deleted_at: null, dirty: 1 });
    await run(a, sa);
    server.members.get(sa.state.householdId)!.add('userB');
    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);
    await b.routineChecks.where('routine_id').equals(rid).delete();
    await b.routineChecks.add({ id: newId(), routine_id: rid, day: '2026-12-07', slot: 0, done: false, household_id: sb.state.householdId, updated_at: '2026-12-07T09:00:00.000Z', deleted_at: null, dirty: 1 });
    await run(b, sb);
    await run(a, sa);
    const local = await a.routineChecks.where('routine_id').equals(rid).toArray();
    expect(local).toHaveLength(1);
    expect(local[0].done).toBe(false);
  });

  it("a user outside the household can't read or write it", async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    await saveRoutine({ name: 'Privat', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    await run(a, sa);
    const stranger = server.remoteFor('userC');
    expect(await stranger.pull('habit_routines', sa.state.householdId, null, 100)).toEqual([]);
    await expect(stranger.upsert('habit_routines', [{ id: 'x', household_id: sa.state.householdId }])).rejects.toThrow('row-level security');
  });

  it('is off unless all three build variables are set', () => {
    expect(syncConfig({})).toBeNull();
    expect(syncConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })).toBeNull();
    expect(syncConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', VITE_SYNC_ENABLED: 'true' })).toEqual({ url: 'https://x.supabase.co', key: 'sb_publishable_x' });
  });
});
