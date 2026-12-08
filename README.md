# Vanor – habit and behaviour tracker

A small, local-first web app (PWA) for iPhone: **routines** you plan and check off, and **trackers** that log things whenever they happen (e.g. diaper changes or feedings). The UI is in Swedish. Data is stored on the device in IndexedDB; optional Supabase sync is planned but switched off.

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

## Supabase (not enabled yet)

Sync will only turn on when all three of these are set at build time (locally in a git-ignored `.env.local`, on GitHub as repository **Variables**):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_SYNC_ENABLED=true
```

Only the publishable key belongs in the client. Never commit a secret or service-role key.

## Project layout

```
src/i18n/sv.ts     all user-facing text (Swedish)
src/db.ts          Dexie (IndexedDB) schema, matching the sync data model
src/lib/           dates (sv-SE), navigation, theme, routines, trackers, overview stats, export
src/data/          reading and writing the database (routines, trackers, backup)
src/components/    UI
public/            icons; regenerate with `npm run icons`
```
