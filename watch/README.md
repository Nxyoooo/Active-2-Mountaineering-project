# Matterwatch Watch: Wander- & Bergsteiger-App für die Galaxy Watch Active2

Diese Tizen-App macht die Galaxy Watch Active2 (auch Watch/Active, Gear S3/Sport mit Tizen 4+) zur Navigationsuhr für Touren.
Sie ersetzt **nicht die Firmware**. Das ist bei Samsung-Uhren wegen des signierten Bootloaders nicht möglich und auch nicht nötig.

## Funktionen

- **Touren vom Handy:** In der Matterwatch-Web-App (Seite „Uhr“) eine GPX-Datei importieren, z. B. von Alpenverein aktiv, Komoot oder outdooractive. Dann „An Uhr senden“ tippen und auf der Uhr „Synchronisieren“.
- **Offline-Karte:** Beim Synchronisieren lädt die Uhr den Kartenausschnitt entlang der Route (OpenTopoMap, Zoom 12–16, mit Höhenlinien und Wegen) und speichert ihn. Unterwegs braucht sie kein Handy und kein Netz.
- **Navigation:** Route in Magenta, eigene Spur in Blau, Richtungspfeil, Start/Ziel und Wegpunkte (Hütten, Gipfel).
  - Restdistanz bis zum Ziel, Restaufstieg und Restabstieg, geschätzte Ankunft (Alpenvereins-Formel), nächster Wegpunkt
  - **Abweichungsalarm:** Die Uhr vibriert, sobald du mehr als 40/60/100 m neben der Route bist. Ein Pfeil zeigt zurück zur Route.
  - Vibration bei Ankunft am Ziel
- **Anzeigen** (wischen oder Lünette drehen):
  1. Karte mit **Kompassring** am Rand (N, O, S, W, Skalenstriche). Standard ist „Nord oben“. Mit Einstellungen → Kartenausrichtung → **Blickrichtung (Kompass)** dreht sich die Karte über das Magnetometer mit deiner Blickrichtung, und die Buchstaben wandern am Rand mit. Der Sensor läuft nur, solange die Kartenseite bei eingeschaltetem Display sichtbar ist. Für genaue Werte die Uhr waagrecht halten und den Kompass bei Bedarf in den Uhr-Einstellungen kalibrieren (Acht in die Luft zeichnen). Die Lünette zoomt, Tippen wechselt zwischen deiner Position und der ganzen Tour.
  2. **Nur Höhe und Puls**, groß, mit Auf-/Abstieg und Pulszone
  3. Daten: Zeit, Distanz, Aufstieg, Abstieg, Verbleibend, Ankunft
  4. Höhenprofil der Tour mit deiner Position
  5. Steuerung: Uhrzeit, GPS-Genauigkeit, Akku mit **Restlaufzeit-Prognose** aus dem bisherigen Verbrauch der Tour, Pause/Weiter, Beenden
  6. Musik: Play/Pause, Titel vor/zurück, Lautstärke mit der Lünette
- **Barometrische Höhe:** Sie wird automatisch kalibriert, am Routenstart mit der bekannten Höhe, sonst über einen GPS-Mittelwert. Das ist viel genauer als die reine GPS-Höhe.
- **Aufzeichnung** mit GPS, Höhe und Puls. Der Zwischenstand wird laufend gesichert, auch bei einem Absturz. Danach wird sie ans Handy übertragen und dort in 3D abgespielt.
- **Freie Aufzeichnung** ohne Route.
- **Startbildschirm** mit Matterhorn-Foto, Datenseiten im Sportuhr-Stil mit Trennlinien und großen Messwerten.
- **Farben einstellbar:** Akzentfarbe (Gletscher, Alpenglühen, Lärche, Gipfelrot, Gold, Weiß) und Routenfarbe (Magenta, Cyan, Gelb, Rot).
- Die Zurück-Taste während einer Tour schickt die App in den Hintergrund. Die Aufzeichnung läuft weiter.
- **Schlaf-Tracking mit Morgenbericht** (siehe unten).
- **Wettervorhersage** (Menüpunkt **Wetter**, Daten von Open-Meteo, kostenlos und ohne Schlüssel). Wischen oder Lünette:
  1. Jetzt: Temperatur, Wetterlage, gefühlte Temperatur, Wind
  2. Die nächsten Stunden mit Regenwahrscheinlichkeit
  3. 3 Tage mit Höchst- und Tiefstwert
  4. **Bergwetter am Gipfel der zuletzt geladenen Tour**: Temperatur auf Gipfelhöhe, Böen, Nullgradgrenze, Sonnenauf- und -untergang
  - **Gewitterwarnung:** Ist in den nächsten 12 Stunden ein Gewitter vorhergesagt, erscheint ein roter Hinweis, auch auf der Steuerseite während einer Tour.
  - Die Vorhersage wird beim Synchronisieren und beim Öffnen (wenn älter als 1 Stunde) geladen und gespeichert. Am Berg ohne Netz siehst du den letzten Stand mit Uhrzeit.
- **Musiksteuerung:** Menüpunkt **Musik** und als sechste Seite während einer Tour. Mit Play/Pause, vorheriger und nächster Titel, Titel- und Interpretenanzeige. Die Lünette regelt die Lautstärke.
  - Gesteuert wird der Player, der **auf der Uhr** läuft (z. B. Samsung Music oder Spotify auf der Uhr, sofern er die Tizen-Mediensteuerung anbietet). Am besten mit Bluetooth-Kopfhörern an der Uhr. So brauchst du am Berg kein Handy.
  - Musik, die auf dem **Handy** läuft, können Apps von Drittanbietern auf der Uhr nicht steuern. Dafür bleibt Samsungs eingebauter Musik-Controller.

## Schlaf-Tracking

- Die Uhr zeichnet über den **Recorder des Systems** stromsparend Puls (alle 10 Minuten) und Schlafstatus (schläft/wach) auf. Das läuft im Sensor-Chip, auch wenn die App geschlossen ist. Die App muss dafür nur einmal geöffnet worden sein. Ausschalten kannst du es unter Einstellungen → Schlaf-Tracking.
- Morgens öffnet die App beim ersten Start automatisch den **Schlafbericht**. Wische oder drehe die Lünette:
  1. Schlafwert 0–100 im Ring mit Bewertung und Schlafdauer
  2. Hypnogramm mit Tief-, Leicht-, REM-Schlaf und Wachphasen, Einschlaf- und Aufwachzeit
  3. Dauer und Anteil je Phase
  4. Ruhepuls, nächtliche Pulsabsenkung und ein Satz Rückmeldung
  5. Schlafwert der letzten 7 Nächte
- Im Hauptmenü zeigt der Eintrag **Schlaf** den Wert der letzten Nacht.
- Beim Synchronisieren gehen die Berichte ans Handy und erscheinen in der Web-App unter **Schlaf** mit Faktoren und Pulsverlauf.
- Ohne EEG lassen sich Schlafphasen nur schätzen: aus Pulsverlauf, Schlafstatus und dem typischen 90-Minuten-Zyklus. Das ist keine medizinische Messung.
- Die Recorder-Schnittstelle (`startRecorder`/`readRecorderData`) habe ich nach der Tizen-Dokumentation umgesetzt und mit simulierten Daten getestet. Auf einer echten Uhr konnte ich sie nicht prüfen. Liefert deine Uhr keine Daten, zeigt die App das an.

## Akku sparen

| Einstellung | Wirkung |
|---|---|
| **GPS: Smart** (Standard) | GPS-Punkte werden im Sensor-Chip gesammelt (alle 5 s) und nur alle 2,5 min an die App geliefert. Die Uhr darf dazwischen schlafen. Bei eingeschaltetem Display ortet sie live. **Für lange Bergtouren empfohlen.** Nachteil: Der Abweichungsalarm reagiert bei dunklem Display erst mit bis zu 2,5 min Verzögerung. |
| GPS: Genau | Ortung jede Sekunde, die CPU bleibt wach. Am genauesten, verbraucht aber deutlich mehr Akku. |
| GPS: Ultra-Sparen | Wie Smart, aber ein Punkt alle 15 s und Auslieferung alle 5 min. Für sehr lange Touren. |
| **Puls: Sparsam** | Misst 20 s, dann 100 s Pause |
| **Kartenhelligkeit** | Auf AMOLED-Displays braucht jedes helle Pixel Strom. 35–55 % sparen merklich. |

Was die App zusätzlich automatisch macht:
- **Display aus:** kein Zeichnen, kein Sekundentakt, keine laufenden Barometer-Messungen. Die Höhe wird pro GPS-Paket einmal gemessen und zwischen den Messungen zeitlich interpoliert.
- **Speichern in Blöcken:** Statt bei jedem Sichern die komplette Spur zu schreiben, wird nur der letzte Block mit 250 Punkten geschrieben. Bei einer 8-Stunden-Tour sind das rechnerisch 0,7 statt 10 MB. Nach jedem GPS-Paket wird gesichert, damit bei einem Absturz nichts verloren geht.
- **Vereinfachte Route:** Je Zoomstufe werden nur die sichtbar nötigen Routenpunkte gezeichnet, z. B. 121 statt 2.400 bei Zoom 15.
- **Kacheln als Binärdaten** statt Base64: 25 % weniger Speicher und kein Umrechnen beim Anzeigen.
- **Akkustand** wird höchstens einmal pro Minute abgefragt.
- **Keine unnötigen Neuzeichnungen:** Bei Stillstand (z. B. Pause an der Hütte) wird die Karte gar nicht neu gezeichnet. Bei der Kompass-Drehung höchstens etwa 6-mal pro Sekunde und erst ab 3° Änderung. Anzeigen werden nur geschrieben, wenn sich ein Wert ändert.
- **Wetter und Musik sparsam:** Die gespeicherte Vorhersage wird nur einmal eingelesen und pro Minute aufbereitet, der Musik-Player nur alle 3 Sekunden abgefragt.
- Schwarzer Hintergrund und gedimmte Karte, denn auf AMOLED-Displays verbraucht Schwarz keinen Strom.

Display-Timeout und „Always On Display“ stellst du in den Uhr-Einstellungen ein. AOD aus spart viel Akku.

Für eine 8-Stunden-Bergtour mit „Smart“ sollte der Akku reichen. Messen konnte ich das nicht. Teste es deshalb vorher bei einer kürzeren Tour. Die Restlaufzeit-Prognose auf der Steuerseite hilft dabei.

## Installation auf der Uhr

Du brauchst einen PC mit **Tizen Studio** (kostenlos).

1. **Relay einrichten** (siehe `../relay/README.md`) und die Adresse in `js/config.js` bei `relayUrl` eintragen.
2. **Tizen Studio** installieren: https://developer.tizen.org/development/tizen-studio/download
   Im **Package Manager** unter „Extension SDK“ die **Samsung Certificate Extension** und **Samsung Wearable Extension** installieren, außerdem unter „Main SDK“ das Profil **Wearable 4.0**.
3. **Entwicklermodus auf der Uhr:** Einstellungen → Uhr-Info → Software → **Softwareversion 5× antippen**. Danach unter Einstellungen → Uhr-Info → **Debugging** einschalten. Uhr und PC müssen im selben WLAN sein. Die IP der Uhr steht unter Uhr-Info → Software / WLAN-Details.
4. In Tizen Studio: **Tools → Device Manager → Remote Device Manager → +** und die IP der Uhr mit Port **26101** eintragen, dann verbinden. Auf der Uhr die Verbindung erlauben.
5. **Zertifikat:** Tools → Certificate Manager → **+** → *Samsung* → Gerätetyp *Mobile/Wearable* → mit Samsung-Konto anmelden. Die Geräte-ID (DUID) der verbundenen Uhr wird automatisch übernommen.
6. **Projekt importieren:** File → Import → Tizen → *Tizen Project* → diesen `watch`-Ordner wählen (Profil *wearable-4.0*). Alternativ ein neues „Basic UI“-Web-Projekt für Wearable anlegen und alle Dateien aus diesem Ordner hineinkopieren.
7. Rechtsklick aufs Projekt → **Run As → Tizen Web Application**. Die App landet auf der Uhr.
8. Beim ersten Start fragt die Uhr nach Standort und Gesundheitsdaten. Beides erlauben.

Alternativ geht es per Kommandozeile mit dem Tizen-CLI. Den Profilnamen legst du im Certificate Manager fest:

```bash
tizen build-web -- .
tizen package -t wgt -s MEIN_PROFIL -- .buildResult
sdb connect <IP-der-Uhr>:26101
tizen install -n Matterwatch.wgt -- .buildResult
```

Samsung pflegt die Tizen-Uhren nur noch eingeschränkt. Die Werkzeuge funktionieren, das Zertifikat (Schritt 5) ist aber manchmal zäh. Hilft es nicht, Tizen Studio neu starten und das Samsung-Konto neu anmelden.

## Bedienung

1. **Handy:** Matterwatch öffnen → **⌚ Uhr**. Relay-Adresse und Kopplungscode der Uhr eintragen (einmalig).
2. **Handy:** GPX importieren (z. B. von Alpenverein aktiv) → **An Uhr senden**.
3. **Uhr:** Matterwatch → **Synchronisieren** → *Jetzt synchronisieren*. Die Uhr muss Internet haben, über das gekoppelte Handy oder WLAN. Der Download der Karte dauert je nach Tour 1–3 Minuten.
4. **Uhr:** Touren → Tour wählen → **Navigation starten**.
5. Am Ende: Steuerung → Beenden → Speichern. Die Tour wird beim nächsten Synchronisieren hochgeladen.
6. **Handy:** Uhr-Seite → **Abrufen** → die Tour erscheint als Aktivität und lässt sich in 3D abspielen.

## Am PC testen

Die App läuft auch im Browser (ohne Puls und Barometer):

```bash
cd Active-2-Mountaineering-project && python3 -m http.server 8080
node relay/server.mjs           # lokales Relay auf :8787
# Browser: http://localhost:8080/watch/?relay=http://localhost:8787  (Fenster 360×360)
```

Pfeiltasten ↑/↓ simulieren die Lünette, ←/→ das Wischen und Esc die Zurück-Taste.

## Hinweise

- Kartendaten: © OpenStreetMap-Mitwirkende, © OpenTopoMap (CC-BY-SA). Bitte nur für eigene Touren laden, keine Massen-Downloads.
- **Navigationshilfe, kein Sicherheitsgerät.** Bei Bergtouren immer Papierkarte oder Handy-App als Backup mitnehmen.
