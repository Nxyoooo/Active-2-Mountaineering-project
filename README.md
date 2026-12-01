# Matterwatch – Aktivitäten in 3D

Ein Aktivitäten-Tracker im Stil von Sport-Apps wie Strava, der jede Tour auf einer **3D-Satellitenkarte mit echtem Gelände abspielt**.
Gedacht für Laufen, Trailrunning, Radfahren, Mountainbiken, Wandern, Bergsteigen, Skitouren usw.

Die App läuft komplett im Browser. Es gibt kein Backend und kein Konto, und alle Daten bleiben lokal (IndexedDB).

## Starten

ES-Module brauchen einen kleinen Webserver (ein Doppelklick auf `index.html` reicht nicht):

```bash
cd Active-2-Mountaineering-project
python3 -m http.server 8080
# oder: npx serve .
```

Dann <http://localhost:8080> öffnen und auf **„Demo-Aktivitäten laden“** klicken.

> **Handy/GPS-Aufzeichnung:** Browser geben GPS nur über **HTTPS** (oder `localhost`) frei.
> Zum Testen auf dem Handy die Ordner-Inhalte z. B. auf GitHub Pages, Netlify oder Cloudflare Pages hochladen.
> Danach lässt sich die App über „Zum Home-Bildschirm“ wie eine native App installieren (PWA).

## Funktionen

**3D-Wiedergabe**
- Satellitenbilder (Esri World Imagery) auf echtem Gelände (AWS/Mapzen Terrain Tiles), mit Himmel und Dunst
- Kameramodi: **Verfolgen** (Kamera fliegt hinter dir her), **Orbit**, **Übersicht**, **Frei**
- Play/Pause, Zeitleiste, Geschwindigkeit 1× bis 2500×; Pausen werden beim Abspielen automatisch übersprungen
- Live-HUD: Zeit, Distanz, Höhe, Pace/Tempo, Steigung, Puls
- Spur einfärben nach **Tempo, Steigung, Höhe oder Herzfrequenz** (mit Legende)
- Gelände-Überhöhung 1×–3× (lässt Berge dramatischer wirken)
- Kartenstil: Satellit, Satellit + Orte, Topografisch (OpenTopoMap)
- Interaktives Höhenprofil: Hover zeigt Werte, Klicken/Ziehen spult
- **Video-Export** der Wiedergabe als WebM (Chrome/Edge/Firefox)
- Tastatur: Leertaste = Play/Pause, ←/→ = spulen

**Aktivitäten**
- Import von **GPX** und **TCX** (Garmin, Komoot, Wahoo, Suunto, Strava-Export …), auch mehrere Dateien und per Drag & Drop
- Herzfrequenz, Trittfrequenz und Leistung aus den GPX-Extensions
- Fehlende Höhen werden aus dem Geländemodell ergänzt; „Höhen korrigieren“ ersetzt verrauschte GPS-Höhen
- Statistiken: Distanz, Bewegungs- und Gesamtzeit, Auf- und Abstieg (mit Rausch-Filter), höchster/tiefster Punkt, Ø/max. Tempo, Puls
- Kilometer-Splits mit Balken
- Sportart wird aus der Datei gelesen oder aus Tempo und Höhenmetern geraten
- Bearbeiten (Name, Sportart, Beschreibung), GPX-Export, Löschen

**Übersicht**
- Wochenbilanz mit **Wochenzielen** (Distanz und Höhenmeter), Diagramm der letzten 12 Wochen
- **Persönliche Rekorde** (längste Strecke, meiste Höhenmeter, höchster Punkt, längste Dauer)
- Summen je Sportart, Filter nach Sportart

**Schlafbericht** (Seite **Schlaf**)
- Schlafwert 0–100 mit Bewertung (Ausgezeichnet, Gut, Mittel, Schlecht), wie bei Sportuhren
- Hypnogramm mit Tief-, Leicht-, REM-Schlaf und Wachphasen, Dauer und Anteil je Phase
- Faktoren mit Einzelbewertung: Schlafdauer, Tiefschlaf, REM-Schlaf, Unruhe, Erholung (Ruhepuls und nächtliche Pulsabsenkung)
- Puls im Schlaf, Schlafeffizienz, Einschlaf- und Aufwachzeit, ein Satz Rückmeldung zum schwächsten Faktor
- Verlauf der letzten 7 Nächte, Blättern zwischen Nächten, Schlafkarte in der Übersicht
- Daten kommen von der Galaxy Watch (siehe unten) oder als Beispielwoche zum Ausprobieren
- Die Schlafphasen werden aus Puls und Schlafstatus geschätzt. Das ist keine medizinische Messung.

**Design & Einstellungen**
- Hell, Dunkel oder automatisch nach System, dazu 6 Akzentfarben (Gletscher, Enzian, Alpenglühen, Lärche, Gipfelrot, Gold)
- Startbildschirm mit Matterhorn-Foto (abschaltbar), Matterhorn-Logo
- Seitenleiste am PC, Tab-Leiste am Handy, Messwerte in Sportuhr-Schrift
- Standard für Kartenstil, Spurfärbung und Überhöhung
- Sicherung aller Aktivitäten, Touren und Schlafberichte als JSON exportieren und wieder importieren

**Aufzeichnen**
- GPS-Aufzeichnung direkt im Browser mit Start/Pause/Weiter/Beenden, Live-Karte und Wake-Lock (Bildschirm bleibt an)
- Der Zwischenstand wird gesichert. Ein Neuladen der Seite verliert die Aufzeichnung nicht.
- Hinweis: Browser zeichnen bei gesperrtem Bildschirm nicht zuverlässig auf. Lange Touren besser mit Uhr oder Handy-App aufzeichnen und als GPX importieren.

## Leistung und Akku

Gemessen mit identischen Daten (63 Aktivitäten) im selben Browser, vorher (Stand vor dieser Änderung) gegen nachher:

| Messung | Vorher | Nachher |
|---|---|---|
| Übersicht sichtbar nach | 287 ms | 109 ms |
| JavaScript beim Start | 1.161 KB | 174 KB |
| CPU-Zeit beim Start | 208 ms | 72 ms |
| Arbeitsspeicher | 28,5 MB | 13,7 MB |
| CPU-Last der 3D-Ansicht im Leerlauf | 25–29 ms/s | 1 ms/s |
| Uhr: Zeit pro Kartenbild (2.400 Routenpunkte) | 0,33 ms | 0,22 ms |
| Uhr: geschriebene Daten bei einer 8-h-Tour (berechnet) | 10,2 MB | 0,7 MB |
| Web-Aufzeichnung: CPU-Last (zweite Optimierungsrunde) | 942 ms/s | 45 ms/s |
| Web-Aufzeichnung: gerenderte Kartenbilder | 28 pro s | 2,4 pro s |
| Uhr: Neuzeichnungen bei Kompass-Drehung (5 s) | 42 | 27 |
| Uhr: Neuzeichnungen bei Stillstand (30 GPS-Punkte) | 30 | 0 |
| Uhr: CPU-Zeit Steuerseite mit Wetter (10 s) | 17 ms | 3 ms |

Was dahintersteckt:
- **Datenbank aufgeteilt:** Die Übersicht lädt nur Metadaten und eine kleine Vorschau-Spur. Die GPS-Punkte kommen erst in der Detailansicht. Bestehende Daten werden beim ersten Start automatisch umgebaut.
- **Kartenbibliothek bei Bedarf:** MapLibre (1 MB) wird erst geladen, wenn man auf eine Aktivität zeigt oder „Aufzeichnen“ öffnet.
- **Wiedergabe-Schleife nur bei Bewegung**, höchstens 30 statt 60 Bilder pro Sekunde während der Wiedergabe, Pause automatisch, wenn der Tab in den Hintergrund geht.
- **Begrenzte Renderauflösung** auf Handys mit 3×-Display (2× sieht gleich scharf aus und spart über die Hälfte der Pixel).
- **Höhenprofil zwischengespeichert:** Während der Wiedergabe wird nur noch der Cursor gezeichnet.
- **Übersicht seitenweise:** 30 Aktivitäten, weitere auf Knopfdruck.
- **Aufzeichnen im Browser:** Karte in 2D ohne Gelände, Spur wird nur bei neuen Punkten neu übergeben, die Karte folgt ohne Animation und erst, wenn du das mittlere Drittel verlässt. Im Hintergrund wird nichts gezeichnet.
- **Offline-Speicher:** Kartenbibliothek, Schriften und Bilder kommen direkt aus dem Cache statt bei jedem Start erneut aus dem Netz (rund 1,5 MB weniger Download).

## Galaxy Watch als Wander-/Bergsteiger-Uhr

Der Ordner `watch/` enthält eine Tizen-App für die **Galaxy Watch Active2** mit Offline-Karte, Routen-Navigation, Abweichungsalarm, barometrischer Höhe, Puls, Akku-Sparmodi, **Schlaf-Tracking mit Morgenbericht**, **Bergwetter mit Gewitterwarnung** und **Musiksteuerung**.
Touren schickst du vom Handy (Seite **Uhr**, z. B. als GPX von Alpenverein aktiv) drahtlos über ein kleines Relay (`relay/`) an die Uhr. Aufzeichnungen und Schlafberichte der Uhr kommen auf demselben Weg zurück.
Details: [`watch/README.md`](watch/README.md) und [`relay/README.md`](relay/README.md).

## Aufbau

```
index.html            App-Gerüst
css/style.css         Design (dunkel, responsiv)
js/app.js             Shell, Routing, Übersicht, Detailansicht, Import, Aufzeichnen, Video
js/settings.js        Einstellungen (Darstellung, Karte, Ziele, Daten)
js/theme.js           Hell/Dunkel und Akzentfarben
js/brand.js           Matterhorn-Logo
js/icons.js           Icons (Tabler Icons, Inline-SVG)
js/watch.js           Seite „Uhr“: Touren senden, Aufzeichnungen und Schlafberichte abholen
js/sleep.js           Seite „Schlaf“: Schlafwert, Hypnogramm, Faktoren, 7-Nächte-Verlauf
js/sleep-core.js      Schlafanalyse (identisch auf der Uhr: watch/js/sleep-core.js)
js/prefs.js           gemeinsame Einstellungen (Karte, Wochenziele)
js/map3d.js           MapLibre-Karte, 3D-Gelände, Spur-Layer, Player + Kamerasteuerung
js/geo.js             Distanzen, Höhenmeter, Tempo, Steigung, Splits, Wiedergabe-Zeitachse
js/parsers.js         GPX/TCX lesen, GPX schreiben
js/elevation.js       Höhen aus Terrarium-DEM-Kacheln auslesen
js/charts.js          Höhenprofil, Wochen-Diagramm, Routen-Vorschau (Canvas/SVG)
js/recorder.js        GPS-Aufzeichnung (Geolocation API)
js/demo.js            Erzeugt die drei Demo-Touren
js/db.js              IndexedDB-Speicher (Metadaten, Spuren, Touren, Schlaf getrennt)
sw.js, manifest.webmanifest   PWA (installierbar, App-Dateien offline)
img/                  Matterhorn-Foto, Logo und App-Icons
vendor/maplibre/      MapLibre GL JS 5.24.1 (BSD-3-Clause)
vendor/fonts/         Inter und Barlow Semi Condensed (SIL Open Font License)
```

## Datenquellen und Lizenzen

- Karte: [MapLibre GL JS](https://maplibre.org) (BSD-3)
- Satellitenbilder: Esri World Imagery. Die freie Nutzung ist für nicht-kommerzielle bzw. geringe Nutzung gedacht. Für ein echtes Produkt einen eigenen Anbieter mit API-Key nehmen (z. B. MapTiler, Mapbox oder Esri Developer).
- Wetter (Uhr): [Open-Meteo](https://open-meteo.com) (CC BY 4.0)
- Gelände: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, offen)
- Topo-Karte: © OpenStreetMap-Mitwirkende, © OpenTopoMap (CC-BY-SA)
- Icons: [Tabler Icons](https://tabler.io/icons) (MIT)
- Schriften: Inter und Barlow Semi Condensed (SIL Open Font License)
- Matterhorn-Foto: vom Projektinhaber bereitgestellt

Die Kartenquellen stehen in `js/map3d.js` (`buildStyle`) und lassen sich dort tauschen.

## Ideen für den Ausbau

- FIT-Import (Garmin-Binärformat)
- Konten und Cloud-Sync (z. B. Supabase oder Firebase), Freunde-Feed, Kudos und Kommentare
- Segmente und Bestzeiten, Trainingsbelastung, Herzfrequenzzonen
- Native App-Hülle mit Capacitor für Aufzeichnung im Hintergrund
