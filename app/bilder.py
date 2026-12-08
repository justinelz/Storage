"""Bilder für die 16×18-Matrix: Uhr-Ziffern und Meldungen.

Alles wird als {(Reihe, Spalte): 'RRGGBB'} geliefert, Reihe 0 = oben, Spalte 0 = links.
Reihe 8 und 17 sind die großen Fächer, die Uhr lässt sie frei.
"""
import math

ROWS, COLS = 18, 16
DARK = "010101"                          # fast schwarz: deckt die Animation ab (ganz schwarz wäre durchsichtig)

#        oben, oben links, oben rechts, Mitte, unten links, unten rechts, unten
SEGS = {0: "1110111", 1: "0010010", 2: "1011101", 3: "1011011", 4: "0111010",
        5: "1101011", 6: "1101111", 7: "1010010", 8: "1111111", 9: "1111011"}

# Breite, Höhe, Strichstärke, Positionen (Reihe, Spalte) der vier Ziffern
LAYOUTS = {
    "gross": (6, 8, 2, [(0, 1), (0, 9), (9, 1), (9, 9)]),
    "schlank": (5, 7, 1, [(1, 2), (1, 9), (9, 2), (9, 9)]),
    "klein": (3, 5, 1, [(2, 0), (2, 4), (2, 9), (2, 13)]),
}
STYLES = ("overlay", "rand", "dimm", "schwarz")


def digit(n, w, h, t):
    """Ziffer als Menge von (Reihe, Spalte)."""
    mid = (h - t) // 2
    bars = [(0, t, 0, w), (0, mid + t, 0, t), (0, mid + t, w - t, w), (mid, mid + t, 0, w),
            (mid, h, 0, t), (mid, h, w - t, w), (h - t, h, 0, w)]
    return {(r, c) for on, (r0, r1, c0, c1) in zip(SEGS[n], bars) if on == "1"
            for r in range(r0, r1) for c in range(c0, c1)}


def clock(hour, minute, layout="gross", style="rand", color="FFFFFF"):
    w, h, t, places = LAYOUTS.get(layout, LAYOUTS["gross"])
    on = {(r + r0, c + c0) for n, (r0, c0) in zip((hour // 10, hour % 10, minute // 10, minute % 10), places)
          for r, c in digit(n, w, h, t)}
    out = {}
    if style == "schwarz":
        out = {(r, c): DARK for r in range(ROWS) for c in range(COLS)}
    elif style == "rand":
        out = {(r + a, c + b): DARK for r, c in on for a in (-1, 0, 1) for b in (-1, 0, 1)
               if 0 <= r + a < ROWS and 0 <= c + b < COLS}
    out.update({x: color for x in on})
    return out


def _washer(angle):
    """Waschmaschine mit drehender Trommel."""
    px = {(r, c): "5A5A60" for r in range(1, 17) for c in range(2, 14)}
    px.update({(2, c): "FFB000" for c in (3, 4)})
    px.update({(2, c): "00A0FF" for c in (10, 11, 12)})
    for r in range(4, 16):
        for c in range(2, 14):
            dy, dx = r - 9.5, c - 7.5
            d = math.hypot(dx, dy)
            if d < 4.4:
                turn = (math.degrees(math.atan2(dy, dx)) - angle) % 360
                px[r, c] = "FF2080" if turn < 50 else "FFC000" if 120 <= turn < 170 else "0060FF" if turn < 220 else "001840"
            elif d < 5.4:
                px[r, c] = "C0C0C8"
    return px


def _check(color):
    """Grüner Haken."""
    line = [(9, 2), (10, 3), (11, 4), (12, 5), (11, 6), (10, 7), (9, 8), (8, 9), (7, 10), (6, 11), (5, 12)]
    return {(r + k, c): color for r, c in line for k in (0, 1, 2)}


def alert(name):
    """→ (Bildfolge, Sekunden pro Bild) oder None."""
    if name == "waschmaschine":
        return [_washer(a) for a in range(0, 720, 45)] + [_check("00FF40"), _check("004010")] * 4, 0.35
    if name == "ok":
        return [_check("00FF40"), _check("004010")], 0.5
    return None


ALERTS = {"waschmaschine": "Waschmaschine", "ok": "Grüner Haken"}
