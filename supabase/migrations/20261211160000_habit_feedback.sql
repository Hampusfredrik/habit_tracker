-- Vanor: feedback written in the app (Inställningar → Feedback).
--
-- Signed-in users can add their own feedback; nobody can read it through the
-- app or the API. The owner reads it in the Supabase dashboard (Table Editor).

create table public.habit_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  email text check (char_length(email) <= 320),
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  app_version text check (char_length(app_version) <= 40),
  created_at timestamptz not null default now()
);

revoke all on public.habit_feedback from anon;
revoke all on public.habit_feedback from authenticated;
grant insert on public.habit_feedback to authenticated;
alter table public.habit_feedback enable row level security;

create policy habit_feedback_insert on public.habit_feedback
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and email is not distinct from lower((select auth.jwt()) ->> 'email')
  );
