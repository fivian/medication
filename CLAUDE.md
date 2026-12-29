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

- In-app shape (`emptyData()`): `{ medications: [{ id, name, strength, quantity, schedule, intervalHours, stoppedOn, stopNote, notes }], doses: [{ id, medicationId, date, time, strength, quantity }], wellbeingItems: [{ id, name }], wellbeingRatings: [{ id, itemId, date, time, score (1-10), note }] }`, each record also with `updatedAt`. Data saved before wellbeing existed lacks the wellbeing lists; `withAllLists()` fills them in. Supabase tables are `medications`, `doses`, `wellbeing_items`, `wellbeing_ratings` with snake_case columns; the `toRow` / `fromRow` mappings live in `SYNC_TABLES`.
- There is no demo mode. Signed out (and not on a view-only link), `render()` adds `body.signed-out`, which hides everything but the title, and `showSignInScreen()` keeps the account dialog open (it can't be closed or escaped). `body.auth-checking` hides the app until the saved session has been checked. Signed out, `data` is empty and `activeStorageKey` is `''`, so nothing is saved.
- localStorage holds each signed-in account's data under `medication-record-user-v1:<userId>`. `activateUser()` switches `activeStorageKey` and reloads `data`. (Old `medication-record-demo-v1` data may still exist on devices but is no longer used.)
- "Starter" placeholder medications (Medication A/B/C) are removed automatically on load, both locally and in the cloud, if they have no doses.

### Cloud sync (Supabase)

- Sync is driven by `SYNC_TABLES` (parents before children; `parent`/`parentField` link a child to its parent). A new synced record type is added there, not with new sync code. Tables marked `optional` (wellbeing) only exist once `supabase/wellbeing.sql` has been run: if they can't be read, medication sync carries on and nothing in those tables is dropped or uploaded.

- `saveData()` writes locally and then calls `syncCloudData()`, which queues `performCloudSync()` so syncs never overlap. Sync must never delete cloud rows just because the local copy lacks them (another device may not have synced yet); it only upserts.
- Deletes are explicit: delete handlers call `queueCloudDelete({ <data key>: [ids] })`, which records ids in a per-account sync state (`medication-record-sync-v1:<userId>` in localStorage). `performCloudSync()` sends pending deletes first (kept until they succeed), then drops local records listed in `synced*Ids` that are no longer in the cloud (deleted on another device), then upserts and records the ids now known to be in the cloud. `loadCloudData()` skips ids with a pending delete. Any new delete action must go through `queueCloudDelete()`, or the record will come back on the next sync.
- `supabase/deleted-records.sql` (run manually in the Supabase SQL Editor) adds triggers that record every deleted record id in `deleted_records` and silently skip any later insert of those ids, so a stale device (offline, or on old cached code) can't bring a deleted record back. `performCloudSync()` reads `deleted_records` and drops those records locally; if the table doesn't exist it just logs a warning.
- Each medication and dose has `updatedAt` (`updated_at` in Supabase): the time it was last created or changed, NOT the time it was uploaded. Any code that creates or changes a record must set it. `performCloudSync()` only uploads records that are new to the cloud or whose `updatedAt` is newer than the cloud copy, and `loadCloudData()` merges cloud rows by id but keeps the local copy when it is newer. This stops a device with an out-of-date copy from overwriting edits made elsewhere.
- Realtime channels (`medication-sync`, and `wellbeing-sync` kept separate so a missing wellbeing table can't break it) are subscribed while signed in to reload on remote changes.
- `supabase/wellbeing.sql` (run after deleted-records.sql) creates the wellbeing tables, RLS, tombstone triggers, realtime publication and `get_shared_wellbeing(token)` for view-only links.
- `supabase/stopped-medications.sql` adds `stopped_on` / `stop_note` and `notes` to `medications`. They are declared as two `addedColumns` groups in `SYNC_TABLES`: `performCloudSync()` checks whether the columns exist, and until they do it holds stopped medications, or ones with notes, back on the device (with a notice) and uploads the rest without those columns. Never upload such a medication without its columns, or the next load would replace the local copy and lose the stop date or notes. `notes` is private to the owner: it is only shown in the edit dialog and is not returned to view-only links. `get_shared_medications()` is defined in both this script and `view-links.sql`; keep them the same.
- `loadCloudData()` re-checks `currentUser?.id` after awaiting so a stale response cannot overwrite a different account's data.

- Each dose stores the strength and quantity taken (`doses.strength` / `doses.quantity`, added by `supabase/stopped-medications.sql` and declared as `addedColumns`). Always read them with `doseDetails()`, which falls back to the medication's for older doses. Any code that changes a medication's strength or quantity must call `keepStrengthOnPastDoses()` first, so its history keeps the old values.

### View-only links

- The owner shares a secret link of the form `<app url>#view=<token>`. The token is kept in the hash so it never reaches the web server. There is no viewer account or approval step: holding the token is the permission.
- `supabase/view-links.sql` (run manually in the Supabase SQL Editor) creates `view_links` (one token per owner, readable/deletable only by its owner), `create_view_link()` (creates or replaces the owner's token, so the old link stops working), and `get_shared_medications(token)`, a `security definer` function granted to `anon` that returns the owner's medications and doses as JSON (wellbeing comes from `get_shared_wellbeing(token)` in `supabase/wellbeing.sql`). Viewers get no table-level access to `medications` / `doses`. The base `medications` / `doses` table definitions are not in this repo.
- `isViewer` is decided once at startup from the URL. In viewer mode the app never starts the auth session (`startOwnerSession()` is skipped), never reads or writes localStorage data, and `saveData()` / sync are no-ops. Editing, restore and reset are hidden and their handlers also return early. Administer buttons are shown disabled in pale status colours (`viewer-state`) and have no `data-record`. Any new mutating action must check `isViewer`.

### Other features

Backup/Restore (JSON), Export CSV, a Regular / As-needed / Stopped filter (a medication with `stoppedOn` set appears only under Stopped, keeps its doses, and can't be administered; Stop taking is in the edit dialog, Start again on the card), separate date navigation for the medication list (`selectedDate`) and History (`historyDate`; today shows the past 24 hours, earlier days show that calendar day), Administer only enabled for today, and dose timing helpers (`doseTimingStatus`, `whenText`) that compute when a medication is next due or available. For regular medications the interval is the target time between doses and they can be taken up to `EARLY_WINDOW_HOURS` (2) early (orange Administer button); for as-needed medications the interval is a safety minimum with no early window (red button until it has passed). Tapping a red Administer button asks for confirmation first, showing when the last dose was taken (`confirmIfTooSoon()`). "Up to N times in 24 hours" schedules are stored as `schedule: 'up-to-N-daily'` (no extra column; see `maxDosesPer24Hours()`), with `intervalHours` as the minimum gap; `maxPerDayTimingStatus()` allows the next dose once that gap has passed and fewer than N doses fall in the last rolling 24 hours. The card shows "X of N administrations today" (counted from midnight); when the rolling limit is what blocks the next dose, the status line says how many doses were in the last 24 hours.

### Tabs

The bottom navigation switches between three pages, Medication, Wellbeing and History: each `.nav-button[data-page]` shows the `.page[data-page]` with the same name (`showPage()`), and the last tab is remembered in localStorage (`medication-page`). The nav grid gives every tab an equal column, so a new tab needs only a new nav button and page; `render()` still renders all pages. On phones the tab icon sits above its label so three tabs fit.

Wellbeing lists things to rate (e.g. lumbar pain); tapping 1-10 on a card opens the rating dialog with that score and the current time. History shows doses and ratings together, with an All / Medication / Wellbeing toggle (`historyFilter`). Each medication card's History button (under Administer) sets `historyMedicationId` to show only that medication's doses; choosing a toggle option, "Show all", or the History tab itself clears it. Medication (`selectedDate`, "Back to today") and History (`historyDate`, "Today") have independent day navigation. Both go back to today after `IDLE_RESET_MINUTES` (5) without the app being used (`returnToTodayIfIdle()`), but not while a dialog is open.
