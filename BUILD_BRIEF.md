# Habit Tracker: build brief for Claude Code

You (Claude Code) are building a personal iPhone habit and behaviour tracker as an installable web app (PWA). It is hosted on **GitHub Pages**, with **Supabase** as the backend for sign-in, sync between devices and sharing with one other person.

Work **phase by phase** (section 9). After each phase: run the tests, commit, push, confirm the GitHub Pages deploy succeeded, then **stop and summarise** what to try on the phone before starting the next phase.

**Owner setup:** the owner drives you from the Claude app on an **iPhone**, with no computer. So you run in a cloud environment on this GitHub repo, and every manual step you ask of the owner must be doable in Safari or the GitHub/Supabase websites on a phone. Keep those steps short and exact. The repository is **public**: never commit secrets, personal data or real tracking data, including in tests, fixtures and screenshots.

---

## 0. For the owner: how to start (all from the iPhone)

1. In Safari, go to github.com and create a **public** repository, e.g. `habit-tracker`, with a README so it isn't empty.
2. In the Files app, tap the zip to unpack it. Then in the repo on github.com use **Add file → Upload files** to add `BUILD_BRIEF.md` and `design/habit-tracker-design.html`, keeping the `design` folder. If the upload can't keep the folder, upload the file to the root and tell Claude Code where it is.
3. In the repo: **Settings → Pages → Source → GitHub Actions**.
4. In the Claude app, start a **Claude Code** session on this repository and say:
   *"Read BUILD_BRIEF.md and the design file, then do Phase 1."*
5. After each phase, open the live URL in Safari on the phone to try it. Claude Code gives you the URL.
5. Phase 5 builds the Supabase part but leaves it **switched off** (see 7.1). No Supabase project is needed until you decide to turn sync on; then you'll need a project's **Project URL** and **publishable key**.

---

## 1a. Language and locale: Swedish

- **All user-facing text is Swedish:** buttons, headings, empty states, errors, `aria-label`s, the PWA manifest name, and the download and share texts. Put every string in one file (`src/i18n/sv.ts`) so a later English option is easy. The design file is in English; translate it naturally, e.g. Rutiner, Trackers/Loggar, Översikt, Inställningar, "Idag", "Klart", "Lägg till vana", "Ny tracker", "Flera variabler i samma registrering". Ask the owner if a term is unclear.
- **Formatting:** use `sv-SE`:
  - weeks start on Monday;
  - weekday letters are M T O T F L S;
  - 24-hour time;
  - dates like "tisdag 8 december";
  - decimal comma in the UI (accept both `,` and `.` when typing).
- **Export:**
  - The CSV separator defaults to **semicolon**. With semicolon, numbers use a **decimal comma**, which Swedish Excel expects; with comma (offered as "för R"), numbers use a **decimal point**.
  - Excel (.xlsx) stores real numbers, so there's no locale issue.
  - Keep export **column names in English snake_case** (`date`, `time`, `entry_id`, …) so analysis scripts stay stable. Variable names stay as the user typed them.

## 1. Product in one paragraph

A clean, calm app for one person, optionally shared with a partner. **Routines** are planned habits: chosen weekdays, optional times, optionally several times per day, checked off. **Trackers** record behaviour whenever it happens, e.g. diaper changes (Pee / Poop) or feedings (Left / Right / Bottle in ml). Each tracker has up to 10 typed variables, and one entry can hold several variables at once. **Overview** shows history and stats. Everything can be exported to CSV or Excel for analysis in R. The app is **local-first**: it works offline and fully without an account, and sync is an add-on.

## 2. The design file is the source of truth

`design/habit-tracker-design.html` is an interactive mock-up built in a design tool. It **will not run on its own** (it needs that tool's runtime, `support.js`), but it is readable HTML plus one JavaScript class. Use it for:

- **Layout and visual style:** spacing, sizes, colours, copy, empty states. Neutral colours are CSS variables (`--bg`, `--card`, `--ink`, `--muted`, `--line`, …) with light and dark values in the `<style>` block (`.ht-light`, `.ht-dark`).
- **Behaviour:** the `class Component` at the bottom contains working logic you can port: streaks, best streak, pauses, the export builders (`buildExport`, `toCsv`), grouped entries (`eventsOf`, `addGroup`), the entry editor, timers and backdating.

Template syntax in the file: `{{x}}` is a value, `<sc-if value>` is a conditional, `<sc-for list as>` is a loop. Recreate it in the real framework; don't copy the runtime. The sample data seeded in the constructor is **demo only** and must not ship. **The first launch is completely empty**: no routines, no trackers, no example data. Every tab has a friendly empty state that explains what it's for and points to **+**.

## 3. Tech stack

- **Vite + React + TypeScript.** Plain CSS with the CSS-variable theme from the design; no UI kit. The font is Inter with a system fallback; self-host it or keep the system font, so the app works offline.
- **No router library.** Use app state for tabs and screens, optionally mirrored to `location.hash`, so a page reload on GitHub Pages never 404s.
- **Local storage:** IndexedDB via Dexie. Call `navigator.storage.persist()` on first run.
- **PWA:** `vite-plugin-pwa` (manifest plus service worker, offline after first load). Include iOS meta tags and an `apple-touch-icon`. Display mode is `standalone`, light and dark theme colours.
- **Supabase:** `@supabase/supabase-js` v2.
- **Excel export:** SheetJS. Install it from the SheetJS CDN tarball, *not* the `xlsx` package on the public npm registry, which is outdated (see the SheetJS docs). Lazy-load it only when the user exports to Excel.
- **Tests:** Vitest for logic: export builders, streaks, pauses, sync merge, grouped entries.

## 4. Functional spec

### 4.1 Navigation
- The bottom tab bar has four tabs: **Routines · Trackers · Overview · Settings**.
- The **+** button in the header adds a habit on the Routines tab and a tracker on the Trackers tab. The sheet has a Routine/Tracker switch, preselected by the tab.
- Routines and Trackers share the header (small kicker such as "Routines · Tuesday, 8 December", big title "Today" or a weekday name), an **Edit / Done** toggle and a **week strip** of the last 7 days. Tapping a day shows that day; days where everything was done get a dot.

### 4.2 Routines
- **Fields:** name, weekdays (presets: Every day / Weekdays / Weekends), times per day (1–12), optional times (one time field per repeat; new ones default to 4 h after the previous), and **paused**.
- **Rows:** a check box, the name, the time (or time chips when there are several times), the schedule and the current streak ("5 in a row").
- **Once a day:** tapping the row toggles it.
- **Several times a day:** each time chip is its own toggle, in any order. Tapping the row checks the next unchecked slot. Without set times, show progress pips and a **−** button.
- **Completed habits** move to a collapsible **Done** section. A progress bar shows "x of y done".
- **"Not planned this day"** lists the rest, and paused habits there show "Paused".
- **Pause:** stores intervals `{from, to|null}`. Paused days are not planned, so they don't count as missed or break streaks. Unpausing ends the interval yesterday, so today counts.
- **Edit mode** adds an edit button on each row, which opens the same sheet with **Delete habit**.

### 4.3 Trackers
- **Fields:** name, **variables** (1–10), the switch **"Several variables in one entry"** (only shown with ≥2 variables), and **Advanced settings** (collapsed). Each variable has a type:
  - **Count:** a tap logs it.
  - **Number:** an amount plus a unit, e.g. ml. Accept a decimal comma.
  - **Timer:** tap to start, tap to stop, stored as minutes. It keeps running across app restarts (store the start time).
  - **Yes/No:** binary.
  - **Scale:** ordinal, with levels listed lowest first, comma-separated.
  - **Text:** a short note.
- **Display rule:** trackers with **≤3 variables** show fully on the Trackers tab. With **>3**, show a compact card (name, last entry, colour swatches, "N variables · tap to log", today's count) that opens a **tracker screen** with a "‹ Trackers" back button.
- **Full tracker card**, top to bottom:
  1. Header: name, last entry ("Last: 21:48 · Pee + Poop · 2 h ago"), today's count.
  2. A 24-hour **timeline** strip with ticks for the day's entries and a "now" marker.
  3. **When** chips: Now / 5m / 15m / 30m ago. They apply to the next log, then reset to Now.
  4. The **variable list**, one row per variable, top to bottom: coloured icon, name, a subline (type plus "last 2 h ago"), and today's count on the right.
     - Single mode: tapping logs a Count, or opens an inline value box for the other types (Yes/No and Scale show choice buttons).
     - Combined mode: rows are tick boxes plus inline value fields, and the button reads "Log Pee + Poop".
     - A running timer fills its row with the variable's colour and shows elapsed time.
  5. **Today's log**, collapsible. Tapping an entry opens an inline editor (time, value when the entry has a single variable, note) with Delete / Cancel / Save. Grouped entries are edited and deleted as one.
- **Variable colours:** ten fixed colours, in order: accent (#2563EB), #EA580C, #64748B, #7C3AED, #0D9488, #DB2777, #B45309, #0891B2, #4D7C0F, #DC2626.
- **Past days:** logging on a past day uses that date with the current clock time, minus the backdate offset. Timers always use the real current time.

### 4.4 Overview
- A range switch at the top: Week / Month / 3 months.
- **Routines:** a summary card with % of planned check-ins done. Each routine gets a card with done/planned days, a % bar and a dot grid (done / partly / missed / not planned), plus schedule, times, current streak, best streak and "Paused". It has an **Edit** button.
- **Trackers:** each tracker gets a card with entries in the range, "x per day · every 3 h 15 min on average" (mean gap between entries), and a stacked bar per day split by variable. **Tapping a bar opens that day in the Trackers tab.**
  - Per variable: count, % of entries, the mean gap ("every 3 h 49 min"), the sum for Number and Timer, and yes/no counts for Yes/No.
  - Buttons: **Export** and **Edit**.

### 4.5 Export (per tracker)
Options:
- **Period:** 7 / 30 / 90 days / All.
- **Layout:**
  - **Per entry:** one row per entry, one column per variable. A Count is 1 or 0; other types hold their value; there's a note column.
  - **Per variable:** tidy long format with columns `entry_id, date, time, tracker, variable, type, value, code, unit, note`. `code` is 1 for a count, the number for Number and Timer, 1/0 for Yes/No, and the rank for Scale.
  - **Per day:** date plus a column per variable (counts, sums, yes counts, levels or notes joined) plus `total entries`. Include days with nothing logged.
- **File:** CSV or Excel.
  - CSV has a separator choice (comma / semicolon), a UTF-8 BOM so Excel shows å, ä and ö, and RFC 4180 quoting.
  - Excel is a real `.xlsx` via SheetJS. Name the sheet after the tracker, use bold headers and set column widths.
- Show a preview of the newest rows. File name: `diaper-change_entries_2026-12-08.csv`.
- Use the Web Share API on iOS when it's available, so the file can go to Files or iCloud Drive; otherwise download.

### 4.6 Settings
- **Appearance:** System / Light / Dark (CSS variables; in dark mode the default accent becomes #3B82F6).
- **Backup:** **Save backup** writes a JSON file with everything, versioned. **Restore…** checks the file, then asks "Replace everything on this phone with the backup from … (n routines, n trackers)?" before replacing. Show the time of the last backup.
- **Account & sync** (Phase 5): sign in, sync status, "Sync now", sign out.
- **Sharing** (Phase 5): invite a partner by email, list members, leave.

### 4.7 Quality bar
- Touch targets ≥44 px. Real `<button>`, `<label>` and `<input>` elements; `aria-pressed`, `aria-expanded` and `role="switch"` where the design uses them. Text contrast ≥4.5:1 in both themes.
- No layout jumps; respect the safe areas (`env(safe-area-inset-*)`).
- All logic is unit-tested where it is non-trivial.

## 5. Data model

Use the same shapes locally (Dexie) and in Supabase. All ids are **client-generated UUIDs**. Every synced row has `household_id`, `updated_at` (client time, used for last-write-wins), `deleted_at` (soft delete) and, on the server only, `server_updated_at`.

```
routine        id, household_id, name, days int[] (0=Mon…6=Sun), target int, times text[] | null,
               time_overrides jsonb [{days:int[], times:text[]}],   -- added after Phase 2, see below
               pauses jsonb [{from:date,to:date|null}], sort int,
               created_at timestamptz | null                       -- added in Phase 4, see below
routine_check  id, routine_id, day date, slot int, done bool        unique(routine_id, day, slot)
tracker        id, household_id, name, combine bool, sort int
variable       id, tracker_id, label, type ('count'|'number'|'duration'|'binary'|'ordinal'|'text'),
               unit text, levels text[], sort int, archived bool
entry          id, tracker_id, at timestamptz, note text, created_by uuid,
               vals jsonb   -- {variable_id: true | number | "Yes" | "level" | "text"}
```

**Change agreed with the owner after Phase 2:** a routine can have different times on some weekdays. `times` are the default times; `time_overrides` lists exceptions such as `{days: [5, 6], times: ["09:00"]}` (Saturday and Sunday at 09:00). Each weekday is in at most one exception, each exception has `target` times, and the times per day stay the same for every day. Exceptions only apply when `times` is set.

**Added in Phase 4:** `routine.created_at` is set when a routine is made. Overview counts a routine's days from then, so days before it existed show as "not planned" instead of "missed". Routines made before Phase 4 have no `created_at` and count from their first check-off.

`entry.vals` holds **all variables of one entry**. That's how "Pee + Poop in one change" is stored. The design file stores grouped entries as several records sharing `g`; in the real app, use one `entry` row with `vals` instead. Removing a variable archives it (`archived = true`), so old entries still export with their label.

## 6. Sync design (Phase 5)

- **Local-first:** the UI reads and writes Dexie only. A sync engine runs on app start, on focus, after edits (debounced about 2 s), and on "Sync now".
- **Push:** rows with `dirty = true` are upserted to Supabase.
- **Pull:** fetch rows where `server_updated_at > lastCursor` for the user's household; merge by **last-write-wins on `updated_at`**; store the new cursor.
- Soft deletes sync like any other change. Optionally purge rows deleted more than 30 days ago.
- **Without an account,** the data lives only on the device. On first sign-in, upload the local data to a new household.
- Show sync status in Settings: "Synced 2 min ago" / "Offline – will sync" / error text.
- **Optional:** Supabase Realtime on `entry` so a partner's logs appear instantly.

## 7. Supabase

> **Changed by the owner (Phase 5):** sync is switched **on**. Instead of its own project, the app uses the existing project *Mindmap claude* with `habit_`-prefixed objects (see `CLAUDE.md`). Sign-in is email + password. Sharing is per routine or tracker, not per household (owner's choice): the person invited can check off and log but not edit; each shared routine has a check mode, one shared check or one each. The URL and publishable key are in the committed `.env.production`, because the GitHub Actions variables API isn't reachable from the cloud session. The text below is the original plan.

### 7.1 Built in, switched off
The owner's free Supabase plan allows only **2 active projects, and both are in use**. Free projects also **pause after a week of inactivity**. So the backend is built **but stays off** until the owner turns it on:

- Build everything for Supabase: migrations, Row Level Security, auth, sync engine and sharing UI.
- **Feature flag:** sync is enabled only when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are both set at build time *and* `VITE_SYNC_ENABLED=true`. Otherwise the app is local-only. Settings then shows "Sync: off (not set up yet)", and no network calls are made to Supabase.
- **Testing without a cloud project:** if your environment has Docker, use the Supabase CLI local stack (`supabase init`, `supabase start`) to apply the migrations and run the RLS and sync tests against `localhost`. If Docker isn't available, which is likely in a cloud session, don't try to work around it:
  - unit-test the sync engine against an in-memory fake of the Supabase client;
  - write the RLS tests as SQL (pgTAP or plain SQL scripts) ready to run later;
  - say clearly in your phase summary which parts are **untested against a real database**.
- Do **not** create, restore or modify any cloud Supabase project.
- All tables get the prefix **`ht_`** in `public` (e.g. `ht_entry`), so they can later go into an existing project without colliding with anything there and without exposing an extra schema.
- Put everything in migrations under `supabase/migrations/`.
- Add `docs/ENABLE_SYNC.md`: the exact steps the owner takes later.
  1. Choose a project: an existing one, or a new one if there's a free slot. Prefer an EU region.
  2. Paste one combined SQL file, `supabase/enable_sync.sql`, generated from the migrations, into the SQL editor.
  3. Set the Auth URL configuration.
  4. Add the three GitHub repository variables.
  5. Redeploy.
  6. Sign in on the phone, and the local data uploads.
- When the owner eventually asks you to apply the migrations to a real project, **show the SQL and get an explicit OK first**, and never modify or drop non-`ht_` objects.

### 7.2 Tables and security
- Create the tables from section 5, plus:
  - `ht_household(id, name, created_by)`
  - `ht_member(household_id, user_id, role)` with role `owner` or `member`
  - `ht_invite(id, household_id, email, created_by, accepted_at)`
- **Turn on Row Level Security for every `ht_` table.**
  - Policies allow select, insert, update and delete only where `household_id` is a household of `auth.uid()`. Use a `security definer` helper `ht_is_member(hid uuid)` that returns a boolean.
  - Child tables (`routine_check`, `variable`, `entry`) check membership through their parent.
- A trigger on every table sets `server_updated_at = now()`. Add indexes on `(household_id, server_updated_at)`.
- RPC `ht_accept_invites()` (security definer): on sign-in, it joins the user to any household whose pending invite matches their email.

### 7.3 Auth
- Use **email one-time codes** (6-digit OTP via `signInWithOtp` + `verifyOtp`), not magic links. A link opens in Safari, which doesn't share storage with the Home Screen app, so the session would land in the wrong place. Verify this behaviour on a real iPhone.
- Add the GitHub Pages URL to **Auth → URL Configuration** (Site URL and Redirect URLs) anyway.

### 7.4 Keys
- The client uses the **Project URL** and the **publishable key** (`sb_publishable_…`), which Supabase documents as safe to expose in a web page. Row Level Security is what protects the data.
- **Never** put a secret or service-role key in the repo or the client.
- Locally: `.env.local` (git-ignored) with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_SYNC_ENABLED`. In GitHub: repository **Variables** with the same names, passed to the build step. Leave them unset until the owner enables sync.

## 8. GitHub Pages deployment

- Set `base: '/<repo-name>/'` in `vite.config.ts`. Make the PWA manifest `scope` and `start_url` match the base.
- Add the workflow `.github/workflows/deploy.yml`: on push to `main`, run `npm ci`, `npm test`, `npm run build`, then `actions/upload-pages-artifact` (`./dist`) and `actions/deploy-pages`. Follow the current Vite "Deploying a Static Site → GitHub Pages" guide.
- After the first deploy, print the live URL and the iPhone steps: open it in Safari, then Share → Add to Home Screen.

## 9. Phases and acceptance criteria

**Phase 1: skeleton and deploy.** Vite + React + TS, the theme variables, and the four tabs with empty states. Dexie set up, PWA manifest and service worker, and the deploy workflow.
✔ The live URL loads on an iPhone, can be added to the Home Screen with the Swedish app name and icon, opens full-screen, opens offline after the first visit, and every tab shows its Swedish empty state.

**Phase 2: routines.** Everything in 4.2, saved locally.
✔ Add/edit/delete/pause work; check-offs survive closing the app; streaks and best streaks match the design's logic (unit tests).

**Phase 3: trackers.** Everything in 4.3: all six types, combined entries, the ≤3 / >3 display rule, the tracker screen, timers, backdating, the entry editor and the timeline.
✔ A timer keeps running after the app is closed and reopened; "Pee + Poop" logs as one entry; editing an entry's time moves it on the timeline.

**Phase 4: Overview, export, Settings.** Everything in 4.4–4.6 except sync and sharing.
✔ A CSV opens correctly in Excel (try both separators) and in R (`read.csv`); the .xlsx opens in Excel and Numbers; backup → wipe → restore gives identical data; dark mode passes the contrast checks.

**Phase 5: Supabase sync and sharing, built but switched off.** Sections 6 and 7, with no cloud project.
✔ Sync engine unit tests pass: merge, last-write-wins, soft deletes, offline queue and grouped entries.
✔ RLS tests exist. If a local stack was available, they pass and prove a user outside the household gets nothing back; if not, they are ready to run and marked untested.
✔ The deployed app (flag off) behaves exactly as after Phase 4 and makes no requests to Supabase.
✔ `docs/ENABLE_SYNC.md` exists, written so the owner can follow it **from an iPhone** (the Supabase dashboard SQL editor and GitHub's website, no terminal). Include a final checklist for testing sync with two phones.

**Phase 6 (optional, ask first): reminders.** Times could trigger notifications through Web Push. On iPhone this only works for Home Screen web apps and needs a server to send the push: a Supabase Edge Function, run every minute by `pg_cron` + `pg_net`, sending VAPID-signed pushes to subscriptions stored in `ht_push_sub`. The owner removed reminders from the design for now, so **don't build this unless asked**.

## 10. Ground rules for you (Claude Code)

- Ask before anything hard to undo: remote migrations, deleting data, force-pushes.
- No secrets in git. Check `git diff` for keys before every commit.
- Keep the app small and fast. No analytics or third-party trackers. All data stays on the device or in the owner's Supabase project.
- When a library or platform detail matters (iOS PWA behaviour, Supabase API, SheetJS install), check the current official docs rather than relying on memory, and note the link in a code comment.
- Write a short `README.md`: what it is, how to run it locally, how to deploy, and how to set the Supabase variables.
