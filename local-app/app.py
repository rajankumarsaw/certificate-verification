#!/usr/bin/env python3
"""Certificate Registry - a small local app for issuing and verifying certificates.

* Every certificate is stored as a row in an Excel workbook: data/certificates.xlsx
* Certificate numbers are generated automatically. The prefix and the next
  number live in data/settings.json and are edited on the Settings page.
* Each certificate gets a QR code that opens the verify page for its ID.

Run:  python app.py    then open http://127.0.0.1:5000
"""

import base64
import io
import json
import os
import re
from datetime import date, datetime
from pathlib import Path

import qrcode
from flask import (Flask, flash, redirect, render_template, request, send_file,
                   url_for)
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
EXCEL_PATH = DATA_DIR / "certificates.xlsx"
SETTINGS_PATH = DATA_DIR / "settings.json"

SHEET_NAME = "Certificates"
HEADERS = ["ID", "Name", "Course", "Date", "Created At"]
DEFAULT_SETTINGS = {"prefix": "", "next_number": 1}
PREFIX_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$")

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "certificate-registry-local")


# --------------------------------------------------------------------------
# Excel storage
# --------------------------------------------------------------------------

def ensure_data_files():
    """Create data/ and the workbook with headers the first time the app runs."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not EXCEL_PATH.exists():
        wb = Workbook()
        ws = wb.active
        ws.title = SHEET_NAME
        ws.append(HEADERS)
        for column, width in zip("ABCDE", (18, 32, 44, 14, 20)):
            ws.column_dimensions[column].width = width
        fill = PatternFill("solid", fgColor="1F3B57")
        for cell in ws[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = fill
            cell.alignment = Alignment(vertical="center")
        ws.freeze_panes = "A2"
        wb.save(EXCEL_PATH)
    if not SETTINGS_PATH.exists():
        save_settings(DEFAULT_SETTINGS)


def _cell_text(value):
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M")
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    return str(value).strip()


def read_certificates():
    """All certificates in the workbook, oldest first."""
    ensure_data_files()
    wb = load_workbook(EXCEL_PATH)
    ws = wb[SHEET_NAME] if SHEET_NAME in wb.sheetnames else wb.active
    rows = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or row[0] in (None, ""):
            continue
        rows.append({
            "id": _cell_text(row[0]),
            "name": _cell_text(row[1]) if len(row) > 1 else "",
            "course": _cell_text(row[2]) if len(row) > 2 else "",
            "date": _cell_text(row[3]) if len(row) > 3 else "",
            "created_at": _cell_text(row[4]) if len(row) > 4 else "",
        })
    return rows


def append_certificate(record):
    ensure_data_files()
    wb = load_workbook(EXCEL_PATH)
    ws = wb[SHEET_NAME] if SHEET_NAME in wb.sheetnames else wb.active
    ws.append([record["id"], record["name"], record["course"],
               record["date"], record["created_at"]])
    wb.save(EXCEL_PATH)


def find_certificate(cert_id):
    wanted = (cert_id or "").strip().lower()
    if not wanted:
        return None
    for row in read_certificates():
        if row["id"].lower() == wanted:
            return row
    return None


# --------------------------------------------------------------------------
# Settings and numbering
# --------------------------------------------------------------------------

def load_settings():
    data = dict(DEFAULT_SETTINGS)
    if SETTINGS_PATH.exists():
        try:
            stored = json.loads(SETTINGS_PATH.read_text("utf-8"))
        except (ValueError, OSError):
            stored = {}
        if isinstance(stored, dict):
            prefix = stored.get("prefix", "")
            if isinstance(prefix, str):
                data["prefix"] = prefix
            number = stored.get("next_number", 1)
            if isinstance(number, int) and number >= 1:
                data["next_number"] = number
    return data


def save_settings(settings):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "prefix": settings.get("prefix", ""),
        "next_number": int(settings.get("next_number", 1)),
    }
    SETTINGS_PATH.write_text(json.dumps(payload, indent=2) + "\n", "utf-8")


def format_certificate_id(prefix, number):
    return f"{prefix}-{number:04d}" if prefix else f"{number:04d}"


def next_certificate_id(settings, existing_ids):
    """First free ID at or after the configured next number."""
    number = int(settings.get("next_number", 1))
    prefix = settings.get("prefix", "")
    while True:
        candidate = format_certificate_id(prefix, number)
        if candidate not in existing_ids:
            return candidate, number
        number += 1


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def public_base():
    """Base URL written into QR codes. Set PUBLIC_BASE_URL when hosting this."""
    base = os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")
    return base or request.url_root.rstrip("/")


def qr_data_uri(text):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M,
                       box_size=8, border=2)
    qr.add_data(text)
    qr.make(fit=True)
    image = qr.make_image(fill_color="#0b0f14", back_color="#ffffff")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


@app.template_filter("pretty_date")
def pretty_date(value):
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").strftime("%d %B %Y")
    except (ValueError, TypeError):
        return str(value)


# --------------------------------------------------------------------------
# Pages
# --------------------------------------------------------------------------

@app.get("/")
def index():
    settings = load_settings()
    rows = read_certificates()
    existing = {row["id"] for row in rows}
    next_id, _ = next_certificate_id(settings, existing)
    return render_template(
        "index.html",
        form={"name": "", "course": "", "date": date.today().isoformat()},
        next_id=next_id,
        total=len(rows),
        settings=settings,
    )


@app.post("/issue")
def issue():
    settings = load_settings()
    rows = read_certificates()
    existing = {row["id"] for row in rows}

    name = (request.form.get("name") or "").strip()
    course = (request.form.get("course") or "").strip()
    raw_date = (request.form.get("date") or "").strip()

    errors = []
    if not name:
        errors.append("Name is required.")
    elif len(name) > 120:
        errors.append("Name is too long (120 characters at most).")
    if not course:
        errors.append("Course or programme is required.")
    elif len(course) > 160:
        errors.append("Course is too long (160 characters at most).")

    cert_date = date.today()
    if raw_date:
        try:
            cert_date = datetime.strptime(raw_date, "%Y-%m-%d").date()
        except ValueError:
            errors.append("Date of issue must be a real date.")

    if errors:
        for message in errors:
            flash(message, "error")
        next_id, _ = next_certificate_id(settings, existing)
        return render_template(
            "index.html",
            form={"name": name, "course": course,
                  "date": raw_date or date.today().isoformat()},
            next_id=next_id,
            total=len(rows),
            settings=settings,
        ), 400

    cert_id, number = next_certificate_id(settings, existing)
    append_certificate({
        "id": cert_id,
        "name": name,
        "course": course,
        "date": cert_date.isoformat(),
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
    })
    settings["next_number"] = number + 1
    save_settings(settings)
    return redirect(url_for("certificate", cert_id=cert_id))


@app.get("/certificate/<cert_id>")
def certificate(cert_id):
    record = find_certificate(cert_id)
    if record is None:
        return redirect(url_for("verify_id", cert_id=cert_id))
    verify_url = f"{public_base()}/verify/{record['id']}"
    return render_template(
        "certificate.html",
        cert=record,
        verify_url=verify_url,
        qr=qr_data_uri(verify_url),
        total=len(read_certificates()),
    )


@app.get("/verify")
def verify():
    cert_id = (request.args.get("id") or "").strip()
    return _render_verify(cert_id)


@app.get("/verify/<cert_id>")
def verify_id(cert_id):
    return _render_verify(cert_id)


def _render_verify(cert_id):
    record = find_certificate(cert_id) if cert_id else None
    return render_template(
        "verify.html",
        cert_id=cert_id,
        cert=record,
        searched=bool(cert_id),
        total=len(read_certificates()),
    )


@app.get("/registry")
def registry():
    query = (request.args.get("q") or "").strip()
    rows = read_certificates()
    total = len(rows)
    if query:
        needle = query.lower()
        rows = [row for row in rows
                if needle in row["id"].lower()
                or needle in row["name"].lower()
                or needle in row["course"].lower()]
    return render_template("registry.html", rows=rows, query=query,
                           total=total, shown=len(rows))


@app.get("/registry/export")
def export_excel():
    ensure_data_files()
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    return send_file(
        EXCEL_PATH,
        as_attachment=True,
        download_name=f"certificates-{stamp}.xlsx",
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.route("/settings", methods=["GET", "POST"])
def settings_page():
    settings = load_settings()
    if request.method == "POST":
        prefix = (request.form.get("prefix") or "").strip()
        number_raw = (request.form.get("next_number") or "").strip()
        errors = []
        if prefix and not PREFIX_RE.match(prefix):
            errors.append("Prefix may use letters, digits, dot, dash or underscore "
                          "(up to 20 characters, starting with a letter or digit).")
        try:
            number = int(number_raw)
            if number < 1:
                raise ValueError
        except ValueError:
            errors.append("Next number must be a whole number of 1 or more.")
            number = settings["next_number"]
        if errors:
            for message in errors:
                flash(message, "error")
            settings = {"prefix": prefix, "next_number": number}
        else:
            save_settings({"prefix": prefix, "next_number": number})
            flash("Settings saved. New certificates use this numbering.", "ok")
            return redirect(url_for("settings_page"))

    current = load_settings()
    rows = read_certificates()
    existing = {row["id"] for row in rows}
    preview_id, _ = next_certificate_id(current, existing)
    return render_template("settings.html", settings=settings,
                           preview_id=preview_id, total=len(rows))


if __name__ == "__main__":
    ensure_data_files()
    port = int(os.environ.get("PORT", "5000"))
    print("Certificate Registry")
    print(f"  open:  http://127.0.0.1:{port}")
    print(f"  data:  {EXCEL_PATH}")
    print(f"  ids:   {SETTINGS_PATH}")
    app.run(host="127.0.0.1", port=port, debug=False)
