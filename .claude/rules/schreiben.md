---
paths:
  - "shared/letter*.ts"
  - "shared/adjustRules.ts"
  - "shared/epcQr.ts"
  - "shared/iban.ts"
  - "server/src/letter*.ts"
  - "server/src/db/letter*.ts"
  - "server/src/prepaymentSteps.ts"
  - "server/src/settlementExport.ts"
  - "server/src/iban.ts"
  - "client/src/letter*.ts"
  - "client/src/prepaymentSteps.ts"
  - "client/src/paymentQr.ts"
  - "shared/demandLetterTexts.ts"
  - "shared/freeLetter.ts"
  - "server/src/db/freeLetters.ts"
  - "client/src/freeLetter.ts"
  - "client/src/tenantLetters.ts"
  - "client/src/claimLetter.ts"
  - "client/src/rentLetter.ts"
  - "client/src/settlementReminder.ts"
  - "client/src/components/*Letter*.tsx"
  - "client/src/demandLetter.ts"
---
# Anschreiben, Zahlungs-QR-Code, IBAN

Hintergrund: `docs/entwicklung/schreiben.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Einfrieren

- **Zugestelltes ändert sich nie**: Der Abschluss friert das Anschreiben ein. Ein neues Feld ist additiv; fehlt es im Stand, druckt er wie vorher. Vor dem Anschreiben abgeschlossene Abrechnungen bekommen keines nachgetragen.
- **Entschieden wird beim Erzeugen** (`buildLetter`, `lettersOf`), nicht beim Drucken. Nur was zum Druck gehört, bleibt Platzhalter (`RENDER_FIELDS`, etwa `{Datum}`).
- **Gestaltung ist nur Druck** (Logo, Briefpapier, Fußzeile, „mitdrucken“, QR-Code) und friert nicht ein.
- **Anpassung je Mieter** wird nur bei offener Abrechnung gespeichert (danach 409), sonst fröre ein anderer Text ein als der gedruckte.

## Bausteine

- **Keine Logik im Text**: Welcher Baustein erscheint, entscheidet `chooseLetterBlocks`. Eine fehlende Zeile heißt „Ebene darüber gilt“, ein leerer Text „weglassen“.
- **Neuer Baustein an drei Stellen**: `shared/letter.ts`, `LetterBlock` in `shared/types.ts` und die CHECKs in `schema.ts` samt Migration.
- **Eingesetzte Werte maskieren** (`{`, `}`), sonst liest der Druck einen Namen als Platzhalter.
- **`doc` nennt Objekt oder Anlage** (`letterDoc`). Wer Zeitraum, Heizperiode, Objekt oder Anlage wechselt, räumt die offenen Zeilen dazu, die abgeschlossener Abrechnungen bleiben.

- **Freie Briefe** (`freeLetter.ts`): Ein Brief wird nur aus seinem `LetterRecipient` gefüllt, nie aus dem Zustand des Fensters; sonst nennt ein Brief einen anderen Mieter. Ein Platzhalter für den Dienstleister nennt nie den Mieter. Ausgangstexte nur nach dem festgehaltenen Empfänger (`listFiledLetters`) und nur aus dem Text mit Platzhaltern (`texts`), nie aus dem fertigen Brief.
- **Eigene Texte je Schreiben** gehen über `LetterTextSet` (shared/letterTextSet.ts) und `LetterTextFields`, kein eigener Weg je Schreiben.
- **Nummer der Forderung** (#1250): Ohne Nummer bleibt jeder Brief Wort für Wort gleich. Im Kontoauszug nennt nur die eigene Form (`isOwnClaimNumber`) allein eine Forderung, nie eine fremde Nummer.
- **Eigener Verwendungszweck** (`demandLetterTexts.ts`): Frei; der Kontoauszug erkennt nur die Form von Mietfuchs (`{Zweck}`, purposeClaims.ts). Die Suche dort nie für eigene Worte lockern. Zu lang ist eine Meldung, nie still gekürzt.

## Neue Vorauszahlung

- **Monat nie im abgerechneten Zeitraum**, ohne eigene Wahl über `adjustFromFor`; § 560 Abs. 4 BGB wirkt nur für die Zukunft. Endet das Mietverhältnis vorher (`endsBefore`), gibt es keine Anpassung.
- **„Bisher“ sagt eine Stelle**, `prepaymentBeforeFrom`; nie „bisher 150 €, neu 150 €“. Der Satz entfällt nur, wenn der Betrag schon am Ende des Zeitraums galt **und** im Monat der Anpassung gilt (`unchangedPrepayment`), nie allein nach dem Monat.
- **Übernommene Stufe** steht getrennt von der Wahl des Nutzers (`saveTakenStep`) und wird nie aus der Staffel abgelesen. Schwellen (`withheldBy`) gelten nur für die Vorgabe, nicht für eine eigene Wahl oder eine übernommene Stufe.
- **In die Staffel übernehmen** liest nur den eingefrorenen Stand und schreibt nur mit der Marke des Plans, sonst 409.

## Lastschrift und Aufrechnung

- **Einzugstag** mindestens `DEBIT_MIN_DAYS` (14) nach dem Datum des Briefs. Bei Lastschrift kein QR-Code und in der E-Rechnung weder Zahlungsanweisung noch Einzugstag.
- **Aufrechnung nie vorgewählt**, nur gegen offene Grundmiete, nie gegen Vorauszahlung, Pauschale oder Stellplatz (BGH VIII ZR 258/09), und nur mit `offsetBenefitsConfirmed`.
- **Gebucht wird mit dem Versanddatum** (`syncLetterOffsets`), beide Buchungen zusammen ergeben 0. Datum ändern, entfernen oder Wiederöffnen nimmt sie weg; gebundene Zahlungen ändert nur dieser Weg.
- **E-Rechnung folgt dem eingefrorenen Anschreiben**, nie dem heutigen Mietverhältnis. Ohne neue Merker bleibt die XML älterer Modelle byte-gleich.

## Dateien, Export, QR-Code, IBAN

- **Logo und Briefpapier**: Der Server vergibt den Namen und erkennt die Art am Inhalt, kein SVG. Ein Pfad entsteht nur über `designFilePath`, nie aus der Anfrage. Gelöscht wird erst, was keine Gestaltung mehr nennt.
- **Export**: Abgeschlossen gilt nur der eingefrorene Stand (`frozenExportable`). Ändert sich die Form, `version` anheben; keine Anschrift, Bank oder Brieftexte.
- **QR-Code** nimmt IBAN und Empfänger aus dem Anschreiben, nie aus den Einstellungen von heute, und nur IBANs aus dem EWR. `paymentPurpose` ist kein Absatz.
- **IBAN** wird nur geprüft, wenn sie neu oder geändert ist (`acceptIban`); Backup und Wiederherstellen prüfen nicht.
