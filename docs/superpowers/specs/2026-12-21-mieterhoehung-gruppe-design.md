# Mieterhöhung für eine Gruppe von Wohnungen (#1044)

Aufbauend auf der Übersicht der Mieterhöhungen (#1067, Zweig `feat/mieterhoehung-uebersicht`). Aus #1041 abgetrennt.

**Wunsch:** Wer mehrere Wohnungen mit denselben drei Vergleichswohnungen erhöht, legt sie einmal für eine Gruppe fest
und bekommt je Mietverhältnis ein eigenes Schreiben. Rechtsgrundlage: § 558a Abs. 2 Nr. 4 BGB („hierbei genügt die
Benennung von drei Wohnungen“), je Verlangen. Die Einträge im Register (`bgb.rent-comparables-equipment`, Fristen,
Kappungsgrenze) gelten unverändert; die Gruppe ändert nichts an der Rechnung eines einzelnen Verlangens.

## 1. Entscheidungen zu den offenen Fragen

**Wo die Gruppe steht: nirgends außer im Fenster.** Keine Tabelle, keine Migration. Gründe:

- Rechtlich gibt es keine Gruppe. Jedes Schreiben ist ein eigenes Verlangen mit eigener eingefrorener Grundlage
  (`RentIncreaseBasis`, wie heute). Eine gespeicherte Gruppe wäre eine zweite Wahrheit neben den Grundlagen, die nach
  dem Anlegen nichts mehr bewirkt (die Grundlage ändert sich nie), aber beim Löschen, Rücksprung, Backup und Umzug
  mitgezogen werden müsste.
- Eine Runde wiederholt sich frühestens nach 15 Monaten; die Auswahl in der Übersicht (Filter „Jetzt möglich“, Größe,
  Suche) ist dann in wenigen Klicks neu getroffen, die Vergleichswohnungen haben sich bis dahin ohnehin geändert.
- Was zusammengehört, zeigt sich nach dem Anlegen trotzdem: Die Übersicht nennt je Zeile das offene Verlangen, und
  `comparableIn` zählt, wo die Wohnung als Vergleich dient.

Kein Zwischenspeichern: Wie das Fenster „Mieterhöhung“ hält das Gruppenfenster seine Eingaben, bis es geschlossen wird
(Rückfrage beim Schließen mit Änderungen, Baustein `Drawer`).

**Gerechnet wird in einem Durchgang auf dem Server.** `POST /api/rent-increase-group/plan` liest den Bestand einmal und
rechnet je Mitglied `planEarliestRentIncrease` mit derselben Vergleichsmiete; die Antwort trägt je Mitglied den Plan
mit Marke. Angelegt wird mit `POST /api/rent-increase-group` in **einem** Schreibvorgang und **einer** Transaktion:
alle Entwürfe oder keiner, ein Eintrag im Verlauf („Mieterhöhungen für mehrere Wohnungen als Entwurf angelegt“).

## 2. Ablauf

1. **Übersicht** (#1067): neue erste Spalte mit Auswahlkästchen je Zeile, oben „Alle auswählen“ wie auf der Seite
   Kosten (#1012, `SelectAllRow`). Wählbar sind Zeilen mit Vergleichsmiete (`rentKind` frei, oder Staffelmiete nach der letzten Stufe,
   Integrationsdurchsicht S2), Stand „Jetzt möglich“,
   „Später möglich“ oder „Nicht möglich“ unter Vorbehalt der Vergleichsmiete (ohne eingegebene Vergleichsmiete kann
   der Mehrbetrag noch steigen); nicht wählbar: Indexmiete, Staffelmiete während der Laufzeit (§ 557a Abs. 2 Satz 2 BGB), ausgeschlossen, Angaben fehlen, Verlangen
   offen (der Grund steht im `title` und als Text für Vorleser). Über der Tabelle, sobald etwas gewählt ist:
   „Gruppe bilden (N)“. Eine Gruppe hat mindestens zwei Mitglieder; ein einzelnes Mietverhältnis geht über
   „Mieterhöhung“ in der Zeile.
2. **Fenster „Mieterhöhung für mehrere Wohnungen“** (Seitenfenster, Breite wie die Übersicht):
   - **Für alle Schreiben**: Zugang beim Mieter (leer: je Mietverhältnis frühestmöglich), die drei Bestätigungen
     (alle Änderungen eingetragen, Wohnraum, keine Drittmittel) als je ein Kästchen „für alle ausgewählten
     Mietverhältnisse“, je Objekt der Gruppe die Angabe zur Kappungsgrenzen-Verordnung (vorbelegt vom Objekt), die
     **drei Vergleichswohnungen** (Auswahl „Aus Ihrem Bestand“ oder von Hand, wie im Fenster: `comparableUnitOptions`,
     `takeComparable`), die Vergleichsmiete je m² (folgt der niedrigsten der drei: `followComparables`), qualifizierter
     Mietspiegel ja/nein, mehrere Vermieter, die zwei Bestätigungen zu Vermietern und Mietern, ein freier Absatz,
     Aufschlüsselung des Monatsbetrags. Begründungsmittel ist fest „Drei Vergleichswohnungen“ (das ist der Sinn der
     Gruppe); eigene Texte je Schreiben gibt es hier nicht, es gelten die Vorlagen.
   - **Je Wohnung**: nur die Merkmale mit Zu- oder Abschlag (#831, dieselben Felder wie im Fenster) in einer
     aufklappbaren Zeile. Alles andere (Fläche, Empfänger, Miete am Stichtag) kommt aus dem Bestand; was fehlt, steht
     als Grund und wird im Fenster des Mietverhältnisses ergänzt.
   - **Ergebnis je Wohnung vor dem Anlegen** (Tabelle, gerechnet nach 400 ms Pause wie die Übersicht): Wohnung, Mieter,
     bisherige Miete, neue Miete und Mehrbetrag, Zugang und Wirksamwerden, Stand: „Möglich“, „Nicht möglich“ mit dem
     ersten Grund, „Unter X Mehrbetrag“ (Mindestbetrag der Übersicht, gemerkt), „Angaben fehlen“ mit der Angabe. Je
     Zeile ein Kästchen „Schreiben anlegen“: vorbelegt bei „Möglich“, aus bei „Unter …“ (einschaltbar), gesperrt bei
     „Nicht möglich“ und „Angaben fehlen“.
   - **„N Schreiben als Entwurf anlegen“**: legt alle angehakten an oder keines. Danach zeigt das Fenster je Zeile
     „Entwurf angelegt“ mit „Öffnen“ (das Fenster „Mieterhöhung“ dieses Mietverhältnisses, dort Drucken und Versand wie
     bisher) und „Schließen“ führt zurück in die Übersicht, neu geladen.

## 3. Vergleichswohnungen aus der Gruppe, Sperre nur für die eigene Wohnung

Ursprünglich diente eine Wohnung der Gruppe keinem Mitglied als Vergleich (eine Regel von Mietfuchs, kein Wortlaut des
Gesetzes). Nach der Rückmeldung in #1041 (20.12.2026: 60 Wohnungen in einem Haus, die Vergleichswohnungen kommen meist
aus derselben Gruppe) neu geprüft:

- § 558a Abs. 2 Nr. 4 BGB („entsprechende Entgelte für einzelne vergleichbare Wohnungen“) schließt Wohnungen des
  Vermieters und desselben Hauses nicht aus. Die Benennung ist kein Beweis, sie soll den Mieter in die Lage versetzen,
  die Erhöhung nachzuvollziehen und die **gezahlte Miete**, das **gegenwärtige Mietniveau**, zu prüfen (BGH, Urteil vom
  18.12.2019, VIII ZR 236/18, Rn. 15, 20 bis 22). Im Prozess entscheidet ohnehin ein Gutachten (Rn. 24).
- Genannt wird die Miete beim Zugang. Die eigene Erhöhung einer Vergleichswohnung wirkt frühestens ab dem dritten Monat
  nach ihrem Zugang (§ 558b Abs. 1 BGB); gehen alle Schreiben am selben Tag zu, ist die genannte Zahl richtig, und kein
  Schreiben stützt sich auf die geplante Miete eines anderen. Eine Rechtsprechung, die das ausdrücklich behandelt, war
  nicht auffindbar; die Antwort folgt aus Wortlaut und Zweck.
- Die eigene Wohnung ist keine Vergleichswohnung für sich selbst: Verglichen wird die eigene Miete mit anderen Wohnungen
  (Rn. 22). Ein solches Schreiben hätte nur zwei taugliche Vergleichswohnungen; keine Kürzung heilt das.

Daraus:

- **Auswahl**: `GET /api/rent-increase-group/comparables?tenancies=a,b,c` (alle Mitglieder, angehakt oder nicht) bietet
  die Wohnungen wie `rentComparablesOf` an, die Wohnungen der Mitglieder (auch die des ersten, an dem die Auswahl misst)
  mit `groupMember` („· gehört zu dieser Gruppe“).
  Die Miete ist die des laufenden Monats, nie eine geplante. Ist eine davon gewählt, sagt der Hinweis
  `GROUP_COMPARABLES_NOTE` (client/src/rentIncreaseGroupForm.ts), dass ihre laufende Miete zählt und ihr eigenes Schreiben
  einzeln geht.
- **Sperre je Mitglied** (Plan und Anlegen): `ownComparableProblem(comparables, unit, units, properties)` in
  server/src/rentIncreaseGroup.ts. Nennt eine Vergleichswohnung (`unitId`) die eigene Wohnung des Mitglieds (oder ein
  Zimmer darin bzw. die Wohnung um sein Zimmer), trägt der Plan dieses Mitglieds `comparableProblem` mit dem Satz „Die
  eigene Wohnung ist eine der Vergleichswohnungen (Vergleichswohnung N: Objekt, Wohnung). Legen Sie dieses Schreiben
  einzeln mit anderen Vergleichswohnungen an.“ Die Zeile heißt „Nur einzeln“ und ist gesperrt; angehakt lehnt das
  Anlegen mit dem Namen ab (400). Die übrigen Mitglieder gehen. Von Hand eingegebene Wohnungen kennt Mietfuchs nicht.
- Dieselbe Prüfung gilt im **Fenster eines Mietverhältnisses** (`POST …/rent-increases`, `mode: 'single'`): Die eigene
  Wohnung bietet die Auswahl dort schon nicht an; der Server lehnt sie auch ab.
- Der Hinweis aus #1041 gilt weiter: Ist für eine angebotene Wohnung selbst ein Verlangen offen, sagt es die Option; im
  Fenster des Mietverhältnisses nennt `comparableUses` die Verlangen, die seine Wohnung als Vergleich nennen.

## 4. Rechnung je Mitglied

`groupMemberRequest(shared, member, property)`: der Rumpf eines Verlangens nach der Vergleichsmiete, wie das Fenster ihn
schickt: `kind: 'comparison'`, Zugang (oder keiner), die drei Bestätigungen, `rentCap` des Objekts aus dem Fenster,
`comparisonCentsPerM2` der Gruppe, die Merkmale des Mitglieds. Fläche, Betriebskostenanteil, verlangte Miete fehlen
(die Rechnung nimmt die Wohnfläche; eine Inklusivmiete braucht den Betriebskostenanteil und steht dann unter „Angaben
fehlen“).

`planEarliestRentIncrease` je Mitglied; der eingefrorene Rumpf trägt den Zugang des Plans ausdrücklich
(`receivedOn: plan.receivedOn`), damit die Grundlage dieselbe Rechnung ergibt wie das Fenster (Gleichheit als Test).

Das Schreiben je Mitglied: die gemeinsamen Angaben, Empfänger der Mieter des Mietverhältnisses (`tenantName`), die
Prüfung des Briefkopfs je Objekt (`rentSenderWarning`). Das Anlegen ist der Weg von `POST …/rent-increases`,
herausgelöst in `prepareRentIncreaseDraft(db, ctx, request, letter, token, day)` (index.ts), damit beide Routen
dieselben Prüfungen laufen (Marke, offenes Verlangen, `draftProblem`, strenge Prüfung des Schreibens, Ankündigungen,
`buildBasis`). Fällt ein Mitglied durch, wirft die Route; die Transaktion legt nichts an, die Antwort (409 oder 400)
nennt Mitglied und Grund, und das Fenster rechnet neu.

## 5. Schnittstellen

- `GET /api/rent-increase-group/comparables?tenancies=…` → `RentComparableOffer` (404 ohne Mitglied).
- `POST /api/rent-increase-group/plan` `{ shared, members: [{ tenancyId, features }] }` →
  `{ members: [{ tenancyId, plan: RentIncreasePlanView, open, comparableProblem }], senders }`. `comparableProblem` ist
  die Sperre je Mitglied aus Abschnitt 3; eine ungleiche Gruppe (zwei Mitglieder dasselbe Mietverhältnis, Zimmer und
  Wohnungen gemischt, ein Mitglied ohne Vergleichsmiete, unter 2 oder über 200 Mitglieder) gibt 400 mit Satz.
- `POST /api/rent-increase-group` `{ shared, letter, members: [{ tenancyId, features, token }] }` → 201
  `{ created: RentIncreaseView[] }`; 409 bei geänderter Rechnung mit den neuen Plänen; 400 mit Satz sonst.
- `shared`: `{ receivedOn, allStepsEntered, residential, noThirdPartyFunds, rentCaps: { [propertyId]: RentCapAnswer },
  comparisonCentsPerM2 }`; `letter`: `RentIncreaseLetterInput` ohne Empfänger.

## 6. Voreinstellung und Grenzen

- Ohne Auswahl ist die Übersicht wie in #1067; das Fenster eines Mietverhältnisses bleibt, wie es ist (bis auf die
  serverseitige Ablehnung der eigenen Wohnung als Vergleich).
- Nicht in diesem Schritt: eine Gruppe merken, Mietspiegel oder Gutachten als gemeinsames Begründungsmittel. Alle
  Schreiben auf einmal drucken und eine verlangte Miete je Wohnung kamen mit #1075 (Abschnitt 9).
- Keine Migration.

## 7. Gegenprüfung des Entwurfs (frischer Kontext) und was sich daraus ändert

Die Befunde gelten alle; sie gehen den Abschnitten oben vor.

- **M1, M2: was am Ort oder am Absender hängt, steht je Objekt.** Eine Gruppe darf Objekte mischen. Je Objekt der
  Gruppe stehen deshalb: Kappungsgrenzen-Verordnung, qualifizierter Mietspiegel ja/nein/weiß nicht (bei „ja“ seine
  Angaben, § 558a Abs. 3 BGB), mehrere Vermieter, die Bestätigung „alle Vermieter genannt“ (gesperrt ohne Namen und
  Briefpapier, `rentSenderWarning` je Objekt, wie im Fenster) und der Absender als Text. Gemeinsam bleiben nur die drei
  Vergleichswohnungen mit der Vergleichsmiete, Zugang, die drei Bestätigungen zur Rechnung, freier Absatz und
  Aufschlüsselung. Rumpf: `letter` (gemeinsam) und `properties: { [id]: { rentCap, qualifiedSurvey, qualified,
  severalLandlords, allLandlordsNamed } }`; je Mitglied setzt der Server daraus das Schreiben zusammen und prüft es
  streng wie das Fenster.
- **M3: Empfänger je Zeile.** Jede Zeile zeigt „An“ mit dem Namen aus dem Mietverhältnis, änderbar (`recipientName` je
  Mitglied); die Bestätigung „alle Mieter laut Vertrag genannt“ steht unter der Tabelle und gilt für die sichtbare
  Liste.
- **S4: Die Sperre gilt den Mitgliedern, die ein Schreiben bekommen** (`include`). Überholt durch Abschnitt 3 in der
  neuen Fassung: Jede Wohnung der Gruppe ist angeboten, gesperrt ist nur das Schreiben des Mitglieds, dessen eigene
  Wohnung genannt ist; das Anlegen prüft nur die angehakten.
- **S5: Miete am Stichtag und Betriebskostenanteil je Zeile.** Fehlt eine davon (`needs` `rentAtCapDate`,
  `operatingCosts`), öffnet die Zeile das Feld („Miete am {Stichtag}“ mit `rentAtCapDateOn` aus dem Plan,
  „Enthaltene Betriebskosten“), wie im Fenster; danach rechnet sie neu. Je Mitglied darum im Rumpf zusätzlich
  `rentAtCapDateCents`, `rentAtCapDateOn`, `operatingCostsCents`.
- **S6: Stand „Zugang erst ab …“.** Liegt der gemeinsame Zugang vor dem frühesten eines Mitglieds (`notYet`), sagt die
  Zeile „Zugang frühestens am …“; das Schreiben lässt sich anlegen wie im Fenster. Unter der Tabelle: Versandt werden
  kann jedes Schreiben, wie im Fenster, nur zum Zugang, mit dem es gerechnet ist.
- **S7: Gleichheit.** Der Test vergleicht mit dem Fenster bei demselben ausdrücklichen Zugang (so steht es oben). Verlangt
  wird je Wohnung der Höchstbetrag; weniger verlangt man im Fenster des Mietverhältnisses. Das sagt das Fenster.
- **S8: einmal lesen.** Abschlüsse, Heizkostenabrechnungen, Heizanlagen, Einstellungen, Briefpapier und Vorlagen liest
  das Anlegen einmal je Anfrage (`DraftSources`), nicht je Mitglied. Die Route steht in `journalRoutes.ts`
  („Mieterhöhungen für mehrere Wohnungen als Entwurf angelegt“); ein Rücksprung nimmt alle Entwürfe der Gruppe als einen
  Schritt zurück. Sie spannt Objekte und steht in server/src/CLAUDE.md unter „Ohne Prüfung, mit Grund“ (jedes Mitglied
  nennt sein Mietverhältnis, die Gruppe darf Objekte mischen).

## 8. Beim Bauen entschieden

- **Qualifizierter Mietspiegel nur einzeln.** Gibt es ihn, gehören seine Angaben für jede Wohnung ins Schreiben
  (§ 558a Abs. 3 BGB): Einordnung und Spanne der Wohnung, je Wohnung verschieden. Die Gruppe fragt deshalb je Objekt nur
  „Gibt es einen qualifizierten Mietspiegel?“; „Ja“ lehnen Fenster und Server mit dem Satz `GROUP_QUALIFIED_SURVEY`
  (shared/rentIncreaseGroup.ts) ab, die Erhöhung geht im Fenster „Mieterhöhung“ des Mietverhältnisses. Das ersetzt die
  in Abschnitt 7 (M1) genannte Angabe `qualified` je Objekt.
- **Absender je Objekt aus der Rechnung.** `POST /api/rent-increase-group/plan` nennt in `senders` je Objekt den Satz von
  `rentSenderWarning` oder `null`; das Fenster sperrt damit die Bestätigung zum Briefkopf wie das Einzelfenster.
- **Die Rechnung wartet nicht auf das Schreiben.** Das Fenster rechnet mit `groupPlanBody` (gemeinsame Angaben, je
  Mitglied, von den Vergleichswohnungen nur die Kennung für die Sperre), damit das Ergebnis je Wohnung früh dasteht.
- **Auswahl wie in Kosten.** Kästchen ab zwei wählbaren Zeilen in der ersten Zelle; gesperrte Zeilen nennen ihren Grund
  am Kästchen (`groupSelectable`). „Nicht möglich“ in der Übersicht bleibt wählbar, weil Vergleichsmiete oder Merkmale der
  Gruppe den Höchstbetrag heben können.
- **Ausstattung je Wohnung (#1052).** Unter „Merkmale“ jeder Zeile die Auswahl der Ausstattung wie im Fenster
  („Ausstattung der Wohnung“), je Mitglied `equipmentIds`, Voreinstellung keine. Geprüft und eingefroren in
  `rentIncreaseDraftOf`, demselben Weg wie das Fenster: kein Zuschlag für den Einbau des Mieters (ein Abschlag geht),
  kein Betrag für ein Gerät. Beweis: api-mieterhoehung-gruppe.test.ts (Grundlage des Mitglieds gleich der des Fensters).
- **Durchsicht des Codes** (frischer Kontext, keine Muss-Befunde; behoben je mit vorher rotem Test): die Warnungen des
  Fensters je Zeile (S1); angelegt wird erst mit der Rechnung zu den jetzigen Eingaben (S2); `open` je Mitglied in der
  Rechnung sperrt die Zeile „Verlangen offen“ (S3); der gesperrte Knopf nennt seinen Grund (S4); eine fehlgeschlagene
  Rechnung verschwindet mit der nächsten gelungenen (S6); „Angaben fehlen“ nennt den Grund der Rechnung (S7); was nicht
  angehakt ist, hält mit seinen Eingaben nichts auf (S8); Wortlaut wie im Fenster (S9); der Grund eines gesperrten
  Kästchens der Übersicht steht sichtbar in der Zeile („Nicht für eine Gruppe: …“, S5); nach „Öffnen“ führt das Schließen
  des Fensters „Mieterhöhung“ zurück zur Liste der angelegten Schreiben, bis sie geschlossen wird (S10; ein Schreiben in
  einem anderen Objekt wechselt das Objekt und führt zurück in die Übersicht).

## 9. Nachtrag #1075: alle Schreiben drucken, verlangte Miete je Wohnung

- **Verlangte Miete je Mitglied** (`requestedCents`, Voreinstellung `null` = Höchstbetrag wie bisher). Kein eigener
  Weg: Der Client liest das Feld „Verlangte Miete €“ der Zeile mit `rentIncreaseRequest` wie das Fenster, der Server mit
  `rentIncreaseRequestOf`; `groupMemberRequest` legt es in den Rumpf, `planComparison` sperrt eine Miete über dem
  Höchstbetrag oder nicht über der bisherigen Miete mit dem Satz des Fensters, und das Anlegen lehnt über `draftProblem`
  in `rentIncreaseDraftOf` ab (400 mit dem Namen). Beweis: Grundlage des Mitglieds gleich der des Fensters bei derselben
  verlangten Miete (api-mieterhoehung-gruppe.test.ts). Das Feld steht in der Spalte „Stand“, sobald die Rechnung den
  Höchstbetrag kennt (Hinweis „Leer heißt der Höchstbetrag von …“); eine Eingabe hakt eine Zeile „Unter …“ vor, denn
  wer eine Miete einträgt, will das Schreiben. Abschnitt 7, S7 („weniger verlangt man im Fenster“) gilt damit nicht mehr.
- **Alle Schreiben auf einmal drucken.** Nach dem Anlegen „Alle N Schreiben drucken“ in der Liste der angelegten
  Schreiben: ein Druck, je Schreiben ab einer neuen Seite (samt Zustimmungserklärung), als PDF aus dem Druckdialog eine
  Datei. Vorbild ist der Druck aller Abrechnungen: ohne Seitenzahl, weil der Zähler über alle Schreiben liefe. Vor dem
  Druck lädt das Fenster je Mietverhältnis die Verlangen neu (ein inzwischen gelöschter Entwurf fehlt und wird genannt,
  ein versandter druckt mit seinem Stand) und fragt wie das Fenster vor Entwürfen, die noch nicht zugehen dürfen.
- **Logo und Briefpapier je Objekt.** Ein Druck hat einen Seitenrand: mit Briefpapier keinen und die Ränder des
  Papiers. Deshalb druckt die Gruppe mit Briefpapier nur, wenn alle Objekte dasselbe haben (Papier, Folgeseiten,
  Ränder); sonst alle ohne, mit Absender von Mietfuchs, und das Fenster sagt es vorher. Das Logo bleibt je Objekt. Mit
  Briefpapier druckt dann jedes Schreiben aus seinem Fenster.
- **Nicht dabei:** die Ausfuhr je Mieter als eigene Datei im Programmfenster (`pdfExport.ts`, nur Abrechnung), ein
  gemeinsamer Versand-Vermerk (jedes Schreiben wird in seinem Fenster als versendet vermerkt, mit seinem Zugang).
- **Durchsicht des Codes** (frischer Kontext, keine Muss-Befunde; behoben je mit vorher rotem Test): Drucken erst, wenn
  Logo und Briefpapier jedes Objekts geladen sind; `useLetterDesign` galt vor der Antwort als bereit, das betraf jeden
  Brief (S1). Eine eingetragene Miete, die die Rechnung sperrt, hält das Anlegen mit ihrem Satz auf, statt die Zeile still
  herauszunehmen (S2). Ein zweiter Druck hängt das Blatt neu ein; Meldungen der Zeile lauten „Name, Feld: …“.
