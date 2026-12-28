-- Att göra: a to-do list with categories and priorities. Each item can have a
-- day (and a time) or none. Rows belong to the user's own household and sync
-- like routines and trackers: same columns for last-write-wins
-- (updated_at, deleted_at, server_updated_at), same touch trigger, same
-- member-only row-level security. Nothing here is shared with others.

create table public.habit_todo_categories (
  id uuid primary key,
  household_id uuid not null references public.habit_households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  sort integer not null default 0,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table public.habit_todos (
  id uuid primary key,
  household_id uuid not null references public.habit_households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  note text check (char_length(note) <= 2000),
  -- No foreign key: a removed category is a soft delete, and the app shows
  -- an item whose category is gone as having none.
  category_id uuid,
  -- 0 none, 1 low, 2 medium, 3 high.
  priority smallint not null default 0 check (priority between 0 and 3),
  due_day date,
  due_time text check (due_time is null or (due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and due_day is not null)),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

-- Devices pull "everything in my household changed after X".
create index habit_todo_categories_pull_idx on public.habit_todo_categories (household_id, server_updated_at, id);
create index habit_todos_pull_idx on public.habit_todos (household_id, server_updated_at, id);

create trigger habit_todo_categories_touch before insert or update on public.habit_todo_categories
  for each row execute function public.habit_touch();
create trigger habit_todos_touch before insert or update on public.habit_todos
  for each row execute function public.habit_touch();

revoke all on public.habit_todo_categories, public.habit_todos from anon;
grant select, insert, update, delete on public.habit_todo_categories, public.habit_todos to authenticated;

alter table public.habit_todo_categories enable row level security;
alter table public.habit_todos enable row level security;

create policy habit_todo_categories_select on public.habit_todo_categories for select to authenticated using (public.habit_is_member(household_id));
create policy habit_todo_categories_insert on public.habit_todo_categories for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_todo_categories_update on public.habit_todo_categories for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_todo_categories_delete on public.habit_todo_categories for delete to authenticated using (public.habit_is_member(household_id));

create policy habit_todos_select on public.habit_todos for select to authenticated using (public.habit_is_member(household_id));
create policy habit_todos_insert on public.habit_todos for insert to authenticated with check (public.habit_is_member(household_id));
create policy habit_todos_update on public.habit_todos for update to authenticated using (public.habit_is_member(household_id)) with check (public.habit_is_member(household_id));
create policy habit_todos_delete on public.habit_todos for delete to authenticated using (public.habit_is_member(household_id));

-- Live updates between the user's phones, as for the other synced tables.
alter publication supabase_realtime add table public.habit_todo_categories, public.habit_todos;
