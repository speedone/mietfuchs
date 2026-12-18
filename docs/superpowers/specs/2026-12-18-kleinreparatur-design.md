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

- **BGH, Urteil vom 07.06.1989, VIII ZR 91/88 (BGHZ 108, 1)**, gelesen bei
  https://haufe.de/id/entscheidung/bgh-urteil-vom-07061989-viii-zr-9188-HI537558.html: Eine Kostenbeteiligung an Kleinreparaturen ist nur
  wirksam, wenn sie sich auf Gegenstände bezieht, die dem häufigen Zugriff des Mieters ausgesetzt sind, einen Höchstbetrag
  je Reparatur nennt und einen Höchstbetrag für mehrere Reparaturen im Jahr. An teureren Reparaturen darf der Mieter auch
  nicht bis zur Grenze beteiligt werden (Leitsatz b). 100 DM je Reparatur beanstandete der BGH nicht; Jahresgrenzen von „300 DM bis zu 8 % der Jahresmiete“ referiert er ohne
  Beanstandung. Eine geltungserhaltende Reduktion lehnt er ab.
- **BGH, Urteil vom 06.05.1992, VIII ZR 129/91 (BGHZ 118, 194)**, Auszüge gelesen bei https://dejure.org/1992,647: Eine Vornahmeklausel (der Mieter muss die Reparatur
  selbst beauftragen) ist unwirksam; die Voraussetzungen aus VIII ZR 91/88 gelten fort.

### 1.3 Höhe der Grenzen (strittig)

Einen Eurobetrag nennt der BGH nicht. Genannt werden nur Entscheidungen, deren Wortlaut oder eine Wiedergabe mit
Begründung gelesen ist (Durchsicht M3; vorher standen hier Aktenzeichen aus Sekundärlisten, die entfallen sind):

| Gericht | Grenze je Reparatur | Jahresgrenze | Ergebnis | gelesen |
| --- | --- | --- | --- | --- |
| AG Neukölln, Urteil vom 05.06.2013, 10 C 332/12 | 120 € | 6 % | gehalten | https://www.ra-kotz.de/kleinreparaturklausel-fuer-erfolglose-wartung-durchlauferhitzers.htm |
| AG Würzburg, Urteil vom 17.05.2010, 13 C 670/10 (WuM 2010, 561) | 110 € | 8 % | gehalten | zitiert in der Entscheidung des AG Neukölln (dieselbe Seite) |
| AG Bingen, Urteil vom 04.04.2013, 25 C 19/13 | 120 € | | unwirksam, zulässig 75 bis 100 € | https://www.ra-kotz.de/kleinreparaturklausel-obergrenze-fuer-mieter-tragende-einzelreparaturen.htm |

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

Innerhalb eines Jahres zählt zuerst, was zuerst repariert wurde; am selben Tag die kleinere Rechnung, dann die
Kennung. So rechnet die Vorschau im Formular vor dem Speichern (die neue Position hat noch keine Kennung) wie der Server
danach (Durchsicht, KANN).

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

### 2.8 Gezahlter Betrag (Durchsicht M1)

An der Zuordnung stehen Tag (`paidOn`) und Betrag (`paidCents`) der Zahlung, immer zusammen (CHECK
`cost_item_small_repair_paid_valid`, 1 Cent bis 10.000 €), nie vor dem Tag der Reparatur. Das Formular belegt den Betrag
mit dem gerechneten Anteil vor, er bleibt änderbar (Teilzahlung). Die Steuer nimmt nur den gespeicherten Betrag zum Tag
der Zahlung, nie den gerechneten Anteil: Der verschiebt sich, wenn später eine früher erledigte Reparatur desselben
Jahres dazukommt, das Zugeflossene nicht (§ 11 Abs. 1 EStG). Weicht er vom Anteil ab, sagen es Position und Übersicht.
Ohne Tag der Zahlung keine Einnahme. Die Migration war unveröffentlicht und wurde dafür neu erzeugt; nach dem Merge von #1020 heißt sie 0146.

### 2.9 Kontoabgleich (Durchsicht M2)

Der Kontoabgleich kennt als Ziel eines Eingangs nur eine Zahlung im Mietkonto oder eine Kautionsbuchung
(`bank_transaction_links`, CHECK `bank_transaction_links_target_valid`; `BANK_ANSWER_AS` = Miete, Kaution). Ein drittes
Ziel hieße: neue Spalte samt CHECK, Planung, Rückfragen, Rücksprung, Backup und Leser des Kontoabgleichs für einen
seltenen Eingang. Gewählt ist der kleinste Weg: Hinweis am Feld „Bezahlt am“ und im Lexikon (die Überweisung nicht als
Miete zuordnen), dazu ein Verdacht auf Doppelzählung (`smallRepairDoubleCount`): eine Mietzahlung desselben
Mietverhältnisses in genau der Höhe des gezahlten Betrags bis 14 Tage um den Tag der Zahlung, die nächste je Zuordnung,
und nur, wenn im Monat dieser Mietzahlung mehr Miete einging als geschuldet (`monthSoll`; Gegenprüfung, Soll 2: sonst
warnte jede regelmäßige Miete in Höhe der Erstattung, etwa eine Garage zu 80 € neben einer Reparatur zu 80 €, und der
Rat hätte eine echte Mietzahlung löschen lassen). Er steht an der Position und in der Übersicht und rät nur zu prüfen:
Ist die Zahlung die Erstattung, wird sie im Mietkonto nicht als Miete zugeordnet. Das eigene Ziel
im Kontoabgleich gehört zum Folgeschritt in Abschnitt 5.

### 2.10 Gewerbe (Durchsicht S1)

Die Rechtsprechung oben betrifft Wohnraum in vorformulierten Verträgen. Gewerblich ist ein Mietverhältnis für die
Kleinreparatur, wenn es am Tag der Reparatur steuerpflichtig vermietet ist (2.11) oder seine Einheit an diesem Tag
Gewerbe, Stellplatz oder Lager ist (`smallRepairCommercialOn`, über `kindAt`; Gegenprüfung: eine Umwidmung erst 2030 macht
eine Reparatur von 2026 nicht gewerblich). Für die Hinweise zur Klausel zählt, ob das irgendwann im Mietverhältnis gilt
(`smallRepairCommercial`). Dann rechnet Mietfuchs nach dem Vertrag: keine Warnung zu
den Grenzen, kein „unwirksam“, ohne Jahresgrenze der volle Betrag bis zur Grenze je Reparatur (Grund `commercial`), nur
ein Hinweis, dass die Urteile Wohnraum betreffen. Die Texte für Wohnraum tragen den Zusatz, dass sie für vorformulierte
Verträge gelten und eine Individualvereinbarung anders zu beurteilen sein kann (§ 305 Abs. 1 Satz 3 BGB).

### 2.11 Umsatzsteuer (Durchsicht S2)

Netto gilt nur, wenn das zugeordnete Mietverhältnis am Tag der Reparatur steuerpflichtig vermietet ist: Stufe der
Steuerstaffel im Monat des Tags mit Option oder Stellplatz mit Umsatzsteuer (`smallRepairTaxedOn`, über `vatStepAt`).
Dann gelten Grenzen und Anteil für den Nettobetrag (`smallRepairBase`, Betrag minus `inputVatCents`): Die Vorsteuer
bekommt der Vermieter vom Finanzamt zurück, belastet ist er nur netto. Sonst gilt der Bruttobetrag, auch wenn die
Position ihre Steuer nennt (Gegenprüfung, Muss): Das Formular fragt die Steuer, sobald irgendein Mietverhältnis im Objekt
optiert hat, für eine Reparatur in einer steuerfreien Wohnung gibt es aber keine Vorsteuer (§ 15 Abs. 2 Satz 1 Nr. 1
UStG, § 4 Nr. 12 UStG). Beispiel: Laden optiert, Wohnung EG mit 100 €/300 €, Rechnung 110,00 € mit 17,56 € Steuer an die
Wohnung: brutto über 100 €, der Mieter trägt nichts (vorher netto 92,44 €). Die Vorschau im Formular rechnet mit
derselben Regel (Steuer aus dem Formular, Steuerstaffel des Mietverhältnisses, Art der Einheit am Tag), ebenso die
Vorbelegung des gezahlten Betrags. Bei einem optierten Mietverhältnis
sagt ein Hinweis, dass die Erstattung zum steuerpflichtigen Entgelt gehört (§ 10 Abs. 1 Satz 2 UStG); eine Rechnung
darüber stellt Mietfuchs nicht aus.

### 2.12 Inklusivmiete (Durchsicht S3)

Bei einer Inklusivmiete heißt die Wahl `cold` „Inklusivmiete“ statt „Nettokaltmiete“, mit dem Satz, dass die Grundlage
dann höher ist (Betriebskosten sind darin enthalten).

### 2.13 Übersicht und Löschen (Durchsicht S5, S6)

In den Stammdaten steht beim Mietverhältnis mit Klausel eine Übersicht je Kalenderjahr (`GET /api/small-repairs`):
angerechnet, bezahlt, offen, Rest bis zur Jahresgrenze, je Reparatur der Grund. Ohne Klausel nichts. Die Löschfrage
eines Mietverhältnisses nennt seine Zuordnungen (`GET /api/tenancies/:id/dependents`, `smallRepairs`,
`smallRepairsPaid`) und, wenn welche bezahlt sind, dass die Steuerübersicht sie danach nicht mehr als Einnahme zählt.

Wechselt die Kostenart einer Position, fällt ihre Zuordnung weg (eine Kleinreparatur gibt es nur bei „Nicht
umlagefähig“). Ist sie als bezahlt eingetragen, lehnt der Server den Wechsel mit 409 und Satz ab, bis die Zahlung an der
Kleinreparatur entfernt ist (Gegenprüfung, Soll 1): Sonst fiele die zugeflossene Erstattung still aus der Steuer. Eine
unbezahlte fällt weg, die Antwort nennt es (`notes`), die Seite Kosten zeigt es als Mitteilung. Liegt eine Reparatur
außerhalb des Mietverhältnisses (Ende später vorgezogen), nennt die Übersicht es (`smallRepairOutsideNotes`).

### 2.14 Verbilligte Vermietung

Mietfuchs nimmt die Erstattung nicht in den Vergleich mit der ortsüblichen Miete, den die Steuerübersicht für
Angehörige anstellt. Das ist eine Auslegung: § 21 Abs. 2 EStG vergleicht das Entgelt für die Überlassung der Wohnung;
die Erstattung ersetzt einen Aufwand des Vermieters und ist keine Gegenleistung für die Überlassung. Sie zählt als eigene Einnahme in Zeile 32 und wird nicht
auf Angehörige und Fremde aufgeteilt.

## 3. Warnungen

Registerparameter (Rang `interpretation`, shared/law/practice.ts): `practice.small-repair-per-repair` (100 €, darüber
strittig: Neukölln hielt 120 €, Bingen nicht) und `practice.small-repair-year-percent` (8 %, Durchsicht M3: eine
gesicherte Obergrenze gibt es nicht, Gerichte haben bis 8 % gehalten, und der BGH referiert Grenzen bis 8 % ohne
Beanstandung). Darüber warnt Mietfuchs mit Fundstellen (`smallRepairClauseNotes`), rechnet aber nach dem Vertrag. Ohne
Jahresgrenze Hinweis „unwirksam“. Bei Gewerbe keine dieser Warnungen (2.10). Ob ein Gegenstand dem häufigen Zugriff
unterliegt, prüft Mietfuchs nicht; das Lexikon sagt es.

## 4. Steuer

Die Reparatur bleibt in voller Höhe Werbungskosten. Die Erstattung des Mieters ist Einnahme bei Vermietung und
Verpachtung im Jahr des Zuflusses (§ 8 Abs. 1 Satz 2, § 11 Abs. 1 EStG; EStH 2024 H 21.2 zu Umlagen entsprechend).
Mietfuchs zählt nur den gezahlten Betrag mit Tag der Zahlung (`paidOn`, `paidCents`), in `received.smallRepairCents`, enthalten in der Summe (Zeile 32).
Die Zeile des Vordrucks nennt Mietfuchs nicht: „sonstige Einnahmen“ (Zeile 30) liegt nahe, ist aber nicht amtlich belegt.

**Nicht im Soll der Steuerübersicht** (Gegenprüfung, Kann): Das Soll dort ist das Soll des Mietkontos (`ledgerRows`),
also was der Vertrag monatlich schuldet; der Vergleich Soll und vereinnahmt zeigt Rückstände. Die Erstattung ist keine
Forderung des Mietkontos (Abschnitt 5), und ihr gerechneter Anteil kann sich nachträglich verschieben (2.8). Im Soll
erschiene sie als Rückstand, den kein Mietkonto kennt und keine Zahlung dort tilgt. Was offen ist, nennt die Übersicht
`GET /api/small-repairs` (`openCents`); ins Soll kommt sie mit der Forderung im Mietkonto (Abschnitt 5).

## 5. Abgeschnitten

Die Forderung im Mietkonto bzw. in den offenen Posten (eigene Art der Forderung, Tilgung durch Zahlungen, Kontoauszug,
Zahlungserinnerung, Steuer aus dem Mietkonto statt aus `paidOn`) ist ein eigener Schritt: Er berührt die Tilgung, die
Steuer über das Mietkonto und mehrere Leser eingefrorener Stände. Bis dahin hält `paidOn` an der Position fest, wann der
Mieter gezahlt hat; die Übersicht `GET /api/small-repairs` nennt bezahlt und offen.

Für diesen Schritt ist ein Folgeissue vorgesehen (Forderung im Mietkonto samt eigenem Ziel im Kontoabgleich, 2.9); es
ist noch nicht angelegt.
