---
paths:
  - "shared/equipment.ts"
  - "shared/deviceKey.ts"
  - "shared/dutySettings.ts"
  - "shared/reminders.ts"
  - "shared/works.ts"
  - "shared/damages.ts"
  - "shared/documents.ts"
  - "shared/archive*.ts"
  - "shared/discard.ts"
  - "shared/maintenanceHistory.ts"
  - "server/src/duties.ts"
  - "server/src/documents.ts"
  - "server/src/retention.ts"
  - "server/src/taxDocuments.ts"
  - "server/src/archiveZip.ts"
  - "server/src/costsByUnit.ts"
  - "server/src/maintenanceHistory.ts"
  - "server/src/db/archive.ts"
  - "server/src/db/customReminders.ts"
  - "server/src/db/damages.ts"
  - "server/src/db/documents.ts"
  - "server/src/db/dutySettings.ts"
  - "server/src/db/equipment.ts"
  - "server/src/db/folders.ts"
  - "server/src/db/serials.ts"
  - "server/src/db/works.ts"
---
# Ausstattung, Arbeiten, Schäden, Dokumente

Hintergrund: `docs/entwicklung/ausstattung-dokumente.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Ausstattung und Prüfungen

- **Gespeichert wird nur die Abweichung** je Gerät und Pflicht (`equipment_duty_settings`), der Termin kommt aus `dutiesOf`. Die Eichfrist wird nur aus dem Zähler gerechnet, nie gespeichert.
- **Gesetzliche Fristen** darf ein eigener Abstand nur verkürzen. Ein Termin laut Bescheid nach dem spätesten Tag ist eine 400, außer bei `DUTY_KEYS_DATED_BY_NOTICE`.
- **Erledigt** ist der spätere Tag aus Einstellung und Arbeit (`mergeDone`); nach dem Löschen der Arbeit gilt wieder die vorige Angabe.

## Schlüssel nach Geräten

- **Gezählt wird nur über `countsForDeviceKey`**: Geräte an einer Wohnung, nicht vom Mieter eingebaut (außer erstattet), nie Geräte am Haus.
- **Gewicht sind Gerätetage.** Eine Zeit ohne Geräte ist kein Leerstand; hat ein ganzer Abschnitt keine, trägt ihn der Vermieter mit eigenem Grund (`noDevices`).
- **Miete von Rauchwarnmeldern** ist nicht umlagefähig (BGH VIII ZR 379/20), ihre Wartung schon (VIII ZR 117/21).

## Kein Geld an Arbeit und Schaden

- **Beträge stehen nur an Kostenpositionen**; die Arbeit verknüpft sie, der Schaden hängt an Arbeiten. Nie ein zweites Mal buchen. Abrechnung, Mietkonto und Steuer lesen nichts aus Schäden.
- **„Kosten je Wohnung“ und „Instandhaltung“** nehmen Betrag und Jahr aus `taxReportOf`, ohne eigene Regel und nie nach Fläche verteilt.
- **Meldung** (`kind: 'request'`) ist ein Schaden mit Ursache `unknown` und ohne Versicherung. `damageDone` wird vor jedem Schreiben geprüft (`requireDamageDone`), denn `writeData` rollt nicht zurück.

## Dokumente

- **Ein Dokument ist nie ein Beleg**: keine Verbindung zu `uploads`, Kosten oder Auswertungen. Der Bezug in Worten (`subjectLabel`) nennt nie den Mieter.
- **Dateinamen vergibt der Server** (`documentFileName`). Ausgeliefert wird nur, was eine Zeile nennt, mit `nosniff` und `sandbox`; Dateien mit Skript werden abgelehnt.
- **Harte Sperre** (`locked_until`, § 14b UStG): Löschen und Ändern lehnt die Route ab, Rücksprung und jedes Einspielen erhalten gesperrte Zeilen (`keepLockedRows`, `keepLockedPending`). Ein neuer Weg, der Dokumente löscht oder ersetzt, muss das auch.
- **Belegnummern** (`nextSerial`) werden nie neu vergeben, auch nicht nach einem Rücksprung.
- **Löschen von Wohnung oder Mietverhältnis** behält Dokumente (`keep` ist die Voreinstellung); auch `delete` lässt gesperrte und aufzubewahrende stehen.
- **Ordner**: Ein Dokument darin hat dessen Bezug (`bindingOf`); ändert ein Verschieben den Bezug, erst nach Rückfrage (409 `subjectChange`). Der Baum (`buildArchiveTree`) ist abgeleitet, nie gespeichert.
- **Einträge „von Mietfuchs“** entstehen im selben Vorgang wie der Abschluss, nie bei Vorschau, Druck, Versanddatum oder Wiederöffnen.
- **`BETRIEBSKOSTEN_SINCE`** (`shared/letter.ts`) muss zur Nummer des Release passen, sonst ändert sich der Wortlaut beim Nachdruck.
- **Ordnernamen und Spalten im Steuer-ZIP** sind festgelegt, nicht umbenennen.

## Archivierte Objekte

- **Harte Regel**: Abrechnung, Mietkonto, Steuer und Steuer-ZIP lesen die Archivspalten nie (`archive-invariant.test.ts`). Nur der Schnappschuss fragt `rentTransferMonth`: Bei „verkauft“ und „übertragen“ endet das Mietkonto mit dem Übergang (#1161). Und `taxReportFor` fragt `spreadEndYears`: Bei „verkauft“ endet die Verteilung nach § 82b (#1521).
- **`archivedOn` ist der Übergang von Nutzen und Lasten**, nie der Wechsel des Vermieters (Grundbuch, § 566 BGB). Kein Text darf beides gleichsetzen, und Mietfuchs setzt kein Mietende von selbst.
- **„Kann weg“** (`mayBeDiscardedFrom`) löscht nichts und nennt im Zweifel nichts: nie bei offenem Posten, Kaution, Sperre oder laufendem Zeitraum.
