# Datenordner, zwei Instanzen, Umzug ins Programmfenster

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Ort des Datenordners (#517)

[dataLocations.ts](../../server/src/dataLocations.ts): Die Programmdatei (Bun, `binary`/`package`) unter Windows und macOS schreibt beim
Start, wenn im Ordner ein Bestand liegt (`mietfuchs.sqlite` oder `db.json`, auch ein nicht zu öffnender), Pfad von Datenordner und Programmdatei, Version und Zeitpunkt nach
`%LOCALAPPDATA%\mietfuchs-standorte\standorte.json` bzw. `~/Library/Application Support/mietfuchs-standorte/standorte.json` (höchstens
20 Orte, der zuletzt benutzte zuerst, Pfade unter Windows und macOS ohne Groß/Klein verglichen, über Zwischendatei
und Umbenennen). Eigener Ordner `mietfuchs-standorte`, weil `Mietfuchs` der Datenordner (Windows ohne Schreibrecht
neben der Datei) bzw. der Ordner von Electron (macOS) sein kann. Das spätere Programm mit eigenem Fenster
liest sie für den Umzug der Daten. **Nie mit `CI`** (nur `1` oder `true` zählt, `ciSet` in ci.ts; ein `CI=false` schaltet nichts ab), nie unter Node (auch nicht mit `NKA_RUNTIME=binary`), nie aus
dem Store; ein Fehler wird nur gemeldet. In docs/datenschutz.md genannt.

## Zwei Mietfuchs auf demselben Datenordner (#517, Durchsicht M2)

[instanceGuard.ts](../../server/src/instanceGuard.ts), eingesetzt in index.ts nach dem Binden und vor dem Öffnen der Datenbank. Der Port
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

[relocation.ts](../../server/src/relocation.ts) (Fundorte, Suche, Beschreibung, Vermerk, Entscheidung, Vergleich; ohne Server), Routen und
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
