-- Private widget links: each user can create one secret code for the iPhone
-- widget. The Edge Function habit_widget passes the code to
-- habit_widget_data(), which returns only that user's routines (their
-- households' and those shared with them), with the same rules as the
-- policies on habit_routines and habit_routine_checks.
--
-- Only a SHA-256 hash of the code is stored; the code itself is shown once,
-- when it is created. Creating a new code replaces the old one.

create table public.habit_widget_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

alter table public.habit_widget_tokens enable row level security;
revoke all on public.habit_widget_tokens from anon, authenticated;
-- The app only needs to know whether a code exists and when it was made.
grant select (user_id, created_at) on public.habit_widget_tokens to authenticated;
create policy habit_widget_tokens_select on public.habit_widget_tokens
  for select to authenticated using (user_id = (select auth.uid()));

-- Create (or replace) the signed-in user's code; returns it once.
create function public.habit_widget_new_token()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  tok text;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  -- 2 × 122 random bits from the server's strong random source.
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.habit_widget_tokens (user_id, token_hash, created_at)
  values (uid, encode(sha256(convert_to(tok, 'UTF8')), 'hex'), now())
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = excluded.created_at;
  return tok;
end;
$$;

-- Remove the signed-in user's code, so the widget link stops working.
create function public.habit_widget_revoke()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.habit_widget_tokens where user_id = (select auth.uid());
$$;

revoke all on function public.habit_widget_new_token() from public, anon;
revoke all on function public.habit_widget_revoke() from public, anon;
grant execute on function public.habit_widget_new_token() to authenticated;
grant execute on function public.habit_widget_revoke() to authenticated;

-- What the widget shows for one code and one day: the user's routines and that
-- day's checks, or null for an unknown code. Only the Edge Function (service
-- role) may call it; it needs no other grants on the tables it reads.
create function public.habit_widget_data(p_token text, p_day date)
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
