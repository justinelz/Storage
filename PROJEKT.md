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
  - [ ] Inventur per Dialog (`assist_satellite.ask_question`, braucht einen Assist-Satelliten, z. B. Voice Preview Edition)
- [ ] **Phase 3 – Deko:** Uhr auf der 16×18-Matrix, Animationen/Presets wählen, Zeitplan (nachts aus), Home-Assistant-Anbindung (z. B. Waschmaschine fertig → Animation) per REST
- [ ] **Phase 4 – Extras:** Stückliste einfügen → alle Fächer leuchten, Nachbestell-Liste (Mindestbestand), Tailscale + HTTPS (nötig für Mikrofon/Kamera im Browser)
- [ ] **Später / vielleicht:** Etikett-/Barcode-Scan (LCSC/Mouser/Digikey) – von Justin verschoben, erstmal nicht nötig

## Wichtige Hinweise
- Mikrofon/Kamera im Browser brauchen HTTPS → Tailscale `serve` oder Chrome-Flag
- LED-Zuordnung: WLED ist als 2D-Matrix angelegt → Index = Reihe × Spalten + Spalte (Einstellung `led_mapping: xy`). Spotlights alte Umrechnung (dreht jede 2. Reihe) war bei Justin falsch, bleibt nur als Option.
- Beim Leuchten wird per `"i": [0, rows*cols, bg, …]` erst alles gelöscht, sonst bleiben alte Fächer an.
- Läuft auf dem Pi (192.168.178.98) als Portainer-Stack `smart-regal` aus diesem Repo, Port 5050; Compose baut lokal (`pull_policy: build`), GitOps-Polling.
- WLED: Beim Leuchten Segment 0 auf fx 0 + Einzel-LEDs („i“); Rückkehr per `{"ps": preset}`
- Sortieren: Elektrischer Wert zählt nur bei Kategorien in `VALCATS` (app.js), sonst Name mit Zahlen. Teile bleiben in den Fächern ihrer Kategorie, der nächste Tausch wird immer aus dem aktuellen Stand berechnet.
- `/api/swap` prüft, ob die App den aktuellen Inhalt kennt (`a_ids`/`b_ids`), sonst 409 – schützt vor Doppel-Tippen.
- Menge leer (`null`) = ungezählt. Dazubuchen auf ungezählt bleibt ungezählt; Dazulegen ohne Menge setzt auf ungezählt. Der Inventur-Stand liegt im Browser (localStorage), die Mengen auf dem Server.
