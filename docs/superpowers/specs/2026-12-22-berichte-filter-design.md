# Berichte: gemeinsame Filterleiste, alle Berichte über mehrere Objekte

Stand 22.12.2026, Zweig `feat/1144-berichte-filter` (setzt die Werkzeugzeile der Listen voraus, PR #1152). Entwurf zu
[#1144](https://github.com/speedone/mietfuchs/issues/1144), so geschnitten, dass #1145 (Berichte statt Links), #1146 (neue Berichte) und
#1147 (gespeicherte Ansichten) darauf aufbauen. Gelesen, nicht gemessen: Zahlen zur Leistung ohne Quelle sind Schätzungen und stehen als
solche da.

## Kurzfassung

- **Der Server antwortet je Objekt wie heute**; die Seite holt je gewähltem Objekt die vorhandene Route. Keine Sammelroute.
- **Filtern heißt weglassen**: je Bericht eine reine Funktion `narrow(antwort, passt)`, dieselbe Antwort mit weniger Zeilen und neu
  addierten Summen. Ohne Filter kommt sie unverändert zurück; das beweist „ohne Filter wie heute“ direkt.
- **Eine Gruppe ist ein Filter je Wert**, also eine vollständige kleine Antwort mit eigenen Summen je Spalte.
- **Verhältnisse werden nie addiert**, sondern aus addiertem Zähler und Nenner gebildet, sonst bleibt das Feld leer mit Grund.
- **Ein Filterzustand für alle Berichte**, je Sitzung. Kennt ein Bericht einen Filter nicht, steht die Marke grau da. **Vier PRs.**

## 1. Die elf Berichte

Routen in `server/src/index.ts`. Spalte „Zählt“: K = Kalenderjahr, A = Abrechnungszeitraum, S = Stichtag.

| Bericht (Route, Zeile) | Zählt | Zeilen der Antwort | Filter außer Objekt | Gruppen | Fehlt für mehrere Objekte | Druck / CSV heute | Aufwand |
|---|---|---|---|---|---|---|---|
| Kosten je Wohnung (`costs-by-unit`, 5307) | K, ein Jahr | Einheit und „Ganzes Haus“, darin Positionen | Nutzungsart, Größe, Kostenart, umlagefähig | Objekt, Kostenart | Zusammenlegen | nein / ja | mittel |
| Instandhaltung (`maintenance-history`, 5362) | K, alle Jahre | Einheit je Jahr, Positionen je Arbeit | Jahre, Nutzungsart, Größe, Kostenart | Objekt | Mittel und je m² neu bilden | ja / ja | groß |
| Betriebskosten je m² (`cost-per-area`, 5335) | A, alle | Zeitraum mal Kostenart, Fläche je Zeitraum | Jahre, Kostenart, umlagefähig | Objekt | Summe nur bei gleicher Länge | ja / ja | mittel |
| Ergebnis je Mieter (`settlement-overview`, 3416) | A, ein Jahr | Abrechnung je Mietverhältnis | Ergebnis, Stand, Nutzungsart, Größe | Objekt, Stand | kann `scope=all` | ja / ja | klein |
| Ergebnis aller Objekte (dieselbe) | A, ein Jahr | dieselben | dieselben | dieselben | wird mit dem vorigen **ein** Bericht | ja / ja | klein |
| Ergebnisse über die Jahre (`result-history`, 3473) | A, alle | Mietverhältnis je Zeitraum | Jahre, Ergebnis, Nutzungsart, Größe | Objekt | Summen je Abrechnungsjahr | ja / ja | groß |
| Miete im Verlauf (`rent-history`, 5500) | S, 1. Januar und heute | Wohnung je Stichtag | Jahre, Größe | Objekt | Abstand je Objekt lassen | ja / ja | klein |
| Belegung (`/api/units`, `/api/tenancies`; occupancy.ts) | S, heute | Einheit, darin Mieter | Nutzungsart, Größe, nur freie | Objekt, Stand | kann alle | nein / nein | klein |
| Müllmeldung (`waste-report`, 5471) | K, ein Jahr | Einheit mal zwölf Monate, je Eingang | keine | Objekt | Zusammenlegen | ja / ja | klein |
| Leerstand (`vacancy/:year`, 4964) | K, ein Jahr | Einheit; dazu Rückstand je Mietverhältnis | Nutzungsart, Größe | Objekt | Zusammenlegen | ja / ja | mittel |
| Überschuss (`tax/overview/years`, 5285) | K, alle | Objekt je Jahr | Jahre | keine (Jahre), Objekt | einzelne Objekte statt eins oder alle | ja / ja | klein |

- **Müllmeldung ohne Filter auf Einheiten**: Ein Blatt für die Gemeinde mit weggelassenen Wohnungen wäre eine falsche Meldung. „Gezählt
  am“ und „Selbst genutzte mitzählen“ sind keine Filter, sondern Angaben dieses Berichts und bleiben bei ihm. Der Überschuss hat keine,
  weil die Anlage V je Objekt gilt.
- **„Umlagefähig“** folgt der Kostenart (`isNotAllocable`), wie heute die Spalten „Betriebskosten“ und „Erhaltung“.
- **Nutzungsart und Größe** stehen nicht in den Antworten, sie nennen meist nur `unitId` oder `tenancyId`. Die Seite lädt je gewähltem
  Objekt `/api/units` und `/api/tenancies` dazu, wie die Belegung heute (`OccupancyReport.tsx`). Es gilt die Angabe von heute; das steht
  als Satz am Filter.
- **Aus zwei Kacheln wird eine**: „Ergebnis aller Objekte“ ist künftig „Ergebnis je Mieter“ mit Auswahl „Alle Objekte“. Die Kennung
  `tenantResultsAll` bleibt als Sprungziel (Knopf in `Abrechnung.tsx`, 1083) und öffnet genau das.

## 2. Architektur

### Wo gerechnet wird
```
Server, je Objekt wie heute          Client
  GET …?property=A  ──┐
  GET …?property=B  ──┼─► Antworten ─► narrow ─► je Gruppe narrow ─► Tabelle, Diagramm, Blatt, Datei
  GET …?property=C  ──┘                          └► combine (Summe über Objekte)
```

- **Keine zweite Rechnung.** Jeder Betrag stammt aus einer Antwort, die schon mit einem Test an Steuer, Abrechnung oder Mietkonto gebunden
  ist. Der Client lässt Zeilen weg und addiert Cent. Das Muster gibt es schon: `filterOverview` (`server/src/tenantOverview.ts`, 192)
  filtert die Übersicht genauso und bildet die Summen mit `sumsOf` neu.
- **Die Regel „bei mehreren Objekten 400, nie still alle“** (`.claude/rules/api.md`, `propertyOf`) bleibt unberührt.
- **Ein Fehler trifft ein Objekt**, nicht den Bericht (wie `Part.error` in `OccupancyReport.tsx`).
- **Filter wirken ohne Nachladen**; nur ein neues Objekt oder ein anderes Jahr lädt.

`settlement-overview?scope=all` und `tax/overview/years` antworten schon für alle. Sie bleiben ein Abruf, die Seite lässt die nicht
gewählten Objekte weg.

### Der Vertrag je Bericht (client, `reportSources.ts`)
```ts
type ReportScope = {
  counts: 'calendar' | 'period' | 'day'          // Satz unter der Leiste
  time: 'none' | 'year' | 'years'                // was der Bericht vom Zeitraum versteht
  dims: readonly DimensionId[]                   // welche Filter er kennt
  groupings: readonly GroupingId[]
}
const REPORT_SOURCES: Partial<Record<ReportViewId, ReportScope>>   // ein Eintrag schließt den Bericht an
```

Einengen, Summen, Blatt und Zeilen stehen als reine Funktionen in einem Modul je Bericht (`costsByUnitView.ts`, `occupancyView.ts`), nicht
im Vertrag: Die Antworten sind zu verschieden, ein gemeinsamer Typ hätte nur Umwandlungen gebracht (so gebaut in PR 1).

Eine Beschreibung je Bericht, kein Generator: Niemand stellt Spalten zusammen, und jede Tabelle am Bildschirm bleibt der Baustein von
heute. Nach `shared/` wandert nur, was beide Seiten brauchen: `filterOverview`, `sumsOf`, `addSplit` (die Route kennt `result=` weiter),
der Abstand der Mieten, `averageOf` der Instandhaltung und die CSV-Funktionen (Abschnitt 5).

### Zahlen, die sich nicht addieren lassen
| Zahl | Regel |
|---|---|
| Betrag je m² | addierte Cent durch addierte Fläche (`perM2Cents`). Über Objekte nur, wenn alle eine Fläche haben, gleich lange und keine laufenden Zeiträume; sonst leer mit Grund |
| Deckung in Prozent | `coverageOf` aus addierten Vorauszahlungen und Kosten |
| Veränderung zum Vorjahr | erst zusammenlegen, dann vergleichen (`changeOf`), **zuletzt** auf die gewählten Jahre kürzen. Sonst verlöre das erste gezeigte Jahr seinen Vergleich |
| Mittel der Instandhaltung | `averageOf` aus den addierten Jahren; über Objekte nur, wenn dieselben Jahre zählen, sonst nur je Objekt |
| Abstand der Mieten | niedrigste und höchste aus den gezeigten Wohnungen, nur je Objekt |
| Werbungskosten in der Instandhaltung | gibt es nur für das ganze Objekt; mit einem Filter auf Einheit oder Kostenart leer, mit Satz |
| Ausgleich zur Abrechnung (`balance`) | gehört zu keiner Kostenart; mit einem solchen Filter fehlt er, mit Satz |

Grundregel: **Eine Zahl, die sich aus dem Gezeigten nicht ergibt, bleibt leer und nennt den Grund.** Nie eine gekürzte Zahl unter einem
vollen Namen. Ebenso fallen Kosten des ganzen Hauses heraus, sobald nach Nutzungsart oder Größe gefiltert wird; der Bericht sagt dann:
„Ohne die Kosten des ganzen Hauses: 12.340,00 €.“

### Kalenderjahr und Abrechnungszeitraum
Ein Bericht hat genau eine Zählweise (`counts`), deshalb kann er beides nicht mischen. Bei „A“ gehört ein Zeitraum in das Jahr, in dem er
beginnt, wie heute in `settlement-overview` (`startYearOf`). Hat ein Objekt darin zwei Zeiträume (Rumpf), stehen beide da. Die Antworten
je Objekt behalten ihre eigenen Spalten: Mit mehreren Objekten hat jedes seine Tabelle mit seinen Zeiträumen, darüber steht eine Summe je
Abrechnungsjahr.

### Leistung bei 50 Objekten und 500 Wohnungen
- Steuer, Abrechnung und Mietkonto sind je Objekt gemerkt (`propertyMemo.ts`), bis zu 200 Ergebnisse je Ausschnitt eines Objekts
  (`stockMemo.ts`). Ein Schreiben an Haus A lässt Haus B stehen.
- Grundlast rund 3 bis 4 ms je Abruf (gemessen zu #1079, `docs/entwicklung/zeitraum-fristen.md`). 50 Objekte mit Wohnungen und
  Mietverhältnissen sind 150 Abrufe, geschätzt gut eine halbe Sekunde plus Rechnung beim ersten Mal. Die Übersicht des Cockpits macht es
  mit rund zehn Abrufen je Objekt ebenso. Zwischen den Abrufen kommen andere Anfragen dran.
- **Gemessen in Teil 3** (`perf-stock xl`: 50 Objekte, 500 Einheiten, 10 Jahre, 13.010 Positionen, ohne Abschlüsse, sechs Abrufe
  zugleich, Server frisch gestartet): `result-history` 11 s, `maintenance-history` 15 s, `tax/overview/years` (ein Abruf) 16 s; beim
  zweiten Mal 0,4, 0,4 und 0,2 s. Das liegt über den 5 s. Die Rechnung der Route zu merken hülfe aber nicht: 13 der 15 s sind
  `taxReport` (550 Jahre zu gut 25 ms), und der ist schon je Objekt gemerkt. Schneller wird der erste Aufruf nur mit einer
  schnelleren Steuerberechnung. Während `tax/overview/years` rechnet, wartet jede andere Anfrage (so schon vor #1144).
- **Gemessen in Teil 4** (derselbe Bestand): `cost-per-area` 11 s, beim zweiten Mal 0,3 s; `rent-history` 2 s, beim zweiten Mal ebenso
  (nicht gemerkt, je Objekt unter 0,7 s).
- Höchstens sechs Abrufe zugleich. Solange nicht alles da ist, steht „12 von 50 Objekten geladen“ statt einer Teilsumme, und Drucken und
  CSV sind gesperrt. Scheitert ein Objekt, nennt die Summe es: „ohne Hafenstraße 3 (nicht geladen)“.

### Verworfen
- **Sammelroute `?properties=A,B,C`**: neue Form für jede Route, ein Fehler reißt alles mit, eine lange Rechnung am Stück.
- **Filter im Server**: jeder Klick eine Anfrage, die Regeln der Listen ein zweites Mal.
- **Alles auf `TableSpec` umbauen**: Spalten je Jahr und zwei Tabellen je Bericht passen nicht hinein, und elf neu geschriebene Ansichten
  gefährden die Zahlen. Listenartige Berichte aus #1145 und #1146 dürfen `useTableView` für Sortierung und Suche nutzen.

## 3. Der Filterzustand

```ts
type ReportFilter = {
  v: 1
  properties: { kind: 'current' } | { kind: 'all' } | { kind: 'some'; ids: string[] }
  time: { kind: 'default' } | { kind: 'year'; year: number } | { kind: 'years'; from: number; to: number } | { kind: 'last'; years: 5 }
  filters: string[]                       // 'usage:flat', 'cost:Grundsteuer', 'alloc:no', 'result:credit', 'free:yes'
  ranges?: Record<string, RangeText>      // 'area'
  groups?: Partial<Record<ReportViewId, GroupingId>>
}
```

- **`filters` und `ranges` haben die Form von `FilterValue`** (`filterView.ts`), `FilterPanel` passt ohne Umbau. `FilterMark` bekommt eine
  wahlfreie Angabe `note` für die grauen Marken. Kennungen sind `Merkmal:Wert`, Name und Prüfung stehen einmal in `DIMENSIONS`.
- **Von/bis sind ganze Jahre.** Steuer und Mietkonto rechnen je Kalenderjahr, die Abrechnung je Zeitraum; halbe Jahre wären eine zweite
  Rechnung. `TableRange` bleibt deshalb ohne Datum, der Zeitraum ist ein eigenes Feld der Leiste.
- **`default` heißt: wie heute.** Kosten je Wohnung das Kalenderjahr der Seitenleiste, Ergebnis je Mieter deren Zeitraum, Müllmeldung das
  Vorjahr, Leerstand `vacancyStartYear`, die Verläufe alle Jahre. `last` zählt die letzten fünf Jahre samt laufendem.
- **Gruppen je Bericht**: „Kostenart“ sagt im Leerstand nichts. Vorgabe ist „Objekt“ bei mehreren Objekten, beim Überschuss keine (die
  Summe je Jahr, wie heute). Ist nicht nach Objekt gruppiert, steht das Objekt vor der Einheit: „Lindenweg 12 · EG links“.

### Merken
Je Sitzung in `sessionStorage` (`mietfuchs.berichte.filter`), wie der offene Bericht (`Berichte.tsx`), und so auch über das Neuaufstellen
der Seite bei neuem Objekt oder Zeitraum hinweg (`Fragment key` in `App.tsx`). Nicht dauerhaft wie bei den Listen: Ein Filter von letzter
Woche verändert Summen, die jemand abschreibt. Was dauern soll, wird eine gespeicherte Ansicht (#1147). Ein Sprung von außen („Belegung
ansehen“) setzt ihn zurück: Wer von einer Wohnung kommt, fragt nach diesem Objekt.

### Wechsel in einen Bericht, der einen Filter nicht kennt
- Die Marke bleibt, grau, mit Zusatz: „Kostenart: Grundsteuer (gilt hier nicht)“. Sie lässt sich weiter abwählen und gilt im nächsten
  Bericht wieder. Für Vorleser steht der Zusatz im Namen des Knopfs. Der Grund steht dabei: „gilt hier nicht: ohne Kosten“.
- „Filter (2)“ zählt nur wirksame Merkmale, nicht Objekte und Jahr (sie stehen als Felder daneben). Der Kopf von Blatt und Dateiname nennt nur wirksame.
- Kann ein Bericht nur ein Jahr, nimmt er das letzte des gewählten Zeitraums, und die Marke sagt es: „2021 bis 2025, hier nur 2025“.
- Auf den Kacheln stehen gesetzte Filter ebenfalls als Marken, damit niemand gefiltert in einen Bericht geht, ohne es zu sehen,
  mit den Berichten, in denen sie gelten (solange nicht alle angeschlossen sind).

### Verhältnis zur Seitenleiste
`current` und `default` folgen der Seitenleiste. Eine eigene Wahl im Bericht gilt nur für die Berichte und **ändert die Seitenleiste
nie**, sonst stünde danach die Kostenerfassung im falschen Haus. Führt ein Knopf in eine Arbeitsseite („Steuer 2024 ansehen“), wechselt
vorher `useSwitchTo`. Die Kontextzeile (`PageHeader`) nennt, was gilt: „Alle Objekte“ oder „3 Objekte“; aus `allProperties` wird dafür ein
Text. Der Wächter S18 (`uiRules.test.ts`) bekommt **eine** Ausnahme für die Leiste, die für `CostsByUnitReport.tsx` entfällt;
`pageContext.test.tsx` zieht mit.

### Welche Objekte „alle“ sind
Berichte über Vergangenes (Steuer, Abrechnung, Kosten, Leerstand) zählen archivierte Objekte mit, wie heute Überschuss und Ergebnis aller
Objekte; sonst fehlte ein verkauftes Haus in alten Jahren. Berichte über heute (Belegung) lassen sie weg, wie heute. In der Auswahl stehen
sie zuletzt mit „(archiviert)“. Die Auswahl erscheint ab zwei nicht archivierten Objekten (`needsMany`).

### Eignung für #1147
Der Zustand ist reines JSON mit Fassung. Eine gespeicherte Ansicht ist `{ id, name, report, filter }` in einer eigenen Tabelle und damit
im Backup. `current`, `default` und `last` bleiben relativ, „letzte 5 Jahre“ rollt also mit. Gelesen wird nachsichtig wie
`readStoredTable`: Unbekanntes und gelöschte Objekte fallen weg; bleibt keins, gilt `current`, mit Hinweis.

## 4. Oberfläche

Ein Baustein `ReportBar` unter dem Titel, gebaut wie `TableTools`: dieselben Klassen (`table-bar`, `filter-panel`, `table-chips`),
dieselben Teile (`FilterButton`, `FilterPanel`, `FilterMarks`), dieselbe Reihenfolge. Drucken und CSV ziehen aus dem Kopf des Berichts
nach rechts in die Zeile, damit sie überall am selben Platz stehen.

**1280 px**, vier Objekte, Filter gesetzt:
```
← Alle Berichte
Kosten je Wohnung
Was je Wohnung im Kalenderjahr bezahlt wurde, mit den Kosten aus eingetragenen Arbeiten.

Objekte            Kalenderjahr               Gruppieren nach
[Alle Objekte  ▾]  [2025  ▾]    [Filter (1) ▾] [Objekt ▾]               🖨 Drucken   Als CSV
(Betriebskosten ✕) (Ergebnis: Guthaben, gilt hier nicht ✕)   Alle zurücksetzen
Zählt nach Kalenderjahr: Jahr der Zahlung, wie in der Steuer.

  [ Diagramm ]
  Lindenweg 12
  Einheit          Betriebskosten   Erhaltung   davon aus Arbeiten      Summe
  …
  Summe Lindenweg 12    …
  Hafenstraße 3
  …
  Summe über 4 Objekte  …
```

**390 px**: Titel, dann Objekte und Zeitraum untereinander in voller Breite, darunter „Filter (1)“ und „Drucken“, „Als CSV“ in einer
Zeile. „Gruppieren nach“ steht wie bei den Listen (`TableTools`) in der Zeile. Marken brechen um, Tabellen sind `stacked` wie heute.

- Objekte: „{Name}“ (das gewählte), „Alle Objekte“, „Mehrere auswählen …“. Letzteres öffnet den Filterbereich bei der Liste der Objekte
  (ab zehn mit Suche, `ManyValues`).
- Zeitraum: Das Feld heißt nach der Zählweise „Kalenderjahr“ bzw. „Abrechnungsjahr“, Vorgabe „{Jahr} (Vorgabe)“
  bzw. „Alle Jahre“; wer das Jahr der Vorgabe wählt, setzt nichts; die Jahre einzeln, „Letzte 5 Jahre (mit 2026)“, „Von … bis …“ (zwei
  Jahresfelder daneben). Ein Bericht über ein Jahr bietet nur Jahre an.
- Zählweise: „Zählt nach Kalenderjahr: Jahr der Zahlung, wie in der Steuer.“ / „Zählt nach Abrechnungszeitraum; er gehört zu dem Jahr, in
  dem er beginnt.“ / „Stand heute, {Datum}.“
- Nichts übrig: „Zu dieser Auswahl gibt es keine Zahlen.“, dazu der Betrag des ganzen Hauses, wenn er deshalb fehlt. Zurück geht es über
  „Alle zurücksetzen“ bei den Marken, ein zweiter Knopf fehlt.
- Was ein Feld der Leiste schon zeigt (das eine Jahr, „Alle Objekte“), hat im Bericht keine Marke; auf den Kacheln und grau steht sie.
- „Kosten“ filtert nach den Spalten „Betriebskosten“ und „Erhaltung und Reparatur“: dieselbe Trennung, dieselben Wörter.
- Nach Kostenart gruppiert steht zuerst die Summe je Kostenart, danach die je Objekt (bei einem Objekt je Einheit), am Bildschirm wie auf
  dem Blatt.
- Am Handy nennt der angeheftete Kopf im Bericht dessen Umfang, nicht den der Seitenleiste.

**Mit einem Haus**: keine Auswahl „Objekte“, keine Gruppe „Objekt“; „Filter“ und „Gruppieren nach“ erst ab zehn Zeilen (`TOOLS_FROM`), bei
mehreren Objekten oder solange ein Merkmal wirkt (Jahr und graue Marken blenden nichts ein). Übrig bleiben Zeitraum, Drucken und CSV: die heutige Seite, nur stehen die Knöpfe eine
Zeile tiefer.

## 5. Druck, CSV, Diagramme

**Druck: ein Weg über `ListPrint`.** Heute hat jeder Bericht eigenes Blatt, eigenen Drucker und eigene Regeln in `tenant-overview.css`
(acht `print-…`-Klassen neben `print-list`). `PrintList` bekommt drei Angaben, alle wahlfrei: `columns` je Teil (jedes Objekt mit seinen
Jahren), `foot` je Gruppe (Summenzeile in Spalten) und `notes` (Sätze unter den Tabellen). Gedruckt wird quer wie die Listen; Hochformat
(`page`) kommt erst, wenn ein Bericht es braucht. Die aufklappbaren Positionen druckt „Kosten je Wohnung“ nicht. Im Kopf stehen Vermieter (wo heute), Objekte (bis fünf Namen, sonst „12 von 50 Objekten“), Zeitraum, Zählweise, wirksame Filter,
Gruppe und Druckdatum. Heutige Grenzen auf Papier (nur die letzten Jahre, mit Satz) bleiben.

**CSV: die vorhandenen Funktionen, im Client aufgerufen.** Die Köpfe der Dateien sind in `export-zusage.test.ts` gebunden und in
`docs/daten-backup.md` beschrieben; eine zweite Form aus `listCsv` wäre ein Bruch. Die reinen Funktionen (`costsByUnitCsv`, `vacancyCsv`,
…) ziehen nach `shared/` und nehmen eine Liste von Antworten. Die Routen mit `format=csv` rufen dieselbe Funktion und bleiben. Damit gilt:

- Ein Objekt ohne Filter ergibt die Datei von heute, Byte für Byte.
- Mehrere Objekte ergeben einen Kopf und alle Zeilen. Fehlt die Spalte `Objekt`, kommt sie **am Ende** dazu, nur dann (wie `Mieternummer`
  in der Übersicht). Summenzeilen bleiben je Objekt.
- Gruppen ändern die Datei nicht, außer „Kostenart“ bei den Kosten: Sie steht dann als letzte Spalte, eine Zeile je Einheit und Kostenart.
- Namen wie bei den Listen: Titel, Objekte, Jahr oder Tag. Gibt es nur ein Objekt, bleibt der bisherige Name.
- **Filter stehen nicht im Kopf der Datei**: Zeile 1 ist die Kopfzeile, so ist es zugesagt. Der Dateiname nennt Umfang und Jahr und endet
  mit `-gefiltert`, fehlt ein Objekt, mit `-unvollständig`; die Meldung nach dem Export nennt beides. Das weicht vom Wortlaut des Issues ab.
- Die Belegung bekommt eine neue Datei: `Objekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis`.

**Diagramme** entstehen aus denselben eingeengten Antworten (`costsChartOf`, `surplusChartOf`, …). Mehrere Objekte zeigen je Objekt eine
Säule. Über zwölf Säulen oder vier Reihen (`CHART_COLORS`) entfällt das Diagramm, die Tabelle trägt die Aussage. Gedruckt werden sie wie
bisher nicht.

## 6. Was darauf aufbaut

### #1145: Berichte statt Links
Jeder Eintrag bekommt einen `ReportSource`; „Bearbeiten“ führt in die Arbeitsseite. Die Rechnung gibt es je Objekt schon:

| Eintrag | Quelle | Zählt |
|---|---|---|
| Kosten im Überblick und zum Vorjahr | `periodCosts` (costPeriods.ts) wie `Uebersicht.tsx` | A |
| Mietrückstände | `rentledger/:year`, `ledgerArrears` (shared) wie im Cockpit | S |
| Zahlungen je Monat | `rentledger/:year` | K |
| Nachzahlungen und Guthaben | `settlement-claims` | S |
| Kautionen | `deposit-entries` wie `DepositOverview.tsx`, das schon alle Objekte lädt | S |
| Mieterhöhungen | `rent-increase-overview`, kann schon alle | S |

„Zahlen in den Arbeitsseiten“ schrumpft auf die Anlage V.

### #1146: neue Berichte
- **Mieteinnahmen** (K): `rentledger/:year` je Objekt und Jahr. Fünf Jahre mal 50 Objekte sind 250 Abrufe; tragbar, sonst eine Route
  `from`/`to` je Objekt. Es fehlt eine Angabe im Mietkonto: ob das Konto im Jahr geführt wird. Die Regel (`ledgerInUse`) steht nur in
  `calc.ts` (12455). Das Mietkonto muss sie als Feld mitgeben, der Client darf sie nicht nachbauen. Solche Monate sind `null` („nicht
  erfasst“), nie 0, zählen in keine Summe, und die Summe nennt ihre Zahl. #1119 setzt dieselbe Angabe je Objekt.
- **Offene Posten** (S): `settlement-claims`, `tenant-claims`, `ledgerArrears`. Raten sind kein eigener Posten, sondern ein Zustand der
  Forderung, sonst zählte sie doppelt; `rentArrearsOffsetCents` wird abgezogen, nicht addiert. Neue Gruppe „Mieter“.
- **Objektvergleich**: Kennzahlen aus `combine` der vorhandenen Berichte, je Spalte mit ihrer Zählweise im Kopf, ohne Summe über Spalten.
  Er hat als einziger mehrere Quellen und deshalb mehrere `path`.

### #1147
Gespeicherte Ansichten siehe Abschnitt 3. „Verbrauch je Wohnung“ ist ein weiterer `ReportSource` über `consumption/:period`.

## 7. Schritte

| PR | Inhalt | Warum so |
|---|---|---|
| 1 | `reportFilter.ts` (Zustand, Lesen, Marken), `useReportParts` (Laden je Objekt), `ReportBar`, Erweiterung von `PrintList`; angeschlossen: Belegung und Kosten je Wohnung | Beiden fehlt Druck; zusammen prüfen sie jede Regel: Stichtag und Jahr, mit und ohne Diagramm, „Ganzes Haus“ |
| 2 | Ergebnis je Mieter (aus zwei Kacheln eine), Leerstand, Müllmeldung | Berichte über ein Jahr |
| 3 | Überschuss, Instandhaltung | Kalenderjahre, Vergleich zum Vorjahr, Mittel; Messung |
| 4 | Betriebskosten je m², Ergebnisse über die Jahre, Miete im Verlauf; Reste (Wächter, Doku, Lexikon) | Zeiträume mit verschiedenen Spalten; Messung |

Jeder PR entfernt die Druckklassen und eigenen Felder seiner Berichte und ergänzt CHANGELOG, `docs/daten-backup.md` und
`scripts/print-width-views.mjs`. Bis PR 4 gilt der gemeinsame Zustand nur in angeschlossenen Berichten; ein Release liegt deshalb nicht
dazwischen. PR 1 beginnt nach dem Merge von #1152.

### Tests
Vor jedem Anschluss zuerst rot, je Bericht:
- **Ohne Filter wie heute**: `narrow(r, alles)` ist tief gleich `r`; die Datei gleicht Byte für Byte einer Fixture, die **vor** dem Umzug
  der CSV-Funktion entstand (die Route allein genügt nicht, sie ruft danach dieselbe Funktion).
- **Zerlegung** (zufällige Bestände): Für jedes Merkmal ergeben die Teile „passt“ und „passt nicht“ zusammen die Summen von `r`, auf den
  Cent.
- **Objekte**: `combine` über alle Objekte ist die Summe der einzelnen Antworten; beim Überschuss dazu gleich `totals` der Route, beim
  Ergebnis je Mieter gleich `sums` bei `scope=all`.
- **Verhältnisse**: je m² und Prozent aus Zähler und Nenner, ein Fall mit verschieden großen Objekten, in dem das Mittel der Werte falsch
  wäre; leer mit Grund bei fehlender Fläche, Rumpf und laufendem Zeitraum.
- **Zustand**: Unbekanntes, gelöschtes Objekt, grauer Filter wirkt nicht und kommt wieder, Sprung setzt zurück, Seitenleiste bleibt.
- **Seite**: ein Haus sieht weder „Objekte“ noch „Filter“; ein Objekt scheitert, die übrigen und der Satz stehen da.

Die Zerlegung läuft im Client über Antworten, die ein Servertest aus zufälligen Beständen als Fixture ablegt.

### Risiken
- **Summen aus der Antwort, die mehr zählen als ihre Zeilen** (`balance`, `tax`, `problems`, Zimmer unter ihrer Wohnung im Leerstand). Die
  Zerlegung findet sie; der Bericht nennt sie statt sie zu verteilen.
- **Erster Aufruf bei großen Beständen** (Abschnitt 2), gemessen in PR 3 und 4.
- **Umzug der CSV-Funktionen nach `shared/`**: `overviewCsv` hängt an Mieternummern und Umsatzsteuer. Der Byte-Vergleich sichert ihn.
- **Druckbreite**: Müllmeldung (14 Spalten) und Verläufe müssen durch `print-width-check`, auch in WebKit.
