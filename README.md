# My Medication

A simple offline medication record app. It has no runtime dependencies and can be hosted on a static website.

## Run locally

Serve the folder through a local web server:

```powershell
python -m http.server 8080
```

Open `http://localhost:8080`.

## Free deployment

GitHub Pages can host this application at no cost:

1. Create a GitHub repository.
2. Push these files to the repository.
3. Enable Pages from the repository's Settings > Pages page.
4. Select the branch and root folder.

## Data

You need to sign in (or create an account) to use the app; signed out, it shows only the sign-in screen. Your records are kept in the browser on each device and synced to Supabase. Use **Backup** regularly to download a JSON copy, **Restore** to recover it, and **Export CSV** for spreadsheet use.

Clearing browser data or removing the app can remove local records. Browser storage is not an automatic cloud backup.

### Making deletes permanent (one-time Supabase setup)

Without this, a phone or computer that still has an old copy of a deleted entry can upload it again. In the Supabase **SQL Editor**, choose **New query**, paste in the whole of [supabase/deleted-records.sql](supabase/deleted-records.sql), then choose **Run**. From then on, deleted medications and doses can't come back. Entries deleted before you ran it need deleting once more.

## Stopping a medication (one-time Supabase setup)

When you no longer take something, tap its name and choose **Stop taking**. It moves to the **Stopped** list with the date and an optional note, and everything in History is kept. **Start again** puts it back. (**Delete** removes its history too.)

To sync this between devices, in the Supabase **SQL Editor** run the whole of [supabase/stopped-medications.sql](supabase/stopped-medications.sql). The same script adds the **Notes** box in Edit medication, so run it again if you ran it before notes were added. Until then, stopped medications and ones with notes are kept on the device where you changed them, and a notice says they aren't reaching the cloud. Notes aren't shown on view-only links.

## Changing a strength

When a dose goes up or down, tap the medication's name and change its strength. Doses already in History keep the old strength; new ones use the new strength. To correct a single dose, choose ••• next to it in History. This needs the latest [supabase/stopped-medications.sql](supabase/stopped-medications.sql) to have been run.

## Wellbeing (one-time Supabase setup)

The **Wellbeing** tab lets you rate things such as lumbar pain from 1 to 10, with the date and time and an optional note. Ratings appear in **History** alongside your doses; use the All / Medication / Wellbeing toggle at the top to choose what's shown.

To sync ratings between devices, in the Supabase **SQL Editor** run the whole of [supabase/deleted-records.sql](supabase/deleted-records.sql) again (it has been updated), then [supabase/wellbeing.sql](supabase/wellbeing.sql). Until then, ratings are kept on the device where you made them, and a notice says they aren't reaching the cloud.

## View-only link

You can give someone, such as your health visitor, a private link that lets them see your medications and when you took them, and download a copy. They can't change anything, and they don't need to sign in or know your password.

Anyone who has the link can view your records, so only send it to people you trust. If it gets passed on, make a new link and the old one stops working straight away.

### One-time Supabase setup

1. Open the Supabase project used by this app and choose **SQL Editor**.
2. Choose **New query**, paste in the whole of [supabase/view-links.sql](supabase/view-links.sql), then choose **Run**.

This also removes the earlier email-invite sharing tables if they were ever created, and makes sure each signed-in user can only read and change their own records.

### Share your records

1. Sign in, open the menu (•••) and choose **Share view-only link**.
2. Choose **Create link**, then **Copy link**, and send it to the person by email or message.
3. To stop someone viewing, choose **New link** (the old link stops working, so send the new one to anyone who should keep access) or **Turn off**.

### Viewing

Opening the link shows the records read-only. Viewers can move between days, use **Refresh** to get the latest records, and download them with **Export CSV** or **Backup**. Recording doses, editing, restoring and resetting are not available.
