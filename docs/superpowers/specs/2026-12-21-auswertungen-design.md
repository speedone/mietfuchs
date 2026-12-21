# Auswertungen: Wegweiser und zwei neue Auswertungen

Stand 21.12.2026. Ein Plan für drei Issues, damit die Zweige zusammenpassen:
[#1099](https://github.com/speedone/mietfuchs/issues/1099) (Seite „Auswertungen“),
[#1100](https://github.com/speedone/mietfuchs/issues/1100) (Überschuss je Objekt über die Jahre),
[#1101](https://github.com/speedone/mietfuchs/issues/1101) (Betriebskosten je m² im Verlauf).

## Grundsatz

- **Keine zweite Rechnung.** Die Seite und ihre Auswertungen lesen, was Steuer und Abrechnung schon rechnen. Jede Zahl
  gleicht centgenau der Seite, von der sie stammt; je Auswertung prüft das ein Test.
- **Wer die Seite nicht öffnet, merkt nichts.** Ein neuer Eintrag in der Navigation, sonst keine Änderung an den
  vorhandenen Ansichten (nur Sprungziele, die deren Fenster öffnen).
- Die Ansichten bleiben, wo sie sind. Die Seite ordnet sie nach Fragen und springt hin.

## #1099: die Seite (umgesetzt auf `feat/auswertungen-seite`)

- **Navigation**: `auswertungen` in `NAV` (client/src/nav.ts), Gruppe „Jahresabschluss“ nach „Steuer (Anlage V)“, Symbol
  `chart` (drei Balken, components/NavIcon.tsx). Begründung: Dort zieht man Bilanz (Ergebnis, Steuer); die Seite schließt
  nichts ab, deshalb zuletzt.
- **Verzeichnis** [client/src/reports.ts](../../../client/src/reports.ts), rein, ohne DOM (reports.test.ts): Gruppen
  `REPORT_GROUPS` in der Reihenfolge der Fragen, Einträge `REPORTS`. Ein Eintrag ist
  - `kind: 'link'`: Sprung in eine vorhandene Ansicht, `target` (`seite` oder `seite:reiter`, `PAGE_VIEWS`) und auf Wunsch
    `focus` (ein `JumpTarget`). Der Knopf heißt „Zu {Seite · Reiter} →“ (`whereOf`), wie die Schritte der Anleitungen.
  - `kind: 'report'`: eine neue Auswertung mit eigenem Baustein (unten).
  - `fits(stock)`: `'show'`, `'hide'` (die Ansicht ergäbe nichts, etwa „alle Objekte“ bei einem) oder `{ reason }` (eine
    Voraussetzung fehlt; die Kachel nennt den Grund statt eines Knopfs, kein gesperrter Knopf). Der Bestand
    (`ReportStock`) sind nicht archivierte Objekte, Wohnungen und Mietverhältnisse des gewählten Objekts.
  - Gruppen ohne Kachel fehlen; „Neue Auswertungen“ (`neu`) ist leer und deshalb heute unsichtbar.
- **Kacheln** (Ziel in Klammern):
  - Was kostet mein Haus? Kosten im Überblick und zum Vorjahr (`kosten:vergleich`), Kosten je Wohnung
    (`kosten:wohnungen`, ab einer Wohnung).
  - Was ergibt die Abrechnung? Ergebnis je Mieter (`abrechnung` + Fenster `tenantOverview`, ab einem
    Mietverhältnis), Ergebnis aller Objekte (`abrechnung` + `tenantOverviewAll`, ab zwei nicht archivierten Objekten).
  - Zahlen die Mieter? Mietrückstände (`cockpit` + Karte `rentArrears`, ab zwei nicht archivierten Objekten; mit einem
    Objekt zeigt das Mietkonto die Rückstände, die Kachel „Zahlungen je Monat“ nennt sie), Zahlungen je Monat
    (`mietkonto:zahlungen`), Nachzahlungen und Guthaben aus Abrechnungen (`mietkonto:zahlungen` + Karte
    `settlementClaims`), Kautionen (`mietkonto:kautionen`); alle drei ab einem Mietverhältnis.
  - Wo ist Luft bei der Miete? Mieterhöhungen im Überblick (`stammdaten:mietverhaeltnisse` + Fenster
    `rentIncreaseOverview`, ab einem Mietverhältnis).
  - Wie ist belegt? Belegung (`stammdaten:wohnungen` + `occupancy`), Müllmeldung (`stammdaten:wohnungen` +
    `wasteReport`), ab einer Wohnung.
  - Steuer: Anlage V (`steuer`).
- **Neue Sprungziele** (client/src/focus.ts): `{ kind: 'drawer'; drawer: DrawerId }` öffnet ein Fenster zum Ansehen auf
  der Zielseite (`useDrawerTarget`, wie `useNewTarget`). Stammdaten: der Reiter folgt dem Fenster (`stammdatenTabOf`), der
  Fokus steht vorher auf dem Knopf der Seite (`focusOpener`), Schließen gibt ihn dorthin zurück. Abrechnung:
  `TenantOverviewJump` öffnet das Fenster selbst, denn der Knopf steht nicht immer da (ohne Abrechnung im Zeitraum, „Alle
  Objekte“ unter „Mehr“); der Fokus geht vorher auf den Titel der Seite (`focusPageTitle`). Cockpit:
  `{ kind: 'section', section: 'rentArrears' }` zeigt die Übersicht „Alle Objekte“ über `showAll` von `useCockpitView`,
  **ohne** die gemerkte Wahl zu ändern (wie `showOwn`), und hebt die Karte hervor; mit einem Objekt ist der Sprung
  folgenlos erledigt.
- „Nachzahlungen und Guthaben“ springt zur Karte der Posten im gewählten Kalenderjahr. Ohne Posten zeigt das Mietkonto sie
  nach einem Sprung trotzdem, mit dem Satz „Im Jahr … keine offenen Posten aus abgeschlossenen Abrechnungen.“, und hebt
  sie hervor (bis die Seite verlassen wird); ohne Sprung fehlt sie wie bisher.
- **Kein Sprung hängt** (Durchsicht C1): Ein Ladefehler verbraucht den Sprung. Lassen sich die Posten nicht laden, nennt
  die Karte das; fehlt in den Stammdaten der Knopf (keine Wohnung bzw. kein Mietverhältnis), wird der Sprung zu
  „Belegung“, „Müllmeldung“ oder „Mieterhöhungen im Überblick“ ohne Fenster verbraucht.

## Erweitern: so kommt eine neue Auswertung dazu

1. Kennung in `ReportViewId` (reports.ts), etwa `'surplus'` bzw. `'costPerM2'`.
2. Eintrag in `REPORTS`: `{ kind: 'report', id, group, title, text, view, fits? }`. `group: 'neu'` stellt sie unter „Neue
   Auswertungen“; passt sie zu einer Frage, deren Gruppe (#1100 `steuer` oder `kosten`, #1101 `kosten`). Der Satz hat
   höchstens 140 Zeichen (reports.test.ts prüft jeden Eintrag).
3. Baustein in `REPORT_VIEWS` ([client/src/reportViews.tsx](../../../client/src/reportViews.tsx)): eine Komponente mit
   `ReportViewProps` (`onClose`, `onNavigate`). Sie zeichnet **ihr eigenes Seitenfenster** (`Drawer`, Titel wie die
   Kachel), lädt ihre Daten selbst (`useLoad`/`LoadGate`) und druckt wie „Ergebnis je Mieter“ (Blatt als Portal,
   `startPrint`). Die Kachel trägt „Ansehen“; sonst ändert sich an der Seite nichts.
4. Tests: Eintrag in reports.test.ts (Gruppe, `fits`), Baustein mit jsdom, Gleichheit der Zahlen mit Steuer bzw.
   Abrechnung im Server (api-Test der neuen Route gegen die vorhandene).

Beide Zweige ändern dieselben drei Stellen (Union, Liste, Tabelle der Bausteine) mit je einer Zeile; Konflikte beim
Zusammenführen sind trivial.

## #1100: Überschuss je Objekt über die Jahre

- **Quelle**: je Kalenderjahr dieselbe Rechnung wie `GET /api/tax/overview` (`taxOverview(stock, properties, year,
  taxReportOf)` in server/src/index.ts). Eine neue Route `GET /api/tax/overview/years` (Vorschlag) ruft sie je Jahr auf und
  gibt die Zeilen zurück; sie rechnet nichts Eigenes. Gleichheit: Für jedes Jahr gleichen `incomeCents`,
  `deductibleCents` und `surplusCents` je Objekt und in `totals` der Antwort von `GET /api/tax/overview?year=` bzw. dem
  Bericht der Seite Steuer (`GET /api/taxreport/:year`) centgenau; ein api-Test prüft beides.
- **Jahre**: von dem frühesten Jahr mit Einnahmen oder Kosten eines Objekts bis zum laufenden; ein Jahr ohne Einnahmen und
  ohne Werbungskosten (`hasRental` falsch) fehlt in der Zeile des Objekts. Bereich ermitteln aus Mietverhältnissen
  (Beginn) und Kostenpositionen (Jahr der Zahlung), nicht durch Probieren.
- **Ansicht**: Auswahl „dieses Objekt“ oder „alle Objekte“ (ab zwei, wie die übrigen Fenster), Tabelle je Jahr mit
  Einnahmen, Werbungskosten (abziehbar), Überschuss und Veränderung zum Vorjahr (Betrag; Prozent nur, wenn das Vorjahr
  nicht 0 ist), Diagramm über `Chart` wie „Kosten je Wohnung“, CSV und Druck. Fehler eines Objekts in einem Jahr wie
  in `taxOverview` (`ok: false`): Zeile mit Satz, zählt nicht in die Summe.
- **Satz in der Ansicht**: Überschuss nach Anlage V, keine Rendite; Kaufpreis und Finanzierung fließen nicht ein (sie
  stehen nicht in Mietfuchs, Schuldzinsen nur, soweit als Werbungskosten erfasst).
- **Gruppe**: `steuer` (die Zahlen sind die der Steuer); Kachel „Überschuss je Objekt über die Jahre“.
- **Umgesetzt** (`feat/auswertung-ueberschuss`), Abweichungen und Auslegungen:
  - Antwort `SurplusYears` (shared/surplusYears.ts) statt der ganzen `TaxOverview` je Jahr: je Objekt `cells` nur der
    gezeigten Jahre mit den drei Zahlen der Anlage V, dazu `totals` je Jahr mit `failed`. Grund: Das Fenster braucht nur
    diese Zahlen; die übrigen Felder (Zeilen der Einnahmen, privat, verteilt) wären je Jahr und Objekt Ballast.
  - Bereich der Jahre: ab einem Jahr **vor** dem frühesten Jahr mit Geld (Zahlungen, Kostenpositionen samt Zahlungsdatum),
    weil eine Heizposition aus einer Heizperiode stammen kann, die vor ihrem Zeitraum beginnt; nicht ab dem Beginn eines
    Mietverhältnisses (Durchsicht S1: davor stünden nur führende Nulljahre, aber je Jahr eine volle Gesamtsicht), Angaben
    vor 1950 gelten als Tippfehler. Gerechnet wird außerhalb der Schlange der Datenbank.
  - Veränderung zum Vorjahr nur gegen das unmittelbar vorige Kalenderjahr, wenn es eine Zeile hat (nicht über eine
    Lücke oder ein Jahr mit Fehler hinweg); Prozent auf den Betrag des Vorjahres (Vorzeichen = Richtung), eine
    Nachkommastelle.
  - Führende Jahre ohne Betrag (nur ein Mietverhältnis, 0 € Einnahmen und 0 € Werbungskosten) fallen heraus, je Objekt
    und in der Summe, auch in der CSV: Die Tabelle beginnt mit dem ersten Jahr mit einem Betrag. Ein Jahr mit 0 € danach
    bleibt (zwischen Beträgen ist es eine Auskunft), ebenso ein Jahr mit Fehler. Entscheidung nach der ersten Sichtung
    (Beispielbestand: 2016 bis 2023 nur Nullen).
  - Je Jahr „Steuer {Jahr} ansehen“: stellt das Kalenderjahr ein (`useSwitchCalendarYear`, beim Kalenderobjekt den
    Zeitraum) und springt auf die Seite Steuer; bei allen Objekten zur Karte „Alle Objekte {Jahr}“ (Sprungziel
    `{ kind: 'section', section: 'taxOverview' }`). Nicht im Blatt.
  - `Chart` bekommt `table`: eine eigene Tabelle derselben Zahlen statt der vorgegebenen, sonst stünden die Zahlen
    zweimal da (einmal ohne Veränderung).
  - CSV kommt aus derselben Route (`format=csv`, `scope`), die Zeilen aus `surplusRows` wie im Fenster.

## #1101: Betriebskosten je m² im Verlauf

- **Quelle**: je Objekt und Abrechnungszeitraum die Abrechnung (`settlementOf`, offen gerechnet), eine abgeschlossene aus
  ihrem eingefrorenen Stand (wie `GET /api/settlement/:period`). Gleichheit: Die Summe eines Zeitraums gleicht
  `settlementTotals(s).totalCents` (shared/settlementTotals.ts), also der Kachel „Gesamtkosten“ der Seite Abrechnung,
  centgenau; ein api-Test prüft das. Je Kostenart aus `landlord.rows` derselben Abrechnung, die Gegenbuchung der
  Überträge (`carry`) herausgerechnet wie in `settlementTotals`.
- **Fläche (entschieden)**: die **Verteilbasis nach Wohnfläche der ganzen Abrechnungseinheit**, also `basisArea` der
  vollen Basis in server/src/calc.ts (`fullBasis`): Summe `areaM2 × inShare` über alle Einheiten der Abrechnungseinheit,
  vermietet oder selbst genutzt, mit Leerstand, eine Einheit, die nur einen Teil des Zeitraums dazugehört, anteilig.
  Das ist der Nenner, durch den eine Position mit Schlüssel „Wohnfläche“ ohne Einschränkung der Teilnehmer geteilt wird
  („60 von 240 m²“ im Rechenweg). Nicht die Summe aller angelegten Wohnungen (Einheiten außerhalb der Abrechnungseinheit
  verteilen nichts) und nicht die Fläche nur der vermieteten. Der Wert kommt als neues Feld der Abrechnung
  (Vorschlag `areaBasisM2`) aus calc.ts, nicht im Client nachgerechnet.
- **Abgeschlossene Zeiträume**: Das Feld friert mit dem Stand ein; ein neues Feld folgt den Regeln der Formatkennung
  (server/src/db/CLAUDE.md, „Formatkennung im Stand“, frozen-pfade.test.ts). Ein Stand, der vor der Version
  abgeschlossen wurde, hat es nicht: Der Zeitraum zeigt dann Beträge, aber kein €/m², mit Grund („Fläche im Abschluss
  nicht gespeichert“). Nicht aus heutigen Stammdaten nachrechnen, die können seitdem geändert sein.
- **Heizkosten getrennt**: Heizung und Warmwasser (Kostenarten der Heizung und die Heizkostenabrechnung je Anlage) stehen
  in einer eigenen Zeile bzw. eigenem Teil und nicht in der Summe der Betriebskosten je m²; Heizung wird nach
  HeizkostenV verteilt, oft mit eigener Fläche (`areaBasisHeat`).
- **Zeiträume ohne Kosten fehlen.** Veränderung zum vorigen Zeitraum in Prozent je Kostenart und gesamt; bei abweichender
  Länge eines Zeitraums (Umstellung des Rhythmus) die Prozentangabe weglassen und den Grund nennen.
- **Gruppe**: `kosten`; Kachel „Betriebskosten je m² im Verlauf“.
- **Umgesetzt (auf `feat/auswertung-kosten-je-m2`), Abweichungen und Festlegungen**:
  - **Je Kostenart nicht aus `landlord.rows` allein**: Dort steht nur, was einen Vermieteranteil hat; eine voll
    umgelegte Position fehlte. Je Kostenart zählt deshalb die Summe der Anteile aller Mieter (`statements[].rows[]`) und
    des Vermieters (`landlord.rows[]`) derselben Abrechnung, abzüglich der Gegenbuchung der Überträge (`isCarry` aus
    shared/settlementTotals.ts, jetzt ausgeführt). Gegengeprüft an jedem Golden-Bestand (cost-per-area.test.ts) und im
    api-Test: Summe je Kostenart = `settlementTotals(s).totalCents`. Weicht ein Stand je davon ab, steht der Unterschied
    als Zeile „Ausgleich zur Abrechnung“; die Summe bleibt die der Abrechnung.
  - **Eingefroren** wird nur additiv, ohne neue Formatkennung: `areaBasisM2`, `statements[].rows[].category`,
    `landlord.rows[].category` und `landlord.rows[].shareCents` (FrozenExtract, `FROZEN_EXTRACT_PATHS`). Leser
    `frozenCostPerAreaOf` (server/src/costPerArea.ts) im Wächter frozen-leser; alte Stände lesen sich als `notFrozen`.
  - **Drei Teile**: Betriebskosten (€/m² nur hier), Heizung und Warmwasser (`Heizung und Warmwasser` und
    `CO₂-Erstattung`, ohne €/m²) und Nicht umlagefähig (`isNotAllocable`: dazu die Erhaltungsrücklage, ohne €/m²).
    Gesamtkosten = alle drei = Kachel der Abrechnung.
  - **Veränderung** nur zum unmittelbar davor gelisteten Zeitraum und nur bei gleicher Zahl an Monaten; lag dazwischen ein
    Zeitraum ohne Kosten, steht „Der Zeitraum davor hatte keine Kosten.“. Beträge je Kostenart und je Teil vergleichen den
    Betrag, die Summe der Betriebskosten den Wert je m² (mehr Fläche bei gleichen Kosten heißt 0 %).
  - **Route** `GET /api/cost-per-area?property=…[&format=csv]` (nur lesend). Ansicht: Seitenfenster aus der Kachel,
    Diagramm (Betriebskosten je m², nur Zeiträume mit Fläche), Tabelle je Zeitraum, Tabelle je Kostenart, Druck A4 quer
    (Fall `betriebskosten-je-m2` in scripts/print-width-views.mjs), CSV vom Server.
  - Nach der Durchsicht: Der „Ausgleich zur Abrechnung“ ist ein eigener Teil (nicht „Nicht umlagefähig“) mit Satz je
    Zeitraum in Fenster, Druck und CSV. Ein laufender Zeitraum heißt „läuft noch“ und wird nicht in Prozent verglichen.
    Positionen mit dem Schlüssel ihrer Heizperiode zählen im Zeitraum, in dem die Heizperiode endet (wie die Abrechnung).
    Rumpf, laufender Zeitraum und Wechsel zur getrennten Heizung stehen auch am Diagramm. Einheiten der Basis ohne
    Wohnfläche nennt der Zeitraum (`areaBasisMissingUnits`, additiv im Stand), weil der Betrag je m² sonst unbemerkt zu hoch
    ist. Im Druck zeigt die Tabelle je Kostenart die letzten sechs Zeiträume (zwölf Zeiträume im Druckbreitenlauf geprüft).

## #1107: Miete im Verlauf (umgesetzt auf `feat/auswertung-miete-verlauf`)

- **Quelle**: `GET /api/rent-history` (server/src/rentHistory.ts) je Objekt. Die Kaltmiete am Stichtag ist die Stufe der
  Staffel des Monats (`rateAtMonth`, shared/monthRate.ts), aus der `monthSoll` das Soll der Kaltmiete im Mietkonto für
  einen vollen Monat nimmt. Gleichheit für volle Monate (`rateAtMonth`): Jede Zelle gleicht dem Soll der Kaltmiete des
  Mietkontos im Januar des Jahres (heute: im laufenden Monat), centgenau, solange der Monat ganz vermietet ist; in einem
  Monat mit Ein- oder Auszug rechnet das Mietkonto anteilig nach Tagen, die Auswertung zeigt die Monatsmiete (Satz unter
  der Tabelle). Ein api-Test über einen Bestand mit Staffel, Index, § 558, Mieterwechsel, Leerstand und Zimmern, dessen
  Stichtage in volle Monate fallen, prüft jede Zelle und jede Lücke.
- **Stichtage**: der 1. Januar ab dem ersten Jahr mit einer Miete bis zum laufenden Jahr, dazu heute. Ein Tag ohne
  Mietverhältnis ist eine Lücke (`null`), nie 0, auch im Diagramm (`Chart` bricht die Linie ab) und in der CSV (keine Zeile).
- **Entschieden**: netto ohne Umsatzsteuer, Vorauszahlung, Pauschale und separaten Stellplatz; eine Inklusivmiete steht
  mit Vermerk da und zählt nicht im Abstand, ebenso Stellplatz in der Miete, eine Stufe 0 und garagenähnliche Einheiten
  (Durchsicht S2, C1, C6). Die Art der Einheit gilt je Stichtag (C2). Fläche `Unit.areaM2` wie die Übersicht der Mieterhöhungen; je m² abgerundet
  wie die Vergleichswohnungen. Nur Wohnraum (Gewerbe, Stellplatz, Lager fehlen mit Satz). Abstand getrennt für Wohnungen
  und Zimmer (Zimmer nur zu Zimmern wie bei den Vergleichswohnungen). Letzte Änderung aus dem Mietverhältnis von heute: die
  letzte Stufe bis zum laufenden Monat mit ihrer Art, die erste heißt Neuvermietung.
- **Archiviert** (Integrationsdurchsicht 0.28, C5): Die Auswertung endet am Tag des Archivierens (`archivedOn`, Übergang
  von Nutzen und Lasten). Die 1.-Januar-Spalten reichen bis zu seinem Jahr, die letzte Spalte ist dieser Tag statt „heute“
  (Kopf mit Datum, Satz unter der Tabelle), und die letzte Änderung gilt an ihm. Entschieden gegen Weglassen der Spalte:
  Der Stand beim Übergang ist die letzte Miete, die Ihnen zustand, und so ohne Lücke ablesbar.
- **Gruppe**: `miete`; Kachel „Miete im Verlauf“, ab einem Mietverhältnis.

## #1108: Leerstand und Mietausfall je Objekt und Jahr

- **Route** `GET /api/vacancy/:year?property=` (server/src/vacancy.ts), `format=csv` die Datei. Gruppe `belegung`, Kachel
  „Leerstand und Mietausfall“ ab einer Wohnung, Baustein `VacancyDrawer` (`vacancy` in `REPORT_VIEWS`).
- **Eine Regel mit der Belegung**: Der Stand am Tag (Mietverhältnis vor Nutzung, selbst genutzt ist kein Leerstand,
  Zimmer unter ihrer Wohnung, künftiges Mietverhältnis lässt bis zum Beginn frei) steht in shared/occupancy.ts; die
  Ansicht „Belegung“ liest ihn für heute, der Leerstand je Tag des Jahres. Gezählt ab Eigentumsübergang, bis vor dem
  Übergang beim Archivieren, im laufenden Jahr bis heute.
- **Schätzung (entschieden)**: zur zuletzt vereinbarten Kaltmiete, also der des Mietverhältnisses, das zuletzt vor dem
  freien Tag begann, in seinem letzten Monat; je Monat anteilig nach Tagen. Vor dem ersten Mietverhältnis keine
  Schätzung (ein künftiges ist nicht „zuletzt vereinbart“). Eine ganz freie Wohnung mit Zimmern schätzt einmal, mit
  ihrer eigenen Miete, sonst mit denen der Zimmer. Nie in einer Steuerzahl.
- **Zimmer und Wohnung** (Durchsicht M1/S1): Ein Zimmer ohne eigenes Mietverhältnis ist mit der Wohnung belegt, solange
  sie als Ganze vermietet oder selbst genutzt ist; das gilt auch in der Belegung. Eine Inklusivmiete schätzt mit ihrem
  Betrag und heißt so. **„ausgenommen“** (Durchsicht C5) bleibt ohne Vermerk: Die Nutzung sagt nur, dass die Einheit
  nicht an der Verteilung teilnimmt (shared/unitUsage.ts), nicht, dass sie nicht vermietet werden soll; eine Garage
  „ausgenommen“ kann vermietet sein. Ohne Mietverhältnis davor gibt es ohnehin keine Schätzung.
- **Rückstand laut Mietkonto des Jahres** (Stand heute, wie die Seite Mietkonto, nicht genau der 31.12.): das Mietkonto des Jahres (`rentLedgerOfStock`), je Mietverhältnis nach
  shared/rentArrears.ts, dieselbe Regel wie die Karte „Mietrückstände“ im Cockpit; api-leerstand.test.ts vergleicht
  centgenau mit `GET /api/rentledger/:year`.

## #1109: Ergebnisse der Abrechnungen über die Jahre (umgesetzt auf `feat/auswertung-ergebnis-verlauf`)

- **Quelle**: `GET /api/result-history` (server/src/resultHistory.ts). Je Zeitraum der Teil der Übersicht „Ergebnis je
  Mieter“ aus `overviewPartFor` (index.ts, aus der Route `/api/settlement-overview` herausgelöst, ohne die Teile, die an
  keinem Betrag hängen), gerechnet außerhalb der Schlange. Gleichheit: Jede Zelle und jede Summe gleicht der Übersicht des
  Zeitraums, centgenau; ein api-Test über drei Jahre (zwei abgeschlossen, Mieterwechsel, Pauschale, Heizung mit eigener
  Heizperiode und aufgeteilter Vorauszahlung) und über den Bestand aus 0.19.0 (Stände vor der Formatkennung).
- **Zeiträume** wie #1101: mit Kostenposition oder Abschluss, spätestens heute beginnend.
- **Abweichung** (Integrationsdurchsicht 0.28, C1): Ergäbe die heutige Rechnung für einen Abschluss andere Beträge, steht
  unter dem Zeitraum derselbe Satz wie in „Ergebnis je Mieter“ (`compareWithFrozen`, ohne Datenbank, auch ohne `io`).
- **Entschieden** (nach Durchsicht): Monatsrate abgeschlossen aus dem Brief („bisher“), sonst heutige Staffel mit Vermerk.
  Hinweis nur aus abgeschlossenen, lückenlos benachbarten Zeiträumen bis zum jüngsten abgeschlossenen des Mieters, ohne dort
  angekündigte Anpassung; Gewerbe, Stellplatz, Lager ohne Norm („nach Ihrem Vertrag“). Keine Kappung (30 Zeiträume rund 0,1 s). Kachel „Ergebnisse der Abrechnungen über die Jahre“ unter
  `abrechnung`, neben „Nachzahlungen und Guthaben aus Abrechnungen“ (offene Posten), die bleibt.

## #1110: Instandhaltung je Objekt (umgesetzt auf `feat/auswertung-instandhaltung`)

- **Quelle**: `GET /api/maintenance-history` (server/src/maintenanceHistory.ts) je Objekt. Je Kalenderjahr der Bericht der
  Steuer und daraus `costsByUnit` (wie `GET /api/costs-by-unit`), davon die Erhaltung. Gleichheit: Je Jahr gleicht die Summe
  und jede Einheit der Erhaltung in „Kosten je Wohnung“, und der Abgleich ergibt die Werbungskosten der Erhaltung der
  Seite Steuer centgenau; ein api-Test mit Eigennutzung und § 82b EStDV prüft beides.
- **Entschieden**: Abweichungen zur Steuer nur mit Grund (selbst genutzt, verbilligte Vermietung, in Folgejahre verteilt,
  aus Vorjahren); Umsatzsteuer und Rechnungs- statt Zahlungsjahr kommen nicht vor, beide lesen dieselben Zeilen. Arbeiten
  nur zur Aufschlüsselung, nie als Betrag; Prüfungen ohne Erhaltung fehlen. **Verwaltung** (Durchsicht S1): „Nicht
  umlagefähig“ hat kein verlässliches Merkmal für Verwaltung oder Zinsen (eine Kostenart, eine Gruppe der Anlage V, eine
  Arbeit ist freiwillig, Freitext wird nicht gedeutet); gezählt wird alles, so gesagt, und das Mittel ist eine Obergrenze.
  Mittel über die letzten fünf Kalenderjahre vor dem laufenden, ein Jahr mit Fehler übersprungen und genannt, Jahre nach
  der Archivierung zählen nicht. Je m² mit der heutigen Fläche (Einheiten haben kein Datum); eine Wohnung mit Zimmern ohne
  deren Fläche, denn die Kosten der Zimmer stehen in deren Zeilen. Ohne Empfehlung. Höchstens 30 Jahre.
- **Gruppe**: `kosten`; Kachel „Instandhaltung je Objekt“, ab einer Wohnung.
