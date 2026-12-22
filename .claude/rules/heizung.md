---
paths:
  - "server/src/{heat,co2,fuel}*.ts"
  - "server/src/{hca,dhw,halfSplit,operatingPower,monthlyInfo,remoteReading}.ts"
  - "server/src/db/{heating,co2,fuel}*.ts"
  - "server/src/db/{separateSettlement,selfLine,serviceValues,operatingPower,monthlyInfo}.ts"
  - "shared/{heat,fuel}*.ts"
  - "shared/{co2Probe,operatingPower,includesWater,monthlyInfo}.ts"
  - "shared/law/{heizkostenv,co2kostaufg,gmodg}.ts"
  - "client/src/{heating,co2,fuel,hca}*.ts"
  - "client/src/components/{Heat,Co2,Fuel}*.tsx"
  - "client/src/pages/Heizkosten.tsx"
---
# Heizung

Hintergrund: `docs/heizung.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Grundsätze
- **Nie raten**: Was nicht verteilbar ist, wird Fehler an der Anlage, alle Positionen gehen an den Vermieter. Eine Anlage ändert für sich keine Zahl.
- **Abgeschlossenes bleibt**: Angaben, die rückwirkend wirken könnten, je Heizperiode oder in Spannen speichern, nie zeitlos an der Anlage. Gelesen wird über die Linie (`lineRoot`).
- **Wechsel** nur mit Vorschau und `token` über den eigenen Weg (`db/heatingSelf.ts`, `db/heatingPeriodChange.ts`, `db/separateSettlement.ts`), nie über `PUT` der Anlage.
- **Neue Codes** `heating.`, `co2.`, `fuel.`, `meter.` in shared/heatingTodo.ts zuordnen. Eine Zeile ist nie grüner als die Berechnung.

## Anlage und Heizperiode
- **`units_limited`** entscheidet, ob eine Liste gilt, nicht das Vorhandensein von Zeilen: Sie tragen auch ohne Liste Werte (`unitBasisOf`). Wer die Versorgung liest, filtert darauf.
- **Zähler der Anlage** sind keine Hauptzähler (`houseMeters`).
- **Positionen tragen den Schlüssel ihrer Heizperiode**; `selfActive` entscheidet über `heatingSystem`, in Server und Formular.
- **Gesamtabrechnung** (Weg b): Die Heizperiode gehört in den Zeitraum, in dem sie endet. **Getrennt** (Weg d) sagen nur `heating_separate_spans`, nie die heutige Antwort.
- **Jeder Monat der Heizstaffel genau einmal** angerechnet, nur über `separateOwner`. `mergeRowsOf` fasst Monate getrennt abgerechneter Heizperioden nie an.
- **Zweite Vorauszahlung** (Aufteilung, `coversWater`) ändert nie eine Summe; Bezeichnung nur aus `secondPrepaymentLabel`.
- **`asBilledPlant`/`billingEnergy`** statt `plant.energy` (Contracting rechnet wie Fernwärme).

## CO₂
- **Scheitert die Probe** (`co2.sum-check`), nichts buchen. S ist die gedruckte Kostensumme, nicht die Summe der Nutzerzeilen.
- **Vorwegabzug**: Mieter zahlen ihre Einzelbeträge unverändert, L_self steht exakt in `selfUse`. **Nur ausgewiesen**: eigene Abzugszeilen, Gegenseite beim Vermieter.
- **`serviceEnclosed`** nur beim Vorwegabzug, sonst trügen Mieter den Vermieteranteil. `includesWater` ändert nur Text, keine Zahl.
- **Kürzungen** auf gedruckte Zeilen, nie summiert, nur wenn jemand eine Zeile trägt (`settledOn`); bei ausgenommener Wärme nur auf das Warmwasser (`waterBaseOf`).
- **Abzugszeilen** über `reliefKeysOf` erkennen, nicht `reliefKey` (§ 5a).
- **`selfSupply`** nie wie Pauschale lesen (`allocationModel`). CO₂-Erstattung nie als negative Zahlung ins Mietkonto.

## Lieferungen und Vorrat
- **Jede Rechnung über alle Zeiträume genau einmal**: Übertrag `fuelCarry` mit Gegenzeile beim Vermieter. Eingefrorenes (`fuel_carry_frozen`) ändert sich nur durch Wiederöffnen, Abweichungen trägt der Vermieter.
- **Nie von selbst verknüpfen**: Es verschiebt Geld zwischen Heizperioden.
- **Storno und Gutschrift** entscheidet nur `invoiceStatusOf`; sie belegen keinen Verbrauch.
- **Abschluss mit Schätzung** in einer Transaktion (`closeWithFuel`), Vorgabe Abwarten.
- **Vorratskette** nur über `stockChainsOf`, für Karte und Abrechnung; Ältestes zuerst verbraucht. Schon umgelegter Anfangsbestand zählt 0 €. Die Steuer folgt dem Bezahlten, nicht dem Übertrag.

## Eigene Abrechnung (`self`)
- **Ein Gewicht je Nutzer und Ziel** (`weightsOf`), verteilt mit `distributeCents`. Keine Rückrechnung oder Interpolation von Ablesungen; fehlt eine Zwischenablesung, § 9b Abs. 3.
- **Beträge im Ausweis** sind Summen der verteilten Zeilen (`selfBlockCents`), nicht Topf mal Gewicht.
- **1,11, 1,15 und 0,30** nur für Formelwerte, nie für Gemessenes; Heizwert laut Rechnung geht vor.
- **Schätzung nach § 9a** ersetzt nur nicht Erfasstes. Über `hkv.estimate-threshold` geht der Topf nur nach Fläche.
- **Wohnung ohne Gerät**: Durchschnitt je m² (Festlegung). Ohne Warmwasseranschluss nimmt sie am Topf nicht teil.
- **Heizkostenverteiler** ohne Skala oder Faktor: nicht verteilen.
- **§ 6a Nr. 4** nie als Hausdurchschnitt; monatliche Werte nur aus Ablesungen genau an den Monatsgrenzen.

## Betriebsstrom und Umsatzsteuer
- **Abzug und `included`** sind Ausschnitte derselben Stromrechnung; beim Zeitraumwechsel wandern sie mit der Stromrechnung (`settleOperatingPowerLinks`). „Gemeldet“ nur aus `deductionReported`.
- **Steuer abgeleiteter Zeilen** (Übertrag, Vorrat, Abzüge): Summe je Quelle 0 bzw. die der Position. Unbekannt sperrt `vat.input-unknown`, nie still 0.
