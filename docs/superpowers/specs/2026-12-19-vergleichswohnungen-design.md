# Vergleichswohnungen im Mieterhöhungsverlangen (#1041)

Stand 19.12.2026. Gegenstand: Angaben zu Vergleichswohnungen, Aufschlüsselung des Monatsbetrags, Hinweise im Fenster
„Mieterhöhung“.

## 1. Rechtslage

**Ergebnis: Die Ausstattung der Vergleichswohnungen ist keine Pflichtangabe.** Das Schreiben muss die Wohnungen so
bezeichnen, dass der Mieter sie ohne nennenswerte Schwierigkeiten auffinden kann (Anschrift, Geschoss, Lage im Geschoss
oder Wohnungsnummer), und ihre Miete nennen. Festgehalten im Register als `bgb.rent-comparables-equipment`
(shared/law/bgb-betrkv.ts), Rang `court`, geprüft.

Gelesene Quellen (Rangfolge Gesetz, BVerfG/BGH):

- § 558a Abs. 2 Nr. 4 BGB (gesetze-im-internet.de): „entsprechende Entgelte für einzelne vergleichbare Wohnungen; hierbei
  genügt die Benennung von drei Wohnungen“. Von Ausstattung sagt der Wortlaut nichts.
- BVerfG, Beschluss vom 10.10.1978, 1 BvR 180/77, BVerfGE 49, 244 (servat.unibe.ch), 249 bis 251: Ein formelhafter Nachweis aller Merkmale ist nicht
  verlangt; ein Verlangen darf nicht an fehlender Lage in der Etage und Größe scheitern.
- BGH, Urteil vom 18.12.2002, VIII ZR 72/02, Rn. 14 f. (lexetius.com/2002,3024): Die Wohnungen müssen „so genau
  bezeichnet“ sein, „daß der Mieter sie ohne nennenswerte Schwierigkeiten auffinden kann“; Rn. 16 mit BVerfGE 79, 80, 85:
  „jedenfalls diejenigen Angaben, die für die Identifizierbarkeit … erforderlich sind“.
- BGH, Urteil vom 18.12.2019, VIII ZR 236/18, Rn. 15 f., 20 f.: Die Benennung ist kein Beweis; die Wohnmerkmale prüft
  der Mieter durch eigene Nachforschung.
- BGH, Beschluss vom 08.04.2014, VIII ZR 216/13, Rn. 1, 3: großzügiger Maßstab an die formellen Anforderungen.
- BGH, Urteil vom 16.12.2020, VIII ZR 108/20: Rn. 17 Betriebskostenangaben nur, wenn die verlangte Miete die
  nettobezogene Vergleichsmiete übersteigt; **Rn. 18 f.: Ein Erhöhungsverlangen ist kein Angebot, die Mietstruktur zu
  ändern**, sofern es das nicht deutlich sagt.

Nicht gelesen und deshalb nicht verwendet: VIII ZR 58/02 und VIII ZR 13/12 (das Portal des BGH antwortete nicht, eine
Volltextfassung war nicht auffindbar).

## 2. Entscheidungen

1. **Ausstattung je Vergleichswohnung, freiwillig.** `RentComparable.equipment?` (höchstens 300 Zeichen), gedruckt als
   Absatz nach der Tabelle („Zur Ausstattung der Vergleichswohnungen: …“), nicht als Spalte: Die Tabelle bleibt so breit
   wie vorher, und ohne Angabe ändert sich nichts. Vorschlag „Aus Ihrem Bestand“ aus „Ausstattung & Wartung“
   (`comparableEquipmentText`): Geräte der Wohnung, heute eingebaut, nur wohnwertbildende Arten (Positivliste
   `COMPARABLE_EQUIPMENT_KINDS`: kitchen, bathroom, flooring, windows, doors, heating, gasHeater, heatPump, stove,
   hotWater, other; keine Prüftechnik wie Rauchwarnmelder, E-Check, Gasleitung, Feuerlöscher), ohne vom Mieter auf eigene
   Kosten Eingebautes (zählt nach § 558 Abs. 2 BGB nicht). Hinweis am Feld: Die Ausstattung prüft der Mieter selbst nach.
2. **Wohnung des Bestands im Schreiben vermerkt.** `RentComparable.unitId?` geht mit in die Grundlage, nie in den Druck.
   Weichen Anschrift oder Lage danach von Hand ab, wird sie geleert (`editComparable`).
3. **Hinweis „Entwurf übernimmt keine späteren Änderungen“** im Fenster, solange ein Entwurf besteht. Die Grundlage ist
   eingefroren; der einzige Weg ist Löschen und neu anlegen.
4. **Aufschlüsselung zum Einschalten** (`letter.breakdown`, Voreinstellung aus). Tabelle „Ohne Erhöhung | Mit Erhöhung“:
   Nettokaltmiete (bei Inklusivmiete „Miete (einschließlich Betriebskosten)“), Stellplatz, Betriebskostenpauschale oder
   Vorauszahlungen (Betriebskosten, Heizung), Summe. Eine mit der Abrechnung angekündigte Vorauszahlung zählt, wenn sie
   bis zum Wirksamwerden beginnt. Davor ein Satz, dass die Übersicht nur informiert und das Schreiben Vorauszahlungen und
   übrige Vereinbarungen nicht ändert (VIII ZR 108/20 Rn. 18 f.); der Satz ist tragend und kein Baustein der eigenen Texte.
   Rechnet nur aus der Grundlage. Jede Rate über 0 hat ihre Zeile, auch bei gemischtem Modell (Pauschale für einen Teil,
   Vorauszahlung für den anderen). Bei der Indexmiete heißt es „Anpassung“.
   **Gemischtes Modell im Satz zu den Vorauszahlungen**: Auf main nannte der Satz bei gemischtem Modell nur die Pauschale.
   Neue Grundlagen tragen `prepayments.flatRateCovers` (`operating`, `heating`, `both`, nur mit Pauschale); nur mit diesem
   Merkmal nennt der Satz jede Rate mit Namen. Grundlagen ohne Merkmal drucken wortgleich wie vorher (Frozen-Wächter mit
   beiden gemischten Fällen).
   **Angekündigte Vorauszahlung, Heizung oder nicht** (Durchsicht 2): `announcedPrepayment` friert `coversHeating` ein,
   abgeleitet wie die Übernahme in die Staffel (`stepInputOf`): Ein Abschluss mit Vorschlag ohne Heizung
   (`suggestionWithoutHeating` oder getrennte Heizung) kündigt nur die übrige Vorauszahlung an, sonst gilt der Betrag der
   ganzen. Nennt die Ankündigung keine Teile und enthält sie die Heizung oder ist das unbekannt (Grundlage ohne
   Merkmal), verteilt die Aufschlüsselung nichts: eine Zeile „Vorauszahlungen insgesamt“. Mit dem Merkmal sagt der Satz
   nicht mehr, die Heizvorauszahlung bleibe, sondern dass der Betrag den Vorauszahlungen insgesamt gilt, und spricht
   „ich“ oder „wir“ wie das übrige Schreiben (`severalLandlords`); ohne Merkmal wortgleich wie vorher (Frozen-Fall
   `announcedWhole`).
   **Zwei Anlagen und Weg d** (Durchsicht 3): „ohne Heizung“ gilt je Mietverhältnis nur, wenn eine Anlage, die seine
   Wohnung versorgt, getrennt abrechnet (`otherPlantOnly`, dieselbe Regel wie die Übernahme in die Staffel). Was die
   getrennte Heizkostenabrechnung für die Heizstaffel ankündigt, friert `buildBasis` als `prepayments.announcedHeating`
   ein (dieselbe Regel für vor bzw. nach dem Wirksamwerden, gemessen an der Heizstaffel); die Aufschlüsselung nimmt den
   neuen Betrag, der Satz nennt ihn („Ihre neue Vorauszahlung auf die Heiz- und Warmwasserkosten von … mit der
   Heizkostenabrechnung mitgeteilt“) und bei Weg d „Ihre neue Vorauszahlung auf die übrigen Betriebskosten von …“.
   Ältere Grundlagen drucken wortgleich.
   **Durchsicht 4**: Bei Weg d übernimmt nur eine Stufe der übrigen Vorauszahlung die Ankündigung der
   Betriebskostenabrechnung, eine Stufe der Heizstaffel gehört zur Heizkostenabrechnung. Die Ankündigung der
   Heizkostenabrechnung gilt nur, wenn eine Anlage der Wohnung im angekündigten Monat getrennt abrechnet, und nie neben
   einer Ankündigung der ganzen Vorauszahlung samt Heizung (Server und Schreiben). Ist sie neutral und kündigt die
   Betriebskostenabrechnung nichts an, nennt der Satz auch die Heizvorauszahlung. Deckt der angekündigte Teil Wasser/Abwasser
   (`coversWater`, #712), heißen Satz und Zeile „Heizung, Warmwasser und Wasser/Abwasser“.
   **Durchsicht 5**: Für den Heizteil gilt die jüngste Erklärung nach Versanddatum, die jüngste Heizkostenabrechnung
   unter Weg d oder die jüngste Betriebskostenabrechnung, deren Ankündigung die Heizung einschließt; eine ältere rückt
   nicht nach, ein Schreiben ohne Monat ist keine Ankündigung. Die Beträge der Aufschlüsselung friert der Server ein
   (`prepayments.takeover`): die Vorauszahlungen im Monat des Wirksamwerdens, wenn alle versandten Ankündigungen nach den
   Regeln von „In die Staffel übernehmen“ übernommen sind; gesperrt eine Zeile „Vorauszahlungen insgesamt“. Sperrt sie,
   weil Weg d vor dem Monat endet und keine Heizstaffel steht, nennt die Übersicht nur die übrigen Betriebskosten und
   keine Summe, mit dem Satz, dass die Vorauszahlung für Heizung und Warmwasser noch nicht feststeht. Ohne
   Ankündigung der Betriebskostenabrechnung und mit neutraler der Heizkostenabrechnung nennt ein Satz beide
   Vorauszahlungen („Die monatlichen Vorauszahlungen auf die Betriebskosten von … und auf die Heiz- und
   Warmwasserkosten von … ändert dieses Schreiben nicht.“).
   **Durchsicht 6** (ersetzt die Übernahme aus Durchsicht 5): Das Nachspielen der Übernahme wandte eine schon übernommene
   Ankündigung mit verschobenem Monat oder berichtigtem Betrag ein zweites Mal an und hielt eine von Hand behobene Sperre
   für offen; Satz und Tabelle hatten verschiedene Quellen. Jetzt sind die Staffeln die einzige Quelle der Beträge: beide
   Spalten nennen, was die Staffeln im Monat des Wirksamwerdens tragen (das Soll des Mietkontos), ohne „Vorauszahlungen
   insgesamt“ und ohne Übersicht ohne Summe; `prepayments.takeover` entfällt (es war unveröffentlicht). Eine Ankündigung,
   die die Staffel nicht trägt und bis zum Wirksamwerden gilt, nennt ein Satz über der Tabelle als „in dieser Übersicht
   noch nicht berücksichtigt“. Eine Übernahme hinterlässt kein Merkmal; als übernommen gilt deshalb jede Stufe ab zwei
   Monaten vor dem angekündigten Monat, auch eine viel spätere (im Zweifel kein Betrag). Beide Spalten nennen dieselben
   Vorauszahlungen, nicht die von heute in „ohne Erhöhung“: Die Spalten unterscheiden sich so nur um die Erhöhung, und
   eingefroren ist nur der Monat des Wirksamwerdens (keine neuen Pfade, alte Grundlagen drucken wortgleich).
   **Durchsicht 7**: Die Regel „jede Stufe ab zwei Monaten davor“ unterdrückte nicht übernommene Ankündigungen (eine
   spätere Stufe aus anderem Grund, die erste Stufe beim Einzug, eine Stufe der Heizstaffel für eine Ankündigung der
   ganzen Vorauszahlung). Als übernommen gilt jetzt nur eine Stufe höchstens zwei Monate vor oder nach dem angekündigten
   Monat, in der Staffel, in die die Übernahme schreibt (Betriebskostenabrechnung: Vorauszahlung; Heizkostenabrechnung:
   Heizstaffel), und nie die erste Stufe des Mietverhältnisses. Grenzen: eine um mehr als zwei Monate verschobene
   Übernahme gilt als nicht übernommen, eine Stufe aus anderem Grund im Fenster als übernommen. Die Invariante kennt die
   Übernahme aus dem Generator, nicht aus der Regel. Führt eine Staffel zwischen dem Anlegen und dem Wirksamwerden eine
   Stufe (`prepayments.stepsUntilEffective`, neu, optional), sagen die Sätze „ab {Monat} ändert dieses Schreiben nicht“
   statt „bleibt unverändert“, denn der genannte Betrag ist nicht der von heute.
5. **Vergütung als Hauswart**: Es gibt einen Betrag (`Tenancy.caretakerFees`, #830, mit der Miete verrechnet). `buildBasis`
   friert ihn im Monat des Wirksamwerdens als `prepayments.caretakerCents` ein (nur über 0); die Aufschlüsselung zeigt
   „Abzüglich Ihrer Vergütung als Hauswart“ und „Zu zahlen im Monat“. Verrechnet wird höchstens der Monatsbetrag, wie im
   Mietkonto (`caretakerFeeInMonth`); „Zu zahlen“ ist nie negativ, den Rest nennt ein Satz unter der Tabelle als getrennt
   gezahlt.
6. **Eigene Vergleichswohnungen**: `GET /api/tenancies/:id/rent-increase/comparable-uses` nennt offene Verlangen (Entwurf,
   versandt ohne Antwort) anderer Mietverhältnisse, die die Wohnung über `unitId` nennen; das Fenster zeigt einen Hinweis.
   Gesperrt wird nichts, das Gesetz verbietet die Erhöhung einer Vergleichswohnung nicht. Bei einem versandten Verlangen
   sagt der Hinweis, dass die Miete beim Zugang maßgeblich ist; nur ein Entwurf wird durch eine spätere Erhöhung unrichtig. In der Auswahl „Aus Ihrem
   Bestand“ trägt eine Wohnung mit eigenem offenen Verlangen „· eigene Mieterhöhung offen“. Von Hand eingegebene
   Wohnungen erkennt Mietfuchs nicht.
7. **Gruppen von Wohnungen**: nicht gebaut, eigenes Issue #1044.

## 3. Bestand

Keine Migration: alle neuen Angaben stehen im JSON der Grundlage und sind optional. Angelegte Schreiben drucken Wort für
Wort wie vorher; der Wächter client/src/rentIncreaseLetter.frozen.test.ts vergleicht vierzehn Grundlagen von vor #1041 mit
ihrer damals erzeugten Ansicht, dazu (Durchsicht) ein gezähltes Merkmal in € je m², gemischtes Modell in beiden
Richtungen und eine angekündigte Vorauszahlung nach dem Wirksamwerden, ebenfalls mit dem Code vor der Durchsicht erzeugt (client/src/testing/rentIncreaseFrozen.json).
