# Server: Berechnung, Routen und Fachliches

Die Heizung steht in [docs/heizung.md](../../docs/heizung.md), die KI-Belegauswertung in
[ai/CLAUDE.md](ai/CLAUDE.md), die Datenbank in [db/CLAUDE.md](db/CLAUDE.md).

## Ort des Datenordners (#517)

[dataLocations.ts](dataLocations.ts): Die Programmdatei (Bun, `binary`/`package`) unter Windows und macOS schreibt beim
Start, wenn im Ordner ein Bestand liegt (`mietfuchs.sqlite` oder `db.json`, auch ein nicht zu öffnender), Pfad von Datenordner und Programmdatei, Version und Zeitpunkt nach
`%LOCALAPPDATA%\mietfuchs-standorte\standorte.json` bzw. `~/Library/Application Support/mietfuchs-standorte/standorte.json` (höchstens
20 Orte, der zuletzt benutzte zuerst, Pfade unter Windows und macOS ohne Groß/Klein verglichen, über Zwischendatei
und Umbenennen). Eigener Ordner `mietfuchs-standorte`, weil `Mietfuchs` der Datenordner (Windows ohne Schreibrecht
neben der Datei) bzw. der Ordner von Electron (macOS) sein kann. Das spätere Programm mit eigenem Fenster
liest sie für den Umzug der Daten. **Nie mit `CI`** (nur `1` oder `true` zählt, `ciSet` in ci.ts; ein `CI=false` schaltet nichts ab), nie unter Node (auch nicht mit `NKA_RUNTIME=binary`), nie aus
dem Store; ein Fehler wird nur gemeldet. In docs/datenschutz.md genannt.

## Zwei Mietfuchs auf demselben Datenordner (#517, Durchsicht M2)

[instanceGuard.ts](instanceGuard.ts), eingesetzt in index.ts nach dem Binden und vor dem Öffnen der Datenbank. Der Port
sperrt nur gegen einen zweiten Start auf demselben Port (#244); das Fenster (17517) und die Programmdatei oder der Store
bis 0.14 (3001) können denselben Ordner nehmen (Mac: Programmdatei unter /Applications und Fenster in
`~/Library/Application Support/Mietfuchs`; Windows: Store 0.14 und Installer-Fenster in `%USERPROFILE%\Mietfuchs`).

- **Lauf-Datei** `mietfuchs.laeuft.json` im Datenordner (Port, PID, Startzeit, Version), über Zwischendatei; beim Beenden
  entfernt (`exit`, dazu SIGTERM/SIGINT/SIGHUP, nur die eigene PID). Sie gilt nur, wenn auf ihrem Port `/healthz` mit
  `app: 'mietfuchs'` und demselben Datenordner antwortet; eine Datei nach einem Absturz verhindert nichts.
- **Gefragt** werden der Port aus der Lauf-Datei und die Standardports 3001 und 17517 (außer dem eigenen), parallel, je
  1,5 Sekunden. `/healthz` nennt ab jetzt `dataDir`; ältere Fassungen ab 0.8 ihre Datenbank (`database.file`), deren
  Ordner zählt. Startet eine ältere Fassung gerade (503 ohne Ordner), wird bis 15 Sekunden nachgefragt. Ein
  umgezogener Ordner (`moved`) zählt nie, er liest nur. Vor 0.8 bleibt eine Fassung unerkannt (hingenommen).
- **Gleichzeitige Starts**: Während des Startens antwortet `/healthz` mit `dataDir`, `pid` und `boundAt` (Zeitpunkt des
  Bindens). Wer später gebunden hat, weicht (`yieldsTo`); er sieht den anderen sicher, denn der war schon gebunden.
  Zwei gleichzeitige Starts auf selbst gesetzten Ports ohne Lauf-Datei bleiben unerkannt (hingenommen). Die Lauf-Datei
  entsteht erst nach der Frage, sonst überschriebe ein weichender Start die des laufenden.
- **Schweigt der Port aus der Lauf-Datei, wird nachgefragt** (#694, `SILENT_WAIT_MS`, 30 Sekunden): Wer zuerst gebunden
  hat, schreibt die Lauf-Datei und öffnet die Datenbank; die Migrationen halten seine Ereignisschleife an, bei einem
  frischen Ordner oder nach einem Update auf einem langsamen Rechner länger als 1,5 Sekunden. Der Port nimmt dann die
  Verbindung an und antwortet nicht; das als frei zu werten ließ beide laufen (unter Last nachgestellt: der zweite
  mit „database is locked“ und ohne geöffnete Datenbank, gelegentlich beide mit). Nur eine **abgelaufene** Frage an
  den Port aus der Lauf-Datei führt zur nächsten (die Datei wird erst beim Schweigen gelesen, denn sie kann während der
  Frage entstehen), mit einer Zeile auf der Konsole (außerhalb des Fensters unter Linux auch als Mitteilung,
  `notifyDesktop`) und nach dem Ablauf einer zweiten. Ergibt ein anderer Port den Zwilling, wird auf einen schweigenden
  nicht gewartet (`findTwin` entscheidet mit der ersten passenden Antwort). Eine abgelehnte Verbindung (Datei nach einem Absturz) entscheidet sofort, und ein Standardport
  ohne Lauf-Datei wird weiter einmal gefragt (sonst wartete jeder Start, wenn dort etwas schweigt). Hingenommen bleibt:
  ein Mietfuchs ohne Lauf-Datei (vor 0.15, npm, Docker, Ordner ohne Schreibrecht), dessen Ereignisschleife gerade
  länger als 1,5 Sekunden steht, und eines, das länger als 30 Sekunden schweigt. **Laufen doch zwei** (im Versuch mit
  zwei npm-Servern auf einem Ordner): Beide lesen denselben Stand, gleichzeitiges Schreiben scheitert bei einem mit 500
  „database is locked“ (keine Wartezeit auf die Sperre, db/CLAUDE.md), nach einem Wiederherstellen im einen schreibt der
  andere nicht mehr („schreibgeschützt“); still verloren ging dabei nichts, beschädigt wurde nichts.
- **Nie den Start eines einzelnen verhindern**: keine Antwort, fremdes Programm, anderer Ordner, Lesefehler, nicht
  beschreibbarer Ordner (dann keine Lauf-Datei) zählen als frei.
- **Läuft schon eines**: im Fenster eine Zeile auf der Fehlerausgabe und Exit 1, das Fenster zeigt sie als Meldung
  „Mietfuchs läuft bereits mit denselben Daten (Ordner, Adresse, Port …). Bitte beenden Sie das andere Mietfuchs
  zuerst.“ (`twinIn`, `startFailure` in desktop/src/server.js); die Programmdatei öffnet die laufende Oberfläche und
  endet mit 0, wie beim belegten Port.
- **Nur `STANDALONE`** (Programmdatei, Paket, Fenster, Store): Im Container sieht die Frage über 127.0.0.1 nur den
  eigenen Container, ein zweiter auf demselben Volume bliebe ohnehin unerkannt; im npm-Betrieb startet eine
  Dienstverwaltung oder ein Entwickler genau einen Server. Beide nennen ihren Ordner in `/healthz`, so erkennt ein
  Fenster beim Entwickeln einen npm-Server auf server/data.
- Testgriff `NKA_TEST_TWIN_PORTS` (JSON-Liste statt der Standardports); `startServerIn`/`startServerRaw` setzen `[]`,
  damit kein Test ein Mietfuchs des Entwicklers fragt. Geprüft in instanceGuard.test.ts, api-zweimal.test.ts.

## Umzug ins Programmfenster (#517)

[relocation.ts](relocation.ts) (Fundorte, Suche, Beschreibung, Vermerk, Entscheidung, Vergleich; ohne Server), Routen und
Ablauf in index.ts („Umzug ins Programmfenster“), Bildschirm client/src/pages/Umzug.tsx.

- **Wann**: nur im Fenster, `desktop` und `store` (wer von der Programmdatei in den Store wechselt, stünde sonst ohne
  Daten da), nur unter Windows und macOS (unter Linux nur nachgestellt mit `NKA_RUNTIME=desktop`, der Store zusätzlich
  mit `NKA_TEST_STORE=1`), nicht in einem umgezogenen Ordner (`relocationAvailable`). **Von selbst genau einmal**
  (`relocationOffered`): ohne Bestand (`carriesStock`, keine `db.json`) und ohne `umzug.json` (Entscheidung `moved` oder
  `fresh`); die Oberfläche zeigt dann je nach Fund die Frage oder den Willkommensbildschirm (client/CLAUDE.md).
  `GET /api/relocation` sagt `{ offered }` (schnell), `GET /api/relocation/candidates` die Funde samt `ownStock` (eine
  Minute gemerkt, mit `?fresh=1` neu gesucht wie bei „Erneut suchen“; ob die alte Fassung läuft, wird jedes Mal neu
  gefragt; `store` für den Weg zur neuesten Version). **Von Hand** (Einstellungen) gehen Funde,
  Ordnerwahl, Übernahme und Backup auch mit eigenem Bestand, dann nur mit `replace: true` (sonst 409 mit `replace`); der
  Stand von jetzt wird als `vor-restore` gesichert, die Zustimmungen von jetzt gelten (`AdoptMode` `replace`). Alle
  Routen nur von diesem Rechner: eine Vorschaltung vor `/api/relocation/*` (außer der schnellen Frage und dem
  Fortschritt) lässt nur Loopback durch (`fromThisComputer`), sonst 403 „Daten übernehmen geht nur am Rechner, auf dem
  Mietfuchs läuft.“; sonst wären sie mit „Zugriff aus dem Heimnetz“ vom Handy aus erreichbar und nähmen beliebige Pfade an
  (CodeQL `js/path-injection`). Die Oberfläche zeigt den Umzug ohnehin nur im Fenster (`inWindow`).
- **Nur bekannte Orte** (`knownPlaces`, Durchsicht vor 0.15.0 K11): `adopt` und `restore-backup` nehmen keinen Pfad,
  nur `{ id }`, die Kennung eines Ortes, den der Server selbst kennt. Jeder Fund aus `/candidates` (Ortsdatei, fester
  Ausweichort, Suche) trägt `id`, ebenso die Antwort von `/inspect` (`candidate.id`, bei einem Backup `backup: { id,
  name }`); derselbe Ort behält seine Kennung, solange der Server läuft, ein Ordner gilt nicht als Backup und umgekehrt.
  Ein Pfad allein oder eine unbekannte Kennung ist eine 400 „Diesen Ort kennt Mietfuchs nicht (mehr) …“. `/inspect`
  nimmt `{ id }` (neu beschreiben, etwa ob das alte Mietfuchs inzwischen läuft) oder `{ folder }`, den Pfad aus dem
  Ordner-Dialog. **Dass `/inspect` einen beliebigen absoluten Pfad annimmt, ist hingenommen**: Der Dialog läuft im
  Hauptprozess (desktop/src/main.js, `mietfuchs:choose-folder`) und gibt den Pfad an die Oberfläche; die Route antwortet
  nur auf Loopback, Host und Origin prüft die Vorschaltung (fremde Seiten im Browser kommen nicht durch), sie liest nur
  (Datenbank `readOnly`, keine Dateizeit ändert sich) und nennt nur Ort, Datum und zwei Zahlen. Wer auf diesem Rechner
  127.0.0.1 erreicht, liest die Dateien auch selbst. Eine Schranke im Hauptprozess wäre die Ergänzung: Er meldet die
  Wahl des Dialogs selbst an den Server und reicht der Oberfläche nur die Kennung. `readopt` nimmt ohnehin keinen Pfad
  (der Ort steht in `umzug.json`).
- **Gewählt** (`classifyChoice`, `POST /api/relocation/inspect`): Ordner der Programmdatei, `data`, die Programmdatei
  selbst, `mietfuchs.sqlite` oder `db.json` (dann deren Ordner; nur `db.json` ist ein gültiger alter Bestand), oder ein
  Backup (`{ backup }`, dann `POST /api/relocation/restore-backup`: wie `/api/restore`, von der Platte gelesen). Der
  Dialog lässt unter Windows nur Dateien zu (ein Dialog kann dort nicht beides), auf dem Mac Ordner und Dateien
  (`folderDialogProperties`).
- **Fundorte**: zuerst die Einträge der Ortsdatei mit Bestand, ohne Vermerk, ohne den eigenen Ordner
  (`rememberedFolders`), dazu unter Windows der Ausweichort `%LOCALAPPDATA%\Mietfuchs` der Programmdatei
  (`fixedPlaces`; auf dem Mac ist der Ausweichort der Ordner des Fensters selbst). Sonst die Suche
  (`searchProgramFolders`) in Downloads, Desktop, Documents, unter Windows auch `OneDrive\Desktop|Documents|Dokumente`:
  `data` mit Bestand neben `mietfuchs*.exe` bzw. `mietfuchs-macos-*`, höchstens drei Ebenen, vier Sekunden, 20.000
  Einträge, folgt keinem Verweis (`Dirent` meldet Symlink und Verzeichnisverbindung nicht als Ordner), ohne versteckte
  Ordner, `node_modules`, `AppData`, `Library`. Unvollständig heißt `complete: false`, die Oberfläche sagt es.
- **Beschreibung** (`describeCandidate`): zuletzt geändert (jüngere der beiden Dateien), Objekte (Zahl und Namen) und
  Mietverhältnisse, der Ort in Worten (`placeOf`: Ordner der Programmdatei und der nächste bekannte Ort darüber),
  `problem` (`damaged`: lässt sich nicht lesen, `newer`: Schritte, die diese Fassung nicht kennt) und die Zahl der
  Vorversionen; beides sagt die Karte vor dem Klick (Praxistest J, I). Eine beschädigte Datei öffnet auch das alte
  Mietfuchs nicht, die Absage rät deshalb zu einem Backup und nennt die Vorversionen (`damagedStockText`);
  die Datenbank wird dafür **nur lesend** geöffnet (`connect(file, { readOnly: true })`), keine Dateizeit ändert sich.
  Was übernommen wird, entscheidet `stockKind` wie ein Start an Ort und Stelle: Datenbank mit Bestand vor db.json
  (`stale`, #89), sonst db.json.
- **Altes Mietfuchs noch offen** (`oldInstance`): `/healthz` auf Port 3001 nennt ab 0.8 `database.file`, davor nichts
  (dann gilt es als zu jedem Fund gehörig, `runningFor`); vor 0.4 gab es kein `/healthz`, dann erkennt `earlyMietfuchs`
  es an `/api/settings`. `POST /api/relocation/adopt` lehnt dann mit 409 und `running` ab. `POST
  /api/relocation/quit-old` ruft `/api/quit` der alten Fassung (ab 0.7) und wartet bis zehn Sekunden; davor sagt der
  Bildschirm, ihr Fenster zu schließen.
- **Übernehmen heißt kopieren** (`adoptFolder`), mit der Sperre des Wiederherstellens (`restoreRunning`): Belege und
  Briefpapier mit Dateizeit in `restore-<id>/`, die Datenbank (samt `-journal`) nach `mietfuchs.sqlite.restore-<id>`
  und per SHA-256 gegen das Original geprüft; eine db.json wird in der Kopie mit `runChangeover` umgestiegen (dieselbe
  Regression), das Original heißt weiter `db.json`. Dann `archiveDatabaseProblem(…, 'move')` (migriert die Kopie), dann
  **der Vergleich** (`copyMismatch`: Mietverhältnisse, Kostenpositionen, jeder Beleg mit Größe), erst dann
  `applyBackup` wie beim Wiederherstellen und danach derselbe Vergleich gegen den Bestand. Jeder Abbruch davor ist eine
  400 mit „Ihre bisherigen Daten im alten Ordner sind unverändert“, der neue Ordner bleibt leer, Reste gehen weg.
  **Zustimmungen kommen mit** (`ConsentRule` `archive`, siehe db/CLAUDE.md), ebenso `secrets.json`, wenn es im neuen
  Ordner keine gibt.
- **Danach**: Vermerk im alten Ordner (`umgezogen.json` mit `movedTo`, `at`, `appVersion`, daneben `UMGEZOGEN.txt`, beide
  über Zwischendatei; scheitert er, sagt es ein Hinweis), `umzug.json` im neuen, der neue Ort in der Ortsdatei (nicht aus
  dem Store, siehe scripts/CLAUDE.md, „Microsoft Store“).
- **Vermerk** (`MOVED_AWAY` beim Start, sonst je Anfrage gelesen): Jede Anfrage außer GET, `/api/quit` und `/api/update/check` bekommt 423 mit
  `movedAwayMessage`; `/healthz` nennt `moved`, die Oberfläche zeigt „Nur noch zum Ansehen“ (Database.tsx). Geöffnet wird
  eine **Kopie** in `mietfuchs-umgezogen-*` im Ordner für Zwischendateien (`movedView`; Datenbank, Journal, db.json), damit
  im alten Ordner nichts migriert oder umgestiegen wird; kein Aufräumen, keine Vorversion, kein Hinweis nach dem Update,
  kein Eintrag in der Ortsdatei. Alte Fassungen kennen den Vermerk nicht (bekannt und hingenommen).
- **Suchorte des Fensters**: Downloads, Schreibtisch und Dokumente nennt das Fenster über `app.getPath` in
  `NKA_SEARCH_DIRS` (JSON-Liste, `serverEnv` in desktop/src/server.js); sie gehen den abgeleiteten vor, denn unter
  Windows liegen sie oft in einem OneDrive-Ordner wie „OneDrive - Firma“.
- **Großer Bestand**: Platz vorher (`restoreSpaceNeeded`, Meldung mit MB), Fortschritt je Datei in
  `GET /api/relocation/progress` (`copy`, `check`, `switch`), `POST /api/relocation/cancel` bis vor dem Umschalten;
  abgebrochen heißt 400 mit `cancelled: true` (die Oberfläche zeigt es neutral) und beide Ordner wie vorher.
- **Später im alten Mietfuchs geändert** (zwei Bestände vermeiden; alte Fassungen kennen den Vermerk nicht): `umzug.json`
  hält `source` (`StockMark` aus `markStock`): mit Journal die höchste je vergebene Kennung einer Gruppe (`journal`,
  aus `sqlite_sequence`) samt Zeit dieser Gruppe (`journalAt`); geändert heißt jede andere Kennung, auch eine kleinere
  (ein im alten Mietfuchs eingespieltes Backup oder eine Vorversion setzt die Folge zurück), oder dieselbe mit anderer
  Gruppe (Durchsicht vor dem PR, M1), sonst SHA-256 über genau die Tabellen und Spalten von damals (`columns`); db.json als Datei.
  **Nur Nutzdaten zählen** (Durchsicht Daten K5): Migriert eine ältere Programmdatei den alten Ordner, kommen Spalten
  und Tabellen dazu und Datenschritte schreiben um, ohne Gruppe im Journal; das ist kein neuerer Stand. Jede Änderung
  eines Nutzers legt eine Gruppe an. Die Dateizeit zählt nicht, schon ein Start schreibt eine Probe in die Datei; sie
  entscheidet nur, ob neu gerechnet wird (`memoByStamp` über Zeit und Größe von Datenbank, `-journal`, db.json, K6).
  `GET /api/relocation` nennt dann `newer` (mit `place` und `running`); die Oberfläche zeigt einen Hinweis (NewerStock.tsx) mit „Neueren Stand
  übernehmen …“ (Rückfrage, `POST /api/relocation/readopt`: derselbe Weg, Stand von jetzt als `vor-restore`, Zustimmungen
  von jetzt) und „Nicht übernehmen“ (`/api/relocation/newer/dismiss` merkt sich den Fingerabdruck). Nie von selbst.
- **Aus der Durchsicht vor dem PR**: Mit liegengebliebenem `-journal` liest `lookIntoDatabase` eine Kopie (nur lesend
  ginge es nicht, und mit db.json daneben hätte der Umzug still die db.json genommen). Belege als Verweis zählen mit
  ihrem Ziel und werden als Datei kopiert. Belege, die schon im neuen Ordner lagen, stören den Vergleich nicht. Kurz vor
  dem Umschalten wird noch einmal nach dem alten Mietfuchs gefragt und die Prüfsumme des Originals verglichen.
  `umzug.json` entsteht gleich nach dem Umschalten; fehlt danach der Vermerk (Fenster beendet), holt der nächste Start
  ihn nach. Der Vermerk sperrt je Anfrage, nicht nur ab dem Start. `data` unter dem eigenen Datenordner (Programmdatei
  im Ordner „Mietfuchs“) lässt sich übernehmen. Solange der Umzug angeboten ist, steht der Bildschirm auf jeder Seite.
- **Aus der Integrationsdurchsicht vor 0.15 (Daten)**: Die geprüfte Kopie heißt bis zum Umschalten
  `mietfuchs.sqlite.kopie-<id>` und wird beim Start weggeräumt; erst unmittelbar vor dem Austausch heißt sie
  `restore-<id>` (`exchangeName`, restoreFiles.ts), denn dann kann sie die einzige Kopie sein (K2). Beenden wartet auf
  ein laufendes Wiederherstellen oder eine Übernahme bis zwei Minuten, eine Übernahme, die noch kopiert, bricht dabei ab;
  `/api/quit` meldet dann `busy`, und das Fenster wartet länger; neue Vorgänge bekommen 503 (K2). Vor dem Umschalten
  steht `umzug.offen.json` mit Quelle und Name der Kopie; endet das Fenster danach, schreibt der nächste Start die
  Entscheidung (der Vermerk folgt wie bei D1), sonst verwirft er die Datei (`switchedOver`, K3). Auch der laufende
  Umzug schreibt die Entscheidung nur, wenn `switchedOver` gilt: `applyBackup` fängt einen gescheiterten Austausch ab
  (Durchsicht vor dem PR, M3; Testgriff `NKA_TEST_FAIL_EXCHANGE`). `exchangeName` benennt mit Wiederholungen um und
  kopiert zur Not (M2). Während eines Wiederherstellens leert der Takt den Papierkorb nicht (K1). Signale beenden über
  `shutDown` wie `/api/quit` (K4). Bei der db.json wird
  der Hash der Kopie verglichen (`copyAndHash`, K4). Der Papierkorb zieht mit, vor dem Einspielen, damit
  `reconcileAfterRestore` ihn sieht; Vorversionen und Sicherungen vor Updates bleiben, die Antwort sagt es in einem
  Satz (K9). Im umgezogenen Ordner prüft `/healthz` nur das Lesen der Belege, der Schnappschuss des Backups entsteht in
  `OPEN_DIR`, und die Hintergrundarbeit (`checkPriorVersion`: Journal, Papierkorb, Sicherungen, Vorversion) ruht, auch
  wenn der Vermerk erst zur Laufzeit entsteht (`movedNow`, K7, K8). Testgriffe: `NKA_TEST_SWITCH_DELAY_MS`,
  `NKA_TEST_EXIT_BEFORE_SWITCH`, `NKA_TEST_EXIT_AFTER_SWITCH`, `NKA_TEST_PRIOR_INTERVAL_MS`.
- Geprüft in relocation.test.ts, api-umzug.test.ts, api-umzug-haertung.test.ts, client/src/pages/Umzug.test.tsx, mit echten alten Fassungen in
  scripts/fenster-umzug-praxislauf.mjs und auf Windows und macOS in desktop-check.mjs (Schritt 6).

## Anmeldung (#528)

Kern ohne Server in [access.ts](access.ts) (Zustand, Hash, Code, Sitzungen, Bremse, Entscheidung `gate`), Vorschaltung
und Routen unter `/api/auth` in [accessServer.ts](accessServer.ts), eingehängt in index.ts. Entwurf mit Begründungen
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
- **HTTPS auf demselben Port** (Schritt 2, [tls.ts](tls.ts), [dualPort.ts](dualPort.ts)): `tls/mietfuchs.key` (0600) und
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
  mit neuem Code im Protokoll, meldet alle ab, leert die Bremse und löscht die Datei; lässt sie sich nicht löschen,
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
  - **`NKA_TRUST_PROXY`** ([trustProxy.ts](trustProxy.ts)): mit Komma getrennt IP-Adressen (v4, v6), Netze in CIDR und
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
    mit eigener CA ([server/testing/proxy.ts](../testing/proxy.ts): `createTestCa`, `startTestProxy`; `forwarded`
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

## Objekte (#92)

Eine Installation verwaltet mehrere Objekte (`properties`); **ein Objekt ist zugleich die
Abrechnungseinheit**. Eine dritte Ebene (Wirtschaftseinheit) gibt es bewusst nicht: Mehrere
Gebäude, die gemeinsam abrechnen, sind *ein* Objekt, eine Rechnung für mehrere Objekte wird
vorverteilt (#95), die Flexibilität steckt in der Kostenposition (#94).

- **Wurzeln tragen das Objekt, alles andere erbt es**: `property_id` an Wohnungen, Zählern (ein
  Hauptzähler hat keine Wohnung), Kostenpositionen und Abschlüssen. Mietverhältnisse, Zahlungen
  und Ablesungen erben; eine zweite Spalte wäre eine zweite Wahrheit. `ON DELETE RESTRICT`:
  gelöscht wird nur ein leeres Objekt, nie das letzte (`removeProperty`). Was sperrt, zählt `propertyContents` (auch
  Mietverhältnisse und Zahlungen) für die Ablehnung und die Auskunft `GET /api/properties/:id/removal`, die die Karte
  „Objekt“ vor der Rückfrage fragt; ohne Sperre nennt sie die Belege, die ohne Objekt bleiben (#761). Eigene Ordner
  der Unterlagen sperren nur mit Inhalt („Ordner mit Inhalt“, auch über Unterordner, `foldersOfProperty`); leere gehen im
  selben Vorgang mit, wie der leere Ordner „(gelöscht)“ einer Wohnung (Integrationsdurchsicht 0.22).
- **Eingegrenzt wird an genau einer Stelle**, `narrowToProperty` in snapshot.ts; ein fehlender
  Filter ergäbe still eine Verteilung über zwei Häuser. Eine Invariante in calc.test.ts prüft, dass
  jedes Objekt rechnet, als wäre es allein.
- **Kein Verweis über Objektgrenzen** (Zähler, Direktzuordnung, Anteile, Teilnehmer,
  Einzelbeträge), auch nicht beim Wechsel von Wohnung oder Objekt (`guardUnit`, `guardTenancy`,
  `sameProperty`, `CrossPropertyError` → 400; beim Wiederherstellen `crossPropertyViolations`).
  Keine zusammengesetzten Fremdschlüssel, weil `SET NULL` auf `direct_unit_id` sonst auch das
  Pflichtfeld leerte.
- **Wohnung verschieben** (#180, `PUT /api/units/:id` mit `propertyId`, Oberfläche in client/CLAUDE.md): Mit ihr wandern
  Mietverhältnisse, Zahlungen, Staffeln, Kaution. `guardUnit` lehnt mit Satz ab, was zum bisherigen Objekt gehört (Zähler,
  Kostenpositionen in jeder Form, Heizanlage mit Liste, Rechnungen einer Etagenheizung, CO₂-Beträge, Heizkorrekturen,
  verrechnete CO₂-Erstattungen, Antworten zu fehlenden Zwischenablesungen, Rest und Zwischenzähler, Zimmer), dazu `guardMoveSettlements`: eine abgeschlossene
  Abrechnung oder Heizkostenabrechnung des bisherigen Objekts, deren eingefrorener Stand die Wohnung oder eines ihrer
  Mietverhältnisse nennt (Suche nach der Kennung als JSON-Zeichenkette), und eine abgeschlossene des neuen Objekts,
  deren Zeitraum ein Mietverhältnis der Wohnung berührt, dazu eine geltende Rechnung (Art B, H, K in `issued_invoices`) eines
  ihrer Mietverhältnisse im bisherigen Objekt, auch nach dem Wiederöffnen (#316, Integrationsdurchsicht Daten S1-10, 2: sonst
  stellte der nächste Abschluss im neuen Objekt eine zweite Rechnung aus); `guardMovePeriods` eine Jahreskorrektur unter einem Zeitraum,
  den das neue Objekt nicht hat; `guardServedChange` für Anlagen ohne Liste beider Objekte. Danach als Netz
  `crossPropertyViolations` und `orphanPeriodKeys` im selben Vorgang (`afterReplace`), und der Verlauf heißt „Wohnung in
  ein anderes Objekt verschoben“. Geprüft in db-wohnung-verschieben.test.ts und api-objekte.test.ts. Bekannte Grenze: eine
  leere oder selbstgenutzte Wohnung zählt auch in abgeschlossenen Zeiträumen der Objekte zur Fläche; deren
  eingefrorener Stand bleibt, die Abweichung zeigt `deviation` (wie beim Anlegen einer Wohnung).
- **Art der Einheit** (#316, #697, Umsatzsteuer Stufe 1, [shared/unitKind.ts](../../shared/unitKind.ts)): `kind`
  (`wohnung`, `gewerbe`, `stellplatz`, `lager`) an der Einheit als erste Stufe, Umbau als Staffel ab Tag in
  `unit_kind_changes` (am selben Tag der letzte, ungültige fallen weg). **Keine Voreinstellung**, auch nicht beim Anlegen:
  `null` heißt nicht gewählt, und dann rechnet alles wie vorher (Vermutung „garagenähnlich“ aus #135, `outsideHeating`,
  Wohnraumnormen). Gefragt wird nur über `kindAt(unit, tag, wohnung)` und `daysOfKind`; ein Zimmer hat die Art seiner
  Wohnung. Garagenähnlich ist mit gewählter Art nur ein Stellplatz oder Lager **ohne Fläche**; ein beheiztes Lager mit Fläche
  bleibt bei den Heizkosten (Durchsicht S3).
  - **Die Art eines Mietverhältnisses ist die an seinem letzten Tag im Zeitraum** (Durchsicht M2): `Statement.unitKind`
    (nur wenn gewählt), das Anschreiben, die Bescheinigung nach § 35a EStG und die Fristen fragen sie dort. Ein Mieter, der
    vor dem Umbau auszieht, behält seine Art.
  - `isNonResidential` (Gewerbe, Stellplatz, Lager) schaltet die Wohnraumnormen ab (E26): Mieterhöhung `notApplicable`
    (rentIncrease.ts, kein Eintrag „Mieterhöhung möglich“ in „Demnächst fällig“), kein Hinweis zur Kautionsgrenze, im
    Anschreiben „nach Ihrem Vertrag“ statt § 560 Abs. 4 BGB (shared/letter.ts, auch in eigenen Texten mit der Fundstelle),
    bei Gewerbe keine Bescheinigung nach § 35a EStG.
  - **Personenzahl ohne Wohnzweck** (#880): Im Mietverhältnis, beim Mieterwechsel und beim Einlesen aus einer Tabelle ist
    sie bei Gewerbe, Stellplatz und Lager keine Pflicht (`personsRequired` in client/src/tenancyModel.ts, Art am Einzug
    wie die Grenze der Kaution); leer gilt 0. Die Abrechnung warnt dann nicht `basis.tenancy-no-persons`, sondern gibt bei
    Fläche > 0 die Auskunft `basis.tenancy-nonresidential-no-persons` (INFORMATIONAL), nach der Art am letzten Tag des
    Mietverhältnisses im Zeitraum (`commercialTenancy`). Wohnung und nicht gewählte Art warnen wie bisher.
  - **Fristen** (E19, Durchsicht S2): Sind alle Mietverhältnisse eines Zeitraums nach der Regel oben Gewerbe, Stellplatz
    oder Lager, tragen die Abrechnung (`Settlement.nonResidential`) und in „Demnächst fällig“ Abrechnungs- und
    Einwendungsfrist `nonResidential`. Das Datum ist dann ein Anhalt (BGH XII ZR 22/07), nie „abgelaufen“ oder
    „ausgeschlossen“; ein Mieter einer Wohnung im selben Zeitraum behält die Frist nach § 556 Abs. 3 BGB für alle.
  - **„Sonstige, nur Gewerbe laut Vertrag“** (`GEWERBE_ONLY_CATEGORY`): nur mit den Schlüsseln `GEWERBE_ONLY_KEYS`
    (Fläche, Einheiten, Personen, direkt, vereinbarte Anteile; sonst 400 im Repository, im Formular nicht angeboten).
    calc.ts beschränkt Teilnehmer und Anteile auf Einheiten, die im Zeitraum Gewerbe sind; eine Direktzuordnung an eine
    andere Einheit und eine Position ohne Gewerbe trägt der Vermieter (`gewerbe.only-no-unit`). Wechselt die Art im
    Zeitraum, trägt der Mieter nur die Tage als Gewerbe, den Rest der Vermieter (Grund `notCommercial`, Hinweis
    `gewerbe.only-kind-changed`, eigener Schritt im Rechenweg). Den Vergleich mit dem Vorjahr rechnet `keyChangeText` mit
    der Position, wie sie erfasst ist. Die Kostenart steht nur in der Auswahl, wenn eine Einheit Gewerbe ist, und nie im
    KI-Schema.
  - **Vorwegabzug für Gewerbe** (#1015, shared/commercialShare.ts, Tabelle `cost_item_commercial_share`, Schritt 0147,
    Entwurf docs/superpowers/specs/2026-12-18-vorwegabzug-design.md): An einer Position mit Schlüssel Fläche, Einheiten,
    Personen oder Geräte (nicht Heizkosten, nicht umlagefähig, Rücklage, „nur Gewerbe“, Betriebsstrom; sonst 400) geht ein
    fester Betrag (brutto wie die Rechnung) oder ein Prozentsatz vorweg an die Gewerbeeinheiten, verteilt nach Fläche
    (ohne Fläche nach Einheiten, beim Schlüssel Einheiten nach Einheiten); der Rest nach dem Schlüssel der Position unter
    den übrigen. `commercialPlan` in calc.ts, beide Gruppen über `keyRaws`/`deviceRaws`, Leerstand je Gruppe beim
    Vermieter, **jede Gruppe für sich gerundet** (`commercialSplit`, kein Restcent wandert über die Grenze). Wechselt die
    Art im Zeitraum, gehört die Einheit **nach Tagen** zur Gruppe: Gewicht mal Tage als Gewerbe bzw. ohne Gewerbe, ein Topf
    je Gruppe über den Zeitraum (`kindSegs`, `dayKeyRaws`); bleibt derselbe Mieter über den Umbau, trägt seine eine Zeile
    beide Teile (`side: 'both'`), `commercial-share.kind-changed` erklärt es (INFORMATIONAL). Ein Abzug des Betriebsstroms
    folgt dem Vorwegabzug seiner Stromrechnung im selben Verhältnis; `allocationOf` bleibt unberührt („Schlüssel merken“).
    Ohne Gewerbeeinheit bzw. ohne übrige Einheit bei Rest trägt der Vermieter (`commercial-share.no-unit`,
    `commercial-share.no-rest`, Fehler). `totalCents` der Zeile bleibt der Rechnungsbetrag (VIII ZR 93/15),
    `SettlementRow.commercialShare` nennt Seite und Abzug für den Druck (`totalNote`). Teile einer Rechnung tragen den
    Abzug anteilig nach Tagen, fortlaufend gerundet, damit die Teile genau den Betrag ergeben (`SPLIT_FIELDS` `whole`,
    `commercialDeduction`); an einem Teil gesetzt, geändert oder entfernt (nur ausdrücklich im Rumpf und geändert), schreibt `syncSourceCommercialShare` ihn in derselben Transaktion an alle Teile der Quelle, die ihn nach eigenem Schlüssel tragen können (die übrigen bleiben ohne), und lehnt mit 409 ab, wenn ein solcher Teil oder der bearbeitete selbst abgeschlossen ist (`GET /api/costItems/:id/commercial-closed` nennt die abgeschlossenen Teile samt Wert vorher, welche Teile sich ändern, entscheidet für Server und Formular `commercialChangingParts` in shared/commercialShare.ts); fiele einem Teil mehr zu als sein Betrag, warnt `commercial-share.capped` mit beiden Beträgen; eine Position mit Vorwegabzug fasst
    #946 nicht zusammen. Ein Wechsel auf einen Schlüssel ohne Vorwegabzug entfernt ihn still, außer der Rumpf nennt ihn.
    Übernahme aus dem Vorjahr: Prozent kommt mit, ein fester Betrag muss neu eingetragen werden. Tests
    calc-vorwegabzug.test.ts, api-vorwegabzug.test.ts, Invariante „#1015“ in calc.test.ts.
  - **Umlagevereinbarung bei Gewerbe** (S1-9, Nachtrag zu #258): § 556 BGB und die BetrKV gelten nur für Wohnraum. Für ein
    Mietverhältnis, dessen Einheit an seinem letzten Tag im Zeitraum Gewerbe, Stellplatz oder Lager ist (`commercialTenancy`
    in calc.ts, dieselbe Regel wie `Statement.unitKind`), stehen statt `allocation.not-agreed` und
    `allocation.other-unanswered` die Codes `allocation.not-agreed-commercial` (Auskunft in `INFORMATIONAL`) und
    `allocation.other-unanswered-commercial`, gleiche Stufe, Text nach der Bestimmtheit des Vertrags (BGH XII ZR 120/18,
    Regel `commercial-allocation` mit `scope: 'commercial'`, Lexikon `commercialAllocation`). Bei gemischten Objekten nennt
    der Wohnraum-Hinweis nur die Wohnungen. Die Regel steht im Rechtsstand nur, wenn ein solches Mietverhältnis im Zeitraum
    liegt (`rulesFor(…, { commercial })`), sonst bliebe vat-neutral nicht wortgleich. Verteilt wird unverändert. Die
    Kostenposition (client/src/components/ContractAgreementFields.tsx, `contractScope` in client/src/contractAgreement.ts)
    zeigt am Feld „Im Mietvertrag ausdrücklich genannt?“ und am Textlink den Satz nach Wohnung, Gewerbe oder beiden kurz;
    betrifft die Position nur Gewerbe, Stellplatz oder Lager, heißt das Feld „Im Mietvertrag erfasst?“ (Lexikon
    `commercialAllocation`). Texte nennen die Art neutral („Gewerbe, Stellplatz oder Lager“), nicht „Gewerberäume“.
  - **Wächter vat-neutral** (vat-neutral.test.ts, server/testing/vatNeutral.ts): Ein Bestand ohne Umsatzsteuer rechnet wie
    `main`, verglichen werden Abrechnung, Anschreiben mit den Vorgaben, beide Exporte, gestempelter Stand, der Vergleich mit
    ihm (`compareWithFrozen`, unverändert und mit verschobenem Saldo), die Übersichts-CSV offen und aus dem Stand, Mietkonto,
    Steuerübersicht, „Demnächst fällig“, die offenen Posten aus den Ständen aller Zeiträume (`claimsOfStock`) und die
    Mieterhöhung je Mietverhältnis (`planRentIncrease`, `nextRentEvents`; beides Integrationsdurchsicht Geld S1-10, S2). Die Fixture wird nur in einem Worktree von `main` erzeugt
    (server/scripts/vat-neutral-fixture.mjs), bei jedem Umstellen auf `main`. Die Übersichts-CSV darf nur um die neun
    Spalten am Ende abweichen (`withoutVatColumns`: Kopf mit genau diesen Namen, jede Zeile dort leer; eigener Test). Pfade
    anderer Funktionen, die nach der Fixture hinzukamen (`LATER_KEYS`, etwa `backPaymentDebit` aus #945), werden übergangen,
    solange die Fixture sie nicht kennt. **Noch
    nicht in der Projektion, aufzunehmen vor dem PR, der den Leser ändert**: `suggestWithSettlement` und der Bestand des
    Praxislaufs. Goldens der Umsatzsteuer: vat-golden.test.ts
    (server/testing/vatCases.ts).
  - **Regeln der Umsatzsteuer in shared/** (#316, S1-3, noch ohne Aufrufer in der Abrechnung): Sätze im Register
    (`ustg.standard-rate` rechnet jetzt und ist kein `checkOnly` mehr, `ustg.reduced-rate`, `ustdv.small-invoice-limit`;
    beide Sätze in `NEVER_OVERRIDABLE`, server/src/db/lawOverrides.ts). Soll mit Steuer je Bestandteil
    (`monthSollWithVat`, `vatOfRate` in shared/monthRate.ts: erst die Rate nach Tagen, dann die Steuer; ohne Behandlung ist
    `monthSoll` unverändert). In shared/vat.ts: `vatInPaid` (Steuer im Gezahlten kumulativ, auch für den Saldo
    `settlement:<Zeitraum>`), `monthWeights`, `splitCharge` (Teilung nach 6.1 Nr. 3 und 3a: steuerpflichtig brutto
    gerundet, steuerfrei als Rest, Vorsteuer begrenzt, Netto je Satz mit `largestRemainder`, ohne Zuschlag
    herausgerechnet), `chargeOf` (alter Stand ohne `charge`), `eInvoiceDue`. Rechnungsnummer und Kurzzeichen in
    shared/invoiceNumber.ts. `compareText` und `largestRemainder` stehen dafür in shared/apportion.ts;
    server/src/apportion.ts reicht sie weiter.
    - **`byRate` je Satz und Art**: Ein Eintrag je Satz und `included` (Steuer herausgerechnet, Zuschlag nicht
      vereinbart) bzw. zuzüglich, jeder einmal gerundet; wechselt ein Jahr bei gleichem Satz die Art, stehen zwei
      Einträge da. Gutschriften teilen spiegelbildlich (Restcent über `|Betrag|`).
    - **Saldo und Vorauszahlungen (Plan E22)**: `charge.balance` bleibt der zivilrechtliche Saldo,
      `balance.grossCents = balanceCents = prepaymentCents − costsCents` (I4a, Soll wie bisher). Abgesetzt nach § 14 Abs. 5
      Satz 2 UStG wird nur das Vereinnahmte: `charge.prepayment` (Steuer aus `vatInPaid`), das offene Soll in
      `prepayment.openGrossCents`/`openVatCents`, `prepayment.grossCents + openGrossCents = prepaymentCents` (I4b). Die
      Rechnung fordert `costsCents − prepayment.grossCents` (`invoicePayableCents`). Prüfen mit `chargeInvariantProblems`.
    - **Nur geprüft am Rechtswert**: `law(…, { check: true })` kennzeichnet den Eintrag (`AppliedValue.checkOnly`);
      settlementDiff liest es am eingefrorenen Wert (`frozenCheckOnly`). Der Regelsatz trägt es immer
      (`FORMERLY_CHECK_ONLY`), ein alter Stand ohne Kennzeichen gilt als Prüfwert. Wer mit dem Satz Steuer rechnet (ab
      S1-6), fragt ohne `check`.
    - `eInvoiceDue` fragt auch, ob der Empfänger Unternehmer ist (Option immer, Stellplatz nach Frage 4).
      `TenancyVatStep.amountsBasis: 'gross'` macht aus „zuzüglich“ „enthalten“ (E21); `PrepaymentInvoicedStep.scope`
      (E27) ist angelegt, noch ohne Leser.
  - **Datenmodell** (S1-4, Tabellen in db/CLAUDE.md): `Tenancy.vat`, `vatConfirmations`, `prepaymentInvoiced`,
    `CostItem.inputVatCents`/`inputVatByRate`/`invoiceDate`, `Settings.vatStatus`, am Objekt `ownVatEntity` und
    `vatStatus`. Der Schnappschuss (`snapshotFor`) löst je Mietverhältnis mit Staffel `vatMonths` auf: `vatTreatmentAt`
    je Monat des Zeitraums mit der Art der Einheit und dem Status am Ersten (`landlordStatusAt`; ein Objekt mit
    `ownVatEntity` nimmt seinen, sonst gilt der der Einstellungen, `Stock.landlordVatStatus`). Ohne Staffel fehlt das
    Feld. Der Mieterwechsel übernimmt keine Angaben zur Umsatzsteuer für den Nachmieter (Stelle 58). **Stichtag ist der
    Monatserste** (Integrationsdurchsicht Geld S1-10, K1): Art der Einheit und Status gelten je Monat so, wie sie am Ersten
    stehen (`${Monat}-01`, ebenso `conversionContext` in shared/vatConvert.ts); ein Umbau oder Statuswechsel mitten im
    Monat wirkt erst ab dem Folgemonat, der Monat wird nicht nach Tagen geteilt. Wer daran etwas ändert, ändert beide
    Stellen und die Steuer jedes laufenden Monats.
  - **Status beim Speichern** (S1-4.2, [db/vatStatusGuard.ts](db/vatStatusGuard.ts)): Eine **neue** Stufe mit Option ab
    Monat M setzt im selben Vorgang den Status `regular` ab M-01, wo dort keiner gilt (E6; am Objekt mit `ownVatEntity`
    dort, sonst in den Einstellungen). Gilt dort `smallBusiness`, antwortet der Server 409 mit `smallBusiness: true` und
    dem Satz zu § 19 Abs. 1 Satz 2 UStG; `waiveSmallBusiness: true` im Rumpf setzt dann `regular`. Der Wächter hängt als
    zweiter Schritt am `guard` der Mietverhältnisse, nicht in `guardTenancy` (das `tenancyRefusal` als Probelauf ruft).
    Bestehende Optionen (Backup) bleiben bearbeitbar. Ein Wechsel des Status, der Monate eines Mietverhältnisses mit
    Umsatzsteuer berührt (`statusChangeTouches` in shared/vat.ts), lehnt `PUT /api/settings` bzw. `PUT /api/properties/:id`
    (bei `vatStatus` oder `ownVatEntity`) mit 409 und `vatStatusTouches` ab, bis `confirmVatStatus: true` mitkommt.
    `PUT /api/settings` prüft `vatStatus` (`readLandlordVatSteps`) und Steuernummer/USt-IdNr. (`readTaxIdentifier`, 400).
    Nach jedem Schreiben eines Mietverhältnisses lädt index.ts die Einstellungen neu (`refreshSettings`). Noch nicht: die
    Rückfrage beim Rücksprung im Verlauf. **Stellplatz mit Umsatzsteuer** (#890, Stufe `parking`): setzt nie still einen
    Status, denn auch der Kleinunternehmer ist zulässig (§ 19 UStG). Gilt am Ersten der neuen Stufe kein Status, antwortet
    der Server 409 mit `parkingStatus: true` und der Frage „Kleinunternehmer oder regelbesteuert?“; `vatStatusAnswer`
    (`smallBusiness` oder `regular`, sonst 400) schreibt die Antwort ab M-01 an dieselbe Stelle wie E6. Mit eingetragenem
    Status (auch `smallBusiness`) keine Rückfrage. Netto eingetragen (`vatEnteredNet`, `requireNetFromConversion`) und der
    Umstieg auf netto (`pendingConversion`, `planConversion`) behandeln `parking` wie `opted`. Gilt nur an einer Einheit der
    Art `stellplatz`; an jeder anderen (Umbau, keine Art) rechnet der Monat steuerfrei mit Rückfall `parking-not-parking`
    (Warnung mit Betrag in der Abrechnung, `vatParkingNotParking` an der Zeile des Mietkontos, im Formular Hinweis und Ende).
    Endet die Steuer eines Stellplatzes, nennt `vat.usage-left-option` § 15a mit eigenem Text. **Rechnungen**: Der Grund
    `usageLeft` heißt in `correctionNote` (invoice.ts) und im Lexikon (`invoiceCorrection`) Wegfall der Option nach § 9
    Abs. 2; für Rechnungen über Stellplätze (Stufe B) braucht er einen eigenen Text. Test
    api-umsatzsteuer-stamm.test.ts, Goldens „#890“ in vat-golden.test.ts.
  - **Enthaltene Steuer der Kostenposition** (S1-4.3): Teile einer Rechnung tragen ihren Anteil, nie die ganze Steuer.
    `splitInputVat`/`splitInputVatParts` (serviceSplit.ts) teilen nach den **Beträgen** der Teile (wie
    `splitDeductionsAlike`: kein Teil über seinem Betrag, je Satz genau, Rest-Cent per `largestRemainder`); `sumInputVat`
    fasst Teile zusammen (eine Zeile ohne Angabe macht die Summe „nicht angegeben“). Jeder Schreibweg mit anderem Betrag
    als die Vorlage gibt `PartWrite.inputVat` mit (`withInputVat` in repository.ts): Aufteilen beim Speichern, alle Wege
    in db/periodChange.ts (Teile, Familien, Zusammenfassen zum stehenden Teil, Zwillinge, Abzüge des Betriebsstroms).
    Ohne `inputVat` bleibt die Steuer der Vorlage, richtig nur beim Umzug der ganzen Rechnung. Invariante I8 in
    invariant-vat-teilen.test.ts. **Das Formular rechnet eine gespeicherte Steuer nicht neu** (client/src/inputVatForm.ts,
    `InputVatForm.saved`): Solange Betrag und Auswahl unverändert sind, geht sie zurück, wie sie steht; aus dem Betrag
    eines Teils neu gerechnet wiche sie um einen Cent ab oder bestünde die Probe der Teilbeträge nicht. `PUT /api/cost-items/input-vat` (`setCostItemsInputVat`, Satz in journalRoutes.ts) setzt
    Steuer, Sätze und Rechnungsdatum vieler Positionen in einer Gruppe des Verlaufs, alles oder nichts, jede Position geprüft gegen `?property=` (`requireInProperty`, die Oberfläche nennt das Objekt) (Plan: PATCH; die
    Wächter des Verlaufs kennen nur POST, PUT, DELETE). `inputVatFromEInvoice` (eInvoice/toRaw.ts) liest die Steuer aus
    BG-23, je Position anteilig nach BT-131. **Vorbelegung im Eingang**: `toRawExtraction` gibt je Position der Auswertung
    `inputVat` mit (`inputVatOfPositions`, nach der Stelle, nicht nach BT-126; `null` bei einem Zuschlag auf Dokumentebene
    als eigener Zeile, einem Satz ohne Gruppe oder einer Steuer außerhalb von 0 bis Betrag; steuerfrei ist 0 ohne Sätze),
    `rememberAssessment` legt sie an die Zeile (`assessment_lines.input_vat_cents`/`input_vat_by_rate`, Schritt 0131). Die
    Steuer gehört zum gelesenen Betrag: Wer ihn beim Anlegen oder Verknüpfen berichtigt, setzt sie an der Zeile auf `null`
    (`LineChange`). Gebucht wird sie nur, wenn das Objekt im Zeitraum der Buchung ein Mietverhältnis mit Umsatzsteuer hat
    (`PlanInput.vatTenancyIn`, `hasVatTenancyIn` in shared/vat.ts: jede Stufe außer `exempt`, also auch ein Stellplatz
    mit Umsatzsteuer; dieselbe Regel wie das Feld im Formular); die Ansicht
    trägt dann `inputVatApplies`. Anlegen setzt Steuer, Sätze und Rechnungsdatum der Auswertung; die Summenregel nimmt die
    Summe je Satz, wenn **alle** Zeilen an der Position sie kennen (Rechnungsdatum nur, wenn die Position keins hat). Sonst
    bleibt eine Angabe nur bei gleichem Betrag; ändert sich der Betrag, wird sie mit Hinweis entfernt (zum neuen Betrag
    passte sie nicht, und die CHECK der Position lehnte eine Steuer über dem Betrag ab). Test api-e-rechnung-ust.test.ts.
  - **Umstieg brutto erfasster Staffeln** (S1-4.4, Spezifikation 15.11, [shared/vatConvert.ts](../../shared/vatConvert.ts)):
    „kommt hinzu“ allein lässt die Beträge brutto (`amountsBasis: 'gross'`, E21). `GET /api/tenancies/:id/vat-convert?from=`
    zeigt die Vorschau (`{ from, until, rows }`, je Staffel `grossCents`, `netCents`, `vatCents`, `offCents`),
    `PUT …/vat-convert` mit `{ from }` schreibt den Plan (`planConversion`) in einem Schritt (Satz in journalRoutes.ts,
    Schritt in revertFlows.ts). Netto = round(brutto × 100 / (100 + Satz)), Steuer = round(netto × Satz / 100), Satz aus
    dem Register im Monat der Stufe; `offCents` nennt eine Rundung, die nicht aufgeht. Umgestellt werden die fünf Staffeln
    des Solls ab `from` bis vor der nächsten Stufe der Steuerstaffel: Eine Stufe, die schon vorher gilt, wird im Monat
    geteilt, am Ende der Option gilt wieder der alte Betrag; die Stufe der Steuerstaffel bekommt `amountsBasis: 'net'`.
    Nicht umgestellt: `prepaymentOverrides`, und eine Stufe, die über einen Wechsel des Satzes reicht, wird nicht geteilt
    (Satz am Beginn der Stufe). 409 „nichts umzustellen“ ohne passende Stufe, 400 ohne Monat, 404 ohne Mietverhältnis.
    Abgeschlossene Abrechnungen bleiben eingefroren; das Soll ist vor und nach dem Umstieg gleich (S1-5), `deviation`
    zeigt nur die Steuer, die auf die Kosten jetzt hinzukommt (vorher „enthalten“, E21). **Nur Monate mit Umsatzsteuer** (Durchsicht S1-4, `conversionContext`: Art der Einheit,
    Status wie im Schnappschuss, Antwort des Jahres über `vatTreatmentAt`): Umgestellt wird der erste zusammenhängende
    Abschnitt, die Steuerstufe an seinen Grenzen geteilt (danach eine Stufe `gross`, die sich eigens umstellen lässt);
    die Vorschau nennt die übrigen Monate in `skipped` mit Grund (`skippedReason`), ohne einen umstellbaren Monat 409
    mit Satz. **Netto setzt nur der Umstieg**: `requireNetFromConversion` (db/vatData.ts, im `guard` der
    Mietverhältnisse) lehnt ein `amountsBasis 'net'` für einen Monat, den die gespeicherte Staffel nicht netto führt,
    mit 400 ab (`netWithoutConversion` in shared/vatConvert.ts; am Ende der Option nur ihr erster Monat). Ausnahme (Praxistest 0.22): Ohne
    gespeicherte Stufe mit Option fragt das Formular, ob Kaltmiete und Vorauszahlungen netto oder brutto eingetragen sind
    (`asksEntered` in client/src/vatForm.ts); „netto“ schickt `vatEnteredNet: true`, und der Server nimmt netto dann für
    Monate mit Option und Zuschlag an (nicht für das Ende der Option). Der Umstieg
    kennzeichnet seinen Rumpf mit dem Symbol `VAT_CONVERSION`; das Formular übernimmt die Grundlage je Monat aus der
    gespeicherten Staffel (`keepAmountsBasis`, teilt auch das Ende der Option an jeder Grenze, S1-5: ein vorgezogenes und
    später entferntes Ende legt sonst Steuer auf brutto erfasste Beträge). Test api-umsatzsteuer-umstieg.test.ts.
  - **Mietkonto mit Umsatzsteuer** (S1-5, Spezifikation 5.4): `monthSoll` liest ohne ausdrückliche Behandlung
    `vatMonthOf(t, Monat)` aus `vatMonths`; so sind Tilgung, Mietkonto, Rückstand, „Monate als bezahlt“, Kontoauszug und
    `computePrepaymentCents` brutto samt Steuer, ohne dass ein Aufrufer die Steuer kennt. `snapshotFor` löst `vatMonths`
    über den Zeitraum hinaus auf (ab der ersten Stufe, nie vor dem Beginn, bis Dezember des Jahres nach der letzten
    Änderung, nie über das Ende); danach gilt die letzte Behandlung. `RentMonth`/`RentLedgerRow` tragen nur mit
    Steuerstaffel `sollVatCents` und `paidVatCents` (`vatInPaid`, Datum bis 31.12.). Nicht umgestellt: die
    Heizvorauszahlung einer getrennten Heizkostenabrechnung (Weg d), Kaution, Netto-Vorschläge im Kontoauszug,
    Sammelüberweisung (Stufe 2). Tests invariant-mietkonto-ust.test.ts (I6), client mietkontoUmsatzsteuer.test.tsx.
  - **Abrechnung mit Umsatzsteuer** (S1-6a.1, Spezifikation 6.1 Nr. 2 bis 5): Zeilen der Mieter tragen `inputVatCents`
    (`distributeWithinShares`, nicht bei Überträgen aus einer anderen Heizperiode). Je Mieter mit `vatMonths` setzt die
    Abrechnung `Statement.charge` (`statementCharge` in calc.ts: `splitCharge` über `monthWeights`; Vorauszahlung nur das
    Vereinnahmte aus der Tilgung, Steuer darin je Teil über `sliceVatsOf` wie im Mietkonto (Soll als Forderung,
    `claimSollWithVat`), bei „zuzüglich“ wie bei „enthalten“, also gleich Σ `paidVatCents` des Mietkontos (Durchsicht Geld
    S1-5, S1; C6 383,16 statt einmal im Jahr herausgerechnet 383,19; Invariante I6b in invariant-vorauszahlung-ust.test.ts). **Mehr gezahlt als das Soll** (Stufe unter 0, Durchsicht B4): Das Mehr ist Guthaben im Mietkonto, keine Vorauszahlung
    auf diese Abrechnung. Haben alle Monate mit Soll (auch die angenommenen vor dem Beginn des Kontos) dasselbe Verhältnis
    Steuer/Brutto (Behandlung, Satz, Anteil) und ist das Soll erreicht, setzt `prepayment` das Soll mit seiner Steuer an, die
    Steuer des Mehr ist der Rest; nichts offen heißt dann keine Steuer offen (#934: eigens gerundet blieb ein Cent als offene
    Steuer). Sonst ist die Steuer des Mehr die der Stufen unter 0, aus denen es stammt (anteilig über die Staffel), ohne
    Aufrechnung über die Klassen: Gleicht eine Gutschrift in einem steuerfreien Monat einen Fehlbetrag in einem steuerpflichtigen
    aus, ist dessen Steuer nicht vereinnahmt und wird nicht abgesetzt (§ 14 Abs. 5 Satz 2 UStG). Sie steht als offene Steuer bei
    offen 0,00 €, beziffert erklärt von `vat.prepayment-open-vat` (Hinweis, Gegenstand Mietkonto; Durchsicht #934, M1). Die
    Steuer des Solls zählt jede Stufe mit Vorzeichen, so gilt Steuer + offene Steuer = Steuer des Solls (I6b; dort unabhängig:
    nie mehr als die Steuer im Gezahlten, höchstens um die Steuer der Gutschriften darunter).
    Tilgung, Stichtag und angerechnete Bestandteile teilen `charge` und `prepayment.arrears` (`prepaymentReceipts`), welche
    Monate der Heizstaffel eine Abrechnung anrechnet, sagt eine Stelle (`heatingMonthOwner`); Jahreskorrektur gilt als vereinnahmt, mit der Steuer, die auf die Teilentgelte entfällt (#935, § 14 Abs. 5 Satz 2 UStG, UStAE 14.8 Abs. 7 Satz 1; zu wenig abgesetzt wird die Steuer darauf zusätzlich nach § 14c Abs. 1 UStG geschuldet, Abs. 10 Satz 2 und 3). Welche Monate sie deckt, sagt sie nicht; entschieden: Bei einem Verhältnis Steuer/Brutto im Jahr und erreichtem Soll gilt die Steuer des Solls (ein Mehr im selben Verhältnis). Sonst deckt sie zuerst die erfassten Teile der Tilgung in zeitlicher Folge mit ihrer Steuer (Rücknahmen vorweg): Erfasstes ist belegt, die angenommenen Monate nur vermutet, und eine Korrektur genau über das Erfasste ergibt die Steuer des Mietkontos (Goldens M1). Der Rest folgt den angenommenen Monaten vor dem Beginn des Kontos (#929) im Verhältnis ihres Solls; damit folgt die Steuer der Korrektur jetzt diesen Monaten (steuerfrei bis Juni, Konto ab Juni, Korrektur 4.100,00 €: 342,00 €, das Mehr ohne Steuer; vorher nach dem offenen Soll). Ohne angenommene Monate zählt der Rest bis zum offenen Soll in dessen Verhältnis, darüber in dem des ganzen Solls. Jedes dieser Verhältnisse liegt zwischen 0 und dem höchsten Verhältnis Steuer/Brutto eines Monats mit Soll über 0: Eine Gutschrift in steuerfreien Monaten drückt das Brutto des Solls, nicht seine Steuer, und hob es sonst über jeden Monat (Staffel aus #934, Korrektur 10.000,00 €: 1.571,85 € statt 1.988,94 €). Beginnt die Erfassung des Objekts erst nach dem Zeitraum, sind alle Monate angenommen (älteste Schuld zuerst, belegt vor vermutet). Die Steuer hat das Vorzeichen des Brutto und ist höchstens das Brutto, Korrektur 0,00 € ohne Steuer. **Derselbe Betrag ergibt dieselbe Steuer wie ohne Korrektur nur, wenn das Soll nicht erreicht ist oder ein einziges Verhältnis gilt** (I6b prüft beides und beliebige Korrekturen auf Vorzeichen und Betrag); `invoiced` aus
    `prepaymentInvoiced`), und `balanceCents = prepaymentCents − charge.costsCents`. Ohne Steuerstaffel fehlt `charge`
    (Leser nehmen `chargeOf`). **Mietkonto nicht geführt** (keine Mietzahlung des Objekts im Jahr, `ledgerInUse` wie
    beim Rückstandshinweis): Die Vorauszahlung laut Staffel gilt als vereinnahmt, Steuer aus dem Soll, nichts offen; mit
    Rechnung über die Vorauszahlungen sagt das `vat.prepayment-assumed` (Auskunft, beziffert, Gegenstand Mietkonto;
    Durchsicht Geld S1-5, S4); führt
    das Objekt das Mietkonto, ist ein Mieter ohne Buchung ganz offen. **Monate vor dem Beginn des Kontos eines
    Mietverhältnisses** (#929, `ledgerTenancy`: Dauerauftrag zum Monatsende, Erfassung im Laufe des Jahres) gelten ebenso
    laut Staffel als gezahlt (je Bestandteil mit Vorzeichen, Steuer des Solls), denn das Mietkonto führt sie nicht;
    `vat.prepayment-assumed` nennt dann Monate und Betrag. Bei einer Jahreskorrektur zählen sie für die Steuer ebenso, ohne
    Hinweis (den Betrag nennt der Vermieter, #935). Invariante I6b rechnet diese Monate unabhängig mit. Hinweise am Mietverhältnis, wenn Steuer herausgerechnet
    wird (beziffert, Durchsicht Geld S1-5, S3): `vat.not-agreed` bei bewusst „enthalten“ (Auskunft in `INFORMATIONAL`,
    färbt nicht), `vat.on-top-unknown` bei „Weiß ich nicht“ und `vat.staffel-convert` bei „zuzüglich“ mit Beträgen noch
    brutto (beide färben; derselbe Code wie die Zeile im Cockpit, Spezifikation 6.6); gilt im Zeitraum mehr als einer,
    stehen die, die eine Handlung verlangen, bei beiden je beziffert mit der Steuer ihrer Monate (Geldprüfung S1-6a, K3),
    die Auskunft nur ohne sie. Dazu `vat.prepayment-unpaid` (nur mit Rechnung über die Vorauszahlungen und
    offenem Soll, Gegenstand Mietkonto). Alle entstehen nach `charge`, `warnings` wird danach neu gebildet. **Rückfälle
    und Wechsel** (S1-6a.2, Spezifikation 5.3, 6.6): je Rückfall der Auflösung im Zeitraum eine Warnung am Mietverhältnis
    (`vat.status-missing`, `vat.option-small-business`, `vat.option-on-home`, `vat.option-refused`,
    `vat.parking-not-parking` (#890), aus einem Backup auch `vat.option-partial`), beziffert mit der Steuer, die `wouldBeRate` in diesen Monaten ergeben hätte (`splitCharge` einmal
    mit diesen Monaten steuerpflichtig, Differenz der Ausgangssteuer; vor 2007 kein Satz, kein Hinweis). Auskünfte
    (`INFORMATIONAL`): `vat.treatment-changed`, wenn Behandlung oder Satz im Zeitraum wechseln (G1, G3, Rz. 24), und
    `vat.usage-left-option` mit dem Satz aus 15.7, wenn eine Option im Zeitraum endet (Stufe steuerfrei außer
    `endReason 'contractEnd'`, oder Rückfall wegen Umbau oder Antwort „Nein“). **Position ohne Angabe**
    (`vat.input-unknown`, `error` an der Position, nennt die Mieter): `inputVatCents` fehlt, die Zeile eines Mieters mit
    mindestens einem steuerpflichtigen Monat im Zeitraum ist nicht 0, und die Position gilt nicht ohne Angabe als „keine“
    (`inputVatAssumedNone` in shared/vat.ts: Grundsteuer, Versicherung, „laut Gemeinschaftsabrechnung“ ohne
    Einschränkung, also auch eine Gebühr (Geldprüfung S1-6a, S3), sonst nie eine Gebühr; dieselbe Regel belegt das
    Formular vor). In jeder Abrechnung, auch der getrennten Heizkostenabrechnung; Brennstoff,
    Vorrat und Übertrag kommen mit S1-6d. `vat.reverse-charge` fehlt noch: Die Kategorie `AE` einer E-Rechnung kommt nicht
    bis an die Position. **Vorschlag in Staffelart** (Stelle 13): `Statement.prepaymentBasis` im Monat nach dem Zeitraum,
    nur mit `charge`: `'net'` nur, wenn der Monat steuerpflichtig ist und die Steuer hinzukommt (`chargedBasis` in
    shared/vat.ts; `onTop 'yes'` setzt den bestätigten Umstieg voraus. Durchsicht Geld S1-5, S2: eine Stufe am Ende der
    Option erbt `'net'`, der Vorschlag ist dann brutto 209,00 statt 192,00); bei `'net'` rechnet der Vorschlag je Zeile ohne `inputVatCents`. Das
    Anschreiben trägt `adjustment.basis` (im eingefrorenen Auszug `letters.*.adjustment.basis`, gelesen von
    `frozenStepLetters`). Die Übernahme in die Staffel schreibt den Betrag wie bisher, **sperrt aber bei einem Mieter mit
    Steuerstaffel**, wenn `basis` (ohne Angabe brutto) nicht der Art der Staffel im Monat der Stufe entspricht
    (dieselbe Regel `chargedBasis` über die Behandlung des Monats, die `stepInputOf` wie der Schnappschuss auflöst; Durchsicht
    Geld S1-5, M1): brutto 209,00 in eine netto geführte Staffel ergäbe ein Soll von 248,71. **Im Rückfall** (Monat nur
    durch Status fehlt, Kleinunternehmer, keine Gewerbeeinheit oder Antwort „Nein“ steuerfrei) sperrt sie bei netto
    geführter Staffel in jeder Art (Geldprüfung S1-6a, S4): brutto übernommen gälten nach dem Beheben 248,71, netto fehlte
    bis dahin die Steuer; der Vorschlag darf dort brutto sein. Ebenso ein Stellplatz beim Kleinunternehmer (zulässig, kein
    Rückfall, steuerfrei nur durch den Status; `exemptOnlyByStatus` in shared/vat.ts). Das Ende der Option (Stufe `exempt`, netto geerbt) ist kein
    Rückfall, brutto angekündigt wird übernommen.
    Umgerechnet wird nicht, der Vermieter trägt die Stufe selbst ein. **Einzelbeträge mit Steuer je Nutzer** (S1-6d,
    Spezifikation 6.5): `CostItem.tenancyAmountsVat` gilt für die Zeile dieses Mieters (höchstens sein Anteil), die
    übrigen teilen `inputVatCents` der Position; mit Angabe für den Mieter kein `vat.input-unknown` für ihn. Was die übrigen
    mit ihren Anteilen nicht tragen können, sperrt mit `vat.amounts-vat-rest` (Fehler, beziffert, nennt die Angaben je
    Mieter); es geht nie still an den Vermieter.
  - **Zeilenfabrik und Steuer je Quelle** ([rowVat.ts](rowVat.ts), Umbau nach S1-6e): Jede Zeile mit Betrag entsteht
    über `makeRow` bzw. jede synthetische Position über `makeSyntheticItem`, mit einer `RowVat` (`known`, `derived` aus
    Quellen, `none`, `unknown` mit Lücke). Das Ledger je Abrechnung (`createVatLedger`) führt je Quelle (Position,
    synthetische Position, Übertrag, Vorrat, CO₂-Topf, Erstattung) die erwartete Steuer und die Zeilen; `unknown` ist eine
    Lücke, aus der `vat.input-unknown` entsteht (Art `item` an der Position, `stock`/`plant` an der Anlage). Gegenbuchungen
    tragen die Steuer ihrer Überträge mit anderem Vorzeichen, die Zeile des Vermieters zu einem Topf −Σ der Abzüge.
    `landlordRows`, `fuelCounterRows` und `fuelSynthetic` sind gebrandet (`BuiltRow`, `BuiltItem`), ein Objektliteral
    übersetzt dort nicht; für `st.rows` verbietet ein Wächter in row-vat.test.ts `rows.push({` außerhalb der Fabrik
    (erlaubt nur die Kürzung nach § 12 HeizkostenV, `cutOf.rows`). **Ledger nach Objektidentität**: Eine Kopie einer Zeile
    (`{ ...r }`) verlöre ihre Lücke; Weg b übernimmt Zeilen, Lücken und Spuren der Teilabrechnung (`settlementVatLedger`,
    `adoptLedger`); ob eine Lücke sperrt (`vat.input-unknown`), entscheidet die Abrechnung des Objekts mit ihren eigenen
    Monaten, die Teilabrechnung meldet nichts (Durchsicht B1: die Monate der Heizperiode übersahen eine Option, die erst danach
    beginnt). `SettlementOptions.onVatTrace` gibt die Spuren für die
    Invariante I9 heraus (invariant-vat-quelle.test.ts: je Quelle ohne Lücke Σ Steuer der Zeilen = Erwartung, jede Zeile
    in genau einer Spur, jede Lücke mit Anteil bei einem Mieter mit steuerpflichtigem Monat dieser Abrechnung ein sperrender
    Hinweis und keiner ohne, `vatNoticeProblems`; dazu I3 mit Steuer je Lieferung über zwei Heizperioden; fuel-stock-invariant.test.ts prüft die
    Steuer des Vorrats: Übergabe an die Folgeperiode, Teil im Endbestand plus verbrauchter Teil je Lieferung, Heizzeilen
    = Positionen + Anfangs- − Endbestand). **Eingefrorener Übertrag**: Gilt sein
    eingefrorener Betrag, gilt auch seine Steuer (`heating[].fuel.carries[].inputVatCents`); fehlt sie im Stand, wird sie
    aus der Position von heute abgeleitet. Die Steuer der Zeilen steht als optionaler Pfad im Auszug
    (`statements[].rows[].inputVatCents`, `landlord.rows[].inputVatCents`).
  - **Druck und Leser** (S1-6b, Spezifikation Abschnitt 4 „Was wo steht“): Bei `basis 'net'` stehen `{VorauszahlungNeu}`
    und `{VorauszahlungBisher}` mit „zuzüglich Umsatzsteuer“ (`LetterFacts.netBasis`), ebenso „Brief kündigt an“ der
    Übersicht. `{Kosten}` ist `charge.costsCents`; neue Platzhalter `{Rechnungsnummer}` (vor S1-7 leer),
    `{SteuernummerVermieter}` (Objekt vor Einstellungen, Steuernummer vor USt-IdNr.), `{ErgebnisNetto}`,
    `{ErgebnisUmsatzsteuer}`, ohne Umsatzsteuer leer (kein `LetterField` in einer CHECK-Liste, keine Migration;
    vat-neutral nimmt die vier Schlüssel aus). Die Aufstellung eines Mieters mit steuerpflichtigem Monat (`isVatInvoice`)
    ist eine Rechnung mit **einem** Netto (Durchsicht M1): bei „zuzüglich“ ohne steuerfreien Teil die Spalten „abzüglich
    Vorsteuer aus den Rechnungen“ und „Ihr Anteil netto (Entgelt)“ (`invoiceColumns`), darunter Entgelt, Steuer „auf“,
    Rechnungsbetrag; bei „enthalten“ keine Spalten, „Summe Ihrer Kosten (brutto)“, „darin Umsatzsteuer“, „Entgelt netto“;
    mit steuerfreiem Teil oder gemischten Arten ohne Spalten, hergeleitet aus den Kosten brutto (`invoiceSummary`, Satz aus
    `invoiceNotes`). Vorauszahlungen netto/Steuer/brutto nur bei `prepayment.invoiced`, sonst „bereits gezahlt“. Die letzte
    Zeile ist der Saldo wie im Brief; netto und Steuer in verschiedener Richtung tragen je ihr Wort (M2, auch
    `{ErgebnisNetto}`/`{ErgebnisUmsatzsteuer}`); mit offener Vorauszahlung davor der Zahlbetrag „Rechnungsbetrag abzüglich
    gezahlter Vorauszahlungen“ und das offene Soll mit Satz (M3, E22). Vermerk an `!st.invoice` (`invoiceMark`, M4): offen
    „Entwurf, keine Rechnung“, abgeschlossen ohne Nummer „Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)“;
    der Fußsatz (`invoiceFooter`) erst mit Nummer. Kopfzeile „USt-IdNr.“ oder „Steuernummer“ (`vatIdentLabel`). Die vier
    Platzhalter zeigt der Vorlagen-Editor nur mit Steuerstaffel bzw. Regelbesteuerung (`letterVatFieldsFor`,
    `installationVatFields`). Rechenweg je
    Zeile mit „darin Umsatzsteuer“ und „Ihr Anteil netto“, Kachel „Umsatzsteuer berechnet“ (`settlementTotals.vatCents`),
    Kontrollansicht je Mieter, offene Posten mit `dueVatCents`/`openVatCents` und „davon Umsatzsteuer“ je Zahlung
    (`paymentVat`, kumulativ gerundet, Plan E16), Erinnerung und QR-Zweck mit Rechnungsnummer. Wohnungsmieter drucken
    wie bisher; eingefrorene Stände ändern sich nicht. Tests vat-golden.test.ts,
    invariant-vat.test.ts, prepayment-steps.test.ts.
  - **Exporte, Stand, Vergleich, Steuerseite** (S1-6c, Spezifikation 5.7, 5.8): Format 2 des eingefrorenen Stands
    (`FrozenExtract` mit `charge` und `invoice`, db/CLAUDE.md), JSON-Export Fassung 2, Zeilen der Steuer in der
    Abrechnungs-CSV, neun Spalten am Ende der Übersichts-CSV (`vat` an `OverviewSettledRow`, `Kosten (EUR)` ist
    `charge.costsCents`). `compareWithFrozen` meldet auch eine geänderte Steuer im Saldo bei gleichem Betrag
    (`SettlementDeviation.vat`, `differenceCents` 0) und nennt die Rechnungsnummer des Stands (`invoiceNumber`);
    client/src/closedStand.ts nennt die Steuer ohne Vorzeichen in „Nachzahlung“ bzw. „Guthaben“ und sagt „Schließen Sie neu ab, ist die Rechnung Nr. … zu berichtigen.“ `taxReport.vatNotYet`
    speist den Hinweis der Steuerseite (`vatIncomeText`, je Grundlage; nennt Betrag je Mieter und was Mietfuchs nicht kennt:
    Zeilen 28, 79, 84):
    `vatCents` aus denselben Teilen wie die Einnahmen (`receivedIncome` mit `vatSink`: Tag des Eingangs, Zehn-Tage-Regel,
    Monate früherer Jahre; Steuer je Teil `sliceVatsOf` wie im Mietkonto; `sliceBucket` ordnet jeden Teil ein, `book` bucht
    Cent und Steuer zusammen, Invariante in invariant-steuer-zufluss.test.ts) plus die Steuer der Zahlungen aus der Abrechnung
    im Jahr (`settlementVat`, in index.ts aus `claimsOfStock` über `settlementVatInYear`, je Zahlung `paymentVat`),
    `sollVatCents` aus dem Soll des Mietkontos (Durchsicht M2). Tests vat-exporte.test.ts.
    **Eigene Zeile „Vereinnahmte Umsatzsteuer“** (#884, Vordruck 2025 Zeile 27, Kennzahl 09): `book` legt dieselbe Steuer je
    Zeile an das Mietverhältnis (`TaxReceivedTenancy.vat`, `TaxVatParts`: Miete, Umlagen, frühere Jahre samt „davon“),
    `withVatLines` in calc.ts die Steuer der Abrechnungszahlungen (`settlementVat`, Zeile 21/23) und die Steuer im Soll je
    Bestandteil (`received.vatSoll`, aus `claimSollWithVat` wie `sollVatCents`). `tenancyIncome`/`incomeLines`
    (shared/taxIncomeLines.ts) ziehen sie aus ihren Zeilen in `vat`; Zeile 32 und `totalCents` bleiben. Seite
    (`incomeTable`, Zeile `vat`, `unitRows`), Einnahmen.csv (Spalte nur mit Steuer) und Gesamtsicht lesen daraus. Ohne
    Steuerstaffel fehlen alle Felder, keine Zahl ändert sich. Erstattete und gezahlte Umsatzsteuer (Zeilen 28, 79) und die
    abziehbare Vorsteuer (Zeile 84) kennt Mietfuchs nicht; sie stehen nur im Hinweis. Invariante in
    invariant-steuer-zufluss.test.ts (Σ Teile = vereinnahmt, Zeilen + Steuer = Zeile 32, Σ Soll = `sollVatCents`).
  - **Rechnung beim Abschluss** (S1-7.1, Spezifikation 6.3, 15.14; [invoice.ts](invoice.ts)): Je Mieter mit Rechnung
    (`isVatInvoice`) stellt `issueForSettlement` im Vorgang des Abschlusses aus, vor dem Einfrieren, damit Anschreiben und
    Stand die Nummer tragen (`invoice` im Format 2, `{Rechnungsnummer}`). Modell `invoiceModelOf` (Art `B`, offen für
    Berichtigung `corrects`/`K` in S1-7.2), E-Rechnung im Kernformat über `toCii`: je Satz eine Gruppe S, steuerfreier Teil
    als Gruppe E mit `EXEMPTION_REASON` und als Satz in BT-22, Zeilen nach den Anteilen geteilt (`largestRemainder`),
    `seller.id` = Steuernummer (E28), BT-113 = vereinnahmte Vorauszahlungen, Zahlbetrag `invoicePayableCents` (bei Guthaben
    negativ, Art 380), kein Fälligkeitstag, nur Zahlungsbedingungen; bei Lastschrift ohne Zahlungsanweisung (#945, Abschnitt
    Nachzahlung bei Lastschrift). Bei „Ja“ auf Frage 10 immer Endrechnung mit Absetzung
    (E17), bei „Nein“ nur der gezahlte Betrag in BT-22. **Was fehlt, sperrt nur die Rechnung, nie den Abschluss**
    (`invoiceBlockers`, 6.3 Nr. 2): Steuernummer oder USt-IdNr. (`vat.invoice-data-missing`), Frage 10 „Weiß ich nicht“
    oder ohne Antwort (`vat.prepayment-invoice-unknown` mit `PREPAYMENT_UNKNOWN_SENTENCE`; ohne Antwort vorsichtig wie
    „Weiß ich nicht“), Anschrift; ebenso eine Verletzung nach `en16931Violations`. Diese Hinweise stehen nicht im
    Katalog der Berechnung, nur in `invoicePending` der Abrechnung und in der Antwort des Abschlusses
    (`invoices: { issued, pending }`). Bis 250,00 € (`ustdv.small-invoice-limit`) und beim Kleinunternehmer keine
    E-Rechnung (`eInvoiceDue`); dann ist die PDF aus dem Modell die Rechnung (E8). **Archiv**: Zeile in `issued_invoices`
    (Modell als JSON mit SHA-256, gesperrt bis 31.12. des achten Jahres nach `retentionLock`), XML als Dokument
    `e-rechnung` in `dokumente/` mit Sperre, `inTaxZip: false`; die Nummer `{Objekt}-B-{Zeitraum}-{Mietverhältnis}-{Zeit}`
    mit Kurzzeichen, die erst hier entstehen. Die XML entsteht im Vorgang vor dem Festschreiben; rollt die Transaktion danach zurück, räumt `transactionRemovingOnRollback` (um die Transaktion der vier Routen, die ausstellen; „Rechnung ausstellen“ läuft seit Durchsicht B1 ganz in einer) jede geschriebene Datei (N5, wie D1 bei der lesbaren Fassung). Ein Fehler nach dem COMMIT (Nummern der Belege, Ordner, Journal) lässt sie stehen. Wiederöffnen und erneut Abschließen behält eine Rechnung des Archivs (keine
    zweite), GET der Abrechnung legt sie aus dem Archiv über den Stand. Routen: `POST /api/settlement/:period/invoices`
    („Rechnung ausstellen“ nach dem Nachtragen, 409 offen, 201 mit `issued`, sonst 200), `GET /api/invoices/:number/model`
    (`view` aus der abgelegten XML zurückgelesen bzw. aus dem Modell, `intact`, `hasPdf`), `POST …/pdf` (lesbare
    Fassung, nur `%PDF-`, einmal, gesperrt; Verweise auf Mietverhältnis und Wohnung über `reachable` aus retention.ts,
    also `NULL`, wenn es sie nicht mehr gibt; scheitert das Einfügen, geht die Datei wieder weg), `GET …/zip` (XML und
    PDF; ohne eine abgelegte Datei 409 mit Satz statt eines leeren ZIP). Die PDF setzt der Browser
    (client/src/invoiceIssue.ts) mit der Fußzeile „Lesbare Darstellung der E-Rechnung Nr. …; maßgeblich ist die
    XML-Datei.“, sobald die Seite Abrechnung nach dem Ausstellen geöffnet wird, und spätestens „Rechnung als ZIP
    herunterladen“ (nicht beim Abschluss selbst). `GET /api/tenancies/:id/invoices` nennt die geltenden Rechnungen eines
    Mietverhältnisses (`tenancyInvoices`: Zeitraum, ausgewiesene Steuer) für Frage 11 in den Stammdaten. **Jeder Leser
    eines Stands nimmt die geltende Rechnung aus dem Archiv** (D3), nur bei gleichem Inhalt: Abrechnung
    (`withArchivedInvoices`), Anschreiben und Zweck des QR-Codes (`withArchivedLetters`, `{Rechnungsnummer}`),
    JSON-Export, Übersicht und `compareWithFrozen` (`archivedInvoiceMaps`), dazu die offenen Posten (N4: `invoiceFactsIn` in
    `closedBalancesOf` über `Stock.issuedInvoices` und `archiveFromRows`; Zahlungserinnerung, Mietkonto, Kontoauszug, `/api/settlement-claims`). Passt der Stand nicht zur Rechnung (R2), trägt
    die Zeile statt `invoice` `invoiceStanding` (Nummer und Tag der maßgeblichen Rechnung, der Vermerk nennt sie).
    **Zwei Fragen, zwei Schlüssel** (N3): Ob berichtigt wird, entscheidet `invoiceContentKey` über das **Soll** der
    Vorauszahlungen (vereinnahmt und offen, je mit Steuer) samt Antwort auf Frage 10, nicht über das Vereinnahmte (R3:
    eine Zahlung nach dem Ausstellen ist keine Berichtigung, UStAE 14.11 Abs. 4). Ob das Papier des Stands die Rechnung
    ist, entscheidet `invoicePaperKey`: dazu die abgesetzten Vorauszahlungen (gezahlt brutto und Steuer, offen) und der
    Zahlbetrag. Zählt der Stand eine spätere Zahlung mit, trägt er die Nummer nicht, auch nicht direkt nach einer K, die
    mit den Vorauszahlungen zum Tag der berichtigten Rechnung rechnet; nie zwei Papiere mit derselben Nummer und
    verschiedenen Beträgen. Den Rechnungsteil aus dem Modell zu nehmen, wurde verworfen: Ergebniskasten, Anschreiben und
    Zahlbetrag folgen dem Stand. Rechnet eine Berichtigung, setzt sie die bis zum Tag der geltenden Rechnung vereinnahmten
    Vorauszahlungen ab (`SettlementOptions.invoiceReceiptsUntil` aus `invoiceDatesOf`, § 14 Abs. 5 Satz 2 UStG). Frage 10
    liest `prepaymentInvoicedAt` (shared/vat.ts): für die Heizvorauszahlung einer getrennten Heizkostenabrechnung die
    eigene Stufe, ohne sie die Antwort für alle Vorauszahlungen (R4). Geltend ist je Mieter die Zeile, die keine andere
    berichtigt (`currentInvoiceRows`, D6), nicht die mit dem spätesten Zeitpunkt. Die Kurzzeichen der Nummer stehen am
    Objekt und am Mietverhältnis; fehlen sie dort (Sicherung von vor dem Ausstellen eingespielt), nimmt `codesFor` die der
    jüngsten Rechnung im Archiv, ein neues meidet die des Archivs (D5). **Stellplatz mit Umsatzsteuer** (R5):
    `vat.invoice-parking` hält die Rechnung an, bis Frage 4 erfasst, ob der Mieter Unternehmer ist (§ 14 Abs. 2 Satz 2,
    Abs. 4 Satz 1 Nr. 9 UStG); auch für Berichtigungen. **Frist** `invoiceDue` in „Demnächst fällig“ und im Kalender:
    sechs Monate nach Ende des Zeitraums (`ustg.invoice-due-months`, § 14 Abs. 2 Satz 2 UStG), ab 30 Tagen vorher offen,
    der Satz nennt § 26a Abs. 2 Nr. 1 UStG; je Mieter mit Steuerstufe ohne Rechnung im Archiv, für die Rechnung H je
    Anlage und Heizperiode (`plantId`, `plantName`, Weg d, R4; nur Mieter, die die Anlage versorgt). Tests invoice.test.ts, api-rechnung.test.ts,
    fristen-cockpit.test.ts. Getrennte Heizkostenabrechnung als eigene Rechnung H: docs/heizung.md (Weg d).
  - **Berichtigung, Rücknahme, Wegfall** (S1-7.2, Spezifikation 5.6, 15.16, Plan E10; `correctionPlan`, `standingNotices`
    in [invoice.ts](invoice.ts)): **Das Archiv entscheidet, nicht der Verlauf.** Gilt für Mieter und Zeitraum (und Anlage,
    `archivedInvoices`) schon eine Rechnung, ist jede neue Fassung eine Berichtigung (Art `K`, `corrects` = die geltende
    Nummer, `typeCode 384`, BG-3 mit Nummer und Tag, Satz „Berichtigung der Rechnung Nr. … vom …“, § 31 Abs. 5 UStDV);
    sie entsteht nur, wenn sich der Inhalt ändert (`invoiceContentKey`: Beträge, Steuer je Satz, Vorauszahlungen, Zeilen),
    sonst gilt die Rechnung weiter (Wiederöffnen ohne Änderung, Rücksprung oder Sicherung über den Abschluss mit denselben
    Zahlen). Eine E-Rechnung wird als E-Rechnung berichtigt, auch ohne Steuer (vorsichtige Auslegung). Grund `reason`:
    `withdrawn` (Stufe `exempt` mit `endReason 'withdrawn'` im Zeitraum, Steuer sinkt): ohne `consentOn` keine
    Berichtigung, `vat.option-withdrawn` an Abrechnung, Abschluss und im Cockpit, die Rechnung bleibt maßgeblich (§ 14c
    Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5 UStG); mit `consentOn` Berichtigung beim nächsten Abschluss. `usageLeft` (Stufe
    mit `endReason 'usageLeft'` oder Bestätigung „no“ im Zeitraum): sofort, ohne Zustimmung (§ 14c Abs. 1 Satz 2, § 17
    Abs. 1 UStG); solange die abgeschlossene Abrechnung noch Steuer trägt, bietet `vat.option-refused` das Wiederöffnen an.
    Sonst `reopen`. **Ende ohne Grund** (R1): Fällt die Steuer für Monate der Rechnung weg, ohne dass die Stufe einen
    Grund nennt (oder ist die Steuerstaffel entfernt), berichtigt Mietfuchs nicht; `vat.option-end-reason` sagt, dass
    der Grund über den Weg entscheidet (Rücknahme mit Zustimmung oder Wegfall beim Mieter), und Frage 11 in den
    Stammdaten fragt ihn. **Je Monat, nicht nach der Summe** (N1): Das Modell hält die Monate mit Steuer fest (`taxMonths`, `taxedMonthsOf` mit derselben Auflösung wie der Schnappschuss); verliert einer davon die Steuer ohne Grund oder durch eine Rücknahme ohne `consentOn`, sperrt die Berichtigung, auch wenn höhere Kosten die Steuer insgesamt steigen lassen. Ältere Modelle ohne `taxMonths` entscheiden nach der Summe. **Falsch eingetragen** (N2, `endReason 'misentered'`, Schritt 0136): Verliert ein Monat der Rechnung die Steuer, ohne dass die Option endet (Beginn später, Option entfernt), fragt Frage 11 in den Stammdaten auch ohne Ende (`lostTaxOf` aus `taxMonths` von `GET /api/tenancies/:id/invoices`); der Grund steht an einer Stufe `exempt` ab dem ersten solchen Monat vor der Option. Entscheidung: wie die Rücknahme, Berichtigung nur mit `consentOn` (sonst `vat.option-withdrawn` mit eigenem Satz), denn eine Rechnung mit gesondert ausgewiesener Steuer gilt als Ausübung der Option (UStAE 9.1 Abs. 3 Sätze 6, 7), und deren Rückgängigmachen wirkt erst, wenn die Gefährdung des Steueraufkommens beseitigt ist (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG, UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 11); als Berichtigung nach § 14c Abs. 1 Satz 2 ohne Zustimmung stünde der Vermieter mit einer Steuer da, die das Finanzamt weiter verlangt. Fehlten die Voraussetzungen der Option, ist der Grund „Nutzung ohne Vorsteuerabzug“ der Weg ohne Zustimmung. Die K trägt `reason 'misentered'`, BT-22 nennt die Zustimmung, die Steuer aus den Vorauszahlungen wird wie bei `withdrawn` berichtigt, und der Satz dazu sagt, dass die Berichtigung erst mit der Rückzahlung wirkt (UStAE 14c.1 Abs. 5 Satz 4). **Steuer aus den Vorauszahlungen bei Rücknahme oder Wegfall** (V2, `prepaymentVatRefundCents`, `prepaymentRefundNote`): Die K setzt nur das Entgelt der Vorauszahlungen ab (Fall G4: 2.400,00 €, zahlbar 104,00 €); die Steuer, die die berichtigte Rechnung dort absetzte (456,00 €), steht als Guthaben im Mietkonto (Soll ohne Steuer), und BT-22 berichtigt ihren Ausweis mit (UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 5 Satz 4, Abs. 7 Satz 3, Abs. 11). Zahlungen nach dem Abschluss ändern die Abrechnung nicht und sind keine Berichtigung (UStAE 14.11
    Abs. 4). **Anschreiben zur Berichtigung** (Fall G4: der Brief nannte nur „Nachzahlung 104,00 €“, der Mieter hatte mit B 119,00 €
    Guthaben): ein fester Absatz, kein Baustein (die Bausteine stehen per CHECK fest, keine Migration), `correctionParagraph` in
    shared/letter.ts aus `StatementLetter.correction` (eigene Nummer, berichtigte Nummer und Tag, Grund, Ergebnis der berichtigten
    Rechnung `previousBalanceCents` aus ihrem Modell, `prepaymentVatRefundCents`). Decken die Monate der Erstattung nicht den
    ganzen Zeitraum (Ende mitten im Zeitraum, Option erst ab Juli), nennen Brief und BT-22 sie gleich (`prepaymentVatRefundMonths`,
    `refundSpanText`: „ab Juli 2025“). Sind sie unbekannt oder gewinnt die K zugleich Monate mit Steuer, bleibt der Brief beim Satz
    ohne Monate und BT-22 sagt „für die Monate, in denen keine Umsatzsteuer mehr anfällt“. Nie eingefroren: `withArchivedLetters` setzt
    es beim Lesen aus dem Archiv (`letterCorrectionOf`, nur wenn der Stand die K trägt), so auch nach „Rechnung ausstellen“ und
    in der getrennten Heizkostenabrechnung. Die Oberfläche setzt den Absatz nach der Einleitung vor das Ergebnis
    (client/src/letterView.ts, auch unter der Tabelle ohne Anschreiben) und im Kopf der Aufstellung eine Zeile „Berichtigung der
    Rechnung Nr. … vom …: bisher …, jetzt …“ (`correctionLine`). **Kein Rücksprung über „Rechnung ausstellen“** (D4, revert.ts): eine Gruppe mit neuer Zeile in
    `issued_invoices` lehnt der Rücksprung mit Satz ab; der Generator der Invariante nimmt die Route in einem festen
    Schritt. Abgeschlossen mit abweichendem Inhalt und ohne K nennt `vat.invoice-correction-due`, „Rechnung ausstellen“
    stellt die Berichtigung aus. Die Vorschau einer Sicherung nennt Rechnungen, die seitdem ausgestellt wurden
    (`invoiceArchiveNote` in db/snapshotPreview.ts): Sie bleiben (`keepLockedRows`), die Abrechnungen kommen aus der
    Sicherung. Tests vat-golden.test.ts (G4, G4b), api-rechnung-berichtigung.test.ts, api-rechnung-heizung.test.ts.
- **Abschlüsse sind eindeutig je (Objekt, Zeitraum).**
- **Routen nehmen `?property=`**, beim Anlegen einer Wurzel `propertyId` im Rumpf (`propertyOf`).
  **Fehlt die Angabe und gibt es genau ein Objekt, gilt dieses**; bei mehreren 400 statt still
  alle. Belege, Backup, die Gesamtsicht der Steuer (`/api/tax/overview`) und die globale Suche (`/api/search`, #1060:
  `?only=`/`?prefer=` statt `?property=`, Index in [search.ts](search.ts), gemerkt in Teilen je Quelle in [searchIndex.ts](searchIndex.ts)) sind installationsweit.
- **Ändern und Löschen prüfen das genannte Objekt** (#692, `requireInProperty` in index.ts): `PUT` und `DELETE
  /api/<Sammlung>/:id` und `PUT /api/costItems/:id/split` lehnen mit 409 und Satz ab („Diese Wohnung gehört zu „A“, gewählt
  ist „B“. Geändert wurde nichts. Wechseln Sie zu „A“ oder laden Sie die Seite neu.“, ohne Bezeichnung „Ohne Namen“), wenn `?property=` ein anderes Objekt nennt als das des Datensatzes (Wurzel oder geerbt wie
  in `narrowToProperty`). **Ohne `?property=` gilt die Kennung allein, wie bisher**, auch bei mehreren Objekten: Skripte
  und alte Tabs arbeiten weiter, und Seiten über alle Objekte (Ordner der Belege) nennen keines. Beim Verschieben einer
  Wohnung nennt die Adresse das bisherige Objekt, der Rumpf das neue. Die Oberfläche schickt das gewählte Objekt mit
  (Wächter in client/src/pages/objektBeimAendern.test.tsx). **Dieselbe Prüfung als Vorschaltung** (`RECORD_ROUTES`) vor
  jeder Anfrage außer GET an `/api/heating-plants/:id/…` und `/api/heating-settlement/:plant/…` (Heizanlage),
  `/api/fuel-deliveries/:id`, `/api/co2-refunds/:id`, `/api/deposit-entries/:id`, `…/from-payment/:paymentId` (Zahlung),
  `/api/rent-increases/:id` und unter `/api/tenancies/:id/…` (Mieterwechsel, Mieterhöhung) und `/api/units/:id/…`
  (Zwischenablesung); sie liest vor dem Schreiben in einem eigenen Vorgang. Das Objekt eines Datensatzes liest
  `propertyOfRecord` mit einer Abfrage nach Kennung. **Beim Anlegen und Ändern** prüfen `/api/tenancies` (Wohnung), `payments`
  und `/api/deposit-entries`, `/api/co2-refunds` (Mietverhältnis) und `readings` (Zähler) einen Verweis im Rumpf gegen
  `?property=` (`requireReferencesInProperty`, `requireReferenceInProperty`); ein PUT hängt so nichts in ein anderes Objekt
  um. Die Oberfläche nennt das Objekt auch beim Anlegen (dritter Wächter in client/src/pages/objektBeimAendern.test.tsx). Ohne Prüfung, mit Grund: `/api/properties/:id/…` (die Kennung ist das
  Objekt), Auswertungen (am Beleg, Objekt fest nach der ersten Buchung, `placeAssessment`), Belege, Kontoauszug, Rechtswerte, KI, Verlauf,
  Vorversionen, Geräte (installationsweit), `/api/settlement/:period/…` und `/api/rentledger/:year/…` (Objekt nur aus
  `?property=`), Anschreiben je Mietverhältnis (`letterTarget` prüft schon), `/api/rent-increase-group…` (#1044, die
  Mitglieder nennen ihre Mietverhältnisse selbst und gehören oft zu mehreren Objekten), `/api/invoices/:number/*` (die Nummer nennt Objekt und Mietverhältnis selbst, das Archiv gilt installationsweit und bleibt auch nach dem Löschen des Objekts). Eine Ablehnung schreibt nichts und legt
  keinen Schritt im Verlauf an (api-objekte.test.ts, api-mieterhoehung-schreiben.test.ts).
- **Einstellungen**: Name und Adresse gehören zum Objekt (`settings.house_name`/`address` stehen
  nur noch für den eingefrorenen Eingang da). Vermieter, IBAN und Zahlungsfrist sind in `settings`
  die Vorgabe, am Objekt `null` = „Vorgabe gilt“ (`effectiveLandlord` in client/src/landlord.ts). **Geerbt wird
  immer, sichtbar gemacht bei einem anderen Vermieter** (#761, `otherLandlord`, `inheritedForOther` in shared/landlord.ts; Name
  ohne Groß-/Kleinschreibung und Mehrfach-Leerraum verglichen): Feld und Karte des Objekts nennen die geerbten Werte im
  Wortlaut, Speichern fragt einmal nach (`inheritQuestion` in client/src/propertyForm.ts; „Übernehmen“ trägt Anschrift,
  Kontakt und IBAN am Objekt ein, der Druck bleibt gleich), und das Cockpit zeigt für solche Bestände einen Hinweis in der
  Zeile „Vermieter und Bankverbindung“, bis eigene Angaben oder die übernommenen am Objekt stehen.
- **Die db.json kennt keine Objekte** (`LegacyUnit`, `LegacyMeter`, `LegacyCostItem` in store.ts).
  Tests, die einen Bestand in die Datenbank bringen, gehen über `openDatabaseWithStock`.
- **Oberfläche**: `PropertyProvider` (client/src/property.tsx), Abrufe mit `withProperty`. Nach dem
  Wechsel in ein Objekt ohne Wohnungen steht oben „Zurück zu …“ (#157, client/src/propertyView.ts).

## Abrechnungszeitraum (#208)

Ein Objekt rechnet im Kalenderjahr oder in eigenem Rhythmus ab. **Der Zeitraum ist ein eigener
Schlüssel** `PeriodKey` (`'JJJJ-MM'`, Monat des Beginns, Markentyp), kein Jahr: `cost_items.period`,
`closed_settlements.period`, `closed_settlement_history.period`, `prepayment_overrides.period`,
`assessments.requested_period`. Kalenderjahre bleiben, was Tatsache über einen Beleg ist
(`uploads.year`, `assessments.year`, `detected_year`, `requested_year`).

- **Zeiträume werden berechnet, nie gespeichert** ([shared/period.ts](../../shared/period.ts)): aus
  `period_start_month` und `period_changes` lückenlose Zeiträume bis zwölf Monate
  (`bgb.max-period-months`), vor jedem Wechsel ein Rumpf. Aus Text wird ein Schlüssel nur dort
  (Wächter in period.test.ts). `computeSettlement` rechnet über die Grenzen des Zeitraums; eine
  Wache in calc-zeitraum.test.ts verbietet Kalenderdaten in seinem Rumpf.
- **Mietkonto und Steuer bleiben Kalenderjahr**; Abrechnung und Mietkonto teilen `ledgerRows`.
- **Die nackte Jahreszahl gilt nur beim reinen Kalenderobjekt**, sonst 404 mit Satz, damit ein
  alter Tab nie still einen Rumpf bekommt. Ebenso beim Schreiben (`year` statt `period`,
  vierstellige Jahreskorrektur → `PeriodError`). Schickt ein Tab Jahreszahlen, gilt sein Stand
  vollständig. Ein ungültiger `period` ist 400; ein Schlüssel, den es für das Objekt nicht gibt,
  wird abgelehnt, beim Wiederherstellen ebenso (`orphanPeriodKeys`).
- Die Frist kommt vom Server (`Settlement.deadline`, `settlementDeadline`, `bgb.deadline-months`)
  und friert mit ein.
- **Wechsel des Rhythmus nur mit Vorschau** ([db/periodChange.ts](db/periodChange.ts),
  `POST /api/properties/:id/period/preview`, `PUT …/period`), mit Marke (`token`; stimmt sie nicht
  mehr: 409 mit neuer Vorschau). Ändert sich ein abgeschlossener Zeitraum: 409. Jahreskorrekturen
  werden neu erfasst, wenn ein Mietverhältnis Monate in anders geschnittenen Zeiträumen bekommt
  (eine gezahlte Summe lässt sich nicht verteilen). **Datierte Positionen und solche mit angegebenem Jahr behalten beim
  Zeitraumwechsel ihr Jahr** (`keepsTaxYear`, `keptTaxYear`, #478): Alle drei Stellen, die das Jahr im Ziel bestimmen
  (Vorschau, Probelauf, Schreiben), fragen zuerst `keptTaxYear`; gleich dem Kalenderjahr des Ziels bleibt es trotzdem
  gespeichert. Liegt es danach außerhalb der Kalenderjahre des Ziels, nennt die Vorschau es (`keptTaxYears`, Satz mit
  Spanne, in der Marke). Nur eine Position ohne Datum und ohne Jahr fragt die Vorschau, wenn sie in einen Zeitraum über
  zwei Kalenderjahre gelangt, vorbelegt und geklemmt; wechselt sie das Steuerjahr, nennt es jeder Weg (`taxShifts`,
  `splitNotes`, `moves[].taxShift`). Verschoben wird über dieselbe Schreibprüfung wie beim Speichern (ohne Rückfrage,
  `periodChange`). Invarianten: invariant-wechsel-steuerjahr.test.ts (`runRoundTrip`, hin und zurück).
- **Kalte Rechnungen mit Leistungszeitraum über zwei Zeiträume werden beim Speichern nach Tagen
  aufgeteilt** ([serviceSplit.ts](serviceSplit.ts), Leistungsprinzip); jeder Teil trägt den ganzen
  Leistungszeitraum, und ein Teil wird danach nur berichtigt. Ob eine Position ein Teil ist, sagt die Quelle
  (`isInvoicePart`, shared/splitPart.ts: `sourceId`, für alte Teile ohne Quelle `isSplitPart`), nicht der Zeitraum: Ein Teil kann
  ganz in einem Zeitraum liegen. Auf Teile mit Quelle ändert sich nichts an Kostenart, Einzelbeträgen und Betriebsstrom
  (`requireSourcePartStays`); Objekt wechseln sie nie. Jeder Weg, der so teilt, legt eine
  Quelle an (#455, `cost_sources`). Der Wechsel des Rhythmus teilt nach Quelle (`sourceId`): Teile in Zeiträumen,
  die bleiben oder wachsen, stehen; die übrigen werden als eine Rechnung über ihre Spannen neu geteilt
  (`deriveSourceParts`), und ein Ergebnis kommt zum stehenden Teil seines Zeitraums bei gleichem Zahlungsdatum,
  gleichem wirksamem Jahr der Zahlung (leer und gespeichert gleich dem Startjahr eines Kalenderzeitraums sind dasselbe,
  `storedOutflowYear`) und gleicher Verteilung (`mergeTargetOf`, `sameAllocation`, Vorschau `mergedInto`, bei
  gefragtem Jahr `mergeDependsOnYear`; entsteht es erst mit einem anderen als dem vorbelegten Jahr, `mergeWithYear`, #471). Stehen bewegte Teile im selben Zeitraum, zählen sie nur bei gleichem Jahr der
  Zahlung und Zahlungsdatum zusammen, sonst je Jahr eine Rechnung mit eigener Frage (`sourceSplit`, `poolOf`, seit #478
  auch bei gehaltenen Jahren); je Zeitraum gilt dann die Teilung aller bewegten Teile nach Tagen, je Jahr bleibt die
  Summe (`splitPoolsByDays`: Teile verschiedener Jahre im selben Zeitraum tragen dieselbe Spanne, je Jahr für sich
  geteilt zählten ihre Tage doppelt); liegt
  jeder in einem anderen Zeitraum, bleibt es eine (Golden), außer bewegte Teile mit Datum oder Jahr haben verschiedene
  Jahre (`keptApart`, #478: sonst bekämen alle das Jahr des führenden Teils); führend ist ein Teil mit angegebenem Jahr. Bekommt ein stehender Teil ohne Angabe mit der Antwort das Jahr eines
  anderen Teils derselben Quelle im selben Zeitraum, werden beide eine Zeile (`namer.fold`, Invariante 2). Bleibt ein Teil, entfällt die Quelle; trägt er die ganze Rechnung
  (Leistungszeitraum ganz in seinem Zeitraum, `carriesWholeInvoice`, und alle Teile der Quelle decken ihn, `wholeFamily`),
  entfällt auch der Zusatz „(anteilig …)“, Vorschau `renamedTo`, auch an `mergeWithYear` (#471). Decken die bewegten Teile den Leistungszeitraum nicht (ein Teil wurde gelöscht), behält auch eine
  einzige Zeile den Zusatz (`coversService`). Kommt ein Anteil zu einem stehenden Teil, nennt dessen Zusatz danach seine
  bisherige Spanne samt der des Anteils, bei einer Lücke (gelöschter Teil) beide getrennt („01.01.–30.04. und
  01.09.–31.12.2025“); eine Zeile, die der Wechsel eben erst anlegt, zählt mit ihrer eigenen Spanne (`mergedNamer`, `seed`,
  Vorschau `mergedAs`, auch an `mergeWithYear`; Befund 3 zu #455). Steht dieser Teil in einem
  wachsenden Zeitraum und bilden er und die bewegten Teile zusammen eine unveränderte Teilung nach Tagen (im bisherigen
  Rhythmus aus Summe und Spannen genau so geteilt), wird ihre Summe als eine Rechnung neu geteilt und der Anteil ist, was ihm
  zum neuen Betrag fehlt (`withStandingShare`, Befund 4): So ergibt hin und zurück centgenau den Ausgangsstand, bei jeder
  Wiederholung. Teile in Zeiträumen, die bleiben (auch jeder abgeschlossene), ein einzeln berichtigter Teil und bewegte
  Teile in mehreren Rechnungen je Jahr (`poolOf`) werden nicht neu geteilt; dort kommt wie bisher der Anteil der bewegten
  Teile dazu. Gegen den Golden-Stand von vor #455 (db-wechsel-quelle.test.ts) weicht das in einem von 200 Abläufen um einen
  Cent je Zeitraum ab, die Summe der Rechnung nicht; der Test nennt diese Abweichung ausdrücklich (`GOLDEN_DEVIATIONS`):
  eine nicht mehr eintretende scheitert, ebenso jede andere in einem Ablauf, der durchgehend als Ganzes geteilt wurde
  (`wholeThroughout`); die übrigen Abläufe behalten ihre Toleranz. Ein Teil
  ohne Quelle wird über seinen eigenen Teil des Leistungszeitraums geteilt und bekommt dann eine. Löschen geht je Teil wie
  bisher; der letzte Teil nimmt die Quelle mit. Ein Datenschritt (0077, dataSteps) hat bestehende Teile zusammengeführt: Kandidat
  ist `isSplitPart` oder eine Beschreibung mit dem Zusatz „(anteilig …)“, zusammen nur bei gleichem Familienschlüssel des
  Schritts (der von 0.13.1, ein leerer Beleg wie keiner). Stehen zwei davon im selben Zeitraum, nur wenn alle in jeder
  übrigen Angabe und Unterliste gleich sind, keine zwei im selben Zeitraum in Betrag und Beschreibung übereinstimmen
  (eine zweimal erfasste Rechnung, die 0.13.1 als doppelt meldete) und zwei mit gleicher Beschreibung im selben Zeitraum
  nur bei einem Objekt mit Wechsel des Rhythmus (nur ein Wechsel legt so etwas an). Bekannte Grenze: Mit Wechsel wird eine
  zweimal erfasste aufgeteilte Rechnung, die nur im Betrag abweicht, eine Quelle (Begründung im Kopf des Schrittes).
  Über 0.13.1 hinaus führt der Schritt genau eine Familie mit Beleg und genau eine ohne zusammen, wenn sie bis auf den
  Beleg gleich sind und zusammen eine Rechnung nach denselben Regeln; ist es keine, bekommt keine der beiden eine Quelle,
  außer bei einer zweimal erfassten Rechnung, deren Fassungen beide vollständig sind (dann jede für sich). Im Zweifel keine Quelle, ein alter Teil verhält
  sich dann nach `isSplitPart`. Heizkosten nie
  (VIII ZR 156/11), dort warnt `period.heating-mismatch`.
- **Jahr der Steuer**: `tax_year` ist das Jahr der Zahlung, Pflicht nur bei einem Zeitraum über zwei
  Kalenderjahre, angegeben in beiden Arten erlaubt (auch ein anderes als das Kalenderjahr eines Kalenderzeitraums, #478).
  Dieselbe übliche Spanne wie beim Datum (`paidOnSpan`); außerhalb **Rückfrage statt Ablehnung** (`requireTaxYear`,
  `taxYearQuestions` in shared/paidOn.ts, 409 `question: 'taxYear'`, bestätigt mit `confirmTaxYear`), nur wenn sich das
  Jahr ändert, nicht beim Aufteilen und beim Wechsel des Zeitraums. Das Formular zeigt ein gespeichertes abweichendes Jahr
  (`showsTaxYear`, `taxYearOptions` enthält es auch außerhalb der Spanne). Die Steuerübersicht sucht eine Position mit
  angegebenem Jahr auch in Zeiträumen fern ihres Jahres (`taxPartsFor`, wie beim Datum). Welches Jahr eine Position für die Steuer hat, sagt allein `outflowShares`
  ([outflow.ts](outflow.ts), siehe Steuer). Die Steuerübersicht schöpft aus allen Abrechnungen,
  die das Jahr berühren (`taxPartsFor`), das Steuer-ZIP aus denselben (`taxArchiveItems`).
  Referenz: Prüfsummen in `server/test/fixtures/tax-golden.json` ([outflow.test.ts](../test/outflow.test.ts)).
- **Vorschlag nach § 560 im Rumpf** ([prepaymentSuggestion.ts](prepaymentSuggestion.ts)): Jahresfaktor
  je Position, kalt nach Tagen ihres Leistungszeitraums (ohne einen: Jahresbetrag und
  `prepayment.annual-assumed`), Brennstoff nach Gradtagen (`hkv.degree-days`), fehlt der Faktor,
  kein Vorschlag. **Der Satz im Anschreiben folgt der Rechnung** (#691): calc.ts trägt an der Mieterabrechnung
  `suggestionScaling` ein (`none` nichts hochgerechnet, `days` alles im Maß „ein Jahr durch die Tage des Mieters“,
  `mixed` Positionen in verschiedenem Maß: Rumpf mit und ohne Leistungszeitraum, Heizperiode als Rumpf,
  Nutzungswechsel), aus denselben Faktoren wie der Vorschlag; `suggestionBasis` (shared/letter.ts) wählt danach den
  Satz und rät nie aus dem Zeitraum. Ohne die Angabe (vorher eingefrorener Stand) gilt die frühere Regel nach den
  Tagen. Vom Bestand bis zum Satz samt Invariante geprüft in calc-vorschlag-satz.test.ts.
- **Oberfläche** hält einen **Tag**, keinen Schlüssel ([client/src/period.tsx](../../client/src/period.tsx),
  [periodForm.ts](../../client/src/periodForm.ts)), so passt ein Objektwechsel den Zeitraum von
  selbst an. Beim Kalenderobjekt heißt er „Abrechnungsjahr“ und die Routen bekommen die Jahreszahl;
  bei abweichendem Zeitraum haben Mietkonto und Steuer `CalendarYearSelect`.
- **Belegbuchung** bucht in `bookingPeriod` (shared/assessment.ts): liegt der Leistungszeitraum des Belegs
  (`assessments.service_from`/`service_to`, Schritt 0144, aus `periodStart`/`periodEnd` der Auswertung, nur gültig und
  geordnet) ganz in einem Zeitraum und beginnt im Jahr der Auswertung, diesen (#983, `periodOfService` in
  shared/period.ts, die eine Stelle für „wohin gehört diese Leistung“). Ohne Leistungszeitraum, mit Rechnungsdatum im Jahr
  der Auswertung (`invoiceDayOfAssessment`, #985): den gewählten Zeitraum, wenn das Datum darin liegt, sonst den Zeitraum
  mit dem Datum (`periodContaining`), wie beim Kalenderobjekt das Jahr des Belegs vor dem gewählten gilt. **Liest die
  Auswertung nur einen Leistungsbeginn** (`assessments.service_start`, Schritt 0154, #1028, `serviceOfExtraction` in
  assessment.ts), tritt er an die Stelle des Rechnungsdatums (`dayOfAssessment`): Wie weit die Leistung reicht, ist
  unbekannt, sicher ist nur ihr Beginn, und er sagt über den Zeitraum der Leistung mehr als das Rechnungsdatum; der gelbe
  Satz nennt dann den Leistungsbeginn. Liegt das Rechnungsdatum in einem anderen Zeitraum als der Beginn
  (`startAgainstInvoice`, Durchsicht #1028 S1/S2, nicht beim Kalenderobjekt), ist der Beginn nur eine Untergrenze: Der
  gewählte Zeitraum nimmt den Beleg auch, wenn nur das Rechnungsdatum darin liegt (Jahresrechnung März bis Februar bei
  Mai bis April), und die Ampel ist immer gelb und nennt beide Tage. Sonst wie vorher
  den gewählten Zeitraum, wenn er das Jahr des Belegs berührt, sonst den mit der größten Überschneidung. Ein von Hand
  geändertes Jahr gewinnt (dann zählen weder Leistungszeitraum noch Datum). Gelb wird die Ampel, wenn nicht in den
  gewählten Zeitraum gebucht wird (`otherPeriodReason`, Satz mit dem Rechnungsdatum und dem Jahr der Buchung, das in den
  gewählten führt); folgt bloß der Zeitraum dem Leistungszeitraum (`serviceHomeOfAssessment`), bleibt sie grün. **Der
  gewählte Zeitraum** ist der, der im gewählten Jahr beginnt (`periodStartingIn` in shared/period.ts, #985; das Jahr der
  Seite ist `startYearOf` ihres Zeitraums), oder der mitgeschickte der Seite, wenn er in diesem Jahr beginnt; dieselbe
  Funktion nehmen Eingang und Ordner (`periodKeyOfYear`, Mappe). Ein von Hand gesetztes Jahr behält den bisher gewählten
  Zeitraum, wenn er in diesem Jahr beginnt und das Objekt bleibt (`placeAssessment`, Durchsicht M1: zwei Zeiträume können
  im selben Jahr beginnen); der Weg im gelben Satz wird nur genannt, wenn er nachgerechnet dorthin führt. **Gebuchte Zeilen
  binden das Ziel** (`bookedPeriodOf`, `bookedPeriod` in `bookingPeriod`, Durchsicht S3): Ein später geändertes
  Rechnungsdatum (am Beleg oder durch eine erneute Auswertung) verschiebt die übrigen Zeilen nicht in einen anderen
  Zeitraum. Bucht nur das Rechnungsdatum woandershin, stehen auch Positionen des gewählten Zeitraums zur Wahl
  (`chosenOtherPeriod`, Durchsicht S1, nicht beim Kalenderobjekt); verknüpft eine Entscheidung damit, ist er das Ziel des
  ganzen Plans (`targetWithDecisions` in bookingPlan.ts); die Vorschau nennt ihn dann (`BookingPreview.targetPeriod`, `targetLabel`, `inputVatApplies`), und die Karte nimmt für den Hinweis auf einen abgeschlossenen Zeitraum und die Umsatzsteuer der Zeilen diesen statt den der Ansicht (`bookingTarget` in client/src/assessment.ts). Bei abweichendem Rhythmus trägt jede Position der Vorschau ihren Zeitraum (`PreviewItem.periodLabel`), und eine neue Zeile in einem abgeschlossenen Zeitraum bekommt den Hinweis wie eine geänderte Position. „Von Hand erfassen“ springt in den Zeitraum mit dem Rechnungsdatum (`receiptPeriodKey` in
  client/src/belegeView.ts). Vorher galt die größte Überschneidung, und bei Oktober
  bis September oder nach einem Rumpf war der Vorgänger gewählt. Liste aller Stellen, an denen aus einem Datum ein Jahr
  wird: docs/superpowers/specs/2026-12-18-datum-zu-jahr-durchsicht.md. Gebuchte
  Positionen bekommen den Leistungszeitraum nicht mit (Vorschlag nach § 560 und Heizhinweise blieben sonst nicht gleich),
  außer den Teilen einer geteilten Zeile. **Leistungszeitraum über mehrere Zeiträume** (#1027, Entwurf
  docs/superpowers/specs/2026-12-18-beleg-zeitraum-teilen.md): `serviceSplitOf` (shared/assessment.ts, über
  `periodsOfService`; nicht bei Heizkosten, nicht bei nicht umlagefähigen Kosten, denn eine Kleinreparatur (#982)
  verlangt eine ganze Rechnung, nicht bei von Hand geändertem Jahr) entscheidet, `createSplit` in
  bookingPlan.ts teilt mit `splitByService` und `SPLIT_TIE` wie das Formular (centgenau gleich), eine Quelle
  (`createSource`), jeder Teil mit ganzem Leistungszeitraum, Jahr der Zahlung je Teil (`bookingTaxYear`), Umsatzsteuer
  nach Beträgen und nur mit Mietverhältnis mit Umsatzsteuer im Zeitraum des Teils, Hinweis je abgeschlossenem Teil.
  Alle Teile einer Quelle, an der eine Zeile des Belegs hängt, sind eigene Positionen (`ownItemIds(lines, items)`).
  Beim Verknüpfen mit einer eigenen Position entscheidet das Ziel, nicht die Kostenart der Zeile: ein Teil einer Quelle
  dieses Belegs (`receiptSourceOf`) über die Summenregel der Quelle, die Summe neu nach Tagen geteilt auf die vorhandenen
  Teile (`sumOverSource`), eine ungeteilte wie bisher, aber nie mit einer Zeile, die selbst geteilt würde (Durchsicht N1:
  Ablehnung mit Satz, `ownPart`/`sameReceipt` bieten sie nicht an); eine geteilte Zeile mit einer fremden Position lehnt
  der Plan ab. Wechselt die Zeile dabei zwischen Heizung und kalten Kosten (`heatingSwitchText`, N2), fragt die Vorschau;
  Ampel und Vorwahl stufen deshalb nicht ab, denn die Ansicht schlägt nur das Anlegen vor.
  Ampel gelb (`splitReason` in assessment.ts nennt Teile, abgeschlossene Zeiträume und den Ausweg „Jahr der Buchung
  ändern“), nie vorab angehakt; Kandidaten und Rückfrage über alle Zeiträume der Teile. Die Zeile zeigt auf den Teil im
  Zielzeitraum, liegt er unter keinem, fragt die Vorschau; die Ansicht nennt alle Teile (`itemParts`). Wird der Teil
  gelöscht, wandert die Zeile zum Teil im Zeitraum des gelöschten mit dem größten Betrag, sonst zum zeitlich nächsten
  (`moveBookedLines` in repository.ts, S2b); der gelbe Satz nennt ihn, und die Zeile sagt „übrige Teile gelöscht“
  (`partsDeleted`: einem Zeitraum fehlt ein Teil, den die Teilung der Summe nach Tagen mit Betrag ergäbe). Ein von Hand geändertes Jahr
  teilt nicht, die Vorschau sagt es (`unsplitByYear`). Tests booking-teilen.test.ts.
  **Rückfrage beim Speichern** (`ServicePeriodQuestion` in repository.ts, 409 `question: 'servicePeriod'` mit
  `servicePeriod`, bestätigt mit `confirmServicePeriod`): eine kalte Position, deren Leistungszeitraum ganz in einem
  anderen Zeitraum liegt (erlaubt bleibt sie mit Bestätigung, Abflussprinzip); nicht bei Heizkosten, nicht umlagefähigen
  Kosten und Rücklagen (die Abrechnung verteilt sie nicht), beim Aufteilen, beim Wechsel des Rhythmus, an Teilen einer aufgeteilten
  Rechnung und wenn Leistungszeitraum und Zeitraum unverändert bleiben. Das Formular fragt vorher mit derselben Regel
  (`serviceHomeOf` in client/src/costForm.ts) und bietet „In … speichern“ als Hauptknopf an; mit Einzelbeträgen je
  Mieter oder ohne nötiges Jahr der Zahlung nur den Rat (`advice`), den anderen Zeitraum in der Seitenleiste zu wählen. Vorher meldete nur die Abrechnung
  `period.item-outside`. Hat das Formular nicht gefragt (Bestand inzwischen geändert), wird die 409 zur Rückfrage der
  Seite und geht bestätigt noch einmal hinaus (Kosten.tsx, `sendConfirmed`). Der Zeitraum einer
  Auswertung entsteht nach den Regeln des Objekts (`periodStartingIn`), nie als festes `JJJJ-01`
  (verwaister Schlüssel, und jedes spätere Backup ließe sich nicht wiederherstellen).

## Fristen und Feiertage

[shared/holidays.ts](../../shared/holidays.ts), [shared/deadlines.ts](../../shared/deadlines.ts):
reine Funktionen in UTC, ohne Uhr und Datenzugriff. Maßgeblich ist das Land des Objekts
(`properties.state`, eine der 16 Kennungen oder `null`; ein fremdes Kürzel ist 400).

- **Regeln und Feiertage stehen im Rechtsregister**: `bgb.rent-due-workday` (3, § 556b Abs. 1),
  `bgb.rent-due-saturday` (Samstag zählt nicht, VIII ZR 129/09), `bgb.deadline-on-workday`
  (§ 193 BGB), je Feiertag `holiday.*` in [shared/law/feiertagsgesetze.ts](../../shared/law/feiertagsgesetze.ts).
  `checked` nur, wo der Wortlaut amtlich gelesen ist, sonst `adopted` mit Angabe. Die geltenden
  Fassungen werden erst `checked`, wenn die Liste jedes Landes gelesen ist: je Land Fundstelle in
  `STATE_HOLIDAY_LAW` (14 Länder, RP und ST über die Landtagsdrucksachen), **abgeglichene** Länder in
  `STATE_HOLIDAY_LAW_CROSS_CHECKED` (HB, HH: Gesetzestext nicht amtlich abrufbar; gelesen, was lesbar war, der Rest
  gegen die Übersicht der Hamburger Schulbehörde und beide Vergleichslisten; Entscheidung vom 09.11.2026), offene mit
  Grund in `STATE_HOLIDAY_LAW_UNREAD` (leer). Mit abgeglichenen Ländern bleiben die geltenden Fassungen `adopted`,
  zählen aber (`isCrossCheckedStateList`). `holidaysCheckedOn(date)` ([shared/holidaysChecked.ts](../../shared/holidaysChecked.ts)) sagt, ob
  an einem Tag jede geltende Fassung `checked` oder abgeglichen ist (wahr ab 07.02.2019). Wer im Server mit Feiertagen rechnet, steht mit Grund
  in `HOLIDAY_USERS` in holidays.test.ts, und shared/rentDue.ts fragt `holidaysCheckedOn` (#334, Entwurf E6). Gerechnet wird
  mit Osterformel ohne Laufzeitbibliothek (date-holidays: Daten unter CC BY-SA 3.0, mit AGPL nicht
  verträglich).
- **Geprüft gegen zwei unabhängige Quellen**: feste Liste der Python-Bibliothek holidays
  ([fixtures/holidays/](../test/fixtures/holidays/README.md), 1995–2100) und **date-holidays als
  devDependency der Wurzel** (nur Tests dürfen es importieren; Dependabot hebt es, eine
  Gesetzesänderung macht den Test rot und ergibt eine neue Fassung im Register). Vor 1995 wird
  nicht gerechnet.
- **Gemeindeweise Feiertage** zählen in holidays.ts und deadlines.ts nie, nur als Hinweis (`localHolidaysOf`); **ohne
  Land** zählen dort nur bundesweite Feiertage. Für den **Rückstand** (shared/rentDue.ts, #334) zählen sie mit, und ohne
  Land gilt der späteste Tag aller Länder (Entwurf E4, E5): beides schiebt nur nach hinten.
- `isWorkday` verlangt die Angabe, ob der Samstag zählt (keine Voreinstellung). `rentDueDate`:
  dritter Werktag ohne Samstag; `deadlineOnWorkday`: Fristende nach § 193 BGB.
- **Fälligkeit am Mietverhältnis und Rückstand (#334)**, [shared/rentDue.ts](../../shared/rentDue.ts): `effectiveRentDue`
  (`Tenancy.rentDue`, sonst gesetzlich über `bgb.rent-due-at-start`), `rentDueOn` (dritter Werktag, im Einzugsmonat ab
  dem Mietbeginn; fester Tag mit § 193; nach Ablauf der Erste des Folgemonats bzw. der Tag nach dem Mietende, nach § 193 verschoben;
  `firstRentAtStart`), `creditExpectedBy` (vierter Bankgeschäftstag: `bgb.transfer-execution-days` und
  `practice.credit-booking-days`; kein Feiertag in irgendeinem Land oder einer Gemeinde, nicht `practice.bank-closed-days`),
  `monthDue`/`arrearsFrom`: Rückstand ab dem Tag nach dem erwarteten Eingang, wenn jeder Tag vom Abschnittsbeginn bis
  dahin `holidaysCheckedOn` ist, sonst die **sichere Grenze** (`safeArrearsFrom`: voller Monat zu Beginn oder mit festem
  Tag bis zum 14. (`EARLY_DAY_LIMIT`) ab dem Ersten des Folgemonats, jeder andere ab dem Ersten des übernächsten; Invariante: nie früher als mit Feiertagen). Vor 1995 nur
  die sichere Grenze. calc.ts liest es an **einer** Stelle (`monthIsArrears`, siehe Mietkonto); die Fristregeln fragt es mit
  `law()`. Die Auskunft im Mietkonto rechnet der Server (`RentMonth.dueOn` …, `RentLedgerRow.dueRule` für die Einzelheiten),
  nicht mehr der Client. `rentDueDate`/`rentDueRuleText` (deadlines.ts) haben seitdem keinen Aufrufer außer Tests; sie
  bleiben als Bausteine für Fristen ohne Rückstand.
- Bewusst nicht: Land aus der Postleitzahl, Sonntage in Hessen, ob § 193 BGB auf eine Frist
  anzuwenden ist (entscheidet der Aufrufer).

## Demnächst fällig (#190)

[upcomingDeadlines.ts](upcomingDeadlines.ts), Route `GET /api/upcoming?property=` (`UpcomingDeadlines` in shared/types.ts),
Texte und Sprünge in client/src/upcomingView.ts, Karte `UpcomingCard` im Cockpit. Entwurf:
`docs/superpowers/specs/2026-11-12-fristen-design.md`; umgesetzt ist der erste Schritt, nur aus vorhandenen Daten (keine
Einwendungen erfassen); die Verjährung von Forderungen nach § 548 kam mit #1071 (Abschnitt „Sonstige Forderungen“). Rein, `today()` kommt
von der Route (NKA_TEST_TODAY wirkt).

- **Je Objekt** (Objektauswahl der Seitenleiste), nicht über alle; Fenster `UPCOMING_HORIZON_DAYS` (90) ab heute.
- **Abrechnungsfrist**: `settlementDeadline` wie in der Abrechnung, ohne § 193 (früher ist sicher), je beendetem Zeitraum
  mit einem Mietverhältnis, das eine Abrechnung bekommen kann (`mayGetSettlementIn` in shared/heatingModel.ts, dieselbe Regel
  wie in `depositStatements`: `getsSettlement` nach den Modellen, im Restfall Pauschale/Inklusivmiete plus „Mieter heizt
  selbst“ nur mit Heizposition oder Vorauszahlung im Zeitraum, #756), solange nicht abgeschlossen **und** mit
  Versanddatum; `closed` kennzeichnet „abgeschlossen ohne Versanddatum“. Abgelaufen nur mit Kosten oder Abschluss im
  Zeitraum und Ende höchstens 36 Monate zurück. Getrennte Heizkostenabrechnungen (Weg d) nicht; die nennt die Checkliste.
- **Kaution und Fristen fragen dieselbe Regel wie die Berechnung** (#756): `getsSettlement` (shared/heatingModel.ts) ist die
  Frage „kann das Mietverhältnis eine Abrechnung bekommen“, `allocationModel` macht aus „Mieter heizt selbst“ eine
  Abrechnung. Die Berechnung lässt eine leere Abrechnung entfallen (`notSettled`); deshalb verlangt `mayGetSettlementIn` im
  Restfall einen Anlass je Zeitraum (`hasHeatingCost`, Vorauszahlung über 0), nie enger als die Berechnung. Die Aufstellung
  zur Kaution (`depositStatements`) und `upcomingDeadlines` benutzen sie; die Matrix steht in calc-mietmodell.test.ts.
- **Einwendungsfrist** (`objectionDeadline` in shared/period.ts): `bgb.objection-months` (§ 556 Abs. 3 Satz 5,
  `checked`) ab dem Versanddatum, Ende am Monatsletzten (`practice.objection-end-of-month`, Auslegung, das spätere der
  beiden Lesarten), ohne § 193; nur solange sie läuft und im Fenster endet. Die Oberfläche sagt „bis etwa“ und dass sich
  das Ende durch späteren Zugang oder ein Wochenende nach hinten schiebt.
- **Kaution**: `depositsAfterMoveOut`, ohne Fenster und ohne Frist (§ 551 BGB nennt keine; BGH VIII ZR 71/05, Rn. 9 f.:
  angemessene, nicht allgemein bestimmbare Frist, gelesen über die Zitate in VIII ZR 141/17 und VIII ZR 184/23, der
  Volltext war nicht abrufbar). Keine Zahl von Monaten.
- **Eichfrist**: 31.12. von `calibratedUntil`, zwölf Monate vorher (`CALIBRATION_LEAD_MONTHS`, ein Tausch braucht
  Vorlauf); abgelaufen im ersten Jahr danach oder, solange eine Ablesung nach dem Ende liegt. Die gelbe Zeile
  „Eichfrist“ der Checkliste bleibt daneben.
- **Mieterhöhung** (#191, PR 4) je Mietverhältnis über `nextRentEvents` (rentIncrease.ts), nichts nach dem Auszug, Titel
  mit der Wohnung (`unitName`): `rentStep` Stufe einer Staffelmiete (Art der Miete `staggered`) im
  Fenster, keine Modernisierung und nicht die erste Stufe (`previousCents` null), bei der letzten zählenden Stufe `comparisonFrom` nur bei `rentIncreaseExcluded === false`, Wohnfläche und
  Mietverhältnis bis zum Wirksamwerden. `rentIncrease` frühester Zugang (§ 558 bzw. § 557b) im Fenster oder vorbei,
  `effectiveFrom` bei Zugang ab heute und nach jeder eingetragenen Stufe ab diesem Monat (`monthAfterSteps`, dieselbe
  Regel wie `laterStep`; Vergleichstest gegen `planRentIncrease`), `staggered` für den Hinweis auf § 557a Abs. 2;
  **ohne `rentKind` kein Eintrag** (freiwillige Angabe, wer sie nicht macht, wird
  nicht erinnert), offener Ausschluss nur als `exclusionOpen`; weg bei Ausschluss, ohne Fläche, Auszug vor dem
  Wirksamwerden, Indexmiete nach Modernisierungsstufe, offenem Verlangen (`isOpen`) oder Wirkung nach heute.
  `rentConsent` je versandtem Verlangen nach § 558 ohne Antwort, ohne Fenster, `stage` `running` (bis
  `consentEndOnWorkday`, auch `date` und im Eintrag für die Anzeige), `suit` (bis `suitEnd`), `lapsed`; gerechnet aus `receivedOn`, nicht aus `basis`. Die Route
  liest dazu Wohnungen, `state` des Objekts und `readRentIncreasesOf` (eine Abfrage); nicht gemerkt (`onStock`), denn
  Kautionen und Verlangen liegen außerhalb des Bestands. Tests: fristen-mieterhoehung.test.ts.
- **Prüfungen und eigene Termine** (#801, PR 4): `duty` nur, was zutrifft (nie „Trifft das zu?“), einen Termin hat, nicht
  beim Mieter liegt und keine bloße Information ist; überfällig ohne Fenster nach hinten. Liegt die Pflicht bei der
  Gemeinschaft, erinnert der Eintrag erst `COMMUNITY_PROOF_MONTHS` (3, Praxis) nach dem Termin an den Nachweis. Ohne Tag
  der letzten Prüfung (`lastDoneMissing`) und mit einem Termin vor heute (bei der Gemeinschaft Termin + 3 Monate) kein Eintrag je Gerät (Praxisrunde A: keine rote Wand
  nach dem Anlegen; der Reiter fragt unter „Datum der letzten Prüfung fehlt“ danach); gesetzliche Pflichten (`rank` `due`,
  nicht Gemeinschaft) zählt eine Sammelzeile `dutiesMissingDate` je Objekt (Durchsicht S1, `date` heute, kein Ereignis für
  eine Kalenderdatei), Empfehlungen nicht. Die
  Eichfrist bleibt `calibration` und kommt nicht doppelt (E14). `custom` je nicht erledigtem Termin des Objekts und für
  alle Objekte (`allProperties`), überfällig oder im Fenster. `horizonDays` verlängert das Fenster für die Kalenderdatei
  (eine Funktion, Entwurf 9.1); deren UID ist `calendarUid` (Art, Bezug und Tag, E13: ein weitergerückter Termin ist ein
  neues Ereignis). Mit einem Fenster über 90 Tagen (nur die Kalenderdatei) zusätzlich die Abrechnungsfrist des
  laufenden Zeitraums, die Eichfrist im ganzen Fenster statt zwölf Monate vorher und die Pflicht der Gemeinschaft schon
  vor ihrem Tag (Termin + 3 Monate); das Cockpit bleibt, wie es war (Durchsicht M2, S1).
- **Kalender** (#801, PR 8, Entwurf 9.3, 9.4; [calendar.ts](calendar.ts), Geheimnis in [secrets.ts](secrets.ts)):
  `calendarText` schreibt die Einträge als iCalendar nach RFC 5545 ohne Bibliothek (CRLF, Faltung nach 75 Oktetten
  zwischen ganzen Zeichen, TEXT maskiert, Steuerzeichen weg, ganztägig mit `DTEND` am Folgetag, `DTSTAMP` in UTC,
  `SEQUENCE` in Minuten seit 2026 nach dem Zeitpunkt der Datei, UID maskiert),
  Fenster `CALENDAR_HORIZON_DAYS` (730). UID `calendarUid(item, propertyId)`: Objekt (bei einem Termin für alle `all`),
  Art, Bezug und Tag (E13), ein Termin für alle steht einmal da. **Gleiche Prüfungen mehrerer Geräte sind ein Ereignis**
  (Praxisrunde A, Entscheidung): Gruppe nach `dutyBundleKey` (shared/dutyBundle.ts, dieselbe Regel wie die Zeile in
  „Demnächst fällig“), Titel mit der Zahl („Rauchwarnmelder: 6 Wohnungen“), die Wohnungen im Text; die UID trägt statt
  des Geräts einen Hash der Gruppe, auch bei einem einzelnen Gerät, und bleibt deshalb, wenn ein Gerät hinzukommt oder
  wegfällt (nur Titel und Text ändern sich, `SEQUENCE` steigt). Die Sammelzeile `dutiesMissingDate` ist nie ein Ereignis
  (die Route bekommt sie nicht, `wordingOf` gibt `null`). **Ohne letzte Prüfung** (`lastDoneMissing`) gilt die Regel des
  Cockpits: Tag vor heute kein Ereignis, Tag ab heute ein Ereignis, denn dann folgt er aus dem Einbau eines neuen Geräts,
  und eine frühere Prüfung, die fehlen könnte, gibt es nicht. Bei der Gemeinschaft ist der Tag der des Nachweises
  (Termin + 3 Monate), in Kalender und Cockpit derselbe; das Cockpit zeigt ihn dann nie (vorher noch nicht, danach ohne
  Datum der letzten Prüfung nicht mehr), der Kalender bis zu diesem Tag. **Kein `RRULE`** (abweichend vom Entwurf 9.3): Mit dem Tag
  in der UID rückt ein erledigter Termin als neues Ereignis weiter, eine Reihe mit der alten UID verdoppelte ihn. Kaution
  nach Auszug bleibt draußen. **Datensparsam**: Titel `<Objekt>: <Art und Wohnung>`, nie ein Betrag, Mieter nur, wo der Nutzer
  ihn selbst in einen Titel oder Namen schreibt (freie Texte gehen unverändert hinein, `CALENDAR_OWN_TEXT`); Mieter und
  Notiz nur mit `names` in `DESCRIPTION`. `GET /api/calendar.ics` (angemeldet; `?property=` eines, sonst alle; `?names=1`)
  als Download. Ein Objekt, das sich nicht rechnen lässt (`upcomingOf` wirft, etwa ohne Einzug), fällt heraus, die übrigen
  bleiben; die Datei nennt es in `X-Mietfuchs-Skipped` (JSON, URI-kodiert), ist nur es gewählt, 409 mit Satz; das Abo
  nennt nie den Satz eines Fehlers (er kann einen Mieter nennen), bei einem Lesefehler 500 mit festem Satz. **Abo**: `GET/POST/DELETE /api/calendar-feed` (angemeldet; POST legt ein neues Geheimnis an, nennt den
  Pfad genau einmal, ein altes gilt nicht mehr), `GET /api/calendar/<64 hex>.ics` frei (Vorschaltung oben), immer ohne
  Namen, alle Objekte, `no-store`; ohne gültiges Geheimnis 404 mit festem Satz, nie 401, der Pfad steht in keiner
  Antwort und keinem Protokoll. Geheimnis: 32 Zufallsbytes als hex, gespeichert nur als SHA-256 unter `calendarFeed` in
  `secrets.json` (nicht im Backup, Journal, in Vorversionen; Rücksprung und Wiederherstellen holen keine ungültige
  Adresse zurück; nicht in `zugang.json`, deren unbekannte Felder beim Zurückschreiben verloren gingen und deren
  Zurücksetzen das Abo nicht abschalten soll; der Umzug nimmt `secrets.json` mit und vergisst danach den gelesenen Stand, `forgetSecretsCache`). Vergleich mit `timingSafeEqual` über
  zwei SHA-256, auch ohne Abo. **Keine Bremse** wie bei der Anmeldung: 256 Bit errät niemand, eine Prüfung kostet einen
  SHA-256, und eine Bremse je Adresse träfe Kalenderprogramme hinter derselben Adresse. Tests: kalender.test.ts,
  api-kalender.test.ts, kalender-texte.test.ts (Sätze in Lexikon, Karten, Doku), access.test.ts („Abo-Adresse“).
- **Über alle Objekte** (#700): Die Übersicht des Cockpits (client/CLAUDE.md, „Cockpit über alle Objekte“) hat keine
  eigene Route; sie fragt je Objekt die Routen seines Cockpits (Abrechnung und Verbrauch nur für seinen Zeitraum,
  Listen, Heizung, offene Posten, diese Route). Damit das bei vielen Objekten trägt, nimmt diese Route Wohnungen,
  Mietverhältnisse, Zähler, Ablesungen, Kostenpositionen und Abschlüsse aus dem gemerkten Bestand (`readStock`) statt
  jede Sammlung einzeln zu lesen; frisch gelesen werden nur Kautionen und Verlangen. Ebenso nimmt
  `GET /api/settlement/:period` den Abschluss und die Sammlungen fürs Anschreiben aus dem Bestand (`findClosedSettlement`
  läse jede eingefrorene Abrechnung der Installation), und die Sammelrouten merken ihre Eingrenzung je Bestand und
  Objekt (`onStock`, Schlüssel `scoped:<Objekt>`). Jedes Objekt bleibt für sich eingegrenzt (`narrowToProperty`).
  Gemessen mit 20 Objekten zu je 10 Wohnungen und vier Jahren (201 Abrufe zugleich): warm rund 0,35 bis 0,45 s statt
  2,2 s, nach einem Schreiben 0,6 bis 1,0 s statt 2,9 bis 3,4 s. Test: api-objekte.test.ts („aus dem gemerkten Bestand“).
  **Bei 50 Objekten** (#1079, perf-stock `xl`): `narrowToProperty` teilt einen eingefrorenen Bestand einmal in einem
  Durchgang nach Objekten (an ihm gemerkt, Kopien zurück; ein offener Bestand wird gefiltert wie bisher, Test in
  stock-memo-objekt.test.ts), die offenen Posten lesen `claimsOfStock` je Bestand und Tag einmal (`claimsLedgerOf`), und
  die Übersicht holt die Belege nur als `?fields=coverage`. Nach dem Speichern einer Position rund 3,4 s statt 8,7 s,
  warm 1,9 s; unter 1 s kommt sie mit zehn Abrufen je Objekt nicht (je Abruf rund 3 bis 4 ms Grundlast).
  **Erste Anfrage nach dem Start** (#1084, perf-stock `xl`, 450 Abschlüsse mit zusammen gut 110 MB JSON): Die Stände
  der Abschlüsse liest der Bestand als Text und entpackt sie erst beim Zugriff (db/CLAUDE.md, „Die Schlange“). Wer aus
  jedem Stand nur wenig braucht, meldet einen Auszug an (`standExtract` in [db/standText.ts](db/standText.ts)): Je
  Abschluss wird der Stand einmal entpackt, alle angemeldeten Auszüge werden zugleich gezogen und nur sie behalten
  (angerechnete Vorauszahlungen `creditedOf`, Endstände der eigenen Heizkostenabrechnung `selfClosedEndsOfEntry`, Salden
  und Rechnungsangaben der offenen Posten `closedFactsOf`, der Übertrag in read.ts). Nach jedem frisch gelesenen Bestand
  zieht der Server sie in Pausen der Ereignisschleife vorab (`warmExtracts`, je Abschnitt höchstens 4 ms, angemeldet in
  index.ts über `onFreshClosed`); ein Fehler wird gemerkt und erst der Anfrage gemeldet, die den Auszug braucht. **Ein
  neuer Leser, der den ganzen Stand nur für wenige Werte entpackt, wird ein Auszug**, sonst entpackt er jeden Stand ein
  zweites Mal. Dazu gemerkt: Zahlungen je Mietverhältnis an der eingefrorenen Liste (`paymentsOfTenancy`, Kopie zurück),
  die Anrechnung je Bestand und Objekt (`rememberedAbsorbed` in snapshot.ts, nicht bei Umsatzsteuer), der Rückstandstag
  je Monat (shared/rentDue.ts), die Rechtswerte je Tag (`replayLawValues`), die Tilgung bis zur Grenze `paidBelow`
  (rentAllocation.ts). Die Steuer liest die Zeilen des Mietkontos (`ledgerRows`) statt `rentLedger`, dessen Konten der
  Ausgezogenen sie nicht braucht. Erste Anfrage auf `xl`: offene Posten, Steuer aller Objekte, Abrechnung und Ergebnisse
  aller Objekte unter 2 s (Zahlen im PR zu #1084). Tests: stock-abschluss-bei-bedarf.test.ts (einmal entpackt, nicht
  behalten), angerechnet-gemerkt.test.ts, zahlungen-je-mietverhaeltnis.test.ts, allocation-golden.test.ts (Prüfsumme der
  Tilgung über 3.000 Startwerte).
- Sortiert nach `date`, Art, Kennung (`compareText`); Kennungen `art:bezug`, stabil. Tests: fristen-cockpit.test.ts
  (Regeln), api-fristen.test.ts (Route), client upcomingView.test.ts und cockpitSprungziele.test.tsx.

## Belege: Eingang und Ordner (#170, #490)

Die Seite „Eingang“ ([client/src/pages/Eingang.tsx](../../client/src/pages/Eingang.tsx), bis #802 Seite „Belege“,
Oberfläche in client/CLAUDE.md) mit dem Eingang ([BelegeEingang.tsx](../../client/src/pages/BelegeEingang.tsx), vorher
Schnellerfassung und Posteingang); der Ordner ([BelegeOrdner.tsx](../../client/src/pages/BelegeOrdner.tsx), vorher
Belegordner) ist die Ansicht „Nach Kostenart“ der Unterlagen. Server und Tests
sagen weiter „Posteingang“ für Belege an keiner Position, die Oberfläche „Ohne Position“. `GET /api/ai/status` nennt bei
einem Fehler den Grund (`reason` wie `reasonOf`); nur `unreachable` lässt den Eingang ohne KI ablegen. Ältere
Verlaufseinträge mit den Sätzen von vorher zeigt der Verlauf im neuen Wortlaut (`RENAMED_SENTENCES` in journalRoutes.ts,
angewandt in `groupTitle`); gespeichert bleibt der alte. Logik in
[client/src/receipts.ts](../../client/src/receipts.ts), Entwurf in
[docs/superpowers/specs/2026-10-02-belegordner-design.md](../../docs/superpowers/specs/2026-10-02-belegordner-design.md).
Objekt und Jahr kommen aus der Seitenleiste; nur Objekt und Jahr eines Belegs im Posteingang sind
Auswahlfelder. Bei abweichendem Rhythmus gilt für das Objekt der Seitenleiste der gewählte Zeitraum
(`FolderFilter.period` in client/src/receipts.ts), denn Rumpf und neuer Zeitraum beginnen im selben Jahr;
Register, Belegabdeckung und Belegmappe folgen ihm, der Posteingang ebenso (#1029): Ein Beleg ohne Position steht im
Zeitraum aus `inboxPeriodKey` (client/src/inboxPeriod.ts: Ziel der Auswertung, gespeicherter `uploads.period`,
Rechnungsdatum im Jahr des Belegs, sonst der Zeitraum, der im Jahr beginnt), die Positionen zum Zuordnen kommen aus
`attachPeriods` (#1030). Beim Kalenderobjekt bleibt es beim Jahr. Entscheidungen im Nachtrag von
docs/superpowers/specs/2026-12-18-datum-zu-jahr-durchsicht.md.

- **Die Datei ist der Beleg, `uploads` nur eine Beschreibung** ([db/uploads.ts](db/uploads.ts)).
  **Eine fehlende Zeile ist kein Fehler**: Ältere Belege werden aus der Datei beschrieben
  ([uploads.ts](uploads.ts), `describeFile`, Hochladezeit aus dem Namen). Deshalb kein Fremdschlüssel
  von `cost_items.invoice_file`. `GET /api/uploads` geht auch ohne Datenbank (ohne Posteingang).
  **Ausschnitte** (#1079, [uploadScope.ts](uploadScope.ts)): `?property=` die Belege an Positionen, Auswertungen und im
  Posteingang des Objekts, `?unlinked=1` nur Belege ohne Position (mit `&property=` die dieses Objekts oder keines, für
  die Zahl am Eingang), `?fields=coverage` je Beleg nur `file` und `bookedItemIds` (Übersicht aller Objekte). Ohne
  Angabe die ganze Liste wie bisher (Ordner, Eingang über alle Objekte).
  **Die Prüfsumme wird nie synchron gerechnet**, `backfillUploads` trägt sie gestreamt nach.
- **`kind`**: `receipt` oder `meterPhoto` (ein Zählerfoto steht nicht im Posteingang).
- **Objekt, Jahr und Zeitraum nur für den Posteingang**; für verknüpfte Belege ergeben sie sich aus den
  Positionen. Hochladen nimmt `propertyId`/`year` und wahlweise `period` (Schritt 0149, db/CLAUDE.md); `GET /api/uploads`
  nennt an einer offenen Auswertung ohne gebuchte Zeile ihr Ziel (`assessment.period`) und die Zeiträume, die zum
  Zuordnen in Frage kommen (`assessment.periods`); ein unbekanntes Objekt oder Jahr wird abgelehnt
  und die Datei entfernt, ein Fehler der Datenbank verhindert das Hochladen nicht.
- **Ein Beleg aus dem Posteingang wird nicht erneut hochgeladen**: KI-Routen nehmen `existingFile`
  (`path.basename`), ein Abbruch löscht ihn nicht. Der Eingang geht immer diesen Weg: erst `/api/upload`,
  dann die Auswertung des gespeicherten Belegs (ai/CLAUDE.md, „Erst speichern, dann auswerten“).
- **Zuordnen an eine bestehende Position** (`attachChoices`, `amountCheckBody`): passende Positionen
  oben, danach „Betrag prüfen“ (eine übernommene Position trägt einen Schätzbetrag). Bei `amounts`,
  `external`, einem Teil einer aufgeteilten Rechnung (`amountCheckIsPart`, #455: sein Betrag ist nur der Anteil des
  Zeitraums) oder einem Lohnanteil über dem neuen Betrag nur „Position öffnen“; ein vorhandener
  §35a-Anteil wird genannt. Dateinamen vor `matchCategory` mit NFC normalisieren.
- **Löschen** gesperrt, solange irgendeine Position irgendeines Objekts auf den Beleg zeigt
  (`invoiceFilesInUse`). **Mehrere auf einmal** (#974, Eingang): `POST /api/uploads/delete` mit `files` (Namen im
  Belegordner, höchstens 1000) löscht nach denselben Regeln in **einem** Schreibvorgang und antwortet `{ deleted, inUse,
  missing }`; Verknüpftes und Fehlendes bleibt und wird genannt, 400 nur für einen unbrauchbaren Rumpf. **Entscheidung:
  eine Sammelroute statt vieler DELETE**, weil 30 einzelne Aufrufe 30 Einträge im Verlauf ergäben: „Rückgängig“ holte
  nur den letzten zurück, alle nur ein Rücksprung zum Stand vor dem ersten (samt allem, was dazwischen geschah); so steht ein Eintrag („30 Belege gelöscht“, bei einem „Beleg gelöscht: Name“,
  `retitleCurrentGroup`, Satz ohne Tabelle), dessen Rücksprung alle aus dem Papierkorb holt (api-ruecksprung.test.ts).
  Auswerten und „Ist keine Rechnung“ brauchen keine eigene Route (Warteschlange bzw. nur die Oberfläche). Der Rumpf
  dieser Route darf 1 MB groß sein (eigenes `express.json` vor dem allgemeinen, das 100 kB annimmt: 1000 lange Namen
  passen sonst nicht), über 1000 Namen sagt 400 die Grenze. **Beide Wege nehmen nur Namen, die genau so im Ordner
  stehen** (`listedUploads` in uploads.ts statt `existsSync`; eine Verknüpfung auf eine Datei zählt wie in `describeFolder`): Unter Windows und macOS träfe ein Name in anderer Groß-
  und Kleinschreibung oder Unicode-Form dieselbe Datei, ihre Zeile aber nicht. Im Generator der Rücksprung-Invariante
  steht die Route als Schritt ohne Zufall (revertFlows.ts), damit die festen Startwerte dieselben Schritte treffen.
- **Backup und Umstieg**: Die Tabelle kommt mit dem Schnappschuss der Datenbank; ein Archiv ohne
  sie ergibt eine leere Tabelle (Praxislauf Fall 13).
- **Vorschaubilder** ([client/src/previewQueue.ts](../../client/src/previewQueue.ts), pdfPreview.ts): ein gemeinsamer
  pdf.js-Worker (pdf.ts), höchstens zwei Dokumente zugleich in einer Warteschlange, gerendert erst nahe dem sichtbaren
  Bereich (IntersectionObserver); wer vorbeiscrollt, zieht die Anfrage zurück. Ergebnisse begrenzt gemerkt. Druck der
  Belegkopien und Belegmappe gehen durch dieselbe Warteschlange, ohne Sichtbarkeit. Zeitlimit je Auftrag (Vorschau 30 s,
  Druckseiten 180 s): danach scheitert er wie ein unlesbarer Beleg, der Platz wird frei und der Worker verworfen. Vorher startete jedes Bild einen
  eigenen Worker, und „alle Jahre“ ließ den Tab abstürzen. Mit „alle Jahre“ steht jedes Jahr in einem eingeklappten
  Abschnitt (`yearSections`), der Posteingang zeigt 20 und „Ältere anzeigen (N)“ (`inboxPage`).
- **Belegabdeckung** am Betrag gemessen; die Cockpit-Zeile wird **höchstens gelb**.
- **Belegmappe für Mieter** ([client/src/tenantFolder.ts](../../client/src/tenantFolder.ts)) im Browser
  mit pdf-lib, Nicht-Kopierbares über pdf.js als Bild. Positionen der Mieterzeilen ohne nicht
  Umlagefähiges; **Belege nur einzelner Mieter nur auf ausdrückliche Wahl**. Ein unbrauchbarer Beleg
  bricht die Mappe nicht ab, das Deckblatt nennt ihn. Nur WinAnsi (`winAnsiSafe`).
- **Belege für die Steuer** ([taxReceipts.ts](taxReceipts.ts)): ZIP aus dem Speicher, Ordner je
  `ANLAGE_V_GROUP` in der Reihenfolge der Steuerübersicht, `Übersicht.csv` (BOM, Semikolon) mit jeder
  Position; Textfelder mit = + - @ am Anfang bekommen einen Apostroph (Formel-Einschleusung). Ein Teil
  einer aufgeteilten Rechnung ohne eigenen Beleg nennt den seiner Rechnung und nimmt die Datei mit, auch
  wenn der belegte Teil in einem anderen Steuerjahr steht (#469, `parts` aus `partsBySource`, Regel wie
  `isItemCovered`); einmal je Gruppe, kein Betrag ändert sich.

## API

**Im Fenster nur vom eigenen Rechner** (Durchsicht vor 0.15.0, K6; `AT_THIS_COMPUTER` in index.ts, Muster
`fromThisComputer`): Mit „Zugriff aus dem Heimnetz“ erreicht das Handy den Server des Fensters. `POST /api/quit` (aus dem
Heimnetz beendete es das Fenster mit), jede schreibende Anfrage an `/api/ai/key` und `/api/ai/consent` und das Ändern von
`updateCheck` in `PUT /api/settings` (unter Windows lädt das Fenster danach auch herunter) bekommen von dort 403 mit
gesiezter Meldung: Zustimmen soll, wer vor dem Rechner sitzt. Ein PUT mit unverändertem `updateCheck` geht durch, das
übrige Speichern der Einstellungen bleibt aus dem Heimnetz möglich. Nur bei `IN_WINDOW` (desktop, store); im Container
und im npm-Betrieb kommt jede Anfrage von außen. Die Anmeldung (oben) kommt hinzu und ersetzt diese Sperren nicht:
Eine Sitzung vom Handy öffnet sie nicht. Verglichen wird `routePath(req.path)` ([routePath.ts](routePath.ts),
#585): Express nimmt Routen ohne Rücksicht auf Groß und Klein und mit einem Schrägstrich am Ende an; **wer `req.path` selbst
mit einem Pfad vergleicht, nimmt `routePath`** (ebenso die Ausnahmen beim umgezogenen Ordner). Die Vorschaltung der
Anmeldung vergleicht strenger (access.ts, `gate`: auch doppelte Schrägstriche und Prozentkodierung gelten als geschützt).
Geprüft in api-fenster.test.ts, routePath.test.ts (an Express selbst gemessen).

[index.ts](index.ts): generische CRUD-Routen in einer Schleife für `units, tenancies, costItems,
meters, readings, payments`, durch [db/repository.ts](db/repository.ts); Kaskaden erledigen die
Fremdschlüssel. Alle Datenrouten nehmen `?property=`. Die übrigen Routen stehen in index.ts, die
Heizung betreffenden in docs/heizung.md. Was sich nicht aus dem Code erschließt:

- `POST /api/tenancies/:id/change`: Mieterwechsel (Ende, Zwischenablesungen, Nachmieter) in einer
  Transaktion, ganz oder gar nicht (`changeTenant`). `contact` (#229) setzt neue Anschrift, E-Mail und Telefon des
  ausziehenden Mieters in den vorhandenen Feldern, nur die mitgeschickten Schlüssel, leer entfernt; falsche Art oder über
  200 Zeichen ist eine 400, bevor etwas geschrieben wird (`departingContact`).
- `GET /api/tenant-numbers` (#902): die vergebenen Mieternummern über alle Objekte (`TenantNumberEntry`, mit Objekt,
  Einheit und Mieter), nur lesend und ohne `?property=`. Das Formular des Mietverhältnisses sagt damit an, wenn dieselbe
  Nummer schon an einem anderen steht; ein Verbot gibt es nicht. Der Nachmieter beim Mieterwechsel beginnt ohne Nummer
  (sie bezeichnet den Mieter, nicht die Wohnung); wer sie weiterführen will, trägt sie ein.
  **Auf Brief, Aufstellung und in Exporten** (#1011): Platzhalter `{Mieternummer}` (shared/letter.ts, leer ohne, in
  `storedValues` nur mit Wert, `withLaterFields` für ältere Stände) friert mit dem Anschreiben ein. Der Schalter
  `settings.printTenantNumber` (Fenster „Drucken“, Vorgabe aus) setzt sie in den Informationsblock und den Kopf der
  Aufstellung (`tenantNumberShown` in client/src/letterView.ts: offen die des Anschreibens vor der von heute, abgeschlossen
  nur die eingefrorene, sonst kein Feld, damit ein Nachdruck wortgleich bleibt). JSON-Export `tenantNumber` und letzte
  Spalte `Mieternummer` der CSV (settlementExport.ts, dieselbe Regel) und der Übersicht „Ergebnis je Mieter“
  (tenantOverview.ts: offen die von heute, abgeschlossen `OverviewSettledRow.tenantNumber` aus dem Stand) nur, wenn ein Mieter eine Nummer hat; sonst wortgleich (export-zusage,
  vat-neutral). Abgleich mit dem Kontoauszug über die Nummer im Verwendungszweck gibt es nicht: Zugeordnet wird über
  IBAN und Zahler (`tenancy_payers`); die Nummer im Verwendungszweck hilft dem Vermieter beim Lesen.
- **`PUT /api/cost-items/bulk`** und **`POST /api/cost-items/delete`** (#1012, `bulkCostItems`/`deleteCostItems` in
  db/repository.ts, Entwurf 2026-12-19-kosten-mehrfachauswahl-design.md): mehrere Positionen ganz oder gar nicht, eine
  Transaktion, ein Eintrag im Verlauf. Rumpf `items: [{ id, mark }]` (`mark` = `costItemMark` der Position aus der Liste,
  ein Prüfwert über `recordMark`, Pflicht; abweichend 409 `stale`), höchstens 1000, Grenze des Rumpfs 1 MB. Ändern nur `change: { key }` (Fläche,
  Personen, Einheiten) oder `{ taxYear }`; welche Position das zulässt, sagt shared/costBulk.ts (dieselbe Regel wie die
  Seite), sonst 400 mit Namen. Eine Position in einem abgeschlossenen Zeitraum (`itemPeriodClosed`) lehnt alles ab (409),
  auch beim Löschen. Geschrieben über `mergeCostItem`, `guardCostItem`, `replace`, `afterReplace` wie `updateEntity`;
  gelöscht über `costItemCollection.remove`, Abzüge beim Betriebsstrom zuerst.
- `/api/restore` setzt **keinen vorhandenen Stand voraus** (auf einem frischen Rechner wird am
  häufigsten wiederhergestellt): Sicherheitskopien nur, wo es etwas zu sichern gab, den Belegordner
  legt die Route selbst an. Geprüft wird vor jedem Überschreiben (siehe db/CLAUDE.md).
- `/api/settlement/:period/close` (POST/PUT/DELETE) friert die Abrechnung samt `sentAt` ein; `GET`
  liefert dann den eingefrorenen Stand und daneben in `deviation` je Mieter, was die heutige
  Berechnung anders ergäbe ([settlementDiff.ts](settlementDiff.ts); unlesbar heißt „nicht
  vergleichbar“, nicht „keine Abweichung“). DELETE verschiebt den Stand nach
  `closed_settlement_history` (`…/history`, #56). `taxReport` nimmt den Eigenanteil aus dem
  eingefrorenen Stand. **Ein neues `sentAt` muss plausibel sein** (#337, [shared/sentAt.ts](../../shared/sentAt.ts),
  `checkSentAt`): nicht vor dem Ende des Zeitraums, nicht nach heute (mit einem Tag Spielraum, weil die Oberfläche in
  der Zeitzone des Browsers rechnet), sonst 400 mit Satz; ein gespeichertes unplausibles bleibt lesbar, unverändert
  annehmbar und leerbar. Die Oberfläche fragt vor jeder Änderung eines gespeicherten Datums, ein Verlauf wird nicht geführt.
- **`GET /api/cost-per-area`** (#1101, [costPerArea.ts](costPerArea.ts), Typen und Regeln der Veränderung in
  shared/costPerArea.ts): je Abrechnungszeitraum des Objekts (`?property=`) die Kosten je Kostenart, nur lesend; Zeiträume
  aus den Kostenpositionen und Abschlüssen, ohne Kosten weggelassen. Offen gerechnet (`settlementOf`), abgeschlossen aus
  dem Stand (Leser `frozenCostPerAreaOf`). **Je Kostenart** = Anteile aller Mieter plus Vermieter abzüglich der
  Gegenbuchung der Überträge (`isCarry`); `landlord.rows` allein reicht nicht, dort fehlt jede voll umgelegte Position.
  Die Summe ist `settlementTotals(s).totalCents` (Kachel „Gesamtkosten“ der Abrechnung), eine Abweichung stünde als
  „Ausgleich zur Abrechnung“ da (eigener Teil `balance`, in keiner Summe eines Teils, mit Satz `balanceNote`). Positionen mit
  dem Schlüssel ihrer Heizperiode zählen im Zeitraum, in dem sie endet (`settlementKeyOf`). Ein Zeitraum, der erst heute
  oder später endet, ist `running` (keine Veränderung in Prozent). `Settlement.areaBasisMissingUnits` nennt Einheiten der
  Basis ohne Wohnfläche (Garagen ohne Bewohner ausgenommen, nur wenn es welche gibt, eingefroren additiv). Drei Teile: Betriebskosten (€/m²), Heizung und Warmwasser samt CO₂-Erstattung,
  Nicht umlagefähig. **Fläche** ist `Settlement.areaBasisM2` aus calc.ts (`basisArea` der vollen Basis: Σ `areaM2 ×
  inShare` der Abrechnungseinheit, mit Leerstand und Eigennutzung; Nenner des Flächenschlüssels, Invariante „#1101“ in
  calc.test.ts), eingefroren nur additiv (db/CLAUDE.md); ein älterer Stand hat sie nicht (`areaMissing: 'notFrozen'`),
  nie aus heutigen Stammdaten nachgerechnet. `format=csv` die Datei (BOM, `;`, CRLF, je Zeitraum Zeilen je Kostenart,
  Summen je Teil, „Gesamtkosten“ mit Hinweis). Neuer Schlüssel `areaBasisM2` steht in `LATER_KEYS` von vat-neutral.
  Tests api-kosten-je-m2.test.ts, cost-per-area.test.ts.
- **`GET /api/rent-history`** (#1107, [rentHistory.ts](rentHistory.ts), Typen in shared/rentHistory.ts): je Wohnung des
  Objekts (`?property=`) die Kaltmiete am 1. Januar jedes Jahres und heute (`columns`, führende Stichtage ohne Miete
  weggelassen), je m², letzte Änderung und Abstand je m², nur lesend. **Keine zweite Rechnung**: die Stufe der Staffel über
  `rateAtMonth` wie `monthSoll` im vollen Monat; ohne Stufe im Monat `rentCents: null` (das Mietkonto fordert 0). Je
  Stichtag das Mietverhältnis, das an dem Tag läuft (bei Überlappung das jüngste); ohne eines ist die Zelle `null`
  (Leerstand oder selbst genutzt, eine Lücke). Netto ohne Umsatzsteuer, ohne Vorauszahlung, Pauschale und separaten
  Stellplatz; eine Inklusivmiete (`costModel` oder `heatingModel` `inclusive`) trägt `inclusive` und zählt nicht im
  Abstand; ebenso Stellplatz in der Kaltmiete (`withParking`), eine Stufe 0 und garagenähnlich (`garageLike`, ohne Art
  vermietet ohne Bewohner), je Zelle `inSpread`. Fläche `Unit.areaM2` wie die Übersicht der Mieterhöhungen, je m²
  abgerundet wie die Vergleichswohnungen. Die Art gilt je Stichtag: Gewerbe, Stellplatz, Lager sind an dem Tag eine
  leere Zelle, nie Wohnraum fehlen ganz (`notResidential`). Führende Stichtage ohne eingetragene Miete fallen weg; heute am
  1. Januar ist eine Spalte. Archiviert (`archivedOn` bis heute) endet alles am Tag des Übergangs: Er ist die letzte Spalte
  (`today` und `archived`), die letzte Änderung gilt an ihm, `archivedOn` steht in der Antwort. Reihenfolge nach `compareName`, Zimmer unter ihrer Wohnung. Letzte Änderung: die letzte Stufe bis zum laufenden Monat mit
  `reason` (fehlend `agreement`); Stufen bis zum Monat des Einzugs sind `newTenancy` mit dem Tag des Beginns, beginnt die erste
  später, `firstRecorded` („erste erfasste Miete“) am Tag der Stufe; eine Stufe
  mit demselben Betrag wie davor ist keine Änderung. Abstand getrennt für
  Wohnungen und Zimmer, erst ab zwei Werten. `format=csv` (BOM, `;`, CRLF, feste Kopfzeile, je Wohnung und Stichtag mit
  Mietverhältnis eine Zeile). Gleichheit je Zelle mit dem Soll der Kaltmiete im Mietkonto für volle Monate (Januar bzw. laufender Monat; mit Ein- oder Auszug im Monat rechnet das Mietkonto anteilig):
  api-miete-verlauf.test.ts; rent-history.test.ts.
- **`GET /api/result-history`** (#1109, [resultHistory.ts](resultHistory.ts), Typen in shared/resultHistory.ts): je
  Abrechnungszeitraum des Objekts (`?property=`) und Mietverhältnis das Ergebnis, Betriebs- und Heizkosten getrennt, je
  Zeitraum die Summen (`OverviewSplitSums`) und die Deckung (Vorauszahlungen durch Kosten, Zehntelprozent). **Keine zweite
  Rechnung**: je Zeitraum `overviewPartFor` (index.ts), der Teil der Übersicht „Ergebnis je Mieter“, den auch
  `/api/settlement-overview` nimmt (abgeschlossen `frozenOverviewOf`, offen `settlementOf`/`computeHeating`); ohne `io`
  ohne Anschreiben, Rechnungen, Ende und offene Posten, die an keinem Betrag hängen, deshalb ohne Datenbank und
  außerhalb der Schlange gerechnet (in der Schlange nur `readStock`). Die Abweichung eines Abschlusses von der heutigen
  Rechnung (`compareWithFrozen`, braucht keine Datenbank) steht auch ohne `io` je Zeitraum als `deviation`, wortgleich mit
  der Übersicht (Integrationsdurchsicht 0.28, C1). Zellen und Summen nach der Regel von `sumsOf` (ohne
  Ergebnis zählt nicht). Zeiträume aus Kostenpositionen (`settlementKeyOf`) und Abschlüssen (`settlementPeriodKeysOf` in
  [settlementPeriodKeys.ts](settlementPeriodKeys.ts), dieselbe Auswahl wie `/api/cost-per-area`), die spätestens heute
  beginnen; ohne Zeile und Satz fällt einer weg (30 Zeiträume rund 0,1 s, keine Kappung). `provisional` = nicht
  abgeschlossen, `running` = läuft noch. **Monatsrate**: abgeschlossen die bisherige Rate des eingefrorenen Briefs, wenn jede
  Zeile des Mieters sie trägt (nur bei angekündigter Anpassung, `beforeMonthlyCents`), sonst beide heutigen Staffeln im
  letzten Monat des Mieters (`monthlySource: 'today'`, „laut heutiger Staffel“). **Hinweis je Mieter** (Durchsicht): nur
  abgeschlossene Zeiträume mit Ergebnis, mindestens zwei lückenlos benachbarte (nächster beginnt am Tag nach dem Ende) mit
  Nachzahlung über der Monatsrate, bis zum jüngsten abgeschlossenen des Mieters, und dieser kündigt keine Anpassung an.
  Wohnraum: Satz mit § 560 Abs. 4 BGB; Gewerbe, Stellplatz, Lager am Ende des jüngsten (`kindAt`): nur die Tatsache,
  „richtet sich nach Ihrem Vertrag“. Ohne Rat. Ohne `io` öffnet `overviewPartFor` den Stand nicht für Rechnungen. `format=csv` (BOM, `;`, CRLF, Formelschutz, feste Kopfzeile, je Zeitraum eine Zeile je
  Mietverhältnis und `Summe`). Gleichheit je Zelle mit `/api/settlement-overview`, auch für den Bestand aus 0.19.0:
  api-ergebnisse-verlauf.test.ts; result-history.test.ts.
- **`GET /api/waste-report`** (#964, [wasteReport.ts](wasteReport.ts), Typen in shared/wasteReport.ts): die Müllmeldung
  eines Objekts (`?property=`) für `year=` (vierstellig); `day=` Zähltag 1 bis 31 (Vorgabe 1, in kürzeren Monaten der
  letzte Tag), `self=0` zählt selbst genutzte Wohnungen nicht, `format=csv` die Datei (BOM, `;`, CRLF, je Eingang eine
  Zeile „Summe Eingang“, am Ende „Summe gesamt“). Regeln im Kopf von wasteReport.ts: Personen aus `personHistory` am
  Zähltag, frei 0 mit Status `vacant`, selbst genutzt `selfPersons` (`self`/`selfExcluded`), Nicht-Wohnungen
  `notDwelling` (ganzjährig: weggelassen), Zimmer unter der Anschrift ihrer Wohnung (`roomName`), die Wohnung mit Zimmern
  selbst nicht. Gruppiert nach `unitAddress(entranceOf(…))` (shared/landlord.ts), verglichen über alle Teile (Postleitzahl und Ort nach `splitAddress`, „10 a“ wie „10a“), nie nach
  der Anschrift für den Schriftverkehr. Durchsicht: `overlap` an der Zelle (`tenancyOverlaps`, beide zählen),
  `personsMissing` (Wohnung mit Mietverhältnis ohne Personenzahl), `missingStart` an der Zeile; der Vermerk der CSV
  nennt alle drei, die Summe je Eingang „keine Bewohner“. Dateiname `wasteReportFilename` (shared/wasteReport.ts).
  **Anschrift im Brief** (#964): Empfänger ohne eigene Anschrift für den Schriftverkehr und Mietobjekt im Kopf nehmen
  `premisesOf`/`unitAddress` (shared/landlord.ts: die eigene Anschrift der Wohnung, ohne Postleitzahl ergänzt um Postleitzahl
  und Ort des Objekts, sonst die des Objekts; ein Zimmer die seiner Wohnung, aufgelöst allein in `entranceOf`) in shared/letter.ts, invoice.ts,
  rentIncreaseSave.ts, rentComparables.ts und den Briefen des Clients. Eingefrorene Anschreiben bleiben; vor #415
  abgeschlossene drucken die Anschrift des Objekts (`formerRecipientLines`). Das CO₂-Blatt bleibt beim Objekt.
- **`GET /api/settlement-overview`** (#773, [tenantOverview.ts](tenantOverview.ts), Typen in shared/tenantOverview.ts): die Übersicht
  „Ergebnis je Mieter“, je Mietverhältnis das Ergebnis, die Vorauszahlung vor und die nach der Anpassung laut Brief.
  `scope=property` mit `?property=` und `period=`, oder `scope=all` mit `year=` (ohne `?property=`, wie `/api/tax/overview`:
  je Objekt der Zeitraum, der im Jahr beginnt, und je Mietverhältnis jede getrennte Heizkostenabrechnung, deren Heizperiode
  im Zeitraum **endet** (`heatingChoices` in shared/heatingPeriod.ts, dieselbe Funktion wie die Seite Abrechnung), als eigene Zeile `kind: 'heating'` unter der Betriebskostenzeile); `format=csv` die Datei (Exportformat,
  Kopfzeile in der Kompatibilitätszusage, docs/daten-backup.md). `result=credit|backPayment` (#947, `filterOverview`) nimmt nur
  Zeilen mit Guthaben bzw. Nachzahlung (ohne Ergebnis, ausgeglichen und ohne Abrechnung fallen weg), Summen nur über sie,
  `result` steht in der Antwort, die Datei heißt `…-guthaben.csv` bzw. `…-nachzahlungen.csv`; ohne Angabe oder `all` wie bisher. **Nichts wird neu gerechnet**: offen kommt es aus
  `settlementOf`/`computeHeating` (gemerkt) und `openLetters`, abgeschlossen aus dem eingefrorenen Stand über **`frozenOverviewOf`**,
  einen eigenen Leser über `openFrozen`, der nur liest, was die Übersicht braucht (Felder in `FrozenExtract`, Eintrag in READERS
  von frozen-leser.test.ts). **Der Bestand wird einmal gelesen** (#651, auch die Abschlüsse beider Arten); `openLetters` nimmt dafür
  den Stock. **„Bisher“ ist die Rate im Monat vor `from`**, nicht die am Ende des Zeitraums: `lettersOf` legt sie als
  `adjustment.beforeCents` und `heatingBeforeCents` ab, sie friert mit dem Abschluss ein (additiv, Format 1); ein Abschluss ohne sie
  zeigt kein „bisher“ und keine Änderung (`beforeMissing`), die Übersicht liest nie den Text des Briefs zurück. Was an einem Objekt
  nicht zu lesen ist (unlesbarer oder neuerer Stand, Fehler der Rechnung), ist ein Satz in `problems` seines Teils, die übrigen
  Objekte erscheinen; kein Rat zum Wiederöffnen. Weicht ein Abschluss von der heutigen Rechnung ab, sagt es `deviation`.
  `openBalanceCents` und `openOffsetCents` (#790, abschließende Durchsicht K1) kommen aus `claimsOfStock` mit
  `withArrearsOffsets`, demselben Ausgleich gegen den Rückstand wie in `/api/settlement-claims`. **Ende vor der neuen Vorauszahlung** (#762,
Nachtrag Punkt 4, `endNote` der Zeile, `tenancyEndsOf` in index.ts): Offen nennt die Zeile den Grund, wenn das Anschreiben eine
gewählte Anpassung weglässt, weil das Mietverhältnis vor ihrem Monat endet (`endsBefore`, Satz `endsBeforeText` wie die Tabelle
der Seite Abrechnung); abgeschlossen nur „Mietverhältnis endet laut Stammdaten am …“ als Tatsache, ohne Aussage über den Brief,
denn das Ende kann nach dem Abschluss eingetragen worden sein und der eingefrorene Stand hält den Grund nicht fest. Ohne Ende
fehlt das Feld (die Fixtures der Leser bleiben). **Eine offene Abrechnung ohne Ergebnisreife** (Zeitraum bzw. Heizperiode läuft noch, oder keine Kosten erfasst bei Vorauszahlungen über 0) hat kein Ergebnis und zählt nicht in die Summen (`openCaveat` in tenantOverview.ts, eine Regel für Betriebs- und Heizkostenzeilen); ein Abschluss nie.

## Anschreiben zur Abrechnung (#415)

Bausteine, Platzhalter und Vorgabetexte stehen einmal in [shared/letter.ts](../../shared/letter.ts), für Server und
Oberfläche. Ein Baustein ist Text mit Platzhaltern aus einer festen Liste (`{Betrag}`, `LETTER_FIELDS`), **ohne
Logik**: Welcher erscheint (Guthaben, Nachzahlung, ausgeglichen, Vorschlag oder eigener Betrag, Belegeinsicht oder
Belege beigefügt), entscheidet `chooseLetterBlocks`. Beträge und Daten formatiert Mietfuchs; ein leerer Wert nimmt
das Leerzeichen davor mit (`{Konto}` ohne IBAN ergibt den bisherigen Satz ohne Konto).

- **Die Vorgaben sind die bisherigen Sätze**, wortgleich, wo es sie gab (letter.test.ts). Neu: Betreff, Anrede,
  Einleitung, „ausgeglichen“ (bei 0 € stand vorher „Guthaben von 0,00 €“), Schluss, Gruß, Unterschrift.
- **Guthaben nach dem Auszug** (#691, Baustein `creditMovedOut`, Schritt 0107): Endet das Mietverhältnis im abgerechneten
  Zeitraum oder vor dem Tag des Briefs (`endedBy` in shared/letter.ts, `asOf`), trägt das Anschreiben `ended: true` (friert
  mit ein), und `chooseLetterBlocks` nimmt bei einem Guthaben diesen Baustein statt `credit`: Es gibt keine nächste
  Mietzahlung zum Verrechnen, der Satz fragt nach der Bankverbindung. Ohne die Angabe (vorher eingefroren) bleibt
  `credit`. **Umzug im Haus ist kein Auszug**: ein Mietverhältnis desselben Mieters, das nach dem Beginn des beendeten beginnt (auch überlappend), (gleicher Name ohne Groß und
  Klein und Leerraum, das Modell kennt keine Person) im selben Objekt, das am Tag des Briefs läuft. **Eigener Text zu
  `credit`** (Durchsicht): Hat das Mietverhältnis selbst einen und keinen zu `creditMovedOut`, gilt er auch nach dem
  Auszug (`movedOutTexts`, dieselbe Regel in `lettersOf` und im Fenster des Mieters, das sie so anzeigt; ohne Datenanweisung). Hat nur Vorlage oder Objekt einen und keine Ebene einen zu
  `creditMovedOut` (`creditTextUnused`), steht die Vorgabe; das Fenster „Anschreiben bearbeiten“ sagt es am Baustein
  (`creditMovedOutHint` in client/src/letterForm.ts) und „Zu prüfen“ je ausgezogenem Mieter mit Guthaben
  (`page.credit-moved-out`, Stufe `hint`, nur offen).
- **Nachzahlung bei Lastschrift** (#945, Baustein `backPaymentDebit`, Schritt 0141): Trägt das Mietverhältnis
  `paymentMethod 'lastschrift'` (Spalte `payment_method`, NULL = Überweisung), setzt `lettersOf` `debit: true` (friert mit
  ein), und `chooseLetterBlocks` nimmt bei einer Nachzahlung diesen Baustein statt `backPayment`; ohne die Angabe (vorher
  eingefroren) bleibt `backPayment`. `{Einzugstag}` ist ein Druckfeld wie `{Datum}` (`RENDER_FIELDS`): `debitDateOf` =
  Datum des Briefs plus `Zahlungsfrist` des Anschreibens (ohne 30), mindestens 14 Kalendertage (`DEBIT_MIN_DAYS`), nicht auf
  einen Bankarbeitstag verschoben. Grund: Die Vorabankündigung muss spätestens 14 Kalendertage vor dem Fälligkeitstag
  versandt sein, sofern nicht anders vereinbart, und darf Teil einer Rechnung sein (SEPA Core Direct Debit Scheme Rulebook
  EPC016-06, Fassung 2017 1.0, Abschnitt 4.3 und PT-04.02, gelesen am 13.12.2026); ein Fälligkeitstag ohne Bankarbeitstag
  wird am nächsten verrechnet (dort 4.3.2). Fälligkeit der Nachzahlung mit Zugang (BGH, Urteil vom 28.05.2008, VIII ZR
  261/07, II. 1 a). `{Einzugskonto}` nennt die Endung einer gültigen `Tenancy.iban`, sonst „von Ihrem Konto“; steht in
  `values` nur bei Lastschrift (`storedValues`), `Einzugstag` nie. Kein Zahlungs-QR-Code (`paymentQrOf`, Grund
  `QR_REASON_DEBIT`), der Ergebniskasten nennt „Einzug per Lastschrift am …“ (`resultRows`). **Guthaben wie bisher**
  (`credit`): Es wird erstattet oder mit der nächsten Mietzahlung verrechnet, bei Lastschrift also im nächsten Monat weniger
  eingezogen; der Satz passt so für beide Zahlungswege. **Der Tag rechnet ab dem Datum des Briefs** (Versanddatum, sonst
  heute), nicht ab dem Zugang; Feld, Lexikon und Anleitung sagen, den Brief an diesem Tag zu verschicken oder das
  Versanddatum einzutragen. **Eigener Text zur Nachzahlung** gilt bei Lastschrift nicht und wird nicht übertragen (er bittet
  meist um Überweisung): `backPaymentTextUnused` und in „Zu prüfen“ `page.back-payment-debit` (Stufe `hint`, nur offen),
  wie `page.credit-moved-out`. Der Seiten-Wächter in letter.test.ts zählt je Gruppe einander ausschließender Bausteine
  (`credit`/`creditMovedOut`, `backPayment`/`backPaymentDebit`) den längeren. Ob das Mandat die Nachzahlung umfasst, kennt
  Mietfuchs nicht; das sagen Feld, Lexikon (`directDebit`) und Anleitung. Lastschrift ohne gültige IBAN sagt das Formular
  als Hinweis am Feld (`debitWithoutIban`).
  **E-Rechnung bei Lastschrift**: Das Modell trägt den Merker `debit: true` (fehlt bei Überweisung und in älteren
  Modellen, deren XML bleibt byte-gleich). Er folgt dem Anschreiben: beim Abschluss derselben Regel, nach der es gerade
  einfriert (`paysByDebit`, shared/letter.ts, auch in `lettersOf`), bei „Rechnung ausstellen“ nach dem Abschluss dem
  eingefrorenen `letters[…].debit` (`IssueScope.letters`, `frozenLettersOf`), nie dem heute geänderten Mietverhältnis.
  `toCii` schreibt dann bei einem Zahlbetrag **keine Zahlungsanweisung** (BG-16, also weder Zahlungsart 58 noch die IBAN
  des Vermieters) und **keinen Tag des Einzugs**: Den nennt allein das Anschreiben als Vorabankündigung, gerechnet vom
  Datum des Briefs, das sich nach dem Ausstellen noch ändert (Versanddatum nachgetragen, späterer Druck, Berichtigung mit
  anderem Datum). BT-20 lautet bei einer Nachzahlung im Brief (`charge.balance.grossCents` < 0, I4a)
  „Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das Anschreiben der Abrechnung.“
  (`DEBIT_TERMS`), aber nur, wenn der Zahlbetrag genau die Nachzahlung des Briefs ist (`payable === -balance.grossCents`);
  sonst, weil die Rechnung offene Vorauszahlungen nicht absetzt (I4b) und der Brief ein Guthaben oder eine kleinere
  Nachzahlung nennt, „Zur Zahlung beachten Sie bitte das Anschreiben der Abrechnung.“ (`SEE_LETTER_TERMS`): Die
  Vorabankündigung im Brief nennt den Betrag der Nachzahlung, BT-115 wäre höher. **Ein anderer Zahlungsweg berichtigt**:
  `correctionPlan` bekommt den Zahlungsweg des Anschreibens (`debitOf`: eingefrorene `letters`, offen `paysByDebit`);
  weicht er vom Merker `debit` der geltenden Rechnung ab und ändert sich dadurch die Zahlungsangabe der Rechnung
  (`paymentChanges`: IBAN und BT-20 aus `toCii` mit dem alten und dem neuen `debit`), gilt das wie ein geänderter Inhalt
  (Berichtigung K, Grund `reopen`), auch in `pendingInvoices` und `standingNotices`. Bei einem Guthaben oder ohne
  Zahlbetrag bleibt die Rechnung für beide Wege gleich, dann `keep`. `paymentPerLetter` steht nicht im Vergleich, und
  `invoiceContentKey`/`invoicePaperKey` bleiben unverändert. Die eingefrorenen Anschreiben liest nur `frozenLettersOf`.
  Dasselbe bei Überweisung (#966): Den Fall hält `invoiceModelOf` beim Ausstellen im Merker `paymentPerLetter` fest
  (Zahlbetrag > 0, `balance.grossCents` >= 0); dann keine BG-16 und BT-20 = `SEE_LETTER_TERMS`, BT-115 bleibt der
  Zahlbetrag nach § 14 Abs. 5 Satz 2 UStG. Der Merker, weil die lesbare Fassung einer Rechnung ohne E-Rechnung bei jedem
  Abruf aus dem Modell entsteht (`invoiceView`; die XML einer E-Rechnung ist abgelegt und wird nur zurückgelesen): Ein
  älteres Modell ohne ihn ergibt dieselbe Fassung wie bisher. Nennt der Brief bei Überweisung eine Nachzahlung und die Rechnung einen höheren
  Zahlbetrag (offene Vorauszahlungen), bleibt es bei Zahlungsart 58 und Zahlungsfrist: Der Rechnungsteil des Briefs nennt den
  Zahlbetrag selbst (`invoiceNotes`: „zusammen mit der Nachzahlung sind … zu zahlen“). Ein Guthaben wie bei Überweisung.
  Warum nicht Zahlungsart 59: Die Gruppe DIRECT DEBIT (BG-19) trägt Mandatsreferenz (BT-89), Gläubiger-ID (BT-90) und
  belastetes Konto (BT-91); die ersten beiden kennt Mietfuchs nicht, und XRechnung verlangt bei 59 die Gruppe
  (BR-DE-25-a) samt BT-90 (BR-DE-30). Geschrieben wird das Kernformat (`urn:cen.eu:en16931:2017`), dort ist BG-16
  optional (die Pflicht BR-DE-1 gilt nur in XRechnung); die Prüfartefakte der EN 16931 für CII prüfen bei BG-16 BR-49
  (Zahlungsart vorhanden), BR-50/BR-61 (Konto bei Überweisung 30/58) und BR-CL-16 (Liste UNTDID 4461).
  `invoicePaperKey` hängt nicht am Zahlungsweg. Tests invoice.test.ts und api-rechnung.test.ts (`#945`).
- **Guthaben mit Aufrechnung** (#1013, Baustein `creditOffset`, Schritt 0145, [letterOffset.ts](letterOffset.ts), Entwurf
  docs/superpowers/specs/2026-12-04-aufrechnung-anschreiben-design.md mit Abschnitt „Umsetzung“): **Nie vorgewählt**, nur
  beim Mieter (`PUT …/letters/:tenancyId` mit `offset`, Zeile in `tenancy_letter_offsets`), nur in der Abrechnung des
  Objekts (in der getrennten Heizkostenabrechnung 400). `openLetters` rechnet dann am Tag des Briefs die offene
  **Grundmiete** fälliger Monate (`openBaseRentOf`, nach `monthDue`, nie Vorauszahlung, Pauschale oder Stellplatz;
  BGH VIII ZR 258/09 Rn. 22), `offsetOf` (shared/letter.ts) nimmt die älteste zuerst (§ 396 Abs. 1 mit der Regel des
  § 366 Abs. 2 BGB) bis das Guthaben aufgebraucht ist; ohne offene Grundmiete bleibt `credit`/`creditMovedOut`. Friert
  als `letters[…].offset` ein (gelesen nur von `frozenOffsets`). **Gebucht wird mit dem Versanddatum** (Zugang, § 130
  BGB): `syncLetterOffsets` in index.ts legt je Monat eine Zahlung Art Miete mit `designatedMonth` und
  `designatedComponent 'baseRent'` und eine Zahlung Art Abrechnung über −Summe mit `designatedSettlement` an (Summe 0,
  Rückstand und Guthaben sinken um genau den Betrag), gebunden in `letter_offset_payments`. Ist ein Monat inzwischen
  bezahlt, antwortet `PUT …/close` 409 mit `offsetChanged` (`offsetChangesOf`, Satz `offsetChangedText`); mit
  `confirmOffset: true` wird nur das noch Offene gebucht. Versanddatum entfernen, ändern oder Wiederöffnen nimmt die
  Buchungen weg (`dropOffsetPayments`) bzw. legt sie neu an. Gebundene Zahlungen ändert nur der Vermerk
  (`offsetPaymentRefusal` in repository.ts, sonst 409); das Mietkonto zeigt sie mit `fromOffset` ohne Bearbeiten.
  **Steuer**: Zufluss und Erstattung am Versanddatum (§ 11 EStG, BFH VIII R 79/91); die Miete zählt dann als Miete
  früherer Jahre, wenn der Monat in einem früheren Jahr liegt (calc-steuer-aufrechnung.test.ts, Zeilen aus
  `offsetBookings`). **Nach der Durchsicht** (Entwurf, Punkte 12 bis 24): Beim Buchen gemessen am Versanddatum
  (`stockAsOf`: Zahlungen bis zu diesem Tag, ohne die eigenen Buchungen; fällig an diesem Tag), die Gegenbuchung höchstens
  das dann noch offene Guthaben; am selben Tag tilgt die Buchung nach den Zahlungen des Mieters (`offsetLast`), ihr Rest
  nie eine Vorauszahlung (sonst Überzahlung, `RentLedgerRow.offsetMissed`). Der Kontoauszug übergeht gebundene Buchungen.
  Gewählt wird nur mit `offsetBenefitsConfirmed: true` (sonst 400, § 394 BGB, BGH IX ZR 310/12; Tag in
  `benefits_confirmed_on`). `GET /api/settlement/:period` nennt offen `offsetOpen` (heute offene Grundmiete je Mieter mit
  Guthaben, ohne die eigenen Buchungen), danach richtet sich das Angebot im Fenster. Nach dem Auszug behält der Baustein
  Kaution und Bankverbindung (`offsetRestText` mit `ended`), ein Rest offener Grundmiete nennt Frist und Konto. Auszug
  und Erinnerung vermerken die Buchung (`RentStatementPayment.fromOffset` mit dem Zeitraum). Tests letter.test.ts,
  rentAllocation.test.ts, api-aufrechnung.test.ts, frozen-pfade.test.ts, invariant-aufrechnung.test.ts.
- **Ebenen** ([db/letters.ts](db/letters.ts), Schritt 0065): `letter_texts` (Installation), `property_letter_texts`
  (fällt mit dem Objekt), `tenancy_letter_texts` und `tenancy_letter_adjustments` je Mietverhältnis und Abrechnung
  (`doc`: Zeitraum, bei Weg d `heating:<Anlage>:<Heizperiode>`; fällt mit dem Mietverhältnis). Eine fehlende Zeile
  heißt „Ebene darüber gilt“, ein leerer Text „weglassen“. `PUT` nach Anwesenheit des Schlüssels, `null` entfernt.
  Die Vorgabe der Anpassung ist die Spalte `print_adjust_suggestion` (der frühere Schalter, ohne Umbenennung, sein
  Wert gilt weiter); `print_fold_marks` ist die Druckeinstellung der Falzmarken.
- **Termine der Vorlage** (#1038, [shared/letterDates.ts](../../shared/letterDates.ts), Schritt 0150, Entwurf
  docs/superpowers/specs/2026-12-19-vorlage-daten-design.md mit der Rechtslage): Je Ebene (alle Objekte, Objekt) Tage bis
  zur Erstattung (`creditDays`, 1 bis 365) und bis zum Einzug per Lastschrift (`debitDays`, 14 bis 365) und Monate bis zur
  neuen Vorauszahlung (`adjustFromMonths`, 1 bis 12, Vorgabe 2). `effectiveLetterDates`: Objekt vor Installation vor
  Vorgabe, je Angabe. Rumpf `letterDates` an beiden `PUT …/letter-texts` (`parseLetterDates`, 400 mit Satz, `null`
  nimmt die Angabe), `GET /api/letter-texts` nennt `letterDates: { installation, property, effective }`. Gerechnet wird
  ab dem Datum des Briefs (Versand, sonst Druck): `{Zahlungstag}` (nur `backPayment`) = Brief + Zahlungsfrist,
  `{Erstattungstag}` (nur `credit`, `creditMovedOut`) = Brief + `creditDays`, sonst Zahlungsfrist, `{Einzugstag}` mit
  `debitDays` vor der Zahlungsfrist, nie unter 14 Tagen. Beide neuen Platzhalter sind `RENDER_FIELDS` (setzt der Druck
  ein, `printFieldValues`). `lettersOf` legt die gesetzten Tage als `StatementLetter.dates` an jeden Brief (friert mit ein,
  additiv; ein Stand ohne druckt nach der Zahlungsfrist wie vorher, `letterPrintDays`) und nimmt `adjustFromMonths` für
  den Monat der Vorgabe (`adjustFromFor`; die Wahl am Mieter geht vor, nie im abgerechneten Zeitraum); ebenso
  `tenancyEndsOf` der Übersicht und die Seite Abrechnung. Der Ergebniskasten nennt „Zahlbar bis zum …“, wenn der Text der
  Nachzahlung `{Zahlungstag}` nennt (`payOnOf`). Bewusst nicht: ein festes Kalenderdatum in der Vorlage (es läge nach
  einem späten Brief davor), die Belehrung nach § 286 Abs. 3 BGB, das Verschieben auf einen Bankarbeitstag. Die
  Vorgaben ergeben das Verhalten vor #1038 (Golden-Tests unverändert). **Monat beim Versand** (Durchsicht): Weicht
  `adjustFromMonths` von 2 ab, friert er als `dates.adjustFromMonths` mit ein (nicht in `letterPrintDays`); die Sätze zum
  Versand (`sentMonthLines` in client/src/prepaymentSteps.ts, `monthNotes` in prepaymentSteps.ts über
  `StepLetter.adjustFromMonths` aus `frozenStepLetters`) prüfen gegen ihn, Wortlaut `adjustRuleText`. Das Fenster nennt
  bei „Ab Monat“ die Herkunft der Vorgabe (`adjustFromSource`), beim nächsten Monat den Hinweis auf die Rückwirkung,
  Tage ohne passenden Platzhalter im Text (`datesWithoutPlaceholder`) und eine Zahlungsfrist unter 14 Tagen mit
  `{Zahlungstag}` (`shortPayDayHint`); die Vorschau rechnet die Tage ab heute (`printFieldValues`). **BT-20 mit dem Zahlungstag** (#1049): Nennt der Text der
  Nachzahlung bei Überweisung `{Zahlungstag}` (`payDayDaysOf` in shared/letter.ts), trägt das Modell der Rechnung
  `payDayDays` (die Zahlungsfrist des Anschreibens), und BT-20 lautet `payDayTerms`: „Zahlbar bis zu dem Tag, den das
  Anschreiben der Abrechnung nennt: N Tage nach dem Datum des Anschreibens.“ Kein Datum und kein BT-9: Das Datum des
  Briefs steht beim Ausstellen nicht fest (wie bei der Lastschrift; auch ein beim Abschluss genanntes Versanddatum lässt
  sich nachtragen oder ändern, und „Rechnung ausstellen“ kennt es oft nicht), deshalb auf allen Wegen derselbe Wortlaut.
  EN 16931 verlangt bei einem Zahlbetrag nur BT-9 oder BT-20 (BR-CO-25, Wortlaut im EDIFACT-Schematron der CEN-Artefakte;
  für CII und UBL dort mit Commit „removed BR-CO-25 from CII and UBL to close #477“ vom 04.04.2026 entfernt, Release
  validation-1.3.16, gelesen am 19.12.2026 auf github.com/ConnectingEurope/eInvoicing-EN16931); `en16931Violations` prüft
  weiter. Eine Zeile in BT-20, die mit „#“ beginnt, läse XRechnung als Skonto (BR-DE-18, xrechnung-schematron). Quelle
  beim Abschluss: die Anschreiben, wie sie gleich einfrieren (`IssueScope.openLetters`, `openLetters` vor
  `issueForSettlement` in beiden Abschlussrouten, ein zweites Lesen, weil das eingefrorene Anschreiben die Nummern der
  Rechnungen braucht); bei „Rechnung ausstellen“ die eingefrorenen (`letters`). Lastschrift, `paymentPerLetter` und
  Guthaben gehen vor. Ein später geänderter Text berichtigt keine Rechnung (wie `paymentPerLetter`, nicht in
  `paymentChanges`): Zahlungsbedingungen sind keine Pflichtangabe nach § 14 Abs. 4 UStG. Ohne Platzhalter fehlt der
  Merker, die XML bleibt byte-gleich. Tests `#1049` in invoice.test.ts, api-rechnung.test.ts, api-rechnung-heizung.test.ts.
  **Monat nach dem folgenden Zeitraum** (#1050): Liegt der Monat der neuen Vorauszahlung
  mehr als zwei Monate hinter dem Ende des folgenden Zeitraums (`nextPeriod` in shared/period.ts, Rhythmus des Objekts
  bzw. der Anlage; beide GET-Routen der Abrechnung nennen `nextPeriodTo`, offen und abgeschlossen, nie eingefroren), sagt
  es `afterNextPeriodHint` (shared/letter.ts) im Fenster des Mieters (nur, wenn der Brief etwas ankündigt) und als Satz im
  Plan des Übernehmens (`StepInput.nextPeriodTo`). Die Schwelle: Die nächste Abrechnung geht frühestens am Tag nach dem
  Ende hinaus und kündigt frühestens den nächsten Monat an; ein Monat bis dahin kann nicht überholt werden. Nur ein
  Hinweis, keine Sperre: § 560 Abs. 4 BGB nennt keinen spätesten Monat, die Erklärung „nach einer Abrechnung“ bleibt
  wirksam; maßgeblich sind die zu erwartenden Kosten des laufenden Jahres, Ausgangspunkt die jeweils letzte Abrechnung
  (BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 12, 15, gelesen auf lexetius.com). Was gilt, wenn zwei Erklärungen
  sich überholen, sagen Gesetz und BGH nicht; der Hinweis nennt nur, was in der Staffel stünde. Eine Sperre träfe auch
  gewollte Fälle (später Brief, kurzer Zeitraum). Tests `#1050` in period.test.ts, prepayment-steps.test.ts,
  api-staffel-anpassung.test.ts, api-rechnung-heizung.test.ts, client LetterDrawer.test.tsx. Tests letter-dates.test.ts,
  prepayment-steps.test.ts, api-anschreiben.test.ts (`#1038`), client letterDatesForm.test.ts, prepaymentSteps.test.ts,
  LetterDrawer.test.tsx, LetterTemplateCard.test.tsx.
- **Je Mieter gespeichert, nicht nur für den Druck**: Druckte der Vermieter einen angepassten Text und schlösse
  danach ab, fröre sonst ein anderer Text ein als der, der beim Mieter liegt. Gespeichert wird nur, solange die
  Abrechnung offen ist (409 danach); beim Wiederöffnen gilt die gespeicherte Anpassung wieder.
- **„Bisher“ ist die letzte Rate vor `from`, die sich vom neuen Betrag unterscheidet** (#762, `prepaymentBeforeFrom` in
  shared/letter.ts, eine Stelle), rückwärts gesucht bis zum Ende des Zeitraums, über die Gesamtrate und, wenn der Brief die
  Teile nennt, auch über den Teil für Heizung; die Teile aus demselben Monat. Ohne neuen Betrag die Rate im Monat vor `from`
  (endet das Mietverhältnis vorher, sein letzter Monat). Daraus: `{VorauszahlungBisher}`, die „bisher“ in `{Aufteilung}`,
  `adjustment.beforeCents`/`heatingBeforeCents` für die Übersicht und die Vorschau im Seitenfenster (`prepaymentBeforeAt`).
  Gilt der neue Betrag vom Zeitraumende bis vor `from` durchgehend (`differs: false`), kündigt `buildLetter` nichts an, auch
  wenn ab `from` eine andere Stufe steht. So gibt es kein „bisher 150 €, neu 150 €“ (Invariante in letter.test.ts), auch nach
  „In die Staffel übernehmen“ und Wiederöffnen an einem späteren Tag. **Der Monat wandert dabei nicht** (#762, Punkt 3,
  Durchsicht M1): Die Übernahme hält fest, was sie übernommen hat (Monat, Betrag, bei zwei Staffeln der Teil für Heizung;
  `tenancy_letter_taken_steps`, Schritt 0112, `saveTakenStep` in db/letters.ts), **getrennt von der Wahl des Nutzers**
  (`tenancy_letter_adjustments` bleibt unberührt, eine spätere Vorgabe „keine Anpassung“ gilt weiter). Ohne eigenen Monat
  nimmt `lettersOf` diesen Monat nur, wenn der Brief genau diesen Betrag (und die Teile) ankündigt und die Staffel die Stufe
  in diesem Monat noch trägt (`takenStageHolds`); sonst gilt `adjustFromFor`, und die offene Abrechnung trägt
  `takenConflicts` (nur Anzeige, „Zu prüfen“ nennt beide Beträge). Nie aus der Staffel abgelesen: Eine von Hand eingetragene
  Stufe mit demselben Betrag ergäbe einen rückwirkenden Monat (§ 560 Abs. 4 BGB wirkt nur für die Zukunft). **Wiederholte
  Ankündigung** (M3): Nennt das Schreiben Monat und Betrag, die ein früher VERSENDETER Abschluss dieses Zeitraums angekündigt
  hat (Historie, `announced` im Plan, `announcedBefore` in der Oberfläche), warnen Plan und Rückfragen nicht „nur für die
  Zukunft“, der Plan sagt, dass das Schreiben die Anpassung wiederholt.
- **Keine Anpassung, wenn das Mietverhältnis vor `from` endet** (#762, `endsBefore`: Ende vor dem ersten Tag des Monats):
  `buildLetter` setzt `newCents` und `from` auf `null`, auch bei einem eigenen Betrag; die Sperre von „In die Staffel
  übernehmen“ nimmt dieselbe Funktion. Besteht es am ersten Tag noch, bleibt die Anpassung (die Vorauszahlung des Monats ist
  mit der Miete zu Beginn, spätestens bis zum dritten Werktag fällig, § 556b Abs. 1 BGB). Das Seitenfenster warnt an der Wahl (`endsBeforeHint`,
  nur mit gewähltem Betrag; den Rat „früheren Monat wählen“ nur, wenn das Ende nach dem Zeitraum liegt), die Tabelle je Mieter
  in ihrer Zeile (`endsBeforeNote`); ein eigener früherer Monat, in dem es noch besteht, kündigt wieder an. Eingefrorene
  Anschreiben bleiben, wie zugestellt.
- **Kein Anpassungssatz bei gleichem Betrag** (Systemprüfung): Entspricht der neue Betrag (Vorschlag oder eigener) der
  Vorauszahlung, die schon am Ende des abgerechneten Zeitraums galt (`prepaymentAtPeriodEnd`, bewusst nicht das „bisher“) **und**
  im Monat der Anpassung weiter gilt (`unchangedPrepayment`, in der Abgrenzung des Vorschlags), setzt `buildLetter`
  `newCents` und `from` auf `null`, und `chooseLetterBlocks` wählt keinen Baustein. **Beides, nie nur der Monat**: Eine
  Stufe nach dem Zeitraum, ob mit „In die Staffel übernehmen“ oder vorab von Hand eingetragen, ist die Anpassung, die der
  Brief nach § 560 Abs. 4 BGB erklärt; nach Übernehmen, Wiederöffnen und Neuabschluss bleiben Satz und Plan
  (api-staffel-anpassung.test.ts). Entschieden wird beim Erzeugen, nicht bei der Auswahl: Ein eingefrorenes Anschreiben
  trägt seinen Betrag im Stand und druckt weiter wie zugestellt.
- **Der Server setzt die Werte ein** (`lettersOf` in shared/letter.ts, gelesen über `lettersFor` in
  [letter.ts](letter.ts)) und liefert `letters` neben `statements`, offen wie abgeschlossen. **Der Abschluss friert
  es im Stand ein** (im selben Vorgang wie die Zahlen); danach ändert keine Vorlage mehr, was zugestellt wurde.
  `{Datum}` und `{AnzahlBelege}` bleiben Platzhalter, denn sie gehören zum Druck (Versanddatum, mitgedruckte
  Belege). `deviation` vergleicht weiter nur Zahlen.
- **Vor #415 abgeschlossen** heißt: kein Anschreiben im Stand, und die Route ergänzt auch keines (`letters` fehlt).
  Was zugestellt wurde, ändert eine Programmänderung nicht rückwirkend; die Seite druckt den bisherigen Aufbau.
- Werte werden beim Einsetzen maskiert (`{`, `}` in einem Namen), damit der zweite Durchgang beim Druck sie nie als
  Platzhalter liest. Absender, Rücksendeangabe und Anschrift stehen im Anschreiben (`sender`, `recipient`) und
  frieren mit ein. `PUT /api/letter-texts` schreibt Texte und Vorgabe der Anpassung in einer Transaktion.
- **Geprüft wird beim Speichern** mit `parseLetterTexts` (unbekannter Platzhalter, ein Platzhalter, den es im
  Baustein nicht gibt, einzelne Klammern, Länge): 400 mit dem Baustein im Satz. Backup und Wiederherstellen nehmen
  die Tabellen mit dem Schnappschuss der Datenbank mit; ein Archiv ohne sie ergibt die Vorgaben, der eingefrorene
  Eingang kennt sie nicht. Validator und Umstieg berührt das nicht (die db.json kennt kein Anschreiben).
- **Teil 2**: Anschrift und Kontakt des Vermieters (`settings.landlord_address`/`landlord_contact`, am Objekt abweichend,
  `null` heißt Vorgabe, `effectiveLandlord`) ergeben Rücksendeangabe (`returnLine`: mit Anschrift „Name · Anschrift“, sonst
  wie bisher `letterhead`), Anschrift im Kopf und die Fußzeile (`footerLine`); alles steht in `sender` und friert ein.
  Die Anrede je Mietverhältnis (`tenancies.letter_salutation`) setzt `{Anrede}` ein (`salutationOf`: ohne Angabe „Guten
  Tag {Name},“, ohne Satzzeichen am Ende ein Komma); die Vorgabe des Bausteins ist jetzt `{Anrede}`, was ohne Anrede
  denselben Satz ergibt. „Anschreiben mitdrucken“ (`settings.print_letter`, `properties.print_letter`) und die Fußzeile
  (`settings.print_footer`) sind nur Druck: Eingefroren wird immer dasselbe Anschreiben. `PUT /api/settings` lehnt bei
  diesen Feldern eine Angabe falscher Art mit 400 ab (`nullableLine`, höchstens 200 Zeichen, Umbrüche werden „, “).
- **Der Schlüssel `doc` nennt das Objekt** (Integrationsdurchsicht): `<Objekt>:<Zeitraum>` bzw.
  `heating:<Anlage>:<Heizperiode>` (`letterDoc`); Schritt 0068 schreibt vorhandene Zeilen um. Der Wechsel des
  Abrechnungszeitraums (periodChange.ts) und der Heizperiode (heatingPeriodChange.ts) entfernen die Zeilen jedes
  Schlüssels, dessen Zeitraum sich ändert, und nennen sie in der Vorschau (`letters`, in der Marke); wechselt ein
  Mietverhältnis das Objekt, entfallen seine offenen Zeilen (`dropOpenTenancyLetters`, im Vorgang des Wechsels), die
  abgeschlossener Abrechnungen bleiben; ebenso beim Objektwechsel einer Wohnung für alle ihre Mietverhältnisse. Das
  Ausschalten der getrennten Heizkostenabrechnung und das Entfernen der Anlage entfernen die offenen Zeilen
  `heating:<Anlage>:…` (`dropOpenHeatingLetters`). Falsche Angaben zu Anschrift, Kontakt, Anrede und „mitdrucken“ sind
  ein `LetterInputError` (400).
- **Teil 2b: Logo und Briefpapier** (Regeln in [shared/letterDesign.ts](../../shared/letterDesign.ts), Dateien in
  [letterDesign.ts](letterDesign.ts), Zeilen in [db/letterDesign.ts](db/letterDesign.ts), Schritt 0070): Tabellen
  `letter_design` (eine Zeile, Installation; ohne Zeile die Vorgaben) und `property_letter_designs` (eigene Gestaltung
  je Objekt, CASCADE; ohne Zeile gilt die der Installation). Die Dateien liegen in `briefpapier/` im Datenordner,
  **Namen vergibt der Server** (`logo|paper-<16 Hex>.<Endung>`, Art am Inhalt erkannt, nie am Namen), nur PNG, JPG und
  (Briefpapier) PDF, Grenzen 2 MB (Logo) und 10 MB (Briefpapier). **Kein SVG** (Durchsicht S1): Eine Musterprüfung auf
  Skripte war umgehbar; die Oberfläche wandelt ein gewähltes SVG vor dem Hochladen in ein PNG um (300 dpi). Der Rand oben
  geht bis 70 mm (M1: Chromium wiederholt den Tabellenkopf ab rund einem Viertel der Seitenhöhe nicht mehr). **Ein Pfad entsteht nur aus einem Namen der eigenen
  Liste** (`designFilePath` setzt den Eintrag aus `referencedDesignFiles` ein, nie den Namen der Anfrage). Ausgeliefert
  mit `nosniff` und `Content-Security-Policy: … sandbox` (ein SVG, in einem eigenen Fenster geöffnet, führt nichts
  aus). `PUT` als Formular (`design` als JSON mit `keep`/`remove`/`new` je Datei, die Dateien daneben): erst die neuen
  Dateien schreiben, dann die Zeile in einer Transaktion, danach weg, was **keine** Gestaltung mehr nennt (Installation
  und Objekt können dieselbe Datei nennen, die eigene beginnt mit der Vorgabe); scheitert die Transaktion, gehen die
  neuen wieder weg. Das Löschen eines Objekts räumt seine Dateien ebenso. **Die Gestaltung ist Druck und friert nicht
  ein**: Sie ändert nur das Aussehen, nie eine Angabe. Backup packt `briefpapier/`, das Wiederherstellen nimmt nur Namen
  der eigenen Gestalt bis 10 MB, deren Inhalt zur Endung passt (`archivedDesignProblem`, sonst 400, nichts ersetzt).
  `GET /api/letter-design` nennt eine Datei, die im Ordner fehlt, als `null` und in `missing` (`presentDesign`, M2); die
  Seite druckt dann ohne sie. Die Seitenzahl einer PDF prüft nur die Oberfläche; der Server druckt ohnehin nur Seite 1. Eine Vorversion (#318) enthält nur die Datenbank; ein seither
  ersetztes Logo fehlt dann, die Antwort nennt es. Routen: `GET /api/letter-design` (`?property=`),
  `GET /api/letter-design/files/:name`, `PUT /api/letter-design`, `PUT /api/properties/:id/letter-design` (dazu `own`).
- **Druck nach DIN 5008** (#415): `sender.contact` (Kontakt für den Informationsblock), `premises` (Anschrift des
  Objekts, Wohnfläche der Wohnung, `null` ohne Fläche) und `labor35a` (je Position mit Lohnanteil Rechnungsbetrag und
  Lohnanteil der Rechnung) setzt `lettersOf` aus `units` und `costItems` der Route; sie frieren mit ein. Die Anschrift
  (`recipient`) nennt die Lage der Wohnung nicht mehr; eingefrorene behalten sie.
- **Vorgaben der Anpassung** (#947, [shared/adjustRules.ts](../../shared/adjustRules.ts), Schritt 0142): Erhöhungen und
  Senkungen vorschlagen (ja/nein), je eine Schwelle in Cent je Monat („mindestens“, genau an ihr wird vorgeschlagen) und der
  Schritt der Rundung (1, 5, 10, 20, 50 €). Tabellen `letter_adjust_rules` (eine Zeile) und `property_letter_adjust_rules`
  (je Objekt, fällt mit ihm), je Spalte `NULL` = Ebene darüber, Grenzen als CHECK wie in `parseAdjustRules`; ohne jede
  Angabe fällt die Zeile weg. `effectiveAdjustRules` (Objekt vor allen Objekten vor `DEFAULT_ADJUST_RULES`, die das
  Verhalten vor #947 ergeben) geht als `LetterSource.adjustRules` in `lettersOf`: Der Vorschlag ist **immer** auf den
  Schritt gerundet (`steppedSuggestion`, kaufmännisch vom schon auf Euro gerundeten Vorschlag aus; Durchsicht S2: nur wenn
  der gerundete über 0 und auf derselben Seite des „bisher“ im Monat vor der Anpassung liegt wie der Vorschlag, sonst der
  auf Euro gerundete; genau auf „bisher“ gerundet ist keine Änderung, `same` greift, Nachprüfung S-a; calc.ts und `suggestedMonthlyCents` bleiben, deshalb kein neues Feld am Statement und vat-neutral
  unverändert). **Gerundet wird nur die Summe** (Durchsicht K1, bleibt so): Bei zwei Staffeln bleibt der Teil für Heizung
  und Warmwasser (`suggestedHeatingMonthlyCents`), die übrigen Nebenkosten nehmen die Differenz auf.
  Schwelle und Richtung (`withheldBy` gegen das „bisher“ des Briefs, nur wenn `differs`; gemessen wird der gerundete
  Vorschlag, also der Betrag, den der Brief ankündigte) gelten **nur für die Vorgabe**: Hat der Mieter eine eigene Wahl
  (`tenancy_letter_adjustments`), gilt sie. **Übernommene Stufe** (Durchsicht M1): Trägt die Staffel eine übernommene
  Stufe noch (`takenStageHolds`), baut `lettersOf` den Brief zu ihrem Monat ohne Schwelle und Richtung (`make(from,
  false)`); sonst fiele nach dem Wiederöffnen eine Anpassung stumm weg, die das Mietkonto längst fordert. Hält die Vorgabe
  zurück, trägt der Brief `mode: 'none'` ohne Betrag und `adjustment.withheld` (Grund, gerundeter Vorschlag, „bisher“,
  Schwelle; additiv, friert mit ein, gelesen von `frozenOverviewOf`): Seitenfenster (`withheldText`), Tabelle der Seite
  Abrechnung (`withheldLetterNote`) und „Ergebnis je Mieter“ (`OverviewSettledRow.withheld`, `withheldNote`, auch in der
  Datei) nennen so die Entscheidung des Servers (Durchsicht K2, S1). Der Verlauf nennt eine Anfrage nur mit Vorgaben
  „Vorgaben zur Anpassung der Vorauszahlung geändert“ (`routeSentence`, K4). Nichts davon friert gesondert ein: Das Anschreiben friert mit dem Abschluss ein wie bisher,
  spätere Vorgaben ändern es nicht. `GET /api/letter-texts` nennt `adjustRules` (`installation`, `property`, `effective`);
  beide `PUT` nehmen `adjustRules` (Teilangabe, `null` nimmt weg) im selben Vorgang wie die Texte, Ungültiges ist 400
  vor jedem Schreiben. Das Fenster des Mieters zeigt den gerundeten Vorschlag und, wenn die Vorgabe zurückhält, warum
  (`withheldText`). § 560 Abs. 4 BGB „kann“: ein Recht, keine Pflicht (Lexikon „Vorauszahlung“).
- Routen: `GET`/`PUT /api/letter-texts` (Installation, `adjustDefault`, `printLetter`, `adjustRules`), `PUT /api/properties/:id/letter-texts` (dazu `printLetter`, `null` = Vorgabe, `adjustRules`),
  `GET …/letters` und `PUT …/letters/:tenancyId` unter `/api/settlement/:period` und
  `/api/heating-settlement/:plant/:period`.

- **Monat der Anpassung und Übernahme in die Staffel** (#317, [prepaymentSteps.ts](prepaymentSteps.ts)): Das
  Anschreiben nennt den Monat (`{AnpassungAb}`, `StatementLetter.adjustment.from`); ohne eigene Angabe des Mieters
  (`tenancy_letter_adjustments.from_month`, Schritte 0073/0074) ist es der übernächste nach dem Tag des Briefs
  (`adjustFromFor`, `LetterSource.asOf` = `today()`, mit dem Abschluss eingefroren), **nie im abgerechneten Zeitraum**
  (dann der erste Monat danach); eine eigene Angabe im Zeitraum lehnt `PUT …/letters/:tenancyId` mit 400 ab. Das ist eine vorsichtige
  Vorgabe; § 560 Abs. 4 BGB nennt keine Frist (AG Mannheim, 8 C 552/06, Rn. 29: nächster Fälligkeitstermin).
  `POST …/prepayment-steps/plan` (unter `/api/settlement/:period` und `/api/heating-settlement/:plant/:period`) liest
  nur die abgeschlossene Abrechnung (sonst 409): je Mieter Betrag und Monat aus dem eingefrorenen Anschreiben (vor
  #317 ohne Monat: übernächster nach Versand bzw. Abschluss), Staffel (`heatingPrepayments` bei Weg d), Stand, Stufen
  ab dem Monat, Sätze zu Versand und Zugang, Fehler der Abrechnung (`blockingErrors` der eingefrorenen Hinweise),
  dazu eine Marke. `POST …/prepayment-steps` schreibt nur mit dieser Marke (sonst 409 mit neuem Plan), über
  `patchTenancyIn` (Verschmelzung und Wächter wie `PUT /api/tenancies/:id`) in einer Transaktion; eine Stufe desselben
  Monats wird ersetzt, spätere bleiben. Ein geänderter Monat im abgerechneten Zeitraum ist eine 400; steht er so im
  Schreiben, ist die Zeile gesperrt (`fixMonth`) und wird nie geschrieben. `earlier` nennt Stufen zwischen Zeitraumende
  und Monat. Gesperrt: Mietverhältnis
  endet vorher, oder eine Gesamtabrechnung neben einer eigenen Heizstaffel, deren Schreiben die Teile nicht nennt (der Betrag
  gilt beiden; nicht geraten). Nennt es sie (#704, `adjustment.heatingCents`, docs/heizung.md „Anpassung je Teil“), schreibt
  die Übernahme beide Staffeln in einem Vorgang je Mietverhältnis (`PrepaymentStepItem.heating`). Deckt die zweite
  Vorauszahlung laut dem eingefrorenen Stand auch Wasser/Abwasser (#712, `adjustment.coversWater` oder
  `secondPrepaymentCoversWater` der Aufstellung, gelesen in `frozenStepLetters`), trägt der Plan es am zweiten Teil
  (`heating.coversWater`), und Sperre und Oberfläche nennen ihn über `secondPrepaymentLabel` (shared/heatingModel.ts;
  Regeln in docs/heizung.md „Was die zweite Vorauszahlung deckt“).
  Rückfragen formuliert die Oberfläche (client/src/prepaymentSteps.ts) mit gelesenen Fundstellen: BGH VIII ZR 246/11
  (Leitsatz), VIII ZR 271/10 (Leitsatz 2), AG Köln 203 C 73/23 (Rn. 27).
- **Export als Daten** (#415 Teil 3, [settlementExport.ts](settlementExport.ts)): `GET /api/settlement/:period/export?format=json|csv`
  (`?property=` und Zeitraum wie die Abrechnung). Eine Stelle baut die Form; bei Abschluss gilt nur der eingefrorene
  Stand plus Rahmen (`frozenExportable`, nichts wird neu gerechnet; fehlen Pflichtfelder: 409). JSON: `format:
  'mietfuchs-abrechnung'`, `version: 2` (#316: je Mieter `charge` über `chargeOf` und `invoice`, je Zeile `inputVatCents`; `balanceCents = prepaymentCents − charge.costsCents`), Beträge in Cent, je Mieter alle gedruckten Angaben (auch `prepaymentNote`,
  `heatingOnly`, `recommendedDeadline`, gewählte `adjustment`), je Zeile `kind`, dazu `heating` (die Blöcke wie die
  API sie liefert) und `draft`/`errors` bei einer offenen Abrechnung mit Fehlern (`blockingErrors`). CSV: Zeilen und
  Summen (bei `isVatInvoice` dazu Netto, Steuer je Satz, steuerfrei, brutto und die Vorauszahlungen netto und Steuer), die Art einer Sonderzeile statt „Position“, der Kopf „Gesamtkosten bzw. Anteil an der Gemeinschaft“ wie auf
  der Seite, vorweg eine Hinweiszeile bei Entwurf und eine, dass die Angaben der Heizkostenabrechnung nur im JSON
  stehen; Helfer aus taxReceipts.ts (BOM, Semikolon, deutsche Euro, Apostroph vor = + - @, auch nach Leerraum).
  Nur Zahlen und Namen wie auf der Abrechnung, keine Anschrift, Bank oder Anschreibentexte. Nicht für die
  Heizkostenabrechnung nach Weg d. Ändert sich die Form nach der Veröffentlichung, `version` anheben.

## Zahlungs-QR-Code (#624)

Entwurf: [docs/superpowers/specs/2026-11-09-zahlungs-qr-design.md](../../docs/superpowers/specs/2026-11-09-zahlungs-qr-design.md).

- **Inhalt** in [shared/epcQr.ts](../../shared/epcQr.ts) nach EPC069-12 v3.0: Fassung 002 (ohne BIC), UTF-8, höchstens
  331 Byte (erst der Zweck, dann der Name gekürzt), kein Trenner nach dem letzten belegten Element. **Nur IBANs aus dem
  EWR** (`EEA_COUNTRIES`), denn das Modell kennt keine BIC. `epcText` bildet auf den SEPA-Zeichensatz mit Umlauten ab
  (Striche zu `-`, Anführungszeichen zu `'`, é zu e, Rest fällt weg); Sonderzeichen dort nur als `\u`-Escape
  (Wächter Geviertstrich und Anrede).
- **Verwendungszweck = Baustein `paymentPurpose`** des Anschreibens, Vorgabe `{Name}, {Wohnung}, {Abrechnung}` (Name
  vorn, gekürzt wird hinten). Dieselben Ebenen und dasselbe Einfrieren wie jeder Baustein, aber **kein Absatz**:
  `chooseLetterBlocks`/`statementBlocks` nehmen ihn nie auf. Die Liste der Bausteine steht dreimal (shared/letter.ts,
  `LetterBlock` in shared/types.ts, schema.ts mit CHECK in drei Tabellen, Schritt 0094, 0107 für `creditMovedOut`, zuletzt 0141 für `backPaymentDebit`).
- **Schalter `settings.printPaymentQr`** (Spalte `print_payment_qr`, ohne Angabe aus) ist nur Druck wie die Fußzeile;
  `PUT /api/settings` lehnt eine Angabe außer ja/nein mit 400 ab.
- **IBAN und Empfänger kommen aus dem Anschreiben** (`values.IBAN`, `values.Vermieter`, über `effectiveLandlord`, die
  Angabe am Objekt geht vor), der Betrag aus der Aufstellung; abgeschlossen also eingefroren. Ein vor #624 eingefrorenes
  Anschreiben (ohne `paymentPurpose`) bekommt keinen Code. Entschieden und gezeichnet wird im Client
  (client/src/paymentQr.ts, components/PaymentQr.tsx).
- **Der Code hängt am Satz zur Nachzahlung**: Ist der Baustein `backPayment` geleert, entfällt der Code mit ihm. Warum
  bei einer Nachzahlung kein Code entsteht (vor #624 abgeschlossen, Satz geleert, kein Vermieter oder keine IBAN aus dem
  EWR), sagt das Druckfenster je gewähltem Mieter (`paymentQrReason`), immer aus dem Anschreiben, nie aus den
  Einstellungen von heute.

## Kaution (#228)

Entwurf: [docs/superpowers/specs/2026-11-12-kaution-design.md](../../docs/superpowers/specs/2026-11-12-kaution-design.md).
Gebaut in zwei Teilen: Buchungen und Stand; Verrechnung als gebundene Zahlung, Umbuchen, Aufstellung zum Auszug,
Cockpit und Hinweis der Steuer.

- **Kautionsbuchungen** stehen in `deposit_entries`, nie in `payments`: Die Kaution ist keine Einnahme, und Mietkonto
  und Steuer lesen die Tabelle nicht (api-kaution.test.ts hält `rentLedger` und `taxReport` vor und nach vier Buchungen
  ohne Verrechnung mit Miete gleich). Vier Arten, jede bewegt Geld, der Betrag ist immer größer 0: `received`, `interest` erhöhen, `applied`,
  `refunded` mindern. `purpose` genau bei `applied`.
- **Der Stand wird nie gespeichert**: `depositState` in [shared/deposit.ts](../../shared/deposit.ts), für Server und
  Oberfläche. Ohne Buchung gilt der gespeicherte `depositStatus` (`derived: false`); er wird nie überschrieben und gilt
  wieder, wenn alle Buchungen gelöscht sind. Die Oberfläche schreibt „abgerechnet“ statt „zurückgezahlt“, wenn etwas
  verrechnet wurde; einen gespeicherten Wert dafür gibt es nicht.
- **Nie negativ**: [db/deposits.ts](db/deposits.ts) rechnet `depositProblem` über die Buchungen des Mietverhältnisses
  nach der gedachten Änderung, auch beim Ändern und Löschen (400 mit Tag und Betrag). Geordnet nach Datum, am selben
  Tag nach Einfügung.
- **Gebundene Zahlung**: `applied` mit `rent` oder `settlement` legt in derselben Transaktion eine Zahlung an (Notiz
  „Aus der Kaution verrechnet“) und merkt sie in `payment_id`. Mietkonto und Steuer zählen sie über den Weg der
  Zahlungen, keine eigene Regel: Ein Rückstand aus dem Vorjahr landet so bei „Mieten für frühere Jahre“, die
  Nachzahlung bei den Zahlungen aus der Abrechnung. Betrag, Datum, Art und Mietverhältnis der Zahlung ändert nur die
  Buchung (`guardPayment` → `BoundPaymentError`, 409); `replaceBoundPaymentIn` zieht sie nach; `updateDepositEntry`
  leert dabei jede Bestimmung, die zur neuen Art nicht passt (Monat, Abrechnung, Forderung). Wechselt der Zweck
  weg von Miete/Abrechnung, wird der Verweis erst geleert und dann die Zahlung gelöscht (sonst nähme der Fremdschlüssel
  die Buchung mit). `GET /api/payments` kennzeichnet sie mit `fromDeposit` (`PaymentListItem`, keine Spalte); das
  Mietkonto sperrt dann Art und zeigt den Vermerk.
- **Umbuchen** (`POST /api/deposit-entries/from-payment/:paymentId`): aus einer Mietzahlung über 0, die nicht gebunden
  ist, wird ein Eingang; `possibleDeposits` der Steuer trägt dafür `paymentId`. Gebundene Zahlungen nimmt
  `withoutBoundDeposits` in der Route `/api/taxreport/:year` heraus (calc.ts kennt die Buchungen nicht).
- **Der Einbehalt beim Auszug ist keine Buchung**: `tenancies.deposit_hold_cents`/`deposit_hold_note` (Betrag nur mit
  Grund, `DepositHoldError`). Die Aufstellung zum Auszug (client/src/depositSettlement.ts) zieht ihn vom Stand ab,
  höchstens bis 0. `GET /api/deposit-entries/statements` liefert je Mietverhältnis die letzte abgeschlossene Abrechnung
  (aus dem eingefrorenen Stand) mit dem offenen Rest aus den offenen Posten (`openCents`, #791, mit `withLaterPrepayments`
  wie Mietkonto und Cockpit, also auch mit gewechseltem Vorzeichen) und die Zeiträume seiner Wohnzeit ohne Abschluss, deren Frist noch läuft; getrennt
  abgerechnete Heizperioden einer Anlage, die die Wohnung versorgt (Weg d), als `lastHeating` und „Heizkosten …“.
  Dazu `openRentCents` aus dem Mietkonto des laufenden Jahres (Endsaldo zum 31.12. als Schuld, auch noch nicht Fälliges,
  ohne offene Vorauszahlungen, die eine erteilte Abrechnung schon im Saldo führt, `inStatement`): Das
  Seitenfenster fragt nach, bevor eine Verrechnung mit Miete darüber hinausgeht.
- **Gedruckt ist die Aufstellung ein Brief** (client/src/depositLetter.ts, components/DepositLetter.tsx): `LetterHead`
  mit Absender (`effectiveLandlord`), Anschrift (`recipientLines`), Ort und Datum, Betreff mit Wohnung und Objekt, die
  Aufstellung, ein Satz zum Ergebnis, Gruß, Unterschrift; Logo und Briefpapier wie beim Schreiben der Mieterhöhung.
  **Fester Text, nichts eingefroren, keine Bausteine in der Datenbank**; er nennt keine Norm, keine Frist und kein
  „ich/wir“. Bleibt etwas auszuzahlen, fragt er nach dem Konto oder nennt die letzten vier Stellen von `Tenancy.iban` (nie die ganze); eine Nachforderung kennt die
  Aufstellung nicht (nie unter 0), deshalb steht das Konto des Vermieters nicht darauf. Ohne Namen des Vermieters warnt
  das Fenster (`depositSenderMissing`), gedruckt wird trotzdem.
- **Im Anschreiben der Abrechnung** (#897 Punkt 2, #903, shared/letter.ts): `{BankverbindungMieter}` im Guthaben nach dem
  Auszug nennt mit gültiger `Tenancy.iban` (`checkIban`, ebenso der Brief zur Kaution) deren letzte vier Stellen im
  Wortlaut des Briefs zur Kaution, sonst wortgleich die Bitte von vorher. Der Platzhalter setzt einen Satz nach „;“ fort
  und beginnt klein (so seine Beschriftung). `{Kaution}` (Guthaben nach dem Auszug, Nachzahlung, Ausgeglichen) ist „Über Ihre Kaution wird
  gesondert abgerechnet.“, nur wenn `endedBy` gilt und `depositOpenOf` (Stand laut Buchungen bis zum Tag des Briefs über
  0, ohne Buchungen der gespeicherte Stand `erhalten`/`teilweise`, nicht `pledged`/`guarantee`, nicht bei
  `depositMayPassToAcquirer` am Objekt, denn dann kann die Kaution auf den Erwerber übergegangen sein, § 566a BGB; ohne
  übergebene Buchungen nie). Kein Satz zu
  Verrechnung oder Einbehalt: Ob die Kaution die Nachforderung sichert, hängt an der Sicherungsabrede und gilt nicht für
  preisgebundenen Wohnraum (BGH VIII ZR 71/05, gelesen am 13.12.2026). Beide Werte stehen in `values` nur, wo sie vom
  Druck ohne Angabe abweichen (`storedValues`; die Golden-Stände vergleichen `values`), Vorschauen füllen über
  `withLaterFields`. `openLetters` liest alle Buchungen je Aufruf frisch; auf das Objekt eingegrenzt wäre es nicht
  billiger (`listDepositEntries` liest ebenfalls alle und filtert).
- **Freigabe bei Sparbuch und Bürgschaft** (#899): `depositReleaseForm` (shared/deposit.ts) gilt nur bei `pledged` und
  `guarantee` und ab dem Mietende; dann druckt das Fenster „Kaution führen“ auch ohne Buchung ein Schreiben an den Mieter
  (client/src/depositRelease.ts, fester Text wie der Brief zur Kaution, nichts eingefroren, keine neue Spalte). Mit
  `depositHoldCents` gibt es das Sparbuch nur über den Einbehalt hinaus frei bzw. begrenzt die Bürgschaft auf ihn, Titel
  aus `depositReleaseTitle`. `POST /api/tenancies/:id/deposit-release` (409 bei anderer Form oder vor dem Ende) legt den
  Eintrag „von Mietfuchs“ an (`fileGenerated`, Art `schreiben`, Ziel `kaution`), Verlauf „Schreiben zur Freigabe der
  Kaution vermerkt“. Gelesen am 13.12.2026: §§ 1255 Abs. 1, 1273 Abs. 2, 1274 Abs. 1, 1280, 371 BGB im Wortlaut; BGH VII
  ZR 502/99 Rn. 16 und 22 (Rückgabe an die Bürgin, Bürgschaft am Bau); LG Berlin 20 O 613/97 (Mietbürgschaft, §§ 371,
  572 a. F.); BGH VIII ZR 71/05 Leitsatz und Gründe in der Wiedergabe des Berliner Mietervereins (Kaution in Geld).
  Das Cockpit erinnert bei diesen Formen nicht.
- **Cockpit und Steuer**: „Kaution abrechnen“ in „Demnächst fällig“ (#190) je Mietverhältnis mit erreichtem Ende,
  Buchungen und Stand über 0 (`depositsAfterMoveOut` in shared/deposit.ts), ohne Frist; der Sprung öffnet das
  Seitenfenster (`{ kind: 'deposit' }` in client/src/focus.ts). Die Steuer nennt,
  was mit Schaden oder Sonstigem verrechnet wurde, nur mit Betrag.
- **Routen** `GET/POST /api/deposit-entries`, `PUT/DELETE /api/deposit-entries/:id`; das Objekt ergibt sich aus dem
  Mietverhältnis, eine Buchung wechselt es nicht. `insertDepositEntries` schreibt mehrere in einer Transaktion mit
  einem Satz im Verlauf (für den Kontoauszug, #188).
- **Höchstgrenze**: `depositLimit` mit `bgb.deposit-max-months` aus dem Register; `null` bei teilweise inklusiver Miete
  und ohne Kaltmiete am Beginn. Ein Stellplatz als eigener Posten (#829) zählt mit seiner Miete am Beginn zur
  Monatsmiete, wie in `possibleDeposits` (Ableitung: ein Mietverhältnis, im Lexikon so bezeichnet). Nur ein Hinweis am Feld (`depositLimitHint` in client/src/tenancyModel.ts), gespeichert
  wird trotzdem.
- **Recht**: gelesen ist nur § 551 Abs. 1 bis 4 BGB (12.11.2026). BGH VIII ZR 71/05 und die Anleitung zur Anlage V
  zur verrechneten Kaution ließen sich am 12.11.2026 nicht abrufen (BGH 403, ELSTER nur die Hülle). Deshalb kein
  Lexikon „Einbehalt“, kein Vorschlag und keine Frist für den Einbehalt, und die mit der Kaution verrechnete
  Nachzahlung steht in der Zeile der Abrechnung.

## Ratenvereinbarung (#988)

Entwurf mit Rechtslage und Quellen: docs/superpowers/specs/2026-12-18-ratenzahlung-design.md. Schritt 1: Nachzahlung
aus einer Abrechnung (`subject 'settlement'`, `designation` wie `payments.designated_settlement`) oder Mietrückstand
bestimmter Monate (`'arrears'`, `months` mit dem beim Anlegen offenen Betrag). Kaution in Raten, sonstige Beträge und
„Demnächst fällig“ sind Schritt 2.

- **Prüfen und Schreiben** in [db/installments.ts](db/installments.ts) (`mergeInstallmentPlan`, `InstallmentError`
  400/404/409): Summe der Raten = Betrag, Raten aufsteigend, nicht vor dem Tag der Vereinbarung; eine Nachzahlung und
  ein Monat gehören höchstens einer Vereinbarung (409); beim Anlegen höchstens, was `/options` als offen nennt
  (Nachzahlung: offene Posten; Monat: `rentStatement` heute, dieselbe Zahl wie die Zahlungserinnerung). Ein `PUT` ändert
  Tag, Raten (gleiche Summe), Verfallklausel und Notiz, nie Gegenstand, Betrag oder Monate.
- **Stand** ([installments.ts](installments.ts), rein): `planStatus` verteilt das Gezahlte der Reihe nach auf die Raten;
  überfällig ab dem Tag nach der Fälligkeit, ohne Bankgeschäftstage. Gezahlt heißt vereinbart minus noch offen (`paidOf`,
  `openLimitOf`: bei der Nachzahlung das Offene des Postens, beim Rückstand je Monat höchstens der vereinbarte Betrag aus
  `rentOpenByMonth`). Raten gelten der Gesamtsumme, keinem Monat: Eine Zahlung mit Bestimmung auf einen vereinbarten
  Monat, auch die gebundene Buchung einer Aufrechnung im Anschreiben (#1013), zählt als Rate. Die Verfallklausel nennt nur
  `lapsedOn`; Mietfuchs stellt den Rest nie von selbst fällig. Die Ansicht trägt beim Rückstand `openMonths` (je Monat
  das Offene, wie `openLimitOf` es summiert). Den Vorschlag für „Zahlung erfassen“ (#1094, Durchsicht M1) rechnet
  **nur auf Anfrage** `GET /api/installment-plans/:id/rates/:index/proposal?today=` (`rateProposalOf`; nicht in der Liste,
  denn jede Probe rechnet das Mietkonto neu: zwei Vereinbarungen 250 ms statt 1,8 s; 404 ohne Rate, 409 nicht fällig
  oder bezahlt). `today` ist der Tag des Browsers (dort entscheidet die Oberfläche „fällig“), angenommen nur bis einen Tag
  neben `today()` des Servers, sonst 400; damit sagt der Server kurz nach Mitternacht nicht „nichts zu zahlen“, wo die
  Oberfläche schon fällig zeigt. Gerechnet wird mit dem ganzen Objekt (der Beginn der Erfassung hängt an den Zahlungen
  aller Mieter, `recordingStart` in rentAllocation.ts; eingegrenzt fielen ältere Monate heraus, Integrationsdurchsicht
  M1), die Mietzahlungen von heute, **nachgerechnet statt nachgebaut** (`rentOpenByMonth` mit den zusätzlichen
  Zahlungen, Kennungen `vorschlag-0000` …, damit ihre Folge in der Tilgung auch ab zehn hält): je Monat der Vereinbarung eine Zahlung bis zu
  seinem Offenen, dann der Rest ohne Monat, jede nur, wenn das Gezahlte der Vereinbarung um genau die Summe steigt und
  kein Monat außerhalb sich ändert; sonst ein leerer Vorschlag (von Hand zuordnen). `designatedComponent` bleibt der
  Aufrechnung vorbehalten (calc.ts liest es als deren Kennzeichen), deshalb schlägt der Server nie „nur Kaltmiete“ vor.
  Tests mit den gebuchten Vorschlägen in api-ratenzahlung.test.ts.
- **Stundung in der Tilgung** (`deferredRent` am Mietverhältnis, gesetzt in `snapshotFor` über `withDeferred`, nur mit
  Vereinbarung über einen Rückstand): Eine Zahlung ohne Bestimmung ab dem Tag der Vereinbarung tilgt von einem Monat der
  Vereinbarung nur die bis zu ihrem Monat fälligen Raten (§ 366 Abs. 2 BGB: die fällige zuerst); die übrigen kommen nach
  ihrem Ratenmonat vor dessen Miete, nach dem Auszug vor „ohne Forderung“. Zahlungen davor und Zahlungen mit Monat
  tilgen wie bisher. Ohne Vereinbarung ist `deferredRent` nicht gesetzt und jede Zahlung tilgt wie vorher
  (invariant-ratenzahlung.test.ts gegen dieselbe Tilgung ohne Vereinbarung).
- **Rückstand** (`tenancyAccount`): Mit Stichtag zählt vom Monat nur, was über den noch nicht überfälligen Raten liegt;
  der Rest steht als `RentMonth.deferredCents`, Status `notDue`, wenn alles Offene gestundet ist. Ohne Stichtag (Steuer)
  wie bisher. Offene Posten tragen `installmentPlanId` und `installmentOverdueCents` (`withInstallments` in
  `claimsViewOf`); die Zahlungserinnerung zum Posten fordert nur Überfälliges.
- **Aufrechnung im Anschreiben** (#1013): `baseRentArrears` nimmt von einem Monat der Vereinbarung höchstens seinen
  Rückstand (Teil überfälliger Raten); Gestundetes ist nicht fällig und nicht aufrechenbar (§ 387 BGB).
- **Steuer**: keine eigene Regel, Zufluss am Tag der Zahlung.
- Tests: installments.test.ts, rentAllocation-stundung.test.ts, calc-ratenzahlung.test.ts, api-ratenzahlung.test.ts,
  invariant-ratenzahlung.test.ts.

## Ausstattung (#801)

Entwurf: Abschnitte 5, 9 und 10 von docs/superpowers/specs/2026-12-04-wartung-design.md (PR 3 Ausstattung, PR 4 Prüfungen
und Termine, PR 5 Arbeiten und Kosten je Wohnung). Regeln, die Server und Oberfläche teilen (Arten, Ort je Art, Fragen je Art, Teildatum), in
[shared/equipment.ts](../../shared/equipment.ts); Zeilen und Prüfungen in [db/equipment.ts](db/equipment.ts); Oberfläche
client/src/equipmentForm.ts, pages/Wartung.tsx, components/EquipmentDrawer.tsx, RenewEquipmentDrawer.tsx,
SmokeAlarmsDrawer.tsx, RentEquipmentSection.tsx.

- **Tabelle `equipment`** (Schritt 0118), je Gerät Objekt und wahlweise Wohnung: Arten mit Ort `unit` verlangen eine
  Wohnung, Arten mit Ort `property` lehnen sie ab. `installedOn` ist ein Teildatum (`JJJJ`, `JJJJ-MM` oder Tag).
  `ownership` (gekauft, gemietet, vom Mieter) mit `tenantTenancyId` und `tenantReimbursed` nur bei `tenant`.
- **Routen**: `GET/POST /api/equipment`, `PUT/DELETE /api/equipment/:id` (PUT mit `ifUnchanged`, darf die Wohnung
  wechseln), `POST /api/equipment/:id/renew` (legt das neue Gerät mit `replacesId` an, setzt beim alten `removedOn` auf
  den Vortag; 409, wenn schon ausgebaut oder ersetzt), `POST /api/equipment/smoke-alarms` (eine Zeile je Wohnung mit
  Anzahl, in einem Schritt). Beide `POST` nehmen `lastDone` (je Pflicht ein Tag, `{ 'heating.maintenance':
  '2026-10-01' }`, Praxisrunde A): vor dem Anlegen geprüft (`lastDoneOfBody`; eine Pflicht, die die Art nicht hat, oder
  ein Tag in der Zukunft ist 400 und legt nichts an), danach im selben Vorgang als `equipment_duty_settings.lastDoneOn`
  eingetragen (`recordLastDone`), nur für die genannten Pflichten. `PUT` übergeht das Feld.
- **Verlauf, Rückgängig, Backup**: Journal und Rücksprung kennen die Tabelle; sie wandert mit Backup und Vorversion. Eine
  Wohnung mit Ausstattung lässt sich nicht in ein anderes Objekt verschieben (Wächter im Repository).
- **Mieterhöhung**: kein eigener Weg. Vom Mieter Eingebautes ohne Erstattung schlägt das Fenster als Merkmal mit
  `byTenant` vor (`RentIncreaseRequest.features`, Register `bgb.tenant-fixtures-excluded`, BGH VIII ZR 52/18).
- **Prüfungen** (PR 4, Entwurf 5, 9.1, 9.2; [duties.ts](duties.ts), [db/dutySettings.ts](db/dutySettings.ts),
  [db/customReminders.ts](db/customReminders.ts), shared/dutySettings.ts, shared/reminders.ts): `GET /api/duties?property=`
  rechnet je Gerät `dutiesOf` (shared/maintenance) mit Wohnung, Bezeichnung und Fundstelle (`DutyListItem`, mit
  `lastDoneMissing`, wenn der Termin aus keiner eingetragenen Prüfung folgt, auch keiner anderen wie der Hauptprüfung
  bei der Zwischenprüfung des Aufzugs; `today` geht hinein: eine Erstmessung nach einem
  Einbau vor mehr als `FIRST_PROBABLY_DONE` gilt als vermutlich erledigt, Auslegung, denn das Register kennt für sie
  keine Rechtsfolge), dazu je Zähler
  mit Eichjahr die Eichfrist (`meterDutyId`, nur gerechnet, nie gespeichert, Entwurf E14; gepflegt auf der Seite Zähler).
  **Gespeichert wird nur die Abweichung** je Gerät und Pflicht (`equipment_duty_settings`, Schritt 0119, E3, E18, E25):
  letzte Prüfung, eigener Abstand, Termin laut Bescheid, Grund für „fällt nicht an“, beim Aufzug der Fälligkeitsmonat
  (`DUTY_KEYS_WITH_DUE_MONTH`, § 14 Abs. 5 BetrSichV), bei der Heizungsprüfung der Optimierungsbedarf (legt die Folgepflicht
  an). `PUT /api/equipment/:id/duties/:dutyKey` ersetzt die ganze Zeile (ohne jede Angabe fällt sie weg); den eigenen
  Abstand prüft die Route an `dutiesOf` selbst: frei bei einer Empfehlung und einer Pflicht ohne festen Abstand, bei einer
  gesetzlichen Frist nur kürzer (400), sonst keiner; keinen bei der Zwischenprüfung des Aufzugs und beim Kehren
  (`OWN_INTERVAL_REFUSED` mit Grund). Ein Termin laut Bescheid nach dem spätesten Tag einer gesetzlichen Frist ist eine
  400, außer der Feuerstättenbescheid legt ihn fest (`DUTY_KEYS_DATED_BY_NOTICE`). Fenster und PUT tragen `ifUnchanged`
  (409 bei anderem Stand), ebenso „Erledigt“ eines eigenen Termins. **Eigene Termine** (`custom_reminders`): Objekt, Wohnung oder Gerät, oder ohne Objekt für alle
  (`allProperties` nur beim Anlegen, ein Wechsel wird abgelehnt), Wiederholung in Monaten auf den Ankertag
  (`nextReminderDue`: ein kürzerer Monat nimmt seinen letzten Tag, danach zurück zum Ankertag); `POST …/:id/done` rückt
  weiter oder schließt einen einmaligen Termin. Routen `GET/POST /api/custom-reminders`, `PUT/DELETE …/:id`. Journal,
  Rücksprung und Backup kennen beide Tabellen. Tests: api-pruefungen.test.ts, pruefungen.test.ts.
- **Schlüssel nach Anzahl der Geräte** (PR 6, Entwurf 7; `devices` in calc.ts, Regeln in shared/deviceKey.ts, Formular
  client/src/deviceKeyForm.ts): `CostItem.deviceKind` (Art, nur `DEVICE_KEY_KINDS`: Arten mit Ort Wohnung, nie „Sonstiges“)
  und `keyAgreedTenancyIds` (Mietverhältnisse, deren Vertrag die Verteilung vorsieht). **Gezählt** wird
  `countsForDeviceKey`: an einer Wohnung, nicht vom Mieter eingebaut (BGH VIII ZR 315/09 Rn. 12, Auslegung; vom Vermieter erstattet zählt es, VIII ZR 52/18, E23, Durchsicht K2), nicht in
  seiner Zuständigkeit, Anzahl über 0; Geräte am Haus nie (E7, Hinweis `devices.common`). **Zeitanteilig in Gerätetagen**:
  `deviceSpan` (Einbau ab dem Ersten des Jahres bzw. Monats, Ausbau bis zu dessen Letztem); Schnitte aus Nutzungswechseln
  (`segmentsOf`) und aus jeder Änderung der Zahl; das Gewicht einer Einheit sind ihre Gerätetage (Zahl am ersten Tag des
  Abschnitts mal seine Tage), der Nenner die Gerätetage aller Einheiten im Abschnitt gleicher Basis (`pools` in
  `segmented`, ohne Nutzungswechsel der ganze Zeitraum). Eine Zeit ohne Geräte trägt nichts und ist kein Leerstand
  (Durchsicht M1); hat ein ganzer Abschnitt gleicher Basis keine Gerätetage, während andere welche haben, geht sein Teil
  mit eigenem Grund `noDevices` an den Vermieter (`gaps` aus `segmented`), mit Warnung `devices.gap` (Zeitraum, Betrag); Leerstand sind die Gerätetage leerer Wohnungen, Eigennutzung `selfUse`, Zimmer nur mit dem Anteil der
  Wohnung. Rechenweg und `basisText`: „3 von 12 Rauchwarnmeldern [Zeitraum] (1.095 von 4.380 Gerätetagen)“, Bezeichnung
  `keyLabelOf` („Anzahl der Geräte (Rauchwarnmelder)“). **Hinweise**: `devices.none` (Fehler, keine Geräte der Art in der
  Basis, Position bleibt beim Vermieter), `devices.date-imprecise` (nur ein Jahr als Datum im Zeitraum, oder Ausbau und Einbau in derselben Wohnung im selben Monat nur mit Monat, K1),
  `devices.key-unconfirmed` (Warnung je Mietverhältnis ohne Vereinbarung: § 556a Abs. 1 Satz 1 BGB, Kürzungsbetrag =
  gerundete Differenz der rohen Anteile nach Geräten und nach Fläche über `keyRaws('area')`, höchstens der Anteil, 0 bei
  gleichen Verhältnissen; bei `etw` § 556a Abs. 3 BGB ohne Betrag, bei Gutschriften ohne Betrag). Sind alle
  Rauchwarnmelder der Basis gemietet, kommt `cost.smoke-detector-unclear` (Miete nicht umlagefähig, BGH VIII ZR 379/20;
  Wartung schon, BGH VIII ZR 117/21). **Abgelehnt** (400, `guardDeviceKey` im Repository): Heizkosten, nicht Umlagefähiges
  und Rücklage, Einzelbeträge und „laut Gemeinschaftsabrechnung“, fehlende oder unbekannte Art; ein fremdes Mietverhältnis
  in der Vereinbarung ist `CrossPropertyError`, und eine Vereinbarung hält Mietverhältnis und Wohnung im Objekt (`guardTenancyMove`, `guardUnit`, `crossPropertyViolations`, Löschfrage `unitDependents`; Durchsicht S1). Ein Wechsel des Schlüssels leert Art und Vereinbarung; ein Teilrumpf ohne
  die Felder lässt sie stehen. Die KI schlägt den Schlüssel nie vor; ein gemerkter Schlüssel nach Geräten bringt in der
  Belegbuchung seine Art mit (`readAllocation`, `lineDraft`). In der Steuer wie `units` (`KEYS_NOT_AREA`, `BUILDING_KEYS`: mit Einheit außerhalb nach der Fläche des Gebäudes, sonst laut Abrechnung mit Vergleich nach Fläche; Durchsicht S2); Mietkonto und Kaution unberührt. Tests:
  calc-geraete.test.ts (mit Invarianten), api-geraeteschluessel.test.ts, Zufallsbestände in calc.test.ts und
  calc-verteilbasis.test.ts. **`null` ist keine Angabe**: Das Formular schickt Einzelbeträge und Gemeinschaftsabrechnung als
  `null` (`CostItemBody`); ein Wächter, der nur `!== undefined` prüft, lehnt jedes Speichern aus dem Formular ab. Die Rümpfe der
  Formulare dieses Vorhabens (Kosten, Mietverhältnis, Ausstattung, Prüfungen, Arbeiten, Schäden) schickt
  client/src/formBodies.server.test.ts aus den Body-Buildern des Clients an einen echten Server.
- **Arbeiten** (PR 5, Entwurf 6; [db/works.ts](db/works.ts), shared/works.ts, Tabellen in db/CLAUDE.md): erledigte
  Prüfung, Wartung, Reparatur, Erneuerung, Einbau oder Sonstiges am Haus, an einer Wohnung oder an einem Gerät (das Gerät
  bestimmt die Wohnung), mit Tag (nicht in der Zukunft), Ausführendem, „durch die Gemeinschaft“, Beschreibung und Notiz.
  **Geld steht nie an der Arbeit** (E4): Sie verknüpft bestehende Kostenpositionen desselben Objekts
  (`work_cost_items`); gebucht wird weiter nur über Kosten und Belege, nie ein zweites Mal. Ein „Kosten buchen mit
  Aufteilen“ aus der Arbeit (Entwurf 6.3) gibt es nicht. Routen `GET/POST /api/works`, `PUT/DELETE /api/works/:id` (PUT
  mit `ifUnchanged`, in `RECORD_ROUTES`). **Prüfpflicht**: `dutyKey` nur bei Prüfung oder Wartung an einem Gerät, nur
  eine Pflicht seiner Art (`kindSpec`), oder am Haus bzw. an einer Wohnung mit `dutyEquipmentIds` („Erledigt die Prüfung
  für:“, Praxisrunde A, Tabelle `work_equipment` in db/CLAUDE.md): Geräte einer Art des Objekts, deren Art die Pflicht
  kennt; so erledigt eine Wartung durch eine Firma die Pflicht aller Melder auf einmal. „Einstellen → Zuletzt erledigt
  am“ bleibt je Gerät für den Altbestand; der Weg für viele Geräte ist die Arbeit (ein Eintrag mit Ausführendem,
  Dokumenten und Kosten statt vieler gleicher Angaben); `workDoneOf` liefert je Gerät und Pflicht die Tage, `mergeDone` (duties.ts)
  nimmt den späteren aus Einstellung und Arbeit, am selben Tag die Einstellung samt Fälligkeitsmonat. Gelöscht gilt
  wieder die vorige Angabe. Löschen einer Arbeit leert den Verweis ihrer Dokumente. Eine Wohnung mit Arbeiten lässt sich
  nicht in ein anderes Objekt verschieben (`guardUnit`), gelöscht fallen ihre Arbeiten mit (die Rückfrage nennt sie,
  `unitDependents.works`); ein Objekt mit Arbeiten lässt sich nicht löschen (`propertyContents`). Tests: api-arbeiten.test.ts.
- **Dokumente am Gerät und an der Arbeit** (PR 5, E27): `POST /api/documents` nimmt `equipmentId` oder `workId`
  (`resolveSubject`: die Arbeit bestimmt Gerät und Wohnung, das Gerät die Wohnung; zusammen mit einem Mietverhältnis
  400), der Bezug in Worten nennt Gerät bzw. Art und Tag der Arbeit. `GET /api/documents` filtert mit `equipment=` und
  `work=`. Die Oberfläche bietet es an jeder Gerätezeile und Prüfung („Dokument anlegen“).
- **Kosten je Wohnung** (PR 5, Entwurf 6.5, E11, E19; [costsByUnit.ts](costsByUnit.ts)):
  `GET /api/costs-by-unit?year=&property=` und mit `format=csv` die Datei „Kosten je Wohnung JJJJ.csv“ (Kopfzeile in
  der Kompatibilitätszusage, docs/daten-backup.md). **Keine eigene Regel**: Betrag und Jahr je Position aus
  `taxReportOf` (Jahr der Zahlung, `amountCents` vor Eigennutzung und § 82b EStDV), ohne Zuführung zur
  Erhaltungsrücklage und ohne abgeleitete Zeilen. Zugeordnet wird einer Wohnung nur, was allein sie betrifft
  (`taxUnits` genau eine, Direktzuordnung, genau ein Teilnehmer), sonst „Ganzes Haus“; nie nach Fläche. Spalte
  „Erhaltung und Reparatur“ sind `MAINTENANCE_CATEGORIES`, alles andere Betriebskosten (auch Grundsteuer und
  Versicherung). Invariante über zufällige Bestände: costs-by-unit.test.ts.
- **Instandhaltung je Objekt** (#1110, [maintenanceHistory.ts](maintenanceHistory.ts), Typen in shared/maintenanceHistory.ts):
  `GET /api/maintenance-history?property=` und mit `format=csv` die Datei „Instandhaltung <Objekt>.csv“ (Kopfzeile in der
  Zusage, docs/daten-backup.md). **Keine zweite Rechnung**: je Kalenderjahr `taxReportOf` und daraus `costsByUnit` wie
  oben, davon nur die Erhaltung (`maintenance`); Beträge nur aus Kostenpositionen, die Arbeiten schlüsseln über ihre
  Verknüpfung auf (eine Position mit mehreren Arbeiten einmal, Gruppe je Einheit und Satz von Arbeiten). Arbeiten der
  Arten Wartung, Reparatur, Erneuerung, Einbau ohne Betrag stehen im Jahr ihres Tags mit Grund (`noCostItem`, `running`
  nur Betriebskosten verknüpft, `otherYear`). Abgleich je Jahr aus denselben Zeilen des Berichts: Betrag − privat −
  unentgeltlich − in Folgejahre verteilt + aus Vorjahren (§ 82b EStDV) = Werbungskosten der Erhaltung; Jahr der Zahlung und
  Betrag sind in beiden gleich, andere Gründe gibt es nicht. Jahre ab der ersten Erhaltungsposition oder Arbeit (ab 1950)
  bis zum laufenden, höchstens 30 (`cappedFrom`), führende leere fallen weg; ein Bericht mit Fehler steht als Satz. Mittel
  über die letzten fünf Kalenderjahre vor dem laufenden (ab dem ersten gezeigten, höchstens bis `archivedOn`), ein Jahr mit
  Fehler darin zählt nicht (`skipped`), je Einheit und gesamt, je m² über die heutige Fläche der Zeile (Wohnung mit Zimmern
  ohne deren Fläche, Haus alle Wohnungen; Einheiten haben kein Datum). Führende Jahre bleiben ab einem Anteil verteilter
  Erhaltung aus Vorjahren. **Verwaltung**: „Nicht umlagefähig“ hat kein Merkmal, das Verwaltung und Zinsen von Erhaltung
  trennt (eine Kostenart, eine Gruppe der Anlage V, Arbeiten freiwillig); gezählt wird alles, das Mittel heißt Obergrenze. Ein Objekt je Anfrage; gelesen in der Schlange, gerechnet danach (wie #1100). Tests:
  maintenance-history.test.ts, api-instandhaltung.test.ts (gleich `GET /api/costs-by-unit` und `GET /api/taxreport/:year`).
- **Schäden** (PR 7, Entwurf 8; [db/damages.ts](db/damages.ts), shared/damages.ts, Tabelle in db/CLAUDE.md): am Haus, an
  einer Wohnung oder an einem Gerät (das Gerät bestimmt die Wohnung), wahlweise mit Mietverhältnis als Verursacher (an
  einer Wohnung nur eines ihrer, am Haus und an Geräten des Hauses jedes des Objekts; es verlegt den Ort nie); bemerkt
  am (Pflicht, nicht in der Zukunft), gemeldet von, Titel, Beschreibung, Ursache (`unknown` als Vorgabe, `wear`, `tenant`,
  `thirdParty`, `chance`), Versicherung (leer oder `none`, `claimed`, `paid`, `refused`), Stand (`open`,
  `commissioned`, `done` mit Tag). Routen `GET/POST /api/damages`, `PUT/DELETE /api/damages/:id` (PUT mit
  `ifUnchanged`, in `RECORD_ROUTES`). **Kein Geld am Schaden** (E4, E30): Kosten sind die Positionen der Arbeiten mit
  `damageId` (Arbeit und Schaden im selben Objekt), eine Erstattung der Versicherung eine Gutschrift auf der Seite
  Kosten, verknüpft mit der Arbeit. **Kaution** nur als Sprung mit Satz in der Oberfläche (Ursache Mieter und
  Mietverhältnis); gebucht wird in der Kaution wie bisher. Dokumente nehmen `damageId` (Bezug in Worten „Schaden: …“,
  Filter `damage=`). Löschen eines Schadens leert die Verweise von Arbeiten und Dokumenten; eine Wohnung mit Schäden
  lässt sich nicht verschieben, gelöscht fallen sie mit (`unitDependents.damages`); ein Objekt mit Schäden lässt sich
  nicht löschen. Abrechnung, Mietkonto und die Zahlen der Steuer lesen nichts davon. Tests: api-schaeden.test.ts.
- **Meldungen** (#893, Entwurf docs/superpowers/specs/2026-12-19-meldungen-design.md): ein Schaden mit `kind:
  'request'` (fehlt `kind` im Rumpf, bleibt die gespeicherte Art; neu ohne ist es ein Schaden). Eine Meldung hat
  Ursache `unknown` und keine Versicherung (400 sonst, auch beim Wechsel der Art), Sätze nennen „Meldung“, ebenso der
  Bezug der Dokumente („Meldung …“, folgt einem Wechsel der Art) und der Titel im Verlauf (`renamedSubject` in
  journal.ts). Stand `declined` („abgelehnt oder zurückgezogen“) gilt wie `done` als abgeschlossen (`isDamageClosed`),
  ohne Tag, und nur bei der Meldung (400 bei neuem Schaden, beim Wechsel zum Schaden und beim Setzen an einem Schaden;
  ein Schaden aus älteren Daten behält ihn, die Oberfläche zeigt ihn dann als gesperrte Wahl). **Erledigt über die Arbeit**: `damageDone: true` an `POST/PUT /api/works` (nur `true`/`false`, sonst 400)
  setzt den verknüpften Eintrag auf `done` mit dem Tag der Arbeit, solange er offen oder beauftragt ist; ein Tag vor
  „bemerkt am“ ist 400, und zwar vor jedem Schreiben (`requireDamageDone`, writeData rollt nicht zurück). Ein späterer
  Wechsel des Tags der Arbeit zieht nicht nach, Löschen der Arbeit öffnet nicht wieder. In „Demnächst fällig“ eine
  Sammelzeile `requestsOpen` (Zahl, Tag der ältesten, `date` heute), nicht in der Kalenderdatei. Tests:
  api-meldungen.test.ts.

## Dokumente (#802, #192)

Entwurf: Abschnitt 11 von docs/superpowers/specs/2026-12-04-wartung-design.md. Regeln, die Server und Oberfläche teilen
(Arten, Grenzen, Sperre, Beschriftungen), in [shared/documents.ts](../../shared/documents.ts); Dateien in
[documents.ts](documents.ts), Zeilen in [db/documents.ts](db/documents.ts), Sperre in [retention.ts](retention.ts),
Steuer-ZIP in [taxDocuments.ts](taxDocuments.ts); Oberfläche client/src/documentForm.ts, pages/Unterlagen.tsx,
components/TenancyFileDrawer.tsx (Akte).

- **Tabelle `documents`** (Schritt 0117), Bezug Objekt, Wohnung oder Mietverhältnis mit dem Bezug in Worten
  (`subjectLabel`, ohne Mieternamen, beim Ablegen gesetzt, `resolveSubject`). Ein Dokument ist **nie ein Beleg**: keine
  Verbindung zu `uploads`, Kosten oder Auswertungen. Die Arten der Umsatzsteuer (`rechnung`, `e-rechnung`,
  `dauerrechnung`) stehen in der Liste, angenommen werden in 0.22 nur `OFFERED_DOCUMENT_KINDS`.
- **Datei** in `dokumente/` unter einem Namen, den der Server vergibt (`documentFileName`: 16 Hex der Kennung, dann der
  bereinigte Name), bis 25 MB, keine Datei mit Skript (`refusesDocumentType`). Ausgeliefert nur, was eine Zeile nennt,
  PDF und Bilder zum Ansehen, sonst als Download, immer `nosniff` und `sandbox`. Eine Notiz hat keine Datei (`text`
  bis 4.000 Zeichen).
- **Routen** `GET /api/documents?property=&tenancy=&unit=` (mit `unit` auch die Dokumente seiner Mietverhältnisse),
  `POST /api/documents` (Formular mit `file` oder JSON für eine Notiz), `PUT`/`DELETE /api/documents/:id` (in
  `RECORD_ROUTES`), `GET /api/documents/:id/file`. Löschen legt die Datei in den Papierkorb (`dokumente`); bei weicher
  Aufbewahrung (`retain_until`) verlangt es `?confirm=1`.
- **Harte Sperre** (`locked_until` ≥ heute, § 14b UStG; in 0.22 setzt sie nur ein Test): Löschen und Ändern lehnt die
  Route ab (nur der Bezug darf sich ändern), der Rücksprung stellt gesperrte Zeilen danach wieder her (`keepLocked` in
  `applyRange`), Einspielen (Backup, Sicherung, Umzug) übernimmt sie aus dem bisherigen Stand. Lässt sich der eingespielte Stand erst beim nächsten Start öffnen, liegen die gesperrten Zeilen bis dahin in
  `gesperrt-vor-restore.json` im Datenordner, und der Start übernimmt sie (`keepLockedPending`). Die Umsatzsteuer (#316)
  setzt sie über `retentionLock`.
- **Wohnung verschieben** nimmt ihre Dokumente und die ihrer Mietverhältnisse mit (`moveDocumentsWithUnit`);
  `crossPropertyViolations` prüft `documentViolations`. Ein Objekt mit Dokumenten lässt sich nicht löschen
  (`propertyContents`); eine gelöschte Wohnung legt sie in einen Ordner „(gelöscht)“ (unten, „Unterlagen“).
- **Steuer-ZIP** (`planTaxDocuments`): `00 Dauerunterlagen` (mit „gilt dauerhaft“ und `validIn` im Jahr: Vertragsarten
  jedes Mietverhältnisses, das im Jahr besteht, außer dem Mietvertrag erst ab ihrem Datum, übrige dauerhafte ab Datum
  bis „gültig bis“), übrige mit Datum im Jahr
  nach Art (`kindFolder`: Bescheide, Rechnungen, Abrechnungen, Verträge, Fotos und Nachweise, Weitere Dokumente),
  Dokumente ohne Objekt in jedem Objekt desselben Vermieters (`takesUnassignedDocuments`) unter `Ohne Objekt/`, Bezug
  „Ohne Objekt (gilt für alle Objekte)“, und `Dokumente.csv` (mit Nummer und Dauerunterlage);
  `documents=0` lässt alles weg. Namen nach Entwurf 7.2 (`exportFileName`). Ordnernamen und Spalten sind vor 1.0
  festgelegt (#447).
- **Unterlagen** (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, PR 1):
  - **Belegnummer** (`serial`, 7.1): je Installation fortlaufend für Dokumente und verknüpfte Belege (`nextSerial`,
    `numberLinkedUploads`, db/serials.ts), nie neu vergeben, auch nicht nach Rücksprung; `formatSerial` vierstellig.
  - **Gilt dauerhaft** (`permanent`, `validUntil`, 6): vorbelegt nach Art (`defaultPermanent`), `validIn` sagt, ob ein
    Dokument in einem Jahr gilt. `POST` und `PUT /api/documents` nehmen beide (PR 2; `permanentOf`, `validUntilOf`):
    „Gilt bis“ nur an einem dauerhaften Dokument und nicht vor seinem Datum (400), ohne „dauerhaft“ wird es geleert.
    Beide sind auch unter der Sperre änderbar und stehen im Verlauf („Gilt dauerhaft“, „Gilt bis“).
  - **Eigene Ordner** (5.1, db/folders.ts): `GET/POST /api/document-folders`, `PUT/DELETE /api/document-folders/:id`,
    `PUT /api/documents/:id/place`, `PUT /api/uploads/:file/place` (Beleg in einen Ordner des Objekts seiner Position,
    die Position ändert sich nie). Ein Ordner liegt an genau einem Platz, ein Unterordner an dem seines Ordners, ein
    Dokument darin hat dessen Bezug (`bindingOf`). Ändert ein Verschieben den Bezug, 409 mit `subjectChange: { from, to }`,
    mit `?confirm=1` ausgeführt; an Gerät, Schaden oder Arbeit gebundene Dokumente nur in Ordner desselben Platzes (400).
    Löschen eines Ordners schiebt Inhalt und Unterordner eine Ebene hoch. `reconcileFolders` nach jedem Schreibvorgang
    (open.ts) heilt, was andere Wege ändern; `folderViolations` prüft beim Wiederherstellen.
  - **Löschen von Mietverhältnis und Wohnung** (5.1a): `DELETE /api/tenancies/:id` und `/api/units/:id` nehmen
    `documents: 'keep' | 'delete'` (Rumpf oder Adresse, Voreinstellung `keep`). `keep`: eigener Ordner
    „Mietverhältnis ab TT.MM.JJJJ (gelöscht)“ an der Wohnung bzw. „<Wohnung> (gelöscht)“ unter Haus allgemein mit den
    Ordnern der Mietverhältnisse darin; `delete` löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung, ihre
    Dateien gehen in den Papierkorb. Im selben Vorgang wie das Löschen (`removeEntity` mit `before`), der Rücksprung
    stellt alles her. `GET /api/tenancies/:id/dependents` und `unitDependents` nennen `documentsKeptAnyway`.
  - **Baum** (shared/archiveTree.ts, `buildArchiveTree`): abgeleitet, nie gespeichert (5.1, 5.1a, 5.2, 14.6, 15).
    Schaden und Arbeit stehen auch ohne Datei im Baum (#892); ein Schaden mit `tenancyId` steht zusätzlich als Verweis
    unter „Schäden“ (eine Meldung, #893: unter „Meldungen“, am Gerät mit „Meldung:“ davor; die Gruppe erscheint nur mit
    Inhalt, Kennungen `requests:<Platz>` und `requests:tenancy:<Mietverhältnis>`) im Ordner des Mietverhältnisses (Kennungen `ref:<Mietverhältnis>:<Kennung>`, `refOf` aufs Original,
    kein Platz in `slots`); `planArchiveZip` nimmt einen Verweis nur, wenn sein Original nicht im selben Zweig steht.
    **Forderungen** (#1083): Gruppe `claims:tenancy:<Mietverhältnis>` (Art `claims`, „Forderungen“) im Ordner des
    Mietverhältnisses nach „Schäden“ und „Meldungen“, nur mit Forderung; sie trägt `claims` (die `TenantClaimView` des
    Mietverhältnisses, die jüngste zuerst), ist kein Platz, hat keine Einträge und steht nicht im ZIP. `archiveInputOf`
    liefert `claims` über alle Objekte aus `tenantClaimsView` (`archiveClaimsOf`, gemerkt am Bestand, nur Objekte mit
    Kleinreparatur, gespeicherter Forderung oder Zahlung darauf). Test: archiveTree.test.ts, api-forderungen.test.ts.
    `GET /api/archive` liefert seine Angaben über alle Objekte in einem Abruf (`archiveInputOf`, dieselben wie das ZIP);
    die Seite „Unterlagen“ baut daraus den Baum. `POST /api/documents` nimmt `folderId` (Ordner bestimmt Objekt und
    Platz, ein Ordner ganz oben das erste Objekt; unbekannt 404). `PUT /api/documents/:id/place` ohne Ordner mit
    `equipmentId`/`damageId`/`workId` holt ein gebundenes Dokument an seinen Platz zurück.
  - **Beleg wird Dokument** (PR 3, Entwurf 8, 14.5): `POST /api/uploads/:file/as-document` nimmt den Rumpf von
    `POST /api/documents` ohne Datei (ohne Objekt gilt das des Belegs). In einem Vorgang: Datei nach `dokumente/` kopiert,
    Zeile mit Nummer (`insertDocument`), Zeile und Auswertung des Belegs vergessen; danach die alte Datei in den Papierkorb
    (scheitert das, gleicht `reconcileFiles` ab). Ein Beleg an einer Position bleibt Rechnung (409, `invoiceFilesInUse`),
    ein abgelehnter Versuch verbraucht keine Nummer, ein zweiter Aufruf ist 404. Test: api-eingang-dokument.test.ts.
  - **Einträge „von Mietfuchs“** (PR 3, Entwurf 14.2, `fileGenerated` in db/documents.ts): Abrechnung abschließen
    (Objekt und Weg d, `fileGeneratedSettlements` in index.ts) legt je Mieter der Abrechnung im selben Vorgang ein Dokument
    `abrechnung` „Betriebskostenabrechnung <Zeitraum>“ (bis #1081 „Nebenkostenabrechnung“, frühere Einträge behalten es; den Wortlaut beim Nachdruck abgeschlossener Abrechnungen entscheidet `printedLegacyWording` in shared/letter.ts nach der Version des Abschlusses, und `BETRIEBSKOSTEN_SINCE` dort muss zur Nummer des Release passen, das die Umstellung bringt) bzw. „Heizkostenabrechnung …“ an, datiert auf den Versand, sonst heute;
    das Vermerken einer Mieterhöhung als versendet eines der Art `schreiben` („Mieterhöhungsverlangen ab MM/JJJJ“, bei
    Indexmiete „Mieterhöhung (Indexmiete) …“). Ohne Datei, mit Nummer, immer im Steuer-ZIP (als Zeile in `Dokumente.csv`,
    als Datei erst mit PDF), `generated_ref` = Art, Kennung des Schritts, Zeitpunkt, nach `#` das Ziel der Druckansicht
    (`nk=<Zeitraum>`, bei Weg d `heizung=<Anlage>|<Heizperiode>|<Zeitraum, in dem sie endet>`; ältere ohne Zusatz zeigen
    den Zeitraum der Seitenleiste); jeder Schritt hat eine neue Kennung, eine Sperre gegen doppelte Einträge gibt es
    nicht. Vorschau, Druck, Versanddatum nachtragen und Wiederöffnen legen nichts an, ein neuer Abschluss eine neue Fassung. Eine
    Kautionsabrechnung hat keinen solchen Schritt und erzeugt nichts; das Schreiben zur Freigabe der Kaution (#899) legt
    „Als versendet markieren“ als `schreiben` mit Ziel `#kaution` ab (Fenster „Kaution führen“). `GET /api/documents/:id/file` sagt ohne PDF in einem
    Satz, dass die Druckansicht ihn zeigt; `POST /api/documents/:id/attach-pdf` (Formular `file`, nur PDF, nur an einen
    Eintrag ohne Datei, sonst 409; mit `?property=` geprüft wie PUT, die Vorschaltung `RECORD_ROUTES` deckt die Adresse ab) legt die gedruckte Fassung dazu. Test: api-erzeugte-unterlagen.test.ts.
  - **Objekte archivieren** (PR 3, Entwurf 15, shared/archive.ts, [db/archive.ts](db/archive.ts)): `PUT
    /api/properties/:id/archive` (PUT statt PATCH, weil Verlauf und Wächter nur POST, PUT und DELETE kennen) mit
    `archivedOn`, `reason`, `saleContractOn` (nur bei „verkauft“), `archivedOn: null` stellt wieder her und leert alle
    drei; `PUT /api/properties/:id` ändert sie nie. `GET /api/properties/:id/archive-check` (nur lesend): Zeiträume
    ohne versandte Abrechnung, die bis zum Übergang endeten (BGH VIII ZR 168/03; `archivedOn` ist der letzte Tag des
    Veräußerers; vor dem Archivieren `?archivedOn=` aus dem Fenster, sonst heute; aus `upcomingOf`), Kaution je Mietverhältnis mit Bestand (am Übergang laufend: übergeben
    an den Erwerber; vorher beendet, `endedOn`: rechnet der Veräußerer selbst ab, BGH VIII ZR 219/06, Leitsatz a; Praxistest
    vor 0.22, vorher fehlte sie; **Grenze**: Auszug heißt hier Mietende, einen getrennten Auszugstag kennt Mietfuchs
    nicht, Durchsicht K1), Belege ohne Position, offene Posten, dazu (Integrationsdurchsicht 0.22, Geld) der Rückstand im Mietkonto zum Stichtag `cut`
    (Übergang, höchstens heute; der Satz nennt ihn und den Übergang; die Abrechnungsreife heute, `maturityAsOf`; gedeckt nur
    durch Zahlungen bis zum Stichtag, `paymentsUntil`, Durchsicht K4) je Mietverhältnis mit seinen offenen Monaten über alle
    Jahre (`rentArrearsUntil`, wie `currentArrearsOf`, Monate aus `rentStatement(...).open`), **nur wenn das Objekt das
    Mietkonto führt** (`recordingStart(...).fromPayment`, eine erfasste Mietzahlung; Hauswart-Verrechnung zählt nicht,
    Durchsicht #802), und bei `passesToAcquirer` (verkauft, übertragen samt Schenkung und Erbe; gespeichert, sonst
    `?reason=` aus dem Fenster) jedes Mietverhältnis ohne Ende bis zum Übergang (`tenancy`, mit `tenancyId` für
    „Mietverhältnis öffnen“; der Satz nennt die Übergabe der Kaution), jedes, das erst nach dem Übergang beginnt (`tenancy`
    mit eigenem Satz: gehört zum Erwerber, löschen, kein Auszug), und eine Vergütung für Hauswarttätigkeiten im Monat danach
    (`caretaker`, Betrag der Staffel). Der Satz zum Rückstand bindet an den Übergang (beim Kauf § 446 Satz 2 mit § 101 Nr. 2 BGB,
    zeitanteilig, sofern der Kaufvertrag nichts anderes regelt; bei einer Übertragung „in der Regel“ nach Vereinbarung) und
    nennt den Eigentumswechsel (Eintragung) getrennt (BGH); bei „selbst genutzt“ und „sonstiges“ ein neutraler Satz ohne
    Fundstelle. Wächter: archive.test.ts („kein Punkt nennt den Übergang als Wechsel“). **Wie die Sollstellung des Veräußerers
    endet** (Entscheidung): durch das Mietende, das der Vermieter selbst einträgt, nie durch den Schalter. Für den
    Veräußerer endet die Stellung als Vermieter mit dem Eigentumswechsel (§ 566 Abs. 1 BGB), im Verhältnis zum Erwerber
    gebühren die Nutzungen ab dem Übergang ihm (beim Kauf § 446 Satz 2 BGB, sofern der Kaufvertrag nichts anderes
    regelt). Das Mietende wirkt in Mietkonto (Soll und
    Hauswart-Verrechnung bis `end`, `caretakerOffsets`), Steuer (Soll, `costModels.tenancies`, damit keine Anlage V im
    Jahr danach ohne Einnahmen) und Abrechnung (Vermieteranteil danach) richtig. **Nicht von selbst gesetzt** (Weg b der
    Durchsicht, nicht a): Mietfuchs kennt kein Ende „Vermieterwechsel“, und ein Ende wirkt in Texten wie ein Auszug:
    `creditMovedOut` druckt „Da Ihr Mietverhältnis beendet ist“, die Kautionsaufstellung „Aufstellung zum Auszug … endete
    am“, die Seite Abrechnung warnt „Anschrift nach dem Auszug fehlt“. Die Kaution in „Demnächst fällig“ bleibt auch bei
    einem Ende am oder nach dem Übergang eines verkauften oder übertragenen Objekts stehen, mit Kennzeichen `acquirer`
    (`depositMayPassToAcquirer`) und dem Satz „abrechnen oder dem Erwerber übergeben“ (rechtliche Nachprüfung, M1): Ist
    der Mieter vor der Eintragung des Erwerbers ausgezogen, rechnet der Veräußerer ab (BGH VIII ZR 219/06, Leitsatz a),
    sonst geht sie über und er haftet weiter (§ 566a BGB). Den Tag der Eintragung kennt Mietfuchs nicht, auch nicht, ob ein
    Ende ein Auszug ist; der Übergang ist nicht der Eigentumswechsel, deshalb wird nichts unterdrückt. Ein Hinweis, keine Zahl. Der Satz der
    Rückfrage sagt das zum Guthaben; ein eigenes Ende mit Grund wäre ein neues Datenmodell (offen). Geprüft in
    api-archivieren.test.ts („Verkauft mit laufenden Mietverhältnissen“). **Harte Regel**: Abrechnung, Mietkonto, Steuer, Schnappschuss und Steuer-ZIP lesen die
    Spalten nie (archive-invariant.test.ts, 50 Bestände und Wächter am Quelltext); `upcomingDeadlines` lässt `duty`,
    `dutiesMissingDate`, `custom`, `calibration`, `rentStep`, `rentIncrease` nach dem Übergang weg (`endsWithTransfer`,
    auch in der Kalenderdatei), Fristen der Abrechnung, Einwendung, Kaution und Zustimmung bleiben, die Abrechnungsfrist nur für Zeiträume,
    die bis zum Übergang beginnen. Die Gesamtsicht der
    Steuer trägt `archivedOn` an der Zeile. `archivedOn` ist der Übergang von Nutzen und Lasten, nie der Wechsel des
    Vermieters (Grundbuch, § 566 Abs. 1, § 873 Abs. 1 BGB). Register `estg.private-sale-years`,
    `practice.private-sale-margin-months`. Tests: archive.test.ts, api-archivieren.test.ts.
  - **Sicht „Kann weg“** (PR 3, Entwurf 5.1a, Rechtsgrundlagen 5.2, `mayBeDiscardedFrom` in shared/discard.ts):
    `GET /api/archive/discardable` nennt je beendetem Mietverhältnis den Tag nach dem spätesten Fristende, nur wenn er
    erreicht ist: Ende + `bgb.return-claims-months`, 31.12. nach dem letzten Zugang einer Abrechnung und nach der
    Kautionsabrechnung + `bgb.regular-limitation-years`, 31.12. des letzten Jahres mit Einnahmen (frühestens des Auszugs; jede
    Verrechnung aus der Kaution zählt als Einnahme ihres Jahres, BFH IX R 48/96) + `ao.assessment-start-latest-years` +
    `ao.assessment-years`, und ein „Aufbewahren bis“ eines Dokuments im Ordner. Nie mit offenem Posten (Abrechnung oder Rückstand im
    Mietkonto), Kaution mit Stand über 0 oder ohne Buchung als „erhalten“, Dokument mit Sperre, einer berührten Periode mit
    Kosten oder Abschluss ohne Versanddatum oder noch laufend, ohne jede Abrechnung, oder wenn das Mietverhältnis beim
    Übergang eines verkauften oder übertragenen Objekts lief (`passesToAcquirer`; Eigennutzung und Sonstiges nicht). Die
    Oberfläche löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung, nie mit `confirm=1`. Getrennte Heizkostenabrechnungen (Weg d) zählen nicht. Löscht nichts.
    Tests: retention-discard.test.ts, api-kann-weg.test.ts.
  - **ZIP** ([archiveZip.ts](archiveZip.ts)): `GET /api/archive/zip?node=<Knoten>` (Ordner des Baums als Ordner) oder
    `?view=year:JJJJ|kind:<Art>|category:<Kostenart>` (nach Art gegliedert), mit `00 Inhaltsverzeichnis.csv`
    (`inventoryRows`); das Inhaltsverzeichnis als PDF folgt (pdf-lib ist nur im Client installiert).
  - Tests: api-ordner.test.ts, api-unterlagen-zip.test.ts, archiveTree.test.ts, exportNames.test.ts,
    documents-rules.test.ts, unterlagen-migration.test.ts, taxDocuments.test.ts.
- **Vorbelegte Art beim Ablegen** (`documentKindFor`, `withFile` in client/src/documentForm.ts): am Schaden „Foto“, an
  einer Prüfung oder an einer Arbeit „Prüfung“/„Wartung“ „Prüfnachweis“, in der Akte „Mietvertrag“ nur, solange keiner
  abgelegt ist; ein Bild wird „Foto“, solange die Art nicht selbst gewählt ist. Sonst bleibt die Art leer und ist Pflicht;
  „Belege für die Steuer“ folgt der Art (`inTaxZipByDefault`). Vorher stand immer „Mietvertrag“ mit Haken, und ein Foto
  des Schadens landete im Steuer-ZIP unter „Verträge“ (Praxisprüfung).
- **Mehrere Dateien auf einmal** (Praxisrunde B, client/src/documentBatch.ts): Die Route nimmt weiter eine Datei je
  Aufruf; das Fenster schickt je Datei einen Rumpf (`documentBatch`) der Reihe nach, sammelt die Fehler je Datei
  (`batchOutcomeText`) und lässt die gescheiterten ausgewählt. In einer gemischten Auswahl bleiben Bilder „Foto“, die
  gewählte Art gilt den übrigen; der Titel je Datei ist ihr Name. **Datum aus dem Kontext** (`contextDateOf`,
  `dateFromFileName`): Tag der Arbeit, „bemerkt am“ des Schadens, sonst ein eindeutiges Datum im Namen (ISO oder
  JJJJMMTT, nicht nach heute), sonst heute; ein selbst gesetztes Datum bleibt. Suche und Filter der Ablage stehen als
  reine Regel in client/src/documentFilter.ts (die Oberfläche der Seite wird neu besprochen).
- Tests: api-dokumente.test.ts, taxDocuments.test.ts, trash.test.ts, client documentForm.test.ts, documentBatch.test.ts,
  documentFilter.test.ts, components/DocumentDrawer.test.tsx, pages/Dokumente.test.tsx, pages/wartungSchaeden.test.tsx.

## Mieterhöhung (#191)

Entwurf [docs/superpowers/specs/2026-11-20-mieterhoehung-design.md](../../docs/superpowers/specs/2026-11-20-mieterhoehung-design.md),
Plan in vier gestapelten PRs ([docs/superpowers/plans/2026-11-20-mieterhoehung.md](../../docs/superpowers/plans/2026-11-20-mieterhoehung.md)).
Stand nach PR 4: Angaben (PR 1), Rechnung (PR 2), Schreiben und Übernahme in die Staffel (PR 3), Einträge in „Demnächst
fällig“ (PR 4, Abschnitt „Demnächst fällig“).

- **Die Kaltmiete-Staffel bleibt die einzige Quelle des Solls.** Jede Stufe trägt optional ihre Art
  (`RentEntry.reason`, `RentChangeReason`) und bei einer Indexmiete ihren Indexwert (`RentEntry.index`: Monat, Wert
  mit einer Nachkommastelle, Basisjahr). Fehlt die Art, gilt `agreement`: Sie zählt für Wartefrist und Sperrfrist und
  erhöht die Kappungsgrenze nicht, für jede unbekannte alte Stufe die sichere Seite. Mietkonto, Abrechnung und Steuer
  lesen nur `from` und `monthlyCents`.
- **Am Mietverhältnis** `rentKind` (`free`, `staggered`, `index`) und `rentIncreaseExcluded` (§ 557 Abs. 3 BGB); fehlend
  heißt nicht beantwortet, und die Rechnung (ab PR 2) sperrt dann (Entwurf R14). **Am Objekt** `rentCapReduced`
  (Kappungsgrenzen-Verordnung; `null` unbekannt, gerechnet wie „ja“). Getrennt von `tightMarket`.
- **Wächter** (`guardTenancy`): Indexwert und Art `index` nur bei `rentKind: 'index'`, Art `staggered` nur bei
  `'staggered'`; Indexwert über 0 mit höchstens einer Nachkommastelle, Basisjahr 1950 bis 2100 (`rentIndexOf`). Wer die
  Art der Miete wechselt, bekommt eine 400 mit Satz statt still angepasster Stufen. Dieselben Regeln prüft das Formular
  (client/src/rentKindForm.ts).
- **Register**: `bgb.rent-increase-wait-months`, `bgb.rent-increase-lock-months`, `bgb.rent-cap`,
  `bgb.rent-increase-consent`, `bgb.index-rent`, `bgb.staggered-rent` (Wortlaut am 20.11.2026 gelesen, `checked`),
  `practice.rent-increase-rounding` (abrunden auf den Cent, Auslegung) und `practice.vpi-series` (Tabelle 61111-0002,
  Basis 2020). Einen Postlauf trägt das Register nicht (kein belastbarer Beleg; offener Punkt im Entwurf).
  `bgb.tenant-fixtures-excluded` (#831, BGH VIII ZR 52/18, amtlicher Volltext gelesen, `checked`; Ausnahme nur die
  Erstattung durch den Vermieter, eine Vereinbarung für künftige Erhöhungen ist nach Rn. 21 bis 23 ohne Bedeutung, gegen
  VIII ZR 315/09 Rn. 13; abgefragt nur, wenn ein Merkmal vom Mieter geschaffen ist).
- **Lexikon**: `comparisonRent`, `rentCap` (wo die Länder ihre Verordnungen veröffentlichen, ohne Gemeindeliste),
  `indexRent`, `staggeredRent`, `rentIncreaseRequest`, `consentPeriod`; Beispiele in glossary-mieterhoehung.test.ts.
- **Rechnung** ([rentIncrease.ts](rentIncrease.ts), rein wie prepaymentSteps.ts): `planRentIncrease` für `comparison`
  (§ 558) und `index` (§ 557b), `staggeredOverview` (§ 557a), `nextRentEvents` für das Cockpit (PR 4: nächste Stufe mit Miete davor,
  Art und `last`, frühester Zugang auch bei offener Frage zum Ausschluss, Wirksamwerden bei Zugang ab heute). Zustand `possible`,
  `notYet` (Zugang oder Monat zu früh), `incomplete` (nur eine Angabe fehlt, `needs`; #793) oder `blocked` (Gesetz oder
  Bestand schließt aus; geht fehlenden Angaben vor), Gründe als ganze Sätze mit Norm. **Bezugstag** tagesgenau: letzte zählende Stufe (Erster ihres Monats), frühestens `Tenancy.start`;
  `modernization` zählt nicht, die erste Stufe immer. Warte- und Sperrfrist getrennt (`dayAfterMonths`, §§ 187 Abs. 2, 188
  Abs. 2, 3), frühester Zugang so, dass die Miete nach § 558b nicht vor dem Ende der Wartefrist geschuldet ist, **nie am
  Monatsersten**; Vorgabe des Zugangs ist heute. Kappungsgrenze aus der Miete am Stichtag bzw. bei Mietbeginn (nur wenn
  die Staffel im Monat des Mietbeginns beginnt), sonst `rentAtCapDate` verlangt; Modernisierung nach dem Monat der
  Ausgangsmiete kommt hinzu. Fristen nach § 558b mit `deadlineOnWorkday` nur für den Beginn der Klage (O2). Indexwerte
  nur aus der Reihe von `practice.vpi-series`, der neue Wert vor dem Zugangsmonat; nach einer Modernisierungsstufe
  gesperrt (nicht recherchiert). Exakt mit BigInt, `floor-cent`. Jede Zahl mit `law()` und Protokoll (`legalValues`).
- **Merkmale der Wohnung** (#831, `featuresOf` in rentIncrease.ts): `RentIncreaseRequest.features` (höchstens 20,
  Bezeichnung 1 bis 120 Zeichen, `amount` ganzzahlig ungleich 0 mit Vorzeichen: Hundertstel Prozent bis 100 % oder Cent
  je m²; nur bei `comparison`, sonst 400). Die eingegebene Vergleichsmiete ist der **Ausgangswert**; Prozent beziehen
  sich auf ihn und werden je Merkmal mit `floor-cent` gerundet (Zuschlag ab, Abschlag auf, beides zugunsten des
  Mieters), die Summe ist die Vergleichsmiete je m² (ganze Cent, damit die Formel im Schreiben aufgeht). `byTenant`
  zählt nie (`centsPerM2: null`), mit Satz und Registerwert. Ergibt die Summe 0 oder weniger, ist das eine fehlende
  Angabe (`incomplete`, `comparisonRent`). `RentComparisonDerivation` trägt `baseCentsPerM2` und `features` nur mit
  Merkmalen: **Ohne Merkmale ist der Plan byte-gleich wie vorher** (rent-increase-merkmale.test.ts), ebenso das
  Schreiben (`featureParagraph` in client/src/rentIncreaseLetter.ts gibt dann `null`). Mit gezählten Merkmalen belegt
  das Begründungsmittel im Schreiben den Ausgangswert, ein eigener Absatz danach die Herleitung; nur vom Mieter
  Geschaffenes ergibt einen Satz ohne Zu- und Abschläge. Die Merkmale stehen im Rumpf und frieren mit `basis.request`
  ein (keine Migration); der Versand rechnet mit ihnen neu. Kappungsgrenze und Fristen bleiben unberührt. § 558 Abs. 2
  Satz 1 BGB am 05.12.2026 gelesen.
- **Route** `POST /api/tenancies/:id/rent-increase/plan` (Eingaben im Rumpf, `rentIncreaseRequestOf` prüft sie, 400 mit
  Satz): rechnet über `readStock` mit `today()`, nur lesend (`readData`, kein Satz im Verlauf). Den Betriebskostenanteil
  einer Inklusivmiete schlägt sie nicht vor: Die Abrechnung führt den Inklusivanteil nur je Position und Objekt, nicht je
  Mietverhältnis. Tests: rent-increase.test.ts (Beispiele, Sperren, Invarianten), api-mieterhoehung.test.ts.
- **Vergleichswohnungen aus dem Bestand** (#793, [rentComparables.ts](rentComparables.ts)):
  `GET /api/tenancies/:id/rent-increase/comparables`, nur lesend, über alle Objekte (§ 558a Abs. 2 Nr. 4 BGB schließt den
  eigenen Bestand nicht aus). Angeboten wird je Wohnung das heute laufende Mietverhältnis (spätester Beginn) mit der
  Kaltmiete des laufenden Monats, nie die Wohnung des Mieters, Zimmer nur zu Zimmern, Wohnungen nur zu Wohnungen;
  `centsPerM2` abgerundet, `rentSince` der Monat der Stufe. Lage ist nur das Geschoss, ohne Geschoss der Name der Wohnung
  (der freie Name kann einen Mieter nennen). Keine Wohnungen und weder angeboten noch genannt: Objekte der Art `sonstiges`
  und Einheiten ohne Fläche, vermietet ohne Personen (wie `isGarageLike`). Gewerbe und preisgebundenen Wohnraum kennt das
  Modell nicht; das sagt der Hinweis im Fenster. Inklusivmiete (`costModel` oder `heatingModel`), fehlende Wohnfläche oder
  fehlende Kaltmiete stehen mit Grund unter `skipped`.
  #1041: Jede Wohnung trägt `equipment` (Vorschlag aus „Ausstattung & Wartung“, `comparableEquipmentText`: nur Geräte der
  Wohnung, heute eingebaut, nur wohnwertbildende Arten aus `COMPARABLE_EQUIPMENT_KINDS`, ohne vom Mieter auf eigene Kosten
  Eingebautes, höchstens 300 Zeichen)
  und `increaseOpen` (für die Wohnung selbst ist ein Verlangen offen). `GET /api/tenancies/:id/rent-increase/comparable-uses`
  (`comparableUses`, nur lesend) nennt die offenen Verlangen anderer Mietverhältnisse, deren `basis.letter.comparables` die
  Wohnung über `unitId` nennen (von Hand eingegebene erkennt Mietfuchs nicht). Rechtslage im Register
  `bgb.rent-comparables-equipment`: Ausstattung keine Pflichtangabe. `buildBasis` friert `prepayments.caretakerCents` ein
  (Vergütung als Hauswart im Monat des Wirksamwerdens, nur über 0) für die Aufschlüsselung (`letter.breakdown`); verrechnet
  wird dort höchstens der Monatsbetrag wie in `caretakerFeeInMonth`. Mit Pauschale friert es `prepayments.flatRateCovers`
  ein (`operating`, `heating`, `both`): Nur Grundlagen damit nennen bei gemischtem Modell jede Rate mit Namen, ältere
  drucken wortgleich wie vorher. Eine angekündigte Vorauszahlung trägt `coversHeating` (Durchsicht 2 zu #1041; aus
  `frozenWithoutHeating` des Abschlusses, dieselbe Regel wie `separate` in `stepInputOf`); nur mit Merkmal ändert sich der Satz.
  „Ohne Heizung“ gilt nur, wenn eine Anlage der Wohnung getrennt abrechnet (`otherPlantOnly` in prepaymentSteps.ts, eine
  Regel mit der Übernahme; `heatingSeparateAtOf` in index.ts). Die Ankündigung der getrennten Heizkostenabrechnung der
  Anlagen der Wohnung friert als `prepayments.announcedHeating` ein (`announcedHeatingPrepayment`, gemessen an der
  Heizstaffel), nur wenn eine Anlage der Wohnung im angekündigten Monat getrennt abrechnet. **Für den Heizteil gilt die
  jüngste Erklärung** (Durchsicht 5, `prepaymentAnnouncements`): die jüngste Heizkostenabrechnung (erst gewählt, dann
  geprüft; eine ältere rückt nie nach) oder die jüngste Betriebskostenabrechnung, wenn ihre Ankündigung die Heizung
  einschließt (`coveringSentAt`), nach `sentAt`. Ohne Monat (vor #317) ist ein Schreiben keine Ankündigung. Gilt die
  Ankündigung der Betriebskostenabrechnung übernimmt nur eine Stufe von `prepayments`, nie eine der Heizstaffel
  (Durchsicht 7: dorthin schreibt die Übernahme). Deckt der angekündigte Teil auch Wasser/Abwasser, trägt sie `coversWater` (#712).
  **Die Beträge der Aufschlüsselung sind die der Staffeln** im Monat des Wirksamwerdens (`operatingCents`, `heatingCents`,
  `flatRateCents` …, Durchsicht 6), in beiden Spalten dieselben; das Soll, das das Mietkonto führt. Die Ankündigungen
  ändern die Tabelle nie (das Nachspielen der Übernahme aus Durchsicht 5 überschrieb von Hand geänderte Staffeln und ist
  entfallen). **Übernommen** heißt, weil eine Übernahme kein Merkmal hinterlässt: eine Stufe höchstens zwei Monate vor
  oder nach dem angekündigten Monat, gleich welcher Betrag, in der Staffel, in die die Übernahme schreibt, und nicht die
  erste Stufe des Mietverhältnisses (Monat des Beginns; `announcedPrepayment`, Durchsicht 7); dann nennt das Schreiben
  keinen Betrag der Ankündigung. **Bekannte Grenzen**: Eine Übernahme, deren Monat mehr als zwei Monate verschoben wurde,
  gilt als nicht übernommen (der Satz nennt dann die Ankündigung neben der Tabelle); eine Stufe aus anderem Grund im
  Fenster gilt als Übernahme (der Satz schweigt zur Ankündigung). Führt eine Staffel zwischen dem Monat des Anlegens und
  dem Wirksamwerden eine Stufe, trägt die Grundlage `stepsUntilEffective`, und die Sätze sagen statt „bleibt unverändert“
  „ab {Monat} ändert dieses Schreiben nicht“ (Durchsicht 7, K3; ältere Grundlagen wortgleich). Sonst nennt der Satz über der Tabelle die Ankündigung, wenn sie bis zum Wirksamwerden gilt
  („… ist in dieser Übersicht noch nicht berücksichtigt“, `notInBreakdown` in client/src/rentIncreaseLetter.ts). Jeder
  Betrag eines Satzes „bleibt unverändert“ bzw. „ändert dieses Schreiben nicht“ steht so in der Tabelle. Invariante über
  von Hand bearbeitete Zufallsbestände mit eigenem Orakel: client/src/rentIncreaseLetter.schedule.test.ts; über die Route
  api-mieterhoehung-schreiben.test.ts („Ankündigung nur aus versandter Abrechnung“).
  Sortiert: dasselbe Objekt zuerst, dann nach Abstand der Fläche, dann `compareName`. Ob eine Wohnung vergleichbar ist
  (§ 558 Abs. 2 BGB), entscheidet der Vermieter; der Server prüft es nicht. Tests: rent-comparables.test.ts,
  api-mieterhoehung.test.ts.

- **Speichern** ([rentIncreaseSave.ts](rentIncreaseSave.ts), Zeilen in [db/rentIncreases.ts](db/rentIncreases.ts), PR 3):
  `POST /api/tenancies/:id/rent-increases` legt einen Entwurf an (Rumpf `request`, `letter`, `token`), `POST
  /api/rent-increases/:id/send` (`receivedOn`), `POST …/status` (`agreed`, `partial` mit `agreedCents`, `refused`,
  `withdrawn`, je mit `decidedOn`), `POST …/undo` (#764: einen Schritt zurück, `undoOf` in rentIncreaseSave.ts: versendet auf Entwurf, jede Antwort auf versendet; nimmt die Stufe der Staffel heraus, die der Schritt schrieb, nur wenn sie unverändert ist, sonst 409 mit Satz; zurückgenommen und Entwurf haben keinen Schritt davor; nie, wenn danach zwei Verlangen offen wären; Zahlungen und Abschlüsse bleiben), `DELETE /api/rent-increases/:id` (nur Entwurf), `GET /api/tenancies/:id/rent-increases`.
  Muster #317: **Marke** des gesehenen Stands (Plan samt Kennungen und Stand der Verlangen bzw. Zeile samt Kaltmiete-Staffel,
  `planToken`/`increaseToken`; die Plan-Route liefert sie mit), sonst 409 mit dem neuen Plan bzw. `increase`; Lesen und
  Schreiben in einem `writeData`, eine Transaktion, Stufe über `patchTenancyIn`, `RentIncreaseError` mit Satz. **Höchstens
  ein offenes Verlangen** je Mietverhältnis (Entwurf oder versandtes nach § 558). Entwurf nur aus einem Plan `possible` oder
  `notYet` (zu früh geht, der Zugang kommt beim Versand; `draftProblem` prüft eine Liste der erlaubten Zustände, #793). **Ohne Namen des Vermieters entsteht der Entwurf trotzdem**
  (`rentSenderWarning` in shared/rentIncreaseLetter.ts): § 558a Abs. 1 und § 557b Abs. 3 BGB verlangen Textform, § 126b
  BGB dafür die Nennung des Erklärenden; setzt der Vermieter Namen und Unterschrift von Hand auf den Ausdruck, ist er
  genannt, und Mietfuchs sieht das nicht. Deshalb wie bei „Absender fehlt“ der Abrechnung eine Warnung der Oberfläche
  (Fenster, Entwurf, Rückfrage vor dem Versand) und keine Sperre des Servers, auch nicht beim Versand. Nur die
  Bestätigung `allLandlordsNamed` ist ohne Namen und ohne Briefpapier nicht verlangt (`senderMissing` an
  `rentIncreaseLetterOf`; geprüft im Vorgang, wo der wirksame Name aus `effectiveLandlord` und das Briefpapier bekannt
  sind: eigene Gestaltung des Objekts vor der Installation, eine fehlende Datei zählt nicht); mit Namen oder Briefpapier
  bleibt sie Pflicht. **`basis`** friert ein: Eingaben der Rechnung und des
  Schreibens, Plan samt `legalValues`, Angabe zur Kappungsgrenzen-Verordnung mit Tag (S2), Absender, Empfänger und Anrede
  zum Zeitpunkt, Wohnung, Inklusivmiete, Vorauszahlungen im Monat des Wirksamwerdens; das Schreiben druckt nur daraus.
  **Versand** rechnet mit dem tatsächlichen Zugang neu (Monat und verlangte Miete bleiben die des Schreibens): nur bei
  `possible`, nicht in der Zukunft, und nur wenn Miete und Ende der Zustimmungsfrist gleich bleiben, sonst 400 mit Satz
  (neu anlegen, neu drucken); der neue Plan ersetzt den eingefrorenen. **Stufe**: Zustimmung (auch teilweise, Betrag über
  der bisherigen und höchstens der verlangten Miete; nach einer Ablehnung noch möglich; nicht, wenn das Mietverhältnis
  vor dem Wirksamwerden endet) schreibt `comparison`, der Versand
  einer Indexanpassung `index` mit dem neuen Indexwert; eine Stufe ab dem Monat oder später ist 409. **Zurückziehen** (`withdrawn`, Rechtsakt)
  nimmt die Stufe nur heraus, wenn sie unverändert dasteht und keine spätere Stufe auf ihr aufbaut (fehlt sie, bleibt
  die Staffel), sonst 409. Ein offenes Verlangen sperrt das Verschieben der Wohnung in ein anderes Objekt (`guardUnit`). **Schweigen ist
  keine Zustimmung** (S8): Nichts geschieht nach Fristablauf von selbst. Eingaben des Schreibens prüft
  shared/rentIncreaseLetter.ts für Server und Oberfläche (qualifizierter Mietspiegel Pflichtfrage, „weiß nicht“ sperrt;
  drei Vergleichswohnungen mit Anschrift und Lage; alle Vermieter und Mieter bestätigt). Register:
  `bgb.rent-survey-update-years` (§ 558d Abs. 2, nur Warnung zum Alter eines Mietspiegels). `refusals` im Plan: die Sätze,
  die `blocked`/`incomplete`/`notYet` begründen (Ablehnung beim Versand). Verlauf: je Route ein Satz, die Antwort mit eigenem
  (`retitleCurrentGroup`). Tests: api-mieterhoehung-schreiben.test.ts (auch Rücksprung und Backup), rent-increase-letter.test.ts.
- **Eigene Texte im Schreiben** (#793, [shared/rentLetterTexts.ts](../../shared/rentLetterTexts.ts),
  [db/rentLetterTexts.ts](db/rentLetterTexts.ts)): frei sind Betreff, Anrede, Einleitung (vor dem Verlangen), Schluss (nach
  dem Zusatzabsatz) und Gruß, mit Platzhaltern (`RENT_LETTER_FIELDS`: `{Art}`, `{Anrede}`, `{Mieter}`, `{Wohnung}`,
  `{Objekt}`, `{BisherigeMiete}`, `{NeueMiete}`, `{AbMonat}`, `{Vermieter}`, `{Datum}`); ein unbekannter Platzhalter oder
  eine einzelne Klammer ist eine Meldung am Feld (`texts.<Baustein>`). Fest bleibt alles, was das Verlangen trägt
  (Verlangen, Begründung, Herleitung, qualifizierter Mietspiegel, Kappungsgrenze, Fristen, Stellplatz, Vorauszahlungen,
  Zustimmungserklärung), auch Unterschrift und Zusatzabsatz (wörtlich, ohne Platzhalter, nur je Schreiben). Ebenen:
  Vorgabe (`DEFAULT_RENT_LETTER_TEXTS`, ergibt das Schreiben wie vor #793), Vorlage aller Objekte (`rent_letter_texts`,
  `GET`/`PUT /api/rent-letter-texts/:kind`), Objekt (`property_rent_letter_texts`,
  `PUT /api/properties/:id/rent-letter-texts/:kind`, `GET` mit `?property=`), Schreiben (`letter.texts`, nur eigene, ohne eigene fehlt das Feld). Im `PUT` heißt `null` „Zeile
  weg“, leer bei Betreff, Anrede und Gruß ebenso, leer bei Einleitung und Schluss „weglassen“. Die Vorlagen sind je Art
  getrennt (`:kind` = `comparison` oder `index`, sonst 404); `POST …/rent-increases` nimmt die der Art des Verlangens. Beim Anlegen friert
  `basis.texts` die zusammengeführten Texte mit Platzhaltern ein (`mergeRentLetterTexts`); eine spätere Änderung der
  Vorlage ändert ein angelegtes Schreiben nicht. Ohne `basis.texts` (vor #793) gelten die Vorgaben. Eingesetzt wird erst
  beim Drucken aus `basis` (`rentLetterValues` in client/src/rentIncreaseLetter.ts). Tests: rent-letter-texts.test.ts,
  api-mieterhoehung-schreiben.test.ts („#793 Eigene Texte“).

- **Übersicht der Mieterhöhungen** (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md,
  [rentIncreaseOverview.ts](rentIncreaseOverview.ts), `GET /api/rent-increase-overview?scope=property|all&comparison=`):
  **keine zweite Rechnung**. Je laufendem Mietverhältnis über Wohnraum `planEarliestRentIncrease` (rentIncrease.ts): der
  Plan zum heutigen Zugang, liegt der früheste danach, noch einmal zu ihm. Seit #1067 legt die Vergleichsmiete ohne
  gewählten Monat das Wirksamwerden hinter eine schon eingetragene Stufe (künftige Modernisierung; `monthAfterSteps` wie
  im Cockpit), im Fenster wie in der Übersicht; ein gewählter Monat davor sperrt weiter; ebenso die Indexmiete (Integrationsdurchsicht S1), deren Miete danach
  auf der Modernisierung beruht: Fenster und Übersicht sperren mit Satz, das Cockpit nennt dann keinen Termin. „Nicht über
  der bisherigen Miete“ (`notAbove`) nur, wenn der Höchstbetrag die einzige Sperre ist, sonst „ausgeschlossen“ mit dem
  ersten Grund; nie ein negativer Mehrbetrag. Die Übersicht nimmt die drei Bestätigungen an
  (`overviewRequest`), kennt sonst nur ihre eine Vergleichsmiete je m²; ohne sie trägt die Kappungsgrenze allein (der
  Plan setzt `cap` seit #1067 auch ohne Vergleichsmiete). Fehlt die Miete am Stichtag, steht „Angaben fehlen“ ohne
  Betrag, nichts geraten; ebenso ohne Art der Miete oder Antwort zum Ausschluss. Den Grund einer Sperre nennt
  `blockReasonsOf(plan)` (eine WeakMap am Plan; Plan, JSON und Marke bleiben). Zeilen je Objekt gemerkt
  (`rentIncreaseOverviewOfStock`, propertyMemo.ts, nur ohne Vergleichsmiete, sonst schöbe jeder getippte Wert Abrechnung
  und Steuer aus dem Gemerkten); offene Verlangen (`withIncreases`) danach aus `rent_increases`. Beweis der Gleichheit:
  rent-increase-uebersicht.test.ts (Invariante über zufällige Staffeln) und api-mieterhoehung-uebersicht.test.ts (Route
  gegen `POST …/rent-increase/plan`). `euro`/`areaText` mit festem `Intl.NumberFormat` statt `toLocaleString` je Aufruf:
  gleicher Text, ein Zehntel der Zeit (500 Mietverhältnisse rund 65 ms statt 0,7 s).
- **Mieterhöhung für mehrere Wohnungen** (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md,
  [rentIncreaseGroup.ts](rentIncreaseGroup.ts)): **Die Gruppe wird nicht gespeichert** (keine Tabelle, keine Migration);
  jedes Schreiben ist ein gewöhnlicher Entwurf in `rent_increases` mit eigener eingefrorener Grundlage. Je Mitglied
  `groupMemberRequest` (gemeinsam: Zugang, die drei Bestätigungen, Vergleichsmiete; je Objekt die Kappungsgrenze; je
  Mitglied Merkmale, Miete am Stichtag, enthaltene Betriebskosten, verlangte Miete) und `planEarliestRentIncrease`, angelegt mit
  `frozenGroupRequest` (der gerechnete Zugang fest): dieselbe Rechnung wie das Fenster, bewiesen in
  rent-increase-gruppe.test.ts und api-mieterhoehung-gruppe.test.ts. Verlangt wird der Höchstbetrag, außer ein Mitglied
  nennt `requestedCents` (#1075): geprüft mit `rentIncreaseRequestOf` und gerechnet von `planComparison` wie im Fenster,
  über dem Höchstbetrag oder nicht über der bisherigen Miete gesperrt, das Anlegen lehnt dann über `draftProblem` mit dem
  Namen ab. Gedruckt wird im Client (alle Schreiben in einem Druck, client/CLAUDE.md); der Server liefert dafür nur
  `GET /api/tenancies/:id/rent-increases`. Routen:
  `GET /api/rent-increase-group/comparables?tenancies=` (`rentComparablesOf` mit `groupUnitIds`: angeboten, `groupMember`),
  `POST /api/rent-increase-group/plan` (lesend, je Mitglied Plan mit Marke, `open` und `comparableProblem`, `senders` je Objekt) und
  `POST /api/rent-increase-group` (ein `writeData`, eine Transaktion: alle oder keiner, ein Schritt im Verlauf; 409 bei
  alter Marke mit den Namen oder offenem Verlangen). Entwürfe über `rentIncreaseDraftOf` (index.ts, auch vom Fenster, samt der
  gewählten Ausstattung #1052: `equipmentIds` je Mitglied, dieselben Regeln, kein zweiter Weg), die Quellen
  (`rentDraftSourcesOf`) einmal je Anfrage. **Vergleichswohnungen aus der Gruppe** (Rückmeldung zu
  #1041): erlaubt, § 558a Abs. 2 Nr. 4 BGB schließt Wohnungen des Vermieters und desselben Hauses nicht aus; genannt wird
  die Kaltmiete des laufenden Monats (`rentComparablesOf`), die eigene Erhöhung wirkt erst nach dem Zugang (§ 558b Abs. 1).
  **Sperre je Mitglied** (`ownComparableProblem`): Steht seine eigene Wohnung, ein Zimmer darin oder die Wohnung um sein
  Zimmer unter den drei, bekommt nur dieses Mitglied kein Schreiben (`comparableProblem` im Plan, die Zeile „Nur einzeln“;
  angehakt lehnt das Anlegen mit seinem Namen ab), die übrigen gehen. Das Fenster „Mieterhöhung“ lehnt ebenso die eigene
  Wohnung ab (`mode: 'single'`). Nur Vergleichsmiete: freie Miete und eine Staffelmiete nach ihrer letzten Stufe, gemessen am Zugang der Gruppe (ohne
  Angabe heute), während der Laufzeit gesperrt mit dem Satz des Fensters (§ 557a Abs. 2 Satz 2 BGB, `groupShapeProblem`,
  Integrationsdurchsicht S2; die Auswahl in der Übersicht misst am `today` der Übersicht), Zimmer und Wohnungen nicht
  gemischt, höchstens `GROUP_MAX_MEMBERS`. Ein qualifizierter Mietspiegel geht nicht in der Gruppe
  (`GROUP_QUALIFIED_SURVEY` in shared/rentIncreaseGroup.ts): Seine Einordnung ist je Wohnung verschieden. Im Generator des
  Rücksprungs (testing/revertFlows.ts) als eigener Schritt.

## Kontoauszug (#188)

Entwurf: docs/superpowers/specs/2026-11-12-kontoauszug-design.md. Tabellen in server/src/db/CLAUDE.md.

- **Lesen** (`bank/read.ts`, `camt.ts`, `mt940.ts`): rein, Datei hinein, Auszüge und Befunde heraus. MT940 liest die IBAN der Gegenseite aus `?31`;
  ist dort keine, gilt genau eine gültige Kennung `IBAN+` im Zweck (#769, `ibanFromTag`), bei mehreren oder falscher Prüfziffer keine. Der Fingerabdruck
  hängt damit an der IBAN, aber ein gespeicherter Tag wird nur nach Anzahl und Summen verglichen: kein Doppeln, kein Befund. `looksLikeBankFile`
  erkennt einen Auszug am Inhalt (camt-Wurzel, MT940-Kopf, ZIP mit solchem Eintrag); `refuseBankFile` in index.ts
  weist ihn an `/api/upload`, `/api/intake`, `/api/extract` und den Heizrouten mit 422 und `bankFile` ab und löscht die
  Datei. **Kein Modul unter `bank/` importiert aus `ai/`**, und `ai/` nimmt aus `bank/` höchstens `looksLikeBankFile`
  (bank-waechter.test.ts).
- **Einlesen** (`bank/importPlan.ts`, `planBankImport`): planen gegen den Bestand, Regeln 1 bis 9 der Spec mit
  Nummer im Code. Einheit des Abgleichs ist der abgeschlossene Buchungstag je Konto; ein bekannter Tag wird nie neu
  geschrieben, derselbe Tag auf mehreren Seiten einer Datei ist einer. Auf dem **Mischkonto** (Voreinstellung) wird nur
  gespeichert, was von oder an Mieter- bzw. Zahler-IBANs geht oder per Antwort zur Vermietung gehört; Eingänge
  unbekannter Herkunft sind Rückfragen, Ausgänge an Unbekannt privat. camt.054 zerlegt nur eine gespeicherte,
  unverknüpfte Sammelbuchung desselben Tags, vollständig und auf dem Mischkonto nur mit Mieter-Posten. Routen
  `POST /api/bank/import/plan` (Trockenlauf) und `POST /api/bank/import` (neu geplant in der Schreibschlange, Marke,
  409 mit neuer Vorschau); die Datei bleibt im Arbeitsspeicher (eigener multer, 20 MB). Die Oberfläche zeigt nicht
  `sentence`, sondern baut Vorschau und Mitteilung aus `summary` („eingelesen“, nicht „übernommen“; `alreadyImportedOn`
  nur beim schon eingelesenen Auszug).
  **Vorschlag zur Rückfrage** (`bank/importSuggest.ts`, Nachtrag 13.11.): Passen Name (Wörter des Mieternamens ohne
  Anrede, Umlaute umschrieben, in beliebiger Reihenfolge) und Betrag (Monats-Soll des Buchungsmonats, des Vor- oder
  Folgemonats) zu genau einem Mietverhältnis, trägt die Frage `suggestion`; der Client belegt die Antwort damit vor.
  Nur der Name ist kein Beleg. Der Vorschlag kommt erst in der Route dazu (`withSuggestions`), Plan und Marke bleiben.
  **Mieternummer im Zweck** (#1085, Rangfolge im Kopf von importSuggest.ts): Nennt der Zweck die `tenantNumber` genau
  eines Mietverhältnisses (über alle Objekte, im selben Zeitfenster wie der Name), ist das der Vorschlag, auch ohne Name
  und Betrag; Grund „Mieternummer … im Verwendungszweck passt zu …“. Rang: IBAN (dann gibt es keine Rückfrage) vor
  Nummer vor Name und Betrag. Nur auf dem Mischkonto, denn nur dort fragt die Vorschau. Dieselbe Nummer an mehreren
  im Zeitfenster (Vergleich wie der Hinweis am Feld, ohne Groß/Klein; ein längst beendetes zählt nicht, beim
  Mieterwechsel darf sie mitgehen) oder das genannte außerhalb: die Nummer sagt nichts, Name und Betrag gelten weiter.
  Verschiedene Nummern im Zweck oder Nummer und Name samt Betrag auf verschiedene: kein Vorschlag. **Ganzes Wort**
  (`purposeNamesNumber`, Fälle in bank-import-suggest.test.ts): IBANs im Zweck (auch in Vierergruppen, klein
  geschrieben oder direkt hinter „IBAN“; erst ab 15 Zeichen) ausgeblendet; davor und dahinter kein Buchstabe,
  keine Ziffer und kein verbindendes Zeichen (`. , / : - +`) vor einer Ziffer (Datum, Uhrzeit, Betrag, „12/2026“), nicht
  neben EUR/Euro/€; eine Fundstelle in einer längeren Nummer zählt nicht. Nummern aus ein oder zwei Zeichen, ohne Ziffer
  oder jahresartig (1900 bis 2099) nur direkt hinter dem Wort („Mieternummer“, „Mieter-Nr.“, „MNr.“, „Kd.-Nr.“). Hausnummer, Vorwahl
  oder Postleitzahl gleich einer Nummer ab drei Ziffern träfe; der Vermieter bestätigt. Offene Umsätze (match.ts),
  also auch das reine Vermieterkonto, lesen die Nummer nicht.
  **Gemerkte Zahler** (`tenancy_payers`): `GET /api/bank/payers`, `DELETE /api/bank/payers/:id` (Verlauf „Gemerkten
  Zahler entfernt“); entfernt fragt das nächste Einlesen wieder, Gespeichertes bleibt. Karte „Gemerkte Zahler“ auf der
  Reiter „Kontoauszug“ des Mietkontos.
- **Lückenlos** (`bank/coverage.ts`): nur über Auszüge mit Salden, ein enthaltener Auszug zählt nicht; Wortlaut nie
  „Einnahmen vollständig“.
- **Zuordnen** (`bank/match.ts`, `bank/linkPlan.ts`): Vorschlag nur über die IBAN; `lookupTenancy` liefert Treffer oder
  Grund (#769): Steht die IBAN bei mehreren am Buchungstag laufenden Mietverhältnissen, entscheidet der Betrag (Soll
  des Buchungsmonats oder unverknüpfte erfasste Zahlung bis 15 Tage), nur bei genau einem. **Grün** nur, wenn innen grün
  (Monatsmiete ohne Monat oder erfasste Zahlung) und ohne `doubt`: Mieter-IBAN (sonst `payer`), und der Betrag kann zu
  keinem anderen Mietverhältnis mit dieser IBAN gehören, auch keinem nicht laufenden (`mayBelongToOther`, sonst `other`:
  Soll im Vor-, Buchungs-, Folgemonat, zwei- und dreifach und als Summe, Summe der Solls von mindestens zwei anderen,
  Kaution und Rate nur eines laufenden oder bis zum Folgemonat beginnenden, offene Nachzahlung, Rückstand; ein laufendes
  ohne Soll; die anderen stehen in `doubt.tenancyIds`, die Seite nennt das erste). `other` gilt auch, wenn nur eines läuft (Spec, „Mehrere laufende Mietverhältnisse“, Stufe 1);
  sonst gelb. **Teil der Monatsmiete** (#890, Regel 7, `sollParts`): Hängt ein Stellplatz als eigener Posten am Mietverhältnis
  (`monthlyParkingCents` aus der Zeile des Mietkontos, also brutto wie das Soll), ist innen auch grün, was genau die Stellplatzmiete oder genau
  das Soll ohne sie ist (Grund „Betrag wie Stellplatzmiete“ bzw. „… wie Monatsmiete ohne Stellplatz“), sonst keine Teilsumme; als Miete
  ohne Monat, Tilgung unverändert. Diese Teile zählen auch in `mayBelongToOther`; zwischen mehreren laufenden entscheiden sie nicht
  (`lookupTenancy` nur mit dem ganzen Soll). Invariante gegen die wahre Herkunft: invariant-kontoauszug-herkunft.test.ts. **Sammelüberweisung** (Stufe 2, `collectiveSuggestion`): Betrag gleich der
  Summe der Solls genau einer Auswahl von mindestens zwei, alle laufenden Solls bekannt, keines passt einzeln: Teile mit
  eigenem `tenancyId` je Teil, immer gelb, Satz mit Beschriftungen im Client (`suggestionText`). **Gemerkt** (Stufe 3,
  `rememberedSuggestion`, `bookedHistory` aus den Links in `readBankState`, nichts gespeichert): gingen alle früheren
  Eingänge gleicher IBAN und genau gleichen Betrags ganz als Miete an dasselbe laufende Mietverhältnis, dieses, immer
  gelb; Kaution, Nachzahlung, beiseitegelegt, Teilbuchung oder verschiedene Ziele verhindern es; sonst `noSuggestion` (`noIban`, `unknownIban`, `ambiguous` mit `tenancyIds`) an der Ansicht des Umsatzes,
  beim Lesen gebildet, nicht gespeichert; `tenancyFor` bleibt die reine IBAN-Auflösung; erfasste Zahlung oder
  Kautionsbuchung gleichen Betrags in 7 Tagen wird verknüpft (eine Verrechnung aus der Kaution nie), eine erfasste
  Zahlung gleichen Betrags bis 15 Tage entfernt macht gelb und geht vor; eine Rate der Kaution (ein Drittel oder
  „Kaution“ im Zweck, in den ersten 100 Tagen, solange Kaution laut Buchungen offen und nicht laut Stammdaten erhalten,
  Betrag ungleich dem Soll dieses und des Folgemonats, nicht bei Bürgschaft oder Verpfändung) wird gelb als Kaution vorgeschlagen. Ein
  **Ausgang mit „Kaution“ im Zweck** ist bei vereinbarter Geldkaution gelb „Kaution zurückgezahlt“, auch ohne Buchung,
  aber nicht, wenn laut Buchungen nichts mehr beim Vermieter liegt
  (sonst griffe der allgemeine Rest „Auszahlung an den Mieter, etwa ein Guthaben“). Gebucht wird nur, was als Entscheidung kommt; Datum Buchungstag, Notiz der
  Zweck, **nie ein Monat von selbst**. **Monat laut Verwendungszweck** (#693, `bank/purposeMonth.ts`, rein; die
  Regel steht im Kopf der Datei, die Tabelle der Zwecke samt Fehlalarmen in bank-purpose-month.test.ts): `monthInPurpose`
  erkennt einen Monat nur bei **genau einer** Nennung, die trägt: Monatsname mit vierstelligem Jahr direkt dahinter, ein
  ausgeschriebener Name, der kein Vor- oder Nachname ist (nicht April, Mai, Juli, August), unmittelbar hinter dem Wort der
  Miete, oder MM/JJJJ bzw. JJJJ-MM unmittelbar hinter ihm. Abkürzungen und Namen wie „Jan“, „August“, „Mai“ ohne Jahr, ein
  Monat oder eine Zahlenform an anderer Stelle („Whg 5/2026“), ein Datum, „seit“/„ab“/„bis“ und ein zweiter Monat
  verhindern den Vorschlag, ebenso „Kaution“, „Rechnung“, „Nachzahlung“, „Guthaben“. Ohne Jahr gilt der nächstliegende
  Monat nur von zwei Monaten vor bis einen nach dem Buchungsmonat. **Im Zweifel kein Monat**: Ein verpasster kostet
  nichts, ein falscher stünde dauerhaft gelb da. Liegt der Monat im Mietverhältnis, ist der Betrag genau das Soll dieses
  Monats **und ändert der Monat die Tilgung**, trägt der Vorschlag „Miete“ ihn in `target.designatedMonth` und ist gelb,
  auch wenn er sonst grün wäre (nur am letzten Schritt von `suggestInner`, also nie bei erfasster Zahlung, Kaution,
  Rücklastschrift, Nachzahlung). **Ändert er nichts, bleibt die Zeile wie ohne Erkennung** (grün ohne Monat; wer jeden
  Monat „Miete 11/2026“ schreibt und nichts schuldet): `monthChangesNothing` am `MatchContext`, gerechnet in
  `bank/monthEffect.ts` mit der Tilgung selbst, keine zweite Regel. Der Eingang wird ohne und mit Monat zu den Zahlungen
  des Objekts gelegt (je mit einer Kennung vor und nach allen anderen, weil sie am selben Tag die Reihenfolge
  entscheidet); nur bei gleichem Beginn des Kontos (`ledgerStartOf`) und gleichen Teilen aus `allocateRentPayments`
  ändert er nichts. Offene Umsätze desselben Mietverhältnisses bis zum selben Tag gehen dabei als Mietzahlungen ohne
  Monat mit hinein (`readBankState`, denn sie können im selben Lauf gebucht werden; ein Auszug über ein Jahr bleibt so
  grün), aber nur, wenn ihr eigener Vorschlag genau das ist (`newPayment` Miete ohne Monat, ohne `parts`). Jeder andere
  offene Umsatz davor macht den Monat wirksam: verknüpfte erfasste Zahlung (stünde sonst doppelt in der Rechnung),
  Kaution, Nachzahlung, Aufteilung, eigener Monat, Ausgang (Rücklastschrift), ohne Vorschlag, oder derselbe Tag, der
  in der Folge erst danach kommt. **Grenze**: Gerechnet wird mit dem Vorschlag des Vorläufers. Bucht der Vermieter
  einen grünen Vorläufer anders (andere Art, mit Monat, geteilt) oder legt ihn beiseite und bucht im selben Lauf den
  späteren grün ohne Monat, kann dieser eine andere Forderung tilgen, als sein Zweck nennt. Bucht er den Vorläufer
  zuerst, rechnet die Seite danach neu, denn dann ist er eine gebuchte Zahlung (oder kein offener Umsatz mehr). Invariante in invariant-kontoauszug-monat.test.ts: Dann sind `rentLedger` und `taxReport` jedes
  Jahres mit und ohne Monat gleich (einzige Ausnahme der Vermerk `designatedOutside`). Der Planer liest den Zweck nie:
  `designatedMonth` steht nur an der Zahlung, wenn die Entscheidung ihn nennt (bestätigter Vorschlag oder von Hand im
  Monatsfeld der Zeile), nur bei Art Miete und nur für einen Monat des Mietverhältnisses, sonst ein Problem des Umsatzes
  schon in der Vorschau (Wortlaut wie `guardPayment`). Grund: § 366 Abs. 1 BGB (die bestimmte Schuld wird getilgt); ob
  ein Zweck eine Bestimmung ist, ist Auslegung und bleibt beim Vermieter. **Wirkung**: Ein Monat an der Zahlung ändert
  die Teile der Tilgung und damit alles, was sie liest, wie bei jeder Zahlung mit `designatedMonth`: im Mietkonto, welcher
  Monat offen ist, in der Steuer die Aufteilung des Zuflusses auf Miete und Umlagen (`income.received.rentCents`,
  `allocationsCents`) und am Jahreswechsel das Jahr (`turnOfYear`: 850 € vom 28.12. mit Monat Januar stehen als
  `forwardCents` und zählen im Folgejahr); Lexikon, Anleitung, docs/funktionsweise.md und der Hinweis am Feld sagen es.
  Das Soll kennt `bankLedgerOf` für jedes Jahr mit Umsätzen, das davor und das danach und das laufende; ein Monat mit
  Jahr weiter weg bekommt keinen Vorschlag. Der Stand der Kaution wird schon im Plan geprüft; fehlt jeder Eingang (auch im selben
  Lauf), nennt die Ablehnung den Weg über „Kaution führen“, und dass „erhalten“ in den Stammdaten keine Buchung ist.
  **Antwort beim Einlesen** (#763): Was der Vermieter zu einem Eingang unbekannter Herkunft beantwortet (Mieteingang oder
  Kaution, Mietverhältnis), steht am Umsatz (`answer_tenancy_id`, `answer_as`, ohne Fremdschlüssel) und wird unter
  „Offene Umsätze“ zum gelben Vorschlag (`answeredSuggestion` in bank/match.ts, vor Stufe 2 und 3; „Miete“ über
  `suggestInner`, nie grün). Eine CSV-Datei lehnt `readBankFile` mit dem Weg über camt/MT940 oder die Erfassung von Hand ab.
  **Nachzahlung und Guthaben am Betrag** (#308, `bank/settlementMatch.ts`, rein; was offen ist, rechnet seit #763
  settlementClaims.ts, siehe Mietkonto): offen ist je Mietverhältnis und
  **aktuellem** Abschluss (Objekt und getrennte Heizkostenabrechnung, nie `closed_settlement_history`, nie die
  Live-Berechnung) der Saldo abzüglich der Zahlungen der Art „Abrechnung“, abgeleitet, nie gespeichert. Eine Zahlung trägt
  keinen Zeitraum: Sie tilgt Abrechnungen, deren Zeitraum vor ihrem Datum endete, die älteste zuerst, nur in ihrer
  Richtung; ein Rest ohne passende Abrechnung bleibt unbeachtet. Vorschlag gelb, nur bei genauem Betrag, nur wenn genau eine
  Abrechnung passt, nach dem Ende des Zeitraums und ab dem Versand, ohne Versanddatum ab dem Tag des Abschlusses (den Abzug
  gebuchter Zahlungen begrenzt das nicht). Archive gelesen wie `creditedByTenancy` (`scope`) und `depositStatements`
  (`settledSeparately`). Der erste passende Umsatz in Datumsfolge reserviert die Abrechnung (`suggestWithSettlement`,
  `readBankState`), wie eine vorgeschlagene erfasste Zahlung. Eingang gleich der Nachzahlung (Mietkonto ohne Rückstand)
  oder Monats-Soll + Nachzahlung (Miete des Buchungsmonats ganz offen, sonst kein Rückstand; `BankSuggestion.parts`),
  Ausgang gleich dem Guthaben (vor der Rückzahlung der Kaution, außer der Betrag gleicht ihr). Kein Vorschlag bei
  „Kaution“ im Zweck, bei Betrag gleich dem Soll und bei `creditedAsPaid`. Das Mietkonto liefert `bankLedgerOf` in
  index.ts (Rückstand aus der Ansicht des laufenden Jahres mit den Abrechnungen, Monat aus der des Buchungsjahrs). Ohne
  Zeile und ohne Übertrag ist ein Konto nur ausgeglichen, wenn das Mietverhältnis vor dem Jahr endete und sein Konto
  geführt war (`ledgerTenancy`); sonst unbekannt, kein Vorschlag. `applyBankLinks` geht über
  `insertEntityIn` bzw. `insertDepositEntriesIn`, ein Eintrag im Verlauf je Lauf. Das Monats-Soll liefert
  `bankLedgerOf` (index.ts) aus dem Mietkonto, für die Rückfrage beim Einlesen nur das Soll (`sollOnly`);
  `GET /api/bank/open-count` zählt ohne es (Cockpit).
- **Konto umbenennen und entfernen** (#764): `PUT /api/bank/accounts/:id` mit `label` (die Karte „Konten“ öffnet dazu ein Fenster),
  `DELETE /api/bank/accounts/:id` nur ohne Import (409 mit Satz; Tage, Umsätze und Zuordnungen hängen immer an einem Import,
  also verwaist nichts). Das Zurücknehmen des letzten Imports lässt das Konto stehen.
- **Wächter an Zielen** (`db/bankGuard.ts`): Eine verknüpfte **Zahlung** ändert weder Betrag noch Datum noch
  Mietverhältnis (#764, `linkedPaymentRefusal`: der Umsatz der Bank ist die Wahrheit; Notiz und Monat bleiben frei, Weg
  „Lösen …“ im Reiter „Kontoauszug“ des Mietkontos). Eine verknüpfte Kautionsbuchung lässt sich senken, aber nicht
  über den Umsatz heben, die Art wechseln (außer Eingang und Ertrag) oder umhängen; „Ist das die Kaution?“ hängt die
  Zuordnung mit um. Lösen (`DELETE /api/bank/links/:id`) löscht das Ziel nur, wenn es aus dem Umsatz entstand.

## Einlesen aus einer Tabelle (#695)

Erste Stufe: **Zählerstände** aus einer CSV-Datei, zweite: **Mietverhältnisse** (unten). Ablauf wie beim Kontoauszug: `POST /api/import/readings/plan`
(Trockenlauf, `DRY_RUN_ROUTES`) und `POST /api/import/readings` (neu geplant in der Schreibschlange, Marke, 409 mit neuer
Vorschau), Datei im Feld `table` (eigener multer im Arbeitsspeicher, 2 MB), Antworten als JSON im Feld `decisions`,
`GET /api/import/readings/template` liefert die Vorlage. Das Objekt kommt aus `?property=`, nie aus einer Spalte.

- **Lesen** ([tableImport/csv.ts](tableImport/csv.ts), rein): Trennzeichen aus der Kopfzeile (Semikolon, Komma,
  Tabulator; eine Zeile `sep=;` davor nennt es und zählt nicht mit), Anführungszeichen, BOM, CRLF; die Kodierung errät `decodeText` aus bank/read.ts (UTF-8, sonst
  Windows-1252), dazu UTF-16 mit Marke. Nur CSV, keine weitere Abhängigkeit. `line` zählt wie das Tabellenprogramm. Ein Anführungszeichen, das bis zum Ende offen bleibt, lehnt die Datei mit seiner Zeile ab (sonst wäre der Rest still eine Zelle).
- **Planen** ([tableImport/readingImport.ts](tableImport/readingImport.ts), `planReadingImport`): je Zeile `new`,
  `question`, `choose`, `skipped`, `duplicate` oder `rejected` (Typen in shared/types.ts). **Zähler nie geraten**: genau
  ein Treffer über die Zählernummer (`numberKey`: ohne Groß und Klein und ohne Leerraum, „x1“ trifft „X 1“; führende
  Nullen, Bindestriche und jedes andere Zeichen zählen), ohne Nummer über Name und Wohnung (`loose`: dieselben Wörter;
  „Haus“ für den Zähler ohne Wohnung); sonst eine
  Wahl je Zähler der Tabelle (`choices`, Kandidaten sind die passenden, ohne Treffer alle des Objekts), auch bei einer
  Nummer, die der Bestand nicht kennt. **Trifft die Nummer, widersprechen aber Name oder Wohnung der Zeile** dem
  gefundenen Zähler (`sameWords`: kein Widerspruch, wenn eine Angabe nur einen Teil der anderen nennt), ist die Zeile
  eine Rückfrage mit beiden Angaben. **Spalten**: erkannt am Namen, eine Einheit in Klammern dahinter zählt nicht
  („Stand (m³)“); passen zwei Spalten auf dieselbe Angabe („Wert“ und „Stand“), wird die Datei mit beiden Namen
  abgelehnt; steht die Kopfzeile nicht in der ersten Zeile, sagt es die Meldung. **Eine Zeile mit mehr gefüllten Zellen
  als die Kopfzeile wird abgelehnt** (ein Komma im Stand einer mit Komma getrennten Datei ergäbe sonst still 1234 statt
  1234,5). Zahl über `parseNumberDe` (shared/numbers.ts, derselbe Leser wie die Formulare), **außer bei mehrdeutiger
  Schreibweise** (`ambiguousNumber`: genau ein Punkt oder Komma vor genau drei Ziffern, „123.456“, „1,234“; aufgebaut
  auf `ambiguousThousands` der Formulare): Die wird nie still gelesen. Beweisen die eindeutigen Werte der Spalte genau
  eine Schreibweise (`numberStyleEvidence`: „98.5“ den Dezimalpunkt, „98,5“ oder „1.234,5“ die deutsche), gilt sie;
  sonst ist die Zeile `ambiguous`, die Vorschau trägt `numberQuestion` (Beispiel, beide Lesarten, Zeilen), und erst die
  Antwort `decisions.numbers` liest sie. Das Formular der Handeingabe bleibt bei #105.
  Datum deutsch oder ISO (`parseDay`, kein zweistelliges Jahr, eine Uhrzeit außer Mitternacht wird abgelehnt). **Doppelte** (gleicher Zähler, Tag, Stand im Bestand oder
  weiter oben in der Datei) werden übersprungen; derselbe Tag mit anderem Stand wird abgelehnt (zwei Ablesungen am
  selben Tag verteilt die Berechnung nicht, #69). Am Tag eines erfassten Zählerwechsels gelten dessen beide Stände als erfasst, ein anderer wird mit dem Wechsel abgelehnt. Eine Antwort zur Wahl gilt nur mit einem Zähler aus `candidates`. **Rückfrage** aus `readingQuestionLines`
  (shared/readingQuestion.ts, dieselbe Funktion wie im Fenster der Ablesung, #663), gegen den Bestand und die übrigen
  Zeilen der Datei; eingelesen nur mit Bestätigung (`confirmed`). **Abgelehnt** mit „Zeile N: Grund“: unlesbar, Datum in
  einem abgeschlossenen Zeitraum des Objekts (`closedAt`), und was der Wächter beim Speichern ablehnte
  (`readingRefusal` in db/repository.ts, etwa der Versorgungszähler in einer abgeschlossenen Heizperiode). Ein
  Zählerwechsel, eine Schätzung und ein Hinweis kommen nie aus der Tabelle. `ready` erst, wenn jede Wahl (Zähler, Schreibweise) beantwortet ist
  und etwas zu schreiben bleibt.
- **Schreiben** (`insertReadings` in db/repository.ts): alle Zeilen in einer Transaktion über `insertEntityIn`, ein
  Eintrag im Verlauf mit der Zahl („24 Zählerstände aus einer Tabelle eingelesen“, `retitleCurrentGroup`); „Rückgängig“
  nimmt genau sie zurück. Tests: reading-import.test.ts (jede Regel), api-tabelle-einlesen.test.ts (Routen, Objekt,
  Abschluss, Zufallstest Einlesen und Rückgängig zeilengleich).
- **Stände zu einem Stichtag** (#1004, `POST /api/readings/on-date`, Rumpf `{ date, readings: [{ meterId, value, note? }] }`):
  alle Zähler eines Objekts mit einem Datum, über denselben Weg (`insertReadings`, ein Eintrag im Verlauf „N
  Zählerstände zum TT.MM.JJJJ erfasst“). Ganz oder gar nicht: Jede Zeile geht durch `readingRefusal` und muss einen Stand
  ab 0 tragen; jede Ablehnung nennt den Zähler, alle zusammen in einer 400 mit „Gespeichert wurde nichts.“. Alle Zähler
  gehören zu einem Objekt, auch ohne `?property=` (400); ein Tag, den es nicht gibt, ist ein Satz vorab. Die Antwort
  nennt `groupId` für „Rückgängig …“ genau dieses Laufs. Fragen wie Rückgang oder doppelter Tag stellt nur die
  Oberfläche (client/src/readingsOnDate.ts). Tests: api-staende-stichtag.test.ts, Schritt in revertFlows.ts.
- **Ableseliste per KI** (#896, [extractReadingList.ts](extractReadingList.ts)): `POST /api/import/readings/read` (multer im
  Arbeitsspeicher: `pages` bis 30 Bilder, je bis 20 MB und zusammen bis 60 MB, geprüft an der angekündigten Länge vor dem
  Lesen und an der Summe danach; ohne angekündigte Länge (stückweise gesendet) 411, nach dem Verwerfen des Rumpfs;
  `layout` als JSON, je Seite der Text oder `null` für das nächste Bild; ein Foto ohne `layout`; `shortened` als JSON,
  die Seiten, deren Text der Browser auf 20000 Zeichen gekürzt hat), Antwort über `aiResponse` als Strom,
  `ReadingListResult { csv, rows, pages, dropped, shortened }`, `pages` ist die Zahl der Seiten der Liste (`listPagesOf`
  gibt `total`, auch mit leeren Seiten am Ende), `shortened` die gekürzt gelesenen Seiten (im Browser oder hier); die
  Oberfläche nennt sie, denn am Ende können Zeilen fehlen (`listResultText`). **Die KI liest
  nur**: je Seite eine Anfrage (Schritt `readingList`, 1200 s, die ganze Liste höchstens eine Stunde oder das eingestellte
  Zeitlimit, `totalMs`), je Zeile Zählernummer, Bezeichnung, Wohnung, Datum, Stand
  und die Zeile als Text, alles wie gedruckt (der Stand als Text, damit der Plan die Schreibweise entscheidet, auch
  `ambiguousNumber`). **Streng geprüft** (`readingListFromAnswer`, Durchsicht #896): Der Stand muss genau einer Zahl der
  gelesenen Zeile gleichen, wie gedruckt (`numbersOf`: Ziffern, Punkte, Kommas, nicht an Buchstabe oder Bindestrich
  beginnend), die nicht zu Nummer oder Datum gehört; eine Zahl aus der Antwort (`98.25`) zählt nur, wenn sie so dasteht,
  sonst mit eigenem Grund. **Gruppen eines Tausenders zählen nie einzeln**: mit Apostroph („12'345“) ist es eine Zahl
  (12345); mit Leerzeichen („12 345“, „Whg 1 234,5“) ist nicht zu entscheiden, ob ein Tausender oder zwei Angaben, und
  jeder Stand aus diesen Ziffern fällt weg (lieber von Hand als falsch). Die Nummer muss als ganze Nummer dastehen
  (`spansOf`: Grenzen an Buchstaben, Ziffern und daran hängenden Bindestrichen, „KW-10“ nicht in „KW-100“). Bei einer
  Seite mit Text gilt beides auch gegen den Text der Seite, das Datum muss dort als derselbe Tag stehen (`daysIn`:
  31.12.2025, 31.12.25, 2025-12-31, „31. Dezember 2025“; ein bestätigtes Datum in einer Schreibweise, die der Plan nicht
  kennt, geht als 31.12.2025 weiter), und hat die Seite Zeilen, stehen Nummer und Stand in derselben (`sameLine`; nennt
  keine Zeile mit der Nummer eine weitere Zahl, liefert pdf.js jede Zelle als Zeile, und die Seite gilt als Ganzes).
  Wohnung, jedes Datum der Zeile, Uhrzeit („10:30“), Monat („12/2025“) und eine laufende Nummer am Zeilenanfang vor der
  Zählernummer („1 KW-100 …“, bis 999) zählen nie als Stand (`takenIn`; „Whg 3 123,5“). **Stand und Datum gehören
  zusammen** (`bindStand`, Integrationsdurchsicht S1: ein Vorjahresstand zum Ablesedatum ergab still Verbrauch 0): Jede
  Zahl der Zeile, die Stand sein kann, gehört zum nächstgelegenen Datum; nennt die Zeile mehrere Tage und steht der Stand
  nicht beim gelesenen, fällt die Zeile weg. Nennt sie Daten, aber keins ist das gelesene (Zeile des Vorjahres mit dem
  Datum der Ablesung, Durchsicht M1), ist es eine Rückfrage, kein Wegfall: Das einzige Datum kann auch ein Eich- oder
  Einbaudatum sein. Bleiben beim Datum (oder ohne eigenes Datum in der Zeile) mehrere solche
  Zahlen, ist es eine **Rückfrage**, kein Wegfall: Spalte `Hinweis der Prüfung` (`READING_CHECK_COLUMN`, nur wenn eine
  Zeile sie trägt), die der Plan zu den Rückfragen einer sonst neuen Zeile legt (Spalte `check`), eingelesen nur mit
  „Trotzdem einlesen“. Entschieden so, weil Listen mit Vorjahres- und Ablesespalte unter einem Datum im Kopf üblich sind
  und ein Wegfall sie ganz von Hand verlangte. Bei einer Seite mit Text gilt das auch für ihre Zeilen mit Nummer und
  Stand (die KI kann die Zeile gekürzt wiedergeben, „KW-100 31.12.2025 1.189,3“ aus „KW-100 31.12.2024 1.189,3“): fällt
  der Stand in jeder weg, fällt er weg; ordnet eine ihn einem anderen Datum zu oder bleibt ein Zweifel, Rückfrage.
  **Grenze**: Steht in der Zeile nur der Vorjahresstand ohne Datum und das Ablesedatum nur im Kopf, erkennt die Prüfung
  das nicht; Kontrolle ist dann die Vorschau mit dem Text der Datei.
  Sonst, und ohne Text der Zeile, fällt die Zeile mit Grund in `dropped` (Seite, Text, Satz). Ein Datum, das nur über der Liste steht, gilt für jede Zeile; die Vorschau markiert
  es (`dateNotInLine` in client/src/readingImportView.ts). Zeichen, mit denen ein Tabellenprogramm eine Formel beginnt
  (= + - @, auch nach Tabulator oder Wagenrücklauf), fallen am Anfang der Texte weg, nicht am Stand. Scheitert eine
  Seite, scheitert das Lesen. Der Server gibt die Zeilen als CSV-Datei im Format der Vorlage zurück, mit der Spalte „Text
  aus der Datei“ für Seiten mit Text und „Von der KI gelesene Zeile“ für Bilder; der Plan liest beide als `sourceText`,
  die zweite mit `sourceRead`. Danach
  derselbe Weg wie eine Tabelle: Die Oberfläche schickt die CSV an `…/plan` und `/api/import/readings`, mit allen Regeln
  oben, Verlauf und „Rückgängig“ unverändert. **Gespeichert wird nichts**, auch die Liste nicht (kein Beleg); die
  Bestätigung externer Dienste gilt wie bei Belegen. Ein Zähler, den der Bestand nicht kennt (Liste des Messdienstes mit
  anderen Häusern), ist eine Wahl, die `ready` sperrt, bis „Nicht einlesen“ gewählt ist. Tests: reading-list.test.ts,
  api-tabelle-einlesen.test.ts („Ableseliste per KI“).
- **Mietverhältnisse** (zweite Stufe, [tableImport/tenancyImport.ts](tableImport/tenancyImport.ts), `planTenancyImport`):
  derselbe Ablauf unter `/api/import/tenancies` (`…/plan`, `…/template`). Gemeinsame Bausteine (Spaltennamen, `loose`,
  `parseDay`) in [tableImport/tableText.ts](tableImport/tableText.ts). **Zeilen mit derselben Wohnung, demselben Mieter
  (beide `loose`) und demselben Einzug sind ein Mietverhältnis**; jede nennt, was ab „Gilt ab“ gilt (leer: ab Einzug,
  ein Monat wie `01.2025` ab dem Ersten), eine leere Zelle ändert nichts; eine Zeile ohne Einzug gehört zum einzigen
  Mietverhältnis dieses Mieters in dieser Wohnung der Datei, sonst abgelehnt. Befund je Mietverhältnis (`entries`, Schlüssel
  der Antworten ist die erste Zeile): `new`, `question`, `choose`, `skipped`, `duplicate`, `rejected`. **Nie raten**: die
  Wohnung nur bei genau einem gleichen Namen im Objekt, sonst eine Wahl je Wohnung der Tabelle (`choices`, ohne Treffer alle
  Wohnungen; eine Antwort mit einer Wohnung eines anderen Objekts gilt nicht). Widersprüche zwischen Zeilen (anderer Auszug,
  anderer Betrag oder andere Personen ab demselben Monat bzw. Tag) und ein Betrag mit mehr als zwei Nachkommastellen
  („1,200“; `parseEuroCell` über `parseNumberDe`) werden abgelehnt. **Prüfungen wie im Formular**: Personen zum Einzug
  Pflicht (ganze Zahl ab 0), außer bei einer Einheit ohne Wohnzweck am Einzug (`isNonResidential`, #880): Dort gilt ohne
  Angabe 0 ab Einzug; entschieden in Schritt 4, wenn die Einheit feststeht (auch eine gewählte). Auszug vor Einzug,
  Kalendertag, Stufe vor dem Einzug oder nach dem Auszug, Kaltmiete und Vorauszahlung nur ab einem Monatsersten (der
  Einzug selbst darf mitten im Monat liegen, die erste Stufe gilt dann ab seinem Monat), dazu `tenancyRefusal` (db/repository.ts: Verschmelzung und `guardTenancy` ohne Schreiben, etwa die
  Wohnung mit Zimmern). **Eine abgelehnte Zeile nimmt ihr Mietverhältnis mit**, auch eine mit zu vielen Zellen; eine ohne Wohnung, ohne Mieter, mit unlesbarem oder ohne eindeutigen Einzug jedes, zu dem sie nach ihren übrigen Angaben gehören könnte (`mayBelong`), mit Satz, der sie nennt.
  **Überschneidung** mit einem Mietverhältnis derselben Wohnung, im Bestand oder in der Datei (`overlapsOf`, wie das
  Formular): Rückfrage, angelegt nur mit `confirmed`. **Angelegt wird nur Neues**: gibt es Wohnung, Mieter und Einzug
  schon, ist es bei gleichem Auszug, gleichen Personen und Staffeln `duplicate`, sonst abgelehnt mit dem Unterschied; ein
  erfasstes Mietverhältnis ändert das Einlesen nie. **Abgeschlossen**: berührt die Spanne Einzug bis Auszug einen
  abgeschlossenen Zeitraum der Betriebskostenabrechnung des Objekts oder eine abgeschlossene getrennte Heizkostenabrechnung (Weg d) einer Anlage, die die Wohnung versorgt, abgelehnt; ebenso ein Stand eines Heizkostenverteilers, Wärme- oder Warmwasserzählers der versorgten Wohnung oder jedes Zählers der Anlage (Versorgung, Wärme fürs Warmwasser, Wärme gesamt) in einer solchen Heizperiode ([tableImport/heatingClosed.ts](tableImport/heatingClosed.ts); strenger als das Formular, das dort nur den Versorgungszähler sperrt, wie beim Abschluss der Betriebskosten). Der Rumpf ist der des Formulars (`persons`
  = letzte Stufe); Kaution, Kontakt, IBAN, Art der Miete, Pauschalen und Heizstaffeln kommen nie aus der Tabelle.
  Rechnet die Anlage der Wohnung die Heizkosten mit eigener Heizvorauszahlung ab (`separateHeatingPlant` in
  shared/heatingPeriod.ts, dieselbe Regel wie das Formular), trägt ein Mietverhältnis mit Vorauszahlung den Hinweis
  `note` (sperrt nichts; bei Weg d nur, wenn das Mietverhältnis die offene Spanne berührt): Die Vorauszahlung wird als NK-Vorauszahlung angelegt, die Heizvorauszahlung ist von Hand in
  der Staffel nachzutragen (Integrationsdurchsicht 0.21 K4).
  Schreiben über `insertTenancies` (eine Transaktion, Verlauf „N Mietverhältnisse aus einer Tabelle eingelesen“). Tests:
  tenancy-import.test.ts, api-tabelle-mietverhaeltnisse.test.ts. **Offen** (#695): Wohnungen mit Fläche und Zahlungen
  einlesen; Formate der Tabellenprogramme außer CSV (keine zusätzliche Abhängigkeit).

## Der Schnappschuss (#55)

[snapshot.ts](snapshot.ts): Die Berechnung liest den Speicher nicht selbst, sie bekommt einen
`Snapshot` (`snapshotFor`). `computeSettlement`, `rentLedger`, `taxReport` und
`consumptionOverview` nehmen nur ihn; er trägt den Zeitraum, damit er sich nicht mit einem anderen
verrechnen lässt. Er führt nur, was die Berechnung liest (`Pick` aus shared/types.ts).

- **Eingegrenzt wird nur, was seinen Zeitraum als Feld trägt** (Kostenpositionen, Abschluss).
  Ablesungen, Mietverhältnisse, Zahlungen, Wohnungen und Zähler gehen vollständig hinein, denn
  Anfangsstände und Staffeln „ab Datum“ können Jahre alt sein; wer dort filtert, bekommt still eine
  Falschrechnung.
- Er reicht die Datensätze durch, die Berechnung ändert nichts daran. Vom Objekt führt er nur, was
  gebraucht wird (`property`); fehlt es (Umstieg, Regression), rechnet sie wie ohne die Angabe.
- **Aufgefangen wird nichts**: Ist eine Sammlung `null` (#59), soll es krachen. Ein `?? []` ergäbe
  eine stimmig aussehende, falsche Abrechnung, in der jeder Mieter alles erstattet bekommt.
- **Aus einem abgeschlossenen Zeitraum** nimmt er den Auszug `FrozenCarry` (`frozenSettlementOf`: Eigenanteil je Position,
  Vorauszahlungen, Beträge je Position für den Betriebsstrom, Überträge und Vorrat des Brennstoffs) und die Endstände
  der eigenen Heizkostenabrechnung (`selfClosedEndsOf`). Beide lesen über `openFrozen` (frozenStand.ts, #759), die eine
  Stelle, die das Format des Stands kennt; welche Felder des Stands das sind, ist Speicherformat (`FrozenExtract`,
  server/src/db/CLAUDE.md, „Formatkennung im Stand“). Ebenso Mietkonto (`creditedByTenancy`), Kaution (`balanceOf`),
  Kontoauszug (`balancesIn`), Vorrat (`frozenStockStatementIn`, `openingTakenOverIn`), Übernahme in die Staffel
  (`frozenStepLetters`), Wiederöffnen (`heatingKeysOf`), Export, Vergleich und der Verlauf früherer Abschlüsse (die
  beiden `…/history`-Routen); frozen-leser.test.ts hält sie zusammen, samt Wächter gegen Zugriffe an `openFrozen` vorbei.

## Hinweise (#112)

Die Berechnung erzeugt `notices` (`Notice` in shared/types.ts): Code, Stufe, Titel, Text, `subject`
(daraus „Hier beheben →“), ggf. Regel. **Stufe, Titel und Regel hängen am Code** (`noticeKinds` in
calc.ts); `warn` nimmt nur Codes aus der Tabelle. Stufen: `error` = Position wird wegen
widersprüchlicher Angaben nicht verteilt, `warning` = Geld landet vermutlich anders als gewollt
oder eine Rechtsregel ist verletzt, `hint` = prüfen ohne sicheren Fehler. Eine Stufe hängt am Code,
deshalb bekommt ein anderer Fall einen eigenen Code.

- **Gegliedert an der Quelle** (#1014, [shared/noticeParts.ts](../../shared/noticeParts.ts), hier [noticeParts.ts](noticeParts.ts) mit `checkedParts`): Ein Hinweistext trägt Marken vor seinen
  Sätzen, `${FINDING}` (Befund), `${TODO}` (zu tun), `${REASON}` (Begründung mit Fundstellen, eingeklappt); ohne Marke
  ist der Anfang Befund, jede Marke gilt bis zur nächsten. `makeNotice` zerlegt daran in `finding`, `todo` und
  `reason`; `text` ist der Text ohne Marken, Wort für Wort wie zuvor (Druck, `warnings`, Vergleiche). Den Text also
  **nie mit Marken vergleichen** (`stripMarks`). Texte aus `shared/`, die auch die Oberfläche zeigt, nehmen die Marken
  als Parameter (`m: TextMarks = NO_MARKS`, calc.ts reicht `NOTICE_MARKS`). Unter `node --test` prüft `makeNotice`
  jeden Hinweis (`noticePartsProblems`) und wirft: Befund leer, Marke mitten im Satz, Fundstellensatz in Befund oder
  „zu tun“ (außer der nächste Satz bezieht sich darauf oder er fordert auf), Aufforderung im Befund, in der
  eingeklappten Begründung ein Satz, den die frühere Regel offen gezeigt hätte (nicht `isCitationSentence`) oder der
  auffordert, Rückbezug direkt nach ihr, ein Satz in „zu tun“, der sich nicht an den Vermieter richtet. Eingeklappt
  wird so nichts, was vor #1014 offen stand. Eingefrorene Hinweise bleiben, wie sie sind (FrozenExtract trägt keine Hinweistexte); ohne
  `finding` zerlegt die Oberfläche den Text wie bisher. Ebenso gegliedert: die Umsatzsteuer aus invoice.ts (`vatNotice`
  über `checkedParts`; bei der ausstehenden Berichtigung `vat.invoice-correction-due` sind ihre Sperren, jede ganz und
  in ihrer Folge, das „zu tun“, ohne Marke über die Grenze zweier Hinweise; der Satz zur Steuerberatung schließt den
  Schritt ab) und die Hinweise der Seite Abrechnung
  (client/src/pageNotices.ts, Wächter unter vitest). closeQuestion.ts reicht die Hinweise der Berechnung mit ihren
  Teilen weiter; die Rückfrage zeigt sie gegliedert und ganz offen (`OpenNotice`).
- **`warnings` bleibt als Liste der Texte, Wortlaut unverändert**: Cockpit, ältere Tabs und
  eingefrorene Abrechnungen vor #112 lesen sie (`noticesOf` in client/src/notices.ts).
- **Ein `error` sichert das Abschließen ab** (#319): 409 mit `errorNotices` und `errorToken`, bis
  `despiteErrors` die Marke des einzufrierenden Stands trägt ([closeQuestion.ts](closeQuestion.ts));
  ausgenommen `INFORMATIONAL` ([shared/notices.ts](../../shared/notices.ts), `blockingErrors`). **Ohne „trotzdem“
  sperren** nur `CLOSE_BLOCKS` (#316, Spezifikation 6.3 Nr. 1: `vat.input-unknown`, `vat.status-missing`): 409 mit
  `vatBlocked` und einem Text, der Position und Mieter nennt, ohne Marke; an beiden Routen (Objekt, Weg d), geprüft am
  Stand, der eingefroren würde (Schätzung und Wahl bei den Vorauszahlungen fallen zurück). Die getrennte
  Heizkostenabrechnung bekommt dafür `vatMonths` wie die des Objekts (`heatingSnapshotFor`) und rechnet seit S1-6d ein
  eigenes `charge` (`statementCharge` mit `scope 'heating'`: nur die Heizstaffel der Monate, die diese Heizperiode
  anrechnet, brutto mit Steuer über `heatingPrepaymentCents`; Frage 10 mit `scope: 'heating'`, E27). Bis dahin sperrte
  `vat.heating-separate-open` jeden Mieter mit einem steuerpflichtigen Monat (Geldprüfung S1-6a, M1: beim umgestellten
  Laden mit Messdienst 1.190,00 € fröre sonst eine Nachzahlung von 156,87 € statt 61,10 € ein; Golden-Test in
  api-abschluss-ust.test.ts), und
  die Rückfälle (`fallbackNotices`) entstehen dort wie in der Abrechnung des Objekts (S1). Die
  Oberfläche fragt bei denselben Fehlern vor dem Drucken einer offenen Abrechnung, und die gedruckte
  trägt dann „Entwurf, nicht versenden“ (siehe client/CLAUDE.md).

## Rechtsregister

Jede Rechtszahl steht nur in [shared/law/](../../shared/law), mit Gültigkeit, Fundstelle,
Prüfstand und **genau einer Zeitregel** (`periodStart`, `overlap`, `eventDate`, `incurred`; braucht
ein Fall zwei, sind es zwei Parameter). Entwurf: `2026-10-05-heizung-gesamt-design.md`, Abschnitt 4.

- **Abgefragt wird mit `law(param, ctx, log)`** ([shared/law/register.ts](../../shared/law/register.ts)):
  je Abrechnung ein Protokoll (`createLawLog`, kein globaler Zustand), gefragt erst, wo ein Wert
  gebraucht wird; die benutzten Werte stehen in `legalBasis.values` und frieren mit dem Abschluss
  ein (`deviation` meldet spätere Änderungen in `valueChanges`). **Ein Wert, der im Zeitraum nicht
  gilt, ist kein angewandter Wert**: `overlap` protokolliert bei `none` nichts; braucht ein Hinweis
  die Fassung trotzdem, trägt calc.ts sie mit `recordVersionAt` ein. Texte außerhalb einer
  Abrechnung (Lexikon, Anleitungen, Cockpit) lesen `valueAt(param, LAW_AS_OF)`. Das
  Regelverzeichnis ([shared/law/rules.ts](../../shared/law/rules.ts)) nimmt Daten und Zahlen aus den
  Parametern.
- **Eine Fassung wird nie geändert, nur eine neue angelegt** (`law-history.test.ts`). Erlaubt sind
  nur: das offene Ende schließen, wenn eine neue anschließt, und `null` eines überschreibbaren
  Werts durch den amtlichen ersetzen.
- **`law-literals.test.ts`** verbietet Prozentangaben einer Rechtsfolge außerhalb des Registers,
  Datumsliterale in den Dateien der Berechnung und die Zahlen des Registers im Code von calc.ts,
  snapshot.ts, shared/heating.ts und invoiceAmounts.ts; erlaubte Stellen stehen dort mit Grund.
- **Release-Sperre**: Beim Tag bricht release.yml ab, solange ein Wert `checked: 'unchecked'` hat
  (`law-release.test.ts`, mit Prüfung, dass der Sperrtest nicht übersprungen wurde).
- **Ein Stichtag, `LAW_AS_OF`**: Wer eine Regel oder einen Wert prüft, setzt `retrieved` der
  Parameter und `LAW_AS_OF` auf den Tag der Durchsicht (#110); es ist das jüngste `retrieved` und
  steht als Rechtsstand in jeder Abrechnung. Die **jährliche Durchsicht** geht jeden Parameter an
  seiner Fundstelle durch, legt bei Änderungen neue Fassungen an, trägt veröffentlichte Werte ein,
  sieht das BGBl. (HeizkostenV, CO2KostAufG, GModG, BetrKV, MessEV) und neue Urteile des VIII.
  Senats durch und setzt zuletzt `LAW_AS_OF`.
- **Werte, die erst später veröffentlicht werden** (`co2.price` ab 2027, `co2.price-ets`) sind
  `null` und `overridable`; nur `lawOverridable` fragt sie und liest einen Eintrag des Vermieters
  aus `law_overrides` (je Kalenderjahr, mit Quelle, [db/lawOverrides.ts](db/lawOverrides.ts)),
  protokolliert als `overridden` und genannt mit `law.value-overridden`. `law()` lehnt
  überschreibbare Parameter ab. Ins Register kommt, was im BGBl. steht oder das UBA nach § 4
  CO2KostAufG bekanntmacht, keine Drucksachen. Werte, die nur geprüft werden, tragen `checkOnly`.

## IBAN (#279)

Die Prüfung nach ISO 13616 steht einmal in [shared/iban.ts](../../shared/iban.ts). Geprüft wird nur
beim Speichern über die Routen (`acceptIban` in [iban.ts](iban.ts)) und im Formular
([client/src/ibanField.ts](../../client/src/ibanField.ts)), und **nur eine neu gesetzte oder
geänderte**: Eine gespeicherte ungültige, die unverändert mitkommt, hindert das Speichern nicht.
Backup, Wiederherstellen, Umstieg und Validator prüfen bewusst nicht (krumm, nicht kaputt). Leer
ist erlaubt. Das Cockpit nennt ungültige IBANs des gewählten Objekts als ruhigen Hinweis
([client/src/ibanCheck.ts](../../client/src/ibanCheck.ts)).

## Kalendertage und Verweise beim Speichern

Nach dem Muster der IBAN: `requireDay` in [db/repository.ts](db/repository.ts) lehnt in den Wächtern der Sammelrouten
einen **neu gesetzten oder geänderten** Tag ab, den es nicht gibt (400 mit Satz): Einzug (Pflicht), Auszug und
Vertragsdatum am Mietverhältnis, Datum einer Zahlung und einer Ablesung (Pflicht, nur die Form), Einbautag eines Zählers.
Ebenso ein Auszug vor dem Einzug, wenn eines der beiden Daten neu oder geändert ist (derselbe Tag ist erlaubt); das
Formular meldet es vorher am Feld (`tenancyRequired`). Was unverändert mitkommt, bleibt (krumm, nicht kaputt); Backup,
Wiederherstellen, Umstieg und Validator prüfen nicht. Ein leerer Auszug wird als `null` gespeichert. Ein neuer oder
geänderter Verweis auf eine Wohnung, ein Mietverhältnis oder einen Zähler, den es nicht gibt, und eine negative
Wohnfläche bekommen dort einen Satz statt des Befunds der Datenbank (`goneText`). Ein Tag liegt in den Jahren 1900 bis
2100 (wie `YEAR_MIN`/`YEAR_MAX` der Oberfläche); eine Angabe, die kein Text ist, ist eine 400 und wird nicht still zu
„fehlt“ (`dayInput`). **Ein schon gespeicherter Einzug, aus dem sich kein Tag bilden lässt, wird beim Rechnen nicht
aufgefangen und nicht geraten**: `snapshotFor` und `/api/upcoming` antworten vorher mit 409 und einem Satz, der
Mietverhältnis und Wohnung nennt (`requireTenancyStarts` in [snapshot.ts](snapshot.ts)); die Listen der Stammdaten
bleiben erreichbar, dort wird er nachgetragen. Das Datum eines Zählerfotos aus der KI-Auswertung kommt als Kalendertag
oder gar nicht an (`dayFromModel` in extract.ts; deutsch geschrieben wird umgewandelt).

## Rechenweg (#114)

Jede Mieterzeile trägt `steps` (`CalcStep`), erzeugt dort, wo die Zeile entsteht, aus denselben
Zahlen. Der Restcent aus `largestRemainder` wird an der Zeile benannt, die ihn bekommt. Angezeigt
aufklappbar und `no-print` ([CalcSteps.tsx](../../client/src/components/CalcSteps.tsx)). Eine ältere
abgeschlossene Abrechnung ohne Schritte wird nicht nachgerechnet (`stepsOf`). Die Regression des
Umstiegs nimmt `steps` aus.

## Positionen gleicher Kostenart zusammenfassen (#946)

Schalter am Objekt (`Property.combineSameCategory`, nur `true` zählt, kommt über den Schnappschuss in die Rechnung).
**Am Objekt, nicht in den Druckeinstellungen**: Er ändert den Inhalt der Aufstellung, gilt je Haus (viele kleine Rechnungen
hat das eine, nicht das andere) und friert mit dem Abschluss ein; die Druckeinstellungen gelten für die Installation und
frieren nie ein. Gerechnet in calc.ts, zusammengesetzt in [combineRows.ts](combineRows.ts):

- **`st.rows` bleibt unberührt**; die Aufstellung steht daneben in `Statement.combinedRows`, nur wenn der Schalter an ist
  und mindestens zwei Zeilen zusammenkommen (sonst fehlt das Feld, die Goldens bleiben wortgleich). Rechenweg (je Position
  unter der Zeile, `parts` in CalcSteps.tsx), Kontrollansicht, Belegmappe, § 35a EStG, Steuer, Exporte und die Invarianten
  lesen weiter `rows`.
- **Zusammen nur, was sich allein im Betrag unterscheidet**: gleiche Bezeichnung der Kostenart (`categoryLabelOf`),
  Schlüssel, `keyLabel`, `basisText` und Verteilung. Die Verteilung (`combineSignatures`, eine `WeakMap` an der Zeile)
  entsteht bei der Verteilung einer Position aus Schlüssel und den genauen Anteilen aller Empfänger samt Vermieter und
  Grund (Teilnehmer, Gesamtmenge, Tage des Mieters, Leerstand, Hauswart, nicht vereinbart), dazu der Leistungszeitraum.
  Nie zusammengefasst: Zeilen mit `kind`, Überträge, Gemeinschaft (`external`), Einzelbeträge (`amounts`), eigene
  Heizkostenabrechnung, Beträge 0, ein Leistungszeitraum über den Abrechnungszeitraum hinaus oder außerhalb (Rn. 17:
  „in den Abrechnungszeitraum fallende“ Rechnungen) und die Kostenarten in `NEVER_COMBINED`: „Sonstige Betriebskosten“,
  „Sonstige, nur Gewerbe laut Vertrag“ (Sammelbegriffe, § 2 Nr. 17 BetrKV; Rn. 20, 21) und Heizung und Warmwasser
  (Brennstoff und Mengen gehören zur Heizkostenabrechnung). Ebenso nie eine negative Position (`totalCents < 0`,
  Integrationsdurchsicht 0.23): Abzug des Betriebsstroms und Gutschriften blieben sonst nur im Rechenweg sichtbar, der
  nicht gedruckt wird.
- **Geld**: Anteil, Gesamtkosten, Lohnanteil und Steuer der Zeile sind Summen der Positionen, nie neu gerundet
  (Invariante Z3 in calc-zusammenfassen.test.ts über Zufallsbestände mit zerlegten Positionen).
- **Abgeschlossen**: `combinedRows` steht im eingefrorenen Stand; ein später umgestellter Schalter ändert nur offene
  Abrechnungen. Ältere Stände ohne das Feld drucken je Position, wie versandt (api-zusammenfassen.test.ts).
- Rechtlich: Die Abrechnung muss je Kostenart den Gesamtbetrag nennen, nicht die Einzelbeträge mehrerer Rechnungen (BGH,
  Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 17, 20 und 21; Zitate im Kopf von combineRows.ts). Satz am Schalter
  `COMBINE_HINT` (client/src/propertyForm.ts), Lexikon `combinedPositions`.

## Schlüssel merken und Vorjahr übernehmen (#141)

Entwurf: [docs/superpowers/specs/2026-10-02-schluessel-merken-design.md](../../docs/superpowers/specs/2026-10-02-schluessel-merken-design.md).

- **Der gemerkte Schlüssel einer Kostenart ist der ihrer Positionen im Vorjahr desselben Objekts**,
  abgeleitet, ohne eigene Tabelle. Was „derselbe Schlüssel“ heißt, steht einmal in
  [shared/allocation.ts](../../shared/allocation.ts), weil Vorschlag (costForm.ts) und Hinweis
  (`key.changed-from-previous-year`, `hint`) dasselbe meinen müssen. Widersprechen sich die
  Vorjahrespositionen, kein Vorschlag. Bei breiten Kostenarten (`BROAD_CATEGORIES`) zählt nur die
  Vorjahresposition mit derselben Beschreibung (`comparablePrevious`). Eine KI-Zeile mit gemerkten
  Teilnehmern oder Direktzuordnung ist nie vorab angehakt. Bei Heizung nennt der Hinweis § 6 Abs. 4
  HeizkostenV. Der Schnappschuss trägt `previousCostItems` (verteilt wird davon nichts).
- **„Aus dem Vorjahr übernehmen“ lebt nur im Browser** ([client/src/carryOver.ts](../../client/src/carryOver.ts)):
  keine Entwürfe in der Datenbank. Gespeichert wird über `buildCostItemBody`; Betrag, §35a-Anteil,
  Kosten der Gemeinschaft und Beleg kommen nie mit. Die Summe der MEA kommt bis #102 von der zuletzt
  erfassten Position „laut Gemeinschaftsabrechnung“ (`lastExternalBasis`).

## Doppelte Kostenpositionen

Ob eine Position dieselbe Rechnung sein könnte, steht **einmal** in
[shared/duplicates.ts](../../shared/duplicates.ts) (`sameCostCandidates`): Objekt, Jahr, Kostenart;
bei breiten Kostenarten (`LOOSE_CATEGORIES`) zusätzlich ähnliche Beschreibung oder gleicher
Rechnungssteller. Eine Ausnahme (#721): Direktzuordnungen an verschiedene Wohnungen sind nie dieselbe Rechnung
(`separateUnits`, nur wenn beide Seiten Schlüssel und Wohnung kennen). „Heizung und Warmwasser“ zählt seit #757 wie eine
breite Kostenart (`heatingLinked`): ähnliche Beschreibung oder gemeinsamer Rechnungssteller verbinden, dazu gleicher
Betrag und zwei Positionen, die beide Brennstoff sein können (`mayBeFuel`: Teil `fuel`, ohne Teil eine Beschreibung der
Art Brennstoff nach `heatingKindOf` in shared/heatingKind.ts, oder ohne Teil und ohne erkennbare Art). Unbekannt zählt
mit (Durchsicht von #757), weil die Belegbuchung ohne Betrag fragt und Heizpositionen ohne Teil anlegt; Abschläge gegen
Jahresrechnung und brutto gegen netto (Durchsicht von #721, M2) fragen so weiter. Still bleiben nur zwei Positionen, von
denen eine erkennbar kein Brennstoff ist (anderer Teil, Wartung, Schornsteinfeger, Messdienst, Betriebsstrom), mit
verschiedenem Rechnungssteller, nicht ähnlicher Beschreibung und anderem Betrag; mit demselben Rechnungssteller fragen auch
Wartung und Reparatur weiter. Zwei Lieferungen eines gelieferten Brennstoffs (Heizöl, Pellets, Flüssiggas, Holz, Kohle)
mit verschiedenem Betrag verbindet nichts außer demselben Betrag, wenn beide verschiedene Rechnungsdaten tragen oder mit
verschiedenen Lieferungen verknüpft sind (`separateDeliveries`, Praxistest 0.22); die Schätzung aus dem Vorjahr hat beides
nicht und fragt weiter. „Wasser/Abwasser“ verbindet seit #895 ebenfalls nur, was etwas gemeinsam hat (`waterLinked`),
in dieser Reihenfolge: Betrag ≠ 0, ähnliche Beschreibung, dieselbe Leistung nach `waterServices` (Frisch-/Kalt-/
Trinkwasser, Schmutzwasser/Abwasser/Entwässerung, Niederschlagswasser; Ergänzungsstrich zählt, ein alleinstehendes
„Wasser“ trifft jede), zuletzt der Rechnungssteller. Nur ihn heben erkennbar verschiedene Leistungen und, wenn beide ihn
kennen, ein anderer Schlüssel wieder auf (Durchsicht von #895: die Schätzung nach Fläche gegen die Rechnung nach Zähler
fragt weiter).
Die Regel findet nur Kandidaten, entscheiden tut der Vermieter. Sie fragen
`alreadyCarried`, der Vorschlag jeder Zeile einer Auswertung (`describeAssessment`, nicht vorab
angehakt), das Kostenformular beim Anlegen („Stattdessen … bearbeiten“) und der Hinweis
`cost.possible-duplicate`. Dieser kommt nur, wenn eine Position der Gruppe keinen Beleg hat und
(a) eine andere einen hat oder (b) schon das Vorjahr Positionen dieser Art hatte und das Jahr
mehr davon hat. Gezählt wird
im Jahr des Belegs (`detected_year`), nicht im gewählten.

Gezählt wird **je Rechnung** (#455): Die Teile einer Quelle sind eine Rechnung (`invoiceOf`), im selben Zeitraum melden sie
einander nicht. Belegt ist eine Rechnung, wenn ein Teil in irgendeinem Zeitraum den Beleg trägt (`receiptedSources`; der
Schnappschuss trägt `receiptedSources`, weil er sonst nur seinen Zeitraum sieht). Dieselbe Regel gilt für Belegabdeckung,
Abzeichen, Cockpit und Belegmappe (`isItemCovered` mit `partsBySource`); „Hier beheben“ führt nie zu einem Teil einer
belegten Rechnung. Die Kostenliste zeigt unter einem Teil „Teil von N“. Bei der Belegbuchung ist ein Teil kein Ziel zum
Verknüpfen (`formOnly`, `part`): Die Zeile wird verworfen, wenn der Teil stimmt. Lösen lässt seinen Betrag stehen. Das Steuer-ZIP folgt derselben Regel (#469, siehe Belegordner).

Ist eine aufgeteilte Rechnung an der Gruppe beteiligt, richtet sich der Rat nach der Quelle, nicht nach der Zahl der
Teile im Zeitraum (die übrigen sieht die Gruppe nicht): nie „setzen Sie ihren Betrag auf den der Rechnung“, gelöscht
wird eine aufgeteilte Rechnung nur mit allen Teilen, auch denen in anderen Zeiträumen, das gilt für beide Seiten. Als
aufgeteilt zählt `isInvoicePart`, also auch ein alter Teil ohne Quelle. Ohne Teil in der Gruppe bleibt der Wortlaut.
Zwei Positionen, deren Leistungszeiträume beide angegeben sind und sich nicht überschneiden, verbindet
`possibleDuplicates` nicht (`separateService`; die Versicherung Juli bis Juni, zwei Jahre nacheinander); verbindet sie
eine dritte ohne Leistungszeitraum, führt „Hier beheben“ zu der Rechnung ohne Beleg, die zu allen anderen passt;
passt keine und gibt es mehrere ohne Beleg, zur ersten, und der Rat sagt bei einer aufgeteilten „eine der Rechnungen ohne
Beleg“ statt „die Rechnung ohne Beleg“ (#471; ohne Teil bleibt der Wortlaut). „Betrag prüfen“ im Belegordner nennt bei
einem alten Teil ohne Quelle die Zeiträume und die Beschreibung, unter denen die übrigen Teile stehen.
`sameCostCandidates` und damit Kostenformular und Belegbuchung fragen weiter ohne Leistungszeitraum.

## Belegbuchung (#170)

Entwurf: [docs/superpowers/specs/2026-10-02-belegbuchung-design.md](../../docs/superpowers/specs/2026-10-02-belegbuchung-design.md).
Eine Rechnung landet genau einmal in den Kosten, weil **der Server bucht, nicht die Seite**.

- **Eine Auswertung ist ein gespeicherter Gegenstand** (`assessments`, `assessment_lines`), eine je
  Beleg, gespeichert nur nach Erfolg der KI (ein Abbruch speichert nichts). Der Zustand einer Zeile
  wird **abgeleitet** (`lineState`): ohne `cost_item_id` offen oder verworfen, mit ihr angelegt oder
  verknüpft; `ON DELETE SET NULL` macht Zeilen einer gelöschten Position wieder offen.
- **Zeilennummern kommen aus einer Hochwassermarke** (`next_idx`) und werden nie wiederverwendet;
  die Routen sprechen Zeilen über sie an. Erneutes Auswerten ersetzt nur offene und verworfene
  Zeilen. Kommen dabei Zeilen **neben gebuchten** hinzu, tragen sie `reassessed`: Die aus diesem
  Beleg gebuchten Positionen sind ihre Kandidaten, gleich welcher Kostenart, die Zeile ist rot, und
  Anlegen wie Verknüpfen brauchen `despiteCandidates` (sonst Rückfrage bzw. 400). Für die erste
  Auswertung gilt das nicht.
- Weitere Spalten: `detected_year` (Ampel „Rechnungsjahr ≠ Zieljahr“), `requested_year` (weicht
  `year` ab, ist die Zeile gelb, nicht vorab angehakt und nicht in „Alle grünen übernehmen“),
  `amounts_adjusted`/`labor_from_total`, `category_guessed` (gelb).
- **Planen ist eine reine Funktion** (`planBooking` in [bookingPlan.ts](bookingPlan.ts)), Buchen
  führt die Schreibliste in einer Transaktion aus ([db/booking.ts](db/booking.ts)).
- **Summenregel**: Der Betrag einer Position mit Zeilen ist die Summe **aller** ihrer Zeilen über
  alle Belege; der §35a-Lohn die Summe der gelesenen, und nennt keine einen, wird ein vorhandener
  entfernt. Schätzung, Handbetrag und ungelesener Beleg werden ersetzt, die Vorschau sagt es
  vorher. Ziele nur im Objekt und Jahr der Auswertung; `amounts` und `external` sind keine Ziele
  („Position öffnen“). **Gutschriften werden nie verrechnet**: Gutschrift-Positionen sind keine
  Ziele, eine Gutschrift-Zeile hat nur Gutschriften als Kandidaten.
- **Eine Rechnung mit vielen Zeilen als eine Position**: Die aus dieser Auswertung gebuchten Positionen sind für ihre
  übrigen Zeilen keine Kandidaten (keine Doppelung, keine Farbe, keine Rückfrage), aber Ziele zum Verknüpfen
  (`LineSuggestion.sameReceipt`): nur im Zeitraum der Buchung, nie eine Gutschrift (Position oder Zeile), nie `amounts`,
  `external`, ein Teil einer aufgeteilten Rechnung oder eine Position mit einem Beleg gleichen Inhalts, also nur, was der
  Planer annimmt. Bei einer `reassessed`-Zeile
  bleiben sie Kandidaten mit Rückfrage und stehen dort nicht noch einmal.
- **Hängt der Beleg (oder einer gleicher Prüfsumme) schon von Hand an einer Position**, ist sie
  Kandidat jeder seiner Zeilen, gleich welcher Kostenart (`lineCandidates`): rot, Anlegen nur mit
  Bestätigung. Derselbe Beleg kann nicht zweimal an dieselbe Position.
- Beim Lösen einer Zeile wechselt der Beleg der Position nur, wenn der gelöste ihr Beleg war.
  Verwerfen ergibt einen Hinweis je Zeile. **Ein Teil einer aufgeteilten Rechnung** (`isInvoicePart`) behält beim
  Lösen seinen Betrag (die Summe der übrigen Zeilen wäre die ganze Rechnung); die Vorschau sagt es.
- **Eine Zeile wird nie zweimal gebucht**: „genau so gebucht“ ist Erfolg ohne Änderung
  (Doppelklick, Wiederholung), **jede Abweichung 409 mit aktuellem Stand**. Die Vorschau trägt eine
  Marke (`token`, SHA-256 über `tokenSource`); weicht der Stand ab, 409 mit neuer Vorschau. Gebucht
  wird immer im Objekt der Auswertung. **Objekt und Jahr sind nach der ersten gebuchten Zeile fest**
  (`placeAssessment` → 409); bis dahin ziehen sich Posteingang und Auswertung Jahr und Objekt
  gegenseitig nach.
- **Einheit beim Buchen** (#932): `LineFields.taxUnitId` macht eine nicht umlagefähige Zeile (`showsTaxUnitField`) zur
  Direktzuordnung wie „Betrifft (für die Steuer)“ im Formular (`lineDraft`); ein gemerkter Schlüssel tut das weiterhin
  nie (#163). Eine Einheit außerhalb des Objekts der Auswertung ist ein Fehler der Vorschau, nie still „ganzes Gebäude“;
  bei anderen Kostenarten fällt die Angabe weg.
- **Prüfungen in shared/**: `amountProblem`, `costItemBody` (shared/costItem.ts), Ampel und
  Vorauswahl (shared/assessment.ts), Kostenarten (shared/categories.ts). `POST`/`PUT /api/costItems`
  prüfen noch nicht damit.
- **Verlauf**: Der Eintrag einer Buchung nennt, was sie getan hat („Beleg gebucht (1 Zeile angelegt)“, „… (13 Zeilen
  verknüpft)“; `bookingTitle` in bookingPlan.ts, `retitleCurrentGroup` in der Route): Die Oberfläche bucht eine Rechnung
  mit vielen Zeilen in zwei Schritten zu einer Position, und „Rückgängig“ nimmt nur den obersten zurück.
- **Routen**: `/api/extract` und `/api/intake` liefern `assessment`; `GET /api/assessments`,
  `GET`/`PUT …/:id`, `POST …/plan`, `POST …/book`. `GET /api/uploads` nennt `bookedItemIds` und
  `bookedCents`; ein nur über eine gebuchte Zeile verknüpfter Beleg zählt als verknüpft
  (Posteingang, Abdeckung, Mappe, Steuer-ZIP, Löschsperre, Belegkopien der Abrechnung über
  `filesOfItem` in client/src/costPeriods.ts, #470). Fehlt die Datei einer Auswertung, fehlt
  sie in der Liste, und `plan`, `book`, `PUT` antworten 404.
- **E-Rechnung** (#189, Entwurf docs/superpowers/specs/2026-11-09-e-rechnung-design.md, Leser in
  [eInvoice/](eInvoice)): Der Browser schickt das XML aus einem ZUGFeRD-PDF als Datei-Feld `eInvoiceXml` (Arbeitsspeicher,
  nie gespeichert, `IN_MEMORY_FIELDS`); `/api/intake` und `/api/extract` lesen es mit `readEInvoice` **vor** jeder Frage an
  ein Modell. `read`: `toExtraction(normalizeAmounts(raw))` und `rememberAssessment` mit `source: 'e-rechnung'`,
  `invoiceNumber`, `eInvoiceNotes`, je Zeile `laborGuessed`; Verlauf „Beleg aus der E-Rechnung übernommen“. `refused`: der
  KI-Weg wie bisher, der Grund in `eInvoiceRefusal` der Antwort und als Notiz an der Auswertung (`source: 'ki'`). Spalten
  `assessments.source`/`invoice_number`/`e_invoice_notes`, `assessment_lines.labor_guessed` (Schritte 0095/0096, ohne
  Angabe eine KI-Auswertung). Ampel in `suggestLine`: jede Notiz rot außer einer, die nur informiert (`informsOnly` in shared/assessment.ts: heute allein die
  zu bezahlten Abschlägen, BT-113, denn die Zeilen ergeben den Gesamtbetrag und fast jede Jahresrechnung eines Versorgers
  trägt sie; sie macht **gelb und nie vorab angehakt**, weil einzeln gebuchte Abschläge sonst doppelt zählten und in einem
  anderen Zeitraum oder unter anderer Kostenart kein Kandidat warnt; sie steht einmal als Hinweis an der Auswertung; im
  Zweifel ist eine Notiz keine Information, auch der Grund einer Ablehnung bleibt rot), `laborGuessed` gelb und nie vorab angehakt, gleiche
  Nummer und gleicher Steller in einem anderen Beleg rot (`otherInvoices`, über alle Objekte). **Reine XML-Datei** (PR 3):
  Der Filter lässt `.xml` nur auf `/api/upload`, `/api/intake`, `/api/extract` durch (`E_INVOICE_XML_ROUTES`,
  `carriesScript` mit `eInvoiceXml`), `checkXmlReceipt` liest danach den Inhalt (`isEInvoiceDocument`) und löscht alles
  andere vor der Zeile in `uploads`; gespeichert als `application/xml` (`storedTypeOf`), ausgeliefert nur als Download.
  Eingang und Extract lesen eine XML-Datei selbst (`eInvoiceOf`), nie die KI; nicht übernommen antworten sie mit
  `kept: true` und Grund `e-invoice`. `GET /api/e-invoice/:file` liefert `EInvoiceView` (Modell in shared/types.ts) für
  die Rechnungsansicht `?e-rechnung=` der Oberfläche (client/src/eInvoiceView.ts, Links über `receiptHref`), die auch die
  Seiten für Vorschau, Belegkopien und Mappe setzt (client/src/eInvoicePdf.ts).
  **Schreiben** (#316, Stufe 0, noch ohne Aufrufer): `writeCii` in [eInvoice/write.ts](eInvoice/write.ts) schreibt eine
  Rechnung im Kernformat der EN 16931 in CII (`EN16931_SPEC_ID`), Elemente in der Reihenfolge des Schemas, und wirft bei
  einem Betrag, der kein ganzer Cent ist, und bei jedem Verstoß aus `en16931Violations` (BR-02, -06, -07, -09, -11, -16,
  -25, BR-CO-04, -10, -13, -14, -15, -16, -17 für Gruppen E, -18, -25, -26, BR-S-01, -02, -05, -08, -09, BR-E-01, -02,
  -05, -08, -09, -10; Texte aus dem Schematron der CII). Steuerzeichen, die XML verbietet, fallen beim Schreiben weg. BR-CO-26 verlangt Kennung (BT-29) oder USt-IdNr. (BT-31); die Steuernummer (BT-32)
  genügt nur für BR-S-02/BR-E-02. Gegenprobe ist `readModel`, der dafür BT-22, BT-24, BT-32 und BT-120 liest
  (e-invoice-write.test.ts); die Prüfung mit einem öffentlichen Prüfwerkzeug gehört in die Durchsicht, nie in einen Test.
- **Oberfläche**: im Eingang (seit #765 die einzige Ablage, die Seite Kosten verweist dorthin)
  ([AssessmentReview.tsx](../../client/src/components/AssessmentReview.tsx), Logik in
  [client/src/assessment.ts](../../client/src/assessment.ts), Warteschlange `useEvaluationQueue`).
  „Alle grünen übernehmen“ bucht je Auswertung nacheinander. jsdom-Tests rechnen mit dem echten
  Planer ([client/src/testing/fakeBooking.ts](../../client/src/testing/fakeBooking.ts)); für Praxislauf
  und Browserprobe gibt es [scripts/fake-ollama.mjs](../../scripts/fake-ollama.mjs).

## Testgriffe

Nur für Tests, ein Nutzer setzt sie nie:

- **`NKA_TEST_ASSESSMENT_DELAY_MS`** verzögert das Speichern einer Auswertung (Abbruch zwischen
  Antwort der KI und Speichern).
- **`NKA_TEST_TODAY`** (JJJJ-MM-TT) fixiert die Uhr des Servers (`today()`, testToday.ts), damit
  Prüfbestände mit festen Jahren nicht an einem Datum kippen. Wirkt nicht auf den Browser; die
  Konsole nennt ihn beim Start, ein ungültiges Datum bricht den Start ab.
- **`NKA_TEST_IDS=seq`** vergibt fortlaufende Kennungen im selben Format (16 Hexziffern, [ids.ts](ids.ts)),
  damit der Beispielbestand für README-Bilder und Browserlauf in jedem Lauf gleich ist; bei Gleichstand
  entscheidet die Kennung über den Rest-Cent. `startServer` in scripts/demo-stock.mjs setzt ihn. Der Zähler beginnt je
  Prozess bei 1, also nur auf einem leeren, einmal gestarteten Datenordner; die Konsole nennt ihn beim Start. Unter
  `seq` gewinnt bei Gleichstand immer der zuerst angelegte Datensatz, im Betrieb ein zufälliger.
- `NKA_TEST_START_DELAY_MS`, `NKA_TEST_FREE_BYTES`: siehe scripts/CLAUDE.md bzw. db/CLAUDE.md.
- **`NKA_TEST_SESSION_MINUTE_MS`** (#774) verkürzt die Minute der Abmeldezeit (1000: 15 Minuten dauern 15 Sekunden),
  für die Prüfung im Browser. Die Höchstdauer von 8 Stunden bleibt.
- **`NKA_TEST_PAIRING_SECONDS`** (Kopplung, #528) verkürzt die Gültigkeit eines Kopplungscodes (sonst 10 Minuten).
  Koppeln, Trennen und die Rückfrage des Fensters steuert dessen Selbstprüfung (`MIETFUCHS_SELFTEST_PAIR` und
  Geschwister, scripts/CLAUDE.md, Programmfenster).
- **`NKA_TEST_STORE=1`** (Umzug, #517) neben `NKA_RUNTIME=desktop`: der Umzug wie aus dem Store (Ortsdatei nur lesen).
- **`NKA_TEST_COPY_DELAY_MS`** (Umzug, #517) wartet nach jeder kopierten Datei, damit ein Test Fortschritt und
  Abbrechen sieht.
- **`NKA_TEST_HOME`**, **`NKA_TEST_LOCATIONS_FILE`**, **`NKA_TEST_OLD_PORT`** (Umzug, #517): Heimatordner für Suche und
  Ortsdatei, die Ortsdatei selbst und der Port der alten Fassung (sonst 3001). **Mit `CI` und ohne `NKA_TEST_HOME` wird
  weder gesucht noch die Ortsdatei gelesen** (`relocationHome`), damit kein Test den echten Benutzerordner liest.

## Berechnungs-Engine

[calc.ts](calc.ts), das Herzstück. Heizungsregeln (Betriebsstrom, Contracting, § 5a, Mieter heizt
selbst) stehen in [docs/heizung.md](../../docs/heizung.md).

### Nicht vereinbart (#258)

`CostItem.notAgreedTenancyIds` (Mieter, die die Kosten laut Vertrag nicht tragen) und `namedTenancyIds`
(bei „Sonstige“: im Vertrag genannt) liegen in `cost_item_contract`. Der Anteil eines nicht
vereinbarten Mietverhältnisses geht als `LandlordReason` `notAgreed` an den Vermieter; die Einheit
bleibt im Verteilschlüssel, **der Anteil fällt nie auf die anderen Mieter** (Zufallsinvariante in
calc.test.ts). Der Server lehnt beide Listen bei Heizung, Nicht umlagefähig und Rücklage ab.
Hinweise: `allocation.not-agreed` (nur Info), `allocation.other-unanswered` (färbt das Cockpit).

### Kleinreparaturklausel (#982)

Entwurf mit Fundstellen: docs/superpowers/specs/2026-12-18-kleinreparatur-design.md. Am Mietverhältnis `smallRepair`
(`SmallRepairClause`, wie im Vertrag), an einer Position „Nicht umlagefähig“ `smallRepair` (`SmallRepairAssignment`:
Mietverhältnis und Tag der Reparatur; was der Mieter gezahlt hat, steht seit #1035 als Zahlung der Art `tenantClaim` im
Mietkonto, siehe „Sonstige Forderungen“). Die Betriebskostenabrechnung liest beides nicht (Reparaturen
sind keine Betriebskosten, § 1 Abs. 2 Nr. 2 BetrKV); ohne Angabe ändert sich nichts.

- **Rechnung** ([shared/smallRepair.ts](../../shared/smallRepair.ts), `smallRepairYear`): je Mietverhältnis und
  Kalenderjahr des Tags der Reparatur, Reihenfolge Tag, kleinerer Betrag, Kennung (wie die Vorschau vor dem Speichern). Der
  Nettobetrag zählt nur, wenn das zugeordnete Mietverhältnis am Tag der Reparatur steuerpflichtig vermietet ist (Stufe mit
  Option oder Stellplatz mit Umsatzsteuer im Monat, `smallRepairTaxedOn`), sonst brutto, auch wenn die Position ihre Steuer
  nennt (`smallRepairBase`; § 15 Abs. 2 Satz 1 Nr. 1 UStG). Gewerbe am Tag der Reparatur (steuerpflichtig oder Einheit
  Gewerbe, Stellplatz, Lager, `smallRepairCommercialOn`; die Hinweise zur Klausel fragen `smallRepairCommercial` über das
  ganze Mietverhältnis) rechnet nach dem Vertrag, ohne Jahresgrenze der volle Betrag bis zur Grenze je
  Reparatur (Grund `commercial`). Über der Grenze je Reparatur trägt der Mieter nichts
  (BGH VIII ZR 91/88, keine Beteiligung an teureren Reparaturen), sonst bis zur Jahresgrenze; ohne Jahresgrenze nichts
  (unwirksam); Betrag und Anteil zusammen: der kleinere. Die Jahresmiete zählt nur die Monate des Mietverhältnisses
  (`rateInMonth`), bei `gross` samt Vorauszahlungen.
- **Wächter** (`guardSmallRepair` in repository.ts): nur „Nicht umlagefähig“, keine aufgeteilte Rechnung (`sourceId`),
  Mietverhältnis im selben Objekt; eine neue oder geänderte Zuordnung braucht die Klausel und einen Tag innerhalb des
  Mietverhältnisses (eine gespeicherte bleibt, auch wenn die Klausel später fällt, und trägt dann `noClause`). Eine Wohnung
  oder ein Mietverhältnis mit zugeordneter Kleinreparatur wechselt das Objekt nicht (`guardUnit`, `guardTenancyMove`);
  `crossPropertyViolations` prüft es beim Wiederherstellen und Rücksprung.
- **Warnungen** (`smallRepairClauseNotes`): über `practice.small-repair-per-repair` (100 €) bzw.
  `practice.small-repair-year-percent` (über 8 %: keine gesicherte Obergrenze, gehalten bis 8 %) mit gelesenen Fundstellen,
  ohne Jahresgrenze unwirksam, je mit dem Zusatz zum vorformulierten Vertrag; bei Gewerbe nur der Hinweis, dass die Urteile
  Wohnraum betreffen, bei Option zur Umsatzsteuer § 10 Abs. 1 Satz 2 UStG. Mietfuchs rechnet nach dem Vertrag und berät nicht.
- **Doppelzählung** (`smallRepairDoubleCount`, Durchsicht M2): Auch mit dem Ziel „Forderung“ im Kontoabgleich (#1035) kann
  dieselbe Überweisung zusätzlich als Miete erfasst sein; eine
  Mietzahlung desselben Mietverhältnisses in Höhe des gezahlten Betrags (Summe der Zahlungen auf die Reparatur) bis 14 Tage
  um die letzte dieser Zahlungen, in deren Monat
  mehr Miete einging als geschuldet (`monthSoll`), steht als Verdacht an Position und Übersicht (`doubleCount`); der Satz
  rät zu prüfen, nicht zu löschen.
- **Wechsel des Abrechnungszeitraums** (Integrationsdurchsicht S1, db/periodChange.ts): Eine Position mit Zuordnung wird
  nie nach Tagen geteilt und steht in keiner Gruppe; sie geht ganz in den Zeitraum ihres Rechnungsdatums (ohne Datum: Tag
  der Reparatur, außerhalb des bisherigen Zeitraums an dessen Rand), mit Zuordnung und Zahlung, geschrieben wie `regrows`.
  Die Vorschau nennt sie unter `moves` mit `note` (`smallRepairMoveText`), die Oberfläche zeigt den Satz statt des Teilens.
- **Kostenart wechseln**: Mit dem Wechsel fällt die Zuordnung weg; eine unbezahlte nennt `notes` in der Antwort von
  `PUT /api/costItems/:id`. Solange Zahlungen auf die Reparatur zeigen, sind Kostenart wechseln, Zuordnung entfernen,
  anderem Mietverhältnis zuordnen (`guardSmallRepair`) und Löschen (`costItemCollection.remove`, also auch gemeinsames
  Löschen und Zusammenführen) 409 mit Satz (`SmallRepairPaidError`).

- **Route** `GET /api/small-repairs?property=&year=`: je Mietverhältnis mit Klausel oder Reparatur im Jahr die Zeilen,
  angerechnet, verbleibend, bezahlt und offen, mit Warnungen; die Stammdaten zeigen sie je Jahr beim Mietverhältnis.
  `GET /api/tenancies/:id/dependents` zählt die Zuordnungen (`smallRepairs`, `smallRepairsPaid`) für die Löschfrage.
- **Steuer** (`smallRepairIncome`, `taxReportFor`): Die Erstattung ist Einnahme in Höhe der Zahlungen auf die Reparatur
  im Jahr ihres Datums, nie der gerechnete Anteil (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG), `received.smallRepairCents`, in
  `totalCents` (Zeile 32) enthalten (Invariante in invariant-steuer-zufluss.test.ts); die Reparatur bleibt Werbungskosten.
  Gesamtsicht, Einnahmen.csv und Steuerseite zeigen eine eigene Zeile ohne Nummer des Vordrucks.
- **Seit #1035** steht der Anteil als Forderung im Mietkonto (Abschnitt „Sonstige Forderungen“); `paidOn`/`paidCents`
  gibt es nicht mehr (Schritte 0155 bis 0157).

### Sonstige Forderungen (#1035)

Entwurf: docs/superpowers/specs/2026-12-19-forderungen-design.md. Eine Zahlung der Art `tenantClaim` trägt die Bestimmung
`designatedClaim` (`kleinreparatur:<Position>`, Form in [shared/claims.ts](../../shared/claims.ts)), Pflicht, nie mit Monat
oder Baustein. **Der Bestand trennt sie**: `Stock.payments` liest alle anderen Arten, `Stock.claimPayments` nur diese
(zwei Leser in `STOCK_READERS`). Tilgung, Mietkonto, Abrechnung, offene Posten, Anschreiben, „als bezahlt markieren“ und die
Mieteinnahmen der Steuer sehen sie deshalb nicht; `readPayments` im Repository liest alle.

- **Stand** ([tenantClaims.ts](tenantClaims.ts), `tenantClaimsView`, `GET /api/tenant-claims?property=`): je Forderung
  Betrag (`tenantCents` der Kleinreparatur), Zahlungen und offen; `stale` sind Zahlungen, deren Ziel fehlt (bleiben gebucht).
  Offen unter 0 ist zu viel gezahlt (etwa nach einer später erfassten früheren Kleinreparatur desselben Jahres): Mietkonto
  und Zahlungsfenster sagen „zu viel gezahlt, zu erstatten“ („Erstattung anlegen“: negative Zahlung derselben Art), die Aufstellung zum Auszug nennt es als Schuld des Vermieters
  und rechnet es gegen offene Forderungen (bewegt kein Geld), und es hält den Ordner („Kann weg“) wie eine offene Forderung.
  `GET /api/payments` liefert beide Arten, `GET /api/bank/tenant-claims` die Forderungen aller Objekte für den Kontoauszug.
  Eine Zahlung aus einer Verrechnung der Kaution (`depositPaymentIds`) trägt in `payments` `fromDeposit` (#1083); Mietkonto
  und Unterlagen sagen dann „mit der Kaution verrechnet“ (`claimRowView` in client/src/tenantClaimsView.ts).
- **Prüfen** (`claimDesignationProblem` in repository.ts, ebenso `planBankLinks`): Bestimmung in gültiger Form, Ziel
  vorhanden und am Mietverhältnis der Zahlung.
- **Kontoauszug** (bank/match.ts): gelb, wenn der Betrag genau dem offenen Rest genau einer Forderung entspricht und nicht
  Soll oder Teil davon ist; reserviert wie eine Nachzahlung (`readBankState`); Regel 4 übernimmt Art und Bestimmung einer
  erfassten Forderungszahlung. `openTenantClaims` liefert auch zu viel gezahlte (offen unter 0): Ein Ausgang in genau
  dieser Höhe ist gelb die Erstattung (Art Forderung, vor dem Guthaben der Abrechnung, nicht bei „Kaution“ im Zweck oder
  in Höhe der nach dem Auszug liegenden Kaution). Regel 4 gilt auch für Ausgänge und steht dort vor allem anderen; eine
  erfasste Erstattung (negative Forderungszahlung) wird gelb verknüpft (`existingPayment`), nie neu angelegt. Im Client
  bietet `targetOptionsFor` „Forderung“ beim Ausgang nur mit einer zu viel gezahlten Forderung am Mietverhältnis an, und
  „Für Forderung“ zeigt beim Eingang nur offene, beim Ausgang nur zu viel gezahlte (`claimDesignationOptions`).
- **Steuer**: `received.smallRepairCents` zählt die Zahlungen auf `kleinreparatur:` eines Mietverhältnisses des Objekts im
  Jahr ihres Datums, auch wenn die Position fehlt (`smallRepairIncome`).
- **Aufbewahrung**: Zahlungen auf Forderungen verlängern die Frist, offene Forderungen halten den Ordner.
- **Gespeicherte Forderung** (#900, Tabelle `tenant_claims`, `Stock.tenantClaims`, Prüfungen in
  [db/tenantClaims.ts](db/tenantClaims.ts)): Art `damage` | `key` | `arrears` | `other`, Tag, Betrag (> 0), Grund
  (Pflicht), wahlweise ein Schaden desselben Objekts, `taxable` (Vorgabe ja), Notiz; Bestimmung `forderung:<id>`. Routen
  `POST /api/tenant-claims`, `PUT`/`DELETE /api/tenant-claims/:id` (Mietverhältnis bleibt; Löschen mit Zahlungen 409).
- **Mietrückstand aus einem anderen Programm** (`arrears`): nur, solange das Objekt kein Mietkonto führt (keine positive
  Mietzahlung, `keepsRentLedger`), sonst 409; fängt das Mietkonto später an, trägt die Forderung `superseded`, ihr offener
  Betrag ist 0, sie zählt nirgends. Keine Zahlung darauf (400), kein Ziel im Kontoauszug, keine Auswahl im Zahlungsfenster.
- **Kaution**: eine Verrechnung mit Zweck „Schaden“ oder „Sonstiges“ und `designatedClaim` legt eine gebundene Zahlung der
  Art `tenantClaim` an (db/deposits.ts, wie Miete und Abrechnung); `readDepositEntries` liest die Bestimmung von dort.
- **Steuer** (`claimIncome` in shared/claims.ts): `forderung:` steuerbar oder fehlend in `received.claimCents` (Zeile 32,
  in `totalCents`), nicht steuerbar in `claimsNotTaxedCents` (nur Hinweis). Grund: Ersatz von Werbungskosten ist Einnahme
  im Jahr des Zuflusses (§ 8 Abs. 1, § 11 Abs. 1 EStG), auch über die Kaution (BFH IX R 48/96); echter Schadensersatz für
  einen Wertverlust, der nicht beseitigt wird, ist keine Einnahme (außer nach einer AfaA), das entscheidet der Vermieter an
  der Forderung. Eine Verrechnung der Kaution (`depositPaymentIds`) zählt immer, gleich wie `taxable` steht (BFH IX R
  48/96, Leitsatz 2, Rn. 15). Nie in
  der Umsatzsteuer (echter Schadensersatz ist kein Entgelt).
- **Objekt**: `guardUnit`, `guardTenancyMove` und `crossPropertyViolations` kennen `damage_id` wie die Kleinreparatur.
- **Verjährung** (#1071, [shared/claimLimitation.ts](../../shared/claimLimitation.ts), `TenantClaimView.limitation`, nur
  solange offen über 0 und nicht abgelöst): Schaden und Schlüssel `return`, sechs Monate (`bgb.return-claims-months`,
  § 548 Abs. 1 BGB) ab `Tenancy.returnedOn` („Wohnung zurückerhalten am“, Spalte `returned_on` ohne Bedingung, Schritt
  0160; Form und „nicht vor dem Einzug“ prüft `guardTenancy`, read.ts liest nur ein gültiges Datum), sonst ab dem
  Mietende, ohne beides kein Datum; Ende über `eventPeriodEnd` (§§ 187, 188), ohne § 193. Kleinreparatur und Sonstiges
  `either`: beide Daten, zusätzlich das Jahresende drei Jahre nach dem Jahr der Forderung (§§ 195, 199,
  `bgb.regular-limitation-years`); erinnert wird an das frühere (§ 548). Mietrückstand `regular` ohne Datum (je Monat
  verschieden). **Hemmung und Neubeginn (§§ 203, 204, 212) kennt Mietfuchs nicht**: das früheste denkbare Ende, die Sätze
  sagen „sofern nicht gehemmt“. In „Demnächst fällig“ und im Kalender die Art `claimLimitation`
  (`claimLimitationItems` in upcomingDeadlines.ts; Fenster wie die übrigen, abgelaufen bis `CLAIM_LIMITATION_LOOKBACK_DAYS`
  (90) zurück; `upcomingOf` reicht die Forderungen aus `onStock(…, 'tenantClaims:<Objekt>')`), Titel „Forderung verjährt,
  <Wohnung>“ ohne Mieter und Betrag, Mieter und Forderung nur mit Namen.
- **Schreiben an den Mieter** (#1071): nur Oberfläche (client/src/claimLetter.ts, `ClaimLetterDrawer`), aus der Antwort von
  `GET /api/tenant-claims`; keine Route, nichts gespeichert.

### Mieter mit Hauswarttätigkeiten (#830)

Am Mietverhältnis `caretakerTasks` (je Eintrag Art `Gebäudereinigung`, `Straßenreinigung` oder `Gartenpflege`, ab
und wahlweise bis Monat, shared/caretaker.ts; Tabelle `tenancy_caretaker_tasks`), an der Kostenposition
`doneByCaretaker` (`cost_item_caretaker`) und am Mietverhältnis `caretakerFees` (Staffel je Monat wie die direkt gezahlten Kosten,
`tenancy_caretaker_fees`, Schritt 0116). Ohne Angabe rechnet alles wie vorher (Golden-Tests unverändert).

- **Rechtslage, gelesen am 05.12.2026** (gesetze-im-internet.de, BGH-Leitsätze): Umlegbar sind nur Kosten, die dem
  Eigentümer laufend **entstehen** (§ 556 Abs. 1 BGB, § 1 Abs. 1 Satz 1 BetrKV). Fiktive Kosten nach § 1 Abs. 1 Satz 2
  BetrKV gibt es nur für Sach- und Arbeitsleistungen **des Eigentümers** (BGH VIII ZR 41/12 vom 14.11.2012: dann die
  fiktiven Kosten eines Dritten ohne Umsatzsteuer). Die eigene Arbeit des Mieters ist keins von beidem: Für ihn entsteht
  nichts, also trägt er die Kostenart nicht. **Dass sein Anteil beim Vermieter bleibt** und nicht auf die übrigen fällt,
  ist eine Auslegung nach dem Grundsatz zum Leerstand (BGH VIII ZR 159/05) und dieselbe Regel wie „nicht vereinbart“;
  nicht ausdrücklich entschieden. Die Vergütung ist Hauswartkosten nach § 2 Nr. 14 BetrKV (Vergütung, Sozialbeiträge,
  geldwerte Leistungen), soweit nicht Instandhaltung, Instandsetzung, Erneuerung, Schönheitsreparaturen oder
  Hausverwaltung; diese Anteile sind nachvollziehbar herauszurechnen, ein pauschaler Abzug genügt nicht (BGH VIII ZR
  27/07 vom 20.02.2008). Soweit der Hauswart Arbeiten nach § 2 Nr. 2 bis 10 und 16 erledigt, dürfen deren
  Arbeitskosten nicht zusätzlich angesetzt werden (§ 2 Nr. 14 a. E.). Die Verrechnung mit der Miete ist eine
  **Vereinbarung** der Parteien (Verrechnungsabrede), keine einseitige Aufrechnung.
- **Abrechnung** (`caretakerParts` in calc.ts): **Nur an einer markierten Position** (`doneByCaretaker`, Durchsicht
  M2): Die Kostenarten umfassen mehr als die Tätigkeit (Nr. 8 und 9: Gebühren der Gemeinde, Glasreinigung,
  Ungezieferbekämpfung, Baumschnitt einer Firma), und nach § 1 Abs. 1 BetrKV entfällt nur, was durch die Eigenleistung
  nicht anfällt. Der Haken steht im Formular nur, wenn ein Mieter des Objekts die Arbeit im Zeitraum erledigt
  (`caretakerTenancies` in client/src/costForm.ts), kommt beim Übernehmen aus dem Vorjahr mit und fällt bei jedem Wechsel
  der Kostenart weg (auch zwischen zwei Tätigkeiten). **Nur für die Tage der Tätigkeit** (Durchsicht M3, `caretakerDays`): ganz erledigt wie „nicht
  vereinbart“ ohne Zeile, sonst bleibt die Zeile und der Anteil der Tage (`raw × Tage/Tage im Zeitraum`) geht als
  `LandlordReason` `notAgreed` an den Vermieter, mit dem Schritt „abzüglich Hauswarttätigkeit“ im Rechenweg. Hinweis
  `caretaker.exempt` (Stufe `hint`) nennt Position, Tage und Betrag. Steht er zugleich in `notAgreedTenancyIds`, gilt
  der Eintrag der Position (nur `allocation.not-agreed`). „Hauswart“ selbst trägt er weiter. Die übrigen Mieter tragen
  dasselbe wie ohne ihn, bis auf einen Restcent (Invariante).
- **Vergütung wird nicht von selbst verteilt**: Hinweis `caretaker.fee` nennt die Summe im Zeitraum (`rateInMonth`,
  Teilmonate nach Tagen; über der Miete den verrechneten Teil und den Rest, der getrennt ausgezahlt wird) und erinnert, sie als Position „Hauswart“ zu erfassen; gibt es keine, sagt er es, gibt es eine
  und hat der Mieter Tätigkeiten, nennt er die Regel der Nummern 2 bis 10 und 16. Lohn, Minijob, Anmeldung und Abgaben
  prüft Mietfuchs nicht, nur als Satz.
- **Mietkonto** ([caretaker.ts](caretaker.ts)): Die Vergütung ist eine **gedachte Mietzahlung** im Schnappschuss
  (`withCaretakerOffsets` in `snapshotOfPeriod`, Kennung `hauswart:<Mietverhältnis>:<JJJJ-MM>`, `caretakerOffset: true`,
  Monat bestimmt, Tag der Erste bzw. der Einzug; **höchstens das Soll des Monats** samt Stellplatz als eigenem Posten (#829),
  Durchsicht S1, `caretakerFeeInMonth`, ohne Kaltmiete, Pauschale und Stellplatzmiete wie angegeben), damit Mietkonto, Auszug, Erinnerung, Steuer und Abrechnungsreife
  dieselbe Tilgung lesen. Erst ab dem Beginn der Erfassung (`ledgerStartOf` über die erfassten Zahlungen); ohne erfasste
  Mietzahlung im Objekt gibt es keine, und sie zählt nie für den Beginn der Erfassung (`isRecordedRent`) und nie für
  `ledgerInUse`. **Ausnahme: ganz verrechnete Monate** (#915, `fullyOffset` in caretaker.ts): Tilgt die Vergütung die
  ganze Forderung eines Monats, war nichts zu erfassen. Solche Monate unmittelbar vor dem Beginn des Kontos (bis zum
  Mietbeginn zurück) bekommen ihre Verrechnung, und `ledgerStartOf` beginnt das Konto dieses Mietverhältnisses mit dem
  ersten davon, sobald ihre Verrechnung in den Zahlungen steht (der Beginn der Erfassung im Objekt bleibt); ohne erfasste
  Mietzahlung im Objekt bekommen nur solche Monate eine. Reicht das nicht bis zum Mietbeginn, trägt die Zeile
  `ledgerStartOffset`, und „Geführt ab“ nennt die Verrechnung statt der ersten erfassten Mietzahlung. Vorher hing die zugeflossene Miete davon ab, ob ein anderer
  Mieter im Objekt früher Zahlungen erfasst hatte: allein im Objekt, Einzug 15.04., Vergütung bis Juni über der Miete,
  erste Überweisung im Juli, fehlten April bis Juni in der Steuer, und wessen Vergütung die Miete immer übersteigt, hatte
  nie Einnahmen. Ein nur teilweise verrechneter Monat davor beendet die Suche (ob der Rest kam, weiß niemand). Geprüft in
  calc-hauswart.test.ts („#915 …“) und der Invariante X9 f in invariant-steuer-zufluss.test.ts. **Danach läuft sie bis `end` bzw. Dezember, auch über Monate ohne erfasste Zahlung** (Integrationsdurchsicht
  0.22, geprüft und bewusst so): Die Abrede wirkt je Monat, ob erfasst wird oder nicht, und wer eine Vergütung über dem
  Soll hat, zahlt nie etwas. An erfasste Zahlungen bindet sie nur der Beginn. Endet das Mietverhältnis für den Vermieter
  (Verkauf), ist das Mietende der Weg (siehe „Objekte archivieren“). `RentLedgerRow.caretakerOffsetCents`, `RentStatementPayment.caretakerOffset` (Auszug: „verrechnet mit
  der Vergütung für Hauswarttätigkeiten“).
- **Steuer**: Die verrechnete Vergütung zählt als zugeflossene Miete (Aufrechnung mit fälliger Gegenforderung ist eine
  Leistung, H 11 EStH mit BFH vom 19.04.1977, BStBl II S. 601; für die Verrechnungsabrede bei Miete kein eigenes Urteil
  gefunden, also **Auslegung**), als Werbungskosten nur über die erfasste Position „Hauswart“.
  **In jedem Monat, auch vor dem Beginn der Erfassung** (#924, `caretakerOffsetsForTax` in caretaker.ts): Für jeden Monat
  des Kalenderjahres im Mietverhältnis mit verrechnetem Betrag, den die Zahlungen des Schnappschusses nicht als
  Verrechnung führen, bildet `taxReport` eine Verrechnung nur für die Steuer (Kennung `hauswart-steuer:<Mietverhältnis>:<JJJJ-MM>`,
  sonst wie oben, mit `asOf` nur bis zum Stichtag). `receivedIncome` tilgt sie gegen das ganze Mietverhältnis (nicht
  gegen das geführte Konto; bestimmt und höchstens das Soll, landet sie in ihrem Monat) und bucht sie in dieselben
  Zeilen samt Umsatzsteuer; ein Mietverhältnis nur mit ihr hat eine Zeile. `paidCents` und Zeile 32 zählen sie mit, so
  bleibt Zeile 15/18 + 20 + 25 + 21 = `paidCents` − `forwardCents` + `fromPreviousCents`. Vorher hing die Steuer eines
  Mieters an der ersten erfassten Zahlung eines anderen (Kaltmiete 500 €, Verrechnung Januar bis März 500 €, ab April
  400 €: 1.500 € ohne Zahlung im Objekt, 400 € mit einer Zahlung des Nachbarn am 03.12., 5.100 € mit einer am 03.01.;
  richtig 5.100 €). **Mietkonto, „Geführt ab“, Monate als bezahlt, Kontoauszug und `ledgerInUse` bleiben unverändert**
  (Entscheidung): Dort ist die Verrechnung an den Beginn der Erfassung gebunden, und ohne Erfassung stehen die Monate
  weiter offen bzw. nicht erfasst. Das Soll der Steuerübersicht bleibt das des Mietkontos (nur geführte Monate). Der
  Hinweis „Zahlungen fehlen“ (`tenanciesWithoutPayment`) zählt sie nicht als erfasste Zahlung (Durchsicht M1): Ein
  Mieter, der nur einen Teil verrechnet und dessen Überweisungen fehlen, bleibt „ohne Zahlung“; still ist er nur, wenn
  jede dieser Verrechnungen ihren Monat ganz tilgt (`fullyOffset`, #915). Geprüft in calc-hauswart.test.ts („#924 …“) und invariant-steuer-zufluss.test.ts
  (Variante „spaeter erfasst“: Zahlungen erst ab einem zufälligen Monat; das Orakel bildet die fehlenden Verrechnungen
  selbst, X9 a liest sie ausdrücklich nicht, nicht in den Prüfsummen).
- **Stichtag** (Durchsicht M1): Der Schnappschuss bildet die Verrechnung bis Dezember; `rentLedger`, `rentStatement`,
  `ledgerRows`, `taxReport` und `computeSettlement` lassen mit `asOf` die späteren fallen (`caretakerOffsetsAsOf`), die
  Routen der Steuer geben `today()` mit. **Anfangs- und Endsaldo behalten sie** (`balanceOwn` in `tenancyAccount`,
  Gegenprüfung): Der Saldo führt das Soll bis zum 31.12., und die Kautionsaufstellung nimmt ihn als Schuld; ohne die
  Verrechnung derselben Monate stünde dort zu viel.
- **Kontoauszug** (Durchsicht S2, `bankLedgerOf` in index.ts): Das Soll für den Vorschlag am Betrag ist das Soll des
  Monats abzüglich seiner Verrechnung; `designationChangesNothing` liest die Zahlungen samt Verrechnung aus dem
  Schnappschuss des Jahres, in dem der Umsatz liegt.
- **Bekannte Grenzen**: Wer die Vergütung getrennt auszahlt, trägt sie nicht ein (sonst stünde sie doppelt). Weitere
  Arbeiten (etwa Mülltonnen bereitstellen, Durchsicht K2) sind bewusst keine eigene Tätigkeit: Nr. 8 umfasst vor allem
  Gebühren der Gemeinde, die der Mieter trotz der Arbeit trägt; eine solche Absprache bleibt außerhalb von Mietfuchs. Geprüft in calc-hauswart.test.ts, der Invariante „Hauswarttätigkeit
  verschiebt nur zum Vermieter“ in calc.test.ts und api-hauswart.test.ts.

### Verteilen

- **Alle Beträge in Cent (Integer)**, niemals Euro-Floats.
- **Eine Rundungsregel für jede Verteilung** (#202, `distributeCents`): Jede Position wird genau
  einmal nach Hare/largest-remainder verteilt, über alle Empfänger zugleich, also die Mieter **und
  je Grund eine Zeile des Vermieters** (Eigennutzung, Pauschale, Inklusivmiete, nicht vereinbart, außerhalb, Rest der
  Vereinbarung, Rest des Hauptzählers, zuletzt Leerstand bzw. Rest der Einzelbeträge;
  `landlordRecipients`). Jede Zeile ist ihr exakter Wert ab- oder aufgerundet, keine wechselt das
  Vorzeichen, exakt 0 bekommt nie einen Cent. Gleichstand: erst der Vermieter, dann die Kennung per
  `compareText`. Gutschriften spiegelbildlich. Der Eigenanteil ist genau die Zeile `selfUse`.
- **§35a-Lohn wird innerhalb der Kostenanteile verteilt** (`distributeLaborCents`, allgemein `distributeWithinShares`,
  das auch die enthaltene Umsatzsteuer verteilt, #316; Gutschriften spiegelbildlich): je Zeile nie
  über dem Kostenanteil, zusammen genau L. Nicht Lohn und Rest getrennt verteilen (zwei Rundungen
  weichen bis fast 2 Cent ab). Zufallstest über `onAllocation`.
- **Umlageschlüssel** (`item.key`): `area`, `persons` (personentagesgenau), `units`, `meter`
  (Verbrauch nach Zählertyp), `direct`, `custom` (vereinbarte Prozente absolut, was unter 100 %
  fehlt, trägt der Vermieter), `external` (laut Gemeinschaftsabrechnung), `amounts`
  (Einzelbeträge je Mietverhältnis) und `devices` (Anzahl der Geräte einer Art, #801, Abschnitt „Ausstattung“). An einer Position „Heizung und Warmwasser“ mit `amounts` sagt `includesWater`
  (#704), dass der Betrag auch Kaltwasser und Abwasser enthält: keine andere Zahl, nur die Bezeichnung der Zeile
  (`categoryLabelOf`, shared/includesWater.ts) und die Hinweise `amounts.water-twice` und der Zusatz in `co2.sum-check`
  (docs/heizung.md, „CO₂ beim Messdienst“).
- **Nicht vereinbart** (#258): Ein Mietverhältnis in `notAgreedTenancyIds` bleibt in der Verteilbasis, sein Anteil
  geht als `notAgreed` an den Vermieter (`bookable`), bei jedem Schlüssel. Nicht bei Heizung, nicht Umlagefähigem und
  an Übertragszeilen (`contractTenancyIds`; das Wiederherstellen prüft die Kostenart nicht). Hinweise
  `allocation.not-agreed` je Mietverhältnis und `allocation.other-unanswered` bei „Sonstige Betriebskosten“ ohne
  Antwort (`namedTenancyIds`). Invariante in calc.test.ts: Die Summe der übrigen Mieter ändert sich nicht.
- **Verteilbasis je Position** (#94): `participantUnitIds` grenzt auf Teilnehmer ein; ohne
  Teilnehmer ist sie **dasselbe Objekt** wie zuvor (`fullBasis`), damit keine Zahl wandert. Bei
  `external` **trägt die Position den eigenen Anteil** laut Hausgeldabrechnung, nicht die Summe der
  Anlage; `externalBasis` (Maßstab, Summe, Gesamtkosten) dient Rechenweg und Plausibilität,
  verteilt wird nach `mea`, Fläche oder 1 je Wohnung. Bei `amounts` ist der Anteil genau der Betrag
  ohne Tagesanteil, der Rest beim Vermieter; eine Summe über dem Rechnungsbetrag wird nicht
  verteilt. Tests: calc-verteilbasis.test.ts.
- **Beteiligung je Wohnung** (`UnitUsage`): `participates` = vermietet; `selfUsed` = selbstgenutzt,
  zählt in die Basis von `area`/`units`/`persons` (mit `selfPersons`), Anteil beim Vermieter (als
  `selfUsedShareCents` gesondert, für die Steuer privat); beides `false` = außerhalb, ganz außen
  vor. Ein Datenschritt setzt das Kennzeichen nie automatisch, weil es abgerechnete Jahre änderte.
- **Nutzungswechsel** (#259, Entwurf
  [docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md](../../docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md)):
  Die Nutzung ist eine Staffel „ab Tag“. Die erste Stufe ist die Angabe an der Einheit, jede Zeile in
  `unit_usage_changes` (`Unit.usageChanges`) gilt ab ihrem Tag; dasselbe Muster wie `period_start_month` mit
  `period_changes`, deshalb keine Datenanweisung. „Nutzung am Tag t“ steht nur in
  [shared/unitUsage.ts](../../shared/unitUsage.ts), auch die Fragen der Oberfläche (`rentedWithin`, `selfUsedWithin`
  …). computeSettlement zählt je Einheit die Tage je Nutzung (`usageIn`); **ohne Wechsel im Zeitraum ist jeder
  Faktor genau 1 oder 0**, halte das ein, wenn du eine Formel anfasst. Wechselt eine Einheit zwischen drinnen und
  außerhalb, verteilen Fläche, Einheiten und Gemeinschaft **je Abschnitt** (`segmentsOf`, `segmented`; eine Rundung
  je Position); vereinbart, direkt, Verbrauch und Personen brauchen das nicht (Begründung im Entwurf). Für die
  Kosten zählt ein Mietverhältnis nur in seinem ersten vermieteten Abschnitt (`costTenancies`; Abrechnung und
  Vorauszahlungen am ganzen, `partTenancies`), sonst `usage.tenancy-conflict` (`error`). Liegt ein Mietverhältnis ganz in
  einer Zeit ohne Vermietung, hat es keine Abrechnung; es steht dann in `notSettled` mit `usageConflict` (seine
  Vorauszahlungen, die keine Abrechnung anrechnet), und der Hinweis nennt den Betrag, auch in der
  Heizkostenabrechnung nach Weg d (dort mit deren Anrechnung, `prepaymentOf`). Eine CO₂-Erstattung lässt sich dort nicht
  verrechnen (eigener Satz in db/co2Refunds.ts). Der Vorschlag nach § 560 rechnet
  bei einem Widerspruch je Zeile hoch: die Zeilen der eigenen Heizkostenabrechnung (Schlüssel `heatingSystem` samt
  Abzugszeilen ihres Topfs, `wholeTime`) auf die Tage des Mietverhältnisses, denn dort bleibt es Nutzer für seine ganze
  Zeit, die übrigen auf die Tage mit Kosten (`costDays`); sonst halbierte bzw. verdoppelte er sich bei einem Wechsel zur
  Jahresmitte. Ohne Widerspruch rechnet er unverändert über die Summe. Der Rest des Hauptzählers
  ist je Tag Eigenanteil, an dem alle Einheiten ohne Zähler selbstgenutzt sind (`daysAllSelf`, Auslegung). „Selbst bewohnt“ (§ 2 HeizkostenV, § 5d) nur an jedem Tag (`dwellerUnits`). In der eigenen
  Heizkostenabrechnung teilt `usersOf` an den Grenzen der Staffel (§ 9b). Bei „nur Heizung“ nach Gradtagen werden
  Eigenanteil und außerhalb nach demselben Maß gewichtet (`itemSelfShare`). Die Steuer rechnet tagesgenau über
  `taxUsage`, und zwar über den **ganzen Zeitraum des Teils**, nicht nur seinen Schnitt mit dem Steuerjahr (Fläche ×
  Tage der Eigennutzung, Kopf der Anlage V, Ausgleich beim Betriebsstrom, verbilligte Vermietung in cheapRent.ts). Hinweis
  `usage.changed` (`hint`) nennt die Abschnitte und dass gleichmäßiger Anfall eine Auslegung ist. Eine Invariante über alle Funktionen von 0.13.0 zugleich
  (Nutzungswechsel, verbilligte Vermietung, Betriebsstrom, Kalenderjahr und Mai bis April) steht in
  invariant-0-13-zusammenspiel.test.ts, Bestände in server/testing/integration013.ts.
- **Verbrauchsschlüssel**: Die Basis bilden **alle** Wohnungszähler, unabhängig vom Kennzeichen.
  **Fehlt einer bewohnten Einheit der Verteilbasis ein Zähler, wird der Hauptzähler zur Basis**
  (#116, Vorwegabzug): ihr Verbrauch ist der Rest; bei Eigennutzung als Eigenanteil, bei einer
  vermieteten Wohnung beim Vermieter mit Warnung. Gefragt wird ohne Teilnehmer nach allen Einheiten
  des Objekts (auch außerhalb), nur nach **bewohnten**; ein Zähler ohne Ablesung im Zeitraum zählt
  nicht (`coveredDays`); ein Hauptzähler, der nicht den ganzen Zeitraum deckt, wird nicht zur Basis,
  sondern ergibt eine Warnung. Mit Teilnehmern gilt der Hauptzähler nie. `noConnection` je Zählertyp
  (#117, `unit_no_connection`): der Einheit fehlt dann kein Zähler. **Sind alle bewohnten Einheiten gemessen**, geht die
  Differenz zum Hauptzähler ohne Angabe im Verhältnis der Wohnungszähler an die Wohnungen; das sagt `meter.main-rest-shared`
  (hint, mit Mengen, #761; ab 20 % weiter `meter.main-gap`), bis eine Verteilung des Rests gewählt ist; auch „wie bisher“
  lässt sich ausdrücklich wählen (Haken „So gewollt“, gespeichert als `standard` ohne Zwischenzähler, Zahl für Zahl gleich;
  über 20 % meldet dann wie bei jeder gewählten Verteilung `meter.rest-high`). Die Antwort heißt
  „wie bisher: nach den Wohnungszählern“ (vorher „tragen Sie (wie bisher)“, das las sich wie „trägt der Vermieter“).
- **Bezugszähler und verteilter Rest** (#98, `server/src/meterRest.ts`, `planMeterRest`): `CostItem.meterRest`
  wählt den Bezugszähler (Voreinstellung der Hauptzähler, sonst jeder Zähler), die Zähler dahinter und den
  Restschlüssel: tragen (wie bisher, #116; mit Zwischenzähler gespeichert als `standard`, Abschlussdurchsicht I2: ganz gemessen nach
  den Zählern samt der Zähler außerhalb, sonst Vermieter oder Eigenanteil nach `selfRestShare`, kurzer Hauptzähler nach den
  Zählern; nur am Hauptzähler, ohne Empfänger und ohne Teilnehmer, `standardMisplaced` in shared/meterRest.ts: sonst 400 beim
  Speichern, Meldung im Formular und in der Berechnung `meter.rest-unavailable`), im Verhältnis der Zähler, nach Fläche, Personen oder Einheiten,
  wahlweise nur für bestimmte Einheiten. Zwischenzähler haben als Ziel Vermieter, `selfUse` (Eigenanteil, privat),
  ausgeschlossen, eine Einheit oder eine Gruppe von Einheiten nach Fläche, Personen oder Einheiten.
  `Meter.scope: 'common'` („Zähler für einen Teil des Hauses“) zählt nie als Hauptzähler; gefragt wird nur bei
  kaltwasser, strom und sonstig ohne Einheit. Hinweise: `meter.rest-mixed`, `meter.rest-unavailable`,
  `meter.sub-incomplete` (Fehler: Position nicht verteilt, der Vermieter trägt sichtbar), `meter.rest-high`
  (Warnung über 20 % des Bezugsverbrauchs bei ganz gemessener Gruppe, Parameter `practice.meter-rest-high`),
  `meter.rest-not-self` (`selfUse` gewählt, Eigenanteil aber nicht erlaubt: absetzbar). Der Eigenanteil über
  `selfUse` folgt den Regeln von #116 (`selfRestShare`); der Rest des Hauptzählers aus #116 läuft jetzt über
  `planMeterRest`, ohne dass sich eine Zahl ändert. **Im Verhältnis der Zähler** nehmen Zähler von Einheiten
  außerhalb der Abrechnung keinen Teil der Differenz mehr auf (nur für neue `meterRest`-Positionen).
  **Misst der Bezugszähler nur einen Teil des Hauses**, sind die Teilnehmer („nur bestimmte Wohnungen
  beteiligen“) auf die Einheiten dahinter einzuschränken; Mietfuchs tut das nicht selbst. Heizung bleibt
  ausgenommen (HeizkostenV, docs/heizung.md).
- **Zimmer einer Wohnung** (#573, Entwurf `2026-11-05-wohnung-zimmer-design.md`; Speichern und Prüfungen in [db/rooms.ts](db/CLAUDE.md),
  Sicht der Rechnung in [shared/rooms.ts](../../shared/rooms.ts)): Eine Einheit, auf die andere mit `parentUnitId` verweisen, ist eine
  Wohnung mit Zimmern; **für die Rechnung gilt die Sicht `roomView`**, gesetzt beim Bilden des Schnappschusses, damit jeder Leser von
  Fläche und Name sie bekommt. Die Zimmer tragen ihre **wirksame Fläche** (Fläche der Wohnung × Zimmerfläche / Summe der
  Zimmerflächen, die ganze Wohnung mit Küche, Bad und Flur zählt so genau einmal) und den Namen „<Zimmer> in der Wohnung <Wohnung>“
  (`roomName`); die Wohnung selbst steht in keiner Verteilbasis (Fläche 0, `participates` und `selfUsed` false), nur ihre Kennung bleibt
  für die Zähler. Ohne `parentUnitId` ist die Sicht der Bestand selbst, keine Zahl wandert. **Der Schlüssel „Einheiten“ zählt die Wohnung
  einmal**, nicht je Zimmer; ebenso „laut Gemeinschaftsabrechnung“ nach Wohneinheiten, und ihre MEA gehen nach dem Verhältnis
  der Zimmerflächen auf die Zimmer (`roomShares`, die Wohnung trägt 0). **Der Zähler der Wohnung** (Kaltwasser, Strom, Sonstiges) misst den Verbrauch der Wohnung, nicht des
  Zimmers (§ 556a Abs. 1 Satz 2 BGB): Er geht beim Schlüssel `meter` zuerst auf die Wohnung und innerhalb auf **alle** Zimmer nach
  `CostItem.roomSplit` (`area`, Voreinstellung: wirksame Fläche mal Tage; `persons`: Personentage mit Leerstand nach #177), in Mengen,
  das Geld entsteht danach einmal gerundet (#202). Der Teil leerer Tage, ausgenommener Zimmer und Zimmer außerhalb der Basis steht beim
  Vermieter und geht nie an die übrigen Zimmer. Hat ein Zimmer einen eigenen Zähler **derselben Art**, misst der der Wohnung ihn mit:
  die Position wird nicht verteilt (Fehler, Betrag beim Vermieter). Ein Warmwasserzähler im Zimmer neben dem Kaltwasserzähler der
  Wohnung misst eine eigene Leitung (wie `measures` bei jeder Wohnung): Das Zimmer zahlt seinen Teil der Wohnung und sein Warmwasser,
  in beiden Zweigen (mit und ohne Bezugszähler). Beheizte Fläche und umbauter Raum einer Heizanlage, die nur für die Wohnung
  eingetragen sind, gehen wie die Fläche nach `roomShares` auf die Zimmer; ein eigener Wert des Zimmers geht vor (`unitBasisValue` in
  shared/heatingPeriod.ts, in calc.ts und `guardBasisValues`). Wärme, Warmwasser und Heizkostenverteiler hängen am Zimmer; ein
  Wärmezähler der ganzen Wohnung wäre keine Verbrauchserfassung je Nutzer (§ 12 Abs. 1 HeizkostenV, 15 % Kürzung), Auslegung und
  Festlegungen im Lexikon `roomOfFlat`. Hinweise: `unit.rooms-area` (Wohnung ohne Fläche, es gelten die Zimmerflächen),
  `rooms.outside-basis` (ein Zimmer außerhalb der Basis, sein Teil bleibt beim Vermieter), `rooms.household-cost` (Kosten nur
  der Wohnung, etwa Strom oder Internet der WG, sind keine Betriebskosten: § 556 Abs. 1 und 4 BGB, § 1 BetrKV; Wasser, Entwässerung
  und Heizung ausgenommen), `rooms.zero-area` (Zimmer mit 0 m² neben Zimmern mit Fläche: bei „laut Gemeinschaftsabrechnung“
  geht sein Anteil an die übrigen Zimmer). Die Oberfläche bietet nur an, was der Server annimmt (`parentUnitOptions` in client/src/unitForm.ts,
  `showsRoomSplit` in costForm.ts, `meterTypeChoices` in meterForm.ts); **der Wechsel einer im Ganzen vermieteten Wohnung zur WG
  ist kein Merkmal**, das Lexikon beschreibt den Weg (alte Wohnung ab dem Umbau per Nutzungswechsel herausnehmen, neue Wohnung mit
  Zimmern anlegen).
- **Leerstand beim Personenschlüssel** (#177): Jede vermietbare Wohnung der Basis zählt je Tag ohne
  Mietverhältnis mit `VACANCY_PERSONS` (1) Personen; der Anteil bleibt als `vacancy` beim Vermieter.
  **Das ist eine Auslegung an genau einer Stelle** (höchstrichterlich nicht geklärt; VIII ZR 159/05,
  VIII ZR 180/12), Hinweis `basis.vacancy-persons` und Lexikon sagen das. `item.no-basis` hängt an
  den Personentagen der Bewohner (`occupantPersonDays`). **Wohnung ist, was Fläche hat oder bewohnt
  ist** (`isDwelling`, wie bei § 2 HeizkostenV): eine leere Garage ohne Fläche ist kein Leerstand
  (eine ganz leere meldet `basis.vacancy-no-area`).
- **Überschneidende Mietverhältnisse einer Wohnung** (#204): Die Regel (ein gemeinsamer Tag) steht
  einmal in [shared/tenancyOverlap.ts](../../shared/tenancyOverlap.ts). Gerechnet wird wie erfasst,
  mit `tenancy.overlap` (`error`) und beziffertem Mehrbetrag (`overlapExtra`): je Position, was die
  Wohnung ohne die doppelten Tage **eines** der beiden weniger trüge, beide Lesarten, Kosten und
  Gutschriften getrennt, je Position zur Seite „zu viel“ geklemmt. Beim Personenschlüssel wird neu
  geteilt. Der Server lehnt nicht ab, Validator, Umstieg und Backup rücken nichts gerade; die
  Stammdaten fragen beim Speichern nach.

### Mietmodell und Staffeln

- **Nebenkostenmodell am Mietverhältnis** (#93): `costModel` (kalt) und `heatingModel` (Kostenart
  „Heizung und Warmwasser“, `HEATING_CATEGORY`), je `settlement | flatRate | inclusive`, fehlend
  `settlement`; beim Heizmodell zusätzlich `selfSupply` (wird über `allocationModel` als
  `settlement` gelesen). Pauschale und Inklusivmiete **bleiben in der Verteilbasis**; ihr Anteil
  fällt dem Vermieter zu, **nicht als Eigenanteil** (abziehbar). Bleibt die Abrechnung leer und gibt
  es keine Vorauszahlung, steht das Mietverhältnis in `notSettled`. **Die Pauschale hat eine eigene
  Staffel** (`flat_rates`): das Mietkonto führt sie im Soll, die Abrechnung rechnet sie nie an.
  Warnung nach § 2 HeizkostenV außerhalb des selbstbewohnten Zweifamilienhauses. Die drei Listen
  der Kostenarten (Oberfläche, KI-Schema, Anlage V) hält categories.test.ts zusammen.
- **Staffeln statt Neuanlage**: Personenzahl (`personHistory`, ab Datum; die erste gilt ab Einzug),
  Vorauszahlung (`prepayments`, ab Monat), Kaltmiete (`baseRents`). Die tatsächlich gezahlten
  Vorauszahlungen je Zeitraum (`prepaymentOverrides`) haben Vorrang, denn anzusetzen ist das
  Geleistete (VIII ZR 240/10, Rn. 16); ohne Eintrag rechnet Mietfuchs mit dem Soll, und
  `prepayment.arrears` weist darauf hin.
- **Die Monatsregel steht an einer Stelle** (#311, `monthShare`, `rateInMonth` in shared/monthRate.ts) für Abrechnung und
  Mietkonto: Ein Monat zählt, sobald das Mietverhältnis an einem seiner Tage besteht; im
  angebrochenen Monat `round(Rate × Tage / Tage des Monats)`, bei getrennter Heizstaffel je Staffel
  gerundet. **Das ist eine Auslegung** (Kalendertage wie auf der Kostenseite; 1/30 wäre ebenso
  vertretbar), `prepayment.partial-month` (`hint`) nennt sie. Eine Invariante hält Abrechnung und
  Mietkonto je Mietverhältnis gleich.
- **Stellplatz am Mietverhältnis** (#829): `parking` (`included | separate`, fehlend = keiner), `parkingLabel`,
  `parkingRents` (Staffel, nur bei `separate`) in eigenen Tabellen `tenancy_parking` und `parking_rents` (Migration
  0115). `monthSoll` liest die Staffel nur bei `separate` (eine übrig gebliebene zählte doppelt) als Bestandteil
  `parkingRent`, Klasse B der Tilgung wie Kaltmiete und Pauschale. Mietkonto: `parkingRentCents`/`parkingRentYearCents`
  nur in Zeilen mit Staffel, im Soll und in `openRentCents`. Steuer: zählt zu `rentCents` (Zeile 15/18), dazu
  `parkingCents` und `parkingRentSollCents` (in `baseRentSollCents` enthalten), nur wenn es ihn gibt; Zeile 26 (Garagen)
  trennt Mietfuchs nicht ab. Verbilligte Vermietung: im Entgelt. Die Verteilung der Abrechnung liest keines der Felder (Invariante in
  calc-stellplatz.test.ts); nur der Hinweis `caretaker.fee` nimmt den Stellplatz in die Obergrenze der Verrechnung
  (`caretakerFeeInMonth`) und nennt deshalb mit ihm weniger als getrennt ausgezahlt, Anteile und Beträge bleiben gleich. Mieterhöhung: `countingReferenceDay` zählt jede Änderung der Stellplatzstaffel als Bezugstag,
  `capOf` rechnet die Kappungsgrenze auf Kaltmiete plus Stellplatz am Stichtag und zieht den Stellplatz im Monat vor dem
  Wirksamwerden ab (BGH VIII ZR 249/23 Rn. 42, 44: Grenze über die Nettokaltmiete von Wohnung und Stellplatz zusammen;
  Rn. 43 lässt nur die Methode der Vergleichsmiete offen). Vergleichswohnungen mit `included` werden
  mit Grund weggelassen. Für die Umsatzsteuer (#316) ist die Angabe nur Datengrundlage.
- **Zeiträume** sind ISO-Strings mit inklusiven Grenzen in UTC; `end: null` = offen.

### Zähler

- Ablesungen → Segmente (`meterSegments`), tagesanteilig interpoliert (`consumptionInPeriod`).
  Zählerwechsel über `replacement: true` + `oldEndValue`. Warnungen bei negativem Verbrauch, bei
  **Wechsel ohne `oldEndValue`** (#83; gefragt wird nach `null`, denn 0 ist eine Angabe; es entsteht
  kein Segment) und bei **zwei Ablesungen am selben Tag** (#69; die Differenz wird nicht verteilt,
  welche stimmt, weiß nur der Vermieter). In allen drei Fällen zahlt die Lücke nicht der Vermieter,
  sondern ein anderer Mieter, weil Zähler und Nenner gemeinsam schrumpfen; die Warnung ist das
  Einzige, was darauf stößt. Validator und Schema lehnen solche Bestände bewusst nicht ab.
- **Diese Warnungen erscheinen nie auf der Abrechnung**, nur über `consumptionOverview` auf der
  Zähler-Seite und im Cockpit (Ampel „Zählerstände“ rot): Die Abrechnung ist das Dokument für den
  Mieter. **Ausnahme, mit eigenen Codes** (die Stufe hängt am Code), sobald der Zähler in den Verbrauchsschlüssel
  einer Position eingeht (Schlüssel `meter`, mit und ohne Bezugszähler; `negativeInKey`, `futureInKey`):
  `meter.negative-in-key` (`error`), **gefragt je Empfänger, nicht je Segment** (`recipientSpans`): Empfänger eines
  Wohnungszählers sind jedes Mietverhältnis der Einheit über seine Zeit im Zeitraum und jede Spanne dazwischen
  (Leerstand, Eigennutzung, außerhalb; geteilt, wo die Nutzung wechselt), und ein Empfänger mit negativem Verbrauch
  dieses Zählers ist der Fehler; der gemeinsame Abschnitt einer Überschneidung zählt nicht für sich (dort steht
  `tenancy.overlap`). Ein Zwischenzähler geht nur als Summe des Zeitraums ein. Verglichen wird ungerundet gegen
  `NEGATIVE_NOISE` (nur Gleitkommarest): 12,345 auf 12,344 MWh ergibt sonst negative Cent ohne Hinweis. Der Fehler wird
  vor dem Plan des Rests geprüft und kann deshalb `meter.rest-mixed`, `meter.sub-incomplete` und
  `meter.rest-unavailable` derselben Position verdrängen; die Zahlen sind dieselben (nicht verteilt). Ein Rücksprung, der sich
  beim selben Empfänger ausgleicht (Schätzwert mitten im Jahr), bleibt die Warnung `meter.negative` der Übersicht und
  ändert keine Abrechnung. Haupt- und Bezugszähler lösen nie aus: Sie gehen nur als Summe ein, und eine Summe, die nicht
  trägt, behandelt wie bisher der Plan des Rests (`meter.sub-exceeds-main`, `meter.rest-unavailable`). **Die Position
  wird beim Fehler nicht verteilt**, der Vermieter trägt sichtbar (wie `meter.sub-incomplete`, nicht wie
  `tenancy.overlap`): Wie erfasst gerechnet wäre ein Anteil negativ und die übrigen entsprechend zu hoch, das heilt
  keine Kürzung. `meter.reading-future` (`warning`) bei einer benutzten Ablesung (`readingsUsedFor`) mit Datum mehr als
  einen Tag nach dem Stichtag `asOf`; verteilt wird wie erfasst, denn tagesanteilig zwischen zwei Ablesungen zu rechnen
  ist die Regel, und ob das Datum falsch ist, weiß nur der Vermieter. Derselbe Code steht in `consumptionOverview` (dort
  mit `asOf` der Route; ohne Stichtag kein Hinweis). Die eigene Heizkostenabrechnung (`heatingSystem`) hat dafür ihre
  eigene Prüfung: Ein rückwärts laufender Wärmezähler und ein Endstand weit in der Zukunft ergeben dort
  `heating.self-incomplete` (`error`, nicht verteilt; docs/heizung.md). Hinweise der Abrechnung stehen nur in der Zone
  „Zu prüfen“ (`no-print`), nie auf dem Blatt des Mieters.
- **Zeitraum gedeckt** (`ConsumptionOverviewRow.periodCovered`, `periodGap`, `periodSlack`, `lastReadingOn`,
  `longUnread`; `uncoveredSpan`): Die Ampel „Zählerstände“ fragt nicht mehr nach `readingCount` (alle Ablesungen aller
  Jahre, ab dem zweiten Jahr immer mindestens zwei; das Feld bleibt für die Zähler-Seite), sondern ob jeder Tag in einem
  Segment liegt (wie `coveredDays`, die Regel des Hauptzählers und von `meter.unit-partial`). **Beide Enden gleich**:
  Die Spanne ist der Zeitraum. Sie beginnt später nur, wenn der Zähler nachweislich erst im Zeitraum eingebaut ist
  (`installedOn`, oder er ist Nachfolger) oder wenn in der Wohnung vorher niemand wohnte (erstes Mietverhältnis im
  Zeitraum, keine Eigennutzung, kein Nutzungswechsel; wie `neededDays`: neu angelegter Bestand mit Anfangsstand beim
  Einzug). Sie endet früher nur, wenn ein Nachfolger anschließt. Eine späte erste Ablesung allein verschiebt nichts.
  **Nachfolger** ist nach der Regel von `inUseAt` (monthlyInfo.ts) ein Zähler am selben Platz (dieselbe Wohnung; ohne
  Wohnung dieselbe Sparte, derselbe `scope`, dieselbe Anlage, also Hauptzähler durch Hauptzähler), dessen Ablesungen
  alle nicht vor der letzten des alten liegen, und der anschließt (erste Ablesung höchstens `READING_EDGE_DAYS`, 14
  Tage, danach): Ein Monate später eingebauter zweiter Heizkostenverteiler verdeckt keinen fehlenden Endstand.
  **Spielraum am Rand** (`readingSlackDays`): Einem Wohnungszähler dürfen am Anfang und Ende zusammen höchstens 14
  Tage und höchstens 4 % der Tage des Zeitraums fehlen (Rumpf von vier Monaten: 4 Tage). Die Abrechnung rechnet solche
  Tage ohne Hinweis nicht mit (hochgerechnet wird nichts); das Cockpit bleibt grün und nennt sie als Zusatz
  (`periodSlack`, `slackDetail`). Der Zähler ohne Wohnung hat an keinem Ende Spielraum: Das Cockpit ist nie grün, wo
  die Abrechnung `meter.main-partial` meldet. Die Zahlen stehen als Konstanten in calc.ts, nicht im Register: An ihnen
  hängt kein Betrag und kein Hinweis der Abrechnung. Die rote Zeile nennt die fehlenden Tage (`incompleteDetail` in
  client/src/meterCheck.ts) und bei `longUnread` (letzte Ablesung weiter als der Spielraum vor dem Zeitraum) den Tag
  und den Weg für einen getauschten Zähler. **Zum Löschen rät sie nie**: Mit dem Zähler gingen seine Ablesungen, und
  eine offene Abrechnung früherer Jahre rechnete die Wohnung ohne Zähler. **Einbaudatum bei jedem Zähler**: Das
  Feld „Eingebaut am“ (`installedOn`) steht im Zählerformular für jede Sparte (`meterBody` schickt es immer, der Server
  nahm es schon für jeden Zähler an), und fehlt einem Zähler der Anfang, nennt die Zeile es als Ausweg. Die Regeln der
  Fernablesbarkeit lesen es weiter nur bei Geräten der Heizanlage mit Antwort „nicht fernablesbar“ (remoteReading.ts,
  monthlyInfo.ts); für andere Zähler ändert es dort nichts. Bekannte Grenze: Ein ausgebauter Wohnungszähler ohne
  Nachfolger bleibt in jedem Folgejahr rot (ein Feld „ausgebaut am“ kennt das Modell nicht).
- **Zähler vorhanden, aber nicht abgelesen** (`meter.unit-not-read`, `warning`, Ziel der Zähler): Hat eine Einheit einen
  Zähler der Sparte, dessen Ablesungen den Zeitraum gar nicht decken, rechnet der Schlüssel `meter` (ohne
  Bezugszähler) wie ohne Zähler, sagt es aber mit eigenem Text; `meter.unit-without-meter` nennt nur noch Einheiten
  ohne Zähler, Wortlaut unverändert. Je Zähler einmal (der Zähler einer Wohnung mit Zimmern nennt seine Zimmer, dann
  mit dem Rat zum fehlenden Anschluss). Neben „Kein Verbrauch erfasst“ steht er zusätzlich. Im Zweig mit Bezugszähler
  (`meterRest`) bleibt es beim bisherigen Text.
- **Einheiten** (#342, [shared/meterUnits.ts](../../shared/meterUnits.ts)): Text am Zähler, beim Lesen
  normiert (`unitKey`), keine Migration. Wärme kWh/MWh/GJ, Wasser m³/l, Strom kWh/MWh als exakte
  Brüche; Heizkostenverteiler und „Sonstiges“ (auch Gas) ohne Umrechnung. **Leitsatz: Ein Bestand,
  der vorher richtig rechnete, ändert sich nicht.** Wer Verbräuche mehrerer Zähler addiert, fragt
  `unitScale`, **nur mit den Zählern, die im Zeitraum beitragen**. `relative` (Verbrauchsschlüssel,
  eigene Heizkostenabrechnung): einheitlich heißt Faktor 1, auch bei MWh oder unbekannter Einheit;
  nur gemischt bekannte Einheiten werden umgerechnet (dann `heating.estimate-base-unit` bei einer
  Schätzung im Topf). `base` (absolute Vergleiche: α, Volumenvorschlag, monatliche Information, § 6a
  in kWh) rechnet bekannte Einheiten immer um. Ohne Einheit gilt der Zähler wie die übrigen; eine
  für die Sparte unbekannte sperrt nicht (`meter.unit-unknown`, warning); `meter.units-mixed`
  (error) nur bei verschiedenen bekannten Größen ohne Umrechnung. Der Server prüft nur eine neue
  oder geänderte Einheit (`acceptMeterUnit`, Muster der IBAN) und nimmt bei Sparten mit Auswahl keine
  neue leere an.
- **Eichfrist** (#98) ist eine Warnung, keine Sperre: `meters.calibrated_until` (Jahr, mit dessen
  Ende die Frist endet, § 34 Abs. 2 MessEV) ergibt `meter.calibration-overdue` nur in
  `consumptionOverview`, nie auf der Abrechnung (die Regel hat `scope: 'meters'`, `rulesFor` lässt
  sie aus dem Rechtsstand). Geprüft wird die jüngste Ablesung, die der Zeitraum benutzt
  (`readingsUsedFor` in calibration.ts); nach einem Wechsel am letzten Tag kein Hinweis. Cockpit:
  eigene gelbe Zeile, nicht in der Ampel „Zählerstände“. Heizkostenverteiler haben kein Eichjahr
  (gesendet: 400). Fristen im Register (`messev.calibration-years`): ab 2015 Kaltwasser 6,
  Warmwasser und Wärme 5 Jahre, ab 03.11.2021 je 6. Die Änderungsverordnung vom 26.10.2021 enthält
  keine Übergangsregel. Mietfuchs wendet die Frist von 6 Jahren auch auf Fristen an, die am
  03.11.2021 noch liefen; eine schon abgelaufene Frist lebt nicht wieder auf. Das ist eine
  Auslegung. Gerechnet wird sie in `calibrationEnd` (shared/calibration.ts). Keiner Behörde oder keinem Messdienst
  zugeschrieben; Hinweis, Regel und Lexikon zitieren VIII ZR 112/10 nur mit dem Wortlaut von
  Leitsatz c (calibration.test.ts hält beides fest). Gas- und Stromzähler: Feld ohne Vorschlag.
  **Beim Zählerwechsel** nimmt `POST /api/readings` mit `replacement: true` ein `newCalibratedUntil` mit
  (`createReading` in db/repository.ts): das Jahr des neuen Geräts, in einer Transaktion mit der Ablesung an den
  Zähler geschrieben und geprüft wie dort (`guardMeter`); ohne Wechsel 400, `null` wie nicht gesendet, im `PUT` einer
  Ablesung 400. Gefragt wird nur im Fenster der Seite Zähler, nicht im Eingang. Das bisherige Jahr wird ersetzt, nicht
  aufbewahrt: Für einen Zeitraum, in dem das ausgebaute Gerät schon abgelaufen war, entfällt dessen Warnung
  (bekannte Grenze; das Jahr je Gerät hieße eine Spalte an der Ablesung).
- **Geschätzte Ablesung** (#98, [readingEstimate.ts](readingEstimate.ts)): `readings.estimated` (nur `1` oder `NULL`) mit
  `estimate_reason` (Pflicht bei einer Schätzung, sonst `NULL`; Bedingungen in Schritt 0091, Spalten in 0090, getrennt wie
  0085/0086). Das Repository rückt `estimated: false` samt Begründung zu „abgelesen“ gerade und lehnt eine Schätzung ohne
  Begründung mit einem Satz ab (400). **Keine Zahl ändert sich**: gerechnet wird mit dem Stand wie mit einem abgelesenen.
  Benutzt ist eine Ablesung nach `readingsUsedFor` (wie die Eichfrist). Die Zähler-Seite zeigt `meter.reading-estimated`
  (hint, Regel `meter-estimate` mit `scope: 'meters'`, nie im Rechtsstand einer Abrechnung); beim Mieter hängt
  `estimatedSuffix` „; geschätzt: „Zähler“ Stand vom … („Begründung“)“ an den Text seiner Zeile (Verbrauchsschlüssel samt
  Hauptzähler, Bezugszähler, eigene Heizkostenabrechnung ohne Ablesedienst). Ohne Kennzeichnung im Bestand sind alle Texte
  wortgleich. **§ 9a Abs. 2**: Überschreitet die Fläche der Wohnungen mit geschätzter Ablesung (ohne Schätzung nach § 9a)
  zusammen mit den Schätzungen die Grenze, warnt `heating.reading-estimate-over-25` mit Quote und verweist auf die
  Schätzung nach § 9a; umgestellt wird nicht. BGH VIII ZR 112/14 (Leitsatz, Rn. 18): Für die formelle Ordnungsmäßigkeit
  ist eine Schätzung ohne Bedeutung, eine Kennzeichnung verlangt das Urteil nicht; Mietfuchs nennt sie trotzdem.
- **Wasser nicht nach Zählern** (#98, `key.water-not-by-meter`, hint): Wasser/Abwasser nach Personen oder Fläche, obwohl jede
  genutzte Einheit der Position (mit Mietverhältnis **oder selbstgenutzt**: sonst trüge nach Verbrauch ein Mieter den
  Verbrauch des Vermieters) einen Kaltwasserzähler mit Ständen für den Zeitraum hat, auch geschätzten, oder keinen
  Anschluss (§ 556a Abs. 1 Satz 2 BGB). Nicht bei nur einer genutzten Einheit und nicht bei einer Eigentumswohnung
  (`etw`: ohne Vereinbarung gilt der Maßstab der Gemeinschaft, § 556a Abs. 3 BGB). Das Modell kennt keinen vereinbarten
  Schlüssel je Mietverhältnis (#258 nur, ob umgelegt wird), der Hinweis sagt deshalb, dass eine abweichende Vereinbarung
  vorgeht. Ein Zähler der Wohnung zählt nicht für ihre Zimmer.

### Mietkonto

`rentLedger`: Kaltmiete + Vorauszahlung (+ Heizstaffel, Pauschale) ergeben das monatliche Soll, im angebrochenen
Monat anteilig (`rateInMonth`, die Zeile trägt `share`; das Soll je Bestandteil aus `monthSoll` in shared/monthRate.ts).
**Tilgung nach § 366 BGB aus [rentAllocation.ts](rentAllocation.ts), fortlaufend ab Beginn des Mietverhältnisses**
(#281, Entwurf docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md): Monat laut Verwendungszweck
(`payments.designated_month`), sonst zuerst offene Vorauszahlungen, dann Kaltmiete und Pauschale, je die ältesten
zuerst (BGH VIII ZR 84/17 Rn. 56/57); Rücklastschrift nimmt die jüngste Zuordnung zurück. calc.ts liest Status und
Salden nur über `monthCoverage` und `openingBalance` (`tenancyAccount`), keine zweite Regel; rentAllocation.ts
importiert nichts aus calc.ts (Zyklus; Wächter in rentAllocation.test.ts). Die Steuer liest dieselben Teile mit demselben
`ledgerTenancy` (`income.received`, siehe Steuer; Kreuz-Invariante X9 a in invariant-steuer-zufluss.test.ts).

- **Geführt ab** (`recordingStart`/`ledgerStart`/`ledgerTenancy` in rentAllocation.ts, eine Stelle für Mietkonto und
  Steuer): Monatserster der frühesten erfassten Mietzahlung des **Objekts** (nur positive; eine Rückzahlung an den Mieter
  legt den Beginn nicht fest, #914), frühestens der Mietbeginn; hat das Objekt
  keine Mietzahlung, zählt das angezeigte Jahr für sich. Fehlende Erfassung ist keine Nichtzahlung; ein Objekt beginnt
  die Erfassung einmal, ab dann gilt jeder Monat, und dieselbe Zahlung tilgt in jeder Ansicht dieselben Monate. Monate
  davor sind für Tilgung, Salden, Rückstand, Abrechnungsreife und `prepayment.arrears` weder Soll noch offen (Status
  `notRecorded`); das Soll der Zeile (Steuer) bleibt. `ledgerStart` steht an der Zeile, wenn er aus einer Zahlung stammt
  und nach dem Mietbeginn liegt. Endsaldo = Anfangssaldo des Folgejahres gilt ab dem Jahr von `ledgerStart`.
  **Dauerauftrag zum Monatsende** (Integrationsdurchsicht 0.14, M1; `ledgerStartOf`), entschieden **je
  Mietverhältnis**: Beginnt sein Konto im Monat M und liegt seine erste eigene positive Mietzahlung in den letzten
  `estg.short-period-days` Tagen von M (Fassung des Jahres von M + 1), beginnt das Konto mit M + 1, wenn es vor M begann,
  nicht in M endet, zu Beginn des Monats fällig ist (§ 556b, `rentDueAtStartOf`), an jenem Tag keine seiner Zahlungen
  einen Monat laut Verwendungszweck trägt und es in den ersten ebenso vielen Tagen von M + 1 nicht zahlt (eine verspätete
  erste Zahlung, danach pünktlich). Die Zeile trägt dann `ledgerStartPaidOn`. Unabhängig von der Reihenfolge der
  Zahlungen. Sonst galt M als offen, jede Zahlung tilgte den laufenden statt des folgenden Monats, nach dem Auszug stand
  ein falscher Rückstand, und die Zehn-Tage-Regel griff nie. Kehrseite: Wer zu Beginn der Erfassung den laufenden Monat
  erst ab dem 22. zahlt und auch im Folgemonat erst nach dem 10., steht einen Monat voraus; dagegen hilft der
  Verwendungszweck an der ersten Zahlung. Orakel: invariant-mietkonto.test.ts (FIFO ab M + 1).
  **Für das Objekt** (#925, `objectStartsLater`): Ist jede positive Mietzahlung im ersten erfassten Monat M des Objekts
  nach dieser Regel die Miete von M + 1 (jedes zahlende Mietverhältnis beginnt mit M + 1), ist M im Objekt nicht erfasst,
  auch bei den übrigen; sonst stand ein Mieter ohne Buchung in M mit M im Rückstand, nur weil ein anderer früh überwiesen
  hat. Dafür nehmen `ledgerStartOf`, `ledgerStart`, `ledgerTenancy`, `caretakerOffsets` und `designationChangesNothing`
  die Mietverhältnisse des Objekts mit. Vorsichtig: Eine Zahlung ohne Mietverhältnis, ein unbekanntes Mietverhältnis und
  ein Mietverhältnis, das in M endet, halten M geführt. **Nur, wenn die Miete des übrigen Mietverhältnisses für M vor der
  ersten Zahlung des Objekts fällig war** (Durchsicht M1, K4): Es begann vor M und zahlt zu Beginn des Monats
  (`dueEarlyInMonth`, wie die Regel je Mietverhältnis). Ein Altvertrag mit Miete nach Ablauf zahlt M erst in M + 1, ohne M
  stand nach dem Auszug ein Guthaben von einer Monatsmiete; ein Einzug in M behält seinen angebrochenen Monat. Die Zeile
  trägt `ledgerStartObjectPaidOn` (Tag der ersten Zahlung des Objekts), die Oberfläche nennt ihn statt „erste erfasste
  Mietzahlung“. `recordingStart` selbst bleibt M (`fromPayment` gilt weiter).
  **Genannte Monate vor dem Beginn** (#911, `withNamedMonths`, nach der Regel zum Dauerauftrag): Nennt eine eigene positive
  Mietzahlung laut Verwendungszweck den Monat unmittelbar vor dem Beginn des Kontos und liegt er im Mietverhältnis, beginnt
  das Konto **dieses Mietverhältnisses** mit ihm, Monat für Monat zurück, solange der vorige genannt ist. Fall: erste
  erfasste Zahlung am 10.02. „Miete Januar“; vorher tilgte sie den Februar (Bestimmung wie keine), und ein danach von Hand
  oder über „Monate als bezahlt erfassen“ erfasster Februar stand als Guthaben von einer Monatsmiete da, auch in allen
  Folgejahren. Jetzt zählt sie für den Januar, und der Februar ist offen, bis er erfasst ist. Nie für das Objekt (die
  Nachzahlung eines Mieters für den Dezember öffnet den Dezember der übrigen nicht), nie über eine Lücke (ein nicht genannter
  Monat dazwischen bliebe sonst offen) und nie vor dem Mietbeginn; dort wirkt die Bestimmung wie bisher wie keine und steht
  in `designatedOutside`. Die Zeile trägt dann `ledgerStartNamed`, und die Anzeige sagt „Eine erfasste Mietzahlung nennt
  diesen Monat im Verwendungszweck“ statt „erste erfasste Mietzahlung“ (ledgerView.ts). Tests: markPaid.test.ts und
  calc-mietkonto-uebertrag.test.ts („#911“).
  **Genannter Folgemonat** (#913, Teil der Regel zum Dauerauftrag): Nennt eine Zahlung am Tag der ersten eigenen Zahlung
  laut Verwendungszweck M + 1, sperrt das die Regel nicht mehr, sondern trägt sie; die Zeile trägt dann `ledgerStartNamed`
  und `ledgerStartPaidOn`, und die Anzeige sagt „Die erste erfasste Mietzahlung vom 28.01.2025 nennt diesen Monat im
  Verwendungszweck“. Fall: erste erfasste Zahlung am 28.01. „Miete Februar“; vorher stand der Januar mit einer Monatsmiete
  offen, während dieselbe Zahlung ohne Monat ihn „nicht erfasst“ ließ. **Alle übrigen Bedingungen gelten weiter** (letzte
  Tage von M, Fälligkeit zu Beginn, Mietverhältnis vor M begonnen und nicht in M endend, keine Zahlung in den ersten Tagen
  von M + 1): Eine Zahlung am 02.01. „Februar“ ist eine Vorauszahlung, ebenso die erste Zahlung „Februar“ am 05.01., wenn
  ein anderer Mieter des Objekts am 03.01. die Erfassung begann, und bei einem Altvertrag mit Fälligkeit nach Ablauf des
  Monats ist der 28.01. die Januarmiete. Dort still „nicht erfasst“ verschwiege der Januar einen Rückstand (eine erste
  Fassung des Zweigs tat das). Eine Zahlung Anfang M + 1 hält M auch bei genanntem M + 1 geführt: Sie ist dann am ehesten
  die Miete von M und tilgt ihn; „nicht erfasst“ machte sie zum Guthaben. Nennt eine Zahlung jenes Tags M oder einen späteren
  Monat als M + 1, bleibt M geführt. `designationChangesNothing` (bank/monthEffect.ts) vergleicht deshalb nur den Beginn,
  nicht `paidOn`/`named`: Am 28.01. ändert „Februar“ gegenüber „ohne Monat“ kein Geld, und der Kontoauszug fragt nicht.
  **Folge bei bestehenden Daten**: Wer den früher als offen angezeigten Januar nach einer Zahlungserinnerung nachgezahlt
  und die Nachzahlung ohne Monat erfasst hat, sieht jetzt ein Guthaben in Höhe der Nachzahlung; mit dem Monat „Januar“ an
  ihr greift #911, und das Konto ist ausgeglichen (ebenso eine Nachzahlung „Dezember 2024“ nur zusammen mit „Januar“, sonst
  läge eine Lücke dazwischen). Tests: calc-mietkonto-uebertrag.test.ts, markPaid.test.ts und invariant-mietkonto.test.ts
  („#913“, Bestände aus `followingMonthFirst` in testing/rentStock.ts, eigener Zufallsstrom).
- **Jahr mit Übertrag**: `openingBalanceCents` (01.01.) und `closingBalanceCents` (31.12.), Endsaldo(Y) =
  Anfangssaldo(Y+1). Ein Monat zählt Teile mit Datum bis zum 31.12. (eine Dezemberzahlung für Januar deckt den
  Januar), `paidLaterOn` nennt die spätere Deckung. `paidYearCents` und `balanceCents` bleiben das Jahr allein
  (Kontoauszug), `arrearsCents` ist der mahnfähige Rückstand fälliger Monate **über alle Jahre**. Ein Mietverhältnis
  ohne Tag im Jahr mit offenem Saldo steht in `carriedOnly`. Wer jeden Monat genau das Soll zahlt, sieht dieselben
  Zahlen wie vor #281 (Orakel server/testing/fifoLedger.ts, invariant-mietkonto.test.ts).
- **Abrechnungsreife nur Anzeige** (E5): Offene Vorauszahlungen eines abgerechneten Zeitraums (erteilt = abgeschlossen
  mit `sentAt` bis zum Stichtag, oder Frist abgelaufen) zählen in `notDemandableCents` mit Grund (`inStatement`,
  `creditedAsPaid`, `deadlinePassed`), nicht in `arrearsCents`; Kaltmiete und Pauschale nie. Die Tilgung fragt nie
  nach Frist oder Versand. Die Abrechnungen kommen als `statements` aus der Route ([ledgerStatements.ts](ledgerStatements.ts)
  baut sie aus Schnappschuss und Abschlüssen; Heizvorauszahlung bei Weg d über `separateOwner`); ohne sie keine
  Klassifikation (Tests, Regression). **Stichtag der Reife ist auch in einer vergangenen Jahresansicht heute** (`asOf`,
  Praxistest vor 0.22; vorher der 31.12. des Jahres, Entwurf E5): Die offenen Posten daneben sind von heute, und eine
  Vorauszahlung, die „Gezahlte ansetzen“ in die Nachzahlung gelegt hat, stand sonst in Kopfzahl, Rückstandsliste und Auszug
  des Vorjahres zugleich als Rückstand. Status und Gezahltes der Monate bleiben beim 31.12.; verglichen wird die Anrechnung
  dann mit dem bis heute Gezahlten, und nicht einzeln einforderbar ist nur, was am 31.12. offen und bis heute nicht gezahlt
  ist; was seither einging, bleibt zum 31.12. Rückstand (Durchsicht S1). Die Rückfrage beim Archivieren misst den Rückstand am Übergang, die Reife mit
  `maturityAsOf` aber heute (`rentArrearsUntil`). **Bekannte Grenze** (Durchsicht, Befund 5, bewusst so): Eine Zahlung nach
  Abrechnungsreife tilgt weiter zuerst die nicht mehr einzeln verlangbaren Vorauszahlungen (VIII ZR 84/17 Rn. 53),
  etwa 800 € im April 2025 zuerst die offene Vorauszahlung Dezember 2024 einer im März erteilten Abrechnung. Die
  Tilgung bleibt stichtagsunabhängig, damit Mietkonto und Steuer dieselben Teile haben (Entwurf E5).
- **Rückstand ab dem Fälligkeitstag** (#334, löst #133 ab): `monthIsArrears` in calc.ts, eine Stelle für `tenancyAccount`,
  `ledgerRows` und `prepayment.arrears`. Ohne Stichtag alles fällig; ab dem Ersten des übernächsten Monats immer, bis zum
  Monatsersten nie Rückstand, dazwischen `monthDue` mit dem vereinbarten (nicht dem geführten) Mietverhältnis und
  `property.state` aus dem Schnappschuss. `notDue` gilt bis einschließlich zum Tag vor `arrearsFrom`. Je Monat mit Soll und
  Stichtag stehen `dueOn`, `creditExpectedBy`, `arrearsFrom` an der Zeile, `paidAfterExpected` (aus
  `MonthCoverage.coveredOn`) nur als Auskunft, nie als Verzug. `RentLedger.asOf` nennt den Stichtag. Die Fristregeln stehen
  in `legalBasis.values` nur, wenn `prepayment.arrears` erscheint. `holidaysChecked` an den Optionen ist ein Testgriff. Die
  Tilgung fragt weiter „am oder nach dem Monatsersten“ (bekannte Grenze E7 bei „nach Ablauf“ und späten festen Tagen).
  Orakel: server/testing/dueOracle.ts (Feiertage aus der Vergleichsliste), Invarianten in invariant-mietkonto.test.ts.
- **Offene Monate als bezahlt erfassen** (#608, [markPaid.ts](markPaid.ts), rein): `POST /api/rentledger/:year/mark-paid/plan`
  mit `{ tenancyIds, through, includePaidLater? }` plant aus `rentLedger` (dieselbe Zeile wie die Seite) je gewähltem Mietverhältnis und Monat
  bis `through` mit Soll eine Mietzahlung über Soll − gezahlt (ein `notRecorded`-Monat mit dem Soll abzüglich der Mietzahlungen,
  die ihn laut Verwendungszweck nennen; keiner `notDue`), `designatedMonth` = der Monat, Datum `rentPaidOn` (shared/rentDue.ts: Fälligkeitstag aus `rentDueOn`,
  höchstens der Monatsletzte, nie nach heute; der Monatsletzte, weil eine Dezembermiete „nach Ablauf“ sonst im Januar
  stünde und eine erste Zahlung vom 01.02. die Erfassung erst im Februar beginnen ließe). **Nachprüfung**: `rentLedger`
  auf dem Schnappschuss mit den neuen Zahlungen; ein geplanter Monat, der danach nicht `paid` ist, steht in `unresolved`
  (typisch: eine Zahlung ohne Monat nach dem Fälligkeitstag hat einen Teil getilgt und geht danach an eine ältere
  Forderung; kein Cent geht verloren). Ein Mietverhältnis, bei dem ein Monat außerhalb des Plans schlechter oder besser gedeckt
  steht oder der Rückstand steigt (gewählt nur, wenn zugleich ein Monat außerhalb des Plans weniger getilgt ist, #918: eine
  Rückzahlung vor dem bisherigen Beginn rückt ins Konto), steht in `othersAffected`, mit Jahr und Grund (`recordingStart`:
  rückwirkende Zahlungen verlegen den Beginn der Erfassung; `shifted`: Zahlungen tilgen andere Monate; `earlierBookings`: ein Monat ist weniger getilgt und der Rückstand steigt, #918). Geprüft wird das
  Jahr der Ansicht und jedes Jahr danach bis heute, für alle Mietverhältnisse (Durchsicht M1; die Route reicht je Jahr
  Schnappschuss und Abrechnungen herein).
  **Vor der ersten erfassten Zahlung** (#888): Ein Monat, der vor dem Monat der ersten erfassten Mietzahlung des
  Mietverhältnisses liegt (Art `rent`, Betrag > 0, Datum bis heute, über alle Jahre), nicht `notRecorded` ist und von der
  Tilgung gedeckt (`paidLaterOn` oder `paid`; ohne die Zahlungen für genau diesen Monat), steht in `paidLater` und wird
  ausgelassen. Fall: Miete anfangs bar oder über ein anderes Konto, Überweisungen ohne Monat tilgen nach § 366 Abs. 2 BGB
  die ältesten Monate, jeder spätere Monat steht im Verzug. `includePaidLater: true` plant ihn wie einen
  `notRecorded`-Monat; die Nachprüfung nennt die späteren Jahre mit Grund `shifted`. Bewusst nicht dazu: eine verspätete
  Zahlung eines sonst pünktlichen Mieters und der Verzug nach der ersten Zahlung (sonst doppelt gebucht, Guthaben). Ohne
  die Angabe ist der Plan wie vorher; die Wahl geht in die Marke.
  Beides geht in die Marke (SHA-256 über Anfrage und Plan). `POST …/mark-paid` mit `token` plant in derselben
  Schreibschlange neu, 409 mit neuer Vorschau bei Abweichung, sonst `insertPayments` (repository.ts: eine Transaktion,
  je Rumpf Verschmelzung und `guardPayment` wie POST /api/payments) und ein Eintrag im Verlauf, dessen Satz die Zahl
  nennt (`retitleCurrentGroup`). 400: `through` nicht im Jahr oder nach dem laufenden Monat (`today()`), keine oder fremde
  Mietverhältnisse. Invariante in invariant-mietkonto.test.ts.
- **Auszug und Zahlungserinnerung je Mietverhältnis** (#696, `rentStatement` in calc.ts, `RentStatementView` in
  shared/types.ts): `GET /api/rentledger/:year/statement/:tenancyId` liefert, nur lesend und mit demselben Schnappschuss
  und denselben Optionen wie die Ansicht, die **unveränderte Zeile** des Mietkontos (`row`, `null` ohne Tag im Jahr), je
  Monat Soll, Getilgtes, Offenes und die Teile der Tilgung je Zahlung mit Tag (`slices` aus `tenancyAccount`: bis zum
  31.12. in `payments`, danach in `laterPayments`, nur Auskunft; die Route setzt `fromDeposit` an eine Zahlung aus einer
  Verrechnung der Kaution),
  dazu die offenen Monate: die Summanden von `arrearsCents` je Monat (`arrearsByMonth`, an derselben Stelle gezählt wie
  die Summe) mit Fälligkeitstag, also mahnfähiger Rückstand fälliger Monate über alle Jahre ohne die nicht mehr einzeln
  einforderbaren Vorauszahlungen; für ein Mietverhältnis ohne Zeile nach der Regel von `carriedOnly`. Der Auszug eines
  vergangenen Jahres steht **wie die Ansicht zum 31.12.**; eine spätere Deckung nennt `paidLaterOn` der Zeile, spätere Teile
  `laterPayments` aus derselben Tilgung (keine zweite Regel für Status und Offenes). `reminder` kommt **immer aus der Ansicht des laufenden Jahres** (`today()`),
  denn nur sie zählt jede Zahlung bis heute; mit `arrearsOffset`, wenn sich ein Teil mit nachgezahlten Vorauszahlungen ausgleicht (#790, unten). Unbekanntes Mietverhältnis: 404. Die Oberfläche (client/src/rentLetter.ts)
  formatiert nur; keine zweite Rechnung. Nichts wird gespeichert. Nachzahlungen aus der Abrechnung stehen nicht darin;
  der Auszug nimmt sie aus `GET /api/settlement-claims`. Invarianten: invariant-mietkonto-auszug.test.ts (auch Feiertage), Route:
  api-zahlungen.test.ts (auch anderes Objekt: 404), Kaution: api-kaution.test.ts.
- **Monat laut Verwendungszweck**: nur an `rent` und nur für einen Monat des Mietverhältnisses (400 in `guardPayment`,
  repository.ts); fällt er später heraus (Beginn oder Ende geändert), bleibt er stehen, wirkt wie keine Bestimmung und
  steht in `designatedOutside`. Die KI setzt ihn nie, der Kontoauszug nur als bestätigte Entscheidung des Vermieters (#693,
  Abschnitt „Kontoauszug“, Zuordnen).
- **Hinweis `prepayment.arrears`** (E6): Betrag = offene Vorauszahlungen der fälligen Monate des Zeitraums, die diese
  Abrechnung anrechnet, getilgt durch alle Mietzahlungen bis zum Stichtag; ist nur Kaltmiete offen, kein Hinweis.
- **Wahl beim Abschließen** (#790): Dieselben Mieter stehen mit beiden Beträgen in `Settlement.prepaymentArrears`
  (`agreedCents`, `paidCents`, `openCents`; fehlt ohne sie, Golden-Tests unverändert). `POST /api/settlement/:period/close`
  antwortet dann mit 409, `prepaymentArrears` und `prepaymentToken` (SHA-256 über Mietverhältnis und beide Beträge,
  closeQuestion.ts), bis `prepaymentChoice: { token, choices: { <Mietverhältnis>: 'paid' | 'agreed' } }` zu genau dieser
  Liste passt; eine falsche Gestalt ist 400. `paid` setzt in **derselben Transaktion** die Jahreskorrektur des Zeitraums
  auf das Gezahlte (`setPaidPrepayments`, dieselbe Zeile wie „✎ anpassen“), danach wird neu gerechnet, geprüft und
  eingefroren: Es gibt keinen Abschluss ohne die Korrektur und keine Korrektur aus einer abgebrochenen Rückfrage, und
  Anschreiben, Übersicht, offene Posten, Steuer und `deviation` lesen dieselbe Zahl (api-abschluss.test.ts). `agreed`
  schließt wie bisher ab; nach dem Versand führt das Mietkonto die Differenz als `creditedAsPaid`, bei `paid` als
  `inStatement`; in beiden Fällen nie in `arrearsCents` (Invariante dort). Nur die Abrechnung des Objekts fragt; die
  getrennte Heizkostenabrechnung (Weg d) kennt den Hinweis nicht. **Gezahlt** ist, was laut Mietkonto bis zum Stichtag
  eingegangen ist, über alle Monate des Zeitraums; ein noch nicht fälliger, unbezahlter Monat zählt nicht (Abschluss vor
  dem Ende des Zeitraums). **Wiederöffnen** (Durchsicht M1): `setPaidPrepayments` merkt jede so eingetragene Korrektur mit
  Betrag in `prepayment_paid_choices` (Schritt 0114); `reopenSettlement` löscht sie, wenn sie noch diesen Betrag trägt
  (sonst hat der Vermieter sie geändert, sie bleibt), und die Vermerke des Zeitraums. **Mieter mit Rechnung**
  (Integrationsdurchsicht Geld S1-10, M2): `PrepaymentArrear.vatInvoice` (gesetzt in index.ts, `isVatInvoice`); für ihn
  gilt nur `paid`, denn die Rechnung darf nur Gezahltes als gezahlt ausweisen (BT-113, § 14 Abs. 5 Satz 2 UStG). `agreed`
  lehnt der Abschluss mit 400 und Satz ab (`refuseAgreed` in closeQuestion.ts), die Rückfrage der Oberfläche bietet nur
  „Gezahlte ansetzen“ mit Begründung. Liegt für Mieter und Zeitraum eine Rechnung im Archiv, lässt das Wiederöffnen
  Korrektur und Vermerk stehen (`dropPaidChoices`): Die Rechnung nennt genau diesen Betrag, und eine Zahlung nach dem
  Ausstellen ergäbe sonst eine Berichtigung (UStAE 14.11 Abs. 4, R3 in api-rechnung-berichtigung.test.ts). Keine Spalte an der Korrektur, weil
  `writeTenancyChildren` alle Korrekturen neu schreibt; kein neuer Leser des eingefrorenen Stands. Unabhängig davon nennt
  `prepayment.override-below-paid` (warning) eine Jahreskorrektur unter dem laut Mietkonto Gezahlten mit beiden Beträgen
  (auch von Hand eingetragen); gerechnet wird weiter mit der Korrektur. Die Oberfläche fragt je Mieter
  (client/src/prepaymentChoice.ts), die Rückfrage „Guthaben trotz offener Vorauszahlungen“ (#763) nur noch vor dem Druck
  und nicht für Mieter, für die beim Abschluss gewählt wurde (`decidedArrears`). **Danach gezahlt** (zweite Durchsicht
  M1, [laterPrepayments.ts](laterPrepayments.ts)): Rechnet eine abgeschlossene Abrechnung weniger Vorauszahlungen an, als
  laut Mietkonto für ihren Zeitraum bis heute gezahlt sind (meist ging der Rest nach dem Abschluss ein, auch mit Monat
  laut Verwendungszweck), steht der Unterschied dem Mieter zu: Der offene Posten trägt ihn als `laterPrepaymentCents`
  und mindert seinen Rest (Regel 3 in settlementClaims.ts), `dueCents` bleibt der zugestellte Saldo. Zahlungen des Mieters
  tilgen dabei nur die Nachzahlung, Auszahlungen nur Guthaben und Nachgezahltes (zwei Seiten je Posten, dritte Durchsicht
  M1); der Rest darf das Vorzeichen wechseln: Zahlt der Mieter die ganze Nachzahlung, schuldet der Vermieter das
  Nachgezahlte, und nichts landet in `unassigned`. Ein Posten mit Ergebnis 0 nimmt keine Bestimmung an (`guardPayment`);
  die Zeile im Mietkonto bucht seine Auszahlung deshalb ohne (`claimPaymentForm`). Die Tilgung im
  Mietkonto bleibt unberührt (der Monat ist getilgt, `inStatement`), also nichts doppelt und nichts verloren
  (invariant-vorauszahlung-gezahlt.test.ts: Zahlungen + offener Posten + Rückstand + `creditedAsPaid` = Kaltmiete +
  Kostenanteil). Rechnet die Abrechnung die vereinbarten an, bleibt es 0. **Monate vor der Erfassung sind kein Geld**
  (vierte Durchsicht M1): nachgezahlt = in erfassten Monaten gezahlt − (angerechnet − Soll der Monate davor, nie unter 0);
  so setzt auch „Gezahlte ansetzen“ sie an, und eine Abrechnung, die vor dem Beginn des Mietkontos abgeschlossen wurde,
  bekommt kein erfundenes Guthaben. Gerechnet an `today()` in index.ts
  (`ledgerFactsOfStock`, daraus `laterPrepaymentsOfStock`) für Mietkonto, Übersicht und Kontoauszug, für Abrechnungen des Objekts und getrennte Heizkostenabrechnungen (`owner` an `LedgerStatement`).
  **Vorauszahlungen im Saldo der Abrechnung** (abschließende Durchsicht S1, [absorbedPrepayments.ts](absorbedPrepayments.ts)):
  Rechnet eine abgeschlossene Abrechnung je Mietverhältnis weniger an als vereinbart, fordert ihr Brief den Rest mit der
  Nachzahlung. Eine Zahlung **ohne Monat**, geleistet **nach dem Tag des Abschlusses** (Tag von `closedAt`; `sentAt` fehlt
  oft und lässt sich ändern), füllt diese Monatsteile deshalb nur bis zur Anrechnung (`AbsorbedPrepayment` in
  rentAllocation.ts) und tilgt darüber hinaus die nächste offene Schuld; sonst stünde nach „Gezahlte ansetzen“ und Zahlung
  des Briefs jeden Monat derselbe Rückstand im Mietkonto. Eine Zahlung bis zum Tag des Abschlusses tilgt wie ohne die
  Angabe, auch wenn sie erst danach erfasst wird, und zählt dann als nachgezahlt; ebenso eine Zahlung mit Monat. Monate
  vor Beginn des Mietkontos zehren die Anrechnung mit ihrem Soll aus dem Vertrag auf (`sollCents`). Eine getrennte
  Heizkostenabrechnung gilt für die Wohnungen, die ihre eigene Anlage versorgt (Kesseltausch). Wiederöffnen und erneutes
  Abschließen setzen den Stichtag neu; Zahlungen zwischen altem und neuem Abschluss werden so verteilt, als wäre erst am
  neuen Tag abgeschlossen worden. Ein Abschluss ohne lesbaren Tag, der weniger angerechnet hat als vereinbart, ist eine
  409 mit Satz (`ClosedAtUnreadable`), kein stilles Weglassen der Regel. `snapshotFor` und
  `heatingSnapshotFor` setzen die Angabe an jedes Mietverhältnis, so lesen Mietkonto, Steuer, Abrechnung,
  `laterPrepayments` und Kontoauszug dieselbe Tilgung; Wiederöffnen nimmt sie weg.
  **Ausgleich mit dem Rückstand** (vierte Durchsicht S3): Tilgt eine Miete mit Monat danach eine alte, nachgezahlte
  Vorauszahlung, steht derselbe Betrag als Rückstand im Mietkonto. Im selben Durchgang liefert `ledgerFactsOfStock` den
  mahnfähigen Rückstand heute je Mietverhältnis; `settlementClaimsView` trägt an Posten mit Betrag zugunsten des Mieters
  `rentArrearsOffsetCents` (höchstens bis zum Rückstand und **höchstens bis zum Nachgezahlten**, je Mietverhältnis einmal,
  jüngste Abrechnung zuerst; die eine Stelle ist `withArrearsOffsets`). Ein Guthaben ohne Nachgezahltes gleicht sich nie
  von selbst aus: Das wäre eine Aufrechnung, die eine Erklärung braucht (§ 388 BGB). Den Rückstand rechnen Ausgleich und
  Kontoauszug an einer Stelle (`currentArrearsOf`, Abrechnungen bis zum 31.12. wie die Seite Mietkonto). Mietkonto und
  Cockpit verlangen dafür keine Auszahlung, `claimPaymentForm` und `offsetHints` nehmen nur den Rest, und der Kontoauszug
  (`bankLedgerOf`, `matchSettlement`) schlägt nur den Rest als Auszahlung vor. **Der Ausgleich ist Anzeige** (achte Durchsicht):
  Gebucht wird er nicht; das Verrechnen als Buchung (verknüpfte Buchungen, eigenes Feld, Kontoauszug) folgt mit der
  Aufrechnung als eigenes Vorhaben. Der Zustand „offen −X, Ausgleich X“ bleibt stehen; zahlt der Vermieter dennoch aus,
  sinkt das offene Guthaben und mit ihm der Ausgleich. Die Abschlüsse liest `ledgerStatementsOfYear`, dieselbe Stelle wie
  Mietkonto, Rückstand und Kontoauszug (siebte Durchsicht S1). Am Rückstand im Mietkonto des
  laufenden Jahres sagt `arrearsOffsetNote`, dass dieser Teil weder zu mahnen noch auszuzahlen ist. Die Zahlungserinnerung
  zur Miete (#696) **erklärt die Verrechnung** (Integrationsdurchsicht 0.21 S1, Durchsicht S-c: weniger zu fordern, weil
  ein Guthaben gegenübersteht, ist objektiv eine Aufrechnung, §§ 133, 157, 388 BGB; also offen statt verdeckt):
  `reminder.arrearsOffset` der Route `/api/rentledger/:year/statement/:tenancyId` trägt die Summe der Ausgleiche der
  Posten des Mieters (aus `claimsViewOf`, derselben Stelle wie `GET /api/settlement-claims`, höchstens bis `totalCents`),
  ihre Bezeichnungen, den Rest und das ganze offene Guthaben dieser Posten (`creditCents`, S-a). Der Brief nennt die offenen
  Monate und ihre Summe wie bisher, darunter „Verrechnet mit nachgezahlten Vorauszahlungen …“ und „Zu zahlen“, und einen
  Satz, dass das Guthaben mit dem Rückstand verrechnet wird (ein größeres Guthaben mit dem Rest, der dem Mieter außerdem
  zusteht); Bitte um Zahlung und QR-Code nennen nur den Rest. Das Fenster sagt dem Vermieter, den verrechneten Betrag danach
  nicht zusätzlich auszuzahlen. Das Mietkonto bucht die Verrechnung nicht; dort bleibt der Ausgleich Anzeige, solange der
  Rückstand besteht. Ganz ausgeglichen gibt es nichts zu erinnern. Die Erinnerung zum Posten gibt es für
  einen Posten mit Ausgleich nicht, denn er ist ein Guthaben. **Kontoauszug** (S1, S2): Ohne
  Zahlung zum Posten ist auch die Nachzahlung laut Brief (`dueCents`) ein genauer Betrag (`byLetter` in
  bank/settlementMatch.ts); die Auszahlung eines Postens mit Ergebnis 0 wird ohne Bestimmung vorgeschlagen.
- **Offene Posten aus der Abrechnung** (#763, [settlementClaims.ts](settlementClaims.ts), rein, **die eine Stelle**):
  je Mietverhältnis und aktuellem Abschluss (Objekt und Weg d) Nachzahlung oder Guthaben, die angerechneten Zahlungen der
  Art „Abrechnung“ (nach dem Ende des Zeitraums, in ihrer Richtung, die älteste Abrechnung zuerst) und der offene Rest;
  was keiner Abrechnung zuzuordnen ist, steht in `unassigned`. **Zuerst die bestimmten Zahlungen** (`designated_settlement`,
  § 366 Abs. 1 BGB, nur gegen ihren Posten und **immer ganz**, in jeder Richtung: offen = Ergebnis − Nachgezahltes −
  zugeordnete Zahlungen; nach Wiederöffnen mit kleinerem oder umgekehrtem Ergebnis wechselt der Rest das Vorzeichen, ein
  Posten mit Ergebnis 0 bleibt, solange eine zugeordnete Zahlung auf ihn zeigt, `designationKeysOf`), danach die
  unbestimmten (nur in ihrer Richtung, nur in dem, was die bestimmten je Seite übrig lassen; ihr Überschuss allein steht
  in `unassigned`); eine Bestimmung ohne Posten gilt als keine (`staleDesignations`). Der Client fragt vor einer
  Zuordnung gegen den offenen Rest (`designationDirectionQuestion`). Gesetzt nur über `guardSettlementDesignation` (repository.ts): Art „Abrechnung“, abgeschlossene Abrechnung des Objekts
  bzw. einer seiner Anlagen, und das Mietverhältnis hat dort ein Ergebnis (gelesen mit `balancesIn`) oder eine Zahlung zeigt
  schon darauf (Ergebnis 0 nach dem Wiederöffnen, `designatedPayment` am Posten; Client und Kontoauszug bestimmen dann
  ebenso), sonst 400 mit Satz. Es lesen der Kontoauszug (`bankLedgerOf`), `GET
  /api/settlement-claims?property=` (Mietkonto, Cockpit, Zahlungserinnerung) und die Übersicht „Ergebnis je Mieter“
  (`openBalanceCents`, nur JSON). Die Tilgung der Miete nach § 366 BGB berührt es nicht. Entscheidungen und Invarianten:
  docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md, „Offene Posten aus der Abrechnung“.
- **Nur die Miete** (#280): `payments.kind` ist `rent` oder `settlement` (fehlend: Miete,
  `isRentPayment`). Nachzahlungen und Guthaben (negativ) aus der Abrechnung verteilt das Mietkonto
  nicht, es führt sie in `settlementYearCents` bzw. `settlementOnly`. `prepayment.arrears` und
  `tenanciesWithoutPayment` fragen nur Mietzahlungen. Ein mit der Miete verrechnetes Guthaben ist
  volle Miete plus negative Abrechnung. Die Kaution gehört nicht dazu (#228).
- **Leerstand und Mietausfall** (#1108, [vacancy.ts](vacancy.ts), Typen in shared/vacancy.ts): `GET
  /api/vacancy/:year?property=` (Jahr 1950 bis laufendes, sonst 400; `format=csv`). Gezählt wird `countWindow`: das
  Kalenderjahr, im laufenden bis heute, ab `ownershipTransferOn`, bis vor `archivedOn`. Je Tag der Stand nach
  `statesOn` (shared/occupancy.ts, dieselbe Regel wie die Belegung): vermietet, über die Zimmer belegt, als Zimmer mit
  der vermieteten Wohnung belegt (`withFlat`), selbst genutzt (auch ein Zimmer der selbst genutzten Wohnung) oder frei;
  nur frei ist Leerstand. Ein Mietverhältnis mit Ende vor Beginn ist keine Grundlage; eine Inklusivmiete schätzt mit
  ihrem Betrag und trägt `inclusive` (wie #1107). **Entgangene Kaltmiete ist eine Schätzung**: je freiem Tag die Kaltmiete des
  Mietverhältnisses, das zuletzt vor dem Tag begann, in seinem letzten Monat (`rentIn`); je Monat Miete mal Tage durch
  Tage des Monats, gerundet. Ohne Mietverhältnis davor keine Schätzung (`withoutBasisDays`, ein künftiges zählt nicht);
  ist eine Wohnung mit Zimmern als Ganze frei und hat eigene Miete, schätzt nur sie (`coveredByFlatDays` bei den Zimmern).
  Sie geht in keine Zahl der Steuer oder Abrechnung ein. **Rückstand laut Mietkonto**: `rentLedgerOfStock` des Jahres
  mit dem Tag heute (derselbe Stand wie `GET /api/rentledger/:year`, Stichtag `arrearsAsOf` = dessen `asOf`), je Mietverhältnis `ledgerArrears` (shared/rentArrears.ts, dieselbe
  Regel wie das Cockpit); `TenancyStartMissing` steht als `arrearsError`, der Leerstand bleibt. CSV `VACANCY_CSV_HEADER`
  in der Zusage (export-zusage.test.ts, docs/daten-backup.md), Dateiname `vacancyFilename` (shared/vacancy.ts). In der
  Schlange wird nur gelesen, gerechnet danach (wie #1100). Tests: vacancy.test.ts, api-leerstand.test.ts
  (centgenau gegen das Mietkonto).

### Steuer (Anlage V)

`taxReport`: Einnahmen (Soll aus `rentLedger`, Ist aus den Zahlungen), Werbungskosten nach
`ANLAGE_V_GROUP`, §35a-Summe, Gesamt- und selbstgenutzte Fläche (#68: **das Private wird gemessen**,
Grundmenge ist das ganze Gebäude), Überschuss. Beschreibende Gruppen statt fester Zeilennummern.

- **Maßgeblich ist das Ist** (#70, § 11 Abs. 1 EStG); das Soll bleibt umschaltbar zum Abgleich
  (Logik in [client/src/taxView.ts](../../client/src/taxView.ts)). Ein Soll als Vorgabe wäre unsichtbar
  falsch, 0 € dagegen sichtbar. **Die Summe zählt jede Zahlung nach Datum** (sonst fielen die im Januar
  eingehende Dezembermiete nach Auszug und der vorgezogene Dauerauftrag aus beiden Jahren); **ihre Aufteilung
  kommt aus derselben Tilgung wie das Mietkonto** (rentAllocation.ts, #312, Entwurf
  docs/superpowers/specs/2026-10-30-steuer-zufluss-design.md). Beide Arten zählen; `settlementBackPaymentsCents`
  und `settlementRefundsCents` stehen daneben.
- **Zugeflossenes nach Zeilen** (`income.received`, `receivedIncome` in calc.ts): jeder Teil einer Mietzahlung im Jahr
  seines Datums; Monat im Jahr oder später: Kaltmiete Zeile 15/18, Vorauszahlungen und Pauschale Zeile 20; Monat davor:
  Zeile 25 brutto (Auslegung); ohne Forderung Zeile 15/18 (`unallocatedCents`). Zeile 21 wie bisher aus den Zahlungen
  der Abrechnung. Es gilt Zeile 15/18 + 20 + 25 + 21 = `paidCents` − `forwardCents` + `fromPreviousCents`. Je Mietverhältnis (`byTenancy`, auch ohne Zeile im
  Mietkonto) und Wohnung (`byUnit`); `relatives` sind die Teilsummen der Mietverhältnisse an Angehörige (Zeilen 19, 22,
  23), die Summen umfassen alle. Inklusivmiete nach demselben Modell wie `costModels` (`tenancyCostModel`).
  `possibleDeposits`: Mietzahlung gleich der Kaution bis 31 Tage um den Beginn, nicht gleich dem Soll des ersten vollen
  Monats, ohne Rückstand zu tilgen. Option `received: false` (Rückgriffe nur auf Werbungskosten) lässt die Tilgung weg,
  alle übrigen Felder bleiben. `received` steht nicht in tax-golden.json (`incomeFingerprint`), sondern in
  tax-received-golden.json (Generator `withPaymentVariety`).
  **Oberfläche** (#312 PR 3, [client/src/taxIncome.ts](../../client/src/taxIncome.ts)): `incomeTable` ordnet `received` den
  Zeilen aus `anlageVLines` zu (mit Angehörigen 19, 22, 23 eigens, das Soll bei 15/18 und 20 mit Vermerk; Inklusivmiete
  als „davon“ bei 15/18, beide Spalten; Soll der Angehörigen aus `received.relatives`), Summe = Zeile 32. **Eine Quelle für
  die maßgebliche Summe** (Durchsicht S1): `received.totalCents` (Zeile 32) und `surplusReceivedCents` rechnet nur calc.ts,
  die Beträge der Zeilen nur [shared/taxIncomeLines.ts](../../shared/taxIncomeLines.ts) (`incomeLines`, `tenancyIncome`)
  für Seite, Einnahmen.csv und Gesamtsicht; `paidCents`/`surplusPaidCents` bleiben nach Datum (tax-golden.json).
  Hinweise nur mit Betrag (`turnOfYear`, `turnOfYearOldLease`, `lateDecember` als Satz ohne Titel, `unallocatedPayment`,
  `possibleDeposit`, `formerYears`). Das Steuer-ZIP trägt `Einnahmen.csv` (`incomeCsv` in taxReceipts.ts, je `byTenancy`, eine Zahlung ohne Mietverhältnis als eigene Zeile, Zehn-Tage-Regel in beide Richtungen und „gezahlt“ nach Datum).
- **Zehn-Tage-Regel** (§ 11 Abs. 1 Satz 2 EStG, zwingend): Zahlung **und** Fälligkeit müssen in den zehn Tagen um den
  Jahreswechsel liegen (H 11 EStH; BFH IV R 309/84; tragend BFH X R 2/21). Mietfuchs kennt die Fälligkeit nur aus dem
  Gesetz (`bgb.rent-due-at-start`): **Mietverhältnis, das am 01.09.2001 nicht bestand** (§ 556b Abs. 1 BGB, die
  Januarmiete ist in jedem Land spätestens am 07.01. fällig): Am 22.12. bis 31.12. für Januar Gezahltes **zählt im
  Folgejahr** (`forwardCents`, dort `fromPreviousCents`, in Zeile 15/20), sofern der Januar-Abschnitt in der Frist fällig
  ist (Mietverhältnis spätestens ab 01.01.; bei Beginn im Januar nicht, solange der Server nicht mit Feiertagen rechnen darf, #290); eine Rücklastschrift folgt der
  zurückgenommenen Zahlung (`reversesPaidOn`); die Dezembermiete war Anfang Dezember fällig,
  Anfang Januar gezahlt bleibt sie im neuen Jahr (Zeile 25), `lateDecemberCents` = 0. **Mietverhältnis, das am
  01.09.2001 bestand** (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB, § 551 BGB a. F.: Monatsende; Vertragsdatum, sonst Beginn):
  nichts verschoben, nur beziffert (`forwardOldLeaseCents`, `lateDecemberCents`) mit dem Vorbehalt „nur wenn laut Vertrag
  am Monatsende fällig“. **Vereinbarte Fälligkeit** (#334, `Tenancy.rentDue`): „zu Beginn“ wie § 556b, „nach Ablauf“
  verschiebt nichts und wird nicht beziffert (die Texte der Bezifferung sprechen vom Altvertrag), ein fester Tag
  bis zum 8. verschiebt wie „zu Beginn“ (der verschobene Tag ist in jedem Land spätestens der 10.01., Test über alle
  Länder), sonst nur, wenn der nach § 193 verschobene Tag im Januar in der kurzen Zeit liegt und jeder Tag bis dahin
  `holidaysCheckedOn` ist (vor 1995 nie). Rückwärts wird bei vereinbarter Fälligkeit nichts beziffert (bekannte Grenze). Die Zahl der Tage steht im Register (`estg.short-period-days`, gefragt für das Jahr, zu dem die
  Zahlung gehört), auch für den Hinweis am Zahlungsdatum der Kostenposition (`tenDayWindow`). Das Mietkonto verschiebt
  nie, es bleibt beim Datum.
- **Vorauszahlungen**: `taxReport` führt `prepaymentSollCents` und `prepaymentSettlementCents`
  (aus der Abrechnung, bei Abschluss eingefroren, nie ein zweites Mal ausgelegt). Die Oberfläche
  erklärt einen Abstand, **ohne ihm eine Ursache zuzuschreiben** (Jahreskorrektur und
  unterschiedliche Grundmengen tragen beide bei).
- **Zeilen**: Nummern nur, wo der amtliche Vordruck sie belegt (2025: 11, 12, 33/34, 87/88; Zeile 21
  für 2023 bis 2025). **Die eine Tabelle ist `anlageVLines(year)`** ([client/src/anlageV.ts](../../client/src/anlageV.ts),
  #96, Durchsicht X5): Kopf, Einnahmen, Erhaltungsaufwand (55/56, verteilt 57 bis 72), 76 bis 78, je Jahr mit
  Fundstelle; ein nicht gelesenes Jahr ist `null`, ein nicht nachgesehener Block fehlt. `settlementLine` in taxView.ts
  liest daraus. Die Seite zeigt den Zufluss in
  zwei Teilen, die zusammen den Zufluss ergeben (`paidWithoutSettlementCents`,
  `settlementBalanceCents`), sonst zählte mancher den Saldo doppelt. Kopfzeilen am Mietmodell (#96):
  `costModels` zählt ganz/teilweise inklusiv und Pauschale; die Pauschale bei Zeile 20 ist Auslegung.
- **Erhaltungsrücklage** (#143, #96, Entwurf
  [2026-10-30-steuer-objekt-ruecklage-design.md](../../docs/superpowers/specs/2026-10-30-steuer-objekt-ruecklage-design.md)):
  Die Zuführung ist keine Werbungskosten (`ANLAGE_V_GROUP` = `null`, daneben `reserveContributionCents`); die
  **Entnahme** („Entnahme Erhaltungsrücklage“) ist Erhaltungsaufwand im Jahr der Ausgabe durch die Gemeinschaft (BFH
  IX R 19/24), eigene Gruppe „Erhaltungsaufwand“ vor „Verwaltung & Instandhaltung“ (deren Name steht in den
  Prüfsummen), sonst in allem wie „Nicht umlagefähig“ (Abrechnung, Zuordnung für die Steuer, Kürzung, lose Kostenart).
  An beiden gibt es kein Zahlungsdatum (`allowsPaidOn`, 400 am Server, außer beim Zeitraumwechsel eines alten Datums);
  ihr Jahr ist das angegebene Jahr der Zahlung, sonst das der Abrechnung (`outflowShares` ohne Sonderfall). Das
  Formular überträgt beim Umstellen auf die Entnahme das Jahr eines Datums vor `costItemBody` (`keepPaidOnYear`).
  Hinweise ohne Rechnung: `reserveSuspects`, `reserveWithdrawalSuspects`, `specialLevySuspects`.
- **Kopf der Anlage V** (#96 PR 2, Entwurf B): am Objekt `groundTaxFileNumber` (wie eingegeben, ≤ 40 Zeichen, angezeigt
  ohne Sonderzeichen) und vier Tage zu Kauf und Bau (Z. 7 ab 2025), am Mietverhältnis `relative` (gespeichert nur `true`,
  die Abrechnung liest es nicht); Schritte 0080/0081. `costModels.relativeTenancies` ist eine **Anzahl** und fehlt ohne
  Kennzeichen (Z. 10, Kz. 62); gezählt wird nur, wo im Jahr jemand wohnt (Wohnzwecke, keine Garage nach #135). Kopfzeilen und der gemeinsame Hinweis `acquisitionRelated` (§ 6 Abs. 1 Nr. 1a EStG, mit
  #262) rechnet client/src/taxView.ts aus Bericht und Objekt (`headerRows`, `acquisitionRelated`), kein Feld im Bericht.
  **Summe zur 15-%-Grenze** (#801 PR 7, [taxAcquisition.ts](taxAcquisition.ts)): Nur mit `buildingAcquisitionCostCents`
  am Objekt und in einem Jahr, das die Frist berührt, setzt die Route `/api/taxreport/:year` `acquisitionSum` an den
  Bericht; sonst fehlt das Feld und der Bericht ist byte-gleich (Vergleichstest in api-schaeden.test.ts). Gezählt werden
  `MAINTENANCE_CATEGORIES` brutto mit Vorzeichen (Gutschriften mindern, Rn. 67) **nach Leistung** (Tag der Arbeiten,
  sonst Leistungszeitraum, Zahlungsdatum, Abrechnungszeitraum; Rn. 63), ohne Positionen, die nur an Prüfung oder
  Wartung hängen (Rn. 60). Aus Schäden mit Ursache Dritter, Mieter oder Zufall `exemptCents` (Rn. 61, nur bei Nachweis;
  der Mieter als Dritter ist Auslegung), nie abgezogen; `installationCents` für Arbeiten der Art Einbau. Stufe `warn` ab
  `acquisitionWarnPercent` (Vorgabe 80) der Grenze, `over` darüber; der Hinweis nennt dann § 175 Abs. 1 Satz 1 Nr. 2 AO
  (Rn. 68). Die Berechnung der Steuer liest nichts davon.
  Die Frist läuft allein ab dem Eigentumsübergang (BMF-Schreiben vom 26.01.2026, Rn. 62) und endet nach §§ 187 Abs. 1,
  188 Abs. 2 BGB am Tag gleicher Zahl drei Jahre später; der Hinweis steht auch im Kalenderjahr danach, weil später
  bezahlte Arbeiten mitzählen (Rn. 63). Ist nur der Kaufvertrag eingetragen, rechnet er großzügig vier Jahre ab ihm,
  denn der Übergang liegt danach; ohne Datum kein Hinweis. Grenze und Zeitraum stehen im Register
  (`estg.acquisition-related`, Zeitregel `eventDate`: Beginn der Baumaßnahme), gelesen zum `LAW_AS_OF`.
- **Teilweise Eigennutzung** (#163, `splitForTax`, Entwurf
  [docs/superpowers/specs/2026-10-02-steuer-eigennutzung-design.md](../../docs/superpowers/specs/2026-10-02-steuer-eigennutzung-design.md)):
  jede Position in privat und abziehbar. Direkt zugeordnet ganz zu ihrer Einheit; nicht umlagefähig
  nach der Fläche der betroffenen Einheiten (BFH IX R 26/06); **umlagefähig mit dem Eigenanteil der
  Abrechnung**, damit beide dasselbe sagen, **außer** eine betroffene Einheit liegt außerhalb der
  Abrechnungseinheit: dann bei Schlüsseln über Wohnungen die Gebäudefläche, Hinweis mit Richtung des
  Abstands (`excludedAreaDifference`, Auslegung; `areaPrivateCents` zum Vergleich). Leerstand
  (`vacancy`) ist nicht privat. Nicht verteilt (`noBasis`): Fläche. Bei Abschluss kommen die
  Eigenanteile aus dem eingefrorenen Stand, nur für Positionen mit unverändertem Betrag
  (`closedItemsChanged`). `abziehbar = Betrag − privat`; **der Überschuss rechnet mit
  `deductibleCents`**. Ohne Eigennutzung ändert sich keine Zahl (Invariante). „Nicht umlagefähig“
  lässt sich für die Steuer Einheiten zuordnen (`key: 'direct'`, `participantUnitIds`); die
  Abrechnung liest das nicht. AfA und Schuldzinsen werden nur genannt (§ 82b EStDV unten); einen Nutzungswechsel (#259)
  rechnet die Übersicht nach Tagen (`taxUsage`, siehe Verteilen).
- **Verbilligte Vermietung** (#257, [cheapRent.ts](cheapRent.ts), Grenzen in `estg.cheap-rent`,
  [shared/law/estg.ts](../../shared/law/estg.ts)): Die ortsübliche Warmmiete steht **an der Wohnung**
  (`Unit.localRents`, Tabelle `unit_local_rents`, Staffel ab Monat mit Quelle und Datum), weil sie an Wohnung und
  Zeit hängt und über einen Mieterwechsel weitergilt; die vereinbarte Miete steht am Mietverhältnis. Quote je
  Mietverhältnis und Kalenderjahr = Entgelt / ortsübliche Miete derselben Monate (im angebrochenen Monat nach Tagen,
  `rateInMonth`). **Entgelt** = vereinbarte Kaltmiete (Soll; BFH IX R 7/20, Rz. 11) + gezahlte Umlagen (BMF-Schreiben
  vom 08.10.2004, BStBl I S. 933, Rz. 11; OFD Frankfurt, Rundvfg. vom 17.06.2025, Tz. 3): der Anteil des Mieters an
  den Kosten laut Abrechnung über genau das Kalenderjahr (heute gerechnet, der eingefrorene Stand führt keine
  Mieterzeilen), sonst das Soll der Vorauszahlungen; die Pauschale mit ihrem Soll. Verglichen wird in ganzen Cent,
  nicht über die Gleitkommaquote. Unter der Grenze von Satz 1 (`split`) wird gekürzt, darunter bis Satz 2 (`paid`)
  nur genannt (Totalüberschussprognose nach Verwaltungsauffassung), vor 2012 gar nicht (keine Fassung). „Mieter
  heizt selbst“ ohne Eintrag macht die Quote zur Untergrenze (`lowerBound`, keine Kürzung). **Was der Mieter direkt an
  Dritte zahlt** (IX R 7/20, Rz. 21; OFD Frankfurt, Tz. 3), steht am Mietverhältnis als Staffel je Monat
  (`Tenancy.directCharges`, Tabelle `tenancy_direct_charges`, derselbe Schritt 0066; Staffel, weil die Quote je Monat
  des Mietverhältnisses rechnet), geht nur ins Entgelt (`directChargesCents`), nie in Werbungskosten, Mietkonto oder
  Abrechnung, und hebt `lowerBound` auf. Eingetragen in derselben Karte wie die ortsübliche Miete. Fehlt für einen Monat der Wert, `incomplete`. **Kürzung je
  Position**: Umlagefähiges, das die Abrechnung über genau das Kalenderjahr dem Mietverhältnis zubucht, mit seinem
  Anteil laut Abrechnung × (1 − Quote) (`settledShare`; der Anteil deckt schon seine Tage und folgt dem Schlüssel,
  Durchsicht von PR #422, S1); sonst (nicht umlagefähig, Pauschale, Inklusivmiete, kein Kalenderzeitraum) Betrag ×
  Gewicht (direkt 1, sonst Fläche über die betroffenen Einheiten, IX R 26/06, Auslegung) × Σ (1 − Quote) × Tage /
  Tage des Jahres. Entgeltlicher Anteil der Wohnung = 1 − min(1, Σ (1 − Quote) × Tage / Tage des Jahres); Leerstand
  zählt als entgeltlich (Auslegung, im Rechenweg genannt). Die Quote ist auf zwei Stellen abgeschnitten (S3); die Umlagen
  zählen ohne verrechnete CO₂-Erstattung (`recurringShareCents`, K4). Geprüft wird jede nicht selbstgenutzte Wohnung,
  auch eine vermietete außerhalb der Abrechnungseinheit (K3). Sie steht als `gratuitousCents` an Position, Kostenart, Gruppe und Summe, wird aus dem **abziehbaren** Teil
  genommen und darauf geklemmt, der private bleibt (keine Doppelkürzung); `deductibleCents` = Brutto − privat −
  unentgeltlich. Abgeleitete Zeilen (Betriebsstrom, CO₂-Erstattung), ein Abzug des Betriebsstroms, den die Ausgleichszeile aufhebt
  (selbst getragen oder verknüpft), und eine Heizposition `included` (Ausschnitte der Stromrechnung, die mit ihrem
  Gewicht gekürzt wird, #268) und Positionen ohne Fläche (`unallocated`) bleiben ungekürzt; die Ausnahme ist der Anteil einer
  Verteilung nach § 82b EStDV (`spread:`, unten), denn er ist der Werbungskostenanteil einer gewöhnlichen Position. Ein Abzug, der als dem
  Messdienst gemeldet gilt (`balance.reported`, Regel `deductionReported`), steht als eigene negative Position in der
  Steuer und wird wie jede Position gekürzt (Integrationsdurchsicht 0.13.0, M1). Die Übersicht.csv des Steuer-ZIP bekommt die Spalte „unentgeltlich“ nur mit
  einem unentgeltlichen Teil. Ohne Eintrag fehlt `cheapRent`, und keine Zahl ändert sich (Prüfsummen tax-golden.json).
  Invariante: invariant-steuer-verbilligt.test.ts.
- **Jahr des Abflusses** (#255): Allein `outflowShares` ([outflow.ts](outflow.ts)) bestimmt es,
  Rangfolge `paidOn` (Datum der ganzen Zahlung), dann `taxYear`, dann Beginn des Zeitraums
  (`statedOutflowYear` in [shared/paidOn.ts](../../shared/paidOn.ts) für Formular und Schreibwege). Keine
  andere Stelle leitet ein Steuerjahr ab. **Ohne Datum gilt das Abrechnungsjahr** (bewusst, damit
  keine veröffentlichte Zahl wandert; Prüfsummen in outflow.test.ts). Ein Datum, das das wirksame
  Jahr ändert, `taxYear` widerspricht oder außerhalb Beginn − 1 bis Ende + 3 liegt, braucht
  `confirmPaidOn` (409 `question: 'paidOn'`), beim Aufteilen je Teil (`splitPaidOnQuestions`).
  Datierte Positionen und solche mit angegebenem Jahr behalten beim Zeitraumwechsel ihr Jahr (`keepsTaxYear`, #478).
  Die Jahre des **Abzugs** einer verteilten Position (§ 82b EStDV) nennt `deductionPlan` in derselben Datei, aufbauend
  auf diesem einen Jahr des Abflusses. Kein Datum bei
  `external`, an Zuführung und Entnahme der Erhaltungsrücklage (#96) und am Abzug beim Betriebsstrom (er folgt seiner
  Stromrechnung, Quelle `bill`, #267).
  Die Belegbuchung belegt es nie vor (Rechnungsdatum ≠ Zahlungsdatum). Teilzahlungen kommen mit
  #292 über dieselbe Funktion. Über alle Jahre ändert ein Datum weder Summe noch privaten Teil
  (invariant-steuer-summe-zahlungsdatum.test.ts).
- **Verteilung nach § 82b EStDV** (#262, Entwurf `2026-10-30-erhaltungsaufwand-verteilen-design.md`): Die Wahl steht
  an der Position (`spreadYears`, 2 bis 5, fehlend = nicht verteilen), das vorzeitige Ende (Abs. 2) am Objekt
  (`spreadRestYear`). **Die Jahre des Abzugs rechnet allein outflow.ts** (`deductionPlan`, Raten mit `planRates`),
  aufbauend auf `outflowShares`, das unverändert bleibt: Die Position fließt genau einmal ab, nur ihr Abzug reicht über
  bis zu fünf Jahre. `taxReport` verteilt **D = Betrag − privat** (Eigennutzung im Jahr des Abflusses Y0): Rate 1 in Y0,
  der Rest als `deferredCents`; in jedem Folgejahr eine abgeleitete Zeile `spread:<Position>:<Y0>` mit Betrag 0,
  `deferredCents` = −Rate, Kostenart, Gruppe und Einheiten der Position (`spreadFrom`). Je Zeile, Kategorie, Gruppe und
  Summe gilt Betrag = privat + unentgeltlich + verschoben + abziehbar. Raten nach `spreadRates` (Rest-Cent vorn), dazu
  der Bruttoanteil (`grossCents`, Zeile 57/59); mit Ende am Objekt trägt das Jahr des Endes den Rest, liegt es in Y0,
  wird nicht verteilt, liegt es davor, wirkt es nicht. **Verbilligte Vermietung**: jede Rate im Jahr ihres Abzugs mit der Quote dieses Jahres,
  gerechnet wie eine Position dieses Jahres über den Bruttoanteil, geklemmt auf die Rate (Anleitung zur Anlage V: Kürzung
  nur in 87/88). Die Folgejahre holt `taxReportFor` (`carriedRates`): je Y0 einmal der Bericht jenes Jahres mit
  `carried: false, received: false`, ohne verteilte Position gar nichts; eine Rate von 0 ergibt keine Zeile. Der Block
  `expenses.spread` (Zeilen 57 bis 72: `started`, `carried`, `thisYearCents`) und `spreadIgnored` (Wahl, wo nicht
  verteilt werden kann) sind Auskunft für die Seite. Die Übersicht.csv des Steuer-ZIP hat dann die
  Spalte „verteilt § 82b EStDV“ und die Raten aus Vorjahren als Zeilen ohne eigenen Beleg (`derivedTaxLines`), der Beleg
  liegt nur im Archiv des Jahres der Zahlung. **Oberfläche** (#262 PR 3, [client/src/taxSpread.ts](../../client/src/taxSpread.ts)):
  Spalte „verteilt“ (`showsDeferred`, der Betrag mit Wort statt Vorzeichen: „… in Folgejahre“, „… aus 2025“, die Übersicht.csv behält das Vorzeichen; die Tabelle ist am Handy gestapelt; die Kennzahl nennt „in Folgejahre verschoben“ und „aus Vorjahren“ getrennt, `deferredParts`), Satz an der Zeile, Block „Zu verteilender Erhaltungsaufwand“ mit den Zeilen 57 bis 72
  aus `anlageVLines` (ein Ursprungsjahr, das der Vordruck nicht mehr führt, ohne Nummer; D = 0 steht nicht darin), Hinweise `spreadConditions`
  (Warnung), `spreadCarried`, `spreadNothingDeductible`, `spreadIgnored`, und `acquisitionRelated` auch ohne Datum, wenn eine
  Verteilung beginnt; Lexikon `spread82b` (die Schritte tragen `term`). D = 0 ergibt in den Folgejahren bewusst keine Zeile.
  Im Kostenformular das Feld nur bei `allowsSpread` (`showsSpread` in costForm.ts), sonst schickt der Rumpf `null`; ein
  Wechsel der Kostenart leert die Wahl (`keepSpread`) und sagt es. Invarianten: invariant-steuer-verteilung.test.ts. Wo verteilt werden
  kann, sagt `allowsSpread` ([shared/spread.ts](../../shared/spread.ts)): „Nicht umlagefähig“ oder „Entnahme
  Erhaltungsrücklage“, Betrag über 0, kein Abzug beim Betriebsstrom, `external` erlaubt; sonst 400 (`requireSpread`),
  außer eine so gespeicherte Wahl bleibt unverändert stehen (krumm, nicht kaputt) oder der Wechsel des Zeitraums trägt
  sie weiter. Setzen, Ändern, Entfernen an einer gespeicherten Position und ein anderes Jahr an einer verteilten fragen
  nach (`spreadQuestions`, 409 `question: 'spread'`, bestätigt mit `confirmSpread`), nicht beim Anlegen und beim Wechsel
  des Zeitraums; beim Aufteilen einer gespeicherten Position einmal. Zahlungsdatum, Jahr der Zahlung und Verteilung
  fragen **in einer** Rückfrage (`askOnce`, `joinQuestions` in shared/paidOn.ts: alle Sätze, der Rat einmal am Ende,
  `question` das erste noch fehlende Kennzeichen); bestätigt wird jedes Kennzeichen für sich, das Formular schickt nach
  einer Rückfrage alle mit. Abgelehnt wird vor jeder Rückfrage, auch wenn ein anderer Teil der Rechnung die Wahl nicht
  tragen kann (`requireSiblingsSpread`). **Eine Wahl je Rechnung**: An einem Teil geändert,
  schreibt `syncSourceSpread` sie an alle Teile der Quelle, in derselben Transaktion (`afterReplace` der Sammlung).
  **Ein Jahr des Beginns je Rechnung** (Integrationsdurchsicht 0.14, S1): Flössen die Teile einer Quelle ohne Datum in
  verschiedenen Kalenderjahren ab (`partOutflowYears`), lehnt der Server eine Wahl ab (400, `spreadPartsRefusal` in
  shared/spread.ts: „Bitte tragen Sie das Datum der Zahlung an allen Teilen dieser Rechnung ein …, oder an allen dasselbe
  Jahr der Zahlung“), beim Aufteilen (`saveCostItemSplit`) und am Teil, wenn sich Wahl, Zahlungsdatum oder Jahr der
  Zahlung ändern (`requireSourceOneYear`); das Formular zeigt denselben Satz am Feld (`SpreadField`, `problem`, nur nach
  einer Änderung dieser Angaben) und vor der Rückfrage zum Aufteilen. Mit Verteilung und Jahr der Zahlung trägt beim
  Aufteilen jeder Teil dieses Jahr, auch einer in einem Kalenderjahr (`partTaxYear`). Beim Wechsel des Rhythmus bekommt
  jeder neue Teil einer verteilten Position ohne Zahlungsdatum ihr bisheriges Jahr der Zahlung als `taxYear`, ohne Frage
  (`spreadPinned`/`keptTaxYear` in db/periodChange.ts); die Vorschau nennt es, wo ein Teil dadurch als verschoben steht. Bewusste Grenze: Jeder Teil wird für sich auf
  den Cent verteilt, die Raten eines Jahres können deshalb um bis zu (Zahl der Teile − 1) Cent von denen der ganzen
  Rechnung abweichen; Summe und Jahre stimmen.
  Die Übernahme aus dem Vorjahr leert sie (carryOver.ts). Die Abrechnung liest beide Felder nie.
  **Ende am Objekt** (#262 PR 4): `spreadRestYear` (1900 bis 2200, sonst 400) fragt beim Setzen, Ändern und Entfernen
  nach, wenn sich der Abzug einer verteilten Position dadurch ändert (`spreadRestQuestions` in shared/spread.ts,
  `requireSpreadRest` in repository.ts, 409 `question: 'spread'`, bestätigt mit `confirmSpread`); das Formular
  (Stammdaten, „Objekt bearbeiten“ unter „Für die Steuer (Anlage V)“, `SpreadRestField`) zeigt das Feld nur mit einer
  verteilten Position oder einem gespeicherten Jahr und stellt dieselbe Rückfrage. Liegt das Ende im Jahr der Zahlung, nennt der
  Bericht die Position in `spreadRestBeforeStart`; ein Ende davor wirkt auf die Position nicht (Durchsicht S2). Hinweise `spreadRest`, `spreadRestBeforeStart`;
  bei einem Wechsel weg von der Vermietung (`usageLeftRentalUnits`) während einer Verteilung ohne Ende in diesem Jahr ein
  Satz im Hinweis `usageChangedInYear` (`spreadUsageChangedText`, Durchsicht K2). Erbfall nach BFH IX R 31/19
  (Rest beim Erblasser); R 21.1 Abs. 6 Sätze 2 und 3 EStR 2012 gelten danach als überholt. Schenkung als Auslegung
  gekennzeichnet (wie Abs. 2; FG Münster 4 K 422/15 E lehnt die Übertragung auf einen Einzelrechtsnachfolger ab).
- **Gesamtsicht über alle Objekte** (#96 PR 3, Entwurf Teil C, [taxOverview.ts](taxOverview.ts)): `GET
  /api/tax/overview?year=`, installationsweit wie Belege und Backup. Je Objekt **ein** `taxReportFor` (derselbe Bericht
  wie `/api/taxreport`, die Rückgriffe der Verteilung mit `received: false`) und daraus dieselben Felder: Einnahmen =
  Zeile 32 (`received.totalCents`, Zeilen aus `incomeLines`), Werbungskosten nach Raten (`deductibleCents`, dazu privat,
  unentgeltlich, `deferredCents`), Rücklage, Überschuss `surplusReceivedCents`, Soll zum Abgleich; nie `paidCents` oder
  `surplusPaidCents`. Typ `TaxOverview` in shared/types.ts (Auslegung gegen den Entwurf: beide Seiten brauchen genau
  diesen Typ, wie `TaxReport`). `hasRental` = Mietverhältnis im Jahr, Einnahmen nach Zeile 32 oder abziehbare
  Werbungskosten (Leerstand, R-C); eine Zahlung, die nach der Zehn-Tage-Regel ins andere Jahr gehört, zählt nicht
  (§ 11 Abs. 1 Satz 2 EStG). Nur dann eine laufende Nummer, in der Reihenfolge der Objekte, und nur diese Objekte zählen
  in `totals` (Summe der sichtbaren Beträge). Ein Objekt ohne steht neutral da, ohne Aussage über die Pflicht zur
  Anlage V. Scheitert ein Bericht, trägt die Zeile die Meldung und zählt nicht in die Summe; ab ihr bekommt kein Objekt
  mehr eine Nummer, bis der Fehler behoben ist. Oberfläche: Karte „Alle Objekte {Jahr}“ zuletzt auf der Steuerseite, erst ab zwei
  Objekten, nicht im Druck ([client/src/taxOverview.ts](../../client/src/taxOverview.ts)). Invariante I4:
  invariant-steuer-gesamt.test.ts (auch die Schranke von einer Sekunde bei zehn Objekten mit Verteilung).
- **Überschuss über die Jahre** (#1100, [surplusYears.ts](surplusYears.ts), Typen in shared/surplusYears.ts): `GET
  /api/tax/overview/years`, installationsweit wie die Gesamtsicht. Je Kalenderjahr von `firstYearOf` (frühestes Jahr aus
  Zahlungen, Zahlungen auf Forderungen, Zeitraum, Jahr der Zahlung und Zahlungsdatum der Kostenpositionen, ein Jahr Luft
  davor; nicht der Beginn eines Mietverhältnisses, das trüge nur führende Nulljahre; Angaben vor `PLAUSIBLE_FROM` 1950
  zählen nicht) bis zum laufenden **genau `taxOverview`**, gerechnet nach `readData` (in der Schlange nur gelesen); daraus je Objekt `cells` nur für Jahre mit `hasRental` oder
  Fehler (`incomeCents`, `deductibleCents`, `surplusCents`) und `totals` nur für Jahre, in denen eines davon dasteht
  (Summe wie `totals` der Gesamtsicht, `failed` nennt Objekte mit Fehler). Führende Jahre ohne Betrag (0 € Einnahmen und
  0 € Werbungskosten, nur ein Mietverhältnis) fallen je Objekt und in der Summe weg; ein Nulljahr danach und ein Jahr mit
  Fehler bleiben. Nichts wird neu gerechnet. `format=csv` mit
  `scope=property` (`?property=`) oder `scope=all` (JSON ist installationsweit und übergeht `scope`), Kopfzeile `SURPLUS_CSV_HEADER` in der Zusage
  (export-zusage.test.ts, docs/daten-backup.md); Veränderung zum Vorjahr aus `surplusRows` (shared, dieselbe wie im
  Fenster). Tests: api-steuer-gesamt.test.ts (centgenau gegen `/api/taxreport/:year` und `/api/tax/overview?year=`),
  invariant-steuer-gesamt.test.ts (Zufallsbestände, Objekt mit Fehler).
- **Verschiebung anzeigen** (`shiftNotes`, nur Auskunft): Jede Position trägt `outflow`; liegt das
  Jahr außerhalb der Kalenderjahre ihres Zeitraums, heißt sie verschoben (`settlementPeriod`,
  `movedOut`), und jede Verschiebung steht auf jeder Seite genau einmal. `unstatedCount` nur, wo das
  Formular ein Datum anbietet (`allowsPaidOn`). Eine Heizposition unter eigener Heizperiode nimmt
  ihren Zeitraum aus der Heizperiode (`plantRules`), nie aus dem Schlüssel.
- **Betriebsstrom: die Stromrechnung zählt genau einmal** (#268): Heizposition `included` und Abzug
  sind Ausschnitte derselben Rechnung. `operatingPowerBalance` rechnet je Steuerjahr **C = Σ Abzüge −
  Σ Heizpositionen `included`**, mit Vorzeichen und ohne Klemme, als abgeleitete Zeile
  `operating-power-balance:<Jahr>` beim Allgemeinstrom. Der Abzug steht im Jahr seiner Stromrechnung
  (#267); ein verknüpfter Abzug nimmt den Heizanteil aus dem Teil seiner Heizposition
  (`foreignHeatQuota`, dafür löst `taxReportFor` Verweise über alle Positionen des Objekts auf). Der
  private Teil folgt dem Heizanteil, ohne zuordenbare Anlage der Gebäudefläche (Auslegung). Ein Abzug
  ohne Verweis bei einer Anlage mit Messdienst gilt als dem Messdienst gemeldet und zählt nicht, außer der
  Vermieter hat am Abzug „nicht gemeldet, selbst getragen“ angegeben (#270, `operatingPowerReported`,
  Regel in `deductionReported`); dann zählt er wie ohne Messdienst. Ohne Angabe bei Kesseltausch mit
  beiden Anlagen: `operatingPowerAmbiguous`, mit Angabe nie. Negativer Allgemeinstrom ohne Kennzeichnung bleibt
  (`unmarkedPowerCredits`). Invariante S1: privater Teil über alle Jahre gleich, wo immer Rechnung,
  Abzug und Heizposition stehen.

## Update-Hinweis

[update.ts](update.ts): **Nur mit Zustimmung** (`settings.updateCheck === 'on'`, im Cockpit gefragt)
fragt der Server `releases/latest` bei GitHub, höchstens einmal am Tag; ohne Zustimmung geht keine
Anfrage hinaus. Nach Fehler eine Stunde Pause, bei Rate-Limit bis `retry-after`/`x-ratelimit-reset`
(höchstens ein Tag). „Jetzt prüfen“ höchstens einmal pro Minute, gleichzeitige Aufrufe teilen eine
Anfrage; Links nur ins eigene Repo. Kein Selbst-Update des Servers (#20), sondern eine Anleitung je Betriebsart
([client/src/update.ts](../../client/src/update.ts)); im Programmfenster unter Windows aktualisiert das Fenster selbst
(electron-updater, scripts/CLAUDE.md „Automatische Updates“), auf dem Mac nennt `downloadUrl` das passende `.dmg`. Dort
lädt die Zustimmung neue Versionen also auch herunter; die Frage im Cockpit und „Über Mietfuchs“ sagen es, wenn das
Fenster zuständig ist (`owner === 'window'`, `DOWNLOADS_TOO` in client/src/components/Update.tsx, K8), ebenso
docs/datenschutz.md. Ändern lässt sich `updateCheck` im Fenster nur vom Rechner selbst (unter „API“). Version aus `server/package.json`
([version.ts](version.ts)); Betriebsart aus `globalThis.Bun` (`binary`, an Systemort `package`, im Paketordner
des Microsoft Store `store`), `NKA_RUNTIME=docker`, sonst `npm`. Bei `store` (#500) fragt der Server nie bei
GitHub, auch nicht mit Zustimmung, und die Oberfläche fragt nicht danach: Updates bringt der Store, und ein
GitHub-Release erscheint Tage vor der Zertifizierung. `NKA_UPDATE_URL` lenkt die Abfrage um. SemVer mit Vorabversionen
(#166): ein Tag mit Vorabversion wird nie angeboten; läuft selbst ein Kandidat, ist die fertige
Version gleicher Nummer ein Update.
**Umstieg aufs Programmfenster** (#517): `desktopOffer` im Stand (`desktopOfferFor(mode, platform)`, Plattform
hineingereicht) ist `windows` bzw. `macos` nur bei `binary`/`package` unter Windows und macOS, sonst `null`, und `null`, sobald
der Datenordner den Vermerk des Umzugs trägt (`movedAway`, je Anfrage `readMovedMarker`: dort ist alles nur zum Ansehen); er steht
auch ohne Zustimmung da, denn er braucht keine Anfrage. Die Karte im Cockpit (`DesktopHint`, Logik in client/src/update.ts)
bildet ihre Links aus festen Adressen (Store-Seite mit der ID aus scripts/store-submit.mjs, `releases/latest`), nie
aus der Antwort von GitHub; „Später“ speichert die installierte Version in `settings.desktopHintDismissed`.

## Browser beim Start (#735)

Nur wo Mietfuchs beim Start selbst einen Browser öffnet (`OPENS_BROWSER` in index.ts: `STANDALONE && !IN_WINDOW`, also
`binary`, `package` und die Programmdatei aus dem Store); unter `CI` öffnet sich nie einer. Logik in
[browser.ts](browser.ts), Plattform, Umgebung und Dateisystem hineingereicht (`BrowserProbe`, `systemProbe` nur in
index.ts). **Vorrang** (`browserPlan`): `settings.openWith`, dann `BROWSER`, dann der Standardbrowser (`xdg-open`,
`open`, `cmd /c start`); fehlt der gewählte, geht es mit dem Nächsten weiter, mit Satz in der Konsole, und scheitert
sein Start (spawn wirft oder meldet `error`), versucht `launchBrowser` den Standardbrowser. **Sicherheit**: gespeichert wird nur eine Kennung
aus `BROWSER_IDS` (shared/browsers.ts, Spalte `settings.open_with` in Schritt 0109 ohne Bedingung, damit ein weiterer Browser keinen
Neubau braucht; read.ts liest eine unbekannte als „ohne Wert“). `PUT /api/settings` nimmt nur `null`, den gespeicherten
Wert oder eine Kennung eines hier gefundenen Browsers (`acceptOpenWith`, 400 sonst, außerhalb von `OPENS_BROWSER` jede
Kennung), eine Änderung nur vom Rechner selbst (`fromThisComputer`, sonst 403; Unverändertes geht durch). Gestartet wird nur, was `findBrowsers` unter festen Namen an festen Orten findet (absolute PATH-Ordner,
`/snap/bin`, `/var/lib/snapd/snap/bin`, Flatpak; `/Applications`; Program Files, `%LOCALAPPDATA%`). Gewählter Browser und
`BROWSER` starten ohne Shell, der Standardbrowser unter Windows weiter über `cmd /c start`. `BROWSER` setzt der Nutzer selbst;
ein Eintrag mit Ordner muss absolut sein, ein Name wird nur in absoluten PATH-Ordnern gesucht, unter Windows nur eine `.exe`. `GET /api/settings` trägt
`browsers` (gefunden, je Anfrage gesucht; `fromEnv` nur, wenn BROWSER etwas Auffindbares nennt; `atThisComputer`), `/healthz` (volle Antwort) `openWith`, damit ein zweiter Start
(belegter Port, Zwilling in instanceGuard.ts) dieselbe Wahl nimmt, ohne die Datenbank zu öffnen.
