"""Stückliste lesen und im Regal suchen.

Versteht eine Zeile pro Teil („3x 10k“, „LED rot 5 mm x2“) und Tabellen aus KiCad, EasyEDA oder Excel
(mit Komma, Semikolon oder Tabulator, mit und ohne Kopfzeile).
"""
import csv
import io
import re

import voice

HEAD = {"qty": ("qty", "quantity", "qnty", "anzahl", "menge", "stück", "stk"),
        "ref": ("designator", "reference", "references", "ref", "refs", "reference(s)", "bauteil", "referenz"),
        "name": ("value", "comment", "wert", "name", "bezeichnung", "part", "teil", "artikel"),
        "fp": ("footprint", "package", "bauform", "gehäuse")}
# Buchstabe vor der Nummer (R1, C3 …) → erlaubte Kategorien
KIND = {"R": ("Widerstand",), "C": ("Kondensator", "Elko"), "D": ("Diode", "LED"), "LED": ("LED",), "Q": ("Transistor", "MOSFET"),
        "U": ("IC", "Spannungsregler", "Dev-Board", "Modul / Sensor"), "L": ("Spule / Quarz",), "Y": ("Spule / Quarz",),
        "F": ("Sicherung",), "RV": ("Poti",), "SW": ("Taster / Schalter",), "J": ("Stecker / Buchse",)}
UNIT = r"(?:[kmµunp]?(?:ohm|ω|f|h|hz|v|a|w)|k|m|meg|µ|u|n|p|mm|kilo\w*|mega\w*|mikro\w*|nano\w*|pi[kc]o\w*|volt|ampere|watt|polig|pin)\b"
REFS = re.compile(r"^[A-Za-z]{1,4}\d+(?:\s*[-,; ]\s*[A-Za-z]{1,4}\d+)*$")
SIZE = re.compile(r"(?<!\d)(0201|0402|0603|0805|1206|1210|2512)(?!\d)")


def _free(line):
    """„3x 10k“, „4x100nF“, „10k x3“, „3 LED rot“, „LED rot, 3 Stück“ → (Menge, Text)"""
    t = re.sub(r"^\s*[-*•]\s+", "", line).strip()
    for pat in (r"^(\d{1,5})\s*(?:[x×*]|stk\.?|stück)\s+(.+)$", r"^(\d{1,5})[x×](?=\D|\d+(?:[.,]\d+)?\s?[kmµunp])(.+)$"):
        m = re.match(pat, t, re.I)
        if m:
            return int(m[1]), m[2].strip()
    m = re.match(r"^(.+?)[\s,;:]+(?:[x×*]\s*(\d{1,5})|(\d{1,5})\s*(?:[x×]|stk\.?|stück))$", t, re.I)
    if m:
        return int(m[2] or m[3]), m[1].strip()
    m = re.match(rf"^(\d{{1,4}})\s+(?!{UNIT})(?=\S*[^\W_])(.+)$", t, re.I)
    if m and not re.match(r"^0\d{3}$", m[1]):
        return int(m[1]), m[2].strip()
    return 1, t


def _row(cells, cols):
    """Tabellenzeile → Eintrag. cols = {'qty': Spalte, …} aus der Kopfzeile oder None."""
    get = lambda k: cells[cols[k]].strip() if k in cols and cols[k] < len(cells) else ""
    if cols:
        qty, ref, name, fp = get("qty"), get("ref"), get("name"), get("fp")
    else:
        rest = [c.strip() for c in cells if c.strip()]
        ref = next((c for c in rest if REFS.match(c) and not re.match(r"^(BC|BD|LM|NE|AO|SS|TIP|IRF|ESP)\d", c, re.I)), "")
        rest = [c for c in rest if c != ref]
        ints = [c for c in rest if re.match(r"^\d{1,5}$", c)]
        # Bei zwei Zahlen („100;5“) ist die letzte die Menge, die andere der Wert
        qty = ints[-1] if ints and len(rest) > 1 else ""
        if qty:
            rest.pop(len(rest) - 1 - rest[::-1].index(qty))
        name, fp = " ".join(rest), ""
    n = len(re.findall(r"[A-Za-z]+\d+", ref))
    m = re.match(r"^\d+", qty)
    return {"qty": max(1, int(m[0]) if m else n or 1), "text": name, "ref": ref, "fp": fp}


def parse(text):
    lines = [x for x in str(text).replace("\r", "").split("\n") if x.strip()][:400]
    if not lines:
        return []
    low = [c.strip().strip('"').lower() for c in re.split(r"[;,\t]", lines[0])]
    cols = {}
    for k, words in HEAD.items():
        for w in words:
            if w in low:
                cols[k] = low.index(w)
                break
    header = "name" in cols and len(cols) > 1
    sep = next((s for s in ("\t", ";") if s in lines[0]), "," if header else None)
    if header:
        rows = list(csv.reader(io.StringIO("\n".join(lines)), delimiter=sep))[1:]
        out = [_row(r, cols) for r in rows if any(c.strip() for c in r)]
    elif sep:
        out = [_row(r, {}) for r in csv.reader(io.StringIO("\n".join(lines)), delimiter=sep)]
    else:
        out = [dict(zip(("qty", "text"), _free(x)), ref="", fp="") for x in lines]
    return [x for x in out if x["text"]]


def find(item, parts):
    """→ (Treffer, genau)"""
    m = re.match(r"^[A-Za-z]+", item["ref"])
    kinds = KIND.get(m[0].upper()) if m else None
    pool = [p for p in parts if p["category"] in kinds] if kinds else parts
    text = item["text"]
    if kinds == ("Widerstand",) and re.match(r"^\d+([.,]\d+)?$", text):
        text += " Ohm"
    hits, exact = voice.search(text, pool)
    size = SIZE.search(item["fp"])
    if size and hits:
        size_of = lambda p: SIZE.search(" ".join([p["name"], *map(str, p["fields"].values())]))
        same = [p for p in hits if (s := size_of(p)) and s[1] == size[1]]
        if same:
            hits = same
        else:
            exact = False                # Wert stimmt, Bauform nicht (oder unbekannt)
    return hits, exact


def match(text, parts):
    out = []
    for it in parse(text):
        hits, exact = find(it, parts)
        hits = sorted(hits, key=lambda p: (not p["cells"], p["qty"] == 0, p["name"]))[:8]
        out.append({**it, "ids": [p["id"] for p in hits], "exact": exact})
    return out
