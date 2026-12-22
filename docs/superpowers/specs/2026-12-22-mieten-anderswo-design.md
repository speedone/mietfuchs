# Mieteinzug in einem anderen Programm (#1119) - Entwurf

Stand 22.12.2026, auf dem Stand von PR #1143. Wer den Mieteinzug anderswo führt, sieht heute jede Miete als offen, denn ohne
erfasste Mietzahlung beginnt das Konto am 01.01. des gezeigten Jahres (`recordingStart`, server/src/rentAllocation.ts).
Wunsch aus #1091: Monatsmieten nirgends offen, einzelne Rückstände aber als Forderung, in Raten und gegen die Kaution.

## 1. Lösung in Kürze

- **Eine Angabe je Objekt, gespeichert als Monat**: `rentElsewhereFrom` (`JJJJ-MM` oder nicht gesetzt). Ab diesem Monat M
  führt Mietfuchs keine Mieten. Ohne erfasste Mietzahlung ist es für dich nur ein Häkchen, den Monat setzt der Server.
- **Eine Stelle**: `snapshotFor` und `heatingSnapshotFor` hängen die Angabe an jedes Mietverhältnis, wie `deferredRent`
  (`withDeferred`, snapshot.ts). `ledgerStartOf` und `ledgerTenancy` begrenzen damit das geführte Konto auf Monate vor M.
  Monate ab M bekommen den vorhandenen Status `notRecorded`: weder Soll noch bezahlt noch offen.
- **Zwei Ausprägungen am Mietverhältnis**: `'all'`, wenn das Objekt kein Mietkonto führt (`keepsLedgerIn` falsch; eine Zahlung
  aus der Kaution zählt dort nicht), dann ist kein Monat erfasst. Sonst M, dann endet das geführte Konto mit M-1.
- Nicht gesetzt: Das Feld fehlt am Mietverhältnis, jeder Zweig bleibt der heutige.

**Nachgerechnet** (Kopie von server/src mit dieser Änderung, zwei Mieter zu 1.000,00 €, Stichtag 22.12.2026):

| Fall | heute offen | mit Angabe offen |
|---|---|---|
| keine Zahlung | 24.000,00 € | 0,00 € (alle Monate `notRecorded`; Auszug und Aufrechnung leer) |
| bis Juni gezahlt, B im März nur 500,00 €, M = Juli | 12.500,00 € | 500,00 € (echter Altrückstand bleibt, auch in der Ansicht 2027) |
| dazu 500,00 € von B im September | 12.000,00 € | 0,00 € (tilgt den März, nicht den Juli) |
| nur 300,00 € aus der Kaution als Miete gebucht | 7.700,00 € (Konto beginnt im September) | 0,00 €, aber Endsaldo +300,00 € „vorausbezahlt“, siehe 5.4 |

### Was die Leitidee nicht trägt

1. **`ledgerRows` ruft `ledgerTenancy` nicht auf**, es setzt den Beginn aus `ledgerStartOf` selbst (calc.ts, um 1691). Das Ende
   muss dort mit, am besten über einen gemeinsamen Helfer.
2. **Fünf Stellen fragen nur „vor dem Beginn“** und brauchen „außerhalb des geführten Kontos“ (Helfer `isTrackedMonth` in
   rentAllocation.ts): `notRecorded` in `ledgerRows`; `verdictOf` in `tenancyAccount`; `before` in `allocateRentPayments`
   (`absorbedPrepayments`); `sollBefore` in laterPrepayments.ts; die angenommenen Monate in `statementCharge` (`ledgerFrom`,
   #929). Vergessen ergibt es keinen Absturz, sondern falsches Geld. Bei `'all'` greifen alle fünf von selbst.
3. **`ledgerInUse` und `keepsLedgerIn` lesen nur Zahlungen**, sie brauchen die Angabe eigens.
4. **Hauswart**: `caretakerOffsets` bildet Verrechnungen bis Dezember. Ab M träfen sie einen Monat außerhalb des Kontos und
   tilgten ältere Schulden. Dort endet die Schleife mit M-1.
5. **Kontoauszug und markPaid** lesen das Soll auch bei `notRecorded` (Abschnitt 2).
6. **Steuer**: „nicht erfasst“ löst dort keinen Hinweis aus (Abschnitt 3).
7. **Anzeige**: `rowStanding` (client/src/ledgerView.ts) nennt eine Zeile ohne offenen Betrag „ausgeglichen“, und
   `arrearsTotalText` sagt „Kein Mieter ist mit der Miete im Rückstand“. Beides weiß Mietfuchs dann nicht.

## 2. Leser

„Von selbst“: folgt aus Abschnitt 1, nur Test. „Eigens“: braucht eine Änderung.

| Leser | Fundstelle | mit Angabe | |
|---|---|---|---|
| Mietkonto, Monate und Rückstand | `ledgerRows`, `rentLedger` (calc.ts) | ab M `notRecorded`, Rückstand nur aus Monaten davor | eigens (1.1, 1.2) |
| Ausgezogene (`carriedOnly`) | `rentLedger` | nur Schulden aus Monaten vor M | von selbst |
| Cockpit, Alle Objekte | `ledgerArrears` (shared/rentArrears.ts), `arrearsOf` (client/src/overviewExtras.ts) | keine Zeile; Satz nennt die ausgenommenen Objekte | Zahl von selbst, Satz eigens |
| Suche | shared/search.ts, client/src/globalSearch.ts | sucht Zahlungen, keine offenen Monate; nichts zu tun | keine |
| Auszug, Zahlungserinnerung | `statementAccountOf`, `rentStatement` | keine offenen Monate ab M; ohne Rückstand kein Knopf | von selbst |
| Raten, Auswahl | `installmentOptionsOf` (index.ts) | Monate leer, Nachzahlungen und Forderungen bleiben | Monate von selbst, `arrears` eigens |
| Kaution, Aufstellung zum Auszug | `/api/deposit-entries/statements`, Endsaldo | offene Miete nur aus Monaten vor M; Forderungen wie heute | von selbst |
| Kaution, Verrechnung | db/deposits.ts `boundKind` | mindert die Forderung | eigens (5) |
| Aufrechnung im Anschreiben | `openBaseRentReader` (letterOffset.ts), `baseRentArrears` | nur Grundmiete vor M | von selbst |
| Ausgleich Guthaben gegen Rückstand | `computeLedgerFacts`, `withArrearsOffsets` | nur mit Rückstand vor M | von selbst |
| Kontoauszug | `bankLedgerOf` (index.ts), bank/match.ts | kein Vorschlag „Miete“ ab M; Nachzahlung, Forderung, Kaution weiter | eigens |
| „Monate als bezahlt erfassen“ | `planMarkPaid` (markPaid.ts) | Monate ab M ausgelassen; ohne führbaren Monat fehlt der Knopf | eigens |
| Abschluss, Rückfrage | `prepaymentArrears`, closeQuestion.ts | nur Monate vor M; ganz ab M keine Rückfrage | über `ledgerInUse` (6) |
| Leerstand und Mietausfall | vacancy.ts, `ledgerArrears` | Leerstand unverändert; Rückstand mit Satz, auch in der CSV | Satz eigens |
| Mieterhöhung, Vergleichswohnungen | Staffel am Mietverhältnis | unverändert, liest keine Zahlungen | keine |
| Archivieren | `rentArrearsUntil` (index.ts) | nur Rückstand vor M; offener `arrears`-Posten kommt dazu | eigens |
| Aufbewahrung („Kann weg“) | index.ts, um 2564 | offene Forderung hält die Unterlagen schon heute | von selbst |
| Hauswart | caretaker.ts | Mietkonto bis M-1; Steuer ergänzt (`caretakerOffsetsForTax`) | eigens (1.4) |
| Kalender, Demnächst fällig | upcomingDeadlines.ts | Raten einer Forderung erscheinen wie bei jeder | von selbst |
| Berichte | client/src/reports.ts, surplusYears.ts | Rückstände wie Cockpit; Überschuss mit Vermerk | Vermerk eigens |
| Steuer | `taxReport`, `receivedIncome` | Abschnitt 3 | eigens |

**Kontoauszug, Falle:** `monthlySollCents` darf ab M nicht einfach `null` liefern. `match.ts` liest `null` bei einem anderen
laufenden Mietverhältnis als „unbekannt, also nicht eindeutig“ (um 228) und hielte Vorschläge für andere Mieter zurück. Das Soll
bleibt für die Eindeutigkeit; der Kontext bekommt `rentElsewhere(tenancyId, month)`, und nur das Ziel „Miete“ entfällt.

## 3. Steuer

**Heute:** Einnahmen kommen nur aus Zahlungen nach ihrem Datum (`receivedIncome`). Ohne Mietzahlung sind sie 0,00 € bis auf
Abrechnung, Forderungen und Hauswart-Verrechnung. Es warnt `paymentsMissing` (client/src/taxView.ts), je Mietverhältnis ohne
**jede** Mietzahlung im Jahr. Das Soll steht nur als Abgleich daneben.

**Recht:**

| Aussage | Quelle |
|---|---|
| „Einnahmen sind innerhalb des Kalenderjahres bezogen, in dem sie dem Steuerpflichtigen zugeflossen sind.“ | § 11 Abs. 1 Satz 1 EStG, <https://www.gesetze-im-internet.de/estg/__11.html>, Wortlaut gelesen 22.12.2026 |
| „Die Einbehaltung einer Mieterkaution führt zu einer Einnahme im Rahmen der Einkünfte aus Vermietung und Verpachtung.“ | BFH, Urteil vom 11.07.2000, IX R 48/96, Leitsatz 2, <https://lexetius.com/2000,1746>, Wortlaut gelesen 22.12.2026 |
| Aufrechnung: Die Forderungen gelten, „soweit sie sich decken“, als erloschen | § 389 BGB, <https://www.gesetze-im-internet.de/bgb/__389.html>, Wortlaut gelesen 22.12.2026 |

**Entscheidung: Mietfuchs setzt nichts aus dem Soll an.** Das Soll belegt keinen Zufluss, und eine angenommene Einnahme sähe in der
Anlage V aus wie eine erfasste. Die Einnahmen bleiben, was erfasst ist; die Seite sagt, dass die Mieten fehlen.

- `TaxReport.rentElsewhere` (`from`, betroffene Monate und Mietverhältnisse), sobald im Jahr ein Monat ab M mit Soll liegt.
  **Es hängt an den Monaten, nicht an fehlenden Zahlungen**: Bei M = Juli hat jeder Mieter Zahlungen bis Juni, `paymentsMissing`
  schwiege, und ein halbes Jahr Miete fehlte ohne Hinweis.
- Warnung über den Zahlen: „Die Mieten ab {Monat Jahr} sind hier nicht enthalten. Sie führen sie in einem anderen Programm.
  Einnahmen und Überschuss auf dieser Seite sind deshalb zu niedrig. Übernehmen Sie für die Anlage V die im Jahr {Y}
  eingegangenen Mieten und Vorauszahlungen von dort.“ Für diese Mietverhältnisse ersetzt sie `paymentsMissing`.
- Derselbe Vermerk an jeder Summe, die das Objekt enthält: Gesamtsicht (taxOverview.ts), Überschuss über die Jahre
  (surplusYears.ts), beide CSV. Sonst sieht eine Summe vollständig aus, die es nicht ist.
- Werbungskosten, Eigennutzung und verbilligte Vermietung ändern sich nicht (die Quote rechnet mit der vereinbarten Miete).
- Nicht enthalten: die Jahressumme von Hand eintragen. Das braucht eine Aufteilung auf die Zeilen und wird ein eigenes Issue.

## 4. Bestand und Umstellen

**Warum ein Monat und nicht nur an/aus?** Ein reines Häkchen wäre einfacher, rechnet aber falsch, sobald Zahlungen erfasst sind:

- Umstellung im Januar 2027, Abrechnung 2026 noch offen: An/aus nähme alle Vorauszahlungen 2026 als gezahlt an, auch
  nachweislich nicht gezahlte. Der Mieter bekäme sie gutgeschrieben, die Rechnung mit Umsatzsteuer setzte sie ab.
- Ein echter Rückstand von vor der Umstellung verschwände.
- Gälte das ganze Konto als nicht erfasst, verlören alte Zahlungen ihren Monat und wechselten in der Steuer von den Umlagen zur Miete.

**Regeln:**

1. **Erfasste Zahlungen bleiben** und zählen in Mietkonto, Abrechnung und Steuer wie bisher.
2. **Frühester Monat M**: nach dem letzten Monat, den eine Zahlung in irgendeinem Mietverhältnis des Objekts tilgt (Tilgung ohne
   Angabe), nach dem Monat, in dem das Konto beginnt, und nach dem letzten Monat einer Ratenvereinbarung über Monatsmieten. Früher ist
   400 mit dem frühesten Monat. Damit ändert das Setzen **keine Zahl der Steuer** außer dem neuen Hinweis.
3. **Ohne geführtes Mietkonto** setzt der Server M auf den Monat des ältesten Mietbeginns, ohne Mietverhältnis auf den laufenden.
4. **Danach erfasste Mietzahlungen** sind erlaubt und tilgen Schulden vor M (Beispiel oben). Ein genannter Monat ab M ist 400 mit dem
   Weg zur Angabe. Bleibt ein Rest, steht er wie heute „ohne Forderung“.
5. **Abschalten** leert die Angabe. Ohne erfasste Zahlung gilt das heutige Verhalten. Mit Zahlungen vor M stünden alle Monate seither offen;
   die Rückfrage nennt Anzahl und Summe (Mietkonto ohne Angabe gerechnet) und die Wege „Monate als bezahlt erfassen …“ und Kontoauszug.
   Eine zweite Grenze („wieder ab“) gibt es nicht: Sie wäre eine Lücke im Konto, die jeder Leser kennen müsste.
6. **Abgeschlossene Abrechnungen** bleiben eingefroren. Lebend gerechnet wird nur „nachgezahlt“ (laterPrepayments.ts); Monate vor M
   rechnen dort unverändert, Monate ab M wie Monate vor der Erfassung, also ohne erfundenes Guthaben.

## 5. Mietrückstand als Forderung

Heute ist `arrears` nur ohne Mietkonto anlegbar, nicht zahlbar (`storedClaimProblemIn`), nicht in Raten, und die Verrechnung der
Kaution mit „Mietrückstand“ legt eine Mietzahlung an. **Ohne Angabe bleibt das genau so.** Mit Angabe:

1. **Anlegen und Zahlen**: `arrears` ist anlegbar, auch mit Zahlungen vor M. Zahlungen der Art „Forderung“ darauf sind erlaubt, denn
   ohne sie ließe sich keine Rate als bezahlt führen (`paidOf`), und den Betrag sperrt die Vereinbarung (`CLAIM_IN_RATES`).
2. **Raten**: `installmentOptionsOf` und `mergeInstallmentPlan` nehmen `arrears` als Gegenstand `claim`. Raten, Überfälliges, Kalender und
   Schreiben folgen dem Weg aus #1036.
3. **Kaution**: Zweck `rent` nimmt mit Angabe eine `designatedClaim`, aber nur eine `arrears` desselben Mietverhältnisses. `boundKind` ergibt
   dann `tenantClaim`: gebundene Zahlung auf die Forderung, keine Mietzahlung. Ohne Forderung bleibt der Zweck nur, wenn das Objekt vor M ein
   Mietkonto führte; sonst 400: „Legen Sie den Mietrückstand zuerst als Forderung an.“ Eine CHECK ändert sich nicht:
   `deposit_entries_payment_valid` verlangt nur `applied`.
4. **Alte Buchung** aus der Kaution als Miete: bleibt Einnahme. Das Mietkonto zeigt sie als Zahlung und unterdrückt „vorausbezahlt“.
5. **Steuer**: Jede Zahlung auf `arrears` ist Einnahme im Jahr ihres Datums, aus der Kaution verrechnet im Jahr der Verrechnung (IX R 48/96),
   `taxable` gleich wie. Eigener Topf `arrearsClaimCents`, eigene Zeile ohne Nummer „Mietrückstände, als Forderung gezahlt“, in der Summe; die
   heutige Zeile „Erstattungen und Schadensersatz“ wäre falsch. Welche Vordruckzeile gilt, sagt der Hinweis nicht: Monat und Bestandteil sind
   unbekannt. Er sagt: „Haben Sie diese Zahlung auch in dem anderen Programm erfasst, zählen Sie sie nur einmal.“
   Bisher veröffentlichte Zahlen ändern sich nicht, denn auf `arrears` gab es keine Zahlung.
6. **`superseded`**: Die Angabe **geht vor**, ersetzt die Regel aber nicht. Neu: abgelöst ist `arrears`, wenn das Objekt ein Mietkonto führt **und**
   keine Angabe hat. Ohne Angabe schützt die Regel weiter vor doppeltem Rückstand.
   - Beim Setzen leben früher abgelöste Forderungen wieder auf; die Rückfrage nennt jede mit Betrag.
   - Abschalten ist 409, solange eine Ratenvereinbarung über eine `arrears`-Forderung einen offenen Rest hat. Sonst gälte sie mit der nächsten
     erfassten Miete als bezahlt (`statusOf` findet die abgelöste Forderung nicht und rechnet offen 0).
7. **Doppelt fordern vermeiden**: Rechnet die Abrechnung nur das Gezahlte an („✎ anpassen“), steckt die offene Vorauszahlung in der
   Nachzahlung. Der Hinweis im Fenster sagt: „Tragen Sie hier keine Vorauszahlungen ein, die schon in einer Nachzahlung stecken.“

## 6. Vorauszahlungen und Umsatzsteuer

- `ledgerInUse` ist mit Angabe falsch, wenn kein Monat des Zeitraums geführt ist. Dann gilt wie heute ohne Mietkonto: Vorauszahlungen laut
  Staffel gezahlt, kein `prepayment.arrears`, keine Rückfrage beim Abschluss; die Rechnung setzt sie ab (`assumedPaid`).
- **Zeitraum über M**: Monate vor M nach den Zahlungen, ab M laut Staffel gezahlt, wie die Monate vor der Erfassung (#929, #935).
- `vat.prepayment-assumed` bleibt, mit eigenem Satz: Heute rät er, Zahlungen im Mietkonto zu erfassen. Mit Angabe: „Sind sie nicht oder nicht ganz
  gezahlt, tragen Sie in der Abrechnung mit „✎ anpassen“ den gezahlten Betrag ein.“
- Maßgeblich bleiben die tatsächlich geleisteten Vorauszahlungen (BGH VIII ZR 240/10, Rn. 16; im Code belegt, hier nicht neu gelesen).

## 7. Oberfläche

**Stammdaten, Objekt**, eigener zugeklappter Abschnitt „Mieteinzug“ (PropertyFields.tsx, Muster „Für die Steuer (Anlage V)“), nie Pflicht, nicht in der Einrichtung:

- Häkchen „Mieteinzug läuft in einem anderen Programm“
- Erklärung: „Monatsmieten erscheinen dann nirgends als offen. Miete und Vorauszahlungen am Mietverhältnis bleiben, Abrechnung und
  Mieterhöhung rechnen damit weiter. In der Steuer fehlen die Mieten.“
- Nur mit geführtem Mietkonto: Feld „Ab Monat“, vorbelegt mit dem frühesten möglichen. In der Übersicht des Objekts steht eine Zeile nur, wenn gesetzt.

**Mietkonto:** Ist im Jahr kein Monat geführt, ersetzt ein Kasten die Mietkarten: „Die Mieten dieses Objekts führen Sie in einem anderen Programm.
Hier stehen Nachzahlungen, sonstige Forderungen und Kautionen. Offene Mieten tragen Sie als Forderung ein.“ mit „+ Forderung anlegen“ (Art vorgewählt) und „Angabe ändern“.
Im Übergangsjahr bleiben die Karten, Monate ab M tragen „anderes Programm“ statt „nicht erfasst“; die Zeile endet mit „geführt bis {Monat}“, nie „ausgeglichen“.
Ohne Angabe und ohne Mietzahlung bekommt `NO_LEDGER_TEXT` einen Satz mit dem Weg zur Angabe. Sonst ändert sich für niemanden etwas.

**Cockpit:** „{Objekt}: Mieten in einem anderen Programm“ unter der Karte. Sind alle Objekte ausgenommen, steht nur das da.

**Rückfrage** (409 mit Bestätigung, alle Sätze in einer):

- Setzen: „Ab {Monat} führt Mietfuchs für {Objekt} keine Mieten mehr. {n} offene Monate über {Betrag} erscheinen dann nicht mehr als Rückstand. Erfasste
  Zahlungen bleiben. In der Steuer fehlen die Mieten ab {Monat}.“ Dazu bleibender Rückstand vor M und auflebende Forderungen, je nur, wenn es sie gibt.
- Abschalten: „Ab {Monat} stehen {n} Monate über {Betrag} als offen da, bis Sie die Zahlungen erfassen.“

Lexikon, Anleitung Mietkonto, `ARREARS_HINT`, `SUPERSEDED_TEXT` und `arrearsOffsetHint` ziehen mit.

## 8. Datenbank

- Schritt 0162 (Nummer nach Stand von main): `ALTER TABLE properties ADD rent_elsewhere_from text`. Ohne CHECK wie 0122, 0124 und `combine_same_category`; die Form
  prüft `mergeProperty` (repository.ts). Keine Datenanweisung, kein zweiter Schritt. Marke in `VEROEFFENTLICHT`.
- read.ts setzt das Feld nur mit Wert, write.ts und `propertyRow` schreiben `null`. Ein unlesbarer Wert gilt beim Lesen als nicht gesetzt.
- Backup und Umzug tragen die Spalte mit der Datenbank; ältere Backups ergeben „nicht gesetzt“. Der Eingang aus der db.json bleibt unverändert.
- Verlauf: Beschriftung in client/src/journalView.ts. Ein Rücksprung kann die Prüfungen aus 4.2 umgehen; der Bestand muss dann trotzdem rechnen
  (Test: M vor erfassten Zahlungen wirft nicht).
- `propertySliceOf` (propertyMemo.ts) nimmt `properties` ganz in den Ausschnitt, das gemerkte Mietkonto verfällt also von selbst; ein Fall in
  stock-memo-objekt.test.ts hält das fest. Eingefrorene Stände: kein neues Feld.

## 9. Tests

**Invarianten** über zufällige Bestände (mit Hauswart, Raten, Umsatzsteuer, Heizperioden):

1. Ohne Angabe sind `rentLedger`, Abrechnung und `taxReport` gleich dem Stand vorher; Golden-Tests unverändert.
2. Mit zulässigem M: Status, Gezahltes und Rückstand jedes Monats vor M unverändert; ab M 0. Rückstand mit Angabe höchstens der ohne.
3. Setzen ändert `received` und `deductibleCents` keines Jahres.
4. Endsaldo(Y) = Anfangssaldo(Y+1) auch über M.

**Rote Tests je Leser:** jede Zeile „eigens“ aus Abschnitt 2, je Fundstelle aus 1.2 ein Fall mit M mitten im Zeitraum. Dazu: Steuerhinweis bei M = Juli und
Zahlungen bis Juni; Kontoauszug schlägt Miete eines anderen Objekts weiter vor; Verrechnung mindert die Forderung und legt keine Mietzahlung an; Raten auf
`arrears`; Abschalten mit laufenden Raten 409; Setzen vor dem frühesten Monat 400; auflebende Forderung in der Rückfrage; Anzeige nie „ausgeglichen“.

## 10. Schritte

1. **PR 1, Angabe und Leser**: Spalte, Schnappschuss, Begrenzung und Helfer, die fünf Stellen, `ledgerInUse`, Hauswart, Kontoauszug, markPaid, Steuerhinweis samt
   Gesamtsicht, `superseded`, Oberfläche, Rückfrage. Reihenfolge: Invarianten 1 und 2 zuerst, dann Rechnung, Steuer, Oberfläche. Der Steuerhinweis gehört
   zwingend hierher, sonst verschwindet mit dem Rückstand auch der Anlass, die fehlenden Mieten zu bemerken.
2. **PR 2, Mietrückstand nutzbar**: Zahlungen, Raten, Kaution, Steuerzeile, Archivieren, 409 beim Abschalten, Texte. Baut auf PR 1 auf. Beide gehören in dasselbe Release.

**Risiken**

- Eine übersehene „vor dem Beginn“-Stelle rechnet still falsch, und nur im Übergangsjahr. Gegenmittel: der Helfer und Invariante 2.
- Doppelte Einnahme, wenn eine Forderungszahlung auch im anderen Programm steht. Mietfuchs kann das nicht erkennen, nur sagen.
- Eine Steuersumme ohne Mieten wird für vollständig gehalten. Deshalb der Vermerk an jeder Summe, auch in den CSV.

**Offene Punkte**

- Zahlung auf `arrears` bei Umsatzsteuer: Sie enthält Steuer, Forderungszahlungen gehen aber nie in `receivedVat`. Vorschlag: Hinweis mit Betrag, keine Rechnung.
- Zugeflossene Jahresmieten je Objekt von Hand eintragen (Abschnitt 3): eigenes Issue, wenn gewünscht.
- Archivieren nennt sonstige Forderungen allgemein nicht. PR 2 ergänzt nur `arrears`; der Rest wäre ein eigenes Issue.
