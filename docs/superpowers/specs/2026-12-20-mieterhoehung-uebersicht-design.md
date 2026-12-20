# Übersicht Mieterhöhungen (#1067)

Aus #1041: Vor einer Runde Mieterhöhungen braucht, wer viele Wohnungen vermietet, einen Überblick über alle laufenden
Mietverhältnisse: Kaltmiete und je m², frühester Termin, Kappungsgrenze, möglicher Mehrbetrag. Grundlage für #1044
(Gruppen mit gemeinsamen Vergleichswohnungen).

## 1. Eine Rechnung

Die Übersicht rechnet **mit `planRentIncrease`** (server/src/rentIncrease.ts), derselben Funktion, die das Fenster
„Mieterhöhung“ über `POST /api/tenancies/:id/rent-increase/plan` aufruft. Kein Nachbau von Fristen, Kappungsgrenze oder
Vergleichsmiete.

Neu in rentIncrease.ts ist nur eine reine Hülle:

```ts
export function planEarliestRentIncrease(input: RentIncreaseInput): RentIncreasePlan
```

- rechnet `planRentIncrease(input)`; ist `request.receivedOn` nicht gesetzt und liegt `earliestReceivedOn` nach dem
  gerechneten Zugang (heute, nie am Ersten), rechnet sie ein zweites Mal mit `receivedOn = earliestReceivedOn`. Ergebnis:
  der Plan zum frühesten Zugang, genau der Plan, den das Fenster mit diesem Zugang zeigt.
- #1044 ruft sie je Mietverhältnis der Gruppe mit derselben Vergleichsmiete (bzw. denselben drei Vergleichswohnungen als
  `comparisonCentsPerM2`) auf; sie liest nichts außer ihrer Eingabe.

Die Übersicht gibt der Rechnung diese Eingaben (`overviewRequest`):

| Angabe | Wert in der Übersicht | Folge |
| --- | --- | --- |
| `kind` | `index` bei Indexmiete, sonst `comparison` | Indexmiete: nur Termine, keine Kappungsgrenze (§ 557b Abs. 2 Satz 3 BGB) |
| `allStepsEntered`, `residential`, `noThirdPartyFunds` | `true` (angenommen) | Die Übersicht sagt über der Tabelle, dass sie das annimmt; bestätigt wird im Fenster |
| `rentCap` | fehlt: wie am Objekt (`rentCapReduced`), unbekannt = gesenkt (sicher) | wie das Fenster ohne Eingabe |
| `rentAtCapDateCents` | fehlt | Beginnt die Staffel nach dem Stichtag: Zeile „Angabe fehlt: Miete am Stichtag“, keine Kappungsgrenze, nichts geraten |
| `comparisonCentsPerM2` | die eine Vergleichsmiete je m² der Übersicht oder fehlt | ohne: nur Kappungsgrenze und Spielraum |
| `receivedOn`, `effectiveFrom`, `requestedCents`, Merkmale, Spanne, Fläche | fehlen | frühester Zugang, frühestes Wirksamwerden, Höchstbetrag, Wohnfläche der Wohnung |

**Einzige Änderung am Plan**: `plan.cap` wird gesetzt, sobald die Kappungsgrenze feststeht, auch wenn die Vergleichsmiete
fehlt (bisher erst zusammen mit ihr). Die Schritte der Herleitung standen schon vorher da; Schreiben und Versand entstehen
nur aus `possible`/`notYet`, wo beide feststehen. Für das Fenster ändert sich nichts Sichtbares (der Client liest
`plan.cap` nur im Schreiben). Test: Plan ohne Vergleichsmiete hat `cap` und bleibt `incomplete`.

**Gleichheitsbeweis** (api-Test): Für jede Zeile der Übersicht liefert `POST …/rent-increase/plan` mit denselben Eingaben
und `receivedOn = row.receivedOn` dieselben `earliestReceivedOn`, `earliestEffectiveFrom`, `effectiveFrom`, `cap`
(Grenze, Ausgangstag, Ausgangsmiete, Modernisierung) und `maxCents`; dazu ein Fall mit Modernisierung innerhalb der drei
Jahre (obendrauf, keine neue Wartefrist), Staffelmiete, Indexmiete, später Staffelbeginn (Miete am Stichtag fehlt).

## 2. Zeilen (server/src/rentIncreaseOverview.ts, rein)

Je Mietverhältnis, das heute läuft (Beginn ≤ heute, kein Ende vor heute), dessen Einheit Wohnraum ist (Plan nicht
`notApplicable`; die Zahl der übrigen steht unter der Tabelle):

`RentIncreaseOverviewRow` (shared/types.ts, beide Seiten): Objekt, Wohnung (Id, Name, Fläche, Art, Zimmer ja/nein),
Mieter, Art der Miete, Inklusivmiete, Kaltmiete heute, bisherige Miete vor dem Wirksamwerden (`currentCents`),
`currentSince` (letzte für die Fristen zählende Änderung), frühester Zugang, frühestes Wirksamwerden, Wirksamwerden des
Plans, Kappungsgrenze (`limitCents`, `percent`, `reduced`, `modernizationCents`, `baseDay`, `baseCents`), Vergleichsmiete
× Fläche (`comparisonLimitCents`), Höchstbetrag (`maxCents`), Mehrbetrag (`increaseCents`: Höchstbetrag bzw. ohne
Vergleichsmiete Kappungsgrenze minus bisherige Miete), Stand und Grund.

**Stand** (`status`), aus dem Plan abgeleitet, nicht neu geprüft:

- `open`: ein Verlangen ist offen (Entwurf oder versandt ohne Antwort); das Fenster ließe kein neues zu.
- `index`: Indexmiete; Termine der nächsten Anpassung aus dem Plan der Art `index`.
- `excluded`: Plan `blocked` aus einem anderen Grund als Höchstbetrag ≤ bisherige Miete (Vertrag schließt aus, Mietende vor
  dem Wirksamwerden, Stufe danach …); Grund = erster Satz aus `refusals`.
- `missing`: Plan `incomplete` mit einer Angabe außer `comparisonRent` (Art der Miete, Ausschluss, Staffel, Miete am
  Stichtag, Betriebskostenanteil bei Inklusivmiete mit Vergleichsmiete); `needs` stehen dabei.
- `notAbove`: Höchstbetrag nicht über der bisherigen Miete („nicht möglich“).
- `now`: frühester Zugang heute oder vorbei.
- `later`: frühester Zugang in der Zukunft.

Dazu `comparableIn`: in wie vielen offenen Verlangen die Wohnung als Vergleichswohnung dient (wie `comparableUses`).

**Mindestbetrag** ist Ansicht: Der Client zeigt `now`/`later` mit Mehrbetrag unter dem Mindestbetrag als „unter … €“ und
nimmt sie aus „jetzt möglich“.

## 3. Schnelligkeit (#651)

Die Zeilen ohne Verlangen hängen nur am Bestand: `rentIncreaseOverviewOfStock(stock, propertyId, day, comparison)` in
propertyMemo.ts, gemerkt am Ausschnitt des Objekts (Schlüssel `rentOverview:<Tag>:<Vergleichsmiete>`), aufgenommen in
stock-memo-objekt.test.ts. Offene Verlangen (Tabelle `rent_increases`, nicht im Bestand) kommen danach dazu, eine Abfrage
für alle Mietverhältnisse. Je Zeile höchstens zwei Pläne. Messung mit scripts/perf-stock.mjs Stufe m.

## 4. Route

`GET /api/rent-increase-overview?scope=property|all[&property=…][&comparison=<Cent je m²>]`, nur lesend. `all`: alle nicht
archivierten Objekte. Antwort `{ rows, skipped: number, today }`. 400 für eine ungültige Vergleichsmiete.

## 5. Oberfläche

- **Ort**: Reiter „Mietverhältnisse“ der Stammdaten, wo das Fenster „Mieterhöhung“ lebt. Oben rechts sekundär
  „Mieterhöhungen im Überblick“ (nur mit mindestens einem laufenden Mietverhältnis), wie „Belegung ansehen“ im Reiter
  „Wohnungen“. Öffnet ein breites Seitenfenster (1040 px, Tabelle `stacked` unter 640 px). Wer es nie öffnet, sieht nur
  den Knopf; Tabellen, Fenster und Rechnung bleiben, wie sie sind.
- **Felder** über der Tabelle: „Objekte“ (ab zwei Objekten: dieses / Alle Objekte), „Vergleichsmiete je m² für die
  Übersicht“ (freiwillig, nicht gemerkt: ein alter Wert führte in die Irre), „Nur ab … € Mehrbetrag im Monat“ (gemerkt in
  localStorage `mietfuchs.mieterhoehungen.mindestbetrag`, Vorgabe leer = kein Mindestbetrag).
- **Tabelle** mit `useTableView` (`id: 'mieterhoehungen'`), `TableTools`, `SortHeader`: Wohnung (mit Objekt unter „Alle
  Objekte“), Fläche, Mieter, Kaltmiete, je m², Fristen ab, Frühester Zugang / Wirksam ab, Kappungsgrenze (Spielraum
  darunter), Möglich (Mehrbetrag), Stand, Knopf „Mieterhöhung“. Filter: Stand („Jetzt möglich“, „Später“, „Angaben
  fehlen“, „Offenes Verlangen“, „Ausgeschlossen“), Größe (`SIZE_CLASSES` aus unitTable.ts). Suche: Mieter, Wohnung,
  Objekt.
- **Sprung**: „Mieterhöhung“ je Zeile schließt die Übersicht und öffnet das Fenster „Mieterhöhung“ des Mietverhältnisses;
  nach dem Schließen dieses Fensters kommt die Übersicht zurück (im selben Objekt). Eine Zeile eines anderen Objekts
  wechselt das Objekt (`useSwitchTo`, Mitteilung) und springt mit `{ kind: 'rentIncrease', tenancyId }`.
- **Texte**: Siezen, kein Geviertstrich. Über der Tabelle ein Satz: Die Übersicht nimmt an, dass alle Änderungen der
  Kaltmiete mit ihrer Art eingetragen sind, die Wohnung Wohnraum und nicht preisgebunden ist und keine Fördermittel
  flossen; bestätigt wird im Fenster. Ohne Verordnungsangabe am Objekt rechnet sie sicher mit 15 %.
- **Leerzustand**: ohne laufendes Mietverhältnis im Umfang ein Satz; Ladefehler über `LoadGate`.
- **Lexikon/Anleitung**: Schritt in der Anleitung `rentIncrease` („Mieterhöhungen im Überblick“), Begriff
  Kappungsgrenze am Spaltenkopf (`Term`), falls vorhanden.

## 6. Raum für #1044

- Zeilen haben einen festen Schlüssel (`tenancyId`); eine Auswahlspalte wie in Kosten (#1012, `SelectAllRow`) kommt dort
  hinzu, „Gruppe bilden“ als Aktion über der Tabelle.
- `planEarliestRentIncrease` rechnet je ausgewähltem Mietverhältnis mit der gemeinsamen Vergleichsmiete; die Übersicht
  zeigt mit eingegebener Vergleichsmiete schon heute, was eine Gruppe ergäbe.
- `comparableIn` markiert Wohnungen, die selbst als Vergleich dienen (#1041-Hinweis).

## 7. Nicht in diesem Schritt

Mietspiegel als gespeicherte Tabelle je Gemeinde und Größe; Vergleichsmiete je Größenklasse; Druck/CSV der Übersicht.

## 8. Gegenprüfung (frischer Kontext) und Umsetzung

Keine Muss-Befunde. Die Soll-Befunde sind umgesetzt:

- **Nicht möglich ohne Vergleichsmiete**: `notAbove` aus den Zahlen (Höchstbetrag bzw. Kappungsgrenze ≤ bisherige Miete),
  nicht aus dem Text einer Sperre. Den Satz einer Sperre liefert `blockReasonsOf(plan)` (WeakMap, der Plan bleibt).
- **Künftige Modernisierungsstufe**: Die Vergleichsmiete legt „frühestmöglich“ (kein gewählter Monat) hinter eine schon
  eingetragene Stufe (`monthAfterSteps`, wie das Cockpit), im Fenster wie in der Übersicht; sonst stünde „Ausgeschlossen“,
  obwohl ein späterer Monat geht, und das Fenster sperrte, wo die Übersicht „Jetzt möglich“ zeigt (Durchsicht S2).
- **Inklusivmiete**: Ohne Vergleichsmiete fehlt der Betriebskostenanteil nicht (er gehört nur zu ihr); je m² bleibt leer.
- **Art der Miete oder Ausschluss unbekannt**: „Angaben fehlen“ ohne Kappungsgrenze und Betrag.
- **Fremde Mietverhältnisse im Ausschnitt**: Die Zeilen nehmen nur Mietverhältnisse über Einheiten des Objekts.
- **Vergleichsmiete im Schlüssel**: gemerkt nur ohne sie; mit ihr frisch gerechnet, die Eingabe nach 400 ms Pause.
- **Rückweg**: auch über „Hier beheben“; die Übersicht lädt beim Zurückkommen neu, Umfang und Mindestbetrag sind
  gemerkt, die Vergleichsmiete hält die Seite.

Messung: `planRentIncrease` brauchte 0,7 ms, fast alles in `toLocaleString`; mit festem `Intl.NumberFormat` 0,065 ms.

### Durchsicht der Umsetzung (frischer Kontext)

- M1: „Ausgeschlossen“ ohne Betrag und Kappungsgrenze; offenes Verlangen ohne Mehrbetrag.
- S2: „frühestmöglich“ im Fenster nach einer eingetragenen Stufe (siehe oben), damit Zeile und Fenster übereinstimmen.
- S3: Die Kappungsgrenze nennt ihren Satz, ohne Angabe am Objekt „mit 15 %, Verordnung am Objekt nicht angegeben“.
- S4: Rückweg nach dem Objektwechsel reist mit dem Sprung (`back` in `{ kind: 'rentIncrease' }`).
- S5: „Objekte“ über dem Ladezustand, wie in der Belegung.
- Texte: „Unverändert seit“ statt „Fristen ab“, „Spielraum“ nur mit Vergleichsmiete, ohne sie „Vergleichsmiete nicht geprüft“.
