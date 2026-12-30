# Rechtliche Grundlagen für „Objekt archivieren“ und „Kann weg“ (Entwurf 5.1a und 15)

Stand 05.12.2026. Quellenrangfolge: Gesetz, dann BGH/BFH, dann Kommentar/Praxis. „gelesen“ heißt: am 05.12.2026 an der
Quelle im Wortlaut gelesen. „nicht belegt“ heißt: nicht an einer Primärquelle bestätigt, darf so nicht in die App.
Gesetzestexte: gesetze-im-internet.de; BGH-Urteile als PDF von bundesgerichtshof.de (Randnummern nur, wo das PDF sie
hat; Urteile von 2003 haben keine, dort Gliederungspunkte).

## Kurzfassung für den Bau

1. **§ 566/§ 566a BGB**: Der Erwerber tritt mit dem **Eigentumsübergang** ein, also mit der **Eintragung im Grundbuch**
   (§ 873 Abs. 1 BGB), nicht mit dem Übergang von Nutzen und Lasten. Bis zur Eintragung bleibt der Verkäufer Vermieter.
   `archivedOn` (Nutzen und Lasten) ist deshalb **nicht** der Tag des Vermieterwechsels; die Rückfrage darf ihn nicht so
   nennen.
2. **Kaution**: Der Erwerber tritt ein (§ 566a Satz 1); der Verkäufer bleibt zur Rückgewähr verpflichtet, wenn der Mieter
   sie vom Erwerber nicht erlangen kann (Satz 2), ohne Befreiung durch Mitteilung. Hinweis „Kaution übergeben und
   Übergabe belegen; Sie haften weiter“ ist belegt.
3. **Betriebskosten**: Für Perioden, die beim Eigentumswechsel **abgelaufen** waren, rechnet der Verkäufer ab, fordert
   Nachzahlungen und zahlt Guthaben, gleich wann fällig (BGH VIII ZR 168/03; VIII ZR 219/06 Rn. 13). **Belegt.**
   Für die beim Wechsel **laufende** Periode: Abrechnung durch den Erwerber über die ganze Periode ist nur
   **herrschende Meinung**, in den gelesenen BGH-Urteilen nicht entschieden: **nicht belegt** (BGH). Die Rückfrage sagt
   dazu nichts Rechtliches, höchstens „im Kaufvertrag regeln“.
4. **§ 23 EStG**: Maßgeblich sind für Anschaffung **und** Veräußerung die **Kaufverträge** (obligatorische Geschäfte),
   BFH ständig. Der Entwurf (15) nimmt `ownershipTransferOn` vor `purchaseContractOn`: **umdrehen**. Und der Verkauf
   ist nicht `archivedOn`, sondern der Tag des Verkaufsvertrags (siehe 3.3).
5. **§ 82b Abs. 2 EStDV**: Wortlaut bestätigt. Steht im **Lexikon** (`spread82b`, glossary.ts) und in calc.ts, **nicht**
   als Eintrag in estg.ts; „schon im Register“ im Entwurf stimmt nur im Sinne des Lexikons.
6. **„Kann weg“**: Ein privater Vermieter hat in aller Regel keine Aufbewahrungspflicht nach § 147 AO; die Grenzen
   kommen aus Verjährung (§§ 195, 199, 548 BGB), Einwendungsfrist (§ 556 Abs. 3 Satz 5 BGB), Festsetzungsfrist
   (§§ 169, 170 AO), § 14b UStG (schon im Register) und § 147a AO (ab 500.000 €). Regel in Abschnitt 5.

## 1. § 566 und § 566a BGB

**§ 566 BGB** (gelesen): Abs. 1: „Wird der vermietete Wohnraum nach der Überlassung an den Mieter von dem Vermieter an
einen Dritten veräußert, so tritt der Erwerber anstelle des Vermieters in die sich während der Dauer seines Eigentums aus
dem Mietverhältnis ergebenden Rechte und Pflichten ein.“ Abs. 2 Satz 1: „Erfüllt der Erwerber die Pflichten nicht, so
haftet der Vermieter für den von dem Erwerber zu ersetzenden Schaden wie ein Bürge, der auf die Einrede der Vorausklage
verzichtet hat.“ Satz 2: Befreiung, wenn der Mieter durch Mitteilung des Vermieters vom Übergang erfährt und nicht zum
ersten zulässigen Termin kündigt.

**§ 566a BGB** (gelesen): Satz 1: „Hat der Mieter des veräußerten Wohnraums dem Vermieter für die Erfüllung seiner
Pflichten Sicherheit geleistet, so tritt der Erwerber in die dadurch begründeten Rechte und Pflichten ein.“ Satz 2: „Kann
bei Beendigung des Mietverhältnisses der Mieter die Sicherheit von dem Erwerber nicht erlangen, so ist der Vermieter
weiterhin zur Rückgewähr verpflichtet.“ Eine Befreiung wie in § 566 Abs. 2 Satz 2 kennt § 566a nicht (Wortlaut).

**Was übergeht**: die Rechte und Pflichten „während der Dauer seines Eigentums“; Zuordnung grundsätzlich nach Entstehen
und Fälligkeit: „Vor dem Eigentumswechsel entstandene und fällig gewordene Ansprüche verbleiben dem bisherigen
Vermieter, danach fällig gewordene Forderungen stehen dem (nunmehrigen) Grundstückseigentümer zu“ (BGH, Urteil vom
03.12.2003, VIII ZR 168/03, NJW 2004, 851, unter II 1, gelesen). Rückstände vor dem Wechsel (Miete,
Schönheitsreparaturen, Schäden) bleiben „wegen der Zäsurwirkung des Eigentumswechsels“ beim Verkäufer (BGH, Urteil vom
04.04.2007, VIII ZR 219/06, Rn. 13, gelesen).

**Ab wann**: § 566 knüpft an „Dauer seines Eigentums“; Eigentum am Grundstück geht erst mit Einigung **und Eintragung**
über (§ 873 Abs. 1 BGB, gelesen). Der Übergang von Nutzen und Lasten ist eine Abrede im Kaufvertrag und wirkt nur
zwischen Verkäufer und Käufer. Die BGH-Urteile sprechen durchweg vom „Eigentumswechsel“/„Wechsel im
Grundstückseigentum“ (VIII ZR 168/03, Leitsatz; VIII ZR 219/06, Rn. 6, 8). Dass eine Auflassungsvormerkung nicht
genügt: Haufe, „Eigentümerwechsel: Rechtsfolgen“ (HI2731586), sekundär, nicht amtlich gelesen.

**Voraussetzung**: Mietverhältnis besteht und Mieter ist noch im Besitz beim Eigentumswechsel; ist er vorher ausgezogen,
tritt der Erwerber weder in das Abwicklungsverhältnis noch in die Kautionsabrede ein (VIII ZR 219/06, Leitsatz a,
Rn. 8 bis 11). Folge für Mietfuchs: Für vor dem Eigentumswechsel beendete Mietverhältnisse bleibt alles (Abrechnung,
Kaution) beim Verkäufer, also im archivierten Objekt offen.

**Verjährung der Haftung des Verkäufers aus § 566a Satz 2**: Das Gesetz nennt keine eigene Frist; regelmäßige
Verjährung nach §§ 195, 199 BGB wäre die naheliegende Lesart: **nicht belegt** (keine Rechtsprechung gelesen).

## 2. Betriebskosten beim Eigentümerwechsel

**Abgelaufene Periode** (belegt): BGH, Urteil vom 03.12.2003, VIII ZR 168/03 (NJW 2004, 851; NZM 2004, 188), Leitsatz:
„Nach einem Eigentumswechsel ist nicht der Erwerber, sondern der Veräußerer gegenüber dem Mieter bezüglich der zum
Zeitpunkt des Wechsels im Grundstückseigentum abgelaufenen Abrechnungsperiode zur Abrechnung der Betriebskosten
verpflichtet und zur Erhebung etwaiger Nachzahlungen berechtigt; es kommt nicht darauf an, wann der Zahlungsanspruch
fällig geworden ist.“ Unter II: Auch das **Guthaben** schuldet der Veräußerer („Anspruch der Mieter auf Rückerstattung
überzahlter Nebenkostenvorauszahlungen [richtet sich] gegen den Veräußerer“), im Anschluss an BGH, Urteil vom
14.09.2000, III ZR 211/99, WM 2000, 2509 (Vermögensgesetz; selbst nicht gelesen). Folge für den Mieter: keine
Aufrechnung des Guthabens gegen Mieten des Erwerbers (unter II 2 a. E.).

BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz b und Rn. 13: „Derjenige, der die Vorauszahlungen für einen
Abrechnungszeitraum erhalten hat, soll auch die Abrechnung erteilen und zur Rückzahlung eines Guthabens verpflichtet
bzw. zur Geltendmachung eines Nachzahlungsbetrages berechtigt sein.“ Das gilt auch für die beim Wechsel **laufende**
Periode, **wenn der Mieter vor dem Eigentumsübergang ausgezogen ist** (Rn. 13).

BGH, Urteil vom 29.09.2004, XII ZR 148/02 (NJW-RR 2005, 96; Gewerberaum) bestätigt nach dejure.org die Linie; Volltext
nicht gelesen.

**Laufende Periode, Mieter wohnt weiter** (nicht belegt am BGH): Nach verbreiteter Darstellung rechnet der Erwerber die
ganze Periode ab, auch die Monate vor seinem Eigentum, unter Einrechnung aller Vorauszahlungen, auch der an den
Verkäufer gezahlten; den Ausgleich regeln Verkäufer und Käufer untereinander (Berliner Mieterverein, Anmerkung zu
VIII ZR 168/03, sekundär; dort zitiert „BGH WM 00, 609“, nicht geprüft). Das folgt dem Fälligkeitsgedanken aus
VIII ZR 168/03 unter II 1, ist aber dort nicht entschieden. **Empfehlung**: Die Rückfrage sagt nur: „Wer die beim
Übergang laufende Abrechnung erstellt und wie die Vorauszahlungen ausgeglichen werden, regeln Sie am besten im
Kaufvertrag.“ Keine Aussage „der Käufer rechnet ab“.

**Stichtag**: In allen Urteilen der Eigentumswechsel (Grundbuch), nicht Nutzen und Lasten. Instanzrechtsprechung
(AG Mitte, 17.09.2004, 6 C 17/04, laut Berliner Mieterverein): Perioden, die vor der Eintragung enden, rechnet der
Erwerber nicht ab, auch wenn Nutzen und Lasten in die Periode fielen: sekundär, **nicht belegt**.

**Folge für Mietfuchs**: Die Zeile im Cockpit „Abrechnungen abgelaufener Perioden ohne Abrechnung“ ist richtig, aber
„abgelaufen“ muss am **Tag der Eintragung** gemessen werden. Vorschlag: optionales Feld „Eingetragen im Grundbuch am“
(`landRegisterOn`); fehlt es, misst Mietfuchs an `archivedOn` und sagt „bis zur Eintragung des Käufers bleiben Sie
Vermieter“. Die Abrechnungsfrist bleibt § 556 Abs. 3 Satz 2 BGB (`bgb.deadline-months`, schon im Register).

## 3. § 23 EStG

### 3.1 Wortlaut (gelesen)

§ 23 Abs. 1 Satz 1 Nr. 1 Satz 1: „Veräußerungsgeschäfte bei Grundstücken …, bei denen der Zeitraum zwischen Anschaffung
und Veräußerung nicht mehr als zehn Jahre beträgt.“ Satz 3: „Ausgenommen sind Wirtschaftsgüter, die im Zeitraum zwischen
Anschaffung oder Fertigstellung und Veräußerung ausschließlich zu eigenen Wohnzwecken oder im Jahr der Veräußerung und in
den beiden vorangegangenen Jahren zu eigenen Wohnzwecken genutzt wurden“. Abs. 1 Satz 3: Bei unentgeltlichem Erwerb wird
die Anschaffung des Rechtsvorgängers zugerechnet. Abs. 3 Satz 5: steuerfrei, wenn der Gesamtgewinn im Kalenderjahr
„weniger als 1 000 Euro“ beträgt. Fußnote: Anwendung nach § 52 Abs. 31 EStG (nicht gelesen).

### 3.2 Datum (belegt)

BFH, Urteil vom 10.02.2015, IX R 23/13: Für den Zeitraum zwischen Anschaffung und Veräußerung sind „die Zeitpunkte
maßgebend, in denen die obligatorischen Verträge abgeschlossen wurden“; „Der Vertragsabschluss muss innerhalb der
Veräußerungsfrist für beide Parteien bindend sein“; im Fall: „Die Veräußerung liegt in dem am 30.01.2008 abgeschlossenen
Kaufvertrag.“ Dort zitiert: BFH, Urteil vom 15.12.1993, X R 49/91, BStBl II 1994, 687; vom 08.04.2003, IX R 1/01, BFH/NV
2003, 1171; vom 08.04.2014, IX R 18/13, BFHE 245, 323, BStBl II 2014, 826; vom 02.10.2001, IX R 45/99, BStBl II 2002, 10.
**Gelesen nur in der Wiedergabe bei rechtslupe.de** (sekundär), Volltext beim BFH nicht abgerufen; Randnummern
**nicht belegt**. Deshalb `checked: 'adopted'`, bis der Volltext gelesen ist. Eine aufschiebende Bedingung verschiebt den
Zeitpunkt nicht (IX R 23/13, gleiche Quelle).

### 3.3 Was die App vergleicht

- **Anschaffung**: `purchaseContractOn` (Kaufvertrag). Fehlt er, `ownershipTransferOn`: Der liegt später, der Abstand
  wird kleiner, der Hinweis kommt eher zu oft als zu selten (sichere Richtung). Der Entwurf (15) hat die Reihenfolge
  umgekehrt: **ändern**.
- **Veräußerung**: der Tag des **Verkaufsvertrags**, den Mietfuchs nicht kennt. `archivedOn` (Nutzen und Lasten) liegt
  meist **nach** dem Vertrag; mit ihm wird der Abstand zu groß, der Hinweis fehlt womöglich (unsichere Richtung).
  Vorschlag: optionales Feld „Verkaufsvertrag vom“ (`saleContractOn`); fehlt es, Hinweis schon, wenn `archivedOn` weniger
  als zehn Jahre **und ein Jahr** nach der Anschaffung liegt, mit dem Satz „maßgeblich sind die Tage der beiden
  Kaufverträge“. Die Marge von einem Jahr ist eine Festlegung von Mietfuchs (`practice`), nicht Recht.
- Nur beim Grund „verkauft“ (bei „übertragen“ kann ein teilentgeltliches Geschäft vorliegen: nicht untersucht, kein
  Hinweis). Eigennutzung und Freigrenze nur nennen, nicht prüfen.
- Text: „Liegen zwischen dem Kaufvertrag beim Erwerb und dem Kaufvertrag beim Verkauf nicht mehr als zehn Jahre, kann
  der Gewinn steuerpflichtig sein (§ 23 EStG); ausgenommen ist eine Wohnung, die Sie selbst bewohnt haben. Besprechen Sie
  das bitte mit Ihrem Steuerberater.“

## 4. § 82b Abs. 2 EStDV (gelesen)

Satz 1: „Wird das Gebäude während des Verteilungszeitraums veräußert, ist der noch nicht berücksichtigte Teil des
Erhaltungsaufwands im Jahr der Veräußerung als Werbungskosten abzusetzen.“ Satz 2: „Das Gleiche gilt, wenn ein Gebäude in
ein Betriebsvermögen eingebracht oder nicht mehr zur Einkunftserzielung genutzt wird.“ Abs. 3: mehrere Eigentümer
verteilen auf den gleichen Zeitraum.

Im Bestand: Lexikon `spread82b` (shared/glossary.ts, mit BFH IX R 31/19 zum Tod, FG Münster 4 K 422/15 E zur
Schenkung), `Property.spreadRestYear`, calc.ts. **Kein** LawParam in estg.ts; braucht es auch nicht (keine Zahl).
**Jahr der Veräußerung** (nachgetragen 29.12. zu #1521): der Übergang von Nutzen und Lasten, nicht der Kaufvertrag.
Fundstelle ist ein Kommentar zu einer **Parallelnorm**, nicht zu § 82b EStDV selbst: Frotscher/Geurts, EStG, § 11a Rz 44
(Haufe, frei lesbarer Auszug, gelesen): „Maßgeblicher Zeitpunkt ist der Übergang des wirtschaftlichen Eigentums, regelmäßig
also von Besitz, Gefahr, Nutzungen und Lasten, nicht bereits der Abschluss des schuldrechtlichen Vertrags.“ § 11a Abs. 2
Satz 1 EStG hat denselben Wortlaut (dort zusätzlich „als Betriebsausgaben oder“). Deshalb setzt Mietfuchs beim Verkauf das
Jahr von `archivedOn` selbst an; von eingetragenem Jahr und Verkauf gilt je Position das frühere, das nicht vor der
Zahlung liegt. Ein eingetragenes Jahr nach dem Verkauf wirkt nicht: Satz 1 lässt keine Wahl (BFH, IX R 31/19, Rn. 20; H 21.1 EStH
„Keine Übertragung des Anteils eines Jahres auf ein anderes Jahr“, BFH vom 26.10.1977, BStBl II 1978, 367).
**Erst nach dem Jahr des Verkaufs oder der Übertragung bezahlt**: nicht verteilen, ganz im Jahr der Zahlung. Abs. 1 stellt auf die
Nutzung im Zeitpunkt der Leistung ab (BFH, 29.03.1995, X R 81/92, Rn. 16). Ein Schluss, kein Urteil zu genau dieser Lage; ob es
nachträgliche Werbungskosten sind, bleibt offen und steht als Warnung da.
**Schenkung**: FG Münster 4 K 422/15 E betrifft einen Vorbehaltsnießbrauch und trägt nur „der Nachfolger führt nicht fort“, nicht
den Abzug beim Schenker. BFH, 13.03.2018, IX R 22/17 (gelesen bei gesetze.co am 29.12.2026, in
Auszügen mit Randnummern) ist derselbe Fall: Vorbehaltsnießbrauch, Tod der Nießbraucherin. Kein Übergang auf den Eigentümer (Rn. 26, 34 bis 36), der
Rest gehört in ihre letzten Einkünfte. Zur Schenkung ohne Nießbrauch und zum Abzug beim Schenker sagt es nichts. Der Abzug im Jahr der Übertragung ist Auslegung.
**Nur eine Wohnung nicht mehr vermietet**: Zur Parallelnorm § 11a EStG wird vertreten, ihr Anteil sei im Jahr des Wechsels ganz
abzusetzen (Frotscher/Geurts, § 11a Rz 44, 45); zu § 82b nichts Eindeutiges. Mietfuchs rechnet es nicht und weist darauf hin.
**Aufgabe der Vermietung vor dem Verkauf**: Gibt der Eigentümer die Absicht auf, ist Abs. 2 entsprechend anzuwenden (BFH,
Urteil vom 25.01.1994, IX R 139/92, BFH/NV 1995, 11, nur als Zitat gelesen in BFH, Urteil vom 29.03.1995, X R 81/92).
**R 21.1 Abs. 6 EStR**: Fußnote im EStH 2023 (gelesen): „Absatz 6 Satz 2 und 3 überholt durch BFH vom 10.11.2020“. Bei „selbst genutzt“ greift Satz 2 („nicht mehr zur
Einkunftserzielung genutzt“), Wortlaut deckt das.

## 5. Fristen für „Kann weg“ (beendete Mietverhältnisse)

### 5.1 Gelesene Normen

- **§ 147 AO**: Abs. 1 zählt Bücher, Aufzeichnungen, Buchungsbelege und „sonstige Unterlagen, soweit sie für die
  Besteuerung von Bedeutung sind“ auf; Abs. 3 Satz 1: 10/8/6 Jahre; Satz 5: Die Frist läuft nicht ab, „soweit und solange
  die Unterlagen für Steuern von Bedeutung sind, für welche die Festsetzungsfrist noch nicht abgelaufen ist“; Abs. 4:
  Beginn mit Schluss des Kalenderjahres. Wen er verpflichtet, sagt Abs. 1 nicht ausdrücklich; nach der Systematik nur
  Buchführungs- und Aufzeichnungspflichtige (§§ 140 bis 146 AO). Ein privater Vermieter mit Einkünften nach § 21 EStG
  hat solche Pflichten in der Regel nicht (so schon Befund vom 12.11.2026, Entwurf Kontoauszug). AEAO zu § 147 dazu
  **nicht gelesen**: Ergebnis ist Auslegung.
- **§ 147a Abs. 1 AO**: Wer positive Überschusseinkünfte (§ 2 Abs. 1 Nr. 4 bis 7 EStG, also auch Vermietung) von mehr als
  500.000 € im Kalenderjahr hat, bewahrt Aufzeichnungen und Unterlagen über Einnahmen und Werbungskosten **sechs Jahre**
  auf, ab dem Folgejahr; endet nach fünf Jahren unter der Grenze; § 147 Abs. 3 Satz 5 gilt entsprechend. Ab 01.01.2027
  **750.000 €** (Art. 14, Art. 35 Abs. 8 des Gesetzes vom 27.03.2024, BGBl. 2024 I Nr. 108, laut Hinweis auf
  gesetze-im-internet.de).
- **§ 14b Abs. 1 UStG**: Unternehmer acht Jahre ab Schluss des Ausstellungsjahres (schon im Register:
  `ustg.invoice-retention-years`, Sperre `retentionLock`); Satz 5: Nichtunternehmer zwei Jahre für Rechnungen über
  Leistungen am Grundstück.
- **§ 169 Abs. 2 Satz 1 Nr. 2 AO**: Festsetzungsfrist vier Jahre (Satz 2: zehn bei Hinterziehung, fünf bei
  Leichtfertigkeit). **§ 170 Abs. 1 und Abs. 2 Satz 1 Nr. 1 AO**: Beginn mit Ablauf des Jahres der Abgabe der Erklärung,
  „spätestens jedoch mit Ablauf des dritten Kalenderjahrs, das auf das Kalenderjahr folgt, in dem die Steuer entstanden
  ist“. Für das Steuerjahr J also spätestens Ende J+7, bei Abgabe in J+1 Ende J+5. Ablaufhemmungen (§ 171 AO:
  Einspruch, Außenprüfung, Vorbehalt der Nachprüfung) kennt Mietfuchs nicht; § 171 **nicht gelesen**.
- **§ 195 BGB**: drei Jahre. **§ 199 Abs. 1 BGB**: Beginn mit Schluss des Jahres der Entstehung und Kenntnis.
  Nachforderung und Guthaben aus der Betriebskostenabrechnung werden erst mit Zugang der Abrechnung fällig (BGHZ 113,
  188, 194, zitiert in VIII ZR 168/03 unter II 2; nicht selbst gelesen).
- **§ 548 BGB**: Abs. 1: Ersatzansprüche des Vermieters wegen Veränderungen oder Verschlechterungen verjähren in sechs
  Monaten ab Rückerhalt der Mietsache; Abs. 2: Ansprüche des Mieters auf Aufwendungsersatz/Wegnahme in sechs Monaten nach
  Beendigung des Mietverhältnisses.
- **§ 556 Abs. 3 Satz 5 BGB**: Einwendungen bis Ablauf des zwölften Monats nach Zugang (`bgb.objection-months`, im
  Register).
- **Kaution**: Der Vermieter darf nach Auszug eine angemessene Zeit prüfen und einen Teil für eine noch ausstehende
  Betriebskostenabrechnung einbehalten (BGH, Urteil vom 18.01.2006, VIII ZR 71/05, NJW 2006, 1422, zitiert in
  VIII ZR 219/06 Rn. 14; selbst **nicht gelesen**). Der Rückzahlungsanspruch des Mieters verjährt nach §§ 195, 199;
  Fälligkeit „hängt von den Umständen des Einzelfalls ab und lässt sich nicht nach einer feststehenden Frist berechnen“
  (VIII ZR 219/06 Rn. 14, gelesen). Mietfuchs kann sie deshalb nicht berechnen, nur am Tag der Kautionsabrechnung messen.
- **DSGVO** (dsgvo-gesetz.de, gelesen): Art. 5 Abs. 1 lit. e (Speicherbegrenzung: nur so lange, „wie es für die Zwecke …
  erforderlich ist“); Art. 17 Abs. 1 lit. a (Löschpflicht, wenn nicht mehr notwendig); Ausnahmen Abs. 3 lit. b
  (rechtliche Verpflichtung) und lit. e („zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen“). Ob ein
  privater Vermieter unter die Haushaltsausnahme (Art. 2 Abs. 2 lit. c) fällt: **nicht belegt**; Mietfuchs sollte davon
  ausgehen, dass nicht (Vermietung ist Erwerbstätigkeit, Auslegung).

### 5.2 Vorgeschlagene Regel (keine automatische Löschung)

Ein Ordner eines beendeten Mietverhältnisses erscheint in „Kann weg“ ab dem **spätesten** der folgenden Tage, und nur,
wenn jeder Tag bestimmbar ist; fehlt eine Angabe, erscheint er nicht („Mietfuchs kann die Frist nicht bestimmen“).

| Grund | Tag | Grundlage |
| --- | --- | --- |
| Ansprüche aus Rückgabe | Auszug + 6 Monate | § 548 Abs. 1 Satz 2, Abs. 2 BGB |
| Letzte Betriebskostenabrechnung des Mieters | 31.12. (Jahr des Zugangs + 3) | §§ 195, 199 Abs. 1 BGB; Fälligkeit mit Zugang |
| Einwendungen dagegen | Zugang + 12 Monate (liegt immer davor) | § 556 Abs. 3 Satz 5 BGB |
| Kaution | 31.12. (Jahr der Kautionsabrechnung + 3) | §§ 195, 199 BGB; VIII ZR 219/06 Rn. 14 |
| Mietkonto | offene Posten null, sonst 31.12. (Fälligkeitsjahr des jüngsten offenen Postens + 3) | §§ 195, 199 BGB |
| Steuer | 31.12. (letztes Jahr mit Einnahmen aus dem Mietverhältnis + 7) | § 169 Abs. 2 Nr. 2, § 170 Abs. 2 Nr. 1 AO, ohne Kenntnis der Abgabe |
| Rechnungen im Ordner | Sperre `retentionLock`, falls gesetzt | § 14b UStG |

- Die Steuerzeile nimmt den späteren Beginn, weil Mietfuchs nicht weiß, wann die Erklärung abgegeben wurde und ob eine
  Ablaufhemmung läuft; das macht die Regel länger, nie kürzer. Optional (später): Wer das Jahr des Bescheids einträgt,
  bekommt J+1+4.
- Die Rückfrage vor dem Löschen sagt: „Läuft für eines dieser Jahre ein Einspruch, eine Prüfung oder steht ein Bescheid
  unter Vorbehalt der Nachprüfung, bewahren Sie länger auf. Wer mehr als 500.000 € (ab 2027 750.000 €) Überschusseinkünfte
  hat, bewahrt sechs Jahre auf (§ 147a AO).“
- **Nie anbieten**: Dokumente mit Sperre (`locked_until ≥ heute`); Ordner mit offenen Posten, nicht abgerechneter Kaution
  oder einer Periode ohne zugegangene Abrechnung; Ordner eines Mietverhältnisses, das beim Archivieren übergegangen ist
  (der Erwerber ist dann Vermieter, aber die Kaution haftet nach § 566a Satz 2 weiter: Kautionsbelege und Übergabe an den
  Erwerber bleiben bis 31.12. (Jahr des Vertragsendes + 3), Auslegung, **nicht belegt**); Unterlagen auf Objektebene
  (Kaufvertrag, Grundbuch, AfA-Grundlagen, verteilter Erhaltungsaufwand), die für § 23 EStG, AfA und § 82b über das
  Mietverhältnis hinaus Steuerbezug haben; Ordner, an dem der Nutzer „Streit/Verfahren“ vermerkt (Feld vorschlagen).
- Text der Sicht: „Die Fristen, die Mietfuchs kennt, sind abgelaufen. Ob Sie die Unterlagen noch brauchen, entscheiden
  Sie; Mietfuchs löscht nichts von selbst. Daten früherer Mieter sollen Sie löschen, sobald Sie sie nicht mehr brauchen
  (Art. 17 DSGVO).“

## 6. Vorschläge für Registereinträge

Form wie `LawParam` (register.ts). Nur Zahlen kommen ins Register; Aussagen ohne Zahl (§ 566, § 566a, BGH-Regel,
§ 82b Abs. 2) gehören ins Lexikon/die Hinweise mit `norm`.

| id | Datei | Wert | Zeitregel | Fundstelle (cite) | url | checked |
| --- | --- | --- | --- | --- | --- | --- |
| `bgb.regular-limitation-years` | bgb-betrkv.ts | 3 | eventDate | § 195 BGB; Beginn § 199 Abs. 1 BGB | gesetze-im-internet.de/bgb/__195.html | checked |
| `bgb.return-claims-months` | bgb-betrkv.ts | 6 | eventDate (Rückgabe) | § 548 Abs. 1 Satz 1 und 2, Abs. 2 BGB | …/bgb/__548.html | checked |
| `ao.assessment-years` | neu ao.ts | 4 | periodStart (Steuerjahr) | § 169 Abs. 2 Satz 1 Nr. 2 AO | …/ao_1977/__169.html | checked |
| `ao.assessment-start-latest-years` | ao.ts | 3 | periodStart | § 170 Abs. 2 Satz 1 Nr. 1 AO | …/ao_1977/__170.html | checked |
| `ao.surplus-retention` | ao.ts | `{ thresholdEuro: 500000, years: 6 }` bis 2026-12-31; `{ 750000, 6 }` ab 2027-01-01 | periodStart | § 147a Abs. 1 Satz 1 AO; Änderung Art. 14, 35 Abs. 8 G v. 27.03.2024 (BGBl. 2024 I Nr. 108) | …/ao_1977/__147a.html | checked (Beginn der ersten Fassung nicht gelesen, `validFrom` offen lassen, `enacted` sagt das) |
| `estg.private-sale-years` | estg.ts | 10 | eventDate (Kaufvertrag beim Erwerb) | § 23 Abs. 1 Satz 1 Nr. 1 Satz 1 EStG; Datum der Verträge: BFH IX R 23/13 vom 10.02.2015, IX R 18/13 vom 08.04.2014 (BStBl II 2014, 826) | …/estg/__23.html | adopted (BFH nur sekundär gelesen; Beginn der Zehnjahresfrist nach § 52 Abs. 31 EStG nicht gelesen) |
| `practice.private-sale-margin-months` | practice.ts | 12 | periodStart | Festlegung von Mietfuchs: Abstand zwischen Verkaufsvertrag und Nutzen/Lasten unbekannt | (kein) | rank `interpretation`, adopted |

`describe`-Vorschläge: „3 Jahre ab Schluss des Jahres der Entstehung“, „6 Monate ab Rückgabe“, „4 Jahre“, „Beginn
spätestens mit Ablauf des 3. Jahres nach Entstehung“, „6 Jahre ab mehr als 500.000 € Überschusseinkünften“, „Verkauf
binnen 10 Jahren nach dem Kaufvertrag“.

Lexikon/Hinweise (norm-Zeichenketten):
- Archivieren, Kaution: `§ 566a BGB; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 8 bis 13`.
- Archivieren, abgelaufene Perioden: `§ 566 Abs. 1 BGB; BGH, Urteil vom 03.12.2003, VIII ZR 168/03, NJW 2004, 851;
  BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Rn. 13`.
- Archivieren, Vermieterwechsel: `§ 566 Abs. 1, § 873 Abs. 1 BGB`.
- § 23: `§ 23 Abs. 1 Satz 1 Nr. 1, Abs. 3 Satz 5 EStG; BFH, Urteil vom 10.02.2015, IX R 23/13`.
- „Kann weg“: `§§ 195, 199, 548, 556 Abs. 3 BGB; §§ 147a, 169, 170 AO; § 14b UStG; Art. 5 Abs. 1 lit. e, Art. 17 DSGVO`.

## 7. Nicht belegt (vor dem Bau klären oder weglassen)

1. Abrechnung der beim Wechsel laufenden Periode durch den Erwerber (BGH nicht gelesen; nur h. M., Berliner Mieterverein).
2. BGH III ZR 211/99 und XII ZR 148/02 im Volltext; „BGH WM 00, 609“.
3. BFH IX R 18/13 und IX R 23/13 im Volltext mit Randnummern (nur rechtslupe.de); BMF-Schreiben zu § 23 nicht gelesen.
4. „Jahr der Veräußerung“ in § 82b Abs. 2 EStDV: nur über die Parallelnorm § 11a EStG belegt (Abschnitt 4).
5. Wen § 147 AO verpflichtet (AEAO nicht gelesen); § 171 AO (Ablaufhemmung) nicht gelesen.
6. Verjährung der Haftung aus § 566a Satz 2 BGB; Haushaltsausnahme der DSGVO für private Vermieter.
7. Beginn der ersten Fassung von § 147a AO und der Zehnjahresfrist in § 23 EStG.
