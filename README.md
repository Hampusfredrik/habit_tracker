# Rutiner – habit and behaviour tracker

A small, local-first web app (PWA) for iPhone: **routines** you plan and check off, and **trackers** that log things whenever they happen (e.g. diaper changes or feedings). The UI is in Swedish. Data is stored on the device in IndexedDB; when you sign in, it syncs through Supabase, and single routines and trackers can be shared with someone else.

- Build plan and spec: [`BUILD_BRIEF.md`](BUILD_BRIEF.md)
- Design mock-up (reference only, does not run on its own): [`design/habit-tracker-design.html`](design/habit-tracker-design.html)

Live app: https://hampusfredrik.github.io/habit_tracker/

## Install on iPhone

Open the live URL in Safari → Share → **Add to Home Screen**.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev      # dev server
npm test         # unit tests (Vitest)
npm run build    # production build in dist/
npm run preview  # serve the production build
```

## Export and backup

- **Overview → Exportera** saves one tracker as CSV or Excel (.xlsx), per entry, per variable (long format for R) or per day. Semicolon CSVs use a decimal comma and a UTF-8 BOM for Swedish Excel; comma CSVs use a decimal point and no BOM, so `read.csv("file.csv")` in R reads them as they are.
- **Settings → Säkerhetskopia** saves everything as one JSON file and restores it after asking.
- Excel files are written with SheetJS Community Edition, installed from the SheetJS CDN tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), not the outdated `xlsx` package on the npm registry. `npm install` therefore needs to reach `cdn.sheetjs.com`. It loads only when someone exports to Excel. The Community Edition does not write cell styles, so header rows are not bold.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`: `npm ci`, `npm test`, `npm run build`, then publishes `dist/` to GitHub Pages. In the repository, **Settings → Pages → Source** must be set to **GitHub Actions**.

The app is served under `/habit_tracker/` (`base` in `vite.config.ts`). If the repository is renamed, update `BASE` there.

## Supabase sync

Sync uses the existing Supabase project **Mindmap claude** (shared with another app; see `CLAUDE.md`). Everything this app creates there starts with `habit_`, and every table has row-level security: a signed-in user can read and write their own household's rows, and only read the routines and trackers shared with them, plus add checks and entries in them. The schema is in [`supabase/migrations/`](supabase/migrations/).

- **Sign-in:** email + password (Inställningar → Synk). The project is invite-only, so a new person's account is created in the Supabase dashboard (Authentication → Users → Add user) first.
- **Sharing:** one routine or tracker at a time, under **Dela** when you create it or later when you edit it: enter the other person's email. Shares added while creating go out when it is saved (or at the next sync, if offline). They see it the next time they sign in, and can check it off or log in it, but only you can change or delete it. For a routine you choose **Avbockning**: *Gemensam* (one check for everyone) or *Var för sig* (each person has their own checks, and sees under the routine whether the others have done it that day). They can leave a share, and you can stop sharing, at any time.
- **Reminders:** in a routine, **Påminn mig** (off by default) sends you push notifications. By default they come at the routine's own times (one per time of day, using a weekday's own times where set), only if that time isn't checked off yet; **Egen tid** is the alternative: one notification at a time you pick, if the routine isn't done. Nothing is sent when it is already done (*Gemensam*: by anyone; *Var för sig*: by you), isn't planned that day, or is paused. Each person turns it on for themselves, also in routines shared with them. On iPhone (iOS 16.4+) notifications only work when the app is added to the Home Screen and opened from there. Server side: `pg_cron` runs `habit_reminders_tick()` every minute, which calls the Edge Function [`habit_push`](supabase/functions/habit_push/) through `pg_net` only when a reminder is due. The function sends Web Push messages (RFC 8291/8292, Web Crypto only). Its VAPID key pair is created on first use and stored in `habit_push_keys`, readable only by the service role.
- **Feedback:** Inställningar → Feedback saves to the `habit_feedback` table (signed-in users only). It can't be read back through the app or the API; read it in the Supabase dashboard under Table Editor.
- **How it works:** the app stays local-first. Changed rows are pushed, then everything changed on the server is pulled; the newest `updated_at` wins. Signing out keeps the data on the device. While the app is open it also listens for changes (Supabase Realtime), so what someone else logs in a shared item shows up within a second or two.

Sync turns on only when all three of these are set at build time. Production builds read them from the committed [`.env.production`](.env.production); for local testing, put them in a git-ignored `.env.local`:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_SYNC_ENABLED=true
```

The URL and publishable key are public by design. Never commit a secret or service-role key.

## Project layout

```
src/i18n/sv.ts     all user-facing text (Swedish)
src/db.ts          Dexie (IndexedDB) schema, matching the sync data model
src/lib/           dates (sv-SE), navigation, theme, routines, trackers, overview stats, export
src/data/          reading and writing the database (routines, trackers, backup)
src/components/    UI
public/            icons; regenerate with `npm run icons`
```
