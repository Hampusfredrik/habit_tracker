-- Vanor (habit tracker): sync and sharing schema.
--
-- This app shares the Supabase project "Mindmap claude" with another app.
-- Everything created here starts with habit_, and nothing else in the project
-- is changed. Every table has row-level security: a signed-in user can only
-- read and write rows of households they are a member of. The anon role gets
-- no access at all.
--
-- Shapes match BUILD_BRIEF.md §5 and src/db.ts. Ids are client-generated
-- UUIDs. updated_at is the client's clock (last write wins); server_updated_at
-- is set by a trigger and is what devices pull by.

-- ---------------------------------------------------------------------------
-- Households and members
-- ---------------------------------------------------------------------------

create table public.habit_households (
  id uuid primary key,
  name text not null default 'Hushåll' check (char_length(name) <= 100),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

create table public.habit_members (
  household_id uuid not null references public.habit_households (id) on delete cascade,
  user_id uuid not null,
  email text,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index habit_members_user_idx on public.habit_members (user_id);

create table public.habit_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.habit_households (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 320),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (household_id, email)
);

-- ---------------------------------------------------------------------------
-- Synced data
-- ---------------------------------------------------------------------------

create table public.habit_routines (
  id uuid primary key,
  household_id uuid not null references public.habit_households (id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  days smallint[] not null,
  target smallint not null check (target between 1 and 12),
  times text[],
  time_overrides jsonb not null default '[]'::jsonb,
  pauses jsonb not null default '[]'::jsonb,
  sort integer not null default 0,
  created_at timestamptz,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, household_id)
);

create table public.habit_routine_checks (
  id uuid primary key,
  household_id uuid not null,
  routine_id uuid not null,
  day date not null,
  slot smallint not null check (slot between 0 and 11),
  done boolean not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  -- A check belongs to a routine in the same household.
  foreign key (routine_id, household_id) references public.habit_routines (id, household_id) on delete cascade
);

create table public.habit_trackers (
  id uuid primary key,
  household_id uuid not null references public.habit_households (id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  combine boolean not null default false,
  sort integer not null default 0,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, household_id)
);

create table public.habit_variables (
  id uuid primary key,
  household_id uuid not null,
  tracker_id uuid not null,
  label text not null check (char_length(label) <= 200),
  type text not null check (type in ('count', 'number', 'duration', 'binary', 'ordinal', 'text')),
  unit text check (char_length(unit) <= 40),
  levels text[],
  sort integer not null default 0,
  archived boolean not null default false,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  foreign key (tracker_id, household_id) references public.habit_trackers (id, household_id) on delete cascade
);

create table public.habit_entries (
  id uuid primary key,
  household_id uuid not null,
  tracker_id uuid not null,
  at timestamptz not null,
  note text check (char_length(note) <= 2000),
  created_by uuid,
  vals jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  foreign key (tracker_id, household_id) references public.habit_trackers (id, household_id) on delete cascade
);

-- Devices pull "everything in my household changed after X".
create index habit_routines_pull_idx on public.habit_routines (household_id, server_updated_at, id);
create index habit_routine_checks_pull_idx on public.habit_routine_checks (household_id, server_updated_at, id);
create index habit_trackers_pull_idx on public.habit_trackers (household_id, server_updated_at, id);
create index habit_variables_pull_idx on public.habit_variables (household_id, server_updated_at, id);
create index habit_entries_pull_idx on public.habit_entries (household_id, server_updated_at, id);
-- Foreign keys from child tables.
create index habit_routine_checks_routine_idx on public.habit_routine_checks (routine_id, household_id);
create index habit_variables_tracker_idx on public.habit_variables (tracker_id, household_id);
create index habit_entries_tracker_idx on public.habit_entries (tracker_id, household_id);
create index habit_invites_email_idx on public.habit_invites (email) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Is the signed-in user a member of this household? Used by the policies.
-- security definer so it can read habit_members without recursing into its policies.
create function public.habit_is_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.habit_members m
    where m.household_id = hid and m.user_id = (select auth.uid())
  );
$$;

-- Before insert/update on synced tables: stamp server_updated_at, keep
-- last-write-wins on the server too (an older change never overwrites a newer
-- one), and never let a row move to another household.
create function public.habit_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id then
      raise exception 'household_id cannot change';
    end if;
    if new.updated_at < old.updated_at then
      return old;
    end if;
  end if;
  new.server_updated_at := now();
  return new;
end;
$$;

create trigger habit_routines_touch before insert or update on public.habit_routines
  for each row execute function public.habit_touch();
create trigger habit_routine_checks_touch before insert or update on public.habit_routine_checks
  for each row execute function public.habit_touch();
create trigger habit_trackers_touch before insert or update on public.habit_trackers
  for each row execute function public.habit_touch();
create trigger habit_variables_touch before insert or update on public.habit_variables
  for each row execute function public.habit_touch();
create trigger habit_entries_touch before insert or update on public.habit_entries
  for each row execute function public.habit_touch();

-- Create a household with the signed-in user as owner (first sign-in).
-- Safe to call again with the same id.
create function public.habit_create_household(hid uuid, hname text default 'Hushåll')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  insert into public.habit_households (id, name, created_by)
  values (hid, coalesce(nullif(hname, ''), 'Hushåll'), uid)
  on conflict (id) do nothing;
  if not exists (select 1 from public.habit_households h where h.id = hid and h.created_by = uid) then
    raise exception 'household belongs to someone else';
  end if;
  insert into public.habit_members (household_id, user_id, email, role)
  values (hid, uid, lower(auth.jwt() ->> 'email'), 'owner')
  on conflict (household_id, user_id) do nothing;
  return hid;
end;
$$;

-- On sign-in: join every household that has a pending invite for the user's
-- email, then return the user's households, oldest membership first.
create function public.habit_accept_invites()
returns setof uuid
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
    insert into public.habit_members (household_id, user_id, email, role)
    select i.household_id, uid, em, 'member'
    from public.habit_invites i
    where i.email = em and i.accepted_at is null
    on conflict (household_id, user_id) do nothing;
    update public.habit_invites set accepted_at = now()
    where email = em and accepted_at is null;
  end if;
  return query
    select m.household_id from public.habit_members m
    where m.user_id = uid
    order by m.created_at, m.household_id;
end;
$$;

-- Only signed-in users may call the functions.
revoke execute on function public.habit_is_member(uuid) from public, anon;
revoke execute on function public.habit_touch() from public, anon, authenticated;
revoke execute on function public.habit_create_household(uuid, text) from public, anon;
revoke execute on function public.habit_accept_invites() from public, anon;
grant execute on function public.habit_is_member(uuid) to authenticated;
grant execute on function public.habit_create_household(uuid, text) to authenticated;
grant execute on function public.habit_accept_invites() to authenticated;

-- ---------------------------------------------------------------------------
-- Access: no anon access; row-level security for signed-in users
-- ---------------------------------------------------------------------------

revoke all on public.habit_households, public.habit_members, public.habit_invites,
  public.habit_routines, public.habit_routine_checks, public.habit_trackers,
  public.habit_variables, public.habit_entries from anon;

grant select on public.habit_households, public.habit_members to authenticated;
grant select, insert, delete on public.habit_invites to authenticated;
grant delete on public.habit_members to authenticated;
grant select, insert, update, delete on public.habit_routines, public.habit_routine_checks,
  public.habit_trackers, public.habit_variables, public.habit_entries to authenticated;

alter table public.habit_households enable row level security;
alter table public.habit_members enable row level security;
alter table public.habit_invites enable row level security;
alter table public.habit_routines enable row level security;
alter table public.habit_routine_checks enable row level security;
alter table public.habit_trackers enable row level security;
alter table public.habit_variables enable row level security;
alter table public.habit_entries enable row level security;

-- Households: members can see them. Created only through habit_create_household.
create policy habit_households_select on public.habit_households
  for select to authenticated using (public.habit_is_member(id));

-- Members: members can see who else is in their household; anyone can leave.
-- Added only through habit_create_household and habit_accept_invites.
create policy habit_members_select on public.habit_members
  for select to authenticated using (public.habit_is_member(household_id));
create policy habit_members_leave on public.habit_members
  for delete to authenticated using (user_id = (select auth.uid()));

-- Invites: members can invite, see and withdraw invites to their household.
create policy habit_invites_select on public.habit_invites
  for select to authenticated using (public.habit_is_member(household_id));
create policy habit_invites_insert on public.habit_invites
  for insert to authenticated
  with check (public.habit_is_member(household_id) and created_by = (select auth.uid()));
create policy habit_invites_delete on public.habit_invites
  for delete to authenticated using (public.habit_is_member(household_id));

-- Synced data: full access to rows of the user's households, nothing else.
create policy habit_routines_select on public.habit_routines for select to authenticated using (public.habit_is_member(household_id));
create policy habit_routines_insert on public.habit_routines for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_routines_update on public.habit_routines for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_routines_delete on public.habit_routines for delete to authenticated using (public.habit_is_member(household_id));

create policy habit_routine_checks_select on public.habit_routine_checks for select to authenticated using (public.habit_is_member(household_id));
create policy habit_routine_checks_insert on public.habit_routine_checks for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_routine_checks_update on public.habit_routine_checks for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_routine_checks_delete on public.habit_routine_checks for delete to authenticated using (public.habit_is_member(household_id));

create policy habit_trackers_select on public.habit_trackers for select to authenticated using (public.habit_is_member(household_id));
create policy habit_trackers_insert on public.habit_trackers for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_trackers_update on public.habit_trackers for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_trackers_delete on public.habit_trackers for delete to authenticated using (public.habit_is_member(household_id));

create policy habit_variables_select on public.habit_variables for select to authenticated using (public.habit_is_member(household_id));
create policy habit_variables_insert on public.habit_variables for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_variables_update on public.habit_variables for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_variables_delete on public.habit_variables for delete to authenticated using (public.habit_is_member(household_id));

create policy habit_entries_select on public.habit_entries for select to authenticated using (public.habit_is_member(household_id));
create policy habit_entries_insert on public.habit_entries for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_entries_update on public.habit_entries for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_entries_delete on public.habit_entries for delete to authenticated using (public.habit_is_member(household_id));
