-- Rutiner: the people you share with, with the names you gave them, so the
-- quick picks under "Dela" are the same on all your phones.
--
-- One row per (user, email). Each user only ever sees and changes their own
-- rows. Removing someone keeps the row with deleted = true, so the removal
-- reaches your other phones too (the newest updated_at wins).

create table public.habit_contacts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 320 and email = lower(email)),
  name text not null default '' check (char_length(name) <= 80),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, email)
);

revoke all on public.habit_contacts from anon;
revoke all on public.habit_contacts from authenticated;
grant select, insert, update on public.habit_contacts to authenticated;
alter table public.habit_contacts enable row level security;

create policy habit_contacts_select on public.habit_contacts
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy habit_contacts_insert on public.habit_contacts
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy habit_contacts_update on public.habit_contacts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
