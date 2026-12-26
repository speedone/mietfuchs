# Oberfläche: Hinweise, Leerzustände, Druck, Lexikon, Anleitungen

Hintergrund und Entscheidungen zu `client/`. Verbindliche Regeln stehen in `client/CLAUDE.md` und `.claude/rules/`.

## Hinweise, Leerzustände, Druck

- **Jeder Hinweis über den Baustein `Notice`** ([Notice.tsx](../../client/src/components/Notice.tsx)): Stufe als
  Zeichen und Wort, Titel, Text, „Hier beheben →“; unter „Mehr dazu“ (eingeklappt, im Druck offen)
  **nur Begründungen aus Fundstellen** (Ausnahme: der Satz des Servers zu einem gespeicherten, nicht ausgewerteten
  Beleg, [KeptReceipt.tsx](../../client/src/components/KeptReceipt.tsx), #487; der Grund steht offen davor). **Hinweise der Berechnung
  kommen gegliedert** (#1014): `finding` (Befund), `todo` (zu tun) und `reason` (Begründung mit Fundstellen) neben dem
  ungekürzten `text`; gezeigt werden Befund und „zu tun“, eingeklappt nur `reason` ([noticeParts.ts](../../client/src/noticeParts.ts)).
  Ebenso gegliedert: Umsatzsteuer aus invoice.ts und die Hinweise, die die Seite Abrechnung selbst baut
  ([pageNotices.ts](../../client/src/pageNotices.ts): Texte mit `m: TextMarks`, `pageNotice` prüft unter vitest mit dem Wächter des
  Servers und wirft). Wo nichts eingeklappt wird (Rückfrage beim Abschließen, „Rechnung noch nicht ausgestellt“), zeigt
  `OpenNotice` die Teile je als Absatz, ganz offen.
  Ohne `finding` (eingefrorene Abrechnungen vor #1014, Hinweise anderer Quellen) wird der Text wie bisher in Sätze zerlegt
  ([shared/noticeText.ts](../../shared/noticeText.ts)), **sichtbar bleibt grundsätzlich alles**. Eingeklappt wird dann nur
  ein Satz, der nach Abzug seiner Fundstellen weder Prozent, Betrag, Datum, Kürzung, Aufforderung
  noch Folge trägt (`isCitationSentence`); ein `error` steht ganz offen. Die Gliederung entsteht am Server aus Marken
  im Text (server/src/CLAUDE.md, „Hinweise und Rechtsregister“). Geprüft gegen echte Texte
  je Code (`src/testing/noticeSamples.json`, neu erzeugen, wenn calc.ts Texte ändert). Kein Feld
  `action` am Server. Seitentexte nehmen `NoticeBox` oder `TextNotice`; Stufenklasse und -wort nur
  im Baustein (S26). Auch Ladefehler und Befunde einer Vorschau stehen als `NoticeBox level="error"`;
  freie Kästen gibt es nur noch an sechs Stellen mit Grund (Zeilen, die je nach Ergebnis rot oder grau
  stehen, die Region „Neues Objekt“, der Statustext unter „Bezahlt am“). Ein Erfolg ist kein Hinweis,
  sondern `div.ok` mit `role="status"`. Ein Rückverweis am Satzanfang oder mitten im Satz („deshalb“,
  „daher“, „folglich“ …) holt die eingeklappte Begründung davor wieder hervor.
- **Seite Abrechnung in drei Zonen** ([pages/Abrechnung.tsx](../../client/src/pages/Abrechnung.tsx), Logik in
  [settlementOverview.ts](../../client/src/settlementOverview.ts)): eine Kopfzeile (Stand und Frist, der eine Primärknopf des Zustands,
  „🖨 Drucken / PDF“, „Mehr“/„Weniger“ als Ausklapper (`DisclosureButton`) mit Anschreiben, Briefpapier und Export; einen Menü-Baustein gibt es nicht,
  Popover nur über `usePopover`, S12), „Zu prüfen“ (`checkList`: Fehler, Warnungen und Hinweise mit Betrag, Kürzung oder
  Aufforderung offen als `CalcNotice`, eingeklappt nur „Mehr dazu“, „Hier beheben →“ ohne Aufklappen; kein Einzelbetrag im
  Kopf, denn der erste Betrag eines Texts ist oft nur der Anteil des ersten Mieters. Nur stille Hinweise (`isQuietHint`,
  erkannt am fehlenden `todo` und an `PROTECTED` aus shared/noticeText.ts, ohne Gliederung wie bisher mit `isAction`) stehen zusammen in `NoticeGroup`. Dazu die Prüfungen der Seite
  selbst, Anschrift, Länge und fehlender Absender (`senderMissing`: bis zum Versand, nicht mit Briefpapier oder eigener
  Unterschrift; offen „Hier beheben →“ in die Einstellungen, abgeschlossen „wieder öffnen“, auch in der Vorschau) und
  fehlende Bankverbindung (`ibanMissing` in letterView.ts, `page.iban`: nur bei einem Mieter mit Nachzahlung, dessen Satz
  im Anschreiben zur Überweisung auffordert („überweisen Sie“ ohne Verneinung im selben Satz) und kein Konto nennt, geprüft
  am Anschreiben, abgeschlossen also eingefroren; bis zum Versand, nicht mit Briefpapier, Wege wie beim Absender; im
  Zweifel kein Hinweis; **nicht im Cockpit**, das kennt das Briefpapier nicht), als
  Hinweise derselben Gestalt, `pageChecks`. **Seit #765 stehen in „Zu prüfen“ nur Fehler, Warnungen und die Abweichung**;
  die Hinweise (Stufe Hinweis und Auskunft, auch die stillen in ihrer Sammelzeile) stehen nach Kennzahlen, Tabelle je
  Mieter und der Karte zu § 560 in der Karte „Hinweise“ (`checkZones` in settlementOverview.ts), in derselben Gestalt wie
  vorher (`CalcNotice`, ganzer Text; kürzer werden die Texte an der Quelle, nicht durch erratenes Zuklappen). Gibt es
  oben nichts, trägt „Hinweise“ das Sprungziel `checks`; sonst `hints` (`HINTS_TARGET`), wohin Cockpit und Heizkosten springen, wenn sie nur Hinweise
  meinen (`TodoStep.hints`). **Ein Hinweis, eine Stelle im Cockpit** (#316, K3): `vat.staffel-convert` eines
  Mietverhältnisses, das die eigene Zeile `STAFFEL_CONVERT_CHECK` nennt, fällt aus „Hinweise der Berechnung“ heraus
  (`withoutCovered` in cockpitChecklist.ts, nach Mietverhältnis, nie nach Text); die Zeile trägt den Weg („Beträge
  umstellen“) und färbt wie der Hinweis vorher. `vat.on-top-unknown` steht daneben, wenn beide Fälle im Zeitraum vorkommen. **Gleiche Hinweise mehrerer Mieter stehen
  in einem Kasten** (`groupNotices` in [noticeGroups.ts](../../client/src/noticeGroups.ts), `CalcNoticeGroup`): nur bei gleichem
  Code, Stufe, Titel und Bezug auf ein Mietverhältnis der Abrechnung, wenn der Text nach Abzug von Name, Wohnung und
  Zahlen gleich ist; Sätze, die bei allen wörtlich gleich sind und nichts aus `PROTECTED` tragen, stehen einmal, jeder
  andere Satz wörtlich beim Mieter mit „Hier beheben →“ (Name `sr-only` im Knopf, Titel als Beschreibung), also jeder
  Betrag; sonst bleibt der Hinweis einzeln. Den Zeitraum nennt die Zeile nur bei gleichem Namen und gleicher Wohnung. Hat die Abrechnung Fehler, sagt es auch die
  Vorschau, mit „Zurück zu „Zu prüfen““), die Übersicht (Kennzahlen,
  Tabelle je Mieter `tenantRows` mit den Mietverhältnissen ohne Abrechnung, `stacked`; offen steht beim Ergebnis, welche
  Vorauszahlung der Brief ab wann ankündigt (`announcedAdjustment`, nur wenn der Baustein gedruckt wird) oder dass er
  nichts ankündigt, weil der gewählte Betrag schon gilt (`alreadyAppliesNote`), darunter der Weg,
  es zu ändern (`ADJUSTMENT_NOTE`), und der Satz, dass das Soll angesetzt ist (`prepaymentBasisNote`: offen, solange eine
  Vorauszahlung nicht von Hand angepasst ist); die Karte zu § 560 bleibt eine
  eigene Karte darunter, als Spalte wäre sie zu eng) und „Kontrolle“ (Kontrollansicht, Vermieteranteil, Rechtsstand je als
  `<details>`). „Ansehen“ öffnet die **Vorschau eines Mieters** über die ganze Breite (Zustand `previewId`, kein Router):
  Fokus auf ihre Überschrift, beim Zurück auf „Ansehen“; Blättern mit `neighbors`; ein Schalter „Rechenweg zeigen“
  (`CalcSteps` mit `open`, ohne Knopf je Zeile). **Die Mieterabrechnungen stehen immer alle im Dokument**, wie vorher, und
  sind am Bildschirm außer der Vorschau ausgeblendet (`statement-hidden`, nur `@media screen` in letter.css); deshalb
  druckt die Seite genau wie vorher, alle mit `.card.statement ~ .card.statement` oder einer mit `print-one`. Gedruckt wird
  über das Fenster „Drucken“ ([PrintDrawer.tsx](../../client/src/components/PrintDrawer.tsx)): „Was
  drucken?“ (alle Mieter ohne Seitenzahl, einer mit), die vier Häkchen wie vorher (Anschreiben nur für diesen Druck, die
  drei übrigen ein Entwurf der Einstellungen mit eigenem „Speichern“), die Prüfungen der Seite für die gewählten Mieter;
  „Abbrechen“ stellt die Häkchen von vorher her; nach „Speichern“ im Fenster gilt der gespeicherte Stand als der von
  vorher (Fenster über `key` neu eingehängt), „Abbrechen“ fragt dann nicht. Erst danach fragen die Rückfragen vor dem Druck (Fehler, Monat der
  Anpassung); „Nicht drucken“ lässt das Fenster offen. **Im Programmfenster** (#967, [pdfExport.ts](../../client/src/pdfExport.ts),
  nur mit `pdfBridge()`, seit #1017 auch für die getrennte Heizkostenabrechnung) dazu „Alle als PDF speichern …“ und bei einem gewählten
  Mieter „Als PDF speichern …“ (je Mieter eine Datei, `pdfFileName`; Ablauf `runPdfExport`, Fortschritt als `status`
  und „Speichern abbrechen“; dieselben Rückfragen wie vor dem Druck; Fenster und Regeln: scripts/CLAUDE.md,
  Programmfenster). Bleibt nach dem Druck ein Entwurf der Häkchen, steht er mit
  „Speichern“ in der Kopfzeile. Nachweis, dass sich der Druck nicht ändert: PDFs des Beispielbestands (alle, einer, ohne
  Anschreiben, mit Anlagen) vorher und nachher, Seitenzahl, Text und Lage jedes Textstücks gleich. Ein Wächter in printCss.test.ts
  verlangt `.statement-hidden` nur in `@media screen`.
- **Ergebnis je Mieter** (#773, Bericht [TenantOverviewReport.tsx](../../client/src/components/TenantOverviewReport.tsx) der Seite
  „Berichte“ seit #1128, Tabelle [TenantOverviewTable.tsx](../../client/src/components/TenantOverviewTable.tsx),
  Texte einer Zeile in [tenantOverviewView.ts](../../client/src/tenantOverviewView.ts), Filter, Gruppen, Summen und Blatt in
  [tenantResultsView.ts](../../client/src/tenantResultsView.ts)): Der Knopf „Ergebnis je Mieter ansehen“ an der Karte
  „Abrechnungen je Mieter“ führt in den Bericht (`berichte:tenantResults`), „Ergebnis aller Objekte ansehen“ unter „Mehr“
  und im Leerzustand (ab zwei nicht archivierten Objekten) in `tenantResultsAll` (derselbe Bericht mit „Alle Objekte“).
  Der Bericht lädt `GET /api/settlement-overview` (Server: server/src/CLAUDE.md): ohne Wahl den Zeitraum der Seitenleiste
  (`scope=property`), sonst einmal `scope=all&year=` und wählt daraus. Beginnen in einem Jahr zwei Zeiträume (Umstellung), nennt
  er den nicht gezeigten. Er rechnet nichts und nennt das Ergebnis über `resultText`. Betriebskosten- und Heizkostenzeilen stehen
  getrennt und mit eigener Summe, ein Fehler am Objekt als Satz im Teil, ein Objekt ohne Zeitraum mit Namen statt mit 0. Leiste,
  Blatt und Datei: oberflaeche-navigation.md, „Gemeinsame Leiste“. Druckbreite: Fälle `ergebnis-je-mieter`
  in scripts/print-width-views.mjs.
- **Belegung der Einheiten** (#886, Bericht [OccupancyReport.tsx](../../client/src/components/OccupancyReport.tsx) der Seite
  „Berichte“ seit #1128, Logik in [occupancy.ts](../../client/src/occupancy.ts)): „Belegung ansehen“ und „Müllmeldung ansehen“ stehen
  sekundär oben rechts im Reiter „Wohnungen“ der Stammdaten, hinter „+ Wohnung anlegen“ (`UnitReportButtons`), und
  führen in die Berichte. Objekte, Filter, Gruppen, Blatt und Datei kommen aus der gemeinsamen Leiste der Berichte (#1144,
  [occupancyView.ts](../../client/src/occupancyView.ts); siehe oberflaeche-navigation.md). Der Bericht lädt `/api/units` und
  `/api/tenancies` je Objekt (kein eigener Endpunkt). Passt eine Wohnung nicht zum Filter, aber eines ihrer Zimmer, steht sie
  als Rahmen da und zählt nicht (`frame`).
  Regeln in occupancy.ts: ein Mietverhältnis heute geht vor der Nutzung, sonst `usageAt` (selbst genutzt) oder frei seit
  dem Tag nach dem letzten Ende; ein künftiges zählt als heute frei („vermietet ab …“); ein Stellplatz am Mietverhältnis
  (#829) steht ohne Zuordnung bei der Wohnung; Zimmer unter der Wohnung, deren Zeile „n von m Zimmern
  belegt“ nennt (weitere Regeln, Durchsicht S2 bis S6, im Kopf von occupancy.ts). Mieter je Einheit über `DisclosureButton`
  (`describedBy` auf den Namen der Einheit), Kaltmiete heute, am Ende bzw. zu Beginn. Ein Objekt, das sich nicht laden
  lässt, steht mit seinem Satz da, die übrigen bleiben.
  **Stellplätze am Mietverhältnis als Zeile** (#1276, [occupancyParking.ts](../../client/src/occupancyParking.ts)): nur mit
  `usage:stellplatz`, und nur, wenn die Einheit des Mietverhältnisses nicht selbst dasteht; so steht jeder genau einmal auf Seite,
  Blatt und Datei, und die Spalte `Stellplatzmiete (EUR)` lässt sich summieren. Sie sind keine Einheit (`parking` neben
  `counts`), nie frei. Mit `parkingUnitId` (#1313, `withParkingUse` in shared/parking.ts) steht stattdessen seine Einheit als vermietet da und trägt
  die Miete (`asParking`), ohne Zeile des Postens; ist die Einheit weggefiltert, nennt sie die Wohnung (`linkedParking`). Ohne Zuordnung ergeben gleiche Namen im selben Objekt nur einen
  Hinweis (`withSameNames`), nie einen anderen Stand. Beginn und Miete sagen `parkingStart` und `parkingRentIn` für beide Zeilen;
  was erst beginnt, zählt getrennt und steht unter „Später vermietet“. Einheiten ohne Art und ohne Fläche zählen weiter als
  Wohnung und stehen beim Filter als Hinweis über der Liste und auf dem Blatt (`withoutKind`), geraten wird nicht. Die Umsatzsteuer kommt aus `conversionContext` und `vatOfRate`, die Einstellungen
  lädt der Bericht dafür nur bei einer Steuerstaffel.
  **Eine Regel mit dem Leerstand** (#1108): Belegung am Tag (`runningOn`, `ownUseOn`, `flatStateOn`, `unitTree`) und
  `rentIn` stehen in shared/occupancy.ts; occupancy.ts liest sie, server/src/vacancy.ts zählt damit je Tag. Wer die Regel
  ändert, ändert beide. Ein Zimmer ohne eigenes Mietverhältnis ist mit seiner Wohnung belegt, wenn sie als Ganze vermietet
  (`withFlat`, „mit der Wohnung vermietet“) oder selbst genutzt ist (`roomStateOn`).
- **„Leerstand und Mietausfall“** (#1108, Seite „Berichte“, `vacancy`, Gruppe `belegung`, ab einer Wohnung;
  [VacancyReport.tsx](../../client/src/components/VacancyReport.tsx), Texte in [vacancyView.ts](../../client/src/vacancyView.ts), Typen in
  shared/vacancy.ts; Filter, Gruppen, Summen und Blatt in [vacancyReportView.ts](../../client/src/vacancyReportView.ts)): lädt
  `GET /api/vacancy/{Jahr}?property=` je gewähltem Objekt (Vorgabe das gewählte Kalenderjahr, liegt es in der Zukunft das Vorjahr).
  Tabelle je Einheit (Zimmer eingerückt unter ihrer Wohnung) mit freien Tagen und Monaten, Zeiträumen, angesetzter
  Kaltmiete (Leerstandsmiete aus „Wohnung bearbeiten“, #1199, oder zuletzt vereinbarte) und der Schätzung, dazu der Rückstand laut Mietkonto des Jahres (Stand heute) je Mietverhältnis; eine Inklusivmiete
  als Grundlage heißt so. Über mehrere Objekte „Summe je Objekt“ ohne Summe der Tage (Zimmer und Wohnung zählten doppelt). Ein
  Rückstand, den das Mietkonto nicht rechnen kann oder den ein anderes Programm führt (#1119), steht als Wort da, nie als 0.
  Rechnet nichts neu. Fall `leerstand` in scripts/print-width-views.mjs.
- **Mieterhöhungen im Überblick** (#1067, [RentIncreaseOverviewDrawer.tsx](../../client/src/components/RentIncreaseOverviewDrawer.tsx), Texte
  und Filter in [rentIncreaseOverview.ts](../../client/src/rentIncreaseOverview.ts)): sekundär oben rechts im Reiter „Mietverhältnisse“
  (nur mit Mietverhältnis), Seitenfenster 1180 px mit Tabelle aus #1051 (`useTableView` `mieterhoehungen`; „Stand“ nach dem Mieter, ohne Ergebnis der Grund über drei Spalten nach `hasResult`/`whyText`, #1098; Umfang
  „Objekte“ ab zwei Objekten). Rechnet nichts: `GET /api/rent-increase-overview` (Server: server/src/CLAUDE.md,
  Mieterhöhung). „Vergleichsmiete je m² für die Übersicht“ hält Stammdaten (nicht gemerkt, gilt bis zum Neuladen),
  „Nur ab … € Mehrbetrag im Monat“ ist Ansicht, gemerkt (`MINIMUM_STORAGE_KEY`), Vorgabe leer. „Mieterhöhung“ je Zeile
  schließt die Übersicht und öffnet das Fenster; beim Schließen des Fensters kommt die Übersicht zurück (`overviewReturn`,
  auch über „Hier beheben“), neu geladen. Eine Zeile eines anderen Objekts wechselt das Objekt (`useSwitchTo`) und springt
  mit `{ kind: 'rentIncrease' }`.
- **Mieterhöhung für mehrere Wohnungen** (#1044, [RentIncreaseGroupDrawer.tsx](../../client/src/components/RentIncreaseGroupDrawer.tsx),
  Zustand und Rümpfe in [rentIncreaseGroupForm.ts](../../client/src/rentIncreaseGroupForm.ts)): Kästchen in der ersten Zelle der
  Übersicht ab zwei wählbaren Zeilen (`groupSelectable` nennt den Grund am gesperrten), `SelectAllRow` und „Gruppe bilden
  (N)“ (`groupSelectionProblem`); der Grund eines gesperrten Kästchens steht auch sichtbar in der Spalte „Stand“.
  Stammdaten hält die Gruppe (`group` samt `created`), Schließen führt zurück in die Übersicht, „Öffnen“ nach dem Anlegen in
  das Fenster „Mieterhöhung“ und dessen Schließen zurück zur Liste (`away`; ein anderes Objekt über `openFromOverview`). Gelesen wird mit `rentIncreaseRequest` und
  `rentLetterInput` wie im Fenster; Meldungen je Mitglied `members.N.…`, je Objekt `properties.ID.…`. Gerechnet wird nach
  einer Pause auf dem Server (`groupPlanBody`, ohne das Schreiben); „Ergebnis je Wohnung“ aus `groupResults` mit dem
  Mindestbetrag der Übersicht (darunter vorgegeben aus, einschaltbar; „Nicht möglich“, „Angaben fehlen“ und „Verlangen
  offen“ gesperrt). Je Zeile die Warnungen des Fensters (`groupMemberWarnings`, `rentLetterWarnings`). Angelegt wird erst
  mit der Rechnung zu den jetzigen Eingaben (`answered`); der gesperrte Knopf nennt seinen Grund. Was nicht angehakt ist,
  hält mit seinen Eingaben nichts auf. Unter „Merkmale“ je Zeile die Ausstattung der Wohnung (#1052,
  `RentEquipmentSection` wie im Fenster, `equipmentIds` je Mitglied, Voreinstellung keine). **#1075**: je Zeile „Verlangte
  Miete €“ (Text `requested`, gelesen von `rentIncreaseRequest` wie im Fenster, Hinweis mit `maxCents` der Rechnung;
  sichtbar ab bekanntem Höchstbetrag oder mit Eingabe; eine Eingabe hakt auch „Unter …“ vor; sperrt die Rechnung die
  eingetragene Miete, hält `requestedProblems` das Anlegen mit ihrem Satz auf, statt die Zeile still herauszunehmen).
  Meldungen einer Zeile nennen den Mieter. Nach dem Anlegen „Alle N Schreiben drucken“ (`CreatedList` im selben Drawer): lädt je Mietverhältnis
  `GET …/rent-increases` neu (`groupPrintable`, ein gelöschter Entwurf fehlt und wird genannt), fragt vor zu frühen
  Entwürfen (`groupPrintQuestion`, `notYetNote`) und druckt `RentIncreaseGroupPrint` (RentIncreaseLetter.tsx): ein
  Blatt, je Schreiben `rent-increase-print-item` ab neuer Seite (letter.css), Dateiname `groupPrintTitle`, ohne
  Seitenzahl (der Zähler liefe über alle). Logo und Briefpapier je Objekt lädt `LetterDesignLoader` beim Öffnen der
  Liste (gedruckt wird erst, wenn jedes `ready` ist; `useLetterDesign` gilt erst nach der Antwort zu `/api/letter-design`
  als bereit, vorher druckten alle Briefe sonst ohne Briefpapier); Briefpapier nur, wenn alle Objekte dasselbe haben (`groupPrintDesigns`, sonst `MIXED_PAPER_NOTE`, das Logo
  bleibt), dazu `PAPER_BROWSER_NOTE` und `logoPrintNote` wie im Fenster. Ein Dokument ist auch das PDF aus dem
  Druckdialog. Im Programmfenster (#1017) speichert „Alle N als PDF speichern …“ je Mieter eine Datei: `RentIncreaseGroupPrint`
  zeigt mit `pdf` nur das Schreiben der Datei, mit Seitenzahl und dem Briefpapier seines Objekts (`MIXED_PAPER_PDF_NOTE`).
- **Müllmeldung** (#964, Bericht [WasteReport.tsx](../../client/src/components/WasteReport.tsx) der Seite „Berichte“ seit #1128, Texte in
  [wasteReportView.ts](../../client/src/wasteReportView.ts)): „Müllmeldung ansehen“ neben der Belegung im Reiter „Wohnungen“ führt
  hinein. Der Bericht lädt `GET /api/waste-report` je gewähltem Objekt (Jahr in der gemeinsamen Leiste, Vorgabe Vorjahr;
  „Gezählt am“ aus `wasteDayOptions`, 1 bis 31, und das Häkchen für selbst genutzte Wohnungen darunter, denn sie sind Angaben und
  keine Filter), rechnet nichts. Es gibt keinen Filter auf Einheiten (weggelassene Wohnungen wären eine falsche Meldung) und keine Summe über
  mehrere Objekte (jedes ist eine eigene Meldung). Blatt über `wastePrint`; Monatsspalten tragen `wraps`, weil Zellen auch Worte
  enthalten. Über mehrere Objekte beginnt jedes auf einer neuen Seite mit seinem Namen im Tabellenkopf (`ownPage`). Was vor dem Melden zu prüfen ist (Überschneidung,
  Personenzahl fehlt, Einzugsdatum fehlt), nennt `wasteIssues` über der Tabelle und im Blatt; was ohne gewählte Art als Garage fehlt, nennt `wasteOmitted` grau darunter (#1204). Nur Summen (`WASTE_SUMS_CHOICE`, #1392): Blatt und Datei gehen an den Entsorger
  und nennen keine Einheit, deshalb steht dort statt `wasteIssues` das neutrale `wasteSumIssues` je Eingang (sonst läse sich eine fehlende Personenzahl als leer),
  `wasteOmitted` fehlt; am Bildschirm bleiben beide. Unter den Knöpfen führt „Hinweise ansehen“ zu `wasteIssues`. Druckbreite: Fälle
  `muellmeldung` in scripts/print-width-views.mjs. Das Feld „Anschrift des
  Eingangs“ im Formular der Wohnung (`UNIT_ADDRESS_HINT`, unitForm.ts) speist Gruppen und Briefanschrift; die Prüfung der
  Anschrift vor dem Versand (`addressCheck`/`addressFindings` in landlord.ts) vergleicht mit `premisesOf`. Ein Zimmer
  nimmt die Anschrift seiner Wohnung über `entranceOf` (shared/landlord.ts); die Briefe des Clients bekommen dafür
  `units` mit, der Platzhalter des Felds zeigt sie (`unitAddressPlaceholder`).
- **Notiz zum Lesen** (#886, [NoteReader.tsx](../../client/src/components/NoteReader.tsx)): Seitenfenster ohne Formular mit
  „Bearbeiten“ in `actions`, das in das Formular des Aufrufers führt; „Notiz lesen“ an Notizen der Unterlagen und in der
  Zeile eines Mietverhältnisses mit Notiz (Stammdaten). Die Akte zeigt die Notiz offen mit „✎ Bearbeiten“. Beide Wege
  ins Formular setzen `noteJump` (wie `rentJumpField`): „Weitere Angaben …“ offen, Fokus im Notizfeld, nur für dieses Öffnen.
- **Übersicht der Kautionen** (#886, [DepositOverview.tsx](../../client/src/components/DepositOverview.tsx), Logik in
  [depositOverview.ts](../../client/src/depositOverview.ts)): seit #991 Schritt 4 der Reiter „Kautionen“ des Mietkontos (vorher ein Seitenfenster aus den Stammdaten). Ab zwei nicht archivierten Objekten wählt das Feld „Objekte“ „Alle Objekte“; dort stehen archivierte mit „(archiviert)“, solange Kautionsgeld liegt oder etwas zu tun ist, und die Kontextzeile nennt kein Objekt (die Wahl hält MietkontoReiter.tsx). Der Reiter lädt `/api/units`, `/api/tenancies` und `/api/deposit-entries` je Objekt (`useLoad`/`LoadGate`,
  kein eigener Endpunkt). „Kaution führen“ je Zeile öffnet das Fenster „Kaution“ (`DepositDrawer`) im Reiter, mit den
  Daten der Zeile und ihrem Objekt (bucht auch unter „Alle Objekte“ ohne Objektwechsel); nach jeder Änderung lädt der
  Reiter neu und die App ihren Bestand (`onStockChanged`, das Fenster ändert auch das Mietverhältnis). Vorher sprang der
  Knopf in die Stammdaten (#991, Bedienbarkeit). Laufende und künftige Mietverhältnisse ohne Kaution, Form und Buchung stehen
  nicht in der Tabelle, aber darunter unter „Ohne eingetragene Kaution:“ mit demselben Knopf (`withoutDeposit`). **Keine zweite Regel**: Stand und Beträge aus `depositState`, Marke aus `depositStatusLabel`,
  Einbehalt und Auszahlung aus `depositSettlement`, „abrechnen“ aus `depositsAfterMoveOut` (wie „Demnächst fällig“), bei
  `depositMayPassToAcquirer` „abrechnen oder dem Erwerber übergeben“ mit `DEPOSIT_ACQUIRER_TEXT` (upcomingView.ts, auch
  im Cockpit), bei bleibendem Mieter eines verkauften oder übertragenen Objekts „noch dem Erwerber zu übergeben“ (`handOver`, #1145, zählt nicht in `unsettled`; #1169 auch, wenn sie nur laut Stammdaten erhalten ist), bei gebuchter Übergabe ohne Verkauf „Übergabe prüfen“ (`checkHandOver`). In der Zeile steht nur die Marke, der lange Satz dazu einmal unter Tabelle, Blatt und Bericht (`depositFootnotes`), „mehr als vereinbart“ mit `DEPOSIT_OVER_TEXT` (depositForm.ts, auch im Fenster „Kaution“). Ohne Buchung
  keine Beträge; Summe und Satz sagen „laut den Kautionsbuchungen“, Kautionen ohne Buchung mit Stand „erhalten“ oder
  „teilweise erhalten“ nennt ein eigener Satz, ausgezogene davon tragen „prüfen“ mit dem Weg („Kautionsstatus“ auf
  „zurückgezahlt“) und stehen hinter „abrechnen“. Abflüsse ohne Vorzeichen (der Spaltenkopf sagt die Richtung), die
  Buchungen je Mieter als `tr.row-notices`. Ein Test vergleicht die Zeile mit dem Satz im Fenster „Kaution“. Raten haben im
  Modell keine Fälligkeit und die Rückgabe keine feste Frist; die Übersicht nennt „noch nicht eingegangen“ und
  `DEPOSIT_DEADLINE_TEXT`.
- **Druckbreite** (#647): Nichts im Druck darf breiter werden als die Seite, sonst verkleinert der Browser den ganzen
  Druck samt Anschreiben (scripts/print-width-check.mjs prüft es bei jedem PR). In `@media print` ([letter.css](../../client/src/letter.css)) bricht
  Fließtext notfalls überall um (`overflow-wrap: anywhere` an `body`), **Datentabellen nicht**: Dort senkte `anywhere` die
  Mindestbreite jeder Zelle, Chromium verteilte die Spalten neu und trennte normale Wörter mitten im Wort, auch feste
  Spaltenbreiten passten nur knapp (nachgemessen). In Tabellen brechen deshalb Spaltenköpfe und Notizen unter Beträgen
  um (Beträge selbst nicht), und Text aus Daten in Zellen geht durch `softBreak` ([softBreak.ts](../../client/src/softBreak.ts)), das nur
  in Wörter über 40 Zeichen unsichtbare Umbruchstellen setzt. Steht in einer Zelle `num` Text neben dem Betrag (Steuer,
  „… in Folgejahre“), trägt sie `wraps`. Tabellen mit vielen Spalten (CO₂-Blatt, Werbungskosten der Steuer) tragen
  `print-compact`: im Druck schmaler Innenabstand und 9 pt an den Zellen selbst (`th`/`td` haben eine eigene Schriftgröße).
  Die Tabellen der Aufstellung haben im Druck 2,5 mm Innenabstand: Die CI läuft unter Linux mit den Breiten von Arial
  (Liberation Sans), dort war die Kostentabelle einer ETW mit 12 px 4 px zu breit. Eine neue Druckspalte mit Text aus Eingaben bekommt
  `softBreak`, eine neue Druckansicht einen Fall in scripts/print-width-views.mjs; eine Überschrift, die nicht umbrechen
  darf, gibt es im Druck nicht. **Notbremse** ([printFit.ts](../../client/src/printFit.ts), beim Start in main.tsx): Bei `beforeprint`
  stellt sie das Drucklayout nach (jede Regel `@media` wie im Druck, Breiten gegen den Satzspiegel aus `@page`, das
  Dokument so breit wie er), misst und gibt nur dem, was hinausragt, die Klasse `print-fit` (zuerst Datentabellen: feste
  Spalten, Umbruch überall). Danach ist es zu spät: Chromium legt den Faktor im ersten Drucklayout fest (nachgemessen).
  Im Normalfall markiert sie nichts, das prüft print-width-check.mjs in jedem Fall; sie ersetzt keine Vorbeugung.
- **Nicht gedruckt** wird, was nicht zur Abrechnung gehört: Hinweise der Datenbank (Database.tsx), Hinweis im leeren
  Objekt, Mitteilungen, Kopf und Leiste am Handy tragen `no-print`.
- **Fehler vor dem Druck**: Hat eine offene Abrechnung Fehler der Stufe `error`, fragt die Seite vor
  dem Drucken ([despiteErrors.ts](../../client/src/despiteErrors.ts)), und jede Mieterabrechnung trägt im Druck
  „Entwurf, nicht versenden“ (`print-only`, auch bei Strg+P). Eine abgeschlossene nie. Die erste
  Rückfrage zum Abschließen zu denselben Fehlern gilt dann als beantwortet (`sameErrors`). **Steuersperre** (#316,
  `CLOSE_BLOCKS` in shared/notices.ts): Dann bietet die Rückfrage zum Abschließen kein „Trotzdem abschließen“, sondern
  „Zur ersten Angabe“ (`blocked`), denn der Server lehnt den Abschluss auch mit Bestätigung ab.
  **Nicht verteilte Kosten** (#760, [undistributed.ts](../../client/src/undistributed.ts)): Welche Position ein Fehler aus der
  Verteilung nimmt, mit Betrag (samt Übertrag aus dem Vorrat) und den Mietverhältnissen, die sie beteiligt hätte, sagt die
  Berechnung (`Settlement.undistributed`, calc.ts; Durchsicht A6: vorher zählte jeder Teil `noBasis`, sobald irgendein
  Fehler bestand). Dann nennen beide Rückfragen den Betrag und die Positionen, und solange die Abrechnung offen ist,
  entfallen **beim betroffenen Mieter** im Anschreiben und unter der Tabelle Ergebnis und Anpassung
  (`letterParagraphs`/`statementParagraphs` mit dem festen Absatz `provisional`, kein Baustein: LETTER_BLOCKS steht in der
  Datenbank), der Ergebniskasten sagt „vorläufig“, die letzte Zeile der Aufstellung `balanceLabel` ohne Betrag, die
  Tabelle je Mieter, die Mieterkarten des Cockpits und des Vergleichs zum Vorjahr „unvollständig“ (`tenantResult`), und „Brief
  kündigt an“ schweigt (`announcedAdjustment`).
  Abgeschlossen gilt das nicht (der Vermieter hat bestätigt, und was zugestellt wurde, druckt wie zugestellt); die
  Rückfrage zum Abschließen sagt deshalb, dass das Anschreiben danach das Ergebnis ohne diese Kosten nennt.
  **Abrechnungsfrist dazu** (#762, `undistributedDeadlineSentence`/`undistributedDeadlineNotice`): Beide Rückfragen und der
  Hinweis der Seite `page.undistributed-deadline` (Warnung, einmal je Abrechnung, nur offen) nennen das Fristende
  (`Settlement.deadline`) mit § 556 Abs. 3 Satz 2 und 3 BGB, VIII ZR 190/06 Rn. 13 und VIII ZR 220/05 Rn. 19; bewusst
  nicht, ob fehlende eigene Angaben „zu vertreten“ sind, und nichts dazu, ob ein Schreiben ohne Ergebnis als Abrechnung gilt.
- **Umzug ins Programmfenster** (#517, [pages/Umzug.tsx](../../client/src/pages/Umzug.tsx), Logik in [relocation.ts](../../client/src/relocation.ts)):
  Nur mit der Brücke des Fensters (`inWindow`, auch aus dem Store) fragt App.tsx einmal `GET /api/relocation`; bis zur
  Antwort bleibt der Platz der Seite leer. Mit `offered` (leerer Bestand, noch nichts entschieden) steht auf jeder Seite
  genau eine Frage, danach gespeichert; Seitenleiste bzw. Kopf und untere Leiste weichen dann einem Rahmen „Mietfuchs
  einrichten“ ohne Navigation (Praxistest A): **gefunden** „Wir haben Ihre bisherigen Mietfuchs-Daten gefunden“ mit Karte
  „Gefundene Daten“ (Ort in Worten wie „Ordner „mietfuchs-0.14.1“ in Downloads“ aus `place`, Objektnamen, „Zuletzt
  geändert am …“, Objekte und Mietverhältnisse, der volle Pfad nur unter „Genauer Ort“); bei mehreren Funden
  „Neuester Stand“ hervorgehoben und „Älterer Stand“ zurückhaltend (`rankCandidates`). Ein Fund mit `problem`
  (`damaged`, `newer`) sperrt „Daten übernehmen“ und sagt vorher warum (`candidateProblem`, fester Link aus update.ts).
  Primärknopf „Daten übernehmen“ (ein
  nacktes „Übernehmen“ verbietet S16), klein „Andere Daten wählen …“ und „Nicht übernehmen, neu beginnen“ mit Rückfrage;
  **nichts gefunden** „Willkommen bei Mietfuchs“, „Haben Sie Mietfuchs schon einmal benutzt?“ mit zwei gleichen Knöpfen
  „Nein, neu beginnen“ (sofort, ohne Rückfrage) und „Ja, Daten übernehmen“ (Backup mit Ablage und „Backup einspielen“,
  klein „Ordner der alten Programmdatei wählen …“ über `chooseFolder`, „Erneut suchen“). Läuft das alte Mietfuchs noch,
  ist „Daten übernehmen“ gesperrt (`aria-describedby`) und „Altes Mietfuchs beenden“ steht daneben. Beim Kopieren
  Fortschritt mit „Abbrechen“. Dauerhaft in den Einstellungen (Karte „Daten & Sicherung“, nur im Fenster) „Daten aus
  bisherigem Mietfuchs übernehmen …“: derselbe Bildschirm mit `manual` und „Zurück“; mit eigenem Bestand fragt jede
  Übernahme „Ihre jetzigen Daten ersetzen?“ (`danger`) und schickt `replace`. Übernommen und eingespielt wird nur mit der
  Kennung des Fundes (`id`, `backup.id`), nie mit dem Pfad; der Pfad des Ordner-Dialogs geht nur an `/inspect`
  (server/src/CLAUDE.md, „Nur bekannte Orte“). Ein umgezogener Ordner zeigt oben „Nur noch
  zum Ansehen“ (Database.tsx), nach dem Umzug geänderte alte Daten [NewerStock.tsx](../../client/src/components/NewerStock.tsx).
  **Danach** (Umzug, Backup, neuerer Stand) lädt die Seite mit `?arrived=…` neu (`reloadWithArrival`); App.tsx nimmt
  den Anlass aus der Adresse, zeigt einmal [Arrival.tsx](../../client/src/components/Arrival.tsx) („Ihre Daten sind da“, Zahl der
  Mietverhältnisse) und springt in den Zeitraum mit den jüngsten Kosten (`arrivalSummary`); die Frage zu Updates im
  Cockpit wartet, bis sie geschlossen ist. Ohne geöffnete Datenbank zeigt App.tsx statt der Seite nur den Hinweis oben
  (mit „Mietfuchs beenden“), außer in der Hilfe.
- **Backup** ([backupView.ts](../../client/src/backupView.ts)): Die Karte „Daten & Sicherung“ nennt aus `GET /api/backup/status`,
  wann zuletzt ein Backup heruntergeladen wurde (nach dem Klick in wachsendem Abstand neu gefragt, bis sich der Zeitpunkt ändert, rund zwei Minuten,
  `recheckUntilChanged`, und beim Fokus des Fensters; das Alter zählt Kalendertage des Ortes, passend zum Datum), immer
  „heruntergeladen“, nie „gesichert“. Der Knopf ist ein Link **in einen unsichtbaren Rahmen** (`target`, kein
  `download`): Nachgemessen in Chromium speicherte `download` eine Ablehnung des Servers als „backup.json“, und ein
  gewöhnlicher Link fragte bei offenem Formular „Seite verlassen?“. Lädt der Rahmen ein Dokument, war es eine
  Ablehnung; ihr Satz (`frameMessage`) steht als `NoticeBox level="error"` in der Karte. Das Cockpit erinnert über [BackupReminder.tsx](../../client/src/components/BackupReminder.tsx) (eigener Abruf,
  `NoticeBox` Stufe `hint`, Sprung `BACKUP_TARGET`); wann, entscheidet der Server. Nach dem Wiederherstellen lädt die
  Seite mit `reloadWithArrival('backup')` neu; mit Hinweisen des Servers bleibt die Meldung stehen wie bisher.
- **Lücke im Zeitraum am Zähler** (#693): Nennt der Server für einen Zähler `periodGap`, zeigt die Seite Zähler an ihm
  einen Fehler „Zeitraum nicht durch Ablesungen gedeckt“ (Stufe wie die rote Cockpit-Zeile, `cockpitLevel` in notices.ts) mit dem Satz aus `gapNotice` ([meterCheck.ts](../../client/src/meterCheck.ts):
  dieselben Tage und Auswege wie die Cockpit-Zeile „Zählerstände“, `incompleteDetail`, gebaut aus denselben Teilen) und
  dem Knopf „+ Ablesung anlegen“, **aber nur an den Zählern, die das Cockpit meldet** (`reportedMeters`: dieselbe Auswahl
  aus den Kostenpositionen des Zeitraums, die auch das Cockpit aufruft, `relevant` für die grüne Zeile, `incomplete` für
  die rote; die Seite lädt dafür die Positionen).
  Ohne Umlage nach Verbrauch im Zeitraum, also meist im laufenden Jahr, in einem Jahr vor der ersten Ablesung und an
  einem ausgebauten Zähler einer nicht genutzten Sparte, steht nichts da.
- **Leerzustände** (`EmptyState`, [emptyStock.ts](../../client/src/emptyStock.ts)): im leeren Zeitraum der erste
  fehlende Schritt mit Knopf (vor der ersten Wohnung „Objekt benennen“, solange Bezeichnung und Adresse fehlen, #1001;
  Sprung `{ kind: 'property', part: 'name' }`), ohne Entwurf, Frist, Kennzahlen; ein gesperrter Knopf nennt seinen
  Grund (`aria-describedby`). Ebenso das Mietkonto ohne Mietverhältnis im Jahr (`ledgerStep`), die Steuer ohne
  Kosten (`costsStep`, der Knopf `no-print`), ganz ohne Einnahmen und Kosten statt der Übersicht (`emptyTax`, `taxStep`, #765) und die Seite Heizkosten ohne Heizanlage („Heizung einrichten“): Kein
  Leerzustand nennt eine andere Seite ohne Knopf dorthin. Nach dem Abschluss nennt die Unterzeile des Cockpits Stand und offene
  Punkte (`cockpitSubtitle`).
- **Laden und Ladefehler: ein Muster** (#758, [useLoad.ts](../../client/src/useLoad.ts), [LoadGate.tsx](../../client/src/components/LoadGate.tsx)): Jede
  Seite hat vier Zustände (lädt, Daten, Daten leer, Fehler beim Laden), und in jedem steht etwas Eindeutiges da; vor dem
  Laden nie ein Leerzustand („Noch keine …“), nach einem Fehler nie ein leerer Bereich. `useLoad(load)` führt den Abruf aus und
  liefert `state`, `retry` und `reload`. **Der Abruf bekommt ein `AbortSignal` (`(signal: AbortSignal) => …`), reicht es an
  `api(…, { signal })` weiter und setzt Zustand nur, wenn `signal.aborted` nicht gilt**: `useLoad` bricht den überholten Abruf
  ab, so zählt die letzte ANTWORT und nicht die letzte Anfrage (sonst standen die Zahlen von 2025 unter „Soll 2026“). Er wirft
  bei einem Fehler. `reload()` lädt dieselbe Auswahl neu (nach dem Speichern; der Fehler steht dann als Satz über der Seite) und
  überholt einen laufenden Abruf ebenso. `<LoadGate state retry what>` zeigt „Lade {what} …“ (sichtbar erst nach 200 ms), bei
  einem ersten Fehler „Nicht geladen: {what}“ mit dem Satz des Servers (`loadErrorText`), „Erneut versuchen“ und `role="alert"`,
  sonst den Inhalt. **Bedienbar ist der Inhalt nur, wenn Auswahl und gezeigte Daten zusammengehören** (`isFresh`): Wechselt `load`
  innerhalb einer geladenen Seite (Kalenderjahr, Reiter), bleibt der alte Inhalt stehen, aber `inert` mit `aria-busy` (Zeile
  „Lade …“ und gedämpft nach 200 ms, immer derselbe Knoten, nichts wird ausgehängt); scheitert das Auffrischen, steht „Nicht
  aktualisiert“ mit „Erneut versuchen“ über dem alten Inhalt. Was neben dem Gate steht und speichert (Kopfknöpfe, Kennzahlen),
  fragt `isFresh` bzw. ob die geladenen Daten zur Auswahl passen (Mietkonto: `ledger.year === year`). Bedienelemente, die die
  Auswahl selbst ändern (die Wahl „Welche Abrechnung?“), stehen vor dem Gate. Objekt und Zeitraum hängen die Schale neu auf
  (dann beginnt die Seite mit „lädt“). Der Bestand der Schale (Wohnungen, Mietverhältnisse, Einstellungen) lädt ebenso über
  `useLoad(loadStock)` in App.tsx, die Hilfe ausgenommen; nach dem Objektwechsel ist die ganze Seite nicht bedienbar, bis er da
  ist (K7); nach der Anmeldung im Dialog ruft `retryStock` es neu. Der Bestand der Seite Belege liefert `state`/`retry`/`reload`
  aus `useReceiptStock`, der Eingang verbindet beide mit `combineLoads`. Wächter: ladeWaechter.test.ts (fängt eine Seite mit
  `api<T>()` ohne `LoadGate` und einen Abruf mit Signal, der `set…(` ohne `signal.aborted` aufruft; nicht, ob das Gate alles
  Nötige umschließt, Bausteine mit eigenem Laden und Seiten, die anders laden), Verhalten je Seite in pages/ladezustand.test.tsx,
  Wettläufe in useLoad.test.tsx und pages/auswahlwechsel.test.tsx (Hilfe: testing/heldFetch.ts), Schale in appLaden.test.tsx.
  In den Stammdaten speichert nichts, was an den Kautionsbuchungen oder den Heizanlagen hängt, solange deren Laden scheiterte
  (`stockReady`: Satz mit „Erneut versuchen“).
- **Fehlertexte aus einer Stelle** (#758, api.ts): `readableMessage` macht aus einer Antwort ohne Satz des Servers (Proxy mit
  502, 500, HTML) einen Satz in Laienworten mit „(Fehler 502)“ als Zusatz, ein technischer Text („SQLITE_BUSY …“) steht nie allein;
  der Server ordnet Datenbankfehler selbst ein (db/errors.ts, auch eine gesperrte Datenbank). Netz weg: `watchReconnect`
  ([reconnect.ts](../../client/src/reconnect.ts)) fragt in wachsendem Abstand (2 bis 30 s), ruht im verborgenen Tab und fragt beim
  Sichtbarwerden sofort; der Satz zum Netzfehler steht in einem Formular nur einmal (keine Mitteilung daneben,
  `formsShowingOffline`) und geht von selbst, sobald ein Abruf wieder antwortet (`setOffline` in access.ts, ErrorSummary.tsx).
- **Eine Zeile, die per Klick bedient wird und kein `<button>` ist** (`role="button"`, Cockpit-Checkliste), nimmt `onActivateKey`
  ([activateKey.ts](../../client/src/activateKey.ts)): Enter und Leertaste, mit `preventDefault`; der Fokusring kommt aus index.css.
- **Erste Schritte** (#447): Der dritte Schritt des Leerzustands nennt beide Wege, Belege hochladen oder
  „Kosten von Hand erfassen“ (`StartStep.secondary`, im Cockpit der zweite Knopf); dasselbe sagt die rote Zeile
  „Kosten erfasst“ (`noCostsDetail`). Unter dem Leerzustand des Cockpits steht „Anleitung: Die erste Abrechnung von
  Anfang bis Ende“ (`onOpenGuide`, in App.tsx `openGuide` ohne Schritt: Die Hilfe öffnet die Anleitung oben). Die
  Checkliste beginnt bis zum Abschluss mit „Vermieter und Bankverbindung“ (`landlordCheck` in cockpitChecks.ts, mit
  `effectiveLandlord`): **in jedem Zustand eine Hilfe (`hint`), sie zählt nie zum Fortschritt**, denn ob Briefpapier den
  Absender trägt, weiß das Cockpit nicht (`senderMissing`), und der Nenner soll nicht springen. Gelb mit Sprung (Ziel
  wie `senderFix`) nur ohne Namen und ohne eigene Unterschrift in den Anschreiben der Abrechnung, sonst grün; fehlende
  Anschrift und IBAN werden nur genannt. Im Kostenformular steht bei Wasser/Abwasser ohne Kaltwasserzähler an einer
  Wohnung ein Satz am Umlageschlüssel (`waterMeterHint` in costForm.ts), mit den Ausnahmen von
  `key.water-not-by-meter` (keine Eigentumswohnung, mindestens zwei genutzte Einheiten); die Auswahl selbst bleibt.
- **Zwei Stände nach dem Abschluss** (#762, [ClosedStandNote.tsx](../../client/src/components/ClosedStandNote.tsx), Texte in
  [closedStand.ts](../../client/src/closedStand.ts)): Kosten (Positionen, Überblick & Vorjahr), Steuer, Zähler, Mietkonto, Cockpit und `AssessmentReview`
  (außer auf der Seite Kosten, Zeitraum der Buchung, Sprung mit `useSwitchTo`) zeigen bei abgeschlossener Abrechnung Stand,
  was die Seite zeigt, den Unterschied je Mieter (`deviationSum`, `deviation` des Servers) und einen Knopf zur Abrechnung;
  eine neue Seite mit Zahlen eines Zeitraums bekommt ihn auch. „Wieder öffnen …“ fragt mit `reopenQuestion`, Abschließen
  nennt die Warnungen (`closeWarnings` in despiteErrors.ts). **Cockpit nach dem Abschluss**: Was nur Wiederöffnen ändert,
  ist `hint` (auch „Belege vollständig“); was der Abschluss nach sich zieht, trägt `followUp` (`afterCloseChecks`, `nextStep`
  in cockpitChecks.ts, eine Quelle; „Vorauszahlung übernehmen“ springt zur Karte, Ziel `prepaymentSteps`), Karte „Nach dem
  Abschluss“, Unterzeile „noch zu tun“, ohne offenen Schritt „Weiter mit“ dem nächsten Zeitraum. Die Zeile „Zahlungen aus der
  Abrechnung“ nimmt offene Posten als `OpenClaim[]` (Betriebs- und Heizkosten, zu viel, nicht zugeordnet) aus dem Abruf
  von `GET /api/settlement-claims`, den das Cockpit ohnehin macht (`openClaimsOf`, kein zweiter Abruf). Sie und die Karte eines Mieters mit
  Posten springen zur Karte „Nachzahlungen und Guthaben aus Abrechnungen“ im Mietkonto (`SETTLEMENT_CLAIMS_TARGET`). Steuer und Mietkonto zeigen je berührtem Zeitraum
  einen Hinweis (`ClosedStandNotesOfYear`). Weicht der Brief von der übernommenen Stufe ab, nennt „Zu prüfen“ es
  (`takenConflictNotice`).
- **„Demnächst fällig“** (#190, [UpcomingCard.tsx](../../client/src/components/UpcomingCard.tsx), Texte und Ziele in
  [upcomingView.ts](../../client/src/upcomingView.ts)): im Cockpit über der Checkliste, für das gewählte Objekt, auch im leeren
  Zeitraum; ohne Einträge fehlt die Karte. Welche Fristen darin stehen, entscheidet der Server (server/src/CLAUDE.md,
  „Demnächst fällig“); „in N Tagen“ rechnet gegen `today` des Servers. Stufe als Wort im Abzeichen (abgelaufen, offen,
  zur Information), nie nur als Farbe; kein Personenname im Titel. Ein Eintrag mit Zeitraum wechselt erst mit
  `useSwitchPeriod` dorthin und springt dann (Abrechnung, abgeschlossen ohne Versanddatum zu `SENT_AT_TARGET`); die
  Kaution öffnet ihr Seitenfenster, die Eichfrist den Zähler. Sie ersetzt die frühere Karte „Kaution nach Auszug“.
  Mieterhöhung (#191): Staffelstufe und „möglich“ zur Information, Zustimmungsfrist offen, danach Klagefrist
  abgelaufen, nach ihrem Ende und nach einer Ablehnung oder Teilzustimmung zur Information; Titel mit der Wohnung, der Mieter nur im Text. Alle drei öffnen
  das Fenster „Mieterhöhung“ (`{ kind: 'rentIncrease', tenancyId }`, in Stammdaten.tsx wie die Kaution). Kein Text
  unterstellt, Schweigen sei Zustimmung, und keiner rät zur Klage. Die Zustimmungsfrist zeigt das nach § 193 BGB
  verschobene Ende (`consentEndOnWorkday`) mit dem Satz, dass die Verlängerung nicht geklärt ist. Ein offener Entwurf
  steht im Seitenfenster als Hinweis, denn solange erinnert das Cockpit nicht.
  Verjährung einer Forderung (#1071, `claimLimitation`): offen bis zum Ende, danach abgelaufen, Titel „Forderung verjährt,
  <Wohnung>“, Sprung `{ kind: 'section', section: 'tenantClaims' }` auf die Karte „Sonstige Forderungen“ im Mietkonto;
  der Satz `CLAIM_REMINDER_NO_SUSPENSION` (§ 204 BGB) steht dort, im Druckfenster und im Lexikon.
- **Schreiben zu Forderungen** (#1071, [claimLetter.ts](../../client/src/claimLetter.ts), Fenster
  [ClaimLetterDrawer.tsx](../../client/src/components/ClaimLetterDrawer.tsx)): „Schreiben drucken …“ an jeder offenen, nicht abgelösten
  Forderung der Karte „Sonstige Forderungen“; Art „Schreiben zur Forderung“ oder „Zahlungserinnerung“, weitere offene
  Forderungen desselben Mietverhältnisses zum Ankreuzen (`claimLetterChoices`), Zahlungsziel, Zusatz, QR-Code. Druck über
  `RentLetterPrint` mit der Art `claims` (RentLetter.tsx), Rahmen, Ort und QR-Code aus rentLetter.ts (`frameOf`,
  `whereOf`, `reminderQr`); keine Rechtsfolgen, kein „ich“/„wir“ (claimLetter.test.ts), nichts gespeichert. Die Verjährung
  steht als Zeile an der Forderung (`ClaimLimitationNote`, `limitationText` in tenantClaimsView.ts), im Mietkonto und im
  Ordner des Mieters. „Wohnung zurückerhalten am“ im Formular des Mietverhältnisses erst mit Auszug oder gespeichertem Tag
  (`RETURNED_ON_HINT`). Druckbreite: Fall `forderung-schreiben`.
- **Cockpit über alle Objekte** (#700, [pages/CockpitOverview.tsx](../../client/src/pages/CockpitOverview.tsx), Logik in
  [propertyOverview.ts](../../client/src/propertyOverview.ts), Ansicht in [cockpitView.ts](../../client/src/cockpitView.ts)): **Wer ein Objekt
  hat, merkt nichts**; ab dem zweiten stehen oben im Cockpit zwei Reiter, „Alle Objekte“ und „‹Objekt› · ‹Zeitraum›“ (ohne gemerkte Wahl offen: das Objekt)
  ([CockpitTabs.tsx](../../client/src/components/CockpitTabs.tsx), #991 Schritt 6, vorher ein Feld „Objekt“; kein eigener Punkt der
  Navigation, das Objekt selbst wählt weiter nur die Seitenleiste). Titel beider Ansichten „Cockpit“. Die Wahl hält App.tsx (`useCockpitView`, über dem
  Fragment-Schlüssel) und merkt sie je Browser (`mietfuchs.cockpit.view`); ohne gemerkte Wahl beginnt Mietfuchs im
  Cockpit des gewählten Objekts (Browserlauf, Bildschirmfotos und Druckprüfungen wählen das Objekt über localStorage und
  erwarten dessen Cockpit). Ein Objektwechsel (Zeile der Übersicht, Seitenleiste) zeigt das Cockpit des Objekts, ohne
  die gemerkte Wahl zu ändern. „Alle Objekte“: Karte „Stand je Objekt“ (Tabelle `stacked`: Zeitraum, Stand, offene
  Punkte mit Titeln, nächste Frist, „Cockpit öffnen“), „Demnächst fällig“ über alle (`AllUpcomingCard`, jede Zeile mit
  dem Namen des Objekts; der Knopf einer Zeile aus einem anderen Objekt sagt „· wechselt zu „…““, wechselt mit
  `useSwitchTo` in Objekt und Zeitraum und springt dann; eine Mitteilung nennt den Wechsel), die Frage zu Updates und
  die Erinnerung ans Backup je einmal. Die Zeilen stehen nach Dringlichkeit (`sortByUrgency`: abgelaufene Frist, nicht
  lesbar, offene Frist, offene Punkte, Rest; dann die nächste Frist), was nichts offen hat, eingeklappt darunter
  (`splitQuiet`, „N Objekte ohne offene Punkte anzeigen“). Dazu „Mietrückstände“ (mahnfähiger Rückstand des Mietkontos je
  Mietverhältnis, `arrearsOf` in [overviewExtras.ts](../../client/src/overviewExtras.ts) über `ledgerArrears` aus shared/rentArrears.ts,
  dieselbe Regel wie der Rückstand in „Leerstand und Mietausfall“, aus `/api/rentledger/{Jahr}` je Objekt) und
  „Belege im Eingang“ (je Objekt die Zahl des Eingangs, `inboxOpen`), beide in
  [OverviewExtraCards.tsx](../../client/src/components/OverviewExtraCards.tsx) mit eigenem Laden und einem Knopf, der in das Objekt
  wechselt und auf die Seite springt. **Keine zweite Regel**: Die Zeilen der Checkliste rechnet
  [cockpitChecklist.ts](../../client/src/cockpitChecklist.ts) (`cockpitChecklist`, rein, „heute“ kommt herein) für das Cockpit des
  Objekts und für die Übersicht; ein Sprung mit Zeitraum ist eine Angabe an der Zeile (`period`), keine Funktion. Die
  Übersicht lädt je Objekt dieselben Routen wie sein Cockpit, nur für den Zeitraum, in dem es nach dem Wechsel stünde
  (`periodView` mit der Wahl aus `usePeriodChoice` und den Regeln des Objekts, also bei abweichendem Abrechnungszeitraum
  dessen eigener), alle Objekte parallel und über `useLoad`/`LoadGate` („Lade den Stand aller Objekte …“); dazu wie im
  Cockpit die offenen Posten (`/api/settlement-claims`) und nach dem Versand mit Anschreiben der Plan der Übernahme,
  damit „Nach dem Abschluss“ dieselben offenen Punkte zählt. Jedes Objekt rechnet für sich, als wäre es allein (die Routen
  grenzen mit `narrowToProperty` ein, die offenen Posten filtert `openClaimsOf` nach Objekt). Der Server merkt Abrechnung,
  Verbrauch und die Eingrenzung je Bestand (#651, server/src/CLAUDE.md „Über alle Objekte“). „Nächste Frist“
  ist der früheste Eintrag aus „Demnächst fällig“ des Objekts, der eine Frist ist (ohne Kaution und bloße Information),
  dazu die Frist des gezeigten Zeitraums als derselbe Eintrag, wenn der Server sie noch nicht nennt (er nennt sie erst
  90 Tage vorher) und die Checkliste den Versand als offen führt. Stand in den Worten des Cockpits (Entwurf,
  abgeschlossen, versendet; „noch nichts erfasst“ ohne Checkliste). Ein Objekt, dessen Stand sich nicht laden lässt,
  steht mit dem Satz des Servers in seiner Zeile. Tests: propertyOverview.test.ts, pages/cockpitAlleObjekte.test.tsx.
- **Sprungziele** (#554, [focus.ts](../../client/src/focus.ts), Ziele je Knopf in [jumpTargets.ts](../../client/src/jumpTargets.ts)): `navigate(tab,
  focus)` nimmt ein `JumpTarget`, nicht nur einen Eintrag des Servers (`NoticeSubject`, bleibt in shared/types.ts).
  `new` öffnet das Formular des eigenen Knopfs der Seite (`useNewTarget`, den Fokus ins erste Feld setzt das
  Seitenfenster, ein Teil mit `data-autofocus` geht vor), `section` hebt eine Karte mit `data-jump` hervor
  (`useSectionJump`, `.focus-target`) und setzt den Fokus auf ihr `data-jump-focus` oder ihre Überschrift, `property`
  öffnet „Objekt bearbeiten“ mit dem Teil. Genau ein betroffener Eintrag öffnet sich selbst; ohne eindeutige Stelle
  (Eingang, Überblick & Vorjahr, „Zur Abrechnung“) bleibt es bei der Seite.
  Die globale Suche (#1060, [globalSearch.ts](../../client/src/globalSearch.ts) `jumpOf`, App.tsx `openSearchHit`) springt über
  dieselben Ziele; nur für sie kamen `payment` (Mietkonto › Zahlungen) und `equipment` (Fenster des Geräts) dazu, nicht in
  `NoticeSubject`. Ein Dokument geht als `documentJump` an die Unterlagen, die den Ordner im eigenen Baum suchen.
  `carryOver` (#1004) öffnet auf der Seite Kosten „Aus {Vorjahr} übernehmen“ (eine offene Liste bleibt) und setzt den Fokus
  auf das Betragsfeld der Kostenart (`data-carry-category`, ohne Betragsfeld auf „Im Formular öffnen“); der Vergleich
  zum Vorjahr setzt es über `onCarryOver` in KostenReiter.tsx (Knopf je Kostenart nur im Vorjahr, nicht abgeschlossen),
  die Zeile „Plausibilität zum Vorjahr“ des Cockpits mit der ersten fehlenden Kostenart. **Fokus nach einem Sprung**:
  Wechselt `navigate` die Seite (nicht aus der Navigation), setzt App.tsx den Fokus auf `main h1`, sofern kein Ziel ihn
  genommen hat (`focusPageTitleIfLost`). **Rückweg** (#1004, [backTrail.ts](../../client/src/backTrail.ts)): Ein solcher Sprung legt
  oben in `main` „← Zurück zu „{Seite}““ an (ein Schritt, der nächste Sprung ersetzt ihn); zurück stellt App.tsx die
  Höhe her und setzt den Fokus auf den Knopf des Sprungs (`focusKeyOf`/`findByFocusKey`: Text und Stelle unter gleich
  beschrifteten, gesucht bis fünf Sekunden), sonst auf den Titel. Ohne Fokus beim Klick (Safari, Firefox auf dem Mac)
  nimmt er den zuletzt gedrückten Knopf (`pressedControl`). Navigation, Faden einer Anleitung, ✕ und ein Wechsel von
  Objekt oder Zeitraum beenden ihn (gilt nur am `place` des Sprungs); ein Weitergehen bricht das Suchen ab.
  Offene Fenster und Entwürfe der Ausgangsseite kommen nicht zurück (die Seite wird ausgehängt). Test: backTrail.test.tsx.
  **Bezahlter Monat** im Mietkonto: Die Zelle ist ein Knopf zu ihren Zahlungen (`RentMonth.paymentIds` aus calc.ts) in
  „Zahlungseingänge“, die kurz hervorgehoben werden (`JUMP_HIGHLIGHT_MS`) und den Fokus bekommen; eine Rücklastschrift
  steht mit darunter.
  **Monat unter dem Soll** (#1093, `tileAmounts`/`tilePaidPart` in ledgerView.ts): Die Kachel nennt unter dem Soll
  sichtbar „gezahlt“, „offen“ (ohne den gestundeten Teil) und „gestundet“ (`deferredCents`) mit Betrag, zusammen das
  Soll; nur Anzeige aus `paidCents`, den offenen Teilen und `deferredCents`. Ohne Teilzahlung und Stundung, bezahlt,
  nicht erfasst und bei „bezahlt am“ nichts davon. Ein gestrichelter Monat (`notDue`) mit Teilzahlung trägt
  `text-amber border-amber` (gelb gestrichelt). Der Zusatz für Vorleser wiederholt nicht, was sichtbar steht, nennt aber
  die Ratenvereinbarung; der Titel bleibt die volle Zeile. Die nicht mehr einzeln einforderbare Vorauszahlung
  (`notDemandableCents`) steht als „über die Abrechnung“ für sich, „offen“ nennt nur Einforderbares. Über den Monaten
  nennt die Karte des Mieters jede Ratenvereinbarung über den Rückstand (`arrearsPlanLine` in installmentForm.ts, aus
  `GET /api/installment-plans`; eine über eine Nachzahlung steht an ihrer Abrechnung), in einem vergangenen Jahr mit
  „(Stand heute)“, denn die Kacheln zeigen dort das Jahresende. Test: pages/mietkontoKachel.test.tsx.
  **Rate als Zahlung** (#1094, [installmentPayment.ts](../../client/src/installmentPayment.ts)): Im Fenster „Ratenvereinbarung“
  (Stammdaten) trägt jede fällige, nicht gedeckte Rate „Zahlung erfassen“ (`payableRate`; künftige und bezahlte ohne
  Knopf, `PlanList` nur mit `onPay`, die Musterseite ohne). Keine neue Buchungsregel und keine Nachbildung der Tilgung:
  `ratePayment` nimmt bei einer Nachzahlung Art „Abrechnung“ mit `designatedSettlement` der Vereinbarung, beim Rückstand
  den Vorschlag des Servers (mit der Tilgung nachgerechnet, server/src/CLAUDE.md), **erst auf Klick** (`fetchRatePayment`,
  `GET /api/installment-plans/:id/rates/:index/proposal?today=` mit `localToday()`; der Knopf ist bis zur Antwort gesperrt
  und heißt „Wird vorbereitet …“, ohne `title`, S38; lehnt der Server ab oder fehlt die Verbindung, steht sein Satz im
  Fenster bzw. als Meldung im Mietkonto, und kein Formular öffnet): die erste Zahlung ins Formular, jede
  weitere mit Monat und Betrag als `notice`; ohne Vorschlag ein leeres Formular mit `MANUAL_RATE_TEXT`. Stammdaten
  springen mit `{ kind: 'newPayment', form, notice, rate }`, das Mietkonto öffnet das Formular, sobald das Jahr geladen
  ist, je Ziel einmal (`consumedJump`). Nach dem Anlegen merkt es die Rate (`formRate`, dann `nextRate`) und zeigt,
  solange sie laut den neu geladenen Vereinbarungen fällig und offen ist, den Kasten „Nächste Zahlung dieser Rate
  erfassen“ (fragt den Vorschlag neu) mit „Ausblenden“. Die Tabelle der Raten ist `stacked`. Tests: installmentPayment.test.ts,
  components/InstallmentDrawer.test.tsx, pages/stammdatenRateZahlung.test.tsx, pages/mietkontoRateZahlung.test.tsx.
  Ein Eintrag ohne Formular, aber mit einem Bereich auf seiner Seite, wird hervorgehoben wie eine Karte
  (`useSubjectJump`, Kennung `data-jump="Art:Kennung"`): `heatingCosts` hebt auf der Seite Heizkosten den Bereich der
  Anlage hervor (mehr als die Anlage nennt der Hinweis nicht), `heatingPlant` mit leerer Kennung
  (`SET_UP_HEATING_TARGET`) die Karte „Heizung“ der Stammdaten mit dem Fokus auf „Heizung einrichten“. Ins Bild holen
  und Fokus setzen alle drei Wege mit `revealJump`.
- **Der Bestand der App** (Wohnungen, Mietverhältnisse, Einstellungen, Heizanlagen) lädt `reload` in App.tsx; von den
  Heizanlagen hängt ab, ob „Heizkosten“ in der Navigation steht. Eine Seite, die den Bestand anderswo ändert, ruft es
  danach auf: die Stammdaten nach jedem Speichern, der Verlauf nach jedem Rücksprung (`onReverted`).
- **Zahlungs-QR-Code** (#624, [paymentQr.ts](../../client/src/paymentQr.ts), [PaymentQr.tsx](../../client/src/components/PaymentQr.tsx)): `paymentQrOf`
  entscheidet (Nachzahlung, Schalter, Baustein im Anschreiben vorhanden, gültiger Inhalt), der Kasten steht direkt nach
  dem Absatz `backPayment`, im Brief wie unter der Aufstellung. Gezeichnet mit lean-qr als SVG, **Byte-Modus ohne
  ECI** (mit ECI 26 passen bei Version 13/M nur 330 statt 331 Byte), Fehlerkorrektur M; der weiße Grund steht im SVG,
  nicht in CSS (S17). Der Kasten kostet `PAYMENT_QR_LINES` (8) Zeilen in `exceedsOnePage`. Ein Test liest den
  gezeichneten Code mit jsqr byte-gleich zurück.
- **Anschreiben als Seite 1** (#415, [Letter.tsx](../../client/src/components/Letter.tsx), Logik in
  [letterView.ts](../../client/src/letterView.ts)): ein Brief nach DIN 5008 Form B vor jeder Aufstellung. Die Druckmaße stehen in
  [letter.css](../../client/src/letter.css) (Schicht `components` wie fields.css, weil index.css nur kleiner wird; S4, S17 und S20
  lesen die Datei mit): **jede Seite hat 12 mm Rand** (`@page`), denn Chromium legt alle Seiten in einer Breite an,
  und andere Ränder auf der Briefseite schnitten die Aufstellung rechts ab (nachgemessen). Den Rest bis zu den Rändern nach
DIN 5008 (links 25, rechts 20 mm) hält im Brief der Text, in der Aufstellung die Zelle der Hülle `PrintPages` frei
(letterCss.test.ts). In WebKit ist `body` im Druck so breit wie die Seite ohne Rand (186 mm): WebKit legt die
Druckseite sonst 1,25-mal so breit an, wie sie in Punkt misst (`printingMinimumShrinkFactor` in WebCore), und druckte
ohne breiten Inhalt alles rund 7 % größer (nachgemessen; das ist Safari selbst, nicht der Prüfaufbau). Nur dort
(Klasse `print-fixed-width` an `html`, beim Start von `markPrintWidth` gesetzt, wenn `canPagePaper` fehlt; ein
`@supports not (box-decoration-break: clone)` schreibt der Build mit der Angabe mit Präfix um, die WebKit kennt): In
Chromium und Firefox schaltete die feste Breite die Skalierung des Druckdialogs ab. Die Maße der Norm stehen
  abzüglich dieser 12 mm (`--page`): Anschriftfeld 20/45 mm, 85 × 45 mm mit Rücksendeangabe in der Vermerkzone,
  Informationsblock 125/50 mm, Betreff ab 98,46 mm, Falz- und Lochmarken bei 105, 148,5 und 210 mm (12 bis 17 mm von
  der Kante, im Seitenrand schneidet Chromium ab) nur mit der Druckeinstellung „Falz- und Lochmarken drucken“.
  **Kopf- und Fußzeilen des Browsers** (#735: Adresse, Datum, „Seite x von y“ im Seitenrand; Logik `pageEdges` in
  [letterDesignView.ts](../../client/src/letterDesignView.ts), nachgemessen am Druck in eine PDF, Chromium mit seinen eigenen
  Vorlagen, Firefox mit echtem `window.print()` über „Mozilla Save to PDF“): Chromium druckt sie nicht, wo im oberen bzw.
  unteren Rand ein Randfeld steht; letter.css setzt oben und unten je ein leeres (`@top-center`, `@bottom-center`), der
  Rand bleibt, nichts verschiebt sich. Firefox kennt keine Randfelder, druckt die Zeilen aber nicht bei Rand 0
  (`nsPageFrame::DrawHeaderFooter` zeichnet nur, wenn die Zeile in den Rand passt; ein Rand 0 wird nicht auf den
  unbedruckbaren Rand des Druckers angehoben). Dort (`print-page-edge` an `html`, `markPageEdges` beim Start: Gecko,
  ausdrücklich erkannt an `-moz-orient`, mit `box-decoration-break: clone`; Randfelder nur in Blink, Hersteller
  „Google Inc.“, damit ein künftiges Safari mit `clone` ohne Präfix nicht an der Blattkante druckt) druckt die Seite ohne
  Rand (`PAGE_EDGE_CSS`), und body hält die 12 mm als Innenabstand frei, den `clone` auf jeder Druckseite wiederholt. Die
  Ränder bleiben gleich, aber eine Druckseite fasst in Firefox rund 2 mm mehr (vorher endete der Inhalt bei rund 282 bis
  284 mm, jetzt bis 285 mm): Der wiederholte Fußvermerk der Aufstellung steht 2,2 mm tiefer (so tief wie in Chromium),
  und Seitenumbrüche können um wenige Millimeter wandern (in der Steuer nachgemessen). Mit Briefpapier nimmt
  `PAPER_PAGE_CSS` den Abstand weg. Die Notbremse misst gegen die Seite abzüglich dieses Abstands (`printLimitPx`).
  WebKit kann keinen Rand je Seite und behält Rand und Zeilen; dort nennen die Fenster „Drucken“ der Abrechnung, der
  Kaution und der Mieterhöhung den Weg in Safari (`browserLinesNote`, nach Apples Anleitung: Einblendmenü „Safari“;
  „Details einblenden“ belegt sie nur für ältere Fassungen von macOS und steht deshalb nicht im Satz). Ein
  langer Brief druckt auf einer Folgeseite mit Rand weiter; Seite und Seitenfenster warnen vorher
  (`exceedsOnePage`, eine Schätzung nach Zeilen). Die Texte setzt der Server ein (`Settlement.letters`); die Seite
  wählt die Bausteine (`chooseLetterBlocks`) und setzt nur `{Datum}` und `{AnzahlBelege}` ein. Absender,
  Rücksendeangabe, Anschrift und (abgeschlossen) die Zahlungsfrist im Ergebniskasten kommen aus dem Anschreiben,
  also eingefroren. **Eine vor #415 abgeschlossene Abrechnung** (ohne `letters`) druckt im bisherigen Aufbau
  ([LegacyStatement.tsx](../../client/src/components/LegacyStatement.tsx)): kein Anschreiben, kein Ergebniskasten, Kopf und Sätze
  wie damals. Fehlt `letters` bei einer offenen (Testattrappe), entsteht es aus den Vorgaben (`letterOf`). Der Vermerk
  „Entwurf, nicht versenden“ steht dann auf beiden Seiten. **Kopf der Aufstellung** (`statementHeadRows`, `dl.statement-facts`): Mieter,
  Mietobjekt, Wohnung, Wohnfläche, Abrechnungszeitraum (bei Ein- oder Auszug dazu „Ihr Nutzungszeitraum“) und Personen;
  Anschrift und Fläche aus dem Anschreiben (`premises`, eingefroren, vorher abgeschlossen ohne). Der Zeitraum steht nur
  dort. **Ergebniskasten** (`resultRows`) darunter, die Nachzahlung neutral fett. Die Sätze zu Zahlung, Erstattung,
  § 560 und Belegeinsicht stehen nur im Anschreiben; unter der Tabelle die Tabelle nach § 35a EStG (`labor35aTable`:
  Leistung, Gesamtbetrag, Lohnanteil, Ihr Anteil; mit Angabe zur Art je Art eine Gruppe mit Zwischensumme, #698, siehe kosten.md; Rechnungsbetrag und Lohnanteil aus `labor35a` des Anschreibens, fehlt
  es, nur Leistung und Ihr Anteil). **Informationsblock** (`infoRows`): Ansprechpartner, Kontakt (`contactRows` trennt das
  freie Feld an Umbruch und Semikolon, an einem Komma nur vor einer erkannten Telefonnummer oder E-Mail), „Ort, Datum“.
  Eine E-Mail darf nach dem @ und vor jedem Punkt umbrechen (`breakAfterAt` in Letter.tsx, #691); `overflow-wrap:
  anywhere` am Block bleibt die Notbremse für ein Stück, das allein nicht in die Zeile passt (#286).
  Vor #415 abgeschlossen bleibt alles wie damals (Kopfzeile, Liste zu § 35a, „Abgerechnet werden die Kosten …“).
- **Anschreiben bearbeiten** ([LetterDrawer.tsx](../../client/src/components/LetterDrawer.tsx), Logik in
  [letterForm.ts](../../client/src/letterForm.ts)): ein Seitenfenster für drei Ebenen, die Vorlage aller Objekte
  ([LetterTemplateCard.tsx](../../client/src/components/LetterTemplateCard.tsx) in den Einstellungen, mit der Vorgabe der Anpassung),
  das Objekt („Vorlage für dieses Objekt bearbeiten“ unter „Mehr“ in der Kopfzeile der Seite Abrechnung) und den Mieter
  („Anschreiben bearbeiten“ in seiner Vorschau, nur offen).
  Je Baustein ein Textfeld, darunter die Platzhalter als Chips (fügen an der Einfügemarke ein) und „Auf Vorgabe
  zurücksetzen“, dazu die Vorschau mit den Werten des Mieters bzw. Beispielwerten. Ein Text gleich der Ebene darüber
  ist keine eigene Angabe (`setText`), geschickt wird nur, was sich geändert hat (`textChanges`); ein unbekannter
  Platzhalter ist eine Meldung am Feld (`letterProblems`, dieselbe Prüfung wie der Server). Ein eigener Betrag über
  dem Vorschlag bekommt den Hinweis zu § 560 Abs. 4 BGB (`adjustmentHint`, nur wenn es einen Vorschlag gibt),
  gesperrt wird nichts. Galt der gewählte Betrag schon am Ende des Zeitraums und gilt er im Monat der Anpassung weiter
  (`currentPrepaymentAt`), sagt das Fenster, dass der Brief nichts ankündigt (`sameAmountHint`, `adjust.currentAt`). Die Vorschau setzt den neuen Betrag aus dem Entwurf ein (`draftNewCents`); „Anpassung auf
  Vorgabe zurücksetzen“ nimmt die eigene Wahl des Mieters weg (`adjustment: null`). Ein gesperrter Knopf nennt den
  Grund daneben.
- **Aufrechnung im Anschreiben** (#1013, Regeln in server/src/CLAUDE.md, „Guthaben mit Aufrechnung“): Im Fenster des
  Mieters erst die Bestätigung `OFFSET_BENEFITS_CONFIRMATION` (kein Bürgergeld, keine Sozialhilfe; ohne sie sagt
  `OFFSET_BENEFITS_EXCLUDED` den Grund), dann das Häkchen „Guthaben mit offener Grundmiete aufrechnen“, nie vorgewählt;
  abgewählte Bestätigung nimmt die Wahl mit. Angeboten nur bei einem Guthaben, in der Abrechnung des Objekts, offen, ohne
  offene Vorauszahlungen des Zeitraums und mit heute offener Grundmiete (`offsetOffer` in letterForm.ts mit `openCents`
  aus `Settlement.offsetOpen`); ein gespeichertes bleibt sichtbar, bei einer Nachzahlung mit `OFFSET_NO_CREDIT`.
  `OFFSET_HINT` nennt § 390, § 536, § 394 BGB und die Kündigung, ohne offene Grundmiete sagt `OFFSET_NOTHING_OPEN`, dass
  der Brief beim Guthaben bleibt; die Vorschau zeigt den Baustein `creditOffset` nach dem Entwurf (`offsetShown`), vor
  dem Speichern mit Platzhaltern (`offsetPreviewValues`). Geschickt wird `offset` nur bei Änderung, `true` mit
  `offsetBenefitsConfirmed`. Beim Versanddatum fragt die Seite bei einer 409 mit `offsetChanged` („Offene Miete hat sich
  geändert“, „Nur das Offene aufrechnen“, dann `confirmOffset: true`); ein Versanddatum vom 20. bis 31. Dezember sagt
  `offsetYearEndHint`. Das Mietkonto zeigt die gebundenen Buchungen (`fromOffset`) mit Art und Monat als Text, ohne
  Bearbeiten und Löschen, mit `OFFSET_PAYMENT_NOTE`, und eine Aufrechnung, die ins Leere ging (`offsetMissedText`).
- **Anpassung je Teil** (#704, Regeln in docs/heizung.md): Führt das Mietverhältnis zwei Staffeln (Heizung und übrige
  Nebenkosten) und gilt der neue Betrag beiden, bekommt das Seitenfenster des Mieters `adjust.split` (`SplitInfo`: Teil des
  Vorschlags, gespeicherter eigener Teil, `at(month)` aus `currentSplitAt`). Beim Vorschlag nennt es beide Teile als Satz,
  beim eigenen Betrag ist „Davon für Heizung und Warmwasser (€)“ Pflicht (`customHeatingCents`, geprüft in `letterProblems`
  mit `{ split }`); die Vorschau setzt `{Aufteilung}` mit `splitSentence` ein. Nennt der Text der gewählten Anpassung den
  Platzhalter nicht, sagt es ein Hinweis (`splitlessAdjustTexts`, nur beim Mieter: auf den anderen Ebenen ist unbekannt, ob
  jemand aufteilt). `sameAmountHint` schweigt bei gleicher Summe mit anderen Teilen. Werte ohne `Aufteilung` (vor #704
  abgeschlossen) gelten als leer, sonst stünde der Platzhalter nackt in der Vorschau. Die Übersicht nennt „davon Heizung“,
  die Karte der Übernahme je Staffel eine Zeile (`stepRows`, `stepTotal` in prepaymentSteps.ts), und die Rückfrage fragt
  nur zu der Staffel, die geschrieben wird. Die Knöpfe der Karte „Heizung“ zum Aufteilen stehen in docs/heizung.md.
  **Den zweiten Teil benennt nur `secondPrepaymentLabel`** (shared/heatingModel.ts, #712): Deckt die zweite Vorauszahlung
  laut Aufstellung (`Statement.secondPrepaymentCoversWater`) oder Schreiben (`adjustment.coversWater`) auch
  Wasser/Abwasser, heißen Feld, Sätze, Übersicht und Zeilen der Übernahme „Heizung, Warmwasser und Wasser/Abwasser“; wer
  dort einen neuen Text schreibt, fragt die Funktion und schreibt nicht „Heizung“. Die Auswahl dazu
  (`SecondPrepaymentField` im Abschnitt „Zeitraum der Heizung“, Optionen und Zustand in heatingPeriodForm.ts) ist ein
  Entwurf und erscheint nur bei aufgeteilter Vorauszahlung im Zeitraum des Objekts.
- **Ab Monat und „In die Staffel übernehmen“** (#317): Das Seitenfenster des Mieters hat bei einer Anpassung ein
  Monatsfeld „Ab Monat“ (`adjustFrom` im Entwurf, `null` = Vorgabe `adjustFromFor`), mit Hinweis bei einem Monat
  nicht in der Zukunft (`adjustFromHint`) und bei einem eigenen Text ohne `{AnpassungAb}` (auf jeder Ebene,
  `monthlessAdjustTexts`). Beim Versanddatum und vor dem Druck einer abgeschlossenen Abrechnung fragt die Seite, wenn
  der Versand nach dem Monat des Schreibens oder später als zwei Monate davor liegt (`sentMonthLines`, Weg: wieder
  öffnen, Monat ändern). Auf einer abgeschlossenen
  Abrechnung mit Anschreiben steht [PrepaymentStepsCard.tsx](../../client/src/components/PrepaymentStepsCard.tsx) (Logik in
  [prepaymentSteps.ts](../../client/src/prepaymentSteps.ts)): Stand je Mieter, Warnung „Angekündigt, aber nicht übernommen“, ein
  Seitenfenster mit „Ab Monat“ je Mieter (ein geänderter Monat plant neu; ein gesetzter ungültiger oder leerer Monat
  ist eine Meldung am Feld und wird nie durch den des Schreibens ersetzt), Rückfrage aus `stepQuestion` (auch zu Stufen
  zwischen Zeitraumende und Monat), gesendet wird die Marke des Plans.
- **Kontrollansicht** (#321, [ControlView.tsx](../../client/src/components/ControlView.tsx), Logik in
  [controlView.ts](../../client/src/controlView.ts)): auf der Seite Abrechnung ein aufklappbarer Abschnitt der Karte „Kontrolle“ (`embedded`), immer `no-print`. Je
  Position alle Mieter und die Gründe des Vermieters (`landlordParts`) nebeneinander, Summe gegen den Rechnungsbetrag,
  darunter Kosten, Vorauszahlung und Ergebnis je Mieter (in Worten über `resultText`, nie der blanke Saldo: `balanceCents`
  ist bei einem Guthaben positiv). Nur Anzeige aus `statements` und `landlord`; eine Differenz
  ungleich 0 wird als Fehler benannt. Zeilen ohne Position (Pseudo-Kennung mit „:“, sie allein entscheidet) stehen gesondert, ihre Summe muss 0 sein, und
  zählen nicht in die Summenprüfung; ohne `landlordParts` (vor #142) steht eine pauschale Spalte. Die Tabelle ist
  `sticky-first` und scrollt seitlich.
- **Ableseformular** (#320, [ReadingSheet.tsx](../../client/src/components/ReadingSheet.tsx), Logik in
  [readingSheet.ts](../../client/src/readingSheet.ts), Regeln in [reading-sheet.css](../../client/src/reading-sheet.css), Schicht `components`
  wie letter.css, S4/S17/S20 lesen die Datei mit): reine Druckseite ohne eigene Datenhaltung. Das Blatt hängt als
  Portal an `body` (`SheetPrinter`, Klasse `print-reading-sheet` blendet `#root` und Dialoge aus, erst nach dem Rendern
  `window.print()`). Gruppen: Hauptzähler, Wohnungen in ihrer Reihenfolge, Heizanlage; `name` gilt als Bezeichnung und
  Ort (kein Feld „Einbauort“). Die Eichfrist kommt aus `calibratedUntil` (das Ergebnis von `calibrationEnd`): abgelaufen
  vor dem laufenden Jahr, „endet“ im laufenden oder folgenden, Heizkostenverteiler nie. Einstieg: „Ableseformular
  drucken“ auf der Seite Zähler (Auswahl im Seitenfenster, dessen Primärknopf „Drucken“ heißt, S16) und im Mieterwechsel
  mit `unitId` (nur die Zähler der Wohnung). Die Unterschrift steht als Spalte wie die übrigen. Playwright
  schaltet mit `page.pdf()` `afterprint` aus: erst fotografieren, dann PDF. Ohne Zähler ist „Drucken“ gesperrt und
  nennt den Grund daneben (`aria-describedby`), auch im Mieterwechsel; zur Wahl stehen nur Wohnungen mit Zählern
  (`unitsWithMeters`). Ausgelassen werden Zähler stillgelegter Anlagen (`endsOn` vor heute), Stände nach heute zählen
  nicht, und ein Heizkostenverteiler gilt nach der Regel von `inUseAt` (server/src/monthlyInfo.ts) als ausgebaut,
  wenn in derselben Wohnung ein Nachfolger abgelesen wird; **bekannte Grenze**: bei anderen Zählern gibt es kein
  sicheres Merkmal „ausgebaut“, sie bleiben auf dem Blatt. **Entscheidung**: `value` des Fensters ist die Auswahl,
  wer ein Häkchen ändert und schließt, wird gefragt (wie bei jedem Fenster).
- **Teil 2 von #415: ohne Anschreiben, Fußvermerk, Seitenzahl.** „Anschreiben mitdrucken“ hat eine Vorgabe in der
  Vorlage der Installation (Häkchen im Seitenfenster) und am Objekt (Auswahl „wie in den Einstellungen“, ja, nein, im
  Seitenfenster der Objektvorlage); beides liefert `/api/letter-texts` (`printLetter`, `propertyPrintLetter`), es gilt
  `printsLetter` (shared/letter.ts). Das Häkchen im Fenster „Drucken“ der Seite Abrechnung gilt nur für diesen Druck und speichert nichts.
  Ohne Anschreiben zeichnet `StatementHead` (Letter.tsx) denselben Kopf mit denselben Druckmaßen (`.letter.letter-top`,
  danach beginnt die Aufstellung auf der Höhe des Betreffs), der Betreff ist die Überschrift, und `statementBlocks`
  setzt Ergebnis, Anpassung und Belegeinsicht unter die Tabelle (`p.statement-letter-text`), aus den eingefrorenen
  Texten. **Fußvermerk** (`footnoteText`: Abrechnung, Objekt und Wohnung, kein Name, keine
  Bank): `PrintPages` legt eine echte `<table role="presentation">` um die Aufstellung, der Vermerk steht in ihrem `tfoot`,
  denn nur den einer echten Tabelle wiederholen Chromium und Firefox auf jeder Seite (eine Tabelle aus CSS nicht,
  nachgemessen); Safari wiederholt ihn nicht und druckt ihn einmal am Ende der Aufstellung. Er steht also immer im Fluss,
  je Seite, wo der Browser es kann, und wird nie ausgeblendet (Wächter in letterCss.test.ts);
  am Bildschirm ist die Hülle `display: block` und der Fuß weg, und weil index.css jede Tabellenzeile zusammenhält, darf
  ihre eine Zeile umbrechen. Table.test.ts lässt genau diese Hülle zu. **„Seite x von y“** setzt `startPrint` mit
  `pageNumbers` nur beim Druck einer Abrechnung als Randfeld (`@bottom-right`, `PAGE_NUMBER_CSS`, Chromium ab 131;
  Safari und Firefox kennen die Randfelder nicht und drucken keine, bewusst hingenommen; eine Seitenzahl im Inhalt hieße,
  die Umbrüche des Browsers vorherzusagen, und die kennt die Seite nicht). Ein Randfeld trägt nur, was
  fehlen darf, nie den Fußvermerk (Wächter in printJob.test.ts; Randfelder bekommen ihre Schrift ausdrücklich, sonst
  druckt Chromium eine Serifenschrift). Ein Zähler je Mieter lässt sich in
  Chromium nicht zurücksetzen, beim Druck aller zählte er also über alle. **Fußzeile mit Kontakt und Bank** ist eine
  Druckeinstellung (`printFooter`) und steht nur auf der Briefseite; ihr Text (`sender.footer`) friert mit dem
  Anschreiben ein; ein Abschluss ohne `sender.footer` druckt keine. Mit Fußzeile hält der Brieftext unten Platz frei (`.letter-with-footer`),
  sonst überdruckte sie bei einem Brief über zwei Seiten die Unterschrift (letterCss.test.ts). Die Belegkopien liegen in
  der Hülle und tragen den Fußvermerk. Die Rücksendeangabe bricht in höchstens zwei Zeilen um; über `RETURN_LINE_MAX`
  (110 Zeichen, nachgemessen) warnt die Seite (`returnLineTooLong`). Eine vor #415 abgeschlossene Abrechnung bekommt
  nichts davon.
- **Teil 2b von #415: Logo und Briefpapier** ([letterDesignView.ts](../../client/src/letterDesignView.ts),
  [letterPaper.ts](../../client/src/letterPaper.ts), Seitenfenster [LetterDesignDrawer.tsx](../../client/src/components/LetterDesignDrawer.tsx) mit
  Logik in [letterDesignForm.ts](../../client/src/letterDesignForm.ts); Karte „Logo und Briefpapier“ in den Einstellungen, am Objekt
  über „Mehr“ in der Kopfzeile der Seite Abrechnung). Das Logo steht oben rechts im Briefkopf (im Anschreiben und im Kopf
  ohne Anschreiben), immer als `<img>`, nie eingefügtes SVG. **Auf Briefpapier steht es im freien Bereich** (#691):
  ab dem Rand oben (nie höher als 15 mm) und nur so hoch, dass es 2 mm vor dem Informationsblock (50 mm) endet; vorher
  stand es fest ab 15 mm über dem Kopf des Briefpapiers. Die Maße rechnet `logoBox` (letterDesignView.ts), dieselben
  stehen in letter.css (Wächter in letterCss.test.ts). **Bleiben weniger als 10 mm Höhe (Rand oben über 38 mm), druckt
  es nicht** (`printDesign` gibt dann kein Logo, `logoSpace: 'none'`; geschrumpft blieb ein Fleck), unter 15 mm gilt es
  als klein (`small`). Ein Baustein sagt beides (`logoPrintNote`, mit dem Weg zum Fenster „Logo und Briefpapier“): im
  Fenster „Drucken“ der Abrechnung (`page.logo-space`), in den Fenstern „Kaution“ und „Mieterhöhung“ und im Fenster
  „Logo und Briefpapier“ selbst, dessen Vorschau das Logo zeichnet, wo und ob es druckt. **Mit Briefpapier druckt die Seite ohne Seitenrand**
  (`PAPER_PAGE_CSS`: `@page { margin: 0 }`, nur solange die Seite Abrechnung mit Briefpapier offen ist): Chromium schneidet ab, was in den Rand von 12 mm ragt (nachgemessen), ein Briefpapier bis zur Blattkante
  käme sonst mit weißem Rahmen heraus. Die Maße des Briefs gelten dann ab der Blattkante (`--page: 0mm`); die
  Aufstellung steht in einem Rahmen (`.print-pages-frame`), dessen Innenabstand oben und unten `box-decoration-break:
  clone` auf jeder Druckseite wiederholt, die Seiten hält die Zelle (`--paper-*` an der Karte). Kein Tabellenkopf oder
  -fuß hält einen Rand frei (Wächter in letterCss.test.ts). Das Papier der ersten Seite liegt als Bild im Kopf des
  Briefs, das der Folgeseiten ohne eigene Höhe im `thead` der Hülle (`follow`, Verzierung: Chromium und Firefox
  wiederholen ihn). Nach dem Anschreiben beginnt der Rahmen ohne Abstand oben: Der Abstand zwischen den Teilen einer
  Karte (12 px) bleibt nach einem erzwungenen Umbruch stehen und schob das Briefpapier dieser Seite 3,2 mm nach unten
  (#691, gemessen in print-width-check.mjs). **Ohne Anschreiben** rückt der Rahmen um die Höhe des Kopfs an die
  Blattkante zurück, dazu um 12 px (nachgemessen, nicht hergeleitet: Der Kopf steht bei 0 ohne Außenabstand, ohne sie lag das Papier
  3,2 mm zu tief; die Ursache ist offen), und die Zelle hält beides einmal frei: Der Text steht, wo er stand, aber das Papier der
  Folgeseiten liegt auch auf Seite 1 bei 0 bis 297 mm (vorher 59,5 bis 356,7 mm, mit einem transparenten Briefpapier
  druckte dessen Fuß ein zweites Mal auf Seite 2). Ist es dasselbe Papier wie das der ersten Seite, zeichnet der Kopf es nicht noch einmal (`paperFromFollow`,
  eine Ebene); ein anderes deckt das der ersten Seite zu (`print-color-adjust: exact` an `.letter-paper`). Die Belegkopien stehen in einer eigenen Hülle ohne Briefpapier (`newPage`: ein Umbruch vor dem ersten
  Inhalt einer Zelle wirkte nicht). Deshalb hat die Karte im Druck keinen Grund. **Briefpapier nur, wo der Browser die
  Ränder je Seite wiederholen kann** (`canPagePaper`: `CSS.supports('box-decoration-break', 'clone')` und ausdrücklich
  Gecko oder Blink, also Chromium ab 130 und Firefox; Durchsicht S2 zu #735). WebKit nimmt die Ränder der ersten Seite für alle Seiten, auch die aus `@page :first`, wiederholt weder
  `thead`/`tfoot` noch ein fest positioniertes Element und schneidet ab, was in den Seitenrand ragt; `page` (benannte
  Seiten) nimmt es an, wirkt aber nicht (alles nachgemessen mit dem Workflow „Druck in Safari“, #286). Papier bis zur
  Blattkante und Ränder auf den Folgeseiten gehen dort nicht zusammen. Safari druckt deshalb wie ohne Briefpapier (mit
  Rand und Absender, die Fußzeile nur mit `printFooter`, das Logo bleibt; `printDesign` mit `paperSkipped`), und die
  Seite (`no-print`, auch für Strg+P) und das Fenster „Drucken“ sagen es.
  Rand oben höchstens 70 mm (Grenze aus der Zeit des wiederholten Tabellenkopfs, beibehalten). Ein Bild druckt der Browser immer, auch ohne „Hintergrundgrafiken“. Eine PDF rendert
  pdf.js vorab zu einem Bild, ein Bild wird vorher nachgefragt; bis dahin ist „Drucken“ im Fenster „Drucken“ gesperrt. **Fehlt eine
  Datei**, druckt die Seite ohne sie, mit Rand, Absender und Fußzeile, und nennt es (`printedDesign`, Durchsicht M2).
  Im Seitenfenster wird nur eine einseitige PDF angenommen, und ein SVG wird dort mit Canvas zu einem PNG (`svgToPng`). Mit Briefpapier entfallen Absender (`.letter-head`) und Fußzeile von Mietfuchs; Rücksendeangabe und
  Fußvermerk bleiben. Die Seitenzahl im Rand entfällt (kein Rand). Gewählte Dateien gehen erst mit „Speichern“ hinaus.
  Eine vor #415 abgeschlossene Abrechnung bekommt nichts davon. Druckprobe: Anschriftfeld, Datum und Betreff an den
  Stellen wie ohne Briefpapier (Rücksendeangabe 61 mm, Anschrift ab 66 mm, Datum 53,4 mm).
- **Druckkopf**: `letterhead` lässt einen Objektnamen weg, der schon in der Adresse steht, und ist die
  Rücksendeangabe des Anschreibens; Anschrift des Mieters (`recipientLines`: eine eigene Anschrift für den
  Schriftverkehr geht vor, jedes Komma ist eine Zeile; die Lage der Wohnung steht nicht darin, sondern in Betreff und Kopf.
  Eingefroren mit ihr als zweiter Zeile ist dieselbe Anschrift, `formerRecipientLines`). **Anschrift vor dem Versand** (#229, `addressCheck` in
  landlord.ts): `former`, wenn der Mieter ausgezogen ist und gedruckt die Wohnung im Anschriftfeld stünde; `outdated`,
  wenn die eingefrorene Anschrift (`letters[…].recipient`) von der heutigen abweicht (dann hilft nur Wiederöffnen);
  verglichen wird der Inhalt (an Komma und Umbruch getrennt, Leerraum zusammengezogen), nicht die Zeilen, denn vor #229
  wurde nur vor der Postleitzahl getrennt. Passt die Anschrift nicht ins Fensterfeld (mehr als 6 Zeilen, je rund 45
  Zeichen, nachgemessen; `addressFieldWarning`), warnt die Seite vor dem Druck, und Mieterwechsel und Stammdaten nennen
  es als Hinweis am Feld (`ownAddressWarning`).
  Nach dem Versand nichts. Die Seite Abrechnung nennt es je Mieter, das Cockpit in einer gelben Zeile „Anschrift für den
  Versand“ (`addressFindings`). Bewusst kein Hinweis der Berechnung: Der Schnappschuss kennt keine Kontaktdaten. Der
  Mieterwechsel fragt nach neuer Anschrift, E-Mail und Telefon (vorbelegt, freiwillig); gesendet wird nur, was sich
  geändert hat (`contactChanges` in tenantChange.ts, Rumpf `contact`), und geprüft wird ebenso nur Geändertes (eine
  gespeicherte, ungültige Angabe sperrt den Wechsel nicht, wie bei der IBAN). Der Rechenweg ([CalcSteps.tsx](../../client/src/components/CalcSteps.tsx)) ist immer
  `no-print`.

- **Zimmer einer Wohnung** (#573): Die Oberfläche bietet nur an, was der Server annimmt. `parentUnitOptions` ([unitForm.ts](../../client/src/unitForm.ts))
  speist das Feld „Liegt als Zimmer in der Wohnung“ (Wohnungen des Objekts ohne Verweis, Mietverhältnis, Eigennutzung,
  Nutzungswechsel und Wärmezähler; der gespeicherte Verweis steht immer darin), `meterTypeChoices`/`meterUnitChoices`
  ([meterForm.ts](../../client/src/meterForm.ts)) die Sparten an einer Wohnung mit Zimmern und ihre Zuordnung, `showsRoomSplit` und
  `ROOM_SPLIT_OPTIONS` ([costForm.ts](../../client/src/costForm.ts)) die Auswahl der Verteilung auf die Zimmer. Eine Wohnung mit Zimmern
  zeigt Nutzung, Personen und Nutzungswechsel nicht (ein Satz sagt warum), das Mietverhältnis bietet sie nicht an, die Liste
  rückt die Zimmer unter ihre Wohnung (`listedUnits`). Die Löschsperre sagt `unitDeleteBlocked` vorher (`dependents.rooms`).
  Tests: zimmerStammdaten.test.tsx, zimmerZaehler.test.tsx.
- **Wohnung verschieben** (#180): Beim Bearbeiten einer Wohnung steht ab zwei Objekten das Feld „Objekt“
  (`unitPropertyOptions` in [unitForm.ts](../../client/src/unitForm.ts), das gespeicherte Objekt steht immer darin). Zimmer und
  Wohnungen mit Zimmern sperren es mit Satz (`unitMoveLock`). Ist ein anderes Objekt gewählt, entfällt das Feld „Liegt als
  Zimmer in der Wohnung“ (seine Wahl gehört zum bisherigen Objekt), und „Speichern“ fragt vorher (`unitMoveQuestion`,
  „Verschieben“). Der Rumpf nennt `propertyId` nur, wenn es vom gespeicherten abweicht (`buildUnitBody(form, savedPropertyId)`): Ein
  Formular mit veraltetem Stand verschöbe sonst eine anderswo verschobene Wohnung still zurück. Die Ablehnung des Servers steht im Fuß des Fensters, danach nennt eine Mitteilung das neue Objekt. Tests:
  wohnungVerschieben.test.tsx.

## Lexikon und Anleitungen

- **Begriffslexikon** ([shared/glossary.ts](../../shared/glossary.ts)): Erklärung, Beispiel mit Zahlen,
  Rechtsgrundlage, „Brauche ich das?“. Rechtsaussagen nur, wo sie im Gesetz stehen; Beispiele werden
  nachgerechnet; Rechtszahlen aus dem Register. Jeder Hinweis-Code trägt mindestens einen Begriff
  (`terms`, glossary.test.ts).
- **Länge der Begriffserklärung** (#765): Das Popover zeigt `short` (höchstens 60 Wörter und drei Sätze: was der Begriff ist und woran
  man es in Mietfuchs merkt), optional `points` (höchstens vier Punkte à 16 Wörter als Liste; `short` und `points` zusammen höchstens
  70 Wörter) und `example` (höchstens 45 Wörter). Alles Weitere gehört nach `more`, das nur die Seite „Hilfe & Begriffe“ zeigt, als
  Absätze oder Abschnitte `{ heading, text }` mit Zwischenüberschrift (höchstens sechs Wörter, ohne Doppelpunkt am Ende, `h3`).
  Was ein Beispiel über die 45 Wörter hinaus fortsetzt, steht in `exampleMore`, direkt hinter dem Beispiel in der Hilfe. Das Beispiel am Feld ist für sich vollständig (Ausgangslage und Ergebnis, Wächter `EXAMPLE_RESULT` in glossary.test.ts); in `exampleMore` stehen Varianten, Nebenfälle und, mit „Ausführlich:“ eingeleitet, die längere Rechnung, wenn das Kurzbeispiel sie zusammenfasst. Was der
  Nutzer am Feld wissen muss (ein Kürzungsrecht mit seiner Zahl, was ein Backup nicht enthält, eine Bedingung), gehört in `short`
  oder `points`, nicht nur nach `more`: Wächter dafür lesen `visible` (server/testing/glossaryText.ts), nicht `explained`.
  **Neue Regeln eines Begriffs gehören nach `more`, nicht nach `short`.** Ausnahmen von den Grenzen stehen mit Grund und Obergrenze
  in glossary.test.ts und dürfen nur schrumpfen. Das Popover bindet seine Höhe an den Platz unter oder über dem Auslöser (`place` in popover.tsx) und rollt in sich. Die Suche der Hilfe durchsucht auch `points` und `more`; ein Wächter, der einen
  Satz „im Lexikoneintrag“ verlangt, liest `short`, `points` und `more` zusammen (`explained`/`exampled` in server/testing/glossaryText.ts).
- **Texte, die Hinweis, Karte, Formular, Lexikon und Anleitung wortgleich nennen, stehen einmal in `shared/`** (#704):
  die Beschriftung des Hakens und der Zusatz der Kostenart in shared/includesWater.ts, die Antwort „liegt bei“ der Karte
  „CO₂-Kosten“ in shared/co2Probe.ts. Die Anleitungen setzen sie als Konstante ein; guides.test.ts findet sie so im Quelltext.
- **[Term.tsx](../../client/src/components/Term.tsx)**: Auslöser ist ein `span` mit `role="button"` (ein `<button>`
  im `<label>` nähme dem Feld die Beschriftung), dahinter ein „?“ aus CSS (`term-q`, für Vorleser
  ausgeblendet). Die Erklärung ist ein Popover (am Handy Blatt unten) mit Erklärung, Punkten und Beispiel und
  „Mehr in ‚Hilfe & Begriffe‘ →“ (über `navigate`, springt mit `focusTerm` einmal zum Begriff). Esc
  schließt nur die Erklärung.
- **Anleitungen je Vermietungsart** ([shared/guides.ts](../../shared/guides.ts)), angezeigt in „Hilfe &
  Begriffe“; Sprungziele sind Kennungen aus nav.ts. [guides.test.ts](../../server/test/guides.test.ts)
  **rechnet jedes Beispiel nach** und verlangt die Beträge wörtlich, und **jede Beschriftung in „…“
  muss wörtlich in der Oberfläche stehen**. Grenze: Es sucht im Quelltext, nicht in der gerenderten
  Seite; Text, den JSX zerlegt (`<Term>` im Satz, `{year}` im Knopf), darf nicht zitiert werden.
  Beschrieben wird nur, was Mietfuchs auf dem Stand des Zweigs kann; eigene Auslegungen werden als
  solche genannt.

- **Seite „Hilfe & Begriffe“** (#488, [pages/Hilfe.tsx](../../client/src/pages/Hilfe.tsx), Logik in [helpView.ts](../../client/src/helpView.ts)):
  Startansicht mit Suche (Combobox mit einer `listbox` aus zwei `group`, `aria-activedescendant` erst nach einer
  Pfeiltaste, Trefferzahl in einer `role="status"`; Rangfolge Titelanfang vor Titel vor Text, in der Stufe der kürzere
  Titel; was passt, entscheiden weiter `filterGuides`/`filterTerms`, alle drei vergleichen über `searchText`/`searchQuery`
  in [searchText.ts](../../client/src/searchText.ts): „CO2“ findet „CO₂“, „§556“ findet „§ 556“). Taste „/“ springt hinein (nicht aus
  einem Feld, einem Dialog oder der Erklärung eines Begriffs). Ohne Suche die Anleitungen als Kacheln je `group` und die
  Themen des Lexikons (`topic`, Pflichtfeld; Beschriftungen in helpView.ts). Anleitung und Lexikon sind eigene
  Ansichten im Zustand der Seite (kein Router), Fokus auf ihre Überschrift, beim Zurück auf den Auslöser; „Zurück“ geht
  den Weg rückwärts (`trail`), auch aus dem Begriff zurück in die Anleitung, aus der man gesprungen ist, und aus der
  Anleitung („Kommt vor in“) zurück zum Begriff („← Zurück zu {Begriff}“, Fokus auf den Knopf).
  Die Anleitung (PR 2): Pfad statt Seitenkopf (über ihm „← Zurück zu {Titel}“, wenn man über „Ähnliche Anleitungen“ kam),
  `h1` ist ihr Titel, Abschnitte als `section` mit `h2` (`GUIDE_SECTIONS`), ab 42rem Inhaltsbreite die Inhaltsleiste
  (`guide-layout`/`guide-toc` in tw.css, Container-Abfrage). Begriffe sind Knöpfe auf den Begriff (kein Popover); im
  Lexikon steht dann über dem Pfad „← Zurück zur Anleitung“.
  „Passend zu Ihrem Bestand“ (Teil 4, [helpSuggestions.ts](../../client/src/helpSuggestions.ts)): `suggestGuides(stock)` über den
  Bestand, den die App ohnehin geladen hat (`helpStock` in App.tsx: gewähltes Objekt mit Wohnungen, Mietverhältnissen und
  Heizanlagen, gewählter Zeitraum; keine eigene Route), höchstens drei, je mit gesiezt formuliertem Grund aus den Daten
  (Zahl als Wort bis zwölf). Eine Regel nur, wo die Angabe eindeutig ist (lieber keine Kachel); Rang Ereignis des Zeitraums
  vor Abrechnungszeitraum vor Heizung vor Pauschale vor Objektart, zuerst je Gruppe die beste. Kacheln wie die
  Anleitungen mit dem Grund oben (`text-accent-strong`), eigener Schlüssel `suggest:{id}`, damit der Pfad auf diese Kachel
  zurückführt. Ohne Treffer kein Abschnitt. Zeitraum und Heizperiode entscheiden am gewählten Zeitraum bzw. an den
  Heizperioden der Anlage, die in ihm enden (`heatingPeriodsEndingIn`), nie an den Regeln allein; ein Rumpf hat einen
  eigenen Grund. Garagen nur am ersten Wort des Namens. `helpStock` entsteht nur auf der Hilfe, und die Liste der
  Heizanlagen bleibt bei gleichem Inhalt dieselbe (`keepIfEqual`). Eine neue Anleitung bekommt hier eine Regel, wenn sich ihre Lage aus dem
  Bestand ablesen lässt. Vor allen Rängen steht der leere Bestand (#447, keine Wohnung, oder vermietete Wohnungen ohne
  jedes Mietverhältnis): die Anleitung „Die erste Abrechnung von Anfang bis Ende“ aus der Gruppe „Erste Schritte“
  (`start`, die erste Gruppe).
  „Fragen und Fehler“ (#447) am Ende der Startansicht: Diskussionen, Fehlerformular und vertrauliche Meldung, Adressen
  aus [shared/support.ts](../../shared/support.ts) (dieselben in `.github/ISSUE_TEMPLATE`, README und docs, Wächter
  server/test/issue-templates.test.ts), als Links mit `target="_blank"`, die das Programmfenster an den Browser gibt.
  Das Lexikon (Teil 3): Pfad „Hilfe & Begriffe › Lexikon“ (führt auf die Kachel oder die Suche, mit der der Weg begann),
  `h1` „Lexikon“, Themenfilter als Umschaltknöpfe (`aria-pressed`, „Alle“ vorne, je mit Zahl), darunter ab 44rem
  Inhaltsbreite zwei Spalten (`lexicon-layout`/`lexicon-list` in tw.css): links die Liste (Knöpfe, gewählter mit
  `aria-current`, Anfangsbuchstaben nur fürs Auge), breit angeheftet und für sich rollend; rechts der Begriff als
  `article` mit `h2#begriff-{id}`, Beispiel und „Brauche ich das?“, Rechtsgrundlage,
  „Kommt vor in“ (`guidesWithTerm`) und „Verwandte Begriffe“ (`relatedTerms`: selbes Thema, höchstens acht, gemeinsame
  Anleitungen zuerst). Schmaler eins von beiden (`data-pane`, `lexiconPane`), über dem Begriff „← Zur Liste“ zurück
  auf seinen Eintrag; Höhenbegrenzung und eigenes Rollen der Liste nur in der breiten Container-Regel (Wächter in
  uiRules, Browserlauf-Gang „lexikon“). **Fokus**: Die Liste ist ein Halt der Tabulatortaste (Pfeiltasten, Pos1, Ende
  bewegen). Breit bleibt er nach der Wahl auf dem Eintrag, eine `status`-Meldung sagt „Rechts angezeigt: {Begriff}“ (eine
  Live-Region um den ganzen Begriff läse Beispiel und Rechtsgrundlage mit vor); ob breit, fragt die Seite das Element
  (`checkVisibility`), denn die Container-Abfrage sieht nur CSS. Schmal, bei „Verwandte Begriffe“ und bei Sprüngen von
  außen geht er auf das `h2`. Wird die Ansicht schmal, während er in der Liste steht (Zoom), holt ein `ResizeObserver`
  ihn auf das `h2`. Ein Thema wählen hebt die Wahl des Begriffs auf (`chooseTopic`); Thema und Begriff wechseln ohne
  Schritt im `trail`. Jeder Sprung von außen (`focusTerm`, Suchtreffer, Begriff einer Anleitung) öffnet unter „Alle“
  (`jumpToTerm`): Er kommt nicht über ein Thema, das Thema nennt die Kennzeile, die Nachbarn „Verwandte Begriffe“. **Faden** ([GuideThread.tsx](../../client/src/components/GuideThread.tsx)):
  „Zu {Seite} →“ meldet `onFollow(anleitung, schritt)`, die App springt über `navigate` mit dem Faden als drittem
  Argument und setzt den Fokus auf das `h1` der Zielseite. **Nur die Navigation** (Seitenleiste, Menüblatt, untere Leiste:
  `navigateFromNav`), „Zurück zur Anleitung“ und „Leiste schließen“ beenden ihn; Sprünge aus dem Seiteninhalt und der
  Wechsel von Objekt und Zeitraum behalten ihn (die Anleitung gilt fürs Vorgehen). Die Leiste steht in `main` hinter der
  Seite, `sticky` unten, am Handy über der unteren Leiste; sie nennt den Schritt (eine Zeile, voll unter „Was ist zu
  tun?“) und sagt „Anleitung · Schritt n von m“ als `status` an. Mitten auf der Seite liegt sie über dem Inhalt; damit
  der Fokus nicht darunter verschwindet (WCAG 2.4.11), meldet sie ihre Höhe als `--thread-h`, und
  `html:has(.guide-thread-sticky)` rechnet sie ins `scroll-padding-bottom` (Wächter S34, Browserlauf-Gang „faden“).
  „Zurück zur Anleitung“ kommt als `openGuide` in die Hilfe (Fokus auf `#schritt-N`), wie `focusTerm`.
