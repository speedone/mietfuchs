---
paths:
  - "client/src/letter*.ts"
  - "client/src/letter.css"
  - "client/src/reading-sheet.css"
  - "client/src/tenant-overview.css"
  - "client/src/print*.ts"
  - "client/src/softBreak.ts"
  - "client/src/paymentQr.ts"
  - "client/src/pdfExport.ts"
  - "client/src/*Letter.ts"
  - "client/src/depositRelease.ts"
  - "client/src/settlementReminder.ts"
  - "client/src/landlord.ts"
  - "client/src/pages/Abrechnung.tsx"
  - "client/src/components/*Letter.tsx"
  - "client/src/components/*Report.tsx"
  - "client/src/components/LegacyStatement.tsx"
  - "client/src/components/PrintDrawer.tsx"
  - "client/src/components/PrintButtons.tsx"
  - "client/src/components/PaymentQr.tsx"
  - "client/src/components/ReadingSheet.tsx"
  - "client/src/components/LetterD*.tsx"
  - "shared/letter.ts"
  - "scripts/print-width*.mjs"
---
# Oberfläche: Druck, Anschreiben, Briefpapier

Hintergrund: `docs/entwicklung/oberflaeche-hinweise.md`, Schreiben zu Miete und Kaution in `oberflaeche-bausteine.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Was gedruckt wird
- **Abgeschlossen heißt eingefroren**: Absender, Anschrift, Texte und Beträge kommen aus `letters` der Abrechnung, nie aus dem heutigen Bestand. Fehlt ein später eingeführtes Feld (`sender.footer`, `paymentPurpose`, `Aufteilung`), entfällt das Neue still, es wird nie nachgetragen.
- **Ohne `letters` druckt `LegacyStatement`** den damaligen Aufbau unverändert. Neue Angaben in versendeten Schreiben sind im Typ optional (rentIncreaseLetter.frozen.test.ts).
- **Kein neuer Baustein in `LETTER_BLOCKS` nebenbei**: Die Liste steht in der Datenbank (server/src/db/schema.ts), er braucht eine Migration. Feste Absätze wie `provisional` sind kein Baustein.
- **Vermieter auf Berichten und Listen** (#1223) kommt aus `ListPrint`, nie aus dem Bericht: `about` nennt die Objekte des Blatts, eine Liste mit eigenem `place` sagt mit `propertyOf` je Zeile, zu welchem Objekt sie gehört (`null`: unbekannt, dann zählen alle).
- **Briefe rechnen nichts**, auch keine Summen; Beträge kommen vom Server (Zahlungserinnerung: `reminder.totalCents`).
- **Erinnerungen und Forderungsschreiben nennen keine Rechtsfolge**: kein Verzug, keine Zinsen, keine Kündigung, keine Mahnstufe, kein „ich/wir“.
- **QR-Code und Text nennen dasselbe** (`paymentQrOf` liest aus dem Anschreiben); bei Lastschrift kein Code, er lüde zu einer zweiten Zahlung ein. Gezeichnet im Byte-Modus ohne ECI, denn mit ECI passt ein Byte zu wenig hinein.
- **Die zweite Vorauszahlung benennt nur `secondPrepaymentLabel`**, denn sie kann auch Wasser/Abwasser decken; nie „Heizung“ fest hinschreiben.
- **Aufrechnung im Anschreiben nie vorwählen**: erst `OFFSET_BENEFITS_CONFIRMATION`, dann das Häkchen.
- **Offene Abrechnung mit Fehlern** trägt „Entwurf, nicht versenden“ (`print-only`, auch bei Strg+P), eine abgeschlossene nie.
- **Alle Mieterabrechnungen stehen immer im Dokument**; `statement-hidden` nur in `@media screen`, sonst fehlen sie im Druck.
- **Zugeklapptes wird gedruckt**, wo es zur Unterlage gehört (`hidden print:block`); Bedienung, Rechenweg und Hinweise der Seite tragen `no-print`.

## Seite und Breite
- **Nichts darf breiter sein als die Seite**, sonst verkleinert der Browser den ganzen Druck samt Anschreiben. Jede neue Druckansicht bekommt einen Fall in scripts/print-width-views.mjs. `printFit.ts` ist nur die Notbremse.
- **Kein `overflow-wrap: anywhere` in Datentabellen**, es trennt normale Wörter. Text aus Eingaben in Zellen geht durch `softBreak`, viele Spalten nehmen `print-compact`.
- **Alle Seiten haben denselben Rand** (`@page` 12 mm): Chromium legt alle in einer Breite an, andere Ränder am Brief schneiden die Aufstellung ab. Den Rest hält der Inhalt frei.
- **Drei Browser, drei Wege** (`markPrintWidth`, `markPageEdges`, letter.css): leere Randfelder für Chromium, `print-page-edge` nur Firefox, `print-fixed-width` nur WebKit. In Chromium und Firefox schaltete die feste Breite die Skalierung des Druckdialogs ab.
- **Der Fußvermerk steht im `tfoot` einer echten Tabelle** (`PrintPages`), nur den wiederholen Chromium und Firefox. Ein Randfeld trägt nur, was fehlen darf (Seitenzahl).
- **Blätter hängen als Portal an `body`** mit eigener Klasse `print-…`; gedruckt wird über `startPrint`, erst nach dem Rendern.

## Briefpapier und Logo
- **Briefpapier nur bei `canPagePaper`**: WebKit kann keine Ränder je Seite. Sonst druckt es wie ohne, und das Fenster sagt es.
- **Ränder mit Briefpapier hält `.print-pages-frame`** (`box-decoration-break: clone`), nie Tabellenkopf oder -fuß.
- **Fehlt eine Datei oder ist sie noch nicht geladen**, darf nicht still ohne sie gedruckt werden: „Drucken“ wartet auf `ready`, eine fehlende nennt die Seite.
- **Maße des Logos stehen zweimal**: `logoBox` (letterDesignView.ts) und letter.css, gemeinsam ändern.
- **Mehrere Schreiben in einem Druck**: Briefpapier nur, wenn alle Objekte dasselbe haben (`groupPrintDesigns`), und keine Seitenzahl, der Zähler liefe über alle.
- **Vor dem Speichern als PDF gilt dieselbe Sperre und Rückfrage wie vor dem Druck** (`PrintButtons`); geschrieben wird über `startPrint` mit `pdf`, das nicht auf `afterprint` hört. Das Fenster bleibt so lange `busy`, alle `PrintButtons` sperrt `pdfWriting`: Verschwindet das Blatt, stünden sonst andere Mieter in der Datei.
- **PDF mit Playwright**: `page.pdf()` schaltet `afterprint` aus, deshalb erst fotografieren, dann PDF.
