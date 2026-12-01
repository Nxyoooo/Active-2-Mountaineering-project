# Höhenflug Watch: Wander- & Bergsteiger-App für die Galaxy Watch Active2

Diese Tizen-App macht die Galaxy Watch Active2 (auch Watch/Active, Gear S3/Sport mit Tizen 4+) zur Navigationsuhr für Touren.
Sie ersetzt **nicht die Firmware**. Das ist bei Samsung-Uhren wegen des signierten Bootloaders nicht möglich und auch nicht nötig.

## Funktionen

- **Touren vom Handy:** In der Höhenflug-Web-App (Seite „Uhr“) eine GPX-Datei importieren, z. B. von Alpenverein aktiv, Komoot oder outdooractive. Dann „An Uhr senden“ tippen und auf der Uhr „Synchronisieren“.
- **Offline-Karte:** Beim Synchronisieren lädt die Uhr den Kartenausschnitt entlang der Route (OpenTopoMap, Zoom 12–16, mit Höhenlinien und Wegen) und speichert ihn. Unterwegs braucht sie kein Handy und kein Netz.
- **Navigation:** Route in Magenta, eigene Spur in Blau, Richtungspfeil, Start/Ziel und Wegpunkte (Hütten, Gipfel).
  - Restdistanz bis zum Ziel, Restaufstieg und Restabstieg, geschätzte Ankunft (Alpenvereins-Formel), nächster Wegpunkt
  - **Abweichungsalarm:** Die Uhr vibriert, sobald du mehr als 40/60/100 m neben der Route bist. Ein Pfeil zeigt zurück zur Route.
  - Vibration bei Ankunft am Ziel
- **Anzeigen** (wischen oder Lünette drehen):
  1. Karte. Die Lünette zoomt, Tippen wechselt zwischen deiner Position und der ganzen Tour.
  2. **Nur Höhe und Puls**, groß, mit Auf-/Abstieg und Pulszone
  3. Daten: Zeit, Distanz, Aufstieg, Abstieg, Verbleibend, Ankunft
  4. Höhenprofil der Tour mit deiner Position
  5. Steuerung: Uhrzeit, GPS-Genauigkeit, Akku, Pause/Weiter, Beenden
- **Barometrische Höhe:** Sie wird automatisch kalibriert, am Routenstart mit der bekannten Höhe, sonst über einen GPS-Mittelwert. Das ist viel genauer als die reine GPS-Höhe.
- **Aufzeichnung** mit GPS, Höhe und Puls. Der Zwischenstand wird laufend gesichert, auch bei einem Absturz. Danach wird sie ans Handy übertragen und dort in 3D abgespielt.
- **Freie Aufzeichnung** ohne Route.
- **Startbildschirm** mit Matterhorn-Foto, Datenseiten im Sportuhr-Stil mit Trennlinien und großen Messwerten.
- **Farben einstellbar:** Akzentfarbe (Gletscher, Alpenglühen, Lärche, Gipfelrot, Gold, Weiß) und Routenfarbe (Magenta, Cyan, Gelb, Rot).
- Die Zurück-Taste während einer Tour schickt die App in den Hintergrund. Die Aufzeichnung läuft weiter.

## Akku sparen

| Einstellung | Wirkung |
|---|---|
| **GPS: Sparsam** | GPS-Punkte werden im Sensor-Chip gesammelt (alle 5 s) und nur alle 2,5 min an die App geliefert. Die Uhr darf dazwischen schlafen. Bei eingeschaltetem Display ortet sie trotzdem live. **Für lange Bergtouren empfohlen.** Nachteil: Der Abweichungsalarm reagiert bei dunklem Display erst mit bis zu 2,5 min Verzögerung. |
| GPS: Genau | Ortung jede Sekunde, die CPU bleibt wach. Genauer, verbraucht aber deutlich mehr Akku. |
| **Puls: Sparsam** | Misst 20 s, dann 100 s Pause |
| **Kartenhelligkeit** | Auf AMOLED-Displays braucht jedes helle Pixel Strom. 35–55 % sparen merklich. |

Außerdem verwendet die App einen schwarzen Hintergrund, zeichnet nur, wenn sich etwas ändert, und zeichnet gar nicht, wenn das Display aus ist. Display-Timeout und „Always On Display“ stellst du in den Uhr-Einstellungen ein. AOD aus spart viel Akku.

Für eine 8-Stunden-Bergtour mit „Sparsam“ sollte der Akku reichen. Messen konnte ich das nicht, deshalb unbedingt vorher bei einer kürzeren Tour testen.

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
tizen install -n Hoehenflug.wgt -- .buildResult
```

Samsung pflegt die Tizen-Uhren nur noch eingeschränkt. Die Werkzeuge funktionieren, das Zertifikat (Schritt 5) ist aber manchmal zäh. Hilft es nicht, Tizen Studio neu starten und das Samsung-Konto neu anmelden.

## Bedienung

1. **Handy:** Höhenflug öffnen → **⌚ Uhr**. Relay-Adresse und Kopplungscode der Uhr eintragen (einmalig).
2. **Handy:** GPX importieren (z. B. von Alpenverein aktiv) → **An Uhr senden**.
3. **Uhr:** Höhenflug → **Synchronisieren** → *Jetzt synchronisieren*. Die Uhr muss Internet haben, über das gekoppelte Handy oder WLAN. Der Download der Karte dauert je nach Tour 1–3 Minuten.
4. **Uhr:** Touren → Tour wählen → **Navigation starten**.
5. Am Ende: Steuerung → Beenden → Speichern. Die Tour wird beim nächsten Synchronisieren hochgeladen.
6. **Handy:** Uhr-Seite → **Abrufen** → die Tour erscheint als Aktivität und lässt sich in 3D abspielen.

## Am PC testen

Die App läuft auch im Browser (ohne Puls und Barometer):

```bash
cd hoehenflug && python3 -m http.server 8080
node relay/server.mjs           # lokales Relay auf :8787
# Browser: http://localhost:8080/watch/?relay=http://localhost:8787  (Fenster 360×360)
```

Pfeiltasten ↑/↓ simulieren die Lünette, ←/→ das Wischen und Esc die Zurück-Taste.

## Hinweise

- Kartendaten: © OpenStreetMap-Mitwirkende, © OpenTopoMap (CC-BY-SA). Bitte nur für eigene Touren laden, keine Massen-Downloads.
- **Navigationshilfe, kein Sicherheitsgerät.** Bei Bergtouren immer Papierkarte oder Handy-App als Backup mitnehmen.
