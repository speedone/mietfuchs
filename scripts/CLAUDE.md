# Betrieb, Pakete und Release

Jeder Server, den ein Skript für eine Prüfung startet, bekommt `NKA_DATA_DIR`, `CI=1` und
`NKA_UPDATE_URL` (siehe Wurzel-CLAUDE.md, Tests).

## Bildschirmfotos und Browserlauf

- **[screenshots.mjs](screenshots.mjs)** (`npm run screenshots`) erzeugt `docs/screenshots/` neu und
  gehört zu jedem Release: baut die Oberfläche (`--skip-build`), startet Server und
  [fake-ollama.mjs](fake-ollama.mjs), legt per API den Beispielbestand aus
  [demo-stock.mjs](demo-stock.mjs) an und fotografiert mit Playwright (1440 × 900, hell). **Der
  Bestand ist erfunden** („Lindenweg 12, 12345 Musterstadt“, Beispiel-IBAN
  `DE02 1203 0000 0000 2020 51`); echte Namen, Adressen oder Belege gehören nie hinein. Steht ein
  Fehler im Bild, bricht das Skript ab; die Bilder trotzdem vor dem Commit ansehen. Dateinamen
  beibehalten, README und docs/funktionsweise.md verlinken sie. Browser einmalig: `npx playwright install chromium`. Dazu
  `muster-hell.png` und `muster-dunkel.png` von der Musterseite (`?muster`, ganze Seite, vom README
  nicht verlinkt, nur zum Vergleich eines Bausteins und deshalb in .gitignore, #792), und das Skript bricht ab, wenn die Tabelle „Auswertung prüfen“ bei 1440 px seitlich
  rollt. `startServer` (demo-stock.mjs) setzt `NKA_TEST_IDS=seq` (server/src/CLAUDE.md): dieselben
  Kennungen in jedem Lauf.
- **[browser-check.mjs](browser-check.mjs)** (`npm run browser-check`): derselbe Bestand plus
  Heizanlage, jede Seite der Navigation in Chromium, Firefox und WebKit, bei 1440 × 900 und
  390 × 844, hell und dunkel. Jeder weitere Reiter einer Seite (#991) wird als eigene Seite `<seite>:<reiter>`
  gemessen (`ausstattung-wartung:geraete`, `einstellungen:verlauf`; `--pages` nimmt diese Kennungen, das Foto heißt mit
  „-“ statt „:“, weil upload-artifact keinen Doppelpunkt annimmt), danach steht wieder der Reiter von vorher. Ebenso jeder Bericht der Seite „Berichte“ (#1128) als `berichte:<Kennung>` (`berichte:costsByUnit`), geöffnet über „Ansehen“ an seiner Kachel und danach mit „← Alle Berichte“ geschlossen; ohne Knopf im Bestand (etwa „alle Objekte“ bei einem) wird er übersprungen, allein verlangt ist das ein Befund. Je Seite: keine Konsolenfehler, keine sichtbare Fehlermeldung, kein
  seitliches Scrollen, kein abgeschnittenes Feld (auch in Seitenfenstern, siehe client/CLAUDE.md),
  axe-core ohne serious/critical. Dazu Bedienproben per Tastatur (Seitenfenster, Monatsfeld,
  Begriff, Sammelmeldung, Beleg zuordnen ohne springenden Knopf, Menüblatt am Handy), axe auch auf
  diesen Zuständen und mit der Regel `target-size` (WCAG 2.5.8, in axe sonst aus). **Zustände nur für den
  Browserlauf** (#584) legt [browser-check-stock.mjs](browser-check-stock.mjs) an, je in einem eigenen Objekt:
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
  [browser-check-axe.json](browser-check-axe.json) mit Grund und Anzahl, nur sinkend (heute leer;
  `--merge` fasst CI-Läufe zusammen). Eingrenzen mit `--engines`, `--views`, `--themes`, `--pages`
  (`--pages -` nur Bedienproben); eine unbekannte Seite, ein Lauf ohne Seite oder eine Seite aus
  nav.ts, die in der Navigation fehlt, ist ein Befund. WebKit braucht unter Linux GTK4, sonst im
  Container `mcr.microsoft.com/playwright:v<Fassung>-noble` (Befehl im Kopf des Skripts). Läuft in
  release.yml je Engine im vollen Prüfumfang. Gedruckt wird dort nicht (WebKit druckt unter Linux in
  Playwright nicht); dafür der Druck in Safari.
- **[safari-print-check.mjs](safari-print-check.mjs)** (#286, Workflow
  [druck-safari.yml](../.github/workflows/druck-safari.yml), nur von Hand, `macos-latest`, nicht in
  release.yml): derselbe Bestand plus Heizanlage, acht Fälle der Seite Abrechnung (Strg+P alle mit und
  ohne Anschreiben, ein Mieter mit Anschreiben, mit Auszug, ohne Anschreiben, mit Hinweis der Datenbank,
  mit Logo, mit Briefpapier). Je Fall bedient ein Skript in der Seite die Oberfläche wie ein Mensch
  (Fenster „Drucken“, Mieter, Häkchen, Rückfragen); `window.print()` wird abgefangen, gedruckt wird
  danach mit dem Zustand, den die Seite gesetzt hat. Safari: [safari-print/main.swift](safari-print/main.swift)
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

- **[print-width-check.mjs](print-width-check.mjs)** (#647, Schritt „Druckbreite prüfen“ in ci.yml, bei jedem PR auf
  Node 24): **Nichts im Druck darf breiter werden als die Seite** (A4 mit 12 mm Rand, 186 mm). Ist ein Element breiter,
  verkleinern Chromium (auch Programmfenster und `printToPDF`), Firefox und Safari das ganze Dokument mit einem Faktor,
  und im Anschreiben stehen Fußzeile, Falz- und Lochmarken zu hoch (#647: Spaltenkopf „Gesamtkosten bzw. Anteil an der
  Gemeinschaft“ mit `nowrap`, Druck auf rund 80 %). Abschalten lässt sich das nicht, abschneiden ließe Beträge
  verschwinden. Der Lauf nimmt den Beispielbestand plus Heizanlage und Extremwerte (Wort von 68 Zeichen ohne
  Trennstelle als Beschreibung und Leistung nach § 35a und im eigenen Schlusssatz des Anschreibens, Beträge in
  Millionenhöhe, lange E-Mail im Kontakt). **Fälle**: die Seite Abrechnung wie Strg+P für Lindenweg, Eigentumswohnung
  (mit `external`), Ulmenweg 7 (eigene Heizkostenabrechnung mit Brennstoff und Vorrat), Birkenweg 2 (Messdienst mit
  CO₂-Aufteilung) und Lindenweg mit Logo und Briefpapier (dann druckt die Seite ohne Rand, erlaubt ist die ganze
  Seitenbreite), dazu jede andere Druckansicht aus [print-width-views.mjs](print-width-views.mjs): Ableseformular,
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

- **[perf-stock.mjs](perf-stock.mjs)** legt einen erfundenen, reproduzierbaren Bestand an (fester Startwert je
  Stufe, `--size s|m|l`, `--out` ein leerer Wegwerf-Ordner). Stufe **m** ist das Ziel: 5 Objekte, 60 Wohnungen,
  10 Jahre mit Mieterwechseln, rund 3.000 Belege (kleine echte PDFs aus `textPdf`, je Datei eine eigene Prüfsumme),
  22.000 Ablesungen, 1.500 Kostenpositionen, Zahlungen, Ölheizung mit Lieferungen und Vorrat, 100 Auswertungen,
  rund 10.000 Gruppen im Verlauf, abgeschlossene Vorjahre; **s** ein Zehntel, **l** das Dreifache. Alles geht über
  die API eines echten Servers, **nur Ablesungen und Zahlungen** schreibt ein eigener Prozess mit `openDatabase` und
  `insertEntityIn`, während kein Server läuft (über die Route kostete jede ein Lesen der ganzen Sammlung, und das
  Journal bekäme Zehntausende Gruppen); sie stehen deshalb nicht im Verlauf. Kennungen zufällig, nicht
  `NKA_TEST_IDS=seq` (der Aufbau startet den Server zweimal).
- **[perf-check.mjs](perf-check.mjs)** misst auf Kopien des Bestands: Start, RSS, Größe der Datenbank je Tabelle,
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

- **Programmdateien** ([package-binaries.mjs](package-binaries.mjs), `npm run package`): Server und
  Frontend per **Bun `--compile`** zu je einer Datei für Windows, Linux und macOS, je x64 und ARM64
  (`node scripts/package-binaries.mjs win` baut ein Ziel). Bun, weil der Server ESM ist; **keine
  nativen Module** im Server. Das Frontend bettet [embed-client.mjs](embed-client.mjs) ins
  gitignorierte `server/src/embedded-client.js` ein (`with { type: 'file' }`). Erkannt wird der
  Betrieb an `globalThis.Bun`: Daten in `data/` **neben der Programmdatei**, der Browser öffnet sich
  (außer bei `CI`). Wo die Daten liegen, entscheidet `chooseDataDir` (server/src/store.ts).
  Die macOS-Dateien werden auf einem Mac-Runner mit `codesign --sign -` neu signiert (Buns
  Ad-hoc-Signatur beim Cross-Kompilieren war wiederholt ungültig). Bun baut bewusst mit `latest`.
- **Linux-Pakete** (#25, [package-linux.mjs](package-linux.mjs), `npm run package:linux`): `.deb`,
  `.rpm` und Arch je x64 und ARM64 mit **nFPM** nach [../packaging/nfpm.yaml](../packaging/nfpm.yaml)
  (von der Platte oder als Container). Programm nach `/usr/bin`, dazu
  [mietfuchs.desktop](../packaging/mietfuchs.desktop) und Symbol. **Ein Systemort** (`/usr`, `/opt`,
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
  [second-start.mjs](second-start.mjs) (Exit 0, Datenordner byteweise unverändert); scheitert der Start
  sonst, meldet Linux über `notify-send`. Testgriffe: `NKA_TEST_START_DELAY_MS`, `NKA_RUNTIME=binary`.
  Den Klick im Menü prüft nur eine Probe auf einem echten Desktop.
- **Docker** ([docker.yml](../.github/workflows/docker.yml), [Dockerfile](../Dockerfile)): bei
  `v*`-Tags und auf `main` für amd64 und arm64 nach `ghcr.io/speedone/mietfuchs`; an PRs, die
  Dockerfile, Abhängigkeiten oder Workflow ändern, nur Probebau. Die Laufzeitstufe übernimmt `server`,
  `client/dist` **und `shared`** (der Server lädt Laufzeithelfer von dort; ohne den Ordner startet
  das Image nicht, und nur die Prüfung des Images bemerkt es).
- **Node-Versionen**: Docker und Release-Build Node 24, die CI zusätzlich die Untergrenze **24.15**
  aus `engines` (ab 24.12 TypeScript ohne Build stabil, ab 24.15 keine `ExperimentalWarning` von
  `node:sqlite` mehr, die sich nicht sauber unterdrücken lässt). Beim Anheben mitziehen: `engines`
  (samt Lockfile), README-Badge, Dockerfile, ci.yml, release.yml. Dependabot
  ([dependabot.yml](../.github/dependabot.yml)) hält Actions und npm monatlich aktuell; bei
  Hauptversionen die Changelogs gegen unsere Nutzung prüfen (Express 5: `listen`-Callback auch bei
  Fehlern, `res.sendFile` braucht `root` bei Punkt-Ordnern).

## Programmfenster (#517)

- **Mindestversionen:** macOS 13 (Ventura) laut README von Electron 45 („macOS (Ventura and up)“); Electron 44 hat
  macOS 12 verlassen. Wer Electron anhebt, prüft das dort und zieht README, docs/installation.md und Release-Notes nach. Die
  Bun-Programmdatei ist für ältere Macs kein Ausweg: Bun verlangt ebenfalls macOS 13 („Bun requires macOS 13.0 or later“,
  docs/installation.mdx im Bun-Repo).
- **Electron nur als Fenster** ([../desktop/](../desktop/), eigenes Paket mit eigenem Lockfile; `npm install` installiert es
  **nicht** mit, das Docker-Image kennt den Ordner nicht, sondern `npm --prefix desktop install`. Ohne Installation
  überspringt `npm run typecheck` das Fenster mit Hinweis, in der CI ist das ein Fehler): Der Server läuft mit
  **Electrons eigenem Node als `utilityProcess`** (`serviceName` `Mietfuchs-Server`, Ausgabe über Pipes ins
  Protokoll), das Fenster zeigt `http://127.0.0.1:17517`; `node:sqlite` ist dabei (Electron 45.2 bringt Node 24.22).
  Keine Programmdatei des Servers. **Ausgeliefert als Bündel in der `app.asar`**, drei Dateien unter `mietfuchs/` in der
  Anordnung des Repos: `server/server.mjs` (Server, `shared/`, Abhängigkeiten und Migrationen), daneben
  `server/THIRD-PARTY-LICENSES.txt` und `client/dist.pack` (das Frontend als eine Datei,
  [clientPack.ts](../server/src/clientPack.ts)). Das Bündel erkennt sich an `IN_BUNDLE`
  ([bundle.ts](../server/src/bundle.ts), beim Bündeln auf true gesetzt) und nimmt dann Migrationen und Frontend
  daraus statt von der Platte. Aus den Quellen (rund 470 Dateien, Typen abstreifen) kostete der Start ein bis drei
  Sekunden mehr, und die Tausende Dateien aus Quellen und node_modules prüft der Echtzeitschutz unter Windows beim
  Installieren einzeln. **Warum in der asar** (Fund auf einem echten Rechner): Offen unter `resources/mietfuchs`
  stufte die Malware-Prävention eines Virenschutzprogramms mit KI-Erkennung `server.mjs` als Schadcode ein und blockierte es,
  der Start scheiterte mit `EPERM`. Electron empfiehlt beides: „we heavily recommend that you bundle all your code into
  one single file“ ([Performance, 7. Bundle your code](https://www.electronjs.org/docs/latest/tutorial/performance)),
  und die asar „to improve the performance of reading files on platforms like Windows“
  ([Application Distribution](https://www.electronjs.org/docs/latest/tutorial/application-distribution)), „By
  bundling the app we can mitigate issues around long path names on Windows, speed up `require` and conceal your
  source code from cursory inspection“ ([ASAR Archives](https://www.electronjs.org/docs/latest/tutorial/asar-archives)).
  Nicht entpacken (`asarUnpack`): Was Electron in temporäre Dateien auslagert, kann laut derselben Seite Virenscanner
  auslösen; `fs.open` liefert für Einträge der asar echte Deskriptoren ohne Kopie, so liest `clientPack.ts` das
  Frontend direkt. Zu `utilityProcess.fork` aus der asar und zu ESM in der asar sagt die Doku nichts
  ([utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process), [ESM](https://www.electronjs.org/docs/latest/tutorial/esm));
  geprüft mit Electron 45: Der utilityProcess lädt `app.asar/mietfuchs/server/server.mjs` als ESM und liest
  `dist.pack` mit `openSync`/`readSync` aus dem Archiv, unter Linux (xvfb-run) und in der CI gepackt mit allen Fuses
  unter Windows und macOS. Der Arbeitsordner ist `resources`, ein Archiv kann keiner sein. Die Prüfung der Integrität
  ([ASAR Integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), Windows ab Electron 30, macOS)
  deckt den Server so mit ab: Electron prüft beim Lesen einer Datei aus dem Archiv ihre Prüfsumme und beendet sich bei
  Abweichung (`validateBufferIntegrity` in Electrons asar-fs-wrapper). **Blockiert ein Virenschutz trotzdem eine
  Datei** (`EPERM`, `EACCES`, `ENOENT` auf einer Datei unter dem Programmordner), sagt der Dialog das gesiezt mit der
  Datei auf der Platte (die `app.asar`, nicht der Eintrag darin) und was zu tun ist, die technische Meldung klein
  darunter (`findBlockedFile`, `blockedFileIn`, `startFailure` in server.js). Erst werden die Dateien selbst geprüft,
  dann die Ausgabe: Bei einem Fehler im Lesen aus der asar druckt Node erst eine Zeile von Electrons eigenem
  Quelltext, rund 8 KB, und die eigentliche Meldung kam unter Linux danach nicht mehr an. Sperrt der Virenschutz die
  `app.asar` selbst, startet schon das Fenster nicht (main.js liegt darin); dafür gibt es keine eigene Meldung.
  **Beim Entwickeln** (`npm run desktop`) läuft der Server aus den Quellen im Repo, ohne
  Bauschritt, mit `NKA_DATA_DIR` auf server/data. [main.js](../desktop/src/main.js) setzt zusammen, was
  [server.js](../desktop/src/server.js) ohne Electron prüfbar hält (Modul, Umgebung, Port, Startzeile, Links;
  desktop/test). Code bleibt JavaScript, geprüft mit `checkJs` über
  `npm run typecheck` ([typecheck-desktop.mjs](typecheck-desktop.mjs)); die Tests in desktop/test brauchen keine
  Installation und laufen mit `npm test`. Electron lädt seine Datei nicht beim Installieren (seit 42), sondern beim ersten
  `npm run desktop` bzw. mit `npx --prefix desktop install-electron`; npm 11 führt Installskripte nur mit Freigabe in
  `allowScripts` aus (desktop/.npmrc, electron-winstaller bleibt aus).
- **Server im Fenster** (Betriebsart `desktop`, aus dem Store `store`): Das Fenster setzt `NKA_DESKTOP=1`, aus dem Store
  zusätzlich `NKA_STORE=1` (`process.windowsStore`). Der Server glaubt das nur im utilityProcess (`process.parentPort`,
  `inWindow` in server/src/version.ts), sonst hielten sich Dev-Server oder Container mit geerbter Angabe für das Fenster;
  den Store erkennt er zur Sicherheit auch am Paketordner. Das Protokoll nennt in der ersten Zeile, was das Fenster
  sah (Electron, Node, Store ja/nein). Er lauscht
  nur auf 127.0.0.1 (`NKA_HOST`), außer mit Zugriff aus dem Heimnetz (unten), öffnet keinen Browser, Daten im Benutzerordner (Windows `%USERPROFILE%\Mietfuchs`
  wie der Store, macOS `~/Library/Application Support/Mietfuchs`), nie im Installationsordner (`chooseDataDir` entscheidet das vor `packaged`, das an Bun hängt). **Mit dem Fenster
  endet der utilityProcess**, auch nach einem Absturz oder beim Abmelden unter Windows (kein SIGTERM); es bleibt keine
  Waise, die Port und Datenbank hält, geprüft unter Windows und macOS (desktop-check.mjs, Schritt 5, auch über die PID).
  Die Standardeingabe eines utilityProcess ist immer leer und endet sofort; an ihr hängt nichts mehr. Beenden aus dem
  Fenster erst über `/api/quit` (die Schreibschlange läuft leer), ohne Adresse die Nachricht `quit` über `parentPort`.
  **Jedes weitere `before-quit` während des Beendens wird aufgehalten** (`quitDecision` in server.js, erst `app.exit`
  beendet): Das Schließen des Fensters ruft `app.quit` zweimal (`closed`, `window-all-closed`), und der zweite ließ
  Electron bisher sofort enden, mit ihm den Server mitten im Leerlaufen (gefunden an #549 mit `fenster.log` in
  `mietfuchs-fenster\protokoll`, das Schließen, before-quit, `/api/quit` und das Ende des Servers mit Zeit festhält). Hart beendet
  wird nach acht Sekunden, während des Starts erst nach zehn Minuten (eine Migration soll zu Ende laufen). Servertests
  stellen den utilityProcess mit [fakeUtilityProcess.ts](../server/testing/fakeUtilityProcess.ts) nach (`--import`). Electrons eigener Ordner heißt `mietfuchs-fenster`, damit er sich auf dem Mac nie mit dem Datenordner
  mischt; dort liegen `fenster.json` (gemerkter Port, Zugriff aus dem Heimnetz, die Kopplung mit einem Mietfuchs im Heimnetz) und das Protokoll des Servers.
- **Testgriffe im ausgelieferten Fenster nur mit zwei Schranken** ([testGrips.js](../desktop/src/testGrips.js),
  Durchsicht Daten und Sicherheit): `CI` gleich `1` oder `true` **und** `MIETFUCHS_TESTGRIFFE=1`. Nur dann gelten
  `MIETFUCHS_SERVER_URL` und `MIETFUCHS_UPDATE_FEED` (beide nur über http auf 127.0.0.1 oder ::1), ein eigener Ordner für
  Electron (`MIETFUCHS_TEST_USERDATA`, nur absolut), die Selbstprüfung
  (`MIETFUCHS_SELFTEST_OUT`) und das Auslassen der Frage nach „Programme“ auf dem Mac, und nur dann reicht `serverEnv`
  `CI`, `NKA_TEST_*`, `NKA_ALLOWED_HOSTS` und `NKA_UPDATE_URL` an den Server weiter. Bisher genügte `CI`, das manche
  Entwicklungsumgebung für den ganzen Benutzer setzt, unter Windows auch als `CI=false`: Eine untergeschobene Variable
  hätte Updates von einem fremden Server laden, eine fremde Seite mit der Druckbrücke öffnen, mit `NKA_ALLOWED_HOSTS=*`
  aus einer Docker-Einrichtung die Prüfung von Host und Origin abschalten oder Umzug und Ortsdatei stilllegen können.
  `NKA_DATA_DIR` geht immer weiter (eine Einstellung, kein Testgriff). Beim Entwickeln (`npm run desktop`) gilt alles wie
  bisher. Die Prüfskripte (desktop-check, updater-check, safari-print-check, installer-messung.ps1, der Store-Job in
  release.yml) setzen beide. Im Server zählt `CI` ebenfalls nur mit `1` oder `true` (`ciSet` in server/src/ci.ts):
  Browser beim Start der Programmdatei, Ortsdatei, Suche beim Umzug, `notify-send`. Ein beliebiges `CI` ändert im
  ausgelieferten Fenster damit nichts mehr; was bleibt, steht hinter beiden Schranken.
- **Port 17517** fest, damit Adresse und damit Entwürfe im Browser-Speicher gleich bleiben; antwortet dort ein
  anderes Programm, nimmt das Fenster einen freien und merkt ihn sich. Die Programmdatei ohne Fenster bleibt bei 3001.
- **Sicherheit**: Sandbox, `contextIsolation`, kein Node in der Seite; die Brücke ([preload.cjs](../desktop/src/preload.cjs))
  kennt nur das Drucken samt Speichern als PDF (#967, unten), den Zugriff aus dem Heimnetz, den Ordner-Dialog des Umzugs, die Updates und die Verbindung mit einem Mietfuchs im Heimnetz (unten); alles nimmt der Hauptprozess nur von der eigenen Seite an
  (`linkTarget(event.senderFrame.url, origin) === 'window'`). Navigation und neue Fenster bleiben auf der eigenen Adresse, http, https und mailto gehen ans
  Standardprogramm, alles andere nirgendwohin, Berechtigungen werden abgelehnt. Fuses in desktop/package.json (`build`):
  `runAsNode`, `NODE_OPTIONS` und Inspect aus, Asar-Integrität und `onlyLoadAppFromAsar` an; sein Modul lädt der
  utilityProcess aus derselben asar, die Integrität deckt es also mit ab.
- **Zugriff aus dem Heimnetz**: Karte in den Einstellungen ([NetworkCard.tsx](../client/src/components/NetworkCard.tsx),
  Logik in [desktopNetwork.ts](../client/src/desktopNetwork.ts)), nur wenn `window.mietfuchsDesktop.network` da ist,
  also nie im Browser oder auf dem Handy; der Typ der Brücke steht in client/src/desktop.d.ts. Die Brücke hat `get()`
  und `set(enabled)`, beide ergeben `{ enabled, port, addresses }` (`networkState`, `lanUrls` in server.js: IPv4 der
  äußeren Netzwerkkarten ohne 169.254.x.x). `set` schreibt `network` in fenster.json und startet den Server neu, mit
  `NKA_HOST=0.0.0.0` bzw. `127.0.0.1` und **demselben Port**, damit Origin und Browser-Speicher bleiben; danach lädt
  das Fenster die Seite neu. Ein absichtlich beendeter Server steht in `retired` und löst weder „unerwartet beendet“
  noch `app.quit` aus. Scheitert der Start mit der neuen Adresse, gilt wieder die alte. Beim ersten Einschalten fragt
  unter Windows die Firewall nach Mietfuchs.exe (der Server ist ein Prozess des Fensters); die Karte sagt das. Das Häkchen ist ein Entwurf (#309).
  Solange der Zugriff an ist, steht im Fuß der Seitenleiste ruhig „📶 Im Heimnetz erreichbar“ und führt zur Karte
  ([NetworkHint.tsx](../client/src/components/NetworkHint.tsx), K5; nach dem Speichern meldet die Karte den neuen Stand
  mit `announceNetwork`). Beenden, KI-Schlüssel, Zustimmungen und die Update-Prüfung nimmt der Server dann nur vom
  Rechner selbst an (server/src/CLAUDE.md, „API“). **Beim Einschalten fragt die Karte nach einem Passwort für andere
  Geräte** (#528, `askForPassword` in desktopNetwork.ts: solange keines festgelegt ist und `NKA_AUTH` nichts
  festlegt), festgelegt über den Fensterschlüssel ohne Code, noch vor dem Neustart auf `0.0.0.0`; „Ohne Passwort im
  Heimnetz?“ mit Rückfrage ergibt den Zustand `off`. War der Zugriff schon vor 0.17 an, gilt der Übergang
  (server/src/CLAUDE.md, „Anmeldung“).
- **Fensterschlüssel** (#528): main.js erzeugt je Start des Servers 32 Zufallsbytes (`windowKey`) und reicht sie über
  `serverEnv` als `NKA_WINDOW_KEY` (eine geerbte Angabe gilt nie). Die Seite bekommt die Kopfzeile
  `X-Mietfuchs-Window` über `session.defaultSession.webRequest.onBeforeSendHeaders`, gefiltert auf den eigenen
  Ursprung und im Rückruf noch einmal geprüft (`attachWindowKey`, nach jedem Setzen von `origin`); Abrufe des
  Hauptprozesses (`/api/quit`, `/api/settings`) gehen über `serverFetch`. „Im Browser öffnen“ und ein Server von außen
  (`MIETFUCHS_SERVER_URL`) haben keinen Schlüssel. Damit gilt das Fenster auch mit Passwort im Heimnetz als
  angemeldet; der Server nimmt ihn nur im Fenster und nur über 127.0.0.1 an. Die Selbstprüfung schreibt die Antwort
  von `/api/auth` aus der Seite nach fenster.json (`access`), desktop-check.mjs verlangt `window: true` dort und
  `window: false` für einen Abruf von außen.
- **Mietfuchs im Heimnetz** (#528, Schritt 2, Entwurf docs/superpowers/specs/2026-11-09-kopplung-fenster-design.md):
  Das Fenster koppelt sich mit einem Mietfuchs auf NAS, Raspberry Pi oder in Docker ([pairing.js](../desktop/src/pairing.js),
  ohne Electron geprüft in desktop/test/pairing.test.js gegen einen echten Server). Karte „Mietfuchs im Heimnetz“
  ([RemoteCard.tsx](../client/src/components/RemoteCard.tsx), Logik in [desktopRemote.ts](../client/src/desktopRemote.ts))
  nur im Fenster; der Code kommt vom Server (Einstellungen → Anmeldung, PairingSection.tsx). `fenster.json` (0600)
  merkt `remote: { origin, trust, certSha256, deviceId, deviceKey, version }` ohne `safeStorage` (der Schlüsselbund des Macs
  fragte nach jedem Update erneut). Verbunden startet das Fenster keinen eigenen Server; `setCertificateVerifyProc`
  nimmt für den Host nur das gemerkte Zertifikat (`pinDecision`, je Host, Electron nennt keinen Port), der
  Geräteschlüssel geht nur an `${origin}/*` (`attachWindowKey`). Die Brücke ist eingeschränkt ([bridgePolicy.js](../desktop/src/bridgePolicy.js):
  Drucken, Speichern als PDF, Updates, `remote.get`, `remote.disconnect`), die Zustimmung zu Updates kommt aus den Einstellungen des
  Servers, „Im Browser öffnen“ öffnet die http-Adresse. Lädt die Seite nicht (nicht erreichbar, anderes Zertifikat,
  Schlüssel abgelehnt), fragt eine Rückfrage des Systems nach „Erneut versuchen“, „Verbindung trennen“ oder „Beenden“
  (Grund aus `loadFailure` in pairing.js; fehlten dem Rechner nur kurz Mittel, -12 oder -176 = WSAENOBUFS, lädt das
  Fenster vorher einmal still neu, sonst hieße ein geändertes Zertifikat „nicht erreichbar“);
  vorher holt `surfaceWindow` (server.js) das Fenster aus Dock oder Taskleiste und zeigt es. **Zwei Vertrauensarten**
  (Entwurf docs/superpowers/specs/2026-11-09-kopplung-proxy-design.md): `pinned` direkt mit dem Port von Mietfuchs
  oder über einen Proxy, der dessen Zertifikat ausliefert (das Fenster pinnt es), `system` über einen Proxy mit einem
  Zertifikat, dem der Speicher des Systems traut (Let's Encrypt, installiertes Stammzertifikat von Caddy); dann
  prüfen Chromium (`setCertificateVerifyProc` gibt `-3`) und `remoteFetch` Kette und Namen bei jeder Verbindung, und
  ein abgelehntes Zertifikat (`did-fail-load` -200 bis -299) ergibt die Rückfrage mit Grund `untrusted`. Ein
  `remote` ohne `trust` (Entwicklungsstände) gilt als `pinned`. **Testgriff `MIETFUCHS_TEST_CA`** (`testCa` in
  testGrips.js, hinter beiden Schranken, absoluter Pfad, nur ein CA-Zertifikat): Das Fenster behandelt diese CA wie
  eine des Systems (`trustAnchors` für Node, `issuedBy` im Rückruf von Chromium nur für den gekoppelten Host), weil
  desktop-check kein Stammzertifikat ins System legen kann.
  **Prüfung** in desktop-check.mjs, Schritt 7: Gegenstelle ist der Server aus der `app.asar` des geprüften Fensters
  (`extractAsarFolder` in package-desktop.mjs, gestartet mit dem Node des Runners auf `::`, Passwort über den
  Einrichtungscode), das Fenster koppelt über die Brücke seiner Seite, lädt sie über HTTPS mit Geräteschlüssel,
  bleibt nach einem Neustart verbunden, und Trennen startet den eigenen Server. Dazu die Kopfzeile unter `[::1]` und
  `localhost` (Filter von `onBeforeSendHeaders`) und ein anderes Zertifikat unter derselben Adresse: `did-fail-load`
  mit einem Fehler außer -3, Rückfrage mit Grund `cert`, das Fenster sichtbar, auch wenn es verborgen oder abgelegt
  war. Gesteuert über die Selbstprüfung (`selftestPlan` in testGrips.js, hinter beiden Schranken):
  `MIETFUCHS_SELFTEST_PAIR` (JSON `{ address, code }`, nur 127.0.0.1, [::1] oder localhost), `…_DISCONNECT=1`,
  `…_QUIT=1`, `…_WINDOW` (`hidden`, `minimized`) und `…_TROUBLE` (`retry`, `disconnect`, `quit`: die Rückfrage
  nicht zeigen, ihren Zustand nach `rueckfrage.json` schreiben und so antworten); Ergebnisse in `kopplung.json`,
  `trennen.json` und `fenster.json` (`origin`, `url`, `remote`), gelesen erst, wenn `JSON.parse` gelingt. Jedes
  Prüffenster bekommt einen eigenen Ordner für Electron (`MIETFUCHS_TEST_USERDATA`, `testUserData` in testGrips.js,
  hinter beiden Schranken, nur ein absoluter Pfad): Die fenster.json eines echten Fensters auf dem Rechner bleibt
  unberührt, und dessen Sperre gegen einen zweiten Start (sie hängt an userData) gilt für die Prüffenster nicht. Wer
  „dasselbe“ Fenster neu startet (zweiter Start in Schritt 3, Neustart nach dem Koppeln), gibt den Ordner weiter.
  **Schritt 7b** (Kopplung über einen Proxy): eine zweite Gegenstelle mit `NKA_TRUST_PROXY=127.0.0.1,::1`, davor
  `startTestProxy` aus server/testing/proxy.ts mit einer Test-CA (`createTestCa`, nach `<out>/proxy-ca.pem`). Das
  Fenster koppelt über `https://localhost:<Port des Proxys>`: ohne `MIETFUCHS_TEST_CA` der Satz mit
  „Stammzertifikat“ und kein `POST /api/auth/pair` am Proxy, mit ihm `trust: 'system'`, `certSha256: null` in
  fenster.json, die Seite über den Proxy mit Geräteschlüssel, Neustart verbunden, Trennen startet den eigenen
  Server. Dazu schreibt das Fenster `systemCa` (Zahl der Zertifikate aus `tls.getCACertificates('system')`), ein
  Beleg, dass Node unter Windows und macOS den Speicher des Systems liest. proxy.ts hängt deshalb an nichts außer
  `selfsigned` (nicht an api.ts); der Job „Programmfenster prüfen auf …“ installiert dafür
  `npm --prefix server ci --omit=dev --ignore-scripts`. Unter Linux gibt es kein Fenster für Nutzer; geprüft wird auf Windows und
  macOS in der CI. Aus den Quellen läuft desktop-check unter Linux mit `xvfb-run` und einem Startskript, das
  `desktop/node_modules/electron/dist/electron --no-sandbox <repo>/desktop` aufruft (`--app`).
- **Praxislauf der Kopplung mit echtem Caddy** ([kopplung-proxy-praxislauf.mjs](kopplung-proxy-praxislauf.mjs),
  braucht Docker, nicht in der CI): baut das Image aus dem Zweig (`mietfuchs:praxis`), startet
  deploy/compose.caddy.yml mit einer Überlagerung in einem Wegwerf-Ordner (Projektname mit Präfix
  `mfpraxis`, Caddy auf `127.0.0.1:18443`) und koppelt mit `pair` aus desktop/src/pairing.js: `tls internal` mit
  `root.crt` als `ca` ergibt `system`, ohne ihn den Satz mit „Stammzertifikat“; ein neu erstellter Caddy gilt nach
  höchstens 5 s wieder; gefälschte Kopfzeilen direkt an den Container `mietfuchs` ergeben 401 und `secure: false`;
  zweiter Lauf mit dem Zertifikat von Mietfuchs (Volume ro) ergibt `pinned`. Räumt mit `down -v` nur sein eigenes
  Projekt auf, auch bei einem Fehler. Einmal vor dem Merge einer Änderung an Kopplung, Proxy oder compose.caddy.yml.
- **Drucken**: `window.print()` druckt in Electron ohne Hintergründe; das Preload leitet es auf `webContents.print`
  mit `printBackground` um. Geprüft mit [safari-print-check.mjs](safari-print-check.mjs) `--engines chromium,electron`
  (unter Linux mit `xvfb-run`): dieselben Fälle im Fenster, Seitenzahl gleich Chromium.
- **Als PDF speichern** (#967, [pdfExport.js](../desktop/src/pdfExport.js), Seite: client/src/pdfExport.ts): Kanal
  `save-pdf` mit den Schritten `begin` (Ordner-Dialog bzw. Speichern-Dialog im Hauptprozess, eine Frage „Ersetzen“,
  „Überspringen“, „Abbrechen“ für alle vorhandenen Dateien), `write` (Nummer einer Datei des Laufs; `printToPDF` des
  eigenen Fensters mit `PDF_OPTIONS` wie die Selbstprüfung) und `end`. Lokal und gekoppelt, nur von der eigenen Seite
  (bridgePolicy.js). **Die Seite nennt nur Dateinamen**: `nameProblem` lehnt Trenner, `..`, Laufwerk, absolute Pfade,
  unter Windows, macOS oder Linux unzulässige Zeichen, reservierte Namen unter Windows und mehr als 150 Zeichen bzw.
  250 Byte ab, `targetIn` rechnet mit `path.win32`/`path.posix` und verlangt, dass das Ziel unmittelbar im gewählten
  Ordner liegt; `uniqueNames` nummeriert gleiche Namen (Windows und macOS ohne Unterschied der Groß- und
  Kleinschreibung). Was vor der Frage nicht da war, wird mit `wx` geschrieben, also nie still überschrieben; ersetzt
  wird nur eine gewöhnliche Datei (`lstat`, `replaceProblem`), nie durch einen Verweis (dazu `O_NOFOLLOW`, wo es das
  gibt). Reserviert sind auch „CON .pdf“ und „COM¹“ bis „LPT³“. Die Läufe hält `pdfRunRegistry`: Ein Lauf gehört dem
  Fenster, das ihn begann (`webContents.id`), jede Nummer wird einmal geschrieben, ein Fehler beendet ihn, und
  geschlossen, abgestürzt oder neu geladen räumt `watchPdfRuns` seine Läufe weg. Solange ein Lauf läuft, ist das
  Drosseln im Hintergrund aus (`setBackgroundThrottling(false)`), sonst zeichnete ein abgelegtes Fenster nicht; die
  Seite wartet ohnehin höchstens 250 ms je Bild (`FRAME_FALLBACK_MS`). **Im selben Fenster, nicht in einem verborgenen**: Häkchen des
  Fensters „Drucken“, das nur für diesen Druck gewählte Anschreiben, vorbereitete Belegkopien und Briefpapier und
  gekoppelt die Anmeldung beim anderen Rechner leben nur in dieser Seite; ein zweites Fenster müsste das nachbauen und
  bekäme eine zweite Brücke. Die Seite setzt je Mieter `print-one` und die Seitenzahl wie beim Druck einer Abrechnung,
  wartet zwei Bilder des Browsers, Schriften und Bilder (`waitForPrintRender`) und ruft die Notbremse (printFit.ts),
  dann schreibt das Fenster. Tests: desktop/test/pdfExport.test.js, bridgePolicy.test.js, client/src/pdfExport.test.ts,
  die Fälle „PDF:“ in pages/Abrechnung.test.tsx.
- **Bau** ([package-desktop.mjs](package-desktop.mjs), electron-builder): Vorher `npm run build` (client/dist, bringt
  mit Vite auch rolldown mit) und die Abhängigkeiten des Servers (`npm --prefix server ci --omit=dev` genügt). Das
  Skript bündelt den Server mit **rolldown aus client/node_modules** (über Vite aufgelöst, kein eigenes Werkzeug; ESM,
  Ziel node24.22) nach `dist-desktop-server/`. Extern bleiben nur `node:*`, `bun:sqlite` und das eingebettete Frontend
  der Programmdatei (beide hinter `globalThis.Bun`); jede Abhängigkeit ist bündelbar, ein unaufgelöster Import bricht
  den Bau ab. Weil `import.meta.url` im Bündel die eine Datei ist, schreibt `rewriteImportMeta` es je Modul auf den
  Ort im Repo um (so stimmen die Wege nach `client/dist.pack` und, beim Entwickeln, `server/data`); anderes an
  `import.meta` und Abhängigkeiten, die es nutzen, brechen ab. Die Migrationen kommen über `migrationsFromDisk` ins
  Bündel, also genau wie unter Node gelesen. Die Lizenzen der gebündelten Pakete schreibt der Bau daneben, sie fehlen
  sonst mit node_modules. `checkServerFolder` verlangt genau die drei Dateien.
  `files` (FileSet `from: ../dist-desktop-server`, `to: mietfuchs`) nimmt den Ordner in die `app.asar` mit, für jede
  Architektur derselbe (keine nativen Module). Nach dem Bau prüft `checkServerArchive` jede gebaute asar am Kopf
  (`asarFiles`, ohne @electron/asar): genau die drei Dateien unter `mietfuchs/`, keine entpackt, jede mit Prüfsummen;
  release.yml prüft dasselbe am installierten Fenster und dass kein `resources/mietfuchs` mehr offen daliegt.
  `node scripts/package-desktop.mjs server` legt nur den Ordner an. Windows ein Installer für x64 und ARM64
  zusammen (`Mietfuchs-Setup-<Version>.exe`, NSIS für den Benutzer, ohne Adminrechte; `latest.yml` des Updaters kennt
  keine Architektur). Daneben legt electron-builder je
  Architektur den entpackten Ordner ab (`dist-desktop/win-unpacked`, `win-arm64-unpacked`), den Inhalt des
  Store-Pakets. macOS je ein .dmg, ad hoc signiert (`identity: "-"`, ohne Notarisierung), der Server
  in `Contents/Resources/mietfuchs`; electron-builder nennt die Architektur arm64 und x64, das Skript benennt danach um in
  `Mietfuchs-<Version>-apple-silicon.dmg` und `-intel.dmg` (`userFileName`, wie die Zips der Programmdateien).
  **Kein Web-Installer** (`nsis-web`, lädt nur das Paket der eigenen Architektur): In electron-builder 26.18 wählt er
  ARM64 nur, wenn es auch ein 32-Bit-Paket gibt (`installApplicationFiles` in
  app-builder-lib/templates/nsis/include/installer.nsh und `downloadApplicationFiles` in webPackage.nsh, Zweig
  ohne `APP_32_NAME`); mit x64 und ARM64 bekäme ein ARM-Rechner das x64-Paket. Der gemeinsame Installer wählt richtig (`identify_package` in extractAppPackage.nsh).
- **Eigene Teile des Windows-Installers** ([../desktop/build/installer.nsh](../desktop/build/installer.nsh), über
  `nsis.include`; electron-builder setzt die Datei in den Kopf des Skripts, vor seine Vorlagen in
  app-builder-lib/templates/nsis, für Installer und Deinstallationsprogramm derselbe Kopf, dort mit `BUILD_UNINSTALLER`):
  **Zeitprotokoll** nach `%TEMP%\mietfuchs-installation.log` (UTF-16, Ortszeit mit Millisekunden, Sekunden seit dem
  Start, je Zeile eine Marke wie `[pruefung-ende]`), an den Haken `customInit`, `customCheckAppRunning`,
  `customUnInstallCheck` (nach dem Deinstallieren der vorigen Fassung), `customFiles_x64`/`_arm64` (nach dem
  Auspacken), `customInstall`, `customUnInit`, `customUnInstall` und `unregisterFileAssociations` (nach dem Entfernen
  der Dateien). Die beiden letzten Haken legt electron-builder selbst nur für vorkomprimierte Dateien bzw.
  Dateizuordnungen an; käme so etwas dazu, bricht der Bau laut ab. NSIS übernimmt beim Schreiben die Zeitstempel aus
  dem Bau, echt sind nur Anlagezeiten neuer Kopien. **Prüfung auf ein laufendes Mietfuchs mit tasklist** statt der
  Vorlage, die bis zu dreimal PowerShell startet (beim Aktualisieren samt altem Deinstallationsprogramm sechsmal):
  gemessen auf windows-11-arm 7 bis 18 Sekunden je Prüfung, mit tasklist 0,2 bis 1. **Die Kopie des Installers**
  nach `%LOCALAPPDATA%\mietfuchs-updater\installer.exe` (rund 230 MB, `installApplicationFiles` der Vorlage) bleibt:
  Sie ist die alte Datei der Teil-Downloads von electron-updater (unten, „Automatische Updates“). Von PR #541 bis
  zum Updater unterdrückte der Installer sie; das Deinstallationsprogramm entfernt sie (`customUnInstall`, nicht beim
  Aktualisieren). Die Deinstallation fasst nach, wenn `RMDir /r` eine gerade geöffnete Datei übergeht (in der CI blieb so
  Mietfuchs.exe liegen). Prüfen ohne Windows: makensis aus dem Cache von electron-builder läuft unter Linux;
  `electron-builder --win nsis --x64 --prepackaged <Ordner mit Attrappe>` mit einem `wine`, das nur das
  Deinstallationsprogramm kopiert, übersetzt beide Durchläufe.
- **Automatische Updates** (nur Windows mit dem Installer; [updater.js](../desktop/src/updater.js), eingesetzt in
  main.js, Oberfläche in client/src/desktopUpdater.ts und components/DesktopUpdater.tsx): **electron-updater 6.8.11**,
  fest gepinnt, als einzige Abhängigkeit in der asar; erschienen am selben Tag wie electron-builder 26.18.0 und mit
  demselben builder-util-runtime 9.7.0. Quelle sind die Releases von speedone/mietfuchs (`build.publish` in
  desktop/package.json, `releaseType: release`). **Nicht** im Store (`process.windowsStore`), nicht auf dem Mac
  (Squirrel.Mac verlangt eine bezahlte Developer-ID-Signatur), nicht beim Entwickeln (`updaterSource`).
  - **Release-Dateien**: Mit `build.publish` legt electron-builder auch bei `--publish never` `latest.yml` und
    `Mietfuchs-Setup-<Version>.exe.blockmap` neben den Installer (`artifactCreatedWithoutExplicitPublishConfig` in
    app-builder-lib/out/publish/PublishManager.js schreibt die Update-Infos außerhalb von `if (this.isPublish)`;
    `createBlockmap` in NsisTarget.js, weil `differentialPackage` an ist). Ohne Quelle entstand nur die .blockmap
    (geprüft mit `--prepackaged` und dem wine-Ersatz oben). „Programmfenster bauen (Windows)“ prüft beide und lädt
    sie hoch, „Ans Release anhängen“ hängt sie an, `latest.yml` in einem eigenen Schritt zuletzt (erst dann sehen die
    Fenster die neue Version, und Installer und .blockmap liegen schon da). `latest.yml` kennt keine Architektur; der eine Installer für x64
    und ARM64 passt dazu.
  - **Keine Signatur**: `win.verifyUpdateCodeSignature: false`, also kein `publisherName` in app-update.yml, und ohne
    ihn prüft NsisUpdater nicht (`verifySignature` in electron-updater/out/NsisUpdater.js). Ein Zertifikat für
    Windows gibt es nicht. Die **SHA-512** aus latest.yml prüft electron-updater trotzdem: beim vollen Download
    (`DigestTransform` in builder-util-runtime/out/httpExecutor.js, `executeDownload` reicht `sha512` weiter), beim
    Teil-Download (`DigestTransform` in differentialDownloader/DifferentialDownloader.js) und bei einer schon
    geladenen Datei (`validateDownloadedPath` in DownloadedUpdateHelper.js). Sie kommt aus demselben Release wie der
    Installer: Sie fängt beschädigte und abgebrochene Downloads ab, nicht ein fremdes Release.
  - **Signatur von latest.yml (#551)**: Davor schützt eine eigene Ed25519-Signatur der Beschreibung im Format EBUM1 von
    electron-builder 27 (`updateManifest`/`updateManifestPublicKey`, dort bislang nur Vorabversion), nachgebaut in
    desktop/src/updateManifest.js (Prüfteil aus builder-util-runtime 10.0.0-alpha.13, MIT; fester Prüfvektor aus dem
    Original in desktop/test/updateManifest.test.js). Gedeckt sind Version und je Datei `url`, `sha512`, `size`; die
    SHA-512 der Datei prüft electron-updater danach wie oben. Das Fenster setzt `autoDownload` aus, prüft die
    Beschreibung, die electron-updater unverändert mit `update-available` weiterreicht, und lädt erst dann mit
    `downloadUpdate()`; `ready` wird nur die so geprüfte Version (`createUpdaterController`). Vertraut werden die
    Schlüssel in `UPDATE_MANIFEST_PUBLIC_KEYS`: der erste signiert jedes Release (Secret `MIETFUCHS_UPDATE_SIGNING_KEY`,
    nur im Job „Ans Release anhängen“), der zweite liegt nur beim Herausgeber und springt ein, wenn der erste verloren
    oder bekannt geworden ist. **Die Liste nie leeren oder ohne ein mit einem bisherigen Schlüssel signiertes Release
    ersetzen**, sonst nehmen Installationen kein Update mehr an. scripts/sign-update-manifest.mjs signiert nur, was
    gebaut wurde (Name, Größe und SHA-512 jeder Datei nachgerechnet), nur mit einem Schlüssel aus dem Programm, liest
    latest.yml mit dem js-yaml aus desktop/ (dieselbe Fassung wie electron-updater) und hängt `signatures:` an. Die
    Update-Probe signiert ihre zweite Fassung mit einem Wegwerf-Schlüssel (`--ephemeral`), den das Fenster als
    `MIETFUCHS_UPDATE_TESTKEY` nur mit der lokalen Quelle annimmt (`trustedUpdateKeys`), und prüft vorher, dass eine
    unsignierte latest.yml abgelehnt wird, ohne dass der Installer angefragt wird. Beim Wechsel auf electron-builder 27:
    `updateManifest` beim Bau und `updateManifestPublicKey` mit denselben Schlüsseln, dann fallen Nachbau und Skript weg.
  - **Zustimmung**: Das Fenster liest vor jeder Prüfung `updateCheck` aus `GET /api/settings` über 127.0.0.1; nur
    `'on'` zählt. Geprüft wird beim Start, danach höchstens einmal am Tag (Takt eine Stunde), nach einem Fehler nach
    einer Stunde, „Jetzt prüfen“ höchstens einmal pro Minute; das gerade gesetzte Häkchen löst eine Prüfung aus, wenn
    heute noch keine lief. `allowPrerelease` und `allowDowngrade` aus, auch wenn die installierte Fassung eine
    Vorabversion ist (electron-updater setzt `allowPrerelease` sonst danach), `disableWebInstaller` an. **Keine
    Kennung der Installation**: electron-updater legt sonst `userData/.updaterId` an und schickt sie als
    `x-user-staging-id` bei jeder Prüfung mit; das Fenster setzt sie auf Nullen (`NO_INSTALLATION_ID`), weil das
    Häkchen zusagt, dass GitHub nur IP-Adresse und Version sieht.
  - **Installieren**: `autoInstallOnAppQuit` bleibt aus. electron-updater hängt seinen Haken ans `quit`-Ereignis nur,
    wenn der Schalter beim Ende des Downloads an ist (`addQuitHandler` in BaseUpdater.js), und er käme nach
    `before-quit`, ohne Gewähr, dass der Server dann beendet ist. Stattdessen: **„Beim nächsten Start“** merkt die
    Wahl, `before-quit` beendet erst den Server und ruft dann `installOnQuit` (still, ohne anschließenden Start); ohne
    Wahl bleibt die Datei im Zwischenspeicher, und der Hinweis kommt beim nächsten Start ohne neuen Download wieder.
    **„Jetzt neu starten“** beendet den Server über `/api/quit`, dann `install(true, true)` (still, `--force-run`),
    dann `app.quit`. Vorher prüft es, dass die geladene Datei noch da ist; danach wartet es 1,5 Sekunden auf ein
    `error` (electron-updater startet den Installer asynchron); scheitert der Start, startet der Server wieder.
    „Jetzt neu starten“ läuft in derselben Reihe (`restarting`) wie der Neustart für den Heimnetz-Schalter, auf die
    `before-quit` wartet. Der Installer prüft wie immer
    auf ein laufendes Mietfuchs (`customCheckAppRunning`); der Server ist dann schon beendet. Die Sicherung vor dem
    Migrieren legt der Server beim ersten Start der neuen Version an (`backupBeforeMigrating`), wie bei jedem
    Update. Vom Installer gestartet, läuft Mietfuchs über die Verknüpfung im Startmenü (`ExecShellAsUser` in
    templates/nsis/common.nsh), erbt also nicht unbedingt die Umgebung des alten.
  - **Brücke** `updater`: `get`, `check({ force })`, `later`, `restart`, `onChange`; Absenderprüfung wie Drucken und
    Netzwerk. Ohne Updater meldet sie `phase: 'off'`, dann gilt der Hinweis des Servers. Im Fenster unter Windows
    zeigt die Seitenleiste nur „Version x ist bereit“ und „Über Mietfuchs“ den Stand des Fensters („wird
    heruntergeladen“, „bereit“, Fehler mit Weg zur Release-Seite) statt der Anleitung; nie beide Hinweise. Protokoll
    in `mietfuchs-fenster\protokoll\updater.log`.
  - **Mac**: Der Update-Hinweis des Servers führt auf `Mietfuchs-<Version>-apple-silicon.dmg` bzw. `-intel.dmg`
    (`desktopDmgName` in server/src/update.ts) mit Anleitung (Abbild öffnen, in „Programme“ ziehen, „Ersetzen“). Läuft
    Mietfuchs nicht aus „Programme“, bietet es vor dem Start des Servers einmal `app.moveToApplicationsFolder()` an,
    „Nicht verschieben“ steht als `moveDeclined` in fenster.json; nicht mit `CI`.
  - **Andere Quelle nur mit den Schranken der Testgriffe** (unten): `MIETFUCHS_UPDATE_FEED` (nur `http://127.0.0.1:…` oder `[::1]`) lenkt auf einen lokalen
    Server, für die Probe unten und für Bildschirmfotos unter Linux (ungepackt mit `forceDevUpdateConfig`, dort heißt
    die Kanaldatei `latest-linux.yml`). Im ausgelieferten Betrieb ließe eine untergeschobene Variable sonst die
    Updates von einem fremden Server laden, samt passender Prüfsumme.
  - **Echte Probe** (Jobs „Programmfenster bauen (Windows, zweite Fassung …)“ und „Automatisches Update prüfen auf
    Windows x64/ARM64“ in release.yml, [updater-check.mjs](updater-check.mjs)): Die zweite Fassung baut
    [updater-probe.mjs](updater-probe.mjs) mit der nächsten Patch-Version und einem Migrationsschritt ohne Wirkung
    (sonst gäbe es keine Sicherung zu prüfen). Die Probe installiert v1, bietet v2 über einen lokalen HTTP-Server mit
    Protokoll an (einzelne Bereiche, deshalb `useMultipleRangeRequest: false`), prüft ohne Zustimmung, dass keine
    Anfrage ankommt, dann „Jetzt neu starten“ und, nach erneuter Installation von v1, „Beim nächsten Start“, beide
    über die Knöpfe der Oberfläche (DevTools-Protokoll, `--remote-debugging-port`); danach v2 mit allen Daten und
    `mietfuchs.sqlite.vor-<Schritt>`.
- **Installer messen** (Job in release.yml, nur im vollen Prüfumfang,
  [../desktop/build/installer-messung.ps1](../desktop/build/installer-messung.ps1)): dreimal installieren, darüber installieren und deinstallieren, einmal bei laufendem Mietfuchs, auf windows-11-arm
  und windows-2025; Phasen aus dem Zeitprotokoll, Schreibzugriffe aus einem FileSystemWatcher, Stand und
  Ereignisprotokoll von Defender. Bei laufendem Mietfuchs **erst sanft**, dann hart (Durchsicht Daten K1): `taskkill`
  ohne `/F` **nur mit Filter auf den Fenstertitel** `Mietfuchs*` schickt dem Hauptprozess `WM_CLOSE` (ohne Filter
  erreichte es auch den Server als utilityProcess, dessen verstecktes Chromium-Fenster ihn sofort beendete, ohne
  Leerlaufen und Aufräumen; in der CI an #548 an der liegengebliebenen Lauf-Datei gesehen), Electron schließt es, `before-quit` beendet den Server über `/api/quit`,
  der seine Schlange leerlaufen lässt und auf ein laufendes Wiederherstellen wartet; der Installer wartet bis 15
  Sekunden (das Fenster selbst wartet bis 8 Sekunden, bei `busy` bis 150), erst dann `/F`. Server und Hilfsprozesse
  gehen mit dem Hauptprozess. Die Messung verlangt die Marke „sanft
  geschlossen“ im Zeitprotokoll und dass die Lauf-Datei des Servers weg ist (hart beendet bliebe sie liegen). **Defender auf den Runnern ist kein Nutzerrechner:** Auf beiden sind `C:\` und
  `D:\` ausgenommen, der Cloud-Schutz ist aus (MAPSReporting 0), auf windows-2025 auch der Echtzeitschutz (lässt
  sich nicht einschalten). Was das Prüfen der Dateien kostet, zeigt nur das Protokoll vom Rechner eines Nutzers. Der
  Vergleich mit der Prüfung der Vorlage steht in PR #537.
- **Umzug der Daten** (server/src/CLAUDE.md, „Umzug ins Programmfenster“): Die Brücke kennt dafür `chooseFolder`
  (Ordner-Dialog, Absenderprüfung wie Drucken und Netzwerk, `chosenFolder` in server.js gibt nur den Pfad weiter).
  desktop-check.mjs prüft ihn in Schritt 6 unter Windows und macOS: der Bestand aus Schritt 1 in `Downloads/…/data`
  neben einer Datei `mietfuchs-win.exe` bzw. `mietfuchs-macos-apple-silicon` unter `NKA_TEST_HOME`, das Fenster mit
  leerem Datenordner findet und übernimmt ihn (mit der Kennung des Fundes, `{ id }`; einen Pfad nimmt `adopt` nicht,
  K11). Mit echten alten Fassungen läuft
  [fenster-umzug-praxislauf.mjs](fenster-umzug-praxislauf.mjs) (unten).
- **Im Release-Lauf** ([release.yml](../.github/workflows/release.yml), Jobs „Programmfenster bauen“ und
  „Programmfenster prüfen auf …“, in jedem Prüfumfang): Der Bau hängt an keinem Bun-Artefakt und beginnt sofort; er
  baut das Frontend selbst. Installiert wie ein Nutzer und geprüft mit [desktop-check.mjs](desktop-check.mjs) (Start,
  smoke-test mit HTTPS, zweiter Start, Beenden, Absturz des Fensters, jeweils auch über die PID des Servers, Umzug,
  Kopplung mit einem Mietfuchs im Heimnetz) auf Windows x64 und
  ARM64, macOS Apple Silicon und Intel; Größen, Dauer der Installation, Startzeit und Speicher von Fenster und Server
  in der Zusammenfassung. **Kein eigener Workflow mehr**: Das frühere desktop.yml ist in release.yml
  aufgegangen, weil ein PR dort so lange läuft wie desktop.yml allein (rund sechs Minuten), weil eine Änderung am
  Fenster jetzt auch das Store-Paket ändert, das nur release.yml prüft, und damit Bau und Prüfung an einer Stelle
  stehen. Deshalb steht `desktop/**` in der Pfadliste von release.yml. Ob das Bündel rechnet wie die Quellen,
  prüft daneben „Server-Bündel gegen Quellen“ mit den Server-Ordnern aus dem Bau ([bundle-vergleich.mjs](bundle-vergleich.mjs), unten).

## Microsoft Store

- **MSIX** (#500, [package-msix.mjs](package-msix.mjs), Manifest
  [../packaging/msix/AppxManifest.xml](../packaging/msix/AppxManifest.xml), Symbole in `packaging/msix/Assets`):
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
- **Einreichen** ([store.yml](../.github/workflows/store.yml), von release.yml aufgerufen): beim Tag ohne Bindestrich,
  nach dem Anhängen ans Release, nur mit der Repository-Variable `MSSTORE_EINREICHEN = an`.
  [store-submit.mjs](store-submit.mjs) spricht die Submission-API des Partner Centers unmittelbar an: offenen Entwurf
  löschen, neue Einreichung als Kopie der veröffentlichten anlegen, umbauen, ein ZIP mit Paket und
  Bildschirmfotos hochladen, abschicken, auf die Prüfung des Uploads warten. Umgebaut wird nur, was das Skript
  setzt: das `.msixbundle`, die Bildschirmfotos (`SCREENSHOTS`, aus `docs/screenshots`), Beschreibung, Funktionen
  und Suchbegriffe aus [../packaging/msix/store-eintrag.md](../packaging/msix/store-eintrag.md), „Neuigkeiten in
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

- [release.yml](../.github/workflows/release.yml) baut beim `v*`-Tag alle Ziele und hängt sie an:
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
- **VirusTotal vor dem Anhängen** ([virustotal-check.mjs](virustotal-check.mjs), Secret `VT_API_KEY`): Server des Fensters,
  Installer und beide Abbilder. Meldet ein Scanner „malicious“, bricht der Job ab, ohne Entwurf; ohne Secret oder bei
  einem Ausfall nur eine Warnung. Anlass: v0.15.1 hielten acht Scanner `server.mjs` für einen Loader, weil es
  `child_process` gleich oben importierte; der Bündler bricht seither ab, wenn das wieder vorkommt (`loaderLikeImports`).
- **Alte Fassungen für den Praxislauf** liegen im Zwischenspeicher von main ([alte-fassungen.yml](../.github/workflows/alte-fassungen.yml),
  täglich, `--nur-laden`), denn Pull Requests teilen ihren Speicher nicht, und jeder Download von den Releases zählt
  auf der Website mit. Kommt eine Fassung dazu, Schlüssel in beiden Workflows und `VERSIONS` im Skript zusammen ändern.
- **Bei jeder Nebenversion kommt ein Eintrag in `RELEASE_STEPS`** ([server/src/db/releaseSteps.ts](../server/src/db/releaseSteps.ts),
  `{ version: 'x.y.0', steps: <Zahl der Dateien server/drizzle/*.sql> }`, #318): Daraus nennt der Verlauf die Sicherung
  „Vor dem Update auf Version …“. Beim Tag prüft es der Schritt „Rechtsregister geprüft?“ in release.yml
  (`MIETFUCHS_RELEASE=1`, Test „Release: RELEASE_STEPS nennt die Schritte dieser Version“ in law-release.test.ts); eine
  Patchversion ohne neuen Schritt braucht keinen.
- **Ein Tag mit Bindestrich ist eine Vorabversion** (`v0.8.0-rc.1`) und wird ausdrücklich so
  gekennzeichnet, sonst böte `releases/latest` sie jedem an. Docker vergibt dann von selbst kein
  `latest`.
- **Die Version kommt aus dem Tag** (#166): [set-version.mjs](set-version.mjs) schreibt sie vor dem
  Bauen in die drei package.json samt Lockfiles (in release.yml und docker.yml). Abweichen darf nur
  das Vorab-Suffix, eine andere Basis bricht ab (`parseVersion` aus update.ts). Linux-Pakete tragen
  `0.9.0~rc.2` (Arch `0.9.0rc.2`, `version_schema: semver`), **im Dateinamen steht ein Punkt statt
  „~“**, wie GitHub ihn ohnehin umschriebe.

## Prüfungen der Artefakte

- **[smoke-test.mjs](smoke-test.mjs)** prüft eine laufende Instanz von außen (Oberfläche samt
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
- **[umstieg-praxislauf.mjs](umstieg-praxislauf.mjs)** spielt den Umstieg mit echten Servern über
  zwei Starts durch (frischer Rechner, gewachsener Bestand, Altformate, abgelehnter Bestand, Backup
  mit und ohne Datenbank; ein Fall einzeln mit `--nur 6`). **Fall 7** (Archive von vor der Datenbank,
  auf die [MIGRATION.md](../MIGRATION.md) verweist) startet bewusst in einem **anderen Haus**
  (`bestandAnderesHaus`), sonst blieben die Zusicherungen grün, auch wenn nichts übernommen wurde.
  **Fall 18** legt rohe Zeilen auf den Stand 0076 und prüft den Datenschritt 0077 (Quellen, #455) über
  echte Starts; er wird rot, wenn der Schritt in `DATA_STEPS` fehlt. **Fall 19** (Anmeldung, #528): ein Bestand einer
  frühen Fassung im Netz (`NKA_HOST=0.0.0.0`) bleibt im Übergang offen, mit Pflicht ab 1.0 und Code im Protokoll, auch
  beim zweiten Start ohne `zugang.json`; lokal kein Code; ein neuer Ordner im Netz startet in der Einrichtung; nach dem
  Wiederherstellen auf einem anderen Ordner gilt dessen Anmeldung. Nicht in der CI, sondern von Hand vor jedem Release. Eine unbekannte Fallnummer bricht ab.
  `--slow-ai 320` lässt das Ollama über fünf Minuten schweigen; das läuft im vollen Umfang auf den
  Programmdateien (Linux x64, Windows x64, Apple Silicon) und gegen Node.
- **[fenster-umzug-praxislauf.mjs](fenster-umzug-praxislauf.mjs)** (#517): lädt die Linux-Programmdateien 0.3.1 und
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
- **[altbestand-fixture.mjs](altbestand-fixture.mjs)** (#447, Kompatibilitätszusage): hält den Bestand einer
  veröffentlichten Version als Fixture fest, **ohne Netz und ohne Programmdatei**: `git archive <Tag>` legt Server,
  shared/ und Skripte der Version in einen Wegwerf-Ordner (mit den `node_modules` von heute, geprüft mit v0.13.1 und
  v0.18.1), ihr Server startet mit `NKA_TEST_IDS=seq` und festem `NKA_TEST_TODAY`, ihr eigener Beispielbestand
  (`seed` aus ihrem demo-stock.mjs) entsteht über ihre API, die Abrechnung des Hauses wird abgeschlossen. Nach
  `server/test/fixtures/releases/<Version>/` gehen `backup.zip` (ihr `/api/backup`) und `expected.json` (Abrechnung,
  Verbrauch, Mietkonto, Steuer je Objekt, wie die Version sie ausrechnet, dazu Einstellungen, Objekt, Wohnungen und
  Mietverhältnisse). Zwei Tests lesen den Ordner: [api-altbestand.test.ts](../server/test/api-altbestand.test.ts)
  spielt das Backup in den Server von heute ein und verlangt jeden damaligen Wert wieder („alt in neu“, neue Felder
  dürfen dazukommen; bewusste Änderungen stehen mit Grund in `KNOWN`), und
  client/src/pages/Abrechnung.nachdruck.test.tsx druckt den eingefrorenen Abschluss mit der Oberfläche von heute und
  vergleicht den Text mit `nachdruck.txt`. **Eine Fixture wird einmal erzeugt und nie erneuert** (das Skript weigert
  sich); zu jeder Nebenversion kommt beim Release ein Ordner dazu: `node scripts/altbestand-fixture.mjs --tag v1.0.0
  --port <frei>`, dann `NACHDRUCK=diff npm --prefix client test -- nachdruck` und `nachdruck.actual.txt` als
  `nachdruck.txt` übernehmen, dazu die Erwartungen der neuen eingefrorenen Stände in
  server/test/fixtures/frozen-leser.json (`FROZEN_LESER=diff`, nur neue Schlüssel übernehmen). **Zweiter Bestand** `--stock heizung` (#759, ab v0.19.0, Ordner `<Version>+heizung`):
  statt des Beispielbestands der aus [altbestand-heizung.mjs](altbestand-heizung.mjs), über die API der Version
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
- **[bundle-vergleich.mjs](bundle-vergleich.mjs)** (#517): Rechnet das Bündel des Fensters wie die Quellen? Die Tests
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
  ohne Label** prüft Tests und Build ([ci.yml](../.github/workflows/ci.yml)), Bauen und Signieren,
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
  [Praxislauf der Kopplung mit Caddy](#programmfenster-517) einmal vor dem Merge einer Änderung an Kopplung, Proxy oder
  compose.caddy.yml (braucht Docker).
