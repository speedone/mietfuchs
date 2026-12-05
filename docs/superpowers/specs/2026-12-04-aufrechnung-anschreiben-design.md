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
