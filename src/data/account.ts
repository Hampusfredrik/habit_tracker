import { useLiveQuery } from 'dexie-react-hooks';
import { db, type HabitDB } from '../db';

/**
 * The last account this phone signed in with, and its own household. Kept when
 * signing out, so the app still knows which items are yours and which were
 * shared with you, and which routine checks are your own.
 */
export interface Account {
  userId: string;
  householdId: string;
}

export const ACCOUNT_KEY = 'account';

export async function loadAccount(d: HabitDB = db): Promise<Account | null> {
  return ((await d.meta.get(ACCOUNT_KEY))?.value as Account | undefined) ?? null;
}

export async function saveAccount(d: HabitDB, a: Account): Promise<void> {
  await d.meta.put({ key: ACCOUNT_KEY, value: a });
}

export function useAccount(): Account | null | undefined {
  return useLiveQuery(() => loadAccount(db), []);
}

/** An item from someone else's household: shared with you, so you can log in it but not change it. */
export function isSharedIn(item: { household_id: string | null }, account: Account | null | undefined): boolean {
  return !!account && !!item.household_id && item.household_id !== account.householdId;
}
