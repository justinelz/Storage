"""Raster-Logik: (Reihe, Spalte) -> LED-Index.

Die Umrechnung ist 1:1 von Spotlight Storage übernommen (gen_grid.js + app.py
position_optimization), weil das bei Justins Regal nachweislich richtig leuchtet.
Reihe 0 = oben, Spalte 0 = links.
"""


def _norm(cfg):
    sx = str(cfg.get("start_left", "Left")).lower()
    sy = str(cfg.get("start_top", "Top")).lower()
    ser = str(cfg.get("serpentine", "Vertical")).lower()
    if sx == "1":
        sx = "right"
    if ser == "1":
        ser = "vertical"
    return sx, sy, ser


def cell_number(row, col, cfg):
    """Fachnummer wie in Spotlights Oberfläche (1-basiert)."""
    rows, cols = int(cfg["rows"]), int(cfg["cols"])
    sx, sy, ser = _norm(cfg)
    if sx == "right":
        col = cols - col
    if sy == "bottom":
        row = rows - row
    if ser == "horizontal":
        row = row + 1 if sy != "bottom" else row
        col = col - 1 if sx != "left" else col
        if row % 2 == 0:
            return row * cols - (cols - (cols - col))
        return row * cols - (cols - col) + 1
    col = col + 1 if sx != "right" else col
    row = row - 1 if sy != "top" else row
    if col % 2 == 0:
        return col * rows - (rows - (rows - row))
    return col * rows - (rows - row) + 1


def led_from_number(pos, cfg):
    """Spotlight-Fachnummer -> LED-Index, wie Spotlight ihn an WLED schickt."""
    rows, cols = int(cfg["rows"]), int(cfg["cols"])
    sx, sy, ser = _norm(cfg)
    i = pos - 1
    if ser == "horizontal":
        row = i // cols
        col = i % cols if row % 2 == 0 else cols - 1 - (i % cols)
    else:
        col = i // rows
        row = i % rows if col % 2 == 0 else rows - 1 - (i % rows)
    if sx == "right":
        col = cols - 1 - col
    if sy == "bottom":
        row = rows - 1 - row
    if row % 2 == 0:
        return row * cols + col
    return row * cols + (cols - 1 - col)


def led_index(row, col, cfg):
    """LED-Index, den WLED erwartet.

    Standard ("xy"): WLED ist als 2D-Matrix angelegt und kümmert sich selbst um die
    Verkabelung (Schlangenlinie usw.). Dann zählt WLED einfach zeilenweise:
    Index = Reihe * Spalten + Spalte.
    "spotlight": exakt Spotlights alte Umrechnung (nur falls WLED kein 2D nutzt).
    """
    if str(cfg.get("led_mapping", "xy")) == "spotlight":
        return led_from_number(cell_number(row, col, cfg), cfg)
    return int(row) * int(cfg["cols"]) + int(col)


def number_to_cell(n, cfg):
    """Spotlight-Fachnummer -> (Reihe, Spalte). Für den Import."""
    rows, cols = int(cfg["rows"]), int(cfg["cols"])
    for r in range(rows):
        for c in range(cols):
            if cell_number(r, c, cfg) == n:
                return r, c
    return None
