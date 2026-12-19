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
- BVerfG, Beschluss vom 08.11.1978, BVerfGE 49, 244, 249 bis 251: Ein formelhafter Nachweis aller Merkmale ist nicht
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
   (`comparableEquipmentText`): Geräte der Wohnung, heute eingebaut, ohne Rauchwarnmelder (Pflichtausstattung, kein
   Wohnwertmerkmal) und ohne vom Mieter auf eigene Kosten Eingebautes (zählt nach § 558 Abs. 2 BGB nicht). Hinweis am
   Feld nennt die Rechtslage.
2. **Wohnung des Bestands im Schreiben vermerkt.** `RentComparable.unitId?` geht mit in die Grundlage, nie in den Druck.
3. **Hinweis „Entwurf übernimmt keine späteren Änderungen“** im Fenster, solange ein Entwurf besteht. Die Grundlage ist
   eingefroren; der einzige Weg ist Löschen und neu anlegen.
4. **Aufschlüsselung zum Einschalten** (`letter.breakdown`, Voreinstellung aus). Tabelle „Ohne Erhöhung | Mit Erhöhung“:
   Nettokaltmiete (bei Inklusivmiete „Miete (einschließlich Betriebskosten)“), Stellplatz, Betriebskostenpauschale oder
   Vorauszahlungen (Betriebskosten, Heizung), Summe. Eine mit der Abrechnung angekündigte Vorauszahlung zählt, wenn sie
   bis zum Wirksamwerden beginnt. Davor ein Satz, dass die Übersicht nur informiert und das Schreiben Vorauszahlungen und
   übrige Vereinbarungen nicht ändert (VIII ZR 108/20 Rn. 18 f.). Rechnet nur aus der Grundlage.
5. **Vergütung als Hauswart**: Es gibt einen Betrag (`Tenancy.caretakerFees`, #830, mit der Miete verrechnet). `buildBasis`
   friert ihn im Monat des Wirksamwerdens als `prepayments.caretakerCents` ein (nur über 0); die Aufschlüsselung zeigt
   „Abzüglich Ihrer Vergütung als Hauswart“ und „Zu zahlen im Monat“.
6. **Eigene Vergleichswohnungen**: `GET /api/tenancies/:id/rent-increase/comparable-uses` nennt offene Verlangen (Entwurf,
   versandt ohne Antwort) anderer Mietverhältnisse, die die Wohnung über `unitId` nennen; das Fenster zeigt einen Hinweis.
   Gesperrt wird nichts, das Gesetz verbietet die Erhöhung einer Vergleichswohnung nicht. In der Auswahl „Aus Ihrem
   Bestand“ trägt eine Wohnung mit eigenem offenen Verlangen „· eigene Mieterhöhung offen“. Von Hand eingegebene
   Wohnungen erkennt Mietfuchs nicht.
7. **Gruppen von Wohnungen**: nicht gebaut, eigenes Issue #1044.

## 3. Bestand

Keine Migration: alle neuen Angaben stehen im JSON der Grundlage und sind optional. Angelegte Schreiben drucken Wort für
Wort wie vorher; der Wächter client/src/rentIncreaseLetter.frozen.test.ts vergleicht zehn Grundlagen von vor #1041 mit
ihrer damals erzeugten Ansicht (client/src/testing/rentIncreaseFrozen.json).
