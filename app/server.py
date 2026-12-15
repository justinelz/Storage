"""Smart-Regal – Server.

Kleiner Flask-Server mit SQLite. Liefert die Web-App aus, speichert Teile
und Einstellungen und steuert WLED (mit Rückkehr zur Deko-Animation).
"""
import hashlib
import hmac
import json
import os
import secrets
import socket
import re
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
import uuid

from flask import Flask, jsonify, request, send_from_directory, g, session, redirect, Response

import bilder
import grid
import stueckliste
import voice
from wled import Wled

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get("DATA_DIR", os.path.join(BASE, "..", "data"))
IMAGES = os.path.join(DATA, "images")
DB_PATH = os.path.join(DATA, "regal.db")
os.makedirs(IMAGES, exist_ok=True)

VERSION = "1.10.0"

DEFAULT_SETTINGS = {
    "wled_ip": "",
    "rows": 18, "cols": 16,
    "start_top": "Top", "start_left": "Left", "serpentine": "Vertical",
    "mag_w": 4, "mag_h": 9, "skip_bottom": True, "fill_dir": "row-top",
    "blocked": [],                      # Liste von [r, c]
    "locate_seconds": 10,
    "locate_color": "00FF00",
    "background_color": "000000",
    "locate_brightness": 0,             # 0 = Helligkeit nicht ändern
    "return_preset": 1,                 # Standard-Deko, nur falls der Zustand von vorher nicht mehr zu retten ist
    "shop": "ali",
    "clock_mode": "aus",                # aus | immer | kurz (alle clock_every Minuten für clock_seconds)
    "clock_layout": "gross",            # gross | schlank | klein
    "clock_style": "dimm",              # overlay | rand | stanz | dimm | schwarz
    "clock_color": "FFFFFF", "clock_color2": "",   # Stunden, Minuten (leer = gleiche Farbe)
    "clock_dim": 25,                    # so hell bleibt die Animation bei „dimm“, in %
    "clock_every": 5, "clock_seconds": 15,
    "led_mapping": "xy",                # "xy" = WLED-2D-Matrix, "spotlight" = alte Spotlight-Umrechnung
}

app = Flask(__name__, static_folder=None)

# ---------------------------------------------------------------- Zugang von außen (Tailscale Funnel)
# Im Heimnetz (http://<Pi>:5050, Home Assistant) bleibt alles offen. Alles, was über den
# Tailscale-Container kommt (Funnel = Internet), braucht das Passwort aus REGAL_PASSWORT.
# Erkannt wird das an der Absender-IP: Von außen kommt man nur über diesen Container.
AUTH_PW = os.environ.get("REGAL_PASSWORT", "")
PROXY_HOST = os.environ.get("REGAL_PROXY_HOST", "smart-regal-tailscale")
AUTH_TAG = hashlib.sha256(("regal:" + AUTH_PW).encode()).hexdigest()[:16]   # neues Passwort = alle abgemeldet
_key_file = os.path.join(DATA, "secret.key")
if not os.path.exists(_key_file):
    with open(_key_file, "w") as f:
        f.write(secrets.token_hex(32))
with open(_key_file) as f:
    app.secret_key = f.read().strip()
app.config.update(SESSION_COOKIE_SECURE=True, SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                  SESSION_COOKIE_NAME="regal", PERMANENT_SESSION_LIFETIME=86400 * 365)
_proxy = {"ips": set(), "t": 0.0}
_login_lock = threading.Lock()
_fails = []          # Zeitpunkte falscher Versuche (gilt für alle, da von außen alles über den Proxy kommt)
OPEN_PATHS = {"/login", "/manifest.webmanifest", "/sw.js", "/static/icon-192.png", "/static/icon-512.png", "/static/style.css"}


def proxy_ips():
    if time.time() - _proxy["t"] > 30:
        try:
            _proxy["ips"] = set(socket.gethostbyname_ex(PROXY_HOST)[2])
        except OSError:
            pass                                       # Container gerade weg: alte IPs behalten
        _proxy["t"] = time.time()
    return _proxy["ips"]


def from_outside():
    return request.remote_addr in proxy_ips() or "Tailscale-Funnel-Request" in request.headers


LOGIN_HTML = """<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0f1216">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/static/icon-192.png">
<title>Smart-Regal</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f1216;color:#e8eaed;font:16px system-ui,sans-serif}
form{width:min(320px,86vw);display:flex;flex-direction:column;gap:12px}
h1{font-size:22px;margin:0 0 4px}input,button{font:inherit;padding:12px;border-radius:10px;border:1px solid #2c333b;background:#181d23;color:inherit}
button{background:#2f7d4f;border:0;font-weight:600}.e{color:#ff8a80;min-height:1.2em;margin:0}
</style></head><body><form method="post" action="/login"><h1>Smart-Regal</h1>
%s<input type="password" name="pw" placeholder="Passwort" autocomplete="current-password" autofocus required>
<button>Öffnen</button></form></body></html>"""


def login_page(msg="", status=401):
    body = LOGIN_HTML % (f'<p class="e">{msg}</p>' if msg else "")
    return Response(body, status=status, mimetype="text/html", headers={"Cache-Control": "no-store"})


@app.before_request
def check_access():
    if not from_outside() or request.path in OPEN_PATHS:
        return None
    if not AUTH_PW:
        return Response("Zugang von außen ist gesperrt: In Portainer beim Stack REGAL_PASSWORT setzen.",
                        status=403, mimetype="text/plain; charset=utf-8")
    if session.get("ok") == AUTH_TAG:
        return None
    if request.path.startswith("/api/") or request.path.startswith("/images/"):
        return jsonify({"error": "Bitte neu anmelden", "login": True}), 401
    return login_page()


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET" or not from_outside():
        return redirect("/")
    if not AUTH_PW:
        return redirect("/")
    with _login_lock:                                  # ein Versuch nach dem anderen, Fehlversuche bremsen
        now = time.time()
        _fails[:] = [t for t in _fails if now - t < 300]
        if len(_fails) >= 10:
            return login_page("Zu viele Versuche, bitte in ein paar Minuten nochmal.", 429)
        if hmac.compare_digest(request.form.get("pw", "").encode(), AUTH_PW.encode()):
            session.permanent = True
            session["ok"] = AUTH_TAG
            return redirect("/")
        _fails.append(now)
        time.sleep(1)
    return login_page("Falsches Passwort.")


# ---------------------------------------------------------------- Datenbank
_db_lock = threading.Lock()


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def _close(_):
    d = g.pop("db", None)
    if d is not None:
        d.close()


def init_db():
    con = sqlite3.connect(DB_PATH)
    con.executescript("""
    CREATE TABLE IF NOT EXISTS parts(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT DEFAULT '',
        fields TEXT DEFAULT '{}',
        qty INTEGER,
        min_qty INTEGER,
        links TEXT DEFAULT '[]',
        image TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        cells TEXT DEFAULT '[]',
        created REAL, updated REAL
    );
    CREATE TABLE IF NOT EXISTS shopping(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        part_id INTEGER,
        text TEXT DEFAULT '',
        qty INTEGER,
        ordered INTEGER DEFAULT 0,
        created REAL
    );
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
    """)
    con.commit()
    con.close()


def get_settings():
    con = sqlite3.connect(DB_PATH)
    rows = con.execute("SELECT key, value FROM settings").fetchall()
    con.close()
    s = dict(DEFAULT_SETTINGS)
    for k, v in rows:
        try:
            s[k] = json.loads(v)
        except Exception:
            s[k] = v
    return s


def save_settings(upd):
    with _db_lock:
        con = sqlite3.connect(DB_PATH)
        for k, v in upd.items():
            if k in DEFAULT_SETTINGS:
                con.execute("INSERT OR REPLACE INTO settings(key, value) VALUES(?, ?)", (k, json.dumps(v)))
        con.commit()
        con.close()


def part_dict(row):
    d = dict(row)
    for k, default in (("fields", {}), ("links", []), ("cells", [])):
        try:
            d[k] = json.loads(d.get(k) or "null") or default
        except Exception:
            d[k] = default
    return d


PART_COLS = ("name", "category", "fields", "qty", "min_qty", "links", "image", "notes", "cells")


def clean_part(data):
    out = {}
    for k in PART_COLS:
        if k not in data:
            continue
        v = data[k]
        if k in ("fields", "links", "cells"):
            v = json.dumps(v if v is not None else ({} if k == "fields" else []))
        elif k in ("qty", "min_qty"):
            v = None if v in (None, "") else int(v)
        else:
            v = "" if v is None else str(v)
        out[k] = v
    return out


wled = Wled(get_settings, grid.led_index, os.path.join(DATA, "wled-vorher.json"))

# ---------------------------------------------------------------- Seiten
@app.route("/")
def index():
    return send_from_directory(os.path.join(BASE, "static"), "index.html")


@app.route("/sw.js")
@app.route("/manifest.webmanifest")
def pwa_files():
    name = request.path[1:]
    resp = send_from_directory(os.path.join(BASE, "static"), name,
                               mimetype="text/javascript" if name == "sw.js" else "application/manifest+json")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.route("/static/<path:name>")
def static_files(name):
    resp = send_from_directory(os.path.join(BASE, "static"), name)
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.route("/images/<path:name>")
def images(name):
    return send_from_directory(IMAGES, name, max_age=86400 * 30)


# ---------------------------------------------------------------- API: Zustand
@app.route("/api/state")
def state():
    parts = [part_dict(r) for r in db().execute("SELECT * FROM parts ORDER BY id")]
    return jsonify({"version": VERSION, "settings": get_settings(), "parts": parts, "wled": wled.status(), "shopping": shopping_list()})


@app.route("/api/settings", methods=["PUT"])
def put_settings():
    save_settings(request.get_json(force=True) or {})
    wled.wake.set()                     # Uhr sofort anpassen
    return jsonify(get_settings())


# ---------------------------------------------------------------- API: Teile
@app.route("/api/parts", methods=["POST"])
def create_part():
    data = clean_part(request.get_json(force=True) or {})
    if not data.get("name"):
        return jsonify({"error": "Name fehlt"}), 400
    now = time.time()
    data["created"] = data["updated"] = now
    with _db_lock:
        cur = db().execute(f"INSERT INTO parts({','.join(data)}) VALUES({','.join('?' * len(data))})", list(data.values()))
        db().commit()
    row = db().execute("SELECT * FROM parts WHERE id=?", (cur.lastrowid,)).fetchone()
    return jsonify(part_dict(row))


@app.route("/api/parts/<int:pid>", methods=["GET", "PUT", "DELETE"])
def one_part(pid):
    row = db().execute("SELECT * FROM parts WHERE id=?", (pid,)).fetchone()
    if not row:
        return jsonify({"error": "Nicht gefunden"}), 404
    if request.method == "GET":
        return jsonify(part_dict(row))
    if request.method == "DELETE":
        with _db_lock:
            db().execute("DELETE FROM parts WHERE id=?", (pid,))
            db().execute("DELETE FROM shopping WHERE part_id=?", (pid,))
            db().commit()
        return jsonify({"ok": True})
    data = clean_part(request.get_json(force=True) or {})
    data["updated"] = time.time()
    with _db_lock:
        db().execute(f"UPDATE parts SET {','.join(k + '=?' for k in data)} WHERE id=?", list(data.values()) + [pid])
        db().commit()
    return jsonify(part_dict(db().execute("SELECT * FROM parts WHERE id=?", (pid,)).fetchone()))


@app.route("/api/parts/<int:pid>/qty", methods=["POST"])
def part_qty(pid):
    body = request.get_json(force=True) or {}
    row = db().execute("SELECT qty FROM parts WHERE id=?", (pid,)).fetchone()
    if not row:
        return jsonify({"error": "Nicht gefunden"}), 404
    if "set" in body:
        q = None if body["set"] in (None, "") else max(0, int(body["set"]))
    elif row["qty"] is None:
        q = None                        # ungezählt + 10 ist immer noch ungezählt
    else:
        q = max(0, row["qty"] + int(body.get("delta", 0)))
    with _db_lock:
        db().execute("UPDATE parts SET qty=?, updated=? WHERE id=?", (q, time.time(), pid))
        db().commit()
    return jsonify({"id": pid, "qty": q})


@app.route("/api/swap", methods=["POST"])
def swap_cells():
    """Inhalt zweier Fächer tauschen (eines darf leer sein).

    Body: {a:[r,c], b:[r,c], a_ids:[..], b_ids:[..]}
    a_ids/b_ids = was die App gerade in den Fächern sieht. Passt das nicht mehr
    (zweites Handy, doppelt getippt), wird nichts getauscht.
    """
    body = request.get_json(force=True) or {}
    s = get_settings()
    try:
        a, b = ([int(v) for v in body[k]] for k in ("a", "b"))
        want_a, want_b = (sorted(int(v) for v in body[k]) for k in ("a_ids", "b_ids"))
        ok = a != b and all(len(x) == 2 and 0 <= x[0] < int(s["rows"]) and 0 <= x[1] < int(s["cols"]) for x in (a, b))
    except (KeyError, TypeError, ValueError):
        ok = False
    if not ok:
        return jsonify({"error": "Ungültige Fächer"}), 400
    with _db_lock:
        parts = [part_dict(r) for r in db().execute("SELECT * FROM parts ORDER BY id")]
        in_a = [p["id"] for p in parts if a in p["cells"]]
        in_b = [p["id"] for p in parts if b in p["cells"]]
        if in_a != want_a or in_b != want_b:
            return jsonify({"error": "Regal hat sich geändert – bitte nochmal prüfen"}), 409
        now = time.time()
        for p in parts:
            cells = [b if x == a else a if x == b else x for x in p["cells"]]
            if cells != p["cells"]:
                db().execute("UPDATE parts SET cells=?, updated=? WHERE id=?", (json.dumps(cells), now, p["id"]))
        db().commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------- API: LEDs
def cells_to_pixels(cells, color, s):
    out = []
    rows, cols = int(s["rows"]), int(s["cols"])
    for cell in cells:
        r, c = int(cell[0]), int(cell[1])
        if 0 <= r < rows and 0 <= c < cols:
            out.append((grid.led_index(r, c, s), cell[2] if len(cell) > 2 else color))
    return out


@app.route("/api/locate", methods=["POST"])
def locate():
    """Body: {cells:[[r,c],[r,c,'RRGGBB']], part_ids:[..], seconds, color}"""
    s = get_settings()
    body = request.get_json(force=True) or {}
    color = (body.get("color") or s["locate_color"]).lstrip("#")
    cells = list(body.get("cells") or [])
    for pid in body.get("part_ids") or []:
        row = db().execute("SELECT cells FROM parts WHERE id=?", (int(pid),)).fetchone()
        if row:
            cells += json.loads(row["cells"] or "[]")
    pixels = cells_to_pixels(cells, color, s)
    try:
        wled.show(pixels, body.get("seconds"), total=int(s["rows"]) * int(s["cols"]), holdable=True)
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}"}), 502
    return jsonify({"ok": True, "leds": len(pixels)})


@app.route("/api/voice/search", methods=["POST"])
def voice_search():
    """Für Home Assistant. Body: {text:"Widerstand 10 Kiloohm"} → {speech, count}. Treffer leuchten."""
    body = request.get_json(force=True, silent=True)
    text = str(body.get("text") or "").strip()[:200] if isinstance(body, dict) else ""
    if text.startswith("/"):            # Befehle, damit Home Assistant mit dem einen rest_command auskommt
        return command(*(text[1:].split(None, 1) + [""])[:2])
    if not text:
        return jsonify({"speech": "Was soll ich suchen?", "count": 0})
    s = get_settings()
    hits, exact = voice.search(text, [part_dict(r) for r in db().execute("SELECT * FROM parts ORDER BY id")])
    speech = voice.answer(hits, exact, s)
    pixels = cells_to_pixels([c for p in hits for c in p["cells"]], s["locate_color"], s)
    if pixels:
        try:
            wled.show(pixels, total=int(s["rows"]) * int(s["cols"]))
        except Exception:
            speech += " Das Licht am Regal antwortet gerade nicht."
    return jsonify({"speech": speech, "count": len(hits), "exact": exact, "ids": [p["id"] for p in hits]})


def alert_response(name):
    pic = bilder.alert(name.lower())
    if not pic:
        return jsonify({"error": f"Meldung „{name}“ gibt es nicht", "speech": "Diese Meldung kenne ich nicht."}), 404
    try:
        wled.play(*pic, seconds=20)
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}", "speech": "Das Licht am Regal antwortet gerade nicht."}), 502
    return jsonify({"ok": True, "speech": ""})


TEXT_COLORS = {"weiß": "FFFFFF", "weiss": "FFFFFF", "rot": "FF0000", "grün": "00FF20", "gruen": "00FF20", "blau": "0040FF",
               "gelb": "FFC000", "orange": "FF6000", "lila": "B000FF", "pink": "FF2080", "türkis": "00E0FF"}


def text_response(text, color="", passes=2):
    """Lauftext, danach zurück zum Zustand von vorher (Uhr inklusive). Erstes Wort darf eine Farbe sein: „rot Hallo“, „#FF0000 Hallo“."""
    text = " ".join(str(text).split())
    first = (text.split(" ", 1) + [""])[:2]
    if not color and (first[0].lower() in TEXT_COLORS or re.fullmatch(r"#[0-9A-Fa-f]{6}", first[0])) and first[1]:
        color, text = first
    color = TEXT_COLORS.get(color.lower(), color.lstrip("#").upper()) if color else "FFFFFF"
    if not re.fullmatch(r"[0-9A-F]{6}", color):
        color = "FFFFFF"
    text = text[:120]
    if not text:
        return jsonify({"error": "Text fehlt", "speech": "Welcher Text?"}), 400
    frames, step = bilder.ticker(text, color), 0.15
    try:
        wled.play(frames, step, seconds=min(90, len(frames) * step * max(1, min(5, int(passes)))))
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}", "speech": "Das Licht am Regal antwortet gerade nicht."}), 502
    return jsonify({"ok": True, "speech": ""})


@app.route("/api/text", methods=["POST"])
def api_text():
    """Body: {text, color?, passes?} – für Home Assistant später auch als /text … über /api/voice/search."""
    b = request.get_json(force=True) or {}
    return text_response(b.get("text") or "", str(b.get("color") or ""), b.get("passes") or 2)


def command(name, arg=""):
    """/meldung waschmaschine · /timer 10 · /timer aus · /sonnenaufgang 20 (Minuten) · /an · /aus · /text [Farbe] Hallo"""
    if name.lower() in ("text", "lauftext"):
        return text_response(arg)
    name, arg = name.lower(), arg.strip().lower()
    if name == "meldung":
        return alert_response(arg)
    if name in ("an", "aus"):
        try:
            wled.switch(name == "an")
        except Exception as e:
            return jsonify({"error": f"WLED nicht erreichbar: {e}", "speech": "Das Licht am Regal antwortet gerade nicht."}), 502
        return jsonify({"ok": True, "speech": "", **wled.status()})
    if name not in ("timer", "sonnenaufgang"):
        return jsonify({"error": "Befehl unbekannt", "speech": "Diesen Befehl kenne ich nicht."}), 404
    try:
        if arg in ("aus", "stopp", "stop"):
            if name == "timer":
                wled.stop_timer()
            elif wled.status()["sunrise"]:
                wled.restore()
            return jsonify({"ok": True, "speech": "Gestoppt.", **wled.status()})
        try:
            minutes = float(arg.replace(",", ".").split()[0])
            if not 0 < minutes <= 1440:
                raise ValueError
        except (ValueError, IndexError):
            return jsonify({"error": "Minuten fehlen", "speech": "Wie viele Minuten?"}), 400
        if name == "timer":
            wled.start_timer(minutes * 60)
            txt = f"{minutes:g}".replace(".", ",")
            return jsonify({"ok": True, "speech": f"Timer läuft: {'eine Minute' if minutes == 1 else txt + ' Minuten'}.", **wled.status()})
        wled.start_sunrise(min(minutes, 120) * 60, 15 * 60 if minutes >= 2 else 10)
        return jsonify({"ok": True, "speech": "", **wled.status()})
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}", "speech": "Das Licht am Regal antwortet gerade nicht."}), 502


@app.route("/api/command", methods=["POST"])
def api_command():
    """Body: {name:"timer", arg:"10"}"""
    b = request.get_json(force=True) or {}
    return command(str(b.get("name") or ""), str(b.get("arg") or ""))


@app.route("/api/status")
def api_status():
    return jsonify(wled.status())


@app.route("/api/game", methods=["POST"])
def api_game():
    """Spielbild vom Handy. Body: {px:"RRGGBB…" zeilenweise, gen} → {gen}. 409 = etwas anderes hat das Regal übernommen."""
    b = request.get_json(force=True) or {}
    s = get_settings()
    rows, cols, px = int(s["rows"]), int(s["cols"]), str(b.get("px") or "").upper()
    if len(px) != rows * cols * 6 or not re.fullmatch(r"[0-9A-F]+", px):
        return jsonify({"error": "Ungültiges Bild"}), 400
    pixels = [(grid.led_index(i // cols, i % cols, s), px[i * 6:i * 6 + 6]) for i in range(rows * cols)]
    if isinstance(b.get("pong"), dict):
        pong_host(b["pong"])
    try:
        gen = wled.game(pixels, b.get("gen"))
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}"}), 502
    if gen is None:
        return jsonify({"error": "Unterbrochen"}), 409
    return jsonify({"gen": gen, **({"pong": pong_state()} if "pong" in b else {})})


# ---------------------------------------------------------------- Pong zu zweit
# Das Spiel läuft auf dem Handy, das es gestartet hat. Das zweite Handy schickt nur seine Schlägerposition hierher,
# das erste bekommt sie mit der Antwort auf jedes Bild zurück (/api/game) – so braucht es keine eigene Verbindung.
PONG = {"open": False, "host": 0.0, "guest": 0.0, "pos": 0.5, "score": [0, 0], "over": False, "paused": False, "win": 7}
_pong_lock = threading.Lock()


def pong_state():
    with _pong_lock:
        now = time.monotonic()
        if PONG["open"] and now - PONG["host"] > 60:          # erstes Handy ist weg (Pause gibt das Regal frei, deshalb großzügig)
            PONG["open"] = False
        return {"open": PONG["open"], "joined": PONG["open"] and now - PONG["guest"] < 15, "pos": PONG["pos"],
                "score": PONG["score"], "over": PONG["over"], "paused": PONG["paused"], "win": PONG["win"]}


def pong_host(d):
    with _pong_lock:
        if d.get("open") is False:
            PONG["open"] = False
            return
        if not PONG["open"]:
            PONG.update(open=True, guest=0.0, pos=0.5)
        PONG["host"] = time.monotonic()
        try:
            PONG["score"] = [int(x) for x in d.get("score", [0, 0])][:2]
        except (TypeError, ValueError):
            pass
        PONG["over"], PONG["paused"] = bool(d.get("over")), bool(d.get("paused"))
        PONG["win"] = int(d.get("win") or 7)


@app.route("/api/pong", methods=["GET", "POST"])
def api_pong():
    """GET → Zustand. POST {pos: 0…1} vom zweiten Handy, {open:false} vom ersten zum Beenden."""
    if request.method == "POST":
        b = request.get_json(force=True) or {}
        if b.get("open") is False:
            pong_host(b)
        elif "pos" in b:
            try:
                pos = max(0.0, min(1.0, float(b["pos"])))
            except (TypeError, ValueError):
                return jsonify({"error": "Ungültige Position"}), 400
            with _pong_lock:
                if not PONG["open"]:
                    return jsonify({"error": "Gerade läuft kein Pong"}), 409
                PONG["pos"], PONG["guest"] = pos, time.monotonic()
    return jsonify(pong_state())


# ---------------------------------------------------------------- Rekorde der Spiele
# Liegen auf dem Server (/data), damit sie auf jedem Handy/Tablet gleich sind und ein Browser-Reset sie nicht löscht.
SCORES_PATH = os.path.join(DATA, "highscores.json")
GAMES = ("snake", "tetris")
_scores_lock = threading.Lock()


def load_scores():
    try:
        with open(SCORES_PATH) as f:
            d = json.load(f)
        return {k: v for k, v in d.items() if k in GAMES and isinstance(v, dict)}
    except Exception:
        return {}


@app.route("/api/highscores", methods=["GET", "POST"])
def api_highscores():
    """GET → {snake:{score,date}, …}. POST {game, score} → merkt den Wert nur, wenn er höher ist; {scores, record}."""
    if request.method == "GET":
        return jsonify({"scores": load_scores()})
    b = request.get_json(force=True) or {}
    game = str(b.get("game") or "")
    try:
        score = int(b.get("score"))
    except Exception:
        score = -1
    if game not in GAMES or not 0 <= score < 10_000_000:
        return jsonify({"error": "Ungültiger Rekord"}), 400
    with _scores_lock:
        d = load_scores()
        record = score > 0 and score > int((d.get(game) or {}).get("score") or 0)
        if record:
            d[game] = {"score": score, "date": time.strftime("%Y-%m-%d")}
            tmp = SCORES_PATH + ".tmp"
            with open(tmp, "w") as f:
                json.dump(d, f)
            os.replace(tmp, SCORES_PATH)
    return jsonify({"scores": d, "record": record})


@app.route("/api/alert", methods=["POST"])
def alert():
    """Body: {name:"waschmaschine"} → 20 s Animation, danach zurück zum Zustand von vorher."""
    return alert_response(str((request.get_json(force=True) or {}).get("name") or ""))


@app.route("/api/deko", methods=["GET", "POST"])
def deko():
    """GET: aktueller Zustand + Presets. POST: {on}, {bri} oder {preset}."""
    try:
        if request.method == "POST":
            b = request.get_json(force=True) or {}
            wled.set_deko(b.get("on"), b.get("bri"), b.get("preset"))
            return jsonify({"ok": True})
        return jsonify({**wled.deko(), "presets": wled.presets(), "alerts": bilder.ALERTS, "error": wled.last_error})
    except Exception as e:
        return jsonify({"error": f"WLED nicht erreichbar: {e}"}), 502


@app.route("/api/leds/hold", methods=["POST"])
def leds_hold():
    """Das zuletzt gezeigte Fach weiter leuchten lassen. ok=false: leuchtet nicht mehr, busy: etwas anderes läuft gerade."""
    return jsonify(wled.hold(float((request.get_json(force=True) or {}).get("seconds") or 600)))


@app.route("/api/leds/restore", methods=["POST"])
def leds_restore():
    wled.restore()
    return jsonify({"ok": True, **wled.status()})


@app.route("/api/wled/info")
def wled_info():
    try:
        info = wled.info()
        return jsonify({"ok": True, "name": info.get("name"), "version": info.get("ver"),
                        "leds": (info.get("leds") or {}).get("count"), "presets": wled.presets()})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})


# ---------------------------------------------------------------- API: Stückliste & Einkauf
@app.route("/api/bom", methods=["POST"])
def bom():
    """Body: {text} → [{qty, text, ref, fp, ids, exact}]"""
    text = str((request.get_json(force=True) or {}).get("text") or "")[:60000]
    parts = [part_dict(r) for r in db().execute("SELECT * FROM parts ORDER BY id")]
    return jsonify({"items": stueckliste.match(text, parts)})


@app.route("/api/bom/use", methods=["POST"])
def bom_use():
    """Verbrauch abbuchen. Body: {items:[{id, qty}]}. Ungezählte Teile bleiben ungezählt."""
    need = {}
    for it in (request.get_json(force=True) or {}).get("items") or []:
        need[int(it["id"])] = need.get(int(it["id"]), 0) + max(0, int(it["qty"]))
    n = 0
    with _db_lock:
        for pid, q in need.items():
            n += db().execute("UPDATE parts SET qty=MAX(0, qty-?), updated=? WHERE id=? AND qty IS NOT NULL", (q, time.time(), pid)).rowcount
        db().commit()
    return jsonify({"ok": True, "count": n})


def shopping_list():
    return [dict(r) for r in db().execute("SELECT * FROM shopping ORDER BY id")]


@app.route("/api/shopping", methods=["POST"])
def shopping_add():
    """Body: {items:[{part_id|text, qty, ordered}]}. Was schon draufsteht, wird aktualisiert statt doppelt angelegt."""
    with _db_lock:
        for it in (request.get_json(force=True) or {}).get("items") or []:
            pid, text = it.get("part_id"), str(it.get("text") or "").strip()[:200]
            if not pid and not text:
                continue
            qty = None if it.get("qty") in (None, "") else max(1, int(it["qty"]))
            row = db().execute("SELECT id FROM shopping WHERE part_id=?" if pid else "SELECT id FROM shopping WHERE part_id IS NULL AND text=?",
                               (pid or text,)).fetchone()
            if row:
                db().execute("UPDATE shopping SET qty=COALESCE(?, qty), ordered=? WHERE id=?", (qty, int(bool(it.get("ordered"))), row["id"]))
            else:
                db().execute("INSERT INTO shopping(part_id, text, qty, ordered, created) VALUES(?,?,?,?,?)",
                             (pid, text, qty, int(bool(it.get("ordered"))), time.time()))
        db().commit()
    return jsonify(shopping_list())


@app.route("/api/shopping/<int:sid>", methods=["PUT", "DELETE"])
def shopping_one(sid):
    """PUT {ordered}. DELETE entfernt; mit {add: n} wird die Lieferung gleich aufs Teil gebucht."""
    body = request.get_json(force=True, silent=True) or {}
    with _db_lock:
        row = db().execute("SELECT * FROM shopping WHERE id=?", (sid,)).fetchone()
        if not row:
            return jsonify({"error": "Nicht mehr auf der Liste"}), 404
        if request.method == "PUT":
            db().execute("UPDATE shopping SET ordered=? WHERE id=?", (int(bool(body.get("ordered"))), sid))
        else:
            if body.get("add") and row["part_id"]:
                db().execute("UPDATE parts SET qty=qty+?, updated=? WHERE id=? AND qty IS NOT NULL", (max(0, int(body["add"])), time.time(), row["part_id"]))
            db().execute("DELETE FROM shopping WHERE id=?", (sid,))
        db().commit()
    return jsonify(shopping_list())


# ---------------------------------------------------------------- API: Bilder
def _save_image_bytes(raw, ext=".jpg"):
    name = f"{uuid.uuid4().hex[:12]}{ext}"
    with open(os.path.join(IMAGES, name), "wb") as f:
        f.write(raw)
    return f"/images/{name}"


@app.route("/api/upload", methods=["POST"])
def upload():
    f = request.files.get("file")
    if not f:
        return jsonify({"error": "Keine Datei"}), 400
    ext = os.path.splitext(f.filename or "")[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
        ext = ".jpg"
    return jsonify({"path": _save_image_bytes(f.read(), ext)})


@app.route("/api/fetch-image", methods=["POST"])
def fetch_image():
    """Bild aus dem Netz holen und lokal speichern."""
    url = (request.get_json(force=True) or {}).get("url", "")
    if not re.match(r"^https?://", url):
        return jsonify({"error": "Ungültige URL"}), 400
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "SmartRegal/1.0"})
        with urllib.request.urlopen(req, timeout=10) as r:
            ctype = r.headers.get("Content-Type", "")
            raw = r.read(8 * 1024 * 1024)
        if not ctype.startswith("image/"):
            return jsonify({"error": "Kein Bild"}), 400
        ext = {"image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}.get(ctype.split(";")[0], ".jpg")
        return jsonify({"path": _save_image_bytes(raw, ext)})
    except Exception as e:
        return jsonify({"error": str(e)}), 502


# ---------------------------------------------------------------- API: Import aus Spotlight
def _get_json(url):
    with urllib.request.urlopen(url, timeout=10) as r:
        return json.loads(r.read())


@app.route("/api/import/spotlight", methods=["POST"])
def import_spotlight():
    body = request.get_json(force=True) or {}
    base = (body.get("url") or "").rstrip("/")
    if not base.startswith("http"):
        base = "http://" + base
    try:
        esps = _get_json(base + "/api/esp/")
        items = _get_json(base + "/api/items")
    except Exception as e:
        return jsonify({"error": f"Spotlight nicht erreichbar: {e}"}), 502
    if not esps:
        return jsonify({"error": "Kein ESP in Spotlight gefunden"}), 400
    e = esps[0]
    geo = {"rows": int(e["rows"]), "cols": int(e["cols"]), "start_top": e["start_top"],
           "start_left": e["start_left"], "serpentine": e["serpentine_direction"]}
    upd = dict(geo)
    if not get_settings().get("wled_ip"):
        upd["wled_ip"] = e["esp_ip"]
    save_settings(upd)
    s = get_settings()
    known = {r["name"].strip().lower() for r in db().execute("SELECT name FROM parts")}
    added, skipped = 0, 0
    for it in items:
        name = (it.get("name") or "").strip()
        if not name or name.lower() in known:
            skipped += 1
            continue
        try:
            pos = json.loads(it.get("position") or "[]")
        except Exception:
            pos = []
        cells = []
        for n in pos:
            rc = grid.number_to_cell(int(n), s)
            if rc:
                cells.append(list(rc))
        try:
            tags = json.loads(it.get("tags") or "[]")
        except Exception:
            tags = []
        image = it.get("image") or ""
        if image:
            src = image if image.startswith("http") else base + "/" + image.lstrip("/")
            try:
                with urllib.request.urlopen(src, timeout=10) as r:
                    raw = r.read()
                image = _save_image_bytes(raw, os.path.splitext(urllib.parse.urlparse(src).path)[1] or ".jpg")
            except Exception:
                image = src
        links = [it["link"]] if it.get("link") else []
        data = clean_part({"name": name, "category": tags[0] if tags else "", "qty": it.get("quantity"),
                           "links": links, "image": image, "cells": cells, "fields": {}})
        data["created"] = data["updated"] = time.time()
        with _db_lock:
            db().execute(f"INSERT INTO parts({','.join(data)}) VALUES({','.join('?' * len(data))})", list(data.values()))
            db().commit()
        known.add(name.lower())
        added += 1
    return jsonify({"ok": True, "added": added, "skipped": skipped, "geometry": geo})


# ---------------------------------------------------------------- Start
if __name__ == "__main__":
    init_db()
    threading.Thread(target=wled.watch, daemon=True).start()
    from waitress import serve
    port = int(os.environ.get("PORT", "5050"))
    print(f"Smart-Regal {VERSION} läuft auf Port {port}")
    serve(app, host="0.0.0.0", port=port, threads=8)
