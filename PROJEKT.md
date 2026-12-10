# Projektstand – Übergabe für neue Chats

Zum Weiterarbeiten in einem neuen Chat oder Projekt: GitHub-Repo `justinelz/Storage` anhängen und auf diese Datei verweisen.

**Stand:** Version 1.7.1 (Dez. 2026), läuft auf dem Pi. Push auf `main` reicht, Portainer holt und baut neu (dauert ein paar Minuten).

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
- [x] **1.7.1:** Im Teilefenster (Regal → Fach antippen) ist das Mini-Magazin antippbar → springt zum Teil im Nachbarfach
- [x] **1.7.0 – Einsortieren in Serie, PWA:** gepinnte Felder (`localStorage`, `LOOSE` = was standardmäßig geleert wird), Fach leuchtet dauerhaft (`/api/leds/hold` jede Minute, sonst nach 10 min zurück), schwebende Leiste, `manifest.webmanifest` + `sw.js` (immer zuerst vom Server)
- [ ] **Später / vielleicht:** Etikett-/Barcode-Scan (LCSC/Mouser/Digikey) – von Justin verschoben, erstmal nicht nötig

## Home Assistant (privat, Tools „HA_Admin“)
- WLED-Licht: `light.schlafzimmeresp` („WLED Kleinteilelager“, Bereich Schlafzimmer). Wann es an/aus ist, regelt HA (Skripte „Schlafzimmer Licht an/aus/gemütlich“).
- `rest_command.regal_suche` (in configuration.yaml) schickt `{text}` an `/api/voice/search` – darüber laufen Suche und alle `/befehle`.
- Automationen: „Regal: Teil suchen (Sprache)“ (Assist), „Regal: Waschmaschine fertig“ (`binary_sensor.waschmaschine_lauft` 2 min aus → `/meldung waschmaschine`, nur 7–22 Uhr und zu Hause), „Regal: Sonnenaufgang vor dem Wecker“ (`sensor.justin_s25_next_alarm` −20 min → `/sonnenaufgang 20`, **aus**).
- Skripte: `script.regal_suchen` (für LLM/Assist), `script.regal_test_arduino` (Test, kann weg).
- Anwesenheit: `person.justin` = home ODER `sensor.justin_s25_wi_fi_connection` = „Justin“.
- Die alte Automation „Wake-up light alarm with sunrise effect“ hängt an `sensor.s25ultra_next_alarm`, der keinen Wert liefert.

## Sprache – was schon geklärt ist (aus dem Phase-2-Chat)
- **Google Assistant:** reicht keine freien Sätze an eigene Dienste weiter (Schnittstelle 2023 abgeschaltet) und verschwindet am 2. 8. 2027 von Lautsprechern/Displays (Ersatz: Gemini). Nur Trick möglich: HA-Skripte mit Teilenamen für Google freigeben („Hey Google, aktiviere Arduino suchen“) – Test `script.regal_test_arduino`. Ergebnis unbekannt; kein echtes Gespräch.
- **Gemini:** eigene Dienste nur in den USA und auf Englisch → fällt vorerst raus.
- **Claude-Sprachmodus am Handy (bevorzugt):** Home Assistant ist per MCP mit Claude verbunden; `script.regal_suchen` ist für Assist/MCP freigegeben (Feld `teil`). Damit wären Suche und Inventur als echtes Gespräch möglich. Voraussetzung: Connector „HA“ in Claude neu verbinden, Voice-Sprache auf Deutsch. Ob es im Sprachmodus ankommt, war noch nicht bestätigt. Grenzen: kein Weckwort, abwechselndes Sprechen, zählt aufs Nutzungslimit.
- **Assist (HA) am Wandtablet:** Erkennung gut, aber Ton kommt 8–13 s verzögert an → Tablet nur als Anzeige.
- **Hardware-Optionen:** HA Voice Preview Edition ca. 59 € (für freihändige Inventur), ESP32-S3-Eigenbau; Home-Mini-Tauschplatine ca. 85 $ + Versand (teurer); Nest Hub flashen nicht sinnvoll.
- **Nebenbefund:** Google sieht 189 Entitäten aus HA, darunter viele „Internetzugang“-Schalter und einen „Türöffner“ → Freigabeliste für Google ausmisten (noch offen).

## Updates & Portainer
- Stack `smart-regal`, Repository `https://github.com/justinelz/Storage`, Compose `docker-compose.yml`, GitOps-Polling (Ziel 5 min).
- Manuell: Stacks → smart-regal → **Pull and redeploy**, „Re-pull image“ **aus** (es wird lokal gebaut). Version steht unten in den Einstellungen.
- Spotlight Storage läuft noch parallel (Port 5000); Daten wurden per Import übernommen. API-Wissen dazu: `/api/items`, `/api/esp/`, `/upload`, `/proxy-image`.

## Testen (ohne echtes Regal)
- WLED-Attrappe, die sich wie WLED 16 verhält (Segmente, `i`, `frz`, `pd`, Presets), auf Port 8099; Server mit `DATA_DIR=… PORT=5055` starten, `wled_ip` auf `127.0.0.1:8099`.
- Oberfläche mit Playwright im Handy-Format (390 px) prüfen; Spracherkennung und Vorlesen dabei per Skript nachbilden.
- Danach am echten Regal kurz über HA prüfen (`rest_command.regal_suche` mit z. B. `/meldung ok`), Zustand vorher/nachher über `light.schlafzimmeresp` vergleichen.

## Offen / Ideen
- Uhr-Variante am echten Regal aussuchen (Empfehlung: Groß + „Voll + dunkler Rand“)
- Snake-Reaktionszeit am echten Regal prüfen; falls zäh: Bilder per UDP (DDP/DNRGB) statt JSON schicken
- Timer mit HA koppeln (Sprachbefehl + Durchsage), Sonnenaufgang-Automation einschalten
- Musik-Visualizer: I2S-Mikrofon (z. B. INMP441) an den WLED-ESP
- Tailscale + HTTPS (Mikrofon, PWA ohne Chrome-Flag, Zugriff von unterwegs)
- Assist-Satellit (ESP32-S3) für Sprache am Regal
- PWA bisher nur getestet: installierbar laut Chrome (Testumgebung), noch nicht auf Justins Handy

## Wichtige Hinweise
- Mikrofon/Kamera im Browser brauchen HTTPS → Tailscale `serve` oder Chrome-Flag
- LED-Zuordnung: WLED ist als 2D-Matrix angelegt → Index = Reihe × Spalten + Spalte (Einstellung `led_mapping: xy`). Spotlights alte Umrechnung (dreht jede 2. Reihe) war bei Justin falsch, bleibt nur als Option.
- Beim Leuchten wird per `"i": [0, rows*cols, bg, …]` erst alles gelöscht, sonst bleiben alte Fächer an.
- Läuft auf dem Pi (192.168.178.98) als Portainer-Stack `smart-regal` aus diesem Repo, Port 5050; Compose baut lokal (`pull_policy: build`), GitOps-Polling.
- WLED: Beim Leuchten Segment 0 auf fx 0 + Einzel-LEDs („i“). Vorher wird `/json/state` gemerkt (auch in `/data/wled-vorher.json`, falls der Container neu startet) und danach zurückgespielt; `pd` sorgt dafür, dass das Preset als aktiv markiert bleibt.
- Uhr: eigenes Segment `regal-uhr` über der Animation, Mischmodus 16 (Stencil, Schwarz = durchsichtig, ab WLED 16), dazu bei „gedimmt“ `regal-dimmer` (Modus 6, Multiplizieren). `Wled.tick()` prüft alle 2 s.
- **Falle Home Assistant:** Bei mehreren Segmenten schaltet `light.schlafzimmeresp` nur Segment 0. `tick()` erkennt das, schaltet WLED ganz aus und entfernt die Uhr-Segmente.
- **Falle Suche + Wandschalter (1.7.3):** Leuchtet gerade ein Fach und HA schaltet „an“, merkt WLED nichts (ist ja schon an), und nach der Suche stellt der Pi „aus“ wieder her. Deshalb schicken die HA-Skripte zusätzlich `/an` bzw. `/aus` über `rest_command.regal_suche`; `Wled.switch()` merkt sich das für nach der Suche (`/aus` beendet die Suche sofort). Einsortieren-Leuchten hält ohne Lebenszeichen nur noch 3 min.
- Timer läuft über dieselbe Ebene wie die Uhr (`tick()`), überlebt also Suche und Neustart (`/data/timer.json`). Sonnenaufgang, Meldungen und Spiele übernehmen dagegen das ganze Regal; jede Suche beendet sie (`gen` zählt hoch).
- Spiele laufen im Browser (`spiele.js`), der Server schickt nur geänderte LEDs an WLED. Ohne neues Bild geht das Regal nach 10 s zurück.
- `/api/voice/search` versteht auch Befehle (`/meldung waschmaschine`, `/timer 10`, `/timer aus`, `/sonnenaufgang 20`, `/an`, `/aus`), damit Home Assistant mit dem vorhandenen `rest_command.regal_suche` auskommt.
- Sortieren: Elektrischer Wert zählt nur bei Kategorien in `VALCATS` (app.js), sonst Name mit Zahlen. Teile bleiben in den Fächern ihrer Kategorie, der nächste Tausch wird immer aus dem aktuellen Stand berechnet.
- `/api/swap` prüft, ob die App den aktuellen Inhalt kennt (`a_ids`/`b_ids`), sonst 409 – schützt vor Doppel-Tippen.
- Menge leer (`null`) = ungezählt. Dazubuchen auf ungezählt bleibt ungezählt; Dazulegen ohne Menge setzt auf ungezählt. Der Inventur-Stand liegt im Browser (localStorage), die Mengen auf dem Server.
