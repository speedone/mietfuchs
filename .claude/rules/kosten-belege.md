---
paths:
  - "server/src/{combineRows,bookingPlan,uploads,uploadScope}.ts"
  - "server/src/db/{booking,uploads,assessments}.ts"
  - "server/src/eInvoice/*.ts"
  - "shared/{allocation,assessment,categories,costItem,duplicates}.ts"
  - "client/src/{costForm,costPeriods,carryOver,receipts,assessment,tenantFolder,previewQueue}.ts"
  - "client/src/components/AssessmentReview.tsx"
  - "client/src/pages/{Belege*,Eingang}.tsx"
---
# Kostenpositionen, Belege und Belegbuchung

Hintergrund: `docs/entwicklung/kosten.md` und `docs/entwicklung/belege.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Kostenpositionen
- **Zusammenfassen** (combineRows.ts) lässt `st.rows` unberührt; die Aufstellung steht nur in `combinedRows`. Beträge sind Summen der Positionen, nie neu gerundet. Rechenweg, § 35a, Steuer und Exporte lesen weiter `rows`.
- **Zusammen nur, was sich allein im Betrag unterscheidet**; nie `NEVER_COMBINED`, `external`, `amounts`, Überträge, negative Positionen. Der Schalter ändert nur offene Abrechnungen.
- **Gemerkter Schlüssel** ist abgeleitet aus den Positionen des Vorjahrs desselben Objekts, keine eigene Tabelle. „Derselbe Schlüssel“ steht nur in shared/allocation.ts, für Vorschlag und Hinweis gemeinsam.
- **Übernahme aus dem Vorjahr**: Betrag, § 35a-Anteil, Kosten der Gemeinschaft, Beleg und Verteilung nach § 82b kommen nie mit.
- **Doppelte Rechnung** beurteilt nur `sameCostCandidates` (shared/duplicates.ts) für Belegbuchung, Formular und Hinweis. Sie findet Kandidaten, entscheiden tut der Vermieter; im Zweifel fragen statt schweigen.
- **Gezählt wird je Rechnung**, nicht je Teil (`invoiceOf`): Teile einer Quelle melden einander nicht, belegt ist sie, sobald ein Teil in irgendeinem Zeitraum den Beleg trägt (`receiptedSources`, `isItemCovered`). Nie raten, den Betrag eines Teils auf den der Rechnung zu setzen oder nur einen Teil zu löschen.

## Belege
- **Die Datei ist der Beleg**, `uploads` nur eine Beschreibung. Eine fehlende Zeile ist kein Fehler; deshalb kein Fremdschlüssel von `cost_items.invoice_file`.
- **Prüfsummen** nie synchron rechnen (`backfillUploads`).
- **`existingFile`**: Ein Beleg aus dem Posteingang wird nicht erneut hochgeladen, und ein Abbruch löscht ihn nicht.
- **Löschen** gesperrt, solange eine Position irgendeines Objekts darauf zeigt (`invoiceFilesInUse`). Namen nur über `listedUploads` prüfen, nie `existsSync`: Unter Windows und macOS trifft eine andere Schreibweise dieselbe Datei, aber nicht ihre Zeile.
- **Mehrere Belege** in einem Schreibvorgang löschen, sonst holt „Rückgängig“ nur den letzten zurück.
- **Verknüpft** ist ein Beleg auch nur über eine gebuchte Zeile: Posteingang, Abdeckung, Mappe, Steuer-ZIP und Löschsperre müssen das gleich sehen.
- **Belegmappe für Mieter**: Belege nur einzelner Mieter nur auf ausdrückliche Wahl, nichts nicht Umlagefähiges.
- **Dateinamen** vor `matchCategory` mit NFC normalisieren.
- **`fetched_documents`** (Paperless-ngx) nie ins Journal und nie beim Löschen eines Belegs mitlöschen, sonst kommt Gelöschtes beim nächsten Abholen wieder.
- **pdf.js** nur über previewQueue.ts, ein Worker für alles; je Bild ein eigener ließ den Tab abstürzen.

## Belegbuchung
- **Der Server bucht, nicht die Seite**: `planBooking` ist rein, db/booking.ts führt die Schreibliste in einer Transaktion aus. Der Zustand einer Zeile ist abgeleitet (`lineState`), nie gespeichert.
- **Eine Zeile wird nie zweimal gebucht**: Genau so gebucht ist Erfolg ohne Änderung, jede Abweichung und eine alte Marke (`token`) 409 mit aktuellem Stand.
- **Summenregel**: Der Betrag einer Position ist die Summe aller ihrer Zeilen über alle Belege, der § 35a-Lohn die der gelesenen; nennt keine einen, wird ein vorhandener entfernt. Die Vorschau muss das vorher sagen.
- **Keine Ziele zum Verknüpfen**: `amounts`, `external`, Teile einer aufgeteilten Rechnung, Gutschriften. Gutschriften werden nie verrechnet.
- **Teil einer aufgeteilten Rechnung** (`isInvoicePart`) behält beim Lösen seinen Betrag, die Summe der Zeilen wäre die ganze Rechnung.
- **Zeilennummern** aus `next_idx` nie wiederverwenden. Erneutes Auswerten ersetzt nur offene und verworfene Zeilen; neue neben gebuchten tragen `reassessed` und brauchen `despiteCandidates`.
- **Objekt und Jahr** der Auswertung sind nach der ersten gebuchten Zeile fest.
- **Hängt der Beleg schon an einer Position** (auch bei gleicher Prüfsumme), ist sie Kandidat jeder Zeile, gleich welcher Kostenart.
- **`taxUnitId`** außerhalb des Objekts ist ein Fehler der Vorschau, nie still „ganzes Gebäude“.

## E-Rechnung
- **Vor jeder Frage an ein Modell lesen** (`readEInvoice`); eine reine XML-Datei geht nie an die KI.
- **Notizen sind rot**, außer `informsOnly` (bezahlte Abschläge: gelb, nie vorab angehakt, sonst zählen einzeln gebuchte Abschläge doppelt).
- **XML-Uploads**: Nur `E_INVOICE_XML_ROUTES` nehmen sie an, `checkXmlReceipt` löscht alles andere; ausgeliefert nur als Download.
- **`writeCii`** wirft bei Beträgen ohne ganzen Cent und bei Verstößen gegen EN 16931, nie abschwächen.
