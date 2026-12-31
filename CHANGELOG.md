# Changelog

Alle nennenswerten Änderungen an Mietfuchs. Das Format orientiert sich an
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), die Versionen an
[Semantic Versioning](https://semver.org/lang/de/).

## [Unveröffentlicht]

### Behoben

- **Anlage V: Eine kurze Eigennutzung mitten im Jahr machte Ihren privaten Anteil nach Personen falsch.** Haben Sie eine Wohnung zwischendurch selbst
  genutzt und lief das Mietverhältnis danach weiter, zählte die Zeit danach mit einer Person, gleich wie viele dort wohnen. Beispiel: Müll 1.200 €, Sie wohnen allein, die zweite
  Wohnung ist von April bis Juni ebenfalls Ihre, sonst mit zwei Personen vermietet: privat sind 545,02 €, bisher waren es 667,32 €. Wohnt im Mietverhältnis
  niemand, war der private Anteil dagegen zu niedrig, 855 € statt 1.200 €. Jetzt zählen die wirklichen Bewohner, auch mit Vorwegabzug für Gewerbe, und der Rechenweg sagt es.
  Ebenfalls zu niedrig war er mit Vorwegabzug, wenn Ihr eigener Laden im Jahr zu Ihrer Wohnung wurde und für alle Wohnungen 0 Personen eingetragen sind. Die Abrechnungen
  Ihrer Mieter ändern sich nicht. Hatten Sie so einen Fall oder einen aus den nächsten vier Einträgen, öffnen Sie die Seite *Steuer* für das Jahr noch einmal und vergleichen Sie den Betrag mit Ihrer Erklärung ([#1588](https://github.com/speedone/mietfuchs/issues/1588)).
- **Anlage V: Eine kleine Garage außerhalb der Abrechnung konnte Ihren privaten Anteil nach Personen stark verändern.** Lag eine Einheit außerhalb der Abrechnung,
  rechnete Mietfuchs jeden Abschnitt des Jahres für sich, die Abrechnung dagegen das ganze Jahr zusammen. Beispiel: 1.200 € nach Personen, Sie ziehen am 1. Juli
  in eine Wohnung, in der vorher vier Personen wohnten: privat sind 173,45 €, mit einer winzigen Garage außerhalb waren es 302,44 €. Jetzt geht zuerst der Teil der Einheit
  außerhalb nach Fläche ab, den Rest teilen alle Bewohner des Jahres wie in der Abrechnung. Ebenso folgen Läden mit Vorwegabzug ihr jetzt auch dann, wenn im selben Jahr ein
  Laden zur Wohnung wird. Dadurch kann sich auch der unentgeltliche Teil ändern
  ([#1592](https://github.com/speedone/mietfuchs/issues/1592)).
- **Anlage V: Lag eine Garage nur einen Teil des Jahres außerhalb der Abrechnung, war Ihr privater Anteil nach Personen oft zu niedrig.** Das geschah, wenn an manchen
  Tagen für keine Wohnung Personen eingetragen sind, etwa vor einem Einzug, auch mit Vorwegabzug für Gewerbe. Beispiel: Müll 1.200 €, zwei gleich große Wohnungen. In die eine ziehen im April zwei
  Mieter, in die andere am 1. Juli Sie zu zweit, davor ist niemand eingetragen. Privat sind 362,43 €. Zählte eine Garage mit 1 m² ab Februar nicht mehr zur Abrechnung, waren es
  nur 300,81 €, jetzt sind es 360,53 € ([#1593](https://github.com/speedone/mietfuchs/issues/1593)).
- **Anlage V: Fehlt die Personenzahl Ihrer eigenen Wohnung, zog Mietfuchs in einigen Fällen zu viel ab.** Das betraf Häuser mit Vorwegabzug für Gewerbe, in denen
  ein Laden im Jahr zur Wohnung wurde, und eigene Wohnungen, für die auch die Fläche fehlt. Beispiel: Kauf am 1. Juli, ab da nur noch Wohnungen, Müll 1.200 €: privat ist
  alles, bisher galten 480 € als unentgeltlich vermietet. Wird Ihr eigener Laden am 1. Juli zu Ihrer Wohnung, sind 842,96 € privat statt 480 €. Haben Sie daneben eine zweite
  eigene Wohnung mit 0 Personen, zählt auch ihr Teil, und was privat ist, zieht Mietfuchs nicht noch einmal als unentgeltlich ab. Das gilt auch für Jahre, deren Abrechnung Sie schon
  abgeschlossen haben. In einer offenen Abrechnung steht dieser Betrag auf Ihrer Vermieterseite jetzt als Eigennutzung statt als Leerstand, auch ohne Vorwegabzug: Wird Ihr Laden am 1. Juli zu Ihrer Wohnung und wohnt daneben
  ein Mieter, sind es von 1.200 € 302,47 € statt 0 €. Ihre Mieter zahlen dasselbe. Bitte tragen Sie die Personenzahl
  unter *Stammdaten* ein, dann rechnet Mietfuchs genau ([#1590](https://github.com/speedone/mietfuchs/issues/1590)).
- **Anlage V: Fehlt einer Wohnung die Fläche und den Wohnungen der Zähler, zahlte Ihre eigene Wohnung den ganzen Verbrauch.** Ist nur der Hauptzähler abgelesen, teilt
  Mietfuchs das Wasser für die Steuer nach Fläche auf, und eine Wohnung ohne eingetragene Fläche zählte mit 0 m². Beispiel: 1.200 €, Ihre Wohnung 50 m², die vermietete ohne
  Fläche: privat waren 1.200 €, jetzt sind es 600 €. Fehlte die Fläche Ihrer eigenen, war gar nichts privat. Eine fehlende Fläche zählt jetzt mit der durchschnittlichen der übrigen, wie schon beim Rest des
  Hauptzählers, und der Rechenweg bittet Sie, sie einzutragen ([#1609](https://github.com/speedone/mietfuchs/issues/1609)).
- **CO₂-Kosten: Abzug nur noch nach dem Brennstoff, auch ohne Kennzeichen.** War die Brennstoffrechnung nicht als „Brennstoff/Energie“ gekennzeichnet, verteilte
  Mietfuchs Ihren Anteil an den CO₂-Kosten nach allen Heizkosten, auch nach Strom, Wartung und Ablesung. Stand eine Wohnung leer oder waren die Kosten nach
  verschiedenen Schlüsseln verteilt, bekam ein Mieter zu viel oder zu wenig abgezogen. Beispiel: 3.000 € Gas nach Fläche, 3.000 € Strom nur für eine Wohnung mit
  20 % der Fläche, die übrigen stehen leer, Ihr Anteil an den CO₂-Kosten 1.900 €: Der Mieter bekam 1.140 € abgezogen, jetzt 380 €, also 20 %. Hat kein Mieter etwas vom
  Brennstoff bezahlt, zieht Mietfuchs nichts mehr ab. Fehlt die Angabe an mehreren, verschieden verteilten Positionen, nennt eine Warnung je Mieter den abgezogenen Betrag und
  die Spanne der möglichen. Hat ein Messdienst abgerechnet und sind keine Einzelbeträge je Mieter eingetragen, zählen weiter alle Positionen, denn der Brennstoff kann in seiner Rechnung
  stecken; auch dann nennt die Warnung die Spanne. Ist dort Brennstoff gekennzeichnet und reicht er für die CO₂-Kosten aus, zählt nur er. Dasselbe gilt für die Hälfte von Netzentgelten und Biobrennstoff. Machen die CO₂-Kosten mehr
  als die Hälfte des gekennzeichneten Brennstoffs aus, fragt eine Warnung nach fehlenden Abschlägen. Was zu tun ist: Wählen Sie auf der Seite *Kosten* unter „Teil der
  Heizkosten“ bei jeder Brennstoffposition, auch bei Abschlägen, „Brennstoff/Energie“ und bei den übrigen Positionen Betrieb oder Messung. Ist alles gekennzeichnet oder gleich verteilt, ändert
  sich nichts, außer beim Messdienst ohne Einzelbeträge: Dort zählt gekennzeichneter Brennstoff erst jetzt allein. Die Abrechnung des Mieters nennt jetzt den Maßstab, wenn ohne Betrieb und Messung verteilt ist. Außerdem nennt das Blatt mit den CO₂-Angaben bei einer leeren Wohnung den Leerstand als Grund, wenn nichts abgezogen wird
  ([#1626](https://github.com/speedone/mietfuchs/issues/1626)).
- **Vorschlag für die Vorauszahlung nach einem verkürzten Zeitraum: CO₂-Abzug neben der Abrechnung eines Messdienstes.** Teilt Mietfuchs die CO₂-Kosten
  nach der Abrechnung eines Messdienstes auf oder zieht es den Anteil ab, den dieser ausweist, rechnete der Vorschlag den Abzug mit dem Durchschnitt aller Heizkosten auf ein Jahr hoch, seit Version 0.30.0 auch bei Verteilung nach Fläche. Die
  CO₂-Kosten wachsen aber mit dem Brennstoff. Beispiel: Abrechnung Januar bis Juni, Gas 1.500 €, Betriebskosten der Heizung 700 € ohne Leistungszeitraum: Der Vorschlag war 115 €, jetzt 111 €
  im Monat. Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn mit dem neuen; damit er stimmt, muss der Brennstoff als
  „Brennstoff/Energie“ gekennzeichnet sein ([#1630](https://github.com/speedone/mietfuchs/issues/1630)).
- **Anlage V bei verbilligter oder unentgeltlicher Vermietung: Neben einer getrennten Heizkostenabrechnung war die Kürzung aller Kosten
  falsch verteilt.** Mietfuchs kürzte dort jede Position nach Wohnfläche statt nach dem Anteil laut Abrechnung, auch Versicherung, Wasser
  oder Müll. Dasselbe geschah, wenn die Abrechnung des Hauses nicht von Januar bis Dezember geht. Beispiel: zwei gleich große Wohnungen mit drei
  und einer Person, beide verbilligt vermietet zu 40 und 20 % der ortsüblichen Miete, Versicherung 1.200 € nach Personen. Laut Abrechnung entfallen
  900 und 300 € darauf, nicht abziehbar sind also 780 €; bisher waren es 840 €. Es kann auch umgekehrt sein, dann haben Sie zu viel abgezogen. Jetzt folgt
  jede Position der Abrechnung, die sie verteilt; nur was diese nicht verteilt oder für eine Wohnung nicht kennt, geht weiter nach Fläche. Der private Teil und die Abrechnungen Ihrer
  Mieter ändern sich nicht. Haben Sie verbilligt vermietet und rechnen die Heizung getrennt oder nicht nach dem Kalenderjahr ab, öffnen Sie die Seite
  *Steuer* für die betroffenen Jahre noch einmal und vergleichen Sie den Betrag „unentgeltlich“ mit Ihrer Erklärung
  ([#1604](https://github.com/speedone/mietfuchs/issues/1604)).
- **Anlage V bei verbilligter oder unentgeltlicher Vermietung: Umlagefähige Kosten eines anderen Jahres kürzte Mietfuchs nach den falschen
  Mietern.** Bezahlten Sie eine Rechnung erst im Folgejahr oder nach dem Verkauf, zählten die Wohnfläche und die Mieter des Jahres der Zahlung, nach dem
  Verkauf die des letzten Jahres im Besitz. Beispiel: Versicherung 1.200 € für 2026, bezahlt 2027, zwei gleich große Wohnungen. In einer wohnte bis Ende
  2026 ein Angehöriger für ein Viertel der ortsüblichen Miete, danach ein Mieter zum ortsüblichen Preis. Nicht abziehbar sind 450 €; bisher war es
  nichts, und Sie zogen zu viel ab. Es kann auch umgekehrt sein. Jetzt zählt die Zeit, für die die Kosten sind, soweit Ihnen das Haus da gehörte. Für einen Mieter, der
  im Steuerjahr nicht dort wohnte, gilt die Quote eines Jahres, in dem er dort wohnte, sonst die des Steuerjahrs; das ist eine
  Auslegung. War die Quote desselben Mieters im Jahr der Kosten eine andere, nennt der Rechenweg beide und den Betrag, der sich damit ergäbe, die Karte und der Druck ab 10 € Unterschied je Wohnung. Die Karte „Verbilligte
  Vermietung“ trennt frühere von heutigen Mietverhältnissen und erscheint auch für eine Wohnung, die im Steuerjahr leer steht oder die Sie selbst nutzen.
  Nicht umlagefähige Kosten eines früheren Jahres, etwa eine Reparatur, kürzt Mietfuchs weiter nach den Mietern des Jahres der Zahlung
  ([#1631](https://github.com/speedone/mietfuchs/issues/1631)). Haben Sie verbilligt vermietet und Kosten in einem anderen Jahr bezahlt, als sie entstanden
  sind, prüfen Sie die Seite *Steuer* für das Jahr der Zahlung ([#1604](https://github.com/speedone/mietfuchs/issues/1604)).
- **Anlage V bei verbilligter oder unentgeltlicher Vermietung: Nach dem Verkauf fehlte die Kürzung, wenn Sie die Wohnung zuletzt selbst nutzten.** Kosten, die Sie erst im Jahr
  nach dem Verkauf bezahlten, blieben dann für die verbilligte Zeit davor ungekürzt, ohne Hinweis. Beispiel: verkauft im Mai 2027, eine von zwei gleich großen Wohnungen bis
  Februar 2027 für ein Fünftel der ortsüblichen Miete an Angehörige vermietet, Versicherung 1.200 € für 2027, bezahlt 2028. Nicht abziehbar sind neben Ihrem privaten Teil
  181,87 €; bisher war es nichts. Trifft das auf Sie zu, prüfen Sie die Seite *Steuer* für die Jahre nach dem Verkauf
  ([#1604](https://github.com/speedone/mietfuchs/issues/1604)).
- **Anlage V bei verbilligter oder unentgeltlicher Vermietung: Bei einer eigenen Heizperiode in der Abrechnung des Hauses rechnete die Kürzung
  der Heizkosten mit den falschen Tagen**, nämlich mit dem Zeitraum des Hauses statt mit der Heizperiode. Beispiel: Heizperiode Oktober 2026
  bis September 2027, zwei gleich große Wohnungen, Gas 1.200 €, eine Wohnung unentgeltlich überlassen, erst an den einen und ab Januar 2027 an einen anderen
  Angehörigen. Nicht abziehbar sind 600 €; bisher fehlten die 151,23 € aus der Zeit bis Dezember, und Sie zogen zu viel ab. Jetzt ist die Kürzung dieselbe, ob Sie die
  Heizung getrennt oder mit dem Haus abrechnen. Haben Sie verbilligt vermietet und beginnt Ihre Heizperiode nicht mit der Abrechnung des
  Hauses, öffnen Sie die Seite *Steuer* für die betroffenen Jahre noch einmal und vergleichen Sie den Betrag „unentgeltlich“ bei den
  Heizkosten mit Ihrer Erklärung ([#1608](https://github.com/speedone/mietfuchs/issues/1608)).
- Vorschlag für die neue Vorauszahlung: Lag ein Zwölftel der Kosten eines Jahres genau auf einem halben Euro, schlug Mietfuchs nach
  einem verkürzten Zeitraum oder einem Einzug im Jahr manchmal 1 € zu wenig vor, zum Beispiel 131 € statt 132 € bei 131,50 € im Monat.
  Jetzt wird ein halber Euro immer aufgerundet. Die Abrechnung selbst ändert sich nicht, und zu tun ist nichts; eine schon
  vereinbarte Vorauszahlung bleibt, wie sie ist ([#1614](https://github.com/speedone/mietfuchs/issues/1614)).
- Zimmer mit 0 m² hinter dem Zähler ihrer Wohnung: Wird der Zähler nach Fläche auf die Zimmer geteilt, zahlten bisher die übrigen
  Zimmer den ganzen Verbrauch, ohne Hinweis. Jetzt zählt ein beteiligtes Zimmer ohne Fläche mit der durchschnittlichen Fläche der übrigen
  beteiligten Zimmer, in der Abrechnung, der getrennten Heizkostenabrechnung und der Anlage V, und ein Hinweis nennt das Zimmer. Dasselbe
  gilt für den Rest des Hauptzählers und für Zwischenzähler, die nach Fläche oder Wohneinheiten gehen. Hat kein beteiligtes Zimmer der
  Wohnung eine Fläche, teilen sich die beteiligten den Zähler zu gleichen Teilen. Beispiel: Wasser 1.200 €, ein Zimmer mit 20 m² und ein
  selbst genutztes mit 0 m²: Der Mieter zahlt 600 € statt 1.200 €. Bitte tragen Sie die fehlende Zimmerfläche in den Stammdaten ein und
  sehen Sie Abrechnungen mit dieser Lage neu an; eine abgeschlossene Abrechnung bleibt, wie sie ist. Einen Raum, den niemand
  bewohnt, stellen Sie auf „nicht beteiligt“, dann zählt er mit 0 m² nicht mit. Kosten, die ohne Zähler nach Fläche oder Einheiten verteilt
  werden, rechnen weiter mit 0 m². Tragen Sie bei einem bewohnten Zimmer 0 m² ein, fragt Mietfuchs beim Speichern nach, ebenso beim Einlesen
  einer Tabelle bei jeder Einheit mit 0 m², die nicht Stellplatz, Lager oder „nicht beteiligt“ ist; mehrere solche Zeilen bestätigen Sie auf
  einmal ([#1615](https://github.com/speedone/mietfuchs/issues/1615)).
- **CO₂-Kosten: Abzug, obwohl die Mieter keinen Brennstoff bezahlt haben.** Waren an einer Heizung alle Positionen als Betrieb oder Messung gekennzeichnet und
  keine als Brennstoff, zog Mietfuchs Ihren Anteil an den CO₂-Kosten trotzdem von Strom, Wartung und Ablesung ab, und die Mieter zahlten zu wenig. Ebenso, wenn
  nur eine kleine Position ohne Angabe danebenstand, und bei Etagenheizungen je Wohnung. Beispiel: Strom und Zählermiete 660 €, CO₂-Kosten 598,59 €, davon 95 %
  für Sie: Die Mieter zahlten zusammen 91,34 €, jetzt 660 €. Statt des Abzugs steht dort jetzt ein Fehler, der den Grund nennt. Was zu tun ist: Wählen Sie bei der
  Brennstoffrechnung auf der Seite *Kosten* unter „Teil der Heizkosten“ „Brennstoff/Energie“, oder erfassen Sie sie, wenn sie noch fehlt; dann stimmt der Abzug.
  Steht eine größere Position ohne Angabe daneben, die die Brennstoffrechnung sein kann, bleibt es beim Abzug mit Hinweis; auch bei Abrechnungen eines
  Messdienstes ändert sich dadurch nichts ([#1623](https://github.com/speedone/mietfuchs/issues/1623)).
- **Hälfte von Netzentgelten und Biobrennstoff: kein Abzug, den die Brennstoffkosten nicht tragen.** Bei Heizungen nach § 43 GModG tragen Sie ab 2028 die Hälfte
  der Gasnetzentgelte, ab 2029 auch die des Pflichtanteils an Biobrennstoff. Mietfuchs zog sie bisher auch ab, wenn die erfassten Brennstoffkosten niedriger
  waren. Beispiel: Netzentgelte 1.200 €, erfasst sind aber nur 100 € Gas, eine Gutschrift von 50 € und Betriebskosten von 660 €: Die Mieter zahlten
  zusammen 110 €, jetzt 710 €. Netzentgelte, Biobrennstoff und CO₂-Kosten müssen jetzt zusammen in den Brennstoffkosten Platz haben, bei Etagenheizungen je Wohnung.
  Sonst entfällt der Abzug für Netzentgelte und Biobrennstoff, und ein Fehler nennt die Beträge und die mögliche Kürzung der betroffenen Mieter; auch das Blatt mit den
  CO₂-Angaben sagt es. Verteilt Mietfuchs den Abzug nur näherungsweise, weil die Brennstoffrechnung nicht gekennzeichnet ist, sagt ein Hinweis, dass das eine
  Näherung ist, auch wenn die CO₂-Angaben fehlen. Was zu tun ist: Vergleichen Sie
  die Angaben der Lieferung auf der Seite *Heizkosten* mit der Rechnung, und prüfen Sie, ob die Brennstoffrechnung vollständig erfasst und als „Brennstoff/Energie“
  gekennzeichnet ist ([#1624](https://github.com/speedone/mietfuchs/issues/1624)).

## [0.30.0] – 2026-12-31

### Hinzugefügt

- **Abrechnung mit Vorbehalt je Kostenart** ([#1021](https://github.com/speedone/mietfuchs/issues/1021)): Steht beim
  Abschließen noch eine Rechnung aus, etwa der Grundsteuerbescheid, wählen Sie in der Rückfrage die Kostenart unter „Eine
  Rechnung steht noch aus?“. Das Anschreiben nennt sie dann ausdrücklich als vorbehalten. Ohne Wahl ändert sich nichts.
- **Nachberechnung zu einer Abrechnung mit Vorbehalt** ([#1021](https://github.com/speedone/mietfuchs/issues/1021)): Kommt die
  Rechnung, legen Sie auf der Seite Abrechnung die Nachberechnung an. Sie stellt je Mieter nur den Unterschied bei den
  vorbehaltenen Kostenarten in Rechnung oder schreibt ihn gut, mit eigenem Schreiben zum Drucken; die versandte Abrechnung bleibt
  unverändert. Nach Ablauf der Abrechnungsfrist fordert Mietfuchs eine Nachzahlung nur, wenn Sie das ausdrücklich wählen.
  Das Ergebnis steht als eigener Posten im Mietkonto, und „Demnächst fällig“ erinnert an offene Vorbehalte.
- Stromzähler mit zwei Tarifen: Zeigt ein Zähler HT und NT, wählen Sie im Formular des Zählers „zwei Tarife“. Jede Ablesung fragt
  dann beide Stände ab, auch beim Mieterwechsel, beim Zählerwechsel, zu einem Stichtag und bei einem Zählerfoto. Tabelle, Ableseliste
  per KI und Schnittstelle nehmen beide Stände an. Mietfuchs zeigt den Verbrauch je Tarif,
  verteilt die Summe und fragt nach, wenn HT und NT vertauscht aussehen oder die Summe als Stand eines Tarifs eingetragen
  ist. Haben Sie bisher nur HT abgelesen, tragen Sie beim Umstellen den Stand NT zur letzten Ablesung nach; zählt deshalb in
  einem Abrechnungszeitraum nur HT, weist die Abrechnung darauf hin, und den Stand NT vom Beginn tragen Sie an der Ablesung davor
  nach. Als einziger Versorgungszähler einer Wärmepumpe teilt so ein
  Zähler auch Stromrechnungen über den Wechsel der Heizperiode. Wer HT und NT als zwei Zähler führt, kann dabei bleiben; für alle
  anderen Zähler ändert sich nichts ([#1023](https://github.com/speedone/mietfuchs/issues/1023)).
- Eigene Vorlagen für Briefe in den Einstellungen: Unter *Einstellungen*, Reiter „Vermieter & Briefe“, stehen Ihre Vorlagen für
  Briefe an Mieter und Dienstleister jetzt unter „Vorlagen für Schreiben“. Sie legen sie dort an, ändern, kopieren und
  löschen sie, mit Vorschau aus Beispielwerten. Im Fenster „Brief schreiben“ bleibt alles wie bisher, „Vorlagen verwalten“
  führt von dort zur Liste
  ([#1309](https://github.com/speedone/mietfuchs/issues/1309)).
- Belege aus Paperless-ngx holen: Verbinden Sie Ihr Paperless-ngx unter *Einstellungen*, Reiter „Daten & Sicherung“, dann holt
  Mietfuchs alle Dokumente mit einem Schlagwort Ihrer Wahl als Kopie in den Eingang, auf Knopfdruck oder auf Wunsch jede
  Stunde. Jeder Beleg kommt nur einmal, auch wenn Sie ihn schon von Hand hochgeladen oder in Mietfuchs wieder gelöscht haben.
  Ausgewertet wird nichts von selbst. Auf Wunsch bekommen geholte Dokumente dort ein zweites Schlagwort, die übrigen bleiben.
  Der Schlüssel bleibt auf Ihrem Rechner und steht in keinem Backup. Einrichten Schritt für Schritt:
  [Belege aus Paperless-ngx](docs/paperless-ngx.md) ([#1246](https://github.com/speedone/mietfuchs/issues/1246)).
- Mehrere Dienstleister auf einmal: Im Reiter „Dienstleister“ übernimmt „Mehrere übernehmen …“ die Namen, die an Arbeiten,
  Schäden und Rechnungen stehen, in einem Schritt, den der Verlauf auch als Ganzes zurücknimmt. Was dieselbe Firma in anderer
  Schreibweise sein kann, etwa „Müller GmbH“ und „Fa. Mueller“, zeigt Mietfuchs als möglichen Doppeleintrag und überlässt
  Ihnen die Entscheidung ([#1277](https://github.com/speedone/mietfuchs/issues/1277)).
- Dienstleister aus einer CSV-Datei einlesen: „Dienstleister einlesen“ nimmt eine vorhandene Liste, auch ohne Spaltennamen oder
  aus einem Adressbuch, schlägt vor, was in welcher Spalte steht, und zeigt vor dem Speichern, was mit jeder Zeile
  geschieht. Schon Eingetragenes bleibt, Leeres wird nur ergänzt, wenn Sie es wählen ([#1277](https://github.com/speedone/mietfuchs/issues/1277)).
- Kosten aus einer CSV-Datei einlesen: „Kosten einlesen“ auf der Seite *Kosten* nimmt Ihre eigene Tabelle oder die Vorlage,
  schlägt vor, was in welcher Spalte steht, und zeigt je Zeile, was geschieht. Eine unbekannte Kostenart, ein fehlender Zeitraum
  oder ein Datum wie „03/04/2025“ wird gefragt und nie geraten; schon Erfasstes bleibt aus, Ähnliches bestätigen Sie. Eine Rechnung
  über zwei Abrechnungszeiträume wird nach Tagen geteilt, abgeschlossene Abrechnungen bleiben unverändert, und der Verlauf nimmt
  alles in einem Schritt zurück ([#1024](https://github.com/speedone/mietfuchs/issues/1024)).
- Wohnungen aus einer CSV-Datei einlesen: „Wohnungen einlesen“ in den *Stammdaten* legt Wohnungen, Gewerbe und Stellplätze mit
  Fläche, Etage, Art und Nutzung aus Ihrer Tabelle an, mit Vorschau je Zeile. Schon angelegte Wohnungen und ihre Fläche bleiben
  unverändert, Leeres ergänzt Mietfuchs nur, wenn Sie es wählen, und der Verlauf nimmt alles in einem Schritt zurück
  ([#1019](https://github.com/speedone/mietfuchs/issues/1019)).
- Kontoauszug als CSV-Datei einlesen: Bietet Ihre Bank kein camt an, nimmt der Reiter „Kontoauszug“ jetzt auch die Umsatzliste als
  CSV. Mietfuchs schlägt vor, was in welcher Spalte steht, zeigt die ersten Umsätze mit den Summen und merkt sich Ihre Zuordnung
  für das nächste Mal. Vorgemerkte Umsätze bleiben aus. Bleibt deshalb ein Tag aus, sagt Mietfuchs in der Vorschau und unter
  „Konten“, ab welchem Tag Ihre nächste Datei beginnen muss, bis er eingelesen ist. Kein Umsatz kommt doppelt, auch nicht,
  wenn er schon aus einer camt-Datei stammt; ist unklar, ob zwei Zeilen dieselbe Zahlung sind, fragt die Vorschau. „Zahlungen
  einlesen“ sagt jetzt, wenn die gewählte Datei von der Bank kommt und dorthin gehört
  ([#1018](https://github.com/speedone/mietfuchs/issues/1018)).
- Zahlungen aus einer CSV-Datei einlesen: „Zahlungen einlesen“ im *Mietkonto* übernimmt Mieten, Kautionen und Zahlungen aus
  Abrechnungen aus Ihrer eigenen Tabelle oder der Vorlage. Passt ein Name nicht eindeutig zu einem Mietverhältnis, fragt Mietfuchs
  nach, ebenso bei der Zahlungsart und bei einem Monat im Verwendungszweck. Was schon erfasst oder aus dem Kontoauszug gebucht ist, wird
  erkannt, Kautionen landen bei der Kaution, und der Verlauf nimmt alles in einem Schritt zurück
  ([#1024](https://github.com/speedone/mietfuchs/issues/1024)).
- Fehlende Anschriften mit KI lesen: Auf Knopfdruck liest eine eingerichtete KI für die angekreuzten Dienstleister die
  Anschrift aus der jüngsten Rechnung. Was nicht auf der Rechnung steht oder dem Empfänger gehört, verwirft Mietfuchs; bei
  Foto und Scan sagt es, dass Sie selbst vergleichen müssen ([#1277](https://github.com/speedone/mietfuchs/issues/1277)).
- Anschrift aus E-Rechnungen: Beim Übernehmen, mit „Anschriften ergänzen …“ und am einzelnen Dienstleister schlägt Mietfuchs
  die Anschrift vor, die in vorhandenen E-Rechnungen steht, ohne KI. Nennen mehrere Rechnungen verschiedene, ist es die der
  jüngsten, und Mietfuchs sagt es. Was schon eingetragen ist, bleibt ([#1277](https://github.com/speedone/mietfuchs/issues/1277)).
- Zugänge für andere Programme (Vorschau): Unter „Einstellungen → Zugang & Geräte“ legen Sie einen Schlüssel an, mit dem ein
  anderes Programm, ein eigenes Skript oder eine KI Ihre Daten liest: Objekte, Wohnungen und Mietverhältnisse, Abrechnungen samt
  Rechenweg und getrennter Heizkostenabrechnung, Kosten, Zähler und Verbrauch, Mietkonten und offene Posten, Ratenvereinbarungen,
  Kautionen, Fristen, Leerstand und Geldfluss. Namen der Mieter stehen dabei; Telefon, E-Mail, abweichende Anschrift, IBAN und Marktlokation nur, wenn Sie
  „Kontakt- und Bankdaten“ ankreuzen. Auf Wunsch gilt ein Zugang nur für ausgewählte Objekte und bis zu einem Tag. Sie sehen, wann er zuletzt benutzt wurde, und können ihn
  jederzeit widerrufen; das Zurücksetzen des Passworts löscht alle. Als Vorschau kann sich die Schnittstelle noch ändern. Beschrieben ist sie in
  [docs/schnittstelle.md](docs/schnittstelle.md) ([#1244](https://github.com/speedone/mietfuchs/issues/1244)).
- Zählerstände aus der Hausautomation und Belege vom Scanner kommen von selbst an: Ein Zugang für andere Programme bekommt dafür
  auf Wunsch die Rechte „Ablesungen schreiben“ und „Belege ablegen“, auch ohne etwas zu lesen. Geprüft wird wie bei der Eingabe
  von Hand; was nicht passt, lehnt Mietfuchs mit einem Grund ab, und eine wiederholte Sendung trägt nichts doppelt ein. Der
  Verlauf nennt den Zugang, rückgängig machen geht wie sonst. Von einem anderen Gerät nur über HTTPS. Anleitung mit einem
  Beispiel für Home Assistant: [docs/schnittstelle.md](docs/schnittstelle.md#zählerstände-und-belege-schicken)
  ([#1247](https://github.com/speedone/mietfuchs/issues/1247)).
- KI-Programm verbinden (Vorschau): Mit dem Installationspaket `mietfuchs-ki.mcpb` befragen Sie ein KI-Programm auf Ihrem
  Rechner, das MCP unterstützt, zu Abrechnungen, Kosten, Rückständen, Zählern und Fristen, etwa „Welche Hinweise gibt es zur
  Abrechnung 2025?“. Es liest nur, was Sie für seinen Zugang freigegeben haben, und ändert nichts. Was es liest, auch die Namen Ihrer Mieter, geht an das
  Modell, das Sie dort gewählt haben. Einrichten und Grenzen: [docs/ki-programm.md](docs/ki-programm.md) ([#1245](https://github.com/speedone/mietfuchs/issues/1245)).
- Ein verbundenes KI-Programm schlägt in Mietfuchs nach, statt aus dem Gedächtnis zu antworten: Rechtsregeln mit Fundstelle,
  Gültigkeit und Rechtsstand und das ganze Lexikon. Dazu sucht es in den freigegebenen Daten und sieht, welche Belege im
  „Eingang“ noch keiner Position zugeordnet sind. Was ein Zugang nicht lesen darf, findet auch die Suche nicht, nicht einmal
  als Zahl der Treffer ([#1304](https://github.com/speedone/mietfuchs/issues/1304)).
- Stellplatzübersicht im Bericht „Belegung“: Mit dem Filter „Stellplatz oder Garage“ stehen jetzt auch die Stellplätze da, die
  als Posten am Mietverhältnis einer Wohnung eingetragen sind, mit Mieter, Beginn und Miete oder „in der Miete enthalten“. Sie
  zählen nicht als Einheit und nie als frei. Heißt eine Einheit genauso wie ein solcher Stellplatz, weist der Bericht darauf hin,
  damit derselbe Platz nicht als vermietet und als frei durchgeht. Fehlt an einer Einheit ohne Fläche die Art, sagt der Bericht,
  dass sie nicht dabei ist. Den Filter gibt es jetzt auch in kleinen Häusern, sobald Wohnungen und Stellplätze zusammenkommen.
  Auf dem Ausdruck steht dasselbe, die CSV-Datei hat dafür zwei neue Spalten am Ende: `Stellplatz am Mietverhältnis` und
  `Stellplatzmiete (EUR)`
  ([#1276](https://github.com/speedone/mietfuchs/issues/1276)).
- Energieausweis je Gebäude: Stehen in einem Objekt mehrere Gebäude, etwa Vorderhaus und Hinterhaus, legen Sie je Gebäude
  einen Ausweis an und wählen bei „Gilt für“ seine Wohnungen. Mieterhöhung und Vergleichswohnungen nehmen dann den Ausweis,
  der zur Wohnung gehört, und ein neuer Ausweis ersetzt nur seinen Vorgänger. Ohne diese Angabe gilt ein Ausweis wie bisher
  für das ganze Objekt ([#1074](https://github.com/speedone/mietfuchs/issues/1074)).
- Angelegten Stellplatz am Mietverhältnis wählen: Mietet jemand eine Garage oder einen Stellplatz mit der Wohnung, wählen Sie bei
  „Angelegter Stellplatz“ die Einheit aus; eine freie Bezeichnung geht weiterhin. Der Bericht „Belegung“ zeigt den Stellplatz dann
  genau einmal, als vermietet mit Mieter, Beginn und Miete, und „Leerstand und Mietausfall“ zählt ihn in dieser Zeit nicht als leer.
  Gibt der Mieter ihn zurück und mietet ihn später wieder, ist er in den Monaten mit 0 € frei.
  Eine doppelte Vergabe lehnt Mietfuchs ab und nennt Mieter und Zeitraum. An Abrechnung, Mietkonto und Steuer ändert die Auswahl
  nichts ([#1313](https://github.com/speedone/mietfuchs/issues/1313)).
- Müllmeldung nur mit Summen: Mit dem Haken „Nur Summen zeigen“ stehen im Bericht, auf dem Blatt und in der CSV-Datei nur die
  Summen je Eingang und für das Objekt, ohne einzelne Wohnungen. Das geht auch zusammen mit „Nur Monate mit Änderung zeigen“.
  Fehlt etwa eine Personenzahl, steht das auf Blatt und Datei je Eingang, ohne die Wohnung zu nennen. Über dem Bericht sagt jetzt
  ein Satz bei den Knöpfen, wenn vor dem Melden etwas zu prüfen ist ([#1392](https://github.com/speedone/mietfuchs/issues/1392)).

### Geändert

- Zu welchem Haus oder welcher Wohnung ein Darlehen gehört, wählen Sie jetzt direkt im Feld „Gehört zu“, beim Anlegen und
  später. Jahreswerte und Dokumente ziehen mit um. Stehen beim bisherigen Haus Zinsen als Kostenposition, nennt Mietfuchs
  sie vor dem Speichern und verschiebt sie nicht, weil sie in die Steuerübersicht eingehen
  ([#1312](https://github.com/speedone/mietfuchs/issues/1312)).
- Nach dem Anlegen eines Darlehens öffnet sich gleich „Jahreswerte und Dokumente“, wo Sie Verträge und Jahresauszüge ablegen.
  Das Fenster „Darlehen anlegen“ weist darauf hin ([#1308](https://github.com/speedone/mietfuchs/issues/1308)).
- Leistungszeitraum je Zeile einer E-Rechnung: Nennt die Rechnung für einzelne Zeilen einen eigenen Zeitraum, kommt jede Zeile
  dorthin, wohin sie gehört, etwa die Nachberechnung ins Vorjahr, und nach Tagen geteilt wird nur, was selbst über zwei
  Abrechnungszeiträume reicht. Der Vorschlag sagt, warum eine Zeile nicht geteilt wird, und die Rechnungsansicht zeigt den
  Zeitraum. Schon ausgewertete Belege bleiben, wie sie sind, bis Sie sie erneut auswerten. Wer nach Zahlung abrechnet, wählt
  das jetzt am Beleg statt über das Jahr der Buchung; bei abweichendem Abrechnungsjahr geben Sie dabei an, wann Sie gezahlt
  haben. Heizkosten einer Heizung mit eigener Heizperiode kommen in die
  Heizperiode, in der die Leistung liegt; vorher kam eine Rechnung über Oktober bis September ein Jahr zu früh an.
  **Bitte prüfen Sie Heizrechnungen, die Sie früher aus dem Eingang gebucht haben:** Sie können in der Heizperiode davor
  stehen und bleiben dort, bis Sie sie ändern.
  Reicht die Leistung über zwei Heizperioden, kommt sie in die mit den meisten Tagen, und der Vorschlag nennt beide,
  die Vorschau auch den Betrag. Nach einem Kesseltausch gilt die Anlage, die zur Zeit der Leistung lief
  ([#1033](https://github.com/speedone/mietfuchs/issues/1033)).
- Neue Buchungen aus dem Eingang zählen für die Steuer im Jahr der Zahlung, vorgegeben ist das Jahr der Rechnung: Die Jahresrechnung
  für 2025 vom Februar 2026 steht in der Abrechnung 2025 und in der Steuer 2026. Bisher zählte sie in der Steuer 2025. Die Vorschau
  nennt das Jahr, um den Jahreswechsel auch die Zehn-Tage-Regel, und an der Position ändern Sie es. Bei einer Rechnung aus den letzten
  zwei Wochen des Jahres erinnert sie daran, dass der Tag der Zahlung entscheidet. Ersetzt eine Rechnung eine
  Schätzung, gilt ihr Jahr; kommt eine Zeile zu einer Position mit einem anderen Jahr, fragt Mietfuchs vorher. Schon gebuchte Positionen
  ändern sich nicht ([#1033](https://github.com/speedone/mietfuchs/issues/1033)).
- Der Bericht „Belegung“ nennt die Kaltmiete von heute in der Liste, ohne dass Sie „Mieter“ aufklappen. Darunter steht, was
  dazugehört: ein Stellplatz, enthaltene Nebenkosten, hinzukommende oder enthaltene Umsatzsteuer
  ([#1276](https://github.com/speedone/mietfuchs/issues/1276)).
- Weicht die heutige Rechnung von einer abgeschlossenen Abrechnung ab, nennt Mietfuchs den Grund: Sie haben seitdem Angaben
  geändert, Mietfuchs selbst rechnet heute anders, oder beides, dann mit den Beträgen je Mieter. Lässt es sich nicht mehr
  feststellen, steht das da. Auch die Nachberechnung sagt es und rät nicht zu ihr, wenn nur Mietfuchs anders rechnet. Ein
  einzelner Cent aus dem Runden ist nur noch ein Hinweis und ergibt keine Nachberechnung. Abgeschlossene Abrechnungen bleiben
  unverändert ([#1373](https://github.com/speedone/mietfuchs/issues/1373)).
- Eine neue Abo-Adresse für den Kalender und einen Code zum Koppeln eines Programmfensters gibt Mietfuchs nur noch auf seiner
  eigenen Seite heraus, auch im Docker-Image, beim Start aus dem Quellcode und mit `NKA_AUTH=off`. Wer Mietfuchs
  ohne dessen Anmeldung unter einer eigenen Domain öffnet, etwa hinter einem Proxy, der selbst nach einem Passwort fragt,
  trägt den Namen dafür einmal in `NKA_ALLOWED_HOSTS` ein. Mit Anmeldung, unter der IP-Adresse, `localhost` und Namen im Heimnetz
  ist nichts zu tun; `deploy/compose.caddy.yml` trägt den Namen schon ein. Vorhandene Abo-Adressen und gekoppelte Fenster gelten weiter
  ([#1513](https://github.com/speedone/mietfuchs/issues/1513)).

### Behoben

- Ratenvereinbarung über einen Mietrückstand: Kam nach dem Anlegen eine frühere Teilzahlung zurück, etwa als Rücklastschrift, zählten
  pünktlich gezahlte Raten nicht mehr. Das Fenster nannte sie überfällig, und mit Verfallklausel hieß es, der ganze Rest könne verlangt
  werden. Dasselbe geschah, wenn Sie danach eine ältere Zahlung löschten oder die Miete für den Monat erhöhten. Jetzt bleiben
  gezahlte Raten gezahlt, und das Fenster nennt den Betrag, der daneben offen ist. Der Rückstand im Mietkonto stimmte. Der Fehler
  steckt auch in 0.29.0: Haben Sie wegen einer angeblich überfälligen Rate gemahnt, sehen Sie die Vereinbarung noch einmal an
  ([#1552](https://github.com/speedone/mietfuchs/issues/1552)).
- **Anlage V: Nach dem Verkauf eines Hauses liefen die Raten von verteiltem Erhaltungsaufwand weiter, und im Jahr des
  Verkaufs fehlte der Rest.** Archivieren Sie ein Objekt mit dem Grund „verkauft“, zieht Mietfuchs den noch offenen Rest
  jetzt im Jahr des Übergangs auf einmal ab (§ 82b Abs. 2 Satz 1 EStDV). Beispiel: 1.200 € aus 2025 auf drei Jahre
  verteilt, Übergang am 30.06.2026: bisher je 400 € in 2026 und 2027, jetzt 800 € in 2026 und nichts mehr in 2027.
  Betroffen sind Sie, wenn Sie größeren Erhaltungsaufwand verteilt, das Objekt während der Verteilung verkauft und beim
  Objekt unter „Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr“ kein Jahr oder ein späteres eingetragen haben. Das gilt auch für
  schon archivierte Objekte und damit für vergangene Jahre; Abrechnungen für Mieter ändern sich nicht. Was zu tun ist: Haben
  Sie die Anlage V für das Jahr des Verkaufs oder ein späteres schon abgegeben, vergleichen Sie die Zahlen und fragen Sie Ihren
  Steuerberater. Prüfen Sie dabei auch das Datum des Übergangs am archivierten Objekt, denn sein Jahr entscheidet; es zählt der
  Übergang von Nutzen und Lasten, nicht der Kaufvertrag. In den Jahren nach dem Verkauf sagt die Steuerseite, wann der Rest
  abgezogen wurde. Von eingetragenem Jahr und Verkauf gilt das frühere, für Rechnungen, die nach dem
  eingetragenen Jahr bezahlt wurden, der Verkauf. Was erst nach dem Jahr des Verkaufs oder der Übertragung bezahlt ist, wird nicht mehr
  verteilt, sondern zählt ganz im Jahr der Zahlung, mit einer Warnung zur Klärung. Sonst ändert sich bei „übertragen“, „selbst genutzt“ und „sonstiges“ und wenn keine
  Wohnung mehr vermietet ist, keine Zahl; laufen dort Raten weiter, weist die Steuerseite jetzt darauf hin.
  Betroffen ist auch Version 0.29.0 ([#1521](https://github.com/speedone/mietfuchs/issues/1521)).
- **Kontoauszug: Eine zurückgegangene Miete wurde als Guthaben-Auszahlung vorgeschlagen.** Kennzeichnet die Bank eine
  Rücklastschrift nur im Geschäftsvorfall, im Buchungstext oder im Verwendungszweck, schlug Mietfuchs „Nachzahlung oder
  Guthaben“ vor. So gebucht, galt die Miete weiter als bezahlt. Beispiel: 850 € Miete am 02.06., am 04.06. gehen 850 €
  zurück, der Mieter zahlt nicht noch einmal: Der Juni stand als bezahlt da, obwohl 850 € fehlen. Jetzt schlägt Mietfuchs gelb vor, diese
  Miete zurückzunehmen, auch wenn die Bank ein Entgelt mit abzieht (853,50 €: 850 € Miete, 3,50 € bleiben als Rest). Passt
  keine Miete eindeutig, fragt die Zeile nach, auch wenn für den genannten Monat keine offen ist; ein echtes Guthaben bleibt
  ein Guthaben. Auf einem Mischkonto fiel eine Rückgabe ohne bekannte IBAN still weg; die Vorschau nennt sie jetzt mit Tag
  und Betrag. Kam eine eigene Überweisung an den Mieter zurück, war sie grün mit einer erfassten Miete verknüpft; jetzt fragt
  die Zeile nach, und nennt nur der Verwendungszweck die Rückgabe, ist der Vorschlag gelb. Haben Sie sie schon anders als Miete von Hand erfasst, schlägt Mietfuchs gelb vor, sie damit zu verknüpfen. „Alle Ausgänge ohne Vorschlag beiseitelegen“ lässt auch Rückgaben ohne IBAN stehen. **Zu tun:** Sehen Sie im Mietkonto nach, ob eine Rücklastschrift aus dem
  Kontoauszug als „Nachzahlung oder Guthaben“ gebucht ist. Lösen Sie sie dann unter „Erledigte Umsätze zeigen“ mit „Lösen
  und Zahlung löschen“ und buchen Sie den Ausgang neu als „Miete“. Hat die Bank ein Entgelt mit abgezogen, buchen Sie nur den
  Mietbetrag als Miete, den Rest legen Sie beiseite. Früher weggefallene Rückgaben auf einem Mischkonto holt
  erneutes Einlesen nicht verlässlich nach: Meist gilt der Tag als schon eingelesen, manchmal kommt die Rückgabe dazu oder die
  Vorschau fragt nach ihr. Haben Sie sie schon von Hand erfasst, verknüpfen Sie den Umsatz mit dieser Zahlung, statt ihn neu
  zu buchen. Vergleichen Sie auf diesem Konto die Rücklastschriften Ihrer Bank mit dem Mietkonto und erfassen Sie eine
  fehlende als Zahlung der Art „Miete“ mit Minus. Bei schon mit 0.29.0 eingelesenen Rücklastschriften fehlt das Kennzeichen
  der Bank: Nennt auch der Verwendungszweck sie nicht, legt „Alle Ausgänge ohne Vorschlag beiseitelegen“ sie mit beiseite. Prüfen
  Sie vorher die offenen Ausgänge
  ([#1512](https://github.com/speedone/mietfuchs/issues/1512)).
- **Mietkonto: Eine zurückgegangene Miete öffnete den falschen Monat**, auch wenn die Rückgabe ihren Monat nannte. Mietfuchs
  nahm immer die zuletzt bezahlten Monate zurück und buchte die Rückgabe am selben Tag vor der Miete. Beispiel: Januar bis Mai
  sind bezahlt, am 02.06. kommen 850,00 € für Juni und gehen am selben Tag zurück. Offen war danach der Mai, bezahlt der
  Juni; richtig ist der Juni offen. Jetzt rechnet das Mietkonto ab einer Rückgabe mit Monat, als wäre die Zahlung für diesen
  Monat nie gekommen. War sie zu viel oder doppelt, bleibt der Monat bezahlt. Kommen mehrere Zahlungen infrage,
  gilt die mit genau demselben Betrag, sonst zuerst eine, die den Monat nennt. Eine spätere Miete ohne Monat zählt dann zuerst
  für ältere Forderungen: Ging die Junimiete (150,00 € Vorauszahlung, 700,00 € Kaltmiete) nach der Julimiete zurück, sind im Juni
  700,00 € und im Juli 150,00 € bezahlt; nennt die Julimiete den Juli, ist genau der Juni offen. Der Vorschlag im Kontoauszug
  trägt den Monat nur ein, wo er sicher ist, sonst wählen Sie ihn selbst. Betroffen sind nur negative Mietzahlungen, an
  denen bei „Für Monat (laut Verwendungszweck)“ ein Monat steht. Bei ihnen kann sich ändern, welcher Monat offen ist und damit,
  ab wann der Rückstand gilt, was die Mahnung nennt und was eine Ratenvereinbarung als gestundet zeigt. Auch Beträge können sich
  ändern: die gezahlten Vorauszahlungen einer noch nicht abgeschlossenen Abrechnung, das Jahr, zu dem die Einnahme in der Steuer
  zählt, und auch im selben Steuerjahr die Aufteilung auf Miete und Umlagen (geht die Dezembermiete am 15.02. des nächsten
  Jahres zurück, etwa 550,00 € Miete und 300,00 € Umlagen statt 700,00 € und 150,00 €; die Summe von 850,00 € bleibt). Ist eine
  Abrechnung abgeschlossen, kann der Rückstand, den die Mahnung nennt, sinken (etwa 700,00 € statt 850,00 €, weil 150,00 €
  Vorauszahlung schon in der Abrechnung stecken) oder steigen, während die offene Nachzahlung sinkt (etwa 1.700,00 € statt
  1.550,00 € Rückstand und 300,00 € statt 450,00 € Nachzahlung; zusammen bleiben es 2.000,00 €). Im Auszug für den Mieter steht
  an einem so verschobenen Teil „nach Rückgabe neu verrechnet“. Rückgaben ohne Monat bleiben, wie sie waren; tragen Sie den Monat
  der Miete an der Zahlung nach, wenn ein falscher Monat offen steht
  ([#1532](https://github.com/speedone/mietfuchs/issues/1532)).
- **Kontoauszug: Nach der Rücknahme eines Auszugs stand manchmal eine Lücke da, die es nicht gibt.** Überlappen sich die
  übrigen Auszüge und hatte nur der zurückgenommene einen Umsatz dieser Tage gebracht, meldete die Übersicht eine Lücke
  zwischen zwei Auszügen oder einen zu späten Beginn, obwohl die Auszüge jeden Tag abdecken. Beispiel: Auszüge 01.06. bis
  11.06., 08.06. bis 13.06. und 11.06. bis 16.06.; nach der Rücknahme des ersten stand „Lücke“ in den Tagen 11.06. bis 13.06.
  Jetzt nennt die Übersicht stattdessen den Tag, dessen Umsatz fehlt (hier den 10.06.), und die Datei, die ihn enthält: Lesen
  Sie diese noch einmal ein. Umsätze und Beträge waren nicht betroffen
  ([#1555](https://github.com/speedone/mietfuchs/issues/1555)).
- **Kontoauszug auf einem Mischkonto: Eine zurückgegangene Miete galt als privat, wenn die IBAN des Zahlers bei keinem
  Mietverhältnis stand**, auch wenn der Eingang von genau dieser IBAN kurz vorher eingelesen war. Beispiel: 650 € Miete am
  02.01., in der Rückfrage als Mieteingang beantwortet, ohne das Konto als Zahler zu merken; am 12.01. gehen 650 € als
  Rücklastschrift zurück: Der Januar blieb bezahlt. Jetzt speichert Mietfuchs die Rückgabe, wenn von derselben IBAN auf dem
  Konto ein Eingang gleicher Höhe steht, der noch nicht zurückging (auch mit bis zu 20 € Entgelt der Bank und auch, wenn beide am
  selben Tag gebucht sind), und sie steht unter „Offene Umsätze“; gebucht
  wird erst mit Ihrer Wahl. Sonst nennt der Hinweis der Vorschau jetzt die Gegenseite und sagt, ob die Datei keine IBAN nennt
  oder die IBAN nur bei keinem Mietverhältnis steht. Zahlen Sie eine Kaution oder das Guthaben einer Abrechnung an eine IBAN
  zurück, die bei keinem Mietverhältnis steht, fiel der Ausgang ebenfalls still weg; die Vorschau nennt ihn jetzt mit Tag,
  Betrag und dem Weg, ihn von Hand zu erfassen. Was zu tun ist: nichts, wenn die IBAN Ihrer Mieter am Mietverhältnis steht.
  Sonst vergleichen Sie auf einem Mischkonto Rücklastschriften und Auszahlungen an Mieter mit dem Mietkonto
  ([#1558](https://github.com/speedone/mietfuchs/issues/1558)).
- Kontoauszug: Nennt Ihre Bank in der einen Datei eine Sammelbuchung und in der anderen dieselben Zahlungen einzeln, hieß es, der
  Tag sehe „in dieser Datei anders aus (2 Umsätze statt 1)“, mit dem Rat, den früheren Import zurückzunehmen. Beispiel: 1.703 € im
  camt-Auszug, 853 € und 850 € in der MT940- oder CSV-Datei. Mietfuchs erkennt jetzt, dass es dasselbe Geld ist, auch bei
  Rückgaben. Geht es nicht genau auf, fragt es und nennt die Sammelbuchung und die schon gespeicherte Zahlung
  ([#1570](https://github.com/speedone/mietfuchs/issues/1570)).
- Kontoauszug auf einem Mischkonto: Nannte eine frühere Datei bei einer Rücklastschrift den Mieter nicht, steht die Rückgabe nur in
  der Tagessumme der privaten Umsätze, und die Miete gilt weiter als bezahlt. Nennt eine spätere Datei den Mieter, sagt die Vorschau es
  jetzt und nennt den Weg ins Mietkonto. Bei einer schon eingelesenen Rückgabe, in der das Entgelt der Bank steckt, nennt der
  Vorschlag jetzt ebenfalls die mögliche Rückgabe einer Miete ([#1570](https://github.com/speedone/mietfuchs/issues/1570)).
- Kontoauszug: Für die Gutschrift eines Versorgers passte keine Antwort der Rückfrage. Beispiel: 120 € „Gutschrift
  Jahresabrechnung Wasser“ von den Stadtwerken, zur Wahl standen nur „Mieteingang“, „Kaution“ und „privat“. Die Rückfrage
  nennt jetzt den Weg: „privat“ wählen und die Gutschrift auf der Seite Kosten als Kostenposition mit Minus erfassen, damit
  sie die Abrechnung mindert ([#1559](https://github.com/speedone/mietfuchs/issues/1559)).
- Bedienung: „Hier beheben“ am Hinweis „Zähler deckt nicht die ganze Zeit ab“ öffnete die Wohnung in den Stammdaten, wo sich
  keine Ablesung nachtragen lässt; der Knopf führt jetzt auf die Seite Zähler zu einem Zähler dieser Wohnung. Meldet die
  Abrechnung denselben Zählerhinweis für mehrere Kostenpositionen wortgleich, etwa für Frischwasser und Abwasser, steht er
  einmal da und nennt beide, und das Cockpit zählt ihn einmal; ein Hinweis mit einem Betrag in Euro oder mit einer Einstellung,
  die an jeder Position zu ändern ist, bleibt einzeln. Die Seite Zähler sagt, welcher Stand fehlt
  („Es fehlt der Stand zum 31.12.2025.“). Der Hinweis zum privaten Teil auf der Seite Steuer ist ein ganzer Satz, und die
  Frage zum Wärmeschutz beim Einrichten der eigenen Heizkostenabrechnung hat ein „Woran erkenne ich das?“. An Beträgen ändert
  sich nichts ([#1560](https://github.com/speedone/mietfuchs/issues/1560)).
- **Kontoauszug: Eine Kaution in Höhe der Monatsmiete wurde grün als Miete vorgeschlagen**, auch mit „Kaution“ im
  Verwendungszweck. Beispiel: Miete und Kaution je 850 €, Eingänge am 02.01. („Kaution“) und am 03.01. („Miete“): Mit „Alle grünen
  übernehmen“ galt der Februar als bezahlt und die Kaution als offen. Jetzt ist der erste Eingang gelb als Kaution
  vorgeschlagen. Fehlt das Wort, sind beide gelb, und Sie wählen.
  Nennen mehrere Eingänge die Kaution, wird zusammen nie mehr als die vereinbarte vorgeschlagen; 1.700 € „Miete und Kaution“ in
  einer Überweisung teilt der Vorschlag auf. Die Rückfrage zu „Alle grünen übernehmen“ nennt
  außerdem Anzahl und Betrag je Art. **Zu tun:** Betroffen sind Sie nur, wenn eine Kaution genau so hoch ist wie die Monatsmiete mit Vorauszahlung.
  Sehen Sie dann im Mietkonto nach, ob die Kaution als Miete gebucht ist. Lösen Sie sie in dem Fall unter „Erledigte Umsätze
  zeigen“ mit „Lösen und Zahlung löschen“ und buchen Sie den Eingang neu als „Kaution erhalten“. Betroffen ist auch 0.29.0
  ([#1517](https://github.com/speedone/mietfuchs/issues/1517)).
- Kontoauszug: Haben Sie eine Zuordnung gelöst, die Zahlung behalten und den Umsatz wieder mit ihr verknüpft, hieß es beim
  Löschen „Diese Zahlung haben Sie selbst erfasst“, obwohl sie aus dem Auszug stammt. Der Satz stimmt jetzt und nennt den Weg:
  im Mietkonto unter „Zahlungen“ löschen. Beträge waren nicht betroffen
  ([#1522](https://github.com/speedone/mietfuchs/issues/1522)).
- **Nach einem abgebrochenen Update nennt Mietfuchs jetzt die richtige Sicherung.** Blieb das Update der Datenbank mittendrin
  stecken, etwa weil die Festplatte voll war, stand in der Meldung „an Ihren Daten ist nichts verändert“. Daten fehlten
  auch nicht, die vorige Version konnte die Datenbank aber nicht mehr lesen. Jetzt sagt Mietfuchs, dass das Update angefangen
  und nicht fertig ist, wie Sie es fortsetzen und mit welcher Sicherung Sie zur vorigen Version zurückkommen. Ein weiterer
  Start setzt das Update fort und lässt diese Sicherung liegen; bisher kam jedes Mal eine weitere mit dem halb umgestellten
  Stand dazu ([#1523](https://github.com/speedone/mietfuchs/issues/1523)).
- **Nach einem Absturz ein Backup einspielen beschädigt die Datenbank nicht mehr.** Endet Mietfuchs mitten im Speichern, kann neben
  `mietfuchs.sqlite` eine Datei `mietfuchs.sqlite-journal` liegen bleiben. Spielten Sie dann ein Backup ein, bevor Mietfuchs
  sie aufgeräumt hatte, waren der eingespielte und der bisherige Stand unlesbar; das Backup selbst blieb heil. Mietfuchs legt sie jetzt mit der
  bisherigen Datenbank beiseite. Auch die Anleitung für den Weg zurück zu einer älteren Version nennt sie und rät, die
  Sicherung zu kopieren statt umzubenennen ([#1530](https://github.com/speedone/mietfuchs/issues/1530)).
- **Stromausfall oder Absturz beim Einspielen eines Backups: Mietfuchs zeigte danach einen leeren Bestand.** Verloren war
  nichts, beide Stände lagen im Datenordner, nur sagte Mietfuchs es nicht. Jetzt führt der nächste Start das Einspielen zu
  Ende. Ist die neue Datenbank dafür nicht brauchbar, legt er keine leere an, sondern nennt die Dateien mit den beiden Ständen und was zu
  tun ist. Das gilt auch beim Einspielen einer Sicherung und beim Übernehmen der Daten aus einem bisherigen Mietfuchs
  ([#1533](https://github.com/speedone/mietfuchs/issues/1533)).
- **Update unter Windows: Hielt ein anderes Programm die Sicherung fest, riet Mietfuchs, den Speicherplatz zu prüfen.** Vor einem
  Update der Datenbank legt Mietfuchs eine Sicherung an. Hielt ein Virenscanner oder der Abgleich mit einem Online-Speicher
  die frisch geschriebene Datei einen Augenblick fest, startete Mietfuchs ohne Daten und nannte den Speicherplatz als Grund,
  obwohl genug frei war. Jetzt versucht Mietfuchs es einige Male; bleibt die Datei fest, nennt die Meldung diese Ursache und
  rät zum Neustart. Der Hinweis auf den Speicherplatz steht nur noch da, wenn der Datenträger voll ist. Verloren ging in
  keinem Fall etwas ([#1561](https://github.com/speedone/mietfuchs/issues/1561)).
- **Stromausfall oder Absturz beim Einspielen eines Backups, bevor der Bestand ausgetauscht war: Mietfuchs sagte nicht, dass
  nichts eingespielt wurde.** Der nächste Start räumte auf und zeigte den bisherigen Bestand, als wäre nichts gewesen. Jetzt
  steht beim Start in der Konsole, unter Linux auch als Mitteilung des Systems, dass das Einspielen nicht stattgefunden hat und
  der bisherige Bestand weiter gilt. Das gilt auch beim Einspielen einer Sicherung und beim Übernehmen der Daten aus einem
  bisherigen Mietfuchs. Im Programmfenster sehen Sie diese Zeile noch nicht
  ([#1565](https://github.com/speedone/mietfuchs/issues/1565)); prüfen Sie nach einem Absturz beim Einspielen dort bitte
  selbst, ob der Bestand der erwartete ist ([#1562](https://github.com/speedone/mietfuchs/issues/1562)).
- **Getrennte Heizkostenabrechnung: Beim Schlüssel „Anzahl der Geräte“ blieb der ganze Betrag bei Ihnen.** Mietfuchs meldete,
  es seien keine Geräte eingetragen, obwohl sie es waren. Beispiel: 1.200 € Gas, zwei Wohnungen mit je einer Gastherme: 0 € statt
  je 600 € bei beiden Mietern. Jetzt verteilt die getrennte Heizkostenabrechnung wie die Abrechnung des Hauses. Was zu tun ist:
  Rechnen Sie die Heizung getrennt ab und verteilen dabei nach Geräten, sehen Sie die Heizkostenabrechnung neu an.
  Abgeschlossene Abrechnungen bleiben, wie sie sind. Hätte ein Mieter mehr zahlen müssen, können Sie das in der Regel nicht mehr
  nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB). Betroffen ist auch
  Version 0.29.0 ([#1607](https://github.com/speedone/mietfuchs/issues/1607)).
- **Eigene Heizkostenabrechnung: Der Mieter trug Heizkosten auch für Tage, an denen Sie die Wohnung schon selbst nutzten.**
  Läuft ein Mietverhältnis laut Ihren Angaben weiter, obwohl die Wohnung laut Nutzungswechsel schon selbst genutzt oder
  „ausgenommen“ ist, trägt der Mieter jetzt auch die Heizkosten nur für die vermietete Zeit, wie schon bisher alle übrigen
  Kosten. Beispiel: zwei Wohnungen je 70 m², 4.000 € Heizkosten, 70 % nach Verbrauch, eine Wohnung ab 01.07. selbst genutzt
  (abgelesen 5.000 kWh bis 30.06., 9.000 kWh im Jahr, nebenan 10.000 kWh), beim Mietverhältnis fehlt der Auszug: bisher trug der Mieter 1.926,32 €, jetzt 1.086,67 €, und 839,65 € sind Ihr
  Eigenanteil. Betroffen sind Sie, wenn Sie die Heizkosten mit Mietfuchs nach der Heizkostenverordnung abrechnen und
  die Abrechnung den Fehler „Mietverhältnis in einer Zeit ohne Vermietung“ zeigt. Der Vorschlag für die Vorauszahlung rechnet jetzt
  auch die Heizkosten von diesen Tagen auf das Jahr hoch.
  **Für die Anlage V:** Heizkosten einer Wohnung, die Sie das ganze Jahr selbst nutzen und in der trotzdem ein
  Mietverhältnis eingetragen ist, zählten als abziehbar. Sie sind jetzt Ihr Eigenanteil und damit privat.
  Das gilt auch, wenn der Mieter eine Pauschale oder Inklusivmiete zahlt; dann zeigt die Abrechnung keinen Fehler.
  Wohnte dort doch ein Mieter, tragen Sie bei der Wohnung den Nutzungswechsel ein; sonst trägt er
  keine Heizkosten, wie schon bisher keine übrigen Kosten, und Sie setzen nichts davon ab. Der Fehler sagt das jetzt dazu.
  Was zu tun ist: Tragen Sie den Auszug ein oder berichtigen Sie den Nutzungswechsel, und lesen Sie den Zähler zum Wechsel ab.
  Der Beginn Ihrer Nutzung zählt jetzt als Nutzerwechsel: Liegt die nächste Ablesung zu weit davon entfernt, fragt die Abrechnung
  nach und verteilt die Heizkosten bis dahin nicht, wie bei einem Mieterwechsel.
  Abgeschlossene Abrechnungen bleiben, wie sie sind; haben Sie eine solche schon verschickt, prüfen Sie, ob Sie dem Mieter
  zu viel berechnet haben. Betroffen ist auch Version 0.29.0 ([#1425](https://github.com/speedone/mietfuchs/issues/1425)).
- **Eigene Heizkostenabrechnung: Überschnitten sich in einer Wohnung zwei Mietverhältnisse, zahlten die Nachbarn deren
  Verbrauch mit.** Schon ein gemeinsamer Tag genügte, also Auszug und Einzug mit demselben Datum, wenn dazu die
  Zwischenablesung fehlte. Beispiel: zwei Wohnungen je 70 m², 4.000 € Heizkosten, 70 % nach Verbrauch, nur zum Jahresende
  abgelesen, Auszug und Einzug in der einen Wohnung am 31.03.: Der Mieter der anderen Wohnung trug 3.400,00 € statt
  2.073,69 €, die beiden Mieter der Wohnung zahlten 270,00 € und 332,52 € statt 866,84 € und 1.067,55 €. War zu den Wechseln
  abgelesen, zählte die gemeinsame Zeit doppelt, und die Nachbarn zahlten etwas zu wenig. Jetzt zählt der Verbrauch jeder
  Wohnung genau einmal. Den doppelt berechneten Zeitraum tragen die beiden Mieter der Wohnung weiter jeder voll, der Mehrbetrag
  steht mit Minus bei Ihnen, bis das Datum berichtigt ist. Betroffen sind Sie, wenn Sie die Heizkosten mit Mietfuchs nach der
  Heizkostenverordnung abrechnen und die Abrechnung den Fehler „Mietverhältnisse überschneiden sich“ zeigt.
  Was zu tun ist: Berichtigen Sie Auszug oder Einzug. Haben Sie eine solche Abrechnung schon verschickt, prüfen Sie auch die
  Beträge der übrigen Mieter. Betroffen ist auch Version 0.29.0
  ([#1426](https://github.com/speedone/mietfuchs/issues/1426)).
- **Überschneidende Mietverhältnisse: Mietfuchs fragt jetzt auch dort nach, ob eine weit entfernte Zwischenablesung gelten soll.**
  In der eigenen Heizkostenabrechnung verwendete es sie am Beginn und Ende der Überschneidung ohne Rückfrage. Beispiel: 4.000 €
  Heizkosten, Auszug am 30.09., der Nachmieter ist schon ab dem 15.09. eingetragen, abgelesen wurde erst am 10.11.: Der Vormieter trug
  1.415,58 €, nach Gradtagen geteilt sind es 1.232,84 €. Jetzt verteilt Mietfuchs die Heizkosten dieser Heizanlage erst, wenn das
  geklärt ist. Was zu tun ist: Berichtigen Sie Auszug oder Einzug; stimmen beide, wählen Sie auf der Seite Heizkosten
  „Ablesung verwenden“ oder „Nach § 9b Abs. 3“ ([#1444](https://github.com/speedone/mietfuchs/issues/1444)).
- **Geschätzte Wohnung mit Mieterwechsel: Die Heizkosten der ganzen Anlage blieben stehen, ohne dass Sie es lösen konnten.** Haben Sie
  den Verbrauch einer Wohnung nach § 9a HeizkostenV geschätzt und liegt eine Ablesung mehr als einen Monat neben dem Wechsel, verlangte die
  Abrechnung eine Wahl, die Knöpfe dazu fehlten aber auf der Seite Heizkosten, und alle Mieter standen auf 0 €. Jetzt fragt
  Mietfuchs dort nur noch, wenn Ihre Antwort etwas ändert, und dann mit Knöpfen. Umgekehrt galt eine solche Ablesung ohne
  Rückfrage, wenn in der Wohnung drei Mieter nacheinander wohnten und der Stand am Jahresende fehlt. Beispiel: 4.000 € Heizkosten, Auszug
  am 30.09., abgelesen erst am 10.11.: Die Ablesung ergibt für die Zeit bis 30.09. 645,20 €, die Teilung nach Gradtagen 571,65 €.
  Was zu tun ist: Haben Sie eine Wohnung mit Mieterwechsel geschätzt, sehen Sie auf der Seite Heizkosten nach, ob
  jetzt eine Frage offen ist. Betroffen ist auch Version 0.29.0 ([#1444](https://github.com/speedone/mietfuchs/issues/1444)).
- **Mieterwechsel, nur ein Zähler rechtzeitig abgelesen: Eine weit entfernte Ablesung des anderen galt ohne Rückfrage.** Fehlt zum
  Wechsel der Stand des Warmwasserzählers (oder nur der des Wärmezählers) und wurde der andere mehr als einen Monat daneben
  abgelesen, rechnete die eigene Heizkostenabrechnung mit dieser Ablesung, auch wenn Sie „Nicht möglich“ oder „Nicht durchgeführt“
  angegeben hatten. Beispiel: Auf die Wohnung entfallen 2.000 € Heizkosten, Auszug am 30.09., die Wärme wurde erst am 10.11. abgelesen: Der
  Vormieter trug 1.364,00 €, nach Gradtagen geteilt sind es 1.280,00 €. Jetzt fragt Mietfuchs auch hier und verteilt die Heizkosten
  dieser Heizanlage erst nach Ihrer Antwort; „Nicht möglich“ und „Nicht durchgeführt“ teilen nach § 9b Abs. 3 HeizkostenV. Was zu tun
  ist: Sehen Sie auf der Seite Heizkosten in der Karte „Ablesungen“ nach, ob eine Frage offen ist, und prüfen Sie verschickte
  Abrechnungen mit einem solchen Wechsel. Betroffen ist auch Version 0.29.0 ([#1479](https://github.com/speedone/mietfuchs/issues/1479)).
- **Eigene Heizkostenabrechnung: Eine Rückfrage hielt die Verteilung auf, obwohl die Antwort nichts änderte.** Ist der Verbrauch für mehr
  als 25 % der Fläche nicht erfasst, etwa weil dort Geräte fehlen, wird nur nach Fläche verteilt (§ 9a Abs. 2 HeizkostenV). Lag bei
  einem Mieterwechsel eine Ablesung weit neben dem Stichtag, fragte Mietfuchs trotzdem, ob sie gelten soll, und verteilte die Heizkosten bis
  dahin nicht. Die Frage entfällt dort, und die Kosten sind verteilt. Zählt der Verbrauch nur beim Warmwasser oder nur bei der Heizung,
  fragt Mietfuchs weiter nach dessen Ablesungen ([#1484](https://github.com/speedone/mietfuchs/issues/1484)).
- **Eigene Heizkostenabrechnung: Auch ein fehlender Stand hält die Verteilung nicht mehr auf, wo nur die Fläche zählt.** Ist der Verbrauch für
  mehr als 25 % der Fläche nicht erfasst, verlangte Mietfuchs trotzdem jeden Stand der übrigen Wohnungen und verteilte bis dahin nichts. Jetzt
  sind die Kosten verteilt, und die Seite Heizkosten verlangt den Stand nicht mehr. Zählen die Stände beim Warmwasser oder bei der Heizung
  noch, bleibt es dort beim Nachtragen
  ([#1492](https://github.com/speedone/mietfuchs/issues/1492)).
- **Verteilung nach Wohnfläche vereinbart: keine Frage mehr, die nichts ändert.** Haben Sie im Zweifamilienhaus eine Verteilung der
  Heizkosten nach Wohnfläche vereinbart, zählt keine Ablesung. Die Karte „Ablesungen“ verlangte bei einer weit neben dem Mieterwechsel
  liegenden Ablesung trotzdem eine Wahl, und die Abrechnung sagte, Sie hätten sie verwendet. Beides entfällt, die Beträge
  bleiben gleich ([#1444](https://github.com/speedone/mietfuchs/issues/1444)).
- **Überschneidende Mietverhältnisse: „davon geschätzt“ nennt in der eigenen Heizkostenabrechnung den richtigen Verbrauch.** Ist
  der Verbrauch der Wohnung nach § 9a HeizkostenV geschätzt oder hat sie kein Gerät, zählte dieser Zusatz auf der Abrechnung die
  gemeinsamen Tage beider Mieter doppelt. Beispiel: Wohnung ohne Gerät mit 7.000 kWh und zwei Mietern im März, genannt waren
  7.910 kWh. Kein Betrag ändert sich, zu tun ist nichts ([#1426](https://github.com/speedone/mietfuchs/issues/1426)).
- **Wohnung nach dem Auszug auf „selbstgenutzt“ gestellt: Der Hinweis nennt jetzt beide Nutzungswechsel.** Wohnte der Mieter nur
  einen Teil des Jahres dort, riet die Abrechnung bisher nur, die Wohnung ab dem Einzug als vermietet einzutragen. Damit galt
  sie nach dem Auszug als leer statt als selbstgenutzt, und die Anlage V zog die Kosten dieser Zeit ab. Beispiel: Auszug am
  30.06.2025, jetzt steht dort auch „und ab dem 01.07.2025 wieder selbstgenutzt“. Was zu tun ist: Haben Sie den Rat befolgt,
  prüfen Sie den Nutzungswechsel nach dem Auszug ([#1425](https://github.com/speedone/mietfuchs/issues/1425)).
- **Auszug vor dem Einzug: Die Abrechnung sagt es jetzt.** Ein solches Mietverhältnis lässt sich nicht mehr speichern, aus einem
  älteren Bestand kann es aber noch da sein. Es trägt nirgends Kosten, und in der eigenen Heizkostenabrechnung fiel
  mit ihm der Verbrauch der Wohnung zulasten der Nachbarn weg. Jetzt bleibt der Anteil der Wohnung bei Ihnen, und ein Fehler
  nennt das Mietverhältnis, in späteren Jahren nur, solange die Wohnung dort nicht durchgehend belegt ist. Was zu tun ist: Berichtigen Sie Einzug oder Auszug in den Stammdaten
  ([#1426](https://github.com/speedone/mietfuchs/issues/1426)).
- **Überschneidende Mietverhältnisse: Der Hinweis nennt bei der eigenen Heizkostenabrechnung jetzt den richtigen Mehrbetrag.**
  Er rechnete nach Tagen, die Abrechnung teilt aber nach Verbrauch und Gradtagen. Beispiel: Auszug und Einzug am 31.03., bisher
  3,00 € oder 1,20 €, je nachdem, welches Datum falsch ist, jetzt 8,08 €; genau dieser Betrag steht mit Minus bei Ihnen. Sind an
  denselben Tagen drei Mietverhältnisse eingetragen, gibt es für je zwei einen Hinweis, und jeder sagt, dass sich die Beträge nicht
  zusammenzählen lassen. Dasselbe
  gilt für Heizkosten, die Sie selbst nach Fläche, Einheiten, vereinbarten Anteilen oder direkt verteilen und nach Gradtagen teilen:
  bei 4.000 € und einem doppelt belegten März bisher 310,00 € oder 137,78 €, jetzt 260,00 €. Nutzten Sie die Wohnung in demselben
  Jahr auch selbst, war der Betrag bei allen Kosten zu niedrig: Bei 3.650 € Grundsteuer für zwei gleich große Wohnungen und einem
  doppelt belegten März nannte der Hinweis 46,60 €, richtig sind 155,00 €. Zu tun ist nichts, die Anteile
  ändern sich dadurch nicht ([#1435](https://github.com/speedone/mietfuchs/issues/1435),
  [#1443](https://github.com/speedone/mietfuchs/issues/1443)).
- **Anlage V: Ihr Eigenanteil fehlte, wenn eine Überschneidung zweier Mietverhältnisse ihn genau aufhob.** Der doppelt
  berechnete Teil steht mit Minus in Ihrem Vermieteranteil. War er genau so hoch wie Ihr Eigenanteil, ergab die Zeile 0,00 €
  und entfiel, und die Kosten galten ganz als abziehbar. Beispiel: vermietete Wohnung 50 m², selbst genutzte 10 m²,
  Grundsteuer 1.200 €, zwei Mietverhältnisse 73 Tage gleichzeitig: abziehbar bisher 1.200 €, jetzt 1.000 €. Die Zeile bleibt
  jetzt stehen und nennt beide Teile. Die Anteile der Mieter ändern sich nicht. Was zu tun ist: Berichtigen Sie das falsche
  Datum, das der Hinweis zur Überschneidung nennt. Haben Sie die Abrechnung schon abgeschlossen, rechnet die
  Anlage V weiter mit ihrem Stand und weist auf die Abweichung hin; öffnen Sie die Abrechnung dann wieder und schließen Sie sie
  mit dem richtigen Datum neu ab ([#1436](https://github.com/speedone/mietfuchs/issues/1436)).
- **Anlage V: Der Hinweis zum Brennstoffvorrat passt jetzt zur abgeschlossenen Abrechnung.** Betroffen sind Sie, wenn Sie selbst
  im Haus wohnen, einen Vorrat an Heizöl oder Pellets führen und nach dem Abschließen noch etwas geändert haben, etwa eine
  Fläche. Ihren Eigenanteil nahm die Anlage V aus der abgeschlossenen Abrechnung, den Anteil am Vorrat im Hinweis daneben
  aber aus der Rechnung von heute. Beispiel: 500 € Vorrat bleiben fürs nächste Jahr, Ihre Wohnung ist die Hälfte des Hauses,
  nach dem Abschließen tragen Sie die doppelte Fläche ein: bisher 333,33 €, jetzt 250,00 €. Zu tun ist nichts, kein Betrag der
  Anlage V ändert sich ([#1446](https://github.com/speedone/mietfuchs/issues/1446)).
- **Heizkosten: Ihre Eigennutzung steht auf der Karte „Verteilung“ jetzt ungekürzt.** Überschneiden sich im selben Haus zwei
  Mietverhältnisse, tragen beide ihren Anteil, und der doppelt berechnete Teil steht mit Minus bei Ihnen. Die Karte zog ihn von
  Ihrer Eigennutzung ab. Beispiel: Heizkosten 4.000 €, zwei Mieter im März in derselben Wohnung eingetragen: bisher Eigennutzung
  1.823,26 €, jetzt 2.073,68 € und daneben eine eigene Zeile mit -250,42 €. Abrechnung und Anlage V waren davon nicht
  betroffen. Was zu tun ist: Berichtigen Sie Einzug oder Auszug, dann entfällt die Zeile
  ([#1445](https://github.com/speedone/mietfuchs/issues/1445)).
- **Vorschlag für die Vorauszahlung: zu niedrig, wenn die Heizung einen eigenen Zeitraum hat und der Mieter im Jahr einzog.**
  Mietfuchs rechnet die Kosten eines Mieters auf ein volles Jahr hoch. Für die Heizung zählte es dabei seine Tage im
  Abrechnungsjahr statt in der Heizperiode. Beispiel: Heizperiode Juli bis Juni, Heizkosten zeitanteilig geteilt, Abrechnung
  2025, Einzug am 01.03.2025, Heizkosten 1.460 € und Grundsteuer 365 € im Jahr: bisher 79 € im Monat, jetzt 152 € (nach Gradtagen
  geteilt waren es 69 €). Auch bei einem Einzug am 01.01. war der Vorschlag zu niedrig, weil der Mieter erst ein halbes Jahr
  Heizung trug (zeitanteilig 91 € statt 152 €, nach Gradtagen 101 €). Die Abrechnung selbst ändert sich
  nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen, sehen Sie sich den neuen in der Abrechnung an; für künftige
  Monate können Sie die Vorauszahlung anpassen ([#1456](https://github.com/speedone/mietfuchs/issues/1456)).
- **Vorschlag für die Vorauszahlung: Heizkosten eines Mieters, der im Jahr einzog, rechnet Mietfuchs jetzt nach Gradtagen aufs Jahr
  hoch.** Bisher zählten die Tage, obwohl im Dezember viel mehr geheizt wird als im Juli. Betroffen sind Heizkosten, die nach
  Gradtagen geteilt sind, Beträge des Messdienstes und Verbrauch mit Zwischenablesung, auch wenn Sie die Wohnung ab einem Tag im Jahr selbst nutzen.
  Ohne Zwischenablesung teilt der Zähler nach Tagen, und dabei bleibt es auch hier. Beispiel: 1.460 € Heizung und 365 € Grundsteuer im Jahr, richtig
  sind 152 € im Monat: Bei einem Einzug am 01.12. waren es 260 €, bei einem Einzug am 01.06. 120 €. Wohnte der Mieter fast nur im Sommer dort,
  lässt sich daraus kein Jahr schätzen; dann gibt es keinen Vorschlag, und ein Hinweis sagt es, auch wenn er in diesen Wochen nichts
  verbraucht hat. Vermieten Sie Zimmer und zählt nur der Wärmezähler der Wohnung, gilt dasselbe für den Anteil der Zimmer. Die Abrechnung
  selbst ändert sich nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn mit dem neuen
  ([#1464](https://github.com/speedone/mietfuchs/issues/1464)). Das gilt auch für Etagenheizungen, deren Kosten nur für „Heizung“ gelten und nach
  Gradtagen geteilt werden: 2.920 € Gas mit 373 € Abzug für den CO₂-Anteil und 182,50 € Grundsteuer sind 227 € im Monat; bei einem Einzug am
  01.07. waren es 191 €, bei einem am 01.12. 415 € ([#1499](https://github.com/speedone/mietfuchs/issues/1499)).
- **Vorschlag für die Vorauszahlung: fast doppelt so hoch, wenn im selben Jahr zwei Heizperioden endeten.** Das kommt vor, wenn Sie
  die Heizperiode umstellen, etwa von Mai bis April auf das Kalenderjahr. Beispiel: 1.460 € für Mai 2024 bis April 2025,
  680 € für Mai bis Dezember 2025 und 365 € Grundsteuer: bisher 273 € im Monat, jetzt 152 €. Es zählt nur die Heizperiode,
  von der der Mieter mehr Heizzeit getragen hat. Was zu tun ist: Haben Sie den Vorschlag eines solchen Jahres übernommen, zahlt Ihr
  Mieter zu viel voraus; passen Sie die Vorauszahlung an ([#1465](https://github.com/speedone/mietfuchs/issues/1465)).
- **Vorschlag für die Vorauszahlung: viel zu niedrig, wenn der Mieter erst nach dem Ende der Heizperiode einzog.** Dann enthält seine
  Abrechnung keine Heizkosten, und der Vorschlag ließ sie weg, ohne es zu sagen. Beispiel: Heizperiode Juli bis Juni,
  Einzug am 01.08.: vorgeschlagen waren 30 € im Monat, mit Heizung wären es 152 €. Jetzt gibt es dort keinen Vorschlag, und ein Hinweis
  sagt, warum. Wer an den Heizkosten nicht teilnimmt, etwa der Mieter eines Stellplatzes, behält seinen Vorschlag. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen, prüfen Sie, ob die Vorauszahlung die Heizkosten deckt
  ([#1466](https://github.com/speedone/mietfuchs/issues/1466)).
- **Vorschlag für die Vorauszahlung: Brennstoff aus dem Vorrat zählte mit, obwohl die Heizung künftig getrennt abgerechnet wird.**
  Betroffen sind Sie, wenn Sie Heizöl, Flüssiggas oder Pellets mit Anfangs- und Endbestand erfassen und die Heizung eine eigene Heizperiode
  hat. Beispiel: 1.151,56 € Kosten ohne Heizung sind 96 € im Monat, vorgeschlagen waren 109 €. Zahlt Ihr Mieter eine eigene
  Heizvorauszahlung, fehlte der Vorrat in deren Teil; die Summe stimmte. Die Abrechnung selbst ändert sich nicht. Was
  zu tun ist: Haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn mit dem neuen ([#1477](https://github.com/speedone/mietfuchs/issues/1477)).
- **Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum fehlte der Brennstoff aus dem Vorrat.** Betroffen sind Sie, wenn Sie
  den Abrechnungszeitraum oder die Heizperiode umgestellt haben und Heizöl, Flüssiggas oder Pellets mit Anfangs- und Endbestand erfassen,
  oder wenn eine Gasrechnung in den nächsten Zeitraum reicht. Beispiel: Mai bis Dezember, Rechnung 680 € mit Leistungszeitraum, dazu 570 € aus dem
  Vorrat verbraucht, 365 € Grundsteuer im Jahr: vorgeschlagen waren 151 € im Monat, richtig sind 252 €. Mit Anfangs- und Endbestand gibt es
  den Vorschlag jetzt auch, wenn an der Lieferung kein Leistungszeitraum steht. Gilt eine Brennstoffrechnung nur für Sommertage, etwa 30 € für den
  Juli, wurden daraus 2.225 € im Jahr; jetzt gibt es dann keinen Vorschlag, und ein Hinweis sagt es. Die Abrechnung selbst ändert sich
  nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn mit dem neuen
  ([#1478](https://github.com/speedone/mietfuchs/issues/1478)).
- **Vorschlag für die Vorauszahlung: Nach einem Tausch der Heizanlage zählte die Heizung doppelt.** Betroffen sind Sie, wenn die alte oder die
  neue Anlage eine eigene Heizperiode hat. Beispiel: alte Anlage Juli 2024 bis Juni 2025 mit 1.460 €, neue Juli bis Dezember 2025 mit
  610 € (Rechnung mit Leistungszeitraum), Grundsteuer 365 €: bisher 274 € im Monat, jetzt 152 €. Beide Anlagen zählen jetzt als eine Heizung. Zog ein
  Mieter rund um den Tausch ein und lässt sich aus seinen Kosten nicht verlässlich auf ein ganzes Jahr schließen, gibt es keinen
  Vorschlag, und ein Hinweis nennt den Tausch. Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Haben Sie einen
  solchen Vorschlag übernommen, zahlt Ihr Mieter zu viel voraus; passen Sie die Vorauszahlung an
  ([#1481](https://github.com/speedone/mietfuchs/issues/1481)).
- **Vorschlag für die Vorauszahlung: Nach einem Tausch der Heizanlage war er in der getrennten Heizkostenabrechnung zu niedrig.** Betroffen sind
  Sie, wenn Sie die Heizung getrennt abrechnen und die Anlage mitten in der Heizperiode getauscht oder stillgelegt wurde. Beispiel: Heizperiode Mai
  bis April, alte Anlage bis Dezember mit 860 €, neue ab Januar mit 600 €: Die beiden Abrechnungen schlugen 72 € und 50 € im Monat vor, zusammen
  wären es rund 122 €. Jetzt macht keine von beiden einen Vorschlag, und ein Hinweis nennt den Tausch. Die Abrechnung selbst ändert sich nicht. Was
  zu tun ist: Haben Sie einen solchen Vorschlag übernommen, prüfen Sie, ob die Vorauszahlung die Heizkosten deckt
  ([#1500](https://github.com/speedone/mietfuchs/issues/1500)).
- **Vorschlag für die Vorauszahlung: „ohne Heizung“, und doch steckte Heizung darin.** Betroffen sind Sie, wenn Sie die getrennte
  Heizkostenabrechnung ausgeschaltet haben, etwa vor einem Tausch der Heizanlage, und im selben Jahr schon eine spätere Heizperiode mit dem
  Haus abrechnen. Beispiel: getrennt bis April 2026, Heizkosten Mai bis Dezember 2026 von 690 € und Grundsteuer 365 €: Der Vorschlag von 153 € im Monat
  enthielt beides, hieß aber „ohne Heizung“. Jetzt gilt er als ganze Vorauszahlung, auch im Anschreiben und beim Übernehmen in die Staffel.
  Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag neben einer eigenen Heizvorauszahlung übernommen,
  zahlt Ihr Mieter die Heizung womöglich doppelt voraus; prüfen Sie beide
  ([#1506](https://github.com/speedone/mietfuchs/issues/1506)).
- **Neue Vorauszahlung in die Staffel übernehmen: Nach einem Tausch der Heizanlage galt die alte Anlage an einer Stelle weiter als getrennt
  abgerechnet.** Über die Oberfläche entsteht die Lage nicht, denn Mietfuchs lehnt den Tausch einer getrennt abgerechneten Heizung ab; betroffen
  ist nur ein Bestand, in dem an der stillgelegten Anlage noch „getrennt abgerechnet“ ohne Ende steht. Beispiel: Vorschlag „ohne Heizung“ von
  30 €, bisherige Vorauszahlung 40 € für alles, die neue Anlage rechnet mit dem Haus ab: Die Übernahme hätte die ganze Vorauszahlung auf 30 €
  gesetzt, und für die Heizung wäre nichts geblieben. Jetzt sperrt sie und sagt, was einzutragen ist; ebenso nennt das Schreiben zur
  Mieterhöhung für die Zeit nach dem Tausch keine Heizvorauszahlung mehr, die noch die Abrechnung der alten Anlage angekündigt hat. Keine
  Abrechnung ändert sich
  ([#1538](https://github.com/speedone/mietfuchs/issues/1538)).
- **Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum falsch, wenn nur bei einem Teil der Heizkosten steht, was Brennstoff ist.** Beispiel:
  zwei Etagenheizungen, Januar bis Juni, nur das Gas der anderen Wohnung ist als „Brennstoff/Energie“ gekennzeichnet: vorgeschlagen waren 223 € im
  Monat, richtig sind 190 €. Jetzt gibt es dort keinen Vorschlag, und ein Hinweis nennt die Position, an der die Angabe fehlt. Die Abrechnung
  selbst ändert sich nicht. Was zu tun ist: Geben Sie bei der Position an, ob sie Brennstoff oder eine Wartung ist; haben Sie einen solchen Vorschlag übernommen, vergleichen
  Sie ihn mit dem neuen ([#1504](https://github.com/speedone/mietfuchs/issues/1504)).
- **Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum fehlte der Hinweis, wenn nur ein Teil der Brennstoffrechnungen gekennzeichnet ist.**
  Eine Heizposition ohne Angabe rechnet Mietfuchs dort wie eine Wartung nach Tagen auf ein Jahr hoch und sagte es nicht. Beispiel: Januar bis Juni,
  zwei gleich große Wohnungen, 3.300 € Gas ohne Angabe und 100 € als „Brennstoff/Energie“ gekennzeichnet: vorgeschlagen sind 284 € im Monat je
  Wohnung, mit der Angabe wären es 243 €. Der Betrag bleibt, denn ob die Position Brennstoff oder eine Wartung ist, wissen nur Sie; jetzt nennt
  ein Hinweis die Position und den Weg. Fehlt einer Heizposition auch der Leistungszeitraum, steckt sie im Vorschlag gar nicht oder nur mit dem
  Betrag der vorigen Abrechnung; auch das steht jetzt da, ebenso bei einer gekennzeichneten Wartung, die deshalb fehlt. Die Abrechnung selbst
  ändert sich nicht. Was zu tun ist: Wählen Sie an der Position unter „Weitere Angaben“ den Teil der Heizkosten und tragen Sie den
  Leistungszeitraum ein; haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn danach mit dem neuen
  ([#1551](https://github.com/speedone/mietfuchs/issues/1551)).
- **Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum konnte er zu niedrig sein, wenn am Brennstoff der Leistungszeitraum fehlt.** Mietfuchs nimmt
  dann den Brennstoff der vorigen Abrechnung. Das tat es auch, wenn dort nur ein Teil des Jahres stand: nach einem Heizungstausch zur Jahresmitte nur
  die Kosten der neuen Heizung, bei zwei Heizungen nur die der anderen. Beispiel: Tausch am 30.06., in der vorigen Abrechnung stehen nur 600 € der neuen
  Heizung, danach Januar bis Juni ohne Leistungszeitraum: vorgeschlagen waren 80 € im Monat, davon nur 50 € für die Heizung. Jetzt gibt es dort keinen
  Vorschlag, und ein Hinweis nennt die Position und den Grund, auch in der getrennten Heizkostenabrechnung der neuen Heizung. Eine Lücke bis zu einer
  Woche zählt nicht. Haben beide Heizungen ein Vorjahr, ersetzt es nur den Brennstoff der Heizung, der der Zeitraum fehlt; steht im Vorjahr an einer
  Brennstoffrechnung keine Heizung, gilt die Summe für alle. Mit eigener Heizperiode fehlte der Vorschlag nach einem Tausch bisher ganz; sind die
  Kosten aller Heizungen des Vorjahrs erfasst, steht er jetzt da. Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Tragen Sie den Leistungszeitraum ein;
  haben Sie einen solchen Vorschlag übernommen, vergleichen Sie ihn mit dem neuen ([#1571](https://github.com/speedone/mietfuchs/issues/1571),
  [#1572](https://github.com/speedone/mietfuchs/issues/1572), [#1575](https://github.com/speedone/mietfuchs/issues/1575)).
- **Vorschlag für die Vorauszahlung: Nach einem verkürzten Zeitraum zählte eine verknüpfte Lieferung nicht als Brennstoff.** Ist eine Lieferung in der Karte der
  Heizung mit ihrer Rechnung verknüpft und an der Position kein „Teil der Heizkosten“ gewählt, erkannte die Abrechnung den Brennstoff, der Vorschlag nicht.
  Beispiel: Pellets, Januar bis Juni, Anfangsbestand 1.000 €, Lieferung 800 €, Endbestand 600 €, Wohnungen mit 60 und 40 m²: Es gab keinen Vorschlag, richtig sind
  103 und 69 € im Monat. Auch der Hinweis, es fehle die Angabe, steht dort nicht mehr. Die Abrechnung selbst ändert sich nicht; haben Sie einen Vorschlag
  übernommen, vergleichen Sie ihn mit dem neuen ([#1576](https://github.com/speedone/mietfuchs/issues/1576)).
- **Vorschlag für die Vorauszahlung: Bei eigener Heizperiode nach einem Heizungstausch etwa doppelt so hoch wie richtig.** Das betraf einen verkürzten Zeitraum,
  wenn an der neuen Heizung nicht eingetragen ist, welche sie ersetzt, oder nur eine der beiden eine eigene Heizperiode hat. Beispiel: Januar bis Juni, 800 € Brennstoff
  bis 15.03. und 600 € danach, Wohnungen mit 60 und 40 m²: vorgeschlagen waren 254 und 170 € im Monat, richtig sind 120 und 80 €. Die Abrechnung selbst ändert sich
  nicht; haben Sie einen solchen Vorschlag übernommen, prüfen Sie die Vorauszahlung ([#1577](https://github.com/speedone/mietfuchs/issues/1577)).
- **CO₂-Kosten und Netzentgelte: Der Abzug für Ihren Anteil fehlte, wenn nur eine Gutschrift als Brennstoff gekennzeichnet war.** Bei einer Heizung für das
  ganze Haus, an deren eigentlicher Rechnung die Angabe „Brennstoff/Energie“ fehlt, fehlte der Abzug für die CO₂-Kosten und, ab 2028 bei einer neuen
  Gasheizung (§ 5a CO2KostAufG), auch der für die Netzentgelte; bei Etagenheizungen nur der für die Netzentgelte, dort auch, wenn an einer Rechnung die
  CO₂-Angaben fehlen. Beispiel: 2.000 € Gas ohne Kennzeichen mit 400 € Netzentgelten und eine Gutschrift von 50 €: abgezogen wurden 0 €, jetzt 200 €. Was
  zu tun ist: Haben Sie so abgerechnet, prüfen Sie die Kennzeichnung der Rechnungen und rechnen Sie neu ab
  ([#1505](https://github.com/speedone/mietfuchs/issues/1505)).
- **CO₂-Kosten: Der Abzug für Ihren Anteil fehlte, wenn nur eine kleine Rechnung als Brennstoff gekennzeichnet war.** Betroffen ist eine
  Heizung für das ganze Haus, auch mit Heizöl und Bestandsrechnung, bei der die CO₂-Kosten höher sind als die gekennzeichneten Rechnungen zusammen. Beispiel: 6.000 € Gas ohne
  Kennzeichen, gekennzeichnet 100 € und eine Gutschrift von 50 €, CO₂-Kosten 600 €, davon 80 % für Sie: abgezogen wurden 0 €, jetzt 480 €. Ein Hinweis nennt die
  Rechnung, an der die Angabe fehlt. Weiter 0 € mit einem Fehler sind es, wenn jede Lieferung schon mit einer kleinen Rechnung verknüpft ist, etwa
  mit dem Grundpreis, und am Arbeitspreis die Angabe fehlt; auch dann nennt die Meldung jetzt diese Rechnung.
  Was zu tun ist: Haben Sie trotz des Fehlers „CO₂-Kosten höher als die Brennstoffkosten“ abgeschlossen, kennzeichnen
  Sie die Rechnungen und rechnen Sie neu ab ([#1540](https://github.com/speedone/mietfuchs/issues/1540),
  [#1550](https://github.com/speedone/mietfuchs/issues/1550)).
- **Heizöl mit Vorrat: Fehlt an der Ölrechnung die Angabe „Brennstoff/Energie“, sagt die Abrechnung das jetzt als Fehler.** Betroffen
  sind Sie, wenn Sie Heizöl, Flüssiggas oder Pellets mit Anfangs- und Endbestand erfassen, die Heizkosten selbst nach Fläche, Personen
  oder Einheiten verteilen und die Rechnung bei den Kosten ohne Teil der Heizkosten steht. Dann rechnet der Vorrat nicht mit, und verteilt
  wird die Rechnung statt des Verbrauchs. Beispiel: Anfangsbestand 1.000 l zu 950 €, Rechnung 2.400 € über 2.000 l, Endbestand 500 l.
  Verbraucht sind 2.750 €, verteilt werden 2.400 €. Bisher stand dort eine Warnung, die verlangte, den Bestand einzutragen, obwohl er
  eingetragen war. Jetzt nennt ein Fehler die Position und was zu wählen ist. Der Betrag ändert sich erst, wenn Sie die Angabe machen:
  Mietfuchs rät nicht, ob eine Position ohne Angabe Öl oder eine Wartung ist. Was zu tun ist: Wählen Sie bei der Rechnung unter „Teil der
  Heizkosten“ „Brennstoff/Energie“ und verknüpfen Sie sie auf der Seite Heizkosten mit ihrer Lieferung; haben Sie so schon abgerechnet,
  prüfen Sie die Beträge der Mieter. Ist nur im Vorjahr eine Rechnung als Brennstoff gekennzeichnet, rechnet der Vorrat zwar, aber ohne die
  neue Rechnung (im Beispiel 2.875 €); auch das sagt jetzt eine Warnung. Nur eine Warnung gibt es auch, wenn der Tank am Anfang und am Ende leer
  ist, denn dann stimmt der Betrag. Betroffen ist auch Version 0.29.0
  ([#1557](https://github.com/speedone/mietfuchs/issues/1557)).
- **Vorschlag für die Vorauszahlung: zu niedrig, wenn die Heizanlage im Jahr endete und danach keine Kosten erfasst sind.** Das kommt vor, wenn
  die neue Anlage noch keine Kosten hat oder noch gar nicht angelegt ist. Beispiel: alte Anlage bis 30.06. mit 851 €, Grundsteuer 365 €: vorgeschlagen
  waren 101 € im Monat, mit einem ganzen Jahr Heizung wären es 152 €. Jetzt gibt es dort keinen Vorschlag, und ein Hinweis nennt den Tag,
  ab dem Heizkosten fehlen. Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Erfassen Sie die Kosten der neuen Anlage; haben Sie einen
  solchen Vorschlag übernommen, prüfen Sie, ob die Vorauszahlung die Heizkosten deckt
  ([#1485](https://github.com/speedone/mietfuchs/issues/1485)).
- **Vorschlag für die Vorauszahlung: falsch bei Einzug im Lauf des Jahres, wenn in der Wohnung vorher nicht gleich viele Personen wohnten.**
  Betroffen sind Kosten, die Sie nach Personen verteilen, nach Leerstand, nach einem Vormieter mit anderer Personenzahl oder wenn sich die
  Personenzahl nach dem Einzug ändert. Beispiel: Müll 600 €, Einzug zu zweit am 1. Juli nach einem halben Jahr Leerstand, im Haus wohnt sonst eine Person. Künftig trägt
  der neue Mieter zwei Drittel, 400 € im Jahr; der Vorschlag rechnete mit 479 €, also 40 statt 33 € im Monat. Zog
  nach einem Alleinstehenden am 1. November eine fünfköpfige Familie ein, waren es sogar 94 statt 42 €. Jetzt zählt für die Wohnung das
  ganze Jahr die Personenzahl am Ende des Zeitraums. Die Abrechnung selbst ändert sich nicht. Was zu tun ist: Haben Sie einen solchen Vorschlag übernommen,
  prüfen Sie die Vorauszahlung ([#1511](https://github.com/speedone/mietfuchs/issues/1511)).
- **Vorschlag für die Vorauszahlung: zu hoch oder zu niedrig, wenn einer Wohnung der Zähler oder ein Stand fehlte.** Werden die Heizkosten nach
  Zählern verteilt, tragen die übrigen Wohnungen dann auch deren Verbrauch. Beispiel: zwei gleiche Wohnungen, 2.920 € Heizung, je 365 €
  Grundsteuer, eine ohne Zähler: vorgeschlagen waren 274 € und 30 € im Monat, richtig sind je 152 €. Jetzt gibt es für beide keinen Vorschlag, und
  ein Hinweis nennt die Wohnung, deren Verbrauch fehlt. Misst ein Hauptzähler den Rest, behalten die übrigen ihren Vorschlag. Ebenso
  gibt es keinen, wenn die Heizanlage im Jahr getauscht wurde und für die alte keine Kosten erfasst sind (bisher 81 € statt 152 €);
  eine Wartung allein genügt nicht. Die
  Abrechnung selbst ändert sich nicht. Was zu tun ist: Tragen Sie die Stände oder die Kosten der alten Anlage nach; haben Sie einen solchen
  Vorschlag übernommen, prüfen Sie die Vorauszahlung ([#1491](https://github.com/speedone/mietfuchs/issues/1491)).
- **Vorschlag für die Vorauszahlung: Nach einem Zählertausch zählen gemeinsame Tage beider Warmwasserzähler nur einmal.** Beispiel: zwei gleiche
  Wohnungen, 2.920 € nach Warmwasserzählern, je 365 € Grundsteuer, Einzug und Tausch am 01.12., der alte Zähler erst am 14.12. abgelesen:
  bisher 201 € im Monat, jetzt 152 €. Die Abrechnung selbst ändert sich nicht ([#1491](https://github.com/speedone/mietfuchs/issues/1491)).
- **Vorschlag für die Vorauszahlung: Er stand auch da, wenn die Heizkosten noch fehlten.** Waren sie noch nicht verteilt, etwa weil
  Einzelbeträge fehlen oder die Rechnung übersteigen oder einer Wohnung der Zähler oder ein Stand fehlt, oder endete im Abrechnungszeitraum keine Heizperiode, bestand der Vorschlag nur
  aus den übrigen Kosten. Beispiel: 365 € Grundsteuer, 1.460 € Heizung nicht verteilt: vorgeschlagen waren 30 € statt 152 €. Jetzt gibt
  es dort keinen Vorschlag, und ein Hinweis sagt, warum. Sind für eine Heizanlage gar keine Heizkosten erfasst, bleibt der Vorschlag, und ein
  neuer Hinweis sagt, dass er keine enthält. Trägt ein Mieter über diese Vorauszahlung keine Heizkosten, ändert sich nichts. Was zu
  tun ist: Beheben Sie, was an den Heizkosten gemeldet ist; haben Sie einen solchen Vorschlag übernommen, prüfen Sie, ob die Vorauszahlung
  die Heizkosten deckt ([#1480](https://github.com/speedone/mietfuchs/issues/1480)).
- **Personenschlüssel: Die Mieter trugen auch Tage, an denen in keiner beteiligten Wohnung jemand mit eingetragener
  Personenzahl wohnte.** Kosten nach Personen verteilt Mietfuchs nach Personentagen über den ganzen Zeitraum. Gab es bei
  einer Kostenposition solche Tage, trugen die Mieter der übrigen Tage auch deren Kosten. Jetzt bleibt der Teil dieser Tage
  bei Ihnen, wie schon immer bei der Verteilung nach Wohnfläche. Beispiel: eine Wohnung, Müll 365 €, der Mieter wohnt bis
  30.06., ab 01.07. ist die Wohnung „ausgenommen“: bisher trug er 365,00 €, jetzt 181,00 €, und 184,00 € bleiben bei Ihnen.
  Betroffen sind Sie, wenn Sie Kosten
  nach Personen verteilen und einer dieser Fälle an einzelnen Tagen zutrifft:
  - Alle Wohnungen, für die die Position gilt, sind außerhalb der Abrechnungseinheit (auch bei einer Position nur für
    bestimmte Wohnungen).
  - In der Abrechnung steht nur noch eine leere Garage oder ein Stellplatz ohne Fläche.
  - Der einzige Mieter ist mit 0 Personen eingetragen (auch als Stufe „ab Datum“).
  - In der Abrechnung steht nur Ihre selbst genutzte Wohnung, und die „Personen im eigenen Haushalt“ fehlen: Bisher trug der
    Mieter der übrigen Zeit alles (im Beispiel: Mieter bis 30.06., ab 01.07. ziehen Sie selbst ein, bisher 365,00 € beim Mieter,
    jetzt 181,00 €). Die 184,00 € sind jetzt Ihr Eigenanteil und in der Anlage V nicht abziehbar.
  Dasselbe gilt für Heizkosten mit dem Personenschlüssel, für den Rest eines Zählers, den Sie nach Personen verteilen, und für
  den Vorwegabzug für Gewerbe mit Personenschlüssel. Wohnt an jedem Tag in einer beteiligten
  Wohnung jemand mit eingetragener Personenzahl, ändert sich nichts; eine leere Wohnung zählt dabei mit einer Person.
  **Für die Anlage V:** Gilt eine Kostenposition nach Personen im ganzen Zeitraum nur für Ihre selbst genutzte Wohnung und fehlt
  dort die Personenzahl, stand der Betrag bisher als Leerstand in Ihrem Vermieteranteil und war abziehbar. Er ist jetzt Ihr
  Eigenanteil und damit privat, wie mit eingetragener Personenzahl. Für die Mieter ändert das nichts.
  Die Abrechnung nennt Zeit und Betrag in einem neuen Hinweis. Was zu tun ist: Sehen Sie offene Abrechnungen mit einem dieser
  Fälle neu an. Abgeschlossene Abrechnungen bleiben, wie sie sind; haben Sie eine solche schon verschickt, prüfen Sie, ob Sie
  dem Mieter zu viel berechnet haben. Vermieten Sie verbilligt (§ 21 Abs. 2 EStG), ändert sich mit dem Anteil
  des Mieters auch die Kürzung der Werbungskosten in der Anlage V des Jahres, auch ohne Kauf oder Verkauf; im Jahr eines Kaufs
  oder Verkaufs zählen die Tage ohne Personen jetzt mit ihrer eigenen Zeit. Betroffen ist auch Version 0.29.0
  ([#1421](https://github.com/speedone/mietfuchs/issues/1421)).
- **Personenschlüssel: Der Leerstand einer Einheit ohne eingetragene Fläche fehlte, wenn ihr Mieter nur in der Zeit außerhalb der
  Abrechnung dort wohnte.** Eine Einheit ohne Fläche gilt als Wohnung, wenn dort im Zeitraum jemand wohnt. Wechselte ihre Nutzung
  im Jahr, zählten dafür nur Mieter in der vermieteten Zeit; die leere Einheit galt dann als Garage, und die übrigen Mieter trugen
  ihren Leerstand mit. Beispiel: Müll 1.200 €, Mieter A mit 2 Personen das ganze Jahr, daneben eine Einheit ohne Fläche, bis
  30.06. „ausgenommen“ und bewohnt, ab 01.07. zu vermieten und leer: bisher trug A 1.200,00 €, jetzt 958,42 €, und 241,58 €
  bleiben als Leerstand bei Ihnen. Betroffen sind Sie nur, wenn bei einer Einheit die Fläche fehlt, ihre Nutzung im Zeitraum
  wechselte und dort in der ausgenommenen Zeit jemand mit mindestens einer Person wohnte. Dasselbe gilt, wenn Sie den Zähler einer
  Wohnung nach Personen auf ihre Zimmer teilen. Die Einheit zählt jetzt auch bei der Frage mit, ob das Haus höchstens zwei
  Wohnungen hat. Das kann bei Heizkosten etwas ändern: Verteilen Sie sie nur nach Fläche, erscheint der Hinweis, dass die Mieter
  um 15 % kürzen dürfen (§ 2, § 12 HeizkostenV). Und für eine nach § 43 GModG eingebaute neue Gas- oder Ölheizung entfällt ab 2028
  die Ausnahme für das selbst bewohnte Zweifamilienhaus (§ 5d CO2KostAufG): Im Beispiel mit 9.000 € Heizkosten, 773,79 €
  CO₂-Kosten und 300 € Netzentgelten für 05/2027 bis 04/2028 zahlt der Mieter mit der halben Fläche 4.248,62 € statt 4.267,86 €.
  Ohne eingetragene Netzentgelte zahlt er mehr, 4.288,37 €. Was zu tun ist: Tragen Sie bei Wohnungen die Fläche ein und sehen Sie
  offene Abrechnungen mit diesem Fall neu an. Mit eingetragener Fläche ändert sich nichts, abgeschlossene Abrechnungen bleiben,
  wie sie sind. Betroffen ist auch Version 0.29.0 ([#1428](https://github.com/speedone/mietfuchs/issues/1428)).
- **Anlage V: Der Rest des Hauptzählers galt nicht als Ihr Eigenverbrauch, wenn eine andere Wohnung früher selbst genutzt war.**
  Haben Sie eine Wohnung als „selbstgenutzt“ angelegt und in einem früheren Jahr auf „vermietet“ umgestellt, verlangte Mietfuchs
  von ihrem Zähler weiter alle Tage des Jahres, auch wenn der Mieter erst im Lauf des Jahres einzog. Beispiel: Wasser 2.000 €,
  Hauptzähler 200 m³, Mieter A 100 m³, Mieter T ab 01.07. mit 30 m³, dazu Ihre eigene Wohnung ohne Zähler. Die übrigen 700,00 €
  standen bisher als abziehbarer Rest beim Vermieter, mit dem falschen Hinweis, der Zähler decke nur 184 von 365 Tagen ab; jetzt
  sind sie Ihr Eigenanteil und in der Anlage V nicht abziehbar. Umgekehrt fehlte neben einer vermieteten Wohnung ohne Zähler der
  Hinweis bei einer Wohnung, die Sie seit einem früheren Jahr selbst nutzen und deren Zähler nur einen Teil des Jahres abgelesen
  ist: Er erscheint jetzt. Die Anteile der Mieter ändern sich nicht, höchstens um einen Cent durch das Runden. Was zu tun ist:
  Haben Sie die Nutzung einer Wohnung in einem früheren Jahr umgestellt und einen Hauptzähler, sehen Sie die Anlage V der noch
  offenen Jahre neu an. Betroffen ist auch Version 0.29.0 ([#1429](https://github.com/speedone/mietfuchs/issues/1429)).
- **Anlage V: Der Rest des Hauptzählers galt als abziehbar, obwohl nur Verbrauch Ihrer eigenen Wohnungen darin steckte.** Das
  betraf Häuser mit Hauptzähler und zwei selbst genutzten Wohnungen, eine ohne Zähler und eine mit Zähler, der nicht das ganze
  Jahr abgelesen ist. Beispiel: Wasser 1.000,00 €, Hauptzähler 300 m³, Mieter 60 m³, Ihre zweite Wohnung 40 m³, abgelesen nur bis
  30.06. Bisher standen 666,67 € als abziehbarer Rest da, jetzt sind mit den gemessenen 133,33 € zusammen 800,00 € Ihr Eigenanteil
  und privat. Fehlt auch im Zähler eines Mieters eine Ablesung, wird der Rest geschätzt geteilt (nächster Punkt). Die Anteile der
  Mieter ändern sich nicht, höchstens um einen Cent durch das Runden. Was zu tun ist: Sehen Sie die Anlage V der noch offenen
  Jahre neu an, wenn Ihr Haus so aussieht. Betroffen ist auch Version 0.29.0
  ([#1448](https://github.com/speedone/mietfuchs/issues/1448)).
- **Anlage V: Eine einzige fehlende Ablesung machte den ganzen Rest des Hauptzählers abziehbar.** Fehlen Messwerte sowohl Ihrer
  eigenen als auch einer vermieteten Wohnung, teilt Mietfuchs den Rest jetzt für die Anlage V nach Fläche und Tagen ohne Messwert.
  Beispiel: Wasser 1.000,00 €, Hauptzähler 300 m³, Mieter 60 m³, Ihre gleich große Wohnung ohne Zähler; beim Mieter fehlt nur der
  1. Januar. Bisher galten die 800,00 € Rest als abziehbar, jetzt sind 797,81 € privat und 2,19 € abziehbar. Hat eine vermietete
  Wohnung gar keinen Zähler, ist es bei gleicher Fläche je die Hälfte. Haben Sie eine Wohnung bis zum Einzug eines Mieters selbst
  genutzt und fehlt eine Ablesung nur in Ihrer Zeit, oder stand sie danach leer, ist der Rest ganz privat. Es ist eine Schätzung:
  Der Hinweis nennt beide Beträge und die Zeit, für die ein Messwert fehlt; genau wird es mit der nachgetragenen Ablesung oder
  einem Zwischenzähler. Die Anteile der Mieter ändern sich nicht, höchstens um einen Cent durch das Runden. Was zu tun ist: Sehen
  Sie die Anlage V der noch offenen Jahre neu an, wenn Sie nach Verbrauch umlegen und einen Hauptzähler haben. Betroffen ist auch
  Version 0.29.0 ([#1469](https://github.com/speedone/mietfuchs/issues/1469)).
- **Anlage V: Der private Teil am Rest des Hauptzählers war falsch, wenn einer Wohnung Zähler und Fläche fehlen.** Beispiel:
  Wasser 1.200,00 €, Hauptzähler 120 m³, eine Wohnung mit 40 m³ gemessen; Ihre eigene Wohnung und eine vermietete haben keinen
  Zähler, und bei einer der beiden ist auch keine Fläche eingetragen. Version 0.29.0 setzte nichts als privat an, richtig sind
  400,00 €. Die Wohnung ohne Fläche zählt jetzt mit der durchschnittlichen Fläche der übrigen, denen ein Messwert fehlt, nach den
  fehlenden Tagen gewichtet wie in der Abrechnung, und der Rechenweg nennt sie. Dasselbe gilt für eine Einheit außerhalb der
  Abrechnungseinheit. Die Anteile der Mieter ändern sich nicht. Was zu tun ist: Tragen Sie die fehlende Fläche unter Stammdaten ein
  und sehen Sie die Anlage V der noch offenen Jahre neu an ([#1605](https://github.com/speedone/mietfuchs/issues/1605),
  [#1613](https://github.com/speedone/mietfuchs/issues/1613)).
- **Hauptzähler: Eine Lücke im Zähler eines Mieters wurde nicht gemeldet, wenn sein Zähler dafür im Leerstand abgelesen war.**
  Mietfuchs zählte nur die Tage. Beispiel: Der Mieter wohnt bis 30.06., der Zähler ist vom 31.03. bis 31.12. abgelesen. Für Januar
  bis März fehlt ein Messwert, der Hinweis erscheint jetzt, und der Verbrauch dieser Zeit gilt in der Anlage V nicht mehr als Ihr
  eigener. Die Anteile der Mieter ändern sich nicht, höchstens um einen Cent durch das Runden. Betroffen ist auch Version 0.29.0
  ([#1470](https://github.com/speedone/mietfuchs/issues/1470)).
- **Hauptzähler: Fehlte im Zähler Ihrer eigenen Wohnung eine Ablesung, zahlten die Mieter Ihren Verbrauch mit.** Beispiel:
  Wasser 1.000,00 €, Hauptzähler 300 m³, Mieter 60 m³, Ihre Wohnung 40 m³, abgelesen nur bis 30.06. Bisher zahlte der Mieter
  600,00 €, jetzt 200,00 €, und 800,00 € sind Ihr Eigenanteil und in der Anlage V privat. Dasselbe gilt für eine Wohnung
  außerhalb der Abrechnung. Ein Hinweis nennt Wohnung, Zähler und die Zeit ohne Messwert; tragen Sie die Ablesung nach, wird
  wieder nach den Wohnungszählern verteilt. Hat die Wohnung mehrere Zähler, etwa in Küche und Bad, gilt für jeden:
  Liegt seine letzte Ablesung im Zeitraum davor, fehlt der neue Stand. Als ausgetauscht gilt er, wenn danach oder
  höchstens 14 Tage davor ein neuer Zähler derselben Art beginnt; jeder neue ersetzt nur einen, und keinen, der bis zum Ende des
  Zeitraums abgelesen ist. Ein Hinweis sagt es, wenn davon ein Betrag abhängt. Ist er schon einen ganzen Zeitraum nicht mehr abgelesen oder hat er noch gar keine Ablesung, zählt er
  nicht mit, und ein Hinweis nennt ihn. Beides gilt auch für Hauptzähler, soweit davon ein Betrag abhängt. Beginnt er erst am Ende des Zeitraums oder später, fehlt nichts.
  Betroffen sind Sie nur, wenn alle bewohnten Wohnungen einen Zähler haben, der Hauptzähler mehr zeigt als sie zusammen und bei
  der Position keine andere Verteilung des Rests gewählt ist. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu
  an. Abgeschlossene bleiben, wie sie sind; haben Sie eine solche schon verschickt, prüfen Sie, ob Sie den Mietern zu viel
  berechnet haben. Betroffen ist auch Version 0.29.0 ([#1471](https://github.com/speedone/mietfuchs/issues/1471)).
- **Hauptzähler: Die Lücke Ihrer eigenen Wohnung zahlten die Mieter auch mit, wenn dem Hauptzähler selbst ein Tag fehlte oder
  die Kostenposition nur für einen Teil der Wohnungen gilt.** Im Beispiel oben, mit dem Hauptzähler nur bis 30.12. abgelesen,
  zahlte der Mieter 600,00 €, jetzt 199,45 €. Fehlen dem Hauptzähler am Anfang und Ende zusammen höchstens 14 Tage (in kurzen
  Zeiträumen höchstens 4 % der Tage) und hat er mindestens drei Viertel der Zeit ohne Messwert mitgemessen, rechnet Mietfuchs den
  Verbrauch ohne Messwert auf den ganzen Zeitraum hoch und sagt es in einem Hinweis. Das gilt auch, wenn Sie für den Verbrauch ohne
  eigenen Zähler einen Schlüssel oder Empfänger gewählt haben; „im Verhältnis der Zähler“ bleibt wie gewählt. Haben Sie Mieter als
  Empfänger gewählt, kann ihr Anteil auch steigen: Bisher fiel die Wahl weg, wenn dem Hauptzähler ein Tag fehlte. Die Lücke Ihrer
  eigenen Wohnung geht dann mit dem Rest an die gewählten Empfänger, und der Hinweis sagt es. Ein Hauptzähler, der im
  Jahr getauscht und als neuer Zähler angelegt wurde, zählt mit dem alten zusammen, auch wenn dessen Endstand
  erst zum 31.12. eingetragen ist; dann fragt ein Hinweis nach dem Tag des Tauschs. Gilt die
  Position nur für ausgewählte Wohnungen, zählt der Hauptzähler nach Abzug der übrigen, wenn diese bis auf wenige Tage gemessen sind.
  Das gilt auch, wenn einer Wohnung der Zähler ganz fehlt. Lässt sich die Lücke nicht bestimmen, etwa ohne Hauptzähler, bleibt
  es beim Betrag nach den Wohnungszählern, die Mieter zahlen sie also weiter mit; ein neuer Hinweis nennt Wohnung, Zähler und
  Zeitraum. Was zu tun ist: Tragen Sie die fehlenden Stände nach, notfalls geschätzt und so gekennzeichnet, und sehen Sie
  offene Abrechnungen mit dieser Lage neu an; bei verschickten prüfen Sie, ob Sie den Mietern zu viel berechnet haben.
  Betroffen ist auch Version 0.29.0 ([#1483](https://github.com/speedone/mietfuchs/issues/1483)).
- **Hauptzähler: Dasselbe galt für eine fehlende Ablesung am Warmwasserzähler Ihrer eigenen Wohnung, und kein Hinweis nannte sie.**
  Beispiel: Wasser 1.000,00 €, Hauptzähler 300 m³, Mieter 60 m³, Ihre Wohnung 40 m³ kalt und 20 m³ warm, das Warmwasser abgelesen
  nur bis 30.06. Bisher zahlte der Mieter 500,00 €, jetzt 200,00 €. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage
  neu an; bei verschickten prüfen Sie, ob Sie den Mietern zu viel berechnet haben. Betroffen ist auch Version 0.29.0
  ([#1474](https://github.com/speedone/mietfuchs/issues/1474)).
- **Wasser nach Verbrauch: Warmwasser aus einem Boiler in der Wohnung zählte doppelt.** Es läuft erst durch den
  Kaltwasserzähler und dann durch den Warmwasserzähler dahinter. Beispiel: Wasser 2.000,00 €, zwei Wohnungen mit je 100 m³ am
  Kaltwasserzähler, eine davon mit 30 m³ hinter dem Boiler. Bisher 1.130,43 € und 869,57 €, richtig sind je 1.000,00 €. Was zu
  tun ist: Entfernen Sie bei Wohnungen mit Boiler oder Durchlauferhitzer unter „Weitere Angaben - Anschlüsse“ das Häkchen
  „Warmwasser“; dann zählt deren Warmwasserzähler beim Kaltwasser nicht mehr mit. Von selbst ändert sich nur etwas, wo das
  Häkchen schon entfernt ist. Ohne Warmwasserzähler hinter dem Boiler ändert sich nichts. Für Tage, an denen der Kaltwasserzähler nicht abgelesen ist, zählt weiter der Warmwasserzähler. Zahlt ein
  anderer Mieter jetzt mehr, können Sie das bei einer schon verschickten Abrechnung in der Regel nicht mehr nachfordern, wenn
  seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB). Betroffen ist auch Version 0.29.0
  ([#1473](https://github.com/speedone/mietfuchs/issues/1473)).
- **Allgemeinverbrauch im Verhältnis der Zähler: Den Teil einer Wohnung mit Zimmern, in der für niemanden eine Person
  eingetragen ist, zahlten die übrigen Mieter mit.** Betroffen ist nur, wer den Verbrauch dieser Wohnung nach Personen auf ihre
  Zimmer teilt, und nur, wenn dort kein Zimmer leer steht (ein leeres zählt als eine Person). Beispiel: Wasser 1.200,00 €,
  Hauptzähler 12 m³, Wohnung A 8 m³, die Wohnung mit Zimmern 2 m³. Bisher zahlte A 1.000,00 €, jetzt 960,00 €; die übrigen
  240,00 € tragen Sie. Was zu tun ist: Tragen Sie die Personen in den Zimmern ein, und sehen Sie Abrechnungen mit dieser Lage
  neu an; bei verschickten prüfen Sie, ob Sie den Mietern zu viel berechnet haben. Betroffen ist auch Version 0.29.0
  ([#1475](https://github.com/speedone/mietfuchs/issues/1475)).
- **Allgemeinverbrauch im Verhältnis der Zähler: Überschnitten sich in einem Zimmer zwei Mietverhältnisse, zahlten die übrigen Mieter
  zu wenig.** Betroffen ist nur eine Wohnung mit Zimmern und gemeinsamem Zähler, wenn das Zimmer zeitweise außerhalb der Abrechnung
  liegt. Beispiel: Wasser 1.000,00 €, zwei Mietverhältnisse zugleich in einem Zimmer, das ab 01.03. außerhalb liegt. In Version
  0.29.0 zahlte der Mieter der Wohnung daneben 333,33 €, richtig sind 400,73 €, gleich wie viele Mietverhältnisse dort eingetragen
  sind (siehe auch [#1367](https://github.com/speedone/mietfuchs/issues/1367)); bei einer Gutschrift bekam er zu wenig. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an und prüfen Sie, ob das ältere
  Mietverhältnis ein Auszugsdatum braucht. Bei verschickten können Sie einen höheren Anteil in der Regel nicht mehr nachfordern, wenn
  seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB). Betroffen ist auch Version 0.29.0
  ([#1495](https://github.com/speedone/mietfuchs/issues/1495)).
- **Seite „Zähler“ und Cockpit: Nach einem Zählertausch stand beim alten Zähler eine Lücke, die es nicht gibt.** Das geschah, wenn der
  neue Zähler schon vor der letzten Ablesung des alten eingetragen war oder der alte vor dem Zeitraum endete und der neue mehr als
  14 Tage danach begann. Jetzt gilt dieselbe Regel wie in der Abrechnung. Liegen im Zeitraum Tage ohne Ablesung zwischen beiden, nennt
  die Seite nur diese Tage; beim Hauptzähler auch wenige, denn dort fehlen sie der Abrechnung. Beginnt der neue mehr als 14 Tage nach dem
  letzten Stand des alten, fragt ein gelber Hinweis auf der Seite „Zähler“, im Cockpit und, wenn der Betrag daran hängt, in der Abrechnung,
  ob der alte Zähler vielleicht nur vergessen wurde, und sagt, welcher Stand die Frage beendet. Misst der neue schon seit mehr als einem
  Abrechnungszeitraum, bleibt es bei einem ruhigen Hinweis. An Beträgen ändert sich nichts. Betroffen ist auch Version 0.29.0 ([#1496](https://github.com/speedone/mietfuchs/issues/1496)).
- **Hauptzähler: Fehlte im Zähler eines Mieters eine Ablesung, zahlten die übrigen Mieter seinen Verbrauch mit.** Beispiel:
  Wasser 1.000,00 €, Hauptzähler 300 m³, zwei Mieter mit je 100 m³, der dritte bis 30.06. abgelesen mit 50 m³. Bisher zahlten die
  beiden je 400,00 €, jetzt 333,33 €; der dritte zahlt 166,67 €, und 166,67 € tragen zunächst Sie. Tragen Sie die fehlende Ablesung nach,
  zahlt er 333,33 €, und für die übrigen ändert sich in diesem Beispiel nichts. Zeigt der Hauptzähler auch Allgemeinverbrauch,
  tragen Sie ihn bis dahin mit; danach wird er wieder verteilt wie eingestellt, und die übrigen können dann mehr zahlen. Ein
  Hinweis nennt Wohnung, Zähler und Zeitraum. Das gilt auch, wenn die Position nur für ausgewählte Wohnungen gilt und den
  übrigen Wohnungen höchstens einige Tage (im Jahr 14) fehlen. Fehlt einer nicht ausgewählten Wohnung mehr, sagt der Hauptzähler nichts über
  die ausgewählten: Dann wird weiter nach deren Zählern verteilt, und der Hinweis nennt die Wohnung und die fehlende Zeit. Tragen Sie ihren Stand nach oder
  schätzen Sie ihn. Auch eine Lücke in einer leeren Wohnung ändert die Verteilung nicht; dort hilft ebenso der nachgetragene Stand. Einige Tage um Einzug, Auszug
  und Jahreswechsel ändern nichts, ebenso wenig ein Schlüssel, den Sie für den Allgemeinverbrauch gewählt haben. Was zu tun ist: Sehen
  Sie offene Abrechnungen mit dieser Lage neu an; bei verschickten prüfen Sie, ob Sie den übrigen Mietern zu viel berechnet haben.
  Abgeschlossene bleiben, wie sie sind. Betroffen ist auch Version 0.29.0 ([#1539](https://github.com/speedone/mietfuchs/issues/1539)).
- **Zwei Hauptzähler im selben Jahr: Waren beide mehr als 14 Tage zugleich abgelesen, zahlten die Mieter zu viel.** Beispiel: Wasser
  1.000,00 €, Mieter 60 m³, Ihre eigene Wohnung ohne Zähler, das Haus verbraucht 300 m³. Der Hauptzähler wurde am 21.11. getauscht, der
  Endstand des alten aber erst zum 31.12. eingetragen. Bisher galt keiner von beiden, und der Mieter zahlte 1.000,00 €; jetzt zählt
  zusammen, was beide zeigen, und er zahlt 200,00 €. Das gilt auch, wenn im Lauf des Jahres ein zweiter Hausanschluss dazukommt.
  Messen beide schon länger nebeneinander und fehlt einem ein Stand, bleibt es dagegen bei der Warnung, dass der Hauptzähler nicht das ganze Jahr abdeckt. Zeigen beide
  an denselben Tagen Verbrauch, fragt ein Hinweis nach, ab 15 Tagen im Jahr als Warnung, auch im Jahr nach einem solchen Tausch: War es ein Tausch, tragen Sie Endstand und Anfangsstand zum Tag des Tauschs ein. Ebenso fragt er,
  wenn dem neueren Zähler der Stand zum Jahresende fehlt. Der
  Bericht „Verbrauch je Wohnung“ nennt das Haus dann auch als ganz gemessen. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu
  an; bei verschickten prüfen Sie, ob Sie den Mietern zu viel berechnet haben. Abgeschlossene bleiben, wie sie sind. Betroffen ist auch
  Version 0.29.0 ([#1545](https://github.com/speedone/mietfuchs/issues/1545)).
- **Zwei Hausanschlüsse, an einem der Hauptzähler getauscht: Die Mieter zahlten zu viel**, wenn alter und neuer Zähler einige Tage zugleich
  abgelesen waren. Beispiel: Wasser 1.000,00 €, Mieter 60 m³, Ihre eigene Wohnung ohne Zähler. Ein Anschluss zeigt das ganze Jahr 100 m³; am
  anderen zeigt der alte Zähler bis 15.11. 250 m³, der neue ab 01.10. 50 m³. Bisher zahlte der Mieter 1.000,00 €, jetzt 150,00 €. Der neue
  Zähler gehört jetzt zu dem Anschluss, dessen Zähler nicht bis zum Jahresende abgelesen ist. Fehlen an beiden Anschlüssen am Ende viele Tage,
  bleibt es bei der Warnung. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an; bei verschickten prüfen Sie, ob Sie den
  Mietern zu viel berechnet haben. Abgeschlossene bleiben, wie sie sind. Betroffen ist auch Version 0.29.0 ([#1580](https://github.com/speedone/mietfuchs/issues/1580)).
- **Getauschter Zwischenzähler: Die Kosten wurden gar nicht verteilt.** Beispiel: Wasser 1.000,00 €, zwei Mieter mit 400 und 600 m³, dazu
  200 m³ für den Garten über einen Zwischenzähler, der am 30.06. getauscht wurde. Bisher trugen Sie die ganzen 1.000,00 €; jetzt zahlen die
  Mieter 400,00 und 600,00 €, wie mit einem durchgehenden Zähler. Auch die Anlage V teilt die Kosten so auf. Dafür müssen beide Zähler an der Kostenposition mit demselben Ziel
  gewählt sein, und der erste Stand des neuen muss vom Tag des letzten Stands des alten sein. Fehlt ein Tag oder überschneiden sich beide,
  bleibt es bei der Meldung in der Abrechnung. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an. Abgeschlossene bleiben, wie sie
  sind. Betroffen ist auch Version 0.29.0 ([#1554](https://github.com/speedone/mietfuchs/issues/1554)).
- „Nicht vereinbart“ bei einem Mieter ändert den Anteil der übrigen Mieter nicht mehr um einen Cent. Beispiel: 100,01 € auf zwei gleiche
  Wohnungen, beim zweiten Mieter nicht vereinbart. Der erste zahlt jetzt 50,01 € wie ohne den Eintrag, bisher 50,00 €. Zu tun ist nichts;
  abgeschlossene Abrechnungen bleiben, wie sie sind, und eine Nachberechnung entsteht dadurch nicht ([#1547](https://github.com/speedone/mietfuchs/issues/1547)).
- **Kosten nach Verbrauch: Die Abrechnung sagt jetzt, wenn Zählerstände fehlen oder nicht zusammenpassen.** Bisher blieb sie in diesen
  Lagen still, und die übrigen Mieter trugen womöglich etwas mit:
  - Dem Zähler eines Mieters fehlt ein Teil des Zeitraums, und es gibt keinen Hauptzähler, der den Rest misst. Ein paar Tage um
    Einzug, Auszug und Jahreswechsel bleiben ohne Hinweis.
  - Zwei Zähler derselben Wohnung gelten als Tausch, obwohl beide eine Weile nebeneinander abgelesen sind.
  - Ein Zählerstand ist niedriger als der davor. Der Hinweis nennt den Zähler und beide Stände.
  - Der Zähler Ihrer eigenen Wohnung hinter dem Hauptzähler hat keine Ablesung.
  - Der Allgemeinverbrauch wird nach Personen verteilt, und bei Ihrer eigenen Wohnung fehlt die Personenzahl.
  - Der Rest des Hauptzählers geht an gewählte Empfänger, und Ihrer eigenen Wohnung fehlen Stände. Der Hinweis sagt jetzt, dass die Mieter
    davon einen Teil mittragen.

  Jeder Hinweis nennt, was zu tun ist; fehlt ein Stand, können Sie ihn nachtragen oder schätzen. Das Cockpit nennt dieselbe Lage nicht
  doppelt. Der Hinweis zum Wechsel der Nutzung sagt außerdem richtig, dass beim Schlüssel nach Personen die Personentage des ganzen
  Zeitraums zählen. Diese Hinweise allein ändern keinen Betrag. Misst dagegen ein Hauptzähler den Rest, ändert sich die Verteilung, wenn im
  Zähler eines Mieters eine Ablesung fehlt: Im Beispiel oben zahlen die übrigen Mieter je 333,33 statt 400,00 €
  ([#1539](https://github.com/speedone/mietfuchs/issues/1539)). Abgeschlossene Abrechnungen bleiben, wie sie sind. Betroffen ist auch Version 0.29.0
  ([#1510](https://github.com/speedone/mietfuchs/issues/1510)).
- **Vorwegabzug für Gewerbe: Mieter trugen Tage mit, an denen keine Einheit zur Abrechnung gehörte, wenn im selben Zeitraum
  eine Einheit zwischen Wohnen und Gewerbe wechselte.** Betroffen sind Kostenpositionen mit Vorwegabzug nach Fläche, Einheiten
  oder Personen, wenn beides zusammenkommt: ein solcher Wechsel und eine Einheit, die einen Teil des Zeitraums außerhalb der
  Abrechnung liegt. Beispiel: 365,00 € mit 40 % Vorwegabzug, eine Wohnung und ein Laden gleicher Größe, beide ab 01.07.
  außerhalb der Abrechnung, der Laden bis 31.01. noch Wohnung. Bisher zahlten beide Mieter zusammen 365,00 € (186,98 € und
  178,02 €), jetzt 92,72 € und 88,28 €; die 184,00 € für die Zeit ab 01.07. tragen Sie. Liegt nur ein Teil der Läden oder der
  Wohnungen außerhalb, verschieben sich Beträge zwischen den Mietern, auch nach oben: Von 600,00 € Vorwegabzug für zwei gleich
  große Läden, einer davon erst ab 01.07. in der Abrechnung und am 31.12. Wohnung, zahlt der Mieter des bleibenden Ladens jetzt
  449,38 € statt 399,64 € und der andere 152,26 € statt 202,00 €. Eine Wohnung mit Zimmern zählt beim Schlüssel nach Einheiten
  an jedem Tag als eine Einheit, auch wenn eines ihrer Zimmer nie zur Abrechnung gehört. Ohne Zeit außerhalb der Abrechnung und
  ohne Wechsel zwischen Wohnen und Gewerbe ändert sich nichts. Außerdem fragt die Abrechnung bei einem Laden nicht mehr nach
  der Personenzahl, wenn er bei der Position nur am Vorwegabzug teilnimmt, und nennt ihn dort nicht mehr als Leerstand nach
  Personen. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an. Abgeschlossene bleiben, wie sie sind; haben
  Sie eine solche schon verschickt, prüfen Sie, ob Sie einem Mieter zu viel oder zu wenig berechnet haben. Zahlt ein Mieter
  jetzt mehr, können Sie das bei einer schon verschickten Abrechnung in der Regel nicht mehr nachfordern, wenn seit dem Ende
  des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB). Betroffen ist auch Version 0.29.0
  ([#1422](https://github.com/speedone/mietfuchs/issues/1422)).
- **Vorwegabzug für Gewerbe: Mieter zahlten Tage mit, an denen auf ihrer Seite niemand etwas trug, wenn im selben Zeitraum eine
  Einheit zwischen Wohnen und Gewerbe wechselte.** Beispiel: Müll 365,00 € mit 40 % Vorwegabzug, der Rest nach Personen; im Haus
  ein vermieteter Laden und Ihre eigene Wohnung, bei der die „Personen im eigenen Haushalt“ fehlen. Mit dem Laden das ganze Jahr
  als Gewerbe zahlte sein Mieter 146,00 €, mit dem Laden ab 31.12. als Wohnung bisher 365,00 €. Jetzt sind es 146,60 €, und 218,40
  € sind Ihr Eigenanteil. Betroffen sind Kostenpositionen mit Vorwegabzug und einem solchen Wechsel im Zeitraum, wenn an einzelnen
  Tagen auf einer Seite nur Einheiten ohne eingetragene Personen (Schlüssel nach Personen), ohne Fläche (nach Fläche) oder ohne
  Geräte (nach Anzahl der Geräte) stehen. Beim Schlüssel nach Anzahl der Geräte blieb außerdem die Zeit nicht bei Ihnen, in der
  eine Einheit außerhalb der Abrechnung lag. Umgekehrt verteilte eine solche Position nach Personen bisher gar nichts, wenn in den
  Wohnungen kein Mieter wohnte; jetzt trägt der Mieter des Ladens seinen Vorwegabzug, im Beispiel 146,00 € statt 0,00 €. Auch nach
  Anzahl der Geräte kann ein Mieter mehr zahlen (Beispiel im nächsten Punkt). Die Abrechnung nennt Zeitraum und Betrag. Was zu tun
  ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an und tragen Sie fehlende Personenzahlen, Flächen und Geräte ein.
  Abgeschlossene bleiben, wie sie sind; haben Sie eine solche schon verschickt, prüfen Sie, ob Sie einem Mieter zu viel oder zu
  wenig berechnet haben. Zahlt ein Mieter jetzt mehr, wie hier der Mieter des Ladens, können Sie das bei einer schon verschickten
  Abrechnung in der Regel nicht mehr nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556
  Abs. 3 BGB). Betroffen ist auch Version 0.29.0 ([#1447](https://github.com/speedone/mietfuchs/issues/1447)).
- **Vorwegabzug für Gewerbe nach Anzahl der Geräte: Ein einziger Tag als Wohnung verschob große Beträge.** Betroffen sind
  Kostenpositionen mit Vorwegabzug nach Geräten, wenn im Zeitraum eine Einheit in die Abrechnung kommt oder sie verlässt und eine
  Einheit zwischen Wohnen und Gewerbe wechselt. Beispiel: Wartung 365,00 € mit 40 % Vorwegabzug, eine Wohnung mit einem
  Rauchwarnmelder bis 30.06., ein Laden mit einem Rauchwarnmelder, der ab 01.07. zur Abrechnung gehört und am 31.12. zur Wohnung
  wird. In Version 0.29.0 zahlte der Mieter der Wohnung 108,60 € und der des Ladens 256,40 €, jetzt 217,80 € und 74,60 €, und
  72,60 € für die Zeit vor dem 01.07. bleiben bei Ihnen. Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an.
  Abgeschlossene bleiben, wie sie sind; haben Sie eine solche schon verschickt, prüfen Sie, ob Sie einem Mieter zu viel oder zu
  wenig berechnet haben. Was ein Mieter jetzt mehr zahlt, können Sie dort in der Regel nicht mehr nachfordern, wenn seit dem Ende
  des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB)
  ([#1468](https://github.com/speedone/mietfuchs/issues/1468)).
- **Vorwegabzug für Gewerbe: Ein Mieter zahlte zu viel, wenn es im Zeitraum eine Weile gar keine Wohnung oder
  keinen Laden gab und an anderen Tagen niemand für sie zahlte.** Betroffen sind Kostenpositionen mit Vorwegabzug, wenn eine Einheit
  zwischen Wohnen und Gewerbe wechselt. Jetzt liegt der Betrag für die Wohnungen gleichmäßig auf den Tagen, an denen es eine Wohnung
  gibt, der für die Läden auf den Tagen mit einem Laden. Die Tage, für die niemand zahlt, tragen Sie. Alle Beispiele: Müll 1.200,00 €
  mit 40 % Vorwegabzug, zwei gleich große Einheiten.
  - **Weniger für den Mieter:** Die eine Einheit ist bis 30.06. ein Laden und danach eine Wohnung außerhalb der Abrechnung, die andere
    bis 30.11. ein Laden und im Dezember eine Wohnung. Nach Fläche zahlte ihr Mieter in Version 0.29.0 1.031,30 €, jetzt 432,60 €;
    598,70 € tragen Sie. Bei einer Gutschrift ist es umgekehrt: Der Mieter bekommt weniger, mehr davon bleibt bei Ihnen.
  - **Bisher gar nicht verteilt:** Lagen alle Wohnungen (oder alle Läden) an jedem ihrer Tage außerhalb der Abrechnung, zahlte in Version
    0.29.0 niemand etwas. Bleibt die zweite Einheit im Beispiel das ganze Jahr ein Laden, zahlen die Mieter der Läden jetzt den
    Vorwegabzug, 159,12 € und 320,88 €, und 720,00 € tragen Sie. Sind beide zuerst Wohnungen und wird nur die erste am 01.07. zum Laden
    außerhalb der Abrechnung, zahlen die Mieter der Wohnungen 238,68 € und 481,32 €, und 480,00 € tragen Sie.
  - **Nach Anzahl der Geräte kann ein anderer Mieter mehr zahlen:** Wird die erste Wohnung am 01.07. ein Laden außerhalb der Abrechnung
    und die zweite am 02.07. ein Laden, zahlte der Mieter der zweiten in Version 0.29.0 1.021,48 €, jetzt 839,37 €. Der Mieter der ersten
    zahlt dafür 358,02 € statt 178,52 €. Der Betrag ändert sich auch, wenn eine Einheit im Zeitraum in die Abrechnung kommt oder sie
    verlässt und es an anderen Tagen keine Wohnung gab: Kommt die erste Wohnung am 01.02. dazu und werden beide am 01.07. Läden, zahlen
    ihre Mieter 538,34 € und 661,66 € statt 569,42 € und 630,58 €. Der Rechenweg nennt jetzt, für wie viele Tage jede Zeit zählt, zum
    Beispiel „181 von 362 Gerätetagen, für 181 von 334 Tagen“.

  Was zu tun ist: Sehen Sie offene Abrechnungen mit dieser Lage neu an. Abgeschlossene bleiben, wie sie sind; haben Sie eine solche schon
  verschickt, prüfen Sie, ob Sie einem Mieter zu viel oder zu wenig berechnet haben. Was ein Mieter jetzt mehr zahlt, können Sie dort in
  der Regel nicht mehr nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB)
  ([#1591](https://github.com/speedone/mietfuchs/issues/1591)).
- **Anlage V: Fehlt bei Ihrer selbst genutzten Wohnung die Personenzahl, war bei Kosten nach Personen zu viel abziehbar.**
  Betroffen ist, wer im Haus selbst wohnt, dort keine „Personen im eigenen Haushalt“ eingetragen hat und nach Personen umlegt,
  während eine andere Wohnung leer steht oder für alle Mieter 0 Personen eingetragen sind. Beispiel: Müll 365,00 €, die zweite
  Wohnung steht das ganze Jahr leer. Bisher galten 365,00 € als Leerstand und waren abziehbar, jetzt sind sie privat, bis Sie die
  Zahl eintragen. Mit einer eingetragenen Person sind es 182,50 € privat und 182,50 € abziehbar. Hatte der Mieter der zweiten
  Wohnung 0 Personen, waren bisher 182,50 € abziehbar, jetzt nichts, solange Ihre Zahl fehlt. Wohnt bei Ihnen niemand und tragen
  Sie deshalb 0 ein, wird dann nach Wohnfläche geteilt, 182,50 € bleiben abziehbar
  ([#1508](https://github.com/speedone/mietfuchs/issues/1508)). Die Beträge der Mieter ändern sich nicht. Ein Hinweis nennt
  den Betrag. Was zu tun ist: Tragen Sie unter Stammdaten bei Ihrer Wohnung die „Personen im eigenen Haushalt“ ein. Haben Sie eine
  Anlage V mit dieser Lage schon abgegeben, prüfen Sie die abgezogenen Beträge. Abgeschlossene Abrechnungen bleiben, wie sie sind.
  Betroffen ist auch Version 0.29.0 ([#1424](https://github.com/speedone/mietfuchs/issues/1424)).
- **Anlage V: Dasselbe gilt jetzt für Ihr selbst genutztes Zimmer, wenn der Zähler der Wohnung nach Personen auf die Zimmer
  geteilt wird.** Beispiel: Vom Wasser entfallen 200,00 € auf eine Wohnung mit zwei Zimmern, eines steht leer, das andere nutzen
  Sie selbst, ohne eingetragene Personenzahl. Bisher waren die 200,00 € als Leerstand abziehbar, jetzt sind sie privat, bis Sie
  die Zahl eintragen; mit einer eingetragenen Person sind es 100,00 € privat und 100,00 € abziehbar. Die Beträge der Mieter ändern
  sich nicht. Was zu tun ist: Tragen Sie bei Ihrem Zimmer die „Personen im eigenen Haushalt“ ein. Betroffen ist auch Version
  0.29.0 ([#1450](https://github.com/speedone/mietfuchs/issues/1450)).
- Fehlt die Personenzahl Ihrer eigenen Wohnung, steht dazu nur noch ein Hinweis in der Abrechnung statt zwei. Er nennt den
  Betrag, der deshalb in der Anlage V privat ist, auch bei Gutschriften richtig, und behauptet keinen Betrag mehr für
  Positionen, die auch für eine Einheit außerhalb der Abrechnung gelten. Kosten und Gutschriften stehen getrennt da, und die
  Bitte um die Angabe kommt auch, wenn sie sich aufheben. Eine eigene Einheit, die Sie ausdrücklich als Wohnung angelegt haben,
  wird auch ohne eingetragene Fläche nach der Personenzahl gefragt; der Leerstand daneben ist bis dahin nicht abziehbar
  ([#1472](https://github.com/speedone/mietfuchs/issues/1472)).
- **Zähler nach Personen auf Zimmer geteilt: Die Abrechnung meldet jetzt, wenn beim selbst genutzten Zimmer die Personenzahl
  fehlt.** Ohne die Angabe zählt Ihr Zimmer beim Teilen nicht, und die Mieter der übrigen Zimmer tragen seinen Verbrauch mit;
  bisher blieb das ohne Hinweis. Die Beträge ändern sich nicht. Erscheint der Hinweis oder im Cockpit der Punkt
  „Verteilbasis“, tragen Sie bei dem Zimmer die „Personen im eigenen Haushalt“ ein
  ([#1416](https://github.com/speedone/mietfuchs/issues/1416)).
- **Hauptzähler: Ob der Zähler einer Wohnung die ganze bewohnte Zeit abdeckt, zählte Mietfuchs in zwei Fällen falsch.** Zog ein
  Mieter ein, bevor der Vormieter ausgezogen war, zählten die gemeinsamen Tage doppelt, und der Zähler der Wohnung sollte mehr
  Tage decken, als dort jemand wohnte. Die Folge war der Hinweis, der Zähler decke nicht die ganze Zeit ab (etwa „304 von 335
  Tagen“), und der Rest des Hauptzählers blieb als abziehbarer Anteil beim Vermieter, statt Eigenanteil der selbstgenutzten
  Wohnung ohne eigenen Zähler zu sein. Jetzt zählt jeder Tag je Wohnung einmal; der private Anteil steigt. Umgekehrt bei einer
  Wohnung, deren Nutzung im Lauf des Zeitraums wechselte, während dort ein Mieter wohnte (zeitweise außerhalb der
  Abrechnungseinheit, gleich ob am Anfang oder am Ende, oder zeitweise als selbstgenutzt eingetragen): Verlangt wurden vom
  Zähler nur die Tage, für die der Mieter Kosten trägt, und er galt als lückenlos, auch wenn er für die übrige bewohnte Zeit
  fehlte. Jetzt zählen die bewohnten Tage, wie bei einer Wohnung, die das ganze Jahr außerhalb ist: Fehlt ein Teil, erscheint
  der Hinweis, und der Rest wird für die Anlage V nach Fläche und Tagen ohne Messwert geteilt
  ([#1469](https://github.com/speedone/mietfuchs/issues/1469)); der private Anteil sinkt. Beispiel: Vom Hauptzähler bleibt ein Rest
  von 800,00 €, Ihre eigene Wohnung hat keinen Zähler, und beim gleich großen Mieter fehlen 90 von 365 Tagen: Bisher waren
  800,00 € privat, jetzt sind es 641,76 €. Dasselbe gilt für eine Kostenposition mit Bezugszähler, deren Rest Ihr Eigenanteil ist. Die Anteile der Mieter an der
  Position können sich dabei um einen Cent beim Runden verschieben. Abgeschlossene Abrechnungen bleiben, wie sie sind, und mit
  ihnen der Eigenanteil in der Anlage V ihres Jahres. Für ein Jahr, dessen Abrechnung noch nicht abgeschlossen ist, sehen Sie
  die Anlage V bitte in beiden Fällen neu an; ebenso, wenn die Abrechnung mit einer sehr alten Version abgeschlossen wurde oder
  Sie den Betrag einer Kostenposition nach dem Abschluss geändert haben, denn dort rechnet die Anlage V den Eigenanteil
  weiterhin neu. Betroffen ist auch Version 0.29.0
  ([#1408](https://github.com/speedone/mietfuchs/issues/1408)).
- **Zwei Zählerwechsel am selben Tag: Der Verbrauch hing an der Reihenfolge, in der sie eingetragen wurden.** Wurde ein Zähler
  an einem Tag zweimal gewechselt (etwa von 1.300 auf 0 und gleich danach von 0 auf 500) und der zweite Wechsel zuerst
  eingetragen, rechnete Mietfuchs einen negativen Verbrauch und ließ eine weitere Menge unverteilt; ändern ließ sich die
  Reihenfolge nicht. Die eingetragene Reihenfolge bleibt, solange der Stand vor dem ersten Wechsel und die Ablesung nach dem
  letzten dazu passen; springt der Stand dort zurück und gibt es genau eine Reihenfolge ohne Rücksprung, rechnet Mietfuchs mit
  dieser. Sonst bleibt es bei der eingetragenen Reihenfolge und den Hinweisen dazu; was bisher richtig gerechnet wurde, ändert
  sich nicht. Bei zwei Tarifen folgen HT und NT der Reihenfolge der Summe. Dasselbe gilt jetzt überall, wo der Stand eines solchen Tages gelesen wird: beim jüngsten Stand in Listen,
  Akte und Schnittstelle, bei der Rückfrage zu einem neuen Stand, beim Stromzähler einer Heizanlage an der Grenze der
  Heizperiode und beim Nachtragen des Stands NT. Abgeschlossene Abrechnungen bleiben, wie sie sind
  ([#1361](https://github.com/speedone/mietfuchs/issues/1361)).
- Bericht „Verbrauch je Wohnung“: Hatte ein Zähler mehrere Wechsel am selben Tag und lag dieser Tag am Anfang oder Ende des
  Zeitraums, konnte dort ein Hinweis fehlen oder nicht passen, etwa „Stand niedriger als der davor“. Der Bericht liest die Ablesungen jetzt in
  derselben Reihenfolge wie die Abrechnung. Beträge und Verbräuche waren nicht betroffen, zu tun ist nichts
  ([#1393](https://github.com/speedone/mietfuchs/issues/1393)).
- Kosten nach Personen nach einem verschobenen Einzug: Lagen in der Personenzahl mehrere Einträge vor dem Einzug, etwa weil der
  Einzug später auf ein anderes Datum geändert wurde, zählten Tage vor dem Einzug mit, und der Mieter trug zu viel. Jetzt zählt
  kein Tag vor dem Einzug, und es gilt der letzte Eintrag davor. Die übrigen Mieter, ein Leerstand und Ihr Eigenanteil tragen
  entsprechend mehr. Was zu tun ist: Sehen Sie offene Abrechnungen neu an, wenn Sie den Einzug eines Mieters nachträglich verschoben
  haben. Zahlt ein anderer Mieter jetzt mehr, können Sie das bei einer schon verschickten Abrechnung in der Regel nicht mehr
  nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB). Abgeschlossene
  Abrechnungen bleiben unverändert. Betroffen ist auch Version 0.29.0
  ([#1362](https://github.com/speedone/mietfuchs/issues/1362)).
- Ein Datum, das es nicht gibt, etwa der 30.02., nimmt Mietfuchs an keiner Stelle mehr an, auch nicht aus Tabelle, Kontoauszug,
  E-Rechnung, KI-Auswertung oder Schnittstelle. Steht ein solches oder anders geschriebenes Datum („2020-1-5“, „30.02.2026“, ein Datum mit
  Uhrzeit) schon in alten Daten oder in einem Backup, bleibt es gespeichert, und die Abrechnung sagt, mit welchem Tag sie rechnet.
  Gelesen wird es nur, wenn Tag und Monat für sich möglich sind: Der 30.02. zählt als 02.03., ein Monat 13 oder ein Tag 99
  lässt sich nicht lesen.
  Vorher fiel ein Mieter mit so einem Einzug still aus der Verteilung, und eine Ablesung mit Uhrzeit ergab keinen Verbrauch. Was
  sich nicht lesen lässt, zählt nicht mit und steht als Fehler an der Abrechnung. Ist es der Einzug, nennen auch
  Heizkostenabrechnung, Leerstand, Müllmeldung, Mietentwicklung und die Übersicht der Mieterhöhungen das Mietverhältnis, statt
  die Wohnung als leer zu zeigen; der Umstieg von einer alten Datei läuft trotzdem durch. Alle diese Daten nennt Mietfuchs auch nach dem
  Einspielen und unter *Einstellungen*, Reiter „Daten & Sicherung“, mit der Seite zum Berichtigen. Das gilt auch für
  Verkaufstag, Versanddatum, Rückgabe der Wohnung und Einbautag eines Zählers oder Geräts, und Leerstand und Berichte rechnen
  mit denselben Tagen wie die Abrechnung. Mit einem krummen Verkaufstag ließ sich das Objekt vorher gar nicht abrechnen.
  Dasselbe gilt für den Monat, ab dem eine Vorauszahlung, Kaltmiete oder Pauschale gilt: Eine Vorauszahlung ab „2025-7“ zählte
  vorher still nicht mit. Auch Vorgänge, die rechnen und schreiben (Abrechnungszeitraum oder Heizperiode umstellen,
  Vorauszahlung für die Heizung abteilen, Mieterwechsel, Mieterhöhung), rechnen mit demselben Wert, brechen an ihm nicht mehr
  ab und ändern nur, was Sie ändern. Der Kontoauszug bleibt nutzbar, wenn bei einem Mietverhältnis der Einzug unlesbar ist:
  Nur für Umsätze, die zu dessen Objekt gehören könnten, fehlt der Vorschlag, und die Seite nennt das Mietverhältnis.
  Auch Fristen rechnen mit dem gelesenen Tag: Steht in alten Daten ein Versanddatum
  „30.02.“, endet die Einwendungsfrist von zwölf Monaten jetzt am 02.03. des Folgejahres (vorher am 28.02.), ebenso
  Verjährung, Prüfpflichten und die Fristen der CO₂-Erstattung. Lässt sich ein solches Datum gar nicht lesen, nennt
  Mietfuchs für diesen Versand, diese Erstattung oder diese Prüfung keine Frist und sagt es dort, statt eine zu raten.
  Steht bei einem Darlehen ein Tag, den es nicht gibt, etwa bei „Gilt ab“ der Konditionen, nennt „Rendite und Geldfluss“ ihn
  statt einer Schätzung; vorher ließ sich der Bericht nicht öffnen. Die Karte des Darlehens nennt ihn ebenfalls, und ohne lesbares
  Ende der Zinsbindung weist „Demnächst fällig“ darauf hin, statt die Erinnerung still wegzulassen. Forderungen, Raten und eigene Termine mit einem Datum, das es
  nicht gibt, verschwanden bisher ohne Hinweis. Jetzt bleiben sie mit dem gespeicherten Wert stehen, ohne erfundene Frist, und
  „Demnächst fällig“ nennt sie mit dem Weg zum Berichtigen. Nur ein Mietrückstand aus einem anderen Programm zählt dann nicht
  mit, bis das Datum stimmt, denn das Mietkonto enthält ihn vielleicht schon. Auch der Hinweis an der Abrechnung sagt,
  welcher der beiden Fälle vorliegt; „Diese Forderung zählt nicht“ stimmte nicht mehr. Eine
  Zahlung auf eine nicht steuerbare Forderung gilt auch dann nicht als Einnahme, wenn deren Datum unlesbar ist
  ([#1363](https://github.com/speedone/mietfuchs/issues/1363), [#1374](https://github.com/speedone/mietfuchs/issues/1374),
  [#1394](https://github.com/speedone/mietfuchs/issues/1394), [#1395](https://github.com/speedone/mietfuchs/issues/1395),
  [#1398](https://github.com/speedone/mietfuchs/issues/1398), [#1397](https://github.com/speedone/mietfuchs/issues/1397),
  [#1399](https://github.com/speedone/mietfuchs/issues/1399)).
- Eingang: Ersetzt eine Belegzeile beim Verknüpfen den Betrag einer Position, deren Abrechnung schon abgeschlossen ist, fragt
  Mietfuchs jetzt vorher nach, mit altem und neuem Betrag. Kommt etwa zur abgerechneten Grundsteuer über 2.000 € eine
  Nachveranlagung über 300 €, wählen Sie „Zusätzlich anlegen“; bisher standen danach 300 € statt 2.300 € da, und die Nachberechnung
  wurde zum Guthaben. Gefragt wird, sobald sich der abgerechnete Betrag ändert, auch beim Lösen einer Zeile und bei
  einer nach Tagen geteilten Rechnung ([#1360](https://github.com/speedone/mietfuchs/issues/1360)).
- Rechnet die Heizung in einer eigenen Heizperiode ab, etwa von Oktober bis September, lassen sich mehrere Heizzeilen eines
  Belegs mit derselben Position verknüpfen, und „Als eine Position anlegen“ bleibt nicht mehr nach der ersten Zeile stehen.
  Auch eine schon erfasste Schätzung derselben Heizperiode schlägt der Eingang jetzt vor. Bei einer reinen Heizrechnung steht
  dabei, in welche Heizperiode sie kommt. Das gilt auch für Zeilen, deren Kostenart Mietfuchs nicht erkennt, etwa „Gas
  Arbeitspreis“ einer E-Rechnung. In eine abgeschlossene Heizkostenabrechnung legt der Eingang keine neue Position mehr an; vorher stand
  sie in der Abrechnung des Jahres und wurde dort auf alle Mieter verteilt.
  Nach einem Kesseltausch kommt eine Heizrechnung an die neue Anlage statt an die stillgelegte. Ein Abschlag nach dem Ende der
  Heizperiode kommt in die laufende, der Abzug gezahlter Abschläge bleibt bei der Schlussrechnung. Gehört ein Beleg vom Dezember schon in
  die laufende Heizperiode, nennt der Vorschlag das Jahr der Buchung dafür. Heizen mehrere Anlagen nebeneinander, kommt die Rechnung in
  ihre gemeinsame Heizperiode, und der Eingang bietet die Positionen aller Anlagen an. Allgemeinstrom bietet der Eingang nicht mehr zum Verknüpfen mit einer Heizposition an.
  „Als eine Position anlegen“ bucht alle gewählten Zeilen oder keine: Passt eine nicht zu den übrigen, nennt das Fenster sie
  und den Grund, und Sie wählen sie dort ab. Allgemeinstrom ist bei Heizkosten
  nicht mehr vorausgewählt.
  Die Meldung nach dem Buchen nennt bei Heizkosten die Heizperiode und wo die Position auf der Seite Kosten steht ([#1315](https://github.com/speedone/mietfuchs/issues/1315)).
- Heizen in einem Objekt mehrere Heizanlagen, warnt die Abrechnung jetzt bei jeder Heizposition ohne Heizanlage, die auch Mieter
  an einer anderen Anlage zahlen, mit den Beträgen und dem Weg zur Zuordnung. Das gilt auch für früher erfasste Positionen; an der
  Verteilung ändert sich nichts ([#1315](https://github.com/speedone/mietfuchs/issues/1315)).
- Kontoauszug: „Konto lückenlos eingelesen“ prüfte nur, ob die Salden der Auszüge aneinander anschließen, nicht, ob die
  eingelesenen Umsätze eines Auszugs zu seinen Salden passen. Fehlte in einem Auszug ein Umsatz oder stand einer doppelt da,
  hieß das Konto trotzdem lückenlos. Jetzt nennt Mietfuchs den Auszug und die Differenz und sagt, wie Sie es beheben. Der Weg
  dorthin kostet keine Zahlung; die Anleitung „Kontoauszug einlesen und Mieteingänge zuordnen“ nennt ihn Schritt für Schritt. Wo es
  sich nicht sicher sagen lässt, bleibt die bisherige Aussage. Betroffen ist auch 0.29.0; an Umsätzen und Zahlungen ändert
  sich nichts ([#1384](https://github.com/speedone/mietfuchs/issues/1384)).
- Kontoauszug: Stand eine Zahlung doppelt da, weil sie aus einer CSV-Datei oder einem Tagesbericht (camt.052) noch einmal kam,
  hieß das Konto trotzdem lückenlos, etwa bei einer Miete von 850,00 €, die der Monatsauszug einmal und Mietfuchs zweimal zeigt.
  Jetzt nennt die Karte „Konten“ den Tag, den Betrag und die Datei und sagt, wie Sie es beheben. Prüfen Sie an der Bank, ob es
  wirklich zwei Zahlungen waren. Voraussetzung ist ein Auszug mit Anfangs- und Endsaldo über diese Tage; für die letzten zwei
  Wochen kommt der Hinweis erst mit dem nächsten Auszug. In 0.29.0 fehlte der Hinweis bei Tagesberichten (camt.052); an Umsätzen und Zahlungen ändert sich von
  selbst nichts ([#1404](https://github.com/speedone/mietfuchs/issues/1404)).
- Kontoauszug: Eine einzige Buchung in fremder Währung verhinderte, dass Mietfuchs den Auszug übernahm; damit fehlten auch alle
  Umsätze in Euro. Jetzt werden die Umsätze in Euro eingelesen. Nennt die Bank zur Buchung den Eurobetrag und bestätigen ihn die
  Salden, zählt er. Sonst nennt die Vorschau Tag, Betrag und Währung, und unter „Konten“ steht ein Hinweis mit dem Tag und, wenn
  der Auszug Salden hat, dem Betrag in Euro. Sie sehen nach, ob der Umsatz schon dasteht, erfassen ihn sonst von Hand und klicken
  auf „Erledigt“; das lässt sich wieder öffnen. Bis dahin heißt das Konto nicht lückenlos. Passen die Salden nicht dazu oder
  enthält ein Auszug Ein- und Ausgänge in fremder Währung, wird er weiter nicht übernommen. Ein Konto, das ganz in fremder Währung
  geführt wird, lehnt Mietfuchs mit einem verständlichen Satz ab. Betroffen ist auch 0.29.0
  ([#1387](https://github.com/speedone/mietfuchs/issues/1387)).
- Kontoauszug: Nahmen Sie einen Import zurück, dessen Tage auch in einer anderen eingelesenen Datei standen, konnte das Konto weiter
  lückenlos heißen, obwohl die Umsätze fehlten. Jetzt nennt es die Tage und die Datei, die Sie dafür noch einmal einlesen. Das gilt
  für Dateien, die Sie ab dieser Fassung einlesen ([#1403](https://github.com/speedone/mietfuchs/issues/1403)).
- Kontoauszug: Wer zuerst einen Tagesbericht (camt.052) und danach den Auszug mit Anfangs- und Endsaldo einlas, bekam keine Aussage,
  ob das Konto lückenlos ist, weil der Auszug keine neuen Umsätze brachte. Jetzt zählen seine Salden in jeder Reihenfolge, auch nach
  einer CSV-Datei, und eine doppelte Zahlung daraus fällt dann auf. Haben Sie in 0.29.0 zuerst Tagesberichte eingelesen, lesen Sie
  den Auszug noch einmal ein; Umsätze, die sicher schon da sind, kommen nicht doppelt dazu. Bei mehr als zehn Importen zeigt die Karte „Konten“ die letzten zehn, die übrigen auf Klick
  ([#1437](https://github.com/speedone/mietfuchs/issues/1437)).
- Kontoauszug: Lehnte Mietfuchs einen Auszug ab, weil Anfangssaldo, Umsätze und Endsaldo nicht zusammenpassten, stand das nur in
  der Vorschau. Nach dem Einlesen der übrigen erinnerte nichts mehr daran, dass Umsätze fehlen können. Jetzt nennt die Karte
  „Konten“ Datei und Zeitraum, bis Auszüge mit Anfangs- und Endsaldo alle Tage enthalten; mit „Erledigt“ nehmen Sie den Hinweis
  selbst weg. Deckt ein anderer Auszug mit Salden dieselben Tage, fehlt nichts, und es steht kein Hinweis da; nehmen Sie
  ihn zurück, kommt der Hinweis wieder. Bei einem ZIP nennt er auch die Datei darin. Das gilt für Dateien,
  die Sie ab dieser Fassung einlesen ([#1409](https://github.com/speedone/mietfuchs/issues/1409)).
- Kontoauszug: Überlappen sich zwei Auszüge nur teilweise, etwa 01.06. bis 10.06. und 08.06. bis 20.06., meldete Mietfuchs
  eine Lücke „zwischen 10.06. und 08.06.“, obwohl kein Umsatz fehlte, und das Konto galt nie als lückenlos eingelesen. Jetzt
  schließen solche Auszüge an, wenn ihre Salden zu den eingelesenen Umsätzen passen; passen sie nicht, nennt Mietfuchs die Tage
  der Überschneidung und den Weg, sie zu beheben. Was bisher als lückenlos galt, gilt weiter. Betroffen ist auch 0.29.0; an
  Umsätzen und Zahlungen ändert sich nichts
  ([#1383](https://github.com/speedone/mietfuchs/issues/1383)).
- Mietkonto: Eine bezahlte Abrechnung bleibt bezahlt, wenn Sie danach die Abrechnung eines früheren Zeitraums abschließen.
  Bisher, auch in 0.29.0, rückte die Zahlung dann zur älteren Abrechnung, und die bezahlte stand wieder als offen da. Eine
  Zahlung ohne Zuordnung gleicht jetzt zuerst aus, was es bei ihrem Eingang schon gab, das zuerst Entstandene zuerst. Haben
  Sie eine ältere Abrechnung nach einer jüngeren abgeschlossen, verteilt sich dadurch nach dem Aktualisieren auf beide anders,
  was offen ist; insgesamt bleibt es gleich. Bitte sehen Sie die Karte „Nachzahlungen und Guthaben aus Abrechnungen“ dann
  einmal durch ([#1336](https://github.com/speedone/mietfuchs/issues/1336)).
- Kontoauszüge als ZIP: Enthielten zwei Auszüge in einer ZIP-Datei dieselben Tage, etwa ein Tagesauszug und der Monatsauszug,
  speicherte Mietfuchs die Umsätze dieser Tage doppelt, auch eine Miete. Das passiert nicht mehr. Betroffen ist auch 0.29.0. Kann Mietfuchs nicht
  erkennen, ob zwei gleiche Umsätze eine Zahlung sind oder zwei, etwa auf zwei Blättern eines Auszugs, fragt die Vorschau; bis zur
  Antwort bleibt nur dieser Umsatz zurück und steht unter „Konten“ als offen. Kommt dieselbe Zahlung mehrmals vor, tragen Sie ein, wie
  oft sie insgesamt auf Ihrem Konto steht ([#1449](https://github.com/speedone/mietfuchs/issues/1449)). Gefragt wird auch, wenn zwei
  gleiche Zahlungen in Auszügen verschiedener Formate stehen und die Salden für zwei sprechen
  ([#1459](https://github.com/speedone/mietfuchs/issues/1459)). Auf einem gemischten Konto fragt Mietfuchs, ob eine Zahlung
  einzeln übernommen werden soll, wenn sie in der Tagessumme Ihrer privaten Umsätze stecken könnte. Geht die Summe genau auf und
  spricht kein Saldo dagegen, fragt es nicht: Die Zahlung gilt dann als schon enthalten. Ihre Antwort merkt sich Mietfuchs für diese
  Datei. Sind Umsätze schon doppelt gespeichert, steht es im Reiter „Kontoauszug“ unter „Konten“, mit dem Weg, wie Sie es
  berichtigen; gelöscht wird von selbst nichts
  ([#1324](https://github.com/speedone/mietfuchs/issues/1324)).
- Kontoauszüge zurücknehmen: Stehen die Umsätze eines Tages in zwei Dateien, gehört jeder zu der Datei, mit der er kam. Nehmen Sie
  eine zurück, bleiben die Umsätze der anderen stehen ([#1324](https://github.com/speedone/mietfuchs/issues/1324)). Lesen Sie die
  Datei danach noch einmal ein, hängt jede Zahlung wieder an dem Auszug, der sie zeigt
  ([#1463](https://github.com/speedone/mietfuchs/issues/1463)).
- Kontoauszüge mit nachgebuchten Zahlungen: Zeigen mehrere Auszüge dieselbe nachgebuchte Miete und ist nicht sicher, ob es eine
  Zahlung ist oder mehrere, fragt Mietfuchs, wie oft sie auf Ihrem Konto steht. Eine Differenz zwischen Umsätzen und Salden, die sich mit nachgebuchten Zahlungen nicht erklären lässt, steht
  jetzt unter „Konten“ ([#1462](https://github.com/speedone/mietfuchs/issues/1462)).
- Einstellungen nach „Rückgängig“ im Verlauf: Vorlagen für Schreiben, Logo und Briefpapier und eigene Rechtswerte zeigten bis zum
  nächsten Öffnen der Seite den alten Stand; wer ihn bearbeitete, schrieb das Zurückgenommene wieder hinein
  ([#1309](https://github.com/speedone/mietfuchs/issues/1309)).
- Kontoauszug: Enthält ein Tagesbericht (camt.052) den laufenden Tag, merkt sich Mietfuchs ihn jetzt als offen und sagt, ab welchem
  Tag Ihre nächste Datei beginnen muss, bis er eingelesen ist ([#1321](https://github.com/speedone/mietfuchs/issues/1321)).
- Mietverhältnisse aus einer Tabelle: Steht jeder Betrag mit drei Stellen in der Datei, etwa „850.000“ für 850 €, las Mietfuchs
  daraus 850.000 €, auch in 0.29.0. Jetzt lehnt die Vorschau solche Zeilen ab, nennt beide Lesarten und sagt, wie der Betrag
  stehen muss. Haben Sie Mietverhältnisse aus einer solchen Tabelle eingelesen, prüfen Sie bitte Miete und Vorauszahlung
  ([#1018](https://github.com/speedone/mietfuchs/issues/1018)).
- Kontoauszug: Ein Umsatz über 0,00 €, etwa ein Rechnungsabschluss, brach das Einlesen auf einem Konto nur für die Vermietung ab.
  Er zählt jetzt am Tag mit und wird nicht als Umsatz geführt ([#1018](https://github.com/speedone/mietfuchs/issues/1018)).
- Scheitert eine Umstellung der Datenbank oder ein Speichern, etwa weil die Platte voll ist, nennt die Meldung jetzt den
  eigentlichen Grund. Bisher konnte dort nur „cannot rollback - no transaction is active“ stehen
  ([#1301](https://github.com/speedone/mietfuchs/issues/1301)).
- Ein laufendes Backup bricht nicht mehr ab, wenn Mietfuchs währenddessen ein zweites Mal startet: Der Start räumt nur
  Zwischenordner weg, deren Mietfuchs nicht mehr läuft ([#1303](https://github.com/speedone/mietfuchs/issues/1303)).
- Backup: Belege und Dokumente, die im Datenordner nur als Verweis auf eine Datei an anderer Stelle liegen, kommen jetzt mit
  ihrem Inhalt mit. Bisher fehlten solche Belege im Backup, ohne dass Mietfuchs es sagte. Fehlt im Datenordner eine Datei, die
  in Mietfuchs eingetragen ist, etwa weil eine externe Festplatte nicht angeschlossen ist, nennen das die Karte „Daten &
  Sicherung“, das Einspielen und die Übernahme aus einem anderen Ordner. Bricht das Backup beim Lesen einer Datei ab, steht in
  der Karte, an welcher. Ist eine Datei endgültig verloren, lässt sich ihr Eintrag in der Karte entfernen, im Verlauf auch wieder
  zurücknehmen; fehlt ein großer Teil eines Ordners, fragt Mietfuchs erst nach dem Datenträger ([#1294](https://github.com/speedone/mietfuchs/issues/1294)).
- Eine beschädigte Datei beim Hochladen oder ein Kontoauszug mit unsinnigen Beträgen hält Mietfuchs nicht mehr minutenlang an.
  E-Rechnungen mit sehr vielen Positionen sind deutlich schneller ausgewertet
  ([#1247](https://github.com/speedone/mietfuchs/issues/1247)).
- In den Berichten rücken Felder, Häkchen und Knöpfe beim Laden nicht mehr. Bisher verschob sich der Inhalt, sobald „Drucken und
  CSV gehen, sobald alles geladen ist“ kam oder verschwand, und ein Klick auf ein Häkchen ging in diesem Moment ins Leere. Im
  „Objektvergleich“ erscheinen die Knöpfe unter der Tabelle, sobald alle Zahlen da sind. Gibt es für die Auswahl nichts zu
  drucken, fallen „Drucken“ und „Als CSV“ nach dem Laden weg
  ([#1273](https://github.com/speedone/mietfuchs/issues/1273)).
- Knöpfe in einer schmalen Tabellenzelle, etwa am Handy bei den Zählern, stehen umgebrochen mit Abstand übereinander statt sich
  zu berühren ([#1274](https://github.com/speedone/mietfuchs/issues/1274)).
- Hinweise zur Heizkostenabrechnung nennen immer Name und Wohnung. Wohnte ein Mieter in einer Wohnung, die noch als
  selbstgenutzt oder ausgenommen geführt wird, stand dort eine interne Kennung. Der Hinweis zu den Angaben nach § 6a
  HeizkostenV und die Seite Heizkosten nennen nur noch Mieter, denen Heizkosten abgerechnet werden; zu Pauschale und Warmmiete
  gibt es einen eigenen Hinweis
  ([#1286](https://github.com/speedone/mietfuchs/issues/1286)).
- Zieht jemand in eine Wohnung ein, die durchgehend als selbstgenutzt geführt wird, sagt die Abrechnung jetzt, dass für das
  Mietverhältnis keine Abrechnung entsteht, welche Vorauszahlungen nirgends angerechnet werden und wie Sie die Nutzung ab dem
  Einzug umstellen. Bisher fehlte der Mieter ohne ein Wort. Ohne Vorauszahlung, etwa bei Angehörigen oder Untermietern, ist
  es nur eine Warnung mit dem Weg über Pauschale oder Inklusivmiete; nach einem vergessenen Auszug steht
  der Auszug zuerst. Ist die Wohnung „nicht beteiligt“, steht dort eine Auskunft, denn das kann gewollt sein. Bei Pauschale
  und Inklusivmiete bleibt es still, und kein Betrag ändert sich
  ([#1287](https://github.com/speedone/mietfuchs/issues/1287)).
- Hat ein Mieter nach dem Auszug zu viel Miete gezahlt, war das Guthaben ab dem nächsten Jahr nur noch in seiner Akte zu
  sehen. Jetzt nennen es der Bericht „Offene Posten“ und das Mietkonto auch in späteren Jahren, mit dem Jahr, aus dem es
  stammt, auch auf dem Ausdruck und in der CSV-Datei. Mit „Rückzahlung erfassen“ im Mietkonto des laufenden Jahres
  tragen Sie ein, was Sie zurückgezahlt oder verrechnet haben; dann verschwindet es. Das Fenster „Kaution führen“
  nennt es ebenfalls ([#1288](https://github.com/speedone/mietfuchs/issues/1288)).
- Das Mietkonto zeigte „vorausbezahlt“, wenn für einen Teil der Mietzeit keine Kaltmiete hinterlegt ist. Jetzt steht dort,
  dass sie fehlt und wo Sie sie ergänzen, auch auf dem Ausdruck und in der CSV-Datei. Ist keine Kaltmiete vereinbart,
  tragen Sie 0 € ein; dann verlangt das Mietkonto keine mehr ([#1295](https://github.com/speedone/mietfuchs/issues/1295)).
- Ist für den Anfang der Mietzeit keine Kaltmiete eingetragen, kann ein Rückstand aus späteren Monaten verdeckt sein, weil
  das Geld von damals sie ausgleicht. Mietkonto, „Offene Posten“ und die Fenster für Zahlungserinnerung und
  „Stand heute“ sagen jetzt, wie viel etwa mehr offen sein kann und wo Sie die Kaltmiete nachtragen; genau wird es erst
  damit. Im Cockpit steht „evtl. mehr“ oder „möglich“. Rückstand, Summen, Steuer und die Blätter an den Mieter ändern sich
  dadurch nicht
  ([#1297](https://github.com/speedone/mietfuchs/issues/1297)).
- Eine Ratenvereinbarung nannte als „Gezahlt“ auch, was der Mieter nie gezahlt hat, etwa Vorauszahlungen, die inzwischen
  nur noch über die Abrechnung laufen. „Gezahlt“ zeigt jetzt nur Zahlungen; der Rest steht als „anders erledigt“ daneben,
  auch im Mietkonto, in der Akte, auf den Ausdrucken und in den CSV-Dateien. Das Fenster nennt den Grund.
  Nehmen Sie eine Abrechnung zurück, bleibt „Gezahlt“, was der Mieter darauf gezahlt hat
  ([#1289](https://github.com/speedone/mietfuchs/issues/1289)).
- Ratenvereinbarung über einen Mietrückstand aus einem anderen Programm: Führt das Mietkonto die Monate inzwischen selbst, etwa
  nach dem Einspielen eines Backups, hießen alle Raten „bezahlt“, auch wenn nichts gezahlt war. Jetzt heißen sie „abgelöst“, und
  das Fenster sagt, dass der Rückstand im Mietkonto steht und was mit der Vereinbarung zu tun ist. Die Schnittstelle nennt
  denselben Stand. Summen waren nicht betroffen ([#1400](https://github.com/speedone/mietfuchs/issues/1400)).
- Ein Mietverhältnis lässt sich nicht mehr in eine Wohnung eines anderen Objekts umhängen, wenn Abrechnungen, Forderungen,
  Ratenvereinbarungen oder Verrechnungen der Kaution am bisherigen Objekt hängen. Die Oberfläche bot das nie an; nur ein
  unmittelbarer Aufruf des Servers konnte so Forderungen aus den Ansichten verschwinden lassen
  ([#1290](https://github.com/speedone/mietfuchs/issues/1290)).
- Waren nur für frühere Jahre Mietzahlungen erfasst, stand die Miete des laufenden Jahres ohne Hinweis als Rückstand da.
  „Offene Posten“, „Mieteinnahmen“, das Mietkonto und die Karte „Mietrückstände“ im Cockpit sagen jetzt, dass in diesem Jahr
  noch keine Zahlung erfasst ist, sobald eine Miete im Rückstand ist ([#1293](https://github.com/speedone/mietfuchs/issues/1293)).
- Monatliche Verbrauchsinformation bei Pauschale und Warmmiete: Sind Zähler oder Heizkostenverteiler fernablesbar und bekommt
  niemand im Haus die Heizkosten abgerechnet, fehlte der Hinweis auf die monatliche Information. Jetzt nennt er die Mieter
  und, was offen ist, und sagt, dass das eine Auslegung ist. Rechnen Sie nur mit einigen Mietern ab, stehen die
  übrigen getrennt und ohne Kürzungsbetrag ([#1291](https://github.com/speedone/mietfuchs/issues/1291)).
- **Anlage V bei verbilligter Vermietung im Jahr eines Kaufs oder Verkaufs: Der abziehbare Betrag konnte zu hoch oder zu
  niedrig sein.** Betroffen sind Sie, wenn Sie ein Objekt im Lauf eines Jahres gekauft oder verkauft haben, die Miete unter
  der Hälfte der ortsüblichen lag und eines davon zutrifft: Kosten nach Verbrauch bei zeitweise leeren Wohnungen oder Zimmern, mit
  Zählerwechsel, Ablesung im Lauf des Jahres oder Zählern in verschiedenen Einheiten; Kosten nach Personen oder Geräten, deren Zahl sich
  geändert hat; Heizkosten nach Gradtagen; eine Wohnung, die nur einen Teil des Jahres zur Abrechnung gehörte, auch wenn die Kosten nur für sie galten oder daneben nur für Einheiten ohne Fläche oder ohne Geräte; eine
  selbstgenutzte Wohnung ohne eigenen Zähler hinter dem Hauptzähler, während eine andere leer stand; ein selbstgenutztes Zimmer hinter dem
  Hauptzähler in einer Wohnung, deren eigener Zähler abgelesen ist und keinen Verbrauch zeigt; Kosten nach Einheiten oder Geräten
  neben einer Wohnung mit Zimmern, die nur einen Teil des Jahres zur Abrechnung gehörte; Kosten nach Personen mit einer leeren
  Einheit ohne Wohnfläche. Jetzt zählt jeder
  Tag Ihres Besitzes so, wie ihn die Abrechnung verteilt. Außerdem konnte allein der Tag des Kaufs oder Verkaufs die Quote aus Miete und
  ortsüblicher Miete unter oder über 50 % schieben. Miete und Umlagen zählen dafür jetzt nach demselben Zeitmaß; dadurch ändert sich
  der abziehbare Betrag eines solchen Jahres auch in den übrigen Fällen, meist nur um wenige Euro. Die Beträge in den Abrechnungen der
  Mieter waren nie betroffen. Die Fehler stecken auch in Version 0.29.0. Wenn Sie verbilligt vermieten, sehen Sie sich die Anlage V jedes
  Jahres mit Kauf oder Verkauf auf der Seite *Steuer* neu an, und klären Sie mit Ihrem Steuerberater, ob eine abgegebene Erklärung zu
  berichtigen ist ([#1317](https://github.com/speedone/mietfuchs/issues/1317), [#1319](https://github.com/speedone/mietfuchs/issues/1319), [#1323](https://github.com/speedone/mietfuchs/issues/1323), [#1326](https://github.com/speedone/mietfuchs/issues/1326), [#1327](https://github.com/speedone/mietfuchs/issues/1327), [#1330](https://github.com/speedone/mietfuchs/issues/1330), [#1331](https://github.com/speedone/mietfuchs/issues/1331), [#1405](https://github.com/speedone/mietfuchs/issues/1405), [#1406](https://github.com/speedone/mietfuchs/issues/1406), [#1410](https://github.com/speedone/mietfuchs/issues/1410), [#1411](https://github.com/speedone/mietfuchs/issues/1411)).
- **Anlage V bei verbilligter Vermietung im Jahr eines Kaufs oder Verkaufs: In weiteren Fällen war Ihr Teil der Kosten für die Besitzzeit
  falsch.** Betroffen sind Sie, wenn Sie in einem solchen Jahr verbilligt vermietet haben und eines davon zutrifft: Kosten
  nach Geräten an einer Position „nur Heizung“ (Beispiel: 12.000,00 € statt 11.204,64 € Anteil des Mieters); Kosten nach
  Verbrauch, die nur für einen Teil der Zimmer einer Wohnung gelten, wenn auch die übrigen bewohnt waren (889,97 € statt 1.000,00 €); Einzelbeträge je Mieter, wenn die Wohnung zeitweise
  nicht zur Abrechnung gehörte (181,76 € statt 300,00 €) oder ein früherer Mieter ohne eigenen Betrag darin wohnte; eine Arbeit, die der Mieter nur vor
  dem Kauf selbst erledigt hat (600,00 € statt 546,11 €); eine direkt zugeordnete Position, an der noch andere Wohnungen gespeichert waren
  (Anteil laut Abrechnung 12.078,18 € statt 18.100,00 €; mit dem Teil für die Zeit außerhalb der Abrechnung sind jetzt die ganzen 36.500,00 € nicht abziehbar); ein Vorwegabzug für Gewerbe (539,83 € statt 467,95 €); ein Rest des Hauptzählers, den die Abrechnung auf
  die Wohnungen verteilt (227,27 € statt 196,43 €). Die Beträge in den Abrechnungen der Mieter waren nie betroffen, die Fehler stecken
  auch in Version 0.29.0. Sehen Sie sich die Anlage V dieses Jahres auf der Seite *Steuer* neu an, und klären Sie mit Ihrem
  Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist ([#1430](https://github.com/speedone/mietfuchs/issues/1430), [#1412](https://github.com/speedone/mietfuchs/issues/1412), [#1413](https://github.com/speedone/mietfuchs/issues/1413), [#1415](https://github.com/speedone/mietfuchs/issues/1415), [#1418](https://github.com/speedone/mietfuchs/issues/1418)).
- **Anlage V bei verbilligter Vermietung im Jahr eines Kaufs oder Verkaufs: Umlagen zählten auch für Monate, in denen die Wohnung nicht zur
  Abrechnung gehörte oder noch selbst genutzt war.** Die Quote war dadurch zu hoch oder zu niedrig. Beispiel: Kauf am 01.07., Wohnung ab 01.10. nicht in
  der Abrechnung, 200 € Miete von ortsüblich 520 €: 51,04 % statt 46,85 %, und Mietfuchs kürzte nicht, obwohl von 1.200 € Kosten nur 881,11 €
  abziehbar sind. Der Fehler steckt auch in Version 0.29.0. Hat eine verbilligt vermietete Wohnung in einem solchen Jahr die Nutzung gewechselt, sehen
  Sie sich die Anlage V auf der Seite *Steuer* neu an, und klären Sie mit Ihrem Steuerberater, ob eine abgegebene Erklärung zu berichtigen
  ist ([#1439](https://github.com/speedone/mietfuchs/issues/1439)).
- **Anlage V bei Eigennutzung: Bei vereinbarten Anteilen konnte der private Teil falsch sein, wenn an der Position noch beteiligte Wohnungen aus
  einem früheren Schlüssel gespeichert waren.** Beispiel: 1.200 € Gartenpflege, eine Wohnung vermietet mit 40 %, eine selbst genutzt mit 50 %, eine Einheit nicht in der
  Abrechnung und ohne Anteil, alle gleich groß: 600 € privat statt 400 €. Der Bericht „Kosten je Wohnung“ ordnete solche Kosten einer einzelnen Wohnung statt dem
  ganzen Haus zu. Der Fehler steckt auch in Version 0.29.0, die Abrechnungen der Mieter waren nie betroffen. Nutzen Sie eine Wohnung selbst und verteilen
  Sie Kosten nach vereinbarten Anteilen, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an
  ([#1440](https://github.com/speedone/mietfuchs/issues/1440)).
- **Anlage V bei Eigennutzung im Jahr eines Kaufs oder Verkaufs: Der private Teil zählte über das ganze Kalenderjahr, auch über die Zeit, in der
  Ihnen das Objekt nicht gehörte.** Beispiel: Kauf am 01.07., zwei gleich große Wohnungen, eine ab 01.10. selbst genutzt, 1.200 € Grundsteuer:
  151,23 € statt 300,00 € privat. Beim Verkauf war es umgekehrt: Zog der Käufer ein, galten seine Tage als Ihre Eigennutzung, und es waren 302,47 €
  statt 0 € privat. Jetzt zählt nur Ihre Eigennutzung in Ihrer Besitzzeit, der Rechenweg nennt sie. Die Abrechnungen der Mieter ändern sich nicht. **Verteilen
  Sie Erhaltungsaufwand nach § 82b EStDV**, ändern sich auch die Raten der Folgejahre: Von 1.200 € auf drei Jahre bleiben im Beispiel 900,00 € statt
  1.048,77 €, also 300,00 € statt 349,59 € im Jahr. Haben Sie das Kaufjahr schon erklärt, zeigt Mietfuchs für die Folgejahre jetzt andere Raten als
  bisher. Der Fehler steckt auch in Version 0.29.0. Sehen Sie sich die Anlage V des Kauf- oder Verkaufsjahres auf der Seite *Steuer* neu an, und klären Sie mit
  Ihrem Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist. Außerdem sagen das Kostenformular und die Seite *Steuer* jetzt, dass in der Anlage V nur Ihr
  eigener Teil der Kosten zählt: Einen Jahresbetrag kann Mietfuchs nicht zwischen Verkäufer und Käufer aufteilen ([#1434](https://github.com/speedone/mietfuchs/issues/1434)).
- **Anlage V bei Eigennutzung im Jahr eines Kaufs oder Verkaufs, Heizung mit eigener Heizperiode: Der private Teil der Heizkosten zählte über die ganze
  Heizperiode statt nur über Ihre Besitzzeit.** Beispiel: 1.200 € Gas für Oktober 2026 bis September 2027, Kauf am 01.04.2027, zwei gleich große Wohnungen, eine
  davon bis 30.06.2027 selbst genutzt: 448,77 € statt 298,36 € privat. Jetzt gelten die Tage Ihrer Besitzzeit in der Heizperiode, ob Sie die Heizung getrennt oder
  mit den übrigen Kosten abrechnen. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Sehen Sie sich die Anlage V des
  Kauf- oder Verkaufsjahres neu an, und klären Sie mit Ihrem Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist
  ([#1603](https://github.com/speedone/mietfuchs/issues/1603)).
- **Anlage V bei Eigennutzung: Lag eine Einheit auch nur einen Tag außerhalb der Abrechnung, galt für das ganze Jahr die Wohnfläche statt des
  Schlüssels der Abrechnung.** Beispiel: Müllabfuhr 1.200 € nach Personen, drei gleich große Wohnungen mit drei, einer (Ihre) und zwei Personen, eine Wohnung am
  31.12. nicht in der Abrechnung: 400,00 € statt 200,00 € privat. Jetzt zählt die Fläche nur für die Einheit außerhalb und nur an ihren Tagen dort, sonst gilt der Schlüssel. Der Fehler
  steckt auch in Version 0.29.0. Nutzen Sie einen Teil des Hauses selbst und lag eine Einheit zeitweise außerhalb der Abrechnung, sehen Sie sich
  die Anlage V auf der Seite *Steuer* neu an ([#1467](https://github.com/speedone/mietfuchs/issues/1467)).
- **Anlage V bei Eigennutzung: Neben einer Einheit außerhalb der Abrechnung zählte Ihre eigene Wohnung nach Fläche, eine unentgeltlich überlassene dagegen nach dem
  Schlüssel der Abrechnung.** Beide sind gleich wenig abziehbar. Beispiel: 1.200 € nach Miteigentumsanteilen, drei Wohnungen je 50 m² mit den Anteilen 100, 100 und 800, die erste
  ab 01.07. nicht in der Abrechnung; die dritte nutzen Sie selbst: 400,00 € statt 834,53 € privat. Jetzt geht zuerst der Teil der Einheit außerhalb nach Fläche ab, und
  den Rest teilen die übrigen im Verhältnis der Abrechnung, auch Ihre eigene Wohnung. Das kann den privaten Teil erhöhen oder senken und gilt für alle Schlüssel außer Fläche, Verbrauch
  und Einzelbeträgen, etwa Personen, Einheiten und Geräte. Fehlt bei vereinbarten Anteilen einer, bleibt es für alle bei der Fläche. Das ist eine Auslegung, der Rechenweg sagt
  es. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Nutzen Sie einen Teil des Hauses selbst und gehört eine Einheit nicht oder nur
  zeitweise zur Abrechnung, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1529](https://github.com/speedone/mietfuchs/issues/1529)).
- **Anlage V: „Nur Heizung“ zählte bei Eigennutzung nach Kalendertagen, wenn die Kosten einer Wohnung direkt zugeordnet sind oder eine Einheit außerhalb
  der Abrechnung liegt.** Jetzt zählen Gradtage wie in der Abrechnung. Beispiel: Heizkosten 1.200 €, drei gleich große Wohnungen, Ihre bis 30.06. selbst
  genutzt, eine das ganze Jahr nicht in der Abrechnung: 198,36 € statt 233,22 € privat. Im Jahr eines Kaufs oder Verkaufs zählte bei direkter Zuordnung
  sogar die Zeit davor oder danach mit. Der Fehler steckt auch in Version 0.29.0. Haben Sie eine Wohnung im Lauf des Jahres selbst genutzt,
  sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1487](https://github.com/speedone/mietfuchs/issues/1487)).
- **Anlage V: Der Teil eines Zimmers, das an einer Kostenposition nicht teilnimmt, blieb immer abziehbar.** Betroffen sind Kosten nach Einheiten und nach dem
  Zähler der Wohnung. Beispiel: Wasser 1.200 €, eine Wohnung und eine mit zwei gleich großen Zimmern, Zimmer 2 nimmt nicht teil und wird von Ihnen
  selbst genutzt: 0 € statt 300 € privat. Vermieten Sie das Zimmer verbilligt, wird sein Teil jetzt ebenso gekürzt. Dasselbe gilt für eine ganze Wohnung, die
  nicht teilnimmt, deren Verbrauch der Hauptzähler aber mitmisst. Die Abrechnungen der
  Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Haben Sie Zimmer von einer Kostenposition ausgenommen, sehen Sie sich die Anlage V
  auf der Seite *Steuer* neu an ([#1488](https://github.com/speedone/mietfuchs/issues/1488)).
- **Anlage V bei Eigennutzung: Bei Einzelbeträgen je Mieter blieb der Teil Ihrer eigenen Wohnung ganz abziehbar**, wenn für sie kein Betrag eingetragen
  war. Beispiel: 1.200 €, zwei gleich große Wohnungen, der Mieter mit 600 €, die andere nutzen Sie selbst: 0 € statt 600 € privat. Jetzt geht, was die
  Beträge offen lassen, nach Wohnfläche und Tagen an alle Wohnungen und Zeiten ohne Betrag: Ihr Teil ist privat, der einer verbilligt vermieteten
  Wohnung wird gekürzt, der einer leeren bleibt abziehbar. Haben alle einen Betrag, gehört der Rest nach Wohnfläche allen (siehe #1509). Fehlt für Ihre Wohnung auch die
  Fläche, sagt der Rechenweg, was einzutragen ist. Das ist eine Auslegung, der
  Rechenweg sagt es. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Nutzen Sie eine Wohnung selbst und
  arbeiten mit Einzelbeträgen, tragen Sie den Betrag für Ihre Wohnung nach, wenn Sie ihn kennen, und sehen Sie sich die Anlage V auf der Seite
  *Steuer* neu an ([#1493](https://github.com/speedone/mietfuchs/issues/1493)).
- **Anlage V: Beim Vorwegabzug für Gewerbe blieb der Teil einer Wohnung ohne Gerät abziehbar, solange neben dem Gewerbe nur sie da war.** Das kommt vor,
  wenn ein Laden im Lauf des Jahres zur Wohnung wird und nach Anzahl der Geräte verteilt wird. Beispiel: 1.200 €, 40 % Vorwegabzug, Umbau am 01.12.,
  nur der Laden hat einen Rauchmelder, die zweite Wohnung nutzen Sie selbst: 0 € statt 658,85 € privat. Vermieten Sie den Laden verbilligt, kürzte Mietfuchs
  außerdem zu viel. Nach Personen und Fläche gilt dasselbe, wenn für die Wohnung 0 Personen oder keine Fläche eingetragen sind. Die Abrechnungen
  der Mieter ändern sich nicht. Bleibt der Laden das ganze Jahr ein Laden, gilt dieselbe Regel: Nach 40 % Vorwegabzug gehören die übrigen 60 % Ihrer
  Wohnung, also 720,00 € privat statt 600,00 € nach Fläche. Der Fehler steckt auch in Version 0.29.0. Haben Sie einen Vorwegabzug eingetragen und auf einer
  Seite niemanden mit einem Gerät, mit Personen oder mit Fläche, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1494](https://github.com/speedone/mietfuchs/issues/1494)).
- **Anlage V: Ein vereinbarter Anteil von 0 % zählte nicht als Anteil, wenn eine Einheit zeitweise nicht zur Abrechnung gehört.** Mietfuchs rechnete für diese
  Zeit nach Fläche statt nach den Anteilen. Beispiel: 1.200 €, drei gleich große Wohnungen, eine vermietet mit 60 % und vom 01.02. bis 30.06. nicht in der
  Abrechnung, Ihre eigene mit 40 %, eine leere mit 0 %: 400,00 € statt 480,00 € privat. Jetzt gilt ein Maßstab für alle: Hat jede Einheit einen Anteil,
  auch 0 %, gelten die Anteile. Ein leeres Feld zählt als 0 %, wenn die übrigen schon 100 % ergeben; fehlt sonst einer, gilt für alle die Fläche. Der Anteil gilt auch
  für eine Wohnung ohne eingetragene Fläche. Der Fehler steckt auch in Version 0.29.0. Haben Sie Anteile vereinbart und eine Einheit ganz oder zeitweise außerhalb der Abrechnung,
  sehen Sie sich die Anlage V auf der Seite *Steuer* neu an und tragen Sie 0 ein, wo nichts vereinbart ist ([#1497](https://github.com/speedone/mietfuchs/issues/1497)).
- **Anlage V: Ein Einzelbetrag für einen Mieter vor dem Kauf oder nach dem Verkauf blieb abziehbar, wenn dessen Wohnung damals nicht zur Abrechnung gehörte.** Beispiel:
  1.200 €, Kauf am 01.03., der erste Mieter mit 200 € zog schon am 31.01. aus, alle Wohnungen sind unentgeltlich überlassen: 200,00 € statt 0,00 € abziehbar.
  Jetzt zählt ein solcher Betrag nur mit den Tagen, die in Ihre Besitzzeit fallen. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Haben Sie im Jahr eines Kaufs oder
  Verkaufs Einzelbeträge eingetragen, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1501](https://github.com/speedone/mietfuchs/issues/1501)).
- **Anlage V: Mit einem Einzelbetrag für die eigene Wohnung und einem Mieterwechsel im Jahr eines Kaufs oder Verkaufs blieb ein Teil abziehbar, obwohl alles privat
  oder unentgeltlich war.** Beispiel: 1.200 €, Kauf am 01.07., der frühere Mieter mit 600 €, sein Nachfolger mit 100 €, ein weiterer mit 200 €, Ihre eigene Wohnung mit
  300 €, beide Mietwohnungen unentgeltlich überlassen: 215,49 € statt 0,00 € abziehbar. Jetzt bleiben Ihre 300 € privat, und die übrigen 900 € teilen sich die Mieter
  nach ihren Beträgen in Ihrer Besitzzeit. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Haben Sie im Jahr eines Kaufs oder Verkaufs einen
  Einzelbetrag für Ihre eigene Wohnung eingetragen und eine andere verbilligt vermietet, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1507](https://github.com/speedone/mietfuchs/issues/1507)).
- **Anlage V: Zimmer, in denen niemand Personen hat, und Einheiten ohne eingetragene Fläche blieben auch bei unentgeltlicher Überlassung abziehbar.** Beispiel:
  1.200 € Wasser, 480 € davon misst der Zähler einer Wohnung mit zwei gleich großen Zimmern, beide mit 0 Personen, eines nutzen Sie selbst, alles andere ist unentgeltlich
  überlassen: 480,00 € statt 0,00 € abziehbar. Jetzt geht dieser Teil nach Fläche an die Zimmer, je 240,00 €, Ihrer ist privat. Allgemein gilt: Zeiten, in denen der Schlüssel für niemanden
  etwas misst, gehen nach Fläche an die beteiligten Einheiten, ohne eingetragene Fläche zu gleichen Teilen, auch der Rest des Hauptzählers. Leerstand bleibt
  abziehbar. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0.
  Haben Sie irgendwo 0 Personen oder keine Fläche eingetragen, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an
  ([#1502](https://github.com/speedone/mietfuchs/issues/1502)).
- Anlage V mit der Antwort „Messdienstabrechnung liegt bei“: Tragen Sie den CO₂-Teil Ihrer eigenen Wohnung wie im Hinweis beschrieben im Eigenbetrag ein, gehört der übrige
  CO₂-Anteil des Vermieters nur zu den anderen Wohnungen ([#1509](https://github.com/speedone/mietfuchs/issues/1509)).
- Anlage V bei verbilligter Vermietung: Ändert sich die Miete oder die ortsübliche Miete im Jahr und läge ein Abschnitt allein unter der Grenze, sagt Mietfuchs jetzt, dass
  die Quote der Durchschnitt der vermieteten Zeit im Jahr ist, im Jahr eines Kaufs oder Verkaufs der in Ihrer Besitzzeit. An den Beträgen ändert das nichts.
- Anlage V im Jahr eines Kaufs oder Verkaufs: Ein Einzelbetrag für Ihre eigene Wohnung zählt ganz als privat. Der Rechenweg sagt jetzt dazu, dass er nur Ihre eigene
  Besitzzeit meinen soll. An den Beträgen ändert das nichts ([#1507](https://github.com/speedone/mietfuchs/issues/1507)).
- **Anlage V: Was die Abrechnung keiner Wohnung zuteilt, blieb ganz abziehbar, auch wenn Sie das Haus zum Teil selbst nutzen oder unentgeltlich überlassen.**
  Gemeint sind vereinbarte Anteile, die zusammen keine 100 % ergeben, Einzelbeträge, die für alle eingetragen sind und den Rechnungsbetrag nicht erreichen, und
  der Rest des Hauptzählers, wenn alle Wohnungen abgelesen sind. Beispiel: 1.200 €, zwei gleich große Wohnungen mit je 30 %, beide unentgeltlich
  überlassen: 480,00 € statt 0,00 € abziehbar. Jetzt geht dieser Rest nach Wohnfläche und Tagen an alle beteiligten Wohnungen: Ihr Teil ist privat, der einer
  verbilligt vermieteten Wohnung wird gekürzt, der übrige bleibt abziehbar. Das ist eine Auslegung, der Rechenweg sagt es. Was erkennbar zu einer
  Wohnung gehört, folgt weiter ihrer Nutzung, etwa der Anteil einer leeren Wohnung. Fehlt Ihrer eigenen Wohnung der Zähler, und Sie lassen den Rest des
  Hauptzählers beim Vermieter, ist er deshalb ganz privat: von 1.200 € für 100 m³, davon 60 m³ beim Mieter, 0,00 € statt 480,00 €. Fehlt
  auch anderen Wohnungen der Zähler, teilen sie sich den Rest nach Fläche und bewohnten Tagen. Einen Zwischenzähler, den Sie als Vermieter tragen, etwa für den Garten, tragen alle Wohnungen nach Fläche. Beispiel: Von 1.200 € entfallen
  240 € auf den Garten und 960 € auf die gleich große Wohnung des Mieters: 120,00 € statt 0,00 € privat. Die Abrechnungen der Mieter ändern sich nicht: Dort bleibt der Rest bei
  Ihnen. Der Fehler steckt auch in Version 0.29.0. Prüfen Sie, ob Ihre Anteile 100 % und Ihre Einzelbeträge den Rechnungsbetrag ergeben. Wenn nicht, und Sie
  nutzen eine Wohnung selbst oder vermieten verbilligt, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1509](https://github.com/speedone/mietfuchs/issues/1509)).
- **Anlage V: Eine Einheit außerhalb der Abrechnung trug keinen Teil am Rest des Hauptzählers und an Zwischenzählern, die nach Fläche, Personen oder Einheiten geteilt werden, wenn auch andere Wohnungen ihn tragen.** Jetzt geht
  ihr Teil nach Wohnfläche zuerst ab. Beispiel: 1.200 € für 200 m³, drei gleich große Wohnungen
  mit 10, 30 und 60 m³, der Rest geht nach Fläche, die ersten beiden sind ab 01.07. außerhalb. Auf die dritte entfallen 560,00 € statt 761,64 €, auf die erste 260,00 €
  statt 129,18 €. Das ändert den privaten Teil Ihrer eigenen Wohnung und die Kürzung verbilligt vermieteter. Geht der Rest im Verhältnis der Zähler, zählte ihr Verbrauch schon mit, nur der
  private Teil Ihrer eigenen Wohnung war zu hoch: 1.200 €, drei Wohnungen mit gleichem Verbrauch, eine außerhalb, eine selbst genutzt, privat jetzt 400,00 € statt 450,00 €. Ist offen, ob eine Einheit außerhalb ohne Zähler hinter dem
  gewählten Bezugszähler hängt, zählt sie nicht mit; bei Eigennutzung nennt der Rechenweg sie. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Haben Sie eine solche Einheit und
  nutzen eine Wohnung selbst oder vermieten verbilligt, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1454](https://github.com/speedone/mietfuchs/issues/1454)).
- **Anlage V bei Eigennutzung: Fehlte bei einer selbst genutzten Einheit die Fläche, blieb auch der Teil Ihrer übrigen eigenen Wohnungen abziehbar.** Das
  betraf Kosten, die Mietfuchs für die Steuer nach Wohnfläche aufteilt: nicht umlagefähige Kosten und Positionen, die die Abrechnung nicht verteilt hat, etwa
  nach Anzahl der Rauchmelder ohne ein erfasstes Gerät. Beispiel: 1.200 €, eine eigene Garage ohne Fläche, eine eigene und eine vermietete Wohnung mit je
  50 m²: 0,00 € statt 600,00 € privat. Jetzt zählen die eigenen Wohnungen mit ihrer Fläche; nur der Teil der Einheit ohne Fläche bleibt ungekürzt, und der
  Rechenweg nennt sie weiter. Hat keine selbst genutzte Einheit eine Fläche, bleibt es bei „nicht aufteilbar“. Die Abrechnungen der Mieter ändern sich nicht.
  Der Fehler steckt auch in Version 0.29.0 ([#1556](https://github.com/speedone/mietfuchs/issues/1556)).
- **Anlage V: Fehlte im Zähler einer Wohnung eine Ablesung, ging der Rest des Hauptzählers zum Teil an die anderen Wohnungen.** Beispiel: 1.200 €,
  Hauptzähler 100 m³, Wohnung B 40 m³, der Zähler der unentgeltlich überlassenen Wohnung A erst ab 30.06. abgelesen mit 30 m³: 685,71 € statt
  480,00 € abziehbar. Jetzt gehört der Rest zu A, wie bei einer Wohnung ganz ohne Zähler. Was die Mieter dann zahlen, steht im Eintrag „Hauptzähler: Fehlte im Zähler
  eines Mieters eine Ablesung“. Der Fehler steckt auch in Version 0.29.0 ([#1520](https://github.com/speedone/mietfuchs/issues/1520)).
- **Anlage V: Der Vorwegabzug für Gewerbe zählte nicht, solange eine Einheit außerhalb der Abrechnung liegt.** Beispiel: 1.200 €, 40 % Vorwegabzug, ein Laden
  unentgeltlich überlassen, eine Wohnung vermietet und ab 01.09. nicht in der Abrechnung, eine selbst genutzt, alle gleich groß: 400,00 € statt
  360,00 € privat. Jetzt gehören dem Laden seine 40 %, und die übrigen 60 % teilen sich die beiden Wohnungen. Im Jahr eines Kaufs oder Verkaufs ging der
  Vorwegabzug ebenso verloren, wenn sich Personen oder Geräte im Lauf des Jahres änderten. Beispiel: dasselbe Haus nach Anzahl der Rauchmelder, Kauf am 01.07.,
  die vermietete Wohnung hat erst seit diesem Tag einen: 478,69 € statt 360,00 € privat. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler
  steckt auch in Version 0.29.0. Haben Sie einen Vorwegabzug eingetragen und lag eine Einheit außerhalb der Abrechnung, oder haben Sie in diesem Jahr
  gekauft oder verkauft, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1442](https://github.com/speedone/mietfuchs/issues/1442), [#1519](https://github.com/speedone/mietfuchs/issues/1519)).
- **Anlage V: Mit Vorwegabzug für Gewerbe war der private Teil falsch, wenn im selben Jahr ein Laden zur Wohnung wurde oder umgekehrt und eine Einheit
  außerhalb der Abrechnung lag, auch nur an einem Tag.** Beispiel: 1.200 €, 40 % Vorwegabzug, drei gleich große Einheiten, eine davon selbst genutzt, eine bis
  31.01. ein Laden, dazu eine leere Garage mit 1 m², die nur am 31.12. nicht zur Abrechnung gehört: 397,35 € statt 245,31 € privat. War der umgebaute Laden
  Ihr eigener und die Garage das ganze Jahr außerhalb, war es umgekehrt: 397,35 € statt 704,46 € privat, Sie haben also zu viel abgezogen. Jetzt liegt der Vorwegabzug
  wie in der Abrechnung auf den Tagen mit einem Laden, auch im Jahr eines Kaufs oder Verkaufs; der Rechenweg sagt es. Die Abrechnungen der Mieter ändern sich
  nicht. Der Fehler steckt auch in Version 0.29.0. Hatten Sie in einem Jahr einen Umbau, einen Vorwegabzug und eine Einheit außerhalb der Abrechnung, sehen
  Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1528](https://github.com/speedone/mietfuchs/issues/1528)).
- **Anlage V bei Eigennutzung: Bei Kosten nach Personen war zu wenig privat, wenn für Ihre eigene Wohnung die Personenzahl fehlt, alle Mieter 0 Personen haben
  und eine Einheit außerhalb der Abrechnung liegt.** Beispiel: 180 €, eine vermietete und Ihre eigene Wohnung mit je 60 m², eine Einheit außerhalb mit 40 m²:
  67,50 € statt 135,00 € privat. Jetzt geht zuerst der Teil der Einheit außerhalb ab, 45,00 €, der Rest gilt als privat, solange die Angabe fehlt. Sie haben
  dadurch möglicherweise zu viel abgezogen. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Was zu tun ist: Tragen
  Sie unter *Stammdaten* bei Ihrer Wohnung die Personenzahl ein, auch eine 0, und sehen Sie sich die Anlage V auf der Seite *Steuer* neu an
  ([#1585](https://github.com/speedone/mietfuchs/issues/1585)).
- Anlage V, verbilligte Vermietung nach Verbrauch: Der Rechenweg trennt jetzt den gemessenen Verbrauch von dem Teil am Rest des Hauptzählers, für den der
  Schlüssel niemanden misst, etwa weil niemand mit Personen eingetragen ist. Bisher stand beides unter einer Bezeichnung. Die Beträge ändern sich nicht
  ([#1589](https://github.com/speedone/mietfuchs/issues/1589)).
- **Anlage V bei Eigennutzung: Tage, an denen niemand mit Personen eingetragen ist, galten ganz als privat, wenn für Ihre eigene Wohnung 0 Personen
  eingetragen sind.** Beispiel: 1.200 € Müllabfuhr, zwei gleich große Wohnungen, der Mieter mit einer Person zieht am 30.06. aus, danach wohnt dort niemand
  mit Personen: Von den 604,93 € der zweiten Jahreshälfte gehört Ihnen nach Wohnfläche die Hälfte, 302,47 €. Mit Vorwegabzug für Gewerbe gilt dasselbe auf
  jeder Seite für sich. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt mit Vorwegabzug auch in Version 0.29.0; ohne ihn blieben die Tage dort ganz
  abziehbar. Haben Sie für Ihre eigene Wohnung 0 Personen eingetragen, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1508](https://github.com/speedone/mietfuchs/issues/1508)).
- **Anlage V: Überschnitten sich zwei Mietverhältnisse einer Wohnung, zählte sie für diese Tage doppelt, zulasten der übrigen.** Beispiel: 1.200 € Grundsteuer, zwei
  gleich große Wohnungen, in einer endet ein Mietverhältnis am 31.07. und das nächste beginnt schon am 01.07., beide unentgeltlich: 549,04 € statt 600,00 €
  abziehbar. Jetzt zählt eine Wohnung je Tag nur einmal, bei Kosten nach Fläche, Einheiten und vereinbarten Anteilen, auch mit Vorwegabzug. Nach Personen
  zählen weiter beide Haushalte. Die Abrechnungen der Mieter ändern sich nicht. Der Fehler steckt auch in Version 0.29.0. Überschneiden sich bei Ihnen
  Mietverhältnisse, prüfen Sie Einzug und Auszug und sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1514](https://github.com/speedone/mietfuchs/issues/1514)).
- **Anlage V bei verbilligter Vermietung: Gehört ein Zimmer oder die einzige Wohnung neben Gewerbe zeitweise nicht zur Abrechnung, blieb zu viel abziehbar.**
  Beispiel: Müllabfuhr 1.200 €, zwei Läden und eine Wohnung, alle gleich groß und unentgeltlich überlassen, 30 % Vorwegabzug für Gewerbe, die Wohnung
  ab 01.07. nicht in der Abrechnung: 423,45 € statt 0 € abziehbar. Bei Kosten nach Einheiten geschah Ähnliches, wenn ein einzelnes Zimmer nicht zur Abrechnung
  gehörte, und bei Kosten nach Geräten, wenn zeitweise keine Wohnung ein Gerät hatte. Der Fehler steckt auch in Version 0.29.0. Betrifft er Sie, klären Sie mit
  Ihrem Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist ([#1489](https://github.com/speedone/mietfuchs/issues/1489), [#1490](https://github.com/speedone/mietfuchs/issues/1490)).
- **Anlage V bei verbilligter Vermietung: Hatte die Abrechnung eine Position nicht verteilt, etwa Wasser ohne Zählerstände, blieb sie ganz
  abziehbar.** Dasselbe galt im Jahr eines Kaufs oder Verkaufs, wenn in Ihrer Besitzzeit kein Zähler Verbrauch zeigt. Beispiel: Wasser 1.200 €,
  zwei gleich große Wohnungen, eine für 200 € statt ortsüblich 900 € vermietet: 0 € statt 466,67 € nicht abziehbar. Jetzt teilt Mietfuchs eine
  solche Position nach Wohnfläche und Tagen auf, wie schon beim privaten Teil, und sagt es in der Karte „Verbilligte Vermietung“; das ist eine
  Auslegung. Der Fehler steckt auch in Version 0.29.0. Vermieten Sie verbilligt und fehlten Zählerstände oder andere Angaben zur Verteilung,
  sehen Sie sich die Anlage V auf der Seite *Steuer* neu an, und klären Sie mit Ihrem Steuerberater, ob eine abgegebene Erklärung zu
  berichtigen ist ([#1441](https://github.com/speedone/mietfuchs/issues/1441)).
- **Anlage V bei verbilligter Vermietung: Gehört eine Wohnung des Hauses nicht oder nur zeitweise zur Abrechnung, kürzte Mietfuchs zu viel.**
  Ihr Teil kam nach Fläche zu Kosten hinzu, die die Abrechnung schon ganz auf die übrigen Mieter verteilt hatte. Beispiel: Grundsteuer
  1.200 €, zwei gleich große Wohnungen für je 200 € statt ortsüblich 700 €, eine nicht in der Abrechnung: 85,71 € statt 428,57 € abziehbar.
  Jetzt zählt der Teil dieser Wohnung in der Zeit außerhalb nach Wohnfläche und Tagen zuerst; den Rest teilen sich die übrigen wie in der Abrechnung. Hat die Wohnung
  einen eigenen Zähler, zählt bei Verbrauchskosten ihr gemessener Verbrauch und nicht die Fläche, bei vereinbarten Anteilen ihr Anteil. Das ist eine Auslegung, die Karte „Verbilligte
  Vermietung“ sagt es. Der Fehler steckt auch in Version 0.29.0. Betrifft er Sie, haben Sie eher zu wenig abgezogen; fragen Sie Ihren
  Steuerberater, ob sich eine Berichtigung lohnt ([#1442](https://github.com/speedone/mietfuchs/issues/1442), [#1454](https://github.com/speedone/mietfuchs/issues/1454)).
- **Anlage V bei verbilligter Vermietung: Fehlte nur für die verbilligte Wohnung eine Angabe, blieb ihr Teil ganz abziehbar.** Gemeint sind ein
  Zähler ohne Ablesung, ein fehlender Miteigentumsanteil oder ein fehlender Einzelbetrag. Beispiel: Wasser 1.000 €, zwei gleich große Wohnungen,
  eine für 200 € statt ortsüblich 700 €, ihr Zähler ist nicht abgelesen: 0 € statt 357,14 € nicht abziehbar. Jetzt kürzt Mietfuchs nach
  Wohnfläche und Tagen und sagt es; ein abgelesener Verbrauch von 0 bleibt 0. Gibt es einen Hauptzähler, zählt statt der Fläche sein Rest: So viel haben die
  Wohnungen ohne Ablesung verbraucht. Bei Einzelbeträgen zählt, was sie vom Rechnungsbetrag offen lassen. Der Fehler steckt auch in Version 0.29.0. Fehlt Ihnen eine solche
  Angabe, tragen Sie sie nach und sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1451](https://github.com/speedone/mietfuchs/issues/1451)).
- **Anlage V bei verbilligter Vermietung: Stand beim Mieter keine Personenzahl, blieb der Teil seiner Wohnung an Kosten nach Personen ganz abziehbar.**
  Gemeint sind Mietverhältnisse mit jährlicher Abrechnung. Beispiel: Müllgebühren 1.200 € nach Personen, zwei gleich große Wohnungen, eine für 200 €
  statt ortsüblich 700 €, bei deren Mieter 0 Personen stehen: 0 € statt 428,57 € nicht abziehbar. Jetzt kürzt Mietfuchs nach Wohnfläche und Tagen
  und nennt die fehlende Angabe. Das gilt nur für die verbilligte Wohnung selbst und nur, wenn dadurch insgesamt nicht weniger gekürzt wird als nach
  den Anteilen der Abrechnung. Bei Gewerbe, Stellplatz, Lager und Einheiten ohne Fläche bleibt die 0 eine Angabe. Die Abrechnungen der Mieter ändern
  sich nicht. Der Fehler steckt auch in Version 0.29.0. Tragen Sie die Personenzahl nach und sehen Sie sich die Anlage V auf der Seite *Steuer* neu an
  ([#1617](https://github.com/speedone/mietfuchs/issues/1617)).
- **Anlage V bei verbilligter Vermietung: Eine Kostenart, die mit dem Mieter nicht vereinbart ist, blieb ganz abziehbar**, ebenso Kosten einer
  Arbeit, die er selbst erledigt. Beispiel: Gartenpflege 1.200 €, zwei gleich große Wohnungen, eine für 200 € statt ortsüblich 1.000 € und ohne
  vereinbarte Gartenpflege: 0 € statt 480 € nicht abziehbar. Jetzt kürzt Mietfuchs den Anteil, den die Abrechnung für diese Wohnung bei Ihnen
  führt. Dasselbe gilt jetzt bei Pauschale und Inklusivmiete: Bisher zählte dort immer die Wohnfläche, jetzt der Schlüssel der Abrechnung, etwa die
  Personen; der abziehbare Betrag kann dadurch steigen oder sinken. Blieb der Mieter nach einer Zeit, in der Sie die Wohnung selbst nutzten oder sie nicht
  zur Abrechnung gehörte, zählen dafür seine wirklichen Bewohner. Der Fehler steckt auch in Version 0.29.0. Betrifft er Sie, klären Sie mit Ihrem
  Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist ([#1458](https://github.com/speedone/mietfuchs/issues/1458)).
- **Abrechnung: Erledigt ein Mieter eine Arbeit zeitweise selbst und gehört seine Wohnung zeitweise nicht zur Abrechnung, stimmte sein Anteil
  nicht.** Mietfuchs zählte auch die selbst erledigten Tage außerhalb der abgerechneten Zeit. Beispiel: Gartenpflege 1.200 €, zwei gleich große
  Wohnungen, eine gehört ab 01.07. nicht mehr zur Abrechnung. Erledigt ihr Mieter die Gartenpflege erst ab 01.07. selbst, zahlt er jetzt mehr:
  297,53 € statt 147,54 €. Erledigt er sie bis 30.06., also in der ganzen abgerechneten Zeit, zahlt er nichts mehr statt 149,99 €. Der
  Unterschied trifft Sie, nicht die übrigen Mieter; die Anlage V bei verbilligter Vermietung rechnet mit demselben Anteil. Der Fehler steckt auch
  in Version 0.29.0. Trifft diese Lage bei Ihnen zu, sehen Sie die Abrechnungen dieser Zeit neu an
  ([#1476](https://github.com/speedone/mietfuchs/issues/1476)).
- Abrechnung: Erledigt ein Mieter eine Arbeit nur einen Teil des Jahres selbst, sagte der Hinweis „Hauswarttätigkeit des Mieters“, die Position fehle in
  seiner Abrechnung. Sie steht dort mit dem übrigen Betrag, und das sagt der Hinweis jetzt auch. Beträge ändern sich nicht
  ([#1486](https://github.com/speedone/mietfuchs/issues/1486)).
- **Anlage V bei Eigennutzung: War eine Wohnung zimmerweise vermietet, teilte Mietfuchs umlagefähige Kosten nach Wohnfläche statt nach dem
  Schlüssel der Abrechnung.** Beispiel: Müllabfuhr 1.200 € nach Personen: 428,57 € statt 200,00 € privat. Außerdem erschien ein Hinweis auf
  Wohnungen außerhalb der Abrechnung, die es nicht gibt. Der Fehler steckt auch in Version 0.29.0. Nutzen Sie einen Teil des Hauses selbst und
  vermieten Sie Zimmer, sehen Sie sich die Anlage V auf der Seite *Steuer* neu an ([#1453](https://github.com/speedone/mietfuchs/issues/1453)).
- Anlage V bei verbilligter Vermietung im Jahr eines Kaufs oder Verkaufs mitten im Monat: Die Kürzung folgte einer Quote aus gerundeten
  Beträgen, angezeigt war die genaue. Beispiel: 120 € Miete von ortsüblich 400 €, Kauf am 17.12.: „30 %“ neben „29,99 %“, und von 10.000 €
  Kosten waren 7.000,26 € statt 7.000,00 € nicht abziehbar. Jetzt gilt überall dieselbe Quote. Betroffen ist auch Version 0.29.0, je Wohnung
  meist um wenige Cent; zu tun ist nichts ([#1438](https://github.com/speedone/mietfuchs/issues/1438)).
- **Anlage V bei verbilligter Vermietung: Gehörte die Wohnung zeitweise nicht zur Abrechnung, war die Quote zu niedrig, und Mietfuchs
  konnte zu Unrecht kürzen.** Für diese Zeit fehlten die Umlagen, die Miete zählte aber weiter. Beispiel: 400 € Miete, 250 € Vorauszahlung,
  ortsüblich 1.000 €, Wohnung ab 01.07. nicht in der Abrechnung: 52,39 % statt 64,89 %. Jetzt zählen für diese Zeit die vereinbarten
  Vorauszahlungen von selbst, zu tun ist dann nichts. Gibt es keine, nennt Mietfuchs die Zeit; könnten die fehlenden Umlagen die Einordnung
  ändern, kürzt es nicht, bis Sie auf der Seite *Steuer* unter „Direkt gezahlte Kosten“ eintragen, was der Mieter dort im Monat gezahlt hat,
  oder 0 €. **Gehört eine verbilligt vermietete Wohnung das ganze Jahr nicht zur Abrechnung und ist keine Vorauszahlung vereinbart**, fällt die Kürzung nach dem Update
  zunächst weg: „abziehbar“ ist dann höher als in Version 0.29.0 und womöglich zu hoch (1.200 € Grundsteuer, zwei gleich große Wohnungen, eine für 200 € statt ortsüblich
  1.000 €: 480,00 € mehr). Öffnen Sie in diesem Fall die Seite *Steuer*, Karte
  „Verbilligte Vermietung“, und tragen Sie den Betrag oder 0 € ein, bevor Sie Zahlen übernehmen; danach kürzt Mietfuchs wieder. **Haben Sie dort schon Vorauszahlungen eingetragen**, zählen sie jetzt doppelt: Die Karte nennt den Betrag, löschen Sie dann den
  Eintrag. Läuft ein solcher Eintrag weiter, obwohl die Wohnung wieder zur Abrechnung gehört, zählt er neben den Umlagen, und die Quote ist zu hoch (80 % statt 55 % bei 250 € im
  Monat). Auch das sagt die Karte jetzt; tragen Sie dann ab dem Monat der Rückkehr 0 € ein ([#1423](https://github.com/speedone/mietfuchs/issues/1423)).
- Vermieteranteil: Steht eine Wohnung leer und wird eine andere ohne eigenen Zähler hinter dem Hauptzähler selbst genutzt, heißt der Leerstand
  jetzt auch so und nicht mehr „Rest des Hauptzählers“. Die Beträge für Mieter und Vermieter bleiben gleich ([#1331](https://github.com/speedone/mietfuchs/issues/1331)).
- Runden: Ein Betrag, der genau auf einem halben Cent liegt, wird jetzt immer aufgerundet, bei einer Gutschrift ebenso vom Betrag her (aus -0,5 Cent wird -1 Cent).
  Bisher rundete Mietfuchs manchmal ab,
  wenn es vorher nach Tagen, Gradtagen oder Prozent geteilt hatte. Beispiel: 16,47 € für eine Wohnung, die Sie 13 von 366 Tagen
  selbst genutzt haben, ergeben 58,5 Cent privat; angesetzt waren 58, jetzt sind es 59. Betroffen sind, selten und je Betrag um
  einen Cent, die Anlage V (Eigennutzung und verbilligte Vermietung), eine Brennstoffrechnung über zwei Heizperioden und der
  Anteil der Heizung an der Stromrechnung, auch in 0.29.0. Ebenso der Abzug für Ihren Anteil an den CO₂-Kosten in der Abrechnung: 204,85 € × 70 %
  ergeben 143,40 € statt 143,39 €, ein Mieter bekommt dann einen Cent mehr abgezogen. Dasselbe gilt für den Abzug nach § 43 GModG. Bei einer Etagenheizung und bei der zentralen Heizung ergaben im Ausweis der CO₂-Kosten der Anteil des
  Vermieters und der des Mieters zusammen manchmal einen Cent zu viel oder zu wenig, etwa 323,43 € statt 323,42 €; jetzt geht die Summe auf. Zu tun ist nichts; abgeschlossene Abrechnungen bleiben, wie sie sind ([#1432](https://github.com/speedone/mietfuchs/issues/1432), [#1460](https://github.com/speedone/mietfuchs/issues/1460)).
- Etagenheizung mit hälftiger Teilung der CO₂-Kosten nach § 5a CO2KostAufG: Der Ausweis nannte beim Mieter einen Anteil nach der Stufe statt der Hälfte. Der
  Abzug in der Abrechnung war richtig, zu tun ist nichts ([#1455](https://github.com/speedone/mietfuchs/issues/1455)).
- Zählerstand vom Foto: Nach einem Zählerwechsel meldet Mietfuchs nicht mehr fälschlich, der Verbrauch sei deutlich höher
  oder niedriger als in der Vorperiode ([#1319](https://github.com/speedone/mietfuchs/issues/1319)).
- Hängen an einer Heizanlage mehrere Versorgungszähler, etwa HT und NT der Wärmepumpe getrennt, teilt Mietfuchs eine Rechnung
  über zwei Heizperioden nach Gradtagen. Die Hinweise rieten trotzdem, einen Zählerstand abzulesen. Jetzt sagen sie, warum
  die Stände dort nicht zählen und wo Sie den Anteil selbst eintragen ([#1023](https://github.com/speedone/mietfuchs/issues/1023)).
- Zähler: Wer eine Ablesung mit Zählerwechsel löschte, den Haken „Zählerwechsel“ entfernte oder ihr Datum über andere Ablesungen
  hinweg verschob, ließ Mietfuchs den Stand des neuen Zählers gegen den des alten rechnen; Verbrauch und Verteilung waren
  falsch. Das lehnt Mietfuchs jetzt ab und sagt, wie Sie den Wechsel berichtigen. War der Eintrag ein Versehen, fragt es nach, ob
  wirklich kein Zähler getauscht wurde. Bekommt eine andere Ablesung ein Datum auf der anderen Seite eines Zählerwechsels, fragt
  Mietfuchs, ob ihr Stand zu diesem Zähler gehört ([#1334](https://github.com/speedone/mietfuchs/issues/1334)).
- Verbrauch: Verteilen Sie den Allgemeinverbrauch „im Verhältnis der Zähler“ und gehört eine Wohnung oder ein Zimmer nur einen
  Teil des Jahres zur Abrechnung, bekam auch die Zeit außerhalb einen Teil davon. Sie trugen dann zu viel, Ihre Mieter zu wenig.
  Beispiel: Wasser 1.000,00 €, in einer Wohnung mit gemeinsamem Zähler liegt ein Zimmer ab 01.03. außerhalb der Abrechnung. Der
  Mieter der Wohnung daneben zahlte in Version 0.29.0 333,33 €, jetzt 400,73 €. Zahlt ein Mieter jetzt mehr, können Sie das bei
  einer schon verschickten Abrechnung in der Regel nicht mehr nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate
  vergangen sind (§ 556 Abs. 3 BGB).
  Betroffen ist auch 0.29.0; abgeschlossene Abrechnungen bleiben, wie sie sind ([#1367](https://github.com/speedone/mietfuchs/issues/1367)).
- Wohnung mit Zimmern und einem gemeinsamen Zähler: Stand ein Zimmer leer, nannte die Abrechnung als Grund für Ihren Anteil
  „Wohnung außerhalb der Abrechnungseinheit“. Jetzt steht dort Leerstand. Ihr Anteil ändert sich dadurch nicht, außer in seltenen
  Fällen um einen Cent beim Runden. Betroffen ist auch 0.29.0 ([#1368](https://github.com/speedone/mietfuchs/issues/1368)).
- Verbrauch: Mit „wie bisher: nach den Wohnungszählern“ rechnete Mietfuchs anders als ohne Wahl, wenn ein Zimmer am Zähler seiner
  Wohnung das ganze Jahr nicht zur Abrechnung gehört; die Mieter trugen zu viel. Jetzt rechnet beides gleich. Auch ohne solches
  Zimmer kann sich ein Betrag dadurch um einen Cent ändern ([#1371](https://github.com/speedone/mietfuchs/issues/1371)).
- Kontoauszug einlesen: Hatte Mietfuchs die Rückfrage zu einem Eingang schon mit einem Vorschlag beantwortet, war „Einlesen“ frei,
  ohne dass das dastand. Jetzt sagt das Fenster, wie viele Eingänge es schon beantwortet hat; gebucht wird dabei nichts. Unter „Offene
  Umsätze“ hieß es danach „Beim Einlesen so beantwortet. IBAN bekannt“, auch wenn Sie nichts geändert hatten und die IBAN bei keinem
  Mietverhältnis steht; der Satz nennt sie jetzt nur noch, wenn sie bekannt ist. Der Hinweis
  am Ende des Fensters nennt die Frage, die noch offen ist, und bei der Frage zum Konto steht, worin sich die Antworten
  unterscheiden ([#1524](https://github.com/speedone/mietfuchs/issues/1524)).
- Zählerstände einlesen: Mietfuchs fragt nicht mehr nach dem Zähler, wenn alle seine Zeilen ohnehin abgelehnt sind
  ([#1525](https://github.com/speedone/mietfuchs/issues/1525)).
- Der Schlüssel für einen KI-Dienst blieb gespeichert, wenn Sie die Adresse des Anbieters änderten, und ging dann an die neue. Jetzt
  gehört er zu der Adresse, für die Sie ihn eingegeben haben: Bei einer anderen, auch aus einem Backup, tragen Sie ihn neu ein, und die
  Einstellungen sagen es schon beim Ändern. Vorhandene Schlüssel gelten für die Adresse weiter, die beim Update eingestellt ist.
  Leitet ein Dienst auf eine andere Adresse um, folgt Mietfuchs dem nicht mehr, sondern nennt den Grund
  ([#1527](https://github.com/speedone/mietfuchs/issues/1527)).
- **Kontoauszug: falsche Lücke trotz vollständiger Auszüge.** Enthielt nur ein Auszug ohne neue Umsätze einen bestimmten Tag, zählte
  der Tag nicht. Beispiel: Auszüge vom 01.07. bis 12.07., vom 14.07. bis 02.08. und danach vom 13.07. bis 01.08. ergaben eine Lücke,
  jetzt „lückenlos vom 01.07. bis 02.08.“. Umsätze und Beträge waren nicht betroffen. Betroffen ist auch 0.29.0: Steht dort eine solche Lücke, lesen Sie den
  Auszug, der den fehlenden Tag enthält, noch einmal ein
  ([#1546](https://github.com/speedone/mietfuchs/issues/1546)).
- Brennstoffvorrat: Steht dort eine Gutschrift ohne die Lieferung, die sie berichtigt, nennt der Hinweis in der Abrechnung jetzt
  getrennt, was nicht stimmt und was zu tun ist, ebenso bei einer Lieferung ohne Betrag ([#1548](https://github.com/speedone/mietfuchs/issues/1548)).
- Rechtsgrundlagen einer offenen Heizkostenabrechnung: Bei den Gradtagszahlen steht jetzt, dass die Heizkostenverordnung sie verlangt,
  aber keine Tabelle nennt, und dass Mietfuchs Werte aus der Praxis nimmt. Kein Betrag ändert sich.
- Mietkonto mit Ratenvereinbarung: Ist der offene Teil eines Monats ganz gestundet, steht an der Karte „gestundet“ mit dem Betrag
  statt „fällig seit“ mit dem alten Tag, ebenso in Druck und CSV; das gilt auch für einen Monat aus dem Vorjahr, der bisher als
  „bisher bezahlt“ erschien. Beträge und Fristen ändern sich nicht
  ([#1599](https://github.com/speedone/mietfuchs/issues/1599)).
- Darstellung: In der Abrechnung lag der Zusatz zum Vorwegabzug über der Spalte „Verteilung“, und der Kasten „Entwurf, nicht
  versenden“ verdeckte im Druck den Namen im Briefkopf. Am Handy sind die Knöpfe im „Kopf der Anlage V“ wieder ganz zu sehen. Die
  Knöpfe bei „Offene Umsätze“ haben Abstand, die Fristwarnung schreibt „noch 1 Tag“ und am letzten Tag
  „heute ist der letzte Tag“, und beim Einlesen heißt es „Strg+S liest ein“
  ([#1599](https://github.com/speedone/mietfuchs/issues/1599)).

### Bekannt

- Zimmer am Zähler ihrer Wohnung: Stehen bei einem Zimmer 0 m², zahlen die Mieter der anderen Zimmer seinen Verbrauch mit, ohne dass
  ein Hinweis erscheint. Tragen Sie die Fläche des Zimmers ein ([#1615](https://github.com/speedone/mietfuchs/issues/1615)).
- Vorschlag für die neue Vorauszahlung: Ergibt die Rechnung genau einen halben Euro, kann er 1 € zu niedrig sein
  ([#1614](https://github.com/speedone/mietfuchs/issues/1614)).
- Vorwegabzug für Gewerbe nach Anzahl der Geräte: Wird eine Wohnung im Jahr zum Laden und verlässt die Abrechnung, kann ein Tag Unterschied beim
  Umbau den Betrag spürbar zwischen den Mietern verschieben, im Beispiel rund 60 € von 1.200 € ([#1596](https://github.com/speedone/mietfuchs/issues/1596)).
- CO₂-Kosten: Ist bei einer Heizung keine Position als Brennstoff gekennzeichnet und sind alle ausdrücklich Betrieb oder Messung, zieht
  Mietfuchs den Anteil des Vermieters trotzdem ab, und die Mieter zahlen zu wenig. Kennzeichnen Sie die Brennstoffrechnung als Brennstoff
  ([#1623](https://github.com/speedone/mietfuchs/issues/1623)).
- Anlage V, Kosten nach Personen: In seltenen Lagen kann der private Teil falsch sein, die Abrechnungen der Mieter sind davon nicht betroffen:
  - Sie nutzen eine vermietete Wohnung zwischendurch selbst, und derselbe Mieter wohnt danach weiter dort ([#1588](https://github.com/speedone/mietfuchs/issues/1588)).
  - Die Personenzahl Ihrer eigenen Wohnung fehlt, alle Mieter haben 0 Personen, und es kommt ein Umbau, ein Kauf oder eine fehlende Fläche
    dazu. Tragen Sie die Zahl ein ([#1590](https://github.com/speedone/mietfuchs/issues/1590)).
  - Eine Einheit liegt außerhalb der Abrechnung, und im Jahr ändert sich die Eigennutzung oder die Personenzahl
    ([#1592](https://github.com/speedone/mietfuchs/issues/1592)).
  - Mit Vorwegabzug liegt eine Einheit zeitweise außerhalb, und an manchen Tagen ist niemand mit Personen eingetragen
    ([#1593](https://github.com/speedone/mietfuchs/issues/1593)).
- Anlage V bei verbilligter Vermietung: Rechnen Sie die Heizkosten getrennt ab, kürzt Mietfuchs alle Kosten dieses Jahres nach
  Wohnfläche statt nach dem Anteil der Wohnung in der Abrechnung. Die Kürzung kann zu hoch oder zu niedrig sein, ohne dass eine Warnung
  erscheint. Vergleichen Sie sie mit dem Anteil der Wohnung in der Abrechnung ([#1604](https://github.com/speedone/mietfuchs/issues/1604)).
- Anlage V bei verbilligter Vermietung: Hat die Heizung eine eigene Heizperiode und steht sie in der Abrechnung des Hauses, rechnet die
  Kürzung der Heizkosten mit dem Zeitraum des Hauses statt mit der Heizperiode. Auch hier kann sie ohne Warnung zu hoch oder zu niedrig
  sein, etwa nach einem Mieterwechsel. Vergleichen Sie sie mit dem Anteil der Wohnung in der Abrechnung
  ([#1608](https://github.com/speedone/mietfuchs/issues/1608)).
- Anlage V, Verteilung nach Verbrauch: Ist nur der Hauptzähler abgelesen und fehlt bei einer vermieteten Wohnung die Fläche, gilt zu viel
  als privat, und Sie ziehen zu wenig ab. Tragen Sie die Fläche der Wohnung ein ([#1609](https://github.com/speedone/mietfuchs/issues/1609)).

## [0.29.0] – 2026-12-24

### Hinzugefügt

- Bericht „Rendite und Geldfluss“: Er zeigt je Kalenderjahr die vereinbarte Kaltmiete im Verhältnis zum Kaufpreis, die
  Mietrendite vor Kosten, für ein oder mehrere Objekte, zum Drucken und als CSV-Datei. Mit den Kaufnebenkosten kommt die
  Mietrendite nach Kosten dazu. Der Geldfluss vor Finanzierung und vor Einkommensteuer stellt mehrere Jahre nebeneinander:
  die Zahlungen aus dem Mietkonto und die Kosten der Steuerübersicht, jede Abweichung davon in einer eigenen Zeile. Jahre,
  für die nichts erfasst ist, stehen mit einem Strich und dem Grund da, nicht mit 0 %. Den Kaufpreis tragen Sie freiwillig
  unter „Objekt bearbeiten“ im Abschnitt „Kauf“ ein, dazu auf Wunsch die Kaufnebenkosten und, wenn Sie einen Teil selbst
  nutzen, den Kaufpreis des vermieteten Teils. Ohne Kaufpreis steht ein Strich. Abrechnung, Mietkonto und Steuer ändern sich
  nicht ([#1148](https://github.com/speedone/mietfuchs/issues/1148)).
- Darlehen und Geldfluss nach Raten: In den Stammdaten tragen Sie im Reiter „Objekt“ freiwillig Ihre Darlehen ein, auch
  mehrere je Haus oder eines für mehrere Häuser und Wohnungen, mit Zinsen, Tilgung und Restschuld aus dem Jahresauszug der
  Bank, dem Auszug selbst, Sondertilgungen, Tilgungszuschüssen und Ablösungen. Der Bericht „Rendite und Geldfluss“ zieht
  Zinsen und Tilgung vom Geldfluss ab und zeigt, was vor Einkommensteuer übrig bleibt und zu wie viel Prozent die Raten
  gedeckt sind. Stehen die Zinsen für die Steuer schon als Kostenposition da, ordnen Sie sie dem Darlehen zu, dann zählen
  sie nur einmal; Mietfuchs fragt danach, sobald Sie den Jahreswert eintragen, und legt den Auszug auf Wunsch an beiden
  Stellen ab. Andere Finanzierungskosten, etwa eine Vorfälligkeitsentschädigung, ordnen Sie ebenso zu. „Aus dem Vorjahr
  übernehmen“ nimmt die Zuordnung mit, solange das Darlehen läuft. Was der Beschreibung nach zur Finanzierung gehört, nennt
  der Bericht mit Betrag. Fehlt ein Jahreswert, steht ein Strich mit dem Namen des Darlehens. Tragen Sie freiwillig Sollzins
  und Rate ein, schätzt Mietfuchs solche Jahre und die Restschuld am Ende der Zinsbindung: am Darlehen immer, im Bericht mit
  dem Häkchen „Jahre ohne Bankwert schätzen“. Ein Wert der Bank geht immer vor, und jede Zahl, die eine Schätzung enthält,
  trägt das Wort „Schätzung“, auch auf dem Ausdruck. Die CSV-Datei hat dafür neue Spalten am Ende, die letzte nennt die
  Herkunft. Steuer, Abrechnung und Mietkonto lesen die Darlehen nicht
  ([#1148](https://github.com/speedone/mietfuchs/issues/1148)).
- Jahresauszüge der Bank: Haben Sie Darlehen eingetragen, fragt das Cockpit von Januar bis März nach Zinsen, Tilgung und
  Restschuld des Vorjahrs, für alle Darlehen in einem Fenster. Die Karte verschwindet, sobald alles eingetragen ist; „Prüfe ich
  später“ stellt sie zurück. Passt eine Restschuld nicht zum Vorjahr, fragt Mietfuchs nach einer Sondertilgung, einem Zuschuss
  oder einer Ablösung und ändert nichts. An das Ende der Zinsbindung erinnern „Demnächst fällig“, die Übersicht aller Objekte
  und der Kalender, auch bei mehreren Objekten nur einmal ([#1148](https://github.com/speedone/mietfuchs/issues/1148)).
- Neuer Bericht „Zähler“: Er listet alle Zähler eines oder mehrerer Objekte, getrennt nach Zählerart, mit Zählernummer,
  Zuordnung und letztem Stand samt Datum. Mit den Filtern „Hauptzähler“ und „Zähler leerer Wohnungen“ zusammen sehen Sie
  nur, was meist Sie selbst melden; „Zähler für einen Teil des Hauses“, etwa den Allgemeinstrom, wählen Sie dazu. Zum
  Ablesen drucken Sie auf Wunsch zwei leere Spalten für Datum und neuen Stand mit. Druck, PDF, CSV-Datei und gespeicherte
  Ansichten gibt es wie bei den anderen Berichten ([#1262](https://github.com/speedone/mietfuchs/issues/1262)).
- Marktlokation am Stromzähler: Auf der Seite „Zähler“ tragen Sie, wenn Sie möchten, die elfstellige Nummer von der Stromrechnung
  ein. Sie steht in der Liste, im Druck, als letzte Spalte der CSV-Datei und in der Suche. Stimmt die Prüfziffer nicht, weist
  Mietfuchs darauf hin und speichert trotzdem. Beim Zählerwechsel bleibt die Nummer, denn sie gehört zur Verbrauchsstelle;
  die Abrechnung nutzt sie nicht ([#1263](https://github.com/speedone/mietfuchs/issues/1263)).
- Nummer für eine Forderung, freiwillig, etwa um sie in einem anderen Programm einzubuchen: Im Druckfenster und im Fenster der
  Forderung tragen Sie sie ein oder nehmen „Nächste Nummer“. Schreiben und Zahlungserinnerung nennen dieselbe Nummer, bei mehreren
  Forderungen jede in ihrer Zeile; hat genau eine eine Nummer, steht sie auch im Verwendungszweck und im QR-Code, und der
  Kontoauszug erkennt die Forderung an diesem Zweck, an der Nummer allein nur in der Form von „Nächste Nummer“ (`F-…`). Ist die
  Nummer schon vergeben, nennt Mietfuchs die andere Forderung. Liste, CSV-Datei (letzte Spalte), Akte und Unterlagen zeigen sie, in
  eigenen Texten steht `{Nummer}` dafür. Eine Rechnung mit Umsatzsteuer wird aus dem Schreiben nicht
  ([#1250](https://github.com/speedone/mietfuchs/issues/1250)).
- Die Suche (Strg+K) findet auch Forderungen, nach Nummer, Grund, Mieter und Betrag
  ([#1250](https://github.com/speedone/mietfuchs/issues/1250)).
- Eigene Texte für Zahlungserinnerungen und das Schreiben zur Forderung: Betreff, Anrede, ein Absatz am Anfang,
  Verwendungszweck, Schluss und Gruß lassen sich frei formulieren, mit Platzhaltern für Mieter, Wohnung, Objekt, Forderung,
  Betrag, Zahlungsziel und Datum und mit Vorschau. Die Vorlage für alle Objekte steht in den Einstellungen unter „Vorlagen
  für Schreiben“, eine für ein Objekt oder nur für einen Druck im Druckfenster unter „Texte des Schreibens ändern“. Tabelle,
  Beträge, Zahlungsziel und Bankverbindung bleiben fest; Text und QR-Code nennen denselben Verwendungszweck. Ohne eigene
  Texte druckt jedes Schreiben wie bisher, mit einer Ausnahme: Endet die Anrede auf „!“, „.“ oder „?“, beginnt der Text
  danach groß, auch bei einer eigenen Anrede am Mietverhältnis wie „Hallo Erika!“
  ([#1225](https://github.com/speedone/mietfuchs/issues/1225)).
- Freie Briefe an einen Mieter: „Brief schreiben …“ steht am Mietverhältnis unter „Mehr“ und in seiner Akte. Betreff und Text
  sind frei, Briefkopf, Anschrift und Anrede setzt Mietfuchs ein, auch nach dem Auszug, mit Platzhaltern für Name, Wohnung,
  Objekt und Datum und mit Vorschau. Eigene Briefe speichern Sie als Vorlage. Der gedruckte Brief liegt auf Wunsch in den
  Unterlagen des Mieters und lässt sich dort wieder öffnen und drucken
  ([#1226](https://github.com/speedone/mietfuchs/issues/1226)).
- „Brief an mehrere Mieter …“ unter „Stammdaten“, Reiter „Mietverhältnisse“: Empfänger ankreuzen oder das ganze Objekt wählen,
  jeder Mieter bekommt einen eigenen Brief mit seiner Anschrift und Anrede, im Programmfenster je Mieter eine PDF. Wem eine
  Angabe fehlt, steht vor dem Druck da ([#1227](https://github.com/speedone/mietfuchs/issues/1227)).
- Brief an einen Dienstleister, etwa eine Reklamation: „Brief schreiben …“ steht an jedem Dienstleister und an der Arbeit. Ihre
  Kundennummer steht im Kopf; aus einer Arbeit heraus setzt Mietfuchs Art, Tag, Ort, Beschreibung und die Nummer der verknüpften
  E-Rechnung ein, aber nichts über den Mieter. Der Brief liegt auf Wunsch an der Arbeit in den Unterlagen
  ([#1228](https://github.com/speedone/mietfuchs/issues/1228)).
- Dienstleister: Der neue Reiter „Dienstleister“ auf „Ausstattung & Wartung“ hält Handwerker, Wartungsfirmen und Hausmeister für
  alle Objekte fest, mit Gewerk, Ansprechpartner, Telefon, Notdienst, E-Mail, Anschrift, Ihrer Kundennummer und Notiz; nur der Name
  ist Pflicht. Schon erfasste Handwerker und Rechnungssteller übernehmen Sie mit einem Klick. An Arbeit, Schaden und Meldung
  schlägt Mietfuchs die Namen vor und zeigt Telefon und Notdienst gleich darunter, die Eingabe bleibt frei. An Schaden und
  Meldung ist das Feld „Beauftragt“ neu ([#901](https://github.com/speedone/mietfuchs/issues/901)).
- Termin zu einer Meldung oder einem Schaden: „Termin anlegen“ im Menü und im Fenster belegt Titel und Ort vor. Die Meldung nennt
  ihre Termine, der Termin nennt die Meldung, und von beiden Seiten führt ein Klick zur anderen; auch ein vorhandener
  Termin lässt sich zuordnen, und „Erledigt & Schäden“ zeigt den offenen Termin an der Zeile. Haken Sie den Termin ab,
  bleibt die Meldung offen, und Mietfuchs bietet an, die Arbeit einzutragen. Wird die Meldung gelöscht, bleibt der Termin.
  Was im Titel des Termins steht, steht auch im Kalender; erkennt Mietfuchs im Titel der Meldung einen Namen, schlägt es
  einen neutralen Titel vor ([#1224](https://github.com/speedone/mietfuchs/issues/1224)).
- Akten für Mieter, Wohnung und Objekt: Ein Klick auf den Namen öffnet rechts ein Fenster mit allem dazu. Oben steht, was
  offen ist, auch Einwendungen, überfällige Prüfungen und Termine; darunter Eckdaten, Notiz, Verlauf und Dokumente. Beim
  Mieter kommt die Kaution dazu, bei der Wohnung ihre Mieter, Zimmer, Schlüssel, Zähler mit letzter Ablesung und
  Ausstattung, beim Objekt alle Einheiten mit ihren Mietern. Jede Zeile führt dorthin, wo Sie den Eintrag bearbeiten, und im
  selben Fenster geht es von einer Akte zur anderen. Anklickbar sind die Namen im Mietkonto, in der Abrechnung, in den
  Stammdaten, bei Kautionen, in Meldungen und in den Tabellen aller Berichte, dazu die Spalte „Wo“ in „Ausstattung &
  Wartung“; in den Unterlagen steht „Akte öffnen“ am Ordner, und auch die Suche öffnet jetzt die Akte statt des Formulars
  ([#1168](https://github.com/speedone/mietfuchs/issues/1168)).
- Versand der Abrechnung je Mieter: Bekommt ein Mieter seine Abrechnung an einem anderen Tag als die übrigen oder noch gar
  nicht, etwa weil nach dem Auszug die Anschrift fehlt, tragen Sie das nach dem Abschluss mit „Versand …“ in seiner Zeile
  ein, auf Wunsch auch, wie sie zugestellt wurde. „Demnächst fällig“, Cockpit und Kalender lassen die Abrechnungsfrist (§
  556 Abs. 3 BGB) offen, bis jeder Mieter ein Versanddatum hat, und nennen, wer noch fehlt, ebenso „Was offen bleibt“ beim
  Archivieren; die Einwendungsfrist, offene Posten und der Tag einer Aufrechnung rechnen mit dem Datum des Mieters. Das gilt
  auch für die getrennte Heizkostenabrechnung. Geht alles am selben Tag hinaus, bleibt es bei dem einen Datum
  ([#699](https://github.com/speedone/mietfuchs/issues/699)).
- Einwendungen gegen die Abrechnung: Widerspricht ein Mieter, tragen Sie auf der Seite Abrechnung ein, wann seine Einwendung
  einging, ob sie offen oder erledigt ist, und auf Wunsch eine Notiz. Offene stehen im Cockpit, unter „Demnächst fällig“ und
  beim Archivieren des Objekts unter „Was offen bleibt“, auch nachdem Sie die Abrechnung wieder geöffnet haben; der Verlauf
  in der Akte des Mieters nennt auch die erledigten. Kam eine Einwendung nach dem Ende der Einwendungsfrist, nennt Mietfuchs
  sie vermutlich verspätet, mit der Ausnahme aus § 556 Abs. 3 Satz 6 BGB; fällt das Ende auf ein Wochenende oder einen
  Feiertag, erst nach dem nächsten Werktag. An den Beträgen ändert ein Eintrag nichts
  ([#1016](https://github.com/speedone/mietfuchs/issues/1016)).
- Schlüssel je Objekt und Wohnung: Unter „Objekt bearbeiten“ und „Wohnung bearbeiten“ halten Sie freiwillig fest, welche
  Schlüssel es gibt und wie viele, etwa 3 × Wohnungstür und 1 × Briefkasten. Übliche Arten schlägt Mietfuchs vor, jede andere
  tragen Sie frei ein. Sie stehen danach auf der Karte „Objekt“ und in der Liste der Wohnungen, auch in der Suche der Liste, im
  Druck und in der CSV-Datei ([#1198](https://github.com/speedone/mietfuchs/issues/1198)).
- Leerstandsmiete je Wohnung: Unter „Wohnung bearbeiten“ tragen Sie freiwillig ein, was die Wohnung leer im Monat bringen
  könnte, auch mehrere Beträge mit „gültig ab“. Der Bericht „Leerstand und Mietausfall“ schätzt damit statt mit der letzten
  Miete, auch wenn es vorher keinen Mieter gab, und nennt je Zeile, womit er gerechnet hat. Ohne Eintrag bleibt alles wie
  bisher; Mietkonto, Abrechnung und Steuer ändern sich nie. Die CSV-Datei hat dafür am Ende die Spalte „Leerstandsmiete
  (EUR)“ ([#1199](https://github.com/speedone/mietfuchs/issues/1199)).
- Programmfenster: „Als PDF speichern …“ ohne Druckdialog gibt es jetzt auch für Mietkonto-Auszug, Stand des
  Mietverhältnisses, Zahlungserinnerungen, Schreiben zur Forderung und Ratenvereinbarung. Neben jeder Liste und jedem
  Bericht steht dafür „Als PDF …“. Im Browser geht das weiter über den Druckdialog
  ([#1150](https://github.com/speedone/mietfuchs/issues/1150)).
- Programmfenster: „Als PDF speichern …“ steht jetzt auch bei Steuerübersicht, Jahresplan, Ableseformular, monatlicher
  Verbrauchsinformation, CO₂-Angaben für den Messdienst, Ableseergebnis und E-Rechnung. Der Druck schlägt dabei überall
  einen passenden Dateinamen vor, auch im Browser ([#1195](https://github.com/speedone/mietfuchs/issues/1195)).
- Übergabe der Kaution an den Erwerber: Haben Sie das Objekt als verkauft oder übertragen archiviert, buchen Sie im Fenster
  „Kaution führen“ mit „Übergabe erfassen“, dass Sie die Kaution weitergegeben haben. Bis dahin trägt sie die Marke „noch
  dem Erwerber zu übergeben“ (bisher „dem Erwerber übergeben“). Danach steht sie nicht mehr unter „etwas zu tun“, und
  Übersicht, Bericht, Ausdruck und CSV-Datei nennen die Übergabe in einer eigenen Spalte statt einer Rückzahlung. Den
  Ausgang im Kontoauszug ordnen Sie mit „Kaution an den Erwerber übergeben“ zu. Haben Sie die Übergabe früher als
  Rückzahlung gebucht, stellen Sie sie mit „Bearbeiten“ um. Ihre Haftung bleibt, falls der Mieter die Kaution vom Erwerber
  nicht bekommt (§ 566a BGB); das sagt Mietfuchs dazu. Endete das Mietverhältnis vor dem Übergang, fragt Mietfuchs vorher
  nach, und „Was offen bleibt“ beim Archivieren nennt dafür jetzt beide Fälle: Ist der Mieter vor der Eintragung des
  Erwerbers im Grundbuch ausgezogen, rechnen Sie selbst mit ihm ab (BGH, Urteil vom 04.04.2007, VIII ZR 219/06); wohnte er
  da noch dort, tritt nach überwiegender Ansicht der Erwerber ein
  ([#1169](https://github.com/speedone/mietfuchs/issues/1169)).
- Bescheinigung nach § 35a EStG, nach Art getrennt: Neben dem Lohnanteil einer Kostenposition wählen Sie die „Art der
  Arbeitskosten“ (haushaltsnahe Dienstleistung, Handwerkerleistung oder sozialversicherungspflichtige Beschäftigung).
  Mietfuchs schlägt sie nach Kostenart und Beschreibung vor, wo das Schreiben des Bundesfinanzministeriums vom 09.11.2016
  (geändert am 01.09.2021) eindeutig ist, auch beim Auswerten von Belegen. Die Bescheinigung nennt je Art eine
  Zwischensumme, wie im Muster des Bundesfinanzministeriums; die Gesamtsumme und alle Beträge bleiben gleich. Ein Minijob
  beim Vermieter zählt als haushaltsnahe Dienstleistung. Positionen von früher stehen als „Art nicht angegeben“ da, bis Sie
  den Vorschlag übernehmen; abgeschlossene Abrechnungen bleiben, wie sie sind. Neu in den Dateien: im JSON-Export
  `labor35aKind` je Zeile und `total35aByKind` je Mieter, im CSV-Export als letzte die Spalte „Art nach § 35a“, jeweils nur,
  wenn eine Art angegeben ist, und in der CSV-Datei der Kostenliste als letzte die Spalte „Art der Arbeitskosten“
  ([#698](https://github.com/speedone/mietfuchs/issues/698)).
- Vermieter auf Berichten und Listen: Mit dem neuen Haken „Vermieter auf Berichten und Listen nennen“ in der Karte
  „Vermieter & Zahlung“ stehen Name und Anschrift im Kopf jedes Berichts und jeder Liste, die Sie drucken oder als PDF
  speichern, auch auf Steuerübersicht und Jahresplan. Handelt das Blatt von Objekten verschiedener Vermieter, nennt es alle
  Namen und die Anschrift nur, wenn sie für alle gleich ist; hat ein Objekt einen eigenen Vermieter ohne Anschrift, steht
  nur dessen Name da. Ohne den Haken bleibt alles wie bisher ([#1223](https://github.com/speedone/mietfuchs/issues/1223)).
- Müllmeldung als Kurzfassung: Mit dem Haken „Nur Monate mit Änderung zeigen“ stehen je Eingang nur der erste und der letzte
  Monat da und jeder, in dem sich an einer Einheit etwas geändert hat, dazwischen „unverändert bis …“. Das gilt auch für den
  Druck und in einer gespeicherten Ansicht. Ohne den Haken bleibt alles wie bisher, und die CSV-Datei enthält immer alle Monate
  ([#1251](https://github.com/speedone/mietfuchs/issues/1251)).
- Kautionen filtern: Im Bericht „Kautionen“ und im gleichnamigen Reiter des Mietkontos blenden Sie mit „noch bestehend“ alle
  aus, von denen nichts mehr oder noch nichts bei Ihnen liegt. Dazu gibt es Filter nach Status und Kautionsart, auch mehrere
  zugleich. Drucken, CSV-Datei und Summen zählen nur, was gezeigt ist ([#1252](https://github.com/speedone/mietfuchs/issues/1252)).
- Bericht „Mieteinnahmen“: Haben Sie den Stellplatz am Mietverhältnis als eigenen Posten eingetragen, steht unter dem
  Vereinbarten „davon Stellplatz“ mit dem Betrag, auch im Druck und als letzte Spalte der CSV-Datei. Die Summen ändern sich nicht
  ([#1253](https://github.com/speedone/mietfuchs/issues/1253)).

### Geändert

- CO₂-Preis für 2027: Das Umweltbundesamt hat ihn am 11.12.2026 veröffentlicht, 65,00 €/t für Lieferungen 2027 und
  80,63 €/t bei Rechnungen aus 2027 für Wärme aus Anlagen im EU-Emissionshandel. Beide Werte sind jetzt hinterlegt, Sie
  müssen sie nicht mehr selbst eintragen; ein eigener Eintrag für 2027 gilt nicht mehr. Mietfuchs prüft damit nur, ob die
  CO₂-Kosten Ihrer Rechnungen stimmen können, an den Beträgen Ihrer Abrechnungen ändert sich nichts
  ([#110](https://github.com/speedone/mietfuchs/issues/110)).
- Schnellerer erster Start über eine langsame Verbindung, etwa am Handy im WLAN oder unterwegs über VPN: Mietfuchs
  schickt das Programm jetzt komprimiert. Bei 2 Mbit/s erscheint die Oberfläche beim ersten Öffnen nach rund 5 statt
  16 Sekunden ([#1163](https://github.com/speedone/mietfuchs/issues/1163)).
- Zur Abrechnungsfrist steht nach dem Versand statt „Frist gewahrt“ jetzt „rechtzeitig versendet“ mit dem Hinweis, dass der
  Zugang beim Mieter zählt; den kennt Mietfuchs nicht ([#699](https://github.com/speedone/mietfuchs/issues/699)).
- Meldung, Schaden, Arbeit und Termin: „Wo“ nennt nur noch das Haus und die Wohnungen. Hat der gewählte Ort Ausstattung,
  steht darunter „Gerät (optional)“ mit genau diesen Geräten, bei einer Arbeit am Haus auch „Alle Rauchwarnmelder (6)“.
  Bisher standen sämtliche Geräte aller Wohnungen in einer langen Auswahl. Eingetragene Geräte bleiben erhalten
  ([#1222](https://github.com/speedone/mietfuchs/issues/1222)).
- Meldung und Schaden: „Arbeit anlegen“ heißt im Menü „Mehr“ jetzt wie im Fenster, bisher stand an der Meldung „Erledigte Arbeit
  eintragen“ ([#1224](https://github.com/speedone/mietfuchs/issues/1224)).
- Listen und Berichte drucken Sie jetzt mit engeren Zeilen, das spart bei längeren Listen Papier. Geht eine Tabelle über
  zwei Seiten, steht auf jeder mehr als nur eine einzelne Zeile
  ([#1148](https://github.com/speedone/mietfuchs/issues/1148)).

### Behoben

- Eigener Termin an einem Gerät: Kommt das Gerät in eine andere Wohnung, zieht der Termin mit. Bisher blieb er bei der alten
  Wohnung stehen und verschwand, wenn sie gelöscht wurde ([#1238](https://github.com/speedone/mietfuchs/issues/1238)).
- Kurz nach Mitternacht (im Winter bis 1 Uhr, im Sommer bis 2 Uhr) hielt Mietfuchs an vielen Stellen noch den Vortag für
  heute. Eine am neuen Tag erledigte Prüfung oder Arbeit wies es als „in der Zukunft“ ab, eine Rechnung mit Umsatzsteuer
  und „abgeschlossen am“ trugen das Datum des Vortags, und am 1. Januar galt die Abrechnungsfrist noch nicht als
  abgelaufen. Jetzt zählt überall die Ortszeit des Rechners. Die Beträge abgeschlossener Abrechnungen ändern sich nicht. Das
  Docker-Image rechnet dafür mit deutscher Zeit; eine andere stellen Sie mit der Umgebungsvariablen `TZ` ein
  ([#1231](https://github.com/speedone/mietfuchs/issues/1231)).
- Objekt archivieren: „Was offen bleibt“ nennt jetzt auch noch nicht versandte getrennte Heizkostenabrechnungen, und ein
  offener Posten sagt, aus welcher Abrechnung er stammt. Lässt sich die Liste nicht laden, steht dort eine Fehlermeldung
  statt „Nichts Offenes gefunden.“ ([#1230](https://github.com/speedone/mietfuchs/issues/1230)).
- „Stand des Mietverhältnisses“ und die Warnung beim Verrechnen der Kaution: Eine nicht gezahlte Vorauszahlung, die ganz
  oder zum Teil schon im Ergebnis einer Abrechnung steckt, zählt nicht mehr zusätzlich als offene Miete
  ([#1213](https://github.com/speedone/mietfuchs/issues/1213)).
- Mietkonto: Enthält eine versandte Abrechnung ein Mietverhältnis nicht, bleiben dessen offene Vorauszahlungen Rückstand, bis
  die Abrechnungsfrist abläuft. Bisher galten sie als in der Abrechnung enthalten und standen nirgends. Das betrifft ein erst
  danach angelegtes Mietverhältnis, eine Pauschale mit noch eingetragener Vorauszahlung, eine Zeit ohne Vermietung und eine
  Heizkostenabrechnung ohne Kosten ([#1215](https://github.com/speedone/mietfuchs/issues/1215)).
- Müllmeldung: Eine Garage oder ein Stellplatz mit 0 m² und ohne Bewohner steht nicht mehr als Wohnung im Bericht, auch
  wenn an der Einheit keine Art gewählt ist. Bisher hieß es dort „Personenzahl fehlt“ oder „frei“. Eine Einheit mit
  0 m², in der jemand wohnt oder gewohnt hat, bleibt in der Liste. Was ohne gewählte Art fehlt, nennt der Bericht unter
  der Tabelle, damit keine Wohnung unbemerkt wegfällt
  ([#1204](https://github.com/speedone/mietfuchs/issues/1204)).
- Belege auswerten: Der Hinweis zum verteilten Arbeitskostenanteil sagte, Fahrtkosten gehörten nicht dazu. Richtig ist:
  In Rechnung gestellte Maschinen- und Fahrtkosten zählen zu den Arbeitskosten nach § 35a EStG, Material nicht. Das Lexikon
  sagt jetzt auch, dass die 4.000 € für Dienstleistungen und sozialversicherungspflichtige Beschäftigungen zusammen gelten
  ([#698](https://github.com/speedone/mietfuchs/issues/698)).
- Seitenfenster: Beim Aufklappen oder Hinzufügen einer Zeile rollt nur noch der Inhalt, Titel und „Speichern“ bleiben stehen
  ([#1202](https://github.com/speedone/mietfuchs/issues/1202)).
- Programmfenster: Lädt die Seite neu, während „Als PDF speichern …“ schreibt, stand bisher die neu geladene Seite unter dem
  gewählten Namen in der Datei. Jetzt schreibt Mietfuchs dann nichts und sagt es
  ([#1235](https://github.com/speedone/mietfuchs/issues/1235)).
- Wird ein „Rückgängig“ erst fertig, nachdem Sie schon weitergearbeitet haben, bleibt die neuere Meldung stehen und ein offenes
  Feld behält den Fokus; bei den Runden der Mieterhöhung bleibt auch die gewählte Runde
  ([#1196](https://github.com/speedone/mietfuchs/issues/1196)).
- Die Personenzahl eines Mietverhältnisses widerspricht nicht mehr den Personen mit „gültig ab“. Wer Mietverhältnisse über
  die Schnittstelle nur mit diesen Einträgen anlegte, bekam daneben immer 1 Person gespeichert. Eine Garage mit 0 Personen
  stand dadurch bei „Rauchwarnmelder für alle Wohnungen“ zur Auswahl und bei der Mieterhöhung unter den Vergleichswohnungen,
  die mangels Fläche wegfallen. Schickt ein Aufruf nur die Personenzahl, obwohl es solche Einträge gibt, gelten weiter die
  Einträge. Ohne sie zeigt die Liste jetzt die Personenzahl statt „-“, und das Mietverhältnis lässt sich im Formular wieder
  speichern. Vorhandene Daten stimmen ohne Ihr Zutun; Abrechnungen ändern sich nicht
  ([#1206](https://github.com/speedone/mietfuchs/issues/1206)).
- Zinsen für einen Kredit, Erbbauzins, Kontoführung, Verwaltervergütung, Instandsetzung und Steuerberater erkennt Mietfuchs an
  der Beschreibung oder am Dateinamen eines Belegs jetzt als „Nicht umlagefähig“. Bisher schlug es dafür teils umlagefähige
  Kostenarten vor, etwa „Heizung und Warmwasser“ bei „Darlehenszinsen Heizung“
  ([#1207](https://github.com/speedone/mietfuchs/issues/1207)).
- Bei Tilgung, Kreditrate, Disagio, Anwalts-, Notar- und Maklerkosten oder einer Sanierung schlägt Mietfuchs keine Kostenart
  mehr vor, sondern fragt und sagt, worauf es ankommt: Von einer Kreditrate sind nur die Zinsen Werbungskosten. Ist der Betrag
  schon nur der Zinsanteil, bestätigen Sie das mit einem Klick. Nennt der Beleg daneben eine Leistung wie „Gartenpflege“ oder
  „Gebäudeversicherung“, bleibt es bei deren Kostenart. Schon erfasste Positionen ändern sich nicht; das Kostenformular und bei
  Tilgung und Raten auch die Seite Steuer weisen darauf hin
  ([#1207](https://github.com/speedone/mietfuchs/issues/1207)).
- Eine Stadtverwaltung als Absender macht aus Grundsteuer oder Abwasser keine Verwaltungskosten mehr, und Zinsen oder Kontoführung
  des Rücklagenkontos gelten nicht mehr als Zuführung zur Erhaltungsrücklage; Zinsen auf Kaution oder Tagesgeld schlägt
  Mietfuchs nicht als Kosten vor
  ([#1207](https://github.com/speedone/mietfuchs/issues/1207)).
- Anleitung, Seite Steuer und der Bericht zum Überschuss sagen jetzt dasselbe zu Schuldzinsen: Eine eigene Kostenart gibt es
  nicht; als „Nicht umlagefähig“ erfasst zählen sie zu den Werbungskosten, in der Gruppe „Verwaltung & Instandhaltung“. Bei
  verbilligter Vermietung kürzen Sie nur die Zinsen selbst, die nicht unter den Kosten stehen
  ([#1209](https://github.com/speedone/mietfuchs/issues/1209)).
- „Demnächst fällig“ nennt jetzt auch die Abrechnungsfrist der getrennten Heizkostenabrechnung, mit ihrer eigenen Heizperiode
  und den Mietern, denen sie noch fehlt; der Klick führt zu dieser Abrechnung. Sie steht auch in der Übersicht aller
  Objekte, in der Kalenderdatei und im Kalender-Abo
  ([#1233](https://github.com/speedone/mietfuchs/issues/1233)).
- Sind die kalten Betriebskosten pauschal und rechnen Sie nur die Heizung getrennt ab, erinnert Mietfuchs nicht mehr an
  eine Betriebskostenabrechnung, die niemand bekommt, auch nicht beim Archivieren und in der Aufstellung zur Kaution.
  Reicht eine Brennstoffrechnung in das Vorjahr hinein, etwa von Juli 2023 bis Juni 2024, steht dafür jetzt auch die Frist
  des Vorjahres da, selbst wenn dort sonst nichts erfasst ist: Ein Teil der Rechnung gehört in die Abrechnung 2023
  ([#1239](https://github.com/speedone/mietfuchs/issues/1239)).
- Bekommt für ein Jahr nur noch ein ausgezogener Mieter seine Heizkosten abgerechnet, nennen „Demnächst fällig“, der
  Kalender, das Archivieren und die Aufstellung zur Kaution jetzt auch diese Frist
  ([#1241](https://github.com/speedone/mietfuchs/issues/1241)).
- Nach dem Versand einer getrennten Heizkostenabrechnung nennen „Demnächst fällig“ und der Kalender jetzt auch ihre
  Einwendungsfrist, bei verschiedenen Versanddaten je Mieter; der Klick führt zu dieser Abrechnung. Bei Gewerbe, Stellplatz
  und Lager steht im Kalender „Einwendungen der Mieter … (Anhalt)“ statt „Einwendungsfrist …“, denn die Frist für Wohnraum
  gilt dort nicht
  ([#1234](https://github.com/speedone/mietfuchs/issues/1234)).
- Schreiben zur Forderung und Zahlungserinnerung dazu: Der Verwendungszweck nennt jetzt die Forderung, etwa „Schlüssel:
  Haustürschlüssel verloren vom 03.11.2026, EG links“ statt „Forderung, EG links“, im Text und im QR-Code gleich. Bei mehreren
  stehen die Arten mit Tag darin. Im Kontoauszug schlägt Mietfuchs eine Zahlung mit diesem Zweck für genau diese Forderung vor,
  auch bei Raten, und nicht als Miete, wenn der Grund „Miete November 2026“ heißt; nie mehr, als offen ist. Miete und Forderung
  in einer Überweisung teilt es auf, wenn der Betrag genau aufgeht. Nennt eine Zahlung die Forderung und ist sie nicht höher als
  das Offene, geht sie einer älteren vor, bei der nur der Betrag passt; ist die Forderung schon für eine andere Zahlung
  vorgeschlagen, steht das da
  ([#1220](https://github.com/speedone/mietfuchs/issues/1220)).
- „Merkmale verwalten“: Nach dem Schließen einer Meldung bleibt der Tastaturfokus im Fenster
  ([#1156](https://github.com/speedone/mietfuchs/issues/1156)).
- Ausstattung & Wartung, Reiter „Anstehend“: Erledigte eigene Termine stehen jetzt eingeklappt unter den offenen, etwa
  „Erledigt (3)“. „Drucken“ und „Als CSV“ geben nur die offenen aus und nennen, was fehlt; klappen Sie die erledigten auf,
  kommen sie mit. Suche und Filter finden sie weiterhin
  ([#1221](https://github.com/speedone/mietfuchs/issues/1221)).
- Stammdaten, Mietverhältnisse: „Bearbeiten“ und „Mehr“ standen ohne Abstand nebeneinander.

## [0.28.0] – 2026-12-23

### Hinzugefügt

- Seite „Berichte“ (eigener Eintrag in der Seitenleiste nach „Haus & Verträge“): ein Ort für alles, was Sie nur lesen,
  drucken oder als Datei speichern, nach Fragen geordnet („Was kostet mein Haus?“, „Wie ist belegt?“). „Ansehen“ öffnet
  den Bericht, „← Alle Berichte“ führt zurück, und die Suche findet ihn unter seinem Namen. Hierher umgezogen sind
  „Kosten je Wohnung“ (vorher ein Reiter der Kosten), „Ergebnis je Mieter“ (vorher zwei Fenster der Abrechnung, eines
  davon „Ergebnis aller Objekte“), „Belegung“ und „Müllmeldung“ (vorher Fenster der Stammdaten); die Knöpfe an den alten
  Stellen führen in den Bericht, und die Zahlen bleiben gleich, bis auf die Müllmeldung im Jahr eines Kaufs oder
  Verkaufs (siehe „Behoben“). Die Anlage V bleibt eine eigene Seite
  ([#1099](https://github.com/speedone/mietfuchs/issues/1099),
  [#1128](https://github.com/speedone/mietfuchs/issues/1128)).
  - Auswahl: Über jedem Bericht wählen Sie Objekte und Zeitraum, filtern und gruppieren. „Drucken“ und „Als CSV“ nehmen
    genau diese Auswahl mit; was ein Filter weglässt oder was sich nicht rechnen lässt, steht mit Grund da. Mit einem
    Haus unter zehn Einheiten bleibt es meist bei Jahr, Druck und CSV; „Art“ und „Nur freie“ in der Belegung stehen
    jetzt unter „Filter“. Die CSV-Dateien eines Objekts behalten ihre Spalten, bei mehreren kommt am Ende `Objekt` dazu;
    bei mehr als einem Objekt nennt auch der Dateiname von „Kosten je Wohnung“ das Objekt
    ([#1144](https://github.com/speedone/mietfuchs/issues/1144)).
  - Ansichten: „Ansicht speichern“ merkt sich eine Auswahl unter einem Namen, etwa „Offene Posten für die
    Steuerberatung“. Sie zeigt das Jahr der Seitenleiste oder immer dasselbe Jahr, steht oben auf der Seite und ist im
    Backup. Fehlt etwas, das sie braucht, etwa ein archiviertes Objekt, sagt sie es beim Öffnen
    ([#1147](https://github.com/speedone/mietfuchs/issues/1147)).
  - „Objektvergleich“, ab zwei Objekten: Kaltmiete und Betriebskosten je m², Leerstand, Instandhaltung und Überschuss
    nebeneinander, für ein Jahr ([#1146](https://github.com/speedone/mietfuchs/issues/1146)).
  - „Kosten im Überblick und zum Vorjahr“: je Kostenart mit Vorjahr und dem Anteil von Mietern und Vermieter
    ([#1145](https://github.com/speedone/mietfuchs/issues/1145)).
  - „Offene Posten“: was Mieter heute schulden, je Mieter mit Fälligkeit und Alter. Guthaben stehen getrennt und sind
    mit nichts verrechnet ([#1146](https://github.com/speedone/mietfuchs/issues/1146)).
  - „Mieteinnahmen“: vereinbarte, gezahlte und offene Miete je Monat oder Jahr. Es sind die Zahlen des Mietkontos, nicht
    die der Steuer ([#1146](https://github.com/speedone/mietfuchs/issues/1146)).
  - „Nachzahlungen und Guthaben je Jahr“: jedes Ergebnis der abgeschlossenen Abrechnungen, auch schon Beglichenes
    ([#1145](https://github.com/speedone/mietfuchs/issues/1145)).
  - „Kautionen“: vereinbart, eingegangen, Erträge, verrechnet und was bei Ihnen liegt. Haben Sie das Objekt verkauft
    oder übertragen und der Mieter bleibt, steht eine Kaution, die noch bei Ihnen liegt, unter „etwas zu tun“ mit „dem
    Erwerber übergeben“, auch im Reiter „Kautionen“ des Mietkontos (§ 566a BGB)
    ([#1145](https://github.com/speedone/mietfuchs/issues/1145)).
  - „Mieterhöhungen im Überblick“: frühester Zugang, Kappungsgrenze und höchster Mehrbetrag, ohne Vergleichsmiete
    ([#1145](https://github.com/speedone/mietfuchs/issues/1145)).
  - „Verbrauch je Wohnung“: Wasser, Wärme und Strom aus Ihren Ablesungen, mit dem Zeitraum davor und dem Teil jedes
    Mieters nach einem Wechsel. Fehlen Ablesungen, steht da, welche; hochgerechnet wird nichts
    ([#1147](https://github.com/speedone/mietfuchs/issues/1147)).
  - „Instandhaltung je Objekt“: die nicht umlagefähigen Kosten je Jahr und Wohnung, nach den Arbeiten aus „Ausstattung &
    Wartung“ aufgeschlüsselt, daneben die Werbungskosten der Steuer mit dem Grund jeder Abweichung und das Mittel der
    letzten fünf vollen Kalenderjahre je m², ohne Empfehlung für eine Rücklage
    ([#1110](https://github.com/speedone/mietfuchs/issues/1110)).
  - „Ergebnisse der Abrechnungen über die Jahre“: Nachzahlung oder Guthaben je Mieter und Zeitraum, mit Hinweis, wenn
    ein Mieter mehrmals in Folge mehr als eine monatliche Vorauszahlung nachzahlt (§ 560 Abs. 4 BGB)
    ([#1109](https://github.com/speedone/mietfuchs/issues/1109)).
  - „Leerstand und Mietausfall“: freie Tage je Einheit, die entgangene Kaltmiete als Schätzung und der Mietrückstand am
    Jahresende. Die Schätzung geht in keine Steuerzahl ein ([#1108](https://github.com/speedone/mietfuchs/issues/1108)).
  - „Miete im Verlauf“: Kaltmiete je Wohnung und je m² am 1. Januar jedes Jahres und heute, mit Tag und Art der letzten
    Änderung ([#1107](https://github.com/speedone/mietfuchs/issues/1107)).
  - „Betriebskosten je m² im Verlauf“: Kosten je Kostenart und je m² mit der Veränderung zum Zeitraum davor. Zeiträume,
    die Sie vor dieser Version abgeschlossen haben, zeigen die Beträge ohne €/m², denn ihre Fläche wurde nicht
    gespeichert ([#1101](https://github.com/speedone/mietfuchs/issues/1101)).
  - „Überschuss je Objekt über die Jahre“: Einnahmen, Werbungskosten und Überschuss nach Anlage V. Kaufpreis und
    Finanzierung fließen nicht ein, es ist keine Rendite ([#1100](https://github.com/speedone/mietfuchs/issues/1100)).
- Listen filtern und gruppieren, überall gleich: Über Wohnungen, Mietverhältnissen, Kosten, Zahlungen, Zählern und
  „Mieterhöhungen im Überblick“ steht eine Zeile mit „Suchen“, „Filter“ und „Gruppieren nach“ (etwa Objekt, Stand,
  Zimmerzahl, Kostenart, Monat; mit Anzahl und Summe je Gruppe). Gesetzte Filter stehen darunter als Marken und lassen sich
  einzeln abwählen. Neu sind Filter nach Zimmerzahl und Objekt, von … bis nach Wohnfläche, Kaltmiete je m² und Zimmern sowie
  bei den Mietverhältnissen nach Stand: Alle freien 2-Zimmer-Wohnungen über alle Objekte sind in wenigen Klicks da.
  Dieselbe Zeile haben jetzt auch Mietkonto je Mieter, „Sonstige Forderungen“, Nachzahlungen und Guthaben, Kautionen,
  erledigte Umsätze, Eingang, Unterlagen, Meldungen, „Erledigt & Schäden“, Ausstattung und Prüfungen
  ([#1139](https://github.com/speedone/mietfuchs/issues/1139)).
- Listen drucken und als CSV speichern: „Drucken“ und „Als CSV“ über denselben Listen nehmen genau das mit, was gerade zu
  sehen ist, gesucht, gefiltert, sortiert und gruppiert. Neu ist damit auch die Übersicht des Mietkontos über alle Mieter auf
  einem Blatt, mit Soll, gezahlt, Rückstand, Stand am Jahresende und dem, was aus Abrechnungen und sonstigen Forderungen offen
  ist; was nicht erfasst ist, steht als „nicht erfasst“ da, und was in keiner Zeile steckt, nennt das Blatt mit Betrag
  ([#1140](https://github.com/speedone/mietfuchs/issues/1140)).
- Runde der Mieterhöhung: Legen Sie Schreiben für mehrere Wohnungen auf einmal an, merkt sich Mietfuchs sie als Runde, etwa
  „Mieterhöhung Dezember 2026“. „Runden ansehen …“ unter „Mieterhöhungen im Überblick“ zeigt je Mieter die bisherige, verlangte und
  vereinbarte Miete, Zugang, Stand und Fristen, auch für inzwischen Ausgezogene, und darüber, wie viele zugestimmt haben, wie viele offen
  sind und welcher Mehrbetrag im Monat vereinbart ist, zum Drucken und als CSV-Datei. Sie können die Runde umbenennen, ältere und
  einzelne Schreiben zuordnen oder herausnehmen und sie auflösen, jeweils mit „Rückgängig“; ein Schreiben löscht das nie. Haben Sie schon
  mindestens zwei Schreiben, aber noch keine Runde, bilden Sie die erste an derselben Stelle mit „Schreiben zu einer Runde
  zusammenfassen …“. Den Überblick filtern und gruppieren Sie auch nach Runden, seine CSV-Datei nennt sie in der letzten Spalte `Runde`. Wer einzeln
  erhöht, für den ändert sich nichts ([#1154](https://github.com/speedone/mietfuchs/issues/1154)).
- Merkmale der Wohnung: Tragen Sie an einer Wohnung kurze Begriffe ein, etwa „Balkon“, „Badewanne“ oder „Einbauküche“, und finden
  Sie damit in der Liste „Wohnungen“ alle, die etwas Bestimmtes haben. Beim Tippen schlägt Mietfuchs die schon benutzten Begriffe
  vor, einen neuen legen Sie mit Enter oder Komma an. Unter „Filter“ (mit Merkmalen schon ab zwei Einheiten) müssen mehrere gewählte alle zutreffen, auch zusammen
  mit „Frei“, Zimmerzahl und Größe und über alle Objekte. Suche, Ausdruck und CSV-Datei (letzte Spalte `Merkmale`) kennen sie
  ebenfalls. „Merkmale verwalten …“ in der Karte „Wohnungen“ zeigt, wie oft jeder Begriff vorkommt, und benennt ihn an allen
  Wohnungen um, führt zwei zusammen oder löscht ihn, mit „Rückgängig“. Das Feld ist freiwillig und ändert weder Abrechnung noch
  Mieterhöhung ([#1156](https://github.com/speedone/mietfuchs/issues/1156)).
- Stand des Mietverhältnisses drucken: ein Blatt nur zu einem Mieter mit Mietkonto, Ergebnissen der Abrechnungen, offenen
  Forderungen samt Raten und Kaution zum heutigen Tag, etwa für den Mieter, Ihre Unterlagen oder eine Kanzlei. Beträge stehen
  getrennt und werden nicht verrechnet; Daten anderer Mieter und Ihre Notizen stehen nicht darauf. Sie finden es im
  Mietkonto beim Mieter, der Knopf heißt jetzt „Auszug, Stand oder Erinnerung drucken …“; für früher Ausgezogene
  steht „Stand drucken …“ bei ihren offenen Salden, bei Abrechnungen und Forderungen unter „Mehr“. Dort steht bei
  Forderungen jetzt auch „Löschen …“
  ([#1140](https://github.com/speedone/mietfuchs/issues/1140)).
- Forderungen gegen den Mieter: „Schreiben drucken …“ an jeder offenen Forderung im Mietkonto druckt ein Schreiben zur
  Forderung oder eine Zahlungserinnerung, für eine oder mehrere Forderungen desselben Mieters, mit Zahlungsziel,
  Bankverbindung und QR-Code, im Briefkopf und auf dem Briefpapier des Objekts. Forderungen wegen eines Schadens oder
  Schlüssels verjähren sechs Monate nach der Rückgabe der Wohnung (§ 548 BGB): Das Ende steht an der Forderung und ab
  90 Tagen vorher in „Demnächst fällig“ und im Kalender; den Tag der Rückgabe tragen Sie am Mietverhältnis unter
  „Wohnung zurückerhalten am“ ein, ohne ihn rechnet Mietfuchs ab dem Auszug
  ([#1071](https://github.com/speedone/mietfuchs/issues/1071)).
- „Forderung anlegen“ direkt aus einer Meldung, einem Schaden „durch den Mieter“ oder der Arbeit dazu: Das Formular im
  Mietkonto öffnet sich mit Mieter, Grund und Verknüpfung zum Schaden; als Betrag schlägt Mietfuchs die Summe der
  verknüpften Rechnungen vor, Gutschriften der Versicherung abgezogen. Gibt es die Forderung schon, führt der Knopf zu
  ihr; nach dem Anlegen öffnet „Schreiben drucken …“ gleich den Brief dazu. Legen Sie die Rechnung einer Reparatur in der
  Wohnung eines Mieters mit Klausel aus der Arbeit an, ist er bei der Kleinreparatur vorgewählt, und ein Hinweis steht da, wenn der gewählte Mieter nicht in der Wohnung wohnt oder am Tag der Reparatur
  nicht dort wohnte. „Drucken“ druckt auf „Ausstattung & Wartung“ die offenen Meldungen und die gefilterte Liste
  „Erledigt & Schäden“ ([#1125](https://github.com/speedone/mietfuchs/issues/1125)).
- Forderungen im Ordner des Mieters (Seite „Unterlagen“): Unter jedem Mietverhältnis steht die Gruppe „Forderungen“ mit
  jeder Forderung gegen den Mieter (Kleinreparatur, Schaden, Schlüssel, Sonstiges, Mietrückstand aus einem anderen
  Programm), mit Betrag, Grund, Stand (offen, beglichen, mit der Kaution verrechnet, abgelöst) und dem verknüpften
  Schaden, auch ohne Dokument. Nach dem Auszug steht sie mit dem Mieter unter den früheren Mietern; „Im Mietkonto öffnen“
  führt dorthin, wo Forderungen angelegt und bezahlt werden. Auch die Karte „Sonstige Forderungen“ im Mietkonto sagt
  jetzt, was mit der Kaution verrechnet ist. Ohne Forderung ändert sich nichts
  ([#1083](https://github.com/speedone/mietfuchs/issues/1083)).
- Ratenvereinbarung auch über eine sonstige Forderung: Schaden, Schlüssel, Kleinreparatur oder eine andere Forderung
  gegen den Mieter lässt sich wie eine Nachzahlung in Raten vereinbaren; „Zahlung erfassen“ an einer Rate bucht sie
  dazu, und das Schreiben zur Forderung fordert nur den überfälligen Betrag. Jede offene Rate, auch die einer
  Nachzahlung, steht ab 90 Tagen vor ihrem Tag in „Demnächst fällig“, bis sie bezahlt ist, und in Kalenderdatei und Abo
  an ihrem Tag, ohne Betrag und ohne Namen ([#1036](https://github.com/speedone/mietfuchs/issues/1036)).
- Kaution in drei Raten: Solange die vereinbarte Kaution nicht ganz eingegangen ist, zeigt das Fenster „Kaution führen“
  die drei gesetzlichen Raten (§ 551 Abs. 2 BGB) mit Fälligkeit, Eingegangenem und Stand; „Eingang erfassen“ belegt die
  Buchung vor. „Demnächst fällig“ nennt je Mieter, was überfällig ist, und die nächste Rate, der Kalender jede. Erreicht der überfällige Teil zwei
  Monatsmieten, nennt Mietfuchs § 569 Abs. 2a BGB. Ohne gebuchten Eingang stehen die Raten nur im ersten
  halben Jahr nach dem Einzug da, bei Sparbuch, Bürgschaft und Gewerbe nie
  ([#1036](https://github.com/speedone/mietfuchs/issues/1036)).
- Mieten in einem anderen Programm: Ziehen Sie die Mieten nicht in Mietfuchs ein, setzen Sie am Objekt unter
  „Mieteinzug“ ein Häkchen. Ab dem Monat nach der letzten erfassten Miete stehen sie dann nirgends mehr als offen da,
  und der Kontoauszug schlägt keine Miete mehr vor. Ein Rückstand von vorher bleibt. In der Abrechnung gelten die
  Vorauszahlungen dieser Monate laut Vertrag als gezahlt; hat ein Mieter weniger gezahlt, passen Sie den Betrag dort an.
  Steuerübersicht und Überschuss je Jahr sagen, dass diese Mieten fehlen: Rechnen Sie sie für die Steuer dazu. Einen
  Rückstand aus dem anderen Programm legen Sie als Forderung an; was der Mieter darauf zahlt, zeigt die Steuerübersicht
  in einer eigenen Zeile und nennt die Zeilen der Anlage V dafür. Mehr steht im Lexikon unter „Mieteinzug in einem
  anderen Programm“ ([#1119](https://github.com/speedone/mietfuchs/issues/1119)).
- Programmfenster (Windows, macOS): „Als PDF speichern …“ ohne Druckdialog auch für die getrennte Heizkostenabrechnung
  (alle Mieter in einen Ordner, je Mieter eine Datei), das Schreiben zur Mieterhöhung (nach „Gruppe bilden“ alle auf
  einmal, je Mieter eine Datei mit dem Briefpapier seines Objekts), die Aufstellung zum Auszug und das Schreiben zur
  Freigabe der Kaution. Vor dem Speichern gelten dieselben Rückfragen und Sperren wie vor dem Druck. Im Browser bleibt es
  beim Druckdialog ([#1017](https://github.com/speedone/mietfuchs/issues/1017)).

### Geändert

- Mieterhöhung: „Antwort eintragen“ im Cockpit und „Öffnen“ nach dem Anlegen mehrerer Schreiben springen im Fenster „Mieterhöhung“
  gleich zu dem Schreiben, um das es geht, statt zum leeren Formular darüber ([#1154](https://github.com/speedone/mietfuchs/issues/1154)).
- Mietkonto: Oben stehen jetzt, wer im Rückstand ist, und die Mietkonten je Mieter; „Nachzahlungen und Guthaben aus
  Abrechnungen“ folgt darunter. „Alle öffnen“ und „Alle schließen“ stehen direkt über den Karten, die Erklärung der Farben
  ist zugeklappt ([#1139](https://github.com/speedone/mietfuchs/issues/1139)).
- Ratenvereinbarung über eine Nachzahlung: Vereinbart wird immer der ganze offene Rest; einen sofort gezahlten Teil legen
  Sie als erste Rate an. Bleibt bei einer älteren Vereinbarung ein Teil außerhalb der Raten offen, fordert die
  Zahlungserinnerung ihn jetzt mit ein. Fällt eine Rate auf Samstag, Sonntag oder einen Feiertag, gilt sie erst nach dem
  nächsten Werktag als überfällig (§ 193 BGB) ([#1036](https://github.com/speedone/mietfuchs/issues/1036)).
- Schneller bei vielen Objekten: Nach dem Speichern einer Ablesung oder Zahlung liest Mietfuchs nur die geänderten
  Einträge neu statt aller. Die Seiten eines Objekts und die Zahl am Eingang laden nur noch die Belege, die sie
  brauchen, statt der ganzen Belegliste aller Objekte (bei 50 Objekten rund 17 MB weniger je Seitenwechsel).
  Die Steuer aller Objekte und die Übersicht „Alle Objekte“ im Cockpit rechnen nach einem Speichern nur noch das
  geänderte Objekt neu (bei 50 Objekten Steuer 0,3 statt 2 Sekunden, Übersicht 3,4 statt 8,7 Sekunden)
  ([#1079](https://github.com/speedone/mietfuchs/issues/1079)).
- Schneller beim ersten Öffnen nach dem Start: Abgeschlossene Abrechnungen liest Mietfuchs erst, wenn sie gebraucht
  werden, und nur den Teil, der gebraucht wird. Bei 50 Objekten öffnen offene Posten, Steuer aller Objekte, Abrechnung
  und Ergebnisse aller Objekte jeweils in unter 2 Sekunden statt bis zu 9 Sekunden
  ([#1084](https://github.com/speedone/mietfuchs/issues/1084)).
- Listen: Eine bloße Zahl in der Suche findet Beträge, Nummern und Namen, aber nicht mehr jedes Datum, in dem sie vorkommt.
  Nach einem Tag suchen Sie mit Punkt („12.04“), nach einem Jahr wie bisher („2025“)
  ([#1139](https://github.com/speedone/mietfuchs/issues/1139)).

### Behoben

- Steuer, verbilligte Vermietung: Seit Version 0.13.0 zog Mietfuchs im Jahr eines Kaufs oder Verkaufs zu viele
  Werbungskosten ab, wenn das Mietverhältnis erst ab dem Kauf oder nur bis zum Verkauf erfasst ist, denn die übrige Zeit
  zählte wie Leerstand. Jetzt zählt nur die Zeit Ihres Besitzes; Kosten, die Sie erst nach dem Jahr des Verkaufs zahlen,
  folgen der Quote des letzten Jahres im Besitz. Betroffen sind Sie, wenn Sie ein Objekt im Lauf eines Jahres gekauft
  oder verkauft haben, das Mietverhältnis so erfasst ist und die Wohnung unter der Hälfte der ortsüblichen Miete
  vermietet war. Mietfuchs rechnet nur richtig, wenn es den Tag kennt: Tragen Sie beim Kauf am Objekt „Eigentumsübergang
  am“ ein, und archivieren Sie ein verkauftes oder übertragenes Objekt mit dem Tag des Übergangs. Rechnen Sie dann das
  Jahr des Kaufs oder Verkaufs und spätere Jahre mit Kosten auf der Seite Steuer nach, und klären Sie mit Ihrem Steuerberater, ob eine abgegebene Erklärung zu berichtigen ist
  ([#1167](https://github.com/speedone/mietfuchs/issues/1167)).
- Mieterhöhung, Klagefrist: Hatte der Mieter abgelehnt oder nur teilweise zugestimmt und Sie das eingetragen, verschwand
  das Verlangen seit Version 0.19.0 aus „Demnächst fällig“ und aus dem Kalender, obwohl die Frist für eine Klage auf
  Zustimmung gerade dann läuft (§ 558b Abs. 2 BGB). Jetzt bleibt sie bis zu ihrem Ende zur Information stehen, mit dem
  eingetragenen Stand und dem Tag, ab dem eine Klage möglich ist. Wollen Sie nicht klagen, ist nichts zu tun. Haben Sie
  vor dem Update eine Ablehnung oder teilweise Zustimmung eingetragen, sehen Sie im Cockpit nach, ob noch eine Frist
  läuft ([#1178](https://github.com/speedone/mietfuchs/issues/1178)).
- Müllmeldung: Monate vor dem Eigentumsübergang und nach dem Archivieren zählen nicht mehr; seit Version 0.24.0 standen
  sie als „frei“ oder mit den Bewohnern da. Haben Sie ein Objekt im Lauf eines gemeldeten Jahres gekauft oder verkauft,
  tragen Sie den Tag wie bei der Steuer ein, falls er fehlt, und prüfen Sie dann die Meldung ([#1144](https://github.com/speedone/mietfuchs/issues/1144)).
- Archivieren: Die Rückfrage nennt einen Mietrückstand jetzt auch, wenn er ganz in Raten vereinbart ist
  ([#1184](https://github.com/speedone/mietfuchs/issues/1184)).
- Wohnung in ein anderes Objekt verschieben: Führt das neue Objekt die Mieten erst ab einem späteren Monat, galt eine
  Ratenvereinbarung über frühere Monate danach als bezahlt. Jetzt fragt Mietfuchs vorher nach und nennt den Betrag, und als
  gezahlt zählt nur, was gezahlt ist ([#1188](https://github.com/speedone/mietfuchs/issues/1188)).
- Archivieren: War ein Objekt als verkauft oder übertragen archiviert, standen die Mieten nach dem Übergang im Mietkonto,
  im Cockpit und in der Zahlungserinnerung weiter als offen, solange das Mietverhältnis lief. Jetzt endet das Mietkonto mit
  dem Übergang; das Fenster „Archivieren …“ nennt den letzten Monat, und einen Auszug tragen Sie dafür nicht mehr ein.
  Rückstände von davor bleiben offen, und Miete, die danach noch bei Ihnen eingeht, erfassen Sie wie bisher. Auch schon
  archivierte Objekte stehen damit richtig da. Die Abrechnung des laufenden Zeitraums sagt, dass Vorauszahlungen nach dem
  Übergang in der Regel an den Erwerber gehen und mitzählen. Nennt eine Ratenvereinbarung Mieten nach dem Übergang, zählt
  dieser Teil weder als gezahlt noch als offen, und das Fenster „Ratenvereinbarung“ sagt, was zu tun ist. Bei „selbst
  genutzt“ und „sonstiges“ ändert sich nichts ([#1161](https://github.com/speedone/mietfuchs/issues/1161),
  [#1185](https://github.com/speedone/mietfuchs/issues/1185)).
- Vergleich mit dem Vorjahr nach einer Umstellung des Abrechnungszeitraums: Ein halbes Jahr neben einem ganzen ergab in „Überblick &
  Vorjahr“ der Kosten, im Cockpit und an Belegen im Eingang eine auffällige Abweichung wie „-50 %“, obwohl sich nichts geändert hatte.
  Mietfuchs vergleicht jetzt nur Zeiträume, die gleich lang sind und im selben Monat beginnen, und nennt in den Kosten und im Cockpit
  sonst den Grund. Ebenso schlägt die Schätzung der Heizkosten keinen Verbrauch einer vorigen Heizperiode mehr vor, die in einer
  anderen Jahreszeit lag ([#1173](https://github.com/speedone/mietfuchs/issues/1173)).
  - Haben Sie nur die Heizperiode der Heizanlage umgestellt, auch bei einem Tausch der Anlage, gilt das für die Heizkosten: Bei ihnen
    und in der Summe steht dann keine Veränderung, mit Grund, auch in den Berichten; die übrigen Kostenarten vergleichen wie bisher.
    Ist eine gespeicherte Schätzung der Verbrauch einer solchen vorigen Heizperiode, bittet ein Hinweis, sie zu prüfen, und die
    Abrechnung nennt den Zeitraum nicht mehr „vergleichbar“; gerechnet wird unverändert
    ([#1174](https://github.com/speedone/mietfuchs/issues/1174)).
- Eine Seite, die sich nicht anzeigen lässt, hinterlässt keinen leeren weißen Bildschirm mehr: Die Seitenleiste bleibt
  bedienbar, und es steht da, was zu tun ist, mit einer Fehlermeldung zum Kopieren; verschickt wird nichts. Nach einem
  Update bei offener Seite steht „Laden Sie die Seite neu“ da statt „nicht erreichbar“. Mietfuchs startet auch, wenn der
  Browser das Speichern von Websitedaten sperrt, und meldet sich nach zehn Sekunden, wenn es nicht starten kann, etwa in
  einem zu alten Browser. Die Übersetzungsfunktion des Browsers ist für Mietfuchs abgeschaltet, weil sie angezeigte
  Beträge veralten lassen konnte ([#1134](https://github.com/speedone/mietfuchs/issues/1134)).
- „Kopieren“ in einem Fenster kopiert jetzt auch ohne https; bisher meldete es dort Erfolg, ohne etwas zu kopieren
  ([#1134](https://github.com/speedone/mietfuchs/issues/1134)).
- Mietkonto: Nach dem Abschluss einer Abrechnung ragten die Monate mit „über die Abrechnung“ am Rechner rechts aus der Karte
  ([#1139](https://github.com/speedone/mietfuchs/issues/1139)).
- Die Auswahl „Wo“ und die Listen zu Ausstattung und Schäden schrieben „Wohnung Wohnung 5“, wenn die Wohnung schon so heißt
  ([#1139](https://github.com/speedone/mietfuchs/issues/1139)).
- Briefe: Auf der letzten Seite steht nicht mehr allein der Name des Unterzeichners. Gruß und Unterschrift wechseln
  zusammen auf die nächste Seite, im Anschreiben der Abrechnung, bei Kaution, Mieterhöhung, Ratenvereinbarung und
  Zahlungserinnerung ([#1017](https://github.com/speedone/mietfuchs/issues/1017)).
- Programmfenster, „Als PDF speichern …“ der Abrechnungen: Wer die Seite genau während des Schreibens einer Datei verließ,
  konnte darin den Inhalt der nächsten Seite statt der Abrechnung bekommen, und die Datei galt als gespeichert. Jetzt kommt
  nur noch die Abrechnung selbst in die Datei; wird sie unterbrochen, meldet Mietfuchs einen Fehler
  ([#1017](https://github.com/speedone/mietfuchs/issues/1017)).
- Programmfenster: In den Angaben der als PDF gespeicherten Abrechnungen steht je Datei ihr Name als Titel statt des
  Seitentitels ([#1017](https://github.com/speedone/mietfuchs/issues/1017)).
- Globale Suche: Jedes Objekt stand dreimal und jede Wohnung zweimal unter den Treffern, und die Zahl der Treffer war
  entsprechend zu hoch. Jetzt steht jedes genau einmal da
  ([#1120](https://github.com/speedone/mietfuchs/issues/1120)).
- Umzug ins Programmfenster: Zog der Datenordner um, während Mietfuchs im Hintergrund aufräumte, konnte im alten Ordner
  noch eine Datei aus dem Papierkorb entfernt oder eine neue Vorversion der Datenbank abgelegt werden. Jetzt ruht dort
  alles, sobald der Umzug vermerkt ist ([#1123](https://github.com/speedone/mietfuchs/issues/1123)).
- Belegung der Einheiten und Spalte „Stand“ der Wohnungen in den Stammdaten: Ein Zimmer ohne eigenes Mietverhältnis
  stand als „frei“ da, obwohl seine Wohnung als Ganze
  vermietet oder selbst genutzt ist. Es heißt jetzt „mit der Wohnung vermietet“ bzw. „mit der Wohnung selbst genutzt“
  und erscheint nicht mehr unter „Nur freie“ ([#1108](https://github.com/speedone/mietfuchs/issues/1108)).

## [0.27.0] – 2026-12-21

### Hinzugefügt

- Kontoauszug: Fragt die Vorschau beim Einlesen auf einem Konto für Mieteingänge nach einem Eingang von unbekannter
  IBAN und nennt dessen Verwendungszweck die Mieternummer genau eines Mietverhältnisses (über alle Objekte), ist die
  Antwort mit diesem Mietverhältnis vorbelegt und die Nummer als Grund genannt; Sie bestätigen mit „Einlesen“. Nummern
  aus ein oder zwei Zeichen, ohne Ziffer oder wie eine Jahreszahl zählen nur direkt hinter „Mieternummer“ oder
  „Mieter-Nr.“; in einer IBAN, einem Datum oder einem Betrag zählt keine. Steht dieselbe Nummer an mehreren laufenden
  Mietverhältnissen, schlägt die Nummer nichts vor ([#1085](https://github.com/speedone/mietfuchs/issues/1085)).
- Mieterhöhung für mehrere Wohnungen: In „Mieterhöhungen im Überblick“ wählen Sie Mietverhältnisse aus und bilden mit
  „Gruppe bilden“ eine Gruppe. Die drei Vergleichswohnungen und die Bestätigungen tragen Sie einmal ein, je Wohnung nur
  ihre Merkmale, ihre Ausstattung und den Empfänger. Vor dem Anlegen steht je Wohnung der mögliche Mehrbetrag, „Nicht möglich“ mit Grund
  oder „Unter … Mehrbetrag“; angelegt werden alle Schreiben in einem Schritt oder keines. Jedes bleibt ein eigenes
  Verlangen mit eigener Rechnung, wie aus dem Fenster „Mieterhöhung“. Eine Wohnung der Gruppe dient den anderen als
  Vergleichswohnung, genannt mit ihrer laufenden Miete; nur ihr eigenes Schreiben legen Sie dann einzeln mit anderen
  Vergleichswohnungen an. Eine Staffelmiete kommt in die Gruppe, sobald ihre letzte Stufe vorbei ist
  ([#1044](https://github.com/speedone/mietfuchs/issues/1044)).
- Mieterhöhung für mehrere Wohnungen: Nach dem Anlegen drucken Sie alle Schreiben der Gruppe auf einmal, als ein
  Dokument mit jedem Schreiben ab einer neuen Seite, oder speichern es im Druckdialog als PDF. Jedes Schreiben trägt Logo
  und Briefpapier seines Objekts; haben die Objekte verschiedenes Briefpapier, drucken alle ohne, mit Logo, und die Liste
  sagt es vorher, ebenso, wenn sich Logo oder Briefpapier eines Objekts nicht laden lässt. Je Wohnung lässt sich in
  ihrer Zeile eine Miete unter dem Höchstbetrag verlangen („Verlangte Miete“), geprüft wie im Fenster „Mieterhöhung“;
  leer bleibt es beim Höchstbetrag ([#1075](https://github.com/speedone/mietfuchs/issues/1075)).
- Mieterhöhung: „Mieterhöhungen im Überblick“ im Reiter „Mietverhältnisse“ der Stammdaten zeigt je laufendem
  Mietverhältnis Kaltmiete und je m², seit wann die Fristen laufen, den frühesten Zugang und das Wirksamwerden, die
  Kappungsgrenze mit dem Spielraum und den möglichen Mehrbetrag, für ein Objekt oder alle. Gerechnet wird wie im Fenster
  „Mieterhöhung“; Erhöhungen wegen Modernisierung zählen für die Fristen nicht und kommen innerhalb von drei Jahren zur
  Kappungsgrenze hinzu. Sortierung, Suche, Filter „Jetzt möglich“ und Größe, eine freiwillige Vergleichsmiete je m² für
  die Übersicht und ein gemerkter Mindestbetrag „Nur ab … € Mehrbetrag im Monat“. Aus jeder Zeile geht es in das Fenster
  „Mieterhöhung“ und zurück ([#1067](https://github.com/speedone/mietfuchs/issues/1067)).
- Mieterhöhung: Das Schreiben kann die Ausstattung der Wohnung aufzählen. Im Fenster „Mieterhöhung“ haken Sie unter
  „Ausstattung der Wohnung“ an, was aus „Ausstattung & Wartung“ genannt werden soll, getrennt nach Ausstattung und
  Geräten und Anlagen; ohne Betrag als Aufzählung, mit „Zu- oder Abschlag“ als Merkmal. Geräte wie Rauchwarnmelder
  stehen nur zur Übersicht darin, was der Mieter selbst eingebaut hat, als außer Betracht. Neu ist die Art
  „Energieausweis“ am Haus mit Art des Ausweises, Endenergie, Effizienzklasse und Energieträger; der Vorschlag für
  Vergleichswohnungen aus dem eigenen Bestand nennt den Ausweis ihres Hauses. Ohne Auswahl bleibt das Schreiben wie
  bisher; angelegte Schreiben ändern sich nicht ([#1052](https://github.com/speedone/mietfuchs/issues/1052)).
- Suche über alle Objekte: „Suchen …“ oben in der Seitenleiste, Strg+K (am Mac ⌘K) oder „/“ öffnet ein Suchfenster für
  Mietverhältnisse, Wohnungen, Objekte, Kostenpositionen, Zahlungen, Zähler, Belege, Meldungen (Schäden), Ausstattung und
  Dokumente aller Objekte, dazu Seiten, Einstellungen, Anleitungen und Begriffe. Gefunden wird auch ohne Umlaute („mueller“ findet
  „Müller“) und nach Beträgen und Daten („412“, „800 €“). Die Treffer stehen in Gruppen mit Objekt und Betrag; Enter
  öffnet den Treffer an seiner Stelle und wechselt dafür bei Bedarf Objekt und Zeitraum. „Nur …“ sucht im gewählten
  Objekt ([#1060](https://github.com/speedone/mietfuchs/issues/1060)).
- Kosten: mehrere Positionen auswählen und gemeinsam bearbeiten. Ein Kästchen je Zeile und „Alle auswählen“ (nur, was
  Suche und Filter zeigen); die Leiste setzt für alle den Umlageschlüssel „nach Wohnfläche“, „nach Personenzahl“ oder
  „nach Wohneinheiten“, bei einem Zeitraum über zwei Kalenderjahre das Jahr der Zahlung, oder löscht sie nach einer
  Rückfrage. Positionen, für die eine Änderung nicht gilt, bleiben mit Grund außen vor. Gespeichert wird ganz oder gar
  nicht, als ein Eintrag im Verlauf; eine Position einer abgeschlossenen Abrechnung lehnt die Aktion ab
  ([#1012](https://github.com/speedone/mietfuchs/issues/1012)).
- Mietkonto: Der Anteil eines Mieters an einer Kleinreparatur steht als Forderung unter „Sonstige Forderungen“, mit
  Zahlungen und offenem Rest. Zahlungen darauf erfassen Sie mit der neuen Art „Forderung (Kleinreparatur, Schaden …)“
  und wählen bei „Für Forderung“ die Reparatur; im Kontoauszug gibt es die Art ebenso, und ein Eingang in Höhe genau einer
  offenen Forderung ist gelb vorgeschlagen. Eine solche Zahlung zählt nicht als Miete und nicht als Vorauszahlung; in der
  Steuer zählt sie wie bisher als Erstattung im Jahr der Zahlung. Der bisher an der Reparatur eingetragene Tag und Betrag
  der Zahlung wird beim Update zu einer solchen Zahlung; die Felder „Vom Mieter bezahlt am“ und „Gezahlter Betrag“
  entfallen. Sinkt der Anteil an einer schon bezahlten Reparatur, weil eine früher erledigte desselben Jahres nachträglich
  dazukommt, steht der Rest als „zu viel gezahlt, zu erstatten“ da, mit „Erstattung anlegen“; die Aufstellung zum Auszug
  der Kaution nennt ihn als Ihre Schuld gegenüber dem Mieter und rechnet ihn gegen offene Forderungen, und der Ordner des
  Mieters wird erst nach der Erstattung zum Löschen angeboten. Im Kontoauszug ordnen Sie die Überweisung der Erstattung
  mit der Art „Forderung: Erstattung des zu viel Gezahlten“ zu, auch als Teil einer Überweisung zusammen mit der
  Kaution; ein Ausgang in genau dieser Höhe ist gelb so vorgeschlagen, und ist die Erstattung schon im Mietkonto
  erfasst, schlägt Mietfuchs vor, den Ausgang mit ihr zu verknüpfen. Bei „Für Forderung“ stehen für einen Eingang nur
  offene Forderungen, für einen Ausgang nur zu viel gezahlte ([#1035](https://github.com/speedone/mietfuchs/issues/1035)).
- Mietkonto: Forderungen gegen den Mieter für einen Schaden, einen verlorenen Schlüssel oder Sonstiges legen Sie mit
  „+ Forderung anlegen“ an, mit Betrag, Grund und wahlweise dem Schaden aus den Meldungen; sie stehen unter „Sonstige
  Forderungen“ und werden bezahlt wie die Kleinreparatur. Die Karte steht auch, wenn Sie keine Mieten erfassen. Wer die
  Miete in einem anderen Programm führt, trägt einen Rückstand als „Mietrückstand aus einem anderen Programm“ ein; sobald
  das Mietkonto Mieten führt, kommt der Rückstand von dort und die Forderung zählt nicht mehr. Beim Verrechnen der Kaution
  mit Schaden oder Sonstigem wählen Sie wahlweise die Forderung; die Aufstellung zum Auszug nennt offene Forderungen und
  was über die Kaution hinaus offen bleibt. In der Steuer zählen Zahlungen darauf als Erstattung im Jahr der Zahlung,
  außer Sie markieren die Forderung als nicht steuerbar; eine einbehaltene Kaution zählt immer. Eine Verrechnung mit der Nachzahlung lässt sich auch auf Schaden mit
  Forderung umstellen ([#900](https://github.com/speedone/mietfuchs/issues/900)).
- Meldungen: Anliegen der Mieter, etwa ein verstopfter Abfluss oder ein Nachschlüssel, legen Sie auf der Seite
  „Ausstattung & Wartung“ mit „+ Meldung anlegen“ an. Offene Meldungen stehen im Reiter „Anstehend“ in einer eigenen
  Karte, die älteste zuerst, und im Cockpit unter „Demnächst fällig“. Erledigt wird eine Meldung mit einer Arbeit und
  „Meldung damit erledigt“ (Tag der Arbeit) oder bei Kleinigkeiten direkt mit „Heute erledigt“; ein abgelehnter Wunsch bekommt
  den Stand „abgelehnt oder zurückgezogen“. In den Unterlagen steht die Meldung unter „Meldungen“ bei Wohnung und Mieter.
  Wird für eine Meldung ein Gerät ersetzt, führt „Gerät erneuern“ im Fenster der Arbeit zum neuen Gerät. Wer keine
  Meldungen erfasst, sieht alles wie bisher ([#893](https://github.com/speedone/mietfuchs/issues/893)).
- Mieterhöhung mit Vergleichswohnungen: Je Wohnung lässt sich freiwillig die Ausstattung eintragen, aus Ihrem Bestand
  vorgeschlagen aus „Ausstattung & Wartung“; das Schreiben nennt sie in einem Absatz nach der Tabelle. Pflicht ist sie
  nicht (BGH VIII ZR 72/02, VIII ZR 236/18). Auf Wunsch schlüsselt das Schreiben den Monatsbetrag ohne und mit Erhöhung
  auf (Kaltmiete, Stellplatz, Vorauszahlungen, abzüglich einer Vergütung als Hauswart), mit dem Satz, dass es
  Vorauszahlungen und Vertrag nicht ändert. Die Vorauszahlungen darin sind die Ihrer Staffeln im Monat der Erhöhung; eine
  angekündigte Anpassung, die noch nicht in der Staffel steht, nennt ein Satz über der Tabelle. Ändert eine Staffel
  sich vor der Erhöhung, nennt das Schreiben den Monat, für den der Betrag gilt, statt „bleibt unverändert“. Das Fenster sagt, wenn die Wohnung in einem offenen Verlangen als
  Vergleichswohnung dient, und dass ein angelegter Entwurf spätere Änderungen nicht übernimmt. Angelegte Schreiben
  drucken unverändert ([#1041](https://github.com/speedone/mietfuchs/issues/1041)).
- Heizung: Ein Hinweis fragt, ob der Gaszähler in m³ zählt, wenn er in kWh angelegt ist, seine Stände über eine
  Gasrechnung aber nur etwa ein Zehntel ihrer kWh ergeben (und umgekehrt). Der Hinweis führt zum Zähler und ändert
  keinen Betrag. Ein neuer Gaszähler der Heizanlage bekommt die Einheit m³ vorbelegt
  ([#1022](https://github.com/speedone/mietfuchs/issues/1022)).
- Anschreiben: Termine in der Vorlage, für alle Objekte oder je Objekt. Wie viele Tage nach dem Brief ein Guthaben
  erstattet und eine Nachzahlung per Lastschrift eingezogen wird (mindestens 14 Tage) und ab welchem Monat nach dem
  Brief die neue Vorauszahlung gilt; die Wahl beim Mieter geht vor. Neue Platzhalter `{Zahlungstag}` und
  `{Erstattungstag}` setzen statt der Frist in Tagen ein Datum ein. Ohne Angabe bleibt alles wie bisher
  ([#1038](https://github.com/speedone/mietfuchs/issues/1038)).
- Anschreiben: Liegt der Monat der neuen Vorauszahlung so weit hinter dem Ende des folgenden Abrechnungszeitraums, dass
  die nächste Abrechnung vorher eine eigene Anpassung ab einem früheren Monat ankündigen kann, weisen das Fenster
  „Anschreiben“ und „In die Staffel übernehmen“ darauf hin ([#1050](https://github.com/speedone/mietfuchs/issues/1050)).
- Rechnung zur Abrechnung: Nennt der Text der Nachzahlung im Anschreiben `{Zahlungstag}`, nennt auch die Rechnung bzw.
  E-Rechnung dieses Zahlungsziel (zahlbar bis zu dem Tag, den das Anschreiben nennt, so viele Tage nach seinem Datum)
  statt „innerhalb von 30 Tagen nach Zugang“. Ohne den Platzhalter bleibt die Rechnung wortgleich
  ([#1049](https://github.com/speedone/mietfuchs/issues/1049)).
- Stammdaten: Wohnungen und Mietverhältnisse lassen sich über die Spaltenköpfe sortieren (aufsteigend, absteigend,
  zurück zur gewohnten Reihenfolge), leere Werte stehen immer unten. Die Wohnungen zeigen dazu Mieter, Kaltmiete heute,
  Kaltmiete je m² und den Stand. Ab zehn Einträgen kommen eine Suche (auch ohne Umlaute, auch nach Beträgen) und Filter
  nach Stand, Größe und Art dazu; ab zwei Objekten zeigt „Alle Objekte“ die Wohnungen aller Objekte in einer Tabelle,
  „Bearbeiten“ wechselt dann zum Objekt der Wohnung. So lassen sich etwa Wohnungen einer Größe nach Kaltmiete je m²
  vergleichen. Sortierung und Filter merkt sich der Browser je Seite
  ([#1051](https://github.com/speedone/mietfuchs/issues/1051)).
- Kosten, Zahlungseingänge und Zähler: ebenso über die Spaltenköpfe sortierbar, ab zehn Einträgen mit Suche und Filtern
  (Kosten: umlagefähig oder nicht, mit oder ohne Beleg; Zahlungen: Art; Zähler: Sparte). Die Kosten stehen ohne
  Sortierung weiter je Beleg zusammen; eingegrenzt nennt die Liste zusätzlich die Summe der gezeigten Positionen, die
  Summe aller bleibt darunter. Der Verbrauch der Zähler sortiert innerhalb der Sparte. Eine Zahlung mit ungespeicherter
  Änderung bleibt bei jeder Suche zu sehen ([#1051](https://github.com/speedone/mietfuchs/issues/1051)).
- Unterlagen und Eingang: Die Listen der Unterlagen (Inhalt eines Ordners, „Nach Jahr“, „Nach Art“ und die Treffer der
  Suche, jetzt als Tabelle) sortieren über die Spaltenköpfe statt über das Feld „Sortieren“ und filtern ab zehn
  Einträgen nach Art; gesucht wird weiter oben links über alle Ordner. Im Eingang lassen sich die Belege unter „Ohne
  Position“ ab zehn Stück durchsuchen, sortieren („Sortieren nach“) und nach Dateiart filtern; „Alle auswählen“ und die
  Aktionen gelten dann den gezeigten Belegen. Die Suchen von Unterlagen und „Nach Kostenart“ finden wie die Tabellen auch
  „mueller“ für „Müller“, „strasse“ für „Straße“ und Wörter in beliebiger Reihenfolge. Sortierung und Filter merkt sich
  der Browser je Liste ([#1051](https://github.com/speedone/mietfuchs/issues/1051)).
- Mieternummer auf Brief, Aufstellung und in den Exporten
  ([#1011](https://github.com/speedone/mietfuchs/issues/1011)): Im Fenster „Drucken“ setzt „Mieternummer“ die Nummer des
  Mietverhältnisses in den Informationsblock des Anschreibens und in den Kopf der Aufstellung (Vorgabe: aus). Neuer
  Platzhalter `{Mieternummer}`, etwa für den Verwendungszweck. Der JSON-Export der Abrechnung trägt je Mieter
  `tenantNumber`, die CSV-Exporte der Abrechnung und „Ergebnis je Mieter“ eine letzte Spalte `Mieternummer`, beides nur,
  wenn ein Mieter eine Nummer hat; ohne Nummer bleiben die Dateien wie bisher. Nach dem Abschluss gilt die Nummer des
  eingefrorenen Anschreibens.
- Ratenvereinbarung: An jeder fälligen, noch nicht gedeckten Rate steht „Zahlung erfassen“. Der Knopf öffnet im
  Mietkonto das gewohnte Formular „Zahlung anlegen“, vorbelegt mit dem offenen Betrag der Rate, dem heutigen Tag und der
  Zuordnung, die die Vereinbarung erkennt: bei einer Nachzahlung die Art „Abrechnung“ mit der Abrechnung, bei einem
  Mietrückstand die Zahlung, die Mietfuchs mit der Tilgung nachgerechnet hat, sodass sie ganz auf die Vereinbarung geht;
  braucht die Rate mehrere Zahlungen (etwa über zwei Monate), nennt das Formular jede weitere mit Monat und Betrag, und
  nach dem Anlegen bietet das Mietkonto „Nächste Zahlung dieser Rate erfassen“ an, bis die Rate bezahlt ist. Geht
  das nicht sicher, öffnet das Formular ohne Betrag mit dem Hinweis, die Rate von Hand zuzuordnen. Gebucht wird erst mit
  „Anlegen“, nach den bisherigen Regeln ([#1094](https://github.com/speedone/mietfuchs/issues/1094)).

### Geändert

- Abrechnung: Was der Mieter bekommt, heißt jetzt einheitlich „Betriebskostenabrechnung“ bzw. „Betriebskosten“, der
  Begriff aus § 556 BGB und der Betriebskostenverordnung: Betreff und Kopf der Abrechnung, Verwendungszweck des
  QR-Codes, die angekündigte Vorauszahlung („monatliche Betriebskostenvorauszahlung“, „übrige Betriebskosten“), die
  Anlagen, der vorgeschlagene Dateiname beim Speichern als PDF, das Beispiel für den Grund eines Einbehalts der Kaution
  und der Eintrag beim Abschluss, ebenso die Seite Abrechnung, das Fenster „Drucken“ und die Kaution am Bildschirm. Die
  Heizkostenabrechnung heißt weiter so. Vor dieser Version abgeschlossene Abrechnungen behalten beim Nachdruck ihren
  Wortlaut, auch im Satz zur Anpassung der Vorauszahlung, eigene Texte des Anschreibens bleiben unverändert
  ([#1081](https://github.com/speedone/mietfuchs/issues/1081)).
- Oberfläche: Auch die übrigen Texte sagen „Betriebskostenabrechnung“ bzw. „Betriebskosten“: Hilfe, Steuer,
  Stammdaten (die Frage „Wie zahlt der Mieter die Betriebskosten?“ und ihr Feld „Betriebskosten“), Einstellungen,
  Heizung, Stellplatz, Schäden, Zahlungsweise, Aufrechnung, Verlauf, Hinweise und Rechenweg der Steuer, Lexikon und
  Anleitungen. „Nebenkosten“ bleibt, wo es etwas anderes meint: bei Gewerbe, Stellplatz oder Lager mit eigenem Vertrag
  (dort gilt die Betriebskostenverordnung nicht), bei der Inklusivmiete („inkl. Nebenkosten“, Zeile 24 der Anlage V),
  im „Nebenkostenprivileg“ des Kabelfernsehens und bei den Nebenkosten des Kaufs. Wer im Lexikon oder in der Suche
  „Nebenkosten“ eingibt, findet weiter, was er sucht ([#1097](https://github.com/speedone/mietfuchs/issues/1097)).
- Mieterhöhung: Das Fenster „Mieterhöhung“ lehnt als Vergleichswohnung die Wohnung des Mietverhältnisses selbst ab
  (auch ein Zimmer darin oder die Wohnung um ein Zimmer), mit Grund; bisher ging sie durch
  ([#1044](https://github.com/speedone/mietfuchs/issues/1044)).
- Mieterhöhung: Steht in der Kaltmiete-Staffel schon eine künftige Erhöhung wegen Modernisierung, schlägt das Fenster
  „Mieterhöhung“ bei der Vergleichsmiete als frühestes Wirksamwerden den Monat danach vor, statt die Erhöhung zu sperren;
  ein selbst gewählter früherer Monat wird weiter abgelehnt. Bei einer Indexmiete beruht die Miete danach auf der
  Modernisierung; das Fenster lehnt die Anpassung dann mit Grund ab, und das Cockpit nennt dafür keinen Termin mehr
  ([#1067](https://github.com/speedone/mietfuchs/issues/1067)).
- Eingang: Liest die Auswertung eines Belegs nur den Beginn der Leistung und kein Ende, merkt sich Mietfuchs den Beginn.
  Er bestimmt statt des Rechnungsdatums, in welchen Abrechnungszeitraum gebucht wird; liegt er nicht im gewählten, ist
  die Ampel gelb und nennt den Leistungsbeginn; liegen Beginn und Rechnungsdatum in verschiedenen Zeiträumen, ist sie
  immer gelb. Bestehende Auswertungen buchen wie bisher; wer will, wertet den Beleg
  erneut aus ([#1028](https://github.com/speedone/mietfuchs/issues/1028)).
- Leistung: Nach dem Speichern liest der Server nur die Daten neu, die sich geändert haben (eine neue Ablesung etwa nur
  die Ablesungen), nicht mehr den ganzen Bestand samt aller abgeschlossenen Abrechnungen. Die erste Seite nach dem
  Speichern kommt dadurch bei großen Beständen deutlich schneller ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Hinweise der Berechnung: Befund, „zu tun“ und Begründung legt Mietfuchs jetzt beim Erzeugen des Hinweises fest,
  statt sie in der Ansicht aus dem Text zu erraten. Offen stehen Befund und der Schritt für Sie, eingeklappt unter
  „Mehr dazu“ nur die Begründung mit ihren Fundstellen. Der Wortlaut und die Abrechnung der Mieter bleiben unverändert;
  schon abgeschlossene Abrechnungen zeigen ihre Hinweise wie bisher. Ebenso gegliedert sind die Hinweise zur
  Umsatzsteuer, die Hinweise der Seite Abrechnung (Anschrift, Absender, Bankverbindung, Druck) und die Fehler in der
  Rückfrage beim Abschließen ([#1014](https://github.com/speedone/mietfuchs/issues/1014)).
- Leistung: Abrechnung, Verbrauch und Steuer eines Objekts bleiben nach dem Speichern an einem anderen Objekt gemerkt
  und werden nicht neu gerechnet; die Seite „Abrechnung“ rechnet die offene Grundmiete für die Aufrechnung einmal statt
  je Mieter. Bei einem großen Bestand öffnet die Abrechnung damit in rund einer Zwanzigstelsekunde statt einer Sekunde,
  die Steuer aller Objekte nach dem Speichern in einem Viertel der Zeit ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Leistung: Auch das Mietkonto eines Objekts bleibt nach dem Speichern an einem anderen Objekt gemerkt und wird nicht
  neu gerechnet ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Leistung: Speichern dauert bei sehr großen Beständen nicht mehr bis zu einer halben Minute. Nach jedem Schreiben
  suchte Mietfuchs die Belege ohne Belegnummer so, dass jeder Beleg im Posteingang alle Kostenpositionen durchging; bei
  50 Objekten mit 26.000 Belegen und 13.000 Positionen waren das rund 24 Sekunden je Speichern, jetzt unter einer halben
  Sekunde ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Leistung: Bei 50 Objekten öffnen die Auswertungen der Belege, die Heizanlagen und das Ergebnis je Mieter über alle
  Objekte in unter einer halben Sekunde statt in zwei bis drei Sekunden; die offenen Posten und das Ergebnis aller Objekte
  rechnen nach dem Speichern nur das Mietkonto des geänderten Objekts neu
  ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Leistung: Bei sehr vielen Belegen (26.000 bei 50 Objekten) öffnen der Eingang und die Unterlagen „Nach Kostenart“
  wieder in Sekunden statt nach einer halben Minute; die Suche nach doppelten Belegen ging je Beleg alle anderen durch.
  Auch der Baum der Seite Unterlagen steht in einem Bruchteil der Zeit (2,3 s → 0,1 s)
  ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Kosten: Der Reiter „Vergleich zum Vorjahr“ heißt „Überblick & Vorjahr“, denn er zeigt auch den Stand der Abrechnung
  und das Ergebnis je Mieter. „Kosten je Wohnung“ ist ein eigener Reiter mit dem Kalenderjahr in der Kontextzeile;
  der Knopf „Kosten je Wohnung“ unter Wartung, Reiter „Erledigt & Schäden“, führt dorthin
  ([#1010](https://github.com/speedone/mietfuchs/issues/1010)).
- Mietkonto: Die Kachel eines teilweise bezahlten Monats nennt unter dem Soll, was gezahlt und was offen ist. Ein Monat,
  den eine Ratenvereinbarung stundet, nennt den gestundeten Teil als „gestundet“ mit Betrag; ist darauf schon etwas
  gezahlt, steht auch das in der Kachel, und sie ist gelb gestrichelt statt grau. Gezahlt, offen und gestundet ergeben
  zusammen das Soll; eine nicht mehr einzeln einforderbare Vorauszahlung steht dabei als „über die Abrechnung“ für sich.
  Die Karte eines Mieters nennt eine Ratenvereinbarung über den Mietrückstand mit Gesamtbetrag, gezahlt und Rest. Die
  Beträge selbst rechnet Mietfuchs wie bisher
  ([#1093](https://github.com/speedone/mietfuchs/issues/1093)).

### Behoben

- Eingang: Eine Auswertung, deren Beleg schon an einer Position hängt, lässt sich mit „Vorschläge verwerfen“ entfernen.
  Bisher blieb sie unter „Zu prüfen“ und in der Zahl am Eingang stehen, und eine Karte zum Löschen gab es an ihr nicht;
  hinaus kam sie nur über „Verwerfen“ je Zeile, „Vorschau“ und „Buchen“, und das war schwer zu finden. Dahin kam es, wenn
  ein Beleg mit offener Auswertung über „Aus dem Eingang …“ in den Unterlagen zugeordnet wurde oder wenn alle Zeilen eines
  Belegs von ihrer Position gelöst wurden (der Beleg bleibt dabei an der Position). Der Beleg bleibt an seiner Position,
  gelöscht wird nichts. „Aus dem Eingang …“ fragt jetzt wie das Zuordnen im Eingang, bevor es einen Beleg mit offener
  Auswertung zuordnet, und verwirft deren Vorschläge ([#1106](https://github.com/speedone/mietfuchs/issues/1106)).
- Mieterhöhungen im Überblick: Die Tabelle passt bei üblicher Bildschirmbreite ins Fenster. „Stand“ steht direkt nach dem Mieter statt abgeschnitten
  am rechten Rand; fehlen Angaben oder ist eine Erhöhung ausgeschlossen, stehen der Grund und was fehlt in einer breiten
  Zelle statt der drei leeren Spalten, und derselbe Grund steht nicht mehr doppelt da. Die Fläche steht unter der
  Wohnung ([#1098](https://github.com/speedone/mietfuchs/issues/1098)).
- Programmfenster im Heimnetz: Ein kurzer Engpass auf dem eigenen Rechner meldet nicht mehr sofort „nicht erreichbar“,
  das Programmfenster lädt die Seite einmal still neu.
- Abrechnung: Hat ein Objekt eine eigene Gestaltung, warnt die Seite nicht mehr „Logo oder Briefpapier fehlt“, nur weil
  eine Datei der Vorgabe aus den Einstellungen fehlt, die für dieses Objekt gar nicht gilt.
- Kaution: Eine Verrechnung mit der Nachzahlung, deren Zahlung im Mietkonto „Für Abrechnung“ trägt, lässt sich auf
  Mietrückstand umstellen; bisher lehnte Mietfuchs das ab. Die Bestimmung der Abrechnung fällt dabei weg
  ([#228](https://github.com/speedone/mietfuchs/issues/228)).

## [0.26.0] – 2026-12-19

### Hinzugefügt

- Anschreiben: Ein Guthaben lässt sich beim Mieter unter „Anschreiben bearbeiten“ gegen offene Grundmiete fälliger
  Monate aufrechnen, statt es auszuzahlen. Der Brief nennt Monate und Beträge, die älteste zuerst, und den Rest; nie
  vorgewählt, nie gegen Vorauszahlungen. Mit dem Versanddatum bucht Mietfuchs die Aufrechnung im Mietkonto (Miete des
  Monats und Erstattung des Guthabens, zusammen 0,00 €), ist ein Monat inzwischen bezahlt, fragt es nach; ohne
  Versanddatum oder nach dem Wiederöffnen entfallen die Buchungen. Für die Steuer zählt beides im Jahr des Versands.
  Wählbar erst mit der Bestätigung, dass der Mieter kein Bürgergeld und keine Sozialhilfe für die Unterkunft bezieht
  ([#1013](https://github.com/speedone/mietfuchs/issues/1013)).
- Kleinreparaturklausel: Am Mietverhältnis lassen sich die Grenze je Reparatur und die Jahresgrenze (Betrag oder Anteil
  der Jahresmiete) eintragen, wie sie im Vertrag stehen. Eine nicht umlagefähige Reparatur lässt sich dem Mieter
  zuordnen; Mietfuchs zeigt, was er davon trägt und was bis zur Jahresgrenze bleibt, und warnt mit Fundstelle, wenn die
  Grenzen über dem liegen, was Gerichte gehalten haben. Gezahlter Betrag und Tag stehen an der Zuordnung; die Erstattung
  zählt in der Steuer als Einnahme im Jahr der Zahlung. Die Stammdaten zeigen je Jahr, was angerechnet, bezahlt und offen
  ist ([#982](https://github.com/speedone/mietfuchs/issues/982)).
- Kosten: Vorwegabzug für Gewerbe. An einer Position nach Fläche, Personen, Einheiten oder Anzahl der Geräte geht ein
  fester Betrag oder ein Prozentsatz der Rechnung vorweg an die Gewerbeeinheiten, den Rest verteilt der Schlüssel wie
  bisher unter den übrigen Einheiten; bei einer auf mehrere Zeiträume geteilten Rechnung gilt er für alle Teile;
  Abrechnung, Rechenweg und Lexikon zeigen es nachvollziehbar
  ([#1015](https://github.com/speedone/mietfuchs/issues/1015)).
- Ratenvereinbarung: Eine Nachzahlung aus der Abrechnung oder einen Mietrückstand mit dem Mieter in Raten vereinbaren,
  in den Stammdaten beim Mietverhältnis unter „Mehr“. Vorschlag „n gleiche Raten ab Monat“ (Rest-Cent auf der letzten),
  Stand je Rate (bezahlt, offen, überfällig) und ein Schreiben zum Ausdrucken; eine Verfallklausel ist wählbar, nie
  vorgewählt. Bis zu ihrer Fälligkeit gestundete Raten sind kein Rückstand: Mietkonto, offene Posten und
  Zahlungserinnerung nennen nur, was überfällig ist. Mietzahlungen nach dem Tag des Anlegens tilgen zuerst, was am Tag
  der Zahlung fällig ist, eine Rate erst ab ihrem Fälligkeitstag. Gezahlt auf die Vereinbarung ist, was vom vereinbarten
  Betrag nicht mehr offen ist; was beim Anlegen schon gezahlt war, zählt nicht noch einmal. Ist mehr erledigt, als
  Zahlungen seit der Vereinbarung erklären, sagt das Fenster, dass die Vereinbarung zu prüfen ist. Ohne Vereinbarung
  ändert sich nichts. Eine Aufrechnung im Anschreiben nimmt gestundete Grundmiete nicht mit, nur den Teil überfälliger
  Raten. Für die Steuer folgt der Monat der Tilgung; Zahlungen um den Jahreswechsel können einem anderen
  Monat zufallen als ohne Vereinbarung ([#988](https://github.com/speedone/mietfuchs/issues/988)).

### Behoben

- Unterlagen, Ansicht „Nach Kostenart“: Bei einem Abrechnungszeitraum wie Juli bis Juni hieß die Karte „Mappen packen“
  nach dem Kalenderjahr, während Belegabdeckung und Belegmappe den Zeitraum nannten. Sie nennt jetzt den Zeitraum; das
  Kalenderjahr steht beim ZIP für die Steuer, für das es gilt.
- Eingang bei abweichendem Abrechnungszeitraum: Belege ohne Position stehen im Abrechnungszeitraum statt im
  Kalenderjahr. Beginnen zwei Zeiträume im selben Jahr (Rumpf und neuer Zeitraum), steht ein Beleg nur noch auf einer
  Seite, und der Sprung dorthin trifft den richtigen; ein ausgewerteter Beleg steht im Zeitraum, in den er bucht, nicht
  unter dem Kalenderjahr seiner Rechnung. Das Feld am Beleg heißt dann „Zeitraum“; Liste, Zahl am Reiter, die Zeile mit
  Belegen an anderer Stelle und die Übersicht aller Objekte zählen nach Zeitraum. Beim Abrechnen im Kalenderjahr ändert
  sich nichts ([#1029](https://github.com/speedone/mietfuchs/issues/1029)).
- Eingang und Ordner: Zum Zuordnen stehen die Positionen des Zeitraums, in dem die Rechnung liegt oder in den ihre
  Auswertung bucht (bei einem Leistungszeitraum über zwei Zeiträume die Positionen beider). Vorher fehlten etwa bei Juli
  bis Juni für eine Rechnung vom März die Positionen dieses Zeitraums
  ([#1030](https://github.com/speedone/mietfuchs/issues/1030)).
- Belege bei abweichendem Abrechnungszeitraum: Eine Rechnung ohne Leistungszeitraum wird nach ihrem Rechnungsdatum
  gebucht. Liegt das Datum außerhalb des gewählten Zeitraums, ist die Zeile gelb und nennt den Zeitraum des Datums,
  statt grün in einen Zeitraum zu buchen, der vor der Rechnung schon zu Ende war. Ein Beleg aus dem Eingang behält den
  Zeitraum der Seite, auch einen Rumpf oder bei Oktober bis September; vorher galt dort der vorherige Zeitraum als
  gewählt. Folgt man dem Rat der gelben Zeile und ändert das Jahr, landet die Buchung im gewählten Zeitraum, auch wenn
  zwei Zeiträume im selben Jahr beginnen. Ist eine Zeile eines Belegs gebucht, bleiben die übrigen im selben Zeitraum,
  auch wenn sich das Rechnungsdatum danach ändert. Ein Nachtrag zu einem Rumpf, dessen Rechnungsdatum schon im
  folgenden Zeitraum liegt, lässt sich mit der Position im gewählten Zeitraum verknüpfen; dann kommen alle Zeilen des
  Belegs dorthin, die Zeile bleibt gelb; Vorschau und gelbe Zeile nennen diesen Weg, die Vorschau nennt je Position den
  Zeitraum, und ist er abgeschlossen, sagt sie es für jede Zeile, auch eine neu angelegte. „Von Hand erfassen“ öffnet den Zeitraum, in dem das Rechnungsdatum
  liegt ([#985](https://github.com/speedone/mietfuchs/issues/985)).
- Belege aus dem Eingang mit einem Leistungszeitraum über zwei Abrechnungszeiträume (etwa ein Grundsteuerbescheid für
  das Kalenderjahr in einem Objekt, das Juli bis Juni abrechnet, oder eine Rechnung Dezember bis November) werden nach
  Tagen geteilt gebucht, centgenau wie beim Erfassen von Hand. Vorher landete die ganze Rechnung in einem Zeitraum. Die
  Zeile ist gelb und nennt die Teile samt Ausweg für die Abrechnung nach Zahlung (Jahr der Buchung ändern, dann wird
  nicht geteilt); weitere Zeilen desselben Belegs lassen sich zu den Teilen addieren, mit einer fremden oder einer
  ungeteilten Position verknüpfen lässt sie sich nicht. Die gebuchte Zeile nennt alle Teile mit Betrag. Heizkosten werden
  wie bisher nicht geteilt, nicht umlagefähige Kosten ebenfalls nicht (eine Kleinreparatur gehört zu einer ganzen Rechnung). Wechselt eine Zeile beim Verknüpfen zwischen Heizkosten und kalten Kosten, fragt die
  Vorschau nach. Geändert für jede aufgeteilte Rechnung: Wird der Teil gelöscht, an dem eine Zeile aus dem
  Eingang hängt, wandert die Zeile zum Teil im selben oder im zeitlich nächsten Zeitraum; offen ist sie erst wieder mit
  dem letzten Teil, vorher sofort
  ([#1027](https://github.com/speedone/mietfuchs/issues/1027)).

## [0.25.0] – 2026-12-17

### Hinzugefügt

- Zähler: „Stände zu einem Stichtag erfassen“ trägt die Stände aller Zähler eines Objekts mit einem Datum in einem
  Fenster ein; leere Felder bleiben ohne Stand, gespeichert wird alles oder nichts, danach steht „Rückgängig …“ für
  genau diesen Lauf ([#1004](https://github.com/speedone/mietfuchs/issues/1004)).
- Rückweg nach einem Sprung: Wer aus einer Seite auf eine andere springt, findet dort oben „← Zurück zu …“ mit dem Namen der Seite;
  zurück steht die Seite auf derselben Höhe und der Fokus auf dem Knopf, von dem der Sprung ausging
  ([#1004](https://github.com/speedone/mietfuchs/issues/1004)).

### Geändert

- Kleinigkeiten aus der Bedienprüfung als Neuling: Das leere Mietkonto eines Jahres ohne Mietverhältnis sagt seinen
  Satz nur noch einmal, ohne gesperrten Knopf daneben; der Reiter „Kautionen“ beginnt mit einer Zeile, die Herkunft des
  Stands steht hinter ⓘ; die Karte „Heizung“ ohne Anlage trägt nur ein Hilfezeichen; die Kalenderdatei in der Wartung und
  das Kalender-Abo in den Einstellungen verweisen sichtbar aufeinander; der Filter des Verlaufs nennt das Objekt beim Namen,
  und seine Einleitung stimmt auch bei „Alle Objekte“ ([#999](https://github.com/speedone/mietfuchs/issues/999)).
- Mietkonto: Nach „Monate als bezahlt erfassen“ steht „Rückgängig …“ für genau diesen Lauf. Ein bezahlter Monat führt
  mit einem Klick zu seinen Zahlungen in „Zahlungseingänge“ und hebt sie hervor
  ([#1004](https://github.com/speedone/mietfuchs/issues/1004)).
- Wege zwischen den Seiten ([#1004](https://github.com/speedone/mietfuchs/issues/1004)): Nach einem Sprung aus einer
  Seite (etwa „Hier beheben →“) steht der Fokus auf der Überschrift der Zielseite, nicht mehr am Anfang des Dokuments.
  Eine Kostenart, die nur im Vorjahr steht, führt im Vergleich zum Vorjahr und in der Zeile „Plausibilität zum Vorjahr“
  des Cockpits mit „Aus {Vorjahr} übernehmen …“ in die Liste zum Übernehmen, der Fokus auf ihrem Betrag. In den
  Unterlagen steht „+ Dokument anlegen“ auch ohne gewählten Ordner; das Fenster fragt dann „Ablage in“. Unter
  „Zugang & Geräte“ sagt die Karte „Weitere Geräte“, wie ein Handy oder zweiter Rechner Mietfuchs erreicht.
- Abrechnung: „Mehr“ geht direkt unter dem Seitenkopf auf, je Zeile eine Überschrift, eine Zeile Erklärung und
  rechts die Knöpfe, in der Reihenfolge Ergebnis aller Objekte (ab zwei Objekten), Anschreiben, Logo und Briefpapier,
  Rechnungen, Daten exportieren ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Löschen einheitlich im Fenster „Bearbeiten“: Listen tragen je Zeile „✎ Bearbeiten“, „Löschen …“ steht im Fenster
  links unten, mit derselben Rückfrage; ein gesperrtes Löschen nennt dort seinen Grund. Das gilt für Kostenpositionen,
  Zahlungen, Zähler und Ablesungen, Wohnungen, Mietverhältnisse, das Objekt, Heizanlagen, Lieferungen, Schätzungen,
  CO₂-Erstattungen, ortsübliche Mieten, Geräte, Arbeiten, Schäden, Termine, Dokumente, Konten des Kontoauszugs und eigene Ordner
  der Unterlagen (Konto und Ordner jetzt mit „✎ Bearbeiten“ statt „Umbenennen“ bzw. „Mehr“). Im Menü „Mehr“ steht kein Löschen mehr. Was kein eigenes Fenster hat
  (Kautionsbuchungen, gekoppelte Geräte, gemerkte Zahler, Belege im Eingang), löscht weiter an der Zeile
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Bedienwege durchgesehen: Eine neue Zahlung wählt bei mehreren Mietern keinen vor, und eine Zahlung in einem anderen
  Jahr sagt nach dem Anlegen, wo sie steht. „Schließen“ unter der eingelesenen Messdienstabrechnung fragt, solange
  CO₂-Angaben, Ermittlung oder Positionen nicht übernommen sind. Versanddatum und Mieterwechsel melden sich nach dem
  Speichern, der Mieterwechsel mit dem Weg zur Kaution. Cockpit und Mieterkarte führen nach dem Abschluss zur Karte
  „Nachzahlungen und Guthaben“ im Mietkonto. Der erste Start beginnt mit „Objekt benennen“
  ([#1001](https://github.com/speedone/mietfuchs/issues/1001)). Nach „Abbrechen“ aus einem Beleg sagt die Seite Kosten,
  dass er im Eingang bleibt. Mieter ohne eingetragene Kaution stehen im Reiter „Kautionen“ mit „Kaution führen“, und
  „+ Termin anlegen“ steht in der Wartung oben rechts ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Durchsichten nach Rückmeldung: Der Reiter „Kautionen“ des Mietkontos öffnet je Mieter mit „Kaution führen“ das
  Fenster zum Buchen direkt im Reiter. „Zum Mietkonto“ in „Alle Objekte“ wählt das Kalenderjahr des Rückstands, ohne den
  Abrechnungszeitraum eines Objekts mit abweichendem Zeitraum zu verstellen. Ein archiviertes Objekt mit offenen Dingen
  steht in „Alle Objekte“ nicht mehr eingeklappt. Wichtige Folgen stehen wieder sichtbar statt hinter ⓘ (wann die
  Angabe zur Heizung nötig ist, dass ohne ortsübliche Miete nichts geprüft wird, dass von einem Scan nur vier Seiten
  gelesen werden). Die Reiterleiste zeigt keine Rollpfeile mehr. Ein Leerzustand wiederholt keinen Knopf aus dem
  Seitenkopf; „Kontoauszug einlesen“ steht immer oben rechts ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Knöpfe einheitlich: Was eine Seite oder ein Reiter anlegt, einliest, druckt oder exportiert, steht auf jeder Seite
  oben rechts, der Hauptknopf zuerst, auch in den Stammdaten (je Reiter), in der Abrechnung (abschließen, versendet,
  Drucken, „Mehr“), in der Steuer (Drucken, Belege als ZIP) und im Eingang („Dateien ablegen …“). Knöpfe im Kopf einer
  Karte sind überall gleich klein. Doppelte Knöpfe sind weg: „+ Gerät anlegen“ steht nicht mehr zusätzlich an jedem
  Bereich, „Ergebnis je Mieter ansehen“ nur an der Karte „Abrechnungen je Mieter“, ein Leerzustand wiederholt keinen
  Knopf ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Knöpfe, zweite Runde: „Ordner einlesen …“ (Eingang), „Aus … übernehmen …“ (Vorjahr) und „Dateien ablegen …“ (Kosten, wie im Eingang),
  „+ Ordner anlegen“ (Unterlagen) und in der Vorschau eines Mieters Drucken und „Anschreiben bearbeiten“ stehen oben
  rechts. In Zeilen steht überall „✎ Bearbeiten“ und „Löschen …“ als Wort statt nur ✎ und 🗑, Knöpfe in Zeilen sind
  klein und nie hervorgehoben. Ein Verb je Sache: „Zahlung anlegen“ und „Arbeit anlegen“ (vorher auch „erfassen“ und
  „eintragen“), „Zahlungserinnerung drucken …“. Der Reiter im Mietkonto heißt „Kontoauszug“. Leerzustände sagen, wo der
  Knopf steht, oder führen mit einem Knopf zur Voraussetzung (Mietverhältnisse ohne Wohnung, Kautionen, Vergleich zum
  Vorjahr). Fenster heißen wie ihr Knopf („Zähler anlegen“ statt „Neuer Zähler“), Dokumente legt überall „+ Dokument
  anlegen“ an, Karten speichern mit „Speichern“, das CO₂-Blatt druckt oben rechts, und an Schätzung, Kaution, gekoppelten
  Geräten und Teilmengen stehen dieselben Zeilenknöpfe wie überall
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Kürzere Einleitungen auf den Karten: Was nur erklärt, steht hinter ⓘ, Aufforderungen und Folgen bleiben sichtbar.
  Am Handy läuft eine Reiterleiste dort aus, wo noch Reiter folgen; die untere Leiste heißt wie die Seitenleiste
  „Eingang“ (vorher „Erfassen“) und führt zu Cockpit, Eingang, Kosten und Mietkonto, dazu „Alle Seiten“ (vorher
  „Mehr“, wie der Knopf der Abrechnung). „Zum Mietkonto“ in „Alle Objekte“ nennt das Jahr und den Wechsel des Objekts
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Ab dem zweiten Objekt hat das Cockpit zwei Reiter, „Alle Objekte“ und das gewählte Objekt mit Zeitraum (vorher ein
  Feld „Objekt“). „Alle Objekte“ ordnet die Objekte nach Dringlichkeit, klappt die ohne offene Punkte ein und zeigt
  neu die Mietrückstände und die Belege im Eingang je Objekt, jeweils mit Sprung in das Objekt
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Ein Schritt einer Anleitung, der in einem Reiter liegt, führt direkt dorthin, und sein Knopf nennt ihn („Zu
  Ausstattung & Wartung · Geräte →“). Die Reiterleiste von „Ausstattung & Wartung“ rollt auf schmalen Bildschirmen
  seitlich, statt umzubrechen ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Die Einstellungen stehen in sechs Reitern: Vermieter & Briefe, KI-Belegauswertung, Daten & Sicherung, Verlauf,
  Zugang & Geräte und Über Mietfuchs. Der Verlauf ist dort ein Reiter und steht nicht mehr in der Seitenleiste; ein
  Hinweis, der zu einer Karte der Einstellungen führt, öffnet ihren Reiter. Die vier Vorlagen für Schreiben (Anschreiben,
  zwei Schreiben zur Mieterhöhung, Logo und Briefpapier) stehen als Liste mit Stand und „Bearbeiten“, die Erklärung im
  Fenster ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Die Stammdaten stehen in vier Reitern: Objekt, Wohnungen, Mietverhältnisse und Heizung, mit der Zahl der Wohnungen
  und Mietverhältnisse am Reiter. Die Tabelle der Mietverhältnisse zeigt Personen, Kaltmiete und Vorauszahlung, wie sie
  heute gelten, und die nächste Stufe mit Monat („650,00 € → 680,00 € ab 03/2027“) statt der ganzen Staffel. Wer im
  Formular den Namen des Mieters ändert, wird gefragt, ob nicht ein Mieterwechsel gemeint ist, und kommt mit einem Knopf
  dorthin. „Archivieren …“ steht unter „Mehr“, „Belegung aller Objekte“ ist
  eine Wahl im Fenster „Belegung“, und die Erklärung zur Heizung steht hinter ⓘ
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Das Mietkonto steht in drei Reitern: Zahlungen, Kontoauszug (vorher die Seite „Kontoauszug“) und Kautionen
  (vorher das Fenster „Kautionen ansehen“ der Stammdaten, mit der Wahl „Alle Objekte“ ab zwei Objekten). Die Seite
  Kosten hat die Reiter Positionen und Vergleich zum Vorjahr (vorher die Seite „Kostenvergleich“). Die Knöpfe zum
  Anlegen stehen im Kopf der Seite beim Reiter, zu dem sie gehören ([#991](https://github.com/speedone/mietfuchs/issues/991)).
- Die Seitenleiste ist kürzer und nach dem geordnet, was man tut: „Laufend“ (Eingang, Zähler, Kosten, Mietkonto),
  „Jahresabschluss“ (Heizkosten, Abrechnung, Steuer) und „Haus & Verträge“ (Stammdaten, Unterlagen, Ausstattung &
  Wartung); Einstellungen und Hilfe stehen abgesetzt am Fuß. Statt Emoji tragen die Einträge schlichte Liniensymbole,
  „Zähler & Stände“ heißt „Zähler“, und am Eingang steht die Zahl dessen, was dort für Objekt und Zeitraum zu tun ist
  ([#991](https://github.com/speedone/mietfuchs/issues/991)).

## [0.24.1] – 2026-12-15

### Behoben

- Ein Beleg aus dem Eingang wird in den Abrechnungszeitraum gebucht, in dem seine Leistung erbracht wurde, auch bei einem
  Rhythmus abweichend vom Kalenderjahr und bei einem Rumpfzeitraum. Vorher entschied nur das Jahr des Belegs, und eine
  Rechnung für November 2026 landete etwa im Zeitraum 2025/2026 statt im Rumpf 01.08.–31.12.2026. Liegt der
  Leistungszeitraum einer Kostenposition ganz in einem anderen Abrechnungszeitraum als dem gewählten, fragt Mietfuchs
  vor dem Speichern und bietet den richtigen an. Auswertungen, die vor dem Update entstanden und noch nicht gebucht sind,
  buchen wie bisher nach dem Jahr; bitte den Zeitraum dort vor dem Übernehmen prüfen
  ([#983](https://github.com/speedone/mietfuchs/issues/983)).

## [0.24.0] – 2026-12-14

### Hinzugefügt

- Zählerstände aus PDF oder Bild per KI einlesen ([#896](https://github.com/speedone/mietfuchs/issues/896)): Im Fenster
  „Zählerstände einlesen“ der Seite Zähler liest „Aus PDF oder Bild lesen (KI)“ die Ableseliste des Messdienstes oder
  Ihre eigene als PDF oder Foto, auch mehrseitig mit vielen Zählern. Die KI schreibt nur ab, je Zeile Zählernummer, Datum,
  Stand und die Zeile als Text; steht der gelesene Stand oder die Nummer nicht genau so in der Zeile (bei einem PDF mit
  Text auch im Text der Seite) oder gehört der Stand zu einem anderen Datum der Zeile (Vorjahresstand), lässt Mietfuchs
  sie mit Grund weg; stehen mehrere mögliche Stände in einer Zeile, fragt die Vorschau nach. Danach geht es weiter wie mit einer Tabelle: Vorschau
  mit dem Text der Datei neben jedem Stand (bei einem Foto mit der Zeile, wie die KI sie gelesen hat), Auswahl der Zähler,
  Rückfragen, schon erfasste Stände werden übersprungen, und im Verlauf nehmen Sie das Einlesen in einem Schritt zurück.
  Gespeichert wird erst mit „Einlesen“. Neu ist dazu „Alle … offenen Zähler nicht einlesen“, etwa für Zähler anderer
  Häuser auf der Liste. Ohne KI bleibt der Weg sichtbar, mit dem Weg zur Einrichtung.
- Mehrere Belege im Eingang auf einmal bearbeiten ([#974](https://github.com/speedone/mietfuchs/issues/974)): Unter
  „Ohne Position“ steht vor jedem Beleg ein Kästchen und darüber „Alle auswählen“. Sobald etwas ausgewählt ist, nennt
  eine Leiste die Zahl und bietet „Per KI auswerten“, „Ist keine Rechnung“ und „Löschen …“ für alle. Ausgewertet wird
  nacheinander, mit Fortschritt („3 von 30 erledigt“) und „Auswertung abbrechen“; scheitert ein Beleg, laufen die übrigen
  weiter, und am Ende stehen die nicht ausgewerteten mit Grund da. Scheitert es an der KI selbst (nicht erreichbar,
  Schlüssel, Guthaben, Bestätigung des Dienstes), hält der Rest an. Ohne erreichbare KI ist „Per KI auswerten“
  gesperrt. Gelöscht wird nach einer Rückfrage für alle in einem Schritt: Der Verlauf führt einen Eintrag („30 Belege
  gelöscht“), und „Rückgängig“ holt alle aus dem Papierkorb zurück. Belege, die an einer Kostenposition hängen, bleiben
  und werden genannt. Auf der Seite Kosten geht das gemeinsame Bearbeiten noch nicht.
- Müllmeldung und Anschrift des Eingangs ([#964](https://github.com/speedone/mietfuchs/issues/964)): Unter der Tabelle
  der Wohnungen in den Stammdaten öffnet „Müllmeldung …“ für das Objekt und ein Jahr die Personen je Wohnung und Monat,
  mit Summe je Eingang und für das Objekt, zum Drucken und als CSV-Datei. Gezählt wird an einem Tag je Monat (Vorgabe
  der Monatserste, wählbar bis zum 31.), die Personen kommen aus der Personenstaffel der Mietverhältnisse. Eine freie
  Wohnung steht mit 0 und „frei“ da, Monate ohne Bewohner im Eingang sind vermerkt; selbst genutzte Wohnungen
  zählen mit ihren Personen und lassen sich abschalten. Überschneidende Mietverhältnisse, eine fehlende Personenzahl
  und ein fehlendes Einzugsdatum nennt das Fenster vor dem Melden. Neu an der Wohnung ist das Feld „Anschrift des
  Eingangs“ (leer: die Anschrift des Objekts, wie bisher; ein Zimmer nimmt die seiner Wohnung). Es gruppiert die Müllmeldung und ist die Anschrift der Briefe
  an Mieter ohne eigene Anschrift für den Schriftverkehr: Abrechnung, Rechnung, Kaution, Mietkonto und Mieterhöhung,
  dazu die Anschrift einer Vergleichswohnung aus dem eigenen Bestand. Abgeschlossene Abrechnungen behalten ihre
  Anschrift; ist eine noch nicht versandt und lautet die Anschrift heute anders, sagt es die Seite Abrechnung.

## [0.23.0] – 2026-12-14

### Hinzugefügt

- Zahlungsweg je Mietverhältnis ([#945](https://github.com/speedone/mietfuchs/issues/945)): Beim Mietverhältnis
  wählen Sie unter „Weitere Angaben“ den „Zahlungsweg“, „Überweisung“ (Voreinstellung, wie bisher) oder „Lastschrift
  (SEPA-Mandat)“. Bei Lastschrift kündigt das Anschreiben der Abrechnung eine Nachzahlung als Einzug an: „Es ergibt sich eine
  Nachzahlung von … Sie wird am … per Lastschrift von Ihrem Konto mit der IBAN-Endung … eingezogen.“, mit der Bitte um
  Nachricht bei einer geänderten Bankverbindung. Der Tag ist das Datum des Briefs plus die Zahlungsfrist, mindestens 14
  Tage, denn die Abrechnung ist dann die Vorabankündigung des Einzugs; verschicken Sie den Brief an diesem Tag oder tragen
  Sie das Versanddatum ein. Ohne IBAN beim Mietverhältnis heißt es „von Ihrem
  Konto“; die ganze IBAN steht nie im Brief. Einen QR-Code zum Bezahlen gibt es dabei nicht, der Ergebniskasten nennt
  den Tag des Einzugs. Ein Guthaben steht wie bisher im Brief: Es wird erstattet oder mit der nächsten Mietzahlung
  verrechnet, bei Lastschrift also im nächsten Monat weniger eingezogen. Den Satz ändern Sie in der Vorlage des Anschreibens
  (Baustein „Nachzahlung bei Lastschrift“, Platzhalter {Einzugstag} und {Einzugskonto}); ein eigener Text zur
  Nachzahlung gilt bei Lastschrift nicht, das sagt „Zu prüfen“ auf der Seite Abrechnung. Ist bei Lastschrift keine gültige
  IBAN beim Mietverhältnis hinterlegt, sagt das Formular es. Abgeschlossene Abrechnungen bleiben, wie sie sind. Ist die
  Abrechnung eine Rechnung (Mieter mit Umsatzsteuer), fordert die Rechnung bei Lastschrift nicht zur Überweisung auf, in jeder
  Fassung (E-Rechnung und ihre lesbare PDF, ebenso die Rechnung bis 250,00 € ohne E-Rechnung): ohne Ihre IBAN als
  Zahlungsziel, und die
  Zahlungsbedingungen sagen „Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das
  Anschreiben der Abrechnung.“ Den Tag nennt nur das Anschreiben, weil er vom Datum des Briefs abhängt. Weicht der zu
  zahlende Betrag der Rechnung wegen offener Vorauszahlungen von der Nachzahlung im Brief ab, heißt es stattdessen „Zur
  Zahlung beachten Sie bitte das Anschreiben der Abrechnung.“ Maßgeblich ist der Zahlungsweg, mit dem das Anschreiben
  abgeschlossen wurde, auch wenn Sie die Rechnung erst später ausstellen. Stellen Sie nach dem Wiederöffnen den
  Zahlungsweg um und schließen neu ab, stellt Mietfuchs eine Berichtigung der Rechnung aus, wenn sich dadurch die
  Zahlungsangabe der Rechnung ändert. Der Verlauf nennt den Zahlungsweg in Worten.
- Stellplatz mit Umsatzsteuer ([#890](https://github.com/speedone/mietfuchs/issues/890)): An einer Einheit der Art
  „Stellplatz oder Garage“ fragt das Mietverhältnis „Vermieten Sie den Stellplatz mit Umsatzsteuer?“. Nein ist die
  Voreinstellung (der Mieter mietet bei Ihnen auch eine Wohnung oder andere Räume ohne Umsatzsteuer in der Nähe, der
  Stellplatz ist dann Nebenleistung und steuerfrei); Ja gilt ab Monat, ohne Option und ohne Frage nach der Nutzung
  (§ 4 Nr. 12 Satz 2 UStG), mit denselben Fragen zu Zuschlag, netto oder brutto und Ende. Ist kein Status eingetragen,
  fragt Mietfuchs beim Speichern „Kleinunternehmer oder regelbesteuert?“ und trägt die Antwort ab dem Monat ein; als
  Kleinunternehmer fällt keine Umsatzsteuer an. Mietkonto, Abrechnung und Steuer rechnen sie mit, und „Beträge auf netto
  umstellen“ gilt auch hier. Die Rechnung für den Stellplatz stellen Sie noch selbst aus. Lexikon, Anleitung „Garage oder
  Stellplatz“ und der Satz auf der Seite Steuer sind entsprechend berichtigt.
- Anpassung der Vorauszahlung nach Vorgaben ([#947](https://github.com/speedone/mietfuchs/issues/947)): In der Vorlage
  des Anschreibens legen Sie für alle Objekte und abweichend je Objekt fest, ob der Brief Erhöhungen und Senkungen
  vorschlägt, ab welchem Betrag im Monat jeweils und auf welchen Schritt der Vorschlag gerundet wird (1, 5, 10, 20 oder
  50 €). Darunter kündigt er keine Anpassung an; nach § 560 Abs. 4 BGB ist die Anpassung ein Recht, keine Pflicht. Eine
  Wahl am einzelnen Mieter geht vor, eine schon in die Staffel übernommene Anpassung bleibt angekündigt, abgeschlossene
  Anschreiben bleiben, wie sie sind; die Tabelle der Abrechnung nennt den Grund, wenn die Vorlage zurückhält. Ohne Angabe
  ändert sich nichts.
  Die Übersicht „Ergebnis je Mieter“ zeigt auf Wunsch nur Guthaben oder nur Nachzahlungen, mit eigener Summe, im Druck
  und in der Datei.
- Abrechnungen als PDF speichern im Programmfenster ([#967](https://github.com/speedone/mietfuchs/issues/967)): Im
  Fenster „Drucken“ der Abrechnung speichert „Alle als PDF speichern …“ nach der Wahl eines Ordners ohne Druckdialog je
  Mieter eine Datei (`2025_Nebenkosten_WE01_Mietername.pdf`), mit demselben Aufbau wie der Druck samt Briefpapier und,
  ohne Briefpapier, „Seite x von y“ je Datei. „Als PDF speichern …“ speichert die Abrechnung des gewählten Mieters mit
  vorbelegtem Namen. Gleiche Namen bekommen eine Nummer, vorhandene Dateien im Ordner werden nur nach einer Frage
  ersetzt oder übersprungen; ein Fortschritt zeigt, wie weit der Lauf ist, „Speichern abbrechen“ hält ihn an. Auch
  verbunden mit einem Mietfuchs im Heimnetz, die Dateien landen dann auf dem Rechner mit dem Fenster. Im Browser bleibt
  es beim Druckdialog.
- Schreiben zur Freigabe der Kaution bei verpfändetem Sparbuch und Bürgschaft
  ([#899](https://github.com/speedone/mietfuchs/issues/899)): Ist bei einem beendeten Mietverhältnis als Form der
  Sicherheit „verpfändetes Sparbuch des Mieters“ oder „Bürgschaft oder Kautionsversicherung“ gewählt, steht im Fenster
  hinter „Kaution führen“ auch ohne Buchung „Freigabe des Sparbuchs“ bzw. „Rückgabe der Bürgschaft“ mit „Schreiben zur
  Freigabe drucken“. Das Schreiben an den Mieter gibt das Pfandrecht am Sparbuch auf bzw. sagt, dass aus der Bürgschaft
  keine Ansprüche mehr geltend gemacht werden und die Urkunde mit einer Abschrift an den Bürgen zurückgeht. Mit einem
  Einbehalt (Betrag und Grund) gibt es das Sparbuch nur über diesen Betrag hinaus frei bzw. begrenzt die Bürgschaft auf
  ihn. „Als versendet vermerken …“ legt das Schreiben unter „Unterlagen“ beim Mietverhältnis ab. Bei einer Kaution in
  Geld ändert sich nichts.
- Positionen gleicher Kostenart zusammenfassen ([#946](https://github.com/speedone/mietfuchs/issues/946)): Ein Schalter
  am Objekt fasst in der Aufstellung des Mieters Rechnungen derselben Kostenart mit demselben Umlageschlüssel und
  derselben Verteilung (Wohnungen, Gesamtmenge, Anteil, Tage des Mieters im Zeitraum, Leistungszeitraum) zu einer Zeile
  zusammen, etwa „Schornsteinfeger, 3 Positionen zusammengefasst“. Ihr Anteil ist die Summe der Anteile je Rechnung,
  jeder Betrag bleibt centgenau. Nie zusammengefasst werden „Sonstige Betriebskosten“, „Sonstige, nur Gewerbe laut
  Vertrag“, Heizung und Warmwasser, Abzüge und Gutschriften (etwa der Abzug des Betriebsstroms) und Rechnungen, deren Leistungszeitraum über den Abrechnungszeitraum hinausgeht.
  Rechenweg (je Rechnung darunter), Kontrollansicht, Belegmappe, die Tabelle nach § 35a EStG, Steuer und Export bleiben je
  Position. Eine abgeschlossene Abrechnung druckt, wie sie beim Abschluss stand. Grundlage: BGH, Urteil vom 20.01.2016,
  VIII ZR 93/15, Rn. 17, 20 und 21. Ohne den Schalter ändert sich nichts.
- Belegung der Einheiten ([#886](https://github.com/speedone/mietfuchs/issues/886)): „Belegung ansehen“ unter den
  Wohnungen der Stammdaten (ab zwei Objekten auch „Belegung aller Objekte ansehen“) zeigt je Einheit Art und Stand heute:
  vermietet an wen seit wann (bei Ende bis wann), frei seit dem Tag nach dem letzten Auszug, vermietet ab einem künftigen
  Einzug, selbst genutzt; Zimmer unter ihrer Wohnung. Filter nach Art und „Nur freie Einheiten“. Je Einheit lassen sich
  alle Mieter mit Zeitraum und Kaltmiete aufklappen, neueste zuerst.
- Übersicht der Kautionen ([#886](https://github.com/speedone/mietfuchs/issues/886)): „Kautionen ansehen“ unter den
  Mietverhältnissen der Stammdaten (ab zwei Objekten auch „Kautionen aller Objekte ansehen“, dort auch archivierte
  Objekte, solange Kautionsgeld liegt oder etwas zu tun ist) zeigt je Mietverhältnis vereinbarte Kaution und Form,
  Eingänge, Erträge, Verrechnungen und Rückzahlungen, den Stand laut den Kautionsbuchungen und was noch nicht
  eingegangen ist, mit Summe je Objekt; die Buchungen lassen sich je Mieter aufklappen. Ausgezogene Mieter, deren Kaution
  noch nicht abgerechnet ist, stehen vorn und tragen „abrechnen“ (bei einem Mietende am Übergang eines verkauften
  Objekts „abrechnen oder dem Erwerber übergeben“), mit Einbehalt und dem, was auszuzahlen bleibt; ausgezogene ohne
  Buchung, die laut Stammdaten noch erhalten ist, tragen „prüfen“ mit dem Weg, das zu klären.
- Mieternummer am Mietverhältnis ([#902](https://github.com/speedone/mietfuchs/issues/902)): ein wahlfreies Feld
  „Mieternummer“ im Formular des Mietverhältnisses, das Sie nach Ihrem eigenen Muster füllen, etwa für den Abgleich mit
  Buchhaltung und eigenen Tabellen. Sie steht in der Liste unter dem Namen, und die Suche der Unterlagen findet darüber
  das Mietverhältnis (auch ohne Unterlagen) und seine Dokumente. Steht dieselbe Nummer schon an einem anderen
  Mietverhältnis (alle Objekte), sagt das Feld es an; gespeichert wird trotzdem. Beim Mieterwechsel behält der
  Ausziehende seine Nummer; die des neuen Mieters lässt sich im Mieterwechsel eintragen, sonst beginnt er ohne. Auf
  Briefen, der Abrechnung und in Exporten erscheint sie noch nicht.
- Notiz an der Kostenposition ([#703](https://github.com/speedone/mietfuchs/discussions/703)): Ein mehrzeiliges Feld
  „Notiz“ im Formular hält fest, wie eine Rechnung hergeleitet oder aufgeteilt ist und wie sie nächstes Jahr zu buchen
  ist. In der Liste lässt sie sich aufklappen, ohne das Formular zu öffnen. „Aus dem Vorjahr übernehmen“ nimmt sie mit.
  Beim Aufteilen einer Rechnung bekommt jeder Teil die Notiz; eine spätere Änderung gilt nur für den bearbeiteten Teil.
  In Abrechnung, Anschreiben, Exporten und Steuer erscheint sie nicht.
- Nicht umlagefähige Kosten beim Buchen einer Wohnung zuordnen ([#932](https://github.com/speedone/mietfuchs/issues/932)):
  Im Eingang steht bei einer Zeile „Nicht umlagefähig“ oder „Entnahme Erhaltungsrücklage“ unter dem Umlageschlüssel das
  Feld „Betrifft (für die Steuer)“ mit „das ganze Gebäude (nach Fläche)“ als Vorgabe und den Einheiten des Objekts (Zimmer unter ihrer
  Wohnung), ebenso im Fenster „Eine Position aus allen Zeilen anlegen“. Gebucht wird dasselbe wie im Kostenformular, und
  „Kosten je Wohnung“ zeigt die Position gleich bei der gewählten Wohnung; die Position muss danach nicht mehr auf der
  Seite Kosten geöffnet werden. Umlagefähige Kosten verteilt weiter der Umlageschlüssel. Ohne Wahl bleibt alles wie bisher.
- Notizen zum Lesen ([#886](https://github.com/speedone/mietfuchs/issues/886)): „Notiz lesen“ in der Zeile eines
  Mietverhältnisses (Stammdaten) öffnet dessen Notiz ohne Formular, ebenso bei einer Notiz in den Unterlagen; in der Akte
  steht sie lesbar. „Bearbeiten“ ist jeweils ein eigener Knopf und beginnt im Notizfeld.

### Geändert

- Steuer (Anlage V) mit Umsatzsteuer ([#884](https://github.com/speedone/mietfuchs/issues/884)): Bei Vermietung mit
  Option zur Umsatzsteuer steht die im Jahr vereinnahmte Umsatzsteuer jetzt als eigene Zeile „Vereinnahmte
  Umsatzsteuer“ der Einnahmen (2025: Zeile 27), Mieten, Umlagen, Nachzahlungen und Mieten früherer Jahre ohne sie, im
  Ist und im Soll; die Summe der Einnahmen bleibt gleich. Einnahmen.csv im Steuer-ZIP hat dann eine eigene Spalte. Der
  Hinweis nennt, was Mietfuchs nicht kennt: vom Finanzamt erstattete und an das Finanzamt gezahlte Umsatzsteuer und die
  abziehbare Vorsteuer in den Werbungskosten. Ohne Umsatzsteuer ändert sich nichts.
- Mietverhältnis bei Einheiten anderer Art ([#881](https://github.com/speedone/mietfuchs/issues/881),
  [#882](https://github.com/speedone/mietfuchs/issues/882)): Das Feld „Wohnung“, seine Meldung, die Rückfrage zur
  Überschneidung, der Satz zu den Dokumenten beim Löschen und die Akte nennen die Einheit nach ihrer Art am Einzug
  („Gewerbeeinheit“, „Stellplatz“, „Lager“); ist noch keine gewählt und hat das Objekt Einheiten anderer Art, „Einheit“.
  Ohne gewählte Art bleibt es bei „Wohnung“. Bei „Mieter heizt selbst“ nennen Auswahl und Erklärung jetzt auch Strom und
  die Wärmepumpe, und ein Satz sagt, dass bei einer Heizung mit Strom keine CO₂-Kosten aufzuteilen sind (§ 2 Abs. 1 und 2
  CO2KostAufG, Anlage 1 BEHG).
- Einheiten anderer Art auch außerhalb des Mietverhältnisses ([#881](https://github.com/speedone/mietfuchs/issues/881),
  [#882](https://github.com/speedone/mietfuchs/issues/882), [#890](https://github.com/speedone/mietfuchs/issues/890)):
  Mieterwechsel (Zähler, Leerstand, Heizung des Nachmieters), Knöpfe, Formular, Mitteilungen und Rückfragen der Einheiten
  (Löschen, Verschieben), der Stellplatz am Mietverhältnis („Mit der Gewerbeeinheit vermietet …“, die Hinweise zur
  Mieterhöhung) und die leere Wahl beim Heizkostenverteiler nennen die Einheit nach ihrer Art. Die Karte „Heizung“ sagt
  „Jede Gewerbeeinheit hat eine eigene Heizung“ bzw. „Jede Einheit …“ (ebenso die Frage nach dem Vertrag und der Hinweis
  der Abrechnung, der beides zitiert), und heizen die Mieter gemischt selbst, nennt sie
  auch Strom. Ein Mietverhältnis an einem Stellplatz oder Lager ohne Fläche fragt nicht mehr nach „Heizung und
  Warmwasser“, denn die Abrechnung lässt diese Einheit bei den Heizkosten ohnehin außen vor; gespeichert wird dasselbe wie
  bisher. Ohne gewählte Art bleiben die Texte wie bisher; nur „Brennstoff, Wärme oder Strom“ bei Mietern, die gemischt
  selbst heizen, gilt für alle.
- Guthaben nach dem Auszug im Anschreiben ([#903](https://github.com/speedone/mietfuchs/issues/903)): Ist beim
  Mietverhältnis eine gültige IBAN hinterlegt, nennt der Satz deren letzte vier Stellen und bittet nur um Nachricht, falls der
  Betrag auf ein anderes Konto gehen soll, wie der Brief zur Kaution; ohne IBAN bittet er wie bisher um die
  Bankverbindung. Die ganze IBAN steht nie im Brief. Eigene Texte und abgeschlossene Abrechnungen bleiben, wie sie sind;
  in eigene Texte lässt sich der Satz mit dem Platzhalter {BankverbindungMieter} übernehmen.
- Kaution im Anschreiben ([#897](https://github.com/speedone/mietfuchs/issues/897)): Ist das Mietverhältnis beendet und
  liegt laut den Buchungen unter „Mehr“ bei „Kaution führen“ noch eine Kaution in Geld bei Ihnen, steht im Anschreiben der Abrechnung nach dem Ergebnis
  „Über Ihre Kaution wird gesondert abgerechnet.“ (Platzhalter {Kaution}). Ohne Buchungen zählt der Kautionsstatus am
  Mietverhältnis, „erhalten“ oder „teilweise erhalten“. Der Satz entfällt, sobald Sie die Rückzahlung buchen oder, ohne
  Buchungen, den Kautionsstatus „zurückgezahlt“ wählen. Zu Verrechnung oder Einbehalt sagt der Brief
  nichts, denn ob die Kaution die Nachzahlung sichert, hängt am Mietvertrag. Bei verpfändetem Sparbuch, Bürgschaft,
  laufenden Mietverhältnissen und einem Ende am oder nach dem Übergang eines verkauften oder übertragenen Objekts (die
  Kaution kann auf den Erwerber übergegangen sein) bleibt der Brief unverändert, ebenso eigene Texte und abgeschlossene Abrechnungen.
- Schäden und Arbeiten in den Unterlagen ([#892](https://github.com/speedone/mietfuchs/issues/892)): Ein gespeicherter
  Schaden und eine Arbeit stehen jetzt im Ordner der Wohnung bzw. des Hauses, auch wenn noch kein Dokument daran hängt.
  Ein Schaden, der ein Mietverhältnis betrifft, steht zusätzlich im Ordner des Mieters unter „Schäden“ und geht nach dem
  Auszug mit ihm unter die früheren Mieter; im Ordner der Wohnung bleibt er. „Schaden öffnen“ bzw. „Arbeit öffnen“ führt
  von dort zu „Ausstattung & Wartung“.
- Betriebsstrom der Heizung ([#891](https://github.com/speedone/mietfuchs/issues/891)): Die Karte „Betriebsstrom“ auf
  der Seite Heizkosten merkt sich die Schätzung an der Heizanlage. In der nächsten Heizperiode sind die Geräte schon
  eingetragen, neu kommen nur die Heiztage. Eine gebuchte Heizperiode öffnet mit ihren Angaben; ändern Sie etwas, ändert
  „Betriebsstrom und Abzug auf … ändern“ die vorhandenen Positionen, statt sie ein zweites Mal anzulegen. Ist eine
  Heizperiode schon von früher gebucht, bietet die Rückfrage „Vorhandene Buchung ändern“ an. Positionen in einer
  abgeschlossenen Abrechnung bleiben unverändert. Wer die Karte nicht benutzt, merkt nichts.

### Behoben

- Rechnung mit Umsatzsteuer und offenen Vorauszahlungen ([#966](https://github.com/speedone/mietfuchs/issues/966)):
  Die Rechnung zieht nur die gezahlten Vorauszahlungen ab und kann deshalb einen Betrag zur Zahlung ausweisen, während das
  Anschreiben mit den geschuldeten rechnet und ein Guthaben nennt. Die Rechnung forderte dann zur Überweisung auf. Jetzt
  nennt sie in diesem Fall kein Konto zur Zahlung, in jeder Fassung (E-Rechnung und ihre lesbare PDF, ebenso die
  Rechnung bis 250,00 € ohne E-Rechnung), und die Zahlungsbedingungen sagen „Zur Zahlung beachten Sie bitte das
  Anschreiben der Abrechnung.“ Der ausgewiesene Betrag bleibt, wie er ist. Schon ausgestellte Rechnungen bleiben, wie sie
  sind.
- Umsatzsteuer: Vorauszahlungen vor dem Beginn des Mietkontos ([#929](https://github.com/speedone/mietfuchs/issues/929)):
  Begann das Mietkonto eines Mieters erst im Laufe des Jahres (Dauerauftrag zum Monatsende, Erfassung ab Juni), nahm die
  Rechnung alle Vorauszahlungen des Jahres als nicht gezahlt an und setzte sie nicht ab. Monate, die das Mietkonto nicht
  führt, gelten jetzt laut Staffel als gezahlt; ein Hinweis nennt Monate und Betrag.
- Umsatzsteuer: offene Steuer ohne offenen Betrag ([#934](https://github.com/speedone/mietfuchs/issues/934)): Hatte die
  Staffel der Vorauszahlung eine Stufe unter 0 und zahlte der Mieter im Jahr mehr als das Soll, stand in der Abrechnung
  bei offen 0,00 € eine offene Umsatzsteuer von wenigen Cent. Gilt im Jahr eine Behandlung, ist jetzt bei nichts offen auch
  keine Steuer offen; die Vorauszahlung zählt mit der Steuer ihres Solls. Liegen steuerfreie und steuerpflichtige Monate im
  Jahr und gleicht eine Gutschrift in einem steuerfreien Monat einen Fehlbetrag in einem steuerpflichtigen aus, bleibt die
  nicht gezahlte Steuer offen, und ein neuer Hinweis erklärt, warum (§ 14 Abs. 5 Satz 2 UStG). Ist zu einer Abrechnung mit
  genau diesem Cent-Betrag schon eine Rechnung ausgestellt, gilt das neu gerechnete Papier als abweichend von ihr.
- Umsatzsteuer: Jahreskorrektur der Vorauszahlungen ([#935](https://github.com/speedone/mietfuchs/issues/935)): Trug man
  mit „✎ anpassen“ denselben Betrag ein, den die Abrechnung ohne Korrektur als gezahlt ansetzt, ergab sich in Jahren mit
  steuerfreien und steuerpflichtigen Monaten eine andere abgesetzte Steuer und damit ein anderer Zahlbetrag der Rechnung
  (etwa 482,03 statt 456,00 €). Die Korrektur deckt jetzt zuerst die im Mietkonto erfassten Zahlungen mit ihrer Steuer; der
  Rest folgt den Monaten vor dem Beginn des Mietkontos im Verhältnis ihres Solls. So folgt die Steuer einer Korrektur jetzt
  diesen Monaten: Steuerfrei bis Juni und Mietkonto ab Juni ergibt eine Korrektur über 4.100,00 € die Steuer der erfassten
  Monate (342,00 €), das Mehr bleibt ohne Steuer. Gilt im Jahr eine Behandlung und erreicht die Korrektur das Soll, zählt sie
  mit der Steuer des Solls. Was eine Korrektur über das Gezahlte hinaus nennt, trägt höchstens den Steueranteil eines
  Monats (bei 19 % zuzüglich 19/119), auch wenn eine Gutschrift in steuerfreien Monaten das Soll drückt; eine Korrektur
  über 0,00 € hat keine Steuer.
  Ist zu einer solchen Abrechnung schon eine Rechnung ausgestellt, gilt das neu gerechnete Papier als abweichend von ihr.
- Umsatzsteuer und Rückzahlung ([#916](https://github.com/speedone/mietfuchs/issues/916)): Stand in einem Jahr als einzige
  Mietbuchung eine Rückzahlung an den Mieter, galt das Mietkonto als geführt. Bei einem Mieter mit Umsatzsteuer standen
  dann alle Vorauszahlungen des Jahres offen, und die Rechnung zog sie nicht ab. Das Mietkonto gilt jetzt nur als geführt,
  wenn die Erfassung mit einer Mietzahlung über 0 spätestens in diesem Jahr begonnen hat.
- Umsatzsteuer an der Kostenposition ([#889](https://github.com/speedone/mietfuchs/issues/889)): Wer mit Umsatzsteuer
  vermietet, liest am Feld „Betrag €“, dass der Betrag brutto gemeint ist und ein Beleg ohne Umsatzsteuer mit seinem
  Betrag gilt. Die Kostenliste nennt unter dem Betrag die darin enthaltene Umsatzsteuer, und solange Positionen ohne
  Angabe sind, nennt das Formular den Weg über „Umsatzsteuer nachtragen …“.
- Mietkonto: Zahlung, die einen früheren Monat nennt ([#911](https://github.com/speedone/mietfuchs/issues/911)): Nannte
  die erste erfasste Mietzahlung eines Mietverhältnisses im Verwendungszweck den Vormonat, etwa „Miete Januar“ am 10.02.,
  tilgte sie still den Februar; wurde der Februar dann erfasst, auch über „Monate als bezahlt erfassen“, stand ein
  falsches Guthaben von einer Monatsmiete im Mietkonto. Das Konto dieses Mietverhältnisses beginnt jetzt mit dem
  genannten Monat. Bei bestehenden Daten mit genau diesem Fall ist danach der genannte Monat bezahlt und der folgende
  offen, solange seine Zahlung nicht erfasst ist; er lässt sich mit „Monate als bezahlt erfassen“ nachtragen.
- Mietkonto: erste Zahlung zum Monatsende für den Folgemonat ([#913](https://github.com/speedone/mietfuchs/issues/913)):
  Kam die erste erfasste Mietzahlung eines Mietverhältnisses in den letzten Tagen des Monats und nannte im
  Verwendungszweck den Folgemonat, etwa „Miete Februar“ am 28.01., stand der Januar als Rückstand da, obwohl nur seine
  Zahlung nicht erfasst war. Jetzt beginnt das Konto mit dem Februar, und der Januar gilt als nicht erfasst, wie bisher
  schon ohne Monat im Verwendungszweck. Das gilt nur für eine Zahlung in den letzten Tagen des Monats, wie beim
  Dauerauftrag; eine frühere Zahlung für den Folgemonat lässt den Januar offen. Wurde der Monat nach einer
  Zahlungserinnerung nachgezahlt, tragen Sie an dieser Zahlung den Monat ein.
- Mietkonto: Rückzahlung vor der ersten Mietzahlung ([#914](https://github.com/speedone/mietfuchs/issues/914)): War
  die früheste Buchung eines Objekts eine Rückzahlung an einen Mieter, begann das Mietkonto mit ihrem Monat, und alle
  Monate bis zur ersten erfassten Miete standen als Rückstand offen, auch in der Zahlungserinnerung. Den Beginn bestimmen
  jetzt nur Mietzahlungen; die Rückzahlung bleibt im Saldo.
- Mietkonto: Dauerauftrag zum Monatsende bei mehreren Mietern ([#925](https://github.com/speedone/mietfuchs/issues/925)):
  War die früheste erfasste Mietzahlung im Objekt die Miete eines Mieters für den Folgemonat, überwiesen Ende Dezember,
  standen die übrigen Mieter für Dezember mit einem Rückstand da, obwohl für sie nichts erfasst war. Der Dezember gilt
  jetzt im ganzen Objekt als nicht erfasst.
- „Monate als bezahlt erfassen“ bei Monaten vor der ersten erfassten Zahlung ([#888](https://github.com/speedone/mietfuchs/issues/888)):
  Wurden Mieten anfangs bar oder über ein anderes Konto bezahlt und erst die späteren Überweisungen erfasst, tilgen
  Überweisungen ohne Monat im Verwendungszweck die ältesten Monate, und das Fenster meldete „ist nichts offen“. Es nennt
  diese Monate jetzt und erfasst sie mit dem Häkchen „Auch Monate vor der ersten erfassten Zahlung erfassen“; die
  späteren Zahlungen gelten danach wieder den späteren Monaten.
- „Monate als bezahlt erfassen“ mit einer Rückzahlung davor ([#918](https://github.com/speedone/mietfuchs/issues/918)):
  Lag eine Rückzahlung an den Mieter vor dem bisherigen Beginn des Mietkontos, rückte sie mit den nachgetragenen Monaten
  ins Konto, und der Rückstand stieg um ihren Betrag, ohne dass die Vorschau es nannte. Die Vorschau nennt das
  Mietverhältnis jetzt mit dem Rückstand vorher und nachher.
- Monate als bezahlt erfassen mit Vergütung für Hauswarttätigkeiten ([#922](https://github.com/speedone/mietfuchs/issues/922),
  [#923](https://github.com/speedone/mietfuchs/issues/923)): Lässt das Erfassen Monate mitzählen, deren Miete mit der
  Vergütung verrechnet wird, legt es nur noch an, was nach der Verrechnung fehlt. Bisher buchte es die volle Miete, und
  danach stand ein Guthaben in Höhe der Verrechnung im Mietkonto und zu viel zugeflossene Miete in der Steuerübersicht.
  Die Vorschau nennt bei anderen Mietverhältnissen mit Vergütung den Rückstand, den das Mietkonto danach zeigt.
- Vergütung für Hauswarttätigkeiten über der Miete ([#915](https://github.com/speedone/mietfuchs/issues/915)): Deckt die
  Vergütung die ganze Miete eines Monats, war nichts zu überweisen und nichts zu erfassen. Lagen solche Monate vor der
  ersten erfassten Zahlung im Objekt, fehlte ihre Miete in der Steuerübersicht (Zeilen 15 und 20 der Anlage V zu
  niedrig), und das Mietkonto zeigte sie als „nicht erfasst“; wessen Vergütung die Miete immer übersteigt, hatte ohne
  andere erfasste Zahlung im Objekt gar keine Einnahmen. Diese Monate gelten jetzt als durch Verrechnung bezahlt.
- Steuerübersicht mit Vergütung für Hauswarttätigkeiten ([#924](https://github.com/speedone/mietfuchs/issues/924)): Die
  mit der Miete verrechnete Vergütung zählt jetzt in jedem Monat als zugeflossene Miete, auch vor dem Beginn der
  Erfassung im Mietkonto. Bisher hingen die Einnahmen eines Mieters davon ab, ob und wann ein anderer Mieter im Objekt
  eine Zahlung erfasst hatte: Bei Kaltmiete 500 € und einer Verrechnung von Januar bis März 500 €, ab April 400 €
  nannte die Steuer 1.500 €, 400 € oder 5.100 €, richtig sind in jedem Fall 5.100 €. Das Mietkonto bleibt unverändert.
- Kosten: Ein geleertes Feld „davon §35a-Lohn“ oder „Rechnungssteller“ bleibt beim Speichern leer
  ([#931](https://github.com/speedone/mietfuchs/issues/931)). Bisher schickte das Formular ein leeres Feld gar nicht mit,
  und die Position behielt den alten Wert, etwa einen beim Einbuchen eines Belegs übernommenen Lohnanteil, der dann in
  der Abrechnung und der Bescheinigung nach § 35a EStG stand. Dasselbe galt für eine geleerte Zählernummer.
- Personenzahl bei Einheiten ohne Wohnzweck ([#880](https://github.com/speedone/mietfuchs/issues/880)): Die Einheit fragt bei
  der Art „Gewerbe“ keine Personen, das Mietverhältnis verlangte die Personenzahl trotzdem. Bei Gewerbe, Stellplatz und
  Lager (Art am Einzug) ist sie im Mietverhältnis, beim Mieterwechsel und beim Einlesen aus einer Tabelle keine Pflicht
  mehr; leer gelassen gilt 0 wie bisher die Eingabe 0, Kosten nach Personen trägt die Einheit dann nicht. Bei Wohnungen
  und ohne gewählte Art bleibt sie Pflicht. Die Abrechnung warnt bei einer solchen Einheit mit Fläche nicht mehr
  „Personenzahl fehlt“, sondern nennt als Hinweis, dass sie bei Kosten nach Personen nichts trägt.
- Kontoauszug ([#890](https://github.com/speedone/mietfuchs/issues/890)): Hängt ein Stellplatz als eigener Posten am
  Mietverhältnis und überweist der Mieter ihn getrennt, ist ein Eingang genau in Höhe der Stellplatzmiete oder genau
  in Höhe des Solls ohne sie jetzt grün (mit Umsatzsteuer, wenn das Soll sie trägt) und fällt unter „Alle grünen
  übernehmen“; der Grund nennt den Teil. Bisher stand er gelb, weil nur die ganze Monatsmiete passte. Gebucht wird er
  wie bisher als Miete; andere Teilbeträge bleiben gelb.
- Betriebsstrom ([#891](https://github.com/speedone/mietfuchs/issues/891)): Eine hinzugefügte Gerätezeile in der Karte
  „Betriebsstrom“ lässt sich wieder mit „Entfernen“ herausnehmen; die Schätzung rechnet ohne sie. Die einzige Zeile
  bleibt stehen.
- Abrechnung ([#894](https://github.com/speedone/mietfuchs/issues/894)): In der Spalte des Schlüssels bricht die Einheit
  nicht mehr allein in eine neue Zeile um („60 von 560“ und „m²“); Zahl und Einheit bleiben am Bildschirm und im Druck
  zusammen. Gespeicherte Texte und Exporte bleiben unverändert.
- Wasser/Abwasser ([#895](https://github.com/speedone/mietfuchs/issues/895)): Positionen, die erkennbar verschiedene
  Leistungen nennen, etwa Schmutz- oder Niederschlagswasser nach Fläche und Frisch- oder Kaltwasser nach Zähler, lösen
  nicht mehr die Rückfrage „schon erfasst …“ aus, auch wenn beide vom selben Versorger kommen. Gleicher Betrag, ähnliche
  Beschreibung und dieselbe Leistung fragen weiter, ebenso die Schätzung aus dem Vorjahr gegen die Rechnung.

## [0.22.0] – 2026-12-07
### Hinzugefügt

- Unterlagen und Dokumentenablage ([#802](https://github.com/speedone/mietfuchs/issues/802)): Neue Seite „Unterlagen“ unter
  „Einrichten“ und eine Akte je Mietverhältnis (Stammdaten, „Mehr“ → „Akte (Dokumente)“, mit dem Stand der Kaution) für
  Mietverträge, Nachträge, Kündigungen, Übergabeprotokolle, Schreiben, Nachweise, Fotos und Notizen ohne Datei. Die Dateien liegen im Datenordner
  unter `dokumente/`, kommen ins Backup und mit beim Umzug ins Programmfenster; gelöschte liegen zwölf
  Monate im Papierkorb, der Verlauf nimmt Ablegen, Ändern und Löschen zurück. Dokumente ehemaliger Mieter sind auf der
  Seite ausgeblendet, bis Sie sie zeigen lassen. „Belege für die Steuer“ nimmt mit dem Haken „Verträge und Dokumente
  mitnehmen“ alles, was im Jahr gilt (Ordner „00 Dauerunterlagen“: Verträge der Mietverhältnisse des Jahres, Kaufvertrag,
  Darlehen, Versicherung), die dafür vorgesehenen übrigen Dokumente des Jahres nach Art (Bescheide, Rechnungen,
  Weitere Dokumente) und eine Liste `Dokumente.csv` mit. Ein Dokument ist nie ein Beleg der Kosten; heißt eine
  Datei wie eine Rechnung, verweist das Fenster auf den Eingang. Neu im Lexikon: „Dokumente und Aufbewahrung“.
- Ausstattung & Wartung ([#801](https://github.com/speedone/mietfuchs/issues/801)): Neue Seite „Ausstattung & Wartung“ unter
  „Einrichten“ mit drei Reitern: „Anstehend“, „Geräte“ und „Erledigt & Schäden“. Im Reiter „Geräte“ steht je Bereich (ganzes Haus, bei einer Eigentumswohnung „Gemeinschaftseigentum“, jede Wohnung), was
  eingebaut ist: Art (darunter „Bad/Sanitär“, „Küche“, „Feuerstätte/Ofen“), Anzahl, „Eingebaut seit“ (ein Jahr genügt), Hersteller, Modell, Zustand, Eigentum (gekauft, gemietet, vom Mieter eingebaut), Zuständigkeit und bei Heizung,
  Therme und Wärmepumpe die Heizanlage. „Erneuern“ legt das neue Gerät an und hält das alte als ausgebaut fest, die Zeile
  nennt den Verlauf („seit 2016, erneuert 01.03.2025“); Ausgebautes steht erst auf Wunsch da. „+ Rauchwarnmelder für alle
  Wohnungen anlegen“ nimmt die Anzahl je Wohnung in einem Schritt auf und nennt, was das Landesrecht des Objekts verlangt.
  Beim Anlegen fragt Mietfuchs je Prüfung, wann sie zuletzt stattfand (leer heißt unbekannt); die Fragen, die über Prüfungen entscheiden, stehen
  offen im Fenster, und „Mindestens 6 Wohnungen?“ bzw. „Mehr als 2 Wohnungen?“ beantworten die angelegten Wohnungen
  (überschreibbar). Ohne Wohnungen führt die Seite zuerst zu „Wohnung anlegen“. Unter jeder Wohnung stehen ihre Zähler zur Ansicht. Im Fenster „Mieterhöhung“ steht die Ausstattung der Wohnung; vom
  Mieter Eingebautes ohne Erstattung lässt sich als Merkmal eintragen, das bei der Vergleichsmiete außer Betracht bleibt.
  Verlauf, Rückgängig und Backup nehmen die Ausstattung mit. Die Anleitung „Rauchwarnmelder erfassen, warten, umlegen“
  führt vom Anlegen bis zur Umlage.
- Abrechnung mit Umsatzsteuer für Gewerbe ([#316](https://github.com/speedone/mietfuchs/issues/316)): Wer einen Laden,
  eine Praxis oder ein Büro mit Option zur Umsatzsteuer vermietet, rechnet ihn jetzt in Mietfuchs ab; wer nur Wohnungen
  vermietet, merkt davon nichts.
  - Art der Einheit ([#697](https://github.com/speedone/mietfuchs/issues/697)): An jeder Einheit lässt sich angeben, ob
    sie Wohnung, Gewerbe (Laden, Praxis, Büro), Stellplatz oder Garage oder Lager oder Keller ist, bei einem Umbau ab
    einem Tag; ohne Angabe bleibt alles wie bisher. Für Gewerbe, Stellplatz und Lager gelten die Regeln für Wohnraum
    nicht: keine Mieterhöhung nach BGB („Gilt nicht für diese Einheit“), keine Grenze der Kaution, Anpassung der
    Vorauszahlung „nach Ihrem Vertrag“, die Abrechnungsfrist als Anhalt statt als Frist, keine Bescheinigung nach
    § 35a EStG; bei Gewerbe heißt die Fläche Nutzfläche. Die Kostenart „Sonstige, nur Gewerbe laut Vertrag“ verteilt
    Kosten, die nur der Gewerbemietvertrag umlegt, etwa die Verwaltung, nur auf Gewerbeeinheiten, bei einem Umbau im
    Zeitraum nur für die Tage als Gewerbe.
  - Angaben: Am Mietverhältnis einer Gewerbeeinheit fragt Mietfuchs, ob Umsatzsteuer vereinbart ist und ab wann, ob der
    Mieter die Räume für Geschäfte mit Vorsteuerabzug nutzt (je Jahr bestätigt, das Cockpit erinnert), ob die Steuer
    zur Miete hinzukommt, ob der Mietvertrag eine Rechnung über die Vorauszahlungen ist und, wenn sie endet, aus welchem
    Grund. Als Kleinunternehmer fragt Mietfuchs vorher nach (§ 19 Abs. 1 Satz 2 UStG). Die Einstellungen und auf Wunsch
    das Objekt (etwa ein Haus, das Sie mit anderen gemeinsam besitzen) führen Status, Steuernummer und USt-IdNr. An der
    Kostenposition stehen die darin enthaltene Umsatzsteuer und das Rechnungsdatum, bei Müll, Straßenreinigung und
    Wasser mit der Frage, ob Bescheid oder Rechnung Umsatzsteuer ausweist; „Umsatzsteuer nachtragen …“ auf der Seite
    Kosten trägt sie für alle Positionen eines Zeitraums auf einmal ein, und aus einer E-Rechnung übernimmt der Eingang
    sie selbst. Beim Aufteilen einer Rechnung geht die Steuer centgenau mit, die Übernahme aus dem Vorjahr nimmt sie
    nicht mit. „Beträge auf netto umstellen …“ stellt brutto erfasste Mieten und Vorauszahlungen ab dem Monat der
    Umsatzsteuer in einem Schritt um; frühere Monate und abgeschlossene Abrechnungen bleiben, und das Cockpit erinnert,
    solange etwas umzustellen ist.
  - Rechnen: Das Mietkonto führt das Soll mit Umsatzsteuer und nennt „davon Umsatzsteuer“. Die Abrechnung legt die
    Kosten netto um, schlägt die Steuer einmal je Satz auf die Summe und setzt die Vorauszahlungen mit ihrer Steuer ab,
    wenn der Mietvertrag sie als Rechnung ausweist. Ist die Steuer nicht als Zuschlag vereinbart, rechnet Mietfuchs sie
    aus dem vereinbarten Betrag heraus. Auch die getrennte Heizkostenabrechnung, Einzelbeträge eines Messdienstes,
    Brennstoffvorrat, Überträge und CO₂-Abzug tragen ihre Steuer. Wo die Option nicht trägt (Kleinunternehmer, Einheit
    kein Gewerbe, Nutzung nicht bestätigt oder nur für einen Teil der Räume), rechnet Mietfuchs ohne Umsatzsteuer und
    nennt den Betrag, der sonst angefallen wäre. Der Vorschlag der neuen Vorauszahlung steht netto, wenn die Beträge
    netto erfasst sind und die Steuer hinzukommt.
  - Rechnung: Beim Abschluss stellt Mietfuchs die Abrechnung als Rechnung mit Nummer aus, über 250 € als E-Rechnung
    (XML im Kernformat nach EN 16931) mit lesbarer PDF, eine getrennte Heizkostenabrechnung als eigene Rechnung.
    „Rechnung als ZIP herunterladen“ liefert beide Dateien. Schon vor dem Abschluss sagt die Seite Abrechnung, wenn die
    Rechnung warten würde; fehlt eine Angabe wie die Steuernummer, läuft der Abschluss trotzdem, und „Rechnung
    ausstellen“ holt es nach. „Demnächst fällig“ und der Kalender erinnern an die Frist von sechs Monaten.
    Ausgestellte Rechnungen liegen bis zum 31.12. des achten Jahres gesperrt in den Unterlagen; Rückgängig, Backup,
    Vorversion und Umzug holen sie zurück, wie sie ausgestellt wurden.
  - Berichtigung: Wird eine Abrechnung mit anderen Zahlen neu abgeschlossen, stellt Mietfuchs eine Berichtigung mit
    Bezug auf die erste Rechnung aus. Fallen die Voraussetzungen beim Mieter weg, sofort; nach Rücknahme der Option oder
    bei einer falsch eingetragenen Option erst, wenn der Tag der Zustimmung des Finanzamts eingetragen ist, bis dahin
    mit einer Warnung, auch im Cockpit. Geht die Umsatzsteuer aus den Vorauszahlungen zurück, steht sie als Guthaben im
    Mietkonto, und das Anschreiben zur Berichtigung nennt sie.
  - Auswertung: CSV und JSON der Abrechnung nennen Netto, Steuer und Rechnungsnummer (die CSV „Ergebnis je Mieter“ mit
    neun neuen Spalten am Ende, Form in docs/daten-backup.md), der Vergleich nennt Abweichungen in der Steuer und die zu
    berichtigende Rechnung, und die Steuerseite nennt die im Jahr vereinnahmte Umsatzsteuer.
  - Hilfe: Das Lexikon erklärt Option, Bestätigung je Jahr, Rechnung über die Vorauszahlungen, Steuer der Nachzahlung,
    enthaltene Umsatzsteuer der Kosten, Gebühren der Gemeinde, Rechnungsnummer, Berichtigung, Ende der Option, E-Rechnung
    für die Abrechnung 2026 und ihre Frist, Aufbewahrung, Stellplatz im selben Gebäudekomplex, Nutzungsentschädigung und
    Steuerschuld des Leistungsempfängers, jeweils mit Quelle. Die neue Anleitung „Haus mit Laden, Praxis oder Büro“
    zeigt das gemischt genutzte Haus, „Laden mit Umsatzsteuer abrechnen“ den Weg mit Option Schritt für Schritt und was
    Mietfuchs nicht kann: die Umsatzsteuer in der Anlage V trennen, die Voranmeldung, die Umsatzsteuer eines
    Stellplatzes, eine Option nur für einen Teil der Räume, den Vorwegabzug, Dauer- und Restrechnung.
  - Umlage bei Gewerbe, Stellplatz oder Lager: Für diese Mietverhältnisse stützen sich die Hinweise zu nicht
    vereinbarten und zu unbeantworteten sonstigen Betriebskosten auf den Mietvertrag (BGH XII ZR 120/18) statt auf
    § 556 BGB und die Betriebskostenverordnung, die nur für Wohnraum gelten. An der Kostenposition nennen die Sätze zur
    Vereinbarung die Regel für Wohnungen, für Gewerbe, Stellplatz oder Lager oder für beide; das Lexikon erklärt sie
    unter „Nebenkosten bei Gewerbe, Stellplatz oder Lager“.
- Unterlagen: Belegnummer, Dauerunterlagen und Ordner ([#802](https://github.com/speedone/mietfuchs/issues/802)): Jedes Dokument und jeder Beleg an
  einer Kostenposition bekommt eine fortlaufende Belegnummer (`0142`), die sich nie ändert; vorhandene werden nach dem
  Tag des Ablegens nummeriert. Arten sind auch Kaufvertrag, Grundbuchauszug, Teilungserklärung, Darlehensvertrag,
  Energieausweis, Bescheid. Verträge, Versicherung, Kaufvertrag und Ähnliches gelten dauerhaft und kommen in jedes Jahr,
  in dem sie gelten. Eigene Ordner an Objekt, Wohnung, Mietverhältnis, Gerät, Schaden oder ganz oben; verschiebt man
  etwas so, dass es zu einem anderen Mietverhältnis gehört, fragt Mietfuchs nach. Wer ein Mietverhältnis oder eine
  Wohnung löscht, verliert die Unterlagen nicht: Sie bleiben zusammen in einem Ordner „(gelöscht)“; auf Wunsch gehen sie
  mit, außer was gesperrt oder aufzubewahren ist. Jeder Ordner lässt sich mit Inhaltsverzeichnis als ZIP herunterladen,
  die Dateien darin heißen nach Datum, Art, Bezug, Titel, Betrag und Nummer.
- Seite „Unterlagen“ ([#802](https://github.com/speedone/mietfuchs/issues/802)): Die Seite „Unterlagen“ zeigt
  links einen Baum je Objekt mit Haus allgemein, Wohnungen, Mietverhältnissen, Ausstattung, Schäden,
  Arbeiten und eigenen Ordnern, rechts den Inhalt mit Pfad, Belegnummer und „Als ZIP“. Dateien lassen sich in jeden Ordner
  ziehen; die Suche findet auch Belegnummer und Betrag; die Ansichten „Nach Jahr“ (mit den Dauerunterlagen, die im Jahr
  gelten) und „Nach Art“ gelten über alle Objekte und lassen sich als ZIP herunterladen. Am Dokument lassen sich „Gilt
  dauerhaft“ und „Gilt bis“ einstellen. Beim Löschen eines Mietverhältnisses oder einer Wohnung fragen die Stammdaten,
  ob die Dokumente bleiben oder mitgehen. Neue Anleitung: „Unterlagen ablegen und an den Steuerberater geben“. Warten im Eingang
  noch Dateien, sagt es die Seite oben und springt mit „Zum Eingang“ dorthin.
- Sicht „Kann weg“ in den Unterlagen ([#802](https://github.com/speedone/mietfuchs/issues/802)): Ordner früherer Mieter
  erscheinen dort, sobald die Fristen abgelaufen sind, die Mietfuchs kennt (Rückgabe, Verjährung nach der letzten
  Abrechnung und der Kaution, Festsetzungsfrist der Steuer bis zum letzten Jahr mit Einnahmen, auch einer einbehaltenen
  Kaution) und ein selbst gesetztes „Aufbewahren bis“, nie mit offenem Posten, offener Kaution, Sperre oder einer
  Abrechnung ohne Versanddatum. Die Sicht listet nur; „Ordner als ZIP herunterladen“ und „Löschen …“ mit Rückfrage je
  Ordner. Mietfuchs löscht nichts von selbst.
- Objekte archivieren ([#802](https://github.com/speedone/mietfuchs/issues/802)): Ein verkauftes, übertragenes oder
  selbst bezogenes Objekt lässt sich in der Karte „Objekt“ mit „Archivieren …“ aus dem Alltag nehmen: Übergang von
  Nutzen und Lasten, Grund und beim Verkauf freiwillig der Tag des Kaufvertrags. Das Fenster nennt vorher, was offen
  bleibt (Abrechnungen mit Frist, Kaution, Belege, offene Posten, bei geführtem Mietkonto die unbezahlten Monate bis
  zum Übergang), dazu den Hinweis zu § 23 EStG und zum Rest des verteilten Erhaltungsaufwands. Bei „verkauft“ oder
  „übertragen“ nennt es jedes Mietverhältnis ohne Ende bis zum Übergang, mit „Mietverhältnis öffnen“ zum Eintragen des
  Mietendes (die Eingaben bleiben dabei stehen), jedes, das erst danach beginnt, und eine laufende Vergütung für
  Hauswarttätigkeiten mit Betrag: Ohne Mietende führen Mietkonto und Steuer Miete und Verrechnung auch danach weiter.
  Ein Mietende am Übergang fordert im Cockpit keine Kautionsabrechnung, die Kaution geht auf den Erwerber über. Danach fehlt das Objekt in den Auswahllisten (außer mit „Archivierte anzeigen“), und
  Erinnerungen nach dem Übergang entfallen; keine Zahl ändert sich, Steuer und Gesamtsicht kennzeichnen es.
  „Wiederherstellen“ holt es zurück.
- Abrechnungen und Schreiben beim Mieter ([#802](https://github.com/speedone/mietfuchs/issues/802)): Wer eine
  Abrechnung abschließt oder eine Mieterhöhung als versendet vermerkt, findet sie danach in den Unterlagen des
  Mietverhältnisses als Eintrag „von Mietfuchs“ mit Belegnummer; „Druckansicht“ öffnet sie, „PDF dazulegen …“ legt die
  gedruckte Fassung als Datei dazu. Im Steuer-ZIP steht der Eintrag im Inhaltsverzeichnis, mit PDF auch als Datei.
- Eingang für jede Datei ([#802](https://github.com/speedone/mietfuchs/issues/802)): Die Seite „Belege“ heißt jetzt
  „Eingang“ und nimmt jede Datei; ihre bisherige Ansicht „Ordner“ steht in den Unterlagen als „Nach Kostenart“. Was Mietfuchs am Namen oder Ordnerpfad als Vertrag, Protokoll, Schreiben oder Nachweis
  erkennt, wird nur gespeichert, geht an keine KI und steht unter „Dokumente bestätigen“ mit Art, Platz (Mieter oder
  Wohnung aus Namen und Pfad, sonst Haus allgemein) und Datum; „Passt“ bzw. „Alle bestätigen“ legt es in die Unterlagen,
  erst dann bekommt es seine Belegnummer. „Ist eine Rechnung oder ein Zählerfoto“ gibt es an die Auswertung zurück, „Ist
  keine Rechnung“ an einem Beleg ohne Position macht ihn zum Dokument. „Ordner einlesen …“ nimmt einen ganzen Ordner,
  mit „Ordner übernehmen“ entstehen seine Unterordner als eigene Ordner in den Unterlagen.
- Dokumente, Arbeiten und Schäden im Alltag ([#801](https://github.com/speedone/mietfuchs/issues/801),
  [#802](https://github.com/speedone/mietfuchs/issues/802)): Mehrere Dateien lassen sich auf einmal ablegen, je Datei ein
  Dokument mit gemeinsamer Art und gemeinsamem Bezug; Bilder werden Fotos. Scheitert eine Datei, sind die übrigen
  abgelegt, und die gescheiterte bleibt zum erneuten Versuch ausgewählt. Das Datum ist der Tag der Arbeit, der Tag, an dem
  der Schaden bemerkt wurde, oder ein eindeutiges Datum im Dateinamen, sonst heute. Die Fenster „Arbeit“ und „Schaden“
  nennen ihre Dokumente mit Link zum Öffnen und „+ Dokument anlegen“; das Fenster des Schadens öffnet seine Arbeiten und
  legt mit „+ Arbeit anlegen“ eine neue an; ungespeicherte Eingaben am Schaden werden dabei vorher gespeichert. Im
  Fenster „Arbeit“ führt „Rechnung erfassen“ in das gewohnte Formular „Neue Kostenposition“, vorbelegt (eine Reparatur
  nicht umlagefähig und der Wohnung zugeordnet, der Handwerker als Rechnungssteller; bei einer Arbeit der Gemeinschaft
  nichts davon, dort erfassen Sie nur Ihren Anteil aus deren Abrechnung) und im Abrechnungszeitraum, in dem die Arbeit
  liegt (ein Satz sagt den Wechsel); nach dem Speichern ist die Position mit der Arbeit verknüpft, auch eine aufgeteilte
  Rechnung mit allen Teilen, und „Zurück zur Arbeit“ bzw. „Zurück zum Schaden“ führt zurück. Hat die Versicherung
  erstattet, legt „Erstattung erfassen“ die Gutschrift auf demselben Weg an, im Abrechnungszeitraum des Eingangs. Bei einer Reparatur stehen
  nicht umlagefähige Positionen oben in der Auswahl. Im Fenster „Schaden“ nennt die Auswahl „Mietverhältnis“ ganze Namen
  (gekürzt nur an einer Wortgrenze), die Wohnung nur bei einem Schaden am Haus, und hat die Wohnung nur einen Mieter, ist
  er vorgewählt.
- Prüfungen und eigene Termine ([#801](https://github.com/speedone/mietfuchs/issues/801)): Die Seite „Ausstattung &
  Wartung“ beginnt mit dem Reiter „Anstehend“. Aus der Ausstattung und dem Land des Objekts nennt Mietfuchs die anstehenden
  Prüfungen, etwa Wartung der Rauchwarnmelder, Heizungsprüfung oder Hauptprüfung des Aufzugs, geordnet nach überfällig,
  den nächsten 90 Tagen und später, je mit Rechtsgrundlage; eine Empfehlung sagt ausdrücklich, dass sie keine
  gesetzliche Pflicht ist. Oben steht nur, was in den nächsten 90 Tagen ansteht oder wo eine Angabe fehlt; Späteres,
  Sache der Gemeinschaft oder der Mieter, Information und Ausgeschaltetes sind darunter eingeklappt. Gleiche Prüfungen mehrerer Wohnungen stehen in einer Zeile („Rauchwarnmelder: 6 Wohnungen“,
  aufklappbar), im Reiter wie in „Demnächst fällig“. Ist der Tag der letzten Prüfung unbekannt, steht sie ruhig unter
  „Datum der letzten Prüfung fehlt“ statt „überfällig seit 2012“, und das Cockpit nennt nur die Zahl der gesetzlichen
  Prüfungen ohne Datum in einer Zeile; eine Erstmessung nach
  einem Einbau vor mehr als einem Jahr gilt als vermutlich erledigt (Auslegung von Mietfuchs). Pflichten am
  Gemeinschaftseigentum stehen unter „Durch die Gemeinschaft“. Jede Zeile und jeder Eintrag im Cockpit hat „Erledigt
  eintragen“, das die Arbeit vorbelegt öffnet. Mit „Einstellen“ tragen Sie die letzte Prüfung, einen eigenen Abstand (bei einer gesetzlichen
  Frist nur kürzer), einen Termin laut Bescheid oder Prüfbuch und beim Aufzug den Fälligkeitsmonat ein oder schalten eine
  Prüfung mit Grund aus. Eigene Termine („+ Termin anlegen“) gelten für das Objekt, eine Wohnung, ein Gerät oder alle
  Objekte, auf Wunsch wiederkehrend; „Erledigt“ rückt sie weiter. Prüfungen und Termine stehen in „Demnächst fällig“
  im Cockpit, auch über alle Objekte (ein Termin für alle Objekte dort nur einmal), und springen an ihren Eintrag. Die
  Eichfrist eines Zählers steht wie bisher als Eichfrist dort, nicht doppelt.
- Erledigte Arbeiten und Kosten je Wohnung ([#801](https://github.com/speedone/mietfuchs/issues/801)): Erledigte
  Arbeiten stehen im Reiter „Erledigt & Schäden“ der Seite „Ausstattung & Wartung“, zusammen mit den Schäden nach Datum.
  Eine Arbeit (Prüfung, Wartung, Reparatur,
  Erneuerung, Einbau) hält Tag, Ort, Ausführenden und Notiz fest und verknüpft die Rechnung als bestehende
  Kostenposition; einen Betrag hat sie nicht, so zählt jeder Euro einmal. Erledigt eine Prüfung oder Wartung eine
  Prüfpflicht, gilt ihr Tag als letzte Prüfung; mit „Erledigt die Prüfung für:“ gilt das für alle gewählten Geräte
  einer Art auf einmal, etwa die Wartung aller Rauchwarnmelder durch eine Firma. An jedem Gerät und jeder Prüfung stehen im Menü „Mehr“ „Arbeit
  eintragen“ und „Dokument ablegen“; Dokumente können jetzt an einem Gerät oder einer Arbeit hängen. Die Karte „Kosten je
  Wohnung“ auf der Seite Kostenvergleich (Knopf „Kosten je Wohnung“ im Reiter „Erledigt & Schäden“) zeigt je Wohnung und für das ganze Haus, was im Kalenderjahr bezahlt wurde, getrennt nach Betriebskosten und Erhaltung,
  als Grafik mit Tabelle und als CSV-Datei (neues Exportformat, Form in docs/daten-backup.md). Zugeordnet wird einer
  Wohnung nur, was allein sie betrifft; nichts wird nach Fläche verteilt.
- Jahresplan und Steckbrief je Wohnung ([#801](https://github.com/speedone/mietfuchs/issues/801)): Im Reiter
  „Anstehend“ schaltet „Liste | Jahresplan“ auf einen Plan mit denselben Zeilen und den zwölf Monaten als Spalten:
  ein Punkt für fällig, ein Dreieck für überfällig (Farben wie in der Liste), ein Haken für eine eingetragene Arbeit. Ein Klick auf den Punkt öffnet
  „Erledigt eintragen“, auf den Haken die Arbeit; das Jahr blättert mit ‹ ›, und „Jahresplan drucken“ druckt den Plan
  auf eine A4-Seite quer, mit Objekt und Jahr. Die Wahl bleibt gespeichert, Voreinstellung ist die Liste. Im Reiter „Geräte“ klappt
  „Steckbrief“ an jeder Wohnung auf, was dort eingebaut ist, was als Nächstes ansteht (auch die Eichfrist der Zähler),
  die letzten Arbeiten und Schäden mit Kosten und „Zum Ordner der Wohnung“ in den Unterlagen.
- Umlageschlüssel „nach Anzahl der Geräte“ ([#801](https://github.com/speedone/mietfuchs/issues/801)): Sind unter
  „Ausstattung & Wartung“ Geräte an Wohnungen eingetragen, lässt sich eine Position nach ihrer Anzahl verteilen, etwa
  die Wartung der Rauchwarnmelder. Gezählt wird je Art und tagesgenau aus „Eingebaut seit“ und „Ausgebaut am“
  (Gerätetage); Leerstand trägt der Vermieter, Eigennutzung bleibt bei Ihnen. Rechenweg und Abrechnung nennen
  „3 von 12 Rauchwarnmeldern (1.095 von 4.380 Gerätetagen)“. Das Formular fragt, ob der Mietvertrag diese Verteilung
  vorsieht; ohne Vereinbarung gilt die Wohnfläche, und die Abrechnung nennt je Mieter den Betrag, den er kürzen kann.
  Nicht bei Heizkosten, nicht umlagefähigen Kosten und Einzelbeträgen; vom Mieter eingebaute Geräte und Geräte am Haus
  zählen nicht. Die Miete gemieteter Rauchwarnmelder ist nicht umlagefähig, darauf weist die Abrechnung hin.
- Schäden ([#801](https://github.com/speedone/mietfuchs/issues/801)): Schäden stehen im Reiter „Erledigt & Schäden“
  der Seite „Ausstattung & Wartung“, mit den Filtern „Nur Schäden“ und „Nur offene Schäden“. Ein Schaden am Haus, an einer Wohnung oder an einem Gerät hält fest, wann er bemerkt und von wem er
  gemeldet wurde, Ursache, Versicherung und Stand bis erledigt. Einen Betrag hat er nicht: Arbeiten gehören zu einem
  Schaden („Arbeit eintragen“ am Schaden oder „Zum Schaden“ im Fenster „Arbeit“), und die Liste zeigt die Summe ihrer
  Kostenpositionen. Fotos und Meldungen hängen mit „Dokument ablegen“ am Schaden. Hat der Mieter den Schaden
  verursacht, führt „Zur Kaution“ in die Kaution des Mietverhältnisses; eine Erstattung der Versicherung erfassen Sie
  als Gutschrift auf der Seite Kosten.
- Termine im Kalender ([#801](https://github.com/speedone/mietfuchs/issues/801)): Im Reiter „Anstehend“ der Seite
  „Ausstattung & Wartung“ lädt „Kalenderdatei herunterladen“ die Termine aus „Demnächst fällig“ der nächsten zwei Jahre
  als Datei für Ihr Kalenderprogramm, für alle Objekte oder nur dieses, je als ganztägiger Termin; gleiche Prüfungen
  mehrerer Wohnungen sind ein Termin. Darin stehen nur
  Art, Objekt und Wohnung; Namen der Mieter und Notizen nur, wenn Sie das ankreuzen, Beträge nie. In den Einstellungen
  schaltet „Termine im Kalender abonnieren“ eine Abo-Adresse ein, mit der sich Ihr Kalenderprogramm die Termine selbst
  holt, ohne Namen. Wer die Adresse kennt, sieht die Termine ohne Passwort; „Neue Adresse erzeugen …“ macht die alte
  ungültig, „Abo ausschalten …“ beide. Die Adresse funktioniert nur, solange Mietfuchs läuft, und nur dort, wo
  Mietfuchs erreichbar ist.
- Anschaffungsnahe Herstellungskosten mit Summe ([#801](https://github.com/speedone/mietfuchs/issues/801)): Tragen Sie
  beim Objekt unter „Für die Steuer (Anlage V)“ die Anschaffungskosten des Gebäudes ein, nennt der Hinweis der
  Steuerübersicht in den drei Jahren nach dem Eigentumsübergang die Summe der Erhaltungsaufwendungen nach dem Tag der
  Leistung, die Grenze von 15 % und den Anteil daran; ab 80 % der Grenze (einstellbar) und darüber wird er zur Warnung.
  Kosten von Schäden durch Dritte, den Mieter oder Zufall nennt er gesondert, weil sie nur bei Nachweis nicht
  mitzählen, und zieht sie nicht ab. Ohne Anschaffungskosten bleibt die Steuerübersicht, wie sie war.
- Mieterhöhung: Zu- und Abschläge für Merkmale der Wohnung
  ([#831](https://github.com/speedone/mietfuchs/issues/831)). Im Fenster „Mieterhöhung“ tragen Sie unter der
  Vergleichsmiete je Merkmal einen Zu- oder Abschlag in Prozent oder in Euro je m² ein; die Rechnung leitet daraus die
  Vergleichsmiete je m² her, und das Schreiben nennt Ausgangswert, jedes Merkmal und das Ergebnis. Ein Merkmal, das
  der Mieter auf eigene Kosten geschaffen hat, bleibt außer Betracht, außer Sie haben ihm die Kosten erstattet; das
  Schreiben sagt es in einem Satz. Ohne Merkmale bleiben Rechnung und Schreiben, wie sie waren.
- Eigene Texte im Schreiben zur Mieterhöhung ([#793](https://github.com/speedone/mietfuchs/issues/793)): Betreff,
  Anrede, ein Absatz vor dem Verlangen, einer vor dem Gruß und der Gruß lassen sich frei formulieren, mit Platzhaltern
  wie `{Mieter}`, `{NeueMiete}` oder `{AbMonat}`. Als Vorlage für alle Objekte (Einstellungen, je eine Karte für die
  Mieterhöhung bis zur Vergleichsmiete und bei Indexmiete), für ein Objekt oder nur für ein Schreiben; jedes Feld zeigt,
  welche Ebene gilt, und holt sie zurück („Vorlage wiederherstellen“, „Vorlage des Objekts entfernen“). Ein Betrag, ein
  Monat oder ein Jahr ohne Platzhalter ist eine Warnung am Feld. Fest bleibt, was das Verlangen trägt; das Fenster sagt
  warum. Ein angelegtes Schreiben behält seine
  Texte. Ohne eigene Texte bleibt das Schreiben wortgleich.
- Stellplatz am Mietverhältnis ([#829](https://github.com/speedone/mietfuchs/issues/829)). Mietet der Mieter der
  Wohnung einen Stellplatz oder eine Garage im selben Vertrag, wählen Sie im Mietverhältnis bei „Stellplatz oder Garage“:
  mit der Wohnung vermietet (in der Kaltmiete enthalten) oder eigener Posten mit eigener Staffel. Der eigene Posten
  steht im Mietkonto im Soll und wird wie die Kaltmiete getilgt, zählt in der Steuerübersicht zu den Mieteinnahmen ohne
  Umlagen (als „davon Stellplätze“) und geht nie in die Nebenkostenabrechnung ein. Die Mieterhöhung rechnet die
  Kaltmiete der Wohnung und lässt ihn unverändert; eine Erhöhung des Stellplatzes zählt bei Wartefrist und
  Kappungsgrenze mit, weil Wohnung und Stellplatz in einem Vertrag ein Mietverhältnis sind (BGH, Beschluss vom
  22.10.2024, VIII ZR 249/23); die Kappungsgrenze gilt für beide zusammen. Das Schreiben nennt den Stellplatz als
  unverändert, und zur Höchstgrenze der Kaution zählt er zur Monatsmiete. Ohne Angabe rechnet alles wie bisher.
- Mieter mit Hauswarttätigkeiten ([#830](https://github.com/speedone/mietfuchs/issues/830)): Am Mietverhältnis lässt
  sich unter „Hauswarttätigkeiten des Mieters“ eintragen, was der Mieter selbst erledigt (Treppenhaus und Flure, Gehweg
  und Winterdienst, Gartenpflege), ab welchem Monat und wahlweise bis wann. Positionen, die bei den Kosten als „vom
  Mieter als Hauswart erledigt“ markiert sind, trägt er für diese Tage nicht, sein Anteil bleibt beim Vermieter, nicht
  bei den übrigen Mietern; die Markierung kommt beim Übernehmen aus dem Vorjahr mit. Eine mit der Miete verrechnete
  Vergütung je Monat zählt im Mietkonto bis heute als bezahlte Miete, höchstens bis zur Miete des Monats, in der
  Steuerübersicht als Einnahme, und der Kontoauszug erwartet die Miete abzüglich der Vergütung; ein Hinweis der
  Abrechnung erinnert, sie als Kostenposition „Hauswart“ zu erfassen. Ohne Angabe ändert sich nichts.

### Geändert

- JSON-Export der Abrechnung, Fassung 2 ([#316](https://github.com/speedone/mietfuchs/issues/316)): Neu je Mieter
  `charge` (Kosten, Netto, Umsatzsteuer, Vorauszahlungen und Ergebnis netto und Steuer) und `invoice`,
  je Zeile `inputVatCents`. Bei einem Mieter mit Umsatzsteuer gilt `balanceCents = prepaymentCents − charge.costsCents`
  statt `prepaymentCents − totalShareCents`. `version` ist ab jetzt in jeder Datei `2`; ohne Umsatzsteuer kommen nur
  Felder dazu (`charge` mit denselben Beträgen, `invoice: null`, `inputVatCents: null`), jeder übrige Wert bleibt gleich.
- Abgeschlossene Abrechnungen speichern ihren Stand im Format 2: Bei einem Mieter mit Umsatzsteuer stehen darin die
  Steuer und die Rechnung. Ältere Stände lesen sich unverändert.
- Breite Fenster: Der Inhalt jeder Seite darf jetzt bis 1440 statt 1120 Pixel breit werden, sodass Tabellen wie die
  Unterlagen „Nach Jahr“ samt Spalte „Betrag“ ohne seitliches Scrollen passen, während Absätze und Hinweise weiter
  nach rund 72 Zeichen umbrechen.

### Behoben

- Mietkonto: Hat eine versandte Abrechnung eine nicht gezahlte Vorauszahlung schon in die Nachzahlung gelegt (etwa mit
  „Gezahlte ansetzen“), zählt sie auch in der Ansicht des Vorjahres nicht mehr als Rückstand. Bisher standen dort
  Kopfzahl, „Im Rückstand“, der Auszug an den Mieter und die Rückfrage beim Archivieren mit dem ganzen Monat, und
  daneben die Nachzahlung mit demselben Betrag: Der Mieter las eine zu hohe Forderung. Was nach dem Jahresende noch
  gezahlt wurde, bleibt dabei zum 31.12. Rückstand und gilt nicht als Teil der Nachzahlung.
- Archivieren: Unter „Was offen bleibt“ steht jetzt auch die noch nicht abgerechnete Kaution eines Mieters, der vor dem
  Übergang ausgezogen ist, mit dem Satz, dass Sie sie selbst abrechnen und nicht dem Erwerber übergeben.
- Archivieren: Der Mietrückstand bis zum Übergang zählt nur Zahlungen bis zum Übergang. Bisher minderte eine Zahlung
  zwischen Übergang und Jahresende den genannten Betrag.
- Backup: Ein Konto „nur für die Vermietung“ gilt nach dem Wiederherstellen weiter als Mischkonto, weil ein Backup diese
  Bestätigung wie jede Zustimmung nicht mitbringt; die Meldung nach dem Einspielen nennt das Konto jetzt und den Weg
  zurück, die Rückfrage davor sagt es.
- Wasser nach Verbrauch: Zeigen die Zähler aller Wohnungen zusammen mehr als der Hauptzähler, warnt die Abrechnung jetzt
  auch, wenn jede Wohnung einen Zähler hat. Beim Zählertyp „Kaltwasser“ sagen Liste und Formular, dass die
  Warmwasserzähler der Wohnungen mitzählen.
- Kontoauszug: Unter „Offene Umsätze“ steht die Zuordnung (Mietverhältnis, Art, Beiseitelegen, „Buchen“) jetzt in einer
  eigenen Zeile über die ganze Breite unter dem Umsatz. Bisher war sie eine eigene Spalte, deren Auswahlfeld so breit
  wurde wie das längste Mietverhältnis; die Tabelle passte dann auch in einem breiten Fenster nicht in die Karte, und
  das Feld ließ sich nur durch seitliches Scrollen erreichen.
- Wieder geöffnete Abrechnung mit geändertem Ergebnis: Hatten Sie ein Guthaben schon ausgezahlt und ergab die Abrechnung
  nach dem Wiederöffnen eine Nachzahlung, ein kleineres Guthaben oder 0 (oder spiegelbildlich bei einer gezahlten
  Nachzahlung), zählte die frühere Zahlung nicht mehr ganz zur Abrechnung. Offen stand dann zu wenig, die
  Zahlungserinnerung verlangte zu wenig, und ein Teil der Zahlung stand als „gehört zu keiner abgeschlossenen
  Abrechnung“ da. Eine Zahlung, die Sie unter „Für Abrechnung“ einer Abrechnung zugeordnet haben, zählt jetzt immer ganz
  bei ihr: Zu viel Ausgezahltes steht als zurückzufordern da, zu viel Gezahltes als zu erstatten, in offenen Posten,
  Mietkonto, Cockpit, Zahlungserinnerung, Übersicht, Kaution und Kontoauszug gleich; die Zahlungserinnerung verlangt dann
  die Rückzahlung. Das gilt auch ohne Wiederöffnen: Ein zugeordneter Betrag über das Offene hinaus oder gegen die Richtung
  des Ergebnisses steht jetzt bei der Abrechnung als zu erstatten bzw. zurückzufordern statt als nicht zugeordnet. Ordnen
  Sie eine Zahlung einer Abrechnung zu oder ändern den Betrag einer zugeordneten, und geht sie gegen den offenen Rest oder
  darüber hinaus, fragt das Mietkonto vorher. Ergibt die Abrechnung nach dem Wiederöffnen 0, lässt sich die Rückzahlung ihr
  zuordnen (auch im Kontoauszug). Ist eine solche Zahlung ohne Zuordnung erfasst, ordnen Sie sie bei der Zahlung unter „Für
  Abrechnung“ zu.

## [0.21.0] – 2026-12-05

### Behoben

- Zähler & Stände am Handy: Ein Hinweis am Zähler (etwa „Ablesung geschätzt“ oder „Zeitraum nicht durch Ablesungen
  gedeckt“) steht jetzt in voller Breite der Karte unter den Angaben des Zählers und in normaler Schrift; bisher stand
  er fett in einer schmalen Spalte neben den Knöpfen und brach nach zwei, drei Wörtern um.

- Kleinere Befunde aus der Abnahme zu 0.20.0, keiner ändert eine Zahl der Abrechnung ([#791](https://github.com/speedone/mietfuchs/issues/791)):
  - Kontoauszug: „+ weiterer Teil“ trägt den Rest; stand im ersten Teil der volle Betrag, folgt der neue Teil dem Rest,
    sobald Sie den ersten kürzen, statt bei 0,00 zu bleiben. Eine Zahlung für eine Abrechnung, die nicht (mehr)
    abgeschlossen ist oder in der der Mieter kein Ergebnis hat, nennt schon die Vorschau als Problem, nicht erst das
    Buchen.
  - Kaution, Aufstellung zum Auszug: Die Zeile zur letzten Abrechnung nennt jetzt auch, was davon noch offen ist
    („davon offen …“, „erledigt“, nach dem Abschluss nachgezahlter Vorauszahlungen auch, wer wem noch schuldet), nicht
    nur das Ergebnis.
  - Anmeldung: „Schließen“ in der Vorwarnung „Ihre Anmeldung endet gleich“ verlängerte die Sitzung wie „Angemeldet
    bleiben“, und die Vorwarnung kam bis zum Ende immer wieder. Jetzt kommt sie einmal, und nur „Angemeldet bleiben“
    verlängert.
  - Abschließen beim vorläufigen Stand: Die Rückfrage nennt die Abrechnungsfrist einmal, nicht danach noch einmal als
    offene Warnung.
  - Druck „Ergebnis je Mieter“: Die Spaltenüberschrift „Vorauszahlungen“ und ein langer Objektname bleiben in ihrer
    Spalte.
  - Mitteilungen stehen am Rechner rechts neben der Seitenleiste, nicht mehr über „Hilfe & Begriffe“ und „Design“. Die
    Fehlerliste in einem Seitenfenster belegt am Handy höchstens ein Viertel der Höhe.
  - Belege: Die Zählung im Kopf des Eingangs nennt „grün“, „gelb“ und „rot“ in Worten. Am Feld „Vermieter“ eines
    abweichenden Vermieters steht, welcher Name leer aus den Einstellungen gilt. Der Mieterwechsel zeigt ohne Datum nicht
    mehr „endet am -“.

- Druck: Im Anschreiben zur Heizkostenabrechnung bleibt der Satz „Informationen zum Energiesparen …“ bei seiner Liste,
  und in der Steuer stehen „Zu verteilender Erhaltungsaufwand“ und „In … begonnen“ nicht mehr allein am Seitenende. Die
  Verteilbasis nach Heizkostenverordnung nennt den Anteil mit höchstens zwei Nachkommastellen („Heizung 39,48 %“ statt
  „39,483611 %“, ein winziger Anteil „unter 0,01 %“ statt „0 %“); den genauen Anteil zeigt der Rechenweg, kein Betrag
  ändert sich, und abgeschlossene Abrechnungen drucken wie zugestellt. Auf der Seite Kontoauszug ist die Spalte „Ampel“
  der offenen Umsätze nicht mehr so schmal, dass ihr Text über viele Zeilen läuft ([#791](https://github.com/speedone/mietfuchs/issues/791)).

- Kosten: Beim Umstellen einer Position auf die Heizung ging der gewählte Umlageschlüssel gelegentlich verloren, wenn
  die Seite noch mit dem vorigen Stand beschäftigt war; er bleibt jetzt erhalten
  ([#792](https://github.com/speedone/mietfuchs/issues/792)).

### Hinzugefügt

- Mietkonto: Auszug und Zahlungserinnerung je Mieter als Brief ([#696](https://github.com/speedone/mietfuchs/issues/696)).
  „Auszug oder Zahlungserinnerung drucken …“ an der Karte eines Mieters (auch zugeklappt) und „Zahlungserinnerung drucken
  …“ unter „Offene Salden früherer Mietverhältnisse“ drucken einen Brief nur an diesen Mieter, mit Absender, Anschrift,
  Logo und Briefpapier wie Abrechnung und Kaution. Der Auszug nennt je Monat Soll, angerechnete Zahlungen mit Datum und
  den offenen Betrag, dazu Übertrag, Soll und Eingänge des Jahres, den Rückstand und gesondert Nachzahlungen und Guthaben
  aus Abrechnungen; ein vergangenes Jahr steht wie im Mietkonto zum 31.12. Die Zahlungserinnerung nennt die offenen
  Monate mit Fälligkeit und Betrag, die Summe (ein Guthaben aus nachgezahlten Vorauszahlungen einer Abrechnung verrechnet
  sie ausdrücklich und fordert nur den Rest), die Bankverbindung und auf Wunsch den Zahlungs-QR-Code, bittet um Zahlung
  bis zu einem gewählten Tag und nimmt einen freien Absatz auf; Kosten, Zinsen oder Folgen nennt sie nicht. Fehlt die
  IBAN, sagt es das Fenster. Gespeichert wird nichts.

- Cockpit über alle Objekte: Ab dem zweiten Objekt steht im Cockpit das Feld „Objekt“ mit „Nur gewähltes Objekt“ und
  „Alle Objekte“. Die Übersicht zeigt je Objekt seinen eigenen Zeitraum, den Stand der Abrechnung, die offenen Punkte der
  Checkliste und die nächste Frist; darunter „Demnächst fällig“ über alle Objekte, jede Zeile mit ihrem Objekt, und die
  Erinnerung ans Backup einmal. „Cockpit öffnen“ und die Knöpfe der Fristen wechseln in das Objekt und sagen es. Wer ein
  Objekt hat, sieht nichts davon ([#700](https://github.com/speedone/mietfuchs/issues/700)).

- Zählerstände und Mietverhältnisse aus einer Tabelle einlesen: „Zählerstände einlesen“ auf der Seite Zähler und
  „Mietverhältnisse einlesen“ in den Stammdaten lesen eine CSV-Datei aus dem Tabellenprogramm ein (Semikolon oder Komma,
  deutsche und technische Schreibweise von Zahlen und Daten; eine Vorlage gibt es im Fenster). Vor dem Speichern zeigt
  eine Vorschau je Zeile bzw. Mietverhältnis, was geschieht, mit Zeile und Grund bei jeder Ablehnung; einen Zähler oder
  eine Wohnung, die Mietfuchs nicht eindeutig kennt, wählen Sie aus. Schon Erfasstes wird übersprungen, abgeschlossene
  Zeiträume bleiben unberührt, und im Verlauf nehmen Sie das Einlesen in einem Schritt zurück. Eine Änderung von Miete,
  Vorauszahlung oder Personenzahl steht als weitere Zeile mit „Gilt ab“; rechnet die Heizanlage der Wohnung die Heizkosten
  getrennt ab, sagt die Vorschau, wo die Heizvorauszahlung nachzutragen ist
  ([#695](https://github.com/speedone/mietfuchs/issues/695)).

### Geändert

- Mieterhöhung mit Vergleichswohnungen: Je Vergleichswohnung lässt sich unter „Aus Ihrem Bestand“ eine Ihrer übrigen
  vermieteten Wohnungen wählen, auch aus anderen Objekten. Mietfuchs übernimmt Anschrift, Geschoss und Lage, Fläche und
  die Kaltmiete je m² des laufenden Monats; jede Angabe lässt sich danach ändern, und ob die Wohnung vergleichbar ist,
  entscheiden Sie. Wohnungen mit Inklusivmiete, ohne Wohnfläche oder ohne Kaltmiete stehen mit Grund darunter. Das
  Fenster „Mieterhöhung“ öffnet sich jetzt auch mit einem Knopf unter der Kaltmiete des Mietverhältnisses, nicht nur
  über „Mehr“ ([#793](https://github.com/speedone/mietfuchs/issues/793)).

- Abrechnung bei Rückstand: Führen Sie das Mietkonto und sind Vorauszahlungen des abgerechneten Zeitraums nicht ganz
  gezahlt, fragt das Abschließen jetzt je Mieter, ob die Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen
  ansetzt, mit beiden Beträgen, bei Guthaben wie bei Nachzahlung. Maßgeblich sind die tatsächlich geleisteten (BGH VIII
  ZR 240/10); „Gezahlte ansetzen“ trägt die gezahlte Summe im selben Schritt wie den Abschluss ein, und Abrechnung,
  Anschreiben, Mietkonto, offene Posten und Steuer zeigen danach dieselbe Zahl. Wer bei den vereinbarten bleibt, sieht
  vorher, dass die Differenz in der Abrechnung fehlt und nach Abrechnungsreife nicht mehr einzeln verlangt werden kann
  (BGH VIII ZR 258/09). Ohne Mietkonto, ohne Rückstand oder mit eingetragener gezahlter Summe ändert sich nichts. Die
  frühere Rückfrage „Guthaben trotz offener Vorauszahlungen“ beim Abschließen geht darin auf. Wiederöffnen nimmt die so
  eingetragene Summe zurück, solange sie unverändert ist; liegt eine eingetragene gezahlte Summe unter dem, was laut
  Mietkonto gezahlt ist, nennt die Abrechnung beide Beträge. Zahlt der Mieter eine so nicht angerechnete Vorauszahlung
  später nach, mindert sie den offenen Posten der Abrechnung (mehr Guthaben bzw. weniger Nachzahlung; wer die ganze
  Nachzahlung schon gezahlt hat, bekommt sie erstattet), statt im Mietkonto zu verschwinden. Steht zugleich ein Rückstand
  im Mietkonto, sagt der Posten, dass sich beides ausgleicht, statt eine Auszahlung zu verlangen, und das Mietkonto
  weist am Rückstand darauf hin, diesen Teil weder anzumahnen noch auszuzahlen; das Verrechnen als Buchung folgt später.
  Ein Guthaben ohne nachgezahlte Vorauszahlungen bleibt auszuzahlen, auch bei einem Rückstand. Hat eine abgeschlossene
  Abrechnung weniger als die vereinbarten Vorauszahlungen angesetzt, füllt eine spätere Mietzahlung ohne Monat diese
  Monate nicht mehr auf, sondern tilgt die laufende Miete; der Rest steckt in der Nachzahlung des Briefs, und im
  Mietkonto bleibt kein Rückstand stehen, der keiner ist. Zahlungen bis zum Tag des Abschlusses und Zahlungen mit Monat
  zählen wie bisher ([#790](https://github.com/speedone/mietfuchs/issues/790)).

### Entfernt

- Die nie abgefragte Angabe zur Bauart der Heizkostenverteiler an der Heizanlage ist entfallen (Migration 0113). Keine
  Berechnung und kein Ausdruck las sie, keine Seite fragte danach; die Liste der Heizanlagen und das Backup lieferten
  sie bisher mit. Ein gespeicherter Wert steht noch in der automatischen Kopie vor der Migration
  im Datenordner (`mietfuchs.sqlite.vor-…`) ([#792](https://github.com/speedone/mietfuchs/issues/792)).

## [0.20.1] – 2026-12-04

### Geändert

- Mieterhöhung: Fehlt nur eine Angabe, steht unter „Rechnung“ jetzt „Angaben fehlen“ statt eines roten „Nicht möglich“;
  rot bleibt es nur, wenn Gesetz oder Vertrag die Erhöhung ausschließen. Bei einer Erhöhung bis zur Vergleichsmiete lässt
  sich das Begründungsmittel schon wählen, solange Angaben fehlen; angelegt wird das Schreiben weiterhin erst, wenn die
  Rechnung „Möglich“ oder „Noch nicht möglich“ sagt, und der gesperrte Knopf nennt den Grund. Mit drei
  Vergleichswohnungen übernimmt Mietfuchs deren niedrigste Miete je m² als Vergleichsmiete; eine eigene Eingabe bleibt
  stehen, und eine Zeile unter den Wohnungen sagt, welcher Wert gilt. „Hier beheben → Mietverhältnis“ behält die Eingaben
  im Fenster, führt auch zur Frage nach dem Ausschluss von Mieterhöhungen (auch wenn dort versehentlich „Ja“ steht) und
  öffnet das Fenster nach dem Speichern oder Abbrechen wieder, bei neu eingetragener Indexmiete auf der Indexmiete
  ([#793](https://github.com/speedone/mietfuchs/issues/793)).

### Behoben

- Belege, „Auswertung prüfen“: Eine Rechnung über Kaltwasser oder eine andere Verbrauchsposition lässt sich jetzt direkt
  in der Zeile „nach Verbrauch (Zähler)“ verteilen, mit Auswahl des Zählertyps; bisher boten die Zeilen nur Wohnfläche,
  Personen und Wohneinheiten, und man musste nach dem Buchen in der Position umstellen. Angeboten wird der Schlüssel,
  sobald Wohnungen des Objekts Zähler haben. „Alle grünen übernehmen“ lässt einen Beleg mit einer geänderten grünen Zeile
  aus, denn es bucht den Vorschlag und nicht die Änderung; gebucht wird er mit „Vorschau“ und „Buchen“
  ([#795](https://github.com/speedone/mietfuchs/issues/795)).
- Zähler einer Wohnung (Wärme, Warmwasser, Heizkostenverteiler): Die Antwort auf „Aus der Ferne ablesbar?“ wurde nicht
  gespeichert und stand beim nächsten Öffnen wieder auf „Weiß ich nicht“. Wer dort schon geantwortet hatte, trägt die
  Antwort nach dem Update bitte noch einmal ein. Das Feld „Jahreszahl auf dem Zähler“ nimmt jetzt auch die Schreibweise
  „M20“ an, wie sie auf dem Zähler steht, auch am Handy, und sagt, dass es nur den Vorschlag für „Geeicht bis Ende (Jahr)“
  liefert ([#804](https://github.com/speedone/mietfuchs/issues/804)).

### Sicherheit

- Abhängigkeit des Servers mit Sicherheitskorrektur angehoben: fast-xml-parser 5.12.1 (Einlesen von E-Rechnungen und
  Kontoauszügen; eine präparierte XML-Datei konnte den Server lange beschäftigen).

## [0.20.0] – 2026-11-30

### Hinzugefügt

- Abrechnung mit Kosten, die noch nicht verteilt sind (vorläufiger Stand): „Zu prüfen“ und die Rückfragen vor Drucken und
  Abschließen nennen jetzt die Abrechnungsfrist mit Datum. Die Abrechnung muss den Mietern bis dahin zugehen (§ 556 Abs. 3
  Satz 2 BGB); was bis dahin nicht abgerechnet ist, lässt sich danach in der Regel nicht mehr nachfordern, außer die
  Verspätung ist nicht zu vertreten ([#762](https://github.com/speedone/mietfuchs/issues/762)).
- Mietkonto: Nachzahlungen und Guthaben aus abgeschlossenen Abrechnungen als offener Posten
  ([#763](https://github.com/speedone/mietfuchs/issues/763)). Die Karte „Nachzahlungen und Guthaben aus Abrechnungen“
  nennt je Mieter das Ergebnis, was dazu als „Abrechnung“ gebucht ist, und den Stand offen oder beglichen, auch für
  ausgezogene Mieter im Jahr danach. „Zahlung erfassen“ belegt den offenen Rest vor, „Zahlungserinnerung …“ druckt
  einen sachlichen Brief mit Nachzahlung, verbuchten Zahlungen, offenem Rest und einer Bitte um Zahlung bis zu einem
  gewählten Tag, ohne Kosten, Zinsen oder Folgen. Das Cockpit und die Übersicht „Ergebnis je Mieter“ nennen nach dem
  Abschluss denselben Stand; die Datei der Übersicht bleibt, wie sie ist. Was offen ist, rechnet eine Stelle für
  Mietkonto, Cockpit, Übersicht und den Vorschlag im Kontoauszug. Nennt der Mieter eine Abrechnung, wählen Sie sie an der
  Zahlung bei „Für Abrechnung“; dann gleicht die Zahlung diese aus, sonst die älteste offene (§ 366 BGB). „Zahlung
  erfassen“ in der Zeile und der Vorschlag im Kontoauszug belegen die Wahl vor; eine Teilzahlung bei bezahlter Miete wird
  dort als Abrechnung vorgeschlagen. Wird eine Abrechnung wieder geöffnet, zählen ihre Zahlungen nach der gesetzlichen
  Reihenfolge, bis sie erneut abgeschlossen ist.
- Abrechnung: Rückfrage beim Abschließen und vor dem Druck (bis zum Versanddatum), wenn ein Mieter ein Guthaben bekommt, obwohl Vorauszahlungen des Zeitraums
  laut Mietkonto nicht gezahlt sind ([#763](https://github.com/speedone/mietfuchs/issues/763)).

- Nach dem Abschluss: zwei Stände nebeneinander ([#762](https://github.com/speedone/mietfuchs/issues/762)). Kosten,
  Kostenvergleich, Steuer, Zähler, Mietkonto, Cockpit und das Buchen aus dem Beleg sagen bei einer abgeschlossenen
  Abrechnung, welchen Stand sie zeigen (abgeschlossen am …, versendet am …), um wie viel die heutige Rechnung je Mieter
  abweicht, und führen mit einem Knopf zur Seite Abrechnung. „Wieder öffnen …“ sagt vorher, was es bei einer versendeten
  Abrechnung bedeutet (berichtigte Fassung, Frist für eine Nachforderung). Die Rückfrage beim Abschließen nennt Zahl und
  Titel der offenen Warnungen. Das Cockpit nennt nach dem Versand die nächsten Schritte (Vorauszahlung in die Staffel
  übernehmen, offene Nachzahlungen und Guthaben buchen, dann der nächste Zeitraum) und zählt nicht mehr als offen, was nur
  ein wieder geöffneter Stand ändern könnte.
- Abrechnung: Die Übersicht „Ergebnis je Mieter“ ([#773](https://github.com/speedone/mietfuchs/issues/773)). Unter „Mehr“
  auf der Seite Abrechnung zeigt „Ergebnis je Mieter ansehen“ (bei mehreren Objekten auch „Ergebnis aller Objekte
  ansehen“) je Mietverhältnis das Ergebnis als Guthaben oder Nachzahlung mit Betrag, Kosten und Vorauszahlungen, die
  bisherige und die neue monatliche Vorauszahlung laut Anschreiben mit Monat und Änderung, bei getrennter
  Heizvorauszahlung beide Teile, für Mieter ohne Abrechnung (Pauschale, Inklusivmiete) den Grund und für jede getrennte
  Heizkostenabrechnung, deren Heizperiode im Abrechnungszeitraum endet (wie auf der Seite Abrechnung), eine eigene Zeile mit Ergebnis und Heizvorauszahlung (die Summen
  stehen für Betriebskosten, Heizkosten und zusammen). „Bisher“ ist die Vorauszahlung im Monat vor der neuen, also was der
  Mieter zuletzt zahlt; sie friert ab jetzt mit dem Abschluss ein, ein früherer Abschluss nennt sie nicht. Am Ende stehen die
  Summe der Guthaben, die Summe der Nachzahlungen und der Saldo, über mehrere Objekte je Objekt mit Zwischensumme. Die
  Übersicht sagt je Objekt, ob die Abrechnung Entwurf, abgeschlossen oder versendet ist, und nennt bei einem Objekt mit
  abweichendem Abrechnungszeitraum dessen Zeitraum. „Drucken“ gibt sie auf A4 mit Kopf (Vermieter, Objekt, Abrechnungsjahr,
  Stand) aus, „Als CSV exportieren“ als Datei für eine Tabellenkalkulation, eine Zeile je Mietverhältnis. **Neues
  Exportformat**: Die Spalten der Datei stehen in [Daten & Backup](docs/daten-backup.md#exporte-und-ihre-form) und fallen ab
  1.0 unter die Kompatibilitätszusage. Die CSV der einzelnen Abrechnung („Als CSV exportieren“ unter „Mehr“) bleibt, wie
  sie ist.

### Geändert

- Cockpit: Steht in einer offenen Abrechnung eine Warnung der Berechnung, nennt „Nächster Schritt“ sie vor „Belege
  nachreichen“; ein bloßer Hinweis bleibt dahinter ([#765](https://github.com/speedone/mietfuchs/issues/765)).

- Verlauf: Die Titel nennen den Gegenstand und keinen inneren Schlüssel mehr: „Zahlung angelegt: Anna Becker, 930,00 €, 03.01.2025“, „Ablesung geändert: Kaltwasser EG links“, „Abrechnung abgeschlossen: 2025“ (der Zeitraum mit seiner Bezeichnung, auch bei abweichendem Abrechnungsjahr) statt „2025-01“, ebenso Kautionsbuchung, Mieterhöhung, Konto und Kontoauszug; die Suche findet auch den Mieter und den Zähler aus dem Titel. In den Einzelheiten stehen Monate mit Namen („September 2026“ statt „2026-09“). Nur Angaben, die der Verlauf ohnehin zeigt ([#764](https://github.com/speedone/mietfuchs/issues/764)).
- Kontoauszug: Ein Konto lässt sich umbenennen („Umbenennen“, Fenster mit der Bezeichnung) und entfernen („Konto entfernen …“ mit Rückfrage). Entfernen geht, sobald kein Import mehr daran hängt; bis dahin ist der Knopf gesperrt und nennt, was zuerst zu tun ist (Importe mit „Zurücknehmen …“ zurücknehmen, vorher zugeordnete Umsätze lösen). Das Zurücknehmen des letzten Imports lässt das Konto stehen ([#764](https://github.com/speedone/mietfuchs/issues/764)).
- Mieterhöhung: Ein falsch eingetragener Versand oder eine falsch eingetragene Antwort lässt sich berichtigen, unter „Falsch eingetragen?“: „Versand ungeschehen machen …“ setzt das Schreiben wieder auf den Entwurf, „Eingetragene Antwort löschen …“ eine Zustimmung, teilweise Zustimmung oder Ablehnung des Mieters wieder auf „versendet“, jeweils mit Rückfrage. Die dabei eingetragene Stufe der Kaltmiete-Staffel nimmt Mietfuchs heraus, wenn sie seither unverändert ist und keine spätere auf ihr aufbaut; sonst ändert es nichts und sagt, warum. Erfasste Zahlungen und abgeschlossene Abrechnungen bleiben unberührt, die Rückfrage nennt die Überzahlung je Monat. Der Rechtsakt heißt jetzt „Verlangen zurückziehen …“ (Stand „Zurückgezogen“, vorher „Zurücknehmen …“) ([#764](https://github.com/speedone/mietfuchs/issues/764)).
- Mietkonto: Eine erfasste Zahlung lässt sich berichtigen (✎ „Zahlung bearbeiten“): Datum, Betrag und Notiz, mit derselben
  Prüfung wie beim Anlegen und dem Schutz gegen zwei offene Fenster. Das Fenster zeigt auch Art und Monat laut Verwendungszweck (ein offener Entwurf der Zeile geht hinein), fragt bei einer Miete in einem Jahr ohne Mietverhältnis wie das Anlegen und nennt nach dem Speichern das Jahr, wenn die Zahlung aus der Liste verschwindet. Das Mietverhältnis bleibt, der Satz im Fenster nennt
  den Weg (löschen und neu anlegen). Ist die Zahlung einem Kontoumsatz zugeordnet, lehnt der Server jetzt jede Änderung von
  Betrag, Datum und Mietverhältnis ab (bisher durfte der Betrag sinken), das Fenster sperrt beide Felder und nennt den Weg („Lösen …“ und „Lösen und Zahlung löschen“ auf der Seite Kontoauszug, danach neu buchen) ([#764](https://github.com/speedone/mietfuchs/issues/764)).
- Begriffserklärungen: Die Erklärung am Begriff (das „?“) ist wieder kurz. Sie nennt, was der Begriff ist und woran Sie es
  in Mietfuchs merken, bei der Ampel des Kontoauszugs als Liste mit den drei Zuständen statt als Fließtext, und das
  Beispiel. Die ausführliche Erklärung steht in „Hilfe & Begriffe“, dort mit Zwischenüberschriften; die Suche der Hilfe
  findet auch Wörter, die nur dort stehen. Die Sätze der bisherigen Erklärungen stehen unverändert dort
  ([#765](https://github.com/speedone/mietfuchs/issues/765)).

- Abschluss: Jede abgeschlossene Abrechnung und Heizkostenabrechnung trägt jetzt, in welchem Format und mit welcher
  Version von Mietfuchs sie gespeichert wurde. Spätere Jahre lesen aus ihr Eigenanteil, Vorauszahlungen, Betriebsstrom
  und Vorrat, „In die Staffel übernehmen“ die angekündigte Anpassung; eine Version, die das Format eines Abschlusses
  nicht kennt, rechnet nicht mehr still mit 0, sondern sagt, dass der Bestand aus einer neueren Version stammt, und
  nennt den Rückweg über ein Backup. Auch der Verlauf früherer Abschlüsse liest nur ein bekanntes Format. Abschlüsse von vorher lesen sich wie bisher. Dazu hängt der
  Eingang alter db.json-Bestände nicht mehr an Regeln, die sich mit der Berechnung ändern können; was aus einer alten
  db.json wird, ist gemessen unverändert. Geprüft wird die Zusage jetzt auch an einem Bestand aus 0.19.0 mit eigener
  Heizkostenabrechnung, Vorrat, Betriebsstrom, Messdienst mit CO₂, getrennter Heizkostenabrechnung, wieder geöffnetem
  Abschluss und Zahlungs-QR-Code ([#759](https://github.com/speedone/mietfuchs/issues/759)).

- Formular Mietverhältnis: Über der Kaltmiete steht offen die Frage „Wie zahlt der Mieter die Nebenkosten?“
  (Abrechnung, Pauschale oder in der Miete enthalten, getrennt für Heizung und Warmwasser), vorher unter „Weitere
  Angaben“ ([#765](https://github.com/speedone/mietfuchs/issues/765)). Darunter steht der passende Betrag: bei Abrechnung
  die Vorauszahlung, bei einer Pauschale die Pauschale, bei „in der Miete enthalten“ keiner; eine eingetragene
  Vorauszahlung bleibt sichtbar. Wer von Abrechnung auf Pauschale wechselt, kann die eingetragene Vorauszahlung mit
  einem Klick als Pauschale übernehmen und beim Wechsel zurück wieder als Vorauszahlung; ginge beim Speichern eine
  eingetragene Pauschale verloren oder bliebe eine Vorauszahlung oder Heizvorauszahlung ohne Abrechnung stehen, fragt das
  Formular vorher. „Art der Miete“ und „Schließt der Vertrag Mieterhöhungen aus?“ stehen jetzt unter
  „Weitere Angaben“ beim Vertrag, denn nur die Mieterhöhung rechnet damit; „Hier beheben“ im Fenster „Mieterhöhung“
  klappt sie auf. „Art der Stufe“ erscheint erst ab der zweiten Stufe der Kaltmiete.
- Seite Abrechnung: Unter „Zu prüfen“ stehen nur noch Fehler und Warnungen, danach Kennzahlen und „Abrechnungen je
  Mieter“; die Hinweise folgen darunter in der Karte „Hinweise“, mit ihrem ganzen Text wie bisher
  ([#765](https://github.com/speedone/mietfuchs/issues/765)). Druck und Anschreiben bleiben, wie sie waren.
- Leere App: Im Cockpit steht der erste Schritt („Wohnung anlegen“ mit der Anleitung) über der Frage „Bei neuen
  Versionen Bescheid geben?“ ([#765](https://github.com/speedone/mietfuchs/issues/765)). In der Karte „Objekt“ und im
  Formular stehen „Angespannter Wohnungsmarkt“ und „Kappungsgrenzen-Verordnung“ unter einem zugeklappten „Weitere
  Angaben“ mit dem Satz, wofür sie gebraucht werden (Mieterhöhung, Heizung nach § 43 GModG); mit einer gespeicherten
  Antwort ist es im Formular aufgeklappt.
- Seite Steuer: Ein Jahr ohne Einnahmen und ohne Kosten zeigt statt der Übersicht mit lauter Nullen und „nicht
  eingetragen“ den ersten Schritt mit Knopf: Wohnung oder Mietverhältnis anlegen, sonst Belege erfassen oder Kosten von
  Hand ([#765](https://github.com/speedone/mietfuchs/issues/765)).
- Belege: Es gibt nur noch eine Ablage für die KI-Auswertung, den Eingang der Seite Belege
  ([#765](https://github.com/speedone/mietfuchs/issues/765)). Die Seite Kosten hat statt ihrer eigenen Fläche einen Satz
  mit „Zum Eingang“ und nennt, was dort ansteht („Im Eingang: 1 Beleg wird ausgewertet, 2 Belege sind zu prüfen.“).
  Eine Datei, die Sie auf die Seite Kosten ziehen, legt Mietfuchs im Eingang ab, wie dort; ist gerade ein Formular
  offen, sagt ein Satz, dass sie nicht abgelegt ist. Vorher zeigte die Seite Kosten offene Auswertungen aus früheren
  Sitzungen nicht und konnte weder Zählerfotos noch „Nur ablegen, ohne Auswertung“.
- Stammdaten: Je Mietverhältnis stehen nur noch ✎ und „Mehr“ in der Zeile statt bis zu fünf Knöpfen
  ([#765](https://github.com/speedone/mietfuchs/issues/765)). „Mehr“ öffnet ein Menü mit „Mieterwechsel“, „Kaution
  führen“, „Mieterhöhung“ und „Mietverhältnis löschen …“; was gerade nicht geht (der Mieterwechsel eines beendeten, die
  Mieterhöhung nach dem Auszug), steht gesperrt mit dem Grund da. Bedienbar mit Pfeiltasten, am Handy als Blatt unten.
- Anleitung „Die erste Abrechnung von Anfang bis Ende“: Sie nennt beim Mietverhältnis die Kaltmiete und hat einen
  eigenen Schritt für das Mietkonto, jeweils mit dem Grund ([#765](https://github.com/speedone/mietfuchs/issues/765)):
  Die Abrechnung rechnet die Vorauszahlung laut Vertrag an und meldet einen Rückstand, sobald Zahlungen erfasst sind; die
  Steuerübersicht zählt als Einnahmen nur, was im Mietkonto als gezahlt steht, und teilt es mit der Kaltmiete auf Miete
  und Umlagen auf.
- Mietkonto: Die Karte je Mieter lässt sich zuklappen ([#765](https://github.com/speedone/mietfuchs/issues/765)). Offen
  steht von selbst nur, wo etwas zu tun ist (Rückstand, Miete offen seit einem verstrichenen Fälligkeitstag, Übertrag
  eines Rückstands, keine Kaltmiete, ein Hinweis zur Vorauszahlung oder zum Monat einer Zahlung); die übrigen zeigen eine
  Zeile mit Soll, gezahlt und Stand zum 31.12. „Alle öffnen“ und „Alle schließen“ stehen über den Karten, die Wahl gilt,
  bis Sie den Browser schließen. „Hier beheben →“ aus Abrechnung und Cockpit öffnet die Karte, der Druck zeigt alles.
  Wer im Rückstand ist, nennt eine Zeile über den Karten; ein Klick darauf öffnet die Karte.

### Behoben

- Alle Seiten: Laden und Ladefehler sehen überall gleich aus ([#758](https://github.com/speedone/mietfuchs/issues/758)). Solange eine
  Seite lädt, steht „Lade …“ da, und nie ein Leerzustand wie „Noch keine Zähler angelegt“ oder „Legen Sie zuerst eine Wohnung
  an“ (vorher sah ein langsamer Start aus wie ein leerer Bestand). Scheitert das Laden, nennt die Seite, was nicht geladen
  wurde („Nicht geladen: Zähler und Ablesungen“), sagt den Satz, den Mietfuchs geantwortet hat, und bietet „Erneut versuchen“;
  vorher blieb ein weißer Bereich, ein Satz ohne Weg weiter oder eine Seite, die leer aussah, obwohl nur das Laden gescheitert
  war. Das gilt für Cockpit, Belege (Eingang und Ordner), Zähler & Stände, Kosten, Mietkonto, Kontoauszug, Heizkosten,
  Abrechnung, Kostenvergleich, Steuer, Verlauf und für den Bestand der ganzen Oberfläche (Wohnungen, Mietverhältnisse,
  Einstellungen), die Hilfe bleibt auch dann erreichbar. Hat Mietfuchs geantwortet, steht seine Meldung da, „nicht
  erreichbar“ nur, wenn keine Antwort kam.
- Seiten mit Jahres- oder Reiterwechsel: Die letzte Antwort zählt, nicht die letzte Anfrage. Wechselte man das Jahr im Mietkonto
  oder den Reiter der Abrechnung, bevor die vorige Antwort da war, standen die Zahlen des alten Jahres unter dem neuen, und
  „Abschließen“ ging an das neue Ziel mit den alten Daten. Jetzt wird der überholte Abruf abgebrochen. Solange Auswahl und
  gezeigte Daten nicht zusammenpassen, steht der Inhalt nicht bedienbar da („Lade …“ nach einer Fünftelsekunde), „+ Zahlung
  anlegen“ und „Monate als bezahlt erfassen“ sind gesperrt, und ein Fehler beim Auffrischen steht über dem alten Stand mit
  „Erneut versuchen“. Dasselbe gilt nach einem Objektwechsel, bis der Bestand des neuen Objekts da ist.
- Stammdaten: Konnten die Kautionsbuchungen oder die Heizanlagen nicht geladen werden, löscht und ändert Mietfuchs nichts, was
  von ihnen abhängt, sondern sagt es und bietet „Erneut versuchen“ (vorher fragte die Löschfrage „0 Buchungen“, der
  Mieterwechsel ließ die Heizvorauszahlung aus).
- Cockpit: Die Zeilen der Checkliste lassen sich auch mit der Leertaste bedienen (bisher nur mit Enter), tragen die Rolle
  „Knopf“ und zeigen den Fokus. Solange der Abrechnungsstand lädt oder nicht geladen werden konnte, steht keine Plakette
  „Entwurf“ im Kopf.
- Fehlermeldungen ohne Satz von Mietfuchs: Antwortet ein vorgeschalteter Server (Proxy) mit 502 oder 500 und einer
  Webseite, steht ein Satz in Alltagsworten da („Mietfuchs hat gerade nicht richtig geantwortet. Warten Sie einen Moment …“)
  und der Code nur als Zusatz in Klammern, statt „500 Internal Server Error“. Eine gesperrte Datenbank („SQLITE_BUSY:
  database is locked“) erscheint als Satz, was los ist und was zu tun ist, der technische Text steht nur dahinter.
- Netzfehler: Ist Mietfuchs länger nicht erreichbar, fragt die Seite nicht mehr alle zwei Sekunden nach, sondern in
  wachsendem Abstand (2, 4, 8, 16, höchstens 30 Sekunden), im verborgenen Tab gar nicht und beim Zurückkehren sofort
  einmal. Der Satz zum Netzfehler steht im Seitenfenster nur einmal da (nicht zugleich als Mitteilung) und verschwindet,
  sobald Mietfuchs wieder antwortet.
- Kontoauszug: Was im Einlesefenster zu einem Eingang unbekannter Herkunft gewählt ist (Mieteingang oder Kaution und
  Mietverhältnis), steht danach unter „Offene Umsätze“ als gelber Vorschlag statt „ohne Vorschlag“, auch ohne gemerkten
  Zahler. Eine abgelehnte CSV-Datei nennt den Weg über camt oder MT940 aus dem Online-Banking oder die Erfassung von Hand
  im Mietkonto ([#763](https://github.com/speedone/mietfuchs/issues/763)).
- Hilfe & Begriffe: Der Begriff „Leistungsprinzip“, auf den die Zeile unter „Gesamtkosten“ mit „andere Zeiträume“
  verweist, erklärt jetzt, wie Mietfuchs eine Rechnung des Versorgers über den Jahreswechsel abgrenzt und wie das unter
  „Gesamtkosten“ steht ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizung: „Vorauszahlung wieder zusammenführen“ ab einem Monat in einer getrennt abgerechneten Heizperiode lehnte
  Mietfuchs mit „schon ausgeschaltet“ ab. Jetzt sagt die Meldung, dass die Heizvorauszahlungen dieser Heizperiode zu ihrer
  Heizkostenabrechnung gehören, und ab welchem Monat Zusammenführen ginge
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizkosten: Die Schätzhilfe „Betriebsstrom“ funktioniert jetzt bei der eigenen Heizkostenabrechnung einer Anlage ohne
  zentrales Warmwasser; bisher lehnte sie mit „Die Heizanlage bereitet kein Warmwasser“ ab, weil sie den Betriebsstrom
  immer Heizung und Warmwasser zuordnete. Bei getrennt bereitetem Warmwasser sagt sie, wie Sie ihn im Kostenformular
  erfassen ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Kaution: Trägt ein Mieter mit „Mieter heizt selbst“ eine Position Ihrer Heizanlage (die Abrechnung meldet das als
  Fehler), nennt die Aufstellung zur Kaution die getrennte Heizkostenabrechnung jetzt auch für ihn als ausstehend; die
  Berechnung rechnet ihn dort mit ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Kosten: Bei einer Position nach Zählern verteilt Mietfuchs, wenn alle bewohnten Wohnungen einen Zähler haben, die
  Differenz zum Hauptzähler wie bisher im Verhältnis der Wohnungszähler auf die Wohnungen. Das sagt jetzt ein Hinweis der
  Abrechnung mit den Mengen, bis Sie unter „Verbrauch ohne eigenen Zähler“ eine Verteilung wählen; die Voreinstellung heißt
  „wie bisher: nach den Wohnungszählern“ statt „tragen Sie (wie bisher)“, und die Erklärung darunter nennt, wer die
  Differenz trägt; wer es so will, setzt dort den Haken „So gewollt“, dann entfällt der Hinweis. Keine Zahl ändert sich ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Stammdaten: „Objekt löschen …“ sagt jetzt vor der Rückfrage, was das Löschen sperrt, auch Mietverhältnisse und Zahlungen,
  statt erst nach „Löschen“ abzulehnen; ein leeres Objekt nennt in der Rückfrage die Belege, die danach ohne Objekt auf
  der Seite Belege bleiben ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Objekte: Führt ein Objekt einen abweichenden Vermieter, nennen Formular und Karte des Objekts jetzt im Wortlaut, was aus
  den Einstellungen geerbt wird (Anschrift, Kontakt, IBAN). Beim Speichern mit leeren Feldern fragt Mietfuchs, ob diese
  Angaben für den anderen Vermieter gelten („Übernehmen“ trägt sie am Objekt ein), und für bestehende Objekte fragt die
  Zeile „Vermieter und Bankverbindung“ im Cockpit danach. Gedruckt wird wie bisher
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Stammdaten und Cockpit: Wird bei einem Mietverhältnis eine Pauschale gewählt, aber keine eingetragen, fragt das Formular
  jetzt vor dem Speichern nach; wird ein Teil weiter abgerechnet, sagt die Rückfrage, dass die bisherige Vorauszahlung
  ganz auf diesen Teil angerechnet wird. Hat ein Haus nur Pauschal- oder Inklusivmieter, zeigt das Cockpit oben „keine
  Abrechnung nötig“ statt „Entwurf“ und „Frist in … Tagen“, wie die Zeile darunter
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Stammdaten: Beim Mieterwechsel fragt Mietfuchs jetzt wie auf der Seite Zähler nach, bevor eine Zwischenablesung unter
  dem letzten Stand (oder über dem folgenden, oder mit einem Datum in der Zukunft) gespeichert wird. Bisher ging sie ohne
  Rückfrage durch, und erst die Abrechnung meldete negativen Verbrauch
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Stammdaten: „Personen“ ist beim neuen Mietverhältnis und beim Mieterwechsel nicht mehr mit 2 vorbelegt. Die Zahl geht in
  den Personenschlüssel ein; ohne Eingabe meldet das Formular jetzt „Personenzahl fehlt“ am Feld, statt still 2 zu
  speichern ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizung: Lässt sich der Zeitraum der Heizung nicht ändern, weil an einer Heizperiode schon Angaben hängen, nennt die
  Meldung jetzt genau diese (etwa „CO₂-Angaben“ beim Messdienst) und den passenden Weg. Den Weg über „Niemand“ nennt sie nur
  noch bei der eigenen Heizkostenabrechnung mit erfasstem Anteil nach Verbrauch
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizkosten: Die Karte „CO₂-Kosten“ nennt beim Messdienst jetzt dieselben fehlenden Angaben wie die Abrechnung danach,
  also auch den Anteil des Vermieters in Prozent und die CO₂-Kosten insgesamt. Bisher nannte sie als Mindestangaben nur
  Ausstoß und Wohnfläche, und nach dem Speichern warnte die Abrechnung trotzdem mit 3 % Kürzung
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizkosten: Der Hinweis „Rohrwärme“ erscheint nicht mehr, wenn Sie bei der Einrichtung der eigenen
  Heizkostenabrechnung angegeben haben, dass die freiliegenden Leitungen überwiegend gedämmt sind („Ja, beides“); die
  Regel des § 7 Abs. 1 Satz 3 HeizkostenV gilt nur bei überwiegend ungedämmten Leitungen
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Heizkosten: Fehlt bei der eigenen Heizkostenabrechnung die Skala eines Heizkostenverteilers, ein Gerät oder ein
  Zählerstand, führt „Hier beheben“ jetzt zur Seite Zähler, wo man es behebt, statt zur Seite Heizkosten
  ([#761](https://github.com/speedone/mietfuchs/issues/761)).
- Anschreiben: Nach „In die Staffel übernehmen“ und späterem Wiederöffnen nennt der Brief den Monat der übernommenen Stufe
  statt eines späteren, solange er denselben Betrag ankündigt (sonst einen neuen Monat und in „Zu prüfen“ beide Beträge;
  eine schon zugestellte Anpassung, die das neue Schreiben wiederholt, löst beim Versand keine Rückfrage zum Monat aus),
  und die Übersicht „Ergebnis je Mieter“ nennt, wenn das Mietverhältnis vor der neuen Vorauszahlung
  endet, diesen Grund (bei einer abgeschlossenen Abrechnung das Ende als Tatsache)
  ([#762](https://github.com/speedone/mietfuchs/issues/762)).
- Anmeldung: Endet die Anmeldung, während Mietfuchs im Browser offen ist (Zeit ohne Nutzung abgelaufen, Neustart des
  Containers, in einem anderen Tab abgemeldet), erscheint das Anmeldefenster jetzt von selbst, wenn die Zeit um ist oder
  das Fenster wieder sichtbar wird, und verdeckt die Seite, bis Sie sich angemeldet haben; was Sie eingegeben haben,
  bleibt stehen und lässt sich danach ohne Neuladen speichern; solange druckt Strg+P nur einen Satz. Als Nutzung zählen
  Tippen, Klicken, Mausrad und Wischen, nicht mehr jede Abfrage der offenen Seite im Hintergrund; kurz vor dem Ende fragt Mietfuchs mit „Angemeldet bleiben“ nach. An- und
  Abmelden wirken sofort in allen Tabs desselben Browsers. Neu in der Karte „Anmeldung“: „Automatisch abmelden nach“ mit
  15 Minuten bis 8 Stunden (Voreinstellung 30 Minuten wie bisher). Das Programmfenster bleibt angemeldet. Ist Mietfuchs gar nicht erreichbar (Rechner
  im Ruhezustand, Container startet neu), steht überall „Mietfuchs ist gerade nicht erreichbar. Prüfen Sie, ob Mietfuchs
  noch läuft, und versuchen Sie es dann noch einmal.“ statt des englischen Texts des Browsers „Failed to fetch“, je Ursache
  einmal, und antwortet Mietfuchs wieder, lädt die Seite von selbst nach
  ([#774](https://github.com/speedone/mietfuchs/issues/774)).
- Anschreiben zur Abrechnung: Als bisherige Vorauszahlung (`{VorauszahlungBisher}` und „bisher“ im Satz zu den Teilen für
  Heizung und übrige Nebenkosten) nennt der Brief jetzt die letzte Rate vor der neuen Vorauszahlung, die sich von ihr
  unterscheidet, dieselbe Zahl wie die Übersicht „Ergebnis je Mieter“; „bisher 150,00 €, neu 150,00 €“ steht nicht mehr da. Bisher stand dort die Rate am Ende des Abrechnungszeitraums, auch wenn danach schon eine
  höhere Stufe galt. Endet ein Mietverhältnis vor dem Monat, ab dem die neue Vorauszahlung gilt, kündigt der Brief keine
  Anpassung mehr an, auch keinen eigenen Betrag; das Fenster „Anschreiben bearbeiten“ und die Tabelle je Mieter sagen es.
  Abgeschlossene Abrechnungen drucken weiter, wie sie zugestellt wurden
  ([#762](https://github.com/speedone/mietfuchs/issues/762)).
- Kontoauszug: Ein Umsatz ohne Vorschlag sagt jetzt, warum: Er nennt keine IBAN, die IBAN steht bei keinem
  Mietverhältnis (mit dem Weg, sie in den Stammdaten einzutragen), oder sie steht bei mehreren Mietverhältnissen (mit
  deren Namen, oben in der Auswahl der Zeile). Bisher stand bei allen drei Fällen „Kein Mietverhältnis zu dieser IBAN
  bekannt“. Steht dieselbe IBAN bei mehreren laufenden Mietverhältnissen (etwa Wohnung und Garage desselben Mieters),
  schlägt Mietfuchs das vor, zu dessen Soll oder erfasster Zahlung der Betrag passt; passt keines oder mehrere, bleibt
  es bei der Auswahl von Hand. Ist der Betrag genau die Monatsmiete von einem und keine Miete der anderen, auch nicht im
  Vor- oder Folgemonat, ist der Vorschlag grün wie bei einer eindeutigen IBAN und wird mit „Alle grünen übernehmen“
  gebucht; gelb bleibt er, wenn die IBAN dort nur als gemerkter Zahler steht, das Mietkonto das Soll eines anderen nicht
  kennt oder der Betrag zu einem anderen Mietverhältnis mit dieser IBAN gehören kann (zwei oder drei Monatsmieten, die
  Mieten zweier anderer zusammen, Kaution oder eine Rate davon, offene Nachzahlung, Rückstand); der Grund nennt dann
  dieses Mietverhältnis. Behoben ist dabei auch ein grüner Vorschlag, den es schon
  vorher gab: Läuft am Buchungstag nur eines der Mietverhältnisse mit der IBAN, beginnt aber bald ein weiteres oder
  endete eben eines mit derselben Miete, ist der Eingang jetzt gelb statt grün. In einer Aufteilung steht jeder Teil in
  einem eigenen Rahmen, und wer einen Vorschlag ändert, sieht dessen Grund nur noch als „Der Vorschlag war: …“. Ist ein Eingang genau die Summe der Monatsmieten dieser Mietverhältnisse (oder von genau zweien aus dreien),
  schlägt Mietfuchs gelb die Aufteilung vor, je Mietverhältnis ein Teil in Höhe seiner Miete. Passt ein Betrag zu
  keiner Miete (etwa 9,50 € neben der Stellplatzmiete), schlägt Mietfuchs gelb das Mietverhältnis vor, dem Sie Eingänge
  über genau diesen Betrag von dieser IBAN bisher immer als Miete zugeordnet haben; gespeichert wird dafür nichts, und
  lösen Sie die frühere Zuordnung, entfällt der Vorschlag. In „Gegenseite und Zweck“ steht die IBAN auch neben dem Namen, damit sie
  sich mit der im Mietverhältnis vergleichen lässt
  ([#769](https://github.com/speedone/mietfuchs/issues/769)).
- Kontoauszug einlesen: Bei einem Eingang unbekannter Herkunft ist das Mietverhältnis nur noch nötig, wenn Sie das Konto
  als Zahler merken wollen. Sonst gibt es „später zuordnen“ (der Eingang steht danach unter „Offene Umsätze“), und gibt
  es noch kein Mietverhältnis, sagt das Fenster das, statt eine leere Pflichtauswahl zu zeigen; bisher blieb dort nur
  „privat“ oder Abbrechen ([#769](https://github.com/speedone/mietfuchs/issues/769)).
- MT940: Steht im Unterfeld „?31“ keine IBAN, die IBAN des Zahlers aber genau einmal als Kennung „IBAN+“ im
  Verwendungszweck eines Eingangs und mit stimmiger Prüfziffer, gilt sie als IBAN der Gegenseite; der Umsatz bekommt dann
  einen Vorschlag. Bei Ausgängen und wenn die Kennung die IBAN des eigenen Kontos ist (Lastschrifteinzug), bleibt es bei
  keiner IBAN. Schon eingelesene Umsätze ohne IBAN bleiben so; erst „Zurücknehmen …“ unter „Konten“ und das erneute
  Einlesen des Auszugs trägt die IBAN nach ([#769](https://github.com/speedone/mietfuchs/issues/769)).
- Abrechnung mit Kosten, die ein Fehler aus der Verteilung nimmt (etwa ein Heizkostenverteiler ohne Bewertungsfaktor):
  Das Anschreiben kündigte aus den Vorauszahlungen ein Guthaben an („Der Betrag wird Ihnen erstattet“) und schlug eine
  neue Vorauszahlung vor. Solange die Abrechnung offen ist, nennt es jetzt einen vorläufigen Stand mit dem Betrag, der
  nicht verteilt ist; die Tabelle je Mieter, das Cockpit und der Kostenvergleich zeigen „unvollständig“, und die
  Rückfragen vor Drucken und Abschließen nennen den Betrag. Betroffen sind nur die Mieter, die die Position getragen
  hätten ([#760](https://github.com/speedone/mietfuchs/issues/760)).
- Kacheln mit Brennstoffvorrat (Abrechnung, Kostenvergleich, Cockpit): „Gesamtkosten“ zeigte die Summe der Rechnungen
  statt der Kosten des Zeitraums wie im Brief, und der Vermieteranteil konnte negativ werden, auch nach einer
  berichtigten Rechnung über ein abgeschlossenes Jahr. Jetzt nennt die Kachel die Kosten des Zeitraums mit dem Übertrag
  aus Vorrat und anderen Zeiträumen, darunter die Rechnungen und den Übertrag; die Kontrolle und „Frühere Abschlüsse“
  nennen dieselben Werte, die Steuer zählt weiter die Rechnungen ([#760](https://github.com/speedone/mietfuchs/issues/760)).
- Karte „Vorrat“: Ist der Anfangsbestand schon mit einer früheren Abrechnung umgelegt, stand „Anfangsbestand … · 0,00 €“
  ohne Grund unter dem Feld mit seinem Wert. Die Zeile nennt jetzt den Grund und den Wert laut Eintrag, und eine noch
  nicht gespeicherte andere Antwort sagt, womit Karte und Abrechnung bis zum Speichern rechnen
  ([#760](https://github.com/speedone/mietfuchs/issues/760)).
- Heizanlage entfernen bei aufgeteilter Vorauszahlung: Die Heizvorauszahlung blieb an den Mietverhältnissen und im Druck
  stehen, und „Vorauszahlung wieder zusammenführen“ war mit der Anlage verschwunden. Jetzt nennt „Entfernen …“ vorher die
  Mietverhältnisse und den Weg über „Vorauszahlung wieder zusammenführen“ samt Monat, solange in einem offenen Zeitraum
  eine Heizvorauszahlung gilt, auch nach einem Zusammenführen ab einem späteren Monat ([#760](https://github.com/speedone/mietfuchs/issues/760)).
- Heizanlage entfernen mit Positionen „nach Heizkostenverordnung“: Statt eines Befunds der Datenbank lehnt Mietfuchs
  ab, nennt die Positionen mit Zeitraum und den Weg (bei eigener Heizkostenabrechnung zuerst „Niemand“ wählen, dann
  gehen die Positionen offener Abrechnungen nach Wohnfläche); Positionen abgeschlossener Abrechnungen halten die Anlage.
  Die Karte „Heizung“ fragt vor „Heizanlage entfernen?“ den Server und zeigt eine Sperre gleich als Grund
  ([#757](https://github.com/speedone/mietfuchs/issues/757)).
- Lieferung entfernen: Hängt eine Position an der Lieferung, sagt die Karte „Lieferungen“ jetzt gleich, was zu tun ist,
  mit demselben Satz wie der Server, statt erst zu fragen und zu versprechen, die Positionen würden ohne Abgrenzung
  verteilt ([#757](https://github.com/speedone/mietfuchs/issues/757)).
- „Dieselbe Rechnung?“ bei „Heizung und Warmwasser“: Wie bei den breiten Kostenarten fragt Mietfuchs bei ähnlicher
  Beschreibung oder demselben Rechnungssteller, dazu bei gleichem Betrag und immer, wenn beide Positionen Brennstoff
  sein können (Teil „Brennstoff“, eine Beschreibung wie Heizöl oder Gas, oder keine erkennbare Art wie „Abschläge“ oder
  „Rechnung 4711“). Wartung und Reparatur, Ablesedienst und Gerätemiete oder Brennstoff und Wartung derselben
  Heizperiode lösen mit verschiedenem Rechnungssteller, anderer Beschreibung und anderem Betrag weder die Rückfrage noch
  den Hinweis der Abrechnung aus; mit demselben Rechnungssteller fragen sie weiter ([#757](https://github.com/speedone/mietfuchs/issues/757)).
- Cockpit, Zeile „Zählerstände“ bei eigener Heizkostenabrechnung: Fehlen die Geräte (Heizkostenverteiler, Wärmezähler,
  Werte des Ablesedienstes) oder meldet die Abrechnung eine Warnung zu den Ablesungen, steht die Zeile nicht mehr auf
  „vollständig“, sondern nennt dieselben Sätze wie „Was fehlt noch“ auf der Seite Heizkosten und springt dorthin, wo es
  behoben wird ([#757](https://github.com/speedone/mietfuchs/issues/757)).
- Cockpit: Die Zeile „Verteilbasis“ ist nicht mehr grün, wenn bei einer selbst genutzten Wohnung die Personenzahl fehlt und im Jahr eine Position nach Personenzahl verteilt wird. Sie ist gelb, führt zur Wohnung und sagt, dass die Mieter sonst den Anteil mittragen; der „Nächste Schritt“ nennt solche Punkte vor „Belege nachreichen“. Die Anleitungen zur ersten Abrechnung und zum Mehrfamilienhaus nennen das Feld „Personen im eigenen Haushalt“
  ([#755](https://github.com/speedone/mietfuchs/issues/755)).
- Kaution und Fristen: Ein Mietverhältnis mit Pauschale oder Inklusivmiete und „Mieter heizt selbst“ gilt nicht mehr als ohne Abrechnung. Die Berechnung rechnet es ab (Wartung und Betriebsstrom bleiben umlegbar), jetzt zeigen auch die Aufstellung zur Kaution die ausstehende Abrechnung und „Demnächst fällig“ die Abrechnungsfrist
- Kaution und Fristen: Bei Pauschale oder Inklusivmiete mit „Mieter heizt selbst“ fehlten in „Demnächst fällig“ die Abrechnungsfrist und in der Aufstellung zur Kaution die ausstehende Abrechnung, obwohl Wartung und Betriebsstrom abgerechnet werden
  ([#756](https://github.com/speedone/mietfuchs/issues/756)).

## [0.19.0] – 2026-11-28

### Hinzugefügt

- Programmdatei und Linux-Paket: Womit sich Mietfuchs beim Start öffnet, lässt sich wählen, ohne den Standardbrowser
  des Systems zu ändern ([#735](https://github.com/speedone/mietfuchs/issues/735)). Unter *Einstellungen → Beim Start*
  stehen die Browser, die Mietfuchs auf dem Rechner findet (Firefox, Chromium, Google Chrome, Microsoft Edge, Brave,
  unter Linux auch als Snap oder Flatpak); die Wahl gilt ab dem nächsten Start, auch für einen zweiten Klick im
  Startmenü. Daneben beachtet Mietfuchs die Umgebungsvariable `BROWSER` (mehrere Einträge mit `:`, `%s` für die
  Adresse). Vorrang hat die Einstellung, dann `BROWSER`, dann der Standardbrowser; fehlt der gewählte Browser, nimmt
  Mietfuchs den nächsten und sagt es in der Ausgabe. Ein gewählter Browser und `BROWSER` starten ohne Shell (der
  Standardbrowser unter Windows wie bisher über `cmd /c start`), gespeichert wird nur die Kennung eines gefundenen
  Browsers, und festlegen lässt sich die Wahl nur am Rechner selbst. Im Programmfenster, in Docker und beim Start aus
  dem Quellcode gibt es die Wahl nicht.
- Seite Heizkosten bei eigener Heizkostenabrechnung: Je offener Heizperiode steht zuerst die Karte „Was fehlt noch“ mit
  den nötigen Schritten (Kosten, Anteil nach Verbrauch, Warmwasser, Ablesungen, Verteilung, CO₂, Angaben nach § 6a), je
  mit Stand als Wort und Farbe und einem Knopf zur Seite, auf der der Schritt erledigt wird. Die Liste folgt den
  Hinweisen der Abrechnung: Eine Zeile ist erst erledigt, wenn die Abrechnung zu ihrem Thema keinen Fehler und keine
  Warnung meldet, und sie nennt deren Titel. Ausnahmen und Vereinbarungen, das Blatt für den Messdienst und unter
  „Seltener gebraucht“ Betriebsstrom und § 43 GModG stehen hinter dem Nötigen. Der Untertitel der Seite richtet sich
  nach der Lage (Messdienst, eigene Abrechnung, freie Schlüssel, Etagenheizung); beim Messdienst, bei freien Schlüsseln
  und bei der Etagenheizung bleibt die Reihenfolge der Karten. Bei mehreren Anlagen und nach einem Kesseltausch steht
  jeder Hinweis bei seiner Anlage oder, wo er keiner sicher gehört, bei jeder als weiterer Hinweis; nach einem
  Kesseltausch verweist die alte Anlage bei den Angaben nach § 6a auf die neue. Ein fehlender oder unzulässiger Anteil
  nach Verbrauch heißt unter „Zu prüfen“ jetzt „Anteil nach Verbrauch ungültig“
  ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Vergleichswert eines Durchschnittsnutzers ohne Ablesedienst: Wer selbst abrechnet, findet an der Karte „Angaben zur
  Abrechnung (§ 6a)“ unter „Woher bekomme ich den Vergleichswert ohne Ablesedienst?“ einen Weg: Vergleichsprofile bei
  Verbraucherorganisationen, Energieagenturen oder ähnlichen Einrichtungen (§ 6a Abs. 3 Satz 1 Nr. 2 HeizkostenV), etwa
  der Energieberatung der Verbraucherzentralen (BR-Drs. 643/21, S. 20), ausdrücklich als Auslegung. Hinweis der
  Abrechnung und Meldung beim Speichern nennen den Ablesedienst nur noch, wo Werte eines Ablesedienstes erfasst werden,
  auch bei der monatlichen Verbrauchsinformation. Der Weg steht nur bei Wärmezählern, wo Mietfuchs den Vergleich selbst
  erstellt, und sagt, dass der Wert nur diesen Vergleich erfüllt: Den Vergleich mit dem Vorjahr kann Mietfuchs im
  ersten Jahr der eigenen Abrechnung meist nicht erstellen
  ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Schornsteinfeger bei zentraler Heizung: Rechnen Sie die Heizkosten einer zentralen Heizanlage selbst nach der
  Heizkostenverordnung ab, fragt das Kostenformular bei der Kostenart „Schornsteinfeger“, ob die Rechnung zur zentralen
  Heizung gehört, und stellt die Position auf Wunsch auf „Heizung und Warmwasser“ mit dem Teil Betrieb um; Beschreibung
  und Betrag bleiben. Die Kosten der Messungen nach dem Bundes-Immissionsschutzgesetz und der Reinigung der Anlage
  zählen zu den Kosten des Betriebs der zentralen Heizungsanlage einschließlich der Abgasanlage (§ 7 Abs. 2
  HeizkostenV) und werden dann mit den Heizkosten verteilt statt nach Wohnfläche. Unter „Zu prüfen“ steht dazu ein
  Hinweis je Position mit ihrem Betrag, auch wenn ein Messdienst abrechnet (dort mit dem Satz, dass die Rechnung sonst
  zweimal verteilt sein kann). Gefragt wird nur in Zeiträumen, in denen die eigene Heizkostenabrechnung gilt; war die
  Rechnung für einzelne Mietverhältnisse als nicht vereinbart erfasst, sagt das Formular nach dem Umstellen, dass deren
  Anteil mit den Heizkosten verteilt wird. Eine umgestellte Rechnung des Schornsteinfegers gilt nicht als erfasster
  Betriebsstrom der Heizung. Umgebucht wird nichts von selbst: Für Kaminöfen und Gasthermen einzelner Wohnungen
  bleibt es bei „Schornsteinfeger“ ([#724](https://github.com/speedone/mietfuchs/issues/724)).
- Zweite Vorauszahlung auch für Wasser und Abwasser: Führen Ihre Mieter zwei Vorauszahlungen in einer gemeinsamen
  Abrechnung, galt die zweite bisher fest der Kostenart „Heizung und Warmwasser“. Unter Stammdaten in der Karte
  „Heizung“ wählen Sie jetzt bei aufgeteilter Vorauszahlung, dass sie auch „Wasser/Abwasser“ deckt, etwa weil Ihr
  Messdienst beides abrechnet. Keine Summe der Abrechnung ändert sich: Die Abrechnung, das Anschreiben und „In die Staffel
  übernehmen“ nennen die zweite Vorauszahlung dann „Heizung, Warmwasser und Wasser/Abwasser“, und beim Vorschlag zur
  Anpassung nach § 560 Abs. 4 BGB zählen die Kosten für Wasser und Abwasser zu ihrem Teil. Die Beträge der beiden
  Staffeln tragen Sie selbst passend ein, Mietfuchs verschiebt nichts. Ohne die Angabe bleibt alles, wie es war; eine
  eigene Heizkostenabrechnung je Heizperiode rechnet weiter nur Heizung und Warmwasser ab, und eine abgeschlossene
  Abrechnung behält ihren Wortlaut. Der Export der Abrechnung nennt die Angabe neben `heatingCents` als `coversWater`,
  nur wo sie gilt ([#712](https://github.com/speedone/mietfuchs/issues/712)).
- Sammelbetrag des Messdienstes: Rechnet Ihr Messdienst Heizung, Warmwasser, Kaltwasser und Abwasser in einem Betrag je
  Mieter ab, tragen Sie genau diesen Betrag ein, ohne etwas herauszurechnen. An einer Position „Heizung und Warmwasser“
  mit Einzelbeträgen gibt es dafür den Haken „Der Betrag enthält auch Kaltwasser und Abwasser (der Messdienst rechnet sie
  in einem Betrag je Nutzer ab)“. Er ändert keinen Betrag: Die Abrechnung des Mieters nennt die Zeile dann „Heizung und
  Warmwasser einschließlich Kaltwasser und Abwasser (laut Abrechnung des Messdienstes)“, und eine Warnung meldet, wenn
  daneben eine Position „Wasser/Abwasser“ auf dieselben Mieter umgelegt wird. In der Karte „CO₂-Kosten“ der Seite
  Heizkosten gibt es nach der Antwort „Ja, es gibt eine Abzugszeile“ eine zweite Wahl: die Angaben der Abrechnung
  eintragen wie bisher, oder „Nein, Messdienstabrechnung liegt bei“.
  Mietfuchs prüft und bucht dann keine CO₂-Aufteilung, und die Abrechnung des Mieters verweist statt des Blocks
  „CO₂-Kostenaufteilung“ auf die beiliegende Heizkostenabrechnung des Messdienstes; ein Hinweis nennt die Voraussetzung
  (der Messdienst hat den Anteil des Vermieters vor der Verteilung abgezogen) und erinnert an die Beilage. Weist die
  Abrechnung den Anteil nur aus, gibt es die Wahl nicht, und ein Sammelbetrag passt dort nicht: Heizung und Warmwasser
  und das Wasser sind dann getrennt zu erfassen. Eine Sammelzeile aus Heizung und Wasser ist formell angreifbar: Mietfuchs
  lässt sie zu, warnt aber in der Abrechnung, nennt je Mieter den Betrag, der im schlimmsten Fall nicht nachzufordern
  wäre, und den sicheren Weg (getrennte Positionen); das Lexikon erklärt die „Sammelzeile“ mit den Fundstellen. Ohne
  Haken und ohne die neue Wahl bleibt jede Abrechnung, wie sie war. Im JSON-Export der Abrechnung tragen solche Zeilen
  das neue Feld `includesWater`, die CSV nennt die Kostenart mit dem Zusatz ([#704](https://github.com/speedone/mietfuchs/issues/704)).
- Anpassung der Vorauszahlung je Teil: Führt ein Mietverhältnis die Vorauszahlung getrennt für Heizung und Warmwasser und
  für die übrigen Nebenkosten und rechnen Sie beides in einer Abrechnung ab, nennt das Anschreiben bei der Anpassung nach
  § 560 Abs. 4 BGB auch die beiden Teile mit ihrem bisherigen Betrag. Der Vorschlag teilt sich nach den Kosten dieser
  Abrechnung (die Summe ist der bisherige Vorschlag); bei einem eigenen Betrag geben Sie den Teil für Heizung und
  Warmwasser dazu an. „In die Staffel übernehmen“ trägt dann beide Stufen ein, statt wie bisher bei zwei Staffeln zu
  sperren. Eigene Texte zur Anpassung nennen die Teile mit dem neuen Platzhalter {Aufteilung}; ohne getrennte
  Vorauszahlung bleibt jeder Satz, wie er war ([#704](https://github.com/speedone/mietfuchs/issues/704)).
- Rauchwarnmelder: Nennt die Beschreibung einer umgelegten Kostenposition die Miete von Rauchwarnmeldern, weist die
  Abrechnung darauf hin, dass sie nicht umlagefähig ist (BGH VIII ZR 379/20), und nennt den Betrag, den die Position auf
  Mieter umlegt; umlegbar ist nur die Wartung (BGH VIII ZR 117/21). Nennt sie Rauchwarnmelder ohne Miete oder Wartung,
  fragt ein ruhiger Hinweis nach. Kostenformular und Belegbuchung sagen es schon bei der Eingabe, die Belegauswertung
  ordnet die Miete als nicht umlagefähig ein, und das Lexikon erklärt die Trennung.
  Verteilt wird weiter, wie erfasst ([#714](https://github.com/speedone/mietfuchs/issues/714)).
- Erste Schritte: Die neue Anleitung „Die erste Abrechnung von Anfang bis Ende“ führt von den Einstellungen über
  Objekt, Wohnungen, Mietverhältnisse, Zähler und Kosten bis zu Abschluss, Druck, Versanddatum und Backup; das leere
  Cockpit verlinkt sie, und „Hilfe & Begriffe“ schlägt sie im leeren Bestand vor. Die Checkliste des Cockpits beginnt
  mit „Vermieter und Bankverbindung“ (höchstens gelb, mit Sprung in die Einstellungen), ohne Kosten nennt sie neben
  dem Hochladen der Belege das Erfassen von Hand, und im Kostenformular sagt bei Wasser/Abwasser ein Satz am
  Umlageschlüssel, dass erst Wohnungszähler die Verteilung nach Verbrauch möglich machen
  ([#447](https://github.com/speedone/mietfuchs/issues/447)).
- Fragen und Fehler: „Hilfe & Begriffe“, README und Doku nennen die Diskussionen für Fragen und ein Formular für
  Fehlermeldungen (Version, Betriebsart, Schritte, erwartet, geschehen), mit dem Hinweis, keine echten Mieterdaten,
  Namen oder Belege zu posten ([#447](https://github.com/speedone/mietfuchs/issues/447)).
- Datensicherung: Die Karte „Daten & Sicherung“ der Einstellungen nennt, wann zuletzt ein Backup heruntergeladen
  wurde, und das Cockpit erinnert mit einem ruhigen Hinweis, wenn es Daten gibt und noch kein Backup heruntergeladen
  wurde, das letzte älter als 30 Tage ist oder seither eine Abrechnung abgeschlossen wurde. Den Zeitpunkt merkt sich
  Mietfuchs in `letztes-backup.json` im Datenordner; die Datei geht nicht ins Backup und nicht in den Umzug. In
  „Hilfe & Begriffe“ gibt es dazu die Anleitung „Backup herunterladen, aufbewahren und wiederherstellen“ und den
  Begriff „Backup“ (was nicht enthalten ist, und der Unterschied zu den automatischen Sicherungen im Verlauf).
- Mieterhöhung: Am Mietverhältnis in den Stammdaten rechnet Mietfuchs eine Erhöhung bis zur ortsüblichen
  Vergleichsmiete (§ 558 BGB) oder die Anpassung einer Indexmiete (§ 557b BGB), macht daraus ein Schreiben und trägt
  die neue Miete in die Kaltmiete-Staffel ein. Ohne Mieterhöhung rechnen Mietkonto, Abrechnung und Steuer unverändert
  ([#190](https://github.com/speedone/mietfuchs/issues/190), [#191](https://github.com/speedone/mietfuchs/issues/191)).
  - Angaben: Am Mietverhältnis die Art der Miete (nach Vertrag, Staffelmiete, Indexmiete) und ob der Vertrag
    Mieterhöhungen ausschließt; in der Kaltmiete-Staffel je Stufe ihre Art (Vertragsbeginn oder Vereinbarung, Stufe der
    Staffelmiete, Anpassung der Indexmiete, Zustimmung zur Vergleichsmiete, Modernisierung), bei einer Indexmiete
    Indexmonat, Indexwert und Basisjahr. Am Objekt die Frage, ob in der Gemeinde eine Kappungsgrenzen-Verordnung gilt.
    Liegen Stufen einer Staffelmiete weniger als ein Jahr auseinander, weist das Formular darauf hin. Alle Angaben sind
    freiwillig.
  - Rechnung: frühester Zugang und frühestes Wirksamwerden (Wartefrist tagesgenau ab Mietbeginn, Sperrfrist, nie ein
    Zugang am Monatsersten), Zustimmungs- und Klagefrist mit den Feiertagen des Landes, Kappungsgrenze mit Herleitung
    aus der Miete am Stichtag, Höchstbetrag aus Vergleichsmiete und tatsächlicher Fläche (bei Inklusivmiete mit dem
    enthaltenen Betriebskostenanteil), bei der Indexmiete die neue Miete im Verhältnis der Indexwerte, auf den Cent
    abgerundet. Fehlt eine Angabe oder ist eine Erhöhung nicht möglich, sagt Mietfuchs in ganzen Sätzen, warum.
  - Schreiben: zum Drucken im Briefformat mit Briefkopf, Logo und Briefpapier. Beim Verlangen nach § 558 BGB wählen Sie
    das Begründungsmittel (Mietspiegel mit Name, Stand, Feld und Spanne, Gutachten, drei Vergleichswohnungen mit
    Anschrift und Lage, Mietdatenbank) und beantworten, ob es einen qualifizierten Mietspiegel gibt; seine Angaben
    stehen dann immer im Schreiben. Dazu Empfänger, Bestätigungen zu allen Vermietern und Mietern und ein freier
    Zusatzabsatz; beim Verlangen liegt eine Zustimmungserklärung zum Zurücksenden bei. Das Schreiben wird als Entwurf
    gespeichert und bleibt für den Nachdruck unverändert, auch nach dem Versand.
  - Versand und Antwort: „Als versendet speichern“ rechnet mit dem tatsächlichen Zugang neu und lehnt ab, wenn das
    gedruckte Schreiben dann andere Zahlen oder Fristen nennt. Danach tragen Sie die Antwort des Mieters ein
    (zugestimmt, teilweise, abgelehnt) oder nehmen das Verlangen zurück. Mit der Zustimmung bzw. beim Versand einer
    Indexanpassung steht die neue Miete in der Kaltmiete-Staffel und damit im Mietkonto, in der Abrechnung und in der
    Steuer; Schweigen des Mieters gilt nie als Zustimmung. Abgelehnt wird mit Begründung eine Zustimmung, wenn das
    Mietverhältnis vor dem Wirksamwerden endet, die Rücknahme einer Erhöhung, auf der schon eine spätere Stufe aufbaut,
    und das Verschieben einer Wohnung mit offenem Verlangen in ein anderes Objekt.
  - Cockpit: „Demnächst fällig“ nennt je Mietverhältnis die nächste Stufe einer Staffelmiete in den nächsten 90 Tagen
    (bei der letzten Stufe, ab wann danach ein Verlangen nach § 558 BGB zugehen kann), den frühesten Zugang eines
    Verlangens bzw. einer Indexerklärung, sobald er in 90 Tagen erreicht ist oder schon vorbei, und bei einem
    versandten Verlangen ohne Antwort die Zustimmungsfrist, danach die Klagefrist und zuletzt, dass sie verstrichen
    ist. Der Knopf öffnet das Fenster „Mieterhöhung“. Ohne Angabe der Art der Miete erscheint nichts davon; solange ein
    Entwurf offen ist, sagt das Fenster, dass das Cockpit nicht erinnert.
  - Neu im Lexikon: „Ortsübliche Vergleichsmiete“, „Kappungsgrenze“, „Indexmiete“, „Staffelmiete“,
    „Mieterhöhungsverlangen“, „Zustimmungsfrist“, „Begründungsmittel“ und „Qualifizierter Mietspiegel“.
  - Fenster „Mieterhöhung“ und Druck: Nach Zustimmung, Versand einer Indexanpassung und Rücknahme zeigen die
    Stammdaten sofort die neue Kaltmiete-Staffel. Ohne Namen des Vermieters warnt Mietfuchs im Fenster, am Entwurf und
    vor „Als versendet speichern“, denn die Erhöhung braucht Textform, und dafür muss der Erklärende genannt sein
    (§ 558a Abs. 1, § 557b Abs. 3, § 126b BGB); die Warnung nennt beide Wege (Namen eintragen und neu anlegen, oder
    Namen und Unterschrift von Hand auf den Ausdruck). Gesperrt wird nichts, nur die Bestätigung zum Briefkopf bleibt
    ohne Namen leer. Ein angelegter Entwurf gilt als gespeichert: „Schließen“ fragt erst wieder „Änderungen
    verwerfen?“, wenn Sie danach etwas ändern oder den Entwurf löschen. Fehlt die Art der Miete, führt „Hier beheben“
    an das Feld im Mietverhältnis. Das Schreiben druckt ohne Briefpapier „Seite x von y“ (Chromium); mit Briefpapier
    hält es auf jeder Seite die eingestellten Ränder ein und druckt das Papier der Folgeseiten.
  - Neu ist die Anleitung „Miete erhöhen: Vergleichsmiete oder Indexmiete, Schreiben und Zustimmung“.
- Kompatibilitätszusage für 1.0 ([#447](https://github.com/speedone/mietfuchs/issues/447)): Ab 1.0 lässt sich jeder
  Bestand und jedes Backup aus 1.x in jeder späteren 1.x ohne Handarbeit öffnen und einspielen, eine abgeschlossene
  Abrechnung bleibt, wie sie zugestellt wurde, und Datenordner, Umgebungsvariablen, Docker-Image und Exportformate
  ändern sich in 1.x nicht ohne Vorwarnung; ein Bruch kommt nur mit 2.0. Die Zusage steht in README, MIGRATION.md und
  „Daten & Backup“; MIGRATION.md sagt auch, was bis 1.0 gilt. „Daten & Backup“ nennt, welche Exporte gemeint sind und
  wie sie aussehen (Abrechnung als JSON, Abrechnung als CSV, die beiden CSV-Dateien im ZIP „Belege für die Steuer“),
  „Installation“ führt alle Umgebungsvariablen mit Bedeutung und Voreinstellung auf und sagt, welche nicht zur Zusage
  gehören.
  - Für alle, die den JSON-Export weiterverarbeiten: Die Datei nennt ihre Form mit `format` und `version`. Vorhandene
    Felder behalten Namen, Art und Bedeutung, neue Felder können dazukommen, erst ein entferntes, umbenanntes oder
    umgedeutetes Feld hebt `version`; Texte in Feldern sind Anzeige.
  - Geprüft wird die Zusage bei jeder Änderung: Der JSON-Export eines festen Bestands wird Feld für Feld und jede
    Kopfzeile der CSV-Dateien wortgleich verglichen, und jede Umgebungsvariable (`NKA_…`) im Quelltext muss in der Liste
    stehen oder als intern begründet sein. Dazu liegen Bestände aus 0.13.1 und 0.18.1 im Repo, wie diese Versionen sie
    selbst geschrieben haben: Ihr Backup wird in die aktuelle Version eingespielt und Abrechnung, Verbrauch, Mietkonto
    und Steuer centgenau mit den damaligen Ergebnissen verglichen, und der Nachdruck ihrer abgeschlossenen Abrechnung
    wird wortgleich festgehalten.
- Kontoauszug: Eine Nachzahlung aus der abgeschlossenen Abrechnung wird am Betrag erkannt, auch ohne Verwendungszweck.
  Passt ein Eingang genau zur offenen Nachzahlung (abzüglich schon gebuchter Zahlungen der Art „Abrechnung“) oder zu
  Monatsmiete plus Nachzahlung, und ist das Mietkonto sonst ausgeglichen, schlägt Mietfuchs gelb „Abrechnung“ bzw. die
  Aufteilung in Miete und Nachzahlung vor. Ein Ausgang an den Mieter in Höhe eines offenen Guthabens wird als dessen
  Auszahlung vorgeschlagen. Es zählen nur abgeschlossene Abrechnungen; eine wieder geöffnete nicht
  ([#308](https://github.com/speedone/mietfuchs/issues/308)).
- Cockpit: Die Karte „Demnächst fällig“ zeigt für das gewählte Objekt, welche Fristen abgelaufen sind oder in den
  nächsten 90 Tagen enden, nach Datum geordnet und je mit einem Knopf an die passende Stelle: die Abrechnungsfrist
  jedes Zeitraums, dessen Abrechnung noch nicht als versendet markiert ist (auch abgeschlossen ohne Versanddatum), nach
  dem Versand die Einwendungsfrist der Mieter (gerechnet ab dem Versanddatum, deshalb als ungefähr gekennzeichnet),
  die Kaution ausgezogener Mieter, solange noch Geld bei Ihnen liegt (ohne feste Frist, die das Gesetz nicht nennt), und
  die Eichfristen der Zähler schon ein Jahr vorher. Die bisherige Karte „Kaution nach Auszug“ ist darin aufgegangen.
  Neu im Lexikon: „Einwendungsfrist“ ([#190](https://github.com/speedone/mietfuchs/issues/190)).
- Zähler: Eine Ablesung lässt sich bearbeiten (✎ in ihrer Zeile), statt sie zu löschen und neu anzulegen. Vor dem
  Speichern fragt Mietfuchs nach, wenn der Stand unter dem vorigen Stand desselben Zählers liegt und kein Zählerwechsel
  angehakt ist, wenn er über dem folgenden Stand liegt oder wenn das Datum in der Zukunft liegt; speichern können Sie
  trotzdem. Bei einem Zählerwechsel zählt dabei der Endstand des alten Zählers, beim Heizkostenverteiler verweist die
  Rückfrage auf den Stichtagswert. Das Datum einer neuen Ablesung ist mit dem heutigen Tag vorbelegt, wenn heute im
  gewählten Abrechnungszeitraum liegt; ein Hinweis am Feld sagt es, solange Sie es nicht geändert haben.
- Belege: Eine Rechnung mit vielen Zeilen, etwa die Jahresrechnung eines Versorgers als E-Rechnung, lässt sich als eine
  Kostenposition buchen. Unter der Tabelle steht dafür „Alle Zeilen als eine Position anlegen“: Kostenart und
  Beschreibung wählen, das Fenster nennt vorher Position und Summe. Gutschriften bleiben offen und werden mit Betrag
  genannt, ein §35a-Lohnanteil kommt nur mit Häkchen mit, und im Verlauf stehen die beiden Schritte der Buchung
  unterscheidbar („1 Zeile angelegt“, „13 Zeilen verknüpft“). Wer Zeile für Zeile
  bucht, findet nach dem Anlegen der ersten Zeile deren Position bei den übrigen unter „Was geschieht?“. Bereits
  bezahlte Abschläge stehen als Hinweis an der Auswertung und färben nicht mehr jede Zeile rot; die Zeilen sind dann
  gelb und nicht vorab angehakt, weil einzeln gebuchte Abschläge sonst doppelt zählten. Gleichlautende Begründungen
  mehrerer Zeilen stehen einmal.

### Geändert

- Übersichtlicher: Die Seitenleiste passt bei 900 Pixeln Fensterhöhe ohne Scrollen, und die leere Seite Kontoauszug
  zeigt den Knopf „Kontoauszug einlesen“ nur einmal.
- CO₂-Kosten bei Abrechnung durch einen Messdienst: Hilfetext und Anleitung nennen jetzt auch für die Abrechnung von
  ista, wo die Summe der Kosten aller Nutzer steht (Abschnitt „Aufteilung der Gesamtkosten“, Zeile „Heiz- und
  Warmwasserkosten“) und wie die Abzugszeile des CO₂-Anteils des Vermieters heißt; Grundlage ist die öffentliche
  Musterabrechnung 2025. Die Anleitung zur Messdienstabrechnung sagt außerdem, dass ein „Kaltwasseranteil für
  Warmwasser“ zu „Heizung und Warmwasser“ gehört und nicht noch einmal unter „Wasser/Abwasser“ erfasst wird
- Abrechnung durch einen Messdienst, zwei Vorbelegungen: „Vorauszahlung aufteilen“ schlägt ohne gewählten Monat den
  Beginn des noch nicht abgeschlossenen Vorjahrs vor, wenn es darin ein Mietverhältnis gab (vorher den laufenden
  Zeitraum; die Abrechnung des Vorjahrs hatte dann nur eine Vorauszahlung). Ist die Heizung als „Messdienst“
  eingerichtet, bekommt eine neue Position „Heizung und Warmwasser“ den Umlageschlüssel „Einzelbeträge je Mieter“
  vorgeschlagen statt „nach Wohnfläche“. Die Karte „Heizung“ der Stammdaten sagt, wann die Heizung einzurichten ist,
  und der Satz zum Rest bei Einzelbeträgen nennt neben dem Leerstand den vorab abgezogenen CO₂-Anteil
  ([#704](https://github.com/speedone/mietfuchs/issues/704)).
- Nutzerwechselgebühr in der Messdienstabrechnung: Berechnet der Messdienst dem ausziehenden Mieter eine
  Nutzerwechselgebühr oder die Kosten der Zwischenablesung, sind das Verwaltungskosten des Vermieters, soweit der
  Mietvertrag nichts anderes regelt (BGH VIII ZR 19/07). Beim Auslesen der Messdienstabrechnung zeigt die Prüfansicht
  sie an der Zeile des Nutzers gesondert und nimmt sie aus seinem Betrag heraus; mit dem Haken „Laut Mietvertrag
  trägt der Mieter die Gebühr“ bleibt sie darin. Der Betrag der Position ändert sich nicht, die Gebühr liegt mit dem
  Rest beim Vermieter. Kostenformular, Anleitung und Lexikon sagen dasselbe für die Eingabe von Hand
  ([#713](https://github.com/speedone/mietfuchs/issues/713)).
- Einzelbeträge vom Messdienst: Nimmt der Messdienst die Vorauszahlungen in seine Abrechnung auf, nennt er je Mieter
  Kosten, Vorauszahlung und eine Nachzahlung oder ein Guthaben. Kostenformular, Prüfansicht des Auslesens, Lexikon und
  Anleitung sagen jetzt ausdrücklich, dass die Kosten einzutragen sind und nicht dieser Saldo (sonst wäre die
  Vorauszahlung doppelt angerechnet). Ein negativer Einzelbetrag wird im Formular benannt und nicht mehr still als 0
  gezählt, und die KI bekommt dieselbe Vorgabe für das Auslesen.
- Zähler: Im Zählerformular heißt die Sparte „Sonstiges“ in der Auswahl „Sonstiges (z. B. Gaszähler)“. Ein Satz unter
  der Sparte sagt bei „Wärme“, dass ein Gaszähler (m³) in die Sparte „Sonstiges“ gehört, und bei „Sonstiges“, dass dort
  die Einheit des Zählers einzutragen ist und er für die Heizkosten erst als Versorgungszähler einer Heizanlage zählt;
  das Feld der Einheit zeigt dort „z. B. m³“. Die Rolle „Versorgungszähler der Heizanlage“ nennt je Sparte ihr Beispiel
  (Gaszähler, Fernwärmezähler, Stromzähler der Wärmepumpe). An der Rechnung ändert sich nichts
  ([#705](https://github.com/speedone/mietfuchs/issues/705)).
- Schneller mit großem Bestand: Mietfuchs liest die Daten nur noch neu, wenn sich etwas geändert hat. Listen
  antworten bei fünf Häusern und zehn Jahren in unter 20 statt rund 200 ms, Mietkonto, Abrechnung und Steuer
  deutlich schneller ([#651](https://github.com/speedone/mietfuchs/issues/651)).
- Stammdaten: Eine Wohnung lässt sich in ein anderes Objekt verschieben, etwa wenn sie im falschen Objekt angelegt wurde
  oder ein Haus nachträglich aufgeteilt ist. Das Feld „Objekt“ erscheint beim Bearbeiten erst ab dem zweiten Objekt; vor
  dem Speichern fragt Mietfuchs nach und nennt, was mitwandert (Mietverhältnisse samt Zahlungen, Staffeln und Kaution).
  Abgelehnt wird mit Begründung, was zum bisherigen Objekt gehört, und jeder Wechsel, der eine abgeschlossene Abrechnung
  beträfe: Nennt eine abgeschlossene Abrechnung des bisherigen Objekts die Wohnung, oder hat das neue Objekt einen
  Zeitraum abgeschlossen, in dem ein Mietverhältnis der Wohnung lief. Neu geprüft werden dabei auch Rechnungen einer
  Etagenheizung, CO₂-Beträge, Korrekturen der Heizvorauszahlung, verrechnete CO₂-Erstattungen, Antworten zu fehlenden
  Zwischenablesungen, Jahreskorrekturen in einem anderen Abrechnungsrhythmus und Heizvorauszahlungen bei getrennter
  Heizkostenabrechnung; vorher hätte die Schnittstelle solche Wechsel angenommen, und das eigene Backup hätte sich
  danach nicht mehr einspielen lassen ([#180](https://github.com/speedone/mietfuchs/issues/180)).
- Kaution: „Aufstellung drucken“ druckt die Aufstellung zum Auszug jetzt als Brief wie Abrechnung und Mieterhöhung, mit
  Absender, Anschrift des Mieters für den Schriftverkehr, Ort und Datum, Wohnung und Objekt im Betreff, Gruß und
  Unterschriftszeile, auf Wunsch mit Logo und Briefpapier. Bleibt etwas auszuzahlen, fragt der Brief nach dem Konto oder
  nennt die letzten vier Stellen der beim Mietverhältnis hinterlegten IBAN. Der Text steht fest; er nennt, was gebucht
  und was mit Grund einbehalten ist, und keine Frist. Fehlt der Name des Vermieters, weist das Fenster darauf hin.
- Kontoauszug: Nennt der Verwendungszweck einer Auszahlung an den Mieter die Kaution, ist „Kaution zurückgezahlt“
  vorbelegt statt „Nachzahlung oder Guthaben“, solange laut Buchungen noch Kaution bei Ihnen liegt oder keine gebucht
  ist. Ist für das Mietverhältnis noch kein Eingang der Kaution gebucht, sagt die Ablehnung beim Buchen, dass zuerst der
  Eingang unter „Kaution führen“ in den Stammdaten zu buchen ist.
- Kontoauszug: Vorschau und Mitteilung beim Einlesen sagen „eingelesen“ statt „übernommen“: vorher, wie viele Umsätze
  eingelesen werden und dass dabei nichts gebucht wird, danach, dass sie unter „Offene Umsätze“ zuzuordnen sind.

### Behoben

- Druck: Oben und unten auf dem Blatt standen Adresse, Datum und Seitenzahl des Browsers. Chrome, Edge, das
  Programmfenster und Firefox drucken sie nicht mehr. Die Ränder bleiben gleich; in Firefox fasst eine Seite etwas
  mehr, Seitenumbrüche können dort um wenige Millimeter wandern. In
  Safari lässt sich das nicht aus der Seite abschalten, dort nennen die Fenster „Drucken“ der Abrechnung, der Kaution und
  der Mieterhöhung den Weg im Druckfenster von Safari. „Seite x von y“ beim Druck einer einzelnen Abrechnung bleibt in
  Chrome und Edge; Firefox und Safari kennen dafür keinen Weg in der Seite
  ([#735](https://github.com/speedone/mietfuchs/issues/735)).
- Erfassung der eigenen Heizkostenabrechnung direkt ändern: Wechseln Sie etwa von Heizkostenverteilern zu den Werten
  eines Ablesedienstes, ging das bisher nur über „Niemand“ und eine neue Einrichtung, und dabei gingen der Anteil nach
  Verbrauch und Teil und Ziel jeder Heizposition verloren. In den Stammdaten steht in der Karte „Heizung“ jetzt
  „Erfassung ändern“. Die neue Erfassung gilt ab dem Beginn der gewählten Heizperiode; Anteil nach Verbrauch,
  Wärmeschutz, Warmwasserbereitung und Teil und Ziel der Heizpositionen bleiben, frühere Heizperioden rechnen mit ihrer
  Erfassung weiter, und eine abgeschlossene Abrechnung ändert sich nicht. Zählen danach Ablesungen, Werte des
  Ablesedienstes oder Schätzungen nach § 9a nicht mehr, nennt Mietfuchs sie vorher und fragt nach; gelöscht wird nichts,
  und zurückgestellt zählen sie wieder. In der Heizperiode eines Kesseltauschs, in der noch die alte Anlage heizte, geht
  der Wechsel erst ab der nächsten Heizperiode ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Neue Position „Heizung und Warmwasser“ bei einer Heizung mit Messdienst: Wählte man die Kostenart, bevor die
  Heizanlagen geladen waren, blieb der Schlüssel auf „nach Wohnfläche“ statt „Einzelbeträge“, und wer nicht umstellte,
  verteilte die Heizkosten nach Fläche. Der Vorschlag folgt jetzt den später geladenen Angaben (Heizanlagen, Positionen,
  Zähler), solange im Formular außer Beschreibung, Betrag, Rechnungssteller, Beleg und Daten nichts eingegeben ist; jede
  andere Eingabe und bestehende Positionen bleiben, wie sie sind
  ([#704](https://github.com/speedone/mietfuchs/issues/704)).
- Eigene Heizkostenabrechnung, Wohnung ohne Anschluss an das Warmwasser (etwa mit Durchlauferhitzer, in den Stammdaten
  unter „Weitere Angaben - Anschlüsse“): Sie zählte im Topf Warmwasser als Wohnung ohne Warmwasserzähler, bekam den
  Durchschnitt der übrigen zugerechnet oder trug nach Fläche mit, mit einer Warnung und Kürzung, die nicht passten; ganz
  ohne Warmwasserzähler im Haus trug sie schon bisher Warmwasser nach Fläche. Jetzt nimmt sie am Warmwasser nicht teil,
  weder mit Verbrauch noch mit Fläche; die Heizung bleibt, wie sie ist. Den Haken „Warmwasser“ unter „Weitere Angaben -
  Anschlüsse“ bietet das Formular jetzt auch ohne Warmwasserzähler im Objekt an, wenn eine selbst abgerechnete Anlage mit
  Warmwasser die Wohnung versorgt, und bei Werten eines Ablesedienstes braucht eine solche Wohnung keinen Warmwasserwert.
  Hat keine Wohnung einen Anschluss an das Warmwasser, verteilt Mietfuchs die Heizung, statt die ganze Anlage zu sperren;
  der Teil Warmwasser steht dann beim Vermieter, und ein Hinweis nennt den Betrag und die Einstellung der Anlage.
  Abgeschlossene Abrechnungen bleiben, wie sie zugestellt sind; der Vergleich mit der heutigen Berechnung kann dort eine
  Abweichung zeigen ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Eigene Heizkostenabrechnung, eine Wohnung ohne Gerät: Hatte eine Wohnung keinen Heizkostenverteiler (oder
  Wärme- bzw. Warmwasserzähler), die übrigen aber schon, verteilte Mietfuchs die ganze Anlage nicht; alle Heizkosten
  standen beim Vermieter, jeder Mieter bei 0,00 €, auch für ein Jahr, in dem das Gerät wirklich fehlte. Jetzt rechnet die
  Wohnung mit dem Durchschnitt je m² der abgelesenen Wohnungen, und die übrigen bleiben nach Verbrauch; entschieden ist
  dieser Fall nicht, die Wahl ist eine Festlegung von Mietfuchs (Begründung in der Anleitung „Heizkosten selbst
  abrechnen“). Liegt die Fläche ohne erfassten Verbrauch über 25 % (§ 9a Abs. 2 HeizkostenV) oder ist keine Wohnung
  abgelesen, geht der Topf nur nach Fläche. Eine Warnung je Topf nennt die Wohnung und die Kürzung um 15 % nach § 12
  Abs. 1 Satz 1 HeizkostenV je Mieter in Euro, nur für diesen Topf: sicher für die Mieter der Wohnung ohne Gerät,
  vorsorglich für die übrigen. Dazu der Weg: Gerät auf der Seite „Zähler & Stände“ anlegen, und war eines eingebaut und
  ist ausgefallen, es dort anlegen und den Verbrauch unter „Schätzung (§ 9a)“ schätzen. Mit vollständigen Geräten ändert
  sich keine Zahl; Werte eines Ablesedienstes, die für eine Wohnung fehlen, sperren weiter, bis sie eingetragen oder
  geschätzt sind. Für bestehende Daten ist nichts zu tun: Abgeschlossene Abrechnungen bleiben, wie sie zugestellt sind;
  war bei einer davon eine Wohnung ohne Gerät, kann der Vergleich mit der heutigen Berechnung dort eine Abweichung
  zeigen ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Laufende Heizperiode erfassbar: Rechnet Ihre Heizung in einem anderen Zeitraum ab als das Objekt (etwa Juli bis Juni
  bei einem Objekt im Kalenderjahr), steht die laufende Heizperiode jetzt schon im laufenden Abrechnungszeitraum zur
  Wahl, auf der Seite Heizkosten und im Kostenformular. Kosten, Lieferungen und die monatliche Verbrauchsinformation
  lassen sich damit erfassen, sobald sie anfallen; abgerechnet wird die Heizperiode weiter in dem Zeitraum, in dem sie
  endet. Die Seite Kosten zeigt ihre Positionen mit einem Vermerk und zählt sie nicht in die Summe. Eine Heizposition aus
  der Zeit vor Beginn Ihrer eigenen Heizkostenabrechnung behält im Kostenformular den freien Umlageschlüssel, statt den
  nach Heizkostenverordnung zu verlangen, den Mietfuchs dann beim Speichern ablehnte; wechseln Sie die Heizperiode hin
  und zurück, stellt das Formular Schlüssel und Ziel wieder her, die es selbst gesetzt hatte, auch nach „Auf „Heizung und
  Warmwasser“ umstellen“ bei einer Rechnung des Schornsteinfegers. Die Karten „Lieferungen“ und „Messdienstabrechnung
  auslesen“ speichern den Beleg, bevor die KI ihn liest: Bricht die Auswertung ab, liegt er auf der Seite Belege unter
  „Ohne Position“ ([#690](https://github.com/speedone/mietfuchs/issues/690)).
- Zweimal derselbe Datenordner: Startete Mietfuchs (Fenster, Programmdatei, Paket oder Store), während ein anderes
  Mietfuchs auf demselben Datenordner gerade seine Datenbank öffnete, etwa beim ersten Start oder nach einem Update auf
  einem langsamen Rechner, hielt der neue Start den anderen für abwesend, weil der länger als anderthalb Sekunden nicht
  antwortete, und lief ebenfalls; meist ohne geöffnete Datenbank („gesperrt“), selten mit. Daten gingen dabei nicht
  verloren. Antwortet der Port, den die Lauf-Datei im Datenordner nennt, nicht, wartet Mietfuchs jetzt bis zu
  30 Sekunden auf eine Antwort und sagt das auf der Konsole bzw. im Protokoll (unter Linux außerhalb des Fensters auch
  als Mitteilung). Antwortet das andere Mietfuchs, öffnet es wie bisher dessen Oberfläche oder meldet es; schweigt der
  Port weiter, startet Mietfuchs selbst ([#694](https://github.com/speedone/mietfuchs/issues/694)).
- Objekt beim Ändern prüfen: Der Server prüft beim Ändern, Löschen und Versenden, ob der Datensatz zum genannten Objekt
  gehört, und beim Anlegen und Ändern, ob die gewählte Wohnung, das Mietverhältnis oder der Zähler dazu gehört. Bisher
  nahm er dafür allein die Kennung; in der Oberfläche fiel das nicht auf, weil sie nur Datensätze des gewählten Objekts
  zeigt. Ausnahme waren zwei Fenster: Verschob das eine eine Wohnung in ein anderes Objekt, landete eine Zahlung, die das
  andere danach anlegte, ohne Rückfrage dort. Die Oberfläche nennt das gewählte Objekt jetzt bei jedem Anlegen, Ändern,
  Löschen und Versenden. Passt es nicht, lehnt der Server ab, etwa
  mit „Diese Zahlung gehört zu „Lindenstraße 7“, gewählt ist „Gartenweg 3“. Geändert wurde nichts. Wechseln Sie zu
  „Lindenstraße 7“ oder laden Sie die Seite neu.“; im Verlauf entsteht dabei kein Eintrag. Das gilt für Wohnungen,
  Mietverhältnisse, Kostenpositionen, Zähler, Ablesungen und Zahlungen, für Heizanlagen samt ihrer Heizperioden und
  Heizkostenabrechnungen, für Lieferungen, CO₂-Erstattungen, Kautionsbuchungen, Mieterhöhungen, den Mieterwechsel und
  fehlende Zwischenablesungen. Skripte, die kein Objekt nennen, arbeiten weiter wie bisher
  ([#692](https://github.com/speedone/mietfuchs/issues/692)).
- Kontoauszug: Ein Mieteingang tilgte nach der Zuordnung immer die älteste offene Forderung, auch wenn der
  Verwendungszweck den Monat nannte („Miete November“). Nennt der Zweck eindeutig einen Monat, passt der Betrag zum
  Soll dieses Monats und ist daneben noch etwas anderes offen, steht der Monat gelb als Vorschlag im neuen Feld „Für
  Monat (laut Verwendungszweck)“ der Zuordnung; Sie bestätigen ihn mit „Buchen“ oder leeren das Feld, und von Hand
  lässt er sich dort auch eintragen. Erkannt wird streng: zwei Monate, ein Zeitraum („ab Januar“), ein Datum, Namen
  und Straßen wie „August“ oder „Mai-Str.“, Abkürzungen ohne Jahr und Zwecke mit „Nachzahlung“, „Kaution“ oder
  „Guthaben“ ergeben keinen Vorschlag; ohne Jahr gilt ein Monat nur nahe am Buchungstag, auch über den Jahreswechsel.
  Ist sonst nichts offen, ändert der Monat nichts und die Zeile bleibt grün. Ohne erkennbaren Monat bleibt alles wie
  bisher (§ 366 Abs. 2 BGB). Mit Monat tilgt die Zahlung diesen Monat (§ 366 Abs. 1 BGB); das ändert auch die
  Aufteilung in der Steuerübersicht. Lösen, Rücksprung und Backup tragen den Monat mit der Zahlung
  ([#693](https://github.com/speedone/mietfuchs/issues/693)).
- Seite Zähler: Ist der Zeitraum für einen Zähler nicht durch Ablesungen gedeckt, steht am Zähler jetzt derselbe Satz
  wie in der Cockpit-Zeile „Zählerstände“ („Ohne Ablesung vom … bis …“), mit dem Knopf „+ Ablesung anlegen“; wer im
  Cockpit „Stände erfassen“ wählt, sieht so, welcher Zähler gemeint ist. Der Satz steht nur an Zählern, die das Cockpit
  meldet ([#693](https://github.com/speedone/mietfuchs/issues/693)).
- Schreiben und Druck: Mit Briefpapier liegt das Papier der Seite nach dem Anschreiben wieder an der Blattkante (vorher
  3,2 mm zu tief), ohne Anschreiben auf jeder Seite nur einmal, und das Logo steht im freien Bereich zwischen dem Rand
  oben und dem Datum, statt den Kopf des Briefpapiers zu überdecken; lässt der Rand oben dafür zu wenig Platz, druckt
  es nicht, und die Fenster zum Drucken sagen es. Eine lange E-Mail-Adresse im Briefkopf bricht nur nach dem @ und vor
  einem Punkt um. Im Rumpfzeitraum sagt der Satz zur neuen Vorauszahlung, wie hochgerechnet wurde, statt „ein Zwölftel Ihrer
  Jahreskosten“. Die Seite Steuer bietet das ZIP „Belege für die Steuer“ an. Die Anleitung zur Einliegerwohnung
  nennt beide Sätze von § 556a Abs. 1 BGB. Ein Guthaben nach dem Auszug hat einen eigenen Baustein „Guthaben nach dem
  Auszug“, der nach der Bankverbindung fragt, statt die Verrechnung mit der nächsten Mietzahlung anzukündigen; er gilt,
  wenn das Mietverhältnis im abgerechneten Zeitraum oder vor dem Brief endet (nicht bei einem Umzug im selben Haus), und
  lässt sich wie jeder Baustein ändern; ein eigener Text zum Guthaben beim Mietverhältnis gilt weiter, einen eigenen in
  Vorlage oder Objekt nennen das Fenster „Anschreiben bearbeiten“ und „Zu prüfen“ ([#691](https://github.com/speedone/mietfuchs/issues/691)).
- Einstellungen in zwei Fenstern: Speicherte ein zweites Fenster mit altem Stand die Karte „Vermieter & Zahlung“, die
  Druckeinstellungen oder die KI-Belegauswertung, überschrieb es still, was im ersten inzwischen geändert war, etwa die
  IBAN im Brief. Jetzt lehnt Mietfuchs das Speichern ab, nennt, was inzwischen geändert wurde, mit dem Wert von jetzt,
  und zeigt diesen Stand; was Sie selbst geändert haben, bleibt stehen. Haben beide Fenster dieselbe Angabe geändert,
  oder Name und IBAN bzw. Name und Anschrift getrennt voneinander, entscheiden Sie vor dem erneuten Speichern, was
  gelten soll. Verglichen wird nur, was die jeweilige Karte speichert; beim Öffnen der Seite holen die Karten den Stand
  von jetzt ([#692](https://github.com/speedone/mietfuchs/issues/692)).
- Heizkostenverteiler ohne Skala: Unter „Zähler & Stände“ ließ sich ein Heizkostenverteiler anlegen, ohne die Skala zu
  wählen; in der Liste stand danach nur „Skala fehlt“. Ohne Skala verteilt die eigene Heizkostenabrechnung die
  Heizkosten nicht (sie bleiben mit einem Fehler unter „Zu prüfen“ beim Vermieter). Die Skala ist jetzt eine
  Pflichtangabe, im Formular mit Meldung am Feld und ebenso am Server. Ein Gerät, das schon ohne Skala gespeichert ist,
  bleibt bearbeitbar; das Feld sagt dort, dass die Skala fehlt. Ist für ein solches Gerät ein Bewertungsfaktor
  gespeichert, bleibt er beim Speichern erhalten (vorher fiel er still weg), und das Formular verlangt die Skala, denn
  erst sie sagt, ob der Faktor gilt. Die Hilfe am Feld nennt, wo die Skala steht, auch ohne
  Messdienst: in der Montage- oder Bedienungsanleitung des Herstellers oder im Ableseprotokoll, und woran eine frühere
  Heizkostenabrechnung sie erkennen lässt ([#723](https://github.com/speedone/mietfuchs/issues/723)).
- Lieferung ohne verknüpfte Kostenposition: Stand eine Brennstoffrechnung auf der Seite Heizkosten als Lieferung und
  ihr Betrag als Kostenposition, ohne dass beide verknüpft waren, nannte die gedruckte Abrechnung unter „Brennstoff“
  „0,00 € von 0,00 €“, und nichts wies darauf hin. Jetzt steht unter „Zu prüfen“ ein Hinweis, der die Lieferung und die
  in Frage kommende Position nennt und zur Karte „Lieferungen“ führt; die Abrechnung nennt die Lieferung bis dahin mit
  Anteil und CO₂-Ausstoß, aber ohne Betrag. Endet die Rechnung erst in der folgenden Heizperiode, nennt der Hinweis
  diese, denn nur dort lässt sich die Position verknüpfen; den Teil für die frühere Heizperiode bucht Mietfuchs danach
  selbst herüber. Kein Betrag der Abrechnung ändert sich
  ([#722](https://github.com/speedone/mietfuchs/issues/722)).
- Karte „Heizung“, wenn die Mieter selbst heizen: Was es bedeutet, dass jeder Mieter einen eigenen Vertrag für seine
  Heizung hat, stand nur in einer Meldung, die nach wenigen Sekunden verschwand; danach zeigte die Karte wieder
  „Optional“ und „Heizung einrichten“. Solange es keine Heizanlage gibt und alle laufenden Mietverhältnisse des Objekts
  auf „Mieter heizt selbst“ stehen, sagt die Karte das jetzt dauerhaft: keine Heizkostenabrechnung des Hauses, Wartung der
  Thermen, wenn sie umlegbar vereinbart ist, als Kostenposition mit Direktzuordnung je Wohnung, CO₂-Erstattung nur auf
  Verlangen des Mieters, mit den Fristen zum Aufklappen und einem Knopf „Ändern“. Steht eine Wohnung leer, spricht der
  Satz nur von den vermieteten Wohnungen. Richten Sie über „Ändern“ eine Heizanlage ein, deren Brennstoff oder Wärme Sie
  beziehen, bietet die Karte an, die Mietverhältnisse der versorgten Wohnungen wieder auf „Vorauszahlung mit Abrechnung“
  zu stellen. Die Meldung nach dem Einrichten ist kurz ([#721](https://github.com/speedone/mietfuchs/issues/721)).
- Cockpit, Zeile „Zählerstände“: Mit eigener Heizkostenabrechnung nach Heizkostenverordnung stand dort „Keine
  verbrauchsabhängige Umlage - Ablesungen nicht erforderlich“, obwohl die Heizkosten nach Ablesungen verteilt werden. Die
  Zeile nennt jetzt die Heizperiode, wenn die Stände vollständig sind, und sonst, was fehlt (etwa „Für „Wärme EG“ fehlt
  ein Stand zum 31.12.2025“), mit Sprung zur Seite Zähler oder Heizkosten; das geht auch einer Heizposition vor, die nicht
  nach Verbrauch verteilt wird ([#721](https://github.com/speedone/mietfuchs/issues/721)).
- Kostenformular: Die Frage „Läuft dieser Betriebsstrom über den Stromzähler des Hauses?“ stand an jeder Position
  „Heizung und Warmwasser“, auch bei Heizöl, Gasrechnung und Wartung. Sie erscheint jetzt nur noch, wo die Position
  Betriebsstrom sein kann: wenn die Beschreibung Strom, eine Pumpe oder den Brenner nennt, wenn die Heizanlage eine
  Wärmepumpe oder Stromheizung ist, wenn unter „Weitere Angaben“ der Teil „Betrieb“ gewählt ist oder wenn die Frage an
  der Position schon beantwortet ist. Gespeicherte Antworten bleiben. Der Hinweis „Abzug des Betriebsstroms fehlt“ sagt bei
  einer Heizposition ohne Teil zuerst, dass Sie dort den Teil „Betrieb, Wartung, Strom der Heizung“ wählen; dann erscheint
  die Frage ([#721](https://github.com/speedone/mietfuchs/issues/721)).
- „Dieselbe Rechnung?“ fragt gezielter: Die Rückfrage beim Anlegen einer Kostenposition und der Hinweis „Mögliche
  doppelte Position“ kamen auch bei zwei Heizpositionen, die nichts verbindet („Wartung Ölheizung“ gegen „Heizöl“), und
  bei Wartungsrechnungen, die verschiedenen Wohnungen direkt zugeordnet sind. Bei „Heizung und Warmwasser“ bleibt es
  jetzt still, wenn erkennbar verschiedene Arten von Heizkosten dastehen: verschiedene Teile der Heizkosten unter „Weitere
  Angaben“, oder Beschreibungen, die etwa Wartung, Schornsteinfeger, Messdienst oder Betriebsstrom gegen Brennstoff nennen.
  Zwei Brennstoff- oder Energiepositionen fragen immer (Abschläge gegen Jahresrechnung, Schätzung aus dem Vorjahr gegen
  die Rechnung, dieselbe Rechnung brutto und netto). Positionen mit Direktzuordnung an verschiedene Wohnungen gelten bei
  jeder Kostenart als verschiedene Rechnungen. Derselbe Betrag, eine ähnliche Beschreibung oder derselbe Rechnungssteller
  fallen weiter auf, alle übrigen Kostenarten fragen wie bisher ([#721](https://github.com/speedone/mietfuchs/issues/721)).
- Heizung ändern auf „Jede Wohnung hat eine eigene Heizung“ mit Vertrag beim Mieter: Die Karte „Heizung“ ließ die
  bestehende Heizanlage stehen und stellte nur die Mietverhältnisse auf „Mieter heizt selbst“; die Abrechnung meldete
  danach je Mietverhältnis den Fehler „Mieter heizt selbst und hängt an Ihrer Heizanlage“. Jetzt entfernt die Karte die
  Anlage nach einer Rückfrage auf demselben Weg wie „Entfernen …“ und stellt erst danach die Mietverhältnisse um. Ist das
  Entfernen gesperrt (Zähler, Lieferungen, CO₂-Angaben, getrennte oder abgeschlossene Heizkostenabrechnung), sagt sie den
  Grund und ändert nichts. Haben nur einige Wohnungen eine eigene Heizung, bleibt die Anlage für die übrigen, und die
  Rückfrage nennt, dass Sie die Heizpositionen der Anlage auf der Seite Kosten auf diese Wohnungen beschränken. Der
  Fehlertext der Abrechnung nennt jetzt auch diese beiden Fälle. Die Rückfrage vor dem Entfernen nennt die Heizpositionen
  der Anlage in offenen Abrechnungen, die danach ohne Heizanlage nach ihrem Schlüssel verteilt werden, also auch auf
  Mieter, die selbst heizen; nach einem Kesseltausch sagt sie, dass die bisherige Heizanlage danach wieder heizt. Künftige
  Mietverhältnisse der Wohnungen werden mit umgestellt, und scheitert das Umstellen eines Mietverhältnisses, sagt die
  Karte, dass die Heizanlage schon entfernt ist und was von Hand bleibt
  ([#720](https://github.com/speedone/mietfuchs/issues/720)).
- Abrechnung: Eine Brennstoff- oder Energierechnung (Teil „Brennstoff/Energie“, verknüpfte Lieferung oder eine
  Beschreibung wie „Gas“ oder „Heizöl“), die auf Mieter verteilt wird, die laut Mietverhältnis selbst heizen, ergab nur den
  Hinweis, darin steckten keine CO₂-Kosten. Jetzt warnt die Abrechnung mit „Brennstoffrechnung bei Mietern, die selbst
  heizen“, nennt Betrag und Anteile und sagt, was zu prüfen ist; das färbt das Cockpit
  ([#720](https://github.com/speedone/mietfuchs/issues/720)).
- Vorauszahlung getrennt nach Heizung und übrigen Nebenkosten: Rechnet die Heizung im selben Zeitraum ab wie das
  Objekt, ließ sich die Vorauszahlung nicht aufteilen, weil der Knopf dafür nie erschien. Die Karte „Heizung“ der
  Stammdaten bietet jetzt „Vorauszahlung aufteilen“ an und erklärt, wozu; danach führen die Mietverhältnisse mit
  Heizanteil eine eigene Staffel für die Heizvorauszahlung, und die Abrechnung weist beide Vorauszahlungen getrennt aus.
  Es bleibt bei einer Abrechnung, Summe und Ergebnis ändern sich nicht; nur in einem angebrochenen Ein- oder Auszugsmonat
  kann die Summe um einen Cent abweichen, weil jede der beiden Vorauszahlungen für sich nach Tagen gerundet wird. „Vorauszahlung wieder zusammenführen“ macht es
  rückgängig, nimmt jetzt den gewählten Monat und lässt keinen früheren Heizbetrag wieder aufleben, wenn in diesem Monat
  eine Heizvorauszahlung von 0 € beginnt (vorher konnte die Vorauszahlung dadurch steigen). Am Mietverhältnis nennt ein
  Satz unter der NK-Vorauszahlung den Weg
  ([#704](https://github.com/speedone/mietfuchs/issues/704)).
- Navigation und Sprünge: Die Seite „Heizkosten“ steht in der Navigation, sobald die Heizung in den Stammdaten
  eingerichtet ist, nicht erst nach einem Seitenwechsel; die Mitteilung nach dem Einrichten nennt die Seite. „Hier
  beheben → Heizkosten“ führt zur betroffenen Heizanlage und hebt sie hervor, „Heizung einrichten →“ zur Karte
  „Heizung“ der Stammdaten. Nach „Rückgängig“ im Verlauf zeigen die Stammdaten den wiederhergestellten Stand, ohne dass
  die Seite neu geladen werden muss. Mietkonto, Heizkosten und Steuer führen aus dem leeren Zustand mit einem Knopf zum
  fehlenden Schritt. Im Cockpit heißt die Zeile, die Kostenpositionen zählt, „Kosten erfasst“ statt „Belege erfasst“.
- Hilfe: „Was Mietfuchs (noch) nicht kann“ nennt nicht mehr, was es inzwischen gibt (das Blatt „CO₂-Angaben für den
  Messdienst“, die Abgrenzung einer Gasrechnung nach Gradtagen), und verweist bei einer Lücke nur noch auf ein
  Issue, in dem sie tatsächlich geplant ist.
- Abrechnung vor dem Versand: Die Kontrollansicht zeigte den Saldo je Mieter mit umgekehrtem Vorzeichen zur
  Beschriftung; dort steht jetzt das Ergebnis in Worten („Nachzahlung 300,00 €“, „Guthaben 1.500,00 €“) wie in der
  Übersicht. Hat ein Mieter eine Nachzahlung und fordert das Anschreiben zur Überweisung auf, ohne ein Konto zu nennen,
  weil keine IBAN eingetragen ist, weisen „Zu prüfen“ und das Fenster „Drucken“ bis zum Versand darauf hin (ein Hinweis,
  gedruckt wird trotzdem; nicht mit Briefpapier). Das Anschreiben kündigt keine Anpassung der Vorauszahlung mehr an,
  wenn der neue Betrag schon im abgerechneten Zeitraum galt und weiter gilt; das Seitenfenster „Anschreiben bearbeiten“
  und die Übersicht sagen es. Die Übersicht je Mieter nennt vor dem Abschluss, welche neue Vorauszahlung der Brief ab
  wann ankündigt, und wo sich das ändern lässt, und sie sagt, dass als Vorauszahlungen angesetzt ist, was laut Vertrag
  zu zahlen war. Abgeschlossene Abrechnungen bleiben, wie sie sind.
- Stammdaten: Ein Auszug vor dem Einzug wird nicht mehr gespeichert; das Formular meldet es am Feld „Auszug“. Vorher
  stand der Mieter danach in keiner Abrechnung, und sein Anteil lief ohne Hinweis als Leerstand zum Vermieter. Ebenso
  lehnt Mietfuchs ein Datum ab, das es nicht gibt (Einzug, Auszug, Vertragsdatum, Zahlung, Ablesung, Einbau eines
  Zählers); ein leerer Einzug ließ vorher Abrechnung, Mietkonto und Steuer des ganzen Objekts scheitern. Geprüft wird
  nur, was neu eingetragen oder geändert wird: Ein Bestand, der so etwas schon enthält, bleibt bearbeitbar. Steht in
  einem Bestand schon ein Mietverhältnis ohne lesbaren Einzug, nennen Abrechnung, Mietkonto, Steuer und Cockpit es jetzt
  mit Namen und Wohnung, statt mit einer technischen Meldung zu scheitern. Ein Zählerfoto, auf dem die KI-Auswertung
  das Datum deutsch geschrieben liest, wird weiter übernommen.
- Löschen: Die Rückfrage zu einem Mietverhältnis nennt jetzt Zahl und Zeitraum der Zahlungen, die Kautionsbuchungen, ob
  eine abgeschlossene Abrechnung das Mietverhältnis nennt, und dass Mietkonto und Steuerübersicht der betroffenen Jahre
  die Zahlungen verlieren, dazu den Weg „Auszug eintragen statt löschen“. Die Rückfrage zu einer Wohnung nennt auch
  Kautionsbuchungen und abgeschlossene Abrechnungen, die zu einem Zähler Zahl und Jahre der Ablesungen. Beim
  Mietverhältnis stehen auch Zuordnungen zum Kontoauszug, Mieterhöhungen und Angaben an Kostenpositionen dabei. Alle
  drei sagen, wie weit sich das Löschen auf der Seite „Verlauf“ zurücknehmen lässt (gleich danach für sich allein,
  später nur mit allem Späteren und nicht über einen Abschluss, ein eingespieltes Backup oder ein Update hinweg); bei
  der Wohnung stand vorher, es lasse sich gar nicht rückgängig machen.
- Meldungen: Eine negative Wohnfläche und ein Verweis auf eine inzwischen gelöschte Wohnung, ein gelöschtes
  Mietverhältnis oder einen gelöschten Zähler bekommen einen Satz ohne technischen Befund.
- Belege, Rückwege: Am Beleg im Ordner stehen „Position öffnen“, „Zuordnung lösen …“ (mit Rückfrage, für von Hand
  angehängte Belege) und „Auswertung zeigen“. Eine fertig gebuchte Auswertung war nach dem Seitenwechsel nirgends mehr
  zu finden; jetzt holt „Auswertung zeigen“ sie in den Eingang zurück, und eine verknüpfte Zeile lässt sich dort lösen.
  An einer angelegten Zeile steht, wie sie sich rückgängig machen lässt. „Betrag prüfen“ kommt nach dem Zuordnen in den
  Blick und bekommt den Fokus; steht der Kasten in der anderen Ansicht, nennt die Seite ihn und führt hin. Die Karte
  einer Auswertung nennt neben dem Rechnungssteller den Dateinamen. Ohne KI beschreibt der Eingang das Erfassen von Hand
  als normalen Weg und verweist auf die Seite Kosten. „Position öffnen“ wechselt bei einer Position eines anderen
  Zeitraums erst dorthin.
- Belege: Ein abgelegter Beleg ist jetzt gespeichert, bevor die KI ihn auswertet, auch jeder weitere eines Stapels.
  Vorher lag nur der Beleg auf dem Rechner, der gerade ausgewertet wurde: Wer das Fenster schloss oder die Seite neu
  lud, während die KI arbeitete oder hing, verlor die wartenden Belege, und „Abbrechen“ an der laufenden Auswertung
  löschte auch diesen. Jetzt geht dabei nur die Auswertung verloren; der Beleg steht im Eingang unter „Ohne Position“
  und lässt sich von Hand erfassen oder erneut auswerten. Das gilt auch für die Ablage auf der Seite Kosten.
  Gespeichert wird der Reihe nach: Jeder Beleg zeigt, ob er noch auf das Speichern wartet, gerade gespeichert wird oder
  gespeichert ist. Der Verlauf führt je Beleg jetzt zwei Einträge („Beleg hochgeladen“ und „Beleg mit KI ausgewertet“);
  wer die Auswertung rückgängig macht, behält den Beleg. Ein PDF, das sich nicht lesen lässt (beschädigt oder mit
  Passwort), wird ebenfalls gespeichert und steht unter „Ohne Position“; eine leere Datei wird mit einer Meldung
  abgelehnt.
- E-Rechnung: Ein Abzug früherer Zahlungen wird auch unter den Namen Teilrechnung, Teilzahlung, Akonto, Vorauskasse
  und Vorschuss erkannt und als Warnung genannt.
- Belege: „Jahr der Buchung“ bietet immer auch das Jahr an, für das der Beleg abgelegt wurde, auch wenn die Auswertung
  ein weit früheres Jahr aus dem Beleg liest.
- Backup und Wiederherstellen: Lässt sich im Datenordner gerade nicht schreiben, entsteht das Backup trotzdem (vorher
  kam ein Serverfehler mit einer Meldung der Datenbank); scheitert ein Backup, zeigt der Browser eine lesbare Seite mit
  dem Weg zurück statt einer rohen Fehlermeldung. Eine Datei, die kein ZIP-Archiv ist, wird mit dem Hinweis auf einen
  unvollständigen Download abgelehnt und dem Satz, dass Ihre Daten unverändert sind. Nach dem Wiederherstellen aus den
  Einstellungen bestätigt Mietfuchs einmal „Ihr Backup ist eingespielt“. Startet Mietfuchs in einem schreibgeschützten
  Ordner ohne `db.json`, verweist die Konsole nicht mehr auf diese Datei.
- Gleichzeitig bearbeiten: War dieselbe Kostenposition in zwei Fenstern geöffnet (zwei Tabs, oder Handy und Rechner im
  Heimnetz), überschrieb das zuletzt gespeicherte Fenster still, was das andere geändert hatte, etwa einen neuen
  Betrag. Jetzt lehnt Mietfuchs das zweite Speichern ab, nennt im Formular, was sich inzwischen geändert hat, und
  lässt die Eingabe stehen. Dasselbe gilt für Wohnungen, Zähler, Ablesungen („Ablesung bearbeiten“: Ein zweites Fenster
  schrieb sonst einen inzwischen berichtigten Zählerstand zurück) und das Objekt und nach einer Belegbuchung oder dem
  Aufteilen einer Rechnung. Wurde der Datensatz inzwischen gelöscht, sagt die Meldung das statt „Nicht gefunden“.
- Zählerstände in Abrechnung und Cockpit:
  - Negativer Verbrauch: Ergab ein Wohnungszähler für einen Mieter, eine Eigennutzung oder einen Leerstand einen
    negativen Verbrauch (Endstand unter dem Anfangsstand), verteilte Mietfuchs die Position trotzdem nach Verbrauch;
    ein Mieter bekam einen negativen Anteil, die übrigen zusammen mehr als die Rechnung, und die Abrechnung ließ sich
    ohne Rückfrage abschließen. Jetzt steht an der Abrechnung der Fehler „Negativer Verbrauch im Verteilschlüssel“, die
    Position wird nicht verteilt und steht beim Vermieter, bis die Ablesung stimmt, und Abschließen und Drucken fragen
    nach. **Für offene Abrechnungen heißt das:** Nur eine Position, in der ein solcher negativer Verbrauch steckt,
    ändert ihre Zahlen (die Anteile der Mieter fallen auf 0). Ein Rücksprung mitten im Zeitraum, der sich beim selben
    Mieter wieder ausgleicht, und Rücksprünge am Hauptzähler ändern nichts; sie stehen wie bisher als Warnung auf der
    Seite Zähler. Abgeschlossene Abrechnungen bleiben, wie sie sind. Am häufigsten trifft es einen Leerstand oder
    Mieterwechsel, bei dem zwei Ableser verschieden runden (Auszug mit 45, Einzug mit 44,8): Der Leerstand dazwischen
    hat dann negativen Verbrauch, und die Position wird nicht verteilt, bis einer der beiden Stände berichtigt ist.
    Trifft der Fehler eine Heizposition, steht daneben nicht mehr der Hinweis, welcher Anteil der Heizkosten nach
    Zählern verteilt wird: Ob der Anteil stimmt, lässt sich erst beurteilen, wenn die Ablesung berichtigt ist; dann
    steht der Hinweis wieder da. Ohne einen solchen Fehler bleibt er, wie er war.
  - Cockpit: Die Zeile „Zählerstände“ meldete ab dem zweiten Jahr jeden Zähler als vollständig, weil sie die
    Ablesungen aller Jahre zählte. Sie prüft jetzt, ob Ablesungen den gewählten Zeitraum von Anfang bis Ende decken,
    und nennt die Tage, die fehlen. Ein getauschter Zähler gilt bis zu seiner letzten Ablesung, ein Zähler in einer
    erst im Zeitraum bezogenen Wohnung ab dem Einzug. Bei einem Wohnungszähler dürfen am Anfang und Ende zusammen bis
    zu zwei Wochen fehlen (im kurzen Zeitraum entsprechend weniger); die Zeile bleibt dann grün und nennt diese Tage.
    Wurde ein Zähler erst im Lauf des Zeitraums eingebaut, tragen Sie am Zähler das Datum unter „Eingebaut am“ ein;
    das Feld gibt es jetzt bei jedem Zähler, und Mietfuchs erwartet Ablesungen dann erst ab diesem Tag.
  - Eine Ablesung mit Datum in der Zukunft (etwa 2052 statt 2025) nennen Zähler-Seite, Cockpit und Abrechnung als
    Warnung, statt den Verbrauch still nach Tagen herunterzurechnen; gerechnet wird weiter wie erfasst.
  - Hat eine Wohnung einen Zähler, dem nur die Stände des Zeitraums fehlen, heißt der Hinweis nicht mehr „Wohnung ohne
    Zähler“, sondern „Zähler im Zeitraum nicht abgelesen“ und führt zum Zähler. Die Zahlen bleiben dieselben.
- Heizung, Hinweise der Abrechnung: Werden die Heizkosten ganz nach Wärmezählern verteilt, ohne Grundkosten nach Fläche,
  weist die Abrechnung jetzt darauf hin, dass die Heizkostenverordnung höchstens 70 % nach Verbrauch vorsieht und ein
  höherer Anteil nur mit einer Vereinbarung bleibt (§ 7 Abs. 1, § 10 HeizkostenV); enthält die Position auch das
  Warmwasser, nennt der Hinweis, dass es abzutrennen ist. Er ist eine Auskunft und färbt das Cockpit nicht. Liegt der
  Anteil nach Verbrauch neben Grundkosten über 70 %, nennt der bestehende Hinweis jetzt ebenfalls § 10. Die
  Rechtsgrundlage einer offenen Abrechnung nennt § 10 damit auch bei der Regel zum Verbrauchsanteil; keine Zahl ändert
  sich. Ist bei der eigenen Heizkostenabrechnung eine Erfassung gewählt, aber noch kein Gerät angelegt (etwa
  Heizkostenverteiler), zeigt die Seite Heizkosten die Wohnungen nicht mehr als „abgelesen“, sondern nennt den fehlenden
  Schritt, und der Hinweis „Kein Verbrauch erfasst“ sagt, dass die Geräte auf der Seite „Zähler & Stände“ anzulegen
  sind. Kein Betrag ändert sich; abgeschlossene Abrechnungen bleiben, wie sie sind.
- Eigene Heizkostenabrechnung: Der Ausweis lässt sich nachrechnen. Verbrauch, Fläche und umbauter Raum stehen so genau
  da, wie gerechnet wird (35,4 MWh statt „35 MWh“, 72,5 m²), ganze Zahlen weiter ohne Nachkommastellen; der Preis je
  Einheit bekommt so viele Stellen, dass Menge mal Preis den gedruckten Betrag bis auf Rundung von höchstens einem Cent
  ergibt. Je Mieter stehen Grund- und Verbrauchskosten jetzt getrennt, die Grundkosten mit der Fläche der Wohnung und,
  wer nur einen Teil der Heizperiode dort wohnte, mit seinem Anteil an Gradtagen oder Tagen; weil jede Kostenposition
  für sich auf Cent verteilt wird, können sie von Fläche mal Preis um wenige Cent abweichen, höchstens um die Zahl der
  verteilten Kostenpositionen plus einen Cent. Das betrifft nur die Darstellung des Rechenwegs: Kein Betrag der
  Abrechnung ändert sich dadurch, auch nicht in abgeschlossenen Abrechnungen.
- Eigene Heizkostenabrechnung: Der Block „Heizkostenabrechnung“ nennt je Mieter für Heizung und Warmwasser zusammen
  jetzt den Betrag seiner Kostenzeilen. Bei mehreren Heizpositionen konnte er um einen Cent von der Kostentabelle
  desselben Blatts abweichen. **Was sich nie ändert:** die Kostenzeilen, die Vorauszahlungen und die Salden; sie waren
  und bleiben richtig. **Was sich in einer offenen Abrechnung um einen Cent ändern kann:** der Betrag je Mieter im
  Block „Heizkostenabrechnung“ und der Betrag im Hinweis zur Kürzung nur auf den Anteil Warmwasser, der mit demselben
  Betrag rechnet wie der Block. Abgeschlossene Abrechnungen bleiben, wie sie sind. Für eine Heizposition, die wegen
  eines Fehlers nicht verteilt wird, gilt die Übereinstimmung von Block und Kostenzeilen nicht; den Fehler nennt die
  Abrechnung wie bisher. Im JSON-Export der Abrechnung stehen dieselben
  Beträge (`heatingCents`, `waterCents` je Nutzer unter `heating`); neu sind dort `heatingRows` und `waterRows` (aus wie
  vielen verteilten Zeilen der Betrag summiert ist) und je Wohnung `noDevicePots` (wofür ein Gerät fehlt). Die Fassung
  des Exports bleibt 1.
- Getrennte Heizkostenabrechnung einschalten: Verlangt Mietfuchs nach „Speichern“ die Bestätigung zu einer abgelaufenen
  Frist, bleiben die eingetragenen Heizanteile stehen. Vorher standen sie danach wieder auf der Vorbelegung, ohne
  bekannten Anteil auf 0,00 €.
- Eigene Heizkostenabrechnung und eigener Zeitraum der Heizung: Das Fenster „Heizkosten selbst abrechnen“ sagt vor dem
  Speichern, dass ein abweichender Zeitraum der Heizung zuerst einzustellen ist. Wer die Reihenfolge schon anders
  gewählt hat, stellt die Heizung auf „Niemand“ zurück, ändert den Zeitraum und richtet die eigene Abrechnung neu ein;
  die Ablehnung nennt diesen Weg, und er war vorher versperrt, weil nach dem Zurückstellen eine Angabe der Einrichtung
  stehen blieb.

## [0.18.1] – 2026-11-19

### Geändert

- Abrechnung: Die Knöpfe der Kopfzeile stehen geordnet. Unter „Mehr“ hat jede Zeile die Erklärung links und ihre
  Knöpfe rechts, die Knöpfe neben „versendet am“ stehen auf einer Linie mit dem Feld, und der Stand wird in einem
  schmalen Fenster nicht mehr zu einer engen Spalte gequetscht.

### Behoben

- Druck der Abrechnung: Im Anschreiben stand die Fußzeile bei drei Vierteln der Seite, und Falz- und Lochmarken saßen
  zu hoch, im Programmfenster wie in Chrome und Edge. Ursache war eine Tabelle der Aufstellung, die breiter wurde als
  die Seite; der Browser verkleinerte deshalb den ganzen Druck auf rund 80 %. Das geschah bei einer Eigentumswohnung
  (die Spaltenüberschrift „Gesamtkosten bzw. Anteil an der Gemeinschaft“ brach nicht um), mit Messdienst und gebuchter
  CO₂-Aufteilung (der Satz zu Ihrem Anteil an den CO₂-Kosten), mit eigener Heizkostenabrechnung (die Zeilen der
  Brennstofflieferungen) und mit sehr langen Wörtern ohne Trennstelle in Beschreibungen oder im Anschreiben. All das
  bricht jetzt um, und eine Prüfung bei jeder Änderung hält fest, dass nichts im Druck breiter wird als die Seite
  ([#647](https://github.com/speedone/mietfuchs/issues/647)). Die Spalten der Aufstellung stehen dafür etwas enger;
  Angaben wie „58 von 270 m² · 181/365 Tage“ brechen seltener um, und manche Abrechnung wird eine Seite kürzer.
- Druck der Steuer (Anlage V): Die Tabelle der Werbungskosten war breiter als die Seite, der Druck verkleinert und die
  Spalte „Zuordnung“ am rechten Rand abgeschnitten. Sie passt jetzt auf die Seite
  ([#647](https://github.com/speedone/mietfuchs/issues/647)).
- Druck der CO₂-Angaben für den Messdienst: Das Blatt druckte verkleinert, weil seine neun Spalten nicht auf die Seite
  passten. Es druckt jetzt in voller Größe ([#647](https://github.com/speedone/mietfuchs/issues/647)).
- Druck einer E-Rechnung und der Kautionsaufstellung: Ein sehr langes Wort ohne Trennstelle in einer Position der
  Rechnung oder im Grund einer Verrechnung machte die Tabelle breiter als die Seite, und der Druck wurde verkleinert.
  Solche Wörter brechen jetzt um ([#647](https://github.com/speedone/mietfuchs/issues/647)).
- Druck allgemein: Wäre trotzdem einmal etwas breiter als die Seite, bricht Mietfuchs beim Drucken genau diese Stelle
  um, statt dass der Browser alles verkleinert. Anschreiben und übrige Seiten bleiben in voller Größe, und es fehlt
  nichts ([#647](https://github.com/speedone/mietfuchs/issues/647)).

## [0.18.0] – 2026-11-13

### Hinzugefügt

- Kontoauszug einlesen: Auf der neuen Seite „Kontoauszug“ (unter Mietkonto) lesen Sie den Auszug Ihrer Bank als
  Datei ein (camt.052, camt.053, camt.054 oder MT940, auch als ZIP). Eine Vorschau zeigt, was gespeichert wird, und
  fragt bei einem neuen Konto und bei Eingängen von unbekannter IBAN nach; passen Name und Betrag zu genau einem
  Mietverhältnis, ist die Antwort vorbelegt; „Alle übrigen als privat“ beantwortet den Rest in einem Klick, und ein
  reines Vermieterkonto legen Sie gleich mit „Ja, ein Konto nur für die Vermietung“ an. Ein als Zahler gemerktes Konto
  lässt sich in der Karte „Gemerkte Zahler“ wieder entfernen. Jedes Konto gilt als Mischkonto, bis Sie
  es als Konto nur für die Vermietung bestätigen; auf einem Mischkonto stehen private Umsätze nur in der Summe des
  Tages, nie einzeln.
  Zweimal eingelesene Tage ändern nichts. Zu jedem offenen Umsatz schlägt die Seite Mietverhältnis und Art vor (über
  die IBAN), mit Ampel und Grund; „Buchen“ legt die Zahlung am Buchungstag im Mietkonto an, eine Kaution als
  Kautionsbuchung, eine schon erfasste Zahlung wird nur verknüpft. Aufteilen auf mehrere Mietverhältnisse, Beiseitelegen
  und Lösen gehen ebenso, „Alle Ausgänge ohne Vorschlag beiseitelegen“ legt die übrigen Ausgänge in einem Schritt beiseite; je Konto steht, ob es lückenlos eingelesen ist. Das Cockpit nennt nicht zugeordnete Umsätze,
  das Mietkonto vermerkt „aus dem Kontoauszug“, und der Eingang der Belege weist Kontoauszüge ab, damit Bankdaten nie
  an eine KI gehen ([#188](https://github.com/speedone/mietfuchs/issues/188)).
- Kaution führen: Am Mietverhältnis (Stammdaten, „Kaution führen“) buchen Sie Eingänge, auch in Raten, Zinsen,
  Verrechnungen und Rückzahlungen, und ändern sie dort. Den Stand rechnet Mietfuchs aus den Buchungen; ohne
  Buchungen gilt weiter der gewählte Stand. Vor einem Datum nach heute und vor einer Verrechnung über den offenen
  Mietrückstand hinaus fragt das Fenster nach. Mehr auszahlen oder verrechnen, als bis zu dem Tag eingegangen ist, lässt
  sich nicht buchen. Neu ist die Angabe der Form der Sicherheit, und am Feld „Kaution“ steht ein Hinweis, wenn sie
  über drei Monatsmieten ohne Betriebskosten liegt (§ 551 Abs. 1 BGB). Mietkonto und Steuerübersicht bleiben
  unberührt, außer bei einer Verrechnung mit Mietrückstand oder Nachzahlung: Sie legt eine Zahlung im Mietkonto an,
  die nur an der Kaution geändert werden kann. Eine als Miete gebuchte Kaution buchen Sie auf der Seite Steuer mit
  „Als Kaution umbuchen“ um. Nach dem Auszug zeigt das Fenster eine druckbare Aufstellung mit Einbehalt und dem, was
  auszuzahlen bleibt, dazu die letzte Abrechnung, auch eine getrennte Heizkostenabrechnung, und das Cockpit erinnert, solange noch Geld bei Ihnen liegt
  ([#228](https://github.com/speedone/mietfuchs/issues/228)).
- E-Rechnungen ohne KI: Trägt ein hochgeladenes PDF eine E-Rechnung (ZUGFeRD oder Factur-X), übernimmt Mietfuchs
  Betrag, Datum, Rechnungssteller und Positionen direkt aus dem XML in die Prüfung unter „Zu prüfen“, ohne Modell und
  ohne Netz, auch wenn keine KI erreichbar ist. Ein Lohnanteil nach § 35a EStG wird nur für erkennbare Arbeit
  vorgeschlagen und will bestätigt sein; Abschlags- und Teilrechnungen, korrigierte Rechnungen und dieselbe Rechnung in
  einem zweiten Beleg sind rot ([#189](https://github.com/speedone/mietfuchs/issues/189)).
- E-Rechnungen als XML-Datei (XRechnung): Belege nehmen jetzt auch eine reine XML-Datei an, wenn sie eine E-Rechnung
  ist, und werten sie ohne KI aus. Geöffnet zeigt Mietfuchs sie lesbar (Kopf, Verkäufer, Käufer, Positionen, Steuer,
  Summen, Zahlung) mit „Drucken / PDF“ und dem Original als Download; Vorschaubild, Belegkopien der Abrechnung und
  Belegmappe enthalten diese Darstellung. Jedes andere XML wird weiter abgelehnt
  ([#189](https://github.com/speedone/mietfuchs/issues/189)).
- QR-Code zum Bezahlen bei einer Nachzahlung: Auf Wunsch (Druckfenster, „QR-Code zum Bezahlen bei Nachzahlung“)
  steht neben dem Satz zur Nachzahlung ein QR-Code, den der Mieter mit seiner Banking-App scannt. Empfänger und IBAN
  kommen aus dem Anschreiben, eine abweichende IBAN am Objekt gilt also auch im Code. Der Verwendungszweck ist ein
  neuer Baustein der Vorlage, für alle Objekte, ein Objekt oder einen Mieter; Vorgabe ist „Name, Wohnung, Abrechnung“
  ([#624](https://github.com/speedone/mietfuchs/issues/624)).
- Zwei neue Anleitungen unter „Hilfe & Begriffe“: „Kaution führen: Eingang, Raten, Verrechnung und Auszug“
  ([#228](https://github.com/speedone/mietfuchs/issues/228)) und „Kontoauszug einlesen und Mieteingänge zuordnen“
  ([#188](https://github.com/speedone/mietfuchs/issues/188)), je mit nachgerechnetem Beispiel. Endet im gewählten
  Zeitraum ein Mietverhältnis mit Kaution, schlägt die Hilfe die Anleitung zur Kaution vor.

### Geändert

- Programmfenster und Kopplung ([#528](https://github.com/speedone/mietfuchs/issues/528)): Ist das Fenster mit einem
  Mietfuchs im Heimnetz verbunden, steht in der Seitenleiste „Verbunden mit …“. Beim ersten Start fragt das Fenster
  neben „neu beginnen“ und „Daten übernehmen“ auch nach „Mit Mietfuchs im Heimnetz verbinden“.
- Die Karte „Anmeldung“, der Hinweis beim Start und die Anleitung zur Anmeldung nennen genauer, ab wann das Passwort im
  Netz Pflicht ist: schon ab der Vorabversion 1.0.0-rc.1, nicht erst ab 1.0
  ([#528](https://github.com/speedone/mietfuchs/issues/528)). Das Lexikon erklärt dazu „Programmfenster koppeln“, die
  Anleitung zum Mehrfamilienhaus nennt die Fälligkeit der Miete am Mietverhältnis, und das leere Mietkonto weist auf
  „Monate als bezahlt erfassen …“ hin.

### Behoben

- „Kopieren“ beim Kopplungscode, bei den Befehlen für ein Update und beim Befehl für Ollama ging nicht, wenn Mietfuchs
  über http im Heimnetz oder mit einem Zertifikat geöffnet war, dem der Browser nicht traut
  ([#528](https://github.com/speedone/mietfuchs/issues/528)).

## [0.17.0] – 2026-11-09

### Hinzugefügt

- **Anmeldung mit Passwort, wenn Mietfuchs im Netz erreichbar ist**
  ([#528](https://github.com/speedone/mietfuchs/issues/528)): Docker, Programmdatei, Linux-Paket, `npm start` und das
  Programmfenster mit „Zugriff aus dem Heimnetz“ schützen Ihre Daten jetzt mit einem Passwort (15 bis 128 Zeichen,
  Mietfuchs schlägt einen Satz aus mehreren Wörtern vor). Festgelegt wird es beim ersten Start mit einem
  Einrichtungscode aus Konsolenfenster, Protokoll (`docker compose logs mietfuchs`) oder der Datei
  `einrichtungscode.txt` im Datenordner; die Programmdatei öffnet den Browser mit dem Code schon eingetragen. Im
  Programmfenster fragt die Karte „Zugriff aus dem Heimnetz“ beim Einschalten nach dem Passwort, das Fenster selbst
  bleibt ohne Anmeldung. Eine Anmeldung endet nach 30 Minuten ohne Aktivität, spätestens nach 8 Stunden; läuft sie
  während der Arbeit ab, erscheint die Anmeldung über der Seite, und Ihre Eingaben bleiben stehen. Unter
  *Einstellungen → Anmeldung* ändern Sie das Passwort, melden alle anderen Geräte ab oder schalten die Anmeldung aus.
  Nach Fehlversuchen wird Mietfuchs langsamer, sperrt aber nie aus. **Passwort vergessen**: eine leere Datei
  `passwort-zuruecksetzen` im Datenordner anlegen und die Seite neu laden, dann nennt Mietfuchs einen neuen Code. Nur auf
  Ihrem Rechner (Programmfenster, auch aus dem Microsoft Store, ohne Zugriff aus dem Heimnetz; `NKA_HOST=127.0.0.1`) ändert sich nichts.
  `NKA_AUTH=off` schaltet die Anmeldung ab, etwa hinter einem Proxy mit eigener Anmeldung, `NKA_AUTH=on` verlangt sie
  auch auf `127.0.0.1`. Eine Anfrage mit einer Kopfzeile eines Proxys (`X-Forwarded-For`, `X-Forwarded-Host`,
  `X-Forwarded-Proto`, `Forwarded`, `X-Real-IP`, `Via`) gilt nie als „von diesem Rechner“: Ein Proxy auf demselben Rechner braucht die Anmeldung, und `/healthz`
  antwortet über ihn nur knapp; eine Überwachung, die mehr lesen will, fragt Mietfuchs direkt an seinem Port. `NKA_PASSWORD_FILE` (etwa ein Docker Secret) oder `NKA_PASSWORD` geben das Passwort beim
  Start vor, solange keins festgelegt ist; ein später in der Oberfläche geändertes überschreiben sie nicht
  ([Docker](docs/docker.md#passwort-beim-ersten-start-vorgeben-nka_password_file)). Passwort und Code gehen nicht ins Backup. Im Browser bleibt die Verbindung im Heimnetz
  unverschlüsselt (`http://`), dort lässt sich weiter mitlesen; verschlüsselt geht es im Browser nur mit einem Proxy
  oder VPN ([Docker](docs/docker.md#zuerst-sicherheit)). Ein Programmfenster auf einem anderen Rechner verbindet sich
  dagegen verschlüsselt, über das eigene Zertifikat von Mietfuchs (nächster Punkt).
- **Programmfenster mit einem Mietfuchs im Heimnetz verbinden**
  ([#528](https://github.com/speedone/mietfuchs/issues/528)): Läuft Mietfuchs in Docker auf einem NAS, als Paket auf
  einem Raspberry Pi oder als Programmdatei auf einem anderen Rechner, arbeiten Sie am Windows-PC oder Mac jetzt auch im
  Programmfenster damit statt im Browser, verschlüsselt und ohne jedes Mal das Passwort einzutippen. Der Server zeigt
  unter *Einstellungen → Anmeldung → Programmfenster koppeln* einen Code, der 10 Minuten gilt; das Fenster nimmt unter
  *Einstellungen → Mietfuchs im Heimnetz* Adresse und Code und bleibt danach verbunden, auch über einen Neustart.
  Mietfuchs spricht dafür auf demselben Port auch HTTPS, mit einem eigenen Zertifikat im Datenordner (`tls/`, nicht im
  Backup); an Docker, Ports und Firewall ändert sich nichts. Beim ersten Verbinden prüfen sich beide Seiten mit dem Code,
  der selbst nie über das Netz geht: Das Fenster zeigt damit, welches Zertifikat oder welche Adresse es geprüft hat,
  und der Server bestätigt damit, dass er den Code kennt; ohne diese Bestätigung koppelt das Fenster nicht. Danach
  nimmt das Fenster nur noch das Zertifikat dieses Servers an, über einen Proxy mit Let's Encrypt oder eigenem
  Stammzertifikat nur ein auf dem PC gültiges für diese Adresse. Gekoppelte Fenster stehen am Server mit dem letzten Kontakt in einer Liste und lassen sich dort
  einzeln entfernen. Gekoppelt wird direkt mit dem Port von Mietfuchs oder über einen Reverse Proxy wie Caddy, mit der
  Adresse aus dem Browser (`https://nas.fritz.box`): mit Let's Encrypt, einem auf dem PC installierten Stammzertifikat
  (Caddy `tls internal`) oder dem Zertifikat von Mietfuchs, das der Proxy ausliefert. `NKA_TRUST_PROXY` nennt den
  Proxy, dem Mietfuchs glaubt, dass die Verbindung verschlüsselt ist; `deploy/compose.caddy.yml` setzt es schon und
  nimmt die Adressen für Caddy und `NKA_ALLOWED_HOSTS` aus einer Angabe (`MIETFUCHS_HOSTS`)
  ([Anleitung](docs/installation.md#programmfenster-mit-mietfuchs-im-heimnetz-verbinden),
  [Docker](docs/docker.md#programmfenster-koppeln)). Über ein VPN koppeln Sie wie im Heimnetz. „Verbindung trennen“
  führt zurück zu den Daten auf Ihrem Rechner. Voraussetzung ist ein Passwort am Server und Version 0.17 auf beiden
  Seiten.
- **Mietkonto: Monate als bezahlt erfassen, auch rückwirkend**
  ([#608](https://github.com/speedone/mietfuchs/issues/608)): „Monate als bezahlt erfassen …“ legt für ein oder alle
  Mietverhältnisse je offenem, schon fälligem Monat bis zum gewählten Monat eine Mietzahlung über den offenen Rest an, für diesen Monat
  laut Verwendungszweck und mit dem Fälligkeitstag als Datum (höchstens heute). Vorher zeigt eine Vorschau jede Zahlung
  und die Summe; ändert sich dadurch das Mietkonto auch außerhalb dieser Monate, etwa weil es
  dann früher beginnt und bisher nicht erfasste Monate auch in späteren Jahren mitzählen, nennt sie Mietverhältnis, Jahr
  und Rückstand vorher und nachher. Im Verlauf steht alles als ein Eintrag und lässt sich in einem
  Schritt zurücknehmen. Ein Klick auf einen offenen Monat belegt die Zahlung jetzt mit dem Fälligkeitstag und dem Monat
  laut Verwendungszweck vor. Teilzahlungen erfassen Sie wie bisher mit „+ Zahlung anlegen“.

### Geändert

- **`deploy/compose.caddy.yml` nimmt die Adressen aus `MIETFUCHS_HOSTS`** ([#528](https://github.com/speedone/mietfuchs/issues/528)): Caddyfile und Mietfuchs (`NKA_ALLOWED_HOSTS`) lesen dieselbe Angabe, am einfachsten in einer Datei `.env` neben compose.caddy.yml (`MIETFUCHS_HOSTS=localhost, 192.168.178.23, nas.fritz.box`). Übernehmen Sie die neue compose.caddy.yml, aber behalten Ihr bisheriges Caddyfile mit eigenen Adressen, tragen Sie dieselben Adressen in `MIETFUCHS_HOSTS` ein; sonst antwortet Mietfuchs unter einer eigenen Domain wie `mietfuchs.example.org` nicht mehr („Mietfuchs antwortet nicht unter dem Namen …“). IP-Adressen, Namen ohne Punkt und Namen im Heimnetz wie `nas.fritz.box` gehen im Browser weiter; zum Koppeln eines Programmfensters über Caddy muss der Name in `MIETFUCHS_HOSTS` stehen. Wer nur das Image aktualisiert (`pull` und `up -d`), muss nichts tun.
- **Neue Datenordner im Netz verlangen ein Passwort**: Ein frisches Docker-Volume, eine Programmdatei mit neuem Ordner
  `data` und ein neues Linux-Paket starten in der Einrichtung; ohne sie sieht niemand Daten. Das ist die sichere
  Voreinstellung für Docker aus der Liste für Version 1.0 ([#447](https://github.com/speedone/mietfuchs/issues/447)).
  Wer bewusst ohne Passwort arbeiten will, wählt dort „Ohne Passwort weiter“.
- **Bestehende Installationen im Netz bleiben vorerst offen**: Mit Daten von vor dieser Version zeigt Mietfuchs unten
  in der Seitenleiste „Ohne Passwort im Netz“ und nennt den Einrichtungscode im Protokoll. **Ab Version 1.0.0-rc.1 ist
  das Passwort Pflicht.** Für bestehende Daten ist nichts zu tun außer dem Passwort; wie es geht, steht in
  [MIGRATION.md](MIGRATION.md#nach-dem-update-fragt-mietfuchs-nach-einem-passwort).
- Der Umlageschlüssel „laut Gemeinschaftsabrechnung“ heißt im Kostenformular ohne den Zusatz „(Eigentumswohnung)“: Am
  Handy zeigte die Auswahl ihn nicht ganz. Gefunden hat das der Browserlauf, der jetzt auch eine WG, eine geschätzte
  Ablesung, einen Bezugszähler und abgeschlossene und versendete Abrechnungen prüft
  ([#584](https://github.com/speedone/mietfuchs/issues/584)).
- **Mietkonto: Rückstand ab dem Fälligkeitstag statt ab dem Folgemonat**
  ([#334](https://github.com/speedone/mietfuchs/issues/334)). Ein Monat zählt als Rückstand ab dem Tag nach dem spätesten
  erwarteten Eingang der Miete: Fälligkeitstag nach der Regel des Mietverhältnisses und den Feiertagen am Ort (ohne
  Bundesland der späteste Tag aller Länder, Feiertage einzelner Gemeinden zählen mit), dazu vier Bankgeschäftstage für
  Überweisung und Buchung. Jede Karte sagt „Miete Oktober fällig am Di., 13.10.2026“, danach „fällig seit 13.10., Eingang
  erwartet bis 19.10.“ und erst dann rot „offen seit 13.10.2026“; „bisher bezahlt“ steht nur noch, wenn ein fälliger Monat
  gedeckt ist, sonst „noch nichts fällig“. Geht die Miete erst nach dem erwarteten Eingang ein, nennt das Monatskästchen den
  Tag nur zur Prüfung. Derselbe Tag gilt für den Hinweis zu nicht gezahlten Vorauszahlungen in der Abrechnung.
  - **Was sich für bestehende Daten ändert**: Der laufende Monat zählt bei Verträgen ab dem 02.09.2001 schon ab etwa dem
    10. bis 14. als Rückstand statt erst ab dem Ersten des Folgemonats. Bei einem Mietverhältnis, das schon am 01.09.2001
    bestand (fällig nach Ablauf des Monats), zählt er einige Tage nach dem Ersten des Folgemonats. Die Feiertage stehen je
    Land mit Fundstelle im Rechtsregister, 14 Länder amtlich gelesen; Bremen und Hamburg sperren den Abruf ihrer
    Gesetzestexte, ihre Listen sind mit einer amtlichen Übersicht und zwei unabhängigen Feiertagslisten abgeglichen.
    In der Steuerübersicht verschiebt die Zehn-Tage-Regel bei einem festen Fälligkeitstag am 9. oder 10. die Ende
    Dezember gezahlte Januarmiete jetzt ins Folgejahr, wenn der Tag nach Wochenende und Feiertagen noch in die kurze
    Zeit fällt.
  - **Fälligkeit am Mietverhältnis**: In den Stammdaten wählen Sie neben dem Vertragsdatum „Fälligkeit der Miete“: „Wie im
    Gesetz“ (Voreinstellung, nennt die Regel für dieses Mietverhältnis), „Zu Beginn des Monats, spätestens am dritten
    Werktag“, „An einem festen Tag des Monats“ mit dem Tag oder „Nach Ablauf des Monats“, dazu „Erste Miete schon bei
    Mietbeginn fällig“. Bestimmt Ihr Vertrag etwas anderes als das Gesetz, tragen Sie es dort ein; bei einem Altvertrag mit
    Vorauszahlungsklausel „Zu Beginn, spätestens am 3. Werktag“. Die Steuerübersicht wendet die
    Zehn-Tage-Regel nach dieser Angabe an; ohne Angabe ändert sich nichts.
  - Das Lexikon erklärt den neuen Begriff „Fälligkeit der Miete“ mit Beispiel und Rechtsgrundlage.

## [0.16.1] – 2026-11-08

### Behoben

- **Programmfenster mit Zugriff aus dem Heimnetz**: Beenden, KI-Schlüssel und Zustimmungen lehnt Mietfuchs von einem
  anderen Gerät jetzt auch ab, wenn der Pfad anders geschrieben ist (Groß- und Kleinschreibung, Schrägstrich am Ende).
  Vorher erreichte etwa `/API/QUIT` das Beenden, ohne dass die Sperre griff
  ([#585](https://github.com/speedone/mietfuchs/issues/585)). Docker, `npm start` und das Fenster ohne Zugriff aus dem
  Heimnetz waren nicht betroffen.
- **Zwei Mietfuchs gleichzeitig mit denselben Daten**: Erkennt ein zweiter Start das laufende Mietfuchs nicht
  rechtzeitig, meldet er die Datenbank jetzt als gesperrt und bittet, das andere Mietfuchs zu beenden. Vorher hieß es,
  die Datei sei beschädigt, mit dem Rat, ein Backup an ihre Stelle zu kopieren; das hätte den aktuellen Stand
  überschrieben ([#603](https://github.com/speedone/mietfuchs/issues/603)). Wer diese Meldung gesehen und nichts
  ersetzt hat, muss nichts tun.

## [0.16.0] – 2026-11-06

### Hinzugefügt

- **Zimmer einer Wohnung (WG)**: Vermieten Sie die Zimmer einer Wohnung einzeln, legen Sie die Wohnung an und jedes Zimmer
  als Einheit mit „Liegt als Zimmer in der Wohnung“ ([#573](https://github.com/speedone/mietfuchs/issues/573)). Die Zimmer
  zählen mit dem Anteil der Wohnfläche, die ganze Wohnung mit Küche, Bad und Flur genau einmal; bei „Wohneinheiten“ zählt
  die Wohnung einmal. Der Zähler der Wohnung (Kaltwasser, Strom, Sonstiges) geht an der Kostenposition nach Fläche oder
  Personentagen auf die Zimmer; ein Warmwasserzähler im Zimmer zählt daneben für das Zimmer. Beheizte Fläche oder umbauter
  Raum, bei der Heizanlage nur für die Wohnung eingetragen, gehen ebenso nach Fläche auf die Zimmer. Mietverhältnis, Nutzung
  und Wärmezähler gehören an die Zimmer; Mietfuchs warnt bei Kosten,
  die nur die WG betreffen (Strom, Internet: keine Betriebskosten), und bei Zimmern außerhalb der Verteilbasis. Wer ein Haus
  im Ganzen vermietet, merkt nichts davon. Das Lexikon erklärt „Zimmer einer Wohnung (WG)“ mit Heizung, § 12 HeizkostenV
  und dem Umbau einer vermieteten Wohnung zur WG.
- **Zähler: Allgemeinverbrauch verteilen, geschätzte Ablesung, Wasser nach Verbrauch**
  ([#98](https://github.com/speedone/mietfuchs/issues/98)). Keine Zahl einer bestehenden Abrechnung ändert sich.
  - **Bezugszähler und verteilter Rest**: Bei einer Kostenposition nach Verbrauch wählen Sie jetzt, von welchem Zähler
    der Allgemeinverbrauch abgezogen wird (Voreinstellung: der Hauptzähler), und wie der Rest verteilt wird: wie bisher
    (haben alle bewohnten Wohnungen einen Zähler, im Verhältnis der Zähler, sonst beim Vermieter oder als Ihr
    Eigenanteil), im Verhältnis der Zähler oder nach Fläche, Personen oder Einheiten, auch nur für bestimmte Wohnungen.
    Gewählt „im Verhältnis der Zähler“, nehmen Zähler von Wohnungen außerhalb der Abrechnungseinheit keinen Teil der
    Differenz mehr auf; das gilt nur für so eingestellte Positionen. Zwischenzähler hinter dem Bezugszähler legen Sie
    dem Vermieter, Ihrem Eigenanteil, einer Wohnung oder einer Gruppe von Wohnungen zu oder schließen sie aus.
    Mietfuchs warnt, wenn der Rest bei ganz gemessenen Wohnungen über 20 % des Bezugsverbrauchs liegt, und verteilt
    nicht, wenn gemessene und ungemessene Einheiten vermischt wären.
  - **Zähler für einen Teil des Hauses**: Bei einem Zähler ohne Wohnung fragt die Seite Zähler „Misst dieser Zähler das
    ganze Haus oder einen Teil?“. Ein Zähler für einen Teil des Hauses, etwa der Allgemeinstromzähler, ein
    Gartenwasserzähler oder der Zähler einer WG, zählt nie als Hauptzähler; Sie wählen ihn an der Kostenposition als
    Bezugs- oder Zwischenzähler.
  - **Geschätzte Ablesung**: Konnten Sie einen Zählerstand nicht ablesen, haken Sie bei der Ablesung „Stand geschätzt
    (nicht abgelesen)“ an und tragen die Begründung ein. Mietfuchs rechnet mit dem Stand wie mit einem abgelesenen,
    zeigt ihn auf der Seite Zähler als „geschätzt“ und nennt die Schätzung mit Begründung beim Verbrauch des Mieters
    in der Abrechnung. Bei der eigenen Heizkostenabrechnung warnt Mietfuchs, wenn geschätzte Ablesungen mehr als 25 %
    der Fläche betreffen; dann sind die Kosten nach § 9a Abs. 2 HeizkostenV nur nach Fläche zu verteilen, was die
    Schätzung auf der Seite Heizkosten übernimmt.
  - **Hinweis bei Wasser nach Personen oder Fläche**, obwohl jede bewohnte Wohnung, auch Ihre eigene, einen
    Kaltwasserzähler hat: Ohne andere Vereinbarung ist dann nach Verbrauch umzulegen (§ 556a Abs. 1 Satz 2 BGB). Eine
    abweichende Vereinbarung im Mietvertrag geht vor; Mietfuchs kennt sie nicht und ändert nichts an der Verteilung.

### Geändert

- **Versand als eigener Schritt nach dem Abschluss**: Eine abgeschlossene Abrechnung zeigt „Als versendet markieren“;
  danach steht das Datum mit heute als Vorgabe im Feld „versendet am“ und wird mit „Speichern“ festgehalten
  ([#337](https://github.com/speedone/mietfuchs/issues/337)). Ein Versanddatum nach heute oder vor dem Ende des
  Abrechnungszeitraums nimmt Mietfuchs nicht mehr an, und ein gespeichertes ändert sich nur nach einer Rückfrage. Ein
  früher gespeichertes Datum, das so nicht mehr ginge, bleibt stehen; Seite und Cockpit nennen die Frist dann nicht
  „gewahrt“, sondern bitten Sie, das Datum zu prüfen. Der Dialog zum Abschließen sagt, dass der Versand danach
  festgehalten wird, und „abgeschlossen“ steht neutral statt grün da. Keine Zahl einer Abrechnung ändert sich.

## [0.15.2] – 2026-11-02

### Behoben

- **Virenschutz hielt das Programm für Windows und macOS für Schadsoftware**: Bitdefender, mehrere Virenscanner mit
  dessen Engine und HP Wolf Security meldeten die Datei `server.mjs` in `app.asar` als „JS.PolinRider“; HP Wolf Security
  legte sie in Quarantäne, und Mietfuchs startete dann nicht. Das war eine Fehlerkennung: Die Datei enthielt keinen
  fremden Code, nur ein Muster, das die Erkennung mit Schadsoftware verwechselte. Es ist entfernt, bei VirusTotal meldet
  kein Scanner mehr etwas, und jedes Release wird jetzt vor dem Veröffentlichen dort geprüft. **Startet Mietfuchs nach
  einer Meldung des Virenschutzes nicht mehr**, laden Sie den Installer 0.15.2 und installieren Sie ihn darüber; Ihre
  Daten bleiben erhalten. Die bisherige Programmdatei war nicht betroffen; der Microsoft Store liefert nach seiner
  Prüfung gleich 0.15.2 aus.

## [0.15.1] – 2026-11-02

### Behoben

- **Release 0.15.0 unvollständig**: Am Release 0.15.0 fehlten die Update-Beschreibung für das Programm unter Windows,
  der Herkunftsnachweis der Dateien und die Einreichung im Microsoft Store, weil GitHub an ein veröffentlichtes Release
  keine Datei mehr anhängen lässt. 0.15.1 bringt alles nach und ist inhaltlich gleich mit 0.15.0. Wer 0.15.0 mit dem
  Installer eingerichtet hat, bekommt 0.15.1 als Update angeboten, sobald die Update-Prüfung erlaubt ist.

## [0.15.0] – 2026-11-02

### Hinzugefügt

- **Download prüfen**: Jedes Release hat eine Datei `SHA256SUMS.txt` mit der Prüfsumme jeder Datei und einen
  signierten Herkunftsnachweis, dass die Dateien in der Release-Automatik dieses Repos gebaut wurden (prüfbar mit
  `gh attestation verify <Datei> -R speedone/mietfuchs`). Anleitung im README unter „Download prüfen“.
- **Eigenes Programm für Windows und macOS** ([#517](https://github.com/speedone/mietfuchs/issues/517)): Mietfuchs
  öffnet sich in einem eigenen Fenster statt im Browser, mit Symbol in Taskleiste und Dock. Fenster zu heißt Mietfuchs
  zu, gedruckt wird mit Briefpapier und „Seite x von y“ auch auf dem Mac. Zum Herunterladen als
  `Mietfuchs-Setup-<Version>.exe` für Windows (eine Datei für x64 und ARM64, Installation ohne Adminrechte) und als
  `Mietfuchs-<Version>-apple-silicon.dmg` bzw. `-intel.dmg` für den Mac. Der Mac verlangt beim ersten Start eine
  Freigabe unter „Systemeinstellungen → Datenschutz & Sicherheit“ und aktualisiert Mietfuchs nicht von selbst, weil
  es nicht kostenpflichtig bei Apple signiert ist; unter Windows warnt der Installer beim ersten Start, ohne Warnung
  geht es über den Microsoft Store. Die Daten liegen im Benutzerordner (Windows `%USERPROFILE%\Mietfuchs` wie im Store,
  macOS `~/Library/Application Support/Mietfuchs`); im Menü öffnet „Datenordner zeigen“ ihn, „Im Browser öffnen“
  zeigt Mietfuchs zusätzlich im Browser. Das Programm ist nur auf diesem Rechner erreichbar
  (`http://127.0.0.1:17517`), deshalb fragt beim Start keine Firewall. Die bisherigen Programmdateien gibt es weiter;
  unter Linux, auf dem Raspberry Pi und in Docker bleibt alles, wie es war. Dazu, gefunden beim Test auf echten
  Rechnern:
  - Der Server liegt als eine einzige Datei im Programmarchiv, dessen Echtheit Mietfuchs beim Lesen prüft, statt als
    Tausende einzelner Dateien. Das spart beim Download und beim Installieren (Windows rund 230 MB, Mac rund 130 MB), und
    Installation und Start gehen schneller. Sperrt ein Virenschutz trotzdem eine Datei von Mietfuchs oder entfernt sie, sagt die
    Meldung beim Start das, nennt die Datei und rät, sie dort freizugeben oder Mietfuchs neu zu installieren.
  - Der Installer prüft mit einem kurzen Blick in die Prozessliste, ob Mietfuchs noch läuft, statt mehrmals
    PowerShell zu starten; das kostete mit dem Virenschutz von Windows jedes Mal Sekunden. Installieren,
    Aktualisieren und Deinstallieren gehen so deutlich schneller. Hält Windows gleich nach dem Installieren noch eine
    Datei offen, versucht es das Deinstallationsprogramm noch einige Male, statt den Programmordner halb gelöscht liegen zu lassen.
    Wie lange jeder Schritt dauert, steht in `%TEMP%\mietfuchs-installation.log`. Ein noch offenes Mietfuchs schließt der
    Installer erst sanft und wartet bis 15 Sekunden, damit es seine Daten zu Ende schreibt; erst dann beendet er es hart.
    Auch beim Schließen des Fensters wartet Mietfuchs jetzt wirklich, bis der Server fertig geschrieben hat; bisher
    endete er dabei mitunter mittendrin.
  - Ein beliebig gesetztes `CI` in der Umgebung (manche Entwicklungsumgebungen setzen es dauerhaft, unter Windows auch als
    `CI=false`) schaltet im Programm nichts mehr ab und keine Prüfhilfe ein, etwa den Umzug der Daten oder die Quelle
    der Updates. Auch bei der Programmdatei zählt `CI` nur noch mit `1` oder `true`.
- **Automatische Updates unter Windows** ([#517](https://github.com/speedone/mietfuchs/issues/517)): Mit dem Häkchen
  „Beim Öffnen nach neuen Versionen schauen“ lädt das Programm aus dem Installer eine neue Version im Hintergrund von
  GitHub und meldet dann „Version x ist bereit“; die Frage nach der Zustimmung sagt das dort auch. „Jetzt neu starten“ beendet Mietfuchs sauber, installiert und startet
  die neue Version; „Beim nächsten Start“ installiert, wenn Sie Mietfuchs beenden. Ungefragt startet Mietfuchs nie
  neu, und ohne das Häkchen fragt es nicht bei GitHub nach; dann lädt man den neuen Installer selbst von der
  Release-Seite. Vor dem Umstellen der Datenbank legt Mietfuchs wie bei jedem Update eine Sicherung an. Vorabversionen
  bietet es nie an. Damit nur die geänderten Teile geladen werden, legt der Installer eine Kopie von sich unter
  `%LOCALAPPDATA%\mietfuchs-updater` ab; das Deinstallieren entfernt sie. Aus dem Microsoft Store aktualisiert der
  Store. Auf dem Mac führt der Update-Hinweis direkt auf das passende Abbild für Apple Silicon oder Intel, und läuft
  Mietfuchs nicht aus dem Ordner „Programme“, bietet es beim ersten Start einmal an, sich dorthin zu verschieben.
- **Umzug der Daten ins neue Programm** ([#517](https://github.com/speedone/mietfuchs/issues/517)): Beim ersten Start
  des Programms unter Windows oder macOS (auch aus dem Microsoft Store) ohne Daten fragt Mietfuchs genau einmal.
  Findet es Daten der bisherigen Programmdatei (über den gemerkten Ort oder in Downloads, Schreibtisch und Dokumente,
  auch in OneDrive), nennt es Ort, letzte Änderung und Zahl der Objekte und Mietverhältnisse und bietet „Daten
  übernehmen“ an; sonst fragt es „Haben Sie Mietfuchs schon einmal benutzt?“ und führt bei „Ja“ zum Backup aus dem
  alten Mietfuchs („Backup herunterladen (ZIP)“ dort, „Backup einspielen“ hier) oder zur Wahl des Ordners, bei „Nein“
  gleich los. Übernommen wird als Kopie: Datenbank, Belege und Briefpapier, auch eine alte `db.json` aus den ersten
  Fassungen; die Kopie wird mit dem Original verglichen, erst dann wird umgeschaltet. Läuft das alte Mietfuchs noch,
  beendet es ein Knopf zuerst; bei großen Beständen zeigt Mietfuchs den Fortschritt und lässt sich abbrechen. Der alte
  Ordner bleibt unverändert liegen und bekommt beim Weg über den Ordner nur einen Vermerk; eine aktuelle Programmdatei zeigt ihn danach nur
  noch an. Wird im alten Mietfuchs trotzdem noch etwas geändert, sagt es das neue und bietet an, den neueren Stand
  noch einmal zu übernehmen; dass eine ältere Programmdatei den alten Ordner nur auf ihren Stand bringt, zählt dabei
  nicht. Der Papierkorb gelöschter Belege kommt mit, automatische Vorversionen und Sicherungen vor Updates bleiben im
  alten Ordner, und Mietfuchs sagt das. Wird das Programm beim Umschalten beendet, wartet es, bis die Übernahme fertig ist;
  endet es trotzdem mittendrin, holt der nächste Start den Vermerk im alten Ordner nach. Später geht das jederzeit in
  den Einstellungen unter „Daten aus bisherigem Mietfuchs übernehmen …“; vorhandene Daten werden dabei nur nach
  Rückfrage ersetzt und vorher gesichert.
- **Zwei Mietfuchs auf denselben Daten werden erkannt** ([#517](https://github.com/speedone/mietfuchs/issues/517)):
  Laufen das neue Programm und eine Programmdatei oder die bisherige Store-Fassung auf demselben Datenordner (auf dem
  Mac etwa eine Programmdatei unter „Programme“, unter Windows Store und Installer), startet das zweite nicht mehr
  daneben. Das Programmfenster sagt „Mietfuchs läuft bereits mit denselben Daten … Bitte beenden Sie das andere
  Mietfuchs zuerst.“, die Programmdatei öffnet stattdessen das laufende. Bisher konnte so ein eingespieltes Backup im
  einen die Datenbank des anderen ins Leere laufen lassen. Dafür liegt während des Laufs die Datei
  `mietfuchs.laeuft.json` im Datenordner; eine nach einem Absturz liegengebliebene stört nicht.
- **Zugriff aus dem Heimnetz** ([#517](https://github.com/speedone/mietfuchs/issues/517)): Im neuen Programm lässt
  sich in den Einstellungen erlauben, Mietfuchs auch auf dem Handy oder einem anderen Rechner im selben WLAN zu
  öffnen; die Karte nennt dann die Adressen dafür (Port 17517, also eine andere als bei der Programmdatei). Fragt
  Windows danach, ob Mietfuchs ins Netz darf, rät die Karte, nur „Private Netzwerke“ zuzulassen. Mietfuchs hat kein
  Passwort, deshalb gilt die Erlaubnis für jeden im Heimnetz. Solange sie an ist, steht in der Seitenleiste „Im Heimnetz
  erreichbar“ und führt zur Karte. Beenden, KI-Schlüssel, die Bestätigung eines KI-Dienstes im Internet und das Ein- und
  Ausschalten der Update-Prüfung gehen nur am Rechner selbst, nicht vom Handy.
- **Hinweis auf das neue Programm** ([#517](https://github.com/speedone/mietfuchs/issues/517)): Wer die
  Programmdatei unter Windows oder macOS nutzt, sieht im Cockpit eine Karte zum Umstieg: unter Windows mit „Aus dem
  Microsoft Store laden“ (empfohlen) und „Oder den Installer herunterladen“, auf dem Mac mit „Neues Mietfuchs herunterladen“,
  dazu die vier Schritte bis „Daten übernehmen“. „Später“ blendet sie bis zum nächsten Update der Programmdatei aus.
  Die Anleitung zum Aktualisieren der Programmdatei bleibt und nennt den Umstieg mit. Mietfuchs fragt dafür nirgends
  nach, die Links sind fest.
- **Website:** Mietfuchs hat eine eigene Website, [mietfuchs-app.de](https://mietfuchs-app.de), mit Download für jedes
  System und Ratgebern zur Nebenkostenabrechnung. Der Link steht in den Einstellungen unter „Über Mietfuchs“.
- **`NKA_HOST`** legt fest, auf welcher Adresse Mietfuchs lauscht, etwa `127.0.0.1` für nur diesen Rechner; ohne
  Angabe wie bisher auf allen.

### Geändert

- **Bindestrich statt Geviertstrich.** In Texten, Hinweisen, Fenstertitel und Abrechnung steht als Gedankenstrich
  jetzt ein Bindestrich („Mietfuchs - Nebenkosten im Griff“), Auswahlfelder zeigen „Bitte wählen“.
- **Microsoft Store: Mietfuchs öffnet sich im eigenen Fenster** ([#517](https://github.com/speedone/mietfuchs/issues/517))
  statt im Browser, wie das neue Programm oben. Die Daten bleiben, wo sie sind (`%USERPROFILE%\Mietfuchs`). Die
  Adresse ist jetzt `http://127.0.0.1:17517` statt `localhost:3001`; wer Mietfuchs zusätzlich im Browser aufruft,
  nimmt die neue Adresse (Menü „Im Browser öffnen“). Vom Handy oder einem zweiten Rechner aus geht es erst mit dem
  Häkchen „Zugriff aus dem Heimnetz“ in den Einstellungen, dann unter neuer Adresse.
- **Microsoft Store:** Der Store-Eintrag zeigt die Website mietfuchs-app.de; Website, Datenschutzrichtlinie und
  Supportkontakt gehen jetzt bei jedem Release mit, und die Beschreibung sagt zusätzlich, dass Mietfuchs ohne
  Gewähr bereitgestellt wird.
- **Mietfuchs antwortet nur noch unter seiner IP-Adresse, `localhost` und Namen im Heimnetz** (etwa `raspberrypi`,
  `nas.local`, `pi.fritz.box`), und Änderungen nimmt es nur von seiner eigenen Seite an. Das schützt davor, dass eine
  fremde Webseite im Browser Mietfuchs erreicht oder darin speichert. Wer Mietfuchs unter einem anderen Namen aufruft,
  trägt ihn in `NKA_ALLOWED_HOSTS` ein. Im Docker-Image und beim Start aus dem Quellcode bleibt alles wie bisher,
  solange `NKA_ALLOWED_HOSTS` nicht gesetzt ist.
- **Knöpfe führen an die Stelle, nicht nur auf die Seite** ([#554](https://github.com/speedone/mietfuchs/issues/554)):
  „Wohnung anlegen“, „Mietverhältnis anlegen“ und „Kosten erfassen“ öffnen auf der Zielseite gleich das Formular, mit
  dem Cursor im ersten Feld. „Prüfen“ und „Beheben“ in der Checkliste des Cockpits und in Hinweisen holen die
  betroffene Karte ins Bild und heben sie hervor (etwa „Zu prüfen“ in der Abrechnung, die Wohnungen in den Stammdaten,
  die KI-Belegauswertung in den Einstellungen); betrifft es nur eine Wohnung, einen Zähler oder eine Position, öffnet
  sich dieser Eintrag. „Hier eintragen → Stammdaten“ in der Steuerübersicht öffnet das Objekt bei „Für die Steuer
  (Anlage V)“, ein fehlender Absender oder eine falsche IBAN des Objekts bei „Abweichender Vermieter oder
  Bankverbindung“.

### Behoben

- **Updates des Programmfensters sind signiert** ([#551](https://github.com/speedone/mietfuchs/issues/551)). Unter
  Windows lädt Mietfuchs eine neue Version nur noch, wenn ihre Beschreibung mit dem Schlüssel von Mietfuchs
  unterschrieben ist, der im Programm steht. Bisher schützte nur die Prüfsumme, die im selben Release lag wie das
  Update selbst; ein untergeschobenes Release fing sie nicht ab. Ohne gültige Unterschrift lädt Mietfuchs nichts, und
  „Über Mietfuchs“ sagt warum.
- **Update-Hinweis auf Handy, Tablet und zweitem Rechner ohne falschen Download.** Öffnen Sie Mietfuchs über das
  Heimnetz auf einem anderen Gerät, nannte der Hinweis die Datei des Rechners, auf dem Mietfuchs läuft, und der Knopf
  lud sie aufs Handy. Dort steht jetzt nur, dass es eine neue Version gibt und dass sie am Rechner installiert wird;
  der Hinweis auf das neue Programm erscheint nur noch am Rechner selbst.
- **Belege laufen abgeschottet von der Oberfläche** ([#517](https://github.com/speedone/mietfuchs/issues/517)).
  Mietfuchs liefert Belege so aus, dass der Browser darin kein Programm ausführt, und nimmt SVG-, HTML- und
  XML-Dateien nicht mehr als Beleg an; Belege sind PDFs und Bilder. Eine solche Datei, die schon im Belegordner liegt
  (etwa aus einem Backup), lädt der Browser nur noch herunter. Im eigenen Programmfenster öffnet ein Beleg in einem
  Fenster ohne Zugriff auf Drucken, Heimnetz und Updates. Die Oberfläche selbst führt nur noch Skripte von Mietfuchs
  aus.
- **Lässt sich die Datenbank nicht öffnen, steht der Grund jetzt in Mietfuchs selbst.** Bisher hieß es nur „keine
  Verbindung zu seiner Datenbank“ mit dem Verweis auf die Meldung beim Start und das Cockpit, wo der Grund aber nicht
  stand; ohne Konsole (Store, Startmenü, Programmfenster) blieb er unsichtbar. Jetzt nennt jede Fehlermeldung ihn, etwa
  dass die Datenbank schon von einer neueren Mietfuchs-Version stammt, und oben auf jeder Seite steht er ebenfalls.
- **„Mietfuchs beenden“ fehlte, wenn sich die Datenbank nicht öffnen ließ.** Aus dem Store und als Programmdatei ging
  Mietfuchs dann nur noch über den Task-Manager zu beenden. Der Knopf steht jetzt auch in diesem Fall in der
  Seitenleiste.
- **Umzug ins Programmfenster verständlicher** ([#517](https://github.com/speedone/mietfuchs/issues/517)). Funde
  heißen etwa „Ordner „mietfuchs-0.14.1“ in Downloads“, der neueste ist hervorgehoben, beschädigte oder zu neue Daten
  zeigt die Karte schon vor dem Klick. Danach steht „Ihre Daten sind da“, und Mietfuchs zeigt das Jahr mit den zuletzt
  erfassten Kosten. Ein Abbruch ist kein Fehler mehr, und eine Datenbank, die sich nicht öffnen lässt, nennt ihren
  Grund nur noch einmal, mit „Mietfuchs beenden“.

## [0.14.1] – 2026-11-01

### Hinzugefügt

- **Über Mietfuchs** am Ende der Einstellungen: Version und Updates (bisher eine eigene Karte), dazu der Hinweis, dass
  Mietfuchs keine Rechts- oder Steuerberatung ersetzt und Ergebnisse vor dem Versand zu prüfen sind, Urheber, Lizenz
  (AGPL-3.0, ohne Gewähr) und Links zu Lizenz und Quellcode. In der App aus dem Microsoft Store steht dort, dass der
  Store neue Versionen installiert, sobald Mietfuchs beendet ist. Der Hinweis zur Beratung steht auch in der
  Beschreibung im Store.
- **Passend zu Ihrem Bestand** in „Hilfe & Begriffe“: Über den Anleitungen stehen bis zu drei, die zu Ihren Daten
  passen, jede mit dem Grund, etwa „Weil 2025 ein Mieterwechsel erfasst ist“ oder „Weil eine Gas-Zentralheizung
  eingetragen ist“. Mietfuchs leitet sie aus Art und Wohnungen des gewählten Objekts, der Heizung, Mieterwechsel und
  Leerstand, Pauschalen und dem Abrechnungszeitraum ab; passt keine, entfällt der Abschnitt
  ([#488](https://github.com/speedone/mietfuchs/issues/488)).

### Geändert

- Das Lexikon in „Hilfe & Begriffe“ steht in zwei Spalten: links die Begriffe von A bis Z mit Filter nach Thema, rechts
  der gewählte Begriff mit Beispiel, „Brauche ich das?“, den Anleitungen, in denen er vorkommt, und verwandten
  Begriffen. Am Handy erst die Liste, dann der Begriff. „Mehr in ‚Hilfe & Begriffe‘ →“ aus einem Formular, ein
  Suchtreffer und ein Begriff in einer Anleitung öffnen ihn dort unmittelbar
  ([#488](https://github.com/speedone/mietfuchs/issues/488)).
- Die Programmdatei unter Windows und macOS vermerkt beim Start, wo ihr Datenordner liegt, in einer Datei im
  Benutzerordner. Eine spätere Fassung mit eigenem Programmfenster findet die Daten so und bietet den Umzug selbst an
  ([#517](https://github.com/speedone/mietfuchs/issues/517)). Die Datei verlässt den Rechner nicht.

## [0.14.0] – 2026-11-01

### Hinzugefügt

- **Belege von Hand erfassen**: „Von Hand erfassen“ steht an jedem Beleg unter „Ohne Position“ im Eingang, auch ohne KI
  (dann als erster Weg), und an jedem gespeicherten, nicht ausgewerteten Beleg in Eingang und Kosten. Es öffnet das
  Kostenformular mit dem Beleg: oben Vorschau und „Beleg in neuem Tab öffnen“, die Kostenart aus dem Dateinamen gelb als
  Vorschlag (nennt der Name keine oder mehrere, bleibt sie leer und wird abgefragt; Straßennamen zählen nicht). Nennt
  man einen Rechnungssteller, den es im Vorjahr gab, lassen sich Kostenart, Beschreibung und Umlageschlüssel von dort
  übernehmen, nie der Betrag. Nach „Anlegen“ hängt der Beleg an der Position, „Zum Eingang“ führt zurück
  ([#490](https://github.com/speedone/mietfuchs/issues/490), [#487](https://github.com/speedone/mietfuchs/issues/487)).
- Kostenformular: Feld „Rechnungsdatum“ am angehängten Beleg; ein korrigiertes Datum gilt auch für die KI-Auswertung
  desselben Belegs. Legen Sie eine neue Position an und hat der Beleg noch kein Datum, liest Mietfuchs es aus dem Text
  einer PDF, ohne KI, und setzt es als gelb markierten Vorschlag ein; gespeichert wird es nur, wenn Sie es stehen lassen
  oder bestätigen. Das Jahr der Zahlung einer Heizposition richtet sich erst nach einem bestätigten Datum. Beträge liest
  Mietfuchs dabei nicht ([#487](https://github.com/speedone/mietfuchs/issues/487)).
- **Mietfuchs im Microsoft Store** für Windows (x64 und ARM64): installieren und aktualisieren über den Store,
  gestartet wird aus dem Startmenü ohne Konsolenfenster, beendet über „Mietfuchs beenden“ in der Seitenleiste. Die
  Daten liegen in `%USERPROFILE%\Mietfuchs` und bleiben bei einer Deinstallation erhalten. Wer bisher die
  heruntergeladene Datei nutzt, nimmt seinen Bestand per Backup und Wiederherstellen mit
  ([#500](https://github.com/speedone/mietfuchs/issues/500)).
- Steuer: Das Zugeflossene steht nach Zeilen der Anlage V (Mieten ohne Umlagen, Umlagen, Abrechnung, Mieten für
  frühere Jahre, Angehörige), aufgeteilt nach der gesetzlichen Tilgungsreihenfolge; neu im Steuer-ZIP
  `Einnahmen.csv` ([#312](https://github.com/speedone/mietfuchs/issues/312)).
- Mietkonto: An einer Zahlung lässt sich der Monat laut Verwendungszweck eintragen
  ([#281](https://github.com/speedone/mietfuchs/issues/281)).
- Steuer: Größeren Erhaltungsaufwand auf zwei bis fünf Jahre verteilen (§ 82b EStDV), an der Kostenposition gewählt,
  mit den Zeilen 57 bis 72 ([#262](https://github.com/speedone/mietfuchs/issues/262)). Die Steuerübersicht zieht je Jahr
  den Anteil ab, ohne den privaten Teil, und nennt die Voraussetzungen; das Steuer-ZIP führt die Spalte „verteilt“.
  Endet die Verteilung vorzeitig (verkauft, verschenkt, vererbt oder Vermietung beendet, § 82b Abs. 2 EStDV), tragen Sie
  das Jahr in den Stammdaten beim Objekt ein; dann zieht die Steuerübersicht dort den ganzen Rest ab. Eine Rechnung, die
  auf Abrechnungszeiträume in verschiedenen Kalenderjahren aufgeteilt ist, lässt sich erst mit dem Datum oder einem
  gemeinsamen Jahr der Zahlung verteilen; sonst begänne jeder Teil seine Verteilung in einem anderen Jahr. Ein Wechsel des
  Abrechnungszeitraums lässt Beginn und Jahre einer Verteilung stehen.
- Kostenart „Entnahme Erhaltungsrücklage“: zählt im Jahr, in dem die Gemeinschaft das Geld ausgibt, in eigener Gruppe
  „Erhaltungsaufwand“ ([#96](https://github.com/speedone/mietfuchs/issues/96)). Statt eines Zahlungsdatums gibt es
  das Jahr, in dem die Gemeinschaft bezahlt hat; die Steuerübersicht nennt die Zeilen 55 und 56 der Anlage V und weist
  auf Positionen „Nicht umlagefähig“ hin, die nach einer Entnahme aussehen, sowie auf eine Sonderumlage mit dem Datum
  der eigenen Zahlung.
- Kopf der Anlage V: Am Objekt lassen sich das Aktenzeichen laut Grundsteuermessbescheid und die Daten zu Kauf und Bau
  eintragen, am Mietverhältnis „An Angehörige zu Wohnzwecken vermietet“; die Steuerübersicht zeigt sie mit den Zeilen
  6, 7 und 10 und weist in den drei Jahren nach dem Eigentumsübergang und im Jahr danach auf die Grenze für
  anschaffungsnahe Herstellungskosten hin (BMF-Schreiben vom 26.01.2026), mit neuem Lexikonbegriff
  ([#96](https://github.com/speedone/mietfuchs/issues/96)).
- Steuer: Mit mehreren Objekten steht unten auf der Seite eine Gesamtsicht „Alle Objekte“: je Objekt Einnahmen
  (Zeile 32), abziehbare Werbungskosten, privater Teil und Überschuss mit der laufenden Nummer der Anlage V, dazu die
  Summe zur Kontrolle und ein Sprung in das Objekt. Ein Objekt ohne Einnahmen und Werbungskosten steht ohne Nummer da,
  eine leer stehende Wohnung mit Werbungskosten bekommt eine ([#96](https://github.com/speedone/mietfuchs/issues/96)).

### Geändert

- „Von Hand erfassen“ an einem gespeicherten, nicht ausgewerteten Beleg führt nicht mehr zur Karte des Belegs auf der
  Seite Belege, sondern ins Kostenformular; auf der Seite Kosten ohne Seitenwechsel, gehört der Beleg einem anderen
  Objekt oder Jahr, erst dorthin ([#490](https://github.com/speedone/mietfuchs/issues/490)).
- **Steuer: Ende Dezember gezahlte Januarmiete zählt im Folgejahr** (Zehn-Tage-Regel, § 11 Abs. 1 Satz 2 EStG), wenn die
  Miete zu Beginn des Monats fällig ist; die Einnahmen und der Überschuss der Steuerübersicht folgen der Summe der
  Zeilen. Der Hinweis zum Jahreswechsel steht nur noch mit Betrag; bei Mietverhältnissen, die schon am 01.09.2001
  bestanden, nennt er den Betrag mit Vorbehalt. **Wer das Vorjahr mit Mietfuchs bis 0.13 erklärt hat, hatte eine Ende
  Dezember gezahlte Januarmiete dort schon angegeben; der Hinweis zum Jahreswechsel des Folgejahres nennt den Betrag.
  Lassen Sie die Erklärung des Vorjahres dann mit Ihrem Steuerberater oder beim Finanzamt berichtigen**
  ([#312](https://github.com/speedone/mietfuchs/issues/312)). Das gilt auch für einen Dauerauftrag zum Monatsende: Liegt
  die erste erfasste Mietzahlung eines Mietverhältnisses in den letzten zehn Tagen eines Monats, lief es schon und zahlt
  es in den ersten zehn Tagen des Folgemonats nicht, führt das Mietkonto ab dem Folgemonat, und die Zahlung gilt als
  dessen Miete. Vorher galt der Monat der Zahlung als offen,
  jede Zahlung deckte den laufenden statt des folgenden Monats, und nach dem Auszug stand ein Rückstand da.
- **Hilfe & Begriffe beginnt mit einer Suche**: Treffer erscheinen beim Tippen, getrennt nach Anleitungen und Begriffen
  und mit der Fundstelle; darunter stehen die Anleitungen als Kacheln in drei Gruppen und die Begriffe nach Themen
  ([#488](https://github.com/speedone/mietfuchs/issues/488)).
- Eine Anleitung in „Hilfe & Begriffe“ ist eine eigene Ansicht mit Inhaltsleiste und Schritten als Karten; nach „Zu
  Kosten →“ und ähnlichen Sprüngen zeigt die Zielseite unten den Schritt mit „Nächster Schritt“ und „Zurück zur
  Anleitung“ ([#488](https://github.com/speedone/mietfuchs/issues/488)).
- Scheitert die KI an einem Beleg (etwa weil Ollama nicht läuft), steht er im Eingang der Seite Belege und auf der Seite
  Kosten als „Gespeichert, nicht ausgewertet“ da, mit dem Grund in einem Satz, „Von Hand erfassen“ und „Erneut
  versuchen“, das keine Kopie des Belegs mehr anlegt; ebenso beim Auslesen von Lieferantenrechnung und
  Messdienstabrechnung in den Heizkosten ([#487](https://github.com/speedone/mietfuchs/issues/487)).
- **Aufklappen einheitlich**: Alles, was sich aufklappen lässt, trägt denselben Pfeil davor (▸ zu, ▾ offen), und Knöpfe
  nennen, was der nächste Klick tut, etwa „Mehr dazu“ und aufgeklappt „Weniger“ oder „Rechenweg schließen“.
- **Schnellerfassung und Belegordner sind eine Seite „Belege“** mit den Ansichten „Eingang“ und „Ordner“
  ([#490](https://github.com/speedone/mietfuchs/issues/490)). Im Eingang legen Sie den ganzen Stapel ab, Rechnungen und
  Zählerfotos gemischt; mit KI wertet Mietfuchs jeden Beleg aus, mit „Nur ablegen, ohne Auswertung“ oder ohne erreichbare
  KI speichert er ihn nur. Darunter stehen „Wird ausgewertet“, „Zu prüfen“ (Auswertungen mit dem Beleg daneben,
  Zählerstände) und „Ohne Position“, der frühere Posteingang: Dort wertet „Per KI auswerten“ ohne Seitenwechsel aus, und
  „Weiter prüfen“ springt zur Auswertung und hebt sie hervor. Die Auswertung läuft weiter, wenn Sie die Seite, das
  Objekt oder den Zeitraum wechseln, und auch die Seite Kosten zeigt sie; hält Mietfuchs eine Rechnung für ein
  Zählerfoto, wertet „Als Rechnung auswerten“ sie neu aus. Die Suche im Ordner durchsucht alle Objekte und Jahre und
  nennt beides am Treffer. Ein Wechsel zwischen Eingang und Ordner verliert keine Eingabe. Die Seitenleiste öffnet die
  zuletzt benutzte Ansicht, „Erfassen“ in der unteren Leiste am Handy den Eingang. Andere Dateien als PDF und Bild nennt
  jetzt jede Ablage, auch die der Seite Kosten, und die Rückfrage beim Löschen sagt richtig, dass der Beleg in den
  Papierkorb geht und sich im Verlauf zurückholen lässt.
- **Mietkonto rechnet fortlaufend ab Beginn des Mietverhältnisses**: Ein Rückstand aus dem Vorjahr steht als Übertrag
  da, eine im Dezember gezahlte Januarmiete deckt den Januar. Zahlungen werden nach § 366 BGB verteilt: zuerst die
  offenen Vorauszahlungen, dann die Miete, jeweils die ältesten zuerst. **Bei Rückständen, Teilzahlungen oder
  vorausbezahlten Monaten zeigt das Mietkonto deshalb andere Monate als offen als bisher.** Das Mietkonto beginnt im
  Monat der ersten Mietzahlung, die Sie im Objekt erfasst haben (frühestens mit dem Mietbeginn); frühere Monate gelten
  als nicht erfasst und nicht als Rückstand. Nicht gezahlte Vorauszahlungen eines abgerechneten Zeitraums stehen
  gesondert als „nicht mehr einzeln einforderbar“ und zählen nicht zum Rückstand
  ([#281](https://github.com/speedone/mietfuchs/issues/281)).
- **Hinweis „Rückstand im Mietkonto“ in der Abrechnung** nennt jetzt den nicht gezahlten Betrag der Vorauszahlungen
  und den Betrag für „abzüglich geleisteter Vorauszahlungen“; ist nur Kaltmiete offen, entfällt er. Abgeschlossene
  Abrechnungen bleiben unverändert ([#281](https://github.com/speedone/mietfuchs/issues/281)).
- Die Ordner im ZIP „Belege für die Steuer“ folgen der Reihenfolge der Steuerübersicht; wegen der neuen Gruppe
  „Erhaltungsaufwand“ zählen sie deshalb ab „Verwaltung & Instandhaltung“ eine Nummer weiter.
- Aufgeteilte Rechnungen sind jetzt eine Rechnung ([#455](https://github.com/speedone/mietfuchs/issues/455)): Reicht der
  Leistungszeitraum einer Rechnung über mehrere Abrechnungszeiträume, stehen weiter Teile je Zeitraum da, aber jeder
  Teil verweist auf seine Rechnung. Beim Update bekommen bestehende Teile, die eindeutig zusammengehören, diese Kennung
  von selbst, auch die aus einem eingespielten Backup und auch, wenn der Beleg nur an einem Teil hängt; der Beleg gilt
  dann für die ganze Rechnung. Eine zweimal mit „Aufteilen und speichern“ erfasste Rechnung bleibt dabei zwei
  Rechnungen, und der Hinweis auf doppelte Positionen meldet sie weiter; nur wenn das Objekt einmal den
  Abrechnungszeitraum gewechselt hat und die beiden Fassungen allein im Betrag abweichen, werden sie eine (prüfen Sie
  dann in der Kostenliste, ob „Rechnung gesamt …“ die doppelte Summe nennt). Keine Zahl ändert sich, auch keine
  abgeschlossene Abrechnung.
  - In der Kostenliste steht unter einem Teil „Teil von 2 · Rechnung gesamt …“. Die Belegabdeckung im Ordner der Seite Belege,
    Cockpit und Belegmappe zählt die Rechnung einmal und belegt, sobald ein Teil den Beleg trägt, auch einer in einem
    anderen Zeitraum; die Belegkopien der Abrechnung nehmen den Beleg der Rechnung mit.
  - Im ZIP „Belege für die Steuer“ nennt ein Teil ohne eigenen Beleg in `Übersicht.csv` den Beleg seiner Rechnung statt
    „kein Beleg“, und die Datei liegt im ZIP, auch wenn der Teil mit dem Beleg in einem anderen Steuerjahr steht
    ([#469](https://github.com/speedone/mietfuchs/issues/469)). Kein Betrag ändert sich.
  - Der Hinweis auf doppelte Positionen zählt je Rechnung: Zwei Teile derselben Rechnung gelten nicht als Doppelung, und
    ein Teil heißt nicht „ohne Beleg“, wenn die Rechnung anderswo belegt ist. Ist eine aufgeteilte Rechnung beteiligt,
    rät er, sie nur ganz zu löschen, mit den Teilen in anderen Zeiträumen, und nie, ihren Betrag auf den der Rechnung zu
    setzen. Zwei Rechnungen, deren Leistungszeiträume sich nicht überschneiden, gelten nicht als Doppelung.
  - „Betrag prüfen“ im Ordner der Seite Belege bietet bei einem Teil kein Feld für den Betrag des Belegs an, denn der Teil trägt nur
    den Anteil seines Zeitraums; der Betrag wird im Formular geprüft.
  - An einem Teil ändern Sie weder Kostenart noch Einzelbeträge noch Betriebsstrom; die Meldung nennt den Weg (alle
    Teile löschen und neu erfassen, oder je Abrechnungszeitraum eine Position). Bei der Belegbuchung wird ein Teil nur
    geöffnet, nicht verknüpft; der Hinweis sagt, die Zeile zu verwerfen, wenn der Teil stimmt. Lösen Sie eine früher
    verknüpfte Zeile an einem Teil, behält der Teil seinen Betrag; bisher stand danach die ganze Rechnung an ihm.
- Ein Jahr der Zahlung ist jetzt auch in einem Abrechnungszeitraum im Kalenderjahr möglich, etwa für eine Rechnung
  für 2025, die Sie 2026 bezahlt haben; das Kostenformular zeigt ein solches Jahr an. Es darf in derselben Spanne liegen
  wie ein Zahlungsdatum (ein Jahr vor dem Beginn bis drei Jahre nach dem Ende des Zeitraums); außerhalb fragt Mietfuchs
  nach, statt abzulehnen ([#478](https://github.com/speedone/mietfuchs/issues/478)).

### Behoben

- Verlauf: „Rückgängig“ und der Rücksprung scheiterten mit „Diesen Datensatz gibt es schon“, wenn vorher etwas
  unverändert erneut gespeichert worden war (etwa die Antwort zu einer fehlenden Zwischenablesung oder ein
  Mietverhältnis) und dieselbe Tabelle eine gelöschte Zeile zurückbekommen sollte; ebenso nach dem Löschen eines Belegs,
  wenn danach ein von Hand in den Ordner gelegter Beleg bearbeitet wurde
  ([#494](https://github.com/speedone/mietfuchs/issues/494)). Das gelingt jetzt auch, wenn der Verlauf schon betroffen
  war. An den Daten ging nichts verloren.
- Ein Wechsel des Abrechnungszeitraums oder der Heizperiode überschrieb das angegebene Jahr der Zahlung von Positionen
  ohne Zahlungsdatum, sobald ein Teil in einen Zeitraum innerhalb eines Kalenderjahres kam; es bleibt jetzt erhalten,
  und hin und zurück ergibt die ursprünglichen Jahre. Die Vorschau sagt, welche Position danach für die Steuer als
  verschoben steht ([#478](https://github.com/speedone/mietfuchs/issues/478)). **Wer seit 0.12 den Zeitraum gewechselt
  hat, prüft bitte das Jahr der Zahlung von Positionen ohne Zahlungsdatum.** Lag der Wechsel in den letzten zwölf
  Monaten, steht im Verlauf, welches Jahr vorher galt.
- Nach mehreren Wechseln des Abrechnungszeitraums stand eine Rechnung mehrfach im selben Zeitraum
  ([#455](https://github.com/speedone/mietfuchs/issues/455)). Jetzt gibt es eine Zeile je Zeitraum: Ein Anteil, der in
  einen Zeitraum mit einem Teil derselben Rechnung fällt, kommt zu diesem Teil, wenn beide dasselbe Jahr der Zahlung
  haben und gleich verteilt werden (ein einzeln berichtigter Schlüssel oder Teilnehmerkreis bleibt eine eigene Zeile);
  die Vorschau sagt es vorher, und hängt es am gefragten Jahr der Zahlung, sagt sie auch das. Der Zusatz „(anteilig …)“
  dieses Teils nennt danach die Tage, die er trägt, in der Vorschau wie in der Abrechnung, und wer den Zeitraum hin und
  wieder zurück stellt, bekommt bei unveränderter Teilung nach Tagen centgenau die Beträge von vorher (ein einzeln
  berichtigter Betrag bleibt an seinem Teil). Stehen zwei Teile einer Rechnung mit verschiedenem Jahr der Zahlung im
  selben Zeitraum, teilt der nächste Wechsel sie getrennt und fragt das Jahr für jeden; vorher bekamen beide das Jahr
  des ersten, und Werbungskosten wechselten das Steuerjahr. Die Summe je Zeitraum ändert sich dadurch nicht.
- Kleinere Anzeigepunkte zur aufgeteilten Rechnung ([#471](https://github.com/speedone/mietfuchs/issues/471)): Fasst
  der Wechsel des Abrechnungszeitraums alle Teile einer Rechnung zu einer Zeile zusammen, die die ganze Rechnung trägt,
  verliert ihre Beschreibung den Zusatz „(anteilig …)“; die Vorschau nennt die neue Beschreibung. Entsteht das
  Zusammenfassen erst mit einem anderen als dem vorbelegten Jahr der Zahlung, sagt die Vorschau auch das. Der Hinweis auf
  doppelte Positionen ist nicht mehr mehrdeutig, wenn mehrere aufgeteilte Rechnungen ohne Beleg beteiligt sind, und
  „Betrag prüfen“ im Ordner der Seite Belege sagt bei einem alten Teil ohne Verweis auf seine Rechnung, wo die übrigen Teile stehen.
- Wechsel des Abrechnungszeitraums mit einer Gutschrift im Objekt
  ([#468](https://github.com/speedone/mietfuchs/issues/468)): Stand irgendeine Kostenposition mit negativem Betrag im
  Objekt, lehnte jeder Wechsel des Rhythmus ab („mehr abgezogen, als die Rechnung beträgt“), obwohl an der Gutschrift
  kein Abzug hing. Geprüft werden jetzt nur Stromrechnungen, aus denen ein Abzug für den Betriebsstrom gerechnet ist;
  ein Abzug über dem Betrag seiner Rechnung wird weiter abgelehnt.
- Belegkopien zur Abrechnung ([#470](https://github.com/speedone/mietfuchs/issues/470)): Ein Beleg, der nur über
  eine gebuchte Zeile einer Auswertung an einer Position hängt (etwa die Restrechnung neben dem Abschlag), fehlte
  in den Anlagen der gedruckten Abrechnung, obwohl der Ordner der Seite Belege, Belegmappe, Cockpit und Steuer-ZIP ihn als
  verknüpft zählten. Er liegt jetzt bei, jede Datei einmal, auch als Beleg eines anderen Teils einer aufgeteilten
  Rechnung. Lässt sich die Liste der Belege nicht laden, druckt die Seite wie bisher die Belege der Positionen.
- Verlauf: Die Rückfrage vor „Rückgängig“ sagt bei einem Eintrag mit mehreren Änderungen jetzt
  „Zurückgenommen werden 4 Änderungen“ statt „Zurückgenommen wird 4 Änderungen“.
- Heizkosten: Die Rückfrage „Die Probe geht nicht auf“ beim Speichern der CO₂-Angaben setzt nach der Probe
  keinen doppelten Punkt mehr („… auf der Seite Kosten.. Solange …“).
- Heizkosten, CO₂-Angaben: „Nutzeinheiten laut Abrechnung“ ist mit den Wohnungen an der Heizung vorbelegt. Bisher
  zählten Wohnungen ohne Wärmeanschluss mit (etwa eine Garage), obwohl die Karte „Heizung“ sie ausnimmt. Ebenso beim
  Übernehmen aus der Messdienstabrechnung, wenn diese keine Zahl nennt. Gespeicherte Angaben bleiben, wie sie sind;
  wer die Vorbelegung übernommen hat, prüft die Zahl gegen die Abrechnung des Messdienstes.
- Mietkonto: Ein Monat mit offenem Betrag öffnet die Zahlung jetzt auch per Tastatur (Tab, Enter) und wird von
  Vorlesern als „Zahlung erfassen“ angesagt. Bisher ließ er sich nur mit der Maus anklicken.
- Zählerwechsel: Im Fenster „Neue Ablesung“ der Seite Zähler lässt sich beim Wechsel jetzt das Eichjahr des neuen
  Zählers eintragen („Neuer Zähler geeicht bis Ende (Jahr)“). Bisher blieb nach dem Wechsel die Warnung „Eichfrist
  abgelaufen“ des ausgebauten Zählers stehen, bis man das Jahr eigens über „Zähler bearbeiten“ änderte. Leer gelassen
  bleibt das bisherige Jahr stehen.
- Abrechnung: Ist kein Name des Vermieters hinterlegt, nennt „Zu prüfen“ (und das Fenster „Drucken“) jetzt „Absender
  fehlt“ mit Weg in die Einstellungen. Bisher druckte das Anschreiben ohne Absender und ohne Unterschrift, ohne
  Warnung; eine Anpassung der Vorauszahlungen nach § 560 Abs. 4 BGB braucht Textform, und dafür muss der Erklärende
  genannt sein (§ 126b BGB). Gedruckt wird weiterhin.
- CO₂-Kosten: Sind die Heizkosten einer Anlage nicht mit dem Schlüssel „Einzelbeträge je Mieter (z. B. Messdienst)“
  erfasst, sondern etwa nach Wohnfläche oder Verbrauch verteilt, meldete die Probe der CO₂-Angaben „Ihre Positionen:
  0,00 €“. Formular und Hinweis nennen jetzt den Grund, die erfassten Positionen mit ihrem Schlüssel und den Weg:
  die Einzelbeträge laut Messdienst an der Position übernehmen. Gebucht wird wie bisher nichts, solange die Probe
  nicht aufgeht.

## [0.13.1] – 2026-10-27

### Behoben

- Aufgeteilte Rechnungen „laut Gemeinschaftsabrechnung“ ([#454](https://github.com/speedone/mietfuchs/issues/454)):
  Reicht der Leistungszeitraum über zwei Abrechnungszeiträume und wurde die Position deshalb nach Tagen geteilt,
  meldete die Seite Abrechnung unter „Zu prüfen“ „Betrag passt nicht zum Anteil“, und die Abrechnung des Mieters
  trug den Vermerk „angesetzt laut Hausgeldabrechnung“, obwohl alles stimmte. Verglichen wird jetzt mit dem
  rechnerischen Anteil, gekürzt um denselben Tagesanteil; der Hinweis nennt die Tage. Stehen nach zwei Wechseln
  des Abrechnungszeitraums zwei Teile derselben Rechnung im selben Zeitraum, zählen sie zusammen. Ebenso im
  Kostenformular beim Bearbeiten eines Teils. Verteilt wurde schon vorher der richtige Betrag.
- Einzelbeträge werden nicht mehr nach Tagen aufgeteilt. Bisher stand beim Aufteilen jeder Einzelbetrag
  ungekürzt in jedem Teil; die Einzelbeträge überstiegen dann den Teil, und in beiden Zeiträumen wurde nichts
  auf die Mieter verteilt (Fehler „Einzelbeträge über dem Rechnungsbetrag“). Welcher Einzelbetrag in welchen
  Zeitraum gehört, steht nur in der Abrechnung, aus der die Beträge stammen, etwa der des Messdienstes nach
  einem Mieterwechsel. Mietfuchs bittet deshalb, eine solche Rechnung je Abrechnungszeitraum zu erfassen, oder,
  wenn es keine Beträge je Zeitraum gibt, ganz in dem Zeitraum, in dem sie bezahlt wurde (Abflussprinzip). Beim
  Wechsel des Abrechnungszeitraums wählen Sie den Zeitraum wie bei Heizkosten; ein Abzug beim Betriebsstrom geht
  mit seiner Stromrechnung. **Für bestehende Daten:** Steht bei einer aufgeteilten Position der Fehler
  „Einzelbeträge über dem Rechnungsbetrag“, tragen Sie in jedem Teil die Einzelbeträge ein, die auf diesen
  Zeitraum entfallen; der Fehler sagt es jetzt auch.

## [0.13.0] – 2026-10-25

### Hinzugefügt

- Umsatzsteuer bei getrennt vermieteter Garage oder Stellplatz ([#323](https://github.com/speedone/mietfuchs/issues/323)),
  nur benannt, nicht gerechnet: Die Anleitung „Garage oder Stellplatz“ und der neue Begriff „Umsatzsteuer bei
  Garage und Stellplatz“ erklären, dass die Vermietung von Stellplätzen nicht von der Umsatzsteuer befreit ist
  (§ 4 Nr. 12 Satz 2 UStG), wann sie nach Auffassung der Finanzverwaltung als Nebenleistung zur Wohnung desselben
  Mieters doch befreit ist (Abschnitt 4.12.2 Abs. 3 UStAE) und dass die Kleinunternehmerregelung sie ersparen kann
  (§ 19 UStG, Grenzen seit 2025 im Rechtsregister). Der Begriff nennt die Zeilen 26 und 27 des Vordrucks 2025.
- Vom Mieter übernommene Kosten ([#336](https://github.com/speedone/mietfuchs/issues/336)), nur benannt: Ein
  neuer Begriff erklärt, dass Kosten, die ein Mieter für den Vermieter übernimmt (etwa eine mit der Miete
  verrechnete Renovierung), eine Einnahme sind und zugleich Werbungskosten sein können (FG Berlin-Brandenburg,
  Urteil vom 11.03.2026, 11 K 11216/24). Die Seite Steuer nennt beides in einem ruhigen Satz mit den Begriffen.
- Grundkosten der Heizung nach umbautem Raum ([#322](https://github.com/speedone/mietfuchs/issues/322)): Bei
  der eigenen Heizkostenabrechnung lassen sich die Grundkosten der Heizung jetzt auch nach dem umbauten Raum
  verteilen (§ 7 Abs. 1 Satz 5 HeizkostenV), für alle, die ihn als Maßstab bestimmt oder vereinbart haben. Den
  Rauminhalt in m³ tragen Sie je Wohnung in „Heizkosten selbst abrechnen“ ein, ebenso jetzt die beheizte
  Fläche. Die Grundkosten des Warmwassers gehen weiter nach der Wohnfläche (§ 8 Abs. 1). Fehlt einer Wohnung
  der Rauminhalt, speichert Mietfuchs die Einstellung nicht; legen Sie später eine Wohnung an, meldet die
  Abrechnung den fehlenden Wert, und Sie tragen ihn in „Heizanlage ändern“ nach. Einheiten ohne Fläche wie eine
  Garage brauchen keinen. Die Schätzung nach § 9a misst ihre Grenze dann am umbauten Raum. Eine Vereinbarung nach
  § 2 „nach Wohnfläche“ verteilt weiter nach der Wohnfläche. Die Voreinstellung bleibt die Wohnfläche, keine Zahl
  ändert sich. Ändern der Heizanlage behält beheizte Fläche und umbauten Raum, ebenso ein Kesseltausch.
- Angekündigte Vorauszahlung in die Staffel übernehmen ([#317](https://github.com/speedone/mietfuchs/issues/317)):
  Das Anschreiben nennt statt „ab dem übernächsten Monat“ den Monat, ab dem die neue Vorauszahlung gilt
  („ab Januar 2027“). Vorgabe bleibt der übernächste Monat nach dem Tag des Briefs, eine vorsichtige
  Entscheidung von Mietfuchs, denn § 560 Abs. 4 BGB nennt keine Frist; im Fenster „Anschreiben bearbeiten“
  lässt sich der Monat je Mieter ändern (neuer Platzhalter `{AnpassungAb}`). Auf einer abgeschlossenen
  Abrechnung zeigt die Karte „Angekündigte Anpassung der Vorauszahlung“ je Mieter, ob der angekündigte
  Betrag in der Staffel steht, und „In die Staffel übernehmen“ (je Mieter oder für alle) trägt ihn ab dem
  genannten Monat als Stufe ein, bei der Heizkostenabrechnung in die Heizvorauszahlung; der Monat ist dabei
  änderbar. Vorher fragt Mietfuchs nach, wenn die Abrechnung Fehler hat, ab dem Monat schon eine Stufe steht
  oder das Schreiben spät versandt wurde. Hat der Monat begonnen und steht der Betrag noch nicht in der
  Staffel, sagt die Karte es. Führt ein Mietverhältnis die Heizung in eigener Staffel, die Gesamtabrechnung
  aber beide zusammen, übernimmt Mietfuchs nichts und verweist auf die Stammdaten. Eingefrorene Anschreiben
  behalten ihren Text.
- Export der Abrechnung als Daten ([#415](https://github.com/speedone/mietfuchs/issues/415)): Auf der Seite
  Abrechnung speichern „Als JSON exportieren“ und „Als CSV exportieren“ die Zahlen der Abrechnung. Das JSON
  trägt eine Versionsangabe, Beträge in Cent als ganze Zahlen und alles, was gedruckt wird: je Mieter Zeilen
  (mit der Art von Sonderzeilen wie CO₂-Anteil oder Übertrag), Summen, Vorauszahlungen samt Vermerk, Vorschlag
  und die je Mieter gewählte Anpassung (auch bei offener Abrechnung), dazu die Heizungsblöcke (Angaben nach § 6a, CO₂, Vorrat, Lieferungen). Die CSV
  (BOM, Semikolon, Beträge wie die Übersicht.csv der Steuer) führt die Zeilen und Summen je Mieter, schützt
  Textfelder gegen Formeln und verweist bei Heizungsangaben auf das JSON. Bei einer abgeschlossenen Abrechnung
  ist es der eingefrorene Stand; eine offene mit Fehlern ist als Entwurf gekennzeichnet (`draft`), und die
  Seite fragt davor wie vor dem Drucken. Keine Anschrift, kein Konto, keine Texte des Anschreibens.
- Anschrift nach dem Auszug ([#229](https://github.com/speedone/mietfuchs/issues/229)): Das Fenster
  „Mieterwechsel“ fragt nach neuer Anschrift, E-Mail und Telefon des ausziehenden Mieters, alles
  freiwillig und gespeichert am Mietverhältnis im selben Schritt wie der Wechsel. Die Abrechnung geht
  an die neue Anschrift; jede Angabe zwischen Kommas steht im Anschriftfeld auf eigener Zeile (etwa
  „c/o …“). Ist ein Mieter ausgezogen und fehlt die neue Anschrift, nennt ihn das Cockpit in der Zeile
  „Anschrift für den Versand“ mit Sprung zum Mietverhältnis, denn die Frist nach § 556 Abs. 3 BGB läuft
  auch gegenüber dem bisherigen Mieter. Die Anschrift friert mit dem Abschluss ein; wurde sie danach
  geändert, sagt die Seite Abrechnung, dass die eingefrorene gedruckt wird.
- Verlauf der Änderungen ([#318](https://github.com/speedone/mietfuchs/issues/318)): Mietfuchs hält
  jede Änderung am Bestand fest, je Aktion eine Zeile mit Zeitpunkt und einem Satz („Wohnung
  gelöscht: EG links“), auch was beim Löschen mitgelöscht wird (Mietverhältnisse, Zähler, Ablesungen,
  Zahlungen). Die neue Seite „Verlauf“ unter „Einrichten“ zeigt die Änderungen des gewählten Objekts
  und die, die alle Objekte betreffen; aufgeklappt stehen die geänderten Felder mit altem und neuem
  Wert. Der Verlauf wird zwölf Monate aufbewahrt. Ins Backup kommt er nur, wenn Sie in den
  Einstellungen „Verlauf der Änderungen mitsichern“ wählen, denn er enthält auch gelöschte Angaben
  früherer Mieter.
- Rückgängig und Rücksprung im Verlauf ([#318](https://github.com/speedone/mietfuchs/issues/318)): Am obersten
  Eintrag der Seite „Verlauf“ nimmt „Rückgängig …“ die letzte Änderung zurück. An jedem älteren Eintrag kehren
  Sie zum Stand vor ihm zurück („Diese und alle späteren Änderungen zurücknehmen …“) oder zum Stand nach ihm
  („Nur die späteren Änderungen zurücknehmen …“); alles, was danach kam, wird dabei mit zurückgenommen, die
  neueste Änderung zuerst. Vorher zeigt eine Rückfrage, welche Einträge zurückgenommen werden. Der Rücksprung
  steht danach selbst im Verlauf und lässt sich genauso zurücknehmen; zurückgenommene Einträge sind
  gekennzeichnet. Nicht über einen Abschluss oder ein Wiederöffnen einer Abrechnung hinweg (dafür gibt es
  „Wieder öffnen“), nicht über das Einspielen eines Backups oder einer Vorversion und nicht vor das letzte
  Update; die Rückfrage sagt dann, warum, und wo der frühere Stand liegt. Einzelne Einträge mitten aus dem
  Verlauf nimmt Mietfuchs bewusst nicht heraus: Ein Rücksprung führt immer in einen Stand, den es so gab.
- Papierkorb für Belege ([#318](https://github.com/speedone/mietfuchs/issues/318)): Ein gelöschter Beleg und ein
  ersetztes Logo oder Briefpapier liegen im Ordner „papierkorb“ im Datenordner, bis der Verlauf sie nach zwölf
  Monaten nicht mehr nennt; ein Rücksprung holt sie zurück. Der Papierkorb kommt nicht ins Backup.
- Filter und Suche im Verlauf ([#318](https://github.com/speedone/mietfuchs/issues/318)): nur das gewählte
  Objekt oder alle, ein Bereich (Wohnungen und Mietverhältnisse, Kosten, Zähler, Zahlungen, Heizung, Belege,
  Abrechnung, Einstellungen), ein Zeitraum und eine Textsuche nach Namen und Beschreibungen. Was eine Aktion in
  mehreren Schritten schreibt (etwa Beleg hochladen und mit KI auswerten), steht als ein Eintrag da.
- Sicherungen in der Zeitachse des Verlaufs ([#318](https://github.com/speedone/mietfuchs/issues/318)): Die Seite
  „Verlauf“ zeigt zwischen den Änderungen auch die Sicherungen Ihrer Daten im Datenordner, als eigene Zeilen mit
  Zeitpunkt und Größe: „Wöchentliche Sicherung“, „Vor dem Update auf Version …“ und „Vor dem Einspielen eines
  Backups“. „Zu diesem Stand zurückkehren …“ zeigt vorher, wie viele Einträge ersetzt werden, welche
  Abrechnungen seither abgeschlossen wurden (Objekt und Jahr), welche Belege fehlen würden und welche
  Zustimmungen gelten; Ihre aktuellen Daten bleiben als `mietfuchs.sqlite.vor-restore` erhalten und stehen danach
  selbst in der Zeitachse, mit dem Zeitpunkt des Einspielens. Geht ein Rücksprung an einer Änderung nicht Schritt
  für Schritt (nach einem Update oder über ein eingespieltes Backup hinweg), liegt der Stand aber genau als
  Sicherung vor, nimmt Mietfuchs die Sicherung und sagt das in der Rückfrage. Über einen Abschluss hinweg führt
  dieser Weg nicht; dafür bleibt „Wieder öffnen“ auf der Seite Abrechnung. Die Karte „Automatische
  Vorversionen“ ist dafür aus den Einstellungen in den Verlauf gezogen; das ZIP-Backup bleibt in den
  Einstellungen. Sicherungen vor einem Update und vor dem Einspielen räumt Mietfuchs selbst auf: Es bleiben je
  Art die drei jüngsten und alle aus den letzten zwölf Monaten, die Sicherung, auf die der Hinweis nach einem
  Update zeigt, immer. Wie der Rücksprung holt auch das Einspielen einer Sicherung oder eines Backups keine
  widerrufene Zustimmung zurück (Übermittlung an einen KI-Dienst, Abfrage nach Updates); auf einem neuen Rechner
  gilt nach dem Einspielen eines Backups keine, Sie erteilen sie in den Einstellungen neu.
- Kontrollansicht auf der Seite Abrechnung ([#321](https://github.com/speedone/mietfuchs/issues/321)):
  Aufklappbar und nur am Bildschirm zeigt sie je Kostenposition alle Mieter und die Gründe des
  Vermieters nebeneinander, dazu eine Summe gegen den Rechnungsbetrag, die Kosten, Vorauszahlung und
  Saldo je Mieter und die Zeilen ohne eigene Kostenposition (etwa CO₂-Anteile) gesondert. Eine
  Differenz wird benannt. Es wird nichts neu gerechnet.
- Ableseformular zum Ausdrucken ([#320](https://github.com/speedone/mietfuchs/issues/320)):
  Auf der Seite „Zähler & Stände“ druckt „Ableseformular drucken“ ein Blatt mit allen Zählern des Objekts,
  gruppiert nach Hauptzähler, Wohnungen und Heizanlage. Je Zähler stehen Bezeichnung, Zählernummer, Art,
  Einheit und der letzte Stand mit Datum auf dem Blatt, dazu leere Felder für Datum, Stand und
  Unterschrift. Zähler, deren Eichfrist im laufenden oder im nächsten Jahr endet oder abgelaufen ist, sind
  gekennzeichnet. Fernablesbare Zähler und Heizkostenverteiler lassen sich weglassen, und das Blatt lässt
  sich auf eine Wohnung beschränken; im Fenster „Mieterwechsel“ druckt ein Knopf direkt das Blatt für die
  Zwischenablesung dieser Wohnung. Es wird nichts gespeichert.
- Automatische Vorversionen der Datenbank ([#318](https://github.com/speedone/mietfuchs/issues/318)):
  Mietfuchs prüft beim Start und danach einmal am Tag, ob die jüngste Kopie Ihrer Daten älter als
  sieben Tage ist, und legt dann eine neue an, im Datenordner unter `vorversionen`. Behalten werden die
  letzten vier. Haben Sie versehentlich etwas gelöscht, kehren Sie auf der Seite „Verlauf“ zur
  „Wöchentlichen Sicherung“ zurück; geprüft wird dabei wie beim Wiederherstellen
  eines Backups, und der bisherige Stand bleibt als `mietfuchs.sqlite.vor-restore` erhalten. Das
  geht auch, wenn sich die Datenbank nicht mehr öffnen lässt. Die Belege
  bleiben, wie sie sind; fehlt ein Beleg, auf den der eingespielte Stand verweist, nennt Mietfuchs ihn.
  Die Vorversionen kommen nicht ins Backup und ersetzen es nicht.
- Wer zweimal hintereinander ein Backup oder eine Vorversion einspielt, behält den Stand vor dem
  ersten Mal: Eine vorhandene `mietfuchs.sqlite.vor-restore` wird nicht mehr überschrieben, sondern
  mit Datum im Namen daneben gelegt.
- Gradtage beim Leerstand ([#314](https://github.com/speedone/mietfuchs/issues/314)): Teilt Ihre eigene
  Heizkostenabrechnung beim Wechsel nach Gradtagszahlen und steht eine Wohnung einen Teil der Heizperiode
  leer, ist sie selbst genutzt oder wurde ohne Zwischenablesung gewechselt, nennt der Rechenweg der
  Mieter dieser Wohnung den Betrag, der sich zeitanteilig ergäbe. Ein Hinweis nennt beide Beträge auch
  für den Leerstand, den Sie tragen, und sagt, dass eine abweichende Vereinbarung im Mietvertrag vorgeht
  (§ 9b Abs. 4 HeizkostenV). Dass der Leerstand wie ein Nutzerwechsel geteilt wird, ist eine Auslegung
  und steht so im Hinweis und im Lexikon. Bei zeitanteiliger Teilung nennt der bisherige Hinweis jetzt
  auch den Leerstand. Keine Zahl der Abrechnung ändert sich.
- Betriebsstrom beim Messdienst: Am Abzug des Betriebsstroms beim Allgemeinstrom ohne Verweis auf eine
  Heizposition geben Sie bei einer Heizung mit Messdienst an, ob der Betrag dem Messdienst gemeldet ist
  oder ob Sie ihn selbst tragen ([#270](https://github.com/speedone/mietfuchs/issues/270)). Tragen Sie ihn
  selbst, zählt die Steuerübersicht die ganze bezahlte Stromrechnung zu den Werbungskosten; vorher fehlte
  der Abzug dort. Die Abrechnung nennt dann in einem Hinweis, dass der Betriebsstrom in keiner Abrechnung
  an die Mieter steht. Keine Zahl der Abrechnung ändert sich, und ohne Angabe bleibt alles wie bisher.
- Die Abrechnung beginnt mit einem Anschreiben: Auf Seite 1 steht ein Brief nach DIN 5008 (Form B) mit
  Anschrift im Fensterfeld samt Rücksendeangabe, Datum, Betreff, Anrede, Text, Gruß und Unterschrift; danach
  folgt die Aufstellung. Falz- und Lochmarken lassen sich in den Druckeinstellungen dazuschalten.
  Jeder Text ist ein Baustein mit Vorgabe (Betreff, Anrede, Einleitung, Guthaben, Nachzahlung, ausgeglichen,
  Anpassung der Vorauszahlung, Belegeinsicht, Schluss, Gruß, Unterschrift) und lässt sich in einem
  Seitenfenster anpassen: für alle Objekte in den Einstellungen, abweichend je Objekt und einmalig je Mieter
  auf der Seite Abrechnung, mit Platzhaltern wie {Betrag} zum Anklicken, Vorschau und „Auf Vorgabe
  zurücksetzen“. Welcher Baustein erscheint, entscheidet Mietfuchs. Ein unbekannter Platzhalter wird nicht
  gespeichert. Die Vorgaben übernehmen die bisherigen Sätze wortgleich (bis auf den Monat der Anpassung,
  [#317](https://github.com/speedone/mietfuchs/issues/317)); eine schon abgeschlossene Abrechnung
  druckt sich wie bisher, ohne Anschreiben. Mit dem Abschluss friert das Anschreiben ein, eine spätere Änderung der Vorlage
  ändert nicht, was zugestellt wurde ([#415](https://github.com/speedone/mietfuchs/issues/415)).
- Die Anpassung der Vorauszahlung nach § 560 Abs. 4 BGB wählen Sie je Mieter: keine, den Vorschlag von
  Mietfuchs oder einen eigenen Betrag; liegt er über dem Vorschlag, weist Mietfuchs auf die angemessene Höhe
  hin. Die Vorgabe steht in den Einstellungen und ersetzt das Häkchen „Neue Vorauszahlung vorschlagen“, dessen
  Stand übernommen wird ([#415](https://github.com/speedone/mietfuchs/issues/415)).
- Das Anschreiben ist abschaltbar ([#415](https://github.com/speedone/mietfuchs/issues/415)): „Anschreiben
  mitdrucken“ steht als Vorgabe in der Vorlage unter „Einstellungen“, weicht je Objekt in dessen Vorlage ab
  und lässt sich beim Drucken für den einen Druck umschalten. Ohne Anschreiben beginnt die Aufstellung mit
  Absender, Rücksendeangabe und Anschrift im Fensterfeld, Datum und dem Betreff als Überschrift; Ergebnis mit
  Zahlungsfrist und Konto, die Anpassung der Vorauszahlung und die Belegeinsicht stehen dann unter der
  Tabelle, mit denselben Texten wie im Anschreiben.
- Anschrift und Kontakt des Vermieters ([#415](https://github.com/speedone/mietfuchs/issues/415)): In den
  Einstellungen und abweichend je Objekt tragen Sie Ihre Anschrift und auf Wunsch Telefon oder E-Mail ein.
  Rücksendeangabe und Briefkopf nennen dann Ihre Anschrift statt der Adresse des Objekts. Die neue
  Druckeinstellung „Fußzeile mit Kontakt und Bank“ druckt Name, Anschrift, Kontakt und IBAN unten auf das
  Anschreiben und auf jede Seite der Aufstellung. Mit dem Abschluss friert beides ein.
- Anrede je Mietverhältnis ([#415](https://github.com/speedone/mietfuchs/issues/415)): „Anrede im Brief“ in
  den weiteren Angaben eines Mietverhältnisses, etwa „Sehr geehrte Frau Becker“; das Komma ergänzt Mietfuchs.
  Der neue Platzhalter {Anrede} setzt sie ein und ist die Vorgabe des Bausteins Anrede; ohne Eintrag bleibt
  es bei „Guten Tag {Name},“.
- Jede Seite der Aufstellung trägt im Druck unten Abrechnung, Objekt und Wohnung, damit sich lose
  Blätter zuordnen lassen (Safari druckt den Vermerk einmal am Ende der Aufstellung, weil es nichts je Seite
  wiederholt); beim Druck einer einzelnen Abrechnung steht dazu „Seite x von y“ im Rand (in Chrome und Edge; ein
  Browser ohne diese Druckfunktion, etwa Safari oder Firefox, lässt nur die Seitenzahl weg)
  ([#415](https://github.com/speedone/mietfuchs/issues/415)).
- Eigene Anschreiben je Mieter gehören jetzt fest zu Objekt und Zeitraum: Wechselt ein Mietverhältnis in ein
  anderes Objekt oder ändert sich der Abrechnungszeitraum oder die Heizperiode, entfallen die offenen; die
  Vorschau des Wechsels sagt das vorher. Abgeschlossene bleiben eingefroren
  ([#415](https://github.com/speedone/mietfuchs/issues/415)).
- Logo und eigenes Briefpapier für die Abrechnung ([#415](https://github.com/speedone/mietfuchs/issues/415)):
  In den Einstellungen unter „Logo und Briefpapier“ wählen Sie ein Logo (PNG, JPG oder SVG, höchstens 2 MB),
  das oben rechts im Briefkopf steht, und ein Briefpapier (Bild oder eine PDF mit einer Seite, höchstens
  10 MB) als Hintergrund der ersten Seite; für die Folgeseiten dasselbe, ein zweites oder keines (unter
  mitgedruckten Belegkopien liegt keines). Ein SVG wandelt Mietfuchs beim Auswählen in ein Bild um. Die
  Ränder des Textbereichs lassen sich einstellen, damit Kopf und Fuß des Briefpapiers frei bleiben; das
  Anschriftfeld für Fensterumschläge bleibt an seinem Platz, und die Vorschau zeigt seinen Rahmen. Mit
  Briefpapier entfallen der Absender oben und die Fußzeile von Mietfuchs, und gedruckt wird ohne
  Seitenrand, damit das Briefpapier bis an die Blattkante reicht (die Seitenzahl im Rand entfällt dann).
  Ein Objekt kann eine eigene Gestaltung haben (Seite Abrechnung, Karte „Anschreiben“). Die Dateien liegen
  im Datenordner unter `briefpapier` und kommen mit ins Backup; eine automatische Vorversion enthält nur die
  Datenbank, ein seither ersetztes Logo oder Briefpapier fehlt nach ihrem Einspielen. Fehlt eine Datei, nennt die
  Seite Abrechnung das und druckt ohne sie. Der Rand oben geht bis 70 mm. Ein Browser, der die Ränder nicht je
  Druckseite unterscheiden kann (etwa Safari oder ein Chrome älter als Version 130), druckt ohne Briefpapier, weil der
  Text der Folgeseiten sonst im Kopf oder Fuß des Papiers stünde; die Seite Abrechnung und das Fenster „Drucken“
  sagen es, ein aktuelles Chrome, Edge und Firefox drucken es. Eine vor diesem
  Anschreiben abgeschlossene Abrechnung druckt weiter wie damals, ohne Logo und Briefpapier.
- Verbilligte Vermietung nach § 21 Abs. 2 EStG ([#257](https://github.com/speedone/mietfuchs/issues/257)):
  Vermieten Sie eine Wohnung günstiger als üblich, etwa an Angehörige, tragen Sie auf der Seite Steuer in
  der neuen Karte „Verbilligte Vermietung“ die ortsübliche Warmmiete der Wohnung ein, mit Quelle und
  Datum (Kaltmiete laut Mietspiegel zuzüglich der umlagefähigen Kosten, auch der, die der Mieter direkt
  an Versorger zahlt). Die Steuerübersicht zeigt dann je Mietverhältnis die Quote aus vereinbarter
  Kaltmiete und gezahlten Umlagen. Unter 50 % kürzt sie die Werbungskosten dieser Wohnung auf den
  entgeltlichen Teil, mit Rechenweg und eigener Spalte „unentgeltlich“; von 50 bis unter 66 % nennt sie
  nur die Totalüberschussprognose, ab 66 % gilt die Vermietung als entgeltlich. Für 2012 bis 2020 gilt
  die frühere Grenze von 66 %. Was der Mieter unmittelbar an Dritte zahlt (eigener Gas- oder
  Wärmevertrag, Müll direkt an die Gemeinde), tragen Sie in derselben Karte am Mietverhältnis als Betrag
  im Monat ein; es zählt zum Entgelt, nicht zu Ihren Werbungskosten. Ein Abzug des Betriebsstroms, der
  dem Messdienst gemeldet ist, wird mitgekürzt. Ohne Eintrag ändert sich keine Zahl. Neuer Begriff im
  Lexikon.
- Nutzungswechsel einer Einheit im Jahr: Unter Stammdaten tragen Sie bei der Wohnung unter
  „Nutzungswechsel“ ein, ab welchem Tag sie vermietet, selbstgenutzt oder nicht beteiligt ist, etwa wenn
  Sie einziehen oder Ihre Wohnung zum ersten Mal vermieten. Die Abrechnung rechnet jeden Abschnitt nach
  seinen Tagen: Eigenanteil, Leerstand, Verteilbasis, Verbrauch und in der eigenen Heizkostenabrechnung
  der Nutzerwechsel nach § 9b HeizkostenV; ein Wechsel nur zwischen Leerstand, Eigennutzung und „nicht
  beteiligt“ braucht dort keine Zwischenablesung; ist dort trotzdem weit daneben abgelesen, teilt Mietfuchs
  diesen Verbrauch zwischen Ihren Zeiten nach § 9b Abs. 3, ohne Rückfrage. Ein Mietverhältnis in einer Zeit, in der die Wohnung nicht
  vermietet ist, meldet die Abrechnung; liegt es ganz in einer solchen Zeit, steht es unter „Ohne
  Abrechnung“, mit den Vorauszahlungen, die keine Abrechnung anrechnet. Liegt eine Einheit einen Teil des Jahres außerhalb der
  Abrechnungseinheit, verteilt Mietfuchs Fläche, Einheiten und Gemeinschaft je Abschnitt. Die
  Steuerübersicht teilt privat und abziehbar nach den Tagen der Eigennutzung, auch die selbstgenutzte
  Fläche; ein Hinweis nennt, was beim Leerstand nach einer Eigennutzung zu belegen ist. Ohne
  eingetragenen Wechsel ändert sich keine Zahl.
  ([#259](https://github.com/speedone/mietfuchs/issues/259))

### Geändert

- Stammdaten mit vielen Mieterwechseln: Die Liste der Mietverhältnisse zeigt oben die laufenden und künftigen,
  die beendeten stehen darunter eingeklappt unter „Frühere Mietverhältnisse (N)“, das zuletzt beendete zuerst.
  Maßgeblich ist der heutige Tag. „Hier beheben →“ zu einem früheren Mietverhältnis klappt den Abschnitt auf und
  führt zur Zeile.
- „Zu prüfen“ auf der Seite Abrechnung fasst denselben Hinweis bei mehreren Mietern in einem Kasten zusammen,
  etwa „Rückstand im Mietkonto“ oder „Anschrift nach dem Auszug fehlt“: Titel und gemeinsamer Text stehen einmal,
  darunter je Mieter Name, die eigenen Sätze mit allen Beträgen und „Hier beheben →“. Zusammengefasst wird nur,
  was sich allein in Name, Wohnung und Zahlen unterscheidet; kein Wort und kein Betrag fällt weg.
- Belegordner und Posteingang gegliedert: Mit „Belege aller Jahre zeigen“ steht jedes Jahr in einem eigenen,
  eingeklappten Abschnitt mit der Zahl seiner Belege und der Positionen ohne Beleg; aufgeklappt ist das in der
  Seitenleiste gewählte Jahr, bei einer Suche jedes Jahr mit Treffern. Der Posteingang zeigt die neuesten 20 Belege,
  darunter holt „Ältere anzeigen“ jeweils 20 weitere.
- Der Rechenweg der Abrechnung legt seine Zahlenformate einmal an, statt sie für jede Zahl neu zu bauen. Die Abrechnung
  und die Steuer rechnen dadurch schneller; jede Zahl und jeder Text bleibt gleich.
- Die Seitenleiste verspricht nicht mehr pauschal, dass alle Daten auf diesem Rechner bleiben (bei Docker oder einem Server im Heimnetz liegen sie auf dem Server). Die Karte „Daten & Sicherung“ nennt stattdessen den Datenordner und sagt genau, was nach außen geht: Belege nur mit Ihrer Zustimmung an einen externen KI-Dienst, bei eingeschalteter Update-Prüfung die Frage nach der neuesten Version bei GitHub.
- Das gedruckte PDF der Nebenkostenabrechnung folgt DIN 5008 ([#415](https://github.com/speedone/mietfuchs/issues/415)):
  Anschreiben und Aufstellung haben dieselben Ränder (links 25 mm, rechts 20 mm). Rechts neben dem Anschriftfeld
  steht ein Informationsblock mit Ansprechpartner, Telefon, E-Mail sowie Ort und Datum aus den Angaben unter
  „Einstellungen“ bzw. beim Objekt. Die Aufstellung beginnt mit einem Kopf aus Mieter, Mietobjekt, Wohnung,
  Wohnfläche, Abrechnungszeitraum (bei Ein- oder Auszug dazu Ihr Nutzungszeitraum) und Personen; der Zeitraum steht
  nicht mehr zusätzlich im Ergebniskasten und im Satz „Abgerechnet werden die Kosten …“. Der Fuß jeder Seite nennt
  Abrechnung, Objekt und Wohnung, darunter rechts „Seite x von y“, nicht mehr den Namen des Mieters; Kontakt und
  Bank stehen nur noch im Fuß des Anschreibens. Der Lohnanteil nach § 35a EStG ist eine Tabelle mit Leistung,
  Gesamtbetrag, Lohnanteil und Ihrem Anteil. Die Lage der Wohnung („EG links“) steht nicht mehr in der Anschrift,
  sondern in Betreff und Kopf. Ohne eingetragene Anrede weist das Fenster „Anschreiben bearbeiten“ darauf hin, wo
  eine persönliche Anrede eingetragen wird. Abgeschlossene Abrechnungen behalten ihre eingefrorenen Texte und Zahlen;
  keine Zahl ändert sich.
- Seite Abrechnung neu geordnet, in drei Zonen statt vieler Karten vor der ersten Zahl: eine Kopfzeile mit Stand und
  Frist, dem einen Knopf des Zustands (abschließen bzw. Versanddatum und „Wieder öffnen …“), „🖨 Drucken / PDF“ und
  „Mehr“ (Anschreiben und Briefpapier des Objekts, Export als JSON oder CSV); „Zu prüfen“ mit allen Fehlern, Warnungen
  und Hinweisen mit Betrag oder Kürzung offen, die übrigen Hinweise in einer Zeile; die Übersicht mit den Kennzahlen und einer
  Tabelle je Mieter, in der auch die Mietverhältnisse ohne Abrechnung mit ihrem Grund stehen; unten die Karte
  „Kontrolle“ mit Kontrollansicht, Vermieteranteil und Rechtsstand. Brief und Aufstellung eines Mieters zeigt
  „Ansehen“ über die ganze Breite, mit Blättern zum vorigen und nächsten Mieter, „Anschreiben bearbeiten“, „Drucken“
  und einem Schalter „Rechenweg zeigen“ statt eines Knopfs je Zeile. Die Häkchen zum Druck stehen im Fenster
  „Drucken“, das auch wählt, ob alle Mieter oder einer gedruckt werden, und vor dem Druck nennt, was zu prüfen ist.
  Gedruckt wird genau wie vorher.
- Die Karte „Heizung nach § 43 GModG“ nennt im ersten Satz, wann ein Neubau unter die hälftige Teilung
  fällt (erstmals genutzt bis 31.12.2029, nicht bei Bauantrag, Antrag auf Zustimmung oder Bauanzeige vor
  dem 13.05.2026) und dass sie nach einem Einbau wegen eines irreparablen Ausfalls der bisherigen Heizung
  je nach Zeitpunkt zwölf Monate lang entfällt. Vorher las sich der Satz, als gälte sie für jeden Neubau.
- Objekte anlegen und bearbeiten sehen gleich aus: Das Fenster „Neues Objekt“ hat dieselben Felder,
  dieselbe Reihenfolge und dieselbe Breite wie „Objekt bearbeiten“, also auch Bundesland, Kabel- oder
  Antennenanlage, angespannten Wohnungsmarkt und abweichenden Vermieter. Leer gelassen gilt wie bisher
  jeweils die Voreinstellung. Angelegt wird in den Stammdaten in der neuen Karte „Weitere Objekte“ mit
  „+ Objekt anlegen“, nicht mehr oben rechts auf der Seite; die Karte listet Ihre übrigen Objekte zum
  Wechseln. Ab zwei Objekten steht zusätzlich ein „+“ neben der Auswahl des Objekts in der Seitenleiste.
- Oben in der Aufstellung steht ein Ergebniskasten mit Zeitraum, Ihren Kosten, Ihren Vorauszahlungen,
  Nachzahlung oder Guthaben und Zahlungsfrist. Die Nachzahlung steht neutral fett statt rot; geht die Abrechnung
  genau auf, steht „ausgeglichen“ statt „Guthaben von 0,00 €“. Unter der
  Anschrift wiederholt die Kopfzeile Name und Wohnung nicht mehr
  ([#415](https://github.com/speedone/mietfuchs/issues/415)).

### Behoben

- Der Belegordner brachte mit vielen Belegen den Tab zum Absturz und den Rechner an seine Grenze, sobald
  „Belege aller Jahre zeigen“ oder „Belege aller Objekte zeigen“ angehakt war (in allen bisherigen Versionen mit
  Belegordner). Jedes Vorschaubild startete sofort ein eigenes pdf.js mit eigenem Hintergrundprozess, auch weit
  unterhalb des sichtbaren Bereichs. Jetzt teilen sich alle Vorschauen einen Hintergrundprozess, es werden höchstens
  zwei zugleich gerendert, und ein Vorschaubild entsteht erst, wenn es in die Nähe des sichtbaren Bereichs kommt.
  Dasselbe gilt für die Belegkopien im Druck der Abrechnung und die Belegmappe (dort ohne Rücksicht auf die
  Sichtbarkeit, denn sie brauchen alle Seiten).
- Der Hinweis „Sicherung vor dem Update angelegt“ wurde mitgedruckt und erzeugte im PDF der Abrechnung eine leere
  Seite; Hinweise der Datenbank werden nicht mehr gedruckt ([#415](https://github.com/speedone/mietfuchs/issues/415)).
- Ein Kesseltausch machte aus einer Heizanlage, die alle Wohnungen versorgt, eine feste Liste der Wohnungen vom
  Tag des Tauschs, bei der alten wie bei der neuen Anlage (seit dem Kesseltausch in Version 0.11.0). Ums Geld geht
  es bei der eigenen Heizkostenabrechnung nach der Heizkostenverordnung: Eine danach angelegte Wohnung hing an keiner
  Heizanlage, trug keinen Anteil an deren Heizkosten, und die übrigen Nutzer trugen ihn. Mit freien Schlüsseln
  verteilt die Abrechnung wie bisher nach ihrer eigenen Basis. Jetzt bleibt „alle Wohnungen“ nach dem Tausch
  erhalten, samt beheizter Fläche und umbautem Raum. Ob eine vorhandene Liste vom Tausch oder von Ihnen stammt,
  lässt sich nicht unterscheiden; Mietfuchs ändert sie deshalb nicht, sondern warnt bei eigener Heizkostenabrechnung
  nach einem Kesseltausch, wenn eine Wohnung mit Fläche an keiner Heizanlage hängt, auch eine leere. Nehmen Sie die
  Wohnung dann auf der Seite Heizkosten unter „Heizanlage ändern“ in die Liste auf ([#445](https://github.com/speedone/mietfuchs/issues/445)).
- Endet eine getrennt abgerechnete Heizperiode im Abrechnungszeitraum und die getrennte Heizkostenabrechnung
  danach, enthält der Vorschlag zur Anpassung der Vorauszahlung keine Heizkosten. Er hieß trotzdem
  „monatliche Nebenkostenvorauszahlung“ statt „monatliche Vorauszahlung für die übrigen Nebenkosten (ohne Heizung)“
  (seit 0.11.0). Die Übernahme in
  die Staffel lehnt einen solchen Betrag ab, wenn danach keine eigene Heizvorauszahlung besteht, statt die ganze
  Vorauszahlung durch die ohne Heizung zu ersetzen
  ([#317](https://github.com/speedone/mietfuchs/issues/317), [#446](https://github.com/speedone/mietfuchs/issues/446)).
- Spielen Sie ein Backup mit einer db.json zweimal ein, bleibt die Sicherheitskopie vom ersten Mal
  erhalten: Eine vorhandene `db.json.vor-restore` wird mit Datum beiseitegelegt statt überschrieben, wie
  schon die Sicherung der Datenbank.
- Wird das Herunterladen eines Backups abgebrochen, räumt Mietfuchs den liegengebliebenen Schnappschuss
  der Datenbank (`mietfuchs.sqlite.<Kennung>.backup`, samt Beidateien) beim nächsten Start aus dem Datenordner.

### Sicherheit

- Abhängigkeiten des Servers mit Sicherheitskorrekturen angehoben: multer 2.5.0 (Hochladen von Belegen) und
  body-parser 2.4.0. Dazu undici 8.12.3, das nur die Tests des Clients nutzen.

## [0.12.0] – 2026-10-22

### Hinzugefügt

- Nicht vereinbarte Betriebskosten trägt der Vermieter ([#258](https://github.com/speedone/mietfuchs/issues/258)):
  Nehmen Sie im Kostenformular eine Wohnung aus der Verteilung, fragt Mietfuchs, warum sie die Kosten
  nicht trägt. Steht eine Kostenart nicht im Mietvertrag, tragen Sie den Anteil dieses Mieters selbst;
  die übrigen Mieter zahlen deshalb nie mehr. Hat eine Wohnung mehrere Mietverhältnisse, wählen Sie
  das betroffene aus. Über „Ein Mieter trägt das laut Mietvertrag nicht …“ nennen Sie solche Mieter
  auch ohne Umweg. Bei „Sonstige Betriebskosten“ fragt das Formular je Mieter, ob der Vertrag die Kosten
  nennt. Bestehende Positionen „Sonstige Betriebskosten“ zeigen deshalb einen Hinweis, bis Sie je
  Mieter beantwortet haben, ob der Mietvertrag ihn nennt; die Beträge ändern sich dadurch nicht. Für
  die Heizung verweist das Formular auf die Inklusivmiete. Beim Übernehmen aus dem Vorjahr fragt die
  Vorschau bei einem neuen Mieter nach dessen Vertrag.
- Anteil im Ein- und Auszugsmonat im Formular des Mietverhältnisses: Unter Kaltmiete,
  Vorauszahlung, Heizvorauszahlung und Pauschale steht bei einem Einzug oder Auszug mitten im Monat,
  wie viele Tage dieses Monats zählen und welcher Betrag daraus wird, etwa „Einzug am 15.10.2026: Im
  Oktober 2026 zählen 17 von 31 Tagen, also 82,26 € statt 150,00 €.“ Die Staffel nennt weiterhin nur
  Monate, denn Mieterhöhungen und Anpassungen der Vorauszahlung gelten ab einem Monatsbeginn; gerechnet
  wurde der angebrochene Monat schon vorher anteilig. Die Beträge sind dieselben wie in Abrechnung und
  Mietkonto.
- Bundesland am Objekt, für Fristen und Feiertage: In den Stammdaten tragen Sie unter „Bundesland (für
  Fristen und Feiertage)“ ein, in welchem Land das Objekt liegt. Ohne Angabe gelten nur die
  Feiertage, die in allen Ländern gelten. Feiertage, die nur in einzelnen Gemeinden gelten (Mariä
  Himmelfahrt in Teilen Bayerns, das Augsburger Friedensfest, Fronleichnam in Teilen Sachsens und
  Thüringens), nennt die Karte, zählt sie aber nicht mit. Das Mietkonto sagt im laufenden Jahr, bis
  wann die Miete des Monats zu zahlen ist: am dritten Werktag, ohne Samstag (§ 556b Abs. 1 BGB, BGH
  VIII ZR 129/09), sofern der Mietvertrag nichts anderes bestimmt; verschiebt ein Feiertag einzelner
  Gemeinden die Frist, steht das dabei. Gestrichelte Monate heißen dort jetzt „zählen noch nicht als
  Rückstand“ statt „noch nicht fällig“. Die
  Berechnung des Rückstands ändert sich dadurch nicht. Darunter liegen zwei
  geprüfte Bausteine für künftige Fristen: die gesetzlichen Feiertage der 16 Länder ab 1995 und das
  Fristende am nächsten Werktag nach § 193 BGB. Regeln und Feiertage stehen im Rechtsregister, jede
  Fassung mit Fundstelle; der Rechtsstand ist jetzt der 15.10.2026
  ([#290](https://github.com/speedone/mietfuchs/issues/290)).
- „Bezahlt am (für die Steuer)“ an der Kostenposition: Wer eine Rechnung in einem anderen Jahr
  bezahlt hat als im Jahr ihrer Abrechnung, etwa eine Nachzahlung im Folgejahr oder eine
  Versicherung, die schon im Dezember für das nächste Jahr gezahlt wurde, trägt das Datum unter
  „Weitere Angaben“ ein. Die Steuerübersicht und die Belege für die Steuer stellen die Position dann
  in das Jahr der Zahlung (§ 11 Abs. 2 EStG), auch über Abrechnungsjahre hinweg; der private Teil
  kommt weiter aus der Abrechnung ihres Zeitraums. Das Datum steht für die ganze Position und geht
  einem angegebenen Jahr der Zahlung vor. Ändert es das Steuerjahr, widerspricht es dem Jahr der
  Zahlung oder liegt es weit außerhalb des Zeitraums, fragt Mietfuchs vor dem Speichern nach. Bei
  Hausgeld laut Gemeinschaftsabrechnung gibt es kein Datum, sondern einen Hinweis; bei Abschlägen
  bleibt das Feld leer. Um den Jahreswechsel weist Mietfuchs auf die Zehn-Tage-Regel hin, bei der
  Grundsteuer nicht. Die Belegbuchung trägt das Rechnungsdatum nicht als Zahlungsdatum ein. Ohne
  Datum ändert sich keine Zahl, und die Abrechnung an die Mieter liest das Datum nie
  ([#255](https://github.com/speedone/mietfuchs/issues/255)).
- Die Steuerübersicht zeigt, was zwischen den Jahren verschoben ist: Positionen aus der Abrechnung
  eines anderen Jahres, die in diesem Jahr bezahlt sind, mit Herkunft und Grund (Zahlungsdatum,
  angegebenes Jahr der Zahlung oder Stromrechnung), und umgekehrt die Positionen der Abrechnung
  dieses Jahres, die in einem anderen Steuerjahr stehen. Liegt ein Zahlungsdatum weit außerhalb des
  Abrechnungszeitraums, etwa nach einem Wechsel des Zeitraums, bittet sie um Prüfung. Ein ruhiger
  Satz nennt, wie viele Positionen ohne Angabe im Jahr ihrer Abrechnung stehen. Die Übersicht in den
  Belegen für die Steuer hat dazu die Spalte „Jahr der Zahlung“. Keine Zahl ändert sich
  ([#255](https://github.com/speedone/mietfuchs/issues/255)).

- Zahlungen im Mietkonto haben eine Art: „Miete“ (Voreinstellung) oder „Nachzahlung oder Guthaben
  aus der Abrechnung“, ein ausgezahltes Guthaben mit Minus. Das Mietkonto verteilt nur die Miete auf
  die Monate und führt Nachzahlungen und Guthaben gesondert, auch für Mieter, die schon ausgezogen
  sind; vorher ließ ein im Juni erstattetes Guthaben den Dezember offen stehen, und eine Nachzahlung
  erschien als Überzahlung. Die Steuerübersicht zählt beide Arten weiter als Zufluss und nennt
  Nachzahlungen und Erstattungen aus der Nebenkostenabrechnung zusätzlich gesondert: den Zufluss
  ohne Abrechnung für die Zeilen der Mieten und Umlagen und den Saldo, für 2023 bis 2025 mit Zeile 21
  der Anlage V; beide ergeben zusammen den Zufluss. Bisher erfasste Zahlungen bleiben Miete, keine Zahl
  ändert sich; ein früher als Miete erfasstes Guthaben oder eine Nachzahlung stellen Sie in der Liste
  der Zahlungseingänge unter „Art“ auf „Abrechnung“ um. Ein mit der Miete verrechnetes Guthaben
  tragen Sie als volle Miete und das Guthaben mit Minus als Abrechnung ein
  ([#280](https://github.com/speedone/mietfuchs/issues/280)).
- Vor jedem Release und einmal die Woche prüft ein Browserlauf jede Seite in Chromium, Firefox und
  WebKit (Safari), am Rechner und am Handy, hell und dunkel: keine Fehler in der Konsole, keine Seite
  breiter als der Bildschirm, Barrierefreiheit mit axe-core, dazu Seitenfenster, Monatsfeld,
  Begriffserklärung, Fehlermeldungen und die Navigation am Handy per Tastatur. Ohne ihn wird beim Tag
  nichts ans Release gehängt ([#340](https://github.com/speedone/mietfuchs/issues/340)).
- Musterseite für die Entwicklung: Unter `?muster` (dunkel mit `?muster=dunkel`) zeigt Mietfuchs alle Bausteine der
  Oberfläche mit festen Werten, ohne Bestand. Der Browserlauf prüft sie wie jede Seite, und `npm run screenshots`
  fotografiert sie hell und dunkel ([#346](https://github.com/speedone/mietfuchs/issues/346)).

### Geändert

- Die Karte „Objekt“ in den Stammdaten zeigt die Angaben nur noch an, übersichtlich in zwei Spalten,
  auch was fehlt („nicht angegeben“) und ob Vermieter und Bankverbindung aus den Einstellungen kommen.
  Bearbeitet wird über „Bearbeiten“ im Seitenfenster, wie bei Wohnungen und Mietverhältnissen;
  „+ Weiteres Objekt anlegen“ steht jetzt oben rechts auf der Seite. Eine gespeicherte IBAN, die
  vermutlich falsch eingetragen ist, nennt schon die Karte.
- Heizkosten: Der Hinweis zu den CO₂-Kosten sagt in einem Satz, was zu tun ist (die Rechnung als
  Lieferung eintragen). Der Weg von Hand steht eingeklappt darunter und nur noch, wenn niemand die
  Heizkosten abrechnet („Niemand“); bei der eigenen Heizkostenabrechnung passt er nicht
  ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Kontraste: Leere Monatskacheln im Mietkonto sind nicht mehr abgedunkelt (Schrift jetzt über 4,5:1), und
  die Vorjahresbalken samt Legende im Kostenvergleich heben sich im hellen wie im dunklen Design
  mindestens 3:1 von der Karte ab ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Neue, ruhigere Gestaltung: neutrale graue Flächen, weiße Karten mit feiner Linie und eine helle
  Seitenleiste, in der der gewählte Menüpunkt hell getönt hervorsteht. Indigo bleibt für das, womit
  Sie etwas tun: den Hauptknopf, Links, den Fortschritt und den Fokusrahmen. Es gibt nur noch drei
  Arten von Knöpfen (Hauptknopf, Knopf mit Rahmen, roter Knopf zum Löschen), Feldbeschriftungen
  stehen fett in Textfarbe, und das dunkle Design ist fast schwarz. Summen- und Rechenwegzeilen der
  Abrechnung heben sich im Dunkeln deutlicher ab. Am Handy stehen in Staffeln (etwa „Personenzahl
  gültig ab“) die Felder auf einer Höhe, auch wenn eine Beschriftung umbricht, und die Knöpfe unten
  im Seitenfenster teilen sich die Breite ohne den Hinweis auf Tastenkürzel. Gedruckt wird wie
  bisher hell ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Am Handy (schmaler als 900 Bildpunkte) steht die Navigation nicht mehr als hoher Block über jeder
  Seite. Oben bleibt ein schmaler Kopf mit der Seite und „Objekt · Jahr“; ☰ öffnet das Menü von
  links mit allen Seiten, Objekt, Jahr und Design, ⇅ springt dort direkt zur Wahl von Objekt und
  Jahr. Unten liegt eine Leiste mit Cockpit, Erfassen, Zähler, Stammdaten und „Mehr“. Die Listen
  der Wohnungen, Mietverhältnisse, Zähler, Kosten und Zahlungen erscheinen am Handy als Karten statt
  als Tabelle zum seitlichen Wischen; in der Abrechnung und im Kostenvergleich bleibt beim Wischen
  die erste Spalte stehen. Am Rechner ändert sich nichts
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Mietfuchs steht ab dieser Version unter der GNU Affero General Public License, Version 3
  (AGPL-3.0), statt unter der MIT-Lizenz. Für Vermieter, die Mietfuchs auf dem eigenen Rechner
  nutzen, ändert sich nichts. Wer eine veränderte Fassung weitergibt oder als Online-Dienst
  anbietet, muss ihren Quellcode unter derselben Lizenz offenlegen. Versionen bis 0.11.3 bleiben
  unter der MIT-Lizenz.

- Das Versanddatum einer abgeschlossenen Abrechnung wird erst mit „Speichern“ übernommen; vorher
  stand schon ein verklicktes Datum im Kalender fest, und an ihm hängt die Frist nach § 556 Abs. 3
  BGB. „Verwerfen“ stellt das gespeicherte Datum wieder her, und wer mit einem ungespeicherten
  Datum Jahr oder Objekt wechselt, wird vorher gefragt, ebenso beim Wechsel zwischen Betriebs- und
  Heizkostenabrechnung. Nach demselben Muster speichern die beiden Druckeinstellungen auf der
  Abrechnung (Vorschlag zur Vorauszahlung, Belegkopien) und der Schalter für die Update-Prüfung in
  den Einstellungen erst mit „Speichern“, ebenso auf der Seite Heizkosten die Karten „Ausnahmen und
  Vereinbarungen“ (ein „Speichern“ für die ganze Karte) und „Betriebsstrom der Heizung“ sowie die
  Verknüpfung einer Position mit ihrer Lieferung, im Belegordner Objekt und Jahr eines Belegs im
  Posteingang und das Zuordnen eines Belegs zu einer Position, und in der Auswertung eines Belegs das
  Jahr der Buchung (bis es gespeichert ist, gibt es dort weder Vorschau noch Buchung). Die
  Schaltflächen nennen für Vorleser zuerst ihren sichtbaren Text, also auch „Speichert …“
  ([#309](https://github.com/speedone/mietfuchs/issues/309)).
- Wer mit einer angefangenen Eingabe die Seite wechselt, über die Seitenleiste, das Menüblatt oder
  die untere Leiste am Handy, wird vorher gefragt („Ungespeicherte Änderungen verwerfen?“); vorher
  war die Eingabe still weg. Ebenso fragt der Browser, wenn Sie den Tab mit offener Eingabe
  schließen oder neu laden. Das gilt auch für Sprünge aus einer Seite wie „Hier beheben →“ und für das
  Blatt „CO₂-Angaben für den Messdienst“, und für Seitenfenster, Eingaben auf der Seite wie die
  Ablesung, die Karten auf der Seite Heizkosten, „Betrag prüfen“ im Belegordner und die Entscheidungen in
  einer Belegauswertung. Nach dem Speichern fragt nichts mehr nach
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).

- Rückfragen („Zahlung löschen?“, „Ungespeicherte Änderungen verwerfen?“) liegen jetzt als echtes
  Dialogfenster über allem, auch über dem Menü am Handy: Das Menü bleibt dafür offen, und nach
  „Abbrechen“ stehen Sie wieder dort, wo Sie waren. Enter wirkt auf den Knopf, auf dem der Fokus steht
  (bei „Löschen“ und „Verwerfen“ zuerst „Abbrechen“), Esc und ein Klick daneben brechen ab, und
  Vorleser nennen die Rückfrage mit ihrer Frage und ihrem Satz dazu (Befund H1 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Seitenfenster (Wohnung, Mietverhältnis, Zähler, Kosten, Zahlung, Heizung und die übrigen) fragen
  „Änderungen verwerfen?“, bevor sie Ihre Eingaben verwerfen: bei Esc, beim ✕, bei „Abbrechen“ und bei
  einem Klick daneben. Ohne Änderung schließen sie sofort wie bisher, und ein Seitenwechsel fragt bei
  einem unveränderten Fenster nicht mehr nach. Solange ein Seitenfenster offen ist, ist der Rest der
  Seite gesperrt: Tab wandert durch das Fenster und die Leiste des Browsers, aber nicht mehr in die
  Seite dahinter, und nach dem Schließen steht der Fokus wieder auf dem Knopf, der es geöffnet hat (Befund M4 aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Fehler beim Speichern stehen jetzt an dem Feld, das sie betreffen, und zusätzlich in einer
  Sammelmeldung „Bitte prüfen Sie N Angaben“, deren Zeilen zum Feld führen. Im Seitenfenster steht sie
  im festen Fuß über den Knöpfen und ist damit immer zu sehen, auch wenn das Fenster nach unten gerollt
  ist; in einer Karte oben in der Karte. Statt eines Satzes für mehrere Felder („Bitte Mieter, Wohnung
  und Einzugsdatum prüfen.“) nennt jede Zeile ihr Feld. Vorleser hören die Meldung sofort, das Feld ist
  als fehlerhaft markiert, und beim Ändern des Felds verschwindet die Meldung. Pflichtfelder tragen ein
  Sternchen, erklärt durch „* Pflichtangabe“ über den Feldern; beim Öffnen ist kein leeres Feld rot.
  Umgestellt sind die Seitenfenster für Wohnung, Mietverhältnis,
  Zähler, Kostenposition, Zahlung, Heizung und eigene Heizkostenabrechnung, die Ablesung auf der Seite
  Zähler, die Karten auf der Seite Heizkosten, die Karte „Objekt“ und „Vermieter & Zahlung“. Schlägt
  das Löschen fehl, steht der Grund als Mitteilung da, die acht Sekunden stehen bleibt, statt oben auf
  der Seite außerhalb des Bildes (Befunde H3 und M5 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Jahresfelder blättern: Neben „Geeicht bis Ende (Jahr)“ am Zähler und „Jahr der Zahlung (für die
  Steuer)“ beim Auslesen einer Messdienstabrechnung stehen jetzt ‹ › zum Blättern um ein Jahr; im
  leeren Feld beginnt es beim laufenden Jahr bzw. beim Ende des Zeitraums. Ein zweistelliges Jahr wie
  „28“ wird nicht still ergänzt, sondern beim Verlassen am Feld gemeldet („Jahr vierstellig angeben“);
  ein Eichjahr vor 1900 oder nach 2100 gilt als Tippfehler.

- Monate tippen Sie jetzt in ein Textfeld, wie Sie sie kennen: „3.2025“, „03/25“, „2025-03“, „März
  2025“ oder „Mrz 27“; beim Verlassen steht dort „März 2025“. Daneben öffnet ▦ ein Raster mit den
  zwölf Monaten und dem Jahr, das sich auch per Tastatur bedienen lässt (Pfeile, Pos1/Ende, Bild auf
  und ab für das Jahr, Enter wählt, Esc schließt nur das Raster); am Handy erscheint es als Blatt am
  unteren Rand. Das gilt für die Staffeln am Mietverhältnis (Kaltmiete, Vorauszahlung,
  Heizvorauszahlung, Pauschale), den Wechsel des Abrechnungszeitraums und die Heizperiode. Vorher waren
  es zwei Auswahllisten für Monat und Jahr, deren Monat im Mietverhältnis zu „ab Einz“ abgeschnitten
  war. Ein Text, der kein Monat ist („13.2025“), wird nicht verworfen: Das Feld sagt, was nicht
  stimmt (auch bei Mehrdeutigem wie „1.10“, das ein Tag mit Monat sein kann), und die Staffeln melden jede Zeile an ihrem Feld („Kaltmiete, Zeile 2: Geben Sie den Monat
  ein, ab dem der Betrag gilt.“). Die Personenzahl bleibt bewusst ein Datum, denn sie wird tagesgenau
  gerechnet (Befund M11 aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#287](https://github.com/speedone/mietfuchs/issues/287),
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Begriffserklärungen öffnen jetzt als kleines Fenster über der Seite, statt sich in den Text zu
  schieben: Hinter jedem gestrichelt unterstrichenen Begriff steht ein „?“, das sich am Handy auch mit
  dem Finger gut treffen lässt. Die Erklärung schiebt keine Felder mehr weg, wird in schmalen Spalten und
  neben Häkchen nicht mehr zur schmalen Säule und steht am Handy als Blatt am unteren Rand. Sie zeigt die
  Erklärung und ein Beispiel; Rechtsgrundlage und „Brauche ich das?“ stehen unter „Mehr in ‚Hilfe &
  Begriffe‘ →“, das direkt zum Begriff führt (bei ungespeicherter Eingabe mit Rückfrage). Esc, ein Klick
  daneben oder erneutes Antippen schließen sie; im Seitenfenster schließt Esc nur die Erklärung (Befunde
  M1, MOB3 aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Objekt und Abrechnungsjahr wählen Sie nur noch in der Seitenleiste (am Handy im Menü). Jede Seite
  nennt beides oben über dem Titel, etwa „Lindenweg 12 · Abrechnungsjahr 2025“; die zweite
  Jahresauswahl auf Abrechnung, Kosten, Schnellerfassung, Kostenvergleich und Zähler entfällt. Der
  Belegordner zeigt Objekt und Jahr der Seitenleiste und hat statt eigener Auswahlfelder die Häkchen
  „Belege aller Objekte zeigen“ und „Belege aller Jahre zeigen“. Mietkonto und Steuer behalten ihre
  Auswahl des Kalenderjahres, wenn der Abrechnungszeitraum vom Kalenderjahr abweicht, jetzt mit der
  Beschriftung „Kalenderjahr“; beim Kalenderjahr als Abrechnungszeitraum entfällt sie dort, denn dann ist
  es dasselbe Jahr. Die Auswahl von Objekt und Jahr in der Seitenleiste sieht jetzt gleich aus, mit
  demselben Pfeil, derselben Höhe und Schrift, und zeigt ihren Fokus auch im Kontrastmodus von Windows.
  Der Fuß der Seitenleiste (Design, Hinweis) steht nicht mehr fest über der Navigation: Bei kleiner
  Fensterhöhe verdeckte er „Einstellungen“ und „Hilfe & Begriffe“ (Befunde M13, M15, N1 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).
- Hinweise sind übersichtlicher: Jeder Hinweis der Abrechnung, der Steuerübersicht und der Zähler-Seite
  zeigt seine Stufe als Zeichen und Wort (Fehler, Warnung, Hinweis) und einen fetten Titel. Begründungen,
  die vor allem aus Paragraphen, Urteilen und Drucksachen bestehen, stehen unter „Mehr dazu“ und werden
  immer mitgedruckt; Kürzungen, Beträge, Daten und was zu tun ist bleiben immer sichtbar, ein Fehler
  ganz. Der Wortlaut der Hinweise ist derselbe wie bisher, auch bei abgeschlossenen Abrechnungen. In
  der Steuerübersicht steht die Beschreibung einer Position vorn, Gruppe und Kostenart klein darunter.
  Das Cockpit sagt nach dem Versand „Versendet am …; noch offen: …“ statt „dann ist die Abrechnung
  versandfertig“ und nennt das Ergebnis dann nicht mehr „voraussichtlich“; abgeschlossen, aber noch
  nicht versendet, zeigt es die Frist, die weiterläuft, und ein verspäteter Versand steht als solcher
  da.
  Ohne Daten nennen Cockpit und Abrechnung den ersten fehlenden Schritt mit einem Knopf dorthin
  („Wohnung anlegen“, „Mietverhältnis anlegen“), ohne „Entwurf“ und ohne Frist; „+ Mietverhältnis
  hinzufügen“ sagt, warum es gesperrt ist. Die gedruckte Abrechnung nennt das Objekt nicht mehr
  doppelt („Lindenweg 12 · Lindenweg 12, …“), trägt das Datum (Versand, sonst Tag des Drucks) und die
  Anschrift des Mieters; ist er ausgezogen und fehlt eine Anschrift für den Schriftverkehr, warnt die
  Seite vor dem Druck ([#229](https://github.com/speedone/mietfuchs/issues/229)). „Was heißt das?“
  erscheint nicht mehr im Druck der Steuerübersicht (Befunde M8, M9, M14, N5, N12 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Feste Wörter auf den Knöpfen: Im Seitenfenster heißt der Knopf, der speichert, „Anlegen“, wenn
  etwas neu entsteht, und „Speichern“, wenn Sie etwas ändern; „Übernehmen“, „Hinzufügen“, „OK“ und
  „Umstellen“ gibt es dort nicht mehr. Knöpfe, die ein Fenster öffnen, heißen „+ … anlegen“ („+ Wohnung
  anlegen“, „+ Mietverhältnis anlegen“, „+ Zähler anlegen“, „+ Zahlung anlegen“, „+ Heizanlage
  anlegen“); auf der Seite Kosten gibt es dafür nur noch „+ Kostenposition anlegen“ oben rechts statt
  zwei verschieden beschrifteter Knöpfe. Die gezahlte Vorauszahlung („✎ anpassen“) speichern und
  verwerfen Sie wie jeden anderen Entwurf am Feld mit „Speichern“ und „Verwerfen“. Knöpfe, die etwas
  entfernen oder eine abgeschlossene Abrechnung wieder öffnen („Objekt löschen …“, „Entfernen …“ an der
  Heizanlage und an Lieferungen, „Wieder öffnen …“, „CO₂-Angaben entfernen …“, „Vorrat entfernen …“),
  tragen „…“, wenn eine Rückfrage folgt, werden beim Überfahren rot und stehen mit Abstand zu
  „Speichern“. Jede Rückfrage nennt ihr Verb statt „OK“. Die Anleitungen nennen die neuen Wörter
  (Befunde N3, M19 aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Ablesung, Lieferung, Mieterwechsel und Wechsel des Abrechnungszeitraums öffnen jetzt im Seitenfenster
  wie Wohnung, Zähler oder Kostenposition, statt als Formular in einer Zeile, einer Karte oder am Ende
  der Seite: „+ Ablesung anlegen“ bei den Ablesungen eines Zählers, „+ Lieferung anlegen“ und
  „Ändern“ in der Karte „Lieferungen“, „Mieterwechsel“ am Mietverhältnis und „Abrechnungszeitraum
  ändern“ in der Karte „Abrechnungszeitraum“. Fehlende Angaben stehen am Feld und gesammelt im Fuß über
  „Anlegen“ bzw. „Speichern“, und Schließen mit Eingaben fragt, ob sie verworfen werden sollen. Der
  Mieterwechsel zeigt Auszug, Zwischenablesung und neuen Mieter in einem Fenster statt in drei Schritten
  mit „Weiter“; der Einzug ist der Tag nach dem Auszug, bis Sie ihn ändern. Beim Zeitraumwechsel bleibt
  es bei „Vorschau“ und danach „Speichern“. Gespeichert wird genau wie vorher, mit denselben Angaben
  in derselben Anfrage (Befunde M18, N16, N16a aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).

- Ein Speichern je Karte: Auf der Seite Heizkosten tragen „CO₂: Angaben zum Gebäude“ (Angaben und Fläche
  der Einstufung), „Heizung nach § 43 GModG“ und „Anteil nach Verbrauch“ (vorher „Speichern“ bzw.
  „Pflichtanteil eintragen“ und daneben „Antwort speichern“) ein „Speichern“ am Fuß der Karte, das erst
  erscheint, wenn Sie etwas geändert haben, mit dem Hinweis „Ungespeicherte Änderungen“ und „Verwerfen“.
  Was je Zeile gespeichert wird (die Mitteilung nach § 5d Abs. 4 je Mieter, die Monate der monatlichen
  Verbrauchsinformation, die Warmwassertemperatur, der Grund einer fehlenden Zwischenablesung und in den
  Einstellungen die noch nicht veröffentlichten Rechtswerte), hat sein „Speichern“ direkt am Feld, ebenfalls
  erst nach einer Änderung. Die Karten der Seite Heizkosten haben einen einheitlichen Kopf, ohne die
  wiederholte Heizperiode im Titel (außer beim Ableseergebnis, das sie für den Ausdruck nennt); die Frage „Wie bestimmen Sie den Betriebsstrom?“ zeigt jede Antwort in
  einer eigenen Zeile, und „Nicht möglich“ und „Nicht durchgeführt“ bei einer fehlenden Zwischenablesung
  sehen aus wie Knöpfe (Befunde N8, M18 aus [#341](https://github.com/speedone/mietfuchs/issues/341);
  [#346](https://github.com/speedone/mietfuchs/issues/346)).
- Felder in ihrer eigenen Breite und Neues anlegen immer oben rechts: Ein Betrag, ein Datum, ein Monat (mit
  dem Raster ▦ direkt am Feld), eine Postleitzahl oder ein Zählerstand ist ein kurzes Feld, Adresse, Name und
  Bezeichnung sind lang, und ein Auswahlfeld ist so breit wie sein längster Eintrag; am Handy ist jedes Feld voll
  breit. In der Karte „Objekt“ schneiden Adresse und Kabelanlage nichts mehr ab, der angespannte Wohnungsmarkt
  steht ohne eigenen Kasten, und beim Ändern des Abrechnungszeitraums sind „Was möchten Sie ändern?“ und
  „Neuer Zeitraum beginnt ab Monat“ nicht mehr so breit wie das ganze Fenster. „+ Zähler anlegen“ steht jetzt
  wie „+ Kostenposition anlegen“ oben im Seitenkopf, „+ Wohnung anlegen“, „+ Mietverhältnis anlegen“,
  „+ Heizanlage anlegen“, „+ Lieferung anlegen“ und „+ Ablesung anlegen“ oben rechts in ihrer Karte, und aus
  „Weiteres Objekt anlegen“ neben „Speichern“ wird „+ Weiteres Objekt anlegen“ oben rechts in der Karte
  „Objekt“; im Fuß einer Karte stehen nur „Speichern“ und rechts die Gefahrknöpfe. Damit am Handy nichts
  abgeschnitten ist, heißen einige Einträge kürzer, und was sie bedeuten, steht als Hinweis am Feld: beim
  Bundesland „unbekannt“, bei der Frage, wer abrechnet, „Niemand“, beim Abrechnungszeitraum „Wechsel ab einem
  Monat“ und „Beginnmonat von Anfang an“. Die Suche im Belegordner steht in voller Breite und nennt als Hinweis,
  was sie findet
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Hinweise und Fehlermeldungen auf den Seiten stehen einheitlich im Baustein für Hinweise: mit Zeichen und Stufe
  („⚠ Warnung“, „✖ Fehler“) statt als farbiger Kasten ohne Wort: Ladefehler oben auf den Seiten, Befunde einer
  Vorschau, „Betrag prüfen“ im Belegordner, die Hinweise der KI-Einstellungen und der Auswertung, Abweichungen
  einer abgeschlossenen Abrechnung und die ungültigen IBAN im Cockpit
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Karten mit Überschrift haben überall denselben Kopf wie auf der Seite Heizkosten: Kosten, Mietkonto, Zähler,
  Abrechnung, Kostenvergleich, Belegordner, Einstellungen, Abrechnungszeitraum und CO₂-Erstattung
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- CO₂-Erstattung an Mieter, die selbst heizen: Erfassen und Bearbeiten öffnen ein Seitenfenster wie überall sonst,
  mit „+ Erstattung anlegen“ oben rechts in der Karte; wer mit Eingaben schließt, wird gefragt
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Schätzung nach § 9a auf der Seite Heizkosten: „Schätzen“ und „Ändern“ öffnen ein Seitenfenster wie überall sonst,
  statt das Formular in der Karte aufzuklappen; gespeichert wird mit „Anlegen“ bzw. „Speichern“, und wer mit Eingaben
  schließt, wird gefragt (Befund M18 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).

### Behoben

- Monatsraster für Bildschirmleser: Jeder Monat heißt jetzt so, wie er sichtbar dasteht, mit dem vollen
  Monat dahinter („Mär (März 2025)“), statt nur „März 2025“ zum sichtbaren „Mär“. Das verlangt WCAG 2.5.3;
  die Prüfung mit axe meldet es seit Fassung 4.14.
- Cockpit verspricht keine Vollständigkeit mehr, die Mietfuchs nicht kennen kann
  ([#409](https://github.com/speedone/mietfuchs/issues/409)): Ob alle Rechnungen eines Jahres
  vorliegen, weiß nur der Vermieter. Die Unterzeile sagt deshalb nicht mehr „dann ist die Abrechnung
  versandfertig“, und „Abrechnung abschließen“ fragt, ob alle Rechnungen vorliegen, auch die, die
  erst später kommen (etwa Hausgeld-, Heizkosten- oder Versorgerabrechnung). Bei einer vermieteten
  Eigentumswohnung, für die nur die Grundsteuer erfasst ist, nennt das Cockpit die fehlende
  Hausgeldabrechnung. Die Plausibilität zum Vorjahr nennt jetzt auch Kostenarten, die im Vorjahr
  erfasst waren und im Jahr noch fehlen; vorher fiel eine ausstehende Rechnung dort nie auf. Weil
  eine Kostenart auch zu Recht wegfallen kann, zählt dieser Hinweis allein nicht als offener Punkt.
- Eigene Heizkostenabrechnung: Fehlt in einer begonnenen Heizperiode der Anteil nach Verbrauch fürs
  Warmwasser, etwa weil die vorige Heizperiode kein zentrales Warmwasser hatte, lässt er sich jetzt
  nachtragen, auch nach einem Kesseltausch. Bisher verlangte die Karte ihn, zeigte aber kein Feld dafür,
  und die Abrechnung blieb unvollständig.
- Eigene Heizkostenabrechnung: Die Antwort zum Wärmeschutz lässt sich wieder speichern, wenn die
  Heizperiode schon begonnen hat und kein Pflichtanteil gilt. Bisher meldete die Karte, der Anteil fehle, obwohl er in diesem Fall nicht änderbar ist; gespeichert wird jetzt mit dem
  geltenden Anteil, und eine aus der vorigen Heizperiode übernommene Vereinbarung über mehr als 70 % bleibt
  bestehen ([#376](https://github.com/speedone/mietfuchs/issues/376)).
- Wechsel des Abrechnungszeitraums: Wer nach der Vorschau den Monat oder die Art der Änderung noch einmal
  änderte, speicherte mit „Speichern“ (vorher „Zeitraum wechseln“) trotzdem den Wechsel der alten Vorschau,
  etwa ab Mai, obwohl im Feld September stand. Jetzt verfällt die Vorschau samt Antworten und Bestätigung
  mit jeder Änderung, und gespeichert wird erst nach einer neuen Vorschau
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Ein Doppelklick auf „Anlegen“ oder „Speichern“ in einem Seitenfenster (oder Strg+S während des
  Speicherns) legte etwa eine Ablesung oder eine Lieferung zweimal an. Solange gespeichert wird, ist der
  Knopf jetzt gesperrt, und ein zweiter Aufruf entfällt
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).

- Heizkosten, Ablesungen: Fehlt an einer Grenze der Heizperiode ein Stand, nennt die Liste jetzt den
  Zähler mit Zählernummer, etwa „EG links, Beginn der Heizperiode am 31.12.2024: keine Ablesung am
  Zähler „Warmwasser neu“ (Nr. WW-4711)“. Vorher stand dort nur die Wohnung, und bei mehreren Zählern
  blieb offen, welcher gemeint war (Befund M7 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Mietkonto: Der Hinweis zum offenen Dezember erscheint nur noch, wenn allein der Dezember offen
  ist. Vorher stand er auch bei zwölf offenen Monaten oder einem zu niedrigen November. Er nennt
  jetzt den fehlenden Betrag und neben der erst im Januar eingegangenen Dezembermiete die zweite
  häufige Ursache: Das Mietkonto verteilt Zahlungen der Reihe nach ab Januar, ein Fehlbetrag aus
  einem früheren Monat steht deshalb im Dezember (Befund M3 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Heizung in den Stammdaten: Nach „Ich selbst“ und „Anlegen“ stand auf der Karte „Abrechnung: Niemand
  …“, auch nach „Später“. Bis zum „Umstellen“ verteilt Mietfuchs die Heizkosten weiter nach den
  Umlageschlüsseln der Kostenpositionen, und genau das sagt die Karte jetzt: „Abrechnung: nach den
  Umlageschlüsseln der Kostenpositionen, ohne eigene Heizkostenabrechnung“. Der Knopf heißt „Eigene
  Heizkostenabrechnung einrichten“, und Einrichtung wie Mitteilung nach „Später“ sagen, dass die
  Abrechnung erst mit „Umstellen“ wechselt (Befund M6 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Cockpit: Die grüne Zeile „Mietverhältnisse & Flächen“ nannte Einheiten wie Garage und Stellplatz nur
  mit „0 m² und 0 Personen: …“. Sie sagt jetzt, warum das in Ordnung ist: Einheiten ohne Wohnfläche und
  ohne Bewohner zählen bei Fläche und Personen nicht mit; verteilt eine Position nach Einheiten, steht
  dabei, welche von ihnen dort je als eine Einheit zählen (Befund N2 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Hilfe & Begriffe am Handy: Eine aufgeklappte Anleitung machte die Seite breiter als den Bildschirm
  (gemessen 563 statt 390 Bildpunkte), weil lange Rechtsgrundlagen nicht umbrachen. Unter 640
  Bildpunkten brechen sie jetzt um. Der Browserlauf misst die Breite jeder Seite zusätzlich mit allem
  Aufklappbaren offen (Befund MOB1 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Texte: Die Schnellerfassung spricht von „Mietfuchs“ statt von „dem Tool“, und Schnellerfassung und Kosten
  nennen den Namen des Modells nicht mehr im Seitentext, der steht in den Einstellungen. In der
  Kostentabelle heißt der Lohnanteil „davon §35a-Lohn“ mit Begriffserklärung statt „§35a:“, und der
  Aufklapper zum Rechtsstand der Abrechnung sagt, was darin steht („Angewandte Regeln und
  Rechtswerte · Rechtsstand …“) (Befund N9 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Schreibweisen: Paragrafen stehen einheitlich mit Leerzeichen („§ 556 BGB“, „nach § 35a EStG“), Feldnamen
  wie „§35a-Lohn“ bleiben. Die Verteilbasis nach Verbrauch nennt die Einheit der Zähler („30 von 120 m³
  (gemessen)“), und die Stände eines Zählers stehen mit gleich vielen Nachkommastellen da („316,0“ neben
  „332,7“) (Befund N4 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Stammdaten: Bei einer Pauschale stand in der Spalte „Vorauszahlung je Monat“ nur „-“; jetzt steht dort
  „Pauschale:“ mit dem Betrag (Befund N15 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Mietkonto: In der Zahlungstabelle stehen Datum, Name und Betrag auf einer Linie mit der Auswahl „Art“,
  und der Satz über den Monatskacheln erklärt die Farben (Befund N6 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Einstellungen, KI-Belegauswertung: Fehlt das gewählte Modell, stand grün „Der Dienst antwortet, ein Modell
  steht zur Wahl.“ direkt über „… ist nicht installiert“. Jetzt sagt eine Warnung beides in einem Satz („Der
  Dienst antwortet, „qwen3.5:4b“ ist dort aber nicht installiert.“, darin „Modell laden“; bei einem anderen
  Dienst als Ollama im Heimnetz mit der Frage nach dem Namen, außer der Dienst nennt gar keine Modelle).
  „Modell laden“ und „Befehl kopieren“ sind gleich groß, und „Standard-Anbieter“ steht bündig
  über den Feldern (Befund N14 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Hilfe & Begriffe: Die Begriffe sind zugeklappt wie die Anleitungen, und eine Buchstabenleiste springt zum
  ersten Begriff eines Buchstabens (Umlaute beim Grundbuchstaben). Eine Suche klappt die Treffer auf, ein Sprung
  aus einer Begriffserklärung den angesprungenen Begriff. Die Seite ist damit rund 9.700 statt 29.000
  Bildpunkte lang (Befund N10 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Belegordner: Im Posteingang sind „Weiter prüfen“ und „Per KI auswerten“ so hoch wie die Auswahlfelder daneben,
  und „Beleg nachreichen“ springt nicht mehr zur Seite, wenn neben „Aus dem Posteingang …“ die Knöpfe zum
  Speichern erscheinen (Befund N7 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Auswertung prüfen (Schnellerfassung und Kosten): Die Tabelle passt bei 1440 Bildpunkten ohne seitliches
  Scrollen. Je Position stehen zwei Zeilen: oben „Was geschieht?“ über drei Spalten, sodass ein langer Eintrag
  wie „Mit „Gartenpflege Saison“ (1.380,00 €, ohne Beleg) verknüpfen“ ganz zu lesen ist, daneben der Betrag;
  darunter Beschreibung, Kostenart, Umlageschlüssel und der §35a-Lohn (Befund M10 aus
  [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Mietkonto und Steuer bei abweichendem Abrechnungszeitraum: „Kalenderjahr“ ist beschriftet wie die Felder daneben
  und nicht mehr klein und grau wie in der Seitenleiste
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Belegordner nach einem Wechsel des Abrechnungszeitraums: Beginnen Rumpf und neuer Zeitraum im selben Jahr,
  zeigen Register, Belegabdeckung und Belegmappe für Mieter den in der Seitenleiste gewählten Zeitraum. Vorher
  standen die Positionen beider Zeiträume gemischt da, und die Belegmappe nahm immer den Rumpf
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Hinweise: Steht mitten in einem Satz ein Rückverweis wie „deshalb“ oder „daher“, bleibt der Satz mit der
  Begründung davor sichtbar und liegt nicht mehr unter „Mehr dazu“
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- „Zeitraum der Heizung ändern“ und die getrennte Heizkostenabrechnung öffnen im Seitenfenster wie der Wechsel des
  Abrechnungszeitraums. „Speichern“ steht im Fuß und ist bis zur Vorschau gesperrt; wer danach noch etwas ändert,
  braucht eine neue Vorschau, statt dass die alte für einen anderen Stand gespeichert wird
  ([#346](https://github.com/speedone/mietfuchs/issues/346)).
- Die Karte „Objekt“ verlangt eine Bezeichnung: Leer ließ sie sich speichern, und die Seitenleiste
  zeigte danach „Ohne Namen“. Hat das Objekt noch keinen Namen, etwa nach einer frischen Installation,
  steht im Feld „Mein Objekt“; Sie können es überschreiben, und mit dem ersten Speichern der Karte wird
  es übernommen (Befund M12 aus [#341](https://github.com/speedone/mietfuchs/issues/341)).
- Angaben zur Heizkostenabrechnung (§ 6a HeizkostenV): Stehen alle Wärmezähler in MWh oder GJ, rechnet
  Mietfuchs den Vergleich mit dem Durchschnittsnutzer jetzt aus. Vorher galt er als offen, und der
  Hinweis nannte eine mögliche Kürzung um bis zu 3 %, obwohl ein Vergleichswert eingetragen war. Der
  Verbrauch steht im Vergleich in kWh, wie der Vergleichswert, ebenso der Vergleich mit dem Vorjahr
  ([#345](https://github.com/speedone/mietfuchs/issues/345)).
- Zähler mit verschiedenen Einheiten werden umgerechnet: Stand ein Wärmezähler in MWh neben solchen
  in kWh oder ein Wasserzähler in Litern neben solchen in m³, zählte Mietfuchs die Werte zusammen,
  als hätten alle dieselbe Einheit. Beim Verbrauchsschlüssel zahlte so ein Mieter mit einem Zähler
  in Litern 998,00 € statt 333,33 € von 1.000 €, in der eigenen Heizkostenabrechnung ein Mieter mit
  einem Zähler in MWh 932,38 € statt 2.358,00 € Gas. Jetzt rechnet Mietfuchs Wärme in kWh, MWh und
  GJ, Wasser in m³ und Litern und Strom in kWh und MWh ineinander um, auch beim Hauptzähler. Was
  sich bei welchem Bestand ändert:
  - Stehen alle Zähler, nach denen gemeinsam verteilt wird, in derselben Einheit, ändert sich keine
    Zahl, auch nicht bei einheitlich MWh oder Litern; eine Schätzung nach § 9a bleibt in ihrer Zahl,
    und die Heizkostenabrechnung nennt den Verbrauch in der Einheit der Zähler.
  - Gemischt bekannte Einheiten (MWh neben kWh, Liter neben m³) werden jetzt richtig umgerechnet, und
    die Beträge ändern sich. Ist eine solche Abrechnung schon abgeschlossen, zeigt Mietfuchs die
    Abweichung; zugestellt bleibt, was zugestellt wurde.
  - Der Warmwasseranteil aus einem Wärmezähler am Speicher in MWh oder GJ war bisher um das
    Tausendfache zu klein (etwa 0,015 % statt 15 %); er wird jetzt richtig berechnet, und die Heizkosten
    verschieben sich zwischen Heizung und Warmwasser. Ebenso rechnen der Vorschlag des
    Warmwasservolumens und die monatliche Verbrauchsinformation Liter in m³ und MWh in kWh um.
  - Steht neben anderen eine Einheit, die Mietfuchs für die Sparte nicht kennt, etwa „m³“ an einem
    Wärmezähler (die frühere Vorgabe für jede Sparte), rechnet Mietfuchs wie bisher, als zeigten alle
    dieselbe Einheit, und warnt. Die Warnung nennt die Zähler mit ihrer Einheit und führt zur Seite
    Zähler: Wählen Sie dort für jeden Zähler die Einheit, die er wirklich zeigt.
  - Gas über „Sonstiges“: Schreibweisen wie „m³“, „cbm“ und „Kubikmeter“ gelten als dieselbe Einheit.
    Stehen Gaszähler in m³ neben solchen in kWh, verteilt Mietfuchs nach ihnen nicht, denn das sind
    verschiedene Größen; der Betrag steht beim Vermieter, bis die Einheiten stimmen.
  - Zähler, die im Abrechnungszeitraum nichts messen (stillgelegt oder ohne Ablesung), zählen für die
    Einheit nicht mit.

  Auf der Seite Zähler ist die Einheit bei Wärme, Wasser und Strom eine Auswahl. Ein Zähler ohne
  gespeicherte Einheit bekommt dort keine Vorgabe, sondern „Bitte wählen“, und wechselt die Sparte
  auf eine, die die Einheit nicht kennt, sagt das ein Hinweis am Feld; gespeichert wird nur eine
  gewählte Einheit ([#342](https://github.com/speedone/mietfuchs/issues/342)).
- Steuerübersicht bei teilweiser Eigennutzung, wenn der Betriebsstrom der Heizung aus der
  Stromrechnung des Hauses herausgerechnet ist: Der Abzug beim Allgemeinstrom stand bisher im Jahr
  der Heizposition, die Stromrechnung im Jahr ihrer Zahlung. Lagen beide Jahre auseinander, etwa bei
  einem Abrechnungszeitraum von Mai bis April oder einer eigenen Heizperiode, blieb in einem Jahr ein
  privater Rest von einigen Euro übrig, auch in einem Jahr ohne Zahlung, und im anderen fehlte er.
  Jetzt steht der Abzug immer im Jahr, in dem die Stromrechnung bezahlt ist, und sein privater Teil
  richtet sich nach dem Heizanteil des Zeitraums, in dem der Betriebsstrom bei den Heizkosten steht,
  auch wenn das ein anderes Jahr ist. Steht der Betriebsstrom in einer eigenen Heizperiode, kann
  sich der private Teil deshalb auch innerhalb desselben Steuerjahres ändern. Die Summe beider Jahre
  bleibt gleich, im Betrag wie im privaten Teil. Ein Jahr der Zahlung am Abzug gibt es nicht mehr, ein früher gespeichertes zählt
  nicht und wird beim nächsten Speichern geleert. Dadurch lässt sich auch ein Wechsel des
  Abrechnungszeitraums speichern, den Mietfuchs bisher ablehnte, weil kein Jahr zu Betriebsstrom und
  Abzug zugleich passte. Die Abrechnung an die Mieter ändert sich nicht
  ([#267](https://github.com/speedone/mietfuchs/issues/267)).
- Rückfragen: Enter wählt den Knopf mit dem Fokus und bestätigt nicht mehr immer; vor dem Löschen
  steht der Fokus auf „Abbrechen“, Tab bleibt im Dialog, und danach steht der Fokus wieder auf dem
  Knopf, der die Rückfrage geöffnet hat ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Zähler: Eine Meldung zu „Ablesung speichern“ steht jetzt am Feld und in einer Sammelmeldung beim
  Knopf statt oben auf der Seite, wo sie beim Klick nicht zu sehen war; der Fokus geht auf die
  Sammelmeldung, und ihr Link führt zum betroffenen Feld ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Abrechnung: Ein ungültiger Betrag bei „✎ anpassen“ wird nicht mehr stumm verworfen, sondern am
  Feld gemeldet ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Ableseergebnis für den Mieter: Es nennt die Einheit des Zählers und seine Nachkommastellen, ein
  Wärmezähler in MWh steht dort also nicht mehr als gerundete kWh ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Abrechnung: Enthält eine offene Abrechnung Fehler, fragt Mietfuchs vor dem Drucken nach, und schon
  die erste Rückfrage zum Abschließen nennt sie, je mit „Hier beheben →“. Solange Fehler offen sind,
  trägt der Ausdruck einer offenen Abrechnung den Vermerk „Entwurf, nicht versenden“, auch beim Druck
  über das Browsermenü ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- „Angespannter Wohnungsmarkt“ am Objekt erklärt jetzt sich selbst und nicht die hälftige Teilung
  der CO₂-Kosten ([#341](https://github.com/speedone/mietfuchs/issues/341)).
- Bedienung mit Tastatur und Vorleser: Das Dateifeld der Ablagefläche auf „Kosten“ und in der
  Schnellerfassung hat einen Namen, Links mitten im Text sind unterstrichen, und eine Tabelle oder ein
  Befehl, die am Handy seitlich rollen, sind mit der Tastatur erreichbar
  ([#340](https://github.com/speedone/mietfuchs/issues/340)).

## [0.11.3] – 2026-10-17

### Geändert

- **Abschließen einer Abrechnung mit Fehlern nur nach Rückfrage**
  ([#319](https://github.com/speedone/mietfuchs/issues/319)). Meldet die Abrechnung oder die
  Heizkostenabrechnung einen Fehler (etwa sich überschneidende Mietverhältnisse oder vereinbarte
  Anteile über 100 %), nennt der Dialog beim Abschließen jeden Fehler mit „Hier beheben →“ und
  schließt erst mit „Trotzdem abschließen“ ab. Fehlt zugleich eine Rechnung des Versorgers, steht
  beides in einem Dialog. Ändert sich zwischen Rückfrage und Bestätigung etwas an den Fehlern, oder
  entsteht einer erst mit der Schätzung, fragt Mietfuchs erneut. Warnungen und Hinweise fragen nicht nach. Die Prüfung macht der Server,
  ein Fenster von vor dem Update schließt deshalb nicht mehr still ab, sondern meldet die Fehler.

### Behoben

- **Vorauszahlung und Miete im Einzugs- und Auszugsmonat** ([#311](https://github.com/speedone/mietfuchs/issues/311)):
  Beginnt oder endet ein Mietverhältnis im Lauf eines Monats, setzt Mietfuchs Vorauszahlung,
  Heizvorauszahlung, Kaltmiete und Pauschale dieses Monats jetzt anteilig nach Kalendertagen an,
  in der Abrechnung wie im Mietkonto. Vorher zählte ein Monat nur, wenn das Mietverhältnis am
  Monatsersten bestand: Bei 150 € Vorauszahlung und Einzug am 15.03. fehlten dem Mieter 82,26 €,
  bei Auszug am 15.06. wurden ihm 75,00 € zu viel gutgeschrieben. Das Mietkonto führte im
  Einzugsmonat kein Soll und im Auszugsmonat das volle, und die Abrechnung meldete dann einen
  Rückstand, den es nicht gab. Anteilig nach Kalendertagen ist eine Auslegung von Mietfuchs; ein
  neuer Hinweis „Vorauszahlung im angebrochenen Monat“ nennt den angesetzten Betrag, und die
  Abrechnung nennt ihn dem Mieter. Was ändert sich an bestehenden Daten: Offene Abrechnungen mit
  Ein- oder Auszug außerhalb des Monatsersten bzw. -letzten ändern sich; prüfen Sie sie. Abgeschlossene
  Abrechnungen bleiben, wie sie versendet wurden; die Abweichung zeigt Mietfuchs je Mieter an.
  Hat der Mieter im angebrochenen Monat anders gezahlt, tragen Sie die gezahlte Summe in der
  Abrechnung bei „abzüglich geleisteter Vorauszahlungen“ mit „✎ anpassen“ ein.
- Erklärungen zur Vorauszahlung berichtigt ([#313](https://github.com/speedone/mietfuchs/issues/313)):
  Die Steuerübersicht schrieb, die Abrechnung stelle die tatsächlich geleisteten Vorauszahlungen
  ein; sie setzt die vereinbarten an, oder den mit „✎ anpassen“ erfassten Betrag. Lexikon und
  Anleitung „Mieterwechsel und Leerstand im Jahr“ nennen jetzt, dass gegen das tatsächlich
  Gezahlte abgerechnet wird.

## [0.11.2] – 2026-10-17

### Geändert

- **Große Backups brauchen deutlich weniger Arbeitsspeicher.** Backup und „Belege für die
  Steuer“ werden jetzt beim Herunterladen Stück für Stück erzeugt, statt erst ganz im Speicher zu
  entstehen, und beim Wiederherstellen werden die Belege direkt auf die Platte ausgepackt. Ein
  Backup mit 400 MB Belegen brauchte vorher rund 1,4 GB Arbeitsspeicher, jetzt rund 0,3 GB. Wiederherstellen lässt
  sich jetzt ein Backup bis 20 GB (vorher 500 MB), sofern so viel Platz frei ist. Backups aus
  älteren Versionen lassen sich unverändert einspielen, und ein neues Backup lässt sich auch in
  einer älteren Version einspielen.

### Behoben

- Steuerübersicht bei einem Zeitraum über zwei Kalenderjahre (Abrechnungszeitraum wie Mai bis April,
  ebenso eine eigene Heizperiode in der Abrechnung oder als eigene Heizkostenabrechnung): Drei
  Hinweise standen im falschen Jahr. Der Hinweis zum Brennstoff aus dem Vorrat zählte den Übertrag
  in zwei Steuerjahren, bei einer eigenen Heizkostenabrechnung ohne Lieferung gar nicht, und nannte
  so einen falschen Abstand zum Eigenanteil der Abrechnung, auch in Jahren ohne Heizrechnung. Jetzt
  steht der Übertrag im Jahr, in dem der Brennstoff seiner Abrechnung bezahlt ist, bei Zahlungen in
  zwei Jahren anteilig; ohne Brennstoffrechnung im Jahr, in dem der Zeitraum beginnt. Bei einem
  Kalenderobjekt mit eigener Heizperiode steht er damit im Jahr der Zahlung statt im Jahr der
  Abrechnung. „Eigennutzung im Jahr geändert“ erschien auch für ein Jahr, in dem die selbstgenutzte
  Einheit gar nicht vermietet war, und der Hinweis auf eine abweichende abgeschlossene Abrechnung
  auch im Jahr ohne ihre Positionen. Die Werbungskosten, ihr privater und ihr abziehbarer Teil
  waren nicht betroffen.
- **Ein manipuliertes Backup wird abgelehnt, bevor es ausgepackt wird.** Ein Archiv, das winzig
  ist und ausgepackt riesig würde, eines mit Zehntausenden Einträgen, eines mit einem Namen, der
  aus dem Datenordner hinausführt, und eines, dessen Inhalt nicht zu seinen Angaben passt, wird
  jetzt abgelehnt, ohne dass etwas ersetzt ist. Vorher kam etwa ein Archiv von unter 1 MB durch,
  das sich auf 900 MB auspackte, und belegte dabei 2 GB Arbeitsspeicher. Reicht der Platz auf
  dem Datenträger nicht, sagt Mietfuchs das vorher, und Reste eines abgebrochenen
  Wiederherstellens räumt der nächste Start weg.

## [0.11.1] – 2026-10-17

### Behoben

- **Monatsfelder lassen sich jetzt auch in Safari und Firefox bedienen.** Die Felder „gültig ab“
  der Staffeln für Kaltmiete, Vorauszahlung, Pauschale und Heizvorauszahlung waren eine
  Monatsauswahl, die Safari auf dem Mac und Firefox nicht kennen: Je nach Fassung ließ sich dort
  gar nichts eingeben, oder nur „2026-01“ kam durch, und „01.2026“ oder „01.01.2026“ endete in der
  Meldung „Bitte Kaltmiete-Staffel prüfen“. Dasselbe galt für „Neuer Zeitraum beginnt ab“ beim
  Wechsel des Abrechnungszeitraums und für die Monatsfelder der Heizung. Monat und Jahr werden
  jetzt in jedem Browser aus zwei Listen gewählt, Tippfehler gibt es keine mehr; ist nur eines
  gewählt, sagt die Meldung, was fehlt. Die Jahre reichen bis zehn Jahre voraus, sodass sich auch
  eine Staffelmiete eintragen lässt. Dabei behoben: Eine weitere Zeile einer Staffel ohne Monat,
  etwa eine Mieterhöhung, deren Monat stehen blieb, galt still „ab Einzug“ und damit rückwirkend
  für die ganze Mietzeit. „Ab Einzug“ gibt es jetzt nur noch in der ersten Zeile; in jeder
  weiteren fragt Mietfuchs nach dem Monat, und zwei Zeilen zum selben Monat werden nicht mehr
  still zusammengelegt.
  ([#287](https://github.com/speedone/mietfuchs/issues/287))
- Kontoauszüge lesen: Ein ZIP-Archiv wird geprüft, bevor etwas entpackt wird (höchstens 3.000
  Einträge samt Ordnern, 8 Ordnerebenen und 20 MB entpackt, eine Datei höchstens 10 MB), und überlange Textfelder werden
  gekürzt; eine IBAN wird nie gekürzt, eine überlange gilt als fehlend. Ein Archiv mit Kommentar
  oder einem zweiten Verzeichnisende wird abgelehnt, denn darüber ließ sich der Prüfung ein
  anderer Inhalt zeigen als beim Entpacken. Wird eine Grenze überschritten, sagt die Meldung, wie
  Sie die Auszüge aufteilen ([#188](https://github.com/speedone/mietfuchs/issues/188)).

## [0.11.0] – 2026-10-17

### Neu

- Abrechnungszeitraum wählbar: In den Stammdaten stellen Sie unter „Abrechnungszeitraum“ ein, ob ein
  Objekt im Kalenderjahr oder etwa von Mai bis April abrechnet. Ein Wechsel zeigt vorher, was
  geschieht: den Rumpfzeitraum davor, welche Rechnungen nach Tagen aufgeteilt werden, und er fragt
  die tatsächlich gezahlten Vorauszahlungen neu ab, wo eine Jahreskorrektur nicht mehr passt.
  Abgeschlossene Abrechnungen bleiben unangetastet. Vorgabe ist der Wechsel ab dem laufenden Monat;
  „von Anfang an“ sagt, dass es auch frühere Abrechnungen ändert. Rechnungen ohne Leistungszeitraum
  teilt der Wechsel nach Tagen auf die neuen Zeiträume auf, statt eine Jahresrechnung ganz in den
  Rumpf zu legen; vorbelegt ist das nur, wenn keine Belegzeile darauf gebucht ist und sich das Jahr
  der Zahlung nicht verschiebt, sonst nennt die Vorschau die Verschiebung in Euro und fragt. Heizkosten
  teilt er nicht, dort warnen Vorschau und Abrechnung mit Betrag. Die Vorschau nennt für jede schon
  begonnene Abrechnung Frist und Ergebnis je Mieter vorher und nachher; ist die Frist eines Rumpfs
  schon abgelaufen, steht das rot da, mit der Nachzahlung, die nicht mehr verlangt werden darf, und
  gespeichert wird erst nach Bestätigung, die auch der Server verlangt. Ein Teil einer nach Tagen
  geteilten Rechnung lässt sich in der Belegbuchung nicht mit weiteren Zeilen verknüpfen. Eine Seite,
  die vor dem Update geöffnet wurde, bekommt beim Wechsel mit Heizkosten eine Meldung über fehlende
  Angaben; neu laden genügt. Rechnungen tragen auf Wunsch ihren
  Leistungszeitraum; kalte Betriebskosten über zwei Abrechnungszeiträume teilt Mietfuchs beim
  Speichern nach Tagen auf, Heizkosten nicht. Reicht ein Zeitraum über zwei Kalenderjahre, fragt das
  Formular nach dem Jahr der Zahlung (vorbelegt nur mit dem Rechnungsdatum eines Belegs; bei
  Heizkosten mit dem Hinweis, was für Abschläge über zwei Jahre gilt), und die Steuerübersicht bleibt
  beim Kalenderjahr. Im
  Rumpfzeitraum gibt es einen Vorschlag für die neue Vorauszahlung, Brennstoff nach
  Gradtagen. Wer im Kalenderjahr abrechnet, merkt davon nichts
  ([#208](https://github.com/speedone/mietfuchs/issues/208)).
- **Heizanlage in den Stammdaten.** Unter „Heizung“ geben Sie an, womit geheizt wird, wer die
  Heizkostenabrechnung erstellt (ein Messdienst, bei einer Eigentumswohnung die Gemeinschaft, oder
  niemand), welche Wohnungen angeschlossen sind und ob die Zähler und Heizkostenverteiler aus der
  Ferne ablesbar sind. Vorhandene Heizpositionen offener Zeiträume kommen beim Einrichten zur
  Anlage, neue von selbst. An keinem Betrag ändert sich dadurch etwas; stehen an Zählern schon
  Angaben zur Fernablesbarkeit, können Hinweise dazukommen
  ([#99](https://github.com/speedone/mietfuchs/issues/99)).
- **Fernablesbarkeit nach Einbaudatum, beziffert.** Zähler kennen jetzt die Sparten Warmwasser und
  Heizkostenverteiler, dazu „aus der Ferne ablesbar“ und das Einbaudatum; beim Messdienst genügt die
  Angabe an der Heizanlage. Ist ein Gerät nicht fernablesbar, obwohl es das sein muss (nach dem
  01.12.2021 eingebaut: ab dem Einbau, ältere ab 2027), nennt die Abrechnung die Kürzung von 3 %
  der Heizkosten je Mieter; ist das nur möglich, etwa weil ein einzelnes Gerät in einem sonst nicht
  fernablesbaren System ersetzt wurde (§ 5 Abs. 2 Satz 4 HeizkostenV), sagt sie „bis zu“. Ob die
  Geräte einzeln ersetzt oder als Ganzes neu eingebaut wurden, fragt die Heizanlage, wenn es darauf
  ankommt. Ohne Angaben bleibt es beim
  bisherigen Hinweis ([#214](https://github.com/speedone/mietfuchs/issues/214)).
- **Zweifamilienhaus als Art des Objekts**, mit einem Hinweis, wenn die angelegten Wohnungen nicht
  dazu passen; ob die Ausnahme des § 2 HeizkostenV gilt, richtet sich weiter nach den Wohnungen
  ([#180](https://github.com/speedone/mietfuchs/issues/180)).
- **Eigene Heizperiode.** Rechnet Ihr Messdienst die Heizkosten etwa von Mai bis April ab, stellen
  Sie unter Stammdaten → Heizung den Zeitraum der Heizung ein, mit Vorschau. Die Heizkosten einer
  Heizperiode stehen dann in der Betriebskostenabrechnung des Jahres, in dem sie endet; vorhandene
  Heizpositionen kommen dorthin. Die Einrichtung erklärt dazu die drei Wege (Heizperiode des
  Messdienstes in der Abrechnung des Kalenderjahres, das ganze Objekt auf den Zeitraum des
  Messdienstes umstellen, den Messdienst auf den 31.12. umstellen lassen) mit Vor- und Nachteilen
  und schlägt bei einer gemeinsamen Vorauszahlung den ersten vor. Wer in diesem Jahr nicht mehr im Haus wohnte, bekommt eine
  Abrechnung nur mit seinen Heizkosten; Mietfuchs empfiehlt dafür die frühere Frist und sagt, bis
  wann die Abrechnung des Messdienstes anzufordern ist
  ([#217](https://github.com/speedone/mietfuchs/issues/217)).
- **Getrennte Heizkostenabrechnung.** Werden die Heizkosten mit eigener Vorauszahlung getrennt
  abgerechnet, bekommt jede Heizperiode ihre eigene Heizkostenabrechnung mit eigener Frist und
  eigenem Abschluss. Beim Einschalten teilt eine Vorschau die bisherige Vorauszahlung in
  Heizvorauszahlung und übrige Vorauszahlung, erfasst Jahreskorrekturen neu und nennt die Fristen;
  ausgeschaltet wird erst ab der ersten Heizperiode, die nicht abgeschlossen ist. Wer bei der Frage
  nach dem Zeitraum der Heizung „getrennt“ antwortet, kommt gleich zur Aufteilung; ändert das
  Aufteilen oder ein Wechsel der Heizperiode schon begonnene Abrechnungen, nennt die Vorschau Frist und
  Ergebnis vorher und nachher, und bei abgelaufener Frist wird erst nach Bestätigung gespeichert.
  Ein Mietverhältnis, das in einem älteren Stand geöffnet war, überschreibt die aufgeteilten
  Vorauszahlungen nicht mehr: Mietfuchs lädt nach jeder Änderung an der Heizung neu und lehnt das
  Speichern eines veralteten Formulars ab, statt die Heizvorauszahlung still zu löschen. Die
  Heizkostenabrechnung spricht von Heizkosten und Heizkostenvorauszahlung, die
  Betriebskostenabrechnung daneben von der Vorauszahlung für die übrigen Nebenkosten. Jeder Monat der
  Vorauszahlung wird genau einmal angerechnet. Am Mietverhältnis steht die Heizvorauszahlung in einer
  eigenen Gruppe, die nennt, welche Heizung sie verlangt; das Lexikon erklärt den Begriff. Mietkonto und Mietverhältnis zeigen beide
  Vorauszahlungen, das Cockpit jede Heizkostenabrechnung mit ihrer Frist
  ([#217](https://github.com/speedone/mietfuchs/issues/217)).

- **CO₂-Kosten beim Messdienst und bei der Eigentümergemeinschaft.** Auf der neuen Seite
  „Heizkosten“ (sichtbar ab einer Heizanlage) tragen Sie die CO₂-Angaben der Heizkostenabrechnung
  ein: ob es eine Zeile „Abzüglich CO₂-Kosten Vermieter“ gibt, die Summe der Kosten aller Nutzer und
  die Zahlen der CO₂-Seite. Eine Probe zeigt, ob der Betrag Ihrer Position dazu passt. Beim
  Vorwegabzug steht der CO₂-Anteil des Vermieters als eigener Grund beim Vermieter und in der
  Steuerübersicht als Werbungskosten, der Teil Ihrer eigenen Wohnung im Eigenanteil; weist der
  Messdienst die CO₂-Kosten nur aus, bekommt jeder Mieter eine eigene Abzugszeile. Die Abrechnung
  druckt die Einstufung und die Grundlagen mit (§ 7 Abs. 3 CO2KostAufG); fehlen der CO₂-Ausstoß
  insgesamt oder die Wohnfläche, sagt die Abrechnung, dass Mieter kürzen dürfen. Das Kostenformular
  nennt, welcher Betrag der Messdienstabrechnung gemeint ist, und die Probe rechnet in Worten vor
  ([#97](https://github.com/speedone/mietfuchs/issues/97), [#209](https://github.com/speedone/mietfuchs/issues/209)).
- **Warmwasser laut Messdienst.** Hat der Messdienst die Wärme für das Warmwasser mit einer Formel
  bestimmt, ohne dass deren Voraussetzung vorliegt (§ 9 Abs. 2 Satz 2 bzw. 4 HeizkostenV), nennt die
  Abrechnung die Kürzung von 15 % je Mieter auf seine Heiz- und Warmwasserkosten (§ 9 Abs. 2 Satz 1,
  § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 12.01.2022, VIII ZR 151/20)
  ([#211](https://github.com/speedone/mietfuchs/issues/211)).
- Anleitung „CO₂-Kosten der Heizung aufteilen“ und Lexikon-Einträge zur CO₂-Aufteilung, Einstufung,
  Fläche, Abzugszeile und zum Warmwasseranteil.
- **Rechnungen des Versorgers als Lieferungen.** Auf der Seite „Heizkosten“ tragen Sie Gas-,
  Fernwärme- und Stromrechnungen mit ihrem Rechnungszeitraum ein. Reicht eine Rechnung über die
  Heizperiode hinaus, teilt Mietfuchs sie auf: nach einem eingetragenen Anteil, einem Zählerstand
  zum Stichtag, einer Zwischenrechnung, Teilmengen der Rechnung, den Gradtagzahlen Ihres Orts oder
  der Gradtagszahlentabelle; feste Preisbestandteile nach Tagen. Bei freien Schlüsseln verknüpfen
  Sie die Positionen mit ihrer Rechnung; der Teil einer anderen Heizperiode steht dann als eigene
  Zeile bei den Mietern und als Gegenbuchung bei Ihnen, und jede Rechnung ist über die Jahre genau
  einmal verteilt. Heizkosten gehören in die Heizperiode, in der der Brennstoff verbraucht wurde
  (BGH VIII ZR 156/11) ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- **Rückfrage beim Abschließen, wenn eine Rechnung fehlt.** Fehlt für einen Teil der Heizperiode
  noch eine Rechnung, fragt Mietfuchs nach: abwarten (die Vorgabe, mit dem Ende der Frist), mit
  Vorbehalt schätzen oder ohne Schätzung abschließen. Eine Schätzung nennt ihre Grundlage; ob eine
  noch fehlende Versorgerrechnung geschätzt werden darf, ist höchstrichterlich nicht entschieden.
  Kommt die Rechnung später, nennt die Abrechnung die Differenz, vor und nach Ablauf der Frist mit
  dem, was Sie tun können (§ 556 Abs. 3 Satz 3 BGB); bei zu hoher Schätzung die Gutschrift je Mieter
  ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- Anleitung „Gasrechnung über die Heizperiode hinaus“ und Lexikon-Einträge zu Lieferung, festem
  Preisbestandteil, Schätzung mit Vorbehalt, Nichtwohngebäude, Beschränkungen und Fernwärme aus dem
  Emissionshandel.
- **CO₂-Kosten selbst aufteilen.** Mit den Lieferungen teilt Mietfuchs die CO₂-Kosten bei freien
  Schlüsseln selbst auf, und auch dann, wenn der Messdienst nicht aufgeteilt hat: Einstufung nach
  dem auf die Heizperiode umgerechneten Ausstoß, § 8 (Nichtwohngebäude) und § 9 (Beschränkungen)
  CO2KostAufG, der Abzug je Mieter nach seinem Anteil am Brennstoff; Wärme aus dem Emissionshandel
  bei einem ersten Anschluss nach dem 01.01.2023 ohne Aufteilung (§ 2 Abs. 4 Satz 2 CO2KostAufG). Die
  Abrechnung druckt die Grundlagen und den Block „Brennstoff“ mit
  ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- **Brennstoffvorrat bei Heizöl, Flüssiggas, Pellets, Holz und Kohle.** Auf der Seite „Heizkosten“
  tragen Sie Lieferungen mit Lieferdatum und Menge ein und je Heizperiode in der Karte „Vorrat“ den
  Endbestand, den Anfangsbestand nur in der ersten Heizperiode; danach ist er der Endbestand der
  Vorperiode. Mietfuchs rechnet daraus den verbrauchten Brennstoff (Anfangsbestand + Lieferungen −
  Endbestand) und bewertet den Endbestand wie die Messdienste zu den Preisen der jüngsten Lieferungen.
  Verteilen Sie die Heizkosten selbst nach Schlüsseln, tragen die Mieter den Verbrauch, mit den Zeilen
  „aus dem Vorrat“ und „im Vorrat“ (§ 7 Abs. 2 HeizkostenV, BGH VIII ZR 156/11); hat der Messdienst die
  CO₂-Kosten nicht aufgeteilt, teilt Mietfuchs sie nach dem verbrauchten Brennstoff auf. Brennstoff
  mit Rechnung vor dem 01.01.2023 zählt für die Einstufung, trägt aber keine CO₂-Kosten (§ 11 Abs. 2
  Satz 2 CO2KostAufG). Die Abrechnung druckt die Bestandsrechnung mit
  ([#97](https://github.com/speedone/mietfuchs/issues/97),
  [#99](https://github.com/speedone/mietfuchs/issues/99)).
- Lexikon-Eintrag „Brennstoffvorrat“.
- **Mehrere Heizanlagen in einem Objekt.** In den Stammdaten legen Sie mit „+ weitere Heizanlage“ eine
  zweite Anlage an, etwa für ein zweites Haus, das mit dem ersten abrechnet. Jede Anlage hat einen Namen
  und ihre Wohnungen; die bisherige bekommt beides im selben Schritt. Jede Anlage wird für die
  CO₂-Aufteilung für sich eingestuft, außer sie steht nach Ihrer Angabe im selben Gebäude wie eine
  andere: Dann werden beide gemeinsam eingestuft, über den Ausstoß aller Anlagen und die Fläche aller
  versorgten Wohnungen, eine eingetragene Fläche je Anlage eingerechnet (§ 5 Abs. 1 Satz 1 und 2
  CO2KostAufG; eine Auslegung, höchstrichterlich nicht geklärt). Die erste Anlage wird nicht nach dem
  Gebäude gefragt; entfernen Sie eine Anlage, auf die andere verweisen, bleiben diese im selben Gebäude. Verteilt eine Heizposition über Wohnungen beider Anlagen, sagt die
  Abrechnung das als Fehler an der Position, mit der Kürzung um 3 % und dem Handgriff; verteilt wird sie
  weiter wie bisher. Auf den Seiten Kosten und Zähler wählen Sie ab zwei Heizanlagen die Anlage; die Wahl
  beteiligt an der Position die Wohnungen der Anlage
  ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- **Etagenheizungen, deren Vertrag Sie haben.** Unter „Jede Wohnung hat eine eigene Heizung“ mit „Ich
  habe den Vertrag“ legt Mietfuchs eine Etagenheizung an. Die Rechnung jeder Wohnung ordnen Sie dieser
  Wohnung direkt zu und tragen sie auf der Seite Heizkosten mit ihrer Wohnung ein. Die CO₂-Einstufung
  rechnet über die vermieteten Wohnungen mit eigener Heizung und deren Gesamtwohnfläche (§ 5 Abs. 1
  Satz 2 CO2KostAufG); jeder Mieter bekommt den Anteil des Vermieters an den CO₂-Kosten seiner Wohnung
  nach seinem Anteil an deren Heizkosten, ein Leerstand bleibt beim Vermieter. Jede Wohnung braucht
  dafür einen eigenen Gaszähler. Für Etagenheizungen gilt die Heizkostenverordnung nicht, und ob Sie die
  Gaskosten umlegen dürfen, ist nicht geklärt; die Abrechnung sagt das
  ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- **Heizung erneuert (Kessel getauscht).** Wird die Heizung erneuert, etwa Öl gegen Gas, wählen Sie bei der
  Heizanlage „Heizung erneuert (Kessel getauscht)“: Die bisherige Anlage endet am Tag vor dem Tausch, eine
  neue beginnt mit denselben Wohnungen; auch ein zweiter Tausch geht, und das Entfernen der neuen Anlage
  macht den Tausch rückgängig; entfernen Sie eine Anlage aus der Mitte, übernimmt die nächste ihren
  Zeitraum. Bleibt der Brennstoff im Tank derselbe, fragt Mietfuchs „Verheizt der neue Kessel den
  Brennstoff im Tank weiter?“: Mit Ja wird der Restbestand ihr Anfangsbestand, auch wenn die neue Anlage im
  Jahr des Tauschs noch keine eigene Rechnung hat; mit Nein und bei anderem Brennstoff tragen ihn die Mieter
  nicht, denn sie tragen nur den verbrauchten Brennstoff, und er steht mit seinem Wert bei Ihrem Anteil.
  Eine Rechnung der alten Anlage, die Sie erst im Folgejahr buchen, rechnet Mietfuchs dem Zeitraum der
  Lieferung zu. Bleibt Gas über denselben Zähler, braucht es
  keinen Tausch. Eingestuft wird
  das Gebäude im Jahr des Tauschs über den Ausstoß beider Anlagen (§ 5 Abs. 1 Satz 1 CO2KostAufG). Die
  Steuerübersicht nimmt die Rechnungen wie bisher voll. Neue Anleitung „Heizung erneuert, zweite
  Heizanlage oder Etagenheizung“ und Lexikon-Einträge „Etagenheizung“ und „Heizung erneuert
  (Kesseltausch) und Restbestand“ ([#97](https://github.com/speedone/mietfuchs/issues/97)).

- **Heizkosten selbst abrechnen.** Wer Wärme- und Warmwasserzähler jeder Wohnung selbst abliest, wählt in
  den Stammdaten bei der Heizung „Ich selbst, mit Zählern oder Heizkostenverteilern“. Mietfuchs verteilt
  dann nach der Heizkostenverordnung: Grund- und Verbrauchskosten je Topf, den Warmwasseranteil aus der
  gemessenen Wärme am Speicher, beim Mieterwechsel den abgelesenen Verbrauch und die Grundkosten nach
  Gradtagen; Leerstand, Eigennutzung und Pauschale als eigene Nutzer. Die Abrechnung druckt die Preise je
  m², kWh und m³. Fehlt eine Zwischenablesung, sagt die Abrechnung, um wie viel die Mieter kürzen dürfen.
  Die Seite Heizkosten zeigt die Ablesungen als Ampel und druckt das Ableseergebnis je Wohnung
  ([#99](https://github.com/speedone/mietfuchs/issues/99)). Die eigene Abrechnung gilt ab der Heizperiode,
  für die Sie sie einrichten; frühere bleiben bei ihrem Schlüssel. Nach einem Kesseltausch gilt der Anteil
  nach Verbrauch weiter, und der Tausch fragt den Stand des Wärmezählers am Warmwasserspeicher ab. Den
  vorgeschriebenen Anteil bei Öl- und Gasheizung können Sie auch in einer begonnenen Heizperiode
  nachtragen. Die Angaben nach § 6a HeizkostenV druckt die Abrechnung mit (siehe unten).
- Bei einer Wärmepumpe fragt die Einrichtung auch, ob sie erst nach dem Stichtag der Verordnung
  eingebaut wurde.
- **Warmwasser ohne Wärmezähler.** Bei der eigenen Heizkostenabrechnung bestimmt Mietfuchs den
  Warmwasseranteil auch nach den beiden Formeln des § 9 Abs. 2 HeizkostenV, aus dem gemessenen
  Warmwasser (mit Vorschlag aus den Warmwasserzählern) oder aus der Wohnfläche. Die Faktoren 1,11
  (Erdgas nach Brennwert), 1,15 (Wärmelieferung) und 0,30 (monovalente Wärmepumpe, für Zeiträume ab
  01.10.2024) gelten nur für diese Formelwerte. Brennstoff in Litern, Kubikmetern oder Kilogramm wird
  mit dem Heizwert laut Rechnung umgerechnet, hilfsweise und nur bei Heizkesseln mit der Tabelle der
  Verordnung. Wird ohne zulässigen Grund nach einer Formel abgerechnet, nennt die Abrechnung die
  Kürzung um 15 % je Mieter. Der Ausdruck nennt Anteil, Verfahren, Rechenweg und die Herkunft jedes
  Heizwerts ([#211](https://github.com/speedone/mietfuchs/issues/211),
  [#99](https://github.com/speedone/mietfuchs/issues/99)).
- Hinweise, wenn der Heizwert aus der Tabelle stammt und wenn der Warmwasseranteil ungewöhnlich ist
  (unter 5 oder über 50 %, nur zur Prüfung).
- Wärmepumpe in Abrechnungszeiträumen, die vor dem 01.10.2024 beginnen: Die Heizanlage fragt, ob die
  Wärmepumpe mehr als die Hälfte der Wärme des Gebäudes liefert. Dann galt die Heizkostenverordnung damals
  nicht (§ 11 Abs. 1 Nr. 3 Buchst. a in der alten Fassung): ein Hinweis, keine Kürzungsbeträge, und Heizung
  und Warmwasser werden gemeinsam nach dem Heizschlüssel verteilt, ohne Warmwasseranteil. Ohne Antwort
  rechnet Mietfuchs ebenso, warnt aber und beziffert je Mieter die mögliche Kürzung um 15 %.
- Die Heizanlage fragt bei einer Wärmepumpe und bei eigener Abrechnung, ob sie die Wärme allein erzeugt.
- An einer Gasrechnung lässt sich angeben, ob die Kilowattstunden nach Brennwert oder nach Heizwert
  berechnet sind, an einer Lieferung mit Menge der Heizwert laut Rechnung oder die Zeile der Tabelle.
  Beide lassen sich auch nach dem Abschluss einer Heizperiode nachtragen.
- Mengen mit Tausenderpunkt („3.000“) liest die Seite Heizkosten jetzt wie Beträge als dreitausend. Beim
  Heizwert und beim Volumen des Warmwassers fragt sie bei „11.325“ nach, ob 11,325 oder 11325 gemeint ist;
  einen Heizwert außerhalb des üblichen Bands der Einheit lehnt Mietfuchs mit einem Satz ab.
- **Eigene Heizkostenabrechnung nach Heizkostenverteilern.** Je Gerät Skala (Einheits- oder
  Produktskala) und Bewertungsfaktor, der Stichtagswert laut Anzeige als eigene Eingabe; die Abrechnung
  nennt jedem Mieter seine Geräte mit Einheiten, Skala und Faktor und zählt den Verbrauch in Einheiten.
  Dazu die Werte eines Ablesedienstes je Wohnung und Nutzungszeitraum auf der Seite Heizkosten, womit auch
  Verdunster und Funk-Heizkostenverteiler abgedeckt sind; liefert der Dienst Warmwasserwerte, zählen sie
  statt der Warmwasserzähler. Mieterwechsel, Leerstand und Zwischenablesung gelten wie bei Wärmezählern
  ([#99](https://github.com/speedone/mietfuchs/issues/99)).
- Hinweise: Bewertungsfaktor oder Skala fehlt (die Anlage wird dann nicht verteilt), Stichtag eines Geräts
  mitten in der Heizperiode, und verschiedene Geräte in einer Anlage. Die dafür nötige Vorerfassung nach
  § 5 Abs. 7 HeizkostenV kommt später ([#218](https://github.com/speedone/mietfuchs/issues/218)); bis
  dahin bleibt der Weg über den Messdienst.
- Womit der Verbrauch erfasst wird, gehört zu jedem Zeitraum der eigenen Heizkostenabrechnung: Wer die
  Geräte zum Beginn einer Heizperiode wechselt und die Einrichtung ab dieser Heizperiode neu durchläuft,
  rechnet frühere Heizperioden weiter mit den früheren Geräten. Skala und Faktor eines Geräts, dessen
  Ablesungen in einer abgeschlossenen Heizperiode zählen, sind gesperrt; ein Gerät mit anderem Faktor ist
  ein neuer Zähler. Ebenso gehört die Warmwasserbereitung zum Zeitraum; eine Änderung gilt ab der Heizperiode,
  ab der Sie die Einrichtung neu durchlaufen.
- Gezählt wird ein Gerät nur in den Heizperioden, die seine Ablesungen überdecken: Ein ausgebauter
  Wärmezähler und ein neuer Heizkostenverteiler mit dem Wechsel am 31.12. sperren keine der beiden
  Heizperioden, und ein Heizkostenverteiler neben dem Wärmezähler derselben Wohnung stört nicht, solange eines
  der beiden die ganze Heizperiode abdeckt. Wechselt das Gerät einer Wohnung mitten in der Heizperiode, etwa am
  30.06., verteilt Mietfuchs die Anlage nicht und nennt den Weg, statt den Verbrauch des alten Geräts still
  wegzulassen.
- Positionen, Verteilung und Ansicht einer Heizperiode richten sich nach deren Warmwasserbereitung, auch wenn
  die Anlage sie später geändert hat: Eine Wartung 2025 „für Heizung und Warmwasser“ behält ihr Ziel, und ein
  Ziel, das nicht passt, ersetzt die Seite Kosten nicht mehr still, sondern meldet es am Feld.
- Beim Mieterwechsel nennt die Abrechnung jedem Mieter nur seine Geräte und Werte in seinem Zeitraum; das
  Ableseergebnis nennt am Stichtag den Stichtagswert. Der Ablesedienst kann die Heizung in Einheiten oder kWh
  nennen, das Warmwasser in m³. Nach einem Kesseltausch rechnet die neue Anlage mit denselben Werten des
  Ablesedienstes. Verdunster lassen sich nicht aus der Ferne ablesen; Lexikon und Karte nennen die Frist bis
  zum 31.12.2026 (§ 5 Abs. 3 HeizkostenV) und die Kürzung um 3 % danach.
- Eigene Heizkostenabrechnung: Fällt ein Zähler oder Heizkostenverteiler aus oder kann der Verbrauch aus einem
  anderen zwingenden Grund nicht ordnungsgemäß erfasst werden, schätzen Sie den Verbrauch der Wohnung auf der
  Seite Heizkosten in der Karte „Schätzung (§ 9a)“ nach einem der drei Wege des § 9a HeizkostenV (vorbelegt:
  Durchschnitt des Gebäudes je m²), mit Grund, Begründung (sie steht auf der Abrechnung des Mieters) und
  Bestätigung. Wer bis zu einem Mieterwechsel gültig abgelesen ist, behält seinen Wert. Betrifft die Schätzung
  mehr als 25 % der Fläche, verteilt Mietfuchs die Kosten dieses Topfs nur nach Fläche; der Dialog nennt den
  Flächenanteil vorher, und dass Mietfuchs dabei die ganze Fläche einer Wohnung zählt, ist als Auslegung
  benannt. Eine Schätzung neben vollständigen Ablesungen wird gemeldet. Wechselt danach die Erfassung der
  Heizperiode, rechnet die Schätzung nicht mehr, bis Sie sie neu eintragen. Auch ein Gerätewechsel mitten in der Heizperiode lässt sich so
  abrechnen. ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Heizkostenabrechnung mit den Informationen nach § 6a HeizkostenV: Die Abrechnung druckt je Mieter die
  eingesetzten Energieträger, die Steuern und Abgaben laut Rechnung, die Entgelte der Erfassung, Kontaktadressen
  zum Energiesparen, beim Verbrauchervertrag die Information zur Streitbeilegung und, bei eigener Abrechnung,
  den Vergleich mit einem Durchschnittsnutzer und den witterungsbereinigten Vergleich mit dem vorhergehenden
  Abrechnungszeitraum als Balken, beides nur mit den eigenen Zahlen des Mieters; bei Fernwärme die jährlichen Treibhausgasemissionen.
  Den Vergleichswert des Durchschnittsnutzers und die Klimafaktoren tragen Sie auf der Seite Heizkosten in der
  Karte „Angaben zur Abrechnung (§ 6a)“ mit ihrer Quelle ein; einen Durchschnitt des eigenen Hauses rechnet
  Mietfuchs nicht, denn die Begründung der Verordnung schließt ihn aus. Bei Heizkostenverteilern und freien
  Schlüsseln bestätigen Sie dort, dass der Vergleich Ihres Ablesedienstes beiliegt. Fehlt einem Mieter eine
  Angabe, nennt die Abrechnung seine Kürzung um 3 %, einmal, auch wenn zugleich die monatliche
  Verbrauchsinformation fehlt; ist nur die Wärme nach § 11 ausgenommen, nur auf den Anteil Warmwasser. Ist sein
  Verbrauch nach § 9a geschätzt, verlangt Mietfuchs für ihn nur die Mindestangaben (Kontaktinformationen,
  Streitbeilegung) und nennt keine Kürzung; das je Mieter anzuwenden ist eine Auslegung. Ob die Abrechnung auf dem Verbrauch beruht und damit die
  volle Pflicht gilt, entscheidet, wie Mietfuchs tatsächlich verteilt, auch bei freien Schlüsseln.
  ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Karte „Ausnahmen und Vereinbarungen“ auf der Seite Heizkosten, je Heizperiode: Ausnahme nach § 11
  HeizkostenV, für die Wärme oder für Wärme und Warmwasser, die abweichende Vereinbarung im Zweifamilienhaus mit
  eigener Wohnung (§ 2) und die Bestätigung, dass die Mieter die monatliche Verbrauchsinformation anders
  bekommen. Jede Antwort gilt ab dieser Heizperiode und ändert keine frühere. Unter der Ausnahme nennt Mietfuchs
  für den ausgenommenen Teil keine Kürzung nach § 12, und sind Wärme und Warmwasser ausgenommen, werden die
  CO₂-Kosten nur bei vereinbarter Abrechnung aufgeteilt (§ 2 Abs. 7 CO2KostAufG); die Vereinbarung nach § 2
  hebt nur die Kürzung um 15 % auf, die Informationspflichten bleiben. Ist „nach Wohnfläche“ vereinbart, verteilt
  die eigene Heizkostenabrechnung nach der Fläche, auch wenn Ablesungen fehlen. Wirkt eine Angabe an einer abgeschlossenen Heizperiode vorbei
  auf eine offene, fragt die Karte vorher nach.
  ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Monatliche Verbrauchsinformation: Rechnen Sie die Heizkosten selbst ab und sind Zähler als fernablesbar
  eingetragen, erstellt Mietfuchs auf der Seite Heizkosten in der Karte „Monatliche Verbrauchsinformation“ je
  Mieter und Monat die Information nach § 6a HeizkostenV aus den Zählerständen genau am Monatsende, nie
  geschätzt: Verbrauch der Heizung in kWh, Warmwasser in m³ und getrennt davon umgerechnet in kWh (angelehnt
  an § 9 Abs. 2 Satz 2, ohne Summe), Vergleich mit Vormonat und Vorjahresmonat desselben Mieters und mit einem
  Durchschnittsnutzer, dessen Vergleichswert Sie mit Quelle eintragen. Das Blatt je Mieter lässt sich drucken
  und nennt keinen anderen Nutzer; den Tag der Mitteilung vermerken Sie je Monat. Fehlt ein Monat oder ist er
  unvollständig, nennt die Abrechnung die Monate und je Mieter einmal die Kürzung um 3 %, für Mieter mit nicht
  ganz fernablesbarer Wohnung mit dem Vorbehalt der Einzelfallprüfung; beides ist als Auslegung gekennzeichnet,
  abgezogen wird nichts. Heizkostenverteiler ergeben keine kWh, dann erstellt der Ablesedienst die Information.
  Bei getrennt bereitetem Warmwasser tragen Sie die mittlere Warmwassertemperatur für die Umrechnung in derselben
  Karte ein. Mietfuchs verlangt die Information für jeden Monat, auch außerhalb der Heizperiode (Auslegung).
  Gilt die Verordnung für eine Wärmepumpe noch nicht (§ 12 Abs. 3 HeizkostenV) oder galt die frühere Ausnahme für
  Gebäude mit überwiegend Wärme aus der Wärmepumpe, fordert die Karte wie die Abrechnung keine Monate ein.
  ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Mehr als 70 % nach Verbrauch, wenn es mit den Mietern vereinbart ist (§ 10 HeizkostenV), in der
  Einrichtung und auf der Seite Heizkosten; nie mehr als 100 %.
  ([#99](https://github.com/speedone/mietfuchs/issues/99))
- **CO₂-Angaben geprüft** ([#97](https://github.com/speedone/mietfuchs/issues/97)): Die Abrechnung prüft
  kg und CO₂-Kosten jeder erfassten Rechnung gegen die Standardwerte der EBeV 2030, den CO₂-Preis des
  Lieferjahres (2021 bis 2026), bei Fernwärme den Durchschnittspreis des Emissionshandels, und die
  Umsatzsteuer, einschließlich des ermäßigten Satzes für Gas und Wärme vom 01.10.2022 bis 31.03.2024 und
  eines Mischsatzes bei Rechnungen über die Stichtage. Abweichungen nennt sie als Hinweis; keine Zahl
  ändert sich. Den CO₂-Preis 2027 und spätere Werte, die das Umweltbundesamt noch nicht veröffentlicht
  hat, können Sie in den Einstellungen mit Quelle eintragen; bringt ein Update den amtlichen Wert, gilt
  dieser.
- **Ausdruck „CO₂-Angaben für den Messdienst“** ([#210](https://github.com/speedone/mietfuchs/issues/210)):
  Auf der Seite Heizkosten stellt Mietfuchs je Heizperiode die Angaben der Rechnungen (kg CO₂, CO₂-Kosten,
  Emissionsfaktor, Energiegehalt, Menge, Betrag), den Anfangsbestand eines Vorrats, die Fläche und die
  Angaben zu §§ 8, 9 CO2KostAufG zum Drucken und Weitergeben zusammen. Die Summe enthält nur, was auch die
  Abrechnung zählt; stornierte Rechnungen, abgedeckte Schätzungen und Rechnungen vor 2023 stehen mit
  einem Vermerk darin. Hinweise der Prüfung stehen auch an der Lieferung. Unter der Summe der Rechnungen
  (nicht abgegrenzt) steht, was die Abrechnung daraus macht: beim Vorrat Endbestand und Verbrauch in der
  Heizperiode, sonst der Teil der Rechnungen in der Heizperiode, dazu die Einstufung laut Abrechnung.
- **Betriebsstrom der Heizung** ([#212](https://github.com/speedone/mietfuchs/issues/212)): Eine
  Heizposition lässt sich als Betriebsstrom kennzeichnen, der über den Stromzähler des Hauses läuft.
  Steht beim Allgemeinstrom kein Abzug in gleicher Höhe, nennt die Abrechnung den Betrag, der doppelt
  verteilt wird (§ 7 Abs. 2, § 8 Abs. 2 HeizkostenV; BGH, Urteil vom 03.06.2016, V ZR 166/15). Die
  Karte „Betriebsstrom“ auf der Seite Heizkosten schätzt ihn nach Leistung der Geräte und Heiztagen,
  auf Wunsch mit eigenen Tagen je Gerät, nimmt den Zwischenzähler oder einen selbst geschätzten Betrag
  mit Grundlage und legt Betriebsstrom und Abzug gemeinsam an; der Euro-Betrag ist der Anteil am
  Rechnungsbetrag einschließlich Grundpreis. Die Grundlage der Schätzung bleibt an beiden Positionen
  gespeichert und steht im Rechenweg, denn bestreitet ein Mieter den Betrag, müssen Sie sie darlegen
  (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c). Einen von Hand erfassten Abzug
  verknüpfen Sie im Kostenformular mit dem Betriebsstrom und mit der Stromrechnung, aus der er stammt;
  er übernimmt deren Verteilung, und die Rechnung lässt sich nicht löschen, solange er besteht. Die
  Abrechnung meldet einen Abzug, der anders verteilt ist als seine Rechnung, und mehr Abzug als Rechnung. Die Karte bietet nur Stromrechnungen an, die
  die Heizperiode berühren, übernimmt deren Jahr der Zahlung (auch bei Abrechnung von Mai bis April),
  zeigt, was schon gebucht ist, und fragt bei einer zweiten Buchung zurück; mehr Abzug als Rechnung
  lehnt auch das Kostenformular ab, und ein Wechsel des Abrechnungszeitraums nimmt Rechnung und Abzüge
  gemeinsam mit. Steht der Allgemeinstrom in
  einer abgeschlossenen Abrechnung, legt die Karte nichts an; ein Abzug, der dort nach dem Abschluss
  angelegt oder geändert wurde, zählt nur mit dem, was die zugestellte Abrechnung gutgeschrieben hat, und
  der Hinweis sagt je Fall, was zu tun ist und wo nach Ablauf der Frist die Grenze liegt (§ 556 Abs. 3
  Satz 3 BGB). Bei Wärmepumpe und Stromheizung gehört der Strom zur Wärmeerzeugung zu den Heizkosten,
  aber nicht als Betriebsstrom (§ 7 Abs. 2 HeizkostenV nennt ihn neben den Brennstoffen); läuft er über
  den Hauszähler, kennzeichnen Sie seine Heizposition und verknüpfen den Abzug, als Auslegung von
  Mietfuchs gekennzeichnet. Umwälzpumpen und Regelung kennzeichnen Sie dort als Betriebsstrom, bei
  Fernwärme die der Hausanlage (§ 7 Abs. 4, § 8 Abs. 4 HeizkostenV). Einen Bruchteil der
  Brennstoffkosten lässt der BGH für Wohnungseigentümer als Schätzgrundlage zu; Mietfuchs rechnet keinen
  Prozentsatz vor, das Lexikon nennt die Literaturwerte. In der Steuerübersicht zählt die Stromrechnung des
  Allgemeinstroms in jedem Steuerjahr genau einmal zu den Werbungskosten
  ([#268](https://github.com/speedone/mietfuchs/issues/268)): Ein Abzug, den Sie nicht umlegen und selbst
  tragen, mindert nur die Abrechnung an die Mieter, und Betriebsstrom, der zugleich in den Heizkosten steht,
  zählt nicht doppelt. Die Übersicht zeigt dafür die Zeile „Betriebsstrom der Heizung“ beim Allgemeinstrom,
  bei Eigennutzung mit dem privaten Teil nach Ihrem Eigenanteil an den Heizkosten der verknüpften Anlage, bei einem
  Abzug ohne Verweis nach der Fläche des ganzen Gebäudes (beides eine Auslegung), und
  auch das ZIP „Belege für die Steuer“ führt sie. Im Kostenformular heißt der Abzug ohne Verweis ohne
  Messdienst „Ja, ich lege ihn nicht um und trage ihn selbst“. Stehen Abzug und Betriebsstrom in verschiedenen
  Steuerjahren, verschiebt sich in der Anlage V nichts mehr; jedes Jahr zeigt die in ihm bezahlten Rechnungen. Der
  Hinweis dazu und der Satz in der Vorschau beim Wechsel des Abrechnungszeitraums entfallen deshalb. Zeigt ein Abzug
  auf eine Position, die nicht als Betriebsstrom in den Heizkosten gekennzeichnet ist, nennt der Rechenweg den Verweis
  zum Prüfen; steht neben einem abweichenden verknüpften Abzug einer ohne Verweis, sagt der Hinweis, dass dieser Teil
  richtig erfasst ist. Die Abrechnung an die Mieter ändert sich nicht.
- **Hinweis, wenn der Betriebsstrom der Heizung fehlt** ([#224](https://github.com/speedone/mietfuchs/issues/224)):
  Hat eine Zentralheizung mit Brenner im Abrechnungszeitraum weder einen Betriebsstrom noch einen Abzug beim
  Allgemeinstrom, sagt die Abrechnung das, mit dem Weg über die Karte „Betriebsstrom“ (§ 7 Abs. 2, § 8 Abs. 2
  HeizkostenV; § 2 Nr. 4 Buchst. a BetrKV; BGH, Urteil vom 03.06.2016, V ZR 166/15). Der Hinweis ist eine
  Auskunft und färbt das Cockpit nicht. Ohne Angabe an der Heizanlage schweigt er bewusst, sobald für die Anlage
  irgendeine Heizposition „Betrieb“ erfasst ist, auch wenn es nur die Wartung ist, und ebenso bei Fernwärme, bei
  einer Heizung mit Messdienst und ohne Allgemeinstrom: Dort lässt sich ohne weitere Angabe nicht erkennen, ob
  der Betriebsstrom fehlt.
- **Angabe an der Heizanlage, wie der Betriebsstrom erfasst ist** ([#266](https://github.com/speedone/mietfuchs/issues/266)):
  Auf der Seite Heizkosten fragt die Karte „Betriebsstrom der Heizung“ bei einer Zentralheizung mit Brenner ohne
  Messdienst, ob die Heizung einen eigenen Stromvertrag mit eigener Rechnung hat oder über die Stromrechnung des
  Hauses läuft, auch mit Zwischenzähler. Mit „über die Stromrechnung des Hauses, beim Allgemeinstrom abgezogen“
  meldet die Abrechnung „Abzug des Betriebsstroms fehlt“, wenn beim Allgemeinstrom kein Abzug steht, auch wenn
  die Wartung als Heizposition „Betrieb“ erfasst ist; das ist die Lage aus BGH, Urteil vom 03.06.2016,
  V ZR 166/15 (Wohnungseigentum), und BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07 (Mietrecht):
  Betriebsstrom im Allgemeinstrom ohne Abzug, und eine erfasste Wartung ändert daran nichts. Dieser Hinweis
  färbt das Cockpit gelb. Ist die Heizposition „Betrieb“ schon der Betriebsstrom selbst, sagt er, wie man ihn
  nicht doppelt anlegt, und er nennt den netto eingetragenen Allgemeinstrom (BGH, Urteil vom 20.01.2016,
  VIII ZR 93/15). Mit „eigener Stromvertrag, Rechnung als Heizposition erfasst“ weist die Abrechnung darauf hin,
  wenn keine Heizposition „Betrieb“ erfasst ist; das ist eine Auskunft. Mit „eigener Stromvertrag, die Kosten
  trägt der Vermieter selbst“ schweigt der Hinweis. Ohne Angabe bleibt alles wie bisher; die Angabe ändert keine
  Zahl der Abrechnung und übersteht den Kesseltausch.
- **Hinweis, wenn der Strom einer Wärmepumpe im Allgemeinstrom mitlaufen kann** ([#253](https://github.com/speedone/mietfuchs/issues/253)):
  Hat eine Wärmepumpe oder ein Elektrokessel keine eigene Stromrechnung und steht beim Allgemeinstrom kein
  Abzug, weist die Abrechnung darauf hin. Seit dem 01.01.2024 zählt § 2 Nr. 4 Buchst. a BetrKV diesen Strom zu
  den Heizkosten, seit dem 01.10.2024 auch § 7 Abs. 2 HeizkostenV, soweit sie für die Anlage gilt; dass er aus dem Allgemeinstrom
  herauszurechnen ist, ist eine Auslegung von Mietfuchs und steht so da. Für Zeiträume vor 2024 kommt der
  Hinweis nicht.
- Beim Wechsel des Abrechnungszeitraums folgt der Abzug des Betriebsstroms immer seiner Stromrechnung, auch
  wenn deren Leistungszeitraum ganz in einem neuen Zeitraum liegt; bisher lehnte der Wechsel das ab. Mehrere
  Abzüge einer Rechnung werden gemeinsam geteilt, sodass aus keinem Teil mehr abgezogen wird, als er beträgt,
  und das Jahr der Zahlung eines Abzugs folgt seinem Betriebsstrom. Die Hilfe am Feld „Jahr der Zahlung (Steuer)“
  erklärt, warum dort das Jahr des Betriebsstroms gilt.

- **Wärmelieferung und Contracting** ([#213](https://github.com/speedone/mietfuchs/issues/213)): Betreibt ein
  Dritter die Heizung im Haus und liefert die Wärme, setzen Sie bei der Heizanlage das Häkchen „Contracting“ und
  wählen den Brennstoff seines Kessels, auch bei einer Wärmepumpe. Die Anlage rechnet dann wie Fernwärme: kein
  Pflichtanteil von 70 % nach Verbrauch (§ 7 Abs. 3 HeizkostenV), Formelwerte für das Warmwasser ÷ 1,15, kein
  Vorrat bei Ihnen, und die Rechnungen des Lieferanten sind Wärmerechnungen. CO₂-Angaben verlangt Mietfuchs nach
  dem Brennstoff des Lieferanten: bei Gas, Öl, Flüssiggas, Kohle und „Etwas anderes“ wie bei Fernwärme, bei
  Pellets, Holz, Strom und Wärmepumpe nicht (§ 2 Abs. 1 Satz 2 CO2KostAufG). Die Informationen nach § 6a
  HeizkostenV nennen den Brennstoff des Kessels und verlangen keine Werte eines Wärmenetzes; nach dem
  Betriebsstrom fragt Mietfuchs wie bei Fernwärme nicht. Bei Contracting mit einer Wärmepumpe rechnet Mietfuchs
  den Warmwasseranteil nur gemessen, denn ob der Formelwert durch 1,15 zu teilen oder mit 0,30 zu malnehmen ist,
  regelt die Verordnung nicht. Die Ausnahme für Gebäude, die überwiegend mit Wärme aus Wärmepumpen versorgt wurden
  (§ 11 Abs. 1 Nr. 3 Buchst. a HeizkostenV in der Fassung bis 30.09.2024), und der Übergang nach § 12 Abs. 3 gelten
  auch bei Contracting mit einer Wärmepumpe, denn beide knüpfen an den Wärmeerzeuger an (§ 1 Abs. 1 Nr. 2: Wärmelieferung
  „auch aus Anlagen nach Nummer 1“; Auslegung am Wortlaut). Wer während laufender Mietverhältnisse umgestellt hat, trägt den Tag der
  Umstellung ein; die Abrechnung nennt dann für die Mieter, deren Vertrag vorher lief, die Voraussetzungen des
  § 556c BGB und die Ankündigung nach der Wärmelieferverordnung (auch bei einer Betriebskostenpauschale, denn
  § 556 Abs. 2 BGB lässt Betriebskosten „als Pauschale oder als Vorauszahlung“ ausweisen; das ist eine Auslegung;
  nicht bei einer Inklusivmiete), bei fehlender oder verspäteter Ankündigung die
  Folge nach § 11 Abs. 3 WärmeLV, und bei vorheriger Eigenversorgung der Mieter die Rechtslage nach BGH,
  Urteile vom 20.05.2026, VIII ZR 46/25 und 47/25 (im entschiedenen Fall jedenfalls die Kosten nach § 7 Abs. 2,
  § 8 Abs. 2 HeizkostenV; ob mehr, hängt von der Vereinbarung ab). Eine Umstellung in einem laufenden Zeitraum
  erfassen Sie mit „Heizung erneuert (Kessel getauscht)“; an einer Anlage mit Lieferungen, Vorrat oder
  CO₂-Angaben oder mit Heizpositionen oder Angaben eines offenen Zeitraums lässt sich das Häkchen nicht umschalten,
  sonst rechnete Mietfuchs auch die Zeit davor um. Der
  Hilfetext zur Energie riet bisher, Contracting als Fernwärme einzutragen; so eingetragene Anlagen bleiben
  Fernwärme und rechnen weiter richtig, nur ohne bekannten Brennstoff. Ohne Häkchen und ohne Tag der
  Umstellung ändert sich keine Zahl und kein Hinweis.
- Eichfrist der Zähler: An jedem Zähler außer Heizkostenverteilern lässt sich eintragen, bis zu welchem Jahr
  er geeicht ist. Aus der Jahreszahl auf dem Zähler („M22“ oder die Jahresangabe der Eichmarke) schlägt
  Mietfuchs das Jahr vor: bei Kalt- und Warmwasserzählern und Wärmezählern sechs Jahre; bei Warmwasser- und
  Wärmezählern bis zur Jahreszahl 2015 fünf Jahre, denn deren Frist lief vor der Verlängerung am 03.11.2021
  ab. Die Änderungsverordnung vom 26.10.2021 enthält keine Übergangsregel. Mietfuchs wendet die Frist von
  6 Jahren auch auf Fristen an, die am 03.11.2021 noch liefen; eine schon abgelaufene Frist lebt nicht wieder
  auf. Das ist eine Auslegung. Der Vorschlag nennt sie. Stammt eine
  Ablesung des Zeitraums aus der Zeit nach Ablauf, warnt die Zähler-Seite und nennt die Beweislast nach dem
  Bundesgerichtshof und die Verlängerung im Stichprobenverfahren; das Cockpit zeigt dazu eine eigene gelbe
  Zeile „Eichfrist“, die Ampel „Zählerstände“ bleibt unberührt. Die Werte werden weiter verwendet, keine Zahl
  einer Abrechnung ändert sich, und wer nichts einträgt, sieht nichts.
  ([#98](https://github.com/speedone/mietfuchs/issues/98))
- **Hälftige Teilung ab 2028 nach §§ 5a, 5b, 5d CO2KostAufG** ([#215](https://github.com/speedone/mietfuchs/issues/215)):
  Bei einer Gas-, Öl- oder Flüssiggasheizung, die nach dem 29.07.2026 in ein bestehendes Gebäude eingebaut
  wurde (§ 43 Abs. 1 GModG), oder einer solchen Heizung in einem Neubau tragen Vermieter und Mieter ab dem
  01.01.2028 die Gasnetzentgelte und die CO₂-Kosten je zur Hälfte, ab dem 01.01.2029 auch die Kosten des
  Pflichtanteils an Biobrennstoff, höchstens für 30 % des verbrauchten Brennstoffs. Mietfuchs teilt anteilig
  nach Anfall, je Rechnung nach Zählerstand, Zwischenrechnung oder Gradtagen; dass auch die CO₂-Kosten nach
  Anfall geteilt werden, ist eine Auslegung und steht so da. Den Anteil des Vermieters an Netzentgelten und
  Biobrennstoff zieht die Abrechnung als eigene Zeile ab (§ 7 Abs. 5); fehlt eine Angabe an der Gasrechnung,
  nennt sie die Kürzung von 3 % je Mieter. Notfalleinbau (§ 5a Abs. 4; nach einem Ausfall 2028 zwölf Monate ab
  dem Einbau, so die Gesetzesbegründung), Neubau mit Bauantrag vor dem 13.05.2026 (§ 5b) und das selbst bewohnte
  Gebäude mit höchstens zwei Wohnungen an einer gemeinsamen Heizung außerhalb angespannter Wohnungsmärkte
  (§ 5d Abs. 3) sind berücksichtigt, ebenso Anlagen, die ein Contractor betreibt. § 9 kürzt nur den Anteil nach
  Stufen, nicht die Hälfte nach § 5a; das ist eine Auslegung zu Ihren Lasten. Neu dafür an der Heizanlage die
  Karte „Heizung nach § 43 GModG“, am Objekt die Frage, ob das Gebäude in einem Gebiet mit angespanntem
  Wohnungsmarkt liegt (mit Geltung der Verordnung), am Mietverhältnis der Tag der Mitteilung nach § 5d Abs. 4
  und an der Lieferung Netzentgelte und Biobrennstoff. Biobrennstoff aus einem Vorrat und die Grenze von 30 % ab
  2040 rechnet Mietfuchs noch nicht ([#227](https://github.com/speedone/mietfuchs/issues/227)); die Abrechnung
  sagt das, außer an jeder Lieferung ab dem 01.01.2029 ist 0 eingetragen (früher gelieferter Brennstoff enthält keinen Pflichtanteil). Das Blatt „CO₂-Angaben für den Messdienst“ nennt die
  Teilung nach § 5a und die Netzentgelte und Biobrennstoffkosten der Rechnungen. Ohne Tag des Einbaus ändert sich
  keine Zahl und kein Hinweis.
- **Mieter heizt selbst, und die CO₂-Erstattung dafür** ([#97](https://github.com/speedone/mietfuchs/issues/97)):
  Am Mietverhältnis lässt sich unter Heizung „Mieter heizt selbst“ wählen, wenn der Mieter Brennstoff oder Wärme
  über einen eigenen Vertrag bezieht, etwa für eine Gastherme oder für eine zentrale Heizung, deren Brennstoff er
  selbst kauft. Wartung und Betriebsstrom, die Sie tragen, rechnet Mietfuchs weiter ab. Die Einrichtung der Heizung
  fragt bei Gas, Öl, Flüssiggas und Kohle, wer den Liefervertrag hat; hat ihn der Mieter, legt sie keine Heizanlage an
  und bietet an, die Mietverhältnisse umzustellen. Versorgt ein Mieter über seinen Vertrag auch Wohnungen anderer,
  rechnet Mietfuchs das nicht. Bei einer zentralen Heizung erinnert die Abrechnung daran, ihren Betriebsstrom beim
  Allgemeinstrom abzuziehen, wenn andere Mieter diesen mittragen; der Abzug für eine andere Heizanlage zählt dabei
  nicht. Steht ein Mietverhältnis schon ohne Angabe der Art auf „Mieter heizt selbst“, trägt die Einrichtung die Art
  nach, und beim Mieterwechsel sagt die Maske, dass der Nachmieter „Mieter heizt selbst“ übernimmt. Auf der Seite Kosten erfassen Sie die Anzeige des Mieters nach § 6 Abs. 2
  CO2KostAufG. Mietfuchs rechnet nach (Stufe, gekürzte Tabelle bei kürzerem Zeitraum des Lieferanten,
  Nichtwohngebäude, Beschränkungen nach § 9, 5 % weniger bei Geräten im Eigentum des Mieters wie einem eigenen
  Gasherd, kein Anspruch bei gewerblicher Nutzung ohne getrennte Messung, ab 2028 die hälftige Teilung nach § 5a),
  verrechnet den Betrag als Gutschrift in der Betriebskostenabrechnung, weist auf eine Abweichung von der
  Nachrechnung hin und nennt die Fristen für Anzeige, Verrechnung und Auszahlung; verrechnet wird nur bei
  vereinbarter Vorauszahlung, und eine Erstattung gibt es nur bei „Mieter heizt selbst“. Der Vorschlag für die
  neue Vorauszahlung rechnet ohne die Erstattung. In der Steuerübersicht wirkt eine verrechnete Erstattung über die
  Zahlungen, eine ausgezahlte steht im Jahr der Auszahlung bei den Werbungskosten, als eigene Zeile der Aufstellung
  je Position und in der Übersicht des ZIP „Belege für die Steuer“, deren Summe damit den Werbungskosten gleicht.
- **Die KI liest Messdienstabrechnung und Lieferantenrechnung**
  ([#103](https://github.com/speedone/mietfuchs/issues/103)): Auf der Seite Heizkosten liest die Karte
  „Messdienstabrechnung auslesen“ die Heiz- und Warmwasserkostenabrechnung eines Messdienstes: Nutzerbeträge je
  Kostenblock, Zeitraum, Nutzeinheiten, die Summe der Nutzerkosten, die Zeile „Abzüglich CO₂-Kosten Vermieter“,
  Brennstoffkosten, den CO₂-Block und die Ermittlung des Warmwassers. Jede Nutzerzeile wird nur bei genau einem
  Treffer einem Mieter, der eigenen Wohnung oder dem Leerstand zugeordnet, sonst ordnen Sie sie zu; der Betrag der
  Heizposition ist die Summe vor dem Abzug. Kalte Blöcke übernimmt die Karte nur, wenn die Heizperiode dem
  Abrechnungszeitraum gleicht, und reicht ein Zeitraum über zwei Kalenderjahre, fragt sie je Block nach dem Jahr der
  Zahlung. Die Frage nach der Abzugszeile bleibt ohne Vorgabe; widerspricht Ihre Antwort der gelesenen Zeile, sagt die
  Karte es. In der Karte „Lieferungen“ füllt „Rechnung mit KI auslesen“ das Formular aus der Rechnung eines Brennstoff-
  oder Wärmelieferanten vor: Rechnungsbetrag vor Abschlägen, Menge, Teilmengen bei einer Preisänderung, Heizwert und die
  Angaben nach § 3 Abs. 1 CO2KostAufG samt Emissionsfaktor. Den Preisbestandteil für den nach § 43 Abs. 1 GModG anteilig
  zu nutzenden Brennstoff übernimmt sie nur, wo Mietfuchs ihn rechnet, und sagt sonst, warum nicht. Gespeichert wird in
  beiden Karten erst, wenn Sie übernehmen. Lieferungen von Gas, Fernwärme und Strom tragen jetzt auch Menge, Teilmengen
  und Emissionsfaktor, Lieferungen aus dem Vorrat den Emissionsfaktor.
- Rohrwärme: Rechnen Sie die Heizkosten selbst mit Heizkostenverteilern ab, nennt die Abrechnung als Hinweis, dass
  bei überwiegend ungedämmten, frei auf der Wand verlaufenden Leitungen der Verbrauch nach anerkannten Regeln der
  Technik bestimmt werden kann (§ 7 Abs. 1 Satz 3 HeizkostenV, Verfahren in VDI 2077 Blatt 3.5), für Leitungen unter
  Putz oder im Estrich aber nicht (BGH, Urteil vom 15.03.2017, VIII ZR 5/16). Das Lexikon erklärt den Begriff.
  Die Bestimmung selbst rechnet Mietfuchs nicht; der Hinweis färbt die Ampel nicht, und keine Zahl ändert sich
  ([#219](https://github.com/speedone/mietfuchs/issues/219)).

- Vorerfassung nach Nutzergruppen: Rechnen Sie die Heizkosten eines Gebäudes selbst ab, das überwiegend nicht dem
  Wohnen dient, nennt die Abrechnung als Hinweis, dass bei unterschiedlichen Nutzungsarten eine Vorerfassung nach
  Nutzergruppen möglich ist (§ 5 Abs. 7 Satz 2 HeizkostenV) und wann sie vorgeschrieben ist; das Lexikon erklärt den
  Begriff. Die Vorerfassung selbst rechnet Mietfuchs nicht; verschiedene Geräte an einer Anlage bleiben ein Fehler
  mit Verweis auf den Messdienst. Der Hinweis färbt die Ampel nicht, und keine Zahl ändert sich
  ([#218](https://github.com/speedone/mietfuchs/issues/218)).

- Nutzerwechselgebühr auch bei Wasser: Heißt eine Position „Wasser/Abwasser“ oder eine Position nach Zählern etwa
  „Zwischenablesung“ oder „Nutzerwechselgebühr“, weist die Abrechnung wie bei der Heizung darauf hin, dass diese
  Kosten keine umlagefähigen Betriebskosten sind (BGH, Urteil vom 14.11.2007, VIII ZR 19/07), und nennt den Weg über
  „Nicht umlagefähig“. Neu im Lexikon: „Nutzerwechselgebühr“. Keine Zahl ändert sich
  ([#223](https://github.com/speedone/mietfuchs/issues/223)).

- Wärmelieferung mit unmittelbarer Abrechnung durch den Lieferanten: Bei Fernwärme oder Contracting bietet die
  Einrichtung der Heizung die Antwort „Der Wärmelieferant rechnet unmittelbar mit den Mietern ab“. Mietfuchs legt
  dann keine Heizanlage an, fragt nicht nach Geräten und Umstellung und stellt die Mietverhältnisse auf „Mieter heizt
  selbst“. Legt der Lieferant die Anteile am Gesamtverbrauch zugrunde, gelten die Pflichten der Heizkostenverordnung
  für ihn (§ 1 Abs. 3 HeizkostenV), und die Kosten der Hausanlagen, die Sie gesondert abrechnen, sind von der
  Verteilung nach Verbrauch ausgenommen (§ 11 Abs. 1 Nr. 4 HeizkostenV); misst er jede Wohnung selbst, gilt die
  Verordnung für diese Verteilung nicht. Die Erklärung steht vor dem Speichern unter der Frage. Vorher blieb nur
  eine Antwort, nach der die Abrechnung eine Kürzung um 15 % und einen Hinweis zu den CO₂-Kosten nannte, die in diesem Fall
  nicht zutreffen. Die Hinweise zu einer Heizung, deren Brennstoff der Mieter selbst bezieht, sagen jetzt
  „Brennstoff oder Wärme“. Keine Zahl ändert sich ([#225](https://github.com/speedone/mietfuchs/issues/225)).
- **Das Cockpit weist auf vermutlich falsch eingetragene IBANs hin.** Seit der Prüfung beim
  Speichern kommt keine neue ungültige IBAN hinzu, eine schon gespeicherte bleibt aber stehen.
  Steht am gewählten Objekt, in den Einstellungen (wenn das Objekt keine eigene Bankverbindung
  hat) oder an einem seiner Mietverhältnisse, das im Vorjahr oder später noch lief, eine IBAN,
  deren Prüfziffer, Länge oder Länderkennung nicht passt, nennt das Cockpit sie mit Ort
  und Grund, etwa „2 IBANs sind vermutlich falsch eingetragen“, und führt mit „Hier beheben →“
  zur Stelle. Der Hinweis ist ein ruhiger Kasten am Ende des Cockpits: Er zählt nicht zur
  Fertigstellung und färbt keine Ampel, denn eine falsche IBAN ändert keine Zahl der
  Abrechnung. Sind alle IBANs gültig oder leer, erscheint nichts
  ([#279](https://github.com/speedone/mietfuchs/issues/279)).

### Geändert

- Neue Warnung „Monatliche Verbrauchsinformation“ bei einer Heizanlage, deren Zähler oder
  Heizkostenverteiler als fernablesbar eingetragen sind: Seit 2022 stehen den Mietern dann monatliche
  Informationen zu, sonst bis zu 3 % Kürzung. Bekommen Ihre Mieter sie über den Messdienst (in einem Portal
  nur mit einer Nachricht jeden Monat), bestätigen Sie das in der Karte „Ausnahmen und Vereinbarungen“.
  Die Warnung zu den Angaben nach § 6a bei der eigenen Heizkostenabrechnung heißt jetzt „Angaben zur
  Heizkostenabrechnung unvollständig“ und erscheint auch bei freien Schlüsseln, deren Heizkosten nach
  Zählern verteilt werden; keine Zahl ändert sich. ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Die Warnung „Monatliche Verbrauchsinformation“ nennt bei eigener Heizkostenabrechnung mit als fernablesbar
  eingetragenen Zählern die Monate, die nicht mitgeteilt oder unvollständig sind, statt „bis zu 3 %“ pauschal;
  ist nur die Anlage als fernablesbar angegeben oder liefert der Ablesedienst die Werte, bleibt sie wie bisher.
  Die Fundstelle der Begründung zur Summierung der Kürzungsrechte heißt jetzt richtig BR-Drs. 643/21, S. 24 f.
  ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Der Fehler „Heizkostenabrechnung unvollständig“ bei einem fehlenden Stand, einem Zählerwechsel ohne
  Endstand, negativem Verbrauch oder fehlenden Werten des Ablesedienstes verweist jetzt auf die Schätzung
  statt auf eine spätere Version. ([#99](https://github.com/speedone/mietfuchs/issues/99))
- Die Ablehnung einer Verteilung „nach Verbrauch“ mit Heizkostenverteilern bei freien Schlüsseln verweist
  jetzt auf die eigene Heizkostenabrechnung mit der Erfassung „Heizkostenverteiler“.

- Eigene Heizkostenabrechnung: Die Heizung darf jetzt auch bei Heizöl, Flüssiggas, Pellets, Holz und
  Kohle das Warmwasser bereiten; die Einrichtung sperrt das nicht mehr.
- Holzhackschnitzel: Seit 01.12.2021 nennt die Heizkostenverordnung 4 kWh je Kilogramm; die frühere
  Angabe 650 kWh je Schüttraummeter gilt nur für Zeiträume davor, und den Brennstoffverbrauch bestimmt
  die Verordnung seither in Litern, Kubikmetern oder Kilogramm.

- Bei freien Schlüsseln kann eine Heizposition „nur Heizung“ sein; beim Mieterwechsel teilt sie sich
  dann nach Gradtagen statt nach Tagen. Positionen „Heizung und Warmwasser“ bleiben, wie sie sind.
- Eine Heizposition, deren Beschreibung „Zwischenablesung“ oder „Nutzerwechsel“ enthält, bekommt einen
  Hinweis: Diese Kosten trägt der Vermieter, soweit im Mietvertrag nichts anderes vereinbart ist.
- **Oberfläche aufgeräumt.** Felder, Hilfetexte und Knöpfe stehen in Karten, Seitenfenstern und
  aufklappbaren Bereichen mit einheitlichem Abstand, statt aneinanderzukleben; eingegebene Werte,
  Platzhalter und Hilfetexte sind nicht mehr fett, Kontrollkästchen stehen überall links neben
  ihrem Text. Aufklappbare Bereiche und Links sehen überall gleich aus, Schrift in Akzentfarbe ist
  im dunklen Design gut lesbar, und „Abbrechen“ wird beim Überfahren nicht mehr rot. Die Hinweise
  der Abrechnung stehen als Liste mit Titel und aufklappbarem Text, das Cockpit nennt sie Zeile für
  Zeile. Breite Tabellen zeigen auf dem Handy, dass sich seitlich scrollen lässt, und die
  Seitentitel heißen wie in der Navigation.
- **Jahr der Zahlung bei der Belegbuchung.** Reicht der Abrechnungszeitraum über zwei
  Kalenderjahre, liegt das Jahr der Zahlung immer zwischen dem ersten Jahr und dem Jahr nach dem
  Ende des Zeitraums: Ein Rechnungsdatum außerhalb wird auf die nächste Grenze gesetzt, auch bei
  Positionen ohne Heizbezug, und die Vorschau sagt das. Bei einer Heizposition mit eigener
  Heizperiode gilt ohne Rechnungsdatum das Jahr, in dem die Heizperiode endet
  ([#217](https://github.com/speedone/mietfuchs/issues/217)).
- Abrechnungszeiträume werden intern als Zeitraum geführt und nicht mehr als Kalenderjahr:
  Kostenpositionen, abgeschlossene Abrechnungen und gezahlte Vorauszahlungen hängen an einem
  Zeitraum, der im Kalenderjahr wie bisher heißt. Wer im Kalenderjahr abrechnet, merkt davon
  nichts; jede Zahl bleibt gleich. Die Abrechnung nennt ihre Frist jetzt selbst, und Frist und
  Höchstdauer des Zeitraums (§ 556 Abs. 3 BGB) frieren mit der abgeschlossenen Abrechnung ein.
  Vorbereitung für Abrechnungszeiträume wie Mai bis April
  ([#208](https://github.com/speedone/mietfuchs/issues/208)).
- **Rechtsregister.** Jede Rechtszahl, mit der Mietfuchs rechnet oder die es nennt (Kabel-TV bis
  30.06.2024, 50 bis 70 % nach Verbrauch, die Kürzungen um 15 % und 3 %, die Fernablesbarkeit ab
  2027, ein Leerstandstag mit einer Person, der Regelsatz der Umsatzsteuer), steht jetzt an einer
  Stelle, mit Gültigkeit und Fundstelle. Eine abgeschlossene Abrechnung friert die Werte ein, mit
  denen sie gerechnet wurde; die Abrechnung zeigt sie unter „Rechtsstand“, und weicht ein Wert
  später ab, sagt es der Vergleich mit der heutigen Berechnung. Abgeschlossene Abrechnungen
  bleiben unverändert; bei einer Abrechnung von vor dieser Version steht „Rechtswerte nicht
  gespeichert“. Keine Zahl und kein Hinweistext einer Abrechnung ändert sich; neu gesetzt ist nur
  der angezeigte Rechtsstand, jetzt das Datum des Rechtsregisters (12.10.2026 statt 02.10.2026).
  ([#97](https://github.com/speedone/mietfuchs/issues/97), [#110](https://github.com/speedone/mietfuchs/issues/110))
- **KI-Belegauswertung:** Ob der Abstand zwischen Positionen und Rechnungsbetrag Umsatzsteuer
  ist, misst Mietfuchs jetzt am Satz des Rechnungsdatums, für das zweite Halbjahr 2020 also an
  16 %. Passt der Abstand nicht, bleiben die Positionen wie auf dem Beleg stehen.
- **Wasser nach Zählern: Warmwasserzähler zählen mit.** Beim Kaltwasser nach Verbrauch gehen die
  Warmwasserzähler der Wohnungen in die Verteilung ein, denn die Wasserkosten des Warmwassers
  gehören dazu. Ob eine Wohnung einen Zähler hat, sagt aber nur ein Kaltwasserzähler; mit nur einem
  Warmwasserzähler gilt für ihr Kaltwasser der Rest des Hauptzählers. Zähler, die zur Heizanlage
  selbst gehören (etwa ein Wärmezähler am Speicher), gelten nicht als Hauptzähler des Hauses. Beides
  betrifft nur Bestände mit diesen neuen Zählern, keine bisherige Abrechnung
  ([#99](https://github.com/speedone/mietfuchs/issues/99)).

- **Angekündigt: Hinweis zu den CO₂-Kosten bei Heizpositionen ab 2023.** Für Abrechnungszeiträume, die
  am oder nach dem 01.01.2023 beginnen, sagt die Abrechnung bei Positionen „Heizung und Warmwasser“,
  ob die CO₂-Kosten aufzuteilen sind, und nennt die Kürzung von 3 % je Mieter, wenn die Aufteilung
  fehlt. Ohne Heizanlage ist das ein Hinweis mit dem Knopf „Heizung einrichten →“, mit einer Gas-,
  Öl-, Flüssiggas- oder Kohleheizung ohne CO₂-Angaben eine Warnung; beide färben die Ampel im Cockpit.
  Keine Zahl ändert sich ([#97](https://github.com/speedone/mietfuchs/issues/97)).
- **Anleitung „Fertige Abrechnung eines Messdienstes übernehmen“:** Der Betrag Ihrer selbstgenutzten
  Wohnung steht wie in der Abrechnung; den CO₂-Teil Ihrer Wohnung tragen Sie in der Karte „CO₂-Kosten“
  ein. Wer ihn nach der bisherigen Anleitung in den Eigenbetrag geschrieben hat, dem meldet die Probe
  das ([#209](https://github.com/speedone/mietfuchs/issues/209)).
- Eine Heizanlage mit erfassten CO₂-Angaben lässt sich erst entfernen, wenn die Angaben entfernt sind.
- Ohne Heizanlage bleibt der Hinweis zu einer Heizrechnung über die Heizperiode hinaus wie bisher;
  mit einer Anlage und freien Schlüsseln rät er, die Rechnung als Lieferung einzutragen.
- Ablesungen des Versorgungszählers in einer abgeschlossenen Heizperiode und Lieferungen, von denen
  eine abgeschlossene Heizperiode einen Teil eingefroren hat, lassen sich erst nach dem Wiederöffnen
  ändern; eine Heizanlage mit Lieferungen lässt sich erst entfernen, wenn die Lieferungen entfernt
  sind. Ebenso bleibt die letzte Position einer solchen Lieferung mit ihr verknüpft, und die
  Gradtagzahlen des Orts für Monate einer abgeschlossenen Heizperiode bleiben, wie sie sind.
- Wird eine Rechnung nach dem Abschluss einer Heizperiode storniert oder auf 0 € gesetzt, sperrt
  Mietfuchs nichts: Der Teil, den die Mieter der abgeschlossenen Abrechnung zu viel getragen haben,
  steht beim Vermieter, und eine Warnung nennt den Betrag und rät, jene Abrechnung wieder zu öffnen und
  neu abzuschließen; das gilt auch, wenn jene Abrechnung mit einer Schätzung abgeschlossen wurde. Die
  stornierte Rechnung deckt danach keine Tage mehr ab, die Lücke wird wieder gemeldet; ein Hinweis nennt
  die Rechnung und rät, eine echte Rechnung über 0 € nicht zu schätzen.
  Wurde die Position einer Rechnung erst nach dem Abschluss ihrer Heizperiode mit der Lieferung
  verknüpft, sagt es ein Hinweis in der anderen Heizperiode.
- **Angekündigt: Hinweis bei Heizöl, Flüssiggas, Pellets, Holz und Kohle mit freien Schlüsseln.** Ohne
  Anfangs- und Endbestand sagt die Abrechnung, dass die Heizkosten nach Lieferung statt nach Verbrauch
  verteilt sind und das angreifbar ist; an den Zahlen ändert sich nichts, bis Sie den Vorrat eintragen
  ([#99](https://github.com/speedone/mietfuchs/issues/99)).
- Die Steuerübersicht nennt den Unterschied zum Eigenanteil der Abrechnung, der aus dem Vorrat kommt:
  Die Abrechnung rechnet nach Verbrauch, die Steuerübersicht nach Bezahltem.
- Der Vorrat und die Lieferungen einer abgeschlossenen Heizperiode lassen sich erst nach dem
  Wiederöffnen ändern; ebenso Einheit und Endbestand einer Heizperiode, deren Folgeperiode
  abgeschlossen ist, und, wenn diese den Endbestand übernommen hat, Menge, Lieferdatum und Verknüpfung
  der Lieferungen. Beträge bleiben änderbar.
- Beim ersten Vorrat nach einer Abrechnung nach Lieferungen fragt die Karte „Vorrat“, ob der
  Anfangsbestand schon umgelegt wurde; dann zählt er mit 0 €, damit die Mieter ihn nicht zweimal
  tragen. Ohne Antwort nimmt Mietfuchs das an, wenn im Vorjahr Brennstoff abgerechnet ist; stehen dort
  nur Heizkosten ohne Angabe, warnt die Abrechnung und nennt sie. Verteilt eine Heizperiode ohne
  Übertrag, geht ihr Endbestand mit 0 € weiter. Bleibt ein Bestand bei Ihnen hängen, nennt die
  Abrechnung den Betrag. Stehen im Vorjahr nur kleinere Heizkosten ohne Angabe, zählt der
  Anfangsbestand mit seinem Wert, und ein Hinweis bittet Sie, das zu prüfen.
- Im Kostenformular wählen Sie bei Heizkosten „Teil der Heizkosten“: Brennstoff/Energie, Betrieb,
  Ablesung oder ohne Angabe.
- **Grundlage für das Einlesen von Kontoauszügen.** Mietfuchs kann Kontoauszüge im Format camt
  lesen (camt.053, dazu camt.052 und camt.054, die Fassungen 001.02 bis 001.08) und im älteren
  Format MT940, wie es Sparkassen und Programme wie StarMoney als `.sta` ausgeben, auch mehrere
  in einem ZIP, noch ohne Oberfläche. Das Format wird am Inhalt erkannt. Nennt ein Auszug Anfangs-
  und Endsaldo, lässt sich prüfen, dass kein Umsatz fehlt. Beträge werden centgenau gelesen, eine Sammelbuchung wird in
  ihre Posten zerlegt, und jede Buchung trägt einen Fingerabdruck, an dem der spätere Import
  einen doppelt eingelesenen Auszug erkennt. Was sich nicht sicher lesen lässt (fremde Währung,
  Bruchteile eines Cents, ein abgeschnittener Download, eine beschädigte Datei im ZIP), wird
  gemeldet statt geraten ([#188](https://github.com/speedone/mietfuchs/issues/188)).

- Der Fehler „Mieter heizt selbst und hängt an Ihrer Heizanlage“ sagt bei einer zentralen Heizung, dass für einen
  Brennstoffvertrag beim Mieter keine Heizanlage angelegt wird, und nennt den Weg dorthin: Anlage entfernen, die
  Heizung neu einrichten und beim Liefervertrag den Mieter wählen. Dasselbe steht beim Ändern einer Gas-, Öl-,
  Flüssiggas- oder Kohleheizung in der Karte „Heizung“. Keine Zahl ändert sich
  ([#97](https://github.com/speedone/mietfuchs/issues/97)).

### Behoben

- **Wohnung mit Etagenheizung löschen.** Hingen an einer Wohnung Rechnungen ihrer Etagenheizung, scheiterte das
  Löschen mit einer Meldung über einen fehlenden Eintrag, oder die Rechnung verschwand samt kg CO₂ und CO₂-Kosten
  ohne Nachfrage mit der Wohnung. Jetzt sagt Mietfuchs vorher, welche Rechnungen an der Wohnung hängen, und
  löscht die Wohnung erst, wenn Sie die Rechnungen auf der Seite Heizkosten selbst gelöscht haben. Keine Zahl
  ändert sich.
- **Kein Hinweis auf eine CO₂-Kürzung, wenn der Mieter selbst heizt** ([#97](https://github.com/speedone/mietfuchs/issues/97)):
  Erfassten Sie Wartung oder Betriebsstrom einer Gastherme, deren Gasvertrag der Mieter hat, als „Heizung und
  Warmwasser“, nannte die Abrechnung eine Kürzung um 3 % nach § 7 Abs. 4 CO2KostAufG und eine nach § 12
  HeizkostenV. Darin stecken aber keine CO₂-Kosten des Vermieters, und für eine Gastherme in der Wohnung gilt die
  Heizkostenverordnung nicht. Steht das Mietverhältnis auf „Mieter heizt selbst“, entfallen beide Hinweise; der
  Hinweis ohne Heizanlage nennt diesen Weg. Keine Zahl ändert sich.
- **Vorschlag für die Vorauszahlung im Rumpfzeitraum ohne CO₂-Abzug** ([#215](https://github.com/speedone/mietfuchs/issues/215)):
  Teilte Mietfuchs die CO₂-Kosten bei freien Schlüsseln selbst auf, ging die Abzugszeile „CO₂-Anteil des
  Vermieters“ in einem Zeitraum unter einem Jahr nicht in den Vorschlag nach § 560 BGB ein; der Vorschlag war um
  den hochgerechneten Abzug zu hoch. Jetzt wird sie mit dem Faktor ihrer Heizpositionen hochgerechnet, wie beim
  Messdienst. Keine Zahl einer Abrechnung ändert sich, nur der Vorschlag.
- **Heizkosten: Schätzvorschlag aus einer zu kurzen Rechnung.** Den Vorschlag für eine fehlende
  Rechnung rechnet Mietfuchs aus der letzten Rechnung hoch. War das eine Rechnung über wenige
  Sommertage, ergab das beliebig hohe Beträge (gemessen: 50,00 € über zwei Julitage ergaben 54.400,00 €
  für den Rest der Heizperiode), und ein Klick beim Abschließen verteilte sie. Vorlage ist jetzt nur
  eine Rechnung, die mindestens 100 ‰ der Gradtage der Lücke abdeckt, sonst die nächstältere; gibt es
  keine, schlägt Mietfuchs nichts vor und sagt im Hinweis zur Lücke, warum
  ([#251](https://github.com/speedone/mietfuchs/issues/251)).
- **Heizkosten: Lieferung mit negativer Summe (Gutschrift ohne Rechnung).** Ergaben die Positionen
  einer Lieferung zusammen weniger als 0 €, rechnete Mietfuchs sie wie eine Rechnung: Sie deckte Tage
  ab, verdrängte dort eine Schätzung, diente als Vorlage für einen negativen Schätzvorschlag und
  zählte CO₂-Ausstoß. Jetzt belegt sie keinen Verbrauch und zählt dafür wie ein Storno; ihr Betrag
  mindert weiter die Heizkosten der Heizperioden ihres Zeitraums. Ein Hinweis nennt sie, und die
  Seite Heizkosten fragt „Was ist diese Gutschrift?“: einer anderen Lieferung zuordnen, Anleitung für
  den Zahlbetrag nach Abzug der Abschläge, oder bestätigen, dass die Rechnung nicht in Mietfuchs
  steht. Im Vorrat macht eine solche Lieferung die Bestandsrechnung ungültig, statt den Endbestand
  mit einem negativen Wert zu bewerten. Hatte eine abgeschlossene Heizperiode einen anderen Teil einer
  Rechnung eingefroren, als heute auf sie entfiele (Rechnung danach gemindert, auch bis unter 0 €,
  oder gestiegen), trugen die Mieter der offenen Heizperiode den Unterschied; mit Mieterwechsel waren
  das im gemessenen Fall 2.332,08 € zu viel für den Vormieter und ebenso viel zu viel Gutschrift für
  den Nachmieter. Jetzt tragen sie nur ihren heutigen Teil, der Unterschied steht beim Vermieter mit
  dem Hinweis, dass die Mieter der abgeschlossenen Abrechnung zu viel getragen haben, bzw. was sich
  dort nachfordern ließe. Dabei behoben: Eine teilweise abgedeckte, eingefrorene Schätzung wurde beim
  Abgleich ein zweites Mal gekürzt, sodass der Hinweis eine Nachforderung statt einer Gutschrift
  nennen konnte. Offene Abrechnungen mit solchen Lieferungen können sich dadurch ändern;
  abgeschlossene bleiben unverändert, die Abweichung zeigt die heutige Berechnung
  ([#251](https://github.com/speedone/mietfuchs/issues/251)).
- **Messdienst-Abrechnung mit Vorwegabzug: der CO₂-Anteil des Vermieters fehlte in der
  Steuerübersicht.** Die Anleitung „Fertige Abrechnung eines Messdienstes übernehmen“ ließ als
  Betrag den Gesamtbetrag der Abrechnung eintragen. Techem und ista ziehen den CO₂-Anteil, den der
  Vermieter trägt, aber meist schon vorher ab; dann ist dieser Gesamtbetrag um ihn zu niedrig, und
  der Anteil fehlte bei den Werbungskosten. Den Mietern wurde dabei nichts falsch berechnet. Die
  Anleitung sagt jetzt: Als Betrag gilt, was Sie bezahlt haben, also die Summe aller Nutzerbeträge
  für Heizung und Warmwasser (einschließlich Leerstand) plus den abgezogenen CO₂-Anteil. Der Teil,
  der auf eine selbstgenutzte Wohnung entfällt, gehört zu deren Betrag, und zwar wie ihn die
  Einzelabrechnung nennt; näherungsweise nur, wenn die Abrechnung gar keine Beträge je Wohnung
  nennt. Kaltwasser und weitere Nebenkosten
  derselben Abrechnung kommen als eigene Positionen. Weist die Abrechnung keinen CO₂-Anteil aus,
  rät die Anleitung zur Nachfrage beim Messdienst. Haben Sie eine Messdienst-Abrechnung mit
  Vorwegabzug schon erfasst, erhöhen Sie den Betrag der Position um den abgezogenen CO₂-Anteil und,
  wenn Sie selbst im Haus wohnen, den Betrag Ihrer Wohnung um deren Teil davon; die Beträge der
  Mieter bleiben
  ([#209](https://github.com/speedone/mietfuchs/issues/209)).
- **„Als PDF sichern“ in Safari scheitert nicht mehr.** Beim Drucken einer einzelnen
  Abrechnung oder der Steuerübersicht meldete Safari, die Datei existiere nicht. Safari meldet
  das Ende des Drucks schon, bevor das PDF fertig ist, und Mietfuchs setzte Dateinamen und
  Druckauswahl zu früh zurück. Aufgeräumt wird jetzt erst beim nächsten Klick oder Tastendruck.
  ([#286](https://github.com/speedone/mietfuchs/issues/286)).
- **Ein zweiter Start fasst die Daten nicht mehr an, solange Mietfuchs schon läuft.** Startete
  man Mietfuchs ein zweites Mal, etwa über das Startmenü, während es unsichtbar im Hintergrund
  lief, öffnete der zweite Start erst die Datenbank und bemerkte den belegten Port danach. Nach
  einem Update migrierte die neue Version so die Datei unter der noch laufenden alten und legte
  eine „Sicherung vor dem Update“ an, hinter der die alte Version weiterschrieb. Jetzt belegt
  Mietfuchs zuerst den Port und öffnet die Datenbank erst danach; läuft dort schon Mietfuchs,
  holt der zweite Start nur die Oberfläche nach vorn und lässt Datenbank, Sicherungen und eine
  vorhandene `db.json` unberührt. Das gilt auch für zwei gleichzeitige Starts. Solange Mietfuchs
  beim Start noch die Datenbank vorbereitet, antwortet `/healthz` mit 503 und
  `"status": "starting"`; alle anderen Anfragen warten, bis der Start fertig ist
  ([#244](https://github.com/speedone/mietfuchs/issues/244)).
- **Steuer: privater Teil beim Ausgleich des Betriebsstroms über dem Betrag** ([#268](https://github.com/speedone/mietfuchs/issues/268)):
  Stand bei einer Heizanlage neben der Rechnung eine Gutschrift mit anderem Schlüssel oder anderen Beteiligten,
  konnte der Eigenanteil an deren Heizkosten weit über 100 % liegen. Die Zeile „Betriebsstrom der Heizung,
  Ausgleich“ bekam dann einen privaten Teil über ihrem Betrag, auch mit falschem Vorzeichen (gemessen: Ausgleich
  −30,00 €, privat −262,50 €, abziehbar +232,50 €). Liegt der Eigenanteil außerhalb von 0 bis 100 %, gilt jetzt die
  Wohn- und Nutzfläche des Gebäudes (im Beispiel privat −15,00 €), und der Rechenweg sagt das. Die Abrechnung an die
  Mieter ändert sich nicht.
- **CO₂-Erstattung zum Verrechnen bei einem Mieter ohne Abrechnung verschwand still** ([#97](https://github.com/speedone/mietfuchs/issues/97)):
  Bekam ein Mieter, der selbst heizt, für den gewählten Zeitraum keine Abrechnung (Inklusivmiete oder Pauschale
  ohne Vorauszahlung, Wohnung außerhalb der Abrechnungseinheit), wurde eine dort zum Verrechnen eingetragene
  Erstattung weder verrechnet noch gemeldet (gemessen: 120,00 €, in keinem Jahr ein Hinweis). Jetzt lehnt das
  Speichern das mit einem Satz ab und verweist auf die Auszahlung (§ 6 Abs. 2 Satz 5 CO2KostAufG); ein schon
  vorhandener Eintrag bekommt in diesem Zeitraum einen Hinweis.
- **Kürzung nach § 12 HeizkostenV bei Rechnungen über das Kalenderjahr und Zeitraum Mai bis April** ([#208](https://github.com/speedone/mietfuchs/issues/208)):
  Den Anteil einer Gasrechnung, der über einen Übertrag in den vorigen Zeitraum gehört, sah der Hinweis nicht. Dort
  fehlte er ganz (auch der zur Fernablesung), im Zeitraum der Rechnung nannte er 15 % des ganzen Anteils (gemessen:
  270,00 € statt 126,90 €). Jetzt nennt jede Abrechnung 15 % dessen, was der Mieter in ihr trägt (im Beispiel
  143,10 € und 126,90 €). Keine Zahl der Abrechnung ändert sich, Mietfuchs zieht die Kürzung nicht selbst ab.
- **Vorschlag für die Vorauszahlung im Übergangsjahr zur getrennten Heizkostenabrechnung enthielt die Heizkosten** ([#217](https://github.com/speedone/mietfuchs/issues/217)):
  Die Betriebskostenabrechnung des Jahres, in dem die getrennte Heizkostenabrechnung beginnt, enthält noch die
  letzte Heizperiode davor. Der Vorschlag nach § 560 Abs. 4 BGB „Vorauszahlung für die übrigen Nebenkosten (ohne
  Heizung)“ rechnete sie mit (gemessen: 105,00 € statt 18,00 €), obwohl die Heizkosten künftig über die
  Heizvorauszahlung laufen. Jetzt bleiben die Heizkosten einer Anlage, die danach getrennt abgerechnet wird,
  außen vor. Keine Zahl der Abrechnung ändert sich, nur der Vorschlag.
- **Eigentumswohnung: CO₂-Karte fragte nach der Summe des ganzen Hauses** ([#97](https://github.com/speedone/mietfuchs/issues/97)):
  Rechnet die Gemeinschaft ab, steht in der Position der eigene Anteil laut Hausgeldabrechnung. Die Karte „CO₂-Kosten“
  fragte aber nach der „Summe der Kosten aller Nutzer“; wer die Summe des Hauses eintrug, bekam eine Probe, die
  nicht aufging, und der CO₂-Anteil wurde nicht gebucht. Jetzt fragt sie nach den Heizkosten Ihrer Wohnung laut
  Einzelabrechnung und dem CO₂-Anteil des Vermieters für Ihre Wohnung, setzt eine Nutzeinheit voraus, und Probe
  und Hinweise sprechen von der Abrechnung der Gemeinschaft statt vom Messdienst.
- **Wechsel in einen Rumpfzeitraum: Vorschlag für die Gasrechnung, den das Übernehmen ablehnte** ([#208](https://github.com/speedone/mietfuchs/issues/208)):
  Wechselte der Abrechnungszeitraum mitten im Jahr, schlug die Vorschau für eine mit einer Brennstoffrechnung
  verknüpfte Heizposition den Rumpf vor, obwohl sie in die Heizperiode gehört, in der die Rechnung endet; das
  Übernehmen lehnte genau diesen Vorschlag ab. Jetzt bietet die Vorschau nur diese Heizperiode an.
- **Kesseltausch bei getrennter Heizkostenabrechnung: Sperre mit Weg statt „kommt mit einer späteren Version“** ([#217](https://github.com/speedone/mietfuchs/issues/217)):
  Wurden die Heizkosten getrennt abgerechnet, lehnte Mietfuchs jeden Kesseltausch ab, auch wenn die getrennte
  Abrechnung schon vorher geendet hatte. Jetzt sperrt nur noch ein Tausch in einer getrennt abgerechneten
  Heizperiode oder davor, und die Meldung nennt den Weg: die getrennte Heizkostenabrechnung ab dieser Heizperiode
  ausschalten, dann den Tausch erfassen; die Heizkosten rechnet danach die Betriebskostenabrechnung ab. Eine
  getrennte Heizkostenabrechnung nach einem Kesseltausch kann Mietfuchs noch nicht.
- **„Vorauszahlung für die übrigen Nebenkosten (ohne Heizung)“ auch nach dem Ausschalten der getrennten Heizkostenabrechnung** ([#217](https://github.com/speedone/mietfuchs/issues/217)):
  Hatte ein Objekt je eine getrennte Heizkostenabrechnung, nannte jede spätere Betriebskostenabrechnung den Vorschlag
  nach § 560 Abs. 4 BGB „ohne Heizung“, auch wenn er die Heizkosten wieder enthielt (gemessen: 100,00 € aus 1.200,00 €
  Heizkosten). Jetzt hängt die Beschriftung daran, ob der Vorschlag dieser Abrechnung die Heizkosten auslässt.
- **IBANs werden beim Speichern geprüft.** Die Bankverbindung des Vermieters in den
  Einstellungen, die abweichende IBAN eines Objekts und die IBAN des Mieters nahmen jeden Text
  an; eine vertippte IBAN fiel erst auf, wenn eine Nachzahlung nicht ankam. Jetzt prüft Mietfuchs
  Länderkennung, Länge und Prüfziffer nach ISO 13616, und zwar beim Verlassen des Feldes und vor
  dem Speichern; die Meldung steht am Feld und sagt, was nicht stimmt. Leerzeichen, Bindestriche
  und Kleinbuchstaben sind erlaubt, gespeichert wird ohne Trennzeichen und in Großbuchstaben,
  angezeigt in Vierergruppen, auch auf der gedruckten Abrechnung. Ein leeres Feld bleibt erlaubt. Auch der Server lehnt eine neue
  oder geänderte ungültige IBAN ab. Eine schon gespeicherte ungültige IBAN wird nicht still
  geändert: Das Formular nennt sie als Hinweis, und andere Angaben lassen sich weiter speichern.
  Backup, Wiederherstellen und der Umstieg übernehmen IBANs unverändert und ohne Prüfung
  ([#279](https://github.com/speedone/mietfuchs/issues/279)).

## [0.10.1] – 2026-10-04

### Behoben

- **Eine Rundungsregel für jede Verteilung.** Bisher rundete die Abrechnung je nach Lage
  verschieden: Trugen die Mieter eine Rechnung ganz, nach dem Restcent-Verfahren, sonst jeder
  Mieter für sich, und der Vermieter bekam den Rest. Dabei konnten die Anteile der Mieter
  zusammen über dem Rechnungsbetrag liegen und der Vermieter bei −1 Cent stehen (1,00 € auf
  67/67/65 m² vermietet und 1 m² selbstgenutzt: 34 + 34 + 33 Cent), und Eigenanteil und §35a-Lohn
  wurden noch einmal getrennt gerundet und begrenzt. Jetzt wird jede Position einmal nach dem
  Restcent-Verfahren verteilt, über die Mieter und die Anteile des Vermieters (Eigennutzung,
  Leerstand, Pauschale und weitere Gründe) zugleich. Jeder Anteil ist sein rechnerischer Wert, auf-
  oder abgerundet; die Summe ist genau der Rechnungsbetrag, und kein Anteil des Vermieters wechselt
  das Vorzeichen. Bei gleichem Rest bekommt der Vermieter den Cent vor einem Mieter. Einen
  „Rundungsrest“ weist der Vermieteranteil nicht mehr aus. Der §35a-Lohnanteil wird in denselben
  Anteilen verteilt: Er liegt in keiner Zeile über dem Kostenanteil, und alle Zeilen zusammen
  ergeben genau den Lohnanteil der Rechnung. In offenen Abrechnungen kann sich dadurch ein
  Mieteranteil, ein Lohnanteil oder der Eigenanteil (auch in der Steuerübersicht) um einen Cent
  je Position verschieben. In der Aufschlüsselung des Vermieteranteils können größere Beträge
  zwischen Gründen wandern, bei gleicher Summe: Bei vereinbarten Anteilen, die zusammen mit
  Wohnungen außerhalb der Abrechnungseinheit über 100 % ergeben, steht der Leerstand jetzt voll
  da und „außerhalb der Abrechnungseinheit“ nur noch bis 100 %. Diese Zusagen („genau der
  Lohnanteil der Rechnung“, „höchstens ein Cent je Mieter und Position“, „kein Anteil des
  Vermieters wechselt das Vorzeichen“) gelten für widerspruchsfreie Daten; bei Datenfehlern, also
  sich überschneidenden Mietverhältnissen (siehe
  [#204](https://github.com/speedone/mietfuchs/issues/204)) oder einem rückwärts laufenden Zähler,
  kann sich mehr ändern, etwa der Eigenanteil auf seinen exakten Wert.
  Abgeschlossene Abrechnungen bleiben, wie sie sind; die Seite Abrechnung zeigt den Unterschied
  zur heutigen Berechnung als Abweichung.
  ([#202](https://github.com/speedone/mietfuchs/issues/202))
- **Überschneidende Mietverhältnisse einer Wohnung werden gemeldet.** War etwa der Auszug am
  30.09. eingetragen und der Nachmieter ab 01.09., bekamen beide für dieselben 30 Tage ihren vollen
  Anteil, und der Leerstand des Vermieters wurde negativ, ohne dass es irgendwo stand. Jetzt nennt
  die Abrechnung beide Mieter, den Zeitraum und den Betrag, den die Mieter dieser Wohnung im Jahr
  bei den betroffenen Positionen zusammen zu viel tragen (1.200 € Grundsteuer nach Fläche, die
  Wohnung mit 50 von 100 m²: 49,32 €), als Fehler mit „Hier beheben →“ zum Mietverhältnis. Das ist
  die Summe der Positionen, bei denen zu viel berechnet wird, kein Saldo: Bei anderen Positionen
  können die Mieter zugleich zu wenig tragen. Hängt der Betrag davon ab, welches der beiden Daten
  falsch ist, etwa beim Personenschlüssel oder neben einer Pauschale, stehen beide Beträge da, oder
  es heißt, dass die Mieter dadurch nicht zu viel tragen. Was bei Gutschriften zu viel
  gutgeschrieben wird, steht getrennt von den Kosten. Gerechnet wird weiter wie erfasst.
  Die Ampel „Hinweise der Berechnung“ im Cockpit wird bei jedem Hinweis der Stufe Fehler rot statt
  gelb, also auch bei den beiden bisherigen Fällen: Einzelbeträge über dem Rechnungsbetrag und
  vereinbarte Anteile über 100 %, bei denen eine Position gar nicht verteilt wird. Beim
  Speichern eines Mietverhältnisses, das sich mit einem anderen derselben Wohnung überschneidet,
  fragen die Stammdaten nach. Bestände mit Überschneidung bleiben ladbar und lassen sich wie
  bisher sichern und wiederherstellen; abgeschlossene Abrechnungen bleiben, wie sie sind.
  ([#204](https://github.com/speedone/mietfuchs/issues/204))
- **Cockpit beim ersten Start: keine Zahl offener Punkte ohne Liste.** Solange für das Jahr nichts
  erfasst ist, zeigt das Cockpit statt der Checkliste nur die Knöpfe zum Anfangen; die Zeile
  darüber nannte trotzdem „Noch 4 Punkte offen“, ohne dass irgendwo stand, welche. Sie nennt jetzt
  den ersten Schritt: Stammdaten anlegen, dann Belege erfassen.
  ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **`/healthz` nach dem Umstieg.** Beim zweiten Start meldete der Umstieg „Es gibt noch keine
  db.json“, obwohl die frühere Datei als `db.json.abgeloest` daneben liegt. Jetzt steht dort, dass
  der Umstieg bereits erfolgt ist. ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **Der Hinweis auf die Sicherung vor dem Update übersteht einen Neustart.** Bisher kannte ihn nur
  der Start, der die Datenbank aktualisiert hatte; wurde Mietfuchs neu gestartet, bevor Sie die
  Oberfläche geöffnet hatten (etwa in Docker), erfuhren Sie nichts von der Sicherung. Jetzt bleibt
  er stehen, bis Sie ihn mit „Verstanden“ schließen, dann auch in anderen Browsern. Gemerkt wird
  das in der Datei `sicherung-vor-update.json` im Datenordner. Außerdem nennt die Konsole die
  Sicherung beim Update mit vollem Pfad. Nach dem Umstieg aus einer `db.json` gibt es beides
  nicht: Die Sicherung davor wäre eine leere Datenbank, der Rückweg ist dort `db.json.abgeloest`.
  ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **Lange Objektnamen in der Seitenleiste.** Die Auswahl „Objekt“ schnitt lange Namen ab. Der
  Name steht jetzt vollständig da und bricht bei Bedarf in die nächste Zeile um; der Tooltip
  bleibt. ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **Ampel zum Vorjahr, wenn eine Rechnung in zwei Belegen kommt.** Zeilen, die dieselbe Schätzung
  ersetzen, rechneten bisher nur innerhalb eines Belegs gemeinsam. Kommt etwa die Wasserrechnung in
  zwei Belegen zu 700 € und 800 € gegen eine Schätzung von 1.500 €, zeigte jeder Beleg für sich eine
  Abweichung, als ersetze er die Schätzung allein (bei 1.400 € im Vorjahr −50 % und −43 %). Jetzt
  rechnen die offenen Zeilen aller Belege des Objekts zusammen, und beide zeigen dieselbe Zahl:
  +7 %. Derselbe Beleg zweimal hochgeladen zählt dabei nur einmal. ([#170](https://github.com/speedone/mietfuchs/issues/170))

## [0.10.0] – 2026-10-04

### Neu

- **Hinweis zur Fernablesbarkeit ab dem Abrechnungsjahr 2027.** Nicht fernablesbare Zähler und
  Heizkostenverteiler müssen bis zum 31.12.2026 nachgerüstet oder getauscht sein (§ 5 Abs. 3
  HeizkostenV); fehlt das oder fehlen die monatlichen Verbrauchsinformationen, darf der Mieter
  seinen Anteil an den Heizkosten um 3 % kürzen (§ 12 Abs. 1 HeizkostenV). Ab 2027 erinnert die
  Abrechnung einmal daran, sobald ein Mieter über die Heizung abgerechnet wird, auch bei einer
  Heizposition, die direkt einer vermieteten Wohnung zugeordnet ist. Einen Betrag nennt sie nicht,
  weil Mietfuchs nicht weiß, welche Geräte eingebaut sind; aus demselben Grund färbt der Hinweis
  die Ampel im Cockpit nicht gelb, und das Cockpit nennt nur noch die Hinweise, die etwas
  verlangen. Die Regel steht im Regelverzeichnis mit „gilt ab 01.01.2027“, der Rechtsstand ist der
  02.10.2026.
  ([#110](https://github.com/speedone/mietfuchs/issues/110))
- **Kosten aus dem Vorjahr übernehmen.** Auf der Seite Kosten listet „Aus 2025 übernehmen …“ die
  Positionen des Vorjahres im gewählten Objekt, mit Kostenart, Beschreibung (die Jahreszahl ist
  ersetzt), Rechnungssteller und dem Umlageschlüssel samt Teilnehmern, Anteilen, Zählertyp und
  Maßstab. Sie tragen je Zeile nur den neuen Betrag ein, bei einer Hausgeldabrechnung dazu die
  Kosten der Gemeinschaft; angelegt wird erst auf Knopfdruck, ohne Beleg und nie mit dem Betrag
  des Vorjahres. Positionen mit Einzelbeträgen je Mieter öffnen Sie dafür im Formular. Was im Jahr
  schon erfasst ist, wird nur nach Rückfrage noch einmal angelegt.
  ([#141](https://github.com/speedone/mietfuchs/issues/141))
- **Der Wechsel des Abrechnungsjahres fragt nach, wenn ein Formular offen ist**, wie schon der
  Wechsel des Objekts; sonst gingen Eingaben verloren oder landeten im falschen Jahr.
- **Der Umlageschlüssel wird je Kostenart gemerkt.** Eine neue Position bekommt den Schlüssel,
  den dieselbe Kostenart im Vorjahr hatte, im Formular wie bei der KI-Auswertung auf der Seite
  Kosten und in der Schnellerfassung; bei „Sonstige Betriebskosten“ nur von der Position mit
  derselben Beschreibung. Eine KI-Zeile, deren gemerkter Schlüssel nur einzelne Wohnungen trifft,
  ist hervorgehoben und nicht vorab angehakt. Weicht eine Position davon ab, weisen Formular und
  Abrechnung darauf hin, mit dem neuen Begriff „Wechsel des Umlageschlüssels“ (§ 556a Abs. 2
  und 3 BGB) im Lexikon. Bei einer Eigentumswohnung schlägt Mietfuchs ohne Vorjahr „laut
  Gemeinschaftsabrechnung“ vor (außer bei der Grundsteuer), und die Summe der
  Miteigentumsanteile steht nach der ersten Position nicht mehr an jeder weiteren neu an.
  ([#141](https://github.com/speedone/mietfuchs/issues/141))
- **Dieselbe Rechnung wird nicht mehr still zweimal erfasst.** Steht für das Jahr des Belegs
  schon eine Position derselben Kostenart, etwa aus dem Vorjahr übernommen mit geschätztem
  Betrag, legt die Schnellerfassung die Zeile nicht mehr vorab angehakt neu an, sondern bietet an,
  den Beleg mit der bestehenden Position zu verknüpfen (siehe den Eintrag zur Belegbuchung
  unten). Umgekehrt erkennt „Aus dem Vorjahr übernehmen“ eine schon per KI erfasste Rechnung auch
  dann, wenn die KI sie anders beschrieben hat. Bei „Sonstige Betriebskosten“ und „Nicht
  umlagefähig“ zählt nur eine Position mit ähnlicher Beschreibung oder vom selben
  Rechnungssteller. Die Abrechnung weist als Hinweis darauf hin, wenn zwei Positionen derselben
  Kostenart im Jahr stehen und eine davon keinen Beleg hat, und rät dann zum Löschen einer der
  beiden (nur den Beleg zuzuordnen ließe die Summe doppelt); die Ampel im Cockpit zählt ihn mit,
  wenn eine Position mit und eine ohne Beleg dasteht oder es mehr sind als im Vorjahr. Auch das
  Kostenformular fragt beim Anlegen nach, wenn dieselbe Rechnung schon erfasst sein könnte. Im
  Januar vergleicht die Schnellerfassung mit dem Jahr des Belegs statt mit dem gewählten. Eine
  Gutschrift gilt dabei nie als dieselbe Rechnung wie eine Rechnung derselben Kostenart (sonst
  riete der Hinweis, eine der beiden zu löschen), nur zwei Gutschriften können es sein.
  ([#141](https://github.com/speedone/mietfuchs/issues/141))
- **Belege werden auf dem Server gebucht, und eine Rechnung landet genau einmal in den Kosten.**
  Das Ergebnis einer KI-Auswertung wird gespeichert, mit Positionen, Beträgen und
  Rechnungssteller, und bleibt nach dem Neuladen erhalten: Der Posteingang zeigt „Weiter
  prüfen“, die Schnellerfassung die offenen Auswertungen des Objekts. Schnellerfassung, KI auf der
  Kostenseite und Posteingang benutzen dieselbe Prüfung und dieselbe Ampel: je Zeile neu
  anlegen, mit einer vorhandenen Position verknüpfen oder verwerfen (die Auswertung bleibt
  gespeichert), dann zeigt die Vorschau, was mit jeder Position geschieht, auch welche Zeilen
  verworfen werden, und „Buchen“ tut genau das. „Ausblenden“ auf der Kostenseite nimmt nur die
  Karte aus der Warteschlange; die Auswertung bleibt offen und steht in der Schnellerfassung.
  Die KI auf der Kostenseite schickt Objekt und Jahr mit, ein nicht gebuchter Beleg wartet
  deshalb im Posteingang des richtigen Objekts. Eine rote Zeile ist nicht vorab angehakt, und
  das Jahr aus dem Beleg geht dem gewählten vor; das gewählte bleibt dabei gespeichert, und weicht
  das Jahr aus dem Beleg davon ab (eine Jahresrechnung vom Februar, deren Leistungszeitraum die KI
  nicht gelesen hat), ist die Zeile gelb und nicht vorab angehakt, „Alle grünen übernehmen“ bucht
  sie nicht. Die Vorschau nennt das Jahr jeder neuen Position, und beide Seiten zeigen „Jahr …“ an
  einem Beleg aus einem anderen Jahr. Hängt ein Beleg oder ein Beleg gleichen Inhalts schon von
  Hand an einer Position, gilt sie für jede seiner Zeilen als mögliche Doppelung, gleich welcher
  Kostenart: Die Zeile ist rot, und angelegt wird sie nur nach ausdrücklicher Bestätigung. Ebenso
  jede Zeile, die beim erneuten Auswerten eines schon gebuchten Belegs dazukommt, etwa weil ein
  Betrag von Hand berichtigt war oder die KI die Rechnung anders aufteilt; sie nennt die schon
  gebuchten Positionen, und auch das Verknüpfen mit einer davon, das ihren Betrag erhöht,
  geschieht nur nach „Trotzdem verknüpfen“. Eine verknüpfte Position trägt die Summe aller Zeilen, die an ihr hängen,
  auch aus zwei Belegen wie Abschlag und Restrechnung; eine Schätzung aus dem Vorjahr wird mit
  Ansage ersetzt, ebenso ein §35a-Lohnanteil, den die Rechnung nicht nennt; die Ampel vergleicht
  dann den Stand nach dem Verknüpfen mit dem Vorjahr und zählt Schätzung und Rechnung nicht
  zusammen; ersetzen mehrere Zeilen eines Belegs dieselbe Schätzung, rechnen sie dabei gemeinsam
  und zeigen dieselbe Abweichung. Eine Gutschrift wird
  nie verrechnet und nie als Ziel angeboten. Doppelt klicken, neu laden oder eine Anfrage
  wiederholen bucht nichts zweimal: Was genau so gebucht ist, meldet Erfolg ohne Änderung; eine
  Abweichung oder ein Stand, der sich seit der Vorschau geändert hat, antwortet mit dem
  aktuellen Stand und einer neuen Vorschau, statt still anders zu buchen. Löst man eine Zeile,
  sagt die Vorschau, ob der Beleg der Position wechselt. Ändert das Verknüpfen oder „Betrag prüfen“
  im Belegordner den Betrag einer Position, deren Abrechnung schon abgeschlossen ist, sagen Vorschau
  und Kasten es: Die Abrechnung bleibt, wie sie verschickt wurde, und ändert sich der Saldo eines
  Mieters, zeigt die Abrechnungsseite das als Abweichung. Objekt und Jahr einer Auswertung sind
  nach der ersten Buchung fest; vorher ziehen Posteingang und Auswertung sie gegenseitig mit.
  Belegmappe und Steuer-ZIP nehmen auch Belege auf, die nur über eine gebuchte Zeile an einer
  Position hängen; die Karte im Belegordner zeigt die Summe der eigenen Zeilen, und der
  Hinweis auf eine mögliche doppelte Rechnung erscheint bei gleichen Beträgen an einer Position.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- **Belegordner statt Belegarchiv.** Voreingestellt sind das gewählte Objekt und das
  Abrechnungsjahr, umschaltbar auf alle Objekte und alle Jahre. Je Kostenart gibt es ein Register
  mit Summe; jeder Beleg steht als Karte mit Vorschaubild, Rechnungssteller, Betrag, Rechnungsdatum
  (sofern die KI es gelesen hat) und den Positionen, an denen er hängt. Die Suche findet
  Rechnungssteller, Beschreibung, Betrag („128,40“), Dateinamen und Jahr. Doppelt hochgeladene
  Belege erkennt Mietfuchs am Inhalt (Prüfsumme), auch unter anderem Namen; der frühere Hinweis
  „gleiche Dateigröße“ entfällt. Der Eintrag steht in der Seitenleiste unter „Sammeln“.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- **Belegabdeckung und „Beleg nachreichen“.** Der Belegordner zeigt je Objekt und Jahr, welcher
  Anteil der erfassten Kosten durch einen Beleg gedeckt ist, und an jeder Position ohne Beleg
  lässt sich einer hochladen oder aus dem Posteingang zuordnen. Das Cockpit führt dazu die Zeile
  „Belege vollständig“; sie wird höchstens gelb, denn ein fehlender Beleg ändert keine Zahl.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- **Posteingang.** Belege lassen sich direkt im Belegordner hochladen, auch mehrere auf einmal
  oder per Ziehen. Sie liegen dann im Posteingang, mit Objekt und Jahr, und werden von dort einer
  Position zugeordnet oder per KI ausgewertet, ohne ein zweites Mal hochgeladen zu werden.
  Originalname und genaue Hochladezeit bleiben erhalten, auch über ein Backup hinweg; bisher
  verschob das Wiederherstellen die Anzeige um bis zu zwei Stunden. Nennt der Name eines Belegs
  eine Kostenart, stehen beim Zuordnen die passenden Positionen oben. Nach dem Zuordnen oder
  Nachreichen fragt der Belegordner nach dem Betrag der Position, denn eine aus dem Vorjahr
  übernommene trägt oft noch einen geschätzten. Bei Einzelbeträgen, „laut Gemeinschaftsabrechnung“
  oder einem Lohnanteil über dem neuen Betrag öffnet sich dafür die Position im Formular. „Per KI
  auswerten“ führt in dieselbe Prüfung wie die Schnellerfassung.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- **Mappen packen.** „Belegmappe für Mieter“ erstellt je Objekt und Jahr eine PDF mit den Belegen
  der umgelegten Positionen in der Reihenfolge der Abrechnung und einem Deckblatt „Position →
  Beleg, Seite“, für die Belegeinsicht, die seit 2025 auch elektronisch gewährt werden darf
  (§ 556 Abs. 4 BGB). Belege mit Einzelbeträgen je Mieter, etwa die Abrechnung eines
  Messdienstes, und zu Positionen, die nur einzelne Mieter betreffen (Direktzuordnung,
  Teilnehmer), kommen wegen der Daten anderer Mieter nur auf ausdrückliche Wahl hinein. Ein
  Beleg, der sich nicht übernehmen lässt, steht auf dem Deckblatt mit dem Hinweis, ihn gesondert
  beizulegen.
  „Belege für die Steuer“ lädt ein ZIP aller Belege des Jahres, geordnet nach den Gruppen der
  Anlage V, einschließlich der nicht umlagefähigen, mit einer Übersicht als CSV.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- **Steuerübersicht: Werbungskosten bei teilweiser Eigennutzung aufgeteilt.** Wohnen Sie selbst
  im Haus, zeigt die Übersicht als Hauptzahl die abziehbaren Werbungskosten und daneben den
  privaten Teil. Jede Position ist aufgeteilt: Was einer Einheit direkt zugeordnet ist, gehört
  ganz zu ihr; Kosten des ganzen Gebäudes werden nach dem Verhältnis der Wohn- und Nutzflächen
  aufgeteilt (BFH, Urteil vom 24.06.2008, IX R 26/06); bei umlagefähigen Kosten gilt der
  Eigenanteil aus der Nebenkostenabrechnung, bei abgeschlossener Abrechnung ihr eingefrorener
  Stand, soweit eine Position seither nicht nachgetragen oder geändert wurde. Gibt es Einheiten
  außerhalb der Abrechnungseinheit, etwa ein getrennt abgerechnetes Gewerbe, gilt auch für
  umlagefähige Kosten die Fläche des ganzen Gebäudes. Die Tabelle nennt je Position Gesamtbetrag, privat, abziehbar und die Zuordnung wie im
  Vordruck („direkt“ oder anteilig mit dem abzugsfähigen Anteil in Prozent), mit Rechenweg zum
  Aufklappen; der Ausdruck taugt als gesonderte Aufstellung für das Finanzamt. Hinweise nennen,
  was nicht gerechnet wird (AfA, Schuldzinsen, § 82b EStDV, verbilligte Vermietung), und
  beziffern den Unterschied, wo die Abrechnung nicht nach Fläche verteilt. Die Übersicht im ZIP
  „Belege für die Steuer“ nennt je Position ebenso den privaten und den abziehbaren Teil, mit
  denselben Summen wie die Steuerübersicht. Ohne selbstgenutzte Wohnung ändert sich keine Zahl.
  ([#163](https://github.com/speedone/mietfuchs/issues/163))
- **Kosten: „Nicht umlagefähig“ lässt sich für die Steuer einer Einheit zuordnen.** Die Auswahl
  „Betrifft (für die Steuer)“ ordnet etwa eine Badrenovierung der vermieteten Wohnung (voll
  abziehbar) oder der eigenen Wohnung (privat) zu, oder eine Dachreparatur nur den Einheiten des
  betroffenen Gebäudeteils; ohne Auswahl gilt das ganze Gebäude. Die
  Nebenkostenabrechnung bleibt davon unberührt.
  ([#163](https://github.com/speedone/mietfuchs/issues/163))
- **Anleitungen je Vermietungsart auf „Hilfe & Begriffe“.** Für acht Lagen sagt Mietfuchs, wie
  Sie sie anlegen und was daraus wird: Haus mit Einliegerwohnung, Mehrfamilienhaus, vermietete
  Eigentumswohnung mit Hausgeldabrechnung, mehrere Objekte, Garage oder Stellplatz, Pauschale
  oder Inklusivmiete, die fertige Abrechnung eines Messdienstes und Mieterwechsel mit Leerstand.
  Jede Anleitung nennt, ob sie auf Sie zutrifft, die Schritte mit einem Knopf zur passenden Seite,
  ein nachgerechnetes Beispiel, worauf Sie rechtlich achten müssen (mit Norm) und was Mietfuchs
  noch nicht kann (mit Verweis auf das Issue). Die Suche der Seite findet Anleitungen und Begriffe
  und klappt die Treffer auf.
  ([#164](https://github.com/speedone/mietfuchs/issues/164))

### Geändert

- **Lexikon: Abrechnungsfrist bei verspätetem oder angefochtenem Grundsteuerbescheid.** Liegt der
  Bescheid ohne Ihr Verschulden noch nicht vor, oder haben Sie gegen ihn, den Grundsteuerwert-
  oder den Messbescheid Einspruch eingelegt, dürfen Sie mit der Grundsteuer warten, bis der
  endgültige Bescheid da oder über den Einspruch entschieden ist. Das Übrige rechnen Sie
  fristgerecht ab und behalten sich die Grundsteuer ausdrücklich vor; gefordert wird sie im
  Regelfall innerhalb von drei Monaten danach (BGH, Urteil vom 20.05.2026, VIII ZR 6/24). Bei der
  Heizkostenverordnung nennt das Lexikon die Nachrüstfrist für fernablesbare Geräte zum
  31.12.2026.
  ([#110](https://github.com/speedone/mietfuchs/issues/110))
- **Der Überschuss der Steuerübersicht rechnet mit den abziehbaren Werbungskosten.** Bisher zog
  er bei teilweiser Eigennutzung die vollen Kosten ab und fiel um den privaten Anteil zu niedrig
  aus. Für bestehende Daten: Wer eine selbstgenutzte Wohnung angelegt hat, sieht für vergangene
  Jahre einen höheren Überschuss; eine Zahl, die schon in einer Steuererklärung steht, gleichen
  Sie bitte mit Ihrem Steuerberater ab. Ältere Positionen „Nicht umlagefähig“ ohne Zuordnung
  gelten als Kosten des ganzen Gebäudes, bis Sie sie einer Einheit zuordnen. Trägt eine Position
  aus einer älteren Version schon eine Zuordnung, gilt diese; die Steuerübersicht weist darauf hin
  (siehe *Hinweise zur Aktualisierung*).
  ([#163](https://github.com/speedone/mietfuchs/issues/163))

### Behoben

- **§35a-Bescheinigung: je Mieter wie von Hand gerundet.** Der Lohnanteil, den die Abrechnung je
  Mieter bescheinigt, ging vom schon auf Cent gerundeten Kostenanteil aus und konnte so einen Cent
  zu niedrig sein (etwa 45,20 € statt 300 € × 55/365 = 45,21 €). Jetzt wird er je Mieter so
  gerundet, wie man ihn von Hand nachrechnet, Lohnanteil × ungerundeter Kostenanteil ÷
  Rechnungsbetrag, und liegt nie über dem Kostenanteil des Mieters. Ist eine Rechnung ganz Lohn,
  ist der bescheinigte Lohnanteil genau sein Kostenanteil (etwa 109,15 € bei 109,15 €). Ergäben
  die gerundeten Lohnanteile zusammen mehr als den Lohnanteil der Rechnung, bekommen einzelne
  Mieter je einen Cent weniger. Tragen die Mieter die Rechnung ganz, ergeben ihre Lohnanteile
  zusammen genau den Lohnanteil der Rechnung, und einzelne Mieter können dafür einen Cent mehr oder
  weniger bekommen als von Hand gerundet. Jede solche Abweichung nennt der Rechenweg an der Zeile,
  mit dem rechnerischen Wert, ebenso einen auf den Kostenanteil begrenzten Lohnanteil. **Es ändert
  sich nur der §35a-Ausweis**, in noch offenen Abrechnungen um höchstens einen Cent je Mieter und
  Position; Kostenanteile, Nachzahlungen und Guthaben, Vermieter- und Eigenanteil sowie die
  Steuerübersicht bleiben unverändert. Abgeschlossene Abrechnungen bleiben, wie sie verschickt
  wurden.
  ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **Stammdaten: Die Tabelle „Mietverhältnisse“ passt in ihre Karte.** „Mieterwechsel“, ✎ und 🗑
  waren auch auf großen Bildschirmen nur durch waagrechtes Scrollen erreichbar. Jetzt brechen
  Kopfzeilen, Staffeln und Aktionen um; am Handy ist die Tabelle deutlich schmaler.
  ([#180](https://github.com/speedone/mietfuchs/issues/180))
- **Texte: Ein- und Mehrzahl, Aufzählungen und Anführungszeichen.** Statt „Wohnung(en)“,
  „Mietverhältnis(se)“, „Position(en)“ oder „Belegdatei(en)“ stehen in Cockpit, Abrechnung und
  Kosten die passenden Formen; eine Garage ohne Fläche heißt im Hinweis „Einheit“ statt
  „Wohnung“. Aufzählungen in Hinweisen enden mit „und“, auch die Positionen beim Hinweis „Einheit
  ohne Fläche“. Die Zählerwarnung nennt die Zählerart mit ihrer Beschriftung („Kaltwasser“ statt
  „kaltwasser“). Anführungszeichen schließen typografisch („…“ statt „…"), etwa in den Warnungen zu
  Kabel und Heizung, auf der Zählerseite und in den Fragen vor dem Wiederherstellen und Löschen.
  Ebenso „1 grüner Vorschlag bereit“ in der Schnellerfassung, „ein Modell steht zur Wahl“ in den
  KI-Einstellungen und „(1 Tag)“ im Zeitraum auf der Abrechnung; im Belegordner fehlte nach dem
  Betrag der Position ein Leerzeichen vor „Stimmt er …“.
  Abgeschlossene Abrechnungen behalten ihren Wortlaut.
  ([#180](https://github.com/speedone/mietfuchs/issues/180),
  [#142](https://github.com/speedone/mietfuchs/issues/142))
- **Belegordner: Löschen eines Verzeichnisnamens antwortet „nicht gefunden“** statt mit einem
  Serverfehler. Gelöscht wurde auch vorher nichts.
  ([#180](https://github.com/speedone/mietfuchs/issues/180))

### Hinweise zur Aktualisierung

- Die Datenbank bekommt beim ersten Start drei Tabellen dazu: Angaben zu Belegen (Migration
  `0012_belege`) und die gespeicherten Auswertungen (Migration `0013_belegbuchung`). Beim Update
  von 0.9.0 laufen beide Schritte in einem Start, davor legt Mietfuchs eine Sicherung
  `mietfuchs.sqlite.vor-0012_belege` an. Vorhandene Positionen und Belege brauchen nichts: Belege
  stehen weiter im Belegordner, ihre Angaben liest Mietfuchs aus der Datei, und für bestehende
  Positionen gilt weiter der Beleg an der Position. Backup und Wiederherstellen nehmen Angaben
  und Auswertungen mit.
  ([#170](https://github.com/speedone/mietfuchs/issues/170))
- Bis Version 0.8.0 speicherte das Formular auch bei „Nicht umlagefähig“ einen Umlageschlüssel,
  oft „direkt“ mit einer Wohnung. Wurde eine solche Position seitdem nicht neu gespeichert, gilt
  diese Wohnung jetzt als „Betrifft (für die Steuer)“: Die Kosten sind dann ganz privat (eigene
  Wohnung) oder ganz abziehbar (vermietete Wohnung) statt nach Fläche aufgeteilt. Gibt es eine
  selbstgenutzte Wohnung, nennt die Steuerübersicht jede Position „Nicht umlagefähig“, die
  bestimmten Einheiten zugeordnet ist. Betrifft eine davon das ganze Gebäude, wählen Sie unter
  *Kosten* bei „Betrifft (für die Steuer)“ „das ganze Gebäude (nach Fläche)“. Eine bewusste
  Zuordnung bleibt, wie sie ist.
  ([#163](https://github.com/speedone/mietfuchs/issues/163))

## [0.9.0] – 2026-10-02

### Neu

- **Nach einem Update sagt Mietfuchs, dass eine Sicherung angelegt wurde.** Hat der Start die
  Datenbank auf den neuen Stand gebracht, nennt die Oberfläche oben auf jeder Seite einmal die
  neue Version und den Namen der Sicherung im Datenordner (`mietfuchs.sqlite.vor-…`) und
  verweist auf die Anleitung, wie man zur vorigen Version zurückkommt. Der Hinweis lässt sich
  schließen und kommt beim nächsten Start nicht wieder. Nach dem Umstieg aus einer `db.json` und
  nach dem Wiederherstellen eines Backups erscheint er nicht, denn dort entsteht keine solche
  Sicherung.
  ([#154](https://github.com/speedone/mietfuchs/issues/154))
- **Steuerübersicht: Hinweise zu den Zeilen 24 und 20 der Anlage V.** Ist eine Inklusivmiete
  vereinbart, erinnert die Übersicht an das Kennzeichen „Nebenkosten nicht gesondert vereinbart“
  in Zeile 24, bei gemischten Verträgen mit dem Rat, den Eintrag zu klären; eine
  Betriebskostenpauschale ist nach dem Wortlaut der Zeile 20 den Umlagen zuzuordnen.
  ([#96](https://github.com/speedone/mietfuchs/issues/96))
- **Baujahr der Kabel- oder Antennenanlage am Objekt.** Wurde die Anlage ab dem 01.12.2021
  errichtet, waren die Gebühren für das TV-Signal nie umlagefähig, auch 2022 und 2023 nicht
  (§ 2 Satz 2 BetrKV). Tragen Sie das in den Stammdaten beim Objekt ein; die Abrechnung warnt dann
  in jedem Jahr bei der Kostenart „Kabel/Antenne“.
  ([#121](https://github.com/speedone/mietfuchs/issues/121))
- **Einheit ohne Anschluss.** An einer Wohnung oder Garage lässt sich angeben, für welche
  Zählertypen es keinen Anschluss gibt, etwa kein Wasser in der Garage. Beim Verbrauchsschlüssel
  gilt sie dann nicht als Wohnung ohne Zähler: Es gibt keine unzutreffende Warnung mehr, und der
  Rest des Hauptzählers zählt wieder als Eigenanteil, wenn nur Ihre eigene Wohnung keinen Zähler
  hat.
  ([#117](https://github.com/speedone/mietfuchs/issues/117))
- **Wiederöffnen verliert den verschickten Stand nicht mehr.** Öffnen Sie eine abgeschlossene
  Abrechnung wieder, bleibt der bisherige Stand unter „Frühere Abschlüsse dieses Jahres“ erhalten,
  mit Abschluss-, Versand- und Öffnungsdatum und den Salden je Mieter. So lässt sich eine
  Korrektur gegenüber Mieter und Finanzamt begründen.
  ([#56](https://github.com/speedone/mietfuchs/issues/56))
- **Abgeschlossene Jahre zeigen, wenn die heutige Berechnung abweicht.** Öffnen Sie die
  Abrechnung eines abgeschlossenen Jahres, rechnet Mietfuchs im Hintergrund neu und nennt je
  Mieter, ob sich der Saldo seit dem Abschluss verändert hat und zu wessen Gunsten. Zugunsten des
  Mieters ist eine Korrektur möglich und in der Regel geboten; zugunsten des Vermieters sagt der
  Hinweis, ob die Frist nach § 556 Abs. 3 BGB schon abgelaufen ist. Die verschickte Abrechnung
  bleibt dabei unverändert.
  ([#56](https://github.com/speedone/mietfuchs/issues/56))
- **Rechenweg auf Klick.** Unter jeder Zeile der Abrechnung zeigt „Rechenweg“ Schritt für
  Schritt, wie Ihr Anteil zustande kommt: Rechnungsbetrag, Umlageschlüssel, Anteil an der
  Verteilbasis, die Rechnung selbst und das gerundete Ergebnis, bei Bedarf mit dem Hinweis, wohin
  ein Restcent gegangen ist, und dem Lohnanteil nach § 35a. So können Sie jede Zahl nachvollziehen
  und einem Mieter erklären. Auf dem Ausdruck für den Mieter erscheint der Rechenweg nicht.
  ([#114](https://github.com/speedone/mietfuchs/issues/114))
- **Fachbegriffe erklären sich selbst.** In den Formularen sind Begriffe wie Umlageschlüssel,
  Miteigentumsanteile, Pauschale oder Eigenanteil gestrichelt unterstrichen; ein Antippen zeigt,
  was sie bedeuten, ein Beispiel mit Zahlen, die Rechtsgrundlage und ob Sie das überhaupt
  brauchen. Jeder Hinweis auf der Abrechnung nennt die passenden Begriffe, und die neue Seite
  „Hilfe & Begriffe“ sammelt alle zum Nachschlagen.
  ([#113](https://github.com/speedone/mietfuchs/issues/113))
- **Hinweise sagen, wie ernst sie sind und wo man sie behebt.** Auf der Seite Abrechnung steht
  jeder Hinweis jetzt mit Stufe (Fehler, Warnung, Hinweis) und kurzem Titel, und ein Knopf
  „Hier beheben →“ führt zur Seite, auf der man es ändert. Darunter nennt die Abrechnung ihren
  Rechtsstand: das Datum, auf dem Mietfuchs' Regeln stehen, und die Regeln, die im Jahr gelten.
  Beim Abschließen wird er mit eingefroren, eine spätere Rechtsänderung erklärt eine versandte
  Abrechnung also nicht rückwirkend anders.
  ([#112](https://github.com/speedone/mietfuchs/issues/112))
- **Mehrere Objekte in einer Installation.** Neben dem bisherigen Haus lassen sich weitere
  Objekte anlegen: weitere Mehrfamilienhäuser, vermietete Eigentumswohnungen,
  Einfamilienhäuser oder etwa ein Garagenhof. Jedes Objekt hat seine eigenen Wohnungen, Zähler
  und Kosten und damit eine eigene Abrechnung, ein eigenes Mietkonto und eine eigene
  Steuerübersicht. Das Objekt wählen Sie in der Seitenleiste über dem Abrechnungsjahr. Solange
  Sie nur ein Objekt haben, erscheint dort nichts, und für Sie ändert sich nichts: Nach dem
  Update steht Ihr bisheriger Bestand in „Objekt 1“, benannt wie bisher Ihr Haus, und durch die
  Objekte ergibt jede Abrechnung auf den Cent dieselben Zahlen (anders nur beim Wasser mit
  Hauptzähler, siehe unter „Behoben“ #116). Weitere Objekte legen Sie in den Stammdaten
  an. Dort kann ein Objekt auch einen abweichenden Vermieter, eine andere Bankverbindung oder
  Zahlungsfrist haben, etwa das Haus der Eltern oder einer Erbengemeinschaft; sonst gelten die
  Angaben aus den Einstellungen. ([#92](https://github.com/speedone/mietfuchs/issues/92))
- **Vermietete Eigentumswohnungen: Umlage laut Gemeinschaftsabrechnung.** Tragen Sie als Betrag
  Ihren Anteil aus der Hausgeldabrechnung ein und daneben Maßstab (etwa Miteigentumsanteile),
  Summe in der Anlage und Gesamtkosten. Die Abrechnung zeigt dem Mieter den Rechenweg
  („124 von 10.000 MEA · Gesamtkosten der Anlage 50.000,00 €“), und passt Ihr Betrag nicht zu
  den Angaben, weist Mietfuchs darauf hin. Die Miteigentumsanteile einer Wohnung stehen in den
  Stammdaten. ([#94](https://github.com/speedone/mietfuchs/issues/94))
- **Einzelbeträge je Mieter**, etwa aus der Heizkostenabrechnung von Techem, ista, Brunata oder
  Minol: Jeder Mieter trägt genau seinen Betrag, auch bei einem Wechsel unterm Jahr, und den Rest
  trägt der Vermieter. Fehlt für einen Mieter ein Betrag, sagt die Abrechnung es.
  ([#94](https://github.com/speedone/mietfuchs/issues/94))
- **Nur bestimmte Wohnungen beteiligen**: Unter „Weitere Optionen“ einer Kostenposition lässt
  sich festlegen, welche Wohnungen sie tragen, etwa der Aufzug nur für ein Haus.
  ([#94](https://github.com/speedone/mietfuchs/issues/94))
- **Pauschale, Inklusivmiete und Warmmiete.** Am Mietverhältnis lässt sich unter „Weitere
  Angaben“ festlegen, dass die Nebenkosten als Pauschale gezahlt werden oder in der Miete
  enthalten sind, getrennt für Heizung und Warmwasser. Ein solcher Mieter bekommt keine
  Abrechnung, sein Anteil bleibt beim Vermieter und zählt als Werbungskosten; die Seite
  Abrechnung nennt ihn unter „Ohne Abrechnung“. Ist für die Heizung eine Pauschale vereinbart,
  obwohl das Haus nicht das selbstbewohnte Zweifamilienhaus ist, weist Mietfuchs auf die
  Heizkostenverordnung hin. ([#93](https://github.com/speedone/mietfuchs/issues/93))
- **Kostenart „Heizung und Warmwasser“**, auch in der KI-Auswertung und in der
  Steuerübersicht. ([#93](https://github.com/speedone/mietfuchs/issues/93))
- **Vor jedem Update der Datenbank legt Mietfuchs eine Sicherung daneben**, als
  `mietfuchs.sqlite.vor-<Schritt>` im Datenordner. Lässt sie sich nicht anlegen, etwa weil die
  Platte voll ist, bleibt die Datenbank unverändert und Mietfuchs sagt, woran es liegt. Wie Sie
  damit zu einer älteren Version zurückkehren, steht in [MIGRATION.md](MIGRATION.md) unter „Zurück
  zu einer älteren Version“.
  ([#92](https://github.com/speedone/mietfuchs/issues/92))

### Geändert

- **Mietfuchs siezt jetzt durchgängig.** Cockpit, Schnellerfassung, Kosten, KI-Einstellungen,
  Update-Hinweis und einige leere Listen duzten, während Lexikon, Nutzungshilfe, Steuerübersicht
  und die Meldungen des Servers siezten.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))

### Behoben

- **Personenschlüssel bei Leerstand: den Anteil der leeren Wohnung trägt der Vermieter.** Bisher
  hatte eine leerstehende Wohnung beim Schlüssel „Personen“ keine Personentage und fiel aus der
  Verteilbasis; ihr Anteil ging an die übrigen Mieter, anders als bei Fläche und Einheiten. Jetzt
  zählt jede Wohnung der Abrechnungseinheit für jeden Tag ohne Mietverhältnis mit einer Person,
  auch zwischen zwei Mietern, und dieser Anteil steht im Vermieteranteil als Leerstand. Den
  Grundsatz hat der BGH am Flächenschlüssel entschieden (Urteil vom 31.05.2006, VIII ZR 159/05);
  für den Personenschlüssel ist er nicht abschließend geklärt, nach BGH, Beschluss vom 08.01.2013,
  VIII ZR 180/12, kommt eine fiktive Person für die Zeit des Leerstands in Betracht. Die eine
  Person ist eine Auslegung von Mietfuchs; ein Hinweis an der Abrechnung sagt das, der Rechenweg
  nennt die Leerstandstage. Selbstgenutzte Wohnungen, Einheiten ohne Fläche und ohne Bewohner
  (Garage, Stellplatz, auch leer) sowie Wohnungen, die an der Position nicht teilnehmen, bleiben
  wie bisher; zu einer ganz leeren Einheit mit 0 m² gibt es einen Hinweis, falls sie doch eine
  Wohnung ist. Das Cockpit fragt bei einer leeren Einheit mit 0 m² entsprechend nach, statt eine
  Wohnfläche zu verlangen. Eine leere Garage mit eingetragener Fläche zählt als Leerstand.
  **Ihre Zahlen ändern sich**: In noch offenen Jahren mit einer Position nach Personen und einer
  zeitweise leeren Wohnung zahlen die Mieter weniger und Sie mehr. Wohnen Sie selbst im Haus, kann
  dabei der private Anteil (Eigenanteil) in der Steuerübersicht kleiner werden, denn der Anteil des
  Leerstands ist anders als der Eigenanteil als Werbungskosten abziehbar. Abgeschlossene Abrechnungen
  bleiben unverändert; die Seite Abrechnung zeigt dort wie bei jeder Änderung an, welcher Saldo
  sich nach heutiger Berechnung unterscheiden würde.
  ([#177](https://github.com/speedone/mietfuchs/issues/177))
- **Abrechnung: was beim Mieter auf dem Papier steht.** „(manuell angepasst)“ an der
  Vorauszahlung erscheint nur noch am Bildschirm. Statt „Abrechnung nach dem Abflussprinzip“, was
  nicht zutraf, steht dort „Abgerechnet werden die Kosten des Abrechnungsjahres …“. Wechselt die
  Personenzahl im Jahr, nennt die Kopfzeile den Bereich und die Personentage („1 bis 2 Personen
  (457 Personentage)“) statt nur des letzten Stands; gerechnet wird unverändert. „✎ anpassen“
  schließt jetzt auch mit Esc, Enter übernimmt. Nach dem Wiederöffnen nennt die Seite das
  Versanddatum der früheren Fassung, statt die Frist nach § 556 Abs. 3 BGB scheinbar neu laufen zu
  lassen. ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **„Hier beheben →“ führt zum Eintrag, nicht nur zur Seite.** Ein Hinweis der Abrechnung öffnet
  die betroffene Kostenposition, Wohnung oder das Mietverhältnis zum Bearbeiten, klappt die
  Ablesungen des Zählers auf oder hebt die Zeile im Mietkonto hervor.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Abrechnung und Steuer: Gründe, Beträge und Beschriftungen.** Die Spalte „Grund“ beim
  Vermieteranteil nennt je Position die tatsächlichen Gründe (etwa Eigennutzung, Leerstand,
  Betriebskostenpauschale, Inklusivmiete, Wohnung außerhalb der Abrechnungseinheit, Rest des
  Hauptzählers, Rest nach Einzelbeträgen, Rundungsrest), bei mehreren
  mit Betrag; vorher stand dort immer „Eigennutzung / Leerstand / Rundung / keine Verteilbasis“,
  und so bleibt es bei einer vorher abgeschlossenen Abrechnung. Die Warnung zum Kabelfernsehen
  nach 2024 nennt den Betrag, der auf die Mieter umgelegt ist. Ein aufgeklappter Begriff im
  Rechenweg steht unter der Zeile, statt den Wert darunter zu schieben. Die Kopfzeile endet ohne
  Adresse nicht mehr mit „·“. In der Steuerübersicht stehen Inklusivmieten (ganz oder teilweise)
  in einer eigenen Zeile statt unter „ohne Umlagen (Kaltmiete)“, und der Hinweis zu Zeile 24 bei
  gemischten Verträgen liest sich als ein Satz. Keine Summe ändert sich.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Erfassen: Hinweis und Vorbelegungen.** Ist die Abrechnung des Jahres abgeschlossen, sagt die
  Kostenseite das oben und dass Änderungen als Abweichung angezeigt werden; bearbeiten lässt sich
  weiterhin. Im Formular der Kostenposition schlägt Wasser/Abwasser „nach Verbrauch“ (Kaltwasser)
  vor, wenn jede beteiligte Wohnung einen Kaltwasserzähler hat oder keinen Wasseranschluss; die
  Übernahme aus der KI-Belegauswertung schlägt weiter „nach Personenzahl“ vor. Eine neue Zahlung in einem früheren Jahr steht auf dem 31.12. dieses
  Jahres statt auf heute. Ein neues Mietverhältnis wählt die erste vermietbare Wohnung ohne
  laufendes Mietverhältnis vor statt einer selbstgenutzten.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Stammdaten: was die Listen zeigen und was die Löschfrage sagt.** Die Liste der
  Mietverhältnisse kennzeichnet Pauschale und Inklusivmiete („Pauschale“, „inklusiv“, „kalt
  pauschal · Heizung abgerechnet“), die Wohnungsliste zeigt die Miteigentumsanteile. Die Frage
  vor dem Löschen einer Wohnung nennt mit Anzahl, was mitgelöscht wird: Mietverhältnisse, Zähler,
  Ablesungen, Zahlungen und Angaben an Kostenpositionen; direkt zugeordnete Rechnungen bleiben.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Kostenposition: weniger Missverständliches.** „Nicht umlagefähig“ und „Zuführung
  Erhaltungsrücklage“ zeigen keine Schlüsselauswahl mehr, die Liste sagt „- trägt der Vermieter“;
  gerechnet wird unverändert; auch das Cockpit verlangt für sie keine Ablesungen und prüft ihretwegen
  nicht die Verteilbasis. „Summe in der Anlage“ heißt je Maßstab „Summe der
  Miteigentumsanteile in der Anlage (z. B. 1.000 MEA)“, „Summe der Wohnflächen …“ oder „Zahl der
  Einheiten …“. Beim Verbrauchsschlüssel ist der Zählertyp vorgewählt, wenn es nur einen gibt.
  Bei Einzelbeträgen heißt es „den Rest trägt der Vermieter“. Das Lexikon erklärt das Hausgeld
  (Vorschuss). ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Lexikon: Einliegerwohnung.** Der Begriff erklärt, wie man sie in Mietfuchs anlegt
  (eigene Wohnung selbstgenutzt, Hauszähler als Hauptzähler), was beim Eigenanteil, bei den
  Heizkosten (§ 2 HeizkostenV) und in der Anlage V daraus folgt; Stammdaten und Zählerformular
  verweisen darauf. ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Anschlüsse einer Einheit, positiv gefragt.** Statt „Kein Anschluss für“ fragt das
  Wohnungsformular unter „Weitere Angaben - Anschlüsse“, welche Anschlüsse die Einheit hat;
  angehakt heißt angeschlossen. Angeboten werden nur Zählerarten, die es im Objekt gibt, und eine
  Ausnahme steht in der Zusammenfassung und in der Wohnungsliste („ohne Wasseranschluss“).
  Gespeichert wird wie bisher nur die Ausnahme, bestehende Angaben gelten unverändert.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Zähler: Endstand, Datum und Einheit.** Fehlt beim Zählerwechsel der Endstand, steht in der
  Tabelle „Endstand alt: fehlt“ statt einer Lücke. Die Meldungen zu Ablesungen nennen das Datum
  deutsch („am 01.07.2025“). Die Einheit eines neuen Zählers folgt seiner Sparte: kWh für Wärme
  und Strom, m³ für Wasser, bei Sonstigem leer statt „m³“.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Backup: Name und Datum der Belege.** Die Datei heißt `mietfuchs-backup-….zip` statt
  `nebenkosten-backup-….zip`. Nach dem Wiederherstellen tragen Belege wieder ihr ursprüngliches
  Datum statt des Tages der Wiederherstellung.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Ein Jahr ohne Kosten kündigt kein Guthaben mehr an.** Cockpit und Übersicht zeigten für ein
  Jahr ganz ohne Kosten die volle Vorauszahlung als voraussichtliches Guthaben und im Vergleich
  zum Vorjahr überall „−100 %“. Jetzt steht dort „Noch keine Kosten … erfasst“, verglichen wird
  erst, wenn das Jahr Kosten hat. ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Der Fuß der Seitenleiste steht am unteren Fensterrand.** „Design“, „Mietfuchs beenden“ und
  der Satz zur lokalen Ablage lagen auf langen Seiten erst nach langem Scrollen im Bild; jetzt
  bleibt die Seitenleiste stehen, ihr Fuß steht bei jeder Fensterhöhe unten, und nur die
  Navigation darüber scrollt. Am Handy gibt es die Umschaltung des Designs wieder, als kleinen
  Knopf „🌗“.
  ([#142](https://github.com/speedone/mietfuchs/issues/142))
- **Ein weiteres Objekt anzulegen sieht nicht mehr aus, als wären die Daten weg.** „Weiteres
  Objekt anlegen“ öffnet jetzt einen eigenen Dialog: Er erklärt, was ein Objekt ist, sagt, dass
  das bisherige unverändert bleibt, fragt Name, Art und Adresse mit Beschriftung ab, und der Knopf
  „Anlegen und zu „…“ wechseln“ kündigt den Wechsel an. Im neuen, noch leeren Objekt steht oben
  auf jeder Seite ein Hinweis, dass es noch keine Wohnungen hat und die Daten im vorigen Objekt
  unverändert sind, mit den Knöpfen „Zurück zu „…““ und „Wohnungen anlegen“. Ab zwei Objekten
  nennt der Seitenkopf jeder Seite das gewählte Objekt, der Umschalter in der Seitenleiste bleibt
  auch am Handy mit „Objekt“ beschriftet, und der Abschlussdialog der Abrechnung nennt das Objekt.
  Bei einer Eigentumswohnung bitten die Stammdaten nur noch um die eigene Wohnung statt um alle
  Wohnungen des Hauses.
  ([#157](https://github.com/speedone/mietfuchs/issues/157))
- **Der Mieterwechsel wird ganz oder gar nicht gespeichert.** Der Assistent in den Stammdaten
  speicherte Auszug, Zwischenablesungen und neues Mietverhältnis nacheinander. Scheiterte der
  letzte Schritt, etwa an einer ungültigen Vorauszahlung, war das alte Mietverhältnis schon
  beendet und die Ablesungen standen da; ein zweiter Versuch legte sie doppelt an. Jetzt geht der
  Wechsel in einem Schritt, die Meldung bleibt im Assistenten stehen, und ein doppelt abgeschickter
  Wechsel legt nichts zweimal an. Zählerstände liest der Assistent wie die Zähler-Seite („1.234“
  ist 1234). Eine unlesbare Kaltmiete oder Vorauszahlung und ein negativer Zählerstand werden
  jetzt im Assistenten gemeldet, statt still wegzufallen. ([#150](https://github.com/speedone/mietfuchs/issues/150))
- **Ein leeres Feld bei der Ablesung ist kein Zählerstand 0 mehr.** Blieb auf der Zähler-Seite der
  Zählerstand leer, speicherte Mietfuchs eine 0; jetzt kommt eine Meldung. Bleibt beim
  Zählerwechsel der Endstand des alten Geräts leer, wird er als fehlend gespeichert und nicht als
  0, damit der Hinweis „Endstand fehlt“ erscheint, statt dass ein falscher Verbrauch Kosten
  zwischen Mietern verschiebt. Zählerstände werden außerdem wie alle Mengen gelesen: „1.234“ ist
  1.234 und nicht 1,234, auf der Zähler-Seite wie in der Schnellerfassung; einen vom Foto gelesenen
  Stand zeigt die Schnellerfassung in deutscher Schreibweise an. Prüfen Sie bitte Ablesungen mit
  Zählerwechsel und dem Endstand 0.
  ([#149](https://github.com/speedone/mietfuchs/issues/149))
- **Ein Objektwechsel speichert nichts mehr ins falsche Haus.** Wechselten Sie das Objekt,
  während ein Formular offen war, landete der Eintrag still im anderen Objekt, etwa eine Zahlung
  beim Mieter des vorigen Hauses, wo sie die Steuerübersicht verändert. Jetzt fragt Mietfuchs vor
  dem Wechsel nach. Wechseln Sie, wird das Formular ohne Speichern geschlossen; brechen Sie ab,
  bleiben Objekt, Formular und Eingaben, wie sie waren; ebenso mit Esc. Dasselbe gilt für
  angefangene Ablesungen, den Mieterwechsel, noch nicht übernommene Belegauswertungen,
  ungespeicherte Änderungen an der Objektkarte und in den Einstellungen sowie für den Wechsel
  nach „Weiteres Objekt anlegen“. Wer schnell hin und her wechselt, sieht keine Wohnungen des
  anderen Objekts mehr.
  ([#145](https://github.com/speedone/mietfuchs/issues/145))
- **Lehnt Mietfuchs das Speichern ab, steht jetzt da, warum.** Bei Kosten, Zählern und
  Ablesungen, Zahlungen, Wohnungen und Mietverhältnissen blieb der Dialog bisher wortlos offen,
  und der Grund stand nur in der Browser-Konsole. Jetzt erscheint er im Dialog, und Ihre Eingaben
  bleiben stehen. Dasselbe gilt beim Löschen, beim Abschließen und Wiederöffnen einer Abrechnung,
  bei der Korrektur der gezahlten Vorauszahlung, den Einstellungen und beim Übernehmen
  ausgewerteter Belege. Eine Meldung verschwindet, sobald Sie ein Formular öffnen oder schließen,
  und steht nicht mehr an einer Stelle, zu der sie nicht gehört.
  ([#146](https://github.com/speedone/mietfuchs/issues/146))
- **Gutschriften lassen sich im Kostenformular erfassen.** Ein negativer Betrag wie „-54,00“
  wird angenommen, auch mit dem typografischen Minus „−“, etwa aus einem kopierten Text. Ein
  Betrag von 0 € wird weiterhin abgelehnt, und die Meldung sagt jetzt, was am Betrag nicht
  stimmt. Eine Gutschrift trägt keinen §35a-Lohnanteil und lässt sich nicht nach Einzelbeträgen
  verteilen; das Formular sagt beides. Dieselbe Regel gilt beim Übernehmen ausgewerteter Belege in
  der Schnellerfassung und bei den Kosten: Eine Gutschrift wird übernommen und ist in der Vorschau
  gelb als Gutschrift markiert; eine Position mit 0 € fällt nicht mehr still weg, sondern ist als
  nicht übernehmbar gekennzeichnet und nicht vorab angehakt. „Alle grünen übernehmen“ übernimmt
  nur die grünen Positionen; bleiben angehakte gelbe oder rote übrig, etwa eine Gutschrift, bleibt
  der Beleg offen, und ein Hinweis nennt, was noch zu prüfen ist.
  ([#139](https://github.com/speedone/mietfuchs/issues/139))
- **„Sonstiges“ statt „Sonstig“.** Die Zählerart und die Kästchen „Kein Anschluss für“ heißen
  jetzt „Sonstiges“, passend zu Kaltwasser und Wärme. Gespeichert wird unverändert derselbe Wert.
  ([#138](https://github.com/speedone/mietfuchs/issues/138))
- **Steuerübersicht zählte ungültige §35a-Lohnanteile mit.** Einen Lohnanteil unter 0, über dem
  Rechnungsbetrag oder an einer Gutschrift bescheinigt die Abrechnung nicht und warnt; die
  Steuerübersicht addierte ihn trotzdem. Beide wenden jetzt dieselbe Regel an.
  ([#148](https://github.com/speedone/mietfuchs/issues/148))
- **Rechenweg „laut Gemeinschaftsabrechnung“ rechnet den Anteil vor.** Er beginnt jetzt mit den
  Kosten der Gemeinschaft und dem Schritt „Anteil an der Gemeinschaft: 85,4 von 1.000 MEA ×
  6.000,00 € = 512,40 €“, nennt einen davon abweichenden angesetzten Betrag und erst dann die
  Verteilung auf die Wohnungen des Vermieters („Anteil Ihrer Wohnung daran“ statt „Anteil an Ihren
  Wohnungen“). Auf der Abrechnung heißt die Spalte bei solchen Positionen „Gesamtkosten bzw.
  Anteil an der Gemeinschaft“, die Zeile sagt, welches von beiden sie zeigt, und die Verteilung
  nennt „Kosten der Gemeinschaft“ statt „Gesamtkosten der Anlage“; weicht der Betrag ab, steht
  „angesetzt laut Hausgeldabrechnung“ auch im Druck. Im Kostenformular ist der rechnerische Anteil
  markiert, wenn er um mehr als 1 € vom Betrag abweicht.
  ([#144](https://github.com/speedone/mietfuchs/issues/144))
- **Heizkosten nur nach Fläche verteilt: jetzt mit Hinweis auf § 12 HeizkostenV.** Wird für eine
  Wohnung keine Heizposition nach Verbrauch verteilt (weder nach Zählern noch als Einzelbeträge
  des Messdienstes noch laut Gemeinschaftsabrechnung; eine Gutschrift oder eine Verbrauchsposition
  ohne Ablesungen zählt dabei nicht), nennt die Abrechnung je Mieter den Betrag,
  um den er seinen Anteil kürzen darf: 15 Prozent (§ 12 Abs. 1 HeizkostenV), denn die Verordnung
  verlangt 50 bis 70 Prozent nach Verbrauch (§ 7 Abs. 1, § 8 Abs. 1). Grundkosten nach Fläche
  neben einer Verbrauchsposition sind der Regelfall und kein Mangel; liegt der Anteil nach Zählern
  dann außerhalb von 50 bis 70 Prozent, gibt es einen Hinweis ohne Betrag. Eine Direktzuordnung
  (etwa die Wartung einer Gastherme) zählt nicht als Verteilung. Im Haus mit höchstens zwei
  Wohnungen, von denen Sie eine selbst bewohnen, darf anderes vereinbart werden (§ 2); dort gibt
  es statt des Betrags einen Hinweis, und eine Einheit ohne Fläche und ohne Bewohner (Garage,
  Stellplatz) zählt dabei nicht als Wohnung, auch nicht
  für die Warnung zur Warmmiete. Mieter mit Pauschale oder Warmmiete bekommen keine
  Heizkostenabrechnung und deshalb keinen Betrag. Das Cockpit meldet in diesem Fall nicht mehr
  „Ablesungen nicht erforderlich“.
  Eine Einheit ohne Wärmeanschluss oder eine Garage ohne Fläche und Bewohner bekommt weder die
  Warnung zur Warmmiete noch einen Kürzungsbetrag.
  ([#140](https://github.com/speedone/mietfuchs/issues/140))
- **Zuführung zur Erhaltungsrücklage zählte als Werbungskosten.** Bei einer vermieteten
  Eigentumswohnung ist sie erst abziehbar, wenn und soweit die Gemeinschaft das Geld für
  Erhaltungsmaßnahmen ausgibt (BFH, Urteil vom 14.01.2025, IX R 19/24). Dafür gibt es jetzt die
  Kostenart „Zuführung Erhaltungsrücklage“: nicht umlagefähig wie bisher, in der Steuerübersicht
  aber neben den Werbungskosten ausgewiesen, und ohne §35a-Lohnanteil. Heißt eine Position „Nicht
  umlagefähig“ nach einer Zuführung zur Rücklage (nicht nach einer Entnahme), weist die
  Steuerübersicht darauf hin; bei einer Eigentumswohnung erklärt sie zudem, dass abgeflossen das
  gezahlte Hausgeld ist (§ 11 Abs. 2 EStG). Die Hilfe zu „Nicht umlagefähig“ und zur
  Hausgeldabrechnung ist richtiggestellt, das Lexikon kennt den Begriff „Erhaltungsrücklage“.
  Bereits erfasste Rücklagen bitte auf die neue Kostenart umstellen.
  Eine Entnahme aus der Rücklage, also eine daraus bezahlte Erhaltung, schlägt Mietfuchs als „Nicht
  umlagefähig“ vor.
  ([#143](https://github.com/speedone/mietfuchs/issues/143))
- **Auf dem Handy passt jede Seite auf den Bildschirm.** Stammdaten, Zähler, Kosten, Abrechnung
  und Mietkonto waren breiter als ein Handy und ließen sich nur mit waagerechtem Wischen lesen.
  Breite Tabellen scrollen jetzt innerhalb ihrer Karte, das Monatsraster im Mietkonto zeigt vier
  Monate je Zeile, und die Navigation oben ist nach denselben Gruppen geordnet wie am Rechner. Der
  Ausdruck bleibt unverändert.
  ([#137](https://github.com/speedone/mietfuchs/issues/137))
- **Die Abrechnung weist auf einen Rückstand im Mietkonto hin.** Zahlt ein Mieter einen Monat
  nicht, rechnete die Abrechnung trotzdem die volle Vorauszahlung an und sagte nichts dazu; wer
  nicht an die Korrektur dachte, verschickte ein zu hohes Guthaben. Jetzt erscheint eine Warnung
  mit dem offenen Betrag, solange für das Jahr keine gezahlte Vorauszahlung eingetragen ist.
  Umgerechnet wird nicht, denn ob eine Teilzahlung die Kaltmiete oder die Vorauszahlung betraf,
  wissen nur Sie. „Hier beheben →“ führt ins Mietkonto. Im laufenden Jahr zählen nur die Monate
  vor dem aktuellen. Wer gar keine Zahlungen erfasst, bekommt den Hinweis nicht.
  Dieselbe Regel gilt jetzt im Mietkonto: Im laufenden Jahr stehen die kommenden Monate als „noch
  nicht fällig“ da und zählen nicht zu den offenen Rückständen.
  ([#133](https://github.com/speedone/mietfuchs/issues/133))
- **Der Vorschlag für die neue Vorauszahlung war zu niedrig, wenn der Mieter erst im Jahr einzog.**
  Mietfuchs teilte den Anteil des Teiljahres durch zwölf, obwohl die Kosten künftig für ein ganzes
  Jahr anfallen; der Mieter hätte im Folgejahr nachgezahlt. Jetzt wird der Anteil zuerst auf das
  volle Jahr hochgerechnet. Endet das Mietverhältnis im Jahr, auch zum 31.12., steht kein Vorschlag
  mehr auf der Abrechnung. Abgeschlossene Abrechnungen behalten ihren eingefrorenen Stand.
  Bei Einzug im Jahr sagt die Abrechnung auch, dass der Anteil auf ein volles Jahr hochgerechnet
  ist.
  ([#134](https://github.com/speedone/mietfuchs/issues/134))
- **Garage und Stellplatz lassen sich mit 0 m² und 0 Personen anlegen.** Bisher verlangte das
  Formular eine Fläche über 0 und mindestens eine Person, und die Garage stand mit erfundenen
  Werten in der Verteilbasis von Flächen- und Personenschlüssel. Jetzt sind 0 m² und 0 Personen
  erlaubt, mit einem kurzen Hinweis am Feld; negative und gebrochene Personenzahlen bleiben
  ausgeschlossen, und die Meldung sagt, was erlaubt ist. Ist eine Einheit mit 0 m²
  ausdrücklich an 0 Personen vermietet, nennt die Abrechnung das nur als Hinweis mit den
  betroffenen Positionen, und das Cockpit färbt sich allein deswegen nicht gelb. Eine bewohnte
  Wohnung mit 0 m², eine leerstehende ohne Fläche oder eine Wohnung mit Fläche und 0 Personen
  meldet sie weiter als Warnung, denn dann ist die Angabe vermutlich vergessen.
  ([#135](https://github.com/speedone/mietfuchs/issues/135))
- **Die Cockpit-Ampel „Zählerstände“ sieht den Hauptzähler.** Bisher zählte sie nur Zähler mit
  Wohnung; fehlte der Endstand des Hauptzählers, blieb sie grün, obwohl er seit #116 die
  Verteilbasis sein kann und die Abrechnung dann nicht stimmt.
  ([#136](https://github.com/speedone/mietfuchs/issues/136))
- **Eine Gutschrift verringert jetzt auch den Eigenanteil.** Bisher sank bei einer Gutschrift
  nur der Vermieteranteil, der Teil Ihrer selbstgenutzten Wohnung blieb unverändert, und die
  Steuerübersicht wies einen zu hohen privaten Anteil aus. Bei noch offenen Jahren mit Gutschriften
  ändert sich deshalb der private Anteil in der Steuerübersicht; abgeschlossene Abrechnungen
  behalten ihren eingefrorenen Stand.
  ([#129](https://github.com/speedone/mietfuchs/issues/129))
- Ein Zählertausch, der als neuer Zähler angelegt wurde statt als Wechsel, gilt beim Hauptzähler
  nicht mehr als Lücke in der Messung, auch wenn daneben ein zweiter Zähler weiterläuft oder ein
  Zähler aus früheren Jahren noch angelegt ist.
- **Miteigentumsanteile „78.43“ wurden als 7843 gelesen**, eine Wohnfläche „1.200“ als 1,2. Das
  Wohnungsformular liest Zahlen jetzt in deutscher und technischer Schreibweise; bei der
  Gemeinschaftsabrechnung hätte der Fehler die Verteilung verschoben. Bitte prüfen Sie die
  Miteigentumsanteile Ihrer Wohnungen, wenn Sie sie mit Punkt eingegeben haben. Geldbeträge liest
  Mietfuchs jetzt nach derselben Regel, „1.240“ € sind also 1.240 € und nicht mehr 1,24 €.
  ([#105](https://github.com/speedone/mietfuchs/issues/105))
- Kleinigkeiten aus den Durchsichten: Das Kostenformular beachtet die Teilnehmer beim Hinweis zur
  Gemeinschaftsabrechnung und bei der Liste der Einzelbeträge, die Summe der Anlage behält ihre
  Nachkommastellen, eine auf Wohnungen beschränkte Position zeigt das schon in der Liste, die
  Warnungen zu fehlender Fläche oder Personenzahl nennen nur Wohnungen, die an einer solchen
  Position teilnehmen, das Cockpit kennt die Gemeinschaftsabrechnung, und die Karte „Objekt“
  verliert keine Eingaben mehr und meldet Fehler beim Speichern.
  ([#105](https://github.com/speedone/mietfuchs/issues/105))
- **Eine alte `db.json` neben einer schon gefüllten Datenbank bleibt nicht mehr stumm.** Wer
  Mietfuchs zuerst startet, etwas speichert und danach seine alte Datei in den Datenordner legt,
  sah bisher ein leeres Haus ohne Erklärung. Der Umstieg unterbleibt weiterhin mit Absicht, damit
  kein neuerer Stand überschrieben wird. Jetzt erscheint aber ein Hinweis, der erklärt, wie Sie
  die alte Datei als ZIP-Archiv über „Backup wiederherstellen …“ prüfen und übernehmen. Stehen in
  der Datenbank bis dahin nur Einstellungen, zeigt Mietfuchs keine leeren Seiten an, in die man
  aus Versehen einen zweiten Bestand schreiben könnte.
  ([#89](https://github.com/speedone/mietfuchs/issues/89))
- **Einzelbeträge vom Messdienst: Der Betrag Ihrer eigenen Wohnung lässt sich jetzt eintragen.**
  Vorher steckte er im Rest beim Vermieter, und die Steuerübersicht nannte den privaten, nicht
  abziehbaren Anteil zu niedrig. Beim Schlüssel „Einzelbeträge je Mieter“ steht dafür unter den
  Mietern ein Feld je selbstgenutzter Wohnung; der Betrag ist Ihr Eigenanteil. Bitte tragen Sie
  ihn bei Abrechnungen eines Messdienstes nach, die auch Ihre Wohnung erfassen.
  ([#104](https://github.com/speedone/mietfuchs/issues/104))
- **Rechtliche Hinweise nach einer Recherche mit Quellen berichtigt** (Stand 30.09.2026). Beim
  Kabelfernsehen gilt die Übergangsregel nur für Anlagen, die vor dem 01.12.2021 errichtet
  wurden, und bei einer Breitband-Verteilanlage bleibt danach nur der Betriebsstrom umlagefähig.
  Bei einer Pauschale oder Warmmiete für Heizung und Warmwasser erklärt die Warnung jetzt, dass
  der Heizanteil als Vorauszahlung zu behandeln und nach Verbrauch abzurechnen ist (BGH VIII ZR
  212/05). Im Lexikon wurden die Einträge zur Heizkostenverordnung, zu § 35a, zum Eigenanteil, zum
  Verbrauchsschlüssel und zum Hauptzähler genauer.
  ([#109](https://github.com/speedone/mietfuchs/issues/109))
- Im Formular für Kostenpositionen ragte das Auswahlfeld „Umlageschlüssel“ über den Rand des
  Seitenfensters, weil seine längste Option breiter ist als das Fenster.
- **Einliegerwohnung mit Zwischenzähler: Der Mieter zahlte das Wasser des Vermieters mit.**
  Hat eine Wohnung keinen eigenen Zähler, verteilte der Verbrauchsschlüssel die ganze Rechnung
  auf die Wohnungen mit Zähler. Jetzt gilt der Hauptzähler des Hauses als Grundlage, und der
  Rest nach Abzug der Zwischenzähler bleibt beim Vermieter, bei der eigenen Wohnung als
  Eigenanteil. Beispiel: 200 m³ im Haus, 40 m³ in der Einliegerwohnung, 1.000 € Wasser; der
  Mieter zahlt jetzt 200 € statt 1.000 €. Voraussetzung ist, dass der Hauptzähler unter
  Zähler als „Haus (Hauptzähler)“ erfasst ist; fehlt er, weist die Abrechnung darauf hin.
  Bitte prüfen Sie noch nicht abgeschlossene Abrechnungen mit dem Schlüssel „Verbrauch“.
  Außerdem erklärt die Warnung zur Warmmiete, wie Mietfuchs die Ausnahme für das
  Zweifamilienhaus mit selbstbewohnter Wohnung erkennt.
  ([#116](https://github.com/speedone/mietfuchs/issues/116))
- **Kabelfernsehen ist seit dem 1. Juli 2024 nicht mehr umlagefähig, und Mietfuchs sagt es jetzt.**
  Mit dem Wegfall des Nebenkostenprivilegs dürfen die Gebühren für das TV-Signal nur noch bis zum
  30.06.2024 über die Nebenkosten umgelegt werden, und nur bei Anlagen, die vor dem 01.12.2021
  errichtet wurden; danach bleibt bei solchen Anlagen nur der Betriebsstrom umlagefähig, bei einer
  Gemeinschaftsantenne auch Prüfung und Einstellung. Für das Abrechnungsjahr 2024 und später weisen
  die Abrechnung und das Kostenformular bei der Kostenart „Kabel/Antenne“ darauf hin. Mietfuchs
  kürzt nicht selbst, weil es nicht wissen kann, welcher Teil der Rechnung das TV-Signal ist.
  Prüfen Sie bitte Abrechnungen ab 2024 mit dieser Kostenart.
  ([#107](https://github.com/speedone/mietfuchs/issues/107))
- **Ein Release-Kandidat meldet sich als Vorabversion.** Die Programmdatei, das Docker-Image und
  die Linux-Pakete aus einem Tag wie `v0.9.0-rc.2` meldeten sich als fertige 0.9.0, und
  erschien die echte 0.9.0, kam kein Update-Hinweis. Jetzt trägt der Bau die Nummer aus dem Tag,
  die Einstellungen sagen „Sie nutzen die Vorabversion 0.9.0-rc.2. Neueste veröffentlichte
  Version: 0.8.0.“, und die fertige Version wird angeboten, sobald sie erscheint. Die Pakete
  sortieren den Kandidaten vor die fertige Version, sodass die Paketverwaltung sie als
  Aktualisierung annimmt. ([#166](https://github.com/speedone/mietfuchs/issues/166))

## [0.8.0] – 2026-09-22

### Geändert

- **Das Backup enthält jetzt die Datenbank, und beim Wiederherstellen kommt sie mit
  zurück.** Am Vorgehen ändert sich für Sie nichts: Backup bleibt „diesen Ordner kopieren", und
  der Knopf in den Einstellungen lädt weiterhin ein ZIP herunter. Neu ist, was darin liegt.
  Im Archiv liegt genau die Ablage, die Ihre Daten wirklich trägt, und beim Wiederherstellen
  gilt eine mitgelieferte Datei `db.json` vor der Datenbank. Das klingt nach einer Kleinigkeit
  und ist keine: Spielen Sie ein Backup ein, das noch von einer Version stammt, die in die
  `db.json` geschrieben hat, bekommen Sie dadurch den Stand zurück, mit dem Sie zuletzt
  gearbeitet haben, und nicht einen älteren aus der Datenbank daneben.
  Spielen Sie ein Backup zurück, das noch mit einer älteren Version erstellt wurde und deshalb
  keine Datenbank enthält, wird sie aus den wiederhergestellten Daten neu aufgebaut, und zwar
  mit derselben Nachrechnung wie beim Umzug: Erst wenn Abrechnung, Verbrauchsübersicht,
  Mietkonto und Steuerübersicht auf den Cent dieselben sind, gilt sie. Ihre bisherige Datenbank
  bleibt dabei als `mietfuchs.sqlite.vor-restore` liegen; lag daneben noch eine `db.json`, wird
  auch sie als `db.json.vor-restore` gesichert.
  Ein Archiv aus einer neueren Mietfuchs-Version oder mit beschädigter Datenbank wird abgelehnt,
  bevor irgendetwas ersetzt ist; Ihre bisherigen Daten sind dann unverändert.
  ([#55](https://github.com/speedone/mietfuchs/issues/55))

- **Ihre Daten ziehen beim ersten Start in eine Datenbank um.** Im Datenordner liegt dafür die
  Datei `mietfuchs.sqlite`, und ab dem Umzug wird dort gelesen und gespeichert. Der Umzug läuft
  von selbst, es ist kein Befehl und keine Antwort nötig, und die Oberfläche sagt einmal, dass er
  stattgefunden hat. Ihre bisherige Datei `db.json` heißt danach `db.json.abgeloest`: Ihr Inhalt
  bleibt unverändert als Rückweg liegen, nur der Name sagt jetzt, dass sie nicht mehr
  mitgeschrieben wird. Daneben liegt ein Protokoll, das aufzählt, was übernommen wurde. Am Backup
  ändert sich nichts: weiterhin diesen Ordner kopieren. Bevor der Umzug gilt, rechnet Mietfuchs
  Abrechnung, Verbrauchsübersicht, Mietkonto und Steuerübersicht für jedes Jahr, in dem etwas
  erfasst ist, aus beiden Beständen nach und vergleicht sie auf den Cent. Weicht ein einziger
  ab, wird nichts übernommen, und Sie erfahren, in welchem Jahr und in welcher Zahl. Haben Sie
  nicht mehr den ganzen Ordner, sondern nur ein Backup-Archiv oder eine lose `db.json` von
  früher, dann beschreibt [MIGRATION.md](MIGRATION.md) den Weg dafür.
  ([#55](https://github.com/speedone/mietfuchs/issues/55))

- **Nach dem Wiederherstellen gelten sofort die Einstellungen aus dem Backup.** Vorher zeigte
  Mietfuchs bis zum nächsten Start noch die Einstellungen von davor, und die nächste beliebige
  Änderung an ihnen hätte den alten Stand wieder festgeschrieben. Betroffen waren auch
  Vermietername und IBAN, die im Kopf der gedruckten Abrechnung stehen.
  ([#55](https://github.com/speedone/mietfuchs/issues/55))

- **Scheitert der Umzug, zeigt Mietfuchs Ihre Daten nicht an und sagt Ihnen, warum.** Verloren ist
  dabei nichts: Ihr Bestand steht unverändert in der Datei `db.json`, und beim nächsten Start wird
  es erneut versucht. Dass Mietfuchs in diesem Fall nichts anzeigt, ist Absicht. Es könnte
  stattdessen die noch leere Datenbank zeigen, aber dann sähen Sie ein leeres Haus, und alles,
  was Sie hineinschrieben, stünde danach als zweiter Bestand neben Ihrem eigentlichen. Eine
  ehrliche Meldung ist besser als eine Oberfläche, die so tut, als hätten Sie noch nichts
  erfasst. ([#55](https://github.com/speedone/mietfuchs/issues/55))

- **Eine Vorauszahlung aus sehr alten Beständen zählt beim Umzug auch im Mietkonto mit.** Wer
  Mietfuchs schon vor der Vorauszahlungs-Staffel benutzt hat, kann ein Mietverhältnis haben, bei
  dem die Vorauszahlung noch als fester Monatsbetrag gespeichert ist. Die Abrechnung hat diesen
  Betrag immer gelesen, das Mietkonto nicht; dort war das monatliche Soll um die Vorauszahlung zu
  niedrig. Beim Umzug wird daraus ein gewöhnlicher Staffeleintrag, und damit rechnen Abrechnung,
  Mietkonto und Steuerübersicht ab jetzt mit demselben Betrag. Für Sie heißt das: Das Soll steigt
  um die Vorauszahlung, dieselbe Zahlung deckt also weniger Monate, und ein Monat kann von
  „bezahlt“ auf „teilweise“ wechseln. Gefordert wird damit, was die Abrechnung ohnehin ansetzt.
  Betrifft es Sie, steht es nach dem Umzug in der Oberfläche und im Protokoll.
  ([#55](https://github.com/speedone/mietfuchs/issues/55),
  [#70](https://github.com/speedone/mietfuchs/issues/70))

- **Wer Mietfuchs aus dem Quellcode startet, braucht jetzt mindestens Node 24.15.** Zwei Gründe
  kommen dort zusammen. Der Server ist von JavaScript auf TypeScript umgestellt und wird
  weiterhin nicht gebaut: Node führt die Dateien unmittelbar aus und streift die Typen dabei ab,
  und das gilt erst ab 24.12 als stabil. Dazu kommt die Datenbank, die gerade entsteht: Sie
  nutzt das eingebaute `node:sqlite`, und bis Node 24.14 meldet das bei jedem Start eine
  Warnung, dass es sich um eine experimentelle Funktion handelt. Ab 24.15 ist sie weg. Statt sie
  zu unterdrücken, was auch nützliche Warnungen verschluckt hätte, liegt die Untergrenze jetzt
  dort. Für alle anderen ändert sich nichts: Die Programmdatei, die Linux-Pakete und das
  Docker-Image bringen ihre Laufzeit selbst mit, und an der Bedienung, an den Daten und an den
  Einstellungen ist nichts anders.
  ([#48](https://github.com/speedone/mietfuchs/issues/48),
  [#55](https://github.com/speedone/mietfuchs/issues/55))

### Behoben

- **Ein Zählerwechsel ohne Endstand des alten Geräts ergibt keinen negativen Verbrauch mehr.**
  Wird ein Zähler als gewechselt gekennzeichnet, gehört der letzte Stand des alten Geräts dazu.
  Fehlte er, las Mietfuchs ihn als Null, und aus einem Zählerstand von 980 wurde ein Verbrauch
  von minus 980; im Jahr gemessen minus 910. Das blieb nicht bei der Anzeige: Bei einer Rechnung
  nach Verbrauch geht eine solche Zahl in die Verteilung ein und verschiebt die Anteile aller
  Mieter. Über die Eingabemaske ist das nicht möglich, dort wird der Endstand verlangt; über
  eine von Hand bearbeitete Datei oder ein Backup aus fremder Quelle schon. Jetzt steht eine
  Meldung auf der Zähler-Seite, und der Verbrauch des alten Geräts bis zum Wechsel wird weder
  verteilt noch erfunden. Wie bei zwei Ablesungen am selben Tag gilt auch hier: Die Lücke zahlt
  ein anderer Mieter und nicht der Vermieter. Nachgemessen an zwei Wohnungen mit 2.000 € Wasser
  sinkt der Anteil des einen von 802,40 € auf 540,15 €, während der andere 1.459,85 € statt
  1.197,60 € zahlt. Ein ausdrücklich eingetragener Endstand von 0 bleibt dabei eine
  Angabe und keine Lücke. ([#83](https://github.com/speedone/mietfuchs/issues/83))

- **Eine getrennt abgerechnete Wohnung gilt in der Steuerübersicht nicht mehr als Eigennutzung.**
  Seit einiger Zeit gibt es drei Zustände: vermietet, selbstgenutzt und außerhalb der
  Abrechnungseinheit. Die Steuerübersicht kannte nur zwei und behandelte alles, was nicht
  vermietet ist, als selbstgenutzt. Wer etwa eine Gewerbeeinheit getrennt abrechnet, bekam
  deshalb die Aufforderung, den privaten Anteil herauszurechnen, obwohl er gar nichts selbst
  nutzt. Der Flächenanteil misst jetzt außerdem das **Selbstgenutzte** statt des Vermieteten, denn
  nur das ist eindeutig: Ob eine Wohnung außerhalb der Abrechnungseinheit vermietet ist, weiß
  Mietfuchs nicht, und steuerlich ist ohnehin der private Anteil die Frage. Genannt werden dabei
  die Quadratmeter, denn genau die fragt die Anlage V im Kopf ab. Gibt es Wohnungen,
  die Mietfuchs nicht einordnen kann, steht das jetzt als eigener Hinweis dabei, statt sie
  stillschweigend als selbstgenutzt zu zählen. Dass der Flächenanteil über das ganze Gebäude
  rechnet und die Abrechnung nur über die Wohnungen der Abrechnungseinheit, erklärt die Seite
  jetzt ebenfalls: Beide Zahlen sind richtig, sie beantworten verschiedene Fragen.
  ([#68](https://github.com/speedone/mietfuchs/issues/68))

- **Zwei Ablesungen am selben Tag verlieren ihren Verbrauch nicht mehr stillschweigend.** Liegen
  zwei Stände desselben Zählers auf demselben Tag, lässt sich die Differenz dazwischen nicht
  tagesanteilig verteilen, denn es ist kein Tag vergangen. Sie fiel deshalb ersatzlos heraus, und
  bei einer Rechnung nach Verbrauch **zahlt das ein anderer Mieter**. Nachgemessen an zwei
  Wohnungen mit je 100 m³ und 2.000 € Wasser: Fehlen bei einer davon 10 m³, sinkt ihr Anteil auf
  947,37 €, und der der anderen steigt auf 1.052,63 €. Dem Vermieter entgeht dabei nichts, und
  genau das macht es schlimm: Ein Mieter bekommt eine Abrechnung mit zu viel darauf, und
  niemandem fällt es auf. Am ehesten passiert das beim Zählerwechsel, wenn der Endstand des alten
  Geräts und der erste Stand des neuen auf denselben Tag fallen, und beim Nacherfassen einer
  falschen Ablesung. Jetzt steht auf der Zähler-Seite eine Meldung mit dem Tag und der Menge, die
  herausfällt, und das Cockpit schaltet die Ampel „Zählerstände" auf Rot. Verteilt wird sie bewusst nicht: Zwei Ablesungen am
  selben Tag sind fast immer eine Korrektur, und dann wäre die Differenz ein Tippfehler und kein
  Wasser; beim Zählerwechsel wäre sie Verbrauch über null Tage. Welche der beiden Ablesungen
  stimmt, wissen nur Sie. ([#69](https://github.com/speedone/mietfuchs/issues/69))

- **Eine Miete, die um den Jahreswechsel eingeht, fällt nicht mehr aus der Steuerübersicht
  heraus.** Betroffen waren zwei alltägliche Fälle. Endet ein Mietverhältnis am 31. Dezember und
  geht die Dezembermiete erst im Januar ein, kannte die Steuerübersicht dieses Geld in **keinem**
  der beiden Jahre. Dasselbe umgekehrt, wenn ein Dauerauftrag die Januarmiete schon Ende Dezember
  bucht und das Mietverhältnis erst im Januar beginnt. Der Grund war, dass die Einnahmen aus dem
  Mietkonto kamen und das nur Mietverhältnisse führt, die im Jahr laufen. Jetzt zählt die
  Steuerübersicht jede Zahlung mit Datum im Jahr, wie es das Zuflussprinzip verlangt. Das Mietkonto
  bleibt, wie es war: Dort geht es darum, bis zu welchem Monat ein laufendes Mietverhältnis
  gedeckt ist. ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Die Steuerübersicht sagt es, wenn für einen Teil der Mietverhältnisse keine Zahlung erfasst
  ist.** Bisher gab es einen Hinweis nur, wenn im ganzen Jahr gar nichts erfasst war. Sind die
  Eingänge für einen Mieter gepflegt und für einen zweiten nicht, sieht die Summe vollständig aus,
  ist aber zu niedrig, und diese Zahl geht in die Anlage V. Jetzt steht dabei, für wie viele von
  wie vielen Mietverhältnissen etwas fehlt. Die Zeile „davon tatsächlich eingegangen" heißt
  außerdem nicht mehr „davon": Eine Zahlung kann zu einem Mietverhältnis gehören, das im Jahr gar
  keine Zeile im Mietkonto hat, und ist dann kein Teil des Solls.
  ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Die Steuerübersicht rechnet jetzt von sich aus mit dem, was tatsächlich eingegangen ist.**
  Bisher war das vereinbarte Soll voreingestellt, weil es auch ohne erfasste Zahlungen eine Zahl
  liefert. Für die Anlage V ist das aber die falsche Grundlage: Steuerlich zählt, was Ihnen im
  Jahr zugeflossen ist, und eine vereinbarte, nicht gezahlte Miete ist keine Einnahme. Das Soll
  bleibt umschaltbar, denn zum Abgleich ist es nützlich, und wer es ansetzt, sieht jetzt einen
  Hinweis darauf, auch auf dem Ausdruck. Sind für ein Jahr noch keine Zahlungen erfasst, stehen
  dort 0 € und ein Satz, der zum Mietkonto führt, statt einer Summe, die stimmig aussieht und
  nicht in die Steuererklärung gehört.
  ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Abrechnung und Steuerübersicht erklären jetzt, warum sie bei den Vorauszahlungen verschiedene
  Zahlen nennen.** Die Abrechnung setzt die tatsächlich geleisteten Vorauszahlungen an, denn sie
  muss es, und sie verteilt nur über Wohnungen, die zur Abrechnungseinheit gehören. Die
  Steuerübersicht führt daneben das vereinbarte Soll über alle Mietverhältnisse. Beide Zahlen sind
  richtig, sie beantworten verschiedene Fragen, aber sie standen unkommentiert nebeneinander, und
  wer sie verglich, musste eine davon für falsch halten. Jetzt steht die Zahl der Abrechnung mit
  einem Satz dabei, sobald sich die beiden unterscheiden. Ist die Abrechnung des Jahres
  abgeschlossen, gilt die Zahl, die auf dem zugestellten Papier steht. Ebenso erklärt das Mietkonto
  einen offenen Dezember: Eine Miete zählt zu dem Jahr, in dem sie eingegangen ist, und geht die
  Dezembermiete erst im Januar ein, erscheint sie im Mietkonto des Folgejahres.
  ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Am Jahreswechsel weist die Steuerübersicht auf die Zehn-Tage-Regel hin.** Regelmäßig
  wiederkehrende Einnahmen wie die Miete, die kurz vor oder nach dem Jahreswechsel fließen,
  gehören unter Umständen in das andere Jahr (§ 11 Abs. 1 Satz 2 EStG). Ob das greift, hängt
  auch davon ab, wann die Miete nach dem Mietvertrag fällig war. Mietfuchs entscheidet das nicht
  selbst, sondern sagt es dazu, wie schon bei der Aufteilung gemischt genutzter Gebäude.
  ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Das Mietkonto sortiert unabhängig davon, wie der Rechner eingestellt ist.** Bisher hing die
  Reihenfolge der Wohnungen an der Spracheinstellung der Laufzeit, dieselben Daten konnten also
  auf zwei Rechnern verschieden dastehen. Jetzt gilt fest deutsche Sortierung, „Älter" steht
  also weiterhin vor „Zaun". An einer Zahl ändert das nichts.
  ([#70](https://github.com/speedone/mietfuchs/issues/70))

- **Das Wiederherstellen aus einem Backup lässt niemanden mehr mit einem Fehler stehen.** Zwei
  Dinge gingen dabei schief, und beide trafen ausgerechnet die Lage, in der man ein Backup
  überhaupt braucht. Zum einen wurde bisher nur geprüft, ob sich die Datei im Archiv überhaupt
  lesen lässt. Enthielt sie etwas anderes als einen Mietfuchs-Datenbestand, weil sie unterwegs
  beschädigt wurde oder aus einem fremden Programm stammte, wurde sie trotzdem übernommen;
  danach beantwortete Mietfuchs keine einzige Anfrage mehr, und helfen konnte nur noch, die
  Datei von Hand zurückzukopieren. Jetzt wird das Archiv vorher geprüft: Passt etwas nicht,
  bleibt alles, wie es war, und die Meldung nennt jede Beanstandung mit der Stelle und dem
  Grund, etwa dass bei der zweiten Wohnung eine negative Wohnfläche steht. Bestände, die zwar
  ungewöhnlich, aber in Ordnung sind, gehen weiterhin durch, damit niemand vor seinem eigenen
  Backup steht: eine Rechnung, deren Zuordnung auf eine gelöschte Wohnung zeigt, zwei Einträge
  einer Staffel zum selben Stichtag oder eine Datei aus einer älteren Version. Zum anderen
  scheiterte das Wiederherstellen auf einem frischen Rechner mit einer technischen
  Fehlermeldung, weil Mietfuchs den bisherigen Stand beiseitelegen wollte und es dort noch gar
  keinen gab. Genau das ist aber der häufigste Fall, nämlich der Umzug auf einen neuen Rechner
  und der Neuanfang nach einem Schaden. Jetzt gelingt es auch dort, und die Sicherheitskopie
  `db.json.vor-restore` entsteht nur, wenn es wirklich etwas zu sichern gab.
  ([#59](https://github.com/speedone/mietfuchs/issues/59))

- **Ein Beleg, bei dem die KI einen Betrag nicht lesen konnte, ließ sich gar nicht mehr
  übernehmen.** Statt der erkannten Positionen stand dann „Fehler“ in der Warteschlange, und
  der ganze Beleg war verloren, obwohl Beschreibungen, Kostenarten und die übrigen Beträge
  brauchbar waren. Jetzt steht die Position ganz normal da, nur mit leerem Betragsfeld zum
  Ausfüllen; in der Schnellerfassung zeigt die Ampel sie rot mit dem Hinweis „Betrag fehlt oder
  ist 0“. Auf der Kostenseite ist eine solche Position nicht mehr vorgehakt, damit sie nicht
  angehakt dasteht und beim Übernehmen dann stillschweigend übersprungen wird; wer den Betrag
  einträgt, setzt den Haken selbst. Ebenso wird ein Betrag jetzt auch dann übernommen, wenn das
  Modell ihn als Text geschrieben hat („12,50“ statt 12.5) oder die Währung dazugeschrieben hat
  („12,50 €“ wie „EUR 12,50“); beim Zählerstand gilt dasselbe für „1234 m³“ und „4711 kWh“.
  Betroffen waren vor allem kleine Modelle auf dem eigenen Rechner, die sich nicht streng an die
  Vorgabe halten. ([#63](https://github.com/speedone/mietfuchs/issues/63))
- **Fehlte auf einer Nettorechnung der Betrag einer Position, erfand Mietfuchs Zahlen, die
  stimmig aussahen.** Weist eine Rechnung ihre Positionen ohne Umsatzsteuer aus und nennt sie erst
  in der Summe, rechnet Mietfuchs die Positionen auf den Rechnungsbetrag hoch. Fehlte dabei eine
  Position, wurde der ganze Rechnungsbetrag auf die übrigen verteilt: Die Summe passte zum Beleg,
  jede einzelne Position war aber zu hoch, in den nachgerechneten Beispielen um 20, 23 und 59
  Prozent, und eine Position ohne Betrag bekam sogar einen. Beim Prüfen fiel nichts davon auf.
  Jetzt rechnet Mietfuchs nur noch hoch, wenn jeder Betrag gelesen wurde und der Abstand zwischen
  Positionssumme und Rechnungsbetrag zu einer Umsatzsteuer passt, also höchstens dem Regelsatz
  von 19 Prozent entspricht. Fehlt eine Position, ist der Abstand größer, als eine Steuer ihn
  machen kann, und die Beträge bleiben so stehen, wie sie auf der Rechnung stehen. Das gilt auch
  dann, wenn die KI einen nicht gelesenen Betrag als 0 geliefert oder die Position ganz
  weggelassen hat. Eine Position, die laut Rechnung tatsächlich nichts kostet, verhindert das
  Hochrechnen dagegen nicht. ([#63](https://github.com/speedone/mietfuchs/issues/63))
- **Aus demselben Grund wurde der Arbeitskostenanteil nach §35a zu hoch vorgeschlagen.** Steht
  er nur als ein Betrag unter der Rechnung, verteilt Mietfuchs ihn auf die Positionen. Fehlte
  eine, bekamen die übrigen deren Anteil mit dazu, und weil eine Position ohne Betrag nicht
  übernommen wird, stand am Ende zu viel §35a in der Steuerübersicht: aus einer Rechnung über
  900 € mit 500 € Arbeitskosten wurden 500 € auf 600 € gebuchte Kosten, während 333 € richtig
  gewesen wären. Verteilt wird jetzt nur, wenn jeder Betrag gelesen wurde und derselbe Abstand
  erklärbar ist. Eine Abschlagszahlung und eine Nettorechnung, bei der die KI das Kennzeichen
  nicht gesetzt hat, bleiben dabei ausdrücklich in Ordnung: Auch ein ausbleibender
  Arbeitskostenanteil kostet bares Geld.
  ([#63](https://github.com/speedone/mietfuchs/issues/63))
- **Ein API-Schlüssel konnte im Klartext in einer Fehlermeldung auf dem Bildschirm stehen.**
  Antwortete ein KI-Dienst mit etwas, das Mietfuchs nicht als Auswertung lesen konnte, zeigte
  die Meldung die Antwort im Wortlaut. Gab der Dienst dabei die eigene Anfrage zurück, wie es
  manche bei einem Fehler tun, stand der Schlüssel darin. Jetzt ersetzt Mietfuchs ihn in jeder
  Meldung durch Sternchen, so wie es die übrigen Meldungen schon taten. Betroffen war nur, wer
  einen KI-Dienst mit Schlüssel eingetragen hat, also OpenAI, Mistral, IONOS oder Ollama Cloud;
  ein Ollama auf dem eigenen Rechner oder im Heimnetz braucht keinen Schlüssel und war deshalb
  nie betroffen. Zu tun ist nichts, solange die Meldung nur auf dem eigenen Bildschirm stand.
  Wer eine solche Meldung weitergegeben hat, etwa als Bildschirmfoto in einem Fehlerbericht,
  in einem Forum oder in einer E-Mail, sollte den Schlüssel beim Anbieter widerrufen, dort
  einen neuen erzeugen und ihn in den Einstellungen eintragen.
- **Eine unbrauchbare Datei `secrets.json` legt Mietfuchs nicht mehr lahm.** Enthielt die Datei
  mit den API-Schlüsseln statt der Schlüssel nur das Wort `null`, antwortete der Server mit
  einem Fehler, und die Oberfläche blieb leer: keine Wohnungen, keine Einstellungen, kein
  Zugang zu den eigenen Daten. Jetzt gilt ein unbrauchbarer Inhalt als „kein Schlüssel
  gespeichert“, und der Schlüssel lässt sich in den Einstellungen einfach neu eintragen. Die
  Datei liegt im Datenordner neben der `db.json`; diesen Inhalt bekam sie nur, wenn sie von
  Hand bearbeitet wurde oder ein Wiederherstellen sie beschädigt hat.
- **Ein falsch gesetztes `NKA_PORT` bricht den Start jetzt mit einer klaren Meldung ab.** Ein
  Wert, der keine Portnummer ist, galt bisher als Pfad eines Unix-Sockets: Mietfuchs meldete
  „läuft auf http://127.0.0.1:undefined“ und war über keine Adresse erreichbar.
- **Das Versanddatum einer abgeschlossenen Abrechnung wird geprüft, bevor es gespeichert
  wird.** An diesem Datum hängt die Frist nach §556 BGB, und Mietfuchs zeigt im Cockpit und auf
  der Abrechnung an, ob sie gewahrt ist. Über die Schnittstelle ließ sich dort bisher jede
  beliebige Angabe hinterlegen, auch eine, die gar kein Datum ist; die Frist wurde dann gegen
  Unsinn gerechnet. Jetzt nimmt Mietfuchs nur ein Datum an und weist alles andere ab. Über die
  Oberfläche war das nie möglich, dort kommt das Datum aus einem Datumsfeld.
- **Fremde Programme hinterlassen keine unsinnigen Felder mehr in den Daten.** Wer Mietfuchs
  nicht über die Oberfläche, sondern über seine Schnittstelle anspricht, etwa mit einem eigenen
  Skript, konnte beim Anlegen und Ändern von Wohnungen, Mietverhältnissen, Kosten, Zählern,
  Ablesungen, Zahlungen und Einstellungen Felder mit den Namen „0“, „1“ … erzeugen, die
  dauerhaft in der `db.json` stehen blieben. Solche Angaben verwirft Mietfuchs jetzt. Über die
  Oberfläche war das nie möglich, wer Mietfuchs nur dort bedient, war also nie betroffen.
- **Auch erfundene Einstellungen werden nicht mehr gespeichert.** Dasselbe galt für jeden
  beliebigen Namen: Wer über die Schnittstelle eine Einstellung namens `lieblingsfarbe` schickte,
  bekam sie dauerhaft gespeichert. Seit die Einstellungen in der Datenbank in benannten Spalten
  stehen, gibt es für ein unbekanntes Feld keinen Ort mehr, an dem es landen könnte.
  ([#60](https://github.com/speedone/mietfuchs/issues/60))

## [0.7.1] – 2026-09-20

### Geändert

- **Der Startmenü-Eintrag unter Linux startet ohne Konsolenfenster.** Mit Fenster startete auf
  Systemen ohne Terminalprogramm gar nichts, und zwar ohne sichtbare Meldung. Beendet wird
  Mietfuchs jetzt über den Knopf „Mietfuchs beenden“ unten in der Seitenleiste, den es nur bei
  der Programmdatei gibt. Ein zweiter Klick im Startmenü holt die laufende Oberfläche nach
  vorn, statt scheinbar nichts zu tun, und misslingt der Start, meldet sich Mietfuchs unter
  Linux zusätzlich über eine Systemmeldung.
  ([#45](https://github.com/speedone/mietfuchs/issues/45))

## [0.7.0] – 2026-09-20

### Geändert

- **Gescannte Belege werden schneller ausgewertet.** Die Seiten gehen jetzt mit 1200 statt 1684
  Bildpunkten an der langen Kante an das Modell. Der KI-Prüflauf hat vier Größen an denselben
  Belegen verglichen: Bis 1200 bleibt die Trefferquote gleich, darunter bricht sie ein, und
  mehr bringt nichts. Das spart rund 40 Prozent der Eingabe-Token und damit auf einem Rechner
  ohne Grafikkarte merklich Zeit. Wer ein Modell mit anderem Bedarf nutzt, ändert die Größe
  unter „Erweitert“ oder mit `NKA_AI_IMAGE_EDGE`; daneben steht, welchem dpi-Wert sie bei A4
  entspricht. ([#35](https://github.com/speedone/mietfuchs/issues/35))

### Hinzugefügt

- **Modelle lassen sich aus Mietfuchs laden.** In den Einstellungen steht neben einem fehlenden
  Modell ein Knopf „Modell laden“: Mietfuchs holt es über Ollama und zeigt den Fortschritt.
  Abbrechen ist möglich, ein späterer Versuch setzt dort an, wo der letzte aufgehört hat. Vorher
  fragt Mietfuchs nach, denn Modelle sind mehrere Gigabyte groß. Der Befehl fürs Terminal steht
  weiterhin daneben. ([#33](https://github.com/speedone/mietfuchs/issues/33))
- **Installationspakete für Linux.** Neben dem Archiv gibt es Mietfuchs jetzt als `.deb`
  (Debian, Ubuntu, Mint), `.rpm` (Fedora, openSUSE, RHEL und Verwandte) und als Paket für Arch
  Linux, je für x64 und ARM64. Installiert wird mit dem gewohnten Befehl der Distribution;
  danach steht Mietfuchs mit Symbol im Startmenü. Die Daten liegen dann in
  `~/.local/share/mietfuchs`, weil ein Programm in `/usr/bin` nicht neben sich schreiben darf.
  Wer das Archiv nutzt, behält seinen Ordner `data/` neben der Programmdatei. Der Update-Hinweis
  erklärt in einer Paketinstallation den Weg über die Paketverwaltung.
  ([#25](https://github.com/speedone/mietfuchs/issues/25))
- **Beim Start steht im Programmfenster, wo die Daten liegen.** Wer sie sichern oder umziehen
  will, muss den Ordner nicht mehr suchen.
  ([#25](https://github.com/speedone/mietfuchs/issues/25))
- **Empfehlungen, welches Modell taugt.** Die Einstellungen zeigen einige Modelle mit Größe,
  Bildverständnis und den Messwerten des KI-Prüflaufs. Mit eingeschalteter Update-Prüfung holt
  Mietfuchs höchstens einmal am Tag die aktuelle Liste aus dem Repo, sonst gilt die
  mitgelieferte. Empfehlungen belegen nur vor, jedes andere Modell lässt sich weiterhin
  eintragen. ([#33](https://github.com/speedone/mietfuchs/issues/33))

### Behoben

- **Rechnungen mit Nettopositionen werden richtig übernommen.** Weisen Handwerker oder
  Schornsteinfeger die Positionen ohne Umsatzsteuer aus und nennen sie erst in der Summe,
  rechnet Mietfuchs die Positionen jetzt selbst auf den Rechnungsbetrag hoch, statt die
  Nettobeträge zu übernehmen. Ein Hinweis nennt das, damit man es prüfen kann.
  ([#34](https://github.com/speedone/mietfuchs/issues/34))
- **Der Arbeitskostenanteil nach §35a geht nicht mehr verloren**, wenn die Rechnung ihn nur als
  einen Betrag nennt („Im Rechnungsbetrag sind Arbeitskosten von 90,56 € enthalten“). Mietfuchs
  verteilt ihn nach Beträgen auf die Positionen und weist darauf hin.
  ([#34](https://github.com/speedone/mietfuchs/issues/34))

## [0.6.0] – 2026-09-19

### Hinzugefügt

- **KI-Dienste neben Ollama.** In den Einstellungen lässt sich statt Ollama auf dem eigenen
  Rechner auch ein Dienst im Internet einstellen: OpenAI, IONOS AI Model Hub, Mistral, Ollama
  Cloud, LM Studio oder jeder andere OpenAI-kompatible Dienst. Vorlagen belegen die Adresse
  vor, ändern lässt sich alles. Ein Beleg dauert dort Sekunden statt Minuten und kostet
  Bruchteile eines Cents. ([#18](https://github.com/speedone/mietfuchs/issues/18))
- **Belege gehen erst nach einer Bestätigung aus dem Haus.** Zeigt die Adresse ins Internet,
  oder reicht Ollama das Modell an einen Cloud-Dienst weiter, fragt Mietfuchs einmal nach,
  mit Link zu den Bedingungen des Anbieters. Die Bestätigung gilt für genau diese Adresse und
  lässt sich widerrufen. Kosten und Schnellerfassung zeigen, wohin die Belege gehen.
  ([#18](https://github.com/speedone/mietfuchs/issues/18))
- **API-Schlüssel liegen getrennt von der Datenbank** in `data/secrets.json`, unter Linux und
  macOS nur für den eigenen Benutzer lesbar. Sie sind nicht im Backup und gehen nie an den
  Browser zurück. Im Container legen `NKA_AI_API_KEY` oder `NKA_AI_API_KEY_FILE` (Docker-Secret)
  den Schlüssel fest. ([#18](https://github.com/speedone/mietfuchs/issues/18))
- **Erweiterte Einstellungen für die KI:** ein eigener Anbieter für Fotos und Scans, Zeitlimit,
  Kontextgröße, Länge der Antwort, Stufe der strukturierten Ausgabe, Denkaufwand und
  zusätzliche Hinweise an das Modell. Dazu die Variablen `NKA_AI_PROVIDER`, `NKA_AI_URL`,
  `NKA_AI_MODEL` und `NKA_AI_MAX_TOKENS`. ([#18](https://github.com/speedone/mietfuchs/issues/18))
- **Programmdateien für Linux und Windows auf ARM**, etwa für einen Raspberry Pi 4 oder 5 mit
  64-Bit-System oder Windows-Laptops mit Snapdragon-Prozessor. Der Update-Hinweis kennt die
  neuen Dateien. ([#22](https://github.com/speedone/mietfuchs/issues/22))
- **Jede Programmdatei wird vor dem Release auf ihrem System gestartet und geprüft**, auf
  Windows, macOS und Linux jeweils mit Intel/AMD und ARM. Die Linux-Dateien laufen dabei
  zusätzlich auf 15 Distributionen, das Docker-Image auf beiden Plattformen. Ins Release
  kommt nur, was alle Prüfungen besteht. ([#22](https://github.com/speedone/mietfuchs/issues/22))
- **Ollama lässt sich leichter einrichten.** Die Einstellungen zeigen die installierten Modelle
  zur Auswahl, mit Größe und ob ein Modell Bilder versteht. Fehlt das gewählte Modell, steht der
  Befehl zum Laden mit Kopier-Knopf daneben. Antwortet Ollama unter einer anderen üblichen
  Adresse, etwa vom Docker-Container aus, schlägt Mietfuchs sie zur Übernahme vor.
  ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Ollama im Docker-Container:** `docker compose --profile ki up -d` startet Ollama mit und
  lädt das Modell einmalig. ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Umgebungsvariablen für die KI-Auswertung:** `NKA_OLLAMA_URL` und `NKA_OLLAMA_MODEL` legen
  Adresse und Modell fest, die Einstellungen zeigen sie dann gesperrt. `NKA_OLLAMA_NUM_CTX`
  ändert die Kontextgröße, `NKA_AI_TIMEOUT` das Zeitlimit.
  ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Fortschritt und Abbrechen bei der KI-Auswertung.** Kosten und Schnellerfassung zeigen, was
  das Modell gerade tut und wie lange es schon läuft. „Abbrechen“ und das Verlassen der Seite
  stoppen auch das Modell. ([#17](https://github.com/speedone/mietfuchs/issues/17))

### Behoben

- **Lange KI-Auswertungen brechen nicht mehr nach fünf Minuten ab.** Auf einem Rechner ohne
  Grafikkarte kann ein gescannter Beleg länger dauern. Dann endete die Auswertung nach fünf
  Minuten mit „Ollama nicht erreichbar“, in Firefox auch schon im Browser. Jetzt gilt nur das
  eigene Zeitlimit von 20 Minuten. ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Ollama las lange Belege nur teilweise.** Ohne Angabe nimmt Ollama auf den meisten Rechnern
  4.096 Token Kontext und kürzt längere Anfragen, ohne es zu melden. Mietfuchs setzt jetzt
  16.384. Neuere Modelle denken außerdem nicht mehr erst minutenlang nach, bevor sie antworten.
  ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Verständliche Meldungen bei der KI-Auswertung**, etwa wenn Ollama nicht läuft, das Modell
  fehlt oder die Antwort am Kontextende abgeschnitten wurde. Ein Modell ohne Bildverständnis
  bekommt keine Fotos und Scans mehr, statt sich eine Rechnung auszudenken.
  ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Das voreingestellte KI-Modell gab es nicht.** Mietfuchs schlug `qwen3.6-35b` vor, das es in
  der Ollama-Bibliothek nie gab. Neu voreingestellt ist `qwen3.5:4b`, ausgewählt mit einem
  Prüflauf an Beispielbelegen auf einem Rechner ohne Grafikkarte. Wer den alten Namen noch
  eingestellt hat, wird automatisch umgestellt.
  ([#17](https://github.com/speedone/mietfuchs/issues/17))
- **Die macOS-Programmdateien tragen eine gültige Signatur.** Die Datei für Intel-Macs war
  ungültig signiert. macOS 26 startet sie trotzdem, neuere Versionen beenden solche Programme
  aber sofort. Die macOS-Dateien werden jetzt auf einem Mac neu signiert und geprüft.
  ([#22](https://github.com/speedone/mietfuchs/issues/22))
- **Gescannte PDFs werden auch in der Programmdatei ausgewertet.** Bei PDFs ohne Textebene
  brach die KI-Auswertung in der Programmdatei mit „DOMMatrix is not defined“ ab. Im
  Docker-Image und beim Start aus dem Quellcode lief sie. Jetzt liest der Browser das PDF vor
  dem Hochladen: Er schickt die Textebene mit und bei Scans die ersten vier Seiten als Bilder.
  Das verhält sich in allen Betriebsarten gleich.
  ([#21](https://github.com/speedone/mietfuchs/issues/21))
- **Umlaute in Dateinamen bleiben erhalten.** Aus „Gebührenbescheid.pdf“ wurde beim Hochladen
  „Geb__hrenbescheid.pdf“. Bereits hochgeladene Belege behalten ihren Namen.
- **Fehler beim Hochladen erscheinen als verständliche Meldung**, etwa bei einer Datei über
  25 MB, statt als technische Fehlerseite. Passwortgeschützte oder beschädigte PDFs werden
  ebenfalls klar benannt.
- **Belegkopien im Druck und die Auswertung von PDFs laufen auch in etwas älteren Browsern.**
  pdf.js wird jetzt in der Fassung für ältere Browser geladen (laut pdf.js ab Chrome 125,
  Safari 18 und Firefox ESR). Die bisherige Fassung setzte die allerneuesten Browser voraus.

### Sicherheit

- **Der Server enthält kein pdf.js mehr.** `npm audit` meldete für die dort genutzte Version
  eine Lücke, über die ein präpariertes PDF Code ausführen kann. Sie setzt Formular-Skripte
  voraus, die Mietfuchs nicht einschaltet, betroffen war Mietfuchs also nicht. Mit dem Wegfall
  ist die Meldung trotzdem erledigt.
- **Ein Backup wird vollständig geprüft, bevor die Wiederherstellung etwas ersetzt.** Ein
  präpariertes Archiv konnte bisher die Daten ersetzen und danach abbrechen, sodass ein halb
  wiederhergestellter Stand übrig blieb. Jetzt werden verdächtige Einträge abgelehnt, und
  ausgepackt darf ein Backup höchstens 1 GB groß werden.
  ([#23](https://github.com/speedone/mietfuchs/issues/23))
- **Alle Abhängigkeiten sind auf dem neuesten Stand**, darunter Express 5, Vite 8 und
  TypeScript 7. Damit sind die von `npm audit` gemeldeten Lücken geschlossen, etwa in `multer`
  (Überlastung durch präparierte Uploads) und `adm-zip` (übermäßiger Speicherverbrauch beim
  Wiederherstellen). Dependabot hält sie künftig aktuell.
  ([#23](https://github.com/speedone/mietfuchs/issues/23))

## [0.5.0] – 2026-09-19

### Hinzugefügt

- **Hinweis auf neue Versionen.** Beim ersten Start fragt Mietfuchs einmal, ob es bei neuen
  Versionen Bescheid geben soll. Nur mit Zustimmung sieht es beim Öffnen bei GitHub nach.
  GitHub sieht dabei nur die IP-Adresse und die installierte Versionsnummer. Gibt es eine neue
  Version, erscheint oben in der Seitenleiste ein Hinweis. Er führt zu einer Anleitung in den
  Einstellungen: bei der Programmdatei mit dem Download der passenden Datei und den Schritten
  für das eigene System, bei Docker und bei einer Installation aus dem Quellcode mit den
  nötigen Befehlen. „Später“ blendet den Hinweis bis zur nächsten Version aus. In den
  Einstellungen lässt sich die Prüfung jederzeit ein- und ausschalten oder von Hand anstoßen.
  Ein automatisches Update gibt es bewusst nicht.
  ([#14](https://github.com/speedone/mietfuchs/issues/14))

### Geändert

- **Docker-Image läuft mit Node 24.** Das ist die aktuelle LTS-Version von Node mit
  Sicherheitsupdates bis April 2028. Bisher lief das Image mit Node 22.
  ([#15](https://github.com/speedone/mietfuchs/issues/15))

### Behoben

- **Backup-Knöpfe in den Einstellungen sehen wie Knöpfe aus.** „Backup herunterladen“ erschien
  als einfacher Link und „Backup wiederherstellen“ wie normaler Text, obwohl beide anklickbar
  sind.
- **Die Zustandsprüfung `/healthz` nennt in der Programmdatei die richtige Version** statt
  „unbekannt“.

### Hinweise zur Aktualisierung

- Wer Mietfuchs aus dem Quellcode mit `npm start` betreibt, braucht jetzt mindestens
  Node 22.12. Node 20 bekommt seit April 2026 keine Sicherheitsupdates mehr und wird nicht mehr
  getestet. Programmdateien und Docker-Image bringen ihre Laufzeit selbst mit, dort ist nichts
  zu tun.

## [0.4.0] – 2026-09-19

### Hinzugefügt

- **Zustandsprüfung unter `/healthz`** für den Betrieb im Container. Die Adresse meldet
  „ok“, wenn die Daten lesbar sind und der Datenordner beschreibbar ist. Sonst antwortet
  sie mit HTTP 503, etwa bei einer beschädigten `db.json` oder einem schreibgeschützt
  eingehängten Datenordner. Das Docker-Image nutzt sie als `HEALTHCHECK`: `docker ps` zeigt
  dann *healthy* oder *unhealthy* an, auch wenn der Prozess hängt. Beitrag von
  [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#12](https://github.com/speedone/mietfuchs/pull/12).

### Behoben

- **Fehlende Verteilbasis wird gemeldet.** Fehlte bei einer Wohnung der Abrechnungseinheit die
  Wohnfläche oder bei einem Mietverhältnis die Personenzahl, verteilte der Schlüssel deren
  Anteil kommentarlos auf die übrigen Wohnungen: Die anderen Mieter zahlten mit. Fehlte die
  Angabe überall, ging der Betrag ebenso kommentarlos an den Vermieter, und dasselbe galt für
  eine Direktzuordnung auf eine Wohnung außerhalb der Abrechnungseinheit. Die Abrechnung meldet
  diese Fälle jetzt und nennt die betroffene Wohnung. Leerstand und Eigennutzung bleiben ohne
  Meldung. Außerdem bricht die Berechnung nicht mehr ab, wenn bei einer Wohnung die Angabe der
  Wohnfläche ganz fehlt. Beitrag von [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#10](https://github.com/speedone/mietfuchs/pull/10).
  ([#7](https://github.com/speedone/mietfuchs/issues/7))
- **§35a-Bescheinigung übersteigt nie den Lohnanteil der Rechnung.** Der Lohnanteil wurde je
  Abrechnungszeile einzeln gerundet. Zusammen konnten die Mieter dadurch mehr bescheinigt
  bekommen, als die Rechnung enthält, etwa 3 × 66,67 € = 200,01 € bei 200,00 € Lohnanteil.
  Jetzt bekommen die Mieter zusammen den auf ihre Kostenanteile entfallenden Lohnanteil,
  kaufmännisch gerundet und höchstens den der Rechnung. Diese Summe wird wie die Kosten
  centgenau verteilt. Tragen die Mieter die Position vollständig, stimmt die Summe genau.
  Ein negativer oder zu hoher Lohnanteil wird nicht bescheinigt, sondern gemeldet, und das
  Formular lehnt einen negativen Lohnanteil jetzt ab. Beitrag von
  [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#11](https://github.com/speedone/mietfuchs/pull/11).
  ([#7](https://github.com/speedone/mietfuchs/issues/7))

### Hinweise zur Aktualisierung

- In noch nicht abgeschlossenen Jahren kann sich der §35a-Betrag eines Mieters um 1 ct ändern.
  Die Kosten selbst und abgeschlossene Abrechnungen bleiben unverändert.

## [0.3.1] – 2026-09-19

### Behoben

- **Linux-Programmdatei startet auch ohne grafische Oberfläche.** Fehlte `xdg-open` - auf
  einem Server, in einem Container oder bei Anmeldung per SSH -, beendete sich die
  Programmdatei direkt nach dem Start, obwohl der Server schon lief. Jetzt erscheint ein
  Hinweis, die Adresse von Hand im Browser zu öffnen, und Mietfuchs läuft weiter. Beitrag von
  [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#8](https://github.com/speedone/mietfuchs/pull/8).
  ([#7](https://github.com/speedone/mietfuchs/issues/7))
- **Rundungscent hängt nicht mehr von der Reihenfolge der Daten ab.** Haben mehrere
  Mietverhältnisse exakt gleiche Anteile, etwa bei drei gleich großen Wohnungen, bleibt beim
  Verteilen ein Cent übrig. Wer ihn trägt, entschied bisher die Reihenfolge der
  Mietverhältnisse in der Datendatei. Jetzt entscheidet die interne Kennung des
  Mietverhältnisses, sodass dieselben Daten immer dieselbe Abrechnung ergeben. Beitrag von
  [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#9](https://github.com/speedone/mietfuchs/pull/9).
  ([#7](https://github.com/speedone/mietfuchs/issues/7))

### Hinweise zur Aktualisierung

- In noch nicht abgeschlossenen Jahren kann der Rundungscent bei gleichen Anteilen einem
  anderen Mieter zufallen als vorher. Abgeschlossene Abrechnungen bleiben unverändert.

## [0.3.0] – 2026-09-18

### Hinzugefügt

- **Nutzungsart je Wohnung.** Eine Wohnung ist jetzt entweder *vermietet*, *selbstgenutzt*
  oder *nicht beteiligt*. Selbstgenutzte Wohnungen zählen in die Verteilbasis von Wohnfläche,
  Wohneinheiten und Personenzahl; ihr Anteil erscheint im Vermieteranteil. Hintergrund:
  Betriebskosten aus einer Rechnung über das ganze Haus dürfen nur anteilig auf die Mieter
  umgelegt werden - der auf eine selbstgenutzte Wohnung entfallende Teil bleibt beim Vermieter,
  genauso wie der Anteil leerstehender Wohnungen. Für den Personenschlüssel lässt sich die
  Personenzahl des eigenen Haushalts hinterlegen.
  ([#3](https://github.com/speedone/mietfuchs/issues/3))
- **Umlageschlüssel „nach vereinbarten Anteilen (%)".** Feste Prozentanteile je Wohnung, wie
  sie im Mietvertrag vereinbart sein können (§556a Abs. 1 BGB). Die Anteile gelten absolut:
  Was unter 100 % fehlt, trägt der Vermieter - so lässt sich ein vereinbarter Eigenanteil
  abbilden. Bei einem Mieterwechsel wird der Anteil tagesanteilig geteilt.
  ([#5](https://github.com/speedone/mietfuchs/issues/5))
- **Eigenanteil als Betrag.** Abrechnung und Steuerübersicht weisen aus, welcher Teil des
  Vermieteranteils auf selbstgenutzte Wohnungen entfällt. Für die Anlage V ist dieser Teil
  privat veranlasst und damit nicht als Werbungskosten abziehbar; die Aufteilung nimmt die
  Übersicht weiterhin nicht automatisch vor.
- **Prüfzeile „Verteilbasis" im Cockpit.** Weist auf Wohnungen hin, die als *nicht beteiligt*
  geführt werden, obwohl sie eine Wohnfläche haben - in diesem Fall tragen die Mieter deren
  Anteil mit.
- **Fertiges Docker-Image.** Das Image wird für `linux/amd64` und `linux/arm64` nach
  `ghcr.io/speedone/mietfuchs` veröffentlicht. Damit lässt sich Mietfuchs per `docker run`
  oder mit einer eigenständigen Compose-Datei starten, ohne das Repository zu klonen.
  ([#4](https://github.com/speedone/mietfuchs/issues/4))
- **`NKA_DATA_DIR`** verlegt den Datenordner auf einen beliebigen Pfad. Gedacht für Tests
  gegen einen Wegwerf-Ordner und für Installationen, deren Daten woanders liegen sollen.

### Behoben

- **Downloads für macOS und Linux lassen sich wieder direkt starten.** Die Programmdateien
  kommen jetzt als `.zip` (macOS) bzw. `.tar.gz` (Linux) statt als rohe Datei: HTTP überträgt
  keine Dateirechte, rohe Downloads verloren deshalb das Ausführungsrecht. Die Archive
  erhalten es, ein `chmod +x` entfällt. Die README beschreibt außerdem den seit macOS 15
  gültigen Weg, eine nicht signierte Programmdatei freizugeben. Beitrag von
  [@thorstenhornung1](https://github.com/thorstenhornung1) in
  [#2](https://github.com/speedone/mietfuchs/pull/2).
  ([#1](https://github.com/speedone/mietfuchs/issues/1))
- **Zählertyp wurde falsch gespeichert.** Das Feld war mit „Kaltwasser" vorbelegt, die Auswahl
  bot aber nur Typen an, für die Wohnungszähler existieren. Ohne Kaltwasserzähler zeigte das
  Feld deshalb den ersten angebotenen Typ an, gespeichert wurde trotzdem „Kaltwasser": die
  Kostenposition fand keinen passenden Verbrauch und landete vollständig im Vermieteranteil.
  Das Feld verlangt nun eine ausdrückliche Auswahl.
  ([#6](https://github.com/speedone/mietfuchs/issues/6))
- **Verteilbasis bei nicht vermieteten Wohnungen.** Wohnungen ohne Beteiligung fielen
  vollständig aus der Basis von Wohnfläche, Wohneinheiten und Personenzahl - die Mieter trugen
  dadurch den gesamten Rechnungsbetrag. Die neue Nutzungsart *selbstgenutzt* behebt das, sobald
  sie gesetzt ist (siehe *Hinweise zur Aktualisierung*). Beim Verbrauchsschlüssel war das schon
  vorher richtig, weil ein eigener Zähler die Basis mitbildet.
  ([#3](https://github.com/speedone/mietfuchs/issues/3))
- **Direktzuordnung auf eine nicht beteiligte Wohnung ließ einen Betrag verschwinden.** Bestand
  für die Wohnung im Abrechnungsjahr noch ein Mietverhältnis, wurde deren Anteil als verteilt
  gebucht, obwohl ihn niemand erhielt: Mieteranteile plus Vermieteranteil ergaben dann weniger
  als die Gesamtkosten. Der Betrag läuft jetzt in den Vermieteranteil.
- **Robustheit der Verteilung gegenüber unplausiblen Daten.** Prozentanteile über 100 % werden
  nicht mehr verteilt (sie hätten auch den §35a-Anteil über den Rechnungsbetrag getrieben),
  eine negative Personenzahl der eigenen Wohnung kann die Verteilbasis nicht mehr verkleinern,
  und widersprüchliche Kennzeichen an einer Wohnung (vermietet *und* selbstgenutzt) gelten als
  vermietet. Verweise auf gelöschte Wohnungen - bei Direktzuordnung wie bei Prozentanteilen -
  und fehlende Angaben an der selbstgenutzten Wohnung (Fläche, Personenzahl) erzeugen jetzt
  eine Warnung in der Abrechnung, statt stillschweigend die Mieter zu belasten.
- **Steuerübersicht folgt abgeschlossenen Abrechnungen.** Der ausgewiesene Eigenanteil stammt
  bei einer eingefrorenen Abrechnung aus deren Snapshot, damit Übersicht und versendete
  Abrechnung nicht auseinanderlaufen.
- **Packaging bricht bei echten Archivfehlern ab.** Bisher wurde jeder Fehler beim Verpacken
  als „Werkzeug nicht verfügbar" abgetan; ein fehlgeschlagenes Archiv fiel erst beim
  Release-Upload auf.

### Hinweise zur Aktualisierung

- Bestehende Daten rechnen unverändert weiter: Die Nutzungsart wird **nicht** automatisch
  gesetzt, weil das die Verteilung bereits abgerechneter Jahre verändern würde. Selbstgenutzte
  Wohnungen sind in den Stammdaten einmalig auf *Eigennutzung* zu stellen; das Cockpit weist
  darauf hin. Abgeschlossene (eingefrorene) Abrechnungen bleiben in jedem Fall unberührt.
- Kostenpositionen, die vor diesem Update mit Verbrauchsumlage gespeichert wurden, können noch
  den falschen Zählertyp „Kaltwasser" tragen. Die Auswahl zeigt den gespeicherten Typ jetzt
  korrekt an - betroffene Positionen einmal öffnen, den richtigen Typ wählen und speichern.

## [0.2.1] – 2026-07-07

### Behoben

- Die gepackte Binary öffnet den Browser auf `127.0.0.1` statt `localhost` - unter Windows
  führte die Namensauflösung sonst gelegentlich auf eine IPv6-Adresse, auf der der Server
  nicht lauschte.

## [0.2.0] – 2026-07-07

### Hinzugefügt

- **Eigenständige Binaries** für Windows, macOS (Intel und Apple Silicon) und Linux, gebaut
  per Bun `--compile`. Eine Datei, kein Node nötig; die Daten liegen im Ordner `data/` neben
  der Programmdatei, der Browser öffnet sich automatisch.
- README-Anleitung zum Herunterladen und Starten der fertigen Binaries.

## [0.1.1] – 2026-07-07

### Behoben

- Fokus-Handling im Drawer stabilisiert.
- Routing des Dev-Proxys auf IPv6-Hosts korrigiert.

## [0.1.0] – 2026-06-13

Erste öffentliche Version: Erfassung von Kosten, Belegen und Zählerständen, centgenaue
Verteilung nach Wohnfläche, Personenzahl, Wohneinheiten, Verbrauch oder Direktzuordnung,
druckfertige Abrechnung je Mieter, Mietkonto, Steuerübersicht für die Anlage V, optionale
KI-Belegauswertung gegen eine lokale Ollama-Instanz, Backup und Wiederherstellung.

[Unveröffentlicht]: https://github.com/speedone/mietfuchs/compare/v0.30.0...HEAD
[0.30.0]: https://github.com/speedone/mietfuchs/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/speedone/mietfuchs/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/speedone/mietfuchs/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/speedone/mietfuchs/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/speedone/mietfuchs/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/speedone/mietfuchs/compare/v0.24.1...v0.25.0
[0.24.1]: https://github.com/speedone/mietfuchs/compare/v0.24.0...v0.24.1
[0.24.0]: https://github.com/speedone/mietfuchs/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/speedone/mietfuchs/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/speedone/mietfuchs/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/speedone/mietfuchs/compare/v0.20.1...v0.21.0
[0.20.1]: https://github.com/speedone/mietfuchs/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/speedone/mietfuchs/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/speedone/mietfuchs/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/speedone/mietfuchs/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/speedone/mietfuchs/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/speedone/mietfuchs/compare/v0.16.1...v0.17.0
[0.16.1]: https://github.com/speedone/mietfuchs/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/speedone/mietfuchs/compare/v0.15.2...v0.16.0
[0.15.2]: https://github.com/speedone/mietfuchs/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/speedone/mietfuchs/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/speedone/mietfuchs/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/speedone/mietfuchs/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/speedone/mietfuchs/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/speedone/mietfuchs/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/speedone/mietfuchs/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/speedone/mietfuchs/compare/v0.11.3...v0.12.0
[0.11.3]: https://github.com/speedone/mietfuchs/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/speedone/mietfuchs/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/speedone/mietfuchs/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/speedone/mietfuchs/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/speedone/mietfuchs/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/speedone/mietfuchs/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/speedone/mietfuchs/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/speedone/mietfuchs/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/speedone/mietfuchs/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/speedone/mietfuchs/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/speedone/mietfuchs/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/speedone/mietfuchs/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/speedone/mietfuchs/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/speedone/mietfuchs/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/speedone/mietfuchs/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/speedone/mietfuchs/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/speedone/mietfuchs/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/speedone/mietfuchs/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/speedone/mietfuchs/releases/tag/v0.1.0
