# 🔥 Smart-Regal

Eigene Lagerverwaltung für das Kleinteileregal (8 Parkside-Magazine, WS2812B über WLED).
Läuft als Docker-Container auf dem Raspberry Pi – Ersatz für Spotlight Storage.

**Was es kann**
- Suchen (auch „4k7“ findet „4.7kΩ“) → Fach leuchtet → nach X Sekunden zurück zur Deko-Animation (WLED-Preset)
- Regal-Ansicht aller Magazine, Teile ansehen, Menge ±, bearbeiten, umlagern, löschen
- Neu einsortieren: Kategorie + Werte antippen, Name/Link/Bild automatisch, Duplikat-Warnung, Folgefach, Fach selbst wählen
- Ordnen (Regal → ⇄ Ordnen): zwei Fächer tauschen (blau/grün) oder eine Kategorie Schritt für Schritt nach Wert sortieren, mit Rückgängig
- Inventur (Regal → 🔢 Inventur): Fach leuchtet, Zahl tippen oder ansagen, nächstes Fach; Pause und Weitermachen auf demselben Handy
- Matrix-Test (Fach antippen, Lauflicht), Fächer sperren
- Import aus Spotlight (Raster, WLED-IP, Teile, Bilder)

---

## Installation in Portainer (einmalig)

1. Portainer öffnen → **Stacks** → **+ Add stack**
2. Name: `smart-regal`
3. Build method: **Repository**
4. Repository URL: `https://github.com/justinelz/Storage`
   Repository reference: `refs/heads/main`
   Compose path: `docker-compose.yml`
5. Optional: **GitOps updates** einschalten (Polling, z. B. alle 5 Minuten) – dann kommen Updates automatisch.
6. **Deploy the stack** – der erste Build dauert auf dem Pi 3B+ ein paar Minuten.
7. Im Browser öffnen: `http://<IP-vom-Pi>:5050`
8. In **Einstellungen → Aus Spotlight übernehmen** auf „Import“ tippen (Spotlight-Adresse ist vorausgefüllt).
9. Unter **WLED** prüfen: „Danach zurück zu“ = dein Deko-Preset.

Spotlight kann parallel weiterlaufen (Port 5000). Die Daten des Smart-Regals liegen im Docker-Volume `regal-data` und überleben Updates.

## Updates

- Mit GitOps: passiert automatisch.
- Ohne: Portainer → Stacks → `smart-regal` → **Pull and redeploy**.

## Sprache (Suche und Inventur)

Das Mikrofon im Browser funktioniert nur über HTTPS. Im Heimnetz (http://…) sperrt Chrome es.
Lösung kommt mit Tailscale (Phase 4). Bis dahin in Chrome am Handy:
`chrome://flags/#unsafely-treat-insecure-origin-as-secure` → `http://<IP-vom-Pi>:5050` eintragen → Neustart.

In der Inventur versteht das Regal Zahlen („sieben“, „hundertfünfzig“, „12 Stück“) und „weiter“, „zurück“, „leer“, „stopp“.
Die Erkennung macht Chrome über Google, braucht also Internet.

## Sprachsuche über Home Assistant

„Hey Jarvis, wo ist Widerstand 10 Kiloohm?“ → Fach leuchtet, Home Assistant sagt, wo es liegt.

1. In Home Assistant in der `configuration.yaml` ergänzen (gibt es `rest_command:` schon, nur den Block darunter einfügen), dann neu starten:

```yaml
rest_command:
  regal_suche:
    url: "http://192.168.178.98:5050/api/voice/search"
    method: post
    content_type: "application/json"
    payload: "{{ {'text': text} | to_json }}"
    timeout: 8
```

2. Automation mit Satz-Auslöser (z. B. `wo (ist|sind|liegt|liegen) [denn] {teil}`), die `rest_command.regal_suche` mit `text: "{{ trigger.sentence }}"` (ganzer Satz, damit „4,7“ heil bleibt) aufruft und `speech` aus der Antwort als Gesprächsantwort setzt.

## Technik

- `app/server.py` – Flask + SQLite (`/data/regal.db`), Bilder in `/data/images`
- `app/wled.py` – WLED-Steuerung mit Rückkehr zum Preset / gemerkten Zustand
- `app/grid.py` – Raster → LED-Index (1:1 wie Spotlight, damit die Verkabelung passt)
- `app/voice.py` – Sprachsuche für Home Assistant (`/api/voice/search`)
- `app/static/inventur.js` – Inventur-Modus mit Zahlen-Erkennung
- `app/static/` – Web-App (ohne Build-Schritt)
