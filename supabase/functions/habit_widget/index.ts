// Edge Function `habit_widget`: today's routines for the iPhone widget.
//
// GET ?token=… → { day, routines: [{ name, target, times, done }] }
//   day:   today's date in Europe/Stockholm (YYYY-MM-DD)
//   times: today's times of day (time_overrides applied)
//   done:  one boolean per slot (0 … target-1)
//
// Private: the widget sends the user's secret code (made in the app under
// Inställningar → Widget). verify_jwt is off because the widget has no login;
// the code is checked instead. habit_widget_data() (security definer, callable
// by the service role only) returns that user's routines (their households'
// and those shared with them) and today's checks, or null for an unknown code,
// which gives 401 and no data.
//
// Only routines scheduled today and not paused are returned. Same rules as
// habit_take_due_reminders(): days 0 = Monday, pauses {from,to}, latest check
// per slot wins. For check_mode 'each', only the user's own ticks count.

const TZ = 'Europe/Stockholm';
const URL_BASE = Deno.env.get('SUPABASE_URL')!;

function authHeaders(): Record<string, string> {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secret = keys ? (JSON.parse(keys) as Record<string, string>).default : undefined;
  if (secret) return { apikey: secret };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: legacy, Authorization: `Bearer ${legacy}` };
}

async function widgetData(token: string, day: string): Promise<Data | null> {
  const res = await fetch(`${URL_BASE}/rest/v1/rpc/habit_widget_data`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_day: day }),
  });
  if (!res.ok) throw new Error(`habit_widget_data: ${res.status}`);
  return (await res.json()) as Data | null;
}

interface Routine {
  id: string;
  name: string;
  days: number[];
  target: number;
  times: string[] | null;
  time_overrides: { days: number[]; times: string[] }[] | null;
  pauses: { from: string; to?: string | null }[] | null;
  sort: number;
  household_id: string;
  check_mode: 'shared' | 'each';
}
interface Check {
  routine_id: string;
  slot: number;
  done: boolean;
  user_id: string | null;
  updated_at: string;
  deleted_at: string | null;
}
interface Data {
  user_id: string;
  routines: Routine[];
  checks: Check[];
}

const TOKEN = /^[0-9a-f]{64}$/;

function today(): { day: string; dow: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  return { day: `${get('year')}-${get('month')}-${get('day')}`, dow };
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  const token = new URL(req.url).searchParams.get('token') ?? '';
  const denied = () => Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (!TOKEN.test(token)) return denied();
  try {
    const { day, dow } = today();
    const data = await widgetData(token, day);
    if (!data) return denied();
    const live = data.routines.filter(
      (r) => (r.days ?? []).includes(dow) && !(r.pauses ?? []).some((p) => day >= p.from && (p.to == null || day <= p.to)),
    );
    const out = live.map((r) => {
      // Latest check per slot; for 'each', only the user's own checks.
      const latest = new Map<number, Check>();
      for (const c of data.checks) {
        if (c.routine_id !== r.id) continue;
        if (r.check_mode === 'each' && c.user_id !== data.user_id) continue;
        if (!latest.has(c.slot)) latest.set(c.slot, c);
      }
      const done = Array.from({ length: r.target }, (_, s) =>
        [...latest.values()].some((c) => c.slot === s && c.done && !c.deleted_at),
      );
      const override = (r.time_overrides ?? []).find((o) => o.days?.includes(dow));
      return { name: r.name, target: r.target, times: override?.times ?? r.times ?? [], done };
    });
    return Response.json({ day, routines: out }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error(String(e));
    return Response.json({ error: 'internal' }, { status: 500 });
  }
});
