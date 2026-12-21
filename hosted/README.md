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
| POST | `/api/login` | `{ "password" }` -> an unlock token for the issuer pages |
| GET | `/api/auth` | whether this browser's unlock token is still good |

Rows marked with an ID under `/api/certificates/` (`GET`) and `/health` are public; everything else needs `Authorization: Bearer <token>` from `/api/login`.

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

## Issuer password

The issuer pages - Issue, Registry, Settings, and the CSV download - ask for a password once per browser and then stay unlocked on that device. **The Verify page needs no password**: anyone who receives a certificate must be able to check it, and `GET /api/certificates/<id>` stays public for exactly that.

The password itself is never in this repository. Two Netlify environment variables hold it:

| Variable | What it holds |
| --- | --- |
| `ADMIN_PASSWORD_HASH` | `pbkdf2$sha256$120000$<salt>$<hash>`, the PBKDF2 hash of the password |
| `SESSION_SECRET` | a random string that signs the unlock token a browser keeps |

Set them on Netlify under **Site configuration -> Environment variables**, scoped to Production, then redeploy. With `ADMIN_PASSWORD_HASH` missing the issuer pages stay locked (they never fall open), and `/api/login` answers `503`.

To change the password, make a new hash and update `ADMIN_PASSWORD_HASH`:

```bash
node -e 'const c=require("node:crypto");const s=c.randomBytes(16);const h=c.pbkdf2Sync(process.argv[1],s,120000,32,"sha256");console.log("pbkdf2$sha256$120000$"+s.toString("base64url")+"$"+h.toString("base64url"))' 'the new password'
```

An unlock lasts 180 days in that browser. The **Lock** button in the header forgets it.

## Limitations

- Verification is only as good as the registry: a certificate is "valid" because a record with that ID is in the store. Anyone who has the issuer password can issue one, so keep the password private.
- Netlify Blobs is persistent storage, not a full database: no queries, no transactions. Two issues submitted in the same instant can race for a number; the app then skips to the next free one, so no ID is ever duplicated.
- The registry download is CSV, not a native `.xlsx` file. Excel opens it directly.
