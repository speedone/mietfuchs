---
paths:
  - "server/src/bank/*.ts"
  - "server/src/db/bank*.ts"
  - "server/src/tableImport/*.ts"
  - "server/src/extractReadingList.ts"
  - "server/src/settlementClaims.ts"
  - "shared/readingQuestion.ts"
  - "client/src/bank*View.ts"
  - "client/src/readingImportView.ts"
  - "client/src/readingList*.ts"
  - "client/src/readingsOnDate.ts"
  - "client/src/tenancyImportView.ts"
  - "client/src/{costImportView,paymentImportView,unitImportView,tableImportView}.ts"
  - "client/src/components/Bank*.tsx"
  - "client/src/components/*ImportDrawer.tsx"
---
# Kontoauszug und Einlesen aus Tabellen

Hintergrund: `docs/entwicklung/kontoauszug-tabellen.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Kontoauszug

- **Kontoauszüge gehen nie an die KI**: Kein Modul unter `bank/` importiert aus `ai/`, und `ai/` nimmt höchstens `looksLikeBankFile`. Jede neue Route, die Dateien annimmt, weist Auszüge mit `refuseBankFile` ab.
- **Mischkonto ist die Voreinstellung**: Gespeichert wird nur, was zur Vermietung gehört. Unbekannte Eingänge sind Rückfragen, Ausgänge an Unbekannt privat und werden nicht gespeichert; nur die Rückgabe eines gespeicherten Eingangs derselben IBAN bleibt (`returnsStoredCredit`).
- **Einheit des Abgleichs ist der abgeschlossene Buchungstag je Konto, Quelle die einzelne Seite** (`bank/overlap.ts`, eine Regel für ZIP, Datei und gespeicherten Tag). Eine Kennung der Bank entscheidet zuerst; weglassen darf nur ein Beweis über Kennung, Salden oder gleichen Inhalt; sonst ist es eine Frage (`line`), nie still. Keine Sonderregel je Aufteilung ergänzen, die Invariante in bank-overlap.test.ts erweitern.
- **`bank_days` ist der Beitrag eines Imports**, die Tagessumme die Summe aller Importe: nie eine Zeile allein als Tag lesen.
- **CSV der Bank** (`bank/table.ts`): Ein Tag mit vorgemerktem oder unlesbarem Umsatz bleibt ganz aus, ein unlesbares Datum lehnt die Datei ab. Halb gespeichert gälte der Tag als bekannt. Jeder ausgelassene Tag, auch der laufende aus camt.052, steht in `skippedDays` am Import und bleibt offen (`openDaysOf`), sonst fehlte er unbemerkt.
- **Fremde Währung zählt nie als Euro und fehlt nie still** (`addBookings`): Die Salden eines solchen Auszugs beweisen beim Abgleich nichts (`heldBalances`), und der Tag gilt nie als ganz gezeigt. Der Hinweis am Konto erlischt nur durch „Erledigt“, nie durch eine Rechnung.
- **Trockenlauf, dann Schreiben**: Geschrieben wird neu geplant in der Schreibschlange und nur mit der Marke der Vorschau, sonst 409.
- **Nie „Einnahmen vollständig“** sagen: `coverage.ts` prüft nur die Lücken zwischen Auszügen mit Salden.

## Zuordnen

- **Gebucht wird nur, was als Entscheidung kommt.** Vorschläge ändern nichts.
- **Grün nur ohne Zweifel**: Mieter-IBAN, und der Betrag kann zu keinem anderen Mietverhältnis mit dieser IBAN gehören (`mayBelongToOther`), auch keinem nicht laufenden. Sammelüberweisung, Gemerktes, Kaution, Nachzahlung und beantwortete Rückfragen sind immer gelb.
- **Nie ein Monat von selbst**: `monthInPurpose` schlägt nur bei genau einer klaren Nennung vor, im Zweifel keinen. Der Planer liest den Zweck nicht; `designatedMonth` ändert Tilgung, Mietkonto und Steuerjahr. Ob ein Monat etwas ändert, rechnet `monthEffect.ts` mit der Tilgung selbst, keine zweite Regel.
- **Offene Abrechnungen** (`settlementMatch.ts`) leiten sich aus dem aktuellen Abschluss ab, nie aus `closed_settlement_history` oder der Live-Berechnung, und werden nicht gespeichert.
- **Der Umsatz der Bank ist die Wahrheit** (`db/bankGuard.ts`): Eine verknüpfte Zahlung ändert weder Betrag noch Datum noch Mietverhältnis. Lösen löscht das Ziel nur, wenn es aus dem Umsatz entstand.

## Tabellen

- **Das Objekt kommt aus `?property=`**, nie aus einer Spalte.
- **Nie raten**: Zähler oder Wohnung nur bei genau einem Treffer, sonst eine Wahl. Widerspricht der Name der gefundenen Nummer, ist die Zeile eine Rückfrage. Passen zwei Spalten auf dieselbe Angabe, wird die Datei abgelehnt.
- **Mehrdeutige Zahlen** („1,234“, `ambiguousNumber`) nie still lesen: Es entscheiden die eindeutigen Werte der Spalte oder der Nutzer. Eine Zeile mit mehr Zellen als die Kopfzeile wird abgelehnt.
- **Abgeschlossene Zeiträume** lehnen die Zeile ab, auch getrennte Heizkostenabrechnungen (`heatingClosed.ts`).
- **Dieselben Regeln wie beim Speichern**: `readingRefusal` und `tenancyRefusal` aus `db/repository.ts`, Rückfragen aus `readingQuestionLines`. Keine eigene Fassung im Import.
- **Angelegt wird nur Neues**: Ein erfasstes Mietverhältnis ändert das Einlesen nie. Eine abgelehnte Zeile nimmt ihr ganzes Mietverhältnis mit.
- **Ein Lauf ist eine Transaktion und ein Eintrag im Verlauf** (`insertReadings`, `insertTenancies`), damit „Rückgängig“ genau ihn zurücknimmt.

## Ableseliste per KI

- **Die KI liest nur**, gespeichert wird nichts: Das Ergebnis ist eine CSV, die denselben Weg wie jede Tabelle geht. Der Stand bleibt Text wie gedruckt, damit der Plan die Schreibweise entscheidet.
- **Jeder Stand muss in der gelesenen Zeile stehen** (`readingListFromAnswer`), nicht als Teil von Nummer oder Datum. Eine Zahl mit Leerzeichen („12 345“) fällt weg: lieber von Hand als falsch.
- **Stand und Datum gehören zusammen** (`bindStand`): Ein Vorjahresstand zum neuen Datum ergäbe still Verbrauch 0. Bleibt ein Zweifel, wird die Zeile zur Rückfrage.
- **Kürzungen nennen**: Weggefallene Zeilen (`dropped`) und gekürzte Seiten (`shortened`) muss die Oberfläche zeigen.
