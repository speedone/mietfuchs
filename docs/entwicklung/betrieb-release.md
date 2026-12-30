# Betrieb, Pakete, Prüfungen und Release

Hintergrund und Entscheidungen zu `scripts/`. Verbindliche Regeln stehen in `scripts/CLAUDE.md` und `.claude/rules/`.

## Bildschirmfotos und Browserlauf

- **[screenshots.mjs](../../scripts/screenshots.mjs)** (`npm run screenshots`) erzeugt `docs/screenshots/` neu und
  gehört zu jedem Release: baut die Oberfläche (`--skip-build`), startet Server und
  [fake-ollama.mjs](../../scripts/fake-ollama.mjs), legt per API den Beispielbestand aus
  [demo-stock.mjs](../../scripts/demo-stock.mjs) an und fotografiert mit Playwright (1440 × 900, hell). **Der
  Bestand ist erfunden** („Lindenweg 12, 12345 Musterstadt“, Beispiel-IBAN
  `DE02 1203 0000 0000 2020 51`); echte Namen, Adressen oder Belege gehören nie hinein. Steht ein
  Fehler im Bild, bricht das Skript ab; die Bilder trotzdem vor dem Commit ansehen. Dateinamen
  beibehalten, README und docs/funktionsweise.md verlinken sie. Browser einmalig: `npx playwright install chromium`. Dazu
  `muster-hell.png` und `muster-dunkel.png` von der Musterseite (`?muster`, ganze Seite, vom README
  nicht verlinkt, nur zum Vergleich eines Bausteins und deshalb in .gitignore, #792), und das Skript bricht ab, wenn die Tabelle „Auswertung prüfen“ bei 1440 px seitlich
  rollt. `startServer` (demo-stock.mjs) setzt `NKA_TEST_IDS=seq` (server/src/CLAUDE.md): dieselben
  Kennungen in jedem Lauf.
- **[browser-check.mjs](../../scripts/browser-check.mjs)** (`npm run browser-check`): derselbe Bestand plus
  Heizanlage, jede Seite der Navigation in Chromium, Firefox und WebKit, bei 1440 × 900 und
  390 × 844, hell und dunkel. Jeder weitere Reiter einer Seite (#991) wird als eigene Seite `<seite>:<reiter>`
  gemessen (`ausstattung-wartung:geraete`, `einstellungen:verlauf`; `--pages` nimmt diese Kennungen, das Foto heißt mit
  „-“ statt „:“, weil upload-artifact keinen Doppelpunkt annimmt), danach steht wieder der Reiter von vorher. Ebenso jeder Bericht der Seite „Berichte“ (#1128) als `berichte:<Kennung>` (`berichte:costsByUnit`), geöffnet über „Ansehen“ an seiner Kachel und danach mit „← Alle Berichte“ geschlossen; ohne Knopf im Bestand (etwa „alle Objekte“ bei einem) wird er übersprungen, allein verlangt ist das ein Befund. Je Seite: keine Konsolenfehler, keine sichtbare Fehlermeldung, kein
  seitliches Scrollen, kein abgeschnittenes Feld (auch in Seitenfenstern, siehe client/CLAUDE.md),
  axe-core ohne serious/critical. Dazu Bedienproben per Tastatur (Seitenfenster, Monatsfeld,
  Begriff, Sammelmeldung, Beleg zuordnen ohne springenden Knopf, Menüblatt am Handy), axe auch auf
  diesen Zuständen und mit der Regel `target-size` (WCAG 2.5.8, in axe sonst aus). **Zustände nur für den
  Browserlauf** (#584) legt [browser-check-stock.mjs](../../scripts/browser-check-stock.mjs) an, je in einem eigenen Objekt:
  „Birkenhof 3“ (`wg`: Wohnung mit drei vermieteten Zimmern, geschätzte Ablesung mit Begründung, Wasser nach
  Verbrauch mit Bezugszähler, Zählern dahinter, Rest nach Fläche und Zwischenzähler, offen), die Eigentumswohnung
  aus demo-stock.mjs abgeschlossen ohne Versanddatum (`abgeschlossen`) und „Ahornweg 4“ abgeschlossen und versendet
  (`versendet`). Nach dem Lindenweg prüft der Lauf jede Seite der Navigation auch in diesen Objekten (gewählt über
  `mietfuchs.property` im localStorage, Kennung „zaehler-staende@wg“; `--pages zaehler-staende` nimmt sie in allen
  Objekten, `--pages zaehler-staende@wg` nur dort; Ausnahmen in den beiden JSON-Dateien gelten für die Seite in jedem
  Objekt). Weil die Objekte vor dem ersten Durchgang angelegt werden, sieht auch der Lindenweg vier Objekte im
  Umschalter und unter „Weitere Objekte“. Der Lauf dauert damit gut dreimal so lange (lokal 13 bis 16 Minuten je
  Engine, `timeout-minutes` in release.yml). Dazu gezielte Prüfungen je Objekt (`expect`, Befund
  „Erwartung“): Die geschätzte Ablesung ist auf der Seite Zähler ein Hinweis und kein Fehler, das Cockpit zeigt die
  Zählerstände grün, Abrechnung und Cockpit nennen abgeschlossen bzw. versendet. Eine Erwartung an einen Reiter steht unter `<seite>:<reiter>` (`stammdaten:wohnungen`) und wird geprüft, während er offen ist; nennt sie einen Reiter, den die Seite nicht hat, ist das ein Befund. Den Fehler aus 0.16.0 (Schätzung
  als roter Fehler, Zählerstände unvollständig) meldet der Lauf so als Fehlermeldung auf der Seite Zähler und als Erwartung auf
  Zähler und Cockpit (nachgeprüft mit zurückgesetztem Fix). Ein neuer Zustand mit eigener
  Darstellung gehört dorthin, nicht nach demo-stock.mjs: Bildschirmfotos und Druck in Safari bleiben, wie sie sind. Jede Seite wird
  ein zweites Mal mit allen `<details>` offen gemessen (Breite und abgeschnittene Felder, Befund
  „aufgeklappt:“). Die Musterseite (`?muster`) prüft er in jeder Kombination wie eine Seite, mit
  offenem Seitenfenster, Rückfrage und Begriff; `--pages muster` allein. Ebenso **Einrichtung und Anmeldung** (#528,
  Seiten `einrichtung` und `anmeldung`) auf zwei eigenen Servern mit `NKA_HOST=0.0.0.0`, einer in der Einrichtung, einer
  mit Passwort (axe, Breite, abgeschnittene Felder, keine Seitenleiste; `--pages einrichtung,anmeldung` nur diese). Jeder Befund: Exit 1
  und eine Zeile in `<out>/bericht.md`; Fotos in `--out` (Temp, nie im Repo). Ausnahmen für axe in
  [browser-check-axe.json](../../scripts/browser-check-axe.json) mit Grund und Anzahl, nur sinkend (heute leer;
  `--merge` fasst CI-Läufe zusammen). Eingrenzen mit `--engines`, `--views`, `--themes`, `--pages`
  (`--pages -` nur Bedienproben); eine unbekannte Seite, ein Lauf ohne Seite oder eine Seite aus
  nav.ts, die in der Navigation fehlt, ist ein Befund. WebKit braucht unter Linux GTK4, sonst im
  Container `mcr.microsoft.com/playwright:v<Fassung>-noble` (Befehl im Kopf des Skripts). Läuft in
  release.yml je Engine im vollen Prüfumfang. Gedruckt wird dort nicht (WebKit druckt unter Linux in
  Playwright nicht); dafür der Druck in Safari.
- **[safari-print-check.mjs](../../scripts/safari-print-check.mjs)** (#286, Workflow
  [druck-safari.yml](../../.github/workflows/druck-safari.yml), nur von Hand, `macos-latest`, nicht in
  release.yml): derselbe Bestand plus Heizanlage, acht Fälle der Seite Abrechnung (Strg+P alle mit und
  ohne Anschreiben, ein Mieter mit Anschreiben, mit Auszug, ohne Anschreiben, mit Hinweis der Datenbank,
  mit Logo, mit Briefpapier). Je Fall bedient ein Skript in der Seite die Oberfläche wie ein Mensch
  (Fenster „Drucken“, Mieter, Häkchen, Rückfragen); `window.print()` wird abgefangen, gedruckt wird
  danach mit dem Zustand, den die Seite gesetzt hat. Safari: [safari-print/main.swift](../../scripts/safari-print/main.swift)
  (`swiftc`, ohne Xcode-Projekt), WKWebView und `NSPrintOperation` mit Disposition „save“, A4, ohne
  Hintergründe wie Safaris Vorgabe; die Ränder der Seiteneinstellung ändern nichts, `@page { margin }`
  gilt. Vergleich: Chromium mit `page.pdf()` auf demselben Rechner. pdf.js prüft Seitenzahl gleich
  Chromium, A4, jede Mieterabrechnung auf neuer Seite (Anrede bzw. Zeile „Mieter“, darüber kein Betrag),
  „Seite x von y“ (nur ein Mieter ohne Briefpapier) und Fußvermerk als unterste Zeile jeder Seite außer
  der Briefseite, kein Text außerhalb 25 bis 190 mm und 5 mm vom oberen Rand, kein Text der Oberfläche,
  keine Fehler oder `console.error` der Seite. Bericht `bericht.md` in der Zusammenfassung, PDFs und
  Seitenbilder als Artefakt. Exit 1 heißt Befunde (der Workflow meldet sie vorerst als Warnung und
  bleibt grün, aber nur, wenn `bericht.md` mindestens einen nennt), Exit 2 ein gescheiterter Lauf
  (rot; auch ein kaputter Import, eine PDF ohne Seite oder ein Bestand ohne Mieter).
  Lokal ohne Mac: `--engines chromium`; `--evaluate` wertet vorhandene PDFs neu aus. **Was in WebKit gilt** (Safari 26.6.2,
  nachgemessen an Testseiten und im Lauf, #286): keine Randfelder von `@page`, also keine Seitenzahl (erwartet);
  `thead`/`tfoot` und fest positionierte Elemente nicht je Seite wiederholt, also der Fußvermerk einmal am Ende jeder
  Aufstellung (erwartet) und ohne wiederholten Tabellenkopf weniger Seiten als Chromium (erwartet, wenn dieselben
  Beträge und derselbe Text ohne Tabellenköpfe, Fußvermerk und Seitenzahl dastehen); die Ränder der ersten Seite (auch
  `@page :first`) für alle Seiten, deshalb druckt Safari ohne Briefpapier, mit Hinweis auf der Seite und im Fenster
  „Drucken“ (erwartet und geprüft, `canPagePaper` in client/src/letterDesignView.ts); `box-decoration-break: clone`
  nur mit Präfix und nicht über Druckseiten. Die Erkennung prüft nur, ob es die Eigenschaft ohne Präfix gibt: Führt
  WebKit sie ein, meldet der Workflow „Briefpapier gedruckt“, und es ist neu zu messen, ob die Ränder je Seite wirken. `break-inside: avoid` an `tr` beachtet WebKit nicht (eine mehrzeilige Zeile der Kostentabelle
  kann ihre letzte Zeile auf die nächste Seite schieben; dieselbe Angabe an einem Block je Zelle trennt die Zellen
  voneinander, das war schlechter, offen). Der Maßstab: WebKit legt die Druckseite 1,25-mal so breit an, wie sie in Punkt
  misst (`printingMinimumShrinkFactor` in WebCore/page/PrintContext.h), und verkleinert auf die Breite des Inhalts;
  ohne breiten Inhalt druckte es rund 7 % größer, mit der überlangen E-Mail 3 %. Das ist Safari selbst, nicht der
  Aufbau (die Ränder und `scalingFactor` von NSPrintInfo ändern nichts, Safari druckt über denselben Weg); behoben
  mit `body { width: 186mm }` im Druck, nur ohne `box-decoration-break: clone` (Klasse `print-fixed-width`, client/src/letter.css; in Chromium und
  Firefox schaltete die feste Breite die Skalierung des Druckdialogs ab). Erwartetes steht im Bericht unter „Erwartet“, nicht
  als Befund. **Von Hand bleibt**: ein Blick auf die Seitenbilder (Überdrucken, Bilder, Linien prüft
  die Auswertung nicht) und gelegentlich „Als PDF sichern“ im echten Safari als Gegenprobe, denn der
  Lauf druckt über WKWebView, nicht über Safaris Menü.

- **[print-width-check.mjs](../../scripts/print-width-check.mjs)** (#647, Schritt „Druckbreite prüfen“ in ci.yml, bei jedem PR auf
  Node 24): **Nichts im Druck darf breiter werden als die Seite** (A4 mit 12 mm Rand, 186 mm). Ist ein Element breiter,
  verkleinern Chromium (auch Programmfenster und `printToPDF`), Firefox und Safari das ganze Dokument mit einem Faktor,
  und im Anschreiben stehen Fußzeile, Falz- und Lochmarken zu hoch (#647: Spaltenkopf „Gesamtkosten bzw. Anteil an der
  Gemeinschaft“ mit `nowrap`, Druck auf rund 80 %). Abschalten lässt sich das nicht, abschneiden ließe Beträge
  verschwinden. Der Lauf nimmt den Beispielbestand plus Heizanlage und Extremwerte (Wort von 68 Zeichen ohne
  Trennstelle als Beschreibung und Leistung nach § 35a und im eigenen Schlusssatz des Anschreibens, Beträge in
  Millionenhöhe, lange E-Mail im Kontakt). **Fälle**: die Seite Abrechnung wie Strg+P für Lindenweg, Eigentumswohnung
  (mit `external`), Ulmenweg 7 (eigene Heizkostenabrechnung mit Brennstoff und Vorrat), Birkenweg 2 (Messdienst mit
  CO₂-Aufteilung) und Lindenweg mit Logo und Briefpapier (dann druckt die Seite ohne Rand, erlaubt ist die ganze
  Seitenbreite), dazu jede andere Druckansicht aus [print-width-views.mjs](../../scripts/print-width-views.mjs): Ableseformular,
  Kaution, Auszug des Mietkontos und Zahlungserinnerung (#696; die Erinnerung läuft mit ihrem freien Zusatz über mehrere
  Seiten und ein zweites Mal mit Briefpapier, `mietkonto-erinnerung-briefpapier`; der volle Auszug des laufenden Jahres,
  `mietkonto-auszug-laufend` und `mietkonto-auszug-briefpapier`, hält Summen, Gruß und Unterschrift auf einer Seite, `together`), Ratenvereinbarung mit 24 Raten (#988, Familie Yilmaz, damit die Fälle des Mietkontos ihren Rückstand ungestundet sehen), monatliche Information, CO₂-Blatt, E-Rechnung, getrennte Heizkostenabrechnung (Weg d), Ableseergebnis, Steuer.
  Die Mieterhöhung läuft dazu ein zweites Mal mit Briefpapier (`mieterhoehung-briefpapier`, Ränder oben 42 und unten
  38 mm): Das Schreiben hat mehrere Seiten, und auf jeder steht aller Text zwischen den Rändern (`band`; rot am Stand
  davor: Seite 1 bis 294,5 mm, Seite 2 ab 4 mm).
  Deren `setup` legt eigene Objekte an („Ulmenweg 7“, „Erlenstraße 9“), damit die Abrechnung der beiden Objekte des
  Beispielbestands gleich bleibt; `open` bedient die Oberfläche bis `window.print()` (allein aufrufbar: `node scripts/print-width-views.mjs --only <name>`). Je
  Fall zwei Prüfungen: im Medium print bei einem Fenster so breit wie der Satzspiegel (bei einem Fall `landscape`, A4 quer
  über `pageCss`, 273 mm wie in der Notbremse; vorher maß der Lauf auch dort gegen 186 mm) ragt kein sichtbares Element hinaus
  (gemessen mit `scrollWidth`, denn Text, der aus einem Absatz ragt, macht dessen Box nicht breiter; Befund mit Klasse und
  Text) und keine Tabellenzelle ist schmaler als ihr Inhalt (#791: bei fester Spaltenbreite ragte die Kopfzelle
  „Vorauszahlungen“ in „Ergebnis je Mieter“ in die nächste Spalte, ohne die Seite breiter zu machen), in jeder Engine aus `--engines` (Vorgabe Chromium; geprüft mit Firefox und WebKit; in Firefox druckt die Seite
  ohne Rand mit 12 mm Innenabstand an body, #735, dort ist das Fenster so breit wie die Seite und erlaubt, was vor dem
  Abstand rechts endet, `printArea`); und in der PDF aus Chromium ist
  jede Seite A4, auf jeder Seite mit Anschreiben steht der Betreff (fehlt er als eigenes Textstück, ist das ein Befund) bei 98,46 mm und, wo gedruckt, die Fußzeile ab 275 mm.
  Dazu (#691) bricht die lange E-Mail im Informationsblock nur nach „@“, vor einem Punkt oder nach einem Bindestrich um
  (`mailBreaks`; rot davor: „…wegen|er-musterstadt@…“), und mit Briefpapier liegt jedes Bild über die ganze Blattbreite
  auf jeder Seite bei 0 bis 297 mm (`readImages` verfolgt die Matrix der Bilder in der PDF; rot davor: Seite nach dem
  Anschreiben 3,2 bis 300,3 mm), das Logo zwischen dem Rand oben und 50 mm (`logoTop`; rot davor: 15,1 bis 34,4 mm bei
  Rand 25 mm). Der Fall `abrechnung-briefpapier` hat deshalb 25 mm Rand oben. Lässt der Rand dem Logo keinen Platz
  (`noLogo`, Fall `kaution-briefpapier` mit 45 mm), steht außer dem Briefpapier kein Bild auf einer Seite (rot davor:
  ein Fleck von 2,9 × 9,8 mm bei 45,0 bis 47,9 mm). Der Fall `abrechnung-briefpapier-ohne-anschreiben` druckt mit
  Briefpapier ohne Anschreiben (rot davor: Papier der Folgeseiten auf Seite 1 bei 59,5 bis 356,7 mm, Rest auf Seite 2;
  danach noch 3,2 bis 300,3 mm, bis der Rahmen auch um den Abstand des Kopfs zurückrückte).
  **Erst messen, dann `page.pdf()`**: Das löst `afterprint` aus, und Ableseformular und Monatsinformation nehmen dann ihre
  Druckklasse wieder ab. Bericht `bericht.md` und PDFs in `--out`, Exit 1 bei Befunden, 2 bei gescheitertem Lauf.
  Dazu in jedem Fall und jeder Engine `beforeprint`: Die Notbremse (client/src/printFit.ts) darf nichts markieren; im
  Fall `notbremse` steht eine fremde, nicht umbrechende Zeile in der Abrechnung, dort muss sie greifen, danach ragt
  nichts hinaus, und in der PDF stehen Betreff und Fußzeile richtig und jedes Wort der Zeile (rot ohne Notbremse:
  Fußzeile bei 191 mm, 29 Wörter abgeschnitten).
  `--cases` nimmt einzelne Fälle, `--measure` nennt dazu die gemessenen Lagen (jedes Bild mit Briefpapier, erste Textzeile
  je Seite, Zeilen der langen E-Mail) auf der Konsole und im Bericht unter „Gemessen“. Rot nachgewiesen am Stand vor dem Fix (Fußzeile bei 191 mm, Steuer 1110 px mit
  abgeschnittener Spalte „Zuordnung“, CO₂-Blatt 811 px) und gegen jede einzelne Abhilfe (ohne die Regel für Fließtext:
  Betreff bei 77 mm). Abhilfe steht in client/src/letter.css (`@media print`) und softBreak.ts (client/CLAUDE.md,
  „Druckbreite“).

## Messung mit großem Bestand

- **[perf-stock.mjs](../../scripts/perf-stock.mjs)** legt einen erfundenen, reproduzierbaren Bestand an (fester Startwert je
  Stufe, `--size s|m|l`, `--out` ein leerer Wegwerf-Ordner). Stufe **m** ist das Ziel: 5 Objekte, 60 Wohnungen,
  10 Jahre mit Mieterwechseln, rund 3.000 Belege (kleine echte PDFs aus `textPdf`, je Datei eine eigene Prüfsumme),
  22.000 Ablesungen, 1.500 Kostenpositionen, Zahlungen, Ölheizung mit Lieferungen und Vorrat, 100 Auswertungen,
  rund 10.000 Gruppen im Verlauf, abgeschlossene Vorjahre; **s** ein Zehntel, **l** das Dreifache. Alles geht über
  die API eines echten Servers, **nur Ablesungen und Zahlungen** schreibt ein eigener Prozess mit `openDatabase` und
  `insertEntityIn`, während kein Server läuft (über die Route kostete jede ein Lesen der ganzen Sammlung, und das
  Journal bekäme Zehntausende Gruppen); sie stehen deshalb nicht im Verlauf. Kennungen zufällig, nicht
  `NKA_TEST_IDS=seq` (der Aufbau startet den Server zweimal).
- **[perf-check.mjs](../../scripts/perf-check.mjs)** misst auf Kopien des Bestands: Start, RSS, Größe der Datenbank je Tabelle,
  Antwortzeiten kalt und warm (Median, p95) der Rechen- und Listenrouten, die erste Anfrage nach einem Schreiben
  (je Route nach einer Ablesung und nach einer Kostenposition, #651), Schreiben, Backup und Wiederherstellen
  (das zugleich prüft, dass der Bestand gültig ist), ein `--cpu-prof` der zwei langsamsten Routen und einen
  Chromium-Lauf durch jede Seite (1440 × 900 und 390 × 844, größtes Objekt) mit Zeit bis Inhalt und bis Ruhe,
  DOM-Knoten, API-Größe, Long Tasks, JS-Heap, typischen Aktionen (auch Filter, Rücksprung- und Sicherungsvorschau
  im Verlauf, seit #991 nach dem Öffnen des Reiters „Verlauf“ der Einstellungen) und Fotos. Ergebnis in `<out>/<Stufe>/messung.md`. `--stock <Ordner>` nimmt einen vorhandenen Bestand
  aus perf-stock.mjs (ohne ihn legt das Skript ihn unter `<out>/stock-<Stufe>` an), `--runs`, `--skip-browser`,
  `--skip-build`, `--skip-profile`, `--skip-heavy`. Jeder Server läuft in `try`/`finally` und wird mit SIGTERM, nach
  10 s mit SIGKILL beendet, auch bei Strg+C; NKA_*-Angaben der eigenen Shell gelangen nicht hinein. Nicht in der CI,
  von Hand vor einem Release, **allein auf dem Rechner** (die Antwortzeiten hängen an fremder Last; die Rechenzeit
  des Servers je Aufruf aus `/proc` nicht). **Last**: m braucht grob 1 bis 2 GB Arbeitsspeicher, l ein Mehrfaches
  (perf-stock.mjs bricht l unter 4 GB freiem Speicher ab, außer mit `--force`). Der Belegordner über alle Jahre und
  Objekte läuft zuletzt und kann den Rechner lahmlegen (jedes Vorschaubild startet einen eigenen pdf.js-Worker; Last
  in den Hunderten, Tab-Absturz), bis der Fix für die Belegvorschauen gemergt ist; `--skip-heavy` lässt ihn weg.

## Programmdateien, Pakete, Docker

- **Programmdateien** ([package-binaries.mjs](../../scripts/package-binaries.mjs), `npm run package`): Server und
  Frontend per **Bun `--compile`** zu je einer Datei für Windows, Linux und macOS, je x64 und ARM64
  (`node scripts/package-binaries.mjs win` baut ein Ziel). Bun, weil der Server ESM ist; **keine
  nativen Module** im Server. Das Frontend bettet [embed-client.mjs](../../scripts/embed-client.mjs) ins
  gitignorierte `server/src/embedded-client.js` ein (`with { type: 'file' }`). Erkannt wird der
  Betrieb an `globalThis.Bun`: Daten in `data/` **neben der Programmdatei**, der Browser öffnet sich
  (außer bei `CI`). Wo die Daten liegen, entscheidet `chooseDataDir` (server/src/store.ts).
  Die macOS-Dateien werden auf einem Mac-Runner mit `codesign --sign -` neu signiert (Buns
  Ad-hoc-Signatur beim Cross-Kompilieren war wiederholt ungültig). Bun baut bewusst mit `latest`.
- **Linux-Pakete** (#25, [package-linux.mjs](../../scripts/package-linux.mjs), `npm run package:linux`): `.deb`,
  `.rpm` und Arch je x64 und ARM64 mit **nFPM** nach [../packaging/nfpm.yaml](../../packaging/nfpm.yaml)
  (von der Platte oder als Container). Programm nach `/usr/bin`, dazu
  [mietfuchs.desktop](../../packaging/mietfuchs.desktop) und Symbol. **Ein Systemort** (`/usr`, `/opt`,
  `Program Files`) **führt immer in den Benutzerordner** (`~/.local/share/mietfuchs`, XDG), auch mit
  Schreibrecht (`systemLocation` in server/src/paths.ts, zugleich Betriebsart `package`). Der
  Heimatordner wird erst gesucht, wenn er gebraucht wird (`os.homedir()` wirft in Containern mit
  `--user`). Der Server nennt den Datenordner in der zweiten Zeile.
- **Start aus dem Startmenü** (#45): `Terminal=false` (mit `true` startet ohne Terminalprogramm still
  nichts). Ersatz fürs Konsolenfenster: `POST /api/quit` (Knopf nur bei `STANDALONE`), und ein Start
  auf belegtem Port, auf dem schon Mietfuchs antwortet (`app: 'mietfuchs'` in `/healthz`), endet still
  mit 0. **Der Port wird gebunden, bevor die Datenbank geöffnet wird** (#244), damit ein zweiter Start
  nie unter der laufenden Instanz migriert (Binden statt Nachfragen, keine Sperrdatei). Bis Datenbank
  und Umstieg bereit sind, antwortet nur `/healthz` sofort mit 503 und `status: 'starting'`; wer auf
  den Start wartet, fragt nach 200 oder einem anderen `status`. Bleibt die Antwort aus, fragt der
  zweite Start bis 30 Sekunden. Geprüft auf allen Programmdateien mit
  [second-start.mjs](../../scripts/second-start.mjs) (Exit 0, Datenordner byteweise unverändert); scheitert der Start
  sonst, meldet Linux über `notify-send`. Testgriffe: `NKA_TEST_START_DELAY_MS`, `NKA_RUNTIME=binary`.
  Den Klick im Menü prüft nur eine Probe auf einem echten Desktop.
- **Docker** ([docker.yml](../../.github/workflows/docker.yml), [Dockerfile](../../Dockerfile)): bei
  `v*`-Tags und auf `main` für amd64 und arm64 nach `ghcr.io/speedone/mietfuchs`; an PRs, die
  Dockerfile, Abhängigkeiten oder Workflow ändern, nur Probebau. Die Laufzeitstufe übernimmt `server`,
  `client/dist` **und `shared`** (der Server lädt Laufzeithelfer von dort; ohne den Ordner startet
  das Image nicht, und nur die Prüfung des Images bemerkt es).
- **Vorkomprimierte Programmteile** (#1163, [clientGzip.ts](../../server/src/clientGzip.ts)): `npm run build` legt als letzten
  Schritt neben jede Datei in `client/dist/assets` eine `.gz` ([compress-client.mjs](../../scripts/compress-client.mjs)). Weil
  Docker, Programmdatei und Programmfenster den ganzen Ordner übernehmen, ist sie überall dabei; smoke-test.mjs prüft es an
  jeder Fassung. `gzipAssets` liefert sie aus, wenn der Browser gzip annimmt, sonst bleibt die Antwort wie zuvor (nur `Vary`
  kommt dazu). Vor dem ersten Ausliefern entpackt der Server die `.gz` und vergleicht sie mit der Datei daneben; passt sie
  nicht, geht das Original hinaus. Gemessen in Chromium, gedrosselt auf 2 Mbit/s und 40 ms: erster Start 16,1 s vorher,
  5,1 s nachher (3,9 MB → 1,2 MB übertragen); Neuladen unverändert 0,3 s (304). Kosten: 1,9 MB je Fassung, das
  Linux-Archiv wächst von 85,4 auf 87,3 MB.
  - **Kein Brotli**: noch einmal 22 % kleiner (1,5 statt 1,9 MB), aber Browser bieten es nur über HTTPS an, es bräuchte
    also beide Fassungen, und jeder Bau dauerte rund 12 Sekunden länger.
  - **`/api` bleibt unkomprimiert.** Am großen Messbestand (Stufe m) lädt das Cockpit beim ersten Mal 760 kB, davon 560 kB
    die Abrechnung; gzip machte daraus rund ein Zehntel (rund 3 ms Rechenzeit) und sparte bei 2 Mbit/s knapp 3 Sekunden.
    Unverändertes kommt danach als 304. Dagegen steht: Die Antworten enthalten Eingegebenes neben Vertraulichem (Namen,
    Bankverbindungen, Kopplungscodes), und wer verschlüsselten Verkehr mitliest, kann aus der Länge komprimierter Antworten
    auf den Inhalt schließen (BREACH); `SameSite=Strict` erschwert das nur. Backup, ZIP, Belege und die fortlaufenden
    Zeilen der KI müssten ausgenommen bleiben. Wer es doch angeht, beginnt mit der Abrechnung allein.
  - **Nachladen**: pdf.js samt Worker und pdf-lib sind schon eigene Teile und werden beim ersten Start nicht geladen. Die Seiten
    stecken alle im Hauptskript; auf die Seiten außer dem Cockpit entfallen rund 17 % des Codes vor dem Minifizieren, auf
    Lexikon und Anleitungen weitere 8 %.
- **Node-Versionen**: Docker und Release-Build Node 24, die CI zusätzlich die Untergrenze **24.15**
  aus `engines` (ab 24.12 TypeScript ohne Build stabil, ab 24.15 keine `ExperimentalWarning` von
  `node:sqlite` mehr, die sich nicht sauber unterdrücken lässt). Beim Anheben mitziehen: `engines`
  (samt Lockfile), README-Badge, Dockerfile, ci.yml, release.yml. Dependabot
  ([dependabot.yml](../../.github/dependabot.yml)) hält Actions und npm monatlich aktuell; bei
  Hauptversionen die Changelogs gegen unsere Nutzung prüfen (Express 5: `listen`-Callback auch bei
  Fehlern, `res.sendFile` braucht `root` bei Punkt-Ordnern).

## Microsoft Store

- **MSIX** (#500, [package-msix.mjs](../../scripts/package-msix.mjs), Manifest
  [../packaging/msix/AppxManifest.xml](../../packaging/msix/AppxManifest.xml), Symbole in `packaging/msix/Assets`):
  je Architektur ein `.msix`, zusammen ein `.msixbundle`, unsigniert (der Store signiert). Nur unter Windows
  (makeappx aus dem Windows SDK). **Eingepackt wird das Programmfenster** (#517): der entpackte Ordner aus
  package-desktop.mjs (`dist-desktop/win-unpacked`, `win-arm64-unpacked`), `Executable` im Manifest ist
  `Mietfuchs.exe`, der Befehlsalias heißt weiter `mietfuchs.exe` und zeigt darauf. Der Server liegt darin als Bündel
  in `resources\app.asar` und läuft als utilityProcess von Mietfuchs.exe; eine eigene ausführbare Datei, die ein
  Konsolenfenster öffnen könnte, gibt es nicht mehr. Vor dem Packen prüft `checkWindowFolder` Mietfuchs.exe am PE-Kopf
  (Architektur des Pakets, kein Konsolenfenster), den Server in der asar mit `checkServerArchive` und dass kein offener
  `resources\mietfuchs` mehr daliegt. Identität aus dem Partner Center (`speedone.Mietfuchs`, Store-ID
  `9PMHZ0ZJPZDZ`); `STORE_PACKAGE_NAME` in server/src/paths.ts muss dazu passen.
- **Version**: vier Teile, der erste nicht 0, der vierte immer 0, und der Store nimmt nur höhere an. Deshalb
  `msixVersion`: Hauptversion plus 1 (0.14.2 wird 1.14.2.0), für immer festgelegt.
- **Betriebsart `store`** (server/src/version.ts, erkannt am Paketordner unter `WindowsApps`): kein Update-Abgleich
  mit GitHub, keine Frage danach, Beenden aus der Oberfläche. **Daten in `%USERPROFILE%\Mietfuchs`**, nicht unter
  AppData: Dorthin schreibende Store-Apps lenkt Windows in einen Paketordner um und löscht ihn beim Deinstallieren.
  Abschalten ginge nur mit `unvirtualizedResources`, das Microsoft für Spiele vorsieht; außerhalb von AppData lenkt
  Windows nichts um. Nicht „Dokumente“, weil OneDrive den Ordner oft abgleicht.
- **Im Fenster ist die Betriebsart `store`** (`NKA_STORE` aus `process.windowsStore`, zur Sicherheit auch der Ort): Port 17517 wie das Fenster
  ohne Store, Daten in `%USERPROFILE%\Mietfuchs`. Electrons eigener Ordner (`%LOCALAPPDATA%\mietfuchs-fenster`,
  gemerkter Port, Zugriff aus dem Heimnetz, Protokoll des Servers) liegt dagegen unter AppData und landet umgelenkt in
  `%LOCALAPPDATA%\Packages\speedone.Mietfuchs_…\LocalCache\Local`; das ist gewollt, beim Deinstallieren geht
  nur er verloren.
- **Prüfung** (Job „Store-Paket bauen und prüfen“ in release.yml, bei jedem Lauf): signiert eine Kopie mit einem
  Wegwerf-Zertifikat desselben Herausgebers, installiert sie, startet über den Befehlsalias `mietfuchs.exe` (nur so
  erbt das Fenster `CI` und `NKA_UPDATE_URL` und reicht sie über `serverEnv` an den Server weiter, der Start übers
  Startmenü reicht nichts weiter), Prüfskript auf Port 17517 mit `--mode store`, Fenster und Server laufen aus dem
  Paket (der Server als utilityProcess von Mietfuchs.exe, erkannt an `node.mojom.NodeService` in der Befehlszeile),
  Beenden über `/api/quit` (das Fenster geht mit dem Server), deinstallieren; die Datenbank muss danach noch
  in `%USERPROFILE%\Mietfuchs` liegen. Scheitert etwas, steht das Protokoll des Servers im Log.
- **Einreichen** ([store.yml](../../.github/workflows/store.yml), von release.yml aufgerufen): beim Tag ohne Bindestrich,
  nach dem Anhängen ans Release, nur mit der Repository-Variable `MSSTORE_EINREICHEN = an`.
  [store-submit.mjs](../../scripts/store-submit.mjs) spricht die Submission-API des Partner Centers unmittelbar an: offenen Entwurf
  löschen, neue Einreichung als Kopie der veröffentlichten anlegen, umbauen, ein ZIP mit Paket und
  Bildschirmfotos hochladen, abschicken, auf die Prüfung des Uploads warten. Umgebaut wird nur, was das Skript
  setzt: das `.msixbundle`, die Bildschirmfotos (`SCREENSHOTS`, aus `docs/screenshots`), Beschreibung, Funktionen
  und Suchbegriffe aus [../packaging/msix/store-eintrag.md](../../packaging/msix/store-eintrag.md), „Neuigkeiten in
  dieser Version“ (Version und Link aufs Release) und „nach der Zertifizierung sofort veröffentlichen“. Alles
  andere bleibt, wie es im Partner Center steht, auch Felder, die das Skript nicht kennt. **Texte des Eintrags
  ändert man deshalb in store-eintrag.md**, eine Änderung im Partner Center überschreibt das nächste Release. Im
  Partner Center auch keine Einreichung beginnen („Aktualisieren“): Einen solchen Entwurf darf die API nicht
  löschen, er blockiert die nächste Einreichung, bis er dort von Hand gelöscht ist (so beim Nachreichen von 0.14.0).
  Nicht die Store-CLI (`msstore publish`): Die lädt keine Bilder hoch und legt unter Linux die Zugangsdaten im
  Schlüsselbund ab, den ein Runner nicht hat; daran scheiterte v0.14.0. `--dry-run <Ordner>` liest nur und
  schreibt die umgebaute Einreichung und das ZIP dorthin.
  Scheitert die Einreichung beim Tag, startest du store.yml von Hand mit der Nummer des Release-Laufs; das reicht
  dessen Paket mit Texten und Bildern im Stand von main ein, sofern der Lauf ans Release angehängt hat. Die
  Variable zählt dann nicht. Die **erste Einreichung geht von Hand** im Partner Center (die API aktualisiert nur
  eine veröffentlichte App). Zugang: Entra-Anwendung `mietfuchs-github` (Rolle Manager), Secrets
  `MSSTORE_TENANT_ID`, `MSSTORE_CLIENT_ID`, `MSSTORE_CLIENT_SECRET` (`MSSTORE_SELLER_ID` braucht nur die CLI); das
  Secret läuft ab und wird dann im Partner Center neu erzeugt.

- **Umzug der Daten auch im Store** (#517): Die Store-App bietet „Ihre bisherigen Daten übernehmen“ wie das Fenster an.
  Anders als dort **liest sie die Ortsdatei nur** (`%LOCALAPPDATA%\mietfuchs-standorte\standorte.json`; Lesen fällt bei
  MSIX auf den echten Ort durch) und vermerkt den neuen Ort nicht: Unter AppData lenkte Windows das Schreiben einer
  Store-App in ihren Paketordner um, die Programmdatei sähe es nie. Geschrieben wird nur in den Datenordner
  `%USERPROFILE%\Mietfuchs` (nicht umgelenkt) und der Vermerk in den alten Ordner. Liegt der alte Ordner selbst unter
  AppData (Ausweichort `%LOCALAPPDATA%\Mietfuchs` der Programmdatei), landete der Vermerk umgelenkt im Paket; dieser Fall
  ist bekannt und hingenommen. Geprüft in „Store-Paket bauen und prüfen“: Nach der ersten Prüfung wird der Bestand zum
  Ordner einer alten Programmdatei unter `Downloads\mietfuchs-alt`, die Ortsdatei nennt ihn, die Store-App (mit
  `NKA_TEST_HOME` auf dem Benutzerordner des Runners) übernimmt; danach Daten in `%USERPROFILE%\Mietfuchs`, Vermerk im
  alten Ordner, Ortsdatei unverändert. Nachgestellt in api-umzug.test.ts mit `NKA_TEST_STORE=1`.

## Release

- [release.yml](../../.github/workflows/release.yml) baut beim `v*`-Tag alle Ziele und hängt sie an:
  macOS als Zip, Linux als tar.gz (Ausführungsbit), Windows roh. **Die Namen der x64-Dateien bleiben
  fest**, der Update-Hinweis älterer Versionen sucht sie. Dazu das Programmfenster (#517):
  `Mietfuchs-Setup-<Version>.exe`, `Mietfuchs-<Version>-apple-silicon.dmg` und `-intel.dmg`. Die
  Programmdateien für Windows und macOS bleiben daneben als Brücke (geplant bis 0.17, #517) für alle, die
  ohne Installation arbeiten; Macs vor macOS 13 starten auch sie nicht (Bun verlangt macOS 13). Die Daten neben einer Programmdatei holt das
  Fenster beim ersten Start selbst (Umzug, server/src/CLAUDE.md); laufen beide auf demselben Ordner,
  startet das zweite nicht (Lauf-Datei, server/src/CLAUDE.md, „Zwei Mietfuchs auf demselben Datenordner“).
- **Prüfsummen und Herkunftsnachweis**: Der Job „Ans Release anhängen“ bildet nach dem Signieren von `latest.yml`
  `SHA256SUMS.txt` über genau die Dateien, die er anhängt (dieselben Muster, Test in workflow-store.test.ts), hängt sie
  mit an und erzeugt mit `actions/attest` den Herkunftsnachweis über dieselbe Liste. **Releases sind im Repo unveränderlich**:
  Alles geht an einen Entwurf (auch `latest.yml`), dann der Nachweis, zuletzt „Release veröffentlichen“; danach nimmt
  GitHub keine Datei mehr an (so fehlten an v0.15.0 `latest.yml` und der Nachweis). Wer eine Datei ans Release
  hinzufügt, trägt ihr Muster in beide Listen ein.
- **VirusTotal vor dem Anhängen** ([virustotal-check.mjs](../../scripts/virustotal-check.mjs), Secret `VT_API_KEY`): Server des Fensters,
  Installer und beide Abbilder. Meldet ein Scanner „malicious“, bricht der Job ab, ohne Entwurf; ohne Secret oder bei
  einem Ausfall nur eine Warnung. Anlass: v0.15.1 hielten acht Scanner `server.mjs` für einen Loader, weil es
  `child_process` gleich oben importierte; der Bündler bricht seither ab, wenn das wieder vorkommt (`loaderLikeImports`).
- **Installationspaket für KI-Programme** ([package-mcp.mjs](../../scripts/package-mcp.mjs), #1245): `mietfuchs-ki.mcpb`, der Adapter
  aus `mcp/` als eine Datei. Der Name ist fest, die Fassung kommt aus der Wurzel-package.json. Gebaut ohne das Werkzeug
  `mcpb`, denn es bringt Pakete mit offenen Schwachstellen mit (`tmp`, altes `zod`); Manifest nach Fassung 0.3 seiner
  Beschreibung. `ajv` aus dem SDK ersetzt der Bau durch einen Stummel: Der Adapter braucht es nicht, und es erzeugt Code zur
  Laufzeit. release.yml prüft das fertige Paket gegen den echten Server und startet es unter Windows, macOS und Linux mit
  Node 20 und 24. In einem KI-Programm selbst prüft es niemand automatisch: vor dem Release von Hand.
- **Alte Fassungen für den Praxislauf** liegen im Zwischenspeicher von main ([alte-fassungen.yml](../../.github/workflows/alte-fassungen.yml),
  täglich, `--nur-laden`), denn Pull Requests teilen ihren Speicher nicht, und jeder Download von den Releases zählt
  auf der Website mit. Kommt eine Fassung dazu, Schlüssel in beiden Workflows und `VERSIONS` im Skript zusammen ändern.
- **Bei jeder Nebenversion kommt ein Eintrag in `RELEASE_STEPS`** ([server/src/db/releaseSteps.ts](../../server/src/db/releaseSteps.ts),
  `{ version: 'x.y.0', steps: <Zahl der Dateien server/drizzle/*.sql> }`, #318): Daraus nennt der Verlauf die Sicherung
  „Vor dem Update auf Version …“. Beim Tag prüft es der Schritt „Rechtsregister geprüft?“ in release.yml
  (`MIETFUCHS_RELEASE=1`, Test „Release: RELEASE_STEPS nennt die Schritte dieser Version“ in law-release.test.ts); eine
  Patchversion ohne neuen Schritt braucht keinen.
- **Ein Tag mit Bindestrich ist eine Vorabversion** (`v0.8.0-rc.1`) und wird ausdrücklich so
  gekennzeichnet, sonst böte `releases/latest` sie jedem an. Docker vergibt dann von selbst kein
  `latest`.
- **Die Version kommt aus dem Tag** (#166): [set-version.mjs](../../scripts/set-version.mjs) schreibt sie vor dem
  Bauen in die drei package.json samt Lockfiles (in release.yml und docker.yml). Abweichen darf nur
  das Vorab-Suffix, eine andere Basis bricht ab (`parseVersion` aus update.ts). Linux-Pakete tragen
  `0.9.0~rc.2` (Arch `0.9.0rc.2`, `version_schema: semver`), **im Dateinamen steht ein Punkt statt
  „~“**, wie GitHub ihn ohnehin umschriebe.

## Prüfungen der Artefakte

- **[smoke-test.mjs](../../scripts/smoke-test.mjs)** prüft eine laufende Instanz von außen (Oberfläche samt
  Skriptteilen und pdf.js, KI-Auswertung gegen nachgebautes Ollama, Belege, Abrechnung, Backup,
  Wiederherstellen, Datenbank aus `/healthz`, dasselbe `/healthz` über HTTPS auf demselben Port, #528) und braucht
  einen leeren Datenordner. Über HTTPS vertraut er nur dem Zertifikat der Instanz (`ca`, keine abgeschaltete Prüfung),
  gelesen aus `--cert-file`, `--data-dir` oder neben dem Einrichtungscode (`--code-file`, `--code-command` mit
  `tls/mietfuchs.crt` statt `einrichtungscode.txt`); ohne diese Angaben fragt er nur über HTTP. Läuft für jede
  Programmdatei auf ihrem System, in Containern vieler Distributionen (CentOS 7 mit glibc 2.17 bis
  Ubuntu 26.04), fürs Docker-Image und in der CI gegen den Quellcode. Lokal:
  `node scripts/smoke-test.mjs --url http://127.0.0.1:3001 --mode npm`. Den **gelungenen** Umstieg
  prüft er nicht. **Anmeldung** (#528): Lauscht die Instanz im Netz, verlangt der frische Datenordner ein Passwort;
  dann nennt `--code-file <pfad>` die Datei `einrichtungscode.txt` bzw. `--code-command <befehl>` einen Befehl, der den
  Code ausgibt (`docker exec … cat /app/server/data/einrichtungscode.txt`). Das Skript prüft damit die sichere
  Voreinstellung (Einrichtung verlangt, ohne Sitzung 401, Oberfläche frei), legt das Passwort fest und fragt alles
  Weitere mit der Sitzung; ohne beides scheitert es an einer Instanz, die eine Anmeldung verlangt. So in ci.yml (npm
  ohne `NKA_HOST`), docker.yml (`--code-command` in den Container) und release.yml (Programmdateien mit
  `--code-file`, Container der Distributionen und Pakete mit `--code-command`). Server, die Skripte selbst starten
  (demo-stock.mjs, perf-stock.mjs, umstieg-praxislauf.mjs, fenster-umzug-praxislauf.mjs, bundle-vergleich.mjs),
  lauschen mit `NKA_HOST=127.0.0.1` ohne Anmeldung, außer wo sie die Anmeldung ausdrücklich prüfen (unten).
- **[umstieg-praxislauf.mjs](../../scripts/umstieg-praxislauf.mjs)** spielt den Umstieg mit echten Servern über
  zwei Starts durch (frischer Rechner, gewachsener Bestand, Altformate, abgelehnter Bestand, Backup
  mit und ohne Datenbank; ein Fall einzeln mit `--nur 6`). **Fall 7** (Archive von vor der Datenbank,
  auf die [MIGRATION.md](../../MIGRATION.md) verweist) startet bewusst in einem **anderen Haus**
  (`bestandAnderesHaus`), sonst blieben die Zusicherungen grün, auch wenn nichts übernommen wurde.
  **Fall 18** legt rohe Zeilen auf den Stand 0076 und prüft den Datenschritt 0077 (Quellen, #455) über
  echte Starts; er wird rot, wenn der Schritt in `DATA_STEPS` fehlt. **Fall 19** (Anmeldung, #528): ein Bestand einer
  frühen Fassung im Netz (`NKA_HOST=0.0.0.0`) bleibt im Übergang offen, mit Pflicht ab 1.0 und Code im Protokoll, auch
  beim zweiten Start ohne `zugang.json`; lokal kein Code; ein neuer Ordner im Netz startet in der Einrichtung; nach dem
  Wiederherstellen auf einem anderen Ordner gilt dessen Anmeldung. Nicht in der CI, sondern von Hand vor jedem Release. Eine unbekannte Fallnummer bricht ab.
  `--slow-ai 320` lässt das Ollama über fünf Minuten schweigen; das läuft im vollen Umfang auf den
  Programmdateien (Linux x64, Windows x64, Apple Silicon) und gegen Node.
- **[fenster-umzug-praxislauf.mjs](../../scripts/fenster-umzug-praxislauf.mjs)** (#517): lädt die Linux-Programmdateien 0.3.1 und
  0.7.1 (db.json), 0.9.0, 0.12.0, 0.13.1 (die Fassung, die die Kompatibilitätszusage nennt, #447) und 0.14.1 von den Releases (höchstens 150 MB, drei Minuten je Datei, drei Versuche,
  zwischengespeichert in `--cache`, nie ins Repo, beim Laufen fest verknüpft statt kopiert), startet jede wie draußen
  aus `Downloads/mietfuchs-<Fassung>/` mit `data/` daneben (HOME im Wegwerf-Ordner, CI, ohne Anzeige), legt den Bestand
  über ihre API an (Backup mit db.json und zwei Belegen, dann eine Zahlung; bis 0.3 legt erst ein Speichern die db.json
  an) und holt Abrechnung 2024, Zahlen und Backup. Dann übernimmt der Server von heute als nachgestelltes Fenster den
  Ordner (Suche, laufende alte Fassung erkennen und beenden, vor 0.7 statt dessen ihr Fenster schließen, übernehmen) und prüft: Abrechnung
  centgenau wie in der alten Fassung **und** wie der Server von heute an Ort und Stelle auf einer Kopie, Zahlen, Belege
  mit Inhalt, Vermerk, alter Ordner sonst byteweise und mit Dateizeit gleich, danach nur lesend. Dann legt die alte
  Fassung, die den Vermerk nicht kennt, noch eine Zahlung an; das Fenster meldet `newer` und übernimmt den neueren Stand
  erst auf Wunsch. Ebenso über das Backup.
  Beide Mietverhältnisse laufen das ganze Jahr, weil Mietfuchs Leerstand seit 0.3 anders rechnet. Job „Umzug ins
  Programmfenster mit alten Fassungen“ in release.yml im vollen Umfang, zweimal: aus den Quellen und mit
  `--bundle <Server-Ordner>` (der Server von heute als `server/server.mjs` aus dem Windows-Bau, Artefakt
  `fenster-server-win`, mit dem Node des Runners gestartet; Altformate und Migrationen kommen dann aus dem Bündel).
  `--nur 0.3.1` für eine Fassung, `--out` für den Bericht. Lokal rund dreieinhalb Minuten je Durchgang, die
  Programmdateien belegen im Cache rund 500 MB. Nur unter Linux.
- **[altbestand-fixture.mjs](../../scripts/altbestand-fixture.mjs)** (#447, Kompatibilitätszusage): hält den Bestand einer
  veröffentlichten Version als Fixture fest, **ohne Netz und ohne Programmdatei**: `git archive <Tag>` legt Server,
  shared/ und Skripte der Version in einen Wegwerf-Ordner (mit den `node_modules` von heute, geprüft mit v0.13.1 und
  v0.18.1), ihr Server startet mit `NKA_TEST_IDS=seq` und festem `NKA_TEST_TODAY`, ihr eigener Beispielbestand
  (`seed` aus ihrem demo-stock.mjs) entsteht über ihre API, die Abrechnung des Hauses wird abgeschlossen. Nach
  `server/test/fixtures/releases/<Version>/` gehen `backup.zip` (ihr `/api/backup`) und `expected.json` (Abrechnung,
  Verbrauch, Mietkonto, Steuer je Objekt, wie die Version sie ausrechnet, dazu Einstellungen, Objekt, Wohnungen und
  Mietverhältnisse). Zwei Tests lesen den Ordner: [api-altbestand.test.ts](../../server/test/api-altbestand.test.ts)
  spielt das Backup in den Server von heute ein und verlangt jeden damaligen Wert wieder („alt in neu“, neue Felder
  dürfen dazukommen; bewusste Änderungen stehen mit Grund in `KNOWN`), und
  client/src/pages/Abrechnung.nachdruck.test.tsx druckt den eingefrorenen Abschluss mit der Oberfläche von heute und
  vergleicht den Text mit `nachdruck.txt`. **Eine Fixture wird einmal erzeugt und nie erneuert** (das Skript weigert
  sich); zu jeder Nebenversion kommt beim Release ein Ordner dazu: `node scripts/altbestand-fixture.mjs --tag v1.0.0
  --port <frei>`, dann `NACHDRUCK=diff npm --prefix client test -- nachdruck` und `nachdruck.actual.txt` als
  `nachdruck.txt` übernehmen, dazu die Erwartungen der neuen eingefrorenen Stände in
  server/test/fixtures/frozen-leser.json (`FROZEN_LESER=diff`, nur neue Schlüssel übernehmen). **Zweiter Bestand** `--stock heizung` (#759, ab v0.19.0, Ordner `<Version>+heizung`):
  statt des Beispielbestands der aus [altbestand-heizung.mjs](../../scripts/altbestand-heizung.mjs), über die API der Version
  (Vorlagen `ensureUlmenweg` und „heizkostenabrechnung“ aus print-width-views.mjs und der Ölkessel aus perf-stock.mjs in
  der Fassung des Tags): „Ulmenhof 7“ mit Öl, eigener Heizkostenabrechnung (Wärmezähler, fernablesbar), Lieferungen,
  Vorrat mit Anfangs- und Endbestand, Betriebsstrom als Abzug, CO₂-Aufteilung und selbst bewohnter Wohnung, das
  Vorjahr abgeschlossen, wieder geöffnet, berichtigt und erneut abgeschlossen, das Abrechnungsjahr offen (liest Vorrat,
  Abzug, Vorauszahlungen und den Eigenanteil einer im Folgejahr bezahlten Rechnung aus dem eingefrorenen Vorjahr);
  „Erlenstraße 9“ mit Messdienst, Heizperiode Mai bis April, Weg d, CO₂ mit Abzugszeile und getrennt abgeschlossener
  Heizkostenabrechnung, dazu die Betriebskostenabrechnung des Vorjahrs ohne Heizung abgeschlossen; „Birkenweg 3“ mit Gas
  nach freien Schlüsseln, Jahresrechnungen von Juli bis Juni (Übertrag in die Heizperiode davor, eingefroren) und einer
  stornierten Rechnung; am Ulmenhof eine eigene Heizstaffel, die auch Wasser/Abwasser deckt (Anpassung je Teil im
  Anschreiben); Anschreiben mit Zahlungs-QR-Code. Dieselbe Funktion `seedHeating` legt in server/test/frozen-pfade.test.ts
  den Bestand mit dem Server von heute an (dazu zwei Folgejahre), damit jeder Pfad des Speicherformats gefüllt ist. `expected.json` trägt dazu `stock` und unter `requests` die
  Antworten weiterer Abrufe (Folgejahr, Heizkostenabrechnung, Verlauf), die api-altbestand.test.ts ebenso vergleicht;
  `year` ist dort das abgeschlossene Vorjahr, der Nachdruck stellt die Uhr darauf. Was 0.19.0 nicht konnte: Die
  Schätzhilfe des Betriebsstroms lehnt eine eigene Heizkostenabrechnung ohne zentrales Warmwasser ab, deshalb legt der
  Bestand beide Positionen wie das Kostenformular an. Grenze: Ohne `--stock` ist der Bestand der Beispielbestand der
  Version (Haus und Eigentumswohnung, ohne Heizanlage und ohne abweichenden Zeitraum); der Nachdruck prüft nur die
  Abrechnung des Objekts, nicht die getrennte Heizkostenabrechnung; die alten Programmdateien selbst laufen nur im
  Praxislauf oben. Die Leser des eingefrorenen Stands prüft frozen-leser.test.ts an denselben Backups.
- **[bundle-vergleich.mjs](../../scripts/bundle-vergleich.mjs)** (#517): Rechnet das Bündel des Fensters wie die Quellen? Die Tests
  laufen alle auf den Quellen; was das Bündeln ändern kann (Auflösung einer Abhängigkeit, umgeschriebenes
  `import.meta.url`, eingebettete Migrationen, ein Fehler von rolldown), sähen sie nicht. Das Skript kopiert einen
  Bestand aus perf-stock.mjs (Stufe s, ohne `--stock` legt es ihn an) zweimal, startet `node server/src/index.ts` und
  `node <Server-Ordner>/server/server.mjs` (Arbeitsordner der Server-Ordner) je mit eigenem Wegwerf-Datenordner unter
  `os.tmpdir()`, `CI=1`, `NKA_UPDATE_URL` ins Leere, `NKA_PORT=0`, demselben `NKA_TEST_TODAY` und `NKA_TEST_IDS=seq`
  (ohne NKA_*-Angaben der Shell) und vergleicht für jedes Objekt und jedes Jahr vom Jahr vor der ersten Position bis
  heute Abrechnung, Export als CSV und JSON, Anschreiben, Verbrauch, Mietkonto, Steuer, je Jahr `tax/overview`, die
  Liste der Heizkostenabrechnungen und jede samt Anschreiben: Status, Inhaltstyp und Antwort byteweise, gemeldet mit
  Route, Byte und erstem abweichenden JSON-Pfad. Dann spielen beide dasselbe alte Backup mit db.json ein (`stockZip`
  aus dem Praxislauf, Format 0.2/0.3), Vergleich noch einmal, dann eine getrennte Heizkostenabrechnung (Weg d) über die
  API auf beiden (der Bestand rechnet seine Heizung in der Betriebskostenabrechnung), dritter Vergleich. Je Runde
  eine Mindestzahl von Antworten, und jede muss aus den Quellen mit 200 kommen, sonst rot: Zwei gleiche Fehlerseiten
  sind kein Befund. Ohne `--bundle` bündelt es selbst mit `bundleServer` (Frontend als Attrappe, client/dist nicht
  nötig). Lokal rund 20 Sekunden plus Bestand. **Rot nachgewiesen**: Ein um einen Cent verschobener Saldo im Bündel
  (`st.balanceCents` in einer Kopie von server.mjs) ergab 11 Befunde. Eine geänderte Reihenfolge der Rest-Cents in
  `largestRemainder` blieb grün, die Funktion entscheidet in diesem Bestand nirgends; der Bestand deckt nicht jeden
  Rechenweg ab. Job „Server-Bündel gegen Quellen“ in release.yml **in jedem Prüfumfang**, auf den Server-Ordnern aus
  dem Windows- und dem macOS-Bau (Artefakte `fenster-server-win`, `-mac`): Das Bündel wird mit jedem Release
  ausgeliefert und ändert sich mit jeder Änderung an Server, shared/ oder Abhängigkeiten, eine Abweichung wäre eine
  falsche Zahl in der Abrechnung, und der Job kostet einen Linux-Runner für rund zwei Minuten neben „Programmfenster
  prüfen auf …“, das länger läuft. Im vollen Umfang allein hieße: Ein PR, der eine Abhängigkeit hebt, merkte es erst
  am Mittwoch oder beim Tag.
- **Prüfumfang je Anlass** (#52), entschieden im Job „Prüfumfang festlegen“ in release.yml: **Ein PR
  ohne Label** prüft Tests und Build ([ci.yml](../../.github/workflows/ci.yml)), Bauen und Signieren,
  die sechs Programmdateien ohne lange KI-Antwort, `centos:7` und `ubuntu:26.04`, das `.deb` auf
  Ubuntu 24.04 und das `.rpm` auf Fedora. **Alles** (alle Distributionen und Pakete, ARM64-Container,
  lange KI-Antwort, Browserlauf) läuft beim Tag, mittwochs 4:23 UTC auf `main` (das Netz gegen eine
  fehlerhafte Bun-Fassung; nach 60 Tagen ohne Bewegung schaltet GitHub Zeitpläne ab), von Hand und
  mit dem Label `full-check`. Die Bedingung ist als Ausnahme geschrieben (vollständig außer am PR
  ohne Label), damit ein neuer Auslöser im Zweifel zu breit läuft. Das Programmfenster, der Vergleich
  seines Server-Bündels mit den Quellen und das Store-Paket laufen in jedem Umfang. Am PR läuft release.yml nur,
  wenn er Server, Oberfläche, Programmfenster, Skripte, Paketierung oder die Datei selbst anfasst. **Eine leere
  Matrix erzeugt keinen Job und keinen Fehler**, deshalb bricht „Prüfumfang festlegen“ bei einer
  leeren Liste ab. „Ans Release anhängen“ wartet auf alles, auch auf den Browserlauf. Von Hand und nicht in der CI: der
  [Praxislauf der Kopplung mit Caddy](programmfenster.md#programmfenster-517) einmal vor dem Merge einer Änderung an Kopplung, Proxy oder
  compose.caddy.yml (braucht Docker).

## Vergleichsstände des Rechenkerns

Für den Umbau des Rechenkerns (#1339) liegen zwei Stände des Kerns als je eine erzeugte, gepackte Datei unter
`server/testing/`: `kernBasis.mjs.gz` (der Kern unmittelbar vor dem Umbau) und `kern029.mjs.gz` (v0.29.0, für den
Vergleich beim Update; er rechnet nie an Stelle des Kerns von heute). Beide sind nur für Tests da und kommen in kein
Paket und nicht ins Docker-Image; wie `kern029` für den Prüfbericht des Updates ins Programm kommt, entscheidet der
Schritt, der den Bericht baut.

- **[kernel-bundle.mjs](../../scripts/kernel-bundle.mjs)** erzeugt sie aus Git: `node scripts/kernel-bundle.mjs basis`
  nach jeder Korrektur am Kern, bis der Umbau beginnt (danach bleibt die Datei stehen), `… 029` nie wieder. Gebündelt
  wird mit dem esbuild, das mit drizzle-kit kommt. Die Datenbankschicht und fremde Pakete sind im Bündel Platzhalter;
  welche, steht mit der Prüfsumme des Klartexts in `server/testing/kernelBundles.json`
  ([kernel-bundle.test.ts](../../server/test/kernel-bundle.test.ts)). Gepackt, damit der erzeugte Quelltext nicht in
  Suche, Unterschieden und Codeanalyse steht; [kernelBundles.ts](../../server/testing/kernelBundles.ts) entpackt ihn
  für einen Lauf in einen Wegwerfordner.
- **Der Vergleichslauf** ([kernelCompare.ts](../../server/testing/kernelCompare.ts)) rechnet einen Bestand mit einem
  Stand und mit dem Kern von heute. Gegen `kernBasis` muss alles gleich sein, gegen `kern029` darf nur abweichen, was
  mit Issue, Bedingung und Satz in [kernelDifferences.ts](../../server/testing/kernelDifferences.ts) steht. Feste
  Bestände, die Liste und die Proben, dass der Vergleich Fehler findet:
  [kernel-compare.test.ts](../../server/test/kernel-compare.test.ts). Die 300 Startwerte laufen in acht Dateien
  `kernel-compare-teil1` bis `-teil8.test.ts`, je zwei in jedem der vier Teile der Servertests; der lange Lauf und seine
  Teile stehen im Kopf von [kernelRun.ts](../../server/testing/kernelRun.ts). Ein Startwert schickt mehrere Bestände
  hindurch (`compareCases` in [kernelStocks.ts](../../server/testing/kernelStocks.ts)): den Zufallsbestand dieses Laufs,
  die Bestände der Gegenprobe der Verteilung und reihum einen Erzeuger aus `BRANCH_STOCKS`
  ([branchStocks.ts](../../server/testing/branchStocks.ts)); ein neuer Eintrag dort läuft ohne Änderung mit. Wo sich
  die Verteilung seit 0.29.0 geändert hat, prüft die Liste die Zahlen von heute am unabhängigen Rechner
  ([dayByDay.ts](../../server/testing/dayByDay.ts)). Dazu laufen die Aufrufe, die die vorhandenen Tests am Kern machen
  (`server/test/fixtures/kern/aufrufe.jsonl.gz`), auf beiden Ständen
  ([kernel-compare-aufrufe.test.ts](../../server/test/kernel-compare-aufrufe.test.ts)); ein Aufruf darf ein Modul aus
  `KERNEL_MODULES` nennen (Feld `mod`, die Datei des Moduls). Wie viele Abweichungen jeder Eintrag der Liste deckt, steht je Art von
  Bestand in `server/test/fixtures/kern/gedeckt.json` (neu schreiben mit `KERNEL_COMPARE_UPDATE=1`); ein neuer Erzeuger
  bekommt dort seinen eigenen Abschnitt und verschiebt die übrigen nicht.
- **Abgewandelte Aufrufe** ([kern-abwandeln.test.ts](../../server/test/kern-abwandeln.test.ts),
  [kernelFuzz.ts](../../server/testing/kernelFuzz.ts)): Jeder mitgeschriebene Aufruf wird mit festem Startwert verändert
  (Beträge, Tage, Kennwörter, Felder, Listen), und der Kern von heute muss dasselbe ergeben oder dieselbe Meldung werfen
  wie `kernBasis`, auch bei Eingaben ohne fachlichen Sinn. Abwandlungen, die Zeichen des Kerns erreichen, die sonst
  nichts erreicht, stehen in `server/test/fixtures/kern/abwandlungen.jsonl.gz` und zählen in der Abdeckung mit;
  ebenso Aufrufe aus Zufallstests mit künstlichen Beständen, die die Liste gegen 0.29.0 nicht nachrechnen kann. **Nach
  jedem Schritt des Umbaus der lange Lauf von Hand**: `node scripts/kern-abwandeln.mjs --seed 7 --minuten 30`.
  Erreicht heißt nicht geprüft: Eine Abwandlung kann einen Zweig durchlaufen, ohne dass sein Ergebnis in die Ausgabe
  gelangt; von fünf eingebauten Fehlern fand der Lauf der CI zwei, der lange einen weiteren.
- **[kernel-compare-db.mjs](../../scripts/kernel-compare-db.mjs)** lässt denselben Vergleich auf einer SQLite-Datei
  laufen. Es arbeitet auf einer eigenen Kopie und schreibt einen Bericht für den Vermieter: was verglichen wurde, was
  gleich blieb, was sich mit welchem Grund geändert hat, was ohne Grund abweicht und was dann zu tun ist; ohne Namen,
  mit `--technisch` zusätzlich Stelle und beide Werte. Jedes Ergebnis steht in genau einer Zeile des Berichts; Ende 1
  bei einer Abweichung ohne Grund, Ende 2 mit einem Satz bei einer Datei, die kein Bestand ist. Den Bericht selbst
  prüft [kernel-compare-db.test.ts](../../server/test/kernel-compare-db.test.ts), auch darauf, dass aus einem Bestand
  voller Namen und Kontodaten nichts hinausgeht.
- **Krumm gespeicherte Tage und Monate** (#1363, #1374):
  [kernel-compare-krumm.test.ts](../../server/test/kernel-compare-krumm.test.ts) schreibt einen Bestand krumm (2025-7-1,
  01.07.2025, 30.02., Monat 2025-7, leerer Auszug) und misst den Kern von heute am richtig geschriebenen Ausgang; nur
  dann gilt eine Abweichung gegen 0.29.0 als erklärt. 0.29.0 läuft dort in einem eigenen Prozess mit Frist
  ([kernelChild.ts](../../server/testing/kernelChild.ts)): An einem Einzug ohne führende Null zusammen mit einem
  Zahlungstag in deutscher Schreibweise wird es nicht fertig (`hangs029`). Feste Zahlen gibt es für diese Bestände nicht.
