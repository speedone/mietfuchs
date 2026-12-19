# Kosten: mehrere Positionen auswählen und gemeinsam bearbeiten

Stand 19.12.2026. Issue: [#1012](https://github.com/speedone/mietfuchs/issues/1012) (Rest aus
[#974](https://github.com/speedone/mietfuchs/issues/974)). Baut auf den Tabellen aus #1051 auf
([2026-12-19-tabellen-design.md](2026-12-19-tabellen-design.md)) und auf der Mehrfachauswahl im Eingang
([inboxSelection.ts](../../../client/src/inboxSelection.ts), [InboxBulk.tsx](../../../client/src/components/InboxBulk.tsx)).

## Anlass und Maßstab

Wer nach einer Auswertung per KI dreißig Positionen in der Liste hat, ändert heute jede einzeln im Fenster
„Bearbeiten“: zehnmal denselben Umlageschlüssel, zwanzigmal dasselbe Jahr der Zahlung, oder er löscht einen falsch
gebuchten Beleg Position für Position. Gewünscht: auswählen, einmal ändern. **Gemeinsam geändert wird nur, was für alle
ausgewählten Positionen dasselbe bedeutet und keine Angabe verliert.** Was je Position eine eigene Entscheidung verlangt,
bleibt im Fenster „Bearbeiten“.

**Wer ein Haus vermietet, merkt wenig**: Die Spalte mit den Kästchen erscheint erst ab zwei Positionen, die Leiste mit
den Aktionen nur, solange etwas ausgewählt ist. Nichts an der Abrechnung ändert sich, solange niemand die Aktionen nutzt.

## Welche Aktionen gemeinsam gehen

| Aktion | Für welche Positionen | Warum gemeinsam eindeutig |
| --- | --- | --- |
| **Umlageschlüssel** „nach Wohnfläche“, „nach Personenzahl“, „nach Wohneinheiten“ | umlagefähige Positionen (nicht „Heizung und Warmwasser“, nicht nicht umlagefähig, keine Rücklage), die heute schon einen dieser drei Schlüssel tragen, kein Betriebsstrom sind, keine Stromrechnung, aus der ein Abzug gerechnet ist, und kein Teil einer aufgeteilten Rechnung | Die drei Schlüssel brauchen keine weitere Angabe. Teilnehmer, Vorwegabzug für Gewerbe und Umlagevereinbarung gelten für alle drei gleich und bleiben stehen. |
| **Jahr der Zahlung** (für die Steuer) | nur, wenn der Abrechnungszeitraum der Seite über zwei Kalenderjahre reicht; Positionen genau dieses Zeitraums (eine Heizposition mit eigener Heizperiode bleibt außen vor), ohne Zahlungsdatum, ohne Verteilung nach § 82b EStDV, keine Rücklage, kein Abzug beim Betriebsstrom. Der Server prüft das Jahr gegen den Zeitraum der Position selbst (`itemRules`), nicht gegen den der Seite | Angeboten werden nur die beiden Jahre des Zeitraums; damit stellt der Server keine Rückfrage zum Jahr (`taxYearQuestions`). Die Abrechnung liest das Jahr nie. |
| **Löschen** | jede Position | Eine Rückfrage für alle, ein Eintrag im Verlauf, ein „Rückgängig“ holt alle zurück. Die Rückfrage nennt Folgen, die das Löschen einer einzelnen auch nennt (entfallende Anteile einer Verteilung nach § 82b). |

Positionen, für die eine Aktion nicht gilt, **bleiben außen vor und werden genannt**, wie im Eingang die schon
ausgewerteten Belege (`skipText`): „2 Positionen bleiben außen vor: Heizkosten verteilt die Heizkostenverordnung;
„Wasser“ trägt einen anderen Schlüssel als Fläche, Personen oder Einheiten.“ Gesendet wird nur, was geändert wird.
Ist nichts übrig, ist der Knopf im Fenster gesperrt und der Satz sagt, warum.

## Was nie gemeinsam geändert wird

- **Betrag, § 35a-Lohnanteil, Umsatzsteuer, Einzelbeträge, Anteile in Prozent, Zahlungsdatum**: Zahlen einer einzelnen
  Rechnung. Derselbe Lohnanteil für zehn Rechnungen ist immer falsch; die Umsatzsteuer vieler Positionen hat ihr eigenes
  Fenster („Umsatzsteuer nachtragen“, #316), das je Zeile einen Betrag nimmt.
- **Kostenart**, also auch „umlagefähig ja/nein“: Umlagefähig oder nicht ist in Mietfuchs die Kostenart („Nicht
  umlagefähig“). Der Weg dorthin verwirft die Verteilung (`costItemBody` speichert dort die neutrale Vorgabe), der Weg
  zurück verlangt je Position Kostenart und Schlüssel, und an der Kostenart hängen Kleinreparatur (#982), Hauswart
  (#830), Verteilung nach § 82b, Teile einer aufgeteilten Rechnung und die Heizung. Eine falsche Kostenart verschiebt
  Geld zwischen Mieter und Vermieter; das bleibt eine Entscheidung je Position.
- **Schlüssel mit eigenen Angaben** (Direktzuordnung, Zähler, Anteile, Gemeinschaftsabrechnung, Einzelbeträge, Geräte,
  Heizkostenverordnung) weder als Ziel noch als Ausgang: Das Ziel braucht je Position eine Wohnung, einen Zählertyp
  oder Beträge; der Ausgang verlöre sie still.
- **Abrechnungszeitraum** (Position in ein anderes Jahr schieben): Der Wechsel trifft zwei Abrechnungen, fragt je
  Position nach Leistungszeitraum, Aufteilung, Zahlungsdatum und Verteilung (`requireServiceHome`, `askOnce`) und ist
  bei Heizkosten an die Heizperiode gebunden. Eine Sammelfrage für alle wäre entweder zu grob oder ein Formular je
  Position. Bleibt im Fenster „Bearbeiten“; ein eigener Schritt, falls die Praxis danach fragt.
- **Beleg, Beschreibung, Rechnungssteller, Notiz**: je Rechnung verschieden.

## Abgeschlossene Abrechnungen

**Eine gemeinsame Aktion lehnt ab, sobald eine ausgewählte Position in einem abgeschlossenen Zeitraum liegt** (409,
nichts geschrieben), auch beim Jahr der Zahlung und beim Löschen. Geprüft je Position mit `itemPeriodClosed` (bei
Heizkosten mit eigener Heizperiode deren Heizkostenabrechnung oder die Abrechnung, in der sie endet). Der Satz nennt
die Positionen und den Weg: „Die Abrechnung … ist abgeschlossen und bleibt, wie sie verschickt wurde. Positionen darin
ändern Sie einzeln im Fenster „Bearbeiten“, oder Sie öffnen die Abrechnung wieder.“

Begründung: Das Fenster „Bearbeiten“ erlaubt Änderungen in einem abgeschlossenen Zeitraum mit seinen Hinweisen
(`closedPeriodNotice`, Vorwegabzug, Heizanlage); eine Sammelaktion zeigt diese Hinweise nicht je Position. Wer im
abgeschlossenen Zeitraum ändert, tut es deshalb bewusst einzeln. Die Seite sagt den abgeschlossenen Stand schon über
der Liste (`ClosedStandNote`); sie nimmt die Kästchen nicht weg, denn bei Heizpositionen weiß nur der Server, welche
Heizperiode abgeschlossen ist.

## Schnittstelle

Zwei Routen, beide **ganz oder gar nicht** in einer Transaktion, je ein Satz im Verlauf (journalRoutes.ts):

- `PUT /api/cost-items/bulk` (`?property=`), Rumpf
  `{ items: [{ id, ifUnchanged }], change: { key: 'area' | 'persons' | 'units' } | { taxYear: number } }`.
  Verlauf „Kostenpositionen gemeinsam geändert“. Antwort: die geänderten Positionen.
- `POST /api/cost-items/delete` (`?property=`), Rumpf `{ items: [{ id, ifUnchanged }] }` (wie
  `POST /api/uploads/delete`). Verlauf „Kostenpositionen gelöscht“. Antwort `{ deleted: n }`.

Regeln im Server (`bulkCostItems`, `deleteCostItems` in db/repository.ts):

1. Das Objekt ist Pflicht (`propertyOf`, beim einzigen Objekt dieses); eine Position eines anderen Objekts ist eine 409
   wie bei den Nachbarrouten. Leere Liste, mehr als 1000 Positionen, doppelte Kennungen, unbekannte Änderung: 400.
2. **Stand**: Jede Position trägt `mark`, einen kurzen Prüfwert über ihren Inhalt, wie die Liste ihn hatte
   (`costItemMark` in shared/costBulk.ts über `recordMark`, 16 Zeichen, damit auch 1000 Positionen mit langen Notizen
   unter der Grenze des Rumpfs bleiben); **Pflicht**, anders als `ifUnchanged` am
   Formular. Weicht er ab, 409 `stale` mit eigenem Satz („… wurde inzwischen geändert. Gespeichert wurde nichts. Die
   Liste ist neu geladen; prüfen Sie die Auswahl und versuchen Sie es erneut.“); die Seite lädt neu und behält die
   Auswahl. Eine gelöschte Position: 404 mit Satz, nichts geschrieben.
3. **Abgeschlossen**: siehe oben, 409.
4. **Gilt die Aktion für die Position?** Dieselbe Regel wie der Client (`bulkKeyEligible`, `bulkTaxYearEligible` in
   shared/costBulk.ts, beide Seiten importieren sie). Eine Position, für die sie nicht gilt, ist eine 400 mit Namen;
   der Client schickt sie nie, der Server verlässt sich aber nicht darauf.
5. Geändert wird über `mergeCostItem` und **denselben Wächter wie das Fenster** (`guardCostItem`, `replace`,
   `afterReplace`, wie `updateEntity`), gelöscht über `costItemCollection.remove` (Abzüge beim Betriebsstrom,
   eingefrorene Lieferungen, Teile einer Rechnung). **Abzüge beim Betriebsstrom zuerst**: Sind Stromrechnung und Abzug
   ausgewählt, gelingt das Löschen in jeder Reihenfolge der Liste; eine Rechnung, deren Abzug nicht ausgewählt ist,
   lehnt weiter ab. Scheitert eine Position, rollt die Transaktion alles zurück, und der Satz nennt sie.
6. Alles, auch das Lesen für Prüfung und Stand, läuft in **einem** `writeData` (Schlange, eine Transaktion, eine Gruppe
   im Verlauf); spätere Prüfungen sehen die früheren Schreibvorgänge derselben Anfrage.

Kein Teilerfolg: Bei dreißig Positionen wüsste sonst niemand, welche geändert sind. Wer eine Position außen vor lassen
will, wählt sie ab.

## Oberfläche (Seite Kosten › Positionen)

- **Auswahl nur über gezeigte Zeilen**: ab zwei Positionen ein Kästchen am Anfang der Zelle „Kostenart“ (am Handy im
  Titel der Karte; eine eigene Spalte wäre dort zum Titel geworden), `aria-label` „‹Beschreibung› (‹Betrag›) auswählen“
  wie im Eingang „‹Name› auswählen“, gesperrt, solange eine Aktion läuft. Darüber, zwischen Werkzeugzeile und Tabelle, „Alle auswählen (n)“
  wie im Eingang (`SelectAllRow`, Teilzustand als `indeterminate`), n ist die Zahl der gezeigten Zeilen. **Was Suche
  oder Filter ausblenden, fällt aus der Auswahl** (`keepPresent` über `result.shown`), damit keine unsichtbare Zeile
  mitgelöscht wird; die Zahl in der Leiste stimmt immer mit den sichtbaren Häkchen überein.
- **Leiste** wie `BulkBar` im Eingang (`sticky-bar`, `role="group"`, „Aktionen für die ausgewählten Positionen“):
  „3 Positionen ausgewählt“, „Umlageschlüssel ändern …“, „Jahr der Zahlung ändern …“ (nur bei einem Zeitraum über zwei
  Kalenderjahre), „Auswahl aufheben“, „Löschen …“. Die Zahl zusätzlich als `status` für Vorleser (wie im Eingang).
- **Ändern** im Seitenfenster „Ausgewählte Positionen ändern“: ein Feld (Schlüssel als Auswahl, Jahr als zwei
  Optionen), darunter, was geändert wird („Geändert werden n Positionen.“) und was außen vor bleibt, Knopf „Speichern“ (S16). `value` ist das
  Feld. **Beim Schlüssel derselbe Hinweis wie im Formular** (`keyChangeNotice`, § 556a BGB: Ein vereinbarter
  Schlüssel gilt weiter, bis er geändert ist), je Position gerechnet, gleiche Sätze einmal.
- **Löschen** mit Rückfrage (`danger`, Startfokus „Abbrechen“): „3 Kostenpositionen löschen?“, die Summe der Beträge,
  die Beschreibungen bis fünf („und 7 weitere“), dazu die Sätze zu entfallenden Anteilen einer Verteilung. Zurückholen
  über den Verlauf, ein Schritt.
- **Danach**: Liste neu geladen, Auswahl leer, Mitteilung („3 Positionen auf „nach Personenzahl“ umgestellt.“), Fokus
  auf „Alle auswählen“, fehlt es (weniger als zwei Positionen), auf „+ Kostenposition anlegen“ (wie `focusAfterBulk` im
  Eingang). Ein Fehler steht als Meldung über der Liste, die Auswahl bleibt; bei `stale` lädt die Seite neu.
- **Druck**: Spalte, Zeile „Alle auswählen“ und Leiste `no-print`.
- **Schmal (`stacked`)**: Das Kästchen steht im Titel der Karte, die Tippfläche ist das Label (`row-select`, `--target`).
- **Abgeschlossener Zeitraum der Seite**: Die Leiste sperrt ihre Aktionen und sagt warum (`aria-describedby`); Heizpositionen
  mit eigener Heizperiode prüft weiter der Server.
- **Ablehnungen**: beim Ändern im offenen Fenster (Sammelmeldung im Fuß), beim Löschen als Sammelmeldung über der Leiste
  mit Fokus und Ansage. „Auswahl aufheben“ gibt den Fokus an „Alle auswählen“.

Die Regeln ohne Seite stehen in [costSelection.ts](../../../client/src/costSelection.ts) (Plan je Aktion, Sätze,
Rückfrage); die gemeinsame Auswahllogik (`selectionState`, `toggleFile`, `toggleAll`, `keepPresent`) bleibt in
inboxSelection.ts und wird von beiden genutzt; `SelectAllRow` bekommt ein Nomen („Beleg“/„Position“).

**Bewusst anders als im Eingang**: Dort nimmt „Alle auswählen“ auch, was hinter „Ältere anzeigen“ steht, und das
Löschen meldet Teilerfolg (`inUse`, `missing`). Hier zählt nur, was zu sehen ist, und es gilt ganz oder gar nicht,
weil es um Zahlen der Abrechnung geht. Gleich sind Aussehen, Texte und Bedienung.

## Belege und Dokumente auf tableView.ts

Der Entwurf der Tabellen (Schritt 2) sieht vor, Suche und Sortierung von Eingang und Unterlagen zusammen mit #1012 auf
`tableView.ts` zu stellen. **Nicht in diesem Schritt**: Das ist eine Umstellung zweier Seiten mit eigenen Sichten
(Ordner, Nach Jahr, Nach Art, Nach Kostenart), gemerkter Sortierung je Sitzung und eigenen Tests, ohne Bezug zum Geld;
zusammen mit der Mehrfachauswahl der Kosten wäre es ein zweiter Liefergegenstand. Bleibt als offener Punkt im Issue.

## Tests

- Server (api-kosten-mehrfach.test.ts): Schlüssel für alle, ganz oder gar nicht (eine Position scheitert am Wächter,
  keine ist geändert), abgeschlossener Zeitraum lehnt ab (409, nichts geändert), nicht passende Position 400, fremdes
  Objekt, veralteter Stand (409 `stale`), Jahr der Zahlung, Löschen in einem Schritt und ein Eintrag im Verlauf,
  Löschen scheitert an einem Abzug beim Betriebsstrom und lässt alle stehen.
- shared/costBulk.ts: welche Positionen je Aktion passen (Engine-Ebene, node:test).
- Client (costSelection.test.ts): Plan je Aktion mit Sätzen zu „außen vor“, Rückfrage zum Löschen.
- Seite (kostenAuswahl.test.tsx): Kästchen ab zwei Positionen, „Alle auswählen“ nimmt nur gezeigte, Filter wirft
  ausgeblendete aus der Auswahl, Leiste mit Zahl, Löschen schickt eine Anfrage, Schlüssel schickt nur passende.

## Gegenprüfung (19.12., frischer Kontext) und was daraus wurde

Muss, alle eingearbeitet: (M1) Jahr der Zahlung je Position gegen ihren eigenen Zeitraum, Heizpositionen mit eigener
Heizperiode außen vor; (M2) der Hinweis zum vereinbarten Schlüssel (`keyChangeNotice`) steht im Fenster; (M3) eine
Stromrechnung mit Abzug bleibt beim Schlüssel außen vor, sonst verteilten Rechnung und Abzug verschieden
(`heating.operating-power-key`); (M4) beim Löschen gehen Abzüge zuerst.

Soll übernommen: (S1) Teile einer aufgeteilten Rechnung bleiben beim Schlüssel außen vor (die Teile in anderen
Zeiträumen behielten den alten; dieselbe Lücke im Formular ist ein eigenes Thema); (S2) Objekt Pflicht, fremde
Positionen 409; (S3) Stand Pflicht, eigener Satz, Neuladen nach `stale`; (S4) Stand als Text, Obergrenze 1000;
(S5) Weg wie `updateEntity` samt `afterReplace`; (S6) Fokus mit Ausweichziel; (S7) `colSpan`.
Kann übernommen: (K2) Rücklagen beim Jahr der Zahlung außen vor; (K3) die Rückfrage sagt, dass die Belege bleiben;
(K4) Unterschiede zum Eingang benannt. (K1) Eine alte Position ohne Jahr der Zahlung in einem Zeitraum über zwei
Kalenderjahre lehnt beim Schlüssel ab; der Satz des Wächters nennt sie, das genügt.

## Durchsicht vor dem PR (19.12., frischer Kontext) und was daraus wurde

Geld und Daten ohne Muss-Befund (Transaktion, Wächter, Stand, Objekt, abgeschlossene Zeiträume, Reihenfolge beim Löschen
geprüft). Jeder übrige Befund mit einem vorher roten Test (kostenAuswahl.test.tsx, costSelection.test.ts):

- **M1** Eine Ablehnung beim Ändern stand hinter dem offenen Fenster: jetzt im Fenster.
- **S2** „Auswahl aufheben“ ließ den Fokus fallen: jetzt auf „Alle auswählen“.
- **S3** Die eigene Spalte wurde am Handy zum Titel der Karte, Zwischensumme und Fuß verloren ihren: Kästchen in der
  Zelle „Kostenart“, keine Zelle mehr.
- **S4** Der ganze Inhalt als Stand sprengte bei langen Notizen die Grenze des Rumpfs: kurzer Prüfwert.
- **S5** Ein abgeschlossener Zeitraum zeigte sich erst nach „Speichern“: Die Leiste sperrt vorher, mit Grund.
- **S6** Eine Ablehnung beim Löschen stand ungesagt oben auf der Seite: Sammelmeldung mit Fokus über der Leiste.
- **S7** Andere Benennung der Kästchen als im Eingang: „‹Beschreibung› (‹Betrag›) auswählen“.
- **K8** Die Obergrenze gilt, bevor eine Kennung nachgeschlagen wird (Test als Wächter, war vorher schon grün).
- **K9** Was den Wert schon trägt, zählt nicht als Änderung und wird genannt („sie hat diesen Wert schon“).
- **K10** Die Rückfrage sagt nur bei Positionen mit Beleg, dass er bleibt.
- **K11** Kästchen und „Alle auswählen“ sind gesperrt, solange eine Aktion läuft.
