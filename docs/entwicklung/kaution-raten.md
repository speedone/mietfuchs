# Kaution und Ratenvereinbarung

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Kaution (#228)

Entwurf: [docs/superpowers/specs/2026-11-12-kaution-design.md](../superpowers/specs/2026-11-12-kaution-design.md).
Gebaut in zwei Teilen: Buchungen und Stand; Verrechnung als gebundene Zahlung, Umbuchen, Aufstellung zum Auszug,
Cockpit und Hinweis der Steuer.

- **Kautionsbuchungen** stehen in `deposit_entries`, nie in `payments`: Die Kaution ist keine Einnahme, und Mietkonto
  und Steuer lesen die Tabelle nicht (api-kaution.test.ts hält `rentLedger` und `taxReport` vor und nach vier Buchungen
  ohne Verrechnung mit Miete gleich). Fünf Arten, jede bewegt Geld, der Betrag ist immer größer 0: `received`, `interest` erhöhen, `applied`,
  `refunded`, `handedOver` mindern. `purpose` genau bei `applied`.
- **Der Stand wird nie gespeichert**: `depositState` in [shared/deposit.ts](../../shared/deposit.ts), für Server und
  Oberfläche. Ohne Buchung gilt der gespeicherte `depositStatus` (`derived: false`); er wird nie überschrieben und gilt
  wieder, wenn alle Buchungen gelöscht sind. Die Oberfläche schreibt „abgerechnet“ statt „zurückgezahlt“, wenn etwas
  verrechnet wurde; einen gespeicherten Wert dafür gibt es nicht.
- **Nie negativ**: [db/deposits.ts](../../server/src/db/deposits.ts) rechnet `depositProblem` über die Buchungen des Mietverhältnisses
  nach der gedachten Änderung, auch beim Ändern und Löschen (400 mit Tag und Betrag). Geordnet nach Datum, am selben
  Tag nach Einfügung.
- **Übergabe an den Erwerber** (`handedOver`, #1169): nach Verkauf oder Übertragung, nie als Rückzahlung gezählt oder
  beschriftet. `handOverProblem` (shared/archive.ts) ist die eine Regel für Route, Auswahl und Kontoauszug: archiviert als
  verkauft oder übertragen. **Endete das Mietverhältnis vor dem Übergang, wird gefragt und nicht gesperrt** (`handOverQuestion`,
  im Fenster und im Kontoauszug, dort nie von selbst vorgeschlagen): Der Erwerber tritt nur dann nicht ein, wenn der Mieter vor dem
  Eigentumswechsel auch ausgezogen ist (BGH VIII ZR 219/06, Leitsatz a, Rn. 8); wohnt er trotz Vertragsende noch dort, soll er nach
  wohl herrschender Meinung eintreten (Rn. 9, gelesen am 23.12.2026 bei bundesgerichtshof.de). Ist eine Übergabe gebucht und das
  Objekt nicht als verkauft archiviert, fragt `handOverToCheck` nach, bis sie gelöscht oder danach ebenso viel eingegangen ist.
  Geprüft wird nur eine neue Übergabe; eine gebuchte bleibt änderbar, auch nach dem Wiederherstellen. Der Tag ist frei, denn übergeben wird vor
  wie nach dem Übergang. **Kein neuer `DepositStatus`**: Liegt nichts mehr da, bleibt es intern bei `zurückgezahlt`, und nur
  `depositStatusLabel` nennt die Übergabe (wie „abgerechnet“). `outCents` der Übersicht enthält sie nicht; die Spalte „Dem
  Erwerber übergeben“ gibt es in Reiter, Bericht, Blatt und CSV nur, wo eine gebucht ist. Die Haftung bleibt: „Kann der Mieter
  die Sicherheit von dem Erwerber nicht erlangen“, zahlt der bisherige Vermieter (§ 566a Satz 2 BGB), auch wenn er sie
  weitergeleitet hat (BGH, Urteil vom 23.01.2013, VIII ZR 143/12, Rn. 17). Einen befreienden Verzicht lässt der BGH nur als
  Individualvereinbarung zu (Rn. 18); Mietfuchs erwähnt ihn nicht. Über § 578 BGB gilt das auch für Gewerbe. Gelesen am
  23.12.2026, das Gesetz bei gesetze-im-internet.de, das Urteil im Volltext bei lexetius.com (2013, 175). Deshalb steht der Ordner
  eines solchen Mietverhältnisses nie unter „Kann weg“.
- **Gebundene Zahlung**: `applied` mit `rent` oder `settlement` legt in derselben Transaktion eine Zahlung an (Notiz
  „Aus der Kaution verrechnet“) und merkt sie in `payment_id`. Mietkonto und Steuer zählen sie über den Weg der
  Zahlungen, keine eigene Regel: Ein Rückstand aus dem Vorjahr landet so bei „Mieten für frühere Jahre“, die
  Nachzahlung bei den Zahlungen aus der Abrechnung. Betrag, Datum, Art und Mietverhältnis der Zahlung ändert nur die
  Buchung (`guardPayment` → `BoundPaymentError`, 409); `replaceBoundPaymentIn` zieht sie nach; `updateDepositEntry`
  leert dabei jede Bestimmung, die zur neuen Art nicht passt (Monat, Abrechnung, Forderung). Wechselt der Zweck
  weg von Miete/Abrechnung, wird der Verweis erst geleert und dann die Zahlung gelöscht (sonst nähme der Fremdschlüssel
  die Buchung mit). `GET /api/payments` kennzeichnet sie mit `fromDeposit` (`PaymentListItem`, keine Spalte); das
  Mietkonto sperrt dann Art und zeigt den Vermerk.
- **Umbuchen** (`POST /api/deposit-entries/from-payment/:paymentId`): aus einer Mietzahlung über 0, die nicht gebunden
  ist, wird ein Eingang; `possibleDeposits` der Steuer trägt dafür `paymentId`. Gebundene Zahlungen nimmt
  `withoutBoundDeposits` in der Route `/api/taxreport/:year` heraus (calc.ts kennt die Buchungen nicht).
- **Der Einbehalt beim Auszug ist keine Buchung**: `tenancies.deposit_hold_cents`/`deposit_hold_note` (Betrag nur mit
  Grund, `DepositHoldError`). Die Aufstellung zum Auszug (client/src/depositSettlement.ts) zieht ihn vom Stand ab,
  höchstens bis 0. `GET /api/deposit-entries/statements` liefert je Mietverhältnis die letzte abgeschlossene Abrechnung
  (aus dem eingefrorenen Stand) mit dem offenen Rest aus den offenen Posten (`openCents`, #791, mit `withLaterPrepayments`
  wie Mietkonto und Cockpit, also auch mit gewechseltem Vorzeichen) und die Zeiträume seiner Wohnzeit ohne Abschluss, deren Frist noch läuft; getrennt
  abgerechnete Heizperioden einer Anlage, die die Wohnung versorgt (Weg d), als `lastHeating` und „Heizkosten …“.
  Dazu `openRentCents` aus dem Mietkonto des laufenden Jahres (Endsaldo zum 31.12. als Schuld, auch noch nicht Fälliges,
  ohne offene Vorauszahlungen, die eine erteilte Abrechnung schon im Saldo führt, `inStatement`): Das
  Seitenfenster fragt nach, bevor eine Verrechnung mit Miete darüber hinausgeht.
- **Gedruckt ist die Aufstellung ein Brief** (client/src/depositLetter.ts, components/DepositLetter.tsx): `LetterHead`
  mit Absender (`effectiveLandlord`), Anschrift (`recipientLines`), Ort und Datum, Betreff mit Wohnung und Objekt, die
  Aufstellung, ein Satz zum Ergebnis, Gruß, Unterschrift; Logo und Briefpapier wie beim Schreiben der Mieterhöhung.
  **Fester Text, nichts eingefroren, keine Bausteine in der Datenbank**; er nennt keine Norm, keine Frist und kein
  „ich/wir“. Bleibt etwas auszuzahlen, fragt er nach dem Konto oder nennt die letzten vier Stellen von `Tenancy.iban` (nie die ganze); eine Nachforderung kennt die
  Aufstellung nicht (nie unter 0), deshalb steht das Konto des Vermieters nicht darauf. Ohne Namen des Vermieters warnt
  das Fenster (`depositSenderMissing`), gedruckt wird trotzdem.
- **Im Anschreiben der Abrechnung** (#897 Punkt 2, #903, shared/letter.ts): `{BankverbindungMieter}` im Guthaben nach dem
  Auszug nennt mit gültiger `Tenancy.iban` (`checkIban`, ebenso der Brief zur Kaution) deren letzte vier Stellen im
  Wortlaut des Briefs zur Kaution, sonst wortgleich die Bitte von vorher. Der Platzhalter setzt einen Satz nach „;“ fort
  und beginnt klein (so seine Beschriftung). `{Kaution}` (Guthaben nach dem Auszug, Nachzahlung, Ausgeglichen) ist „Über Ihre Kaution wird
  gesondert abgerechnet.“, nur wenn `endedBy` gilt und `depositOpenOf` (Stand laut Buchungen bis zum Tag des Briefs über
  0, ohne Buchungen der gespeicherte Stand `erhalten`/`teilweise`, nicht `pledged`/`guarantee`, nicht bei
  `depositMayPassToAcquirer` am Objekt, denn dann kann die Kaution auf den Erwerber übergegangen sein, § 566a BGB; ohne
  übergebene Buchungen nie). Kein Satz zu
  Verrechnung oder Einbehalt: Ob die Kaution die Nachforderung sichert, hängt an der Sicherungsabrede und gilt nicht für
  preisgebundenen Wohnraum (BGH VIII ZR 71/05, gelesen am 13.12.2026). Beide Werte stehen in `values` nur, wo sie vom
  Druck ohne Angabe abweichen (`storedValues`; die Golden-Stände vergleichen `values`), Vorschauen füllen über
  `withLaterFields`. `openLetters` liest alle Buchungen je Aufruf frisch; auf das Objekt eingegrenzt wäre es nicht
  billiger (`listDepositEntries` liest ebenfalls alle und filtert).
- **Freigabe bei Sparbuch und Bürgschaft** (#899): `depositReleaseForm` (shared/deposit.ts) gilt nur bei `pledged` und
  `guarantee` und ab dem Mietende; dann druckt das Fenster „Kaution führen“ auch ohne Buchung ein Schreiben an den Mieter
  (client/src/depositRelease.ts, fester Text wie der Brief zur Kaution, nichts eingefroren, keine neue Spalte). Mit
  `depositHoldCents` gibt es das Sparbuch nur über den Einbehalt hinaus frei bzw. begrenzt die Bürgschaft auf ihn, Titel
  aus `depositReleaseTitle`. `POST /api/tenancies/:id/deposit-release` (409 bei anderer Form oder vor dem Ende) legt den
  Eintrag „von Mietfuchs“ an (`fileGenerated`, Art `schreiben`, Ziel `kaution`), Verlauf „Schreiben zur Freigabe der
  Kaution vermerkt“. Gelesen am 13.12.2026: §§ 1255 Abs. 1, 1273 Abs. 2, 1274 Abs. 1, 1280, 371 BGB im Wortlaut; BGH VII
  ZR 502/99 Rn. 16 und 22 (Rückgabe an die Bürgin, Bürgschaft am Bau); LG Berlin 20 O 613/97 (Mietbürgschaft, §§ 371,
  572 a. F.); BGH VIII ZR 71/05 Leitsatz und Gründe in der Wiedergabe des Berliner Mietervereins (Kaution in Geld).
  Das Cockpit erinnert bei diesen Formen nicht.
- **Cockpit und Steuer**: „Kaution abrechnen“ in „Demnächst fällig“ (#190) je Mietverhältnis mit erreichtem Ende,
  Buchungen und Stand über 0 (`depositsAfterMoveOut` in shared/deposit.ts), ohne Frist; der Sprung öffnet das
  Seitenfenster (`{ kind: 'deposit' }` in client/src/focus.ts). Die Steuer nennt,
  was mit Schaden oder Sonstigem verrechnet wurde, nur mit Betrag.
- **Routen** `GET/POST /api/deposit-entries`, `PUT/DELETE /api/deposit-entries/:id`; das Objekt ergibt sich aus dem
  Mietverhältnis, eine Buchung wechselt es nicht. `insertDepositEntries` schreibt mehrere in einer Transaktion mit
  einem Satz im Verlauf (für den Kontoauszug, #188).
- **Höchstgrenze**: `depositLimit` mit `bgb.deposit-max-months` aus dem Register; `null` bei teilweise inklusiver Miete
  und ohne Kaltmiete am Beginn. Ein Stellplatz als eigener Posten (#829) zählt mit seiner Miete am Beginn zur
  Monatsmiete, wie in `possibleDeposits` (Ableitung: ein Mietverhältnis, im Lexikon so bezeichnet). Nur ein Hinweis am Feld (`depositLimitHint` in client/src/tenancyModel.ts), gespeichert
  wird trotzdem.
- **Recht**: gelesen ist nur § 551 Abs. 1 bis 4 BGB (12.11.2026). BGH VIII ZR 71/05 und die Anleitung zur Anlage V
  zur verrechneten Kaution ließen sich am 12.11.2026 nicht abrufen (BGH 403, ELSTER nur die Hülle). Deshalb kein
  Lexikon „Einbehalt“, kein Vorschlag und keine Frist für den Einbehalt, und die mit der Kaution verrechnete
  Nachzahlung steht in der Zeile der Abrechnung.

## Ratenvereinbarung (#988)

Entwurf mit Rechtslage und Quellen: docs/superpowers/specs/2026-12-18-ratenzahlung-design.md. Schritt 1: Nachzahlung
aus einer Abrechnung (`subject 'settlement'`, `designation` wie `payments.designated_settlement`) oder Mietrückstand
bestimmter Monate (`'arrears'`, `months` mit dem beim Anlegen offenen Betrag). Schritt 2 (#1036): sonstige Forderung
(`'claim'`, `designation` wie `payments.designated_claim`), Raten in „Demnächst fällig“ und Kalender, Raten der Kaution.

- **Immer der ganze Rest** (Nachzahlung und Forderung): Bliebe ein Teil außerhalb, tilgte jede Zahlung zuerst ihn (§ 366
  Abs. 2 BGB), und die Rate, für die der Mieter zahlt, bliebe offen. Einen sofort gezahlten Teil legt man als erste Rate
  an. Teilvereinbarungen aus 0.27 bleiben, und eine Kleinreparatur kann mit ihrer Rechnung wachsen: Der Rest außerhalb
  wird mit eingefordert, Zahlungen nach dem Anlegen zählen aber als Raten (`outsideCents`), denn der Mieter zahlt die
  vereinbarte Rate. Den Betrag einer gespeicherten Forderung sperrt die Vereinbarung (409).
- **Kaution in Raten** ([depositRates.ts](../../shared/depositRates.ts)) ist keine Vereinbarung, sondern ein Recht des
  Mieters (§ 551 Abs. 2 und 4 BGB), deshalb ohne Tabelle und ohne Schalter. Welche Mieten „unmittelbar folgen“, ist eine
  Auslegung: monatliche Teilzahlungen, also nie zwei am selben Tag. § 578 BGB verweist nicht auf § 551, deshalb keine Raten
  bei Gewerbe. § 569 Abs. 2a BGB nur als Hinweis; Verzug prüft Mietfuchs nicht.

- **Prüfen und Schreiben** in [db/installments.ts](../../server/src/db/installments.ts) (`mergeInstallmentPlan`, `InstallmentError`
  400/404/409): Summe der Raten = Betrag, Raten aufsteigend, nicht vor dem Tag der Vereinbarung; eine Nachzahlung und
  ein Monat gehören höchstens einer Vereinbarung (409); beim Anlegen genau (Monat: höchstens), was `/options` als offen
  nennt (Nachzahlung: offene Posten; Forderung: `TenantClaimView.openCents`; Monat: `rentStatement` heute, dieselbe Zahl wie die Zahlungserinnerung). Ein `PUT` ändert
  Tag, Raten (gleiche Summe), Verfallklausel und Notiz, nie Gegenstand, Betrag oder Monate.
- **Stand** ([installments.ts](../../server/src/installments.ts), rein): `planStatus` verteilt das Gezahlte der Reihe nach auf die Raten;
  überfällig ab dem Tag nach der Fälligkeit, ohne Bankgeschäftstage, aber nach § 193 BGB verschoben (`lastPaymentDay`: der
  späteste Werktag aller Länder, damit nie zu früh; das Mietkonto fragt dieselbe Stelle). Gezahlt heißt vereinbart minus noch offen (`paidOf`,
  `openLimitOf`: bei der Nachzahlung das Offene des Postens, beim Rückstand je Monat der zur Vereinbarung gehörende Teil aus
  `rentOpenByMonth`). Raten gelten der Gesamtsumme, keinem Monat: Eine Zahlung mit Bestimmung auf einen vereinbarten
  Monat, auch die gebundene Buchung einer Aufrechnung im Anschreiben (#1013), zählt als Rate. Die Verfallklausel nennt nur
  `lapsedOn`; Mietfuchs stellt den Rest nie von selbst fällig. Die Ansicht trägt beim Rückstand `openMonths` (je Monat
  das Offene, wie `openLimitOf` es summiert). Den Vorschlag für „Zahlung erfassen“ (#1094, Durchsicht M1) rechnet
  **nur auf Anfrage** `GET /api/installment-plans/:id/rates/:index/proposal?today=` (`rateProposalOf`; nicht in der Liste,
  denn jede Probe rechnet das Mietkonto neu: zwei Vereinbarungen 250 ms statt 1,8 s; 404 ohne Rate, 409 nicht fällig
  oder bezahlt). `today` ist der Tag des Browsers (dort entscheidet die Oberfläche „fällig“), angenommen nur bis einen Tag
  neben `today()` des Servers, sonst 400; damit sagt der Server kurz nach Mitternacht nicht „nichts zu zahlen“, wo die
  Oberfläche schon fällig zeigt. Gerechnet wird mit dem ganzen Objekt (der Beginn der Erfassung hängt an den Zahlungen
  aller Mieter, `recordingStart` in rentAllocation.ts; eingegrenzt fielen ältere Monate heraus, Integrationsdurchsicht
  M1), die Mietzahlungen von heute, **nachgerechnet statt nachgebaut** (`rentOpenByMonth` mit den zusätzlichen
  Zahlungen, Kennungen `vorschlag-0000` …, damit ihre Folge in der Tilgung auch ab zehn hält): je Monat der Vereinbarung eine Zahlung bis zu
  seinem Offenen, dann der Rest ohne Monat, jede nur, wenn das Gezahlte der Vereinbarung um genau die Summe steigt und
  kein Monat außerhalb sich ändert; sonst ein leerer Vorschlag (von Hand zuordnen). `designatedComponent` bleibt der
  Aufrechnung vorbehalten (calc.ts liest es als deren Kennzeichen), deshalb schlägt der Server nie „nur Kaltmiete“ vor.
  Tests mit den gebuchten Vorschlägen in api-ratenzahlung.test.ts.
- **Neben der Vereinbarung offen** (#1552, `agreedOpenOf`): „Je Monat höchstens der vereinbarte Betrag“ reicht nicht. Kommt nach dem
  Anlegen eine frühere Teilzahlung zurück, ist im Monat mehr offen als vereinbart, und jede gezahlte Rate verschwand hinter diesem
  Mehr: gezahlt 0, überfällig, Verfallklausel, obwohl der Mieter pünktlich zahlt. Deshalb wird aus den Teilen der Tilgung nach
  `createdOn` der Reihe nach bestimmt, was Rate ist und was daneben liegt. Eine Rückgabe öffnet, was die zurückgenommene Zahlung getilgt
  hatte (`reversesPaidOn`): eine Zahlung bis zum Anlegen daneben, eine Rate wieder als Rate; gleicht ihr
  Betrag genau einer gezahlten Rate, ist es diese, von mehreren gleichen die, die das Mietkonto zurücknahm (#1532). Eine Zahlung deckt zuerst fällige Raten, dann das
  daneben Offene, dann spätere Raten; gleicht ihr Betrag genau einer offenen Rate oder genau dem daneben Offenen
  oder einem zurückgegebenen Betrag, gilt sie dafür. Das ist
  eine Auslegung (der Betrag als stillschweigende Bestimmung), sie ändert nie den Rückstand im Mietkonto, nur welcher Teil Rate
  heißt. `outsideCents` steht nur im Fenster und in der Ansicht; Mietkonto und Zahlungserinnerung zeigen es ohnehin im Rückstand.
- **Nicht mehr geführte Monate** (#1185, `untrackedArrears`): Gebührt die Miete dem Erwerber (#1161) oder läuft sie in einem
  anderen Programm (#1119, auch nach dem Verschieben der Wohnung), ist dort nie etwas offen, und „vereinbart minus offen“
  nannte sie gezahlt. Sie stehen als `untracked` neben gezahlt und offen, auf den spätesten Raten; der Rückstand in calc.ts
  zieht denselben Betrag von den gestundeten Raten ab. Das Verschieben fragt mit dem Betrag, statt den Monat zu verlegen wie
  `earliestElsewhere`: Am neuen Objekt steht er fest, und ein späterer ließe dessen übrige Mieten offen stehen. Ebenso die
  Monate zwischen Vertragsbeginn (`contractStart`) und Beginn der Erfassung (#1188), etwa nach dem Verschieben in ein Objekt,
  dessen Mieten erst später erfasst sind, oder nach dem Löschen der ersten Zahlung.
- **Stundung in der Tilgung** (`deferredRent` am Mietverhältnis, gesetzt in `snapshotFor` über `withDeferred`, nur mit
  Vereinbarung über einen Rückstand): Eine Zahlung ohne Bestimmung nach dem Tag, an dem die Vereinbarung angelegt wurde, tilgt
  von einem Monat der Vereinbarung nur, was mit einer Rate **am Tag der Zahlung oder früher** fällig ist (§ 366 Abs. 2
  BGB: die fällige zuerst; maßgeblich ist der Fälligkeitstag der Rate, nicht ihr Monat: Eine Zahlung am 02.05. tilgt vor
  einer Rate vom 15.05. die Miete für Mai). Unter fälligen Forderungen geht die ältere vor, also der gestundete Monat vor
  der laufenden Miete. Noch nicht fällige Teile kommen im Monat ihrer Rate vor dessen Miete, nach dem Auszug vor „ohne
  Forderung“. Zahlungen davor und Zahlungen mit Monat
  tilgen wie bisher. Ohne Vereinbarung ist `deferredRent` nicht gesetzt und jede Zahlung tilgt wie vorher
  (invariant-ratenzahlung.test.ts gegen dieselbe Tilgung ohne Vereinbarung).
- **Rückstand** (`tenancyAccount`): Mit Stichtag zählt vom Monat nur, was über den noch nicht überfälligen Raten liegt;
  der Rest steht als `RentMonth.deferredCents`, Status `notDue`, wenn alles Offene gestundet ist. Ohne Stichtag (Steuer)
  wie bisher. Offene Posten tragen `installmentPlanId` und `installmentOverdueCents` (`withInstallments` in
  `claimsViewOf`); die Zahlungserinnerung zum Posten fordert nur Überfälliges.
- **Aufrechnung im Anschreiben** (#1013): `baseRentArrears` nimmt von einem Monat der Vereinbarung höchstens seinen
  Rückstand (Teil überfälliger Raten); Gestundetes ist nicht fällig und nicht aufrechenbar (§ 387 BGB).
- **Steuer**: keine eigene Regel, Zufluss am Tag der Zahlung.
- Tests: installments.test.ts, rentAllocation-stundung.test.ts, calc-ratenzahlung.test.ts, api-ratenzahlung.test.ts,
  invariant-ratenzahlung.test.ts.
