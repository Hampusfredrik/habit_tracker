// People you share with, saved on this phone so you can pick them by name
// instead of typing their email every time. Kept in the meta table, so it is
// part of the backup but not synced.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';

export const CONTACTS_KEY = 'shareContacts';

export interface Contact {
  email: string; // lower case
  name: string; // may be empty: then the email is shown
}

const clean = (email: string) => email.trim().toLowerCase();

export async function loadContacts(): Promise<Contact[]> {
  return ((await db.meta.get(CONTACTS_KEY))?.value as Contact[] | undefined) ?? [];
}

async function write(list: Contact[]): Promise<void> {
  await db.meta.put({ key: CONTACTS_KEY, value: sortContacts(list) });
}

export function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) => contactLabel(a).localeCompare(contactLabel(b), 'sv'));
}

/** The name if there is one, else the email. */
export function contactLabel(c: Contact): string {
  return c.name.trim() || c.email;
}

/**
 * Add people. A new email is added; an email you already have keeps its name
 * unless a non-empty name is given.
 */
export function mergeContacts(list: Contact[], add: { email: string; name?: string }[]): Contact[] {
  const out = list.map((c) => ({ ...c }));
  for (const a of add) {
    const email = clean(a.email);
    if (!email) continue;
    const name = (a.name ?? '').trim();
    const found = out.find((c) => c.email === email);
    if (!found) out.push({ email, name });
    else if (name) found.name = name;
  }
  return out;
}

export async function addContacts(add: { email: string; name?: string }[]): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadContacts();
    const next = mergeContacts(cur, add);
    if (JSON.stringify(sortContacts(next)) !== JSON.stringify(cur)) await write(next);
  });
}

export async function renameContact(email: string, name: string): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = await loadContacts();
    await write(cur.map((c) => (c.email === clean(email) ? { ...c, name: name.trim() } : c)));
  });
}

export async function removeContact(email: string): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await write((await loadContacts()).filter((c) => c.email !== clean(email)));
  });
}

export function useContacts(): Contact[] {
  return useLiveQuery(loadContacts, []) ?? [];
}

/** The saved name for an email, if any. */
export function nameFor(contacts: Contact[], email: string | null | undefined): string | null {
  if (!email) return null;
  const c = contacts.find((x) => x.email === clean(email));
  return c?.name.trim() || null;
}
