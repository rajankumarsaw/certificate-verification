# Certificate Registry (hosted)

The same certificate flow as the other versions in this repo, but **live on the internet with a real database**: issue a certificate, get an automatic certificate number and a QR code, verify it from the QR, and keep every record after a reload, a redeploy or a restart.

This is the version to use when you want a **link you can share**. It runs on Netlify: the pages are static files, one Netlify Function serves the API, and the records live in **Netlify Blobs** (persistent key-value storage), so there is no separate database to set up.

## What it does

- **Issue page** (`/index.html`) - name, course or programme, date. There is no ID field: the certificate number is generated automatically, `0001`, `0002`, `0003` ...
- **Certificate page** (`/certificate.html?id=...`) - print-ready card with the name, course, ID, date and a QR code. Print or save as PDF, copy the verification link.
- **Verify page** (`/verify.html?id=...`) - what a QR scan opens. Green "Valid certificate" with the record, or red "Certificate not found". Without an ID it shows a search box.
- **Registry page** (`/registry.html`) - every certificate in a table with search, plus a spreadsheet download (`/api/export.csv`, opens in Excel, Google Sheets or LibreOffice).
- **Settings page** (`/settings.html`) - the two fields that decide the next number: a **prefix** (for example `GEC`) and the **next number** (for example `500`). Certificates that already exist keep their IDs. If a number is already taken, the app skips ahead to the next free one.

## Files

```
netlify.toml               build settings (publish public/, functions netlify/functions)
package.json               one dependency: @netlify/blobs
netlify/functions/api.mjs  the API: /api/certificates, /api/settings, /api/export.csv
public/index.html          issue page
public/certificate.html    the certificate card with the QR code
public/verify.html         verification page
public/registry.html       the registry table and download
public/settings.html       prefix and next number
public/app.js              page logic (plain JavaScript, no build step)
public/style.css           all styles, including print styles
public/qrcode.js           QR code library (qrcode-generator, MIT), vendored so it works offline
```

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/certificates` | all certificates, the total, and the next ID |
| POST | `/api/certificates` | issue one: `{ "name", "course", "date" }` - the ID is assigned by the server |
| GET | `/api/certificates/<id>` | one certificate, `404` when it is not in the registry |
| DELETE | `/api/certificates/<id>` | remove a record issued by mistake |
| GET | `/api/settings` | prefix, next number, the ID the next certificate will get |
| POST | `/api/settings` | save `{ "prefix", "nextNumber" }` |
| GET | `/api/export.csv` | the whole registry as a spreadsheet |

## Deploy your own copy

1. Push this folder to a GitHub repository.
2. On Netlify: **Add new site -> Import an existing project -> GitHub**, pick the repository.
3. Set **Base directory** to `hosted` (the folder this README is in). Build command: leave empty. Publish directory and functions directory come from `netlify.toml`.
4. Deploy. Netlify installs `@netlify/blobs` and creates the Blobs store on the first write, so there is nothing else to configure.

## Run it locally

```bash
cd hosted
npm install
npx netlify dev        # http://localhost:8888
```

`netlify dev` gives the functions the Blobs context they need. Opening `public/index.html` directly will not work, because the pages talk to `/api`.

## Limitations

- Verification is only as good as the registry: a certificate is "valid" because a record with that ID is in the store. Anyone with the link can issue a certificate, so for real use put the issue and settings pages behind a login (Netlify Identity or a password header) and keep the verify page public.
- Netlify Blobs is persistent storage, not a full database: no queries, no transactions. Two issues submitted in the same instant can race for a number; the app then skips to the next free one, so no ID is ever duplicated.
- The registry download is CSV, not a native `.xlsx` file. Excel opens it directly.
