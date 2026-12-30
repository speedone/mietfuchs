<p align="center">
  <img src="client/public/icon-192.png" width="96" height="96" alt="Mietfuchs-Logo">
</p>

<h1 align="center">Mietfuchs</h1>

<p align="center">
  <b>Die kostenlose Nebenkostenabrechnung für private Vermieter, komplett auf dem eigenen Rechner.<br>
  Keine Cloud, kein Konto, keine Abogebühren.</b>
</p>

<p align="center">
  <a href="https://mietfuchs-app.de">Website</a> ·
  <a href="https://mietfuchs-app.de/herunterladen">Herunterladen</a> ·
  <a href="https://apps.microsoft.com/detail/9PMHZ0ZJPZDZ">Microsoft Store</a> ·
  <a href="docs/">Dokumentation</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/speedone/mietfuchs/releases/latest"><img src="https://img.shields.io/github/v/release/speedone/mietfuchs?label=Download&logo=github" alt="Download"></a>
  <img src="https://img.shields.io/badge/Node-%E2%89%A5%2024.15-339933?logo=node.js&logoColor=white" alt="Node ≥ 24.15">
  <img src="https://img.shields.io/badge/100%25-lokal%20%26%20offline-2563eb" alt="100% lokal & offline">
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white" alt="Docker ready">
</p>

Mietfuchs nimmt dir die jährliche **Nebenkostenabrechnung** (Betriebskostenabrechnung) ab: Kosten
und Belege erfassen (optional per KI-Auswertung, auf Wunsch lokal), Zählerstände pflegen, die
**Heizkostenabrechnung** nach der Heizkostenverordnung erstellen oder die eines Messdienstes
übernehmen, und am Jahresende eine fertige, centgenau verteilte Abrechnung je Mieter ausdrucken,
inklusive Mietkonto und Steuer-Übersicht für die **Anlage V**. Gemacht für **private Vermieter**:
ob ein Mehrfamilienhaus, mehrere Häuser, eine vermietete Eigentumswohnung oder das eigene Haus mit
Einliegerwohnung. Alle Daten liegen **lokal** in einer Datenbank bei dir, **ohne Cloud und ohne
Konto**.

Mehr auf der Website **[mietfuchs-app.de](https://mietfuchs-app.de)**: Funktionen, Download für jedes
System und Ratgeber zur Nebenkostenabrechnung (Frist, Vorlage, umlagefähige Kosten, Heizkosten, Steuer).

<p align="center">
  <a href="https://apps.microsoft.com/detail/9PMHZ0ZJPZDZ?referrer=appbadge&mode=direct"><img src="https://get.microsoft.com/images/de%20dark.svg" width="240" alt="Mietfuchs im Microsoft Store herunterladen"></a>
</p>

![Cockpit: der Stand der Abrechnung auf einen Blick](docs/screenshots/cockpit.png)

| Abrechnung je Mieter, mit Rechenweg | Steuer-Übersicht (Anlage V) mit Eigennutzung |
| --- | --- |
| [![Abrechnung](docs/screenshots/abrechnung.png)](docs/screenshots/abrechnung.png) | [![Steuer / Anlage V](docs/screenshots/steuer.png)](docs/screenshots/steuer.png) |

<sub>Alle Abbildungen zeigen frei erfundene Beispieldaten. Weitere Ansichten (Mietkonto, Unterlagen, Kosten, Zähler …)
unter [Funktionsweise](docs/funktionsweise.md#ansichten).</sub>

## Funktionen

**Objekte und Mietverhältnisse**

- 🏘️ **Mehrere Objekte** in einer Installation: Häuser und Eigentumswohnungen, jedes rechnet für sich
- 🏠 **Selbstgenutzte Wohnung, Garage, Stellplatz:** zählen in die Verteilbasis, der Anteil der selbstgenutzten bleibt beim Vermieter
- 🛏️ **Zimmer einer Wohnung (WG)** einzeln vermieten: jedes Zimmer mit Anteil an der Wohnfläche, die Wohnung zählt genau einmal
- 📈 **Staffeln** für Personenzahl, Vorauszahlung, Kaltmiete und Pauschale: kein neues Mietverhältnis bei Geburt, Auszug oder Erhöhung
- 🧾 **Betriebskosten je Mietverhältnis:** Abrechnung, Pauschale oder Inklusivmiete, getrennt für kalte Betriebskosten und Heizung
- 📅 **Abrechnungszeitraum wählbar:** Kalenderjahr oder etwa Mai bis April, mit Vorschau beim Wechsel
- 📡 **Baujahr der Kabel- oder Antennenanlage** am Objekt, denn davon hängt ab, ob ihre Kosten nach 2024 noch umlagefähig sind
- 🗃️ **Erweiterte Stammdaten** (Kontakt, Kaution, Vertragsdatum, Zimmer/Etage, eigene Mieternummer) optional je Mieter und Wohnung; die Mieternummer auf Wunsch auf Brief, Aufstellung und in den Exporten
- 📊 **Tabellen zum Sortieren und Filtern:** Wohnungen, Mietverhältnisse, Kosten, Zahlungen, Mietkonto, Kautionen, Zähler, Unterlagen und Meldungen über die Spaltenköpfe sortieren, ab zehn Einträgen durchsuchen, filtern und gruppieren, die gezeigte Liste drucken oder als CSV mitnehmen; ab zwei Objekten die Wohnungen aller Objekte in einer Tabelle, etwa nach Kaltmiete je m²
- 🏷️ **Merkmale an der Wohnung:** freie Begriffe wie Balkon oder Einbauküche, nach denen du über alle Objekte suchst und filterst, etwa alle freien 2-Zimmer-Wohnungen mit Balkon und Dusche
- 📂 **Akten:** ein Klick auf Mieter, Wohnung oder Objekt zeigt, was offen ist, dazu Eckdaten, Verlauf und Dokumente
- 🗝️ **Schlüssel** je Objekt und Wohnung: welche es gibt und wie viele
- 🗓️ **Belegung auf einen Blick:** welche Einheit heute frei oder vermietet ist, an wen und seit wann, je Einheit mit allen früheren Mietern
- 🏚️ **Leerstandsmiete** je Wohnung: was sie leer im Monat bringen könnte, damit schätzt der Bericht „Leerstand und Mietausfall“
- 🗑️ **Müllmeldung** je Objekt und Jahr für die Abfallgebühr: Personen je Wohnung und Monat aus den Mietverhältnissen, Summe je Eingang, zum Drucken und als CSV, auf Wunsch nur die Summen; bei Häusern mit mehreren Hausnummern trägst du an der Wohnung die „Anschrift des Eingangs“ ein
- 🚗 **Stellplatz oder Garage am Mietverhältnis:** im selben Vertrag, in der Kaltmiete enthalten oder als eigener Posten mit eigener Staffel; einen als Einheit angelegten Stellplatz wählst du aus, dann gilt er als vermietet
- 🔩 **Kleinreparaturklausel:** Grenzen wie im Vertrag am Mietverhältnis, eine Reparatur dem Mieter zuordnen; Mietfuchs zeigt seinen Anteil bis zur Jahresgrenze, was er erstattet hat, und warnt mit Fundstelle bei Grenzen über dem, was Gerichte gehalten haben
- 🧹 **Mieter mit Hauswarttätigkeiten:** Kosten für das, was er selbst erledigt, trägt er nicht mit, eine Vergütung wird mit der Miete verrechnet
- 📦 **Objekte archivieren:** ein verkauftes oder selbst bezogenes Objekt aus dem Alltag nehmen, mit Prüfung, was vor dem Übergang offen ist; nach einem Verkauf stehen spätere Mieten nicht mehr offen
- 🔐 **Kaution führen:** Eingänge auch in Raten, Zinsen, Verrechnung und Rückzahlung je Mietverhältnis, alle Kautionen in einer Übersicht; nach dem Auszug eine druckbare Aufstellung mit dem, was auszuzahlen bleibt, bei verpfändetem Sparbuch oder Bürgschaft ein Schreiben zur Freigabe; nach einem Verkauf die Übergabe an den Erwerber

**Kosten und Verteilung**

- 🧮 **Centgenaue Verteilung** nach Wohnfläche, Personenzahl, Wohneinheiten, Verbrauch, direkt, vereinbarten Anteilen, laut Hausgeldabrechnung oder mit Einzelbeträgen
- ✂️ **Eine Rechnung, mehrere Positionen** mit eigenem Umlageschlüssel; die Verteilbasis lässt sich je Position eingrenzen (z. B. Aufzug nur für die oberen Etagen)
- ☑️ **Mehrere Positionen auf einmal:** auswählen und gemeinsam den Umlageschlüssel setzen oder löschen, ganz oder gar nicht, als ein Schritt im Verlauf
- 📥 **Kosten aus einer Tabelle einlesen:** CSV-Datei mit eigener Spaltenzuordnung, Vorschau je Zeile und Rückfragen statt Raten
- 🔁 **Kosten aus dem Vorjahr übernehmen:** Positionen samt Umlageschlüssel und Notiz übernehmen, nur den neuen Betrag eintragen; den Schlüssel merkt sich Mietfuchs je Kostenart
- 🛠️ **§35a-Lohnanteil nach Art der Arbeitskosten, Gutschriften, Erhaltungsrücklage** und Reparaturen, die sich für die Steuer einer Einheit zuordnen lassen
- ➗ **Vorwegabzug für Gewerbe:** ein fester Betrag oder Prozentsatz einer Rechnung vorweg an Laden, Praxis oder Büro, den Rest verteilt der Schlüssel unter den übrigen Einheiten, nachvollziehbar im Rechenweg
- 📆 **Leerstand und Zeiträume:** Leerstand trägt der Vermieter, eine Rechnung über zwei Zeiträume teilt Mietfuchs nach Tagen auf, auch beim Buchen aus dem Eingang
- 📏 **Zähler** mit Jahres- und Zwischenablesung beim Mieterwechsel, Zählerwechsel, geschätzter Ablesung mit Begründung, Plausibilitäts- und Eichfrist-Warnung; am Stromzähler Marktlokation und auf Wunsch zwei Tarife (HT und NT); die Stände aller Zähler zu einem Stichtag in einem Fenster, mit Rückgängig; Zählerstände, Wohnungen und Mietverhältnisse aus einer Tabelle (CSV) einlesen, ganz ohne KI; die Ableseliste des Messdienstes als PDF oder Foto liest eine eingerichtete KI; beides mit Vorschau und in einem Schritt rückgängig zu machen
- 💧 **Allgemeinverbrauch am Hauptzähler** (Treppenhaus, Garten, Messdifferenz) nach Zählern, Fläche, Personen oder Einheiten verteilen, auch über Zähler für einen Teil des Hauses wie den Allgemeinstrom

**Heizung und Warmwasser**

- 🔥 **Eigene Heizkostenabrechnung** nach §§ 7 bis 9 HeizkostenV mit Wärme- und Warmwasserzählern oder Heizkostenverteilern
- 📋 **Abrechnung eines Messdienstes übernehmen,** auf Wunsch per KI ausgelesen
- 🌍 **CO₂-Kosten** nach dem Stufenmodell des CO2KostAufG zwischen Mieter und Vermieter aufteilen
- 🛢️ **Brennstoffvorrat, mehrere Heizanlagen, Etagenheizungen, Kesseltausch** und eine eigene Heizperiode; Betriebsstrom aus dem Allgemeinstrom herausrechnen
- ⚖️ **Kürzungsrecht im Blick:** Hinweis nach § 12 HeizkostenV bei Verteilung ohne Verbrauchsanteil und bei Geräten, die aus der Ferne ablesbar sein müssen

**Abrechnung, Mietkonto, Steuer**

- 📄 **Fertige Abrechnung** je Mieter mit Saldo, Zahlungsaufforderung (bei Lastschrift die Ankündigung des Einzugs), §35a-Bescheinigung mit Zwischensumme je Art und Vorschlag zur Vorauszahlungsanpassung (§560 BGB) nach deinen Schwellen und deiner Rundung, auf Wunsch mit QR-Code zum Bezahlen einer Nachzahlung und mit Rechnungen gleicher Kostenart in einer Zeile; Druck oder PDF, im Programmfenster alle Abrechnungen auf einmal als PDF-Dateien
- 🔍 **Rechenweg** jeder Zeile aufklappbar; eine Abrechnung wird vor dem Versand abgeschlossen und eingefroren, der Versand danach mit Datum festgehalten, auch je Mieter, spätere Abweichungen zeigt Mietfuchs je Mieter
- 📎 **Abrechnung mit Vorbehalt:** fehlt noch ein Bescheid, verschickst du die Abrechnung trotzdem und berechnest später nur den Unterschied nach, mit eigenem Schreiben
- ✉️ **Einwendungen der Mieter** gegen die Abrechnung mit Eingang und Stand festhalten; offene stehen im Cockpit, vermutlich verspätete sind gekennzeichnet
- ⏰ **Fristen im Blick:** „Demnächst fällig“ im Cockpit mit Abrechnungs- und Einwendungsfrist (§556 BGB), Kaution nach Auszug, Raten, Verjährung von Forderungen, Eichfristen und den Fristen der Mieterhöhung; ab dem zweiten Objekt im Reiter „Alle Objekte“ des Cockpits, das Dringendste zuerst, mit dem Stand jeder Abrechnung, Mietrückständen und Belegen im Eingang je Objekt
- 🏷️ **Energieausweis je Gebäude:** Werte und Ablauf festhalten, bei mehreren Gebäuden im Objekt je Gebäude einer; das Schreiben einer Mieterhöhung kann ihn nennen
- 📈 **Mieterhöhung:** bis zur Vergleichsmiete mit Kappungsgrenze (§558 BGB), auf Wunsch mit Zu- und Abschlägen für Merkmale der Wohnung, oder als Indexanpassung (§557b BGB) gerechnet, mit Schreiben zum Drucken (Betreff, Anrede und eigene Absätze auf Wunsch selbst formuliert) und Vergleichswohnungen aus dem eigenen Bestand, auf Wunsch mit der Ausstattung der Wohnung; nach Zustimmung bzw. bei der Indexmiete mit dem Versand landet die neue Miete in der Staffel. „Mieterhöhungen im Überblick“ zeigt für alle Mietverhältnisse den frühesten Termin, die Kappungsgrenze und den möglichen Betrag; mehrere Wohnungen mit denselben Vergleichswohnungen erhöhst du als Gruppe, druckst alle Schreiben auf einmal und siehst später in der Runde, wer zugestimmt hat
- 🏦 **Kontoauszug einlesen:** camt, MT940 oder CSV der Bank (bei CSV mit Zuordnung der Spalten), Mieteingänge per IBAN vorgeschlagen (fragt das Einlesen nach einem Eingang von unbekannter IBAN, auch über die Mieternummer im Verwendungszweck) und mit einer Bestätigung gebucht; auf einem Mischkonto bleibt Privates nur Tagessumme, und Kontoauszüge gehen nie an eine KI
- 🤝 **Aufrechnen und Raten:** ein Guthaben im Anschreiben gegen offene Grundmiete aufrechnen, gebucht mit dem Versand; eine Nachzahlung, einen Mietrückstand oder eine sonstige Forderung in Raten vereinbaren, mit Stand je Rate und Schreiben zum Ausdrucken, gestundete Raten zählen nicht als Rückstand
- 💶 **Mietkonto:** Soll/Ist je Monat, Rückstand erst ab dem Fälligkeitstag je Mietverhältnis (nach Gesetz oder Vertrag, mit den Feiertagen des Bundeslands am Objekt), pünktliche Mieten mit „Monate als bezahlt erfassen“ in einem Schritt, auch rückwirkend, und mit „Rückgängig …“ ebenso zurück; Ein- und Auszug im Lauf eines Monats nach Kalendertagen; Auszug und Zahlungserinnerung je Mieter als Brief; bei Rückstand fragt das Abschließen, ob gezahlte oder vereinbarte Vorauszahlungen gelten
- 📥 **Zahlungen aus einer Tabelle einlesen:** Mieten, Kautionen und Nachzahlungen aus einer CSV-Datei, mit Vorschau je Zeile und Rückfrage, wenn ein Mieter nicht eindeutig ist
- 📌 **Sonstige Forderungen im Mietkonto:** der Anteil an einer Kleinreparatur, ein Schaden, ein verlorener Schlüssel oder ein Rückstand aus einem anderen Programm (dort eingezogene Mieten zeigt Mietfuchs auf Wunsch nicht als offen), mit Zahlungen, Kontoabgleich und Verrechnung mit der Kaution, Schreiben an den Mieter und der Verjährung nach § 548 BGB im Blick
- 🖋️ **Briefe und eigene Texte:** freie Briefe an einen oder mehrere Mieter und an Dienstleister, mit deinem Briefkopf, Platzhaltern und eigenen Vorlagen, auf Wunsch in den Unterlagen abgelegt; auch Zahlungserinnerungen und das Schreiben zur Forderung formulierst du auf Wunsch selbst
- 🏪 **Gewerbe mit Umsatzsteuer:** Laden, Praxis oder Büro mit Option abrechnen, netto mit Umsatzsteuer, als Rechnung mit Nummer und über 250 € als E-Rechnung; ein getrennt vermieteter Stellplatz auf Wunsch mit Umsatzsteuer; wer nur Wohnungen vermietet, merkt davon nichts
- 🧾 **Steuer-Übersicht (Anlage V):** Einnahmen nach Zufluss (vereinnahmte Umsatzsteuer in eigener Zeile), Werbungskosten und Überschuss aufs Jahr; wohnst du selbst im Haus, ist jede Position in abziehbar und privat aufgeteilt
- 🏦 **Darlehen und Geldfluss** (freiwillig): Zinsen, Tilgung und Restschuld aus dem Jahresauszug, auch über mehrere Häuser; der Bericht „Rendite und Geldfluss“ zeigt, was nach Kosten und Raten vor Einkommensteuer übrig bleibt
- 📊 **Berichte auf einer Seite:** Kosten, offene Posten, Mieteinnahmen, Verbrauch, Zähler, Leerstand, Rendite und Geldfluss sowie Verläufe über die Jahre, für ein oder alle Objekte, mit Filter, Druck und CSV; eine Auswahl als Ansicht speichern

**Belege und Unterlagen**

- 📥 **Eingang für jede Datei:** den ganzen Stapel ablegen, Rechnungen, Zählerfotos und Dokumente gemischt; Verträge, Protokolle und Nachweise schlägt Mietfuchs für die Unterlagen vor, ganze Ordner samt Unterordnern lassen sich einlesen; mehrere Belege wählst du auf einmal aus und lässt sie nacheinander per KI auswerten, als „keine Rechnung“ markieren oder löschen
- 🧾 **E-Rechnungen ohne KI:** XRechnung, ZUGFeRD und Factur-X liest Mietfuchs direkt aus der Rechnung, eine XML-Datei zeigt er lesbar an
- 🗂️ **Ordner** je Objekt, Jahr (bei abweichendem Abrechnungszeitraum je Zeitraum) und Kostenart, mit Suche über alle Jahre und Belegabdeckung („85 % der Kosten belegt“); denselben Beleg erkennt Mietfuchs am Inhalt
- 📥 **Belege aus [Paperless-ngx](docs/paperless-ngx.md) holen:** Dokumente mit einem Schlagwort als Kopie in den Eingang, auf Knopfdruck oder regelmäßig, jeder Beleg nur einmal
- 📦 **Belegmappe für Mieter** als PDF (Belegeinsicht nach § 556 Abs. 4 BGB) und alle Belege für die Steuer als ZIP
- 🧷 **Eine Rechnung landet genau einmal in den Kosten:** jede Zeile neu anlegen, verknüpfen oder verwerfen, mit Vorschau vor dem Buchen
- 🗄️ **Unterlagen:** ein Baum je Objekt mit Haus, Wohnungen, Mietverhältnissen und Ausstattung, eigene Ordner, Dauerunterlagen wie Mietvertrag oder Kaufvertrag, Ansichten nach Jahr und Art; jedes Dokument und jeder Beleg bekommt eine fortlaufende Belegnummer, jeder Ordner und jede Ansicht geht als ZIP mit Inhaltsverzeichnis an den Steuerberater
- 🔌 **Andere Programme verbinden (Vorschau):** ein Programm oder ein KI-Programm auf deinem Rechner liest über einen Zugang, den du anlegst und jederzeit widerrufst ([Schnittstelle](docs/schnittstelle.md), [KI-Programm](docs/ki-programm.md))
- 🤖 **Optionale [KI-Belegauswertung](#ki-belegauswertung)** mit [Ollama](https://ollama.com) auf dem eigenen Rechner oder einem Dienst deiner Wahl

**Ausstattung und Wartung**

- 🔧 **Ausstattung je Haus und Wohnung:** Heizung, Rauchwarnmelder, Aufzug und mehr, mit Steckbrief je Wohnung
- ✅ **Prüfpflichten mit Fundstelle:** was wann fällig ist, als Liste oder Jahresplan zum Drucken; Empfehlungen sind als solche gekennzeichnet
- 📣 **Meldungen der Mieter:** Anliegen wie ein verstopfter Abfluss festhalten, offene im Blick, erledigt mit einer Arbeit oder „Heute erledigt“
- 🪛 **Arbeiten und Schäden:** erledigte Prüfungen und Reparaturen mit Dokumenten und verknüpften Kosten, Schäden mit Ursache und Versicherung, Kosten je Wohnung
- 📇 **Dienstleister:** Handwerker, Wartungsfirmen und Hausmeister für alle Objekte, mit Telefon, Notdienst und deiner Kundennummer; an Arbeit, Schaden und Meldung schlägt Mietfuchs sie vor; eine vorhandene Liste liest du als CSV-Datei ein
- 📅 **Termine im Kalender:** als Datei oder als Abo für dein Kalenderprogramm
- 🔢 **Umlage nach Anzahl der Geräte,** etwa für die Wartung der Rauchwarnmelder, zeitanteilig nach Ein- und Ausbau

**Hilfe und Betrieb**

- 🔎 **Suche über alle Objekte** mit Strg+K (am Mac ⌘K): Mieter, Wohnungen, Kosten, Zahlungen, Belege und Dokumente, auch ohne Umlaute und nach Beträgen; Enter öffnet den Treffer an seiner Stelle
- 💡 **Hinweise statt Rätselraten:** Mietfuchs sagt, was auffällt und was zu tun ist, mit aufklappbarer Begründung samt Rechtsgrundlage, wo es eine gibt; dazu ein Lexikon der Fachbegriffe
- 🧭 **Anleitungen je Vermietungsart:** vom Haus mit Einliegerwohnung über die vermietete Eigentumswohnung und den Laden mit Umsatzsteuer bis zum Mieterwechsel mit Leerstand, zur Kaution, zur Ratenzahlung, zum Kontoauszug, zu den Meldungen der Mieter, zum Darlehen und zu den Rauchwarnmeldern
- 🔒 **Läuft bei dir:** keine Cloud, kein Konto, kein Tracking; nach außen geht nur, was du selbst einschaltest ([Daten & Datenschutz](#daten--datenschutz))
- 🔑 **Passwort im Heimnetz:** Sobald andere Geräte Mietfuchs erreichen, fragt es nach einem Passwort; auf dem eigenen Rechner allein nicht
- 🪟 **Eigenes Programm für Windows und macOS** mit eigenem Fenster, auf Wunsch verschlüsselt verbunden mit einem Mietfuchs auf NAS oder Raspberry Pi (direkt oder über Caddy); unter Linux, auf dem Raspberry Pi und in Docker im Browser
- 🐳 **In Minuten startklar:** `npm run dev` oder `docker compose up`

Alles im Einzelnen, samt Umlageschlüsseln: **[Funktionsweise](docs/funktionsweise.md)**.

<a id="installation-unter-windows-und-macos"></a>

## Herunterladen

| Dein Rechner | Was du lädst |
| --- | --- |
| Windows 10 oder 11 (auch ARM, z. B. Snapdragon) | [Microsoft Store](#windows-aus-dem-microsoft-store-empfohlen) (empfohlen) |
| Windows 10 oder 11 ohne Store | [Installer](#windows-mit-dem-installer) `Mietfuchs-Setup-<Version>.exe` |
| Mac mit Apple-Chip (M1 und neuer) | [`Mietfuchs-<Version>-apple-silicon.dmg`](#macos) |
| Mac mit Intel-Prozessor | [`Mietfuchs-<Version>-intel.dmg`](#macos) |
| Linux, Raspberry Pi | [Programmdatei oder Paket](#linux-und-programmdatei-ohne-installation) |
| Server ohne Bildschirm | [Docker](#mit-docker) |

Installer, Abbilder für den Mac und Programmdateien liegen auf der
**[Release-Seite](https://github.com/speedone/mietfuchs/releases/latest)** unter *Assets*. Alle Wege
Schritt für Schritt: **[Installation](docs/installation.md)**.

### Windows: aus dem Microsoft Store (empfohlen)

Unter Windows 10 (1809) und 11 ist der [Microsoft Store](https://apps.microsoft.com/detail/9PMHZ0ZJPZDZ?referrer=appbadge&mode=direct)
der bequemste Weg, für Intel/AMD wie für ARM-Rechner. Microsoft prüft und signiert das Paket, der
Hinweis „Der Computer wurde durch Windows geschützt“ entfällt. Updates kommen von selbst, sobald
Mietfuchs beendet ist. Deine Daten liegen in `%USERPROFILE%\Mietfuchs` und bleiben auch beim
Deinstallieren erhalten. [Mehr dazu](docs/installation.md#windows-aus-dem-microsoft-store-empfohlen)

### Windows: mit dem Installer

Ohne Store lädst du `Mietfuchs-Setup-<Version>.exe` von der
[Release-Seite](https://github.com/speedone/mietfuchs/releases/latest), eine Datei für Intel/AMD und
ARM. Beim ersten Start warnt Windows (SmartScreen), weil die Datei nicht kostenpflichtig signiert
ist: „Der Computer wurde durch Windows geschützt“ → *Weitere Informationen* → *Trotzdem ausführen*.
Der Installer braucht keine Administratorrechte. Nimm nur eine der beiden Fassungen, Store oder
Installer, denn beide nutzen denselben Datenordner. [Mehr dazu](docs/installation.md#windows-mit-dem-installer)

### macOS

Das Programm braucht **macOS 13 (Ventura) oder neuer**: das Abbild für deinen Mac laden, öffnen und
**Mietfuchs** auf den Ordner **Programme** ziehen. Beim ersten Start blockiert macOS es, weil
Mietfuchs nicht kostenpflichtig bei Apple signiert ist: den Dialog mit *Fertig* schließen und unter
*Systemeinstellungen → Datenschutz & Sicherheit* bei der Meldung zu Mietfuchs auf *Dennoch öffnen*
klicken. Welchen Mac du hast, steht im Apple-Menü unter *Über diesen Mac*.
[Mehr dazu](docs/installation.md#macos), auch zu Updates und älteren Macs.

<a id="herunterladen--starten-ohne-installation"></a>

### Linux und Programmdatei ohne Installation

Unter Linux und auf dem Raspberry Pi nimmst du die einzelne Programmdatei
[`mietfuchs-linux.tar.gz`](https://github.com/speedone/mietfuchs/releases/latest/download/mietfuchs-linux.tar.gz)
(ARM: [`mietfuchs-linux-arm64.tar.gz`](https://github.com/speedone/mietfuchs/releases/latest/download/mietfuchs-linux-arm64.tar.gz)):
entpacken, starten, Mietfuchs öffnet sich im Browser, ohne Installation und ohne Node. Wer lieber
installiert, nimmt das Paket für Debian/Ubuntu, Fedora/openSUSE oder Arch, mit Eintrag im
Startmenü. Die Programmdatei gibt es auch für Windows und macOS weiter; dort ist das Programm oben
der empfohlene Weg.
[Alle Dateien, Pakete und die Freigabe beim ersten Start](docs/installation.md#bisherige-programmdatei-ohne-installation)

### Mit Docker

Ein Image für `linux/amd64` und `linux/arm64` liefert App und API auf Port 3001; die Daten liegen
im Volume `mietfuchs-data` und überleben Updates des Containers. Fertige Compose-Dateien (nur
Mietfuchs, mit HTTPS über Caddy, mit Ollama) liegen in [deploy/](deploy), erklärt unter
[Docker](docs/docker.md).

```bash
docker run -d -p 3001:3001 -v mietfuchs-data:/app/server/data --name mietfuchs ghcr.io/speedone/mietfuchs:latest
```

Ein neues Volume startet mit der Einrichtung eines Passworts; den Einrichtungscode nennt
`docker logs mietfuchs`. Mehr unter [Zuerst: Sicherheit](docs/docker.md#zuerst-sicherheit).
Am Windows-PC oder Mac arbeitest du auf Wunsch im Programmfenster mit dem Container, direkt mit
Port 3001 oder über Caddy: [Programmfenster koppeln](docs/docker.md#programmfenster-koppeln).

### Umzug von der bisherigen Programmdatei

Hast du Mietfuchs schon als einzelne Programmdatei (`mietfuchs-win.exe` oder `mietfuchs-macos-…`)
benutzt, übernimmt das neue Programm deine Daten beim ersten Start als Kopie: altes Mietfuchs
beenden, neues starten, **Daten übernehmen**. Einzelheiten und der Weg über ein Backup:
[Umzug von der bisherigen Programmdatei](docs/installation.md#umzug-von-der-bisherigen-programmdatei).

### Zugriff vom Handy oder einem zweiten Rechner

Das Programm ist zunächst nur auf diesem Rechner erreichbar. Für Handy, Tablet oder einen zweiten
Rechner im selben WLAN setzt du in den Einstellungen unter „Zugriff aus dem Heimnetz“ das Häkchen;
dann muss der PC laufen. Soll Mietfuchs jederzeit erreichbar sein, läuft es auf einem Gerät, das
immer an ist ([Docker](docs/docker.md) auf NAS oder Heimserver, Linux-Paket auf dem Raspberry Pi).
Sobald andere Geräte Mietfuchs erreichen, fragt es nach einem Passwort: Beim Einschalten legst du es
auf der Karte fest, Docker, Programmdatei und Linux-Paket starten mit einer Einrichtung (den Code
nennen Protokoll bzw. Konsolenfenster). Im Browser lässt sich über `http://` im Heimnetz trotzdem
mitlesen (ein gekoppeltes Programmfenster verbindet sich dagegen verschlüsselt): Erlaube den Zugriff
nur in einem Netz, dem du vertraust, und stelle Mietfuchs nie per Portfreigabe ins Internet.
Läuft Mietfuchs auf einem Gerät im Heimnetz, verbindest du das Programmfenster am PC oder Mac mit
einem Code aus dessen Einstellungen, verschlüsselt und ohne jedes Mal das Passwort, direkt oder über
Caddy: [Programmfenster mit Mietfuchs im Heimnetz verbinden](docs/installation.md#programmfenster-mit-mietfuchs-im-heimnetz-verbinden).
[Mehr dazu](docs/installation.md#zugriff-vom-handy-oder-einem-zweiten-rechner)

### Download prüfen (für Fortgeschrittene)

Ab Version 0.15.0 hat jedes Release eine Datei `SHA256SUMS.txt` und einen signierten
Herkunftsnachweis (Artifact Attestation). Wie du beides prüfst:
[Download prüfen](docs/installation.md#download-prüfen-für-fortgeschrittene).

## Erste Schritte

Nach dem ersten Start führt das Cockpit zum jeweils nächsten Schritt. Den ganzen Weg von der leeren
Installation bis zur versendeten Abrechnung beschreibt in der App die Anleitung
**„Die erste Abrechnung von Anfang bis Ende“** (Seite *Hilfe & Begriffe*, das leere Cockpit verlinkt
sie): Vermieter und Bankverbindung in den Einstellungen, Objekt, Wohnungen und Mietverhältnisse mit
Vorauszahlung, Zähler und Stände (vor den Kosten, wenn nach Verbrauch verteilt werden soll), Kosten,
Abrechnung prüfen, abschließen, drucken, Versanddatum, Backup. Was die einzelnen Seiten tun, steht
unter [Funktionsweise](docs/funktionsweise.md).

## KI-Belegauswertung

Optional. Mietfuchs kann hochgeladene Belege von einem KI-Modell lesen lassen, auf dem eigenen
Rechner mit [Ollama](https://ollama.com) (die Belege verlassen den Rechner nicht) oder über einen
Dienst im Internet, an den Mietfuchs erst schickt, wenn du das einmal bestätigt hast. Übernommen
wird nur, was du geprüft hast; ohne KI funktioniert Mietfuchs vollständig. Einrichten, Anbieter,
Datenschutz und Modellempfehlungen: [KI-Belegauswertung](docs/ki-belegauswertung.md).

## Schnittstelle (Vorschau)

Andere Programme, eigene Skripte oder eine KI können Mietverhältnisse, Abrechnungen, Kosten, Zählerstände, Mietkonten und
Fristen lesen, wenn du ihnen in den Einstellungen einen Zugang anlegst; Namen und Bankdaten gibst du einzeln frei. Mit einem eigenen
Recht schicken sie auch Zählerstände, etwa aus der Hausautomation, oder Belege vom Scanner. Rechte, Adressen und ein Beispiel:
[Schnittstelle](docs/schnittstelle.md). Ein KI-Programm auf deinem Rechner fragst du mit dem Installationspaket
`mietfuchs-ki.mcpb` nach deinen Abrechnungen, Kosten und offenen Posten: [KI-Programm verbinden](docs/ki-programm.md).

## Daten & Datenschutz

Mietfuchs läuft vollständig auf deinem Rechner: keine Cloud, kein Konto, kein Tracking; nach außen
geht nur, was du einschaltest: die Update-Prüfung, ein KI-Dienst für Belege, die Verbindung zu
Paperless-ngx, die Termine, die dein Kalenderprogramm über die Abo-Adresse abholt, und was ein anderes Programm über einen Zugang liest. Ein KI-Programm gibt es an das
Modell weiter, das du dort gewählt hast, auch die Namen deiner Mieter.
Alles liegt in einem Datenordner (Datenbank `mietfuchs.sqlite`, Belege, Unterlagen in `dokumente/`, Briefpapier), im Programm
für Windows in `%USERPROFILE%\Mietfuchs`, auf dem Mac in `~/Library/Application Support/Mietfuchs`;
die übrigen Orte und das Einspielen stehen unter [Daten & Backup](docs/daten-backup.md), die
Datenschutzerklärung in [docs/datenschutz.md](docs/datenschutz.md). **Backup = diesen Ordner
kopieren**, oder in den Einstellungen auf *Backup herunterladen (ZIP)* klicken.

## Kompatibilität ab 1.0

Ab Version 1.0 sagt Mietfuchs zu, dass du dich für die echte Betriebskostenabrechnung darauf verlassen kannst:
Jeder Bestand und jedes Backup aus 1.x lässt sich in jeder späteren 1.x öffnen und einspielen, ohne
Handarbeit. Eine abgeschlossene Abrechnung bleibt, wie sie zugestellt wurde. Datenordner,
Umgebungsvariablen, Docker-Image und die Exportformate (JSON, CSV) ändern sich in 1.x nicht ohne
Vorwarnung. Was diese Zusagen bricht, kommt nur mit einer neuen Hauptversion (2.0). Bis dahin öffnet
jede Version die Bestände älterer Versionen ebenfalls; verbindlich ist die Zusage ab 1.0. Der Wortlaut
und was bis 1.0 gilt: [MIGRATION.md](MIGRATION.md#kompatibilität-bis-und-ab-10). Welche Exporte gemeint
sind und wie sie aussehen, steht unter
[Daten & Backup](docs/daten-backup.md#exporte-und-ihre-form) (im JSON-Export behalten vorhandene Felder
Namen, Art und Bedeutung; neue Felder können dazukommen), welche Umgebungsvariablen unter
[Installation](docs/installation.md#umgebungsvariablen).

Gepflegt wird nur die jeweils neueste veröffentlichte Version: Fehler- und Sicherheitskorrekturen
kommen als neues Release, ältere Versionen und Vorabversionen (`-rc`) werden nicht nachgebessert
(siehe [SECURITY.md](SECURITY.md#unterstützte-fassung)). Die Zusage sorgt dafür, dass das Update
dorthin deine Daten mitnimmt.

## Fragen und Fehler

- **Fragen zur Bedienung** stellst du in den
  [Diskussionen](https://github.com/speedone/mietfuchs/discussions/categories/q-a).
- **Fehler** meldest du mit dem [Formular](https://github.com/speedone/mietfuchs/issues/new/choose):
  Version, Betriebsart, was du getan hast, was du erwartet hast und was geschah.
- **Sicherheitslücken** bitte nicht öffentlich, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

Beides ist öffentlich: **keine echten Mieterdaten, Namen oder Belege** posten, sondern Beispielwerte.

## Mitmachen

Fehlerkorrekturen, Tests, fachliche Verbesserungen und neue Funktionen sind willkommen, gern direkt
als Pull Request. Ablauf und Maßstab stehen in [CONTRIBUTING.md](CONTRIBUTING.md), wie du Mietfuchs
aus dem Quellcode startest in [Entwickeln](docs/entwickeln.md). Fragen, Fehler und Sicherheitslücken:
siehe [Fragen und Fehler](#fragen-und-fehler).

## Lizenz & Haftung

Copyright © 2026 speedone. Mietfuchs steht unter der
[GNU Affero General Public License, Version 3](LICENSE) (AGPL-3.0). Du darfst es kostenlos
nutzen, ändern und weitergeben. Wer eine veränderte Fassung weitergibt oder sie anderen als
Online-Dienst anbietet, muss ihren vollständigen Quellcode unter derselben Lizenz offenlegen.
Für dich als Vermieter, der Mietfuchs auf dem eigenen Rechner benutzt, ergibt sich daraus keine
Pflicht.

Bis Version 0.11.3 stand Mietfuchs unter der MIT-Lizenz, und für diese Versionen gilt sie
weiter. Code, der bis dahin unter der MIT-Lizenz beigetragen wurde, steht zusätzlich weiter
unter ihr; ihr Text liegt in [LICENSE-MIT](LICENSE-MIT).

Das Tool unterstützt bei der Erstellung der Abrechnung, ist aber
**keine Rechts- oder Steuerberatung**; die fachliche und rechtliche Prüfung der Ergebnisse
bleibt beim Vermieter. Nutzung auf eigene Verantwortung.
