# 🔥 Smart-Regal

Eigene Lagerverwaltung für das Kleinteileregal (8 Parkside-Magazine, WS2812B über WLED).
Läuft als Docker-Container auf dem Raspberry Pi – Ersatz für Spotlight Storage.

**Was es kann**
- Suchen (auch „4k7“ findet „4.7kΩ“) → Fach leuchtet → nach X Sekunden zurück zu dem, was vorher lief (auch „aus“)
- Regal-Ansicht aller Magazine, Teile ansehen, Menge ±, bearbeiten, umlagern, löschen
- Neu einsortieren: Kategorie + Werte antippen, Name/Link/Bild automatisch, Duplikat-Warnung, Folgefach, Fach selbst wählen
- Ordnen (Regal → ⇄ Ordnen): zwei Fächer tauschen (blau/grün) oder eine Kategorie Schritt für Schritt nach Wert sortieren, mit Rückgängig
- Inventur (Regal → 🔢 Inventur): Fach leuchtet, Zahl tippen oder ansagen, nächstes Fach; Pause und Weitermachen auf demselben Handy
- Stückliste (Regal → 📋): Liste oder CSV aus KiCad/EasyEDA einfügen, alle Fächer leuchten oder Fach für Fach, Verbrauch abbuchen
- Nachbestellen (Regal → 🛒): Leeres und alles unter Mindestbestand, dazu Fehlendes aus der Stückliste; Shop-Link, „Bestellt“, „Angekommen“
- Deko (✨): Animation, Helligkeit, An/Aus, Uhr über der Animation (braucht WLED 16 oder neuer), Meldungen
- Füllstand (Regal → Füllstand): jedes Fach grün, gelb (unter Mindestbestand, sonst unter 5), rot oder blau (ungezählt)
- Was kann ich bauen? (Regal → 💡): baut aus dem Bestand eine fertige Frage für Claude, die Antwort-Stückliste lässt Fächer leuchten
- Timer, Sonnenaufgang, Snake und Tetris (alles unter ✨ Deko)
- Einsortieren in Serie: Kategorie und gepinnte Felder (📌) bleiben fürs nächste Teil stehen, das Fach leuchtet, solange „Neu“ offen ist, „Eingelegt“ schwebt immer unten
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
9. Unter **WLED** prüfen: „Ersatz-Deko“ = dein Deko-Preset (nur für den Notfall, normal kommt der Zustand von vorher zurück).

Spotlight kann parallel weiterlaufen (Port 5000). Die Daten des Smart-Regals liegen im Docker-Volume `regal-data` und überleben Updates.

## Updates

- Mit GitOps: passiert automatisch.
- Ohne: Portainer → Stacks → `smart-regal` → **Pull and redeploy**.

## Sprache (Suche und Inventur)

Das Mikrofon im Browser funktioniert nur über HTTPS. Am einfachsten über Tailscale (siehe „HTTPS über Tailscale Funnel“).
Ohne Tailscale geht es nur mit einer Chrome-Freigabe am Handy:
`chrome://flags/#unsafely-treat-insecure-origin-as-secure` → `http://<IP-vom-Pi>:5050` eintragen → Neustart.

**Inventur freihändig:** Inventur starten → „🎤 Freihändig zählen“. Das Regal sagt das Teil an, du sagst die Zahl, es bestätigt und macht weiter.
Bei der Suche (🎤) antwortet das Regal ebenfalls laut.

In der Inventur versteht das Regal Zahlen („sieben“, „hundertfünfzig“, „12 Stück“) und „weiter“, „zurück“, „leer“, „nochmal“, „stopp“.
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

## HTTPS über Tailscale Funnel (kostenlos)

Der Stack startet neben dem Regal einen Tailscale-Container (`smart-regal-tailscale`). Er stellt die App per Funnel unter
`https://regal.<dein-tailnet>.ts.net` bereit, mit echtem Zertifikat und ohne VPN am Handy, also auch von unterwegs.
Weil die Adresse damit aus dem Internet erreichbar ist, fragt die App dort nach einem Passwort (einmal pro Gerät, bleibt ein Jahr gemerkt).
Im Heimnetz (`http://<IP-vom-Pi>:5050`, Home Assistant) bleibt alles ohne Passwort.

Einmalig einrichten:

1. Kostenloses Konto auf tailscale.com (Personal-Tarif). In der Admin-Konsole unter **DNS**: MagicDNS und **HTTPS Certificates** an.
2. Funnel muss erlaubt sein: **Access controls** → `nodeAttrs` mit `"attr": ["funnel"]` für `autogroup:member` (bei neuen Konten schon drin).
3. In Portainer beim Stack unter **Environment variables**: `REGAL_PASSWORT` (dein Passwort) und optional `TS_AUTHKEY` (Auth-Key aus der Admin-Konsole). Ohne `REGAL_PASSWORT` ist der Zugang von außen gesperrt.
4. Stack neu deployen. Ohne `TS_AUTHKEY`: **Containers → smart-regal-tailscale → Logs** → Link `https://login.tailscale.com/a/…` öffnen.
5. Admin-Konsole → **Machines** → `regal` → **Disable key expiry**. Dort steht auch die genaue Adresse („Full domain“).
6. Am Handy die Adresse mit `https://` öffnen, Passwort eingeben, App installieren. Der erste Aufruf dauert etwas (Zertifikat).

Passwort ändern = in Portainer neu setzen und neu deployen, dann sind alle Geräte abgemeldet.
Die Anmeldung bei Tailscale liegt im Volume `tailscale-state` und überlebt Updates.

## Als App aufs Handy

Mit Funnel: `https://regal.<dein-tailnet>.ts.net` öffnen → Passwort → Einstellungen → „Auf dem Handy installieren“. Eine früher über `http://` installierte App vorher deinstallieren.

Ohne HTTPS geht es nur über eine Chrome-Freigabe:

1. In Chrome `chrome://flags/#unsafely-treat-insecure-origin-as-secure` öffnen (dieselbe Freigabe wie fürs Mikrofon).
2. Adresse eintragen, z. B. `http://192.168.178.98:5050`, auf „Enabled“ stellen, Chrome neu starten.
3. Regal öffnen → Einstellungen → „Auf dem Handy installieren“ (oder Chrome-Menü ⋮ → „Zum Startbildschirm hinzufügen“).

Dann zeigt Chrome aber trotzdem oft die Adresszeile mit „Nicht sicher“.

## Befehle über Home Assistant

`rest_command.regal_suche` versteht als `text` auch: `/timer 10`, `/timer aus`, `/sonnenaufgang 20` (Minuten), `/sonnenaufgang aus`, `/an`, `/aus` (Regal an/aus; während eine Suche leuchtet, gilt es für danach).

`rest_command.regal_suche` mit `text: "/meldung waschmaschine"` zeigt 20 Sekunden lang eine Waschmaschine, danach kommt der Zustand von vorher zurück.
Ohne Home Assistant: `POST /api/alert` mit `{"name": "waschmaschine"}`.

## Technik

- `app/server.py` – Flask + SQLite (`/data/regal.db`), Bilder in `/data/images`
- `app/wled.py` – WLED-Steuerung: Leuchten, Rückkehr zum Zustand von vorher, Uhr, Meldungen
- `app/bilder.py` – Ziffern und Meldungs-Bilder für die Matrix
- `app/stueckliste.py` – Stücklisten lesen und zuordnen
- `app/grid.py` – Raster → LED-Index (1:1 wie Spotlight, damit die Verkabelung passt)
- `app/voice.py` – Sprachsuche für Home Assistant (`/api/voice/search`)
- `app/static/inventur.js` – Inventur-Modus mit Zahlen-Erkennung, `stimme.js` – Vorlesen und Sprachsuche, `deko.js`, `listen.js`
- `app/static/` – Web-App (ohne Build-Schritt)
