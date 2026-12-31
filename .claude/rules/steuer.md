---
paths:
  - "server/src/tax*.ts"
  - "server/src/outflow.ts"
  - "server/src/cheapRent.ts"
  - "server/src/ownedWindow.ts"
  - "server/src/surplusYears.ts"
  - "shared/tax*.ts"
  - "shared/spread.ts"
  - "shared/paidOn.ts"
  - "shared/surplusYears.ts"
  - "shared/law/estg.ts"
  - "client/src/tax*.ts"
  - "client/src/anlageV.ts"
  - "client/src/cheapRent.ts"
  - "client/src/pages/Steuer.tsx"
---
# Steuer (Anlage V)

Hintergrund: `docs/entwicklung/steuer.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen). `taxReport` und `receivedIncome` stehen in calc.ts.

## Einnahmen
- **Maßgeblich ist das Ist** (§ 11 Abs. 1 EStG), jede Zahlung nach ihrem Datum. Das Soll ist nur Abgleich, nie Vorgabe: Es wäre unsichtbar falsch.
- **Aufteilung aus der Tilgung des Mietkontos** (rentAllocation.ts), keine zweite. Es gilt Zeile 15/18 + 20 + 25 + 21 = `paidCents` − `forwardCents` + `fromPreviousCents`.
- **Maßgebliche Summe** ist `received.totalCents` (Zeile 32) mit `surplusReceivedCents`, gerechnet nur in calc.ts. Seite, Einnahmen.csv und Gesamtsicht lesen sie und `incomeLines` (shared/taxIncomeLines.ts), nie `paidCents` oder `surplusPaidCents`.
- **Zehn-Tage-Regel** ist zwingend und verlangt Zahlung und Fälligkeit in der kurzen Zeit. Verschoben wird die Januarmiete, die vom 22. bis 31.12. gezahlt wurde; die Dezembermiete von Anfang Januar bleibt im neuen Jahr. Bei Altverträgen (Bestand am 01.09.2001) und „nach Ablauf“ verschiebt sich nichts. Tage aus `estg.short-period-days`; das Mietkonto verschiebt nie.
- **Kaution** ist keine Einnahme, außer verrechnet. Forderungen nach `claimIncome`: Ersatz von Werbungskosten steuerbar; über die Kaution verrechnet immer, gleich wie `taxable` steht.
- **Verrechnete CO₂-Erstattung** wirkt über den Saldo, eine ausgezahlte ist Werbungskosten, nie eine negative Zahlung.

## Werbungskosten
- **Je Zeile, Kostenart, Gruppe und Summe**: Betrag = privat + unentgeltlich + verschoben + abziehbar. Der Überschuss rechnet mit `deductibleCents`.
- **Das Jahr bestimmt nur `outflowShares`** (outflow.ts): `paidOn`, dann `taxYear`, dann Beginn des Zeitraums. Keine andere Stelle leitet ein Steuerjahr ab. Ohne Datum gilt das Abrechnungsjahr, sonst wandern veröffentlichte Zahlen.
- **Rechnungsdatum ist nicht Zahlungsdatum**: Die Belegbuchung belegt `paidOn` nie vor. Kein Datum an `external`, Rücklage (Zuführung und Entnahme) und am Abzug beim Betriebsstrom (`allowsPaidOn`).
- **Privater Anteil** (`splitForTax`): Umlagefähiges mit dem Eigenanteil der Abrechnung, bei Abschluss aus dem eingefrorenen Stand; bei Kauf oder Verkauf im Zeitraum nur die Besitzzeit (#1434), an Tagen mit einer Einheit außerhalb die Fläche, nur an diesen (#1467); nicht Umlagefähiges nach Fläche der betroffenen Einheiten. Leerstand ist nie privat. Ohne Eigennutzung ändert sich keine Zahl.
- **Nutzungswechsel** rechnet `taxUsage` tagesgenau über den ganzen Zeitraum des Teils, nicht nur den Schnitt mit dem Steuerjahr.
- **Erhaltungsrücklage**: Zuführung ist keine Werbungskosten, erst die Entnahme (Erhaltungsaufwand im Jahr der Ausgabe durch die Gemeinschaft).
- **Betriebsstrom zählt einmal**: Heizposition `included` und Abzug sind Ausschnitte derselben Stromrechnung; `operatingPowerBalance` gleicht mit Vorzeichen und ohne Klemme aus. Ob ein Abzug als gemeldet gilt, sagt nur `deductionReported`.
- **15-%-Grenze** (taxAcquisition.ts) ist reine Auskunft, die Berechnung der Steuer liest nichts davon. Gezählt wird nach Leistung, nicht nach Zahlung; Frist ab Eigentumsübergang.

## Verbilligte Vermietung (cheapRent.ts)
- **Quote** aus vereinbarter Kaltmiete plus Umlagen gegen die ortsübliche Warmmiete an der Wohnung, verglichen in ganzen Cent, nicht über die Gleitkommaquote; bei Kauf oder Verkauf im Jahr mit den ungerundeten Beträgen, sonst entschiede ein Rundungscent.
- **Nur unter der Grenze von Satz 1 kürzen**; bis Satz 2 nur nennen, vor 2012 nichts. `incomplete` und `lowerBound` ergeben keine Kürzung.
- **Gekürzt wird der abziehbare Teil** und darauf geklemmt, der private bleibt (keine Doppelkürzung). Abgeleitete Zeilen bleiben ungekürzt, ausgenommen Raten nach § 82b (`spread:`).
- **Jede Position folgt der Abrechnung, die sie verteilt** (Haus oder Heizung, mit deren Zeitraum), privater Teil und Kürzung gleich: `splitForTax` und `billOf` zusammen ändern (Invariante: steuer-kuerzung-heizperiode.test.ts).
- **Kauf oder Verkauf im Jahr** (ownedWindow.ts): Es zählt nur die Besitzzeit, gelesen aus `Snapshot.ownership`, nie aus den Mietverhältnissen. Nie neu verteilen (kein gedachter Auszug): Anteile kommen aus der unveränderten Abrechnung, umgerechnet nach dem, was der Schlüssel an den Tagen der Besitzzeit misst (`keyUsageOf` in calc.ts). In der Quote zählen Umlagen dagegen mit demselben Zeitmaß wie die Miete, je Monat (`monthFactor`, Auslegung), sonst hinge sie am Kauf- oder Verkaufstag. Ändert sich, wonach ein Schlüssel teilt, oder ein Grund beim Vermieter: `keyUsageOf`, `partsWithin`, server/testing/taxByDay.ts und invariant-besitzzeit.test.ts mitziehen.
- **`directCharges`** gehen nur ins Entgelt, nie in Werbungskosten, Mietkonto oder Abrechnung.

## Verteilung nach § 82b EStDV
- **Raten nur über `deductionPlan`**; `outflowShares` bleibt unverändert, die Position fließt genau einmal ab. Verteilt wird Betrag minus privat, je Folgejahr eine abgeleitete Zeile mit Betrag 0.
- **Das Ende nach Abs. 2 nur über `spreadEndYears` und `spreadEndFor`**, je Position, nie `spreadRestYear` allein: Beim Verkauf folgt es aus dem Übergang.
- **Rückgriffe auf Vorjahre** (`carriedRates`) rufen den Bericht mit `carried: false, received: false`, sonst rekursiv.
- **Eine Wahl und ein Beginnjahr je Rechnung**: `syncSourceSpread` schreibt sie an alle Teile, `requireSourceOneYear` prüft das Jahr. Übernahme aus dem Vorjahr leert die Wahl.
- **Rückfragen** (`confirmPaidOn`, `confirmSpread`) in einer 409 bündeln (`askOnce`), abgelehnt wird vor jeder Rückfrage.

## Anzeige
- **Zeilennummern** nur aus `anlageVLines(year)` und nur, wo der amtliche Vordruck gelesen ist; ein nicht gelesenes Jahr ist `null`, nie das Vorjahr übernehmen.
- **Gesamtsicht und Jahresreihe** rechnen nichts neu: je Objekt derselbe `taxReportFor`, je Jahr dieselbe `taxOverview`. Ein Objekt mit Fehler zählt nicht in die Summe und muss sichtbar bleiben.
- **CSV**: Textfelder mit = + - @ am Anfang bekommen einen Apostroph (Formel-Einschleusung).
