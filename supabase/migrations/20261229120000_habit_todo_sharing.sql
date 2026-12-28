-- Subcategories, and sharing a to-do list (a category) like routines and trackers.
--
-- A category can sit under another one (parent_id, one level, kept by the app).
--
-- The owner shares one category at a time (habit_shares.todo_category_id).
-- The person invited sees the category and every to-do in it, and can add,
-- change and tick off to-dos in it (subtasks carry their to-do's category).
-- Only the owner can rename or remove the category itself or delete rows for
-- good; removing a to-do is a soft delete, an update, as everywhere else.
-- To-do reminders go to everyone the list is shared with as well. Sharing a
-- category shares its subcategories and their to-dos too.

-- Subcategories. No foreign key: removals are soft deletes.
alter table public.habit_todo_categories add column parent_id uuid null check (parent_id is distinct from id);

-- habit_shares: a third kind of item.
alter table public.habit_todo_categories add constraint habit_todo_categories_id_household_id_key unique (id, household_id);

alter table public.habit_shares add column todo_category_id uuid;
alter table public.habit_shares drop constraint habit_shares_check;
alter table public.habit_shares add constraint habit_shares_check check (num_nonnulls(routine_id, tracker_id, todo_category_id) = 1);
alter table public.habit_shares add constraint habit_shares_todo_category_id_household_id_fkey
  foreign key (todo_category_id, household_id) references public.habit_todo_categories (id, household_id) on delete cascade;
alter table public.habit_shares add constraint habit_shares_todo_category_id_email_key unique (todo_category_id, email);

-- Is this category (in this household), or the category it sits under,
-- shared with the signed-in user?
create function public.habit_shared_todo_category(cid uuid, hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select cid is not null and exists (
    select 1 from public.habit_shares s
    where s.household_id = hid and s.user_id = (select auth.uid())
      and (s.todo_category_id = cid or s.todo_category_id = (
        select c.parent_id from public.habit_todo_categories c where c.id = cid and c.household_id = hid))
  );
$$;
revoke execute on function public.habit_shared_todo_category(uuid, uuid) from public, anon;
grant execute on function public.habit_shared_todo_category(uuid, uuid) to authenticated;

-- Same as before, with todo_category_id in what is shared with the user.
create or replace function public.habit_accept_shares()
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
        'tracker_id', s.tracker_id, 'todo_category_id', s.todo_category_id,
        'from_email', s.from_email) order by s.created_at)
      from public.habit_shares s where s.user_id = uid), '[]'::jsonb)
  );
end;
$$;

-- Categories: the person invited may read a shared one.
drop policy habit_todo_categories_select on public.habit_todo_categories;
create policy habit_todo_categories_select on public.habit_todo_categories for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_todo_category(id, household_id));

-- To-dos: the person invited may read, add and change those in a shared category.
drop policy habit_todos_select on public.habit_todos;
drop policy habit_todos_insert on public.habit_todos;
drop policy habit_todos_update on public.habit_todos;
create policy habit_todos_select on public.habit_todos for select to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_todo_category(category_id, household_id));
create policy habit_todos_insert on public.habit_todos for insert to authenticated
  with check (public.habit_is_member(household_id) or public.habit_shared_todo_category(category_id, household_id));
create policy habit_todos_update on public.habit_todos for update to authenticated
  using (public.habit_is_member(household_id) or public.habit_shared_todo_category(category_id, household_id))
  with check (public.habit_is_member(household_id) or public.habit_shared_todo_category(category_id, household_id));

-- Reminders: to the household's people and everyone the list is shared with.
create or replace function public.habit_take_due_todo_reminders()
returns table (endpoint text, p256dh text, auth text, todo_id uuid, title text, due_time text, remind_before integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    -- By constraint name: plain "todo_id" would be ambiguous with the result column.
    insert into public.habit_todo_reminders_sent as s (todo_id, sent_for)
    select d.todo_id, d.remind_at from public.habit_due_todo_reminders() d
    on conflict on constraint habit_todo_reminders_sent_pkey do update set sent_for = excluded.sent_for
      where s.sent_for is distinct from excluded.sent_for
    returning s.todo_id as tid
  ),
  people as (
    select t.id as tid, m.user_id as uid
    from due d join public.habit_todos t on t.id = d.tid
    join public.habit_members m on m.household_id = t.household_id
    union
    select t.id, sh.user_id
    from due d join public.habit_todos t on t.id = d.tid
    left join public.habit_todo_categories c on c.id = t.category_id
    join public.habit_shares sh on sh.household_id = t.household_id
      and (sh.todo_category_id = t.category_id or sh.todo_category_id = c.parent_id)
    where sh.user_id is not null
  )
  select ps.endpoint, ps.p256dh, ps.auth, t.id, t.title, t.due_time, t.remind_before::integer
  from people p
  join public.habit_todos t on t.id = p.tid
  join public.habit_push_subscriptions ps on ps.user_id = p.uid;
end;
$$;
revoke execute on function public.habit_take_due_todo_reminders() from public, anon, authenticated;
grant execute on function public.habit_take_due_todo_reminders() to service_role;
