// Certificate Registry - API (one Netlify Function for everything under /api)
//
// Storage: Netlify Blobs, a persistent key-value store that survives page
// reloads, redeploys and restarts. No external database is needed.
//
//   cert/<ID>  -> one JSON record per certificate
//   settings   -> { prefix, nextNumber }

import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/*" };

const STORE_NAME = "certificate-registry";
const CERT_PREFIX = "cert/";
const SETTINGS_KEY = "settings";
const DEFAULT_SETTINGS = { prefix: "", nextNumber: 1 };
const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/;

// The issuer password. ADMIN_PASSWORD_HASH holds a PBKDF2 hash, never the
// password itself, and SESSION_SECRET signs the unlock token a browser keeps.
// Both are Netlify environment variables, so no secret sits in this repository.
// Without ADMIN_PASSWORD_HASH the issuer pages stay locked (they never fall open).
const ADMIN_HASH = process.env.ADMIN_PASSWORD_HASH || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const LOGIN_DELAY_MS = 400;

function store() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

function unauthorized() {
  return json({ error: "unauthorized", message: "This page needs the issuer password." }, 401);
}

function notConfigured() {
  return json(
    { error: "not-configured", message: "No password is set up on this site yet." },
    503
  );
}

function readHash(text) {
  const parts = String(text || "").trim().split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2") return null;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 10000) return null;
  const salt = Buffer.from(parts[3], "base64url");
  const hash = Buffer.from(parts[4], "base64url");
  if (!salt.length || !hash.length) return null;
  return { digest: parts[1] || "sha256", iterations, salt, hash };
}

function passwordMatches(password) {
  const stored = readHash(ADMIN_HASH);
  if (!stored) return false;
  const candidate = crypto.pbkdf2Sync(
    String(password == null ? "" : password).normalize("NFKC"),
    stored.salt,
    stored.iterations,
    stored.hash.length,
    stored.digest
  );
  return crypto.timingSafeEqual(candidate, stored.hash);
}

function signToken(expiresAt) {
  return crypto
    .createHmac("sha256", SESSION_SECRET)
    .update("issuer:" + expiresAt)
    .digest("base64url");
}

function issueToken() {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  return { token: expiresAt + "." + signToken(expiresAt), expiresAt };
}

function tokenIsValid(token) {
  if (!SESSION_SECRET || !token) return false;
  const parts = String(token).split(".");
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  const expected = Buffer.from(signToken(expiresAt));
  const given = Buffer.from(parts[1]);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function isAuthed(request) {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? tokenIsValid(match[1].trim()) : false;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function clean(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function formatId(prefix, number) {
  const digits = String(number).padStart(4, "0");
  return prefix ? `${prefix}-${digits}` : digits;
}

async function readSettings(s) {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const stored = await s.get(SETTINGS_KEY, { type: "json" });
    if (stored && typeof stored === "object") {
      if (typeof stored.prefix === "string") out.prefix = stored.prefix;
      if (Number.isInteger(stored.nextNumber) && stored.nextNumber >= 1) {
        out.nextNumber = stored.nextNumber;
      }
    }
  } catch (error) {
    // First run: keep the defaults.
  }
  return out;
}

async function listKeys(s) {
  const keys = [];
  let cursor;
  for (let page = 0; page < 50; page += 1) {
    const result = await s.list({ prefix: CERT_PREFIX, ...(cursor ? { cursor } : {}) });
    for (const blob of result.blobs || []) keys.push(blob.key);
    cursor = result.cursor;
    if (!cursor) break;
  }
  return keys;
}

async function listCertificates(s) {
  const keys = await listKeys(s);
  const records = await Promise.all(
    keys.map((key) => s.get(key, { type: "json" }).catch(() => null))
  );
  return records
    .filter((record) => record && record.id)
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
}

function nextFreeId(settings, existing) {
  let number = settings.nextNumber;
  for (let attempt = 0; attempt < 200000; attempt += 1) {
    const id = formatId(settings.prefix, number);
    if (!existing.has(id.toLowerCase())) return { id, number };
    number += 1;
  }
  throw new Error("No free certificate number left.");
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default async function handler(request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  try {
    const s = store();

    // POST /api/login - the issuer password, entered once per browser
    if (path === "/login" && method === "POST") {
      if (!readHash(ADMIN_HASH) || !SESSION_SECRET) return notConfigured();
      let body = {};
      try {
        body = await request.json();
      } catch (error) {
        return json({ error: "Send a JSON body." }, 400);
      }
      if (!passwordMatches(body.password)) {
        await new Promise((resolve) => setTimeout(resolve, LOGIN_DELAY_MS));
        return json({ error: "wrong-password", message: "Wrong password." }, 401);
      }
      return json(issueToken());
    }

    // GET /api/auth - is this browser still unlocked?
    if (path === "/auth" && method === "GET") {
      return isAuthed(request) ? json({ ok: true }) : unauthorized();
    }

    // Everything below lists or changes the registry, so it needs the unlock.
    // GET /api/certificates/<id> (the verify page and the printed card) and
    // /health stay open: anyone holding a certificate must be able to check it.
    const admin = isAuthed(request);

    // GET /api/certificates - the whole registry (newest last) plus the next ID
    if (path === "/certificates" && method === "GET") {
      if (!admin) return unauthorized();
      const [items, settings] = await Promise.all([listCertificates(s), readSettings(s)]);
      const existing = new Set(items.map((item) => item.id.toLowerCase()));
      const { id: nextId } = nextFreeId(settings, existing);
      return json({ items, total: items.length, nextId, settings });
    }

    // POST /api/certificates - issue a certificate; the ID is assigned here
    if (path === "/certificates" && method === "POST") {
      if (!admin) return unauthorized();
      let body = {};
      try {
        body = await request.json();
      } catch (error) {
        return json({ error: "Send a JSON body." }, 400);
      }
      const name = clean(body.name, 120);
      const course = clean(body.course, 160);
      const date = clean(body.date, 10);
      if (!name) return json({ error: "Name is required." }, 400);
      if (!course) return json({ error: "Course or programme is required." }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return json({ error: "Date must look like 2026-12-19." }, 400);
      }

      const [items, settings] = await Promise.all([listCertificates(s), readSettings(s)]);
      const existing = new Set(items.map((item) => item.id.toLowerCase()));
      const { id, number } = nextFreeId(settings, existing);
      const record = {
        id,
        name,
        course,
        date,
        createdAt: new Date().toISOString()
      };
      await s.setJSON(CERT_PREFIX + id, record);
      await s.setJSON(SETTINGS_KEY, { prefix: settings.prefix, nextNumber: number + 1 });
      return json(record, 201);
    }

    // DELETE /api/certificates/<id> - remove a record (for a certificate issued by mistake)
    if (path.startsWith("/certificates/") && method === "DELETE") {
      if (!admin) return unauthorized();
      const wanted = decodeURIComponent(path.slice("/certificates/".length));
      const existing = await s.get(CERT_PREFIX + wanted, { type: "json" }).catch(() => null);
      if (!existing) return json({ error: "not-found", id: wanted }, 404);
      await s.delete(CERT_PREFIX + wanted);
      return json({ deleted: true, id: wanted });
    }

    // GET /api/certificates/<id> - one certificate, for the verify page
    if (path.startsWith("/certificates/") && method === "GET") {
      const wanted = decodeURIComponent(path.slice("/certificates/".length)).trim();
      if (!wanted) return json({ error: "Certificate ID is required." }, 400);
      let record = await s.get(CERT_PREFIX + wanted, { type: "json" }).catch(() => null);
      if (!record) {
        // A typed ID should not fail on upper/lower case: "gec-0500" finds "GEC-0500".
        const lower = wanted.toLowerCase();
        const key = (await listKeys(s)).find(
          (candidate) => candidate.slice(CERT_PREFIX.length).toLowerCase() === lower
        );
        if (key) record = await s.get(key, { type: "json" }).catch(() => null);
      }
      if (!record) return json({ error: "not-found", id: wanted }, 404);
      return json(record);
    }

    // GET /api/settings and POST /api/settings - prefix and starting number
    if (path === "/settings" && method === "GET") {
      if (!admin) return unauthorized();
      const [settings, items] = await Promise.all([readSettings(s), listCertificates(s)]);
      const existing = new Set(items.map((item) => item.id.toLowerCase()));
      const { id: previewId } = nextFreeId(settings, existing);
      return json({ ...settings, previewId, total: items.length });
    }

    if (path === "/settings" && method === "POST") {
      if (!admin) return unauthorized();
      let body = {};
      try {
        body = await request.json();
      } catch (error) {
        return json({ error: "Send a JSON body." }, 400);
      }
      const prefix = clean(body.prefix, 20);
      if (prefix && !PREFIX_RE.test(prefix)) {
        return json(
          { error: "Prefix can use letters, digits, dot, dash or underscore, and must start with a letter or digit." },
          400
        );
      }
      const nextNumber = Number(body.nextNumber);
      if (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999) {
        return json({ error: "Next number must be a whole number from 1 to 999999." }, 400);
      }
      const settings = { prefix, nextNumber };
      await s.setJSON(SETTINGS_KEY, settings);
      const items = await listCertificates(s);
      const existing = new Set(items.map((item) => item.id.toLowerCase()));
      const { id: previewId } = nextFreeId(settings, existing);
      return json({ ...settings, previewId, total: items.length });
    }

    // GET /api/export.csv - the registry as a spreadsheet (opens in Excel)
    if (path === "/export.csv" && method === "GET") {
      if (!admin) return unauthorized();
      const items = await listCertificates(s);
      const lines = ["ID,Name,Course,Date,Created At"];
      for (const item of items) {
        lines.push(
          [item.id, item.name, item.course, item.date, item.createdAt].map(csvCell).join(",")
        );
      }
      return new Response("\uFEFF" + lines.join("\r\n") + "\r\n", {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="certificates.csv"',
          "cache-control": "no-store"
        }
      });
    }

    if (path === "/health") {
      return json({ ok: true });
    }

    return json({ error: "Unknown endpoint." }, 404);
  } catch (error) {
    return json({ error: "Server error: " + (error && error.message ? error.message : "unknown") }, 500);
  }
}
