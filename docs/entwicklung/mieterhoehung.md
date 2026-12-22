# Mieterhöhung

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Mieterhöhung (#191)

Entwurf [docs/superpowers/specs/2026-11-20-mieterhoehung-design.md](../superpowers/specs/2026-11-20-mieterhoehung-design.md),
Plan in vier gestapelten PRs ([docs/superpowers/plans/2026-11-20-mieterhoehung.md](../superpowers/plans/2026-11-20-mieterhoehung.md)).
Stand nach PR 4: Angaben (PR 1), Rechnung (PR 2), Schreiben und Übernahme in die Staffel (PR 3), Einträge in „Demnächst
fällig“ (PR 4, Abschnitt „Demnächst fällig“).

- **Die Kaltmiete-Staffel bleibt die einzige Quelle des Solls.** Jede Stufe trägt optional ihre Art
  (`RentEntry.reason`, `RentChangeReason`) und bei einer Indexmiete ihren Indexwert (`RentEntry.index`: Monat, Wert
  mit einer Nachkommastelle, Basisjahr). Fehlt die Art, gilt `agreement`: Sie zählt für Wartefrist und Sperrfrist und
  erhöht die Kappungsgrenze nicht, für jede unbekannte alte Stufe die sichere Seite. Mietkonto, Abrechnung und Steuer
  lesen nur `from` und `monthlyCents`.
- **Am Mietverhältnis** `rentKind` (`free`, `staggered`, `index`) und `rentIncreaseExcluded` (§ 557 Abs. 3 BGB); fehlend
  heißt nicht beantwortet, und die Rechnung (ab PR 2) sperrt dann (Entwurf R14). **Am Objekt** `rentCapReduced`
  (Kappungsgrenzen-Verordnung; `null` unbekannt, gerechnet wie „ja“). Getrennt von `tightMarket`.
- **Wächter** (`guardTenancy`): Indexwert und Art `index` nur bei `rentKind: 'index'`, Art `staggered` nur bei
  `'staggered'`; Indexwert über 0 mit höchstens einer Nachkommastelle, Basisjahr 1950 bis 2100 (`rentIndexOf`). Wer die
  Art der Miete wechselt, bekommt eine 400 mit Satz statt still angepasster Stufen. Dieselben Regeln prüft das Formular
  (client/src/rentKindForm.ts).
- **Register**: `bgb.rent-increase-wait-months`, `bgb.rent-increase-lock-months`, `bgb.rent-cap`,
  `bgb.rent-increase-consent`, `bgb.index-rent`, `bgb.staggered-rent` (Wortlaut am 20.11.2026 gelesen, `checked`),
  `practice.rent-increase-rounding` (abrunden auf den Cent, Auslegung) und `practice.vpi-series` (Tabelle 61111-0002,
  Basis 2020). Einen Postlauf trägt das Register nicht (kein belastbarer Beleg; offener Punkt im Entwurf).
  `bgb.tenant-fixtures-excluded` (#831, BGH VIII ZR 52/18, amtlicher Volltext gelesen, `checked`; Ausnahme nur die
  Erstattung durch den Vermieter, eine Vereinbarung für künftige Erhöhungen ist nach Rn. 21 bis 23 ohne Bedeutung, gegen
  VIII ZR 315/09 Rn. 13; abgefragt nur, wenn ein Merkmal vom Mieter geschaffen ist).
- **Lexikon**: `comparisonRent`, `rentCap` (wo die Länder ihre Verordnungen veröffentlichen, ohne Gemeindeliste),
  `indexRent`, `staggeredRent`, `rentIncreaseRequest`, `consentPeriod`; Beispiele in glossary-mieterhoehung.test.ts.
- **Rechnung** ([rentIncrease.ts](../../server/src/rentIncrease.ts), rein wie prepaymentSteps.ts): `planRentIncrease` für `comparison`
  (§ 558) und `index` (§ 557b), `staggeredOverview` (§ 557a), `nextRentEvents` für das Cockpit (PR 4: nächste Stufe mit Miete davor,
  Art und `last`, frühester Zugang auch bei offener Frage zum Ausschluss, Wirksamwerden bei Zugang ab heute). Zustand `possible`,
  `notYet` (Zugang oder Monat zu früh), `incomplete` (nur eine Angabe fehlt, `needs`; #793) oder `blocked` (Gesetz oder
  Bestand schließt aus; geht fehlenden Angaben vor), Gründe als ganze Sätze mit Norm. **Bezugstag** tagesgenau: letzte zählende Stufe (Erster ihres Monats), frühestens `Tenancy.start`;
  `modernization` zählt nicht, die erste Stufe immer. Warte- und Sperrfrist getrennt (`dayAfterMonths`, §§ 187 Abs. 2, 188
  Abs. 2, 3), frühester Zugang so, dass die Miete nach § 558b nicht vor dem Ende der Wartefrist geschuldet ist, **nie am
  Monatsersten**; Vorgabe des Zugangs ist heute. Kappungsgrenze aus der Miete am Stichtag bzw. bei Mietbeginn (nur wenn
  die Staffel im Monat des Mietbeginns beginnt), sonst `rentAtCapDate` verlangt; Modernisierung nach dem Monat der
  Ausgangsmiete kommt hinzu. Fristen nach § 558b mit `deadlineOnWorkday` nur für den Beginn der Klage (O2). Indexwerte
  nur aus der Reihe von `practice.vpi-series`, der neue Wert vor dem Zugangsmonat; nach einer Modernisierungsstufe
  gesperrt (nicht recherchiert). Exakt mit BigInt, `floor-cent`. Jede Zahl mit `law()` und Protokoll (`legalValues`).
- **Merkmale der Wohnung** (#831, `featuresOf` in rentIncrease.ts): `RentIncreaseRequest.features` (höchstens 20,
  Bezeichnung 1 bis 120 Zeichen, `amount` ganzzahlig ungleich 0 mit Vorzeichen: Hundertstel Prozent bis 100 % oder Cent
  je m²; nur bei `comparison`, sonst 400). Die eingegebene Vergleichsmiete ist der **Ausgangswert**; Prozent beziehen
  sich auf ihn und werden je Merkmal mit `floor-cent` gerundet (Zuschlag ab, Abschlag auf, beides zugunsten des
  Mieters), die Summe ist die Vergleichsmiete je m² (ganze Cent, damit die Formel im Schreiben aufgeht). `byTenant`
  zählt nie (`centsPerM2: null`), mit Satz und Registerwert. Ergibt die Summe 0 oder weniger, ist das eine fehlende
  Angabe (`incomplete`, `comparisonRent`). `RentComparisonDerivation` trägt `baseCentsPerM2` und `features` nur mit
  Merkmalen: **Ohne Merkmale ist der Plan byte-gleich wie vorher** (rent-increase-merkmale.test.ts), ebenso das
  Schreiben (`featureParagraph` in client/src/rentIncreaseLetter.ts gibt dann `null`). Mit gezählten Merkmalen belegt
  das Begründungsmittel im Schreiben den Ausgangswert, ein eigener Absatz danach die Herleitung; nur vom Mieter
  Geschaffenes ergibt einen Satz ohne Zu- und Abschläge. Die Merkmale stehen im Rumpf und frieren mit `basis.request`
  ein (keine Migration); der Versand rechnet mit ihnen neu. Kappungsgrenze und Fristen bleiben unberührt. § 558 Abs. 2
  Satz 1 BGB am 05.12.2026 gelesen.
- **Route** `POST /api/tenancies/:id/rent-increase/plan` (Eingaben im Rumpf, `rentIncreaseRequestOf` prüft sie, 400 mit
  Satz): rechnet über `readStock` mit `today()`, nur lesend (`readData`, kein Satz im Verlauf). Den Betriebskostenanteil
  einer Inklusivmiete schlägt sie nicht vor: Die Abrechnung führt den Inklusivanteil nur je Position und Objekt, nicht je
  Mietverhältnis. Tests: rent-increase.test.ts (Beispiele, Sperren, Invarianten), api-mieterhoehung.test.ts.
- **Vergleichswohnungen aus dem Bestand** (#793, [rentComparables.ts](../../server/src/rentComparables.ts)):
  `GET /api/tenancies/:id/rent-increase/comparables`, nur lesend, über alle Objekte (§ 558a Abs. 2 Nr. 4 BGB schließt den
  eigenen Bestand nicht aus). Angeboten wird je Wohnung das heute laufende Mietverhältnis (spätester Beginn) mit der
  Kaltmiete des laufenden Monats, nie die Wohnung des Mieters, Zimmer nur zu Zimmern, Wohnungen nur zu Wohnungen;
  `centsPerM2` abgerundet, `rentSince` der Monat der Stufe. Lage ist nur das Geschoss, ohne Geschoss der Name der Wohnung
  (der freie Name kann einen Mieter nennen). Keine Wohnungen und weder angeboten noch genannt: Objekte der Art `sonstiges`
  und Einheiten ohne Fläche, vermietet ohne Personen (wie `isGarageLike`). Gewerbe und preisgebundenen Wohnraum kennt das
  Modell nicht; das sagt der Hinweis im Fenster. Inklusivmiete (`costModel` oder `heatingModel`), fehlende Wohnfläche oder
  fehlende Kaltmiete stehen mit Grund unter `skipped`.
  #1041: Jede Wohnung trägt `equipment` (Vorschlag aus „Ausstattung & Wartung“, `comparableEquipmentText`: nur Geräte der
  Wohnung, heute eingebaut, nur wohnwertbildende Arten aus `COMPARABLE_EQUIPMENT_KINDS`, ohne vom Mieter auf eigene Kosten
  Eingebautes, höchstens 300 Zeichen)
  und `increaseOpen` (für die Wohnung selbst ist ein Verlangen offen). `GET /api/tenancies/:id/rent-increase/comparable-uses`
  (`comparableUses`, nur lesend) nennt die offenen Verlangen anderer Mietverhältnisse, deren `basis.letter.comparables` die
  Wohnung über `unitId` nennen (von Hand eingegebene erkennt Mietfuchs nicht). Rechtslage im Register
  `bgb.rent-comparables-equipment`: Ausstattung keine Pflichtangabe. `buildBasis` friert `prepayments.caretakerCents` ein
  (Vergütung als Hauswart im Monat des Wirksamwerdens, nur über 0) für die Aufschlüsselung (`letter.breakdown`); verrechnet
  wird dort höchstens der Monatsbetrag wie in `caretakerFeeInMonth`. Mit Pauschale friert es `prepayments.flatRateCovers`
  ein (`operating`, `heating`, `both`): Nur Grundlagen damit nennen bei gemischtem Modell jede Rate mit Namen, ältere
  drucken wortgleich wie vorher. Eine angekündigte Vorauszahlung trägt `coversHeating` (Durchsicht 2 zu #1041; aus
  `frozenWithoutHeating` des Abschlusses, dieselbe Regel wie `separate` in `stepInputOf`); nur mit Merkmal ändert sich der Satz.
  „Ohne Heizung“ gilt nur, wenn eine Anlage der Wohnung getrennt abrechnet (`otherPlantOnly` in prepaymentSteps.ts, eine
  Regel mit der Übernahme; `heatingSeparateAtOf` in index.ts). Die Ankündigung der getrennten Heizkostenabrechnung der
  Anlagen der Wohnung friert als `prepayments.announcedHeating` ein (`announcedHeatingPrepayment`, gemessen an der
  Heizstaffel), nur wenn eine Anlage der Wohnung im angekündigten Monat getrennt abrechnet. **Für den Heizteil gilt die
  jüngste Erklärung** (Durchsicht 5, `prepaymentAnnouncements`): die jüngste Heizkostenabrechnung (erst gewählt, dann
  geprüft; eine ältere rückt nie nach) oder die jüngste Betriebskostenabrechnung, wenn ihre Ankündigung die Heizung
  einschließt (`coveringSentAt`), nach `sentAt`. Ohne Monat (vor #317) ist ein Schreiben keine Ankündigung. Gilt die
  Ankündigung der Betriebskostenabrechnung übernimmt nur eine Stufe von `prepayments`, nie eine der Heizstaffel
  (Durchsicht 7: dorthin schreibt die Übernahme). Deckt der angekündigte Teil auch Wasser/Abwasser, trägt sie `coversWater` (#712).
  **Die Beträge der Aufschlüsselung sind die der Staffeln** im Monat des Wirksamwerdens (`operatingCents`, `heatingCents`,
  `flatRateCents` …, Durchsicht 6), in beiden Spalten dieselben; das Soll, das das Mietkonto führt. Die Ankündigungen
  ändern die Tabelle nie (das Nachspielen der Übernahme aus Durchsicht 5 überschrieb von Hand geänderte Staffeln und ist
  entfallen). **Übernommen** heißt, weil eine Übernahme kein Merkmal hinterlässt: eine Stufe höchstens zwei Monate vor
  oder nach dem angekündigten Monat, gleich welcher Betrag, in der Staffel, in die die Übernahme schreibt, und nicht die
  erste Stufe des Mietverhältnisses (Monat des Beginns; `announcedPrepayment`, Durchsicht 7); dann nennt das Schreiben
  keinen Betrag der Ankündigung. **Bekannte Grenzen**: Eine Übernahme, deren Monat mehr als zwei Monate verschoben wurde,
  gilt als nicht übernommen (der Satz nennt dann die Ankündigung neben der Tabelle); eine Stufe aus anderem Grund im
  Fenster gilt als Übernahme (der Satz schweigt zur Ankündigung). Führt eine Staffel zwischen dem Monat des Anlegens und
  dem Wirksamwerden eine Stufe, trägt die Grundlage `stepsUntilEffective`, und die Sätze sagen statt „bleibt unverändert“
  „ab {Monat} ändert dieses Schreiben nicht“ (Durchsicht 7, K3; ältere Grundlagen wortgleich). Sonst nennt der Satz über der Tabelle die Ankündigung, wenn sie bis zum Wirksamwerden gilt
  („… ist in dieser Übersicht noch nicht berücksichtigt“, `notInBreakdown` in client/src/rentIncreaseLetter.ts). Jeder
  Betrag eines Satzes „bleibt unverändert“ bzw. „ändert dieses Schreiben nicht“ steht so in der Tabelle. Invariante über
  von Hand bearbeitete Zufallsbestände mit eigenem Orakel: client/src/rentIncreaseLetter.schedule.test.ts; über die Route
  api-mieterhoehung-schreiben.test.ts („Ankündigung nur aus versandter Abrechnung“).
  Sortiert: dasselbe Objekt zuerst, dann nach Abstand der Fläche, dann `compareName`. Ob eine Wohnung vergleichbar ist
  (§ 558 Abs. 2 BGB), entscheidet der Vermieter; der Server prüft es nicht. Tests: rent-comparables.test.ts,
  api-mieterhoehung.test.ts.

- **Speichern** ([rentIncreaseSave.ts](../../server/src/rentIncreaseSave.ts), Zeilen in [db/rentIncreases.ts](../../server/src/db/rentIncreases.ts), PR 3):
  `POST /api/tenancies/:id/rent-increases` legt einen Entwurf an (Rumpf `request`, `letter`, `token`), `POST
  /api/rent-increases/:id/send` (`receivedOn`), `POST …/status` (`agreed`, `partial` mit `agreedCents`, `refused`,
  `withdrawn`, je mit `decidedOn`), `POST …/undo` (#764: einen Schritt zurück, `undoOf` in rentIncreaseSave.ts: versendet auf Entwurf, jede Antwort auf versendet; nimmt die Stufe der Staffel heraus, die der Schritt schrieb, nur wenn sie unverändert ist, sonst 409 mit Satz; zurückgenommen und Entwurf haben keinen Schritt davor; nie, wenn danach zwei Verlangen offen wären; Zahlungen und Abschlüsse bleiben), `DELETE /api/rent-increases/:id` (nur Entwurf), `GET /api/tenancies/:id/rent-increases`.
  Muster #317: **Marke** des gesehenen Stands (Plan samt Kennungen und Stand der Verlangen bzw. Zeile samt Kaltmiete-Staffel,
  `planToken`/`increaseToken`; die Plan-Route liefert sie mit), sonst 409 mit dem neuen Plan bzw. `increase`; Lesen und
  Schreiben in einem `writeData`, eine Transaktion, Stufe über `patchTenancyIn`, `RentIncreaseError` mit Satz. **Höchstens
  ein offenes Verlangen** je Mietverhältnis (Entwurf oder versandtes nach § 558). Entwurf nur aus einem Plan `possible` oder
  `notYet` (zu früh geht, der Zugang kommt beim Versand; `draftProblem` prüft eine Liste der erlaubten Zustände, #793). **Ohne Namen des Vermieters entsteht der Entwurf trotzdem**
  (`rentSenderWarning` in shared/rentIncreaseLetter.ts): § 558a Abs. 1 und § 557b Abs. 3 BGB verlangen Textform, § 126b
  BGB dafür die Nennung des Erklärenden; setzt der Vermieter Namen und Unterschrift von Hand auf den Ausdruck, ist er
  genannt, und Mietfuchs sieht das nicht. Deshalb wie bei „Absender fehlt“ der Abrechnung eine Warnung der Oberfläche
  (Fenster, Entwurf, Rückfrage vor dem Versand) und keine Sperre des Servers, auch nicht beim Versand. Nur die
  Bestätigung `allLandlordsNamed` ist ohne Namen und ohne Briefpapier nicht verlangt (`senderMissing` an
  `rentIncreaseLetterOf`; geprüft im Vorgang, wo der wirksame Name aus `effectiveLandlord` und das Briefpapier bekannt
  sind: eigene Gestaltung des Objekts vor der Installation, eine fehlende Datei zählt nicht); mit Namen oder Briefpapier
  bleibt sie Pflicht. **`basis`** friert ein: Eingaben der Rechnung und des
  Schreibens, Plan samt `legalValues`, Angabe zur Kappungsgrenzen-Verordnung mit Tag (S2), Absender, Empfänger und Anrede
  zum Zeitpunkt, Wohnung, Inklusivmiete, Vorauszahlungen im Monat des Wirksamwerdens; das Schreiben druckt nur daraus.
  **Versand** rechnet mit dem tatsächlichen Zugang neu (Monat und verlangte Miete bleiben die des Schreibens): nur bei
  `possible`, nicht in der Zukunft, und nur wenn Miete und Ende der Zustimmungsfrist gleich bleiben, sonst 400 mit Satz
  (neu anlegen, neu drucken); der neue Plan ersetzt den eingefrorenen. **Stufe**: Zustimmung (auch teilweise, Betrag über
  der bisherigen und höchstens der verlangten Miete; nach einer Ablehnung noch möglich; nicht, wenn das Mietverhältnis
  vor dem Wirksamwerden endet) schreibt `comparison`, der Versand
  einer Indexanpassung `index` mit dem neuen Indexwert; eine Stufe ab dem Monat oder später ist 409. **Zurückziehen** (`withdrawn`, Rechtsakt)
  nimmt die Stufe nur heraus, wenn sie unverändert dasteht und keine spätere Stufe auf ihr aufbaut (fehlt sie, bleibt
  die Staffel), sonst 409. Ein offenes Verlangen sperrt das Verschieben der Wohnung in ein anderes Objekt (`guardUnit`). **Schweigen ist
  keine Zustimmung** (S8): Nichts geschieht nach Fristablauf von selbst. Eingaben des Schreibens prüft
  shared/rentIncreaseLetter.ts für Server und Oberfläche (qualifizierter Mietspiegel Pflichtfrage, „weiß nicht“ sperrt;
  drei Vergleichswohnungen mit Anschrift und Lage; alle Vermieter und Mieter bestätigt). Register:
  `bgb.rent-survey-update-years` (§ 558d Abs. 2, nur Warnung zum Alter eines Mietspiegels). `refusals` im Plan: die Sätze,
  die `blocked`/`incomplete`/`notYet` begründen (Ablehnung beim Versand). Verlauf: je Route ein Satz, die Antwort mit eigenem
  (`retitleCurrentGroup`). Tests: api-mieterhoehung-schreiben.test.ts (auch Rücksprung und Backup), rent-increase-letter.test.ts.
- **Eigene Texte im Schreiben** (#793, [shared/rentLetterTexts.ts](../../shared/rentLetterTexts.ts),
  [db/rentLetterTexts.ts](../../server/src/db/rentLetterTexts.ts)): frei sind Betreff, Anrede, Einleitung (vor dem Verlangen), Schluss (nach
  dem Zusatzabsatz) und Gruß, mit Platzhaltern (`RENT_LETTER_FIELDS`: `{Art}`, `{Anrede}`, `{Mieter}`, `{Wohnung}`,
  `{Objekt}`, `{BisherigeMiete}`, `{NeueMiete}`, `{AbMonat}`, `{Vermieter}`, `{Datum}`); ein unbekannter Platzhalter oder
  eine einzelne Klammer ist eine Meldung am Feld (`texts.<Baustein>`). Fest bleibt alles, was das Verlangen trägt
  (Verlangen, Begründung, Herleitung, qualifizierter Mietspiegel, Kappungsgrenze, Fristen, Stellplatz, Vorauszahlungen,
  Zustimmungserklärung), auch Unterschrift und Zusatzabsatz (wörtlich, ohne Platzhalter, nur je Schreiben). Ebenen:
  Vorgabe (`DEFAULT_RENT_LETTER_TEXTS`, ergibt das Schreiben wie vor #793), Vorlage aller Objekte (`rent_letter_texts`,
  `GET`/`PUT /api/rent-letter-texts/:kind`), Objekt (`property_rent_letter_texts`,
  `PUT /api/properties/:id/rent-letter-texts/:kind`, `GET` mit `?property=`), Schreiben (`letter.texts`, nur eigene, ohne eigene fehlt das Feld). Im `PUT` heißt `null` „Zeile
  weg“, leer bei Betreff, Anrede und Gruß ebenso, leer bei Einleitung und Schluss „weglassen“. Die Vorlagen sind je Art
  getrennt (`:kind` = `comparison` oder `index`, sonst 404); `POST …/rent-increases` nimmt die der Art des Verlangens. Beim Anlegen friert
  `basis.texts` die zusammengeführten Texte mit Platzhaltern ein (`mergeRentLetterTexts`); eine spätere Änderung der
  Vorlage ändert ein angelegtes Schreiben nicht. Ohne `basis.texts` (vor #793) gelten die Vorgaben. Eingesetzt wird erst
  beim Drucken aus `basis` (`rentLetterValues` in client/src/rentIncreaseLetter.ts). Tests: rent-letter-texts.test.ts,
  api-mieterhoehung-schreiben.test.ts („#793 Eigene Texte“).

- **Übersicht der Mieterhöhungen** (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md,
  [rentIncreaseOverview.ts](../../server/src/rentIncreaseOverview.ts), `GET /api/rent-increase-overview?scope=property|all&comparison=`):
  **keine zweite Rechnung**. Je laufendem Mietverhältnis über Wohnraum `planEarliestRentIncrease` (rentIncrease.ts): der
  Plan zum heutigen Zugang, liegt der früheste danach, noch einmal zu ihm. Seit #1067 legt die Vergleichsmiete ohne
  gewählten Monat das Wirksamwerden hinter eine schon eingetragene Stufe (künftige Modernisierung; `monthAfterSteps` wie
  im Cockpit), im Fenster wie in der Übersicht; ein gewählter Monat davor sperrt weiter; ebenso die Indexmiete (Integrationsdurchsicht S1), deren Miete danach
  auf der Modernisierung beruht: Fenster und Übersicht sperren mit Satz, das Cockpit nennt dann keinen Termin. „Nicht über
  der bisherigen Miete“ (`notAbove`) nur, wenn der Höchstbetrag die einzige Sperre ist, sonst „ausgeschlossen“ mit dem
  ersten Grund; nie ein negativer Mehrbetrag. Die Übersicht nimmt die drei Bestätigungen an
  (`overviewRequest`), kennt sonst nur ihre eine Vergleichsmiete je m²; ohne sie trägt die Kappungsgrenze allein (der
  Plan setzt `cap` seit #1067 auch ohne Vergleichsmiete). Fehlt die Miete am Stichtag, steht „Angaben fehlen“ ohne
  Betrag, nichts geraten; ebenso ohne Art der Miete oder Antwort zum Ausschluss. Den Grund einer Sperre nennt
  `blockReasonsOf(plan)` (eine WeakMap am Plan; Plan, JSON und Marke bleiben). Zeilen je Objekt gemerkt
  (`rentIncreaseOverviewOfStock`, propertyMemo.ts, nur ohne Vergleichsmiete, sonst schöbe jeder getippte Wert Abrechnung
  und Steuer aus dem Gemerkten); offene Verlangen (`withIncreases`) danach aus `rent_increases`. Beweis der Gleichheit:
  rent-increase-uebersicht.test.ts (Invariante über zufällige Staffeln) und api-mieterhoehung-uebersicht.test.ts (Route
  gegen `POST …/rent-increase/plan`). `euro`/`areaText` mit festem `Intl.NumberFormat` statt `toLocaleString` je Aufruf:
  gleicher Text, ein Zehntel der Zeit (500 Mietverhältnisse rund 65 ms statt 0,7 s).
- **Mieterhöhung für mehrere Wohnungen** (#1044, Entwurf docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md,
  [rentIncreaseGroup.ts](../../server/src/rentIncreaseGroup.ts)): **Von der Gruppe bleibt nur die Runde** (nächster Punkt);
  jedes Schreiben ist ein gewöhnlicher Entwurf in `rent_increases` mit eigener eingefrorener Grundlage. Je Mitglied
  `groupMemberRequest` (gemeinsam: Zugang, die drei Bestätigungen, Vergleichsmiete; je Objekt die Kappungsgrenze; je
  Mitglied Merkmale, Miete am Stichtag, enthaltene Betriebskosten, verlangte Miete) und `planEarliestRentIncrease`, angelegt mit
  `frozenGroupRequest` (der gerechnete Zugang fest): dieselbe Rechnung wie das Fenster, bewiesen in
  rent-increase-gruppe.test.ts und api-mieterhoehung-gruppe.test.ts. Verlangt wird der Höchstbetrag, außer ein Mitglied
  nennt `requestedCents` (#1075): geprüft mit `rentIncreaseRequestOf` und gerechnet von `planComparison` wie im Fenster,
  über dem Höchstbetrag oder nicht über der bisherigen Miete gesperrt, das Anlegen lehnt dann über `draftProblem` mit dem
  Namen ab. Gedruckt wird im Client (alle Schreiben in einem Druck, client/CLAUDE.md); der Server liefert dafür nur
  `GET /api/tenancies/:id/rent-increases`. Routen:
  `GET /api/rent-increase-group/comparables?tenancies=` (`rentComparablesOf` mit `groupUnitIds`: angeboten, `groupMember`),
  `POST /api/rent-increase-group/plan` (lesend, je Mitglied Plan mit Marke, `open` und `comparableProblem`, `senders` je Objekt) und
  `POST /api/rent-increase-group` (ein `writeData`, eine Transaktion: alle oder keiner, ein Schritt im Verlauf; 409 bei
  alter Marke mit den Namen oder offenem Verlangen). Entwürfe über `rentIncreaseDraftOf` (index.ts, auch vom Fenster, samt der
  gewählten Ausstattung #1052: `equipmentIds` je Mitglied, dieselben Regeln, kein zweiter Weg), die Quellen
  (`rentDraftSourcesOf`) einmal je Anfrage. **Vergleichswohnungen aus der Gruppe** (Rückmeldung zu
  #1041): erlaubt, § 558a Abs. 2 Nr. 4 BGB schließt Wohnungen des Vermieters und desselben Hauses nicht aus; genannt wird
  die Kaltmiete des laufenden Monats (`rentComparablesOf`), die eigene Erhöhung wirkt erst nach dem Zugang (§ 558b Abs. 1).
  **Sperre je Mitglied** (`ownComparableProblem`): Steht seine eigene Wohnung, ein Zimmer darin oder die Wohnung um sein
  Zimmer unter den drei, bekommt nur dieses Mitglied kein Schreiben (`comparableProblem` im Plan, die Zeile „Nur einzeln“;
  angehakt lehnt das Anlegen mit seinem Namen ab), die übrigen gehen. Das Fenster „Mieterhöhung“ lehnt ebenso die eigene
  Wohnung ab (`mode: 'single'`). Nur Vergleichsmiete: freie Miete und eine Staffelmiete nach ihrer letzten Stufe, gemessen am Zugang der Gruppe (ohne
  Angabe heute), während der Laufzeit gesperrt mit dem Satz des Fensters (§ 557a Abs. 2 Satz 2 BGB, `groupShapeProblem`,
  Integrationsdurchsicht S2; die Auswahl in der Übersicht misst am `today` der Übersicht), Zimmer und Wohnungen nicht
  gemischt, höchstens `GROUP_MAX_MEMBERS`. Ein qualifizierter Mietspiegel geht nicht in der Gruppe
  (`GROUP_QUALIFIED_SURVEY` in shared/rentIncreaseGroup.ts): Seine Einordnung ist je Wohnung verschieden. Im Generator des
  Rücksprungs (testing/revertFlows.ts) als eigener Schritt.
- **Runde** (#1154, [rentIncreaseRounds.ts](../../server/src/db/rentIncreaseRounds.ts)): Name und Tag in `rent_increase_rounds`, die
  Zugehörigkeit je Schreiben in `rent_increase_round_letters`. Sie entsteht in der Transaktion der Gruppe, ohne Frage, benannt nach
  dem Monat. Am Schreiben statt am Mieter, weil ein Mieter über die Jahre in mehreren steht; ein Schreiben in höchstens einer, sonst
  zählte sein Mehrbetrag doppelt. Stand, Beträge und Fristen liest die Ansicht aus dem Schreiben (`roundLetters`), auch für
  Ausgezogene, verschobene Wohnungen (das heutige Objekt) und archivierte Objekte. Vereinbart ist nur, was zugestimmt ist; eine
  versandte Indexanpassung wirkt ohne Zustimmung und zählt für sich (`roundSummary` im Client). Wer das letzte Schreiben herausnimmt
  oder löscht, löst die Runde auf. Geht es mit seinem Mietverhältnis, bleibt nur die ungelesene Zeile, damit ein Rücksprung beides
  wiederfindet. Der Einstieg erscheint mit der ersten Runde oder ab zwei Schreiben (`canFormRound`), sonst ließe sich aus älteren
  keine bilden; Filter, Gruppe und Spalte erst mit einer Runde. **Ort**: im Überblick und in seinem Fenster „Runden der Mieterhöhung“, nicht als Bericht: Der Bericht fragt, was als
  Nächstes möglich ist, die Runde, was aus einem Vorgang geworden ist, und sie wird dort auch bearbeitet. Der Bericht trägt nur die
  Spalte in der Datei, weil sie dieselbe ist wie die des Überblicks.
