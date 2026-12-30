# KI-Belegauswertung

Optional. Mietfuchs kann hochgeladene Belege von einem KI-Modell lesen lassen. Das Modell
schlägt Positionen, Beträge und Kostenarten vor, übernommen wird erst, was du geprüft hast.
Ohne KI funktioniert Mietfuchs vollständig. Willst du stattdessen ein KI-Programm zu deinen
Abrechnungen befragen, steht das unter [KI-Programm verbinden](ki-programm.md).

Die Auswertung wird gespeichert und bleibt nach dem Neuladen erhalten; offene Auswertungen stehen
im Eingang unter „Zu prüfen“, mit dem Beleg daneben. Je
Zeile entscheidest du: neu anlegen, mit einer vorhandenen Position verknüpfen (etwa der aus dem
Vorjahr übernommenen mit geschätztem Betrag) oder verwerfen. Eine Ampel markiert, was schon
erfasst sein könnte, die Vorschau zeigt, was mit jeder Position geschieht, und „Buchen“ tut genau
das. Doppelt klicken oder neu laden bucht nichts zweimal.

**In welchen Zeitraum gebucht wird.** Eine Rechnung mit Leistungszeitraum bucht Mietfuchs in den Abrechnungszeitraum
der Leistung, eine ohne nach ihrem Rechnungsdatum. Steht auf der Rechnung nur der Beginn der Leistung, zählt dieser
statt des Rechnungsdatums; liegen Beginn und Rechnungsdatum in verschiedenen Abrechnungszeiträumen, ist die Zeile immer
gelb und nennt beide. Ist der Beginn falsch gelesen, ändere das Jahr der Buchung oder werte den Beleg erneut aus. Liegt
das Datum außerhalb des gewählten Zeitraums, ist die Zeile gelb und nennt den Zeitraum des Datums. Reicht der Leistungszeitraum über zwei Abrechnungszeiträume, etwa die
Grundsteuer des Kalenderjahrs, wenn du Juli bis Juni abrechnest, teilt Mietfuchs die Zeile nach Tagen auf beide, wie
beim Erfassen von Hand; Heizkosten und nicht umlagefähige Kosten teilt er nicht. Rechnest du nach Zahlung ab, wählst du
das am Beleg (siehe unten), dann wird nicht geteilt. Zum Verknüpfen stehen die Positionen des Zeitraums, in
dem die Rechnung liegt oder in den sie bucht. Beim Abrechnen im Kalenderjahr merkst du davon nichts.

**E-Rechnungen brauchen keine KI.** Trägt ein PDF eine E-Rechnung (ZUGFeRD oder Factur-X, das XML steckt im PDF),
liest Mietfuchs Betrag, Datum, Rechnungssteller und Positionen direkt daraus, ohne Modell und ohne Netz, auch wenn
keine KI eingerichtet ist. Die Auswertung steht dann wie jede andere unter „Zu prüfen“, mit dem Satz „Aus der
E-Rechnung übernommen“. Einen Lohnanteil nach § 35a EStG schlägt Mietfuchs nur für Positionen vor, die erkennbar
Arbeit sind (Stunden, Arbeitszeit, Anfahrt), und lässt ihn dich bestätigen. Die Art der
Arbeitskosten (Dienstleistung oder Handwerker) leitet Mietfuchs bei jeder Auswertung selbst aus Kostenart und
Beschreibung ab, nicht das Modell; ist die Kostenart nur geraten, bleibt sie offen. Abschlags- und Teilrechnungen übernimmt
Mietfuchs nicht als Kosten, sonst zählte die Schlussrechnung doppelt; kommt dieselbe Rechnung zweimal, ist die zweite
rot. Eine XRechnung als reine XML-Datei kannst du genauso ablegen: Mietfuchs liest sie ohne KI und zeigt sie geöffnet
lesbar an, mit „Drucken / PDF“; die XML-Datei selbst bleibt unverändert der Beleg. Andere XML-Dateien nimmt Mietfuchs
nicht an, weil sie Programmcode enthalten können.

Nennt eine E-Rechnung für einzelne Zeilen einen eigenen Leistungszeitraum, gilt er für diese Zeile statt dem der Rechnung:
Die Nachberechnung fürs Vorjahr kommt ins Vorjahr, und nach Tagen geteilt wird eine Zeile nur, wenn sie selbst über zwei
Abrechnungszeiträume reicht. Der Vorschlag sagt es und ist gelb, wenn die Zeile dadurch woandershin kommt, als du gewählt
hast. Änderst du das Jahr der Buchung, gilt dieses für alle Zeilen. Als eine Position lassen sich nur Zeilen zusammenfassen,
die in denselben Zeitraum gehören.

Für die Steuer zählt jede Position eines Belegs mit Datum im Jahr der Zahlung, vorgegeben ist das Jahr der Rechnung; die Vorschau
nennt es, und an der Position kannst du es ändern. Die Jahresrechnung für 2025 vom Februar 2026 steht also in der Abrechnung 2025 und
in der Steuer 2026. Ersetzt eine Rechnung eine Schätzung, übernimmt die Position das Jahr der Rechnung. Soll eine Zeile zu einer
Position, die in einem anderen Jahr zählt, fragt Mietfuchs vor dem Verknüpfen nach.

Rechnest du nach Zahlung ab, wähle an einem solchen Beleg „nach Zahlung“: Dann kommt alles ungeteilt in das Jahr des
Rechnungsdatums. Hast du in einem anderen Jahr gezahlt, änderst du danach das Jahr der Buchung. Rechnet dein Haus nicht
nach dem Kalenderjahr ab, fragt Mietfuchs stattdessen, wann du gezahlt hast: Der Tag bestimmt, in welchen
Abrechnungszeitraum der Beleg kommt; vorgegeben ist das Rechnungsdatum. Heizkosten bleiben beim Zeitraum der Leistung.
Hat deine Heizung eine eigene Heizperiode, kommt jede Heizzeile in die Heizperiode, in der ihre Leistung liegt. Reicht die
Leistung über zwei Heizperioden, kommt die Zeile ganz in die mit den meisten Tagen; der Vorschlag ist dann gelb und nennt
beide, die Vorschau dazu den Betrag. Nach einem Kesseltausch zählt die Anlage, die zur Zeit der Leistung lief, ohne
Leistungszeitraum die letzte dieser Heizperiode; der Vorschlag nennt sie. Heizen mehrere Anlagen nebeneinander, wählst du die Anlage danach an der Position. Ein Abschlag ohne
Leistungszeitraum kommt in die Heizperiode, die an seinem Tag läuft. Nennt ein anderer Beleg keinen Leistungszeitraum und ist er nach dem
Ende der Heizperiode datiert, ist der Vorschlag gelb: Prüfe, ob es die Jahresrechnung ist. Gehört er schon in die
laufende Heizperiode, etwa eine Wartung im Dezember, änderst du das Jahr der Buchung; der Vorschlag nennt das richtige. Ist die
Heizkostenabrechnung schon abgeschlossen, legt Mietfuchs keine neue Position an; gehört die Rechnung wirklich hinein, öffne sie zuerst wieder. Mehrere Heizzeilen einer Rechnung lassen sich mit einer Position ihrer Heizperiode verknüpfen. Bei einer reinen
Heizrechnung nennt der Beleg im Eingang diese Heizperiode und den Zeitraum, in dem sie abgerechnet wird.

**Kontoauszüge gehen nie an eine KI.** Legst du einen Auszug deiner Bank (camt, MT940 oder die Umsatzliste als CSV, auch als ZIP) im Eingang
ab, weist Mietfuchs ihn ab, ohne ihn zu speichern oder auszuwerten, und führt dich in den Reiter „Kontoauszug“ des Mietkontos. Dort liest
er ihn ohne KI ein (siehe [Funktionsweise](funktionsweise.md)).

**Anschriften von Dienstleistern.** Unter „Ausstattung & Wartung“, Reiter „Dienstleister“, liest dieselbe KI auf Knopfdruck
die Anschrift des Ausstellers aus der jüngsten Rechnung, nur für die Namen, die du ankreuzt. Was nicht im Text der Rechnung
steht, dem Empfänger gehört oder deine eigene Anschrift ist, verwirft Mietfuchs. Bei Foto und Scan gibt es keinen Text zum
Vergleichen; prüfe die Angabe dort an der Rechnung. Eingetragen wird sie erst, wenn du speicherst.

**Ableselisten.** Dieselbe KI liest auf der Seite Zähler unter „Zählerstände einlesen“, „Aus PDF oder Bild lesen
(KI)“ auch die Ableseliste des Messdienstes oder deine eigene, als PDF oder Foto, auch mehrseitig mit vielen Zählern. Sie
schreibt nur ab (Zählernummer, Datum, Stand und die Zeile als Text); steht der gelesene Stand nicht als ganze Zahl oder die
Nummer nicht als ganze Nummer in der gelesenen Zeile (bei einem PDF mit Text auch im Text der Seite, Nummer und Stand in
derselben Zeile und das Datum als derselbe Tag), lässt Mietfuchs die Zeile weg und nennt sie, ebenso eine Zeile ohne Text
und einen Stand mit Leerzeichen zwischen den Ziffern („12 345“), denn ob das eine Zahl ist oder zwei, lässt sich nicht
sicher sagen. Nennt eine Zeile mehrere Daten (Vorjahr und Ablesung), muss der Stand beim gelesenen Datum stehen,
sonst fällt die Zeile weg; stehen beim Datum mehrere Zahlen, die der Stand sein können (Vorjahresstand, Verbrauch),
wird die Zeile in der Vorschau eine Rückfrage, die du an der Liste prüfst und mit „Trotzdem einlesen“ bestätigst;
ebenso, wenn die Zeile nur ein anderes Datum als das gelesene nennt (etwa die Zeile des Vorjahres). Eine Grenze bleibt:
Steht in der Zeile nur der Vorjahresstand ohne Datum und das Ablesedatum nur im Kopf der Liste, kann Mietfuchs das nicht
erkennen; dann ist die Vorschau mit dem Text der Datei neben jedem Stand deine Kontrolle. Ist der Text einer Seite länger als 20000 Zeichen, liest Mietfuchs ihn gekürzt und sagt es dir. Danach geht die Liste denselben Weg wie eine Tabelle: Vorschau mit
dem Text der Datei neben jedem Stand (bei einem Foto „Von der KI gelesene Zeile“; ein Datum aus dem Kopf der Liste ist
markiert), Auswahl der Zähler, Rückfragen, schon erfasste Stände übersprungen, „Rückgängig“ im Verlauf. Gespeichert wird
erst mit „Einlesen“, die Liste selbst gar nicht. Hat das Objekt einen Stromzähler mit zwei Tarifen, fragt Mietfuchs die KI auch
nach dem Stand NT und prüft beide Stände genauso; HT und NT müssen in derselben Zeile stehen. Von einem Zählerfoto liest sie nur
einen Stand, den anderen trägst du ein. Bei einem Dienst im Internet geht die Liste (Text und Seitenbilder) erst
nach der Bestätigung unten dorthin; mit einem Dienst auf dem eigenen Rechner bleibt sie dort. Für dichte Listen schickt der Browser Seitenbilder mit 1800 Bildpunkten
statt 1200; die Bilder dürfen zusammen höchstens 60 MB groß sein, und die ganze Liste darf höchstens eine Stunde dauern.

**Mehrere Belege auf einmal.** Im Eingang wählst du unter „Ohne Position“ mehrere Belege aus („Alle auswählen“
nimmt alle) und startest mit „Per KI auswerten“. Mietfuchs wertet sie nacheinander aus und zeigt den Fortschritt;
„Auswertung abbrechen“ stoppt den Rest. Scheitert ein Beleg an sich (zu lang, unlesbar), laufen die übrigen weiter und
der Fehler wird am Ende genannt. Scheitert es an der KI selbst, etwa weil sie nicht erreichbar ist, hält der Rest an.
Nicht ausgewertete Belege bleiben unter „Ohne Position“. Bei einem Dienst im Internet gehen alle ausgewählten Belege
dorthin, nach der Bestätigung unten.

Zwei Wege stehen zur Wahl:

- **Auf dem eigenen Rechner** mit [Ollama](https://ollama.com) oder LM Studio. Die Belege
  verlassen den Rechner nicht. Ohne Grafikkarte dauert eine Auswertung Minuten.
- **Über einen Dienst im Internet** wie OpenAI, IONOS oder Mistral. Das dauert Sekunden statt
  Minuten und kostet Bruchteile eines Cents je Beleg, dafür verlassen die Belege das Haus.
  Mietfuchs schickt erst dorthin, wenn du das in den Einstellungen einmal bestätigt hast.

## Einrichten mit Ollama

1. **Ollama installieren** von [ollama.com/download](https://ollama.com/download) (Windows,
   macOS, Linux). Danach läuft Ollama im Hintergrund.
2. **In Mietfuchs einrichten:** *Einstellungen*, Reiter „KI-Belegauswertung“. Voreingestellt ist
   „Ollama auf diesem Rechner“. Mietfuchs findet Ollama unter `http://localhost:11434` selbst
   und listet die installierten Modelle auf, jeweils mit Größe und ob sie Bilder verstehen.
   Antwortet Ollama unter einer anderen üblichen Adresse, schlägt Mietfuchs sie zur Übernahme
   vor.
3. **Ein Modell laden:** Unter „Empfehlungen“ stehen einige Modelle mit Größe und den
   Messwerten des Prüflaufs. Ein Klick auf „Laden“ holt das Modell über Ollama, mit Fortschritt
   und Abbrechen; ein abgebrochener Download geht später dort weiter, wo er aufgehört hat.
   Lieber im Terminal? Dann `ollama pull qwen3.5:4b` (voreingestellt, 3,4 GB). Den passenden
   Befehl zeigt Mietfuchs auch an.
4. **Ausprobieren:** auf der Seite *Eingang* einen Beleg in die Fläche ziehen, oder dort bei
   einem Beleg unter „Ohne Position“ „Per KI auswerten“ wählen. Ziehst du den Beleg auf die Seite
   *Kosten*, bringt Mietfuchs ihn in den Eingang.

PDFs mit Textebene liest jedes Sprachmodell. Gescannte PDFs und Fotos brauchen ein Modell,
das Bilder versteht. Bei Scans schickt der Browser die ersten vier Seiten als Bilder mit. Ein
Modell ohne Bildverständnis bekommt keine Bilder, Mietfuchs meldet das stattdessen.

## Einen Dienst im Internet nutzen

In den Einstellungen bei „Anbieter“ eine Vorlage wählen. Sie belegt nur die Adresse vor,
ändern lässt sich alles:

| Vorlage | Läuft wo | Schlüssel nötig |
| --- | --- | --- |
| Ollama auf diesem Rechner (Standard) | hier | nein |
| Ollama auf einem anderen Rechner | im Heimnetz oder bei dir im Internet | je nach Aufbau |
| LM Studio | hier | nein |
| Ollama Cloud | USA und andere | ja |
| OpenAI | USA (EU nur nach Freischaltung) | ja |
| IONOS AI Model Hub | Deutschland | ja |
| Mistral | EU | ja |
| Eigener OpenAI-kompatibler Dienst | wie du es einrichtest | je nach Dienst |

Dann den Schlüssel eintragen („Schlüssel bekommen …“ führt zur passenden Seite des Anbieters),
ein Modell wählen und speichern. Zeigt die Adresse aus dem Haus, erscheint zuletzt die Frage
nach der Bestätigung. Erst danach schickt Mietfuchs Belege dorthin.

**Datenschutz.** In Belegen stehen personenbezogene Daten, etwa Namen und Adressen von
Mietern. Wer sie einem Dienst gibt, braucht dafür in der Regel einen Vertrag zur
Auftragsverarbeitung mit dem Anbieter. Die folgenden Angaben stammen aus der Dokumentation der
Anbieter, Stand September 2026, und können sich ändern:

| Anbieter | Verarbeitung | Training mit den Daten | Aufbewahrung | Vertrag |
| --- | --- | --- | --- | --- |
| [OpenAI](https://openai.com/policies/data-processing-addendum/) | USA, EU nach Freischaltung | nein | bis 30 Tage zur Missbrauchsprüfung | online |
| [IONOS](https://docs.ionos.com/cloud/ai/ai-model-hub/governance-and-compliance/data-handling) | nur Deutschland | nein | keine Protokolle | gilt ohne Unterschrift |
| [Mistral](https://legal.mistral.ai/terms/data-processing-addendum/) | EU | im kostenlosen Tarif ja, abschaltbar | 30 Tage | online |
| [Ollama Cloud](https://ollama.com/privacy) | vorwiegend USA | nein | keine Protokolle | keiner veröffentlicht |

**Kosten.** Gemessen mit `gpt-5.4-nano` bei OpenAI an den erfundenen Belegen des Prüflaufs:
13 Auswertungen als Text, Scan und Foto kosteten zusammen etwa 1,6 Cent, also gut 0,1 Cent je
Beleg. Größere Modelle kosten ein Vielfaches, bleiben aber für ein Mietshaus im Cent-Bereich.

**Schlüssel.** Sie liegen in `data/secrets.json` neben der Datenbank, unter Linux und macOS nur
für den eigenen Benutzer lesbar, und sind **nicht im Backup**. Nach dem Einspielen eines Backups auf
einem anderen Rechner trägt man sie dort neu ein. Mietfuchs gibt einen Schlüssel nie an den
Browser zurück und filtert ihn aus Fehlermeldungen. Ein Schlüssel gehört zu der Adresse, für die du ihn eingegeben hast:
Änderst du die Adresse oder kommt mit einem Backup eine andere, geht er dorthin nicht, und du trägst ihn neu ein. Groß- und
Kleinschreibung und ein Schrägstrich am Ende zählen nicht. Weiterleitungen folgt Mietfuchs nicht.

## Welches Modell?

Voreingestellt ist `qwen3.5:4b` auf dem eigenen Rechner. Dieselben Empfehlungen stehen in den
Einstellungen; mit eingeschalteter Update-Prüfung holt Mietfuchs höchstens einmal am Tag die
aktuelle Liste aus dem Repo ([ki-modelle.json](../ki-modelle.json)), sonst gilt die mitgelieferte.
Die Übersicht zeigt, wie gut einige
Modelle frei erfundene Beispielbelege gelesen haben und wie lange sie im Schnitt brauchten.
Gemessen hat das der [KI-Prüflauf](../.github/workflows/ai-eval.yml) auf einem Rechner ohne
Grafikkarte mit 4 Prozessorkernen und 16 GB Arbeitsspeicher, Stand September 2026. Ein üblicher
Laptop ist meist etwas schneller.

| Modell | Arbeitsspeicher | PDF mit Textebene | Scan | Handyfoto |
| --- | --- | --- | --- | --- |
| `qwen3.5:4b` (voreingestellt) | 3,6 GB | 93 %, 2 Min. | 75 %, 6 Min. | 56 %, 4,5 Min. |
| `gemma4:12b` | 9,2 GB | 95 %, 5,5 Min. | 83 %, 6,5 Min. | 92 %, 5 Min. |
| `minicpm-v4.5:8b` | 7,8 GB | 86 %, 2 Min. | 64 %, 6,5 Min. | 61 %, 5 Min. |
| `gpt-5.4-nano` (OpenAI, Dienst) | – | 95 %, 4 Sek. | 86 %, 5 Sek. | 79 %, 13 Sek. |

Die Prozentzahl ist der Anteil richtig gelesener Angaben: Summe, Aussteller, Beträge,
Kostenarten und §35a-Anteil. Wer vor allem Fotos und Scans auswertet und genug
Arbeitsspeicher hat, nimmt `gemma4:12b`. Kleinere Modelle lasen die Belege in der Messung
deutlich schlechter. Mit Grafikkarte kommen auch größere Modelle in Frage, etwa
`qwen3.6:35b` (23 GB). Ein anderes Modell wählst du in den Einstellungen, auch eines, das
nicht in dieser Liste steht.

## Wie lange dauert das?

Auf einem Rechner ohne Grafikkarte rechnet das Modell auf dem Prozessor. Ein PDF mit Textebene
braucht dann meist unter einer Minute, ein gescannter Beleg einige Minuten. Mit Grafikkarte
oder auf einem Mac mit Apple-Chip geht es deutlich schneller, bei einem Dienst im Internet
dauert ein Beleg wenige Sekunden. Die Seiten eines Scans schickt Mietfuchs mit 1200 Bildpunkten
an der langen Kante: Der KI-Prüflauf hat gezeigt, dass mehr die Trefferquote nicht verbessert,
aber jede Auswertung verlängert. Wer ein Modell mit anderem Bedarf nutzt, ändert den Wert unter
*Einstellungen → KI-Belegauswertung → Erweitert* oder mit `NKA_AI_IMAGE_EDGE`; daneben steht, welchem dpi-Wert
er bei A4 entspricht. Während der Auswertung zeigt Mietfuchs, was das Modell
gerade tut und wie lange es schon läuft. Abbrechen stoppt auch das Modell; der Beleg selbst bleibt
gespeichert und steht im Eingang unter „Ohne Position“, wo du ihn von Hand
erfassen oder später erneut auswerten lässt. Mietfuchs speichert die Belege eines Stapels der Reihe
nach, bevor es sie auswertet; an jedem steht, ob er schon gespeichert ist.

## Ollama und Docker

Läuft Ollama auf dem Rechner, auf dem auch Docker läuft, ist es aus dem Container unter
`http://host.docker.internal:11434` erreichbar. Mietfuchs schlägt diese Adresse in den
Einstellungen selbst vor.

Mit der [`docker-compose.yml`](../docker-compose.yml) aus dem Repo läuft Ollama auch als eigener
Container mit:

```bash
docker compose --profile ki up -d        # startet Mietfuchs und Ollama, lädt das Modell einmalig
docker compose logs -f ollama-pull       # Fortschritt des Downloads
```

Danach in den Einstellungen die gefundene Adresse `http://ollama:11434` übernehmen. Ein
weiteres Modell lädt `docker compose exec ollama ollama pull NAME`, den passenden Befehl zeigt
Mietfuchs auch selbst an. Der Container rechnet auf dem Prozessor. Für eine NVIDIA-Grafikkarte
beschreibt die [Ollama-Dokumentation zu Docker](https://github.com/ollama/ollama/blob/main/docs/docker.mdx),
was nötig ist. Docker Desktop auf dem Mac hat keinen Zugriff auf die Grafik des Apple-Chips,
dort ist die Ollama-App die bessere Wahl.

## Für Fortgeschrittene

Unter *Einstellungen* klappt „Erweitert“ weitere Möglichkeiten auf: ein **eigener Anbieter für
Fotos und Scans** (so liest etwa ein Dienst im Internet die Bilder, während Belege mit
Textebene auf dem eigenen Rechner bleiben), Zeitlimit, Kontextgröße, Länge der Antwort, die
Stufe der strukturierten Ausgabe, der Denkaufwand und zusätzliche Hinweise an das Modell.

Dasselbe lässt sich über Umgebungsvariablen festlegen, etwa in einer `.env`-Datei neben der
`docker-compose.yml`. Gesetzte Werte gelten vor den gespeicherten, das Feld in den Einstellungen
ist dann gesperrt, und gespeichert werden sie nicht:

| Variable | Wirkung |
| --- | --- |
| `NKA_AI_PROVIDER` | Art der Schnittstelle: `ollama` oder `openai` (alle OpenAI-kompatiblen Dienste). |
| `NKA_AI_URL` | Adresse des Dienstes. |
| `NKA_AI_MODEL` | Modell. |
| `NKA_AI_API_KEY` | Schlüssel des Dienstes. Setz `NKA_AI_URL` dazu, sonst geht er an die Adresse, die in den Einstellungen steht. |
| `NKA_AI_API_KEY_FILE` | Pfad einer Datei mit dem Schlüssel, etwa eines Docker-Secrets unter `/run/secrets/`. Nicht zusammen mit `NKA_AI_API_KEY`. Gilt für den Standard-Anbieter; den Schlüssel für einen eigenen Bilder-Anbieter trägt man in der Oberfläche ein. |
| `NKA_AI_TIMEOUT` | Zeitlimit je Auswertungsschritt in Sekunden, Standard 1200 für das Auslesen. |
| `NKA_AI_MAX_TOKENS` | Höchstlänge der Antwort in Token, Standard 16384 (nur OpenAI-kompatible Dienste). |
| `NKA_AI_IMAGE_EDGE` | Lange Kante der Seitenbilder eines Scans in Bildpunkten, Standard 1200 (etwa 103 dpi bei A4). Erlaubt sind 600 bis 2600. |
| `NKA_OLLAMA_URL` | Adresse von Ollama, gilt weiter, solange Ollama der Anbieter ist. |
| `NKA_OLLAMA_MODEL` | Modell für Ollama. Im Compose-Profil lädt `ollama-pull` dieses Modell. |
| `NKA_OLLAMA_NUM_CTX` | Kontextgröße in Token, Standard 16384. Kleiner spart Arbeitsspeicher, zu klein schneidet lange Belege ab. |

Ein falscher Wert verhindert den Start und wird beim Start genannt, statt später als
unverständlicher Fehler bei der ersten Auswertung aufzutauchen.

Mit Docker-Secrets sieht das so aus:

```yaml
services:
  mietfuchs:
    environment:
      NKA_AI_PROVIDER: openai
      NKA_AI_URL: https://openai.inference.de-txl.ionos.com/v1
      NKA_AI_MODEL: Qwen/Qwen3.5-9B
      NKA_AI_API_KEY_FILE: /run/secrets/ki_schluessel
    secrets: [ki_schluessel]
secrets:
  ki_schluessel:
    file: ./ki-schluessel.txt
```