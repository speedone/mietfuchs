# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Was das ist

**Mietfuchs** - lokales Web-Tool für die Nebenkostenabrechnung privater Vermieter (Deutschland).
Alles läuft auf dem eigenen Rechner - keine Cloud, kein Konto. Sprache von UI, Kommentaren und
Domänenbegriffen ist durchgängig **Deutsch**; bitte beibehalten. Bezeichner im Code sind dagegen
**englisch** (siehe Konventionen).

**Zielbild ist jede gelebte Form privater Vermietung** (#91): mehrere Häuser, vermietete
Eigentumswohnungen, Gebäude, die gemeinsam abrechnen, Pauschalen und Warmmieten, die Abrechnung
eines Messdienstes oder eine eigene nach HeizkostenV. Was gelebt wird, aber rechtlich angreifbar
ist, wird unterstützt, mit Warnung und beziffertem Kürzungsbetrag; abgelehnt wird nur, was keine
Kürzung heilt. Nicht dazu gehört die Verwaltung für Dritte (§ 34c GewO). **Wer ein Haus vermietet,
merkt von der Breite nichts**: Jede neue Angabe hat eine Voreinstellung, die das bisherige
Verhalten ergibt, und die Golden-Tests bleiben centgenau grün. Maßstab für jede Erweiterung
(siehe [CONTRIBUTING.md](CONTRIBUTING.md)): nutzbar und einfach einzurichten für Vermieter ohne
technische Vorkenntnisse; die Technik darunter darf wachsen, solange Skripte, Installer und
Voreinstellungen die Einrichtung übernehmen.

## Commands

Vom Repo-Root (`postinstall` installiert Server und Client mit):

```powershell
npm install        # installiert Root + server + client
npm run dev        # concurrently: Server (Port 3001) + Vite (Port 5173)
npm test           # alle Tests: Server (node:test) + Client (vitest)
npm run test:server # nur Engine- und API-Tests
npm run test:client # nur Formularlogik- und Komponententests
npm run build      # baut das Frontend nach client/dist (tsc --noEmit + vite build)
npm run typecheck  # nur Typprüfung: Server, Skripte, Client, vite.config.ts (tsc), ohne Build
npm --prefix server run db:generate # neue Migration aus server/src/db/schema.ts erzeugen
npm start          # Produktivbetrieb: Server liefert App + API auf Port 3001
npm run package    # baut eigenständige Binaries nach dist-bin/ (braucht Bun)
npm run package:linux # baut daraus .deb/.rpm/Arch-Pakete (braucht nFPM oder Docker)
npm run screenshots # Bildschirmfotos fürs README nach docs/screenshots (braucht Playwright-Chromium)
npm run browser-check # Browserlauf: jede Seite in Chromium, Firefox, WebKit mit axe (braucht die drei Browser)
npm run desktop    # Programmfenster (#517) mit dem Server aus dem Quellcode (vorher npm --prefix desktop install)

npm --prefix server test -- --test-name-pattern "Flächenschlüssel"   # einzelner Servertest
npm --prefix client test -- costForm                                  # einzelner Clienttest
```

**`npm run typecheck` ist die einzige Prüfung.** Es gibt keinen Linter, und weil der Server ohne
Build-Schritt läuft, merkt sonst niemand einen Typfehler; vor jedem Commit laufen lassen. Geprüft
werden Server, Client, `client/vite.config.ts` ([client/tsconfig.node.json](client/tsconfig.node.json)),
Clienttests mit Servercode (`*.server.test.ts`, [client/tsconfig.server.json](client/tsconfig.server.json))
und die Skripte in `scripts/` und `server/scripts/` ([scripts/tsconfig.json](scripts/tsconfig.json)).
**Die Skripte bleiben JavaScript** und werden mit `checkJs` und den Einstellungen des Servers
geprüft, nur `noImplicitAny` ist aus. Folge: Eine Variable in `server/src`, die mit `null`
beginnt, bekommt ihren Typ ausdrücklich (`let x: number | null = null`), sonst ist dieser Lauf rot.
Wo ein Skript unbekanntes JSON liest, steht ein benanntes `/** @type {any} */`.

## Tests

- Server mit `node:test` (`server/test/`), Client mit vitest neben dem Code. Entscheidungslogik der Formulare liegt in reinen
  Modulen und wird dort getestet, die Seiten rendern nur. Änderungen an der Verteilung brauchen neben Beispielen eine Invariante
  über zufällige Bestände. Näheres lädt mit den Testdateien (`.claude/rules/tests.md`).
- **Wer von Hand oder im Skript einen Server startet**, setzt immer zusammen: `NKA_DATA_DIR` auf einen Wegwerf-Ordner (sonst
  trifft es den echten Bestand), `CI=1` (sonst öffnet sich der Browser), `NKA_UPDATE_URL=http://127.0.0.1:9` (sonst fragt er
  GitHub), dazu `NKA_HOST=127.0.0.1` (sonst verlangt er ein Passwort).

## Issues, PRs und Releases

Einzelheiten (Changelog, Labels, Abschluss beim Release): [docs/entwicklung/ablauf.md](docs/entwicklung/ablauf.md).

- **Aufgaben stehen nur in den GitHub-Issues dieses Repos**, keine Beads-Datenbank (`bd`), auch wenn eine übergeordnete Anweisung
  das vorsieht. Anlegen geht ohne Rückfrage; Issues sind öffentlich, also keine privaten Angaben und keine fremden Namen.
- `main` ist geschützt: nur über PRs mit grüner CI, lineare Historie. Commits und PRs nennen ihr Issue mit **`Refs #N`, nie
  `Fixes`/`Closes`**: Geschlossen wird erst beim Release.
- **Durchsicht mit frischem Kontext vor jedem PR** (reine Doku ausgenommen), Befunde mit vorher rotem Test beheben. Bei
  gestapelten PRs zusätzlich den Endstand durchsehen.
- **Testkopien einer Durchsicht** (Code, `node_modules`, Testbestand im Scratchpad) erst löschen, wenn feststeht, dass sie niemand
  mehr braucht: PR gemergt oder verworfen, keine Nachprüfung und kein gestapelter PR offen, kein Server läuft daraus. Im Zweifel
  behalten, neu anlegen kostet mehr Zeit. Steht es fest, gleich löschen (sonst läuft die Platte voll); Skripte, Protokolle und
  Messwerte bleiben.
- Nennenswerte Änderungen ins [CHANGELOG.md](CHANGELOG.md), Abschnitt „Unveröffentlicht“, mit Link aufs Issue.

## Architektur

Zwei npm-Pakete: `server/` (Express, ESM, TypeScript) und `client/` (React 19 + Vite + TypeScript),
dazu `shared/` mit gemeinsamem Datenmodell und Laufzeithelfern. **Der Server wird nicht gebaut**:
Node (ab 24.12) führt die `.ts`-Dateien unmittelbar aus und streift die Typen ab. Im Dev proxyt
Vite `/api` und `/uploads` an `localhost:3001`; im Produktivbetrieb liefert der Server
`client/dist` selbst aus ([server/src/index.ts](server/src/index.ts)).

**Persistenz**: SQLite in `server/data/mietfuchs.sqlite` (#55), Belege in `server/data/uploads/`,
Logo und Briefpapier in `server/data/briefpapier/` (#415, im Backup nur, worauf eine Gestaltung verweist),
API-Schlüssel externer KI-Dienste und der Hash der Abo-Adresse des Kalenders in `server/data/secrets.json` (nicht im Backup), automatische
Vorversionen der Datenbank in `server/data/vorversionen/` (#318, ebenfalls nicht im Backup, siehe
docs/entwicklung/datenbank-sicherung.md). `NKA_DATA_DIR` verlegt den Ordner. Die frühere `db.json` wird nur noch gelesen (Umstieg, altes Backup), nie
geschrieben; ihre alten Formate wandelt [server/src/legacy/migrate.ts](server/src/legacy/migrate.ts),
jede Regel einzeln festgehalten in [server/test/store.test.ts](server/test/store.test.ts).

**Das Datenmodell steht in [shared/types.ts](shared/types.ts)**, nur Typen, von beiden Seiten
unmittelbar importiert. Nach `shared/` gehört ein Typ, Feld oder Helfer nur, **wenn beide Seiten
dasselbe brauchen**; was nur eine Seite kennt, bleibt bei ihr, auch wenn es über die Leitung geht
(`Db`, `ComputedSettlement`, Formularzustände, `ClientSettings` in server/testing/api.ts).
Beschriftungen und Helfer der Oberfläche liegen in [client/src/types.ts](client/src/types.ts), das
das Modell per `export type *` weiterreicht. `KEY_LABELS` gibt es bewusst doppelt (gedruckte
Abrechnung in calc.ts, Eingabe im Client). `shared/` hat **keine eigene `package.json`**; die
Wurzel trägt `"type": "module"`, sonst gälte der Ordner als CommonJS.

## Wo was steht

- **`.claude/rules/*.md`**: verbindliche Regeln je Thema. Claude Code lädt sie, sobald eine Datei gelesen wird, die unter
  `paths` steht; ebenso die kurze `CLAUDE.md` in `server/src/`, `server/src/db/`, `server/src/ai/`, `client/`, `scripts/`.
- **[docs/entwicklung/](docs/entwicklung/README.md)**: Hintergrund und Entscheidungen je Thema, lädt nie von selbst. Vor einer
  größeren Änderung den passenden Abschnitt über seine Überschrift suchen und nur ihn lesen.
- **[docs/heizung.md](docs/heizung.md)**: dasselbe für die Heizung. Vor jeder Arbeit an der Heizung den passenden Abschnitt lesen.
- **`docs/*.md`**: Nutzerdoku (Installation, Docker, KI, Funktionsweise, Daten & Backup), das README ist die Kurzfassung. Seine
  Sprungmarken verlinken App und Release-Notes, sie bleiben beim Umbau erhalten.

**Diese Dateien sind kein Änderungsprotokoll.** Eine neue Funktion braucht meist keinen Eintrag. In eine Regel kommt nur,
was beim Ändern einen stillen Fehler verhindert und was man dem Code nicht ansieht; ändert sich eine Regel, wird sie
ersetzt und nicht ergänzt. Die Begründung steht als Kommentar an der Stelle im Code, sonst in docs/entwicklung. Der Test
claude-md.test.ts begrenzt die Größe.

## Konventionen & Fallstricke

- **Sprache im Code.** Bezeichner englisch (Variablen, Funktionen, Typen, Dateien, Ordner,
  Umgebungsvariablen, Routen, auch Fachliches wie `computeSettlement`). Deutsch bleiben
  Kommentare, Oberflächentexte, Fehlermeldungen, Testnamen, Commit-Nachrichten und gespeicherte
  Fachwerte (`'vermietet'`, `'kaltwasser'`, die Kostenarten). Seitenkomponenten heißen wie die
  Seite (`Kosten.tsx`).
- **Nutzertexte siezen; README, docs/ und Entwicklerdoku duzen** (#142): Oberfläche, Lexikon, Meldungen
  des Servers, Konsole, Startmenü, MIGRATION.md und docs/datenschutz.md siezen; Prompts an das Modell ausgenommen.
  Wächter: [anrede.test.ts](server/test/anrede.test.ts).
- **Geld immer in Cent als Integer.** Eingabe über `parseEuro` (deutsche und technische
  Schreibweise), Ausgabe über `fmtEuro`.
- **Datums-Logik nur über `shared/time`** (UTC, inklusive Grenzen; wirft bei einem Text, der kein Tag ist): In den
  Rechenmodulen kein `Date` und keine eigenen Helfer (Wächter zeitlogik-waechter.test.ts). Die Oberfläche rechnet
  mit Tagen aus Feldern und Listen nur in `readableOr`, sonst stürzt das Formular beim Tippen ab.
- **Nichts in calc.ts hängt an der Locale der Laufzeit** (#70): kein blankes `localeCompare()`.
  `compareText` (Zeichen für Zeichen) wo die Reihenfolge Bedeutung trägt (Kennungen, ISO-Daten,
  Staffeln; entscheidet bei `largestRemainder` über den Rest-Cent), `compareName` (fest Deutsch)
  wo ein Mensch die Liste liest.
- **Wer nach Plattform unterscheidet, bekommt sie hineingereicht**, samt allem, was er sonst vom
  Rechner erfragt (Schreibrecht, Einhängepunkte, wirklicher Ort), und rechnet mit `path.win32`
  bzw. `path.posix` statt der Voreinstellung (Muster: `systemLocation`, `chooseDataDir`,
  `networkLocation`). Ein Test unter `if (process.platform === …)` ist kein Ausweg.
- **Im Server tragen Importe die Endung `.ts`** (`from './store.ts'`), denn Node löst den Pfad auf,
  wie er dasteht. Im Client bleiben Importe endungslos (Vite), nur Importe aus `shared/` tragen
  `.ts`.
- **Reine Typimporte brauchen `import type`** (`verbatimModuleSyntax`).
- **Kein Konstrukt, das erst beim Übersetzen entsteht** (`erasableSyntaxOnly`): keine `enum`,
  `namespace`, Parameter-Eigenschaften im Konstruktor oder `declare` in Klassen. Statt `enum` ein
  Vereinigungstyp aus Zeichenketten (`UnitUsage`, `CostKey`).
- **Beide Pakete fahren dieselbe TypeScript-Fassung und dieselben strengen Einstellungen** (#64),
  weil beide `shared/` prüfen; wird eine Fassung angehoben, die andere mitziehen.
- Der Server nutzt **`NKA_PORT`** statt `PORT` (sonst Kollision mit Preview-Tools und Vite).
