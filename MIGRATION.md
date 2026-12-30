# Daten aus einer älteren Mietfuchs-Version übernehmen

Diese Anleitung ist für Sie, wenn Sie Mietfuchs schon einmal benutzt haben und Ihre Daten in die
aktuelle Version bekommen wollen. Sie brauchen dafür keine technischen Kenntnisse.

Bis einschließlich Version 0.7.1 lagen Ihre Daten in einer Datei namens `db.json`. Seitdem liegen
sie in einer Datenbank, der Datei `mietfuchs.sqlite` im selben Ordner. **Sie müssen dafür nichts
tun.** Beim ersten Start wandern vorhandene Daten von selbst hinüber, und Mietfuchs sagt Ihnen in
der Oberfläche, dass es passiert ist.

Bevor der Umzug gilt, rechnet Mietfuchs Abrechnung, Verbrauchsübersicht, Mietkonto und
Steuerübersicht für jedes Jahr, in dem etwas erfasst ist, aus beiden Beständen nach und
vergleicht sie **auf den Cent**. Weicht ein einziger ab, wird nichts übernommen, und Sie erfahren,
in welchem Jahr und in welcher Zahl.

Suchen Sie sich unten heraus, was auf Sie zutrifft.

---

## Nach dem Update fragt Mietfuchs nach einem Passwort

Ab Version 0.17 schützt Mietfuchs Ihre Daten mit einem Passwort, sobald andere Geräte es erreichen
können: im Docker-Container, als Programmdatei, als Linux-Paket und im Programmfenster mit „Zugriff
aus dem Heimnetz“. Nutzen Sie das Programmfenster (auch die App aus dem Microsoft Store) ohne
„Zugriff aus dem Heimnetz“, ändert sich für Sie nichts.

**Sie hatten schon Daten:** Dann bleibt zunächst alles, wie es war, Mietfuchs ist weiter ohne
Passwort erreichbar. Unten in der Seitenleiste steht „Ohne Passwort im Netz“; ein Klick führt zur
Karte „Anmeldung“ in den Einstellungen, dort legen Sie ein Passwort fest. **Ab Version 1.0.0-rc.1, der ersten Testversion von 1.0, verlangt Mietfuchs das Passwort.** An Ihren Daten ändert sich dadurch nichts.

**Mietfuchs zeigt „Passwort festlegen“ und fragt nach einem Einrichtungscode:** Das geschieht bei
einem neuen Datenordner und nach dem Zurücksetzen. Der Code hat zwölf Zeichen in drei Gruppen, etwa
`K7QM-4XPA-9TRW`, und gilt einmal. Sie finden ihn hier:

- **Programmdatei:** Der Browser öffnet die Seite mit dem Code schon eingetragen. Sonst steht er im
  Konsolenfenster und in der Datei `einrichtungscode.txt` im Ordner `data` neben der Programmdatei.
- **Linux-Paket:** Der Browser öffnet die Seite mit dem Code schon eingetragen. Sonst steht er in
  der Ausgabe im Terminal und in `~/.local/share/mietfuchs/einrichtungscode.txt`.
- **Docker:** `docker compose logs mietfuchs` zeigt die Zeile „Einrichtungscode: …“.
- **Programmfenster:** Dort braucht es keinen Code; die Karte „Zugriff aus dem Heimnetz“ fragt beim
  Einschalten nach dem Passwort.

Das Passwort braucht mindestens 15 Zeichen, Leerzeichen sind erlaubt; die Seite schlägt einen Satz
aus mehreren Wörtern vor. Danach melden Sie sich auf jedem Gerät damit an.

**Ohne Passwort weiter:** Wollen Sie (noch) keines, wählen Sie auf derselben Seite „Ohne Passwort
weiter“. Dann kann jedes Gerät in Ihrem Netz Ihre Daten öffnen und ändern. Ein Passwort legen Sie
später unter *Einstellungen → Zugang & Geräte → Anmeldung* fest; den Code dafür nennen Konsolenfenster bzw. Protokoll
bei jedem Start.

**Passwort vergessen:** Legen Sie im [Datenordner](#wo-der-datenordner-liegt) eine leere Datei mit
dem Namen `passwort-zuruecksetzen` an und laden Sie die Seite neu. Im Docker-Container geht das mit

```bash
docker compose exec mietfuchs touch /app/server/data/passwort-zuruecksetzen
```

Mietfuchs löscht dann das Passwort, meldet alle Geräte ab, entfernt die Datei und nennt einen neuen
Code (Konsolenfenster, Terminal bzw. `docker compose logs mietfuchs`). Ihre Daten bleiben unberührt.

Das Passwort steht in der Datei `zugang.json` im Datenordner, als Hash, nicht im Klartext. Sie geht
nicht ins Backup und nicht in den Umzug: Nach dem Einspielen auf einem neuen Rechner legen Sie
das Passwort dort neu fest. Ebenso bleibt das Zertifikat im Ordner `tls/` draußen; ein
[gekoppeltes Programmfenster](docs/installation.md#programmfenster-mit-mietfuchs-im-heimnetz-verbinden)
meldet nach dem Umzug auf einen neuen Rechner ein anderes Zertifikat (über einen Proxy wie Caddy:
dass es das Fenster nicht mehr kennt), und Sie koppeln es mit einem neuen Code neu. Eine ältere Version als 0.17 kennt das Passwort nicht; gehen Sie zu ihr
zurück, ist Mietfuchs im Netz wieder ohne Anmeldung erreichbar.

---

## Docker mit Caddy: Adressen in `MIETFUCHS_HOSTS`

Ab Version 0.17 nimmt `deploy/compose.caddy.yml` die Adressen aus der Angabe `MIETFUCHS_HOSTS`;
Caddyfile und Mietfuchs lesen dieselbe. Am einfachsten steht sie in einer Datei `.env` neben der
Compose-Datei:

```
MIETFUCHS_HOSTS=localhost, 192.168.178.23, nas.fritz.box
```

Übernehmen Sie die neue compose.caddy.yml, behalten aber Ihr bisheriges Caddyfile mit eigenen
Adressen, tragen Sie dieselben Adressen in `MIETFUCHS_HOSTS` ein. Sonst antwortet Mietfuchs unter
einer eigenen Domain wie `mietfuchs.example.org` nicht mehr („Mietfuchs antwortet nicht unter dem
Namen …“). IP-Adressen, Namen ohne Punkt und Namen im Heimnetz wie `nas.fritz.box` gehen im Browser
weiter; um ein Programmfenster über Caddy zu koppeln, muss der Name in `MIETFUCHS_HOSTS` stehen. Wer
nur das Image aktualisiert (`docker compose pull` und `docker compose up -d`), behält seine Dateien
und muss nichts tun. Einzelheiten: [Docker](docs/docker.md#mit-https-im-heimnetz-composecaddyyml).

---

## Mietkonto: Rückstand ab dem Fälligkeitstag

Ab Version 0.17 zählt ein Monat ab dem Tag nach dem spätesten erwarteten Eingang der Miete als
Rückstand, nicht mehr erst ab dem Ersten des Folgemonats. Der laufende Monat erscheint deshalb bei
Verträgen ab dem 02.09.2001 schon ab etwa dem 10. bis 14. als Rückstand. Regelt Ihr Mietvertrag die Fälligkeit anders, tragen
Sie das in den Stammdaten am Mietverhältnis unter „Fälligkeit der Miete“ ein. Keine Zahl einer
Abrechnung ändert sich.

---

## Kaution: Der bisherige Stand bleibt

Ab Version 0.18 lässt sich die Kaution am Mietverhältnis führen. Am Bestand ändert das Update nichts:
Ohne Kautionsbuchung gilt weiter der Kautionsstatus, den Sie bisher gewählt haben, und keine Zahl in
Mietkonto, Abrechnung oder Steuerübersicht ändert sich. Wollen Sie die Kaution führen, legen Sie in den
Stammdaten am Mietverhältnis unter „Mehr“ bei „Kaution führen“ die Eingänge an; ab der ersten Buchung ergibt sich der
Stand aus den Buchungen. Haben Sie die Kaution bisher als Mietzahlung erfasst und erkennt die Seite Steuer
das unter „Ist das die Kaution?“, buchen Sie sie dort mit „Als Kaution umbuchen“ um.

---

## Mietkonto, Steuer und Umsatzsteuer: Was sich mit 0.23 ändern kann

Version 0.23 behebt Fehler im Mietkonto, in der Steuerübersicht und bei der Umsatzsteuer. Abgeschlossene
Abrechnungen und ausgestellte Rechnungen bleiben, wie sie sind; rechnet Mietfuchs heute anders, zeigt die Seite
Abrechnung die Abweichung je Mieter.

- **Mietkonto**: Nennt die erste erfasste Mietzahlung eines Mietverhältnisses im Verwendungszweck den Vormonat,
  etwa „Miete Januar“ am 10.02., beginnt das Konto jetzt mit diesem Monat. Ist die Zahlung des folgenden Monats nicht
  erfasst, steht er danach offen; tragen Sie ihn mit „Monate als bezahlt erfassen“ nach. In anderen Fällen verschwindet
  ein Rückstand, der keiner war: bei einer ersten Zahlung zum Monatsende für den Folgemonat, bei einer Rückzahlung als
  frühester Buchung und bei den übrigen Mietern eines Objekts, wenn ein Mieter per Dauerauftrag zum Monatsende zahlt.
  Monate, deren Miete ganz mit einer Vergütung für Hauswarttätigkeiten verrechnet wird, gelten als bezahlt.
- **Steuerübersicht**: Wird bei einem Mieter eine Vergütung für Hauswarttätigkeiten mit der Miete verrechnet, zählt
  die Verrechnung jetzt in jedem Monat als Mieteinnahme, auch vor der ersten erfassten Zahlung. Die Einnahmen können
  sich dadurch ändern. Haben Sie Zahlen schon in Ihre Steuererklärung übernommen, vergleichen Sie sie.
- **Umsatzsteuer**: Bei Mietern mit Umsatzsteuer kann die heutige Rechnung von einer schon ausgestellten abweichen,
  etwa wenn das Mietkonto erst im Laufe des Jahres beginnt oder Sie die Vorauszahlungen mit „✎ anpassen“ korrigiert
  haben. Öffnen Sie die Abrechnung wieder und schließen sie neu ab, stellt Mietfuchs eine Berichtigung aus.

---

## Steuer, Müllmeldung und verkaufte Objekte: Was sich mit 0.28 ändern kann

Version 0.28 behebt Fehler, die eine schon abgegebene Erklärung oder Meldung betreffen können. Prüfen Sie nur, was auf
Sie zutrifft:

- **Zuerst: Kennt Mietfuchs den Tag des Kaufs oder Verkaufs?** Ohne ihn rechnen Steuer und Müllmeldung wie bisher, und
  der Fehler bleibt unbemerkt. Beim Kauf tragen Sie den Tag in den Stammdaten am Objekt ein, im Abschnitt „Für die
  Steuer (Anlage V)“ unter „Eigentumsübergang am“. Ein verkauftes oder übertragenes Objekt archivieren Sie mit dem Tag
  des Übergangs und dem Grund „verkauft“ oder „übertragen“. Vergleichen Sie erst danach.
- **Steuerübersicht, verbilligte Vermietung**: Seit Version 0.13 zog Mietfuchs im Jahr eines Kaufs oder Verkaufs zu
  viele Werbungskosten ab, wenn das Mietverhältnis erst ab dem Kauf oder nur bis zum Verkauf erfasst ist. Betroffen
  sind nur Wohnungen, die unter der Hälfte der ortsüblichen Miete vermietet waren. Öffnen Sie die Seite Steuer für
  dieses Jahr und für spätere Jahre mit Kosten und vergleichen Sie die Zahlen mit Ihrer Erklärung. Weichen sie ab,
  klären Sie mit Ihrem Steuerberater, ob sie zu berichtigen ist.
- **Müllmeldung**: Seit Version 0.24 zählten Monate vor dem Eigentumsübergang und nach dem Archivieren mit, sobald ein
  Mietverhältnis für sie erfasst war. Haben Sie ein Objekt im Lauf eines gemeldeten Jahres gekauft oder verkauft,
  vergleichen Sie Ihre Meldung mit dem Bericht „Müllmeldung“ auf der Seite „Berichte“.
- **Mieterhöhung**: Haben Sie seit Version 0.19 eine Ablehnung oder nur eine teilweise Zustimmung eingetragen, fehlte
  danach die Frist für eine Klage auf Zustimmung. Läuft noch eine, steht sie jetzt im Cockpit unter „Demnächst fällig“
  als „Klagefrist zur Mieterhöhung“ mit dem Namen der Wohnung. Wollen Sie nicht klagen, ist nichts zu tun.
- **Verkaufte oder übertragene Objekte**: Haben Sie ein Objekt als verkauft oder übertragen archiviert, stehen Mieten
  nach dem Übergang im Mietkonto nicht mehr offen. Rückstände von davor bleiben.

---

## Abrechnung und Anlage V: Was sich mit 0.30 ändern kann

Version 0.30 berichtigt Beträge in der Abrechnung und in der Anlage V, die fast alle auch in 0.29 falsch waren.
Abgeschlossene Abrechnungen bleiben, wie sie sind; offene rechnet Mietfuchs neu. Haben Sie eine betroffene Abrechnung
schon verschickt, prüfen Sie, ob Sie einem Mieter zu viel berechnet haben. Hätte er mehr zahlen müssen, können Sie das in
der Regel nicht mehr nachfordern, wenn seit dem Ende des Zeitraums mehr als zwölf Monate vergangen sind (§ 556 Abs. 3 BGB).

**Die Anlage V kann sich auch für abgeschlossene Jahre ändern.** Aus der abgeschlossenen Abrechnung übernimmt sie in der
Regel nur den Anteil Ihrer eigenen Wohnung. Die Kürzung bei verbilligter Vermietung, den Teil von Wohnungen außerhalb der
Abrechnung und Jahre mit Kauf oder Verkauf rechnet sie jedes Mal neu, jetzt also mit den Korrekturen. Die Abrechnungen
Ihrer Mieter ändern sich dadurch nicht. Haben Sie die Steuererklärung für ein solches Jahr schon abgegeben, vergleichen
Sie die Beträge der Seite Steuer mit denen in Ihrer Erklärung. Weichen sie ab, holen Sie fachlichen Rat ein, etwa bei
Ihrem Steuerberater.

**So prüfen Sie am einfachsten:** Öffnen Sie Ihre abgeschlossenen Abrechnungen. Rechnet Mietfuchs heute anders, steht es in
der Karte „Zu prüfen“, je Mieter mit Betrag. Fälle, in denen Sie erst etwas eintragen müssen, und Änderungen in der Anlage V
erkennen Sie so nicht.

Die folgende Liste nennt die Lagen, in denen Sie etwas prüfen sollten; sehr seltene stehen nur im
[Changelog](CHANGELOG.md):

- **Zuerst: Sie vermieten verbilligt, und die Wohnung gehört ganz oder zeitweise nicht zur Abrechnung.** Vereinbarte
  Vorauszahlungen zählen für diese Zeit jetzt von selbst. Ist keine vereinbart und könnten die fehlenden Umlagen die
  Einordnung ändern, **kürzt Mietfuchs zunächst nicht**, und der abziehbare Betrag ist womöglich zu hoch. Tragen Sie auf
  der Seite Steuer in der Karte „Verbilligte Vermietung“ unter „Direkt gezahlte Kosten“ ein, was der Mieter im Monat
  gezahlt hat, oder 0 €, bevor Sie Zahlen übernehmen. Haben Sie dort früher schon die Vorauszahlung eingetragen, zählt sie
  jetzt doppelt: Löschen Sie den Eintrag. Gehört die Wohnung wieder zur Abrechnung, tragen Sie ab diesem Monat 0 € ein.
- **Das Haus hat einen Hauptzähler, und bei einem Mieter fehlt eine Ablesung.** Die übrigen Mieter zahlten seinen Verbrauch
  mit. Beispiel: je 400,00 €, jetzt 333,33 €. Den fehlenden Teil tragen zunächst Sie. Tragen Sie die Ablesung nach oder
  schätzen Sie sie; bei verschickten Abrechnungen prüfen Sie, ob die übrigen Mieter zu viel gezahlt haben. Dasselbe gilt für
  eine fehlende Ablesung in Ihrer eigenen Wohnung oder einer Wohnung außerhalb der Abrechnung.
- **Der Hauptzähler wurde getauscht, und alter und neuer sind länger als 14 Tage zugleich abgelesen.** Die Mieter zahlten zu
  viel. Beispiel: 1.000,00 € statt 200,00 €. Bei zwei Wasseranschlüssen genügten einige gemeinsame Tage. Tragen Sie Endstand
  und Anfangsstand zum Tag des Tauschs ein und prüfen Sie verschickte Abrechnungen.
- **Als Brennstoff ist nur eine Gutschrift oder eine kleine Rechnung gekennzeichnet.** Der Abzug für Ihren Anteil an den
  CO₂-Kosten fehlte, die Mieter zahlten zu viel. Wählen Sie bei jeder Brennstoffrechnung unter „Teil der Heizkosten“
  „Brennstoff/Energie“ und rechnen Sie neu ab.
- **Sie heizen mit Heizöl, Flüssiggas oder Pellets aus einem Vorrat, und an der Rechnung fehlt „Brennstoff/Energie“.**
  Verteilt wird dann die Rechnung statt des Verbrauchs. Wählen Sie die Angabe unter „Teil der Heizkosten“ und verknüpfen Sie
  die Rechnung auf der Seite Heizkosten mit ihrer Lieferung; der Betrag ändert sich erst dann.
- **Sie haben größeren Erhaltungsaufwand auf mehrere Jahre verteilt und das Haus in dieser Zeit verkauft.** Die Raten liefen
  nach dem Verkauf weiter; jetzt zählt der Rest im Jahr des Übergangs. Prüfen Sie das Datum des Übergangs am archivierten
  Objekt und die Anlage V ab dem Jahr des Verkaufs.
- **Sie nutzen einen Teil des Hauses selbst oder überlassen Wohnungen unentgeltlich oder verbilligt, und vereinbarte
  Anteile oder Einzelbeträge ergeben weniger als die ganze Rechnung.** Der nicht umgelegte Rest galt in der Anlage V immer
  als abziehbar. Jetzt zählt er nach Fläche und Tagen für alle beteiligten Wohnungen, und der abziehbare Betrag sinkt.
  Sehen Sie die Anlage V dieser Jahre neu an.
- **Sie nutzen selbst oder überlassen unentgeltlich oder verbilligt, und eines davon trifft zu:** Bei einer selbst genutzten
  Einheit fehlt die Fläche, etwa bei der Garage; zwei Mietverhältnisse einer Wohnung überschneiden sich; am Zähler einer so
  überlassenen Wohnung fehlt eine Ablesung; Sie vermieten Zimmer; Sie haben Einzelbeträge oder feste Anteile vereinbart; eine
  Einheit gehörte zeitweise nicht zur Abrechnung. Der abziehbare Betrag konnte zu hoch oder zu niedrig sein. Tragen Sie
  Fehlendes nach und sehen Sie die Anlage V neu an.
- **Sie wohnen selbst im Haus und legen nach Personen um.** Fehlen bei Ihrer Wohnung die „Personen im eigenen Haushalt“,
  während eine andere Wohnung leer steht, war in der Anlage V zu viel abziehbar; jetzt gilt der Betrag als privat, bis
  Sie die Zahl in den Stammdaten eintragen. Tage, an denen für niemanden eine Person eingetragen ist, teilt die Anlage V
  jetzt nach Fläche auf Ihre und die übrigen Wohnungen auf. Der abziehbare Betrag kann dadurch steigen oder sinken; die
  Abrechnungen der Mieter ändern sich durch beides nicht.
- **Sie wohnen selbst im Haus, und es gibt einen Hauptzähler.** Fehlte am Zähler Ihrer Wohnung eine Ablesung, konnten die
  Mieter Ihren Verbrauch mitzahlen, und in der Anlage V galt der Rest des Hauptzählers zu oft als abziehbar. Tragen Sie
  fehlende Stände nach, notfalls geschätzt, und sehen Sie Abrechnung und Anlage V neu an.
- **Sie haben im Lauf eines Jahres gekauft oder verkauft** und im Haus selbst gewohnt oder verbilligt vermietet. Privater
  und gekürzter Teil konnten zu hoch oder zu niedrig sein. Sehen Sie die Anlage V dieses Jahres neu an, bei verteiltem
  Erhaltungsaufwand auch die der Folgejahre.
- **Sie rechnen die Heizkosten mit Mietfuchs ab.** Läuft ein Mietverhältnis weiter, obwohl Sie die Wohnung schon selbst
  nutzen, trug der Mieter Heizkosten auch für diese Zeit. Überschneiden sich zwei Mietverhältnisse einer Wohnung, und sei
  es um einen Tag, zahlten die Nachbarn mit. Berichtigen Sie Einzug, Auszug oder Nutzungswechsel; die Hinweise der
  Abrechnung nennen beides. Liegt die Ablesung bei einem Mieterwechsel mehr als einen Monat daneben, fragt Mietfuchs jetzt nach
  und verteilt bis dahin nicht; die Frage steht auf der Seite Heizkosten in der Karte „Ablesungen“.
- **Das Haus hat mehrere Heizungen, und an einer Heizposition ist keine gewählt.** Dann zahlen auch Mieter an einer anderen
  Heizung mit. Der Betrag bleibt, aber die Abrechnung warnt jetzt. Wählen Sie die Heizung an der Position.
- **Sie haben Heizrechnungen aus dem Eingang gebucht, und Ihre Heizung hat eine eigene Heizperiode oder wurde getauscht.** Die
  Rechnung kann in der Heizperiode davor oder an der alten Heizung stehen. War die Heizkostenabrechnung schon abgeschlossen,
  kam sie in die Abrechnung des Jahres und wurde dort auf alle Mieter verteilt. Sie bleibt dort, bis Sie es ändern.
- **Ein Mieter wohnt in einer Wohnung, die als selbst genutzt eingetragen ist.** Er bekam keine Abrechnung, und seine
  Vorauszahlungen wurden nirgends angerechnet. Stellen Sie die Nutzung ab dem Einzug um; die Abrechnung sagt es jetzt.
- **Sie haben im Eingang eine Nachforderung mit einer schon abgerechneten Position verknüpft.** Sie konnte deren Betrag
  ersetzen, statt dazuzukommen. Prüfen Sie den Betrag dieser Positionen.
- **In alten Daten steht ein Datum, das es nicht gibt oder das anders geschrieben ist**, etwa „30.02.“ oder „2020-1-5“. Ein
  Mieter konnte aus der Verteilung fallen, eine Ablesung oder Vorauszahlung nicht zählen. Mietfuchs nennt solche Daten jetzt
  unter Einstellungen im Reiter „Daten & Sicherung“.
- **Eine Wohnung bekommt ihr Warmwasser aus einem Boiler oder Durchlauferhitzer und hat dafür einen eigenen Zähler.** Es
  zählte beim Kaltwasser doppelt. Das ändert sich erst, wenn Sie bei der Wohnung unter „Weitere Angaben - Anschlüsse“ das
  Häkchen „Warmwasser“ entfernen. Dieser Mieter zahlt dann weniger, die übrigen mehr.
- **Sie verteilen nach Personen, und an manchen Tagen zählt in keiner beteiligten Wohnung eine Person**, etwa weil alle
  „ausgenommen“ sind. Diese Tage tragen jetzt Sie und nicht mehr die Mieter der übrigen Zeit. Zu viel trug ein Mieter auch,
  wenn sein Einzug nachträglich verschoben wurde, und die übrigen, wenn einer leeren Einheit mit Nutzungswechsel die Fläche fehlt.
- **Sie vermieten Zimmer an einem gemeinsamen Zähler, oder Sie verteilen den Allgemeinverbrauch „im Verhältnis der Zähler“.**
  Gehört eine Wohnung oder ein Zimmer ganz oder zeitweise nicht zur Abrechnung, fehlen Personenzahlen oder überschneiden sich
  Mietverhältnisse, konnten die Anteile zu hoch oder zu niedrig sein. Tragen Sie fehlende Personenzahlen ein, auch bei einem
  selbst genutzten Zimmer, und sehen Sie die Abrechnung neu an.
- **Sie haben eine Ablesung mit Zählerwechsel gelöscht oder verschoben oder zwei Wechsel an einem Tag eingetragen.** Der
  Verbrauch konnte falsch sein. Prüfen Sie ihn auf der Seite Zähler.
- **Ein Mieter erledigt eine Arbeit zeitweise selbst, und seine Wohnung gehört zeitweise nicht zur Abrechnung.** Sein Anteil
  war zu hoch oder zu niedrig; die übrigen Mieter betrifft es nicht.
- **Sie verteilen nach Wohnungszählern ohne Hauptzähler, und bei einem Mieter fehlt ein Teil der Ablesungen.** Die
  Beträge bleiben gleich, aber die Abrechnung warnt jetzt: Der Nachbar zahlt sonst zu viel. Tragen Sie die Ablesung oder
  eine Schätzung ein.
- **Sie nutzen den Vorwegabzug für Gewerbe, und eine Einheit wechselte im Jahr zwischen Wohnen und Gewerbe.** Die Anteile
  der Mieter können sich in beide Richtungen ändern, und in der Anlage V der private Teil. Dieser konnte auch
  ohne Wechsel falsch sein, wenn eine Einheit außerhalb der Abrechnung lag. Sehen Sie beides neu an.
- **Sie haben einen Zwischenzähler getauscht, etwa für den Garten.** Die Position wurde nicht verteilt, Sie trugen alles. Wählen
  Sie an der Position beide Zähler mit demselben Ziel; der erste Stand des neuen gehört auf den Tag des letzten Stands des alten.
- **Sie haben eine Ratenvereinbarung über einen Mietrückstand.** Nach einer zurückgegangenen Zahlung nannte Mietfuchs pünktlich
  gezahlte Raten überfällig. Sehen Sie die Vereinbarung noch einmal an, wenn Sie deswegen gemahnt haben.
- **Sie haben einen Vorschlag für die neue Vorauszahlung übernommen.** Er konnte zu hoch oder zu niedrig sein, vor allem
  nach einem Einzug im Jahr oder bei eigener Heizperiode. Vergleichen Sie ihn mit dem neuen; die Abrechnung selbst war
  davon nicht betroffen.
- **Sie lesen Kontoauszüge ein.** Kam eine Lastschrift oder Überweisung zurück, ohne dass die Bank sie als Storno
  kennzeichnete, schlug Mietfuchs sie als „Nachzahlung oder Guthaben“ vor. Haben Sie das so gebucht, gilt die Miete
  als bezahlt, obwohl sie offen ist. So berichtigen Sie es: Öffnen Sie im Mietkonto im Reiter „Kontoauszug“ „Erledigte Umsätze
  zeigen“, wählen Sie beim Umsatz „Lösen …“ und dann „Lösen und Zahlung löschen“, und buchen Sie den Ausgang neu als „Miete“,
  nur mit dem Mietbetrag. Ebenso lösen Sie eine Kaution, die als Miete gebucht ist, weil sie genau so hoch ist, und buchen den
  Eingang neu als „Kaution erhalten“. Laufen über das
  Konto auch private Umsätze, kann eine Rücklastschrift ganz fehlen, und erneutes Einlesen meldet sie meist nicht: Vergleichen
  Sie mit Ihrer Bank und erfassen Sie eine fehlende im Mietkonto als Zahlung der Art „Miete“ mit Minus, am Tag der Rückgabe
  und ohne das Entgelt der Bank. Auszüge aus einem ZIP
  konnten Umsätze doppelt speichern; die Karte „Konten“ im Reiter „Kontoauszug“ nennt sie und den Weg, sie zu berichtigen.
- **Sie haben Mietverhältnisse aus einer Tabelle eingelesen.** Aus „850.000“ konnten 850.000 € statt 850 € werden. Prüfen
  Sie Miete und Vorauszahlung.

Alle Fälle mit Beispielen und die bekannten Grenzen stehen im [Changelog](CHANGELOG.md).

---

## Sie wechseln von der Programmdatei zum Programm mit eigenem Fenster

Seit Version 0.15 gibt es Mietfuchs unter Windows und macOS als eigenes Programm mit eigenem Fenster:
aus dem Microsoft Store, mit dem Installer `Mietfuchs-Setup-<Version>.exe` oder als `.dmg` für den
Mac. Die bisherige Programmdatei (`mietfuchs-win.exe`, `mietfuchs-macos-…`) hatte ihre Daten im
Ordner `data` neben sich, das neue Programm hat sie in Ihrem Benutzerordner (Windows
`%USERPROFILE%\Mietfuchs`, macOS `~/Library/Application Support/Mietfuchs`). **Den Umzug erledigt
das neue Programm selbst**, auch das aus dem Microsoft Store:

1. Installieren Sie das neue Programm, wie im
   [Installation](docs/installation.md#installation-unter-windows-und-macos) beschrieben.
2. Beenden Sie das alte Mietfuchs, mit *Mietfuchs beenden* unten in der Seitenleiste oder indem Sie
   sein Konsolenfenster (auf dem Mac das Terminal) schließen. Läuft es noch, bietet das neue
   *Altes Mietfuchs beenden* an.
3. Starten Sie das neue Mietfuchs. Findet es Ihre Daten, zeigt es „Wir haben Ihre bisherigen
   Mietfuchs-Daten gefunden“ mit Ort, letzter Änderung und der Zahl der Objekte und
   Mietverhältnisse. Klicken Sie auf **Daten übernehmen**.

Gesucht wird zuerst dort, wo die Programmdatei zuletzt lief (ab Version 0.14.1 merkt sie sich den
Ort), unter Windows auch in `%LOCALAPPDATA%\Mietfuchs`. Nur wenn dort nichts liegt, sucht es in
Downloads, Schreibtisch und Dokumente, auch in OneDrive. Auf dem Mac fragt macOS dabei, ob Mietfuchs auf diese Ordner zugreifen
darf. Findet Mietfuchs nichts, fragt es „Haben Sie Mietfuchs schon einmal benutzt?“. Nach
*Ja, Daten übernehmen* haben Sie zwei Wege:

- *Ordner der alten Programmdatei wählen …*, wenn Sie wissen, wo sie liegt.
- Über ein Backup: Starten Sie das alte Mietfuchs noch einmal, klicken Sie dort unter
  *Einstellungen* auf **Backup herunterladen (ZIP)** und im neuen auf **Backup einspielen**.
  Schlüssel für einen KI-Dienst sind nicht im Backup; tragen Sie sie danach neu ein.

**Übernommen wird als Kopie**: Datenbank, Belege und Briefpapier, auch eine alte `db.json` aus den
ersten Fassungen. Mietfuchs vergleicht die Kopie mit dem Original und schaltet erst dann um. Bei
großen Beständen zeigt es den Fortschritt, und Sie können abbrechen; dann bleibt alles, wie es war.
Der Papierkorb gelöschter Belege zieht mit. Die automatischen Vorversionen (`vorversionen/`) und die
Sicherungen vor Updates (`mietfuchs.sqlite.vor-…`) bleiben im alten Ordner; das neue Programm legt
ab dann eigene an.

**Ihr alter Ordner bleibt liegen.** Beim Weg über den Ordner bekommt er nur einen Vermerk, die
Dateien `umgezogen.json` und `UMGEZOGEN.txt` mit dem neuen Ort. Eine aktuelle Programmdatei zeigt
ihn danach nur noch zum Ansehen („Nur noch zum Ansehen“), damit es keine zwei Bestände gibt. Ältere
Programmdateien kennen den Vermerk nicht: Was Sie dort noch ändern, fehlt im neuen Mietfuchs. Ändert
jemand trotzdem noch etwas im alten Mietfuchs, sagt Ihnen das neue es und bietet
„Neueren Stand übernehmen …“ an.

Später geht die Übernahme jederzeit in den Einstellungen unter „Daten aus bisherigem Mietfuchs
übernehmen …“. Haben Sie im neuen Programm schon Daten, ersetzt Mietfuchs sie nur nach Rückfrage
und legt sie vorher als `mietfuchs.sqlite.vor-restore` beiseite.

Lag Ihre Mac-Programmdatei im Ordner *Programme*, nutzt das neue Programm deren Daten in
`~/Library/Application Support/Mietfuchs` direkt, ohne Umzug. Starten Sie die alte dann nicht mehr.
Solange die alte läuft, startet das neue nicht, sondern sagt „Mietfuchs läuft bereits mit denselben
Daten …“. Programmdateien vor 0.15 prüfen das umgekehrt nicht.

Läuft alles im neuen Programm, können Sie die alte Programmdatei löschen. Den alten Ordner `data`
heben Sie am besten noch eine Weile als Sicherung auf.

---

## Sie haben noch den ganzen Datenordner

Das ist der Normalfall, und er ist der einfachste: **Sie tun nichts.**

Installieren Sie die neue Version und starten Sie sie. Beim ersten Start wandern Ihre Daten in die
Datenbank. Danach liegen im Ordner:

| Datei | Was sie ist |
| --- | --- |
| `mietfuchs.sqlite` | Ihre Daten, ab jetzt die maßgebliche Ablage |
| `db.json.abgeloest` | Ihre bisherige Datei, unverändert, als Rückweg |
| `umstieg-protokoll.txt` | was übernommen wurde |
| `uploads/` | Ihre Belege, unverändert |

Die alte Datei heißt nur deshalb anders, damit klar ist, dass sie nicht mehr mitgeschrieben wird.
Ihr Inhalt bleibt, wie er war. Löschen Sie sie ruhig erst, wenn Sie ein paar Wochen zufrieden
gearbeitet haben.

---

## Sie haben nur ein Backup-Archiv

Also die ZIP-Datei, die beim Klick auf „Backup herunterladen (ZIP)“ entsteht.

1. Installieren und starten Sie die neue Version.
2. Gehen Sie auf **Einstellungen** und wählen Sie im Reiter **Daten & Sicherung** **Backup einspielen …**.
3. Wählen Sie Ihre ZIP-Datei aus.

**Das gilt auch für alte Archive**, die noch keine Datenbank enthalten, weil es sie damals nicht
gab. Mietfuchs erkennt das und baut die Datenbank aus den eingespielten Daten neu auf, mit
derselben centgenauen Nachrechnung wie oben.

Zwei Dinge, die Sie wissen sollten. Einspielen erwartet das **Archiv**, also die ZIP-Datei,
und keine einzelne Datei. Das hat sich nicht geändert: Mietfuchs nimmt hier seit jeher ein ZIP.
Gelockert wurde die Anforderung sogar, denn früher musste eine `db.json` darin sein, heute genügt
eines von beidem. Und Ihr bisheriger Stand wird vorher beiseitegelegt, als
`mietfuchs.sqlite.vor-restore`, falls Sie sich vertan haben.

Passt am Archiv etwas nicht, lehnt Mietfuchs es ab, **bevor** irgendetwas ersetzt ist, und nennt
die Beanstandungen einzeln mit Stelle und Grund; sind es viele, die ersten fünf und die Zahl der
übrigen. Ihre bisherigen Daten sind dann unverändert.

---

## Sie haben nur noch eine einzelne Datei `db.json`

Zum Beispiel, weil Sie damals nur diese eine Datei gesichert haben.

**Packen Sie die Datei in ein ZIP-Archiv und stellen Sie dieses wieder her**, wie im Abschnitt
davor beschrieben. Unter Windows genügt dafür ein Rechtsklick auf die Datei und der Eintrag zum
Komprimieren, je nach Windows-Fassung *Senden an* oder *Komprimieren zu*; unter macOS heißt er
*Komprimieren*. Haben Sie auch noch Ihre Belege, legen Sie diese vorher in einen Ordner namens
`uploads` neben die Datei und packen beides zusammen ein.

Naheliegender wirkt es, die Datei einfach in den Datenordner zu legen und Mietfuchs zu starten,
und **auf einer frischen Installation geht das auch**. Der Umweg über das Archiv ist trotzdem der
bessere, weil der direkte Weg still danebengeht, sobald in der neuen Version schon einmal etwas
gespeichert wurde. Dafür genügt wenig: Beim allerersten Start fragt Mietfuchs im Cockpit, ob es
nach Updates sehen darf, und beide Antworten werden gespeichert. Steht in der Datenbank erst
einmal etwas, rührt Mietfuchs sie nicht mehr an, denn ein zweiter Umzug wäre ein Überschreiben
dessen, was schon dasteht. Sie sähen dann ein leeres Haus. Verloren ist auch in diesem Fall
nichts, Ihre Datei liegt unberührt im Ordner, und der Weg über das Archiv holt sie herein.

Auch sehr alte Dateien gehen: Formate aus der Zeit vor der Vorauszahlungs-Staffel und vor den
KI-Einstellungen werden beim Übernehmen mitgezogen.

---

## Wo der Datenordner liegt

**Am einfachsten lassen Sie sich das von Mietfuchs sagen.** Im Programm für Windows und macOS
(ab Version 0.15) öffnet das Menü *Mietfuchs → Datenordner zeigen* den Ordner. Die
Programmdatei nennt ihn beim Start in der zweiten Zeile:

```text
Mietfuchs-Server läuft auf http://127.0.0.1:3001
Daten: C:\Users\Beispiel\AppData\Local\Mietfuchs
```

Sehen Sie kein Fenster mit Text, weil Sie Mietfuchs über das Startmenü geöffnet haben, dann
rufen Sie im Browser `http://127.0.0.1:3001/healthz` auf, beim Programm mit eigenem Fenster (ab 0.15)
`http://127.0.0.1:17517/healthz` (war der Port 17517 beim ersten Start belegt, nimmt das Programm
einen anderen und merkt ihn sich; die Adresse steht dann in der Adresszeile von *Im Browser öffnen*). Dort steht unter `database` bei `file` der vollständige Pfad zur
Datenbank; der Ordner darüber ist Ihr Datenordner.

Falls Sie doch selbst suchen wollen, hängt der Ort davon ab, wie Sie Mietfuchs starten:

| So starten Sie Mietfuchs | Dort liegen die Daten |
| --- | --- |
| Programm für Windows (Microsoft Store oder Installer) | `%USERPROFILE%\Mietfuchs` |
| Programm für macOS (aus dem `.dmg`) | `~/Library/Application Support/Mietfuchs` |
| Programmdatei per Doppelklick | Ordner `data` **neben** der Programmdatei |
| Aus einem Linux-Paket (deb, rpm, Arch) | `~/.local/share/mietfuchs` |
| Programmdatei unter Windows aus `Program Files` | `%LOCALAPPDATA%\Mietfuchs` |
| Programmdatei unter macOS aus `/Applications` | `~/Library/Application Support/Mietfuchs` |
| Aus dem Quellcode (`npm start`) | `server/data` im Projektordner |
| Als Docker-Container | im eingebundenen Datenträger, im Container `/app/server/data` |

Liegt Mietfuchs an einem Systemort, also in `/usr`, `/opt`, `Program Files` oder `Applications`,
dann liegen die Daten immer in Ihrem Benutzerordner. Entschieden wird das allein am Ort und nicht
danach, ob Mietfuchs dort schreiben dürfte. Das ist Absicht: Sonst landeten die Daten bei einem
Start mit Administratorrechten an einer Stelle, an der Sie sie als gewöhnlicher Benutzer nicht
wiederfänden.

Mit der Umgebungsvariablen `NKA_DATA_DIR` können Sie jeden anderen Ordner vorgeben. Sie hat
Vorrang vor allem oben.

---

## Wenn der Umzug nicht gelingt

**Verloren ist dann nichts.** Ihre Daten stehen unverändert in der bisherigen Datei, Mietfuchs
sagt Ihnen in der Oberfläche, woran es lag, und beim nächsten Start wird es erneut versucht.

Solange der Umzug nicht gelungen ist, zeigt Mietfuchs Ihre Daten nicht an. Auch das ist Absicht:
Es könnte stattdessen die noch leere Datenbank zeigen, aber dann sähen Sie ein leeres Haus, und
alles, was Sie hineinschrieben, stünde danach als zweiter Bestand neben Ihrem eigentlichen.

---

## Zurück zu einer älteren Version

Vor jedem Update der Datenbank legt Mietfuchs eine Sicherung daneben, im Datenordner als
`mietfuchs.sqlite.vor-<Schritt>`. Mit ihr kommen Sie zurück:

1. Mietfuchs beenden.
2. `mietfuchs.sqlite` in einen anderen Ordner verschieben, **nicht löschen**: Darin steht alles, was
   Sie nach dem Update eingetragen haben. Liegt daneben eine Datei `mietfuchs.sqlite-journal`, etwa nach
   einem Absturz, verschieben Sie sie mit. Bliebe sie liegen, wären danach beide Datenbanken unlesbar.
3. Die Sicherung des **ersten** Schritts, den die neue Version angewandt hat, **kopieren** und der Kopie den
   Namen `mietfuchs.sqlite` geben. Die Sicherung selbst bleibt so erhalten. Beim Update auf die Version mit mehreren Objekten ist das
   `mietfuchs.sqlite.vor-0001_objekte`, beim Update von 0.29 auf 0.30
   `mietfuchs.sqlite.vor-0183_journal_ausloeser`. Liegen mehrere Sicherungen da, ist es die mit der
   kleinsten Nummer aus diesem Update, und zwar die ohne Zusatz am Ende: Eine Datei wie
   `….vor-0001_objekte.vom-2026-08-01-0930` ist ein älterer Stand von einem früheren Versuch,
   den Mietfuchs beim erneuten Update beiseitegelegt hat.
4. Die ältere Version starten.

Was Sie seit dem Update eingegeben haben, fehlt dann. Haben Sie in der neuen Version schon Rechnungen mit
Umsatzsteuer ausgestellt, heben Sie die beiseitegelegte Datei auf: Nur darin stehen diese Rechnungen, und ausgestellte
Rechnungen müssen Sie aufbewahren (§ 14b Abs. 1 UStG). Umgekehrt ist nichts zu befürchten: Eine
ältere Version erkennt eine Datenbank aus einer neueren, arbeitet nicht mit ihr, sondern sagt es
in der Oberfläche, und verändert sie dabei nicht.

**Ist ein Update angefangen, aber nicht fertig geworden**, etwa weil die Festplatte voll war, sagt Mietfuchs
das beim Start und nennt die Sicherung für den Weg zurück; löschen Sie sie nicht. Meist genügt es, den genannten
Grund zu beheben und Mietfuchs neu zu starten: Das Update geht dort weiter, wo es stehen geblieben ist. Nur die ältere
Version zu starten reicht nicht, sie kann die angefangene Datenbank nicht lesen.

**Wurde das Einspielen eines Backups unterbrochen**, etwa durch einen Stromausfall, starten Sie zuerst noch einmal die neue
Version: Sie schließt es ab. Eine ältere Version weiß davon nichts und zeigt womöglich einen leeren Bestand.

Wollen Sie bei der neuen Version bleiben und nur den Stand von vor dem Update zurück, geht das ohne
Kopieren von Hand: Im Verlauf (Einstellungen, Reiter „Verlauf“) steht die Sicherung als „Vor dem Update auf Version …“ (oder „Vor
einem Update“). „Zu diesem Stand zurückkehren …“ spielt sie ein und bringt sie auf den Stand der neuen
Version; Ihre aktuellen Daten bleiben vorher als `mietfuchs.sqlite.vor-restore` erhalten. Mietfuchs
behält die Sicherungen vor einem Update aus den letzten zwölf Monaten, mindestens aber die drei
jüngsten, und räumt ältere selbst weg.

### Woher die ältere Version kommt

Die Schritte oben gelten im Datenordner der Fassung, die Sie nutzen (siehe
[Wo der Datenordner liegt](#wo-der-datenordner-liegt)). Die ältere Version selbst bekommen Sie so:

- **Aus dem Microsoft Store:** Der Store bietet nur die neueste Version an. Deinstallieren Sie die
  Store-Fassung (Ihr Datenordner `%USERPROFILE%\Mietfuchs` bleibt dabei liegen) und installieren Sie
  den Installer `Mietfuchs-Setup-<Version>.exe` der gewünschten Version von der
  [Release-Seite](https://github.com/speedone/mietfuchs/releases). Er nutzt denselben Datenordner.
- **Mit dem Installer:** Deinstallieren Sie Mietfuchs unter *Einstellungen → Apps* (der Datenordner
  bleibt liegen) und starten Sie den Installer der älteren Version. Schalten Sie danach unter „Über
  Mietfuchs“ die Update-Prüfung aus, sonst lädt Mietfuchs die neuere Version wieder und bietet sie an.
- **Auf dem Mac:** das Abbild (`.dmg`) der älteren Version laden, Mietfuchs in *Programme* ziehen und
  *Ersetzen* wählen.

Den Installer und die Abbilder gibt es ab Version 0.15. Wollen Sie zu einer Version davor zurück,
also zur Programmdatei, und sind Ihre Daten umgezogen, liegt im alten Ordner `data` noch der Stand
vom Tag des Umzugs, samt den Sicherungen vor Updates von damals. Eine Programmdatei bis 0.14 arbeitet
damit wie früher; was Sie seit dem Umzug im neuen Programm eingetragen haben, fehlt dort.

### Der Ordner `vorversionen/`

Unabhängig von Updates legt Mietfuchs höchstens einmal in der Woche eine ganze Kopie der Datenbank
an, im Datenordner unter `vorversionen/` (Name mit Datum und Uhrzeit in UTC), und behält die vier
jüngsten. Sie hilft bei einem Bedienfehler, etwa einer versehentlich gelöschten Wohnung: Im Verlauf
(Einstellungen, Reiter „Verlauf“) steht sie als „Wöchentliche Sicherung“, und „Zu diesem Stand zurückkehren …“ spielt sie ein.
Für den Weg zurück zu einer älteren Version taugt sie nicht, denn sie hat schon den Stand der Version,
die sie angelegt hat. Die Kopien sind nicht im Backup-ZIP und ziehen beim Umzug ins neue Programm
nicht mit.

### Vor der Datenbank (v0.7.x)

Zurück zu einer Version vor der Datenbank (v0.7.x) geht es anders: Dort benennen Sie
`db.json.abgeloest` wieder in `db.json` um und legen `mietfuchs.sqlite` beiseite. Was Sie seit dem
Umstieg eingegeben haben, fehlt dann.

---

## Kompatibilität bis und ab 1.0

Hier steht, wie Ihre Daten von Version zu Version mitgehen und worauf Sie sich ab wann verlassen
können.

### Bis Version 1.0

Heute ist Mietfuchs noch vor 1.0. Auch jetzt öffnet jede Version die Bestände älterer Versionen:
Mietfuchs führt die Datenbank beim ersten Start selbst auf den neuen Stand, legt vorher eine
Sicherung daneben (siehe [Zurück zu einer älteren Version](#zurück-zu-einer-älteren-version)) und sagt
Ihnen in der Oberfläche, dass es passiert ist. Umgekehrt geht es nicht: Eine ältere Version arbeitet
nicht mit der Datenbank einer neueren, sagt es aber und verändert sie nicht. Eine ausdrückliche,
verbindliche Zusage gibt es bis 1.0 noch nicht. Was sich zwischen den Versionen ändert, steht im
[Changelog](CHANGELOG.md); wo Sie etwas tun müssen, steht es oben in dieser Anleitung.

### Ab Version 1.0

Ab Version 1.0 gilt:

- **Daten:** Jeder Bestand und jedes Backup aus 1.x lässt sich in jeder späteren 1.x öffnen und
  einspielen, ohne Handarbeit. Sie müssen nichts umwandeln, umbenennen oder von Hand verschieben.
- **Zahlen:** Eine abgeschlossene Abrechnung bleibt, wie sie zugestellt wurde. Spätere Versionen
  rechnen sie nicht still um. Jede Abrechnung, die Sie abschließen, trägt dazu, mit welcher Version und in
  welchem Format sie gespeichert wurde. Solange sich das Format nicht ändert, liest jede Version jede
  Abrechnung, auch eine, die eine neuere 1.x abgeschlossen hat. Trifft eine Version auf eine Abrechnung in
  einem Format, das sie nicht kennt, rechnet sie nicht damit weiter, sondern sagt es Ihnen; ein neues Format
  kommt immer mit einem Update der Datenbank, das ältere Versionen schon beim Start als neuer erkennen.
- **Betrieb:** Der Datenordner, die Umgebungsvariablen, das Docker-Image und die Exportformate (JSON
  und CSV) ändern sich in 1.x nicht ohne Vorwarnung. Eine Änderung wird vorher im Changelog
  angekündigt. Welche Exporte das sind und wie sie aussehen, steht unter
  [Daten & Backup](docs/daten-backup.md#exporte-und-ihre-form). Für den JSON-Export der Abrechnung heißt
  das: Vorhandene Felder behalten Namen, Art und Bedeutung; neue Felder können dazukommen, und wer den
  Export einliest, ignoriert unbekannte Felder. Fällt ein Feld weg, heißt es anders oder bedeutet es etwas
  anderes, steigt die Angabe `version` in der Datei. Texte in Feldern sind Anzeige und nicht Teil der
  Zusage. Welche Umgebungsvariablen gemeint sind, steht unter
  [Installation](docs/installation.md#umgebungsvariablen).
- **Bruch:** Was eine dieser Zusagen bricht, kommt nur mit einer neuen Hauptversion (2.0). Eine
  Anleitung zum Umstieg stünde dann hier.

Die Zusage gilt für Daten, die Mietfuchs selbst geschrieben hat. Eine Datei, die Sie von Hand im
Datenordner verändert haben, kann Mietfuchs nicht schützen.

---

## Backup

Am Backup ändert sich nichts: **diesen Ordner kopieren.** Wer lieber auf den Knopf drückt, bekommt
unter „Einstellungen“ weiterhin eine ZIP-Datei, in der jetzt auch die Datenbank liegt.
