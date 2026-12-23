# Kostenpositionen: zusammenfassen, Schlüssel merken, doppelte

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Positionen gleicher Kostenart zusammenfassen (#946)

Schalter am Objekt (`Property.combineSameCategory`, nur `true` zählt, kommt über den Schnappschuss in die Rechnung).
**Am Objekt, nicht in den Druckeinstellungen**: Er ändert den Inhalt der Aufstellung, gilt je Haus (viele kleine Rechnungen
hat das eine, nicht das andere) und friert mit dem Abschluss ein; die Druckeinstellungen gelten für die Installation und
frieren nie ein. Gerechnet in calc.ts, zusammengesetzt in [combineRows.ts](../../server/src/combineRows.ts):

- **`st.rows` bleibt unberührt**; die Aufstellung steht daneben in `Statement.combinedRows`, nur wenn der Schalter an ist
  und mindestens zwei Zeilen zusammenkommen (sonst fehlt das Feld, die Goldens bleiben wortgleich). Rechenweg (je Position
  unter der Zeile, `parts` in CalcSteps.tsx), Kontrollansicht, Belegmappe, § 35a EStG, Steuer, Exporte und die Invarianten
  lesen weiter `rows`.
- **Zusammen nur, was sich allein im Betrag unterscheidet**: gleiche Bezeichnung der Kostenart (`categoryLabelOf`),
  Schlüssel, `keyLabel`, `basisText` und Verteilung. Die Verteilung (`combineSignatures`, eine `WeakMap` an der Zeile)
  entsteht bei der Verteilung einer Position aus Schlüssel und den genauen Anteilen aller Empfänger samt Vermieter und
  Grund (Teilnehmer, Gesamtmenge, Tage des Mieters, Leerstand, Hauswart, nicht vereinbart), dazu der Leistungszeitraum.
  Nie zusammengefasst: Zeilen mit `kind`, Überträge, Gemeinschaft (`external`), Einzelbeträge (`amounts`), eigene
  Heizkostenabrechnung, Beträge 0, ein Leistungszeitraum über den Abrechnungszeitraum hinaus oder außerhalb (Rn. 17:
  „in den Abrechnungszeitraum fallende“ Rechnungen) und die Kostenarten in `NEVER_COMBINED`: „Sonstige Betriebskosten“,
  „Sonstige, nur Gewerbe laut Vertrag“ (Sammelbegriffe, § 2 Nr. 17 BetrKV; Rn. 20, 21) und Heizung und Warmwasser
  (Brennstoff und Mengen gehören zur Heizkostenabrechnung). Ebenso nie eine negative Position (`totalCents < 0`,
  Integrationsdurchsicht 0.23): Abzug des Betriebsstroms und Gutschriften blieben sonst nur im Rechenweg sichtbar, der
  nicht gedruckt wird.
- **Geld**: Anteil, Gesamtkosten, Lohnanteil und Steuer der Zeile sind Summen der Positionen, nie neu gerundet
  (Invariante Z3 in calc-zusammenfassen.test.ts über Zufallsbestände mit zerlegten Positionen).
- **Abgeschlossen**: `combinedRows` steht im eingefrorenen Stand; ein später umgestellter Schalter ändert nur offene
  Abrechnungen. Ältere Stände ohne das Feld drucken je Position, wie versandt (api-zusammenfassen.test.ts).
- Rechtlich: Die Abrechnung muss je Kostenart den Gesamtbetrag nennen, nicht die Einzelbeträge mehrerer Rechnungen (BGH,
  Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 17, 20 und 21; Zitate im Kopf von combineRows.ts). Satz am Schalter
  `COMBINE_HINT` (client/src/propertyForm.ts), Lexikon `combinedPositions`.

## Schlüssel merken und Vorjahr übernehmen (#141)

Entwurf: [docs/superpowers/specs/2026-10-02-schluessel-merken-design.md](../superpowers/specs/2026-10-02-schluessel-merken-design.md).

- **Der gemerkte Schlüssel einer Kostenart ist der ihrer Positionen im Vorjahr desselben Objekts**,
  abgeleitet, ohne eigene Tabelle. Was „derselbe Schlüssel“ heißt, steht einmal in
  [shared/allocation.ts](../../shared/allocation.ts), weil Vorschlag (costForm.ts) und Hinweis
  (`key.changed-from-previous-year`, `hint`) dasselbe meinen müssen. Widersprechen sich die
  Vorjahrespositionen, kein Vorschlag. Bei breiten Kostenarten (`BROAD_CATEGORIES`) zählt nur die
  Vorjahresposition mit derselben Beschreibung (`comparablePrevious`). Eine KI-Zeile mit gemerkten
  Teilnehmern oder Direktzuordnung ist nie vorab angehakt. Bei Heizung nennt der Hinweis § 6 Abs. 4
  HeizkostenV. Der Schnappschuss trägt `previousCostItems` (verteilt wird davon nichts).
- **„Aus dem Vorjahr übernehmen“ lebt nur im Browser** ([client/src/carryOver.ts](../../client/src/carryOver.ts)):
  keine Entwürfe in der Datenbank. Gespeichert wird über `buildCostItemBody`; Betrag, §35a-Anteil,
  Kosten der Gemeinschaft und Beleg kommen nie mit. Die Summe der MEA kommt bis #102 von der zuletzt
  erfassten Position „laut Gemeinschaftsabrechnung“ (`lastExternalBasis`).

## Doppelte Kostenpositionen

Ob eine Position dieselbe Rechnung sein könnte, steht **einmal** in
[shared/duplicates.ts](../../shared/duplicates.ts) (`sameCostCandidates`): Objekt, Jahr, Kostenart;
bei breiten Kostenarten (`LOOSE_CATEGORIES`) zusätzlich ähnliche Beschreibung oder gleicher
Rechnungssteller. Eine Ausnahme (#721): Direktzuordnungen an verschiedene Wohnungen sind nie dieselbe Rechnung
(`separateUnits`, nur wenn beide Seiten Schlüssel und Wohnung kennen). „Heizung und Warmwasser“ zählt seit #757 wie eine
breite Kostenart (`heatingLinked`): ähnliche Beschreibung oder gemeinsamer Rechnungssteller verbinden, dazu gleicher
Betrag und zwei Positionen, die beide Brennstoff sein können (`mayBeFuel`: Teil `fuel`, ohne Teil eine Beschreibung der
Art Brennstoff nach `heatingKindOf` in shared/heatingKind.ts, oder ohne Teil und ohne erkennbare Art). Unbekannt zählt
mit (Durchsicht von #757), weil die Belegbuchung ohne Betrag fragt und Heizpositionen ohne Teil anlegt; Abschläge gegen
Jahresrechnung und brutto gegen netto (Durchsicht von #721, M2) fragen so weiter. Still bleiben nur zwei Positionen, von
denen eine erkennbar kein Brennstoff ist (anderer Teil, Wartung, Schornsteinfeger, Messdienst, Betriebsstrom), mit
verschiedenem Rechnungssteller, nicht ähnlicher Beschreibung und anderem Betrag; mit demselben Rechnungssteller fragen auch
Wartung und Reparatur weiter. Zwei Lieferungen eines gelieferten Brennstoffs (Heizöl, Pellets, Flüssiggas, Holz, Kohle)
mit verschiedenem Betrag verbindet nichts außer demselben Betrag, wenn beide verschiedene Rechnungsdaten tragen oder mit
verschiedenen Lieferungen verknüpft sind (`separateDeliveries`, Praxistest 0.22); die Schätzung aus dem Vorjahr hat beides
nicht und fragt weiter. „Wasser/Abwasser“ verbindet seit #895 ebenfalls nur, was etwas gemeinsam hat (`waterLinked`),
in dieser Reihenfolge: Betrag ≠ 0, ähnliche Beschreibung, dieselbe Leistung nach `waterServices` (Frisch-/Kalt-/
Trinkwasser, Schmutzwasser/Abwasser/Entwässerung, Niederschlagswasser; Ergänzungsstrich zählt, ein alleinstehendes
„Wasser“ trifft jede), zuletzt der Rechnungssteller. Nur ihn heben erkennbar verschiedene Leistungen und, wenn beide ihn
kennen, ein anderer Schlüssel wieder auf (Durchsicht von #895: die Schätzung nach Fläche gegen die Rechnung nach Zähler
fragt weiter).
Die Regel findet nur Kandidaten, entscheiden tut der Vermieter. Sie fragen
`alreadyCarried`, der Vorschlag jeder Zeile einer Auswertung (`describeAssessment`, nicht vorab
angehakt), das Kostenformular beim Anlegen („Stattdessen … bearbeiten“) und der Hinweis
`cost.possible-duplicate`. Dieser kommt nur, wenn eine Position der Gruppe keinen Beleg hat und
(a) eine andere einen hat oder (b) schon das Vorjahr Positionen dieser Art hatte und das Jahr
mehr davon hat. Gezählt wird
im Jahr des Belegs (`detected_year`), nicht im gewählten.

Gezählt wird **je Rechnung** (#455): Die Teile einer Quelle sind eine Rechnung (`invoiceOf`), im selben Zeitraum melden sie
einander nicht. Belegt ist eine Rechnung, wenn ein Teil in irgendeinem Zeitraum den Beleg trägt (`receiptedSources`; der
Schnappschuss trägt `receiptedSources`, weil er sonst nur seinen Zeitraum sieht). Dieselbe Regel gilt für Belegabdeckung,
Abzeichen, Cockpit und Belegmappe (`isItemCovered` mit `partsBySource`); „Hier beheben“ führt nie zu einem Teil einer
belegten Rechnung. Die Kostenliste zeigt unter einem Teil „Teil von N“. Bei der Belegbuchung ist ein Teil kein Ziel zum
Verknüpfen (`formOnly`, `part`): Die Zeile wird verworfen, wenn der Teil stimmt. Lösen lässt seinen Betrag stehen. Das Steuer-ZIP folgt derselben Regel (#469, siehe Belegordner).

Ist eine aufgeteilte Rechnung an der Gruppe beteiligt, richtet sich der Rat nach der Quelle, nicht nach der Zahl der
Teile im Zeitraum (die übrigen sieht die Gruppe nicht): nie „setzen Sie ihren Betrag auf den der Rechnung“, gelöscht
wird eine aufgeteilte Rechnung nur mit allen Teilen, auch denen in anderen Zeiträumen, das gilt für beide Seiten. Als
aufgeteilt zählt `isInvoicePart`, also auch ein alter Teil ohne Quelle. Ohne Teil in der Gruppe bleibt der Wortlaut.
Zwei Positionen, deren Leistungszeiträume beide angegeben sind und sich nicht überschneiden, verbindet
`possibleDuplicates` nicht (`separateService`; die Versicherung Juli bis Juni, zwei Jahre nacheinander); verbindet sie
eine dritte ohne Leistungszeitraum, führt „Hier beheben“ zu der Rechnung ohne Beleg, die zu allen anderen passt;
passt keine und gibt es mehrere ohne Beleg, zur ersten, und der Rat sagt bei einer aufgeteilten „eine der Rechnungen ohne
Beleg“ statt „die Rechnung ohne Beleg“ (#471; ohne Teil bleibt der Wortlaut). „Betrag prüfen“ im Belegordner nennt bei
einem alten Teil ohne Quelle die Zeiträume und die Beschreibung, unter denen die übrigen Teile stehen.
`sameCostCandidates` und damit Kostenformular und Belegbuchung fragen weiter ohne Leistungszeitraum.

## Art der Arbeitskosten nach § 35a EStG (#698)

`CostItem.labor35aKind` (Spalte `labor_35a_kind`): `beschaeftigung`, `dienstleistung`, `handwerk`; fehlend heißt nicht angegeben.
Logik in [shared/labor35a.ts](../../shared/labor35a.ts), Zuordnung und Fundstellen in
[shared/law/labor35a.ts](../../shared/law/labor35a.ts) (BMF-Schreiben vom 09.11.2016 in der Fassung vom 01.09.2021, Rdnr. 26 und 27, Anlagen 1 und 2, gelesen im Amtlichen
Einkommensteuer-Handbuch).

- **Kein „Minijob“ als eigene Art**: Vermieter nehmen nicht am Haushaltsscheckverfahren teil, ihre Minijobs gehören zu den
  haushaltsnahen Dienstleistungen (Rdnr. 7 und 11). Das Muster trennt stattdessen die sozialversicherungspflichtige
  Beschäftigung ab; sie wird nie vorgeschlagen, weil man sie weder der Kostenart noch der Rechnung ansieht.
- **Im Zweifel kein Vorschlag** (`suggestLabor35aKind`): An einer neuen Position ist er vorausgewählt und landet in der
  Steuererklärung des Mieters. Die Kostenart allein genügt nur, wo sie selbst ein Eintrag der Anlage 1 mit einer Antwort ist
  (Hauswart, Gartenpflege, Gebäudereinigung, Schornsteinfeger, Aufzug), und nur, wenn die Beschreibung leer ist oder dasselbe
  sagt (`same` und Füllwörter). Jedes andere Wort nimmt ihr die Antwort, dann braucht es einen eindeutigen Eintrag im Text.
  Kein Vorschlag bei Verneinung, Firmenname, Gebühr oder Stadt, Material neben einer Dienstleistung und bei Treffern beider Arten.
  „Prüfung“ oder „Austausch“ zählt nur mit der Anlage dazu. **Ein falscher Vorschlag wird durch eine engere Regel behoben, nicht
  durch ein weiteres Ausnahmewort**; die Tabelle in labor35a.test.ts hält rund 100 Beschreibungen fest.
- **Wann er gilt**: an einer neuen Position, bis der Nutzer wählt (`laborKindOf`, `null` = nicht angefasst). An einer
  gespeicherten mit Lohnanteil ohne Art steht er nur daneben. In der Belegprüfung bleibt die Art offen, solange die Kostenart
  geraten ist (`rowLaborKind`); das Modell wird nie danach gefragt. Beim Verknüpfen behält die Position ihre Art; nennt sie
  keine und trägt noch keine Zeile (`laborKindOpen`, etwa eine Schätzung), zeigt und sendet die Zeile ihre. Beim Zusammenfassen
  von Dienstleistung und Handwerk schlägt das Fenster nichts vor und rät zu getrennten Positionen (`combineMixedLabor`).
- **Übernahme aus dem Vorjahr**: Die Art kommt auch ohne Lohnanteil mit und zeigt sich, sobald er eingetragen ist. Wer im
  Formular den Lohnanteil leert, leert die Art mit.
- **Summen** (`Statement.total35aByKind`) rechnet der Server aus `st.rows`, sie frieren mit ein. Das Feld fehlt, wenn keine
  Zeile eine Art trägt: Dann druckt die Bescheinigung wie vorher, auch jeder ältere Abschluss (additiv, `FROZEN_FORMAT`
  bleibt). Zeilen ohne Angabe stehen unter `ohneAngabe`. Dass etwas fehlt, sagt nur der Bildschirm der offenen Abrechnung
  (`labor35aKindMissing`), kein Hinweis der Berechnung, denn kein Betrag hängt daran.
- **Ohne CHECK**: Sie ließe `cost_items` neu bauen; geprüft wird im Repository, read.ts verwirft Unbekanntes.
- Teile einer Rechnung tragen dieselbe Art; beim Zusammenfassen zählt sie nicht (`MERGE_IGNORED`), widersprechende Angaben
  ergeben „nicht angegeben“ (`rewriteCostItemFamily`).
