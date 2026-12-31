# Funktionsweise

Was Mietfuchs in welchem Bereich tut, Schritt für Schritt von den Stammdaten bis zur Steuer. Die
Kurzfassung steht im [README](../README.md#funktionen).

- [Die Bereiche](#die-bereiche)
- [Umlageschlüssel](#umlageschlüssel)
- [Ansichten](#ansichten)

## Die Bereiche

1. **Stammdaten** in vier Reitern (Objekt, Wohnungen, Mietverhältnisse, Heizung): Objekte (ab dem zweiten erscheint ein Umschalter), je Objekt alle
   Wohnungen (auch die selbstgenutzte; sie zählt in die Verteilbasis und ihr Anteil bleibt beim
   Vermieter) und die Mietverhältnisse. Eine Garage oder ein Stellplatz mit eigenem Vertrag bekommt 0 m² und wird an
   0 Personen vermietet. Mietet der Mieter der Wohnung den Stellplatz im selben Vertrag, steht er am Mietverhältnis
   („Stellplatz oder Garage“): mit der Wohnung vermietet (in der Kaltmiete enthalten) oder als eigener Posten mit eigener
   Staffel. Der eigene Posten steht im Mietkonto im Soll, in der Steuer bei der Miete ohne Umlagen und nie in der
   Betriebskostenabrechnung; eine Mieterhöhung der Wohnung lässt ihn unverändert, zählt aber seine Erhöhungen bei
   Wartefrist und Kappungsgrenze mit (Wohnung und Stellplatz sind ein Mietverhältnis, BGH VIII ZR 249/23). Der Bericht
   **„Belegung“** (Seite „Berichte“, oben rechts im Reiter „Wohnungen“ führt „Belegung ansehen“ hin) zeigt, welche Einheiten
   heute frei oder vermietet sind und seit oder ab wann, auch über mehrere Objekte und nur die freien, dazu die
   Kaltmiete von heute und je Einheit aufklappbar alle Mieter mit Zeitraum und Kaltmiete. Der Filter „Stellplatz oder Garage“
   macht daraus eine Stellplatzübersicht: Stellplätze mit eigenem Vertrag und solche am Mietverhältnis einer Wohnung, mit
   Mieter, Beginn und Miete. Welche noch frei sind, siehst du nur bei Stellplätzen, die du als eigene Einheit mit der Art
   „Stellplatz oder Garage“ angelegt hast. Mietet ihn der Mieter einer Wohnung mit, wählst du ihn an dessen Mietverhältnis bei
   „Angelegter Stellplatz“: Er gilt dann in dieser Zeit als vermietet und lässt sich nicht doppelt vergeben. In Monaten, für die du 0 € Stellplatzmiete einträgst, ist er frei; überlässt du ihn kostenlos, wählst du „in der Kaltmiete enthalten“. An der Abrechnung
   ändert das nichts, einen Anteil des Stellplatzes an Kosten trägst weiter du. Einheiten ohne
   Art und ohne Fläche nennt der Bericht als Hinweis. Daneben steht der Bericht **„Müllmeldung“** („Müllmeldung ansehen“), die Liste, die viele Gemeinden
   für die Abfallgebühr verlangen: je Wohnung und Monat eines Jahres die Personen, Summe je Eingang und für das Objekt,
   zum Drucken (A4 quer) und als CSV-Datei. Gezählt wird an einem Tag je Monat (Vorgabe der Monatserste, wählbar ist jeder
   Tag bis zum 31., in kürzeren Monaten zählt der letzte Tag), die Personen kommen aus der Personenstaffel der Mietverhältnisse, eine freie Wohnung steht mit 0 und „frei“
   da, Monate ohne Bewohner im Eingang sind vermerkt. Selbst genutzte Wohnungen zählen mit ihren Personen, abschaltbar.
   Überschneidende Mietverhältnisse, eine fehlende Personenzahl und ein fehlendes Einzugsdatum nennt der Bericht vor
   dem Melden, die CSV-Datei im Vermerk. Mit „Nur Monate mit Änderung zeigen“ ([#1251](https://github.com/speedone/mietfuchs/issues/1251))
   stehen je Eingang nur der erste und der letzte Monat da und jeder, in dem sich an einer Einheit etwas geändert hat; die
   CSV-Datei enthält immer alle. Mit „Nur Summen zeigen“ ([#1392](https://github.com/speedone/mietfuchs/issues/1392))
   stehen nur die Summen je Eingang und für das Objekt da, auch auf dem Blatt und in der CSV-Datei: Der Entsorger erfährt nicht, wie viele
   Personen in welcher Wohnung leben. Fehlt etwa eine Personenzahl, steht das
   dort je Eingang und ohne Namen; welche Wohnung es ist, zeigt der Bericht am Bildschirm.
   Hat ein Objekt mehrere Hausnummern, trägst du an der Wohnung die **„Anschrift des Eingangs“** ein (etwa
   „Lindenweg 12a“; Postleitzahl und Ort kommen aus dem Objekt). Leer gilt die Anschrift des Objekts wie bisher, bei
   einem Zimmer die seiner Wohnung. Sie
   gruppiert die Müllmeldung und ist die Anschrift der Briefe an Mieter ohne eigene Anschrift für den Schriftverkehr
   (Abrechnung, Rechnung, Kaution, Mietkonto, Mieterhöhung). „Notiz lesen“ in der Zeile öffnet die Notiz zum Mietverhältnis
   ohne Formular, ebenso bei einer Notiz in den Unterlagen; „Bearbeiten“ führt ins Formular. Eine eigene
   **Mieternummer** (wahlfrei, nach deinem Muster) steht unter dem Namen, die Suche der Unterlagen findet darüber
   Mietverhältnis und Dokumente; dieselbe Nummer an einem zweiten Mietverhältnis sagt das Feld an. Auf Brief und
   Aufstellung steht sie, wenn du im Fenster „Drucken“ „Mieternummer“ anhakst; der Platzhalter `{Mieternummer}` setzt sie
   in jeden Text des Anschreibens, etwa in den Verwendungszweck. Mit dem Abschluss friert sie im Anschreiben ein. Beim
   Mieterwechsel beginnt der Nachmieter ohne Nummer ([#1011](https://github.com/speedone/mietfuchs/issues/1011)). Personenzahl, Vorauszahlung, Kaltmiete und Pauschale werden als
   **Staffel** geführt („ab X gilt Y“): Geburt, Auszug einzelner Personen oder
   Vorauszahlungs-Erhöhungen brauchen kein neues Mietverhältnis. Deine Wohnungen
   liest „Wohnungen einlesen“ im Reiter „Wohnungen“ aus einer CSV-Datei ein ([#1019](https://github.com/speedone/mietfuchs/issues/1019)):
   Name und Fläche, dazu Etage, Art, Nutzung, Zimmerzahl, Miteigentumsanteile und Notiz. Eine schon angelegte Wohnung
   überschreibt es nie; weicht die Tabelle ab, nennt die Vorschau beide Werte, und Leeres ergänzt sie auf Wahl. Summenzeilen
   bleiben aus; was nur wie eine Summe aussieht, gleiche Namen und ungewöhnlich große Flächen bestätigst du, und ob ein
   Stellplatz mit Fläche Kosten nach Fläche mitträgt, fragt sie einmal. Ist das Objekt eine Eigentumswohnung, fragt sie ab der
   zweiten Einheit bei jeder Zeile, ob sie deine ist. Führst du deine Mieter in einer
   Tabelle, liest „Mietverhältnisse einlesen“ sie aus einer CSV-Datei ein (Spalten Wohnung, Mieter,
   Einzug, Auszug, Personen, Kaltmiete, Vorauszahlung, Gilt ab; eine Vorlage gibt es im Fenster): Eine
   Änderung der Miete oder der Personen ist eine weitere Zeile desselben Mietverhältnisses mit dem Tag in
   „Gilt ab“. Die Vorschau zeigt je Mietverhältnis, was angelegt wird; eine unbekannte Wohnung wählst du
   aus, eine Überschneidung bestätigst du, ein schon erfasstes wird nie geändert, und im Verlauf nimmst
   du das Einlesen in einem Schritt zurück. Je Mietverhältnis lässt sich wählen,
   **wie der Mieter die Betriebskosten zahlt**: Abrechnung, Pauschale oder Inklusivmiete, getrennt für kalte
   Betriebskosten und Heizung. Das Formular fragt danach über der Kaltmiete („Wie zahlt der Mieter die
   Betriebskosten?“) und zeigt darunter den passenden Betrag. Neben dem Vertragsdatum steht die **Fälligkeit der Miete**: „Wie
   im Gesetz“ (Voreinstellung), „Zu Beginn, spätestens am 3. Werktag“, „An einem festen Tag des
   Monats“ oder „Nach Ablauf des Monats“, dazu „Erste Miete schon bei Mietbeginn fällig“; danach
   rechnet das Mietkonto den Rückstand, mit den Feiertagen des Bundeslands am Objekt. Am Objekt
   steht auch das Baujahr der Kabel- oder Antennenanlage, denn davon hängt ab, ob ihre Kosten nach
   2024 noch umlagefähig sind, unter „Weitere Angaben“ ob ein angespannter Wohnungsmarkt oder eine
   Kappungsgrenzen-Verordnung gilt (nur für Mieterhöhung und Heizung nach § 43 GModG), und der
   **Abrechnungszeitraum** (Kalenderjahr oder etwa Mai bis April). Unter **Heizung** gibst du an,
   womit geheizt wird, wer den Vertrag hat und wer abrechnet: ein Messdienst, du selbst oder
   niemand, weil jede Wohnung ihre eigene Heizung hat. Daraus richtet Mietfuchs die Seite
   **Heizkosten** ein. **Mieterhöhung** am Mietverhältnis (Knopf unter der Kaltmiete oder Menü „Mehr“ in der Zeile, dort auch
   Mieterwechsel und Kaution; „✎ Bearbeiten“ öffnet das Fenster, in dem auch „Löschen …“ steht): Gibst du unter „Weitere Angaben“ die Art der Miete an (nach
   Vertrag, Staffelmiete, Indexmiete), rechnet Mietfuchs, ab wann und um wie viel die Kaltmiete
   steigen darf (Vergleichsmiete mit Kappungsgrenze nach § 558 BGB oder Indexanpassung nach § 557b
   BGB), erstellt das Schreiben zum Drucken und trägt die neue Miete nach Zustimmung bzw. Versand
   in die Staffel ein. Das Cockpit nennt unter „Demnächst fällig“ die nächste Staffelstufe, den
   frühesten Zugang einer Erhöhung und die Zustimmungs- und Klagefrist eines versandten Verlangens, die Klagefrist
   auch nach einer eingetragenen Ablehnung oder teilweisen Zustimmung, bis sie abgelaufen ist.
   Betreff, Anrede, einen Absatz am Anfang, einen am Ende und den Gruß des Schreibens kannst du selbst formulieren,
   mit Platzhaltern wie `{Mieter}` oder `{NeueMiete}`: als Vorlage für alle Objekte (Einstellungen, Reiter „Vermieter & Briefe“,
   Karte „Vorlagen für Schreiben“), für ein Objekt („Als Vorlage für dieses Objekt
   speichern“ im Fenster, „Vorlage des Objekts entfernen“ am Feld) oder nur für ein Schreiben, je Art getrennt. Beträge,
   Monate oder Jahre ohne Platzhalter sind eine Warnung am Feld. Fest
   bleibt, was das Verlangen trägt (Beträge, Begründung, Kappungsgrenze, Fristen, Vorauszahlungen,
   Zustimmungserklärung), denn ein Formfehler kann das Verlangen unwirksam machen (§ 558a Abs. 1, § 558b Abs. 3,
   § 557b Abs. 3 BGB). Ein angelegtes Schreiben behält seine Texte, auch wenn du die Vorlage später änderst.
   Ohne Angabe der Art der Miete bleibt alles, wie es war. Begründest du mit Vergleichswohnungen,
   wählst du je Wohnung unter „Aus Ihrem Bestand“ eine deiner übrigen vermieteten Wohnungen, auch
   aus anderen Objekten: Mietfuchs übernimmt Anschrift, Geschoss, Fläche und die Kaltmiete je m² des
   laufenden Monats. Jede Angabe lässt sich ändern, und ob die Wohnung vergleichbar ist, entscheidest du.
   Die Ausstattung je Vergleichswohnung ist freiwillig (das Gesetz verlangt nur, dass der Mieter die
   Wohnung auffinden kann, BGH VIII ZR 72/02); aus deinem Bestand schlägt Mietfuchs sie aus „Ausstattung &
   Wartung“ vor, im Schreiben steht sie in einem Absatz nach der Tabelle. Dient eine Wohnung in einem
   offenen Verlangen als Vergleich und soll sie selbst erhöht werden, sagt es das Fenster. Auf Wunsch
   schlüsselt das Schreiben den Monatsbetrag ohne und mit Erhöhung auf (Kaltmiete, Stellplatz,
   Vorauszahlungen, abzüglich einer mit der Miete verrechneten Vergütung als Hauswart), mit dem Satz, dass
   es Vorauszahlungen und Vertrag nicht ändert. Ein angelegter Entwurf übernimmt spätere Änderungen an
   Merkmalen und Ausstattung nicht; lösche ihn und lege ihn neu an.
   Weicht die Wohnung von den Wohnungen ab, aus denen die Vergleichsmiete stammt, trägst du im
   Fenster je Merkmal einen Zu- oder Abschlag ein, in Prozent des Ausgangswerts (je Merkmal auf den
   Cent zugunsten des Mieters gerundet) oder in Euro je m² (§ 558 Abs. 2 Satz 1 BGB). Ein Merkmal,
   das der Mieter auf eigene Kosten geschaffen hat, bleibt außer Betracht, außer du hast ihm die
   Kosten erstattet (BGH VIII ZR 315/09, VIII ZR 52/18); auch der Ausgangswert muss die Wohnung ohne
   diese Ausstattung betreffen. Das Schreiben nennt Ausgangswert, jedes Merkmal und das Ergebnis.
   Ohne Merkmale rechnet Mietfuchs mit dem eingegebenen Wert wie bisher.
   Unter „Ausstattung der Wohnung“ hakst du an, was das Schreiben aus „Ausstattung & Wartung“ aufzählen soll, getrennt
   nach Ausstattung und Geräten und Anlagen; ohne Betrag als Aufzählung, mit „Zu- oder Abschlag“ als Merkmal. Was der
   Mieter selbst eingebaut hat, nennt es als außer Betracht. Den Energieausweis legst du am Haus als Art
   „Energieausweis“ an (Art des Ausweises, Endenergie, Effizienzklasse, Energieträger); der Vorschlag für
   Vergleichswohnungen aus deinem Bestand nennt den Ausweis ihres Hauses. Stehen in einem Objekt mehrere Gebäude, legst du
   je Gebäude einen Ausweis an und wählst bei „Gilt für“ seine Wohnungen; „Erneuern“ ersetzt dann nur diesen einen
   ([#1052](https://github.com/speedone/mietfuchs/issues/1052),
   [#1074](https://github.com/speedone/mietfuchs/issues/1074)).
   **„Mieterhöhungen im Überblick“** (oben rechts im Reiter „Mietverhältnisse“) zeigt je laufendem Mietverhältnis über
   Wohnraum Kaltmiete und je m², seit wann die Fristen laufen, den frühesten Zugang und das Wirksamwerden, die
   Kappungsgrenze mit dem Spielraum und den möglichen Mehrbetrag, für ein Objekt oder alle. Gerechnet wird wie im Fenster
   „Mieterhöhung“. Eine „Vergleichsmiete je m² für die Übersicht“ ist freiwillig, „Nur ab … € Mehrbetrag im Monat“
   merkt sich der Browser; aus jeder Zeile geht es in das Fenster „Mieterhöhung“ und zurück
   ([#1067](https://github.com/speedone/mietfuchs/issues/1067)). Willst du mehrere Wohnungen mit denselben drei
   Vergleichswohnungen erhöhen, hakst du dort die Mietverhältnisse an und klickst **„Gruppe bilden“**: Vergleichswohnungen
   und Bestätigungen trägst du einmal ein, je Wohnung nur Merkmale, Ausstattung und Empfänger. Vor dem Anlegen steht je
   Wohnung der mögliche Mehrbetrag, „Nicht möglich“ mit Grund oder dass er unter deinem Mindestbetrag liegt; unter
   „Verlangte Miete“ verlangst du weniger als den Höchstbetrag. Angelegt werden alle Schreiben in einem Schritt oder
   keines, jedes als eigenes Verlangen. Eine Wohnung der Gruppe dient den anderen als Vergleichswohnung, genannt mit
   ihrer laufenden Miete; das Schreiben für diese Wohnung selbst legst du einzeln mit anderen Vergleichswohnungen an
   (die Zeile heißt dann „Nur einzeln“). Danach druckst du alle
   Schreiben in einem Dokument, jedes ab einer neuen Seite (im Druckdialog auch als PDF, im Programmfenster je Mieter eine Datei)
   ([#1044](https://github.com/speedone/mietfuchs/issues/1044), [#1075](https://github.com/speedone/mietfuchs/issues/1075)).
   Die Schreiben einer Gruppe merkt sich Mietfuchs als **Runde**, etwa „Mieterhöhung Dezember 2026“. „Runden ansehen …“ in der
   Übersicht zeigt je Mieter die bisherige, verlangte und vereinbarte Miete, Zugang, Beginn und Stand, auch wenn er inzwischen
   ausgezogen ist, und darüber, wie viele zugestimmt haben, wie viele offen sind und welcher Mehrbetrag im Monat vereinbart
   ist. Du kannst sie umbenennen, einzelne und ältere Schreiben zuordnen oder herausnehmen, drucken und als CSV speichern;
   eine Runde aufzulösen löscht kein Schreiben. Hast du mindestens zwei ältere Schreiben und noch keine Runde, bildest du die erste
   dort mit „Schreiben zu einer Runde zusammenfassen …“. Die Übersicht lässt sich ab zehn Mietverhältnissen nach Runden filtern und
   gruppieren ([#1154](https://github.com/speedone/mietfuchs/issues/1154)).
   **Wohnungen und Mietverhältnisse** stehen in Tabellen, die du über die Spaltenköpfe sortierst (aufsteigend,
   absteigend, zurück zur gewohnten Reihenfolge; leere Werte immer unten). Die Wohnungen zeigen dazu Mieter, Kaltmiete
   heute, Kaltmiete je m² und den Stand. Ab zehn Einträgen kommen eine Suche (auch ohne Umlaute und nach Beträgen) und
   der Knopf „Filter“ mit Stand, Zimmerzahl, Größe und Art dazu; ab zwei Objekten zeigt „Alle Objekte“ die Wohnungen aller Objekte in einer
   Tabelle, etwa um Wohnungen einer Größe nach Kaltmiete je m² zu vergleichen. Sortierung und Filter merkt sich der
   Browser je Seite ([#1051](https://github.com/speedone/mietfuchs/issues/1051)).
   **Merkmale:** An jeder Wohnung kannst du kurze Begriffe eintragen, etwa Balkon, Badewanne oder Einbauküche. Beim Tippen
   schlägt Mietfuchs die schon benutzten vor, ein neuer entsteht mit Enter oder Komma. Suche und „Filter“ stehen dann schon ab zwei Einheiten da. „Filter“ zeigt dann nur Wohnungen, auf
   die alle gewählten zutreffen, auch zusammen mit „Frei“ und Zimmerzahl; die Suche findet sie ebenso, Ausdruck und CSV nehmen
   sie mit. „Merkmale verwalten …“ benennt einen Begriff an allen Wohnungen um, führt zwei zusammen oder löscht ihn. Auf
   Abrechnung und Mieterhöhung haben sie keinen Einfluss ([#1156](https://github.com/speedone/mietfuchs/issues/1156)).
   **Schlüssel:** Unter „Wohnung bearbeiten“ und „Objekt bearbeiten“ hältst du unter „Schlüssel - Arten und Anzahl“ fest,
   welche es gibt und wie viele, etwa 3 × Wohnungstür. Sie stehen danach unter dem Namen der Wohnung in der Liste und auf der
   Karte „Objekt“; an Abrechnung und Mietkonto ändern sie nichts ([#1198](https://github.com/speedone/mietfuchs/issues/1198)).
   **Jede dieser Listen bedienst du gleich** (Wohnungen, Mietverhältnisse, Kosten, Zahlungen,
   Mietkonto je Mieter, Forderungen, Kautionen, Zähler, Mieterhöhungen, Eingang, Unterlagen, Meldungen, Ausstattung und
   Prüfungen), am Rechner wie am Handy: eine Zeile mit „Suchen“, „Filter“, „Gruppieren nach“, „Drucken“ und „Als CSV“ (im Programmfenster dazu „Als PDF …“). „Filter“ klappt auf,
   was zu dieser Liste passt, bei Wohnungen und Mieterhöhungen auch Wohnfläche und Kaltmiete je m² von … bis (was keinen
   Wert hat, fällt dabei heraus). Was du gesetzt hast, steht darunter als Marke, die du mit einem Klick wieder abwählst. Alle
   freien 2-Zimmer-Wohnungen findest du mit „Alle Objekte“, „Filter“, „Frei“ und „2 Zimmer“. „Gruppieren nach“ fasst die
   Zeilen zusammen, etwa nach Objekt, Stand oder Kostenart, mit Anzahl und Summe je Gruppe; sortiert wird dann innerhalb der
   Gruppen. Eine bloße Zahl in der Suche trifft Beträge, Nummern und Namen, ein Datum erst mit Punkt („12.04“) oder als Jahr
   („2025“) ([#1139](https://github.com/speedone/mietfuchs/issues/1139)). „Drucken“ und „Als CSV“ gibt es auch unter zehn
   Einträgen und nehmen genau das mit, was du siehst: gesucht, gefiltert, sortiert und gruppiert; das Blatt nennt Objekt,
   Druckdatum und Filter. Was zugeklappt ist oder in keiner Zeile steckt, steht dort unter „Nicht auf dieser Liste“. Im
   Mietkonto bekommst du so alle Mieter mit Soll, gezahlt, Rückstand, Stand am Jahresende und offenen Nachzahlungen und
   Forderungen auf ein Blatt; mit dem Filter „Im Rückstand“ nur die, die etwas schulden. Was nicht erfasst ist, steht auch auf dem Blatt als
   „nicht erfasst“ ([#1140](https://github.com/speedone/mietfuchs/issues/1140)).
   Soll auf Listen und Berichten auch der **Vermieter** stehen, setzt du unter „Einstellungen“ in der Karte „Vermieter & Zahlung“
   den Haken „Vermieter auf Berichten und Listen nennen“. Name und Anschrift stehen dann im Kopf, auch auf Jahresplan und
   Steuerübersicht, nicht in der CSV-Datei. Handelt ein Blatt von Objekten verschiedener Vermieter, nennt es alle Namen und
   die Anschrift nur, wenn sie für alle gleich ist. Hat ein Objekt einen eigenen Vermieter ohne Anschrift, steht nur dessen
   Name da ([#1223](https://github.com/speedone/mietfuchs/issues/1223)).
   Ab dem zweiten Objekt hat das **Cockpit** zwei Reiter, „Alle Objekte“ und das gewählte Objekt: je
   Objekt Zeitraum, Stand der Abrechnung, offene Punkte und nächste Frist, das Dringendste zuerst (was
   nichts offen hat, eingeklappt), darunter „Demnächst fällig“, „Mietrückstände“ und „Belege im Eingang“
   über alle Objekte. Wer ein Objekt hat, sieht davon nichts.
   Ein verkauftes, übertragenes oder selbst bezogenes Objekt nimmst du in der Karte „Objekt“ unter „Mehr“ mit „Archivieren …“ aus
   dem Alltag: Das Fenster nennt vorher, was bis zum Übergang von Nutzen und Lasten offen ist (Abrechnungen mit Frist,
   Kaution, offene Posten, Mietrückstände) und mit welchem Monat dein Mietkonto endet. Danach fehlt das Objekt in den Auswahllisten (außer mit
   „Archivierte anzeigen“), Erinnerungen nach dem Übergang entfallen; „Wiederherstellen“
   holt es zurück. Beim Grund „verkauft“ oder „übertragen“ stehen Mieten nach dem Übergang im Mietkonto nicht mehr offen, auch
   wenn der Mieter bleibt; Rückstände von davor bleiben offen, und Miete, die danach noch bei dir eingeht, erfasst du wie
   bisher. Beim Grund „verkauft“ zieht die Steuerübersicht außerdem den Rest von verteiltem Erhaltungsaufwand (§ 82b EStDV) im Jahr des
   Übergangs ab, außer du hast beim Objekt ein früheres Jahr eingetragen, das nicht vor der Zahlung liegt ([#1521](https://github.com/speedone/mietfuchs/issues/1521)).
   Bei „verkauft“ und „übertragen“ verteilt sie nicht mehr, was erst nach dem Jahr des Übergangs bezahlt ist: Es zählt ganz im Jahr der
   Zahlung, mit einer Warnung. Bei „selbst genutzt“ und „sonstiges“ ändert sich keine Zahl.
2. **Kosten** (Reiter Positionen und Überblick & Vorjahr; „Kosten je Wohnung“ steht auf der Seite „Berichte“): Rechnungen pro Abrechnungsjahr erfassen, manuell oder per
   KI-Belegauswertung. Eine Rechnung kann in mehrere Positionen mit unterschiedlichen
   Umlageschlüsseln zerlegt werden (z. B. Wasserrechnung: Grundgebühr + Verbrauch).
   Optional pro Position: **Lohnanteil nach §35a EStG** (wird dem Mieter bescheinigt) und dazu die **Art der
   Arbeitskosten**: haushaltsnahe Dienstleistung, Handwerkerleistung oder sozialversicherungspflichtige Beschäftigung.
   Mietfuchs schlägt sie nach Kostenart und Beschreibung vor, du kannst sie ändern. Ein Minijob beim Vermieter zählt als
   Dienstleistung. Fallen in einer Rechnung beide Arten an, erfasse sie als zwei Positionen. Eine
   Gutschrift wird mit Minus eingetragen. Die Zuführung zur Erhaltungsrücklage einer
   Eigentümergemeinschaft hat eine eigene Kostenart, weil sie steuerlich erst bei Verwendung zählt.
   „Aus 2024 übernehmen …“ (oben rechts, das Vorjahr im Namen) legt die Positionen des Vorjahres mit Kostenart, Beschreibung,
   Rechnungssteller, Umlageschlüssel und Notiz neu an; du trägst je Zeile nur den neuen Betrag ein.
   **Aus einer Tabelle** ([#1024](https://github.com/speedone/mietfuchs/issues/1024)): Stehen deine Rechnungen schon in einer
   Tabelle, liest „Kosten einlesen“ sie aus einer CSV-Datei in das gewählte Objekt ein. Nötig sind der Betrag (brutto) und die
   Kostenart oder eine Beschreibung; Rechnungsdatum, Zeitraum, Rechnungssteller, Lohnanteil nach § 35a, Zahlungstag und Notiz gehen
   mit, die enthaltene Umsatzsteuer, wenn ein Mieter sie zahlt. Welche Spalte was enthält, schlägt Mietfuchs vor, und du änderst es.
   Was nicht eindeutig ist, fragt es einmal für alle Zeilen: eine Kostenart, die nicht genau so heißt, ein fehlender Zeitraum (das
   Rechnungsdatum gilt nur, wenn du es wählst), ein Datum wie „03/04/2025“ oder Beträge mit Minus, die keine
   Gutschrift nennen. Steht ein Objektname als Überschrift über seinen Zeilen, gelten sie für dieses Objekt. Den Umlageschlüssel nimmt es
   wie sonst aus der letzten Position dieser Kostenart, sonst den üblichen; er steht in der Vorschau. Eine Rechnung über mehrere
   Abrechnungszeiträume teilt es nach Tagen, bei Heizkosten wählst du den Zeitraum. Genau so schon Erfasstes bleibt aus,
   Ähnliches bestätigst du, und was deine Tabelle anders nennt als die erfasste Position, steht dabei. Zeilen für eine abgeschlossene Abrechnung oder mit Fehlern werden mit Grund abgelehnt, die
   übrigen lassen sich trotzdem einlesen; die berichtigte Datei liest du danach einfach noch einmal ein. Belege hängst du später an.
   **Mehrere Positionen gemeinsam** ([#1012](https://github.com/speedone/mietfuchs/issues/1012)): Ab zwei Positionen steht
   vor jeder Zeile ein Kästchen. Für die Auswahl setzt die Leiste den Umlageschlüssel (nur Wohnfläche, Personen oder
   Einheiten, also Schlüssel ohne weitere Angaben), bei einem Zeitraum über zwei Kalenderjahre das Jahr der Zahlung, oder
   löscht sie. Was nicht passt (Heizkosten, nicht umlagefähig, Direktzuordnung, Teile einer aufgeteilten Rechnung …),
   bleibt mit Grund außen vor. Betrag, Lohnanteil und Kostenart änderst du weiter je Position. Liegt eine ausgewählte
   Position in einer abgeschlossenen Abrechnung, ändert die Aktion nichts.
   Die Positionen sortierst du wie alle Tabellen über die Spaltenköpfe; ohne Sortierung stehen sie weiter je Beleg
   zusammen. Ab zehn Positionen kommen eine Suche und Filter dazu (umlagefähig oder nicht, mit oder ohne Beleg);
   eingegrenzt nennt die Liste zusätzlich die Summe der gezeigten Positionen, die Summe aller bleibt darunter.
   In der **Notiz** einer Position hältst du fest, wie die Rechnung hergeleitet ist oder nächstes
   Jahr zu buchen ist; sie erscheint nicht in der Abrechnung.
   „Überblick & Vorjahr“ vergleicht nur mit einem Zeitraum, der gleich lang ist und im selben Monat beginnt; sonst steht der
   Grund da, etwa nach einer Umstellung des Abrechnungszeitraums. Hat sich nur die Heizperiode geändert, betrifft das nur
   Heizkosten und Summe.
   Eine neue Position bekommt den Schlüssel, den dieselbe Kostenart im Vorjahr hatte, und weicht
   sie davon ab, weisen Formular und Abrechnung darauf hin. Eine Reparatur („Nicht umlagefähig“)
   lässt sich für die Steuer einer Einheit zuordnen.
   **Kleinreparaturklausel** ([#982](https://github.com/speedone/mietfuchs/issues/982)): Enthält ein Mietvertrag eine,
   trägst du am Mietverhältnis unter „Kleinreparaturklausel (optional)“ die Grenze je Reparatur und wahlweise die
   Jahresgrenze ein, als Betrag oder Anteil der Jahresmiete, wie sie im Vertrag stehen. An einer Reparatur („Nicht
   umlagefähig“) ordnest du sie unter „Kleinreparatur des Mieters“ dem Mieter zu, mit dem Tag der Reparatur; legst du die
   Kostenposition aus der Arbeit an, sind beide vorgewählt. Sein Anteil steht
   als Forderung im Mietkonto unter „Sonstige Forderungen“ ([#1035](https://github.com/speedone/mietfuchs/issues/1035)); was
   er zahlt, erfasst du dort als Zahlung der Art „Forderung“ oder ordnest die Überweisung im Kontoauszug so zu. Diese
   Zahlung zählt nicht als Miete und nicht als Vorauszahlung. Andere Forderungen (Schaden, verlorener Schlüssel,
   Sonstiges) legst du dort mit „+ Forderung anlegen“ an ([#900](https://github.com/speedone/mietfuchs/issues/900)); beim
   Verrechnen der Kaution wählst du sie bei „Für Forderung (optional)“. Aus einer Meldung, einem Schaden „durch den Mieter“
   oder der Arbeit dazu öffnet „+ Forderung anlegen“ dasselbe Formular mit Mieter, Grund und dem Betrag der Rechnung als
   Vorschlag ([#1125](https://github.com/speedone/mietfuchs/issues/1125)). Führst du die Miete woanders, trägst du einen
   Rückstand als „Mietrückstand aus einem anderen Programm“ ein; er zählt nur, solange das Objekt hier keine Mieten führt.
   **Mieten in einem anderen Programm** ([#1119](https://github.com/speedone/mietfuchs/issues/1119)): Am Objekt setzt du unter
   „Mieteinzug“ das Häkchen „Die Mieten ziehe ich in einem anderen Programm ein“. Ab dem Monat nach der letzten hier
   erfassten Miete endet das Mietkonto: kein Rückstand, keine Zahlungserinnerung, kein Vorschlag „Miete“ im Kontoauszug.
   Was davor offen ist, bleibt offen, und im Voraus Gezahltes bleibt in seinem Monat; einen späteren Rückstand trägst du als Forderung ein.
   Auf ihn kannst du Zahlungen erfassen, ihn in Raten vereinbaren und die Kaution damit verrechnen („Mietrückstand“, dann „Für
   Forderung“); in der Steuer steht das Gezahlte in der Zeile „Mietrückstände, als Forderung gezahlt“, und ein Hinweis nennt die Zeilen der Anlage V dafür. Zähle es nicht auch
   im anderen Programm. Erfasst du später Mieten aus der Zeit dieses Rückstands, sagt Mietfuchs, was du vorher löschst, damit
   nichts doppelt zählt. In der Abrechnung gelten die
   Vorauszahlungen dieser Monate laut Vertrag als gezahlt; hat ein Mieter weniger gezahlt, passt du sie dort an. In der
   Steuerübersicht fehlen diese Mieten, soweit du sie nicht hier erfasst hast, und sie sagt es: Rechne dazu, was dort
   eingegangen ist. Verschiebst du eine Wohnung in ein Objekt mit anderer Angabe, fragt Mietfuchs vorher nach.
   **Schreiben und Verjährung** ([#1071](https://github.com/speedone/mietfuchs/issues/1071)): „Schreiben drucken …“ an einer
   offenen Forderung druckt ein Schreiben zur Forderung (Betrag, Gezahltes, Offenes) oder eine Zahlungserinnerung, für eine
   oder mehrere Forderungen desselben Mieters, mit Zahlungsziel, Bankverbindung und auf Wunsch QR-Code; Folgen wie Verzug
   oder Zinsen nennt der Brief nicht, der Brief selbst wird nicht gespeichert. Buchst du die Forderung in einem anderen Programm
   ein, gib ihr eine Nummer ([#1250](https://github.com/speedone/mietfuchs/issues/1250)): im Druckfenster oder im Fenster der
   Forderung, frei oder mit „Nächste Nummer“ (`F-` mit Datum und Uhrzeit). Sie bleibt an der Forderung, steht im Schreiben und in der
   Zahlungserinnerung und, wenn genau eine der Forderungen eine Nummer hat, vorn im Verwendungszweck. Ist sie schon vergeben, nennt
   Mietfuchs die andere Forderung, sperrt aber nicht. Eine Rechnung mit Umsatzsteuer wird aus dem Schreiben nicht. Forderungen wegen Schäden oder eines Schlüssels verjähren
   sechs Monate nach der Rückgabe der Wohnung (§ 548 Abs. 1 BGB); den Tag trägst du am Mietverhältnis bei „Wohnung
   zurückerhalten am“ ein, ohne ihn rechnet Mietfuchs ab dem Auszug. Bei Kleinreparatur und Sonstigem nennt es beide
   möglichen Fristen (sechs Monate oder drei Jahre zum Jahresende, §§ 195, 199 BGB). Das Ende steht an der Forderung und
   ab 90 Tagen vorher in „Demnächst fällig“ und im Kalender. Hemmung (§ 204 BGB) kennt Mietfuchs nicht; eine
   Zahlungserinnerung hemmt die Verjährung nicht.
   In der Steuer zählt eine Zahlung auf eine Forderung als Erstattung, außer du markierst die Forderung als nicht steuerbar
   (Ersatz eines Wertverlusts, den du nicht beseitigst, ohne Absetzung für außergewöhnliche Abnutzung); eine
   einbehaltene Kaution zählt immer. Mietfuchs zeigt, was der Mieter davon trägt: nichts, wenn die Rechnung über der
   Grenze je Reparatur liegt, und nach Erreichen der Jahresgrenze nur den Rest bis dorthin; die Jahresgrenze zählt nach
   Kalenderjahren. Liegen die Grenzen über dem, was Gerichte gehalten haben, warnt es mit Fundstelle; ob die Reparatur
   einen Gegenstand des häufigen Zugriffs betrifft, prüft es nicht. Am Mietverhältnis steht je Jahr, was angerechnet,
   bezahlt und offen ist. Die Reparatur bleibt in voller Höhe Werbungskosten, die Erstattung zählt in der Steuer als
   Einnahme im Jahr der Zahlung. In die Betriebskostenabrechnung gehört sie nicht.
3. **Eingang** und **Unterlagen**: Auf der Seite **Eingang** legst du neue Belege ab, auch den
   ganzen Stapel mit Rechnungen und Zählerfotos gemischt. Mit KI wertet Mietfuchs jeden aus (die
   Auswertung läuft weiter, wenn du die Seite wechselst), ohne KI oder mit „Nur ablegen“ speichert er
   sie nur. **E-Rechnungen** (XRechnung als XML-Datei, ZUGFeRD oder Factur-X im PDF) liest Mietfuchs
   auch ohne KI, Betrag, Datum und Positionen kommen direkt aus der Rechnung; eine XML-Datei zeigt er
   geöffnet lesbar an und druckt sie in Belegkopien und Belegmappe mit. Liegen deine Rechnungen in Paperless-ngx,
   holt Mietfuchs sie von dort ([Einrichten](paperless-ngx.md)). Einen Kontoauszug der Bank weist der
   Eingang ab und führt in den Reiter „Kontoauszug“ des Mietkontos. Rechnest du nicht im Kalenderjahr ab, stehen Belege
   ohne Position im Abrechnungszeitraum, ein ausgewerteter in dem, in den er bucht, und das Feld am Beleg heißt
   „Zeitraum“. Gebucht wird nach dem Leistungszeitraum der Rechnung, ohne ihn nach dem Rechnungsdatum. Reicht der
   Leistungszeitraum über zwei Abrechnungszeiträume (etwa die Grundsteuer des Kalenderjahrs bei Juli bis Juni), teilt
   Mietfuchs die Zeile nach Tagen auf beide, centgenau wie beim Erfassen von Hand; die Zeile ist gelb und nennt die
   Teile. Rechnest du nach Zahlung ab, wählst du am Beleg „nach Zahlung“, dann wird nicht geteilt. Heizkosten
   und nicht umlagefähige Kosten teilt Mietfuchs nicht. Liegt das Rechnungsdatum außerhalb des gewählten Zeitraums, ist
   die Zeile gelb und nennt den Zeitraum des Datums. Zum Zuordnen stehen die Positionen des Zeitraums, in dem die
   Rechnung liegt oder in den sie bucht. Darunter steht, was zu prüfen ist, und unter „Ohne Position“ jeder gespeicherte Beleg,
   den du einer Position zuordnest oder per KI auswerten lässt. Mehrere Belege dieser Liste wählst du auf einmal
   aus („Alle auswählen“ nimmt alle gezeigten; ab zehn Belegen lässt sich die Liste durchsuchen, sortieren und nach
   Dateiart filtern): „Per KI auswerten“ wertet sie nacheinander aus, mit Fortschritt und „Auswertung
   abbrechen“; scheitert ein Beleg an sich, laufen die übrigen weiter, scheitert es an der KI selbst, hält der Rest an und
   bleibt unter „Ohne Position“. „Ist keine Rechnung“ legt sie als Dokumente zur Bestätigung vor, „Löschen …“ fragt
   zurück und lässt sich im Verlauf in einem Schritt rückgängig machen; Belege an einer Position bleiben außen vor. Die Seite „Unterlagen“ zeigt in der Ansicht
   **„Nach Kostenart“** alle Belege je
   Objekt und Jahr, mit einem Register je Kostenart, Vorschaubild, Betrag und den Positionen, an
   denen ein Beleg hängt; seine Suche durchsucht alle Objekte und Jahre. Die **Belegabdeckung**
   zeigt, welcher Anteil der Kosten belegt ist, und an jeder Position ohne Beleg lässt sich einer
   nachreichen. Denselben Beleg erkennt Mietfuchs am Inhalt, auch unter anderem Namen. Zum
   Jahresende packt diese Ansicht die **Belegmappe für
   Mieter** (eine PDF mit Deckblatt „Position → Beleg, Seite“ für die Belegeinsicht nach § 556
   Abs. 4 BGB; Belege mit Daten anderer Mieter nur auf ausdrückliche Wahl) und die **Belege für die
   Steuer** (ein ZIP nach den Gruppen der Anlage V, mit einer Übersicht als CSV).
   Der Eingang nimmt jede Datei: Was Mietfuchs am Namen oder Ordnerpfad als Vertrag, Protokoll, Schreiben oder Nachweis
   erkennt, geht an keine KI und steht unter „Dokumente bestätigen“, bis du es mit „Passt“ in die Unterlagen legst;
   „Ordner einlesen …“ nimmt einen ganzen Ordner samt Unterordnern. Die Seite **Unterlagen** zeigt links einen Baum je
   Objekt (Haus allgemein, Wohnungen, Mietverhältnisse, Ausstattung, Schäden, Meldungen, Arbeiten und eigene Ordner), rechts den
   Inhalt; ein Schaden oder eine Meldung, die ein Mietverhältnis betrifft, steht zusätzlich im Ordner des Mieters, ebenso
   unter „Forderungen“ jede Forderung gegen ihn mit Betrag, Grund und Stand. Mietverträge, Protokolle, Schreiben, Fotos und Notizen legst du dort oder in der Akte eines Mietverhältnisses
   ab (ein Klick auf den Namen des Mieters öffnet sie, auch in den Berichten; ein Klick auf den Namen der Wohnung öffnet deren Akte mit Mietern,
   Zählern, Ausstattung und Verlauf; „Akte öffnen“ auf der Karte „Objekt“ zeigt dasselbe für das ganze Haus). Jedes Dokument und jeder Beleg bekommt eine feste Belegnummer;
   Verträge, Versicherung oder Kaufvertrag „Gilt dauerhaft“ stehen in jedem Jahr, in dem sie gelten. Die Ansichten „Nach
   Jahr“ und „Nach Art“ gelten über alle Objekte; ihre Listen sortierst du über die Spaltenköpfe, ab zehn Einträgen
   filterst du nach Art, und die Suche oben links gilt allen Ordnern. Jeder Ordner und jede Ansicht geht „Als ZIP“ mit
   Inhaltsverzeichnis an den Steuerberater; „Belege für die Steuer“ nimmt auf Wunsch die Verträge mit. Abgeschlossene
   Abrechnungen, versendete Mieterhöhungen und abgelegte Briefe stehen als Eintrag „von Mietfuchs“ beim Mietverhältnis. Die Sicht „Kann
   weg“ nennt Ordner früherer Mieter, deren Fristen abgelaufen sind; gelöscht wird nur auf deinen Wunsch, und Gelöschtes
   liegt zwölf Monate im Papierkorb. Ein Dokument ist nie ein Beleg der Kosten. Was zur Aufbewahrung gilt, erklärt das
   Lexikon unter „Dokumente und Aufbewahrung“.
4. **Zähler**: Zähler (Haupt- und Wohnungszähler, auch Wärme- und Warmwasserzähler und
   Heizkostenverteiler) mit Ablesungen: Jahresablesung, Zwischenablesung beim Mieterwechsel
   (exakte Aufteilung), Zählerwechsel (Endstand alt + Startstand neu) mit Plausibilitätswarnung
   bei negativem Verbrauch. Einen Wechsel berichtigst du mit „Bearbeiten“; löschen oder abhaken lässt er sich nur, wenn du
   bestätigst, dass gar kein Zähler getauscht wurde, und die Stände dazu passen. Gibst du einer anderen Ablesung ein Datum auf der
   anderen Seite eines Wechsels, fragt Mietfuchs nach, ob ihr Stand zu diesem Zähler gehört. Mietfuchs warnt vor abgelaufener Eichfrist und nennt bei Geräten, die
   aus der Ferne ablesbar sein müssen, die Kürzung nach der Heizkostenverordnung. Ein Zähler ohne
   Wohnung misst das ganze Haus (Hauptzähler) oder einen Teil davon, etwa den Allgemeinstrom oder den
   Garten. Einen Stand, den du nicht ablesen konntest, kennzeichnest du als „geschätzt“ mit Begründung;
   gerechnet wird mit ihm wie mit einem abgelesenen, und die Abrechnung nennt die Schätzung beim Mieter.
   Führst du die Stände in einer Tabelle, liest „Zählerstände einlesen“ sie aus einer CSV-Datei ein
   (Spalten Zählernummer, Zähler, Wohnung, Datum, Stand, bei zwei Tarifen dazu „Stand NT“, dann ist „Stand“ der Stand HT;
   eine Vorlage gibt es im Fenster): Eine Vorschau
   zeigt je Zeile, was geschieht, schon erfasste Stände werden übersprungen, Zeilen in einem
   abgeschlossenen Zeitraum abgelehnt, und im Verlauf nimmst du das Einlesen in einem Schritt zurück.
   Zum Jahresende trägst du die Stände aller Zähler eines Objekts mit „Stände zu einem Stichtag erfassen“ in einem
   Fenster ein: ein Datum für alle, leere Felder bleiben ohne Stand, gespeichert wird alles oder nichts, und
   „Rückgängig …“ nimmt genau diesen Lauf zurück.
   Mit einer eingerichteten KI liest „Aus PDF oder Bild lesen (KI)“ im selben Fenster auch eine
   Ableseliste als PDF oder Foto: Die KI schreibt je Zeile Zählernummer, Datum und Stand ab, eine
   Zeile, deren Stand oder Nummer nicht genau so in der gelesenen Zeile (bei einem PDF mit Text auch
   im Text der Seite) steht oder deren Stand zu einem anderen Datum der Zeile gehört (Vorjahresstand), lässt
   Mietfuchs mit Grund weg, mehrere mögliche Stände in einer Zeile werden eine Rückfrage, und danach zeigt dieselbe Vorschau jeden
   Stand neben dem Text der Datei, bei einem Foto neben der Zeile, wie die KI sie gelesen hat. Stehen
   viele Zähler auf der Liste, die es im Objekt nicht gibt (etwa die eines anderen Hauses), nimmt „Alle N offenen Zähler
   nicht einlesen“ sie auf einmal heraus; eine getroffene Wahl bleibt.
   Am Stromzähler trägst du, wenn du magst, die **Marktlokation** ein, die elfstellige Nummer der Verbrauchsstelle von der
   Stromrechnung. Stimmen Länge oder Prüfziffer nicht, steht ein Hinweis am Feld, speichern geht trotzdem. Sie bleibt beim
   Zählerwechsel, fällt weg, wenn du die Sparte änderst, und hat keine Wirkung auf Verbrauch und Abrechnung.
   Zeigt ein Stromzähler zwei Stände, HT und NT, wählst du im Formular des Zählers **zwei Tarife**: Jede Ablesung fragt dann
   beide ab, Mietfuchs zeigt den Verbrauch je Tarif und verteilt die Summe. Getrennte Preise je Tarif rechnet es nicht. Wurde ein
   Zähler mit einem Tarif getauscht, stellt ihn der Zählerwechsel um. Hast du bisher nur HT abgelesen, sagst du das beim Umstellen
   und trägst den Stand NT zur letzten Ablesung nach; bis dahin zählt HT, danach die Summe. Zählt deshalb in einem
   Abrechnungszeitraum nur HT, warnt die Abrechnung. Kennst du den Stand NT vom Beginn, etwa von der Stromrechnung, trägst du ihn an
   den Ablesungen vor der Umstellung mit „Bearbeiten“ nach, die letzte zuerst; HT und NT zählen dann schon ab dort. Die Umstellung
   selbst lässt sich erst löschen, wenn es keine späteren Stände mit NT mehr gibt. Stehen am Zähler Kennzahlen: 1.8.1 und
   1.8.2 sind die beiden Tarife, welcher davon HT ist, unterscheidet sich je Netzbetreiber und steht auf deiner Stromrechnung.
   1.8.0 ist die Summe und gehört in keines der Felder. Verteilt wird die Summe; wichtig ist, die Tarife immer gleich zuzuordnen. Hast du HT und NT als zwei Zähler angelegt, kann es so
   bleiben: Verteilt wird gleich.
   Die Liste der Zähler sortierst du über die Spaltenköpfe (der Verbrauch innerhalb der Sparte), ab zehn Zählern mit
   Suche und Filter nach Sparte.
5. **Heizkosten** (sobald eine Heizanlage angelegt ist): Rechnungen des Versorgers als Lieferungen,
   bei Öl, Flüssiggas, Pellets, Holz und Kohle mit Vorrat; die eigene Heizkostenabrechnung nach
   §§ 7 bis 9 HeizkostenV (Grund- und Verbrauchskosten, Warmwasseranteil gemessen oder nach
   Formel, Mieterwechsel nach Gradtagen, Schätzung nach § 9a) oder die Übernahme der fertigen
   Abrechnung eines Messdienstes, auf Wunsch per KI ausgelesen; die **CO₂-Kosten** nach dem
   Stufenmodell des CO2KostAufG, entweder laut Messdienst oder selbst aus den Lieferungen
   berechnet, samt Ausdruck der Angaben für den Messdienst und Erstattung an Mieter, die selbst
   heizen. Der Betriebsstrom der Heizung lässt sich aus dem Allgemeinstrom herausrechnen.
6. **Abrechnung**: Pro Mieter die fertige Abrechnung mit Kostenaufstellung, Umlageschlüssel,
   Vorauszahlungen, Saldo, Zahlungsaufforderung (Vermieter, IBAN und Frist aus den Einstellungen
   oder abweichend am Objekt),
   §35a-Bescheinigung (je Art der Arbeitskosten mit Zwischensumme) und Vorschlag zur Vorauszahlungsanpassung (§560 BGB). In der Vorlage des Anschreibens (für alle
   Objekte und abweichend je Objekt) legst du fest, ob der Brief Erhöhungen und Senkungen überhaupt vorschlägt, ab
   welchem Betrag im Monat jeweils und auf welchen Schritt der Vorschlag gerundet wird (1, 5, 10, 20 oder 50 €); darunter
   kündigt er keine Anpassung an. Maßgeblich ist der gerundete Vorschlag; brächte das Runden ihn auf 0 € oder über die
   bisherige Vorauszahlung hinweg, bleibt er auf volle Euro gerundet; landet er genau auf ihr, kündigt der Brief nichts an. Die Tabelle der Abrechnung und „Ergebnis je Mieter“
   nennen den Grund, wenn die Vorlage zurückhält. § 560 Abs. 4 BGB sagt „kann“: Anpassen ist ein Recht, keine Pflicht. Ohne Angabe
   schlägt er jede Änderung vor, auf volle Euro gerundet; eine Wahl am einzelnen Mieter geht immer vor. Hast du viele kleine Rechnungen derselben
   Kostenart, fasst der Schalter **„Positionen gleicher Kostenart in der Abrechnung zusammenfassen“** am Objekt sie in
   der Aufstellung zu einer Zeile zusammen, wenn Umlageschlüssel und Verteilung gleich sind (BGH VIII ZR 93/15, Rn. 17
   und 21); „Sonstige Betriebskosten“, Heizung und Warmwasser, Abzüge und Gutschriften sowie Rechnungen für einen
   anderen Leistungszeitraum bleiben eigene Zeilen, der Rechenweg nennt jede Rechnung. Bei einer Nachzahlung
   auf Wunsch ein QR-Code zum Bezahlen (EPC-QR-Code für die Banking-App, Verwendungszweck in der
   Vorlage des Anschreibens einstellbar). Ist das Mietverhältnis beendet (im abgerechneten Zeitraum oder vor dem
   Tag des Briefs), steht bei einem Guthaben der Baustein „Guthaben nach dem Auszug“: Er kündigt die Überweisung an,
   statt die Verrechnung mit der nächsten Mietzahlung; ist beim Mietverhältnis eine IBAN hinterlegt, nennt er deren
   letzte vier Stellen und bittet nur um Nachricht bei einem anderen Konto, sonst bittet er um die Bankverbindung. Liegt
   laut den Buchungen unter „Mehr“ bei „Kaution führen“ noch eine Kaution in Geld bei dir (Stand über 0, ohne Buchungen der Stand „erhalten“ oder
   „teilweise“; nicht bei verpfändetem Sparbuch, Bürgschaft oder einem Ende am oder nach dem Übergang eines verkauften
   Objekts), steht im Ergebnis des Anschreibens dazu „Über Ihre
   Kaution wird gesondert abgerechnet.“ (Platzhalter `{Kaution}`); zu Verrechnung oder Einbehalt sagt der Brief nichts. Ein Umzug in eine andere Wohnung
   desselben Objekts (neues Mietverhältnis mit demselben Namen, das am Tag des Briefs läuft) zählt nicht als Auszug.
   Zahlt ein Mieter per Lastschrift (beim Mietverhältnis **„Zahlungsweg“** „Lastschrift (SEPA-Mandat)“, Voreinstellung
   „Überweisung“), steht bei einer Nachzahlung der Baustein „Nachzahlung bei Lastschrift“: Er kündigt den Einzug mit
   Betrag und Tag an (`{Einzugstag}`: Datum des Briefs plus Zahlungsfrist oder die Tage aus der Vorlage, mindestens 14 Tage) und nennt mit hinterlegter
   IBAN deren letzte vier Stellen (`{Einzugskonto}`); ein QR-Code zum Bezahlen entfällt, der Ergebniskasten nennt den Tag
   des Einzugs. Die Abrechnung ist so die Vorabankündigung, die nach dem SEPA-Regelwerk (EPC016-06, PT-04.02) spätestens
   14 Kalendertage vor dem Einzug hinausgehen muss, sofern nichts anderes vereinbart ist; fällig wird die Nachzahlung mit
   Zugang der Abrechnung (BGH VIII ZR 261/07). Der Tag rechnet ab dem Datum des Briefs: Verschick ihn an diesem Tag oder
   trag das Versanddatum ein. Einziehen darfst du nur, wenn das Mandat die Nachzahlung umfasst. Ein eigener Text zur
   Nachzahlung gilt bei Lastschrift nicht; „Zu prüfen“ sagt es. Ein Guthaben steht wie bisher im Baustein „Guthaben“
   (erstattet oder mit der nächsten Mietzahlung verrechnet, bei Lastschrift also im nächsten Monat weniger eingezogen).
   **Termine im Anschreiben** ([#1038](https://github.com/speedone/mietfuchs/issues/1038)): In der Vorlage des
   Anschreibens (für alle Objekte oder ein Objekt) legst du unter „Termine im Anschreiben“ fest, nach wie vielen Tagen ab
   dem Datum des Briefs ein Guthaben erstattet und eine Nachzahlung per Lastschrift eingezogen wird (mindestens 14 Tage)
   und ab welchem Monat nach dem Brief die neue Vorauszahlung gilt (Vorgabe: übernächster Monat; die Wahl beim Mieter geht
   vor, nie ein Monat im abgerechneten Zeitraum). Mit den Platzhaltern `{Zahlungstag}` (Nachzahlung, Datum des Briefs plus
   Zahlungsfrist) und `{Erstattungstag}` (Guthaben) steht statt der Frist in Tagen ein Datum im Brief; nennt der Text der
   Nachzahlung `{Zahlungstag}`, sagt auch der Ergebniskasten „bis zum …“. Fällig werden Nachzahlung und Guthaben mit dem
   Zugang (BGH VIII ZR 261/07); ein Datum im Brief ist ein Zahlungsziel und setzt ohne Mahnung nicht in Verzug (BGH
   III ZR 91/07). Ohne Angabe bleibt alles wie bisher. Stellt Mietfuchs eine Rechnung mit Umsatzsteuer aus, nennt sie bei
   `{Zahlungstag}` dasselbe Zahlungsziel: zahlbar bis zu dem Tag, den das Anschreiben nennt, so viele Tage nach seinem
   Datum ([#1049](https://github.com/speedone/mietfuchs/issues/1049)). Ein Datum steht in der Rechnung nicht, weil das
   Datum des Briefs beim Ausstellen noch nicht feststeht. Liegt der Monat der neuen Vorauszahlung hinter dem Ende des
   folgenden Abrechnungszeitraums (ab dem dritten Monat danach), weisen das Fenster „Anschreiben bearbeiten“ und „In die Staffel
   übernehmen“ darauf hin ([#1050](https://github.com/speedone/mietfuchs/issues/1050)): Die nächste Abrechnung kann
   dann schon eine eigene Anpassung ab einem früheren Monat ankündigen, und ab dem späteren Monat stünde wieder der
   ältere Betrag in der Staffel. Gesperrt wird der Monat nicht, denn § 560 Abs. 4 BGB nennt keinen spätesten Monat;
   maßgeblich sind die zu erwartenden Kosten, Ausgangspunkt die jeweils letzte Abrechnung (BGH VIII ZR 294/10, Rn. 12
   und 15).
   Schuldet ein Mieter mit Guthaben noch Grundmiete fälliger Monate, kannst du das Guthaben **aufrechnen**, statt es
   auszuzahlen ([#1013](https://github.com/speedone/mietfuchs/issues/1013)): in seiner Vorschau unter „Anschreiben
   bearbeiten“ mit „Guthaben mit offener Grundmiete aufrechnen“, nie vorgewählt und erst nach der Bestätigung, dass er
   weder Bürgergeld noch Sozialhilfe für die Unterkunft bezieht (§ 394 BGB). Aufgerechnet wird nur gegen Grundmiete,
   nie gegen Vorauszahlungen, die älteste zuerst; der Brief nennt Monate, Beträge und den Rest (Platzhalter
   `{Aufrechnung}` und `{AufrechnungRest}`). Mit dem Versanddatum bucht Mietfuchs die Aufrechnung im Mietkonto: Miete des
   Monats und Erstattung des Guthabens, zusammen 0,00 €. Ist ein Monat bis dahin bezahlt, fragt es nach und bucht nur,
   was noch offen ist; ohne Versanddatum oder nach dem Wiederöffnen entfallen beide Buchungen. Für die Steuer zählt
   beides im Jahr des Versands. Einwände des Mieters, etwa eine Minderung, kennt Mietfuchs nicht; das Lexikon unter
   „Guthaben mit Aufrechnung“ erklärt die Lage.
   Endet das Mietverhältnis vor dem Monat, ab dem die neue Vorauszahlung gelten soll, kündigt das Anschreiben keine
   Anpassung an, auch keinen eigenen Betrag; als bisherige Vorauszahlung nennt es die Rate im Monat vor der neuen.
   Hast du beim Mieter selbst einen eigenen Text zum Guthaben, gilt er auch nach dem Auszug; einen eigenen Text in der
   Vorlage oder am Objekt nennen das Fenster „Anschreiben bearbeiten“ und die Hinweise der Seite, denn er gilt dort nicht. Dazu eine
   Erinnerung an die 12-Monats-Abrechnungsfrist (§556 BGB). Über „Drucken / PDF“ speichern.
   **Im Programmfenster** gibt es im Fenster „Drucken“ dazu „Alle als PDF speichern …“: Du wählst einmal einen Ordner,
   und Mietfuchs speichert ohne Druckdialog je Mieter eine Datei, etwa `2025_Betriebskosten_WE01_Anna Müller.pdf`
   (bei der Heizkostenabrechnung `…_Heizkosten_…`), mit demselben Aufbau wie der Druck (Briefpapier, Belegkopien,
   „Seite x von y“ je Datei ohne Briefpapier). Bei gleichem
   Namen hängt es eine Nummer an; gibt es Dateien im Ordner schon, fragt es einmal, ob es sie ersetzen, überspringen
   oder abbrechen soll. Für einen gewählten Mieter speichert „Als PDF speichern …“ eine Datei mit vorbelegtem Namen.
   Während des Laufs steht der Fortschritt da („3 von 12“), „Speichern abbrechen“ hält vor der nächsten Datei an. An die
   Unterlagen des Mietverhältnisses legt das die Dateien nicht; dafür gibt es dort „PDF dazulegen …“. Im Browser bleibt
   es beim Druckdialog. Genauso speicherst du im Programmfenster die getrennte Heizkostenabrechnung, das Schreiben zur
   Mieterhöhung (nach „Gruppe bilden“ alle auf einmal, je Mieter eine Datei), die Aufstellung zum Auszug und das
   Schreiben zur Freigabe der Kaution, Mietkonto-Auszug und Stand des Mietverhältnisses, Zahlungserinnerungen, das
   Schreiben zur Forderung und die Ratenvereinbarung; der Knopf steht dort neben „Drucken“. Listen und Berichte speicherst
   du mit „Als PDF …“ neben „Drucken“ ([#1017](https://github.com/speedone/mietfuchs/issues/1017),
   [#1150](https://github.com/speedone/mietfuchs/issues/1150)).
   Der Bericht **„Ergebnis je Mieter“** (Seite „Berichte“; an der Karte „Abrechnungen je Mieter“ führt „Ergebnis je Mieter
   ansehen“ hin, bei mehreren Objekten öffnet „Ergebnis aller Objekte ansehen“ unter „Mehr“ denselben Bericht gleich für alle) ist
   eine Liste, je Mietverhältnis mit Guthaben oder Nachzahlung, bisheriger und neuer Vorauszahlung je Monat laut
   Anschreiben, mit Summen am Ende (je Objekt und insgesamt). Sie zeigt die Zahlen der Abrechnung, bei einer
   abgeschlossenen den eingefrorenen Stand, und nennt je Objekt, ob sie Entwurf, abgeschlossen oder versendet ist. Du
   druckst sie auf A4 (Kopf mit Vermieter, Objekt, Abrechnungsjahr und Stand) oder lädst sie als CSV für eine
   Tabellenkalkulation. Mit **„Filter“** beschränkst du sie etwa auf Guthaben, auf Nachzahlungen oder auf
   Entwürfe, mit eigener Summe und dem Betrag, der fehlt; Druck und Datei zeigen dann dasselbe; die Spalten der Datei stehen in [Daten & Backup](daten-backup.md#exporte-und-ihre-form).
   Oben auf der Seite steht unter „Zu prüfen“, was die Abrechnung falsch machen würde (Fehler und Warnungen), darunter das
   Ergebnis je Mieter und danach die Hinweise. Jeder Hinweis nennt offen den Befund und was zu tun ist; die Begründung mit
   ihren Fundstellen steht eingeklappt unter „Mehr dazu“. Ebenso gegliedert sind die Hinweise zur Umsatzsteuer und die
   Rückfrage beim Abschließen; schon abgeschlossene Abrechnungen zeigen ihre Hinweise wie bisher
   ([#1014](https://github.com/speedone/mietfuchs/issues/1014)).
   Nimmt ein Fehler Kosten aus der Verteilung (etwa ein Heizkostenverteiler ohne Bewertungsfaktor), stehen sie beim
   Vermieter, und aus den Vorauszahlungen entstünde ein scheinbares Guthaben. Solange die Abrechnung offen ist, steht
   das Ergebnis je Mieter dann als „unvollständig“ da, das Anschreiben nennt statt Guthaben oder Nachzahlung und
   neuer Vorauszahlung einen vorläufigen Stand, und Drucken wie Abschließen fragen vorher und nennen den Betrag, der
   nicht verteilt ist. Beide Rückfragen und ein Hinweis unter „Zu prüfen“ nennen dazu die Abrechnungsfrist mit Datum:
   Was bis dahin nicht abgerechnet ist, lässt sich danach in der Regel nicht mehr nachfordern (§ 556 Abs. 3 BGB, BGH
   VIII ZR 190/06), außer die Verspätung ist nicht zu vertreten.
   Vor dem Versand wird die Abrechnung **abgeschlossen** und damit eingefroren; ändert sich danach
   etwas, zeigt Mietfuchs die Abweichung je Mieter, und frühere Abschlüsse bleiben im Verlauf. Dabei steht der Grund:
   Du hast seitdem Angaben geändert, eine neuere Version von Mietfuchs rechnet anders, oder beides. Reicht der Verlauf
   nicht lückenlos bis zum Abschluss zurück (er hält zwölf Monate, und das Einspielen eines Backups unterbricht ihn) oder wurde seitdem sehr viel geändert, sagt
   Mietfuchs, dass sich der Grund nicht feststellen lässt. Rechnet nur Mietfuchs anders, brauchst du deswegen keine
   Nachberechnung; ein einzelner Cent aus dem Runden ist nur ein Hinweis
   ([#1373](https://github.com/speedone/mietfuchs/issues/1373)). Ist sie
   an die Mieter gegangen, hältst du das mit „Als versendet markieren“ und dem Datum des Versands fest;
   ein Datum nach heute oder vor dem Ende des Abrechnungszeitraums nimmt Mietfuchs nicht an.
   Ging die Abrechnung an einen Mieter an einem anderen Tag oder noch gar nicht, trägst du das mit „Versand …“ in seiner
   Zeile ein, auf Wunsch mit dem Weg der Zustellung. Die Fristen laufen je Mieter: Solange einer ohne Versanddatum ist,
   bleibt die Abrechnungsfrist offen, und das Cockpit nennt ihn. Für die Frist zählt der Zugang beim Mieter; den kennt
   Mietfuchs nicht, das Versanddatum ist nur eine Näherung.
   Steht beim Abschließen noch eine Rechnung aus, etwa der Grundsteuerbescheid, wählst du in der Rückfrage die Kostenart
   unter „Eine Rechnung steht noch aus?“. Das Anschreiben behält sie dann ausdrücklich vor. Kommt die Rechnung, erfasst du
   sie bei den Kosten dieses Zeitraums und legst auf der Seite Abrechnung in der Karte „Nachberechnung“ die Nachberechnung
   an: Sie enthält je Mieter nur den Unterschied bei den vorbehaltenen Kostenarten, mit eigenem Schreiben; die versandte
   Abrechnung bleibt, wie sie ist. Nachzahlung oder Guthaben stehen als eigener Posten im Mietkonto. Nach Ablauf der
   Abrechnungsfrist gibt Mietfuchs von sich aus nur Guthaben weiter; eine Nachzahlung forderst du nur, wenn du die
   Verspätung nicht zu vertreten hast, im Regelfall innerhalb von drei Monaten nach Eingang der Unterlagen (§ 556 Abs. 3
   Satz 3 BGB, BGH VIII ZR 220/05). Lagen sie dir noch vor Ablauf der Frist vor, gelten die drei Monate nicht. Hast du
   eine Schätzung gelöscht und die Rechnung neu erfasst, bestätigst du nach der Frist, dass beide dieselbe Leistung betreffen;
   sonst bleibt die neue Position außen vor. Für eine getrennte Heizkostenabrechnung und für Mieter mit Umsatzsteuer gibt es
   keine Nachberechnung; dort öffnest du die Abrechnung wieder und versendest eine berichtigte
   ([#1021](https://github.com/speedone/mietfuchs/issues/1021)).
   Widerspricht ein Mieter der Abrechnung, trägst du es unter „Mehr“ mit „Einwendung eintragen“ ein: Tag des Eingangs,
   offen oder erledigt, Notiz. Danach steht die Karte „Einwendungen“ auf der Seite, und das Cockpit nennt jede offene.
   Bekam der Mieter eine berichtigte Fassung, zählt die, die am Tag des Eingangs schon versendet war. Eine Einwendung nach
   dem Ende der Einwendungsfrist nimmt Mietfuchs genauso auf, nennt sie „vermutlich verspätet“ und weist auf § 556 Abs. 3
   Satz 6 BGB hin; fällt das Ende auf ein Wochenende oder einen Feiertag, erst nach dem nächsten Werktag. Ob sie berechtigt ist, entscheidest du; an den Beträgen ändert der Eintrag nichts.
   Die Rückfrage beim Abschließen nennt Zahl und Titel der Warnungen, die noch unter „Zu prüfen“ stehen; Fehler, die
   eine Zahl falsch machen, fragen wie bisher eigens nach. Nach dem Abschluss gibt es zwei Stände: den eingefrorenen
   (was die Mieter bekommen haben) und die heutige Rechnung. Kosten (Positionen, Überblick & Vorjahr), Steuer, Zähler, Mietkonto, Cockpit
   und das Buchen aus dem Beleg sagen deshalb, welchen Stand sie zeigen (abgeschlossen am …, versendet am …), um wie viel
   die heutige Rechnung je Mieter abweicht, und führen mit einem Knopf zur Seite Abrechnung. „Wieder öffnen …“ sagt
   vorher, was es bedeutet: Bei einer versendeten Abrechnung ist eine neue Fassung eine berichtigte Abrechnung, und soll
   sie mehr nachfordern, muss sie bis zum Ende der Frist zugehen (§ 556 Abs. 3 BGB). Das Cockpit nennt nach dem Versand,
   was noch zu tun ist: die angekündigte Vorauszahlung in die Staffel übernehmen und offene Nachzahlungen und Guthaben
   (aus den offenen Posten der Abrechnung, samt getrennter Heizkosten) buchen, danach „Weiter mit“ dem nächsten
   Zeitraum. Was nur ein wieder geöffneter Stand ändern könnte (Plausibilität, Hinweise der Berechnung) und die Belege
   für die Einsicht stehen dort nur noch als Hilfe. Den Monat einer übernommenen Vorauszahlung merkt sich Mietfuchs
   samt Betrag; nach dem Wiederöffnen nennt der Brief weiter diesen Monat, solange er denselben Betrag ankündigt und die
   Stufe in der Staffel steht. Ergibt die Abrechnung danach einen anderen Betrag, nennt der Brief einen neuen Monat
   (eine Erhöhung wirkt nie rückwirkend), und „Zu prüfen“ sagt es mit beiden Beträgen. Schließt du neu ab und
   wiederholt das Schreiben die schon zugestellte Anpassung, fragt Mietfuchs beim Versand nicht nach dem Monat.
7. **Mietkonto** (Reiter Zahlungen, Kontoauszug und Kautionen): Welche Monate sind bezahlt? Die Kaltmiete wird (wie die Vorauszahlung) als
   Staffel geführt; **Soll = Bruttomiete = Kaltmiete + NK-Vorauszahlung**. Trag die Kaltmiete ab dem Beginn der Mietzeit ein,
   ohne vereinbarte Kaltmiete mit 0 €: Fehlt sie für einen Teil, kann ein Rückstand verdeckt sein, und Mietfuchs nennt nur,
   wie viel etwa mehr offen sein kann ([#1297](https://github.com/speedone/mietfuchs/issues/1297)). Erfasste
   Zahlungseingänge füllen die Monate der Reihe nach, ein Monatsraster zeigt *bezahlt /
   teilweise / offen*, dazu Brutto/Netto-Aufschlüsselung und fällige Rückstände je Mieter. Ein Monat zählt als
   Rückstand erst ab dem Tag nach dem spätesten erwarteten Eingang der Miete: Fälligkeitstag nach der Regel am
   Mietverhältnis (ohne Angabe wie im Gesetz: zu Beginn, spätestens am dritten Werktag; bei Mietverhältnissen, die
   schon am 01.09.2001 bestanden, nach Ablauf des Monats) und den Feiertagen am Ort, dazu vier Bankgeschäftstage für
   Überweisung und Buchung. Jede Karte sagt „fällig am …“, „fällig seit …, Eingang erwartet bis …“ oder rot „offen
   seit …“. Die Feiertage stehen je Land mit Fundstelle im Rechtsregister; die Gesetze von Bremen und Hamburg sind
   nicht amtlich abrufbar, ihre Listen sind deshalb mit einer amtlichen Übersicht und zwei unabhängigen Feiertagslisten
   abgeglichen. Zeigt das Mietkonto einen
   Rückstand, weist die Abrechnung darauf hin, denn maßgeblich ist, was tatsächlich gezahlt wurde (BGH VIII ZR 240/10,
   Rn. 16). Sind Vorauszahlungen des abgerechneten Zeitraums offen und ist keine gezahlte Summe eingetragen, fragt das
   Abschließen je Mieter, ob die Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen ansetzt, mit beiden
   Beträgen, ob Guthaben oder Nachzahlung. „Gezahlte ansetzen“ trägt die gezahlte Summe im selben Schritt wie den
   Abschluss ein (wie „✎ anpassen“), der offene Betrag steckt dann im Ergebnis. Wer bei den vereinbarten bleibt, dem fehlt
   die Differenz in der Abrechnung: Nach Abrechnungsreife lassen sich rückständige Vorauszahlungen nicht mehr einzeln
   verlangen, nur noch der Saldo (BGH VIII ZR 258/09, Rn. 22); das Mietkonto führt sie nach dem Versand als nicht mehr
   einzeln zu fordern. In beiden Fällen fordert Mietfuchs den Betrag nie doppelt.
   Gehen die Mieten pünktlich und in voller Höhe ein, erfasst „Monate als bezahlt erfassen …“ alle offenen, schon fälligen Monate bis
   zu einem gewählten Monat in einem Schritt, auch rückwirkend: je Monat eine Zahlung über den offenen Rest, für diesen
   Monat und am Fälligkeitstag, nach einer Vorschau. Danach steht „Rückgängig …“ für genau diesen Lauf. Monate vor der ersten erfassten Zahlung eines Mieters, die spätere
   Überweisungen getilgt haben, lässt es aus; wurde die Miete damals bar oder über ein anderes Konto bezahlt und nur
   nicht erfasst, nimmt das Häkchen „Auch Monate vor der ersten erfassten Zahlung anlegen“ sie mit. Ein Klick auf einen offenen Monat belegt die einzelne Zahlung
   ebenso vor; ein Klick auf einen bezahlten Monat hebt seine Zahlungen in „Zahlungseingänge“ hervor. Die Zahlungseingänge sortierst du über die Spaltenköpfe, ab zehn Zahlungen mit Suche und Filter nach Art; eine Zahlung mit ungespeicherter Änderung bleibt bei jeder Suche zu sehen.
   **Aus einer Tabelle** ([#1024](https://github.com/speedone/mietfuchs/issues/1024)): „Zahlungen einlesen“ übernimmt frühere
   Zahlungen aus einer CSV-Datei in das gewählte Objekt, je Zeile eine. Nötig sind Datum und Betrag, dazu Mieter oder Wohnung;
   Zahlungsart (Miete, Kaution, Abrechnung), „Für Monat“ und Verwendungszweck gehen mit. Zugeordnet wird nur ein voller Name, der zu
   genau einem Mietverhältnis passt. Bei gleichem Namen, früheren Mietern derselben Wohnung, einem Teil des Namens oder einem von
   mehreren Mietern im Vertrag wählst du einmal je Angabe, auf Wunsch „nach dem Datum“. Ein Monat aus der Spalte „Für Monat“ gilt, einer
   im Verwendungszweck nur, wenn du es wählst. Eine Kaution wird Kautionsbuchung, mit Minus eine Rückzahlung, und nie mehr als
   eingegangen ist. Eine Zahlung mit Minus, nach dem Auszug, vor dem Einzug, in der Zukunft oder für Monate, die ein anderes Programm
   führt, bestätigst du einzeln; ebenso, was in den Tagen darum mit gleichem Betrag schon erfasst oder aus dem Kontoauszug gebucht ist, auch auf
   Miete und Kaution aufgeteilt. Zahlungen
   auf sonstige Forderungen erfasst du weiter mit „+ Zahlung anlegen“. Das Mietkonto beginnt mit der ersten erfassten Miete des
   Objekts: Liest du ältere Zahlungen ein, lies die aller Mieter ein, sonst stehen die Monate der übrigen als offen da. Die Vorschau sagt es.
   „Auszug, Stand oder Erinnerung drucken …“ an der Karte eines Mieters druckt einen Brief nur an ihn,
   mit Absender, Logo und Briefpapier wie die Abrechnung: den **Auszug** des Jahres (je Monat Soll, angerechnete
   Zahlungen mit Datum und offener Betrag, darunter Nachzahlungen und Guthaben aus Abrechnungen) oder eine
   **Zahlungserinnerung** mit den offenen Monaten, ihrer Fälligkeit, der Summe, deiner Bankverbindung, einem Tag, bis
   zu dem gezahlt werden soll, und auf Wunsch dem QR-Code zum Bezahlen. Die Zahlen sind die des Mietkontos: im laufenden
   Jahr am Tag des Drucks, für ein vergangenes Jahr zum 31.12. wie auf der Seite; Zahlungen nach dem 31.12. auf einen
   Monat des Jahres stehen mit ihrem Tag und dem Zusatz „nach dem 31.12.“ dabei, eine Verrechnung mit der Kaution mit
   „aus der Kaution“. Gespeichert wird nichts. Die Erinnerung bittet sachlich um Zahlung, mit einem freien Absatz von dir; sie nennt
   keine Folgen (Verzug, Zinsen, Kündigung), denn ob ein Mieter in Verzug ist, prüft Mietfuchs nicht. Mahnstufen und
   einen Versand gibt es nicht.
   **Eigene Texte** ([#1225](https://github.com/speedone/mietfuchs/issues/1225)): In den Zahlungserinnerungen zu Miete, Nachzahlung und
   Forderung und im Schreiben zur Forderung formulierst du Betreff, Anrede, einen Absatz am Anfang, Verwendungszweck, Schluss und
   Gruß selbst, mit Platzhaltern wie `{Mieter}`, `{Betrag}` oder `{ZahlenBis}`. Die Vorlage für alle Objekte steht in den
   Einstellungen unter „Vorlagen für Schreiben“; im Druckfenster unter „Texte des Schreibens ändern“ weichst du für einen Druck
   ab oder speicherst die Texte für dieses Objekt. Tabelle, Beträge, Zahlungsziel und Bankverbindung bleiben, wie Mietfuchs sie
   schreibt. Der eigene Verwendungszweck gilt für Text und QR-Code und hat höchstens 140 Zeichen. Nur an
   einem unveränderten `{Zweck}` erkennt der Kontoauszug, zu welcher Nachzahlung oder Forderung gezahlt wurde; schreibst du ihn um,
   ordnest du die Zahlung dort selbst zu. Ob deine Worte eine Mahnung sind, prüft Mietfuchs
   nicht.
   **Freie Briefe** ([#1226](https://github.com/speedone/mietfuchs/issues/1226)): „Brief schreiben …“ am Mietverhältnis unter „Mehr“
   oder in der Akte des Mieters öffnet einen Brief mit deinem Absender, seiner Anschrift und Anrede; Betreff und Text schreibst
   du selbst, mit `{Name}`, `{Wohnung}`, `{Objekt}` und `{Datum}`. Fehlt etwas, etwa die neue Anschrift nach dem Auszug, steht es
   vor dem Druck da. Einen Text, den du öfter brauchst, speicherst du als Vorlage für alle Objekte. Alle
   Vorlagen, auch die für Dienstleister, legst du in den Einstellungen unter „Vorlagen für Schreiben“ an und änderst,
   kopierst oder löschst sie dort ([#1309](https://github.com/speedone/mietfuchs/issues/1309)). Mit dem Haken „In den
   Unterlagen des Mieters ablegen“ liegt der Brief beim Drucken dort; „Brief öffnen“ zeigt ihn wieder, so wie er gedruckt wurde.
   Für eine Mitteilung an alle, etwa einen Termin im Haus, schreibst du über „Brief an mehrere Mieter …“ (Reiter „Mietverhältnisse“)
   einen Text für viele ([#1227](https://github.com/speedone/mietfuchs/issues/1227)): „Ganzes Objekt“ wählt alle, die gerade
   dort wohnen, wer neben der Wohnung eine Garage mietet, bekommt nur einen Brief. Gedruckt wird je Mieter ein eigener Brief ab
   einer neuen Seite, im Programmfenster je Mieter eine PDF.
   Den Inhalt prüft Mietfuchs nicht. Eine Kündigung braucht die schriftliche Form (§ 568 Abs. 1 BGB), eine PDF per E-Mail genügt
   dafür nicht.
   Der Eintrag „Stand heute“ im selben Fenster druckt den **Stand des Mietverhältnisses**: eine Übersicht nur zu diesem Mietverhältnis
   mit Mietkonto, Ergebnissen der Abrechnungen, offenen Forderungen samt Raten und Kaution, etwa für den Mieter, deine Akte
   oder eine Kanzlei. Er gilt immer für heute, denn Forderungen, Raten und Kaution kennt Mietfuchs nur mit dem heutigen Stand.
   Die Beträge stehen getrennt und werden nicht miteinander verrechnet, die Kaution steht als Sicherheit da und nicht als Guthaben;
   nach dem Mietende sagt das Blatt, dass über sie gesondert abgerechnet wird. Eine Abrechnung, die du noch nicht als versendet
   markiert hast, steht als „noch nicht versandt“ da und nicht als offen.
   Daten anderer Mieter, deine Notizen und ein vorgemerkter Einbehalt fehlen. Führst du die Mieten in einem anderen Programm,
   sagt das Blatt es an der Stelle des Mietkontos; hast du im Objekt keine Miete erfasst, nennt es keinen Rückstand. Für einen
   früher ausgezogenen Mieter findest du „Stand drucken …“ unter „Mehr“ an seinem Eintrag in „Sonstige Forderungen“ und in „Nachzahlungen und Guthaben aus
   Abrechnungen“ und an „Offene Salden früherer Mietverhältnisse“.
   Eine erfasste Zahlung berichtigst du mit „✎ Bearbeiten“: Datum, Betrag, Notiz, Art und Monat laut Verwendungszweck lassen sich ändern, das Mietverhältnis nicht
   (falsch zugeordnet heißt löschen und neu anlegen). Ist die Zahlung einem Kontoumsatz zugeordnet, gelten Datum und
   Betrag der Bank; sie ändern sich erst, wenn du im Reiter „Kontoauszug“ die Zuordnung mit „Lösen …“ aufhebst. Eine
   Zahlung aus der Verrechnung der Kaution änderst du dort, wo sie entstand.
   Beginnt oder endet ein Mietverhältnis im Lauf eines Monats, setzen Mietkonto und Abrechnung
   Miete und Vorauszahlung dieses Monats nach Kalendertagen an (Einzug am 15.03. bei 150 €
   Vorauszahlung: 17 von 31 Tagen, 82,26 €); das ist eine Auslegung, ein Hinweis nennt den Betrag,
   und weicht das Gezahlte ab, trägst du es in der Abrechnung mit „✎ anpassen“ ein.
   Nach dem Abschluss steht das Ergebnis jeder Abrechnung unter „Nachzahlungen und Guthaben aus Abrechnungen“: je
   Mieter Nachzahlung oder Guthaben, was dazu als „Abrechnung“ gebucht ist, und der Stand offen oder beglichen. Gezählt
   werden Zahlungen der Art „Abrechnung“: Nennt der Mieter eine Abrechnung, wählst du sie an der Zahlung bei „Für
   Abrechnung“, sonst gleicht die Zahlung die älteste offene aus; eine Miete gleicht den Posten nie aus. Der Posten steht im abgerechneten Jahr, im Jahr des Versands und danach, solange er offen
   ist, auch für einen ausgezogenen Mieter. „Zahlung anlegen“ belegt Betrag und Art vor, ein Guthaben mit Minus. Wird die Abrechnung wieder
   geöffnet, zählt der Posten nicht, und gebuchte Zahlungen stehen als nicht zugeordnet da, bis du erneut abschließt.
   Zu einer offenen Nachzahlung druckt „Zahlungserinnerung drucken …“ einen sachlichen Brief: Nachzahlung, verbuchte Zahlungen,
   offener Rest und deine Bitte um Zahlung bis zu einem Tag deiner Wahl, mit Konto und Verwendungszweck. Er nennt keine
   Kosten, Zinsen, Fristen des Gesetzes oder Folgen. Das Cockpit nennt nach dem Abschluss den Stand je Mieter, die
   Übersicht „Ergebnis je Mieter“ ebenso.
   Rechnet die Abrechnung ein Guthaben aus, obwohl Vorauszahlungen laut Mietkonto nicht gezahlt sind, fragt die Seite
   beim Abschließen und vor dem Druck nach, bis das Versanddatum gesetzt ist.
   Kann ein Mieter eine Nachzahlung oder offene Miete nicht auf einmal zahlen, legst du in den Stammdaten beim
   Mietverhältnis unter „Mehr“ eine **Ratenvereinbarung** an ([#988](https://github.com/speedone/mietfuchs/issues/988)):
   über die Nachzahlung aus einer Abrechnung, die offenen Monate eines Rückstands oder eine sonstige Forderung (Schaden,
   Schlüssel, Kleinreparatur, Sonstiges; [#1036](https://github.com/speedone/mietfuchs/issues/1036)). „Raten vorschlagen“ teilt den
   Betrag in n gleiche Raten ab einem Tag (der Rest-Cent auf die letzte), jede Rate lässt sich in Tag und Betrag ändern.
   Das Fenster zeigt je Rate, ob sie bezahlt, teilweise bezahlt, offen oder überfällig ist, und „Vereinbarung drucken“
   druckt sie mit Platz für beide Unterschriften. Eine Verfallklausel („Geraten Sie mit einer Rate ganz oder teilweise in
   Verzug (§ 286 BGB), wird der gesamte noch offene Betrag sofort fällig.“) ist wählbar, nie vorgewählt; Mietfuchs nennt
   dann bei einer überfälligen Rate den ganzen offenen Rest, rechnet aber mit den einzelnen Raten weiter. Bis zu ihrem
   Tag ist jede Rate gestundet und kein Rückstand: Mietkonto („gestundet (Ratenvereinbarung)“), offene Posten und
   Zahlungserinnerung nennen nur, was überfällig ist; ebenso eine Forderung in Raten unter „Sonstige Forderungen“ und ihr
   Schreiben. Jede Rate mit offenem Betrag steht ab 90 Tagen vorher in
   „Demnächst fällig“ (eine überfällige, bis sie bezahlt ist) und an ihrem Tag im Kalender, dort ohne Betrag
   ([#1036](https://github.com/speedone/mietfuchs/issues/1036)). Eine Mietzahlung nach dem Tag des Anlegens tilgt zuerst, was am Tag
   der Zahlung fällig ist, eine Rate erst ab ihrem Tag; für die Steuer folgt der Monat der Tilgung, um den Jahreswechsel
   kann eine Zahlung deshalb einem anderen Monat zufallen als ohne Vereinbarung. Eine Aufrechnung im Anschreiben nimmt
   gestundete Grundmiete nicht mit. Zinsen, Verjährung und die Wirkung auf eine Kündigung prüft Mietfuchs nicht; ohne
   Vereinbarung ändert sich nichts.
8. **Steuer (Anlage V)**: Jahresübersicht der Einkünfte aus Vermietung je Objekt: Einnahmen
   nach dem Zuflussprinzip (das vereinbarte Soll lässt sich zum Abgleich einblenden),
   Werbungskosten nach Anlage-V-Gruppen sowie der Überschuss. Wohnst du selbst im Haus, ist die
   Hauptzahl die abziehbaren Werbungskosten, und jede Position steht mit Gesamtbetrag, privatem
   und abziehbarem Teil da: Was einer Einheit direkt zugeordnet ist, gehört ganz zu ihr, Kosten
   des ganzen Gebäudes werden nach Wohn- und Nutzfläche aufgeteilt, bei umlagefähigen Kosten
   gilt der Eigenanteil aus der Betriebskostenabrechnung; gehört eine Einheit nicht zur Abrechnung, geht vorher ihr Teil nach Fläche ab. Der Rechenweg je Position lässt sich
   aufklappen, und der Ausdruck taugt als gesonderte Aufstellung für das Finanzamt. Hinweise
   nennen, was nicht gerechnet wird (etwa die AfA). Schuldzinsen zählen nur, wenn du sie als „Nicht
   umlagefähig“ erfasst; eine eigene Zeile haben sie noch nicht. Bei Inklusivmiete und Pauschale
   gibt es Hinweise zu den Zeilen 24 und 20. Druckbar als PDF. Ein Jahr ganz ohne Einnahmen und Kosten zeigt statt
   der Übersicht den ersten Schritt. Erweiterte Stammdaten (Kontakt,
   Kaution, Vertragsdatum, Zimmer/Etage) lassen sich optional je Mieter und Wohnung hinterlegen.
   Die Kaution lässt sich am Mietverhältnis führen (unter „Mehr“ bei „Kaution führen“): Eingänge auch in Raten, Zinsen,
   Verrechnungen und Rückzahlungen ergeben den Stand; jede Buchung lässt sich dort ändern. Eine Verrechnung mit Mietrückstand oder Nachzahlung
   legt eine Zahlung im Mietkonto an; Eingang, Zinsen und Rückzahlung stehen weder im Mietkonto noch in der
   Steuerübersicht. Solange sie nicht ganz da ist, zeigt das Fenster die drei gesetzlichen Raten mit Fälligkeit und
   Stand; Überfälliges und die nächste Rate stehen in „Demnächst fällig“, jede offene im Kalender ([#1036](https://github.com/speedone/mietfuchs/issues/1036)).
   Eine als Miete erfasste Kaution buchst du auf der Seite Steuer mit „Als Kaution umbuchen“ um.
   Der Reiter **„Kautionen“** des Mietkontos (bei mehreren Objekten mit der Wahl „Alle Objekte“) zeigt alle Kautionen mit vereinbarter Höhe, Form, Eingängen, Erträgen, Verrechnungen und Rückzahlungen und dem
   Stand laut den Kautionsbuchungen, mit Summe je Objekt; ausgezogene Mieter, deren Kaution noch nicht abgerechnet ist,
   stehen vorn. Hast du das Objekt verkauft oder übertragen und der Mieter bleibt, steht bei einer Kaution, die noch bei dir liegt,
   „noch dem Erwerber zu übergeben“. Mit „Übergabe erfassen“ unter „Mehr“, „Kaution führen“ buchst du die Weitergabe
   ([#1169](https://github.com/speedone/mietfuchs/issues/1169)): Sie zählt nicht als Rückzahlung, steht in Übersicht, Druck und CSV in einer
   eigenen Spalte, und im Kontoauszug gibt es dafür die Art „Kaution an den Erwerber übergeben“. Du haftest danach weiter,
   falls der Mieter die Kaution vom Erwerber nicht bekommt (§ 566a BGB).
   Nach dem Auszug gibt es eine druckbare Aufstellung mit Einbehalt und dem, was auszuzahlen bleibt, und das
   Cockpit erinnert, solange noch Geld bei dir liegt. Bei einem verpfändeten Sparbuch oder einer Bürgschaft
   (Kautionsversicherung) fließt kein Geld; dort druckst du nach dem Auszug ein **Schreiben zur Freigabe**: Es gibt
   das Pfandrecht am Sparbuch auf (§ 1255 Abs. 1 BGB) bzw. sagt, dass aus der Bürgschaft nichts mehr verlangt wird und
   die Urkunde an den Bürgen zurückgeht. Mit einem Einbehalt gibt es das Sparbuch nur über diesen Betrag hinaus frei
   bzw. begrenzt die Bürgschaft auf ihn. „Als versendet markieren …“ legt es unter „Unterlagen“ beim Mietverhältnis ab.
   **Mieter mit Hauswarttätigkeiten**: Unter „Hauswarttätigkeiten des Mieters“ am Mietverhältnis trägst du ein, was der
   Mieter selbst erledigt (Treppenhaus und Flure, Gehweg und Winterdienst, Gartenpflege), ab welchem Monat und
   wahlweise bis wann. Bei den Kosten markierst du die Positionen, die genau diese Arbeit betreffen, als „vom Mieter als
   Hauswart erledigt“ (der Haken erscheint nur, wenn ein Mieter des Objekts die Arbeit im Zeitraum erledigt). Diese
   trägt er für die Tage seiner Tätigkeit nicht, gezählt nur in der Zeit, für die er abgerechnet wird; seinen Anteil trägst du, nicht die übrigen Mieter (für seine eigene
   Arbeit entstehen keine umlagefähigen Kosten, § 1 BetrKV). Gebühren der Gemeinde, Material oder eine Firma für andere
   Arbeiten der Kostenart markierst du nicht; die trägt er wie jeder andere. Bekommt er eine Vergütung, die mit der
   Miete verrechnet wird, trägst du sie als Staffel je Monat ein: Im Mietkonto zählt sie ab dem Beginn der Erfassung bis
   heute als bezahlte Miete, höchstens bis zur Miete des Monats (den Rest zahlst du getrennt aus; im Auszug als
   „verrechnet“ gekennzeichnet), in der Steuerübersicht als eingenommene Miete. Umgelegt und als Werbungskosten
   gezählt wird sie erst als Kostenposition „Hauswart“, an die ein Hinweis der Abrechnung erinnert; nicht umlagefähige
   Anteile (Reparaturen, Verwaltung) rechnest du nachvollziehbar heraus (BGH VIII ZR 27/07). Ob die Tätigkeit ein
   Arbeitsverhältnis ist (Minijob mit Anmeldung und Abgaben), prüft Mietfuchs nicht.
9. **Kontoauszug** (im Mietkonto der Reiter „Kontoauszug“): Den Auszug deiner Bank als Datei einlesen (camt.052, camt.053, camt.054 oder MT940,
   auch mehrere in einem ZIP, sonst CSV; überschneiden sie sich, zählt jeder Umsatz einmal, und wo sich nicht erkennen lässt, ob zwei gleiche Umsätze eine Zahlung sind oder zwei, fragt die Vorschau). Eine Vorschau zeigt, was gespeichert wird, und fragt nach, wo Mietfuchs es
   nicht weiß: ein Konto, das noch nie eingelesen wurde, und ein Eingang von einer unbekannten IBAN
   (Mieteingang, Kaution oder privat). Nennt der Verwendungszweck die Mieternummer genau eines Mietverhältnisses
   oder passen Name und Betrag zu genau einem, ist die Antwort vorbelegt; bestätigt wird sie erst mit „Einlesen“. „Alle übrigen als privat“ beantwortet den Rest in
   einem Klick, und ein reines Vermieterkonto legst du gleich mit „Ja, ein Konto nur für die Vermietung“ an; dann
   gibt es keine Rückfragen zu Eingängen, und „Alle Ausgänge ohne Vorschlag beiseitelegen“ räumt nach dem Buchen die
   übrigen Ausgänge weg. Mit „Dieses Konto als Zahler merken“ fragt
   Mietfuchs bei diesem Konto künftig nicht mehr. Ohne Merken bleibt das gewählte Mietverhältnis unter „Offene
   Umsätze“ als gelber Vorschlag stehen. Bei einer **CSV-Datei der Bank**
   ([#1018](https://github.com/speedone/mietfuchs/issues/1018)) prüfst du zuerst, was in welcher Spalte steht; Mietfuchs schlägt es vor,
   zeigt die ersten Umsätze mit den Summen und merkt sich deine Zuordnung in diesem Browser für das nächste Mal. Es fragt, was die Datei nicht sagt: welches Konto
   es ist und ob du sie erst nach dem letzten Tag darin heruntergeladen hast. Ein Tag mit einem vorgemerkten oder nicht lesbaren Umsatz
   bleibt ganz aus und wird genannt. Bis ein ausgelassener Tag eingelesen ist, steht unter „Konten“,
   ab welchem Tag deine nächste Datei beginnen muss. Lade ganze Tage ohne Suche und Filter herunter, denn dass
   in der Datei ein Umsatz fehlt, kann Mietfuchs nicht erkennen. Danach läuft alles wie bei camt, und kein Umsatz kommt doppelt, auch wenn er schon
   aus einer camt-Datei stammt; ist unklar, ob zwei Zeilen dieselbe Zahlung sind, fragt die Vorschau. Deine eigene Liste ist kein Kontoauszug, die liest „Zahlungen einlesen“ im Reiter „Zahlungen“. Die Karte „Gemerkte Zahler“ zeigt alle gemerkten Konten
   und nimmt eines mit „Löschen …“ wieder heraus. Mietfuchs führt nur Euro: Eine Buchung in fremder Währung,
   zu der die Bank keinen Eurobetrag nennt, den die Salden bestätigen, übernimmt es nicht, die übrigen Umsätze des Auszugs schon
   ([#1387](https://github.com/speedone/mietfuchs/issues/1387)). Die Vorschau nennt Tag, Betrag und Währung. Unter „Konten“ steht danach je Tag ein Hinweis,
   wo der Auszug Salden hat, mit dem Betrag in Euro, der laut ihnen darauf entfällt. Sieh nach, ob der Umsatz schon in Euro dasteht, etwa aus einer anderen Datei,
   erfasse ihn sonst von Hand, wenn er zur Vermietung gehört, und klicke auf „Erledigt“; erst dann kann das Konto lückenlos heißen. Stehen in einem Auszug Ein- und Ausgänge in fremder Währung, übernimmt Mietfuchs ihn nicht, weil dann ein fehlender Umsatz nicht mehr auffiele. Ein Konto, das ganz in fremder Währung geführt wird, liest Mietfuchs nicht ein.
   Jedes Konto gilt als **Mischkonto**, bis du es als Konto nur für die
   Vermietung bestätigst. Auf einem Mischkonto speichert Mietfuchs nur Umsätze mit deinen Mietern und
   gemerkten Zahlern und Eingänge, die du als Mieteingang oder Kaution einordnest; alles andere nur als
   Summe des Tages. Zweimal eingelesene Tage ändern nichts. Zu jedem offenen Umsatz
   schlägt die Seite Mietverhältnis und Art vor (über die IBAN des Mieters oder eines gemerkten Zahlers), mit Ampel und
   Grund; „Buchen“ legt die Zahlung am Buchungstag im Mietkonto an, eine Kaution als Kautionsbuchung, und
   eine schon von Hand erfasste Zahlung wird nur verknüpft. Nennt der Verwendungszweck eindeutig einen Monat
   („Miete November“), passt der Betrag und ist daneben noch etwas anderes offen, steht er als Vorschlag im Feld
   „Für Monat (laut Verwendungszweck)“ und die Zeile ist gelb; von selbst setzt Mietfuchs keinen Monat, von Hand lässt
   er sich dort eintragen. Mit Monat tilgt die Zahlung diesen Monat statt der ältesten offenen Forderung. Das ändert auch
   die Steuerübersicht: wie viel des Eingangs als Miete und wie viel als Umlagen zählt, und eine Zahlung Ende Dezember
   für den Januar kann im folgenden Jahr zählen. Ist sonst nichts offen, ändert der Monat nichts, und die Zeile bleibt
   grün. Nennt der Verwendungszweck eine Forderung so, wie dein Schreiben zur Forderung darum bittet („Schlüssel:
   Haustürschlüssel verloren vom 03.11.2026, EG links“), schlägt Mietfuchs gelb genau diese vor, auch bei einem Teilbetrag
   und auch, wenn der Betrag der Miete gleicht, aber nie mehr, als noch offen ist. Eine Nummer aus „Nächste Nummer“ genügt dafür
   auch allein. Mehrere genannte teilt es auf, wenn der
   Betrag ihre Summe ist, ebenso Monatsmiete und Forderung in einer Überweisung; geht es nicht auf, wählst du selbst. Ein
   Zweck wie „Miete Dezember, Wasserschaden vom 03.11.2026“ bleibt eine Miete. Steht dieselbe IBAN bei mehreren laufenden Mietverhältnissen (Wohnung und Stellplatz), entscheidet der
   Betrag: genau die Miete von einem ist grün wie bei einer eindeutigen IBAN, aber nur, wenn er zu keinem anderen
   Mietverhältnis mit dieser IBAN gehören kann (auch nicht als Miete eines anderen Monats, Kaution, Nachzahlung oder
   Rückstand, auch bei einem, das erst beginnt oder eben endete); genau die Summe der Mieten wird gelb als Aufteilung vorgeschlagen; ein Betrag, den du bisher immer
   demselben Mietverhältnis als Miete zugeordnet hast, gelb diesem. Geht eine Miete zurück (Rücklastschrift), schlägt die Seite gelb vor, sie
   zurückzunehmen, mit dem Monat der Miete, wo er sicher ist: Dann rechnet das Mietkonto, als wäre diese Miete nie gekommen. Eine spätere Miete ohne Monat zählt
   dabei zuerst für ältere Forderungen: Bei 150 € Vorauszahlung und 700 € Kaltmiete sind nach der Rückgabe der Junimiete im Juni 700 € und im Juli 150 € bezahlt; nennt die
   Julimiete den Juli, ist genau der Juni offen. Ohne Monat sind die zuletzt bezahlten Monate wieder offen; kennst du ihn, wähle ihn vor dem Buchen. Ein Entgelt der Bank im selben Betrag bleibt als Rest stehen. Passt keine erfasste Miete eindeutig oder keine zum genannten
   Monat, fragt sie nach, statt ein Guthaben vorzuschlagen. Auf einem Mischkonto speichert Mietfuchs eine Rückgabe an eine IBAN, die bei
   keinem Mietverhältnis steht, nur, wenn von ihr ein Eingang gleicher Höhe eingelesen ist; sonst nennt die Vorschau sie mit Tag, Betrag
   und Gegenseite, und war es eine Miete, erfasst du sie im Mietkonto mit Minus. Ebenso nennt die Vorschau eine Auszahlung an eine
   solche IBAN, in deren Zweck „Kaution“ oder das Guthaben einer Abrechnung steht. Ein Umsatz lässt sich auf mehrere Mietverhältnisse
   aufteilen, beiseitelegen oder wieder lösen. Je Konto steht, ob es lückenlos eingelesen ist und welche Umsätze noch auf eine Antwort warten; über die
   Einnahmen sagt das nichts. Das Cockpit nennt Umsätze, die noch nicht zugeordnet sind. Kontoauszüge
   gehen nie an eine KI: Der Eingang der Belege weist sie ab.
10. **Ausstattung & Wartung**: Im Reiter „Geräte“ steht je Haus, Gemeinschaftseigentum und Wohnung, was eingebaut ist
   (Art, Anzahl, „Eingebaut seit“, Hersteller, Zustand, Eigentum, Zuständigkeit); „Erneuern“ hält den Verlauf fest, und
   der „Steckbrief“ zeigt je Wohnung Ausstattung, nächste Termine, Arbeiten und Schäden. Der Reiter „Anstehend“ nennt
   aus Ausstattung und Bundesland die Prüfungen, etwa die Wartung der Rauchwarnmelder oder die Hauptprüfung des
   Aufzugs, je mit Rechtsgrundlage; eine Empfehlung steht als solche da. Dazu kommen eigene Termine, auf Wunsch
   wiederkehrend, als Liste oder als „Jahresplan“ zum Drucken. Was ansteht, steht auch unter „Demnächst fällig“ im
   Cockpit; „Kalenderdatei herunterladen“ gibt die Termine der nächsten zwei Jahre an dein Kalenderprogramm, und in den
   Einstellungen (Reiter „Zugang & Geräte“) schaltest du ein Abo ein (was darin steht und wer es abrufen kann, steht in der
   [Datenschutzerklärung](datenschutz.md)). Im Reiter „Erledigt & Schäden“ hältst du Arbeiten mit Tag, Ausführendem und
   Dokumenten fest, die Rechnung als verknüpfte Kostenposition („Kostenposition anlegen“), dazu Schäden mit Ursache,
   Versicherung und Stand. Anliegen der Mieter, etwa ein verstopfter Abfluss, legst du mit „+ Meldung anlegen“ an: Offene
   Meldungen stehen im Reiter „Anstehend“ und im Cockpit, die älteste zuerst, bis du sie mit einer Arbeit („Meldung damit
   erledigt“) oder direkt mit „Heute erledigt“ abschließt; ein abgelehnter Wunsch bekommt den Stand „abgelehnt oder
   zurückgezogen“. Kommt ein Handwerker, legst du an der Meldung oder am Schaden mit „Termin anlegen“ den Termin dazu an; er steht
   auch in „Demnächst fällig“, und erledigt ist die Meldung erst, wenn du sie selbst abschließt. „Drucken“ über den offenen Meldungen und über „Erledigt & Schäden“ druckt die gezeigte Liste.
   Im Reiter **„Dienstleister“** ([#901](https://github.com/speedone/mietfuchs/issues/901)) stehen Handwerker, Wartungsfirmen und
   Hausmeister für alle Objekte, mit Telefon, Notdienst, Ansprechpartner, Anschrift und deiner Kundennummer; Pflicht ist nur der
   Name. „Schon erfasst“ nennt die Namen, die an Arbeiten, Schäden und Kosten schon stehen, zum Übernehmen, einzeln oder
   mit „Mehrere übernehmen …“ ([#1277](https://github.com/speedone/mietfuchs/issues/1277)) auf einmal; was dieselbe Firma in anderer Schreibweise sein kann, steht als möglicher Doppeleintrag da. Die Anschrift
   schlägt Mietfuchs aus vorhandenen E-Rechnungen vor, bei verschiedenen die der jüngsten; aus anderen Rechnungen liest sie auf
   Knopfdruck eine [eingerichtete KI](ki-belegauswertung.md). „Anschriften ergänzen …“ macht dasselbe für Dienstleister, die
   schon im Verzeichnis stehen. Eine vorhandene Liste liest du mit „Dienstleister einlesen“ als CSV-Datei ein: Du prüfst die
   Zuordnung der Spalten und siehst je Zeile, was geschieht; tragen zwei denselben Namen und verschiedene Anschriften, kannst du
   beide anlegen, den zweiten mit dem Ort hinter dem Namen; was im Verzeichnis steht, wird nie überschrieben. An „Ausgeführt von“
   und „Beauftragt“ schlägt Mietfuchs beide vor, du kannst dort aber weiter jeden Namen eintippen. Änderst du den Namen eines
   Dienstleisters, zieht er in Arbeiten, Schäden und Meldungen mit; der Rechnungssteller an den Kosten bleibt, wie er auf der
   Rechnung steht. **„Brief schreiben …“** ([#1228](https://github.com/speedone/mietfuchs/issues/1228)) steht am Dienstleister und an
   der Arbeit, etwa für eine Reklamation: ein freier Brief mit deinem Briefkopf, seiner Anschrift und deiner Kundennummer. Aus einer
   Arbeit heraus setzt du mit `{Arbeit}`, `{ArbeitAm}`, `{Ort}`, `{Beschreibung}` und `{Rechnung}` ein, worum es geht; über den Mieter
   steht nichts darin, es sei denn, du schreibst es selbst. Fristen und Rechtsfolgen nennt Mietfuchs nicht.
   Der Bericht „Kosten je Wohnung“ (Seite „Berichte“, Knopf „Kosten je Wohnung“ im Reiter „Erledigt &
   Schäden“) zeigt, was je Wohnung im Jahr
   bezahlt wurde, getrennt nach Betriebskosten und Erhaltung. Positionen wie die Wartung der Rauchwarnmelder lassen
   sich nach der Anzahl der Geräte umlegen (siehe [Umlageschlüssel](#umlageschlüssel)).
11. **Berichte** (eigener Eintrag in der Seitenleiste, mit einer Linie unter „Haus & Verträge“ abgesetzt, [#1099](https://github.com/speedone/mietfuchs/issues/1099)): Die Seite
   ordnet die Berichte nach Fragen, etwa „Was kostet mein Haus?“, „Was ergibt die Abrechnung?“ oder „Wie ist belegt?“.
   Ein Bericht ist, was du nur liest, druckst oder als Datei speicherst (Kosten zum Vorjahr, Kosten je Wohnung, Verbrauch je Wohnung, Zähler, Ergebnis je Mieter,
   offene Posten, Mieteinnahmen, Nachzahlungen und Guthaben, Kautionen, Mieterhöhungen, Rendite und Geldfluss, Belegung, Müllmeldung, Leerstand, Objektvergleich, die Verläufe über die Jahre); jede Kachel sagt in einem Satz, was er zeigt, und
   „Ansehen“ öffnet ihn in der Seite, „← Alle Berichte“ führt zurück ([#1128](https://github.com/speedone/mietfuchs/issues/1128)).
   Oben hat jeder Bericht dieselbe Leiste ([#1144](https://github.com/speedone/mietfuchs/issues/1144)): Bei mehreren Objekten
   wählst du eines, mehrere oder alle, dazu das Jahr (in den Berichten über mehrere Jahre alle, die letzten fünf, eins oder „Von … bis
   …“), je nach Bericht Filter (Nutzungsart, Wohnfläche, Kostenart, Betriebskosten oder Erhaltung, nur freie, Guthaben oder
   Nachzahlung, Stand der Abrechnung) und „Gruppieren nach“. „Drucken“ und „Als CSV“ nehmen genau das mit. Darunter steht, ob
   der Bericht nach Kalenderjahr oder nach Abrechnungszeitraum zählt; beides wird nie zusammengezählt. Mit einem Haus unter zehn
   Einheiten bleiben Jahr, Drucken und CSV, dazu „Filter“, sobald es in den Berichten zu Ergebnissen, offenen Posten,
   Zahlungen, Kautionen und Mieterhöhungen Verschiedenes zu unterscheiden gibt (etwa Guthaben und Nachzahlungen).
   Was du wählst, gilt für alle Berichte, bis du die App schließt oder es abwählst (eine gespeicherte Ansicht hat ihre eigene Auswahl), und ändert die Seitenleiste nicht; was ein
   Bericht nicht kennt, steht grau da und wirkt dort nicht. Was ein Filter weglässt, nennt der Bericht mit Anzahl oder Betrag
   („Nicht enthalten: …“), und lässt sich ein Objekt nicht laden, steht es mit Grund da und jede Summe sagt, dass es fehlt. Über
   mehrere Objekte ist ein Betrag je m² immer die Summe der Beträge geteilt durch die Summe der Flächen. Die Müllmeldung hat
   keinen Filter und keine Summe über mehrere Objekte: Jedes Objekt ist eine eigene, vollständige Meldung.
   Eine Auswahl, die du öfter brauchst, merkst du dir mit **„Ansicht speichern“** ([#1147](https://github.com/speedone/mietfuchs/issues/1147)):
   Bericht, Objekte, Zeitraum, Filter, Gruppen und eigene Angaben des Berichts (Haken, der Zähltag der Müllmeldung) unter einem eigenen Namen, keine Zahlen. Die Ansichten stehen oben auf der Seite.
   Beim Speichern entscheidest du, ob sie mitgeht (Jahr der Seitenleiste) oder immer dasselbe Jahr zeigt; „Alle Objekte“ schließt später angelegte
   ein. Änderst du im Bericht etwas, bietet die Ansicht „Änderungen speichern“ und „Als neue Ansicht speichern“ an; umbenennen und
   löschen kannst du sie mit „✎ Bearbeiten“. Fehlt beim Öffnen etwas, etwa ein gelöschtes oder archiviertes Objekt, steht es dabei; ein anderes
   zeigt die Ansicht nie. Deine eigene Auswahl in den Berichten gilt nach „← Alle Berichte“ wieder wie vorher.
   „Kosten im Überblick und zum Vorjahr“, „Nachzahlungen und Guthaben je Jahr“ und „Mieterhöhungen im Überblick“
   ([#1145](https://github.com/speedone/mietfuchs/issues/1145)) zeigen dieselben Zahlen wie Kosten, Mietkonto und Stammdaten.
   Ändern kannst du sie nur dort: „Bearbeiten“ führt hin, bei mehreren Objekten in der Zeile des Objekts. Fehlt einem Objekt das
   Vorjahr oder sind Zeitraum und Zeitraum davor verschieden lang oder beginnen in verschiedenen Monaten, gibt es
   über alle keine Veränderung in Prozent. Beginnen in
   einem Jahr zwei Zeiträume (nach einer Umstellung), hat jeder seine Zeile. Eine Summe für „davor“ gibt es dann nicht, denn der kurze
   Zeitraum zählt schon im gewählten Jahr. Was erst nach dem gewählten Jahr versandt oder
   abgeschlossen wurde und noch offen ist, nennt der Bericht zu den Nachzahlungen mit Betrag. Die Mieterhöhungen rechnen im Bericht ohne Vergleichsmiete und ohne
   deinen Mindestbetrag; beides gibst du im Fenster der Stammdaten ein.
   Auch „Offene Posten“, „Mieteinnahmen“ ([#1146](https://github.com/speedone/mietfuchs/issues/1146)) und „Kautionen“ zeigen die Zahlen
   des Mietkontos. **Offene Posten** gelten immer heute: Miete, Nachzahlungen aus Abrechnungen und Forderungen (etwa ein Schaden) je
   Mieter in einer Liste, mit dem Tag der Fälligkeit und dem Alter (bis 30, 31 bis 90, über 90 Tage). Miete zählt, sobald ihr Eingang zu
   erwarten war, eine Nachzahlung nach der Zahlungsfrist ab dem Versand; ohne eingetragenen Versand gilt sie als noch nicht fällig. Ist
   etwas in Raten vereinbart, steht jede offene Rate mit ihrem Tag da, zusammen genau der Posten. Am letzten Tag einer Rate oder der
   Zahlungsfrist ist die Zahlung noch pünktlich („heute fällig“), am Wochenende und an Feiertagen bis zum nächsten Werktag (§ 193 BGB);
   erst danach zählt sie unter „Fällig“, wie im Mietkonto. Ab fünf Objekten stehen zuerst nur die
   Summen je Mieter da; „Einzelne Posten zeigen“ holt sie dazu. Guthaben des Mieters stehen in einer eigenen Tabelle und sind mit nichts verrechnet.
   Hat ein Mieter nach dem Auszug zu viel Miete gezahlt, bleibt das hier und im Mietkonto stehen, mit dem Jahr der Zahlung, bis du die
   Rückzahlung als Miete mit Minus einträgst ([#1288](https://github.com/speedone/mietfuchs/issues/1288)). Willst du nur die Miete sehen, wählst du
   unter „Filter“ die Art „Miete“. Was aus den Abrechnungen eines Jahres schon beglichen ist, zeigt „Nachzahlungen und Guthaben je Jahr“.
   **Mieteinnahmen** zeigt für ein oder mehrere Kalenderjahre, was vereinbart, gezahlt und offen ist, je Monat oder Jahr und nach Objekt,
   Wohnung oder Mieter. Über mehrere Jahre wird der Rückstand nicht zusammengezählt, denn er enthält die Jahre davor. Es sind die Zahlen
   des Mietkontos, nicht die der Steuer: Dort zählt in der Regel, wann das Geld einging, dafür gibt es „Überschuss je Objekt über die
   Jahre“. Monate vor der ersten erfassten Miete oder die du in einem anderen
   Programm einziehst, heißen auch so und haben einen Strich statt 0,00 €. Ebenso Monate nach dem Übergang eines
   verkauften Objekts. Ab fünf Objekten oder über mehrere Jahre stehen zuerst nur die Summen da; „Monate zeigen“ holt die Monate dazu,
   auch auf Blatt und Datei. Bei den Monaten steht, was bis zum Jahresende einging; was für andere Jahre kam, hat darunter eine
   eigene Zeile. Ist der Stellplatz ein eigener Posten des Mietverhältnisses, steht er als „davon Stellplatz“ unter dem
   Vereinbarten ([#1253](https://github.com/speedone/mietfuchs/issues/1253)). **Kautionen** beginnt mit denen, die nach einem Auszug noch
   abzurechnen sind; ohne Kautionsbuchung steht der Status aus den Stammdaten und kein Betrag. Im Bericht und im Reiter filterst du
   nach Bestand („noch bestehend“), Status und Kautionsart ([#1252](https://github.com/speedone/mietfuchs/issues/1252)). Ein archiviertes Objekt bleibt in
   „Offene Posten“ und „Kautionen“ stehen, solange dort etwas offen ist oder
   Mietfuchs es nicht weiß, weil dort keine Miete erfasst ist.
   **Darlehen** ([#1148](https://github.com/speedone/mietfuchs/issues/1148)) trägst du freiwillig in den Stammdaten im Reiter „Objekt“ in der
   Karte „Darlehen“ ein: Bezeichnung, Betrag, Bank, IBAN, Auszahlung, Ende und Zinsbindung. Nach dem Anlegen öffnet sich
   „Jahreswerte und Dokumente“, dort legst du Verträge und Jahresauszüge ab. Ein Darlehen gehört erst einmal ganz zum Objekt; unter „Gehört zu“
   wählst du ein anderes Haus oder eine Wohnung, auch nachträglich, dann für alle Jahre und samt Jahreswerten und Dokumenten. Zinsen, die beim
   bisherigen Haus als Kostenposition stehen, nennt Mietfuchs und verschiebt sie nicht. Hat es
   mehrere Häuser oder Wohnungen bezahlt, verteilst du es über „Auf mehrere aufteilen“ in Euro, und was übrig bleibt, gilt als privat oder
   nicht zugeordnet. Einmal im Jahr überträgst du Zinsen, Tilgung und Restschuld aus dem Jahresauszug der Bank und legst ihn gleich mit ab;
   Sondertilgungen, Tilgungszuschüsse und die Ablösung durch ein neues Darlehen stehen einzeln mit Datum; eine Aufstockung ist ein eigenes
   Darlehen. Deckt eine Ablösung laut
   Schätzung nur einen Teil, läuft das Darlehen weiter; ohne Schätzung gilt es als abgelöst, und der Bericht fragt bei einem auffällig kleinen
   Betrag nach. Ein „Ende des Darlehens“ am Tag der Ablösung beantwortet die Frage. Denselben Auszug wählst du an der Zinsposition jedes beteiligten Hauses als Beleg, ohne ihn noch einmal hochzuladen. Die Karte zeigt je Darlehen den Anteil des Objekts und die letzte
   Restschuld. Ändert sich die Aufteilung mitten im Jahr, teilt Mietfuchs Zinsen und Tilgung nach Tagen und kennzeichnet das Jahr als
   Näherung. Trägst du unter „Konditionen“ Sollzins und Rate ein, schätzt Mietfuchs die Jahre ohne Wert der Bank und die Restschuld am Ende
   der Zinsbindung; jede dieser Zahlen trägt das Wort „Schätzung“, und ein eingetragener Wert der Bank ersetzt sie ganz. Sie rechnet jeden
   Monat mit 30 Tagen und kennt weder Teilauszahlungen, Bereitstellungszinsen, veränderliche Zinsen, Gebühren und Disagio noch vierteljährliche
   Raten. Steuer, Abrechnung und Mietkonto lesen das Darlehen nicht: Die Zinsen trägst du für die Steuer weiter als Kostenposition ein.
   Hast du sie schon erfasst, fragt Mietfuchs beim ersten Jahreswert danach und verknüpft beides, auf Wunsch samt Auszug als Beleg.
   Von Januar bis März fragt im Cockpit die Karte „Jahresauszüge der Bank“ nach den fehlenden Werten des Vorjahrs, für alle Darlehen in einem
   Fenster. Sie verschwindet, sobald alles eingetragen ist; „Prüfe ich später“ stellt sie bis zum nächsten Monatsersten zurück. Passt die
   Restschuld nicht zum Vorjahr abzüglich Tilgung, Sondertilgungen, Zuschüssen und Ablösungen, fragt Mietfuchs nach und ändert nichts. Das
   Ende der Zinsbindung steht zwölf Monate vorher unter „Demnächst fällig“, dazu im Kalender, auch bei mehreren Objekten nur einmal.
   **Rendite und Geldfluss** ([#1148](https://github.com/speedone/mietfuchs/issues/1148)) teilt die vereinbarte Kaltmiete eines
   Kalenderjahres durch den Kaufpreis (Mietrendite vor Kosten): 26.400 € Miete und 400.000 € ergeben 6,60 %. Den Kaufpreis trägst du
   freiwillig in der Karte „Objekt“ über „Bearbeiten“ unter „Kauf“ ein, dazu auf Wunsch die Kaufnebenkosten. Mit ihnen steht
   daneben die Mietrendite nach Kosten: die Miete abzüglich der nicht umgelegten Kosten und der Zuführung zur Erhaltungsrücklage, geteilt
   durch Kaufpreis und Kaufnebenkosten (bei 3.600 € Kosten und 40.000 € Kaufnebenkosten 5,18 %). Ohne Kaufpreis steht ein Strich. Bewohnst du einen Teil selbst, fragt Mietfuchs nach dem Kaufpreis des vermieteten Teils
   und bezieht die Miete darauf; ändert sich im Jahr, was du selbst nutzt, gibt es für dieses Jahr keine Rendite. Bei Kauf oder Verkauf
   im Jahr zählt nur die Miete, die dir zusteht, ohne Hochrechnung auf ein Jahr. Über mehrere Objekte werden Mieten und
   Kaufpreise addiert und dann geteilt; ein Objekt ohne Kaufpreis zählt nicht mit und wird genannt.
   Steht am Objekt der Tag des Übergangs (unter „Für die Steuer“), zählt ein Jahr vor der ersten Vermietung mit 0 €,
   sobald darin nach dem Übergang eine Zahlung oder Kostenposition erfasst ist; bei einem frisch gekauften, leeren Haus sagt der Bericht
   das dazu. Ohne diesen Tag beginnt der Bericht mit dem ersten Mietverhältnis. Ist nichts erfasst, steht ein Strich („2005 bis 2021: keine
   Mietverhältnisse erfasst“), und das Objekt zählt in der Summe mehrerer nicht mit. Ebenso gibt es ohne Zahlung und Kosten im Jahr keine
   Rendite nach Kosten. Vermietest du mit Umsatzsteuer, ist die abziehbare Vorsteuer nicht in den Kosten;
   steht eine Einheit das ganze Jahr leer, gilt dafür die letzte Vermietung weiter, mit einem Hinweis. Abrechnung, Mietkonto und Steuer
   ändern sich durch diese Angaben nicht. Darunter steht der **Geldfluss vor Finanzierung, vor Einkommensteuer**, mehrere Jahre
   nebeneinander und ohne weitere Angaben: die Zahlungen des Mietkontos nach dem Tag des Eingangs und die Kosten der Steuerübersicht vor
   deren Kürzungen. Jede Abweichung davon hat eine eigene Zeile: Zahlungen auf Forderungen, die Zuführung zur Erhaltungsrücklage (sie
   zählt, was daraus bezahlt wird nicht), dein privater Teil bei Eigennutzung, was vor dem Übergang beim Kauf floss (jede
   Position einzeln, denn vielleicht hast du sie selbst bezahlt) und was nach dem Verkauf dem Erwerber gehörte. Kaufpreis und
   Kaufnebenkosten sind nicht enthalten. Positionen, deren Beschreibung nach Zinsen oder Raten klingt, nimmt der Bericht als „Vermutlich Finanzierung“ heraus und
   nennt jede mit Betrag. Mit „Zuordnen“ entscheidest du selbst: „Zinsen eines Darlehens“ (dann zählt nur der Jahreswert der Bank, eine
   Abweichung steht dabei), „Andere Finanzierungskosten“ (etwa eine Vorfälligkeitsentschädigung, sie geht nach den Raten ab) oder „Keine
   Finanzierung“. Entfällt in dem Jahr kein Teil des Darlehens auf das Objekt (es ist zu Ende oder gehört zu einem anderen Haus), zählt
   die Zinsposition wie andere Finanzierungskosten, und der Bericht nennt sie. Dieselbe Zuordnung steht an der Kostenposition; „Aus dem Vorjahr übernehmen“
   nimmt sie mit, solange das Darlehen läuft, sonst fragt Mietfuchs. Sobald ein Darlehen eingetragen ist, folgt der **Geldfluss nach
   Raten, vor Einkommensteuer**: 22.800,00 € vor Finanzierung, 13.071,16 € Zinsen und 8.795,30 € Tilgung lassen 933,54 € übrig, die Raten sind
   zu 104 % gedeckt. Sondertilgungen gehen ab, Tilgungszuschuss und Ablösung werden nur genannt, der private Teil eines Darlehens steht
   in einer eigenen Zeile. Hast du das Haus ein ganzes Jahr selbst bewohnt, zählen seine Raten nicht; war es nur ein Teil des Jahres,
   zählen sie ganz, mit einem Hinweis. Fehlt ein Jahreswert, steht ein Strich mit dem Namen des Darlehens und nicht 0. Mit dem Häkchen
   „Jahre ohne Bankwert schätzen“ rechnet der Bericht solche Jahre aus den Konditionen; „Schätzung“ steht dann an jeder Zahl und an jeder
   Summe, die auch nur ein geschätztes Darlehen enthält, auf dem Blatt und in der CSV-Spalte `Herkunft`, dazu die geschätzte Restschuld am
   Ende der Zinsbindung. Ohne das Häkchen zählen nur Werte der Bank, und wo einer steht, gilt immer er. Kosten ohne Zahlungsdatum zählen im Jahr ihrer Abrechnung und
   stehen in einer Liste, aus der du die Position öffnest. Anders als beim steuerlichen Überschuss gibt es keine Zehn-Tage-Regel und keine
   Verteilung nach § 82b EStDV. Ist Miete vereinbart, aber keine Zahlung erfasst, steht ein Strich.
   **Verbrauch je Wohnung** ([#1147](https://github.com/speedone/mietfuchs/issues/1147)) zeigt Wasser, Wärme und Strom aus deinen
   Ablesungen im Abrechnungszeitraum, daneben den Zeitraum davor. Gerechnet wird wie auf der Seite „Zähler“ und beim Umlageschlüssel
   „nach Verbrauch“, zwischen zwei Ablesungen also gleichmäßig je Tag. Fehlen Ablesungen, steht nur da, was gemessen ist, mit
   „unvollständig“ und dem Grund (nie abgelesen, nur ein Anfangsstand, Lücke); auf ein Jahr hochgerechnet
   wird nichts. Fehlt kein Tag, ist aber ein Stand niedriger als der davor, steht „bitte prüfen“. Eine Veränderung gibt es nur, wenn beide
   Zeiträume gleich lang sind, im selben Monat beginnen (sonst stünde Winter neben Sommer) und ganz gemessen sind; am Rand dürfen in einem Jahr
   zusammen 14 Tage fehlen. Addiert wird nur innerhalb eines Objekts, einer Zählerart und einer Einheit. Heizkostenverteiler zählen
   Einheiten je Heizkörper und haben deshalb keine Summe. Wärme steht auch je m², wenn die Wohnfläche erfasst ist. Haupt- und
   Allgemeinzähler stehen in einer eigenen Tabelle. Ohne einen Zähler nennt die Kachel, was fehlt.
   **Zähler** ([#1262](https://github.com/speedone/mietfuchs/issues/1262)) listet alle Zähler eines oder mehrerer Objekte, je
   Zählerart eine Tabelle: Zählernummer, Marktlokation, Zuordnung und letzter Stand mit Datum, ohne Summe. Unter „Filter“ wählst du
   Zählerarten und welche Zähler; „Hauptzähler“ und „Zähler leerer Wohnungen“ zusammen sind die, die meist du selbst dem Versorger meldest.
   Hast du den Allgemeinstrom als „Teil des Hauses“ eingetragen, wähle „Zähler für einen Teil des Hauses“ dazu; fehlt so einer, sagt es der Bericht.
   Leer ist eine Einheit, die heute weder vermietet noch selbst genutzt ist. Fürs Ablesen druckst du auf Wunsch zwei leere
   Spalten mit, Datum und neuer Stand. Ausgebaute Zähler fehlen, bis du sie einschaltest: Als ausgebaut gilt ein Heizkostenverteiler
   mit abgelesenem Nachfolger und ein Zähler einer stillgelegten Heizanlage.
   **Objektvergleich** erscheint ab zwei Objekten und stellt sie für ein Jahr nebeneinander: Kaltmiete und Betriebskosten je m²,
   Leerstand, Instandhaltung und Überschuss. Jede Spalte sagt, ob sie einen Tag, ein Abrechnungsjahr oder ein Kalenderjahr zählt; gibt es
   keine Zahl, steht ein Strich mit dem Grund. Unter der Tabelle öffnest du den Bericht zu einer Spalte mit denselben Objekten und
   demselben Jahr. Die Betriebskosten kommen bei vielen Objekten einige Sekunden später.
   **Leerstand und Mietausfall** schätzt die entgangene Kaltmiete an freien Tagen mit der letzten vereinbarten Miete. Steht eine
   Wohnung lange leer oder war sie nie vermietet, trägst du unter „Wohnung bearbeiten“ eine eigene Leerstandsmiete mit „gültig ab“
   ein, auch mehrere; ab dem Monat gilt dann sie ([#1199](https://github.com/speedone/mietfuchs/issues/1199)).
   Die Anlage V bleibt eine eigene Seite, ihre Kachel unter „Steuer“ führt hin. Fehlt eine Voraussetzung, steht statt des Knopfs, was
   anzulegen ist. Die Seite selbst ändert keine Daten.

**Gewerbe und Umsatzsteuer**: An jeder Einheit gibst du an, ob sie Wohnung, Gewerbe (Laden, Praxis, Büro),
Stellplatz oder Garage oder Lager oder Keller ist; ohne Angabe bleibt sie Wohnung, und wer nur Wohnungen vermietet,
merkt von allem Folgenden nichts. Für Gewerbe gelten die Regeln für Wohnraum nicht (Mieterhöhung, Grenze der Kaution,
Anpassung der Vorauszahlung, Abrechnungsfrist). Hast du für einen Gewerbemieter auf die Steuerbefreiung verzichtet
(Option, § 9 UStG), trägst du das am Mietverhältnis ein, mit der Bestätigung der Nutzung je Jahr und der Frage, ob der
Mietvertrag die Vorauszahlungen als Rechnung ausweist. An den Kostenpositionen steht dann die darin enthaltene
Umsatzsteuer („Umsatzsteuer nachtragen …“ trägt sie für alle Positionen auf einmal ein). Die Abrechnung dieses Mieters
legt die Kosten netto um, schlägt die Umsatzsteuer auf die Summe und setzt die Vorauszahlungen ab. Beim Abschluss
stellt Mietfuchs sie als Rechnung mit Nummer aus, über 250 € als E-Rechnung (XML nach EN 16931) mit lesbarer PDF, und
sperrt sie bis zum 31.12. des achten Jahres gegen Löschen. Zahlt der Mieter per Lastschrift, nennt die Rechnung kein
Konto zur Überweisung, sondern sagt, dass eingezogen wird, und verweist für den Tag auf das Anschreiben; weist sie wegen
offener Vorauszahlungen einen anderen Betrag zur Zahlung aus als der Brief, verweist sie ebenfalls auf das Anschreiben. Ändert sich danach etwas, folgt eine Berichtigung; nach
einer Rücknahme der Option erst mit der Zustimmung des Finanzamts. Eine Einheit der Art Stellplatz oder Garage fragt am
Mietverhältnis „Vermieten Sie den Stellplatz mit Umsatzsteuer?“: Nein, wenn derselbe Mieter bei dir auch eine Wohnung
oder andere Räume ohne Umsatzsteuer in der Nähe mietet (dann ist der Stellplatz Nebenleistung und steuerfrei), sonst Ja;
eine Option braucht es dafür nicht (§ 4 Nr. 12 Satz 2 UStG). Ist noch kein Status eingetragen, fragt Mietfuchs beim
Speichern, ob du Kleinunternehmer oder regelbesteuert bist; als Kleinunternehmer fällt keine Umsatzsteuer an. Mietkonto,
Abrechnung und Steuer rechnen sie dann mit; die Rechnung für den Stellplatz stellst du noch selbst aus. Auf der Seite Steuer steht die im Jahr vereinnahmte
Umsatzsteuer als eigene Zeile der Einnahmen, Mieten und Umlagen ohne sie; vom Finanzamt erstattete und an das Finanzamt
gezahlte Umsatzsteuer kennt Mietfuchs nicht, und es erstellt keine Umsatzsteuer-Voranmeldung; eine Option nur
für einen Teil der Räume sowie Dauer- und Restrechnung rechnet es nicht.

**Vorwegabzug für Gewerbe** ([#1015](https://github.com/speedone/mietfuchs/issues/1015)): An einer Kostenposition nach
Fläche, Personen, Einheiten oder Anzahl der Geräte trägst du unter „Vorwegabzug für Gewerbe“ einen festen Betrag oder
einen Prozentsatz der Rechnung ein (ein Betrag brutto wie die Rechnung). Dieser Teil geht vorweg an die Einheiten, die
als Gewerbe gewählt sind (unter mehreren nach Fläche, bei „nach Einheiten“ nach Einheiten), den Rest verteilt der
Schlüssel unter den übrigen. Ist eine Einheit nur einen Teil des Zeitraums Gewerbe, zählt sie an diesen Tagen zu den
Gewerbeeinheiten und an den übrigen zum Rest, gewogen nach Fläche mal Tagen. Der Betrag jeder
Seite liegt gleichmäßig auf den Tagen, an denen es dort eine Einheit gibt (eine Auslegung,
[#1591](https://github.com/speedone/mietfuchs/issues/1591)). Liegen an solchen Tagen alle Einheiten einer Seite außerhalb
der Abrechnung, trägst du den Teil dieser Tage selbst; eine Einheit, die im ganzen Zeitraum außerhalb liegt, zählt dabei nicht mit. Ein Abzug des Betriebsstroms folgt dem
Vorwegabzug seiner Stromrechnung im selben Verhältnis.
Die Spalte „Gesamtkosten“ bleibt der Rechnungsbetrag, die Zeile nennt den Abzug, der Rechenweg beide Schritte. Ob ein
Vorwegabzug geboten ist, entscheidet Mietfuchs nicht; das Lexikon erklärt die Lage. Nicht bei Heizkosten (Heizkostenverordnung) und nicht nach
Verbrauch: Gemessenes ziehst du über einen Zwischenzähler am Bezugszähler ab.

## Suche über alle Objekte

Oben in der Seitenleiste, unter dem Logo, öffnet **„Suchen …“** das Suchfenster, ebenso **Strg+K** (am Mac **⌘K**) von
überall und **„/“**, wenn kein Feld den Fokus hat (auf der Seite „Hilfe & Begriffe“ springt „/“ weiter in deren eigenes
Suchfeld). Am Handy steht dafür eine Lupe im Kopf. Gefunden werden Mietverhältnisse, Wohnungen, Objekte,
Kostenpositionen, Zahlungen, Forderungen (auch nach ihrer Nummer), Zähler, Belege, Schäden (Gruppe „Meldungen“), Geräte (Gruppe „Ausstattung“) und
Dokumente aller Objekte, dazu Seiten, Einstellungen,
Anleitungen und Begriffe des Lexikons. Umlaute dürfen fehlen („mueller“ findet „Müller“), Beträge und Daten zählen mit
(„412“, „800 €“, „03.2025“); jedes Wort der Anfrage muss vorkommen. Eine Zahl trifft nur den Anfang einer Zahl: „800“
findet 800,00 €, nicht 1.800,00 €.

Die Treffer stehen in festen Gruppen, je Gruppe die fünf besten, darunter „Alle … anzeigen“. Jede Zeile nennt ab zwei
Objekten ihr Objekt, eine Position oder Zahlung ihren Betrag; der Fuß sagt, wohin Enter führt („Öffnet: Kosten ›
Positionen 2026 · Lindenweg 12“). Ein Mieter, eine Wohnung oder ein Objekt öffnet die Akte, ohne die Seite zu wechseln. Alles andere öffnet Enter an seiner Stelle, wie „Hier beheben →“: Liegt es in einem
anderen Objekt oder Zeitraum, wechselt Mietfuchs dorthin (mit Rückfrage bei offenem Formular) und sagt es. Mit „Nur …“
unter „Suche in:“ suchst du nur im gewählten Objekt. Der Server hält dafür einen Suchindex im Speicher, den er nach einem
Speichern bei der nächsten Suche neu baut; bei 500 Wohnungen in 50 Objekten dauert eine Anfrage wenige Millisekunden
([#1060](https://github.com/speedone/mietfuchs/issues/1060)).

Wie du deine Lage anlegst, steht in Mietfuchs unter **Hilfe & Begriffe**: Anleitungen für das Haus
mit Einliegerwohnung, das Mehrfamilienhaus, die vermietete Eigentumswohnung mit
Hausgeldabrechnung, mehrere Objekte, das Haus mit Laden, Praxis oder Büro, den Laden mit Umsatzsteuer, Garage oder Stellplatz, Pauschale oder Inklusivmiete, die
fertige Abrechnung eines Messdienstes, CO₂-Kosten aufteilen, Heizkosten selbst abrechnen,
Brennstoff mit Tank oder Lager, Kesseltausch und mehrere Heizungen, den Abrechnungszeitraum Mai
bis April, den Mieterwechsel mit Leerstand, die Kaution vom Eingang bis zum Auszug, die Ratenzahlung, die Meldungen der Mieter, das Darlehen, den Kontoauszug
mit dem Zuordnen der Mieteingänge, das Einlesen von Zählerständen aus einer Tabelle, die Anmeldung mit Passwort im Netz und das
Programmfenster, das sich mit einem Mietfuchs im Heimnetz verbindet. Jede nennt, ob sie auf
dich zutrifft, die Schritte mit einem Knopf zur passenden Seite, ein nachgerechnetes Beispiel, die
Rechtslage und was Mietfuchs nicht kann. Dazu kommen Anleitungen zur Mieterhöhung, zu Rauchwarnmeldern vom Erfassen
bis zur Umlage, zu Unterlagen für den Steuerberater und zum Backup, und ein Lexikon der Fachbegriffe.

## Umlageschlüssel

- **Wohnfläche** (gesetzlicher Standard nach §556a BGB)
- **Personenzahl** (personentagesgenau, inkl. Personen-Staffel)
- **Wohneinheiten**
- **Verbrauch (Zähler):** Anteil = Verbrauch der Wohnung ÷ Summe aller Wohnungszähler;
  nur wählbar, wenn Wohnungszähler existieren. Fehlt einer Wohnung der Zähler (etwa der
  selbstgenutzten neben einer Einliegerwohnung mit Zwischenzähler), wird der Hauptzähler zur
  Basis; den Rest einer vermieteten Wohnung ohne Zähler trägt dann der Vermieter, mit Warnung.
  Fehlen Messwerte der eigenen und einer vermieteten Wohnung, schätzt Mietfuchs für die Anlage V nach Fläche und
  Tagen ohne Messwert, welcher Teil des Rests privat ist, und nennt die fehlende Ablesung.
  Ebenso, wenn nur dem Zähler der eigenen Wohnung Ablesungen fehlen: Die Mieter zahlen, was ihre Zähler messen, den Rest trägst du.
  Fehlt einem Mieter mehr als einige Tage, gilt dasselbe, bis du die Ablesung nachträgst; die übrigen zahlen seinen Verbrauch nicht mit.
  Fehlen dem Hauptzähler selbst nur wenige Tage am Anfang oder Ende, rechnet Mietfuchs hoch und sagt es; ohne brauchbaren
  Hauptzähler nennt ein Hinweis die Wohnung und den Zähler, dessen Stand du nachtragen solltest.
  Hast du den Hauptzähler getauscht oder gibt es zwei, zählt zusammen, was beide zeigen.
  Eine Einheit ohne Anschluss (etwa die Garage ohne Wasser) gilt nicht als Wohnung ohne Zähler.
  Den **Allgemeinverbrauch**, also was der Hauptzähler oder ein anderer Bezugszähler mehr misst als
  die Zähler dahinter, kannst du an der Kostenposition selbst verteilen: im Verhältnis der Zähler
  oder nach Fläche, Personen oder Einheiten, auch nur auf bestimmte Wohnungen. Zwischenzähler ohne
  Wohnung (etwa für den Garten) gehen vorher ab und an ein eigenes Ziel. Hast du einen getauscht,
  wähle alten und neuen mit demselben Ziel; der erste Stand des neuen gehört auf den Tag des
  letzten Stands des alten. Liegt der Rest bei ganz
  gemessenen Wohnungen über 20 % des Bezugsverbrauchs, warnt Mietfuchs; gemessene und ungemessene
  Wohnungen in einer Gruppe verteilt es nicht. Ohne Wahl bleibt alles wie bisher.
  Verteilst du Wasser nach Personen oder Fläche, obwohl jede bewohnte Wohnung einen Kaltwasserzähler
  hat, weist Mietfuchs auf § 556a Abs. 1 Satz 2 BGB hin; eine abweichende Vereinbarung im Mietvertrag
  geht vor.
  Bei einer Wohnung mit Zimmern (siehe unten) geht der Zähler der Wohnung zuerst auf die Wohnung und dann nach Fläche
  oder Personentagen auf die Zimmer.
- **Direktzuordnung** an eine Wohnung
- **Vereinbarte Anteile** in Prozent je Wohnung
- **Laut Gemeinschaftsabrechnung:** bei der Eigentumswohnung den eigenen Anteil aus der
  Hausgeldabrechnung übernehmen, nach Miteigentumsanteilen, Fläche oder je Einheit
- **Einzelbeträge** je Mietverhältnis, etwa aus der fertigen Abrechnung eines Messdienstes
- **Anzahl der Geräte:** etwa die Wartung der Rauchwarnmelder nach der Zahl der Melder je Wohnung; nur wählbar, wenn
  unter „Ausstattung & Wartung“ Geräte an Wohnungen eingetragen sind. Gezählt wird je Art und tagesgenau aus
  „Eingebaut seit“ und „Ausgebaut am“: Jede Wohnung trägt ihre Gerätetage durch die aller Wohnungen, eine Zeit ganz
  ohne Geräte verschiebt also nichts zum Vermieter. Gehört eine Wohnung nur einen Teil des Jahres zur Abrechnung, wird
  jeder Teil für sich verteilt; hat in einem Teil keine Wohnung Geräte, trägt dessen Betrag der Vermieter (Grund „keine
  Geräte in diesem Zeitraum“), und ein Hinweis nennt Zeitraum und Betrag. Vom Mieter eingebaute Geräte und Geräte am Haus zählen nicht. Ohne
  Vereinbarung im Mietvertrag gilt die Wohnfläche (§ 556a Abs. 1 Satz 1 BGB): Das Formular fragt danach, und die
  Abrechnung nennt je Mieter ohne Vereinbarung den Betrag, den er kürzen kann.

## Zimmer einer Wohnung (WG)

Vermietest du die Zimmer einer Wohnung einzeln, jeweils mit eigenem Vertrag, legst du die Wohnung mit ihrer
Gesamtfläche an und jedes Zimmer als eigene Einheit; dort wählst du „Liegt als Zimmer in der Wohnung“. Die
Wohnung selbst hat kein Mietverhältnis und keine Nutzung, beides gehört an die Zimmer. Wer ein Haus im Ganzen
vermietet, merkt davon nichts.

- **Fläche:** Jedes Zimmer zählt mit dem Anteil an der Wohnfläche, den es an den Zimmerflächen hat. Die ganze Wohnung mit
  Küche, Bad und Flur zählt so genau einmal. Fehlt die Fläche der Wohnung, rechnet Mietfuchs mit den Zimmerflächen, wie sie
  stehen, und warnt.
- **Einheiten:** Beim Schlüssel „Wohneinheiten“ zählt die Wohnung einmal, nicht je Zimmer.
- **Zähler der Wohnung:** Der Zähler der Wohnung (Kaltwasser, Strom, Sonstiges) erfasst den Verbrauch der Wohnung, nicht
  den des Zimmers. Mietfuchs rechnet ihn deshalb erst der Wohnung zu und teilt ihn dann auf die Zimmer, nach Fläche oder
  nach Personentagen (Auswahl „Zähler der Wohnung auf die Zimmer verteilen nach“ an der Kostenposition). Für Zimmer ohne
  eigenen Zähler gibt es keinen erfassten Verbrauch, der vorginge. Der Verbrauch zählt dabei als gleichmäßig über das Jahr
  verteilt: Liest du den Zähler der Wohnung beim Mieterwechsel in einem Zimmer ab, ändert das die Aufteilung nicht. Das ist
  eine Festlegung ([#1582](https://github.com/speedone/mietfuchs/issues/1582)). Beispiel mit 10 € je m³ und zwei gleich
  großen Zimmern: 10 m³ bis zum Wechsel am 30.06., danach 50 m³. Der frühere Mieter trägt 148,77 €, der neue 151,23 €, das
  andere Zimmer 300 €; nach den Ablesungen wären es 50 €, 250 € und 300 €. Der Unterschied bleibt in der Wohnung.
  Hat ein beteiligtes Zimmer 0 m², rechnet Mietfuchs dafür mit der durchschnittlichen Fläche der übrigen beteiligten Zimmer und
  weist darauf hin; trag dann die Zimmerfläche nach. Das gilt überall, wo die Zimmerflächen zählen: bei Kosten nach Fläche,
  Wohneinheiten oder Geräten, beim Zähler der Wohnung und beim Rest des Hauptzählers, bei den Heizkosten, in der Anlage V und bei einem
  ganzjährig leeren Zimmer auch nach Personen. Fehlt dem Zimmer auch die beheizte Fläche oder der umbaute Raum, gilt
  dort ebenso der Durchschnitt. Nur die Einstufung für die CO₂-Kosten rechnet mit den eingetragenen Flächen, wenn auch die Wohnung keine hat. Hat keines der Zimmer eine Fläche, teilen die beteiligten zu gleichen Teilen. Ein Raum, der
  das ganze Jahr „nicht beteiligt“ ist und kein Mietverhältnis hat, etwa ein Abstellraum, zählt mit 0 m² nicht mit
  ([#1615](https://github.com/speedone/mietfuchs/issues/1615), [#1627](https://github.com/speedone/mietfuchs/issues/1627)).
- **Heizung:** Jeder Zimmermieter ist Nutzer im Sinne der Heizkostenverordnung (§ 1 HeizkostenV), die Verordnung geht
  abweichenden Vereinbarungen vor (§ 2). Mietfuchs legt § 4 Abs. 3 HeizkostenV so aus, dass die Erfassung in den Zimmern
  genügt: Wärme-, Warmwasser- und Heizkostenverteilerzähler gehören an die Zimmer. Wird die Heizung der WG nach Fläche
  oder Personen geteilt, gelten die bekannten Hinweise zum Kürzungsrecht nach § 12 HeizkostenV. Ob eine Gastherme, die nur
  die WG beheizt, unter die Verordnung fällt, ist ungeklärt.
- **Strom und Internet der WG** sind keine Betriebskosten (§ 556 Abs. 1 BGB, § 1 BetrKV), und eine Vereinbarung macht sie
  nicht dazu (§ 556 Abs. 4 BGB). Zulässig ist eine gesonderte Zahlungsabrede neben den Betriebskosten, etwa eine Pauschale
  oder eine Abrechnung nach Zähler. Mietfuchs rechnet solche Positionen auf Wunsch mit ab und weist darauf hin.
- **Umbau zur WG:** Eine bisher im Ganzen vermietete Wohnung behältst du für die alten Jahre, nimmst sie ab dem Umbau per
  Nutzungswechsel heraus und legst eine neue Wohnung mit Zimmern an.

Je Position lässt sich die Verteilbasis auf bestimmte Wohnungen eingrenzen (z. B. Aufzug nur für
die oberen Etagen). Korrekturen der tatsächlich gezahlten Vorauszahlungen (z. B. ausgefallene
Zahlung) direkt in der Abrechnung über „✎ anpassen“.

Zeiträume ohne Mieter (Leerstand), der Anteil selbstgenutzter Wohnungen und von Mietverhältnissen
mit Pauschale oder Inklusivmiete sowie Positionen „Nicht umlagefähig“ trägt der Vermieter. Alle
Beträge werden intern in Cent gerechnet und centgenau verteilt (Hare-Verfahren).

Eine Kostenposition gehört zu dem Abrechnungszeitraum, dem sie beim Erfassen zugeordnet wird;
eine Rechnung über zwei Zeiträume teilt Mietfuchs nach Tagen auf (Heizkosten ausgenommen), von Hand
erfasst wie aus dem Eingang gebucht. Für
Heizung und Warmwasser gibt es eigene Wege (siehe **Heizkosten** oben): die eigene
Heizkostenabrechnung nach der Heizkostenverordnung, die Übernahme einer fertigen
Messdienstabrechnung als Einzelbeträge und die Aufteilung der CO₂-Kosten. Werden Heizkosten ohne
Verbrauchsanteil verteilt, nennt ein Hinweis das Kürzungsrecht des Mieters nach § 12
HeizkostenV. Was Mietfuchs bei der Heizung nicht rechnet, sagt es an Ort und Stelle, etwa die
Vorerfassung nach Nutzergruppen oder eine getrennte Heizkostenabrechnung nach einem
Kesseltausch.

## Ansichten

> Alle Abbildungen zeigen frei erfundene Beispieldaten (ein Mehrfamilienhaus „Lindenweg 12,
> 12345 Musterstadt“ mit selbstgenutzter Dachwohnung und Garage, dazu eine vermietete
> Eigentumswohnung), ohne echte Personen, Adressen oder Kontodaten. Die Bilder entstehen mit
> `npm run screenshots` neu.

![Cockpit: der Stand der Abrechnung auf einen Blick](screenshots/cockpit.png)

| Abrechnung je Mieter, mit Rechenweg | Mietkonto (Soll/Ist je Monat) |
| --- | --- |
| [![Abrechnung](screenshots/abrechnung.png)](screenshots/abrechnung.png) | [![Mietkonto](screenshots/mietkonto.png)](screenshots/mietkonto.png) |

| Unterlagen: nach Kostenart | Auswertung prüfen im Eingang: verknüpfen statt doppelt erfassen |
| --- | --- |
| [![Unterlagen: nach Kostenart](screenshots/belegordner.png)](screenshots/belegordner.png) | [![Auswertung prüfen](screenshots/auswertung-pruefen.png)](screenshots/auswertung-pruefen.png) |

| Kosten | Kosten: Überblick & Vorjahr |
| --- | --- |
| [![Kosten](screenshots/kosten.png)](screenshots/kosten.png) | [![Überblick & Vorjahr](screenshots/kostenvergleich.png)](screenshots/kostenvergleich.png) |

| Steuer-Übersicht (Anlage V) mit Eigennutzung | Zähler |
| --- | --- |
| [![Steuer / Anlage V](screenshots/steuer.png)](screenshots/steuer.png) | [![Zähler](screenshots/zaehler.png)](screenshots/zaehler.png) |

| Berichte: nach Fragen geordnet, für ein oder alle Objekte |
| --- |
| [![Berichte](screenshots/berichte.png)](screenshots/berichte.png) |

<sub>Weitere Ansichten: [Stammdaten](screenshots/stammdaten.png), [Suche über alle Objekte](screenshots/suche.png), [Hilfe mit Anleitungen je Vermietungsart](screenshots/hilfe.png).</sub>
