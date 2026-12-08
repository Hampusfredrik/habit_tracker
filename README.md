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
src/lib/           date (sv-SE), navigation and theme helpers
src/components/    UI
public/            icons; regenerate with `npm run icons`
```
