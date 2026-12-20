// Edge Function `habit_widget`: today's routines for the iPhone widget.
//
// GET → { day, routines: [{ name, target, times, done }] }
//   day:   today's date in Europe/Stockholm (YYYY-MM-DD)
//   times: today's times of day (time_overrides applied)
//   done:  one boolean per slot (0 … target-1)
//
// Public and read-only by design (verify_jwt = false): it returns only the
// names and today's ticks of routines that are scheduled today and not paused.
// Same rules as habit_take_due_reminders(): days 0 = Monday, pauses {from,to},
// latest check per slot wins. For check_mode 'each', a slot counts as done if
// anyone has ticked it.

const TZ = 'Europe/Stockholm';
const URL_BASE = Deno.env.get('SUPABASE_URL')!;

function authHeaders(): Record<string, string> {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secret = keys ? (JSON.parse(keys) as Record<string, string>).default : undefined;
  if (secret) return { apikey: secret };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return { apikey: legacy, Authorization: `Bearer ${legacy}` };
}

async function rest<T>(path: string): Promise<T> {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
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

function today(): { day: string; dow: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  return { day: `${get('year')}-${get('month')}-${get('day')}`, dow };
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  try {
    const { day, dow } = today();
    const routines = await rest<Routine[]>(
      'habit_routines?select=id,name,days,target,times,time_overrides,pauses,sort,household_id,check_mode&deleted_at=is.null&order=household_id,sort',
    );
    const live = routines.filter(
      (r) => (r.days ?? []).includes(dow) && !(r.pauses ?? []).some((p) => day >= p.from && (p.to == null || day <= p.to)),
    );
    const ids = live.map((r) => r.id);
    const checks = ids.length
      ? await rest<Check[]>(`habit_routine_checks?select=routine_id,slot,done,user_id,updated_at,deleted_at&day=eq.${day}&routine_id=in.(${ids.join(',')})&order=updated_at.desc`)
      : [];
    const out = live.map((r) => {
      // Latest check per slot ('shared') or per slot and person ('each').
      const latest = new Map<string, Check>();
      for (const c of checks) {
        if (c.routine_id !== r.id) continue;
        const key = r.check_mode === 'each' ? `${c.slot}|${c.user_id ?? ''}` : `${c.slot}`;
        if (!latest.has(key)) latest.set(key, c);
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
