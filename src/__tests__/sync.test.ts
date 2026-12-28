import { afterEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { checkId, deleteRoutine, loadDoneSlots, loadOthersDone, saveRoutine, setSlot } from '../data/routines';
import { addEntry, saveTracker, updateEntry } from '../data/trackers';
import { isSharedIn, loadAccount } from '../data/account';
import { addCategory, renameCategory, saveTodo, setTodoDone } from '../data/todos';
import { dirtyCount, ensureHousehold, isNews, loadState, PULL_PAGE, syncOnce, TABLES, type SyncState } from '../sync/engine';
import type { Cursor, Remote, RemoteTable, Row, ShareKind } from '../sync/remote';
import { syncConfig } from '../sync/config';
import { peopleFromShares } from '../sync/supabase';

interface FakeShare {
  id: string;
  household_id: string;
  routine_id: string | null;
  tracker_id: string | null;
  todo_category_id: string | null;
  email: string;
  user_id: string | null;
  from_email: string;
  created_by: string;
  accepted_at: string | null;
}

/**
 * In-memory stand-in for the Supabase tables, with the same rules as the
 * migrations: last write wins on updated_at (habit_touch), every write gets a
 * server time (one per upsert call, like a transaction), and row-level
 * security: your own household fully; a routine or tracker shared with you
 * read-only, plus its checks or entries read and write.
 */
class FakeServer {
  tables = new Map<RemoteTable, Map<string, Row>>();
  members = new Map<string, Set<string>>(); // household → users
  shareRows: FakeShare[] = [];
  clock = Date.UTC(2026, 11, 11, 12, 0, 0);
  failNext = 0;
  seq = 0;

  static email = (user: string) => `${user.toLowerCase()}@example.test`;

  tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString().replace('Z', '+00:00'); // Postgres-style offset
  }

  remoteFor(userId: string): Remote {
    const s = this;
    const member = (hid: unknown) => s.members.get(String(hid))?.has(userId) ?? false;
    const sharedRoutine = (id: unknown) => s.shareRows.some((x) => x.routine_id === id && x.user_id === userId);
    const sharedTracker = (id: unknown) => s.shareRows.some((x) => x.tracker_id === id && x.user_id === userId);
    // As habit_shared_todo_category(): the category or the one it sits under, in the same household.
    const sharedList = (cid: unknown, hid: unknown) => {
      if (!cid) return false;
      const parent = s.tables.get('habit_todo_categories')?.get(String(cid));
      const ids = [cid, parent?.household_id === hid ? parent?.parent_id : null].filter(Boolean);
      return s.shareRows.some((x) => x.household_id === hid && x.user_id === userId && ids.includes(x.todo_category_id));
    };
    const canRead = (t: RemoteTable, r: Row) => {
      if (member(r.household_id)) return true;
      if (t === 'habit_routines') return sharedRoutine(r.id);
      if (t === 'habit_routine_checks') return sharedRoutine(r.routine_id);
      if (t === 'habit_trackers') return sharedTracker(r.id);
      if (t === 'habit_todo_categories') return sharedList(r.id, r.household_id);
      if (t === 'habit_todos') return sharedList(r.category_id, r.household_id);
      return sharedTracker(r.tracker_id); // variables, entries
    };
    const canWrite = (t: RemoteTable, r: Row) =>
      member(r.household_id) ||
      (t === 'habit_routine_checks' && sharedRoutine(r.routine_id)) ||
      (t === 'habit_entries' && sharedTracker(r.tracker_id)) ||
      (t === 'habit_todos' && sharedList(r.category_id, r.household_id));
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
          const old = table(t).get(r.id);
          if (!canWrite(t, r) || (old && !canWrite(t, old))) throw new Error('new row violates row-level security policy');
          if (old && old.household_id !== r.household_id) throw new Error('household_id cannot change');
          if (old && String(r.updated_at) < String(old.updated_at)) continue;
          table(t).set(r.id, { ...structuredClone(r), server_updated_at: ts });
        }
      },
      async pull(t, hid, after: Cursor | null, limit) {
        const key = (r: Row) => [new Date(String(r.server_updated_at)).getTime(), r.id] as const;
        return [...table(t).values()]
          .filter((r) => r.household_id === hid && canRead(t, r))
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
      async access() {
        const em = FakeServer.email(userId);
        for (const x of s.shareRows) if (x.email === em && !x.user_id) Object.assign(x, { user_id: userId, accepted_at: new Date(s.clock).toISOString() });
        return {
          households: [...s.members].filter(([, u]) => u.has(userId)).map(([h]) => h),
          shared: s.shareRows.filter((x) => x.user_id === userId).map(({ id, household_id, routine_id, tracker_id, todo_category_id, from_email }) => ({ id, household_id, routine_id, tracker_id, todo_category_id, from_email })),
        };
      },
      async createHousehold(id) {
        s.members.set(id, new Set([userId]));
      },
      async shares(kind: ShareKind, itemId) {
        return s.shareRows.filter((x) => member(x.household_id) && x[`${kind}_id`] === itemId).map(({ id, email, accepted_at }) => ({ id, email, accepted_at }));
      },
      async share(kind: ShareKind, itemId, hid, email) {
        if (!member(hid)) throw new Error('new row violates row-level security policy');
        const parent = table(kind === 'routine' ? 'habit_routines' : kind === 'tracker' ? 'habit_trackers' : 'habit_todo_categories').get(itemId);
        if (!parent || parent.household_id !== hid) throw new Error('violates foreign key constraint');
        s.shareRows.push({
          id: `share-${++s.seq}`, household_id: hid, routine_id: kind === 'routine' ? itemId : null, tracker_id: kind === 'tracker' ? itemId : null,
          todo_category_id: kind === 'todo_category' ? itemId : null,
          email, user_id: null, from_email: FakeServer.email(userId), created_by: userId, accepted_at: null,
        });
      },
      async sharedWith(me) {
        return [...new Set(s.shareRows.filter((x) => x.created_by === me).map((x) => x.email))];
      },
      async contacts() {
        return [];
      },
      async putContacts() {},
      async unshare(id) {
        s.shareRows = s.shareRows.filter((x) => !(x.id === id && (member(x.household_id) || x.user_id === userId)));
      },
      async sendFeedback() {},
      async sharedPeople(me) {
        const visible = s.shareRows.filter((x) => member(x.household_id) || x.user_id === userId);
        return peopleFromShares(visible, me);
      },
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
const everyDay = [0, 1, 2, 3, 4, 5, 6];

type Session = { remote: Remote; state: SyncState };
async function signIn(d: HabitDB, server: FakeServer, user: string): Promise<Session> {
  const remote = server.remoteFor(user);
  return { remote, state: await ensureHousehold(d, remote, user, newId) };
}
const run = async (d: HabitDB, r: Session) => syncOnce(d, r.remote, (await loadState(d)) ?? r.state);
const wait = () => new Promise((r) => setTimeout(r, 5)); // so updated_at differs

/** A on one phone with a tracker shared with B on another phone, both synced. */
async function sharedTrackerSetup() {
  const server = new FakeServer();
  const a = device();
  const sa = await signIn(a, server, 'userA');
  const tid = await saveTracker({ name: 'Mat', combine: false, variables: [{ label: 'Flaska', type: 'number', unit: 'ml', levels: '' }] }, undefined, a);
  const [v] = await a.variables.where('tracker_id').equals(tid).toArray();
  await run(a, sa);
  await sa.remote.share('tracker', tid, sa.state.householdId, FakeServer.email('userB'));
  const b = device();
  const sb = await signIn(b, server, 'userB');
  await run(b, sb);
  return { server, a, sa, b, sb, tid, v };
}

async function sharedRoutineSetup(mode: 'shared' | 'each') {
  const server = new FakeServer();
  const a = device();
  const sa = await signIn(a, server, 'userA');
  const rid = await saveRoutine({ name: 'Medicin', days: everyDay, target: 1, times: null, paused: false }, today, undefined, a);
  if (mode === 'each') await saveRoutine({ name: 'Medicin', days: everyDay, target: 1, times: null, paused: false, checkMode: 'each' }, today, rid, a);
  await run(a, sa);
  await sa.remote.share('routine', rid, sa.state.householdId, FakeServer.email('userB'));
  const b = device();
  const sb = await signIn(b, server, 'userB');
  await run(b, sb);
  return { server, a, sa, b, sb, rid };
}

const doneOn = async (d: HabitDB, rid: string, day: string) => (await loadDoneSlots(d)).get(rid)?.has(`${day}|0`) ?? false;

describe('sync engine', () => {
  it('shares a to-do list: the other person sees it with its subcategories and can add and tick off', async () => {
    const server = new FakeServer();
    const a = device();
    const sa = await signIn(a, server, 'userA');
    const list = await addCategory('Föreningen', a);
    const sub = await addCategory('Årsmöte', a, list);
    const other = await addCategory('Privat', a);
    const t1 = await saveTodo({ title: 'Boka lokal', note: '', categoryId: sub, priority: 0, dueDay: null, dueTime: null, subtasks: [{ title: 'Ringa' }] }, undefined, a);
    await saveTodo({ title: 'Hemligt', note: '', categoryId: other, priority: 0, dueDay: null, dueTime: null }, undefined, a);
    await saveTodo({ title: 'Inget', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null }, undefined, a);
    await run(a, sa);
    await sa.remote.share('todo_category', list, sa.state.householdId, FakeServer.email('userB'));

    const b = device();
    const sb = await signIn(b, server, 'userB');
    await run(b, sb);
    expect((await b.todoCategories.toArray()).map((c) => c.name).sort()).toEqual(['Föreningen', 'Årsmöte']);
    expect((await b.todos.toArray()).map((t) => t.title).sort()).toEqual(['Boka lokal', 'Ringa']);

    // B adds a to-do in the shared list and ticks one off; A gets both.
    await wait();
    const t2 = await saveTodo({ title: 'Köpa fika', note: '', categoryId: list, priority: 0, dueDay: null, dueTime: null }, undefined, b);
    await setTodoDone(t1, true, b);
    await run(b, sb);
    expect((await b.todos.get(t2))?.household_id).toBe(sa.state.householdId);
    await run(a, sa);
    expect((await a.todos.get(t2))?.title).toBe('Köpa fika');
    expect((await a.todos.get(t1))?.done_at).toBeTruthy();

    // B can't rename A's list: the change stays on B's phone.
    await renameCategory(list, 'Mitt', b);
    await run(b, sb);
    expect(server.rows('habit_todo_categories').find((r) => r.id === list)?.name).toBe('Föreningen');

    // A stops sharing: it leaves B's phone.
    const [share] = await sa.remote.shares('todo_category', list);
    await sa.remote.unshare(share.id);
    await run(b, sb);
    expect(await b.todoCategories.count()).toBe(0);
    expect(await b.todos.count()).toBe(0);
  });

  it('syncs to-dos and categories between the same account\'s phones, and not to others', async () => {
    const server = new FakeServer();
    const a = device();
    const cat = await addCategory('Hemma', a);
    const tid = await saveTodo({ title: 'Ringa tandläkaren', note: '', categoryId: cat, priority: 3, dueDay: '2026-12-30', dueTime: '09:30' }, undefined, a);
    const sa = await signIn(a, server, 'userA');
    await run(a, sa);
    expect(server.rows('habit_todos')[0]).toMatchObject({ title: 'Ringa tandläkaren', category_id: cat, priority: 3, due_day: '2026-12-30', due_time: '09:30', household_id: sa.state.householdId });
    expect(server.rows('habit_todo_categories')[0]).toMatchObject({ name: 'Hemma' });
    const sub = await saveTodo({ title: 'Fika', note: '', categoryId: null, priority: 0, dueDay: null, dueTime: null, subtasks: [{ title: 'Kanelbullar' }] }, undefined, a);
    await run(a, sa);
    expect(server.rows('habit_todos').find((r) => r.title === 'Kanelbullar')).toMatchObject({ parent_id: sub });
    const rem = await saveTodo({ title: 'Möte', note: '', categoryId: null, priority: 0, dueDay: '2026-12-30', dueTime: '10:00', remindBefore: 60 }, undefined, a);
    await run(a, sa);
    expect(server.rows('habit_todos').find((r) => r.id === rem)).toMatchObject({ remind_before: 60, remind_tz: expect.any(String) });

    const a2 = device(); // A's second phone
    await run(a2, await signIn(a2, server, 'userA'));
    expect(await a2.todos.get(tid)).toMatchObject({ title: 'Ringa tandläkaren', priority: 3, due_time: '09:30' });
    await wait();
    await setTodoDone(tid, true, a2);
    await run(a2, { remote: server.remoteFor('userA'), state: (await loadState(a2))! });
    await run(a, sa);
    expect((await a.todos.get(tid))?.done_at).toBeTruthy();

    const b = device(); // someone else
    await run(b, await signIn(b, server, 'userB'));
    expect(await b.todos.count()).toBe(0);
    expect(await b.todoCategories.count()).toBe(0);
  });

  it('first sign-in makes a household and uploads what is already on the phone', async () => {
    const server = new FakeServer();
    const a = device();
    const rid = await saveRoutine({ name: 'Vitaminer', days: everyDay, target: 1, times: ['08:00'], paused: false }, today, undefined, a);
    await setSlot(rid, '2026-12-11', 0, true, a);
    const tid = await saveTracker({ name: 'Mat', combine: true, variables: [{ label: 'Vänster', type: 'count', unit: '', levels: '' }, { label: 'Flaska', type: 'number', unit: 'ml', levels: '' }] }, undefined, a);
    const [v1, v2] = await a.variables.where('tracker_id').equals(tid).sortBy('sort');
    await addEntry(tid, new Date(2026, 11, 11, 7), { [v1.id]: true, [v2.id]: 90.5 }, 'Notis', a);

    const sa = await signIn(a, server, 'userA');
    const res = await run(a, sa);
    expect(res.pushed).toBe(6);
    expect(await dirtyCount(a)).toBe(0);
    for (const t of TABLES) expect(server.rows(t.remote).every((r) => r.household_id === sa.state.householdId)).toBe(true);
    expect(server.rows('habit_routines')[0]).toMatchObject({ name: 'Vitaminer', times: ['08:00'], time_overrides: [], check_mode: 'shared' });
    // A grouped entry stays one row with both variables.
    expect(server.rows('habit_entries')[0]).toMatchObject({ vals: { [v1.id]: true, [v2.id]: 90.5 }, created_by: 'userA' });
    expect(server.rows('habit_routine_checks')[0].user_id).toBe('userA');
    expect((await a.routines.get(rid))?.household_id).toBe(sa.state.householdId);
    expect(await loadAccount(a)).toEqual({ userId: 'userA', householdId: sa.state.householdId });
  });

  it('a shared tracker reaches the other person, who can log in it', async () => {
    const { server, a, sa, b, sb, tid, v } = await sharedTrackerSetup();
    const tracker = await b.trackers.get(tid);
    expect(tracker?.name).toBe('Mat');
    expect(isSharedIn(tracker!, await loadAccount(b))).toBe(true);
    expect(isSharedIn((await a.trackers.get(tid))!, await loadAccount(a))).toBe(false);
    expect(await b.variables.where('tracker_id').equals(tid).count()).toBe(1);
    expect((await loadState(b))?.shared?.[0]).toMatchObject({ tracker_id: tid, from_email: FakeServer.email('userA') });

    const eid = await addEntry(tid, new Date(2026, 11, 11, 9, 15), { [v.id]: 120 }, null, b);
    await run(b, sb);
    expect(server.rows('habit_entries')[0]).toMatchObject({ id: eid, household_id: sa.state.householdId, created_by: 'userB' });
    await run(a, sa);
    const e = await a.entries.get(eid);
    expect(e?.at).toBe(new Date(2026, 11, 11, 9, 15).toISOString());
    expect(e?.vals).toEqual({ [v.id]: 120 });
    expect(e?.dirty).toBe(0);
  });

  it("the other person can't change the shared item itself; their edit stays on their phone", async () => {
    const { server, b, sb, tid } = await sharedTrackerSetup();
    await wait();
    await saveTracker({ name: 'Ändrat', combine: false, variables: [{ label: 'Flaska', type: 'number', unit: 'ml', levels: '' }] }, tid, b);
    await run(b, sb); // does not throw
    expect(server.rows('habit_trackers')[0].name).toBe('Mat');
    expect(await dirtyCount(b)).toBe(0);
    // The server refuses it too.
    const [row] = server.rows('habit_trackers');
    await expect(sb.remote.upsert('habit_trackers', [{ ...row, name: 'Hack', updated_at: '2030-01-01T00:00:00.000Z' }])).rejects.toThrow('row-level security');
  });

  it('only the shared item is visible, not the rest of either household', async () => {
    const { server, a, sa, b, sb, tid } = await sharedTrackerSetup();
    await saveRoutine({ name: 'A privat', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    await saveTracker({ name: 'A annan', combine: false, variables: [] }, undefined, a);
    await saveRoutine({ name: 'B privat', days: [0], target: 1, times: null, paused: false }, today, undefined, b);
    await run(a, sa);
    await run(b, sb);
    await run(a, sa);
    expect((await b.routines.toArray()).map((r) => r.name)).toEqual(['B privat']);
    expect((await b.trackers.toArray()).map((t) => t.id)).toEqual([tid]);
    expect((await a.routines.toArray()).map((r) => r.name)).toEqual(['A privat']);
    expect(server.rows('habit_routines').find((r) => r.name === 'B privat')?.household_id).toBe(sb.state.householdId);
  });

  it('last write wins, on both phones and on the server', async () => {
    const { server, a, sa, b, sb, tid, v } = await sharedTrackerSetup();
    const eid = await addEntry(tid, new Date(2026, 11, 11, 7), { [v.id]: 100 }, null, a);
    await run(a, sa);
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
    const { a, sa, b, sb, rid } = await sharedRoutineSetup('shared');
    expect((await b.routines.get(rid))?.deleted_at).toBeNull();
    await wait();
    await deleteRoutine(rid, a);
    await run(a, sa);
    await run(b, sb);
    expect((await b.routines.get(rid))?.deleted_at).toBeTruthy();
  });

  it('one check for everyone: either phone checks it off for both, as one row', async () => {
    const { server, a, sa, b, sb, rid } = await sharedRoutineSetup('shared');
    await setSlot(rid, '2026-12-11', 0, true, b);
    await run(b, sb);
    await run(a, sa);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(true);
    // Both check the same slot before syncing: still one row.
    await setSlot(rid, '2026-12-12', 0, true, a);
    await wait();
    await setSlot(rid, '2026-12-12', 0, true, b);
    await run(a, sa);
    await run(b, sb);
    await run(a, sa);
    expect(server.rows('habit_routine_checks').filter((r) => r.day === '2026-12-12')).toHaveLength(1);
    expect(server.rows('habit_routine_checks').find((r) => r.day === '2026-12-12')?.id).toBe(await checkId(rid, '2026-12-12', 0));
    // B unchecks; A sees it unchecked.
    await wait();
    await setSlot(rid, '2026-12-11', 0, false, b);
    await run(b, sb);
    await run(a, sa);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(false);
  });

  it('one check each: each person sees only their own checks', async () => {
    const { server, a, sa, b, sb, rid } = await sharedRoutineSetup('each');
    expect((await b.routines.get(rid))?.check_mode).toBe('each');
    await setSlot(rid, '2026-12-11', 0, true, a);
    await run(a, sa);
    await run(b, sb);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(true);
    expect(await doneOn(b, rid, '2026-12-11')).toBe(false);
    await setSlot(rid, '2026-12-11', 0, true, b);
    await run(b, sb);
    await run(a, sa);
    expect(server.rows('habit_routine_checks').map((r) => r.user_id).sort()).toEqual(['userA', 'userB']);
    // Each still sees whether the other has done it, and who the other is.
    expect((await loadOthersDone(a)).get(rid)?.get('userB')?.has('2026-12-11|0')).toBe(true);
    expect((await loadOthersDone(b)).get(rid)?.get('userA')?.has('2026-12-11|0')).toBe(true);
    expect((await loadState(a))?.people?.[rid]).toEqual([{ userId: 'userB', email: FakeServer.email('userB') }]);
    expect((await loadState(b))?.people?.[rid]).toEqual([{ userId: 'userA', email: FakeServer.email('userA') }]);
    // A unchecks their own; B's stays.
    await wait();
    await setSlot(rid, '2026-12-11', 0, false, a);
    await run(a, sa);
    await run(b, sb);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(false);
    expect(await doneOn(b, rid, '2026-12-11')).toBe(true);
    // Switching back to one shared check: the newest change (A's uncheck) counts for both,
    // and from then on one check is for everyone.
    await wait();
    await saveRoutine({ name: 'Medicin', days: everyDay, target: 1, times: null, paused: false, checkMode: 'shared' }, today, rid, a);
    await run(a, sa);
    await run(b, sb);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(false);
    expect(await doneOn(b, rid, '2026-12-11')).toBe(false);
    await setSlot(rid, '2026-12-11', 0, true, b);
    await run(b, sb);
    await run(a, sa);
    expect(await doneOn(a, rid, '2026-12-11')).toBe(true);
  });

  it('when the owner stops sharing, or the other person leaves, it disappears from their phone', async () => {
    const { a, sa, b, sb, tid, v } = await sharedTrackerSetup();
    const eid = await addEntry(tid, new Date(2026, 11, 11, 7), { [v.id]: 100 }, null, b);
    await run(b, sb);
    const [share] = await sa.remote.shares('tracker', tid);
    await sa.remote.unshare(share.id);
    await run(b, sb);
    expect(await b.trackers.count()).toBe(0);
    expect(await b.variables.count()).toBe(0);
    expect(await b.entries.count()).toBe(0);
    // What B logged stays with A.
    await run(a, sa);
    expect(await a.entries.get(eid)).toBeTruthy();

    // Shared again, then B leaves.
    await sa.remote.share('tracker', tid, sa.state.householdId, FakeServer.email('userB'));
    await run(b, sb);
    expect(await b.trackers.count()).toBe(1);
    expect(await b.entries.count()).toBe(1); // read from the start, since it is newly shared
    const mine = (await loadState(b))!.shared![0];
    await sb.remote.unshare(mine.id);
    await run(b, sb);
    expect(await b.trackers.count()).toBe(0);
    expect(await a.trackers.count()).toBe(1);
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
    const { a, sa, b, sb, tid, v } = await sharedTrackerSetup();
    const total = PULL_PAGE + 20;
    await a.entries.bulkAdd(Array.from({ length: total }, (_, i) => ({
      id: newId(), tracker_id: tid, at: new Date(2026, 11, 1, 0, i).toISOString(), note: null, created_by: null, vals: { [v.id]: 1 },
      household_id: null, updated_at: new Date().toISOString(), deleted_at: null, dirty: 1 as const,
    })));
    await run(a, sa); // pushed in one batch of 500 + 20: two server times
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

  it('an older check row for the same slot loses to the newer one', async () => {
    const a = device();
    const rid = await saveRoutine({ name: 'X', days: [0], target: 1, times: null, paused: false }, today, undefined, a);
    await a.routineChecks.add({ id: newId(), routine_id: rid, day: '2026-12-07', slot: 0, done: true, household_id: null, updated_at: '2026-12-07T08:00:00.000Z', deleted_at: null, dirty: 1 });
    expect(await doneOn(a, rid, '2026-12-07')).toBe(true);
    await setSlot(rid, '2026-12-07', 0, false, a);
    expect(await doneOn(a, rid, '2026-12-07')).toBe(false);
  });

  it("a stranger can't read or write anything", async () => {
    const { server, sa } = await sharedTrackerSetup();
    const stranger = server.remoteFor('userC');
    for (const t of TABLES) expect(await stranger.pull(t.remote, sa.state.householdId, null, 100)).toEqual([]);
    await expect(stranger.upsert('habit_routines', [{ id: 'x', household_id: sa.state.householdId }])).rejects.toThrow('row-level security');
    await expect(stranger.share('tracker', server.rows('habit_trackers')[0].id, sa.state.householdId, 'c@example.test')).rejects.toThrow('row-level security');
  });

  it('signing in with another account: what is in the old account leaves the phone, unsynced rows go to the new one', async () => {
    const { server, b, sb, tid } = await sharedTrackerSetup();
    const synced = await saveRoutine({ name: 'B synkad', days: [0], target: 1, times: null, paused: false }, today, undefined, b);
    await run(b, sb);
    const own = await saveRoutine({ name: 'B egen', days: [0], target: 1, times: null, paused: false }, today, undefined, b);
    const sd = await signIn(b, server, 'userD');
    await run(b, sd);
    expect(await b.trackers.get(tid)).toBeUndefined();
    expect(await b.routines.get(synced)).toBeUndefined();
    expect(server.rows('habit_routines').find((r) => r.id === synced)?.household_id).toBe(sb.state.householdId);
    expect((await b.routines.get(own))?.household_id).toBe(sd.state.householdId);
    expect(server.rows('habit_routines').find((r) => r.id === own)?.household_id).toBe(sd.state.householdId);
  });

  it('live updates: only announcements of something this phone lacks start a sync', async () => {
    const { server, a, sa, b, sb, tid, v } = await sharedTrackerSetup();
    const eid = await addEntry(tid, new Date(2026, 11, 11, 7), { [v.id]: 100 }, null, b);
    await run(b, sb);
    const row = server.rows('habit_entries').find((r) => r.id === eid)!;
    expect(await isNews(b, 'habit_entries', row)).toBe(false); // B's own upload coming back
    expect(await isNews(a, 'habit_entries', row)).toBe(true); // new for A
    await run(a, sa);
    expect(await isNews(a, 'habit_entries', row)).toBe(false);
    expect(await isNews(a, 'habit_entries', { ...row, updated_at: '2030-01-01T00:00:00+00:00' })).toBe(true);
    expect(await isNews(a, 'habit_entries', null)).toBe(true); // a delete: no row to compare, just sync
  });

  it('is off unless all three build variables are set', () => {
    expect(syncConfig({})).toBeNull();
    expect(syncConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })).toBeNull();
    expect(syncConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', VITE_SYNC_ENABLED: 'true' })).toEqual({ url: 'https://x.supabase.co', key: 'sb_publishable_x' });
  });
});
