-- Delrutiner: a routine can belong to a main routine (e.g. Morgonrutin →
-- Ta medicin, Borsta tänderna). A step is an ordinary row in habit_routines
-- with parent_id set, in the same household as its main routine, so the
-- existing policies, sync and checks cover it. The main routine is done when
-- all its steps are; the app keeps the main routine's own check in step.

alter table public.habit_routines
  add column parent_id uuid null,
  add constraint habit_routines_parent_not_self check (parent_id is null or parent_id <> id);

-- The widget shows main routines only, not their steps.
create or replace function public.habit_widget_data(p_token text, p_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with u as (
    select t.user_id from public.habit_widget_tokens t
    where t.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  ),
  r as (
    select r.id, r.name, r.days, r.target, r.times, r.time_overrides, r.pauses, r.sort, r.household_id, r.check_mode
    from public.habit_routines r, u
    where r.deleted_at is null
      and r.parent_id is null
      and (
        exists (select 1 from public.habit_members m where m.household_id = r.household_id and m.user_id = u.user_id)
        or exists (select 1 from public.habit_shares s where s.routine_id = r.id and s.user_id = u.user_id)
      )
  )
  select case when not exists (select 1 from u) then null else jsonb_build_object(
    'user_id', (select user_id from u),
    'routines', coalesce((select jsonb_agg(to_jsonb(r) order by r.household_id, r.sort) from r), '[]'::jsonb),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'routine_id', c.routine_id, 'slot', c.slot, 'done', c.done, 'user_id', c.user_id,
        'updated_at', c.updated_at, 'deleted_at', c.deleted_at) order by c.updated_at desc)
      from public.habit_routine_checks c
      where c.day = p_day and c.routine_id in (select id from r)
    ), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.habit_widget_data(text, date) from public, anon, authenticated;
grant execute on function public.habit_widget_data(text, date) to service_role;
