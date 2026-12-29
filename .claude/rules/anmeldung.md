---
paths:
  - "server/src/access.ts"
  - "server/src/accessServer.ts"
  - "server/src/trustProxy.ts"
  - "server/src/requestGuard.ts"
  - "server/src/tls.ts"
  - "server/src/dualPort.ts"
  - "server/src/api/**"
  - "shared/sessionIdle.ts"
  - "client/src/sessionWatch.ts"
---
# Anmeldung und Zugriff

Hintergrund: `docs/entwicklung/anmeldung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Wer gilt als was

- **Von außen erreichbar** entscheidet die Lausch-Adresse (`reachableOf`), nie die Adresse einer Anfrage: Ein Proxy auf demselben Rechner sähe sonst aus wie der Rechner.
- **„Vom Rechner selbst“** ist Loopback ohne Proxy-Kopfzeile, allein über `fromThisComputer` in `access.ts`. Auch ein vertrauter Proxy ist nie der Rechner selbst.
- **Proxy-Kopfzeilen machen nur strenger.** Die einzige Stelle, an der sie etwas erlauben, ist `channelOf` (Peer in `NKA_TRUST_PROXY`, genau ein `X-Forwarded-Proto: https`). `trust proxy` von Express bleibt aus, `xfwd` im Vite-Proxy ebenso.
- **Verdorbene `zugang.json`** heißt Einrichtung mit Code, nie offen. Ein unbrauchbares Passwort aus der Umgebung macht aus dem Übergang die Einrichtung.

## Vorschaltung

- **Reihenfolge**: `ACCESS.middleware` nach CSP und Host-Prüfung, vor dem Vermerk „umgezogen“ und vor `express.json()`, damit ungeprüfte Rümpfe nicht gelesen werden.
- **Freie Pfade** sind eine genaue Liste in `gate`; alles andere unter `/api`, `/uploads` und `/healthz` ist geschützt, auch mit Großbuchstaben, doppelten Schrägstrichen oder Prozentkodierung. Die Abo-Adresse des Kalenders gilt nur als genau der rohe Pfad (`CALENDAR_FEED_PATH`).
- **Schreibzugriffe prüfen die Herkunft** auch bei abgeschalteter Host-Prüfung und für login, setup und logout, denn `SameSite=Strict` trennt keine Ports.
- **Was dauerhaft Zugang gibt oder ein Geheimnis nennt** (Zugang, Abo-Adresse, Kopplungscode), fragt in der Route `ownPageRefusal`, unabhängig von Laufzeit und Passwort. Eine neue solche Route gehört dazu.
- **Sitzungen verlängert nur**, was etwas ändert und die Vorschaltung besteht (`touches`). Lesen und abgewiesene Anfragen nie, sonst hielte jeder offene Tab sich angemeldet.

## Schnittstelle /api/v1

- **Ein Schlüssel öffnet nur `/api/v1`**, eine Sitzung öffnet sie nie. Jede andere geschützte Route lehnt eine Anfrage mit Schlüssel ab, auch lokal ohne Passwort.
- **Neue Felder stehen im Schema** (`specs.ts`, je Thema `<thema>Specs.ts`); E-Mail, Telefon, abweichende Anschrift, IBAN und Marktlokation tragen `only('bank', …)`. Notizen gehen nie hinaus; ein Text, der ein anderes Objekt nennen kann, nur bei Zugängen für alle Objekte. Fehler nennen nie Eingabe oder innere Meldung.
- **Schreiben nur über `API_WRITES`** (`access.ts`), Route mit ganzem Pfad in `index.ts`. Es legt nur an, ändert nie; eine Rückfrage der Oberfläche ist hier eine Ablehnung mit `reason`, ohne vorhandene Werte zu nennen (der Zugang darf vielleicht nicht lesen).
- **Gesperrtes Objekt und unbekanntes Objekt** antworten gleich (404).
- **Die Suche liest nur den fertig beschränkten Treffer** (`restrict` vor dem Vergleich, find.ts), auch die Zahl der Treffer. Ein Vergleich mit dem Bestand verriete eine IBAN oder ein gesperrtes Objekt. `permission: null` nur für feste Texte ohne eine Angabe des Vermieters.

## Geheimnisse

- **Nie in Datenbank, Backup, Vorversion oder Umzug**: `zugang.json`, `schnittstelle.json`, `tls/`, Einrichtungscode. Sonst änderte ein Rücksprung das Passwort. Unbekannte Felder in `zugang.json` gehen beim Zurückschreiben verloren, ein neues Feld muss `fileOf` mittragen.
- **Umgebung**: `NKA_WINDOW_KEY`, `NKA_PASSWORD` und `NKA_PASSWORD_FILE` werden gelesen und aus `process.env` gelöscht. Keine Meldung nennt Wert oder Pfad; Code, Schlüssel und Beweis stehen nie im Protokoll.
- **Vergleiche zeitkonstant** (`timingSafeEqual`), Sitzungen und Geräteschlüssel nur als SHA-256 gehalten.
- **Bremse verlangsamt, sie sperrt nie** (`createBrake`): Sonst sperrte ein Gerät im Netz den Vermieter aus. Erst buchen, dann rechnen. Jede Route, die das bisherige Passwort prüft, nutzt dieselbe Bremse; höchstens eine scrypt-Berechnung zugleich (`createHashQueue`).
- **Wettläufe**: Was über eine scrypt-Berechnung hinweg schreibt, prüft danach `changedSince` und schreibt sonst nichts.

## HTTPS und Kopplung

- **Zertifikat** vor dem Binden nur lesen, erst danach erzeugen. Fehlt es, läuft Mietfuchs ohne HTTPS weiter. TLS-Verbindungen gehen als `tls.TLSSocket` an denselben `http.Server`; `https.Server.emit('connection')` scheitert unter Bun.
- **Fristen** für Verbindungen misst `dualPort.ts` selbst, Bun prüft übergebene Verbindungen nicht.
- **Prüfungen schalten die Zertifikatsprüfung nie ab**, sie geben das erzeugte Zertifikat als `ca` mit.
- **Geräteschlüssel** gelten nur über HTTPS (Kanal `tls` oder `proxy`) und nur bei `password`, nie über HTTP.
- **Beweise beim Koppeln** (`expectedProofs`): im Kanal `tls` nur der Fingerabdruck, im Kanal `proxy` auch der Ursprung, in `plain` keiner. Ein Ursprung bindet nur, wenn `originHostRefusal` ihn zulässt, mit `NKA_ALLOWED_HOSTS` strenger als die Host-Prüfung.
- **`NKA_TRUST_PROXY`** nimmt nie `*`, `true`, Zahlen oder sehr weite Netze. Namen werden erst bei einer Anfrage mit Proxy-Kopfzeilen aufgelöst, nie beim Start.
