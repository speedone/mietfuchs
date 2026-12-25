# Anschreiben, Zahlungs-QR-Code, IBAN

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Anschreiben zur Abrechnung (#415)

Bausteine, Platzhalter und Vorgabetexte stehen einmal in [shared/letter.ts](../../shared/letter.ts), für Server und
Oberfläche. Ein Baustein ist Text mit Platzhaltern aus einer festen Liste (`{Betrag}`, `LETTER_FIELDS`), **ohne
Logik**: Welcher erscheint (Guthaben, Nachzahlung, ausgeglichen, Vorschlag oder eigener Betrag, Belegeinsicht oder
Belege beigefügt), entscheidet `chooseLetterBlocks`. Beträge und Daten formatiert Mietfuchs; ein leerer Wert nimmt
das Leerzeichen davor mit (`{Konto}` ohne IBAN ergibt den bisherigen Satz ohne Konto).

- **Die Vorgaben sind die bisherigen Sätze**, wortgleich, wo es sie gab (letter.test.ts). Neu: Betreff, Anrede,
  Einleitung, „ausgeglichen“ (bei 0 € stand vorher „Guthaben von 0,00 €“), Schluss, Gruß, Unterschrift.
- **Guthaben nach dem Auszug** (#691, Baustein `creditMovedOut`, Schritt 0107): Endet das Mietverhältnis im abgerechneten
  Zeitraum oder vor dem Tag des Briefs (`endedBy` in shared/letter.ts, `asOf`), trägt das Anschreiben `ended: true` (friert
  mit ein), und `chooseLetterBlocks` nimmt bei einem Guthaben diesen Baustein statt `credit`: Es gibt keine nächste
  Mietzahlung zum Verrechnen, der Satz fragt nach der Bankverbindung. Ohne die Angabe (vorher eingefroren) bleibt
  `credit`. **Umzug im Haus ist kein Auszug**: ein Mietverhältnis desselben Mieters, das nach dem Beginn des beendeten beginnt (auch überlappend), (gleicher Name ohne Groß und
  Klein und Leerraum, das Modell kennt keine Person) im selben Objekt, das am Tag des Briefs läuft. **Eigener Text zu
  `credit`** (Durchsicht): Hat das Mietverhältnis selbst einen und keinen zu `creditMovedOut`, gilt er auch nach dem
  Auszug (`movedOutTexts`, dieselbe Regel in `lettersOf` und im Fenster des Mieters, das sie so anzeigt; ohne Datenanweisung). Hat nur Vorlage oder Objekt einen und keine Ebene einen zu
  `creditMovedOut` (`creditTextUnused`), steht die Vorgabe; das Fenster „Anschreiben bearbeiten“ sagt es am Baustein
  (`creditMovedOutHint` in client/src/letterForm.ts) und „Zu prüfen“ je ausgezogenem Mieter mit Guthaben
  (`page.credit-moved-out`, Stufe `hint`, nur offen).
- **Nachzahlung bei Lastschrift** (#945, Baustein `backPaymentDebit`, Schritt 0141): Trägt das Mietverhältnis
  `paymentMethod 'lastschrift'` (Spalte `payment_method`, NULL = Überweisung), setzt `lettersOf` `debit: true` (friert mit
  ein), und `chooseLetterBlocks` nimmt bei einer Nachzahlung diesen Baustein statt `backPayment`; ohne die Angabe (vorher
  eingefroren) bleibt `backPayment`. `{Einzugstag}` ist ein Druckfeld wie `{Datum}` (`RENDER_FIELDS`): `debitDateOf` =
  Datum des Briefs plus `Zahlungsfrist` des Anschreibens (ohne 30), mindestens 14 Kalendertage (`DEBIT_MIN_DAYS`), nicht auf
  einen Bankarbeitstag verschoben. Grund: Die Vorabankündigung muss spätestens 14 Kalendertage vor dem Fälligkeitstag
  versandt sein, sofern nicht anders vereinbart, und darf Teil einer Rechnung sein (SEPA Core Direct Debit Scheme Rulebook
  EPC016-06, Fassung 2017 1.0, Abschnitt 4.3 und PT-04.02, gelesen am 13.12.2026); ein Fälligkeitstag ohne Bankarbeitstag
  wird am nächsten verrechnet (dort 4.3.2). Fälligkeit der Nachzahlung mit Zugang (BGH, Urteil vom 28.05.2008, VIII ZR
  261/07, II. 1 a). `{Einzugskonto}` nennt die Endung einer gültigen `Tenancy.iban`, sonst „von Ihrem Konto“; steht in
  `values` nur bei Lastschrift (`storedValues`), `Einzugstag` nie. Kein Zahlungs-QR-Code (`paymentQrOf`, Grund
  `QR_REASON_DEBIT`), der Ergebniskasten nennt „Einzug per Lastschrift am …“ (`resultRows`). **Guthaben wie bisher**
  (`credit`): Es wird erstattet oder mit der nächsten Mietzahlung verrechnet, bei Lastschrift also im nächsten Monat weniger
  eingezogen; der Satz passt so für beide Zahlungswege. **Der Tag rechnet ab dem Datum des Briefs** (Versanddatum, sonst
  heute), nicht ab dem Zugang; Feld, Lexikon und Anleitung sagen, den Brief an diesem Tag zu verschicken oder das
  Versanddatum einzutragen. **Eigener Text zur Nachzahlung** gilt bei Lastschrift nicht und wird nicht übertragen (er bittet
  meist um Überweisung): `backPaymentTextUnused` und in „Zu prüfen“ `page.back-payment-debit` (Stufe `hint`, nur offen),
  wie `page.credit-moved-out`. Der Seiten-Wächter in letter.test.ts zählt je Gruppe einander ausschließender Bausteine
  (`credit`/`creditMovedOut`, `backPayment`/`backPaymentDebit`) den längeren. Ob das Mandat die Nachzahlung umfasst, kennt
  Mietfuchs nicht; das sagen Feld, Lexikon (`directDebit`) und Anleitung. Lastschrift ohne gültige IBAN sagt das Formular
  als Hinweis am Feld (`debitWithoutIban`).
  **E-Rechnung bei Lastschrift**: Das Modell trägt den Merker `debit: true` (fehlt bei Überweisung und in älteren
  Modellen, deren XML bleibt byte-gleich). Er folgt dem Anschreiben: beim Abschluss derselben Regel, nach der es gerade
  einfriert (`paysByDebit`, shared/letter.ts, auch in `lettersOf`), bei „Rechnung ausstellen“ nach dem Abschluss dem
  eingefrorenen `letters[…].debit` (`IssueScope.letters`, `frozenLettersOf`), nie dem heute geänderten Mietverhältnis.
  `toCii` schreibt dann bei einem Zahlbetrag **keine Zahlungsanweisung** (BG-16, also weder Zahlungsart 58 noch die IBAN
  des Vermieters) und **keinen Tag des Einzugs**: Den nennt allein das Anschreiben als Vorabankündigung, gerechnet vom
  Datum des Briefs, das sich nach dem Ausstellen noch ändert (Versanddatum nachgetragen, späterer Druck, Berichtigung mit
  anderem Datum). BT-20 lautet bei einer Nachzahlung im Brief (`charge.balance.grossCents` < 0, I4a)
  „Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das Anschreiben der Abrechnung.“
  (`DEBIT_TERMS`), aber nur, wenn der Zahlbetrag genau die Nachzahlung des Briefs ist (`payable === -balance.grossCents`);
  sonst, weil die Rechnung offene Vorauszahlungen nicht absetzt (I4b) und der Brief ein Guthaben oder eine kleinere
  Nachzahlung nennt, „Zur Zahlung beachten Sie bitte das Anschreiben der Abrechnung.“ (`SEE_LETTER_TERMS`): Die
  Vorabankündigung im Brief nennt den Betrag der Nachzahlung, BT-115 wäre höher. **Ein anderer Zahlungsweg berichtigt**:
  `correctionPlan` bekommt den Zahlungsweg des Anschreibens (`debitOf`: eingefrorene `letters`, offen `paysByDebit`);
  weicht er vom Merker `debit` der geltenden Rechnung ab und ändert sich dadurch die Zahlungsangabe der Rechnung
  (`paymentChanges`: IBAN und BT-20 aus `toCii` mit dem alten und dem neuen `debit`), gilt das wie ein geänderter Inhalt
  (Berichtigung K, Grund `reopen`), auch in `pendingInvoices` und `standingNotices`. Bei einem Guthaben oder ohne
  Zahlbetrag bleibt die Rechnung für beide Wege gleich, dann `keep`. `paymentPerLetter` steht nicht im Vergleich, und
  `invoiceContentKey`/`invoicePaperKey` bleiben unverändert. Die eingefrorenen Anschreiben liest nur `frozenLettersOf`.
  Dasselbe bei Überweisung (#966): Den Fall hält `invoiceModelOf` beim Ausstellen im Merker `paymentPerLetter` fest
  (Zahlbetrag > 0, `balance.grossCents` >= 0); dann keine BG-16 und BT-20 = `SEE_LETTER_TERMS`, BT-115 bleibt der
  Zahlbetrag nach § 14 Abs. 5 Satz 2 UStG. Der Merker, weil die lesbare Fassung einer Rechnung ohne E-Rechnung bei jedem
  Abruf aus dem Modell entsteht (`invoiceView`; die XML einer E-Rechnung ist abgelegt und wird nur zurückgelesen): Ein
  älteres Modell ohne ihn ergibt dieselbe Fassung wie bisher. Nennt der Brief bei Überweisung eine Nachzahlung und die Rechnung einen höheren
  Zahlbetrag (offene Vorauszahlungen), bleibt es bei Zahlungsart 58 und Zahlungsfrist: Der Rechnungsteil des Briefs nennt den
  Zahlbetrag selbst (`invoiceNotes`: „zusammen mit der Nachzahlung sind … zu zahlen“). Ein Guthaben wie bei Überweisung.
  Warum nicht Zahlungsart 59: Die Gruppe DIRECT DEBIT (BG-19) trägt Mandatsreferenz (BT-89), Gläubiger-ID (BT-90) und
  belastetes Konto (BT-91); die ersten beiden kennt Mietfuchs nicht, und XRechnung verlangt bei 59 die Gruppe
  (BR-DE-25-a) samt BT-90 (BR-DE-30). Geschrieben wird das Kernformat (`urn:cen.eu:en16931:2017`), dort ist BG-16
  optional (die Pflicht BR-DE-1 gilt nur in XRechnung); die Prüfartefakte der EN 16931 für CII prüfen bei BG-16 BR-49
  (Zahlungsart vorhanden), BR-50/BR-61 (Konto bei Überweisung 30/58) und BR-CL-16 (Liste UNTDID 4461).
  `invoicePaperKey` hängt nicht am Zahlungsweg. Tests invoice.test.ts und api-rechnung.test.ts (`#945`).
- **Guthaben mit Aufrechnung** (#1013, Baustein `creditOffset`, Schritt 0145, [letterOffset.ts](../../server/src/letterOffset.ts), Entwurf
  docs/superpowers/specs/2026-12-04-aufrechnung-anschreiben-design.md mit Abschnitt „Umsetzung“): **Nie vorgewählt**, nur
  beim Mieter (`PUT …/letters/:tenancyId` mit `offset`, Zeile in `tenancy_letter_offsets`), nur in der Abrechnung des
  Objekts (in der getrennten Heizkostenabrechnung 400). `openLetters` rechnet dann am Tag des Briefs die offene
  **Grundmiete** fälliger Monate (`openBaseRentOf`, nach `monthDue`, nie Vorauszahlung, Pauschale oder Stellplatz;
  BGH VIII ZR 258/09 Rn. 22), `offsetOf` (shared/letter.ts) nimmt die älteste zuerst (§ 396 Abs. 1 mit der Regel des
  § 366 Abs. 2 BGB) bis das Guthaben aufgebraucht ist; ohne offene Grundmiete bleibt `credit`/`creditMovedOut`. Friert
  als `letters[…].offset` ein (gelesen nur von `frozenOffsets`). **Gebucht wird mit dem Versanddatum** (Zugang, § 130
  BGB): `syncLetterOffsets` in index.ts legt je Monat eine Zahlung Art Miete mit `designatedMonth` und
  `designatedComponent 'baseRent'` und eine Zahlung Art Abrechnung über −Summe mit `designatedSettlement` an (Summe 0,
  Rückstand und Guthaben sinken um genau den Betrag), gebunden in `letter_offset_payments`. Ist ein Monat inzwischen
  bezahlt, antwortet `PUT …/close` 409 mit `offsetChanged` (`offsetChangesOf`, Satz `offsetChangedText`); mit
  `confirmOffset: true` wird nur das noch Offene gebucht. Versanddatum entfernen, ändern oder Wiederöffnen nimmt die
  Buchungen weg (`dropOffsetPayments`) bzw. legt sie neu an. Gebundene Zahlungen ändert nur der Vermerk
  (`offsetPaymentRefusal` in repository.ts, sonst 409); das Mietkonto zeigt sie mit `fromOffset` ohne Bearbeiten.
  **Steuer**: Zufluss und Erstattung am Versanddatum (§ 11 EStG, BFH VIII R 79/91); die Miete zählt dann als Miete
  früherer Jahre, wenn der Monat in einem früheren Jahr liegt (calc-steuer-aufrechnung.test.ts, Zeilen aus
  `offsetBookings`). **Nach der Durchsicht** (Entwurf, Punkte 12 bis 24): Beim Buchen gemessen am Versanddatum
  (`stockAsOf`: Zahlungen bis zu diesem Tag, ohne die eigenen Buchungen; fällig an diesem Tag), die Gegenbuchung höchstens
  das dann noch offene Guthaben; am selben Tag tilgt die Buchung nach den Zahlungen des Mieters (`offsetLast`), ihr Rest
  nie eine Vorauszahlung (sonst Überzahlung, `RentLedgerRow.offsetMissed`). Der Kontoauszug übergeht gebundene Buchungen.
  Gewählt wird nur mit `offsetBenefitsConfirmed: true` (sonst 400, § 394 BGB, BGH IX ZR 310/12; Tag in
  `benefits_confirmed_on`). `GET /api/settlement/:period` nennt offen `offsetOpen` (heute offene Grundmiete je Mieter mit
  Guthaben, ohne die eigenen Buchungen), danach richtet sich das Angebot im Fenster. Nach dem Auszug behält der Baustein
  Kaution und Bankverbindung (`offsetRestText` mit `ended`), ein Rest offener Grundmiete nennt Frist und Konto. Auszug
  und Erinnerung vermerken die Buchung (`RentStatementPayment.fromOffset` mit dem Zeitraum). Tests letter.test.ts,
  rentAllocation.test.ts, api-aufrechnung.test.ts, frozen-pfade.test.ts, invariant-aufrechnung.test.ts.
- **Ebenen** ([db/letters.ts](../../server/src/db/letters.ts), Schritt 0065): `letter_texts` (Installation), `property_letter_texts`
  (fällt mit dem Objekt), `tenancy_letter_texts` und `tenancy_letter_adjustments` je Mietverhältnis und Abrechnung
  (`doc`: Zeitraum, bei Weg d `heating:<Anlage>:<Heizperiode>`; fällt mit dem Mietverhältnis). Eine fehlende Zeile
  heißt „Ebene darüber gilt“, ein leerer Text „weglassen“. `PUT` nach Anwesenheit des Schlüssels, `null` entfernt.
  Die Vorgabe der Anpassung ist die Spalte `print_adjust_suggestion` (der frühere Schalter, ohne Umbenennung, sein
  Wert gilt weiter); `print_fold_marks` ist die Druckeinstellung der Falzmarken.
- **Termine der Vorlage** (#1038, [shared/letterDates.ts](../../shared/letterDates.ts), Schritt 0150, Entwurf
  docs/superpowers/specs/2026-12-19-vorlage-daten-design.md mit der Rechtslage): Je Ebene (alle Objekte, Objekt) Tage bis
  zur Erstattung (`creditDays`, 1 bis 365) und bis zum Einzug per Lastschrift (`debitDays`, 14 bis 365) und Monate bis zur
  neuen Vorauszahlung (`adjustFromMonths`, 1 bis 12, Vorgabe 2). `effectiveLetterDates`: Objekt vor Installation vor
  Vorgabe, je Angabe. Rumpf `letterDates` an beiden `PUT …/letter-texts` (`parseLetterDates`, 400 mit Satz, `null`
  nimmt die Angabe), `GET /api/letter-texts` nennt `letterDates: { installation, property, effective }`. Gerechnet wird
  ab dem Datum des Briefs (Versand, sonst Druck): `{Zahlungstag}` (nur `backPayment`) = Brief + Zahlungsfrist,
  `{Erstattungstag}` (nur `credit`, `creditMovedOut`) = Brief + `creditDays`, sonst Zahlungsfrist, `{Einzugstag}` mit
  `debitDays` vor der Zahlungsfrist, nie unter 14 Tagen. Beide neuen Platzhalter sind `RENDER_FIELDS` (setzt der Druck
  ein, `printFieldValues`). `lettersOf` legt die gesetzten Tage als `StatementLetter.dates` an jeden Brief (friert mit ein,
  additiv; ein Stand ohne druckt nach der Zahlungsfrist wie vorher, `letterPrintDays`) und nimmt `adjustFromMonths` für
  den Monat der Vorgabe (`adjustFromFor`; die Wahl am Mieter geht vor, nie im abgerechneten Zeitraum); ebenso
  `tenancyEndsOf` der Übersicht und die Seite Abrechnung. Der Ergebniskasten nennt „Zahlbar bis zum …“, wenn der Text der
  Nachzahlung `{Zahlungstag}` nennt (`payOnOf`). Bewusst nicht: ein festes Kalenderdatum in der Vorlage (es läge nach
  einem späten Brief davor), die Belehrung nach § 286 Abs. 3 BGB, das Verschieben auf einen Bankarbeitstag. Die
  Vorgaben ergeben das Verhalten vor #1038 (Golden-Tests unverändert). **Monat beim Versand** (Durchsicht): Weicht
  `adjustFromMonths` von 2 ab, friert er als `dates.adjustFromMonths` mit ein (nicht in `letterPrintDays`); die Sätze zum
  Versand (`sentMonthLines` in client/src/prepaymentSteps.ts, `monthNotes` in prepaymentSteps.ts über
  `StepLetter.adjustFromMonths` aus `frozenStepLetters`) prüfen gegen ihn, Wortlaut `adjustRuleText`. Das Fenster nennt
  bei „Ab Monat“ die Herkunft der Vorgabe (`adjustFromSource`), beim nächsten Monat den Hinweis auf die Rückwirkung,
  Tage ohne passenden Platzhalter im Text (`datesWithoutPlaceholder`) und eine Zahlungsfrist unter 14 Tagen mit
  `{Zahlungstag}` (`shortPayDayHint`); die Vorschau rechnet die Tage ab heute (`printFieldValues`). **BT-20 mit dem Zahlungstag** (#1049): Nennt der Text der
  Nachzahlung bei Überweisung `{Zahlungstag}` (`payDayDaysOf` in shared/letter.ts), trägt das Modell der Rechnung
  `payDayDays` (die Zahlungsfrist des Anschreibens), und BT-20 lautet `payDayTerms`: „Zahlbar bis zu dem Tag, den das
  Anschreiben der Abrechnung nennt: N Tage nach dem Datum des Anschreibens.“ Kein Datum und kein BT-9: Das Datum des
  Briefs steht beim Ausstellen nicht fest (wie bei der Lastschrift; auch ein beim Abschluss genanntes Versanddatum lässt
  sich nachtragen oder ändern, und „Rechnung ausstellen“ kennt es oft nicht), deshalb auf allen Wegen derselbe Wortlaut.
  EN 16931 verlangt bei einem Zahlbetrag nur BT-9 oder BT-20 (BR-CO-25, Wortlaut im EDIFACT-Schematron der CEN-Artefakte;
  für CII und UBL dort mit Commit „removed BR-CO-25 from CII and UBL to close #477“ vom 04.04.2026 entfernt, Release
  validation-1.3.16, gelesen am 19.12.2026 auf github.com/ConnectingEurope/eInvoicing-EN16931); `en16931Violations` prüft
  weiter. Eine Zeile in BT-20, die mit „#“ beginnt, läse XRechnung als Skonto (BR-DE-18, xrechnung-schematron). Quelle
  beim Abschluss: die Anschreiben, wie sie gleich einfrieren (`IssueScope.openLetters`, `openLetters` vor
  `issueForSettlement` in beiden Abschlussrouten, ein zweites Lesen, weil das eingefrorene Anschreiben die Nummern der
  Rechnungen braucht); bei „Rechnung ausstellen“ die eingefrorenen (`letters`). Lastschrift, `paymentPerLetter` und
  Guthaben gehen vor. Ein später geänderter Text berichtigt keine Rechnung (wie `paymentPerLetter`, nicht in
  `paymentChanges`): Zahlungsbedingungen sind keine Pflichtangabe nach § 14 Abs. 4 UStG. Ohne Platzhalter fehlt der
  Merker, die XML bleibt byte-gleich. Tests `#1049` in invoice.test.ts, api-rechnung.test.ts, api-rechnung-heizung.test.ts.
  **Monat nach dem folgenden Zeitraum** (#1050): Liegt der Monat der neuen Vorauszahlung
  mehr als zwei Monate hinter dem Ende des folgenden Zeitraums (`nextPeriod` in shared/period.ts, Rhythmus des Objekts
  bzw. der Anlage; beide GET-Routen der Abrechnung nennen `nextPeriodTo`, offen und abgeschlossen, nie eingefroren), sagt
  es `afterNextPeriodHint` (shared/letter.ts) im Fenster des Mieters (nur, wenn der Brief etwas ankündigt) und als Satz im
  Plan des Übernehmens (`StepInput.nextPeriodTo`). Die Schwelle: Die nächste Abrechnung geht frühestens am Tag nach dem
  Ende hinaus und kündigt frühestens den nächsten Monat an; ein Monat bis dahin kann nicht überholt werden. Nur ein
  Hinweis, keine Sperre: § 560 Abs. 4 BGB nennt keinen spätesten Monat, die Erklärung „nach einer Abrechnung“ bleibt
  wirksam; maßgeblich sind die zu erwartenden Kosten des laufenden Jahres, Ausgangspunkt die jeweils letzte Abrechnung
  (BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 12, 15, gelesen auf lexetius.com). Was gilt, wenn zwei Erklärungen
  sich überholen, sagen Gesetz und BGH nicht; der Hinweis nennt nur, was in der Staffel stünde. Eine Sperre träfe auch
  gewollte Fälle (später Brief, kurzer Zeitraum). Tests `#1050` in period.test.ts, prepayment-steps.test.ts,
  api-staffel-anpassung.test.ts, api-rechnung-heizung.test.ts, client LetterDrawer.test.tsx. Tests letter-dates.test.ts,
  prepayment-steps.test.ts, api-anschreiben.test.ts (`#1038`), client letterDatesForm.test.ts, prepaymentSteps.test.ts,
  LetterDrawer.test.tsx, LetterTemplateCard.test.tsx.
- **Je Mieter gespeichert, nicht nur für den Druck**: Druckte der Vermieter einen angepassten Text und schlösse
  danach ab, fröre sonst ein anderer Text ein als der, der beim Mieter liegt. Gespeichert wird nur, solange die
  Abrechnung offen ist (409 danach); beim Wiederöffnen gilt die gespeicherte Anpassung wieder.
- **„Bisher“ ist die letzte Rate vor `from`, die sich vom neuen Betrag unterscheidet** (#762, `prepaymentBeforeFrom` in
  shared/letter.ts, eine Stelle), rückwärts gesucht bis zum Ende des Zeitraums, über die Gesamtrate und, wenn der Brief die
  Teile nennt, auch über den Teil für Heizung; die Teile aus demselben Monat. Ohne neuen Betrag die Rate im Monat vor `from`
  (endet das Mietverhältnis vorher, sein letzter Monat). Daraus: `{VorauszahlungBisher}`, die „bisher“ in `{Aufteilung}`,
  `adjustment.beforeCents`/`heatingBeforeCents` für die Übersicht und die Vorschau im Seitenfenster (`prepaymentBeforeAt`).
  Gilt der neue Betrag vom Zeitraumende bis vor `from` durchgehend (`differs: false`), kündigt `buildLetter` nichts an, auch
  wenn ab `from` eine andere Stufe steht. So gibt es kein „bisher 150 €, neu 150 €“ (Invariante in letter.test.ts), auch nach
  „In die Staffel übernehmen“ und Wiederöffnen an einem späteren Tag. **Der Monat wandert dabei nicht** (#762, Punkt 3,
  Durchsicht M1): Die Übernahme hält fest, was sie übernommen hat (Monat, Betrag, bei zwei Staffeln der Teil für Heizung;
  `tenancy_letter_taken_steps`, Schritt 0112, `saveTakenStep` in db/letters.ts), **getrennt von der Wahl des Nutzers**
  (`tenancy_letter_adjustments` bleibt unberührt, eine spätere Vorgabe „keine Anpassung“ gilt weiter). Ohne eigenen Monat
  nimmt `lettersOf` diesen Monat nur, wenn der Brief genau diesen Betrag (und die Teile) ankündigt und die Staffel die Stufe
  in diesem Monat noch trägt (`takenStageHolds`); sonst gilt `adjustFromFor`, und die offene Abrechnung trägt
  `takenConflicts` (nur Anzeige, „Zu prüfen“ nennt beide Beträge). Nie aus der Staffel abgelesen: Eine von Hand eingetragene
  Stufe mit demselben Betrag ergäbe einen rückwirkenden Monat (§ 560 Abs. 4 BGB wirkt nur für die Zukunft). **Wiederholte
  Ankündigung** (M3): Nennt das Schreiben Monat und Betrag, die ein früher VERSENDETER Abschluss dieses Zeitraums angekündigt
  hat (Historie, `announced` im Plan, `announcedBefore` in der Oberfläche), warnen Plan und Rückfragen nicht „nur für die
  Zukunft“, der Plan sagt, dass das Schreiben die Anpassung wiederholt.
- **Keine Anpassung, wenn das Mietverhältnis vor `from` endet** (#762, `endsBefore`: Ende vor dem ersten Tag des Monats):
  `buildLetter` setzt `newCents` und `from` auf `null`, auch bei einem eigenen Betrag; die Sperre von „In die Staffel
  übernehmen“ nimmt dieselbe Funktion. Besteht es am ersten Tag noch, bleibt die Anpassung (die Vorauszahlung des Monats ist
  mit der Miete zu Beginn, spätestens bis zum dritten Werktag fällig, § 556b Abs. 1 BGB). Das Seitenfenster warnt an der Wahl (`endsBeforeHint`,
  nur mit gewähltem Betrag; den Rat „früheren Monat wählen“ nur, wenn das Ende nach dem Zeitraum liegt), die Tabelle je Mieter
  in ihrer Zeile (`endsBeforeNote`); ein eigener früherer Monat, in dem es noch besteht, kündigt wieder an. Eingefrorene
  Anschreiben bleiben, wie zugestellt.
- **Kein Anpassungssatz bei gleichem Betrag** (Systemprüfung): Entspricht der neue Betrag (Vorschlag oder eigener) der
  Vorauszahlung, die schon am Ende des abgerechneten Zeitraums galt (`prepaymentAtPeriodEnd`, bewusst nicht das „bisher“) **und**
  im Monat der Anpassung weiter gilt (`unchangedPrepayment`, in der Abgrenzung des Vorschlags), setzt `buildLetter`
  `newCents` und `from` auf `null`, und `chooseLetterBlocks` wählt keinen Baustein. **Beides, nie nur der Monat**: Eine
  Stufe nach dem Zeitraum, ob mit „In die Staffel übernehmen“ oder vorab von Hand eingetragen, ist die Anpassung, die der
  Brief nach § 560 Abs. 4 BGB erklärt; nach Übernehmen, Wiederöffnen und Neuabschluss bleiben Satz und Plan
  (api-staffel-anpassung.test.ts). Entschieden wird beim Erzeugen, nicht bei der Auswahl: Ein eingefrorenes Anschreiben
  trägt seinen Betrag im Stand und druckt weiter wie zugestellt.
- **Der Server setzt die Werte ein** (`lettersOf` in shared/letter.ts, gelesen über `lettersFor` in
  [letter.ts](../../server/src/letter.ts)) und liefert `letters` neben `statements`, offen wie abgeschlossen. **Der Abschluss friert
  es im Stand ein** (im selben Vorgang wie die Zahlen); danach ändert keine Vorlage mehr, was zugestellt wurde.
  `{Datum}` und `{AnzahlBelege}` bleiben Platzhalter, denn sie gehören zum Druck (Versanddatum, mitgedruckte
  Belege). `deviation` vergleicht weiter nur Zahlen.
- **Vor #415 abgeschlossen** heißt: kein Anschreiben im Stand, und die Route ergänzt auch keines (`letters` fehlt).
  Was zugestellt wurde, ändert eine Programmänderung nicht rückwirkend; die Seite druckt den bisherigen Aufbau.
- Werte werden beim Einsetzen maskiert (`{`, `}` in einem Namen), damit der zweite Durchgang beim Druck sie nie als
  Platzhalter liest. Absender, Rücksendeangabe und Anschrift stehen im Anschreiben (`sender`, `recipient`) und
  frieren mit ein. `PUT /api/letter-texts` schreibt Texte und Vorgabe der Anpassung in einer Transaktion.
- **Geprüft wird beim Speichern** mit `parseLetterTexts` (unbekannter Platzhalter, ein Platzhalter, den es im
  Baustein nicht gibt, einzelne Klammern, Länge): 400 mit dem Baustein im Satz. Backup und Wiederherstellen nehmen
  die Tabellen mit dem Schnappschuss der Datenbank mit; ein Archiv ohne sie ergibt die Vorgaben, der eingefrorene
  Eingang kennt sie nicht. Validator und Umstieg berührt das nicht (die db.json kennt kein Anschreiben).
- **Teil 2**: Anschrift und Kontakt des Vermieters (`settings.landlord_address`/`landlord_contact`, am Objekt abweichend,
  `null` heißt Vorgabe, `effectiveLandlord`) ergeben Rücksendeangabe (`returnLine`: mit Anschrift „Name · Anschrift“, sonst
  wie bisher `letterhead`), Anschrift im Kopf und die Fußzeile (`footerLine`); alles steht in `sender` und friert ein.
  Die Anrede je Mietverhältnis (`tenancies.letter_salutation`) setzt `{Anrede}` ein (`salutationOf`: ohne Angabe „Guten
  Tag {Name},“, ohne Satzzeichen am Ende ein Komma); die Vorgabe des Bausteins ist jetzt `{Anrede}`, was ohne Anrede
  denselben Satz ergibt. „Anschreiben mitdrucken“ (`settings.print_letter`, `properties.print_letter`) und die Fußzeile
  (`settings.print_footer`) sind nur Druck: Eingefroren wird immer dasselbe Anschreiben. `PUT /api/settings` lehnt bei
  diesen Feldern eine Angabe falscher Art mit 400 ab (`nullableLine`, höchstens 200 Zeichen, Umbrüche werden „, “).
- **Der Schlüssel `doc` nennt das Objekt** (Integrationsdurchsicht): `<Objekt>:<Zeitraum>` bzw.
  `heating:<Anlage>:<Heizperiode>` (`letterDoc`); Schritt 0068 schreibt vorhandene Zeilen um. Der Wechsel des
  Abrechnungszeitraums (periodChange.ts) und der Heizperiode (heatingPeriodChange.ts) entfernen die Zeilen jedes
  Schlüssels, dessen Zeitraum sich ändert, und nennen sie in der Vorschau (`letters`, in der Marke); wechselt ein
  Mietverhältnis das Objekt, entfallen seine offenen Zeilen (`dropOpenTenancyLetters`, im Vorgang des Wechsels), die
  abgeschlossener Abrechnungen bleiben; ebenso beim Objektwechsel einer Wohnung für alle ihre Mietverhältnisse. Das
  Ausschalten der getrennten Heizkostenabrechnung und das Entfernen der Anlage entfernen die offenen Zeilen
  `heating:<Anlage>:…` (`dropOpenHeatingLetters`). Falsche Angaben zu Anschrift, Kontakt, Anrede und „mitdrucken“ sind
  ein `LetterInputError` (400).
- **Teil 2b: Logo und Briefpapier** (Regeln in [shared/letterDesign.ts](../../shared/letterDesign.ts), Dateien in
  [letterDesign.ts](../../server/src/letterDesign.ts), Zeilen in [db/letterDesign.ts](../../server/src/db/letterDesign.ts), Schritt 0070): Tabellen
  `letter_design` (eine Zeile, Installation; ohne Zeile die Vorgaben) und `property_letter_designs` (eigene Gestaltung
  je Objekt, CASCADE; ohne Zeile gilt die der Installation). Die Dateien liegen in `briefpapier/` im Datenordner,
  **Namen vergibt der Server** (`logo|paper-<16 Hex>.<Endung>`, Art am Inhalt erkannt, nie am Namen), nur PNG, JPG und
  (Briefpapier) PDF, Grenzen 2 MB (Logo) und 10 MB (Briefpapier). **Kein SVG** (Durchsicht S1): Eine Musterprüfung auf
  Skripte war umgehbar; die Oberfläche wandelt ein gewähltes SVG vor dem Hochladen in ein PNG um (300 dpi). Der Rand oben
  geht bis 70 mm (M1: Chromium wiederholt den Tabellenkopf ab rund einem Viertel der Seitenhöhe nicht mehr). **Ein Pfad entsteht nur aus einem Namen der eigenen
  Liste** (`designFilePath` setzt den Eintrag aus `referencedDesignFiles` ein, nie den Namen der Anfrage). Ausgeliefert
  mit `nosniff` und `Content-Security-Policy: … sandbox` (ein SVG, in einem eigenen Fenster geöffnet, führt nichts
  aus). `PUT` als Formular (`design` als JSON mit `keep`/`remove`/`new` je Datei, die Dateien daneben): erst die neuen
  Dateien schreiben, dann die Zeile in einer Transaktion, danach weg, was **keine** Gestaltung mehr nennt (Installation
  und Objekt können dieselbe Datei nennen, die eigene beginnt mit der Vorgabe); scheitert die Transaktion, gehen die
  neuen wieder weg. Das Löschen eines Objekts räumt seine Dateien ebenso. **Die Gestaltung ist Druck und friert nicht
  ein**: Sie ändert nur das Aussehen, nie eine Angabe. Backup packt `briefpapier/`, das Wiederherstellen nimmt nur Namen
  der eigenen Gestalt bis 10 MB, deren Inhalt zur Endung passt (`archivedDesignProblem`, sonst 400, nichts ersetzt).
  `GET /api/letter-design` nennt eine Datei, die im Ordner fehlt, als `null` und in `missing` (`presentDesign`, M2); die
  Seite druckt dann ohne sie. Die Seitenzahl einer PDF prüft nur die Oberfläche; der Server druckt ohnehin nur Seite 1. Eine Vorversion (#318) enthält nur die Datenbank; ein seither
  ersetztes Logo fehlt dann, die Antwort nennt es. Routen: `GET /api/letter-design` (`?property=`),
  `GET /api/letter-design/files/:name`, `PUT /api/letter-design`, `PUT /api/properties/:id/letter-design` (dazu `own`).
- **Druck nach DIN 5008** (#415): `sender.contact` (Kontakt für den Informationsblock), `premises` (Anschrift des
  Objekts, Wohnfläche der Wohnung, `null` ohne Fläche) und `labor35a` (je Position mit Lohnanteil Rechnungsbetrag und
  Lohnanteil der Rechnung) setzt `lettersOf` aus `units` und `costItems` der Route; sie frieren mit ein. Die Anschrift
  (`recipient`) nennt die Lage der Wohnung nicht mehr; eingefrorene behalten sie.
- **Vorgaben der Anpassung** (#947, [shared/adjustRules.ts](../../shared/adjustRules.ts), Schritt 0142): Erhöhungen und
  Senkungen vorschlagen (ja/nein), je eine Schwelle in Cent je Monat („mindestens“, genau an ihr wird vorgeschlagen) und der
  Schritt der Rundung (1, 5, 10, 20, 50 €). Tabellen `letter_adjust_rules` (eine Zeile) und `property_letter_adjust_rules`
  (je Objekt, fällt mit ihm), je Spalte `NULL` = Ebene darüber, Grenzen als CHECK wie in `parseAdjustRules`; ohne jede
  Angabe fällt die Zeile weg. `effectiveAdjustRules` (Objekt vor allen Objekten vor `DEFAULT_ADJUST_RULES`, die das
  Verhalten vor #947 ergeben) geht als `LetterSource.adjustRules` in `lettersOf`: Der Vorschlag ist **immer** auf den
  Schritt gerundet (`steppedSuggestion`, kaufmännisch vom schon auf Euro gerundeten Vorschlag aus; Durchsicht S2: nur wenn
  der gerundete über 0 und auf derselben Seite des „bisher“ im Monat vor der Anpassung liegt wie der Vorschlag, sonst der
  auf Euro gerundete; genau auf „bisher“ gerundet ist keine Änderung, `same` greift, Nachprüfung S-a; calc.ts und `suggestedMonthlyCents` bleiben, deshalb kein neues Feld am Statement und vat-neutral
  unverändert). **Gerundet wird nur die Summe** (Durchsicht K1, bleibt so): Bei zwei Staffeln bleibt der Teil für Heizung
  und Warmwasser (`suggestedHeatingMonthlyCents`), die übrigen Nebenkosten nehmen die Differenz auf.
  Schwelle und Richtung (`withheldBy` gegen das „bisher“ des Briefs, nur wenn `differs`; gemessen wird der gerundete
  Vorschlag, also der Betrag, den der Brief ankündigte) gelten **nur für die Vorgabe**: Hat der Mieter eine eigene Wahl
  (`tenancy_letter_adjustments`), gilt sie. **Übernommene Stufe** (Durchsicht M1): Trägt die Staffel eine übernommene
  Stufe noch (`takenStageHolds`), baut `lettersOf` den Brief zu ihrem Monat ohne Schwelle und Richtung (`make(from,
  false)`); sonst fiele nach dem Wiederöffnen eine Anpassung stumm weg, die das Mietkonto längst fordert. Hält die Vorgabe
  zurück, trägt der Brief `mode: 'none'` ohne Betrag und `adjustment.withheld` (Grund, gerundeter Vorschlag, „bisher“,
  Schwelle; additiv, friert mit ein, gelesen von `frozenOverviewOf`): Seitenfenster (`withheldText`), Tabelle der Seite
  Abrechnung (`withheldLetterNote`) und „Ergebnis je Mieter“ (`OverviewSettledRow.withheld`, `withheldNote`, auch in der
  Datei) nennen so die Entscheidung des Servers (Durchsicht K2, S1). Der Verlauf nennt eine Anfrage nur mit Vorgaben
  „Vorgaben zur Anpassung der Vorauszahlung geändert“ (`routeSentence`, K4). Nichts davon friert gesondert ein: Das Anschreiben friert mit dem Abschluss ein wie bisher,
  spätere Vorgaben ändern es nicht. `GET /api/letter-texts` nennt `adjustRules` (`installation`, `property`, `effective`);
  beide `PUT` nehmen `adjustRules` (Teilangabe, `null` nimmt weg) im selben Vorgang wie die Texte, Ungültiges ist 400
  vor jedem Schreiben. Das Fenster des Mieters zeigt den gerundeten Vorschlag und, wenn die Vorgabe zurückhält, warum
  (`withheldText`). § 560 Abs. 4 BGB „kann“: ein Recht, keine Pflicht (Lexikon „Vorauszahlung“).
- Routen: `GET`/`PUT /api/letter-texts` (Installation, `adjustDefault`, `printLetter`, `adjustRules`), `PUT /api/properties/:id/letter-texts` (dazu `printLetter`, `null` = Vorgabe, `adjustRules`),
  `GET …/letters` und `PUT …/letters/:tenancyId` unter `/api/settlement/:period` und
  `/api/heating-settlement/:plant/:period`.

- **Monat der Anpassung und Übernahme in die Staffel** (#317, [prepaymentSteps.ts](../../server/src/prepaymentSteps.ts)): Das
  Anschreiben nennt den Monat (`{AnpassungAb}`, `StatementLetter.adjustment.from`); ohne eigene Angabe des Mieters
  (`tenancy_letter_adjustments.from_month`, Schritte 0073/0074) ist es der übernächste nach dem Tag des Briefs
  (`adjustFromFor`, `LetterSource.asOf` = `today()`, mit dem Abschluss eingefroren), **nie im abgerechneten Zeitraum**
  (dann der erste Monat danach); eine eigene Angabe im Zeitraum lehnt `PUT …/letters/:tenancyId` mit 400 ab. Das ist eine vorsichtige
  Vorgabe; § 560 Abs. 4 BGB nennt keine Frist (AG Mannheim, 8 C 552/06, Rn. 29: nächster Fälligkeitstermin).
  `POST …/prepayment-steps/plan` (unter `/api/settlement/:period` und `/api/heating-settlement/:plant/:period`) liest
  nur die abgeschlossene Abrechnung (sonst 409): je Mieter Betrag und Monat aus dem eingefrorenen Anschreiben (vor
  #317 ohne Monat: übernächster nach Versand bzw. Abschluss), Staffel (`heatingPrepayments` bei Weg d), Stand, Stufen
  ab dem Monat, Sätze zu Versand und Zugang, Fehler der Abrechnung (`blockingErrors` der eingefrorenen Hinweise),
  dazu eine Marke. `POST …/prepayment-steps` schreibt nur mit dieser Marke (sonst 409 mit neuem Plan), über
  `patchTenancyIn` (Verschmelzung und Wächter wie `PUT /api/tenancies/:id`) in einer Transaktion; eine Stufe desselben
  Monats wird ersetzt, spätere bleiben. Ein geänderter Monat im abgerechneten Zeitraum ist eine 400; steht er so im
  Schreiben, ist die Zeile gesperrt (`fixMonth`) und wird nie geschrieben. `earlier` nennt Stufen zwischen Zeitraumende
  und Monat. Gesperrt: Mietverhältnis
  endet vorher, oder eine Gesamtabrechnung neben einer eigenen Heizstaffel, deren Schreiben die Teile nicht nennt (der Betrag
  gilt beiden; nicht geraten). Nennt es sie (#704, `adjustment.heatingCents`, docs/heizung.md „Anpassung je Teil“), schreibt
  die Übernahme beide Staffeln in einem Vorgang je Mietverhältnis (`PrepaymentStepItem.heating`). Deckt die zweite
  Vorauszahlung laut dem eingefrorenen Stand auch Wasser/Abwasser (#712, `adjustment.coversWater` oder
  `secondPrepaymentCoversWater` der Aufstellung, gelesen in `frozenStepLetters`), trägt der Plan es am zweiten Teil
  (`heating.coversWater`), und Sperre und Oberfläche nennen ihn über `secondPrepaymentLabel` (shared/heatingModel.ts;
  Regeln in docs/heizung.md „Was die zweite Vorauszahlung deckt“).
  Rückfragen formuliert die Oberfläche (client/src/prepaymentSteps.ts) mit gelesenen Fundstellen: BGH VIII ZR 246/11
  (Leitsatz), VIII ZR 271/10 (Leitsatz 2), AG Köln 203 C 73/23 (Rn. 27).
- **Export als Daten** (#415 Teil 3, [settlementExport.ts](../../server/src/settlementExport.ts)): `GET /api/settlement/:period/export?format=json|csv`
  (`?property=` und Zeitraum wie die Abrechnung). Eine Stelle baut die Form; bei Abschluss gilt nur der eingefrorene
  Stand plus Rahmen (`frozenExportable`, nichts wird neu gerechnet; fehlen Pflichtfelder: 409). JSON: `format:
  'mietfuchs-abrechnung'`, `version: 2` (#316: je Mieter `charge` über `chargeOf` und `invoice`, je Zeile `inputVatCents`; `balanceCents = prepaymentCents − charge.costsCents`), Beträge in Cent, je Mieter alle gedruckten Angaben (auch `prepaymentNote`,
  `heatingOnly`, `recommendedDeadline`, gewählte `adjustment`), je Zeile `kind`, dazu `heating` (die Blöcke wie die
  API sie liefert) und `draft`/`errors` bei einer offenen Abrechnung mit Fehlern (`blockingErrors`). CSV: Zeilen und
  Summen (bei `isVatInvoice` dazu Netto, Steuer je Satz, steuerfrei, brutto und die Vorauszahlungen netto und Steuer), die Art einer Sonderzeile statt „Position“, der Kopf „Gesamtkosten bzw. Anteil an der Gemeinschaft“ wie auf
  der Seite, vorweg eine Hinweiszeile bei Entwurf und eine, dass die Angaben der Heizkostenabrechnung nur im JSON
  stehen; Helfer aus taxReceipts.ts (BOM, Semikolon, deutsche Euro, Apostroph vor = + - @, auch nach Leerraum).
  Nur Zahlen und Namen wie auf der Abrechnung, keine Anschrift, Bank oder Anschreibentexte. Nicht für die
  Heizkostenabrechnung nach Weg d. Ändert sich die Form nach der Veröffentlichung, `version` anheben.

## Zahlungs-QR-Code (#624)

Entwurf: [docs/superpowers/specs/2026-11-09-zahlungs-qr-design.md](../superpowers/specs/2026-11-09-zahlungs-qr-design.md).

- **Inhalt** in [shared/epcQr.ts](../../shared/epcQr.ts) nach EPC069-12 v3.0: Fassung 002 (ohne BIC), UTF-8, höchstens
  331 Byte (erst der Zweck, dann der Name gekürzt), kein Trenner nach dem letzten belegten Element. **Nur IBANs aus dem
  EWR** (`EEA_COUNTRIES`), denn das Modell kennt keine BIC. `epcText` bildet auf den SEPA-Zeichensatz mit Umlauten ab
  (Striche zu `-`, Anführungszeichen zu `'`, é zu e, Rest fällt weg); Sonderzeichen dort nur als `\u`-Escape
  (Wächter Geviertstrich und Anrede).
- **Verwendungszweck = Baustein `paymentPurpose`** des Anschreibens, Vorgabe `{Name}, {Wohnung}, {Abrechnung}` (Name
  vorn, gekürzt wird hinten). Dieselben Ebenen und dasselbe Einfrieren wie jeder Baustein, aber **kein Absatz**:
  `chooseLetterBlocks`/`statementBlocks` nehmen ihn nie auf. Die Liste der Bausteine steht dreimal (shared/letter.ts,
  `LetterBlock` in shared/types.ts, schema.ts mit CHECK in drei Tabellen, Schritt 0094, 0107 für `creditMovedOut`, zuletzt 0141 für `backPaymentDebit`).
- **Schalter `settings.printPaymentQr`** (Spalte `print_payment_qr`, ohne Angabe aus) ist nur Druck wie die Fußzeile;
  `PUT /api/settings` lehnt eine Angabe außer ja/nein mit 400 ab.
- **IBAN und Empfänger kommen aus dem Anschreiben** (`values.IBAN`, `values.Vermieter`, über `effectiveLandlord`, die
  Angabe am Objekt geht vor), der Betrag aus der Aufstellung; abgeschlossen also eingefroren. Ein vor #624 eingefrorenes
  Anschreiben (ohne `paymentPurpose`) bekommt keinen Code. Entschieden und gezeichnet wird im Client
  (client/src/paymentQr.ts, components/PaymentQr.tsx).
- **Der Code hängt am Satz zur Nachzahlung**: Ist der Baustein `backPayment` geleert, entfällt der Code mit ihm. Warum
  bei einer Nachzahlung kein Code entsteht (vor #624 abgeschlossen, Satz geleert, kein Vermieter oder keine IBAN aus dem
  EWR), sagt das Druckfenster je gewähltem Mieter (`paymentQrReason`), immer aus dem Anschreiben, nie aus den
  Einstellungen von heute.

## Eigene Texte in Zahlungserinnerung und Schreiben zur Forderung (#1225)

- **Vier Arten** (`DemandLetterKind`): Erinnerung zur Miete, zur Nachzahlung, zur Forderung und das Schreiben zur Forderung, je mit
  eigenen Vorlagen in `demand_letter_texts` und `property_demand_letter_texts` (`GET`/`PUT /api/demand-letter-texts/:kind`,
  `PUT /api/properties/:id/demand-letter-texts/:kind`). Texte nur für einen Druck bleiben im Fenster, wie das Schreiben selbst.
- **Gemeinsamer Unterbau** mit der Mieterhöhung: [shared/letterTextSet.ts](../../shared/letterTextSet.ts) (Prüfung, Einsetzen, Ebenen),
  [letterTextsForm.ts](../../client/src/letterTextsForm.ts), `LetterTextFields` und `LetterTextTemplateCard`.
- **Die Einleitung ist ein eigener Absatz**, sie ersetzt den Satz mit dem Stand nicht: Der trägt bei der Nachzahlung Ergebnis,
  Gezahltes und Gestundetes. Mit Einleitung oder nach einer Anrede mit Ausrufezeichen beginnt er groß (`afterIntro`).
- **Verwendungszweck**: Ohne eigenen Text bleibt er unverändert. Mit eigenem steht im Satz nur, was der QR-Code fasst (`epcText`). Der
  Kontoauszug erkennt nur die Form, die Mietfuchs selbst schreibt (`{Zweck}`); alles andere behandelt er wie eine gewöhnliche Zahlung,
  und das steht am Feld (`note`). Gesperrt ist nur „Kaution“, weil daraus ein falscher Vorschlag würde. Gekürzt wird weiter nur der Grund der Forderung, jetzt so, dass auch
  die eigenen Worte passen; reicht das nicht, hält eine Meldung den Druck an.

## Freie Briefe (#1226)

- **Ein Fenster für alle Empfänger** ([FreeLetterDrawer.tsx](../../client/src/components/FreeLetterDrawer.tsx)): Der Aufrufer reicht
  fertige Empfänger (`LetterRecipient`, [freeLetter.ts](../../client/src/freeLetter.ts)) mit Briefkopf, Werten der Platzhalter und
  fehlenden Angaben herein. Jeder Brief entsteht nur aus seinem Empfänger; so steht nie etwas über einen anderen darin.
- **Vorlagen** (`free_letter_templates`) gelten für alle Objekte, getrennt nach Empfängerart; sie behalten die Platzhalter. Verwaltet
  werden sie im Fenster selbst und in den Einstellungen (#1309, [OwnLetterTemplates.tsx](../../client/src/components/OwnLetterTemplates.tsx));
  Felder, Prüfung und Speichern haben beide aus FreeLetterFields.tsx, LetterTemplateParts.tsx und letterTemplates.ts.
- **Ablage**: ein Eintrag „von Mietfuchs“ in den Unterlagen (Zusatz `#brief` am Bezug, nicht im Steuer-ZIP) und dazu in `filed_letters` der
  fertige Brief. Er geht mit dem Eintrag. Abgelegt wird vor dem Druck; scheitert das, wird nicht gedruckt. Derselbe Brief desselben
  Tages bleibt ein Eintrag; mit gleichem Betreff und anderem Text fragt das Fenster, ob er ersetzt oder dazugelegt wird
  (`SameLetterQuestion`). Der Rumpf von `POST /api/letters` darf 20 MB groß sein, für 500 Briefe zu 10.000 Zeichen. Im Browser gibt es keine PDF, die sich ablegen ließe, deshalb der Inhalt und nicht die Datei.
- **Als Ausgangstext dient nur der Text mit Platzhaltern** (`texts`), der mit abgelegt wird. Der fertige Brief nennt schon einen Mieter;
  eine Vorlage daraus trüge seinen Namen in jeden weiteren Brief. Zusätzlich warnt das Fenster, wenn der Name eines Mieters im Text
  steht, der nicht Empfänger ist ([letterNames.ts](../../client/src/letterNames.ts)). Ein umgehängter Brief wird nicht mehr angeboten und auch
  nicht ersetzt; ein Dienstleister gilt dabei nach seiner Kennung, nicht nach dem Namen.

**An mehrere Mieter (#1227)**, [tenantLetters.ts](../../client/src/tenantLetters.ts): je Mietverhältnis ein Brief, nie einer für
zwei. „Ganzes Objekt“ wählt die laufenden vor; eine Garage, ein Stellplatz oder Lager bleibt abgewählt, wenn ein laufender Mieter
gleichen Namens im Objekt schon einen Brief bekommt. Zwei Wohnungen mit gleichem Namen bekommen beide Post: Ob es derselbe Mensch
ist, weiß Mietfuchs nicht, und ein fehlender Brief wiegt schwerer als ein doppelter.

**An einen Dienstleister (#1228)**, `contractorRecipient` in [freeLetter.ts](../../client/src/freeLetter.ts): dasselbe Fenster mit eigenen
Platzhaltern und eigenen Vorlagen (`audience`). Kein Platzhalter nennt den Mieter, und unter „Womit beginnen?“ stehen nur Briefe an
dieselbe Firma. Das entscheidet der Server (`listFiledLetters`) nach dem Empfänger, der am abgelegten Brief festgehalten ist
(`addressee`), nie nach dem Bezug in den Unterlagen: Der verliert das Mietverhältnis, wenn es gelöscht wird. Ohne Empfänger wird nichts
angeboten; die Beschreibung der Arbeit ist freier Text und geht nur hinein, wenn der Vermieter sie einsetzt. Abgelegt wird an der
Arbeit, ohne sie am gewählten Objekt, denn ein Dokument gehört immer zu einem Objekt.

## IBAN (#279)

Die Prüfung nach ISO 13616 steht einmal in [shared/iban.ts](../../shared/iban.ts). Geprüft wird nur
beim Speichern über die Routen (`acceptIban` in [iban.ts](../../server/src/iban.ts)) und im Formular
([client/src/ibanField.ts](../../client/src/ibanField.ts)), und **nur eine neu gesetzte oder
geänderte**: Eine gespeicherte ungültige, die unverändert mitkommt, hindert das Speichern nicht.
Backup, Wiederherstellen, Umstieg und Validator prüfen bewusst nicht (krumm, nicht kaputt). Leer
ist erlaubt. Das Cockpit nennt ungültige IBANs des gewählten Objekts als ruhigen Hinweis
([client/src/ibanCheck.ts](../../client/src/ibanCheck.ts)).
