# Daten & Backup

Alles liegt in einem Datenordner (`mietfuchs.sqlite`, hochgeladene Belege in `uploads/`, Logo
und Briefpapier für den Druck in `briefpapier/`, abgelegte Dokumente (Seite „Unterlagen“, Akte eines
Mietverhältnisses) in `dokumente/`; Angaben zu den Belegen und gespeicherte
KI-Auswertungen stehen in der Datenbank und kommen mit ins Backup, ebenso die gespeicherten
Ansichten der Berichte und die Darlehen mit Aufteilung, Jahreswerten und Zahlungen; ihre Auszüge und Verträge liegen als
Belege in `uploads/`). Ein Backup enthält damit auch die IBAN der Darlehenskonten.
Der Verlauf der Änderungen (Einstellungen, Reiter „Verlauf“) kommt nur mit, wenn du beim Backup „Verlauf der
Änderungen mitsichern“ anhakst: Er enthält bis zu zwölf Monate lang auch gelöschte Angaben
früherer Mieter.

Wo der Datenordner liegt, hängt davon ab, wie du Mietfuchs nutzt:

- **Programm für Windows** (Store oder Installer): `%USERPROFILE%\Mietfuchs`, z. B.
  `C:\Users\Name\Mietfuchs`, außerhalb des Programms, damit er eine Deinstallation übersteht.
- **Programm für macOS**: `~/Library/Application Support/Mietfuchs`.
- **Bisherige Programmdatei**: **neben der Datei**. Liegt sie an einem Ort, an dem sie nicht
  schreiben darf (etwa `Program Files` oder `/Applications`), unter Windows in
  `%LOCALAPPDATA%\Mietfuchs`, unter macOS in `~/Library/Application Support/Mietfuchs`.
- **Linux-Paket**: `~/.local/share/mietfuchs`.
- **Aus dem Quellcode**: `server/data/`.

Im Programm für Windows und macOS öffnet das Menü *Mietfuchs → Datenordner zeigen* den Ordner.
`NKA_DATA_DIR` legt ihn frei fest.

## Backup: zwei Wege

1. **Über die Oberfläche**, im laufenden Betrieb: *Einstellungen → Daten & Sicherung → Backup
   herunterladen (ZIP)*. Das Archiv enthält die Datenbank, alle Belege, Logo und Briefpapier und die abgelegten Dokumente. Kopiere
   die Datei auf einen Datenträger, der nicht in diesem Rechner steckt (USB-Stick, externe
   Festplatte): Ein Backup im Ordner Downloads geht mit dem Rechner verloren. Die Karte nennt, wann
   zuletzt ein Backup heruntergeladen wurde, und das Cockpit erinnert, wenn es Daten gibt und noch
   keines heruntergeladen wurde, das letzte älter als 30 Tage ist oder seither eine Abrechnung
   abgeschlossen wurde. Mietfuchs sieht dabei nur, dass das Archiv gesendet wurde, nicht, ob und wo
   du es gespeichert hast. Hast du Belege ausgelagert und im Datenordner nur Verweise (Symlinks) darauf liegen, packt das
   Backup ihren Inhalt ein. Fehlt eine eingetragene Datei, etwa weil die Festplatte nicht angeschlossen ist, nennt sie die
   Karte. Ist die Datei endgültig verloren, trägst du sie dort mit **Eintrag entfernen** aus; im Verlauf lässt sich das
   zurücknehmen. Ist der Ordner leer oder fehlt mindestens die Hälfte, ist meist nur ein Datenträger nicht
   angeschlossen; der Knopf steht dann hinter „Alles angeschlossen und trotzdem weg?“.
2. **Den ganzen Datenordner kopieren**: **Beende Mietfuchs vorher** (bei Docker `docker compose
   down`, siehe [docker.md](docker.md)). Eine Kopie der Datenbank, in die gerade geschrieben wird,
   kann unvollständig sein. Dieser Weg nimmt alles mit, auch was im ZIP fehlt.

**Nicht im Backup über die Oberfläche** stehen:

- die API-Schlüssel externer KI-Dienste (`secrets.json`); nach dem Einspielen auf einem anderen
  Rechner trägst du sie dort neu ein,
- die Abo-Adresse des Kalenders (nur ihr Hash, ebenfalls in `secrets.json`); auf einem anderen Rechner
  schaltest du das Abo in den Einstellungen neu ein und trägst die neue Adresse im Kalenderprogramm ein.
  Ein Backup oder ein Rücksprung holt eine abgeschaltete oder erneuerte Adresse nicht zurück,
- die Verbindung zu [Paperless-ngx](paperless-ngx.md) (Adresse, Schlüssel und Schlagworte, ebenfalls in `secrets.json`); auf
  einem anderen Rechner verbindest du dort neu. Welche Dokumente schon geholt sind, steht dagegen im Backup,
- die Zugänge für andere Programme (`schnittstelle.json`, vom Schlüssel nur ein Hash); auf einem anderen Rechner legst du sie neu
  an, und ein Backup macht einen widerrufenen Zugang nicht wieder gültig (siehe [Schnittstelle](schnittstelle.md)),
- Passwort und gekoppelte Fenster (`zugang.json`, `einrichtungscode.txt`) und das Zertifikat (`tls/`),
  siehe unten,
- die automatischen Sicherungen: `vorversionen/` (wöchentlich, die vier jüngsten) und die Sicherungen
  vor einem Update oder vor dem Einspielen (`mietfuchs.sqlite.vor-…`). Sie liegen nur im Datenordner,
  also auf demselben Rechner wie die Daten, und helfen gegen einen Bedienfehler (Einstellungen, Reiter „Verlauf“),
  nicht gegen den Verlust des Rechners,
- der Papierkorb gelöschter Belege (`papierkorb/`),
- der Verlauf der Änderungen, außer du hakst ihn an (oben),
- Zustimmungen (Übermittlung an einen KI-Dienst, Abfrage nach Updates, ein Bankkonto „nur für die
  Vermietung“): Es gelten die des Rechners, auf dem du einspielst; ein solches Konto gilt danach als
  Mischkonto, und die Meldung nach dem Einspielen nennt es,
- `letztes-backup.json`, in der sich Mietfuchs merkt, wann zuletzt ein Backup heruntergeladen wurde.
  Sie gehört auch nicht in den Umzug ins Programmfenster: Ein eingespielter Stand brächte sonst seinen
  alten Zeitpunkt mit,
- `update-angefangen.json`, die nur während eines Updates der Datenbank da ist. Bleibt das Update stecken, merkt sich
  Mietfuchs darin, welche Sicherung den Stand davor trägt.

Lässt sich im Datenordner gerade nicht schreiben (Rechte geändert, Datenträger nur lesbar), entsteht das
Backup über die Oberfläche trotzdem; den Zeitpunkt merkt sich Mietfuchs dann nur, bis es beendet wird.

Eingelesene Kontoauszüge (Mietkonto, Reiter „Kontoauszug“) stehen in der Datenbank und kommen mit ins Backup:
Konten, Importe, Tagessummen, die Umsätze der Vermietung, die Zuordnungen und gemerkte Zahler. Die Datei
der Bank selbst speichert Mietfuchs nicht; bewahre sie selbst auf.

Das Passwort der Anmeldung steht nur als Hash in `zugang.json` im Datenordner, daneben, solange kein
Passwort festgelegt ist, `einrichtungscode.txt`. Beides geht **nicht** ins Backup über die Oberfläche,
nicht in die automatischen Vorversionen und nicht in den Umzug ins Programmfenster: Ein Backup in einer
Cloud oder auf einem USB-Stick soll niemanden zum Raten einladen. Nach dem Einspielen auf einem
anderen Rechner gilt dessen Anmeldung; auf demselben Rechner bleibt dein Passwort. Kopierst du den
ganzen Ordner von Hand, kommt `zugang.json` mit.

Ebenso draußen bleibt der Ordner `tls/` mit dem Zertifikat, über das Mietfuchs seit Version 0.17 auch
HTTPS spricht (für ein [gekoppeltes Programmfenster](installation.md#programmfenster-mit-mietfuchs-im-heimnetz-verbinden)):
nicht im Backup, nicht in den Vorversionen, nicht im Umzug. Nach dem Einspielen auf einem
anderen Rechner legt Mietfuchs ein neues Zertifikat an; ein gekoppeltes Fenster meldet dann ein
anderes Zertifikat als beim Koppeln, und du koppelst es mit einem neuen Code neu. Mit dem ganzen
Ordner von Hand kommt auch `tls/` mit.

Daneben legt das Programm für Windows und macOS einen eigenen kleinen Ordner `mietfuchs-fenster` an
(unter Windows in `%LOCALAPPDATA%`, bei der Store-Fassung von Windows in deren Paketordner umgelenkt,
auf dem Mac in `~/Library/Application Support`): gemerkter Port,
der Schalter für den Zugriff aus dem Heimnetz, die Verbindung mit einem Mietfuchs im Heimnetz samt
Geräteschlüssel und Protokolle. Deine Abrechnungsdaten stehen dort nicht, fürs Backup brauchst du ihn
nicht.

Bis einschließlich Version 0.7.1 lag alles in einer Datei `db.json`. Kommst du von dort, ziehen
deine Daten beim ersten Start von selbst in
`mietfuchs.sqlite` um. Die bisherige Datei heißt danach `db.json.abgeloest` und bleibt als
Rückweg liegen, daneben ein Protokoll. **Sie ist der Stand zum Zeitpunkt des Umzugs und kein
mitlaufendes Abbild**: Was du danach erfasst, steht nur noch in der Datenbank. Der Weg zurück ist
also deine Sicherung, nicht diese Datei. An den beiden Wegen zum Backup (oben) ändert der Umzug
nichts: Das Backup über die Oberfläche nimmt die Datenbank mit, und beim Einspielen kommt sie
mit zurück; wer den ganzen Datenordner kopiert, kopiert sie ebenfalls mit.

**Vor jedem Update der Datenbank legt Mietfuchs selbst eine Sicherung an**
(`mietfuchs.sqlite.vor-…` im Datenordner) und sagt es nach dem Start in der Oberfläche. Wie du
damit zur vorigen Version zurückkommst, steht in [MIGRATION.md](../MIGRATION.md#zurück-zu-einer-älteren-version).

**Einspielen erwartet das Backup-Archiv**, also die ZIP-Datei, und keine einzelne Datei.
Alte Archive ohne Datenbank gehen weiterhin: Mietfuchs baut sie dann aus den eingespielten
Daten neu auf. Wer nur noch eine lose `db.json` von früher hat, packt sie in ein ZIP und spielt
dieses ein. Warum das der verlässlichere Weg ist als das Hineinlegen in den Datenordner,
und wo dieser Ordner liegt, steht in [MIGRATION.md](../MIGRATION.md).

**Ausgestellte Rechnungen bleiben.** Die Rechnungen, die Mietfuchs zur Umsatzsteuer ausgestellt hat, kommen mit ins
Backup, und das Einspielen hebt ihre Sperre nicht auf: Spielst du ein Backup ein, bleibt jede Rechnung in ihrer
Aufbewahrungsfrist so stehen, wie sie ausgestellt wurde (§ 14b UStG), auch wenn das Backup älter ist oder sie nicht
enthält.

**Ab Version 1.0 gilt eine Kompatibilitätszusage**: Jedes Backup aus 1.x lässt sich in jeder späteren
1.x einspielen, ohne Handarbeit, und Datenordner, Umgebungsvariablen, Docker-Image und Exportformate
(JSON, CSV) ändern sich in 1.x nicht ohne Vorwarnung. Der Wortlaut und was bis dahin gilt:
[MIGRATION.md](../MIGRATION.md#kompatibilität-bis-und-ab-10). Welche Exporte gemeint sind, steht im
nächsten Abschnitt, welche Umgebungsvariablen unter
[Installation](installation.md#umgebungsvariablen).

## Exporte und ihre Form

Mietfuchs gibt Daten an den folgenden Stellen als Datei heraus, die du mit anderen Programmen weiterverarbeiten
kannst. Für sie gilt die Zusage „Exportformate ändern sich nicht ohne Vorwarnung“; alles andere, was
Mietfuchs speichert oder druckt (PDF, Belegmappe, die Dateien im Datenordner), ist kein Exportformat.
Das Backup-ZIP fällt unter die Zusage zu den Daten.

In allen CSV-Dateien gilt: UTF-8 mit Byte-Order-Mark, Semikolon als Trennzeichen, Zeilenende CRLF,
Beträge in Euro mit Komma und ohne Tausenderpunkt, die Kopfzeile ist Zeile 1. Ein Textfeld, das eine
Tabellenkalkulation als Formel läse (Beginn mit `=`, `+`, `-` oder `@`), beginnt mit einem Apostroph.

### Abrechnung als JSON (Seite Abrechnung, „Mehr“, „Als JSON exportieren“)

Die Datei nennt ihre Form selbst: `"format": "mietfuchs-abrechnung"` und `"version": 2`; `format`
bleibt immer gleich. Beträge sind Cent als ganze Zahlen, Datumsangaben `JJJJ-MM-TT`. Für die Form gilt:

- **Vorhandene Felder behalten Namen, Art und Bedeutung.**
- **Neue Felder können dazukommen**, ohne dass `version` steigt; das
  [Changelog](../CHANGELOG.md) nennt sie. Wer die Datei einliest, prüft `format` und `version` und
  ignoriert Felder, die er nicht kennt.
- **Fällt ein Feld weg, heißt es anders oder bedeutet es etwas anderes, steigt `version`**, und das
  Changelog nennt die Änderung.
- **Fassung 2 (ab 0.22.0)**: Für einen Mieter mit Umsatzsteuer gilt `balanceCents = prepaymentCents −
  charge.costsCents`; `totalShareCents` bleibt die Summe der Anteile der Zeilen. In Fassung 1 war es
  `prepaymentCents − totalShareCents`. `version` ist ab jetzt in jeder Datei `2`; ohne Umsatzsteuer kommen
  nur Felder dazu (`charge` mit denselben Beträgen, `invoice: null`, `inputVatCents: null`), jeder übrige
  Wert bleibt gleich.
- **Texte in Feldern sind Anzeige** und nicht Teil der Zusage: etwa `basisText`, `keyLabel`,
  `prepaymentNote`, `title` eines Fehlers und die Sätze in `heating`. Ihr Wortlaut kann sich ändern;
  rechne mit den Zahlen, nicht mit den Sätzen.

| Feld | Inhalt |
| --- | --- |
| `format`, `version` | Kennung und Fassung der Form. |
| `property` | Objekt: `id`, `name`. |
| `period` | Abrechnungszeitraum: `key`, `from`, `to`, `short`, `label`. |
| `deadline` | Ende der Abrechnungsfrist. |
| `closed` | `null` bei einer offenen Abrechnung, sonst `closedAt` und `sentAt`. Nur mit Angaben zum Versand einzelner Mieter `dispatches`: je Mietverhältnis `tenancyId`, `ownDate` (`true`: `sentAt` dieser Zeile gilt statt des gemeinsamen, `null` heißt noch nicht versendet), `sentAt` und `delivery` (wie zugestellt, `null` ohne Angabe). |
| `draft`, `errors` | Eine offene Abrechnung mit Fehlern ist ein Entwurf; `errors` nennt sie mit `code` und `title`. |
| `totalCostsCents` | Gesamtkosten des Zeitraums. |
| `statements` | Je Mietverhältnis: `tenancyId`, `unitId`, `unitName`, `tenantName`, `persons`, `days`, `periodStart`, `periodEnd`, `rows`, `totalShareCents`, `total35aCents`, `prepaymentCents`, `balanceCents` (positiv ist ein Guthaben, negativ eine Nachzahlung), `prepaymentOverridden`, `suggestedMonthlyCents`, `heatingPrepaymentCents`, `prepaymentNote`, `scope`, `heatingOnly`, `recommendedDeadline`, `adjustment`, `charge`, `invoice`; nur mit Umsatzsteuer `prepaymentBasis` (`net`, wenn `suggestedMonthlyCents` netto zuzüglich Umsatzsteuer gemeint ist, sonst `gross`); nur mit einer Art der Arbeitskosten `total35aByKind` (neu: `total35aCents` nach Art, mit den Schlüsseln `beschaeftigung`, `dienstleistung`, `handwerk` und `ohneAngabe`, je nur über 0, zusammen genau `total35aCents`; ein früher abgeschlossener Stand trägt es nicht); nur mit Mieternummer `tenantNumber` (neu; offen die Nummer des Anschreibens, sonst die des Mietverhältnisses; nach dem Abschluss nur die eingefrorene, fehlt sie im Stand, fehlt das Feld). |
| `charge` (je Mietverhältnis, ab Fassung 2) | Was der Mieter trägt, immer gesetzt: `costsCents` (Kosten des Mieters, bei Umsatzsteuer brutto samt Steuer), `netCents`, `exemptCents` (steuerfreier Teil), `outputVatCents` (Umsatzsteuer auf die Kosten), `assignedInputVatCents`, `byRate` (je Satz und Art `rate`, `included`, `netCents`, `vatCents`), `prepayment` (`grossCents`, `netCents`, `vatCents`, `invoiced`, `openGrossCents`, `openVatCents`: vereinnahmte und noch offene Vorauszahlungen) und `balance` (`grossCents` gleich `balanceCents`, `netCents`, `vatCents`). Ohne Umsatzsteuer sind alle Steuerfelder 0, `costsCents` ist `totalShareCents` und `exemptCents` derselbe Betrag. |
| `invoice` (je Mietverhältnis, ab Fassung 2) | Die ausgestellte Rechnung: `number`, `kind`, `issuedAt`, `corrects`, `eInvoiceFile`; sonst `null`. |
| `adjustment` (je Mietverhältnis) | Die Anpassung der Vorauszahlung laut Anschreiben, `null` ohne Anschreiben: `mode` (`none`, `suggestion` für den Vorschlag, `custom` für einen eigenen Betrag), `newCents` (die neue monatliche Vorauszahlung, `null`, wenn das Schreiben keine ankündigt) und `from` (Monat `JJJJ-MM`, ab dem sie gilt). Nur wenn gesetzt: `heatingCents`, der Teil davon für Heizung und Warmwasser, wenn das Mietverhältnis die Vorauszahlung in zwei Teilen führt und das Schreiben beide nennt; daneben `coversWater: true`, wenn dieser Teil auch Wasser/Abwasser deckt. Neu und nur bei einer angekündigten Anpassung: `beforeCents` (die monatliche Vorauszahlung im Monat vor `from`) und `heatingBeforeCents` (ihr Teil für Heizung und Warmwasser, wenn das Schreiben beide Teile nennt); ein früher abgeschlossener Stand trägt sie nicht. |
| `rows` (je Zeile) | `costItemId`, `category`, `description`, `totalCents`, `kind`, `key`, `keyLabel`, `basisText`, `shareCents`, `labor35aCents`, `inputVatCents` (ab Fassung 2: die enthaltene Umsatzsteuer im Anteil, `null` ohne Angabe). Nur wenn gesetzt: `includesWater: true` an einer Zeile „Heizung und Warmwasser“, deren Betrag laut Abrechnung des Messdienstes auch Kaltwasser und Abwasser enthält; `category` bleibt dabei „Heizung und Warmwasser“; `labor35aKind` (neu), die Art des Lohnanteils: `beschaeftigung`, `dienstleistung` oder `handwerk`. |
| `landlord` | Anteil des Vermieters: `totalCents`, `rows`. |
| `heating` | Die Angaben der Heizkostenabrechnung je Heizanlage (§ 6a HeizkostenV, CO₂, Vorrat, Lieferungen); leer ohne Heizanlage. Bei der eigenen Heizkostenabrechnung je Nutzer `heatingCents` und `waterCents` als Summe seiner verteilten Zeilen, dazu `heatingRows` und `waterRows` (Zahl dieser Zeilen; neu, ohne Verteilung fehlen sie) und je Wohnung `noDevicePots` (neu; nur, wenn für Heizung oder Warmwasser ein Gerät fehlt). |

Ein vollständiges Beispiel der Fassung 2 liegt im Quellcode:
[abrechnung-v2.json](../server/test/fixtures/export/abrechnung-v2.json), daneben das der Fassung 1
([abrechnung-v1.json](../server/test/fixtures/export/abrechnung-v1.json)). Ein Test vergleicht den Export
Feld für Feld damit und unterscheidet, ob ein Feld fehlt oder seine Art geändert hat (neue Fassung),
ob eines dazugekommen ist (erlaubt) oder ob sich nur eine Zahl geändert hat.

### Abrechnung als CSV (Seite Abrechnung, „Mehr“, „Als CSV exportieren“)

Eine Zeile je Position und Mieter, danach je Mieter die Summen. Die Spalten:

`Mieter;Wohnung;Zeitraum von;Zeitraum bis;Zeile;Kostenart;Beschreibung;Gesamtkosten;Schlüssel;Basis;Anteil;davon Lohnanteil § 35a`

Rechnet das Objekt Kosten einer Gemeinschaft ab, heißt die achte Spalte `Gesamtkosten bzw. Anteil an
der Gemeinschaft`. Die Spalte `Zeile` sagt, was die Zeile ist: `Position`, die Art einer Sonderzeile
(etwa `CO₂-Anteil des Vermieters`), `Summe Ihrer Kosten`, `Geleistete Vorauszahlungen` und zuletzt
`Nachzahlung`, `Guthaben` oder `Ausgeglichen`. Hat ein Mieter der Abrechnung eine Mieternummer, kommt die Spalte
`Mieternummer` als letzte dazu (neu, in jeder Zeile des Mieters dieselbe, wie `tenantNumber` im JSON); ohne Nummer fehlt
sie. Trägt eine Zeile eine Art der Arbeitskosten, steht als letzte Spalte, auch nach `Mieternummer`, `Art nach § 35a` (neu, ausgeschrieben, ohne
Angabe `Art nicht angegeben`). Nur bei einem Mieter mit Umsatzsteuer, dessen Aufstellung
eine Rechnung ist, stehen nach `Summe Ihrer Kosten` die Zeilen `Summe netto`, `Umsatzsteuer <Satz> %` (je Satz,
etwa `Umsatzsteuer 19 %`), `steuerfrei nach § 4 Nr. 12 UStG` (nur mit steuerfreiem Teil) und `Summe brutto`, und nach
`Geleistete Vorauszahlungen` die Zeilen `Vorauszahlungen netto` und `Umsatzsteuer auf Vorauszahlungen`. Hinweise (Entwurf, Verweis auf das JSON bei
Heizungsangaben) stehen am Ende nach einer Leerzeile.

### Ergebnis je Mieter als CSV (Seite „Berichte“, „Ergebnis je Mieter“, „Als CSV“)

Die Übersicht aller Mieter nach der Abrechnung, für ein Objekt oder (ab zwei Objekten, mit
„Objekte“ oben im Bericht) für mehrere oder alle eines Abrechnungsjahres, als flache Tabelle zum Filtern und Summieren: **eine Zeile je Mietverhältnis und Abrechnung**, ohne
Summenzeilen (die Summen stehen im Bericht und im Druck). Ein Objekt ohne Abrechnung in dem Jahr hat keine Zeile; die
Meldung nach dem Export nennt es. Die Spalten:

`Objekt;Objekt-Kennung;Mietverhältnis-Kennung;Mieter;Wohnung;Abrechnung;Abrechnungszeitraum;Zeitraum von;Zeitraum bis;Stand;abgeschlossen am;versendet am;Kosten (EUR);Vorauszahlungen (EUR);Ergebnis (EUR);Guthaben (EUR);Nachzahlung (EUR);Anpassung;Vorauszahlung umfasst;Vorauszahlung bisher je Monat (EUR);Vorauszahlung neu je Monat (EUR);Änderung je Monat (EUR);neu ab;davon Heizung bisher je Monat (EUR);davon Heizung neu je Monat (EUR);Bezeichnung des Heizteils;Hinweis;Kosten netto (EUR);steuerfrei (EUR);Umsatzsteuer auf Kosten (EUR);Vorauszahlungen netto (EUR);Umsatzsteuer auf Vorauszahlungen (EUR);Ergebnis netto (EUR);Umsatzsteuer im Ergebnis (EUR);Rechnungsnummer;E-Rechnung`

Für die Spalten gilt:

| Spalte | Bedeutung und Format |
| --- | --- |
| `Objekt`, `Objekt-Kennung` | Name des Objekts und seine Kennung. |
| `Mietverhältnis-Kennung`, `Mieter`, `Wohnung` | Das Mietverhältnis: Kennung, Name des Mieters, Name der Wohnung. |
| `Abrechnung` | Feste Werte: `Betriebskosten` (die Abrechnung des Objekts), `Heizkosten` (eine getrennte Heizkostenabrechnung der Heizperiode; ihre Zeile steht unter der Zeile `Betriebskosten` desselben Mieters). Bei einem Mietverhältnis ohne Abrechnung steht hier der Grund, ebenfalls als fester Wert: `Pauschale` (mindestens eine der beiden Arten ist pauschal), `Inklusivmiete` oder `Nutzungswechsel` (das Mietverhältnis liegt ganz in einer Zeit, in der die Einheit nicht vermietet ist). Bei diesen Zeilen sind die Spalten ab `Kosten (EUR)` leer, `Hinweis` nennt den Grund ausführlich. |
| `Abrechnungszeitraum` | Die Beschriftung des Zeitraums, etwa `2025` oder `2025/2026`. Bei `Heizkosten` ist es die Heizperiode; dem Abrechnungszeitraum des Objekts gehört die Heizperiode, die **darin endet** (wie auf der Seite Abrechnung). Ein Objekt mit abweichendem Abrechnungszeitraum nennt den Zeitraum, der im gewählten Jahr beginnt. |
| `Zeitraum von`, `Zeitraum bis` | Der Zeitraum dieses Mieters in dieser Abrechnung (bei Ein- oder Auszug kürzer als der Abrechnungszeitraum), `TT.MM.JJJJ`. |
| `Stand` | Feste Werte: `Entwurf`, `abgeschlossen`, `versendet`. Bei einer abgeschlossenen Abrechnung sind die Zahlen der eingefrorene Stand. **Eine offene Abrechnung ohne Ergebnisreife hat kein Ergebnis**: Läuft ihr Zeitraum bzw. die Heizperiode noch (Ende am oder nach dem Tag der Datei) oder sind noch keine Kosten erfasst (Kosten 0 bei Vorauszahlungen über 0) oder nimmt ein Fehler Kosten aus der Verteilung, die das Mietverhältnis getragen hätte (#760), ist der Stand `Entwurf`, alle Spalten ab `Kosten (EUR)` bis auf `Vorauszahlung umfasst` und `Hinweis` bleiben leer, und `Hinweis` sagt es („Zeitraum läuft noch“, „Heizperiode läuft noch“, „noch keine Kosten erfasst“, „unvollständig: Kosten noch nicht verteilt“, je mit „, noch kein Ergebnis“); die Zeile zählt in keiner Summe der Ansicht. Eine abgeschlossene Abrechnung bleibt immer, wie sie ist. `Vorauszahlung bisher je Monat (EUR)`, `Vorauszahlung neu je Monat (EUR)`, `Änderung je Monat (EUR)`, `neu ab` und die Spalten zum Heizteil stehen nur bei `Anpassung` = `angekündigt`. |
| `abgeschlossen am`, `versendet am` | `TT.MM.JJJJ`, nur wenn es das Datum gibt. |
| `Kosten (EUR)` | Der Anteil des Mieters an den Kosten, brutto, wie die Abrechnung ihn nennt; bei einem Mieter mit Umsatzsteuer samt der Steuer, die auf die Kosten hinzukommt (ab 0.22.0). |
| `Vorauszahlungen (EUR)` | Die angerechneten Vorauszahlungen der Abrechnung. |
| `Ergebnis (EUR)` | Das Ergebnis mit Vorzeichen: Guthaben positiv, Nachzahlung negativ. |
| `Guthaben (EUR)`, `Nachzahlung (EUR)` | Dasselbe ohne Vorzeichen in zwei Spalten; in jeder Zeile mit Abrechnung steht in beiden ein Betrag, der eine davon ist `0,00`. |
| `Anpassung` | Ob der Brief eine neue Vorauszahlung ankündigt. Feste Werte: `angekündigt`, `keine` (es gibt ein Anschreiben, es kündigt nichts an), `kein Anschreiben` (die Abrechnung wurde abgeschlossen, bevor es Anschreiben gab). Nur bei `angekündigt` stehen `Vorauszahlung neu je Monat (EUR)`, `Änderung je Monat (EUR)` und `neu ab`. |
| `Vorauszahlung umfasst` | Was die Vorauszahlung der Zeile umfasst. Feste Werte: `alle Nebenkosten`, `ohne Heizung` (die Heizung rechnet getrennt ab, ihre Vorauszahlung steht in der Zeile `Heizkosten`), `Heizung`. |
| `Vorauszahlung bisher je Monat (EUR)` | Die Vorauszahlung im Monat vor `neu ab`, also was der Mieter zuletzt zahlt (nicht die am Ende des Zeitraums: Eine Stufe danach gilt schon). Sie friert mit dem Abschluss ein; ein Abschluss von vor dieser Angabe nennt sie nicht, dann sind diese Spalte und `Änderung je Monat (EUR)` leer, und `Hinweis` sagt es („bisherige Vorauszahlung in diesem älteren Abschluss nicht gespeichert“). |
| `Vorauszahlung neu je Monat (EUR)` | Die neue monatliche Vorauszahlung laut Brief. |
| `Änderung je Monat (EUR)` | Neu minus bisher, bei einer Senkung negativ. |
| `neu ab` | Der Monat, ab dem die neue Vorauszahlung gilt, als Monatserster, `TT.MM.JJJJ`. |
| `davon Heizung bisher je Monat (EUR)`, `davon Heizung neu je Monat (EUR)`, `Bezeichnung des Heizteils` | Führt das Mietverhältnis die Vorauszahlung in zwei Teilen (Heizung und übrige Betriebskosten) und nennt der Brief beide, der Teil der Heizung vorher und neu und sein Name, so wie die Abrechnung ihn nennt (`Heizung`, oder `Heizung, Warmwasser und Wasser/Abwasser`). |
| `Hinweis` | **Freier Text ohne Zusage zum Wortlaut**: etwa der Grund bei einem Mietverhältnis ohne Abrechnung, die Heizanlage bei `Heizkosten`, ein ausgezogener Mieter ohne Anpassung, eine Heizkostenabrechnung mit Fehlern (vorläufig). Ist an einem Objekt etwas nicht lesbar, steht es als Zeile mit nur `Objekt`, `Objekt-Kennung` und dem Satz in dieser Spalte. |
| `Mieternummer` | **Nur, wenn ein Mietverhältnis der Datei eine Mieternummer hat** (neu), dann als letzte Spalte, hinter `E-Rechnung`: offen die Nummer des Mietverhältnisses von heute, abgeschlossen die des eingefrorenen Anschreibens (wie im Export der Abrechnung), leer bei einem ohne und in Zeilen zu einem Objekt. Ohne Nummer fehlt die Spalte. |
| `Kosten netto (EUR)` … `E-Rechnung` | **Nur bei einem Mieter mit Umsatzsteuer** (ab 0.22.0), sonst leer. `Kosten netto (EUR)`, `steuerfrei (EUR)` und `Umsatzsteuer auf Kosten (EUR)` ergeben zusammen `Kosten (EUR)`; `Vorauszahlungen netto (EUR)` und `Umsatzsteuer auf Vorauszahlungen (EUR)` zusammen `Vorauszahlungen (EUR)`; `Ergebnis netto (EUR)` und `Umsatzsteuer im Ergebnis (EUR)` zusammen `Ergebnis (EUR)`, mit demselben Vorzeichen. Ohne Ergebnis (Stand `Entwurf` ohne Ergebnisreife) bleiben die Beträge leer. `Rechnungsnummer` nennt die Nummer der Rechnung, `E-Rechnung` hat die festen Werte `ja`, `nein` und leer ohne Rechnung. |

Beträge sind Euro mit Komma ohne Tausenderpunkt, Datumsangaben `TT.MM.JJJJ`. Die Datei heißt
`ergebnis-je-mieter-<Objekt, Alle-Objekte oder 3-Objekte>-<Zeitraum oder Jahr>.csv`. Mit Filter enthält sie nur, was der
Bericht zeigt, und endet auf `-gefiltert`; ließ sich ein Objekt nicht laden, auf `-unvollständig`. **In 1.x kommen neue Spalten nur am Ende dazu**,
vorhandene behalten Name, Bedeutung und feste Werte; das Changelog nennt jede Änderung.

### Kosten je Wohnung als CSV (Seite „Berichte“, „Kosten je Wohnung“, „Als CSV“)

Je Wohnung und für das ganze Haus, was im Kalenderjahr bezahlt wurde, wie in der Steuerübersicht: Eine Position zählt
bei einer Wohnung, wenn sie nur diese betrifft (direkt zugeordnet, nur sie beteiligt oder „Betrifft“ in der Steuer),
sonst beim ganzen Haus; nach Fläche wird nichts verteilt. Ohne Zuführung zur Erhaltungsrücklage. Die Spalten:

`Einheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR)`

`Erhaltung und Reparatur` sind die Kostenarten „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“, `Betriebskosten`
alles Übrige (auch Grundsteuer und Versicherung). `davon aus Arbeiten` zählt Positionen, die mit einer eingetragenen
Arbeit verknüpft sind. Eine Zeile je Wohnung, dann `Ganzes Haus`, zuletzt `Summe <Jahr>`. Bei mehreren Objekten kommt
am Ende die Spalte `Objekt` dazu, und jedes Objekt hat seine eigene Zeile `Summe <Jahr>`. Ist der Bericht nach Kostenart
gruppiert, kommt als letzte die Spalte `Kostenart` dazu: eine Zeile je Einheit und Kostenart, Einheiten ohne Kosten
fehlen, in der Summenzeile ist sie leer. Mit nur einem Objekt heißt die Datei `Kosten je Wohnung <Jahr>.csv`, sonst
`Kosten-je-Wohnung-<Objekt, Alle-Objekte oder 3-Objekte>-<Jahr>.csv`. Mit Filter enthält sie nur, was der Bericht zeigt,
und endet auf `-gefiltert`; ließ sich ein Objekt nicht laden, auf `-unvollständig`. Neue Spalten kommen nur am Ende dazu.

### Belegung als CSV (Seite „Berichte“, „Belegung“, „Als CSV“)

Je Einheit eine Zeile mit dem Stand am Tag des Exports, wie der Bericht ihn zeigt. Die Spalten:

`Objekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis;Stellplatz am Mietverhältnis;Stellplatzmiete (EUR)`

`Einheit` ist die Wohnung, `Zimmer` nur bei Zimmern gefüllt. `Stand` ist `vermietet`, `frei`, `selbst genutzt`,
`über die Zimmer vermietet` (eine Wohnung, deren Zimmer einzeln vermietet sind) oder `mit der Wohnung vermietet`
(ein Zimmer der als Ganzes vermieteten Wohnung). `Mieter` und `Kaltmiete (EUR)` nennen heute laufende
Mietverhältnisse. Die beiden letzten Spalten nennen den Stellplatz, der als Posten an einem heute laufenden Mietverhältnis
eingetragen ist, mit seiner Bezeichnung (ohne eine `Stellplatz`) und seiner Miete; sie bleibt leer, wenn er in der Kaltmiete
enthalten ist. Filterst du nach „Stellplatz oder Garage“, bekommt er statt der Wohnung eine eigene Zeile: `Einheit` ist dann die
Wohnung seines Mietverhältnisses, `Kaltmiete (EUR)` leer und `Stand` `vermietet` oder, wenn er erst nach heute beginnt,
`später vermietet`. Eine solche Zeile ist keine Einheit. Ist dem Mietverhältnis ein angelegter Stellplatz zugeordnet, steht seine
Miete allein in der Zeile dieses Stellplatzes, ebenfalls in der letzten Spalte und nie unter `Kaltmiete (EUR)`. Alle Beträge stehen da, wie sie eingetragen sind; kommt Umsatzsteuer
hinzu, sagt es der Bericht. Die Datei heißt `Belegung-<Objekt, Alle-Objekte oder 3-Objekte>-<JJJJ-MM-TT>.csv`, mit denselben
Zusätzen `-gefiltert` und `-unvollständig`. Neue Spalten kommen nur am Ende dazu; der Wortlaut in `Hinweis` ist Anzeige
und nicht Teil der Zusage.

### Leerstand und Mietausfall als CSV (Seite „Berichte“, „Leerstand und Mietausfall“, „Als CSV“)

Je Objekt und Kalenderjahr, wie der Bericht es zeigt; über mehrere Objekte nacheinander, mit den Zeilen `Summe` am Ende
je Objekt und ohne eine über alle. Die Spalten:

`Jahr;Objekt;Art;Einheit;Mieter;Leerstand (Tage);Leerstand (Monate);Zeiträume;Zuletzt vereinbarte Kaltmiete (EUR);Entgangene Kaltmiete, Schätzung (EUR);Mietrückstand laut Mietkonto (EUR);Hinweis;Leerstandsmiete (EUR)`

`Art` ist `Leerstand` (eine Zeile je Einheit, Zimmer nach ihrer Wohnung), `Rückstand` (je Mietverhältnis mit mahnfähigem
Rückstand laut Mietkonto des Jahres, Stand am Tag des Exports, wie die Seite Mietkonto) oder `Summe` (am Ende). `Leerstand (Monate)` mit einer Nachkommastelle, Tage mal 12
durch die Tage des Jahres; `Zeiträume` die freien Tage als `TT.MM.JJJJ bis TT.MM.JJJJ`, durch Komma getrennt. Die
entgangene Kaltmiete ist eine Schätzung und keine Zahl der Steuer: Gerechnet wird mit der `Leerstandsmiete`, die du an der
Wohnung einträgst, sonst mit der zuletzt vereinbarten Kaltmiete. Jede der beiden Spalten nennt nur, was in die Schätzung
der Zeile einging, mehrere Beträge durch ` / ` getrennt. In der Zeile `Summe` nennt `Hinweis`, was die Beträge nicht zeigen: den Stand des Rückstands, wie
viele Einheiten ohne frühere Miete und ohne Leerstandsmiete nicht oder nur zum Teil geschätzt sind (dort steht `0,00`), dass im Jahr kein Tag
zählt, und bei einem Filter „nur die gefilterten Einheiten“. Ein Objekt, von dem ein Filter nichts übrig lässt, fehlt. Die Datei heißt
`leerstand-und-mietausfall-<Objekt, Alle-Objekte oder 3-Objekte>-<Jahr>.csv`, mit denselben Zusätzen `-gefiltert` und
`-unvollständig` wie oben. Neue Spalten kommen nur am Ende dazu; der Wortlaut in `Hinweis` ist
Anzeige und nicht Teil der Zusage.

### Instandhaltung als CSV (Seite „Berichte“, „Instandhaltung je Objekt“, „Als CSV“)

Für das gewählte Objekt je Kalenderjahr die Erhaltung aus „Kosten je Wohnung“ (Spalte `Erhaltung und Reparatur`, im Jahr
der Zahlung, nach Fläche wird nichts verteilt), je Einheit und zusammen. Die Spalten:

`Jahr;Einheit;Fläche (m²);Erhaltung (EUR);davon aus Arbeiten (EUR);je m² (EUR);Werbungskosten Erhaltung (EUR);Arbeiten;Hinweis`

Gezählt werden alle nicht umlagefähigen Kosten, auch Verwaltung und Zinsen, denn Mietfuchs kann sie nicht von Reparaturen
trennen; eine als Betriebskosten gebuchte Wartung steht ohne Betrag. Je Jahr eine Zeile je Wohnung, dann `Ganzes Haus` und
`Summe`. `Fläche` ist die heutige: eine Wohnung mit Zimmern ohne deren Fläche (die Zimmer haben eigene Zeilen), `Ganzes
Haus` und `Summe` die aller Wohnungen, anders als bei „Betriebskosten je m²“, das je Zeitraum die Fläche der Abrechnung
nimmt. `je m²` ist der Betrag durch die Fläche der Zeile, leer ohne Fläche. `Werbungskosten Erhaltung` steht nur in der Zeile `Summe`: die abziehbaren
Werbungskosten der Erhaltung laut Seite Steuer; weichen sie ab, nennt `Hinweis` den Grund (selbst genutzt, verbilligte
Vermietung, nach § 82b EStDV verteilt). `Arbeiten` nennt die eingetragenen Arbeiten (Art, Tag, Ausführender), eine ohne
Betrag mit dem Grund. Ein Jahr, das sich nicht rechnen lässt, steht nur als `Summe` mit dem Grund in `Hinweis`. Am Ende
das Mittel der letzten fünf Kalenderjahre vor dem laufenden (`Mittel <von>-<bis>`) je Einheit und `Summe`, eine
Obergrenze und keine Empfehlung für eine Rücklage; ein Jahr mit Fehler darin, Jahre vor dem Eigentumsübergang und nach der
Archivierung zählen nicht, ebenso wenig deren angebrochenes Jahr selbst; `Hinweis` nennt sie. Bleibt kein volles Jahr, fehlen die Zeilen `Mittel`. Nach dem Jahr der Archivierung stehen nur Jahre mit einem Betrag oder einer Arbeit da.
Hast du Jahre gewählt, stehen nur diese da, und das Mittel zählt die vollen darunter. Über mehrere Objekte kommt als letzte die Spalte
`Objekt` dazu, mit `Summe` und `Mittel` je Objekt und keiner Zeile über alle. Ist gefiltert, sagt es `Hinweis` in jeder Zeile `Summe`,
und `Werbungskosten Erhaltung` bleibt leer, denn die gibt es nur für das ganze Objekt. Die Datei heißt
`instandhaltung-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit gewählten Jahren dahinter (`-2021-2025`) und den Zusätzen
`-gefiltert` und `-unvollständig` wie oben. Neue Spalten kommen nur
am Ende dazu; der Wortlaut in `Arbeiten` und `Hinweis` ist Anzeige und nicht Teil der Zusage.

### Müllmeldung als CSV (Seite „Berichte“, „Müllmeldung“, „Als CSV“)

Je Objekt und Jahr die Personen jeder Einheit an zwölf Zähltagen, gruppiert nach Eingang. Die Spalten:

`Eingang;Einheit;01.<Jahr>;02.<Jahr>;03.<Jahr>;04.<Jahr>;05.<Jahr>;06.<Jahr>;07.<Jahr>;08.<Jahr>;09.<Jahr>;10.<Jahr>;11.<Jahr>;12.<Jahr>;Personenmonate;Vermerk`

Eine Zeile je Einheit mit der Personenzahl als ganzer Zahl je Monat (0, wenn niemand dort wohnt) und in `Vermerk`
dem Grund, etwa `frei: 01.2025 bis 03.2025` oder `Personenzahl fehlt: 05.2025`. Monate, deren Zähltag vor dem Eigentumsübergang oder nach dem Archivieren liegt, sind
leer, auch in den Summen, mit Grund in `Vermerk`; ein Objekt ganz ohne gezählten Monat steht bei mehreren Objekten nicht in der Datei. Unter den Einheiten eines Eingangs steht eine Zeile
`Summe Eingang`, am Ende `Alle Eingänge` mit `Summe gesamt`. Über mehrere Objekte kommt als letzte die Spalte `Objekt` dazu, und jedes
Objekt hat seine eigene Zeile `Summe gesamt`, denn jedes ist eine eigene Meldung. Die Datei heißt
`muellmeldung-<Objekt, Alle-Objekte oder 3-Objekte>-<Jahr>.csv`, mit dem Zusatz `-unvollständig` wie oben.
Sie enthält immer alle zwölf Monate, auch wenn der Bericht nur die mit einer Änderung zeigt.
Mit dem Haken „Nur Summen zeigen“ fehlen die Zeilen der Einheiten, die Spalten bleiben gleich. Hat ein Objekt nur einen Eingang,
steht dann eine einzige Zeile da: `Summe gesamt` mit der Anschrift des Eingangs statt `Alle Eingänge`.
Im `Vermerk` der Summen steht dann ohne Namen, was sonst an der Einheit steht: fehlende Personenzahl, überschneidende Mietverhältnisse, fehlendes
Einzugsdatum.
Neue Spalten kommen nur am Ende dazu; der Wortlaut in `Vermerk` ist Anzeige und nicht Teil der Zusage.

### Überschuss je Jahr als CSV (Seite „Berichte“, „Überschuss je Objekt über die Jahre“, „Als CSV“)

Je Kalenderjahr mit Vermietung die Zahlen der Seite Steuer (Anlage V) für ein Objekt oder die Summe der gewählten, wie der
Bericht sie zeigt, ab dem ersten Jahr mit einem Betrag. Die Spalten:

`Jahr;Objekt;Einnahmen (EUR);Werbungskosten (EUR);Überschuss (EUR);Veränderung zum Vorjahr (EUR);Veränderung zum Vorjahr (%);Hinweis`

`Einnahmen` nach Zeile 32, `Werbungskosten` die abziehbaren, `Überschuss` die Differenz. Die Veränderung steht nur, wenn
das unmittelbar vorige Jahr eine Zeile hat; die Prozentangabe mit einer Nachkommastelle, bezogen auf den Betrag des
Vorjahres, und nur, wenn er nicht 0 ist. `Objekt` ist der Name des Objekts, `Alle Objekte` oder etwa `3 Objekte`. Ein Jahr, dessen Bericht
nicht zu rechnen ist, steht ohne Beträge mit dem Grund in `Hinweis`; in der Summe mehrerer Objekte nennt `Hinweis` die
Objekte, die darin fehlen, und die Veränderung bleibt in diesem und im nächsten Jahr leer. Nach Objekt gruppiert hat jedes Objekt seine
Zeilen, ohne Summe über alle. Die Datei heißt `ueberschuss-je-jahr-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit gewählten
Jahren dahinter (`-2021-2025`). Neue Spalten kommen nur
am Ende dazu; der Wortlaut in `Hinweis` ist Anzeige und nicht Teil der Zusage.

### Rendite und Geldfluss als CSV (Seite „Berichte“, „Rendite und Geldfluss“, „Als CSV“)

Je Kalenderjahr ab der ersten erfassten Kaltmiete, Zahlung, Kostenposition oder Rate eine Zeile, mit eingetragenem Übergang beim Kauf ab diesem Jahr (und früher, wenn davor schon Geld floss), ältestes Jahr zuerst. Die Spalten:

`Jahr;Objekt;Kaltmiete (EUR);Kaufpreis (EUR);Mietrendite vor Kosten (%);Hinweis;Kaltmiete nach Kosten (EUR);Kaufpreis mit Kaufnebenkosten (EUR);Mietrendite nach Kosten (%);Mieten und Vorauszahlungen (EUR);Nachzahlungen (EUR);Ausgezahlte Guthaben (EUR);Verrechnete Hauswartvergütung (EUR);Sonstige Forderungen (EUR);Eingegangen vor Kauf (EUR);Miete des Erwerbers (EUR);Einnahmen (EUR);Kosten laut Steuerübersicht (EUR);Aus der Rücklage bezahlt (EUR);Bezahlt vor Kauf (EUR);Vermutlich Finanzierung (EUR);Zuführung zur Rücklage (EUR);Privater Teil (EUR);Kosten (EUR);Geldfluss vor Finanzierung (EUR);Hinweis zum Geldfluss;Zugeordnete Zinsen (EUR);Zugeordnete andere Finanzierungskosten (EUR);Zinsen (EUR);Tilgung (EUR);Sondertilgung (EUR);Andere Finanzierungskosten (EUR);Geldfluss nach Raten (EUR);Deckung der Raten (%);Privater Teil der Darlehen (EUR);Herkunft`

`Kaltmiete` ist die vereinbarte des Kalenderjahres mit Stellplätzen, ohne Vorauszahlungen, Pauschalen und Umsatzsteuer. `Kaufpreis` ist
der eingetragene ohne Kaufnebenkosten, bei Eigennutzung der des vermieteten Teils. Die Rendite hat zwei Nachkommastellen; ohne Kaufpreis
sind beide leer, nie 0. Ist für ein Jahr kein Mietverhältnis oder keine Kaltmiete erfasst, ist auch `Kaltmiete` leer. In der Summe mehrerer Objekte zählen nur die mit Kaufpreis, die übrigen nennt `Hinweis`. Hat keines einen,
steht nur die Summe der Mieten da. `Kaltmiete nach Kosten` ist die Miete abzüglich der nicht umgelegten Kosten und der Zuführung zur
Erhaltungsrücklage; geteilt durch `Kaufpreis mit Kaufnebenkosten` ergibt sie `Mietrendite nach Kosten`, beide nur über die Objekte, die sie
ergeben. Danach folgt der Geldfluss vor Finanzierung: `Einnahmen` und `Kosten` sind die Summe der Spalten davor, eine Kürzung steht mit
Minus, `Geldfluss vor Finanzierung` ist `Einnahmen` minus `Kosten`. Ohne eine einzige erfasste Zahlung trotz vereinbarter Miete sind die
Einnahmen und der Geldfluss leer. Die Spalten nach `Hinweis zum Geldfluss` sind nur gefüllt, wenn es im Jahr ein Darlehen oder andere Finanzierungskosten gibt:
`Zugeordnete Zinsen` und `Zugeordnete andere Finanzierungskosten` sind die aus den Kosten herausgenommenen Positionen (mit Minus, in
`Kosten` schon berücksichtigt), `Zinsen` und `Tilgung` die Jahreswerte der Bank, `Geldfluss nach Raten` ist `Geldfluss vor Finanzierung`
minus `Zinsen`, `Tilgung`, `Sondertilgung` und `Andere Finanzierungskosten`. Diese enthalten den privaten Teil bei Eigennutzung nicht, dafür
zugeordnete Zinsen, wenn in dem Jahr kein Teil des Darlehens auf das Objekt entfällt; `Hinweis zum Geldfluss` nennt beides. Fehlt ein Jahreswert, bleiben er, der Geldfluss nach Raten
und die Deckung leer. `Deckung der Raten` hat zwei Nachkommastellen, abgerundet; der Bericht zeigt ganze Prozent. `Privater Teil der Darlehen`
zählt nirgends mit. `Herkunft` sagt, woher Zinsen und Tilgung stammen: `Bank` oder `Schätzung`, sobald auch nur ein Darlehen der Zeile
geschätzt ist; ohne Zinsen und Tilgung ist sie leer. Geschätzt wird nur, wenn im Bericht „Jahre ohne Bankwert schätzen“ eingeschaltet ist,
und nie, wo ein Wert der Bank eingetragen ist.
Nach Objekt gruppiert hat jedes Objekt seine Zeilen, ohne Summe über alle. Die Datei heißt
`rendite-und-geldfluss-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit gewählten Jahren dahinter (`-2021-2025`) und dem Zusatz
`-unvollständig` wie oben. Neue Spalten kommen nur am Ende dazu; der Wortlaut in `Hinweis` und `Hinweis zum Geldfluss` ist Anzeige und nicht Teil der Zusage.

### Betriebskosten je m² als CSV (Seite „Berichte“, „Betriebskosten je m² im Verlauf“, „Als CSV“)

Je Abrechnungszeitraum die Kosten der Abrechnung, wie der Bericht sie zeigt, ältester Zeitraum
zuerst. Die Spalten:

`Zeitraum;von;bis;Stand;Teil;Kostenart;Betrag (EUR);Fläche (m²);je m² (EUR);Veränderung zum vorigen Zeitraum (%);Hinweis`

Je Zeitraum eine Zeile je Kostenart, dann die Summen der Teile (`Kostenart` ist `Summe`) und zuletzt `Gesamtkosten`
(gleich der Kachel „Gesamtkosten“ der Seite Abrechnung). `von` und `bis` sind `JJJJ-MM-TT`, `Stand` ist `abgeschlossen`,
`offen` oder `läuft noch`. `Teil` ist `Betriebskosten`, `Heizung und Warmwasser`, `Nicht umlagefähig`, `Ausgleich zur
Abrechnung` oder `Gesamtkosten`. `Fläche (m²)` ist die Fläche, nach der die Abrechnung nach Wohnfläche verteilt, bei einem
abgeschlossenen Zeitraum die mit dem Abschluss gespeicherte; ohne sie (Abschluss vor dieser Auswertung, keine Wohnfläche)
bleibt sie leer. `je m² (EUR)` steht nur bei den Betriebskosten. Die Veränderung mit einer Nachkommastelle steht nur
gegenüber dem unmittelbar vorigen, gleich langen Zeitraum mit demselben Beginnmonat und nicht bei einem, der noch läuft; bei der Summe der
Betriebskosten ist es die des Betrags je m². Ein Zeitraum, der sich nicht rechnen lässt, steht in einer Zeile ohne Beträge mit
dem Grund in `Hinweis`. Mehrere Objekte stehen in einer Datei: Am Ende kommt die Spalte `Objekt` dazu, eine Summe über alle gibt es nicht. Nach Kostenart gefiltert
heißt die letzte Zeile je Zeitraum `Summe der Auswahl` statt `Gesamtkosten`, und der `Hinweis` der Summen nennt den Filter. Die Datei heißt
`betriebskosten-je-m2-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit gewählten Jahren (`-2021-2025`), `-gefiltert`
und `-unvollständig` dahinter. Neue Spalten kommen nur am Ende dazu; der
Wortlaut in `Hinweis` ist Anzeige und nicht Teil der Zusage.

### Miete im Verlauf als CSV (Seite „Berichte“, „Miete im Verlauf“, „Als CSV“)

Je Objekt die Kaltmiete jeder Wohnung am 1. Januar jedes Jahres und heute. Die Spalten:

`Einheit;Zimmer;Fläche (m²);Stichtag;Mieter;Kaltmiete (EUR);Kaltmiete je m² (EUR);Inklusivmiete;Letzte Änderung;Art der letzten Änderung`

Eine Zeile je Wohnung und Stichtag, an dem sie vermietet war (Stichtag als `TT.MM.JJJJ`); an einem Tag ohne
Mietverhältnis fehlt die Zeile, es gibt keine Zeile mit 0. `Zimmer` und `Inklusivmiete` sind `ja` oder `nein`. Ohne
eingetragene Stufe der Kaltmiete bleiben die beiden Beträge leer. `Letzte Änderung` und ihre Art stehen nur in der Zeile
von heute. Bei einem archivierten Objekt endet die Datei am Tag des Übergangs: Er ist der letzte Stichtag, statt heute. Der Abstand der Wohnungen je m² steht nur in der Ansicht. Mehrere Objekte stehen in einer Datei: Am Ende kommt die Spalte `Objekt` dazu, eine Summe über alle gibt es nicht.
Die Datei heißt `miete-im-verlauf-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit denselben Zusätzen.
Neue Spalten kommen nur am Ende dazu; der Wortlaut der Art ist Anzeige und nicht Teil der Zusage.

### Ergebnisse der Abrechnungen über die Jahre als CSV (Seite „Berichte“, „Ergebnisse der Abrechnungen über die Jahre“, „Als CSV“)

Je Objekt und Abrechnungszeitraum das Ergebnis jedes Mietverhältnisses, wie es die Übersicht „Ergebnis je Mieter“ des
Zeitraums zeigt. Die Spalten:

`Zeitraum;Zeitraum von;Zeitraum bis;Stand;Mietverhältnis-Kennung;Mieter;Wohnung;Kosten (EUR);Vorauszahlungen (EUR);Ergebnis Betriebskosten (EUR);Ergebnis Heizkosten (EUR);Ergebnis (EUR);Vorauszahlung je Monat (EUR);Deckung durch Vorauszahlungen (%);Hinweis`

Je Zeitraum eine Zeile je Mietverhältnis, dann eine Zeile `Summe` ohne Kennung mit der Deckung (Vorauszahlungen geteilt
durch Kosten, eine Nachkommastelle). Das Ergebnis trägt das Vorzeichen der Abrechnung: positiv ein Guthaben, negativ eine
Nachzahlung. `Stand` ist `versendet`, `abgeschlossen`, `vorläufig` (nicht abgeschlossen) oder `läuft noch`. Ohne Ergebnis
(Zeitraum läuft, keine Kosten, ohne Abrechnung) bleiben die Beträge leer, auch in der Zeile `Summe`, wenn kein Mieter eines
hat; der Grund steht im `Hinweis`. Ergäbe die heutige Rechnung
für einen Abschluss andere Beträge, sagt es der `Hinweis` der Zeile `Summe` wie die Übersicht „Ergebnis je Mieter“. `Vorauszahlung je
Monat` ist bei einer abgeschlossenen Abrechnung die bisherige Rate laut Anschreiben, wenn es eine Anpassung ankündigte, sonst
die Rate laut heutiger Staffel (Betriebs- und Heizkosten zusammen) im letzten Monat des Zeitraums. Mehrere Objekte stehen in einer Datei: Am Ende kommt die Spalte `Objekt` dazu, eine Summe über alle gibt es nicht. Nach Ergebnis, Stand, Nutzungsart oder Wohnfläche gefiltert
zählt `Summe` nur die gezeigten Zeilen, und ihr `Hinweis` nennt den Filter. Die Datei heißt
`ergebnisse-ueber-die-jahre-<Objekt, Alle-Objekte oder 3-Objekte>.csv`, mit denselben Zusätzen. Neue Spalten kommen nur am Ende dazu; der Wortlaut in `Hinweis` ist Anzeige und
nicht Teil der Zusage.

### Kosten zum Vorjahr als CSV (Seite „Berichte“, „Kosten im Überblick und zum Vorjahr“, „Als CSV“)

Je Objekt, Abrechnungszeitraum und Kostenart eine Zeile, dazu zwei Zeilen mit dem Anteil von Mietern und Vermieter; ohne
Summenzeilen. Beginnen im Jahr zwei Zeiträume (nach einer Umstellung), stehen beide in der Datei. Die
Spalten: `Objekt;Zeitraum;Zeitraum davor;Art;Bezeichnung;Vorjahr (EUR);Betrag (EUR);Veränderung (EUR);Abrechnung`.

`Art` ist `Kostenart` oder `Anteil`; wer die Kosten summiert, nimmt nur die Zeilen `Kostenart`. `Bezeichnung` ist die Kostenart
oder `Auf Mieter umgelegt` und `Vermieteranteil`. Die Anteile kommen aus der Abrechnung und haben kein Vorjahr; mit einem Filter
nach Kosten fehlen sie. Sind für den Zeitraum davor keine Kosten erfasst, bleiben `Vorjahr` und `Veränderung` leer; ist er
nur verschieden lang oder beginnt er in einem anderen Monat, bleibt `Veränderung` leer. Ein Objekt ohne
Kosten im Zeitraum hat keine Zeile. `Abrechnung` ist `Entwurf` oder `abgeschlossen`. Die Datei heißt
`kosten-zum-vorjahr-<Objekt, Alle-Objekte oder 3-Objekte>-<Zeitraum>.csv`.

### Nachzahlungen und Guthaben als CSV (Seite „Berichte“, „Nachzahlungen und Guthaben je Jahr“, „Als CSV“)

Je Posten eine Zeile mit denselben Spalten wie „Als CSV“ an der Karte im Mietkonto, bei mehreren Objekten mit der Spalte `Objekt`
davor. Die Datei heißt `nachzahlungen-und-guthaben-<Objekt, Alle-Objekte oder 3-Objekte>-<Jahr>.csv`.

### Offene Posten als CSV (Seite „Berichte“, „Offene Posten“, „Als CSV“)

Je Posten eine Zeile, danach je Guthaben eine. Die Spalten (bei mehreren Objekten `Objekt` davor):
`Mieter;Wohnung;Ausgezogen am;Art;Wofür;Fällig am;Alter;Offen (EUR);Guthaben des Mieters (EUR);Hinweis`.

`Art` ist `Miete`, `Abrechnung`, `Sonstige Forderung` oder `Mietrückstand aus einem anderen Programm`. Ein Posten in Raten
hat je offener Rate eine Zeile mit ihrem Tag; zusammen ergeben sie ihn. `Fällig am` ist leer, wenn die Abrechnung nicht als
versandt eingetragen ist. Ein Guthaben steht nur in seiner eigenen Spalte und ist mit nichts verrechnet. Die Datei heißt
`offene-posten-<Objekt, Alle-Objekte oder 3-Objekte>-<Tag>.csv`.

Ohne „Einzelne Posten zeigen“ (Vorgabe ab fünf Objekten) heißt die Datei `offene-posten-je-mieter-…` und hat je Mieter eine Zeile:
`Mieter;Wohnung;Ausgezogen am;Bis 30 Tage (EUR);31 bis 90 Tage (EUR);Über 90 Tage (EUR);Fällig zusammen (EUR);Noch nicht fällig (EUR);Guthaben des Mieters (EUR)`.
`Fällig zusammen` ist leer, wo Mietfuchs die Mieten nicht kennt.

### Mieteinnahmen als CSV (Seite „Berichte“, „Mieteinnahmen“, „Als CSV“)

Je Mieter und Monat eine Zeile, „Gruppieren nach“ ändert sie nicht. Die Spalten (bei mehreren Objekten `Objekt` davor):
`Mieter;Wohnung;Monat;Vereinbart (EUR);Gezahlt bis heute (EUR);Offen heute (EUR);Stand`.

In einem vergangenen Jahr und über mehrere Jahre heißen die beiden Spalten `Gezahlt bis Jahresende (EUR)` und `Offen am Jahresende (EUR)`:
Sie nennen den Stand am 31.12. des Jahres, im laufenden den von heute. `Gezahlt` ist, was für den Monat zählt und bis dahin einging. Kam
Geld für Monate eines anderen Jahres oder war es schon vorher da, steht der Unterschied in einer eigenen Zeile (`2026 für andere Jahre`
in der Spalte `Monat`); so ergibt die Spalte je Jahr, was in ihm einging. Ein nicht geführter Monat hat leere Beträge und den Grund
in `Stand`. `Offen` ist nur der Rückstand; Gestundetes und was nur noch über die Abrechnung geht, nennt `Stand`. Offenes aus der Zeit vor
dem ersten Jahr hat eine eigene Zeile (`vor 2026` in der Spalte `Monat`). Die Datei heißt
`mieteinnahmen-je-monat-<Objekt, Alle-Objekte oder 3-Objekte>-<Jahr oder 2024-2026>.csv`.

Ohne „Monate zeigen“ (Vorgabe ab fünf Objekten und über mehrere Jahre) hat die Datei je Mieter und Jahr eine Zeile und heißt
`mieteinnahmen-je-jahr-…`. Die Spalten:
`Mieter;Wohnung;Jahr;Vereinbart (EUR);Gezahlt im Jahr (EUR);Rückstand (EUR);Stand;Hinweis`, über mehrere Jahre
`Rückstand am Jahresende (EUR)`. Den Rückstand mehrerer Jahre zähle nicht zusammen, er enthält die Jahre davor.

Hat ein Mieter der Datei den Stellplatz als eigenen Posten, kommt in beiden Fassungen als letzte die Spalte `davon Stellplatz (EUR)` dazu. Der
Betrag steckt schon in `Vereinbart (EUR)`; zähle ihn nicht dazu. Neue Spalten kommen nur am Ende dazu.

### Verbrauch je Wohnung als CSV (Seite „Berichte“, „Verbrauch je Wohnung“, „Als CSV“)

Je Wohnung und Zählerart eine Zeile, danach je Mieter seine, wo im Zeitraum jemand ein- oder auszog, und eine für den Verbrauch, der
in keine Mietzeit fällt. Die Spalten:
`Objekt;Zeitraum;Zeitraum davor;Art;Wohnung oder Zähler;Mieter;Von;Bis;Zählerart;Zähler;Einheit;Verbrauch davor;Verbrauch;Veränderung;Ganz gemessen;Hinweise`.

`Art` ist `Wohnung`, `Haus (Hauptzähler)`, `Haus (Teil des Hauses)`, `Heizanlage`, `Teil des Mieters` oder `Ohne Mietverhältnis`. Zeilen mit
`Teil des Mieters` und `Ohne Mietverhältnis` stecken schon in der Zeile der Wohnung; zähle sie nicht dazu. `Ohne Mietverhältnis` hat kein
`Von` und `Bis`, weil es mehrere Zeiten sein können. Ohne Ablesung ist `Verbrauch` leer, nie 0. Steht in `Ganz gemessen` `nein`, ist der
Wert nur, was gemessen ist, oder ein Stand ist zu prüfen; was es ist, steht in `Hinweise`. `Veränderung` steht in der Einheit der Zeile
und nur, wo beide Zeiträume gleich lang sind, im selben Monat beginnen und ganz gemessen sind.
Die Datei heißt `verbrauch-je-wohnung-<Objekt, Alle-Objekte oder 3-Objekte>-<Zeitraum>.csv`.

### Zähler als CSV (Seite „Berichte“, „Zähler“, „Als CSV“)

Je Zähler eine Zeile, ohne Summe, in der Reihenfolge des Berichts. Die Spalten:
`Objekt;Zählerart;Zähler;Zählernummer;Zuordnung;Belegung;Letzter Stand;Einheit;Abgelesen am;Geschätzt;Ausgebaut;Marktlokation;Davon NT`.

`Belegung` ist `leer` oder `belegt` am Tag des Exports, bei Zählern des Hauses und der Heizanlage leer. `Letzter Stand` ist die jüngste
Ablesung bis zu diesem Tag, ohne Ablesung leer. `Geschätzt` und `Ausgebaut` enthalten `ja` oder nichts; ausgebaute Zähler stehen nur mit
dem Haken „Auch ausgebaute Zähler zeigen“ darin. Bei einem Zähler mit zwei Tarifen ist `Letzter Stand` die Summe aus HT und NT, `Davon
NT` der Teil NT; bei allen anderen ist die Spalte leer. Die leeren Spalten zum Eintragen gibt es nur im Druck.
Die Datei heißt `zaehler-<Objekt, Alle-Objekte oder 3-Objekte>-<Datum>.csv`.

### Objektvergleich als CSV (Seite „Berichte“, „Objektvergleich“, „Als CSV“)

Je Objekt eine Zeile, ohne Summe. Die Spalten:
`Objekt;Jahr;Kaltmiete am;Kaltmiete je m² und Monat (EUR);Betriebskosten je m² (EUR);Betriebskosten (EUR);Einheiten mit Leerstand;Freie Tage;Entgangene Kaltmiete (Schätzung) (EUR);Instandhaltung (EUR);Instandhaltung je m² (EUR);Überschuss (EUR);Hinweis`.

Die Betriebskosten gelten für den Abrechnungszeitraum, der in `Jahr` beginnt, alles Übrige für das Kalenderjahr; die Kaltmiete für den Tag
in `Kaltmiete am`. Ein leeres Feld heißt: keine Zahl, der Grund steht in `Hinweis`. Die Datei heißt
`objektvergleich-<Alle-Objekte oder 3-Objekte>-<Jahr>.csv`.

### Kautionen als CSV (Seite „Berichte“, „Kautionen“, „Als CSV“)

Je Kaution eine Zeile mit denselben Spalten wie „Als CSV“ im Reiter „Kautionen“ des Mietkontos, bei mehreren Objekten mit der Spalte
`Objekt`. Die Datei heißt `kautionen-<Objekt, Alle-Objekte oder 3-Objekte>-<Tag>.csv`.

### Mieterhöhungen als CSV (Seite „Berichte“, „Mieterhöhungen im Überblick“, „Als CSV“)

Je Mietverhältnis eine Zeile mit denselben Spalten wie „Als CSV“ im Fenster der Stammdaten, bei mehreren Objekten mit der Spalte
`Objekt` davor, immer ohne Vergleichsmiete. Gibt es eine Runde der Mieterhöhung, steht sie in der letzten Spalte `Runde`. Die Datei heißt `mieterhoehungen-<Objekt, Alle-Objekte oder 3-Objekte>-<Tag>.csv`.

Die Dateien dieser Berichte enden mit Filter auf `-gefiltert` und, wenn sich ein Objekt nicht laden ließ, auf `-unvollständig`; „Gruppieren
nach“ ändert sie nicht.

### Listen als CSV (über jeder Liste, etwa Wohnungen, Kosten, Mietkonto, Kautionen oder Unterlagen, „Als CSV“)

Die Datei enthält genau die Zeilen, die du gerade siehst, in derselben Reihenfolge, dazu Spalten, die am Bildschirm
unter einer anderen stehen (etwa Zimmer, Rechnungssteller, Einzug und Auszug). Hast du gruppiert, steht die Gruppe als erste
Spalte in jeder Zeile, sofern keine Spalte wörtlich dasselbe sagt; Summenzeilen gibt es nicht. Zugeklappte frühere
Mietverhältnisse und zugeklappte Prüfungen fehlen, die Meldung nach dem Export nennt sie. Die Form ist die der übrigen CSV-Dateien (Semikolon,
UTF-8 mit BOM, Beträge in Euro mit Komma, Datum als TT.MM.JJJJ).

**Diese Dateien sind zum Weiterarbeiten in einer Tabellenkalkulation gedacht, nicht als feste Schnittstelle**: Ihre Spalten folgen
der Liste und ändern sich mit ihr. Wieder einlesen kann Mietfuchs sie nicht.

### Belege für die Steuer (Seiten Steuer und Unterlagen, ZIP)

Du lädst es auf der Seite Steuer mit „Belege für die Steuer (ZIP)“ neben „Drucken / PDF“ oder auf der Seite
„Unterlagen“ in der Ansicht „Nach Kostenart“, jeweils für das gewählte Jahr und Objekt. Auf der Seite Steuer entscheidet der Haken „Verträge und Dokumente
mitnehmen“ (vorgegeben an), ob die Dokumente dabei sind; der Knopf in den Unterlagen nimmt sie immer mit.

Das ZIP enthält die Belege in einem Ordner je Gruppe der Anlage V und zwei CSV-Dateien. **Ihre Form
kann sich mit Ankündigung im Changelog ändern**, etwa wenn ein neuer Vordruck der Anlage V eine weitere
Spalte verlangt; eine Fassungsnummer tragen sie nicht.

Mit Dokumenten (Seite „Unterlagen“) kommen Ordner nach Art und eine dritte CSV-Datei dazu, nur für Dokumente mit dem
Haken „In „Belege für die Steuer“ mitnehmen“, des gewählten Objekts und aus eigenen Ordnern ohne Objekt (dort jeweils im
Unterordner `Ohne Objekt/`). Dokumente ohne Objekt gehören dem Vermieter aus den Einstellungen: Ein Objekt mit eigenem,
abweichendem Vermieter (etwa einer Erbengemeinschaft) bekommt sie nicht. Die Ordner:

- `00 Dauerunterlagen/`: was „gilt dauerhaft“ trägt und im Jahr gilt: der Mietvertrag jedes Mietverhältnisses, das
  im Jahr besteht, gleich welches Datum er trägt; Nachtrag, Kündigung und Stellplatzvertrag ebenso, aber erst ab dem
  Jahr ihres Datums; Kaufvertrag,
  Darlehen, Versicherung, Energieausweis und Ähnliches ab ihrem Datum bis „gültig bis“. Ein Vertrag ohne
  Mietverhältnis zählt nach seinem Datum.
- `Bescheide/`, `Rechnungen/`, `Abrechnungen/`, `Verträge/`, `Fotos und Nachweise/`, `Weitere Dokumente/`: die
  übrigen Dokumente mit Datum im Jahr nach ihrer Art. Unter `Weitere Dokumente/` liegt auch der Jahresauszug der Bank,
  den du an einem Darlehen des Objekts für dieses Jahr abgelegt hast; hängt er an einer Kostenposition des Jahres, liegt
  er schon bei deren Belegen.
- `Dokumente.csv`, eine Zeile je Dokument, auch für eine Notiz (sie hat keine Datei, die letzte Spalte bleibt leer):

`Nummer;Art;Datum;Titel;Bezug;Dauerunterlage;Dateiname`

Der Bezug nennt Objekt, Wohnung oder Mietverhältnis ohne Mieternamen, der Dateiname den Pfad im ZIP. Die Datei heißt
`<Datum> <Art> - <Bezug> - <Titel> [<Nummer>]` mit der Endung des Originals; beim Mietverhältnis nennt der Bezug
Wohnung und Nachnamen. Ordnernamen und Spalten gelten wie die der übrigen CSV-Dateien.

`Übersicht.csv`, eine Zeile je Position:

`Gruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung`

Nur wenn es so einen Teil gibt, stehen vor `abziehbar (EUR)` zusätzlich die Spalten
`unentgeltlich § 21 Abs. 2 EStG (EUR)` (verbilligte Vermietung) und `verteilt § 82b EStDV (EUR)`
(verteilter Erhaltungsaufwand), in dieser Reihenfolge.

`Einnahmen.csv`, eine Zeile je Mietverhältnis und eine Summenzeile (hier für 2025, das Jahr steht in
zwei Spaltennamen):

`Wohnung;Mieter;Beginn;Ende;an Angehörige vermietet;Miete ohne Umlagen (EUR);davon Inklusivmiete (EUR);davon ohne vereinbarte Miete (EUR);Umlagen laufend (EUR);davon Pauschale (EUR);Abrechnung Nachzahlung/Erstattung (EUR);Mieten für frühere Jahre (EUR);Einnahmen 2025, Summe der Zeilen (EUR);darin aus dem Vorjahr nach der Zehn-Tage-Regel (EUR);nicht darin, zählt im Folgejahr nach der Zehn-Tage-Regel (EUR);gezahlt 2025 laut Datum, zum Abgleich mit dem Kontoauszug (EUR)`

### Unterlagen als ZIP (Seite „Unterlagen“, „Als ZIP“)

Auf der Seite „Unterlagen“ lädt „Als ZIP“ den gewählten Ordner des Baums samt allem darunter, oder in den Ansichten
„Nach Jahr“ und „Nach Art“ alles, was die Ansicht zeigt, über alle Objekte. Die Datei heißt
`unterlagen.zip`.

- **Ein Ordner des Baums**: Seine Unterordner (Wohnungen, Mietverhältnisse, Ausstattung, Schäden, Meldungen, Arbeiten, eigene
  Ordner) stehen als Ordner im ZIP, mit derselben Bezeichnung wie im Baum.
- **Eine Ansicht**: gegliedert nach Art wie im Steuer-ZIP (`00 Dauerunterlagen/`, `Bescheide/`, `Rechnungen/`,
  `Abrechnungen/`, `Verträge/`, `Fotos und Nachweise/`, `Weitere Dokumente/`). „Nach Jahr“ nimmt die Dauerunterlagen,
  die im Jahr gelten.

Die Dateien heißen wie im Steuer-ZIP `<Datum> <Art> - <Bezug> - <Titel> [<Nummer>]` mit der Endung des Originals, bei
einem Beleg mit dem Betrag vor der Nummer; eine Notiz kommt als `.txt`. Gleiche Namen im selben Ordner bekommen ` (2)`,
` (3)` … vor der Endung. Ganz oben liegt `00 Inhaltsverzeichnis.csv`, eine Zeile je Datei:

`Nummer;Datum;Art;Bezug;Titel;Betrag;Kostenart;Umlagefähig;Dauerunterlage;Originalname;Platz im Baum`

| Spalte | Bedeutung und Format |
| --- | --- |
| `Nummer` | Die Belegnummer, vierstellig (`0042`); leer bei einem Beleg ohne Nummer. |
| `Datum` | Datum des Dokuments bzw. des Belegs, `JJJJ-MM-TT`. |
| `Art`, `Bezug`, `Titel` | Art in Worten, Bezug (Objekt, Wohnung oder Mietverhältnis, beim Mietverhältnis mit Nachnamen), Titel. |
| `Betrag` | Nur bei Belegen: Summe der Positionen, an denen der Beleg hängt, als Zahl wie in den übrigen CSV-Dateien (`1234,56`, ohne Tausenderpunkt und Eurozeichen). |
| `Kostenart`, `Umlagefähig` | Nur bei Belegen: Kostenart der ersten Position und `ja` oder `nein`. |
| `Dauerunterlage` | `ja` bei „gilt dauerhaft“, sonst `nein`. |
| `Originalname` | Name der Datei beim Ablegen. |
| `Platz im Baum` | Der Weg im Baum der Unterlagen, Stufen getrennt mit ` › `. |

Ordnernamen und Spalten gelten wie die der übrigen CSV-Dateien; neue Spalten kommen nur am Ende dazu.
