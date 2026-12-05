# Unterlagen, Archivieren und Ausstattung & Wartung: Bauplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dokumente und Belege als eine Ablage „Unterlagen“ mit Baum, eigenen Ordnern, Belegnummer und Export für den Steuerberater; ein Eingang für jede Datei; Objekte archivieren, ohne dass Steuer oder Fristen verschwinden; Wartung mit drei Reitern, Liste und Jahresplan.

**Architecture:** Belege (`uploads`) und Dokumente (`documents`) bleiben getrennte Tabellen; eine gemeinsame, reine Baumableitung (`shared/archiveTree.ts`) setzt Mietfuchs-Ordner aus den Stammdaten und eigene Ordner (`document_folders`) zusammen und dient Seite und ZIP. Archivieren ist ein Feld am Objekt, das nur Auswahllisten und Erinnerungen nach dem Übergang filtert; alles mit Jahr oder Frist rechnet ohne es. Vier gestapelte PRs.

**Tech Stack:** Node 24 (TS ohne Build), Express 5, SQLite/Drizzle, React 19, Vite 8, Tailwind 4, vitest, node:test, neu `react-aria-components` (Apache 2.0).

**Spec:** [docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md](../specs/2026-12-05-archiv-und-wartung-ui-design.md) (Abschnitte 1-15). Bezugsentwurf: 2026-12-04-wartung-design.md.

## Global Constraints

- Basis: `main` **nach** #841 (Schäden), fix/praxis-fehler, Praxisrunde A (`feat/praxis-pruefungen`) und B (`feat/praxis-dokumente`). Vorher nichts davon neu bauen. Migrationsnummer = nächste freie nach der letzten dieser Zweige.
- Wer ein Haus vermietet, merkt nichts: Voreinstellungen ergeben das bisherige Verhalten, **Golden-Tests centgenau grün**.
- Wächter-Test „archiviert ändert keine Zahl“ ist Pflicht (Task 9).
- Oberfläche siezen, keine Geviertstriche (—), keine fremden Softwarenamen, Auswahltexte ≤ ~30 Zeichen, Handy 390 px ohne seitliches Scrollen, axe im Browserlauf grün.
- Server-Importe mit `.ts`, `import type`, kein `enum`; Bezeichner englisch, Texte deutsch.
- Jede Migration zieht mit: migrations.test (Hash), api-umzug `LAST_STEP_INDEX`/`undoLastStep`, journal `TABLE_KINDS`/`UNCONSTRAINED_PARENTS`, journalView `FIELD_LABELS`/`TABLE_FIELD_LABELS`, schema.test, Rücksprung, Backup, `crossPropertyViolations`, Umzug einer Wohnung.
- Rechtsaussagen nur aus `shared/law/` mit Fundstelle; was dort nicht steht, wird nicht gesagt (Spec 5.1a „Kann weg“, 15 laufende Periode).
- Mieternamen nie in `subjectLabel`; nur in ZIP-Namen und Inhaltsverzeichnis.
- `npm run typecheck` vor jedem Commit, nur gezielte Tests, nie volles `npm test`; Serverstart nur mit `NKA_DATA_DIR`=Wegwerf, `CI=1`, `NKA_UPDATE_URL=http://127.0.0.1:9`, `NKA_HOST=127.0.0.1`.
- Commits deutsch, `Refs #801`/`Refs #802`, Zeile `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Gelöschtes oder verschobenes Mietverhältnis mit Dokumenten in eigenen Unterordnern**: Nach Löschen liegen Ordner *und* Unterordner geschlossen unter „… (gelöscht)“, nichts lose, nichts verloren; Rücksprung stellt den alten Platz her. → Test in Task 3.
2. **Steuer-ZIP vorher/nachher**: Kein Dokument, das heute im Steuer-ZIP eines Jahres steht, fehlt danach (Kündigung!). → Festhalte-Test zuerst in Task 5.
3. **Archiviertes Objekt mit Zahlung im Folgejahr** (Erstattung 2027 nach Übergang 2026): erscheint in Steuer 2027 und Gesamtsicht; Beleg im Eingang zuordenbar. → Tests in Task 9.
4. **Beleg wechselt beim Bestätigen von „Rechnung“ zu „Dokument“ und zurück**: Datei liegt genau einmal, Nummer erst bei Bestätigung, kein Verbrauch beim Wechsel. → Test in Task 7.
5. **ZIP-Namen mit Sonderzeichen und Länge** (Titel mit `/:*?"<>|`, Umlaute, 300 Zeichen, zwei gleiche Titel am selben Tag): Windows-sicher, Pfad < 200 Zeichen, eindeutig durch Nummer. → Test in Task 4.

---

## PR 1: Datenmodell, Nummer, Ordner, Export (Spec 5.1, 5.1a, 6, 7, 11, 14.4-14.6)

### Task 1: Migration Ordner, Nummer, Dauer, Archivieren

**Files:**
- Modify: `server/src/db/schema.ts` (Tabelle `documentFolders`; Spalten an `documents`, `uploads`, `properties`)
- Create: `server/drizzle/01NN_unterlagen.sql` (über `npm --prefix server run db:generate`)
- Modify: `shared/types.ts` (`StoredDocument`, `UploadInfo`, `Property`, neu `DocumentFolder`), `shared/documents.ts` (neue Arten, `DOCUMENT_KIND_LABELS`)
- Modify: alle Mitzieh-Stellen aus Global Constraints
- Test: `server/test/schema.test.ts`, `server/test/migrations.test.ts`, `server/test/api-umzug.test.ts`, `server/test/unterlagen-migration.test.ts` (neu)

**Interfaces:**
- Produces:
  - `document_folders(id TEXT PK, parent_folder_id TEXT NULL → document_folders ON DELETE CASCADE, property_id NULL, unit_id NULL, tenancy_id NULL, equipment_id NULL, damage_id NULL, work_id NULL, name TEXT 1..120, created_at)`; Anker ohne Fremdschlüssel außer `property_id` (Muster `documents.equipment_id`, Kommentar Schritt 0120); CHECK höchstens ein Anker außer `property_id`.
  - `type DocumentFolder = { id; parentFolderId: string | null; propertyId; unitId; tenancyId; equipmentId; damageId; workId: string | null; name: string; createdAt: string }`
  - `documents.folder_id`, `uploads.folder_id` (TEXT NULL), `documents.serial`, `uploads.serial` (INTEGER NULL, eindeutig je Tabelle; Eindeutigkeit über beide prüft `serialViolations`), `documents.permanent` (0/1), `documents.valid_until` (ISO NULL), `documents.generated_ref` (TEXT NULL; CHECK `note_valid` wird zu: `file IS NULL` ⇔ `kind='notiz' OR generated_ref IS NOT NULL`).
  - `properties.archived_on` (ISO NULL), `properties.archive_reason` (`'verkauft'|'uebertragen'|'selbstgenutzt'|'sonstiges'` NULL).
  - `settings.next_serial` (INTEGER).
  - Neue `DocumentKind`: `'kaufvertrag' | 'grundbuch' | 'teilungserklaerung' | 'darlehen' | 'energieausweis' | 'bescheid' | 'abrechnung'` (`abrechnung` nur `generated_ref`, nicht in `OFFERED_DOCUMENT_KINDS`).
  - Datenschritt: Nummern für Bestand nach `created_at`/`uploaded_at`, dann Kennung, Dokumente und verknüpfte Belege gemischt; Belege im Posteingang (ohne Position, ohne Buchung) bleiben ohne Nummer. `permanent` aus `defaultPermanent(kind)` (Task 2).

- [ ] **Step 1: Failing test** `unterlagen-migration.test.ts` „vergibt Nummern nach Anlage, Belege im Posteingang ohne Nummer“: Bestand mit Dokument (2025-01-02), Beleg an Position (2025-01-01), Beleg im Posteingang → Nummern 1 (Beleg), 2 (Dokument), `null`; `settings.next_serial` = 3. Zweiter Test: Mietvertrag bekommt `permanent = 1`, Foto `0`.
- [ ] **Step 2:** `npm --prefix server test -- --test-name-pattern "vergibt Nummern"` → FAIL.
- [ ] **Step 3:** Schema, Migration, Datenschritt, Typen, Mitzieh-Stellen.
- [ ] **Step 4:** Gezielte Tests (schema, migrations, api-umzug, unterlagen-migration, api-dokumente, store) → PASS; `npm run typecheck` grün.
- [ ] **Step 5:** Commit „Unterlagen: Ordner, Belegnummer, Dauerunterlagen und Archivieren im Datenmodell (Refs #802)“.

### Task 2: Regeln Nummer und Dauer

**Files:**
- Modify: `shared/documents.ts`; Create: `server/src/db/serials.ts`
- Modify: `server/src/db/documents.ts` (`insertDocument` vergibt Nummer), Belegverknüpfung (erste Verknüpfung mit Position bzw. erste Buchung vergibt Nummer)
- Test: `server/test/documents-rules.test.ts` (neu), `server/test/api-dokumente.test.ts`

**Interfaces:**
- Produces:
  - `formatSerial(n: number): string` → `'0007'`, `'0142'`, `'12345'`
  - `defaultPermanent(kind: DocumentKind): boolean` → true für mietvertrag, nachtrag, kuendigung, stellplatzvertrag, kaufvertrag, grundbuch, teilungserklaerung, darlehen, versicherung, energieausweis
  - `validIn(doc: Pick<StoredDocument,'permanent'|'validUntil'|'date'|'tenancyId'|'kind'>, year: number, tenancy: { start: string; end: string | null } | undefined): boolean` — dauerhaft: von `date` bis `validUntil` bzw. Ende des Mietverhältnisses (Vertragsarten inkl. Kündigung); sonst Datum im Jahr
  - `nextSerial(db: Executor): Promise<number>` (liest und erhöht `settings.next_serial` in derselben Schreibschlange)
  - `serialViolations(db: Executor): Promise<string[]>` (doppelte Nummern über beide Tabellen), in `crossPropertyViolations` eingehängt

- [ ] **Step 1: Failing tests:** `formatSerial(7) === '0007'`, `formatSerial(12345) === '12345'`; `validIn` Kündigung eines Mietverhältnisses 2019-2023 gilt 2021, nicht 2024; Energieausweis 2022 mit `validUntil 2032-05-01` gilt 2030; Foto 2025 gilt nur 2025; API: zwei Dokumente nacheinander bekommen aufeinanderfolgende Nummern; gelöschte Nummer wird nicht neu vergeben.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** umsetzen. **Step 4:** Tests + typecheck → PASS.
- [ ] **Step 5:** Commit „Unterlagen: Belegnummer beim Ablegen, Dauerunterlagen gelten bis Ende (Refs #802)“.

### Task 3: Eigene Ordner, Verschieben, Löschregeln

**Files:**
- Create: `server/src/db/folders.ts`, Routen in der Routendatei der Dokumente (`RECORD_ROUTES`)
- Modify: Löschen von Mietverhältnis und Wohnung (repository.ts: `unitDependents`, Löschweg Mietverhältnis), `server/src/retention.ts` (Rücksprung mit Ordnern)
- Test: `server/test/api-ordner.test.ts` (neu)

**Interfaces:**
- Produces routes:
  - `GET /api/document-folders` → `DocumentFolder[]` (alle Objekte)
  - `POST /api/document-folders {name, parentFolderId?, anchor: {propertyId?, unitId?, tenancyId?, equipmentId?, damageId?, workId?}}` → `DocumentFolder`
  - `PATCH /api/document-folders/:id {name?, parentFolderId?}`; Verschieben über einen Anker hinweg → 409 `{ subjectChange: { from: string; to: string } }`, mit `?confirm=1` ausgeführt
  - `DELETE /api/document-folders/:id` → Inhalt und Unterordner wandern eine Ebene hoch
  - `PATCH /api/documents/:id/place {folderId, unitId, tenancyId, propertyId}` und `PATCH /api/uploads/:file/place {folderId}`; gleiche 409-Regel; Dokument mit `equipmentId`/`workId`/`damageId` nur innerhalb von Ordnern desselben Ankers (sonst 400 mit Satz)
  - Löschen Mietverhältnis/Wohnung: Body `{ documents: 'keep' | 'delete' }`, Voreinstellung `keep` legt eigenen Ordner „Mietverhältnis ab TT.MM.JJJJ (gelöscht)“ bzw. „<Wohnung> (gelöscht)“ an (unter Wohnung bzw. unter dem Objekt) und hängt Dokumente und Ordner dorthin; `delete` löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung, die übrigen wie `keep`. `unitDependents`/Mietverhältnis-Abhängigkeiten nennen `documents` und `keptAnyway`.

- [ ] **Step 1: Failing tests:** Ordner anlegen, umbenennen, Unterordner, löschen → Inhalt eine Ebene hoch; Verschieben von Schulz zu Meier ohne `confirm` → 409 `subjectChange`; Arbeitsdokument in fremden Ordner → 400; Mietverhältnis mit Dokument in eigenem Unterordner löschen → Ordner „Mietverhältnis ab 01.03.2021 (gelöscht)“ unter der Wohnung enthält Unterordner und Dokument (Review Focus 1); `delete` mit einem aufbewahrten Dokument → dieses bleibt im „(gelöscht)“-Ordner; Rücksprung danach stellt `tenancyId` und Ordner her.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS, typecheck.
- [ ] **Step 5:** Commit „Unterlagen: eigene Ordner, Verschieben mit Rückfrage, Löschen hält Unterlagen zusammen (Refs #802)“.

### Task 4: Baumableitung und Namen im Export

**Files:**
- Create: `shared/archiveTree.ts`, `shared/exportNames.ts`
- Test: `server/test/archiveTree.test.ts`, `server/test/exportNames.test.ts`

**Interfaces:**
- Produces:
  - `type ArchiveNode = { id: string; kind: 'property' | 'common' | 'unit' | 'tenancy' | 'formerTenants' | 'devices' | 'device' | 'damages' | 'damage' | 'works' | 'work' | 'folder' | 'archivedProperties'; label: string; children: ArchiveNode[]; entries: ArchiveEntry[]; anchor: FolderAnchor; custom: boolean; archived: boolean }`
  - `type ArchiveEntry = { source: 'document' | 'upload'; id: string; serial: number | null; date: string; kind: DocumentKind | 'rechnung'; title: string; amountCents: number | null; costItemId: string | null; generated: boolean; locked: boolean; retainUntil: string | null; permanent: boolean }`
  - `buildArchiveTree(input: ArchiveInput, options: { showArchived: boolean }): ArchiveNode[]` mit `ArchiveInput = { properties; units; tenancies; equipment; damages; works; folders; documents; uploads; costItems; uploadLinks }`. Regeln: Spec 5.1 (Haus allgemein bzw. „Gemeinschaftseigentum“ bei ETW-Objekt; ETW = eine Ebene), 5.1a (aktueller Mieter zuerst, ab 3 früheren `formerTenants`), 5.2 (Beleg-Platz: Position nur einer Wohnung → Wohnung; mit Arbeit → Ordner der Arbeit/Gerät/Schaden; mehrere Orte → Haus allgemein; Posteingang nicht im Baum), 14.6 (`works` nur sichtbar mit Inhalt), leere Mietfuchs-Ordner unter Wohnung ausgeblendet, archivierte Objekte unter `archivedProperties` (immer vorhanden, eingeklappt; `showArchived` steuert nur die Auswahl), eigene Ordner oberster Ebene unten.
  - `exportFileName(entry: ArchiveEntry, ctx: { subject: string }): string` nach Spec 7.2, `[NNNN]` am Ende, Windows-sicher, Titel gekürzt
  - `exportPath(segments: string[], fileName: string): string` (Gesamtlänge < 200)
  - `inventoryRows(entries: ...): string[][]` Spalten Spec 7.2

- [ ] **Step 1: Failing tests:** Baum für 6 Wohnungen mit aktuellem und 3 früheren Mietern (Gruppe `formerTenants`); ETW-Objekt eine Ebene, „Gemeinschaftseigentum“; Beleg einer Position mit Einzelbetrag nur EG links liegt unter EG links; archiviertes Objekt unter `archivedProperties`. Namen: `exportFileName` für Rechnung 14.01.2025 Stadtwerke 412,30 € Nr. 142 = `'2025-01-14 Rechnung - Haus - Stadtwerke Wasser 2025 - 412,30 € [0142].pdf'`; Titel mit `a/b:c*?"<>|` ergibt keine dieser Zeichen; 300-Zeichen-Titel → `exportPath` < 200; zwei gleiche Titel/Tag unterscheiden sich nur in der Nummer (Review Focus 5).
- [ ] **Step 2-4:** FAIL → umsetzen → PASS.
- [ ] **Step 5:** Commit „Unterlagen: Baum aus Stammdaten und eigenen Ordnern, Namen für den Steuerberater (Refs #802)“.

### Task 5: ZIP je Ordner und Steuer-ZIP mit Dauerunterlagen

**Files:**
- Create: `server/src/archiveZip.ts`; Modify: `server/src/taxDocuments.ts`, Steuer-ZIP-Route
- Test: `server/test/taxDocuments.test.ts`, `server/test/api-unterlagen-zip.test.ts` (neu)

**Interfaces:**
- Consumes: Task 2 `validIn`, `formatSerial`; Task 4 `buildArchiveTree`, `exportFileName`, `exportPath`, `inventoryRows`.
- Produces: `GET /api/unterlagen/zip?node=<ArchiveNode.id>` (Ordner als echte Ordner, `00 Inhaltsverzeichnis.csv` und `.pdf` — PDF mit pdf-lib im Server, neue Abhängigkeit `pdf-lib` wie im Client), `GET /api/unterlagen/zip?view=year:2025|kind:mietvertrag|category:<Kostenart>` (nach Art gegliedert). `planTaxDocuments` gliedert neu: `00 Dauerunterlagen/` (alles mit `inTaxZip` und `validIn(year)` und `permanent`), `Rechnungen`, `Bescheide`, `Verträge` entfällt in `00 Dauerunterlagen`, `Weitere Dokumente`; Dokumente aus eigenen Ordnern ohne Objekt mit `inTaxZip` in jedem Objekt unter `00 Dauerunterlagen/Ohne Objekt/` bzw. nach Art. Neue Voreinstellung `inTaxZipByDefault`: + kaufvertrag, darlehen, bescheid.

- [ ] **Step 1: Festhalte-Test zuerst** (vor jeder Änderung grün auf alter Logik): Bestand mit Mietvertrag, Nachtrag, Kündigung (Mietverhältnis 2019-2023), Stellplatzvertrag, Foto 2021, Versicherung mit `inTaxZip` → Menge der Dateien je Jahr 2019-2024 notieren. Commit nur dieses Tests.
- [ ] **Step 2: Failing tests:** dieselbe Menge je Jahr nach neuer Logik (nur Pfade anders, Review Focus 2); Darlehensvertrag im Ordner oberster Ebene erscheint im Steuer-ZIP beider Objekte; ZIP eines Mietverhältnis-Ordners enthält eigene Unterordner als Ordner und `00 Inhaltsverzeichnis.csv` mit Nummer und Originalname; Mieternamen im ZIP-Namen, aber nicht in `subjectLabel`.
- [ ] **Step 3-4:** umsetzen → PASS, typecheck; Golden-Tests Steuer unverändert.
- [ ] **Step 5:** Commit „Unterlagen: ZIP je Ordner mit Inhaltsverzeichnis, Steuer-ZIP mit Dauerunterlagen (Refs #802)“.

PR 1 schließen: Doku (server/src/CLAUDE.md Abschnitt Dokumente, db/CLAUDE.md Migration), CHANGELOG unter „Unveröffentlicht“ anpassen, Durchsicht mit frischem Kontext (Daten: Migration, Rücksprung, Backup, Umzug), PR mit `full-check`.

## PR 2: Seite Unterlagen (Spec 4, 5.3-5.5, 10)

### Task 6: Baum-Baustein und Seite

**Files:**
- Modify: `client/package.json` (`react-aria-components`), `client/src/nav.ts` (`dokumente` → `unterlagen`, Weiterleitung), Lexikon, Anleitungen
- Create: `client/src/components/ArchiveTree.tsx`, `client/src/pages/Unterlagen.tsx`, `client/src/unterlagenView.ts` (Zustand, Suche, Sichten; nutzt `documentFilter.ts` aus Praxisrunde B)
- Delete: `client/src/pages/Dokumente.tsx` (Inhalt wandert)
- Test: `client/src/unterlagenView.test.ts`, `client/src/pages/Unterlagen.test.tsx`

**Interfaces:**
- Consumes: Task 4 `buildArchiveTree`, Task 3 Routen, Task 5 ZIP-Routen.
- Produces: `searchArchive(tree: ArchiveNode[], query: string): { entry: ArchiveEntry; path: string[] }[]` (Titel, Art, Bezug, Originalname, Nummer mit/ohne Nullen, Betrag „412,30“); Zustand in URL/Speicher nach Muster der anderen Seiten (`useStickyState`-Muster der Seiten, aufgeklappte Knoten, Auswahl, Suche, Sicht).

- [ ] **Step 0: Größe messen:** `react-aria-components` einbinden, `npm run build`, gzip-Zuwachs des Bundles notieren. **> 80 kB gzip → Rückfallweg** (Spec 10): eigener `treeview` nach W3C-Muster ohne Ziehen von Dokumenten, nur „Verschieben nach …“ und Ablegen von Dateien. Entscheidung in die PR-Beschreibung.
- [ ] **Step 1: Failing tests:** Suche „142“ und „0142“ findet Beleg 0142 mit Pfad; „412,30“ findet die Rechnung; jsdom: Seite zeigt Pfadzeile, Ablage legt im gewählten Ordner ab (Body enthält `folderId`), Taste Pfeil rechts klappt auf, „Als ZIP“ ruft `node=<id>`; am Handy (Breite 390) Inhalt `stacked`.
- [ ] **Step 2-4:** FAIL → umsetzen → PASS; Browserlauf lokal (`npm run browser-check` nur Seite Unterlagen, falls filterbar) oder Playwright-MCP 1440 und 390.
- [ ] **Step 5:** Commit „Unterlagen: Seite mit Baum, eigenen Ordnern, Suche und ZIP (Refs #802)“.

### Task 6b: Belegordner in die Unterlagen

**Files:**
- Modify: `client/src/pages/Belege.tsx` (nur noch Eingang), `client/src/pages/BelegeOrdner.tsx` (Register je Kostenart → Sicht „nach Kostenart“ in Unterlagen; Mappe → Knopf im Ordner des Mietverhältnisses), `client/src/nav.ts` (`belege` → `eingang`, Ansicht „Ordner“ → `unterlagen?view=category`), Sprungziele in `upcomingView.ts`, Cockpit, Hinweisen
- Test: bestehende `belege*.test.tsx`, `nav` Tests, neuer `unterlagenKostenart.test.tsx`

- [ ] **Step 1: Failing tests:** alter Link `#/belege/ordner` landet in Unterlagen, Sicht Kostenart; Sicht Kostenart zeigt Summe und Abdeckung wie bisher (gleiche Zahlen wie heutiger Belegordner-Test); Mappe zur Abrechnung erreichbar im Ordner des Mietverhältnisses.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Eingang und Unterlagen: Belegordner aufgeteilt, alte Sprünge leiten weiter (Refs #802)“.

PR 2 schließen: Lexikon, Anleitung „Unterlagen ablegen und an den Steuerberater geben“, client/CLAUDE.md, Bildschirmfotos (`npm run screenshots` betroffene), Durchsicht, Bedienbarkeitsprüfung als Laie.

## PR 3: Eingang für alles, Erzeugtes, Archivieren (Spec 8, 14.2, 14.3, 14.5, 15)

### Task 7: Eingang erkennt, bestätigt, legt ab

**Files:**
- Create: `client/src/intakeClassify.ts`; Modify: `client/src/pages/BelegeEingang.tsx` (wird `Eingang.tsx`), Server-Route Übergang Beleg → Dokument
- Test: `client/src/intakeClassify.test.ts`, `server/test/api-eingang-dokument.test.ts`, Brückentest `client/src/formBodies.server.test.ts`

**Interfaces:**
- Produces:
  - `classifyIntake(file: { name: string; type: string; relativePath?: string }, ctx: { units: Unit[]; tenancies: TenancyLabel[] }): { as: 'invoice' | 'document' | 'unclear'; kind: DocumentKind | null; place: FolderAnchor | null; date: string | null }` — örtlich (Name, Typ, Pfad); Bild → `document/foto`; `looksLikeInvoice` → `invoice`.
  - Nur `invoice`/`unclear` gehen unter bestehender Bestätigung an die KI; `document` nie (Spec 14.3).
  - `POST /api/uploads/:file/as-document {kind, date, title, folderId, propertyId, unitId, tenancyId}` → verschiebt Datei `uploads/` → `dokumente/` (atomar: erst kopieren, Zeile anlegen, dann alte Datei in Papierkorb), vergibt Nummer, löscht `uploads`-Zeile; 409, wenn der Beleg schon an einer Position hängt.
  - Bestätigen als Rechnung vergibt die Nummer (Task 2-Regel).
  - „Ordner einlesen“: `<input webkitdirectory>`; `relativePath` als Hinweis; „Ordner übernehmen“ legt eigene Ordner nach Pfad an.

- [ ] **Step 1: Failing tests:** `Mietvertrag_Schulz_2021.pdf` → document/mietvertrag, Platz Schulz; `IMG_2025.jpg` → foto; `Rechnung_4711.pdf` → invoice; Pfad `Haus/EG links/Übergabe.pdf` → Platz EG links. Server: Beleg im Posteingang → `as-document` → Datei genau einmal in `dokumente/`, keine in `uploads/`, Nummer vergeben; erneuter Aufruf 404; Beleg an Position → 409 (Review Focus 4). Brückentest für den Rumpf.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Eingang: jede Datei, Rechnung oder Dokument, nur Rechnungen an die KI (Refs #802)“.

### Task 8: Einträge „von Mietfuchs“

**Files:**
- Modify: Abschluss einer Abrechnung (Schnappschuss, server/src/CLAUDE.md „Der Schnappschuss“), Vermerk „versendet“ von Schreiben/Mieterhöhung (`sentAt`-Felder in shared/types.ts), `server/src/db/documents.ts`
- Test: `server/test/api-erzeugte-unterlagen.test.ts`

**Interfaces:**
- Produces: `fileGenerated(db, ref: { kind: 'abrechnung' | 'schreiben' | 'nachtrag'; refId: string; tenancyId: string; date: string; title: string }): Promise<void>` — legt Dokument mit `generated_ref = '<kind>:<refId>:<Zeitpunkt>'`, `file = null`, Nummer an; je Abschluss bzw. Versandvermerk eine Fassung, Nachdruck nichts. `GET /api/documents/:id/file` für erzeugte Einträge → 404 mit Satz; Client öffnet stattdessen die bestehende Druckansicht. `POST /api/documents/:id/attach-pdf` legt eine PDF-Datei dazu (dann `file` gesetzt).
- Arten ohne ausdrücklichen Schritt (Vorschau, Druck) erzeugen nichts.

- [ ] **Step 1: Failing tests:** Abrechnung abschließen → je Mieter ein Eintrag „Nebenkostenabrechnung 2025“ im Mietverhältnis mit Nummer; erneutes Drucken → kein weiterer; Wiederöffnen und erneut Abschließen → zweite Fassung; Steuer-ZIP listet Eintrag im Inhaltsverzeichnis ohne Datei, mit PDF dazugelegt als Datei.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Unterlagen: Abrechnungen und Schreiben von Mietfuchs landen beim Mieter (Refs #802)“.

### Task 9: Objekte archivieren

**Files:**
- Create: `shared/archive.ts`, `client/src/archiveForm.ts`, `client/src/components/ArchiveDialog.tsx`
- Modify: Objektauswahl (`client/src/property.tsx` bzw. Auswahlkomponente), Stammdaten-Menü „Mehr“, Cockpit (alle Objekte), `upcomingDeadlines.ts`, Kalender, Hinweise, Eingang (Objektwahl), Steuer-Gesamtsicht, Route `PATCH /api/properties/:id/archive`
- Modify: `shared/law/` nach [Rechtsgrundlagen](../specs/2026-12-05-archivieren-rechtsgrundlagen.md) Abschnitt 6 (§ 23 EStG 10 Jahre, § 82b Abs. 2 EStDV, § 548 BGB 6 Monate, §§ 195/199 BGB 3 Jahre, §§ 169/170 AO); Sätze zu § 566/§ 566a BGB und VIII ZR 168/03, VIII ZR 219/06 Rn. 13 mit Fundstelle im Lexikon
- Test: `server/test/archive-invariant.test.ts` (neu, Zufallsbestand mit festem Startwert), `server/test/api-archivieren.test.ts`, `client/src/archiveForm.test.ts`, `client/src/pages/archivieren.test.tsx`

**Interfaces:**
- Produces:
  - `PATCH /api/properties/:id/archive { archivedOn: string | null; reason?: ArchiveReason; saleContractOn?: string | null }` (`null` = wiederherstellen; `spreadRestYear` nur als Vorschlag in der Rückfrage, gesetzt über das Objektformular)
  - `privateSaleHint(p): { acquiredOn, soldOn, soldOnIsContract } | null` in `shared/archive.ts`: Anschaffung `purchaseContractOn ?? ownershipTransferOn`, Veräußerung `saleContractOn ?? archivedOn`, Hinweis bei < 10 Jahren
  - `archiveOpenItems(input): ArchiveOpenItem[]` in `shared/archive.ts` — offene Abrechnungen abgelaufener Perioden (mit Frist), Kaution je laufendem Mietverhältnis, Belege im Eingang ohne Position, offene Posten Mietkonto
  - `endsWithTransfer(dueOn: string, archivedOn: string | null): boolean` — Erinnerungen/Pflichten mit Fälligkeit > Übergang entfallen
  - Objektauswahl: Kästchen „Archivierte anzeigen“ (gespeichert), archivierte grau; Banner „Archiviert seit … · Wiederherstellen“.

- [ ] **Step 1: Failing tests:**
  - **Invariante (Pflicht):** 50 Zufallsbestände (fester Startwert): `computeSettlement`, Mietkonto, Steuer je Jahr, Steuer-Gesamtsicht und Dateimenge des Steuer-ZIP sind identisch mit und ohne `archivedOn` an jedem Objekt.
  - Archiviert 30.06.2026, Erstattung gezahlt 2027 → Steuer 2027 enthält das Objekt mit Kennzeichnung; Gesamtsicht 2027 ebenso (Review Focus 3).
  - Prüfpflicht fällig 01.03.2027 entfällt, überfällige vom 01.05.2026 bleibt als offener Punkt; Kalender ohne Termin nach Übergang.
  - `archiveOpenItems`: Abrechnung 2025 ohne Abschluss → Eintrag mit Frist; Kaution laufendes Mietverhältnis → Eintrag.
  - Client: Objektauswahl ohne archivierte, mit Kästchen grau; Eingang-Auswahl führt sie unter „Archiviert“; Cockpit eine Zeile „(archiviert): 3 Dinge offen“, ohne offene Punkte keine Zeile.
  - `privateSaleHint`: Kaufvertrag 01.03.2018, Verkauf (Kaufvertrag) 15.02.2028 → Hinweis; 02.03.2028 → keiner; ohne `saleContractOn` misst `archivedOn` und der Satz nennt den Kaufvertrag als maßgeblich; Grund „selbst genutzt“ → keiner.
  - Kein Text nennt `archivedOn` als Wechsel des Vermieters (Wächter auf die Texte der Rückfrage: kein „neuer Vermieter ab“).
  - Rückfrage Löschen eines Objekts mit Dokumenten bietet zuerst „Archivieren“, dann „Alles als ZIP herunterladen“, dann „mitlöschen“ (ohne Gesperrtes und Aufzubewahrendes).
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Objekte archivieren: aus dem Alltag, nicht aus Steuer und Fristen (Refs #802)“.

### Task 9b: Sicht „Kann weg“ (Spec 5.1a)

**Files:** `shared/retention.ts` (neu), Seite Unterlagen (Sicht neben den übrigen), `shared/law/` (Zahlen aus Rechtsgrundlagen Abschnitt 6)

**Interfaces:** `mayBeDiscardedFrom(tenancy, facts): string | null` — spätestes von Rückgabe + 6 Monate, Jahresende nach Zugang der letzten Abrechnung/der Kautionsabrechnung/dem letzten offenen Posten + 3 Jahre, Ende Steuerjahr + 7 Jahre; `null`, solange eine Sperre (§ 14b UStG, `lockedUntil`), ein offener Posten oder eine nicht zugegangene Abrechnung besteht.

- [ ] **Step 1: Failing tests:** Auszug 31.03.2021, letzte Abrechnung 2021 zugegangen 10.05.2022, Kaution abgerechnet 2021 → frühestens 01.01.2030 (Steuerjahr 2022 + 7); mit offenem Posten → `null`; mit Dokument mit Sperre → `null`; ohne Versanddatum der Abrechnung → `null`. Sicht listet nur, löscht nichts; Knopf „Ordner als ZIP herunterladen“ und „Löschen …“ mit Rückfrage je Ordner.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Unterlagen: Sicht „Kann weg“ für Ordner früherer Mieter nach Fristablauf (Refs #802)“.

PR 3 schließen: Lexikon („Archivieren“, „Übergang von Nutzen und Lasten“), docs/datenschutz.md (KI nur für Rechnungen), CHANGELOG, Durchsicht Geld und Daten, Praxislauf.

## PR 4: Ausstattung & Wartung (Spec 9)

### Task 10: Drei Reiter, Liste mit Gruppen, Kosten je Wohnung umziehen

**Files:**
- Modify: `client/src/pages/Wartung.tsx` (Reiter `anstehend`/`geraete`/`erledigt`, alte Reiter-IDs leiten weiter), `client/src/pages/Kostenvergleich…` (Abschnitt „Kosten je Wohnung“ mit `Chart`), Sprungziele `upcomingView.ts`
- Test: `client/src/pages/Wartung.test.tsx`, `client/src/upcomingView.test.ts`

**Interfaces:**
- Consumes: Gruppenlogik und Sammelerledigung aus Praxisrunde A (Namen dort nachlesen, nicht neu bauen).
- Produces: `MAINTENANCE_TABS = ['anstehend', 'geraete', 'erledigt'] as const`; Weiterleitung `pruefungen→anstehend`, `ausstattung→geraete`, `arbeiten|schaeden→erledigt`, `kosten→uebersicht#kosten-je-wohnung`.

- [ ] **Step 1: Failing tests:** Reiter-Reihenfolge und Namen; alter Link `wartung/pruefungen` öffnet Anstehend; Kostenvergleich zeigt „Kosten je Wohnung“ mit Tabelle derselben Zahlen; Anstehend zeigt oben nur ≤ 90 Tage und offene Angaben, „Später (n)“, „Sache der Gemeinschaft (n)“, „Sache der Mieter (n)“, „zur Information (n)“ eingeklappt; keine rote Stufe bei unbekanntem Datum.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Wartung: Anstehend, Geräte, Erledigt & Schäden; Kosten je Wohnung im Kostenvergleich (Refs #801)“.

### Task 11: Jahresplan

**Files:**
- Create: `client/src/yearPlan.ts`, `client/src/components/YearPlan.tsx`
- Test: `client/src/yearPlan.test.ts`, `client/src/pages/wartungJahresplan.test.tsx`

**Interfaces:**
- Produces: `yearPlan(rows: UpcomingGroup[], works: Work[], year: number): { key: string; label: string; months: { month: number; state: 'due' | 'overdue' | 'done' | 'unknown'; ref: { kind: 'duty' | 'work'; id: string } }[] }[]`; Umschalter „Liste | Jahresplan“ gespeichert (Voreinstellung Liste); Handy Quartale untereinander; `@media print` A4 quer.

- [ ] **Step 1: Failing tests:** Rauchwarnmelder fällig 01.03.2027 → Monat 3 `due`; Arbeit erledigt 12.09.2027 → Monat 9 `done` mit `ref.kind = 'work'`; Jahr umschalten; Klick auf `due` öffnet „Erledigt eintragen“ vorbelegt; Auswahl bleibt nach Neuladen.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Wartung: Jahresplan zum Umschalten, druckbar (Refs #801)“.

### Task 12: Steckbrief je Wohnung

**Files:**
- Create: `client/src/unitProfile.ts`, `client/src/components/UnitProfile.tsx`
- Test: `client/src/unitProfile.test.ts`

**Interfaces:**
- Produces: `unitProfile(unitId, input): { equipment: string[]; next: { label: string; due: string }[]; recent: { label: string; date: string; cents: number | null }[]; documentsNodeId: string }` — `documentsNodeId` aus `buildArchiveTree` (Sprung in den Ordner der Wohnung).

- [ ] **Step 1: Failing tests:** Wohnung mit 3 Rauchwarnmeldern, Wasserzähler mit Eichfrist, Reparatur und Schaden → Listen wie Spec 9.4; Sprung „Unterlagen“ zeigt auf den Ordner der Wohnung.
- [ ] **Step 2-5:** FAIL → umsetzen → PASS → Commit „Wartung: Steckbrief je Wohnung (Refs #801)“.

PR 4 schließen: Anleitung „Rauchwarnmelder erfassen, warten, umlegen“ (falls nicht schon aus Praxisrunde A), Lexikon, client/CLAUDE.md, CHANGELOG, Durchsicht, Bedienbarkeitsprüfung.

## Abschluss

- Integrationsdurchsicht `main..Spitze` unter Geld und Daten, Praxislauf (`scripts/umstieg-praxislauf.mjs`), Label `full-check`.
- Praxisprüfung im Browser mit den Fällen vom 05.12. (MFH 6 Wohnungen; Wasserschaden; Mieterwechsel; Objekt verkauft mit Erstattung im Folgejahr) und dem Maßstab „lieber als Explorer plus Excel“; Klicks vorher/nachher.
- Gemergt der Reihe nach, jede PR nach Umstellen auf `main` und grüner CI.
