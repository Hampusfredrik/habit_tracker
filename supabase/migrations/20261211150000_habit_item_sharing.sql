-- Vanor: share single routines and trackers instead of a whole household.
--
-- Each user keeps one private household (habit_households + habit_members,
-- owner only). The owner shares one routine or tracker at a time with an email
-- address (habit_shares). The person invited can read it, check the routine off
-- and log entries in the tracker, but cannot change or delete the item itself.
--
-- A routine's check_mode says whether everyone shares one check ('shared') or
-- each person keeps their own ('each'). Checks record who made them (user_id);
-- the app shows only your own checks for an 'each' routine.
--
-- Only habit_ objects are touched. habit_invites was empty when this was written.

-- ---------------------------------------------------------------------------
-- Remove household invites
-- ---------------------------------------------------------------------------

drop table public.habit_invites;
drop function public.habit_accept_invites();
drop policy habit_members_leave on public.habit_members;
revoke delete on public.habit_members from authenticated;

-- ---------------------------------------------------------------------------
-- New columns
-- ---------------------------------------------------------------------------

alter table public.habit_routines
  add column check_mode text not null default 'shared' check (check_mode in ('shared', 'each'));
alter table public.habit_routine_checks add column user_id uuid;

-- ---------------------------------------------------------------------------
-- Shares
-- ---------------------------------------------------------------------------

create table public.habit_shares (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.habit_households (id) on delete cascade,
  routine_id uuid,
  tracker_id uuid,
  -- Who it is shared with (lower case). user_id is set when they sign in.
  email text not null check (email = lower(email) and char_length(email) <= 320),
  user_id uuid,
  -- Shown to the person invited ("Delad av …").
  from_email text check (char_length(from_email) <= 320),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (num_nonnulls(routine_id, tracker_id) = 1),
  foreign key (routine_id, household_id) references public.habit_routines (id, household_id) on delete cascade,
  foreign key (tracker_id, household_id) references public.habit_trackers (id, household_id) on delete cascade,
  unique (routine_id, email),
  unique (tracker_id, email)
);
create index habit_shares_user_idx on public.habit_shares (user_id);
create index habit_shares_email_idx on public.habit_shares (email) where user_id is null;
create index habit_shares_household_idx on public.habit_shares (household_id);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Is this routine / tracker shared with the signed-in user? Used by the
-- policies. security definer so the check doesn't go through habit_shares' own policies.
create function public.habit_shared_routine(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.habit_shares s
    where s.routine_id = rid and s.user_id = (select auth.uid())
  );
$$;

create function public.habit_shared_tracker(tid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.habit_shares s
    where s.tracker_id = tid and s.user_id = (select auth.uid())
  );
$$;

-- On sign-in: accept every share sent to the user's email, then return the
-- user's own households and what is shared with them.
create function public.habit_accept_shares()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  em text := lower(auth.jwt() ->> 'email');
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if em is not null and em <> '' then
    update public.habit_shares set user_id = uid, accepted_at = now()
    where email = em and user_id is null;
  end if;
  return jsonb_build_object(
    'households', coalesce((
      select jsonb_agg(m.household_id order by m.created_at, m.household_id)
      from public.habit_members m where m.user_id = uid), '[]'::jsonb),
    'shared', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'household_id', s.household_id, 'routine_id', s.routine_id,
        'tracker_id', s.tracker_id, 'from_email', s.from_email) order by s.created_at)
      from public.habit_shares s where s.user_id = uid), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.habit_shared_routine(uuid) from public, anon;
revoke execute on function public.habit_shared_tracker(uuid) from public, anon;
revoke execute on function public.habit_accept_shares() from public, anon;
grant execute on function public.habit_shared_routine(uuid) to authenticated;
grant execute on function public.habit_shared_tracker(uuid) to authenticated;
grant execute on function public.habit_accept_shares() to authenticated;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

revoke all on public.habit_shares from anon;
grant select, insert, delete on public.habit_shares to authenticated;
alter table public.habit_shares enable row level security;

-- The owner sees and manages shares of their items; the person invited sees
-- their own shares and can leave (delete) them.
create policy habit_shares_select on public.habit_shares
  for select to authenticated
  using (public.habit_is_member(household_id) or user_id = (select auth.uid()));
create policy habit_shares_insert on public.habit_shares
  for insert to authenticated
  with check (
    public.habit_is_member(household_id)
    and created_by = (select auth.uid())
    and user_id is null and accepted_at is null
    and from_email is not distinct from lower((select auth.jwt()) ->> 'email')
  );
create policy habit_shares_delete on public.habit_shares
  for delete to authenticated
  using (public.habit_is_member(household_id) or user_id = (select auth.uid()));

-- Routines and trackers: the owner as before; the person invited may read only.
drop policy habit_routines_select on public.habit_routines;
create policy habit_routines_select on public.habit_routines for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_routine(id));

drop policy habit_trackers_select on public.habit_trackers;
create policy habit_trackers_select on public.habit_trackers for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_tracker(id));

drop policy habit_variables_select on public.habit_variables;
create policy habit_variables_select on public.habit_variables for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_tracker(tracker_id));

-- Checks and entries: the person invited may also add and change them
-- (deleting is a soft delete, an update). Hard deletes stay owner-only.
drop policy habit_routine_checks_select on public.habit_routine_checks;
drop policy habit_routine_checks_insert on public.habit_routine_checks;
drop policy habit_routine_checks_update on public.habit_routine_checks;
create policy habit_routine_checks_select on public.habit_routine_checks for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_routine(routine_id));
create policy habit_routine_checks_insert on public.habit_routine_checks for insert to authenticated
  with check (public.habit_is_member(household_id) or public.habit_shared_routine(routine_id));
create policy habit_routine_checks_update on public.habit_routine_checks for update to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_routine(routine_id))
  with check (public.habit_is_member(household_id) or public.habit_shared_routine(routine_id));

drop policy habit_entries_select on public.habit_entries;
drop policy habit_entries_insert on public.habit_entries;
drop policy habit_entries_update on public.habit_entries;
create policy habit_entries_select on public.habit_entries for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_tracker(tracker_id));
create policy habit_entries_insert on public.habit_entries for insert to authenticated
  with check (public.habit_is_member(household_id) or public.habit_shared_tracker(tracker_id));
create policy habit_entries_update on public.habit_entries for update to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_tracker(tracker_id))
  with check (public.habit_is_member(household_id) or public.habit_shared_tracker(tracker_id));
