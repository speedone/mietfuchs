# KI-Programm verbinden (Vorschau)

Hast du auf deinem Rechner ein KI-Programm, das MCP unterstützt, kannst du es zu deinen Häusern befragen:

- „Welche Objekte habe ich in Mietfuchs?“
- „Warum zahlt der Mieter im Erdgeschoss für 2025 so viel nach?“
- „Welche Hinweise gibt es zur Abrechnung 2025?“
- „Welche Kosten sind gegenüber dem Vorjahr am stärksten gestiegen?“
- „Wer ist mit der Miete im Rückstand, seit wann und mit wie viel?“
- „Was steht in den nächsten drei Monaten an?“
- „Bei welchen Zählern fehlt für 2025 eine Ablesung?“
- „Welche Belege im Eingang sind noch keiner Position zugeordnet?“
- „Welche Frist gilt für die Abrechnung 2025, und wo steht das?“

Lesen kann es Objekte, Wohnungen und Mietverhältnisse, Abrechnungen mit Rechenweg, Kosten, Zähler und Verbrauch, Mietkonten,
Ratenvereinbarungen und Kautionen, Fristen, Leerstand, Einnahmen und Ausgaben sowie die Belege im Eingang. Es kann in den
freigegebenen Daten suchen und in den Rechtsregeln und im Lexikon von Mietfuchs nachschlagen. Die ganze Liste steht unter
[Schnittstelle](schnittstelle.md#abfragen).

MCP ist ein gemeinsames Verfahren, mit dem KI-Programme andere Programme abfragen. Mietfuchs liefert dafür das
Installationspaket `mietfuchs-ki.mcpb`. Es verbindet das KI-Programm mit deinem laufenden Mietfuchs und **liest nur**: Ändern,
löschen oder verschicken kann es nichts. Es ist etwas anderes als die [KI-Belegauswertung](ki-belegauswertung.md), die in
Mietfuchs selbst Belege liest.

**Vorschau** heißt: Was sich abfragen lässt, kann sich mit jeder Version ändern.

## Was mit den Mieterdaten geschieht

**Was das KI-Programm liest, geht an das Modell, das du dort gewählt hast.** Läuft das Modell bei einem Anbieter im Internet,
verlassen diese Daten deinen Rechner, auch die Namen deiner Mieter, ihre Mieten und Rückstände. Verantwortlich dafür bist du als Vermieter; bei einem Anbieter im Internet brauchst du in
der Regel einen Vertrag zur Auftragsverarbeitung ([Datenschutzerklärung](datenschutz.md#zugänge-für-andere-programme)). Läuft
das Modell auf deinem Rechner, bleiben sie dort, soweit das KI-Programm sie nicht selbst weitergibt.

So hältst du es klein:

- Lass „Kontakt- und Bankdaten“ aus, dann fehlen Telefon, E-Mail, abweichende Anschrift, IBAN und die Marktlokation der Zähler. In freien Texten, etwa
  der Beschreibung einer Rechnung, filtert Mietfuchs nichts.
- Gib nur die Objekte frei, um die es geht, und setze ein Ablaufdatum.
- Widerrufe den Zugang, wenn du ihn nicht mehr brauchst. Was das KI-Programm schon gelesen hat, holt das nicht zurück.

## Einrichten

Du brauchst ein laufendes Mietfuchs, das die Karte *Zugänge für andere Programme* hat.

### 1. Zugang anlegen

1. Öffne in Mietfuchs *Einstellungen → Zugang & Geräte*, Karte *Zugänge für andere Programme*, und klicke auf
   *+ Zugang anlegen*.
2. Gib ihm einen Namen, wähle bei „Wer benutzt den Zugang?“ den Eintrag „Eine KI“, dazu Rechte und Objekte, und klicke auf *Anlegen*.
3. Klicke auf *Schlüssel kopieren* und trag ihn gleich im KI-Programm ein (Schritt 3). Mietfuchs zeigt ihn nur dieses eine Mal.
4. Unter dem Schlüssel steht die Adresse der Schnittstelle. *Adresse kopieren* legt sie in die Zwischenablage; du brauchst sie
   ebenfalls in Schritt 3.

### 2. Paket herunterladen

Unter dem neuen Schlüssel lädst du es mit *Paket für KI-Programme herunterladen*. Oder du holst `mietfuchs-ki.mcpb` von der
[Release-Seite](https://github.com/speedone/mietfuchs/releases/latest), unten unter „Assets“. Nimm es nur von dort; wie du es prüfst, steht unter
[Download prüfen](installation.md#download-prüfen-für-fortgeschrittene).

### 3. Im KI-Programm installieren

**Claude Desktop** bringt alles mit, was das Paket braucht. Die Schritte stammen aus der
[Anleitung des Herstellers](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop),
die Menüs heißen dort englisch:

1. *Settings → Desktop app* öffnen und neben *Extensions* auf *Manage* klicken (in älteren Fassungen *Settings → Extensions*).
2. *Advanced settings* anklicken und im Abschnitt *Extension Developer* auf *Install Extension…* klicken.
3. Die Datei `mietfuchs-ki.mcpb` auswählen und den Anweisungen folgen.
4. Zwei Angaben eintragen:
   - **Adresse von Mietfuchs**: die mit *Adresse kopieren* kopierte Adresse. Das Programm für Windows und macOS nutzt meist
     `http://127.0.0.1:17517`; ist dieser Anschluss belegt, nimmt es einen anderen. Bei Docker, unter Linux und bei der einzelnen
     Programmdatei ist es meist `http://localhost:3001`.
   - **Schlüssel**: der kopierte Schlüssel. Laut Hersteller liegt er verschlüsselt im Schlüsselspeicher des Betriebssystems.

**Andere KI-Programme**, die `.mcpb`-Dateien annehmen, fragen nach denselben zwei Angaben. Nimmt deines keine an, siehe
[Ohne Installationspaket](#ohne-installationspaket-für-fortgeschrittene).

### 4. Ausprobieren

Frage: „Welche Objekte habe ich in Mietfuchs?“ Nennt die Antwort deine Objekte, steht die Verbindung. In Mietfuchs siehst du auf
der Karte, wann der Zugang zuletzt benutzt wurde.

## Antworten richtig lesen

- **Eine KI kann sich irren**, auch mit richtigen Daten. Es gilt, was in Mietfuchs steht. Prüfe jede Zahl dort, bevor du sie
  einem Mieter nennst.
- Läuft der Zeitraum noch, sind keine Kosten erfasst oder fehlen Angaben, sind die Zahlen **vorläufig**, auch ein Guthaben. Das
  KI-Programm bekommt das mit dem Grund gesagt; ob es das weitergibt, liegt am Modell.
- Hast du für ein Objekt noch keine Mietzahlung erfasst, steht das laufende Jahr als offen da. Auch das bekommt das KI-Programm
  gesagt: Ein Rückstand sagt dort nichts über deine Mieter.
- Notizen und Dateien liest es nicht. Von einem Beleg im Eingang kennt es Datum, Betrag und Rechnungssteller, soweit
  Mietfuchs sie ausgelesen hat, dazu den Dateinamen.
- **Findet die Suche nichts, kann das am Zugang liegen**: Telefon, E-Mail und IBAN findet sie nur mit „Kontakt- und
  Bankdaten“. Ein Zugang für einzelne Objekte erfährt nichts von Belegen ohne Objekt.
- Zu Rechtsfragen kann es die Regeln nachschlagen, mit denen Mietfuchs arbeitet, mit Fundstelle und Rechtsstand. Frag nach der
  Fundstelle: Nennt es keine, stammt die Aussage vielleicht nicht aus Mietfuchs. Eine Rechtsberatung ist beides nicht.
- Texte aus Mietfuchs, etwa die Beschreibung einer Rechnung oder der Name einer Datei, sind für das Modell als Daten gekennzeichnet. Ganz ausschließen
  lässt sich nicht, dass ein Modell einem fremden Satz darin folgt. Ändern kann es in Mietfuchs trotzdem nichts.

## Wenn es nicht klappt

| Meldung oder Beobachtung | Was hilft |
| --- | --- |
| „Unter … antwortet kein Mietfuchs“ | Mietfuchs starten und die Adresse mit der in der Karte vergleichen; im Programm für Windows und macOS kann sie sich nach einem Neustart ändern. Danach genügt eine neue Frage |
| „Im Feld für die Adresse steht der Schlüssel“ | Die zwei Angaben sind vertauscht |
| „… antwortet ein anderes Programm“ | Die Adresse stimmt nicht, oft ist es die Zahl am Ende (der Port). Der Schlüssel wurde nicht gesendet |
| „Dieser Schlüssel gilt nicht“ oder „Dieser Zugang ist abgelaufen“ | In Mietfuchs einen neuen Zugang anlegen und den neuen Schlüssel im KI-Programm eintragen |
| „… hat die Schnittstelle für andere Programme noch nicht“ | Mietfuchs aktualisieren |
| „Bitte legen Sie zuerst ein Passwort … fest“ | Mietfuchs im Browser öffnen und die Einrichtung abschließen |
| „Dem Zertifikat … vertraut dieser Rechner nicht“ | Siehe [Mietfuchs auf einem anderen Gerät](#mietfuchs-auf-einem-anderen-gerät) |
| „… wird auf eine andere Adresse weitergeleitet“ | Mietfuchs unter der Adresse öffnen, zu der weitergeleitet wird, und dort *Adresse kopieren* |
| „… führt zu einer Adresse außerhalb Ihres Netzes“ | Den Namen durch die Adresse aus Zahlen ersetzen oder HTTPS benutzen |
| „… ist zu groß“ | Nach einem einzelnen Objekt, Zeitraum oder Mieter fragen |
| Bei vielen Wohnungen fehlen Einträge in der Antwort | Lange Listen bekommt das KI-Programm in Teilen, mit dem Hinweis, wie es den Rest holt. Tut es das nicht, bitte es darum: „Hole auch die übrigen Teile“. Oder frag enger, etwa nach einem Mieter oder einem Zähler |
| Das KI-Programm kennt Mietfuchs nicht | KI-Programm neu starten und nachsehen, ob Adresse und Schlüssel eingetragen sind |

## Mietfuchs auf einem anderen Gerät

Das KI-Programm und Mietfuchs dürfen auf verschiedenen Geräten in deinem Netz laufen.

- **`http://` im Heimnetz** geht, aber Schlüssel und Daten sind dort lesbar unterwegs. Nimm es nur in einem Netz, dem du
  vertraust. Führt die Adresse ins Internet, schickt das Paket den Schlüssel ohne HTTPS nicht.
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
| Umgebungsvariable `MIETFUCHS_URL` | die mit *Adresse kopieren* kopierte Adresse |
| Umgebungsvariable `MIETFUCHS_KEY` | der Schlüssel |

Wo das hingehört, steht in der Anleitung deines KI-Programms, bei [LM Studio](https://lmstudio.ai/docs/app/mcp) zum Beispiel in
der Datei `mcp.json`. Der Schlüssel steht dort meist lesbar in einer Datei; gib sie nicht weiter.
