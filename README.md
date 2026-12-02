# Matterwatch – Aktivitäten in 3D

Ein Aktivitäten-Tracker im Stil von Sport-Apps wie Strava, der jede Tour auf einer **3D-Satellitenkarte mit echtem Gelände abspielt**.
Gedacht für 28 Sportarten: Laufen, Trailrun, Wandern, Bergsteigen, Klettersteig, Klettern, Rad, Gravel, MTB, E-Bike, Skitour, Ski alpin, Snowboard, Langlauf, Schneeschuh, Schwimmen, Kajak & SUP, Segeln, Gleitschirm und Training ohne GPS (Kraft, Bouldern, Yoga, Indoor-Rad, Laufband, Ball- und Rückschlagsport).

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
- Import von **GPX**, **TCX** und **FIT** (Garmin, Wahoo, Coros, Suunto, Polar, Zwift, Komoot, Strava-Export …), auch mehrere Dateien und per Drag & Drop. FIT-Dateien ohne GPS (z. B. Krafttraining, Laufband) werden als Einheit ohne Karte mit Dauer, Distanz und Puls übernommen.
- **Eintragen ohne GPS:** Halle, Kraft, Yoga, Bouldern oder nachgetragene Touren mit Dauer, Distanz, Aufstieg, Puls und Anstrengung
- Suche nach Name, Beschreibung und Sportart
- Herzfrequenz, Trittfrequenz und Leistung aus den GPX-Extensions
- Fehlende Höhen werden aus dem Geländemodell ergänzt; „Höhen korrigieren“ ersetzt verrauschte GPS-Höhen
- Statistiken: Distanz, Bewegungs- und Gesamtzeit, Auf- und Abstieg (mit Rausch-Filter), höchster/tiefster Punkt, Ø/max. Tempo, Puls
- Kilometer-Splits mit Balken
- Sportart wird aus der Datei gelesen oder aus Tempo und Höhenmetern geraten
- Bearbeiten (Name, Sportart, Ausrüstung, Anstrengung, Beschreibung), GPX-Export, Löschen
- **Bergsport-Kennzahlen:** Aufstiegsrate (Hm/h), Zeit im Anstieg, schnellste 100/500/1.000 Hm am Stück
- **Bestzeiten** je Aktivität: 1 km, 5 km, 10 km, Halbmarathon, Marathon (Laufen und Rad)

**Training**
- **Pulszonen** (Z1–Z5) aus maximalem Puls und Ruhepuls im Profil, Zeit je Zone in der Detailansicht
- **Trainingsbelastung** je Einheit (TRIMP aus Puls, sonst aus Anstrengung 1–10 × Dauer geschätzt) und **Kalorien**
- **Fitness, Ermüdung und Form** (42- und 7-Tage-Schnitt) mit Einschätzung, z. B. „Erholt“ oder „Überlastet – Ruhetag einplanen“

**Statistik** (Seite **Statistik**)
- Jahresbilanz mit Vergleich zum Vorjahr, Filter nach Jahr und Sportart
- Aktivitätskalender als Heatmap, Monatsbalken (Distanz, Zeit, Höhenmeter) mit Vorjahreslinie
- Anteil je Sportart, Serien (Wochen und Tage in Folge aktiv), Bestzeiten, höchste Punkte

**Ausrüstung** (Seite **Ausrüstung**)
- Schuhe, Räder, Ski, Bergausrüstung mit Kilometerstand, Startwert und Verschleißgrenze
- Standard-Ausrüstung je Sportart wird neuen Aktivitäten automatisch zugeordnet, Hinweis in der Übersicht bei erreichter Grenze

**Übersicht**
- Wochenbilanz mit **Wochenzielen** (Distanz, Höhenmeter, Trainingszeit) und Belastung, Diagramm der letzten 12 Wochen, Formkarte
- **Persönliche Rekorde** (längste Strecke, meiste Höhenmeter, höchster Punkt, längste Dauer)
- Summen je Sportart, Filter nach Sportart

**Design & Einstellungen**
- Hell, Dunkel oder automatisch nach System, dazu 6 Akzentfarben (Gletscher, Enzian, Alpenglühen, Lärche, Gipfelrot, Gold)
- Startbildschirm mit Matterhorn-Foto (abschaltbar), Matterhorn-Logo
- Seitenleiste am PC, Tab-Leiste am Handy, Messwerte in Sportuhr-Schrift
- Standard für Kartenstil, Spurfärbung und Überhöhung
- Profil (Gewicht, maximaler Puls, Ruhepuls) für Zonen, Belastung und Kalorien
- Sicherung aller Aktivitäten und der Ausrüstung als JSON exportieren und wieder importieren

**Aufzeichnen**
- GPS-Aufzeichnung direkt im Browser mit Start/Pause/Weiter/Beenden, Live-Karte und Wake-Lock (Bildschirm bleibt an)
- Der Zwischenstand wird gesichert. Ein Neuladen der Seite verliert die Aufzeichnung nicht.
- Hinweis: Browser zeichnen bei gesperrtem Bildschirm nicht zuverlässig auf. Lange Touren besser mit Uhr oder Handy-App aufzeichnen und als GPX/FIT importieren.
- Live-Anzeige von Zeit, Distanz, Tempo, Höhe und Aufstieg; beim Speichern Ausrüstung und Anstrengung angeben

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

## Galaxy Watch (separat)

Die Software für die **Galaxy Watch Active2** (Tizen-App und Relay) liegt getrennt im Ordner [`galaxy-watch/`](galaxy-watch/README.md) und ist nicht mehr Teil der Web-App.
Die Web-App hat keine Seiten „Uhr“ und „Schlaf“ mehr. Aufzeichnungen der Uhr kommen als GPX in die Web-App. Daten aus der früheren Kopplung bleiben in der Sicherung erhalten.

## Aufbau

```
index.html            App-Gerüst
css/style.css         Design (hell/dunkel, responsiv)
js/app.js             Shell, Routing, Übersicht, Detailansicht, Import, Eintragen, Aufzeichnen, Video
js/ui.js              Gemeinsame Bausteine: Messwerte, Toasts, Dialoge, Download, Anstrengung
js/stats.js           Seite „Statistik“: Jahresbilanz, Heatmap, Monate, Fitness & Form, Bestzeiten
js/gear.js            Seite „Ausrüstung“: Kilometerstand, Verschleiß, Standard je Sportart
js/training.js        Pulszonen, Trainingsbelastung, Kalorien, Fitness/Ermüdung/Form
js/settings.js        Einstellungen (Darstellung, Profil, Karte, Ziele, Daten)
js/sports.js          28 Sportarten in Gruppen, Erkennung aus Datei-Typen
js/fit.js             FIT-Parser (Garmin-Binärformat)
js/theme.js           Hell/Dunkel und Akzentfarben
js/brand.js           Matterhorn-Logo
js/icons.js           Icons (Tabler Icons, Inline-SVG)
js/prefs.js           gemeinsame Einstellungen (Karte, Wochenziele, Profil)
js/map3d.js           MapLibre-Karte, 3D-Gelände, Spur-Layer, Player + Kamerasteuerung
js/geo.js             Distanzen, Höhenmeter, Tempo, Steigung, Splits, Bestzeiten, Aufstiegsrate
js/parsers.js         GPX/TCX/FIT lesen, GPX schreiben
js/elevation.js       Höhen aus Terrarium-DEM-Kacheln auslesen
js/charts.js          Höhenprofil, Wochen-Diagramm, Routen-Vorschau (Canvas/SVG)
js/recorder.js        GPS-Aufzeichnung (Geolocation API)
js/demo.js            Demo-Touren, Training ohne GPS und Beispiel-Ausrüstung
js/db.js              IndexedDB-Speicher (Metadaten, Spuren, Ausrüstung getrennt)
sw.js, manifest.webmanifest   PWA (installierbar, App-Dateien offline)
img/                  Matterhorn-Foto, Logo und App-Icons
vendor/maplibre/      MapLibre GL JS 5.24.1 (BSD-3-Clause)
vendor/fonts/         Inter und Barlow Semi Condensed (SIL Open Font License)
galaxy-watch/         Separate Software für die Galaxy Watch (Tizen-App + Relay)
```

## Datenquellen und Lizenzen

- Karte: [MapLibre GL JS](https://maplibre.org) (BSD-3)
- Satellitenbilder: Esri World Imagery. Die freie Nutzung ist für nicht-kommerzielle bzw. geringe Nutzung gedacht. Für ein echtes Produkt einen eigenen Anbieter mit API-Key nehmen (z. B. MapTiler, Mapbox oder Esri Developer).
- Gelände: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, offen)
- Topo-Karte: © OpenStreetMap-Mitwirkende, © OpenTopoMap (CC-BY-SA)
- Icons: [Tabler Icons](https://tabler.io/icons) (MIT)
- Schriften: Inter und Barlow Semi Condensed (SIL Open Font License)
- Matterhorn-Foto: vom Projektinhaber bereitgestellt

Die Kartenquellen stehen in `js/map3d.js` (`buildStyle`) und lassen sich dort tauschen.

## Ideen für den Ausbau

- Konten und Cloud-Sync (z. B. Supabase oder Firebase), Freunde-Feed, Kudos und Kommentare
- Segmente (Bestzeiten auf festen Streckenabschnitten), Routenplaner
- Fotos zu Aktivitäten, Gipfelbuch
- Native App-Hülle mit Capacitor für Aufzeichnung im Hintergrund
