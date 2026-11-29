# Gewerbe und Umsatzsteuer: Stellplatz, Garage, Gewerbe mit Option, E-Rechnung (#316, #697)

Stand: Entwurf vom 29.11.2026, dritte Fassung nach drei unabhängigen Gegenprüfungen (zuletzt Abschnitt 14) (Recht/Steuer, Modell/Bedienung) und
nach den Vorgaben des Auftraggebers: **„wenn wir das integrieren, dann auch vollständig an allen Stellen“**, Gewerbe und
Umsatzsteuer als **eigenes Release nach dem nächsten**, die **E-Rechnung im selben Vorhaben**. Kein Code. Grundlage: Issues
#316 (mit Nachtrag aus #769), #697, #323, #220, #698, #91, #773; der Code auf `main` bei 172d69da, dazu die Zweige
`feat/uebersicht-je-mieter` (shared/tenantOverview.ts) und `fix/heizkosten-anzeige-und-rueckbau` (shared/settlementTotals.ts,
`Settlement.undistributed`); Rechtsquellen wie in Abschnitt 2, abgerufen am 29.11.2026. Formvorlage:
`2026-11-12-kontoauszug-design.md`. Was sich gegenüber der ersten Fassung geändert hat, steht in Abschnitt 13, gegenüber der zweiten in Abschnitt 14.

Lesehilfe: **Belegt** heißt, die Aussage steht so in der genannten Quelle. **Auslegung** heißt, Mietfuchs leitet sie aus
belegten Sätzen ab und sagt das im Rechenweg oder im Lexikon. **Offen** heißt, keine Quelle entscheidet es; der Entwurf sagt,
was Mietfuchs dann tut.

## 1. Ziel und Abgrenzung

### Ziel

Ein privater Vermieter, der eine Garage oder einen Stellplatz an jemanden ohne Wohnung bei ihm vermietet, ein Ladenlokal,
eine Praxis oder ein Büro im Haus hat, mit oder ohne Option nach § 9 UStG, kann mit dem Release „Gewerbe und
Umsatzsteuer“ **jede Stelle von Mietfuchs, an der Geld steht, richtig benutzen** (Abschnitt 7):

1. die Art jeder Einheit angeben (Wohnung, Gewerbe, Stellplatz/Garage, Lager), mit passenden Texten und Fristen und mit
   Vorwegabzug für Gewerbe, das höhere Kosten verursacht (#697),
2. am Vertrag sagen, ob Umsatzsteuer anfällt, und einmal, ob er Voranmeldungen abgibt; als Kleinunternehmer ohne
   Umsatzsteuer, aber mit dem richtigen Hinweis,
3. Mietkonto, Kontoauszug, Zahlungs-QR-Code, „Monate als bezahlt erfassen“ und Kaution mit Soll brutto und „davon
   Umsatzsteuer“ führen, auch wenn Miete und Steuer getrennt eingehen (#769: 50,00 € und 9,50 €),
4. die Betriebskostenabrechnung netto umlegen, die Umsatzsteuer ausweisen, die Vorauszahlungen mit ihrer Steuer absetzen,
   mit allen Angaben einer Rechnung, und **an Unternehmer als E-Rechnung** (EN 16931, Syntax CII) erzeugen,
5. die Dauerrechnung (Mietvertrag) ausstellen bzw. bei einer Änderung neu ausstellen,
6. die Anlage V mit den Zeilen 26, 27, 28, 79 und 84 und eine Übersicht „Zahlen für Ihre Umsatzsteuer“ bekommen.

**Wer keine Umsatzsteuer hat, merkt nichts.** Die Voreinstellungen (Art „Wohnung“, Umsatzsteuer „keine“) ergeben das
heutige Verhalten. Neu sieht er die Frage nach der Art einer Einheit (vorbelegt „Wohnung“); nur wer eine Einheit selbst
auf „Stellplatz oder Garage“ stellt, wird gefragt, ob der Mieter eine Wohnung bei ihm hat, und nur wer „Gewerbe“ wählt, ob
Umsatzsteuer vereinbart ist (Voreinstellung „Nein“). Die Frage nach der Absicht im Leerstand erscheint erst nach einem
Mietverhältnis mit Umsatzsteuer. Golden-Tests (settlement-golden, tax-golden, tax-received-golden,
period-golden, heating-golden, heating-period-golden, db-golden) bleiben centgenau grün; Abschnitt 7 weist das je Stelle nach.

### Ausdrücklich nicht

- **Keine Umsatzsteuer-Voranmeldung, keine Jahreserklärung, keine Übermittlung an ELSTER**, keine Buchführung, kein
  Kontenrahmen. Mietfuchs liefert Zahlen aus seinem Bestand und sagt, was fehlt.
- **Keine Verwaltung für Dritte** (§ 34c GewO, #91).
- Keine Berichtigung nach § 15a UStG (nur Hinweis mit Anlass); keine Vorsteuer aus Anschaffung oder Herstellung des Gebäudes
  (Hinweis: nicht über die Abschreibung, § 9b EStG).
- Kein Mieterstrom, keine eigene Lieferung von Heizgas oder Heizöl durch den Vermieter (eigenständige Lieferungen, BFH XI R
  8/21; UStAE 4.12.1 Abs. 5 Satz 5), keine kurzfristige Beherbergung, keine Betriebsvorrichtungen.
- **Keine Steuerschuld nach § 13b UStG**: Bezieht der Vermieter etwa eine Werklieferung eines im Ausland ansässigen
  Handwerkers, schuldet er als Unternehmer die Steuer (§ 13b Abs. 2 Nr. 1, Abs. 5 Satz 1; auch bei Kleinunternehmern und
  bei nur steuerfreier Vermietung, weil auch sie Unternehmer sind). Mietfuchs rechnet das nicht; das Lexikon nennt es, und
  eine Kostenposition mit dem Vermerk „Steuerschuldnerschaft des Leistungsempfängers“ (KI oder E-Rechnung, Kategorie AE)
  bekommt einen Hinweis.
- Umsätze außerhalb der Vermietung (Photovoltaik, Nebentätigkeit) nur als eine Zahl je Jahr für die Kleinunternehmergrenze.
- Nutzungsentschädigung nach § 546a BGB nach Vertragsende: Mietfuchs führt sie wie Miete (so steht sie im Mietkonto); ob sie
  umsatzsteuerlich Entgelt ist, ist **offen** (UStAE 1.3 behandelt es nur für Leasing); das Lexikon sagt es.
- Mahngebühren und Verzugszinsen sind nicht steuerbar (echter Schadensersatz, UStAE 1.3 Abs. 1 und 6); Mietfuchs rechnet
  keine Mahngebühren, und wo es einen Rückstand oder Zinsen nennt, steht keine Umsatzsteuer darauf.

### Verhältnis zu anderen Issues

- **#697 Gewerbe** ist Teil dieses Vorhabens, nicht seine Voraussetzung von außen: Art der Einheit (Schritt 1) und
  Vorwegabzug (Schritt 2). Begründung, warum der Vorwegabzug unter „vollständig“ fällt: Ein Gewerbe mit Option steht
  praktisch immer in einem gemischt genutzten Haus; verursacht es höhere Kosten (Müll, Wasser, Versicherungszuschlag), ist
  die Abrechnung der Wohnungsmieter ohne Vorwegabzug angreifbar. Ein Release „Gewerbe“, das das nicht kann, wäre an genau
  dieser Stelle unvollständig. Wann ein Vorwegabzug geboten ist, wird in Schritt 2 an der Rechtsprechung des VIII. Senats im
  Volltext belegt (#697 nennt bewusst keine Entscheidung; dieser Entwurf auch nicht). Die Rechenweise des Entwurfs (Rest nach
  dem Schlüssel über **alle** Einheiten, Fall C2) ist die der Gegenprüfung und mit derselben Belegpflicht versehen.
- **#220 Zahlungsdatum**: Die Vorsteuer hängt an Leistung und Rechnung (§ 15 Abs. 1 Satz 1 Nr. 1 UStG), ab Rechnungen nach
  dem 31.12.2027 bei Leistungen eines Ist-Versteuerers an der Zahlung (§ 15 Abs. 1 Satz 1 Nr. 1 Satz 2 n. F., JStG 2024
  Art. 27). Die Kostenposition hat **kein Rechnungsdatum** (nur Leistungszeitraum, „Bezahlt am“, Steuerjahr); Schritt 4
  ergänzt es als freiwillige Angabe (vorbelegt aus E-Rechnung und KI). #220 bleibt sonst unberührt.
- **#698 § 35a EStG**: Für Gewerbe druckt Mietfuchs keine Bescheinigung (Schritt 1).
- **#141 Schlüssel merken**: Die enthaltene Umsatzsteuer wird aus dem Vorjahr nicht übernommen (wie Betrag und Lohnanteil).
- **#773 Ergebnis je Mieter**: bekommt die Spalten für Umsatzsteuer (Abschnitt 5.5), solange die Kopfzeile noch nicht
  veröffentlicht ist.
- **#312, #323** sind erledigt; das Lexikon `garageVat` wird ersetzt.

## 2. Rechtslage

Fundstellen, alle abgerufen am 29.11.2026:

- [UStG] https://www.gesetze-im-internet.de/ustg_1980/ (`__2.html`, `__4.html`, `__9.html`, `__10.html`, `__12.html`,
  `__13.html`, `__13b.html`, `__14.html`, `__14c.html`, `__15.html`, `__15a.html`, `__17.html`, `__18.html`, `__19.html`,
  `__20.html`, `__27.html`). § 27 Abs. 38 und § 13b Abs. 2, 5 wörtlich gelesen.
- [UStDV] https://www.gesetze-im-internet.de/ustdv_1980/ (`__31.html`, `__33.html`, `__34a.html`, `__44.html`, `__46.html`).
- [EStG] https://www.gesetze-im-internet.de/estg/__9b.html, `__11.html`.
- [UStAE] konsolidierte Fassung, Stand 13.11.2026,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf
  (darin gelesen: 1.3, 2.1, 3.10, 4.12.1, 4.12.2, 9.1, 9.2, 10.1, 14.5 Abs. 10 bis 17, 14.7a, 15.12, 15.17, 15a.2, 19.1 bis
  19.3); 13.1, 13.4, 13.5, 14.1, 14.8, 17.1 in der Fassung 31.12.2025 (vor der Umsetzung an der Fassung 13.11.2026 gegenlesen).
- [BMF-E25] BMF-Schreiben vom 15.10.2025, III C 2 - S 7287-a/00019/007/243, BStBl I S. 1806,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf
- [BMF-E26] BMF-Schreiben vom 15.10.2026, III C 5 - S 7287-a/00019/021/017,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html
  (gelesen in einer textgleichen Kopie eines Spitzenverbands).
- [BMF-FAQ] https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html (Stand 29.10.2026).
- [BMF-2020] BMF-Schreiben vom 30.06.2020, III C 2 - S 7030/20/10009 :004, BStBl I S. 584 (Kopie; Link des BMF lieferte 404).
- [BMF-BG] BMF-Schreiben vom 09.04.2026, III C 2 - S 7104/00030/006/041, BStBl I S. 640 (Bruchteilsgemeinschaft; eingearbeitet
  in UStAE 2.1 Abs. 2a).
- [BGH-29/24] BGH, Urteil vom 15.01.2025, XII ZR 29/24; [BGH-6/20] BGH, Urteil vom 30.09.2020, XII ZR 6/20 (Wiedergaben gelesen).
- [BFH] V R 15/21 vom 07.12.2023, XI R 8/21 vom 17.07.2024 (Volltext); V R 41/19 vom 10.12.2020, XI R 31/09 vom 10.08.2016,
  V R 37/14 vom 11.11.2015, V R 7/23 (Beschluss vom 17.08.2023), XI B 33/12 (Beschluss vom 10.01.2013) nur in Wiedergaben.
- [EuGH] C-42/14, C-173/88, C-332/14 **nicht im Original gelesen** (EuGH-Seite und EUR-Lex lieferten keinen Text).
- [EStH] H 9b und H 11 EStH 2024, https://esth.bundesfinanzministerium.de/esth/2024/
- [AnlV25] Vordruck Anlage V 2025 („2025AnlV101 - September 2025 -“),
  https://www.finanzamt.nrw.de/dokumente/anlage-v-einkuenfte-aus-vermietungverpachtung-bebauter-grundstuecke-2025; Anleitung
  2024 in privater Kopie (wie client/src/anlageV.ts).
- [JStG24] Jahressteuergesetz 2024 vom 02.12.2024, BGBl. 2024 I Nr. 387, Art. 25 und 27 (Wiedergabe).

### 2.1 Befreiung und ihre Ausnahmen

- Steuerfrei ist „die Vermietung und die Verpachtung von Grundstücken“ (§ 4 Nr. 12 Satz 1 Buchst. a), für Wohnungen **und**
  Gewerberäume. „Nicht befreit sind … die Vermietung von Plätzen für das Abstellen von Fahrzeugen“ (Satz 2), dazu kurzfristige
  Beherbergung, Campingplätze, Betriebsvorrichtungen (zu diesen als Nebenleistung BFH V R 7/23 und BMF vom 19.10.2026, UStAE
  4.12.10; für Mietfuchs ohne Folge).
- Satz 19 % (§ 12 Abs. 1); der gesondert vereinbarte Stellplatz ist nie ermäßigt (UStAE 12.16 Abs. 5). Register:
  `ustg.standard-rate` mit 16 % vom 01.07. bis 31.12.2020.
- **Stellplatz als Nebenleistung**: steuerfrei, wenn derselbe Mieter beim selben Vermieter auch die Wohnung mietet, auch mit
  getrenntem und später geschlossenem Vertrag, und der Platz „Teil eines einheitlichen Gebäudekomplexes ist oder sich in
  unmittelbarer Nähe des Grundstücks befindet (z. B. Reihenhauszeile mit zentralem Garagengrundstück)“ (UStAE 4.12.2 Abs. 3
  Sätze 4 bis 9); Vorder- und Hinterhaus können ein Komplex sein (BFH V R 41/19 Rz. 20, Wiedergabe). Mietet der Sohn, ist es
  eine eigenständige steuerpflichtige Leistung (Beispiel 3). Ein zeitlicher Zusammenhang wird nicht verlangt.
- **Folge für #769**: Ein Stellplatz in einem anderen Objekt ist nur dann steuerpflichtig, wenn er **nicht in unmittelbarer
  Nähe** liegt. Die Entfernung nennt keine Quelle (**offen**). Mietfuchs fragt deshalb nach (Abschnitt 4) und entscheidet nicht
  aus den Objekten.

### 2.2 Option (§ 9 UStG) und Nebenkosten

- Option nur bei Umsatz „an einen anderen Unternehmer für dessen Unternehmen“ (Abs. 1) und, bei Grundstücken, nur soweit der
  Mieter es „ausschließlich für Umsätze verwendet oder zu verwenden beabsichtigt, die den Vorsteuerabzug nicht ausschließen.
  Der Unternehmer hat die Voraussetzungen nachzuweisen.“ (Abs. 2). Bagatelle 5 % (UStAE 9.2 Abs. 3); keine Option an Bank,
  Arzt, Gemeinde (9.2 Beispiel 4) und an einen Kleinunternehmer (9.2 Abs. 2 Satz 3); Nachweis formfrei, „im Einzelfall …
  zumindest eine jährliche Bestätigung“ (9.2 Abs. 4).
- Altbauten ohne § 9 Abs. 2 (§ 27 Abs. 2: anderes Unternehmensgebäude vor dem 01.01.1998 fertig und Baubeginn vor dem
  11.11.1993).
- Jeder selbständig nutzbare Teil gesondert (9.2 Abs. 1); Teiloption nur „nach räumlichen Gesichtspunkten (nicht dagegen eine
  bloße quotale Aufteilung)“ (9.1 Abs. 6).
- Formfrei, rücknehmbar bis zur Bestandskraft (9.1 Abs. 3 mit BFH V R 6/12, V R 7/12); nach Rücknahme Steuer nur mit
  berichtigten Rechnungen weg (9.1 Abs. 4). Keine gesetzliche Mindestbindung; praktisch § 15a (zehn Jahre, § 15a Abs. 1 Satz 2;
  § 44 UStDV).
- **Kleinunternehmer können nicht optieren** (§ 19 Abs. 1 Satz 2; UStAE 9.1 Abs. 2).
- **Fallen die Voraussetzungen beim Mieter im Lauf des Jahres weg** (er wird Arztpraxis, Kleinunternehmer, nutzt teils
  vorsteuerschädlich über 5 %), ist die Option ab dann unzulässig; ausgewiesene Steuer wird nach § 14c Abs. 1 geschuldet
  (2.3), Vorsteuer kann nach § 15a zu berichtigen sein. Mietfuchs fragt die Bestätigung je Jahr ab und nennt den Fall.
- **Nebenkosten teilen das Schicksal der Miete**: UStAE 3.10 Abs. 5 und 4.12.1 Abs. 5 Satz 3 (Wärme, Wasser, Reinigung,
  Treppenlicht, Strom, Internet und TV als Nebenleistungen; Heizgas und Heizöl als Lieferung des Vermieters nicht, Satz 5).
  Die Rechtsprechung lässt bei Wahl des Anbieters oder Einzelzählern getrennte Leistungen zu (EuGH C-42/14, Zählerkriterium
  laut Wiedergabe in Rn. 45; BFH V R 37/14 vom 11.11.2015 Rz. 19; BFH XI R 8/21 für Mieterstrom; für Wärme offengelassen in
  V R 15/21). Der UStAE vom 13.11.2026 übernimmt das nicht. **Mietfuchs folgt dem UStAE**; das Lexikon nennt die Abweichung.

### 2.3 Betriebskostenabrechnung mit Umsatzsteuer

- **Bemessung**: alles, was der Mieter aufwendet (§ 10 Abs. 1 Satz 2), auch eingeforderte Nebenkosten (UStAE 10.1 Abs. 3
  Satz 2); Betriebskosten sind „Bestandteil des steuerbaren Entgelts“, keine durchlaufenden Posten ([BGH-29/24] Rn. 13). Die
  Steuer fällt auf **alle** Umlagen: „Die Steuerpflicht entfällt mithin nicht anteilig insoweit, als einzelne Nebenkosten nicht
  mit Vorsteuern vorbelastet sind.“ ([BGH-6/20] Rn. 14).
- **Netto umlegen**: Der optierende Vermieter hat für vorsteuerbelastete Positionen „lediglich den Nettobetrag“ aufgewendet, er
  legt netto um und schlägt die Steuer auf die Summe ([BGH-29/24] Rn. 19). Brutto umlegen und Steuer daraufrechnen ist der
  verbotene Weg. **Eigentumswohnung**: anders bei der Vermietung von Sondereigentum mit Kosten aus der Jahresabrechnung (Rn.
  20 leitet dazu über); nur die Bruttobeträge sind einzustellen, weil die Gemeinschaft ohne Option nach § 4 Nr. 13 steuerfrei
  leistet ([BGH-29/24], **ohne Randnummer**: Die beiden Gegenprüfungen nennen Rn. 22 bzw. Rn. 31, der Volltext war nicht zu
  bekommen; vor Schritt 6 im Original zu setzen).
- **Nur wenn vereinbart**: Die Übernahme der Steuer durch den Mieter muss vereinbart sein und greift nur, wenn der
  **Vermieter** tatsächlich umsatzsteuerpflichtig ist ([BGH-29/24] Rn. 12; dass „er“ dort der Vermieter ist, sagt die
  Wiedergabe, im Original zu prüfen); bei „Grundmiete zzgl.
  USt“ ergab ergänzende Auslegung die Steuer auch auf Nebenkosten ([BGH-6/20] Rn. 9). Ohne Vereinbarung ist der Betrag „in
  Entgelt und darauf entfallende Umsatzsteuer aufzuteilen“ (UStAE 10.1 Abs. 3 Satz 4).
- **Entstehung**: Soll mit Ablauf des Voranmeldungszeitraums der Leistung, auch für Teilleistungen (§ 13 Abs. 1 Nr. 1 Buchst.
  a Sätze 1, 2; Monatsmiete als Teilleistung UStAE 13.4 Beispiel 1); vorab vereinnahmte Vorauszahlungen mit Vereinnahmung
  (Satz 4; UStAE 13.5 Abs. 1). Ist auf Antrag bis 800.000 € Vorjahresumsatz (§ 20 Satz 1 Nr. 1).
- **Satz und Zeitpunkt der Nebenkosten**: Der Satz richtet sich „nach dem Zeitpunkt der Ausführung der jeweiligen
  Hauptleistung (z. B. monatlicher Zins … mit monatlichem Abschlag für die Nebenleistungen und jährlicher Abrechnung der
  Nebenleistungen)“ ([BMF-2020] Rz. 24). **Folge für Mietfuchs**: Die Nebenkosten eines Zeitraums werden den **Monaten** der
  Miete zugeordnet; wechseln Satz oder Steuerpflicht, wird **nach Monaten** geteilt (ein angebrochener Monat des
  Mietverhältnisses mit seinem Anteil nach Kalendertagen, `monthShare`, wie überall in Mietfuchs). Das ist eine Auslegung von
  Rz. 24 (die Rz. regelt den Satzwechsel, nicht den Beginn einer Option); sie steht so im Rechenweg.
- **Abrechnungsspitze** (§ 17 Abs. 1; UStAE 17.1 Abs. 2): Ein **Guthaben** mindert Entgelt und Steuer erst mit der
  tatsächlichen Rückzahlung oder Verrechnung; Mietfuchs ordnet seine Steuer dem Datum der Auszahlung bzw. Verrechnung zu
  (Fall C: −19,00 € im März 2027). Eine **Nachzahlung** ist eine nachträgliche Erhöhung des Entgelts (17.1 Abs. 2 Satz 4);
  Mietfuchs nennt ihre Steuer mit dem Datum der Abrechnung und bei Ist-Versteuerung mit dem Datum der Zahlung und behauptet
  keinen Voranmeldungszeitraum, den keine Quelle trägt (**offen**).
- **Mietminderung** mindert Entgelt und Steuer (§ 17 Abs. 1). In Mietfuchs ist eine Minderung eine geringere Zahlung oder
  eine geänderte Staffel; auf das Gezahlte entfällt anteilig Steuer (5.4), eine Minderung der Staffel mindert das Soll samt
  Steuer.
- **Die Abrechnung als Rechnung**: jedes Dokument, mit dem abgerechnet wird (§ 14 Abs. 1 Satz 1; Einordnung als Auslegung;
  BFH XI B 33/12 betrifft laut Wiedergabe den Mietvertrag mit Zahlungsbelegen, nicht die Nebenkostenabrechnung, Volltext
  **offen**). Pflichtangaben § 14 Abs. 4 Satz 1 Nr. 1 bis 10, ab Rechnungen nach dem 31.12.2027 bei Ist-Versteuerung Nr. 6a
  „Versteuerung nach vereinnahmten Entgelten“ ([JStG24] Art. 27).
- **Rechnungsnummer**: „eine oder mehrere Zahlen- oder Buchstabenreihen“, „lückenlose Abfolge … nicht zwingend“ (UStAE 14.5
  Abs. 10); separate Nummernkreise etwa für „Bestandsobjekte“ zulässig, die Nummer muss einmalig und dem Kreis zuzuordnen sein
  (Abs. 11). Bei E-Rechnungen über Dauerschuldverhältnisse genügt eine einmalige Nummer aus dem Vertrag (Objekt-, Wohnungs-,
  Mieternummer, Abs. 12). Keine Nummer brauchen Kleinbetragsrechnung und Kleinunternehmer (Abs. 14).
- **Berichtigung** (UStAE 14.11 Abs. 1, im Original gelesen): durch ein Dokument, „das spezifisch und eindeutig auf die
  Rechnung bezogen ist“, regelmäßig mit der Nummer der ursprünglichen Rechnung; „eine neue Rechnungsnummer für dieses Dokument
  ist nicht erforderlich“ (Satz 5); es muss die Form der §§ 14, 14a erfüllen, bei einer E-Rechnung „ebenfalls in der für diese
  vorgeschriebenen Form (unter Verwendung des entsprechenden Rechnungstyps)“ (Satz 7). Eine bloße Änderung der Bemessungsgrundlage
  nach § 17 (Guthaben, Minderung) braucht keine Berichtigung (14.11 Abs. 4).
- **Vorauszahlungen absetzen** (§ 14 Abs. 5 Satz 2; UStAE 14.8 Abs. 7).
- **Dauerrechnung**: Vertrag mit den Angaben des § 14 Abs. 4 ist Rechnung (UStAE 14.1 Abs. 17); Zeitraum aus den
  Zahlungsbelegen (14.1 Abs. 18; 14.5 Abs. 17). Bei E-Rechnungspflicht genügt **einmalig** eine E-Rechnung für den ersten
  Teilleistungszeitraum mit dem Vertrag als eingebettetem Anhang oder klarer Kennzeichnung als Dauerrechnung (14.5 Abs. 17
  Satz 4); ändern sich Pflichtangaben, „(z. B. bei einer Mieterhöhung)“, ist eine neue E-Rechnung nötig (Satz 5; 14.1 Abs. 19).
- **Rechnungspflicht** binnen sechs Monaten außer bei steuerfreien Umsätzen nach § 4 Nr. 8 bis 29 (§ 14 Abs. 2 Satz 2); an
  Unternehmer als E-Rechnung (Nr. 1); an andere bei steuerpflichtigen Grundstücksleistungen (Nr. 3), darunter der Stellplatz
  (UStAE 14.2 Abs. 1 Satz 1 mit 3a.3 Abs. 4 Satz 4 Nr. 2), dann mit Hinweis auf die Aufbewahrungspflicht (Nr. 9; UStAE 14.5
  Abs. 23).
- **Kleinbetragsrechnung** bis 250 € brutto (§ 33 UStDV), immer als sonstige Rechnung zulässig.
- **Rundung** kaufmännisch, „nach Cent genau“ (UStAE 14.5 Abs. 20; [BMF-E26] Rn. 17); je Position oder je Rechnung ist nicht
  geregelt; Mietfuchs rundet einmal je Rechnung und Satz (Auslegung, § 14 Abs. 4 Nr. 8 „auf das Entgelt“).
- **§ 14c**: Weist der Vermieter für eine steuerfreie Vermietung (unwirksame oder fehlende Option, Stellplatz als Nebenleistung)
  Steuer aus, ist das ein **unrichtiger** Ausweis nach § 14c **Abs. 1** (UStAE 14c.1 Abs. 1 Satz 5 und Satz 7 Nr. 3); er wird
  nach § 17 berichtigt, ohne Zustimmung des Finanzamts. Der **Kleinunternehmer** weist **unberechtigt** aus (Abs. 2); Berichtigung
  nur auf Antrag mit Zustimmung des Finanzamts.
- **Kleinunternehmer-Rechnung** (§ 34a UStDV): Hinweis auf die Befreiung, etwa „Steuerbefreiung für Kleinunternehmer nach § 19
  UStG“ (UStAE 14.7a Abs. 1, umgangssprachlich zulässig).

### 2.4 E-Rechnung

- **Pflicht** zwischen inländischen Unternehmern (§ 14 Abs. 1 Sätze 3 und 6, Abs. 2 Satz 2 Nr. 1), nicht für steuerfreie Umsätze
  nach § 4 Nr. 8 bis 29, ausdrücklich auch bei Steuerpflicht durch Option ([BMF-E25]); nicht an Endverbraucher ([BMF-FAQ]
  Frage 4).
- **Übergang, doppelter Schlüssel aus Ausführung und Ausstellung** (§ 27 Abs. 38, wörtlich gelesen):
  - Nr. 1: sonstige Rechnung zulässig „bis zum 31. Dezember 2026 für einen nach dem 31. Dezember 2024 und vor dem 1. Januar 2027
    ausgeführten Umsatz“, ohne Umsatzgrenze;
  - Nr. 2: „bis zum 31. Dezember 2027 für einen nach dem 31. Dezember 2026 und vor dem 1. Januar 2028 ausgeführten Umsatz“, wenn
    der Gesamtumsatz des Vorjahres höchstens 800.000 € betrug;
  - Nr. 3: ebenso per EDI mit Zustimmung.
- **Folge, tragend für den Plan**: Die **Betriebskostenabrechnung 2026** an einen Mieter mit Option betrifft Umsätze von 2026;
  wird sie ab dem 01.01.2027 ausgestellt, greift Nr. 1 nicht mehr und Nr. 2 nicht, weil sie nur Umsätze ab 2027 erfasst: **Sie
  muss eine E-Rechnung sein.** Ausgenommen sind Kleinbetragsrechnungen bis 250 € brutto (§ 33 Satz 4 UStDV) und Rechnungen von
  Kleinunternehmern (§ 34a letzter Satz UStDV; [BMF-E25] Rn. 22). Für die **Dauerrechnung** eines Altvertrags gilt: ohne
  Änderung keine E-Rechnung nötig (14.1 Abs. 19 Satz 4); ändert sich etwas, darf ein Vermieter mit Vorjahresumsatz bis
  800.000 € für Umsätze 2027 noch eine sonstige Rechnung ausstellen (Nr. 2), für Umsätze ab 2028 nicht mehr.
- **Folge einer sonstigen statt der geschuldeten E-Rechnung**: keine ordnungsmäßige Rechnung, „so dass diese Rechnung dem Grunde
  nach nicht zum Vorsteuerabzug berechtigt“ (UStAE 15.2a Abs. 1 Sätze 3 und 4). Der Mieter kann den Vorsteuerabzug aber
  ausnahmsweise nachweisen; bei einer „inhaltlich richtigen und vollständigen sonstigen Rechnung“ werden die Voraussetzungen
  „regelmäßig erfüllt sein“ (15.2a Abs. 1a Sätze 12, 13), und die nachträglich ausgestellte E-Rechnung berichtigt mit Rückwirkung
  (15.2a Abs. 7 Sätze 2 bis 4). Genau gefasst: Die Pflicht zur E-Rechnung bleibt beim Vermieter; der Mieter verliert den Abzug
  nicht ohne Weiteres, trägt aber das Risiko des Nachweises. Mietfuchs erzeugt deshalb die E-Rechnung, wo sie geschuldet ist, und
  macht sie nicht zur Bedingung eines Abschlusses (6.3).
- **Druck neben der E-Rechnung**: Ein Bildteil ohne abweichende Angaben ist ein „inhaltlich identisches Mehrstück“ (UStAE 14c.1
  Abs. 4a, Abs. 4 Satz 6); Vorsteuer nur aus dem strukturierten Teil. Der Druck darf also beiliegen, wenn er dieselben Angaben
  trägt.
- **Endrechnung**: Bis 30.06.2030 wird nicht beanstandet, wenn die Absetzung der Teilentgelte im strukturierten Teil als Summe
  im Feld BT-113 („Paid amount“) steht und die Einzelheiten im Freitext BT-22 ([BMF-E26] Rn. 3), alternativ in einem
  eingebetteten Anhang (Rn. 4). Voraus- und Abschlagsrechnungen aus der Zeit vor der Pflicht müssen keine E-Rechnung sein (Rn. 2).
- **Formate**: EN 16931, XRechnung, ZUGFeRD ab 2.0.1 außer MINIMUM und BASIC-WL (UStAE 14.1 Abs. 14 Satz 4; [BMF-FAQ] Frage 7).
  Die Steuernummer oder USt-IdNr. muss im strukturierten Teil stehen (14.5 Abs. 9 Satz 6).

### 2.5 Kleinunternehmer (§ 19 UStG ab 01.01.2025)

- Steuerfrei, wenn der Gesamtumsatz im Vorjahr 25.000 € nicht überschritten hat und im laufenden Jahr 100.000 € nicht
  überschreitet (Abs. 1 Satz 1); schon der Umsatz, mit dem die Grenze überschritten wird, ist nicht mehr frei (UStAE 19.1 Abs. 2
  Satz 4). **Der Status wechselt also nicht nur zum Jahresbeginn**, sondern auch am Tag des überschreitenden Umsatzes.
- Gesamtumsatz nach vereinnahmten Entgelten ohne die nach § 4 Nr. 11 bis 29 steuerfreien Umsätze (Abs. 2 Satz 1 Nr. 1); der
  steuerpflichtige Stellplatz zählt, Photovoltaik-Einspeisung als Lieferung wohl auch (UStAE 2.5 Abs. 4; Auslegung).
- Verzicht (Abs. 3) unwiderruflich, ab Jahresbeginn, Bindung mindestens fünf Kalenderjahre (UStAE 19.3 Abs. 3), danach keine neue
  Frist (19.3 Abs. 4). Keine Option nach § 9 (Abs. 1 Satz 2). Rechnung nach § 34a UStDV, keine fortlaufende Nummer nötig.
- **Wer ist der Unternehmer?** Bruchteilsgemeinschaften können Unternehmer sein, wenn sie nach außen als solche auftreten
  (UStAE 2.1 Abs. 2a i. d. F. [BMF-BG]); Ehegatten mit **verschiedenen** Anteilen an mehreren Grundstücken bilden je
  Bruchteilsgemeinschaft gesonderte Unternehmer, mit gleichen Anteilen und gleichem Auftreten eines (Satz 5, 6). Mietfuchs
  bildet das ab: Ein Objekt ohne eigene Angabe gehört zum Vermieter aus den Einstellungen, ein Objekt mit eigener Angabe ist ein
  eigener Unternehmer (Abschnitt 5.2). Die frühere Rechtsprechung (BFH V R 65/17) ist damit für Mietfuchs ohne Folge.

### 2.6 Vorsteuer

- § 15 Abs. 1, 2, 4: abziehbar für Leistungen für das Unternehmen, nicht soweit für steuerfreie Umsätze verwendet; bei
  gemischter Verwendung sachgerecht schätzen, Umsatzschlüssel nur ohne präzisere Methode.
- UStAE 15.17: zuerst direkt zuordnen (Abs. 2 Satz 2), „gegenständliche Zuordnung oder nach Kostenzurechnungsgesichtspunkten“
  (Satz 6); für Erhaltung und Gebrauch nach dem Nutzungsbereich (Abs. 5 Satz 4, Abs. 8: Anstrich der vermieteten Räume voll,
  Fassade nach Schlüssel); für Anschaffung und Herstellung nach der Verwendung des ganzen Gebäudes, in der Regel nach dem
  objektbezogenen **Flächenschlüssel** (Abs. 7 Nr. 1, mit Regeln zur Fläche: Innenflächen, ohne Gemeinschaftsflächen, Balkon zur
  Hälfte).
- **Für Mietfuchs (Voreinstellung)**: Vorsteuer einer Position, die nur **eine** Einheit betrifft (direkt zugeordnet,
  Teilnehmer nur diese Einheit), gehört ganz zu ihr; **Gemeinkosten des Hauses nach dem Flächenschlüssel** der Einheiten mit
  steuerpflichtiger Verwendung, je Tag (Abs. 7). Je Tag und nicht je Monat, weil § 15 Abs. 4 nach der Verwendung im Zeitraum
  der Leistung aufteilt (die vorhandene Rechnung `taxUsage` zählt Tage); die Ausgangsseite folgt dagegen den monatlichen
  Teilleistungen ([BMF-2020] Rz. 24). Beide Regeln stehen in shared/vat.ts nebeneinander, mit Grund. Ob stattdessen der mietrechtliche Umlageanteil des Mieters mit Option als
  direkte Zuordnung gelten darf (Kostenzurechnung, Abs. 2 Satz 6), ist **offen**; die Übersicht zeigt den Unterschied beziffert,
  wo die Schlüssel abweichen (Fall C4).
- **Leerstand**: Vorsteuer aus Leistungen während eines Leerstands richtet sich nach der **Verwendungsabsicht** (UStAE 15.12
  Abs. 2 bis 2b); keine Änderung der Verhältnisse, wenn nach steuerpflichtiger Vermietung „auch künftig zum Vorsteuerabzug
  berechtigende Umsätze ausgeführt werden sollen“ (15a.2 Abs. 8 Sätze 1 und 2, mit BFH V R 58/00). Die Absicht „muss objektiv belegt
  und in gutem Glauben erklärt werden“ (15.12 Abs. 2a Satz 1). Deshalb braucht das Modell eine **Angabe an der Einheit** für
  Zeiten ohne Mietverhältnis: „Absicht: wieder mit Umsatzsteuer vermieten“ mit einer Notiz zum Beleg (Inserat, Makler,
  Mietvertragsentwurf) (5.2).
- § 15a nur als Hinweis (zehn Jahre bei Grundstücken; § 44 UStDV).

### 2.7 Einkommensteuer, Anlage V

- Vereinnahmte Umsatzsteuer und Erstattungen des Finanzamts sind Einnahmen im Jahr des Zuflusses, gezahlte Vorsteuer und an das
  Finanzamt gezahlte Steuer Werbungskosten im Jahr des Abflusses ([EStH] H 9b); Umsatzsteuer-Vorauszahlungen sind regelmäßig
  wiederkehrend, Zehn-Tage-Regel mit Fälligkeit und Zahlung in der kurzen Zeit (H 11; BFH X R 44/16); § 9b Abs. 1 EStG.
- Vordruck 2025 ([AnlV25]): Zeilen 13 bis 18 Mieten „ohne Umlagen / ohne Umsatzsteuer“; 20 bis 23 Umlagen; **26** (Kz. 07)
  Garagen, Werbeflächen, Grund und Boden; **27** (Kz. 09) „Vereinnahmte Umsatzsteuer“; **28** (Kz. 10) „Vom Finanzamt erstattete
  und ggf. verrechnete Umsatzsteuer“; **79** (Kz. 58) „Nur bei umsatzsteuerpflichtiger Vermietung: an das Finanzamt gezahlte und
  ggf. verrechnete Umsatzsteuer - durch direkte Zuordnung ermittelt“; **83** Summe der Werbungskosten; **84** (Kz. 59) „in den
  Werbungskosten laut Zeile 83 enthaltene abziehbare Vorsteuerbeträge“ (nachrichtlich; Werbungskosten also brutto).
- **Zeile 26 hängt an der Art der Einheit, nicht an der Umsatzsteuer**: Wer eine Garage ohne Umsatzsteuer vermietet, braucht
  sie trotzdem (Gegenprüfung M2). Wie eine Garage, die als Nebenleistung zur Wohnung desselben Mieters steuerfrei ist, einzutragen
  ist (Zeile 26 oder mit der Wohnung in 15), sagt der Vordruck nicht; Mietfuchs trägt jede Einheit der Art „Stellplatz/Garage“
  in Zeile 26 ein und nennt das im Lexikon (Auslegung nach dem Wortlaut der Zeile).
- **Zeile 79 bei mehreren Objekten eines Unternehmers**: Gezahlt wird je Unternehmer, die Anlage V ist je Objekt; „durch direkte
  Zuordnung ermittelt“. Mietfuchs teilt jede Zahlung an das bzw. Erstattung vom Finanzamt auf die Objekte des Unternehmers im
  Verhältnis ihrer Steuer laut Mietfuchs im Zeitraum, für den gezahlt wird (Auslegung), und zeigt die Teilung.
- Vordruck 2026: bis 29.11.2026 nicht amtlich abrufbar (**nicht belegt**); `anlageVLines(2026)` bleibt `null`, bis er gelesen ist.
- **Offen**: Rückgezahlte Steuer eines Guthabens als negative Zeile 27 im Jahr der Auszahlung (Mietfuchs, Auslegung) oder als
  Werbungskosten.

### 2.8 Voranmeldung

Vierteljahr, Monat bei Vorjahressteuer über 9.000 €, Befreiung möglich bis 2.000 €, Abgabe zum 10., Fristverlängerung ein
Monat (§ 18 Abs. 1, 2; § 46 UStDV); § 18 Abs. 2 Satz 6 gilt 2021 bis 2026, Verlängerung **offen**.

### 2.9 Tabelle: Regel, Quelle, Stand, wie sicher

| Regel | Quelle | Stand | Sicherheit |
| --- | --- | --- | --- |
| Wohnung und Gewerberaum steuerfrei, Stellplatz nicht, 19 % | § 4 Nr. 12, § 12 Abs. 1 UStG; UStAE 12.16 Abs. 5 | 29.11.2026 | Gesetz |
| Stellplatz desselben Mieters im Komplex oder in Nähe frei | UStAE 4.12.2 Abs. 3; BFH V R 41/19 | 13.11.2026 | Verwaltung, BFH (Wiedergabe) |
| „unmittelbare Nähe“ in Metern | | | offen |
| Option: Unternehmer, vorsteuerunschädlich, 5 %, jährliche Bestätigung | § 9 UStG; UStAE 9.2 Abs. 3, 4 | 13.11.2026 | Gesetz, Verwaltung |
| Teiloption räumlich | UStAE 9.1 Abs. 6 | 13.11.2026 | Verwaltung |
| Altbau ohne § 9 Abs. 2 | § 27 Abs. 2 UStG | 29.11.2026 | Gesetz |
| Kleinunternehmer: keine Option, Grenzen, Wechsel ab dem überschreitenden Umsatz | § 19 UStG; UStAE 19.1 Abs. 2 Satz 4 | 13.11.2026 | Gesetz, Verwaltung |
| Fünfjahresbindung des Verzichts | § 19 Abs. 3 UStG; UStAE 19.3 Abs. 3 | 13.11.2026 | Gesetz |
| Bruchteilsgemeinschaft als Unternehmer | UStAE 2.1 Abs. 2a (BMF 09.04.2026) | 09.04.2026 | Verwaltung |
| Nebenkosten folgen der Miete | UStAE 3.10 Abs. 5, 4.12.1 Abs. 5 | 13.11.2026 | Verwaltung (Rechtsprechung abweichend) |
| Steuer auf alle Umlagen | § 10 Abs. 1 UStG; BGH XII ZR 6/20 Rn. 14 | 2020 | BGH (Wiedergabe) |
| Netto umlegen; ETW brutto | BGH XII ZR 29/24 Rn. 19 (netto), ETW ohne Randnummer (Rn. 22 oder 31 strittig) | 15.01.2025 | BGH (Wiedergabe) |
| Berichtigung mit Bezug auf die Nummer, E-Rechnung als E-Rechnung | UStAE 14.11 Abs. 1 Sätze 4 bis 9 | 13.11.2026 | Verwaltung |
| Vorwegabzug nur bei ins Gewicht fallender Mehrbelastung, erkennbar in der Abrechnung | BGH VIII ZR 78/05, VIII ZR 251/05, VIII ZR 1/06, VIII ZR 79/16 | | BGH (nur über die Gegenprüfung, im Original zu lesen); Rest über alle Einheiten Auslegung |
| Steuer nur, wenn vereinbart, sonst herausrechnen | BGH XII ZR 29/24 Rn. 12; UStAE 10.1 Abs. 3 Satz 4 | 2025 | BGH, Verwaltung |
| Satz der Nebenkosten nach dem Monat der Miete | BMF 30.06.2020 Rz. 24 | 2020 | Verwaltung; für Optionswechsel Auslegung |
| Guthaben mindert mit Auszahlung | § 17 UStG; UStAE 17.1 Abs. 2 | 31.12.2025 | Gesetz, Verwaltung |
| Zeitraum der Nachzahlung | UStAE 17.1 Abs. 2 Satz 4 | | offen im Einzelnen |
| Abrechnung ist Rechnung | § 14 Abs. 1 UStG | | Auslegung |
| Nummer: einmalig, Lücken erlaubt, Kreise je Objekt | UStAE 14.5 Abs. 10, 11, 14 | 13.11.2026 | Verwaltung |
| kaufmännisch runden | UStAE 14.5 Abs. 20; BMF 15.10.2026 Rn. 17 | 15.10.2026 | Verwaltung; „je Rechnung“ Auslegung |
| § 14c Abs. 1 bei steuerfreier Vermietung mit Ausweis, Abs. 2 beim Kleinunternehmer | § 14c UStG; UStAE 14c.1 Abs. 1 Sätze 5, 7 Nr. 3 | 13.11.2026 | Gesetz, Verwaltung |
| E-Rechnung für Abrechnung 2026, ausgestellt ab 2027 | § 27 Abs. 38 Nr. 1, 2 UStG | 29.11.2026 | Gesetz (Wortlaut) |
| Sonstige statt E-Rechnung: dem Grunde nach kein Abzug, Nachweis bei richtiger Rechnung regelmäßig, Berichtigung rückwirkend | UStAE 15.2a Abs. 1 Sätze 3, 4, Abs. 1a Sätze 12, 13, Abs. 7 | 13.11.2026 | Verwaltung |
| Absicht im Leerstand objektiv belegt | UStAE 15.12 Abs. 2a | 13.11.2026 | Verwaltung |
| Druck als identisches Mehrstück | UStAE 14c.1 Abs. 4, 4a | 15.10.2025 | Verwaltung |
| Endrechnung: BT-113 und BT-22 bis 30.06.2030 | BMF 15.10.2026 Rn. 3, 4 | 15.10.2026 | Verwaltung |
| Dauerrechnung einmalig, neu bei Änderung | UStAE 14.5 Abs. 17 Sätze 4, 5; 14.1 Abs. 19 | 15.10.2025 | Verwaltung |
| Ist-Versteuerer: Angabe und Vorsteuer bei Zahlung ab 2028 | § 14 Abs. 4 Nr. 6a, § 15 Abs. 1 n. F. | 01.01.2028 | Gesetz (Wiedergabe) |
| § 13b auch für Vermieter als Empfänger | § 13b Abs. 2 Nr. 1, Abs. 5 UStG | 29.11.2026 | Gesetz |
| Mahngebühren, Verzugszinsen nicht steuerbar | UStAE 1.3 Abs. 1, 6 | 13.11.2026 | Verwaltung |
| Vorsteuer: Einzeleinheit direkt, Gemeinkosten nach Fläche | § 15 Abs. 4 UStG; UStAE 15.17 Abs. 2, 7, 8 | 13.11.2026 | Gesetz, Verwaltung |
| Umlageanteil als direkte Zuordnung | UStAE 15.17 Abs. 2 Satz 6 | | offen |
| Leerstand nach Verwendungsabsicht | UStAE 15.12 Abs. 2 bis 2b, 15a.2 Abs. 8 | 13.11.2026 | Verwaltung, BFH |
| USt in V+V nach Zu- und Abfluss | H 9b, H 11 EStH; § 9b EStG | 2024 | Verwaltung, Gesetz |
| Anlage V 2025 Zeilen 26 bis 28, 79, 83, 84 | Vordruck 2025AnlV101 | 09/2025 | amtlicher Vordruck |
| Anlage V 2026 | | | nicht belegt |
| Kaution, Nutzungsentschädigung | UStAE 1.3 (allgemein) | | offen |

### 2.10 Offene Rechtsfragen

1. Voranmeldungszeitraum der Steuer auf eine Nachzahlung (nur „nachträgliche Erhöhung“ belegt).
2. Umlageanteil als direkte Zuordnung der Vorsteuer.
3. Rückgezahlte Steuer in der Anlage V (Zeile 27 negativ oder Werbungskosten).
4. „Unmittelbare Nähe“ des Stellplatzes.
5. Wärme, Wasser, Strom als eigenständige Leistungen (EuGH C-42/14, BFH XI R 8/21) gegen die Verwaltung.
6. Kaution (Verrechnung als Entgelt, Einbehalt als Schadensersatz) und Nutzungsentschädigung nach § 546a BGB.
7. Zeile 26 für eine Garage als Nebenleistung zur Wohnung.
8. § 18 Abs. 2 Satz 6 ab 2027; JStG 2026 (Bundesrat 18.12.2026, laut Fachliteratur ohne Folge für diese Punkte).
9. Vor der Umsetzung im Original zu lesen: BGH XII ZR 29/24 und 6/20, EuGH C-42/14 und C-173/88, BFH XI B 33/12, UStAE 13.x,
   14.1, 14.8, 17.1 in der Fassung 13.11.2026, BMF 15.10.2024, BMF 04.11.2020, Anlage V 2026 mit Anleitung.

Keiner dieser Punkte hält einen Schritt auf; jeder hat eine Voreinstellung zur sicheren Seite und einen Satz im Lexikon.

### 2.11 Vorwegabzug (#697)

Nach der zweiten Gegenprüfung, **im Original vor Schritt 2 zu lesen**: BGH VIII ZR 78/05 (ein Vorwegabzug ist nicht geboten
ohne eine ins Gewicht fallende Mehrbelastung der Wohnraummieter), VIII ZR 251/05 vom 25.10.2006 (Darlegung und Beweis der
Mehrbelastung beim Mieter), VIII ZR 79/16 Rn. 21, VIII ZR 1/06 vom 14.02.2007 (der Vorwegabzug muss in der Abrechnung erkennbar
sein). Zur Rechenweise des Rests sagt der BGH nach diesen Wiedergaben nichts; Mietfuchs verteilt den Rest nach dem Schlüssel
der Position über **alle** Einheiten (Fall C2, **Auslegung**: Auch das Gewerbe nutzt den nicht mehrbelasteten Teil). Der
Vorwegabzug ist eine **Wahl des Vermieters** je Position, erklärt mit „nur nötig, wenn das Gewerbe deutlich höhere Kosten
verursacht“, und steht in der Abrechnung jedes Wohnungsmieters als eigene Zeile (Abschnitt 4).

## 3. Die Fälle mit Zahlen

Rechenweg wie in 6.1 festgelegt: brutto verteilen (Hare), enthaltene Steuer innerhalb der Anteile mitverteilen, Ausgangssteuer
einmal je Abrechnung und Satz, Steuer der Vorauszahlungen je Monat. Zu jedem Fall die **Geldfluss-Invariante** (I2 in 6.2):
*vom Mieter brutto − Kostenanteil brutto − (Ausgangssteuer − dem Mieter zugeordnete Vorsteuer) = 0*. Alle Zahlen sind mit
Bruch-Arithmetik unabhängig von calc.ts nachgerechnet und decken sich mit der Gegenprüfung; jeder Fall wird ein Golden-Test
(`server/test/vat-golden.test.ts`, Bestände in `server/testing/vatCases.ts`).

### Fall A: Stellplatz an Dritte, Vermieter Kleinunternehmer

Einheit „Stellplatz/Garage“, Mieterin ohne Wohnung beim Vermieter, 50,00 €/Monat. Antwort „keine Voranmeldungen“.
- Soll 50,00 €, keine Steuer; Gesamtumsatz für § 19 aus Mietfuchs 2026: 600,00 €.
- Druck (Abrechnung, Dauerrechnung, Zahlungsaufforderung): „Steuerbefreiung für Kleinunternehmer nach § 19 UStG“.
- Anlage V: Zeile 26 600,00 €; Zeile 27 0. E-Rechnung nie nötig.
- Invariante I2: entfällt; es gibt weder Kostenanteile noch Steuer (die Formel betrifft nur Mietverhältnisse mit Umsatzsteuer).

### Fall B: Stellplatz, Vermieter gibt Voranmeldungen ab (#769)

Vertrag „50,00 € zuzüglich Umsatzsteuer“.
- Soll 59,50 € (netto 50,00, Steuer 9,50); Jahr 600,00 / 114,00 / 714,00.
- Mietkonto März: Eingänge 03.03. 50,00 € und 20.03. 9,50 €; Tilgung brutto wie heute; Steuer im Gezahlten kumulativ (5.4): nach
  50,00 € round(50,00 × 9,50 / 59,50) = 7,98 €, nach 59,50 € genau 9,50 €.
- Kontoauszug: 50,00 € = Netto-Soll → Vorschlag „Miete“ (gelb), 9,50 € = Steuer des Monats → Vorschlag „Miete“ (gelb), 59,50 € =
  Brutto-Soll → grün wie heute (5.4, M11).
- Anlage V 2026: Zeile 26 600,00; Zeile 27 114,00. Zahlen für Ihre Umsatzsteuer: je Quartal 150,00 / 28,50.
- Rechnung: an eine Privatperson sonstige Rechnung (Dauerrechnung) mit Aufbewahrungshinweis; keine E-Rechnung.
- Variante B2 „Umsatzsteuer enthalten“ oder „weiß ich nicht“: 50,00 € brutto, Steuer round(50,00 × 19/119) = 7,98 €, netto 42,02 €;
  Hinweis `vat.not-agreed` mit 95,76 €/Jahr.

### Fall C: Laden mit Option im Mehrfamilienhaus

2026, Kalenderjahr: Laden 100 m² (Gewerbe, Option, zuzüglich Umsatzsteuer, bestätigt), W1 80 m², W2 70 m², ganzjährig.

| Position | brutto | darin USt | Schlüssel |
| --- | ---: | ---: | --- |
| Grundsteuer | 1.250,00 | 0,00 | Fläche |
| Gebäudeversicherung | 1.000,00 | 0,00 | Fläche |
| Hauswart | 2.380,00 | 380,00 | Fläche |
| Wasser | 535,00 | 35,00 (7 %) | Fläche |
| Müll (Gemeinde) | 600,00 | 0,00 | Einheiten |
| Wartung Fettabscheider | 238,00 | 38,00 | direkt Laden |
| **Summe** | **6.003,00** | **453,00** | |

**C1 ohne Vorwegabzug**: Laden 2.504,00 brutto (500,00 / 400,00 / 952,00 / 214,00 / 200,00 / 238,00), darin 204,00 (152,00 +
14,00 + 38,00) → **netto 2.300,00**, Steuer **437,00**, brutto 2.737,00. Vorauszahlungen 12 × (200,00 + 38,00) = 2.400,00 +
456,00. **Guthaben 119,00** = netto 100,00 + Steuer 19,00. W1 1.852,80 (Vorauszahlung 1.800,00 → Nachzahlung 52,80), W2 1.646,20
(1.680,00 → Guthaben 33,80). Summe 6.003,00. Invariante Laden: 2.737,00 − 2.504,00 − (437,00 − 204,00) = 0.

**C2 mit Vorwegabzug** (Rechenweise des Rests als Auslegung, 2.11): Versicherung 300,00 € Gewerbezuschlag vorab an den Laden, Rest 700,00 nach Fläche über **alle**
Einheiten: Laden 280,00, W1 224,00, W2 196,00. Laden 2.684,00 brutto, darin 204,00 → **netto 2.480,00**, Steuer **471,20**, brutto
2.951,20; **Nachzahlung 95,20** (netto 80,00, Steuer 15,20). W1 1.756,80 (**Guthaben 43,20**), W2 1.562,20 (**Guthaben 117,80**).
Summe 2.684,00 + 1.756,80 + 1.562,20 = 6.003,00. Invariante Laden: 2.951,20 − 2.684,00 − (471,20 − 204,00) = 0.

**C3 Restcent**: Allgemeinstrom 333,33 brutto, darin 53,22, nach Fläche: Anteile 133,33 / 106,67 / 93,33; Steuer darin rechnerisch
21,288 / 17,0304 / 14,9016 (der Golden-Test nimmt die Werte, die `distributeWithinShares` aus den ungerundeten Anteilen bildet;
die zweite Gegenprüfung maß dort 21,2879, das gerundete Ergebnis ist dasselbe) → 21,28 / 17,03 / 14,90, Restcent an den Laden → **21,29**; Laden netto 112,04 (Gegenprobe 280,11 ×
40 % = 112,044).

**C4 Schlüssel weicht von der Fläche ab** (für 2.6): Wasser 535,00 (darin 35,00) nach Zählern 50/30/20: Laden 267,50, darin
17,50, netto umgelegt 250,00. Vorsteuer nach Fläche 40 % = 14,00. Abstand 3,50 €: Der Vermieter legt 17,50 € Steuer nicht um,
zieht nach der Voreinstellung aber nur 14,00 € ab; die Übersicht nennt die 3,50 € und dass eine Zuordnung nach Umlageanteil
vertretbar sein kann (offen 2). Invariante I2 mit „Vorsteuer laut Umlage“ geht auf; die Übersicht rechnet beide.

**Mietkonto Laden**: 1.500,00 + 285,00 und 200,00 + 38,00, Soll **2.023,00 €** je Monat.

**Anlage V 2026** (alles im Jahr gezahlt, Guthaben C1 im März 2027 ausgezahlt): Zeile 18 18.000,00; Zeile 20 2.400,00 (Laden)
plus Umlagen der Wohnungen; Zeile 27 **3.876,00**. 2027: Zeile 21 −100,00, Zeile 27 −19,00 (Auslegung, offen 3).

**Zahlen für Ihre Umsatzsteuer 2026** (Soll, Quartal): je Quartal 5.100,00 netto, 969,00 Steuer; Jahr 20.400,00 / 3.876,00.
Vorsteuer (Voreinstellung 2.6): Fettabscheider 38,00 (eine Einheit); Hauswart 380,00 × 40 % = 152,00; Wasser 35,00 × 40 % = 14,00;
eine nicht umlagefähige Dachreparatur 5.950,00 (darin 950,00) × 40 % = 380,00 → **584,00**. Differenz 3.292,00 „laut Mietfuchs“.
Guthaben-Steuer −19,00 im ersten Quartal 2027 (Datum der Auszahlung).

### Fall D: derselbe Laden ohne Option

Laden 2.504,00 brutto, keine Steuer; Vorauszahlung 2.400,00 → **Nachzahlung 104,00**. Keine Vorsteuer. Neu ist nur, was die Art
„Gewerbe“ bringt (Anschreiben ohne § 560 BGB, keine § 35a-Bescheinigung). Invariante: ohne Steuer trivial.

### Fall E: Arztpraxis, Teiloption

**E1**: Arzt (§ 4 Nr. 14), Option unzulässig. Wer „Option“ wählt, wird nach der Nutzung gefragt; „Nein“ oder „weiß nicht“
speichert keine Option. Rechnet wie D.

**E2**: Physiotherapie 120 m², davon 30 m² räumlich getrennter steuerpflichtiger Fitnessbereich mit Option. Kaltmiete 1.200,00:
300,00 + 57,00 Steuer, 900,00 frei (Soll Miete 1.257,00); Vorauszahlung 80,00: 20,00 + 3,80, 60,00 frei (Soll 83,80; Jahr 960,00
netto, 45,60 Steuer). Kosten 1.000,00 brutto, darin 80,00: steuerpflichtig netto round(0,25 × 920,00) = 230,00, Steuer 43,70;
steuerfrei brutto round(0,75 × 1.000,00) = 750,00; dem Mieter zugeordnete Vorsteuer 1.000,00 − 750,00 − 230,00 = 20,00. Kosten
1.023,70; Vorauszahlungen 1.005,60 → **Nachzahlung 18,10** = netto −20,00, Steuer +1,90. Invariante: 1.023,70 − 1.000,00 − (43,70
− 20,00) = 0.

### Fall F: Kleinunternehmergrenze

- F1: Stellplatz 600,00 + Photovoltaik 1.200,00 (eingetragen) = 1.800,00; Wohnungsmieten zählen nicht. Kein Hinweis.
- F2: 40 Garagen zu 60,00 = 28.800,00 im Jahr 2026 → Hinweis: Lag der Gesamtumsatz über 25.000 €, gilt die Regelung 2027 nicht.
- F3: Überschreitet die Summe im laufenden Jahr 100.000 €, nennt Mietfuchs den Monat, in dem das laut Mietfuchs geschah, und
  bietet an, die Angabe ab diesem Tag zu ändern (Staffel nach Tag, 5.2).

### Fall G: Wechsel im Lauf des Jahres

**G1 Option ab 01.07.2026** (Laden aus C1; Vorauszahlung Januar bis Juni 200,00 ohne Steuer, ab Juli 200,00 + 38,00), geteilt
**nach Monaten** (6 von 12): steuerpflichtig netto 2.300,00 × 6/12 = **1.150,00**, Steuer **218,50**; steuerfrei brutto 2.504,00 ×
6/12 = **1.252,00**; zugeordnete Vorsteuer 2.504,00 − 1.252,00 − 1.150,00 = 102,00. Kosten 2.620,50; Vorauszahlungen 2.628,00 →
**Guthaben 7,50** = netto −2,00, Steuer +9,50. Invariante: 2.620,50 − 2.504,00 − (218,50 − 102,00) = 0. Beginnt die Option am 15.
eines Monats, zählt dieser Monat mit dem Anteil seiner Tage ab dem 15. (Auslegung, `monthShare`).

**G2 Gewerbe zu Wohnen**: Option bis 30.06., Umbau, ab 01.09. Wohnung (Art der Einheit als Staffel). Laden-Mietverhältnis
Januar bis Juni wie G1 nur mit dem steuerpflichtigen Teil; Juli und August Leerstand brutto beim Vermieter; Vorsteuer des
Leerstands nach der Angabe zur Absicht an der Einheit (2.6): „wieder mit Umsatzsteuer vermieten“ nein → 0. Hinweis § 15a.

**G3 Satzwechsel** (2020): Nettoanteil 2.300,00, sechs Monate zu 19 % (1.150,00 → 218,50) und sechs zu 16 % (1.150,00 → 184,00),
Steuer **402,50**, je Satz ausgewiesen.

## 4. Bedienung für Laien

Grundsatz (M12, U2): **Gefragt wird am Vertrag, in der Reihenfolge, in der die Antworten etwas entscheiden; was aus einer
Antwort folgt, wird nicht gefragt.** Fachwörter stehen erst im Lexikon, verlinkt.

### An der Einheit (Stammdaten)

> **Was ist diese Einheit?** Wohnung *(Voreinstellung)* · Gewerbe (Laden, Praxis, Büro) · Stellplatz oder Garage · Lager oder
> Keller

Bei Gewerbe heißt die Fläche „Nutzfläche“, die Personenzahl entfällt. Die Art ist eine Staffel „ab Tag“ (Umbau, G2). Eine
Einheit, deren Art nie gewählt wurde, bleibt „nicht gewählt“; für sie gilt die heutige Vermutung (5.2, S3), und das Cockpit
schlägt bei einer vermuteten Garage ruhig vor: „Ist {Einheit} ein Stellplatz oder eine Garage? Dann wählen Sie das bitte in den
Stammdaten; die Steuerübersicht trägt sie dann in Zeile 26 ein.“

In Zeiten ohne Mietverhältnis **nach** einer Vermietung mit Umsatzsteuer:

> **Wollen Sie {Einheit} wieder an ein Unternehmen mit Umsatzsteuer vermieten?** Ja · Nein · Noch offen *(Voreinstellung)*
> Bei „Ja“: **Womit können Sie das belegen?** (Notiz, etwa „Inserat seit 01.03. als Gewerbefläche, Makler beauftragt“)

„Noch offen“ zählt keine Vorsteuer des Leerstands und sagt das.

### Stellplatz oder Garage an jemanden ohne Wohnung bei Ihnen (Fall A, B; U1)

Frage 1, am Mietverhältnis:

> **Mietet {Mieter} bei Ihnen auch eine Wohnung, und liegt der Stellplatz im selben Haus, auf demselben Grundstück oder direkt
> daneben (etwa in der Garagenzeile hinter dem Haus)?**
> - Ja *(Voreinstellung, wenn Mietfuchs ein Mietverhältnis mit demselben Namen oder derselben IBAN im selben Objekt findet)*
>   → keine weitere Frage; der Stellplatz gehört zur steuerfreien Wohnungsmiete.
> - Nein, die Person hat keine Wohnung bei mir, oder der Stellplatz liegt woanders
> - Weiß ich nicht *(gerechnet wie „Ja“, Hinweis mit dem Satz aus dem Lexikon)*

Frage 2, nur nach „Nein“ und nur, wenn beim Vermieter noch nichts angegeben ist:

> **Zahlen Sie für Ihre Vermietung Umsatzsteuer an das Finanzamt, mit Umsatzsteuer-Voranmeldungen oder einer eigenen
> Umsatzsteuer-Jahreserklärung?** (Das ist nicht die Einkommensteuererklärung mit der Anlage V.)
> - Ja
> - Nein *(heißt Kleinunternehmer)*
> - Weiß ich nicht *(gerechnet wie „Nein“, solange die in Mietfuchs erfassten steuerpflichtigen Umsätze unter 25.000 € im Jahr
>   liegen; Hinweis: „Zahlen Sie doch Umsatzsteuer, steckt sie in der vereinbarten Miete: {Betrag} € im Monat schulden Sie dann
>   dem Finanzamt. Bitte klären Sie das mit Ihrem Steuerberater.“)*

Frage 3, nur nach „Ja“:

> **Kommt die Umsatzsteuer laut Vertrag zur Miete hinzu (etwa „50 € zuzüglich Umsatzsteuer“)?** Ja · Nein, sie ist enthalten ·
> Weiß ich nicht *(gerechnet wie „enthalten“, Hinweis `vat.not-agreed`)*

Mehr wird für einen Stellplatz nicht gefragt; Steuernummer erst beim ersten Ausstellen einer Rechnung (Abschnitt 8).

### Laden, Praxis, Büro (Fall C bis E; U2)

Reihenfolge, Voreinstellung und was entfällt:

| # | Frage (Wortlaut) | Voreinstellung | entfällt, wenn |
| --- | --- | --- | --- |
| 1 | An der Einheit: „Was ist diese Einheit?“ → Gewerbe | Wohnung | |
| 2 | Am Mietverhältnis: „Ist im Mietvertrag Umsatzsteuer auf die Miete vereinbart?“ Nein · Ja, ab {Monat} | Nein; Monat = Beginn | |
| 3 | „Nutzt der Mieter die Räume {Jahr} nur für Geschäfte, bei denen er die Umsatzsteuer vom Finanzamt zurückbekommt? Ärzte, Physiotherapeuten, Banken, Versicherungsvertreter und Kleinunternehmer meist nicht; Handel, Handwerk, Anwalts- und Steuerbüros meist ja.“ Ja, bestätigt am {Datum} · Nur in einem Teil der Räume: {m²} · Nein oder weiß nicht | keine | 2 = Nein; Gebäude nach § 27 Abs. 2 (Frage dann: „Wurde das Gebäude vor 1998 fertig und vor dem 11.11.1993 begonnen?“, nur auf Klick „Mein Haus ist älter“) |
| 4 | „Kommt die Umsatzsteuer zur vereinbarten Miete hinzu?“ Ja · Nein, enthalten · Weiß ich nicht | keine | 2 = Nein |
| 5 | Beim Vermieter: entfällt. Wer Umsatzsteuer vereinbart, zahlt sie an das Finanzamt; Mietfuchs setzt „Ja“ und sagt: „Mit einer Option sind Sie kein Kleinunternehmer (§ 19 Abs. 1 Satz 2 UStG). Haben Sie auf die Kleinunternehmerregelung verzichtet? Sonst fragen Sie bitte Ihren Steuerberater.“ | | immer |
| 6 | Steuernummer oder USt-IdNr. | | gefragt beim ersten Abschluss mit Rechnung |
| 7 | Anschrift und E-Mail des Mieters für die Rechnung | aus dem Mietverhältnis (`correspondenceAddress`, `email`), sonst Anschrift der Einheit | vorhanden |
| 8 | „Wie oft geben Sie Voranmeldungen ab?“ | vierteljährlich | gefragt erst auf „Zahlen für Ihre Umsatzsteuer“ |
| 9 | „Führen Sie die Umsatzsteuer erst ab, wenn das Geld eingegangen ist? (Das muss das Finanzamt erlaubt haben.)“ | Nein | gefragt erst dort und bei der ersten Rechnung ab 2028 (Angabe nach § 14 Abs. 4 Nr. 6a) |

Am Setup selbst bleiben damit **vier** Fragen (1 bis 4), drei davon mit Voreinstellung. „Nein oder weiß nicht“ in Frage 3
speichert für das Jahr keine Option, mit dem Satz: „Mietfuchs berechnet für dieses Mietverhältnis keine Umsatzsteuer. Eine Option
ist nur zulässig, wenn der Mieter die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2 UStG).
Weist eine Rechnung trotzdem Umsatzsteuer aus, schulden Sie den Betrag dem Finanzamt.“ Fehlt die Bestätigung eines neuen Jahres,
rechnet Mietfuchs mit dem Vorjahr weiter und erinnert im Cockpit (`vat.option-unconfirmed`).

### Vorwegabzug an der Kostenposition (#697)

Nur im Objekt mit einer Einheit der Art Gewerbe, aufklappbar unter „Verteilung“:

> **Verursacht ein Gewerbe bei dieser Rechnung deutlich höhere Kosten als eine Wohnung?** (Etwa ein Zuschlag der Versicherung
> für eine Gaststätte oder ein eigener Müllbehälter.) Nur dann ist ein Vorwegabzug nötig.
> Nein *(Voreinstellung)* · Ja: vorab {Betrag} € bzw. {Anteil} % an {Gewerbeeinheiten}; der Rest wird wie gewählt verteilt.

In der Abrechnung jedes Mieters steht die Position mit „davon vorab dem Gewerbe zugeordnet: 300,00 €; verteilt: 700,00 €“ (BGH VIII
ZR 1/06, erkennbar), im Rechenweg mit beiden Schritten.

### Beim Vermieter (Einstellungen, am Objekt abweichend)

Die Antworten aus Frage 2 bzw. Zeile 5 stehen danach in den Einstellungen und sind dort änderbar, als Staffel ab Tag. Am Objekt:
„Gehört umsatzsteuerlich zu Ihnen (wie in den Einstellungen)“ *(Voreinstellung)* oder „hat eigene Angaben (etwa ein Haus, das Sie
mit anderen Anteilen gemeinsam besitzen)“. Ein Wechsel, der Mietverhältnisse mit Umsatzsteuer berührt, **fragt immer nach** (409
mit Liste), auch beim Wiederherstellen im Verlauf.

### An der Kostenposition

Nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position:

> **Darin enthaltene Umsatzsteuer**: {Betrag} € · [19 % herausrechnen] [7 % herausrechnen] [keine] · [aus Teilbeträgen] · leer =
> nicht angegeben
> **Rechnungsdatum**: {Datum}

Vorbelegt ohne Rückfrage aus einer E-Rechnung (`vatGroups`) und „keine“ bei Grundsteuer, Versicherung, Gemeindegebühren und „laut
Gemeinschaftsabrechnung“ (6.1); die KI schlägt vor, nie vorausgewählt (#676). „Aus Teilbeträgen“ nimmt Netto je Satz und rechnet
die Summe der Steuer (gemischte Sätze ohne eigene Buchung). Fehlt die Angabe, sperrt das den Abschluss des Zeitraums mit einem Satz
an der Position (6.3).

### Was wo steht

Die Abrechnung an einen Mieter mit Umsatzsteuer ist eine **Rechnung auf einer Seite**: Kopf mit Nummer, Datum, Steuernummer,
Leistungszeitraum, Anschriften; Tabelle mit Anteil brutto, darin Steuer, Anteil netto je Position; „Summe netto“, „Umsatzsteuer 19 %
auf …“, bei Teiloption oder Wechsel „steuerfrei nach § 4 Nr. 12 UStG …“ als eigene Zeile, „Summe brutto“; Vorauszahlungen netto,
Steuer, brutto; Ergebnis netto, Steuer, brutto. Unten: „Diese Abrechnung ist eine Rechnung. Die maßgebliche Fassung ist die
E-Rechnung Nr. {Nummer}.“ (wo eine geschuldet ist), sonst „Diese Abrechnung ist eine Rechnung im Sinne des § 14 UStG.“ Eine offene
Abrechnung druckt für diesen Mieter „Entwurf, keine Rechnung“, denn die Nummer entsteht erst beim Abschluss. Die Wohnungsmieter
drucken wie heute. Steuerberatung: ein Satz an Frage 2 und an „Zahlen für Ihre Umsatzsteuer“: „Mietfuchs rechnet mit Ihren
Angaben und ersetzt keine Steuerberatung. Ob Ihre Vermietung umsatzsteuerpflichtig und ob eine Option wirksam ist, klären Sie bitte
mit Ihrem Steuerberater.“ Die Kontroll-Liste der Umsatzsteuer steht in der Kontrollansicht (Stelle 25).

## 5. Datenmodell

Geld in Cent als ganze Zahl. Jede Angabe fehlt im Bestand und ergibt das heutige Verhalten; **kein Datenschritt setzt einen
Fachwert** außer der Bereinigung in Schritt 0, die nur umformt.

### 5.1 Schritt 0: Nutzung bereinigen

Heute stehen die Booleans `Unit.participates`/`selfUsed` als erste Stufe und daneben `usageChanges` (#259). Schritt 0 macht
daraus **eine** Staffel `usage: { from: string | null, usage: UnitUsage }[]` (erste Stufe `from: null`), mit Datenschritt, der
nur umformt (Test: jeder Bestand rechnet vorher und nachher byte-gleich; Backup alter Form wird beim Einlesen umgeformt). Die
Booleans bleiben im Lesemodell abgeleitet, bis alle Leser auf shared/unitUsage.ts gehen. Grund: Die Art der Einheit (5.2) ist
eine zweite Staffel derselben Gestalt; zwei verschiedene Darstellungen nebeneinander wären die Quelle des nächsten Fehlers.

### 5.2 Neue Angaben

| Angabe | Typ | Voreinstellung | Ort | Zeitbezug | Migration |
| --- | --- | --- | --- | --- | --- |
| `Unit.kind` | `'wohnung' \| 'gewerbe' \| 'stellplatz' \| 'lager' \| null` | `null` = nicht gewählt (wirkt wie heute) | Einheit | Staffel ab Tag (`unit_kind_changes`) | Spalte + Tabelle; `isGarageLike` bleibt Vermutung für `null` |
| `Unit.vatIntent` | Staffel `{ from, intent: 'taxable' \| 'exempt' \| 'open', evidence: string }` | fehlt = `open` | Einheit | ab Tag | Tabelle |
| Kurzzeichen | `Property.code`, `Tenancy.code` (4 Zeichen, A-Z und 2-9) | beim ersten Bedarf vergeben, danach fest | Objekt, Mietverhältnis | ohne | Spalten |
| Ausgestellte Rechnungen | Archiv `{ number, kind: 'B' \| 'H' \| 'D' \| 'K', tenancyId, period, issuedAt, corrects: number \| null, fingerprint, file }` | leer | Objekt | Zeitpunkt | `issued_invoices`, **nur anfügen**, vom Rücksprung im Verlauf und von „Vorversion wiederherstellen“ ausgenommen (6.3) |
| Vermieter-Status | Staffel `{ from: 'JJJJ-MM-TT', status: 'none' \| 'smallBusiness' \| 'regular', cash: boolean, period: 'quarter' \| 'month' \| 'year' }` | fehlt = `none` | Einstellungen; Objekt mit eigener Staffel = eigener Unternehmer | ab Tag | `vat_status` (Spalte `property_id` nullable) |
| `taxNumber`, `vatId` | Text | fehlt | Einstellungen / Objekt | | Spalten |
| weitere Umsätze | je Jahr Cent | fehlt | Unternehmer | Jahr | `vat_other_turnover` |
| `Tenancy.vat` | Staffel `{ from: 'JJJJ-MM', treatment: 'exempt' \| 'parking' \| 'opted', onTop: 'yes' \| 'no' \| 'unknown', optedAreaM2: number \| null }` | leer = `exempt` | Mietverhältnis | ab Monat | `tenancy_vat` |
| Bestätigungen | Liste `{ year, answer: 'yes' \| 'partial' \| 'no', areaM2, confirmedOn }` | leer | Mietverhältnis | Jahr | `tenancy_vat_confirmations` |
| `CostItem.inputVatCents` | `number \| null` | fehlt = nicht angegeben | Kostenposition | | Spalte |
| `CostItem.inputVatByRate` | `{ rate, netCents, vatCents }[] \| null` | fehlt | Kostenposition | | Spalte (JSON), nur Anzeige und E-Rechnung |
| `CostItem.invoiceDate` | `'JJJJ-MM-TT' \| null` | fehlt | Kostenposition | | Spalte |
| Dauerrechnung | Liste `{ issuedOn, number, kind: 'other' \| 'eInvoice', fingerprint }` | leer | Mietverhältnis | Datum | `tenancy_invoices` |
| Zahlungen an das / vom Finanzamt | `{ date, cents, kind: 'paid' \| 'refunded', forPeriod }` | leer | Unternehmer | Datum | `vat_payments` |

- **Übergang von `isGarageLike`** (S3): Der Datenschritt setzt keine Art; `kind = null` heißt „nicht gewählt“, und für solche
  Einheiten gilt die heutige Vermutung `isGarageLike` (calc.ts:4071) unverändert, samt `garageLikeUnitIds` im Cockpit und
  client/src/unitForm.ts:184. Mit einer gewählten Art entscheidet nur noch die Art (Stellplatz und Lager wie heute „garagenähnlich“,
  Wohnung und Gewerbe nicht). Zeile 26 kommt nur aus einer gewählten Art „Stellplatz oder Garage“, nie aus der Vermutung (sonst
  wanderten Beträge in bestehenden Steuerübersichten). Die Vermutung wird erst entfernt, wenn ein Release später alle Bestände eine
  gewählte Art haben könnten; bis dahin ist sie die eine Stelle für `null`.
- **`Unit.kind` neben, nicht in `UnitUsage`**: Nutzung sagt, wer trägt (vermietet, selbst, außerhalb); Art sagt, was es ist. Zeile
  26, Texte und Fristen hängen an der Art, die Umsatzsteuer am Mietverhältnis (UStAE 4.12.2 Abs. 3 Beispiel 3, § 9 Abs. 2).
- **Kein Steuersatz als Eingabe**; Satz aus dem Register je Monat (`ustg.standard-rate` ohne `checkOnly`).
- **`treatment: 'parking'`** entsteht aus der Antwort am Stellplatz („Nein“), nicht aus einer eigenen Wahl; `opted` aus der
  Antwort am Gewerbe. Gespeichert wird die Behandlung, weil sie sich mit Datum ändert.
- **Prüfungen beim Speichern** (Muster IBAN): `0 ≤ inputVatCents ≤ amountCents` (Gutschrift spiegelbildlich); `optedAreaM2` in
  (0, Nutzfläche); `opted` nur bei Art `gewerbe`; ein Wechsel des Status, der Mietverhältnisse berührt, nur mit Bestätigung.

### 5.3 Die eine Auflösung: `vatTreatmentAt` (shared/vat.ts, neu)

Eine reine Funktion `vatTreatmentAt(tenancy, unit, landlordStatus, month) → { taxable: boolean, rate, share, onTop, reason }`,
die **einzige** Stelle, die aus den Angaben die Behandlung eines Monats macht (Gegenprüfung M4). Feste Rückfälle für Zustände, die
das Modell erlaubt oder ein Backup mitbringt, immer **steuerfrei plus Warnung mit Betrag**:

| Zustand | Ergebnis | Hinweis |
| --- | --- | --- |
| Status `none`, Mietverhältnis `parking`/`opted` | steuerfrei | `vat.status-missing` (Betrag der nicht berechneten Steuer) |
| Status `smallBusiness`, `parking` | steuerfrei, zählt für § 19 | keiner |
| Status `smallBusiness`, `opted` (Staffel, Backup) | steuerfrei | `vat.option-small-business` (§ 19 Abs. 1 Satz 2; bei Ausweis § 14c Abs. 2) |
| `opted` an Art ≠ `gewerbe` | steuerfrei | `vat.option-on-home` |
| `opted`, Bestätigung des Jahres `no` | steuerfrei | `vat.option-refused` |
| Objekt mit eigenem Status | dessen Status | keiner |

Der **Schnappschuss** (snapshot.ts) löst die Staffeln einmal auf und reicht je Mietverhältnis die Monatsliste der Behandlung
herein; shared/monthRate.ts liest keine Einstellungen (Gegenprüfung M3).

### 5.4 Soll, Tilgung und Steuer im Gezahlten

- `monthSoll` (shared/monthRate.ts:106) liefert die Bestandteile **brutto** und je Bestandteil die Steuer darin; `claimOf` in
  rentAllocation.ts summiert wie heute brutto, die Tilgung (`allocateRentPayments`, :195) bleibt unverändert.
  `computePrepaymentCents` (calc.ts:1200) rechnet im selben Schritt brutto, damit „Abrechnung und Mietkonto zeigen dieselbe
  Vorauszahlung“ (calc.test.ts) hält.
- Steuer je Monat und Bestandteil: bei `onTop: 'yes'` round(Rate × Satz), sonst round(Rate × Satz/(100 + Satz)); im angebrochenen
  Monat zuerst die Rate nach `rateInMonth`, bei Teiloption zuerst der steuerpflichtige Teil round(Rate × Fläche/Nutzfläche).
- **Eine Funktion `vatInPaid(slices, soll)`** (shared/vat.ts): Steuer im Gezahlten je Monat und Bestandteil kumulativ gerundet;
  Mietkonto, Steuer, Kontoauszug und Übersicht lesen nur sie.

### 5.5 Am Statement: ein Feld für das, was der Mieter trägt

`Statement.charge` (neu, immer gesetzt, auch ohne Umsatzsteuer): `{ costsCents, netCents, exemptCents, outputVatCents, byRate:
{ rate, netCents, vatCents }[], prepayment: { grossCents, netCents, vatCents }, balance: { grossCents, netCents, vatCents } }`.
Ohne Umsatzsteuer gilt `costsCents = totalShareCents`, alle Steuerfelder 0, `balance.grossCents = balanceCents`. **Alle Leser
nehmen nur dieses Feld** (shared/letter.ts, client/src/letterView.ts, controlView.ts, settlementOverview.ts, Abrechnung.tsx,
settlementExport.ts, shared/tenantOverview.ts, shared/settlementTotals.ts), statt an sechs Stellen selbst herzuleiten (M12).
Die Saldoformel steht **einmal**: `balanceCents = prepaymentCents − charge.costsCents`, mit `charge.costsCents = netCents +
exemptCents + outputVatCents` bei Umsatzsteuer, sonst `totalShareCents` (M5). `totalShareCents` und `rows[].shareCents` bleiben
der Anteil am Rechnungsbetrag brutto.

### 5.6 Rechnungsnummer (B1, B2)

Nicht aus einer Zähltabelle, sondern abgeleitet und mit dem Archiv `issued_invoices` gegen Wiederholung gesichert:
`{Objekt.code}-{Art}-{Zeitraum}-{Mietverhältnis.code}-{JJJJMMTThhmmss des Ausstellens}`, Art `B` Betriebskosten, `H` getrennte
Heizkostenabrechnung, `D` Dauerrechnung, `K` Berichtigung; etwa `HS4K-B-2026-M7K3-20270115093012`. Das genügt UStAE 14.5 Abs. 10
und 11 (Buchstaben und Ziffern, Lücken erlaubt, eigener Kreis je Bestandsobjekt, eindeutig zuzuordnen). Das Kurzzeichen ist eine
neue feste Angabe (5.2), weil das Modell keins hat und Kennungen zu lang sind; es wird beim ersten Bedarf vergeben und nie
geändert. Vor dem Vergeben prüft Mietfuchs das Archiv; ist eine Nummer schon vergeben (Uhr zurückgestellt), nimmt es die nächste
Sekunde. Kleinbetrags- und Kleinunternehmerrechnungen brauchen keine Nummer (Abs. 14), Mietfuchs vergibt trotzdem eine.

**Berichtigung** (UStAE 14.11 Abs. 1): Wird eine Abrechnung mit ausgestellter Rechnung wieder geöffnet und erneut abgeschlossen,
ist die neue Fassung eine **Berichtigung**: Art `K`, eigene Nummer (erlaubt, nicht nötig, Satz 5), Bezug auf Nummer und Datum der
ersten im Kopf („Berichtigung der Rechnung Nr. … vom …“), in der E-Rechnung Rechnungsart 384 mit BT-25/BT-26 (vorige Rechnung).
Mietfuchs erkennt das am Archiv, **nicht** am Verlauf: Ein Rücksprung im Verlauf oder eine wiederhergestellte Vorversion kann den
Abschluss entfernen, das Archiv nicht; der nächste Abschluss desselben Mieters und Zeitraums ist dann ebenfalls eine Berichtigung.
Nach dem Wiederherstellen eines älteren **Backups** fehlt das Archiv der späteren Zeit; das ist eine bekannte Grenze, und die
Vorschau des Wiederherstellens nennt sie, wenn das Backup weniger ausgestellte Rechnungen enthält als der Bestand. Ein Guthaben
oder eine Minderung nach dem Abschluss ist keine Berichtigung (14.11 Abs. 4), sondern eine Zahlung.

### 5.7 Eingefrorener Abschluss (server/src/frozenStand.ts)

- Additiv: `statements[].charge`, `statements[].rows[].inputVatCents`, `statements[].invoice` (`number`, `kind`, `issuedAt`,
  `corrects`, `eInvoiceFile`), `letters.*.adjustment.basis: 'net' | 'gross'`.
- In `FrozenExtract`, weil spätere Jahre damit rechnen: `statements[].charge.balance.netCents`, `.balance.vatCents`,
  `statements[].charge.prepayment.vatCents`, `statements[].invoice.number`, `letters.*.adjustment.basis`,
  `heating[].fuel.carries[].inputVatCents`, die Steuer der Schichten in `heating[].stock.*.layers[]`.
- **Format 2 mit `firstStep`** (B4, Entscheidung am Code): `FROZEN_FORMATS` ist genau dafür gebaut, und frozen-format.test.ts
  verlangt für jedes Format nach 1 einen Migrationsschritt (`firstStep`, `since`). Bei Format 1 bände nichts im Code `charge` an
  einen Schritt; dass ältere Versionen die Datenbank an den neuen Tabellen nicht öffnen, wäre Zufall des Release, nicht Regel. Mit
  Format 2 gilt: `{ format: 2, firstStep: <erster Schritt des Release>, since: <Version>, what: 'Umsatzsteuer: charge, invoice,
  Steuer im Vorrat' }`; `openFrozen` liest 0, 1 und 2; ein Stand ohne `charge` wird über `chargeOf` aus den alten Feldern gelesen.
  Die erste Fassung hatte Format 1 empfohlen; das ist verworfen.

### 5.8 Gebundene Exporte (vor 1.0 festzulegen)

1. daten-backup.md: `shareCents`/`totalShareCents` sind der **Anteil am Rechnungsbetrag brutto**, nicht, was der Mieter trägt;
   das steht in `charge`; die CSV-Zeile „Summe Ihrer Kosten“ ist dieselbe Summe (M10).
2. `suggestedMonthlyCents` und `adjustment.newCents` stehen **in der Art der Staffel** (netto bei „zuzüglich Umsatzsteuer“).
3. Die Spalte `Zeile` der Abrechnungs-CSV kann weitere Werte bekommen; unbekannte Werte sind Zwischenzeilen.
4. **Ergebnis je Mieter (#773)**: Die Kopfzeile wird gerade festgelegt; sie bekommt jetzt schon `davon Umsatzsteuer
   Ergebnis (EUR)`, `Kosten netto (EUR)` und `Umsatzsteuer auf Kosten (EUR)` (leer ohne Umsatzsteuer), sonst wäre die Erweiterung
   nach 1.0 eine Änderung der gebundenen Form. `Kosten (EUR)` dort = `charge.costsCents` (was der Mieter trägt), nicht
   `totalShareCents`; das ist auf dem Zweig noch zu ändern.

Die beiden Steuer-CSV dürfen sich mit Ankündigung ändern (schon so dokumentiert); dafür ist nichts festzulegen.

## 6. Berechnung

### 6.1 Rechenweg (festgeschrieben)

1. Jede Position wird wie heute einmal brutto nach Hare über alle Empfänger verteilt (`distributeCents`, calc.ts:7433).
2. Die enthaltene Steuer wird **innerhalb der Anteile** nach demselben Restcent-Verfahren mitverteilt (`distributeWithinShares`,
   Verallgemeinerung von `distributeLaborCents`, calc.ts:3521/7523).
3. Für einen Mieter mit Umsatzsteuer gilt je Zeile: netto = Anteil − Steuer darin. Gibt es steuerfreie Monate oder Flächen, mit
   dem Faktor f (Monate nach 2.3, Fläche nach 9.1 Abs. 6) **je Abrechnung**: steuerpflichtig netto = round(f × Σ netto),
   steuerfrei brutto = round((1 − f) × Σ Anteile), zugeordnete Vorsteuer = Σ Anteile − steuerfrei − steuerpflichtig.
4. Ausgangssteuer einmal je Abrechnung und Satz, kaufmännisch; bei Satzwechsel je Satz mit den Monaten des Satzes.
5. Vorauszahlungen netto und Steuer je Monat (5.4).

**Warum so und nicht wörtlich netto verteilen**: Netto und Steuer getrennt zu verteilen hieße zwei Rundungen auch für die
Wohnungsmieter; deren Bruttoanteile wichen dann um bis zu einen Cent je Zeile von heute ab, die Golden-Tests bräuchen, und die
Summeninvariante hinge an zwei Verteilungen. Der gewählte Weg lässt jede bestehende Zahl, wie sie ist. Die Gegenprüfung hat
20.000 Zufallsbestände gegen wörtliche Netto-Verteilung gerechnet: Abweichung je Mieter höchstens 5 Cent, jede Zeile für sich
innerhalb des Restcent-Verfahrens. **Auf der Rechnung** stehen je Zeile Anteil brutto, darin Steuer, netto, und die Summe netto ist
genau die Summe der Zeilen; der Rechenweg nennt den Restcent wie beim Lohnanteil. Beides ist eine Verteilung „nach dem Schlüssel“;
gewählt ist die, die nichts Bestehendes verschiebt.

**Ohne Angabe zur enthaltenen Steuer** (M7): Grundsteuer, Gebäudeversicherung, Gemeindegebühren (Kostenarten der BetrKV Nr. 1,
13 und kommunale Müll-, Straßenreinigungs-, Entwässerungsgebühren laut Kostenart) und „laut Gemeinschaftsabrechnung“ (BGH XII ZR
29/24, Randnummer offen) gelten als „keine Umsatzsteuer“; jede andere Position ohne Angabe ist **unbekannt** und ergibt den Fehler am
Abrechnung (6.3: sperrt den Abschluss des Zeitraums). Der Weg „brutto umlegen und Steuer daraufrechnen“ ist nie ein Rückfall.

### 6.2 Invarianten (Zufallsbestände mit festem Startwert)

- I1 Summeninvariante wie heute: Σ Mieteranteile + Vermieteranteil = Gesamtkosten (unverändert, weil brutto verteilt).
- I2 **Geldfluss beim Vermieter**: je Mieter mit Umsatzsteuer `charge.costsCents − Σ shareCents − (outputVatCents −
  zugeordnete Vorsteuer) = 0`; über das Objekt: vom Mieter brutto − Kosten brutto − Zahllast laut Umlage = 0.
- I3 Σ Steuer in den Anteilen einer Position = `inputVatCents`; je Zeile 0 ≤ Steuer ≤ Anteil.
- I4 `balanceCents = prepaymentCents − charge.costsCents`; netto + Steuer der Teile = Saldo.
- I5 **Was „gleich“ heißt** (S4): Ohne Umsatzsteuer und ohne gewählte Art sind in Abrechnung, Mietkonto, Steuer, Exporten,
  Übersichten und eingefrorenem Stand **alle Felder, die es auf `main` gibt, wert- und centgleich**; neu dazu kommen nur additive
  Felder (`charge`, `invoice`, `kind`), wie die Kompatibilitätszusage es erlaubt. Wächter: Die Golden-Tests vergleichen weiter die
  bisherigen Felder (ihre Prüfsummen werden nicht neu erzeugt); ein neuer Test `vat-neutral.test.ts` rechnet jeden Golden-Bestand
  und den Praxislauf mit dem Zweig und mit `main` und vergleicht die Ergebnisse nach Entfernen der neuen Pfade auf Gleichheit;
  derselbe Test prüft `charge` gegen die alten Felder (`costsCents = totalShareCents`, `balance.grossCents = balanceCents`, alle
  Steuerfelder 0). Export-JSON (export-zusage.test.ts) erlaubt neue Felder schon; die Nachdruck-Fixture eines alten Stands bleibt
  ohne `charge` und muss unverändert drucken (Leser über `chargeOf(statement)`, das aus den alten Feldern bildet).
- I6 Mietkonto: Σ `vatInPaid` eines voll bezahlten Monats = Steuer des Monats-Solls; über drei Jahre mit Teilzahlungen.
- I7 Steuer: Zeile 27 + Nettozeilen = `received.totalCents`.
- I8 Wechsel des Abrechnungsrhythmus hin und zurück (periodChange.ts): `inputVatCents` der Teile ergibt die Steuer der Rechnung.
- I9 Vorsteuer: abziehbar + nicht abziehbar = Σ `inputVatCents` der Positionen des Jahres.

### 6.3 Was den Abschluss sperrt und was nur die Rechnung (S1, S2)

Der Abschluss gilt je Objekt und Zeitraum (`POST /api/settlement/:period/close`, ebenso `POST
/api/heating-settlement/:plant/:period/close`); an ihm hängen für alle Mieter Versanddatum, Vorschläge im Kontoauszug (#308) und
Übernahme in die Staffel. Ein „Fehler nur je Mieter“ für den Abschluss gibt es deshalb nicht. Entschieden:

1. **Sperrt den Abschluss des Zeitraums** (für alle Mieter, ohne „trotzdem abschließen“, `despiteErrors` gilt nicht): nur, was die
   **Zahlen** eines Mieters mit Umsatzsteuer falsch einfröre: `vat.input-unknown` (eine auf ihn verteilte Position ohne Angabe zur
   enthaltenen Steuer, auch eine Brennstofflieferung oder Schicht des Vorrats) und ein Rückfall aus 5.3, der Steuer verschiebt
   (`vat.status-missing` bei steuerpflichtiger Antwort). Behoben wird es mit einer Angabe; die 409 nennt Position und Mieter.
   Begründung: Ein eingefrorener Stand mit falscher Netto-Bemessung wäre ein Archivstück mit falscher Steuer (M1), und eine
   Kürzung heilt das nicht.
2. **Sperrt nur Rechnung und E-Rechnung dieses Mieters**, nie den Abschluss: fehlende Steuernummer, fehlende Anschrift des Mieters,
   fehlende Angaben, die das Format verlangt (`vat.invoice-data-missing`). Der Abschluss läuft; das Statement dieses Mieters zeigt
   „Rechnung noch nicht ausgestellt: {fehlende Angabe}“ und druckt bis dahin „Entwurf, keine Rechnung“. Die Wohnungsmieter sind
   unberührt.
3. **Die Rechnung entsteht beim Abschluss oder danach**, nie davor (S1): Mit dem Abschluss vergibt Mietfuchs die Nummer (5.6) und
   erzeugt Druck und, wo geschuldet, E-Rechnung; fehlen Angaben nach Nr. 2, geschieht das, sobald sie da sind (Knopf „Rechnung
   ausstellen“), mit dem Datum dieses Tages als Ausstellungsdatum. Die E-Rechnung ist nie Voraussetzung des Abschlusses.
4. Offene Abrechnung: Der Mieter mit Umsatzsteuer druckt „Entwurf, keine Rechnung“, die anderen wie heute. Der Hinweis einer
   Sperre nach Nr. 1 erscheint in der Zone „Zu prüfen“ und im Cockpit wie jeder `error`.

### 6.4 Einhängepunkte (Datei:Zeile auf `main` 172d69da)

Register shared/law/ustg.ts; Auflösung shared/vat.ts (neu); Schnappschuss server/src/snapshot.ts; Soll shared/monthRate.ts:106;
Vorauszahlung calc.ts:1200; Statement anlegen calc.ts:4519; Verteilen calc.ts:7433, Steuer darin neben calc.ts:7523, Zeile
calc.ts:~7615; abgeleitete Zeilen (CO₂-Anteil, § 5a, Erstattung, Übertrag calc.ts:4719); Saldo calc.ts:11354 aus `charge`;
Vorschlag § 560 direkt danach; Mietkonto calc.ts:1342, :1456, :1588; Tilgung rentAllocation.ts:195 unverändert; Steuer
`receivedIncome` calc.ts:1892, Spitze calc.ts:2092, `splitForTax` calc.ts:2989; Kontoauszug bank/match.ts:117 (`lookupTenancy`),
:135 (`suggest`), bank/importSuggest.ts, bank/settlementMatch.ts; Belegbuchung server/src/bookingPlan.ts, db/booking.ts;
Aufteilen und Rhythmus db/periodChange.ts, server/src/serviceSplit.ts; KI invoiceAmounts.ts:108 (`vatRatePercent` nicht mehr
verwerfen), Schema der KI; E-Rechnung lesen client/src/eInvoiceXml.ts (`vatGroups`); Brennstoff server/src/fuel.ts,
fuelStock.ts, db/fuel.ts, db/fuelStock.ts; getrennte Heizkostenabrechnung db/separateSettlement.ts, db/heatingSettlements.ts;
Export settlementExport.ts:101, :139, taxReceipts.ts:223; Übersicht shared/tenantOverview.ts (Zweig), Kennzahlen
shared/settlementTotals.ts (Zweig).

### 6.5 Heizung, Brennstoff, Vorrat

- **Brennstofflieferung** (Heizöl, Pellets, Gas) hat einen eigenen Betrag; `inputVatCents` kommt an die Lieferung bzw. ihre
  Rechnung. **Vorratsschichten frieren Kosten ein**: jede Schicht bekommt `vatCents` (Steuer im eingefrorenen Wert), Übertrag aus
  dem Vorrat trägt die Steuer seiner Schichten; `FrozenExtract` nimmt sie auf (5.7). Ohne Angabe gilt die Lieferung als
  unbekannt (6.3), aber nur, wenn ein Mieter mit Umsatzsteuer aus dieser Anlage Kosten trägt.
- **Contracting und Wärmelieferung**: Die Rechnung des Wärmelieferanten trägt Steuer wie jede Position (`inputVatCents`); beim
  Mieter mit Option wird sie netto umgelegt. Liefert der Vermieter selbst Wärme als eigene Lieferung, ist das außerhalb (Abschnitt 1).
- **Messdienst** (`amounts`): Weist die Abrechnung des Messdienstes je Nutzer netto und Steuer aus, trägt der Vermieter für den
  Mieter mit Umsatzsteuer dessen Betrag netto und die Steuer ein (neu: `tenancyAmountsVat` je Mietverhältnis); sonst gilt
  `inputVatCents` der Position, verteilt im Verhältnis der Beträge. Kein fester Satz für alle Positionen (was andere Programme
  so lösen, führt laut deren Hilfe zu Abweichungen; Abschnitt 10).
- **Betriebsstrom-Abzug**: Ausschnitt der Stromrechnung; seine Steuer im Verhältnis des Abzugs zur Rechnung.
- **CO₂-Aufteilung, § 5a, Erstattung an Selbstversorger**: abgeleitete Zeilen tragen Steuer im Verhältnis ihrer Quellen; die
  Stufen für Nichtwohngebäude (§ 8 CO2KostAufG) gehören zum Gewerbe-Teil (Schritt 1, Belegpflicht dort).
- **Getrennte Heizkostenabrechnung** (Weg d): Für einen Mieter mit Umsatzsteuer ist sie eine eigene Rechnung mit eigener
  Nummer und eigener E-Rechnung; die Heizvorauszahlung trägt ihre Steuer.

### 6.6 Neue Hinweise

| Code | Stufe | Wann |
| --- | --- | --- |
| `vat.input-unknown` | error, sperrt den Abschluss (6.3 Nr. 1) | Position ohne Angabe auf Mieter mit Umsatzsteuer |
| `vat.invoice-data-missing` | hint am Statement, sperrt nur die Rechnung (6.3 Nr. 2) | Steuernummer/USt-IdNr., Anschrift oder Formatangabe fehlt |
| `vat.invoice-due` | hint (Cockpit, Demnächst fällig) | Rechnung binnen sechs Monaten nach Ende des Leistungszeitraums noch nicht ausgestellt (§ 14 Abs. 2 Satz 2) |
| `vat.not-agreed` | hint | `onTop` `no`/`unknown`, beziffert |
| `vat.option-unconfirmed` | hint | keine Bestätigung des Jahres; entfällt bei Altbau § 27 Abs. 2 |
| `vat.option-refused`, `vat.option-on-home`, `vat.option-small-business`, `vat.status-missing` | warning | Rückfälle 5.3, beziffert |
| `vat.parking-with-home` | hint | Stellplatz „Nein“, aber dieselbe Person mit Wohnung im Objekt |
| `vat.treatment-changed` | hint | Behandlung oder Satz wechselt im Zeitraum (Monate, Rz. 24) |
| `vat.usage-left-option` | hint | Option endet, Art wechselt; § 15a |
| `vat.reverse-charge` | hint | Position mit Steuerschuld des Empfängers (§ 13b) |
| `vat.small-business-limit` | hint | Übersicht, Grenzen § 19 |
| `vat.invoice-renew` | hint (Cockpit) | Miete oder Vorauszahlung eines Mieters mit Umsatzsteuer ändert sich: neue Dauerrechnung |
| `vat.input-key-differs` | hint (Übersicht) | Vorsteuer nach Fläche ≠ nach Umlage (C4) |

## 7. Vollständigkeit

Jede Stelle mit Geld, aus client/src/nav.ts, den Routen in server/src/index.ts und shared/types.ts. Spalte „Ohne USt“: was ein
Vermieter ohne Umsatzsteuer dort nach dem Release sieht. Schritt = Arbeitsschritt aus Abschnitt 9 („6“ heißt 6a bis 6d). „Gleich“ heißt wie in I5: alle bisherigen Felder
wert- und centgleich, neue Felder nur additiv.

| # | Stelle | Mit Umsatzsteuer | Ohne USt | Schritt | Prüfung |
| --- | --- | --- | --- | --- | --- |
| 1 | Stammdaten: Einheit | Art (Staffel), Absicht im Leerstand | Frage „Art“, vorbelegt Wohnung | 0, 1 | Golden (bisherige Felder gleich), Browser |
| 2 | Stammdaten: Mietverhältnis, Staffeln Kaltmiete/Vorauszahlung/Pauschale/Heizstaffel | Fragen 4, Bestätigungen je Jahr, Staffeln in Vertragsart (netto oder brutto) | nichts; Stellplatz: eine Frage | 4 | api-stammdaten, Formular-Tests (Select zeigt Gespeichertes) |
| 3 | Einstellungen / Objekt bearbeiten | Status, Steuernummer, Zeitraum, Ist, eigener Unternehmer | erscheint erst nach steuerpflichtiger Antwort | 4 | Rückfrage beim Wechsel |
| 4 | Mietkonto (Soll, Tilgung § 366, Übertrag, Rückstand) | Soll brutto, Spalte „davon USt“, Tilgung unverändert, `vatInPaid` | unverändert | 5 | I6, invariant-mietkonto |
| 5 | Monate als bezahlt erfassen | plant brutto (Soll − gezahlt) | unverändert | 5 | Plan-Test mit Steuer |
| 6 | Mahnung/Rückstand, Fälligkeit, Zehn-Tage-Regel | Rückstand brutto; keine Steuer auf Zinsen (UStAE 1.3 Abs. 6) | unverändert | 5 | dueOracle |
| 7 | Kontoauszug: Vorschlag, IBAN bei mehreren Mietverhältnissen, Sammelüberweisung, Monat laut Zweck | Beträge Netto-Soll, Steuer, Brutto-Soll je Mietverhältnis in `lookupTenancy` und Aufteilung | unverändert | 5 | api-kontoauszug (#769 nachgestellt), invariant-kontoauszug-monat |
| 8 | Kontoauszug: Nachzahlung/Guthaben am Betrag (#308) | brutto aus `charge.balance` | unverändert | 6 | settlementMatch-Test |
| 9 | Zahlungen erfassen (Seite Mietkonto, Belege) | keine neue Angabe; „davon USt“ angezeigt | unverändert | 5 | |
| 10 | Zahlungs-QR-Code | Betrag brutto, Zweck mit Rechnungsnummer | unverändert | 6 | epcQr-Test |
| 11 | Kaution samt Verrechnung | keine Steuer auf Kaution; Verrechnung mit Miete/Spitze trägt deren Steuer (Auslegung) | unverändert | 5 | Kautions-Integration |
| 12 | Mieterhöhung (#191) | §§ 558 ff. gelten nur für Wohnraum: bei Gewerbe, Stellplatz und Lager (gewählte Art) statt der Rechnung der Satz „Für diese Einheit gilt das Mietrecht für Wohnraum nicht; eine Erhöhung richtet sich nach Ihrem Vertrag. Tragen Sie die neue Miete als Stufe der Kaltmiete ein.“ | unverändert | 1 | rentIncrease-Tests mit jeder Art |
| 13 | Vorauszahlung: Vorschlag § 560, Anpassung, Übernahme in die Staffel | netto in Staffelart; bei Gewerbe ohne § 560-Wortlaut; `adjustment.basis` | unverändert | 1, 6 | prepayment-steps-Tests |
| 14 | Kostenposition (Formular, Schnellerfassung) | enthaltene USt, Rechnungsdatum | nichts (Feld nur im Objekt mit USt) | 4 | costForm-Tests |
| 15 | Belegbuchung, Posteingang, KI-Auswertung | Steuer und Satz vorgeschlagen, nie vorausgewählt; KI-Prüflauf | unverändert | 4 | bookingPlan-Tests, ai-eval |
| 16 | E-Rechnung lesen | `vatGroups` je Satz übernommen, auch je Teil | unverändert | 4 | eInvoice-Tests |
| 17 | Aufteilen einer Rechnung, Rhythmuswechsel | Steuer mitgeteilt (Restcent) | unverändert | 4 | I8 |
| 18 | Doppelte Positionen, Vorjahr übernehmen | Steuer nicht übernommen | unverändert | 4 | carryOver-Test |
| 19 | Heizkosten: Lieferungen, Vorrat, Überträge | Steuer je Lieferung und Schicht | unverändert | 6 | fuel-stock-invariant, heating-golden |
| 20 | Betriebsstrom-Abzug | anteilige Steuer | unverändert | 6 | operating-power-Tests |
| 21 | CO₂-Aufteilung und -Erstattung, § 5a | abgeleitete Zeilen netto | unverändert | 6 | co2-Tests |
| 22 | Messdienstbeträge | je Mieter netto+Steuer oder anteilig | unverändert | 6 | calc-verteilbasis |
| 23 | Getrennte Heizkostenabrechnung | eigene Rechnung, Nummer, E-Rechnung | unverändert | 6, 7 | api-heizung |
| 24 | Betriebskostenabrechnung (Berechnung) | 6.1 bis 6.3 | bisherige Felder gleich | 6a | I1 bis I5, Golden A bis G |
| 25 | Kontrollansicht | Abschnitt „Umsatzsteuer“ je Mieter und Position | unverändert | 6 | ControlView-Tests |
| 26 | Kacheln, shared/settlementTotals.ts | „auf Mieter umgelegt“ bleibt Kosten brutto; zusätzlich „Umsatzsteuer berechnet“ nur mit USt | unverändert | 6 | settlementTotals-Test |
| 27 | Anschreiben und Druck | Rechnungskopf, Fußnote, Ergebnis netto/Steuer/brutto, Gewerbe ohne Wohnraumnormen | unverändert (Wohnung) | 1, 6 | Nachdruck-Fixture, Safari-Druck |
| 28 | Rechenweg | „darin Umsatzsteuer“ mit Restcent | unverändert | 6 | CalcSteps |
| 29 | Abschließen, Wiederöffnen, Verlauf früherer Abschlüsse, getrennte Heizkostenabrechnung abschließen | Regel 6.3 an beiden Routen; Berichtigung nach Wiederöffnen (5.6) | unverändert | 6a | closeQuestion-Tests, api-heizung |
| 30 | Rechnung (Abrechnung) und E-Rechnung erzeugen | Abschnitt 8; beim oder nach dem Abschluss | nichts | 7 | Gegenprobe mit eigenem Leser, Validator (12) |
| 31 | Dauerrechnung | Druck und E-Rechnung, Hinweis bei Änderung | nichts | 7 | |
| 32 | Kostenvergleich (Seite Übersicht) | Kosten brutto wie heute; Vorjahresvergleich unverändert | unverändert | 6 | settlementOverview-Test |
| 33 | Ergebnis je Mieter (#773) mit CSV | `charge`, Spalten 5.8 | Spalten leer | 6 | export-zusage |
| 34 | Cockpit (Ampeln, nächster Schritt, Demnächst fällig) | Bestätigung des Jahres, Dauerrechnung erneuern, Sperre des Abschlusses, Rechnung binnen sechs Monaten (§ 14 Abs. 2), Vorschlag zur Art einer vermuteten Garage | unverändert außer dem ruhigen Vorschlag zur Art | 6, 8 | cockpit-Tests, upcomingDeadlines |
| 35 | Fristen (Abrechnungsfrist § 556 Abs. 3), Wortlaut § 560, Kautionsgrenze § 551 (`depositLimit`) | gelten nur für Wohnraum: bei Gewerbe, Stellplatz, Lager keine Ausschlussfrist, sondern „Abrechnung in angemessener Frist, bitte Ihren Vertrag prüfen“ (die Rechtsprechung zur Geschäftsraummiete wird in Schritt 1 im Original belegt); Anschreiben ohne § 560 („nach Ihrem Vertrag“); keine Kautionsgrenze | unverändert | 1 | deadlines-, deposit-, letter-Tests |
| 36 | Steuerübersicht Anlage V | Zeilen 26 (Art), 27, 28, 79, 83, 84 | Zeile 26 für Garagen (neu, an der Art) | 1, 8 | tax-golden, tax-received-golden |
| 37 | Zahlen für Ihre Umsatzsteuer | neu | nichts | 8 | Golden C, F |
| 38 | Gesamtsicht aller Objekte | Summen mit USt-Zeilen | unverändert | 8 | invariant-steuer-gesamt |
| 39 | Belege-ZIP: Übersicht.csv, Einnahmen.csv, Umsatzsteuer.csv | Spalten nur mit Angabe | unverändert | 8 | export-zusage |
| 40 | Abrechnung als JSON und CSV | `charge`, `inputVatCents`, neue Zeilenwerte | unverändert | 6 | export-zusage, Fixture v1 |
| 41 | Verlauf und Rücksprung (#318) | neue Tabellen im Journal | unverändert | 4 | journal-Tests |
| 42 | Backup, Wiederherstellen, Vorversionen, Umstieg | neue Tabellen, ältere Backups ohne sie | unverändert | 0, 4 | db-golden, Praxislauf |
| 43 | Eingefrorener Abschluss, `FrozenExtract` | 5.7 | unverändert | 6 | frozen-pfade, frozen-leser, frozen-format |
| 44 | Validator, eingefrorener Eingang | neue Felder bekannt | unverändert | 4 | Validator-Tests |
| 45 | Rechtsregister | neue Parameter mit Fundstelle | unverändert | 3 | law-history, law-literals, law-release |
| 46 | Lexikon | neue Begriffe, `garageVat` ersetzt | neue Einträge sichtbar | 9 | anrede-, geviertstrich-Wächter |
| 47 | Anleitungen (Garage, gemischt genutztes Haus) | neu bzw. ersetzt | sichtbar, ohne Frage | 9 | |
| 48 | Hilfe, docs/funktionsweise.md, daten-backup.md, README-Funktionsliste | Abschnitte | sichtbar | 9 | |
| 49 | Hinweise und Kontoauszug-Rückfragen beim Einlesen | Sammelüberweisung Miete + Steuer | unverändert | 5 | importSuggest-Test |
| 50 | Nutzungswechsel, Zimmer einer Wohnung, Eigennutzung, Leerstand | Art je Zimmer erbt die Wohnung; Leerstand brutto, Vorsteuer nach Absicht | unverändert | 1, 8 | invariant-0-13-zusammenspiel |
| 51 | Verbilligte Vermietung (§ 21 Abs. 2 EStG) | nur Wohnungen; Gewerbe ausgenommen (Art) | unverändert | 1 | invariant-steuer-verbilligt |
| 52 | § 35a-Bescheinigung | nicht für Gewerbe | unverändert | 1 | |
| 53 | Update-Hinweis, Anmeldung, Programmfenster | ohne Geld | unverändert | | |
| 54 | Von Hand überschriebene Vorauszahlung (`prepaymentOverridden`, calc.ts:4532, eine Bruttozahl) | gilt als gezahlt brutto; Steuer darin im Verhältnis von Steuer zu Brutto des Solls der Monate (Auslegung), im Rechenweg genannt | unverändert | 6a | Golden mit Überschreibung |
| 55 | CO₂-Erstattung an Selbstversorger (`/api/co2-refunds`) | mindert das Entgelt samt Steuer (§ 17), Steuer aus dem Erstattungsbetrag herausgerechnet (Auslegung, offen); der Mieter mit Option gibt seine CO₂-Kosten netto an (Hinweis am Feld) | unverändert | 6d | co2Refund-Tests |
| 56 | Vergleich eingefroren gegen heute (`deviation`, server/src/settlementDiff.ts, vergleicht nur `balanceCents`) | vergleicht zusätzlich `charge.balance.netCents`/`vatCents` und die Rechnungsnummer | unverändert | 6c | settlementDiff-Test |
| 57 | Aufstellung zur Kaution (shared/depositLetter.ts, `/api/deposit-entries/statements`) | Salden brutto aus `charge`; Verrechnung mit „davon Umsatzsteuer“; keine Steuer auf die Kaution | unverändert | 5 | depositLetter-Tests |
| 58 | Mieterwechsel (`POST /api/tenancies/:id/change`) | Behandlung, Bestätigung und Dauerrechnung werden für den Nachmieter **nicht** übernommen, sondern gefragt; Absicht an der Einheit bleibt | unverändert | 4 | api-tenancy-change |
| 59 | Abrechnungszeitraum über den Jahreswechsel (#208, etwa 07/2026 bis 06/2027) und Wechsel von Zeitraum oder Heizperiode | § 27 Abs. 38 entscheidet je Umsatz; enthält eine Rechnung Monate, für die eine E-Rechnung geschuldet ist, wird die ganze Rechnung E-Rechnung; Nummer mit dem Schlüssel des Zeitraums; Anlage V wie heute je Kalenderjahr; Neuteilen samt Steuer (I8) | unverändert | 4, 7 | period-golden, I8 |
| 60 | KI-Routen `service-statement` (Messdienst) und `fuel-invoice` (Lieferung) | Steuer je Nutzer bzw. je Lieferung vorgeschlagen, nie vorausgewählt; KI-Prüflauf | unverändert | 4, 6d | ai-eval |
| 61 | Eintrag zu Rechtswerten (`/api/law-overrides`) | Steuersatz **nicht** überschreibbar: Er steht im Gesetz (BGBl.); überschreibbar sind nur später veröffentlichte Werte (server/src/CLAUDE.md, Rechtsregister) | unverändert | 3 | law-Tests |
| 62 | Anschreiben-Bausteine (`LetterField`, `LetterBlock` in shared/types.ts und shared/letter.ts, Liste samt CHECK in server/src/db/schema.ts) | neue Platzhalter `{Rechnungsnummer}`, `{SteuernummerVermieter}`, `{ErgebnisNetto}`, `{ErgebnisUmsatzsteuer}`; Steuernummer im Kopf; CHECK-Liste per Migration erweitert | Platzhalter in der Liste sichtbar, nur mit USt gefüllt | 6b | letter-Tests, Schema-Wächter |

62 Stellen, davon **60 mit Änderung**; ohne Änderung bleiben der Kostenvergleich (32, er zeigt Kosten brutto wie heute) und 53;
für Vermieter ohne Umsatzsteuer sichtbar neu nur 1 (Art), 2 (Frage am Stellplatz), 36 (Zeile 26 für Garagen) und 46 bis 48
(Texte), und Zeile 26 auch nur, wenn er eine Einheit selbst auf „Stellplatz oder Garage“ stellt (der Bestand bleibt „Wohnung“, die Golden-Tests rechnen unverändert). Jede Stelle wird im Integrationslauf (Abschnitt 12) einmal mit und einmal ohne Umsatzsteuer aufgerufen.

## 8. E-Rechnung erzeugen (im selben Vorhaben)

- **Wann**: Abrechnung und getrennte Heizkostenabrechnung an einen Mieter mit Option über 250 € brutto, wenn § 27 Abs. 38 für einen
  ihrer Umsätze keine sonstige Rechnung mehr erlaubt (Abrechnung 2026 ab 01.01.2027 immer); Dauerrechnung bei neuem Vertrag oder
  geänderten Angaben für Umsätze ab 2028 (ab 2027 bei Vorjahresumsatz über 800.000 €; Mietfuchs bietet sie immer an und nennt die
  Pflicht nach Zeitraum); Berichtigung einer E-Rechnung als E-Rechnung (UStAE 14.11 Abs. 1 Satz 7). Nie für Stellplätze an
  Privatpersonen, Kleinunternehmer, steuerfreie Vermietung, Kleinbetragsrechnungen.
- **Zeitpunkt** (S1): beim Abschluss oder danach (6.3 Nr. 3), nie als Voraussetzung.

**Format, entschieden nach Quelle (U3)**

- Zulässig ist jedes Format nach EN 16931; „Die Verwendung von Rechnungsformaten, die der Normenreihe EN 16931 … entsprechen, ist
  immer zulässig“ (UStAE 14.1 Abs. 11 Satz 3); welches, entscheiden die Parteien (Abs. 12 Satz 5). XRechnung ist eine nationale
  Ausprägung mit eigenen Geschäftsregeln; die Verwaltung nennt als Beispiel eines Geschäftsregelfehlers die fehlende „BT-10 Buyer
  reference“ in einer XRechnung (Abs. 11 Satz 9). Nach der Spezifikation (nur in einer Zusammenfassung der Fassung 2.2.0 und
  Hinweisen zu 3.0.1 gelesen, **nicht im Original der aktuellen Fassung**) verlangt XRechnung zudem Kontakt des Verkäufers mit
  Telefon und E-Mail (BR-DE-2, -5, -6, -7) und elektronische Adressen beider Seiten (BT-34, BT-49). Für einen Mieter, der kein
  öffentlicher Auftraggeber ist, braucht es das nicht.
- **Entscheidung**: Mietfuchs erzeugt eine **E-Rechnung im Kernformat der EN 16931 in der Syntax CII** (Spezifikationskennung
  `urn:cen.eu:en16931:2017`, Inhalt wie das ZUGFeRD-Profil EN 16931), **keine XRechnung**. Gründe: immer zulässig (14.1 Abs. 11
  Satz 3), keine Pflichtfelder, die ein privater Vermieter nicht hat (Käuferreferenz, elektronische Adressen), der eigene Leser
  (client/src/eInvoiceXml.ts) liest CII und dient als Gegenprobe. Verlangt ein Mieter ausdrücklich XRechnung, ist das eine spätere
  Erweiterung (dieselben Daten, zusätzliche Felder).
- **Hybrid-PDF geprüft und verworfen für dieses Release**: Ein hybrides Format ist eine E-Rechnung, wenn es auf EN 16931 beruht und
  beide Teile in einer Datei vereint (14.1 Abs. 14); ZUGFeRD verlangt dafür PDF/A-3. pdf-lib (im Client vorhanden, MIT-Lizenz) kann
  eine XML-Datei als Anhang einbetten, erzeugt aber kein konformes PDF/A-3 (Schriften eingebettet, Farbprofil, XMP-Metadaten mit
  PDF/A-Kennung, Beziehung des Anhangs). Vor allem **erzeugt Mietfuchs sein PDF heute nicht selbst**: Gedruckt wird aus dem Browser.
  Ob ein Hybrid ohne PDF/A-3-Konformität als E-Rechnung gilt, ist **nicht belegt**; bei einem Formatfehler liegt keine E-Rechnung
  vor (Abs. 11 Satz 4, 5). Mietfuchs bettet deshalb nicht ein, sondern liefert zwei Dateien.
- **Was der Mieter bekommt, ohne dass jemand etwas installiert**: (1) die E-Rechnung als XML-Datei, (2) dieselbe Rechnung als PDF
  aus dem Druck (inhaltlich identisches Mehrstück, 14c.1 Abs. 4, 4a; die Seite sagt „Die maßgebliche Fassung ist die E-Rechnung Nr.
  …“). Weg der Dateien: Knopf „Rechnung herunterladen“ am Statement legt beide in ein ZIP (`Rechnung-{Nummer}.zip` mit `.xml` und
  `.pdf`); der Vermieter schickt es selbst per E-Mail (Mietfuchs versendet nichts). Mietfuchs speichert die XML-Datei als Beleg der
  Abrechnung (Uploads, im Backup) und ihren Fingerabdruck im Archiv. Damit der Vermieter das PDF nicht von Hand drucken muss, erzeugt
  die Seite die Druckansicht dieses einen Statements, und der Browser speichert sie als PDF (wie heute der Druck).

**Pflichtfelder** (EN 16931, Zuordnung zu § 14 Abs. 4): BT-1 Nummer (5.6), BT-2 Datum, BT-3 Art 380 bzw. 384 (Berichtigung mit
BT-25/BT-26), BT-5 EUR, BT-24 `urn:cen.eu:en16931:2017`, BT-27/BG-5 Vermieter mit Anschrift, BT-31 USt-IdNr. oder BT-32
Steuernummer im strukturierten Teil (14.5 Abs. 9 Satz 6), BT-44/BG-8 Mieter mit Anschrift, BG-14 Leistungszeitraum, BG-25 eine
Position je Kostenposition mit Nettoanteil (oder bei Teiloption und Wechsel getrennt nach Kategorie), BG-23 je Kategorie: S mit dem
Satz (bei G3 zweimal), E mit Befreiungsgrund „§ 4 Nr. 12 UStG“ für den steuerfreien Teil, BG-22 Summen, **BT-113 Vorauszahlungen
brutto und BT-22 mit netto und Steuer der Vorauszahlungen** ([BMF-E26] Rn. 3), BT-115 Zahlbetrag; bei Guthaben ist er negativ: ob
die Geschäftsregeln (BR-CO-16) das zulassen, prüft Schritt 7 am Prüfwerkzeug, sonst Rechnungsart 381 (Gutschrift des Saldos); BG-16
IBAN; ab 2028 bei Ist-Versteuerung die Angabe nach § 14 Abs. 4 Nr. 6a in BT-22.

**Dauerrechnung**: Art 380, Leistungszeitraum ab Beginn, Positionen Kaltmiete und Vorauszahlung je Monat netto und Steuer,
Kennzeichnung „Dauerrechnung“ (14.5 Abs. 17 Satz 4), Vertrag auf Wunsch als eingebetteter Anhang (BG-24).

**Gegenprobe**: neuer Schreiber `server/src/eInvoice/write.ts` (CII); Test: erzeugen, mit dem eigenen Leser lesen, alle Felder
vergleichen; Geschäftsregeln BR-CO-10 bis BR-CO-16 und BR-S/BR-E als eigener Test; einmal je Fall die Prüfung mit dem öffentlichen
Prüfwerkzeug im Review (nicht in CI, kein Netz in Tests).

## 9. Arbeitsplan und Auslieferung

**Auslieferung**: eigenes Release **nach dem nächsten**, auf dem Sammelzweig `feat/gewerbe-umsatzsteuer` (Muster `feat/heizung`),
je Schritt ein PR gegen ihn, mit Durchsicht und vorher rotem Test, `Refs #316` bzw. `Refs #697`. Nach `main` erst, wenn das nächste
Release getaggt ist und alle Schritte samt Integrationsdurchsicht fertig sind; dann der Reihe nach umstellen und mit grüner CI
mergen, direkt gefolgt vom Release. Vorher nach `main` nur verhaltensneutrale Umbauten ohne Migration (Golden in allen Feldern
gleich), etwa `distributeWithinShares`.

**Migrationen auf dem Sammelzweig** (B4, bewertet): Jeder PR braucht eine laufende Kette, sonst lassen sich seine Integrationstests
nicht fahren; deshalb erzeugt jeder PR seine Schritte. **Vor dem Merge nach `main` werden die Schema-Schritte des Zweigs einmal neu
erzeugt** (`db:generate` gegen den letzten Stand von `main`), die handgeschriebenen Datenschritte (Schritt 0) bleiben einzeln und
behalten ihre Tests; ein Test „Kette gleich schema.ts“ (Datenbank aus der Kette gegen das Schema verglichen) und der
Marken-Wächter für veröffentlichte Schritte sichern das. Beim Neuaufsetzen auf `main` zwischendurch werden nur Konflikte in den
Nummern gelöst. Das ist billiger und sicherer als jedes Neuaufsetzen neu zu erzeugen, und es ist nur möglich, weil kein Schritt des
Zweigs veröffentlicht ist.

| Schritt | Inhalt | Aufwand |
| --- | --- | --- |
| 0 | Nutzung als eine Staffel (5.1), Datenschritt, alle Felder gleich | M |
| 1 | Art der Einheit (`null` mit Vermutung, 5.2), Gewerbe und Nicht-Wohnraum: Anschreiben ohne § 560, Fristen ohne § 556 Abs. 3, keine Mieterhöhung, keine Kautionsgrenze, keine § 35a-Bescheinigung, keine verbilligte Vermietung, Zeile 26 an der Art, CO₂ für Nichtwohngebäude belegt (#697 Teil 1) | M |
| 2 | Vorwegabzug als Wahl je Position, Darstellung nach VIII ZR 1/06, Urteile im Original (#697 Teil 2) | M |
| 3 | Regeln in shared/: Register, `vatTreatmentAt`, `monthSoll` brutto mit Steuer, `vatInPaid`, `distributeWithinShares`, `Statement.charge` mit `chargeOf`, Rechnungsnummer und Kurzzeichen | M |
| 4 | Datenmodell und Formulare: Status, Mietverhältnis, Bestätigungen, Absicht, Kostenposition (Steuer, Rechnungsdatum) samt Aufteilen, Rhythmus, Belegbuchung, KI (Feld, Prüflauf), E-Rechnung lesen, Mieterwechsel; Tabellen `vat_status`, `tenancy_vat`, `tenancy_vat_confirmations`, `vat_payments`, `vat_other_turnover`, `tenancy_invoices`, `issued_invoices`; Verlauf (Archiv ausgenommen), Backup, Validator | L |
| 5 | Mietkonto, Monate als bezahlt, Kontoauszug (mehrere Mietverhältnisse je IBAN, Sammelüberweisung, Netto/Steuer/Brutto), Kaution samt Aufstellung, Rückstand | M |
| 6a | Abrechnungs-Engine: 6.1, 6.2, `charge`, Sperre des Abschlusses an beiden Routen (6.3), Überschreibung der Vorauszahlung, Vorschlag und Übernahme in die Staffel | L |
| 6b | Druck und Leser: Anschreiben (Platzhalter, CHECK-Migration), Rechnung auf einer Seite, Rechenweg, Kontrollansicht mit Liste der Umsatzsteuer, Kacheln, Kostenvergleich, Ergebnis je Mieter | M |
| 6c | Exporte (JSON, CSV, Ergebnis je Mieter), `FrozenExtract` mit Format 2, Vergleich eingefroren gegen heute, Doku der Exporte | M |
| 6d | Heizung: Lieferungen, Vorrat mit Steuer je Schicht, Betriebsstrom, CO₂ samt Erstattung, Messdienst je Nutzer, Contracting, getrennte Heizkostenabrechnung | M |
| 7 | Rechnung und E-Rechnung: Pflichtangaben, Berichtigung, Dauerrechnung, CII-Schreiber, ZIP mit PDF, Gegenprobe, Prüfwerkzeug im Review | L |
| 8 | Steuer: Anlage V 26 bis 28, 79, 83, 84, Einnahmen.csv, Übersicht.csv, Umsatzsteuer.csv, Zahlen für Ihre Umsatzsteuer, Kleinunternehmergrenze, Zahlungen an das Finanzamt mit Teilung je Objekt, Vorsteuer nach Fläche und Absicht, Frist § 14 Abs. 2 im Cockpit | M |
| 9 | Texte: Lexikon, Anleitungen, Hilfe, docs/, CHANGELOG, README | S |
| 10 | Integrationsdurchsicht (Geld, Daten, Recht), Kette neu erzeugen, Praxislauf, Browserlauf, Bedienläufe, Merge-Reihe | M |

## 10. Was andere lösen und was wir daraus übernehmen

Gefunden wurde keine quelloffene Software, die Gewerbe, Umsatzsteuer und Betriebskostenabrechnung zusammen löst; ein
quelloffenes Programm für private Vermieter schließt die Umsatzsteuerpflicht des Vermieters ausdrücklich aus. Lesbar waren die
Hilfeseiten zweier proprietärer Programme. Übernommen:

1. **Pflichtangabe der enthaltenen Steuer je Position, 0 € ausdrücklich gültig**, und ein Stopp nur dort, wo ein Mieter mit
   Option betroffen ist (6.1, 6.3).
2. **Abrechnung als Rechnung auf einer Seite** (netto, Steuer, brutto, Nummer, Zeitraum, Steuernummer) und **E-Rechnung zusätzlich
   zum Druck** (Abschnitt 8; Format nach § 27 Abs. 38 und UStAE, nicht nach der Hilfeseite).
3. **Art der Einheit getrennt von der Steuer**, Steuer am Mietverhältnis mit Datum (5.2).
4. **Nicht nachgeahmt**: ein fester Satz für alle Positionen eines Gewerbes (führt dort laut eigener Hilfe zu Abweichungen bei
   der Heizkostenabrechnung eines Messdienstes; Mietfuchs nimmt Beträge, 6.5) und Vorauszahlungen nur brutto ohne Steueranteil
   (Mietfuchs führt netto und Steuer, 5.4).
5. **Grenzen offen nennen** (keine Voranmeldung, keine Buchführung); keine neue Frage für Vermieter ohne Umsatzsteuer.
6. **Option im Leerstand**: Ein Programm bindet die Option an die Einheit und lässt sie im Leerstand bestehen. Mietfuchs belegt
   es anders herum: Die Option ist ein Verzicht je Umsatz am Mietverhältnis; im Leerstand zählt für die Vorsteuer die
   Verwendungsabsicht (UStAE 15.12 Abs. 2 bis 2b, 15a.2 Abs. 8), deshalb die Angabe „Absicht“ an der Einheit (5.2); Zeile 84
   enthält die Vorsteuer des Leerstands nur bei Absicht „mit Umsatzsteuer“, Zeile 79 ist davon unberührt.
7. **Split bei gemischten Sätzen** ohne eigene Buchung: „aus Teilbeträgen“ am Feld (Abschnitt 4); **Kontroll-Liste der
   Umsatzsteuer** als Abschnitt der Kontrollansicht (Stelle 25).

Wo die Hilfeseiten der Rechtsprüfung widersprachen (E-Rechnung „erst ab 2028“, Teilung „nach Tagen“), gilt die Rechtsprüfung.

## 11. Entscheidungen

Entschieden aus den Quellen: Nebenkosten folgen der Miete (UStAE); netto umlegen (BGH XII ZR 29/24 Rn. 19); ETW brutto (XII ZR 29/24, Randnummer im Original zu setzen);
brutto verteilen und Steuer innerhalb (6.1, Golden unverändert); Mietkonto brutto, Steuer abgeleitet; Rundung je Rechnung und
Satz; Wechsel nach Monaten (Rz. 24, Auslegung gekennzeichnet); Teiloption nach Fläche (9.1 Abs. 6); „zuzüglich?“ mit „weiß ich
nicht“; § 14c Abs. 1 bzw. Abs. 2; E-Rechnung im Kern (§ 27 Abs. 38 Nr. 1); Vorsteuer Gemeinkosten nach Fläche (15.17 Abs. 7);
Leerstand nach Absicht; Bruchteilsgemeinschaft über „eigener Unternehmer“ am Objekt (2.1 Abs. 2a); Format 2 des eingefrorenen Stands mit `firstStep`; Rechnungsnummer abgeleitet (14.5 Abs. 10, 11); Vorwegabzug gehört zum Release, als Wahl des Vermieters; Abschluss sperrt nur bei falscher Steuer in den Zahlen, fehlende
Rechnungsangaben sperren nur die Rechnung (6.3); E-Rechnung im Kernformat EN 16931 (CII) plus PDF, keine XRechnung, kein
Hybrid-PDF (8); Berichtigung über das Archiv ausgestellter Rechnungen (5.6).

Wirklich offen (2.10): Zeitraum der Nachzahlung, Umlageanteil als Vorsteuerzuordnung, Zeile 27 bei Rückzahlung, „unmittelbare
Nähe“, Hybrid-PDF ohne PDF/A-3, negativer Zahlbetrag in BT-115, Wärme/Wasser/Strom gegen die Verwaltung, Kaution und § 546a, Zeile 26 für Garage als Nebenleistung, § 18 Abs. 2 Satz 6,
Anlage V 2026. Keiner hält einen Schritt auf.

## 12. Prüfung der fertigen Funktion

- **Bedienläufe als Laie** je Fall A bis G im Browser, dann der Lauf „nur Wohnungen“ (sichtbar neu nur die Stellen aus 7).
- **Unabhängige Durchsicht Recht/Steuer** an den Originalen (2.10 Nr. 9) vor Schritt 3 und vor dem Merge.
- **Durchsicht Geld/Daten** je PR, Integrationsdurchsicht des Endstands (`main..feat/gewerbe-umsatzsteuer`) unter Geld (I1 bis
  I9) und Daten (Migrationskette, Umstieg, Backup, Vorversion, Rücksprung, eingefrorener Stand mit und ohne `charge`, Exporte),
  Praxislauf, `full-check`.
- **Zweite, unabhängige Rechnung** aller Fälle aus Abschnitt 3 mit Bruch-Arithmetik (wie hier und in der Gegenprüfung
  geschehen); Golden-Tests erst bei Übereinstimmung auf den Cent.
- **E-Rechnung**: je Fall erzeugt, mit dem eigenen Leser zurückgelesen, einmal mit dem öffentlichen Prüfwerkzeug geprüft.
- **Rechtsregister**: neue Parameter mit `retrieved`/`checked`; Release-Sperre bei `unchecked`.

## 13. Änderungen nach der Gegenprüfung

| Befund | Umgang |
| --- | --- |
| Vorgabe „vollständig an allen Stellen“ | übernommen: Abschnitt 7 (53 Stellen), keine Teilstufe für Nutzer |
| Vorgabe eigenes Release, Zweig statt Schalter | übernommen: Abschnitt 9 (Sammelzweig, Merge erst nach dem nächsten Release) |
| Vorgabe E-Rechnung im selben Vorhaben | übernommen: Abschnitt 8, Schritt 7 |
| R1 § 27 Abs. 38 doppelter Schlüssel | übernommen, Wortlaut selbst gelesen; 2.4, 8 |
| R2 C2 Rest über alle Einheiten | übernommen, selbst nachgerechnet, Zahlen gleich; Belegpflicht in Schritt 2 |
| R3 Guthaben ab Auszahlung, Nachzahlung ohne Zeitraum | übernommen; 2.3, Fall C |
| R4 Status nach Tag | übernommen; 5.2, Fall F3 |
| R5 nach Monaten | übernommen, als Auslegung von Rz. 24 gekennzeichnet; G1 = 7,50, G3 = 402,50 nachgerechnet |
| R6 Vorsteuer nach Fläche, Umlageanteil offen | übernommen; 2.6, C4 |
| R7 § 14c Abs. 1 bei unwirksamer Option | übernommen |
| R8 Wortlaut Kleinunternehmer | übernommen |
| R9 Randnummern und Stellen | übernommen (Rn. 31, Rn. 12 „er“ = Vermieter, 2.1 Abs. 2a, 19.3 Abs. 3, 14.5 Abs. 12, 17, 23, BMF-E26 Rn. 3, C-42/14 Rn. 45, V R 37/14, V R 7/23 als Beschluss, 14.2 Abs. 1) |
| R10 Stellplatz in Nähe | übernommen; Frage nennt Reihenhauszeile, Text genau |
| R11 § 13b, Mahngebühren, Minderung, Wegfall der Option, § 546a, Zeile 79 je Objekt | übernommen; § 13b-Wortlaut gelesen; XI B 33/12 nur in Wiedergabe (betrifft Mietvertrag, nicht Abrechnung); Folge sonstiger statt E-Rechnung gelesen (15.2a Abs. 1) |
| M1 keine Sperre je Abrechnung | übernommen, anders gelöst: Sperre je Statement ohne „trotzdem abschließen“ (6.3) |
| M2 Art der Einheit, Nutzung bereinigen, Vorwegabzug | übernommen; Schritt 0 und 1; Vorwegabzug gehört dazu (Begründung 1) |
| M3 Soll brutto, Prepayment im selben Schritt, Schnappschuss löst auf | übernommen; 5.3, 5.4 |
| M4 `vatTreatmentAt` mit Rückfällen, Rückfrage beim Wechsel | übernommen; 5.3 |
| M5 eine Saldoformel, Druck bei Teiloption und Wechsel | übernommen; 5.5, Abschnitt 4 |
| M6 „Weiß ich nicht“ | übernommen |
| M7 ohne Angabe nie brutto plus Steuer | übernommen; 6.1 |
| M8 fehlende Flächen | übernommen; 6.5 und 7 (Stellen 15 bis 23); Rechnungsdatum neu |
| M9 `FrozenExtract`, Format an Schritt gebunden, Nummer abgeleitet | übernommen; 5.6, 5.7 (gegen 14.5 Abs. 10, 11 geprüft) |
| M10 Exporte vor 1.0, CSV je Mieter | übernommen; 5.8 (Punkt c der ersten Fassung entfällt) |
| M11 Kontoauszug Netto/Steuer/Brutto | übernommen; Stelle 7 |
| M12 Fragen am Vertrag zuerst, ein Feld am Statement, Bestätigungen als Liste | übernommen; Abschnitt 4, 5.5 |
| M13 Rechenweg und Geldfluss-Invariante | übernommen; 6.1, I2 in jedem Fall |
| M14 Reihenfolge erst shared/ | übernommen; Abschnitt 9 |
| Recherche anderer Software | übernommen als Abschnitt 10; Punkt 6 mit Quelle anders gelöst (Absicht an der Einheit statt Option an der Einheit) |

Widersprüche: Die Recherche zu anderer Software nannte die E-Rechnung „erst ab 2028“ und die Teilung „nach Tagen“; entschieden nach
§ 27 Abs. 38 und BMF 30.06.2020 Rz. 24. Zwischen den beiden Gegenprüfungen blieb kein Widerspruch.

## 14. Änderungen nach der zweiten Gegenprüfung

| Punkt | Umgang |
| --- | --- |
| Fall A, Invariante 600,00 statt 0 | übernommen: I2 entfällt dort (keine Kostenanteile, keine Steuer) |
| S1 Kreislauf E-Rechnung, Sperre, Nummer | übernommen: Rechnung und E-Rechnung entstehen beim oder nach dem Abschluss, nie als Voraussetzung (6.3 Nr. 3, 8) |
| S2 Sperre je Mieter stimmt nicht gegen den Code | übernommen und offen entschieden: Abschluss je Zeitraum sperrt nur `vat.input-unknown` und Rückfälle, die Steuer verschieben; fehlende Rechnungsangaben sperren nur Rechnung und E-Rechnung dieses Mieters; gleiche Regel an der Route der getrennten Heizkostenabrechnung (6.3) |
| S3 `isGarageLike` | übernommen: `kind = null` mit Vermutung wie heute, Zeile 26 nur aus gewählter Art, ruhiger Vorschlag im Cockpit (5.2, 4) |
| S4 „byte-gleich“ gegen `charge` | übernommen: „gleich“ = alle bisherigen Felder wert- und centgleich, neue Felder additiv; Wächter `vat-neutral.test.ts`, Golden-Prüfsummen nicht neu erzeugt, `chargeOf` für alte Stände (I5) |
| Tabelle: Überschreibung der Vorauszahlung, CO₂-Erstattung, Vergleich, Kaution, Mieterwechsel, Zeitraum über den Jahreswechsel, KI-Routen, Contracting, Rechtswerte, Anschreiben, Nicht-Wohnraum, Frist § 14 Abs. 2 | übernommen: Stellen 54 bis 62, Zeilen 12, 34, 35 neu gefasst, Contracting in 6.5, Hinweis `vat.invoice-due`; jetzt 62 Stellen, 60 mit Änderung |
| B1 Kurzzeichen, Art-Kennung, Sekunden | übernommen: `Property.code`, `Tenancy.code`, Arten B/H/D/K, Zeit mit Sekunden, Prüfung gegen das Archiv (5.6) |
| B2 Wiederöffnen nach Versand | übernommen nach UStAE 14.11 Abs. 1 (im Original gelesen): Berichtigung mit Bezug, Rechnungsart 384, Archiv `issued_invoices` vom Rücksprung ausgenommen; Grenze beim alten Backup benannt |
| B3 Schritt 6 teilen, Schritt 4 ergänzen | übernommen: 6a bis 6d; Tabellen in Schritt 4 |
| B4 Formatkennung | übernommen: Format 2 mit `firstStep` (Entscheidung am Code, 5.7) |
| B4 Migrationen einmal am Ende | anders gelöst: jeder PR braucht eine laufende Kette; vor dem Merge einmal neu erzeugt, Datenschritte einzeln, Test „Kette gleich schema.ts“ (9) |
| U1 „Weiß ich nicht“, Wortlaut, Nähe in Laienworten | übernommen (4, Stellplatz Fragen 1 bis 3) |
| U2 Fragen beim Laden, Fachwort, Vorwegabzug | übernommen: Tabelle mit Reihenfolge, Voreinstellung, Wegfall; vier Fragen am Setup; Ist-Versteuerung ohne Fachwort; Bedienung des Vorwegabzugs (4) |
| U3 E-Rechnung praktisch | anders gelöst als vorgeschlagen: kein XRechnung, sondern EN-16931-CII (UStAE 14.1 Abs. 11 Satz 3, Abs. 12 Satz 5); Hybrid verworfen, weil Mietfuchs kein PDF selbst erzeugt und ein Hybrid ohne PDF/A-3 nicht belegt ist; ZIP mit XML und PDF, Versand durch den Vermieter (8). XRechnung-Regeln nur in Zusammenfassungen gelesen, nicht in der aktuellen Spezifikation |
| L1 Vorwegabzug | übernommen: 2.11, Wahl des Vermieters, Darstellung nach VIII ZR 1/06, C2 als Auslegung; Urteile nur über die Gegenprüfung, im Original in Schritt 2 |
| L2 UStAE 15.2a, 15.12 Abs. 2a | übernommen und am Original gelesen: Abs. 1a Sätze 12, 13 und Abs. 7 in 2.4; Beleg der Absicht als Notiz (2.6, 4) |
| L3 BGH XII ZR 29/24 Rn. 22 oder 31 | nicht entscheidbar: Volltext nicht erhalten (nur Wiedergaben, die zu Rn. 31 einen anderen Inhalt nennen); zitiert ohne Randnummer, vermerkt in 2.3, 2.9, 6.1, 11 |
| KANN Abschnitt 1 gegen 4 | übernommen |
| KANN Vorsteuer je Tag gegen Ausgangssteuer nach Monaten | übernommen: begründet (§ 15 Abs. 4 nach Verwendung im Leistungszeitraum gegen Teilleistungen nach Rz. 24), beides in shared/vat.ts (2.6) |
| KANN C3 21,288 gegen 21,2879 | übernommen: Golden nimmt den Wert der Funktion, Ergebnis gleich (3) |
