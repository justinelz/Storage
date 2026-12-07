"""WLED-Steuerung mit automatischer Rückkehr zur Deko-Animation.

Ablauf beim Leuchten:
  1. Beim ersten Leuchten wird gemerkt, was WLED gerade macht (falls kein Preset eingestellt).
  2. Segment auf "Solid" + Hintergrundfarbe, gewünschte LEDs einzeln setzen.
  3. Nach X Sekunden: Preset (z. B. 1) wieder aktivieren oder den gemerkten Zustand zurückspielen.
Weitere Leucht-Befehle während der Wartezeit verlängern nur den Timer.
"""
import json
import threading
import urllib.request

TIMEOUT = 3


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


class Wled:
    def __init__(self, get_settings):
        self.get_settings = get_settings
        self.lock = threading.Lock()
        self.timer = None
        self.active = False
        self.snapshot = None
        self.last_error = None

    # ---------- Hilfen ----------
    def _ip(self):
        return (self.get_settings().get("wled_ip") or "").strip()

    def info(self):
        ip = self._ip()
        if not ip:
            raise RuntimeError("Keine WLED-IP eingestellt")
        return _req(ip, "/json/info")

    def presets(self):
        ip = self._ip()
        try:
            data = _req(ip, "/presets.json")
        except Exception:
            return []
        out = []
        for k, v in data.items():
            if k != "0" and isinstance(v, dict):
                out.append({"id": int(k), "name": v.get("n") or f"Preset {k}"})
        return sorted(out, key=lambda x: x["id"])

    # ---------- Leuchten ----------
    def show(self, pixels, seconds=None, background=None, total=None):
        """pixels: Liste von (led_index, 'RRGGBB'). seconds=0 -> bleibt an bis off()."""
        s = self.get_settings()
        ip = self._ip()
        if not ip:
            raise RuntimeError("Keine WLED-IP eingestellt")
        if seconds is None:
            seconds = float(s.get("locate_seconds", 10))
        bg = background or s.get("background_color", "000000")
        with self.lock:
            if not self.active:
                self.snapshot = None
                if not s.get("return_preset"):
                    try:
                        self.snapshot = _req(ip, "/json/state")
                    except Exception as e:
                        self.last_error = str(e)
            bgh = str(bg).lstrip("#").upper()
            # Erst alle LEDs auf Hintergrund (sonst bleiben vorher gesetzte Fächer an), dann die gewünschten
            ind = [0, int(total), bgh] if total else []
            for led, color in pixels:
                ind += [int(led), str(color).lstrip("#").upper()]
            seg = {"id": 0, "fx": 0, "col": [hex_rgb(bg), [0, 0, 0], [0, 0, 0]], "i": ind}
            payload = {"on": True, "seg": seg, "transition": 0}
            if s.get("locate_brightness"):
                payload["bri"] = int(s["locate_brightness"])
            _req(ip, "/json/state", payload)
            self.active = True
            if self.timer:
                self.timer.cancel()
                self.timer = None
            if seconds and seconds > 0:
                self.timer = threading.Timer(seconds, self.restore)
                self.timer.daemon = True
                self.timer.start()

    def restore(self):
        """Zurück zur Deko (Preset oder gemerkter Zustand)."""
        s = self.get_settings()
        ip = self._ip()
        with self.lock:
            if self.timer:
                self.timer.cancel()
                self.timer = None
            try:
                preset = s.get("return_preset")
                if preset:
                    _req(ip, "/json/state", {"ps": int(preset)})
                elif self.snapshot:
                    snap = self.snapshot
                    if snap.get("ps", -1) and int(snap.get("ps", -1)) > 0:
                        _req(ip, "/json/state", {"ps": int(snap["ps"])})
                    else:
                        body = {k: snap[k] for k in ("on", "bri", "transition", "seg") if k in snap}
                        _req(ip, "/json/state", body)
                else:
                    _req(ip, "/json/state", {"on": False})
                self.last_error = None
            except Exception as e:
                self.last_error = str(e)
            self.active = False
            self.snapshot = None

    def status(self):
        return {"active": self.active, "error": self.last_error}
