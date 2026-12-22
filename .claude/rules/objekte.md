---
paths:
  - "server/src/db/repository.ts"
  - "server/src/db/vat*.ts"
  - "server/src/db/issuedInvoices.ts"
  - "server/src/propertyMemo.ts"
  - "server/src/rowVat.ts"
  - "server/src/invoice.ts"
  - "shared/landlord.ts"
  - "shared/unitKind.ts"
  - "shared/commercialShare.ts"
  - "shared/vat*.ts"
  - "shared/invoiceNumber.ts"
  - "client/src/property.tsx"
  - "client/src/propertyForm.ts"
  - "client/src/inputVatForm.ts"
  - "client/src/vatForm.ts"
---
# Objekte, Art der Einheit, Umsatzsteuer

Hintergrund: `docs/entwicklung/objekte.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Objekte

- **Wurzeln tragen `property_id`** (Wohnungen, Zähler, Kostenpositionen, Abschlüsse), alles andere erbt es. Keine zweite Spalte, sie wäre eine zweite Wahrheit.
- **Eingegrenzt wird nur in `narrowToProperty`** (`snapshot.ts`). Jedes Objekt muss rechnen, als wäre es allein.
- **Kein Verweis über Objektgrenzen**: Ein neuer Verweis gehört in die Wächter beim Schreiben (`guardUnit`, `guardTenancy`, `sameProperty`) und in `crossPropertyViolations` fürs Wiederherstellen.
- **Neue Daten an Objekt oder Wohnung** gemeinsam ergänzen: `propertyContents` (sperrt das Löschen), `unitDependents` (Rückfrage) und `guardUnit` (Verschieben).
- **Vermieterangaben**: am Objekt heißt `null` „Vorgabe gilt“, gelesen über `effectiveLandlord`.

## Art der Einheit

- **Keine Voreinstellung**: `null` heißt nicht gewählt, dann rechnet alles wie ohne die Angabe. Gefragt wird nur über `kindAt` und `daysOfKind`; ein Zimmer hat die Art seiner Wohnung.
- **Für ein Mietverhältnis zählt die Art an seinem letzten Tag im Zeitraum.** `isNonResidential` schaltet die Wohnraumnormen ab (§ 556, § 560 BGB, BetrKV, Kautionsgrenze, Mieterhöhung).
- **Vorwegabzug**: Gewerbe und Rest werden je für sich gerundet (`commercialSplit`), kein Restcent wandert über die Grenze. An einem Rechnungsteil geändert, gilt er für alle Teile der Quelle (`syncSourceCommercialShare`).

## Umsatzsteuer

- **Ohne Umsatzsteuer ändert sich nichts**: `vat-neutral.test.ts` vergleicht mit `main`; die Fixture nur in einem Worktree von `main` erzeugen.
- **Stichtag ist der Monatserste** für Art und Status. Wer das ändert, ändert `snapshotFor` und `conversionContext` (`shared/vatConvert.ts`) gemeinsam.
- **Jede Zeile mit Betrag** entsteht über `makeRow` bzw. `makeSyntheticItem` (`rowVat.ts`). Eine Kopie `{ ...r }` verliert ihre Lücke, und `vat.input-unknown` sperrt dann nicht.
- **Rechnungsteile** tragen ihren Anteil der Steuer. Wer eine Position mit anderem Betrag schreibt, gibt `PartWrite.inputVat` mit, sonst bleibt die Steuer der Vorlage stehen.
- **Steuer nicht neu rechnen**, solange der Betrag unverändert ist (`InputVatForm.saved`), sonst weicht sie um einen Cent ab.
- **Saldo und Rechnung sind zweierlei**: `charge.balance` folgt dem Soll, abgesetzt wird nur Vereinnahmtes (`charge.prepayment`, § 14 Abs. 5 Satz 2 UStG). Prüfen mit `chargeInvariantProblems`.
- **Netto setzt nur der Umstieg** (`requireNetFromConversion`, Ausnahme `vatEnteredNet`). Ein Betrag geht nur in die Staffel, wenn seine Grundlage zu `chargedBasis` passt, sonst käme Steuer auf brutto; umgerechnet wird dort nicht.

## Rechnungen

- **Das Archiv entscheidet, nicht der Verlauf**: Gibt es für Mieter und Zeitraum eine Rechnung in `issued_invoices`, ist eine Änderung eine Berichtigung (`correctionPlan`), nie eine zweite Rechnung. Leser nehmen die geltende Rechnung (`currentInvoiceRows`).
- **Zwei Schlüssel nicht vermischen**: `invoiceContentKey` (Soll) entscheidet über die Berichtigung, `invoicePaperKey` (dazu Gezahltes) darüber, ob das Papier die Nummer trägt. Nie zwei Papiere mit derselben Nummer und verschiedenen Beträgen.
- **Fehlende Angaben sperren nur die Rechnung**, nie den Abschluss (`invoiceBlockers`).
- **Rücknahme der Option und falscher Eintrag** berichtigen nur mit `consentOn` (§ 14c UStG), Wegfall beim Mieter sofort. Fällt Steuer ohne Grund weg, wird nicht berichtigt, sondern gefragt, je Monat (`taxMonths`), nicht nach der Summe.
- **Rechnungen bleiben**: gesperrt nach `retentionLock`, auch über Rücksprung und Wiederherstellen. Rollt der Vorgang zurück, räumt `transactionRemovingOnRollback` die Dateien.
