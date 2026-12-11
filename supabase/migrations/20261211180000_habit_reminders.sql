-- Reminders: push notifications for routines.
--
-- Each person turns on "Påminn mig" for a routine and picks a time. Every
-- minute pg_cron runs habit_reminders_tick(). Only when a reminder is due does
-- it call the Edge Function habit_push (through pg_net), which asks
-- habit_take_due_reminders() what to send and sends the Web Push messages.
-- A reminder is not sent if the routine is already done today (one check for
-- everyone: by anyone; one each: by the person), on a day it isn't planned, or
-- while it is paused. Days and times are in the person's own time zone.
--
-- Scheduling with pg_cron + pg_net follows Supabase's guide
-- https://supabase.com/docs/guides/functions/schedule-functions

-- Project-wide extensions (needed for the schedule). pg_cron makes its own
-- `cron` schema; pg_net goes in `extensions` and makes the `net` schema.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row per phone/browser that allows notifications (a Web Push subscription).
create table public.habit_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index habit_push_subscriptions_user on public.habit_push_subscriptions (user_id);

-- One row per person and routine with a reminder on.
create table public.habit_reminders (
  user_id uuid not null,
  routine_id uuid not null references public.habit_routines (id) on delete cascade,
  at text not null check (at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  tz text not null check (char_length(tz) <= 64),
  last_sent date,
  updated_at timestamptz not null default now(),
  primary key (user_id, routine_id)
);
create index habit_reminders_routine on public.habit_reminders (routine_id);

-- The VAPID key pair (one row). Made by the Edge Function on first use, so the
-- private key never leaves the server. Only the service role can read it.
create table public.habit_push_keys (
  id smallint primary key default 1 check (id = 1),
  public_key text not null,
  private_jwk jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------

-- Save this phone's subscription for the signed-in user. If the same phone was
-- used with another account, the old row is replaced (the endpoint is only
-- known to that phone). Also moves the user's reminders to the phone's time zone.
create function public.habit_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_tz text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform now() at time zone p_tz; -- raises on an unknown time zone
  insert into public.habit_push_subscriptions (user_id, endpoint, p256dh, auth)
  values (uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now();
  update public.habit_reminders set tz = p_tz, updated_at = now()
  where user_id = uid and tz is distinct from p_tz;
end;
$$;

-- Turn a reminder on (or change its time) for a routine the user owns or that
-- is shared with them.
create function public.habit_set_reminder(p_routine_id uuid, p_at text, p_tz text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  hid uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select household_id into hid from public.habit_routines where id = p_routine_id and deleted_at is null;
  if hid is null or not (public.habit_is_member(hid) or public.habit_shared_routine(p_routine_id)) then
    raise exception 'no access to routine';
  end if;
  perform now() at time zone p_tz; -- raises on an unknown time zone
  insert into public.habit_reminders (user_id, routine_id, at, tz)
  values (uid, p_routine_id, p_at, p_tz)
  on conflict (user_id, routine_id) do update
    -- A new time today can still fire today.
    set at = excluded.at, tz = excluded.tz, last_sent = null, updated_at = now();
end;
$$;

revoke execute on function public.habit_save_push_subscription(text, text, text, text) from public, anon;
revoke execute on function public.habit_set_reminder(uuid, text, text) from public, anon;
grant execute on function public.habit_save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.habit_set_reminder(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Due reminders (server only)
-- ---------------------------------------------------------------------------

-- Reminders whose time has come today (within 15 minutes, so a late or missed
-- cron run still sends) and that haven't been handled today.
create function public.habit_due_reminders()
returns setof public.habit_reminders
language sql
stable
security definer
set search_path = ''
as $$
  select r.*
  from public.habit_reminders r
  cross join lateral (select (now() at time zone r.tz) as local) t
  where (r.last_sent is null or r.last_sent < t.local::date)
    and t.local - (t.local::date + r.at::time) >= interval '0'
    and t.local - (t.local::date + r.at::time) < interval '15 minutes';
$$;

-- Marks the due reminders as handled today and returns the messages to send:
-- one row per reminder and subscription, only for routines that are planned,
-- not paused and not done today, and that the person still has access to.
create function public.habit_take_due_reminders()
returns table (endpoint text, p256dh text, auth text, routine_id uuid, routine_name text, done integer, target integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    -- The conditions are on the row itself, so if two calls overlap, the second
    -- sees last_sent already set and skips it (no double notifications).
    update public.habit_reminders r
    set last_sent = (now() at time zone r.tz)::date
    where (r.last_sent is null or r.last_sent < (now() at time zone r.tz)::date)
      and (now() at time zone r.tz) - ((now() at time zone r.tz)::date + r.at::time) >= interval '0'
      and (now() at time zone r.tz) - ((now() at time zone r.tz)::date + r.at::time) < interval '15 minutes'
    returning r.user_id, r.routine_id, r.last_sent as today
  ),
  todo as (
    select d.user_id, ro.id as routine_id, ro.name, ro.target::integer as target,
      (
        select count(*)::integer from (
          -- The newest row per slot decides, as in the app.
          select distinct on (c.slot) c.done, c.deleted_at
          from public.habit_routine_checks c
          where c.routine_id = ro.id and c.day = d.today
            and (ro.check_mode = 'shared' or c.user_id is null or c.user_id = d.user_id)
          order by c.slot, c.updated_at desc
        ) s where s.done and s.deleted_at is null
      ) as done
    from due d
    join public.habit_routines ro on ro.id = d.routine_id
    where ro.deleted_at is null
      and (extract(isodow from d.today)::smallint - 1) = any (ro.days)
      and not exists (
        select 1 from jsonb_array_elements(ro.pauses) p
        where d.today::text >= p->>'from' and (p->>'to' is null or d.today::text <= p->>'to')
      )
      and (
        exists (select 1 from public.habit_members m where m.household_id = ro.household_id and m.user_id = d.user_id)
        or exists (select 1 from public.habit_shares sh where sh.routine_id = ro.id and sh.user_id = d.user_id)
      )
  )
  select s.endpoint, s.p256dh, s.auth, t.routine_id, t.name, t.done, t.target
  from todo t
  join public.habit_push_subscriptions s on s.user_id = t.user_id
  where t.done < t.target;
end;
$$;

-- Run by pg_cron every minute: calls the Edge Function only when something is due.
create function public.habit_reminders_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.habit_due_reminders()) then
    perform net.http_post(
      url := 'https://xkfnazerlmwfdqkntfbs.supabase.co/functions/v1/habit_push',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := '{}'::jsonb
    );
  end if;
end;
$$;

revoke execute on function public.habit_due_reminders() from public, anon, authenticated;
revoke execute on function public.habit_take_due_reminders() from public, anon, authenticated;
revoke execute on function public.habit_reminders_tick() from public, anon, authenticated;
grant execute on function public.habit_take_due_reminders() to service_role;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

revoke all on public.habit_push_subscriptions from anon, authenticated;
revoke all on public.habit_reminders from anon, authenticated;
revoke all on public.habit_push_keys from anon, authenticated;
-- Writes go through the functions above; people can see and remove their own rows.
grant select, delete on public.habit_push_subscriptions to authenticated;
grant select, delete on public.habit_reminders to authenticated;

alter table public.habit_push_subscriptions enable row level security;
alter table public.habit_reminders enable row level security;
alter table public.habit_push_keys enable row level security; -- no policies: service role only

create policy habit_push_subscriptions_select on public.habit_push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy habit_push_subscriptions_delete on public.habit_push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));
create policy habit_reminders_select on public.habit_reminders
  for select to authenticated using (user_id = (select auth.uid()));
create policy habit_reminders_delete on public.habit_reminders
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Schedule
-- ---------------------------------------------------------------------------

select cron.schedule('habit_reminders_tick', '* * * * *', $$select public.habit_reminders_tick()$$);
