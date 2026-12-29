# Anmeldung und Zugriff

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Anmeldung (#528)

Kern ohne Server in [access.ts](../../server/src/access.ts) (Zustand, Hash, Code, Sitzungen, Bremse, Entscheidung `gate`), Vorschaltung
und Routen unter `/api/auth` in [accessServer.ts](../../server/src/accessServer.ts), eingehängt in index.ts. Entwurf mit Begründungen
und Quellen (OWASP): docs/superpowers/specs/2026-11-07-anmeldung-design.md. Schritt 1 ohne HTTPS: Über HTTP lesen
Geräte im Netz Passwort und Cookie mit (hingenommen bis Schritt 2), und alles auf einem Rechner ist eine
Vertrauenszone (andere Dienste auf anderem Port bekommen das Cookie).

- **Von außen erreichbar entscheidet die Lausch-Adresse** (`reachableOf(NKA_HOST)`: nur Loopback ist `local`, ohne
  Angabe `network`), nie die Adresse einer Anfrage (ein Proxy auf demselben Rechner sähe aus wie der Rechner). Docker
  lauscht im Container auf allen Karten, also `network`, auch mit `-p 127.0.0.1:…`.
- **`NKA_AUTH`** `auto` (leer), `on` (auch lokal, dann ohne Übergang), `off` (aus, für Docker mit `-p 127.0.0.1:…`
  oder einen Proxy mit eigener Anmeldung); ein anderer Wert verhindert den Start wie bei `NKA_HOST`. Gesetzt heißt
  `envFixed`, die Karte zeigt nur an. Das installierte Fenster löscht ein geerbtes `NKA_AUTH` (`serverEnv`, wie die Testgriffe).
- **Zustände** (`AccessView`): `setup`, `password`, `off` aus `zugang.json`, dazu `transition` (Übergang) und `none`
  (lokal ohne Datei, nichts entschieden). `initialAccess` beim Start, vor dem Öffnen der Datenbank (`hasStock` danach
  wäre immer wahr): Eine Datei gilt; eine verdorbene heißt `setup` (streng, nie offen, im Protokoll). Ohne Datei im
  Netz **Stufe A** (0.17.0): ohne Bestand `setup` (Datei wird geschrieben; sichere Voreinstellung für Docker, #447),
  mit Bestand `transition`: offen wie bisher, Hinweis in Oberfläche und Protokoll, Code zum Festlegen. **Stufe B**
  (Pflicht, `stage: 'B'`) ist eine eigene kleine PR vor 1.0.0-rc.1.
- **Dateien im Datenordner**: `zugang.json` (`version`, `mode`, `instance` aus 6 Hex für den Cookie-Namen, `hash`
  `scrypt$17$8$1$…`, `changedAt`; 0600, Zwischendatei und Umbenennen wie secrets.json), `einrichtungscode.txt`
  (solange `setup`, Übergang oder `off` im Netz; neu je Start, danach gelöscht), `passwort-zuruecksetzen`. **Nie in
  der Datenbank**: nicht im Backup, nicht in Vorversionen, nicht im Umzug, ein Rücksprung ändert das Passwort nicht.
  Unbekannte Felder in `zugang.json` gehen beim Zurückschreiben verloren; `devices` trägt `fileOf` mit (Kopplung, unten).
- **HTTPS auf demselben Port** (Schritt 2, [tls.ts](../../server/src/tls.ts), [dualPort.ts](../../server/src/dualPort.ts)): `tls/mietfuchs.key` (0600) und
  `tls/mietfuchs.crt` im Datenordner, vor dem Binden nur gelesen, fehlend erst danach erzeugt (#244: ein zweiter Start
  rührt den Ordner nicht an; ein umgezogener Ordner bekommt keins). ECDSA P-256, CN „Mietfuchs“, subjectAltName localhost, 127.0.0.1, ::1
  (ältere ohne bleiben gültig), 30 Jahre, über `selfsigned`; wie `zugang.json` nie im Backup, in Vorversionen oder im Umzug. Der äußere `net`-Server liest das erste
  Byte (`0x16` = TLS) und reicht ein `tls.TLSSocket` bzw. die rohe Verbindung an **denselben** `http.Server`; nicht
  `https.Server.emit('connection')`, das scheitert unter Bun. Ohne Zertifikat eine Zeile „HTTPS ist nicht verfügbar …“
  auf der Fehlerausgabe, TLS-Verbindungen werden geschlossen, nie ein Abbruch. `/healthz` nennt `tls`. **Fristen**: Der
  innere `http.Server` lauscht nie selbst; damit Node `headersTimeout`/`requestTimeout` prüft, meldet er 'listening'
  mit dem äußeren. Unabhängig von der Laufzeit (Bun prüft übergebene Verbindungen nicht) eigene Uhren: 10 s bis zum
  ersten Byte und bis zum Ende des Handshakes; je Anfrage eine Uhr ab Beginn (Übergabe bzw. Ende der vorigen Antwort),
  `headersTimeout` bis zu den Kopfzeilen, `requestTimeout` bis zum ganzen Rumpf, dann 408 bzw. Schluss. Die Antwort
  selbst darf länger dauern (wie bei Node).
  Prüfungen schalten die Zertifikatsprüfung nie ab (CodeQL): `httpsFetch(…, { ca: serverCa(dataDir) })` bzw. `ca` mit
  dem erzeugten PEM, Adresse 127.0.0.1.
- **Passwort** 15 bis 128 Zeichen nach NFC (Codepunkte), abgelehnt nur ein wiederholtes Zeichen und „mietfuchs“;
  scrypt N = 2^17, r = 8, p = 1, Salz 16, Schlüssel 32, Vergleich mit `timingSafeEqual`; `needsRehash` rechnet nach
  angehobenen Parametern bei der nächsten Anmeldung neu. **Höchstens eine Berechnung zugleich** (`createHashQueue`,
  128 MiB je Berechnung). **Code**: 12 aus 31 Zeichen ohne 0/O/1/I/L (gut 59 Bit), in Vierergruppen, Eingabe ohne
  Groß/Klein, Bindestrich und Leerzeichen, zeitkonstant über SHA-256 verglichen, nach Gebrauch verbraucht.
- **Vorschaltung** `ACCESS.middleware` nach CSP und Host-Prüfung, **vor** dem Vermerk „umgezogen“ (Anmelden geht
  auch dort) und vor `express.json()` (ungeprüfte Rümpfe werden nicht gelesen, `req.resume()`); `/api/auth/*` mit
  eigenem `express.json({ limit: '4kb' })`. **Pfade wie Express** (Express 5, `caseSensitive: false`, `strict: false`):
  geschützt ist, was klein, ohne doppelte und ohne End-Schrägstriche, roh oder bis dreimal entschlüsselt auf
  `/^\/(api|uploads|healthz)(\/|$)/` passt; frei nur genau `GET /api/auth`, `POST …/login`, `…/setup`, `…/logout`,
  `…/pair` und `GET /healthz`, dazu `GET`/`HEAD` auf genau den rohen Pfad der Abo-Adresse des Kalenders
  (`CALENDAR_FEED_PATH`, `/^\/api\/calendar\/[0-9a-f]{64}\.ics$/`, unverändert: kein Vergleich nach `normalPath`, keine
  Kodierung, kein End-Schrägstrich; geschützt wird sie durch ihr Geheimnis, siehe „Kalender“). Übrige `GET`/`HEAD` (Oberfläche, Skripte, Manifest) sind frei. Sonst 401 mit `login: true` bzw.
  `setup: true`, auch für `/uploads`, Backup, Update und die ND-JSON-Ströme. `Cache-Control: no-store` auf geschützten
  Pfaden, solange die Anmeldung gilt.
- **Wann sie gilt** (`gateActive`): nicht bei `NKA_AUTH=off`, `off`, Übergang und `none`; sonst bei `required` (Netz
  oder `on`). Lokal lauschend mit Passwort nur für Anfragen mit **Proxy-Kopfzeilen** (`Forwarded`, `X-Forwarded-For`,
  `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Real-IP`, `Via`, `proxyHeadersPresent`; eine gefälschte macht nur strenger). Lokal ohne Passwort schreibt der erste
  Abruf über einen Proxy einmal je Start ins Protokoll und schaltet auf den Hinweis des Übergangs mit Code
  (`noticeProxy`); nach dem Zurücksetzen gilt lokal über Proxy auch die Einrichtung (`proxyStrict`). Ein Proxy ohne
  solche Kopfzeilen bleibt unerkannt (hingenommen, dafür `NKA_AUTH=on`). `trust proxy` bleibt aus.
- **Vom Rechner selbst** heißt Loopback **und keine Proxy-Kopfzeile**, gleich welcher Peer (`fromThisComputer` in
  access.ts, die eine Stelle): Ein Proxy auf demselben Rechner (Caddy, nginx; Peer 127.0.0.1) reichte sonst jede Anfrage
  aus dem Netz als „von hier“ weiter. Das gilt für den vollen `/healthz` (auch während des Startens), `POST /api/quit`
  ohne Sitzung, den Fensterschlüssel, `codeFile` in `GET /api/auth`, `AT_THIS_COMPUTER`, den Update-Stand und die
  Umzugsrouten (index.ts, `fromThisComputer(req)`). Auch ein vertrauter Proxy (`NKA_TRUST_PROXY`) ist nie der Rechner
  selbst. **`npm run dev`**: Der Proxy von Vite (http-proxy-3) setzt `X-Forwarded-*` nur mit `xfwd: true`, das
  client/vite.config.ts nicht setzt (nachgemessen mit Vite 8.3.5: am Server kommen nur die Kopfzeilen des Browsers an);
  so bleibt der Dev-Server „vom Rechner selbst“. Wer dort `xfwd` einschaltet, bekommt den gekürzten `/healthz` und die
  Anmeldung auch lokal.
- **`/healthz`** vom Rechner selbst oder mit Sitzung voll (HEALTHCHECK, `instanceGuard`), sonst nur `{ app, status }`
  mit demselben Statuscode (`res.locals.shortHealth`). **Beenden vom Rechner**: `POST /api/quit` vom Rechner selbst
  geht ohne Sitzung (Fenster aus dem Hauptprozess, `quit-old` des Umzugs, Server eines früheren Starts), mehr nicht.
  `AT_THIS_COMPUTER` und der Umzug bleiben zusätzlich (siehe „API“).
- **Origin bei Schreibzugriffen**, solange die Anmeldung gilt, auch bei abgeschalteter Host-Prüfung (Docker, npm) und
  für login/setup/logout: Ist `Sec-Fetch-Site` da, geht nur `same-origin` (oder `none`); sonst `Origin` gegen `Host`,
  den ersten `X-Forwarded-Host` oder `NKA_ALLOWED_HOSTS` (`null` abgelehnt); fehlt beides, ist es kein Browser, und
  die Sitzung entscheidet. 403 „Änderungen nimmt Mietfuchs nur von seiner eigenen Seite an.“ Im Übergang und bei `off`
  im Netz werden nur `cross-site`/`same-site` abgewiesen (`exposedOpen`). Grund: `SameSite=Strict` trennt keine Ports.
- **Bremse** (`createBrake`): **verlangsamen, nie sperren**, sonst sperrte ein Gerät im Netz den Vermieter aus. Erst
  buchen, dann rechnen, bei Erfolg zurückgenommen; je Adresse ein laufender Versuch, insgesamt zwei, darüber 429 mit
  `Retry-After`. Je Adresse (IPv6 voll, nicht je /64; IPv4 in IPv6 als IPv4) ab dem fünften Versuch 1 s, verdoppelt
  bis **60 s** (nicht 15 min wie im Entwurf: geteilte Adressen hinter Proxy oder Docker Desktop); ab 20 Fehlversuchen
  in 15 Minuten über alle Adressen 1 s mehr je Berechnung. Code, Passwort und Koppeln zählen getrennt; dieselbe Bremse für jede
  Route, die das bisherige Passwort prüft. Protokoll mit Adresse (die ersten fünf, dann jede Zweierpotenz); die erste
  Anmeldung danach nennt die Zahl (`failedAttempts`, auch fehlgeschlagene Kopplungen).
- **Sitzungen** (`createSessions`): 32 Zufallsbytes, im Speicher nur als SHA-256, höchstens 50, 30 min ohne Anfrage,
  höchstens 8 h (`SESSION_MAX_HOURS`), ein Neustart meldet alle ab, neue Kennung bei jeder Anmeldung. **Verlängert wird nur
  durch Anfragen, die etwas ändern und die Vorschaltung bestehen** (#774, `touches` in accessServer.ts: alles außer
  GET/HEAD/OPTIONS; geprüft wird erst ohne Verlängerung, verlängert erst nach `decision.pass`, eine abgewiesene Anfrage
  verlängert nie), darunter die
  Aktivitätsmeldung `POST /api/auth/activity`, die die Oberfläche bei Tastatur- und Zeigereingaben höchstens alle zwei
  Minuten schickt (client/src/sessionWatch.ts). **Lesen verlängert nie** (`check(token, { touch: false })`): vorher
  verlängerte jede Anfrage mit Cookie, auch Hintergrundabfragen (Stand des Backups beim Fokus, Vorschaubilder,
  Skripte), und hielt so jeden offenen Tab angemeldet. `GET /api/auth` nennt mit Sitzung im Browser `session: { endsInMs,
  idleMs }` (Rest ohne Nutzung, nie die Kennung; nicht für Fenster und gekoppelte Fenster, die nie ablaufen) und mit
  Passwort `idleMinutes`, nur einer Anfrage, die verwalten darf (`mayManage`). **Automatisch abmelden nach** (`PUT /api/auth/idle`, `{ minutes }`): nur die Stufen aus
  shared/sessionIdle.ts (15, 30, 60, 120, 240, 480 Minuten, kein „nie“, keine über der Höchstdauer), nur bei `password`
  (sonst 409, auch bei `NKA_AUTH=off`; bei `NKA_AUTH=on` bedienbar), nur wer verwalten darf (`mayManage`), Herkunft wie
  jede Route. Gespeichert als `idleMinutes` in `zugang.json` (wie Hash und Geräte: Einrichtung dieses Servers, nie im
  Backup, nicht in Vorversionen, nicht im Umzug; ein fremder Wert gilt als Voreinstellung, nicht als verdorben), ohne
  `generation` und mit unverändertem `changedAt`; Zurücksetzen und Ausschalten nehmen die Voreinstellung. Gilt sofort
  für alle Sitzungen ab ihrer nächsten Nutzung (`createSessions` fragt `idleMs` je Prüfung); kürzer gestellt endet eine,
  die nach der neuen Zeit schon abgelaufen wäre. Eine Zeile im Protokoll, kein Eintrag im Verlauf (die Anmeldung steht
  nicht in der Datenbank). Testgriff `NKA_TEST_SESSION_MINUTE_MS` (Länge einer Minute der Abmeldezeit). Cookie `mietfuchs_<instance>` mit
  `HttpOnly; SameSite=Strict; Path=/`, ohne Domain und Max-Age, `Secure` nur hinter HTTPS (`viaHttps`:
  `X-Forwarded-Proto`, `Forwarded: proto=https`, `Origin` mit `https:` oder die eigene Verbindung, `req.socket.encrypted`). Bei mehreren Cookies gleichen Namens zählt
  jeder Wert (`cookieValues`). Passwort ändern, ausschalten und „Auf allen Geräten abmelden“ verlangen das bisherige
  Passwort; danach sind alle anderen Sitzungen weg, die eigene ist erneuert.
- **Routen**: `GET /api/auth` (`mode`, `required`, `signedIn`, `window`, `device` (gekoppeltes Fenster), `reachable`, `envFixed`, `minLength`,
  `runtime`; `codeFile` mit vollem Pfad nur für Loopback und Fenster, von außen `codeFileName`), `POST …/setup`
  (`{ code, password }` oder `withoutPassword`, nur in `setup`, Übergang und `off`; falscher Code 400, fehlender 403,
  bei `password` 409; „ohne Passwort“ ergibt `off` und sofort einen neuen Code, zurück nur mit Code oder Fenster),
  `…/login`, `…/logout`, `PUT …/password`, `…/off`, `…/logout-all` (je `{ current }`). Bei `NKA_AUTH=off` 409.
- **Passwort aus der Umgebung** (`readEnvPassword` in access.ts, `applyEnvPassword` in accessServer.ts): `NKA_PASSWORD_FILE`
  (Docker Secrets, Zeilenumbrüche am Ende fallen weg) vor `NKA_PASSWORD`, leer heißt nicht gesetzt. index.ts liest beide
  und löscht sie aus `process.env` (wie den Fensterschlüssel) und übernimmt nach `start`, vor der ersten Anfrage. Nur
  solange nichts entschieden ist (`setup`, Übergang, `none`; auch gleich nach einem Zurücksetzen beim Start), nicht bei
  `password` und `off` aus `zugang.json` und nie bei `NKA_AUTH=off`; geprüft wie in der Oberfläche (`passwordProblem`).
  **Unbrauchbar** (Datei fehlt oder leer, zu kurz …): eine Zeile auf der Fehlerausgabe, und ein Übergang wird zur
  Einrichtung mit Code (wer ein Passwort vorgibt, will Schutz). Keine Meldung nennt den Wert, auch nicht den Pfad (wer
  die Variablen verwechselt, hätte dort das Passwort); ein BOM am Anfang fällt weg. Das installierte Fenster löscht beide (`serverEnv`); Tests und Skripte
  leeren sie (`startServerIn`/`startServerRaw`). Geprüft in access.test.ts und api-anmeldung.test.ts.
- **Zurücksetzen** über die Datei `passwort-zuruecksetzen` (nur eine Datei zählt, nie ihr Inhalt): geprüft beim
  Start, vor Anmeldung und Einrichtung und höchstens einmal je Sekunde bei einer Anfrage (`checkReset`). Ergibt `setup`
  mit neuem Code im Protokoll, meldet alle ab, löscht gekoppelte Fenster und Zugänge für andere Programme (#1244), leert die Bremse und löscht die Datei; lässt sie sich nicht löschen,
  sagt es das Protokoll einmal.
- **Fensterschlüssel**: Das Fenster erzeugt je Start 32 Bytes und reicht sie als `NKA_WINDOW_KEY`; index.ts liest und
  löscht ihn aus `process.env`, kein Kindprozess erbt ihn. Die Seite trägt `X-Mietfuchs-Window` über
  `onBeforeSendHeaders`, der Hauptprozess über `serverFetch` (scripts/CLAUDE.md, Programmfenster). Wirksam nur bei
  `IN_WINDOW`, vom Rechner selbst (`fromThisComputer`), zeitkonstant (`atWindow`): Das Fenster gilt als angemeldet,
  richtet ohne Code ein und ändert ohne bisheriges Passwort. Über die Adresse einer Netzwerkkarte wirkungslos; dafür
  gibt es die Kopplung mit Geräteschlüssel (nächster Punkt).
- **Programmfenster koppeln** (Schritt 2, Entwurf docs/superpowers/specs/2026-11-09-kopplung-fenster-design.md, Abschnitt
  2): nur bei `password` mit HTTPS, also eigenem Zertifikat oder gesetztem `NKA_TRUST_PROXY` (sonst 409 „Legen Sie
  zuerst ein Passwort fest.“). `POST /api/auth/pairing`
  (angemeldet) gibt `{ code, expiresAt }`: Code wie der Einrichtungscode, 10 Minuten (`PAIRING_MINUTES`), nur im
  Speicher, einer zugleich, `DELETE` verwirft ihn. `POST /api/auth/pair` (frei, Bremse Art `pair`, nur über HTTPS, siehe
  „Kopplung über einen Proxy“) nimmt `{ name, proof }` mit `proof` = `pairingProof(code, certSha256)` (HMAC-SHA256,
  Schlüssel der normalisierte Code, Nachricht `mietfuchs-kopplung:` + SHA-256 des DER) oder über einen vertrauten Proxy
  `originProof(code, origin)`; der Code wird in derselben synchronen Prüfung verbraucht
  (zwei gleichzeitige ergeben ein Gerät), falsch und abgelaufen sind dieselbe 400. Antwort `{ id, deviceKey, version, confirm }`
  (32 Zufallsbytes); `confirm` = `pairingConfirmation(code, proof, id)` (HMAC-SHA256 mit dem Code über
  `mietfuchs-kopplung:bestaetigt:` + Beweis + `:` + id, hex) zeigt dem Fenster, dass der Server den Code kennt. Das
  Fenster nimmt den Schlüssel ohne passende Bestätigung nicht an; sonst könnte ein Mittelsmann beim ersten Kontakt
  seinen Fingerabdruck in der Vorabfrage nennen und das POST mit einem erfundenen Schlüssel beantworten. In `zugang.json` `devices` (`id`, `name` 1 bis 60 Zeichen sonst „Programmfenster“, `keyHash`
  SHA-256, `pairedAt`, `lastSeen`; Steuer- und Formatzeichen im Namen fallen weg), höchstens 20 (sonst 409); ein
  ungültiges Gerät oder eine doppelte Kennung macht die Datei verdorben, gelesen werden Geräte nur bei `password`.
  **Angemeldet** über `X-Mietfuchs-Device: <id>.<Schlüssel>` (`matchDevice`, zeitkonstant) nur über HTTPS (Kanal `tls`
  oder `proxy`) und bei `password`, nie über HTTP, auch nicht mit gefälschten Proxy-Kopfzeilen. `lastSeen` im Speicher, höchstens stündlich
  geschrieben (ohne `generation`, `changedAt` bleibt). `GET /api/auth/devices` (ohne `keyHash`, `current`),
  `DELETE …/devices/:id`; `GET /api/auth` nennt `pairing: { available, devices }` (die Zahl nur angemeldet).
  Zurücksetzen und Ausschalten entfernen alle Geräte, Passwort ändern und „Auf allen Geräten abmelden“ nicht (sie
  verwerfen nur einen offenen Code). Code,
  Schlüssel und Beweis stehen nie im Protokoll. Das Zertifikat entsteht oft erst nach `createAccess`; index.ts reicht
  es mit `useTls` nach. **Entscheidungen**: Ein gekoppeltes Fenster zählt als Sitzung (`signedIn`, dieselbe Vorschaltung,
  Origin-Prüfung und Bremse wie im Browser), es gibt keine zweite Anmeldelogik. Gekoppelt wird direkt mit dem Port von
  Mietfuchs oder über einen Proxy aus `NKA_TRUST_PROXY` (nächster Punkt). Geprüft in access.test.ts (auch `lastSeen`
  mit der Uhr von `createAccess`) und api-kopplung.test.ts, das Fenster in desktop/test/pairing.test.js und
  desktop-check.mjs (Schritt 7).
- **Kopplung über einen Proxy** (Entwurf docs/superpowers/specs/2026-11-09-kopplung-proxy-design.md, Abschnitt 3):
  - **`NKA_TRUST_PROXY`** ([trustProxy.ts](../../server/src/trustProxy.ts)): mit Komma getrennt IP-Adressen (v4, v6), Netze in CIDR und
    Namen (`caddy` in compose.caddy.yml). `*`, `true` und Zahlen (Sprünge wie bei Express) vertrauen jedem und gelten
    nicht, ebenso Netze unter /8 (IPv4) bzw. /32 (IPv6), die übrigen Schlüsselwörter von Express (`loopback`,
    `uniquelocal`, `linklocal`, `false`; die Zeile sagt, was stattdessen gilt) und ein unbekannter Eintrag; je eine
    Zeile auf der Fehlerausgabe beim Start, kein Abbruch. Adressen
    prüft `net.BlockList` (`::ffff:a.b.c.d` als `a.b.c.d`; ein Netz um IPv4 in IPv6 wie `::ffff:0:0/96` ab /96 als
    IPv4-Netz mit 96 Bit weniger, also mit derselben Untergrenze /8). **Namen** löst `dns.promises.lookup` erst bei der ersten
    Anfrage mit Proxy-Kopfzeilen auf (Caddy startet nach Mietfuchs), nie beim Start und nie für eine Anfrage ohne; das
    Ergebnis gilt 60 s (`NAME_TTL_MS`), eine Adresse außerhalb löst höchstens alle 5 s neu auf (`MISS_RETRY_MS`, ein neu
    erstellter Container), eine Auflösung zugleich, höchstens 2 s (`LOOKUP_TIMEOUT_MS`); eine Adresse aus dem frischen
    Ergebnis wartet nicht auf eine laufende Auflösung. Ein Name ohne Punkt wird absolut gefragt (`caddy.`), damit die
    Suchliste des Systems nicht `caddy.fritz.box` daraus macht; Docker beantwortet `caddy.` in seinem DNS (127.0.0.11)
    wie `caddy` (nachgemessen mit Docker 29, glibc und musl). Unter musl (Alpine) löst sich ein Name ohne Punkt, der nur
    in /etc/hosts steht (`extra_hosts`), mit dem Punkt nicht auf; dann die IP-Adresse eintragen (Docker-DNS und glibc
    gehen). Die 2 s beenden nur das Warten: `dns.lookup` läuft im Threadpool von libuv weiter, bis das System antwortet.
    Nicht auflösbar heißt keine Adresse und eine Zeile beim ersten Mal
    (wieder, wenn er sich dazwischen aufgelöst hatte). Warum Namen statt Netze: Docker wählt das Netz von Compose
    zufällig, ein weites CIDR schlösse Geräte im Heimnetz ein. Außerhalb von Docker IP-Adressen; ein Proxy auf
    demselben Rechner heißt `127.0.0.1,::1` (ein Wort `loopback` gibt es nicht).
  - **Kanal** (`channelOf` in access.ts, einmal je Anfrage in der Vorschaltung, gemerkt in einer `WeakMap`, gelesen mit
    `channelFor`): `proxy`, wenn der Peer in `NKA_TRUST_PROXY` steht und **genau ein** `X-Forwarded-Proto: https`
    meldet; der Ursprung ist `https://` + `X-Forwarded-Host` (genau ein Wert), sonst `Host`, über `new URL(…).origin`
    (ohne Benutzer, Pfad, Suche; `:443` fällt weg), sonst `plain`. Ein vertrauter Peer mit anderem oder doppeltem
    `X-Forwarded-Proto` ist `plain`, auch über TLS. Ohne `X-Forwarded-Proto` und von jedem anderen Peer entscheidet
    die eigene Verbindung (`tls` oder `plain`). **Das ist die einzige Stelle, an der eine Proxy-Kopfzeile etwas
    erlaubt**; sonst machen sie nur strenger (`viaHttps`, `proxyHeadersPresent`, `X-Forwarded-Host` in der
    Origin-Prüfung). `app.set('trust proxy')` bleibt aus: Es änderte `req.ip`, `req.protocol` und `req.hostname` für
    alles. Auch ein vertrauter Proxy ist nie „vom Rechner selbst“ (oben). Die Bremse zählt weiter je Peer, also je
    Proxy; `X-Forwarded-For` wertet Mietfuchs nicht aus.
  - **Vorabfrage** `GET /api/auth/pair` (frei, ohne Bremse, `no-store`): `PairPreflight` = `{ app: 'mietfuchs',
    certSha256, secure, origin, problem? }`; `certSha256` des eigenen Zertifikats (`null` ohne), `secure` = Kanal `tls`
    oder `proxy`, `origin` nur im Kanal `proxy` und nur, wenn er binden darf (unten); sonst `origin: null` und `problem`
    mit dem Satz der Host-Prüfung (`hostRefusal` in requestGuard.ts), etwa wenn nginx `Host $proxy_host` und einen
    öffentlichen Namen in `X-Forwarded-Host` schickt, der nicht in `NKA_ALLOWED_HOSTS` steht. Sie entscheidet nie über Vertrauen (der Fingerabdruck ist öffentlich); das
    Fenster wählt `pinned` oder `system` aus seiner eigenen Prüfung des Zertifikats (PR 2, desktop/src/pairing.js).
  - **Zwei Bindungen** (`expectedProofs`): im Kanal `tls` nur der Fingerabdruck, im Kanal `proxy` der Fingerabdruck
    (der Proxy liefert das Zertifikat von Mietfuchs aus) **oder** der Ursprung gleich dem weitergereichten
    (`originProof`, Nachricht `mietfuchs-kopplung:origin:` + Ursprung, getrennt von der des Fingerabdrucks), im Kanal
    `plain` keiner: 400 mit `transport: true` und „Mietfuchs steht hinter einem Proxy, dem es nicht vertraut, oder der
    Proxy meldet kein HTTPS. Tragen Sie den Proxy in NKA_TRUST_PROXY ein.“ (mit Proxy-Kopfzeilen) bzw. „Koppeln geht
    nur über eine verschlüsselte Verbindung.“ Jeder erwartete Beweis wird verglichen (`sameProof`, zeitkonstant), auch
    wenn einer schon passt. Ein Beweis mit Ursprung gilt nie direkt über TLS, und nie für einen anderen Ursprung als
    den weitergereichten. Mit einer Prüfung des Hosts (`NKA_ALLOWED_HOSTS`, im Fenster und in der Programmdatei immer)
    bindet ein Ursprung nur, wenn sein Name sie besteht (`originHostRefusal` in requestGuard.ts, `originRefusal` an
    `createAccess`); ohne Prüfung jeder. **Mit `NKA_ALLOWED_HOSTS` strenger als der Host** (Integrationsdurchsicht m3):
    Dann bindet nur ein dort eingetragener Name, eine private oder Loopback-Adresse (RFC 1918, ULA, Link-Local,
    100.64.0.0/10) oder ein Name ohne Punkt; öffentliche IPs und die Endungen des Heimnetzes (`.fritz.box`, `.ts.net`,
    `.netbird.cloud` …) nicht von selbst, auch wenn sie die Host-Prüfung weiter bestehen. Grund: ein Proxy, der jeden
    Namen auffängt (nginx: der erste `server` am Port), reicht auch `irgendwas.ts.net` weiter. Der Satz bleibt der der
    Host-Prüfung. Scheitert ein Beweis und konnte der Ursprung nicht binden, antwortet
    `POST /api/auth/pair` mit diesem Satz und `transport: true`, nicht mit dem zum Code (sonst probierte der Nutzer
    endlos neue Codes); ein Beweis über den Fingerabdruck gilt dabei weiter. Ohne eigenes Zertifikat geht über den Proxy nur die Bindung an den Ursprung.
  - **Restrisiko**: Die Bindung an den Ursprung ist nur so gut wie der `X-Forwarded-Host`, den der Proxy meldet. Jeder
    Proxy, der den Wert eines Clients durchreicht oder einen Block für jede Adresse hat (Caddy `:443` für alles,
    `on_demand`; in nginx jeder Server, der als einziger oder `default_server` auf dem Port für jeden Namen einspringt),
    reicht auch einen fremden Namen weiter; ein Angreifer mit
    eigenem gültigen Zertifikat für diesen Namen, der den Nutzer dorthin lockt und den Code bekommt, könnte dann
    koppeln. Caddy überschreibt `X-Forwarded-Host` eines nicht vertrauten Clients (vor dem Entwurf gesehen: geschicktes
    `evil` kam als `localhost:8443` an). nginx macht den ersten `server` am Port zum Auffang für
    jeden Namen, `$host` ist dort also, was der Client schickt; deshalb den Namen fest eintragen:
    `proxy_set_header X-Forwarded-Host mietfuchs.example.org;` (anderer Port: `mietfuchs.example.org:8443`) und
    `proxy_set_header X-Forwarded-Proto https;`, wahlweise `if ($host != "mietfuchs.example.org") { return 421; }`. **`NKA_ALLOWED_HOSTS` schließt die Lücke**: Dann bindet nur ein eingetragener Name, eine
    private oder Loopback-Adresse oder ein Name ohne Punkt (oben). Das Caddyfile im Repo nennt die Adressen ausdrücklich; compose.caddy.yml setzt
    `NKA_ALLOWED_HOSTS` aus derselben Angabe wie die Adressen des Caddyfiles (`MIETFUCHS_HOSTS`, `{$MIETFUCHS_HOSTS}`
    vor der Klammer). Die Nutzerdoku dazu (nginx, Restrisiko, `NKA_TRUST_PROXY`) steht in docs/docker.md.
  - Geprüft in trustProxy.test.ts (Namen mit eingeschobenem `lookup` und eigener Uhr), requestGuard.test.ts
    (`hostAllowed`, `originHostRefusal`), access.test.ts (Tabelle des
    Kanals, Beweise, kein `trusts` ohne Proxy-Kopfzeilen) und api-kopplung-proxy.test.ts gegen einen Proxy wie Caddy
    mit eigener CA ([server/testing/proxy.ts](../../server/testing/proxy.ts): `createTestCa`, `startTestProxy`; `forwarded`
    überschreibt `X-Forwarded-Proto`/`-Host`, `null` lässt weg), das Fenster dagegen in desktop-check.mjs Schritt 7b,
    mit echtem Caddy in [scripts/kopplung-proxy-praxislauf.mjs](../../scripts/kopplung-proxy-praxislauf.mjs).
- **Wettläufe** (`generation`, `changedSince`): Jede Änderung des Zustands (Speichern, Zurücksetzen) zählt hoch. Eine
  Anmeldung, Einrichtung oder Änderung, deren scrypt über eine solche Änderung hinweg lief, schreibt nichts und
  antwortet 401 bzw. 409 „Der Zugang hat sich eben geändert.“ Ein Neuberechnen nach `needsRehash` schreibt nur, wenn
  der Hash noch derselbe ist.
- **Prüfungen**: Server aus Tests und Skripten lauschen auf 127.0.0.1 (`startServerIn`/`startServerRaw` setzen
  `NKA_HOST` und leeren `NKA_AUTH`); wer Netz oder Anmeldung prüft, setzt `NKA_HOST: '0.0.0.0'` und meldet sich mit
  `signIn` an (`TEST_PASSWORD`, `setupCode`, `sessionOf` in server/testing/api.ts). `hashPassword` nimmt in
  access.test.ts ein kleineres `logN`, `createAccess`, `createBrake` und `createSessions` eine Uhr (`now`). Geprüft in
  access.test.ts, api-anmeldung.test.ts, api-fenster.test.ts (Fensterschlüssel), smoke-test.mjs mit `--code-file` bzw.
  `--code-command` (ci, docker, release) und desktop-check.mjs (`window: true`). **HTTPS in den Prüfläufen**:
  smoke-test.mjs fragt `/healthz` auch über HTTPS, sobald es den Datenordner kennt (`--data-dir`, `--cert-file` oder
  den Ort des Einrichtungscodes), mit dem Zertifikat dort als einzigem Vertrauensanker; desktop-check, updater-check
  und der Store-Job in release.yml reichen `--data-dir` mit.

## Schlüssel für andere Programme (#1244)

- **Eigene Datei** `schnittstelle.json` statt `zugang.json`: Ein Fehler darin darf die Anmeldung nicht zur Einrichtung machen, und
  umgekehrt. Ein einziger ungültiger Eintrag macht alle Schlüssel ungültig; eine nur gerade nicht lesbare Datei (Virenscanner)
  wird nie überschrieben.
- **Schlüssel an internen Routen**: 403 statt stillem Durchlassen, auch wo ohne Passwort alles offen ist. Sonst liefe ein Skript
  mit falscher Adresse an allen Rechten vorbei, und niemand merkte es.
- **Verwalten** darf, wer angemeldet ist; ohne Anmeldung nur der Rechner selbst (`mayManageKeys`). Im Programmfenster wird nur am
  Rechner angelegt, wie bei den Zustimmungen (`AT_THIS_COMPUTER`): Es ist eine Freigabe. Widerrufen geht von jedem angemeldeten
  Gerät, denn das macht nur enger.
- **Nur von der eigenen Seite** (#1513, `ownPageRefusal`): Anlegen eines Zugangs, neue Abo-Adresse des Kalenders und Code zum
  Koppeln prüfen immer die Herkunft (`originRefusal`) und ohne gültige Sitzung den Namen (`issuingHostRefusal`), auch in Docker, npm
  und mit `NKA_AUTH=off`. Mit Sitzung zählt der Name nicht, denn ihr Cookie gehört zu ihm. Adresse und
  Proxy-Kopfzeilen nehmen nie aus: Im Container kommt niemand von Loopback, und Kopfzeilen machen nur strenger. Preis: Eine eigene
  Domain ohne Anmeldung in Mietfuchs gehört einmal in `NKA_ALLOWED_HOSTS`. Das erste Passwort braucht die Prüfung nicht
  (Einrichtungscode oder Fensterschlüssel).
- **Namen sind kein eigenes Recht**: Ein Zugang, der lesen darf, sieht sie. Ohne Namen ließ sich keine Frage nach einer Wohnung
  oder einem Mieter stellen, und anonym waren Miete, Fläche und Einzugsdatum trotzdem nicht. Abgetrennt sind nur Kontakt- und
  Bankdaten in ihren eigenen Feldern; freie Texte werden nicht durchsucht, und keine Beschreibung behauptet das.
- **Schreiben (#1247)**: Das Gedächtnis der Sendungen (`api_sendings`) liegt in der Datenbank und nicht in `schnittstelle.json`, weil
  es in derselben Transaktion wie der Eintrag entstehen muss; ein Absturz dazwischen buchte sonst doppelt. Es steht nicht im
  Journal: „Rückgängig“ nimmt nur den Eintrag weg, und die Wiederholung bekommt `removed`. Ein eingespieltes Backup ersetzt beides
  zusammen, dann holt die Wiederholung die Lücke nach. Aufgeräumt wird mit dem Journal nach zwölf Monaten.
- **Recht und HTTPS vor dem Rumpf** (`door`): Eine abgelehnte Sendung legt keine Datei ab.
- **Ein neues Passwort lässt Schlüssel gelten**, wie die Abo-Adresse des Kalenders: Sonst stünden Skripte still, ohne dass es
  jemand mit dem Passwort in Verbindung bringt. Die Liste zeigt sie mit der letzten Nutzung.
