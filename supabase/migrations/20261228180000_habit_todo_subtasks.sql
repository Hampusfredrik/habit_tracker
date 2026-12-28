-- Subtasks (deluppgifter): a to-do can belong to another to-do in the same
-- household. One level only, kept by the app. No foreign key: removals are
-- soft deletes, and the app hides a subtask whose to-do is gone.
-- Row-level security, grants and the touch trigger on habit_todos already
-- cover the new column.
alter table public.habit_todos add column parent_id uuid null;
