import { afterEach, describe, expect, it } from 'vitest';
import { HabitDB } from '../db';
import { saveRoutine, setSlot, deleteRoutine } from '../data/routines';
import { addEntry, saveTracker, startTimer } from '../data/trackers';
import { BACKUP_VERSION, backupCounts, LAST_BACKUP_KEY, makeBackup, markBackupSaved, parseBackup, restoreBackup } from '../data/backup';

const dbs: HabitDB[] = [];
const fresh = () => {
  const d = new HabitDB('backup-test-' + Math.random());
  dbs.push(d);
  return d;
};
afterEach(async () => {
  for (const d of dbs.splice(0)) await d.delete();
});

async function dump(d: HabitDB) {
  const sortById = <T extends { id: string }>(a: T[]) => [...a].sort((x, y) => x.id.localeCompare(y.id));
  return {
    routines: sortById(await d.routines.toArray()),
    routineChecks: sortById(await d.routineChecks.toArray()),
    trackers: sortById(await d.trackers.toArray()),
    variables: sortById(await d.variables.toArray()),
    entries: sortById(await d.entries.toArray()),
    meta: (await d.meta.toArray()).filter((m) => m.key !== LAST_BACKUP_KEY).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

async function seed(d: HabitDB) {
  const today = new Date(2026, 11, 8);
  const r1 = await saveRoutine({ name: 'Vitaminer', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: ['08:00'], overrides: [{ days: [5, 6], times: ['10:00'] }], paused: false }, today, undefined, d);
  const r2 = await saveRoutine({ name: 'Borttagen', days: [0], target: 2, times: null, paused: true }, today, undefined, d);
  await deleteRoutine(r2, d);
  await setSlot(r1, '2026-12-08', 0, true, d);
  const t = await saveTracker({ name: 'Mat', combine: true, variables: [
    { label: 'Vänster', type: 'count', unit: '', levels: '' },
    { label: 'Flaska', type: 'number', unit: 'ml', levels: '' },
  ] }, undefined, d);
  const vars = await d.variables.where('tracker_id').equals(t).sortBy('sort');
  await addEntry(t, new Date(2026, 11, 8, 7, 30), { [vars[0].id]: true, [vars[1].id]: 90.5 }, 'Notis', d);
  await startTimer(t, vars[0].id, 1_000, d);
}

describe('backup', () => {
  it('backup → wipe → restore gives identical data', async () => {
    const a = await fresh();
    await seed(a);
    await markBackupSaved(new Date(), a);
    const before = await dump(a);
    const file = JSON.stringify(await makeBackup(a, new Date(2026, 11, 8, 12)));

    const b = fresh();
    await b.meta.put({ key: 'timers', value: { other: 5 } }); // something to be replaced
    const parsed = parseBackup(file);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(backupCounts(parsed.backup)).toEqual({ routines: 1, trackers: 1 });
    await restoreBackup(parsed.backup, b);
    expect(await dump(b)).toEqual(before);

    // Restoring onto the same device after a wipe is identical too.
    await Promise.all([a.routines.clear(), a.routineChecks.clear(), a.trackers.clear(), a.variables.clear(), a.entries.clear()]);
    await restoreBackup(parsed.backup, a);
    expect(await dump(a)).toEqual(before);
    // The "last backup" time on this phone is kept, not taken from the file.
    expect((await a.meta.get(LAST_BACKUP_KEY))?.value).toBeTypeOf('string');
  });

  it('rejects files that are not backups, or from a newer version', () => {
    expect(parseBackup('not json')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseBackup('{"app":"other","version":1,"savedAt":"x","tables":{}}')).toEqual({ ok: false, reason: 'invalid' });
    const empty = { routines: [], routineChecks: [], trackers: [], variables: [], entries: [], meta: [] };
    expect(parseBackup(JSON.stringify({ app: 'vanor', version: BACKUP_VERSION + 1, savedAt: 'x', tables: empty }))).toEqual({ ok: false, reason: 'newer' });
    expect(parseBackup(JSON.stringify({ app: 'vanor', version: 1, savedAt: 'x', tables: { ...empty, entries: [{ noId: 1 }] } }))).toEqual({ ok: false, reason: 'invalid' });
    expect(parseBackup(JSON.stringify({ app: 'vanor', version: 1, savedAt: 'x', tables: empty })).ok).toBe(true);
  });
});
