"""Bilder für die 16×18-Matrix: Uhr-Ziffern und Meldungen.

Alles wird als {(Reihe, Spalte): 'RRGGBB'} geliefert, Reihe 0 = oben, Spalte 0 = links.
Reihe 8 und 17 sind die großen Fächer, die Uhr lässt sie frei.
"""
import math

ROWS, COLS = 18, 16
DARK = "010101"                          # fast schwarz: deckt die Animation ab (ganz schwarz wäre durchsichtig)

# Ziffern von Hand gezeichnet. Die Fächer sind breiter als hoch, deshalb sind die Ziffern schmal und hoch.
GROSS = """
.####. ..##.. .####. .####. ##..## ###### .####. ###### .####. .####.
##..## .###.. ##..## ##..## ##..## ##.... ##..## ....## ##..## ##..##
##..## ..##.. ....## ....## ##..## ##.... ##.... ....## ##..## ##..##
##..## ..##.. ...##. ..###. ##..## #####. #####. ...##. .####. ##..##
##..## ..##.. ..##.. ....## ###### ....## ##..## ...##. ##..## .#####
##..## ..##.. .##... ....## ....## ....## ##..## ..##.. ##..## ....##
##..## ..##.. ##.... ##..## ....## ##..## ##..## ..##.. ##..## ##..##
.####. .####. ###### .####. ....## .####. .####. ..##.. .####. .####.
"""
SCHLANK = """
#### ..#. #### #### #..# #### #### #### #### ####
#..# .##. ...# ...# #..# #... #... ...# #..# #..#
#..# ..#. ...# ...# #..# #... #... ...# #..# #..#
#..# ..#. ...# .### #..# #### #### ..#. #### #..#
#..# ..#. #### ...# #### ...# #..# ..#. #..# ####
#..# ..#. #... ...# ...# ...# #..# .#.. #..# ...#
#..# ..#. #... ...# ...# ...# #..# .#.. #..# ...#
#### .### #### #### ...# #### #### .#.. #### ####
"""
KLEIN = """
### .#. ### ### #.# ### ### ### ### ###
#.# ##. ..# ..# #.# #.. #.. ..# #.# #.#
#.# .#. ### .## ### ### ### .#. ### ###
#.# .#. #.. ..# ..# ..# #.# .#. #.# ..#
### ### ### ### ..# ### ### .#. ### ###
"""


def _font(text):
    """Zeichnung → zehn Mengen von (Reihe, Spalte)"""
    rows = [line.split() for line in text.split("\n") if line]
    return [{(r, c) for r, row in enumerate(rows) for c, x in enumerate(row[n]) if x == "#"} for n in range(10)]


# Ziffern und Positionen (Reihe, Spalte) der vier Stellen
LAYOUTS = {
    "gross": (_font(GROSS), [(0, 1), (0, 9), (9, 1), (9, 9)]),
    "schlank": (_font(SCHLANK), [(0, 3), (0, 9), (9, 3), (9, 9)]),
    "klein": (_font(KLEIN), [(2, 0), (2, 4), (2, 9), (2, 13)]),
}


def clock(hour, minute, layout="gross", style="rand", color="FFFFFF", color2=""):
    """style: overlay = nur Ziffern, rand = mit dunklem Rand, stanz = dunkle Ziffern, dimm (dimmt WLED), schwarz"""
    font, places = LAYOUTS.get(layout, LAYOUTS["gross"])
    cols = [color, color, color2 or color, color2 or color]
    if style == "stanz":
        cols = [DARK] * 4
    on = {(r + r0, c + c0): col for n, (r0, c0), col in zip((hour // 10, hour % 10, minute // 10, minute % 10), places, cols)
          for r, c in font[n]}
    out = {}
    if style == "schwarz":
        out = {(r, c): DARK for r in range(ROWS) for c in range(COLS)}
    elif style == "rand":
        out = {(r + a, c + b): DARK for r, c in on for a, b in ((-1, 0), (1, 0), (0, -1), (0, 1))
               if 0 <= r + a < ROWS and 0 <= c + b < COLS}
    return {**out, **on}


def drain(left, total=1):
    """Timer: Die Fächer gehen von oben nach unten aus, übrig bleibt die Animation. left/total = Restanteil."""
    gone = round(ROWS * COLS * (1 - max(0, min(1, left / total))))
    return {(i // COLS, i % COLS): DARK for i in range(gone)}


def sunrise(p):
    """Sonnenaufgang, p = 0 … 1 → (Bild, Helligkeit 1–255)"""
    mix = lambda a, b, t: [x + (y - x) * max(0, min(1, t)) for x, y in zip(a, b)]
    low = mix((150, 10, 0), (255, 150, 40), p * 1.2)            # Horizont: tiefrot → warmes Gelb
    high = mix((25, 0, 30), (255, 130, 50), p * 1.6 - 0.6)      # oben: Nacht → Morgen
    sun, sy = mix((255, 50, 0), (255, 215, 130), p), 20 - 13 * p
    pic = {}
    for r in range(ROWS):
        sky = mix(high, low, r / (ROWS - 1))
        for c in range(COLS):
            d = math.hypot((c - 7.5) * 1.25, r - sy)            # Fächer sind breiter als hoch
            col = mix(sun, sky, (d - 4) / 2.5)
            pic[r, c] = "".join(f"{int(v):02X}" for v in col)
    return pic, max(1, round(255 * p ** 1.8))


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
    if name == "timer":
        ring = lambda k, a, b: {(r, c): (a if (min(r, c, ROWS - 1 - r, COLS - 1 - c) + k) % 4 < 2 else b) for r in range(ROWS) for c in range(COLS)}
        return [ring(k, "FF3000", "301000") for k in (3, 2, 1, 0)], 0.3
    if name == "ok":
        return [_check("00FF40"), _check("004010")], 0.5
    return None


ALERTS = {"waschmaschine": "Waschmaschine", "timer": "Timer fertig", "ok": "Grüner Haken"}


# ---------------------------------------------------------------- Lauftext
# 5×7-Schrift, nur Großbuchstaben (das Regal hat 16 Spalten, da zählt jede). Umlaute dabei, die kann WLEDs eigene Schrift nicht.
_GLYPHS = """
A .###. #...# #...# ##### #...# #...# #...#
B ####. #...# #...# ####. #...# #...# ####.
C .###. #...# #.... #.... #.... #...# .###.
D ####. #...# #...# #...# #...# #...# ####.
E ##### #.... #.... ####. #.... #.... #####
F ##### #.... #.... ####. #.... #.... #....
G .###. #...# #.... #.### #...# #...# .####
H #...# #...# #...# ##### #...# #...# #...#
I ### .#. .#. .#. .#. .#. ###
J ..### ...#. ...#. ...#. ...#. #..#. .##..
K #...# #..#. #.#.. ##... #.#.. #..#. #...#
L #.... #.... #.... #.... #.... #.... #####
M #...# ##.## #.#.# #.#.# #...# #...# #...#
N #...# ##..# #.#.# #..## #...# #...# #...#
O .###. #...# #...# #...# #...# #...# .###.
P ####. #...# #...# ####. #.... #.... #....
Q .###. #...# #...# #...# #.#.# #..#. .##.#
R ####. #...# #...# ####. #.#.. #..#. #...#
S .#### #.... #.... .###. ....# ....# ####.
T ##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..
U #...# #...# #...# #...# #...# #...# .###.
V #...# #...# #...# #...# #...# .#.#. ..#..
W #...# #...# #...# #.#.# #.#.# #.#.# .#.#.
X #...# #...# .#.#. ..#.. .#.#. #...# #...#
Y #...# #...# .#.#. ..#.. ..#.. ..#.. ..#..
Z ##### ....# ...#. ..#.. .#... #.... #####
Ä #...# .###. #...# ##### #...# #...# #...#
Ö #...# .###. #...# #...# #...# #...# .###.
Ü #...# ..... #...# #...# #...# #...# .###.
ß .##.. #..#. #.#.. #..#. #...# #...# #.##.
0 .###. #...# #..## #.#.# ##..# #...# .###.
1 ..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.
2 .###. #...# ....# ...#. ..#.. .#... #####
3 ####. ....# ....# .###. ....# ....# ####.
4 ...#. ..##. .#.#. #..#. ##### ...#. ...#.
5 ##### #.... ####. ....# ....# #...# .###.
6 .###. #.... #.... ####. #...# #...# .###.
7 ##### ....# ...#. ..#.. .#... .#... .#...
8 .###. #...# #...# .###. #...# #...# .###.
9 .###. #...# #...# .####. ....# ....# .###.
. . . . . . . #
, .. .. .. .. .. .# #.
! # # # # # . #
? .###. #...# ....# ...#. ..#.. ..... ..#..
: . # # . # # .
- .... .... .... #### .... .... ....
+ ..... ..#.. ..#.. ##### ..#.. ..#.. .....
/ ....# ...#. ...#. ..#.. .#... .#... #....
' # # . . . . .
° .#. #.# .#. ... ... ... ...
% ##..# ##.#. ...#. ..#.. .#... .#.## #..##
"""
FONT = {}
for _line in _GLYPHS.strip("\n").split("\n"):
    _ch, *_rows = _line.split(" ")
    FONT[_ch] = [r[:len(_rows[0])] for r in _rows]
FONT[" "] = ["..."] * 7


def text_columns(text):
    """Text → Liste von Spalten, jede Spalte = Menge der Reihen (0–6), die leuchten."""
    cols = []
    for ch in text.upper():
        g = FONT.get(ch) or FONT["?"]
        cols += [{r for r in range(7) if g[r][x] == "#"} for x in range(len(g[0]))] + [set()]
    return cols


def ticker(text, color="FFFFFF"):
    """Lauftext von rechts nach links, gleich in der oberen und unteren Hälfte → (Bildfolge, Spalten pro Durchlauf)."""
    cols = [set()] * COLS + text_columns(text) + [set()] * 2
    frames = []
    for start in range(len(cols) - COLS + 1):
        pic = {(r, c): DARK for r in range(ROWS) for c in range(COLS)}
        for c in range(COLS):
            for r in cols[start + c]:
                pic[r + 1, c] = pic[r + 10, c] = color
        frames.append(pic)
    return frames
