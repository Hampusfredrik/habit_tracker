// Edge Function `habit_push`: sends routine and to-do reminders as Web Push messages.
//
// GET  → { publicKey }: the VAPID public key the app subscribes with. The key
//        pair is made here on first use and kept in habit_push_keys (service
//        role only), so the private key never leaves the server.
// POST → sends the reminders that are due now. Called by pg_cron through
//        habit_reminders_tick() only when something is due. It takes no input:
//        what to send comes from habit_take_due_reminders() and
//        habit_take_due_todo_reminders(), which mark each reminder as handled,
//        so a stray call can't send anything extra.
//
// Deployed with verify_jwt = false: the GET is public by design and the POST
// only does what is already due.

import { generateVapidKeys, sendPush, type VapidKeys } from './webpush.ts';
import { todoBody } from './messages.ts';

const SUBJECT = 'https://hampusfredrik.github.io/habit_tracker/';
const APP_URL = 'https://hampusfredrik.github.io/habit_tracker/';
const URL_BASE = Deno.env.get('SUPABASE_URL')!;

// Default secrets in Edge Functions: https://supabase.com/docs/guides/functions/secrets
// New secret keys go in the apikey header only; legacy service_role keys also as Bearer.
function authHeaders(): Record<string, string> {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secret = keys ? (JSON.parse(keys) as Record<string, string>).default : undefined;
  if (secret) return { apikey: secret };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: legacy, Authorization: `Bearer ${legacy}` };
}

async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: { ...authHeaders(), 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res;
}

let cached: VapidKeys | null = null;

async function vapidKeys(): Promise<VapidKeys> {
  if (cached) return cached;
  const read = async () => {
    const rows = (await (await rest('habit_push_keys?select=public_key,private_jwk&id=eq.1')).json()) as { public_key: string; private_jwk: JsonWebKey }[];
    return rows[0] ? { publicKey: rows[0].public_key, privateJwk: rows[0].private_jwk } : null;
  };
  let keys = await read();
  if (!keys) {
    const made = await generateVapidKeys();
    // If two calls race, the first insert wins and both read it back.
    await rest('habit_push_keys', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ id: 1, public_key: made.publicKey, private_jwk: made.privateJwk }),
    });
    keys = await read();
  }
  cached = keys!;
  return cached;
}

interface Due {
  endpoint: string;
  p256dh: string;
  auth: string;
  routine_id: string;
  routine_name: string;
  slot: number; // -1 = the chosen time, 0… = the routine's times of day
  done: number;
  target: number;
}

function message(d: Due) {
  let body: string;
  if (d.slot >= 0) body = d.target > 1 ? `Dags för gång ${d.slot + 1} av ${d.target}.` : 'Dags nu.';
  else body = d.target > 1 ? `${d.done} av ${d.target} avbockade i dag.` : 'Inte avbockad än i dag.';
  // One tag per time of day, so a later reminder doesn't replace an earlier one.
  return { title: d.routine_name, body, tag: `routine-${d.routine_id}-${d.slot}`, url: APP_URL };
}

interface DueTodo {
  endpoint: string;
  p256dh: string;
  auth: string;
  todo_id: string;
  title: string;
  due_time: string; // HH:MM
  remind_before: number; // minutes
}

function todoMessage(d: DueTodo) {
  return { title: d.title, body: todoBody(d.due_time, d.remind_before), tag: `todo-${d.todo_id}`, url: `${APP_URL}#/attgora` };
}

async function sendDue(): Promise<{ sent: number; gone: number; failed: number }> {
  const routines = (await (await rest('rpc/habit_take_due_reminders', { method: 'POST', body: '{}' })).json()) as Due[];
  const todos = (await (await rest('rpc/habit_take_due_todo_reminders', { method: 'POST', body: '{}' })).json()) as DueTodo[];
  const due: { sub: Due | DueTodo; msg: ReturnType<typeof message> }[] = [
    ...routines.map((d) => ({ sub: d, msg: message(d) })),
    ...todos.map((d) => ({ sub: d, msg: todoMessage(d) })),
  ];
  if (!due.length) return { sent: 0, gone: 0, failed: 0 };
  const keys = await vapidKeys();
  let sent = 0;
  let failed = 0;
  const gone: string[] = [];
  await Promise.all(
    due.map(async ({ sub: d, msg }) => {
      try {
        const r = await sendPush(d, msg, keys, SUBJECT, { ttl: 3600 });
        if (r.gone) gone.push(d.endpoint);
        else if (r.status >= 200 && r.status < 300) sent++;
        else {
          failed++;
          console.error('push failed', r.status, new URL(d.endpoint).host);
        }
      } catch (e) {
        failed++;
        console.error('push error', String(e));
      }
    }),
  );
  for (const endpoint of new Set(gone)) {
    await rest(`habit_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: 'DELETE' });
  }
  return { sent, gone: gone.length, failed };
}

const CORS = {
  'Access-Control-Allow-Origin': 'https://hampusfredrik.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    if (req.method === 'GET') {
      return Response.json({ publicKey: (await vapidKeys()).publicKey }, { headers: CORS });
    }
    if (req.method === 'POST') return Response.json(await sendDue(), { headers: CORS });
    return new Response('method not allowed', { status: 405, headers: CORS });
  } catch (e) {
    console.error(String(e));
    return Response.json({ error: 'internal' }, { status: 500, headers: CORS });
  }
});
