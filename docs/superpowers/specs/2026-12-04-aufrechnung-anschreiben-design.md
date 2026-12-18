# Aufrechnung im Anschreiben (#790, Teil 2) - Entwurf

Stand 04.12.2026. Teil 1 von #790 (Wahl zwischen gezahlten und vereinbarten Vorauszahlungen beim Abschließen) ist
umgesetzt; dieser Teil ist **nicht** umgesetzt, weil er Migration, neuen Baustein, Buchung im Mietkonto, offene Posten
und Steuer zugleich berührt und eine Rechtsfrage offen bleibt (unten). Rechtliche Aussagen nur mit den Fundstellen aus
dem Issue.

## Ausgangslage

Der Baustein zum Guthaben sagt „… wird Ihnen erstattet bzw. mit der nächsten Mietzahlung verrechnet“. Das ist keine
eindeutige Aufrechnung gegen einen bestimmten fälligen Rückstand: „bzw.“ lässt offen, was geschieht, und die nächste
Miete ist am Briefdatum noch nicht fällig (§§ 387, 388 BGB; die Erklärung ist bedingungsfeindlich, § 388 Satz 2 BGB).

## Vorschlag

1. **Neuer Baustein `creditOffset`** in den Anschreiben (Liste der Bausteine, Vorlage aller Objekte, Objekt, Mieter wie
   die übrigen), **nie vorgewählt**. Wählbar nur, wenn
   - die Abrechnung des Mieters ein Guthaben ergibt und
   - am Briefdatum ein fälliger Mietrückstand eines bestimmten Monats im Mietkonto steht (`monthCoverage`, Fälligkeit
     nach der Regel des Mietverhältnisses, Feiertage des Objekts).

   Text (Vorschlag): „Mit Ihrem Guthaben von {Guthaben} rechne ich gegen die offene Miete für {Monat} in Höhe von
   {Betrag} auf. {Rest}“; `{Rest}` ist „Den Rest von … überweise ich auf Ihr Konto.“ oder „Offen bleiben danach …“.
   Mehrere Monate: je Monat eine Zeile, die ältesten zuerst (§ 366 Abs. 2 BGB greift für die Aufrechnung nicht
   ausdrücklich, § 396 BGB lässt den Aufrechnenden bestimmen; deshalb nennt der Brief die Monate selbst).
2. **Migration** (nächste Nummer der Kette, eingefrorener Eingang beachten, db/CLAUDE.md): Spalte für die gewählte
   Aufrechnung am Anschreiben des Mieters (`offset` als JSON: Monat, Betrag je Monat) und Text des Bausteins in den
   Vorlagen; Altbestand ohne Wert = kein Baustein, Golden-Tests unverändert.
3. **Einfrieren**: Beim Abschluss friert die Aufrechnung mit dem Anschreiben ein (Monate, Beträge, Briefdatum).
4. **Mietkonto und offene Posten nach dem Versand** (`sentAt` gesetzt): zwei gebundene Buchungen wie bei der Kaution
   (`payment_id`-Muster): `-Betrag` als „Abrechnung“ (gleicht das Guthaben aus) und `+Betrag` als „Miete“ für den Monat
   (`designatedMonth`). Beide entstehen und verschwinden nur gemeinsam (Wiederöffnen, Versanddatum löschen). Die offenen
   Posten (`settlementClaims`) zeigen dann das Guthaben um den Betrag kleiner, das Mietkonto den Monat gedeckt.
   Invariante: Summe beider Buchungen 0, `arrearsCents` sinkt um genau den Betrag.
5. **Steuer**: Zufluss beim Vermieter zum Zeitpunkt der Aufrechnung (§ 11 EStG), also im Jahr des Versanddatums, als
   Miete des Monats; die Erstattung des Guthabens mindert im selben Jahr. Test in einer `calc-steuer-*`-Datei mit
   Jahreswechsel (Brief im Januar, Monat im Dezember).
6. **Oberfläche**: Auswahl im Seitenfenster „Anschreiben bearbeiten“ des Mieters, mit den wählbaren Monaten und
   Beträgen (Vorschlag: älteste zuerst, bis das Guthaben aufgebraucht ist); Rückfrage beim Versanddatum, wenn sich der
   Rückstand seit dem Abschluss geändert hat (Monat inzwischen bezahlt: Aufrechnung ginge ins Leere).

## Bewusst offen

- **Aufrechnung mit rückständigen Vorauszahlungen nach Abrechnungsreife.** Nach Abrechnungsreife können rückständige
  Vorauszahlungen nicht mehr einzeln verlangt werden (BGH, 16.06.2010, VIII ZR 258/09, Rn. 22). Ob dann noch mit ihnen
  aufgerechnet werden kann, ist im Issue ausdrücklich offen. Vorschlag deshalb: Der Baustein rechnet **nur gegen
  Kaltmiete** eines Monats auf; der Anteil Vorauszahlung eines Monats ist mit Teil 1 ohnehin entweder in der Abrechnung
  (gewählt „gezahlte ansetzen“) oder nicht mehr einzeln zu fordern (`creditedAsPaid`).
- Ob die Aufrechnung im Anschreiben zugehen muss, bevor der Monat in der Steuer als zugeflossen gilt, oder schon mit
  dem Abschluss: Vorschlag Versanddatum, wie die übrigen Folgen des Versands (`sentAt`).
- Kommentarliteratur ist nicht eingesehen.

## Tests (TDD)

- Engine: wählbar nur bei Guthaben und fälligem Rückstand; nie vorgewählt; Text mit Monat und Betrag; Rest.
- API: Einfrieren, Versand erzeugt beide Buchungen, Wiederöffnen nimmt sie zurück, offene Posten und Mietkonto passen,
  Steuer im Jahr des Versands.
- Migration: Kette, Altbestand, Backup/Wiederherstellen, frozen-leser.
- Client: Auswahl im Seitenfenster, Vorschau, Rückfrage beim Versanddatum.

## Umsetzung (#1013, 18.12.2026)

Umgesetzt mit Schritt 0145. Die Entscheidungen im Einzelnen, je mit Grund:

1. **Gewählt beim Mieter, nicht als Text in den Vorlagen.** Die Wahl steht in `tenancy_letter_offsets` (Mietverhältnis
   und Dokument), nicht als JSON mit Monaten am Anschreiben: Welche Monate offen sind, ändert sich bis zum Brief, die
   Monate rechnet Mietfuchs deshalb am Tag des Briefs und friert sie mit dem Abschluss ein (`letters[…].offset`). Der
   Baustein `creditOffset` hat eine Vorgabe und lässt sich wie jeder Baustein auf allen drei Ebenen ändern; er
   erscheint nur, wenn beim Mieter gewählt **und** Grundmiete offen ist. Nie vorgewählt: Eine Aufrechnung ist eine
   Willenserklärung des Vermieters (§ 388 BGB), die Mietfuchs nicht für ihn abgibt.
2. **Nur gegen Grundmiete**, nie gegen Vorauszahlungen, Pauschalen oder einen Stellplatz am
   Mietverhältnis. Vorauszahlungen eines abgerechneten Zeitraums kann der Vermieter nach Abrechnungsreife nicht mehr
   verlangen (BGH VIII ZR 258/09 Rn. 22); die eines späteren Zeitraums wären aufrechenbar (Rn. 23), würden aber mit der
   nächsten Abrechnung wieder Gegenstand; Pauschalen und Stellplatz sind andere Bestandteile, die der Brief als
   „Grundmiete“ falsch benennen würde. Die Zahlungen tragen deshalb `designatedComponent 'baseRent'`, und die Tilgung
   (rentAllocation.ts) setzt sie zuerst auf die Grundmiete des Monats. Brief und Fenster sagen „Grundmiete“ ohne
   Zusatz (Durchsicht, Kann-Befund).
3. **Älteste Monate zuerst, jeder einzeln genannt.** Der Aufrechnende bestimmt die erlöschende Forderung (§ 396 Abs. 1
   Satz 1 BGB); ohne Bestimmung gälte § 366 Abs. 2 BGB (älteste zuerst). Mietfuchs folgt dieser Regel und nennt die
   Monate mit Betrag im Brief, damit die Bestimmung ausdrücklich ist.
4. **Fällig am Tag des Briefs** nach der Fälligkeit des Mietverhältnisses (`monthDue`, Feiertage des Objekts); ein
   noch nicht fälliger Monat ist keine Gegenforderung (§ 387 BGB). „Fällig“ heißt hier: im Rückstand (`arrearsFrom`, der
   Tag nach dem erwarteten Eingang, sonst die sichere Grenze). Das ist vorsichtiger als § 387 BGB, nach dem schon der
   Fälligkeitstag genügte: Ein Monat, dessen Zahlung noch unterwegs sein kann, wird nicht aufgerechnet.
5. **Nicht angeboten bei offenen Vorauszahlungen des Zeitraums** (Teil 1 von #790): Ob ein Guthaben bleibt, entscheidet
   erst die Frage beim Abschluss (gezahlte oder vereinbarte Vorauszahlungen). Ein gespeichertes Häkchen bleibt sichtbar.
6. **Nur in der Abrechnung des Objekts**, nicht in der getrennten Heizkostenabrechnung (Weg d, 400): Dort wären zwei
   Briefe mit zwei Guthaben gegen dieselben Monate möglich.
7. **Gebucht am Versanddatum** als Näherung für den Zugang (§ 130 Abs. 1 BGB), wie die übrigen Folgen des Versands. Je
   Monat eine Zahlung Art „Miete“ mit Monat, dazu eine Zahlung Art „Abrechnung“ über −Summe für diesen Zeitraum: Summe
   0, das Guthaben in den offenen Posten und der Rückstand sinken um genau den Betrag. Die Buchungen hängen in
   `letter_offset_payments` an Mietverhältnis und Dokument und sind bis auf den Vermerk gesperrt.
8. **Nur was noch offen ist.** Wurde ein Monat zwischen Abschluss und Versanddatum bezahlt, geht die Aufrechnung insoweit
   ins Leere; Mietfuchs fragt beim Versanddatum (409 `offsetChanged`) und bucht nach Bestätigung nur den noch offenen
   Teil. Der Brief bleibt eingefroren; wer ihn ändern will, öffnet wieder.
9. **Versanddatum entfernen oder Wiederöffnen nimmt beide Buchungen weg**, ein geändertes Versanddatum legt sie neu an.
10. **Steuer**: Zufluss der Miete und Abfluss des Guthabens im Zeitpunkt der Aufrechnung (§ 11 Abs. 1 EStG; BFH
    VIII R 79/91, VI B 139/06), also im Jahr des Versanddatums. Die Miete eines Vorjahresmonats zählt als Miete früherer
    Jahre, die Gegenbuchung als Erstattung aus der Abrechnung im selben Jahr (calc-steuer-aufrechnung.test.ts).
11. **Grenzen, die nur der Vermieter prüft**: § 394 BGB (unpfändbare Forderung, etwa bei Leistungen des Jobcenters),
    § 390 BGB (Einrede des Mieters) und die Wirkung auf eine Kündigung wegen Zahlungsverzugs (§ 543 Abs. 2 BGB). Das
    Fenster nennt sie, Mietfuchs prüft sie nicht.

### Nach der Durchsicht (18.12.2026)

Zwei Durchsichten mit frischem Kontext; die Fachentscheidungen dazu:

12. **Gemessen am Versanddatum** (M1, S3): Was offen ist, rechnet Mietfuchs beim Buchen mit den Zahlungen bis zum
    Versanddatum (diesen Tag eingeschlossen) und ohne die eigenen gebundenen Buchungen der Abrechnung (`stockAsOf`);
    fällig heißt im Rückstand an diesem Tag (`arrearsFrom`, vorsichtiger als § 387 BGB, siehe Punkt 4). Eine spätere Zahlung ändert nicht, was beim Versand offen war (§ 389 BGB wirkt
    auf den Zugang zurück). Am selben Tag kommt die Buchung der Aufrechnung in der Tilgung nach den Zahlungen des
    Mieters (`offsetLast` in rentAllocation.ts; gefunden von der Invariante mit Startwert 501).
13. **Nicht im Kontoauszug** (M2): Der Abgleich mit dem Kontoauszug übergeht die gebundenen Buchungen; sie sind kein
    Geldeingang.
14. **Guthaben begrenzt** (S1): Die Gegenbuchung ist höchstens das Guthaben, das am Versanddatum noch offen war; ist es
    kleiner als im Brief, nennt die Rückfrage (409 `offsetChanged`) auch das.
15. **Eine Buchung nur auf Grundmiete tilgt nie eine Vorauszahlung** (S2): Ihr Rest tilgt nur ältere fällige
    Grundmiete, sonst bleibt er Überzahlung. Ging die Aufrechnung ganz oder teilweise ins Leere (Monat beim Versand schon
    bezahlt), sagt das Mietkonto es mit Monat und Betrag (`offsetMissed`).
16. **Bürgergeld und Sozialhilfe** (S4a): Die Aufrechnung lässt sich erst wählen, wenn der Vermieter bestätigt: „Der
    Mieter bezieht kein Bürgergeld und keine Sozialhilfe für die Unterkunft, und die Miete kommt nicht vom Jobcenter
    oder Sozialamt.“ Ohne Bestätigung lehnt der Server mit 400 ab; der Tag der Bestätigung steht mit der Wahl
    (`tenancy_letter_offsets.benefits_confirmed_on`). Grund: Mindert das Guthaben bei einem Bezieher von Bürgergeld die
    Leistungen für die Unterkunft, ist der Anspruch darauf unpfändbar (BGH, IX ZR 310/12), und gegen ihn kann nicht
    aufgerechnet werden (§ 394 Satz 1 BGB); für die Sozialhilfe liegt dasselbe nahe.
17. **Jahreswechsel** (S4b): Ein Versanddatum vom 20. bis 31. Dezember mit Aufrechnung bekommt beim Speichern den
    Hinweis, dass die Aufrechnung bei Zugang im Januar steuerlich im neuen Jahr zählt und dann der Tag des Zugangs
    einzutragen ist (`offsetYearEndHint`).
18. **Einwendungen** (S4c): Fenster und Lexikon nennen § 390 BGB (Zurückbehaltungsrecht) und § 536 BGB (Minderung);
    Mietfuchs kennt solche Einwände nicht.
19. **Nach dem Auszug** (S5): Der Baustein behält Kaution und Bankverbindung des Mieters; der verbleibende Betrag wird
    überwiesen (mit Konto des Mieters), bleibt Grundmiete offen, nennt der Brief Frist und Konto wie bei einer
    Nachzahlung.
20. **Vermerk in Auszug und Erinnerung** (D-S1): Die Miete aus der Aufrechnung steht dort mit „(aufgerechnet mit dem
    Guthaben aus der Abrechnung {Zeitraum})“. `fromOffset` zählt nicht zum Inhalt eines Datensatzes (D-S2).
21. **Angeboten nur, wo es wirkt** (D-S3): Guthaben, geführtes Mietkonto und heute fällige offene Grundmiete
    (`Settlement.offsetOpen`); eine gespeicherte Wahl bei einer Nachzahlung sagt es mit einem Satz.
22. **Rückfrage beim Versanddatum** heißt „Offene Miete hat sich geändert“, ohne Rat zum Wiederöffnen (der Brief ist
    verschickt). Vor dem Speichern zeigt die Vorschau Platzhalter statt leerer Stellen.
23. **Abschluss mit Versanddatum** (Gegenprüfung N1): Wird beim Abschluss ein Versanddatum mitgegeben, rechnet das
    Anschreiben die Aufrechnung an diesem Tag (fällig, offen), wie die Buchung; Brief und Buchung stimmen überein. Ohne
    Versanddatum gilt heute, das spätere Setzen fragt wie bisher. Bleibt ein Unterschied (das Guthaben war am Versanddatum
    schon zum Teil ausgezahlt; der Brief nennt das Guthaben der Abrechnung), antwortet auch der Abschluss mit der
    Rückfrage `offsetChanged` und schreibt nichts, mit `confirmOffset` bucht er das Buchbare. Die Rückfrage vergleicht das
    Guthaben am Versanddatum mit dem Guthaben des Briefs, nicht mit dem aufgerechneten Betrag.
24. **Rücklastschrift** (Gegenprüfung): Eine Rücklastschrift nimmt die Tilgung einer gebundenen Buchung der Aufrechnung
    nicht zurück; sie bleibt auf ihrem Monat. Gewöhnliche Zahlungen werden zurückgenommen wie bisher (zuletzt zuerst),
    auf 3000 Zufallsbeständen gleich wie vorher.

Bewusst offen: **Wer Gläubiger des Guthabens ist**, prüft Mietfuchs nicht. Ist der Anspruch abgetreten oder gepfändet
oder steht er einem Träger zu, ist die Aufrechnung gegen den Mieter womöglich unwirksam (§§ 392, 406 BGB); die
Bestätigung zu Bürgergeld und Sozialhilfe deckt nur den häufigsten Fall. Ebenso offen bleibt, ob das Versanddatum den
Zugang genau trifft (ein später Zugang verschiebt die Wirkung um Tage); Kommentarliteratur ist weiter nicht eingesehen.
Nicht umgesetzt (Kann-Befund): ein Hinweis, wenn das eingefrorene Anschreiben von der heutigen Vorschau abweicht.
