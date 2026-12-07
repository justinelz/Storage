"""Sprachsuche für Home Assistant (Assist).

Macht aus „Wo sind denn die Widerstände mit 10 Kiloohm?“ und „Widerstand 10kΩ 0805“
vergleichbare Wörter, sucht passende Teile und baut den Antwortsatz.
"""
import re

NUMW = {"null": 0, "eins": 1, "zwei": 2, "zwo": 2, "drei": 3, "vier": 4, "fünf": 5, "sechs": 6, "sieben": 7, "acht": 8,
        "neun": 9, "zehn": 10, "elf": 11, "zwölf": 12, "dreizehn": 13, "vierzehn": 14, "fünfzehn": 15, "sechzehn": 16,
        "siebzehn": 17, "achtzehn": 18, "neunzehn": 19, "zwanzig": 20, "dreißig": 30, "vierzig": 40, "fünfzig": 50,
        "sechzig": 60, "siebzig": 70, "achtzig": 80, "neunzig": 90}
STOP = set("""wo ist sind liegt liegen finde find ich habe haben wir such suche brauche bräuchte hab nicht zeig zeige mir uns der die das den dem des ein eine
einen einem einer mein meine meinen unsere denn eigentlich bitte mal noch im in am an von vom mit für und oder regal fach
kleinteileregal hier es da so nochmal gerade""".split())
MULT = {"p": 1, "n": 10**3, "u": 10**6}


def _number(w):
    """Zahlwort → Zahl oder None."""
    for word, f in (("tausend", 1000), ("hundert", 100)):
        if word in w:
            left, right = w.split(word, 1)
            right = re.sub(r"^und(?=.)", "", right)
            a = 1 if left in ("", "ein") else _number(left)
            b = _number(right) if right else 0
            return None if a is None or b is None or b >= f else a * f + b
    if w in NUMW:
        return NUMW[w]
    m = re.match(r"^(.+?)und(.+)$", w)
    if m:
        one, ten = 1 if m[1] == "ein" else NUMW.get(m[1], 0), NUMW.get(m[2], 0)
        if 1 <= one <= 9 and ten >= 20:
            return ten + one
    return None


def _fmt(x):
    return f"{x:.6f}".rstrip("0").rstrip(".")


def _stem(w):
    w = w.translate(str.maketrans({"ä": "a", "ö": "o", "ü": "u"})).replace("ß", "ss")
    if w.endswith("ss"):
        return w
    s = re.sub(r"(ern|en|er|e|n|s)$", "", w)
    return s if len(s) >= 3 else w


def tokens(text):
    """Text → Liste vergleichbarer Wörter. Werte sind vereinheitlicht: 4k7 = 4,7 Kiloohm = 4700 Ohm."""
    t = str(text).replace("μ", "µ").replace("Ω", "Ω")
    t = re.sub(r"(?<=\d)\s*M(?=\s*(?:Ω|[Oo]hm)|\s|$)", "meg ", t)      # 1M = Mega, bevor alles klein wird
    t = re.sub(r"(?<=\d)M(?=\d)", "meg", t)
    t = t.lower()
    t = re.sub(r"\bein(?=\s+(?:kilo|mega|mikro|nano|pi[kc]o|ohm|volt|ampere|watt))", "1", t)
    t = " ".join(str(n) if (n := _number(w)) is not None else w for w in t.split())
    t = re.sub(r"(\d)\s*komma\s*(\d)", r"\1.\2", t)
    t = re.sub(r"(?<![\d.,])([1-9]\d{0,2})\.(\d{3})(?!\d)", r"\1\2", t)  # 10.000 → 10000
    t = re.sub(r"(\d),(\d)", r"\1.\2", t)
    for pat, rep in ((r"kilo\s*-?\s*ohm|kω|kohm|\bkilo\b", " k "), (r"mega\s*-?\s*ohm|\bmega\b", " meg "),
                     (r"mikro\s*-?\s*farad|[µu]f\b", " u "), (r"nano\s*-?\s*farad|nf\b", " n "), (r"pi[kc]o\s*-?\s*farad|pf\b", " p "),
                     (r"mikro\s*-?\s*henry|µh\b", " uh "), (r"\bvolt\b", " v "), (r"\bampere\b", " a "), (r"\bwatt\b", " w "),
                     (r"\bmillimeter\b", " mm "), (r"\bmega\s*hertz\b", " mhz "), (r"µ", "u")):
        t = re.sub(pat, rep, t)
    t = re.sub(r"(?<=\d)\s*(?:ω|ohm\b)", "r ", t)                       # 220 Ohm = 220R
    t = re.sub(r"ω|\bohm\b", " ", t)
    t = re.sub(r"(?<![\w.])([12])\s*n\s*(\d{4})(?!\d)", r" 1typ\1n\2 ", t)  # 1N4148, 2N2222: Typ, kein Nanofarad
    t = re.sub(r"(?<![\w.])(\d+)(k|meg|r|u|n|p|v)(\d{1,2})(?!\d)", r"\1.\3\2", t)  # 4k7, 3V3
    t = re.sub(r"(\d)\s+(meg|mhz|mm|uh|[kunpvaw])(?=\s|$|[^\w])", r"\1\2", t)
    out = []
    for w in re.findall(r"[\w.]+", t):
        w = w.strip("._")
        if not w or w in STOP:
            continue
        m = re.match(r"^(\d+(?:\.\d+)?)(meg|k|r|u|n|p)?$", w)
        if m:
            unit = m[2]
            if not unit and re.match(r"^0\d{3}$", w):
                out.append(w)                                          # Bauform 0805
            elif unit in MULT:
                out.append(_fmt(float(m[1]) * MULT[unit]) + "p")
            else:
                # Widerstandswerte bekommen ein „r“, damit 10 Ohm nicht die 10 in „ABS10“ trifft
                out.append(_fmt(float(m[1]) * {"k": 1e3, "meg": 1e6}.get(unit, 1)) + ("r" if unit else ""))
        elif w[0].isdigit():
            out.append(w)
        else:
            # „ESP32“ und „ESP 32“ gleich behandeln
            out += [_stem(x) if x.isalpha() else x for x in re.findall(r"[^\W\d_]+|\d+", w)]
    return out


def _hit(q, hay):
    if q in hay:
        return True
    if re.match(r"^[\d.]+r$", q):                                       # „Widerstand 100“ ohne Einheit im Namen
        return q[:-1] in hay and bool(hay & {"widerstand", "poti"})
    if re.match(r"^[\d.]+$", q) and q + "r" in hay:
        return True
    return q.isalpha() and len(q) >= 4 and any(q in h for h in hay if h.isalpha())


def search(text, parts):
    """→ (Treffer, genau). genau=False: nur ähnlich, aber alle Zahlen passen."""
    q = list(dict.fromkeys(tokens(text)))
    if not q:
        return [], True
    scored = []
    for p in parts:
        hay = set(tokens(" ; ".join([p["name"], p["category"], *map(str, p["fields"].values()), p["notes"]])))
        got = [x for x in q if _hit(x, hay)]
        words = [x for x in q if x.isalpha()]
        similar = not words or any(x in got or any(len(h) >= 5 and h in x for h in hay if h.isalpha()) for x in words)
        scored.append((len(got), similar and all(x in got for x in q if not x.isalpha()), p))
    full = [p for n, _, p in scored if n == len(q)]
    if full:
        return full, True
    # Ähnlich: alle Zahlen müssen passen und mindestens ein Wort („Vorwiderstand“ ~ „Widerstand“)
    best = max((n for n, ok, _ in scored if ok), default=0)
    return ([p for n, ok, p in scored if ok and n == best] if best else []), False


def place(cell, s):
    r, c = int(cell[0]), int(cell[1])
    mw, mh = max(1, int(s["mag_w"])), max(1, int(s["mag_h"]))
    rows, cols = -(-int(s["rows"]) // mh), -(-int(s["cols"]) // mw)
    mag = (rows - 1 - r // mh) * cols + c // mw + 1                    # unten links = 1, wie in der App
    return f"Magazin {mag}, Reihe {r % mh + 1}, Spalte {c % mw + 1}"


def _say(name):
    for a, b in (("kΩ", " Kiloohm"), ("MΩ", " Megaohm"), ("Ω", " Ohm"), ("µF", " Mikrofarad"), ("nF", " Nanofarad"), ("pF", " Pikofarad")):
        name = name.replace(a, b)
    return re.sub(r"\s+", " ", name).strip()


def answer(hits, exact, s):
    if not hits:
        return "Das habe ich im Regal nicht gefunden."
    pre = "" if exact else "Genau das finde ich nicht, aber ähnlich: "
    where = lambda p: place(p["cells"][0], s) if p["cells"] else "ohne Fach"
    if len(hits) == 1:
        p = hits[0]
        txt = f"{_say(p['name'])}: {where(p)}."
        if p["qty"] is not None:
            txt += " Laut Liste leer." if p["qty"] == 0 else f" {p['qty']} Stück."
        return pre + txt
    if len(hits) <= 3:
        return pre + f"{len(hits)} Treffer. " + " ".join(f"{_say(p['name'])}: {where(p)}." for p in hits)
    return pre + f"{len(hits)} Treffer, die Fächer leuchten. Sag mir mehr dazu, dann wird es genauer."
