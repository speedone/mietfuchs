# Mietkonto, sonstige Forderungen, Hauswart

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Sonstige Forderungen (#1035)

Entwurf: docs/superpowers/specs/2026-12-19-forderungen-design.md. Eine Zahlung der Art `tenantClaim` trägt die Bestimmung
`designatedClaim` (`kleinreparatur:<Position>`, Form in [shared/claims.ts](../../shared/claims.ts)), Pflicht, nie mit Monat
oder Baustein. **Der Bestand trennt sie**: `Stock.payments` liest alle anderen Arten, `Stock.claimPayments` nur diese
(zwei Leser in `STOCK_READERS`). Tilgung, Mietkonto, Abrechnung, offene Posten, Anschreiben, „als bezahlt markieren“ und die
Mieteinnahmen der Steuer sehen sie deshalb nicht; `readPayments` im Repository liest alle.

- **Stand** ([tenantClaims.ts](../../server/src/tenantClaims.ts), `tenantClaimsView`, `GET /api/tenant-claims?property=`): je Forderung
  Betrag (`tenantCents` der Kleinreparatur), Zahlungen und offen; `stale` sind Zahlungen, deren Ziel fehlt (bleiben gebucht).
  Offen unter 0 ist zu viel gezahlt (etwa nach einer später erfassten früheren Kleinreparatur desselben Jahres): Mietkonto
  und Zahlungsfenster sagen „zu viel gezahlt, zu erstatten“ („Erstattung anlegen“: negative Zahlung derselben Art), die Aufstellung zum Auszug nennt es als Schuld des Vermieters
  und rechnet es gegen offene Forderungen (bewegt kein Geld), und es hält den Ordner („Kann weg“) wie eine offene Forderung.
  `GET /api/payments` liefert beide Arten, `GET /api/bank/tenant-claims` die Forderungen aller Objekte für den Kontoauszug.
  Eine Zahlung aus einer Verrechnung der Kaution (`depositPaymentIds`) trägt in `payments` `fromDeposit` (#1083); Mietkonto
  und Unterlagen sagen dann „mit der Kaution verrechnet“ (`claimRowView` in client/src/tenantClaimsView.ts).
- **Prüfen** (`claimDesignationProblem` in repository.ts, ebenso `planBankLinks`): Bestimmung in gültiger Form, Ziel
  vorhanden und am Mietverhältnis der Zahlung.
- **Kontoauszug** (bank/match.ts): gelb, wenn der Betrag genau dem offenen Rest genau einer Forderung entspricht und nicht
  Soll oder Teil davon ist; reserviert wie eine Nachzahlung (`readBankState`); Regel 4 übernimmt Art und Bestimmung einer
  erfassten Forderungszahlung. `openTenantClaims` liefert auch zu viel gezahlte (offen unter 0): Ein Ausgang in genau
  dieser Höhe ist gelb die Erstattung (Art Forderung, vor dem Guthaben der Abrechnung, nicht bei „Kaution“ im Zweck oder
  in Höhe der nach dem Auszug liegenden Kaution). Regel 4 gilt auch für Ausgänge und steht dort vor allem anderen; eine
  erfasste Erstattung (negative Forderungszahlung) wird gelb verknüpft (`existingPayment`), nie neu angelegt. Im Client
  bietet `targetOptionsFor` „Forderung“ beim Ausgang nur mit einer zu viel gezahlten Forderung am Mietverhältnis an, und
  „Für Forderung“ zeigt beim Eingang nur offene, beim Ausgang nur zu viel gezahlte (`claimDesignationOptions`).
- **Steuer**: `received.smallRepairCents` zählt die Zahlungen auf `kleinreparatur:` eines Mietverhältnisses des Objekts im
  Jahr ihres Datums, auch wenn die Position fehlt (`smallRepairIncome`).
- **Aufbewahrung**: Zahlungen auf Forderungen verlängern die Frist, offene Forderungen halten den Ordner.
- **Nummer** (#1250, Tabelle `claim_numbers`, shared/claimNumber.ts): je Mietverhältnis und Bestimmung, weil auch die
  Kleinreparatur ein Schreiben bekommt. Die Zeile einer gelöschten Forderung bleibt, `GET /api/claim-numbers` nennt sie als
  vergeben. Im Kontoauszug zählt `Nr. <Nummer>, ` vor einem erkannten Zweck zu diesem; allein nennt nur die eigene Form
  `F-JJJJMMTT-hhmmss` eine Forderung, denn eine „12“ steht auch in „Miete 12/2026“.
- **Gespeicherte Forderung** (#900, Tabelle `tenant_claims`, `Stock.tenantClaims`, Prüfungen in
  [db/tenantClaims.ts](../../server/src/db/tenantClaims.ts)): Art `damage` | `key` | `arrears` | `other`, Tag, Betrag (> 0), Grund
  (Pflicht), wahlweise ein Schaden desselben Objekts, `taxable` (Vorgabe ja), Notiz; Bestimmung `forderung:<id>`. Routen
  `POST /api/tenant-claims`, `PUT`/`DELETE /api/tenant-claims/:id` (Mietverhältnis bleibt; Löschen mit Zahlungen 409).
- **Mietrückstand aus einem anderen Programm** (`arrears`): nur, solange das Objekt kein Mietkonto führt (keine positive
  Mietzahlung, `keepsRentLedger`), mit der Angabe aus #1119 außerhalb der Monate, die das Konto **dieses Mietverhältnisses**
  führt (`monthsLedBefore`), sonst 409; fängt das Mietkonto später an, trägt die Forderung `superseded`, ihr offener
  Betrag ist 0, sie zählt nirgends. **Zahlbar nur mit der Angabe am Objekt** (`payable`, gefragt über `takesPayment` in
  shared/claims.ts, sonst 400): dann Zahlung, Kontoauszug, Raten und Verrechnung der Kaution. Mit Buchungen darauf bleibt die Art
  (409), und die Angabe lässt sich nicht zurücknehmen, auch nicht durch Verschieben der Wohnung (`heldArrearsText`, 409).
  Löste ein Schreiben (Miete, Kontoauszug, Mietende, Umzug) sie nachträglich ab, stünden ihre Buchungen ohne Forderung da und
  der Rest nirgends: `keepingArrears` in db/rentElsewhere.ts lehnt es am Ende der Transaktion mit 409 ab, aber nur, was dieses
  Schreiben ablöst; Backup und Rücksprung prüfen es nicht.
- **Kaution**: eine Verrechnung mit Zweck „Schaden“ oder „Sonstiges“ und `designatedClaim` legt eine gebundene Zahlung der
  Art `tenantClaim` an (db/deposits.ts, wie Miete und Abrechnung); `readDepositEntries` liest die Bestimmung von dort. Zweck
  „Mietrückstand“ nimmt nur eine zahlbare `arrears` und wird dann keine Mietzahlung (sonst zählte sie zweimal); ohne sie
  geht bei einem Objekt mit der Angabe höchstens, was aus geführten Monaten offen ist (`guardApplied`).
- **Steuer** (`claimIncome` in shared/claims.ts): eine `arrears` immer in `arrearsClaimCents` (eigene Zeile, Jahr der Zahlung,
  höchstens enthaltene Umsatzsteuer nur als Hinweis); sonst `forderung:` steuerbar oder fehlend in `received.claimCents` (Zeile 32,
  in `totalCents`), nicht steuerbar in `claimsNotTaxedCents` (nur Hinweis). Grund: Ersatz von Werbungskosten ist Einnahme
  im Jahr des Zuflusses (§ 8 Abs. 1, § 11 Abs. 1 EStG), auch über die Kaution (BFH IX R 48/96); echter Schadensersatz für
  einen Wertverlust, der nicht beseitigt wird, ist keine Einnahme (außer nach einer AfaA), das entscheidet der Vermieter an
  der Forderung. Eine Verrechnung der Kaution (`depositPaymentIds`) zählt immer, gleich wie `taxable` steht (BFH IX R
  48/96, Leitsatz 2, Rn. 15). Nie in
  der Umsatzsteuer (echter Schadensersatz ist kein Entgelt).
- **Objekt**: `guardUnit`, `guardTenancyMove` und `crossPropertyViolations` kennen `damage_id` wie die Kleinreparatur.
- **Verjährung** (#1071, [shared/claimLimitation.ts](../../shared/claimLimitation.ts), `TenantClaimView.limitation`, nur
  solange offen über 0 und nicht abgelöst): Schaden und Schlüssel `return`, sechs Monate (`bgb.return-claims-months`,
  § 548 Abs. 1 BGB) ab `Tenancy.returnedOn` („Wohnung zurückerhalten am“, Spalte `returned_on` ohne Bedingung, Schritt
  0160; Form und „nicht vor dem Einzug“ prüft `guardTenancy`, read.ts liest nur ein gültiges Datum), sonst ab dem
  Mietende, ohne beides kein Datum; Ende über `eventPeriodEnd` (§§ 187, 188), ohne § 193. Kleinreparatur und Sonstiges
  `either`: beide Daten, zusätzlich das Jahresende drei Jahre nach dem Jahr der Forderung (§§ 195, 199,
  `bgb.regular-limitation-years`); erinnert wird an das frühere (§ 548). Mietrückstand `regular` ohne Datum (je Monat
  verschieden). **Hemmung und Neubeginn (§§ 203, 204, 212) kennt Mietfuchs nicht**: das früheste denkbare Ende, die Sätze
  sagen „sofern nicht gehemmt“. In „Demnächst fällig“ und im Kalender die Art `claimLimitation`
  (`claimLimitationItems` in upcomingDeadlines.ts; Fenster wie die übrigen, abgelaufen bis `CLAIM_LIMITATION_LOOKBACK_DAYS`
  (90) zurück; `upcomingOf` reicht die Forderungen aus `onStock(…, 'tenantClaims:<Objekt>')`), Titel „Forderung verjährt,
  <Wohnung>“ ohne Mieter und Betrag, Mieter und Forderung nur mit Namen.
- **Schreiben an den Mieter** (#1071): nur Oberfläche (client/src/claimLetter.ts, `ClaimLetterDrawer`), aus der Antwort von
  `GET /api/tenant-claims`; keine Route, nichts gespeichert.

## Mieter mit Hauswarttätigkeiten (#830)

Am Mietverhältnis `caretakerTasks` (je Eintrag Art `Gebäudereinigung`, `Straßenreinigung` oder `Gartenpflege`, ab
und wahlweise bis Monat, shared/caretaker.ts; Tabelle `tenancy_caretaker_tasks`), an der Kostenposition
`doneByCaretaker` (`cost_item_caretaker`) und am Mietverhältnis `caretakerFees` (Staffel je Monat wie die direkt gezahlten Kosten,
`tenancy_caretaker_fees`, Schritt 0116). Ohne Angabe rechnet alles wie vorher (Golden-Tests unverändert).

- **Rechtslage, gelesen am 05.12.2026** (gesetze-im-internet.de, BGH-Leitsätze): Umlegbar sind nur Kosten, die dem
  Eigentümer laufend **entstehen** (§ 556 Abs. 1 BGB, § 1 Abs. 1 Satz 1 BetrKV). Fiktive Kosten nach § 1 Abs. 1 Satz 2
  BetrKV gibt es nur für Sach- und Arbeitsleistungen **des Eigentümers** (BGH VIII ZR 41/12 vom 14.11.2012: dann die
  fiktiven Kosten eines Dritten ohne Umsatzsteuer). Die eigene Arbeit des Mieters ist keins von beidem: Für ihn entsteht
  nichts, also trägt er die Kostenart nicht. **Dass sein Anteil beim Vermieter bleibt** und nicht auf die übrigen fällt,
  ist eine Auslegung nach dem Grundsatz zum Leerstand (BGH VIII ZR 159/05) und dieselbe Regel wie „nicht vereinbart“;
  nicht ausdrücklich entschieden. Die Vergütung ist Hauswartkosten nach § 2 Nr. 14 BetrKV (Vergütung, Sozialbeiträge,
  geldwerte Leistungen), soweit nicht Instandhaltung, Instandsetzung, Erneuerung, Schönheitsreparaturen oder
  Hausverwaltung; diese Anteile sind nachvollziehbar herauszurechnen, ein pauschaler Abzug genügt nicht (BGH VIII ZR
  27/07 vom 20.02.2008). Soweit der Hauswart Arbeiten nach § 2 Nr. 2 bis 10 und 16 erledigt, dürfen deren
  Arbeitskosten nicht zusätzlich angesetzt werden (§ 2 Nr. 14 a. E.). Die Verrechnung mit der Miete ist eine
  **Vereinbarung** der Parteien (Verrechnungsabrede), keine einseitige Aufrechnung.
- **Abrechnung** (`caretakerParts` in calc.ts): **Nur an einer markierten Position** (`doneByCaretaker`, Durchsicht
  M2): Die Kostenarten umfassen mehr als die Tätigkeit (Nr. 8 und 9: Gebühren der Gemeinde, Glasreinigung,
  Ungezieferbekämpfung, Baumschnitt einer Firma), und nach § 1 Abs. 1 BetrKV entfällt nur, was durch die Eigenleistung
  nicht anfällt. Der Haken steht im Formular nur, wenn ein Mieter des Objekts die Arbeit im Zeitraum erledigt
  (`caretakerTenancies` in client/src/costForm.ts), kommt beim Übernehmen aus dem Vorjahr mit und fällt bei jedem Wechsel
  der Kostenart weg (auch zwischen zwei Tätigkeiten). **Nur für die Tage der Tätigkeit** (Durchsicht M3, `caretakerDays`): ganz erledigt wie „nicht
  vereinbart“ ohne Zeile, sonst bleibt die Zeile und der Anteil der Tage (`raw × Tage/abgerechnete Tage`, #1476: Tage, an denen die
  Wohnung nicht zur Abrechnung gehört, zählen in beiden nicht) geht als
  `LandlordReason` `notAgreed` an den Vermieter, mit dem Schritt „abzüglich Hauswarttätigkeit“ im Rechenweg. Hinweis
  `caretaker.exempt` (Stufe `hint`) nennt Position, Tage und Betrag. Steht er zugleich in `notAgreedTenancyIds`, gilt
  der Eintrag der Position (nur `allocation.not-agreed`). „Hauswart“ selbst trägt er weiter. Die übrigen Mieter tragen
  dasselbe wie ohne ihn, bis auf einen Restcent (Invariante).
- **Vergütung wird nicht von selbst verteilt**: Hinweis `caretaker.fee` nennt die Summe im Zeitraum (`rateInMonth`,
  Teilmonate nach Tagen; über der Miete den verrechneten Teil und den Rest, der getrennt ausgezahlt wird) und erinnert, sie als Position „Hauswart“ zu erfassen; gibt es keine, sagt er es, gibt es eine
  und hat der Mieter Tätigkeiten, nennt er die Regel der Nummern 2 bis 10 und 16. Lohn, Minijob, Anmeldung und Abgaben
  prüft Mietfuchs nicht, nur als Satz.
- **Mietkonto** ([caretaker.ts](../../server/src/caretaker.ts)): Die Vergütung ist eine **gedachte Mietzahlung** im Schnappschuss
  (`withCaretakerOffsets` in `snapshotOfPeriod`, Kennung `hauswart:<Mietverhältnis>:<JJJJ-MM>`, `caretakerOffset: true`,
  Monat bestimmt, Tag der Erste bzw. der Einzug; **höchstens das Soll des Monats** samt Stellplatz als eigenem Posten (#829),
  Durchsicht S1, `caretakerFeeInMonth`, ohne Kaltmiete, Pauschale und Stellplatzmiete wie angegeben), damit Mietkonto, Auszug, Erinnerung, Steuer und Abrechnungsreife
  dieselbe Tilgung lesen. Erst ab dem Beginn der Erfassung (`ledgerStartOf` über die erfassten Zahlungen); ohne erfasste
  Mietzahlung im Objekt gibt es keine, und sie zählt nie für den Beginn der Erfassung (`isRecordedRent`) und nie für
  `ledgerInUse`. **Ausnahme: ganz verrechnete Monate** (#915, `fullyOffset` in caretaker.ts): Tilgt die Vergütung die
  ganze Forderung eines Monats, war nichts zu erfassen. Solche Monate unmittelbar vor dem Beginn des Kontos (bis zum
  Mietbeginn zurück) bekommen ihre Verrechnung, und `ledgerStartOf` beginnt das Konto dieses Mietverhältnisses mit dem
  ersten davon, sobald ihre Verrechnung in den Zahlungen steht (der Beginn der Erfassung im Objekt bleibt); ohne erfasste
  Mietzahlung im Objekt bekommen nur solche Monate eine. Reicht das nicht bis zum Mietbeginn, trägt die Zeile
  `ledgerStartOffset`, und „Geführt ab“ nennt die Verrechnung statt der ersten erfassten Mietzahlung. Vorher hing die zugeflossene Miete davon ab, ob ein anderer
  Mieter im Objekt früher Zahlungen erfasst hatte: allein im Objekt, Einzug 15.04., Vergütung bis Juni über der Miete,
  erste Überweisung im Juli, fehlten April bis Juni in der Steuer, und wessen Vergütung die Miete immer übersteigt, hatte
  nie Einnahmen. Ein nur teilweise verrechneter Monat davor beendet die Suche (ob der Rest kam, weiß niemand). Geprüft in
  calc-hauswart.test.ts („#915 …“) und der Invariante X9 f in invariant-steuer-zufluss.test.ts. **Danach läuft sie bis `end` bzw. Dezember, auch über Monate ohne erfasste Zahlung** (Integrationsdurchsicht
  0.22, geprüft und bewusst so): Die Abrede wirkt je Monat, ob erfasst wird oder nicht, und wer eine Vergütung über dem
  Soll hat, zahlt nie etwas. An erfasste Zahlungen bindet sie nur der Beginn. Endet das Mietverhältnis für den Vermieter
  (Verkauf), endet auch die Verrechnung mit dem Übergang (`rentTransferFrom`, siehe „Verkauftes Objekt“). `RentLedgerRow.caretakerOffsetCents`, `RentStatementPayment.caretakerOffset` (Auszug: „verrechnet mit
  der Vergütung für Hauswarttätigkeiten“).
- **Steuer**: Die verrechnete Vergütung zählt als zugeflossene Miete (Aufrechnung mit fälliger Gegenforderung ist eine
  Leistung, H 11 EStH mit BFH vom 19.04.1977, BStBl II S. 601; für die Verrechnungsabrede bei Miete kein eigenes Urteil
  gefunden, also **Auslegung**), als Werbungskosten nur über die erfasste Position „Hauswart“.
  **In jedem Monat, auch vor dem Beginn der Erfassung** (#924, `caretakerOffsetsForTax` in caretaker.ts): Für jeden Monat
  des Kalenderjahres im Mietverhältnis mit verrechnetem Betrag, den die Zahlungen des Schnappschusses nicht als
  Verrechnung führen, bildet `taxReport` eine Verrechnung nur für die Steuer (Kennung `hauswart-steuer:<Mietverhältnis>:<JJJJ-MM>`,
  sonst wie oben, mit `asOf` nur bis zum Stichtag). `receivedIncome` tilgt sie gegen das ganze Mietverhältnis (nicht
  gegen das geführte Konto; bestimmt und höchstens das Soll, landet sie in ihrem Monat) und bucht sie in dieselben
  Zeilen samt Umsatzsteuer; ein Mietverhältnis nur mit ihr hat eine Zeile. `paidCents` und Zeile 32 zählen sie mit, so
  bleibt Zeile 15/18 + 20 + 25 + 21 = `paidCents` − `forwardCents` + `fromPreviousCents`. Vorher hing die Steuer eines
  Mieters an der ersten erfassten Zahlung eines anderen (Kaltmiete 500 €, Verrechnung Januar bis März 500 €, ab April
  400 €: 1.500 € ohne Zahlung im Objekt, 400 € mit einer Zahlung des Nachbarn am 03.12., 5.100 € mit einer am 03.01.;
  richtig 5.100 €). **Mietkonto, „Geführt ab“, Monate als bezahlt, Kontoauszug und `ledgerInUse` bleiben unverändert**
  (Entscheidung): Dort ist die Verrechnung an den Beginn der Erfassung gebunden, und ohne Erfassung stehen die Monate
  weiter offen bzw. nicht erfasst. Das Soll der Steuerübersicht bleibt das des Mietkontos (nur geführte Monate). Der
  Hinweis „Zahlungen fehlen“ (`tenanciesWithoutPayment`) zählt sie nicht als erfasste Zahlung (Durchsicht M1): Ein
  Mieter, der nur einen Teil verrechnet und dessen Überweisungen fehlen, bleibt „ohne Zahlung“; still ist er nur, wenn
  jede dieser Verrechnungen ihren Monat ganz tilgt (`fullyOffset`, #915). Geprüft in calc-hauswart.test.ts („#924 …“) und invariant-steuer-zufluss.test.ts
  (Variante „spaeter erfasst“: Zahlungen erst ab einem zufälligen Monat; das Orakel bildet die fehlenden Verrechnungen
  selbst, X9 a liest sie ausdrücklich nicht, nicht in den Prüfsummen).
- **Stichtag** (Durchsicht M1): Der Schnappschuss bildet die Verrechnung bis Dezember; `rentLedger`, `rentStatement`,
  `ledgerRows`, `taxReport` und `computeSettlement` lassen mit `asOf` die späteren fallen (`caretakerOffsetsAsOf`), die
  Routen der Steuer geben `today()` mit. **Anfangs- und Endsaldo behalten sie** (`balanceOwn` in `tenancyAccount`,
  Gegenprüfung): Der Saldo führt das Soll bis zum 31.12., und die Kautionsaufstellung nimmt ihn als Schuld; ohne die
  Verrechnung derselben Monate stünde dort zu viel.
- **Kontoauszug** (Durchsicht S2, `bankLedgerOf` in index.ts): Das Soll für den Vorschlag am Betrag ist das Soll des
  Monats abzüglich seiner Verrechnung; `designationChangesNothing` liest die Zahlungen samt Verrechnung aus dem
  Schnappschuss des Jahres, in dem der Umsatz liegt.
- **Bekannte Grenzen**: Wer die Vergütung getrennt auszahlt, trägt sie nicht ein (sonst stünde sie doppelt). Weitere
  Arbeiten (etwa Mülltonnen bereitstellen, Durchsicht K2) sind bewusst keine eigene Tätigkeit: Nr. 8 umfasst vor allem
  Gebühren der Gemeinde, die der Mieter trotz der Arbeit trägt; eine solche Absprache bleibt außerhalb von Mietfuchs. Geprüft in calc-hauswart.test.ts, der Invariante „Hauswarttätigkeit
  verschiebt nur zum Vermieter“ in calc.test.ts und api-hauswart.test.ts.

## Mietkonto

`rentLedger`: Kaltmiete + Vorauszahlung (+ Heizstaffel, Pauschale) ergeben das monatliche Soll, im angebrochenen
Monat anteilig (`rateInMonth`, die Zeile trägt `share`; das Soll je Bestandteil aus `monthSoll` in shared/monthRate.ts).
**Tilgung nach § 366 BGB aus [rentAllocation.ts](../../server/src/rentAllocation.ts), fortlaufend ab Beginn des Mietverhältnisses**
(#281, Entwurf docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md): Monat laut Verwendungszweck
(`payments.designated_month`), sonst zuerst offene Vorauszahlungen, dann Kaltmiete und Pauschale, je die ältesten
zuerst (BGH VIII ZR 84/17 Rn. 56/57); Rücklastschrift nimmt die jüngste Zuordnung zurück. Mit Monat
(#1532) macht sie eine Zahlung ungeschehen, am selben Tag nach den Zahlungen: Ab ihrem Tag gilt die Verteilung ohne diese,
davor bleibt alles stehen, und ihre Teile sind der Unterschied. Welche: der genau gleiche Betrag (zuerst eine noch ganze Zahlung), sonst eine, die
den Monat nennt, sonst eine, die ihn getilgt hat, je die jüngste (`returnedPart`; nach einer abgeschlossenen Abrechnung selten auch ein
positiver Teil). Beispiel mit 150 € Vorauszahlung und 700 € Kaltmiete, Juni und Juli ohne Monat bezahlt, die Junimiete geht danach
zurück: Juni 700 €, Juli 150 €, wie bei einer Junimiete, die nie kam; nennt die Julimiete den Juli, ist genau der Juni offen. calc.ts liest Status und
Salden nur über `monthCoverage` und `openingBalance` (`tenancyAccount`), keine zweite Regel; rentAllocation.ts
importiert nichts aus calc.ts (Zyklus; Wächter in rentAllocation.test.ts). Die Steuer liest dieselben Teile mit demselben
`ledgerTenancy` (`income.received`, siehe Steuer; Kreuz-Invariante X9 a in invariant-steuer-zufluss.test.ts).

- **Kaltmiete erst ab einem späteren Monat eingetragen** (#1297): Geld aus der Zeit davor findet dort keine Forderung und
  deckt spätere Monate, ein Rückstand bleibt so verdeckt. **Die Verteilung ändert das nicht.** Eine Regel „Geld von vor dem
  ersten Eintrag tilgt keinen Monat ab dort“ wurde verworfen: Am Datum ist die vergessene Kaltmiete nicht von der Zahlung
  am 20. für den Folgemonat, einem Einzug mitten im Monat oder einem vorausgezahlten Quartal zu unterscheiden. Sie machte
  Mieter, die immer gezahlt haben, zu Schuldnern und änderte vergangene Steuerjahre. Stattdessen rechnet `rentGapFor` sie
  als zweite Rechnung (`allocateRentPayments(…, knownFrom)`); der Unterschied im Rückstand ist die Warnung
  `possiblyMoreCents`, die in keiner Summe steht. **Sie ist eine Schätzung, keine Obergrenze**: Die fehlende Kaltmiete selbst
  zählt nicht mit, hat der Mieter schon in der Lücke zu wenig gezahlt, ist mehr offen; deshalb nie „bis zu“. **Wann sie kommt** (`rentGapMatters`): Zwei Monatsmieten
  Unterschied allein trennen nicht, ein Quartal voraus ergibt drei. Deshalb zählt zuerst als Vorauszahlung, was aus der
  Zeit ohne Eintrag nach der ersten eingetragenen Kaltmiete für diese Monate übrig bleibt; der Rest muss zwei Monatsmieten
  erreichen. Zu Unrecht warnt sie noch, wer in einer langen Lücke deutlich weniger zahlte und dann mehrere Monate voraus.
  Ganz ohne eingetragene Kaltmiete gibt es keinen Betrag, nur die Fenster von Erinnerung und „Stand heute“ nennen die Lücke (`rentGap`).
  Invariante: verteilt wird wie vorher (invariant-tilgung.test.ts gegen `rentAllocationMain.ts`).

- **Mieten in einem anderen Programm** (#1119, `properties.rent_elsewhere_from`, Entwurf
  docs/superpowers/specs/2026-12-22-mieten-anderswo-design.md): Der Schnappschuss hängt den Monat M an jedes Mietverhältnis
  (`rentElsewhereFrom`), `ledgerTenancy` beendet das Konto mit M − 1. **Wer fragt, ob ein Monat geführt ist, nimmt
  `isTrackedMonth`/`isTracked`, nie nur „vor dem Beginn“**; `rentElsewhereOf` sagt, ab wann (`from: null`: nie eine Miete
  erfasst, dann ist kein Monat geführt). **Ein Monat ab M ist nie offen**; er zählt nur, soweit
  eine eigene Zahlung ihn tilgt (`AllocationTenancy.elsewhere`). Eine Zahlung mit Datum ab M und genanntem Monat ab M tilgt nur
  diesen, ohne Monat erst Rückstände vor M, dann den Monat ihres Datums; der Rest ist kein Guthaben (`isUnclaimedElsewhere`).
  M setzt nur der Server (rentElsewhere.ts: nach dem letzten getilgten Monat, je Zahlung höchstens der ihres Datums), damit
  das Setzen keine Zuordnung und keine Summe der Einnahmen ändert; Mietsoll und `sollYearCents` bleiben. Eine `arrears` mit
  Datum in den geführten Monaten ist abgelöst, eine von davor nicht (`arrearsSuperseded`). Invariante: mieten-anderswo.test.ts.
- **Verkauftes Objekt** (#1161, `rentTransferMonth` in shared/archive.ts): Archiviert als „verkauft“ oder „übertragen“,
  bekommt jedes Mietverhältnis im Schnappschuss `rentTransferFrom`, den ersten Monat des Erwerbers. `untilTransfer` beendet das
  Konto dort mit der Mechanik von #1119. Rückstände davor bleiben offen und tilgbar; eine Zahlung danach tilgt erst sie, dann
  den Monat ihres Datums bis zum Vertragssoll, der Rest ist `rentTransfer.unclaimedCents`, kein Guthaben. „Selbst genutzt“,
  „sonstiges“ und ein fehlender Grund ändern nichts: Dort bleibt der Vermieter derselbe, oder wir wissen es nicht, und ein
  zu Unrecht verschwundener Rückstand wäre schlimmer als ein sichtbarer.
  - **Recht**: Vermieter bleibt der Veräußerer bis zur Eintragung (§ 566 Abs. 1, § 873 Abs. 1 BGB); vorher fällige
    Ansprüche behält er, danach fällige hat der Erwerber (BGH 03.12.2003, VIII ZR 168/03). Im Innenverhältnis gebühren die
    Nutzungen beim Kauf schon ab der Übergabe dem Käufer (§ 446 Satz 2 BGB), wiederkehrende Erträge anteilig nach Tagen
    (§ 101 Nr. 2 BGB). Die Klausel „Besitz, Nutzungen und Lasten“ regelt nur das Innenverhältnis und tritt die Miete nicht ab
    (BGH 02.07.2003, XII ZR 34/02, unter 2 c). Gegenfall: Gehen laut Vertrag „sämtliche Rechte und Pflichten“ über, sind auch
    die Mieten abgetreten, der Veräußerer bleibt aber Vertragspartner (OLG Düsseldorf 02.02.2017, I-24 U 103/16);
    die Mieten ab dem Stichtag kann er dann nicht mehr fordern. Der Verkäufer kann den Käufer aber zum Einzug ermächtigen (BGH 19.03.2014, VIII ZR 203/13, nur nach Berichten).
    Deshalb folgt das Konto dem Übergang, nicht der Eintragung: Es zeigt, was dem Vermieter bleibt, und Miete, die bis zur
    Eintragung noch bei ihm eingeht, ist weiter erfassbar. Mit Vorbehaltsnießbrauch bleibt der Übergeber Vermieter
    (§ 1030 Abs. 1, § 567 BGB); dann ist Archivieren falsch, die Rückfrage sagt es.
  - **Übergangsmonat**: ganz beim Veräußerer, wenn seine Miete am Tag des Übergangs gesetzlich fällig war (dritter Werktag,
    `rentDueOn`), sonst ganz beim Erwerber; der 30.06. und der 01.07. ergeben so dasselbe. Der Tagesausgleich ist Sache des
    Kaufvertrags. Miete „nach Ablauf“ wird gleich behandelt (Vereinfachung).
  - **Abrechnung**: Kein Saldo ändert sich ohne Wahl. Offen sein können nur Vorauszahlungen vor dem Übergang; danach gelten sie
    laut Vertrag als gezahlt, denn auch was der Mieter dem Erwerber zahlt, zählt (`assumedBy: 'acquirer'`). Der Hinweis
    `prepayment.transfer` sagt es; wer den laufenden Zeitraum abrechnet, regelt der Kaufvertrag. Für Nachgezahltes gilt das
    Größere aus zwei Rechnungen, streng (`asIfKept`) und angenommen, die zweite gedeckelt auf den Eingang nach dem Abschluss.
  - **Tilgung danach**: ohne genannten Monat zuerst der Rückstand (§ 366 Abs. 2 BGB); die Karte nennt den Betrag (`olderCents`)
    und den Weg über „Für Monat“.
  - **Steuer**: Zufluss wie bisher. Eine Zahlung Ende Dezember ohne genannten Monat zählt im Jahr des Eingangs: Die
    Zehn-Tage-Regel braucht den Januar als Monat, und den kennt das Konto dann nur aus „Für Monat“. Die Kürzung bei
    verbilligter Vermietung zählt nur die Besitzzeit (steuer.md). Jahre ganz nach dem Übergang ohne Eingang zählen nicht als Vermietung, und die Vergütung
    des Hauswarts wird danach nicht mehr verrechnet.
  - Invariante: verkauftes-objekt.test.ts (Summe der Zahlungen, danach nichts offen, davor wie ohne Archivierung).
- **Geführt ab** (`recordingStart`/`ledgerStart`/`ledgerTenancy` in rentAllocation.ts, eine Stelle für Mietkonto und
  Steuer): Monatserster der frühesten erfassten Mietzahlung des **Objekts** (nur positive; eine Rückzahlung an den Mieter
  legt den Beginn nicht fest, #914), frühestens der Mietbeginn; hat das Objekt
  keine Mietzahlung, zählt das angezeigte Jahr für sich. Fehlende Erfassung ist keine Nichtzahlung; ein Objekt beginnt
  die Erfassung einmal, ab dann gilt jeder Monat, und dieselbe Zahlung tilgt in jeder Ansicht dieselben Monate. Monate
  davor sind für Tilgung, Salden, Rückstand, Abrechnungsreife und `prepayment.arrears` weder Soll noch offen (Status
  `notRecorded`); das Soll der Zeile (Steuer) bleibt. `ledgerStart` steht an der Zeile, wenn er aus einer Zahlung stammt
  und nach dem Mietbeginn liegt. Endsaldo = Anfangssaldo des Folgejahres gilt ab dem Jahr von `ledgerStart`.
  **Dauerauftrag zum Monatsende** (Integrationsdurchsicht 0.14, M1; `ledgerStartOf`), entschieden **je
  Mietverhältnis**: Beginnt sein Konto im Monat M und liegt seine erste eigene positive Mietzahlung in den letzten
  `estg.short-period-days` Tagen von M (Fassung des Jahres von M + 1), beginnt das Konto mit M + 1, wenn es vor M begann,
  nicht in M endet, zu Beginn des Monats fällig ist (§ 556b, `rentDueAtStartOf`), an jenem Tag keine seiner Zahlungen
  einen Monat laut Verwendungszweck trägt und es in den ersten ebenso vielen Tagen von M + 1 nicht zahlt (eine verspätete
  erste Zahlung, danach pünktlich). Die Zeile trägt dann `ledgerStartPaidOn`. Unabhängig von der Reihenfolge der
  Zahlungen. Sonst galt M als offen, jede Zahlung tilgte den laufenden statt des folgenden Monats, nach dem Auszug stand
  ein falscher Rückstand, und die Zehn-Tage-Regel griff nie. Kehrseite: Wer zu Beginn der Erfassung den laufenden Monat
  erst ab dem 22. zahlt und auch im Folgemonat erst nach dem 10., steht einen Monat voraus; dagegen hilft der
  Verwendungszweck an der ersten Zahlung. Orakel: invariant-mietkonto.test.ts (FIFO ab M + 1).
  **Für das Objekt** (#925, `objectStartsLater`): Ist jede positive Mietzahlung im ersten erfassten Monat M des Objekts
  nach dieser Regel die Miete von M + 1 (jedes zahlende Mietverhältnis beginnt mit M + 1), ist M im Objekt nicht erfasst,
  auch bei den übrigen; sonst stand ein Mieter ohne Buchung in M mit M im Rückstand, nur weil ein anderer früh überwiesen
  hat. Dafür nehmen `ledgerStartOf`, `ledgerStart`, `ledgerTenancy`, `caretakerOffsets` und `designationChangesNothing`
  die Mietverhältnisse des Objekts mit. Vorsichtig: Eine Zahlung ohne Mietverhältnis, ein unbekanntes Mietverhältnis und
  ein Mietverhältnis, das in M endet, halten M geführt. **Nur, wenn die Miete des übrigen Mietverhältnisses für M vor der
  ersten Zahlung des Objekts fällig war** (Durchsicht M1, K4): Es begann vor M und zahlt zu Beginn des Monats
  (`dueEarlyInMonth`, wie die Regel je Mietverhältnis). Ein Altvertrag mit Miete nach Ablauf zahlt M erst in M + 1, ohne M
  stand nach dem Auszug ein Guthaben von einer Monatsmiete; ein Einzug in M behält seinen angebrochenen Monat. Die Zeile
  trägt `ledgerStartObjectPaidOn` (Tag der ersten Zahlung des Objekts), die Oberfläche nennt ihn statt „erste erfasste
  Mietzahlung“. `recordingStart` selbst bleibt M (`fromPayment` gilt weiter).
  **Genannte Monate vor dem Beginn** (#911, `withNamedMonths`, nach der Regel zum Dauerauftrag): Nennt eine eigene positive
  Mietzahlung laut Verwendungszweck den Monat unmittelbar vor dem Beginn des Kontos und liegt er im Mietverhältnis, beginnt
  das Konto **dieses Mietverhältnisses** mit ihm, Monat für Monat zurück, solange der vorige genannt ist. Fall: erste
  erfasste Zahlung am 10.02. „Miete Januar“; vorher tilgte sie den Februar (Bestimmung wie keine), und ein danach von Hand
  oder über „Monate als bezahlt erfassen“ erfasster Februar stand als Guthaben von einer Monatsmiete da, auch in allen
  Folgejahren. Jetzt zählt sie für den Januar, und der Februar ist offen, bis er erfasst ist. Nie für das Objekt (die
  Nachzahlung eines Mieters für den Dezember öffnet den Dezember der übrigen nicht), nie über eine Lücke (ein nicht genannter
  Monat dazwischen bliebe sonst offen) und nie vor dem Mietbeginn; dort wirkt die Bestimmung wie bisher wie keine und steht
  in `designatedOutside`. Die Zeile trägt dann `ledgerStartNamed`, und die Anzeige sagt „Eine erfasste Mietzahlung nennt
  diesen Monat im Verwendungszweck“ statt „erste erfasste Mietzahlung“ (ledgerView.ts). Tests: markPaid.test.ts und
  calc-mietkonto-uebertrag.test.ts („#911“).
  **Genannter Folgemonat** (#913, Teil der Regel zum Dauerauftrag): Nennt eine Zahlung am Tag der ersten eigenen Zahlung
  laut Verwendungszweck M + 1, sperrt das die Regel nicht mehr, sondern trägt sie; die Zeile trägt dann `ledgerStartNamed`
  und `ledgerStartPaidOn`, und die Anzeige sagt „Die erste erfasste Mietzahlung vom 28.01.2025 nennt diesen Monat im
  Verwendungszweck“. Fall: erste erfasste Zahlung am 28.01. „Miete Februar“; vorher stand der Januar mit einer Monatsmiete
  offen, während dieselbe Zahlung ohne Monat ihn „nicht erfasst“ ließ. **Alle übrigen Bedingungen gelten weiter** (letzte
  Tage von M, Fälligkeit zu Beginn, Mietverhältnis vor M begonnen und nicht in M endend, keine Zahlung in den ersten Tagen
  von M + 1): Eine Zahlung am 02.01. „Februar“ ist eine Vorauszahlung, ebenso die erste Zahlung „Februar“ am 05.01., wenn
  ein anderer Mieter des Objekts am 03.01. die Erfassung begann, und bei einem Altvertrag mit Fälligkeit nach Ablauf des
  Monats ist der 28.01. die Januarmiete. Dort still „nicht erfasst“ verschwiege der Januar einen Rückstand (eine erste
  Fassung des Zweigs tat das). Eine Zahlung Anfang M + 1 hält M auch bei genanntem M + 1 geführt: Sie ist dann am ehesten
  die Miete von M und tilgt ihn; „nicht erfasst“ machte sie zum Guthaben. Nennt eine Zahlung jenes Tags M oder einen späteren
  Monat als M + 1, bleibt M geführt. `designationChangesNothing` (bank/monthEffect.ts) vergleicht deshalb nur den Beginn,
  nicht `paidOn`/`named`: Am 28.01. ändert „Februar“ gegenüber „ohne Monat“ kein Geld, und der Kontoauszug fragt nicht.
  **Folge bei bestehenden Daten**: Wer den früher als offen angezeigten Januar nach einer Zahlungserinnerung nachgezahlt
  und die Nachzahlung ohne Monat erfasst hat, sieht jetzt ein Guthaben in Höhe der Nachzahlung; mit dem Monat „Januar“ an
  ihr greift #911, und das Konto ist ausgeglichen (ebenso eine Nachzahlung „Dezember 2024“ nur zusammen mit „Januar“, sonst
  läge eine Lücke dazwischen). Tests: calc-mietkonto-uebertrag.test.ts, markPaid.test.ts und invariant-mietkonto.test.ts
  („#913“, Bestände aus `followingMonthFirst` in testing/rentStock.ts, eigener Zufallsstrom).
- **Jahr mit Übertrag**: `openingBalanceCents` (01.01.) und `closingBalanceCents` (31.12.), Endsaldo(Y) =
  Anfangssaldo(Y+1). Ein Monat zählt Teile mit Datum bis zum 31.12. (eine Dezemberzahlung für Januar deckt den
  Januar), `paidLaterOn` nennt die spätere Deckung. `paidYearCents` und `balanceCents` bleiben das Jahr allein
  (Kontoauszug), `arrearsCents` ist der mahnfähige Rückstand fälliger Monate **über alle Jahre**. Ein Mietverhältnis
  ohne Tag im Jahr mit offenem Saldo steht in `carriedOnly`. Wer jeden Monat genau das Soll zahlt, sieht dieselben
  Zahlen wie vor #281 (Orakel server/testing/fifoLedger.ts, invariant-mietkonto.test.ts).
- **Abrechnungsreife nur Anzeige** (E5): Offene Vorauszahlungen eines abgerechneten Zeitraums (erteilt = abgeschlossen
  mit `sentAt` bis zum Stichtag, oder Frist abgelaufen) zählen in `notDemandableCents` mit Grund (`inStatement`,
  `creditedAsPaid`, `deadlinePassed`), nicht in `arrearsCents`; Kaltmiete und Pauschale nie. Die Tilgung fragt nie
  nach Frist oder Versand. Die Abrechnungen kommen als `statements` aus der Route ([ledgerStatements.ts](../../server/src/ledgerStatements.ts)
  baut sie aus Schnappschuss und Abschlüssen; Heizvorauszahlung bei Weg d über `separateOwner`); ohne sie keine
  Klassifikation (Tests, Regression). **Stichtag der Reife ist auch in einer vergangenen Jahresansicht heute** (`asOf`,
  Praxistest vor 0.22; vorher der 31.12. des Jahres, Entwurf E5): Die offenen Posten daneben sind von heute, und eine
  Vorauszahlung, die „Gezahlte ansetzen“ in die Nachzahlung gelegt hat, stand sonst in Kopfzahl, Rückstandsliste und Auszug
  des Vorjahres zugleich als Rückstand. Status und Gezahltes der Monate bleiben beim 31.12.; verglichen wird die Anrechnung
  dann mit dem bis heute Gezahlten, und nicht einzeln einforderbar ist nur, was am 31.12. offen und bis heute nicht gezahlt
  ist; was seither einging, bleibt zum 31.12. Rückstand (Durchsicht S1). Die Rückfrage beim Archivieren misst den Rückstand am Übergang, die Reife mit
  `maturityAsOf` aber heute (`rentArrearsUntil`). **Bekannte Grenze** (Durchsicht, Befund 5, bewusst so): Eine Zahlung nach
  Abrechnungsreife tilgt weiter zuerst die nicht mehr einzeln verlangbaren Vorauszahlungen (VIII ZR 84/17 Rn. 53),
  etwa 800 € im April 2025 zuerst die offene Vorauszahlung Dezember 2024 einer im März erteilten Abrechnung. Die
  Tilgung bleibt stichtagsunabhängig, damit Mietkonto und Steuer dieselben Teile haben (Entwurf E5).
- **Rückstand ab dem Fälligkeitstag** (#334, löst #133 ab): `monthIsArrears` in calc.ts, eine Stelle für `tenancyAccount`,
  `ledgerRows` und `prepayment.arrears`. Ohne Stichtag alles fällig; ab dem Ersten des übernächsten Monats immer, bis zum
  Monatsersten nie Rückstand, dazwischen `monthDue` mit dem vereinbarten (nicht dem geführten) Mietverhältnis und
  `property.state` aus dem Schnappschuss. `notDue` gilt bis einschließlich zum Tag vor `arrearsFrom`. Je Monat mit Soll und
  Stichtag stehen `dueOn`, `creditExpectedBy`, `arrearsFrom` an der Zeile, `paidAfterExpected` (aus
  `MonthCoverage.coveredOn`) nur als Auskunft, nie als Verzug. `RentLedger.asOf` nennt den Stichtag. Die Fristregeln stehen
  in `legalBasis.values` nur, wenn `prepayment.arrears` erscheint. `holidaysChecked` an den Optionen ist ein Testgriff. Die
  Tilgung fragt weiter „am oder nach dem Monatsersten“ (bekannte Grenze E7 bei „nach Ablauf“ und späten festen Tagen).
  Orakel: server/testing/dueOracle.ts (Feiertage aus der Vergleichsliste), Invarianten in invariant-mietkonto.test.ts.
- **Offene Monate als bezahlt erfassen** (#608, [markPaid.ts](../../server/src/markPaid.ts), rein): `POST /api/rentledger/:year/mark-paid/plan`
  mit `{ tenancyIds, through, includePaidLater? }` plant aus `rentLedger` (dieselbe Zeile wie die Seite) je gewähltem Mietverhältnis und Monat
  bis `through` mit Soll eine Mietzahlung über Soll − gezahlt (ein `notRecorded`-Monat mit dem Soll abzüglich der Mietzahlungen,
  die ihn laut Verwendungszweck nennen; keiner `notDue`), `designatedMonth` = der Monat, Datum `rentPaidOn` (shared/rentDue.ts: Fälligkeitstag aus `rentDueOn`,
  höchstens der Monatsletzte, nie nach heute; der Monatsletzte, weil eine Dezembermiete „nach Ablauf“ sonst im Januar
  stünde und eine erste Zahlung vom 01.02. die Erfassung erst im Februar beginnen ließe). **Nachprüfung**: `rentLedger`
  auf dem Schnappschuss mit den neuen Zahlungen; ein geplanter Monat, der danach nicht `paid` ist, steht in `unresolved`
  (typisch: eine Zahlung ohne Monat nach dem Fälligkeitstag hat einen Teil getilgt und geht danach an eine ältere
  Forderung; kein Cent geht verloren). Ein Mietverhältnis, bei dem ein Monat außerhalb des Plans schlechter oder besser gedeckt
  steht oder der Rückstand steigt (gewählt nur, wenn zugleich ein Monat außerhalb des Plans weniger getilgt ist, #918: eine
  Rückzahlung vor dem bisherigen Beginn rückt ins Konto), steht in `othersAffected`, mit Jahr und Grund (`recordingStart`:
  rückwirkende Zahlungen verlegen den Beginn der Erfassung; `shifted`: Zahlungen tilgen andere Monate; `earlierBookings`: ein Monat ist weniger getilgt und der Rückstand steigt, #918). Geprüft wird das
  Jahr der Ansicht und jedes Jahr danach bis heute, für alle Mietverhältnisse (Durchsicht M1; die Route reicht je Jahr
  Schnappschuss und Abrechnungen herein).
  **Vor der ersten erfassten Zahlung** (#888): Ein Monat, der vor dem Monat der ersten erfassten Mietzahlung des
  Mietverhältnisses liegt (Art `rent`, Betrag > 0, Datum bis heute, über alle Jahre), nicht `notRecorded` ist und von der
  Tilgung gedeckt (`paidLaterOn` oder `paid`; ohne die Zahlungen für genau diesen Monat), steht in `paidLater` und wird
  ausgelassen. Fall: Miete anfangs bar oder über ein anderes Konto, Überweisungen ohne Monat tilgen nach § 366 Abs. 2 BGB
  die ältesten Monate, jeder spätere Monat steht im Verzug. `includePaidLater: true` plant ihn wie einen
  `notRecorded`-Monat; die Nachprüfung nennt die späteren Jahre mit Grund `shifted`. Bewusst nicht dazu: eine verspätete
  Zahlung eines sonst pünktlichen Mieters und der Verzug nach der ersten Zahlung (sonst doppelt gebucht, Guthaben). Ohne
  die Angabe ist der Plan wie vorher; die Wahl geht in die Marke.
  Beides geht in die Marke (SHA-256 über Anfrage und Plan). `POST …/mark-paid` mit `token` plant in derselben
  Schreibschlange neu, 409 mit neuer Vorschau bei Abweichung, sonst `insertPayments` (repository.ts: eine Transaktion,
  je Rumpf Verschmelzung und `guardPayment` wie POST /api/payments) und ein Eintrag im Verlauf, dessen Satz die Zahl
  nennt (`retitleCurrentGroup`). 400: `through` nicht im Jahr oder nach dem laufenden Monat (`today()`), keine oder fremde
  Mietverhältnisse. Invariante in invariant-mietkonto.test.ts.
- **Auszug und Zahlungserinnerung je Mietverhältnis** (#696, `rentStatement` in calc.ts, `RentStatementView` in
  shared/types.ts): `GET /api/rentledger/:year/statement/:tenancyId` liefert, nur lesend und mit demselben Schnappschuss
  und denselben Optionen wie die Ansicht, die **unveränderte Zeile** des Mietkontos (`row`, `null` ohne Tag im Jahr), je
  Monat Soll, Getilgtes, Offenes und die Teile der Tilgung je Zahlung mit Tag (`slices` aus `tenancyAccount`: bis zum
  31.12. in `payments`, danach in `laterPayments`, nur Auskunft; die Route setzt `fromDeposit` an eine Zahlung aus einer
  Verrechnung der Kaution),
  dazu die offenen Monate: die Summanden von `arrearsCents` je Monat (`arrearsByMonth`, an derselben Stelle gezählt wie
  die Summe) mit Fälligkeitstag, also mahnfähiger Rückstand fälliger Monate über alle Jahre ohne die nicht mehr einzeln
  einforderbaren Vorauszahlungen; für ein Mietverhältnis ohne Zeile nach der Regel von `carriedOnly`. Der Auszug eines
  vergangenen Jahres steht **wie die Ansicht zum 31.12.**; eine spätere Deckung nennt `paidLaterOn` der Zeile, spätere Teile
  `laterPayments` aus derselben Tilgung (keine zweite Regel für Status und Offenes). `reminder` kommt **immer aus der Ansicht des laufenden Jahres** (`today()`),
  denn nur sie zählt jede Zahlung bis heute; mit `arrearsOffset`, wenn sich ein Teil mit nachgezahlten Vorauszahlungen ausgleicht (#790, unten). Unbekanntes Mietverhältnis: 404. Die Oberfläche (client/src/rentLetter.ts)
  formatiert nur; keine zweite Rechnung. Nichts wird gespeichert. Nachzahlungen aus der Abrechnung stehen nicht darin;
  der Auszug nimmt sie aus `GET /api/settlement-claims`. Invarianten: invariant-mietkonto-auszug.test.ts (auch Feiertage), Route:
  api-zahlungen.test.ts (auch anderes Objekt: 404), Kaution: api-kaution.test.ts.
- **Monat laut Verwendungszweck**: nur an `rent` und nur für einen Monat des Mietverhältnisses (400 in `guardPayment`,
  repository.ts); fällt er später heraus (Beginn oder Ende geändert), bleibt er stehen, wirkt wie keine Bestimmung und
  steht in `designatedOutside`. Die KI setzt ihn nie, der Kontoauszug nur als bestätigte Entscheidung des Vermieters (#693,
  Abschnitt „Kontoauszug“, Zuordnen).
- **Hinweis `prepayment.arrears`** (E6): Betrag = offene Vorauszahlungen der fälligen Monate des Zeitraums, die diese
  Abrechnung anrechnet, getilgt durch alle Mietzahlungen bis zum Stichtag; ist nur Kaltmiete offen, kein Hinweis.
- **Wahl beim Abschließen** (#790): Dieselben Mieter stehen mit beiden Beträgen in `Settlement.prepaymentArrears`
  (`agreedCents`, `paidCents`, `openCents`; fehlt ohne sie, Golden-Tests unverändert). `POST /api/settlement/:period/close`
  antwortet dann mit 409, `prepaymentArrears` und `prepaymentToken` (SHA-256 über Mietverhältnis und beide Beträge,
  closeQuestion.ts), bis `prepaymentChoice: { token, choices: { <Mietverhältnis>: 'paid' | 'agreed' } }` zu genau dieser
  Liste passt; eine falsche Gestalt ist 400. `paid` setzt in **derselben Transaktion** die Jahreskorrektur des Zeitraums
  auf das Gezahlte (`setPaidPrepayments`, dieselbe Zeile wie „✎ anpassen“), danach wird neu gerechnet, geprüft und
  eingefroren: Es gibt keinen Abschluss ohne die Korrektur und keine Korrektur aus einer abgebrochenen Rückfrage, und
  Anschreiben, Übersicht, offene Posten, Steuer und `deviation` lesen dieselbe Zahl (api-abschluss.test.ts). `agreed`
  schließt wie bisher ab; nach dem Versand führt das Mietkonto die Differenz als `creditedAsPaid`, bei `paid` als
  `inStatement`; in beiden Fällen nie in `arrearsCents` (Invariante dort). Nur die Abrechnung des Objekts fragt; die
  getrennte Heizkostenabrechnung (Weg d) kennt den Hinweis nicht. **Gezahlt** ist, was laut Mietkonto bis zum Stichtag
  eingegangen ist, über alle Monate des Zeitraums; ein noch nicht fälliger, unbezahlter Monat zählt nicht (Abschluss vor
  dem Ende des Zeitraums). **Wiederöffnen** (Durchsicht M1): `setPaidPrepayments` merkt jede so eingetragene Korrektur mit
  Betrag in `prepayment_paid_choices` (Schritt 0114); `reopenSettlement` löscht sie, wenn sie noch diesen Betrag trägt
  (sonst hat der Vermieter sie geändert, sie bleibt), und die Vermerke des Zeitraums. **Mieter mit Rechnung**
  (Integrationsdurchsicht Geld S1-10, M2): `PrepaymentArrear.vatInvoice` (gesetzt in index.ts, `isVatInvoice`); für ihn
  gilt nur `paid`, denn die Rechnung darf nur Gezahltes als gezahlt ausweisen (BT-113, § 14 Abs. 5 Satz 2 UStG). `agreed`
  lehnt der Abschluss mit 400 und Satz ab (`refuseAgreed` in closeQuestion.ts), die Rückfrage der Oberfläche bietet nur
  „Gezahlte ansetzen“ mit Begründung. Liegt für Mieter und Zeitraum eine Rechnung im Archiv, lässt das Wiederöffnen
  Korrektur und Vermerk stehen (`dropPaidChoices`): Die Rechnung nennt genau diesen Betrag, und eine Zahlung nach dem
  Ausstellen ergäbe sonst eine Berichtigung (UStAE 14.11 Abs. 4, R3 in api-rechnung-berichtigung.test.ts). Keine Spalte an der Korrektur, weil
  `writeTenancyChildren` alle Korrekturen neu schreibt; kein neuer Leser des eingefrorenen Stands. Unabhängig davon nennt
  `prepayment.override-below-paid` (warning) eine Jahreskorrektur unter dem laut Mietkonto Gezahlten mit beiden Beträgen
  (auch von Hand eingetragen); gerechnet wird weiter mit der Korrektur. Die Oberfläche fragt je Mieter
  (client/src/prepaymentChoice.ts), die Rückfrage „Guthaben trotz offener Vorauszahlungen“ (#763) nur noch vor dem Druck
  und nicht für Mieter, für die beim Abschluss gewählt wurde (`decidedArrears`). **Danach gezahlt** (zweite Durchsicht
  M1, [laterPrepayments.ts](../../server/src/laterPrepayments.ts)): Rechnet eine abgeschlossene Abrechnung weniger Vorauszahlungen an, als
  laut Mietkonto für ihren Zeitraum bis heute gezahlt sind (meist ging der Rest nach dem Abschluss ein, auch mit Monat
  laut Verwendungszweck), steht der Unterschied dem Mieter zu: Der offene Posten trägt ihn als `laterPrepaymentCents`
  und mindert seinen Rest (Regel 3 in settlementClaims.ts), `dueCents` bleibt der zugestellte Saldo. Zahlungen des Mieters
  tilgen dabei nur die Nachzahlung, Auszahlungen nur Guthaben und Nachgezahltes (zwei Seiten je Posten, dritte Durchsicht
  M1); der Rest darf das Vorzeichen wechseln: Zahlt der Mieter die ganze Nachzahlung, schuldet der Vermieter das
  Nachgezahlte, und nichts landet in `unassigned`. Ein Posten mit Ergebnis 0 nimmt keine Bestimmung an (`guardPayment`);
  die Zeile im Mietkonto bucht seine Auszahlung deshalb ohne (`claimPaymentForm`). Die Tilgung im
  Mietkonto bleibt unberührt (der Monat ist getilgt, `inStatement`), also nichts doppelt und nichts verloren
  (invariant-vorauszahlung-gezahlt.test.ts: Zahlungen + offener Posten + Rückstand + `creditedAsPaid` = Kaltmiete +
  Kostenanteil). Rechnet die Abrechnung die vereinbarten an, bleibt es 0. **Monate vor der Erfassung sind kein Geld**
  (vierte Durchsicht M1): nachgezahlt = in erfassten Monaten gezahlt − (angerechnet − Soll der Monate davor, nie unter 0);
  so setzt auch „Gezahlte ansetzen“ sie an, und eine Abrechnung, die vor dem Beginn des Mietkontos abgeschlossen wurde,
  bekommt kein erfundenes Guthaben. Gerechnet an `today()` in index.ts
  (`ledgerFactsOfStock`, daraus `laterPrepaymentsOfStock`) für Mietkonto, Übersicht und Kontoauszug, für Abrechnungen des Objekts und getrennte Heizkostenabrechnungen (`owner` an `LedgerStatement`).
  **Vorauszahlungen im Saldo der Abrechnung** (abschließende Durchsicht S1, [absorbedPrepayments.ts](../../server/src/absorbedPrepayments.ts)):
  Rechnet eine abgeschlossene Abrechnung je Mietverhältnis weniger an als vereinbart, fordert ihr Brief den Rest mit der
  Nachzahlung. Eine Zahlung **ohne Monat**, geleistet **nach dem Tag des Abschlusses** (Tag von `closedAt`; `sentAt` fehlt
  oft und lässt sich ändern), füllt diese Monatsteile deshalb nur bis zur Anrechnung (`AbsorbedPrepayment` in
  rentAllocation.ts) und tilgt darüber hinaus die nächste offene Schuld; sonst stünde nach „Gezahlte ansetzen“ und Zahlung
  des Briefs jeden Monat derselbe Rückstand im Mietkonto. Eine Zahlung bis zum Tag des Abschlusses tilgt wie ohne die
  Angabe, auch wenn sie erst danach erfasst wird, und zählt dann als nachgezahlt; ebenso eine Zahlung mit Monat. Monate
  vor Beginn des Mietkontos zehren die Anrechnung mit ihrem Soll aus dem Vertrag auf (`sollCents`). Eine getrennte
  Heizkostenabrechnung gilt für die Wohnungen, die ihre eigene Anlage versorgt (Kesseltausch). Wiederöffnen und erneutes
  Abschließen setzen den Stichtag neu; Zahlungen zwischen altem und neuem Abschluss werden so verteilt, als wäre erst am
  neuen Tag abgeschlossen worden. Ein Abschluss ohne lesbaren Tag, der weniger angerechnet hat als vereinbart, ist eine
  409 mit Satz (`ClosedAtUnreadable`), kein stilles Weglassen der Regel. `snapshotFor` und
  `heatingSnapshotFor` setzen die Angabe an jedes Mietverhältnis, so lesen Mietkonto, Steuer, Abrechnung,
  `laterPrepayments` und Kontoauszug dieselbe Tilgung; Wiederöffnen nimmt sie weg.
  **Ausgleich mit dem Rückstand** (vierte Durchsicht S3): Tilgt eine Miete mit Monat danach eine alte, nachgezahlte
  Vorauszahlung, steht derselbe Betrag als Rückstand im Mietkonto. Im selben Durchgang liefert `ledgerFactsOfStock` den
  mahnfähigen Rückstand heute je Mietverhältnis; `settlementClaimsView` trägt an Posten mit Betrag zugunsten des Mieters
  `rentArrearsOffsetCents` (höchstens bis zum Rückstand und **höchstens bis zum Nachgezahlten**, je Mietverhältnis einmal,
  jüngste Abrechnung zuerst; die eine Stelle ist `withArrearsOffsets`). Ein Guthaben ohne Nachgezahltes gleicht sich nie
  von selbst aus: Das wäre eine Aufrechnung, die eine Erklärung braucht (§ 388 BGB). Den Rückstand rechnen Ausgleich und
  Kontoauszug an einer Stelle (`currentArrearsOf`, Abrechnungen bis zum 31.12. wie die Seite Mietkonto). Mietkonto und
  Cockpit verlangen dafür keine Auszahlung, `claimPaymentForm` und `offsetHints` nehmen nur den Rest, und der Kontoauszug
  (`bankLedgerOf`, `matchSettlement`) schlägt nur den Rest als Auszahlung vor. **Der Ausgleich ist Anzeige** (achte Durchsicht):
  Gebucht wird er nicht; das Verrechnen als Buchung (verknüpfte Buchungen, eigenes Feld, Kontoauszug) folgt mit der
  Aufrechnung als eigenes Vorhaben. Der Zustand „offen −X, Ausgleich X“ bleibt stehen; zahlt der Vermieter dennoch aus,
  sinkt das offene Guthaben und mit ihm der Ausgleich. Die Abschlüsse liest `ledgerStatementsOfYear`, dieselbe Stelle wie
  Mietkonto, Rückstand und Kontoauszug (siebte Durchsicht S1). Am Rückstand im Mietkonto des
  laufenden Jahres sagt `arrearsOffsetNote`, dass dieser Teil weder zu mahnen noch auszuzahlen ist. Die Zahlungserinnerung
  zur Miete (#696) **erklärt die Verrechnung** (Integrationsdurchsicht 0.21 S1, Durchsicht S-c: weniger zu fordern, weil
  ein Guthaben gegenübersteht, ist objektiv eine Aufrechnung, §§ 133, 157, 388 BGB; also offen statt verdeckt):
  `reminder.arrearsOffset` der Route `/api/rentledger/:year/statement/:tenancyId` trägt die Summe der Ausgleiche der
  Posten des Mieters (aus `claimsViewOf`, derselben Stelle wie `GET /api/settlement-claims`, höchstens bis `totalCents`),
  ihre Bezeichnungen, den Rest und das ganze offene Guthaben dieser Posten (`creditCents`, S-a). Der Brief nennt die offenen
  Monate und ihre Summe wie bisher, darunter „Verrechnet mit nachgezahlten Vorauszahlungen …“ und „Zu zahlen“, und einen
  Satz, dass das Guthaben mit dem Rückstand verrechnet wird (ein größeres Guthaben mit dem Rest, der dem Mieter außerdem
  zusteht); Bitte um Zahlung und QR-Code nennen nur den Rest. Das Fenster sagt dem Vermieter, den verrechneten Betrag danach
  nicht zusätzlich auszuzahlen. Das Mietkonto bucht die Verrechnung nicht; dort bleibt der Ausgleich Anzeige, solange der
  Rückstand besteht. Ganz ausgeglichen gibt es nichts zu erinnern. Die Erinnerung zum Posten gibt es für
  einen Posten mit Ausgleich nicht, denn er ist ein Guthaben. **Kontoauszug** (S1, S2): Ohne
  Zahlung zum Posten ist auch die Nachzahlung laut Brief (`dueCents`) ein genauer Betrag (`byLetter` in
  bank/settlementMatch.ts); die Auszahlung eines Postens mit Ergebnis 0 wird ohne Bestimmung vorgeschlagen.
- **Offene Posten aus der Abrechnung** (#763, [settlementClaims.ts](../../server/src/settlementClaims.ts), rein, **die eine Stelle**):
  je Mietverhältnis und aktuellem Abschluss (Objekt und Weg d) Nachzahlung oder Guthaben, die angerechneten Zahlungen der
  Art „Abrechnung“ (nach dem Ende des Zeitraums, in ihrer Richtung, zuerst was beim Eingang schon
  abgeschlossen war, das früher Entstandene zuerst, `repaymentOrder`, #1336) und der offene Rest;
  was keiner Abrechnung zuzuordnen ist, steht in `unassigned`. **Zuerst die bestimmten Zahlungen** (`designated_settlement`,
  § 366 Abs. 1 BGB, nur gegen ihren Posten und **immer ganz**, in jeder Richtung: offen = Ergebnis − Nachgezahltes −
  zugeordnete Zahlungen; nach Wiederöffnen mit kleinerem oder umgekehrtem Ergebnis wechselt der Rest das Vorzeichen, ein
  Posten mit Ergebnis 0 bleibt, solange eine zugeordnete Zahlung auf ihn zeigt, `designationKeysOf`), danach die
  unbestimmten (nur in ihrer Richtung, nur in dem, was die bestimmten je Seite übrig lassen; ihr Überschuss allein steht
  in `unassigned`); eine Bestimmung ohne Posten gilt als keine (`staleDesignations`). Der Client fragt vor einer
  Zuordnung gegen den offenen Rest (`designationDirectionQuestion`). Gesetzt nur über `guardSettlementDesignation` (repository.ts): Art „Abrechnung“, abgeschlossene Abrechnung des Objekts
  bzw. einer seiner Anlagen, und das Mietverhältnis hat dort ein Ergebnis (gelesen mit `balancesIn`) oder eine Zahlung zeigt
  schon darauf (Ergebnis 0 nach dem Wiederöffnen, `designatedPayment` am Posten; Client und Kontoauszug bestimmen dann
  ebenso), sonst 400 mit Satz. Es lesen der Kontoauszug (`bankLedgerOf`), `GET
  /api/settlement-claims?property=` (Mietkonto, Cockpit, Zahlungserinnerung) und die Übersicht „Ergebnis je Mieter“
  (`openBalanceCents`, nur JSON). Die Tilgung der Miete nach § 366 BGB berührt es nicht. Entscheidungen und Invarianten:
  docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md, „Offene Posten aus der Abrechnung“.
- **Nur die Miete** (#280): `payments.kind` ist `rent` oder `settlement` (fehlend: Miete,
  `isRentPayment`). Nachzahlungen und Guthaben (negativ) aus der Abrechnung verteilt das Mietkonto
  nicht, es führt sie in `settlementYearCents` bzw. `settlementOnly`. `prepayment.arrears` und
  `tenanciesWithoutPayment` fragen nur Mietzahlungen. Ein mit der Miete verrechnetes Guthaben ist
  volle Miete plus negative Abrechnung. Die Kaution gehört nicht dazu (#228).
- **Leerstand und Mietausfall** (#1108, [vacancy.ts](../../server/src/vacancy.ts), Typen in shared/vacancy.ts): `GET
  /api/vacancy/:year?property=` (Jahr 1950 bis laufendes, sonst 400; `format=csv`). Gezählt wird `countWindow`: das
  Kalenderjahr, im laufenden bis heute, ab `ownershipTransferOn`, bis vor `archivedOn`. Je Tag der Stand nach
  `statesOn` (shared/occupancy.ts, dieselbe Regel wie die Belegung): vermietet, über die Zimmer belegt, als Zimmer mit
  der vermieteten Wohnung belegt (`withFlat`), selbst genutzt (auch ein Zimmer der selbst genutzten Wohnung) oder frei;
  nur frei ist Leerstand. Ein Mietverhältnis mit Ende vor Beginn ist keine Grundlage; eine Inklusivmiete schätzt mit
  ihrem Betrag und trägt `inclusive` (wie #1107). **Entgangene Kaltmiete ist eine Schätzung**: je freiem Tag die
  Leerstandsmiete der Einheit, die ab dem Monat gilt (`Unit.vacancyRents`, Tabelle `unit_vacancy_rents`, #1199; sie geht immer
  vor, auch vor einer später vereinbarten Miete, die Grundlage trägt `ownFrom`), sonst die Kaltmiete des
  Mietverhältnisses, das zuletzt vor dem Tag begann, in seinem letzten Monat (`rentIn`); je Monat Miete mal Tage durch
  Tage des Monats, gerundet. Ohne Mietverhältnis davor keine Schätzung (`withoutBasisDays`, ein künftiges zählt nicht);
  ist eine Wohnung mit Zimmern als Ganze frei und hat eigene Miete, schätzt nur sie (`coveredByFlatDays` bei den Zimmern).
  Sie geht in keine Zahl der Steuer oder Abrechnung ein. **Rückstand laut Mietkonto**: `rentLedgerOfStock` des Jahres
  mit dem Tag heute (derselbe Stand wie `GET /api/rentledger/:year`, Stichtag `arrearsAsOf` = dessen `asOf`), je Mietverhältnis `ledgerArrears` (shared/rentArrears.ts, dieselbe
  Regel wie das Cockpit); `TenancyStartMissing` steht als `arrearsError`, der Leerstand bleibt. CSV `VACANCY_CSV_HEADER`
  in der Zusage (export-zusage.test.ts, docs/daten-backup.md), Dateiname `vacancyFilename` (shared/vacancy.ts). In der
  Schlange wird nur gelesen, gerechnet danach (wie #1100). Tests: vacancy.test.ts, api-leerstand.test.ts
  (centgenau gegen das Mietkonto).
