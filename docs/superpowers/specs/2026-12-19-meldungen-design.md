# Meldungen: offene Anliegen der Mieter, erledigt durch eine Arbeit (#893)

Stand 19.12.2026, Zweig `feat/meldungen`. Aus #892: Mieter melden viele Kleinigkeiten (undichtes Fenster, verstopfter
Abfluss, quietschende Tür, Nachschlüssel, Wunsch nach einem neuen Bad). Ob etwas behoben ist, erfährt der Vermieter oft
erst durch die Rechnung. Gewünscht: offene Anliegen sammeln und mit der Arbeit schließen, die sie erledigt.

Abgrenzung zu den verwandten Issues:

- **#801** (umgesetzt): Ausstattung, Prüfungen, Arbeiten, Schäden. Die Meldung baut darauf auf, ändert davon nichts
  außer dem neuen Kästchen „damit erledigt“ an der Arbeit (E4) und dem Knopf „Gerät erneuern“ (E6).
- **#901** (Dienstleister als Stammdaten): Der Handwerker bleibt freier Text an der Arbeit. Eine Arbeit ist immer eine
  erledigte (kein Tag in der Zukunft, `works.ts`); solange eine Meldung „beauftragt“ ist, steht der Handwerker in der
  Beschreibung der Meldung (Durchsicht M1). Kommt #901, bekommt die Meldung dort die Auswahl „beauftragt bei“.
- **#900** (Forderungen gegen den Mieter): Die Meldung hat keinen Betrag und keine Ursache. Forderungen entstehen aus
  Schäden mit Ursache „durch den Mieter“; eine Meldung, die sich als solcher Schaden herausstellt, wird mit „Als Schaden
  führen“ einer (E2).

## 1. Rechtlicher Rahmen (gelesen: gesetze-im-internet.de, 19.12.2026)

- **§ 535 Abs. 1 Satz 2 BGB**: Der Vermieter hat die Mietsache in einem zum vertragsgemäßen Gebrauch geeigneten Zustand
  zu überlassen und sie während der Mietzeit in diesem Zustand zu erhalten. Daraus folgt die Pflicht, gemeldete Mängel zu
  beseitigen; eine Frist nennt das Gesetz nicht.
- **§ 536c Abs. 1 BGB**: Zeigt sich im Laufe der Mietzeit ein Mangel, hat der Mieter dies dem Vermieter „unverzüglich
  anzuzeigen“. **Abs. 2**: Unterlässt er die Anzeige, schuldet er den daraus entstehenden Schaden; soweit der Vermieter
  infolge der unterlassenen Anzeige nicht Abhilfe schaffen konnte, kann der Mieter weder mindern (§ 536) noch
  Schadensersatz nach § 536a Abs. 1 verlangen noch ohne Bestimmung einer angemessenen Frist zur Abhilfe kündigen
  (§ 543 Abs. 3 Satz 1). **Folge für Mietfuchs**:
  Der Tag der Meldung ist der Tag, ab dem der Vermieter Bescheid wusste. Er ist eine Pflichtangabe der Meldung und steht
  im Verlauf. Wer meldet, steht im Feld „Gemeldet von“, das Mietverhältnis im eigenen Feld.
- **§ 536 Abs. 1 BGB**: Mindert ein Mangel die Tauglichkeit, ist die Miete kraft Gesetzes gemindert, solange er besteht
  (unerhebliche Minderungen bleiben außer Betracht). Mietfuchs rechnet keine Minderung; eine Meldung ändert kein Soll im
  Mietkonto. Das bleibt eine Zahlung oder Korrektur, die der Vermieter selbst bucht.
- **§ 536a Abs. 2 Nr. 1 BGB**: Ist der Vermieter mit der Beseitigung in Verzug, darf der Mieter den Mangel selbst
  beseitigen und Ersatz der erforderlichen Aufwendungen verlangen. Verzug setzt in der Regel eine Mahnung voraus
  (§ 286 Abs. 1 BGB; entbehrlich in Eilfällen, Abs. 2 Nr. 4; Verzug nur bei Vertretenmüssen, Abs. 4; die Mängelanzeige
  mit Aufforderung kann selbst Mahnung sein). Nach **Nr. 2** darf der Mieter auch ohne Verzug selbst beseitigen, wenn
  die umgehende Beseitigung zur Erhaltung oder Wiederherstellung der Mietsache notwendig ist (Rohrbruch). Nach
  **Abs. 1 Var. 3** schuldet der Vermieter bei Verzug Schadensersatz. **Folge**: Es gibt keine gesetzliche Frist in Tagen, aber ein liegengebliebenes Anliegen kann Geld
  kosten. Deshalb erinnert das Cockpit an offene Meldungen (E9), ohne einen Termin zu behaupten.
- **§ 538 BGB**: Veränderungen durch den vertragsgemäßen Gebrauch hat der Mieter nicht zu vertreten. Eine Meldung sagt
  nichts über die Ursache; wer die Ursache festhalten will, führt sie als Schaden (E2).
- **Wünsche sind keine Mängel** (Durchsicht S6): Ein Nachschlüssel oder ein neues Bad begründet keine Erhaltungspflicht.
  Baut der Vermieter das Bad trotzdem neu, kann das eine Modernisierung sein (§§ 555b ff., Ankündigung § 555c, Erhöhung
  § 559). Lexikon und Cockpit unterstellen deshalb keine Pflicht („Ist es ein Mangel, …“). § 555a: Der Mieter hat
  Erhaltungsmaßnahmen zu dulden (Handwerker hereinlassen), passt zum Stand „beauftragt“.
- Kleinreparaturklausel (#982): Wird eine gemeldete Kleinigkeit über die Klausel dem Mieter berechnet, geschieht das wie
  bisher an der Kostenposition der Arbeit. Die Meldung selbst kennt keinen Betrag.

Keine Rechtsfolge wird berechnet; Mietfuchs hält fest und erinnert. Kein Eintrag im Rechtsregister nötig, weil keine
Zahl und keine Frist aus einer Norm entsteht; die Normen stehen im Lexikon.

## 2. Entscheidungen

**E1 Eigener Eintrag oder Erweiterung des Schadens: Erweiterung.** Eine Meldung ist eine Zeile in `damages` mit
`kind = 'request'`; `NULL` heißt Schaden wie bisher. Gründe: Die Meldung hat dieselbe Gestalt wie der Schaden (Ort,
Mietverhältnis vorgewählt, Tag, Titel, Beschreibung, Stand offen/beauftragt/erledigt mit Tag, Arbeiten mit `damageId`,
Dokumente mit `damageId`, Platz im Baum der Unterlagen). Eine eigene Tabelle verdoppelte rund fünfzehn Stellen, die beim
Schaden schon geprüft sind: Verweise ohne Fremdschlüssel bei Arbeit und Dokument, `detachDamages`, Löschen und
Verschieben der Wohnung, Mitziehen mit dem Gerät, `crossPropertyViolations`, Ordner und Plätze, Verlauf, Rücksprung,
Backup. Und eine Meldung wird oft zum Schaden (der Wasserfleck war ein Rohrbruch); das ist dann ein Feld, kein Umzug in
eine andere Tabelle.

**E2 Was eine Meldung nicht hat.** Ursache bleibt `unknown`, Versicherung leer. Der Server lehnt eine andere Ursache oder
eine Versicherung an einer Meldung mit Satz ab (400). „Als Schaden führen“ (Feld „Art“ im Fenster, Meldung/Schaden)
macht aus der Meldung einen Schaden; zurück zur Meldung geht nur ohne Ursache und Versicherung (400 mit Satz, das
Fenster blendet die Wahl dann mit Grund aus). So bleiben die Steuer (Hinweis zur 15-%-Grenze liest nur die Ursache) und
der Weg zur Kaution unverändert.

**E2a Stand „abgelehnt oder zurückgezogen“** (Durchsicht M3): Ein Wunsch wird abgelehnt, eine Meldung zurückgezogen.
Neuer Stand `declined` für Meldung und Schaden, ohne Tag; nicht offen (Cockpit, „Nur offene“, Auswahl an der Arbeit).
Eine Arbeit mit „damit erledigt“ ändert ihn nicht. Dafür baut Schritt 0151 die Tabelle neu (Bedingung des Stands); die
Bedingung `damages_kind_known` kommt im selben Neubau dazu (neue Spalte und Bedingung getrennt wie 0085/0086).

**E3 Felder.** Titel („Was wurde gemeldet“, Beispiel „Abfluss im Bad verstopft“), Gemeldet am (Spalte `noticed_on`,
Pflicht, nicht in der Zukunft), Gemeldet von, Wo (Haus, Wohnung, Gerät), Mietverhältnis (vorgewählt das einzige der
Wohnung am Tag der Meldung, wie beim Schaden, `soleTenancyOf`), Beschreibung, Stand (offen, beauftragt, erledigt mit
Tag). Kein Datum für „zu erledigen bis“: Das Gesetz nennt keine Frist, und ein erfundenes Datum täuschte eine vor.

**E4 Erledigen über eine Arbeit.** Neues Feld im Rumpf von `POST /api/works` und `PUT /api/works/:id`:
`damageDone: true` setzt den verknüpften Eintrag (Schaden oder Meldung) im selben Schreibvorgang auf „erledigt“ mit dem
Tag der Arbeit, wenn er noch nicht erledigt ist. Ohne das Feld bleibt alles wie bisher. Liegt der Tag der Arbeit vor dem
Tag der Meldung, 400 mit Satz (dieselbe Regel wie „Erledigt am“ in `prepare`, geprüft vor jedem Schreiben). Randfälle
(Durchsicht S4): Ein später geänderter Tag der Arbeit zieht den Tag der Meldung nicht nach; eine gelöschte Arbeit lässt
die Meldung erledigt; ein PUT mit neuer `damageId` erledigt nur den neuen Eintrag; ein erledigter oder abgelehnter
Eintrag bleibt, wie er ist; ein anderer Wert als ja/nein ist 400. Ohne `damageId` wird das Feld übergangen. Im Fenster der
Arbeit ein Kästchen „Meldung damit erledigt“ (bzw. „Schaden damit erledigt“), sichtbar nur, solange der gewählte Eintrag
nicht erledigt ist; angehakt vorbelegt, wenn die Arbeit aus einer Meldung angelegt wird. Ein Schaden bleibt ohne
Vorbelegung, denn dort folgen oft mehrere Arbeiten und die Versicherung. Ein Vorgang, eine Gruppe im Verlauf.

**E5 Kleinigkeiten ohne Rechnung.** An der Zeile der offenen Meldung im Menü „Erledigt“: setzt den Stand auf erledigt mit
heute (`PUT /api/damages/:id` mit `status`, `doneOn` und `ifUnchanged`). Im Fenster wie bisher über „Stand“.

**E6 Kette bis zur Ausstattung.** Eine Arbeit der Art Erneuerung an einem Gerät zeigt schon den Hinweis auf „Erneuern“.
Neu daneben der Knopf „Gerät erneuern“ (bei Änderungen „Speichern und Gerät erneuern“), der das Fenster „Erneuern“ des
Geräts öffnet; nicht bei einem schon ausgebauten oder ersetzten Gerät. So führt Meldung „Bad erneuern“ → Arbeit
Erneuerung → neues Gerät ohne Umweg über den Reiter „Geräte“.

**E7 Anzeige auf der Seite Ausstattung & Wartung.**

- Reiter „Anstehend“: Karte „Offene Meldungen (n)“ über den Prüfungen, nur wenn es offene gibt; je Zeile Tag, Titel,
  Wo, Mieter, Stand, Knöpfe „Bearbeiten“ und Menü „Arbeit anlegen“, „Erledigt“, „Dokument anlegen“. Älteste zuerst
  (wer am längsten wartet). Im Seitenkopf daneben „+ Meldung anlegen“.
- Reiter „Erledigt & Schäden“ (Beschriftung bleibt, Sprungziele bleiben): Meldungen in derselben Liste mit Art
  „Meldung“, im Kopf „+ Meldung anlegen“; die Filter heißen „Nur Schäden und Meldungen“ und „Nur offene“.
- Leerzustand nennt die Meldung.

**E7a Texte** (Durchsicht S1, M2): Das Fenster heißt „Meldung anlegen/bearbeiten“, Fehlersätze nennen die Meldung, der
Bezug eines Dokuments heißt „Meldung …“ und zieht beim Wechsel der Art mit (`followDamageDocuments`), das Feld an der
Arbeit heißt „Zur Meldung oder zum Schaden“ mit „Meldung:“ vor einer Meldung, der Verlauf sagt „Meldung angelegt/
geändert/gelöscht“ (Titel aus der Zeile, `renamedSubject`). Eine Meldung belegt beim Dokument keine Art vor (K1).

**E8 Bei Wohnung und Mieter.** Im Baum der Unterlagen steht eine Meldung unter einer eigenen Gruppe „Meldungen“ neben
„Schäden“ (Haus, Wohnung, Gerät wie beim Schaden), mit Mietverhältnis zusätzlich als Verweis im Ordner des Mieters
unter „Meldungen“, auch ohne Datei (wie #892 für Schäden). Die Gruppen erscheinen nur mit Inhalt; ohne Meldungen sieht
der Baum aus wie bisher (Ordnernamen des ZIP unverändert). Im Steckbrief der Wohnung „Meldung: …“ statt „Schaden: …“.

**E9 Cockpit („Demnächst fällig“).** Eine Sammelzeile je Objekt `requestsOpen` mit Zahl und Tag der ältesten offenen
Meldung (Stand offen oder beauftragt), `date` heute wie `dutiesMissingDate`, Sprung in den Reiter „Anstehend“. Nicht in
der Kalenderdatei (kein Termin). Schäden erscheinen dort weiterhin nicht (Voreinstellung bleibt).

**E10 Termine.** Bleiben, wie sie sind; der bisherige Behelf (einmaliger Termin) wird nicht umgewandelt, denn ein Termin
kennt weder Mieter noch Ort zuverlässig. Eine Meldung bekommt keinen Termin. Die Anleitung nennt den neuen Weg.

## 3. Daten

- **Schritte `0150_meldung` und `0151_meldung_bedingungen`** (vorläufige Nummern; die offenen PRs #1047 und #1048 belegen
  0150 und 0151, beim Mergen wird umnummeriert): 0150 `ALTER TABLE damages ADD kind text`, 0151 Neubau von `damages` mit
  `damages_status_known` samt `declined` und `damages_kind_known` (`kind IS NULL OR kind = 'request'`). Keine
  Datenanweisung: Jede bestehende Zeile ist ein Schaden. `toDamage` liest alles außer `request` als `null`.
- **Typ**: `Damage.kind: 'request' | null`.
- **Journal**: Die Trigger entstehen beim Öffnen; Beschriftung der Spalte „Art“ (Meldung/Schaden) in journalView.ts. Der
  Titel einer Gruppe nennt die Meldung als „Meldung“ (Sätze der Routen bleiben „Schaden …“, weil die Route beides
  schreibt; der Satz der Gruppe sagt „Schaden oder Meldung“ nicht, sondern der Titel aus der Zeile).
- **Rücksprung**: nichts zu tun (Tabelle bekannt, Spalte über `PRAGMA table_info`).
- **Backup, Vorversion, Umzug**: ganze Datenbank, die Spalte reist mit. Ein Backup von vor 0150 läuft beim Einspielen
  durch die Kette und kommt ohne Meldungen an. `crossPropertyViolations` unverändert (dieselben Verweise).
- **Eingefrorener Eingang, Validator, Umstieg**: kennen `damages` nicht (die `db.json` kannte keine Schäden); nichts zu tun.
- **Migrationstest**: Marke in `VEROEFFENTLICHT`, `LAST_STEP_INDEX` und `undoLastStep` in api-umzug.test.ts auf 0150.
- **Datenschutz**: Die Meldung kann Namen nennen; sie bleibt lokal, steht nicht in der Kalenderdatei.

## 4. Tests (vorher rot)

- api-meldungen.test.ts: Anlegen, Ursache/Versicherung an einer Meldung abgelehnt, Wechsel in beide Richtungen,
  `damageDone` an der Arbeit (POST und PUT, Tag vor der Meldung 400, ohne `damageId` übergangen, ein erledigter bleibt mit
  seinem Tag), Voreinstellung (ohne `kind` ein Schaden wie bisher, `kind` in der Antwort `null`).
- fristen: `requestsOpen` mit Zahl und ältestem Tag, ohne Meldung kein Eintrag, erledigte zählen nicht, Schäden zählen
  nicht, nicht im Kalender.
- archiveTree: Gruppe „Meldungen“ an Wohnung und Mieter, ohne Meldung kein Knoten.
- Client: damageForm (Art, Rumpf, Zeilen), Liste und Karte, Kästchen im Fenster der Arbeit, Knopf „Gerät erneuern“,
  upcomingView-Zeile.
