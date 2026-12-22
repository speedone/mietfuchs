# Listen als Tabellen: Sortierung, Suche, Filter, gemerkte Ansicht

Stand 19.12.2026. Issue: [#1051](https://github.com/speedone/mietfuchs/issues/1051), Anlass
[#1041](https://github.com/speedone/mietfuchs/issues/1041) (Wohnungen nach Größe gruppieren und nach Kaltmiete je m²
sortieren, um Vergleichswohnungen zu wählen). Baut auf dem Gesamtkonzept der Oberfläche auf
([2026-10-18-oberflaeche-gesamtkonzept-design.md](2026-10-18-oberflaeche-gesamtkonzept-design.md)) und auf den Reitern aus
#991 ([2026-12-16-navigation-reiter-texte-design.md](2026-12-16-navigation-reiter-texte-design.md)).

## Anlass und Maßstab

Wer viele Objekte, Wohnungen und Mieter hat, liest heute lange Listen von oben nach unten und schreibt sich Zahlen
heraus. Gewünscht: Spalten sortieren, durchsuchen, filtern, die Einstellung je Seite gemerkt. **Wer ein Haus vermietet,
merkt nichts Störendes**: Kleine Listen bekommen keine Werkzeugzeile, nur die Spaltenköpfe lassen sich anklicken. Ehrlich
gesagt ändert sich eine Liste auch für ihn: Die Wohnungen zeigen künftig Mieter, Kaltmiete und je m² (siehe Abschnitt 1);
das ist gewollt, denn genau danach fragt #1041, und es darf die Tabelle bei 1.280 px nicht breiter als ihre Karte machen
(Browserblick mit sechs Wohnungen).

## Bestandsaufnahme (Stand main nach 0.26.0)

Alle Tabellen laufen über den Baustein [Table.tsx](../../../client/src/components/Table.tsx) (rollender Bereich, Wächter in
Table.test.ts); Datensätze tragen `stacked` (unter 640 px Karten, jede Zelle mit `data-label`, S23). Keine Tabelle
sortiert oder filtert heute selbst.

| Liste | Ort | Form heute | Sortierung heute | Suche/Filter heute |
| --- | --- | --- | --- | --- |
| Objekte | Cockpit „Alle Objekte“, Karte „Stand je Objekt“ (`propertyOverview.ts`); Stammdaten „Weitere Objekte“ | Tabelle `stacked` | nach Dringlichkeit (`sortByUrgency`), ruhige eingeklappt | keine |
| Wohnungen | Stammdaten › Wohnungen | Tabelle `stacked`: Name, Wohnfläche, MEA, Kostenverteilung | Reihenfolge des Servers, Zimmer unter ihrer Wohnung | keine |
| Belegung | Fenster „Belegung“ aus dem Reiter Wohnungen (`occupancy.ts`) | Tabelle je Objekt im Seitenfenster, 880 px | wie Wohnungen | Objekte (dieses/alle), Art, „Nur freie“ |
| Mietverhältnisse | Stammdaten › Mietverhältnisse | zwei Tabellen: laufende, frühere eingeklappt (`tenancyList.ts`) | laufende nach Wohnung, frühere neueste zuerst | keine |
| Kosten | Kosten › Positionen | Tabelle, gruppiert je Beleg mit Zwischensumme, Summe im Fuß | nach Beleg und Kostenart | keine |
| Zahlungen | Mietkonto › Zahlungen, Karte „Zahlungseingänge“ | Tabelle, je Zeile ein Entwurf (Art, Monat) | Datum | keine |
| Zähler | Zähler | Tabelle mit aufklappbaren Ablesungen je Zähler | Reihenfolge des Servers | keine |
| Belege | Eingang (Posteingang, Mehrfachauswahl #974), Unterlagen (Ordner, Nach Jahr, Nach Art, Nach Kostenart) | Karten und Tabellen | je Sicht | Suche und Sortierung je Sitzung (`mietfuchs.unterlagen`), Auswahl im Eingang (`inboxSelection.ts`) |
| Dokumente | Unterlagen je Ordner, Akte | Tabelle | Datum | Suche (`documentFilter.ts`: jedes Wort muss vorkommen, `searchText`) |

Was es schon gibt und wiederverwendet wird: `searchText`/`searchQuery` (klein, deutsch, tiefgestellte Ziffern),
`compareName` (Intl.Collator `de-DE`), `occupancyRows` (Stand, Mieter, Kaltmiete heute je Einheit), das Laden je Objekt
über `useLoad`/`LoadGate` ohne eigenen Endpunkt (Belegung, Kautionen, Cockpit „Alle Objekte“), `useSwitchTo` für den
Sprung in ein anderes Objekt.

## Entscheidung: eigene schlanke Umsetzung statt Bibliothek

Geprüft: TanStack Table (MIT, kopflos, React ab 18). Laut aktueller Doku (Context7, 19.12.) steht sie mitten im Wechsel
von v8 (`useReactTable`, `getSortedRowModel`) auf v9 (`useTable`, `tableFeatures`, Zeilenmodelle als Features): Wer jetzt
einsteigt, baut auf eine API, die sich gerade ändert, oder auf eine, die abgelöst wird.

Wir brauchen davon wenig: eine Sortierspalte, eine Textsuche, Filter als Chips, gemerkte Ansicht. Keine Spaltengruppen,
kein Umsortieren per Ziehen, kein Blättern, keine virtuellen Zeilen. Die Zeilen bleiben das Markup der Seiten (`data-label`,
Zellen mit Unterzeilen, Menüs, Entwürfe je Zeile); eine Bibliothek gäbe dafür nur die Reihenfolge zurück. Das passt zur
Grafik (`Chart.tsx`, eigenes SVG ohne Bibliothek) und hält die Abhängigkeiten klein.

**Also**: eine reine Regel ([tableView.ts](../../../client/src/tableView.ts)), ein Hook
([useTableView.ts](../../../client/src/useTableView.ts)) und zwei kleine Bausteine
([TableTools.tsx](../../../client/src/components/TableTools.tsx): Suche, Chips, Sortierung am Handy, Stand der Auswahl;
`SortHeader` als `<th>` mit Knopf). Die Seiten rendern ihre Zeilen weiter selbst.

## Die Regel (tableView.ts, rein)

```ts
type TableColumn<R> = { id: string; label: string; value: (r: R) => string | number | null }
type TableFilter<R> = { id: string; label: string; group: string; test: (r: R) => boolean }
type TableState = { sort: { column: string; dir: 'asc' | 'desc' } | null; query: string; filters: string[] }
applyTable(rows, { key, columns, filters, text }, state): { rows: R[]; shown: Set<string>; total: number; matching: number }
```

- **Sortierung**: Klick auf einen Spaltenkopf schaltet aufsteigend, absteigend, ursprünglich. „Ursprünglich“ ist die
  Reihenfolge der Seite (Zimmer unter der Wohnung, Kosten je Beleg); ohne den dritten Schritt käme man dorthin nur über
  „Zurücksetzen“. Zahlen numerisch, Text mit der deutschen Ordnung von `compareName` und zusätzlich `numeric: true`
  („Wohnung 2“ vor „Wohnung 10“; Collator in tableView.ts, `compareLabel`). **Leere Werte (`null`, „-“) stehen immer
  unten**, in beiden Richtungen; Gleichstand behält die ursprüngliche Reihenfolge (stabil).
- **Suche**: ein Feld, jedes Wort muss vorkommen (wie `filterDocuments`). Beide Seiten gehen durch `searchText` und
  zusätzlich ohne Akzente (`normalize('NFD')`, Zeichen der Klasse `\p{M}` weg, ß als ss, ae/oe/ue als a/o/u):
  „muller“ und „mueller“ finden „Müller“, „strasse“ findet „Straße“. Beträge stehen im Suchtext in deutscher und
  technischer Schreibweise („1.234,56“, „1234,56“, „1234.56“). Durchsucht wird ein Text je Zeile, den die Seite nennt (`text(r)`), einmal je Bestand
  berechnet (`useMemo`), nicht bei jedem Tastendruck. Die Eingabe läuft über `useDeferredValue`, damit das Feld bei 500
  Zeilen nicht hakt.
- **Filter-Chips**: Knöpfe mit `aria-pressed`, je Gruppe (`group`) mit Überschrift. Innerhalb einer Gruppe gilt „oder“,
  zwischen Gruppen „und“. Ein Chip nennt seine Zahl über allen Zeilen („Frei (3)“); Chips mit 0 Zeilen entfallen, eine
  Gruppe mit nur einem Chip auch (sie filterte nichts weg oder alles). **Ein gewählter Chip bleibt immer stehen**, auch mit
  0 Zeilen, sonst säße man in einem gemerkten Filter fest, den man nicht abwählen kann.
- **Zugehörige Zeilen**: Passt ein Zimmer, bleibt seine Wohnung als Kopf stehen (`parent`, wie `filterOccupancy`); sie
  zählt nicht als Treffer.
- **Festgehaltene Zeilen**: Eine eben aus ihrem Fenster gespeicherte Zeile bleibt zu sehen (`pin`), bis Suche oder Filter
  sich ändern. Sonst gäbe das Fenster den Fokus an ein ✎ in einer ausgeblendeten Zeile zurück (wie K3 in den Stammdaten).
- **Gemerkte Ansicht**: `localStorage` unter `mietfuchs.tabelle.<Seite>` als `{ v: 1, sort, filters, scope? }`, gelesen
  mit try/catch und gegen die Spalten und Chips der Seite geprüft (Unbekanntes fällt weg, ein Fehler ergibt die
  Voreinstellung). **Die Suche wird nicht gemerkt**: Wer morgen wiederkommt und eine halb leere Liste sieht, sucht den
  Fehler bei sich. Sie lebt, solange die Seite offen ist.
- **Ruhe bei kleinen Beständen**: Sortieren über die Spaltenköpfe immer. Suche und Chips erst ab **10 Zeilen**
  (`TOOLS_FROM`), oder wenn ein gemerkter Filter wirkt (sonst säße man in einem Filter fest, den man nicht sieht), oder
  wenn die Seite einen Umfang anbietet („Alle Objekte“). Wer ein Haus mit sechs Wohnungen hat, sieht also dieselbe
  Tabelle wie heute.

## Bedienung und Barrierefreiheit

- **Spaltenkopf**: `<th>` mit `<button type="button" class="th-sort">Wohnfläche<span aria-hidden="true">↑</span></button>`
  (Muster „Sortable Table“ der APG). `aria-sort="ascending|descending"` nur an der sortierten Spalte; die übrigen tragen
  keins. Der Name des Knopfs ist die Spaltenüberschrift; das Pfeilzeichen ist für Vorleser leer. Tastatur: Tab erreicht
  jeden Kopf, Enter und Leertaste schalten (natives Verhalten des Knopfs). Ein unsortierter Kopf zeigt dauerhaft einen
  blassen Doppelpfeil ↕ (deutlicher beim Überfahren und Fokus); nur beim Überfahren sähe man ihn am Tablet nie. CSS in
  der eigenen Schichtdatei [tables.css](../../../client/src/tables.css) (`components`, in der Liste der Wächter), nicht in
  index.css (S20).
- **Stand der Auswahl**: ein `role="status"`, **immer eingehängt** (leer, solange nichts eingrenzt), damit Vorleser die
  Änderung hören; der Text („12 von 40 Wohnungen“) kommt erst nach 400 ms ohne Eingabe, sonst sagte der Vorleser jeden
  Zwischenstand an. Daneben „Suche und Filter zurücksetzen“ (`btn small ghost`). Die Sortierung setzt der Knopf nicht
  zurück.
- **Nichts passt**: Derselbe Platz sagt dann `Keine Wohnung passt zu Suche und Filter.` statt der Zahl, der Knopf steht
  **einmal** daneben (ein Ort je Aktion). Die Tabelle bleibt eingehängt und ist nur ausgeblendet (`hidden` am Behälter),
  damit Entwürfe je Zeile nicht verloren gehen. Der Leerzustand ohne Daten bleibt der bisherige der Seite (S41).
- **Ausgeblendet, nicht ausgehängt**: Zeilen, die nicht passen, bekommen `hidden` (Attribut und Utility, denn `stacked`
  setzt `display: grid` an `tr`). So bleiben Entwürfe je Zeile (Zahlungen), aufgeklappte Ablesungen (Zähler) und Fokus
  erhalten; die Reihenfolge ändert React über die Schlüssel, Zustand wandert mit.
- **Sprünge**: Ein Sprung auf eine Zeile (`useFocusTarget`, `FocusTenancyRow`), die gerade ausgefiltert ist, nimmt Suche
  und Filter zurück (`reveal`), bevor er markiert und das Fenster öffnet. Die Sortierung bleibt.
- **Schmale Fenster (bis 640 px)**: Die Köpfe sind bei `stacked` nur weggeclippt; ihre Sortierknöpfe bekommen dort
  `visibility: hidden`, sonst landete der Fokus unsichtbar auf ihnen. Die Werkzeuge tragen stattdessen ein Feld
  „Sortieren nach“ (`select`, Optionen „Ursprüngliche Reihenfolge“ und je Spalte „… aufsteigend/absteigend“; der Wert ist
  immer eine Option, auch der gemerkte), sichtbar über dieselbe Media-Query wie `stacked` (`table-sort-narrow`, nicht
  `sm:hidden`, das bei genau 640 px beide verböte). **Entschieden**: Das Feld gehört zu den Werkzeugen und steht wie sie
  erst ab 10 Zeilen; wer am Handy sechs Wohnungen hat, sortiert nicht, sieht aber auch nichts Neues. Chips brechen um.
- **Druck**: Werkzeuge `no-print`. Gedruckt wird, was zu sehen ist, in dieser Reihenfolge; ist gefiltert oder gesucht,
  steht über der Tabelle im Druck „Gezeigt: 12 von 40 Wohnungen (Suche „…“, Filter: Frei)“ (`print-only`), damit das Papier
  nicht als vollständige Liste gilt. Die Knöpfe der Köpfe drucken als Text ohne Pfeil.
- **Einheitlichkeit**: Werkzeugzeile immer zwischen Kartenkopf und Tabelle, Reihenfolge Umfang, Suche, Chips, Stand.
  Beschriftung der Suche „Suchen“, Platzhalter nennt, worin („Wohnung, Mieter, Objekt …“).

## Seiten und Spalten

Reihenfolge der Umsetzung, jede Seite für sich vollständig. **PR 1** (`feat/tabellen`): Baustein, Wohnungen,
Mietverhältnisse. **PR 2** (`feat/tabellen-listen`, gestapelt): Kosten, Zahlungen, Zähler.

### 1. Stammdaten › Wohnungen: der Bestand über alle Objekte

Der Reiter „Wohnungen“ zeigt je Einheit, was #1041 braucht, ohne Fenster: Wer belegt sie, was zahlt er, wie viel je m².
Stand, Mieter und Kaltmiete kommen aus `occupancyRows` (keine zweite Regel; Kaltmiete heute wie im Fenster „Belegung“).

| Spalte | Wert zum Sortieren | Anmerkung |
| --- | --- | --- |
| Objekt | Name | nur unter „Alle Objekte“ |
| Wohnung | Name | Unterzeile wie heute (Zimmer, Notiz), das Geschoss nur, solange es keine Spalte Lage gibt; ein Zimmer nennt „Zimmer in …“, sobald sortiert ist |
| Lage | Geschoss | nur, wenn eine Einheit ein Geschoss trägt; dann nicht mehr in der Unterzeile |
| Wohnfläche | m² | |
| MEA | Anteil | wie heute nur bei ETW oder vorhandenen Anteilen |
| Mieter | Name des laufenden Mietverhältnisses | „-“ wenn frei |
| Kaltmiete | Cent heute | „-“ ohne laufendes Mietverhältnis oder ohne erfasste Miete |
| je m² | Kaltmiete / Fläche | zwei Nachkommastellen, „-“ ohne Miete oder Fläche |
| Stand | vermietet, über Zimmer, künftig, selbst genutzt, frei; dann Text | kurz ohne Mieter (der steht daneben): „vermietet seit …“, „frei seit …“, „vermietet ab …“ |
| Kostenverteilung | | Plaketten wie heute, nicht sortierbar |

Chips: **Stand** (Vermietet, dazu „über die Zimmer vermietet“; Frei; Selbst genutzt; „Frei“ ist der Leerstand, auch mit
künftigem Mietverhältnis, wie im Fenster „Belegung“), **Größe** in Klassen, wie sie Mietspiegel oft bilden (unter 40 m²,
40 bis unter 60 m², 60 bis unter 80 m², 80 bis unter 100 m², ab 100 m²; nur Klassen mit Einheiten). **Klassiert werden nur
Wohnungen** (Art Wohnung oder ohne Art) mit Fläche über 0 und keine Zimmer: Stellplätze, Lager und Zimmer gehörten sonst
zu „unter 40 m²“ und verfälschten den Vergleich. **Art** (Wohnung, Gewerbe, Stellplatz …, nur bei mehr als einer Art). So
geht #1041: Chip „60 bis unter 80 m²“, dann „je m²“ absteigend.

**Umfang** (ab zwei nicht archivierten Objekten, wie Belegung und Kautionen): Feld „Objekte“ mit „‹Objekt›“ und „Alle
Objekte“, gemerkt mit der Ansicht (anders als im Fenster „Belegung“, das man für einen Blick öffnet; wer zwanzig Häuser hat,
will den Reiter immer so). Die Zahl am Reiter bleibt die des gewählten Objekts, MEA steht, wenn ein geladenes Objekt
Anteile hat. Archivierte Objekte gehören nicht dazu, das gewählte immer. Unter „Alle Objekte“ lädt der Reiter `/api/units` und `/api/tenancies` je nicht
archiviertem Objekt parallel (`useLoad`/`LoadGate`, ein Objekt, das sich nicht laden lässt, steht mit seinem Satz über der
Tabelle, die übrigen bleiben). Zeilen des gewählten Objekts kommen aus dem Bestand der App wie heute, damit ein Speichern
sofort sichtbar ist. Die Zeile eines anderen Objekts trägt „✎ Bearbeiten“ mit der Unterzeile „wechselt zu „…““: Der Knopf
wechselt mit `useSwitchTo` (fragt bei offenem Formular), sagt den Wechsel als Mitteilung und öffnet die Wohnung über den
vorhandenen Sprung `{ kind: 'unit', id }`. Die Kontextzeile bleibt beim Objekt; die Überschrift der Karte heißt unter
„Alle Objekte“ „Wohnungen aller Objekte“.

Suche über Objekt, Wohnung, Geschoss, Notiz, Art, Mieter (laufend und künftig).

### 2. Stammdaten › Mietverhältnisse

Eine Werkzeugzeile für beide Tabellen (laufende, frühere). Sortierbar: Mieter, Wohnung, Personen (heute), Zeitraum (Einzug),
Kaltmiete (heute), Vorauszahlung (Summe heute). Suche über Mieter, Mieternummer, Wohnung, E-Mail, Telefon. Chips: keine im
ersten Schritt (laufend/früher trennt schon die Gliederung). Passt ein früheres Mietverhältnis zur Suche, klappt
„Frühere Mietverhältnisse“ **einmal je neuer Suche** auf (ein Zuklappen von Hand bleibt, bis sich die Suche ändert) und nennt
„(2 von 9)“. Passt kein laufendes, steht dort „Kein laufendes Mietverhältnis passt zur Suche.“. Nachschlagen von Wohnung
und Kautionsbuchungen je Zeile über eine Map statt `find`/`filter` (500 Zeilen).

### 3. Kosten › Positionen (PR 2)

Sortierbar: Kostenart, Beschreibung, Umlageschlüssel, Betrag. Ursprünglich: gruppiert je Beleg mit Zwischensumme wie heute.
Sortiert oder gefiltert: flach, Kopf- und Zwischensummenzeilen entfallen, „📎 Beleg“ steht dann in der Zeile. Chips:
**Umlage** (umlagefähig, nicht umlagefähig), **Beleg** (mit, ohne). Suche über Kostenart, Beschreibung, Rechnungssteller,
Notiz, Betrag. Fuß: „Summe“ bleibt die Summe aller Positionen (sie ist die Zahl der Abrechnung); ist gefiltert, steht
darüber „Summe der gezeigten (n)“ mit derselben Ausnahme der laufenden Heizperiode und deren Beschriftung.

### 4. Mietkonto › Zahlungseingänge (PR 2)

Sortierbar: Datum, Mietverhältnis, Art, Betrag. Chips: **Art** (aus `PAYMENT_KIND_OPTIONS`, nur vorhandene). Suche über
Mietverhältnis, Notiz, Betrag, Monat. Zeilen ausgeblendet statt ausgehängt (Entwurf je Zeile); eine Zeile mit offenem
Entwurf bleibt sichtbar (`pin`), Filter und Sortierung gelten dem gespeicherten Wert. Der Sprung von einem bezahlten Monat
zur Zahlung (#1004) deckt auf.

### 5. Zähler (PR 2)

Sortierbar: Zähler, Zuordnung, Sparte, Verbrauch. Chips: **Sparte** (nur vorhandene). Suche über Name, Zählernummer,
Zuordnung. Die aufgeklappten Ablesungen gehören zu ihrem Zähler und werden mit ihm ausgeblendet. Verbrauch sortiert nur
sinnvoll innerhalb einer Sparte (m³, kWh, Einheiten); der Kopf sortiert deshalb nach Sparte, dann Verbrauch.

### Nicht in diesem Schritt

- **Belege und Dokumente**: Eingang und Unterlagen haben eigene Sichten mit Suche, Sortierung und Mehrfachauswahl
  (#974); eine zweite Werkzeugzeile darüber wäre doppelt. Sie bekommen den Baustein, wenn ihr Aufbau neu besprochen wird.
- **Mehrfachauswahl in Tabellen** (#1012): eigener Schritt; der Hook liefert die gezeigten Zeilen, eine Auswahl „alle
  gezeigten“ setzt darauf auf.
- **Objekte**: Die Übersicht sortiert nach Dringlichkeit, das ist ihre Aussage; ab vielen Objekten kann sie den Baustein
  später bekommen.
- Das Fenster „Belegung“ bleibt (Mieterverlauf je Einheit, Müllmeldung daneben); die Tabelle der Wohnungen nimmt
  dieselbe Regel.

## Leistung (500 Wohnungen in 50 Objekten)

- Laden: 100 Abrufe parallel; der Server merkt die Eingrenzung je Bestand und Objekt (#651), die Belegung rechnet je Objekt
  `occupancyRows` (Einheiten mal Mietverhältnisse des Objekts, klein).
- Je Bestand einmal: Suchtext, Sortierwerte (`useMemo` über Zeilen und Spalten). Je Eingabe: ein Durchlauf über die
  Suchtexte, je Sortierwechsel ein `sort` über vorberechnete Werte. Die Suche läuft über `useDeferredValue`.
- Gerendert werden wie heute alle Zeilen; ein Test misst `applyTable` über 5.000 Zeilen unter 50 ms.

## Tests

- tableView.test.ts: Sortierung (Zahlen, Text deutsch und numerisch, leere unten in beiden Richtungen, stabil, drei
  Schritte), Suche (Wörter, Umlaute, ß, tiefgestellte Ziffern), Chips (oder in der Gruppe, und zwischen Gruppen, Zahlen,
  Gruppen mit einem Chip entfallen), gespeicherte Ansicht (Unbekanntes fällt weg, kaputtes JSON), Schwelle der Werkzeuge,
  Laufzeit.
- TableTools.test.tsx (jsdom): `aria-sort` und Knopf im Kopf, Enter schaltet, Chips mit `aria-pressed`, Stand als
  `status`, Zurücksetzen, Sortierfeld zeigt den gemerkten Wert, Werkzeuge unter 10 Zeilen nicht da, gemerkter Filter holt
  sie zurück.
- Seiten: Stammdaten (Spalten, je m², Sortierung nach je m², Chip Größe, „Alle Objekte“ lädt je Objekt und wechselt beim
  Bearbeiten, Sprung in eine ausgefilterte Zeile), Kosten, Mietkonto, Zähler je eigene Datei.
- Wächter: Tabellen mit Werkzeugen nur über den Baustein (kein `aria-sort` außerhalb von TableTools.tsx).

## Gegenprüfung (19.12., frischer Kontext) und was daraus wurde

Muss-Befunde, alle eingearbeitet: (1) Maßstab ehrlich gefasst, Lage nur mit Geschoss, Stand ohne Mietername, Breite bei
1.280 px im Browserblick; (2) bei „nichts passt“ bleibt die Tabelle eingehängt; (3) der Knopf zum Zurücksetzen steht nur
einmal; (4) Statusregion immer eingehängt, Text nach 400 ms Ruhe; (5) Sortierknöpfe im gestapelten Kopf ohne Fokus;
(6) Sortierfeld über dieselbe Media-Query wie `stacked`; (7) CSS in tables.css; (8) `pin` hält die eben gespeicherte
Zeile; (9) Größenklassen nur für Wohnungen mit Fläche, ohne Zimmer.

Soll übernommen: Zimmer halten ihre Wohnung (`parent`), „über die Zimmer“ zählt als vermietet, gewählte Chips bleiben
stehen, `reveal` bei Sprüngen auf jeder Seite, offene Entwürfe bleiben sichtbar, Summe der gezeigten mit Heizperiode,
Beträge in drei Schreibweisen, Umfang gemerkt (begründet), Geschoss nicht doppelt, Sortierfeld erst ab 10 Zeilen,
Frühere klappen einmal je Suche auf, Map statt `find`, localStorage zwischen Tests geräumt. Kann übernommen: Doppelpfeil
dauerhaft blass, ae/oe/ue, Verbrauch nach Sparte. Nicht übernommen: „je m²“ bei brutto erfassten Staffeln kennzeichnen
(selten, das Fenster der Umstellung nennt es); die Belegung bleibt als Mieterverlauf je Einheit.

## Durchsicht vor dem PR (19.12.) und was daraus wurde

Durchsicht mit frischem Kontext über `origin/main..feat/tabellen` (Laien, Einheitlichkeit, Barrierefreiheit, Korrektheit,
500 Einheiten). Jeder Befund mit einem vorher roten Test:

- **M1** Festgehaltene Zeile verschwand, wenn sonst nichts passte (`noMatch` zählte nur Treffer): `noMatch` hängt jetzt an
  den gezeigten Zeilen; Sprünge („Hier beheben →“, aus der Objektkarte) nehmen Suche und Filter zurück (`reveal`).
- **S1** Gemerkte Sortierung nach „Objekt“/„Lage“ ging beim Neuladen verloren, weil die Spalte erst nach dem Laden
  erscheint: Gemerkt wird der Zustand, wie gewählt (`readStoredTable`); was davon gilt, rechnet `effectiveTable` je Render.
- **S2** Leerzustand eines leeren Objekts fehlte unter „Alle Objekte“: steht jetzt über der Tabelle.
- **S3** Eigenes Laden statt `useLoad`: jetzt `useLoad` mit „Erneut versuchen“ je Objekt, verzögerter Ladesatz in einer
  stets eingehängten Statusregion, frisch beim Zurückkommen in den Reiter (`useTabRevisit`).
- **S4** Inklusiv- und Warmmieten standen je m² zwischen Nettokaltmieten: gekennzeichnet „inkl. Nebenkosten“ (auch
  suchbar), ohne Wert je m², sortieren also unten. Damit ist der im Entwurf verworfene Punkt doch umgesetzt.
- **S5** Ein Tastendruck in der Suche der Mietverhältnisse renderte alle Wohnungszeilen zweimal: Ergebnis hängt nur an
  Sortierung, Filter und nachlaufender Suche; der Zeilenbaum der Wohnungen ist gemerkt.
- **K1** „Sortieren nach“ nennt die Spalten wie ihre Köpfe; **K2** der Satz „… passt zu Suche und Filter.“ steht sofort,
  nur die Ansage wartet; **K4** „800 €“ findet 800,00 €.

Offen gelassen: K3 (leere Zellen statt „-“; die bestehenden Tests verlangen leere Zellen, „-“ steht nur für fehlende
MEA), K5 (Stellplätze unter je m²: der Chip „Art“ grenzt ein), K6 (zweiter Schlüssel bei „Stand“), K7 (Kaltmiete im
Einzugsmonat zwischen Belegung und Mietverhältnis; eigene Prüfung mit der Regel aus occupancy.ts nötig). Die Zeilen der
Mietverhältnisse rendern je Tastendruck weiter mit (Stammdaten hält ihren Zustand); nicht im Browser mit 500 Mietverhältnissen gemessen.

## Schritt 2 (Zweig `feat/tabellen-listen`, 19.12.)

Umgesetzt wie in den Abschnitten 3 bis 5, mit diesen Festlegungen:

- **Zweiter Schlüssel** (`then` an der Spalte): bei Gleichstand in derselben Richtung, leere unten in ihrer Gruppe.
  Zähler: „Sparte“ nach der Reihenfolge der Auswahl (Kaltwasser, Warmwasser, Strom …), dann Name; „Verbrauch“ nach
  Sparte, dann Verbrauch. Wohnungen: „Stand“, dann Name (K6).
- **Kosten**: ursprüngliche Reihenfolge ist die der Gruppen je Beleg. Sortiert oder eingegrenzt flach; der Beleg steht
  dann unter der Beschreibung. Die Summe bleibt die aller Positionen, eingegrenzt kommt „Summe der gezeigten (n)“ dazu.
- **Zahlungen**: Eine Zeile mit offenem Entwurf meldet sich (`onDirty`) und bleibt über `keep` zu sehen, auch über eine
  neue Suche hinweg (anders als `pin`, das eine neue Suche löst).
- **Zähler**: Hinweis- und Ablesungszeilen werden mit ihrem Zähler ausgeblendet.
- Sprünge auf allen drei Seiten nehmen Suche und Filter zurück (`reveal`) und halten die Zeile fest.

**K7 (Kaltmiete im Einzugsmonat)**: Die Belegung lässt eine erste Stufe ab dem Folgemonat schon im Einzugsmonat gelten
(`rentIn`, occupancy.ts). Die Sortierung der Mietverhältnisse verglich die Stufe `JJJJ-MM` mit dem Tag und fand keine:
Die Zeile zeigte „650,00 € ab 04/2026“, sortierte aber als leer ganz unten. Kein falscher Betrag in Anzeige oder
Abrechnung, aber eine falsche Reihenfolge; behoben über die geteilte Regel.

**K3 (leere Zellen statt „-“)**: bleibt. „-“ steht in der Tabelle für eine fehlende Angabe (MEA), eine freie Wohnung
hat dagegen keinen Mieter; die Spalte „Stand“ sagt „frei“.

**Belege und Dokumente**: nicht umgestellt. Eingang und Unterlagen haben schon Suche (`documentFilter.ts`, jedes Wort
muss vorkommen), Sortierung je Sicht (`mietfuchs.unterlagen`) und die Mehrfachauswahl (#974, `inboxSelection.ts`); die
Werkzeugzeile darüber wäre eine zweite Suche. Der Schritt dorthin ist, deren Suche und Sortierung auf `tableView.ts` zu
stellen (eine Regel fürs Falten und Sortieren), zusammen mit der Mehrfachauswahl in Tabellen (#1012).

### Integrationsdurchsicht (#1053/#1054)

- **S1** Ein Sprung auf eine ausgefilterte Wohnung fokussierte das ✎, bevor die Zeile wieder zu sehen war; das Fenster
  merkte sich body als Auslöser. Die Karte fokussiert jetzt in einem Layout-Effekt, sobald die Zeile gezeigt ist, und
  meldet es; erst dann öffnet die Seite das Fenster (wie `FocusTenancyRow`).
- **S2** Festgehaltene Zeilen fehlten in „n von m“ und im Druckvermerk: gezählt wird `visible` (Treffer und
  festgehaltene Zeilen, ohne die Wohnung, die nur als Rahmen ihrer Zimmer steht).
- **S3** Neu Angelegtes verschwand unter Suche oder Filter und lud zur zweiten Eingabe ein: Die Seiten halten die
  Kennung aus der Antwort des Servers fest; fehlt sie, nehmen sie Suche und Filter zurück.
- Inklusiv- und Warmmieten sortieren auch in „Kaltmiete heute“ ans Ende. Laufen zwei Mietverhältnisse zugleich, zählt
  die Wohnung ihre Summe (Kaltmiete und je m²), darunter die Mieten einzeln.

## Schritt 3 (Zweig `feat/tabellen-belege-dokumente`, 20.12.): Belege und Dokumente

Der Grund, warum Schritt 2 sie ausließ, war die zweite Suche: Eingang und Unterlagen hatten schon eine eigene. Gelöst,
indem deren eigene Regeln entfallen, statt eine Werkzeugzeile danebenzustellen:

- **Unterlagen**: Das Feld „Sortieren“ (`SORT_OPTIONS`, `sortEntries`) entfällt; Ordner, „Nach Jahr“, „Nach Art“ und die
  Treffer der Suche (vorher eine Liste, jetzt dieselbe Tabelle wie die Sichten) sortieren über `SortHeader` und filtern
  ab zehn Einträgen nach Art, gemerkt je Liste. Die Suche bleibt **eine**, oben links über alle Ordner, denn sie ist
  zugleich der Weg in den Ordner und findet Mietverhältnisse (#902); `TableTools` bekommt dafür `search={false}` (keine
  Suche, Knopf „Filter zurücksetzen“, Gruppe statt `search`). Gesucht wird mit `searchWords`/`foldSearch` wie in den
  Tabellen; Beträge auch in technischer Schreibweise. Das tote documentFilter.ts entfällt.
- **Eingang, „Ohne Position“**: Karten statt Tabelle, also ohne Köpfe; „Sortieren nach“ steht dort bei jeder Breite
  (`sortAlways`). Suche über Name, Rechnungssteller, Rechnungsdatum, Tag der Ablage; Chips nach Dateiart (PDF, Bild,
  E-Rechnung). Die Mehrfachauswahl (#974) gilt den gezeigten Belegen, wie auf der Seite Kosten; „Ältere anzeigen“ blättert
  in ihnen. Ein Beleg mit ungespeichertem Objekt oder Jahr bleibt zu sehen (`keep`).
- **„Nach Kostenart“** bleibt nach Registern gegliedert (keine Liste, die eine Tabelle wäre); ihre Suche faltet wie die
  Tabellen (`matchesQuery`, jedes Wort muss vorkommen) und heißt wie dort „Suchen“ mit „Sucht in: …“.
- Nebenbei: „n von m“ im Dativ (`TableNoun.of`: „von 12 Belegen“, „von 11 Mietverhältnissen“).

### Durchsicht vor dem PR (20.12.) und was daraus wurde

Frischer Kontext über Einheitlichkeit, Tastatur und Vorleser, verlorene Funktionen. Kein Muss-Befund; behoben, je mit
vorher rotem Test:

- **S1** Am Handy ließen sich Unterlagen unter zehn Einträgen nicht mehr sortieren (Köpfe versteckt, „Sortieren nach“ erst ab
  zehn): `sortFew` zeigt das Feld dort immer.
- **S2** „Beleg zeigen“ an einem aus der Liste genommenen Eintrag fand die Karte nicht, wenn sie unter einer gemerkten
  Sortierung hinter „Ältere anzeigen“ stand: jetzt derselbe Weg wie ein Sprung (zurücknehmen, blättern, fokussieren).
- **S3** „Nach Jahr“: Blendete ein Chip alle Dauerunterlagen aus, stand ihre Überschrift über nichts; jetzt mit Satz.
- **K4** „von 11 Zählern“ (Dativ auch bei den Zählern). **K5** Sortiert heißt der Knopf „Weitere anzeigen“. **K7** Pfad,
  Treffer und Gruppen gemerkt, damit die Tabellen nicht bei jedem Zeichnen neu rechnen. Spalte „Tag der Ablage“ wie im Hinweis.

Nicht übernommen: K6 (Karten, die Suche oder Filter ausblenden, werden ausgehängt; der einzige Entwurf einer Karte, Objekt
und Jahr, hält sie über `keep` sichtbar), K8 (die frühere Sortierung lebte nur je Sitzung und fällt auf „neueste zuerst“
zurück, die Voreinstellung von damals), K9 (die Treffer haben denselben Aufbau wie die Sichten, Platz als Knopf in den Ordner).


## Schritt 4 (Zweig `feat/listen-werkzeuge`, 22.12.): Gruppieren, von … bis, drucken, CSV

Grundsatz: Jede Liste wird gleich bedient, und was man sieht, kann man mitnehmen. Alles steht in der Beschreibung der Liste
(`TableSpec`), die Seite zeichnet nur (#1139, #1140).

- **Gruppen** (`groupings`, `sums`): Voreinstellung keine, gemerkt wie die übrige Ansicht (Fassung 1 bleibt, fehlende Felder
  heißen „nichts gewählt“). Sortiert wird innerhalb der Gruppen. Alles bleibt in **einem** `tbody` unter denselben
  Schlüsseln (`groupedRows`), sonst gingen beim Gruppieren Entwürfe in den Zeilen verloren; der Kopf ist `th scope="colgroup"`.
  Kosten: Die Gruppen je Beleg bleiben ohne Sortierung, Filter und Gruppe wie bisher.
- **Summen sagen, was fehlt**: Ein Zimmer zählt nicht noch einmal zur Fläche seiner Wohnung, eine Inklusivmiete nicht zur
  Kaltmiete, die laufende Heizperiode nicht zu den Kosten, ein beendetes Mietverhältnis nicht zur Miete von heute. Zähler
  haben keine Summe (Hauptzähler, verschiedene Einheiten).
- **Eine Zeile, auf jeder Breite dieselbe**: Umfang, Suchen, „Filter (2)“, „Gruppieren nach“, rechts Drucken und CSV. Offen
  liegende Chips füllten am Desktop fast den halben Schirm; sie stehen jetzt im Bereich hinter „Filter“, zu Beginn zu. Was
  gesetzt ist, steht als Marke darunter, sonst wäre ein gemerkter Filter unsichtbar. Am Handy kommt „Sortieren nach“ in den Bereich.
- **Filterbereich und Marken** (`FilterTools.tsx`, `filterView.ts`) hängen nicht an `useTableView`: Zustand hinein, Änderung
  heraus. Die Berichte (#1144) nutzen sie mit gemeinsamem Zustand.
- **Von … bis** (`ranges`): leere Grenze offen, Unbekanntes fällt heraus, Vertauschtes und Unlesbares filtert nicht; der Fehler
  steht nach einer Pause oder beim Verlassen am Feld. Zimmerzahlen und Objekte kommen aus dem Bestand; mehr als neun Werte
  stehen als Liste mit Suche und Mehrfachauswahl statt als Chips.
- **Drucken und CSV** im Client aus den Spalten (listExport.ts): `format` für Zahl, Fläche, Geld und Datum, `show`, wenn der Text
  nicht der Sortierwert ist, `in` für Spalten nur auf Papier oder in der Datei. Papier lässt leere Spalten weg, die Datei
  nicht. Ein Blatt für alle: ListPrint.tsx aus #1125, erweitert um Teile, Gruppen und Summe. Knöpfe blass rechts in der
  Zeile, auch unter zehn Zeilen; ohne die Angabe `list` gibt es sie nicht.

**Eine weitere Liste anschließen**: in ihrer Beschreibung `format` an den Spalten, dazu `groupings`, `sums` und `ranges`, soweit
sinnvoll; an `TableTools` die Angabe `list={{ title }}`; im `tbody` `groupedRows(view, Spaltenzahl, zeile)`.

## Schritt 5 (Zweig `feat/listen-alle`, 22.12.): die übrigen Listen

Angeschlossen: Meldungen, „Erledigt & Schäden“, Ausstattung, Prüfungen und eigene Termine, Mietkonto je Mieter, „Sonstige
Forderungen“, Nachzahlungen und Guthaben, Kautionen, erledigte Umsätze, Eingang, Unterlagen (Ordner, Jahr, Art, Treffer).

- **Karten bleiben Karten**: `groupedCards` setzt die Überschriften der Gruppen dazwischen. Suche und Filter blenden Karten aus.
- **Eine Werkzeugzeile über mehreren Tabellen** (Kautionen je Objekt, Geräte je Ort, Prüfungen je Dringlichkeit): Eine Ansicht
  über alle Zeilen, die Seite zeichnet ihren Teil, das Blatt bekommt `sections`. Eine Spalte, die nur die Überschrift ihres
  Teils wiederholt, fällt auf dem Papier weg.
- **Jeder Vermerk der Zeile steht in der Spalte „Hinweis“**, sonst sagt das Blatt weniger als der Bildschirm.
- **Mietkonto**: Ist kein Monat erfasst, bleiben gezahlt, Rückstand und Stand leer („nicht erfasst“), nie 0; die Summe nennt,
  bei wie vielen etwas fehlt. Ausgezogene mit offenem Saldo zählen mit, damit die Summe die der Kachel „Rückstand“ ist.
- **Was in keiner Zeile steckt, nennt `leftOut` mit Zahl und Betrag** (nicht zugeordnete Zahlungen, Offenes ohne Mietkonto im
  Jahr, Zugeklapptes, nicht Geladenes). Sätze, die in jeder Zeile gleich sind, stehen einmal darunter (`parts`), Erläuterungen
  zu den gezeigten Zeilen ebenso (`footnotes`); gleiche Zeilen fasst `merge` nur auf dem Blatt zusammen.
- **Neu Angelegtes bleibt zu sehen** (`usePinned`), ein Sprung nimmt Suche und Filter zurück und hält die Zeile fest (`show`).
- **Ohne Zeilen grenzt nichts ein**: Ein gemerkter Filter ließe sonst eine Seite leer, die gerade nichts zu filtern hat.
- **Suche**: Eine bloße Zahl trifft kein Datum (`withoutDates` in shared/search.ts), nur Strg K sucht wie bisher.
- **Wächter** listGuard.test.ts: Jede Tabelle und Kartenliste hat die Werkzeugzeile oder steht dort mit Zahl und Grund.

Offen: die Berichte (#1144).
