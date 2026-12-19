# Daten im Anschreiben flexibler (#1038) - Entwurf

Stand 19.12.2026. Wunsch eines Nutzers: In der Vorlage des Anschreibens die Daten für Nachzahlung, Erstattung eines
Guthabens, Einzug per Lastschrift und Beginn der neuen Vorauszahlung unabhängig voneinander festlegen, auch als
konkretes Datum, damit der Mieter weiß, wann das Geld abgeht oder ankommt. Bei der neuen Vorauszahlung reichen Monat
und Jahr.

Heute: Die Nachzahlung per Überweisung nennt „innerhalb von {Zahlungsfrist} Tagen nach Zugang“, die Lastschrift einen
Tag (`{Einzugstag}` = Datum des Briefs plus Zahlungsfrist, mindestens 14 Tage), das Guthaben kein Datum, die neue
Vorauszahlung den übernächsten Monat nach dem Brief, abweichend nur je Mieter.

## Recht

Rangfolge Gesetz, BGH, Kommentar. Gelesen am 19.12.2026, soweit nicht anders vermerkt.

| Aussage | Quelle | Stand |
|---|---|---|
| Ist eine Zeit für die Leistung weder bestimmt noch aus den Umständen zu entnehmen, kann der Gläubiger sie sofort verlangen, der Schuldner sie sofort bewirken. Ist eine Zeit bestimmt, kann der Gläubiger im Zweifel nicht vorher verlangen, der Schuldner aber vorher leisten | § 271 Abs. 1, 2 BGB, <https://www.gesetze-im-internet.de/bgb/__271.html> | gelesen |
| „Im Ausgangspunkt zutreffend hat das Berufungsgericht angenommen, dass die Fälligkeit einer Betriebskostennachzahlung den Zugang einer formell ordnungsgemäßen Abrechnung voraussetzt“ | BGH, Urteil vom 28.05.2008, VIII ZR 261/07, II. 1 a), Auszug unter <https://dejure.org/dienste/vernetzung/rechtsprechung?Gericht=BGH&Datum=28.05.2008&Aktenzeichen=VIII%20ZR%20261/07> | Auszug gelesen, Volltext nicht erreichbar |
| Verzug durch Mahnung nach Fälligkeit; ohne Mahnung, wenn für die Leistung eine Zeit nach dem Kalender bestimmt ist (Nr. 1) oder sich von einem Ereignis an nach dem Kalender berechnen lässt (Nr. 2); bei einer Entgeltforderung spätestens 30 Tage nach Fälligkeit und Zugang einer Rechnung, gegenüber einem Verbraucher nur mit besonderem Hinweis darauf in der Rechnung | § 286 Abs. 1, 2 Nr. 1 und 2, Abs. 3 Satz 1 BGB, <https://www.gesetze-im-internet.de/bgb/__286.html> | gelesen |
| Die Bestimmung nach § 286 Abs. 2 Nr. 1 muss durch Rechtsgeschäft (in der Regel im Vertrag), Gesetz oder Urteil getroffen sein; die einseitige Festlegung einer Leistungszeit durch den Gläubiger reicht nicht, sofern er nicht nach § 315 BGB zur Bestimmung berechtigt ist (Rn. 7); eine Rechnung mit einseitig bestimmtem Zahlungsziel begründet ohne Belehrung des Verbrauchers nach § 286 Abs. 3 keinen Verzug (Leitsatz, Rn. 9) | BGH, Urteil vom 25.10.2007, III ZR 91/07, <https://lorenz.userweb.mwn.de/urteile/iiizr91_07.htm> | gelesen (Volltext) |
| Vorabankündigung einer SEPA-Lastschrift spätestens 14 Kalendertage vor Fälligkeit, sofern nicht anders vereinbart; sie darf Teil einer Rechnung sein | SEPA Core Direct Debit Scheme Rulebook EPC016-06, Abschnitt 4.3 und PT-04.02 | übernommen aus #945 (gelesen 13.12.2026) |
| Anpassung der Vorauszahlung durch Erklärung in Textform nach einer Abrechnung; nur für die Zukunft | § 560 Abs. 4 BGB; BGH VIII ZR 271/10, Leitsatz 2 | übernommen aus #317, #947 |

Einen Kommentar zur Frage habe ich nicht frei lesbar gefunden; die Entscheidung stützt sich auf Gesetz und BGH.

### Entscheidung

1. **Ein festes Zahlungsdatum ist zulässig.** Die Nachzahlung wird mit Zugang der Abrechnung fällig (VIII ZR 261/07,
   § 271 Abs. 1 BGB); ein späteres Datum im Brief ist ein Zahlungsziel, das der Vermieter dem Mieter einräumt, und
   wirkt nur zu dessen Gunsten (§ 271 Abs. 2 BGB). Weder die bisherige Frist „innerhalb von 30 Tagen nach Zugang“ noch
   ein festes Datum setzen den Mieter ohne Mahnung in Verzug: Der Vermieter bestimmt beides einseitig (III ZR 91/07,
   Rn. 7), und für § 286 Abs. 3 fehlt der Hinweis für Verbraucher. Beide Fassungen haben also dieselbe Rechtsfolge;
   das Datum sagt dem Mieter nur deutlicher, bis wann gezahlt sein soll.
2. **Mietfuchs rechnet das Datum vom Datum des Briefs**, nicht vom Zugang, denn den kennt beim Schreiben niemand:
   `{Zahlungstag}` = Datum des Briefs (Versanddatum, sonst Druck) plus Zahlungsfrist. So liegt es immer nach dem Brief.
   Kommt der Brief später an als gedacht, wird die Frist ab Zugang kürzer; Lexikon und Anleitung raten deshalb, die
   Frist großzügig zu bemessen und den Brief am Tag seines Datums zu verschicken. Ein Datum vor dem Zugang schadet
   nicht (Verzug braucht ohnehin die Mahnung), hilft dem Mieter aber nicht; deshalb keine Frist unter einem Tag
   (die Zahlungsfrist 0 gilt wie bisher als 30 Tage).
3. **Guthaben**: Der Anspruch des Mieters ist ebenso mit Zugang fällig (§ 271 Abs. 1 BGB, die Abrechnung bestimmt ihn).
   `{Erstattungstag}` = Datum des Briefs plus „Erstattung nach Tagen“ ist die Ankündigung, wann der Vermieter zahlt,
   keine Stundung zu seinen Gunsten; einseitig kann er den Anspruch nicht hinausschieben. Ohne eigene Angabe gilt die
   Zahlungsfrist, wie bei der Lastschrift. Lexikon: kurz bemessen.
4. **Lastschrift**: „Einzug nach Tagen“ eigens, mindestens 14 (Vorabankündigung, wie bisher `DEBIT_MIN_DAYS`). Die
   Eingabe darunter lehnt das Formular ab, die Rechnung klemmt zusätzlich (`debitDateOf`). Ohne eigene Angabe gilt wie
   bisher die Zahlungsfrist.
5. **Neue Vorauszahlung**: „Ab Monat nach dem Brief“ 1 bis 12 Monate (Vorgabe 2, der übernächste wie bisher). Jeder
   Wert liegt nach dem Monat des Briefs (§ 560 Abs. 4 BGB nur für die Zukunft) und nie im abgerechneten Zeitraum
   (`adjustFromFor` klemmt wie bisher). Ein fester Kalendermonat in der Vorlage veraltete mit dem nächsten Jahr; einen
   festen Monat gibt es weiter je Mieter („Ab Monat“), und die Wahl beim Mieter geht vor.

## Umsetzung

- **Platzhalter** `{Zahlungstag}` (nur `backPayment`) und `{Erstattungstag}` (`credit`, `creditMovedOut`). Beide sind
  Druckfelder wie `{Einzugstag}` (`RENDER_FIELDS`): Sie hängen am Datum des Briefs. Die Vorgabetexte bleiben
  wortgleich; wer ein Datum will, schreibt den Platzhalter in die Vorlage (etwa „Bitte überweisen Sie den Betrag bis zum
  {Zahlungstag} {Konto}.“). Nennt der Text der Nachzahlung `{Zahlungstag}`, nennt der Ergebniskasten „bis zum …“ statt
  „innerhalb von … nach Zugang“ (Regel wie `{Aufteilung}`: der Text entscheidet).
- **Vorgaben der Termine** (`LetterDates`: `creditDays` 1 bis 365, `debitDays` 14 bis 365, `adjustFromMonths` 1 bis 12;
  shared/letterDates.ts): Ebenen alle Objekte und Objekt wie die Vorgaben der Anpassung (#947), Tabellen `letter_dates`
  (eine Zeile) und `property_letter_dates` (CASCADE mit dem Objekt), `NULL` je Spalte heißt Ebene darüber, ohne jede
  Angabe keine Zeile. Schritt 0150 legt beide neuen Tabellen mit Bedingungen an (keine Spalte an bestehenden Tabellen,
  keine Datenanweisung). Ohne Angabe gilt das Verhalten vorher.
- **Einfrieren**: Das Anschreiben trägt `dates` (`creditDays`, `debitDays`) nur, wenn eine Ebene sie setzt; ein
  Anschreiben ohne die Angabe (vorher eingefroren oder ohne Vorgabe) rechnet wie bisher mit `Zahlungsfrist`. Der Monat
  der Anpassung friert wie bisher als `adjustment.from` ein.
- **Routen**: `GET /api/letter-texts` nennt `letterDates` (`installation`, `property`, `effective`), beide `PUT` nehmen
  `letterDates` im selben Vorgang wie Texte und Vorgaben der Anpassung; Ungültiges ist 400 vor jedem Schreiben.
- **Oberfläche**: im Seitenfenster der Vorlage (alle Objekte, Objekt) ein Abschnitt „Termine“ mit drei Feldern; am
  Objekt leer heißt „wie in der Vorlage“.

Bewusst nicht: ein fester Kalendertag in der Vorlage (veraltet im Folgejahr; je Mieter lässt er sich in den Text
schreiben), ein Hinweis nach § 286 Abs. 3 BGB im Brief (eigene Frage, nicht gewünscht), eine Verschiebung des Tags auf
einen Bankarbeitstag (wie bei #945 nicht nötig).
