# API, Schnappschuss, Hinweise, Rechtsregister, Testgriffe

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## API

**Im Fenster nur vom eigenen Rechner** (Durchsicht vor 0.15.0, K6; `AT_THIS_COMPUTER` in index.ts, Muster
`fromThisComputer`): Mit „Zugriff aus dem Heimnetz“ erreicht das Handy den Server des Fensters. `POST /api/quit` (aus dem
Heimnetz beendete es das Fenster mit), jede schreibende Anfrage an `/api/ai/key` und `/api/ai/consent` und das Ändern von
`updateCheck` in `PUT /api/settings` (unter Windows lädt das Fenster danach auch herunter) bekommen von dort 403 mit
gesiezter Meldung: Zustimmen soll, wer vor dem Rechner sitzt. Ein PUT mit unverändertem `updateCheck` geht durch, das
übrige Speichern der Einstellungen bleibt aus dem Heimnetz möglich. Nur bei `IN_WINDOW` (desktop, store); im Container
und im npm-Betrieb kommt jede Anfrage von außen. Die Anmeldung (oben) kommt hinzu und ersetzt diese Sperren nicht:
Eine Sitzung vom Handy öffnet sie nicht. Verglichen wird `routePath(req.path)` ([routePath.ts](../../server/src/routePath.ts),
#585): Express nimmt Routen ohne Rücksicht auf Groß und Klein und mit einem Schrägstrich am Ende an; **wer `req.path` selbst
mit einem Pfad vergleicht, nimmt `routePath`** (ebenso die Ausnahmen beim umgezogenen Ordner). Die Vorschaltung der
Anmeldung vergleicht strenger (access.ts, `gate`: auch doppelte Schrägstriche und Prozentkodierung gelten als geschützt).
Geprüft in api-fenster.test.ts, routePath.test.ts (an Express selbst gemessen).

[index.ts](../../server/src/index.ts): generische CRUD-Routen in einer Schleife für `units, tenancies, costItems,
meters, readings, payments`, durch [db/repository.ts](../../server/src/db/repository.ts); Kaskaden erledigen die
Fremdschlüssel. Alle Datenrouten nehmen `?property=`. Die übrigen Routen stehen in index.ts, die
Heizung betreffenden in docs/heizung.md. Was sich nicht aus dem Code erschließt:

- `persons` am Mietverhältnis folgt der letzten Stufe von `personHistory` (#1206, `personsOf` in schedule.ts, beim Speichern und
  Lesen): `PUT` nur mit `persons` ändert bei vorhandener Staffel nichts, ohne Staffel gilt die Zahl ab Einzug
  (`personStages` in shared/personStages.ts).
- `POST /api/tenancies/:id/change`: Mieterwechsel (Ende, Zwischenablesungen, Nachmieter) in einer
  Transaktion, ganz oder gar nicht (`changeTenant`). `contact` (#229) setzt neue Anschrift, E-Mail und Telefon des
  ausziehenden Mieters in den vorhandenen Feldern, nur die mitgeschickten Schlüssel, leer entfernt; falsche Art oder über
  200 Zeichen ist eine 400, bevor etwas geschrieben wird (`departingContact`).
- `GET /api/tenant-numbers` (#902): die vergebenen Mieternummern über alle Objekte (`TenantNumberEntry`, mit Objekt,
  Einheit und Mieter), nur lesend und ohne `?property=`. Das Formular des Mietverhältnisses sagt damit an, wenn dieselbe
  Nummer schon an einem anderen steht; ein Verbot gibt es nicht. Der Nachmieter beim Mieterwechsel beginnt ohne Nummer
  (sie bezeichnet den Mieter, nicht die Wohnung); wer sie weiterführen will, trägt sie ein.
  **Auf Brief, Aufstellung und in Exporten** (#1011): Platzhalter `{Mieternummer}` (shared/letter.ts, leer ohne, in
  `storedValues` nur mit Wert, `withLaterFields` für ältere Stände) friert mit dem Anschreiben ein. Der Schalter
  `settings.printTenantNumber` (Fenster „Drucken“, Vorgabe aus) setzt sie in den Informationsblock und den Kopf der
  Aufstellung (`tenantNumberShown` in client/src/letterView.ts: offen die des Anschreibens vor der von heute, abgeschlossen
  nur die eingefrorene, sonst kein Feld, damit ein Nachdruck wortgleich bleibt). JSON-Export `tenantNumber` und letzte
  Spalte `Mieternummer` der CSV (settlementExport.ts, dieselbe Regel) und der Übersicht „Ergebnis je Mieter“
  (tenantOverview.ts: offen die von heute, abgeschlossen `OverviewSettledRow.tenantNumber` aus dem Stand) nur, wenn ein Mieter eine Nummer hat; sonst wortgleich (export-zusage,
  vat-neutral). Abgleich mit dem Kontoauszug über die Nummer im Verwendungszweck gibt es nicht: Zugeordnet wird über
  IBAN und Zahler (`tenancy_payers`); die Nummer im Verwendungszweck hilft dem Vermieter beim Lesen.
- **`PUT /api/cost-items/bulk`** und **`POST /api/cost-items/delete`** (#1012, `bulkCostItems`/`deleteCostItems` in
  db/repository.ts, Entwurf 2026-12-19-kosten-mehrfachauswahl-design.md): mehrere Positionen ganz oder gar nicht, eine
  Transaktion, ein Eintrag im Verlauf. Rumpf `items: [{ id, mark }]` (`mark` = `costItemMark` der Position aus der Liste,
  ein Prüfwert über `recordMark`, Pflicht; abweichend 409 `stale`), höchstens 1000, Grenze des Rumpfs 1 MB. Ändern nur `change: { key }` (Fläche,
  Personen, Einheiten) oder `{ taxYear }`; welche Position das zulässt, sagt shared/costBulk.ts (dieselbe Regel wie die
  Seite), sonst 400 mit Namen. Eine Position in einem abgeschlossenen Zeitraum (`itemPeriodClosed`) lehnt alles ab (409),
  auch beim Löschen. Geschrieben über `mergeCostItem`, `guardCostItem`, `replace`, `afterReplace` wie `updateEntity`;
  gelöscht über `costItemCollection.remove`, Abzüge beim Betriebsstrom zuerst.
- `/api/restore` setzt **keinen vorhandenen Stand voraus** (auf einem frischen Rechner wird am
  häufigsten wiederhergestellt): Sicherheitskopien nur, wo es etwas zu sichern gab, den Belegordner
  legt die Route selbst an. Geprüft wird vor jedem Überschreiben (siehe db/CLAUDE.md).
- `PUT /api/settlement/:period/dispatch/:tenancyId` und `…/heating-settlement/:plant/:period/dispatch/:tenancyId` (#699):
  Versand eines Mieters (`ownDate`, `sentAt`, `delivery`, `confirmOffset`, `ifUnchanged`); was der Rumpf nicht nennt, behält seinen Wert (`ownDate` ohne `sentAt` nur, wenn schon ein eigenes Datum gespeichert ist, sonst 400). Regeln in zeitraum-fristen.md, „Versand je Mieter“.
- `GET/POST /api/settlement/:period/supplements`, `POST …/supplements/preview`, `PUT/DELETE …/supplements/:id` (#1021): Nachberechnungen;
  jede Schreibroute antwortet mit `SupplementsAnswer`. Anlegen verlangt das `token` der Vorschau, sonst 409.
  `replaces` (neue Kennung zu entfallener) ordnet nach der Frist zu, was die Vorschau unter `replacements` anbietet.
- `GET/POST …/objections` und `PUT/DELETE …/objections/:id` unter denselben beiden Pfaden (#1016): Einwendungen; jede Antwort ist
  die ganze Liste (`SettlementObjections`) samt den Mietern, für die sich eine eintragen lässt, mit
  ihren Fassungen. PUT ändert nur die genannten Angaben, `note: null` leert die Notiz; ein geänderter Tag des Eingangs kann die Fassung wechseln.
- `/api/settlement/:period/close` (POST/PUT/DELETE) friert die Abrechnung samt `sentAt` ein; `GET`
  liefert dann den eingefrorenen Stand und daneben in `deviation` je Mieter, was die heutige
  Berechnung anders ergäbe ([settlementDiff.ts](../../server/src/settlementDiff.ts); unlesbar heißt „nicht
  vergleichbar“, nicht „keine Abweichung“). DELETE verschiebt den Stand nach
  `closed_settlement_history` (`…/history`, #56). `taxReport` nimmt den Eigenanteil aus dem
  eingefrorenen Stand. **Ein neues `sentAt` muss plausibel sein** (#337, [shared/sentAt.ts](../../shared/sentAt.ts),
  `checkSentAt`): nicht vor dem Ende des Zeitraums, nicht nach heute (mit einem Tag Spielraum, weil die Oberfläche in
  der Zeitzone des Browsers rechnet), sonst 400 mit Satz; ein gespeichertes unplausibles bleibt lesbar, unverändert
  annehmbar und leerbar. Die Oberfläche fragt vor jeder Änderung eines gespeicherten Datums, ein Verlauf wird nicht geführt.
- **`GET /api/cost-per-area`** (#1101, [costPerArea.ts](../../server/src/costPerArea.ts), Typen und Regeln der Veränderung in
  shared/costPerArea.ts): je Abrechnungszeitraum des Objekts (`?property=`) die Kosten je Kostenart, nur lesend; Zeiträume
  aus den Kostenpositionen und Abschlüssen, ohne Kosten weggelassen. Offen gerechnet (`settlementOf`), abgeschlossen aus
  dem Stand (Leser `frozenCostPerAreaOf`). **Je Kostenart** = Anteile aller Mieter plus Vermieter abzüglich der
  Gegenbuchung der Überträge (`isCarry`); `landlord.rows` allein reicht nicht, dort fehlt jede voll umgelegte Position.
  Die Summe ist `settlementTotals(s).totalCents` (Kachel „Gesamtkosten“ der Abrechnung), eine Abweichung stünde als
  „Ausgleich zur Abrechnung“ da (eigener Teil `balance`, in keiner Summe eines Teils, mit Satz `balanceNote`). Positionen mit
  dem Schlüssel ihrer Heizperiode zählen im Zeitraum, in dem sie endet (`settlementKeyOf`). Ein Zeitraum, der erst heute
  oder später endet, ist `running` (keine Veränderung in Prozent). `Settlement.areaBasisMissingUnits` nennt Einheiten der
  Basis ohne Wohnfläche (Garagen ohne Bewohner ausgenommen, nur wenn es welche gibt, eingefroren additiv). Drei Teile: Betriebskosten (€/m²), Heizung und Warmwasser samt CO₂-Erstattung,
  Nicht umlagefähig. **Fläche** ist `Settlement.areaBasisM2` aus calc.ts (`basisArea` der vollen Basis: Σ `areaM2 ×
  inShare` der Abrechnungseinheit, mit Leerstand und Eigennutzung; Nenner des Flächenschlüssels, Invariante „#1101“ in
  calc.test.ts), eingefroren nur additiv (db/CLAUDE.md); ein älterer Stand hat sie nicht (`areaMissing: 'notFrozen'`),
  nie aus heutigen Stammdaten nachgerechnet. `format=csv` die Datei (BOM, `;`, CRLF, je Zeitraum Zeilen je Kostenart,
  Summen je Teil, „Gesamtkosten“ mit Hinweis). Neuer Schlüssel `areaBasisM2` steht in `LATER_KEYS` von vat-neutral.
  Tests api-kosten-je-m2.test.ts, cost-per-area.test.ts.
- **`GET /api/unit-consumption/:period`** (#1147, [unitConsumption.ts](../../server/src/unitConsumption.ts), Typen in shared/types.ts):
  je Wohnung und Zählerart der Verbrauch im Zeitraum und im Zeitraum davor, nur lesend, gemerkt je Objekt (`unitConsumptionOfStock`).
  **Keine zweite Rechnung**: `consumptionInPeriod`, `unitScale(…, 'relative')` und `meterFactor` wie Abrechnung und Heizkosten; was gedeckt
  ist, sagt `consumptionOverview`. `full` heißt gemessen bis auf den Spielraum am Rand und ohne Rücklauf oder Wechsel ohne Endstand;
  nur dann vergleicht oder addiert der Bericht. `replacedOn` und `replacesSince` nennen den Tausch eines Geräts mit eigener Zeile.
  Werte ungerundet. `/api/consumption` bleibt daneben unverändert, seine Antwort ist in den
  Beständen der Releases festgehalten. Invariante gegen die Abrechnung in unit-consumption.test.ts.
- **`GET /api/rent-history`** (#1107, [rentHistory.ts](../../server/src/rentHistory.ts), Typen in shared/rentHistory.ts): je Wohnung des
  Objekts (`?property=`) die Kaltmiete am 1. Januar jedes Jahres und heute (`columns`, führende Stichtage ohne Miete
  weggelassen), je m², letzte Änderung und Abstand je m², nur lesend. **Keine zweite Rechnung**: die Stufe der Staffel über
  `rateAtMonth` wie `monthSoll` im vollen Monat; ohne Stufe im Monat `rentCents: null` (das Mietkonto fordert 0). Je
  Stichtag das Mietverhältnis, das an dem Tag läuft (bei Überlappung das jüngste); ohne eines ist die Zelle `null`
  (Leerstand oder selbst genutzt, eine Lücke). Netto ohne Umsatzsteuer, ohne Vorauszahlung, Pauschale und separaten
  Stellplatz; eine Inklusivmiete (`costModel` oder `heatingModel` `inclusive`) trägt `inclusive` und zählt nicht im
  Abstand; ebenso Stellplatz in der Kaltmiete (`withParking`), eine Stufe 0 und garagenähnlich (`garageLike`, ohne Art
  vermietet ohne Bewohner), je Zelle `inSpread`. Fläche `Unit.areaM2` wie die Übersicht der Mieterhöhungen, je m²
  abgerundet wie die Vergleichswohnungen. Die Art gilt je Stichtag: Gewerbe, Stellplatz, Lager sind an dem Tag eine
  leere Zelle, nie Wohnraum fehlen ganz (`notResidential`). Führende Stichtage ohne eingetragene Miete fallen weg; heute am
  1. Januar ist eine Spalte. Archiviert (`archivedOn` bis heute) endet alles am Tag des Übergangs: Er ist die letzte Spalte
  (`today` und `archived`), die letzte Änderung gilt an ihm, `archivedOn` steht in der Antwort. Reihenfolge nach `compareName`, Zimmer unter ihrer Wohnung. Letzte Änderung: die letzte Stufe bis zum laufenden Monat mit
  `reason` (fehlend `agreement`); Stufen bis zum Monat des Einzugs sind `newTenancy` mit dem Tag des Beginns, beginnt die erste
  später, `firstRecorded` („erste erfasste Miete“) am Tag der Stufe; eine Stufe
  mit demselben Betrag wie davor ist keine Änderung. Abstand getrennt für
  Wohnungen und Zimmer, erst ab zwei Werten. `format=csv` (BOM, `;`, CRLF, feste Kopfzeile, je Wohnung und Stichtag mit
  Mietverhältnis eine Zeile). Gleichheit je Zelle mit dem Soll der Kaltmiete im Mietkonto für volle Monate (Januar bzw. laufender Monat; mit Ein- oder Auszug im Monat rechnet das Mietkonto anteilig):
  api-miete-verlauf.test.ts; rent-history.test.ts.
- **`GET /api/result-history`** (#1109, [resultHistory.ts](../../server/src/resultHistory.ts), Typen in shared/resultHistory.ts): je
  Abrechnungszeitraum des Objekts (`?property=`) und Mietverhältnis das Ergebnis, Betriebs- und Heizkosten getrennt, je
  Zeitraum die Summen (`OverviewSplitSums`) und die Deckung (Vorauszahlungen durch Kosten, Zehntelprozent). **Keine zweite
  Rechnung**: je Zeitraum `overviewPartFor` (index.ts), der Teil der Übersicht „Ergebnis je Mieter“, den auch
  `/api/settlement-overview` nimmt (abgeschlossen `frozenOverviewOf`, offen `settlementOf`/`computeHeating`); ohne `io`
  ohne Anschreiben, Rechnungen, Ende und offene Posten, die an keinem Betrag hängen, deshalb ohne Datenbank und
  außerhalb der Schlange gerechnet (in der Schlange nur `readStock`). Die Abweichung eines Abschlusses von der heutigen
  Rechnung (`compareWithFrozen`, braucht keine Datenbank) steht auch ohne `io` je Zeitraum als `deviation`, wortgleich mit
  der Übersicht (Integrationsdurchsicht 0.28, C1). Zellen und Summen nach der Regel von `sumsOf` (ohne
  Ergebnis zählt nicht). Zeiträume aus Kostenpositionen (`settlementKeyOf`) und Abschlüssen (`settlementPeriodKeysOf` in
  [settlementPeriodKeys.ts](../../server/src/settlementPeriodKeys.ts), dieselbe Auswahl wie `/api/cost-per-area`), die spätestens heute
  beginnen; ohne Zeile und Satz fällt einer weg (30 Zeiträume rund 0,1 s, keine Kappung). `provisional` = nicht
  abgeschlossen, `running` = läuft noch. **Monatsrate**: abgeschlossen die bisherige Rate des eingefrorenen Briefs, wenn jede
  Zeile des Mieters sie trägt (nur bei angekündigter Anpassung, `beforeMonthlyCents`), sonst beide heutigen Staffeln im
  letzten Monat des Mieters (`monthlySource: 'today'`, „laut heutiger Staffel“). **Hinweis je Mieter** (Durchsicht): nur
  abgeschlossene Zeiträume mit Ergebnis, mindestens zwei lückenlos benachbarte (nächster beginnt am Tag nach dem Ende) mit
  Nachzahlung über der Monatsrate, bis zum jüngsten abgeschlossenen des Mieters, und dieser kündigt keine Anpassung an.
  Wohnraum: Satz mit § 560 Abs. 4 BGB; Gewerbe, Stellplatz, Lager am Ende des jüngsten (`kindAt`): nur die Tatsache,
  „richtet sich nach Ihrem Vertrag“. Ohne Rat. Ohne `io` öffnet `overviewPartFor` den Stand nicht für Rechnungen. `format=csv` (BOM, `;`, CRLF, Formelschutz, feste Kopfzeile, je Zeitraum eine Zeile je
  Mietverhältnis und `Summe`). Gleichheit je Zelle mit `/api/settlement-overview`, auch für den Bestand aus 0.19.0:
  api-ergebnisse-verlauf.test.ts; result-history.test.ts.
- **`GET /api/waste-report`** (#964, [wasteReport.ts](../../server/src/wasteReport.ts), Typen in shared/wasteReport.ts): die Müllmeldung
  eines Objekts (`?property=`) für `year=` (vierstellig); `day=` Zähltag 1 bis 31 (Vorgabe 1, in kürzeren Monaten der
  letzte Tag), `self=0` zählt selbst genutzte Wohnungen nicht, `format=csv` die Datei (BOM, `;`, CRLF, je Eingang eine
  Zeile „Summe Eingang“, am Ende „Summe gesamt“). Regeln im Kopf von wasteReport.ts: Personen aus `personHistory` am
  Zähltag, frei 0 mit Status `vacant`, selbst genutzt `selfPersons` (`self`/`selfExcluded`), Nicht-Wohnungen
  `notDwelling` (ganzjährig: weggelassen; ohne gewählte Art auch 0 m² und nie Bewohner, #1204; deren Namen in `omitted`, die CSV nennt sie nicht), Zähltage vor `ownershipTransferOn` oder ab `archivedOn` `outside` (shared/countWindow.ts,
  wie der Leerstand, aber nicht nur bis heute; `counted` in der Antwort nur dann, `null` ohne gezählten Monat), Zimmer unter der Anschrift ihrer Wohnung (`roomName`), die Wohnung mit Zimmern
  selbst nicht. Gruppiert nach `unitAddress(entranceOf(…))` (shared/landlord.ts), verglichen über alle Teile (Postleitzahl und Ort nach `splitAddress`, „10 a“ wie „10a“), nie nach
  der Anschrift für den Schriftverkehr. Durchsicht: `overlap` an der Zelle (`tenancyOverlaps`, beide zählen),
  `personsMissing` (Wohnung mit Mietverhältnis ohne Personenzahl), `missingStart` an der Zeile; der Vermerk der CSV
  nennt alle drei, die Summe je Eingang „keine Bewohner“. Dateiname `wasteReportFilename` (shared/wasteReport.ts).
  **Anschrift im Brief** (#964): Empfänger ohne eigene Anschrift für den Schriftverkehr und Mietobjekt im Kopf nehmen
  `premisesOf`/`unitAddress` (shared/landlord.ts: die eigene Anschrift der Wohnung, ohne Postleitzahl ergänzt um Postleitzahl
  und Ort des Objekts, sonst die des Objekts; ein Zimmer die seiner Wohnung, aufgelöst allein in `entranceOf`) in shared/letter.ts, invoice.ts,
  rentIncreaseSave.ts, rentComparables.ts und den Briefen des Clients. Eingefrorene Anschreiben bleiben; vor #415
  abgeschlossene drucken die Anschrift des Objekts (`formerRecipientLines`). Das CO₂-Blatt bleibt beim Objekt.
- **`GET /api/settlement-overview`** (#773, [tenantOverview.ts](../../server/src/tenantOverview.ts), Typen in shared/tenantOverview.ts): die Übersicht
  „Ergebnis je Mieter“, je Mietverhältnis das Ergebnis, die Vorauszahlung vor und die nach der Anpassung laut Brief.
  `scope=property` mit `?property=` und `period=`, oder `scope=all` mit `year=` (ohne `?property=`, wie `/api/tax/overview`:
  je Objekt der Zeitraum, der im Jahr beginnt, und je Mietverhältnis jede getrennte Heizkostenabrechnung, deren Heizperiode
  im Zeitraum **endet** (`heatingChoices` in shared/heatingPeriod.ts, dieselbe Funktion wie die Seite Abrechnung), als eigene Zeile `kind: 'heating'` unter der Betriebskostenzeile); `format=csv` die Datei (Exportformat,
  Kopfzeile in der Kompatibilitätszusage, docs/daten-backup.md). `result=credit|backPayment` (#947, `filterOverview`) nimmt nur
  Zeilen mit Guthaben bzw. Nachzahlung (ohne Ergebnis, ausgeglichen und ohne Abrechnung fallen weg), Summen nur über sie,
  `result` steht in der Antwort, die Datei heißt `…-guthaben.csv` bzw. `…-nachzahlungen.csv`; ohne Angabe oder `all` wie bisher. **Nichts wird neu gerechnet**: offen kommt es aus
  `settlementOf`/`computeHeating` (gemerkt) und `openLetters`, abgeschlossen aus dem eingefrorenen Stand über **`frozenOverviewOf`**,
  einen eigenen Leser über `openFrozen`, der nur liest, was die Übersicht braucht (Felder in `FrozenExtract`, Eintrag in READERS
  von frozen-leser.test.ts). **Der Bestand wird einmal gelesen** (#651, auch die Abschlüsse beider Arten); `openLetters` nimmt dafür
  den Stock. **„Bisher“ ist die Rate im Monat vor `from`**, nicht die am Ende des Zeitraums: `lettersOf` legt sie als
  `adjustment.beforeCents` und `heatingBeforeCents` ab, sie friert mit dem Abschluss ein (additiv, Format 1); ein Abschluss ohne sie
  zeigt kein „bisher“ und keine Änderung (`beforeMissing`), die Übersicht liest nie den Text des Briefs zurück. Was an einem Objekt
  nicht zu lesen ist (unlesbarer oder neuerer Stand, Fehler der Rechnung), ist ein Satz in `problems` seines Teils, die übrigen
  Objekte erscheinen; kein Rat zum Wiederöffnen. Weicht ein Abschluss von der heutigen Rechnung ab, sagt es `deviation`.
  `openBalanceCents` und `openOffsetCents` (#790, abschließende Durchsicht K1) kommen aus `claimsOfStock` mit
  `withArrearsOffsets`, demselben Ausgleich gegen den Rückstand wie in `/api/settlement-claims`. **Ende vor der neuen Vorauszahlung** (#762,
Nachtrag Punkt 4, `endNote` der Zeile, `tenancyEndsOf` in index.ts): Offen nennt die Zeile den Grund, wenn das Anschreiben eine
gewählte Anpassung weglässt, weil das Mietverhältnis vor ihrem Monat endet (`endsBefore`, Satz `endsBeforeText` wie die Tabelle
der Seite Abrechnung); abgeschlossen nur „Mietverhältnis endet laut Stammdaten am …“ als Tatsache, ohne Aussage über den Brief,
denn das Ende kann nach dem Abschluss eingetragen worden sein und der eingefrorene Stand hält den Grund nicht fest. Ohne Ende
fehlt das Feld (die Fixtures der Leser bleiben). **Eine offene Abrechnung ohne Ergebnisreife** (Zeitraum bzw. Heizperiode läuft noch, oder keine Kosten erfasst bei Vorauszahlungen über 0) hat kein Ergebnis und zählt nicht in die Summen (`openCaveat` in tenantOverview.ts, eine Regel für Betriebs- und Heizkostenzeilen); ein Abschluss nie.

## Der Schnappschuss (#55)

[snapshot.ts](../../server/src/snapshot.ts): Die Berechnung liest den Speicher nicht selbst, sie bekommt einen
`Snapshot` (`snapshotFor`). `computeSettlement`, `rentLedger`, `taxReport` und
`consumptionOverview` nehmen nur ihn; er trägt den Zeitraum, damit er sich nicht mit einem anderen
verrechnen lässt. Er führt nur, was die Berechnung liest (`Pick` aus shared/types.ts).

- **Eingegrenzt wird nur, was seinen Zeitraum als Feld trägt** (Kostenpositionen, Abschluss).
  Ablesungen, Mietverhältnisse, Zahlungen, Wohnungen und Zähler gehen vollständig hinein, denn
  Anfangsstände und Staffeln „ab Datum“ können Jahre alt sein; wer dort filtert, bekommt still eine
  Falschrechnung.
- Er reicht die Datensätze durch, die Berechnung ändert nichts daran. Vom Objekt führt er nur, was
  gebraucht wird (`property`); fehlt es (Umstieg, Regression), rechnet sie wie ohne die Angabe.
- **Aufgefangen wird nichts**: Ist eine Sammlung `null` (#59), soll es krachen. Ein `?? []` ergäbe
  eine stimmig aussehende, falsche Abrechnung, in der jeder Mieter alles erstattet bekommt.
- **Aus einem abgeschlossenen Zeitraum** nimmt er den Auszug `FrozenCarry` (`frozenSettlementOf`: Eigenanteil je Position,
  Vorauszahlungen, Beträge je Position für den Betriebsstrom, Überträge und Vorrat des Brennstoffs) und die Endstände
  der eigenen Heizkostenabrechnung (`selfClosedEndsOf`). Beide lesen über `openFrozen` (frozenStand.ts, #759), die eine
  Stelle, die das Format des Stands kennt; welche Felder des Stands das sind, ist Speicherformat (`FrozenExtract`,
  server/src/db/CLAUDE.md, „Formatkennung im Stand“). Ebenso Mietkonto (`creditedByTenancy`), Kaution (`balanceOf`),
  Kontoauszug (`balancesIn`), Vorrat (`frozenStockStatementIn`, `openingTakenOverIn`), Übernahme in die Staffel
  (`frozenStepLetters`), Wiederöffnen (`heatingKeysOf`), Export, Vergleich und der Verlauf früherer Abschlüsse (die
  beiden `…/history`-Routen); frozen-leser.test.ts hält sie zusammen, samt Wächter gegen Zugriffe an `openFrozen` vorbei.

## Hinweise (#112)

Die Berechnung erzeugt `notices` (`Notice` in shared/types.ts): Code, Stufe, Titel, Text, `subject`
(daraus „Hier beheben →“), ggf. Regel. **Stufe, Titel und Regel hängen am Code** (`noticeKinds` in
calc.ts); `warn` nimmt nur Codes aus der Tabelle. Stufen: `error` = Position wird wegen
widersprüchlicher Angaben nicht verteilt, `warning` = Geld landet vermutlich anders als gewollt
oder eine Rechtsregel ist verletzt, `hint` = prüfen ohne sicheren Fehler. Eine Stufe hängt am Code,
deshalb bekommt ein anderer Fall einen eigenen Code.

- **Gegliedert an der Quelle** (#1014, [shared/noticeParts.ts](../../shared/noticeParts.ts), hier [noticeParts.ts](../../server/src/noticeParts.ts) mit `checkedParts`): Ein Hinweistext trägt Marken vor seinen
  Sätzen, `${FINDING}` (Befund), `${TODO}` (zu tun), `${REASON}` (Begründung mit Fundstellen, eingeklappt); ohne Marke
  ist der Anfang Befund, jede Marke gilt bis zur nächsten. `makeNotice` zerlegt daran in `finding`, `todo` und
  `reason`; `text` ist der Text ohne Marken, Wort für Wort wie zuvor (Druck, `warnings`, Vergleiche). Den Text also
  **nie mit Marken vergleichen** (`stripMarks`). Texte aus `shared/`, die auch die Oberfläche zeigt, nehmen die Marken
  als Parameter (`m: TextMarks = NO_MARKS`, calc.ts reicht `NOTICE_MARKS`). Unter `node --test` prüft `makeNotice`
  jeden Hinweis (`noticePartsProblems`) und wirft: Befund leer, Marke mitten im Satz, Fundstellensatz in Befund oder
  „zu tun“ (außer der nächste Satz bezieht sich darauf oder er fordert auf), Aufforderung im Befund, in der
  eingeklappten Begründung ein Satz, den die frühere Regel offen gezeigt hätte (nicht `isCitationSentence`) oder der
  auffordert, Rückbezug direkt nach ihr, ein Satz in „zu tun“, der sich nicht an den Vermieter richtet. Eingeklappt
  wird so nichts, was vor #1014 offen stand. Eingefrorene Hinweise bleiben, wie sie sind (FrozenExtract trägt keine Hinweistexte); ohne
  `finding` zerlegt die Oberfläche den Text wie bisher. Ebenso gegliedert: die Umsatzsteuer aus invoice.ts (`vatNotice`
  über `checkedParts`; bei der ausstehenden Berichtigung `vat.invoice-correction-due` sind ihre Sperren, jede ganz und
  in ihrer Folge, das „zu tun“, ohne Marke über die Grenze zweier Hinweise; der Satz zur Steuerberatung schließt den
  Schritt ab) und die Hinweise der Seite Abrechnung
  (client/src/pageNotices.ts, Wächter unter vitest). closeQuestion.ts reicht die Hinweise der Berechnung mit ihren
  Teilen weiter; die Rückfrage zeigt sie gegliedert und ganz offen (`OpenNotice`).
- **`warnings` bleibt als Liste der Texte, Wortlaut unverändert**: Cockpit, ältere Tabs und
  eingefrorene Abrechnungen vor #112 lesen sie (`noticesOf` in client/src/notices.ts).
- **Ein `error` sichert das Abschließen ab** (#319): 409 mit `errorNotices` und `errorToken`, bis
  `despiteErrors` die Marke des einzufrierenden Stands trägt ([closeQuestion.ts](../../server/src/closeQuestion.ts));
  ausgenommen `INFORMATIONAL` ([shared/notices.ts](../../shared/notices.ts), `blockingErrors`). **Ohne „trotzdem“
  sperren** nur `CLOSE_BLOCKS` (#316, Spezifikation 6.3 Nr. 1: `vat.input-unknown`, `vat.status-missing`): 409 mit
  `vatBlocked` und einem Text, der Position und Mieter nennt, ohne Marke; an beiden Routen (Objekt, Weg d), geprüft am
  Stand, der eingefroren würde (Schätzung und Wahl bei den Vorauszahlungen fallen zurück). Die getrennte
  Heizkostenabrechnung bekommt dafür `vatMonths` wie die des Objekts (`heatingSnapshotFor`) und rechnet seit S1-6d ein
  eigenes `charge` (`statementCharge` mit `scope 'heating'`: nur die Heizstaffel der Monate, die diese Heizperiode
  anrechnet, brutto mit Steuer über `heatingPrepaymentCents`; Frage 10 mit `scope: 'heating'`, E27). Bis dahin sperrte
  `vat.heating-separate-open` jeden Mieter mit einem steuerpflichtigen Monat (Geldprüfung S1-6a, M1: beim umgestellten
  Laden mit Messdienst 1.190,00 € fröre sonst eine Nachzahlung von 156,87 € statt 61,10 € ein; Golden-Test in
  api-abschluss-ust.test.ts), und
  die Rückfälle (`fallbackNotices`) entstehen dort wie in der Abrechnung des Objekts (S1). Die
  Oberfläche fragt bei denselben Fehlern vor dem Drucken einer offenen Abrechnung, und die gedruckte
  trägt dann „Entwurf, nicht versenden“ (siehe client/CLAUDE.md).

## Rechtsregister

Jede Rechtszahl steht nur in [shared/law/](../../shared/law), mit Gültigkeit, Fundstelle,
Prüfstand und **genau einer Zeitregel** (`periodStart`, `overlap`, `eventDate`, `incurred`; braucht
ein Fall zwei, sind es zwei Parameter). Entwurf: `2026-10-05-heizung-gesamt-design.md`, Abschnitt 4.

- **Abgefragt wird mit `law(param, ctx, log)`** ([shared/law/register.ts](../../shared/law/register.ts)):
  je Abrechnung ein Protokoll (`createLawLog`, kein globaler Zustand), gefragt erst, wo ein Wert
  gebraucht wird; die benutzten Werte stehen in `legalBasis.values` und frieren mit dem Abschluss
  ein (`deviation` meldet spätere Änderungen in `valueChanges`). **Ein Wert, der im Zeitraum nicht
  gilt, ist kein angewandter Wert**: `overlap` protokolliert bei `none` nichts; braucht ein Hinweis
  die Fassung trotzdem, trägt calc.ts sie mit `recordVersionAt` ein. Texte außerhalb einer
  Abrechnung (Lexikon, Anleitungen, Cockpit) lesen `valueAt(param, LAW_AS_OF)`. Das
  Regelverzeichnis ([shared/law/rules.ts](../../shared/law/rules.ts)) nimmt Daten und Zahlen aus den
  Parametern.
- **Eine Fassung wird nie geändert, nur eine neue angelegt** (`law-history.test.ts`). Erlaubt sind
  nur: das offene Ende schließen, wenn eine neue anschließt, und `null` eines überschreibbaren
  Werts durch den amtlichen ersetzen.
- **`law-literals.test.ts`** verbietet Prozentangaben einer Rechtsfolge außerhalb des Registers,
  Datumsliterale in den Dateien der Berechnung und die Zahlen des Registers im Code von calc.ts,
  snapshot.ts, shared/heating.ts und invoiceAmounts.ts; erlaubte Stellen stehen dort mit Grund.
- **Release-Sperre**: Beim Tag bricht release.yml ab, solange ein Wert `checked: 'unchecked'` hat
  (`law-release.test.ts`, mit Prüfung, dass der Sperrtest nicht übersprungen wurde).
- **Ein Stichtag, `LAW_AS_OF`**: Wer eine Regel oder einen Wert prüft, setzt `retrieved` der
  Parameter und `LAW_AS_OF` auf den Tag der Durchsicht (#110); es ist das jüngste `retrieved` und
  steht als Rechtsstand in jeder Abrechnung. Die **jährliche Durchsicht** geht jeden Parameter an
  seiner Fundstelle durch, legt bei Änderungen neue Fassungen an, trägt veröffentlichte Werte ein,
  sieht das BGBl. (HeizkostenV, CO2KostAufG, GModG, BetrKV, MessEV) und neue Urteile des VIII.
  Senats durch und setzt zuletzt `LAW_AS_OF`.
- **Werte, die erst später veröffentlicht werden** (`co2.price` und `co2.price-ets` ab 2028; für 2027 am 11.12.2026 veröffentlicht) sind
  `null` und `overridable`; nur `lawOverridable` fragt sie und liest einen Eintrag des Vermieters
  aus `law_overrides` (je Kalenderjahr, mit Quelle, [db/lawOverrides.ts](../../server/src/db/lawOverrides.ts)),
  protokolliert als `overridden` und genannt mit `law.value-overridden`. `law()` lehnt
  überschreibbare Parameter ab. Ins Register kommt, was im BGBl. steht oder das UBA nach § 4
  CO2KostAufG bekanntmacht, keine Drucksachen. Werte, die nur geprüft werden, tragen `checkOnly`.

## Kalendertage und Verweise beim Speichern

Nach dem Muster der IBAN: `requireDay` in [db/repository.ts](../../server/src/db/repository.ts) lehnt in den Wächtern der Sammelrouten
einen **neu gesetzten oder geänderten** Tag ab, den es nicht gibt (400 mit Satz): Einzug (Pflicht), Auszug und
Vertragsdatum am Mietverhältnis, Datum einer Zahlung und einer Ablesung (Pflicht, nur die Form), Einbautag eines Zählers.
Ebenso ein Auszug vor dem Einzug, wenn eines der beiden Daten neu oder geändert ist (derselbe Tag ist erlaubt); das
Formular meldet es vorher am Feld (`tenancyRequired`). Was unverändert mitkommt, bleibt (krumm, nicht kaputt); Backup,
Wiederherstellen, Umstieg und Validator prüfen nicht. Ein leerer Auszug wird als `null` gespeichert. Ein neuer oder
geänderter Verweis auf eine Wohnung, ein Mietverhältnis oder einen Zähler, den es nicht gibt, und eine negative
Wohnfläche bekommen dort einen Satz statt des Befunds der Datenbank (`goneText`). Ein Tag liegt in den Jahren 1900 bis
2100 (wie `YEAR_MIN`/`YEAR_MAX` der Oberfläche); eine Angabe, die kein Text ist, ist eine 400 und wird nicht still zu
„fehlt“ (`dayInput`). **Ein schon gespeicherter Einzug, aus dem sich kein Tag bilden lässt, wird beim Rechnen nicht
aufgefangen und nicht geraten**: `snapshotFor` und `/api/upcoming` antworten vorher mit 409 und einem Satz, der
Mietverhältnis und Wohnung nennt (`requireTenancyStarts` in [snapshot.ts](../../server/src/snapshot.ts)); die Listen der Stammdaten
bleiben erreichbar, dort wird er nachgetragen. Das Datum eines Zählerfotos aus der KI-Auswertung kommt als Kalendertag
oder gar nicht an (`dayFromModel` in extract.ts; deutsch geschrieben wird umgewandelt).

## Rechenweg (#114)

Jede Mieterzeile trägt `steps` (`CalcStep`), erzeugt dort, wo die Zeile entsteht, aus denselben
Zahlen. Der Restcent aus `largestRemainder` wird an der Zeile benannt, die ihn bekommt. Angezeigt
aufklappbar und `no-print` ([CalcSteps.tsx](../../client/src/components/CalcSteps.tsx)). Eine ältere
abgeschlossene Abrechnung ohne Schritte wird nicht nachgerechnet (`stepsOf`). Die Regression des
Umstiegs nimmt `steps` aus.

## Testgriffe

Nur für Tests, ein Nutzer setzt sie nie:

- **`NKA_TEST_ASSESSMENT_DELAY_MS`** verzögert das Speichern einer Auswertung (Abbruch zwischen
  Antwort der KI und Speichern).
- **`NKA_TEST_TODAY`** (JJJJ-MM-TT) fixiert die Uhr des Servers (`today()`, testToday.ts), damit
  Prüfbestände mit festen Jahren nicht an einem Datum kippen. Wirkt nicht auf den Browser; die
  Konsole nennt ihn beim Start, ein ungültiges Datum bricht den Start ab.
- **`NKA_TEST_IDS=seq`** vergibt fortlaufende Kennungen im selben Format (16 Hexziffern, [ids.ts](../../server/src/ids.ts)),
  damit der Beispielbestand für README-Bilder und Browserlauf in jedem Lauf gleich ist; bei Gleichstand
  entscheidet die Kennung über den Rest-Cent. `startServer` in scripts/demo-stock.mjs setzt ihn. Der Zähler beginnt je
  Prozess bei 1, also nur auf einem leeren, einmal gestarteten Datenordner; die Konsole nennt ihn beim Start. Unter
  `seq` gewinnt bei Gleichstand immer der zuerst angelegte Datensatz, im Betrieb ein zufälliger.
- `NKA_TEST_START_DELAY_MS`, `NKA_TEST_FREE_BYTES`: siehe scripts/CLAUDE.md bzw. db/CLAUDE.md.
- **`NKA_TEST_SESSION_MINUTE_MS`** (#774) verkürzt die Minute der Abmeldezeit (1000: 15 Minuten dauern 15 Sekunden),
  für die Prüfung im Browser. Die Höchstdauer von 8 Stunden bleibt.
- **`NKA_TEST_PAIRING_SECONDS`** (Kopplung, #528) verkürzt die Gültigkeit eines Kopplungscodes (sonst 10 Minuten).
  Koppeln, Trennen und die Rückfrage des Fensters steuert dessen Selbstprüfung (`MIETFUCHS_SELFTEST_PAIR` und
  Geschwister, scripts/CLAUDE.md, Programmfenster).
- **`NKA_TEST_STORE=1`** (Umzug, #517) neben `NKA_RUNTIME=desktop`: der Umzug wie aus dem Store (Ortsdatei nur lesen).
- **`NKA_TEST_COPY_DELAY_MS`** (Umzug, #517) wartet nach jeder kopierten Datei, damit ein Test Fortschritt und
  Abbrechen sieht.
- **`NKA_TEST_HOME`**, **`NKA_TEST_LOCATIONS_FILE`**, **`NKA_TEST_OLD_PORT`** (Umzug, #517): Heimatordner für Suche und
  Ortsdatei, die Ortsdatei selbst und der Port der alten Fassung (sonst 3001). **Mit `CI` und ohne `NKA_TEST_HOME` wird
  weder gesucht noch die Ortsdatei gelesen** (`relocationHome`), damit kein Test den echten Benutzerordner liest.

## Update-Hinweis

[update.ts](../../server/src/update.ts): **Nur mit Zustimmung** (`settings.updateCheck === 'on'`, im Cockpit gefragt)
fragt der Server `releases/latest` bei GitHub, höchstens einmal am Tag; ohne Zustimmung geht keine
Anfrage hinaus. Nach Fehler eine Stunde Pause, bei Rate-Limit bis `retry-after`/`x-ratelimit-reset`
(höchstens ein Tag). „Jetzt prüfen“ höchstens einmal pro Minute, gleichzeitige Aufrufe teilen eine
Anfrage; Links nur ins eigene Repo. Kein Selbst-Update des Servers (#20), sondern eine Anleitung je Betriebsart
([client/src/update.ts](../../client/src/update.ts)); im Programmfenster unter Windows aktualisiert das Fenster selbst
(electron-updater, scripts/CLAUDE.md „Automatische Updates“), auf dem Mac nennt `downloadUrl` das passende `.dmg`. Dort
lädt die Zustimmung neue Versionen also auch herunter; die Frage im Cockpit und „Über Mietfuchs“ sagen es, wenn das
Fenster zuständig ist (`owner === 'window'`, `DOWNLOADS_TOO` in client/src/components/Update.tsx, K8), ebenso
docs/datenschutz.md. Ändern lässt sich `updateCheck` im Fenster nur vom Rechner selbst (unter „API“). Version aus `server/package.json`
([version.ts](../../server/src/version.ts)); Betriebsart aus `globalThis.Bun` (`binary`, an Systemort `package`, im Paketordner
des Microsoft Store `store`), `NKA_RUNTIME=docker`, sonst `npm`. Bei `store` (#500) fragt der Server nie bei
GitHub, auch nicht mit Zustimmung, und die Oberfläche fragt nicht danach: Updates bringt der Store, und ein
GitHub-Release erscheint Tage vor der Zertifizierung. `NKA_UPDATE_URL` lenkt die Abfrage um. SemVer mit Vorabversionen
(#166): ein Tag mit Vorabversion wird nie angeboten; läuft selbst ein Kandidat, ist die fertige
Version gleicher Nummer ein Update.
**Umstieg aufs Programmfenster** (#517): `desktopOffer` im Stand (`desktopOfferFor(mode, platform)`, Plattform
hineingereicht) ist `windows` bzw. `macos` nur bei `binary`/`package` unter Windows und macOS, sonst `null`, und `null`, sobald
der Datenordner den Vermerk des Umzugs trägt (`movedAway`, je Anfrage `readMovedMarker`: dort ist alles nur zum Ansehen); er steht
auch ohne Zustimmung da, denn er braucht keine Anfrage. Die Karte im Cockpit (`DesktopHint`, Logik in client/src/update.ts)
bildet ihre Links aus festen Adressen (Store-Seite mit der ID aus scripts/store-submit.mjs, `releases/latest`), nie
aus der Antwort von GitHub; „Später“ speichert die installierte Version in `settings.desktopHintDismissed`.

## Browser beim Start (#735)

Nur wo Mietfuchs beim Start selbst einen Browser öffnet (`OPENS_BROWSER` in index.ts: `STANDALONE && !IN_WINDOW`, also
`binary`, `package` und die Programmdatei aus dem Store); unter `CI` öffnet sich nie einer. Logik in
[browser.ts](../../server/src/browser.ts), Plattform, Umgebung und Dateisystem hineingereicht (`BrowserProbe`, `systemProbe` nur in
index.ts). **Vorrang** (`browserPlan`): `settings.openWith`, dann `BROWSER`, dann der Standardbrowser (`xdg-open`,
`open`, `cmd /c start`); fehlt der gewählte, geht es mit dem Nächsten weiter, mit Satz in der Konsole, und scheitert
sein Start (spawn wirft oder meldet `error`), versucht `launchBrowser` den Standardbrowser. **Sicherheit**: gespeichert wird nur eine Kennung
aus `BROWSER_IDS` (shared/browsers.ts, Spalte `settings.open_with` in Schritt 0109 ohne Bedingung, damit ein weiterer Browser keinen
Neubau braucht; read.ts liest eine unbekannte als „ohne Wert“). `PUT /api/settings` nimmt nur `null`, den gespeicherten
Wert oder eine Kennung eines hier gefundenen Browsers (`acceptOpenWith`, 400 sonst, außerhalb von `OPENS_BROWSER` jede
Kennung), eine Änderung nur vom Rechner selbst (`fromThisComputer`, sonst 403; Unverändertes geht durch). Gestartet wird nur, was `findBrowsers` unter festen Namen an festen Orten findet (absolute PATH-Ordner,
`/snap/bin`, `/var/lib/snapd/snap/bin`, Flatpak; `/Applications`; Program Files, `%LOCALAPPDATA%`). Gewählter Browser und
`BROWSER` starten ohne Shell, der Standardbrowser unter Windows weiter über `cmd /c start`. `BROWSER` setzt der Nutzer selbst;
ein Eintrag mit Ordner muss absolut sein, ein Name wird nur in absoluten PATH-Ordnern gesucht, unter Windows nur eine `.exe`. `GET /api/settings` trägt
`browsers` (gefunden, je Anfrage gesucht; `fromEnv` nur, wenn BROWSER etwas Auffindbares nennt; `atThisComputer`), `/healthz` (volle Antwort) `openWith`, damit ein zweiter Start
(belegter Port, Zwilling in instanceGuard.ts) dieselbe Wahl nimmt, ohne die Datenbank zu öffnen.
