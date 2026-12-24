# KI-Programm verbinden (Vorschau)

Hast du auf deinem Rechner ein KI-Programm, das MCP unterstützt, kannst du es zu deinen Abrechnungen befragen:

- „Welche Objekte habe ich in Mietfuchs?“
- „Warum zahlt Wohnung 2 für 2025 so viel nach?“
- „Welche Hinweise gibt es zur Abrechnung 2025?“

MCP ist ein gemeinsames Verfahren, mit dem KI-Programme andere Programme abfragen. Mietfuchs liefert dafür das
Installationspaket `mietfuchs-ki.mcpb`. Es verbindet das KI-Programm mit deinem laufenden Mietfuchs und **liest nur**: Ändern,
löschen oder verschicken kann es nichts. Es ist etwas anderes als die [KI-Belegauswertung](ki-belegauswertung.md), die in
Mietfuchs selbst Belege liest.

**Vorschau** heißt: Was sich abfragen lässt, kann sich mit jeder Version ändern.

## Was mit den Mieterdaten geschieht

**Was das KI-Programm liest, geht an das Modell, das du dort gewählt hast.** Läuft das Modell bei einem Anbieter im Internet,
verlassen diese Daten deinen Rechner. Verantwortlich dafür bist du als Vermieter; bei einem Anbieter im Internet brauchst du in
der Regel einen Vertrag zur Auftragsverarbeitung ([Datenschutzerklärung](datenschutz.md#zugänge-für-andere-programme)). Läuft
das Modell auf deinem Rechner, bleiben sie dort, soweit das KI-Programm sie nicht selbst weitergibt.

So hältst du es klein:

- Lass „Namen und Kontaktdaten“ und „Bankdaten“ aus. Dann steht überall „Mieter A“ und „Einheit 1“. Anonym ist das nicht:
  Mieten, Flächen und Einzugsdaten passen oft nur auf einen Mieter.
- Gib nur die Objekte frei, um die es geht, und setze ein Ablaufdatum.
- Widerrufe den Zugang, wenn du ihn nicht mehr brauchst. Was das KI-Programm schon gelesen hat, holt das nicht zurück.

## Einrichten

Du brauchst ein laufendes Mietfuchs, das die Karte *Zugänge für andere Programme* hat.

### 1. Zugang anlegen

1. Öffne in Mietfuchs *Einstellungen → Zugang & Geräte*, Karte *Zugänge für andere Programme*, und klicke auf
   *+ Zugang anlegen*.
2. Gib ihm einen Namen, wähle bei „Wer benutzt den Zugang?“ den Eintrag „Eine KI“, dazu Rechte und Objekte, und klicke auf *Anlegen*.
3. Klicke auf *Schlüssel kopieren*. Mietfuchs zeigt den Schlüssel nur dieses eine Mal.

### 2. Paket herunterladen

Lade `mietfuchs-ki.mcpb` von der [Release-Seite](https://github.com/speedone/mietfuchs/releases/latest) herunter, unten unter
„Assets“. Nimm es nur von dort; wie du es prüfst, steht unter
[Download prüfen](installation.md#download-prüfen-für-fortgeschrittene).

### 3. Im KI-Programm installieren

**Claude Desktop** bringt alles mit, was das Paket braucht. Die Schritte stammen aus der
[Anleitung des Herstellers](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop),
die Menüs heißen dort englisch:

1. *Settings → Desktop app* öffnen und neben *Extensions* auf *Manage* klicken (in älteren Fassungen *Settings → Extensions*).
2. *Advanced settings* anklicken und im Abschnitt *Extension Developer* auf *Install Extension…* klicken.
3. Die Datei `mietfuchs-ki.mcpb` auswählen und den Anweisungen folgen.
4. Zwei Angaben eintragen:
   - **Adresse von Mietfuchs**: Läuft es auf demselben Rechner, passt meistens `http://localhost:3001`. Sonst die Adresse, die im
     Browser steht, wenn Mietfuchs offen ist.
   - **Schlüssel**: der kopierte Schlüssel. Laut Hersteller liegt er verschlüsselt im Schlüsselspeicher des Betriebssystems.

**Andere KI-Programme**, die `.mcpb`-Dateien annehmen, fragen nach denselben zwei Angaben. Nimmt deines keine an, siehe
[Ohne Installationspaket](#ohne-installationspaket-für-fortgeschrittene).

### 4. Ausprobieren

Frage: „Welche Objekte habe ich in Mietfuchs?“ Nennt die Antwort deine Objekte, steht die Verbindung. In Mietfuchs siehst du auf
der Karte, wann der Zugang zuletzt benutzt wurde.

## Antworten richtig lesen

- **Eine KI kann sich irren**, auch mit richtigen Daten. Es gilt, was in Mietfuchs steht. Prüfe jede Zahl dort, bevor du sie
  einem Mieter nennst.
- Fehlen in Mietfuchs noch Angaben, sind die Zahlen **vorläufig**. Das KI-Programm bekommt das ausdrücklich gesagt; ob es das
  weitergibt, liegt am Modell.
- Notizen und Dateien liest es nicht. Auch Rechtsregeln, Lexikon, Suche und Posteingang fragt es nicht ab: Was es dazu
  sagt, stammt nicht aus Mietfuchs.
- Texte aus Mietfuchs, etwa die Beschreibung einer Rechnung, sind für das Modell als Daten gekennzeichnet. Ganz ausschließen
  lässt sich nicht, dass ein Modell einem fremden Satz darin folgt. Ändern kann es in Mietfuchs trotzdem nichts.

## Wenn es nicht klappt

| Meldung oder Beobachtung | Was hilft |
| --- | --- |
| „Unter … antwortet kein Mietfuchs“ | Mietfuchs starten und die Adresse vergleichen. Danach genügt eine neue Frage |
| „… antwortet ein anderes Programm“ | Die Adresse stimmt nicht, oft ist es die Zahl am Ende (der Port). Der Schlüssel wurde nicht gesendet |
| „Dieser Schlüssel gilt nicht“ oder „Dieser Zugang ist abgelaufen“ | In Mietfuchs einen neuen Zugang anlegen und den neuen Schlüssel im KI-Programm eintragen |
| „… hat die Schnittstelle für andere Programme noch nicht“ | Mietfuchs aktualisieren |
| „Bitte legen Sie zuerst ein Passwort … fest“ | Mietfuchs im Browser öffnen und die Einrichtung abschließen |
| „Dem Zertifikat … vertraut dieser Rechner nicht“ | Siehe [Mietfuchs auf einem anderen Gerät](#mietfuchs-auf-einem-anderen-gerät) |
| „… wird auf eine andere Adresse weitergeleitet“ | Die Adresse eintragen, die nach dem Öffnen im Browser steht |
| „… ist zu groß“ | Nach einem einzelnen Objekt, Zeitraum oder Mieter fragen |
| Das KI-Programm kennt Mietfuchs nicht | KI-Programm neu starten und nachsehen, ob Adresse und Schlüssel eingetragen sind |
| „Mieter A“ statt des Namens | So ist der Zugang eingestellt. Für Namen einen neuen Zugang mit diesem Recht anlegen |

## Mietfuchs auf einem anderen Gerät

Das KI-Programm und Mietfuchs dürfen auf verschiedenen Geräten in deinem Netz laufen.

- **`http://` im Heimnetz** geht, aber Schlüssel und Daten sind dort lesbar unterwegs. Nimm es nur in einem Netz, dem du
  vertraust. Ins Internet schickt das Paket den Schlüssel ohne HTTPS nie.
- **HTTPS** geht mit einem gültigen Zertifikat, etwa über eine
  [eigene Domain](docker.md#eigene-domain-mit-gültigem-zertifikat). Ein Zertifikat, das nur auf deinem Rechner als
  vertrauenswürdig installiert ist, etwa das von Caddy, erkennt das Paket nur, wenn das KI-Programm dafür neu genug ist.
- **Das selbst erstellte Zertifikat von Mietfuchs** lehnt das Paket ab.

## Ohne Installationspaket (für Fortgeschrittene)

KI-Programme, die einen MCP-Server über einen Befehl starten, können den Adapter unmittelbar benutzen. Dafür brauchst du
[Node.js](https://nodejs.org) ab Version 20. `mietfuchs-ki.mcpb` ist ein ZIP-Archiv: Entpacke es in einen eigenen Ordner und
trage ein:

| Angabe | Wert |
| --- | --- |
| Befehl (`command`) | `node` |
| Argument (`args`) | der volle Pfad zu `server/index.mjs` im entpackten Ordner |
| Umgebungsvariable `MIETFUCHS_URL` | die Adresse, etwa `http://localhost:3001` |
| Umgebungsvariable `MIETFUCHS_KEY` | der Schlüssel |

Wo das hingehört, steht in der Anleitung deines KI-Programms, bei [LM Studio](https://lmstudio.ai/docs/app/mcp) zum Beispiel in
der Datei `mcp.json`. Der Schlüssel steht dort meist lesbar in einer Datei; gib sie nicht weiter.
