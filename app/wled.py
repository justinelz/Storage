"""WLED-Steuerung: Fächer leuchten, Meldungen, Uhr – und danach zurück zu dem, was vorher war.

Ablauf beim Leuchten:
  1. Beim ersten Leuchten wird gemerkt, was WLED gerade macht (Animation, Helligkeit, an oder aus).
  2. Segment 0 auf "Solid", gewünschte LEDs einzeln setzen, alle anderen Segmente weg.
  3. Nach X Sekunden wird der gemerkte Zustand zurückgespielt. War das Regal aus, geht es wieder aus.
Weitere Leucht-Befehle während der Wartezeit verlängern nur den Timer.

Die Uhr ist ein eigenes WLED-Segment über der Animation (Mischmodus "Stencil": Schwarz ist durchsichtig,
gibt es ab WLED 16). Ein Wächter schaut alle 2 s nach, ob sie noch stimmt. Solange sie da ist, hat WLED
mehrere Segmente. Home Assistant schaltet dann nur noch Segment 0. Der Wächter macht daraus ein echtes
Aus und nimmt die Uhr weg, damit danach auch das Einschalten wieder normal geht.
"""
import json
import math
import os
import threading
import time
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

import bilder

TIMEOUT = 3
CLOCK, DIM = "regal-uhr", "regal-dimmer"
SETTLE = 0.25                               # WLED braucht ein Bild, bis ein Segment-Reset durch ist
TZ = ZoneInfo(os.environ.get("TZ") or "Europe/Berlin")


def _req(ip, path, body=None):
    url = f"http://{ip}{path}"
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method="POST" if body is not None else "GET",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        raw = r.read()
    return json.loads(raw or b"{}")


def hex_rgb(h):
    h = str(h or "000000").lstrip("#")
    if len(h) != 6:
        h = "000000"
    return [int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)]


def runs(pixels):
    """[(LED, Farbe)] → WLED-Liste für „i“, gleiche Nachbarn zusammengefasst: [0, 12, 'FF0000', …]"""
    out, px = [], sorted((int(i), str(c).lstrip("#").upper()) for i, c in pixels)
    k = 0
    while k < len(px):
        j = k + 1
        while j < len(px) and px[j][1] == px[k][1] and px[j][0] == px[j - 1][0] + 1:
            j += 1
        out += [px[k][0], px[j - 1][0] + 1, px[k][1]] if j - k > 1 else [px[k][0], px[k][1]]
        k = j
    return out


def own(seg):
    return seg.get("n") in (CLOCK, DIM)


class Wled:
    def __init__(self, get_settings, led_index, backup):
        self.get_settings = get_settings
        self.led_index = led_index                  # (Reihe, Spalte, Einstellungen) -> LED-Nummer
        self.backup = backup                        # Datei: gemerkter Zustand, falls der Container mittendrin neu startet
        self.lock = threading.RLock()
        self.timer = None
        self.active = False
        self.snapshot = None
        self.gen = 0                                # zählt Leucht-Befehle, damit alte Timer und Meldungen nichts mehr anrichten
        self.last_error = None
        self.drawn = None                           # was die Uhr gerade zeigt
        self.wake = threading.Event()
        self.frame = None                           # letztes Spielbild, damit nur Änderungen gesendet werden
        self.sunrise_gen = None
        self.hold_gen = None
        self.timer_file = os.path.join(os.path.dirname(backup), "timer.json")
        try:
            with open(self.timer_file) as f:
                self.countdown = json.load(f)       # {"end": Zeitpunkt, "total": Sekunden, "was_off": war das Regal aus?}
        except (OSError, ValueError):
            self.countdown = None

    # ---------- Hilfen ----------
    def _ip(self):
        ip = (self.get_settings().get("wled_ip") or "").strip()
        if not ip:
            raise RuntimeError("Keine WLED-IP eingestellt")
        return ip

    def _state(self, body=None):
        return _req(self._ip(), "/json/state", body)

    def info(self):
        return _req(self._ip(), "/json/info")

    def presets(self):
        try:
            data = _req(self._ip(), "/presets.json")
        except Exception:
            return []
        out = []
        for k, v in data.items():
            if k != "0" and isinstance(v, dict) and v:
                out.append({"id": int(k), "name": v.get("n") or f"Preset {k}"})
        return sorted(out, key=lambda x: x["id"])

    # ---------- Leuchten ----------
    def show(self, pixels, seconds=None, total=None, _gen=None, bri=None, holdable=False):
        """pixels: Liste von (led_index, 'RRGGBB'). seconds=0 -> bleibt an bis restore()."""
        s = self.get_settings()
        if seconds is None:
            seconds = float(s.get("locate_seconds", 10))
        bg = str(s.get("background_color", "000000")).lstrip("#").upper()
        with self.lock:
            if _gen is not None and _gen != self.gen:
                return False                        # Meldung wurde inzwischen von etwas anderem abgelöst
            if _gen is None:
                self.gen += 1
            if holdable:
                self.hold_gen = self.gen
            others, first = [], not self.active
            if first:
                snap = self._state()
                others = [x["id"] for x in snap.get("seg", []) if x.get("id")]
                snap["seg"] = [x for x in snap.get("seg", []) if not own(x)]
                self._remember(snap)
                self.active, self.drawn = True, None
            # Erst alle LEDs auf Hintergrund (sonst bleiben vorher gesetzte Fächer an), dann die gewünschten
            ind = ([0, int(total), bg] if total else []) + runs(pixels)
            seg = {"id": 0, "on": True, "bri": 255, "fx": 0, "bm": 0, "col": [hex_rgb(bg), [0, 0, 0], [0, 0, 0]]}
            payload = {"on": True, "tt": 0, "seg": [{**seg, "i": ind}] + [{"id": i, "stop": 0} for i in others]}
            if bri or s.get("locate_brightness"):
                payload["bri"] = int(bri or s["locate_brightness"])
            self._stop_timer()
            try:
                if first:
                    # Effektwechsel (Deko → Solid) setzt das Segment in WLED zurück, und zwar erst beim nächsten Bild.
                    # Kämen die Einzel-LEDs im selben Befehl, würden sie oft gleich wieder schwarz: Regal dunkel, kein Fach.
                    self._state({**payload, "seg": [{**seg, "frz": False}] + payload["seg"][1:]})
                    time.sleep(SETTLE)
                    payload["seg"] = payload["seg"][:1]
                self._state(payload)
            finally:
                # Auch nach einem Fehler: WLED kann den Befehl trotzdem bekommen haben
                if seconds and seconds > 0:
                    self._start_timer(seconds)
            return True

    def hold(self, seconds):
        with self.lock:
            ok = self.active and self.gen == self.hold_gen
            if ok:
                self._stop_timer()
                self._start_timer(max(1, min(3600, seconds)))
            return {"ok": ok, "busy": self.active and not ok}

    def _remember(self, snap):
        self.snapshot = snap
        try:
            if snap is None:
                if os.path.exists(self.backup):
                    os.remove(self.backup)
            else:
                with open(self.backup, "w") as f:
                    json.dump(snap, f)
        except OSError:
            pass

    def _stop_timer(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None

    def _start_timer(self, seconds):
        self.timer = threading.Timer(seconds, self.restore, kwargs={"_gen": self.gen})
        self.timer.daemon = True
        self.timer.start()

    def restore(self, _gen=None):
        """Zurück zu dem, was vor dem Leuchten lief."""
        with self.lock:
            if _gen is not None and _gen != self.gen:
                return
            self.gen += 1
            self._stop_timer()
            if not self.active:
                return
            try:
                # Wurde das Regal inzwischen ausgeschaltet (z. B. über Home Assistant), bleibt es aus
                on = bool(self.snapshot.get("on")) and bool(self._state().get("on"))
                self._state(self._back(self.snapshot, on))
                self.last_error = None
            except Exception as e:
                self.last_error = str(e)
                self._start_timer(15)               # WLED gerade weg: Zustand behalten, gleich nochmal
                return
            self.active = False
            self._remember(None)
        self.wake.set()

    def _back(self, snap, on):
        segs = [{k: v for k, v in x.items() if k not in ("len", "lc")} for x in snap.get("seg", [])]
        # Einzel-LEDs von früher lassen sich nicht zurückholen, dann lieber die Standard-Deko
        lost = not segs or (segs[0].get("frz") and segs[0].get("fx") == 0)
        preset = self.get_settings().get("return_preset")
        if on and int(snap.get("pl", -1)) > 0:
            return {"on": True, "ps": int(snap["pl"])}
        if on and lost and preset:
            return {"on": True, "ps": int(preset)}
        if lost:
            return {"on": False}
        body = {"on": on, "bri": snap.get("bri", 128), "seg": segs}
        if not on:
            body["tt"] = 0                          # sonst blitzt die Animation beim Ausgehen kurz auf
        if int(snap.get("ps", -1)) > 0:
            body["pd"] = int(snap["ps"])            # WLED (und Home Assistant) zeigen das Preset weiter als aktiv
        return body

    # ---------- Meldung ----------
    def play(self, frames, step, seconds):
        """Bildfolge abspielen, danach zurück. Läuft im Hintergrund, jedes Leuchten bricht sie ab."""
        s = self.get_settings()
        total = int(s["rows"]) * int(s["cols"])
        pics = [self._pixels(f, s) for f in frames]
        self.show(pics[0], seconds, total)
        with self.lock:
            gen = self.gen

        def run():
            end, k = time.monotonic() + seconds, 1
            while time.monotonic() < end:
                time.sleep(step)
                try:
                    # Jedes Bild stellt den Timer neu, das letzte lässt ihn kurz danach auslösen
                    if not self.show(pics[k % len(pics)], max(1, end - time.monotonic()), total, _gen=gen):
                        return
                except Exception as e:
                    self.last_error = str(e)
                k += 1
        threading.Thread(target=run, daemon=True).start()

    def _pixels(self, pic, s):
        rows, cols = int(s["rows"]), int(s["cols"])
        return [(self.led_index(r, c, s), col) for (r, c), col in pic.items() if r < rows and c < cols]

    # ---------- Spiele ----------
    def game(self, pixels, gen=None):
        """Ein Bild vom Handy. gen=None startet, sonst muss es die Nummer vom Start sein. Ohne Nachschub nach 10 s zurück."""
        s = self.get_settings()
        pixels = dict(pixels)
        with self.lock:
            if gen is None:
                self.show(pixels.items(), 10, int(s["rows"]) * int(s["cols"]))
            elif gen != self.gen or not self.active:
                return None                         # Suche, Meldung oder Timer hat das Regal übernommen
            else:
                diff = [(i, c) for i, c in pixels.items() if self.frame.get(i) != c]
                self._stop_timer()
                self._start_timer(10)
                if diff:
                    self._state({"seg": [{"id": 0, "i": runs(diff)}]})
            self.frame = pixels
            return self.gen

    # ---------- Timer ----------
    def _save_countdown(self, c):
        self.countdown = c
        try:
            if c:
                with open(self.timer_file, "w") as f:
                    json.dump(c, f)
            elif os.path.exists(self.timer_file):
                os.remove(self.timer_file)
        except OSError:
            pass

    def start_timer(self, seconds):
        seconds = max(5, min(24 * 3600, int(seconds)))
        with self.lock:
            was_off = self.countdown["was_off"] if self.countdown else not self.deko()["on"]
            self.restore()
            if self.active:
                raise RuntimeError(self.last_error or "WLED antwortet nicht")
            if was_off:
                self._state({"on": True})
            self._save_countdown({"end": time.time() + seconds, "total": seconds, "was_off": was_off})
        self.wake.set()

    def _off_again(self, c):
        """Regal war vor dem Timer aus: wieder aus (oder vormerken, falls gerade etwas leuchtet)."""
        if not c["was_off"]:
            return
        if self.active and self.snapshot:
            self._remember({**self.snapshot, "on": False})
        else:
            st = self._state()
            self._state({"on": False, "tt": 0, "seg": [{"id": x["id"], "stop": 0} for x in st.get("seg", []) if own(x)]})
            self.drawn = None

    def stop_timer(self):
        with self.lock:
            c = self.countdown
            self._save_countdown(None)
            if c:
                self._off_again(c)
        self.wake.set()

    def _ring(self):
        with self.lock:
            c = self.countdown
            if not c:
                return
            self._save_countdown(None)
            if time.time() - c["end"] > 300:        # Pi war lange aus: nicht mehr klingeln
                self._off_again(c)
                return
            self._off_again(c)
            self.play(*bilder.alert("timer"), seconds=20)

    # ---------- Sonnenaufgang ----------
    def start_sunrise(self, seconds, hold):
        """Langsam hell werden, danach hold Sekunden so bleiben, dann zurück. Ausschalten beendet ihn."""
        s = self.get_settings()
        total = int(s["rows"]) * int(s["cols"])
        step = max(0.5, min(5, seconds / 120))
        pic, bri = bilder.sunrise(0)
        with self.lock:
            self.show(self._pixels(pic, s), seconds + hold, total, bri=bri)
            gen = self.sunrise_gen = self.gen

        def run():
            t0 = time.monotonic()
            while (t := time.monotonic() - t0) < seconds + hold:
                time.sleep(step if t < seconds else 5)
                t = time.monotonic() - t0
                try:
                    with self.lock:
                        if gen != self.gen:
                            return
                        if not self._state().get("on"):
                            self.restore()
                            return
                        if t < seconds + step * 2:
                            pic, bri = bilder.sunrise(min(1, t / seconds))
                            self.show(self._pixels(pic, s), max(1, seconds + hold - t), total, _gen=gen, bri=bri)
                except Exception as e:
                    self.last_error = str(e)
        threading.Thread(target=run, daemon=True).start()

    # ---------- Deko ----------
    def deko(self):
        with self.lock:
            st = self.snapshot if self.active and self.snapshot else self._state()
        return {"on": bool(st.get("on")), "bri": st.get("bri"), "preset": st.get("ps"), "active": self.active}

    def set_deko(self, on=None, bri=None, preset=None):
        with self.lock:
            self.restore()
            if self.active:
                raise RuntimeError(self.last_error or "WLED antwortet nicht")
            body = {}
            if bri is not None:
                body.update(on=True, bri=max(1, min(255, int(bri))))
            if preset is not None:
                body.update(on=True, ps=int(preset))
            if on is not None:
                body["on"] = bool(on)
            if body:
                self._state(body)
        self.wake.set()

    def switch(self, on):
        """An/Aus von außen (Home Assistant, Wandschalter). Leuchtet gerade ein Fach, gilt das für danach:
        sonst würde ein „an“ während der Suche verloren gehen und das Regal danach wieder ausgehen."""
        with self.lock:
            if self.active and self.snapshot is not None:
                self._remember({**self.snapshot, "on": bool(on)})
                if not on:
                    self.restore()                  # Aus beendet die Suche sofort
            elif on:
                self._state({"on": True})
            else:
                st = self._state()
                self._state({"on": False, "tt": 0, "seg": [{"id": x["id"], "stop": 0} for x in st.get("seg", []) if own(x)]})
                self.drawn = None
        self.wake.set()

    # ---------- Uhr ----------
    def _clock_now(self, s):
        """Was Uhr oder Timer jetzt zeigen sollen, oder None."""
        mode = s.get("clock_mode")
        if int(s["rows"]) < bilder.ROWS or int(s["cols"]) < bilder.COLS:
            return None
        size = {"size": (int(s["rows"]), int(s["cols"])), "map": s.get("led_mapping"), "dim": None}
        if self.countdown:
            left = max(0, math.ceil(self.countdown["end"] - time.time()))
            if left < 60:                           # letzte Minute: Sekunden groß anzeigen
                return {**size, "pic": (0, left, "gross", "rand", "FFFFFF", "FF3000")}
            # Nur neu zeichnen, wenn wieder ein Fach ausgeht
            n = bilder.ROWS * bilder.COLS
            return {**size, "drain": (round(left / self.countdown["total"] * n), n)}
        if mode not in ("immer", "kurz"):
            return None
        now = datetime.now(TZ)
        if mode == "kurz" and (now.minute % max(1, int(s["clock_every"])) or now.second >= int(s["clock_seconds"])):
            return None
        hexa = lambda k: str(s.get(k) or "").lstrip("#").upper()
        return {"pic": (now.hour, now.minute, s["clock_layout"], s["clock_style"], hexa("clock_color"), hexa("clock_color2")),
                **size, "dim": round(255 * max(5, min(100, int(s["clock_dim"]))) / 100) if s["clock_style"] == "dimm" else None}

    def tick(self):
        s = self.get_settings()
        if self.countdown and time.time() >= self.countdown["end"]:
            return self._ring()
        want = self._clock_now(s)
        with self.lock:
            if self.active or (want is None and self.drawn is None and s.get("clock_mode") not in ("immer", "kurz")):
                return
            st = self._state()
            segs = st.get("seg", [])
            mine = [x for x in segs if own(x)]
            rest = [x for x in segs if not own(x)]
            gone = [{"id": x["id"], "stop": 0} for x in mine]
            main_on = bool(rest) and rest[0].get("on", True)
            if st.get("on") and mine and not main_on:
                self._state({"on": False, "tt": 0, "seg": gone + [{"id": rest[0]["id"], "on": True}]})
                self.drawn = None
                return
            if want is None or not st.get("on") or not main_on:
                if mine:
                    self._state({"seg": gone})
                self.drawn = None
                return
            if "bm" not in rest[0]:
                raise RuntimeError("Die Uhr braucht WLED 16 oder neuer")
            names = [DIM, CLOCK] if want["dim"] else [CLOCK]
            fits = [x["n"] for x in mine] == names and mine[0]["id"] > rest[-1]["id"]
            if fits and self.drawn == want and mine[-1].get("frz"):
                return
            if mine and not fits:
                self._state({"seg": gone})
                mine = []
            free = max(x["id"] for x in rest) + 1
            ids = [x["id"] for x in mine] or [free + k for k in range(len(names))]
            rows, cols = want["size"]
            base = {"start": 0, "stop": cols, "startY": 0, "stopY": rows, "grp": 1, "spc": 0, "of": 0, "on": True, "bri": 255,
                    "fx": 0, "pal": 0, "sel": False, "rev": False, "mi": False, "rY": False, "mY": False, "tp": False}
            new = []
            for i, n in zip(ids, names):
                if n == DIM:
                    new.append({**base, "id": i, "n": n, "bm": 6, "col": [[want["dim"]] * 3, [0, 0, 0], [0, 0, 0]]})
                else:
                    pic = bilder.drain(*want["drain"]) if "drain" in want else bilder.clock(*want["pic"])
                    ind = [0, rows * cols, "000000"] + runs(self._pixels(pic, s))
                    new.append({**base, "id": i, "n": n, "bm": 16, "col": [[0, 0, 0]] * 3, "i": ind})
            body = {"seg": new}
            if int(st.get("ps", -1)) > 0:
                body["pd"] = st["ps"]
            if not mine:
                # Neue Segmente werden in WLED erst beim nächsten Bild geleert – erst anlegen, dann bemalen,
                # sonst bleibt die Uhr bis zur nächsten Minute unsichtbar.
                self._state({**body, "seg": [{k: v for k, v in x.items() if k != "i"} for x in new]})
                time.sleep(SETTLE)
            self._state(body)
            self.drawn = want

    def watch(self):
        """Läuft dauerhaft im Hintergrund."""
        if os.path.exists(self.backup):             # Neustart mitten im Leuchten: erst aufräumen
            try:
                with open(self.backup) as f:
                    self.snapshot = json.load(f)
                self.active = True
                self.restore()
            except Exception as e:
                self.last_error = str(e)
                self.active = False
                self._remember(None)
        self.drawn = "?"                            # einmal nachsehen, ob noch eine alte Uhr da ist
        while True:
            try:
                self.tick()
                if not self.active:
                    self.last_error = None
            except Exception as e:
                self.last_error = str(e)
            c = self.countdown
            self.wake.wait(0.5 if c and c["end"] - time.time() < 62 else 2)
            self.wake.clear()

    def status(self):
        c = self.countdown
        return {"active": self.active, "error": self.last_error, "sunrise": self.active and self.sunrise_gen == self.gen,
                "timer": {"left": max(0, round(c["end"] - time.time())), "total": c["total"]} if c else None}
