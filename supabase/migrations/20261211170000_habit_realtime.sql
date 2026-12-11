-- Vanor: live updates. Adds the five synced habit_ tables to Supabase's
-- Realtime publication, so a phone hears when a shared item changes and syncs
-- at once. Realtime sends each user only rows their row-level security lets
-- them read (deletes carry just the id; the app only soft-deletes).
-- https://supabase.com/docs/guides/realtime/postgres-changes
--
-- Only habit_ tables are added; nothing else in the publication changes.

alter publication supabase_realtime add table
  public.habit_routines,
  public.habit_routine_checks,
  public.habit_trackers,
  public.habit_variables,
  public.habit_entries;
