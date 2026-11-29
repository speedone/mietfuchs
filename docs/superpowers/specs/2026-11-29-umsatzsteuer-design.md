# Gewerbe und Umsatzsteuer: Stellplatz, Garage, Gewerbe mit Option, E-Rechnung (#316, #697)

Stand: Entwurf vom 29.11.2026, zweite Fassung nach zwei unabhängigen Gegenprüfungen (Recht/Steuer, Modell/Bedienung) und
nach den Vorgaben des Auftraggebers: **„wenn wir das integrieren, dann auch vollständig an allen Stellen“**, Gewerbe und
Umsatzsteuer als **eigenes Release nach dem nächsten**, die **E-Rechnung im selben Vorhaben**. Kein Code. Grundlage: Issues
#316 (mit Nachtrag aus #769), #697, #323, #220, #698, #91, #773; der Code auf `main` bei 172d69da, dazu die Zweige
`feat/uebersicht-je-mieter` (shared/tenantOverview.ts) und `fix/heizkosten-anzeige-und-rueckbau` (shared/settlementTotals.ts,
`Settlement.undistributed`); Rechtsquellen wie in Abschnitt 2, abgerufen am 29.11.2026. Formvorlage:
`2026-11-12-kontoauszug-design.md`. Was sich gegenüber der ersten Fassung geändert hat, steht in Abschnitt 13.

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
   mit allen Angaben einer Rechnung, und **an Unternehmer als E-Rechnung** (XRechnung) erzeugen,
5. die Dauerrechnung (Mietvertrag) ausstellen bzw. bei einer Änderung neu ausstellen,
6. die Anlage V mit den Zeilen 26, 27, 28, 79 und 84 und eine Übersicht „Zahlen für Ihre Umsatzsteuer“ bekommen.

**Wer keine Umsatzsteuer hat, merkt nichts.** Die Voreinstellungen (Art „Wohnung“, Umsatzsteuer „keine“) ergeben das
heutige Verhalten; die einzige neue Frage ist die nach der Art einer Einheit (vorbelegt „Wohnung“) und, nur bei Stellplatz
oder Garage, ob der Mieter eine Wohnung bei Ihnen hat. Golden-Tests (settlement-golden, tax-golden, tax-received-golden,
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
  20); nur die Bruttobeträge sind einzustellen, weil die Gemeinschaft ohne Option nach § 4 Nr. 13 steuerfrei leistet (Rn. 31).
- **Nur wenn vereinbart**: Die Übernahme der Steuer durch den Mieter muss vereinbart sein und greift nur, wenn der
  **Vermieter** tatsächlich umsatzsteuerpflichtig ist ([BGH-29/24] Rn. 12; „er“ ist dort der Vermieter); bei „Grundmiete zzgl.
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
  nach nicht zum Vorsteuerabzug berechtigt“ (UStAE 15.2a Abs. 1 Sätze 3 und 4 i. d. F. [BMF-E25]). Der Mieter verliert den
  Vorsteuerabzug, der Vermieter schuldet die Steuer trotzdem.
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
  steuerpflichtiger Verwendung, je Tag (Abs. 7). Ob stattdessen der mietrechtliche Umlageanteil des Mieters mit Option als
  direkte Zuordnung gelten darf (Kostenzurechnung, Abs. 2 Satz 6), ist **offen**; die Übersicht zeigt den Unterschied beziffert,
  wo die Schlüssel abweichen (Fall C4).
- **Leerstand**: Vorsteuer aus Leistungen während eines Leerstands richtet sich nach der **Verwendungsabsicht** (UStAE 15.12
  Abs. 2 bis 2b); keine Änderung der Verhältnisse, wenn nach steuerpflichtiger Vermietung „auch künftig zum Vorsteuerabzug
  berechtigende Umsätze ausgeführt werden sollen“ (15a.2 Abs. 8 Sätze 1 und 2, mit BFH V R 58/00). Deshalb braucht das Modell
  eine **Angabe an der Einheit** für Zeiten ohne Mietverhältnis: „Absicht: wieder mit Umsatzsteuer vermieten“ (5.2).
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
| Netto umlegen; ETW brutto | BGH XII ZR 29/24 Rn. 19, 20, 31 | 15.01.2025 | BGH (Wiedergabe) |
| Steuer nur, wenn vereinbart, sonst herausrechnen | BGH XII ZR 29/24 Rn. 12; UStAE 10.1 Abs. 3 Satz 4 | 2025 | BGH, Verwaltung |
| Satz der Nebenkosten nach dem Monat der Miete | BMF 30.06.2020 Rz. 24 | 2020 | Verwaltung; für Optionswechsel Auslegung |
| Guthaben mindert mit Auszahlung | § 17 UStG; UStAE 17.1 Abs. 2 | 31.12.2025 | Gesetz, Verwaltung |
| Zeitraum der Nachzahlung | UStAE 17.1 Abs. 2 Satz 4 | | offen im Einzelnen |
| Abrechnung ist Rechnung | § 14 Abs. 1 UStG | | Auslegung |
| Nummer: einmalig, Lücken erlaubt, Kreise je Objekt | UStAE 14.5 Abs. 10, 11, 14 | 13.11.2026 | Verwaltung |
| kaufmännisch runden | UStAE 14.5 Abs. 20; BMF 15.10.2026 Rn. 17 | 15.10.2026 | Verwaltung; „je Rechnung“ Auslegung |
| § 14c Abs. 1 bei steuerfreier Vermietung mit Ausweis, Abs. 2 beim Kleinunternehmer | § 14c UStG; UStAE 14c.1 Abs. 1 Sätze 5, 7 Nr. 3 | 13.11.2026 | Gesetz, Verwaltung |
| E-Rechnung für Abrechnung 2026, ausgestellt ab 2027 | § 27 Abs. 38 Nr. 1, 2 UStG | 29.11.2026 | Gesetz (Wortlaut) |
| Sonstige statt E-Rechnung: kein Vorsteuerabzug | UStAE 15.2a Abs. 1 Sätze 3, 4 (BMF 15.10.2025) | 15.10.2025 | Verwaltung |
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
- Invariante: 600,00 − 0 − 0 = 600,00 Miete, keine Steuer im Spiel.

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

**C2 mit Vorwegabzug**: Versicherung 300,00 € Gewerbezuschlag vorab an den Laden, Rest 700,00 nach Fläche über **alle**
Einheiten: Laden 280,00, W1 224,00, W2 196,00. Laden 2.684,00 brutto, darin 204,00 → **netto 2.480,00**, Steuer **471,20**, brutto
2.951,20; **Nachzahlung 95,20** (netto 80,00, Steuer 15,20). W1 1.756,80 (**Guthaben 43,20**), W2 1.562,20 (**Guthaben 117,80**).
Summe 2.684,00 + 1.756,80 + 1.562,20 = 6.003,00. Invariante Laden: 2.951,20 − 2.684,00 − (471,20 − 204,00) = 0.

**C3 Restcent**: Allgemeinstrom 333,33 brutto, darin 53,22, nach Fläche: Anteile 133,33 / 106,67 / 93,33; Steuer darin exakt
21,288 / 17,0304 / 14,9016 → 21,28 / 17,03 / 14,90, Restcent an den Laden → **21,29**; Laden netto 112,04 (Gegenprobe 280,11 ×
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

Reihenfolge der Fragen nach der Gegenprüfung (M12): **erst am Vertrag, dann beim Vermieter**, und nur, wenn der Vertrag es
verlangt. Ein Vermieter ohne Umsatzsteuer sieht genau eine neue Frage (Art der Einheit, vorbelegt) und, nur bei Stellplatz
oder Garage, eine zweite.

### An der Einheit (Stammdaten)

> **Art der Einheit**: Wohnung *(Voreinstellung)* · Gewerbe (Laden, Praxis, Büro) · Stellplatz oder Garage · Lager oder
> Keller

Bei Gewerbe heißt die Fläche „Nutzfläche“, die Personenzahl entfällt. Die Art ist eine Staffel „ab Tag“ (Umbau, G2). Bei
Gewerbe und in Zeiten ohne Mietverhältnis nach einer Vermietung mit Umsatzsteuer:

> **Wollen Sie {Einheit} weiter mit Umsatzsteuer vermieten?** Ja · Nein · Noch offen *(Voreinstellung; Vorsteuer des
> Leerstands bleibt dann ungezählt)*

### Am Mietverhältnis

Bei Art „Stellplatz oder Garage“:

> **Mietet {Mieter} bei Ihnen auch eine Wohnung im selben Gebäudekomplex oder in unmittelbarer Nähe, etwa in derselben
> Reihenhauszeile?** Ja, dann ist der Stellplatz Teil der Wohnungsmiete *(Voreinstellung, wenn Mietfuchs ein Mietverhältnis
> derselben Person im selben Objekt findet)* · Nein

Bei Art „Gewerbe“:

> **Ist im Vertrag Umsatzsteuer vereinbart (Option zur Umsatzsteuer)?** Nein *(Voreinstellung)* · Ja, ab {Monat}

Folgt aus der Antwort steuerpflichtige Vermietung („Nein“ am Stellplatz, „Ja“ beim Gewerbe), und hat der Vermieter seine
Umsatzsteuer noch nicht angegeben, kommt **einmal** die Frage beim Vermieter (unten). Danach, nur wenn er Voranmeldungen abgibt:

> **Kommt die Umsatzsteuer laut Vertrag zur Miete hinzu („zuzüglich Umsatzsteuer“)?** Ja, die Beträge sind netto · Nein, die
> Umsatzsteuer ist enthalten · Weiß ich nicht *(gerechnet wie „enthalten“, mit Hinweis `vat.not-agreed`)*

Bei Gewerbe mit Option zusätzlich, **je Kalenderjahr** (eigene Liste der Bestätigungen am Mietverhältnis):

> **Nutzt der Mieter die Räume {Jahr} ausschließlich für Umsätze, bei denen er Vorsteuer abziehen darf?** (Ärzte,
> Physiotherapeuten, Banken, Versicherungsvertreter und Kleinunternehmer meist nicht.)
> Ja, bestätigt am {Datum} · Nur für einen Teil der Räume: {m²} von {Nutzfläche} m² · Nein oder ich weiß es nicht

„Nein“ speichert für dieses Jahr keine Option, mit dem Satz: „Mietfuchs berechnet für dieses Mietverhältnis keine Umsatzsteuer.
Eine Option ist nur zulässig, wenn der Mieter die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2
UStG). Weist eine Rechnung trotzdem Umsatzsteuer aus, schulden Sie den Betrag dem Finanzamt, und der Mieter darf ihn nicht
abziehen.“ Fehlt die Bestätigung eines Jahres, rechnet Mietfuchs mit dem Vorjahr weiter und nennt es (`vat.option-unconfirmed`).

### Beim Vermieter (einmal; Einstellungen, am Objekt abweichend)

> **Geben Sie für Ihre Vermietung Umsatzsteuer-Voranmeldungen ab oder eine Umsatzsteuererklärung mit Umsatzsteuer?**
> Ja · Nein *(heißt: Kleinunternehmer; das Wort steht erst im Lexikon, verlinkt)*

Bei „Ja“: Steuernummer oder USt-IdNr.; „Wie oft geben Sie Voranmeldungen ab?“ (vierteljährlich *(Voreinstellung)*, monatlich,
jährlich); „Versteuern Sie nach vereinnahmten Entgelten (Antrag beim Finanzamt)?“ (Nein *(Voreinstellung)*, Ja). Bei „Nein“:
„Weitere Umsätze außerhalb von Mietfuchs in {Jahr}, etwa aus Photovoltaik“ (freiwillig). Die Angabe gilt ab einem Tag (Fall F3).
Am Objekt: „Gehört umsatzsteuerlich zu Ihnen (wie in den Einstellungen)“ *(Voreinstellung)* oder „hat eigene Angaben (etwa ein
Haus, das Sie mit anderen Anteilen gemeinsam besitzen)“.

Ein Wechsel dieser Angabe, der Mietverhältnisse mit Umsatzsteuer berührt, **fragt immer nach** (409 mit Liste der betroffenen
Mietverhältnisse und Zeiträume), auch beim Wiederherstellen einer Angabe im Verlauf.

### An der Kostenposition

Nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position:

> **Darin enthaltene Umsatzsteuer**: {Betrag} € · [19 % herausrechnen] [7 % herausrechnen] [keine] · leer = nicht angegeben
> **Rechnungsdatum** (für die Vorsteuer): {Datum}

Vorbelegt ohne Rückfrage: aus einer E-Rechnung (Summe der `vatGroups`, je Satz; auch je Zeile beim Aufteilen) und „keine“ bei
Grundsteuer, Gebäudeversicherung, Gemeindegebühren und „laut Gemeinschaftsabrechnung“ (6.1). Die KI schlägt Betrag und Satz vor,
nie vorausgewählt (#676). Eine Rechnung mit 19 %, 7 % und steuerfreien Teilen braucht keinen Aufteilungsschritt: Der Betrag ist
die Summe der Steuer; das Feld bietet „aus Teilbeträgen“ (Netto je Satz eingeben, Mietfuchs rechnet). Fehlt der Betrag bei einer
Position, die auf ein Mietverhältnis mit Umsatzsteuer verteilt wird: Fehler **an der Abrechnung dieses Mieters** (6.3).

### Was wo steht

Kurz, Einzelheiten in Abschnitt 7: Abrechnung des Mieters mit Umsatzsteuer als **Rechnung auf einer Seite**: Kopf mit Nummer,
Datum, Steuernummer, Leistungszeitraum, Anschriften; Tabelle mit Anteil brutto, darin Steuer, Anteil netto je Position; „Summe
netto“, „Umsatzsteuer 19 % auf …“, bei Teiloption oder Wechsel „steuerfrei nach § 4 Nr. 12 UStG …“ als eigene Zeile, „Summe
brutto“; Vorauszahlungen netto, Steuer, brutto; Ergebnis netto, Steuer, brutto. Die Seite trägt unten: „Diese Abrechnung ist eine
Rechnung. Die maßgebliche Fassung ist die E-Rechnung Nr. {Nummer}.“ (nur, wenn eine E-Rechnung geschuldet ist), sonst „Diese
Abrechnung ist eine Rechnung im Sinne des § 14 UStG.“ Abrechnungen der Wohnungsmieter unverändert. Steuerberatung: ein Satz an der
Frage beim Vermieter und an „Zahlen für Ihre Umsatzsteuer“: „Mietfuchs rechnet mit Ihren Angaben und ersetzt keine
Steuerberatung. Ob Ihre Vermietung umsatzsteuerpflichtig und ob eine Option wirksam ist, klären Sie bitte mit Ihrem
Steuerberater.“ Eine **Kontroll-Liste der Umsatzsteuer** (je Mietverhältnis und Position: netto, Steuer, Bemessung) liegt als
Abschnitt der Kontrollansicht vor (Stelle 25 in 7).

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
| `Unit.kind` | `'wohnung' \| 'gewerbe' \| 'stellplatz' \| 'lager'` | `wohnung` | Einheit | Staffel ab Tag (`unit_kind_changes`) | Spalte + Tabelle; ersetzt `isGarageLike` (calc.ts:4071) |
| `Unit.vatIntent` | Staffel `{ from, intent: 'taxable' \| 'exempt' \| 'open' }` | fehlt = `open` | Einheit | ab Tag | Tabelle |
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

### 5.6 Rechnungsnummer

Nicht aus einer Zähltabelle (sie wiederholte sich nach Rücksprung, Vorversion, Wiederherstellen; M9), sondern **abgeleitet**:
`{Kürzel Objekt}-{Zeitraum}-{Kürzel Mietverhältnis}-{Fassung}` mit Fassung = Zahl der Abschlüsse dieses Zeitraums samt Verlauf
und angehängtem Datum und Uhrzeit des Abschlusses, etwa `HS12-2026-M7K3-2-20270115T0930`. Das genügt UStAE 14.5 Abs. 10 und 11
(Buchstaben und Ziffern, Lücken erlaubt, Kreis je Bestandsobjekt, einmalig durch Datum und Uhrzeit auch nach einem Rücksprung).
Dauerrechnungen: `{Objekt}-{Mietverhältnis}-D{n}` (Abs. 12). Kleinbetrags- und Kleinunternehmerrechnungen ohne Nummer (Abs. 14),
Mietfuchs druckt sie trotzdem zur Zuordnung.

### 5.7 Eingefrorener Abschluss (server/src/frozenStand.ts)

- Additiv: `statements[].charge` (ganz), `statements[].rows[].inputVatCents`, `statements[].invoice` (`number`, `issuedOn`,
  `eInvoice: boolean`), `letters.*.adjustment.basis: 'net' | 'gross'` (die angekündigte Vorauszahlung steht in der Art der
  Staffel; M9).
- In `FrozenExtract` aufzunehmen, weil spätere Jahre damit rechnen: `statements[].charge.balance.netCents`,
  `.balance.vatCents` (Zeile 21 und 27 einer im Folgejahr gezahlten Spitze; Steuer im Gezahlten des Guthabens),
  `statements[].charge.prepayment.vatCents`, `statements[].invoice.number` (wird nie neu vergeben),
  `letters.*.adjustment.basis` (Übernahme in die Staffel), `heating[].fuel.carries[].inputVatCents` und die Steuer in
  `heating[].stock.*.layers[]` (6.4).
- **Formatkennung bleibt 1, ausdrücklich gebunden an einen Migrationsschritt im selben Release**: Die neuen Tabellen des
  Release bringen Schritte mit, an deren unbekannter Marke jede ältere Version Datenbank und Backup nicht öffnet
  (`unknownSteps`); kein bestehendes Feld ändert Namen oder Bedeutung. Fiele der Migrationsschritt weg, wäre Format 2 nötig.
  Wächter: frozen-format.test.ts bekommt den Fall „Stand mit `charge` ohne neuen Schritt“.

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
29/24 Rn. 20, 31) gelten als „keine Umsatzsteuer“; jede andere Position ohne Angabe ist **unbekannt** und ergibt den Fehler am
Statement des betroffenen Mieters (6.3). Der Weg „brutto umlegen und Steuer daraufrechnen“ ist nie ein Rückfall.

### 6.2 Invarianten (Zufallsbestände mit festem Startwert)

- I1 Summeninvariante wie heute: Σ Mieteranteile + Vermieteranteil = Gesamtkosten (unverändert, weil brutto verteilt).
- I2 **Geldfluss beim Vermieter**: je Mieter mit Umsatzsteuer `charge.costsCents − Σ shareCents − (outputVatCents −
  zugeordnete Vorsteuer) = 0`; über das Objekt: vom Mieter brutto − Kosten brutto − Zahllast laut Umlage = 0.
- I3 Σ Steuer in den Anteilen einer Position = `inputVatCents`; je Zeile 0 ≤ Steuer ≤ Anteil.
- I4 `balanceCents = prepaymentCents − charge.costsCents`; netto + Steuer der Teile = Saldo.
- I5 Ohne Umsatzsteuer und mit Art „Wohnung“ sind Abrechnung, Mietkonto, Steuer, Exporte und Übersichten byte-gleich mit `main`
  (für jeden Bestand der Golden-Tests und des Praxislaufs).
- I6 Mietkonto: Σ `vatInPaid` eines voll bezahlten Monats = Steuer des Monats-Solls; über drei Jahre mit Teilzahlungen.
- I7 Steuer: Zeile 27 + Nettozeilen = `received.totalCents`.
- I8 Wechsel des Abrechnungsrhythmus hin und zurück (periodChange.ts): `inputVatCents` der Teile ergibt die Steuer der Rechnung.
- I9 Vorsteuer: abziehbar + nicht abziehbar = Σ `inputVatCents` der Positionen des Jahres.

### 6.3 Ein Fehler je Mieter statt je Abrechnung

Ein blockierender Hinweis gilt heute je Abrechnung und macht auch den Druck der Wohnungsmieter zum Entwurf (#319); trotzdem
abgeschlossen entstünde ein Stand mit falscher Netto-Bemessung (M1). Deshalb ein eigenes Muster: `Statement.blocked: { code,
text }[]` (angelehnt an `Settlement.undistributed` vom Zweig `fix/heizkosten-anzeige-und-rueckbau`): Nur **dieses** Statement
druckt „Entwurf, nicht versenden“, die übrigen nicht; **Abschließen ist abgelehnt, solange ein Statement blockiert ist, ohne
„trotzdem abschließen“** (409 mit Liste; `despiteErrors` gilt dafür nicht). Codes: `vat.input-unknown`,
`vat.e-invoice-data-missing` (Steuernummer oder Anschrift fehlt). So kann kein Stand mit falscher Steuer eingefroren werden, in
keinem Arbeitsschritt.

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
| `vat.input-unknown` | Statement-Sperre | Position ohne Angabe auf Mieter mit Umsatzsteuer |
| `vat.e-invoice-data-missing` | Statement-Sperre | Steuernummer/USt-IdNr. oder Anschrift fehlt bei geschuldeter Rechnung |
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
Vermieter ohne Umsatzsteuer dort nach dem Release sieht. Schritt = Arbeitsschritt aus Abschnitt 9.

| # | Stelle | Mit Umsatzsteuer | Ohne USt | Schritt | Prüfung |
| --- | --- | --- | --- | --- | --- |
| 1 | Stammdaten: Einheit | Art (Staffel), Absicht im Leerstand | Frage „Art“, vorbelegt Wohnung | 0, 1 | Golden byte-gleich, Browser |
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
| 12 | Mieterhöhung (#191) | bei Gewerbe nicht angeboten (Art) | unverändert | 1 | |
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
| 24 | Betriebskostenabrechnung (Berechnung) | 6.1 bis 6.3 | byte-gleich | 6 | I1 bis I5, Golden A bis G |
| 25 | Kontrollansicht | Abschnitt „Umsatzsteuer“ je Mieter und Position | unverändert | 6 | ControlView-Tests |
| 26 | Kacheln, shared/settlementTotals.ts | „auf Mieter umgelegt“ bleibt Kosten brutto; zusätzlich „Umsatzsteuer berechnet“ nur mit USt | unverändert | 6 | settlementTotals-Test |
| 27 | Anschreiben und Druck | Rechnungskopf, Fußnote, Ergebnis netto/Steuer/brutto, Gewerbe ohne Wohnraumnormen | unverändert (Wohnung) | 1, 6 | Nachdruck-Fixture, Safari-Druck |
| 28 | Rechenweg | „darin Umsatzsteuer“ mit Restcent | unverändert | 6 | CalcSteps |
| 29 | Abschließen, Wiederöffnen, Verlauf früherer Abschlüsse | Sperre 6.3; Nummer mit Fassung | unverändert | 6 | closeQuestion-Tests |
| 30 | Rechnung (Abrechnung) und E-Rechnung erzeugen | Abschnitt 8 | nichts | 7 | Gegenprobe mit eigenem Leser, Validator (9) |
| 31 | Dauerrechnung | Druck und E-Rechnung, Hinweis bei Änderung | nichts | 7 | |
| 32 | Kostenvergleich (Seite Übersicht) | Kosten brutto wie heute; Vorjahresvergleich unverändert | unverändert | 6 | settlementOverview-Test |
| 33 | Ergebnis je Mieter (#773) mit CSV | `charge`, Spalten 5.8 | Spalten leer | 6 | export-zusage |
| 34 | Cockpit (Ampeln, nächster Schritt, Demnächst fällig) | Bestätigung des Jahres, Dauerrechnung erneuern, Statement-Sperre | unverändert | 6, 8 | cockpit-Tests |
| 35 | Fristen (Abrechnungsfrist § 556) | bei Gewerbe ohne Wohnraumfrist (Art) | unverändert | 1 | deadlines-Tests |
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

53 Stellen, davon **51 mit Änderung**; ohne Änderung bleiben der Kostenvergleich (32, er zeigt Kosten brutto wie heute) und 53;
für Vermieter ohne Umsatzsteuer sichtbar neu nur 1 (Art), 2 (Frage am Stellplatz), 36 (Zeile 26 für Garagen) und 46 bis 48
(Texte), und Zeile 26 auch nur, wenn er eine Einheit selbst auf „Stellplatz oder Garage“ stellt (der Bestand bleibt „Wohnung“, die Golden-Tests rechnen unverändert). Jede Stelle wird im Integrationslauf (Abschnitt 12) einmal mit und einmal ohne Umsatzsteuer aufgerufen.

## 8. E-Rechnung erzeugen (im selben Vorhaben)

- **Wann Mietfuchs eine E-Rechnung erzeugt**: Abrechnung (und getrennte Heizkostenabrechnung) an einen Mieter mit Option, wenn
  der Gesamtbetrag 250 € übersteigt und der Umsatz nach § 27 Abs. 38 keine sonstige Rechnung mehr erlaubt (Abrechnung 2026 ab
  01.01.2027 immer); Dauerrechnung eines Mieters mit Option bei neuem Vertrag oder geänderten Angaben für Umsätze ab 2028, bei
  Vorjahresumsatz über 800.000 € ab 2027 (Mietfuchs fragt die Grenze nicht ab, sondern bietet die E-Rechnung immer an und nennt
  die Pflicht nach Zeitraum). Nie für Stellplätze an Privatpersonen, Kleinunternehmer und steuerfreie Vermietung.
- **Format**: XRechnung in der Syntax CII (UN/CEFACT), weil der vorhandene Leser CII und UBL liest und Mietfuchs ohne PDF-Bibliothek
  auskommt; eine ZUGFeRD-Datei (PDF/A-3 mit eingebettetem XML, Profil EN 16931) ist die Erweiterung, sobald eine
  lizenzverträgliche Erzeugung von PDF/A-3 da ist (zu prüfen in Schritt 7; „keine bezahlten Abhängigkeiten“). Der Druck liegt
  als inhaltlich identisches Mehrstück bei (UStAE 14c.1 Abs. 4a).
- **Pflichtfelder** (EN 16931, Zuordnung zu § 14 Abs. 4): BT-1 Nummer (5.6), BT-2 Datum, BT-3 Art 380 bzw. 384 bei Berichtigung,
  BT-5 EUR, BT-27/BG-5 Vermieter mit Anschrift, BT-31 USt-IdNr. oder BT-32 Steuernummer (im strukturierten Teil, 14.5 Abs. 9),
  BT-44/BG-8 Mieter mit Anschrift, BG-14 Leistungszeitraum (BT-73/74), Positionen BG-25 je Kostenposition netto (oder eine
  Position „Betriebskosten {Zeitraum}“ mit Anlage), BG-23 je Steuerkategorie: S mit 19 % (bzw. je Satz bei G3), E mit
  Befreiungsgrund „§ 4 Nr. 12 UStG“ für den steuerfreien Teil (E2, G1), BG-22 Summen, **BT-113 „Paid amount“ = Vorauszahlungen
  brutto, BT-22 mit netto und Steuer der Vorauszahlungen** ([BMF-E26] Rn. 3), BT-115 Zahlbetrag (bei Guthaben negativ; ob die
  Geschäftsregeln das zulassen, prüft Schritt 7 am Validator, sonst Gutschrift Art 381), BG-16 Zahlungsweg mit IBAN, ab 2028
  bei Ist-Versteuerung die Angabe nach Nr. 6a als BT-22.
- **Dauerrechnung** als E-Rechnung: Art 380 mit Leistungszeitraum ab Beginn, Nummer `D{n}`, Positionen Kaltmiete und
  Vorauszahlung je Monat netto und Steuer, Kennzeichnung „Dauerrechnung“ (14.5 Abs. 17 Satz 4), optional Vertrag als Anhang.
- **Was das Projekt schon hat**: client/src/eInvoiceXml.ts (Lesen CII/UBL, `vatGroups`, Summen), eInvoicePdf.ts (XML aus PDF),
  eInvoiceView.ts. Neu: Schreiber `server/src/eInvoice/write.ts` (CII), Gegenprobe im Test: erzeugen, mit dem eigenen Leser lesen,
  Felder vergleichen; dazu einmal je Fall die Prüfung mit dem öffentlichen Prüfwerkzeug der Koordinierungsstelle für
  IT-Standards im Review (nicht in CI, kein Netz in Tests); die Geschäftsregeln BR-CO-10 bis BR-CO-16 rechnet ein eigener Test.
- **Was ohne E-Rechnung gedruckt werden darf** und wie die Oberfläche es nennt: Ist eine E-Rechnung geschuldet, heißt der Knopf
  „E-Rechnung herunterladen (XRechnung)“, und der Druck trägt „Die maßgebliche Fassung ist die E-Rechnung Nr. …“. Ohne erzeugte
  E-Rechnung ist das Statement gesperrt (6.3), denn eine sonstige Rechnung nähme dem Mieter den Vorsteuerabzug (UStAE 15.2a Abs. 1).
  Ist keine geschuldet (Kleinbetrag, Stellplatz an Privat, Kleinunternehmer), druckt Mietfuchs die Rechnung auf Papier mit den
  Angaben des § 14 Abs. 4 bzw. § 33 oder § 34a UStDV.
- **Versand** bleibt beim Vermieter (Datei herunterladen, per E-Mail senden); Mietfuchs speichert die erzeugte Datei als Beleg
  der Abrechnung (Uploads, im Backup).

## 9. Arbeitsplan und Auslieferung

**Auslieferung**: Das Vorhaben ist ein eigenes Release **nach dem nächsten**. Es entsteht auf dem Sammelzweig
`feat/gewerbe-umsatzsteuer` (Muster `feat/heizung`): jeder Schritt ein PR gegen diesen Zweig, mit Durchsicht vor dem PR und
vorher rotem Test, `Refs #316` bzw. `Refs #697`. Der Sammelzweig wird nach jedem Merge auf `main` neu aufgesetzt; seine
Migrationsschritte sind unveröffentlicht und werden dabei neu erzeugt (`db:generate`), damit die Kette linear bleibt. **Nach
`main` darf er erst, wenn das nächste Release getaggt ist und alle Schritte samt Integrationsdurchsicht fertig sind**; dann werden
die PRs der Reihe nach auf `main` umgestellt und mit grüner CI gemergt, direkt gefolgt vom Release. Ein Zwischenstand auf `main`
entsteht so nicht; nur verhaltensneutrale Umbauten ohne Migration und ohne sichtbare Änderung (etwa `distributeWithinShares` als
Verallgemeinerung, Golden byte-gleich) dürfen vorher einzeln nach `main`.

Reihenfolge (zuerst die eine Stelle je Regel in shared/, dann die Leser; M14):

| Schritt | Inhalt | Aufwand |
| --- | --- | --- |
| 0 | Nutzung als eine Staffel (5.1), Datenschritt, byte-gleich | M |
| 1 | Art der Einheit (`Unit.kind`, ersetzt `isGarageLike`), Gewerbe-Texte: Anschreiben ohne § 560, Fristen ohne § 556, keine Mieterhöhung, keine § 35a-Bescheinigung, keine verbilligte Vermietung, Zeile 26 an der Art, CO₂ für Nichtwohngebäude belegt (#697 Teil 1) | M |
| 2 | Vorwegabzug je Position (#697 Teil 2), Rechtsprechung im Volltext ins Register | M |
| 3 | Regeln in shared/: Register-Parameter, `vatTreatmentAt`, `monthSoll` brutto mit Steuer, `vatInPaid`, `distributeWithinShares`, `Statement.charge`, Rechnungsnummer | M |
| 4 | Datenmodell und Formulare: Status, Mietverhältnis, Bestätigungen, Absicht, Kostenposition (Steuer, Rechnungsdatum) samt Aufteilen, Rhythmus, Belegbuchung, KI (neues Feld, KI-Prüflauf), E-Rechnung lesen; Verlauf, Backup, Validator | L |
| 5 | Mietkonto, Monate als bezahlt, Kontoauszug (mehrere Mietverhältnisse je IBAN, Sammelüberweisung, Netto/Steuer/Brutto), Kaution, Rückstand | M |
| 6 | Abrechnung: Engine 6.1 bis 6.5, Statement-Sperre, Vorschlag und Übernahme, Anschreiben, Druck, Rechenweg, Kontrollansicht, Kacheln, Kostenvergleich, Ergebnis je Mieter, Exporte, `FrozenExtract` | L (größter Schritt, 60 bis 80 Dateien) |
| 7 | Rechnung und E-Rechnung: Pflichtangaben, Dauerrechnung, XRechnung-Schreiber, Gegenprobe, Validator im Review | L |
| 8 | Steuer: Anlage V 26 bis 28, 79, 83, 84, Einnahmen.csv, Übersicht.csv, Umsatzsteuer.csv, Zahlen für Ihre Umsatzsteuer, Kleinunternehmergrenze, Zahlungen an das Finanzamt mit Teilung je Objekt, Vorsteuer nach Fläche und Absicht | M |
| 9 | Texte: Lexikon, Anleitungen, Hilfe, docs/, CHANGELOG, README | S |
| 10 | Integrationsdurchsicht (Geld, Daten, Recht), Praxislauf, Browserlauf, Bedienläufe, Merge-Reihe | M |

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

Entschieden aus den Quellen: Nebenkosten folgen der Miete (UStAE); netto umlegen (BGH XII ZR 29/24 Rn. 19); ETW brutto (Rn. 31);
brutto verteilen und Steuer innerhalb (6.1, Golden unverändert); Mietkonto brutto, Steuer abgeleitet; Rundung je Rechnung und
Satz; Wechsel nach Monaten (Rz. 24, Auslegung gekennzeichnet); Teiloption nach Fläche (9.1 Abs. 6); „zuzüglich?“ mit „weiß ich
nicht“; § 14c Abs. 1 bzw. Abs. 2; E-Rechnung im Kern (§ 27 Abs. 38 Nr. 1); Vorsteuer Gemeinkosten nach Fläche (15.17 Abs. 7);
Leerstand nach Absicht; Bruchteilsgemeinschaft über „eigener Unternehmer“ am Objekt (2.1 Abs. 2a); Formatkennung 1 mit
Migrationsschritt; Rechnungsnummer abgeleitet (14.5 Abs. 10, 11); Vorwegabzug gehört zum Release.

Wirklich offen (2.10): Zeitraum der Nachzahlung, Umlageanteil als Vorsteuerzuordnung, Zeile 27 bei Rückzahlung, „unmittelbare
Nähe“, Wärme/Wasser/Strom gegen die Verwaltung, Kaution und § 546a, Zeile 26 für Garage als Nebenleistung, § 18 Abs. 2 Satz 6,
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
