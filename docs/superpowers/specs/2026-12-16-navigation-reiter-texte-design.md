# Navigation, Reiter und Text-Regeln

Stand 16.12.2026. Sammel-Issue: [#991](https://github.com/speedone/mietfuchs/issues/991). Baut auf dem Gesamtkonzept der Oberfläche auf
([2026-10-18-oberflaeche-gesamtkonzept-design.md](2026-10-18-oberflaeche-gesamtkonzept-design.md), #346) und auf #765
(Bedienung vereinfachen). Entwürfe zum Anklicken lagen beim Brainstorming im Browser; was sie zeigten, steht hier in Worten.

## Anlass und Absicht

Eine Durchsicht aller Seiten mit dem Beispielbestand (1440 px, ganze Seiten) hat gezeigt: Die Bausteine aus #346 sind
sauber und einheitlich. Was einen neuen Vermieter erschlägt, ist **Textmenge und Seitenlänge**, nicht die Optik:

- Sichtbare Wörter je Seite: Steuer rund 1.500, Abrechnung 1.250, Mietkonto 1.200, Hilfe 1.140, Einstellungen 950,
  Stammdaten 480.
- Lange Seiten stapeln Unabhängiges: Einstellungen gut 4.000 px mit neun Karten (Vermieter, drei Briefvorlagen, Logo, KI,
  Rechtswerte, Backup, Kalender, Über), Stammdaten gut 2.500 px, Mietkonto rund 5.000 px.
- Erklärung steht vor der Handlung, immer ausgeklappt; Sätze neben Knöpfen wiederholen, was der Knopf sagt
  („Welche Einheiten heute frei oder vermietet sind …“ neben „Belegung ansehen“).
- Je Zeile drei bis vier gleichrangige Knöpfe (✎, Mieterhöhung, Mehr), Emoji als Navigationssymbole (sehen je System
  anders aus).

Ziel: Ein neuer Vermieter findet sich ohne Anleitung zurecht und fühlt sich nicht erschlagen; die App wirkt ruhig und
professionell. Wer ein Haus vermietet, sieht danach **weniger**, nicht mehr; wer zehn Objekte hat, findet, was über alle
Objekte offen ist.

## Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**

1. Seitenleiste mit weniger Einträgen, nach dem Arbeitsjahr geordnet, mit einheitlichen Liniensymbolen.
2. Reiter auf Seiten, die heute mehrere unabhängige Aufgaben stapeln (Stammdaten, Mietkonto, Kosten, Einstellungen,
   Cockpit ab zwei Objekten), als **ein** Baustein.
3. Feste Text-Regeln (sichtbar / ⓘ / aufklappbar / am Ort der Entscheidung / `title`) und ein Wächter, der das hält.
4. Das Cockpit trägt die Sicht „Alle Objekte“ sichtbar als Reiter statt als leicht übersehene Auswahl.

**Nicht-Ziele**

- Keine Änderung an Rechnung, Daten, API oder Migrationen. Golden-Tests bleiben centgenau grün.
- Keine URL-Routen: Die App hat keine Adresse je Seite (`setTab` in App.tsx), und dieses Vorhaben führt keine ein.
- Hinweistexte der Berechnung (#765 Punkt 10), Assistenten (#719, Ersteinrichtung, Mieterwechsel) und der KI-Assistent
  (#195) sind eigene Vorhaben (siehe „Reihenfolge der Vorhaben“).
- Kein Schalter „Einfach / Experte“.

**Anti-Ziele** (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Eine Aufforderung, ein Betrag, eine Frist oder eine Folge verschwindet hinter einem Klick.
- Ein Sprung („Hier beheben → …“, Anleitung, Cockpit-Punkt, Suche) landet auf der richtigen Seite, aber im falschen Reiter.
- Ein ungespeicherter Entwurf geht beim Reiterwechsel verloren.
- Erklärungen wandern in Hover-Tooltips, die am Handy und mit der Tastatur nicht erreichbar sind.

## Erwogene Wege

| Weg | Inhalt | Ergebnis |
|---|---|---|
| Nur Texte kürzen | Seiten bleiben lang, nur weniger Prosa | zu wenig: Einstellungen und Stammdaten bleiben Stapel aus Unabhängigem |
| Schalter „Einfach / Experte“ | zwei Oberflächen | **verworfen**: niemand weiß, in welche Gruppe er gehört, man wächst heraus, Funktionen sind dann „weg“ |
| Modus „Alle Objekte“ im Objektwechsler, der mehrere Seiten umschaltet | eine Sicht über alles | **verworfen**: ein unsichtbarer Modus verwirrt Neulinge, Seiten je Objekt (Abrechnung, Kosten) bräuchten einen Leerzustand |
| Eigene Seite „Übersicht“ neben dem Cockpit | Arbeitslisten über alle Objekte | **verworfen**: Cockpit und Übersicht wären für Nutzer nicht unterscheidbar |
| **Leiste = Bereich, Reiter = Ansicht; Cockpit mit Reiter „Alle Objekte“; Text-Regeln mit Wächter** | | **gewählt** (Nutzer am 16.12.2026) |

## 1. Seitenleiste

```
Cockpit
LAUFEND           Eingang · Zähler · Kosten · Mietkonto
JAHRESABSCHLUSS   (Heizkosten) · Abrechnung · Steuer (Anlage V)
HAUS & VERTRÄGE   Stammdaten · Unterlagen · Ausstattung & Wartung
──────────────
Einstellungen · Hilfe & Begriffe        (abgesetzt am Fuß)
```

- **16 → 12 Einträge** (13 mit Heizkosten, die wie heute erst ab einer Heizanlage erscheinen, `navFor`).
- Entfallen als Einträge: **Kontoauszug** (→ Mietkonto, Reiter „Kontoauszug einlesen“), **Kostenvergleich**
  (→ Kosten, Reiter „Vergleich zum Vorjahr“), **Verlauf** (→ Einstellungen, Reiter „Verlauf“).
- Abschnitte heißen „Laufend“, „Jahresabschluss“, „Haus & Verträge“ statt „Sammeln“, „Abrechnen“, „Einrichten“:
  „Einrichten“ passte nicht zu Unterlagen und Wartung, und Einstellungen und Hilfe sind keine Arbeitsphase.
- „Zähler & Stände“ heißt „Zähler“ (am Handy heißt es schon so, `short`).
- **Liniensymbole statt Emoji**: ein Satz Inline-SVG, 18 px, `stroke: currentColor`, im Repo (kein Paket, keine
  Schrift). Vorlage darf ein frei lizenzierter Satz sein (etwa Lucide, ISC); Lizenzhinweis in die Liste der
  Drittkomponenten. Die Zuordnung steht in `nav.ts` als Kennung (`icon: 'inbox'`), die Grafik in einer Datei der
  Bausteine.
- Der Eingang trägt eine Zahl: die Belege unter „Zu prüfen“ und „Ohne Position“ **des gewählten Objekts und
  Zeitraums**, also genau das, was die Seite Eingang zeigt, auf die sie führt (`BelegeEingang.tsx` filtert nach Objekt
  und Jahr). Über alle Objekte zählt das Cockpit „Alle Objekte“. Die Zahl liegt außerhalb des je Objekt neu
  aufgestellten `Fragment` in App.tsx und frischt sich nach jeder Änderung an Belegen auf. *(Entscheidung nach der
  Gegenlesung.)*
- Untere Leiste am Handy unverändert (`BOTTOM_TABS`: Cockpit, Erfassen, Zähler, Stammdaten, Mehr); das Menüblatt zeigt
  die neue Ordnung.

## 2. Der Baustein „Reiter“

Vorbild ist die Seite Ausstattung & Wartung, die schon drei Reiter hat (`pages/Wartung.tsx`: `role="tablist"`,
wandernder `tabIndex`, Pfeiltasten, alle Panels eingehängt und mit `hidden` verborgen, gewählter Reiter je Sitzung in
`sessionStorage`). Daraus wird ein Baustein `Tabs` in `components/`, auf den Wartung umzieht.

Regeln:

1. **Ein Panel wird beim ersten Öffnen eingehängt und bleibt dann eingehängt** (wie die Ansicht „Nach Kostenart“ der
   Unterlagen). So überleben Entwürfe den Reiterwechsel, ohne dass `useOpenForm` fragen muss, und eine Seite lädt nicht,
   was niemand ansieht (Verlauf, Kontoauszug, Kautionen, Cockpit „Alle Objekte“; Leistung #651). Wartung darf beim
   Umzug auf den Baustein bei „alle sofort“ bleiben, wenn ihre Tests das verlangen. Strg+F findet nur den offenen Reiter
   (bewusst hingenommen).
2. **Gemerkt je Sitzung und Seite** (`sessionStorage`), wie Wartung. Wer die Seite wieder öffnet, landet auf dem zuletzt
   benutzten Reiter. Der Baustein nimmt den Speicher als Angabe; das Cockpit nutzt seinen eigenen (siehe dort).
3. **Sprünge nennen den Reiter.** `NavTarget` bekommt die Form `seite:reiter`; `splitTarget` prüft beides gegen eine
   Liste je Seite und wirft bei Unbekanntem. `unterlagen:ordner` bleibt daneben als Sonderfall: Das ist eine Ansicht der
   Unterlagen, kein Reiter. Ein `JumpTarget` (`data-jump`) innerhalb eines
   Reiters öffnet zuerst den Reiter, dann die Stelle.
4. **Alte Kennungen leiten weiter** (`RENAMED`): `kontoauszug` → `mietkonto:kontoauszug`, `uebersicht` → `kosten:vergleich`,
   `verlauf` → `einstellungen:verlauf`. Gemerkte Sprünge und Links in alten Texten führen so weiter ans Ziel.
   **Anleitungen** reicht das nicht: `GUIDE_PAGES` (shared/guides.ts) enthält `kontoauszug`, und `guidePageAsTab` in
   nav.ts verlangt, dass jede `GuidePage` ein `Tab` ist. Ein Schritt bekommt deshalb neben `page` ein optionales `view`
   (Reiter), `kontoauszug` fällt aus `GUIDE_PAGES`, die betroffenen Schritte nennen `page: 'mietkonto', view:
   'kontoauszug'`. Der Knopf heißt dann „Zu Mietkonto · Kontoauszug einlesen →“.
5. **Zahl und Punkt am Reiter**, wo sie helfen: „Wohnungen 5“, „Mietverhältnisse 4“; ein Punkt (●, mit Text für Vorleser
   „etwas offen“), wenn dort ein Cockpit-Punkt oder eine Warnung offen ist.
6. **Seitenkopf über den Reitern**: Titel und Untertitel gehören der Seite, die Knöpfe zum Anlegen dem Reiter (wie
   Wartung `actions`). Die **Kontextzeile** (`PageHeader context`) gehört dem Reiter, denn Reiter einer Seite können
   verschiedene Bezüge haben: Im Mietkonto zeigt „Zahlungen“ `calendar`, „Kontoauszug einlesen“ keinen Objektbezug
   (`none`, ein Konto empfängt die Mieten mehrerer Häuser, wie die Seite heute), „Kautionen“ `property`. Beim Objektwechsel
   wird die Seite samt Reitern neu aufgestellt (`Fragment`-Schlüssel in App.tsx), wie jede Seite heute; ein halb
   zugeordneter Kontoauszug fragt vorher wie ein offener Entwurf.
7. **Am Handy** rollen die Reiter seitlich; der gewählte wird ins Bild geholt.
8. Reiter nur, wo eine Seite **unabhängige** Aufgaben stapelt. **Ohne Reiter** bleiben Eingang, Zähler, Heizkosten
   (Ordnung nach Lage kommt mit #719), Abrechnung (ein Ablauf), Steuer (ein Dokument), Unterlagen (eigene Ansichtswahl),
   Hilfe.

## 3. Seiten und ihre Reiter

### Stammdaten: Objekt · Wohnungen · Mietverhältnisse · Heizung

- **Objekt**: Karte des Objekts (Archivieren und Löschen ins Menü ⋯ neben „Bearbeiten“, selten und nicht gleich gewichtet),
  Abrechnungszeitraum, die Karte „Weitere Objekte“ **bleibt** hier (Grund in `OtherPropertiesCard.tsx`: Wer ein zweites
  Haus anlegen will, sucht dort, wo das erste steht).
- **Wohnungen**: Tabelle; je Zeile „Bearbeiten“ und ⋯ (Löschen). Kopf: „Belegung“, „Müllmeldung …“, „+ Wohnung“.
  „Belegung aller Objekte ansehen“ wird eine Wahl oben im Fenster „Belegung“ (nur ab zwei Objekten).
- **Mietverhältnisse**: Tabelle mit dem **heutigen** Wert von Personen, Kaltmiete und Vorauszahlung; eine **kommende**
  Änderung bleibt sichtbar („650,00 € → 680,00 € ab 03/2027“). Die Staffel steht im Seitenfenster „Bearbeiten“. Je Zeile
  „Bearbeiten“ und ⋯ (Mieterwechsel, Mieterhöhung, Kaution, Anschreiben, Löschen). Frühere Mietverhältnisse eingeklappt,
  mit Warnung am Eintrag („Anschrift fehlt“), wenn eine offen ist. Kopf: „Einlesen“, „+ Mietverhältnis“.
- **Heizung**: eine Zeile, ob man sie braucht, „Heizung einrichten“, Rest im ⓘ. Mit #719 beginnt hier die Eingangsfrage.

### Mietkonto: Zahlungen · Kontoauszug einlesen · Kautionen

- **Zahlungen**: das heutige Mietkonto.
- **Kontoauszug einlesen**: die heutige Seite Kontoauszug.
- **Kautionen**: der Inhalt des heutigen Fensters „Kautionen ansehen“ (`DepositOverviewDrawer`) als Reiter, mit der Wahl
  „dieses Objekt / alle Objekte“ ab zwei Objekten. Die Knöpfe „Kautionen ansehen“ in den Stammdaten entfallen.

### Kosten: Positionen · Vergleich zum Vorjahr

- **Positionen**: die heutige Seite Kosten. **Vergleich zum Vorjahr**: der heutige Kostenvergleich samt „Kosten je
  Wohnung“ (`CostsByUnitCard`).

### Einstellungen: Vermieter & Briefe · KI-Belegauswertung · Daten & Sicherung · Verlauf · Zugang & Geräte · Über Mietfuchs

- **Vermieter & Briefe**: Vermieter & Zahlung; eine Liste „Vorlagen für Schreiben“ statt vier Karten (Anschreiben zur
  Abrechnung, Mieterhöhung Vergleichsmiete, Mieterhöhung Indexmiete, Logo und Briefpapier, je mit Stand und „Bearbeiten“;
  die Erklärung steht im Fenster); Umsatzsteuer, wenn eingeschaltet.
- **KI-Belegauswertung**: die heutige Karte.
- **Daten & Sicherung**: Backup und Wiederherstellen, Datenordner, Rechtswerte, die noch nicht veröffentlicht sind.
- **Verlauf**: die heutige Seite Verlauf. Der Satz „Automatische Sicherungen … im Verlauf“ springt in diesen Reiter.
- **Zugang & Geräte**: Kalender-Abo, Browser, Heimnetz, Programmfenster, Anmeldung (je Karte nur, wo sie gilt, wie heute).
- **Über Mietfuchs**: Version, Update-Prüfung, Haftungshinweis, Lizenz.

### Cockpit: Alle Objekte · ‹Objekt› · ‹Jahr›

- **Ein Objekt: keine Reiter.** Das Cockpit ist die Seite von heute.
- **Ab zwei Objekten** (Schwelle wie heute `properties.length > 1`, Archivierte zählen mit) zwei Reiter: das in der
  Leiste gewählte Objekt mit Zeitraum („Lindenweg 12 · 2025“) **zuerst** und „Alle Objekte“. Das ersetzt
  `CockpitViewField` („Nur gewähltes Objekt / Alle Objekte“). **Gemerkt wird wie heute** (`cockpitView.ts`): als
  Vorliebe in `localStorage` mit dem bisherigen Schlüssel, Voreinstellung das gewählte Objekt, und ein Objektwechsel über
  die Leiste führt auf den Reiter des Objekts zurück. *(Entscheidung nach der Gegenlesung: kein neues Verhalten, nur
  sichtbarer.)*
- **Alle Objekte** zeigt Arbeitslisten, keine Summen:
  - **Objekte**, je Zeile wie heute der Zeitraum, in dem das Cockpit des Objekts nach dem Wechsel stünde
    (`periodView(rulesOf(p), choice, today)` in `CockpitOverview`), mit Stand, offenen Punkten und Frist; sortiert nach
    Dringlichkeit (nächste Frist zuerst); Objekte ohne Offenes eingeklappt („7 Objekte ohne offene Punkte“). Ältere, nicht
    versendete Abrechnungen erscheinen nicht als eigene Suche über Jahre, sondern über **Demnächst fällig**, das
    abgelaufene Fristen schon heute nennt („Abrechnung 2024 versenden, abgelaufen“). „Öffnen“ wechselt das Objekt in der
    Leiste, zeigt dessen Reiter und sagt den Wechsel (wie heute, `switchTo(id, undefined)`).
  - **Demnächst fällig** über alle Objekte, je Zeile mit Objekt und Sprung.
  - **Mietrückstände**: nur Mieter im Rückstand, über alle Objekte.
  - **Belege, die etwas brauchen**: Zahl je Objekt, Sprung in den Eingang.
  - Keine Gesamtkosten oder Vermieteranteile über Objekte: Die Zeiträume können verschieden sein. Die Summe für die
    Steuer steht auf der Seite Steuer.
  - **Archivierte Objekte bleiben drin**, wie heute mit „(archiviert)“ und dem, was noch offen ist (`archive-check`):
    Eine Frist oder ein Rückstand eines archivierten Hauses darf nicht aus dem Blick fallen.
  - **Mietrückstände** und **Belege, die etwas brauchen**, sind neu im Cockpit; sie lesen vorhandene Routen und rechnen
    nichts neu. Laden erst beim Öffnen des Reiters (Regel 1).

## 4. Text-Regeln

| Stufe | wofür | Form |
|---|---|---|
| **Sichtbar** | Aufforderung, Betrag, Frist, Folge, Fehler; ein Untertitel je Seite (eine Zeile) | Text |
| **ⓘ** | was ein Bereich, Feld oder Begriff bedeutet, höchstens drei Sätze | Knopf mit Popover zum **Anklicken** (`usePopover`, wie der Begriff „?“), optional Link ins Lexikon |
| **Aufklappbar** | längerer Inhalt: Begründung mit Fundstellen, „Weitere Angaben“, Frühere, Rechenweg | `<details>`-Baustein wie heute |
| **Am Ort der Entscheidung** | was hinter einem Knopf passiert | im Fenster, das der Knopf öffnet, nicht davor auf der Seite |
| **`title`** | nur der Name eines Knopfs mit Symbol ohne Wort, oder der volle Wert eines abgeschnittenen Texts | Attribut |

Dazu:

- **Sätze, die nur sagen, was der Knopf daneben sagt, entfallen.**
- **Ein deaktivierter Knopf** nennt seinen Grund sichtbar daneben (kurz), nicht als `title`: Ein `title` an einem
  deaktivierten Knopf erreicht weder Tastatur noch Touch.
- **Warnung beim Tun statt Dauerwarnung**: Ein Fallstrick, der nur bei einer Handlung droht, warnt in dem Moment.
  Beispiel: Ändert jemand im Fenster „Mietverhältnis bearbeiten“ den Namen, erscheint „Ist eine andere Person eingezogen?
  Dann ist es ein Mieterwechsel: Mit einem neuen Namen hier stünde ‹neu› auch in den Jahren von ‹alt›.“ mit
  „Mieterwechsel stattdessen“. Speichern bleibt möglich (Tippfehler, Heirat). Heute steht derselbe Satz dauerhaft über der
  Tabelle.
- **ⓘ und Begriff „?“ sind zwei Dinge**: Der Begriff erklärt ein Fachwort im Fließtext (gepunktet unterstrichen, Lexikon);
  ⓘ steht neben einer Überschrift oder Feldbeschriftung und erklärt diesen Bereich. Beide teilen `usePopover`.

Gemessen im Entwurf (Stammdaten, Beispielbestand): **387** sichtbare Wörter auf der Seite heute, **19 bis 58** je Reiter
danach.

## 5. Wächter (in `uiRules.test.ts`, Nummern fortlaufend)

- **Reiter**: Jede Seite mit Reitern nutzt `Tabs`; kein zweites `role="tablist"` außerhalb des Bausteins.
- **Ziele**: Jede Kennung `seite:reiter` in Sprüngen, Anleitungen (`page` mit `view` in `shared/guides.ts`) und Cockpit-Punkten ist gültig
  (`splitTarget` wirft nicht); jede alte Kennung aus `RENAMED` führt auf ein gültiges Ziel.
- **Einleitung**: Der Hinweistext direkt unter einer Kartenüberschrift (`Card`-Einleitung) hat höchstens eine Zeile
  (Messgröße beim Umsetzen festlegen, etwa 140 Zeichen); Ausnahmen mit Grund in einer Liste wie `S18_EXCEPTIONS`.
- **`title`**: nur an Knöpfen ohne sichtbaren Text oder an Elementen mit abgeschnittenem Text; nie an `disabled`.
- S22 (Navigation nur aus `nav.ts`) gilt weiter, auch für die Symbole.

## 6. Tests und Prüfung

- Client: Baustein `Tabs` (Tastatur, gemerkte Wahl, Panels bleiben eingehängt, Entwurf überlebt den Wechsel); Sprung
  in einen Reiter je Seite; alte Kennungen; Cockpit mit einem und mit zwei Objekten; Warnung beim Namen im Fenster
  „Mietverhältnis bearbeiten“.
- `npm run browser-check` und `npm run screenshots` laufen über die Navigation; neue Reiter kommen in den Browserlauf
  (axe auf jedem Reiter, Breite 390 px).
- Bedienprüfung als Neuling (CLAUDE.md, Memory „Unabhängige Bedienbarkeitsprüfung“) mit leerer App, einem Objekt und dem
  Beispielbestand mit zwei Objekten.
- Lexikon, Anleitungen und docs/ nennen Seiten beim Namen: Kontoauszug, Kostenvergleich und Verlauf als Reiter nachziehen;
  Bildschirmfotos im README neu.

## 7. Auslieferung in Schritten

Jeder Schritt ist ein eigener PR auf `main`, mit Durchsicht.

1. **Baustein `Tabs`** aus Wartung herauslösen, Wartung darauf umstellen; `NavTarget` mit Reiter, `RENAMED`, Wächter
   „Reiter“ und „Ziele“.
2. **Einstellungen** in Reiter (größter Gewinn, wenig Sprünge hinein), Verlauf als Reiter.
3. **Stammdaten** in Reiter samt Text-Regeln dort, Menü ⋯ je Zeile, Warnung beim Namen.
4. **Mietkonto** (Kontoauszug, Kautionen) und **Kosten** (Vergleich).
5. **Seitenleiste**: neue Ordnung, Abschnitte, Symbole, Zahl am Eingang über alle Objekte.
6. **Cockpit** mit Reitern „Alle Objekte“ und Objekt, Arbeitslisten.
7. **Text-Regeln** über die übrigen Seiten (Einleitungen kürzen, Sätze neben Knöpfen streichen, ⓘ einführen) mit dem
   Wächter „Einleitung“.

## Reihenfolge der Vorhaben (Rahmen)

1. Dieses Konzept.
2. Assistent Ersteinrichtung, danach #719 (Heizung nach Lage), danach Mieterwechsel und Mieterhöhung als geführte
   Abläufe. Regel für alle: **Ein Assistent ist ein Weg, keine Wand**: Jeder Schritt speichert in die normalen Seiten,
   jederzeit raus und später weiter, Schritte überspringbar, alles bleibt direkt erreichbar. Fürs laufende Jahr bleibt die
   Checkliste im Cockpit.
3. #765 Punkt 10 (Hinweistexte der Berechnung an der Quelle gliedern), unabhängig, kann nebenher laufen.

## Dem Umsetzer überlassen

- Genaue Symbole je Eintrag und die Quelle des Satzes (Lizenz prüfen).
- Wo genau der Punkt ● an einem Reiter aus vorhandenen Daten kommt (Cockpit-Checkliste, Hinweise), solange er nichts neu
  rechnet.
- Messgröße des Wächters „Einleitung“.
- Ob Rechtswerte in „Daten & Sicherung“ oder „Über Mietfuchs“ besser stehen (Vorschlag: Daten & Sicherung, weil man dort
  Werte nachträgt).
