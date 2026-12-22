# Oberfläche

React 19 ohne Router: [App.tsx](src/App.tsx) schaltet per State zwischen den Seiten (`pages/`),
gruppiert nach Arbeitsphase in der Seitenleiste; Objekt und Zeitraum liegen in `PropertyProvider`
([src/property.tsx](src/property.tsx)) und `PeriodProvider` ([src/period.tsx](src/period.tsx)).
`api()` und die Helfer `parseEuro`, `fmtEuro`, `fmtDate` stehen in [src/api.ts](src/api.ts). Dark
Mode über `data-theme` auf `<html>`; **gedruckt wird immer hell**. PWA-Manifest und Icons in
`public/` (erzeugt von `server/scripts/make-icons.mjs`). Druck und PDF laufen über die Druckfunktion
des Browsers; Belege rendert pdf.js ([src/pdf.ts](src/pdf.ts)) **in der legacy-Fassung**
(`pdfjs-dist/legacy/build`), sonst bräuchte es die neuesten Browser (pdfIntake.pdfjs.test.ts wacht
darüber). Die Assets kopiert `vite-plugin-static-copy` nach `dist/pdfjs/`.

## Stile und Tokens

- **Tailwind v4 neben index.css**: Einstieg [src/tw.css](src/tw.css) (über `@tailwindcss/vite`, nur zur
  Bauzeit). index.css liegt vollständig in der Schicht `legacy`, Utilities darüber gewinnen.
  Weiteres CSS nur über tw.css in eine Schicht (ungeschichtet gewönne es gegen alles); eine eigene
  Regeldatei wie [src/fields.css](src/fields.css) hängt als Schicht `components` dazwischen. Darunter, in `base`, nur
  [src/measure.css](src/measure.css): Fließtext in `main` endet am Bildschirm nach 72ch, während `--page-max` (1440 px)
  Tabellen die Breite lässt; eine Regel in index.css mit eigener Breite geht vor. Die Wächter in uiRules.test.ts
  übersetzen tw.css ohne die eigenen Regeldateien, eine neue gehört in deren Liste.
  `!important` in `legacy` schlägt jede Utility (gewollt für `.no-print`). `dark:` gilt nur am
  Bildschirm. **Kein Preflight**, solange index.css lebt.
- **Tailwind erzeugt eine Utility für jedes passende Wort in `src/`**, auch in Kommentaren (Tests
  ausgenommen). Deshalb **keine Markdown-Dateien unter `src/`**, und Namen, die mit index.css
  kollidieren, nimmt tw.css mit `@source not inline` heraus (`sr-only`, `grow`, `grow-2`).
  Animationen in index.css heißen nie wie eine aus dem Theme.
- **Die Tokens in index.css sind die einzige Quelle**: `@theme inline` macht sie als `bg-card`,
  `text-muted`, `border-line` … benutzbar; die Standardpalette und Standardskalen sind abgeschaltet.
  Abstand `--space-N` (N × 4 px), Schrift `--text-*`, Gewicht `--weight-*`, Radius `--radius-*`,
  `--target` (36 px, 44 px bei Finger oder < 640 px), `--focus-ring`. Dunkle Tokens in
  `@media not print`.
- **Farben nur in `:root`-Blöcken**, eine neue Farbe als Token-Paar hell/dunkel; S6 rechnet die
  Kontraste nach. Gestaltung „Mittelweg“ (Werte in
  [docs/superpowers/specs/2026-10-18-oberflaeche-gesamtkonzept-design.md](../docs/superpowers/specs/2026-10-18-oberflaeche-gesamtkonzept-design.md)):
  zinc-Flächen, weiße Karten, Indigo nur für Primärknopf, Links, Fortschritt, Fokus, aktiven
  Menüpunkt und Objekt-Marke. Ausnahme nach freigegebenem Entwurf (#488): in „Hilfe & Begriffe“ die Kennzeile des
  Themas über einem Begriff, die Kästen „Trifft das auf Sie zu?“ und „Brauche ich das?“ (Akzent getönt), der gewählte
  Themenfilter und der Grund über einer Kachel in „Passend zu Ihrem Bestand“; dort trägt die Farbe die Gliederung, die der Nutzer so gesehen und gewollt hat.
  Knöpfe: `.btn`, `.btn.secondary`, `.btn.ghost`, `.btn.danger`.
- **Wächter in [src/uiRules.test.ts](src/uiRules.test.ts)** (sie fragen Tailwind selbst): S17 keine
  beliebigen Werte (`p-[13px]`), keine Standardpalette, keine Hex-/rgba-Werte außerhalb `:root`; S20
  keine Klasse in index.css mit Tailwind-Namen, Zahl der Regelzeilen von index.css darf nur sinken.
  Ausnahmelisten in den Wächtern nennen Grund und Anzahl und werden nur kürzer.

## Navigation und Seitenkopf

- **Objekt und Zeitraum wählt nur die Seitenleiste** (am Handy das Menüblatt mit demselben Inhalt),
  über den Baustein `Switcher`. Jede Seite zeigt beides in der **Kontextzeile** des `PageHeader`
  (`pageContextLine`; `context`: `period`, `calendar` für Mietkonto und Steuer, `property`, `none`).
  Auf Seiten bleiben nur andere Größen wählbar (Kalenderjahr bei abweichendem Zeitraum über
  `CalendarYearSelect`, Heizperiode, Jahr der Buchung, Objekt und Jahr eines Belegs ohne Position,
  Jahr der Zahlung). Wächter S18; Seitentests, die den Zeitraum wechseln, stellen `<PeriodSelect />`
  daneben. Auf einer Seite trägt der Umschalter die Beschriftung eines Felds (`switcher-field`, S30).
- **Seitenwechsel nur über `navigate`** in App.tsx (Navigation wie Sprünge aus Seiten); bei offenem
  Formular fragt er „Ungespeicherte Änderungen verwerfen?“. Navigation nur aus
  [src/nav.ts](src/nav.ts) (`Tab`, `NAV`, `BOTTOM_TABS`; S22). Nach dem Wechsel in ein Objekt ohne
  Wohnungen steht „Zurück zu …“.
- **Reiter innerhalb einer Seite nur über den Baustein** [Tabs.tsx](src/components/Tabs.tsx) (#991, Konzept
  docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md; Wächter S35): `Tabs` (W3C-Muster, wandernder
  `tabIndex`, Pfeiltasten, Pos1, Ende aus [tabs.ts](src/tabs.ts), Zahl `count` und Punkt `attention` mit Text für
  Vorleser), `TabPanel` (erst beim ersten Öffnen eingehängt, dann nur verborgen, damit Entwürfe den Wechsel überleben;
  `keepMounted` hängt sofort ein) und `useStoredTab` (Wahl je Sitzung, frühere Kennungen über `migrate`). Ein Sprung
  nennt den Reiter als `seite:reiter` (`navigate('wartung:geraete')`): Die Reiter, in die gesprungen werden kann, stehen
  in `PAGE_VIEWS` (nav.ts, mit Beschriftung; nav.ts importiert zur Laufzeit nichts aus dem Client, weil
  scripts/browser-check.mjs es mit Node lädt), App.tsx setzt einen `ViewJump` ([viewJump.tsx](src/viewJump.tsx)), und
  `useStoredTab(…, { page })` wählt ihn, auch bei offener Seite. `unterlagen:ordner` bleibt die Ansicht „Nach Kostenart“
  (`categoryJump`). Ein Schritt einer Anleitung nennt den Reiter mit `view` (shared/guides.ts); Knopf „Zu Seite · Reiter
  →“ (`guideStepLabel`), Ziel `guideStepTarget`. S36 prüft jedes Ziel aus Anleitungen, `RENAMED` und `PAGE_VIEWS`; ein
  Schritt auf eine Seite mit Reitern muss den Reiter nennen (nav.test.ts).
- **Einstellungen in Reitern** (#991, Schritt 2, [settingsTabs.ts](src/settingsTabs.ts)): Vermieter & Briefe,
  KI-Belegauswertung, Daten & Sicherung (mit den Rechtswerten), Verlauf, Zugang & Geräte, Über Mietfuchs; gemerkt je
  Sitzung (`mietfuchs.einstellungen.reiter`), Panels erst beim Öffnen eingehängt. Ein Sprung auf eine Karte (`section`)
  setzt erst den Reiter (`tabOfSection`), hervorgehoben wird, wenn er offen ist (`ready` von `useSectionJump`). Die
  Kontextzeile nennt das Objekt nur im Reiter „Verlauf“; dort nennt es auch der Filter („Nur „…““), die Einleitung folgt
  dessen Wahl (#999). Im Reiter „Zugang & Geräte“ steht, solange Mietfuchs nur auf
  diesem Rechner ohne Passwort läuft (nicht im Fenster, ohne Heimnetz- und Verbindungskarte), die Karte „Weitere Geräte“
  (`SecondDeviceCard`, #1004) mit dem Link `SECOND_DEVICE_URL` (shared/support.ts, Anker geprüft in issue-templates.test.ts). Die vier Vorlagen stehen als Karte „Vorlagen für Schreiben“
  mit je einer Zeile ([TemplateRow.tsx](src/components/TemplateRow.tsx): Name, Stand, „Bearbeiten“ mit dem Namen für
  Vorleser); was eine Vorlage ist, sagt ihr Fenster. Seitentests wählen den Reiter vorher über sessionStorage.
- **Stammdaten in Reitern** (#991, Schritt 3, [stammdatenTabs.ts](src/stammdatenTabs.ts)): Objekt (Karte, Weitere
  Objekte, Zeitraum), Wohnungen, Mietverhältnisse, Heizung; Zahl an Wohnungen und Mietverhältnissen. Ohne Wohnung beginnt
  die Seite im Reiter „Objekt“, sonst in „Mietverhältnisse“; gemerkt je Sitzung (`mietfuchs.stammdaten.reiter`). Ein
  Sprung (`focus`) wählt erst den Reiter (`stammdatenTabOf`), die Karten bekommen ihn erst, wenn der Reiter offen ist.
  Formulare (Mieterwechsel, Import, Fenster eines Mietverhältnisses aus einem Sprung) hängen außerhalb der Panels. Die
  Tabelle der Mietverhältnisse zeigt den heutigen Wert und die nächste Stufe (`scheduleText`, `prepaymentNow`, Stichtag
  `scheduleDay`: heute, nach dem Auszug der letzte Tag). Ein geänderter Name im Formular warnt (`nameChanged`,
  `NAME_CHANGE_WARNING`) und bietet „Mieterwechsel stattdessen“. Seltene Aktionen (Archivieren, Mieterwechsel …) stehen
  im Menü „Mehr“ (`ActionMenu`); gelöscht wird im Fenster „… bearbeiten“ (siehe „Löschen im Fenster“). Längere Erklärungen hinter ⓘ ([InfoTip.tsx](src/components/InfoTip.tsx),
  Popover über `usePopover`, Name = Frage). Seitentests wählen den Reiter vorher über sessionStorage.
- **Mietkonto und Kosten in Reitern** (#991, Schritt 4, [mietkontoTabs.ts](src/mietkontoTabs.ts)): Gastseiten
  [MietkontoReiter.tsx](src/pages/MietkontoReiter.tsx) (Zahlungen, Kontoauszug, Kautionen) und
  [KostenReiter.tsx](src/pages/KostenReiter.tsx) (Positionen, Überblick & Vorjahr; „Kosten je Wohnung“ war von #1010 bis
  #1128 ein dritter Reiter und ist jetzt ein Bericht, `kosten:wohnungen` leitet über `RENAMED` dorthin, eine gemerkte
  Wahl `wohnungen` fällt auf die Positionen); die bisherigen Seiten Mietkonto,
  Kontoauszug, Kosten und Uebersicht sind der Inhalt ihres Reiters und rendern mit `embedded` keinen Seitenkopf. Titel,
  Untertitel und Kontextzeile setzt die Gastseite je Reiter (Zahlungen `calendar`, Kontoauszug `none`, Kautionen
  `property` bzw. bei „Alle Objekte“ `none`); die Knöpfe behält die eingebettete Seite samt Zustand und stellt sie mit
  [TabActions.tsx](src/components/TabActions.tsx) (Portal) in den Kopf, nur solange ihr Reiter offen ist. Alte Ziele
  `kontoauszug` und `uebersicht` leiten über `RENAMED` weiter. Ein Sprung ins Mietkonto öffnet „Zahlungen“, jeder Sprung auf die Seite
  Kosten (auch `receiptStart`, `workStart`) die Positionen (`kostenTabOf`); nur der Reiter, in dem das Ziel liegt, bekommt `focus`. Gemerkt je Sitzung
  (`mietfuchs.mietkonto.reiter`, `mietfuchs.kosten.reiter`).
- **Seitenleiste** (#991, Schritt 5, `NAV` in nav.ts): Cockpit, dann „Laufend“, „Jahresabschluss“, „Haus & Verträge“, „Berichte“ (ohne Überschrift, mit Linie abgesetzt: `divider`, `.nav-divider` in tw.css, #1128);
  Einstellungen und Hilfe in der Gruppe `foot` (`nav-foot`, abgesetzt über dem Fuß). Liniensymbole als Kennung
  (`NAV_ICONS`), gezeichnet in [NavIcon.tsx](src/components/NavIcon.tsx) (eigene Zeichnung, kein Paket), auch in der
  unteren Leiste am Handy. Am Eingang die Zahl aus `useInboxCounts` ([useInboxCounts.ts](src/useInboxCounts.ts), dieselbe
  wie im Verweis der Seite Kosten und am Eingang, `inboxOpen`), in App.tsx außerhalb des Fragments, neu gefragt bei jedem
  Seitenwechsel und sobald ein Eintrag der Warteschlange fertig ist; Name für Vorleser „Eingang, 2 offen“.
- **Seite „Berichte“** (#1099, bis #1128 „Auswertungen“, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md,
  [pages/Berichte.tsx](src/pages/Berichte.tsx)): eigener Eintrag nach „Haus & Verträge“ (nicht im Jahresabschluss, Belegung
  und Müllmeldung braucht man das ganze Jahr), alte Kennung `auswertungen` über `RENAMED`; rechnet und lädt nichts.
  **Regel (#1128):** Ein Bericht wird nur gelesen, gedruckt oder exportiert und gehört hierher; eine Arbeitsansicht (man
  ändert dort etwas) bleibt auf ihrer Seite.
  Verzeichnis [reports.ts](src/reports.ts) (`REPORT_GROUPS`, `REPORTS`, `reportSections`): Einträge `report` stehen als
  Kacheln nach Fragen mit „Ansehen“; Einträge `link` (Zahlen, mit denen man in einer Arbeitsseite arbeitet: Kosten im
  Überblick, Zahlungen, offene Posten, Kautionen, Mietrückstände, Mieterhöhungen, Anlage V) stehen darunter als Liste
  „Zahlen in den Arbeitsseiten“ und springen mit `target` und `focus` dorthin (Knopf „Zu {Seite · Reiter} →“, `whereOf`).
  `fits` lässt einen Eintrag weg oder nennt den Grund statt des Knopfs. Ein Fenster öffnet das Sprungziel
  `{ kind: 'drawer', drawer }` (`useDrawerTarget` in focus.ts, nur noch „Mieterhöhungen im Überblick“), die Mietrückstände
  `{ kind: 'section', section: 'rentArrears' }` (Cockpit zeigt „Alle Objekte“ über `showAll`, ohne die gemerkte Wahl).
  **Seit #1128 Schritt 3 hier**: „Kosten je Wohnung“ (`costsByUnit`, vorher Reiter der Kosten), „Ergebnis je Mieter“ und
  „Ergebnis aller Objekte“ (`tenantResults`, `tenantResultsAll`, vorher Fenster der Abrechnung), „Belegung“ und
  „Müllmeldung“ (`occupancy`, `wasteReport`, vorher Fenster im Reiter „Wohnungen“). Ihre Knöpfe an den alten Orten
  rufen `navigate('berichte:<Kennung>')`; die früheren Sprungziele (`drawer` `tenantOverview`, `tenantOverviewAll`,
  `occupancy`, `wasteReport`, `section` `costsByUnit`) gibt es nicht mehr. Einstellungen (Vermieter im Kopf des Blatts
  „Ergebnis je Mieter“) bekommt ein Bericht als `settings` in `ReportViewProps`.
  Ein neuer Bericht ist ein Eintrag `report` plus Baustein in `REPORT_VIEWS` ([reportViews.tsx](src/reportViews.tsx))
  und eine Ansicht in `PAGE_VIEWS.berichte` (nav.ts, Kennung = `ReportViewId`, Beschriftung = Titel der Kachel,
  reports.test.ts); ohne Gruppe unter „Neue Berichte“, das ohne Eintrag fehlt. **Seit #1128 kein Seitenfenster**: Der
  Baustein zeichnet [ReportFrame.tsx](src/components/ReportFrame.tsx) („← Alle Berichte“, Titel mit Fokus beim Öffnen,
  Drucken und CSV rechts, Inhalt in einer Karte), die Seite zeigt ihn statt der Kacheln über die ganze Breite; zurück
  bekommt der Knopf der Kachel den Fokus (`data-report-view`). `berichte:<Kennung>` springt hinein (`useViewJump`), auch
  aus der Suche (schon offen: Fokus auf den Titel); passt der Bericht nicht zum Bestand (`fits`), zeigt der Sprung die
  Kacheln mit dem Grund. Der aus der Kachel geöffnete Bericht ist je Sitzung gemerkt (`mietfuchs.berichte.bericht`) und
  übersteht den Wechsel von Objekt und Zeitraum; einer aus einem Sprung nicht, sonst landete ein späterer Klick auf
  „Berichte“ in ihm. Ohne Knopf an der Kachel geht der Fokus zurück auf den Seitentitel. Im „Ergebnis aller Objekte“
  nennt die Kontextzeile „Alle Objekte“ (`allProperties` am `PageHeader`). Eine
  Wahl im Bericht (Jahr, Objekte) ist Ansicht, kein Pflichtfeld (S25) und kein offenes Formular.
  **„Überschuss je Objekt über die Jahre“** (#1100, `surplus`, Gruppe `steuer`,
  [SurplusYearsReport.tsx](src/components/SurplusYearsReport.tsx), Logik in [surplusView.ts](src/surplusView.ts) und
  shared/surplusYears.ts): lädt `GET /api/tax/overview/years` einmal (installationsweit) und wählt nur aus, „Objekte“
  ab zwei nicht archivierten; je Jahr Einnahmen, Werbungskosten, Überschuss, Veränderung zum gezeigten Vorjahr (Betrag,
  darunter Prozent nur bei einem Vorjahr ungleich 0), ein Jahr mit Fehler als Satz; führende Jahre ohne Betrag lässt der
  Server weg. Je Jahr „Steuer {Jahr} ansehen“ (`useSwitchCalendarYear`, dann Seite Steuer; bei allen Objekten mit
  Sprungziel `section`/`taxOverview` auf die Karte „Alle Objekte {Jahr}“, Steuer.tsx nimmt dafür `focus`). `Chart` gruppiert mit eigener Tabelle
  (`table`), Druck als Blatt `print-surplus` (tenant-overview.css, Fall `ueberschuss-je-jahr` in
  scripts/print-width-views.mjs), CSV vom Server.
- **Betriebskosten je m² im Verlauf** (#1101, [CostPerAreaReport.tsx](src/components/CostPerAreaReport.tsx), Zeilen und
  Texte in [costPerAreaView.ts](src/costPerAreaView.ts)): Baustein `costPerM2` in `REPORT_VIEWS`, Kachel unter „Was kostet
  mein Haus?“ (ab einer Wohnung). Lädt `GET /api/cost-per-area` (Server: server/src/CLAUDE.md), rechnet nichts: Diagramm
  der Betriebskosten je m² (`Chart`, nur Zeiträume mit Fläche), Tabelle je Zeitraum (Veränderung als zweite Zeile unter
  dem Betrag, als eigene Spalten passte das Blatt nicht), Tabelle je Kostenart, Gründe je Zeitraum als Zeile darunter
  (`periodNotes` in shared/costPerArea.ts, dieselben wie in der CSV: ohne Fläche, Einheiten ohne Wohnfläche, ohne Vergleich,
  getrennte Heizung, „Ausgleich zur Abrechnung“). Ein laufender Zeitraum heißt „läuft noch“ und hat keine Veränderung in
  Prozent; Rumpf und laufender Zeitraum stehen in der Beschriftung des Diagramms, der Wechsel zur getrennten Heizung als Satz
  darunter. Im Druck zeigt die Tabelle je Kostenart die letzten `PRINT_CATEGORY_PERIODS` (6) Zeiträume mit Satz.
  Drucken als Portal (`print-cost-per-area` in tenant-overview.css, A4 quer, Fall `betriebskosten-je-m2` in
  scripts/print-width-views.mjs), CSV vom Server. Primärknopf „Drucken“ (Ausnahme in S16).
- **Miete im Verlauf** (#1107, [RentHistoryReport.tsx](src/components/RentHistoryReport.tsx), Texte und Zeilen in
  [rentHistoryView.ts](src/rentHistoryView.ts)): Baustein `rentHistory` in `REPORT_VIEWS`, Kachel unter „Wo ist Luft bei
  der Miete?“ (ab einem Mietverhältnis). Lädt `GET /api/rent-history` (Server: server/src/CLAUDE.md), rechnet nichts:
  Linien je Wohnung der Kaltmiete je m² (`Chart` `line`; eine Lücke ist `null`, die Linie bricht ab, kein Punkt, keine
  Zahl), darunter eine Tabelle (`stacked`, je Stichtag Miete, je m², Mieter; Lücke leer, nie 0; letzte Änderung; Zeilen
  „Abstand je m²“ für Wohnungen und Zimmer getrennt). Sie ist zugleich die Tabelle des Diagramms (`table` an `Chart`, wie
  #1100), damit keine zweite dasteht. Spaltenkopf das Jahr (`columnHead`), Beschriftung der Zelle der Tag (`columnLabel`).
  Im Druck nur die letzten fünf Jahre und heute (`printedReport`, mit Satz): Die Prüfung der Druckbreite misst auch ein
  Blatt quer an 186 mm, zehn Jahre ragten hinaus. Drucken als Portal (`print-rent-history` in tenant-overview.css, A4 quer, Fall
  `miete-im-verlauf` in scripts/print-width-views.mjs), CSV vom Server. Primärknopf „Drucken“ (Ausnahme in S16).
- **Ergebnisse der Abrechnungen über die Jahre** (#1109, [ResultHistoryReport.tsx](src/components/ResultHistoryReport.tsx),
  Texte und Zeilen in [resultHistoryView.ts](src/resultHistoryView.ts)): Baustein `resultHistory` in `REPORT_VIEWS`, Kachel
  unter „Was ergibt die Abrechnung?“ (ab einem Mietverhältnis), bewusst anders benannt als „Nachzahlungen und Guthaben aus
  Abrechnungen“ (offene Posten im Mietkonto, bleibt). Lädt `GET /api/result-history` (Server: server/src/CLAUDE.md),
  rechnet nichts: Balken Nachzahlungen und Guthaben je Zeitraum mit Ergebnis (`Chart` `grouped`), dessen Tabelle die
  Summen je Zeitraum mit Stand („vorläufig“, „läuft noch“) und Deckung ist (`table` an `Chart`, wie #1100); darunter je
  Mieter mit Hinweis (`TextNotice`, Tatsache und § 560 Abs. 4 BGB bzw. bei Gewerbe „nach Ihrem Vertrag“, kein Rat) und die Tabelle je Mieter (`stacked`, je
  Zeitraum das Ergebnis in Worten über `resultText`, Betriebs- und Heizkosten darunter nur mit Heizkostenzeile, ohne Ergebnis
  der Grund, Lücke leer; Nachzahlung über einer Monatsvorauszahlung fett und in Worten). Im Druck die Tabelle je Mieter nur
  mit den letzten fünf Zeiträumen (`printedReport`, mit Satz). Drucken als Portal (`print-result-history` in
  tenant-overview.css, A4 quer, Fall `ergebnisse-ueber-die-jahre` in scripts/print-width-views.mjs), CSV vom Server.
  Primärknopf „Drucken“ (Ausnahme in S16).
- **Instandhaltung je Objekt** (#1110, [MaintenanceHistoryReport.tsx](src/components/MaintenanceHistoryReport.tsx), Texte
  und Zeilen in [maintenanceHistoryView.ts](src/maintenanceHistoryView.ts)): Baustein `maintenance` in `REPORT_VIEWS`,
  Kachel unter „Was kostet mein Haus?“ (ab einer Wohnung). Lädt `GET /api/maintenance-history` (Server: server/src/CLAUDE.md),
  rechnet nichts: `Chart` gestapelt je Jahr (einer Wohnung zugeordnet, ganzes Haus), Tabelle je Jahr mit Werbungskosten
  und Satz zur Abweichung (`taxNote`), das Mittel als Satz (Obergrenze, auch Verwaltung; übersprungene Jahre, Archivierung, heutige Fläche) ohne Empfehlung einer Höhe, Tabelle je Einheit (Spalte je Jahr,
  Mittel, je m²), je Jahr ein `<details>` mit Arbeiten und Positionen, Arbeiten ohne Betrag mit Grund. Ein Jahr mit Fehler
  bleibt leer, nie 0. Drucken als Portal (`print-maintenance-history` in tenant-overview.css, A4 quer, je Einheit die
  letzten acht Jahre mit Satz, Fall `instandhaltung` in scripts/print-width-views.mjs), CSV vom Server. Primärknopf
  „Drucken“ (Ausnahme in S16).
- **Text-Regeln** (#991, Schritt 7, Konzept Abschnitt 4): Der Satz direkt unter der Überschrift einer Karte ist eine
  Zeile, höchstens 140 Zeichen Text (Wächter S37 in uiRules.test.ts, gemessen ohne `{…}` und ohne den Inhalt eines ⓘ).
  Was darüber hinaus erklärt, steht hinter ⓘ ([InfoTip.tsx](src/components/InfoTip.tsx)), darunter in der Karte oder im
  Fenster, das der Knopf öffnet; Aufforderung, Betrag, Frist und Folge bleiben offen. Ein Satz, der nur sagt, was der
  Knopf daneben sagt, entfällt. Kein `title` an einem Knopf, der gesperrt sein kann (S38): Der Grund steht sichtbar
  daneben, ein Knopf mit Symbol ohne Wort trägt `aria-label`.
- **Eine Warteschlange der KI-Auswertung für die App** (#490, [evaluationQueue.ts](src/evaluationQueue.ts)):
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
- **Seite „Eingang“** (#802 PR 3, vorher Seite „Belege“ mit zwei Reitern, #490; [pages/Eingang.tsx](src/pages/Eingang.tsx)
  mit Seitenkopf, darunter [pages/Belege.tsx](src/pages/Belege.tsx) mit `view="eingang"`, Logik in
  [belegeView.ts](src/belegeView.ts)). `Belege` zeigt genau eine Ansicht (`view`, Pflicht): `eingang` auf der Seite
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
  [receiptStock.ts](src/receiptStock.ts)); Karte, Vorschaubild, Zuordnen, Objekt und Jahr eines Belegs und „Betrag
  prüfen“ (`useAttach`) teilen beide aus [ReceiptParts.tsx](src/components/ReceiptParts.tsx). Ein Sprung zu einem Beleg
  (`openReceipt`, auch „Im Eingang zeigen“ aus der Suche) geht ohne Position in den Eingang, sonst in den Ordner, und
  hebt ihn kurz hervor (`useHighlight`); gehört er einem anderen Objekt oder Jahr, wechselt die Seite erst mit
  `useSwitchTo` dorthin (`placeOf`, `periodKeyOfYear`), sonst nennt eine Meldung den Grund. `splitTarget` wirft bei einem
  unbekannten Ziel. **Eingang** ([pages/BelegeEingang.tsx](src/pages/BelegeEingang.tsx)): Ablage (meldet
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
  [inboxPeriod.ts](src/inboxPeriod.ts)): Filter aus `inboxFilter` (receipts.ts; dieselbe Stelle für Eingang, Zahl am
  Reiter und Übersicht aller Objekte), Gruppen und Sprünge nach `inboxPeriodKey`, Positionen zum Zuordnen nach
  `attachPeriods` (auch „Aus dem Eingang …“ im Ordner), das Feld am Beleg heißt „Zeitraum für …“ und speist sich aus
  `inboxPeriodOptions` (Wert der Schlüssel, gesendet Jahr und Zeitraum; bestimmt eine Auswertung den Zeitraum, ist ein
  Zeitraum gesperrt (Option deaktiviert, Satz darunter), in den sie nach `periodAfterPlacing` nicht wechselte (dieselbe
  Voraussage wie der Server, Angaben aus `assessment.placement`); ohne Objekt „Jahr“); hochgeladen wird mit dem Zeitraum der Seite. Ein anderes Objekt springt in
  seinen eigenen Zeitraum.
  Beim Kalenderobjekt bleibt es beim Jahr. **Mehrere auf einmal** (#974, Regeln in [inboxSelection.ts](src/inboxSelection.ts),
  Bausteine in [InboxBulk.tsx](src/components/InboxBulk.tsx), Test pages/eingangAuswahl.test.tsx): je Karte unter „Ohne
  Position“ ein Kontrollkästchen (`ReceiptItem.selection`, nicht an der Karte einer Auswertung), darüber „Alle auswählen (N)“
  mit Teilzustand (`indeterminate`; nimmt auch, was hinter „Ältere anzeigen“ steht), die Zahl als `status` für Vorleser.
  **Suche, Sortierung, Chips „Dateiart“** über den Baustein der Tabellen (#1051 Schritt 3, [inboxTable.ts](src/inboxTable.ts),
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
  [intakeClassify.ts](src/intakeClassify.ts), Zeilen in [IntakeDocuments.tsx](src/components/IntakeDocuments.tsx)): die
  Ablage nimmt jede Datei; `classifyIntake` entscheidet örtlich (Name, Typ, Pfad): Rechnung (Name, XML) und unklar (PDF
  ohne Hinweis, jedes Bild ohne Art im Namen, denn es kann ein Zählerfoto sein) gehen wie bisher zur Auswertung, ein am
  Namen oder Pfad erkanntes Dokument nur über `/api/upload` in den Posteingang und unter „Dokumente bestätigen“ (nie an
  eine KI; Kontoauszüge nicht). Platz aus Mietername (Wort ab vier Buchstaben) oder Wohnungsname, Datum aus dem Namen,
  sonst heute. „Passt“ schickt `asDocumentBody` an `POST /api/uploads/:file/as-document` (Nummer erst dann), „Ist eine
  Rechnung oder ein Zählerfoto“ wertet aus (`evaluate`), „Ist keine Rechnung“ an einer Karte unter „Ohne Position“ stellt
  sie zur Bestätigung (solange nicht unter „Ohne Position“). „Ordner einlesen …“ (`webkitdirectory`), „Ordner übernehmen“
  legt die Unterordner unter dem gewählten Ordner am Platz an (je Pfad einmal, vorhandene gleichen Namens werden
  genommen). Die Zeilen leben nur in der Seite (`useOpenForm`, solange welche stehen); nach dem Neuladen stehen die
  Dateien unter „Ohne Position“. Tests: intakeClassify.test.ts, pages/eingangDokumente.test.tsx, Brückentest. **Ordner** ([pages/BelegeOrdner.tsx](src/pages/BelegeOrdner.tsx)): wie früher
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
  Regeln in [costSelection.ts](src/costSelection.ts) und shared/costBulk.ts, Bausteine in [CostBulk.tsx](src/components/CostBulk.tsx),
  Test pages/kostenAuswahl.test.tsx): ab zwei Positionen ein Kästchen am Anfang der Zelle „Kostenart“ (`row-select`; als eigene Spalte
  würde es am Handy zum Titel der Karte), `SelectAllRow` aus dem Eingang mit `countText`. **Auswählbar ist nur, was die Tabelle zeigt** (`result.shown`); Ausgeblendetes fällt über
  `keepPresent` heraus. Anders als im Eingang ganz oder gar nicht (`PUT /api/cost-items/bulk`, `POST /api/cost-items/delete`,
  je Position `mark` = `costItemMark`); bei `stale` lädt die Seite neu und behält die Auswahl. Ablehnungen im
  offenen Fenster dort, beim Löschen als `ErrorSummary` über der Leiste; ist die Abrechnung des Zeitraums abgeschlossen, sperrt
  die Leiste mit Grund. Fokus danach auf
  „Alle auswählen“, sonst „+ Kostenposition anlegen“. Das Fenster „Ausgewählte Positionen ändern“ nennt, was außen vor
  bleibt (`planSkipText`), und beim Schlüssel den Hinweis `keyChangeNotice` je Position.
- **Ein Eingang** (#765, Punkt 5, [inboxReferral.ts](src/inboxReferral.ts)): Abgelegt und ausgewertet wird nur auf der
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
- **Seite „Unterlagen“** (#802, [pages/Unterlagen.tsx](src/pages/Unterlagen.tsx), Logik in [unterlagenView.ts](src/unterlagenView.ts),
  Baum [ArchiveTree.tsx](src/components/ArchiveTree.tsx); ersetzt die Seite „Dokumente“, `splitTarget('dokumente')` leitet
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
- **Objekte archivieren** (#802, Entwurf 15, [archiveForm.ts](src/archiveForm.ts), [ArchiveDrawer.tsx](src/components/ArchiveDrawer.tsx)):
  „Archivieren …“ im Menü „Mehr“ der Karte „Objekt“ (seit #991 Schritt 3, vorher ein Knopf in der Karte; gelöscht wird
  im Fenster „Objekt bearbeiten“, erst ab zwei Objekten), Fenster mit Übergang, Grund, Kaufvertrag nur bei „verkauft“, darunter `archiveQuestion`, `privateSaleHint` und
  die offenen Punkte aus `archive-check` (mit dem gewählten Grund, `archiveCheckUrl`; ein laufendes Mietverhältnis beim
  Verkauf trägt „Mietverhältnis öffnen“, das das Fenster schließt und über `onEditTenancy` von PropertyCard das Formular
  der Stammdaten öffnet; PropertyCard hebt die Eingaben auf und reicht sie beim erneuten Öffnen als `initial` herein). Archiviert zeigt die Karte das Banner „Archiviert seit …“ mit
  „Wiederherstellen“. Die Objektauswahl der Seitenleiste nimmt Gruppen (`propertyGroups`, `Switcher.groups`):
  archivierte nur mit „Archivierte anzeigen“ (`mietfuchs.archived.show`), das gewählte immer; der Eingang zeigt sie unter
  „Archiviert“. Die Übersicht des Cockpits nennt je archiviertem Objekt „<Objekt> (archiviert): n Dinge offen“.
- **Seite „Ausstattung & Wartung“** (#801, [pages/Wartung.tsx](src/pages/Wartung.tsx), Logik in
  [equipmentForm.ts](src/equipmentForm.ts)): je Bereich (ganzes Haus, bei einer Eigentumswohnung „Gemeinschaftseigentum“,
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
  **Drei Reiter** (Entwurf 2026-12-05 9.1, [maintenanceView.ts](src/maintenanceView.ts)): „Anstehend“ (Voreinstellung),
  „Geräte“ (die Karten je Bereich oben), „Erledigt & Schäden“; über den Baustein Tabs mit `keepMounted` (alle
  eingehängt), Wahl je Sitzung (`mietfuchs.wartung.reiter`), Sprung `wartung:<Reiter>`. Alte Kennungen leiten über `maintenanceTabFor` weiter (pruefungen → anstehend, ausstattung →
  geraete, arbeiten und schaeden → erledigt, kosten → bisher „Kosten je Wohnung“, `maintenanceTabFor` nennt dafür das Ziel
  `berichte:costsByUnit`, die gemerkte Wahl fällt auf „Anstehend“). **Steckbrief je Wohnung** (9.4,
  [unitProfile.ts](src/unitProfile.ts), [UnitProfile.tsx](src/components/UnitProfile.tsx)): in der Karte jeder Wohnung
  „Steckbrief: <Wohnung>“ (`DisclosureButton`, kein Seitenfenster: nur Anzeige) mit Ausstattung samt Stückzahl, als
  Nächstes (Termine der Pflichten der Wohnung samt Eichfrist ihrer Zähler, nach den Regeln des Plans; lädt
  `GET /api/duties` selbst, neu mit `stamp`), zuletzt (Arbeiten und Schäden der Wohnung und ihrer Geräte samt
  Sammelarbeiten über `dutyEquipmentIds`, Kosten der verknüpften Positionen, ohne Position kein Betrag, eine Sammelarbeit
  über die Wohnung hinaus „für n Geräte“ ohne Betrag) und „Zum Ordner der Wohnung“: Knoten und Pfad aus
  `buildArchiveTree` (bei einer vermieteten Eigentumswohnung der des Objekts, archiviert unter „Archivierte Objekte“),
  `showInArchive` schreibt den Zustand der Unterlagen (gewählt, Pfad aufgeklappt), dann `navigate('unterlagen')`. Tests: unitProfile.test.ts, pages/wartungSteckbrief.test.tsx.
  **Reiter „Anstehend“**
  (früher „Prüfungen“, [pages/WartungPruefungen.tsx](src/pages/WartungPruefungen.tsx), Gruppen und Texte in [dutyView.ts](src/dutyView.ts),
  Formulare in [dutyForm.ts](src/dutyForm.ts)): oben nur, was in den nächsten 90 Tagen ansteht, und jede offene Angabe;
  „Später“, Gemeinschaft, Mieter, Information und Ausgeschaltetes eingeklappt darunter (`splitDutyGroups`, `<details
  data-duty-fold>`, ein Sprung zur Gruppe klappt auf). **„Liste | Jahresplan“** (9.3, [yearPlan.ts](src/yearPlan.ts),
  [YearPlan.tsx](src/components/YearPlan.tsx)): Umschalter mit `aria-pressed`, gemerkt je Browser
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
  **Reiter „Erledigt & Schäden“** (9.5, [WartungErledigt.tsx](src/pages/WartungErledigt.tsx), Reihenfolge `historyRows`):
  Arbeiten und Schäden in einer Liste nach Datum (am selben Tag der Schaden zuerst), Filter „Nur Schäden“ und „Nur offene
  Schäden“ (Ansicht, speichern nichts), im Kartenkopf „Kosten je Wohnung“, das in den Bericht der Seite „Berichte“ führt
  (`berichte:costsByUnit`, [CostsByUnitReport.tsx](src/components/CostsByUnitReport.tsx)). Zeilen und Fenster der Arbeiten (PR 5, Logik in [workForm.ts](src/workForm.ts)): Arbeiten und
  Kostenpositionen lädt die Seite mit der Ausstattung; das Fenster „Arbeit“ ([WorkDrawer.tsx](src/components/WorkDrawer.tsx),
  frisch geholt, `ifUnchanged`) hält die Seite für alle Wege: „+ Arbeit anlegen“, ✎ in der Liste, „Arbeit anlegen“ im
  Menü „Mehr“ jeder Gerätezeile (Ort vorbelegt) und jeder Prüfung (`DutyGroupCard` mit `onWork`/`onDocument`; Gerät,
  Pflicht und Art „Prüfung“ vorbelegt). **Kein Betrag im Fenster**: Es verknüpft Kostenpositionen des Objekts um das Jahr
  der Arbeit (`workCostChoices`, bei Reparatur, Erneuerung und Einbau nicht umlagefähige zuerst; ohne Tag nennt
  `workCostEmptyText` kein Jahr) und sagt, dass der Betrag auf der Seite Kosten oder über den Beleg entsteht.
  **„Kostenposition anlegen“** (Praxisrunde B, Logik in [workInvoice.ts](src/workInvoice.ts)): kein neuer Geldweg. Das Fenster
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
  Beide Fenster zeigen ihre Dokumente mit Link und „+ Dokument anlegen“ ([AttachedDocuments.tsx](src/components/AttachedDocuments.tsx),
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
  [DamageDrawer.tsx](src/components/DamageDrawer.tsx), Logik in [damageForm.ts](src/damageForm.ts)): offene zuerst, Kosten
  je Schaden als Summe der Positionen seiner Arbeiten (`damageRows`, jede Position einmal). ✎ öffnet das Fenster
  (frisch geholt, `ifUnchanged`), „Mehr“ je Zeile „Arbeit anlegen“ (Schaden, Ort und Art Reparatur vorbelegt) und
  „Dokument anlegen“ (Bezug `d:<Schaden>`); hat die Wohnung des Orts am Tag „bemerkt am“ genau ein Mietverhältnis, ist es
  vorgewählt (`withDamagePlace` über `soleTenancyOf`). **Kein Betrag im Fenster**; bei Ursache „durch den Mieter“ mit
  Mietverhältnis ein Satz und „Zur Kaution“ (`onNavigate` mit `{ kind: 'deposit', tenancyId }` in die Stammdaten), bei
  Versicherung „erstattet“ der Weg über eine Gutschrift. Das Fenster „Arbeit“ hat „Zum Schaden“, sobald es Schäden gibt.
  Tests: damageForm.test.ts, pages/wartungSchaeden.test.tsx.
  **Kalender** (PR 8, [CalendarCards.tsx](src/components/CalendarCards.tsx), Texte in [calendarView.ts](src/calendarView.ts)):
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
- **Reiter „Kontoauszug“ des Mietkontos** (#188, seit #991 keine eigene Seite, [pages/Kontoauszug.tsx](src/pages/Kontoauszug.tsx), Logik in [bankView.ts](src/bankView.ts)):
  unabhängig vom gewählten Objekt (`context="none"`), denn ein Konto empfängt Mieten mehrerer Häuser; die
  Mietverhältnisse aller Objekte liefert `GET /api/bank/tenancies`. Einlesen im Seitenfenster
  [BankImportDrawer.tsx](src/components/BankImportDrawer.tsx) (Primärknopf „Einlesen“, Ausnahme in S16): jede Antwort plant
  neu, 409 zeigt die neue Vorschau. Offene Umsätze in [BankOpenTable.tsx](src/components/BankOpenTable.tsx) (`stacked`,
  Ampel immer mit Grund als Text; die Zuordnung in eigener Zeile `tr.row-notices` über alle Spalten, denn als Spalte war
  das Auswahlfeld so breit wie das längste Mietverhältnis und die Tabelle breiter als die Karte), „Alle grünen übernehmen (n)“ mit einer Rückfrage; eine vom Vorschlag abweichende Wahl
  meldet die Seite als offenes Formular. Bei Art „Miete“ hat jeder Teil das Monatsfeld „Für Monat (laut Verwendungszweck)“
  (#693, `RowPart.month`): vorbelegt nur aus `suggestion.target.designatedMonth` (dann gelbe Zeile und das Abzeichen
  „Vorschlag aus dem Zweck“, solange der Wert noch der vorgeschlagene ist, `suggestedMonth`), sonst leer und von Hand
  füllbar; gesendet wird der Monat nur bei Art Miete, ein Text, der kein Monat ist, macht die Zeile unbuchbar (`rowProblem`).
  Steht ein Monat im Feld, sagt ein Satz darunter die Wirkung (`BANK_MONTH_HINT`: Tilgung und Steuerübersicht). Konten in [BankAccountsCard.tsx](src/components/BankAccountsCard.tsx), gemerkte Zahler mit „Entfernen …“ in [BankPayersCard.tsx](src/components/BankPayersCard.tsx). Trägt eine Rückfrage `suggestion`, belegt das Fenster die Antwort vor (nur ohne eigene Antwort) und nennt den Grund am Feld „Mietverhältnis“. **Nichts
  davon geht in den Browserspeicher**: Rückfragen der Vorschau nennen private Umsätze. Der Eingang der Belege setzt an
  die Ablehnung eines Auszugs (`isBankFileError`) den Knopf „Zum Kontoauszug“ (`mietkonto:kontoauszug`).
- **Zählerstände einlesen** (#695, [ReadingImportDrawer.tsx](src/components/ReadingImportDrawer.tsx), Logik in
  [readingImportView.ts](src/readingImportView.ts)): „Zählerstände einlesen“ im Seitenkopf der Seite Zähler öffnet ein
  Seitenfenster nach dem Muster des Kontoauszugs (Primärknopf „Einlesen“, Ausnahme in S16): Vorlage als Link mit
  `download`, Dateifeld, dann die Vorschau des Servers je Zeile (Kennzeichen mit Wort aus `STATUS_BADGE`, Grund
  darunter). Jede Antwort plant neu (Folgenummer), 409 zeigt die neue Vorschau. Ein nicht eindeutiger Zähler ist ein
  Auswahlfeld je Zähler der Tabelle (Kandidaten des Servers, dazu „Nicht einlesen“), eine Rückfrage ein Häkchen
  „Trotzdem einlesen“ an der Zeile, ein mehrdeutiger Stand („123.456“) ein Auswahlfeld mit beiden Lesarten für die ganze
  Datei (`numberOptions`); nichts davon speichert. Die Spalte „Stand“ zeigt den **gelesenen** Wert deutsch mit Einheit und,
  wenn er vom Text der Datei abweicht, beides (`standText`: „123,456 m³ (Datei: 123.456)“); die Spalte „Zähler“ nennt
  unter dem gefundenen Zähler immer, was die Datei schrieb. Welche Zeile was wird, entscheidet nur der Server. Von den
  Zeilen ohne Befund zeigt die Tabelle die ersten 200 (`shownRows`), jede mit Befund immer. Die Mitteilung danach nennt
  den Rückweg über den Verlauf. Das Objekt ist das gewählte (`withProperty`).
  **„Aus PDF oder Bild lesen (KI)“** (#896, Vorbereitung in [readingListIntake.ts](src/readingListIntake.ts), Texte in
  [readingListView.ts](src/readingListView.ts)): Ein PDF liest der Browser wie einen Beleg (je Seite die Textebene ab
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
- **Stände zu einem Stichtag** (#1004, [ReadingsOnDateDrawer.tsx](src/components/ReadingsOnDateDrawer.tsx), Logik in
  [readingsOnDate.ts](src/readingsOnDate.ts)): „Stände zu einem Stichtag erfassen“ im Seitenkopf der Seite Zähler (nur mit
  Zählern) öffnet ein Fenster mit einem Datum und je Zähler einem Feld (Hinweis: Ort und letzter Stand). Leere Felder
  bleiben ohne Stand; Rückfragen wie bei der einzelnen Ablesung (`readingQuestionLines`) je Zähler mit Namen in einer
  Frage. Gespeichert in einem Aufruf, danach `UndoRun` mit „Rückgängig …“ für genau diesen Lauf. Zählerwechsel,
  Schätzung und Stichtagswert bleiben beim Fenster der einzelnen Ablesung. Tests: readingsOnDate.test.ts,
  pages/zaehlerStichtag.test.tsx.
- **Mietverhältnisse einlesen** (#695, [TenancyImportDrawer.tsx](src/components/TenancyImportDrawer.tsx), Logik in
  [tenancyImportView.ts](src/tenancyImportView.ts)): „Mietverhältnisse einlesen“ in der Karte „Mietverhältnisse“ der
  Stammdaten (neben „+ Mietverhältnis anlegen“, ohne Wohnung gesperrt mit demselben Grund) öffnet ein Seitenfenster nach
  demselben Muster: je Mietverhältnis eine Zeile (Zeilen der Datei, Wohnung, Mieter, gelesene Angaben aus `entryDetails`,
  Kennzeichen aus `TENANCY_STATUS_BADGE`), eine Wahl je unbekannter Wohnung (dazu „Nicht einlesen“), „Trotzdem anlegen“
  bei einer Überschneidung. Danach lädt die Seite den Bestand der App neu.
- **Von Hand erfassen aus dem Beleg** (#490 PR 3, #487 Teil 2, Logik in [receiptForm.ts](src/receiptForm.ts)): „Von Hand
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
  `receiptText` (pdfIntake.ts) die ersten zwei Seiten, `invoiceDateFromText` ([invoiceDateText.ts](src/invoiceDateText.ts))
  nimmt ein beschriftetes Datum („Rechnungsdatum“ vor „Datum“), nie ein fremd beschriftetes („fällig“, „bis“, „Stand“,
  „Leistungszeitraum“ …), sonst nur das einzige, und es steht gelb mit „Vorschlag aus dem Beleg“ und „Bestätigen“ da, bis
  jemand es ändert; nie ein Betrag. **Das Jahr der Zahlung** einer Heizposition richtet sich nur nach einem bestätigten
  oder gespeicherten Datum, nie nach einem Vorschlag; nur vorbelegt (`autoTaxYear`) folgt es jeder Änderung des Datums,
  gewählt bleibt es. Der Server zieht ein am Beleg geändertes Datum in dessen Auswertung mit (`followInvoiceDate`). Nach „Anlegen“ `forgetFile` (der Eintrag der Warteschlange ist erledigt), eine
  Bestätigung `div.ok` mit Fokus auf „Zum Eingang“; nach „Abbrechen“ dieselbe Zeile ohne Erfolgszeichen (`cancelled`):
  Der Beleg steht weiter im Eingang unter „Ohne Position“.
- **Handy** ([MobileNav.tsx](src/components/MobileNav.tsx)): unter 900 px (`MOBILE_QUERY`) statt der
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
([access.ts](src/access.ts)) und entscheidet daraus in [accessView.ts](src/accessView.ts) (ohne Seite prüfbar).

- **`AccessGate`** (App.tsx) liegt um die Schale: erst `/api/auth`, dann Einrichtung
  ([pages/Einrichtung.tsx](src/pages/Einrichtung.tsx)), Anmeldung ([pages/Anmeldung.tsx](src/pages/Anmeldung.tsx)) oder
  die App; bis zur Antwort bleibt die Seite leer (nichts blitzt auf). Die Provider der Schale hängen erst danach ein,
  sonst bekäme jede ihrer Fragen ein 401. Ohne lesbare Antwort (ältere Fassung, Netz weg) zeigt sie die App wie bisher.
  Der Code aus `#einrichtung=…` (so öffnet die Programmdatei den Browser) wird einmal gelesen und gleich aus der
  Adresse genommen (`takeSetupCode`); im Fenster hat die Einrichtung kein Codefeld.
- **Kein rohes `fetch`**: Jeder Abruf geht über `appFetch` (access.ts; `api()` nutzt ihn). Eine 401 mit `login` bzw.
  `setup` im Rumpf meldet das Ereignis `mietfuchs:anmeldung`, die Antwort geht unverändert an den Aufrufer weiter; ein
  falsches Passwort (401 ohne beides) meldet nichts. Wächter in access.test.ts: außerhalb von api.ts und access.ts kein
  `fetch(`. Backup-Download, pdf.js und `<img>` laufen am Helfer vorbei (der Browser schickt das Cookie trotzdem mit).
- **Anmeldedialog** ([LoginDialog.tsx](src/components/LoginDialog.tsx)): Läuft die Sitzung während der Arbeit ab,
  erscheint die Anmeldung als Dialog über der Seite, Eingaben und Entwürfe bleiben stehen. Er merkt sich den Fokus beim
  Scheitern und gibt ihn nach Erfolg zurück; die erste Anmeldung nach Fehlversuchen nennt ihre Zahl als Mitteilung.
  Meldet das Ereignis `setup`, fragt `AccessGate` neu (dann die Einrichtung statt des Dialogs). **Abgemeldet verdeckt
  er die Seite** (#774): Hintergrund `login-cover` in tw.css (deckend, `--bg`), die Schale in einem `div.contents` mit
  `inert`, kein „Schließen“, Esc schließt nicht; weiter nur mit Anmeldung oder Neuladen. Solange trägt `html` die Klasse
  `access-covered`: Im Druck steht nur ein Satz (tw.css, Wächter in uiRules.test.ts), Mitteilungen blendet feedback.tsx
  aus und sagt sie nicht an; was danach noch gilt, holt die Seite beim Nachladen neu.
- **Ende der Sitzung im Blick** (#774, [sessionWatch.ts](src/sessionWatch.ts), gestartet in `AccessGate` nur mit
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
- **Karte „Anmeldung“** ([AccessCard.tsx](src/components/AccessCard.tsx), Felder in
  [AccessFields.tsx](src/components/AccessFields.tsx), Passphrase in [passphrase.ts](src/passphrase.ts)) in den
  Einstellungen, nur im Netz, mit Passwort oder im Übergang (`showsAccessCard`): „Passwort festlegen“ (mit Code, im
  Fenster ohne), „Passwort ändern“, „Auf allen Geräten abmelden“, „Anmeldung ausschalten …“ (Rückfrage); mit
  `envFixed` nur Anzeige. Im Übergang steht unten in der Seitenleiste „Ohne Passwort im Netz“
  ([AccessHint.tsx](src/components/AccessHint.tsx), wie NetworkHint), „⎋ Abmelden“ nur mit Sitzung, nie im Fenster
  (`showsSignOut`). Die Heimnetz-Karte fragt beim Einschalten nach dem Passwort (scripts/CLAUDE.md, Programmfenster).
  Verbunden mit einem Mietfuchs im Heimnetz steht „🔗 Verbunden mit …“ ([RemoteHint.tsx](src/components/RemoteHint.tsx),
  wie NetworkHint), beim ersten Start im Fenster bietet Umzug.tsx dazu den dritten Weg mit RemoteCard. Kopieren in die
  Zwischenablage immer über `copyText` ([copyText.ts](src/copyText.ts)): `navigator.clipboard` fehlt ohne sicheren
  Kontext (http im Heimnetz, nicht vertrautes Zertifikat).
- Tests: access.test.ts, accessView.test.ts, accessApp.test.tsx, Anmeldung.test.tsx, Einrichtung.test.tsx,
  AccessCard.test.tsx, Einstellungen.heimnetz.test.tsx. Beschriftungen zitiert die Anleitung (shared/guides.ts), Begriffe
  „Anmeldung“ und „Einrichtungscode“ im Lexikon.

## Hinweise, Leerzustände, Druck

- **Jeder Hinweis über den Baustein `Notice`** ([Notice.tsx](src/components/Notice.tsx)): Stufe als
  Zeichen und Wort, Titel, Text, „Hier beheben →“; unter „Mehr dazu“ (eingeklappt, im Druck offen)
  **nur Begründungen aus Fundstellen** (Ausnahme: der Satz des Servers zu einem gespeicherten, nicht ausgewerteten
  Beleg, [KeptReceipt.tsx](src/components/KeptReceipt.tsx), #487; der Grund steht offen davor). **Hinweise der Berechnung
  kommen gegliedert** (#1014): `finding` (Befund), `todo` (zu tun) und `reason` (Begründung mit Fundstellen) neben dem
  ungekürzten `text`; gezeigt werden Befund und „zu tun“, eingeklappt nur `reason` ([noticeParts.ts](src/noticeParts.ts)).
  Ebenso gegliedert: Umsatzsteuer aus invoice.ts und die Hinweise, die die Seite Abrechnung selbst baut
  ([pageNotices.ts](src/pageNotices.ts): Texte mit `m: TextMarks`, `pageNotice` prüft unter vitest mit dem Wächter des
  Servers und wirft). Wo nichts eingeklappt wird (Rückfrage beim Abschließen, „Rechnung noch nicht ausgestellt“), zeigt
  `OpenNotice` die Teile je als Absatz, ganz offen.
  Ohne `finding` (eingefrorene Abrechnungen vor #1014, Hinweise anderer Quellen) wird der Text wie bisher in Sätze zerlegt
  ([shared/noticeText.ts](../shared/noticeText.ts)), **sichtbar bleibt grundsätzlich alles**. Eingeklappt wird dann nur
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
- **Seite Abrechnung in drei Zonen** ([pages/Abrechnung.tsx](src/pages/Abrechnung.tsx), Logik in
  [settlementOverview.ts](src/settlementOverview.ts)): eine Kopfzeile (Stand und Frist, der eine Primärknopf des Zustands,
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
  in einem Kasten** (`groupNotices` in [noticeGroups.ts](src/noticeGroups.ts), `CalcNoticeGroup`): nur bei gleichem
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
  über das Fenster „Drucken“ ([PrintDrawer.tsx](src/components/PrintDrawer.tsx), Ausnahme „Drucken“ in S16): „Was
  drucken?“ (alle Mieter ohne Seitenzahl, einer mit), die vier Häkchen wie vorher (Anschreiben nur für diesen Druck, die
  drei übrigen ein Entwurf der Einstellungen mit eigenem „Speichern“), die Prüfungen der Seite für die gewählten Mieter;
  „Abbrechen“ stellt die Häkchen von vorher her; nach „Speichern“ im Fenster gilt der gespeicherte Stand als der von
  vorher (Fenster über `key` neu eingehängt), „Abbrechen“ fragt dann nicht. Erst danach fragen die Rückfragen vor dem Druck (Fehler, Monat der
  Anpassung); „Nicht drucken“ lässt das Fenster offen. **Im Programmfenster** (#967, [pdfExport.ts](src/pdfExport.ts),
  nur mit `pdfBridge()` und nur für die Betriebskostenabrechnung) dazu „Alle als PDF speichern …“ und bei einem gewählten
  Mieter „Als PDF speichern …“ (je Mieter eine Datei, `pdfFileName`; Ablauf `runPdfExport`, Fortschritt als `status`
  und „Speichern abbrechen“; dieselben Rückfragen wie vor dem Druck; Fenster und Regeln: scripts/CLAUDE.md,
  Programmfenster). Bleibt nach dem Druck ein Entwurf der Häkchen, steht er mit
  „Speichern“ in der Kopfzeile. Nachweis, dass sich der Druck nicht ändert: PDFs des Beispielbestands (alle, einer, ohne
  Anschreiben, mit Anlagen) vorher und nachher, Seitenzahl, Text und Lage jedes Textstücks gleich. Ein Wächter in printCss.test.ts
  verlangt `.statement-hidden` nur in `@media screen`.
- **Ergebnis je Mieter** (#773, Bericht [TenantOverviewReport.tsx](src/components/TenantOverviewReport.tsx) der Seite
  „Berichte“ seit #1128, Tabelle [TenantOverviewTable.tsx](src/components/TenantOverviewTable.tsx),
  Texte in [tenantOverviewView.ts](src/tenantOverviewView.ts)): Der Knopf „Ergebnis je Mieter ansehen“ an der Karte
  „Abrechnungen je Mieter“ führt in den Bericht (`berichte:tenantResults`), „Ergebnis aller Objekte ansehen“ unter „Mehr“
  und im Leerzustand (ab zwei nicht archivierten Objekten) in `tenantResultsAll`.
  Der Bericht lädt `GET /api/settlement-overview` (Server: server/src/CLAUDE.md), rechnet nichts und nennt das Ergebnis über
  `resultText`; „Drucken“ hängt ein Blatt als Portal an `body` (`print-tenant-overview`, tenant-overview.css, Kopf mit Vermieter,
  Objekt, Abrechnungsjahr und „Erstellt am“), „Als CSV exportieren“ holt die Datei vom Server. Sechs Spalten, Betriebskosten- und
  Heizkostenzeilen getrennt und mit eigener Summe, ein Fehler am Objekt als Satz im Teil. Druckbreite: Fälle `ergebnis-je-mieter`
  in scripts/print-width-views.mjs.
- **Belegung der Einheiten** (#886, Bericht [OccupancyReport.tsx](src/components/OccupancyReport.tsx) der Seite
  „Berichte“ seit #1128, Logik in [occupancy.ts](src/occupancy.ts)): „Belegung ansehen“ und „Müllmeldung ansehen“ stehen
  sekundär oben rechts im Reiter „Wohnungen“ der Stammdaten, hinter „+ Wohnung anlegen“ (`UnitReportButtons`), und
  führen in die Berichte. Ab zwei nicht archivierten Objekten wählt das Feld „Objekte“ im Bericht „Alle Objekte“ (eine
  Ansicht). Der Bericht lädt `/api/units` und `/api/tenancies` je Objekt (`useLoad`/`LoadGate`, kein eigener Endpunkt).
  Regeln in occupancy.ts: ein Mietverhältnis heute geht vor der Nutzung, sonst `usageAt` (selbst genutzt) oder frei seit
  dem Tag nach dem letzten Ende; ein künftiges zählt als heute frei („vermietet ab …“); ein Stellplatz am Mietverhältnis
  (#829) ist Freitext ohne Einheit und steht bei der Wohnung; Zimmer unter der Wohnung, deren Zeile „n von m Zimmern
  belegt“ nennt (weitere Regeln, Durchsicht S2 bis S6, im Kopf von occupancy.ts). Mieter je Einheit über `DisclosureButton`
  (`describedBy` auf den Namen der Einheit), Kaltmiete heute, am Ende bzw. zu Beginn. Ein Objekt, das sich nicht laden
  lässt, steht mit seinem Satz da, die übrigen bleiben.
  **Eine Regel mit dem Leerstand** (#1108): Belegung am Tag (`runningOn`, `ownUseOn`, `flatStateOn`, `unitTree`) und
  `rentIn` stehen in shared/occupancy.ts; occupancy.ts liest sie, server/src/vacancy.ts zählt damit je Tag. Wer die Regel
  ändert, ändert beide. Ein Zimmer ohne eigenes Mietverhältnis ist mit seiner Wohnung belegt, wenn sie als Ganze vermietet
  (`withFlat`, „mit der Wohnung vermietet“) oder selbst genutzt ist (`roomStateOn`).
- **„Leerstand und Mietausfall“** (#1108, Seite „Berichte“, `vacancy`, Gruppe `belegung`, ab einer Wohnung;
  [VacancyReport.tsx](src/components/VacancyReport.tsx), Texte in [vacancyView.ts](src/vacancyView.ts), Typen in
  shared/vacancy.ts): lädt `GET /api/vacancy/{Jahr}?property=` für das gewählte Objekt, Jahr im Fenster (`YearField`,
  Start beim gewählten Kalenderjahr, sonst Vorjahr; ein künftiges lädt nicht). Tabelle je Einheit (Zimmer eingerückt
  unter ihrer Wohnung) mit freien Tagen und Monaten, Zeiträumen, zuletzt vereinbarter Kaltmiete und der Schätzung, dazu
  der Rückstand laut Mietkonto des Jahres (Stand heute) je Mietverhältnis; eine Inklusivmiete als Grundlage heißt so.
  Ein Ergebnis steht nur, solange es zum Jahr im Feld passt. Rechnet nichts; Druck als Blatt `print-vacancy` (tenant-overview.css,
  Fall `leerstand` in scripts/print-width-views.mjs), CSV vom Server.
- **Mieterhöhungen im Überblick** (#1067, [RentIncreaseOverviewDrawer.tsx](src/components/RentIncreaseOverviewDrawer.tsx), Texte
  und Filter in [rentIncreaseOverview.ts](src/rentIncreaseOverview.ts)): sekundär oben rechts im Reiter „Mietverhältnisse“
  (nur mit Mietverhältnis), Seitenfenster 1180 px mit Tabelle aus #1051 (`useTableView` `mieterhoehungen`; „Stand“ nach dem Mieter, ohne Ergebnis der Grund über drei Spalten nach `hasResult`/`whyText`, #1098; Umfang
  „Objekte“ ab zwei Objekten). Rechnet nichts: `GET /api/rent-increase-overview` (Server: server/src/CLAUDE.md,
  Mieterhöhung). „Vergleichsmiete je m² für die Übersicht“ hält Stammdaten (nicht gemerkt, gilt bis zum Neuladen),
  „Nur ab … € Mehrbetrag im Monat“ ist Ansicht, gemerkt (`MINIMUM_STORAGE_KEY`), Vorgabe leer. „Mieterhöhung“ je Zeile
  schließt die Übersicht und öffnet das Fenster; beim Schließen des Fensters kommt die Übersicht zurück (`overviewReturn`,
  auch über „Hier beheben“), neu geladen. Eine Zeile eines anderen Objekts wechselt das Objekt (`useSwitchTo`) und springt
  mit `{ kind: 'rentIncrease' }`.
- **Mieterhöhung für mehrere Wohnungen** (#1044, [RentIncreaseGroupDrawer.tsx](src/components/RentIncreaseGroupDrawer.tsx),
  Zustand und Rümpfe in [rentIncreaseGroupForm.ts](src/rentIncreaseGroupForm.ts)): Kästchen in der ersten Zelle der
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
  Druckdialog; die Ausfuhr je Datei des Programmfensters (`pdfExport.ts`) gibt es hier nicht.
- **Müllmeldung** (#964, Bericht [WasteReport.tsx](src/components/WasteReport.tsx) der Seite „Berichte“ seit #1128, Texte in
  [wasteReportView.ts](src/wasteReportView.ts)): „Müllmeldung ansehen“ neben der Belegung im Reiter „Wohnungen“ führt
  hinein. Der Bericht lädt `GET /api/waste-report` (Jahr als `YearField`, Vorjahr vorbelegt, keine Pflichtangabe; „Gezählt am“ aus `wasteDayOptions`, 1 bis 31;
  Häkchen für selbst genutzte Wohnungen), rechnet nichts; Drucken und CSV nur, wenn die Antwort zur Auswahl passt
  (`fresh`). Das Blatt hängt als Portal an `body` (`print-waste-report` in tenant-overview.css), A4 quer über `pageCss`
  (`WASTE_PRINT_CSS`). Was vor dem Melden zu prüfen ist (Überschneidung,
  Personenzahl fehlt, Einzugsdatum fehlt), nennt `wasteIssues` über der Tabelle und im Blatt. Druckbreite: Fall
  `muellmeldung` in scripts/print-width-views.mjs. Das Feld „Anschrift des
  Eingangs“ im Formular der Wohnung (`UNIT_ADDRESS_HINT`, unitForm.ts) speist Gruppen und Briefanschrift; die Prüfung der
  Anschrift vor dem Versand (`addressCheck`/`addressFindings` in landlord.ts) vergleicht mit `premisesOf`. Ein Zimmer
  nimmt die Anschrift seiner Wohnung über `entranceOf` (shared/landlord.ts); die Briefe des Clients bekommen dafür
  `units` mit, der Platzhalter des Felds zeigt sie (`unitAddressPlaceholder`).
- **Notiz zum Lesen** (#886, [NoteReader.tsx](src/components/NoteReader.tsx)): Seitenfenster ohne Formular mit
  „Bearbeiten“ in `actions`, das in das Formular des Aufrufers führt; „Notiz lesen“ an Notizen der Unterlagen und in der
  Zeile eines Mietverhältnisses mit Notiz (Stammdaten). Die Akte zeigt die Notiz offen mit „✎ Bearbeiten“. Beide Wege
  ins Formular setzen `noteJump` (wie `rentJumpField`): „Weitere Angaben …“ offen, Fokus im Notizfeld, nur für dieses Öffnen.
- **Übersicht der Kautionen** (#886, [DepositOverview.tsx](src/components/DepositOverview.tsx), Logik in
  [depositOverview.ts](src/depositOverview.ts)): seit #991 Schritt 4 der Reiter „Kautionen“ des Mietkontos (vorher ein Seitenfenster aus den Stammdaten). Ab zwei nicht archivierten Objekten wählt das Feld „Objekte“ „Alle Objekte“; dort stehen archivierte mit „(archiviert)“, solange Kautionsgeld liegt oder etwas zu tun ist, und die Kontextzeile nennt kein Objekt (die Wahl hält MietkontoReiter.tsx). Der Reiter lädt `/api/units`, `/api/tenancies` und `/api/deposit-entries` je Objekt (`useLoad`/`LoadGate`,
  kein eigener Endpunkt). „Kaution führen“ je Zeile öffnet das Fenster „Kaution“ (`DepositDrawer`) im Reiter, mit den
  Daten der Zeile und ihrem Objekt (bucht auch unter „Alle Objekte“ ohne Objektwechsel); nach jeder Änderung lädt der
  Reiter neu und die App ihren Bestand (`onStockChanged`, das Fenster ändert auch das Mietverhältnis). Vorher sprang der
  Knopf in die Stammdaten (#991, Bedienbarkeit). Laufende und künftige Mietverhältnisse ohne Kaution, Form und Buchung stehen
  nicht in der Tabelle, aber darunter unter „Ohne eingetragene Kaution:“ mit demselben Knopf (`withoutDeposit`). **Keine zweite Regel**: Stand und Beträge aus `depositState`, Marke aus `depositStatusLabel`,
  Einbehalt und Auszahlung aus `depositSettlement`, „abrechnen“ aus `depositsAfterMoveOut` (wie „Demnächst fällig“), bei
  `depositMayPassToAcquirer` „abrechnen oder dem Erwerber übergeben“ mit `DEPOSIT_ACQUIRER_TEXT` (upcomingView.ts, auch
  im Cockpit), „mehr als vereinbart“ mit `DEPOSIT_OVER_TEXT` (depositForm.ts, auch im Fenster „Kaution“). Ohne Buchung
  keine Beträge; Summe und Satz sagen „laut den Kautionsbuchungen“, Kautionen ohne Buchung mit Stand „erhalten“ oder
  „teilweise erhalten“ nennt ein eigener Satz, ausgezogene davon tragen „prüfen“ mit dem Weg („Kautionsstatus“ auf
  „zurückgezahlt“) und stehen hinter „abrechnen“. Abflüsse ohne Vorzeichen (der Spaltenkopf sagt die Richtung), die
  Buchungen je Mieter als `tr.row-notices`. Ein Test vergleicht die Zeile mit dem Satz im Fenster „Kaution“. Raten haben im
  Modell keine Fälligkeit und die Rückgabe keine feste Frist; die Übersicht nennt „noch nicht eingegangen“ und
  `DEPOSIT_DEADLINE_TEXT`.
- **Druckbreite** (#647): Nichts im Druck darf breiter werden als die Seite, sonst verkleinert der Browser den ganzen
  Druck samt Anschreiben (scripts/print-width-check.mjs prüft es bei jedem PR). In `@media print` ([letter.css](src/letter.css)) bricht
  Fließtext notfalls überall um (`overflow-wrap: anywhere` an `body`), **Datentabellen nicht**: Dort senkte `anywhere` die
  Mindestbreite jeder Zelle, Chromium verteilte die Spalten neu und trennte normale Wörter mitten im Wort, auch feste
  Spaltenbreiten passten nur knapp (nachgemessen). In Tabellen brechen deshalb Spaltenköpfe und Notizen unter Beträgen
  um (Beträge selbst nicht), und Text aus Daten in Zellen geht durch `softBreak` ([softBreak.ts](src/softBreak.ts)), das nur
  in Wörter über 40 Zeichen unsichtbare Umbruchstellen setzt. Steht in einer Zelle `num` Text neben dem Betrag (Steuer,
  „… in Folgejahre“), trägt sie `wraps`. Tabellen mit vielen Spalten (CO₂-Blatt, Werbungskosten der Steuer) tragen
  `print-compact`: im Druck schmaler Innenabstand und 9 pt an den Zellen selbst (`th`/`td` haben eine eigene Schriftgröße).
  Die Tabellen der Aufstellung haben im Druck 2,5 mm Innenabstand: Die CI läuft unter Linux mit den Breiten von Arial
  (Liberation Sans), dort war die Kostentabelle einer ETW mit 12 px 4 px zu breit. Eine neue Druckspalte mit Text aus Eingaben bekommt
  `softBreak`, eine neue Druckansicht einen Fall in scripts/print-width-views.mjs; eine Überschrift, die nicht umbrechen
  darf, gibt es im Druck nicht. **Notbremse** ([printFit.ts](src/printFit.ts), beim Start in main.tsx): Bei `beforeprint`
  stellt sie das Drucklayout nach (jede Regel `@media` wie im Druck, Breiten gegen den Satzspiegel aus `@page`, das
  Dokument so breit wie er), misst und gibt nur dem, was hinausragt, die Klasse `print-fit` (zuerst Datentabellen: feste
  Spalten, Umbruch überall). Danach ist es zu spät: Chromium legt den Faktor im ersten Drucklayout fest (nachgemessen).
  Im Normalfall markiert sie nichts, das prüft print-width-check.mjs in jedem Fall; sie ersetzt keine Vorbeugung.
- **Nicht gedruckt** wird, was nicht zur Abrechnung gehört: Hinweise der Datenbank (Database.tsx), Hinweis im leeren
  Objekt, Mitteilungen, Kopf und Leiste am Handy tragen `no-print`.
- **Fehler vor dem Druck**: Hat eine offene Abrechnung Fehler der Stufe `error`, fragt die Seite vor
  dem Drucken ([despiteErrors.ts](src/despiteErrors.ts)), und jede Mieterabrechnung trägt im Druck
  „Entwurf, nicht versenden“ (`print-only`, auch bei Strg+P). Eine abgeschlossene nie. Die erste
  Rückfrage zum Abschließen zu denselben Fehlern gilt dann als beantwortet (`sameErrors`). **Steuersperre** (#316,
  `CLOSE_BLOCKS` in shared/notices.ts): Dann bietet die Rückfrage zum Abschließen kein „Trotzdem abschließen“, sondern
  „Zur ersten Angabe“ (`blocked`), denn der Server lehnt den Abschluss auch mit Bestätigung ab.
  **Nicht verteilte Kosten** (#760, [undistributed.ts](src/undistributed.ts)): Welche Position ein Fehler aus der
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
- **Umzug ins Programmfenster** (#517, [pages/Umzug.tsx](src/pages/Umzug.tsx), Logik in [relocation.ts](src/relocation.ts)):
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
  zum Ansehen“ (Database.tsx), nach dem Umzug geänderte alte Daten [NewerStock.tsx](src/components/NewerStock.tsx).
  **Danach** (Umzug, Backup, neuerer Stand) lädt die Seite mit `?arrived=…` neu (`reloadWithArrival`); App.tsx nimmt
  den Anlass aus der Adresse, zeigt einmal [Arrival.tsx](src/components/Arrival.tsx) („Ihre Daten sind da“, Zahl der
  Mietverhältnisse) und springt in den Zeitraum mit den jüngsten Kosten (`arrivalSummary`); die Frage zu Updates im
  Cockpit wartet, bis sie geschlossen ist. Ohne geöffnete Datenbank zeigt App.tsx statt der Seite nur den Hinweis oben
  (mit „Mietfuchs beenden“), außer in der Hilfe.
- **Backup** ([backupView.ts](src/backupView.ts)): Die Karte „Daten & Sicherung“ nennt aus `GET /api/backup/status`,
  wann zuletzt ein Backup heruntergeladen wurde (nach dem Klick in wachsendem Abstand neu gefragt, bis sich der Zeitpunkt ändert, rund zwei Minuten,
  `recheckUntilChanged`, und beim Fokus des Fensters; das Alter zählt Kalendertage des Ortes, passend zum Datum), immer
  „heruntergeladen“, nie „gesichert“. Der Knopf ist ein Link **in einen unsichtbaren Rahmen** (`target`, kein
  `download`): Nachgemessen in Chromium speicherte `download` eine Ablehnung des Servers als „backup.json“, und ein
  gewöhnlicher Link fragte bei offenem Formular „Seite verlassen?“. Lädt der Rahmen ein Dokument, war es eine
  Ablehnung; ihr Satz (`frameMessage`) steht als `NoticeBox level="error"` in der Karte. Das Cockpit erinnert über [BackupReminder.tsx](src/components/BackupReminder.tsx) (eigener Abruf,
  `NoticeBox` Stufe `hint`, Sprung `BACKUP_TARGET`); wann, entscheidet der Server. Nach dem Wiederherstellen lädt die
  Seite mit `reloadWithArrival('backup')` neu; mit Hinweisen des Servers bleibt die Meldung stehen wie bisher.
- **Lücke im Zeitraum am Zähler** (#693): Nennt der Server für einen Zähler `periodGap`, zeigt die Seite Zähler an ihm
  einen Fehler „Zeitraum nicht durch Ablesungen gedeckt“ (Stufe wie die rote Cockpit-Zeile, `cockpitLevel` in notices.ts) mit dem Satz aus `gapNotice` ([meterCheck.ts](src/meterCheck.ts):
  dieselben Tage und Auswege wie die Cockpit-Zeile „Zählerstände“, `incompleteDetail`, gebaut aus denselben Teilen) und
  dem Knopf „+ Ablesung anlegen“, **aber nur an den Zählern, die das Cockpit meldet** (`reportedMeters`: dieselbe Auswahl
  aus den Kostenpositionen des Zeitraums, die auch das Cockpit aufruft, `relevant` für die grüne Zeile, `incomplete` für
  die rote; die Seite lädt dafür die Positionen).
  Ohne Umlage nach Verbrauch im Zeitraum, also meist im laufenden Jahr, in einem Jahr vor der ersten Ablesung und an
  einem ausgebauten Zähler einer nicht genutzten Sparte, steht nichts da.
- **Leerzustände** (`EmptyState`, [emptyStock.ts](src/emptyStock.ts)): im leeren Zeitraum der erste
  fehlende Schritt mit Knopf (vor der ersten Wohnung „Objekt benennen“, solange Bezeichnung und Adresse fehlen, #1001;
  Sprung `{ kind: 'property', part: 'name' }`), ohne Entwurf, Frist, Kennzahlen; ein gesperrter Knopf nennt seinen
  Grund (`aria-describedby`). Ebenso das Mietkonto ohne Mietverhältnis im Jahr (`ledgerStep`), die Steuer ohne
  Kosten (`costsStep`, der Knopf `no-print`), ganz ohne Einnahmen und Kosten statt der Übersicht (`emptyTax`, `taxStep`, #765) und die Seite Heizkosten ohne Heizanlage („Heizung einrichten“): Kein
  Leerzustand nennt eine andere Seite ohne Knopf dorthin. Nach dem Abschluss nennt die Unterzeile des Cockpits Stand und offene
  Punkte (`cockpitSubtitle`).
- **Laden und Ladefehler: ein Muster** (#758, [useLoad.ts](src/useLoad.ts), [LoadGate.tsx](src/components/LoadGate.tsx)): Jede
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
  ([reconnect.ts](src/reconnect.ts)) fragt in wachsendem Abstand (2 bis 30 s), ruht im verborgenen Tab und fragt beim
  Sichtbarwerden sofort; der Satz zum Netzfehler steht in einem Formular nur einmal (keine Mitteilung daneben,
  `formsShowingOffline`) und geht von selbst, sobald ein Abruf wieder antwortet (`setOffline` in access.ts, ErrorSummary.tsx).
- **Eine Zeile, die per Klick bedient wird und kein `<button>` ist** (`role="button"`, Cockpit-Checkliste), nimmt `onActivateKey`
  ([activateKey.ts](src/activateKey.ts)): Enter und Leertaste, mit `preventDefault`; der Fokusring kommt aus index.css.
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
- **Zwei Stände nach dem Abschluss** (#762, [ClosedStandNote.tsx](src/components/ClosedStandNote.tsx), Texte in
  [closedStand.ts](src/closedStand.ts)): Kosten (Positionen, Überblick & Vorjahr), Steuer, Zähler, Mietkonto, Cockpit und `AssessmentReview`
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
- **„Demnächst fällig“** (#190, [UpcomingCard.tsx](src/components/UpcomingCard.tsx), Texte und Ziele in
  [upcomingView.ts](src/upcomingView.ts)): im Cockpit über der Checkliste, für das gewählte Objekt, auch im leeren
  Zeitraum; ohne Einträge fehlt die Karte. Welche Fristen darin stehen, entscheidet der Server (server/src/CLAUDE.md,
  „Demnächst fällig“); „in N Tagen“ rechnet gegen `today` des Servers. Stufe als Wort im Abzeichen (abgelaufen, offen,
  zur Information), nie nur als Farbe; kein Personenname im Titel. Ein Eintrag mit Zeitraum wechselt erst mit
  `useSwitchPeriod` dorthin und springt dann (Abrechnung, abgeschlossen ohne Versanddatum zu `SENT_AT_TARGET`); die
  Kaution öffnet ihr Seitenfenster, die Eichfrist den Zähler. Sie ersetzt die frühere Karte „Kaution nach Auszug“.
  Mieterhöhung (#191): Staffelstufe und „möglich“ zur Information, Zustimmungsfrist offen, danach Klagefrist
  abgelaufen, nach ihrem Ende wieder zur Information; Titel mit der Wohnung, der Mieter nur im Text. Alle drei öffnen
  das Fenster „Mieterhöhung“ (`{ kind: 'rentIncrease', tenancyId }`, in Stammdaten.tsx wie die Kaution). Kein Text
  unterstellt, Schweigen sei Zustimmung, und keiner rät zur Klage. Die Zustimmungsfrist zeigt das nach § 193 BGB
  verschobene Ende (`consentEndOnWorkday`) mit dem Satz, dass die Verlängerung nicht geklärt ist. Ein offener Entwurf
  steht im Seitenfenster als Hinweis, denn solange erinnert das Cockpit nicht.
  Verjährung einer Forderung (#1071, `claimLimitation`): offen bis zum Ende, danach abgelaufen, Titel „Forderung verjährt,
  <Wohnung>“, Sprung `{ kind: 'section', section: 'tenantClaims' }` auf die Karte „Sonstige Forderungen“ im Mietkonto;
  der Satz `CLAIM_REMINDER_NO_SUSPENSION` (§ 204 BGB) steht dort, im Druckfenster und im Lexikon.
- **Schreiben zu Forderungen** (#1071, [claimLetter.ts](src/claimLetter.ts), Fenster
  [ClaimLetterDrawer.tsx](src/components/ClaimLetterDrawer.tsx)): „Schreiben drucken …“ an jeder offenen, nicht abgelösten
  Forderung der Karte „Sonstige Forderungen“; Art „Schreiben zur Forderung“ oder „Zahlungserinnerung“, weitere offene
  Forderungen desselben Mietverhältnisses zum Ankreuzen (`claimLetterChoices`), Zahlungsziel, Zusatz, QR-Code. Druck über
  `RentLetterPrint` mit der Art `claims` (RentLetter.tsx), Rahmen, Ort und QR-Code aus rentLetter.ts (`frameOf`,
  `whereOf`, `reminderQr`); keine Rechtsfolgen, kein „ich“/„wir“ (claimLetter.test.ts), nichts gespeichert. Die Verjährung
  steht als Zeile an der Forderung (`ClaimLimitationNote`, `limitationText` in tenantClaimsView.ts), im Mietkonto und im
  Ordner des Mieters. „Wohnung zurückerhalten am“ im Formular des Mietverhältnisses erst mit Auszug oder gespeichertem Tag
  (`RETURNED_ON_HINT`). Druckbreite: Fall `forderung-schreiben`.
- **Cockpit über alle Objekte** (#700, [pages/CockpitOverview.tsx](src/pages/CockpitOverview.tsx), Logik in
  [propertyOverview.ts](src/propertyOverview.ts), Ansicht in [cockpitView.ts](src/cockpitView.ts)): **Wer ein Objekt
  hat, merkt nichts**; ab dem zweiten stehen oben im Cockpit zwei Reiter, „Alle Objekte“ und „‹Objekt› · ‹Zeitraum›“ (ohne gemerkte Wahl offen: das Objekt)
  ([CockpitTabs.tsx](src/components/CockpitTabs.tsx), #991 Schritt 6, vorher ein Feld „Objekt“; kein eigener Punkt der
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
  Mietverhältnis, `arrearsOf` in [overviewExtras.ts](src/overviewExtras.ts) über `ledgerArrears` aus shared/rentArrears.ts,
  dieselbe Regel wie der Rückstand in „Leerstand und Mietausfall“, aus `/api/rentledger/{Jahr}` je Objekt) und
  „Belege im Eingang“ (je Objekt die Zahl des Eingangs, `inboxOpen`), beide in
  [OverviewExtraCards.tsx](src/components/OverviewExtraCards.tsx) mit eigenem Laden und einem Knopf, der in das Objekt
  wechselt und auf die Seite springt. **Keine zweite Regel**: Die Zeilen der Checkliste rechnet
  [cockpitChecklist.ts](src/cockpitChecklist.ts) (`cockpitChecklist`, rein, „heute“ kommt herein) für das Cockpit des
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
- **Sprungziele** (#554, [focus.ts](src/focus.ts), Ziele je Knopf in [jumpTargets.ts](src/jumpTargets.ts)): `navigate(tab,
  focus)` nimmt ein `JumpTarget`, nicht nur einen Eintrag des Servers (`NoticeSubject`, bleibt in shared/types.ts).
  `new` öffnet das Formular des eigenen Knopfs der Seite (`useNewTarget`, den Fokus ins erste Feld setzt das
  Seitenfenster, ein Teil mit `data-autofocus` geht vor), `section` hebt eine Karte mit `data-jump` hervor
  (`useSectionJump`, `.focus-target`) und setzt den Fokus auf ihr `data-jump-focus` oder ihre Überschrift, `property`
  öffnet „Objekt bearbeiten“ mit dem Teil. Genau ein betroffener Eintrag öffnet sich selbst; ohne eindeutige Stelle
  (Eingang, Überblick & Vorjahr, „Zur Abrechnung“) bleibt es bei der Seite.
  Die globale Suche (#1060, [globalSearch.ts](src/globalSearch.ts) `jumpOf`, App.tsx `openSearchHit`) springt über
  dieselben Ziele; nur für sie kamen `payment` (Mietkonto › Zahlungen) und `equipment` (Fenster des Geräts) dazu, nicht in
  `NoticeSubject`. Ein Dokument geht als `documentJump` an die Unterlagen, die den Ordner im eigenen Baum suchen.
  `carryOver` (#1004) öffnet auf der Seite Kosten „Aus {Vorjahr} übernehmen“ (eine offene Liste bleibt) und setzt den Fokus
  auf das Betragsfeld der Kostenart (`data-carry-category`, ohne Betragsfeld auf „Im Formular öffnen“); der Vergleich
  zum Vorjahr setzt es über `onCarryOver` in KostenReiter.tsx (Knopf je Kostenart nur im Vorjahr, nicht abgeschlossen),
  die Zeile „Plausibilität zum Vorjahr“ des Cockpits mit der ersten fehlenden Kostenart. **Fokus nach einem Sprung**:
  Wechselt `navigate` die Seite (nicht aus der Navigation), setzt App.tsx den Fokus auf `main h1`, sofern kein Ziel ihn
  genommen hat (`focusPageTitleIfLost`). **Rückweg** (#1004, [backTrail.ts](src/backTrail.ts)): Ein solcher Sprung legt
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
  **Rate als Zahlung** (#1094, [installmentPayment.ts](src/installmentPayment.ts)): Im Fenster „Ratenvereinbarung“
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
- **Zahlungs-QR-Code** (#624, [paymentQr.ts](src/paymentQr.ts), [PaymentQr.tsx](src/components/PaymentQr.tsx)): `paymentQrOf`
  entscheidet (Nachzahlung, Schalter, Baustein im Anschreiben vorhanden, gültiger Inhalt), der Kasten steht direkt nach
  dem Absatz `backPayment`, im Brief wie unter der Aufstellung. Gezeichnet mit lean-qr als SVG, **Byte-Modus ohne
  ECI** (mit ECI 26 passen bei Version 13/M nur 330 statt 331 Byte), Fehlerkorrektur M; der weiße Grund steht im SVG,
  nicht in CSS (S17). Der Kasten kostet `PAYMENT_QR_LINES` (8) Zeilen in `exceedsOnePage`. Ein Test liest den
  gezeichneten Code mit jsqr byte-gleich zurück.
- **Anschreiben als Seite 1** (#415, [Letter.tsx](src/components/Letter.tsx), Logik in
  [letterView.ts](src/letterView.ts)): ein Brief nach DIN 5008 Form B vor jeder Aufstellung. Die Druckmaße stehen in
  [letter.css](src/letter.css) (Schicht `components` wie fields.css, weil index.css nur kleiner wird; S4, S17 und S20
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
  [letterDesignView.ts](src/letterDesignView.ts), nachgemessen am Druck in eine PDF, Chromium mit seinen eigenen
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
  ([LegacyStatement.tsx](src/components/LegacyStatement.tsx)): kein Anschreiben, kein Ergebniskasten, Kopf und Sätze
  wie damals. Fehlt `letters` bei einer offenen (Testattrappe), entsteht es aus den Vorgaben (`letterOf`). Der Vermerk
  „Entwurf, nicht versenden“ steht dann auf beiden Seiten. **Kopf der Aufstellung** (`statementHeadRows`, `dl.statement-facts`): Mieter,
  Mietobjekt, Wohnung, Wohnfläche, Abrechnungszeitraum (bei Ein- oder Auszug dazu „Ihr Nutzungszeitraum“) und Personen;
  Anschrift und Fläche aus dem Anschreiben (`premises`, eingefroren, vorher abgeschlossen ohne). Der Zeitraum steht nur
  dort. **Ergebniskasten** (`resultRows`) darunter, die Nachzahlung neutral fett. Die Sätze zu Zahlung, Erstattung,
  § 560 und Belegeinsicht stehen nur im Anschreiben; unter der Tabelle die Tabelle nach § 35a EStG (`labor35aTable`:
  Leistung, Gesamtbetrag, Lohnanteil, Ihr Anteil; Rechnungsbetrag und Lohnanteil aus `labor35a` des Anschreibens, fehlt
  es, nur Leistung und Ihr Anteil). **Informationsblock** (`infoRows`): Ansprechpartner, Kontakt (`contactRows` trennt das
  freie Feld an Umbruch und Semikolon, an einem Komma nur vor einer erkannten Telefonnummer oder E-Mail), „Ort, Datum“.
  Eine E-Mail darf nach dem @ und vor jedem Punkt umbrechen (`breakAfterAt` in Letter.tsx, #691); `overflow-wrap:
  anywhere` am Block bleibt die Notbremse für ein Stück, das allein nicht in die Zeile passt (#286).
  Vor #415 abgeschlossen bleibt alles wie damals (Kopfzeile, Liste zu § 35a, „Abgerechnet werden die Kosten …“).
- **Anschreiben bearbeiten** ([LetterDrawer.tsx](src/components/LetterDrawer.tsx), Logik in
  [letterForm.ts](src/letterForm.ts)): ein Seitenfenster für drei Ebenen, die Vorlage aller Objekte
  ([LetterTemplateCard.tsx](src/components/LetterTemplateCard.tsx) in den Einstellungen, mit der Vorgabe der Anpassung),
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
  Abrechnung mit Anschreiben steht [PrepaymentStepsCard.tsx](src/components/PrepaymentStepsCard.tsx) (Logik in
  [prepaymentSteps.ts](src/prepaymentSteps.ts)): Stand je Mieter, Warnung „Angekündigt, aber nicht übernommen“, ein
  Seitenfenster mit „Ab Monat“ je Mieter (ein geänderter Monat plant neu; ein gesetzter ungültiger oder leerer Monat
  ist eine Meldung am Feld und wird nie durch den des Schreibens ersetzt), Rückfrage aus `stepQuestion` (auch zu Stufen
  zwischen Zeitraumende und Monat), gesendet wird die Marke des Plans.
- **Kontrollansicht** (#321, [ControlView.tsx](src/components/ControlView.tsx), Logik in
  [controlView.ts](src/controlView.ts)): auf der Seite Abrechnung ein aufklappbarer Abschnitt der Karte „Kontrolle“ (`embedded`), immer `no-print`. Je
  Position alle Mieter und die Gründe des Vermieters (`landlordParts`) nebeneinander, Summe gegen den Rechnungsbetrag,
  darunter Kosten, Vorauszahlung und Ergebnis je Mieter (in Worten über `resultText`, nie der blanke Saldo: `balanceCents`
  ist bei einem Guthaben positiv). Nur Anzeige aus `statements` und `landlord`; eine Differenz
  ungleich 0 wird als Fehler benannt. Zeilen ohne Position (Pseudo-Kennung mit „:“, sie allein entscheidet) stehen gesondert, ihre Summe muss 0 sein, und
  zählen nicht in die Summenprüfung; ohne `landlordParts` (vor #142) steht eine pauschale Spalte. Die Tabelle ist
  `sticky-first` und scrollt seitlich.
- **Ableseformular** (#320, [ReadingSheet.tsx](src/components/ReadingSheet.tsx), Logik in
  [readingSheet.ts](src/readingSheet.ts), Regeln in [reading-sheet.css](src/reading-sheet.css), Schicht `components`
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
  wer ein Häkchen ändert und schließt, wird gefragt (wie bei jedem Fenster). Die Ausnahme vom Verb „Anlegen“/
  „Speichern“ („Drucken“, nur in ReadingSheetDrawer.tsx) steht in `DRAWER_VERB_EXCEPTIONS` (S16).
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
- **Teil 2b von #415: Logo und Briefpapier** ([letterDesignView.ts](src/letterDesignView.ts),
  [letterPaper.ts](src/letterPaper.ts), Seitenfenster [LetterDesignDrawer.tsx](src/components/LetterDesignDrawer.tsx) mit
  Logik in [letterDesignForm.ts](src/letterDesignForm.ts); Karte „Logo und Briefpapier“ in den Einstellungen, am Objekt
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
  gespeicherte, ungültige Angabe sperrt den Wechsel nicht, wie bei der IBAN). Der Rechenweg ([CalcSteps.tsx](src/components/CalcSteps.tsx)) ist immer
  `no-print`.

- **Zimmer einer Wohnung** (#573): Die Oberfläche bietet nur an, was der Server annimmt. `parentUnitOptions` ([unitForm.ts](src/unitForm.ts))
  speist das Feld „Liegt als Zimmer in der Wohnung“ (Wohnungen des Objekts ohne Verweis, Mietverhältnis, Eigennutzung,
  Nutzungswechsel und Wärmezähler; der gespeicherte Verweis steht immer darin), `meterTypeChoices`/`meterUnitChoices`
  ([meterForm.ts](src/meterForm.ts)) die Sparten an einer Wohnung mit Zimmern und ihre Zuordnung, `showsRoomSplit` und
  `ROOM_SPLIT_OPTIONS` ([costForm.ts](src/costForm.ts)) die Auswahl der Verteilung auf die Zimmer. Eine Wohnung mit Zimmern
  zeigt Nutzung, Personen und Nutzungswechsel nicht (ein Satz sagt warum), das Mietverhältnis bietet sie nicht an, die Liste
  rückt die Zimmer unter ihre Wohnung (`listedUnits`). Die Löschsperre sagt `unitDeleteBlocked` vorher (`dependents.rooms`).
  Tests: zimmerStammdaten.test.tsx, zimmerZaehler.test.tsx.
- **Wohnung verschieben** (#180): Beim Bearbeiten einer Wohnung steht ab zwei Objekten das Feld „Objekt“
  (`unitPropertyOptions` in [unitForm.ts](src/unitForm.ts), das gespeicherte Objekt steht immer darin). Zimmer und
  Wohnungen mit Zimmern sperren es mit Satz (`unitMoveLock`). Ist ein anderes Objekt gewählt, entfällt das Feld „Liegt als
  Zimmer in der Wohnung“ (seine Wahl gehört zum bisherigen Objekt), und „Speichern“ fragt vorher (`unitMoveQuestion`,
  „Verschieben“). Der Rumpf nennt `propertyId` nur, wenn es vom gespeicherten abweicht (`buildUnitBody(form, savedPropertyId)`): Ein
  Formular mit veraltetem Stand verschöbe sonst eine anderswo verschobene Wohnung still zurück. Die Ablehnung des Servers steht im Fuß des Fensters, danach nennt eine Mitteilung das neue Objekt. Tests:
  wohnungVerschieben.test.tsx.

## Lexikon und Anleitungen

- **Begriffslexikon** ([shared/glossary.ts](../shared/glossary.ts)): Erklärung, Beispiel mit Zahlen,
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
- **[Term.tsx](src/components/Term.tsx)**: Auslöser ist ein `span` mit `role="button"` (ein `<button>`
  im `<label>` nähme dem Feld die Beschriftung), dahinter ein „?“ aus CSS (`term-q`, für Vorleser
  ausgeblendet). Die Erklärung ist ein Popover (am Handy Blatt unten) mit Erklärung, Punkten und Beispiel und
  „Mehr in ‚Hilfe & Begriffe‘ →“ (über `navigate`, springt mit `focusTerm` einmal zum Begriff). Esc
  schließt nur die Erklärung.
- **Anleitungen je Vermietungsart** ([shared/guides.ts](../shared/guides.ts)), angezeigt in „Hilfe &
  Begriffe“; Sprungziele sind Kennungen aus nav.ts. [guides.test.ts](../server/test/guides.test.ts)
  **rechnet jedes Beispiel nach** und verlangt die Beträge wörtlich, und **jede Beschriftung in „…“
  muss wörtlich in der Oberfläche stehen**. Grenze: Es sucht im Quelltext, nicht in der gerenderten
  Seite; Text, den JSX zerlegt (`<Term>` im Satz, `{year}` im Knopf), darf nicht zitiert werden.
  Beschrieben wird nur, was Mietfuchs auf dem Stand des Zweigs kann; eigene Auslegungen werden als
  solche genannt.

- **Seite „Hilfe & Begriffe“** (#488, [pages/Hilfe.tsx](src/pages/Hilfe.tsx), Logik in [helpView.ts](src/helpView.ts)):
  Startansicht mit Suche (Combobox mit einer `listbox` aus zwei `group`, `aria-activedescendant` erst nach einer
  Pfeiltaste, Trefferzahl in einer `role="status"`; Rangfolge Titelanfang vor Titel vor Text, in der Stufe der kürzere
  Titel; was passt, entscheiden weiter `filterGuides`/`filterTerms`, alle drei vergleichen über `searchText`/`searchQuery`
  in [searchText.ts](src/searchText.ts): „CO2“ findet „CO₂“, „§556“ findet „§ 556“). Taste „/“ springt hinein (nicht aus
  einem Feld, einem Dialog oder der Erklärung eines Begriffs). Ohne Suche die Anleitungen als Kacheln je `group` und die
  Themen des Lexikons (`topic`, Pflichtfeld; Beschriftungen in helpView.ts). Anleitung und Lexikon sind eigene
  Ansichten im Zustand der Seite (kein Router), Fokus auf ihre Überschrift, beim Zurück auf den Auslöser; „Zurück“ geht
  den Weg rückwärts (`trail`), auch aus dem Begriff zurück in die Anleitung, aus der man gesprungen ist, und aus der
  Anleitung („Kommt vor in“) zurück zum Begriff („← Zurück zu {Begriff}“, Fokus auf den Knopf).
  Die Anleitung (PR 2): Pfad statt Seitenkopf (über ihm „← Zurück zu {Titel}“, wenn man über „Ähnliche Anleitungen“ kam),
  `h1` ist ihr Titel, Abschnitte als `section` mit `h2` (`GUIDE_SECTIONS`), ab 42rem Inhaltsbreite die Inhaltsleiste
  (`guide-layout`/`guide-toc` in tw.css, Container-Abfrage). Begriffe sind Knöpfe auf den Begriff (kein Popover); im
  Lexikon steht dann über dem Pfad „← Zurück zur Anleitung“.
  „Passend zu Ihrem Bestand“ (Teil 4, [helpSuggestions.ts](src/helpSuggestions.ts)): `suggestGuides(stock)` über den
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
  aus [shared/support.ts](../shared/support.ts) (dieselben in `.github/ISSUE_TEMPLATE`, README und docs, Wächter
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
  (`jumpToTerm`): Er kommt nicht über ein Thema, das Thema nennt die Kennzeile, die Nachbarn „Verwandte Begriffe“. **Faden** ([GuideThread.tsx](src/components/GuideThread.tsx)):
  „Zu {Seite} →“ meldet `onFollow(anleitung, schritt)`, die App springt über `navigate` mit dem Faden als drittem
  Argument und setzt den Fokus auf das `h1` der Zielseite. **Nur die Navigation** (Seitenleiste, Menüblatt, untere Leiste:
  `navigateFromNav`), „Zurück zur Anleitung“ und „Leiste schließen“ beenden ihn; Sprünge aus dem Seiteninhalt und der
  Wechsel von Objekt und Zeitraum behalten ihn (die Anleitung gilt fürs Vorgehen). Die Leiste steht in `main` hinter der
  Seite, `sticky` unten, am Handy über der unteren Leiste; sie nennt den Schritt (eine Zeile, voll unter „Was ist zu
  tun?“) und sagt „Anleitung · Schritt n von m“ als `status` an. Mitten auf der Seite liegt sie über dem Inhalt; damit
  der Fokus nicht darunter verschwindet (WCAG 2.4.11), meldet sie ihre Höhe als `--thread-h`, und
  `html:has(.guide-thread-sticky)` rechnet sie ins `scroll-padding-bottom` (Wächter S34, Browserlauf-Gang „faden“).
  „Zurück zur Anleitung“ kommt als `openGuide` in die Hilfe (Fokus auf `#schritt-N`), wie `focusTerm`.

## Formulare und Meldungen

- **Eine Meldung steht am Feld und in der Sammelmeldung** (nach GOV.UK): `useFormError<F>()` mit
  `<ErrorSummary errors>` und `<Field>`. Prüfungen liefern `Problem`e
  ([formProblems.ts](src/formProblems.ts)): Feld, kurze Fassung fürs Feld, Satz mit Ort für die
  Sammelmeldung, **alle auf einmal und je mit Feld**. `report(problems)`, `show(text)` (ohne Feld,
  etwa die Ablehnung des Servers), `set(text)`. Jedes Melden fokussiert die Sammelmeldung (ein
  Ladefehler mit `{ focus: false }` nicht); `role="alert"` sitzt innen, der Fokus außen. Ihre Zeilen
  sind Links aufs Feld und klappen ein `<details>` auf. Im Seitenfenster steht sie im Fuß, in einer
  Karte oben; ein Feld mitten im Text nimmt `FieldMessage`. Aktionen ohne Formular melden über
  `toast(text, 'error')`; oben auf der Seite stehen nur Ladefehler, als `NoticeBox level="error"`. Wächter S15.
- **`<Field label hint optional width required>`** ist ein `<label class="field">` und vergibt `id`,
  `aria-labelledby` (nur die Beschriftung), `aria-describedby` und `aria-invalid`;
  `{...errors.field('date')}` reicht Meldung und `onFix` hinein.
- **Nicht vereinbarte Kosten im Kostenformular** (#258): Wer eine Wohnung aus den Teilnehmern nimmt,
  beantwortet „Warum trägt <Wohnung> diese Kosten nicht?“ (leer, eigengenutzt, nicht im Mietvertrag
  …); bei mehreren Mietverhältnissen je eines als Kontrollkästchen. Der stille Textlink „Ein Mieter
  trägt das laut Mietvertrag nicht …“ öffnet dieselbe Frage ohne Umweg. Bei „Sonstige“ steht je Mieter
  eine Ja/Nein-Frage (`namedTenancyIds`), bei Heizung nur ein Satz zur Inklusivmiete. Die Musterseite
  zeigt alles.
- **Pflichtfelder tragen `required`**: Sternchen (für Vorleser ausgeblendet) und das HTML-Attribut;
  erklärt durch die Legende „* Pflichtangabe“ (der Drawer zeigt sie selbst, sonst
  `<RequiredLegend />`). Pflicht sind genau die Felder, deren Fehlen die Prüfung meldet
  (requiredFields.test.tsx). **Der Browser prüft nie vor**: `<form noValidate>`, nie über
  `:invalid`/`:required` gestalten (S25).
- **Hinweis am Feld, der nicht hindert** (`notice` an `Field`, #902): etwa dieselbe Mieternummer an einem anderen
  Mietverhältnis. Steht unter dem grauen `hint` als `field-message is-notice` (Farbe der Hinweise, ⚠, für Vorleser
  „Hinweis:“) und wird über `aria-describedby` angesagt; kein Fehler, `aria-invalid` bleibt aus.
- **Felder in Stufen**: Die Breite gehört dem Eingabefeld, `width` = `s` (8,5rem: Betrag, Datum,
  Monat, PLZ, Fläche), `m` (13rem), `l` (21rem: Adresse, Name, IBAN), `full`. **Ohne Angabe nach
  Feldart** (`widthOf`, dieselbe Regel per `:has()` in fields.css): Datum, Monat und `inputMode`
  decimal/numeric kurz, `<textarea>` voll, Auswahl nach Inhalt, sonst lang; **ein Betrag braucht
  deshalb `inputMode`**. `field-grid` ist eine umbrechende Zeile, am Handy ist jedes Feld voll breit.
  Keine Breite als Inline-Stil, keine px-Breiten (S28).
- **Der Browserlauf misst abgeschnittene Felder** je Seite und in jedem Seitenfenster
  (`clippedFields` in scripts/browser-check.mjs, auch den Platzhalter). Abhilfe ist ein kürzerer
  Eintrag mit der Erklärung als Hinweis am Feld. Ausnahmen in scripts/browser-check-fields.json
  (heute leer). Grenze: nur der gewählte Eintrag eines Auswahlfelds im Beispielbestand wird gemessen.
- **Ein Monat ist ein Monatsfeld** ([MonthField.tsx](src/components/MonthField.tsx)): Text, der
  „3.2025“, „03/25“, „2025-03“, „März 2025“ liest (`parseMonthText` in [monthText.ts](src/monthText.ts);
  Mehrdeutiges wie „1.10“ ergibt eine Meldung), dazu ▦ mit Raster als Popover. Der Wert ist
  `'JJJJ-MM'` oder, wenn kein Monat, der Text selbst; er wird nie verworfen. **Die Personenstaffel
  bleibt ein Datum** (tagesgenau). Kein `type="month"`, kein `type="number"`, Monatsnamen nur in
  monthText.ts (S14). Popover nur über `usePopover` ([popover.tsx](src/components/popover.tsx), Portal
  im nächsten `<dialog>` bzw. `body`; S12). Bekannte Grenze: ohne `showPopover` (alte Safari/Firefox)
  stimmt die Lage im einfahrenden Seitenfenster nicht.
- **Ein reines Jahr ist ein Jahresfeld** ([YearField.tsx](src/components/YearField.tsx)): Textfeld mit
  `inputMode="numeric"` und ‹ › zum Blättern (leer ab dem Jahr von `today`, Grenzen `YEAR_MIN`/`YEAR_MAX`
  aus monthText.ts), **kein Raster**. `parseYearText` ([yearText.ts](src/yearText.ts)) liest nur vierstellige
  Jahre, ein zweistelliges ergibt eine Meldung. Wert ist der Text, wie beim Monatsfeld nie verworfen. Eine
  Zeile, die mehrere Blöcke unterscheidet, setzt den Block als `sr-only` hinter die Beschriftung
  (ServiceImportReview).

## Rückfragen, Seitenfenster, Mitteilungen

- **Rückfragen** (`useConfirm`, [feedback.tsx](src/components/feedback.tsx)): `<dialog
  role="alertdialog">` mit `showModal()`, im Top-Layer auch über Menüblatt und Seitenfenster.
  **Kein Abfänger für Enter** (S13): Enter wirkt auf den Knopf mit dem Fokus. Bei `danger` Startfokus
  „Abbrechen“ (`defaultChoice` überstimmt), gesetzt nach `showModal()`. **Tab lenkt kein Baustein
  selbst**, der Browser hält ihn im Dialog. Esc bricht schon am `keydown` ab, außer ein Element darin
  hat es verhindert. Ein `close`, das ankommt, wenn der Dialog wieder offen ist, zählt nicht. Fokus
  zurück an den Auslöser (`focusBack` in [dialogKeys.ts](src/components/dialogKeys.ts)). Eine zweite
  Rückfrage beantwortet die offene mit „nein“; `onAlternative` läuft nach dem Schließen.
  `confirmLabel` ist Pflicht.
- **Mitteilungen** (`useToast`) sind `popover="manual"` über offenen Dialogen und werden zusätzlich im
  obersten modalen Dialog angesagt (`role="status"`/`alert`, `sr-only`).
- **Seitenfenster** (`Drawer`, [Drawer.tsx](src/components/Drawer.tsx)): `<dialog>` mit `showModal()`
  von rechts; Kopf mit Titel und ✕, scrollender Körper, fester Fuß mit `hint`, **„Abbrechen“ aus dem
  Baustein** und den Knöpfen des Formulars (`actions`). **Schließen mit Änderungen fragt**
  „Änderungen verwerfen?“. Erkannt am Pflicht-Prop **`value`**, verglichen mit `sameDraft` gegen den
  Stand vor der ersten Eingabe (in der Einfangphase gemerkt, nicht beim Öffnen). **`value` umfasst
  jeden Zustand, den das Fenster bearbeitet**, aber nichts Nachgeladenes und keine bloße Hilfe;
  Umgeschriebenes (IBAN) wird normalisiert. `changedFrom` gibt einen Vergleichsstand von Anfang an
  (vorbelegt geöffnet gilt als geändert). Nur ein geändertes Fenster meldet sich bei `useOpenForm`.
  Zeigt ein offenes Fenster einen anderen Datensatz, setzt der Aufrufer `key` auf dessen Kennung.
  Esc gilt nicht dem Fenster, wenn es zuerst etwas darin schließt (Begriff, Popover, IME). `cancel`
  und `close` zählen nur am Fenster selbst. Das erste Feld bekommt den Fokus, bei nachladendem Inhalt
  nach 60 ms noch einmal. Wächter S12b: `value` immer (kein fester Wert), kein `footer`, kein eigener
  Schließer in `actions`; ob `value` alles umfasst, prüft die Durchsicht.
- **Seitenfenster Mieterhöhung** (#191, [RentIncreaseDrawer.tsx](src/components/RentIncreaseDrawer.tsx), Logik in
  [rentIncreaseForm.ts](src/rentIncreaseForm.ts) und [rentIncreaseLetterForm.ts](src/rentIncreaseLetterForm.ts)):
  `cancelLabel="Schließen"`, keine `actions`; die Rechnung folgt `value` nach 250 ms mit Folgenummer, ein unlesbares Feld
  steht als Satz an der Stelle der Rechnung. Der Zustand steht als Wort („Möglich“, „Noch nicht möglich“, „Angaben fehlen“,
  „Nicht möglich“; rot nur der letzte, `RENT_INCREASE_STATE_BADGES`, #793), die Kappungsgrenzen-Verordnung ist vom Objekt
  vorbelegt. `RentIncreasePlanView` steht auf der Musterseite. PR 3: Ist der Plan nicht gesperrt, folgen die Eingaben des
  Schreibens (`letterInputsShown`; bei der Vergleichsmiete auch bei „Angaben fehlen“, sichtbar nach der letzten Rechnung,
  damit sie beim Neurechnen stehen bleiben; der Knopf zum Anlegen ist bis „Möglich“/„Noch nicht möglich“ gesperrt und nennt
  den Grund, `draftUnavailable`; „rechnet neu“ nur, solange eine Anfrage unterwegs ist, `pending`, sonst verweist er auf
  den Satz unter „Rechnung“, und die Warnungen des Schreibens gehen nie nach einem überholten Plan). Drei
  Vergleichswohnungen (Pflichtfelder) setzen die Vergleichsmiete auf die niedrigste Miete je m² (`followComparables`,
  `comparisonAuto` im Zustand): nur solange das Feld leer ist oder den selbst gesetzten Wert trägt, nur bei einer Änderung
  der Wohnungen oder des Begründungsmittels (ein geleertes Feld bleibt leer), mit Hinweis am Feld und einer Zeile unter den
  Wohnungen (`comparablesSourceLine`); eine eigene Eingabe bleibt, ein anderes Begründungsmittel nimmt den gesetzten Wert
  zurück. Je Vergleichswohnung „Aus Ihrem Bestand“ (#793, `comparableUnitOptions`/`takeComparable`, geladen beim ersten
  Wählen des Begründungsmittels): übernimmt Anschrift, Lage, Fläche und Miete je m² in die Felder, danach frei änderbar;
  eine in einer anderen Vergleichswohnung gewählte steht nicht zur Wahl, die gespeicherte immer (auch nicht mehr angeboten).
  Jede Option nennt Objekt, Anschrift (Gemeinde, § 558 Abs. 2 BGB) und „seit MM.JJJJ“; der Hinweis `COMPARABLES_STOCK_HINT`
  folgt dem Wortlaut von § 558a Abs. 2 Nr. 4 und § 558 Abs. 2 Satz 1 und 2 BGB (Lexikon `rentJustification` gleichlautend).
  `unitId` geht seit #1041 mit an den Server (nie gedruckt; `comparableUses` erkennt daran die Verwendung), dazu je Wohnung
  `equipment` (freiwillig, vorbelegt aus `RentComparableCandidate.equipment`, Hinweis `COMPARABLES_EQUIPMENT_HINT`) und der
  Schalter `breakdown` (Aufschlüsselung, `BREAKDOWN_HINT`). Oben im Fenster `comparableUseNote` (aus
  `GET …/rent-increase/comparable-uses`) und bei offenem Entwurf `DRAFT_FROZEN_NOTE`; eine Option des Bestands mit eigenem
  offenen Verlangen trägt „· eigene Mieterhöhung offen“. Neue Angaben im Schreiben sind optional in der Ansicht
  (`breakdown?`), Wächter rentIncreaseLetter.frozen.test.ts. Ohne weitere vermietete Wohnung steht ein Satz statt der Auswahl. Das Fenster öffnet
  außer über „Mehr“ und „Demnächst fällig“ ein Knopf unter der Kaltmiete der Stammdaten (`rentIncreaseOpen`, dieselbe
  Regel wie im Menü). Die Eingaben des Schreibens (`value` des Fensters umfasst sie; Meldungen am Feld über den
  Pfad im Rumpf, etwa `survey.name`, dieselbe Prüfung wie der Server) und „Schreiben als Entwurf anlegen“ mit der Marke des
  Plans; darunter die Verlangen des Mietverhältnisses mit „Schreiben ansehen“ (Aufklapper), „Drucken“, „Als versendet
  speichern …“ und den Antworten, jede mit Rückfrage (`sendQuestion`, `decisionQuestion`; zur Zustimmung der Satz „Schweigen
  ist keine Zustimmung“), Fehler als Mitteilung. Das Schreiben ([RentIncreaseLetter.tsx](src/components/RentIncreaseLetter.tsx),
  Text in [rentIncreaseLetter.ts](src/rentIncreaseLetter.ts)) nimmt `LetterHead` aus Letter.tsx, Logo und Briefpapier wie die
  Abrechnung, und druckt aus `basis` als Blatt am Ende von body (`print-rent-increase` in letter.css), die
  Zustimmungserklärung auf eigener Seite. Druckbreite: Fall `mieterhoehung` in scripts/print-width-views.mjs.
  **Ein Schritt zurück** (#764, `undoStep` in rentIncreaseLetterForm.ts): unter „Falsch eingetragen?“ „Versand ungeschehen machen …“ am versendeten, „Eingetragene Antwort löschen …“ am beantworteten Verlangen (Korrektur einer Eingabe: Knopf `ghost`, nicht `danger`, Rückfrage `danger` mit Stufe der Staffel und Überzahlung je Monat; kein Bearbeiten eines versendeten Schreibens). Der Rechtsakt heißt „Verlangen zurückziehen …“ (Stand „Zurückgezogen“, `withdrawn`); „zurücknehmen“ gibt es bei der Mieterhöhung nicht mehr, damit beide nicht verwechselt werden. Nacharbeit: **`onChanged`** nach Versand, Antwort und Rücknahme (auch nach einer Ablehnung), die Seite lädt damit die
  Mietverhältnisse neu; sonst zeigte das Formular die alte Staffel und scheiterte an der Marke (409). **Gespeichert gilt
  nicht als geändert**: `changedFrom` ist der Stand beim Öffnen, und gleichen die Eingaben dem zuletzt als Entwurf
  angelegten Stand (`saved`), bekommt der Drawer als `value` wieder den Stand beim Öffnen; erst eine Eingabe danach fragt
  wieder. Nach „Entwurf löschen“ gelten sie wieder als ungespeichert (`saved` zurück). **Ohne Namen des Vermieters
  eine Warnung, keine Sperre** (`rentSenderWarning` in shared/rentIncreaseLetter.ts, § 126b BGB, wie „Absender fehlt“ der
  Abrechnung: Der Name kann von Hand auf den Ausdruck kommen): im Fenster, am Entwurf (`SENDER_MISSING_DRAFT`) und in
  der Rückfrage vor „Als versendet markieren …“ (`sendQuestion` mit `SENDER_MISSING_SEND`); kein Text behauptet, die Form
  fehle. Das Häkchen zum Briefkopf ist dann gesperrt, geht als „nein“ an den Server und ist nicht verlangt; das Briefpapier erfragt das Fenster
  beim Öffnen (`GET /api/letter-design`), mit Briefpapier bleibt es bei der Warnung `SENDER_ON_PAPER_ONLY`, ein Entwurf ohne
  Namen trägt `SENDER_MISSING_DRAFT`. Fehlt die Art der Miete oder die Antwort zum Ausschluss (`tenancyGap`), öffnet „Hier
  beheben → Mietverhältnis“ (`onEditTenancy`) das Formular an der ersten fehlenden (`rentJumpField`, `data-autofocus` am
  Auswahlfeld) **ohne Rückfrage** (#793): Die Seite hält die Eingaben im Speicher (`rentIncreaseKept`) und öffnet das
  Fenster nach Speichern oder Abbrechen des Mietverhältnisses mit ihnen wieder (`initial`); sie gelten dann als ungespeichert.
  Stand die Art der Erhöhung noch auf der Vorgabe, folgt sie der neu gespeicherten Art der Miete (`keptValue`,
  `startKind`). Derselbe Sprung steht bei „Ja“ auf die Frage nach dem Ausschluss (Sperre, „Stimmt das nicht, …“).
  `onChanged` wartet das Fenster ab, bevor es die Aktion meldet (solange `busy`). Der Druck setzt
  ohne Briefpapier `pageNumbers` (nur Chromium, nur beim Verlangen nach § 558 mit seiner Zustimmungserklärung; die
  Indexerklärung druckte sonst „Seite 1 von 1“); den Fußvermerk der Abrechnung hat das Schreiben nicht. **Mit Briefpapier**
  stehen Schreiben und Zustimmungserklärung je in der Hülle `PrintPages` (`paper`, `follow`, die Erklärung mit `newPage`):
  Der Rahmen wiederholt die Ränder je Druckseite, der Kopf trägt das Papier der Folgeseiten (`useLetterDesign` lädt es
  mit). Weil der Brief ab der Blattkante misst, rückt `letter-paged` (letter.css) ihn um den oberen und die
  seitlichen Ränder zurück, ohne Mindesthöhe und ohne eigenen Seitenumbruch. Ohne `canPagePaper` druckt es wie ohne
  Briefpapier, das Fenster sagt es (`PAPER_BROWSER_NOTE`), und für die Prüfung des Absenders zählt das Briefpapier dann
  nicht. Geprüft im Fall `mieterhoehung-briefpapier` von scripts/print-width-check.mjs.
  **Eigene Texte** (#793, Logik in [rentLetterTextsForm.ts](src/rentLetterTextsForm.ts), Felder in
  [RentLetterTextFields.tsx](src/components/RentLetterTextFields.tsx)): Unter dem Zusatzabsatz „Texte des Schreibens“, je
  Baustein der geltende Text mit seiner Ebene („Es gilt: …“), Chips der Platzhalter, „Vorlage wiederherstellen“ (nur mit
  eigenem Text; in den Einstellungen „Vorgabe wiederherstellen“), „Vorlage des Objekts entfernen“ (wenn die Ebene Objekt
  gilt, schickt `null`), eine Warnung bei Betrag, Prozent, Monat oder Jahr ohne Platzhalter (`rentTextWarnings`) und
  Vorschau mit den Werten der Rechnung (`rentTextPreviewValues`). Darüber `fixedPartsNote(kind)` (warum der Rest fest ist)
  und `freeTextHint(kind)` (Vergleichsmiete: VIII ZR 108/20 Rn. 18; Indexmiete: § 557b Abs. 3 BGB). Die Vorlagen der Art
  lädt das Fenster nach (`GET /api/rent-letter-texts/:kind?property=`, nicht Teil von `value`); bis sie da sind, ist
  „Schreiben als Entwurf anlegen“ gesperrt, ein Ladefehler bietet „Erneut versuchen“. Die eigenen Texte stehen in `letter.texts` und damit in
  `value`. „Als Vorlage für dieses Objekt speichern“ schreibt sie an das Objekt und leert sie im Schreiben. Die Vorlage
  aller Objekte bearbeiten je Art die Karten „Schreiben zur Mieterhöhung bis zur Vergleichsmiete“ und „… bei Indexmiete“
  der Einstellungen
  ([RentLetterTemplateCard.tsx](src/components/RentLetterTemplateCard.tsx)), geschickt wird nur das Geänderte
  (`rentTextChanges`).
- **Aufstellung der Kaution als Brief** (#228, [DepositLetter.tsx](src/components/DepositLetter.tsx), Text in
  [depositLetter.ts](src/depositLetter.ts)): „Aufstellung drucken“ im Fenster „Kaution“ druckt nach demselben Muster
  (`LetterHead`, `useLetterDesign` aus RentIncreaseLetter.tsx, Blatt am Ende von body, `print-deposit` in letter.css).
  Der Text steht fest und kommt aus dem heutigen Bestand (ein Satz am Druckknopf sagt es); ohne Namen des Vermieters
  warnt das Fenster nur, mit Briefpapier nicht (es fragt `GET /api/letter-design` beim Öffnen). **Mit Briefpapier** steht
  der Brief wie das Schreiben der Mieterhöhung in `PrintPages` (`paper`, `follow`) mit der gemeinsamen Klasse
  `letter-paged`; ohne `canPagePaper` druckt er wie ohne, und das Fenster sagt es (`PAPER_BROWSER_NOTE`). Druckbreite:
  Fall `kaution`, Ränder je Seite: Fall `kaution-briefpapier` (29 Buchungen, drei Seiten) in scripts/print-width-check.mjs.
  Gedruckt über `startPrint` (Dateiname „Kaution {Mieter}“). **Schreiben zur Freigabe** (#899, Text in
  [depositRelease.ts](src/depositRelease.ts), `DepositReleaseSheet`/`DepositReleasePrint`): bei `pledged`/`guarantee` ab
  dem Mietende eine eigene Region im Fenster mit Einbehalt (nur, wenn die Aufstellung ihn nicht schon zeigt), Druck
  (Dateiname „Freigabe der Kaution {Mieter}“, dasselbe Blatt `print-deposit`) und „Als versendet markieren …“; ein
  ungespeicherter Einbehalt sperrt beides mit Satz (`holdUnsavedOf`: geprüft gegen die gespeicherten Cent und den Grund, nicht gegen den Text im Feld). Druckbreite: Fall `kaution-freigabe` (eigenes Haus „Freigabeweg 9“; `kaution` bleibt eine Kaution in Geld). `generatedTarget` führt einen Eintrag mit `#kaution` in das Fenster
  „Kaution“. Vorschau und Mitteilung beim Einlesen
  eines Kontoauszugs bauen `importPreviewText`/`importDoneText` (bankView.ts) aus `summary`, nie aus dem Satz des
  Servers: eingelesen, nichts gebucht, weiter unter „Offene Umsätze“.
- **Auszug des Mietkontos und Zahlungserinnerung zur Miete als Brief** (#696, [RentLetterDrawer.tsx](src/components/RentLetterDrawer.tsx),
  [RentLetter.tsx](src/components/RentLetter.tsx), Text in [rentLetter.ts](src/rentLetter.ts)): „Auszug oder
  Zahlungserinnerung drucken …“ in der Kopfzeile jeder Karte des Mietkontos (auch zugeklappt, `no-print`) und
  „Zahlungserinnerung drucken …“ unter „Offene Salden früherer Mietverhältnisse“ öffnen ein Druckfenster (Primärknopf
  „Drucken“, Ausnahme in S16) für **ein** Mietverhältnis. Es holt `RentStatementView` vom Server (server/src/CLAUDE.md,
  Mietkonto) und das Briefpapier; Absender (`effectiveLandlord`), Vorgabe des QR-Codes (`printPaymentQr`) und die Posten
  aus `GET /api/settlement-claims` (`claimsForYear`) reicht die Seite herein. Es **rechnet nichts**: Auch die Summe der
  Erinnerung ist `reminder.totalCents`, die Posten beschreibt `claimView`. Ein vergangenes Jahr steht wie die Seite zum
  31.12. (`closingLines`, später bezahlt mit `paidLaterText`, Teile nach dem 31.12. aus `laterPayments` mit Zusatz „nach dem
  31.12.“, eine Zahlung mit `fromDeposit` „aus der Kaution“; ein Monat mit nicht mehr einzeln einforderbarer Vorauszahlung
  trägt in „Offen“ „**“ mit Fußnote), das laufende endet mit dem Rückstand zum Stand des Drucks.
  Gedruckt nach dem Muster der Erinnerung zur Nachzahlung (`LetterHead`, `useLetterDesign`, `PrintPages` mit
  `letter-paged`, Blatt am Ende von body, `print-rent-letter` in letter.css, `startPrint`), mit Vorschau im Fenster.
  **Fester Text ohne Rechtsfolge** (kein Verzug, keine Zinsen, keine Kündigung, keine Mahnstufe; ein Test in
  rentLetter.test.ts hält die Wörter fern), kein „ich/wir“; „Bitte zahlen bis“ mit `defaultPayBy`/`payByProblem` und der
  Wortlaut der Bitte folgen settlementReminder.ts, der freie Zusatz wird nicht gespeichert. Ohne IBAN nennt der Brief kein
  Konto und das Fenster meldet „Bankverbindung fehlt“; der QR-Code (`PaymentQr`, Zweck wie im Satz) ist ein Häkchen nur für
  diesen Druck, gesperrt mit Grund ohne Vermieter oder IBAN aus dem EWR. Eine offene Nachzahlung steht nicht in der
  Erinnerung zur Miete; das Fenster nennt den Weg. Ein gesperrtes „Drucken“ nennt seinen Grund (nichts offen; kein
  Mietverhältnis im Jahr). Druckbreite: Fälle `mietkonto-auszug`, `mietkonto-auszug-laufend`, `mietkonto-erinnerung` und
  die beiden mit Briefpapier. Tests: rentLetter.test.ts, RentLetterDrawer.test.tsx, mietkontoDrucken.test.tsx.
- **Gespeichert wird über `useSaving`** ([useSaving.ts](src/useSaving.ts)): `run(save)` lässt einen
  zweiten Aufruf fallen, `busy` sperrt im Drawer alle Wege zum Schließen und Strg+S.
- **Ein Formular, das einen Datensatz ganz schickt, schickt den Stand mit, den es zeigt** ([staleRecord.ts](src/staleRecord.ts),
  Server: db/CLAUDE.md „Zwei Fenster, ein Datensatz“): `useSeenRecord(form?.id, liste, fresh)` merkt ihn beim Öffnen (nicht
  aus der Liste beim Speichern, die lädt neu), `ifUnchanged(seen.current)` hängt ihn an den Rumpf, und die Ablehnung
  steht über `staleText(e, seen, FELDER) ?? errorText(e)` im Fuß des Fensters: Satz des Servers, „Inzwischen geändert: …“
  aus `current` und dass die Eingabe stehen bleibt. **Die Liste, aus der ein Formular gefüllt wird, kann älter sein als
  der Bestand** (die Wohnungen hält die App und lädt sie nur auf Zuruf; viele Wege schreiben an Wohnung, Objekt oder
  Position, ohne jede Liste nachzuladen). Deshalb zwei Regeln, sonst lehnte der Server im selben Tab zu Unrecht ab:
  **Beim Öffnen holt das Formular den Datensatz frisch** (`fresh.load`, ein GET der Liste; `refreshSeen` ohne Hook im
  Objekt); weicht er ab, zeigt es den Stand von jetzt (`adopt`), der dann als gesehen gilt. **Ersetzt wird nur, solange
  der Nutzer seit dem Öffnen nichts getan hat** (Taste, Klick, Eingabe; `watchActions`): danach spränge die Einfügemarke,
  und das Seitenfenster hielte ein nur angeklicktes Formular für geändert (es merkt seinen Vergleichsstand beim ersten
  Klick). Was das Formular selbst ableitet (ein Schlüssel, den ein Effekt setzt), ist keine Handlung. Nach der ersten
  Handlung bleibt der Stand der Liste gesehen und das Speichern wird abgelehnt. Verglichen wird mit `recordMark` aus
  shared/recordMark.ts, wie im Server. **Nach einer Ablehnung
  (`isStale`) lädt die Seite ihre Liste neu**, damit „schließen und erneut öffnen“ zum Ziel führt. So Kostenposition
  (auch beim Aufteilen; `COST_STALE_FIELDS` in costForm.ts), Wohnung, Zähler, Ablesung (`READING_STALE_FIELDS` in
  readingForm.ts, der Zählerstand mit dem Wert von jetzt) und Objekt; das Mietverhältnis hat
  `tenancyStamp`. Teilrümpfe (Beleg zuordnen, Betrag prüfen, Art einer Zahlung) schicken nichts mit, sie ändern nur, was
  sie nennen. Tests: gleichzeitigBearbeiten.test.tsx, kostenGleichzeitig.test.tsx.
- **Ändern und Löschen nennen das gewählte Objekt** (#692): Jeder Aufruf von `PUT`/`DELETE /api/<Sammlung>/:id` (und
  `…/split`) geht durch `withProperty(…, propertyId)`, ebenso jedes Anlegen von Mietverhältnis, Zahlung, Ablesung,
  Kautionsbuchung und CO₂-Erstattung (der Server prüft dann den Verweis im Rumpf), ebenso jeder Aufruf an Heizanlage, Lieferung, CO₂-Erstattung,
  Kautionsbuchung, Mieterhöhung und an `…/change`, `…/rent-increases`, `…/rent-increase/plan`, `…/interim-gaps` (dort
  auch die lesenden, der Wächter sieht die Methode nicht); der Server prüft beim Ändern, Löschen und Versenden, ob der
  Datensatz dazu gehört, und lehnt sonst ab. Dasselbe gilt für Adressen aus `settlementPaths` und `closedCheckPath`
  (zweiter Wächter dort). Unterkomponenten ohne Prop nehmen `useOptionalProperty()`. Ausgenommen ist
  nur, was über alle Objekte arbeitet (Ordner der Belege, „Beleg zuordnen“, „Betrag prüfen“), und fuelCredit.ts, das nur
  die Adresse baut (FuelCard hängt das Objekt an). Wächter mit Ausnahmeliste in pages/objektBeimAendern.test.tsx.
- **Umsatzsteuer in den Stammdaten** (#316, S1-4.2, [VatTenancyFields.tsx](src/components/VatTenancyFields.tsx), Logik in
  [vatForm.ts](src/vatForm.ts), Karte [VatSettingsCard.tsx](src/components/VatSettingsCard.tsx) mit
  [vatSettingsForm.ts](src/vatSettingsForm.ts)): Die Fragen stehen nur an einer Einheit der Art Gewerbe oder Stellplatz
  oder bei einer gespeicherten Stufe mit Umsatzsteuer (`vatQuestions`), in der Reihenfolge der Spezifikation; ohne
  Umsatzsteuer schickt `vatBody` keinen Schlüssel. **Stellplatz** (#890, `vatModeOf`: gespeicherte Stufe vor Art der
  Einheit): „Vermieten Sie den Stellplatz mit Umsatzsteuer?“ mit eigenen Antworten (`VAT_PARKING_OPTIONS`), ohne Frage
  nach der Nutzung; „Ja“ schreibt `parking` (`vatBody(…, unitKind)`), Bestätigungen bleiben unverändert in `keep`; Ende
  und Grund mit eigenen Listen (`usageLeft` heißt dort „gehört ab dann zu einer steuerfreien Vermietung an denselben
  Mieter“). Ein 409 mit `parkingStatus` fragt „Kleinunternehmer oder regelbesteuert?“ (Bestätigen, dritte Wahl,
  Abbrechen speichert nichts) und schickt `vatStatusAnswer`. Keine Hinweise, die über den Namen raten, ob Wohnungs- und
  Stellplatzmieter dieselbe Person sind. Stufen und Bestätigungen, die das Formular nicht zeigt, gehen unverändert mit (`keep`). Ob Beträge netto
  erfasst sind, nimmt `vatBody` je Monat aus der gespeicherten Staffel (`storedVat`, `keepAmountsBasis`), nie aus dem
  Formular; eine vorgezogene Option ist davor brutto. Eine gespeicherte Antwort „Nein oder weiß nicht“ behält ihren Tag
  (`savedNoOn`). Ein 409 mit
  `smallBusiness` fragt „Auf die Kleinunternehmerregelung verzichtet?“ und schickt `waiveSmallBusiness`. Die Karte
  „Umsatzsteuer“ der Einstellungen erscheint erst mit gespeichertem Status oder Nummer (`showsVatSettings`), schickt nur
  Geändertes mit `seenPart(VAT_SETTINGS_KEYS)` und fragt bei `vatStatusTouches` nach (`confirmVatStatus`). Cockpit:
  `vatOptionUnconfirmed` (Hilfe, zählt nie; jede Antwort des laufenden Jahres beendet sie). Am Objekt ([PropertyVatFields.tsx](src/components/PropertyVatFields.tsx) in
  PropertyFields, Logik `propertyVatBody` in vatSettingsForm.ts, Teil `vat`/`vatSaved` der `PropertyForm`): zugeklappt und
  nur da, wenn Einstellungen oder Objekt Angaben haben (`showsPropertyVat`); „Wie in den Einstellungen“ leert Status,
  Steuernummer und USt-IdNr. des Objekts. PropertyCard fragt bei `vatStatusTouches` nach (`confirmVatStatus`, neben
  `confirmSpread`). Tests: vatForm.test.ts, vatSettingsForm.test.ts, pages/Stammdaten.vat.test.tsx,
  components/PropertyCard.vat.test.tsx, Brückentests in formBodies.server.test.ts.
- **Umsatzsteuer an der Kostenposition** (#316, S1-4.3, [InputVatField.tsx](src/components/InputVatField.tsx), Logik in
  [inputVatForm.ts](src/inputVatForm.ts)): erscheint nur bei `showsInputVat` (Mietverhältnis mit Option im Objekt und im
  Zeitraum der Position, `hasVatTenancyIn`, oder gespeicherte Angabe). `ItemForm.inputVat`/`inputVatHad`; ohne Angabe
  und ohne Gespeichertes schickt `buildCostItemBody` keinen Schlüssel. Eine gespeicherte Steuer geht unverändert
  zurück, solange Betrag und Auswahl gleich sind (`InputVatForm.saved`, I8: Teile einer aufgeteilten Rechnung). Sätze der Auswahl aus dem Register (E25,
  `rateButtons`), ein gespeicherter anderer Satz steht zusätzlich zur Wahl. Gebühren zeigen `MUNICIPAL_ASK` (E13),
  Grundsteuer/Versicherung/Gemeinschaftsabrechnung bieten „keine“ mit einem Klick (im Formular nicht still vorbelegt,
  in der Sammelerfassung vorbelegt). `carryOverForm` leert die Angaben. Sammelerfassung im Seitenfenster
  [UstNachtragen.tsx](src/components/UstNachtragen.tsx) (Knopf „Umsatzsteuer nachtragen …“ an der Karte der
  Kostenpositionen, `nachtragenRows`/`nachtragenBody`, ein `PUT /api/cost-items/input-vat` mit `withProperty`). In der kompakten Maske des
  Eingangs (AssessmentReview) steht unter dem Betrag einer Zeile aus der E-Rechnung „darin … Umsatzsteuer (E-Rechnung)“
  (`lineVatNote` in assessment.ts), nur bei `AssessmentView.inputVatApplies`; ein berichtigter Betrag sagt, dass die
  Steuer dann im Formular einzutragen ist. Gebucht wird sie vom Server (bookingPlan.ts), die Maske hat kein eigenes Feld.
  **Anzeige** (#889): Erscheint das Feld, sagt der Hinweis am „Betrag €“ vor dem Satz zur Gutschrift, dass der Betrag brutto
  ist, ein Beleg ohne Umsatzsteuer aber mit seinem Betrag gilt (`GROSS_AMOUNT_HINT`; nie „wie auf dem Beleg“, ein Teil einer
  aufgeteilten Rechnung trägt nur seinen Anteil; ohne Feld wörtlich wie vorher, `CREDIT_HINT`), und solange eine Position
  des Zeitraums ohne Angabe ist, nennt `NACHTRAGEN_NOTE` darunter den Knopf an der Karte. Bewusst dieselbe Auswahl wie der
  Knopf (`nachtragenRows`), also auch Positionen, bei denen dort nur „keine“ vorbelegt ist. Die Kostenliste zeigt unter dem Betrag wie den
  Lohnanteil „darin Umsatzsteuer: …“, nur bei einem Wert ungleich 0. Tests: pages/Kosten.umsatzsteuer.test.tsx.
- **Beträge auf netto umstellen** (#316, S1-4.4, [VatConvertDrawer.tsx](src/components/VatConvertDrawer.tsx), Logik in
  [vatConvert.ts](src/vatConvert.ts), Rechnung in shared/vatConvert.ts wie in der Route): Knopf unter der Kaltmiete der
  Stammdaten, solange `pendingConversion` eine Stufe mit „kommt hinzu“ und brutto erfassten Beträgen findet. Eigenes
  Fenster, nicht Teil des Formulars „Mietverhältnis“ (der Umstieg schreibt dessen Staffeln; ein offenes Formular hielte
  einen überholten Stand). Vorschau je Staffel (`convertPreview`: bisher, netto, Umsatzsteuer; `offText` bei einer Rundung,
  die nicht aufgeht; `skipped`: Monate ohne Umsatzsteuer mit Grund, `refused` ohne „Speichern“, wenn keiner umstellbar
  ist; `context` aus Stammdaten mit `conversionContext` wie in der Route), Primärknopf „Speichern“ (S16 verbietet „Umstellen“), `PUT …/vat-convert` mit dem Monat, danach
  `reload`. Das Feld „Kommt die Umsatzsteuer … hinzu?“ nennt den Weg (`onTopHint`), das Cockpit zeigt
  `staffelConvertCheck` (offener Punkt, zählt zum Fortschritt und ändert offen eine Zahl, `changesNumbers`; nach dem
  Abschluss nur Hilfe; Geldprüfung S1-6a, K3: bis zum Umstieg trägt der Vermieter die Steuer aus dem vereinbarten Betrag). Tests: vatConvert.test.ts, vatForm.test.ts, pages/Stammdaten.vat.test.tsx.
- **Die Einstellungen schicken nur die Schlüssel ihrer Karte mit** ([settingsSeen.ts](src/settingsSeen.ts)): „Vermieter &
  Zahlung“, die Druckeinstellungen der Seite Abrechnung und die KI-Belegauswertung (ohne `consent`) hängen
  `ifUnchanged(seenPart(…))` an `PUT /api/settings`. **Gesehen ist, was der Server geliefert hat, nicht was das Formular
  zeigt** (eine Vorgabe wie „30 Tage“ oder „aus“ gliche dem gespeicherten „nichts“ nicht), gemerkt beim Füllen des
  Formulars und nach dem eigenen Speichern aus der Antwort; die Druckeinstellungen merken ihn, solange kein Entwurf offen
  ist. Nach einer Ablehnung zeigt die Karte „Vermieter & Zahlung“ den Stand von jetzt, außer in den hier geänderten
  Feldern (`mergeStale`), nennt das Geänderte mit seinem Wert von jetzt und lässt erneut speichern (eine Karte hat kein
  „schließen und erneut öffnen“). **Was beide geändert haben, und was im Brief zusammensteht** (`LANDLORD_GROUPS`:
  Name und IBAN, Name und Anschrift), ist vor dem nächsten Speichern zu entscheiden („Meine Eingabe behalten“ /
  „Wert(e) von dort übernehmen“), und die Entscheidung nennt je Knopf die Werte, die danach gelten; sonst stünde still
  ein Kontoinhaber neben einer IBAN, die niemand so zusammen eingegeben hat. **Ein Feld, das nur dort geändert wurde,
  zeigt auch in einer solchen Gruppe den Wert von dort, nie den alten** (Durchsicht S1: sonst setzte „Meine Eingabe
  behalten“ die IBAN des anderen Fensters still zurück); zur Wahl steht nur die eigene Eingabe. Die KI-Karte
  (`keepOwnValues`) und die Druckeinstellungen führen ebenso zusammen, ohne Rückfrage, und der Stand von jetzt gilt
  danach als gesehen. **Die
  Einstellungen hält die App** und lädt sie beim Seitenwechsel nicht neu: Beim Öffnen fragen die Seite Einstellungen und
  das Fenster „Drucken“ den Stand von jetzt (`useFreshSettings`), weicht er ab, lädt die App neu, und ein unberührtes
  Formular übernimmt ihn. Die Antwort zur Update-Prüfung bleibt ein Teilrumpf ohne Angabe. Wer einer dieser Karten ein Feld gibt, trägt es in ihre
  Schlüsselliste ein. Tests: Einstellungen.gleichzeitig.test.tsx.
- **Tests**: jsdom bekommt `showModal()`, Popover-Ereignisse und `:modal` aus
  [src/testing/dialog.ts](src/testing/dialog.ts), Tastendrücke wie im Browser aus
  [src/testing/keys.ts](src/testing/keys.ts) (`press`). `<dialog>` hat die Rolle `dialog`, die
  Rückfrage `alertdialog`; wer nach einer Eingabe „Abbrechen“ klickt, bestätigt danach „Verwerfen“.
- **Verlauf** ([pages/Verlauf.tsx](src/pages/Verlauf.tsx), Logik in [journalRevert.ts](src/journalRevert.ts) und
  [journalView.ts](src/journalView.ts), #318; seit #991 der Reiter „Verlauf“ der Einstellungen, `embedded` ohne eigenen
  Seitenkopf, sein Untertitel als erster Absatz; alte Ziele `verlauf` leiten über `RENAMED` weiter): Filterzeile über der Liste (`field-grid` mit `Field`: Objekt als „Nur
  gewähltes Objekt / Alle Objekte“, weil die Seitenleiste das Objekt wählt; Bereich aus `KIND_OPTIONS`; „Von“/„Bis“ als
  Datum, Breite `s`, gerechnet in der Zeitzone des Browsers; Suche nach 300 ms Pause). Ein Filter beginnt die Liste neu,
  Blättern bleibt `before` in Stücken zu 50. Aufgeklappt trägt ein Eintrag Gefahrknöpfe mit Rückfrage (`useConfirm`,
  `danger`): an der neuesten Gruppe insgesamt „Rückgängig …“ (der Server sagt es mit `newest`; der oberste Eintrag der
  Liste ist es nicht immer, denn sie zeigt nur das gewählte Objekt), sonst „Diese und alle späteren Änderungen
  zurücknehmen …“ und „Nur die späteren Änderungen zurücknehmen …“. Die Rückfrage kommt aus der Vorschau des Servers
  (`revertQuestion`: Titel „Zum Stand vor/nach „…“ zurückkehren?“, die ersten acht Einträge, Dateien aus dem
  Papierkorb, die Sätze des Servers wie „Zustimmungen bleiben“); eine Grenze steht als `NoticeBox` am Eintrag, ohne
  Rückfrage. Danach eine Mitteilung (`revertedMessage`: ein Eintrag mit Titel, mehrere mit ihrer Zahl), der Bestand der App neu
  geladen (`onReverted`, das `reload` der App samt Objekten; Zeitraum, Namen, Wohnungen, Mietverhältnisse und
  Heizanlagen können sich geändert haben) und die Liste neu. Zurückgenommene Einträge tragen
  „zurückgenommen“, Schranken haben keine Knöpfe; nur lesbare tragen beide Knöpfe, denn die Vorschau entscheidet, ob
  der Stand über eine Sicherung erreichbar ist. Mitteilungen haben keine Aktion; nach Läufen mit vielen Einträgen
  („Monate als bezahlt erfassen“, Stände zu einem Stichtag, #1004) steht stattdessen die Zeile
  [UndoRun.tsx](src/components/UndoRun.tsx) mit „Rückgängig …“: Sie nimmt nur die Gruppe dieses Laufs zurück
  (`undoRunRefusal` in journalRevert.ts) und verweist nach weiteren Änderungen auf den Verlauf.
- **Sicherungspunkte in der Zeitachse** (#318, server/src/db/CLAUDE.md „Sicherungspunkte im Verlauf“): Die Liste kommt
  mit `snapshots=1` (`journalQuery`); `isSnapshot` trennt die Zeilen, geblättert wird ab der ältesten **Gruppe**, und eine
  Seite ist voll, wenn sie 50 Gruppen trägt. Eine Sicherung ist eine eigene, ruhige Zeile (`SnapshotRow`, `data-snapshot`,
  `bg-chip`, 💾, kein `<details>`): Zeitpunkt (`snapshotWhen`, „laut Datei“ bei der Dateizeit), Titel, Größe
  (`fileSize`) und „Zu diesem Stand zurückkehren …“ (Gefahrknopf, `aria-describedby` auf die Zeile). Vorschau, dann die
  Rückfrage aus `snapshotQuestion` (`danger`, also Startfokus „Abbrechen“; „Zurückkehren“): alles danach wird ersetzt,
  die aktuellen Daten werden vorher als `mietfuchs.sqlite.vor-restore` gesichert, fehlende Belege, Belege aus dem
  Papierkorb, die Zustimmungen. Kommt die Vorschau eines Eintrags mit `kind: 'snapshot'`, steht der Eintrag im Titel und
  darunter „Schritt für Schritt geht das nicht, nur über die Sicherung …“ mit den Gründen; über einen Abschluss hinweg
  schickt der Server diese Vorschau nie, die Ablehnung nennt dann die Abrechnungen und „Wieder öffnen“ (Durchsicht von
  PR #442, M2). Ohne sichere Zählung (`later: null`) nennt die Rückfrage keine Zahl. Die Einleitung der Seite ist kurz
  (drei Sätze), die Einzelheiten stehen in einem eingeklappten „Mehr dazu“. Nach dem Einspielen lädt die
  Seite **immer** neu (`reloadPage`, im Test hineingereicht); die Sätze des Servers stehen danach einmal oben
  (sessionStorage, `keepRestoreNotes`/`readRestoreNotes`, mit try/catch). In den Einstellungen steht an Stelle der
  früheren Karte „Automatische Vorversionen“ nur „Automatische Sicherungen und frühere Stände finden Sie im Verlauf.“
  mit Link, der in den Reiter „Verlauf“ wechselt; das ZIP-Backup bleibt dort.

## Aufklappen

- **Ein Pfeil für alles, was aufklappt**, ▸ zu und ▾ offen, gedämpft, vor dem Text: zentral in index.css über
  `summary::before` (der Marker des Browsers ist aus, `list-style: none`) und für Knöpfe über die Klasse `disclosure`
  mit `aria-expanded`. Für Vorleser ist der Pfeil leer (`content: '▸' / ''`), im Druck fehlt er. In Safari < 17.4 und
  Firefox < 128 ist diese Schreibweise ungültig; dann gilt die Rückfalldeklaration davor, und der Vorleser liest den Pfeil
  mit (bewusst hingenommen). Im `summary` steht der Pfeil absolut am Anfang, ein umbrechender Titel hat hängenden Einzug
  (`padding-inline-start`, kein `text-indent`, das sich auf Plaketten vererbte). Keine Sonderregel zeichnet einen eigenen
  Pfeil oder Marker; ein Flex-`summary` (Register im Ordner der Belege) und ein Knopf tragen ihn als erstes Flex-Kind.
- **Ein `<summary>` behält seinen Titel**, den Zustand zeigt der Pfeil (Titel zitieren die Anleitungen, guides.test.ts).
- **Ein Knopf, der etwas in der Seite auf- und zuklappt, ist `DisclosureButton`**
  ([components/DisclosureButton.tsx](src/components/DisclosureButton.tsx): `open`, `onToggle`, `closedLabel`,
  `openLabel`, `controls`, `className`, `describedBy`). Sein Text nennt, was der Klick tut: „Mehr dazu“/„Weniger“
  (Hinweise, beschrieben durch ihren Titel), „Mehr“/„Weniger“ (Kopfzeile der Abrechnung), „Rechenweg“/„Rechenweg
  schließen“, „Ablesungen (N)“/„Ablesungen schließen“ (Zähler). Kein Pfeil im Text. Ein Knopf, dessen Text an einem
  Zustand hängt (`{open ? '…' : …}`), gilt als Aufklapper und ist ohne den Baustein ein Befund. Menüs und Popover
  (MobileNav, popover.tsx) sind keine Aufklapper; ein Knopf, der nur nachlädt („Ältere anzeigen (N)“ unter „Ohne Position“), auch
  nicht. Wächter S33 in uiRules.test.ts; der Browserlauf misst, dass der Pfeil neben der ersten Textzeile steht und ein
  umbrechender Titel jede Zeile an derselben Stelle beginnt.

## Knöpfe, Karten, Anlegen

- **Feste Verben**: Im Seitenfenster heißt der Primärknopf „Anlegen“ oder „Speichern“, „Abbrechen“
  ist nie primär; kein „OK“, „Übernehmen“, „Hinzufügen“, „Umstellen“ als Primärknopf. „+ … anlegen“
  öffnet ein Fenster, „+ weitere …“ fügt eine Zeile an; „… hinzufügen“ gibt es nicht. Fachliche
  Verben mit Folgen bleiben („… abschließen“, „Buchen“, „Zuordnen“). Ausnahme: „Anlegen und zu …
  wechseln“. **Gefahrknöpfe** (`btn ghost danger-ghost`) tragen „…“, wenn eine Rückfrage folgt, und
  stehen mit `ml-auto` rechts. Wächter S16. **Wer einen Knopf umbenennt, zieht die Anleitungen und
  die Meldungen des Servers mit** (guides.test.ts, ui-labels.test.ts).
- **Anlegen oder Bearbeiten heißt Seitenfenster**, auch Ablesung, Lieferung, Mieterwechsel,
  Zeitraumwechsel, der Zeitraum der Heizung, die getrennte Heizkostenabrechnung, die Schätzung nach § 9a
  (geöffnet aus der Zeile der Wohnung, „Schätzen“/„Ändern“) und das Objekt (die Karte „Objekt“ zeigt nur an,
  `propertySummary`; angespannter Wohnungsmarkt und Kappungsgrenze stehen in Karte und Formular zugeklappt unter „Weitere
  Angaben“, `propertyRentRows`, `rentExtraOpen`, #765). **Ablesung** (Zaehler.tsx, Logik in [readingForm.ts](src/readingForm.ts)): ein Fenster für
  Anlegen und Bearbeiten (✎ je Zeile, `PUT /api/readings/:id` mit `buildReadingUpdate`: Abgewähltes ausdrücklich, nie
  der Zähler und nie das Eichjahr des neuen Zählers, das der Server im PUT ablehnt; Abgewähltes als `null`, damit kein
  `replacement: false` gespeichert wird; ein Stichtagswert des Heizkostenverteilers hat kein ✎, er hat sein eigenes
  Formular). Vor dem Speichern fragt `readingQuestion`: Datum nach heute oder ein negatives Segment zur Ablesung
  unmittelbar davor oder danach, **verglichen wie `meterSegments` in calc.ts** (ist die spätere Ablesung ein
  Zählerwechsel, zählt ihr Endstand des alten Zählers, ohne Endstand keine Frage; am selben Tag gilt die letzte der
  Liste, `latestReading`, wie beim Anhalt „Letzter Stand“); beim Heizkostenverteiler rät sie zum Stichtagswert statt
  zum Zählerwechsel. **Rückfrage, kein Verbot**. Das Datum einer neuen Ablesung ist nur dann mit heute vorbelegt, wenn
  heute im gewählten Zeitraum liegt (`newReadingForm`; sonst leer, denn ein übersehenes Datum verschiebt Geld zwischen
  Mietern), ohne `changedFrom` (vorbelegt gilt hier nicht als geändert), und solange es unberührt ist, steht
  `PREFILLED_DATE_HINT` am Feld. Der Mieterwechsel erfasst seine Stände über tenantChange.ts und fragt nicht.
  Mit Vorschau
  verwirft **jede Änderung nach der Vorschau die Vorschau** (auch eine verspätete Antwort gilt dann
  nicht, Folgenummer je Anfrage), und ein Satz sagt, dass sie neu nötig ist.
  Beispiel „Monate als bezahlt erfassen“ im Mietkonto (#608, [markPaidForm.ts](src/markPaidForm.ts)): Die Vorschau
  folgt `value` über einen Effekt; ein Auswahlfeld, dessen `onChange` selbst fragt, hält saveOnChange.test.ts für Speichern.
  Was die Vorschau verhindert, steht als Satz an ihrer Stelle, nicht am Feld: `Field` nimmt die Meldung bei der nächsten
  Eingabe zurück (`onFix`).
- **Mietkonto je Mieter einklappbar** (#765, Punkt 9, Logik in [ledgerFold.ts](src/ledgerFold.ts)): Offen von selbst nur,
  wo etwas zu tun ist (`needsAttention`: Rückstand, keine Kaltmiete, Übertrag eines Rückstands, „offen seit“, Hinweis der
  Stufe Warnung zur nicht mehr einforderbaren Vorauszahlung, Monat laut Verwendungszweck außerhalb); sonst zugeklappt mit
  der Zeile `foldSummary` (Soll, gezahlt, Stand) neben „Monate und Beträge“ (`DisclosureButton`), das Abzeichen im Kopf
  bleibt. Die Wahl gilt je Sitzung, Objekt und Jahr (sessionStorage, `foldKey`, mit try/catch) vor der Voreinstellung;
  „Alle öffnen“/„Alle schließen“ ab zwei Karten; ein Sprung (`rentLedger`) öffnet sein Ziel. Zugeklappt ist der Inhalt
  `hidden print:block`: **gedruckt wird alles**. Die Reihenfolge der Karten bleibt die des Servers (wie im Druck); wer im
  Rückstand ist, nennt eine Zeile darüber mit Sprung (`arrearsList`), der die Karte öffnet und hervorhebt.
- **Seltene Aktionen einer Zeile im Menü „Mehr“** (#765, Punkt 6, [ActionMenu.tsx](src/components/ActionMenu.tsx), Einträge
  der Mietverhältnisse in [tenancyActions.ts](src/tenancyActions.ts)): Die häufigste Aktion bleibt als Knopf (✎), alles
  Übrige (Mieterwechsel, Akte, Kaution führen, Mieterhöhung) steht im Menü, Löschen nicht (siehe unten). Gebaut auf `usePopover`
  mit `role: 'menu'` (dritter Nutzer in S12), Knopf „Mehr“ mit dem Mieter als `sr-only`, `aria-haspopup="menu"`; Einträge
  `menuitem` mit `tabIndex={-1}` (Pfeiltasten rundum, Pos1, Ende; Tab schließt und gibt den Fokus an „Mehr“), Fokus beginnt
  beim ersten. **Ein gesperrter Eintrag bleibt stehen** (`aria-disabled`, nicht `disabled`, damit er erreichbar ist), sieht
  gesperrt aus (`menu-item` in tw.css) und trägt seinen Grund im Text. Ein Eintrag mit Gefahr steht hinter einem
  `separator` immer in Rot (`menu-danger`); Breite höchstens 24rem (`action-menu`), am Handy über den Einträgen der Name. Gewählt wird erst, wenn das Menü zu ist und
  den Fokus an „Mehr“ zurückgegeben hat; sonst nähme er dem eben geöffneten Seitenfenster den Fokus. Tests wählen über
  `chooseAction` (src/testing/actionMenu.ts), der Browserlauf öffnet Seitenfenster auch aus dem ersten Menü einer Seite.
- **Löschen im Fenster** (Rückmeldung zu #991: „löschen ins Bearbeiten-Fenster, einheitlich überall“): Eine Zeile trägt
  „✎ Bearbeiten“ und höchstens eine Hauptaktion; „Löschen …“ steht im Fenster „… bearbeiten“ links im Fuß, über das Prop
  `remove` von `Drawer` (`{ onRemove, reason?, label? }`, Klasse `btn ghost danger-ghost`, vor „Abbrechen“). Die Rückfrage
  bleibt dieselbe; ein gesperrtes Löschen nennt seinen Grund daneben (`reason`, `aria-describedby`: gesperrtes Dokument,
  verknüpfte Lieferung). Eine Ablehnung oder Sperre steht in der Sammelmeldung des Fensters (`errors.show`), nach dem
  Löschen schließt es. **Den Löschaufruf nicht in `saving.run` legen**: Der gesperrte Knopf bekäme nach „Abbrechen“ der
  Rückfrage den Fokus nicht zurück (confirmFocus.test.tsx). Ausnahmen mit Löschen an der Zeile, weil sie kein eigenes
  Fenster haben: gekoppelte Programmfenster, gemerkte Zahler, Kautionsbuchungen im Fenster „Kaution“, die
  Stichtagsablesung, Zahlungen aus der Kaution, Belege im Eingang, die Sicht „Kann weg“, die Leiste der Auswahl; dazu
  Einträge einer Liste im Fenster („Entwurf löschen …“ der Mieterhöhung). Ein eigener Ordner der Unterlagen hat statt
  „Mehr“ mit „Umbenennen“ den Knopf „✎ Bearbeiten“ (Fenster „Ordner bearbeiten“), ein Konto des Kontoauszugs statt
  „Umbenennen“ und „Konto entfernen …“ ebenso („Konto bearbeiten“, gesperrt mit Grund, solange Auszüge daran hängen).
  Ein laufender Löschaufruf sperrt das Fenster nicht (`busy` bleibt aus, damit der Fokus zurückkommt); bewusst
  hingenommen, ein zweiter Klick ergibt höchstens eine Ablehnung des Servers. Wächter `deleteOutsideWindow` in
  server/test/ui-labels.test.ts (kein Menüeintrag „… löschen …“, kein eigener Löschknopf im Körper eines Fensters); Tests
  öffnen das Fenster mit `deleteInDrawer` (src/testing/deleteInDrawer.ts).
- **Ein Ort je Aktion** (#991, Rückmeldung „mal hier, mal dort, mal zweimal“): Was eine Seite oder ein Reiter als
  Ganzes anlegt, einliest, auswählt, druckt oder exportiert, steht oben rechts im Seitenkopf (`PageHeader actions`; ein
  Reiter oder ein Baustein, der den Zustand hält, über `TabActionsSlot`/`TabActions`, so Mietkonto, Kosten, Stammdaten
  mit der Karte „Heizung“, Eingang), **auch im leeren Zustand**, der Primärknopf zuerst, dann die sekundären, die
  Gefahr (`ml-auto`) zuletzt. Abrechnung: die ganze Gruppe des Zustands (abschließen, als versendet markieren samt
  Datum, Drucken, Mehr, Wieder öffnen …) mit dem Sprungziel `sentAt`; „Mehr“ geht direkt unter dem Kopf auf. Steuer:
  Drucken und ZIP oben, Jahr, Ansatz und der Haken des ZIP in der Karte. Was nur einer Karte gilt (Lieferung,
  Erstattung, eigener Termin, Unterordner, „Alle grünen übernehmen“ der offenen Umsätze), steht in ihrem Kopf,
  **immer `btn small secondary`** (S42), höchstens ein Knopf. Ein Leerzustand wiederholt keinen Knopf seiner Seite
  (S41), sein Satz nennt ihn („oben rechts mit „+ Gerät anlegen““); ein Knopf im Leerzustand führt nur woandershin.
  Dieselbe Aktion steht nicht an zwei Stellen zugleich (kein „+ Gerät anlegen“ je Bereich neben dem im Kopf; „Ergebnis
  je Mieter ansehen“ nur an der Karte „Abrechnungen je Mieter“, unter „Mehr“ nur „Ergebnis aller Objekte“).
  Im Fuß einer Karte nur „Speichern“ links und Gefahrknöpfe rechts. Ein kleiner Knopf ist nie primär (S44; Ausnahmen
  mit Grund in der Liste), und im Seitenkopf steht der Primärknopf zuerst (S43). **Zeilen mit Daten** tragen „✎ Bearbeiten“
  (`btn small secondary`) und „Löschen …“ (`btn small ghost danger-ghost`) als Wort, der Name für Vorleser nennt den
  Datensatz (S45); das bloße Symbol bleibt dem Entfernen einer Zeile im Formular. **Ein Verb je Datensatz**: „anlegen“
  (Zahlung, Arbeit, Kostenposition …), „erfassen“ nur für „Monate als bezahlt erfassen …“ und „Von Hand erfassen“ eines
  Belegs; abgelöste Beschriftungen stehen in `RETIRED` (server/test/ui-labels.test.ts). Ein Leerzustand nennt den Knopf
  oben rechts mit Namen. Fehlt die Voraussetzung ganz (Mietkonto ohne Mietverhältnis), steht kein gesperrter Kopfknopf,
  der Leerzustand führt hin; ein gesperrter Knopf nennt seinen Grund dahinter. **Fenstertitel** sagen, was der Knopf
  sagt: „Zähler anlegen“, „Kostenposition anlegen“, nie „Neuer …“ (S46); alte Zeilenverben („Ändern“, „Entfernen“, ein
  nacktes „Bearbeiten“) verbietet S47, ein fester `aria-label` ohne Datensatz an „✎ Bearbeiten“ oder „Löschen …“ S48.
  Dokumente legt überall „+ Dokument anlegen“ an (Fensterknopf „Anlegen“), in den Unterlagen oben rechts für den gewählten
  Ordner samt „+ Notiz anlegen“. Eine Karte speichert mit „Speichern“, den Namen der Angabe hört der Vorleser
  (`sr-only`). **Formularzeilen**: Entfernen mit 🗑 (`icon-btn danger`, `aria-label` „… entfernen“), Anfügen mit
  „+ weitere …“ (`btn small secondary field-add`). Jeder „✎ Bearbeiten“ und „Löschen …“ nennt den Datensatz für
  Vorleser (S49; ohne nur, wo Umfeld oder Fenster ihn nennt, Liste `NAMED_BY_CONTEXT`). **„… ändern“ statt
  „✎ Bearbeiten“** nur für eine Einstellung mit Folgen für die Rechnung (Abrechnungszeitraum, Erfassung, Zeitraum der
  Heizung); Server, Lexikon und Anleitungen nennen sie so. **Löschen** steht im Fenster „… bearbeiten“ links im
  Fuß, nie in der Zeile oder unter „Mehr“, außer wo die Zeile kein Fenster hat (siehe „Löschen im Fenster“). In
  Tabellenzellen kein `ml-auto`, in einer Zeile aus Flex steht die Gefahr damit rechts. Trägt der Kopf einer Karte die
  Plakette ihres Stands (Mietkonto je Mieter) oder hat eine Ansicht ihre eigene Bedienzeile (Jahresplan mit Jahr), steht
  die eine Aktion dort statt im Kopf. „✎ anpassen“ an der Vorauszahlung der Abrechnung ist eine Aktion an einem Feld und
  heißt so, weil Rechentexte und eingefrorene Stände sie nennen. Versand heißt überall „Als versendet markieren“.
  Dateien in den Eingang heißen überall „Dateien ablegen …“, der Sprung vom Beleg zur Position „Position öffnen“, das
  Lösen „Zuordnung lösen“; ein Fenster heißt wie sein Knopf (Druck des Mietkontos je nach Einstieg „Auszug oder
  Zahlungserinnerung: …“ bzw. „Zahlungserinnerung an …“). Sprünge zum Versand heißen wie der Knopf („Als versendet markieren“), Fenster einer Aktion aus „Mehr“ tragen ihren Namen
  („Kaution führen: …“). S48 prüft auch Template-Literale: Ein `aria-label`, das nur ein Gattungswort einsetzt, nennt
  keinen Datensatz. Texte zitieren keine Knöpfe von vor #991 (RETIRED in ui-labels.test.ts: „Ändern“, „Entfernen …“). **Einzige bewusste Doppelung**: „Mieterhöhung“ an der
  Kaltmiete (#793, nur solange sie möglich ist) und im Menü „Mehr“ der Zeile, das nach dem Auszug den Grund nennt.
  Ein weiteres Objekt legt die Karte „Weitere Objekte“ der Stammdaten an („+ Objekt anlegen“); ab
  zwei Objekten steht als Abkürzung ein „+“ neben dem Umschalter (einzige Ausnahme von S27). Beide
  öffnen dasselbe Fenster (`NewPropertyProvider`) mit denselben Feldern wie „Objekt bearbeiten“
  (`PropertyFields`).
- **Eine Karte mit Überschrift ist `Card`** (Titel, höchstens eine Aktion als `aside`, weitere Angaben
  wie Drag-Handler gehen an die `section`). Wächter S31 erkennt auch `className` als Ausdruck, einen
  Kommentar vor der Überschrift und einen eigenen Kopf als `div` um sie.
- **Eine Karte, ein Speichern** ([Card.tsx](src/components/Card.tsx)): Trägt eine Karte ein Formular,
  ist es ein Entwurf mit **einem** `<DraftActions layout="card">` am Fuß. Was je Zeile einer Liste
  gespeichert wird, ist ein Entwurf am Feld in einer eigenen kleinen Komponente. Eine Karte, die ein
  Seitenfenster öffnet, speichert dort. Wächter S19 (sieht keine Unterkomponenten).

## Entwürfe: nichts speichert beim Anklicken

- **Auswahlfelder und Häkchen speichern nicht beim Anklicken** (#309). Sofort gespeichert wird nur,
  was keine Daten ändert (Zeitraum, Objekt, Design, Antwort zur Update-Prüfung). Alles andere ist
  ein Entwurf: `useDraft(saved, { scope, isValid })` ([useDraft.ts](src/useDraft.ts), Logik in
  [draft.ts](src/draft.ts)) mit `set`, `dirty`, `discard`, `save(fn)` (Doppelklick-Sperre, Fehler
  lässt den Entwurf stehen); ein neuer gespeicherter Wert wird nur ohne offenen Entwurf übernommen.
  `<DraftActions>` zeigt „Speichern“/„Verwerfen“ nur bei Änderung; `what` steht unsichtbar **hinter**
  dem sichtbaren Text, nicht als `aria-label` (WCAG 2.5.3). Wechselt die Seite den `scope` selbst,
  fragt sie vorher (`useConfirmDiscard`).
- **`isValid`**: Fällt der Wert eines Entwurfs aus den Optionen, ist der Entwurf verworfen, sonst
  zeigte der Browser den ersten Eintrag und „Speichern“ schickte einen unsichtbaren Wert. Bei einer
  Karte mit mehreren Feldern wird nur gesendet, was sich geändert hat (sonst würde eine geerbte
  Angabe als eigene gespeichert). Eine Rückfrage vor dem Speichern ergibt bei „Abbrechen“ `keepDraft`.
- **Offene Formulare melden sich an**, damit Wechsel von Seite, Objekt und Zeitraum und das
  Schließen des Tabs (`beforeunload`) fragen: Entwürfe von selbst, Karten mit eigenem Zustand über
  `useOpenWhenDiffers(gezeigt, gespeichert)` (nach dem Speichern `markSaved()`), auf/zu-Formulare
  über `useOpenForm(offen)`. Wer ein Formular schließt und zugleich wegspringt, schließt es mit
  `flushSync` vorher. Wächter [openFormGuard.test.ts](src/openFormGuard.test.ts); Karten prüfen ihre
  Anmeldung mit `OpenFormScope`/`hasOpenForm` aus src/testing/openForm.tsx.
- **Wächter [saveOnChange.test.ts](src/saveOnChange.test.ts)**: Ein `<select>` oder ein `<input>` vom
  Typ checkbox, radio oder date, dessen `onChange` speichert, ist verboten, ohne Ausnahme (seit #281
  sind auch Art und Monat einer Zahlung im Mietkonto ein Entwurf). Rückrufe aus Props mit anderem Namen
  sieht er nicht.
- **Auswertung prüfen** ([AssessmentReview.tsx](src/components/AssessmentReview.tsx), Logik in
  [assessment.ts](src/assessment.ts)): Begründungen unter der Tabelle stehen je Wortlaut einmal, in der schlechtesten
  Farbe (`reasonChips`), Notizen der E-Rechnung nur im Kasten darüber (`noteGroups`: Zweifel als Warnung, bezahlte
  Abschläge als Hinweis mit dem Satz zu einzeln gebuchten Abschlägen); steht der Grund einer Ampel nur dort, sagt sie es
  Vorlesern (`ampelNote`). „Was geschieht?“ bietet auch die aus diesem Beleg schon gebuchten Positionen an
  (`sameReceipt`, „Mit „…“ aus diesem Beleg verknüpfen“, ohne Betrag: den nennt die Vorschau). Ab zwei offenen Zeilen
  mit Betrag über 0 steht unter der Tabelle „Alle Zeilen als eine Position anlegen“
  ([CombineLinesDrawer.tsx](src/components/CombineLinesDrawer.tsx)): Seitenfenster mit Kostenart (vorbelegt nur, wenn
  alle Zeilen dieselbe tragen) und Beschreibung (Rechnungssteller, Rechnungsnummer), dem Satz, was entsteht, und
  „Anlegen“. Gebucht wird in zwei Schritten über den Planer (`bookAsOne`: erste Zeile anlegen, übrige verknüpfen);
  eine Rückfrage des Planers kommt vor dem ersten Schritt, lehnt er das Anlegen ab (etwa „laut Gemeinschaftsabrechnung“),
  nennt der Fuß den Weg über die Zeilen. **Gutschriften bleiben offen**: Das Fenster nennt ihren Betrag, die Folge
  („… zu viel um“) und den Rechnungsbetrag, die Karte danach „… ist noch offen“ (`openCredits`). **§35a-Lohn** steht als
  Häkchen mit Betrag da, angehakt nur, wenn er gelesen ist; ein nur vorgeschlagener (`laborGuessed`) kommt nie ungesehen
  mit, ohne Häkchen trägt jede Zeile ausdrücklich keinen (`combineRest`, wegen der Summenregel). Trägt die Auswertung die
  Notiz zu bezahlten Abschlägen, steht ihr Hinweis auch im Fenster. Scheitert der zweite Schritt, liest die Karte den
  Stand neu und sagt nur, was stimmt. **Ist aus dem Beleg schon eine Position gebucht** (`sameReceiptTargets`:
  Teilzustand, „Rückgängig“ im Verlauf, Zeile für Zeile begonnen), entfällt der Knopf zum Anlegen; stattdessen „Alle
  offenen Zeilen mit „…“ verknüpfen“ (bei mehreren Positionen mit Auswahl): Es setzt die Zeilen und zeigt die gewohnte
  Vorschau, gebucht wird mit „Buchen“. Nach „Anlegen“ im Fenster steht der Fokus auf der Erfolgsmeldung. **Wohnung beim Buchen** (#932): Bei
  `showsTaxUnitField` (Nicht umlagefähig, Entnahme aus der Rücklage) steht unter dem Umlageschlüssel einer Zeile und im
  Fenster „Betrifft (für die Steuer)“ (`taxUnitChoices` über `taxUnitOptions` aus costForm.ts, dieselben Einträge wie im Kostenformular ohne „bestimmte
  Einheiten“, mit den Einheiten des Objekts der Auswertung, die gewählte immer; ohne Einheiten und ohne Wahl kein Feld),
  gesendet als `LineFields.taxUnitId` nur dort und nur mit Wahl; die Vorgabe ist `undefined` (`taxUnitPatch`, sonst hielte
  `sameDraft` das Zurückwählen für eine Änderung), ein Wechsel der Kostenart leert sie. Umlagefähige Kosten bekommen das Feld nicht: Dort hieße eine
  Wohnung Direktzuordnung, also ein anderer Umlageschlüssel, und den bietet die Maske bewusst nicht an. „Jahr der Buchung“ enthält immer das gewählte Jahr
  (`yearOptions`), nicht das Beginnjahr eines abweichenden Zeitraums.
- **Was an einem gespeicherten Wert vorbei handelt, wartet auf den Entwurf daneben**: Ein
  ungespeichertes Jahr der Buchung sperrt Vorschau und Buchen und nimmt die Auswertung aus „Alle
  grünen übernehmen“; ein ungespeichertes Objekt oder Jahr eines Belegs ohne Position sperrt „Per KI auswerten“
  und „Weiter prüfen“.

## Musterseite und Schreibweisen

- **Musterseite** ([pages/Muster.tsx](src/pages/Muster.tsx)) unter `?muster`, dunkel `?muster=dunkel`: alle
  Bausteine mit festen Werten, ohne Server und ohne Navigation. Browserlauf und `npm run screenshots`
  nehmen sie mit (scripts/CLAUDE.md). Wer einen Baustein ändert oder einen neuen baut, ergänzt ihn dort.
- **Grafiken** (#801, E29): Für Grafiken gibt es nur den Baustein [components/Chart.tsx](src/components/Chart.tsx), ein
  eigenes SVG ohne Bibliothek: Balken gruppiert oder gestapelt (`kind` `grouped`/`stacked`) und Linie (`line`), Werte in
  Cent; `null` ist eine Lücke (#1107: Linie bricht ab, kein Punkt, kein Balken, leere Zelle), keine 0. Achse über `format`
  (Vorgabe `fmtEuro`). Darunter steht **immer** eine Tabelle derselben Zahlen (`stacked`, gestapelt
  mit Summenspalte); sie trägt die Aussage für Vorleser, Druck und schmale Bildschirme, das SVG hat `role="img"` mit Titel
  und kurzer Zusammenfassung. Farben nur `--chart-1` bis `--chart-4` (hell und dunkel, S6 rechnet 3:1 gegen die Karte),
  Achsen und Balken `crispEdges`, gedruckt hell wie alles. Lange Beschriftungen kürzt `fitLabel` (voller Text im
  `<title>`), die Grafik skaliert über `viewBox` bis 266 px. Wer später eine Bibliothek will, setzt sie hinter dieselbe
  Schnittstelle (`ChartProps`), ohne die Seiten zu ändern. `table` ersetzt die vorgegebene Tabelle durch eine eigene
  derselben Zahlen mit mehr Spalten (#1100: Veränderung zum Vorjahr, Jahre mit Fehler); sie muss jede Zahl der Grafik
  nennen. Tests: Chart.test.tsx; Beispiel auf der Musterseite.
- **Paragrafen** frei stehend mit Leerzeichen („§ 556 BGB“), Feldnamen wie „§35a-Lohn“ bleiben (S29).
