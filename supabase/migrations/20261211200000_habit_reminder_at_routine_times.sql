-- Reminders at the routine's own times (the default), or at one chosen time.
--
-- habit_reminders.at: null = at the routine's times (one notification per time
-- of day, using the weekday's own times when the routine has them), or "HH:MM"
-- for one chosen time. What has been sent today is kept per slot (sent_day +
-- sent_slots; slot -1 is the chosen time), so each time of day is sent at most once.

alter table public.habit_reminders alter column at drop not null;
alter table public.habit_reminders drop column last_sent;
alter table public.habit_reminders add column sent_day date;
alter table public.habit_reminders add column sent_slots smallint[] not null default '{}';

drop function public.habit_reminders_tick();
drop function public.habit_take_due_reminders();
drop function public.habit_due_reminders();
drop function public.habit_set_reminder(uuid, text, text);

-- p_at null = at the routine's times.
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
    -- A changed time today can still fire today.
    set at = excluded.at, tz = excluded.tz, sent_day = null, sent_slots = '{}', updated_at = now();
end;
$$;

revoke execute on function public.habit_set_reminder(uuid, text, text) from public, anon;
grant execute on function public.habit_set_reminder(uuid, text, text) to authenticated;

-- The reminder times that have come (within 15 minutes, so a late or missed cron
-- run still sends) and haven't been sent today. slot -1 = the chosen time,
-- 0… = the routine's times of day (the weekday's own times if it has them, as in the app).
create function public.habit_due_reminder_slots()
returns table (user_id uuid, routine_id uuid, slot smallint, today date)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select r.user_id, r.routine_id, r.at, r.sent_day, r.sent_slots, ro.times, ro.time_overrides,
      (now() at time zone r.tz) as local
    from public.habit_reminders r
    join public.habit_routines ro on ro.id = r.routine_id
    where ro.deleted_at is null
  ),
  slots as (
    select b.user_id, b.routine_id, b.sent_day, b.sent_slots, b.local, (-1)::smallint as slot, b.at as t
    from base b
    where b.at is not null
    union all
    select b.user_id, b.routine_id, b.sent_day, b.sent_slots, b.local, (s.i - 1)::smallint, s.t
    from base b
    cross join lateral jsonb_array_elements_text(
      case when b.times is null then null else coalesce(
        (select o->'times' from jsonb_array_elements(b.time_overrides) o
          where o->'days' @> jsonb_build_array(extract(isodow from b.local)::int - 1) limit 1),
        to_jsonb(b.times)
      ) end
    ) with ordinality s(t, i)
    where b.at is null
  )
  select x.user_id, x.routine_id, x.slot, x.local::date
  from slots x
  where x.t ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and x.local - (x.local::date + x.t::time) >= interval '0'
    and x.local - (x.local::date + x.t::time) < interval '15 minutes'
    and not (x.sent_day is not distinct from x.local::date and x.slot = any (x.sent_slots));
$$;

-- Marks the due times as sent and returns the messages to send: one row per
-- time, subscription and person, only for routines that are planned, not paused,
-- and not done (the chosen time: the whole routine; a routine time: that time's
-- check), and that the person still has access to.
create function public.habit_take_due_reminders()
returns table (endpoint text, p256dh text, auth text, routine_id uuid, routine_name text, slot integer, done integer, target integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select d.user_id, d.routine_id, d.today, array_agg(d.slot) as slots
    from public.habit_due_reminder_slots() d
    group by d.user_id, d.routine_id, d.today
  ),
  marked as (
    -- The condition is on the row itself, so if two calls overlap, the second
    -- sees these slots already sent and skips them (no double notifications).
    update public.habit_reminders r
    set sent_slots = case when r.sent_day = g.today then r.sent_slots || g.slots else g.slots end,
        sent_day = g.today
    from due g
    where r.user_id = g.user_id and r.routine_id = g.routine_id
      and not (r.sent_day is not distinct from g.today and r.sent_slots && g.slots)
    returning r.user_id, r.routine_id, g.today, g.slots
  ),
  each_slot as (
    select m.user_id, m.routine_id, m.today, u.slot
    from marked m cross join lateral unnest(m.slots) as u(slot)
  ),
  -- The newest check row per slot decides, as in the app.
  latest as (
    select e.user_id, e.routine_id, e.slot as due_slot, c.slot, c.done, c.deleted_at
    from each_slot e
    join public.habit_routines ro on ro.id = e.routine_id
    cross join lateral (
      select distinct on (c.slot) c.slot, c.done, c.deleted_at
      from public.habit_routine_checks c
      where c.routine_id = e.routine_id and c.day = e.today
        and (ro.check_mode = 'shared' or c.user_id is null or c.user_id = e.user_id)
      order by c.slot, c.updated_at desc
    ) c
  ),
  todo as (
    select e.user_id, ro.id as rid, ro.name, e.slot::integer as s, ro.target::integer as tgt,
      (select count(*)::integer from latest l
        where l.user_id = e.user_id and l.routine_id = e.routine_id and l.due_slot = e.slot
          and l.done and l.deleted_at is null) as n_done,
      exists (select 1 from latest l
        where l.user_id = e.user_id and l.routine_id = e.routine_id and l.due_slot = e.slot
          and l.slot = e.slot and l.done and l.deleted_at is null) as slot_done
    from each_slot e
    join public.habit_routines ro on ro.id = e.routine_id
    where ro.deleted_at is null
      and (extract(isodow from e.today)::smallint - 1) = any (ro.days)
      and not exists (
        select 1 from jsonb_array_elements(ro.pauses) p
        where e.today::text >= p->>'from' and (p->>'to' is null or e.today::text <= p->>'to')
      )
      and (
        exists (select 1 from public.habit_members m where m.household_id = ro.household_id and m.user_id = e.user_id)
        or exists (select 1 from public.habit_shares sh where sh.routine_id = ro.id and sh.user_id = e.user_id)
      )
  )
  select s.endpoint, s.p256dh, s.auth, t.rid, t.name, t.s, t.n_done, t.tgt
  from todo t
  join public.habit_push_subscriptions s on s.user_id = t.user_id
  where (t.s = -1 and t.n_done < t.tgt) or (t.s >= 0 and not t.slot_done);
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
  if exists (select 1 from public.habit_due_reminder_slots()) then
    perform net.http_post(
      url := 'https://xkfnazerlmwfdqkntfbs.supabase.co/functions/v1/habit_push',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := '{}'::jsonb
    );
  end if;
end;
$$;

revoke execute on function public.habit_due_reminder_slots() from public, anon, authenticated;
revoke execute on function public.habit_take_due_reminders() from public, anon, authenticated;
revoke execute on function public.habit_reminders_tick() from public, anon, authenticated;
grant execute on function public.habit_take_due_reminders() to service_role;
