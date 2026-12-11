// People you share with, so you can pick them by name instead of typing their
// email every time. Kept in the meta table (so it is in the backup) and, when
// signed in, synced through habit_contacts: the newest change per email wins,
// and a removal is kept as deleted so it reaches your other phones.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { sv } from '../i18n/sv';

export const CONTACTS_KEY = 'shareContacts';

export interface Contact {
  email: string; // lower case
  name: string; // may be empty: then the email is shown
  /** ISO time of the last change; missing on contacts saved before syncing existed. */
  updated_at?: string;
  deleted?: boolean;
}

const clean = (email: string) => email.trim().toLowerCase();
const stamp = (c: Contact) => c.updated_at ?? '';

let onChange: (() => void) | null = null;
/** Called after every change made on this phone (to push it). */
export function onContactsChange(cb: (() => void) | null): void {
  onChange = cb;
}

/** Every saved contact, removed ones included. */
export async function loadAllContacts(): Promise<Contact[]> {
  return ((await db.meta.get(CONTACTS_KEY))?.value as Contact[] | undefined) ?? [];
}

export async function loadContacts(): Promise<Contact[]> {
  return (await loadAllContacts()).filter((c) => !c.deleted);
}

/** Replace the saved list (used by sync; does not count as a change on this phone). */
export async function storeContacts(list: Contact[]): Promise<void> {
  await db.meta.put({ key: CONTACTS_KEY, value: sortContacts(list) });
}

async function change(fn: (cur: Contact[]) => Contact[]): Promise<void> {
  let changed = false;
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadAllContacts();
    const next = sortContacts(fn(cur));
    if (JSON.stringify(next) !== JSON.stringify(cur)) {
      changed = true;
      await storeContacts(next);
    }
  });
  if (changed) onChange?.();
}

export function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) => contactLabel(a).localeCompare(contactLabel(b), 'sv') || a.email.localeCompare(b.email));
}

/** The name if there is one, else the email. */
export function contactLabel(c: Contact): string {
  return c.name.trim() || c.email;
}

/**
 * Add people. A new (or removed) email is added; an email you already have
 * keeps its name unless a different non-empty name is given.
 */
export function mergeContacts(list: Contact[], add: { email: string; name?: string }[], now = new Date().toISOString()): Contact[] {
  const out = list.map((c) => ({ ...c }));
  for (const a of add) {
    const email = clean(a.email);
    if (!email) continue;
    const name = (a.name ?? '').trim();
    const found = out.find((c) => c.email === email);
    if (!found) out.push({ email, name, updated_at: now });
    else if (found.deleted) Object.assign(found, { name, deleted: false, updated_at: now });
    else if (name && name !== found.name) Object.assign(found, { name, updated_at: now });
  }
  return out;
}

/** Combine this phone's list with the server's: per email, the newest change wins. */
export function mergeRemote(local: Contact[], remote: Contact[]): { merged: Contact[]; push: Contact[] } {
  const byEmail = new Map(remote.map((r) => [r.email, r]));
  const merged: Contact[] = [];
  const push: Contact[] = [];
  for (const l of local) {
    const r = byEmail.get(l.email);
    byEmail.delete(l.email);
    if (!r) {
      const withStamp = { ...l, updated_at: l.updated_at ?? new Date(0).toISOString() };
      merged.push(withStamp);
      push.push(withStamp);
    } else if (stamp(l) > stamp(r)) {
      merged.push(l);
      push.push(l);
    } else merged.push(r);
  }
  merged.push(...byEmail.values());
  return { merged, push };
}

/** Emails not saved at all yet, not even as removed (so a removal sticks). */
export function missingEmails(list: Contact[], emails: string[]): string[] {
  const have = new Set(list.map((c) => c.email));
  return [...new Set(emails.map(clean))].filter((e) => e && !have.has(e));
}

export async function addContacts(add: { email: string; name?: string }[]): Promise<void> {
  await change((cur) => mergeContacts(cur, add));
}

export async function renameContact(email: string, name: string): Promise<void> {
  const now = new Date().toISOString();
  await change((cur) => cur.map((c) => (c.email === clean(email) && c.name !== name.trim() ? { ...c, name: name.trim(), updated_at: now } : c)));
}

export async function removeContact(email: string): Promise<void> {
  const now = new Date().toISOString();
  await change((cur) => cur.map((c) => (c.email === clean(email) ? { ...c, deleted: true, updated_at: now } : c)));
}

export function useContacts(): Contact[] {
  return useLiveQuery(loadContacts, []) ?? [];
}

/** The saved name for an email, if any. */
export function nameFor(contacts: Contact[], email: string | null | undefined): string | null {
  if (!email) return null;
  const c = contacts.find((x) => x.email === clean(email) && !x.deleted);
  return c?.name.trim() || null;
}

/** What to call someone: the saved name, else the first part of their email ("anna.s@…" → "Anna"). */
export function personName(contacts: Contact[], email: string | null | undefined): string {
  const saved = nameFor(contacts, email);
  if (saved) return saved;
  const first = (email ?? '').split('@')[0].split(/[._+-]/)[0];
  return first ? first[0].toUpperCase() + first.slice(1) : sv.routines.someone;
}
