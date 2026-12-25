# Belege und Belegbuchung

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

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
[docs/superpowers/specs/2026-10-02-belegordner-design.md](../superpowers/specs/2026-10-02-belegordner-design.md).
Objekt und Jahr kommen aus der Seitenleiste; nur Objekt und Jahr eines Belegs im Posteingang sind
Auswahlfelder. Bei abweichendem Rhythmus gilt für das Objekt der Seitenleiste der gewählte Zeitraum
(`FolderFilter.period` in client/src/receipts.ts), denn Rumpf und neuer Zeitraum beginnen im selben Jahr;
Register, Belegabdeckung und Belegmappe folgen ihm, der Posteingang ebenso (#1029): Ein Beleg ohne Position steht im
Zeitraum aus `inboxPeriodKey` (client/src/inboxPeriod.ts: Ziel der Auswertung, gespeicherter `uploads.period`,
Rechnungsdatum im Jahr des Belegs, sonst der Zeitraum, der im Jahr beginnt), die Positionen zum Zuordnen kommen aus
`attachPeriods` (#1030). Beim Kalenderobjekt bleibt es beim Jahr. Entscheidungen im Nachtrag von
docs/superpowers/specs/2026-12-18-datum-zu-jahr-durchsicht.md.

- **Die Datei ist der Beleg, `uploads` nur eine Beschreibung** ([db/uploads.ts](../../server/src/db/uploads.ts)).
  **Eine fehlende Zeile ist kein Fehler**: Ältere Belege werden aus der Datei beschrieben
  ([uploads.ts](../../server/src/uploads.ts), `describeFile`, Hochladezeit aus dem Namen). Deshalb kein Fremdschlüssel
  von `cost_items.invoice_file`. `GET /api/uploads` geht auch ohne Datenbank (ohne Posteingang).
  **Ausschnitte** (#1079, [uploadScope.ts](../../server/src/uploadScope.ts)): `?property=` die Belege an Positionen, Auswertungen und im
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
- **Belege aus Paperless-ngx (#1246)** ([documentArchive.ts](../../server/src/documentArchive.ts), Gegenstelle in
  [paperless.ts](../../server/src/paperless.ts), Nutzerdoku [paperless-ngx.md](../paperless-ngx.md)): Mietfuchs fragt ab. Was schon
  bekannt ist, sagt `fetched_documents` (Kürzel der Adresse, Kennung **und** `added`: Jedes Paperless-ngx zählt seine
  Kennungen für sich, ein neu aufgesetztes von vorn), dazu die Prüfsumme gegen Belege, Dokumente und diese Liste. Die Tabelle steht **nicht im Journal**, und eine
  eingespielte Vorversion behält sie (`keepFetched`): Sonst holte der nächste Lauf nach einem Rücksprung alles Gelöschte
  wieder. Ein Backup bringt seine eigene mit. Die ganze Verbindung samt Adresse liegt in secrets.json: Läge die Adresse in der
  Datenbank, schickte ein Rücksprung oder Backup den Schlüssel an eine andere. Weiterleitungen folgt der Abruf nie, geblättert
  wird nach eigener Zählung statt über `next`. Neue Fassungen eines geholten Dokuments kommen nicht nach.
  Dieselbe Kennung mit demselben Zeitpunkt unter anderer Adresse ist dasselbe Archiv (`adoptMoved`). Scheitert ein einzelnes
  Dokument, geht es mit dem nächsten weiter; aufgehört wird nur ohne Verbindung oder wenn noch keines gelang und auch eine
  Probe scheitert. Geschrieben wird nach `uploads/.paperless-ablage/` und erst mit der Zeile verschoben, sonst
  nähme der Abgleich nach einem Absturz die Datei als namenlosen Beleg auf (`recover`). Der Ordner liegt **im** Belegordner:
  Daneben könnte ein anderer Datenträger sein, und Kopieren statt Umbenennen ließe nach einem Absturz eine halbe Datei zurück.
  Backup und Umzug nehmen daraus mit, was eine Zeile hat (`unlistedUploads`). `tagged` hält fest, was beim letzten Lauf das Schlagwort
  trug; Abgelehntes ohne Schlagwort wird vergessen, das ist der Weg zu einem neuen Versuch.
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
- **Belege für die Steuer** ([taxReceipts.ts](../../server/src/taxReceipts.ts)): ZIP aus dem Speicher, Ordner je
  `ANLAGE_V_GROUP` in der Reihenfolge der Steuerübersicht, `Übersicht.csv` (BOM, Semikolon) mit jeder
  Position; Textfelder mit = + - @ am Anfang bekommen einen Apostroph (Formel-Einschleusung). Ein Teil
  einer aufgeteilten Rechnung ohne eigenen Beleg nennt den seiner Rechnung und nimmt die Datei mit, auch
  wenn der belegte Teil in einem anderen Steuerjahr steht (#469, `parts` aus `partsBySource`, Regel wie
  `isItemCovered`); einmal je Gruppe, kein Betrag ändert sich.

## Belegbuchung (#170)

Entwurf: [docs/superpowers/specs/2026-10-02-belegbuchung-design.md](../superpowers/specs/2026-10-02-belegbuchung-design.md).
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
- **Planen ist eine reine Funktion** (`planBooking` in [bookingPlan.ts](../../server/src/bookingPlan.ts)), Buchen
  führt die Schreibliste in einer Transaktion aus ([db/booking.ts](../../server/src/db/booking.ts)).
- **Summenregel**: Der Betrag einer Position mit Zeilen ist die Summe **aller** ihrer Zeilen über
  alle Belege; der §35a-Lohn die Summe der gelesenen, und nennt keine einen, wird ein vorhandener
  entfernt. Schätzung, Handbetrag und ungelesener Beleg werden ersetzt, die Vorschau sagt es
  vorher. Ziele nur im Objekt und Jahr der Auswertung; `amounts` und `external` sind keine Ziele
  („Position öffnen“). **Gutschriften werden nie verrechnet**: Gutschrift-Positionen sind keine
  Ziele, eine Gutschrift-Zeile hat nur Gutschriften als Kandidaten.
- **Ersetzt das Verknüpfen einen schon abgerechneten Betrag** (#1360, `asksReplace`), fragt der Planer (`topic: 'replace'`), je
  Position einmal und mit dem Steuerjahr im selben Satz. Bewusst kein „zur Position addieren“: Der Betrag ist die Summe der Zeilen, ein
  Handbetrag hätte dort keinen Platz, und eine zweite Rechnung ist ohnehin eine eigene Position mit eigenem Beleg und Steuerjahr.
  Der Ausweg heißt deshalb „Zusätzlich anlegen“ (`besides`): Nach dieser Position fragt das Anlegen nicht mehr, nach jeder anderen
  schon. In einer abgeschlossenen Heizkostenabrechnung gibt es ihn nicht. Gefragt wird bei jeder Änderung des Betrags, auch wenn die
  Zeile nur hinzukommt, beim Lösen (dort ohne Ausweg) und bei den Teilen einer nach Tagen geteilten Rechnung (`sumOverSource`).
  Bewusst keine Schwelle: Sie entschiede still über einen zugestellten Betrag. Das Formular unter Kosten fragt nicht.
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
  [eInvoice/](../../server/src/eInvoice)): Der Browser schickt das XML aus einem ZUGFeRD-PDF als Datei-Feld `eInvoiceXml` (Arbeitsspeicher,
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
  **Schreiben** (#316, Stufe 0, noch ohne Aufrufer): `writeCii` in [eInvoice/write.ts](../../server/src/eInvoice/write.ts) schreibt eine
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
