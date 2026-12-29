# Ausstattung und Dokumente

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Ausstattung (#801)

Entwurf: Abschnitte 5, 9 und 10 von docs/superpowers/specs/2026-12-04-wartung-design.md (PR 3 Ausstattung, PR 4 Prüfungen
und Termine, PR 5 Arbeiten und Kosten je Wohnung). Regeln, die Server und Oberfläche teilen (Arten, Ort je Art, Fragen je Art, Teildatum), in
[shared/equipment.ts](../../shared/equipment.ts); Zeilen und Prüfungen in [db/equipment.ts](../../server/src/db/equipment.ts); Oberfläche
client/src/equipmentForm.ts, pages/Wartung.tsx, components/EquipmentDrawer.tsx, RenewEquipmentDrawer.tsx,
SmokeAlarmsDrawer.tsx, RentEquipmentSection.tsx.

- **Tabelle `equipment`** (Schritt 0118), je Gerät Objekt und wahlweise Wohnung: Arten mit Ort `unit` verlangen eine
  Wohnung, Arten mit Ort `property` lehnen sie ab. `installedOn` ist ein Teildatum (`JJJJ`, `JJJJ-MM` oder Tag).
  `ownership` (gekauft, gemietet, vom Mieter) mit `tenantTenancyId` und `tenantReimbursed` nur bei `tenant`.
- **Routen**: `GET/POST /api/equipment`, `PUT/DELETE /api/equipment/:id` (PUT mit `ifUnchanged`, darf die Wohnung
  wechseln), `POST /api/equipment/:id/renew` (legt das neue Gerät mit `replacesId` an, setzt beim alten `removedOn` auf
  den Vortag; 409, wenn schon ausgebaut oder ersetzt), `POST /api/equipment/smoke-alarms` (eine Zeile je Wohnung mit
  Anzahl, in einem Schritt). Beide `POST` nehmen `lastDone` (je Pflicht ein Tag, `{ 'heating.maintenance':
  '2026-10-01' }`, Praxisrunde A): vor dem Anlegen geprüft (`lastDoneOfBody`; eine Pflicht, die die Art nicht hat, oder
  ein Tag in der Zukunft ist 400 und legt nichts an), danach im selben Vorgang als `equipment_duty_settings.lastDoneOn`
  eingetragen (`recordLastDone`), nur für die genannten Pflichten. `PUT` übergeht das Feld.
- **Verlauf, Rückgängig, Backup**: Journal und Rücksprung kennen die Tabelle; sie wandert mit Backup und Vorversion. Eine
  Wohnung mit Ausstattung lässt sich nicht in ein anderes Objekt verschieben (Wächter im Repository).
- **Mieterhöhung**: kein eigener Weg. Vom Mieter Eingebautes ohne Erstattung schlägt das Fenster als Merkmal mit
  `byTenant` vor (`RentIncreaseRequest.features`, Register `bgb.tenant-fixtures-excluded`, BGH VIII ZR 52/18).
- **Prüfungen** (PR 4, Entwurf 5, 9.1, 9.2; [duties.ts](../../server/src/duties.ts), [db/dutySettings.ts](../../server/src/db/dutySettings.ts),
  [db/customReminders.ts](../../server/src/db/customReminders.ts), shared/dutySettings.ts, shared/reminders.ts): `GET /api/duties?property=`
  rechnet je Gerät `dutiesOf` (shared/maintenance) mit Wohnung, Bezeichnung und Fundstelle (`DutyListItem`, mit
  `lastDoneMissing`, wenn der Termin aus keiner eingetragenen Prüfung folgt, auch keiner anderen wie der Hauptprüfung
  bei der Zwischenprüfung des Aufzugs; `today` geht hinein: eine Erstmessung nach einem
  Einbau vor mehr als `FIRST_PROBABLY_DONE` gilt als vermutlich erledigt, Auslegung, denn das Register kennt für sie
  keine Rechtsfolge), dazu je Zähler
  mit Eichjahr die Eichfrist (`meterDutyId`, nur gerechnet, nie gespeichert, Entwurf E14; gepflegt auf der Seite Zähler).
  **Gespeichert wird nur die Abweichung** je Gerät und Pflicht (`equipment_duty_settings`, Schritt 0119, E3, E18, E25):
  letzte Prüfung, eigener Abstand, Termin laut Bescheid, Grund für „fällt nicht an“, beim Aufzug der Fälligkeitsmonat
  (`DUTY_KEYS_WITH_DUE_MONTH`, § 14 Abs. 5 BetrSichV), bei der Heizungsprüfung der Optimierungsbedarf (legt die Folgepflicht
  an). `PUT /api/equipment/:id/duties/:dutyKey` ersetzt die ganze Zeile (ohne jede Angabe fällt sie weg); den eigenen
  Abstand prüft die Route an `dutiesOf` selbst: frei bei einer Empfehlung und einer Pflicht ohne festen Abstand, bei einer
  gesetzlichen Frist nur kürzer (400), sonst keiner; keinen bei der Zwischenprüfung des Aufzugs und beim Kehren
  (`OWN_INTERVAL_REFUSED` mit Grund). Ein Termin laut Bescheid nach dem spätesten Tag einer gesetzlichen Frist ist eine
  400, außer der Feuerstättenbescheid legt ihn fest (`DUTY_KEYS_DATED_BY_NOTICE`). Fenster und PUT tragen `ifUnchanged`
  (409 bei anderem Stand), ebenso „Erledigt“ eines eigenen Termins. **Eigene Termine** (`custom_reminders`): Objekt, Wohnung oder Gerät, oder ohne Objekt für alle
  (`allProperties` nur beim Anlegen, ein Wechsel wird abgelehnt), Wiederholung in Monaten auf den Ankertag
  (`nextReminderDue`: ein kürzerer Monat nimmt seinen letzten Tag, danach zurück zum Ankertag); `POST …/:id/done` rückt
  weiter oder schließt einen einmaligen Termin. `damageId` (#1224) nennt die Meldung oder den Schaden desselben Objekts
  (nie bei „für alle Objekte“); Erledigen ändert daran nichts, Löschen leert den Verweis (`detachDamages`). Kommt
  ein Gerät in eine andere Wohnung, zieht der Termin mit (`followEquipmentReminders`, #1238). Den Titel belegt
  `reminderPresetOf` neutral vor, wenn `mentionsName` darin einen Namen erkennt (im Zweifel ersetzt, kein vollständiger Schutz), denn er geht in den Kalender. Routen `GET/POST /api/custom-reminders`, `PUT/DELETE …/:id`. Journal,
  Rücksprung und Backup kennen beide Tabellen. Tests: api-pruefungen.test.ts, pruefungen.test.ts.
- **Schlüssel nach Anzahl der Geräte** (PR 6, Entwurf 7; `devices` in calc.ts, Regeln in shared/deviceKey.ts, Formular
  client/src/deviceKeyForm.ts): `CostItem.deviceKind` (Art, nur `DEVICE_KEY_KINDS`: Arten mit Ort Wohnung, nie „Sonstiges“)
  und `keyAgreedTenancyIds` (Mietverhältnisse, deren Vertrag die Verteilung vorsieht). **Gezählt** wird
  `countsForDeviceKey`: an einer Wohnung, nicht vom Mieter eingebaut (BGH VIII ZR 315/09 Rn. 12, Auslegung; vom Vermieter erstattet zählt es, VIII ZR 52/18, E23, Durchsicht K2), nicht in
  seiner Zuständigkeit, Anzahl über 0; Geräte am Haus nie (E7, Hinweis `devices.common`). **Zeitanteilig in Gerätetagen**:
  `deviceSpan` (Einbau ab dem Ersten des Jahres bzw. Monats, Ausbau bis zu dessen Letztem); Schnitte aus Nutzungswechseln
  (`segmentsOf`) und aus jeder Änderung der Zahl; das Gewicht einer Einheit sind ihre Gerätetage (Zahl am ersten Tag des
  Abschnitts mal seine Tage), der Nenner die Gerätetage aller Einheiten im Abschnitt gleicher Basis (`pools` in
  `segmented`, ohne Nutzungswechsel der ganze Zeitraum; beim Vorwegabzug mit Umbau zählen nur Wechsel der eigenen Seite, `deviceSide`, #1468). Eine Zeit ohne Geräte trägt nichts und ist kein Leerstand
  (Durchsicht M1); hat ein ganzer Abschnitt gleicher Basis keine Gerätetage, während andere welche haben, geht sein Teil
  mit eigenem Grund `noDevices` an den Vermieter (`gaps` aus `segmented`), mit Warnung `devices.gap` (Zeitraum, Betrag); Leerstand sind die Gerätetage leerer Wohnungen, Eigennutzung `selfUse`, Zimmer nur mit dem Anteil der
  Wohnung. Rechenweg und `basisText`: „3 von 12 Rauchwarnmeldern [Zeitraum] (1.095 von 4.380 Gerätetagen)“, Bezeichnung
  `keyLabelOf` („Anzahl der Geräte (Rauchwarnmelder)“). **Hinweise**: `devices.none` (Fehler, keine Geräte der Art in der
  Basis, Position bleibt beim Vermieter), `devices.date-imprecise` (nur ein Jahr als Datum im Zeitraum, oder Ausbau und Einbau in derselben Wohnung im selben Monat nur mit Monat, K1),
  `devices.key-unconfirmed` (Warnung je Mietverhältnis ohne Vereinbarung: § 556a Abs. 1 Satz 1 BGB, Kürzungsbetrag =
  gerundete Differenz der rohen Anteile nach Geräten und nach Fläche über `keyRaws('area')`, höchstens der Anteil, 0 bei
  gleichen Verhältnissen; bei `etw` § 556a Abs. 3 BGB ohne Betrag, bei Gutschriften ohne Betrag). Sind alle
  Rauchwarnmelder der Basis gemietet, kommt `cost.smoke-detector-unclear` (Miete nicht umlagefähig, BGH VIII ZR 379/20;
  Wartung schon, BGH VIII ZR 117/21). **Abgelehnt** (400, `guardDeviceKey` im Repository): Heizkosten, nicht Umlagefähiges
  und Rücklage, Einzelbeträge und „laut Gemeinschaftsabrechnung“, fehlende oder unbekannte Art; ein fremdes Mietverhältnis
  in der Vereinbarung ist `CrossPropertyError`, und eine Vereinbarung hält Mietverhältnis und Wohnung im Objekt (`guardTenancyMove`, `guardUnit`, `crossPropertyViolations`, Löschfrage `unitDependents`; Durchsicht S1). Ein Wechsel des Schlüssels leert Art und Vereinbarung; ein Teilrumpf ohne
  die Felder lässt sie stehen. Die KI schlägt den Schlüssel nie vor; ein gemerkter Schlüssel nach Geräten bringt in der
  Belegbuchung seine Art mit (`readAllocation`, `lineDraft`). In der Steuer wie `units` (`KEYS_NOT_AREA`, `BUILDING_KEYS`: mit Einheit außerhalb nach der Fläche des Gebäudes, sonst laut Abrechnung mit Vergleich nach Fläche; Durchsicht S2); Mietkonto und Kaution unberührt. Tests:
  calc-geraete.test.ts (mit Invarianten), api-geraeteschluessel.test.ts, Zufallsbestände in calc.test.ts und
  calc-verteilbasis.test.ts. **`null` ist keine Angabe**: Das Formular schickt Einzelbeträge und Gemeinschaftsabrechnung als
  `null` (`CostItemBody`); ein Wächter, der nur `!== undefined` prüft, lehnt jedes Speichern aus dem Formular ab. Die Rümpfe der
  Formulare dieses Vorhabens (Kosten, Mietverhältnis, Ausstattung, Prüfungen, Arbeiten, Schäden) schickt
  client/src/formBodies.server.test.ts aus den Body-Buildern des Clients an einen echten Server.
- **Arbeiten** (PR 5, Entwurf 6; [db/works.ts](../../server/src/db/works.ts), shared/works.ts, Tabellen in db/CLAUDE.md): erledigte
  Prüfung, Wartung, Reparatur, Erneuerung, Einbau oder Sonstiges am Haus, an einer Wohnung oder an einem Gerät (das Gerät
  bestimmt die Wohnung), mit Tag (nicht in der Zukunft), Ausführendem, „durch die Gemeinschaft“, Beschreibung und Notiz.
  **Geld steht nie an der Arbeit** (E4): Sie verknüpft bestehende Kostenpositionen desselben Objekts
  (`work_cost_items`); gebucht wird weiter nur über Kosten und Belege, nie ein zweites Mal. Ein „Kosten buchen mit
  Aufteilen“ aus der Arbeit (Entwurf 6.3) gibt es nicht. Routen `GET/POST /api/works`, `PUT/DELETE /api/works/:id` (PUT
  mit `ifUnchanged`, in `RECORD_ROUTES`). **Prüfpflicht**: `dutyKey` nur bei Prüfung oder Wartung an einem Gerät, nur
  eine Pflicht seiner Art (`kindSpec`), oder am Haus bzw. an einer Wohnung mit `dutyEquipmentIds` („Erledigt die Prüfung
  für:“, Praxisrunde A, Tabelle `work_equipment` in db/CLAUDE.md): Geräte einer Art des Objekts, deren Art die Pflicht
  kennt; so erledigt eine Wartung durch eine Firma die Pflicht aller Melder auf einmal. „Einstellen → Zuletzt erledigt
  am“ bleibt je Gerät für den Altbestand; der Weg für viele Geräte ist die Arbeit (ein Eintrag mit Ausführendem,
  Dokumenten und Kosten statt vieler gleicher Angaben); `workDoneOf` liefert je Gerät und Pflicht die Tage, `mergeDone` (duties.ts)
  nimmt den späteren aus Einstellung und Arbeit, am selben Tag die Einstellung samt Fälligkeitsmonat. Gelöscht gilt
  wieder die vorige Angabe. Löschen einer Arbeit leert den Verweis ihrer Dokumente. Eine Wohnung mit Arbeiten lässt sich
  nicht in ein anderes Objekt verschieben (`guardUnit`), gelöscht fallen ihre Arbeiten mit (die Rückfrage nennt sie,
  `unitDependents.works`); ein Objekt mit Arbeiten lässt sich nicht löschen (`propertyContents`). Tests: api-arbeiten.test.ts.
- **Dokumente am Gerät und an der Arbeit** (PR 5, E27): `POST /api/documents` nimmt `equipmentId` oder `workId`
  (`resolveSubject`: die Arbeit bestimmt Gerät und Wohnung, das Gerät die Wohnung; zusammen mit einem Mietverhältnis
  400), der Bezug in Worten nennt Gerät bzw. Art und Tag der Arbeit. `GET /api/documents` filtert mit `equipment=` und
  `work=`. Die Oberfläche bietet es an jeder Gerätezeile und Prüfung („Dokument anlegen“).
- **Kosten je Wohnung** (PR 5, Entwurf 6.5, E11, E19; [costsByUnit.ts](../../server/src/costsByUnit.ts)):
  `GET /api/costs-by-unit?year=&property=` und mit `format=csv` die Datei „Kosten je Wohnung JJJJ.csv“ (Funktion in
  shared/costsByUnitCsv.ts, die Oberfläche schreibt damit seit #1144 dieselbe Datei auch über mehrere Objekte; Kopfzeile in
  der Kompatibilitätszusage, docs/daten-backup.md). **Keine eigene Regel**: Betrag und Jahr je Position aus
  `taxReportOf` (Jahr der Zahlung, `amountCents` vor Eigennutzung und § 82b EStDV), ohne Zuführung zur
  Erhaltungsrücklage und ohne abgeleitete Zeilen. Zugeordnet wird einer Wohnung nur, was allein sie betrifft
  (`taxUnits` genau eine, Direktzuordnung, genau ein Teilnehmer), sonst „Ganzes Haus“; nie nach Fläche. Spalte
  „Erhaltung und Reparatur“ sind `MAINTENANCE_CATEGORIES`, alles andere Betriebskosten (auch Grundsteuer und
  Versicherung). Invariante über zufällige Bestände: costs-by-unit.test.ts.
- **Instandhaltung je Objekt** (#1110, [maintenanceHistory.ts](../../server/src/maintenanceHistory.ts), Typen in shared/maintenanceHistory.ts):
  `GET /api/maintenance-history?property=` und mit `format=csv` die Datei „Instandhaltung <Objekt>.csv“ (Kopfzeile in der
  Zusage, docs/daten-backup.md). **Keine zweite Rechnung**: je Kalenderjahr `taxReportOf` und daraus `costsByUnit` wie
  oben, davon nur die Erhaltung (`maintenance`); Beträge nur aus Kostenpositionen, die Arbeiten schlüsseln über ihre
  Verknüpfung auf (eine Position mit mehreren Arbeiten einmal, Gruppe je Einheit und Satz von Arbeiten). Arbeiten der
  Arten Wartung, Reparatur, Erneuerung, Einbau ohne Betrag stehen im Jahr ihres Tags mit Grund (`noCostItem`, `running`
  nur Betriebskosten verknüpft, `otherYear`). Abgleich je Jahr aus denselben Zeilen des Berichts: Betrag − privat −
  unentgeltlich − in Folgejahre verteilt + aus Vorjahren (§ 82b EStDV) = Werbungskosten der Erhaltung; Jahr der Zahlung und
  Betrag sind in beiden gleich, andere Gründe gibt es nicht. Jahre ab der ersten Erhaltungsposition oder Arbeit (ab 1950)
  bis zum laufenden, höchstens 30 (`cappedFrom`), führende leere fallen weg; ein Bericht mit Fehler steht als Satz. Mittel
  über die letzten fünf Kalenderjahre vor dem laufenden (ab dem ersten gezeigten, höchstens bis `archivedOn`), ein Jahr mit
  Fehler darin zählt nicht (`skipped`), je Einheit und gesamt, je m² über die heutige Fläche der Zeile (Wohnung mit Zimmern
  ohne deren Fläche, Haus alle Wohnungen; Einheiten haben kein Datum). Führende Jahre bleiben ab einem Anteil verteilter
  Erhaltung aus Vorjahren, nach dem Jahr der Archivierung ebenso nur solche mit Betrag, Arbeit oder Fehler. Das Mittel beginnt
  nicht vor dem Jahr des Eigentumsübergangs (`startedIn`); `averageOf` steht in shared/, weil die Seite es für gewählte Jahre und
  gefilterte Zeilen neu bildet (#1144). **Verwaltung**: „Nicht umlagefähig“ hat kein Merkmal, das Verwaltung und Zinsen von Erhaltung
  trennt (eine Kostenart, eine Gruppe der Anlage V, Arbeiten freiwillig); gezählt wird alles, das Mittel heißt Obergrenze. Ein Objekt je Anfrage; gelesen in der Schlange, gerechnet danach (wie #1100). Tests:
  maintenance-history.test.ts, api-instandhaltung.test.ts (gleich `GET /api/costs-by-unit` und `GET /api/taxreport/:year`).
- **Schäden** (PR 7, Entwurf 8; [db/damages.ts](../../server/src/db/damages.ts), shared/damages.ts, Tabelle in db/CLAUDE.md): am Haus, an
  einer Wohnung oder an einem Gerät (das Gerät bestimmt die Wohnung), wahlweise mit Mietverhältnis als Verursacher (an
  einer Wohnung nur eines ihrer, am Haus und an Geräten des Hauses jedes des Objekts; es verlegt den Ort nie); bemerkt
  am (Pflicht, nicht in der Zukunft), gemeldet von, Titel, Beschreibung, Ursache (`unknown` als Vorgabe, `wear`, `tenant`,
  `thirdParty`, `chance`), Versicherung (leer oder `none`, `claimed`, `paid`, `refused`), Stand (`open`,
  `commissioned`, `done` mit Tag). Routen `GET/POST /api/damages`, `PUT/DELETE /api/damages/:id` (PUT mit
  `ifUnchanged`, in `RECORD_ROUTES`). **Kein Geld am Schaden** (E4, E30): Kosten sind die Positionen der Arbeiten mit
  `damageId` (Arbeit und Schaden im selben Objekt), eine Erstattung der Versicherung eine Gutschrift auf der Seite
  Kosten, verknüpft mit der Arbeit. **Kaution** nur als Sprung mit Satz in der Oberfläche (Ursache Mieter und
  Mietverhältnis); gebucht wird in der Kaution wie bisher. Dokumente nehmen `damageId` (Bezug in Worten „Schaden: …“,
  Filter `damage=`). Löschen eines Schadens leert die Verweise von Arbeiten und Dokumenten; eine Wohnung mit Schäden
  lässt sich nicht verschieben, gelöscht fallen sie mit (`unitDependents.damages`); ein Objekt mit Schäden lässt sich
  nicht löschen. Abrechnung, Mietkonto und die Zahlen der Steuer lesen nichts davon. Tests: api-schaeden.test.ts.
- **Meldungen** (#893, Entwurf docs/superpowers/specs/2026-12-19-meldungen-design.md): ein Schaden mit `kind:
  'request'` (fehlt `kind` im Rumpf, bleibt die gespeicherte Art; neu ohne ist es ein Schaden). Eine Meldung hat
  Ursache `unknown` und keine Versicherung (400 sonst, auch beim Wechsel der Art), Sätze nennen „Meldung“, ebenso der
  Bezug der Dokumente („Meldung …“, folgt einem Wechsel der Art) und der Titel im Verlauf (`renamedSubject` in
  journal.ts). Stand `declined` („abgelehnt oder zurückgezogen“) gilt wie `done` als abgeschlossen (`isDamageClosed`),
  ohne Tag, und nur bei der Meldung (400 bei neuem Schaden, beim Wechsel zum Schaden und beim Setzen an einem Schaden;
  ein Schaden aus älteren Daten behält ihn, die Oberfläche zeigt ihn dann als gesperrte Wahl). **Erledigt über die Arbeit**: `damageDone: true` an `POST/PUT /api/works` (nur `true`/`false`, sonst 400)
  setzt den verknüpften Eintrag auf `done` mit dem Tag der Arbeit, solange er offen oder beauftragt ist; ein Tag vor
  „bemerkt am“ ist 400, und zwar vor jedem Schreiben (`requireDamageDone`, writeData rollt nicht zurück). Ein späterer
  Wechsel des Tags der Arbeit zieht nicht nach, Löschen der Arbeit öffnet nicht wieder. In „Demnächst fällig“ eine
  Sammelzeile `requestsOpen` (Zahl, Tag der ältesten, `date` heute), nicht in der Kalenderdatei. Tests:
  api-meldungen.test.ts.

**Energieausweis je Gebäude** (#1074, Schritt „ausweis_wohnungen“): Ein Ausweis wird für ein Gebäude ausgestellt (§ 79 Abs. 2
GModG), ein Objekt kann mehrere haben. Statt eines Begriffs „Gebäude“ nennt der Ausweis seine Wohnungen
(`equipment.units_limited`, `equipment_units`, im Modell `forUnitIds`); ohne Einschränkung gilt er für das ganze Objekt, wie
vorher. Welcher für eine Wohnung gilt, sagt allein `certificatesFor` (shared/rentEquipment.ts): der, der sie nennt, sonst der des
Objekts; ein Zimmer nimmt den seiner Wohnung. Die Einschränkung steht in einer eigenen Spalte, weil eine leere Liste nach dem
Löschen der letzten Wohnung sonst „ganzes Objekt“ hieße. „Erneuern“ beendet nur die eine Zeile und übernimmt ihre Wohnungen.

## Dokumente (#802, #192)

Entwurf: Abschnitt 11 von docs/superpowers/specs/2026-12-04-wartung-design.md. Regeln, die Server und Oberfläche teilen
(Arten, Grenzen, Sperre, Beschriftungen), in [shared/documents.ts](../../shared/documents.ts); Dateien in
[documents.ts](../../server/src/documents.ts), Zeilen in [db/documents.ts](../../server/src/db/documents.ts), Sperre in [retention.ts](../../server/src/retention.ts),
Steuer-ZIP in [taxDocuments.ts](../../server/src/taxDocuments.ts); Oberfläche client/src/documentForm.ts, pages/Unterlagen.tsx,
components/TenancyFileDrawer.tsx (Akte).

- **Arbeiten in der Akte eines Mieters** (#1168, `ownWorks` in client/src/tenancyFile.ts): Eine Arbeit trägt kein
  Mietverhältnis. Nennt ihr Schaden einen Mieter, gehört sie zu ihm und zu keinem anderen, sonst zählt die Wohnung in der
  Mietzeit. Arbeiten am Haus und Sammelprüfungen über mehrere Wohnungen stehen dort nicht.
- **Akten von Wohnung und Objekt** (client/src/placeFile.ts): Sammelprüfungen über mehrere Wohnungen zählen über ihre Geräte
  (`dutyEquipmentIds`), Arbeiten am Haus stehen als „Ganzes Haus“ darin. Was offen ist, sagt je Mietverhältnis dieselbe Regel
  wie in dessen Akte (`fileOpenItems`, `fileRentNote`); „Nichts offen“ steht nur da, wenn alles leer ist und kein Vorbehalt
  gilt. Die Auszüge kommen in einer Antwort (`GET /api/rentledger/:year/statements`, `?unit=` samt Zimmern), nicht je Mieter.
  Die Akte des Objekts zeigt nur Dokumente des Hauses und keine Mieterwechsel; beides steht bei Wohnung und Mieter.

- **Tabelle `documents`** (Schritt 0117), Bezug Objekt, Wohnung oder Mietverhältnis mit dem Bezug in Worten
  (`subjectLabel`, ohne Mieternamen, beim Ablegen gesetzt, `resolveSubject`). Ein Dokument ist **nie ein Beleg**: keine
  Verbindung zu `uploads`, Kosten oder Auswertungen. Die Arten der Umsatzsteuer (`rechnung`, `e-rechnung`,
  `dauerrechnung`) stehen in der Liste, angenommen werden in 0.22 nur `OFFERED_DOCUMENT_KINDS`.
- **Datei** in `dokumente/` unter einem Namen, den der Server vergibt (`documentFileName`: 16 Hex der Kennung, dann der
  bereinigte Name), bis 25 MB, keine Datei mit Skript (`refusesDocumentType`). Ausgeliefert nur, was eine Zeile nennt,
  PDF und Bilder zum Ansehen, sonst als Download, immer `nosniff` und `sandbox`. Eine Notiz hat keine Datei (`text`
  bis 4.000 Zeichen).
- **Routen** `GET /api/documents?property=&tenancy=&unit=` (mit `unit` auch die Dokumente seiner Mietverhältnisse),
  `POST /api/documents` (Formular mit `file` oder JSON für eine Notiz), `PUT`/`DELETE /api/documents/:id` (in
  `RECORD_ROUTES`), `GET /api/documents/:id/file`. Löschen legt die Datei in den Papierkorb (`dokumente`); bei weicher
  Aufbewahrung (`retain_until`) verlangt es `?confirm=1`.
- **Harte Sperre** (`locked_until` ≥ heute, § 14b UStG; in 0.22 setzt sie nur ein Test): Löschen und Ändern lehnt die
  Route ab (nur der Bezug darf sich ändern), der Rücksprung stellt gesperrte Zeilen danach wieder her (`keepLocked` in
  `applyRange`), Einspielen (Backup, Sicherung, Umzug) übernimmt sie aus dem bisherigen Stand. Lässt sich der eingespielte Stand erst beim nächsten Start öffnen, liegen die gesperrten Zeilen bis dahin in
  `gesperrt-vor-restore.json` im Datenordner, und der Start übernimmt sie (`keepLockedPending`). Die Umsatzsteuer (#316)
  setzt sie über `retentionLock`.
- **Wohnung verschieben** nimmt ihre Dokumente und die ihrer Mietverhältnisse mit (`moveDocumentsWithUnit`);
  `crossPropertyViolations` prüft `documentViolations`. Ein Objekt mit Dokumenten lässt sich nicht löschen
  (`propertyContents`); eine gelöschte Wohnung legt sie in einen Ordner „(gelöscht)“ (unten, „Unterlagen“).
- **Steuer-ZIP** (`planTaxDocuments`): `00 Dauerunterlagen` (mit „gilt dauerhaft“ und `validIn` im Jahr: Vertragsarten
  jedes Mietverhältnisses, das im Jahr besteht, außer dem Mietvertrag erst ab ihrem Datum, übrige dauerhafte ab Datum
  bis „gültig bis“), übrige mit Datum im Jahr
  nach Art (`kindFolder`: Bescheide, Rechnungen, Abrechnungen, Verträge, Fotos und Nachweise, Weitere Dokumente),
  Dokumente ohne Objekt in jedem Objekt desselben Vermieters (`takesUnassignedDocuments`) unter `Ohne Objekt/`, Bezug
  „Ohne Objekt (gilt für alle Objekte)“, und `Dokumente.csv` (mit Nummer und Dauerunterlage);
  `documents=0` lässt alles weg. Namen nach Entwurf 7.2 (`exportFileName`). Ordnernamen und Spalten sind vor 1.0
  festgelegt (#447).
- **Unterlagen** (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, PR 1):
  - **Belegnummer** (`serial`, 7.1): je Installation fortlaufend für Dokumente und verknüpfte Belege (`nextSerial`,
    `numberLinkedUploads`, db/serials.ts), nie neu vergeben, auch nicht nach Rücksprung; `formatSerial` vierstellig.
  - **Gilt dauerhaft** (`permanent`, `validUntil`, 6): vorbelegt nach Art (`defaultPermanent`), `validIn` sagt, ob ein
    Dokument in einem Jahr gilt. `POST` und `PUT /api/documents` nehmen beide (PR 2; `permanentOf`, `validUntilOf`):
    „Gilt bis“ nur an einem dauerhaften Dokument und nicht vor seinem Datum (400), ohne „dauerhaft“ wird es geleert.
    Beide sind auch unter der Sperre änderbar und stehen im Verlauf („Gilt dauerhaft“, „Gilt bis“).
  - **Eigene Ordner** (5.1, db/folders.ts): `GET/POST /api/document-folders`, `PUT/DELETE /api/document-folders/:id`,
    `PUT /api/documents/:id/place`, `PUT /api/uploads/:file/place` (Beleg in einen Ordner des Objekts seiner Position,
    die Position ändert sich nie). Ein Ordner liegt an genau einem Platz, ein Unterordner an dem seines Ordners, ein
    Dokument darin hat dessen Bezug (`bindingOf`). Ändert ein Verschieben den Bezug, 409 mit `subjectChange: { from, to }`,
    mit `?confirm=1` ausgeführt; an Gerät, Schaden oder Arbeit gebundene Dokumente nur in Ordner desselben Platzes (400).
    Löschen eines Ordners schiebt Inhalt und Unterordner eine Ebene hoch. `reconcileFolders` nach jedem Schreibvorgang
    (open.ts) heilt, was andere Wege ändern; `folderViolations` prüft beim Wiederherstellen.
  - **Löschen von Mietverhältnis und Wohnung** (5.1a): `DELETE /api/tenancies/:id` und `/api/units/:id` nehmen
    `documents: 'keep' | 'delete'` (Rumpf oder Adresse, Voreinstellung `keep`). `keep`: eigener Ordner
    „Mietverhältnis ab TT.MM.JJJJ (gelöscht)“ an der Wohnung bzw. „<Wohnung> (gelöscht)“ unter Haus allgemein mit den
    Ordnern der Mietverhältnisse darin; `delete` löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung, ihre
    Dateien gehen in den Papierkorb. Im selben Vorgang wie das Löschen (`removeEntity` mit `before`), der Rücksprung
    stellt alles her. `GET /api/tenancies/:id/dependents` und `unitDependents` nennen `documentsKeptAnyway`.
  - **Baum** (shared/archiveTree.ts, `buildArchiveTree`): abgeleitet, nie gespeichert (5.1, 5.1a, 5.2, 14.6, 15).
    Schaden und Arbeit stehen auch ohne Datei im Baum (#892); ein Schaden mit `tenancyId` steht zusätzlich als Verweis
    unter „Schäden“ (eine Meldung, #893: unter „Meldungen“, am Gerät mit „Meldung:“ davor; die Gruppe erscheint nur mit
    Inhalt, Kennungen `requests:<Platz>` und `requests:tenancy:<Mietverhältnis>`) im Ordner des Mietverhältnisses (Kennungen `ref:<Mietverhältnis>:<Kennung>`, `refOf` aufs Original,
    kein Platz in `slots`); `planArchiveZip` nimmt einen Verweis nur, wenn sein Original nicht im selben Zweig steht.
    **Forderungen** (#1083): Gruppe `claims:tenancy:<Mietverhältnis>` (Art `claims`, „Forderungen“) im Ordner des
    Mietverhältnisses nach „Schäden“ und „Meldungen“, nur mit Forderung; sie trägt `claims` (die `TenantClaimView` des
    Mietverhältnisses, die jüngste zuerst), ist kein Platz, hat keine Einträge und steht nicht im ZIP. `archiveInputOf`
    liefert `claims` über alle Objekte aus `tenantClaimsView` (`archiveClaimsOf`, gemerkt am Bestand, nur Objekte mit
    Kleinreparatur, gespeicherter Forderung oder Zahlung darauf). Test: archiveTree.test.ts, api-forderungen.test.ts.
    `GET /api/archive` liefert seine Angaben über alle Objekte in einem Abruf (`archiveInputOf`, dieselben wie das ZIP);
    die Seite „Unterlagen“ baut daraus den Baum. `POST /api/documents` nimmt `folderId` (Ordner bestimmt Objekt und
    Platz, ein Ordner ganz oben das erste Objekt; unbekannt 404). `PUT /api/documents/:id/place` ohne Ordner mit
    `equipmentId`/`damageId`/`workId` holt ein gebundenes Dokument an seinen Platz zurück.
  - **Beleg wird Dokument** (PR 3, Entwurf 8, 14.5): `POST /api/uploads/:file/as-document` nimmt den Rumpf von
    `POST /api/documents` ohne Datei (ohne Objekt gilt das des Belegs). In einem Vorgang: Datei nach `dokumente/` kopiert,
    Zeile mit Nummer (`insertDocument`), Zeile und Auswertung des Belegs vergessen; danach die alte Datei in den Papierkorb
    (scheitert das, gleicht `reconcileFiles` ab). Ein Beleg an einer Position bleibt Rechnung (409, `invoiceFilesInUse`),
    ein abgelehnter Versuch verbraucht keine Nummer, ein zweiter Aufruf ist 404. Test: api-eingang-dokument.test.ts.
  - **Einträge „von Mietfuchs“** (PR 3, Entwurf 14.2, `fileGenerated` in db/documents.ts): Abrechnung abschließen
    (Objekt und Weg d, `fileGeneratedSettlements` in index.ts) legt je Mieter der Abrechnung im selben Vorgang ein Dokument
    `abrechnung` „Betriebskostenabrechnung <Zeitraum>“ (bis #1081 „Nebenkostenabrechnung“, frühere Einträge behalten es; den Wortlaut beim Nachdruck abgeschlossener Abrechnungen entscheidet `printedLegacyWording` in shared/letter.ts nach der Version des Abschlusses, und `BETRIEBSKOSTEN_SINCE` dort muss zur Nummer des Release passen, das die Umstellung bringt) bzw. „Heizkostenabrechnung …“ an, datiert auf den Versand, sonst heute;
    das Vermerken einer Mieterhöhung als versendet eines der Art `schreiben` („Mieterhöhungsverlangen ab MM/JJJJ“, bei
    Indexmiete „Mieterhöhung (Indexmiete) …“). Ohne Datei, mit Nummer, immer im Steuer-ZIP (als Zeile in `Dokumente.csv`,
    als Datei erst mit PDF), `generated_ref` = Art, Kennung des Schritts, Zeitpunkt, nach `#` das Ziel der Druckansicht
    (`nk=<Zeitraum>`, bei Weg d `heizung=<Anlage>|<Heizperiode>|<Zeitraum, in dem sie endet>`; ältere ohne Zusatz zeigen
    den Zeitraum der Seitenleiste); jeder Schritt hat eine neue Kennung, eine Sperre gegen doppelte Einträge gibt es
    nicht. Vorschau, Druck, Versanddatum nachtragen und Wiederöffnen legen nichts an, ein neuer Abschluss eine neue Fassung. Eine
    Kautionsabrechnung hat keinen solchen Schritt und erzeugt nichts; das Schreiben zur Freigabe der Kaution (#899) legt
    „Als versendet markieren“ als `schreiben` mit Ziel `#kaution` ab (Fenster „Kaution führen“). `GET /api/documents/:id/file` sagt ohne PDF in einem
    Satz, dass die Druckansicht ihn zeigt; `POST /api/documents/:id/attach-pdf` (Formular `file`, nur PDF, nur an einen
    Eintrag ohne Datei, sonst 409; mit `?property=` geprüft wie PUT, die Vorschaltung `RECORD_ROUTES` deckt die Adresse ab) legt die gedruckte Fassung dazu. Test: api-erzeugte-unterlagen.test.ts.
  - **Objekte archivieren** (PR 3, Entwurf 15, shared/archive.ts, [db/archive.ts](../../server/src/db/archive.ts)): `PUT
    /api/properties/:id/archive` (PUT statt PATCH, weil Verlauf und Wächter nur POST, PUT und DELETE kennen) mit
    `archivedOn`, `reason`, `saleContractOn` (nur bei „verkauft“), `archivedOn: null` stellt wieder her und leert alle
    drei; `PUT /api/properties/:id` ändert sie nie. `GET /api/properties/:id/archive-check` (nur lesend): Zeiträume
    ohne versandte Abrechnung, die bis zum Übergang endeten (BGH VIII ZR 168/03; `archivedOn` ist der letzte Tag des
    Veräußerers; vor dem Archivieren `?archivedOn=` aus dem Fenster, sonst heute; aus `upcomingOf`), Kaution je Mietverhältnis mit Bestand (am Übergang laufend: übergeben
    an den Erwerber; vorher beendet, `endedOn`: beide Wege, denn der Veräußerer rechnet nur ab, wenn der Mieter vor der Eintragung auch ausgezogen
    war, BGH VIII ZR 219/06, Leitsatz a, Rn. 8 und 9; Praxistest vor 0.22, vorher fehlte sie; **Grenze**: Auszug heißt hier Mietende, einen getrennten Auszugstag kennt Mietfuchs
    nicht, Durchsicht K1), Belege ohne Position, offene Posten, dazu (Integrationsdurchsicht 0.22, Geld) der Rückstand im Mietkonto zum Stichtag `cut`
    (Übergang, höchstens heute; der Satz nennt ihn und den Übergang; die Abrechnungsreife heute, `maturityAsOf`; gedeckt nur
    durch Zahlungen bis zum Stichtag, `paymentsUntil`, Durchsicht K4) je Mietverhältnis mit seinen offenen Monaten über alle
    Jahre (`rentArrearsUntil`, wie `currentArrearsOf`, Monate aus `rentStatement(...).open`), **nur wenn das Objekt das
    Mietkonto führt** (`recordingStart(...).fromPayment`, eine erfasste Mietzahlung; Hauswart-Verrechnung zählt nicht,
    Durchsicht #802), und bei `passesToAcquirer` (verkauft, übertragen samt Schenkung und Erbe; gespeichert, sonst
    `?reason=` aus dem Fenster) jedes Mietverhältnis, das erst nach dem Übergang beginnt (`tenancy`, mit `tenancyId` für
    „Mietverhältnis öffnen“: gehört zum Erwerber, löschen, kein Auszug), und Ratenvereinbarungen über Mieten nach dem
    Übergang (`installment`). Der Satz zum Rückstand bindet an den Übergang (beim Kauf § 446 Satz 2 mit § 101 Nr. 2 BGB,
    zeitanteilig, sofern der Kaufvertrag nichts anderes regelt; bei einer Übertragung „in der Regel“ nach Vereinbarung) und
    nennt den Eigentumswechsel (Eintragung) getrennt (BGH); bei „selbst genutzt“ und „sonstiges“ ein neutraler Satz ohne
    Fundstelle. Wächter: archive.test.ts („kein Punkt nennt den Übergang als Wechsel“). **Wie die Sollstellung des Veräußerers
    endet** (Entscheidung, geändert mit #1161): mit dem Übergang, ohne Mietende (`rentTransferMonth`, siehe „Verkauftes
    Objekt“ in [mietkonto.md](mietkonto.md)). Bis 0.27 riet die Rückfrage, den Übergang als Auszug einzutragen; Bestände, die
    so geführt sind, bleiben unverändert. **Ein Mietende setzt Mietfuchs nie von selbst**: Es wirkt in Texten wie ein Auszug
    (`creditMovedOut` druckt „Da Ihr Mietverhältnis beendet ist“, die Kautionsaufstellung „Aufstellung zum Auszug“). Die Kaution in „Demnächst fällig“ bleibt auch bei
    einem Ende am oder nach dem Übergang eines verkauften oder übertragenen Objekts stehen, mit Kennzeichen `acquirer`
    (`depositMayPassToAcquirer`) und dem Satz „abrechnen oder dem Erwerber übergeben“ (rechtliche Nachprüfung, M1): Ist
    der Mieter vor der Eintragung des Erwerbers ausgezogen, rechnet der Veräußerer ab (BGH VIII ZR 219/06, Leitsatz a),
    sonst geht sie über und er haftet weiter (§ 566a BGB). Den Tag der Eintragung kennt Mietfuchs nicht, auch nicht, ob ein
    Ende ein Auszug ist; der Übergang ist nicht der Eigentumswechsel, deshalb wird nichts unterdrückt. Ein Hinweis, keine Zahl. Geprüft in
    api-archivieren.test.ts („Verkauft mit laufenden Mietverhältnissen“). **Harte Regel**: Abrechnung, Mietkonto, Steuer und Steuer-ZIP lesen die
    Spalten nie, der Schnappschuss nur über `rentTransferMonth` (archive-invariant.test.ts, 50 Bestände und Wächter am Quelltext); `upcomingDeadlines` lässt `duty`,
    `dutiesMissingDate`, `custom`, `calibration`, `rentStep`, `rentIncrease` nach dem Übergang weg (`endsWithTransfer`,
    auch in der Kalenderdatei), Fristen der Abrechnung, Einwendung, Kaution und Zustimmung bleiben, die Abrechnungsfrist nur für Zeiträume,
    die bis zum Übergang beginnen. Die Gesamtsicht der
    Steuer trägt `archivedOn` an der Zeile. `archivedOn` ist der Übergang von Nutzen und Lasten, nie der Wechsel des
    Vermieters (Grundbuch, § 566 Abs. 1, § 873 Abs. 1 BGB). Register `estg.private-sale-years`,
    `practice.private-sale-margin-months`. Tests: archive.test.ts, api-archivieren.test.ts.
  - **Sicht „Kann weg“** (PR 3, Entwurf 5.1a, Rechtsgrundlagen 5.2, `mayBeDiscardedFrom` in shared/discard.ts):
    `GET /api/archive/discardable` nennt je beendetem Mietverhältnis den Tag nach dem spätesten Fristende, nur wenn er
    erreicht ist: Ende + `bgb.return-claims-months`, 31.12. nach dem letzten Zugang einer Abrechnung und nach der
    Kautionsabrechnung + `bgb.regular-limitation-years`, 31.12. des letzten Jahres mit Einnahmen (frühestens des Auszugs; jede
    Verrechnung aus der Kaution zählt als Einnahme ihres Jahres, BFH IX R 48/96) + `ao.assessment-start-latest-years` +
    `ao.assessment-years`, und ein „Aufbewahren bis“ eines Dokuments im Ordner. Nie mit offenem Posten (Abrechnung oder Rückstand im
    Mietkonto), Kaution mit Stand über 0 oder ohne Buchung als „erhalten“, Dokument mit Sperre, einer berührten Periode mit
    Kosten oder Abschluss ohne Versanddatum oder noch laufend, ohne jede Abrechnung, oder wenn das Mietverhältnis beim
    Übergang eines verkauften oder übertragenen Objekts lief (`passesToAcquirer`; Eigennutzung und Sonstiges nicht). Die
    Oberfläche löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung, nie mit `confirm=1`. Getrennte Heizkostenabrechnungen (Weg d) zählen nicht. Löscht nichts.
    Tests: retention-discard.test.ts, api-kann-weg.test.ts.
  - **ZIP** ([archiveZip.ts](../../server/src/archiveZip.ts)): `GET /api/archive/zip?node=<Knoten>` (Ordner des Baums als Ordner) oder
    `?view=year:JJJJ|kind:<Art>|category:<Kostenart>` (nach Art gegliedert), mit `00 Inhaltsverzeichnis.csv`
    (`inventoryRows`); das Inhaltsverzeichnis als PDF folgt (pdf-lib ist nur im Client installiert).
  - Tests: api-ordner.test.ts, api-unterlagen-zip.test.ts, archiveTree.test.ts, exportNames.test.ts,
    documents-rules.test.ts, unterlagen-migration.test.ts, taxDocuments.test.ts.
- **Vorbelegte Art beim Ablegen** (`documentKindFor`, `withFile` in client/src/documentForm.ts): am Schaden „Foto“, an
  einer Prüfung oder an einer Arbeit „Prüfung“/„Wartung“ „Prüfnachweis“, in der Akte „Mietvertrag“ nur, solange keiner
  abgelegt ist; ein Bild wird „Foto“, solange die Art nicht selbst gewählt ist. Sonst bleibt die Art leer und ist Pflicht;
  „Belege für die Steuer“ folgt der Art (`inTaxZipByDefault`). Vorher stand immer „Mietvertrag“ mit Haken, und ein Foto
  des Schadens landete im Steuer-ZIP unter „Verträge“ (Praxisprüfung).
- **Mehrere Dateien auf einmal** (Praxisrunde B, client/src/documentBatch.ts): Die Route nimmt weiter eine Datei je
  Aufruf; das Fenster schickt je Datei einen Rumpf (`documentBatch`) der Reihe nach, sammelt die Fehler je Datei
  (`batchOutcomeText`) und lässt die gescheiterten ausgewählt. In einer gemischten Auswahl bleiben Bilder „Foto“, die
  gewählte Art gilt den übrigen; der Titel je Datei ist ihr Name. **Datum aus dem Kontext** (`contextDateOf`,
  `dateFromFileName`): Tag der Arbeit, „bemerkt am“ des Schadens, sonst ein eindeutiges Datum im Namen (ISO oder
  JJJJMMTT, nicht nach heute), sonst heute; ein selbst gesetztes Datum bleibt. Suche und Filter der Ablage stehen als
  reine Regel in client/src/documentFilter.ts (die Oberfläche der Seite wird neu besprochen).
- Tests: api-dokumente.test.ts, taxDocuments.test.ts, trash.test.ts, client documentForm.test.ts, documentBatch.test.ts,
  documentFilter.test.ts, components/DocumentDrawer.test.tsx, pages/Dokumente.test.tsx, pages/wartungSchaeden.test.tsx.

## Dienstleister (#901)

- **Verknüpft über den Namen**, nicht über eine Kennung ([shared/contractors.ts](../../shared/contractors.ts)): An Arbeit, Schaden und
  Meldung steht wie bisher freier Text. Wer nichts anlegt, merkt nichts, und ein gelöschter Dienstleister lässt nirgends eine Lücke.
  Dafür zieht ein neuer Name in `works.contractor` und `damages.contractor` mit, im selben Schreibvorgang.
- Gleich ist nur derselbe Name: „Müller GmbH“ und „Fa. Müller“ bleiben zwei Firmen. Raten würde Telefon und Briefe zweier Betriebe mischen.
- **Mögliche Doppeleinträge** (#1277, `contractorSimilarKey`: ohne Rechtsform, Umlaut, Leer- und Satzzeichen) werden nur gezeigt:
  `writeContractorBatch` lehnt sie ohne `despiteSimilar` ab und führt nie zusammen. Der übrige Name muss ganz gleich sein, sonst
  gälten Personen mit gleichem Nachnamen als eine. Bewusst nicht erkannt: „Müller, Hans“ und „Hans Müller“ (die Reihenfolge
  unterscheidet auch Firmen) und Zusätze wie „Niederlassung Dresden“ (das kann ein eigener Betrieb sein).
- **Ergänzt wird nur ein leeres Feld** (`fill` im Stapel, sonst 409), ein Stapel ist eine Transaktion und ein Schritt im Verlauf.
- **Die Anschrift aus Rechnungen wird nicht gespeichert, nur vorgeschlagen** (#1277, `contractorInvoices.ts`): Der Beleg ist die
  Quelle und liegt noch da, so gilt für alte und neue Rechnungen dasselbe, ohne neues Feld. XML liest der Server, das XML in
  einem PDF der Browser (`useInvoiceAddresses`), höchstens die fünf jüngsten je Name.
- **Der Rechnungssteller der Kosten zieht nicht mit** und wird nicht verknüpft: An ihm hängt die Prüfung auf doppelte Rechnungen.
- **Für den ganzen Bestand**, nicht je Objekt: Derselbe Installateur kommt in jedes Haus.
- `damages.contractor` hat keine Bedingung in der Datenbank, sonst müsste die Tabelle neu gebaut werden; die Länge prüft damages.ts.
