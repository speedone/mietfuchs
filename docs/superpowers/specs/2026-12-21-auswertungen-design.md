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
