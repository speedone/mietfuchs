# Oberfläche: Navigation und Anmeldung

Hintergrund und Entscheidungen zu `client/`. Verbindliche Regeln stehen in `client/CLAUDE.md` und `.claude/rules/`.

## Navigation und Seitenkopf

- **Objekt und Zeitraum wählt nur die Seitenleiste** (am Handy das Menüblatt mit demselben Inhalt),
  über den Baustein `Switcher`. Jede Seite zeigt beides in der **Kontextzeile** des `PageHeader`
  (`pageContextLine`; `context`: `period`, `calendar` für Mietkonto und Steuer, `property`, `none`).
  Auf Seiten bleiben nur andere Größen wählbar (Kalenderjahr bei abweichendem Zeitraum über
  `CalendarYearSelect`, Heizperiode, Jahr der Buchung, Objekt und Jahr eines Belegs ohne Position,
  Jahr der Zahlung). Wächter S18; Seitentests, die den Zeitraum wechseln, stellen `<PeriodSelect />`
  daneben. Auf einer Seite trägt der Umschalter die Beschriftung eines Felds (`switcher-field`).
- **Seitenwechsel nur über `navigate`** in App.tsx (Navigation wie Sprünge aus Seiten); bei offenem
  Formular fragt er „Ungespeicherte Änderungen verwerfen?“. Navigation nur aus
  [src/nav.ts](../../client/src/nav.ts) (`Tab`, `NAV`, `BOTTOM_TABS`; S22). Nach dem Wechsel in ein Objekt ohne
  Wohnungen steht „Zurück zu …“.
- **Reiter innerhalb einer Seite nur über den Baustein** [Tabs.tsx](../../client/src/components/Tabs.tsx) (#991, Konzept
  docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md; Wächter S35): `Tabs` (W3C-Muster, wandernder
  `tabIndex`, Pfeiltasten, Pos1, Ende aus [tabs.ts](../../client/src/tabs.ts), Zahl `count` und Punkt `attention` mit Text für
  Vorleser), `TabPanel` (erst beim ersten Öffnen eingehängt, dann nur verborgen, damit Entwürfe den Wechsel überleben;
  `keepMounted` hängt sofort ein) und `useStoredTab` (Wahl je Sitzung, frühere Kennungen über `migrate`). Ein Sprung
  nennt den Reiter als `seite:reiter` (`navigate('wartung:geraete')`): Die Reiter, in die gesprungen werden kann, stehen
  in `PAGE_VIEWS` (nav.ts, mit Beschriftung; nav.ts importiert zur Laufzeit nichts aus dem Client, weil
  scripts/browser-check.mjs es mit Node lädt), App.tsx setzt einen `ViewJump` ([viewJump.tsx](../../client/src/viewJump.tsx)), und
  `useStoredTab(…, { page })` wählt ihn, auch bei offener Seite. `unterlagen:ordner` bleibt die Ansicht „Nach Kostenart“
  (`categoryJump`). Ein Schritt einer Anleitung nennt den Reiter mit `view` (shared/guides.ts); Knopf „Zu Seite · Reiter
  →“ (`guideStepLabel`), Ziel `guideStepTarget`. S36 prüft jedes Ziel aus Anleitungen, `RENAMED` und `PAGE_VIEWS`; ein
  Schritt auf eine Seite mit Reitern muss den Reiter nennen (nav.test.ts).
- **Einstellungen in Reitern** (#991, Schritt 2, [settingsTabs.ts](../../client/src/settingsTabs.ts)): Vermieter & Briefe,
  KI-Belegauswertung, Daten & Sicherung (mit den Rechtswerten), Verlauf, Zugang & Geräte, Über Mietfuchs; gemerkt je
  Sitzung (`mietfuchs.einstellungen.reiter`), Panels erst beim Öffnen eingehängt. Ein Sprung auf eine Karte (`section`)
  setzt erst den Reiter (`tabOfSection`), hervorgehoben wird, wenn er offen ist (`ready` von `useSectionJump`). Die
  Kontextzeile nennt das Objekt nur im Reiter „Verlauf“; dort nennt es auch der Filter („Nur „…““), die Einleitung folgt
  dessen Wahl (#999). Im Reiter „Zugang & Geräte“ steht, solange Mietfuchs nur auf
  diesem Rechner ohne Passwort läuft (nicht im Fenster, ohne Heimnetz- und Verbindungskarte), die Karte „Weitere Geräte“
  (`SecondDeviceCard`, #1004) mit dem Link `SECOND_DEVICE_URL` (shared/support.ts, Anker geprüft in issue-templates.test.ts). Die vier Vorlagen stehen als Karte „Vorlagen für Schreiben“
  mit je einer Zeile ([TemplateRow.tsx](../../client/src/components/TemplateRow.tsx): Name, Stand, „Bearbeiten“ mit dem Namen für
  Vorleser); was eine Vorlage ist, sagt ihr Fenster. Seitentests wählen den Reiter vorher über sessionStorage.
- **Stammdaten in Reitern** (#991, Schritt 3, [stammdatenTabs.ts](../../client/src/stammdatenTabs.ts)): Objekt (Karte, Weitere
  Objekte, Zeitraum), Wohnungen, Mietverhältnisse, Heizung; Zahl an Wohnungen und Mietverhältnissen. Ohne Wohnung beginnt
  die Seite im Reiter „Objekt“, sonst in „Mietverhältnisse“; gemerkt je Sitzung (`mietfuchs.stammdaten.reiter`). Ein
  Sprung (`focus`) wählt erst den Reiter (`stammdatenTabOf`), die Karten bekommen ihn erst, wenn der Reiter offen ist.
  Formulare (Mieterwechsel, Import, Fenster eines Mietverhältnisses aus einem Sprung) hängen außerhalb der Panels. Die
  Tabelle der Mietverhältnisse zeigt den heutigen Wert und die nächste Stufe (`scheduleText`, `prepaymentNow`, Stichtag
  `scheduleDay`: heute, nach dem Auszug der letzte Tag). Ein geänderter Name im Formular warnt (`nameChanged`,
  `NAME_CHANGE_WARNING`) und bietet „Mieterwechsel stattdessen“. Seltene Aktionen (Archivieren, Mieterwechsel …) stehen
  im Menü „Mehr“ (`ActionMenu`); gelöscht wird im Fenster „… bearbeiten“ (siehe „Löschen im Fenster“). Längere Erklärungen hinter ⓘ ([InfoTip.tsx](../../client/src/components/InfoTip.tsx),
  Popover über `usePopover`, Name = Frage). Seitentests wählen den Reiter vorher über sessionStorage.
- **Mietkonto und Kosten in Reitern** (#991, Schritt 4, [mietkontoTabs.ts](../../client/src/mietkontoTabs.ts)): Gastseiten
  [MietkontoReiter.tsx](../../client/src/pages/MietkontoReiter.tsx) (Zahlungen, Kontoauszug, Kautionen) und
  [KostenReiter.tsx](../../client/src/pages/KostenReiter.tsx) (Positionen, Überblick & Vorjahr; „Kosten je Wohnung“ war von #1010 bis
  #1128 ein dritter Reiter und ist jetzt ein Bericht, `kosten:wohnungen` leitet über `RENAMED` dorthin, eine gemerkte
  Wahl `wohnungen` fällt auf die Positionen); die bisherigen Seiten Mietkonto,
  Kontoauszug, Kosten und Uebersicht sind der Inhalt ihres Reiters und rendern mit `embedded` keinen Seitenkopf. Titel,
  Untertitel und Kontextzeile setzt die Gastseite je Reiter (Zahlungen `calendar`, Kontoauszug `none`, Kautionen
  `property` bzw. bei „Alle Objekte“ `none`); die Knöpfe behält die eingebettete Seite samt Zustand und stellt sie mit
  [TabActions.tsx](../../client/src/components/TabActions.tsx) (Portal) in den Kopf, nur solange ihr Reiter offen ist. Alte Ziele
  `kontoauszug` und `uebersicht` leiten über `RENAMED` weiter. Ein Sprung ins Mietkonto öffnet „Zahlungen“, jeder Sprung auf die Seite
  Kosten (auch `receiptStart`, `workStart`) die Positionen (`kostenTabOf`); nur der Reiter, in dem das Ziel liegt, bekommt `focus`. Gemerkt je Sitzung
  (`mietfuchs.mietkonto.reiter`, `mietfuchs.kosten.reiter`).
- **Seitenleiste** (#991, Schritt 5, `NAV` in nav.ts): Cockpit, dann „Laufend“, „Jahresabschluss“, „Haus & Verträge“, „Berichte“ (ohne Überschrift, mit Linie abgesetzt: `divider`, `.nav-divider` in tw.css, #1128);
  Einstellungen und Hilfe in der Gruppe `foot` (`nav-foot`, abgesetzt über dem Fuß). Liniensymbole als Kennung
  (`NAV_ICONS`), gezeichnet in [NavIcon.tsx](../../client/src/components/NavIcon.tsx) (eigene Zeichnung, kein Paket), auch in der
  unteren Leiste am Handy. Am Eingang die Zahl aus `useInboxCounts` ([useInboxCounts.ts](../../client/src/useInboxCounts.ts), dieselbe
  wie im Verweis der Seite Kosten und am Eingang, `inboxOpen`), in App.tsx außerhalb des Fragments, neu gefragt bei jedem
  Seitenwechsel und sobald ein Eintrag der Warteschlange fertig ist; Name für Vorleser „Eingang, 2 offen“.
- **Seite „Berichte“** (#1099, bis #1128 „Auswertungen“, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md,
  [pages/Berichte.tsx](../../client/src/pages/Berichte.tsx)): eigener Eintrag nach „Haus & Verträge“ (nicht im Jahresabschluss, Belegung
  und Müllmeldung braucht man das ganze Jahr), alte Kennung `auswertungen` über `RENAMED`; rechnet nichts.
  **Regel (#1128):** Ein Bericht wird nur gelesen, gedruckt oder exportiert und gehört hierher; eine Arbeitsansicht (man
  ändert dort etwas) bleibt auf ihrer Seite.
  Verzeichnis [reports.ts](../../client/src/reports.ts) (`REPORT_GROUPS`, `REPORTS`, `reportSections`): Einträge `report` öffnen
  mit „Ansehen“ in der Seite; die Anlage V (`link`, eine Arbeitsansicht) hat ihre Kachel unter „Steuer“ mit „Zu … →“ (`whereOf`).
  `fits` nennt den Grund statt des Knopfs. Das Fenster „Mieterhöhungen im Überblick“ öffnet aus „Bearbeiten“ des Berichts das
  Sprungziel `{ kind: 'drawer', drawer }` (`useDrawerTarget` in focus.ts).
  **Seit #1128 Schritt 3 hier**: „Kosten je Wohnung“ (`costsByUnit`, vorher Reiter der Kosten), „Ergebnis je Mieter“
  (`tenantResults`, vorher Fenster der Abrechnung; `tenantResultsAll` ist seit #1144 nur noch ein Sprungziel, das es mit „Alle
  Objekte“ öffnet), „Belegung“ und
  „Müllmeldung“ (`occupancy`, `wasteReport`, vorher Fenster im Reiter „Wohnungen“). Ihre Knöpfe an den alten Orten
  rufen `navigate('berichte:<Kennung>')`; die früheren Sprungziele (`drawer` `tenantOverview`, `tenantOverviewAll`,
  `occupancy`, `wasteReport`, `section` `costsByUnit`) gibt es nicht mehr. Einstellungen (Vermieter im Kopf des Blatts
  „Ergebnis je Mieter“) bekommt ein Bericht als `settings` in `ReportViewProps`.
  Ein neuer Bericht ist ein Eintrag `report` plus Baustein in `REPORT_VIEWS` ([reportViews.tsx](../../client/src/reportViews.tsx))
  und eine Ansicht in `PAGE_VIEWS.berichte` (nav.ts, Kennung = `ReportViewId`, Beschriftung = Titel der Kachel,
  reports.test.ts); ohne Gruppe unter „Neue Berichte“, das ohne Eintrag fehlt. **Seit #1128 kein Seitenfenster**: Der
  Baustein zeichnet [ReportFrame.tsx](../../client/src/components/ReportFrame.tsx) („← Alle Berichte“, Titel mit Fokus beim Öffnen,
  Drucken und CSV rechts, Inhalt in einer Karte), die Seite zeigt ihn statt der Kacheln über die ganze Breite; zurück
  bekommt der Knopf der Kachel den Fokus (`data-report-view`). `berichte:<Kennung>` springt hinein (`useViewJump`), auch
  aus der Suche (schon offen: Fokus auf den Titel); passt der Bericht nicht zum Bestand (`fits`), zeigt der Sprung die
  Kacheln mit dem Grund. Der aus der Kachel geöffnete Bericht ist je Sitzung gemerkt (`mietfuchs.berichte.bericht`) und
  übersteht den Wechsel von Objekt und Zeitraum; einer aus einem Sprung nicht, sonst landete ein späterer Klick auf
  „Berichte“ in ihm. Ohne Knopf an der Kachel geht der Fokus zurück auf den Seitentitel. Sind im Bericht
  Objekte gewählt, nennt sie die Kontextzeile (`place` am `PageHeader`). Eine
  Wahl im Bericht (Jahr, Objekte) ist Ansicht, kein Pflichtfeld (S25) und kein offenes Formular.
  **Gemeinsame Leiste** (#1144, Entwurf docs/superpowers/specs/2026-12-22-berichte-filter-design.md): Jeder Bericht hat einen
  Eintrag in [reportSources.ts](../../client/src/reportSources.ts) (Zählweise, Zeitraum, Filter, Gruppen, `filterFrom` für „Filter“
  schon unter zehn Zeilen); der Wächter listGuard.test.ts verlangt die Leiste mit Drucken und CSV und keinen eigenen Druckweg. Der Bericht nimmt `useReportSelection(<Kennung>)`, lädt mit
  `useReportParts` je Objekt die vorhandene Route, engt in einem reinen Modul ein (Muster costsByUnitView.ts, occupancyView.ts,
  tenantResultsView.ts, vacancyReportView.ts) mit `sel.applied`, nie `sel.filter` (sonst wirkte eine graue Marke),
  und zeichnet `ReportBar` und `ReportFailures`; Kopf des Blatts, Dateiname und Meldung kommen aus
  reportOutput.ts. Was gezeigt wird, geht durch `useWhenFresh`: Sonst stünde beim Wechsel der Objekte kurz die Summe der
  alten Auswahl unter der neuen Überschrift. Drucken und CSV sind gesperrt, bis alles da ist.
  Nichts rückt, weil geladen wird (#1273): Beim ersten Laden zeigt der Rahmen nur Objekt und Jahr (tables.css, `report-card`),
  außer der Filterbereich war schon offen; beim Nachladen hält die Leiste den Platz ihrer Knöpfe und des Grunds. Den Zustand hält die Seite
  (`useStoredReportFilter`, `mietfuchs.berichte.filter`, je Sitzung); ein Sprung von außen setzt ihn zurück.
  **Gespeicherte Ansichten** (#1147, Regeln in [reportViewState.ts](../../client/src/reportViewState.ts), Bausteine in
  [SavedReportViews.tsx](../../client/src/components/SavedReportViews.tsx)): Tabelle `report_views`, `GET/POST/PUT/DELETE /api/report-views`
  ohne Objekt. Der Server prüft nur die Gestalt; welche Merkmale es gibt, weiß die Oberfläche. Gespeichert wird, was im Bericht wirkt
  (`settingsOf`), geöffnet, was es noch gibt; alles andere nennt `missing` (gelöschtes oder archiviertes Objekt, Unbekanntes aus einer
  neueren Fassung), eine Kostenart ohne Kosten `emptyCosts`. Ist kein Objekt übrig, bleibt die Wahl leer, statt auf das gewählte zu
  fallen, auch wenn nur noch ein Haus da ist (`offersProperties`: dann gibt es „Objekte“ trotzdem). Mit einem Haus wird dieses
  gespeichert, ohne Frage; „Alle“ merkt sich in Berichten ohne archivierte Objekte, welche dabei waren (`known`), um ein fehlendes zu nennen. Ohne eigenes Jahr ist die Ansicht mitgehend (`default`), ein im Bericht gewähltes schlägt das Fenster als festes vor. Was ein
  Bericht außerhalb des Filters zu wählen gibt und seine Zahlen ändert, steht in `REPORT_CHOICES` (storedChoice.ts, Wächter
  reportChoices.test.ts); gespeichert wird, was er zeigt, beim Zähltag nur ein anderer als die Vorgabe. Welche Ansicht offen ist, gilt je Sitzung
  (`mietfuchs.berichte.ansicht`) und endet mit Kachel, Sprung und „← Alle Berichte“; die eigene Auswahl von vorher (`keepOwnSelection`, `mietfuchs.berichte.eigene`) gilt dann wieder, auch nach dem Speichern.
  Am Handy nennt der angeheftete Kopf im offenen Bericht dessen Kontextzeile (`own` am `PageHeader`, pageContext.tsx),
  der Knopf „wechseln“ weiter die Seitenleiste. Was ein Feld der Leiste schon zeigt (Jahr, „Alle Objekte“), hat keine Marke.
  Die Dateien bauen die Module `shared/*Csv.ts`, für Seite und Route dieselbe Funktion;
  client/src/reportCsv.test.ts, historyCsv.test.ts und periodCsv.test.ts halten die Bytes der Datei eines Objekts von vor dem Umzug fest.
  **Mehrere Jahre** (`time: 'years'`): `sel.range` (null = alle), das Feld bekommt die Jahre mit Zahlen vom Bericht (`dataYears`) und
  zeigt die Wahl selbst, also ohne Marke. Reihenfolge: erst Objekte zusammenlegen, dann vergleichen oder das Mittel bilden, zuletzt
  auf die Jahre kürzen. Eine Tabelle, die über eine Seite reichen kann, trägt ihren Titel im Kopf (`headed` an `PrintSection`).
  Je Objekt ein `ReportSection`, ab fünf Objekten zugeklappt mit einer Zahl und der Zahl der Hinweise, `ReportSections` darum mit
  „Alle öffnen/schließen“. Zeiten vor dem Eigentumsübergang bleiben gezählt und sind oben benannt (`ownershipNotes`); Blatt und Datei sind immer vollständig.
  **„Überschuss je Objekt über die Jahre“** (#1100, `surplus`, Gruppe `steuer`,
  [SurplusYearsReport.tsx](../../client/src/components/SurplusYearsReport.tsx), Logik in [surplusView.ts](../../client/src/surplusView.ts) und
  shared/surplusYears.ts): lädt `GET /api/tax/overview/years` einmal (installationsweit) und wählt nur aus. Mehrere Objekte
  addiert `surplusRows` aus ihren Zellen, über alle Schlüssel von `SurplusSums` (eine neue wahlfreie Zahl geht so in jeder Summe
  auf); über alle Objekte gleich `totals` (Invariante). Vorgabe ohne Gruppen (`ungrouped`). Fehlt der Summe ein Objekt, hat das Jahr
  und das folgende keine Veränderung; ließ sich keins rechnen, stehen Striche. Je Jahr „Steuer {Jahr} ansehen“
  (`useSwitchCalendarYear`, bei einem anderen Objekt `useSwitchPropertyYear`; aus einer Summe mit Sprungziel
  `section`/`taxOverview` auf die Karte „Alle Objekte {Jahr}“, Steuer.tsx nimmt dafür `focus`). Datei: shared/surplusCsv.ts.
- **Berichte zu Arbeitsseiten** (#1145: `costsOverview`, `settlementClaims`, `rentIncreases`, `deposits`, #1146: `openItems`, `rentIncome`; Logik in
  [costsOverviewView.ts](../../client/src/costsOverviewView.ts), [settlementClaimsReportView.ts](../../client/src/settlementClaimsReportView.ts),
  [rentIncreaseReportView.ts](../../client/src/rentIncreaseReportView.ts)): vorher nur Links. Sie teilen die Rechnung mit ihrer
  Arbeitsseite (`compareCosts` in costComparison.ts, `claimsForYear` und `claimView`, `overviewViewRows` und die Zellen `capLines` …), und
  die Dateien der letzten beiden entstehen aus der `TableSpec` der Arbeitsseite. Tabellen beschreibt reportList.ts einmal für Bildschirm
  ([ReportTable.tsx](../../client/src/components/ReportTable.tsx)) und Blatt (`printTable`). „Bearbeiten“ (`EditButton`) wechselt erst Objekt
  und Zeitraum, dann die Seite. Kosten: Ein Objekt ohne Kosten im Jahr zählt auch mit seinem Vorjahr nicht, fehlt einem das Vorjahr
  oder sind Zeitraum und Vorzeitraum nicht vergleichbar (`periodMismatch` in shared/period.ts: gleich lang und gleicher Beginnmonat, die eine Regel für alle Berichte),
  gibt es über alle keine Veränderung. Je Zeitraum, der im Jahr beginnt, ein
  `CostsPart` (wie „Ergebnis je Mieter“), Zeilen heißen deshalb `Objekt|Zeitraum`; ist einer davon zugleich der Vorzeitraum des anderen (`doubled`), entfällt die Summe „davor“; mit einem Filter nach Kosten entfallen die Anteile, denn die Abrechnung kennt sie nur für alle
  Kosten. Mieterhöhungen: ohne Vergleichsmiete und ohne den gemerkten Mindestbetrag, der sonst still den Stand änderte.
  Offene Posten ([openItemsView.ts](../../client/src/openItemsView.ts)) und Mieteinnahmen
  ([rentIncomeView.ts](../../client/src/rentIncomeView.ts)) lesen `ledgerTableRows` wie das Mietkonto. Offene Posten: Die Miete zerlegt
  `RentStatement.open` (je Mieter im Rückstand ein Abruf), denn die Monate des Mietkontos kennen nur das laufende Jahr; die Summe bleibt
  der Rückstand. Eine Ratenvereinbarung ist kein eigener Posten, je offener Rate steht eine Zeile mit ihrem Tag (`rateSlices`);
  fällig ist genau, was der Server überfällig nennt (`overdueCents`), nie ein eigener Vergleich mit dem Tag der Rate.
  Guthaben stehen in einer eigenen Tabelle und mindern nichts (§ 388 BGB). Kennt Mietfuchs die Mieten eines Objekts nicht (`RentState`), steht ein Strich. Mieteinnahmen: ohne Wahl nur das Jahr der Seitenleiste
  (`oneYear`), jedes weitere lädt sein Mietkonto nach. Über Jahre addiert werden Vereinbartes und Gezahltes, nie der Rückstand, denn er
  enthält die Jahre davor. Die Monate zählen bis zum 31.12. ihres Jahres, der Unterschied zum Gezahlten des Jahres steht als `otherCents` in einer eigenen Zeile. `monthFacts` ist die einzige Stelle, die einen
  Monat in Worte fasst; `isElsewhereMonth` (ledgerView.ts) trennt „nicht erfasst“ von „in einem anderen Programm“,
  `isAfterTransfer` die Monate nach einem Verkauf (Satz je Objekt: `rentTransferNote`). Ohne `withMonths` nur die Summen je Mieter. Kautionen
  ([depositsReportView.ts](../../client/src/depositsReportView.ts)) teilt Zeilen, `depositTotals` und `depositTotalsText` mit dem Reiter.
- **Objektvergleich** (#1146, `comparison`, [ComparisonReport.tsx](../../client/src/components/ComparisonReport.tsx), Logik in
  [comparisonView.ts](../../client/src/comparisonView.ts)): je Objekt eine Zeile mit den Zahlen aus fünf Berichten, geholt mit deren
  Funktionen (`sumAt`, `propertyTable`, `vacantUnits`, `sumYears`, `addSurplus`), nie mit einer eigenen Rechnung. Die Spalten zählen
  verschieden (Tag, Abrechnungsjahr, Kalenderjahr) und sagen es im Kopf (`counts: 'each'`). Erst ab zwei nicht archivierten Objekten
  (`ReportFit` `'hide'`), ohne Wahl gelten alle (`compares`). Jede Spalte lädt für sich; `cost-per-area` zuletzt, weil es am längsten
  rechnet. `onOpenReport` öffnet den Bericht hinter einer Spalte mit denselben Objekten und demselben Jahr und leert den übrigen Filter.
- **Rendite und Geldfluss** (#1148, `propertyReturn`, [PropertyReturnReport.tsx](../../client/src/components/PropertyReturnReport.tsx), Logik in
  [propertyReturnView.ts](../../client/src/propertyReturnView.ts)): lädt `GET /api/property-return` je Objekt
  ([propertyReturn.ts](../../server/src/propertyReturn.ts)). Die Miete kommt aus `monthSollWithVat` wie im Mietkonto, ohne die
  Umsatzsteuer, und nur aus der Besitzzeit (`ownedWindow`, `rentTransferFrom`). Geteilt und addiert wird einmal in
  shared/propertyReturn.ts, für Ansicht, Blatt und Datei: Beträge, nie Prozente, und ohne Kaufpreis zählt ein Objekt auch mit seiner Miete
  nicht. Der Kaufpreis des vermieteten Teils gilt für die letzte Aufteilung mit Eigennutzung; war sie anders oder wechselt sie im Jahr, steht
  der Grund statt einer Rendite. Vor dem ersten Mietverhältnis zählt ein Jahr nur mit einer
  Erfassung (Zahlung oder Kostenposition, `ownCosts`; was nur vor dem Übergang floss, zählt nicht) als Leerstand mit 0 €, sonst ist die Miete unbekannt (`noTenancy`, ebenso `noRent` bei
  einem Mietverhältnis ohne Kaltmiete) und das Objekt zählt in der Summe nirgends; `mergeGaps` fasst solche Jahre für die Ansicht zusammen, die
  Datei nennt jedes. Was der Summe fehlt, nennt sie (`invariant-rendite.test.ts`). Gelesen werden die Angaben nur hier. Weitere Kennzahlen bekommen Spalten am Ende.
  Der **Geldfluss** ([cashFlow.ts](../../server/src/cashFlow.ts)) zerlegt je Jahr den gemerkten Bericht der Steuer (`taxReportOf`) in Zeilen, statt
  neu zu rechnen: Ausgang sind `income.paidCents` und `expenses.totalCents`, jede Position steht in genau einer Zeile
  (`invariant-geldfluss.test.ts`). Ohne Zuordnung erkennt Finanzierung nur der Text (`looksLikeFinancing`, mit eigenen Mustern, die den
  Vorschlag der Kostenart nicht ändern), deshalb mit Betrag und Sprung zur Position. Eine Zuordnung (`cost_item_financing`,
  [FinancingDrawer.tsx](../../client/src/components/FinancingDrawer.tsx)) geht vor dem Text und vor „vor dem Übergang bezahlt“: `interest` fällt
  heraus, weil der Jahreswert der Bank zählt, `other` geht nach den Raten einmal ab, `none` bleibt bei den Kosten. **Nach Raten** rechnet
  `afterOf` (shared/cashFlow.ts) mit den Anteilen aus [loanFlow.ts](../../server/src/loanFlow.ts); fehlt ein Jahreswert, ist das Ergebnis unbekannt und nicht 0.
  Je Jahr trägt `source` die Herkunft (Bank oder Schätzung). Geld vor dem Übergang beim Kauf hat seine Zeile und sein
  Jahr, zählt aber nicht: Wer gezahlt hat, weiß Mietfuchs nicht. Hinweise kürzen lange Namenslisten (`nameList`), die Datei nennt alle.
  Zeilen, Summen und Sätze stehen in [shared/cashFlow.ts](../../shared/cashFlow.ts), die Tabellen in
  [cashFlowView.ts](../../client/src/cashFlowView.ts). Eine neue Zeile gehört in `INCOME_LINES` oder `COST_LINES`, dann zählt sie überall mit.
- **Verbrauch je Wohnung** (#1147, `consumption`, [ConsumptionReport.tsx](../../client/src/components/ConsumptionReport.tsx), Logik in
  [consumptionView.ts](../../client/src/consumptionView.ts)): lädt `GET /api/unit-consumption/:period` je Objekt und Zeitraum wie
  `costsOverview`. Je Zählerart eine Tabelle, Hauszähler in einer eigenen und in keiner Summe. Eine Summe gibt es nur je Objekt, bei
  gleicher Einheit und wenn jede Zeile `full` ist, nie bei `hkv` und `sonstig`; die Veränderung entsteht aus den gerundeten, gezeigten Zahlen
  und braucht vergleichbare Zeiträume (`periodMismatch`).
  Die Kachel braucht einen Zähler (`useMeterStock`); bis zur Antwort und nach einem Fehler gilt einer als vorhanden. Ein Hinweis zum
  Datenschutz steht nicht auf dem Blatt: Der Bericht ist für den Vermieter, wie die übrigen Berichte mit Namen von Mietern.
- **Zähler** (#1262, `meters`, [MetersReport.tsx](../../client/src/components/MetersReport.tsx), Logik in
  [metersReportView.ts](../../client/src/metersReportView.ts)): ohne eigene Route aus Zählern, Ablesungen, Einheiten, Mietverhältnissen und
  Heizanlagen je Objekt. Hauptzähler und leere Wohnung sind **ein** Merkmal (`meterPlace`, je Zähler genau ein Wert), weil Werte eines
  Merkmals mit Oder und Merkmale untereinander mit Und verknüpft sind. Leer heißt `occupancyRows(…).free` heute, ausgebaut `isRetired` wie im
  Ableseformular; ein eigenes Merkmal dafür gibt es am Zähler nicht. Die Spalten zum Eintragen (`PrintColumn.fill`) stehen nur auf dem Blatt.
- **Betriebskosten je m² im Verlauf** (#1101, `costPerM2`, [CostPerAreaReport.tsx](../../client/src/components/CostPerAreaReport.tsx),
  Logik in [costPerAreaView.ts](../../client/src/costPerAreaView.ts)): lädt `GET /api/cost-per-area` je Objekt. Diagramm der
  Betriebskosten je m² (nur Zeiträume mit Fläche), Tabelle je Zeitraum mit der Veränderung als zweiter Zeile (als eigene Spalten
  passte das Blatt nicht), Tabelle je Kostenart, Gründe je Zeitraum als Zeile darunter (`periodNotes` in shared/costPerArea.ts, dieselben
  wie in der CSV). Ein laufender Zeitraum heißt „läuft noch“ und hat keine Veränderung in Prozent. Mehrere Objekte: je Abrechnungsjahr
  Summe der Kosten durch Summe der Flächen, nie das Mittel der €/m²; fehlt einem Objekt die Fläche, ein Strich mit Grund. Im Druck je
  Kostenart die letzten sechs Zeiträume (Fall `betriebskosten-je-m2`). Datei: shared/costPerAreaCsv.ts.
- **Miete im Verlauf** (#1107, `rentHistory`, [RentHistoryReport.tsx](../../client/src/components/RentHistoryReport.tsx), Logik in
  [rentHistoryView.ts](../../client/src/rentHistoryView.ts)): lädt `GET /api/rent-history` je Objekt. Linien je Wohnung der Kaltmiete
  je m² (eine Lücke ist `null`, die Linie bricht ab), darunter die Tabelle, zugleich die des Diagramms (`table` an `Chart`, damit keine
  zweite dasteht); Spaltenkopf das Jahr (`columnHead`), Beschriftung der Zelle der Tag (`columnLabel`). Nach Wohnfläche gefiltert
  entsteht der Abstand neu (`spreadsOf`). Mehrere Objekte: Durchschnitt je Stichtag aus Summe der Mieten und Summe der Flächen, nur
  Zellen mit `inSpread`, Zimmer getrennt; der Tag des Übergangs eines archivierten Objekts ist kein gemeinsamer Stichtag und steht nur
  in seinem Abschnitt. Im Druck die letzten fünf Jahre und heute (Fall
  `miete-im-verlauf`). Datei: shared/rentHistoryCsv.ts.
- **Ergebnisse der Abrechnungen über die Jahre** (#1109, `resultHistory`,
  [ResultHistoryReport.tsx](../../client/src/components/ResultHistoryReport.tsx), Logik in
  [resultHistoryView.ts](../../client/src/resultHistoryView.ts)): bewusst anders benannt als „Nachzahlungen und Guthaben je
  Jahr“ (was davon beglichen ist, je Kalenderjahr). Lädt `GET /api/result-history` je Objekt. Balken Nachzahlungen und Guthaben,
  Summen je Zeitraum mit Stand und Deckung, je Mieter das Ergebnis in Worten (`resultText`), ohne Ergebnis der Grund. Ein Filter lässt
  einzelne Abrechnungen einer Zelle weg (`narrowResults`); dann gilt auch der Vergleich mit der Monatsrate nicht mehr. Die Deckung
  entsteht immer aus den addierten Beträgen. Der Hinweis nach § 560 Abs. 4 BGB (bei Gewerbe „nach Ihrem Vertrag“, kein Rat) steht nur,
  wo sein jüngster Zeitraum gezeigt ist. Mehrere Objekte: je Jahr, in dem der Zeitraum beginnt; ein abweichendes Abrechnungsjahr ist
  genannt. Im Druck je Mieter die letzten fünf Zeiträume (Fall `ergebnisse-ueber-die-jahre`). Datei: shared/resultHistoryCsv.ts.
- **Instandhaltung je Objekt** (#1110, [MaintenanceHistoryReport.tsx](../../client/src/components/MaintenanceHistoryReport.tsx), Texte
  und Zeilen in [maintenanceHistoryView.ts](../../client/src/maintenanceHistoryView.ts)): Baustein `maintenance` in `REPORT_VIEWS`,
  Kachel unter „Was kostet mein Haus?“ (ab einer Wohnung). Lädt `GET /api/maintenance-history` je Objekt (Server:
  server/src/CLAUDE.md), rechnet nichts neu: `Chart` gestapelt je Jahr, Tabelle je Jahr mit Werbungskosten und Satz zur Abweichung
  (`taxNote`), das Mittel als Satz ohne Empfehlung einer Höhe, Tabelle je Einheit, je Jahr ein `<details>` mit Arbeiten und
  Positionen. Ein Jahr mit Fehler hat Striche, nie 0. Ein Filter lässt Positionen weg (`narrowHistory`), aber nie Jahre: Sie sind der
  Nenner des Mittels. Werbungskosten gibt es nur für das ganze Objekt, gefiltert ein Strich mit Satz. Über mehrere Objekte je m²
  nur in Jahren, die jedes hat, und ein Mittel nur, wenn dieselben Jahre zählen (`averageOver`; angebrochene Jahre an Eigentumsübergang und Archivierung zählen nie, `fullYears`).
  Im Druck je Einheit die letzten acht Jahre mit Satz (Fall
  `instandhaltung` in scripts/print-width-views.mjs). Datei: shared/maintenanceHistoryCsv.ts.
- **Text-Regeln** (#991, Schritt 7, Konzept Abschnitt 4): Der Satz direkt unter der Überschrift einer Karte ist eine
  Zeile, höchstens 140 Zeichen Text (Wächter S37 in uiRules.test.ts, gemessen ohne `{…}` und ohne den Inhalt eines ⓘ).
  Was darüber hinaus erklärt, steht hinter ⓘ ([InfoTip.tsx](../../client/src/components/InfoTip.tsx)), darunter in der Karte oder im
  Fenster, das der Knopf öffnet; Aufforderung, Betrag, Frist und Folge bleiben offen. Ein Satz, der nur sagt, was der
  Knopf daneben sagt, entfällt. Kein `title` an einem Knopf, der gesperrt sein kann (S38): Der Grund steht sichtbar
  daneben, ein Knopf mit Symbol ohne Wort trägt `aria-label`.
- **Eine Warteschlange der KI-Auswertung für die App** (#490, [evaluationQueue.ts](../../client/src/evaluationQueue.ts)):
  `EvaluationQueueProvider` liegt in App.tsx außerhalb des Fragment-Schlüssels, eine Auswertung überlebt also Seiten-,
  Objekt- und Zeitraumwechsel. Jeder Eintrag trägt Objekt, Jahr und Zeitraum des Hochladens und, sobald bekannt, den
  Namen des Belegs (`file`); der Eingang zeigt die seines Objekts und Zeitraums (`belongsTo`), die übrigen nennt
  `OtherQueueEntries` mit Sprung (`useSwitchTo`; Einträge gelöschter Objekte und was die Seite schon als Karte zeigt,
  zählen nicht). **Ein abgelegter Beleg ist gespeichert, bevor er ausgewertet wird**: `addFiles` lädt jede
  Datei über `/api/upload` hoch (Objekt und Jahr des Eintrags, also die des Ablegens, auch nach einem Wechsel mitten im
  Stapel), der Reihe nach und unabhängig von der laufenden Auswertung (`pumpStore`); ausgewertet wird danach der
  gespeicherte Beleg (`existingFile`), wie bei „Per KI auswerten“ (`addStored`). Hängt die KI, wird abgebrochen, der Tab
  geschlossen oder neu geladen, geht von einem gespeicherten Beleg nur die Auswertung verloren; er steht unter „Ohne
  Position“. **Nicht „sofort“**: Ein Beleg, dessen Upload aussteht, liegt nur im Browser. Ein wartender Eintrag sagt
  deshalb, wie weit er ist („wartet auf das Speichern …“, „wird gespeichert …“, „gespeichert, wartet …“,
  `waitingLabel`), der Text der Ablage nennt „gespeichert“ als Zeichen, und `unsaved` fragt beim Schließen des Tabs,
  solange etwas wartet. Ein abgebrochener oder gescheiterter Eintrag sagt, wo sein Beleg liegt (`storedNote`), **nach dem
  Bestand der Seite, nicht aus der Erinnerung der Schlange** (`storedPlaces`; im Eingang die Karten unter „Ohne
  Position“): unter „Ohne Position“, ein schon als Zählerfoto
  erkanntes Bild im Ordner unter „Zählerfotos“, sonst (gelöscht, zugeordnet, gebucht, neu ausgewertet) kein Satz;
  `addStored` räumt den alten Eintrag desselben Belegs. Eine leere Datei (0 Byte) wird nicht hochgeladen, sondern ist
  ein Fehler mit Satz. Ein PDF, das der Browser nicht lesen kann (beschädigt, Passwort), ist dagegen jetzt gespeichert
  und steht mit dem Fehler und unter „Ohne Position“ (vorher ging es gar nicht hoch; lieber einer zu viel). Ein
  gescheiterter Upload (auch ein Kontoauszug, 422) ist der Fehler dieses einen Eintrags, die übrigen laufen weiter.
  „Aus der Liste nehmen“ an einem wartenden, gespeicherten Beleg lässt ihn als „abgebrochen“ stehen (der Beleg bleibt), vor dem
  Upload verschwindet der Eintrag. Seitentests beantworten `/api/upload` mit `uploadAnswer` (testing/storedUpload.ts).
  Dasselbe gilt ohne Warteschlange für die Karten „Lieferungen“ und „Messdienstabrechnung auslesen“ der Seite Heizkosten
  (#690, `storeReceipt` in aiUpload.ts): erst `/api/upload`, dann die Auswertung mit `existingFile`; endet sie ohne Grund
  vom Server (abgebrochen, Verbindung weg), steht `STORED_NOT_EVALUATED` mit „Erneut versuchen“ da. „Schließen“ unter dem
  Vorschlag der Messdienstabrechnung fragt, solange Positionen, CO₂-Angaben oder die Ermittlung des Warmwassers nicht
  übernommen sind (`onOpenParts` von ServiceImportReview), und nennt die Teile.
  Beide werten über `/api/intake` aus, Kosten mit `docType=rechnung` (keine Frage nach der Belegart;
  Zählerfotos erkennt der Eingang, dort „Als Rechnung auswerten“). `addFiles` ergibt die Zahl übergangener Dateien;
  jede Ablage nennt sie mit `SKIPPED_FILES` (belegeView.ts). Weder eine laufende Auswertung noch ein erkannter Zählerstand
  melden sich bei `useOpenForm`, beides überlebt den Seitenwechsel; beim Schließen des Tabs fragt `unsaved`.
  Verlassen der Seite räumt Erledigtes (`sweep`); die Datei bleibt nur bis zur Auswertung im Browser, ein neuer
  Versuch holt den gespeicherten Beleg vom Server. Ohne Provider (Seitentests) hat die Seite eine eigene Schlange; eine
  ausgehängte Schlange beginnt nichts mehr (`closed`), wieder eingehängt (StrictMode) läuft sie weiter (`open`).
- **Seite „Eingang“** (#802 PR 3, vorher Seite „Belege“ mit zwei Reitern, #490; [pages/Eingang.tsx](../../client/src/pages/Eingang.tsx)
  mit Seitenkopf, darunter [pages/Belege.tsx](../../client/src/pages/Belege.tsx) mit `view="eingang"`, Logik in
  [belegeView.ts](../../client/src/belegeView.ts)). `Belege` zeigt genau eine Ansicht (`view`, Pflicht): `eingang` auf der Seite
  Eingang, `ordner` in den Unterlagen als Ansicht „Nach Kostenart“ (App.tsx setzt `<Belege view="ordner">` als
  `categoryView` ein; ohne Seitenkopf, Objekt und Jahr nennt `belege-context`). `unterlagen:ordner` führt dorthin
  (`splitTarget` ergibt `unterlagen` mit `view: 'ordner'`, App.tsx setzt `categoryJump`, die Seite verbraucht ihn mit
  `onCategoryJumpDone` wie `focus`); einmal geöffnet bleibt der Ordner eingehängt und wird nur verborgen, damit seine
  Entwürfe den Wechsel der Ansicht überleben. Alte Ziele (`belege`, `belege:eingang`, `belege:ordner`, `dokumente`)
  leiten über `RENAMED` in nav.ts weiter; eine gemerkte Ansicht gibt es nicht mehr. „Mappe für die Abrechnung“ im Ordner
  eines Mietverhältnisses (`onOpenPack`) wechselt in dessen Objekt und klappt die Belegmappe für Mieter auf
  (`openPack`/`onPackOpened`); ein Sprung zu einem Beleg, der in die andere Ansicht gehört, geht über `onElsewhere` an
  App.tsx (`toReceiptElsewhere`), „Auswertung zeigen“ im Ordner über `onOpenAssessment` in den Eingang
  (`focusAssessment`). Tests: pages/unterlagenKostenart.test.tsx, pages/Belege.test.tsx (rendert den Eingang über
  `Eingang`). Den Bestand (Belege und Positionen aller Objekte) lädt jede Ansicht (`useReceiptStock`,
  [receiptStock.ts](../../client/src/receiptStock.ts)); Karte, Vorschaubild, Zuordnen, Objekt und Jahr eines Belegs und „Betrag
  prüfen“ (`useAttach`) teilen beide aus [ReceiptParts.tsx](../../client/src/components/ReceiptParts.tsx). Ein Sprung zu einem Beleg
  (`openReceipt`, auch „Im Eingang zeigen“ aus der Suche) geht ohne Position in den Eingang, sonst in den Ordner, und
  hebt ihn kurz hervor (`useHighlight`); gehört er einem anderen Objekt oder Jahr, wechselt die Seite erst mit
  `useSwitchTo` dorthin (`placeOf`, `periodKeyOfYear`), sonst nennt eine Meldung den Grund. `splitTarget` wirft bei einem
  unbekannten Ziel. **Eingang** ([pages/BelegeEingang.tsx](../../client/src/pages/BelegeEingang.tsx)): Ablage (meldet
  `GET /api/ai/status` den Grund `unreachable` und läuft nichts, `aiMode`, speichert sie nur; gefragt wird erst mit den
  Einstellungen, ein Dienst im Internet nie, beim Ablegen und mit „Erneut prüfen“ noch einmal), daneben „Nur ablegen, ohne Auswertung“; Ampelzählung, klebende Leiste „Alle grünen übernehmen“; Gruppen
  „Wird ausgewertet“, „Zu prüfen“ (Auswertungen, auf Wunsch mit dem Beleg als `iframe` daneben, „Beleg daneben zeigen“, ab `xl` daneben, sonst darunter; dauernd daneben rollte die Tabelle bei 1440 px seitlich, M10; Zählerstände, Fehler) und
  „Ohne Position“ (`withoutPosition`: ohne, was läuft oder unter „Zu prüfen“ steht; ein gespeicherter, nicht
  ausgewerteter Beleg trägt `KeptReceipt` an seiner Karte; gelöscht oder zugeordnet verschwindet sein Eintrag der
  Warteschlange). Ein Beleg mit offener Auswertung hat seine Karte (Löschen, Objekt und Jahr, Zuordnen) an der
  Auswertung; hängt er schon an einer Position, steht dort statt der Karte „Vorschläge verwerfen“ (#1106,
  `dismissOpenLines` in assessment.ts, der Beleg bleibt; dahin kommt auch, wer alle Zeilen eines Belegs löst, denn
  „lösen“ lässt den Beleg an der Position). Zuordnen verwirft die offenen Vorschläge mit Rückfrage, im Eingang wie mit
  „Aus dem Eingang …“ im Ordner (`attachFromInbox`: fragt den Server statt des geladenen Bestands und nimmt den Eintrag
  der Warteschlange mit). „Per KI auswerten“ wertet am Beleg aus (`addStored`),
  „Weiter prüfen“ springt zur Auswertung (`data-assessment`). Belege ohne Position anderer Objekte oder Jahre nennt eine
  Zeile mit Sprung (`elsewhereGroups`). **Bei abweichendem Rhythmus nach Zeitraum** (#1029, #1030, Regeln in
  [inboxPeriod.ts](../../client/src/inboxPeriod.ts)): Filter aus `inboxFilter` (receipts.ts; dieselbe Stelle für Eingang, Zahl am
  Reiter und Übersicht aller Objekte), Gruppen und Sprünge nach `inboxPeriodKey`, Positionen zum Zuordnen nach
  `attachPeriods` (auch „Aus dem Eingang …“ im Ordner), das Feld am Beleg heißt „Zeitraum für …“ und speist sich aus
  `inboxPeriodOptions` (Wert der Schlüssel, gesendet Jahr und Zeitraum; bestimmt eine Auswertung den Zeitraum, ist ein
  Zeitraum gesperrt (Option deaktiviert, Satz darunter), in den sie nach `periodAfterPlacing` nicht wechselte (dieselbe
  Voraussage wie der Server, Angaben aus `assessment.placement`); ohne Objekt „Jahr“); hochgeladen wird mit dem Zeitraum der Seite. Ein anderes Objekt springt in
  seinen eigenen Zeitraum.
  Beim Kalenderobjekt bleibt es beim Jahr. **Mehrere auf einmal** (#974, Regeln in [inboxSelection.ts](../../client/src/inboxSelection.ts),
  Bausteine in [InboxBulk.tsx](../../client/src/components/InboxBulk.tsx), Test pages/eingangAuswahl.test.tsx): je Karte unter „Ohne
  Position“ ein Kontrollkästchen (`ReceiptItem.selection`, nicht an der Karte einer Auswertung), darüber „Alle auswählen (N)“
  mit Teilzustand (`indeterminate`; nimmt auch, was hinter „Ältere anzeigen“ steht), die Zahl als `status` für Vorleser.
  **Suche, Sortierung, Chips „Dateiart“** über den Baustein der Tabellen (#1051 Schritt 3, [inboxTable.ts](../../client/src/inboxTable.ts),
  `TableTools` mit `sortAlways`, denn Karten haben keine Köpfe; `mietfuchs.tabelle.eingang`): „Alle auswählen“ und die Auswahl gelten nur gezeigten
  Belegen (wie Kosten), „Ältere anzeigen“ blättert in ihnen, ein Beleg mit ungespeichertem Objekt oder Jahr bleibt zu sehen (`keep`), Sprünge
  (`focusFile`, „Beleg zeigen“ an einem aus der Liste genommenen Eintrag über `showFile`) nehmen Suche und Filter zurück und blättern bis zur Karte;
  sortiert heißt der Knopf „Weitere anzeigen“.
  Die Leiste (`group` „Aktionen für die ausgewählten Belege“) steht nur bei Auswahl; was nicht mehr unter „Ohne Position“
  steht, fällt aus ihr (`keepPresent`), nach jeder Aktion ist sie leer und der Fokus auf dem Stand der Auswertung, nach
  „Ist keine Rechnung“ auf „Dokumente bestätigen“, sonst auf „Alle auswählen“ (fehlt es, auf der ersten Überschrift einer
  Gruppe, `focusAfterBulk`); ebenso nach „Meldung schließen“. Die Tippfläche des Kästchens ist ein Label `receipt-select`
  (tw.css, `--target`). „Per KI auswerten“ (gesperrt mit Grund bei `aiMode` „ohne“) legt alle mit `addStoredNames` in die eine
  Schlange (keine Datei im Browser, geholt wird jeder, wenn er an der Reihe ist) und führt nur ihre Kennungen
  (`batchStatus`: „3 von 30 erledigt“, „Auswertung abbrechen“ nimmt Wartende heraus und bricht den laufenden ab);
  Fehler je Beleg sammelt der Satz am Ende, ein Fehler der KI selbst (`stopsBatch` in evaluationQueue.ts: nicht
  erreichbar, Adresse, Schlüssel, Guthaben, Zustimmung) hält den Rest an. **Diese Regel gilt in der Schlange**: Jeder
  Aufruf von `addStoredNames` ist eine Gruppe, und scheitert ein Eintrag so, verschwinden ihre Wartenden aus der
  Schlange (`stopGroup`; ihr Beleg steht unter „Ohne Position“, als „abgebrochen“ stünde er doppelt da), auch wenn der
  Eingang nicht mehr offen ist; `batchStatus` zählt einen fehlenden Eintrag als abgebrochen. Die Seite führt nur die Kennungen für Fortschritt und Satz: Wer sie
  verlässt, sieht die Schlange weiter laufen, aber nicht mehr den Satz am Ende. Ein Beleg mit ungespeichertem Objekt
  oder Jahr an der Karte (`InboxPlacement.onDirty`) wird nicht ausgewertet; der Satz neben „Alle auswählen“ nennt ihn
  (`unsavedText`). „Ist keine Rechnung“ wie am einzelnen Beleg (`asDocument`), „Löschen …“ mit
  einer Rückfrage (`deleteQuestion`) und **einem** Aufruf `POST /api/uploads/delete` (ein Eintrag im Verlauf, siehe
  server/src/CLAUDE.md, Belege). Ein schon ausgewerteter Beleg bleibt bei Auswerten und „keine Rechnung“ außen vor
  (`skipText`). **Dokumente im Eingang** (#802 PR 3, Entwurf 8, 14.3, 14.5; Regeln in
  [intakeClassify.ts](../../client/src/intakeClassify.ts), Zeilen in [IntakeDocuments.tsx](../../client/src/components/IntakeDocuments.tsx)): die
  Ablage nimmt jede Datei; `classifyIntake` entscheidet örtlich (Name, Typ, Pfad): Rechnung (Name, XML) und unklar (PDF
  ohne Hinweis, jedes Bild ohne Art im Namen, denn es kann ein Zählerfoto sein) gehen wie bisher zur Auswertung, ein am
  Namen oder Pfad erkanntes Dokument nur über `/api/upload` in den Posteingang und unter „Dokumente bestätigen“ (nie an
  eine KI; Kontoauszüge nicht). Platz aus Mietername (Wort ab vier Buchstaben) oder Wohnungsname, Datum aus dem Namen,
  sonst heute. „Passt“ schickt `asDocumentBody` an `POST /api/uploads/:file/as-document` (Nummer erst dann), „Ist eine
  Rechnung oder ein Zählerfoto“ wertet aus (`evaluate`), „Ist keine Rechnung“ an einer Karte unter „Ohne Position“ stellt
  sie zur Bestätigung (solange nicht unter „Ohne Position“). „Ordner einlesen …“ (`webkitdirectory`), „Ordner übernehmen“
  legt die Unterordner unter dem gewählten Ordner am Platz an (je Pfad einmal, vorhandene gleichen Namens werden
  genommen). Die Zeilen leben nur in der Seite (`useOpenForm`, solange welche stehen); nach dem Neuladen stehen die
  Dateien unter „Ohne Position“. Tests: intakeClassify.test.ts, pages/eingangDokumente.test.tsx, Brückentest. **Ordner** ([pages/BelegeOrdner.tsx](../../client/src/pages/BelegeOrdner.tsx)): wie früher
  der Belegordner ohne Posteingang; die Suche gilt immer allen Objekten und Jahren, Treffer ohne Position stehen unter
  „Im Eingang (N)“ mit Ort (`hitPlace`) und „Im Eingang zeigen“. **Rückwege am Beleg im Ordner**: je Position „Position
  öffnen“ (`openCostItem` in App.tsx wechselt vorher mit `useSwitchTo` in Objekt und Zeitraum der Position) und, nur wenn
  der Beleg von Hand an ihr hängt (`canReleaseReceipt`: ihr `invoiceFile`, keine gebuchte Zeile), „Zuordnung lösen …“ mit
  Rückfrage (`releaseQuestion`, `PUT /api/costItems/:id` mit `invoiceFile: null`; nennt weitere Positionen, bei einem
  Teil einer aufgeteilten Rechnung, ob sie danach belegt bleibt, gerechnet mit `isItemCovered` auf dem Stand nach dem
  Lösen (`releaseSplit`), und eine abgeschlossene Abrechnung des Zeitraums). Hat der Beleg eine Auswertung, steht „Auswertung zeigen“: Der Eingang lädt nur offene
  Auswertungen und behält gebuchte nur, bis die Seite verlassen wird; auf Wunsch holt er eine einzeln zurück
  (`focusAssessment`/`onOpenAssessment` über App.tsx wie `openReceipt`, in Belege.tsx `recall`, im Eingang
  `recallAssessment` mit `GET /api/assessments/:id`), dieselbe Karte mit `AssessmentReview`, in der sich eine verknüpfte
  Zeile lösen lässt; gehört sie einem anderen Objekt, wird erst gewechselt. An einer angelegten Zeile nennt
  `AssessmentReview` den Rückweg („✎ Bearbeiten“, dann „Löschen …“ im Fenster); „Position öffnen“ geht im Eingang über `onOpenItem`
  (`openCostItem`, wechselt Objekt und Zeitraum). **„Betrag prüfen“** rollt beim Erscheinen in
  den Blick und bekommt den Fokus (`showAmountCheck`); steht er in der ausgeblendeten Ansicht, nennt ihn ein Hinweis über
  den Reitern mit „Zu „Betrag prüfen““ (`onAmountCheck`). **Ohne KI** kann die Seite „nie eingerichtet“ nicht von „nicht
  erreichbar“ unterscheiden (der Server hat immer eine Voreinstellung); der Satz nennt beides, beschreibt das Erfassen von
  Hand als normalen Weg und führt mit „Zur Seite Kosten“ weiter. sessionStorage leert vitestSetup.ts vor jedem Test.
- **Kosten: mehrere Positionen gemeinsam** (#1012, Entwurf docs/superpowers/specs/2026-12-19-kosten-mehrfachauswahl-design.md,
  Regeln in [costSelection.ts](../../client/src/costSelection.ts) und shared/costBulk.ts, Bausteine in [CostBulk.tsx](../../client/src/components/CostBulk.tsx),
  Test pages/kostenAuswahl.test.tsx): ab zwei Positionen ein Kästchen am Anfang der Zelle „Kostenart“ (`row-select`; als eigene Spalte
  würde es am Handy zum Titel der Karte), `SelectAllRow` aus dem Eingang mit `countText`. **Auswählbar ist nur, was die Tabelle zeigt** (`result.shown`); Ausgeblendetes fällt über
  `keepPresent` heraus. Anders als im Eingang ganz oder gar nicht (`PUT /api/cost-items/bulk`, `POST /api/cost-items/delete`,
  je Position `mark` = `costItemMark`); bei `stale` lädt die Seite neu und behält die Auswahl. Ablehnungen im
  offenen Fenster dort, beim Löschen als `ErrorSummary` über der Leiste; ist die Abrechnung des Zeitraums abgeschlossen, sperrt
  die Leiste mit Grund. Fokus danach auf
  „Alle auswählen“, sonst „+ Kostenposition anlegen“. Das Fenster „Ausgewählte Positionen ändern“ nennt, was außen vor
  bleibt (`planSkipText`), und beim Schlüssel den Hinweis `keyChangeNotice` je Position.
- **Ein Eingang** (#765, Punkt 5, [inboxReferral.ts](../../client/src/inboxReferral.ts)): Abgelegt und ausgewertet wird nur auf der
  Seite Eingang; die frühere Ablage der Seite Kosten (Regel 4 aus #490) ist entfallen. Der Eingang kann alles, was sie
  konnte, und mehr (offene Auswertungen vom Server, Zählerfotos, Kontoauszug, „Nur ablegen“, ohne KI nur speichern). Die
  Seite Kosten trägt in der Karte mit der Summe einen Satz und „Zum Eingang“ (nicht, solange die Bestätigung nach dem
  Anlegen aus dem Beleg ihren eigenen Knopf zeigt), oben rechts „Dateien ablegen …“ (#991, neben „Aus {Vorjahr} übernehmen …“; Dateidialog, derselbe Weg wie das Ziehen),
  und nennt, was dort für Objekt und Zeitraum ansteht (`inboxOpen`)
  (dafür lädt die Seite den Bestand der Belege, `useReceiptStock`). Den Satz über das Ziehen gibt es nur mit Zeigegerät
  (`any-pointer: fine`). **Eine auf die Seite Kosten gezogene Datei** (Lauscher an `window`, nur mit Dateien und ohne offenen
  `dialog`, damit das Feld „Beleg“ des Formulars sie selbst nimmt) geht über `onDropToInbox` an App.tsx (`dropToInbox`):
  Wechsel in den Eingang, dort `incoming` (je `seq` einmal), abgelegt wie über die Ablage, nachdem die KI gefragt ist
  (`drop(files, fresh)`). Lehnt der Wechsel ab (offenes Formular), sagt es `INBOX_DROP_REFUSED` als Mitteilung.
- **Seite „Unterlagen“** (#802, [pages/Unterlagen.tsx](../../client/src/pages/Unterlagen.tsx), Logik in [unterlagenView.ts](../../client/src/unterlagenView.ts),
  Baum [ArchiveTree.tsx](../../client/src/components/ArchiveTree.tsx); ersetzt die Seite „Dokumente“, `splitTarget('dokumente')` leitet
  weiter): lädt `GET /api/archive` über alle Objekte (`context="none"`) und baut den Baum mit `buildArchiveTree`
  (shared/archiveTree.ts). Links der Baum nach dem W3C-Muster treeview (eigener Bau, React Aria ist nicht installiert:
  kein Ziehen von Dokumenten zwischen Ordnern, dafür „Verschieben nach …“; Dateien lassen sich auf jeden Platz ziehen, der
  Ablage annimmt), darüber Suche und Ansicht (Ordner, Nach Jahr, Nach Art, Nach Kostenart). Rechts Pfadzeile, „Als ZIP“
  (`zipHref`), „+ Unterordner anlegen“ im Kartenkopf, „+ Notiz anlegen“, „+ Dokument anlegen“ (DocumentDrawer mit `place`
  und `files`: Rumpf aus `documentPlaceBody`, ein eigener Ordner mit `folderId`; ohne gewählten Ordner mit `places` aus
  `documentPlaces` und dem Pflichtfeld „Ablage in“, #1004), die Liste `stacked` mit Nummer, Schloss
  statt „Löschen“ und „Verschieben nach …“ (409 `subjectChange` fragt, dann `?confirm=1`). Ansicht, Auswahl, Aufgeklapptes,
  Suche je Sitzung (`mietfuchs.unterlagen`). **Listen über den Baustein der Tabellen** (#1051 Schritt 3, `archiveTableSpec`/`folderTableSpec`/`folderRows`
  in unterlagenView.ts): Ordner, „Nach Jahr“ (beide Tabellen unter einer Werkzeugzeile), „Nach Art“ und die Treffer (Tabelle `HitTable`, Platz als Knopf
  in den Ordner) sortieren über `SortHeader`, Chips „Art“ ab zehn Einträgen, gemerkt je Liste (`mietfuchs.tabelle.unterlagen.ordner|jahr|art|treffer`).
  **Keine zweite Suche**: `TableTools` mit `search={false}` und `sortFew` (am Handy „Sortieren nach“ auch unter zehn Einträgen, das frühere Feld „Sortieren“ galt jeder Größe), gesucht wird nur oben links über alle Ordner (`searchArchive`, Schreibweise
  `searchWords`/`foldSearch` wie die Tabellen). Ein Sprung auf ein Dokument (#1060) fokussiert die Zeile in `FolderPanel`; blendet ein Chip sie
  aus, erst `reveal` und `pin`. Der Baum setzt `aria-level`, `aria-posinset` und
  `aria-setsize` (aus `treeRows`); unterhalb von `md` springt die Seite nach der Wahl zum Inhalt, dessen Titel den Fokus
  bekommt. „Verschieben nach …“ eines Belegs nimmt das Objekt seiner Kostenposition (auch unter „Archivierte Objekte“). Die Sichten „Nach Jahr“ und „Nach Art“ stehen quer über alle
  Objekte, das Jahr trennt Dauerunterlagen, die im Jahr gelten (`validIn`). Beim Löschen von Mietverhältnis und Wohnung
  fragen die Stammdaten „Löschen, Dokumente behalten“ oder „Dokumente mitlöschen …“ (`documentsOnDelete` in
  tenancyModel.ts, zweite Rückfrage, `?documents=delete`). Tests: unterlagenView.test.ts, pages/Unterlagen.test.tsx.
  Ein Schaden im Ordner des Mieters ist ein Verweis (#892, `refOf`): `allHits` (Suche, Sichten) und `moveTargets`
  übergehen ihn, ein eigener Ordner darin trägt seine Kennung über `folderIdOf`; der Ordner eines Schadens oder einer
  Arbeit sagt ohne Dokument, wo er steht, und öffnet ihn mit „Schaden öffnen“/„Arbeit öffnen“ (`onOpenRecord`, App.tsx
  über `goViaProperty` nach „Ausstattung & Wartung“).
  Die Gruppe „Forderungen“ im Ordner des Mieters (#1083, Art `claims`) zeigt `ClaimsPanel` (Tabelle mit Stand aus
  `claimRowView`, Schaden mit „Schaden öffnen“, „Im Mietkonto öffnen“ über `onOpenLedger` wie ein Treffer der Suche (`jumpToPage` in App.tsx) in Objekt und Jahr
  der Forderungen (`claimsLedgerYear`) nach `mietkonto:zahlungen`, „Noch offen“ aus `claimsTotalText`); sie
  nimmt nichts auf, „+ Dokument anlegen“ legt dort im Ordner des Mieters darüber ab.
  Einträge „von Mietfuchs“ ohne PDF (`generatedTarget` in documentForm.ts) tragen „Druckansicht“ (App.tsx `openGenerated`:
  Abrechnung des Objekts im Zeitraum des Eintrags, bei Weg d mit Fokus `heatingSettlement`, ältere Einträge ohne Zeitraum
  im Zeitraum der Seitenleiste; bzw. Stammdaten mit Fokus `rentIncrease`) und „PDF dazulegen …“
  (`POST /api/documents/:id/attach-pdf`); mit PDF sind sie ein Link wie jedes Dokument.
  Sicht „Kann weg“ (`view: 'discard'`, `DiscardPanel`): lädt `GET /api/archive/discardable`, listet nur, je Ordner „Ordner
  als ZIP herunterladen“ (`zipHref` mit `tenancy:<id>`) und „Löschen …“ (Rückfrage mit `DISCARD_CAVEAT`, löscht die
  Dokumente ohne Sperre einzeln mit `?confirm=1`). Sätze aus shared/discard.ts.
- **Objekte archivieren** (#802, Entwurf 15, [archiveForm.ts](../../client/src/archiveForm.ts), [ArchiveDrawer.tsx](../../client/src/components/ArchiveDrawer.tsx)):
  „Archivieren …“ im Menü „Mehr“ der Karte „Objekt“ (seit #991 Schritt 3, vorher ein Knopf in der Karte; gelöscht wird
  im Fenster „Objekt bearbeiten“, erst ab zwei Objekten), Fenster mit Übergang, Grund, Kaufvertrag nur bei „verkauft“, darunter `archiveQuestion`, `privateSaleHint` und
  die offenen Punkte aus `archive-check` (mit dem gewählten Grund, `archiveCheckUrl`; ein laufendes Mietverhältnis beim
  Verkauf trägt „Mietverhältnis öffnen“, das das Fenster schließt und über `onEditTenancy` von PropertyCard das Formular
  der Stammdaten öffnet; PropertyCard hebt die Eingaben auf und reicht sie beim erneuten Öffnen als `initial` herein). Archiviert zeigt die Karte das Banner „Archiviert seit …“ mit
  „Wiederherstellen“. Die Objektauswahl der Seitenleiste nimmt Gruppen (`propertyGroups`, `Switcher.groups`):
  archivierte nur mit „Archivierte anzeigen“ (`mietfuchs.archived.show`), das gewählte immer; der Eingang zeigt sie unter
  „Archiviert“. Die Übersicht des Cockpits nennt je archiviertem Objekt „<Objekt> (archiviert): n Dinge offen“.
- **Seite „Ausstattung & Wartung“** (#801, [pages/Wartung.tsx](../../client/src/pages/Wartung.tsx), Logik in
  [equipmentForm.ts](../../client/src/equipmentForm.ts)): je Bereich (ganzes Haus, bei einer Eigentumswohnung „Gemeinschaftseigentum“,
  `houseLabel`, jede Wohnung) eine Karte mit Tabelle; ohne Wohnungen ein Leerzustand mit „Wohnung anlegen“, Ausgebautes
  erst mit „Ausgebaute zeigen“, unter jeder Wohnung ihre Zähler nur zur Ansicht. Anlegen und Bearbeiten im
  EquipmentDrawer (Feld „Wo“ wechselt zwischen Haus und Wohnung, `kindForPlace` hält die Art gültig), „Erneuern“ im
  RenewEquipmentDrawer, „Ausbauen“ öffnet den Bearbeiten-Drawer mit vorbelegtem „Ausgebaut am“ unter dem Titel „{Gerät} ausbauen“. Beim Anlegen (auch
  „Rauchwarnmelder für alle Wohnungen“) fragt das Fenster je wiederkehrender Pflicht nach der letzten Prüfung
  („Zuletzt: Abgasmessung“ …, `lastDoneDuties` über `dutiesOf` mit den Antworten des Formulars; ohne Austausch; bei genau
  einer Pflicht „Wann zuletzt geprüft bzw. gewartet?“). Ein Tag für alle setzte die Wartung auch als Abgasmessung. Die Fragen, die über Pflichten entscheiden, stehen offen im Fieldset „Angaben, die
  über Prüfungen entscheiden“; „Weiß ich nicht“ bei den Fragen nach der Zahl der Wohnungen nennt die Antwort aus den
  angelegten Wohnungen („Ja, laut 6 Wohnungen“, `answerOptions` mit `UNIT_COUNT_ANSWERS`, nicht bei `etw`), so wie
  `dutiesOf` ohne Antwort rechnet. „Zuständig“ nennt die Vorgabe nur einmal (`responsibleOptions`). Alle Auswahlfelder
  speisen sich aus Optionen, die den gespeicherten Wert enthalten (Wartung.test.tsx prüft es).
  **Vier Reiter** (Entwurf 2026-12-05 9.1, [maintenanceView.ts](../../client/src/maintenanceView.ts)): „Anstehend“ (Voreinstellung),
  „Geräte“ (die Karten je Bereich oben), „Erledigt & Schäden“, „Dienstleister“ (#901, für alle Objekte); über den Baustein Tabs mit `keepMounted` (alle
  eingehängt), Wahl je Sitzung (`mietfuchs.wartung.reiter`), Sprung `wartung:<Reiter>`. Alte Kennungen leiten über `maintenanceTabFor` weiter (pruefungen → anstehend, ausstattung →
  geraete, arbeiten und schaeden → erledigt, kosten → bisher „Kosten je Wohnung“, `maintenanceTabFor` nennt dafür das Ziel
  `berichte:costsByUnit`, die gemerkte Wahl fällt auf „Anstehend“). **Steckbrief je Wohnung** (9.4,
  [unitProfile.ts](../../client/src/unitProfile.ts), [UnitProfile.tsx](../../client/src/components/UnitProfile.tsx)): in der Karte jeder Wohnung
  „Steckbrief: <Wohnung>“ (`DisclosureButton`, kein Seitenfenster: nur Anzeige) mit Ausstattung samt Stückzahl, als
  Nächstes (Termine der Pflichten der Wohnung samt Eichfrist ihrer Zähler, nach den Regeln des Plans; lädt
  `GET /api/duties` selbst, neu mit `stamp`), zuletzt (Arbeiten und Schäden der Wohnung und ihrer Geräte samt
  Sammelarbeiten über `dutyEquipmentIds`, Kosten der verknüpften Positionen, ohne Position kein Betrag, eine Sammelarbeit
  über die Wohnung hinaus „für n Geräte“ ohne Betrag) und „Zum Ordner der Wohnung“: Knoten und Pfad aus
  `buildArchiveTree` (bei einer vermieteten Eigentumswohnung der des Objekts, archiviert unter „Archivierte Objekte“),
  `showInArchive` schreibt den Zustand der Unterlagen (gewählt, Pfad aufgeklappt), dann `navigate('unterlagen')`. Tests: unitProfile.test.ts, pages/wartungSteckbrief.test.tsx.
  **Reiter „Anstehend“**
  (früher „Prüfungen“, [pages/WartungPruefungen.tsx](../../client/src/pages/WartungPruefungen.tsx), Gruppen und Texte in [dutyView.ts](../../client/src/dutyView.ts),
  Formulare in [dutyForm.ts](../../client/src/dutyForm.ts)): oben nur, was in den nächsten 90 Tagen ansteht, und jede offene Angabe;
  „Später“, Gemeinschaft, Mieter, Information und Ausgeschaltetes eingeklappt darunter (`splitDutyGroups`, `<details
  data-duty-fold>`, ein Sprung zur Gruppe klappt auf). **„Liste | Jahresplan“** (9.3, [yearPlan.ts](../../client/src/yearPlan.ts),
  [YearPlan.tsx](../../client/src/components/YearPlan.tsx)): Umschalter mit `aria-pressed`, gemerkt je Browser
  (`mietfuchs.wartung.ansicht`, Voreinstellung Liste). Der Plan hat dieselben Zeilen (`DutyBundle`), die zwölf Monate
  als Spalten: fällig ist `nextDue` und jeder weitere Termin im festen Abstand, Farbe aus `dutyLevelAt` wie in der
  Liste (rot nur eine gesetzliche Frist; Punkt fällig, Dreieck überfällig, `PLAN_SYMBOLS`); ein überfälliger Termin
  rechnet nicht weiter, aus einem Vorjahr steht er im laufenden Jahr im Monat von heute mit „überfällig seit MM/JJJJ“.
  Erledigt ist eine Arbeit mit derselben Pflicht an einem Gerät der Zeile (geht im Monat vor); ohne Datum der letzten
  Prüfung, mit offener Frage, bei Mieter, Gemeinschaft und Information steht die Zeile ohne Punkt mit Grund,
  Ausgeschaltetes fehlt, eigene Termine stehen nur in der Liste. Zellen sind `plan-cell`, die Monatsspalten gleich
  breit (`year-plan-table`, beides in tw.css). Ein Sprung zur Gruppe zeigt die Liste, ohne die gemerkte Wahl zu ändern. Ein Punkt öffnet „Erledigt eintragen“ wie die Liste (`dutyDoneByWork`), ein Haken die Arbeit. Jahr mit ‹ ›
  (kein Auswahlfeld, S18); unter 640 px vier Quartalstabellen nach `useMediaQuery`. „Jahresplan drucken“ ruft
  `startPrint` mit `pageCss` (`YEAR_PLAN_PRINT_CSS`: A4 quer, im Druck fällt alles weg, was den Plan weder ist noch
  enthält, über `:has`; bis zur nächsten Bedienung), mit Druckzeile „Objekt: Jahresplan JJJJ“ und immer der breiten
  Tabelle; die Notbremse misst bei `size: landscape` gegen 297 mm (`pageContentWidthPx`). Druckbreite: Fall `jahresplan`. Tests: yearPlan.test.ts,
  pages/wartungJahresplan.test.tsx. Pflichten in
  Gruppen (überfällig, jetzt oder die nächsten 90 Tage, empfohlen in den nächsten 90 Tagen, später, ohne Termin, „Datum der
  letzten Prüfung fehlt“ (`lastDoneMissing`, ruhig; das Cockpit springt mit `{ kind: 'duties', group: 'missingDate' }`
  zu ihrer Überschrift, `data-duty-group`), offene Frage, Gemeinschaft (auch offene Fragen an deren Pflichten),
  Mieter, Information, ausgeschaltet; zuerst nach Zuständigkeit), gelb oder rot nur mit Grund; die Farbe rechnet für Reiter und Cockpit eine Regel (`dutyLevelAt`: rot nur
  eine gesetzliche Frist, eine Empfehlung erst nach ihrem spätesten Tag gelb, ohne ihn nie), Grundlage je Zeile mit Fundstelle, eine Empfehlung
  ausdrücklich „keine gesetzliche Pflicht“. „Einstellen“ öffnet DutySettingsDrawer (schickt die ganze Zeile, letzte
  Prüfung nicht vorbelegt; für Altbestand, viele Geräte gehen über die Arbeit), „+ Termin anlegen“ (oben rechts im Seitenkopf des Reiters, `newReminder`, wie „+ Gerät anlegen“ und „+ Arbeit anlegen“ der anderen Reiter) und ✎ den ReminderDrawer („Für alle Objekte“ nur beim Anlegen und ab zwei
  Objekten). **Gleiche Prüfungen stehen in einer Zeile** (`dutyBundles`: Pflicht, Art, Termin, Stufe und letzte Prüfung
  gleich; „Rauchwarnmelder: 6 Wohnungen“, die Wohnungen hinter `DisclosureButton`), ebenso in „Demnächst fällig“
  (`upcomingRows`, Kennung `bundle:…`, Sprung `{ kind: 'duties' }`; Regel `dutyBundleKey` in shared/dutyBundle.ts, dieselbe wie
  im Kalender). **„✓ Erledigt eintragen“** an jeder Zeile und jedem
  Eintrag im Cockpit (`UpcomingRow.done`, `{ kind: 'dutyDone', ids }`) öffnet die Arbeit vorbelegt
  (`workPresetForDuties`: Art Prüfung bzw. Wartung, Pflicht, heute, ein Gerät als Ort, mehrere als „Alle …“ mit
  „Erledigt die Prüfung für:“, die Art notfalls aus `kindLabel`, denn der Sprung aus dem Cockpit kommt vor dem Laden der Ausstattung); nicht im ausgeschalteten Teil, nicht an Zählern und nicht beim Austausch, den „Erneuern“ erledigt (`dutyDoneByWork`, shared/works.ts). Ein Sprung aus „Demnächst fällig“
  (`JumpTarget` `duty`/`reminder`) wechselt in den Reiter und öffnet den Eintrag; ändert sich die Ausstattung, lädt der Reiter neu (`stamp`). In der Übersicht über alle Objekte steht ein Termin
  für alle Objekte einmal („Alle Objekte“) und öffnet sich im gewählten Objekt. Tests: dutyView.test.ts, dutyForm.test.ts,
  pages/wartungPruefungen.test.tsx.
  **Reiter „Erledigt & Schäden“** (9.5, [WartungErledigt.tsx](../../client/src/pages/WartungErledigt.tsx), Reihenfolge `historyRows`):
  Arbeiten und Schäden in einer Liste nach Datum (am selben Tag der Schaden zuerst), Art und Stand als Filter der Werkzeugzeile
  ([maintenanceTable.ts](../../client/src/maintenanceTable.ts)), im Kartenkopf „Kosten je Wohnung“, das in den Bericht der Seite „Berichte“ führt
  (`berichte:costsByUnit`, [CostsByUnitReport.tsx](../../client/src/components/CostsByUnitReport.tsx)). Zeilen und Fenster der Arbeiten (PR 5, Logik in [workForm.ts](../../client/src/workForm.ts)): Arbeiten und
  Kostenpositionen lädt die Seite mit der Ausstattung; das Fenster „Arbeit“ ([WorkDrawer.tsx](../../client/src/components/WorkDrawer.tsx),
  frisch geholt, `ifUnchanged`) hält die Seite für alle Wege: „+ Arbeit anlegen“, ✎ in der Liste, „Arbeit anlegen“ im
  Menü „Mehr“ jeder Gerätezeile (Ort vorbelegt) und jeder Prüfung (`DutyGroupCard` mit `onWork`/`onDocument`; Gerät,
  Pflicht und Art „Prüfung“ vorbelegt). **Kein Betrag im Fenster**: Es verknüpft Kostenpositionen des Objekts um das Jahr
  der Arbeit (`workCostChoices`, bei Reparatur, Erneuerung und Einbau nicht umlagefähige zuerst; ohne Tag nennt
  `workCostEmptyText` kein Jahr) und sagt, dass der Betrag auf der Seite Kosten oder über den Beleg entsteht.
  **„Kostenposition anlegen“** (Praxisrunde B, Logik in [workInvoice.ts](../../client/src/workInvoice.ts)): kein neuer Geldweg. Das Fenster
  speichert eine neue oder geänderte Arbeit vorher („Anlegen und …“/„Speichern und Kostenposition anlegen“), dann führt
  `openWorkInvoice` (App.tsx) auf die Seite Kosten, vorher mit `useSwitchTo` in den Zeitraum des Tags aus
  `invoiceTargetDay`: bei der Rechnung der Tag der Arbeit, bei der Erstattung heute, denn sie zählt im Jahr des Eingangs
  (`invoicePeriod`; der Wechsel steht als Satz im Formular, `invoicePeriodNote`, und der Satz der Erstattung bittet um
  „Bezahlt am“). Kosten öffnet über `workStart` das gewohnte Formular, vorbelegt mit `workInvoiceForm` (Reparatur,
  Erneuerung, Einbau und die Erstattung nicht umlagefähig, an einer Wohnung `direct` für die Steuer, Handwerker als
  Rechnungssteller; Prüfung und Wartung ohne Kostenart; eine Arbeit „durch die Gemeinschaft“ ohne Kostenart und ohne
  Handwerker, mit dem Satz `COMMUNITY_INVOICE_NOTE`, denn erfasst wird nur der eigene Anteil aus der Abrechnung der
  Gemeinschaft), und hängt nach dem Speichern die neue Position, alle Teile einer aufgeteilten oder die stattdessen
  bearbeitete vorhandene in einem Aufruf an die frisch gelesene Arbeit (`invoiceLinkBody` mit einer Liste,
  `PUT /api/works/:id` mit `costItemIds` und `ifUnchanged`). Scheitert das, sagt die Bestätigung den Weg. Die
  Bestätigung trägt „Zurück zur Arbeit“ bzw. „Zurück zum Schaden“ (`JumpTarget` `work`/`damage`, Wartung.tsx öffnet das
  Fenster nach dem Laden). „Gutschrift der Versicherung anlegen“ steht nur, wenn der Schaden der Arbeit „Versicherung erstattet“ trägt.
  Beide Fenster zeigen ihre Dokumente mit Link und „+ Dokument anlegen“ ([AttachedDocuments.tsx](../../client/src/components/AttachedDocuments.tsx),
  eigener Abruf `?work=`/`?damage=`, mehrere Dateien, Tag aus dem Kontext); das Fenster des Schadens öffnet seine
  Arbeiten und hat „+ Arbeit anlegen“ (beide im Kartenkopf, S27); mit ungespeicherten Eingaben heißen die Knöpfe
  „Speichern und Arbeit öffnen“ bzw. „Speichern und Arbeit anlegen“ und speichern vorher (wie im Fenster der Arbeit). Tests: workInvoice.test.ts, pages/kostenAusArbeit.test.tsx,
  pages/wartungSchaeden.test.tsx, Brückentest in formBodies.server.test.ts. „Dokument
  ablegen“ öffnet DocumentDrawer mit dem Gerät als Bezug (`equipmentSubjectOptions`, Wert `e:<Gerät>`). „Kosten je
  Wohnung“ (Bericht der Seite „Berichte“, #1128; vorher Reiter der Kosten, #1010) lädt `GET /api/costs-by-unit` für das Kalenderjahr (`CalendarYearSelect`, Ausnahme in S18 wie Mietkonto und
  Steuer), zeigt `Chart` gestapelt (Betriebskosten, Erhaltung) mit seiner Tabelle, die Positionen je Einheit unter
  `<details>` und „Als CSV exportieren“; gerechnet wird nichts. Eine Jahresauswahl in der Liste der Arbeiten gibt es
  nicht (S18). Tests: workForm.test.ts, pages/wartungArbeiten.test.tsx, pages/Uebersicht.test.tsx.
  **Schäden** (PR 7, Zeilen im Reiter „Erledigt & Schäden“, Fenster
  [DamageDrawer.tsx](../../client/src/components/DamageDrawer.tsx), Logik in [damageForm.ts](../../client/src/damageForm.ts)): offene zuerst, Kosten
  je Schaden als Summe der Positionen seiner Arbeiten (`damageRows`, jede Position einmal). ✎ öffnet das Fenster
  (frisch geholt, `ifUnchanged`), „Mehr“ je Zeile „Arbeit anlegen“ (Schaden, Ort und Art Reparatur vorbelegt) und
  „Dokument anlegen“ (Bezug `d:<Schaden>`); hat die Wohnung des Orts am Tag „bemerkt am“ genau ein Mietverhältnis, ist es
  vorgewählt (`withDamagePlace` über `soleTenancyOf`). **Kein Betrag im Fenster**; bei Ursache „durch den Mieter“ mit
  Mietverhältnis ein Satz und „Zur Kaution“ (`onNavigate` mit `{ kind: 'deposit', tenancyId }` in die Stammdaten), bei
  Versicherung „erstattet“ der Weg über eine Gutschrift. Das Fenster „Arbeit“ hat „Zum Schaden“, sobald es Schäden gibt.
  Tests: damageForm.test.ts, pages/wartungSchaeden.test.tsx.
  **„Forderung anlegen“ aus Meldung, Schaden und Arbeit** (#1125, [claimStart.ts](../../client/src/claimStart.ts),
  [ClaimOfferBlock.tsx](../../client/src/components/ClaimOfferBlock.tsx)): `JumpTarget` `newClaim` öffnet das Formular des
  Mietkontos vorbelegt, die Bestätigung führt zurück (`ClaimOrigin`). Einen gespeicherten Bezug zu Meldung oder Arbeit gibt
  es nicht (`damageId` nimmt nur einen Schaden): Eine vorhandene Forderung erkennt `claimOffer` dort an Mieter und Grund.
  Eine Kleinreparatur zählt nur beim selben Mieter; deckt sie nicht alle Positionen, stehen beide Knöpfe da.
  „Liste drucken“ zeichnet [ListPrint.tsx](../../client/src/components/ListPrint.tsx) aus einer `PrintList`, ohne Wissen über
  die Seite. Tests: claimStart.test.ts, maintenanceTable.test.ts, pages/forderungAusMeldung.test.tsx.
  **Kalender** (PR 8, [CalendarCards.tsx](../../client/src/components/CalendarCards.tsx), Texte in [calendarView.ts](../../client/src/calendarView.ts)):
  im Reiter „Anstehend“ die Karte „Termine im Kalender“ (Knopf, der `/api/calendar.ics` über `appFetch` holt und erst dann speichert, damit keine Ablehnung als .ics landet; ausgelassene Objekte aus der Kopfzeile `X-Mietfuchs-Skipped` nennt `skippedText`; ab Werk alle Objekte ohne Namen;
  Wahl von Objekt und Namen nur für diesen Download, Ausnahme in openFormGuard.test.ts), in den Einstellungen „Termine
  im Kalender abonnieren“: „Abo einschalten“, die Adresse nur nach dem Erzeugen (der Server speichert nur den Hash) mit
  „Adresse kopieren“ (`copyText`), „Neue Adresse erzeugen …“ und „Abo ausschalten …“ mit Rückfrage `danger`. Wer die
  Adresse erreicht, sagt `feedReachText` aus `reachable`/`window` von `GET /api/auth` und ob die Seite über diesen
  Rechner geöffnet ist. Jede der beiden Karten verweist sichtbar auf die andere (`FILE_TO_FEED_TEXT`, `FEED_TO_FILE_TEXT`, #999). Kein Name eines Kalenderprogramms, nur „Ihr Kalenderprogramm“. Tests: calendarView.test.ts,
  components/CalendarCards.test.tsx.
  **Anschaffungskosten des Gebäudes** und „Warnen ab (% der Grenze)“ stehen im Formular „Objekt“ unter „Für die Steuer
  (Anlage V)“ (`acquisitionBody`, gesendet nur bei Änderung); mit ihnen nennt der Hinweis der Steuer die Summe
  (`acquisitionSumText`, `acquisitionSumLevel` in taxView.ts).
- **Reiter „Kontoauszug“ des Mietkontos** (#188, seit #991 keine eigene Seite, [pages/Kontoauszug.tsx](../../client/src/pages/Kontoauszug.tsx), Logik in [bankView.ts](../../client/src/bankView.ts)):
  unabhängig vom gewählten Objekt (`context="none"`), denn ein Konto empfängt Mieten mehrerer Häuser; die
  Mietverhältnisse aller Objekte liefert `GET /api/bank/tenancies`. Einlesen im Seitenfenster
  [BankImportDrawer.tsx](../../client/src/components/BankImportDrawer.tsx) (Primärknopf „Einlesen“): jede Antwort plant
  neu, 409 zeigt die neue Vorschau. Offene Umsätze in [BankOpenTable.tsx](../../client/src/components/BankOpenTable.tsx) (`stacked`,
  Ampel immer mit Grund als Text; die Zuordnung in eigener Zeile `tr.row-notices` über alle Spalten, denn als Spalte war
  das Auswahlfeld so breit wie das längste Mietverhältnis und die Tabelle breiter als die Karte), „Alle grünen übernehmen (n)“ mit einer Rückfrage; eine vom Vorschlag abweichende Wahl
  meldet die Seite als offenes Formular. Bei Art „Miete“ hat jeder Teil das Monatsfeld „Für Monat (laut Verwendungszweck)“
  (#693, `RowPart.month`): vorbelegt nur aus `suggestion.target.designatedMonth` (dann gelbe Zeile und das Abzeichen
  „Vorschlag aus dem Zweck“, solange der Wert noch der vorgeschlagene ist, `suggestedMonth`), sonst leer und von Hand
  füllbar; gesendet wird der Monat nur bei Art Miete, ein Text, der kein Monat ist, macht die Zeile unbuchbar (`rowProblem`).
  Steht ein Monat im Feld, sagt ein Satz darunter die Wirkung (`BANK_MONTH_HINT`: Tilgung und Steuerübersicht). Konten in [BankAccountsCard.tsx](../../client/src/components/BankAccountsCard.tsx), gemerkte Zahler mit „Entfernen …“ in [BankPayersCard.tsx](../../client/src/components/BankPayersCard.tsx). Trägt eine Rückfrage `suggestion`, belegt das Fenster die Antwort vor (nur ohne eigene Antwort) und nennt den Grund am Feld „Mietverhältnis“. **Nichts
  davon geht in den Browserspeicher**: Rückfragen der Vorschau nennen private Umsätze. Der Eingang der Belege setzt an
  die Ablehnung eines Auszugs (`isBankFileError`) den Knopf „Zum Kontoauszug“ (`mietkonto:kontoauszug`).
- **Zählerstände einlesen** (#695, [ReadingImportDrawer.tsx](../../client/src/components/ReadingImportDrawer.tsx), Logik in
  [readingImportView.ts](../../client/src/readingImportView.ts)): „Zählerstände einlesen“ im Seitenkopf der Seite Zähler öffnet ein
  Seitenfenster nach dem Muster des Kontoauszugs (Primärknopf „Einlesen“): Vorlage als Link mit
  `download`, Dateifeld, dann die Vorschau des Servers je Zeile (Kennzeichen mit Wort aus `STATUS_BADGE`, Grund
  darunter). Jede Antwort plant neu (Folgenummer), 409 zeigt die neue Vorschau. Ein nicht eindeutiger Zähler ist ein
  Auswahlfeld je Zähler der Tabelle (Kandidaten des Servers, dazu „Nicht einlesen“), eine Rückfrage ein Häkchen
  „Trotzdem einlesen“ an der Zeile, ein mehrdeutiger Stand („123.456“) ein Auswahlfeld mit beiden Lesarten für die ganze
  Datei (`numberOptions`); nichts davon speichert. Die Spalte „Stand“ zeigt den **gelesenen** Wert deutsch mit Einheit und,
  wenn er vom Text der Datei abweicht, beides (`standText`: „123,456 m³ (Datei: 123.456)“); die Spalte „Zähler“ nennt
  unter dem gefundenen Zähler immer, was die Datei schrieb. Welche Zeile was wird, entscheidet nur der Server. Von den
  Zeilen ohne Befund zeigt die Tabelle die ersten 200 (`shownRows`), jede mit Befund immer. Die Mitteilung danach nennt
  den Rückweg über den Verlauf. Das Objekt ist das gewählte (`withProperty`).
  **„Aus PDF oder Bild lesen (KI)“** (#896, Vorbereitung in [readingListIntake.ts](../../client/src/readingListIntake.ts), Texte in
  [readingListView.ts](../../client/src/readingListView.ts)): Ein PDF liest der Browser wie einen Beleg (je Seite die Textebene ab
  `PDF_TEXT_MIN`, sonst die Seite als JPEG, höchstens 30 Seiten), ein Foto geht als einzige Seite. `aiRequest` an
  `/api/import/readings/read` mit Fortschritt je Seite und „Lesen abbrechen“; die gelesene CSV nimmt das Fenster wie eine
  gewählte Datei (`choose`), danach gilt alles oben. Ist die gewählte Datei die gelesene Liste (der Weg, nicht der Text
  an den Zeilen), zeigt die Vorschau jede Zeile und die Spalte „Text aus der Datei“ bzw. „Von der KI gelesene Zeile“
  (`sourceColumnLabel`, bei einem Bild auch „von der KI gelesen“ statt „Datei“ am Stand) neben dem gelesenen Stand, und ein
  Datum, das nicht in der Zeile steht, ist markiert (`dateNotInLine`). Der Start des Lesens räumt Datei und Vorschau;
  eine während des Lesens gewählte Tabelle bleibt (`picks`). Der Text einer Seite geht höchstens mit 20000 Zeichen hinaus. Weggelassene Zeilen stehen mit Seite und Grund da, die gelesene Liste lässt
  sich herunterladen. „Alle N offenen Zähler nicht einlesen“ (ab zwei offenen Wahlen) setzt jede offene Wahl auf „Nicht
  einlesen“. Ohne erreichbare KI (`aiMode` 'ohne') bleibt das Feld sichtbar und gesperrt, mit Satz, „KI-Einstellungen
  öffnen“ (`onOpenAiSettings` aus App.tsx) und „Erneut prüfen“. Ein Fehler der KI nennt seinen Grund über `reasonOf`
  (aiFailure.ts: `aiReason` am Fehler, auch ohne gespeicherten Beleg).
- **Stände zu einem Stichtag** (#1004, [ReadingsOnDateDrawer.tsx](../../client/src/components/ReadingsOnDateDrawer.tsx), Logik in
  [readingsOnDate.ts](../../client/src/readingsOnDate.ts)): „Stände zu einem Stichtag erfassen“ im Seitenkopf der Seite Zähler (nur mit
  Zählern) öffnet ein Fenster mit einem Datum und je Zähler einem Feld (Hinweis: Ort und letzter Stand). Leere Felder
  bleiben ohne Stand; Rückfragen wie bei der einzelnen Ablesung (`readingQuestionLines`) je Zähler mit Namen in einer
  Frage. Gespeichert in einem Aufruf, danach `UndoRun` mit „Rückgängig …“ für genau diesen Lauf. Zählerwechsel,
  Schätzung und Stichtagswert bleiben beim Fenster der einzelnen Ablesung. Tests: readingsOnDate.test.ts,
  pages/zaehlerStichtag.test.tsx.
- **Mietverhältnisse einlesen** (#695, [TenancyImportDrawer.tsx](../../client/src/components/TenancyImportDrawer.tsx), Logik in
  [tenancyImportView.ts](../../client/src/tenancyImportView.ts)): „Mietverhältnisse einlesen“ in der Karte „Mietverhältnisse“ der
  Stammdaten (neben „+ Mietverhältnis anlegen“, ohne Wohnung gesperrt mit demselben Grund) öffnet ein Seitenfenster nach
  demselben Muster: je Mietverhältnis eine Zeile (Zeilen der Datei, Wohnung, Mieter, gelesene Angaben aus `entryDetails`,
  Kennzeichen aus `TENANCY_STATUS_BADGE`), eine Wahl je unbekannter Wohnung (dazu „Nicht einlesen“), „Trotzdem anlegen“
  bei einer Überschneidung. Danach lädt die Seite den Bestand der App neu.
- **Von Hand erfassen aus dem Beleg** (#490 PR 3, #487 Teil 2, Logik in [receiptForm.ts](../../client/src/receiptForm.ts)): „Von Hand
  erfassen“ steht an jedem Beleg unter „Ohne Position“ (nicht neben „Weiter prüfen“; ohne KI als Primärknopf, gesperrt
  bei ungespeichertem Objekt oder Jahr) und an `KeptReceipt` im Eingang; Zählerfoto (Seite Zähler) und
  Lieferung („Lieferung anlegen“) bleiben, wie sie sind. Es führt über `openNewCostItem` (App.tsx) auf die Seite Kosten,
  vorher mit `useSwitchTo` in Objekt und Zeitraum des Belegs (`placeOf`); die Seite öffnet `receiptStart`, sobald
  Positionen, Zähler und Ablage da sind. **Entscheidung: Sprung ins vorhandene Formular statt eines Seitenfensters auf der
  Seite Belege.** Das Formular hängt an fast allem, was die Seite Kosten lädt (Positionen für gemerkten Schlüssel, Doppel
  und Aufteilen, Heizanlagen und Heizperioden, Zähler, abgeschlossene Abrechnung, Vorjahr); herausgelöst hätte die Seite
  Belege alles doppelt geladen, und der Zeitraum des Formulars ist der gewählte, nicht der des Ordners. Der Sprung kostet
  einen Seitenwechsel, „Zum Eingang“ führt nach dem Anlegen zurück. Im Formular: `ReceiptPreview` (ReceiptParts.tsx) oben,
  die Kostenart aus `categoryFromName` (je Wort; Straßennamen und das Wort nach „Am“, „An der“ … zählen nicht; keine oder
  mehrere Kostenarten: leer, die Auswahl zeigt die leere Wahl wie das Feld „Ziel“, Pflicht und gemeldet; ein Treffer
  steht gelb mit „Vorschlag aus dem Dateinamen“);
  `vendorPrevious` über die Vorlagen von `carryOverRows` (ganzer Name ohne Schreibweise, kein Präfix), „Übernehmen“ setzt
  `adoptPrevious` (Kostenart, Beschreibung, Schlüssel; Betrag, Lohnanteil, Beleg, Datum bleiben), dazu die
  Rechnungssteller des Vorjahres als `datalist`. **Rechnungsdatum** gehört zum Beleg (`PUT /api/uploads/:file`), nicht
  zur Position: Feld im Abschnitt „Beleg“, Teil von `value`; nur beim Anlegen und ohne gespeichertes Datum liest
  `receiptText` (pdfIntake.ts) die ersten zwei Seiten, `invoiceDateFromText` ([invoiceDateText.ts](../../client/src/invoiceDateText.ts))
  nimmt ein beschriftetes Datum („Rechnungsdatum“ vor „Datum“), nie ein fremd beschriftetes („fällig“, „bis“, „Stand“,
  „Leistungszeitraum“ …), sonst nur das einzige, und es steht gelb mit „Vorschlag aus dem Beleg“ und „Bestätigen“ da, bis
  jemand es ändert; nie ein Betrag. **Das Jahr der Zahlung** einer Heizposition richtet sich nur nach einem bestätigten
  oder gespeicherten Datum, nie nach einem Vorschlag; nur vorbelegt (`autoTaxYear`) folgt es jeder Änderung des Datums,
  gewählt bleibt es. Der Server zieht ein am Beleg geändertes Datum in dessen Auswertung mit (`followInvoiceDate`). Nach „Anlegen“ `forgetFile` (der Eintrag der Warteschlange ist erledigt), eine
  Bestätigung `div.ok` mit Fokus auf „Zum Eingang“; nach „Abbrechen“ dieselbe Zeile ohne Erfolgszeichen (`cancelled`):
  Der Beleg steht weiter im Eingang unter „Ohne Position“.
- **Handy** ([MobileNav.tsx](../../client/src/components/MobileNav.tsx)): unter 900 px (`MOBILE_QUERY`) statt der
  Seitenleiste ein angehefteter Kopf (☰, Titel, „Objekt · Zeitraum“, ⇅), ein Menüblatt als
  `<dialog>` mit `showModal()` und eine untere Leiste. Gezeichnet nach `matchMedia`, nicht nur per
  CSS, damit nichts doppelt im Baum steht. Objekt und Zeitraum wechseln im Blatt **ohne** es zu
  schließen (ein Auswahlfeld sendet bei jeder Pfeiltaste `change`). Ein offenes Seitenfenster macht
  Kopf und Leiste inert. Unter 640 px werden Datentabellen zu Karten (`<Table className="stacked">`,
  jede Zelle mit `data-label`, S23), Zahlenraster heften die erste Spalte an (`sticky-first`).
  Sicherheitsränder über `env(safe-area-inset-*)` an allem, was am Fensterrand steht (S24). Die untere Leiste führt zu
  den täglichen Seiten (`BOTTOM_TABS`: Cockpit, Eingang, Kosten, Mietkonto) und „Alle Seiten“ (#991, nicht „Mehr“, das
  heißt schon der Knopf der Abrechnung).

## Anmeldung (#528)

Regeln und Zustände stehen im Server (server/src/CLAUDE.md, „Anmeldung“); die Oberfläche liest nur `GET /api/auth`
([access.ts](../../client/src/access.ts)) und entscheidet daraus in [accessView.ts](../../client/src/accessView.ts) (ohne Seite prüfbar).

- **`AccessGate`** (App.tsx) liegt um die Schale: erst `/api/auth`, dann Einrichtung
  ([pages/Einrichtung.tsx](../../client/src/pages/Einrichtung.tsx)), Anmeldung ([pages/Anmeldung.tsx](../../client/src/pages/Anmeldung.tsx)) oder
  die App; bis zur Antwort bleibt die Seite leer (nichts blitzt auf). Die Provider der Schale hängen erst danach ein,
  sonst bekäme jede ihrer Fragen ein 401. Ohne lesbare Antwort (ältere Fassung, Netz weg) zeigt sie die App wie bisher.
  Der Code aus `#einrichtung=…` (so öffnet die Programmdatei den Browser) wird einmal gelesen und gleich aus der
  Adresse genommen (`takeSetupCode`); im Fenster hat die Einrichtung kein Codefeld.
- **Kein rohes `fetch`**: Jeder Abruf geht über `appFetch` (access.ts; `api()` nutzt ihn). Eine 401 mit `login` bzw.
  `setup` im Rumpf meldet das Ereignis `mietfuchs:anmeldung`, die Antwort geht unverändert an den Aufrufer weiter; ein
  falsches Passwort (401 ohne beides) meldet nichts. Wächter in access.test.ts: außerhalb von api.ts und access.ts kein
  `fetch(`. Backup-Download, pdf.js und `<img>` laufen am Helfer vorbei (der Browser schickt das Cookie trotzdem mit).
- **Anmeldedialog** ([LoginDialog.tsx](../../client/src/components/LoginDialog.tsx)): Läuft die Sitzung während der Arbeit ab,
  erscheint die Anmeldung als Dialog über der Seite, Eingaben und Entwürfe bleiben stehen. Er merkt sich den Fokus beim
  Scheitern und gibt ihn nach Erfolg zurück; die erste Anmeldung nach Fehlversuchen nennt ihre Zahl als Mitteilung.
  Meldet das Ereignis `setup`, fragt `AccessGate` neu (dann die Einrichtung statt des Dialogs). **Abgemeldet verdeckt
  er die Seite** (#774): Hintergrund `login-cover` in tw.css (deckend, `--bg`), die Schale in einem `div.contents` mit
  `inert`, kein „Schließen“, Esc schließt nicht; weiter nur mit Anmeldung oder Neuladen. Solange trägt `html` die Klasse
  `access-covered`: Im Druck steht nur ein Satz (tw.css, Wächter in uiRules.test.ts), Mitteilungen blendet feedback.tsx
  aus und sagt sie nicht an; was danach noch gilt, holt die Seite beim Nachladen neu.
- **Ende der Sitzung im Blick** (#774, [sessionWatch.ts](../../client/src/sessionWatch.ts), gestartet in `AccessGate` nur mit
  `session` aus `GET /api/auth`, also nie im Programmfenster, nie gekoppelt, nie ohne Anmeldung): Zeitgeber auf das Ende,
  dann Frage an den Server; Frage beim Sichtbarwerden und Fokus (höchstens alle 5 s); `keydown`, `pointerdown`, `wheel`
  und `touchmove` (passiv) bei
  sichtbarem Fenster melden sich mit `POST /api/auth/activity`, höchstens alle `gapOf(idleMs)` (zwei Minuten, bei kurzen
  Testzeiten ein Sechstel). `leadOf(idleMs)` vor dem Ende: Wer seit der letzten Meldung getippt oder geklickt hat, wird
  gemeldet statt gewarnt; sonst nach einer Frage an den Server (ein anderer Tab kann verlängert haben) die Vorwarnung
  `SessionWarning` (LoginDialog.tsx, `alertdialog`, „Angemeldet bleiben“, „Schließen“), nur bei sichtbarem Fenster,
  einmal je Ende (#791: die Antwort des Servers löste sie sonst in einer Schleife neu aus). Eingaben in der Vorwarnung
  (`data-session-warning`) zählen nicht als Arbeit: „Schließen“ verlängert nicht, nur „Angemeldet bleiben“ (`stayIn`).
  Tests: sessionWatch.test.ts (nachgebauter Server mit falscher Uhr), accessApp.test.tsx.
  **Mehrere Tabs**: `broadcastAccess`/`onAccessBroadcast` (access.ts, `BroadcastChannel` „mietfuchs-anmeldung“, nur
  `signedIn`/`signedOut`, nie eine Kennung); wer es hört, fragt den Server. Gesendet nach Anmelden, Einrichten, „Abmelden“
  und bemerktem Ablauf. **„Automatisch abmelden nach“** in der Karte „Anmeldung“ (`IdleSetting` in AccessCard.tsx, nur bei
  `password`, auch im Fenster mit Satz dazu, mit `envFixed` bedienbar): Entwurf am Feld, Stufen aus shared/sessionIdle.ts,
  angezeigt `idleMinutesOf(info.idleMinutes)`.
- **Netz weg** (#774): `appFetch` wirft statt des TypeError des Browsers („Failed to fetch“, „NetworkError …“, „Load
  failed“) `OfflineError` mit `OFFLINE_TEXT`; ein eigener Abbruch bleibt `AbortError`. `errorText` und `loadErrorText`
  übersetzen einen rohen Netzfehler, der doch vorbeikommt, in denselben Satz; `loadErrorText(e)` nimmt sonst den Satz des
  Servers (keine Entwicklertexte mehr, Wächter in access.test.ts). Gleiche Mitteilungen stehen nur einmal da
  (feedback.tsx). Nach einem Netzfehler (`OFFLINE_EVENT`) fragt `AccessGate` alle 2 s, bis Mietfuchs antwortet, und lädt
  dann über `announceSignedIn` nach (offene Formulare bleiben); ohne Sitzung kommt die Anmeldung. Zusammen mit dem Wächter gegen rohes
  `fetch(` erreicht kein englischer Text des Browsers die Oberfläche.
- **Karte „Anmeldung“** ([AccessCard.tsx](../../client/src/components/AccessCard.tsx), Felder in
  [AccessFields.tsx](../../client/src/components/AccessFields.tsx), Passphrase in [passphrase.ts](../../client/src/passphrase.ts)) in den
  Einstellungen, nur im Netz, mit Passwort oder im Übergang (`showsAccessCard`): „Passwort festlegen“ (mit Code, im
  Fenster ohne), „Passwort ändern“, „Auf allen Geräten abmelden“, „Anmeldung ausschalten …“ (Rückfrage); mit
  `envFixed` nur Anzeige. Im Übergang steht unten in der Seitenleiste „Ohne Passwort im Netz“
  ([AccessHint.tsx](../../client/src/components/AccessHint.tsx), wie NetworkHint), „⎋ Abmelden“ nur mit Sitzung, nie im Fenster
  (`showsSignOut`). Die Heimnetz-Karte fragt beim Einschalten nach dem Passwort (scripts/CLAUDE.md, Programmfenster).
  Verbunden mit einem Mietfuchs im Heimnetz steht „🔗 Verbunden mit …“ ([RemoteHint.tsx](../../client/src/components/RemoteHint.tsx),
  wie NetworkHint), beim ersten Start im Fenster bietet Umzug.tsx dazu den dritten Weg mit RemoteCard. Kopieren in die
  Zwischenablage immer über `copyText` ([copyText.ts](../../client/src/copyText.ts)): `navigator.clipboard` fehlt ohne sicheren
  Kontext (http im Heimnetz, nicht vertrautes Zertifikat).
- Tests: access.test.ts, accessView.test.ts, accessApp.test.tsx, Anmeldung.test.tsx, Einrichtung.test.tsx,
  AccessCard.test.tsx, Einstellungen.heimnetz.test.tsx. Beschriftungen zitiert die Anleitung (shared/guides.ts), Begriffe
  „Anmeldung“ und „Einrichtungscode“ im Lexikon.
