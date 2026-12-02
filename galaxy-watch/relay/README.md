# Matterwatch-Relay

Ein kleiner Briefkasten zwischen Handy und Uhr. Er ist nötig, weil eine Web-App auf dem Handy nicht direkt mit einer Tizen-Uhr sprechen kann.

- Das Handy legt Touren ab, die Uhr holt sie ab und löscht sie danach.
- Die Uhr legt Aufzeichnungen und Schlafberichte ab, das Handy holt sie ab und löscht sie danach.

**Update-Hinweis:** Falls du das Relay schon vor dem Schlaf-Update bei Cloudflare eingerichtet hast, führe `npx wrangler deploy` einmal erneut aus. Sonst lehnt das Relay Schlafberichte ab.
- Jede Uhr hat einen eigenen 8-stelligen Kopplungscode. Alles verfällt automatisch nach 30 Tagen.

## Kostenlos bei Cloudflare (empfohlen)

Du brauchst ein kostenloses Cloudflare-Konto und Node.js.

```bash
cd relay
npx wrangler login
npx wrangler kv namespace create KV      # ausgegebene id in wrangler.toml eintragen
npx wrangler deploy
```

Danach bekommst du eine Adresse wie `https://matterwatch-relay.DEIN-NAME.workers.dev`. Trage sie an zwei Stellen ein:
- in `galaxy-watch/watch-app/js/config.js` (`relayUrl`), bevor du die Uhr-App installierst
- in der Handy-App unter **⌚ Uhr → Relay-Adresse**

Der kostenlose Plan erlaubt 100.000 Anfragen und 1.000 Schreibvorgänge pro Tag. Das reicht für private Nutzung bei Weitem.

## Lokal / eigener Server

```bash
node galaxy-watch/relay/server.mjs                         # http://localhost:8787 (im Speicher)
PORT=9000 RELAY_FILE=relay.json node galaxy-watch/relay/server.mjs   # mit Datei-Speicher
```

Für die Nutzung von unterwegs muss der Server per HTTPS aus dem Internet erreichbar sein, z. B. hinter einem Reverse-Proxy. Die Handy-App läuft über HTTPS und darf deshalb keine reinen `http://`-Adressen aufrufen (außer `localhost`).

## Datenschutz

Wer den Kopplungscode kennt, kann die gerade im Relay liegenden Touren und Aufzeichnungen lesen. Der Code ist zufällig (ca. 40 Bit). Daten liegen nur so lange im Relay, bis die Gegenseite sie abholt. Brauchst du einen neuen Code: Uhr → Einstellungen → Neuer Kopplungscode.
