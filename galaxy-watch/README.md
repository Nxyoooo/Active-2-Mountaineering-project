# Galaxy-Watch-Software (separat)

Dieser Ordner enthält die Software für die **Galaxy Watch Active2** und ist **unabhängig von der Web-App** im Hauptordner.
Die Web-App (Übersicht, 3D-Wiedergabe, Statistik, Ausrüstung usw.) braucht nichts aus diesem Ordner, und dieser Ordner braucht nichts aus der Web-App.

| Ordner | Inhalt |
|---|---|
| [`watch-app/`](watch-app/README.md) | Tizen-App für die Uhr: Offline-Karte, Routen-Navigation, barometrische Höhe, Puls, Schlaf-Tracking, Bergwetter, Musiksteuerung |
| [`relay/`](relay/README.md) | Kleiner Briefkasten-Server (Cloudflare Worker oder Node), über den Uhr und Handy Daten austauschen |

## Was sich geändert hat

- Die Web-App hat **keine Seite „Uhr“ und keine Seite „Schlaf“** mehr. Touren an die Uhr senden, Aufzeichnungen und Schlafberichte abholen gehört nicht mehr zur Web-App.
- Als Schnittstelle zwischen Uhr und Web-App bleibt das offene **GPX-Format**: Aufzeichnungen der Uhr lassen sich als GPX in die Web-App importieren, und jede Aktivität der Web-App lässt sich als GPX exportieren.
- Die frühere Handy-Seite für Kopplung, Tour-Versand und Schlafbericht liegt in der Git-Historie (Commit `ff251c5`, Dateien `js/watch.js`, `js/sleep.js`, `js/sleep-core.js`). Wer die direkte Kopplung wieder braucht, kann sie von dort als eigenes Projekt übernehmen.

## Installation auf der Uhr

Siehe [`watch-app/README.md`](watch-app/README.md). Kurzfassung (Windows): `watch-app/install.bat` ausführen.
