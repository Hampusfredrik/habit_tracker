-- The Edge Function habit_push uses the service role. In this project new
-- tables don't give it read/write by default, so grant exactly what it needs:
-- read and create the VAPID key pair, and delete subscriptions the push
-- service reports as gone (404/410).
grant select, insert on public.habit_push_keys to service_role;
grant delete on public.habit_push_subscriptions to service_role;
-- DELETE … WHERE endpoint = … also needs SELECT on the column it filters by.
grant select (endpoint) on public.habit_push_subscriptions to service_role;
