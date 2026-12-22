---
paths:
  - "server/src/rentIncrease*.ts"
  - "server/src/rentComparables.ts"
  - "server/src/db/rentIncreases.ts"
  - "server/src/db/rentLetterTexts.ts"
  - "shared/rentIncrease*.ts"
  - "shared/rentLetterTexts.ts"
  - "shared/rentEquipment.ts"
  - "client/src/rentIncrease*.ts"
  - "client/src/rentKindForm.ts"
  - "client/src/rentLetterTextsForm.ts"
  - "client/src/components/RentIncrease*.tsx"
---
# Mieterhöhung

Hintergrund: `docs/entwicklung/mieterhoehung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Staffel und Rechnung
- **Die Kaltmiete-Staffel ist die einzige Quelle des Solls.** Mietkonto, Abrechnung und Steuer lesen nur `from` und `monthlyCents`, nie das Verlangen. Fehlt die Art einer Stufe, gilt `agreement` (zählt für Warte- und Sperrfrist, die sichere Seite).
- **Fehlende Antworten sperren** (`rentKind`, `rentIncreaseExcluded`, Miete am Stichtag), nie raten. `rentCapReduced` unbekannt rechnet wie „ja“ und ist nicht dasselbe wie `tightMarket`.
- **Zustände**: `incomplete` heißt nur eine Angabe fehlt, `blocked` geht vor. Entwürfe nur aus `possible` und `notYet` (`draftProblem`).
- **Bezugstag** ist tagesgenau die letzte zählende Stufe, frühestens der Mietbeginn; `modernization` zählt nicht, die erste Stufe immer. Eine Änderung der Stellplatzstaffel zählt ebenso (`countingReferenceDay`).
- **Warte- und Sperrfrist getrennt**; der früheste Zugang liegt nie am Monatsersten. `deadlineOnWorkday` nur für den Beginn der Klage.
- **Kappungsgrenze** über Kaltmiete und Stellplatz zusammen (`capOf`); Modernisierung nach der Ausgangsmiete kommt hinzu.
- **Rechnen mit BigInt und `floor-cent`**, jede Zahl mit `law()` und Protokoll. Gerundet wird zugunsten des Mieters.
- **Index**: Werte nur aus der Reihe von `practice.vpi-series`; nach einer Modernisierungsstufe gesperrt.
- **Merkmale** (`features`): Prozent vom Ausgangswert, Zuschlag ab- und Abschlag aufgerundet. `byTenant` zählt nie. Ohne Merkmale bleibt der Plan byte-gleich.

## Speichern und Versand
- **Marke** des gesehenen Stands bei jedem Schreiben (`planToken`, `increaseToken`), sonst 409. Lesen und Schreiben in einem `writeData`. Höchstens ein offenes Verlangen je Mietverhältnis.
- **`basis` friert ein**, das Schreiben druckt nur daraus. Neue Angaben in `basis` sind optional: Ältere Grundlagen müssen wortgleich drucken wie vorher.
- **Versand** rechnet mit dem tatsächlichen Zugang neu und geht nur, wenn Miete und Ende der Zustimmungsfrist gleich bleiben; sonst neu anlegen.
- **Schweigen ist keine Zustimmung**: Nach Fristablauf geschieht nichts von selbst. Die Stufe schreibt erst die Zustimmung, beim Index der Versand; eine Stufe ab dem Monat oder später ist 409.
- **Zurücknehmen** (`undo`, `withdrawn`) entfernt die Stufe nur, wenn sie unverändert dasteht und bei `withdrawn` keine spätere darauf aufbaut. Zahlungen und Abschlüsse bleiben.
- **Fehlender Name des Vermieters** ist eine Warnung (`rentSenderWarning`), keine Sperre. `allLandlordsNamed` bleibt Pflicht, sobald Name oder Briefpapier da ist.
- **Qualifizierter Mietspiegel** ist Pflichtfrage, „weiß nicht“ sperrt.

## Schreiben
- **Aufschlüsselung**: Die Beträge sind die der Staffeln im Monat des Wirksamwerdens, in beiden Spalten dieselben. Eine Ankündigung aus der Abrechnung ändert die Tabelle nie, sie steht nur als Satz darüber. Jeder Betrag in einem Satz „bleibt unverändert“ muss so in der Tabelle stehen.
- **Ankündigung der Heizvorauszahlung**: Es gilt die jüngste Erklärung nach `sentAt` (`prepaymentAnnouncements`); eine ältere rückt nie nach.
- **Eigene Texte** nur für Betreff, Anrede, Einleitung, Schluss und Gruß. Verlangen, Begründung, Kappungsgrenze, Fristen und Zustimmungserklärung tragen das Verlangen und bleiben fest. `basis.texts` friert beim Anlegen ein, spätere Vorlagen ändern nichts.

## Vergleichswohnungen
- **Die eigene Wohnung ist nie Vergleichswohnung**, auch nicht ein Zimmer darin oder die Wohnung darum (`ownComparableProblem`). Zimmer nur mit Zimmern, Wohnungen nur mit Wohnungen.
- **Lage** nur als Geschoss: Der frei vergebene Name der Wohnung kann einen Mieter nennen (nur ohne Geschoss).
- **Weglassen mit Grund** (`skipped`): Inklusivmiete, enthaltener Stellplatz, fehlende Fläche oder Miete.

## Übersicht und Gruppe
- **Keine zweite Rechnung**: Beide gehen über `planEarliestRentIncrease`, Entwürfe über `rentIncreaseDraftOf` wie das Fenster. Wer eine Regel ändert, ändert sie dort.
- **Gruppe**: alle Schreiben samt ihrer Runde oder nichts, eine Transaktion, ein Schritt im Verlauf. Ein qualifizierter Mietspiegel geht dort nicht.
- **Runde** hängt am Schreiben, nicht am Mieter, und speichert nur Namen und Tag. Stand und Beträge immer aus `rent_increases`; keine Änderung an ihr fasst ein Schreiben an.
- **Zeilen der Übersicht** nur ohne Vergleichsmiete merken (`rentIncreaseOverviewOfStock`); offene Verlangen und Runden kommen danach frisch dazu.
