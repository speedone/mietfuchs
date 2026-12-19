# Globale Suche über alle Objekte (Strg+K)

Stand 19.12.2026. Issue: [#1060](https://github.com/speedone/mietfuchs/issues/1060). Baut auf den Tabellen aus #1051
([2026-12-19-tabellen-design.md](2026-12-19-tabellen-design.md)) und den Sprüngen aus #142/#554 (client/CLAUDE.md,
„Sprungziele“) auf. Die Gestaltung folgt dem freigegebenen Entwurf des Fensters; die Durchsicht dieses Entwurfs mit
frischem Kontext ist eingearbeitet (Verweise M1 bis M5, S1 bis S9, K1 bis K9 in Kommentaren des Codes).

## Anlass und Maßstab

Wer viele Objekte hat, sucht oft etwas, ohne zu wissen, auf welcher Seite es steht. Die Tabellen durchsuchen nur ihre
Seite und ihr Objekt. **Wer ein Haus vermietet, merkt nichts Störendes**: oben in der Seitenleiste ein Knopf „Suchen …“,
sonst bleibt alles, wie es war. Keine Bibliothek, keine neue Abhängigkeit, alles lokal.

## 1. Treffertypen

Gruppen in fester Reihenfolge (`SEARCH_DATA_KINDS`, shared/search.ts), nicht nach Güte umsortiert: Beim Tippen springen
sie so nicht, und Vorleser finden sie immer an derselben Stelle (K2).

| Art (`kind`) | Gruppe | Kürzel | Titel | Kontext (Zeile darunter) | Betrag, Datum | Gesucht in |
| --- | --- | --- | --- | --- | --- | --- |
| `tenancy` | Mietverhältnisse | MV | Mieter | Wohnung · Objekt · „seit 04/2024“ bzw. „04/2024 bis 12/2025“ | - | Mieter, Mieternummer, Wohnung, Objekt, Beginn, Ende |
| `unit` | Wohnungen | WE | Name | Objekt, Wohnfläche | - | Name, Anschrift der Wohnung, Objekt |
| `property` | Objekte | OB | Bezeichnung | Anschrift | - | Name, Anschrift |
| `costItem` | Kostenpositionen | KP | Kostenart (Beschreibung) | Rechnungssteller · Objekt · Zeitraum | Betrag, Bezahlt am | Kostenart, Beschreibung, Rechnungssteller, Betrag, Datum |
| `payment` | Zahlungen | ZA | Mieter | Art · Objekt · Wohnung · Notiz | Betrag, Datum | Mieter, Notiz, Art, Betrag, Datum |
| `meter` | Zähler | ZÄ | Zählernummer bzw. Name | Art · Objekt · Wohnung bzw. Haus | - | Nummer, Art, Ort, Objekt |
| `receipt` | Belege | BE | Originalname | Belegnummer · Objekt · Kostenart bzw. „im Eingang“ | Rechnungsdatum | Name, Nummer, Datum, Kostenart der Position |
| `damage` | Meldungen | ME | Titel des Schadens | „Schaden“ · Objekt · Ort | bemerkt am | Titel, Beschreibung, Ort |
| `equipment` | Ausstattung | AU | Bezeichnung | Art · Objekt · Wohnung bzw. Haus | - | Bezeichnung, Art, Ort |
| `document` | Dokumente | DO | Titel | Art · Objekt · Bezug | Datum | Titel, Bezug, Art, Datum, Text einer Notiz |
| `page`, `setting`, `guide`, `term` | Seiten und Lexikon | SE, EI, AN, LX | Seite, „Einstellungen › Reiter“, Anleitung, Begriff | „Seite“, „Lexikon · Thema“ … | - | Beschriftung und Stichwörter; Hilfe wie `searchHelp` |

Zählerstände, Arbeiten und Heizanlagen werden nicht durchsucht (zu viele Zeilen ohne eigenen Namen, oder sie stehen unter
ihrem Zähler, Gerät, Objekt). Jeder Treffer eines archivierten Objekts nennt es mit „(archiviert)“ (`archived`).

**Server oder Client?** Daten (die ersten zehn Arten) sucht der Server über den ganzen Bestand (`GET /api/search`), denn
nur er hat alle Objekte auf einmal; Seiten, Einstellungen, Anleitungen und Lexikon sucht der Client selbst
(client/src/globalSearch.ts), denn sie stehen im Code (nav.ts, shared/guides.ts, shared/glossary.ts). Die Stichwörter der
Seiten stehen als Daten in globalSearch.ts, nicht in nav.ts (scripts/browser-check.mjs lädt nav.ts mit Node, K5).

## 2. Schreibweise und Rangfolge

Eine Schreibweise für Tabellen und Suche: `foldSearch`, `searchQuery`, `searchText`, `centsSearchText` stehen in
`shared/search.ts` (beide Seiten brauchen sie), client/src/searchText.ts und tableView.ts reichen sie weiter. Gefunden wird
ohne Umlaute und Akzente („mueller“ und „muller“ finden „Müller“, „strasse“ „Straße“), Beträge in deutscher und
technischer Schreibweise („800 €“, „412“, „1.234,56“, „1234.56“), Daten als „TT.MM.JJJJ“, „MM.JJJJ“, „MM/JJJJ“ und ISO.
**Jedes Wort der Anfrage muss im Text des Treffers stehen** (wie die Tabellen). Ein Wort aus Ziffern zählt nur am Anfang
einer Zahl: „800“ findet „800,00“, nicht „1.800,00“ oder „2800“ (S4).

Stufe je Treffer (`matchTier`, shared/search.ts, kleiner ist besser):

0. Titel gleich der Anfrage
1. Titel beginnt mit der Anfrage
2. jedes Wort beginnt ein Wort des Titels
3. jedes Wort steht im Titel
4. sonst (nur im Kontext oder in weiteren Feldern)

In einer Gruppe: Stufe, dann das gewählte Objekt (`?prefer=`, auf dem Server vor dem Schnitt, S3), dann das neuere Datum,
dann der Titel (deutsche Ordnung). Je Gruppe stehen fünf Treffer, darunter „Alle 23 Kostenpositionen anzeigen“ als eigene
Option, die die Gruppe aufklappt; aktiv wird dann der erste neu sichtbare Eintrag (K3). Der Server schickt je Art höchstens
50 (die besten) und die Gesamtzahl; über 50 sagt die aufgeklappte Gruppe „Die ersten 50 von 120. Suchen Sie genauer.“

Gesucht wird ab zwei Zeichen (ein Buchstabe trifft fast alles), für Wörter wie für Ziffern.

## 3. Sprungziele

Kein zweiter Mechanismus: Wechsel von Objekt und Zeitraum über `useSwitchTo` (fragt bei offenem Formular), danach die
Seite über `navigate` mit einem `JumpTarget` (focus.ts), wie „Hier beheben →“ und „Position öffnen“. `navigate` setzt
auch den Reiter (`seite:reiter`, ViewJump), auch nach einem Objektwechsel (M3). Die Regel steht in `jumpOf`
(globalSearch.ts), App.tsx führt sie aus (`openSearchHit`).

| Art | Ziel |
| --- | --- |
| `property` | Objekt wechseln, `navigate('stammdaten:objekt')` |
| `unit` | Objekt wechseln, Stammdaten mit `{ kind: 'unit', id }` |
| `tenancy` | Objekt wechseln, Stammdaten mit `{ kind: 'tenancy', id }` (Reiter Mietverhältnisse, Zeile hervorgehoben) |
| `costItem` | Objekt und Zeitraum der Position, Kosten mit `{ kind: 'costItem', id }` |
| `payment` | Objekt, dazu `setCalendarYear(Jahr)` (wie `CockpitOverview.goTo`, M4); den Abrechnungszeitraum nur, wenn er das Kalenderjahr ist (Schlüssel `JJJJ-01`). Mietkonto › Zahlungen mit dem neuen Ziel `{ kind: 'payment', id }`: `reveal()`, `pin(id)`, Hervorhebung und Fokus wie der Sprung vom bezahlten Monat |
| `meter` | Objekt wechseln, Zähler mit `{ kind: 'meter', id }` |
| `receipt` | `openReceipt(file)`: Eingang; ein gebuchter Beleg geht von dort in den Ordner (K1) |
| `document` | Objekt egal (die Unterlagen zeigen alle): Unterlagen mit `documentJump`; die Seite sucht den Ordner im eigenen Baum (`documentNodeOf`), wählt ihn und fokussiert die Zeile, auch wenn sie schon offen ist (M1) |
| `equipment` | Objekt wechseln, Ausstattung & Wartung mit dem neuen Ziel `{ kind: 'equipment', id }`: Reiter „Geräte“, Fenster des Geräts, bei einem ausgebauten auch „Ausgebaute zeigen“ (S1) |
| `damage` | Objekt wechseln, Ausstattung & Wartung mit `{ kind: 'damage', id }` (vorhanden) |
| `page`, `setting` | `navigate(ziel)` |
| `guide`, `term` | `openGuide(id)` bzw. `openHelp(id)` |

`payment` und `equipment` stehen nur in `JumpTarget`, nicht in `NoticeSubject` (das ist das Feld der Hinweise des
Servers); `useFocusTarget` nimmt dafür jedes Ziel mit Kennung (M5).

Ein Treffer im gewählten Objekt wechselt nichts. Wechselt das Objekt, sagt es die Mitteilung „Objekt gewechselt: „…““ wie
die Übersicht aller Objekte. Gibt es das Objekt nicht mehr (Antwort veraltet), sagt eine Mitteilung den Grund (S5).

**Fokus nach dem Sprung** (S2): Das Fenster schließt, der Fokus geht nicht an den Knopf „Suchen …“ zurück, sondern an die
Zielzeile (Zahlung, Dokument) bzw. an den Titel der Seite (`focusPageTitleIfLost`). Ein Sprung legt wie jeder Sprung aus
dem Inhalt den Rückweg „← Zurück zu …“ an.

## 4. API

`GET /api/search?q=<Anfrage>[&only=<Objekt>|&prefer=<Objekt>]`, nur lesend. Nicht `?property=`: Die Suche gilt allen
Objekten; `only` ist der Bereich „Nur …“, `prefer` das gewählte Objekt.

```ts
type SearchHit = {
  kind: SearchDataKind; id: string
  propertyId: string | null; propertyName: string | null; archived?: true
  title: string; detail: string          // Kontext ohne Objekt; das Objekt setzt die Oberfläche ab zwei Objekten ein
  amountCents?: number; date?: string    // ISO
  tier: 0 | 1 | 2 | 3 | 4
  period?: string                        // costItem, payment: Schlüssel des Zeitraums (JJJJ-MM)
  calendarYear?: number                  // payment
  inInbox?: true                         // receipt: an keiner Position
}
type SearchResponse = { query: string; groups: { kind: SearchDataKind; total: number; hits: SearchHit[] }[] }
```

Unter zwei Zeichen kommt `{ groups: [] }` ohne Arbeit, über 200 Zeichen eine 400. Typen in shared/search.ts.

## 5. Leistung (500 Wohnungen, 50 Objekte)

Grob: 1.500 Mietverhältnisse, 7.500 Positionen, 50.000 Zahlungen, 1.500 Zähler, 7.500 Belege, 5.000 Dokumente, 3.000
Geräte. Der Server baut daraus **einen Index** (je Eintrag Titel und Text schon gefaltet) in drei Teilen, je nach
Quelle (server/src/searchIndex.ts, angepasst an das teilweise Neulesen des Bestands, #1062): Was im Bestand steht
(Objekte bis Ausstattung), wird mit `onStock` am Bestand gemerkt; Dokumente und Schäden stehen nicht darin und hängen
zusätzlich an den Zählern ihrer Tabellen; Belege liegen auch auf der Platte und werden je Anfrage neu gelesen. Nichts im
Index hängt am Tag. Während eines Schreibvorgangs (kein Stand) wird frisch gebaut und nichts gemerkt (S7). Danach je
Anfrage nur ein Durchlauf. Test: Index aus dem erzeugten Bestand unter 3 s, eine
Suche darüber unter 300 ms. Der Client fragt nach 150 ms Pause im Tippen und bricht die überholte Anfrage ab.

## 6. Bedienung und Vorleser

- **Öffnen**: Knopf „Suchen …“ oben in der Seitenleiste, unter dem Logo und über der Wahl des Objekts, mit dem Hinweis
  „Strg K“ bzw. „⌘ K“; im Menüblatt am Handy schließt er erst das Blatt (S9), dazu ein Knopf „Suchen“ im Kopf am Handy
  (Liniensymbol aus NavIcon.tsx). Tasten Strg+K bzw. ⌘K überall, auch aus einem Feld; „/“ außerhalb von Feldern. Beide
  nicht, solange ein Dialog offen ist (`dialog[open]` oder ein Ziel in `[role$="dialog"]`, K4). Der Lauscher sitzt am
  Fenster und lässt Ereignisse mit `defaultPrevented` aus: Auf der Hilfe nimmt deren Lauscher am Dokument „/“ vorher für
  ihr eigenes Suchfeld (M2).
- **Fenster**: modaler `<dialog>` (`showModal()`), etwa 72 px unter dem oberen Rand, höchstens 680 px breit, über der
  abgedunkelten Seite; Name „Suchen“. Oben das Feld mit Lupe, Platzhalter „Mieter, Wohnung, Rechnung, Betrag …“ und der
  Knopf „Esc“. Darunter „Suche in:“ mit den Chips „Allen Objekten“ (vorgegeben) und „Nur <gewähltes Objekt>“
  (`aria-pressed`), rechts die Trefferzahl („8 Treffer“).
- **Liste**: Das Feld ist eine `combobox` (`aria-expanded`, `aria-controls`, `aria-autocomplete="list"`,
  `aria-activedescendant` erst nach einer Pfeiltaste, wie die Hilfe, #488). Eine `listbox` mit einer `group` je Art
  (benannt nach der kleinen Überschrift in Großbuchstaben); jede Option mit getöntem Kürzel (nur fürs Auge), Titel,
  Kontextzeile und rechts dem Betrag. Die aktive Zeile ist hinterlegt und zeigt „Enter ↵“; ohne Pfeiltaste ist es die
  erste (K3).
- **Fuß**: links „↑ ↓ wählen · Enter öffnen · Esc schließen“ (am Handy ausgeblendet), rechts, wohin Enter führt:
  „Öffnet: Kosten › Positionen 2026 · Lindenweg 12“ (`targetText`).
- **Tasten**: Pfeil runter/hoch über alle Gruppen (am Ende weiter am Anfang). Enter schickt das Formular des Feldes ab;
  abgefangen wird es nicht (Wächter S13). Kommt Enter, ehe die Antwort zur aktuellen Anfrage da ist, wartet es auf sie
  und öffnet dann deren ersten Treffer, nie einen einer überholten Anfrage (S8). Esc schließt sofort (das Feld ist
  `type="text"`: ein Suchfeld des Browsers leerte sich beim ersten Esc nur); ohne Sprung geht der Fokus an den Auslöser
  zurück (der Browser), bricht ein Sprung ab (Rückfrage), ebenso. Klick daneben schließt nur, wenn er daneben begann.
- **Ansage**: `role="status"` mit „8 Treffer“ bzw. dem Leerzustand, erst nach der Antwort; „Sucht …“ dazwischen.

## 7. Am Handy

Unter 640 px füllt das Fenster den Bildschirm (Sicherheitsränder `env(safe-area-inset-*)`); der Knopf „Esc“ schließt
dort wie überall. Zwischen 640 und 900 px (Kopf und Menüblatt, `MOBILE_QUERY`) bleibt es das Fenster oben in der Mitte
(S9). Der Fokus geht beim Öffnen in derselben Runde ins Feld (`useLayoutEffect`), damit die Tastatur aufgeht.

## 8. Leerzustand und Fehler

- Ohne Eingabe bzw. mit einem Zeichen: das Feld, die Chips und die Tasten, keine Liste.
- Keine Treffer: „Nichts gefunden. Gesucht wird in Namen, Wohnungen, Rechnungen, Beträgen, Daten, Dokumenten und im
  Lexikon.“
- Fehler des Servers: der Satz aus `errorText` im Statusbereich; Seiten und Lexikon (lokal) stehen trotzdem da.

## 9. Grenzen

- Kein Merken früherer Suchen, kein Ranking nach Häufigkeit.
- Treffer in Text, der erst die Berechnung erzeugt (Hinweise, Ergebnisse), gibt es nicht.
- Ein Treffer, dessen Datensatz zwischen Antwort und Sprung gelöscht wurde, öffnet die Seite ohne Hervorhebung (wie ein
  „Hier beheben →“ auf einen gelöschten Eintrag). Der Index wird nach jedem Schreiben neu gebaut, das Fenster ist also
  höchstens so alt wie die letzte Anfrage.
- Die neue Route ist lesend und lokal; eine Begrenzung der Anfragen je Zeit braucht sie nicht (wie die übrigen lesenden
  Routen).
