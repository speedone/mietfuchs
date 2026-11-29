# Umsatzsteuer bei Stellplatz, Garage und Gewerbe mit Option (#316)

Stand: Entwurf vom 29.11.2026, zur Gegenprüfung (Recht/Steuer und Datenmodell/Bedienung). Kein Code. Grundlage: Issue
#316 samt Gegenprüfung und Nachtrag aus #769, #697 (Gewerbe und Vorwegabzug, `status: needs decision`), #323 (Lexikon
`garageVat`), #220, #698, #91, #773; der Code auf `main` bei 172d69da; Rechtsquellen wie unten, alle abgerufen am
29.11.2026. Formvorlage: `2026-11-12-kontoauszug-design.md`.

Lesehilfe: **Belegt** heißt, die Aussage steht so in der genannten Quelle. **Auslegung** heißt, Mietfuchs leitet sie aus
belegten Sätzen ab; sie steht so im Rechenweg oder Lexikon. **Offen** heißt, keine Quelle entscheidet es; der Entwurf sagt,
was Mietfuchs dann tut.

## 1. Ziel und Abgrenzung

### Ziel

Ein privater Vermieter, der einen Stellplatz oder eine Garage umsatzsteuerpflichtig vermietet oder einen Gewerbemieter
mit Option nach § 9 UStG hat, kann in Mietfuchs:

1. angeben, ob er Kleinunternehmer ist oder Umsatzsteuer abführt (einmal, beim Vermieter),
2. am Mietverhältnis angeben, dass es umsatzsteuerpflichtig ist (Stellplatz an Dritte, Option), mit Datum,
3. das Soll im Mietkonto brutto sehen, „davon Umsatzsteuer“ ausgewiesen, und Eingänge, die Miete und Umsatzsteuer getrennt
   tragen (#769: 50,00 € und 9,50 €), ohne Umweg buchen,
4. eine Betriebskostenabrechnung erstellen, die netto umlegt, die Umsatzsteuer auf den Nettoanteil ausweist, die
   Vorauszahlungen mit ihrer Steuer absetzt und die Angaben einer Rechnung nach § 14 Abs. 4 UStG trägt,
5. in der Steuerübersicht die Zeilen 26, 27, 28, 79 und 84 der Anlage V gefüllt sehen,
6. eine Übersicht „Zahlen für Ihre Umsatzsteuer“ bekommen, mit der er oder sein Steuerberater Voranmeldung und
   Jahreserklärung füllt,
7. ab der letzten Stufe die Abrechnung an einen Unternehmer als E-Rechnung erzeugen, rechtzeitig vor der Pflicht ab
   01.01.2028.

**Wer keine Umsatzsteuer hat, merkt nichts.** Die Voreinstellung „keine umsatzsteuerpflichtige Vermietung“ ergibt das
heutige Verhalten; keine neue Frage erscheint, bevor jemand sie beim Vermieter oder an einem Stellplatz selbst aufruft;
Golden-Tests (settlement-golden, tax-golden, tax-received-golden, period-golden, heating-golden) bleiben centgenau grün.

### Ausdrücklich nicht

- **Keine Umsatzsteuer-Voranmeldung, keine Jahreserklärung, keine Übermittlung an ELSTER**, keine Buchführung, kein
  Kontenrahmen. Mietfuchs liefert Zahlen aus dem, was in Mietfuchs steht, mit dem Satz, was fehlt.
- **Keine Verwaltung für Dritte** (§ 34c GewO, #91).
- Keine Berichtigung des Vorsteuerabzugs nach § 15a UStG (nur Hinweis, wenn eine Einheit von Option zu steuerfrei
  wechselt); keine Vorsteuer aus Anschaffung oder Herstellung des Gebäudes (nur Hinweis, dass sie nicht über die
  Abschreibung läuft, § 9b EStG).
- Kein Mieterstrom und keine eigene Lieferung von Heizgas oder Heizöl durch den Vermieter (eigenständige Lieferungen,
  BFH XI R 8/21; UStAE 4.12.1 Abs. 5 Satz 5); Lexikon nennt das.
- Keine kurzfristige Beherbergung (§ 4 Nr. 12 Satz 2, § 12 Abs. 2 Nr. 11 UStG), keine Betriebsvorrichtungen.
- Keine Umsätze außerhalb der Vermietung (Photovoltaik, Nebentätigkeit). Sie zählen für die Kleinunternehmergrenze; der
  Vermieter trägt sie als eine Zahl je Jahr ein (Fall F), mehr nicht.

### Verhältnis zu anderen Issues

- **#697 Gewerbe als Nutzungsart, Vorwegabzug.** Ein Mieter mit Option ist immer gewerblich oder freiberuflich (§ 9
  Abs. 1: Leistung an einen Unternehmer für dessen Unternehmen). Stufe 2 braucht deshalb den **ersten Teil von #697**:
  Nutzungsart „Gewerbe“ an der Einheit (Bezeichnung Nutzfläche, keine Personenzahl-Warnung, Anschreiben ohne § 560 BGB,
  keine Mieterhöhung nach §§ 558 ff., keine Bescheinigung nach § 35a). Der **Vorwegabzug** ist davon unabhängig und
  wirkt nur über die Verteilung; Fall C rechnet beide Varianten. Empfehlung: #697 wird mit „Teil 1 vor Stufe 2,
  Vorwegabzug eigenständig“ entschieden; die Zielbildfrage beantwortet #91 („Wohnhaus mit Laden ist verbreitet“).
- **#220 Zahlungsdatum.** Für die Vorsteuer zählt nicht die Zahlung, sondern Leistung und Rechnung (§ 15 Abs. 1 Satz 1
  Nr. 1 UStG), ab Rechnungen nach dem 31.12.2027 bei Leistungen eines Ist-Versteuerers die Zahlung (§ 15 Abs. 1 Satz 1
  Nr. 1 Satz 2 n. F., JStG 2024 Art. 27). Die Übersicht „Zahlen für Ihre Umsatzsteuer“ ordnet die Vorsteuer deshalb nach
  dem Rechnungsdatum der Kostenposition, nicht nach `paidOn`; die Anlage V ordnet sie wie jede Werbungskosten nach dem
  Abfluss (bestehend, outflow.ts). #220 bleibt unberührt.
- **#698 § 35a EStG.** Gegenstandslos für Gewerbemieter; Stufe 2 druckt die Bescheinigung für Mietverhältnisse mit
  Nutzungsart Gewerbe nicht (gehört zu #697 Teil 1).
- **#141 Schlüssel merken.** Die neue Angabe „enthaltene Umsatzsteuer“ an der Kostenposition wird beim Übernehmen aus dem
  Vorjahr nicht übernommen (wie Betrag und Lohnanteil, carryOver.ts).
- **#773 Auswertung je Mieter.** Die Liste zeigt bei umsatzsteuerpflichtigen Mietverhältnissen Nachzahlung oder Guthaben
  brutto und daneben „davon Umsatzsteuer“ (Abschnitt 4).
- **#312, #323** sind erledigt; dieser Entwurf baut auf `income.received` und dem Lexikon `garageVat` auf.

## 2. Rechtslage

Fundstellen, alle abgerufen am 29.11.2026:

- [G-UStG] Umsatzsteuergesetz, https://www.gesetze-im-internet.de/ustg_1980/ (Paragraphen `__4.html`, `__9.html`,
  `__10.html`, `__12.html`, `__13.html`, `__14.html`, `__14c.html`, `__15.html`, `__15a.html`, `__17.html`, `__18.html`,
  `__19.html`, `__20.html`, `__27.html`).
- [G-UStDV] https://www.gesetze-im-internet.de/ustdv_1980/ (`__31.html`, `__33.html`, `__34a.html`, `__44.html`, `__46.html`).
- [G-EStG] https://www.gesetze-im-internet.de/estg/__9b.html, `__11.html`.
- [UStAE] Umsatzsteuer-Anwendungserlass, konsolidierte Fassung des BMF, Stand 13.11.2026,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-aktuell.pdf
  (Abschnitte 1.3, 3.10, 4.12.1, 4.12.2, 9.1, 9.2, 10.1, 15.17, 19.1 bis 19.3 darin gelesen); für 13.1, 13.4, 13.5,
  14.1, 14.5, 14.8, 17.1 die Fassung zum 31.12.2025,
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/Umsatzsteuer-Anwendungserlass-31-12-2025.pdf
  (vor der Umsetzung an der Fassung 13.11.2026 gegenlesen, siehe Liste der offenen Punkte).
- [BMF-E25] BMF-Schreiben vom 15.10.2025, III C 2 - S 7287-a/00019/007/243, BStBl I S. 1806 (E-Rechnung),
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf
- [BMF-E26] BMF-Schreiben vom 15.10.2026, III C 5 - S 7287-a/00019/021/017 (ergänzende Regelungen E-Rechnung),
  https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html
  (gelesen in einer textgleichen Kopie eines Spitzenverbands, weil das Original-PDF nicht lud).
- [BMF-FAQ] Fragen und Antworten zur E-Rechnung, Stand 29.10.2026, https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html
- [BMF-2020] BMF-Schreiben vom 30.06.2020, III C 2 - S 7030/20/10009 :004, BStBl I S. 584 (Senkung auf 16 %), gelesen in
  einer Kopie, weil der Link des BMF 404 lieferte.
- [BGH-29/24] BGH, Urteil vom 15.01.2025, XII ZR 29/24; [BGH-6/20] BGH, Urteil vom 30.09.2020, XII ZR 6/20 (beide in
  Wiedergaben gelesen, nicht im Volltext der Gerichtsdatenbank; vor der Umsetzung im Volltext gegenlesen).
- [BFH] V R 15/21 vom 07.12.2023 und XI R 8/21 vom 17.07.2024 im Volltext auf bundesfinanzhof.de; V R 41/19 vom
  10.12.2020 und XI R 31/09 vom 10.08.2016 nur in nichtamtlichen Wiedergaben.
- [EuGH] C-42/14 vom 16.04.2015, C-173/88 vom 13.07.1989, C-332/14 vom 09.06.2016: **nicht im Original gelesen**
  (curia.europa.eu und EUR-Lex lieferten keinen Text); zitiert nur, wie BFH und Wiedergaben sie zitieren.
- [EStH] H 9b und H 11 EStH 2024, https://esth.bundesfinanzministerium.de/esth/2024/
- [AnlV25] Vordruck Anlage V 2025 („2025AnlV101 - September 2025 -“),
  https://www.finanzamt.nrw.de/dokumente/anlage-v-einkuenfte-aus-vermietungverpachtung-bebauter-grundstuecke-2025; die
  Anleitung 2025 war amtlich nicht zu bekommen, gelesen ist die Anleitung 2024 in einer privaten Kopie (wie schon in
  client/src/anlageV.ts).
- [JStG24] Jahressteuergesetz 2024 vom 02.12.2024, BGBl. 2024 I Nr. 387, Art. 25 (§ 19) und Art. 27 (in Kraft
  01.01.2028), Wortlaut in einer konsolidierten Wiedergabe.

### 2.1 Befreiung der Vermietung und ihre Ausnahmen

- **Grundsatz**: Steuerfrei ist „die Vermietung und die Verpachtung von Grundstücken“ (§ 4 Nr. 12 Satz 1 Buchst. a
  UStG). Das gilt für Wohnungen **und** für Gewerberäume; ein Laden ohne Option ist steuerfrei.
- **Ausnahmen** (§ 4 Nr. 12 Satz 2): „Nicht befreit sind … die Vermietung von Plätzen für das Abstellen von Fahrzeugen“,
  die kurzfristige Beherbergung, Campingplätze und Betriebsvorrichtungen. Zu Betriebsvorrichtungen als Nebenleistung
  neu BMF-Schreiben vom 19.10.2026 (UStAE 4.12.10, nach BFH V R 7/23; für Mietfuchs ohne Folge).
- **Steuersatz**: 19 % (§ 12 Abs. 1). Der gesondert vereinbarte Stellplatz ist auch bei Beherbergung nicht ermäßigt
  (UStAE 12.16 Abs. 5). Mietfuchs braucht nur den Regelsatz; das Register führt ihn schon (`ustg.standard-rate`, mit
  16 % vom 01.07. bis 31.12.2020).
- **Stellplatz als Nebenleistung zur Wohnung**: steuerfrei, „wenn sie eine Nebenleistung zu einer steuerfreien Leistung,
  insbesondere zu einer steuerfreien Grundstücksvermietung … ist“; getrennte Verträge sind unschädlich, „Beide Verträge
  müssen aber zwischen denselben Vertragspartnern abgeschlossen sein. Die Verträge können jedoch zu unterschiedlichen
  Zeiten zu Stande kommen.“ Erforderlich ist ein räumlicher Zusammenhang: „Teil eines einheitlichen Gebäudekomplexes
  oder … in unmittelbarer Nähe des Grundstücks“ (UStAE 4.12.2 Abs. 3 Sätze 4 bis 9). Beispiel 3: mietet der Sohn des
  Wohnungsmieters, ist es eine „eigenständige steuerpflichtige Leistung“. Rechtsprechung: BFH V R 41/19 (Rz. 17, mit EuGH
  C-173/88: „ein und desselben Gebäudekomplexes“, „ein und demselben Vermieter an ein und denselben Mieter“).
  **Ein zeitlicher Zusammenhang wird nicht verlangt** (das Issue vermutete ihn; berichtigt).
- **Fall aus #769** (Wohnung in Objekt X, Stellplatz desselben Vermieters in einem entfernten Objekt Y): kein
  Gebäudekomplex, keine unmittelbare Nähe, also steuerpflichtig zu 19 %, sofern der Vermieter nicht Kleinunternehmer
  ist. **Offen**: Eine Entfernung, ab der die „unmittelbare Nähe“ endet, nennt keine Quelle. Mietfuchs entscheidet das
  nicht, es fragt den Vermieter und gibt einen Hinweis (Abschnitt 4, `vat.parking-with-home`).

### 2.2 Option nach § 9 UStG und Folgen für die Nebenkosten

- **Voraussetzungen**: Der Umsatz geht „an einen anderen Unternehmer für dessen Unternehmen“ (§ 9 Abs. 1), und bei
  Grundstücken nur, „soweit der Leistungsempfänger das Grundstück ausschließlich für Umsätze verwendet oder zu verwenden
  beabsichtigt, die den Vorsteuerabzug nicht ausschließen. Der Unternehmer hat die Voraussetzungen nachzuweisen.“ (§ 9
  Abs. 2). Bagatellgrenze: zulässig, wenn die Steuer auf die Miete „höchstens zu 5 % vom Vorsteuerabzug ausgeschlossen
  wäre“ (UStAE 9.2 Abs. 3). Keine Option an Bank, Arzt oder Gemeinde, wohl an einen Rechtsanwalt (UStAE 9.2 Beispiel 4);
  keine Option, wenn der Mieter Kleinunternehmer ist (UStAE 9.2 Abs. 2 Satz 3).
- **Altbauten** (§ 27 Abs. 2): § 9 Abs. 2 gilt nicht für Gebäude, die anderen unternehmerischen Zwecken dienen, vor dem
  01.01.1998 fertiggestellt wurden und mit deren Errichtung vor dem 11.11.1993 begonnen wurde (bei Wohnzwecken: vor dem
  01.04.1985 fertig, Beginn vor dem 01.06.1984). Dort genügt § 9 Abs. 1. Mietfuchs fragt das nicht ab: Es ändert nur, ob
  die Bestätigung nach § 9 Abs. 2 nötig ist, und der Hinweis `vat.option-unconfirmed` nennt die Ausnahme.
- **Je Fläche**: Jeder „selbständig nutzbare Grundstücksteil“ wird gesondert beurteilt (UStAE 9.2 Abs. 1); Teiloption
  ist zulässig, aber „nach räumlichen Gesichtspunkten (nicht dagegen eine bloße quotale Aufteilung)“ (UStAE 9.1 Abs. 6).
- **Form, Zeitpunkt, Rücknahme**: formfrei, regelmäßig durch Abrechnung mit gesondertem Steuerausweis; Erklärung und
  Rücknahme zulässig, solange die Festsetzung für das Jahr anfechtbar oder nach § 164 AO änderbar ist (UStAE 9.1 Abs. 3
  mit BFH V R 6/12, V R 7/12); nach Rücknahme entfällt die Steuer nur mit berichtigten Rechnungen (UStAE 9.1 Abs. 4).
  **Eine gesetzliche Mindestbindung gibt es nicht**; praktisch bindet § 15a (Berichtigungszeitraum bei Grundstücken zehn
  Jahre, § 15a Abs. 1 Satz 2; Bagatellgrenzen § 44 UStDV: 1.000 € Vorsteuer, Änderung unter zehn Prozentpunkten).
- **Kleinunternehmer können nicht optieren**: § 19 Abs. 1 Satz 2 schließt „die Vorschriften … über den Verzicht auf
  Steuerbefreiungen (§ 9)“ aus; UStAE 9.1 Abs. 2 Satz 1. Erst der Verzicht nach § 19 Abs. 3 öffnet die Option.
- **Nebenkosten teilen das Schicksal der Miete**: „Als Nebenleistungen sind in der Regel die Lieferung von Wärme, die
  Versorgung mit Wasser, auch mit Warmwasser, … die Flur- und Treppenreinigung, die Treppenbeleuchtung, die Lieferung von
  Strom sowie die Bereitstellung von Internet- und/oder TV-Anschluss durch den Vermieter anzusehen“ (UStAE 4.12.1 Abs. 5
  Satz 3; Abs. 6 ist gestrichen); „Nebenleistungen teilen umsatzsteuerrechtlich das Schicksal der Hauptleistung … auch
  dann, wenn für die Nebenleistung ein besonderes Entgelt verlangt und entrichtet wird“ (UStAE 3.10 Abs. 5). Ausnahme:
  „Keine Nebenleistungen sind die Lieferungen von Heizgas und Heizöl“ (4.12.1 Abs. 5 Satz 5), also wenn der Vermieter
  den Brennstoff selbst liefert, nicht wenn er heizt.
- **Rechtsprechung dagegen**: EuGH C-42/14 lässt bei Wahl des Lieferanten oder verbrauchsabhängiger Abrechnung getrennte
  Leistungen zu (Rz. 39, wiedergegeben in BFH XI R 8/21); BFH V R 37/14 Rz. 19 ebenso für Wasser, Strom, Wärme mit
  Einzelzählern; BFH XI R 8/21 entschied es für Mieterstrom; BFH V R 15/21 ließ es für Wärme ausdrücklich offen. Der UStAE
  vom 13.11.2026 zitiert weder C-42/14 noch XI R 8/21 und führt Strom weiter als Nebenleistung.
- **Folge für Mietfuchs, entschieden nach UStAE**: Beim Mieter mit Option sind alle umgelegten Kosten steuerpflichtig zum
  Satz der Miete; beim Wohnungsmieter und beim Gewerbemieter ohne Option sind sie steuerfrei. Dass ein Vermieter sich auf
  die Rechtsprechung beruft und Wärme oder Wasser an Wohnungsmieter steuerpflichtig liefert, unterstützt Mietfuchs nicht;
  das Lexikon nennt es als Frage für den Steuerberater. **Offen** bleibt, ob die Verwaltung ihre Linie ändert; die
  jährliche Durchsicht (#110) prüft 4.12.1 Abs. 5.

### 2.3 Betriebskostenabrechnung mit Umsatzsteuer

- **Bemessungsgrundlage**: Entgelt ist alles, was der Empfänger aufwendet (§ 10 Abs. 1 Satz 2), auch „Nebenkosten des
  Leistenden, die er vom Leistungsempfänger einfordert“ (UStAE 10.1 Abs. 3 Satz 2). Betriebskosten sind „Bestandteil des
  steuerbaren Entgelts“ und „keine sogenannten durchlaufenden Posten“ ([BGH-29/24] Rn. 13). **Die Steuer fällt auf alle
  umgelegten Kosten**, auch Grundsteuer und Versicherung: „Die Steuerpflicht entfällt mithin nicht anteilig insoweit, als
  einzelne Nebenkosten nicht mit Vorsteuern vorbelastet sind.“ ([BGH-6/20] Rn. 14).
- **Netto umlegen**: Der optierende Vermieter muss Kosten, auf die er selbst Umsatzsteuer gezahlt hat, „jeweils
  vollständig von darin enthaltenen Umsatzsteueranteilen befreien“ ([BGH-29/24] Rn. 19) und schlägt die Steuer auf die
  Summe. Brutto umlegen und zusätzlich Steuer berechnen ist unzulässig. **Ausnahme Eigentumswohnung**: die Beträge der
  Hausgeldabrechnung werden brutto umgelegt, wenn die Gemeinschaft nicht optiert hat, denn dann gibt es keine Vorsteuer;
  darauf kommt die Steuer (Rn. 20, 23).
- **Nur wenn vereinbart**: Der Mieter schuldet die Umsatzsteuer auf Miete und Nebenkosten, wenn die Parteien es vereinbart
  haben ([BGH-29/24] Rn. 12; bei „Grundmiete zzgl. USt“ ergab ergänzende Auslegung die Steuer auch auf die Nebenkosten,
  [BGH-6/20] Rn. 9). Ist ohne Steuer vereinbart, ist der Betrag „in Entgelt und darauf entfallende Umsatzsteuer
  aufzuteilen“ (UStAE 10.1 Abs. 3 Satz 4): Die Steuer steckt dann im vereinbarten Betrag. Mietfuchs fragt deshalb, ob
  „zuzüglich Umsatzsteuer“ vereinbart ist.
- **Entstehung**: Sollversteuerung mit Ablauf des Voranmeldungszeitraums der Leistung (§ 13 Abs. 1 Nr. 1 Buchst. a Satz 1),
  „Das gilt auch für Teilleistungen“ (Satz 2); die monatliche Miete ist Teilleistung (UStAE 13.4 Beispiel 1). Vor der
  Leistung vereinnahmte Vorauszahlungen versteuern sich mit Ablauf des Zeitraums der Vereinnahmung (Satz 4; UStAE 13.5
  Abs. 1). Istversteuerung auf Antrag bei Vorjahresumsatz bis 800.000 € (§ 20 Satz 1 Nr. 1). Ab Rechnungen nach dem
  31.12.2027 muss eine Rechnung des Ist-Versteuerers „Versteuerung nach vereinnahmten Entgelten“ angeben (§ 14 Abs. 4
  Satz 1 Nr. 6a n. F., [JStG24] Art. 27).
- **Steuersatz und Zeitpunkt der Nebenkosten**: „Bei der Abrechnung von Nebenleistungen, für die ein anderer
  Abrechnungszeitraum als für die Hauptleistung vereinbart ist, richtet sich die Anwendung des zutreffenden
  Umsatzsteuersatzes nach dem Zeitpunkt der Ausführung der jeweiligen Hauptleistung (z. B. monatlicher Zins … mit
  monatlichem Abschlag für die Nebenleistungen und jährlicher Abrechnung der Nebenleistungen)“ ([BMF-2020] Rz. 24).
  **Auslegung** für Mietfuchs: Die Nebenkosten eines Jahres gehören zu den Monaten der Miete; wechselt im Zeitraum der
  Satz oder die Steuerpflicht (Option beginnt, endet), werden die Kosten nach den Tagen des Mietverhältnisses auf die
  Abschnitte geteilt (wie bei jeder Staffel in Mietfuchs). Ein Jahressatz für die ganze Abrechnung wäre falsch.
- **Abrechnungsspitze**: Ändert sich die Bemessungsgrundlage, wird für den Zeitraum berichtigt, „in dem die Änderung der
  Bemessungsgrundlage eingetreten ist“ (§ 17 Abs. 1 Satz 8; UStAE 17.1 Abs. 2). **Offen**: Ob Nachzahlung und Guthaben
  zusätzliches Entgelt der Monats-Teilleistungen sind (dann § 17 im Zeitraum der Abrechnung) oder anders zu behandeln
  sind, regelt keine gefundene Stelle (UStAE 13.1, 13.4, 13.5, 17.1 kennen das Wort Betriebskosten nicht). Mietfuchs
  nennt die Steuer der Spitze mit dem Datum der Abrechnung und bei Ist-Versteuerung mit dem Datum der Zahlung und
  behauptet keinen Zeitraum.
- **Die Abrechnung als Rechnung**: Rechnung ist jedes Dokument, mit dem über eine Leistung abgerechnet wird (§ 14 Abs. 1
  Satz 1); eine Abrechnung mit Steuerausweis an den optierten Mieter ist danach eine (Auslegung aus dem Wortlaut, keine
  Verwaltungsstelle sagt es ausdrücklich). Pflichtangaben (§ 14 Abs. 4 Satz 1 Nr. 1 bis 10): Name und Anschrift beider
  Seiten; Steuernummer oder USt-IdNr. des Vermieters; Ausstellungsdatum; fortlaufende, einmalig vergebene Nummer; Art und
  Umfang der Leistung; Zeitpunkt bzw. Zeitraum der Leistung; Entgelt nach Steuersätzen; Steuersatz und Steuerbetrag;
  bei Leistungen an Nichtunternehmer im Zusammenhang mit einem Grundstück der Hinweis auf die Aufbewahrungspflicht
  (§ 14 Abs. 4 Nr. 9 mit § 14b Abs. 1 Satz 5).
- **Vorauszahlungen absetzen** (§ 14 Abs. 5 Satz 2; UStAE 14.8 Abs. 7): in der Endrechnung die vereinnahmten Teilentgelte
  und die Steuer darauf, bei mehreren Anzahlungen als Summe; wahlweise brutto abgesetzt mit zusätzlich angegebener Steuer.
- **Dauerrechnung**: Ein Vertrag mit den Angaben des § 14 Abs. 4 ist Rechnung (UStAE 14.1 Abs. 17 Satz 1); fehlt der
  Zeitraum, genügen die Zahlungsbelege (Abs. 18 Satz 1); als Nummer genügt eine Objekt-, Wohnungs- oder Mieternummer
  (UStAE 14.5 Abs. 12).
- **Rechnungspflicht**: binnen sechs Monaten, außer bei nach § 4 Nr. 8 bis 29 steuerfreien Umsätzen (§ 14 Abs. 2 Satz 2);
  an Unternehmer als E-Rechnung (Nr. 1); an andere bei steuerpflichtigen Grundstücksleistungen (Nr. 3). Dass der
  Stellplatz an eine Privatperson darunter fällt, ist **Auslegung** (Stellplatz als Grundstücksleistung, UStAE 3a.3
  Abs. 4 Satz 4 Nr. 2; steuerpflichtig nach 4.12.2 Abs. 1).
- **Kleinbetragsrechnung** (§ 33 UStDV): bis 250 € brutto genügen Name und Anschrift des Leistenden, Datum, Art der
  Leistung, Bruttobetrag und Steuersatz; immer als sonstige Rechnung zulässig.
- **Rundung**: Der Steuerbetrag ist „nach Cent genau“ zu berechnen und kaufmännisch zu runden (UStAE 14.5 Abs. 20; [BMF-E26]
  Rn. 17). Ob je Position oder je Rechnung gerundet wird, regelt keine Stelle; § 14 Abs. 4 Nr. 8 spricht vom Steuerbetrag
  „auf das Entgelt“. Mietfuchs rundet **einmal je Rechnung und Steuersatz** (Auslegung).
- **Unrichtiger und unberechtigter Ausweis** (§ 14c): Wer mehr ausweist, als er schuldet, „schuldet er auch den
  Mehrbetrag“ (Abs. 1); wer nicht berechtigt ist, „schuldet den ausgewiesenen Betrag“ (Abs. 2), Berichtigung nur auf
  Antrag mit Zustimmung des Finanzamts. Der Kleinunternehmer fällt unter Abs. 2. **Offen**: ob die Steuer auf eine
  steuerfreie Vermietung bei unwirksamer Option unter Abs. 1 oder Abs. 2 fällt; für Mietfuchs gleich, denn in beiden
  Fällen schuldet der Vermieter den ausgewiesenen Betrag, und der Mieter darf ihn nicht abziehen.

**E-Rechnung**

- **Pflicht**: zwischen inländischen Unternehmern als E-Rechnung im Format nach EN 16931 (§ 14 Abs. 1 Satz 3 und 6,
  Abs. 2 Satz 2 Nr. 1), nicht für nach § 4 Nr. 8 bis 29 steuerfreie Umsätze; ausdrücklich auch bei Steuerpflicht „aufgrund
  einer Option (§ 9 Absatz 1 UStG)“ ([BMF-E25], Abschnitt zu den Ausnahmen). Nicht an Endverbraucher ([BMF-FAQ] Frage 4).
- **Übergang** (§ 27 Abs. 38): Für Umsätze 2025 und 2026 ist bis 31.12.2026 eine sonstige Rechnung zulässig; für Umsätze
  2027 bis 31.12.2027 nur bei Vorjahresumsatz bis 800.000 € (Nr. 2) oder per EDI mit Zustimmung (Nr. 3); ab 2028 kein
  Übergang. **Folge**: Die Betriebskostenabrechnung 2027, ausgestellt 2028, an einen Mieter mit Option muss eine
  E-Rechnung sein. Das ist der Termin für Stufe 4.
- **Dauerrechnung**: Zulässig als sonstige Rechnung erteilte Dauerrechnungen brauchen keine zusätzliche E-Rechnung,
  „solange sich die Rechnungsangaben nicht ändern“ (UStAE 14.1 Abs. 19 Satz 4 i. d. F. [BMF-E25]); bei Änderung (Fußnote:
  „z. B. bei einer Mieterhöhung“) einmalig eine E-Rechnung mit dem Vertrag als Anhang (Abs. 19 Satz 1, 3).
- **Endabrechnung**: Bis 30.06.2030 dürfen die abgesetzten Teilentgelte als Summe im strukturierten Teil stehen, die
  Einzelheiten im Freitext BT-22 ([BMF-E26] Rn. 2).
- **Formate**: XRechnung, ZUGFeRD ab 2.0.1 außer MINIMUM und BASIC-WL (UStAE 14.1 Abs. 14 Satz 4; [BMF-FAQ] Frage 7).
- **Kleinunternehmer und Kleinbeträge**: immer sonstige Rechnung zulässig (§ 34a UStDV letzter Satz; § 33 Satz 4 UStDV;
  [BMF-E25] Rn. 22); empfangen müssen auch sie können.
- **Wohnungseigentümergemeinschaft**: kommt in [BMF-E25] und [BMF-E26] nicht vor; das Schreiben vom 15.10.2024 ist nicht
  gelesen. Für Mietfuchs ohne Folge (die Gemeinschaft stellt aus, nicht der Vermieter).

### 2.4 Kleinunternehmer (§ 19 UStG ab 01.01.2025)

- Umsätze sind steuerfrei, „wenn der Gesamtumsatz nach Absatz 2 im vorangegangenen Kalenderjahr 25 000 Euro nicht
  überschritten hat und im laufenden Kalenderjahr 100 000 Euro nicht überschreitet“ (Abs. 1 Satz 1). Schon „der Umsatz,
  mit dem diese Grenze überschritten wird“, ist nicht mehr frei (UStAE 19.1 Abs. 2 Satz 4).
- **Gesamtumsatz** ist die „nach vereinnahmten Entgelten berechnete Summe der … steuerbaren Umsätze … abzüglich“ der nach
  § 4 Nr. 11 bis 29 steuerfreien (Abs. 2 Satz 1 Nr. 1). Die steuerfreie Wohnungs- und Gewerbemiete zählt nicht, der
  steuerpflichtige Stellplatz zählt mit, ebenso die Einspeisung aus Photovoltaik (eine Lieferung an den Netzbetreiber,
  UStAE 2.5 Abs. 4 Satz 3; dass sie zählt, ist Auslegung aus § 19 Abs. 2, eine ausdrückliche Stelle fehlt). Umsätze mit
  Anlagevermögen bleiben außer Ansatz (Abs. 2 Satz 2).
- **Verzicht** (Abs. 3): bis Ende Februar des übernächsten Jahres, „unwiderruflich“, wirkt ab Beginn des Jahres und
  „bindet den Unternehmer mindestens für fünf Kalenderjahre“; nach fünf Jahren keine neue Frist (UStAE 19.3 Abs. 4).
- **Rechnung** (§ 34a UStDV): Name und Anschrift beider Seiten, Steuernummer oder USt-IdNr. oder Kleinunternehmer-IdNr.,
  Datum, Art der Leistung, „das Entgelt … in einer Summe mit einem Hinweis darauf, dass für die Lieferung oder sonstige
  Leistung die Steuerbefreiung für Kleinunternehmer gilt“.
- **Im Register schon**: `ustg.small-business` (Grenzen 25.000/100.000 ab 2025, geprüft 24.10.2026), nur für Texte.
  **Fehlt**: die Folgen (kein Ausweis, keine Option), der Gesamtumsatz und der Hinweis auf der Rechnung. Eine Änderung
  zum 01.01.2027 wurde nicht gefunden (Bundesgesetzblatt nicht vollständig durchgesehen).
- **Wer ist der Unternehmer?** Eine Bruchteilsgemeinschaft (Eheleute als Miteigentümer) ist nach BFH V R 65/17 vom
  22.11.2018 kein Unternehmer, die Gemeinschafter sind es je für ihren Anteil; UStAE 2.1 Abs. 2 sieht es weiter anders
  (nur in Wiedergaben gelesen). **Offen**; Mietfuchs behandelt „den Vermieter laut Objekt“ als einen Unternehmer und sagt
  im Lexikon, dass Miteigentum anders zu beurteilen sein kann.

### 2.5 Vorsteuer auf der Kostenseite

- Abziehbar ist die Steuer für Leistungen „für sein Unternehmen“ mit Rechnung (§ 15 Abs. 1 Satz 1 Nr. 1); ausgeschlossen,
  soweit für steuerfreie Umsätze verwendet (Abs. 2 Satz 1 Nr. 1); bei gemischter Verwendung „ist der Teil … nicht
  abziehbar, der den zum Ausschluss vom Vorsteuerabzug führenden Umsätzen wirtschaftlich zuzuordnen ist“, durch
  sachgerechte Schätzung, Umsatzschlüssel nur ohne präzisere Methode (Abs. 4 Satz 1 bis 3).
- **Erst direkt zuordnen**, dann aufteilen (UStAE 15.17 Abs. 2 Satz 2), „nach dem Prinzip der wirtschaftlichen Zurechnung
  durch die sog. gegenständliche Zuordnung oder nach Kostenzurechnungsgesichtspunkten“ (Abs. 2 Satz 6). Für Erhaltung
  und Gebrauch „kann sich [der Umfang] … danach richten, für welchen Nutzungsbereich … die Aufwendungen vorgenommen
  werden“ (Abs. 5 Satz 4); Beispiele in Abs. 8: Anstrich der vermieteten Räume voll, Fassade nach Schlüssel. Für
  Anschaffung und Herstellung keine direkte Zuordnung, sondern die Verwendung des ganzen Gebäudes, in der Regel nach dem
  objektbezogenen **Flächenschlüssel** (Abs. 7 Nr. 1; BFH XI R 31/09; EuGH C-332/14 Rn. 26 ff. in Wiedergabe).
- **Folge für Mietfuchs (Auslegung)**: Die Vorsteuer einer umgelegten Position ist im Umfang des Anteils, der einem
  steuerpflichtigen Mietverhältnis umgelegt wird, diesem direkt zuzuordnen (Kostenzurechnung, Abs. 2 Satz 6): Sie geht in
  das Entgelt dieser steuerpflichtigen Leistung ein. Der Rest (Anteile der Wohnungen, Leerstand, Eigennutzung, nicht
  Umlagefähiges des ganzen Hauses) wird nach § 15 Abs. 4 mit dem Flächenschlüssel geteilt; was nur eine Einheit betrifft,
  wird ihr zugeordnet. **Offen**: Ob der mietrechtliche Umlageschlüssel (etwa nach Personen oder Verbrauch) als direkte
  Zuordnung anerkannt wird, belegt keine gefundene Stelle. Im Beispiel (Fall C) ergeben beide Wege dieselbe Zahl, weil
  dort nach Fläche umgelegt wird; die Übersicht zeigt beide, wenn sie abweichen.
- **Zivilrechtliche Folge**: Netto auf den optierten Mieter, brutto auf die Wohnungen (2.3, [BGH-29/24] Rn. 19). Ein Beleg
  hat also je Empfänger verschiedene Bemessung.
- **§ 15a**: nur Hinweis bei einem Wechsel von Option zu steuerfrei oder von Gewerbe zu Wohnen (zehn Jahre bei
  Grundstücken; § 44 UStDV).

### 2.6 Einkommensteuer, Anlage V

- Vereinnahmte Umsatzsteuer (geschuldete und vom Finanzamt erstattete) ist Einnahme im Jahr des Zuflusses; verausgabte
  (gezahlte Vorsteuer und an das Finanzamt abgeführte) ist Werbungskosten im Jahr der Zahlung ([EStH] H 9b, mit BFH
  VIII R 6/79); Umsatzsteuer-Vorauszahlungen sind regelmäßig wiederkehrende Ausgaben, Zehn-Tage-Regel mit Fälligkeit und
  Zahlung in der kurzen Zeit ([EStH] H 11; BFH X R 44/16). Abziehbare Vorsteuer gehört nicht zu den Anschaffungs- oder
  Herstellungskosten (§ 9b Abs. 1 EStG).
- **Zeilen im Vordruck 2025** ([AnlV25], selbst gelesen von der Recherche):

  | Zeile | Kz. | Text |
  | --- | --- | --- |
  | 13 bis 18 | | Mieten „ohne Umlagen / ohne Umsatzsteuer“ |
  | 20 bis 23 | | Umlagen (ebenso ohne Umsatzsteuer, Auslegung aus der Überschrift) |
  | 26 | 07 | „Einnahmen aus Vermietung von Garagen, Werbeflächen, Grund und Boden für Kioske usw.“ |
  | 27 | 09 | „Vereinnahmte Umsatzsteuer“ |
  | 28 | 10 | „Vom Finanzamt erstattete und ggf. verrechnete Umsatzsteuer“ |
  | 79 | 58 | „Nur bei umsatzsteuerpflichtiger Vermietung: an das Finanzamt gezahlte und ggf. verrechnete Umsatzsteuer - durch direkte Zuordnung ermittelt“ |
  | 83 | | „Summe der Werbungskosten“ |
  | 84 | 59 | „Nur bei umsatzsteuerpflichtiger Vermietung: in den Werbungskosten laut Zeile 83 enthaltene abziehbare Vorsteuerbeträge“ |

  Die Gegenprüfung in #316 (27, 79, 84) stimmt; 28 kommt dazu. Zeile 84 zeigt: Werbungskosten werden **brutto**
  eingetragen, die abziehbare Vorsteuer nur nachrichtlich. Das passt zu Mietfuchs, das Kosten wie gezahlt führt.
  `anlageVLines(2025)` führt heute 26 (`garages`) und die Werbungskosten bis 78; 27, 28, 79, 83 und 84 trägt Stufe 1 bzw.
  3 nach (mit Fundstelle im Kopf von client/src/anlageV.ts). **Vordruck 2026 nicht belegt**: bis 29.11.2026 nicht amtlich
  abrufbar; die Zeilen 2026 kommen erst nach dem Lesen ins Register (Regel aus anlageV.ts: ein nicht gelesenes Jahr ist
  `null`).
- **Offen**: wie eine an den Mieter zurückgezahlte Umsatzsteuer (Guthaben) einzutragen ist, als Minderung in Zeile 27 im
  Jahr der Rückzahlung (Auslegung, die Mietfuchs wählt, wie Zeile 21 Erstattungen negativ führt) oder als
  Werbungskosten. Die Anleitung 2025 lag nicht vor.

### 2.7 Was der Vermieter für Voranmeldung und Jahreserklärung braucht

- Voranmeldungszeitraum ist das Kalendervierteljahr, monatlich bei Vorjahressteuer über 9.000 €, Befreiung möglich bei
  nicht mehr als 2.000 €; Abgabe bis zum zehnten Tag, Fristverlängerung um einen Monat (§ 18 Abs. 1, 2 UStG; § 46 UStDV).
  § 18 Abs. 2 Satz 6 (Hochrechnung bei Neugründung) gilt für 2021 bis 2026; ob er verlängert wird, ist **offen**.
- Mietfuchs kann aus seinem Bestand je Zeitraum liefern: steuerpflichtige Umsätze netto zu 19 % (Mieten nach Monat der
  Teilleistung, Vorauszahlungen nach Vereinnahmung, Spitze mit Datum der Abrechnung), die Steuer darauf, die abziehbare
  Vorsteuer aus erfassten Kostenpositionen (nach Rechnungsdatum; direkt bzw. nach Fläche) und bei Ist-Versteuerung die
  vereinnahmten Beträge. Es **weiß nicht**: Umsätze außerhalb von Mietfuchs, Vorsteuer aus Rechnungen, die nicht als
  Kostenposition erfasst sind (Verwaltung, Steuerberatung, Bau), Sondervorauszahlung, § 15a. Das steht über der
  Übersicht, nicht im Kleingedruckten.

### 2.8 Tabelle: Regel, Quelle, Stand, wie sicher

| Regel | Quelle | Stand | Sicherheit |
| --- | --- | --- | --- |
| Wohnung und Gewerberaum steuerfrei | § 4 Nr. 12 Satz 1 Buchst. a UStG | 29.11.2026 | Gesetz |
| Stellplatz steuerpflichtig, 19 % | § 4 Nr. 12 Satz 2, § 12 Abs. 1 UStG; UStAE 12.16 Abs. 5 | 29.11.2026 | Gesetz |
| Stellplatz desselben Mieters im Komplex oder in Nähe frei | UStAE 4.12.2 Abs. 3; BFH V R 41/19 | 13.11.2026 | Verwaltung, BFH (Wiedergabe) |
| „unmittelbare Nähe“ in Metern | keine | | offen |
| Option nur an Unternehmer, nur bei vorsteuerunschädlicher Nutzung, 5 % Bagatelle | § 9 Abs. 1, 2 UStG; UStAE 9.2 Abs. 3 | 13.11.2026 | Gesetz, Verwaltung |
| Teiloption nur räumlich | UStAE 9.1 Abs. 6 | 13.11.2026 | Verwaltung |
| Option formfrei, rücknehmbar bis Bestandskraft | UStAE 9.1 Abs. 3, 4; BFH V R 6/12 | 13.11.2026 | Verwaltung, BFH |
| Altbau ohne § 9 Abs. 2 | § 27 Abs. 2 UStG | 29.11.2026 | Gesetz |
| Kleinunternehmer kann nicht optieren | § 19 Abs. 1 Satz 2 UStG; UStAE 9.1 Abs. 2 | 29.11.2026 | Gesetz |
| Grenzen 25.000/100.000, Gesamtumsatz ohne § 4 Nr. 11 bis 29 | § 19 Abs. 1, 2 UStG | 29.11.2026 | Gesetz |
| Photovoltaik zählt zum Gesamtumsatz | § 19 Abs. 2 UStG mit UStAE 2.5 Abs. 4 | 13.11.2026 | Auslegung |
| Nebenkosten teilen das Schicksal der Miete | UStAE 3.10 Abs. 5, 4.12.1 Abs. 5 | 13.11.2026 | Verwaltung (Rechtsprechung abweichend, 2.2) |
| Steuer auf alle Umlagen, auch Grundsteuer | § 10 Abs. 1 UStG; BGH XII ZR 6/20 Rn. 14 | 2020 | BGH (Wiedergabe) |
| Netto umlegen, Steuer auf Summe | BGH XII ZR 29/24 Rn. 19 | 15.01.2025 | BGH (Wiedergabe) |
| Eigentumswohnung: Hausgeld brutto umlegen | BGH XII ZR 29/24 Rn. 20, 23 | 15.01.2025 | BGH (Wiedergabe) |
| Steuer nur, wenn vereinbart, sonst herausrechnen | BGH XII ZR 29/24 Rn. 12; UStAE 10.1 Abs. 3 Satz 4 | 2025 | BGH, Verwaltung |
| Satz der Nebenkosten folgt dem Monat der Miete | BMF 30.06.2020 Rz. 24 | 2020 | Verwaltung, für Mietfuchs Auslegung bei Optionswechsel |
| Zeitraum der Abrechnungsspitze | § 17 Abs. 1 Satz 8 UStG | | offen |
| Abrechnung ist Rechnung, Pflichtangaben | § 14 Abs. 1, 4 UStG | 29.11.2026 | Gesetz, Einordnung Auslegung |
| Vorauszahlungen in der Endrechnung absetzen | § 14 Abs. 5 Satz 2 UStG; UStAE 14.8 Abs. 7 | 31.12.2025 | Gesetz, Verwaltung |
| kaufmännisch runden | UStAE 14.5 Abs. 20; BMF 15.10.2026 Rn. 17 | 15.10.2026 | Verwaltung; „je Rechnung“ Auslegung |
| § 14c bei Kleinunternehmer | § 14c Abs. 2 UStG | 29.11.2026 | Gesetz |
| § 14c bei unwirksamer Option: Abs. 1 oder 2 | | | offen, Folge gleich |
| E-Rechnung bei Option ab 2028, 2027 bis 800.000 € frei | § 14 Abs. 2 Satz 2 Nr. 1, § 27 Abs. 38 UStG; BMF 15.10.2025 | 15.10.2025 | Gesetz, Verwaltung |
| Altvertrag als Dauerrechnung ohne E-Rechnung, solange unverändert | UStAE 14.1 Abs. 19 Satz 4 | 15.10.2025 | Verwaltung |
| Ist-Versteuerer: Angabe auf Rechnung, Vorsteuer bei Zahlung ab 2028 | § 14 Abs. 4 Nr. 6a, § 15 Abs. 1 Satz 1 Nr. 1 Satz 2 n. F. (JStG 2024 Art. 27) | 01.01.2028 | Gesetz (künftige Fassung, Wiedergabe) |
| Vorsteuer: direkt, sonst Fläche | § 15 Abs. 4 UStG; UStAE 15.17 Abs. 2, 5, 7, 8 | 13.11.2026 | Gesetz, Verwaltung |
| Umlageanteil als direkte Zuordnung | UStAE 15.17 Abs. 2 Satz 6 | | Auslegung, offen |
| USt in V+V nach Zufluss und Abfluss | H 9b, H 11 EStH; § 9b EStG | 2024 | Verwaltung, Gesetz |
| Anlage V 2025 Zeilen 26, 27, 28, 79, 83, 84 | Vordruck 2025AnlV101 | 09/2025 | amtlicher Vordruck |
| Anlage V 2026 | | | nicht belegt |
| Bruchteilsgemeinschaft als Unternehmer | BFH V R 65/17 gegen UStAE 2.1 Abs. 2 | | offen |
| Kaution: Verrechnung mit Miete ist Entgelt, Schadensersatz nicht steuerbar | UStAE 1.3 Abs. 1 (allgemein) | | Auslegung, für die Kaution nicht belegt |

### 2.9 Offene Rechtsfragen

1. Zeitraum der Steuer auf Nachzahlung und Guthaben (§ 17 oder Teil der Monate; kein Beleg).
2. Umlageschlüssel als direkte Zuordnung der Vorsteuer (UStAE 15.17 Abs. 2 Satz 6 trägt es, ausdrücklich nicht).
3. Rückgezahlte Umsatzsteuer in der Anlage V (Zeile 27 negativ oder Werbungskosten); Anleitung 2025 und Vordruck 2026
   nicht gelesen.
4. „Unmittelbare Nähe“ des Stellplatzes.
5. Bruchteilsgemeinschaft als Unternehmer.
6. Ob die Verwaltung Wärme, Wasser, Strom künftig als eigenständige Leistungen behandelt (EuGH C-42/14, BFH XI R 8/21).
7. Kaution und Nutzungsentschädigung nach § 546a BGB umsatzsteuerlich.
8. § 18 Abs. 2 Satz 6 ab 2027; Inhalt des noch nicht verkündeten JStG 2026 (laut Fachliteratur ohne Folge für diese
   Punkte; Bundesrat am 18.12.2026).
9. Vor der Umsetzung im Original zu lesen: BGH XII ZR 29/24 und XII ZR 6/20, EuGH C-42/14 und C-173/88, UStAE 13.x, 14.x
   und 17.1 in der Fassung 13.11.2026, BMF 15.10.2024, BMF 04.11.2020.

## 3. Die Fälle mit Zahlen

Alle Beträge in Cent gerechnet, hier in Euro. Verteilt wird wie heute (`distributeCents`, Hare), die enthaltene
Umsatzsteuer **innerhalb** der verteilten Anteile wie der § 35a-Lohn (`distributeLaborCents`); die Steuer auf den
Nettoanteil einmal je Abrechnung und Satz, kaufmännisch. Jedes Beispiel wird ein Golden-Test (Datei
`server/test/vat-golden.test.ts`, Bestände in `server/testing/vatCases.ts`).

### Fall A: Stellplatz an Dritte, Vermieter Kleinunternehmer

Vermieter V vermietet Wohnungen (steuerfrei) und einen Stellplatz in einem anderen Objekt an Frau S, die keine Wohnung
bei ihm hat. 50,00 € im Monat, keine Nebenkosten.

- **Angaben**: beim Vermieter „Kleinunternehmer“; am Mietverhältnis „Stellplatz oder Garage, nicht als Teil einer
  Wohnungsmiete“.
- **Rechnet**: Soll 50,00 €, keine Steuer. Gesamtumsatz für § 19 aus Mietfuchs 2026: 600,00 €.
- **Druckt**: Wo Mietfuchs für dieses Mietverhältnis etwas ausstellt (Abrechnung, Zahlungsaufforderung, Dauerrechnung ab
  Stufe 2): „Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.“ (§ 34a UStDV).
- **Steuer**: Zeile 26: 600,00 €; Zeile 27: 0.
- **Sagt nicht**: ob V Kleinunternehmer ist. Es zeigt die Summe und die Grenze und nennt, was fehlt („Umsätze außerhalb
  von Mietfuchs, etwa aus Photovoltaik“).

### Fall B: derselbe Stellplatz, Vermieter regelbesteuert (Fall aus #769)

Vertrag: 50,00 € zuzüglich Umsatzsteuer.

- **Rechnet**: Soll je Monat 50,00 + 9,50 = 59,50 €. Jahr: netto 600,00 €, Steuer 114,00 €, brutto 714,00 €.
- **Mietkonto**, März 2026: Eingang 03.03. 50,00 € und 20.03. 9,50 € (zwei Eingänge, dieselbe IBAN). Die Tilgung läuft wie
  heute auf das Soll brutto 59,50 €: Nach dem 03.03. ist März „teilweise“ (offen 9,50 €), nach dem 20.03. „bezahlt“. Die
  Steuer im Gezahlten wird kumulativ gerundet: nach 50,00 € sind round(50,00 × 9,50/59,50) = 7,98 € Steuer vereinnahmt,
  nach 59,50 € genau 9,50 €, also 1,52 € mit dem zweiten Eingang. Über den Monat stimmt es auf den Cent; die Teilung
  einer Zahlung ist eine Auslegung (§ 366 Abs. 2 BGB kennt die Steuer nicht als eigene Schuld; sie ist Teil des
  Entgelts).
- **Kontoauszug**: Der Eingang über 50,00 € bekommt den Vorschlag „Miete“ (Betrag = Netto-Soll des Monats, gelb), der über
  9,50 € den Vorschlag „Miete“ (Betrag = Steuer des Monats, gelb), beide ohne Monat.
- **Steuer 2026** (alle zwölf Monate im Jahr gezahlt): Zeile 26: 600,00 €; Zeile 27: 114,00 €.
- **Zahlen für Ihre Umsatzsteuer 2026**: je Quartal steuerpflichtige Umsätze 150,00 €, Steuer 28,50 €; Jahr 600,00 € /
  114,00 €; Vorsteuer aus Mietfuchs 0. Wird die Jahressteuer 2027 gezahlt: Zeile 79 im Jahr 2027 (Mietfuchs kennt die
  Zahlung an das Finanzamt nicht; Stufe 3 bietet die Eintragung an).
- **Ohne „zuzüglich Umsatzsteuer“ vereinbart** (Variante B2): 50,00 € sind brutto, Steuer darin round(50,00 × 19/119) =
  7,98 €, netto 42,02 €; Hinweis `vat.not-agreed`: „Ihnen fehlen 7,98 € im Monat, 95,76 € im Jahr“.

### Fall C: Laden mit Option im Mehrfamilienhaus

Objekt 2026, Kalenderjahr: Laden 100 m² (Gewerbe, Option, vereinbart zuzüglich Umsatzsteuer), Wohnung W1 80 m², W2
70 m², alle ganzjährig vermietet. Vermieter regelbesteuert.

| Position | brutto | darin USt | Schlüssel |
| --- | ---: | ---: | --- |
| Grundsteuer | 1.250,00 | 0,00 | Fläche |
| Gebäudeversicherung | 1.000,00 | 0,00 | Fläche |
| Hauswart | 2.380,00 | 380,00 | Fläche |
| Wasser | 535,00 | 35,00 (7 %) | Fläche |
| Müll (Gemeinde) | 600,00 | 0,00 | Einheiten |
| Wartung Fettabscheider | 238,00 | 38,00 | direkt Laden |
| **Summe** | **6.003,00** | **453,00** | |

**C1 ohne Vorwegabzug**

| Position | Laden Anteil | darin USt | W1 | W2 |
| --- | ---: | ---: | ---: | ---: |
| Grundsteuer | 500,00 | 0,00 | 400,00 | 350,00 |
| Versicherung | 400,00 | 0,00 | 320,00 | 280,00 |
| Hauswart | 952,00 | 152,00 | 761,60 | 666,40 |
| Wasser | 214,00 | 14,00 | 171,20 | 149,80 |
| Müll | 200,00 | 0,00 | 200,00 | 200,00 |
| Fettabscheider | 238,00 | 38,00 | | |
| **Summe** | **2.504,00** | **204,00** | **1.852,80** | **1.646,20** |

Summeninvariante: 2.504,00 + 1.852,80 + 1.646,20 = 6.003,00, Vermieteranteil 0.

Laden: Kosten netto 2.504,00 − 204,00 = **2.300,00 €**; Umsatzsteuer 19 % = **437,00 €**; brutto 2.737,00 €.
Vorauszahlungen 12 × (200,00 + 38,00): netto 2.400,00, Steuer 456,00, brutto 2.856,00 €.
**Guthaben 119,00 €** = netto 100,00 + Steuer 19,00.
W1 mit Vorauszahlung 150,00 €/Monat: 1.800,00 − 1.852,80 = **Nachzahlung 52,80 €** (brutto, keine Steuer).
W2 mit 140,00 €/Monat: 1.680,00 − 1.646,20 = **Guthaben 33,80 €**.

**C2 mit Vorwegabzug** (#697): Die Versicherung enthält 300,00 € Zuschlag für das Gewerbe, vorab dem Laden; der Rest
700,00 € nach Fläche unter den Wohnungen: W1 373,33, W2 326,67.
Laden: 2.404,00 brutto, darin 204,00 → netto **2.200,00**, Steuer **418,00**, brutto 2.618,00; **Guthaben 238,00 €** (netto
200,00, Steuer 38,00). W1 1.906,13 (**Nachzahlung 106,13 €**), W2 1.692,87 (**Nachzahlung 12,87 €**). Summe 2.404,00 +
1.906,13 + 1.692,87 = 6.003,00.

**C3 Restcent** (für den Test der Rundung innerhalb der Anteile): Allgemeinstrom 333,33 € brutto, darin 53,22 €, nach
Fläche. Anteile Laden 133,33, W1 106,67, W2 93,33 (Hare). Steuer darin, verteilt innerhalb der Anteile: exakt 21,288 /
17,0304 / 14,9016 → 21,28 / 17,03 / 14,90 = 53,21, Restcent an die größte Nachkommastelle (Laden) → **21,29**. Laden netto
112,04 € (Gegenprobe: 280,11 × 40 % = 112,044 → 112,04).

**Kaltmiete und Mietkonto Laden**: 1.500,00 € + 285,00 € Steuer, Vorauszahlung 200,00 + 38,00; Soll brutto **2.023,00 €** je
Monat. Jahr: Miete netto 18.000,00, Steuer 3.420,00; Vorauszahlungen netto 2.400,00, Steuer 456,00.

**Steuerübersicht 2026** (alles im Jahr gezahlt; Guthaben 119,00 € im März 2027 ausgezahlt): Zeile 18: 18.000,00; Zeile 20:
2.400,00 (Laden) + Umlagen der Wohnungen; Zeile 27: **3.876,00 €**. 2027: Zeile 21 −100,00 (Laden), Zeile 27 −19,00
(Auslegung, offen 3).

**Zahlen für Ihre Umsatzsteuer 2026** (Soll, Quartale; nur aus Mietfuchs):
- steuerpflichtige Umsätze je Quartal: Miete 4.500,00 + Vorauszahlungen 600,00 = 5.100,00 €, Steuer 969,00 €; Jahr
  20.400,00 € / 3.876,00 €.
- Vorsteuer: aus der Abrechnung dem Laden zugeordnet 204,00 €; dazu (Stufe 3) eine nicht umlagefähige Dachreparatur
  5.950,00 € brutto, darin 950,00 €, nach Fläche 100/250 = 40 %: **380,00 €** abziehbar, 570,00 € nicht. Summe 584,00 €.
- Zahllast 2026 aus Mietfuchs: 3.876,00 − 584,00 = 3.292,00 €. Die Spitze (−100,00 netto, −19,00 Steuer) steht mit dem Datum
  der Abrechnung (offen 1).
- Anlage V 2026 (sofern die Zeilen 2026 wie 2025 lauten): Werbungskosten brutto wie bisher; Zeile 84 nachrichtlich 584,00 €
  (nur soweit die Positionen 2026 abgeflossen sind); Zeile 79 die 2026 gezahlten Vorauszahlungen (vom Vermieter
  eingetragen).

### Fall D: derselbe Laden ohne Option

Wie C1, aber steuerfrei: Der Laden trägt **2.504,00 € brutto**, keine Steuer, Kaltmiete 1.500,00 €. Mit Vorauszahlung
2.400,00 € **Nachzahlung 104,00 €**. Keine Vorsteuer für das Haus. Mietfuchs rechnet wie heute; neu ist nur, was #697
Teil 1 bringt (Bezeichnung Gewerbe, Anschreiben ohne § 560 BGB). Wählt der Vermieter Gewerbe ohne Option, erscheint
nichts von der Umsatzsteuer.

### Fall E: Arztpraxis, Teiloption

**E1 Praxis**: Ein Arzt (§ 4 Nr. 14) mietet 120 m². Option unzulässig (§ 9 Abs. 2; UStAE 9.2 Beispiel 4). Mietfuchs: Wählt
der Vermieter „mit Option“, fragt das Formular nach der Bestätigung (Abschnitt 4). Antwortet er „Nein“ oder „Weiß nicht“,
speichert Mietfuchs keine Option und erklärt warum. Gerechnet wird wie Fall D.

**E2 Teiloption**: Eine Physiotherapiepraxis (steuerfrei) mietet 120 m², davon 30 m² räumlich abgetrennt für einen
steuerpflichtigen Fitnessbereich; Option nur für diese Räume (UStAE 9.1 Abs. 6). Angabe: „Option für 30 m² von 120 m²“.
Mietfuchs teilt Miete, Vorauszahlung und Kosten nach diesen Flächen (Auslegung; weicht der Vertrag ab, gilt er, und
Mietfuchs kann das nicht abbilden: Hinweis).
- Kaltmiete 1.200,00 €: steuerpflichtig 300,00 + 57,00 Steuer, steuerfrei 900,00; Soll Miete 1.257,00 €.
- Vorauszahlung 80,00 €: steuerpflichtig 20,00 + 3,80, steuerfrei 60,00; Soll 83,80 €. Jahr: netto 960,00, Steuer 45,60.
- Kosten des Mietverhältnisses brutto 1.000,00 €, darin 80,00 € Umsatzsteuer. Steuerpflichtiger Teil 25 %: brutto 250,00,
  darin 20,00 → netto 230,00, Steuer 43,70. Steuerfreier Teil 750,00 brutto. Kosten zusammen 980,00 + 43,70 = 1.023,70 €.
- Saldo: 1.005,60 − 1.023,70 = **Nachzahlung 18,10 €** = netto −20,00 + Steuer +1,90.

### Fall F: Photovoltaik und andere Umsätze, Kleinunternehmergrenze

- **F1**: Fall A (Stellplatz 600,00 €) plus Einspeisung 1.200,00 € (vom Vermieter eingetragen) = Gesamtumsatz 1.800,00 €; die
  Wohnungsmieten (z. B. 60.000,00 €) zählen nicht. Unter 25.000 €: kein Hinweis.
- **F2**: Garagenhof, 40 Garagen zu 60,00 € an Dritte = 28.800,00 € im Jahr 2026. Hinweis `vat.small-business-limit`
  (Stufe der Übersicht): „Ihre steuerpflichtigen Umsätze laut Mietfuchs lagen 2026 bei 28.800,00 €. Lag Ihr Gesamtumsatz
  über 25.000 €, gilt die Kleinunternehmerregelung 2027 nicht mehr; ab dem 01.01.2027 wäre Umsatzsteuer zu berechnen.“
  Mietfuchs stellt nicht selbst um; der Vermieter ändert die Angabe ab 2027 (Staffel).
- **F3**: Überschreitet die Summe im laufenden Jahr 100.000 € (selten), nennt der Hinweis, dass schon der Umsatz, der die
  Grenze überschreitet, steuerpflichtig ist (UStAE 19.1 Abs. 2 Satz 4), mit dem Monat, in dem das laut Mietfuchs geschah.

### Fall G: Wechsel im Lauf des Jahres

**G1 Option ab 01.07.2026** (Laden aus C1, Vorauszahlung Januar bis Juni 200,00 € ohne Steuer, ab Juli 200,00 + 38,00):
Nach [BMF-2020] Rz. 24 folgen die Nebenkosten den Monaten der Miete; geteilt nach Tagen 184/365 (Auslegung).
- steuerpflichtiger Teil netto: 2.300,00 × 184/365 = 1.159,45 €; Steuer 220,30 €.
- steuerfreier Teil brutto: 2.504,00 × 181/365 = 1.241,71 € (die Vorsteuer dieser Tage ist nicht abziehbar, also brutto).
- Kosten 2.401,16 + 220,30 = 2.621,46 €; Vorauszahlungen 1.200,00 + 1.200,00 + 228,00 = 2.628,00 €.
- **Guthaben 6,54 €** = netto −1,16 (Nachzahlung) und Steuer +7,70 (Erstattung). Die Abrechnung druckt beide Teile mit
  ihrem Vorzeichen. Hinweis `vat.treatment-changed`.

**G2 Mieterwechsel Gewerbe zu Wohnen**: Laden mit Option bis 30.06.2026, Umbau, ab 01.09.2026 als Wohnung vermietet
(Nutzungswechsel #259). Abrechnung: Mietverhältnis Laden über Januar bis Juni mit Steuer wie G1 (steuerpflichtiger Teil
nach seinen Tagen), Leerstand Juli und August beim Vermieter brutto, neues Wohnungsmietverhältnis brutto. Hinweis
`vat.usage-left-option`: „Die Einheit wurde bis 30.06.2026 mit Umsatzsteuer vermietet und wird jetzt steuerfrei genutzt.
Hat Ihnen das Finanzamt für den Bau oder Umbau Vorsteuer erstattet, kann sie nach § 15a UStG zu berichtigen sein.“
Ob die Vorsteuer der zwei Monate Leerstand abziehbar ist, hängt an der Absicht (steuerpflichtig oder frei zu vermieten);
Mietfuchs ordnet sie dem Vermieter brutto zu und rechnet in Stufe 3 keine Vorsteuer für Leerstand, mit Satz dazu
(Auslegung zur sicheren Seite).

**G3 Wechsel des Steuersatzes** (Prüffall mit dem Register: 2020, 16 % vom 01.07. bis 31.12.): Laden wie C1, aber 2020
(366 Tage), Nettoanteil 2.300,00 €. Januar bis Juni (182 Tage) 1.143,72 € zu 19 % = 217,31 €; Juli bis Dezember 1.156,28 €
zu 16 % = 185,00 €; Steuer zusammen 402,31 €, je Satz gerundet und je Satz ausgewiesen (§ 14 Abs. 4 Nr. 7, 8). Die
Monatsmieten tragen den Satz ihres Monats.

## 4. Bedienung für Laien

Leitsatz: **Eine Frage beim Vermieter, eine Frage am Mietverhältnis, eine Angabe an der Rechnung.** Alles Weitere erscheint
nur, wo die Antworten es verlangen.

### Beim Vermieter (Einstellungen, am Objekt abweichend wie Vermietername und IBAN)

Karte „Umsatzsteuer“ unter den Vermieterangaben, eingeklappt mit dem Satz „Nur nötig, wenn Sie einen Stellplatz oder eine
Garage an jemanden ohne Wohnung bei Ihnen vermieten oder an ein Unternehmen mit Umsatzsteuer vermieten.“

> **Berechnen Sie für eine Vermietung Umsatzsteuer?**
> - Nein, ich vermiete nur Wohnungen und Räume ohne Umsatzsteuer *(Voreinstellung)*
> - Ich bin Kleinunternehmer und berechne keine Umsatzsteuer (§ 19 UStG)
> - Ja, ich führe Umsatzsteuer an das Finanzamt ab

Bei „Ja“: Steuernummer oder USt-IdNr. (eine genügt), „Versteuern Sie nach vereinbarten oder nach vereinnahmten
Entgelten?“ (Voreinstellung „vereinbart, das ist der gesetzliche Regelfall“; Lexikon `vatCashAccounting`), und
„Wie oft geben Sie eine Voranmeldung ab?“ (vierteljährlich *(Voreinstellung)*, monatlich, nur jährlich). Bei
„Kleinunternehmer“: „Weitere Umsätze außerhalb von Mietfuchs in {Jahr}, etwa aus Photovoltaik“ (Betrag, freiwillig).

Die Angabe ist eine Staffel „gilt ab 1. Januar {Jahr}“, denn der Status wechselt nur zum Jahresbeginn (§ 19 Abs. 1, 3).

### Am Mietverhältnis

Nur sichtbar, wenn beim Vermieter „Kleinunternehmer“ oder „Ja“ steht; sonst bleibt das Formular wie heute.

> **Umsatzsteuer für dieses Mietverhältnis**
> - Keine (Wohnung, Stellplatz zur eigenen Wohnung, Gewerbe ohne Option) *(Voreinstellung)*
> - Stellplatz oder Garage, nicht als Teil einer Wohnungsmiete bei Ihnen
> - Gewerbe mit Option zur Umsatzsteuer (§ 9 UStG) *(nur bei „Ja“ angeboten)*
>
> Gilt ab: {Monat} *(Voreinstellung: Beginn des Mietverhältnisses)*

Bei „Stellplatz“ und „Gewerbe mit Option“, wenn der Vermieter Umsatzsteuer abführt:

> **Ist im Vertrag vereinbart, dass die Umsatzsteuer zur Miete hinzukommt („zuzüglich Umsatzsteuer“)?**
> - Ja, die eingetragenen Beträge sind netto
> - Nein, die eingetragenen Beträge enthalten die Umsatzsteuer bereits

Keine Voreinstellung; das Formular speichert erst mit Antwort.

Bei „Gewerbe mit Option“ zusätzlich:

> **Nutzt der Mieter die Räume ausschließlich für Umsätze, bei denen er Vorsteuer abziehen darf?**
> Ärzte, Physiotherapeuten, Banken, Versicherungsvertreter und Kleinunternehmer meist nicht; Handel, Handwerk, Büros
> von Rechtsanwälten oder Steuerberatern meist ja.
> - Ja, das hat der Mieter bestätigt am {Datum}
> - Nur für einen Teil der Räume: {m²} von {Fläche der Einheit} m²
> - Nein oder ich weiß es nicht

„Nein oder ich weiß es nicht“ speichert keine Option: „Mietfuchs berechnet für dieses Mietverhältnis keine Umsatzsteuer.
Eine Option ist hier nur zulässig, wenn der Mieter die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen
(§ 9 Abs. 2 UStG). Weist eine Abrechnung trotzdem Umsatzsteuer aus, schulden Sie den Betrag dem Finanzamt, und der
Mieter darf ihn nicht abziehen.“ Das ist die eine Ablehnung, weil keine Kürzung sie heilt.

**Hinweis am Stellplatz** (`vat.parking-with-home`, `hint`): hat derselbe Mieter (gleiche IBAN oder gleicher Name) im
selben Objekt eine Wohnung: „Frau S. mietet bei Ihnen auch die Wohnung 2 im selben Haus. Dann ist der Stellplatz nach
Auffassung der Finanzverwaltung meist Teil der steuerfreien Wohnungsmiete (Abschnitt 4.12.2 Abs. 3 UStAE). Berechnen Sie
Umsatzsteuer, ohne sie zu schulden, schulden Sie sie trotzdem (§ 14c UStG): {Steuer im Jahr} € im Jahr.“ In einem
anderen Objekt nur der Satz zur unmittelbaren Nähe, ohne Betrag.

### An der Kostenposition

Nur sichtbar, wenn im Objekt ein Mietverhältnis mit Umsatzsteuer im Zeitraum liegt oder der Vermieter abführt:

> **Darin enthaltene Umsatzsteuer**: {Betrag} € *(leer: unbekannt)* · [19 % herausrechnen] [7 % herausrechnen] [keine]

Vorbelegt ohne Rückfrage nur, was sicher ist: aus einer E-Rechnung (`vatGroups`, Steuerbetrag der Rechnung) und „keine“
bei Grundsteuer, Gebäudeversicherung und bei „laut Gemeinschaftsabrechnung“ (BGH XII ZR 29/24 Rn. 20). Die KI-Auswertung
schlägt den Betrag vor, nie vorausgewählt (Muster #676).

Fehlt die Angabe an einer Position, die auf einen Mieter mit Umsatzsteuer verteilt wird: `vat.input-unknown`
(`warning`): „Bei ‚Hauswart‘ ist nicht eingetragen, wie viel Umsatzsteuer die Rechnung enthält. Mietfuchs legt den Betrag
deshalb brutto auf {Mieter} um. Enthält die Rechnung 19 % Umsatzsteuer, berechnen Sie ihm bis zu {Anteil × 19/119} € zu
viel (BGH, Urteil vom 15.01.2025, XII ZR 29/24).“

### Was wo steht

- **Abrechnung des Mieters mit Umsatzsteuer**: Zeilen wie heute (Anteil brutto je Position, Spalte „darin Umsatzsteuer“,
  Spalte „Ihr Anteil netto“); darunter „Summe netto“, „Umsatzsteuer 19 % auf {netto}“, „Summe brutto“; „Vorauszahlungen
  netto {…}, Umsatzsteuer {…}, brutto {…}“; Ergebnis netto, Steuer, brutto. Kopf mit Rechnungsangaben (Nummer, Datum,
  Steuernummer, Leistungszeitraum, Anschrift des Mieters). Fußnote: „Diese Abrechnung ist eine Rechnung im Sinne des § 14
  UStG.“ Bei Stellplatz an eine Privatperson zusätzlich der Satz nach § 14 Abs. 4 Nr. 9 („Bitte bewahren Sie diese
  Rechnung zwei Jahre auf.“ Wortlaut gegen § 14b Abs. 1 Satz 5 prüfen). Beim Kleinunternehmer der Satz nach § 34a UStDV.
  Der Rechenweg zeigt je Zeile „darin Umsatzsteuer“ mit Restcent wie beim Lohnanteil.
- **Abrechnung der Wohnungsmieter**: unverändert; der Vorwegabzug (#697) erscheint dort als eigene Zeile.
- **Anschreiben**: bei Gewerbe ohne § 560 BGB (#697 Teil 1); Nachzahlung oder Guthaben mit „davon Umsatzsteuer“; der
  Vorschlag der neuen Vorauszahlung netto „zuzüglich Umsatzsteuer“, wenn vereinbart.
- **Mietkonto**: Soll brutto, Spalte „davon USt“ nur bei Mietverhältnissen mit Umsatzsteuer; Monatsstatus wie heute.
- **Kontoauszug**: Vorschlag auch bei Betrag gleich Netto-Soll oder gleich Steuer des Monats (gelb); Soll-Betrag brutto
  wie heute grün; Nachzahlung brutto (#308) wie heute.
- **Steuerübersicht**: Stellplatz mit Umsatzsteuer oder § 19 in Zeile 26 (netto); Miete und Umlagen netto in 15/18, 20, 21;
  Zeile 27 vereinnahmte Steuer; Zeile 28, 79 (Eintrag des Vermieters je Zahlung an das Finanzamt bzw. Erstattung, Stufe
  3); Zeile 84 nachrichtlich aus den Positionen. Der heutige Satz „Zwei Dinge rechnet Mietfuchs nicht …“ wird für
  Vermieter mit Angabe ersetzt.
- **Zahlen für Ihre Umsatzsteuer** (Stufe 3): eigene Karte auf der Seite Steuer, nur bei „Ja“; je Voranmeldungszeitraum
  Umsätze netto, Steuer, Vorsteuer, Differenz; Überschrift „Aus Ihren Angaben in Mietfuchs, nicht vollständig“, darunter
  die Liste dessen, was fehlt. Kein Wort „Zahllast“ ohne „laut Mietfuchs“.
- **Übersicht je Mieter (#773)**: Spalten „Nachzahlung/Guthaben“ brutto und „davon Umsatzsteuer“.
- **Export**: siehe 5.4.
- **Lexikon** (neu): `vatOption`, `vatSmallBusiness` (ersetzt den Teil in `garageVat`), `vatNetAllocation`,
  `vatInputTax`, `vatInvoice`, `vatCashAccounting`, `vatEInvoice`; `garageVat` verweist darauf und verliert den Satz
  „Mietfuchs rechnet keine Umsatzsteuer“. Anleitung Garage (shared/guides.ts) und „Was Mietfuchs (noch) nicht kann“
  werden angepasst.
- **Steuerberatung**: Ein Satz an der Karte beim Vermieter und an „Zahlen für Ihre Umsatzsteuer“: „Mietfuchs rechnet mit
  Ihren Angaben und ersetzt keine Steuerberatung. Ob Ihre Vermietung umsatzsteuerpflichtig ist und ob eine Option wirksam
  ist, klären Sie bitte mit Ihrem Steuerberater.“

## 5. Datenmodell

Geld bleibt Cent als ganze Zahl. Jede Angabe fehlt im Bestand und ergibt dann das heutige Verhalten; **kein Datenschritt
setzt einen Wert** (wie bei der Nutzung, #259).

### 5.1 Neue Angaben

| Angabe | Typ | Voreinstellung | Ort | Zeitbezug | Migration |
| --- | --- | --- | --- | --- | --- |
| `vatStatus` | `'none' \| 'smallBusiness' \| 'regular'` | fehlt = `none` | Einstellungen, am Objekt `null` = Vorgabe | Staffel `{ fromYear, status }` (Tabelle `vat_status_changes`, Objekt oder global) | neue Tabelle |
| `taxNumber`, `vatId` | `string \| null` | fehlt | Einstellungen, am Objekt abweichend | ohne | Spalten |
| `vatCashAccounting` | `boolean` | fehlt = Soll | Einstellungen/Objekt | Staffel mit `vatStatus` | in derselben Tabelle |
| `vatReturnPeriod` | `'quarter' \| 'month' \| 'year'` | fehlt = `quarter` | Einstellungen/Objekt | in derselben Tabelle | |
| `otherTurnoverCents` | je Jahr | fehlt = 0, „nicht angegeben“ | Einstellungen | je Kalenderjahr | Tabelle `vat_other_turnover` |
| `Tenancy.vat` | Staffel `{ from: 'JJJJ-MM', treatment: 'exempt' \| 'parking' \| 'opted', vatOnTop: boolean, optedAreaM2: number \| null, confirmedOn: string \| null }` | leer = `exempt` | Mietverhältnis | ab Monat | neue Tabelle `tenancy_vat` |
| `CostItem.inputVatCents` | `number \| null` | fehlt = unbekannt | Kostenposition | ohne | Spalte `cost_items.input_vat_cents` |
| Rechnungsnummer | Text, fortlaufend | | Abschluss | beim Abschluss vergeben | Tabelle `invoice_numbers` (Nummernkreis je Vermieter laut Objekt) |
| Steuer an das Finanzamt (Stufe 3) | Liste `{ date, cents, kind: 'paid' \| 'refunded' }` | leer | Objekt | Datum | Tabelle `vat_payments` |

Warum so geschnitten:

- **Status beim Vermieter, nicht am Objekt allein**: Unternehmer ist der Vermieter (§ 2 UStG); ein Objekt mit eigenem
  Vermieternamen (Haus der Eltern) kann einen anderen Status haben, deshalb dieselbe Vorgabe-Regel wie `landlordName`.
- **Behandlung am Mietverhältnis, nicht an der Einheit**: Ob der Stellplatz steuerpflichtig ist, hängt am Mieter (UStAE
  4.12.2 Abs. 3 Beispiel 3), die Option ebenso (§ 9 Abs. 2). Die Einheit trägt die Nutzung (#697).
- **Kein Steuersatz als Eingabe**: Der Satz kommt aus dem Register (`ustg.standard-rate`, Zeitregel `eventDate`, je Monat);
  der Parameter verliert `checkOnly` (law-literals.test.ts mitziehen). 7 % gibt es auf der Ausgangsseite nicht (2.1).
- **`vatOnTop`** statt Netto/Brutto-Feldern: Die Staffeln (`baseRents`, `prepayments`, `flatRates`, `heatingPrepayments`)
  bleiben, wie der Vertrag sie nennt. `true`: netto, Steuer kommt dazu; `false`: brutto, Steuer herausgerechnet.
- **Teiloption als Fläche**, nicht als Quote, weil UStAE 9.1 Abs. 6 die quotale Aufteilung ausschließt; geteilt wird nach
  dem Verhältnis der Flächen (Auslegung für Miete und Kosten).
- **Keine neue Angabe an der Zahlung**: Die Steuer im Gezahlten wird abgeleitet (5.3). Eine Zahlung, die nur die Steuer
  trägt, ist eine gewöhnliche Mietzahlung.
- **`inputVatCents` als Betrag, nicht als Satz**: Rechnungen mischen 19 %, 7 % und steuerfreie Teile (Wasser mit
  Gebühren, Versorger mit Grundpreis); nur der Betrag ist eindeutig. Er wird beim Aufteilen einer Rechnung (#455) im
  Verhältnis der Teile mitgeteilt (Restcent wie beim Lohnanteil) und bei „Aus dem Vorjahr übernehmen“ geleert.
- Prüfungen beim Speichern (Muster IBAN, nur neue oder geänderte Werte): `0 ≤ inputVatCents ≤ amountCents` bei Kosten,
  spiegelbildlich bei Gutschriften; `optedAreaM2` zwischen 0 und Fläche der Einheit; `opted` nur bei `regular`; Wechsel
  des Status auf `smallBusiness` mit Mietverhältnissen `opted` ab diesem Jahr fragt nach (409 mit Satz).

### 5.2 Rundung und Summeninvariante

- **Verteilt wird wie heute brutto**: Jede Position einmal nach Hare über alle Empfänger. `shareCents` jeder Zeile bleibt
  „Anteil an den erfassten Kosten“, auch beim Mieter mit Umsatzsteuer. Damit bleibt **Σ Mieteranteile + Vermieteranteil =
  Gesamtkosten** wörtlich wie heute, und keine bestehende Zahl ändert sich.
- **Die enthaltene Steuer wird innerhalb der Anteile verteilt** (`distributeWithinShares`, die verallgemeinerte
  `distributeLaborCents`): je Zeile 0 ≤ Steuer ≤ Anteil, zusammen genau `inputVatCents`, Restcent nach derselben
  Reihenfolge. Gespeichert an der Zeile als `inputVatCents` nur bei Empfängern mit Netto-Bemessung.
- **Netto-Bemessung je Empfänger**: Mietverhältnis mit `parking` oder `opted` bei `regular` an den Tagen mit Steuer: Kosten
  = Anteil − enthaltene Steuer; sonst brutto. Bei Teiloption und Wechsel im Zeitraum mit dem Faktor f (Fläche, Tage):
  netto steuerpflichtig = round(f × (Anteil − Steuer)), steuerfrei brutto = round((1 − f) × Anteil), je Abrechnung gerundet,
  nicht je Zeile (Fall G1, E2).
- **Ausgangssteuer**: einmal je Abrechnung und Satz, round(netto steuerpflichtig × Satz), kaufmännisch (UStAE 14.5 Abs. 20).
- **Vorauszahlungen und Monats-Soll**: Steuer je Monat und Bestandteil, round(Rate × Satz) (bei `vatOnTop`) bzw.
  round(Rate × Satz/(100 + Satz)) (sonst), im angebrochenen Monat erst die Rate nach `rateInMonth`, dann die Steuer. So
  steht es im Vertrag (Kaltmiete netto plus Steuer, Vorauszahlung netto plus Steuer); die Summe der Monatssteuern kann um
  Cent von einer Jahresrechnung abweichen, das ist gewollt, denn jede Monatsmiete ist eine Teilleistung.
- **Neue Invarianten** (Zufallsbestände wie in calc.test.ts): (I1) Σ enthaltene Steuer der Zeilen eines Empfängers ≤ Σ
  Anteile; (I2) Σ über alle Empfänger = `inputVatCents` der Position; (I3) für Mieter mit Umsatzsteuer: `balanceCents` =
  `prepaymentCents` − `vat.netCostsCents` − `vat.outputVatCents`, und netto plus Steuer der Teile ergibt den Saldo; (I4)
  ohne Umsatzsteuer im Bestand sind Abrechnung, Mietkonto und Steuer byte-gleich mit dem Stand ohne die Funktion; (I5)
  Mietkonto: Σ Steuer im Gezahlten eines voll bezahlten Monats = Steuer des Monats-Solls; (I6) Steuer `received` Zeile 27 +
  Nettozeilen = `received.totalCents`.

### 5.3 Speicherformat des eingefrorenen Abschlusses (server/src/frozenStand.ts)

- Neue Felder nur additiv: `statements[].vat` (`ratePercent` bzw. je Satz, `netCostsCents`, `exemptCostsCents`,
  `outputVatCents`, `prepaymentNetCents`, `prepaymentVatCents`, `balanceNetCents`, `balanceVatCents`, `invoiceNumber`,
  `issuedOn`), `statements[].rows[].inputVatCents`.
- **Bedeutung bestehender Felder bleibt**: `prepaymentCents` ist das Geleistete brutto (so führt es das Mietkonto, das
  brutto tilgt), `balanceCents` der Saldo, den der Mieter zahlt oder bekommt, `rows[].shareCents` der Anteil an den
  erfassten Kosten. Wer sie bisher las (Mietkonto `creditedByTenancy`, Kaution `balanceOf`, Kontoauszug `balancesIn`,
  #308 `settlementMatch`), liest weiter richtig.
- **In `FrozenExtract` aufnehmen**: `statements[].vat.balanceVatCents` und `statements[].vat.balanceNetCents`, denn die
  Steuer des Folgejahres liest daraus die Steuer einer im Folgejahr gezahlten Nachzahlung (Zeile 27) und ihren Nettoteil
  (Zeile 21); dazu `invoiceNumber` (die Nummer ist vergeben und darf nicht neu entstehen). Pfade in
  `FROZEN_EXTRACT_PATHS`, frozen-pfade.test.ts füllt sie.
- **Formatkennung nicht erhöhen**: `FROZEN_FORMAT` bleibt 1. Grund: Es wird nichts umbenannt und keine Bedeutung
  geändert; ein Stand ohne `vat` heißt „ohne Umsatzsteuer“ und ist für jeden alten Stand richtig. Eine ältere Version
  bekommt einen neueren Stand nie zu lesen, denn die neuen Tabellen kommen mit Migrationsschritten, an deren unbekannter
  Marke jede ältere Version die Datenbank (und jedes Backup daraus) nicht öffnet (`unknownSteps`). Gegenprobe vor der
  Umsetzung: frozen-format.test.ts und der Leser-Test mit einem Stand mit `vat`.

### 5.4 Gebundene Exporte (docs/daten-backup.md „Exporte und ihre Form“, server/test/export-zusage.test.ts)

- **Abrechnung als JSON**: neue Felder `statements[].vat` und `rows[].inputVatCents`, nur wenn gesetzt; `version` bleibt 1
  (additiv). `totalShareCents` bleibt Σ `shareCents`.
- **Abrechnung als CSV**: keine neue Spalte; neue Werte der Spalte `Zeile` nur bei Mietverhältnissen mit Umsatzsteuer:
  `darin Umsatzsteuer`, `Summe Ihrer Kosten netto`, `Umsatzsteuer 19 %`, `Summe brutto`, `Vorauszahlungen netto`,
  `Umsatzsteuer auf Vorauszahlungen`; das Ergebnis bleibt `Nachzahlung`/`Guthaben`/`Ausgeglichen` brutto.
- **Einnahmen.csv**: die Form „kann sich mit Ankündigung ändern“; neue Spalte `Umsatzsteuer vereinnahmt (EUR)` und
  `davon Stellplatz/Garage Zeile 26 (EUR)` nur, wenn es solche Beträge gibt (Muster der Spalten „unentgeltlich“).
  **Übersicht.csv**: Spalte `darin Umsatzsteuer (EUR)` nur mit Angabe.
- **Vor 1.0 festzulegen** (klein, aber sonst gebunden): (a) in daten-backup.md der Satz, dass `balanceCents` maßgeblich
  ist und bei `vat` gilt `balanceCents = prepaymentCents − vat.netCostsCents − vat.exemptCostsCents −
  vat.outputVatCents`, ohne `vat` wie bisher `prepaymentCents − totalShareCents`; (b) dass die Spalte `Zeile` der CSV
  weitere Werte bekommen kann, „wer liest, behandelt unbekannte Werte als Zwischenzeile“; (c) dass optionale Spalten der
  beiden Steuer-CSV dazukommen können. Alle drei sind Sätze in der Doku und ein Test, keine Funktion. Ohne sie wäre jede
  der drei Erweiterungen nach 1.0 eine angekündigte Änderung der Form.

## 6. Berechnung

Einhängepunkte (Datei:Zeile auf `main` 172d69da):

- **Register** shared/law/ustg.ts: `ustgStandardRate` ohne `checkOnly`, gefragt je Monat; neue Parameter
  `ustg.option-bagatelle` (5 %), `ustg.small-invoice` (250 €), `ustg.e-invoice-transition` (800.000 €, 2027),
  `ustg.cash-accounting` (800.000 €), `ustg.return-periods` (2.000/9.000 €); Fundstellen wie 2.8.
- **Snapshot** server/src/snapshot.ts: `tenancies[].vat`, `costItems[].inputVatCents`, Status des Vermieters je Jahr.
- **Statement anlegen** server/src/calc.ts:4519: Vorauszahlungen netto/Steuer aus `computePrepaymentCents` (calc.ts:1200),
  das bei Mietverhältnissen mit Umsatzsteuer die Steuer je Monat mitliefert; `prepaymentCents` bleibt brutto.
- **Verteilen** calc.ts:7433 (`distributeCents`) unverändert; daneben calc.ts:7523 ein zweiter Aufruf von
  `distributeWithinShares(inputVat, …)`; Zeile anlegen calc.ts:~7615 mit `inputVatCents` für Empfänger mit Netto-Bemessung,
  Rechenweg-Schritt „darin Umsatzsteuer“ (Muster Lohnanteil calc.ts:7600 ff.).
- **Abgeleitete Zeilen**: CO₂-Anteil (`co2Relief`), § 5a (`gmodgRelief`), Erstattung (`co2Refund`), Brennstoffübertrag
  (`fuelCarry`, calc.ts:4719): enthaltene Steuer im Verhältnis der Steuer der Quellpositionen, gerundet in derselben
  Funktion; ohne Angabe an der Quelle unbekannt (dann `vat.input-unknown` an der Quelle).
- **Saldo** calc.ts:11354: vor `balanceCents` der Block `vat` je Statement (netto, steuerfrei, Steuer, Teile von Saldo);
  `balanceCents` aus I3. Ohne Umsatzsteuer die heutige Zeile wortgleich.
- **Vorschlag § 560 / neue Vorauszahlung** (direkt danach): bei Netto-Bemessung aus den Nettokosten, „zuzüglich
  Umsatzsteuer“ im Anschreiben (shared/letter.ts:98); bei Gewerbe ohne § 560 (#697).
- **Mietkonto** shared/monthRate.ts:106 `monthSoll` liefert je Bestandteil zusätzlich die Steuer; calc.ts:1342
  `tenancyAccount` und calc.ts:1456 `ledgerRows` führen das Soll brutto und `vatCents` je Monat; server/src/rentAllocation.ts:195
  `allocateRentPayments` **unverändert** (tilgt brutto). Die Steuer im Gezahlten rechnet eine neue reine Funktion
  `vatInSlices` (kumulativ je Monat und Bestandteil gerundet, Fall B).
- **Steuer** calc.ts:1892 `receivedIncome`: je Teil der Tilgung Netto in die bisherigen Zeilen, Steuer in
  `received.vatCents` (Zeile 27); Stellplatz `parking` netto in `garagesCents` (Zeile 26); Abrechnungszahlungen
  calc.ts:2092 netto/Steuer im Verhältnis von `balanceNetCents`/`balanceVatCents` des Abschlusses. shared/taxIncomeLines.ts
  bekommt die Zeilen 26, 27, 28; client/src/anlageV.ts für 2025 `vat: { received: {27,9}, refunded: {28,10}, paid: {79,58},
  inputInExpenses: {84,59} }` und `expensesTotal: 83`.
- **Vorsteuer (Stufe 3)** calc.ts:2989 `splitForTax` liefert je Position neben privat/abziehbar `inputVatDeductibleCents`:
  direkt zugeordnet aus den Zeilen mit Netto-Bemessung, der Rest nach Fläche der steuerpflichtigen Einheiten je Tag
  (`taxUsage`), Position einer Einheit ganz zu ihr, Leerstand 0 (G2), Eigennutzung 0 (privat).
- **Kontoauszug** server/src/bank/importSuggest.ts und bank/match.ts: zusätzliche Beträge Netto-Soll und Steuer des
  Monats als gelber Vorschlag „Miete“ ohne Monat; bank/settlementMatch.ts unverändert (brutto).
- **Export** server/src/settlementExport.ts:101 und :139, server/src/taxReceipts.ts:223.

**Neue Hinweise** (`noticeKinds`, calc.ts:271; Stufe am Code):

| Code | Stufe | Wann | Text (Kern) |
| --- | --- | --- | --- |
| `vat.input-unknown` | warning | Position auf Netto-Empfänger ohne `inputVatCents` | beziffert bis Anteil × 19/119 (Abschnitt 4) |
| `vat.not-agreed` | hint | `vatOnTop: false` | „Die Umsatzsteuer steckt in den vereinbarten Beträgen; netto erhalten Sie {…} € weniger.“ |
| `vat.option-unconfirmed` | hint | `opted` ohne Bestätigung im Jahr | Bestätigung des Mieters jährlich einholen (UStAE 9.2 Abs. 4); entfällt bei Altbau nach § 27 Abs. 2 |
| `vat.option-on-home` | warning | `opted` an einer Einheit mit Nutzung Wohnung (nach #697) | Option nur an Unternehmer für deren Unternehmen; beziffert die ausgewiesene Steuer (§ 14c) |
| `vat.parking-with-home` | hint | `parking`, derselbe Mieter mit Wohnung im Objekt | beziffert (Abschnitt 4) |
| `vat.treatment-changed` | hint | Behandlung oder Satz wechselt im Zeitraum | nennt Abschnitte, Tage, Auslegung (BMF 30.06.2020 Rz. 24) |
| `vat.usage-left-option` | hint | Einheit verliert Option (Ende, Nutzungswechsel) | § 15a (G2) |
| `vat.external-gross` | hint | Netto-Empfänger, Position „laut Gemeinschaftsabrechnung“ mit Steuer > 0 | Hausgeld meist ohne Vorsteuer (BGH XII ZR 29/24 Rn. 20) |
| `vat.settlement-pending` | error | nur Stufe 1: Mietverhältnis mit Umsatzsteuer hat Kostenanteile | „Diese Abrechnung müsste Umsatzsteuer ausweisen; das kann Mietfuchs erst mit der nächsten Version. Ohne sie fehlen {Nettoanteil × 19 %} €.“ |
| `vat.small-business-limit` | hint | Übersicht: Summe über 25.000/100.000 | Fall F |

**Zusammenspiel**

- **Heizkosten, Messdienst**: Die Einzelbeträge des Messdienstes (`amounts`) sind brutto; `inputVatCents` der Position ist
  die Steuer der Messdienstrechnung samt Brennstoff, verteilt im Verhältnis der Beträge. Weist der Messdienst je Nutzer
  netto aus, trägt der Vermieter den Gesamtbetrag ein (eine Angabe je Nutzer kennt das Modell nicht; Grenze, im Lexikon).
- **CO₂-Aufteilung**: abgeleitete Zeile wie oben netto; die Stufen für Nichtwohngebäude (§ 8 CO2KostAufG, 50:50) sind
  #697, nicht dieser Entwurf.
- **§ 35a**: für Gewerbe keine Bescheinigung (#697); der Lohnanteil bleibt an der Position (die Wohnungen brauchen ihn).
- **Leerstand, Eigennutzung, nicht vereinbart, Pauschale, Inklusivmiete**: beim Vermieter brutto, wie heute. Pauschale
  und Inklusivmiete eines Mieters mit Option: Die Steuer liegt im Soll (Staffel `flatRates` mit `vatOnTop`); die
  Abrechnung rechnet nichts an, wie heute.
- **Einzelbeträge**: Netto-Bemessung je Mietverhältnis wie jede Zeile.
- **Kaution**: keine Steuer auf Eingang und Rückzahlung (kein Entgelt); eine Verrechnung mit Miete oder Nachzahlung ist
  deren Zahlung und trägt deren Steuer (Auslegung, offen 7); ein Einbehalt für Schäden ohne Steuer.
- **Mieterhöhung** (#191): nur Wohnraum; bei Gewerbe nicht angeboten (#697). Ändert sich die Miete eines Mieters mit Option,
  nennt das Cockpit, dass eine Dauerrechnung neu auszustellen ist (UStAE 14.1 Abs. 19 Satz 3, ab 2028 als E-Rechnung).
- **§ 366 BGB**: unverändert brutto; ein Verwendungszweck „Umsatzsteuer März“ tilgt den März (#693, „Monat laut
  Verwendungszweck“ erkennt dann den Monat, wenn er nach den bestehenden Regeln trägt).

## 7. Stufenplan

Anders als vorgeschlagen: Die Netto-Umlage (Vorsteuer an der Position) gehört **in Stufe 2**, nicht 3, denn ohne sie wäre
jede Abrechnung an einen Mieter mit Option falsch (BGH XII ZR 29/24 Rn. 19). Stufe 3 ist dann nur noch die Seite des
Finanzamts.

**Stufe 1: Stellplatz und Status (M).** Danach kann der Nutzer aus #769 seinen Stellplatz mit 50,00 + 9,50 € führen.
- Status beim Vermieter (alle drei Antworten, ohne Voranmeldungsfragen), Steuernummer; `Tenancy.vat` mit `parking` und
  `opted` (Option schon wählbar, damit Mietkonto und Steuer stimmen); Soll brutto im Mietkonto; Kontoauszug-Vorschlag
  für Netto und Steuer; Steuer Zeilen 26 und 27; Kleinunternehmer-Summe; Hinweise `vat.not-agreed`, `vat.parking-with-home`,
  `vat.option-unconfirmed`, `vat.settlement-pending` (error, sperrt den Versand nach #319, solange Kostenanteile da sind);
  Lexikon, Anleitung Garage. Register: Satz ohne `checkOnly`.
- Dateien: shared/types.ts, shared/law/ustg.ts, shared/monthRate.ts, server/src/calc.ts (1342, 1456, 1588, 1892),
  server/src/rentAllocation.ts (nur `vatInSlices` daneben), server/src/bank/importSuggest.ts, match.ts, db/schema.ts,
  db/repository.ts, client (Stammdaten, Mietkonto, Steuer, Einstellungen), client/src/anlageV.ts, shared/taxIncomeLines.ts,
  shared/glossary.ts, shared/guides.ts, docs/funktionsweise.md, CHANGELOG.md.
- Migrationen: `vat_status_changes`, `tenancy_vat`, Spalten Steuernummer/USt-IdNr.; keine Datenanweisung.
- Tests: Golden Fall A, B, B2; I4, I5, I6; Integration api-mietkonto, api-steuer, api-kontoauszug (#769 nachgestellt);
  Wächter: ohne Angabe byte-gleich; Bedienprüfung im Browser (Stellplatz anlegen, Auszug mit zwei Eingängen).
- Risiken: Zeile 26 verschiebt Beträge aus 15/18 für `parking` (gewollt, nur mit Angabe); die Kumulativrundung im
  Mietkonto über Jahre (Test über drei Jahre mit Teilzahlungen).

**Stufe 2: Abrechnung mit Umsatzsteuer (L).** Voraussetzung: #697 Teil 1 (Nutzungsart Gewerbe).
- `inputVatCents` an der Position mit Vorbelegung aus E-Rechnung und Kostenart; Netto-Bemessung, Ausgangssteuer,
  Vorauszahlungen netto/Steuer, Teiloption, Wechsel im Zeitraum, Rechnungsangaben (Nummernkreis beim Abschluss,
  Kopf, Fußnoten § 14/§ 34a), Dauerrechnung als Druck für Stellplatz und Gewerbe (sonstige Rechnung), Anschreiben,
  Export (5.4), Speicherformat (5.3), `vat.settlement-pending` entfällt.
- Dateien: calc.ts (4519, 7433/7523/7615, 4719, 11354), shared/letter.ts, server/src/settlementExport.ts, frozenStand.ts,
  snapshot.ts, db (Spalte, `invoice_numbers`), client Kosten und Abrechnung, eInvoice-Übernahme, KI-Schema
  (`vatRatePercent` nicht mehr wegwerfen, invoiceAmounts.ts:108).
- Tests: Golden C1, C2, C3, D, E2, G1, G2, G3; I1 bis I3; Zufallsinvariante mit gemischten Empfängern; frozen-pfade,
  frozen-leser, export-zusage (neue Zeilenwerte); Nachdruck-Fixture einer Abrechnung mit Steuer; Browser: Laden anlegen,
  abrechnen, drucken (Safari-Druck von Hand).
- Risiken: Größte Rechenänderung am Kern; Restcent bei Teiloption und Wechsel; Anschreiben-Wortlaut Gewerbe.

**Stufe 3: Zahlen für Ihre Umsatzsteuer (M).**
- Voranmeldungszeitraum, Soll/Ist, Vorsteuer je Position (direkt/Fläche), Zahlungen an das und Erstattungen vom
  Finanzamt (Zeilen 28, 79), Zeile 84, weitere Umsätze, Hinweis Kleinunternehmergrenze, § 15a-Hinweis; Karte auf der
  Steuerseite, CSV im Steuer-ZIP („Umsatzsteuer.csv“, nicht gebunden, angekündigt).
- Tests: Golden C (Vorsteuer 584,00), F1 bis F3; Invariante: Σ abziehbare + nicht abziehbare Vorsteuer = Σ `inputVatCents`;
  Browser.
- Risiken: falsche Sicherheit; deshalb Überschrift, Liste des Fehlenden und kein Wort „Zahllast“ ohne „laut Mietfuchs“.

**Stufe 4: E-Rechnung erzeugen (L), spätestens im vierten Quartal 2027.**
- XRechnung (UBL oder CII) bzw. ZUGFeRD-PDF (Profil EN 16931) für die Abrechnung an Mieter mit Option, mit abgesetzten
  Vorauszahlungen (BT-22 bis 30.06.2030) und Dauerrechnung bei Änderung; Pflichtangabe „Versteuerung nach vereinnahmten
  Entgelten“ ab 2028 (§ 14 Abs. 4 Nr. 6a n. F.). Der eigene Leser (client/src/eInvoiceXml.ts) dient als Gegenprobe:
  erzeugen, einlesen, vergleichen. Validierung gegen das amtliche Schema und die Regeln der Norm im Test (Dateien im
  Repo, kein Netz).
- Risiken: Norm und Profile; Signatur nicht nötig; Versand bleibt beim Vermieter (Datei herunterladen).

**Kleinste Stufe, die #769 hilft: Stufe 1.** Er bekommt Soll, Mietkonto, Kontoauszug und Steuer für den Stellplatz; seine
Mieter mit Option bekommen mit Stufe 1 richtige Mietkonten und Zeile 27, die Abrechnung erst mit Stufe 2.

## 8. Vor der Umsetzung zu entscheiden

Entschieden aus den Quellen (Empfehlung, Begründung):

1. **Nebenkosten folgen der Miete (UStAE), nicht der Rechtsprechung zur Einzelabrechnung.** Die Verwaltung ist die
   Stelle, an der der Vermieter geprüft wird; der Lexikonsatz nennt die Abweichung.
2. **Netto-Umlage in Stufe 2.** BGH XII ZR 29/24 Rn. 19.
3. **Brutto verteilen, Steuer innerhalb der Anteile.** Hält die Summeninvariante wörtlich und das Speicherformat stabil;
   der Weg ist am Lohnanteil gemessen.
4. **Mietkonto brutto, Steuer abgeleitet.** Kein neuer Bestandteil in der Tilgung; § 366 bleibt eine Regel.
5. **Rundung einmal je Rechnung und Satz, Monatssoll je Bestandteil.** UStAE 14.5 Abs. 20; § 14 Abs. 4 Nr. 8.
6. **Wechsel im Zeitraum nach Tagen.** BMF 30.06.2020 Rz. 24.
7. **Teiloption als Fläche.** UStAE 9.1 Abs. 6.
8. **„Zuzüglich Umsatzsteuer“ ohne Voreinstellung fragen.** UStAE 10.1 Abs. 3 Satz 4, BGH XII ZR 29/24 Rn. 12.
9. **Kleinunternehmer kann „Option“ nicht wählen; Option ohne Bestätigung wird nicht gespeichert.** § 19 Abs. 1 Satz 2,
   § 9 Abs. 2, § 14c.
10. **Formatkennung bleibt 1, Export-Fassung bleibt 1; die drei Sätze aus 5.4 vor 1.0.**
11. **Vorsteuer der Umlage direkt nach Umlageanteil, Rest nach Fläche** (UStAE 15.17 Abs. 2 Satz 6, Abs. 7), mit Anzeige
    der Flächenrechnung, wo sie abweicht.
12. **E-Rechnung als eigene Stufe bis Ende 2027.** § 27 Abs. 38 Nr. 2.
13. **#697 Teil 1 vor Stufe 2**, Vorwegabzug unabhängig.

Wirklich offen (keine Quelle entscheidet; Mietfuchs zeigt, statt zu behaupten): Zeitraum der Steuer auf die Spitze
(2.9/1), Zeile 27 bei rückgezahlter Steuer (2.9/3), Umlageschlüssel als direkte Zuordnung (2.9/2), Bruchteilsgemeinschaft
(2.9/5), „unmittelbare Nähe“ (2.9/4), Kaution (2.9/7), Anlage V 2026 (nachtragen, wenn veröffentlicht). Keiner dieser Punkte
hält eine Stufe auf.

## 9. Prüfung der fertigen Funktion

- **Bedienläufe als Laie je Fall** (A bis G), im Browser, ohne Entwickler: Stellplatz anlegen und Auszug mit zwei
  Eingängen buchen (B), Laden mit Option abrechnen und drucken (C), Laden ohne Option (D, darf nichts von Umsatzsteuer
  zeigen), Arzt mit „Option“ (E1, muss abgelehnt werden), Teiloption (E2), Kleinunternehmer mit PV (F1), Option ab Juli
  (G1). Jede Rückfrage wird beim ersten Lesen verstanden oder ihr Text geändert. Danach der Lauf „nur Wohnungen“: keine
  neue Frage, kein neuer Hinweis (Zusage aus CLAUDE.md).
- **Unabhängige Durchsicht Recht/Steuer** mit frischem Kontext, an Gesetz, UStAE 13.11.2026 und den Urteilen im Volltext
  (Liste 2.9/9), vor Stufe 1 und vor Stufe 2.
- **Durchsicht Geld/Daten** je Stufe: Invarianten I1 bis I6, Migrationskette, Backup und Wiederherstellen, Umstieg,
  eingefrorener Stand mit und ohne `vat`, Exporte; bei gestapelten PRs die Integrationsdurchsicht mit Praxislauf.
- **Zweite, unabhängige Rechnung der Zahlenbeispiele**: Ein Prüfer rechnet die Fälle aus Abschnitt 3 ohne Mietfuchs mit
  Bruch-Arithmetik nach (eigenes Skript, nicht aus calc.ts), wie hier für C1, C2, C3, E2, G1 und G3 schon geschehen; die
  Golden-Tests werden erst festgeschrieben, wenn beide Rechnungen auf den Cent übereinstimmen.
- **Rechtsregister**: neue Parameter mit `retrieved` und `checked`; die Release-Sperre greift, solange etwas `unchecked` ist.
