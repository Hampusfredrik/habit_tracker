# Habit tracker – instructions for Claude Code

## Supabase backend: shared project

This app does NOT have its own Supabase project. It shares an existing project
with another app, to stay within the Supabase Free plan's limit of 2 active projects.

- **Supabase project:** `Mindmap claude`
- **Project ref / ID:** `xkfnazerlmwfdqkntfbs`
- **Region:** eu-central-1

## Rules for the database

1. **Do not touch any existing tables.** The project already contains tables
   belonging to another app. Never alter, drop, rename, truncate or write to them,
   and never change their policies, functions or triggers.
2. **Inspect first.** Before the first migration, list the existing tables in the
   project and show them to the user, so it's clear what must be left alone.
3. **Prefix everything with `habit_`.** Every table, view, function, trigger and
   storage bucket created for this app must start with `habit_`
   (e.g. `habit_habits`, `habit_logs`).
4. **Row-level security on every table.** Enable RLS on every `habit_` table and add
   policies so that only this app's intended users can read and write its data.
5. **Confirm before applying.** Before applying any migration or schema change,
   list exactly which objects will be created or changed and wait for the user's
   approval.
6. **Shared quotas.** Both apps share the project's Free-plan quotas
   (e.g. 500 MB database size), so keep the data model lean.

## Keys and config

- Use the project URL and publishable (anon) key of `Mindmap claude` in the client.
- Never commit secret / service-role keys to this repository (it is public).

## Deploying

The owner has given standing permission: when they ask for a change or a new
phase, commit it, push it to `main` (which deploys to GitHub Pages) and confirm
the deploy succeeded, without asking first. Tests must pass before pushing.
