# Vorwegabzug für Gewerbeeinheiten je Kostenposition (#1015)

Stand 18.12.2026. Baut auf der Art der Einheit (#316, #697, `UnitKind`, `kindAt`, `daysOfKind`) und dem Bezugszähler mit
verteiltem Rest (#98) auf. Mietfuchs berät nicht: Es rechnet, was der Vermieter festlegt, und sagt mit Begründung, wo
etwas fehlt.

## 1. Rechtslage

Rangfolge der Quellen: Gesetz, BGH, Literatur und Praxis. Gelesen am 18.12.2026.

### Gesetz

- **§ 556a Abs. 1 BGB** (gesetze-im-internet.de): Ohne Vereinbarung sind Betriebskosten nach dem Anteil der Wohnfläche
  umzulegen; Kosten, die von einem erfassten Verbrauch oder einer erfassten Verursachung abhängen, nach einem Maßstab, der
  dem Rechnung trägt. Einen Vorwegabzug für Gewerbe nennt die Vorschrift nicht.
- **§ 20 Abs. 2 Satz 2 NMV 1970** (preisgebundener Wohnraum): „Betriebskosten, die nicht für Wohnraum entstanden sind,
  sind vorweg abzuziehen; kann hierbei nicht festgestellt werden, ob die Betriebskosten auf Wohnraum oder auf
  Geschäftsraum entfallen, sind sie für den Wohnteil und den anderen Teil des Gebäudes oder der Wirtschaftseinheit im
  Verhältnis des umbauten Raumes oder der Wohn- und Nutzflächen aufzuteilen.“ Dort ist der Vorwegabzug **geboten**.

### BGH

- **VIII ZR 78/05, Urteil vom 08.03.2006**, Leitsatz a: Bei preisfreiem Wohnraum ist, soweit nichts anderes vereinbart
  ist, ein Vorwegabzug für alle oder einzelne Kostenarten **jedenfalls dann nicht geboten**, wenn die Kosten auf die
  gewerbliche Nutzung keine ins Gewicht fallende Mehrbelastung der Wohnraummieter verursachen. Rn. 16 bis 19: § 20 Abs. 2
  NMV gilt nicht entsprechend. Rn. 22 f.: Ein generalisierender Maßstab ist zulässig, gewisse Ungenauigkeiten sind
  hinzunehmen; eine Pflicht aus §§ 315, 316 BGB bestand dort nicht.
- **VIII ZR 251/05, Urteil vom 25.10.2006**, Leitsatz: Darlegungs- und Beweislast für die erhebliche Mehrbelastung trägt
  der **Mieter**. Dass den Vermieter eine sekundäre Darlegungslast treffen kann, habe ich nur aus Sekundärquellen gelesen;
  **nicht belegt**, deshalb nicht in Oberfläche oder Lexikon.
- **VIII ZR 69/09, Urteil vom 25.11.2009**: Vorwegabzug des Gewerbes über einen Zwischenzähler (Differenz zum
  Hauptzähler), Rest nach Wohnfläche ist unbedenklich. In Mietfuchs ist das der Bezugszähler mit verteiltem Rest (#98).
- **VIII ZR 45/10, Urteil vom 11.08.2010**: Ein unterlassener Vorwegabzug ist ein **inhaltlicher**, kein formeller Fehler.
- **VIII ZR 93/15, Urteil vom 20.01.2016**: Als Gesamtkosten genügt der umgelegte Gesamtbetrag, auch wenn er vorab
  bereinigt ist; Rn. 21: „Entsprechendes gilt für einen Vorwegabzug für die gewerbliche Nutzung einzelner Einheiten.“
  (Aufgabe von VIII ZR 1/06 und VIII ZR 22/13.) Der Rechenweg muss den Vorwegabzug also nicht zeigen; Mietfuchs zeigt ihn
  trotzdem, damit die Abrechnung nachvollziehbar bleibt.
- **VIII ZR 79/16, Urteil vom 10.05.2017**: Für die Grundsteuer ist kein Vorwegabzug nötig.
- **VIII ZR 205/09**, im Auftrag genannt: In den zugänglichen Quellen nicht auffindbar (nur VIII ZR 205/08 in einer
  Liste); **nicht zitiert**.

**Nicht zitiert in Oberfläche, Lexikon und Doku**: VIII ZR 78/05 und VIII ZR 251/05 habe ich nur über eine Abschrift
(lexetius.com) gelesen, nicht beim BGH; der Wächter in client/src/helpView.test.ts (Spezifikation Umsatzsteuer 17.3)
verbietet sie als Quelle. Das Lexikon sagt deshalb nur, dass das Gesetz bei preisfreiem Wohnraum keinen Vorwegabzug
verlangt und Mietfuchs nicht entscheidet, ob er geboten ist.

### Strittig oder offen

- Ab welcher Mehrbelastung sie „ins Gewicht fällt“, sagt der BGH nicht. Kommentare nennen etwa 10 % (Literatur, kein
  Gesetz und keine Entscheidung des BGH); Mietfuchs nennt keine Zahl.
- Eine vertragliche Vereinbarung geht vor („soweit nichts anderes vereinbart“, VIII ZR 78/05).
- Bei Gewerbemiete gelten § 556 BGB und die BetrKV nicht; maßgeblich ist der Vertrag (XII ZR 120/18, siehe Lexikon
  `commercialAllocation`).

### Folgen für Mietfuchs

- **Keine Pflicht und keine Warnung, wenn er fehlt.** Ob er geboten ist, hängt an der Mehrbelastung, die Mietfuchs nicht
  kennt; die Beweislast liegt beim Mieter. Das Lexikon erklärt die Lage, die Position bietet ihn an.
- **Getrennte Erfassung, Schätzung, Zwischenzähler**: Ein fester Betrag (getrennte Rechnung, Schätzung nach einem
  Maßstab) oder ein Prozentsatz (Schätzung) sind die zwei neuen Formen; gemessen wird mit dem Bezugszähler (#98), nicht
  mit einer dritten Form.

## 2. Modell

`CostItem.commercialShare?: { mode: 'amount'; amountCents } | { mode: 'percent'; basisPoints }` (shared/types.ts),
Tabelle `cost_item_commercial_share` (Schritt 0147), Regeln in shared/commercialShare.ts:

- nur bei den Schlüsseln Fläche, Einheiten, Personen, Geräte, nicht bei Heizkosten (HeizkostenV), nicht Umlagefähigem,
  Rücklage, „nur Gewerbe laut Vertrag“ und Betriebsstrom (`allowsCommercialShare`);
- Prozent 0,01 bis 100 %; Betrag nicht 0, mit dem Vorzeichen der Position, nicht über ihrem Betrag
  (`commercialShareProblem`, dieselbe Prüfung im Formular und als 400 des Servers);
- welche Einheiten Gewerbe sind, wird nicht gespeichert, sondern aus der Art der Einheit abgeleitet: jede Einheit der
  Verteilbasis (Teilnehmer, sonst alle), an den Tagen des Zeitraums, an denen sie Gewerbe ist (Durchsicht M1, 3.1).

Voreinstellung ist kein Vorwegabzug: Ohne Zeile rechnet alles wie vorher, die Goldens bleiben centgenau.

## 3. Rechnung

In `computeSettlement` vor den Schlüsseln Fläche, Einheiten, Personen und Geräte (`commercialPlan`):

1. Vorwegabzug in Cent: Prozent `roundHalfAway(Betrag × bp / 10.000)`, fester Betrag wie eingetragen, bei einem Teil einer
   aufgeteilten Rechnung (#455) mit dem Tagesanteil (`whole` in SPLIT_FIELDS), fortlaufend gerundet (3.4).
2. Gewerbegruppe: Verteilbasis nur aus den Gewerbeeinheiten (`basisOf` mit diesen Teilnehmern), Schlüssel Einheiten, wenn
   die Position nach Einheiten verteilt, sonst Fläche (ohne Fläche Einheiten).
3. Rest an die übrigen Einheiten mit dem Schlüssel der Position.
4. Beide Gruppen liefern Rohwerte, und **jede Gruppe wird für sich** mit `distributeCents` gerundet: die Gewerbegruppe auf
   den Vorwegabzug, die übrigen auf den Rest (Durchsicht S1, 3.3). Leerstand, Eigennutzung, Mieterwechsel, nicht
   vereinbart, Hauswart und Lohnanteil laufen je Gruppe wie bei jeder Position; danach werden die Empfänger je Mieter und
   je Grund des Vermieters zusammengezählt.

Fehler (Stufe `error`, Position geht an den Vermieter): `commercial-share.no-unit` (keine Gewerbeeinheit beteiligt),
`commercial-share.no-rest` (Rest ungleich 0, aber keine übrige Einheit). Auskunft `commercial-share.kind-changed`
(INFORMATIONAL, färbt nicht): Eine Einheit ist nur einen Teil des Zeitraums Gewerbe; der Satz erklärt die Rechnung nach
Tagen (3.1). Warnung `commercial-share.capped` (3.4).

Zeile: `totalCents` bleibt der ganze Rechnungsbetrag (VIII ZR 93/15), dazu `commercialShare: { side, deductedCents }`;
die Gewerbezeile heißt „Vorwegabzug Gewerbe (Fläche)“. Rechenweg: „Vorwegabzug Gewerbe“, „Verteilt unter den
Gewerbeeinheiten“ bzw. „Verbleibt für die übrigen Einheiten“, dann Verteilbasis und „Rechnung“ mit dem Betrag der Gruppe.
Zusammenfassen gleicher Kostenarten (#946) übergeht solche Zeilen.

### 3.1 Umbau im Zeitraum (Durchsicht M1, entschieden: nach Tagen)

Vorher zählte eine Einheit, die an einem Tag Gewerbe war, für den ganzen Zeitraum zur Gewerbegruppe. Mit 1.000 € Müll nach
Fläche, g1, w1, w2 je 50 m², 30 % vorweg und g1 bis 30.06. Gewerbe (Mieter tg), ab 01.07. Wohnung (Mieter tw) trug tw
151,23 € „Vorwegabzug Gewerbe“, bei 100 % sogar 504,11 €, und t1 und t2 zahlten je 70,46 € zu viel. Ein Wohnungsmieter trägt
aber nie einen Teil des Vorwegabzugs.

Entscheidung: **nach Tagen.** Eine Einheit gehört an ihren Tagen als Gewerbe zur Gewerbegruppe und an den übrigen Tagen zum
Rest. Gewogen wird je Gruppe nach Fläche mal Tagen (Flächentage), Einheiten mal Tagen oder Personentagen, bei Geräten nach
Gerätetagen; der Zeitraum wird an jedem Umbau geschnitten (`kindSegs`, dazu die Grenzen von drinnen und außerhalb), und eine
Einheit zählt in einem Abschnitt nur in ihrer Gruppe (`dayKeyRaws`, `deviceRaws` mit `only`). Der Betrag der Gruppe geht
über den ganzen Zeitraum nach diesen Gewichten (ein Topf, `segmented` mit `pools`), nicht je Abschnitt nach Tagen: Sonst
trüge ein Laden, der nur im Januar Gewerbe ist, den Vorwegabzug für das ganze Jahr. Ein Mieter, dessen Einheit an keinem
seiner Tage zur Gruppe gehört, bekommt aus ihr keinen Teil. Im Beispiel: tg 300,00 €, tw 140,92 €, t1 und t2 je 279,54 €.

Bleibt derselbe Mieter über den Umbau, trägt er aus beiden Gruppen; er bekommt **eine** Zeile (`commercialShare.side:
'both'`, Rechenweg mit beiden Teilen), denn die Oberfläche führt eine Zeile je Position und Mieter. Ohne Umbau bleibt der
Weg wie vorher (`keyRaws`), Zahlen und Texte unverändert.

**Nachtrag (#1422): Umbau und Zeit außerhalb zugleich.** Bis dahin war es eine bekannte Abweichung, dass eine Position mit
Umbau die Zeit außerhalb (#259) überging: Der eine Topf verteilte auch den Teil der Tage, an denen keine Einheit zur
Abrechnung gehörte, und ein Umbau an einem einzigen Tag konnte einen Betrag verdoppeln. Jetzt zählt, **warum** eine Gruppe an
einem Tag leer ist:

- **Umgebaut** (es gibt an dem Tag keine Einheit dieser Art): Es bleibt bei der Entscheidung oben, die übrigen Tage der Gruppe
  tragen den Betrag, der Vermieter seinen Teil davon (#1591, Nachtrag unten).
- **Außerhalb** (eine Einheit dieser Art liegt an dem Tag außerhalb der Abrechnung, oder gar keine Einheit der Position gehört
  dazu): Der Teil des Gruppenbetrags für diese Tage bleibt beim Vermieter, wie ohne Umbau (#1406, #1421).
- **Nur ein Teil der Einheiten dieser Art außerhalb:** Der Tag zählt mit der Fläche (oder Zahl) aller Einheiten der Gruppe, auch
  der ausgenommenen, und die anwesenden tragen sie. Ohne Umbau ist das genau „je Abschnitt nach Tagen“ (#259). Nach Personen
  gilt das nicht, dieser Schlüssel kennt keine Abschnitte.

Trägt auf jeder Seite jeden Tag jemand etwas, ändert sich ohne Zeit außerhalb kein Cent. „Jeder Abschnitt für sich“ schied aus, weil es auch reine Umbauten geändert hätte.
Drei Fälle, 2025, je 50 m², Fläche:

| Lage | bisher | jetzt |
| --- | --- | --- |
| 365 €, 40 % vorweg, a und g ab 01.07. außerhalb, g bis 31.01. Wohnung | a 186,98, g 178,02, Vermieter 0 | a 92,72, g 88,28, Vermieter 184,00 |
| 1.200 €, 600 € vorweg, Laden b bis 30.06. außerhalb, am 31.12. Wohnung; Wohnung c | b 601,64, c 598,36, Vermieter 0 | b 303,29, c 598,36, Vermieter 298,35 (ohne Umbau 302,47, 600,00, 297,53) |
| dasselbe mit einem zweiten Laden l, ganzjährig | l 399,64 | l 449,38 (ohne Umbau 448,77) |

Grenze: Eine Einheit, die im ganzen Zeitraum außerhalb liegt, gehört nicht zur Basis und zählt auch hier nicht mit. Geprüft Tag
für Tag gegen einen unabhängigen Rechner (vorwegabzug-umbau-tage.test.ts).

**Nachtrag (#1447): eine Einheit da, aber niemand trägt etwas.** „Umgebaut“ ist ein Tag nur, wenn es an ihm **keine Einheit dieser
Art** gibt. Gibt es eine, die nichts wiegt (Mieter mit 0 Personen, eigene Wohnung ohne Personenzahl, keine Fläche), bleibt der Teil
des Tages beim Vermieter, wie ohne Umbau. Sonst lüde ein Laden, der am 31.12. Wohnung wird, seinem Mieter den ganzen Rest auf,
sobald daneben nur die eigene Wohnung ohne Personenzahl steht (146,00 € ohne Umbau, 365,00 € statt 146,60 € mit). **Nach Geräten**
gilt dieselbe Regel, gefragt je Abschnitt, in dem dieselben Einheiten zur Gruppe gehören (`deviceSide`): Innerhalb eines
solchen Abschnitts zählen wie immer nur Gerätetage, ein Abschnitt ganz ohne Gerät trägt nichts und fällt niemandem zu.

**Nachtrag (#1468): Töpfe der eigenen Seite.** Nach Geräten bekommt jeder Topf seinen Teil nach Tagen und verteilt ihn nach
Gerätetagen. Geschnitten wurde dafür an jedem Tag, an dem irgendeine Einheit in die Abrechnung kam oder sie verließ, auch wenn es
nur ein Laden war. Wohnung a mit Gerät bis 30.06., Laden g ab 01.07. dabei und am 31.12. Wohnung: Der Topf ab 01.07. hatte beim Rest
einen einzigen Gerätetag, und g trug dessen ganze Hälfte des Jahres (365 €, 40 %: a 108,60 €, g 184,00 €). Jetzt schneidet
`deviceSide` nur, wo eine Einheit kommt oder geht **und** dadurch zur Seite gehört oder nicht mehr: a 217,80 €, g 74,60 €. Leer ist ein
Abschnitt, wenn keine seiner anwesenden Einheiten im Topf je ein Gerät hat, nicht schon ohne Gerät in dem Abschnitt selbst; sonst
hinge derselbe Sprung am Tag des Umbaus. Ein Stetigkeitstest prüft für alle Schlüssel, dass ein Umbau einen Tag später
jeden Betrag nur um die Größe eines Tages ändert.

**Nachtrag (#1591, ändert die Entscheidung aus #1422 und #1447): Der Betrag jeder Seite liegt gleichmäßig auf den Tagen, an denen es
eine Einheit dieser Art gibt.** Davon trägt der Vermieter die Tage ohne Träger. Bis dahin behielt der Vermieter nur Tage ÷ Tage des
Zeitraums, und die Tage, denen die Art durch den Umbau fehlt, fielen allein auf die Mieter. Tage ganz ohne Einheit in der Abrechnung zählen
weiter nach Tagen des Zeitraums, der übrige Betrag liegt auf den Tagen der Seite (`weighSide`, eine Stelle für alle vier Schlüssel, die
Abrechnung und die Besitzzeit). 1.200 €, 40 % vorweg, je 50 m², B bis 30.06. Laden, danach Wohnung außerhalb, L daneben:

| L | bisher L / Vermieter | jetzt L / Vermieter |
| --- | --- | --- |
| Laden bis 30.11., dann Wohnung | 729,49 / 301,81 | 432,60 / 598,70 |
| Laden bis 30.12., dann Wohnung | 679,60 / 360,99 | 324,50 / 716,09 |
| das ganze Jahr Laden | 0,00 / 1.200,00 (nach Personen 320,88 / 720,00, in 0.29.0 ebenfalls 0,00 / 1.200,00) | 320,88 / 720,00 |

Ebenso umgekehrt: L das ganze Jahr Wohnung, B bis 30.06. Wohnung, danach Laden außerhalb. In 0.29.0 zahlte niemand etwas, jetzt B
238,68, L 481,32 und der Vermieter 480,00 (nach Geräten B 178,52, L 541,48). Beide Fälle, die letzte Zeile und der umgekehrte, gehören
zur selben Regel: Liegt eine Seite an jedem ihrer Tage außerhalb, fehlt keine Angabe. Nach Fläche, Einheiten und Geräten galt das als
„keine Verteilbasis“, und die ganze Position blieb beim Vermieter. **Unverändert** ist der Betrag ohne Umbau und ohne Vorwegabzug, nach
Fläche, Einheiten und Personen auch ohne Tage ohne Träger (nach Geräten siehe unten). **Eine Einheit, die an keinem Tag zur Abrechnung
gehört, zählt nicht als Seite:** Ist B das ganze Jahr außerhalb und L bis 30.12. Laden, zahlt L die ganzen 1.200,00, wie bisher.

**Nach Geräten** teilen sich die Töpfe den Betrag nach ihren Tagen, und dabei zählen nur die, an denen es eine Einheit der Seite gibt,
oder an denen keine Einheit zur Abrechnung gehört. Bis dahin zählten alle, und ein Topf nach dem Umbau bekam mit einem einzigen
Wohnungstag den Teil seines ganzen Rests: B Wohnung bis 30.06., danach Laden außerhalb, L Laden ab 02.07. (je ein Gerät das ganze Jahr)
ergab B 178,52, L 1.018,87, Vermieter 2,61. Jetzt B 358,02, L 839,37, Vermieter 2,61 (720 auf 182 Wohnungstage, 181 zu zweit; 480 auf
184 Ladentage, L 183), mit L ab 01.07. B 360,00 und L 840,00. Für die übrigen Mieter kann der Anteil dadurch steigen, hier für B. Mit L
Laden ab 01.12. zahlt L 605,78, nach Fläche 547,82: Nach Geräten wiegt jeder Wohnungstag gleich, egal wie viele Wohnungen da sind, nach
Fläche zählen Quadratmeter mal Tage über den ganzen Zeitraum. Die Regel wirkt auch ohne einen Tag ohne Träger, sobald es mehrere Töpfe
und Tage ohne Wohnung gibt: B ab 01.02. dabei, beide am 01.07. Laden, bisher B 569,42 und L 630,58, jetzt 538,34 und 661,66 (720 auf 181
Wohnungstage, 31 davon L allein), wie nach Fläche. Der Rechenweg nennt bei mehreren Töpfen je Zeit deren Tage („für 181 von 334 Tagen“),
sonst ließe sich der Betrag nicht nachrechnen.

Ein Sprung bleibt aus der Schnittregel von #1468 (#1596): Geht eine Wohnung an demselben Tag aus der Abrechnung, an dem sie Laden wird, beginnt
ein neuer Topf; wird sie einen Tag vorher Laden, nicht (L immer Wohnung, B ab 01.07. außerhalb: B 178,52, mit Umbau am 30.06. 240,39).
Zwei Sprünge kommen aus fehlenden Angaben: Hat auf einer Seite niemand eine Fläche, Personen oder Geräte, wird die Position nicht
verteilt (Hinweis), mit einem Tag Umbau schon; und ein Laden ohne Fläche zählt nach Einheiten, bis ein zweiter mit Fläche dazukommt.

Geprüft mit einem unabhängigen Orakel nach Tagen in der Invariante „#1015“ (calc.test.ts, Startwert 1015): kein Mieter trägt
aus einer Gruppe, zu der seine Einheit an keinem seiner Tage gehört, und nach Fläche und Einheiten rechnet das Orakel jeden
Anteil selbst (Gewicht × Tage der Gruppe), je Gruppe auf einen Cent genau; der Generator setzt Umbauten an Monatsersten in
beide Richtungen.

### 3.2 Abzug des Betriebsstroms (Durchsicht M2)

Ein Abzug des Betriebsstroms (`operatingPower: 'deduction'`) aus einem Allgemeinstrom mit Vorwegabzug ging vorher nach
Fläche an alle, obwohl die Rechnung 30 % dem Gewerbe gab. Entscheidung: **Der Abzug folgt dem Vorwegabzug seiner
Stromrechnung im selben Verhältnis** (Vorwegbetrag durch Rechnungsbetrag): bei einem Prozentsatz derselbe Prozentsatz, bei
einem festen Betrag fester Betrag durch Rechnung (250,00 € von 1.000,00 € ergibt −50,00 € von −200,00 €); der Rest des
Abzugs nach dem Schlüssel. Das hält Regel G-K3 (der Abzug wie die Rechnung). Der Abzug selbst trägt keinen Vorwegabzug
(`allowsCommercialShare` lehnt ihn weiter ab), calc.ts leitet ihn aus der Rechnung ab. **`allocationOf` bleibt
unberührt**: Nähme es den Vorwegabzug auf, merkte „Schlüssel merken“ ihn am Abzug mit, und der Vergleich der Verteilung
(`heating.operating-power-key`) hielte die Rechnung mit und den Abzug ohne Vorwegabzug für verschieden.

### 3.3 Restcent je Gruppe (Durchsicht S1)

Mit einer Verteilung über den ganzen Betrag wanderte ein Restcent über die Grenze der Gruppen: 2,01 € mit 1,00 € fest auf
drei Läden und drei Wohnungen gleicher Fläche ergab für die Läden 0,99 €, gedruckt war 1,00 €. Jetzt wird jede Gruppe für
sich gerundet (`commercialSplit` in calc.ts), die Läden tragen genau 1,00 €.

### 3.4 Fester Betrag über Teile einer Rechnung (Durchsicht K1)

Die Teile einer aufgeteilten Rechnung liegen in verschiedenen Abrechnungen und sehen einander nicht; ein `largestRemainder`
über alle Teile ist deshalb in einer Abrechnung nicht zu rechnen. Entschieden: **fortlaufend gerundet** über den
Leistungszeitraum, der Teil von Tag a bis b trägt round(B × b / N) − round(B × (a − 1) / N). Das braucht nur die eigene
Spanne, weicht wie das Restcent-Verfahren höchstens um einen Cent ab, und die Teile ergeben zusammen genau B (zwei Hälften
von 1,01 € einzeln gerundet: 1,02 €). Fiele einem Teil nach Tagen mehr zu, als er kostet, wird auf seinen Betrag begrenzt
und die Warnung `commercial-share.capped` nennt beide Beträge, statt still zu kappen.

### 3.4a Vorwegabzug an einem Teil (Integrationsdurchsicht vor 0.26.0)

Befund: Der Vorwegabzug stand nur am bearbeiteten Teil. Straßenreinigung 1.200,00 € (01.07.2025 bis 30.06.2026), geteilt
in 604,93 € und 595,07 €, am Teil 2025 „fest 300 €“: Das Formular zeigte „300,00 € vorweg“, abgezogen wurden 151,23 €
(184/365), der Teil 2026 blieb ohne Abzug, der Laden trug 349,59 € statt 300,00 €, jede Wohnung 2026 24,79 € zu wenig, und
ein späterer Zeitraumwechsel führte die Teile still mit 300 € zusammen.

Entschieden:

- **Der Vorwegabzug gilt für die ganze Rechnung** (`whole` in SPLIT_FIELDS). Wird er an einem Teil gesetzt, geändert oder
  entfernt, schreibt der Server ihn in derselben Transaktion an alle Teile derselben Quelle
  (`syncSourceCommercialShare` in repository.ts, wie `syncSourceSpread`).
- **Nur eine ausdrückliche Änderung wandert** (Durchsicht des Zweigs, M1): Übertragen wird nur, wenn der Rumpf
  `commercialShare` nennt und der Wert vom gespeicherten abweicht. Eine Notiz oder ein anderes Feld am Teil berührt die
  übrigen nicht. Fällt die Angabe still weg, weil Schlüssel oder Kostenart des Teils keinen Vorwegabzug mehr zulassen, gilt
  das nur für diesen Teil; ebenso ein `commercialShare: null`, das das Formular an einem solchen Teil schickt.
- **Jeder Teil mit seinem eigenen Schlüssel** (M1): Ein übriger Teil, der nach Schlüssel oder Kostenart keinen
  Vorwegabzug tragen kann, wird übersprungen und bleibt ohne; ein Teil, der einen trägt, wird mit seinen Angaben geprüft,
  eine Ablehnung nennt seinen Zeitraum („auch für ihren Teil in der Abrechnung 2026“, K2).
- **Abgeschlossener Teil** (S1): Liegt ein Teil, dessen Vorwegabzug sich ändern würde, in einer abgeschlossenen
  Abrechnung, antwortet der Server 409 mit `commercialClosedPartText` (shared/commercialShare.ts: „Die Abrechnung 2025 ist
  abgeschlossen und bleibt, wie sie verschickt wurde; …“) und schreibt nichts; ein stilles Durchgreifen in einen
  eingefrorenen Zeitraum wäre eine Abweichung zum zugestellten Stand. `syncSourceSpread` kannte keine solche Regel, deshalb
  eine eigene. **Auch der bearbeitete Teil selbst** (zweite Durchsicht, S1): Liegt er in einer abgeschlossenen
  Abrechnung, lehnt der Server jede Änderung des Vorwegabzugs mit demselben Satz ab; sonst wanderte der neue Wert über den
  eingefrorenen Teil in die offenen. Eine Position ohne Quelle bleibt, wie sie war. Das Formular fragt beim Öffnen eines
  Teils `GET /api/costItems/:id/commercial-closed` (404 für eine unbekannte Position, Objekt geprüft wie die
  Nachbarrouten): die abgeschlossenen Teile der Quelle samt dem bearbeiteten (`own`), je mit Vorwegabzug und ob er einen
  tragen kann. Server und Warnung (`commercialClosedNotice`) entscheiden mit derselben Funktion, welche Teile sich ändern
  (`commercialChangingParts`, shared/commercialShare.ts; dritte Durchsicht, S1): Gleicht die Eingabe dem gespeicherten
  Wert des bearbeiteten Teils, ändert sich nichts, und der Server speichert, auch wenn ein abgeschlossener Teil, der einen
  tragen könnte, einen anderen Wert hat (er bleibt, wie er war). Sonst steht die Warnung nur, wenn sich an einem
  abgeschlossenen Teil etwas ändern würde; trägt er schon den eingegebenen Wert, gibt es keine (zweite Durchsicht, Kann). Scheitert die Frage, fehlt nur die Warnung; die 409 steht beim Speichern im Fuß des Fensters.
- **Geprüft wird nur eine Änderung** (S2): Server und Formular messen die Grenze nur, wenn sich die Angabe ändert. Nach dem
  Löschen eines Teils ist die Summe der Teile kleiner als ein gespeicherter fester Betrag; jedes Speichern des Teils wäre
  sonst gesperrt.
- **Rücksprung**: Das Setzen an allen Teilen ist eine Gruppe im Verlauf und wird als ein Schritt zurückgenommen.
- **Vorschau am Teil**: Sie rechnet mit dem Tagesanteil wie die Abrechnung (`commercialDeduction`) und nennt beide
  Beträge: „151,23 € dieses Teils, 300,00 € der ganzen Rechnung vorweg auf die Gewerbeeinheiten, 453,70 € dieses Teils
  verteilt der Schlüssel unter den übrigen Einheiten.“ Ein Prozentsatz gilt je Teil, dort bleibt die Vorschau wie bisher.
  **Ein Teil ohne Vorwegabzug** (zweite Durchsicht, S2): Kann ein anderer Teil ihn nach Schlüssel oder Kostenart nicht
  tragen, bleibt er dort ohne, und abgezogen wird weniger als der feste Betrag. Die Vorschau nennt dann statt der ganzen
  Rechnung die Summe über die Teile, die ihn tragen („zusammen 151,23 € über die Teile, die ihn tragen,“), und sagt, welcher
  Teil keinen trägt („Der Teil 2026 (Schlüssel „Direktzuordnung“) trägt keinen Vorwegabzug.“). Die Teile mit Zeitraum und
  Schlüssel liefert `commercialSourceOf` aus den Positionen des Objekts (die Seite lädt alle Zeiträume). Die Abrechnung
  hat dafür keinen eigenen Hinweis: Der Teil ohne Vorwegabzug rechnet wie jede Position ohne. **Gezählt nach dem
  gespeicherten Wert** (dritte Durchsicht, K1): Ohne Änderung am Teil zählen nur übrige Teile, die den Abzug tragen und
  denselben Wert gespeichert haben; ein abweichender steht mit „Der Teil 2025 hat keinen Vorwegabzug.“ (bzw. „einen
  anderen“) da. Bei einer Änderung gleicht der Server alle tragenden Teile an, dann zählen sie alle. **Gekappte Beträge**
  (K2): Die Summe ist immer die Summe der Beträge nach der Kappung je Teil, auch wenn alle Teile tragen („595,89 € der
  ganzen Rechnung“ statt des festen Betrags 1.000,00 €). Ohne Angaben zu den übrigen Teilen bleibt der feste Betrag.
- **Grenze am Teil**: Ein fester Betrag ist höchstens der Betrag der ganzen Rechnung, die Summe aller Teile der Quelle
  (`wholeCents` in `commercialShareProblem`), am Server und im Formular gleich („höher als der Betrag der ganzen
  Rechnung“). `cost_sources` hält keinen ursprünglichen Betrag, die Grenze ist also die Summe der vorhandenen Teile;
  vorher lehnte das Formular einen Betrag über dem Teil ab, den der Server annahm.
- **Kappung in der Vorschau** (K1): Fiele dem Teil nach Tagen mehr zu, als er kostet, nennt die Vorschau beide Beträge
  („nach Tagen 504,11 €, begrenzt auf den Betrag des Teils …“), wie die Warnung `commercial-share.capped`.
- **Drei Teile**: Ein fester Betrag über drei Teile ergibt zusammen genau den Betrag (1.000,01 € mit 333,33 €: genau
  333,33 €), ein Prozentsatz gilt je Teil.
- **Keine Datenbereinigung**: 0.25.0 kannte keinen Vorwegabzug (Tabelle `cost_item_commercial_share` erst mit Schritt
  0147, #1015 unveröffentlicht); Bestände mit verschiedenen Teilen gibt es also nur aus Entwicklungsständen.

Tests: api-vorwegabzug.test.ts („Vorwegabzug an einem Teil …“), client commercialShareForm.test.ts.

### 3.5 Steuer

Zeilen des Vermieters wie bisher je Position; der Eigenanteil stammt aus der Verteilung. Umsatzsteuer der Position
verteilt sich wie der Betrag (`distributeWithinShares`).

## 4. Übernahme und Aufteilen

„Aus dem Vorjahr übernehmen“ nimmt einen Prozentsatz mit, einen festen Betrag nicht (ein Betrag wird nie übernommen).
Wechselt der Schlüssel oder die Kostenart auf etwas, das keinen Vorwegabzug kennt, fällt er beim Speichern weg, es sei
denn, der Rumpf nennt ihn ausdrücklich (dann 400 mit Satz).

## 5. Bekannte Grenzen

- Die Überschneidung zweier Mietverhältnisse (Hinweis) wird bei einem Vorwegabzug mit dem Rest gemessen.
- Umbau im Zeitraum zusammen mit einem Wechsel zwischen drinnen und außerhalb: siehe 3.1.
- Der Betrag für Gewerbe ist brutto wie die Rechnung, also einschließlich Umsatzsteuer, wenn die Rechnung sie enthält
  (Durchsicht S3; Hinweis am Feld und im Lexikon).
