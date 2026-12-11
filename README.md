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

Medication and dose records are stored in the browser on the device. Use **Backup** regularly to download a JSON copy, **Restore** to recover it, and **Export CSV** for spreadsheet use.

Clearing browser data or removing the app can remove local records. Browser storage is not an automatic cloud backup.
