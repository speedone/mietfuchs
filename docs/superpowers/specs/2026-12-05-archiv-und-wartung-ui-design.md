# Unterlagen, Archivieren und Ausstattung & Wartung: Aufbau der Oberfläche

Stand 05.12.2026. Ergänzt den Entwurf [2026-12-04-wartung-design.md](2026-12-04-wartung-design.md) (Abschnitte 6, 8, 10,
11) und ersetzt dort, was die Seiten „Dokumente“ und „Ausstattung & Wartung“ betrifft. Rechnen, Datenmodell der Pflichten
und Rechtsregister bleiben, wie sie sind. Bezug: #801, #802, #192, #765 (Punkt 5), #220, #292.

## 1. Warum

Eine Praxisprüfung im Browser hat die Dokumentenablage mit 2-3 und „Ausstattung & Wartung“ mit 3-4 bewertet: inhaltlich
und rechtlich stark, im Alltag mühsam. Der Maßstab ist nicht eine andere Software, sondern **Explorer-Ordner plus
Excel-Liste**: Die meisten privaten Vermieter legen heute ihre Mietverträge „irgendwo in der Cloud“ ab und sonst wenig.
Mietfuchs muss so organisiert sein, dass man es **lieber** nutzt als das.

Daraus folgen drei Leitsätze:

1. **Mietfuchs ordnet, nicht der Vermieter.** Ordner je Objekt, Wohnung und Mietverhältnis entstehen aus den Stammdaten;
   was Mietfuchs erzeugt, landet von selbst richtig.
2. **Ein Weg hinein, ein Ort zum Finden, jeder Ordner hinaus.** Ein Eingang für jede Datei, ein Unterlagen für alles Papier,
   ein ZIP auf jeder Ebene.
3. **Kurz statt vollständig sichtbar.** Bei 6 Wohnungen darf die Wartung nicht 32 Zeilen und eine rote Wand zeigen.

Marktrecherche (intern, keine Namen im Repo): Ordner je Objekt, Wohnung und Mietverhältnis, die sich selbst anlegen, sind
bei vergleichbarer Software Standard; wo sie fehlen, ist das die meistgenannte Kritik an der Ablage. Gelobt wird, dass
erstellte Abrechnungen von selbst in der Ablage landen.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Ablegen in einem Zug, auch 20 Dateien oder ein ganzer Ordner (etwa aus einer Cloud).
- Wiederfinden in Sekunden: Baum, Suche, Belegnummer.
- „Alles zu Schulz / zu EG links / zum Haus / zur Steuer 2025“ als ZIP mit Namen, die ein Steuerberater ohne Öffnen
  versteht.
- Wartung: auf einen Blick, was jetzt ansteht; eine Sammelwartung mit einem Klick; Jahresplan zum Planen und Drucken.

**Nicht-Ziele**
- Keine Synchronisation mit einer Cloud oder einem Ordner auf dem Rechner (nur Einlesen und ZIP hinaus).
- Kein Volltext der Dateiinhalte in der Suche (nur Titel, Art, Bezug, Originalname, Belegnummer). Eine spätere Stufe kann
  den gelesenen Text der KI-Auswertung einbeziehen.
- Keine Selbstauskunft der Mieter (Entwurf 2026-12-04, Abschnitt 2).

**Anti-Ziele** (wäre gescheitert, auch wenn es technisch läuft)
- Der Vermieter muss beim Ablegen über Ordner nachdenken.
- Ein Dokument liegt an zwei Stellen und man weiß nicht, welche gilt.
- Ein Umbau der Ablage ändert eine Zahl in Abrechnung oder Steuer (Golden-Tests bleiben centgenau).
- Die Seite ist bei einem Haus mit 2 Wohnungen voller als heute („Wer ein Haus vermietet, merkt von der Breite nichts“).

## 3. Ansätze (gewählt: jeweils der erste)

**Belege und Dokumente**
1. *Gewählt:* **Ein Eingang, ein Unterlagen, „Kosten“ bleibt die Seite für Zahlen.** Jede Datei geht durch denselben Eingang;
   eine Rechnung wird wie heute ausgewertet und zur Kostenposition, alles andere wird mit Vorschlag abgelegt. Das Unterlagen
   zeigt beides. Die Rechenwege bleiben unberührt.
2. Getrennt lassen (heute): „wohin mit dieser Datei?“ bleibt, „alles zum Haus 2025“ gibt es nicht an einer Stelle.
3. Alles auf einer Seite (Kosten, Belege, Dokumente): vermischt Zahlen pflegen und Papier finden; Kosten ohne Beleg
   (Grundsteuer, Hausgeld) passen schlecht; Risiko für die Abrechnung.

**Ordnung der Dokumente**
1. *Gewählt:* **Ein Baum** aus Ordnern, die Mietfuchs aus den Stammdaten anlegt, mit **eigenen Ordnern an jeder Stelle**.
   Ein Dokument liegt an genau einer Stelle.
2. Eigene Ordner getrennt neben dem Baum, ein Dokument in mehreren Ordnern (wie Etiketten): mächtiger, aber für die
   meisten verwirrend; vom Nutzer verworfen („muss man nicht beliebig eigene Ordner in dieser Struktur erstellen können?“).
3. Nur Suche und Filter ohne Baum: weniger Überblick, Explorer-Gewohnheit geht verloren.

**Wartung**
1. *Gewählt:* **Aufgabenliste mit Umschalter Jahresplan**, Steckbrief je Wohnung beim Klick auf die Wohnung.
2. Nur Jahresplan: für „was muss ich jetzt tun?“ ein Umweg, am Handy schwer lesbar.
3. Nur Steckbriefe je Wohnung: hausweite Pflichten passen schlecht, Rauchwarnmelder wieder sechsmal.

## 4. Navigation

```
LAUFEND ERFASSEN            ABRECHNEN               EINRICHTEN & NACHSCHLAGEN
📥 Eingang                  🔥 Heizkosten           🏠 Stammdaten
🔢 Zähler & Stände          📄 Abrechnung           🗂️ Unterlagen
🧾 Kosten                   📊 Kostenvergleich      🔧 Ausstattung & Wartung
💶 Mietkonto                🧮 Steuer (Anlage V)    ⚙️ Einstellungen …
🏦 Kontoauszug
```

- „Belege“ heißt **„Eingang“** und ist nur noch Ablage und Arbeitsliste (heute BelegeEingang.tsx).
- „Dokumente“ heißt **„Unterlagen“** (nicht „Archiv“, damit es nicht mit „Archivieren“ eines Objekts verwechselt wird, Abschnitt 15). Die heutige Ansicht „Ordner“ der Seite Belege (Register je Kostenart, Abdeckung,
  Mappen für Mieter) wird Teil des Archivs (Abschnitt 5.5).
- Alte Sprungziele (`belege`, `dokumente`, Ansicht „Ordner“) leiten weiter; Lexikon, Anleitungen und Hinweise ziehen mit.

## 5. Unterlagen

### 5.1 Der Baum

```
▾ 🏠 Musterstr. 5                      Objekt
   ▾ Haus allgemein                     alles ohne Wohnung: Grundsteuer, Versicherung, Kaufvertrag, Energieausweis,
                                        Hausgeld/WEG, Rechnungen ohne Wohnungsbezug
      ▸ Geräte & Prüfungen              Heizung, Aufzug, Rauchwarnmelder im Treppenhaus
      ▸ Schäden                         z. B. Dach
      ▸ 📁 Dachsanierung 2027           eigener Ordner
   ▾ EG links                           Wohnung
      ▾ Schulz (seit 2021)              Mietverhältnis
         ▸ 📁 Streit Nebenkosten 2025   eigener Ordner
      ▸ Meier (2017-2021)
      ▸ Geräte & Prüfungen
      ▸ Schäden
   ▸ Stellplatz 3
▸ 📁 Finanzierung Sparkasse             eigener Ordner über alle Objekte
Sichten: 📅 nach Jahr · 🧾 nach Art · 💶 nach Kostenart
```

- **Mietfuchs-Ordner** (grau): Objekt, Haus allgemein, Wohnung, Mietverhältnis, Geräte & Prüfungen, Schäden, je Gerät und
  je Schaden ein Unterordner (sobald dort etwas liegt). Nicht umbenennbar, nicht löschbar, verschwinden nie von selbst
  (auch nicht nach Auszug). Leere Mietfuchs-Ordner unterhalb der Wohnung werden ausgeblendet, bis etwas darin liegt;
  Ablegen dorthin geht über das Ziel des Ablagefensters bzw. Ziehen auf die Wohnung.
- **Eigene Ordner** (farbig): an jeder Stelle, beliebig tief; umbenennen, verschieben, Unterordner, löschen (Inhalt
  wandert eine Ebene hoch, Rückfrage nennt die Zahl).
- **Ein Dokument liegt an genau einer Stelle.**
- **Die Zuordnung ergibt sich aus dem Platz**: Was irgendwo unter „Schulz“ liegt, gehört zu Schulz (Akte, Steuer-ZIP,
  Export, Löschfrage beim Mietverhältnis). Ein eigener Ordner ganz oben gehört zu keinem Objekt.
- **Verschieben** per Ziehen oder „Verschieben nach …“ (Tastatur, Handy). Ändert sich dabei Objekt, Wohnung oder
  Mietverhältnis, fragt Mietfuchs nach („gehört dann zu Meier statt Schulz“). Ein Dokument an Gerät, Schaden oder Arbeit
  bleibt daran gebunden; es lässt sich nur innerhalb dieses Ordners in eigene Unterordner schieben (sonst ginge die
  Verknüpfung verloren).
- **Vermietete Eigentumswohnung** (Objekt mit genau einer Einheit und Gemeinschaft): Objekt und Wohnung werden als eine
  Ebene gezeigt; Unterlagen der Gemeinschaft liegen unter „Gemeinschaftseigentum“ statt „Haus allgemein“.
- **Mehrere Objekte**: je Objekt ein Zweig; die Auswahl des Objekts oben in der App klappt diesen Zweig auf, die anderen
  bleiben sichtbar.
- **Wohnung löschen**: Die Löschfrage nennt die Dokumente darunter und bietet „nach Haus allgemein verschieben“ an
  (Voreinstellung) oder „mitlöschen“, wenn keine Aufbewahrung entgegensteht.

### 5.1a Auszug, gelöschte Mietverhältnisse und Wohnungen

- **Auszug löscht nichts.** Das Mietverhältnis bekommt ein Ende, sein Ordner bleibt unter der Wohnung; aktueller Mieter
  oben, frühere nach Zeit; ab drei früheren eingeklappt unter „Frühere Mieter (n)“. Der Mieterwechsel sagt: „Die
  Unterlagen von … bleiben in ihrem Ordner.“ Abschluss-, Kautionsabrechnung und Übergabeprotokoll gehören zum alten
  Mietverhältnis.
- **Mietverhältnis löschen** (meist ein Fehler beim Anlegen): Die Rückfrage nennt die Dokumente. Voreinstellung: Sie
  bleiben zusammen als eigener Ordner „Mietverhältnis ab TT.MM.JJJJ (gelöscht)“ unter der Wohnung. Alternative
  „mitlöschen“ nur für Dokumente ohne Sperre und ohne laufende Aufbewahrung; die übrigen bleiben, die Rückfrage sagt das.
- **Wohnung löschen**: ebenso eine Ebene höher, eigener Ordner „<Wohnung> (gelöscht)“ unter Haus allgemein, darin die
  Ordner ihrer Mietverhältnisse. Ersetzt die Regel „Haus allgemein oder mitlöschen“ oben.
- **Objekt löschen**: mit Dokumenten weiter nicht möglich; die Rückfrage bietet zuerst „Archivieren“ (Abschnitt 15), dann
  „Alles als ZIP herunterladen“ und erst danach „mitlöschen“ mit denselben Ausnahmen.
- **Daten früherer Mieter**: eine ruhige Sicht „Kann weg“ (ohne automatisches Löschen) für Ordner beendeter
  Mietverhältnisse, deren Fristen abgelaufen sind. Regel und Fundstellen: [Rechtsgrundlagen](2026-12-05-archivieren-rechtsgrundlagen.md)
  Abschnitt 5 (spätestes von: Rückgabe + 6 Monate § 548 BGB; Jahresende nach Zugang der letzten Abrechnung, nach der
  Kautionsabrechnung und nach dem letzten offenen Posten + 3 Jahre §§ 195, 199 BGB; Steuerjahr + 7 §§ 169, 170 AO;
  Sperre § 14b UStG). Nie angeboten: Ordner mit Sperre, offenem Posten oder ohne zugegangene Abrechnung. Die Zahlen
  stehen im Register (Abschnitt 6 dort); was dort „nicht belegt“ ist, wird nicht gebaut.

### 5.2 Rechnungen im Unterlagen

- Belege (Tabelle `uploads`) und Dokumente (Tabelle `documents`) bleiben **getrennte Tabellen**; das Unterlagen ist eine
  gemeinsame Sicht. „Ein Dokument ist nie ein Beleg“ (Kommentar in shared/types.ts) gilt weiter.
- Ein Beleg erscheint im Unterlagen dort, wo seine Kostenposition hingehört: unter „Haus allgemein“, außer die Position
  betrifft nur eine Wohnung („Betrifft“ bzw. Einzelbetrag) oder ist mit einer Arbeit verknüpft (dann im Ordner von
  Gerät/Schaden). Ein Beleg ohne Position liegt im Eingang, nicht im Unterlagen.
- Die Zeile zeigt „Rechnung → Kosten“ mit Sprung zur Position. Ein Beleg kann in einen eigenen Ordner gezogen werden
  (gleiche Platzregel); seine Kostenposition ändert sich dadurch nie.
- Zählerfotos bleiben im Eingang bzw. bei den Zählerständen, nicht im Unterlagen.

### 5.3 Rechte Seite: Inhalt

- Pfadzeile („Musterstr. 5 › EG links › Schulz › Streit Nebenkosten 2025“).
- Ablagefläche „Hierher ziehen“: legt in genau diesem Ordner ab.
- Liste: Belegnummer, Datum, Art, Titel, Betrag (nur Rechnungen), Hinweis „von Mietfuchs“, Schloss bei Sperre,
  „Aufbewahren bis“. Sortierbar nach Datum (Voreinstellung absteigend), Titel, Art.
- Knöpfe: „Als ZIP“ (immer), „+ Unterordner“, „+ Notiz“, „Dateien ablegen“.
- Am Handy (390 px): Baum als aufklappbare Liste oben bzw. eigene Ebene mit Zurück, Inhalt `stacked`.

### 5.4 Suche und Sichten

- Suchfeld über dem Baum: Titel, Art, Bezug (Wohnung, Mietername), Originalname, Belegnummer, Betrag („412,30“). Treffer
  ersetzen die rechte Seite; jede Zeile nennt ihren Platz und springt dorthin.
- **Sichten** sind keine Ordner, sondern Filter quer über alle Objekte: „nach Jahr“ (Abschnitt 6), „nach Art“, „nach
  Kostenart“. Jede Sicht hat „Als ZIP“.
- Zustand (aufgeklappte Zweige, gewählter Ordner, Suchbegriff, Sicht) überlebt das Neuladen, nach dem Muster der anderen
  Seiten.

### 5.5 Was aus dem heutigen Belegordner wird

- Register je Kostenart mit Summe und Belegabdeckung → Sicht „nach Kostenart“ im Unterlagen.
- „Beleg nachreichen“ an Positionen ohne Beleg → bleibt an der Kostenposition und im Eingang.
- Mappe für Mieter (Belegeinsicht) → Knopf im Ordner des Mietverhältnisses („Mappe zur Abrechnung 2025“), Verhalten wie
  heute.

## 6. Dauer- und Jahresunterlagen

- Jedes Dokument hat sein Datum. Zusätzlich **„gilt dauerhaft“** mit optionalem Ende (`validUntil`).
- Vorbelegung nach Art (umstellbar): Mietvertrag, Nachtrag, Stellplatzvertrag, Kaufvertrag, Grundbuch, Teilungserklärung,
  Darlehensvertrag, Versicherung, Energieausweis gelten dauerhaft. Dafür kommen neue Arten hinzu: `kaufvertrag`,
  `grundbuch`, `teilungserklaerung`, `darlehen`, `energieausweis`, `bescheid`.
- Beim Mietvertrag endet die Gültigkeit mit dem Ende des Mietverhältnisses (aus Mietfuchs, nicht gespeichert).
- Sicht „nach Jahr“: Jahresunterlagen des Jahres und darüber „Dauerunterlagen, die 2025 gelten“.
- Steuer-ZIP: Ordner `00 Dauerunterlagen/` mit allem, was im Jahr galt; im Inhaltsverzeichnis markiert. Ersetzt die
  heutige Sonderregel `CONTRACT_KINDS` im Steuer-ZIP (Verträge in jedem Jahr des Mietverhältnisses) und verallgemeinert
  sie.
- Rechnungen ordnet die Jahressicht nach Rechnungsdatum; sobald #220 (Zahlungsdatum) da ist, nach Zahlungsdatum, wo
  eines eingetragen ist. Für die Steuer zählt der Abfluss (§ 11 Abs. 2 EStG); bis #220 bleibt das wie heute.

## 7. Belegnummer und Namen im Export

### 7.1 Belegnummer

- Jedes Dokument und jeder Beleg bekommt beim Ablegen eine **fortlaufende Nummer je Installation**, vierstellig mit
  führenden Nullen (`0142`, ab 10000 fünfstellig). Ein gemeinsamer Zähler für Belege und Dokumente.
- Die Nummer ändert sich nie: nicht beim Umbenennen, Verschieben, Export, Backup, Wiederherstellen. Eine gelöschte
  Nummer wird nicht neu vergeben.
- Bestand ohne Nummer: Die Migration vergibt Nummern nach Datum des Anlegens (`createdAt`, dann Kennung).
- Sichtbar in Unterlagen, Inhaltsverzeichnis, an der Kostenposition („Beleg 0142“); die Suche findet sie.
- Umzug einer Wohnung in ein anderes Objekt, Übernahme eines Bestands (Umstieg) und Einspielen eines Backups behalten die
  Nummern; beim Zusammenführen zweier Bestände gibt es keinen Weg in Mietfuchs, daher keine Kollision.

### 7.2 Namen im ZIP

```
JJJJ-MM-TT Art - Bezug - Titel[ - Betrag] [Nummer].endung
2025-01-14 Rechnung - Haus - Stadtwerke Wasser 2025 - 412,30 € [0142].pdf
2021-03-01 Mietvertrag - EG links Schulz [0007].pdf
2025-06-10 Foto - EG links - Wasserfleck Bad [0311].jpg
```

- Datum des Dokuments (Rechnungsdatum, Vertragsdatum, Tag der Arbeit), nicht der Ablage.
- Bezug: „Haus“ bzw. „Gemeinschaft“, Wohnung, bei Mietverhältnis Wohnung und Nachname.
  Mieternamen stehen nur im ZIP und im Inhaltsverzeichnis, nie in `subjectLabel` (bestehende Regel).
- Betrag nur bei Rechnungen (Summe der Position bzw. gebuchten Zeilen dieses Belegs).
- Windows-sichere Zeichen; Kürzen des Titels, sodass der ganze Pfad unter 200 Zeichen bleibt; die Nummer macht jeden
  Namen eindeutig.
- Im ZIP stehen die Ordner des Baums als echte Ordner, eigene Ordner eingeschlossen; Steuer-ZIP und Sichten gliedern
  stattdessen nach Art (Rechnungen, Bescheide, Verträge, Abrechnungen, Fotos und Nachweise, `00 Dauerunterlagen`).
- **Inhaltsverzeichnis** als PDF und CSV (`00 Inhaltsverzeichnis.*`): Nummer, Datum, Art, Bezug, Titel, Betrag, Kostenart,
  umlagefähig ja/nein, Dauerunterlage ja/nein, Originalname, Platz im Baum.
- Die Datei selbst bleibt unverändert; in der App heißt sie weiter nach Titel.

## 8. Eingang

- Eine Ablagefläche für alles (auch Mehrfachauswahl, Ziehen eines ganzen Ordners).
- Je Datei ein Vorschlag: **Rechnung** (wird ausgewertet wie heute, mit KI oder ohne) oder **Dokument** mit Art, Platz und
  Datum. Erkennung über Dateiname, Dateityp und, wenn eingeschaltet, die KI-Auswertung. Ein Umschalter „Ist eine
  Rechnung / Ist keine Rechnung“ je Zeile.
- Platz-Vorschlag aus Dateiname und Ordnerpfad (Mietername, Wohnung), sonst das gewählte Objekt unter „Haus allgemein“.
- „Passt“ bestätigt eine Zeile, „Alle bestätigen“ alle grünen. Nichts wird **eingeordnet**, bevor es bestätigt ist
  (gespeichert ist es sofort, siehe 14.5); Fehler je Datei, ohne die anderen zu verlieren.
- **Ordner einlesen** (Bestand aus einer Cloud): Die Unterordner des gewählten Ordners werden als Hinweis für den Platz
  genutzt; die Ordnerstruktur wird nicht als eigene Ordner nachgebaut, außer der Nutzer wählt „Ordner übernehmen“.
- Ablegen direkt an Mietverhältnis, Gerät, Schaden, Arbeit bleibt (DocumentDrawer, Praxisrunde B); dort ist der Platz
  vorgegeben.
- Was Mietfuchs erzeugt (Abrechnung je Mieter, Schreiben, Mieterhöhung, Kautionsabrechnung), legt es beim Erzeugen bzw.
  Versand als Dokument „von Mietfuchs“ im Mietverhältnis ab (eine Fassung je Erzeugen; ein Nachdruck ersetzt nicht).

## 9. Ausstattung & Wartung

### 9.1 Reiter

**Anstehend** · **Geräte** · **Erledigt & Schäden**. „Kosten je Wohnung“ zieht in den **Kostenvergleich** (eigener
Abschnitt dort, Grafik bleibt).

### 9.2 Anstehend: Liste

```
[ Liste | Jahresplan ]
🔥 Abgasmessung Gastherme · Haus · Schornsteinfeger      fällig seit 12.11.   [Erledigt eintragen]
🚨 Rauchwarnmelder prüfen · 6 Wohnungen, 16 Melder       bis 01.03.2027       [Erledigt eintragen]
   ▸ EG links (3) · EG rechts (3) · 1. OG links (2) · …
💧 Legionellen · Großanlage? Bitte einmal beantworten    Angabe fehlt         [Klären]
🧯 Feuerlöscher · Letzte Prüfung unbekannt               Datum fehlt          [Datum eintragen]
Später (8) ▸ · Sache der Gemeinschaft (2) ▸ · Sache der Mieter (1) ▸
```

- Eine Zeile je Pflicht und Art je Objekt; Geräte und Wohnungen aufklappbar.
- Oben nur „jetzt oder in den nächsten 90 Tagen“ und offene Angaben; „Später“, „Sache der Gemeinschaft“, „Sache der
  Mieter“, „zur Information“ eingeklappt darunter.
- „Erledigt eintragen“ öffnet die Arbeit vorbelegt (Art, Pflicht, alle Geräte der Zeile, heute) und erledigt die Pflicht
  für jedes gewählte Gerät (Sammelerledigung aus Praxisrunde A).
- Stufen: rot (überfällig), gelb (≤ 90 Tage), grau (Angabe/Datum fehlt), nie rot wegen eines unbekannten Datums.

### 9.3 Anstehend: Jahresplan

```
                 Jan Feb Mär Apr Mai Jun Jul Aug Sep Okt Nov Dez     2027 ‹ ›
Rauchwarnmelder   ·   ·   ●   ·   ·   ·   ·   ·   ·   ·   ·   ·
Heizungswartung   ·   ·   ·   ·   ·   ·   ·   ·   ●   ·   ·   ·
Abgasmessung      ·   ·   ·   ·   ·   ·   ·   ·   ·   ·   ●   ·
```

- Dieselben Zeilen wie die Liste, Monate als Spalten, Jahr umschaltbar. Punkt = fällig (Farbe wie Liste), grün =
  erledigt (Klick öffnet die Arbeit), sonst Klick = „Erledigt eintragen“.
- Gewählte Ansicht bleibt gespeichert; Voreinstellung Liste.
- Handy: Quartale untereinander. Druck: eine A4-Seite quer.

### 9.4 Geräte

- Liste der Geräte nach Ort (Haus allgemein bzw. Gemeinschaftseigentum, dann Wohnungen), wie heute, mit „Rauchwarnmelder
  für alle Wohnungen“ und der Frage nach der letzten Prüfung (Praxisrunde A).
- Klick auf eine Wohnung öffnet ihren **Steckbrief**: Ausstattung, als Nächstes, zuletzt (Arbeiten, Schäden, Kosten),
  Unterlagen (Sprung in den Ordner in den Unterlagen der Wohnung).

### 9.5 Erledigt & Schäden

Arbeiten und Schäden in einer Liste nach Datum, Filter „nur Schäden“, „nur offen“; Inhalt wie die heutigen Reiter
„Arbeiten“ und „Schäden“.

## 10. Baustein für den Baum

- **React Aria** (Adobe, Apache 2.0, ohne Lizenzschlüssel): `Tree` mit Tastatur, Barrierefreiheit und Ziehen und Ablegen
  (auch Dateien von außen). Begründung: Ziehen per Maus und Tastatur ist der Teil, der selbst gebaut am ehesten
  scheitert; die axe-Prüfung im Browserlauf bleibt grün. Nur die nötigen Pakete (`react-aria-components`), Stil über die
  vorhandenen Tokens.
- Verworfen: schlanker Baum ohne Barrierefreiheit; Eigenbau nach dem W3C-Muster `treeview` (bleibt Rückfallweg, falls
  React Aria nicht zu React 19/Vite 8 passt oder die Größe des Bundles um mehr als 80 kB gzip wächst; dann Eigenbau ohne
  Ziehen von Dokumenten, nur „Verschieben nach …“ und Ablegen von Dateien).

## 11. Datenmodell (Umfang, Einzelheiten beim Bauen)

- `document_folders`: `id`, `parentFolderId` (NULL = direkt unter dem Mietfuchs-Ordner), Anker
  (`propertyId`/`unitId`/`tenancyId`/`equipmentId`/`damageId`, höchstens einer gesetzt außer `propertyId`, alle NULL =
  ganz oben), `name`, `createdAt`.
- `documents.folderId`, `uploads.folderId` (NULL = direkt im Mietfuchs-Ordner).
- `documents.serial`, `uploads.serial` (eindeutig über beide), Zähler in `settings`.
- `documents.validUntil`, `documents.permanent`.
- Neue Arten in `DOCUMENT_KINDS` (Abschnitt 6).
- Wie jede Migration: Rücksprung, Backup, Verlauf, Löschwege, `crossPropertyViolations`, Umzug einer Wohnung
  (Ordner wandern mit, ein eigener Ordner unter der Wohnung zieht mit um).

## 12. Reihenfolge

1. Datenmodell (Ordner, Nummer, Dauer) mit Migration und Export (ZIP-Namen, Inhaltsverzeichnis, Dauerunterlagen im
   Steuer-ZIP).
2. Seite Unterlagen mit Baum, Inhalt, Suche, Sichten; „Dokumente“ → „Unterlagen“.
3. Eingang für alles; „Belege“ → „Eingang“, Belegordner aufgelöst (5.5); Ablage dessen, was Mietfuchs erzeugt.
4. Wartung: drei Reiter, Liste mit Gruppen, Jahresplan, Steckbrief; „Kosten je Wohnung“ in den Kostenvergleich.

Praxisrunde A und B (laufend) liefern die Logik darunter (Sammelerledigung, Mehrfachablage, Datum aus dem Kontext,
Rechnung aus der Arbeit). Danach Praxisprüfung mit denselben Fällen wie am 05.12. und dem Maßstab „lieber als Explorer
plus Excel“.

## 13. Dem Bauenden überlassen

- Genaue Gestaltung von Zeilen, Abständen, Symbolen (Tokens und Muster aus client/CLAUDE.md).
- Ob die Suche in den Unterlagen im Client oder über eine Route filtert (Leistungsziel #651: Seite unter 0,5 s bei 2.000 Dokumenten).
- Form der Rückfragen (bestehendes `useConfirm`).
- Texte in Lexikon und Anleitungen (Anleitung „Unterlagen ablegen und an den Steuerberater geben“ neu).

## 14. Entscheidungen nach der Gegenlesung (05.12., eigene Entscheidungen, nicht mit dem Nutzer abgestimmt)

1. **Grundlage.** Gebaut wird gestapelt auf `main` nach #841 (Schäden), fix/praxis-fehler und den Praxisrunden A
   (Sammelerledigung, Frage nach der letzten Prüfung, Gruppen) und B (Mehrfachablage, Datum aus dem Kontext, Dokumente
   an Arbeit und Schaden, Rechnung aus der Arbeit). Diese werden vorher gemergt; dieser Entwurf baut nichts davon neu.
   Die Migrationsnummern folgen auf die letzte dieser Zweige.
2. **Was Mietfuchs erzeugt** (Abrechnung, Schreiben, Mieterhöhung, Kautionsabrechnung) wird **nicht als PDF erzeugt**:
   Es gibt keinen Renderweg auf dem Server, und ein neuer wäre die größte Einzelarbeit. Stattdessen erscheint im Ordner
   des Mietverhältnisses ein **Eintrag „von Mietfuchs“** ohne Datei, der aus dem vorhandenen Schnappschuss bzw. den
   gespeicherten Daten neu zeichnet („Öffnen“ = Druckansicht). Auslöser ist der ausdrückliche Schritt, den es heute schon
   gibt (Abrechnung abschließen bzw. Schreiben als versendet vermerken), nicht Vorschau oder Druck; also eine Fassung je
   Abschluss. Wer eine Datei will, legt das gedruckte PDF über „PDF dazulegen“ an denselben Eintrag. Im ZIP steht der
   Eintrag im Inhaltsverzeichnis; als Datei nur, wenn ein PDF dazugelegt ist.
3. **KI nur für Rechnungen.** Der Eingang unterscheidet zuerst örtlich (Dateiname, Dateityp, Ordnerpfad, Art „Foto“ bei
   Bildern). Nur was danach Rechnung oder unklar ist, geht unter der bestehenden Bestätigung an die KI. Was der Nutzer
   als „Ist keine Rechnung“ markiert, geht nie hinaus. Verträge, Protokolle und Fotos werden nie an einen externen Dienst
   geschickt; docs/datenschutz.md sagt das ausdrücklich.
4. **Steuer-ZIP.** `inTaxZip` bleibt der Filter, ob ein Dokument überhaupt ins Steuer-ZIP kommt; „gilt dauerhaft“
   entscheidet nur, in welchen Jahren und dass es unter `00 Dauerunterlagen/` steht. Die Kündigung gilt bis zum Ende des
   Mietverhältnisses (wie der Mietvertrag), damit nichts aus dem heutigen Steuer-ZIP herausfällt; ein Test hält den
   heutigen Inhalt fest, bevor umgestellt wird. Voreinstellung von `inTaxZip` für die neuen Arten: Kaufvertrag,
   Darlehen, Bescheid ja; Grundbuch, Teilungserklärung, Energieausweis nein (wie heute Versicherung). Dokumente in einem
   eigenen Ordner ganz oben (ohne Objekt) kommen mit `inTaxZip` in das Steuer-ZIP **jedes** Objekts, unter
   `00 Dauerunterlagen/Ohne Objekt/` bzw. nach Art; das Inhaltsverzeichnis sagt „gilt für alle Objekte“.
5. **Unbestätigte Dateien liegen auf dem Server**, wie heute ein Beleg ohne Position: Jede Datei landet beim Hochladen in
   `uploads` im Posteingang (überlebt Neuladen und anderes Gerät, im Backup wie heute). „Passt“ als Dokument verschiebt
   die Datei nach `dokumente/` und legt die Zeile in `documents` an; „Passt“ als Rechnung behält sie in `uploads`.
   **Die Belegnummer wird beim Bestätigen vergeben**, sodass ein Wechsel der Art keine Nummer verbraucht oder ändert.
6. **Dokumente einer Arbeit ohne Gerät und ohne Schaden** liegen im Mietfuchs-Ordner **„Arbeiten“** ihres Ortes
   (Wohnung bzw. Haus allgemein), je Arbeit ein Unterordner, nur sichtbar, wenn etwas darin liegt; Anker `workId` in
   `document_folders` kommt dazu. Für sie gilt dieselbe Bindung wie bei Gerät und Schaden. Die Migration ordnet den
   Bestand mit `workId` so ein.
7. Ebenfalls selbst entschieden: Ein Beleg mit Positionen an mehreren Orten liegt unter „Haus allgemein“; Zählerfotos
   bekommen keine Belegnummer.

## 15. Objekte archivieren (05.12., mit dem Nutzer besprochen)

Wer ein Objekt verkauft, überträgt oder selbst nutzt, will es aus dem Alltag haben, aber Steuer, Fristen und Unterlagen
dürfen nicht unsichtbar werden. **Kein eigener Menüpunkt, keine eigene Seite.**

**Harte Regel:** Alles, was ein Jahr oder eine Frist hat (Steuer, Steuer-ZIP, Abrechnung, Mietkonto, Jahressicht der
Unterlagen, Fristen abgelaufener Perioden), richtet sich nach den Daten, **nie** nach dem Schalter „archiviert“. Der
Schalter wirkt nur auf Auswahllisten und auf Erinnerungen mit Fälligkeit nach dem Übergang. Wächter-Test (Pflicht):
Ein Zufallsbestand ergibt in Abrechnung, Mietkonto, Steuer und Steuer-ZIP centgenau dasselbe, ob seine Objekte
archiviert sind oder nicht.

- **Wo:** Stammdaten, Menü „Mehr“ des Objekts → „Archivieren …“; Objektauswahl oben mit Kästchen „Archivierte
  anzeigen“ (dann grau in der Liste). Ein gewähltes archiviertes Objekt zeigt das Banner „Archiviert seit … ·
  Wiederherstellen“; Bearbeiten bleibt möglich (Nachträge, Korrekturen).
- **Angaben:** Übergang von Nutzen und Lasten am (vorbelegt heute) und Grund (verkauft, übertragen, selbst genutzt,
  sonstiges), beim Grund „verkauft“ freiwillig „Kaufvertrag vom“ (`saleContractOn`). Gespeichert am Objekt
  (`archivedOn`, `archiveReason`, `saleContractOn`); Grund nur für Hinweise. `archivedOn` ist **nicht** der Wechsel des
  Vermieters: Der Käufer tritt erst mit der Eintragung im Grundbuch ein (§ 566 Abs. 1 mit § 873 Abs. 1 BGB); kein Text
  sagt etwas anderes (Rechtsgrundlagen Abschnitt 1).
- **Rückfrage**, verhindert nichts, nennt:
  - was offen bleibt und ins Cockpit wandert: Abrechnungen abgelaufener Perioden ohne Abrechnung (mit Frist), Kaution je
    laufendem Mietverhältnis (§ 566a BGB: der Käufer tritt ein, der Verkäufer haftet weiter, wenn der Mieter die Kaution
    vom Käufer nicht erhält), Belege im Eingang ohne Position, offene Posten im Mietkonto;
  - was mit dem Übergang endet: Prüfpflichten, Erinnerungen, Kalendereinträge mit Fälligkeit danach;
  - Steuer: dass Jahre mit Zahlungen weiter erscheinen; bei verteiltem Erhaltungsaufwand der **Vorschlag** (nicht
    gesetzt), den Rest im Jahr der Veräußerung abzusetzen (§ 82b Abs. 2 EStDV, Wortlaut gelesen; welches Datum „Jahr der
    Veräußerung“ meint, ist nicht belegt, deshalb mit Satz zur Steuerberatung). § 82b Abs. 2 EStDV kommt als Eintrag in
    shared/law/estg.ts (bisher nur Lexikon und calc.ts);
  - beim Grund „verkauft“: Anschaffung = `purchaseContractOn`, sonst `ownershipTransferOn`; Veräußerung =
    `saleContractOn`, sonst `archivedOn` mit dem Satz, dass es auf den Tag des Kaufvertrags ankommt. Liegen weniger als
    10 Jahre dazwischen: Hinweis auf § 23 Abs. 1 Satz 1 Nr. 1 EStG (maßgeblich sind die Kaufverträge, BFH IX R 23/13),
    neutral, mit Ausnahme der Eigennutzung und dem Satz zur Steuerberatung;
  - zur Abrechnung: Abgelaufene Perioden rechnet der Verkäufer ab, auch wenn die Abrechnung nach dem Wechsel fällig wird
    (BGH VIII ZR 168/03 vom 03.12.2003; VIII ZR 219/06 vom 04.04.2007 Rn. 13, auch die laufende Periode, wenn der
    Mieter vor dem Wechsel ausgezogen ist). Zur laufenden Periode bei bleibendem Mieter nur: „Regeln Sie das im
    Kaufvertrag“ (vom BGH nicht entschieden).
- **Danach:**
  - Objektauswahl, Stammdaten, Wartung, Kalender, Hinweise: ausgeblendet bzw. beendet (Fälligkeit nach dem Übergang).
  - Cockpit (alle Objekte): eine Zeile „<Objekt> (archiviert): n Dinge offen“, solange etwas offen ist.
  - Steuer (Jahr, Gesamtsicht, ZIP): jedes Jahr mit Daten, gekennzeichnet „archiviert, Übergang …“.
  - Eingang und KI: archivierte Objekte unter „Archiviert“ wählbar, späte Belege zuordenbar.
  - Unterlagen: Zweig unten unter „Archivierte Objekte“, eingeklappt; Suche und Sichten finden immer alles, gekennzeichnet.
- **Wiederherstellen:** ein Klick; Erinnerungen laufen wieder.
- **Wohnungen:** Ein Objekt mit genau einer Wohnung (vermietete ETW) wird als Objekt archiviert. Eine einzelne Wohnung in
  einem Haus zu archivieren (Verkauf nach Aufteilung, Zusammenlegung) ändert die Verteilung mitten im Jahr und ist **nicht**
  Teil dieses Entwurfs (eigenes Issue, vorher fragen).
- Mietfuchs rechnet weder AfA noch Veräußerungsgewinn; das bleibt beim Steuerberater.
