# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

"My Medication" is a static, offline-capable PWA for recording medication doses. It has no build step, no package manager, no tests and no linter: plain `index.html`, `app.js`, `styles.css`, a service worker (`sw.js`) and `manifest.webmanifest`. The only runtime dependency is `@supabase/supabase-js@2`, loaded from jsDelivr in `index.html`. It is deployed to GitHub Pages (`https://fivian.github.io/medication/`).

## Running locally

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`. It must be served over HTTP (not opened as a file) for the service worker and Supabase auth redirects to work.

## Cache busting (required when changing app.js or styles.css)

The service worker is network-first but precaches versioned asset URLs. When you change `app.js` or `styles.css`, update all of these together, otherwise installed clients can keep stale assets:

- `index.html`: the `?v=YYYYMMDD-N` query on the `styles.css` and `app.js` references. It must keep that format and always increase: open apps compare it with the published `index.html` (`checkForAppUpdate()`) and reload themselves only when the published version is newer.
- `sw.js`: the same `?v=` values in `APP_FILES`, and increment `CACHE_NAME` (`medication-vN`).

## Colours

All colours are defined once as `--colour-*` custom properties in the commented `:root` block at the top of `styles.css` (e.g. `--colour-good`, `--colour-bad`, `--colour-warn`). Use those variables rather than hard-coded values. The only exceptions are `theme-color` in `index.html` and `manifest.webmanifest`, which can't use CSS variables.

## Architecture

All logic lives in `app.js` as top-level functions and module-level mutable state (`data`, `currentUser`, `activeStorageKey`, `selectedDate`, `historyDate`, etc.). `elements` caches DOM lookups by id from `index.html`; `render()` rebuilds the medication list and history from `data` using HTML strings, so user-provided text must go through `escapeHtml()`.

### Data model and storage

- In-app shape: `{ medications: [{ id, name, strength, quantity, schedule ('regular' | 'as-needed'), intervalHours }], doses: [{ id, medicationId, date, time }] }`. Supabase rows use snake_case (`user_id`, `interval_hours`, `medication_id`, `dose_date`, `dose_time`); `syncCloudData()`, `loadCloudData()` and `loadViewerData()` do the mapping in both directions.
- There is no demo mode. Signed out (and not on a view-only link), `render()` adds `body.signed-out`, which hides everything but the title, and `showSignInScreen()` keeps the account dialog open (it can't be closed or escaped). `body.auth-checking` hides the app until the saved session has been checked. Signed out, `data` is empty and `activeStorageKey` is `''`, so nothing is saved.
- localStorage holds each signed-in account's data under `medication-record-user-v1:<userId>`. `activateUser()` switches `activeStorageKey` and reloads `data`. (Old `medication-record-demo-v1` data may still exist on devices but is no longer used.)
- "Starter" placeholder medications (Medication A/B/C) are removed automatically on load, both locally and in the cloud, if they have no doses.

### Cloud sync (Supabase)

- `saveData()` writes locally and then calls `syncCloudData()`, which queues `performCloudSync()` so syncs never overlap. Sync must never delete cloud rows just because the local copy lacks them (another device may not have synced yet); it only upserts.
- Deletes are explicit: delete handlers call `queueCloudDelete()`, which records ids in a per-account sync state (`medication-record-sync-v1:<userId>` in localStorage). `performCloudSync()` sends pending deletes first (kept until they succeed), then drops local records listed in `synced*Ids` that are no longer in the cloud (deleted on another device), then upserts and records the ids now known to be in the cloud. `loadCloudData()` skips ids with a pending delete. Any new delete action must go through `queueCloudDelete()`, or the record will come back on the next sync.
- `supabase/deleted-records.sql` (run manually in the Supabase SQL Editor) adds triggers that record every deleted medication/dose id in `deleted_records` and silently skip any later insert of those ids, so a stale device (offline, or on old cached code) can't bring a deleted record back. `performCloudSync()` reads `deleted_records` and drops those records locally; if the table doesn't exist it just logs a warning.
- Each medication and dose has `updatedAt` (`updated_at` in Supabase): the time it was last created or changed, NOT the time it was uploaded. Any code that creates or changes a record must set it. `performCloudSync()` only uploads records that are new to the cloud or whose `updatedAt` is newer than the cloud copy, and `loadCloudData()` merges cloud rows by id but keeps the local copy when it is newer. This stops a device with an out-of-date copy from overwriting edits made elsewhere.
- A realtime channel (`medication-sync`) is subscribed while signed in to reload on remote changes.
- `loadCloudData()` re-checks `currentUser?.id` after awaiting so a stale response cannot overwrite a different account's data.

### View-only links

- The owner shares a secret link of the form `<app url>#view=<token>`. The token is kept in the hash so it never reaches the web server. There is no viewer account or approval step: holding the token is the permission.
- `supabase/view-links.sql` (run manually in the Supabase SQL Editor) creates `view_links` (one token per owner, readable/deletable only by its owner), `create_view_link()` (creates or replaces the owner's token, so the old link stops working), and `get_shared_medications(token)`, a `security definer` function granted to `anon` that returns the owner's medications and doses as JSON. Viewers get no table-level access to `medications` / `doses`. The base `medications` / `doses` table definitions are not in this repo.
- `isViewer` is decided once at startup from the URL. In viewer mode the app never starts the auth session (`startOwnerSession()` is skipped), never reads or writes localStorage data, and `saveData()` / sync are no-ops. Editing, restore and reset are hidden and their handlers also return early. Administer buttons are shown disabled in pale status colours (`viewer-state`) and have no `data-record`. Any new mutating action must check `isViewer`.

### Other features

Backup/Restore (JSON), Export CSV, a Regular / As-needed filter, separate date navigation for the medication list (`selectedDate`) and History (`historyDate`; today shows the past 24 hours, earlier days show that calendar day), Administer only enabled for today, and dose timing helpers (`doseTimingStatus`, `whenText`) that compute when a medication is next due or available. For regular medications the interval is the target time between doses and they can be taken up to `EARLY_WINDOW_HOURS` (2) early (orange Administer button); for as-needed medications the interval is a safety minimum with no early window (red button until it has passed). "Up to N times in 24 hours" schedules are stored as `schedule: 'up-to-N-daily'` (no extra column; see `maxDosesPer24Hours()`), with `intervalHours` as the minimum gap; `maxPerDayTimingStatus()` allows the next dose once that gap has passed and fewer than N doses fall in the last rolling 24 hours.

### Tabs

The bottom navigation switches between pages: each `.nav-button[data-page]` shows the `.page[data-page]` with the same name (`showPage()`), and the last tab is remembered in localStorage (`medication-page`). The nav grid gives every tab an equal column, so a new tab (e.g. a planned "How I feel" page) needs only a new nav button and page; `render()` still renders all pages. Medication (`selectedDate`, "Back to today") and History (`historyDate`, "Today") have independent day navigation.
