# Projektstand – Übergabe für neue Chats

Zum Weiterarbeiten in einem neuen Chat: dieses Repo anhängen und auf diese Datei verweisen.

## Hardware & Umgebung
- 8 Parkside-Kleinteilemagazine (je 33 Fächer: 4×8 klein + 1 großes unten), 4 nebeneinander × 2 übereinander
- WS2812B, eine LED pro Fach, WLED auf ESP mit mehreren Ausgängen, als 2D-Matrix angelegt
- Raster: 18 Reihen × 16 Spalten, Start oben links, Verlauf vertikal (Serpentine)
- Magazin = 4 Spalten × 9 Reihen; unterste Reihe = großes Fach (standardmäßig gesperrt)
- Magazin-Nummern: 1–4 unten (links → rechts), 5–8 oben
- WLED-IP 192.168.178.67, Deko-Animation = WLED-Preset 1
- Raspberry Pi 3B+ (192.168.178.98), Docker + Portainer (https://…:9443); Spotlight Storage läuft parallel auf Port 5000
- Home Assistant vorhanden (Waschmaschine mit Shelly + „fertig“-Status existiert)
- Bedienung fast nur am Android-Handy (Chrome)

## Wünsche des Nutzers
- Deutsch mit echten Umlauten, locker, kleine fertige Schritte, Umfang vor dem Bauen klären
- Keine Abos / laufenden Kosten
- Ziel: Einsortieren muss schnell gehen (kein Link/Bild-Raussuchen per Hand)

## Phasen
- [x] **Phase 1 – Fundament:** Server, DB, Spotlight-Import, Suche → Leuchten → zurück zur Deko, Regal-Ansicht, Detail (Menge ±, bearbeiten, umlagern, löschen), Neu-Einsortieren (Kategorien, Web-Bilder, Duplikate, Folgefach, Fach wählen), Matrix-Test, Fächer sperren
- [x] **Phase 2 – Einsortieren 2.0**
  - [x] **2a Ordnen:** zwei Fächer tauschen (blau/grün, auch mit leerem Fach), Kategorie nach Wert sortieren (geführt, jederzeit abbrechbar), Rückgängig
  - [x] **2b Inventur:** Ganzes Regal, Magazin oder Kategorie, alles oder nur Ungezählte → Fach leuchtet → Zifferntasten oder Sprache → nächstes Fach; Stand merken; Duplikate ohne Menge dazulegen
- [ ] **Sprache / „Jarvis“ über Home Assistant Assist** (Google Assistant kann keine freien Sätze an eigene Apps weitergeben)
  - [x] Suche: `/api/voice/search` im Regal; HA-Seite = `rest_command.regal_suche` + Automation „Regal: Teil suchen“ (siehe README)
  - [x] Test am Wandtablet (incar K07PRO, Android 11): Erkennung richtig, aber der Ton kommt viel zu langsam an (ca. 4 s Sprache brauchen 8–13 s), HA + Regal brauchen nur ca. 0,1 s → Tablet nur als Anzeige, fürs Mikrofon ESP32-S3-Satellit nehmen
  - [x] Am Handy im Browser: Inventur freihändig (Regal sagt Teil an, hört zu, bestätigt), Sprachsuche mit gesprochener Antwort
  - [ ] Inventur per Dialog am Speaker (`assist_satellite.ask_question`, braucht einen Assist-Satelliten, z. B. Voice Preview Edition)
- [x] **Phase 3 – Deko:** Presets, Helligkeit, An/Aus; nach dem Leuchten zurück zum Zustand von vorher (auch „aus“); Uhr über der Animation; Meldungen (Waschmaschine) über Home Assistant. Kein Zeitplan: An/Aus steuert Home Assistant (`light.schlafzimmeresp`)
  - [x] 1.5.0: Ziffern neu gezeichnet (7-Segment war am Regal schlecht lesbar), Animation voll mit dunklem Rand oder dunklen Ziffern, Dimmung einstellbar, eigene Farbe für Minuten
  - [ ] Am echten Regal prüfen, welche Variante gefällt
- [ ] **Phase 4 – Extras**
  - [x] Stückliste einfügen → alle Fächer leuchten oder Fach für Fach, abbuchen, Fehlendes auf die Einkaufsliste
  - [x] Nachbestell-Liste (leer, unter Mindestbestand, von Hand)
  - [ ] Tailscale + HTTPS (von Justin hinten angestellt; bis dahin Chrome-Freigabe fürs Mikrofon)
- [ ] **Phase 5 – Spielereien (1.6.0)**
  - [x] Füllstand-Ansicht (grün/gelb/rot/blau), Timer (Regal leert sich), Snake und Tetris, Sonnenaufgang, „Was kann ich bauen?“ (Frage für das eigene Claude, keine API-Kosten)
  - [ ] Timer an Home Assistant koppeln (Befehl gibt es: `/timer 10`, fehlt noch: Sprachbefehl, Durchsage am Ende)
  - [ ] Sonnenaufgang: Automation „Regal: Sonnenaufgang vor dem Wecker“ ist angelegt, aber aus – Justin schaltet sie ein
  - [ ] Musik-Visualizer: braucht einen Audioeingang (z. B. I2S-Mikrofon am ESP), WLED bringt die Effekte mit
- [x] **1.7.0 – Einsortieren in Serie, PWA:** gepinnte Felder (`localStorage`, `LOOSE` = was standardmäßig geleert wird), Fach leuchtet dauerhaft (`/api/leds/hold` jede Minute, sonst nach 10 min zurück), schwebende Leiste, `manifest.webmanifest` + `sw.js` (immer zuerst vom Server)
- [ ] **Später / vielleicht:** Etikett-/Barcode-Scan (LCSC/Mouser/Digikey) – von Justin verschoben, erstmal nicht nötig

## Wichtige Hinweise
- Mikrofon/Kamera im Browser brauchen HTTPS → Tailscale `serve` oder Chrome-Flag
- LED-Zuordnung: WLED ist als 2D-Matrix angelegt → Index = Reihe × Spalten + Spalte (Einstellung `led_mapping: xy`). Spotlights alte Umrechnung (dreht jede 2. Reihe) war bei Justin falsch, bleibt nur als Option.
- Beim Leuchten wird per `"i": [0, rows*cols, bg, …]` erst alles gelöscht, sonst bleiben alte Fächer an.
- Läuft auf dem Pi (192.168.178.98) als Portainer-Stack `smart-regal` aus diesem Repo, Port 5050; Compose baut lokal (`pull_policy: build`), GitOps-Polling.
- WLED: Beim Leuchten Segment 0 auf fx 0 + Einzel-LEDs („i“). Vorher wird `/json/state` gemerkt (auch in `/data/wled-vorher.json`, falls der Container neu startet) und danach zurückgespielt; `pd` sorgt dafür, dass das Preset als aktiv markiert bleibt.
- Uhr: eigenes Segment `regal-uhr` über der Animation, Mischmodus 16 (Stencil, Schwarz = durchsichtig, ab WLED 16), dazu bei „gedimmt“ `regal-dimmer` (Modus 6, Multiplizieren). `Wled.tick()` prüft alle 2 s.
- **Falle Home Assistant:** Bei mehreren Segmenten schaltet `light.schlafzimmeresp` nur Segment 0. `tick()` erkennt das, schaltet WLED ganz aus und entfernt die Uhr-Segmente.
- Timer läuft über dieselbe Ebene wie die Uhr (`tick()`), überlebt also Suche und Neustart (`/data/timer.json`). Sonnenaufgang, Meldungen und Spiele übernehmen dagegen das ganze Regal; jede Suche beendet sie (`gen` zählt hoch).
- Spiele laufen im Browser (`spiele.js`), der Server schickt nur geänderte LEDs an WLED. Ohne neues Bild geht das Regal nach 10 s zurück.
- `/api/voice/search` versteht auch Befehle (`/meldung waschmaschine`, `/timer 10`, `/timer aus`, `/sonnenaufgang 20`), damit Home Assistant mit dem vorhandenen `rest_command.regal_suche` auskommt.
- Sortieren: Elektrischer Wert zählt nur bei Kategorien in `VALCATS` (app.js), sonst Name mit Zahlen. Teile bleiben in den Fächern ihrer Kategorie, der nächste Tausch wird immer aus dem aktuellen Stand berechnet.
- `/api/swap` prüft, ob die App den aktuellen Inhalt kennt (`a_ids`/`b_ids`), sonst 409 – schützt vor Doppel-Tippen.
- Menge leer (`null`) = ungezählt. Dazubuchen auf ungezählt bleibt ungezählt; Dazulegen ohne Menge setzt auf ungezählt. Der Inventur-Stand liegt im Browser (localStorage), die Mengen auf dem Server.
