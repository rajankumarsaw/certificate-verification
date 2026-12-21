# Certificate Verification

A certificate flow in the browser: an **issue** page builds a certificate card with a QR code, and a **verify** page checks the certificate ID from that QR code and shows whether the registry has a matching record.

**[Live demo](https://rajankumarsaw.github.io/certificate-verification/)**

![Certificate verification screenshot](screenshot.png)

The static demo is plain HTML, CSS and JavaScript. No framework, no build step, no backend. It runs from a static host such as GitHub Pages.

## Two versions

| Version | Where it runs | Where the data lives |
| --- | --- | --- |
| Static demo (this folder) | GitHub Pages | `certificates.json`, read-only from the browser |
| Hosted app, Netlify Functions | Netlify, free plan | Netlify Blobs (persistent online storage), issuer pages behind a password |
| Local app, Python + Flask | your own computer | `data/certificates.xlsx`, a real registry |

The hosted app in [`hosted/`](hosted/README.md) is the one to share as a link: it is live on Netlify, the certificate number is generated automatically, and every record stays saved online after a reload, a redeploy or a restart.

The static demo is for showing the flow. The local app in [`local-app/`](local-app/README.md) is the one that keeps records: it saves every certificate to an Excel file and generates the certificate numbers itself (starting at `0001`, with an optional prefix and start number on its Settings page).

```bash
cd local-app
python -m pip install -r requirements.txt
python app.py        # then open http://127.0.0.1:5000
```

## What it does

1. **Issue page** (`index.html`) - enter a name, course, certificate ID and date. The page generates a certificate card with a QR code. The QR code holds the verify page URL with the certificate ID, for example `verify.html?id=RC-2026-001`. You can print or save the card as a PDF, or copy the verification link.
2. **Verify page** (`verify.html`) - reads the `id` parameter from the URL (this is what a QR scan opens), looks the ID up in `certificates.json`, and shows one of three states:
   - **Valid certificate** (green tick) with the name, course, issue date and ID from the record
   - **Certificate not found** (red cross) when no record matches
   - a search box when the page is opened without an ID, so an ID can be typed in

## Files

```
index.html          issue page and certificate card
verify.html         verification page
style.css           all styles, including print styles
issue.js            form handling, ID generation, QR drawing
verify.js           registry lookup and result rendering
certificates.json   the demo registry (sample data)
qrcode.js           QR code library (qrcode-generator, MIT), vendored so the site works offline
```

## Run it locally

Browsers block reading a local JSON file from a `file://` page, so serve the folder over HTTP:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/>. Opening `index.html` directly still renders the card, but the verify page cannot load the registry that way and will say so.

## Adding a certificate to the registry

Open `certificates.json` and add an object to the `certificates` array:

```json
{
  "id": "RC-2026-004",
  "name": "Full Name",
  "course": "Course or programme name",
  "issued": "2026-07-01"
}
```

The ID match is case-insensitive. Issue a certificate with the same ID and its QR code will verify as valid.

## Sample IDs

| ID | Name | Course |
| --- | --- | --- |
| `RC-2026-001` | Aditi Sharma (sample) | Web Development Fundamentals |
| `RC-2026-002` | Rahul Verma (sample) | Python Programming Basics |
| `RC-2026-003` | Sample Student | Internet of Things Essentials |

## Limitations (please read)

- **This is a demo, not a certificate authority.** The registry is a static JSON file in this repository. Anyone who can edit the repository can add, change or remove records, so a "valid" result only means "a record with this ID exists in this file". It is not proof that a person completed a course.
- **Verification is entirely client-side.** The browser downloads the registry and compares strings. Nothing is signed and there is no server to check against.
- **A real deployment needs a server.** The registry and the signing key would live server-side, the QR code would carry a signed token (or a short random ID that only the server can resolve), and the verify page would ask the server. Certificates could then be revoked, and the issuer's key would be the thing a verifier trusts.
- **The QR code encodes a URL, not a certificate.** Anyone can point a QR code at this verify page with any ID, so a QR code on its own proves nothing. Always read the result on the verify page.
- **Issued cards are not stored.** The issue page builds the card in your browser only; nothing is uploaded, and refreshing the page loses the card. If you need certificates to be stored, use the local app in [`local-app/`](local-app/README.md), which writes every certificate to an Excel file.

## Tech stack

- Static demo: plain HTML, CSS and JavaScript, with [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) vendored for the QR codes
- Hosted app: Netlify Functions with Netlify Blobs for persistent storage
- Local app: Python, Flask and an Excel registry (`openpyxl`)

## Credits

- QR generation: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) v1.4.4 by Kazuhiko Arase (MIT licence), vendored in `qrcode.js` so the site works without a CDN.
- Everything else: plain HTML, CSS and JavaScript written for this project.

## Author

**Rajan Kumar Saw** - B.Tech CSE (IoT), Government Engineering College Khagaria

- GitHub: [@rajankumarsaw](https://github.com/rajankumarsaw)
- LinkedIn: [rajankumarsaw](https://www.linkedin.com/in/rajankumarsaw)
- Portfolio: [rajankumarsaw.github.io/portfolio](https://rajankumarsaw.github.io/portfolio/)
