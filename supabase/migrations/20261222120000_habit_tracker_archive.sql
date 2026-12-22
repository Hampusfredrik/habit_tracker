-- Arkivera trackers: a tracker that is no longer used but should be kept.
-- Archived trackers are hidden from the Trackers tab and the overview and can
-- be brought back; their entries are kept. A plain nullable column on the
-- app's own table, so the existing policies and sync cover it.

alter table public.habit_trackers
  add column archived_at timestamptz null;
