-- Reminders for to-dos with a time (Att göra).
--
-- A to-do with a day and a time can have a reminder: remind_before minutes
-- before it (0 = at the time), in the time zone of the phone that set it
-- (remind_tz). The columns sync with the rest of the to-do, so a reminder set
-- on one phone follows the to-do everywhere and moves with its time.
--
-- The existing pg_cron job runs habit_reminders_tick() every minute; it now
-- also calls the Edge Function habit_push when a to-do reminder is due. The
-- function asks habit_take_due_todo_reminders() what to send. Each to-do's
-- reminder is sent once per due time (habit_todo_reminders_sent), only if the
-- to-do is not done or removed, to the phones of the people in its household.

alter table public.habit_todos
  add column remind_before smallint null check (remind_before between 0 and 10080),
  add column remind_tz text null check (char_length(remind_tz) <= 64);

-- What has been sent: one row per to-do, the time the last reminder was for.
-- Server only: no grants, row-level security with no policies.
create table public.habit_todo_reminders_sent (
  todo_id uuid primary key references public.habit_todos (id) on delete cascade,
  sent_for timestamptz not null
);
revoke all on public.habit_todo_reminders_sent from anon, authenticated;
alter table public.habit_todo_reminders_sent enable row level security;

-- To-do reminders whose time has come (within 15 minutes, so a late or missed
-- cron run still sends) and that haven't been sent for this time.
create function public.habit_due_todo_reminders()
returns table (todo_id uuid, remind_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, x.remind_at
  from public.habit_todos t
  cross join lateral (
    select ((t.due_day + t.due_time::time) at time zone t.remind_tz) - make_interval(mins => t.remind_before) as remind_at
  ) x
  left join public.habit_todo_reminders_sent s on s.todo_id = t.id
  where t.remind_before is not null and t.remind_tz is not null
    and t.due_day is not null and t.due_time is not null
    and t.done_at is null and t.deleted_at is null and t.parent_id is null
    and now() >= x.remind_at and now() < x.remind_at + interval '15 minutes'
    -- Not for a time that had already passed when the to-do was last changed.
    and x.remind_at >= t.updated_at - interval '1 minute'
    and s.sent_for is distinct from x.remind_at;
$$;

-- Marks the due ones as sent and returns the messages: one row per to-do and
-- phone of the people in the to-do's household.
create function public.habit_take_due_todo_reminders()
returns table (endpoint text, p256dh text, auth text, todo_id uuid, title text, due_time text, remind_before integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    -- The condition is on the row itself, so if two calls overlap, the second
    -- sees the reminder already sent and skips it (no double notifications).
    insert into public.habit_todo_reminders_sent as s (todo_id, sent_for)
    select d.todo_id, d.remind_at from public.habit_due_todo_reminders() d
    -- By constraint name: plain "todo_id" would be ambiguous with the result column.
    on conflict on constraint habit_todo_reminders_sent_pkey do update set sent_for = excluded.sent_for
      where s.sent_for is distinct from excluded.sent_for
    returning s.todo_id as tid
  )
  select ps.endpoint, ps.p256dh, ps.auth, t.id, t.title, t.due_time, t.remind_before::integer
  from due d
  join public.habit_todos t on t.id = d.tid
  join public.habit_members m on m.household_id = t.household_id
  join public.habit_push_subscriptions ps on ps.user_id = m.user_id;
end;
$$;

-- The cron job's function, now also for to-dos. Same as before otherwise.
create or replace function public.habit_reminders_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.habit_due_reminder_slots())
     or exists (select 1 from public.habit_due_todo_reminders()) then
    perform net.http_post(
      url := 'https://xkfnazerlmwfdqkntfbs.supabase.co/functions/v1/habit_push',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := '{}'::jsonb
    );
  end if;
end;
$$;

revoke execute on function public.habit_due_todo_reminders() from public, anon, authenticated;
revoke execute on function public.habit_take_due_todo_reminders() from public, anon, authenticated;
revoke execute on function public.habit_reminders_tick() from public, anon, authenticated;
grant execute on function public.habit_take_due_todo_reminders() to service_role;
