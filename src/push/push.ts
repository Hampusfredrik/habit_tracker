// Reminders as push notifications (Web Push).
//
// Each person turns on "Påminn mig" per routine and picks a time. The phone
// subscribes to push once (PushManager.subscribe with the server's VAPID key)
// and the subscription is saved on the server; the server sends the reminder.
//
// Support (MDN browser-compat-data): on iPhone/iPad (iOS 16.4+) push works only
// in a web app added to the Home Screen; in Safari itself PushManager is missing.
// https://developer.mozilla.org/en-US/docs/Web/API/Push_API

import { db } from '../db';
import { syncConfig } from '../sync/config';
import { pushContext, syncNow } from '../sync/controller';

export type PushSupport = 'ok' | 'install' | 'unsupported' | 'denied';

interface Env {
  hasSW: boolean;
  hasPush: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | null;
  ios: boolean;
}

function env(): Env {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  return {
    hasSW: !!nav && 'serviceWorker' in nav,
    hasPush: typeof window !== 'undefined' && 'PushManager' in window,
    hasNotification: typeof Notification !== 'undefined',
    permission: typeof Notification !== 'undefined' ? Notification.permission : null,
    // iPadOS reports itself as a Mac; a touch screen tells them apart.
    ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1),
  };
}

export function pushSupport(e: Env = env()): PushSupport {
  if (!e.hasSW || !e.hasPush || !e.hasNotification) return e.ios ? 'install' : 'unsupported';
  if (e.permission === 'denied') return 'denied';
  return 'ok';
}

/** The time a new reminder starts at: the routine's first time, or 08:00. */
export function defaultReminderTime(times: string[] | null | undefined): string {
  return times?.find((t) => /^\d\d:\d\d$/.test(t)) ?? '08:00';
}

export function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
}

async function publicKey(): Promise<Uint8Array<ArrayBuffer>> {
  const cfg = syncConfig();
  if (!cfg) throw new Error('not configured');
  const res = await fetch(`${cfg.url}/functions/v1/habit_push`);
  if (!res.ok) throw new Error(`push key: ${res.status}`);
  return fromB64url(((await res.json()) as { publicKey: string }).publicKey);
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  const ctx = pushContext();
  if (!ctx) throw new Error('not signed in');
  const j = sub.toJSON();
  const { error } = await ctx.client.rpc('habit_save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_tz: timeZone(),
  });
  if (error) throw new Error(error.message);
}

export type EnableResult = 'ok' | 'denied' | 'install' | 'unsupported' | 'offline' | 'failed';

/**
 * Ask for permission and subscribe this phone. Call it straight from a tap:
 * browsers only show the permission prompt in response to a user gesture.
 */
export async function enableDevice(): Promise<EnableResult> {
  const support = pushSupport();
  if (support !== 'ok') return support;
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  try {
    const key = await publicKey();
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await saveSubscription(sub);
    return 'ok';
  } catch (err) {
    return navigator.onLine === false || err instanceof TypeError ? 'offline' : 'failed';
  }
}

/** On start, when signed in: keep this phone's subscription and time zone up to date. */
export async function refreshDevice(): Promise<void> {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) await saveSubscription(sub);
  } catch {
    // Tried again next start.
  }
}

/** Before signing out: stop this phone from getting the account's reminders. */
export async function forgetDevice(): Promise<void> {
  const ctx = pushContext();
  if (!ctx || pushSupport() === 'unsupported' || pushSupport() === 'install') return;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!sub) return;
    await ctx.client.from('habit_push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch {
    // Signing out goes ahead anyway.
  }
}

/** A reminder that is on. at null = at the routine's own times; "HH:MM" = one chosen time. */
export interface Reminder {
  at: string | null;
}

/** Whether the routine has times of day a reminder can follow. */
export function hasTimes(times: string[] | null | undefined): boolean {
  return !!times?.some((t) => /^\d\d:\d\d$/.test(t));
}

/** A new reminder: at the routine's times when it has any, else at 08:00. */
export function defaultReminder(times: string[] | null | undefined): Reminder {
  return { at: hasTimes(times) ? null : defaultReminderTime(times) };
}

/** The routine's reminder: null when off, undefined when it couldn't be loaded. */
export async function loadReminder(routineId: string): Promise<Reminder | null | undefined> {
  const ctx = pushContext();
  if (!ctx) return undefined;
  const { data, error } = await ctx.client.from('habit_reminders').select('at').eq('routine_id', routineId).maybeSingle();
  if (error) return undefined;
  return data ? { at: (data as { at: string | null }).at } : null;
}

export type ReminderResult = 'ok' | 'offline' | 'failed';

/** Turn the reminder on (or change it). at null = at the routine's times. The routine is uploaded first if needed. */
export async function setReminder(routineId: string, at: string | null): Promise<ReminderResult> {
  const ctx = pushContext();
  if (!ctx) return 'failed';
  const r = await db.routines.get(routineId);
  if (r && (r.dirty || !r.household_id)) await syncNow();
  const { error } = await ctx.client.rpc('habit_set_reminder', { p_routine_id: routineId, p_at: at, p_tz: timeZone() });
  if (!error) return 'ok';
  return navigator.onLine === false || /fetch|network/i.test(error.message) ? 'offline' : 'failed';
}

export async function removeReminder(routineId: string): Promise<ReminderResult> {
  const ctx = pushContext();
  if (!ctx) return 'failed';
  const { error } = await ctx.client.from('habit_reminders').delete().eq('routine_id', routineId);
  if (!error) return 'ok';
  return navigator.onLine === false || /fetch|network/i.test(error.message) ? 'offline' : 'failed';
}
