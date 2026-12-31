# Steuer (Anlage V)

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Steuer (Anlage V)

`taxReport`: Einnahmen (Soll aus `rentLedger`, Ist aus den Zahlungen), Werbungskosten nach
`ANLAGE_V_GROUP`, §35a-Summe, Gesamt- und selbstgenutzte Fläche (#68: **das Private wird gemessen**,
Grundmenge ist das ganze Gebäude), Überschuss. Beschreibende Gruppen statt fester Zeilennummern.

- **Maßgeblich ist das Ist** (#70, § 11 Abs. 1 EStG); das Soll bleibt umschaltbar zum Abgleich
  (Logik in [client/src/taxView.ts](../../client/src/taxView.ts)). Ein Soll als Vorgabe wäre unsichtbar
  falsch, 0 € dagegen sichtbar. **Die Summe zählt jede Zahlung nach Datum** (sonst fielen die im Januar
  eingehende Dezembermiete nach Auszug und der vorgezogene Dauerauftrag aus beiden Jahren); **ihre Aufteilung
  kommt aus derselben Tilgung wie das Mietkonto** (rentAllocation.ts, #312, Entwurf
  docs/superpowers/specs/2026-10-30-steuer-zufluss-design.md). Beide Arten zählen; `settlementBackPaymentsCents`
  und `settlementRefundsCents` stehen daneben.
- **Zugeflossenes nach Zeilen** (`income.received`, `receivedIncome` in calc.ts): jeder Teil einer Mietzahlung im Jahr
  seines Datums; Monat im Jahr oder später: Kaltmiete Zeile 15/18, Vorauszahlungen und Pauschale Zeile 20; Monat davor:
  Zeile 25 brutto (Auslegung); ohne Forderung Zeile 15/18 (`unallocatedCents`). Zeile 21 wie bisher aus den Zahlungen
  der Abrechnung. Es gilt Zeile 15/18 + 20 + 25 + 21 = `paidCents` − `forwardCents` + `fromPreviousCents`. Je Mietverhältnis (`byTenancy`, auch ohne Zeile im
  Mietkonto) und Wohnung (`byUnit`); `relatives` sind die Teilsummen der Mietverhältnisse an Angehörige (Zeilen 19, 22,
  23), die Summen umfassen alle. Inklusivmiete nach demselben Modell wie `costModels` (`tenancyCostModel`).
  `possibleDeposits`: Mietzahlung gleich der Kaution bis 31 Tage um den Beginn, nicht gleich dem Soll des ersten vollen
  Monats, ohne Rückstand zu tilgen. Option `received: false` (Rückgriffe nur auf Werbungskosten) lässt die Tilgung weg,
  alle übrigen Felder bleiben. `received` steht nicht in tax-golden.json (`incomeFingerprint`), sondern in
  tax-received-golden.json (Generator `withPaymentVariety`).
  **Oberfläche** (#312 PR 3, [client/src/taxIncome.ts](../../client/src/taxIncome.ts)): `incomeTable` ordnet `received` den
  Zeilen aus `anlageVLines` zu (mit Angehörigen 19, 22, 23 eigens, das Soll bei 15/18 und 20 mit Vermerk; Inklusivmiete
  als „davon“ bei 15/18, beide Spalten; Soll der Angehörigen aus `received.relatives`), Summe = Zeile 32. **Eine Quelle für
  die maßgebliche Summe** (Durchsicht S1): `received.totalCents` (Zeile 32) und `surplusReceivedCents` rechnet nur calc.ts,
  die Beträge der Zeilen nur [shared/taxIncomeLines.ts](../../shared/taxIncomeLines.ts) (`incomeLines`, `tenancyIncome`)
  für Seite, Einnahmen.csv und Gesamtsicht; `paidCents`/`surplusPaidCents` bleiben nach Datum (tax-golden.json).
  Hinweise nur mit Betrag (`turnOfYear`, `turnOfYearOldLease`, `lateDecember` als Satz ohne Titel, `unallocatedPayment`,
  `possibleDeposit`, `formerYears`). Das Steuer-ZIP trägt `Einnahmen.csv` (`incomeCsv` in taxReceipts.ts, je `byTenancy`, eine Zahlung ohne Mietverhältnis als eigene Zeile, Zehn-Tage-Regel in beide Richtungen und „gezahlt“ nach Datum).
- **Zehn-Tage-Regel** (§ 11 Abs. 1 Satz 2 EStG, zwingend): Zahlung **und** Fälligkeit müssen in den zehn Tagen um den
  Jahreswechsel liegen (H 11 EStH; BFH IV R 309/84; tragend BFH X R 2/21). Mietfuchs kennt die Fälligkeit nur aus dem
  Gesetz (`bgb.rent-due-at-start`): **Mietverhältnis, das am 01.09.2001 nicht bestand** (§ 556b Abs. 1 BGB, die
  Januarmiete ist in jedem Land spätestens am 07.01. fällig): Am 22.12. bis 31.12. für Januar Gezahltes **zählt im
  Folgejahr** (`forwardCents`, dort `fromPreviousCents`, in Zeile 15/20), sofern der Januar-Abschnitt in der Frist fällig
  ist (Mietverhältnis spätestens ab 01.01.; bei Beginn im Januar nicht, solange der Server nicht mit Feiertagen rechnen darf, #290); eine Rücklastschrift folgt der
  zurückgenommenen Zahlung (`reversesPaidOn`); die Dezembermiete war Anfang Dezember fällig,
  Anfang Januar gezahlt bleibt sie im neuen Jahr (Zeile 25), `lateDecemberCents` = 0. **Mietverhältnis, das am
  01.09.2001 bestand** (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB, § 551 BGB a. F.: Monatsende; Vertragsdatum, sonst Beginn):
  nichts verschoben, nur beziffert (`forwardOldLeaseCents`, `lateDecemberCents`) mit dem Vorbehalt „nur wenn laut Vertrag
  am Monatsende fällig“. **Vereinbarte Fälligkeit** (#334, `Tenancy.rentDue`): „zu Beginn“ wie § 556b, „nach Ablauf“
  verschiebt nichts und wird nicht beziffert (die Texte der Bezifferung sprechen vom Altvertrag), ein fester Tag
  bis zum 8. verschiebt wie „zu Beginn“ (der verschobene Tag ist in jedem Land spätestens der 10.01., Test über alle
  Länder), sonst nur, wenn der nach § 193 verschobene Tag im Januar in der kurzen Zeit liegt und jeder Tag bis dahin
  `holidaysCheckedOn` ist (vor 1995 nie). Rückwärts wird bei vereinbarter Fälligkeit nichts beziffert (bekannte Grenze). Die Zahl der Tage steht im Register (`estg.short-period-days`, gefragt für das Jahr, zu dem die
  Zahlung gehört), auch für den Hinweis am Zahlungsdatum der Kostenposition (`tenDayWindow`). Das Mietkonto verschiebt
  nie, es bleibt beim Datum.
- **Vorauszahlungen**: `taxReport` führt `prepaymentSollCents` und `prepaymentSettlementCents`
  (aus der Abrechnung, bei Abschluss eingefroren, nie ein zweites Mal ausgelegt). Die Oberfläche
  erklärt einen Abstand, **ohne ihm eine Ursache zuzuschreiben** (Jahreskorrektur und
  unterschiedliche Grundmengen tragen beide bei).
- **Zeilen**: Nummern nur, wo der amtliche Vordruck sie belegt (2025: 11, 12, 33/34, 87/88; Zeile 21
  für 2023 bis 2025). **Die eine Tabelle ist `anlageVLines(year)`** ([client/src/anlageV.ts](../../client/src/anlageV.ts),
  #96, Durchsicht X5): Kopf, Einnahmen, Erhaltungsaufwand (55/56, verteilt 57 bis 72), 76 bis 78, je Jahr mit
  Fundstelle; ein nicht gelesenes Jahr ist `null`, ein nicht nachgesehener Block fehlt. `settlementLine` in taxView.ts
  liest daraus. Die Seite zeigt den Zufluss in
  zwei Teilen, die zusammen den Zufluss ergeben (`paidWithoutSettlementCents`,
  `settlementBalanceCents`), sonst zählte mancher den Saldo doppelt. Kopfzeilen am Mietmodell (#96):
  `costModels` zählt ganz/teilweise inklusiv und Pauschale; die Pauschale bei Zeile 20 ist Auslegung.
- **Erhaltungsrücklage** (#143, #96, Entwurf
  [2026-10-30-steuer-objekt-ruecklage-design.md](../superpowers/specs/2026-10-30-steuer-objekt-ruecklage-design.md)):
  Die Zuführung ist keine Werbungskosten (`ANLAGE_V_GROUP` = `null`, daneben `reserveContributionCents`); die
  **Entnahme** („Entnahme Erhaltungsrücklage“) ist Erhaltungsaufwand im Jahr der Ausgabe durch die Gemeinschaft (BFH
  IX R 19/24), eigene Gruppe „Erhaltungsaufwand“ vor „Verwaltung & Instandhaltung“ (deren Name steht in den
  Prüfsummen), sonst in allem wie „Nicht umlagefähig“ (Abrechnung, Zuordnung für die Steuer, Kürzung, lose Kostenart).
  An beiden gibt es kein Zahlungsdatum (`allowsPaidOn`, 400 am Server, außer beim Zeitraumwechsel eines alten Datums);
  ihr Jahr ist das angegebene Jahr der Zahlung, sonst das der Abrechnung (`outflowShares` ohne Sonderfall). Das
  Formular überträgt beim Umstellen auf die Entnahme das Jahr eines Datums vor `costItemBody` (`keepPaidOnYear`).
  Hinweise ohne Rechnung: `reserveSuspects`, `reserveWithdrawalSuspects`, `specialLevySuspects`.
- **Kopf der Anlage V** (#96 PR 2, Entwurf B): am Objekt `groundTaxFileNumber` (wie eingegeben, ≤ 40 Zeichen, angezeigt
  ohne Sonderzeichen) und vier Tage zu Kauf und Bau (Z. 7 ab 2025), am Mietverhältnis `relative` (gespeichert nur `true`,
  die Abrechnung liest es nicht); Schritte 0080/0081. `costModels.relativeTenancies` ist eine **Anzahl** und fehlt ohne
  Kennzeichen (Z. 10, Kz. 62); gezählt wird nur, wo im Jahr jemand wohnt (Wohnzwecke, keine Garage nach #135). Kopfzeilen und der gemeinsame Hinweis `acquisitionRelated` (§ 6 Abs. 1 Nr. 1a EStG, mit
  #262) rechnet client/src/taxView.ts aus Bericht und Objekt (`headerRows`, `acquisitionRelated`), kein Feld im Bericht.
  **Summe zur 15-%-Grenze** (#801 PR 7, [taxAcquisition.ts](../../server/src/taxAcquisition.ts)): Nur mit `buildingAcquisitionCostCents`
  am Objekt und in einem Jahr, das die Frist berührt, setzt die Route `/api/taxreport/:year` `acquisitionSum` an den
  Bericht; sonst fehlt das Feld und der Bericht ist byte-gleich (Vergleichstest in api-schaeden.test.ts). Gezählt werden
  `MAINTENANCE_CATEGORIES` brutto mit Vorzeichen (Gutschriften mindern, Rn. 67) **nach Leistung** (Tag der Arbeiten,
  sonst Leistungszeitraum, Zahlungsdatum, Abrechnungszeitraum; Rn. 63), ohne Positionen, die nur an Prüfung oder
  Wartung hängen (Rn. 60). Aus Schäden mit Ursache Dritter, Mieter oder Zufall `exemptCents` (Rn. 61, nur bei Nachweis;
  der Mieter als Dritter ist Auslegung), nie abgezogen; `installationCents` für Arbeiten der Art Einbau. Stufe `warn` ab
  `acquisitionWarnPercent` (Vorgabe 80) der Grenze, `over` darüber; der Hinweis nennt dann § 175 Abs. 1 Satz 1 Nr. 2 AO
  (Rn. 68). Die Berechnung der Steuer liest nichts davon.
  Die Frist läuft allein ab dem Eigentumsübergang (BMF-Schreiben vom 26.01.2026, Rn. 62) und endet nach §§ 187 Abs. 1,
  188 Abs. 2 BGB am Tag gleicher Zahl drei Jahre später; der Hinweis steht auch im Kalenderjahr danach, weil später
  bezahlte Arbeiten mitzählen (Rn. 63). Ist nur der Kaufvertrag eingetragen, rechnet er großzügig vier Jahre ab ihm,
  denn der Übergang liegt danach; ohne Datum kein Hinweis. Grenze und Zeitraum stehen im Register
  (`estg.acquisition-related`, Zeitregel `eventDate`: Beginn der Baumaßnahme), gelesen zum `LAW_AS_OF`.
- **Teilweise Eigennutzung** (#163, `splitForTax`, Entwurf
  [docs/superpowers/specs/2026-10-02-steuer-eigennutzung-design.md](../superpowers/specs/2026-10-02-steuer-eigennutzung-design.md)):
  jede Position in privat und abziehbar. Direkt zugeordnet ganz zu ihrer Einheit; nicht umlagefähig
  nach der Fläche der betroffenen Einheiten (BFH IX R 26/06); **umlagefähig mit dem Eigenanteil der
  Abrechnung**, damit beide dasselbe sagen, **außer** eine betroffene Einheit liegt außerhalb der
  Abrechnungseinheit: dann bei Schlüsseln über Wohnungen die Gebäudefläche, Hinweis mit Richtung des
  Abstands (`excludedAreaDifference`, Auslegung; `areaPrivateCents` zum Vergleich). Leerstand
  (`vacancy`) ist nicht privat. Nicht verteilt (`noBasis`): Fläche; nach Personen mit fehlender
  Personenzahl der eigenen Wohnung die Tage der Eigennutzung ganz privat (#1424), neben einer Einheit
  außerhalb erst nach Abzug ihres Teils nach Fläche (`ownPersonsOf`, #1585), beim Vorwegabzug je Seite und
  mit der Art des Tages; fehlt ihr auch die Fläche, ebenso, außer ein Mieter oder eine andere eigene Wohnung hat Personen (#1590). Bei Abschluss kommen die
  Eigenanteile aus dem eingefrorenen Stand, nur für Positionen mit unverändertem Betrag
  (`closedItemsChanged`). `abziehbar = Betrag − privat`; **der Überschuss rechnet mit
  `deductibleCents`**. Ohne Eigennutzung ändert sich keine Zahl (Invariante). „Nicht umlagefähig“
  lässt sich für die Steuer Einheiten zuordnen (`key: 'direct'`, `participantUnitIds`); die
  Abrechnung liest das nicht. AfA wird nur genannt; Schuldzinsen zählen, wenn sie als „Nicht umlagefähig“ erfasst sind
  (Sätze in shared/surplusYears.ts, #1209); § 82b EStDV unten; einen Nutzungswechsel (#259)
  rechnet die Übersicht nach Tagen (`taxUsage`, siehe Verteilen).
- **Verbilligte Vermietung** (#257, [cheapRent.ts](../../server/src/cheapRent.ts), Grenzen in `estg.cheap-rent`,
  [shared/law/estg.ts](../../shared/law/estg.ts)): Die ortsübliche Warmmiete steht **an der Wohnung**
  (`Unit.localRents`, Tabelle `unit_local_rents`, Staffel ab Monat mit Quelle und Datum), weil sie an Wohnung und
  Zeit hängt und über einen Mieterwechsel weitergilt; die vereinbarte Miete steht am Mietverhältnis. Quote je
  Mietverhältnis und Kalenderjahr = Entgelt / ortsübliche Miete derselben Monate (im angebrochenen Monat nach Tagen,
  `rateInMonth`). **Entgelt** = vereinbarte Kaltmiete (Soll; BFH IX R 7/20, Rz. 11) + gezahlte Umlagen (BMF-Schreiben
  vom 08.10.2004, BStBl I S. 933, Rz. 11; OFD Frankfurt, Rundvfg. vom 17.06.2025, Tz. 3): der Anteil des Mieters an
  den Kosten laut Abrechnung über genau das Kalenderjahr (heute gerechnet, der eingefrorene Stand führt keine
  Mieterzeilen), sonst das Soll der Vorauszahlungen; die Pauschale mit ihrem Soll. Verglichen wird in ganzen Cent,
  nicht über die Gleitkommaquote. Unter der Grenze von Satz 1 (`split`) wird gekürzt, darunter bis Satz 2 (`paid`)
  nur genannt (Totalüberschussprognose nach Verwaltungsauffassung), vor 2012 gar nicht (keine Fassung). „Mieter
  heizt selbst“ ohne Eintrag macht die Quote zur Untergrenze (`lowerBound`, keine Kürzung). **Zeit ohne Umlagen aus der Abrechnung**
  (#1423, #1452): Tage außerhalb der Abrechnung und die nach dem ersten vermieteten Abschnitt, denn nur ihn bucht sie. Vereinbarte
  Vorauszahlungen zählen dort von selbst mit ihrem Soll (`prepaidOutsideCents`), wie bei einer Wohnung, die das ganze Jahr außerhalb ist. Gibt
  es keine, nennt `unbilled` die Zeit, bis ein direkt gezahlter Betrag in ihr beginnt (auch 0 €; begann sie im Vorjahr, auch dort). Ausgesetzt
  wird die Kürzung nur, wenn die höchsten denkbaren Umlagen (ortsübliche Warmmiete dieser Zeit abzüglich dessen, was für sie schon zählt) eine
  Grenze erreichen; sonst höbe ein einziger Tag die ganze Kürzung auf. „Direkt gezahlt“ heißt an Dritte und zählt zur Vorauszahlung dazu; stehen
  beide an derselben Zeit, kann es dieselbe Zahlung sein, und die Karte nennt den Betrag (`directWithPrepaidCents`). **Was der Mieter direkt an
  Dritte zahlt** (IX R 7/20, Rz. 21; OFD Frankfurt, Tz. 3), steht am Mietverhältnis als Staffel je Monat
  (`Tenancy.directCharges`, Tabelle `tenancy_direct_charges`, derselbe Schritt 0066; Staffel, weil die Quote je Monat
  des Mietverhältnisses rechnet), geht nur ins Entgelt (`directChargesCents`), nie in Werbungskosten, Mietkonto oder
  Abrechnung, und hebt `lowerBound` auf. Eingetragen in derselben Karte wie die ortsübliche Miete. Fehlt für einen Monat der Wert, `incomplete`. **Kürzung je
  Position**: Umlagefähiges, das eine Abrechnung dem Mietverhältnis zubucht, mit seinem
  Anteil laut Abrechnung × (1 − Quote) (`settledShare`; der Anteil deckt schon seine Tage und folgt dem Schlüssel,
  Durchsicht von PR #422, S1); sonst (nicht umlagefähig) Betrag ×
  Gewicht (direkt 1, sonst Fläche über die betroffenen Einheiten, IX R 26/06, Auslegung) × Σ (1 − Quote) × Tage /
  Tage des Jahres. **Jede Position folgt der Abrechnung, die sie verteilt** (`billOf` in `taxReport`, #1604), wie beim privaten Teil (`splitForTax`):
  der des Hauses oder der getrennten der Heizung, mit deren Zeitraum und Tagen im Besitz. Eine eigene Heizperiode in der Abrechnung des Hauses zählt mit ihren Tagen (`heatingPeriodView`, #1608);
  getrennt, im Haus ab Januar oder ab Oktober abgerechnet ergibt dieselbe Kürzung (steuer-kuerzung-heizperiode.test.ts). Die Quote bleibt die des Steuerjahrs und nimmt neben einer getrennten
  Heizkostenabrechnung weiter das Soll der Vorauszahlungen, denn dem Haus fehlen dort die Heizumlagen. **Bestand ein Mietverhältnis nur im Zeitraum der Abrechnung, nicht im
  Steuerjahr**, zählt für seinen Anteil die Quote des nächstgelegenen Jahres im Zeitraum, in dem es bestand und eine feststeht (`quotesOf`, `otherYears`);
  gibt es keins, bleibt er ungekürzt, und Karte und Rechenweg sagen es. Das gilt auch für spät bezahlte umlagefähige Kosten eines anderen Kalenderjahrs (nicht umlagefähige folgen noch dem Jahr der Zahlung, #1631): Maßgeblich ist die Zeit, auf die die Kosten
  entfallen (BFH IX R 16/99; die Übertragung auf § 21 Abs. 2 ist Auslegung). Besteht das Mietverhältnis im Steuerjahr, bleibt es bei dessen Quote (Auslegung): § 21 Abs. 2 EStG bestimmt sie je
  Veranlagungszeitraum, und sie gilt für die Werbungskosten dieses Jahres (§ 11 EStG); nur wo sie fehlt, tritt die nächstgelegene an ihre Stelle. Stand im Jahr der Kosten eine andere
  Quote fest und ergäbe sie eine andere Kürzung, nennt ein Hinweis beides (`otherQuotes`), gerechnet nach Tagen je Jahr:
  im Rechenweg jeder Position, auf der Karte und im Druck ein Satz je Wohnung mit ihren Summen, erst ab 10 € Unterschied (`OTHER_QUOTE_CARD_CENTS`). Die Karte trennt den Teil anderer Jahre (`CheapRentUnit.earlier`), weil dessen Quote nicht für die Abschreibung gilt. Ebenso nach Fläche und Tagen, wenn die Abrechnung die Position nicht verteilt hat (`noBasis`, wie beim privaten Teil) oder
  ihr Schlüssel in der Besitzzeit nichts misst; ein Einzelbetrag bleibt bei seinem Mieter (#1441, Auslegung, `notes` an der Wohnung).
  Fehlt nur für die verbilligte Wohnung die Menge (kein Stand, kein Miteigentumsanteil, kein Einzelbetrag), ebenso; eine abgelesene 0 bleibt 0
  (`KeyUsage.missing`, #1451). Ebenso beim Schlüssel nach Personen die Tage eines gekürzten Mietverhältnisses, das im ganzen
  Zeitraum keine Person hat (`KeyUsage.unasked`, `OwnedShareInput.reduced`, #1617; die Frage von `basis.tenancy-no-persons`), nicht bei Gewerbe, Stellplatz,
  Lager und ohne Fläche. Die fehlende Zahl eines gewöhnlich vermieteten Nachbarn ändert nichts, und sänke die Summe der Kürzungen, bleibt es bei der Abrechnung.
  **Was die Abrechnung für eine Wohnung beim Vermieter führt, zählt mit dem Anteil der Abrechnung** (`HeldShare.aside`, #1458, Auslegung): nicht
  vereinbarte Kosten, vom Mieter selbst erledigte Arbeiten, Pauschale und Inklusivmiete, Tage nach dem abgerechneten Abschnitt. Der Schlüssel misst dort
  dasselbe wie beim Nachbarn mit Abrechnung, die Fläche nähme es den übrigen weg. Verbrauch außerhalb der Abrechnung zählt nach dem Zähler (#1454).
  **Eine Verteilung für alle:** `partsWithin` (ownedWindow.ts) legt jede Zeile der Abrechnung in Stücke je Wohnung, Mietverhältnis und Grund (`Piece`), und
  Anteil, Eigenanteil und Rest summieren nur diese Stücke. Wer einen Grund beim Vermieter ergänzt, ordnet ihn dort ein, sonst fehlt er in der Summe
  (invariant-steuer-anteile.test.ts); taxByDay.ts rechnet Tag für Tag dagegen.
  **`distribute` (ownedWindow.ts) vergibt jede Position genau einmal**, für den privaten Teil und die Kürzung zugleich (#1442, #1467, #1487 bis #1490,
  Auslegung). Jeder Abschnitt der Zeit wiegt so viel wie seine Tage, bei „nur Heizung“ seine Gradtage, und in jedem ergeben die Teile aller Einheiten von
  vornherein sein Gewicht; **gekappt oder aufgefüllt wird danach nichts**. Alle Tage ohne Einheit außerhalb zusammen folgen dem Verhältnis der
  Abrechnung. In jedem Abschnitt mit einer Einheit außerhalb geht deren Teil nach Fläche des ganzen Gebäudes, den Rest teilen die
  übrigen, auch der Eigenanteil, im Verhältnis der Abrechnung in diesem Abschnitt; trägt dort niemand etwas, nach Fläche. **Nach Personen** teilt die Abrechnung nicht je
  Abschnitt, sondern alle Personentage des Jahres, also auch hier (`placePersons`, #1592, #1593, Auslegung): Erst geht je Tag der Teil der Einheiten außerhalb nach Fläche ab, dann teilen alle
  Personentage der Besitzzeit, was übrig ist, beim Vorwegabzug auf der Wohnseite. Eine verschwindend kleine Einheit außerhalb ergibt so genau die Abrechnung. Wechselt nur die eigene Nutzung, beginnt nie ein neuer Abschnitt. **Eine eigene Wohnung zählt damit genau wie eine unentgeltlich
  vermietete** (#1529, Auslegung; vorher ging der Eigenanteil dort nach Fläche, eine Garage außerhalb hob also den Schlüssel für das ganze Haus auf). Wächter: invariant-steuer-vergabe.test.ts, ausgenommen Personen ohne Einheit
  außerhalb und ohne Kauf und ein fehlender Miteigentumsanteil: Dort steht der Eigenanteil laut Abrechnung fest. So ändert ein Tag mehr oder weniger nur seinen Teil. Vereinbarte Anteile
  zählen statt der Fläche, wenn **jede** Einheit der Position einen hat, auch 0 %, oder die eingetragenen schon 100 % ergeben, dann zählt ein leeres Feld als 0
  (`sharesAgreed`, #1497); fehlt sonst einer oder sind es ohne Verteilung über 100 %, gilt für alle die Fläche. Aus beiden gemischt ergäben sie nicht 1. Dasselbe gilt für den privaten Teil und die Kürzung, auch wenn die Abrechnung nichts verteilt. Verbrauch und Einzelbeträge
  ordnen selbst zu, dort zählt die ganze Zeit zusammen. Fehlt Wohnungen die Ablesung, bekommen sie den Rest des Hauptzählers, ohne Hauptzähler
  mindestens ihren Teil nach Fläche, auch wenn sie nicht verbilligt vermietet sind. Ein Zimmer, das an der Position nicht teilnimmt, folgt seiner Nutzung (#1488), ebenso eine
  Wohnung, die nicht teilnimmt, deren Zähler aber hinter dem Hauptzähler hängt. **Was die Abrechnung niemandem zuteilt, obwohl es verteilt werden soll** (alle
  Einheiten einer Seite außerhalb, zeitweise kein Gerät), teilen alle im Verhältnis ihrer Anteile, nur in einem Abschnitt mit einer Einheit außerhalb nach
  Fläche (`Piece.mark`). **Rest des Hauptzählers und Zwischenzähler** (#1509, Auslegung) vergibt die Anlage V selbst, auch wo die Abrechnung einen Teil
  als Eigenanteil führt: Bleibt der Rest beim Vermieter, geht er **ganz** nach Fläche und **bewohnten Tagen** an die Einheiten ohne Messwert, bei
  jeder Einstellung des Rests. Bewohnt heißt selbst genutzt oder vermietet, auch unentgeltlich und außerhalb der Abrechnung. Leere Tage zählen nicht: Eine leere Wohnung verbraucht kaum
  etwas, die Abrechnung zählt sie dort ebenfalls nicht (`ownRestShare`), und zu viel Abzug wäre der schlimmere Fehler. Hat keine von ihnen bewohnte Tage, oder fehlt keiner ein Messwert, geht er nach
  Fläche und Tagen an alle. Eine eigene Wohnung mit abgelesenem Zähler, der nicht hinter dem Bezugszähler hängt (`measuredElsewhere`), ist gemessen. **Hinter einem gewählten Bezugszähler** zählt eine
  ganzjährig ausgenommene Einheit am Rest nur, wenn sie dort genannt ist (Zähler dahinter oder Empfänger, `KeyUsage.apart`): Ob sie dahinter hängt, weiß niemand; der Rechenweg nennt sie. Am Hauptzähler des Hauses hängen alle, auch wenn der einzige Hauptzähler ausdrücklich als Bezugszähler gespeichert ist.
  **Ein Zwischenzähler, den der Vermieter trägt** (Ziel „Vermieter“, `landlordMore`, Stück `common`), ist nicht dieser Rest: Er misst Verbrauch, der erkennbar keiner Wohnung ohne
  Zähler gehört, und geht nach Fläche und Tagen, auch leeren, immer an **alle** Einheiten, auch an gemessene. **Rest und Zwischenzähler mit eigenem Schlüssel** (Fläche, Einheiten, Personen, eine Wohnung) vergibt
  `distribute` als eigene gedachte Position (`KeyUsage.keyed`), damit dort dieselben Regeln gelten wie überall, auch für Einheiten außerhalb (#163) und Zimmer (#1489). Geht der Rest im Verhältnis
  der Zähler, trägt ihn auch eine Einheit außerhalb nach ihrem Verbrauch (`KeyUsage.joined`). Eine Wohnung mit
  Zimmern ist keine Einheit außerhalb, nur ihre Zimmer zählen (#1453). **Ein Rest, der zu keiner Wohnung gehört**
  (Hauptzähler bei lauter abgelesenen Wohnungen, auch wenn er beim Vermieter bleiben soll, ein Zwischenzähler, den der Vermieter trägt, vereinbarte Anteile unter 100 %, Einzelbeträge für alle Wohnungen und
  Zeiten unter dem Rechnungsbetrag), geht nach Fläche und Tagen an alle beteiligten Einheiten (`placeLeftover`, #1509, Auslegung). Abziehbar ist davon nur der Teil der
  entgeltlich vermieteten; ganz abziehbar bliebe er auch in einem Haus, das niemand entgeltlich bewohnt. **Was erkennbar einer Wohnung gehört, folgt ihrer Nutzung**
  und geht nicht an alle: die Direktzuordnung, der Anteil einer leeren Wohnung, der offene Betrag neben einer Zeit ohne Betrag, der Verbrauch hinter dem Hauptzähler
  ohne eigenen Zähler oder mit einer Lücke. **Lassen
  Einzelbeträge etwas offen, und fehlt einer Zeit der Betrag**, geht der offene Rest nach Fläche und Tagen an alle Zeiten ohne Betrag (`openAmounts`, #1451, #1493,
  Auslegung): Eigennutzung ist privat, verbilligt Vermietetes gekürzt, Leerstand abziehbar. Es zählt das Mietverhältnis mit seinen Tagen, nicht die Wohnung; ein
  Betrag, den die Abrechnung nicht bucht, weil das Mietverhältnis in ihr keinen Tag hat, deckt nichts. Hat keine dieser Zeiten eine Wohnung mit Fläche, zu gleichen Teilen; fehlt die Fläche nur
  der eigenen, bekommt sie nichts, und der Rechenweg sagt es (`unsized`), ebenso beim Rest des Hauptzählers. **Beim Vorwegabzug** gehört eine Zeit, in der auf einer Seite
  niemand eine Menge hat (kein Gerät, 0 Personen, 0 m²), nach Fläche den Einheiten dieser Seite, nie der anderen (`KeyUsage.idle`, #1494). Gilt das im
  ganzen Jahr, verteilt die Abrechnung nichts; dann bildet `sidesOf` ihre Zeilen aus dem Vorwegabzug, damit es keinen Sprung zum Umbau am 31.12. gibt. Nach Personen gilt das auch, wenn dort jemand mit 0 Personen wohnt und daneben
  eine Wohnung leer steht oder die eigene 0 Personen hat. Nur eine Zeit, in der
  auf der Seite alle außerhalb sind, teilen sich die übrigen (#1490). **Liegt eine Einheit außerhalb, kommt erst der Vorwegabzug, dann die Fläche in der Seite**
  (`KeyUsage.sides`, #1442); im Kauf- oder Verkaufsjahr behält jede Seite ihren Betrag, auch wenn sich ihre Menge im Jahr ändert (#1519). **Wird ein Laden im Jahr zur Wohnung
  oder umgekehrt**, liegt der Betrag jeder Seite wie in der Abrechnung gleichmäßig auf den Tagen des Jahres, an denen es sie gibt; in der Besitzzeit zählen ihre Tage darin,
  gemessen an höchstens so vielen, wie die Besitzzeit hat, und zusammen auf die ganze Position gerechnet (`perDay` in `distribute`, #1528, Auslegung). Gibt es beide Seiten an jedem
  Tag der Besitzzeit, trägt so jede genau ihren Betrag, und mehr nur, wenn die andere zeitweise fehlt. Das gilt auch an Tagen mit einer Einheit außerhalb: erst der Betrag der Seite, darin Tag für Tag deren Teil nach Fläche. Den Rest teilt die Seite über den Umbau hinweg wie in der Abrechnung (`settleSide`); geteilt wird nur, wo eine Einheit hinein- oder hinausgeht. Die Läden teilen über alle Tage zusammen, an denen dieselben von ihnen außerhalb sind (`placeShops`, #1592); die Wohnseite nach Fläche oder Einheiten beginnt neu, sobald irgendeine Einheit hinein- oder hinausgeht, und weicht dann etwas von der Abrechnung ab. Tag für Tag wäre nicht vertretbar: Der Mieter des Ladens zahlt den Vorwegabzug, die Zahlung ist Einnahme. Tage, an denen niemand
  Personen hat, gehen auch neben einer eigenen Wohnung mit eingetragenen 0 Personen nach Fläche an alle (`KeyUsage.empty`, #1508); fehlt ihre Personenzahl, gelten sie weiter
  ganz als privat (#1424); an den übrigen Tagen hat dann niemand Personen, und eine zweite eigene Wohnung trägt ihren Teil nach Fläche (#1590). Ein abgeschlossener Stand ohne diese Angabe übernimmt sie aus der heutigen Rechnung (`billEntry`). **Überschneiden sich Mietverhältnisse**, zählt die Wohnung je Tag einmal, für das früher begonnene (`withoutOverlaps`, #1514); nach Personen
  zählen beide Haushalte wie in der Abrechnung. **Läuft ein Mietverhältnis nach einer Eigennutzung weiter**, führt die Abrechnung diese Zeit als Leerstand mit einer Person; die Anlage V zählt seine wirklichen
  Bewohner, auch 0 (`withoutPersons`, #1588; beim Vorwegabzug teilt dann jede Seite ihren eigenen Betrag; nur beim Rest des Hauptzählers nach Personen bleibt es bei der einen), und weicht dann vom gezeigten Eigenanteil ab; hat an einem Tag niemand im Haus Personen, bleibt es bei der einen. „Nur Heizung“ nach Personen geht nach Tagen und nicht nach Gradtagen, weil die Abrechnung es so verteilt. **Ohne Vorwegabzug gilt dasselbe für alle Einheiten der Position** (#1502, Auslegung): Tage, an denen
  niemand Personen hat, der Zähler einer Wohnung mit lauter Zimmern ohne Personen, der Rest des Hauptzählers oder ein Zwischenzähler, dessen Schlüssel niemanden misst; hat keine Einheit eine
  Fläche, zu gleichen Teilen. Ausgenommen sind Tage ohne Gerät (sie folgen den übrigen Anteilen) und Leerstand. Fehlt in einer nicht verteilten Position die
  Fläche der eigenen Wohnung, bleibt der private Teil offen, bis sie eingetragen ist (`unsplittable`). **Nach Verbrauch** zählt eine fehlende Fläche dort und bei allem, was zu keiner Wohnung
  gehört, mit der durchschnittlichen der übrigen (`estimatedAreas`, #1609), eigene wie fremde; eine vermutliche Garage (kein Anschluss, das ganze Jahr Stellplatz oder Lager, ohne Personen und nicht als Wohnung geführt) bleibt bei 0 m². **Ein Einzelbetrag, den die Abrechnung nicht bucht**, zählt im Kauf- oder Verkaufsjahr nur mit seinen Tagen in der
  Besitzzeit, wie ein gebuchter (#1501).
  Ein gebuchter zählt auch für die Tage, an denen die Wohnung außerhalb ist und der Mieter weiter dort wohnt. Wächter: invariant-steuer-vergabe.test.ts.
  Entgeltlicher Anteil der Wohnung = 1 − min(1, Σ (1 − Quote) × Tage / Tage des Jahres); Leerstand
  zählt als entgeltlich (Auslegung, im Rechenweg genannt). **Kauf oder Verkauf im Jahr** (#1161, #1167,
  [ownedWindow.ts](../../server/src/ownedWindow.ts)): Statt des Jahres zählt die Besitzzeit, vom Eigentumsübergang bis zum Ende
  des letzten eigenen Monats (`rentTransferMonth`), aus dem Objekt gelesen. Miete, ortsübliche Miete
  und Umlagen (`ownedCharges`, `monthFactor`; diese nur über die Monate der Kostentage, #1439) zählen in der Quote alle über ihre Monate, ein angebrochener nach Kalendertagen, auch wo
  der Anteil an der Position der Menge folgt: Der Nenner gewichtet jeden Monat gleich, nach Tagen (181/365 statt 6/12), Gradtagen oder
  Verbrauch gerechnet kippte die Quote ohne Änderung am Mietverhältnis über die Grenze (#1330). Über die Grenze entscheidet dort der
  ungerundete Wert, sonst täte es ein Rundungscent im Monat des Kaufs; Anzeige und Kürzung nehmen denselben (#1438). Ausnahme sind Einzelbeträge: Sie zählen
  zu den Tagen, an denen das Mietverhältnis läuft, auch denen außerhalb der Abrechnung, nur nicht deiner Eigennutzung; mit Leistungszeitraum nur in ihm (#1413, #1501). **Der private Teil zählt im Kauf- oder Verkaufsjahr ebenso nur
  in der Besitzzeit** (#1434, `ownedPartOf`), auch als Basis nach § 82b; abgeschlossene Abrechnungen behalten ihren Eigenanteil, nur die Steuer weicht ab und
  nennt den Zeitraum. Ein Einzelbetrag für die eigene Wohnung bleibt, wie er eingetragen ist; den Rest teilen die übrigen im Verhältnis ihrer Beträge in der Besitzzeit (`besideOwnAmount`, #1507). Ob ein Jahresbetrag den Teil der anderen Seite enthält, kann Mietfuchs nicht wissen: Kostenformular und
  Steuerseite sagen es (`costShareHint`, `ownedTaxHint`). **Dieser Zeitmaßstab ist eine Auslegung**; eine Fundstelle zum Kauf- oder Verkaufsjahr wurde nicht gefunden. Neu verteilt wird nicht: Ein gedachter Auszug am Übergang ließe die Wohnung leer stehen, und
  das verschiebt jeden Schlüssel anders. Jeder Empfänger der unveränderten Abrechnung zählt mit dem Teil seiner Menge in der
  Besitzzeit, das Verhältnis dieser Teile ist der Anteil an der ganzen Position. Die Menge ist, wonach die Abrechnung teilt
  (`keyUsageOf` in calc.ts, #1317, #1319, #1323, #1326, #1327): Tage mal Fläche, Einheiten oder Anteil, Personentage, Gerätetage, bei
  „nur Heizung“ Gradtage. **Nach Verbrauch** ist es der Verbrauch an genau diesen Tagen aus `consumptionInPeriod`, in der gemeinsamen
  Einheit und beim Kaltwasser samt Warmwasserzähler: beim Mieter an seinen Tagen, beim Leerstand an den leeren, beim Rest des
  Hauptzählers die Differenz zu den Wohnungszählern, soweit er Eigenanteil ist, dort und nicht noch einmal beim Vermieter (#1331). Welcher Teil das ist, ergeben die Tage ohne Messwert, die in der Besitzzeit liegen, mit derselben Regel wie in der Abrechnung (`ownRestShare`, #1469). Fehlen dem Hauptzähler wenige Tage, gilt sein hochgerechneter Rest, und das Hochgerechnete gehört zu den Tagen ohne Messwert, die er ausließ (`restWithin`, #1483). Diese Differenz kann in der Besitzzeit größer sein als im ganzen Jahr, wenn die Wohnungen vor allem davor oder danach verbraucht haben; sie zählt dann in voller Höhe, ein negativer Rest zählt als 0 (#1380). Auch einen Rest, den die Abrechnung nach Zählern, Fläche, Personen oder Einheiten verteilt (`meterRest`), bildet die Besitzzeit aus den Ständen an ihren Tagen und verteilt ihn dort nach demselben Maßstab; beim Vorwegabzug für Gewerbe zählt jede Seite mit ihrer eigenen Menge (#1418). Eine Direktzuordnung misst nur ihre Einheit; ausgenommene Tage anderer Einheiten zählen dort nicht (#1380). Zwischen zwei Ablesungen gilt gleichmäßiger Verbrauch. Der Zähler einer Wohnung mit
  Zimmern geht wie in `splitFlat` nach Fläche oder Personentagen auf sie. Wechselt eine Wohnung im selben Jahr zwischen „ausgenommen“ und
  „vermietet“, zählt jeder Abschnitt mit seiner eigenen Verteilbasis, der des ganzen Jahres: Ein Gerätetag oder ein Quadratmetertag zählt in der Besitzzeit, was er im Abschnitt der Abrechnung kostet, auch wenn Geräte davor ausgebaut wurden. **Die Aufteilung nach Tagen und Verbrauch in der Besitzzeit ist eine
  Auslegung**: § 21 Abs. 2 EStG regelt die Aufteilung in einen entgeltlichen und einen unentgeltlichen Teil, aber nicht, wie sich eine
  Jahresposition auf die Zeit vor und nach dem Übergang verteilt.
  Nur Einzelbeträge gelten für den Leistungszeitraum der Position; die übrigen Schlüssel verteilt die Abrechnung immer über das
  Jahr. Kosten nach dem Jahr des Verkaufs (auch bei Verkauf am 01.01.)
  folgen der Quote des letzten Jahres im Besitz (`lastOwned`, `quoteYear`; Auslegung), sonst bleibt es ungekürzt mit Hinweis. Umlagefähiges geht dabei nach dem Schlüssel seiner Abrechnung in
  der Besitzzeit (#1604), damit dasselbe herauskommt wie bei Zahlung vor dem Verkauf; liegt der Zeitraum ganz danach, nach Fläche und Tagen des letzten Jahres im Besitz (`later`).
  Welche Wohnungen zählen, sagt das Blatt jenes Jahres, nicht die Nutzung im Steuerjahr (Invariante: vor oder nach dem Verkauf bezahlt, dieselbe Aufteilung).
  Invariante: invariant-besitzzeit.test.ts, darin „jeder Tag“ mit einem Maßstab, der Tag für Tag unabhängig nachrechnet. Die Quote ist auf zwei Stellen abgeschnitten (S3); die Umlagen
  zählen ohne verrechnete CO₂-Erstattung (`recurringShareCents`, K4). Geprüft wird jede nicht selbstgenutzte Wohnung,
  auch eine vermietete außerhalb der Abrechnungseinheit (K3). Sie steht als `gratuitousCents` an Position, Kostenart, Gruppe und Summe, wird aus dem **abziehbaren** Teil
  genommen und darauf geklemmt, der private bleibt (keine Doppelkürzung); `deductibleCents` = Brutto − privat −
  unentgeltlich. Abgeleitete Zeilen (Betriebsstrom, CO₂-Erstattung), ein Abzug des Betriebsstroms, den die Ausgleichszeile aufhebt
  (selbst getragen oder verknüpft), und eine Heizposition `included` (Ausschnitte der Stromrechnung, die mit ihrem
  Gewicht gekürzt wird, #268) und Positionen ohne Fläche (`unallocated`) bleiben ungekürzt; die Ausnahme ist der Anteil einer
  Verteilung nach § 82b EStDV (`spread:`, unten), denn er ist der Werbungskostenanteil einer gewöhnlichen Position. Ein Abzug, der als dem
  Messdienst gemeldet gilt (`balance.reported`, Regel `deductionReported`), steht als eigene negative Position in der
  Steuer und wird wie jede Position gekürzt (Integrationsdurchsicht 0.13.0, M1). Die Übersicht.csv des Steuer-ZIP bekommt die Spalte „unentgeltlich“ nur mit
  einem unentgeltlichen Teil. Ohne Eintrag fehlt `cheapRent`, und keine Zahl ändert sich (Prüfsummen tax-golden.json).
  Invariante: invariant-steuer-verbilligt.test.ts.
  **Was belegt ist und was nicht** (nachgeschlagen am 29.12.2026, Volltexte nur, wo genannt). Belegt: die Grenzen von 50 und 66 % (§ 21 Abs. 2 EStG; Merkblatt des
  Bayerischen Landesamts für Steuern vom 05.12.2022, gelesen); dass Werbungskosten nicht abziehbar sind, soweit sie auf den unentgeltlichen Teil entfallen (BFH vom 05.11.2002,
  IX R 48/01, und vom 14.01.1998, X R 57/93, beide dort zitiert); die ortsübliche Marktmiete als Kaltmiete zuzüglich der umlagefähigen Kosten (R 21.3 EStR; BFH vom
  10.05.2016, IX R 44/15); die Fläche als Maßstab im gemischt genutzten Gebäude: Gebäudebezogene Aufwendungen, die keinem Teil eindeutig zugeordnet sind, werden
  „regelmäßig nach dem Verhältnis“ der Wohn- und Nutzflächen aufgeteilt (BFH vom 24.06.2008, IX R 26/06, gelesen; dort Läden und eigene Wohnung, alles einheitlich
  finanziert). Für Schuldzinsen ebenso „grundsätzlich“ BFH vom 01.04.2009, IX R 35/08 (Leitsatz 1, gelesen); im Fall selbst galt aber die Aufteilung des Kaufpreises im
  Vertrag (Leitsatz 2), das Urteil belegt also nur die Regel. Außerdem BFH vom 09.07.2002, IX R 65/00, und BMF vom 16.04.2004, IV C 3 - S 2211 - 36/04. Ein Urteil zu Kosten, die
  eine Abrechnung nach einem anderen Schlüssel verteilt hat oder nicht umlegt, fand sich nicht. **Auslegung ohne
  unmittelbare Fundstelle**: der nicht umgelegte Rest nach Fläche (gestützt auf § 9 Abs. 1 Satz 1 EStG, IX R 48/01, IX R 26/06 und IX R 35/08), eine Einheit außerhalb nach
  Fläche statt nach dem Schlüssel, und **die Quote als Durchschnitt des Jahres, wenn sich die Miete im Jahr ändert**. § 21 Abs. 2 EStG nennt weder das Jahr noch den
  einzelnen Abschnitt, und eine Fundstelle dafür oder dagegen wurde nicht gefunden. Beispiel: ortsübliche Miete unverändert, Quote 45 % bis Juni und 70 % ab Juli. Mietfuchs rechnet mit
  57,5 % und kürzt nichts, nennt aber die Totalüberschussprognose; je Abschnitt wären für das erste Halbjahr 55 % der Kosten nicht abziehbar. Gemittelt wird über die
  vermietete Zeit, im Kauf- oder Verkaufsjahr über die in der Besitzzeit (`averaged`; Rechenweg oder Karte sagen es, wenn ein Abschnitt allein unter
  66 % läge).
- **Jahr des Abflusses** (#255): Allein `outflowShares` ([outflow.ts](../../server/src/outflow.ts)) bestimmt es,
  Rangfolge `paidOn` (Datum der ganzen Zahlung), dann `taxYear`, dann Beginn des Zeitraums
  (`statedOutflowYear` in [shared/paidOn.ts](../../shared/paidOn.ts) für Formular und Schreibwege). Keine
  andere Stelle leitet ein Steuerjahr ab. **Ohne Datum gilt das Abrechnungsjahr** (bewusst, damit
  keine veröffentlichte Zahl wandert; Prüfsummen in outflow.test.ts). Ein Datum, das das wirksame
  Jahr ändert, `taxYear` widerspricht oder außerhalb Beginn − 1 bis Ende + 3 liegt, braucht
  `confirmPaidOn` (409 `question: 'paidOn'`), beim Aufteilen je Teil (`splitPaidOnQuestions`).
  Datierte Positionen und solche mit angegebenem Jahr behalten beim Zeitraumwechsel ihr Jahr (`keepsTaxYear`, #478).
  Die Jahre des **Abzugs** einer verteilten Position (§ 82b EStDV) nennt `deductionPlan` in derselben Datei, aufbauend
  auf diesem einen Jahr des Abflusses. Kein Datum bei
  `external`, an Zuführung und Entnahme der Erhaltungsrücklage (#96) und am Abzug beim Betriebsstrom (er folgt seiner
  Stromrechnung, Quelle `bill`, #267).
  Die Belegbuchung belegt es nie vor (Rechnungsdatum ≠ Zahlungsdatum), trägt aber bei einem Beleg mit Datum an jeder neuen Position, bei
  einer Teilung an jedem Teil, das Jahr der Zahlung als `taxYear`: das des Zahlungsdatums am Beleg, sonst das der Rechnung, gleich ob der
  Leistungszeitraum an der Zeile oder am Beleg steht (#1033, `bookingTaxYear`); sonst läge dieselbe Rechnung je nach Schreibort in zwei
  Jahren. Ohne jedes Datum, also von Hand erfasst, bleibt das Abrechnungsjahr, ebenso wo es kein Zahlungsdatum gibt (`allowsPaidOn`,
  etwa Hausgeld). Um den Jahreswechsel nennt die Vorschau die Zehn-Tage-Regel (`tenDayWindow`), bei einer
  Rechnung vom 18. bis 31.12. ohne Zahlungsdatum auch, dass der Tag der Zahlung entscheidet (`lateInvoice`). **Verknüpfen**: Ersetzen die Zeilen den
  Betrag ganz (Schätzung), übernimmt die Position das Jahr der Rechnung; ein eingetragenes `paidOn` bleibt. Kommen sie zu Zeilen anderer
  Belege und weicht das Jahr ab, fragt der Planer (`paidYearPatch`). Bestand ändert sich nicht. Teilzahlungen kommen mit
  #292 über dieselbe Funktion. Über alle Jahre ändert ein Datum weder Summe noch privaten Teil
  (invariant-steuer-summe-zahlungsdatum.test.ts).
- **Verteilung nach § 82b EStDV** (#262, Entwurf `2026-10-30-erhaltungsaufwand-verteilen-design.md`): Die Wahl steht
  an der Position (`spreadYears`, 2 bis 5, fehlend = nicht verteilen), das vorzeitige Ende (Abs. 2) am Objekt
  (`spreadRestYear`). **Die Jahre des Abzugs rechnet allein outflow.ts** (`deductionPlan`, Raten mit `planRates`),
  aufbauend auf `outflowShares`, das unverändert bleibt: Die Position fließt genau einmal ab, nur ihr Abzug reicht über
  bis zu fünf Jahre. `taxReport` verteilt **D = Betrag − privat** (Eigennutzung im Jahr des Abflusses Y0): Rate 1 in Y0,
  der Rest als `deferredCents`; in jedem Folgejahr eine abgeleitete Zeile `spread:<Position>:<Y0>` mit Betrag 0,
  `deferredCents` = −Rate, Kostenart, Gruppe und Einheiten der Position (`spreadFrom`). Je Zeile, Kategorie, Gruppe und
  Summe gilt Betrag = privat + unentgeltlich + verschoben + abziehbar. Raten nach `spreadRates` (Rest-Cent vorn), dazu
  der Bruttoanteil (`grossCents`, Zeile 57/59); mit Ende am Objekt trägt das Jahr des Endes den Rest, liegt es in Y0,
  wird nicht verteilt, liegt es davor, wirkt es nicht. **Verbilligte Vermietung**: jede Rate im Jahr ihres Abzugs mit der Quote dieses Jahres,
  gerechnet wie eine Position dieses Jahres über den Bruttoanteil, geklemmt auf die Rate (Anleitung zur Anlage V: Kürzung
  nur in 87/88). Die Folgejahre holt `taxReportFor` (`carriedRates`): je Y0 einmal der Bericht jenes Jahres mit
  `carried: false, received: false`, ohne verteilte Position gar nichts; eine Rate von 0 ergibt keine Zeile. Der Block
  `expenses.spread` (Zeilen 57 bis 72: `started`, `carried`, `thisYearCents`) und `spreadIgnored` (Wahl, wo nicht
  verteilt werden kann) sind Auskunft für die Seite. Die Übersicht.csv des Steuer-ZIP hat dann die
  Spalte „verteilt § 82b EStDV“ und die Raten aus Vorjahren als Zeilen ohne eigenen Beleg (`derivedTaxLines`), der Beleg
  liegt nur im Archiv des Jahres der Zahlung. **Oberfläche** (#262 PR 3, [client/src/taxSpread.ts](../../client/src/taxSpread.ts)):
  Spalte „verteilt“ (`showsDeferred`, der Betrag mit Wort statt Vorzeichen: „… in Folgejahre“, „… aus 2025“, die Übersicht.csv behält das Vorzeichen; die Tabelle ist am Handy gestapelt; die Kennzahl nennt „in Folgejahre verschoben“ und „aus Vorjahren“ getrennt, `deferredParts`), Satz an der Zeile, Block „Zu verteilender Erhaltungsaufwand“ mit den Zeilen 57 bis 72
  aus `anlageVLines` (ein Ursprungsjahr, das der Vordruck nicht mehr führt, ohne Nummer; D = 0 steht nicht darin), Hinweise `spreadConditions`
  (Warnung), `spreadCarried`, `spreadNothingDeductible`, `spreadIgnored`, und `acquisitionRelated` auch ohne Datum, wenn eine
  Verteilung beginnt; Lexikon `spread82b` (die Schritte tragen `term`). D = 0 ergibt in den Folgejahren bewusst keine Zeile.
  Im Kostenformular das Feld nur bei `allowsSpread` (`showsSpread` in costForm.ts), sonst schickt der Rumpf `null`; ein
  Wechsel der Kostenart leert die Wahl (`keepSpread`) und sagt es. Invarianten: invariant-steuer-verteilung.test.ts. Wo verteilt werden
  kann, sagt `allowsSpread` ([shared/spread.ts](../../shared/spread.ts)): „Nicht umlagefähig“ oder „Entnahme
  Erhaltungsrücklage“, Betrag über 0, kein Abzug beim Betriebsstrom, `external` erlaubt; sonst 400 (`requireSpread`),
  außer eine so gespeicherte Wahl bleibt unverändert stehen (krumm, nicht kaputt) oder der Wechsel des Zeitraums trägt
  sie weiter. Setzen, Ändern, Entfernen an einer gespeicherten Position und ein anderes Jahr an einer verteilten fragen
  nach (`spreadQuestions`, 409 `question: 'spread'`, bestätigt mit `confirmSpread`), nicht beim Anlegen und beim Wechsel
  des Zeitraums; beim Aufteilen einer gespeicherten Position einmal. Zahlungsdatum, Jahr der Zahlung und Verteilung
  fragen **in einer** Rückfrage (`askOnce`, `joinQuestions` in shared/paidOn.ts: alle Sätze, der Rat einmal am Ende,
  `question` das erste noch fehlende Kennzeichen); bestätigt wird jedes Kennzeichen für sich, das Formular schickt nach
  einer Rückfrage alle mit. Abgelehnt wird vor jeder Rückfrage, auch wenn ein anderer Teil der Rechnung die Wahl nicht
  tragen kann (`requireSiblingsSpread`). **Eine Wahl je Rechnung**: An einem Teil geändert,
  schreibt `syncSourceSpread` sie an alle Teile der Quelle, in derselben Transaktion (`afterReplace` der Sammlung).
  **Ein Jahr des Beginns je Rechnung** (Integrationsdurchsicht 0.14, S1): Flössen die Teile einer Quelle ohne Datum in
  verschiedenen Kalenderjahren ab (`partOutflowYears`), lehnt der Server eine Wahl ab (400, `spreadPartsRefusal` in
  shared/spread.ts: „Bitte tragen Sie das Datum der Zahlung an allen Teilen dieser Rechnung ein …, oder an allen dasselbe
  Jahr der Zahlung“), beim Aufteilen (`saveCostItemSplit`) und am Teil, wenn sich Wahl, Zahlungsdatum oder Jahr der
  Zahlung ändern (`requireSourceOneYear`); das Formular zeigt denselben Satz am Feld (`SpreadField`, `problem`, nur nach
  einer Änderung dieser Angaben) und vor der Rückfrage zum Aufteilen. Mit Verteilung und Jahr der Zahlung trägt beim
  Aufteilen jeder Teil dieses Jahr, auch einer in einem Kalenderjahr (`partTaxYear`). Beim Wechsel des Rhythmus bekommt
  jeder neue Teil einer verteilten Position ohne Zahlungsdatum ihr bisheriges Jahr der Zahlung als `taxYear`, ohne Frage
  (`spreadPinned`/`keptTaxYear` in db/periodChange.ts); die Vorschau nennt es, wo ein Teil dadurch als verschoben steht. Bewusste Grenze: Jeder Teil wird für sich auf
  den Cent verteilt, die Raten eines Jahres können deshalb um bis zu (Zahl der Teile − 1) Cent von denen der ganzen
  Rechnung abweichen; Summe und Jahre stimmen.
  Die Übernahme aus dem Vorjahr leert sie (carryOver.ts). Die Abrechnung liest beide Felder nie.
  **Ende aus dem Verkauf** (#1521): Bei „verkauft“ gilt das Jahr des Übergangs (`spreadEndYears` in
  shared/archive.ts), wenn kein früheres eingetragen ist, das nicht vor der Zahlung liegt (`spreadEndFor` entscheidet je Position), abgeleitet und nicht gespeichert, damit es auch für schon archivierte Objekte und nach
  „Wiederherstellen“ stimmt. Übertragen, selbst genutzt, sonstiges und das Ende der Vermietung ohne Archivieren ändern keine Zahl;
  laufen dort Anteile weiter, warnt `spreadAfterEnd` (`spreadWithoutRental`, wenn im Jahr keine Wohnung vermietet ist).
  In den Jahren nach dem Verkauf sagt `spreadEndedBySale`, wohin die Rate ging. Ein eingetragenes Jahr nach dem Verkauf wirkt nicht:
  Satz 1 lässt keine Wahl (auch H 21.1 EStH, kein Übertrag in ein anderes Jahr). Erst nach dem Jahr des Verkaufs oder der Übertragung
  Bezahltes wird nicht verteilt (`gone` in `SpreadEnds`), ein Schluss aus Abs. 1 (BFH X R 81/92, Rn. 16), mit Warnung.
  **Ende am Objekt** (#262 PR 4): `spreadRestYear` (1900 bis 2200, sonst 400) fragt beim Setzen, Ändern und Entfernen
  nach, wenn sich der Abzug einer verteilten Position dadurch ändert (`spreadRestQuestions` in shared/spread.ts,
  `requireSpreadRest` in repository.ts, 409 `question: 'spread'`, bestätigt mit `confirmSpread`); das Formular
  (Stammdaten, „Objekt bearbeiten“ unter „Für die Steuer (Anlage V)“, `SpreadRestField`) zeigt das Feld nur mit einer
  verteilten Position oder einem gespeicherten Jahr und stellt dieselbe Rückfrage. Liegt das Ende im Jahr der Zahlung, nennt der
  Bericht die Position in `spreadRestBeforeStart`; ein Ende davor wirkt auf die Position nicht (Durchsicht S2). Hinweise `spreadRest`, `spreadRestBeforeStart`;
  bei einem Wechsel weg von der Vermietung (`usageLeftRentalUnits`) während einer Verteilung ohne Ende in diesem Jahr ein
  Satz im Hinweis `usageChangedInYear` (`spreadUsageChangedText`, Durchsicht K2). Erbfall nach BFH IX R 31/19
  (Rest beim Erblasser); R 21.1 Abs. 6 Sätze 2 und 3 EStR 2012 gelten danach als überholt. Schenkung als Auslegung
  gekennzeichnet (wie Abs. 2; FG Münster 4 K 422/15 E, ein Vorbehaltsnießbrauch, lehnt die Übertragung auf einen Einzelrechtsnachfolger ab).
- **Gesamtsicht über alle Objekte** (#96 PR 3, Entwurf Teil C, [taxOverview.ts](../../server/src/taxOverview.ts)): `GET
  /api/tax/overview?year=`, installationsweit wie Belege und Backup. Je Objekt **ein** `taxReportFor` (derselbe Bericht
  wie `/api/taxreport`, die Rückgriffe der Verteilung mit `received: false`) und daraus dieselben Felder: Einnahmen =
  Zeile 32 (`received.totalCents`, Zeilen aus `incomeLines`), Werbungskosten nach Raten (`deductibleCents`, dazu privat,
  unentgeltlich, `deferredCents`), Rücklage, Überschuss `surplusReceivedCents`, Soll zum Abgleich; nie `paidCents` oder
  `surplusPaidCents`. Typ `TaxOverview` in shared/types.ts (Auslegung gegen den Entwurf: beide Seiten brauchen genau
  diesen Typ, wie `TaxReport`). `hasRental` = Mietverhältnis im Jahr, Einnahmen nach Zeile 32 oder abziehbare
  Werbungskosten (Leerstand, R-C); eine Zahlung, die nach der Zehn-Tage-Regel ins andere Jahr gehört, zählt nicht
  (§ 11 Abs. 1 Satz 2 EStG). Nur dann eine laufende Nummer, in der Reihenfolge der Objekte, und nur diese Objekte zählen
  in `totals` (Summe der sichtbaren Beträge). Ein Objekt ohne steht neutral da, ohne Aussage über die Pflicht zur
  Anlage V. Scheitert ein Bericht, trägt die Zeile die Meldung und zählt nicht in die Summe; ab ihr bekommt kein Objekt
  mehr eine Nummer, bis der Fehler behoben ist. Oberfläche: Karte „Alle Objekte {Jahr}“ zuletzt auf der Steuerseite, erst ab zwei
  Objekten, nicht im Druck ([client/src/taxOverview.ts](../../client/src/taxOverview.ts)). Invariante I4:
  invariant-steuer-gesamt.test.ts (auch die Schranke von einer Sekunde bei zehn Objekten mit Verteilung).
- **Überschuss über die Jahre** (#1100, [surplusYears.ts](../../server/src/surplusYears.ts), Typen in shared/surplusYears.ts): `GET
  /api/tax/overview/years`, installationsweit wie die Gesamtsicht. Je Kalenderjahr von `firstYearOf` (frühestes Jahr aus
  Zahlungen, Zahlungen auf Forderungen, Zeitraum, Jahr der Zahlung und Zahlungsdatum der Kostenpositionen, ein Jahr Luft
  davor; nicht der Beginn eines Mietverhältnisses, das trüge nur führende Nulljahre; Angaben vor `PLAUSIBLE_FROM` 1950
  zählen nicht) bis zum laufenden **genau `taxOverview`**, gerechnet nach `readData` (in der Schlange nur gelesen); daraus je Objekt `cells` nur für Jahre mit `hasRental` oder
  Fehler (`incomeCents`, `deductibleCents`, `surplusCents`) und `totals` nur für Jahre, in denen eines davon dasteht
  (Summe wie `totals` der Gesamtsicht, `failed` nennt Objekte mit Fehler). Führende Jahre ohne Betrag (0 € Einnahmen und
  0 € Werbungskosten, nur ein Mietverhältnis) fallen je Objekt und in der Summe weg; ein Nulljahr danach und ein Jahr mit
  Fehler bleiben. Nach dem Jahr der Archivierung fallen nur Jahre ohne jeden Betrag weg (§ 11 EStG: Eine späte Zahlung zählt,
  wann sie zufließt, #1144). Nichts wird neu gerechnet. `format=csv` mit
  `scope=property` (`?property=`) oder `scope=all` (JSON ist installationsweit und übergeht `scope`), Kopfzeile `SURPLUS_CSV_HEADER` in der Zusage
  (export-zusage.test.ts, docs/daten-backup.md); Veränderung zum Vorjahr aus `surplusRows` (shared, dieselbe wie im
  Fenster). Tests: api-steuer-gesamt.test.ts (centgenau gegen `/api/taxreport/:year` und `/api/tax/overview?year=`),
  invariant-steuer-gesamt.test.ts (Zufallsbestände, Objekt mit Fehler).
- **Verschiebung anzeigen** (`shiftNotes`, nur Auskunft): Jede Position trägt `outflow`; liegt das
  Jahr außerhalb der Kalenderjahre ihres Zeitraums, heißt sie verschoben (`settlementPeriod`,
  `movedOut`), und jede Verschiebung steht auf jeder Seite genau einmal. `unstatedCount` nur, wo das
  Formular ein Datum anbietet (`allowsPaidOn`). Eine Heizposition unter eigener Heizperiode nimmt
  ihren Zeitraum aus der Heizperiode (`plantRules`), nie aus dem Schlüssel.
- **Betriebsstrom: die Stromrechnung zählt genau einmal** (#268): Heizposition `included` und Abzug
  sind Ausschnitte derselben Rechnung. `operatingPowerBalance` rechnet je Steuerjahr **C = Σ Abzüge −
  Σ Heizpositionen `included`**, mit Vorzeichen und ohne Klemme, als abgeleitete Zeile
  `operating-power-balance:<Jahr>` beim Allgemeinstrom. Der Abzug steht im Jahr seiner Stromrechnung
  (#267); ein verknüpfter Abzug nimmt den Heizanteil aus dem Teil seiner Heizposition
  (`foreignHeatQuota`, dafür löst `taxReportFor` Verweise über alle Positionen des Objekts auf). Der
  private Teil folgt dem Heizanteil, ohne zuordenbare Anlage der Gebäudefläche (Auslegung). Ein Abzug
  ohne Verweis bei einer Anlage mit Messdienst gilt als dem Messdienst gemeldet und zählt nicht, außer der
  Vermieter hat am Abzug „nicht gemeldet, selbst getragen“ angegeben (#270, `operatingPowerReported`,
  Regel in `deductionReported`); dann zählt er wie ohne Messdienst. Ohne Angabe bei Kesseltausch mit
  beiden Anlagen: `operatingPowerAmbiguous`, mit Angabe nie. Negativer Allgemeinstrom ohne Kennzeichnung bleibt
  (`unmarkedPowerCredits`). Invariante S1: privater Teil über alle Jahre gleich, wo immer Rechnung,
  Abzug und Heizposition stehen.
