# Kleinreparaturklausel (#982)

Stand 18.12.2026. Mietfuchs berät nicht: Es speichert, was im Vertrag steht, rechnet danach und warnt mit Begründung,
wo die Rechtsprechung strittig oder eindeutig dagegen ist.

## 1. Rechtslage

Rangfolge der Quellen: Gesetz, BGH, Instanzgerichte, Kommentarpraxis.

### 1.1 Gesetz

- § 535 Abs. 1 Satz 2 BGB: Der Vermieter hat die Mietsache in vertragsgemäßem Zustand zu erhalten. Eine
  Kleinreparaturklausel weicht davon ab und ist als Formularklausel an § 307 BGB zu messen.
- § 307 Abs. 1 und 2 BGB: Unwirksam, wenn sie den Mieter unangemessen benachteiligt.
- § 306 Abs. 2 BGB: Ist sie unwirksam, gilt das Gesetz; der Vermieter trägt alles. Keine geltungserhaltende Reduktion.
- § 1 Abs. 2 Nr. 2 BetrKV: Instandhaltungs- und Instandsetzungskosten sind keine Betriebskosten. Die Erstattung gehört
  deshalb nicht in die Betriebskostenabrechnung.
- § 28 Abs. 3 Satz 2 II. BV (Kostenmiete) als Hintergrund der Gegenstände „des häufigen Zugriffs“.

### 1.2 BGH

- **BGH, Urteil vom 07.06.1989, VIII ZR 91/88 (BGHZ 108, 1)**: Eine Kostenbeteiligung an Kleinreparaturen ist nur
  wirksam, wenn sie sich auf Gegenstände bezieht, die dem häufigen Zugriff des Mieters ausgesetzt sind, einen Höchstbetrag
  je Reparatur nennt und einen Höchstbetrag für mehrere Reparaturen im Jahr. An teureren Reparaturen darf der Mieter auch
  nicht bis zur Grenze beteiligt werden (Leitsatz b). 100 DM je Reparatur hielt der BGH damals für zulässig.
- **BGH, Urteil vom 06.05.1992, VIII ZR 129/91 (BGHZ 118, 194)**: Eine Vornahmeklausel (der Mieter muss die Reparatur
  selbst beauftragen) ist unwirksam; die Voraussetzungen aus VIII ZR 91/88 gelten fort.
- BGH, Urteil vom 15.05.1991, VIII ZR 38/90 (Thermenwartung ohne Obergrenze unwirksam); dazu VIII ZR 119/12. Ein häufig
  genanntes Aktenzeichen „VIII ZR 38/89“ gibt es nicht.

### 1.3 Höhe der Grenzen (strittig)

Einen Eurobetrag nennt der BGH nicht. Amtsgerichte:

| Gericht | Grenze je Reparatur | Jahresgrenze | Ergebnis |
| --- | --- | --- | --- |
| AG Braunschweig 116 C 196/05 | 100 € | 8 % | gehalten |
| AG Würzburg 13 C 670/10 | 110 € | 8 % | gehalten |
| AG Neukölln 10 C 332/12 | 120 € | 6 % | gehalten |
| AG Schöneberg 106 C 46/17 | 120 € | | gehalten |
| AG Stuttgart-Bad Cannstatt 2 C 1438/13 | 100 € | 8 % | 8 % unwirksam, höchstens 6 % |
| AG Berlin-Mitte 15 C 256/19 | 100 bis 150 € | 8 % | gehalten |
| AG Bingen 25 C 19/13 | 120 € | | unwirksam, zulässig 75 bis 100 € |
| AG Lichtenberg 3 C 273/06 | 200 DM | 10 % | unwirksam |

AG Lichtenberg 10 C 389/05: keine Beteiligung an teureren Reparaturen. AG Zossen 4 C 50/15 zu den Gegenständen.

**Strittig und nicht geklärt**: die Höhe der Grenzen, die Bezugsgröße der Jahresgrenze (Nettokalt- oder Bruttomiete),
und ob „Jahr“ das Kalender- oder das Mietjahr meint.

## 2. Entscheidungen

### 2.1 Datenmodell

- Die Klausel steht am Mietverhältnis (`Tenancy.smallRepair`, Tabelle `tenancy_small_repair`): Grenze je Reparatur,
  wahlweise Jahresgrenze als Betrag und als Anteil der Jahresmiete (Zehntelprozent) mit Bezug `cold` (Vorgabe) oder
  `gross`. Optional; ohne Angabe ändert sich nichts.
- Die Zuordnung steht an der Kostenposition (`CostItem.smallRepair`, `cost_item_small_repair`), denn Geld steht in
  Mietfuchs nur an Positionen: Mietverhältnis, Tag der Reparatur, wahlweise Tag der Zahlung durch den Mieter.
- Nur an „Nicht umlagefähig“ (Reparaturen sind keine Betriebskosten), nicht an Teilen einer aufgeteilten Rechnung, nur
  im Objekt des Mietverhältnisses, Tag der Reparatur innerhalb des Mietverhältnisses.

### 2.2 Jahr

Mietfuchs rechnet nach dem Kalenderjahr des Tags der Reparatur (strittig, siehe 1.3; Kalenderjahr passt zur Steuer und
ist für Vermieter ohne Vorkenntnisse eindeutig).

### 2.3 Reihenfolge

Innerhalb eines Jahres zählt zuerst, was zuerst repariert wurde; am selben Tag die Kennung.

### 2.4 Über der Grenze je Reparatur

Der Mieter trägt nichts, auch nicht bis zur Grenze (BGH VIII ZR 91/88, Leitsatz b). Hinweis mit Begründung an der Zeile.

### 2.5 Jahresgrenze

Der Mieter trägt bis zur Jahresgrenze, den Rest der Vermieter. Stehen Betrag und Anteil im Vertrag, gilt der kleinere.
Die Jahresmiete ist die Summe der Monate, in denen das Mietverhältnis im Jahr besteht (angebrochene nach Tagen); bei
`cold` die Kaltmiete laut Staffel, bei `gross` das ganze Soll. Das ist eine Auslegung.

### 2.6 Ohne Jahresgrenze

Die Klausel ist unwirksam, der Mieter trägt nichts (BGH VIII ZR 91/88). Mietfuchs speichert sie trotzdem, wie sie im
Vertrag steht, und sagt es.

### 2.7 Gutschrift

Eine Position mit Betrag unter 0 trägt der Mieter nie.

## 3. Warnungen

Registerparameter (Rang `interpretation`, shared/law/practice.ts): `practice.small-repair-per-repair` (100 €) und
`practice.small-repair-year-percent` (6 %), die höchsten Werte, die kein gelesenes Urteil verworfen hat. Darüber warnt
Mietfuchs mit Fundstellen (`smallRepairClauseNotes`), rechnet aber nach dem Vertrag. Ohne Jahresgrenze Hinweis
„unwirksam“. Ob ein Gegenstand dem häufigen Zugriff unterliegt, prüft Mietfuchs nicht; das Lexikon sagt es.

## 4. Steuer

Die Reparatur bleibt in voller Höhe Werbungskosten. Die Erstattung des Mieters ist Einnahme bei Vermietung und
Verpachtung im Jahr des Zuflusses (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG; EStH 2024 H 21.2 zu Umlagen entsprechend).
Mietfuchs zählt sie nur mit Tag der Zahlung (`paidOn`), in `received.smallRepairCents`, enthalten in der Summe (Zeile 32).
Die Zeile des Vordrucks nennt Mietfuchs nicht: „sonstige Einnahmen“ (Zeile 30) liegt nahe, ist aber nicht amtlich belegt.

## 5. Abgeschnitten

Die Forderung im Mietkonto bzw. in den offenen Posten (eigene Art der Forderung, Tilgung durch Zahlungen, Kontoauszug,
Zahlungserinnerung, Steuer aus dem Mietkonto statt aus `paidOn`) ist ein eigener Schritt: Er berührt die Tilgung, die
Steuer über das Mietkonto und mehrere Leser eingefrorener Stände. Bis dahin hält `paidOn` an der Position fest, wann der
Mieter gezahlt hat; die Übersicht `GET /api/small-repairs` nennt bezahlt und offen.
