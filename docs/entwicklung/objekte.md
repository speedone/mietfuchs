# Objekte

Hintergrund und Entscheidungen zu `server/src/`. Verbindliche Regeln stehen in `server/src/CLAUDE.md` und `.claude/rules/`.

## Objekte (#92)

Eine Installation verwaltet mehrere Objekte (`properties`); **ein Objekt ist zugleich die
Abrechnungseinheit**. Eine dritte Ebene (Wirtschaftseinheit) gibt es bewusst nicht: Mehrere
Gebäude, die gemeinsam abrechnen, sind *ein* Objekt, eine Rechnung für mehrere Objekte wird
vorverteilt (#95), die Flexibilität steckt in der Kostenposition (#94).

- **Wurzeln tragen das Objekt, alles andere erbt es**: `property_id` an Wohnungen, Zählern (ein
  Hauptzähler hat keine Wohnung), Kostenpositionen und Abschlüssen. Mietverhältnisse, Zahlungen
  und Ablesungen erben; eine zweite Spalte wäre eine zweite Wahrheit. `ON DELETE RESTRICT`:
  gelöscht wird nur ein leeres Objekt, nie das letzte (`removeProperty`). Was sperrt, zählt `propertyContents` (auch
  Mietverhältnisse und Zahlungen) für die Ablehnung und die Auskunft `GET /api/properties/:id/removal`, die die Karte
  „Objekt“ vor der Rückfrage fragt; ohne Sperre nennt sie die Belege, die ohne Objekt bleiben (#761). Eigene Ordner
  der Unterlagen sperren nur mit Inhalt („Ordner mit Inhalt“, auch über Unterordner, `foldersOfProperty`); leere gehen im
  selben Vorgang mit, wie der leere Ordner „(gelöscht)“ einer Wohnung (Integrationsdurchsicht 0.22).
- **Eingegrenzt wird an genau einer Stelle**, `narrowToProperty` in snapshot.ts; ein fehlender
  Filter ergäbe still eine Verteilung über zwei Häuser. Eine Invariante in calc.test.ts prüft, dass
  jedes Objekt rechnet, als wäre es allein.
- **Kein Verweis über Objektgrenzen** (Zähler, Direktzuordnung, Anteile, Teilnehmer,
  Einzelbeträge), auch nicht beim Wechsel von Wohnung oder Objekt (`guardUnit`, `guardTenancy`,
  `sameProperty`, `CrossPropertyError` → 400; beim Wiederherstellen `crossPropertyViolations`).
  Keine zusammengesetzten Fremdschlüssel, weil `SET NULL` auf `direct_unit_id` sonst auch das
  Pflichtfeld leerte.
- **Wohnung verschieben** (#180, `PUT /api/units/:id` mit `propertyId`, Oberfläche in client/CLAUDE.md): Mit ihr wandern
  Mietverhältnisse, Zahlungen, Staffeln, Kaution. `guardUnit` lehnt mit Satz ab, was zum bisherigen Objekt gehört (Zähler,
  Kostenpositionen in jeder Form, Heizanlage mit Liste, Rechnungen einer Etagenheizung, CO₂-Beträge, Heizkorrekturen,
  verrechnete CO₂-Erstattungen, Antworten zu fehlenden Zwischenablesungen, Rest und Zwischenzähler, Zimmer), dazu `guardMoveSettlements`: eine abgeschlossene
  Abrechnung oder Heizkostenabrechnung des bisherigen Objekts, deren eingefrorener Stand die Wohnung oder eines ihrer
  Mietverhältnisse nennt (Suche nach der Kennung als JSON-Zeichenkette), und eine abgeschlossene des neuen Objekts,
  deren Zeitraum ein Mietverhältnis der Wohnung berührt, dazu eine geltende Rechnung (Art B, H, K in `issued_invoices`) eines
  ihrer Mietverhältnisse im bisherigen Objekt, auch nach dem Wiederöffnen (#316, Integrationsdurchsicht Daten S1-10, 2: sonst
  stellte der nächste Abschluss im neuen Objekt eine zweite Rechnung aus); `guardMovePeriods` eine Jahreskorrektur unter einem Zeitraum,
  den das neue Objekt nicht hat; `guardServedChange` für Anlagen ohne Liste beider Objekte. Danach als Netz
  `crossPropertyViolations` und `orphanPeriodKeys` im selben Vorgang (`afterReplace`), und der Verlauf heißt „Wohnung in
  ein anderes Objekt verschoben“. Geprüft in db-wohnung-verschieben.test.ts und api-objekte.test.ts. Bekannte Grenze: eine
  leere oder selbstgenutzte Wohnung zählt auch in abgeschlossenen Zeiträumen der Objekte zur Fläche; deren
  eingefrorener Stand bleibt, die Abweichung zeigt `deviation` (wie beim Anlegen einer Wohnung).
- **Art der Einheit** (#316, #697, Umsatzsteuer Stufe 1, [shared/unitKind.ts](../../shared/unitKind.ts)): `kind`
  (`wohnung`, `gewerbe`, `stellplatz`, `lager`) an der Einheit als erste Stufe, Umbau als Staffel ab Tag in
  `unit_kind_changes` (am selben Tag der letzte, ungültige fallen weg). **Keine Voreinstellung**, auch nicht beim Anlegen:
  `null` heißt nicht gewählt, und dann rechnet alles wie vorher (Vermutung „garagenähnlich“ aus #135, `outsideHeating`,
  Wohnraumnormen). Gefragt wird nur über `kindAt(unit, tag, wohnung)` und `daysOfKind`; ein Zimmer hat die Art seiner
  Wohnung. Garagenähnlich ist mit gewählter Art nur ein Stellplatz oder Lager **ohne Fläche**; ein beheiztes Lager mit Fläche
  bleibt bei den Heizkosten (Durchsicht S3).
  - **Die Art eines Mietverhältnisses ist die an seinem letzten Tag im Zeitraum** (Durchsicht M2): `Statement.unitKind`
    (nur wenn gewählt), das Anschreiben, die Bescheinigung nach § 35a EStG und die Fristen fragen sie dort. Ein Mieter, der
    vor dem Umbau auszieht, behält seine Art.
  - `isNonResidential` (Gewerbe, Stellplatz, Lager) schaltet die Wohnraumnormen ab (E26): Mieterhöhung `notApplicable`
    (rentIncrease.ts, kein Eintrag „Mieterhöhung möglich“ in „Demnächst fällig“), kein Hinweis zur Kautionsgrenze, im
    Anschreiben „nach Ihrem Vertrag“ statt § 560 Abs. 4 BGB (shared/letter.ts, auch in eigenen Texten mit der Fundstelle),
    bei Gewerbe keine Bescheinigung nach § 35a EStG.
  - **Personenzahl ohne Wohnzweck** (#880): Im Mietverhältnis, beim Mieterwechsel und beim Einlesen aus einer Tabelle ist
    sie bei Gewerbe, Stellplatz und Lager keine Pflicht (`personsRequired` in client/src/tenancyModel.ts, Art am Einzug
    wie die Grenze der Kaution); leer gilt 0. Die Abrechnung warnt dann nicht `basis.tenancy-no-persons`, sondern gibt bei
    Fläche > 0 die Auskunft `basis.tenancy-nonresidential-no-persons` (INFORMATIONAL), nach der Art am letzten Tag des
    Mietverhältnisses im Zeitraum (`commercialTenancy`). Wohnung und nicht gewählte Art warnen wie bisher.
  - **Fristen** (E19, Durchsicht S2): Sind alle Mietverhältnisse eines Zeitraums nach der Regel oben Gewerbe, Stellplatz
    oder Lager, tragen die Abrechnung (`Settlement.nonResidential`) und in „Demnächst fällig“ Abrechnungs- und
    Einwendungsfrist `nonResidential`. Das Datum ist dann ein Anhalt (BGH XII ZR 22/07), nie „abgelaufen“ oder
    „ausgeschlossen“; ein Mieter einer Wohnung im selben Zeitraum behält die Frist nach § 556 Abs. 3 BGB für alle.
  - **„Sonstige, nur Gewerbe laut Vertrag“** (`GEWERBE_ONLY_CATEGORY`): nur mit den Schlüsseln `GEWERBE_ONLY_KEYS`
    (Fläche, Einheiten, Personen, direkt, vereinbarte Anteile; sonst 400 im Repository, im Formular nicht angeboten).
    calc.ts beschränkt Teilnehmer und Anteile auf Einheiten, die im Zeitraum Gewerbe sind; eine Direktzuordnung an eine
    andere Einheit und eine Position ohne Gewerbe trägt der Vermieter (`gewerbe.only-no-unit`). Wechselt die Art im
    Zeitraum, trägt der Mieter nur die Tage als Gewerbe, den Rest der Vermieter (Grund `notCommercial`, Hinweis
    `gewerbe.only-kind-changed`, eigener Schritt im Rechenweg). Den Vergleich mit dem Vorjahr rechnet `keyChangeText` mit
    der Position, wie sie erfasst ist. Die Kostenart steht nur in der Auswahl, wenn eine Einheit Gewerbe ist, und nie im
    KI-Schema.
  - **Vorwegabzug für Gewerbe** (#1015, shared/commercialShare.ts, Tabelle `cost_item_commercial_share`, Schritt 0147,
    Entwurf docs/superpowers/specs/2026-12-18-vorwegabzug-design.md): An einer Position mit Schlüssel Fläche, Einheiten,
    Personen oder Geräte (nicht Heizkosten, nicht umlagefähig, Rücklage, „nur Gewerbe“, Betriebsstrom; sonst 400) geht ein
    fester Betrag (brutto wie die Rechnung) oder ein Prozentsatz vorweg an die Gewerbeeinheiten, verteilt nach Fläche
    (ohne Fläche nach Einheiten, beim Schlüssel Einheiten nach Einheiten); der Rest nach dem Schlüssel der Position unter
    den übrigen. `commercialPlan` in calc.ts, beide Gruppen über `keyRaws`/`deviceRaws`, Leerstand je Gruppe beim
    Vermieter, **jede Gruppe für sich gerundet** (`commercialSplit`, kein Restcent wandert über die Grenze). Wechselt die
    Art im Zeitraum, gehört die Einheit **nach Tagen** zur Gruppe: Gewicht mal Tage als Gewerbe bzw. ohne Gewerbe, ein Topf
    je Gruppe über den Zeitraum (`kindSegs`, `dayKeyRaws`), ohne die Tage, an denen die Gruppe leer ist, weil Einheiten
    außerhalb der Abrechnung liegen (ihr Teil, gemessen an den Tagen der Gruppe, bleibt beim Vermieter, #1422, #1591); bleibt derselbe Mieter über den Umbau, trägt seine eine Zeile
    beide Teile (`side: 'both'`), `commercial-share.kind-changed` erklärt es (INFORMATIONAL). Ein Abzug des Betriebsstroms
    folgt dem Vorwegabzug seiner Stromrechnung im selben Verhältnis; `allocationOf` bleibt unberührt („Schlüssel merken“).
    Ohne Gewerbeeinheit bzw. ohne übrige Einheit bei Rest trägt der Vermieter (`commercial-share.no-unit`,
    `commercial-share.no-rest`, Fehler). `totalCents` der Zeile bleibt der Rechnungsbetrag (VIII ZR 93/15),
    `SettlementRow.commercialShare` nennt Seite und Abzug für den Druck (`totalNote`). Teile einer Rechnung tragen den
    Abzug anteilig nach Tagen, fortlaufend gerundet, damit die Teile genau den Betrag ergeben (`SPLIT_FIELDS` `whole`,
    `commercialDeduction`); an einem Teil gesetzt, geändert oder entfernt (nur ausdrücklich im Rumpf und geändert), schreibt `syncSourceCommercialShare` ihn in derselben Transaktion an alle Teile der Quelle, die ihn nach eigenem Schlüssel tragen können (die übrigen bleiben ohne), und lehnt mit 409 ab, wenn ein solcher Teil oder der bearbeitete selbst abgeschlossen ist (`GET /api/costItems/:id/commercial-closed` nennt die abgeschlossenen Teile samt Wert vorher, welche Teile sich ändern, entscheidet für Server und Formular `commercialChangingParts` in shared/commercialShare.ts); fiele einem Teil mehr zu als sein Betrag, warnt `commercial-share.capped` mit beiden Beträgen; eine Position mit Vorwegabzug fasst
    #946 nicht zusammen. Ein Wechsel auf einen Schlüssel ohne Vorwegabzug entfernt ihn still, außer der Rumpf nennt ihn.
    Übernahme aus dem Vorjahr: Prozent kommt mit, ein fester Betrag muss neu eingetragen werden. Tests
    calc-vorwegabzug.test.ts, api-vorwegabzug.test.ts, Invariante „#1015“ in calc.test.ts.
  - **Umlagevereinbarung bei Gewerbe** (S1-9, Nachtrag zu #258): § 556 BGB und die BetrKV gelten nur für Wohnraum. Für ein
    Mietverhältnis, dessen Einheit an seinem letzten Tag im Zeitraum Gewerbe, Stellplatz oder Lager ist (`commercialTenancy`
    in calc.ts, dieselbe Regel wie `Statement.unitKind`), stehen statt `allocation.not-agreed` und
    `allocation.other-unanswered` die Codes `allocation.not-agreed-commercial` (Auskunft in `INFORMATIONAL`) und
    `allocation.other-unanswered-commercial`, gleiche Stufe, Text nach der Bestimmtheit des Vertrags (BGH XII ZR 120/18,
    Regel `commercial-allocation` mit `scope: 'commercial'`, Lexikon `commercialAllocation`). Bei gemischten Objekten nennt
    der Wohnraum-Hinweis nur die Wohnungen. Die Regel steht im Rechtsstand nur, wenn ein solches Mietverhältnis im Zeitraum
    liegt (`rulesFor(…, { commercial })`), sonst bliebe vat-neutral nicht wortgleich. Verteilt wird unverändert. Die
    Kostenposition (client/src/components/ContractAgreementFields.tsx, `contractScope` in client/src/contractAgreement.ts)
    zeigt am Feld „Im Mietvertrag ausdrücklich genannt?“ und am Textlink den Satz nach Wohnung, Gewerbe oder beiden kurz;
    betrifft die Position nur Gewerbe, Stellplatz oder Lager, heißt das Feld „Im Mietvertrag erfasst?“ (Lexikon
    `commercialAllocation`). Texte nennen die Art neutral („Gewerbe, Stellplatz oder Lager“), nicht „Gewerberäume“.
  - **Wächter vat-neutral** (vat-neutral.test.ts, server/testing/vatNeutral.ts): Ein Bestand ohne Umsatzsteuer rechnet wie
    `main`, verglichen werden Abrechnung, Anschreiben mit den Vorgaben, beide Exporte, gestempelter Stand, der Vergleich mit
    ihm (`compareWithFrozen`, unverändert und mit verschobenem Saldo), die Übersichts-CSV offen und aus dem Stand, Mietkonto,
    Steuerübersicht, „Demnächst fällig“, die offenen Posten aus den Ständen aller Zeiträume (`claimsOfStock`) und die
    Mieterhöhung je Mietverhältnis (`planRentIncrease`, `nextRentEvents`; beides Integrationsdurchsicht Geld S1-10, S2). Die Fixture wird nur in einem Worktree von `main` erzeugt
    (server/scripts/vat-neutral-fixture.mjs), bei jedem Umstellen auf `main`. Die Übersichts-CSV darf nur um die neun
    Spalten am Ende abweichen (`withoutVatColumns`: Kopf mit genau diesen Namen, jede Zeile dort leer; eigener Test). Pfade
    anderer Funktionen, die nach der Fixture hinzukamen (`LATER_KEYS`, etwa `backPaymentDebit` aus #945), werden übergangen,
    solange die Fixture sie nicht kennt. **Noch
    nicht in der Projektion, aufzunehmen vor dem PR, der den Leser ändert**: `suggestWithSettlement` und der Bestand des
    Praxislaufs. Goldens der Umsatzsteuer: vat-golden.test.ts
    (server/testing/vatCases.ts).
  - **Regeln der Umsatzsteuer in shared/** (#316, S1-3, noch ohne Aufrufer in der Abrechnung): Sätze im Register
    (`ustg.standard-rate` rechnet jetzt und ist kein `checkOnly` mehr, `ustg.reduced-rate`, `ustdv.small-invoice-limit`;
    beide Sätze in `NEVER_OVERRIDABLE`, server/src/db/lawOverrides.ts). Soll mit Steuer je Bestandteil
    (`monthSollWithVat`, `vatOfRate` in shared/monthRate.ts: erst die Rate nach Tagen, dann die Steuer; ohne Behandlung ist
    `monthSoll` unverändert). In shared/vat.ts: `vatInPaid` (Steuer im Gezahlten kumulativ, auch für den Saldo
    `settlement:<Zeitraum>`), `monthWeights`, `splitCharge` (Teilung nach 6.1 Nr. 3 und 3a: steuerpflichtig brutto
    gerundet, steuerfrei als Rest, Vorsteuer begrenzt, Netto je Satz mit `largestRemainder`, ohne Zuschlag
    herausgerechnet), `chargeOf` (alter Stand ohne `charge`), `eInvoiceDue`. Rechnungsnummer und Kurzzeichen in
    shared/invoiceNumber.ts. `compareText` und `largestRemainder` stehen dafür in shared/apportion.ts;
    server/src/apportion.ts reicht sie weiter.
    - **`byRate` je Satz und Art**: Ein Eintrag je Satz und `included` (Steuer herausgerechnet, Zuschlag nicht
      vereinbart) bzw. zuzüglich, jeder einmal gerundet; wechselt ein Jahr bei gleichem Satz die Art, stehen zwei
      Einträge da. Gutschriften teilen spiegelbildlich (Restcent über `|Betrag|`).
    - **Saldo und Vorauszahlungen (Plan E22)**: `charge.balance` bleibt der zivilrechtliche Saldo,
      `balance.grossCents = balanceCents = prepaymentCents − costsCents` (I4a, Soll wie bisher). Abgesetzt nach § 14 Abs. 5
      Satz 2 UStG wird nur das Vereinnahmte: `charge.prepayment` (Steuer aus `vatInPaid`), das offene Soll in
      `prepayment.openGrossCents`/`openVatCents`, `prepayment.grossCents + openGrossCents = prepaymentCents` (I4b). Die
      Rechnung fordert `costsCents − prepayment.grossCents` (`invoicePayableCents`). Prüfen mit `chargeInvariantProblems`.
    - **Nur geprüft am Rechtswert**: `law(…, { check: true })` kennzeichnet den Eintrag (`AppliedValue.checkOnly`);
      settlementDiff liest es am eingefrorenen Wert (`frozenCheckOnly`). Der Regelsatz trägt es immer
      (`FORMERLY_CHECK_ONLY`), ein alter Stand ohne Kennzeichen gilt als Prüfwert. Wer mit dem Satz Steuer rechnet (ab
      S1-6), fragt ohne `check`.
    - `eInvoiceDue` fragt auch, ob der Empfänger Unternehmer ist (Option immer, Stellplatz nach Frage 4).
      `TenancyVatStep.amountsBasis: 'gross'` macht aus „zuzüglich“ „enthalten“ (E21); `PrepaymentInvoicedStep.scope`
      (E27) ist angelegt, noch ohne Leser.
  - **Datenmodell** (S1-4, Tabellen in db/CLAUDE.md): `Tenancy.vat`, `vatConfirmations`, `prepaymentInvoiced`,
    `CostItem.inputVatCents`/`inputVatByRate`/`invoiceDate`, `Settings.vatStatus`, am Objekt `ownVatEntity` und
    `vatStatus`. Der Schnappschuss (`snapshotFor`) löst je Mietverhältnis mit Staffel `vatMonths` auf: `vatTreatmentAt`
    je Monat des Zeitraums mit der Art der Einheit und dem Status am Ersten (`landlordStatusAt`; ein Objekt mit
    `ownVatEntity` nimmt seinen, sonst gilt der der Einstellungen, `Stock.landlordVatStatus`). Ohne Staffel fehlt das
    Feld. Der Mieterwechsel übernimmt keine Angaben zur Umsatzsteuer für den Nachmieter (Stelle 58). **Stichtag ist der
    Monatserste** (Integrationsdurchsicht Geld S1-10, K1): Art der Einheit und Status gelten je Monat so, wie sie am Ersten
    stehen (`${Monat}-01`, ebenso `conversionContext` in shared/vatConvert.ts); ein Umbau oder Statuswechsel mitten im
    Monat wirkt erst ab dem Folgemonat, der Monat wird nicht nach Tagen geteilt. Wer daran etwas ändert, ändert beide
    Stellen und die Steuer jedes laufenden Monats.
  - **Status beim Speichern** (S1-4.2, [db/vatStatusGuard.ts](../../server/src/db/vatStatusGuard.ts)): Eine **neue** Stufe mit Option ab
    Monat M setzt im selben Vorgang den Status `regular` ab M-01, wo dort keiner gilt (E6; am Objekt mit `ownVatEntity`
    dort, sonst in den Einstellungen). Gilt dort `smallBusiness`, antwortet der Server 409 mit `smallBusiness: true` und
    dem Satz zu § 19 Abs. 1 Satz 2 UStG; `waiveSmallBusiness: true` im Rumpf setzt dann `regular`. Der Wächter hängt als
    zweiter Schritt am `guard` der Mietverhältnisse, nicht in `guardTenancy` (das `tenancyRefusal` als Probelauf ruft).
    Bestehende Optionen (Backup) bleiben bearbeitbar. Ein Wechsel des Status, der Monate eines Mietverhältnisses mit
    Umsatzsteuer berührt (`statusChangeTouches` in shared/vat.ts), lehnt `PUT /api/settings` bzw. `PUT /api/properties/:id`
    (bei `vatStatus` oder `ownVatEntity`) mit 409 und `vatStatusTouches` ab, bis `confirmVatStatus: true` mitkommt.
    `PUT /api/settings` prüft `vatStatus` (`readLandlordVatSteps`) und Steuernummer/USt-IdNr. (`readTaxIdentifier`, 400).
    Nach jedem Schreiben eines Mietverhältnisses lädt index.ts die Einstellungen neu (`refreshSettings`). Noch nicht: die
    Rückfrage beim Rücksprung im Verlauf. **Stellplatz mit Umsatzsteuer** (#890, Stufe `parking`): setzt nie still einen
    Status, denn auch der Kleinunternehmer ist zulässig (§ 19 UStG). Gilt am Ersten der neuen Stufe kein Status, antwortet
    der Server 409 mit `parkingStatus: true` und der Frage „Kleinunternehmer oder regelbesteuert?“; `vatStatusAnswer`
    (`smallBusiness` oder `regular`, sonst 400) schreibt die Antwort ab M-01 an dieselbe Stelle wie E6. Mit eingetragenem
    Status (auch `smallBusiness`) keine Rückfrage. Netto eingetragen (`vatEnteredNet`, `requireNetFromConversion`) und der
    Umstieg auf netto (`pendingConversion`, `planConversion`) behandeln `parking` wie `opted`. Gilt nur an einer Einheit der
    Art `stellplatz`; an jeder anderen (Umbau, keine Art) rechnet der Monat steuerfrei mit Rückfall `parking-not-parking`
    (Warnung mit Betrag in der Abrechnung, `vatParkingNotParking` an der Zeile des Mietkontos, im Formular Hinweis und Ende).
    Endet die Steuer eines Stellplatzes, nennt `vat.usage-left-option` § 15a mit eigenem Text. **Rechnungen**: Der Grund
    `usageLeft` heißt in `correctionNote` (invoice.ts) und im Lexikon (`invoiceCorrection`) Wegfall der Option nach § 9
    Abs. 2; für Rechnungen über Stellplätze (Stufe B) braucht er einen eigenen Text. Test
    api-umsatzsteuer-stamm.test.ts, Goldens „#890“ in vat-golden.test.ts.
  - **Enthaltene Steuer der Kostenposition** (S1-4.3): Teile einer Rechnung tragen ihren Anteil, nie die ganze Steuer.
    `splitInputVat`/`splitInputVatParts` (serviceSplit.ts) teilen nach den **Beträgen** der Teile (wie
    `splitDeductionsAlike`: kein Teil über seinem Betrag, je Satz genau, Rest-Cent per `largestRemainder`); `sumInputVat`
    fasst Teile zusammen (eine Zeile ohne Angabe macht die Summe „nicht angegeben“). Jeder Schreibweg mit anderem Betrag
    als die Vorlage gibt `PartWrite.inputVat` mit (`withInputVat` in repository.ts): Aufteilen beim Speichern, alle Wege
    in db/periodChange.ts (Teile, Familien, Zusammenfassen zum stehenden Teil, Zwillinge, Abzüge des Betriebsstroms).
    Ohne `inputVat` bleibt die Steuer der Vorlage, richtig nur beim Umzug der ganzen Rechnung. Invariante I8 in
    invariant-vat-teilen.test.ts. **Das Formular rechnet eine gespeicherte Steuer nicht neu** (client/src/inputVatForm.ts,
    `InputVatForm.saved`): Solange Betrag und Auswahl unverändert sind, geht sie zurück, wie sie steht; aus dem Betrag
    eines Teils neu gerechnet wiche sie um einen Cent ab oder bestünde die Probe der Teilbeträge nicht. `PUT /api/cost-items/input-vat` (`setCostItemsInputVat`, Satz in journalRoutes.ts) setzt
    Steuer, Sätze und Rechnungsdatum vieler Positionen in einer Gruppe des Verlaufs, alles oder nichts, jede Position geprüft gegen `?property=` (`requireInProperty`, die Oberfläche nennt das Objekt) (Plan: PATCH; die
    Wächter des Verlaufs kennen nur POST, PUT, DELETE). `inputVatFromEInvoice` (eInvoice/toRaw.ts) liest die Steuer aus
    BG-23, je Position anteilig nach BT-131. **Vorbelegung im Eingang**: `toRawExtraction` gibt je Position der Auswertung
    `inputVat` mit (`inputVatOfPositions`, nach der Stelle, nicht nach BT-126; `null` bei einem Zuschlag auf Dokumentebene
    als eigener Zeile, einem Satz ohne Gruppe oder einer Steuer außerhalb von 0 bis Betrag; steuerfrei ist 0 ohne Sätze),
    `rememberAssessment` legt sie an die Zeile (`assessment_lines.input_vat_cents`/`input_vat_by_rate`, Schritt 0131). Die
    Steuer gehört zum gelesenen Betrag: Wer ihn beim Anlegen oder Verknüpfen berichtigt, setzt sie an der Zeile auf `null`
    (`LineChange`). Gebucht wird sie nur, wenn das Objekt im Zeitraum der Buchung ein Mietverhältnis mit Umsatzsteuer hat
    (`PlanInput.vatTenancyIn`, `hasVatTenancyIn` in shared/vat.ts: jede Stufe außer `exempt`, also auch ein Stellplatz
    mit Umsatzsteuer; dieselbe Regel wie das Feld im Formular); die Ansicht
    trägt dann `inputVatApplies`. Anlegen setzt Steuer, Sätze und Rechnungsdatum der Auswertung; die Summenregel nimmt die
    Summe je Satz, wenn **alle** Zeilen an der Position sie kennen (Rechnungsdatum nur, wenn die Position keins hat). Sonst
    bleibt eine Angabe nur bei gleichem Betrag; ändert sich der Betrag, wird sie mit Hinweis entfernt (zum neuen Betrag
    passte sie nicht, und die CHECK der Position lehnte eine Steuer über dem Betrag ab). Test api-e-rechnung-ust.test.ts.
  - **Umstieg brutto erfasster Staffeln** (S1-4.4, Spezifikation 15.11, [shared/vatConvert.ts](../../shared/vatConvert.ts)):
    „kommt hinzu“ allein lässt die Beträge brutto (`amountsBasis: 'gross'`, E21). `GET /api/tenancies/:id/vat-convert?from=`
    zeigt die Vorschau (`{ from, until, rows }`, je Staffel `grossCents`, `netCents`, `vatCents`, `offCents`),
    `PUT …/vat-convert` mit `{ from }` schreibt den Plan (`planConversion`) in einem Schritt (Satz in journalRoutes.ts,
    Schritt in revertFlows.ts). Netto = round(brutto × 100 / (100 + Satz)), Steuer = round(netto × Satz / 100), Satz aus
    dem Register im Monat der Stufe; `offCents` nennt eine Rundung, die nicht aufgeht. Umgestellt werden die fünf Staffeln
    des Solls ab `from` bis vor der nächsten Stufe der Steuerstaffel: Eine Stufe, die schon vorher gilt, wird im Monat
    geteilt, am Ende der Option gilt wieder der alte Betrag; die Stufe der Steuerstaffel bekommt `amountsBasis: 'net'`.
    Nicht umgestellt: `prepaymentOverrides`, und eine Stufe, die über einen Wechsel des Satzes reicht, wird nicht geteilt
    (Satz am Beginn der Stufe). 409 „nichts umzustellen“ ohne passende Stufe, 400 ohne Monat, 404 ohne Mietverhältnis.
    Abgeschlossene Abrechnungen bleiben eingefroren; das Soll ist vor und nach dem Umstieg gleich (S1-5), `deviation`
    zeigt nur die Steuer, die auf die Kosten jetzt hinzukommt (vorher „enthalten“, E21). **Nur Monate mit Umsatzsteuer** (Durchsicht S1-4, `conversionContext`: Art der Einheit,
    Status wie im Schnappschuss, Antwort des Jahres über `vatTreatmentAt`): Umgestellt wird der erste zusammenhängende
    Abschnitt, die Steuerstufe an seinen Grenzen geteilt (danach eine Stufe `gross`, die sich eigens umstellen lässt);
    die Vorschau nennt die übrigen Monate in `skipped` mit Grund (`skippedReason`), ohne einen umstellbaren Monat 409
    mit Satz. **Netto setzt nur der Umstieg**: `requireNetFromConversion` (db/vatData.ts, im `guard` der
    Mietverhältnisse) lehnt ein `amountsBasis 'net'` für einen Monat, den die gespeicherte Staffel nicht netto führt,
    mit 400 ab (`netWithoutConversion` in shared/vatConvert.ts; am Ende der Option nur ihr erster Monat). Ausnahme (Praxistest 0.22): Ohne
    gespeicherte Stufe mit Option fragt das Formular, ob Kaltmiete und Vorauszahlungen netto oder brutto eingetragen sind
    (`asksEntered` in client/src/vatForm.ts); „netto“ schickt `vatEnteredNet: true`, und der Server nimmt netto dann für
    Monate mit Option und Zuschlag an (nicht für das Ende der Option). Der Umstieg
    kennzeichnet seinen Rumpf mit dem Symbol `VAT_CONVERSION`; das Formular übernimmt die Grundlage je Monat aus der
    gespeicherten Staffel (`keepAmountsBasis`, teilt auch das Ende der Option an jeder Grenze, S1-5: ein vorgezogenes und
    später entferntes Ende legt sonst Steuer auf brutto erfasste Beträge). Test api-umsatzsteuer-umstieg.test.ts.
  - **Mietkonto mit Umsatzsteuer** (S1-5, Spezifikation 5.4): `monthSoll` liest ohne ausdrückliche Behandlung
    `vatMonthOf(t, Monat)` aus `vatMonths`; so sind Tilgung, Mietkonto, Rückstand, „Monate als bezahlt“, Kontoauszug und
    `computePrepaymentCents` brutto samt Steuer, ohne dass ein Aufrufer die Steuer kennt. `snapshotFor` löst `vatMonths`
    über den Zeitraum hinaus auf (ab der ersten Stufe, nie vor dem Beginn, bis Dezember des Jahres nach der letzten
    Änderung, nie über das Ende); danach gilt die letzte Behandlung. `RentMonth`/`RentLedgerRow` tragen nur mit
    Steuerstaffel `sollVatCents` und `paidVatCents` (`vatInPaid`, Datum bis 31.12.). Nicht umgestellt: die
    Heizvorauszahlung einer getrennten Heizkostenabrechnung (Weg d), Kaution, Netto-Vorschläge im Kontoauszug,
    Sammelüberweisung (Stufe 2). Tests invariant-mietkonto-ust.test.ts (I6), client mietkontoUmsatzsteuer.test.tsx.
  - **Abrechnung mit Umsatzsteuer** (S1-6a.1, Spezifikation 6.1 Nr. 2 bis 5): Zeilen der Mieter tragen `inputVatCents`
    (`distributeWithinShares`, nicht bei Überträgen aus einer anderen Heizperiode). Je Mieter mit `vatMonths` setzt die
    Abrechnung `Statement.charge` (`statementCharge` in calc.ts: `splitCharge` über `monthWeights`; Vorauszahlung nur das
    Vereinnahmte aus der Tilgung, Steuer darin je Teil über `sliceVatsOf` wie im Mietkonto (Soll als Forderung,
    `claimSollWithVat`), bei „zuzüglich“ wie bei „enthalten“, also gleich Σ `paidVatCents` des Mietkontos (Durchsicht Geld
    S1-5, S1; C6 383,16 statt einmal im Jahr herausgerechnet 383,19; Invariante I6b in invariant-vorauszahlung-ust.test.ts). **Mehr gezahlt als das Soll** (Stufe unter 0, Durchsicht B4): Das Mehr ist Guthaben im Mietkonto, keine Vorauszahlung
    auf diese Abrechnung. Haben alle Monate mit Soll (auch die angenommenen vor dem Beginn des Kontos) dasselbe Verhältnis
    Steuer/Brutto (Behandlung, Satz, Anteil) und ist das Soll erreicht, setzt `prepayment` das Soll mit seiner Steuer an, die
    Steuer des Mehr ist der Rest; nichts offen heißt dann keine Steuer offen (#934: eigens gerundet blieb ein Cent als offene
    Steuer). Sonst ist die Steuer des Mehr die der Stufen unter 0, aus denen es stammt (anteilig über die Staffel), ohne
    Aufrechnung über die Klassen: Gleicht eine Gutschrift in einem steuerfreien Monat einen Fehlbetrag in einem steuerpflichtigen
    aus, ist dessen Steuer nicht vereinnahmt und wird nicht abgesetzt (§ 14 Abs. 5 Satz 2 UStG). Sie steht als offene Steuer bei
    offen 0,00 €, beziffert erklärt von `vat.prepayment-open-vat` (Hinweis, Gegenstand Mietkonto; Durchsicht #934, M1). Die
    Steuer des Solls zählt jede Stufe mit Vorzeichen, so gilt Steuer + offene Steuer = Steuer des Solls (I6b; dort unabhängig:
    nie mehr als die Steuer im Gezahlten, höchstens um die Steuer der Gutschriften darunter).
    Tilgung, Stichtag und angerechnete Bestandteile teilen `charge` und `prepayment.arrears` (`prepaymentReceipts`), welche
    Monate der Heizstaffel eine Abrechnung anrechnet, sagt eine Stelle (`heatingMonthOwner`); Jahreskorrektur gilt als vereinnahmt, mit der Steuer, die auf die Teilentgelte entfällt (#935, § 14 Abs. 5 Satz 2 UStG, UStAE 14.8 Abs. 7 Satz 1; zu wenig abgesetzt wird die Steuer darauf zusätzlich nach § 14c Abs. 1 UStG geschuldet, Abs. 10 Satz 2 und 3). Welche Monate sie deckt, sagt sie nicht; entschieden: Bei einem Verhältnis Steuer/Brutto im Jahr und erreichtem Soll gilt die Steuer des Solls (ein Mehr im selben Verhältnis). Sonst deckt sie zuerst die erfassten Teile der Tilgung in zeitlicher Folge mit ihrer Steuer (Rücknahmen vorweg): Erfasstes ist belegt, die angenommenen Monate nur vermutet, und eine Korrektur genau über das Erfasste ergibt die Steuer des Mietkontos (Goldens M1). Der Rest folgt den angenommenen Monaten vor dem Beginn des Kontos (#929) im Verhältnis ihres Solls; damit folgt die Steuer der Korrektur jetzt diesen Monaten (steuerfrei bis Juni, Konto ab Juni, Korrektur 4.100,00 €: 342,00 €, das Mehr ohne Steuer; vorher nach dem offenen Soll). Ohne angenommene Monate zählt der Rest bis zum offenen Soll in dessen Verhältnis, darüber in dem des ganzen Solls. Jedes dieser Verhältnisse liegt zwischen 0 und dem höchsten Verhältnis Steuer/Brutto eines Monats mit Soll über 0: Eine Gutschrift in steuerfreien Monaten drückt das Brutto des Solls, nicht seine Steuer, und hob es sonst über jeden Monat (Staffel aus #934, Korrektur 10.000,00 €: 1.571,85 € statt 1.988,94 €). Beginnt die Erfassung des Objekts erst nach dem Zeitraum, sind alle Monate angenommen (älteste Schuld zuerst, belegt vor vermutet). Die Steuer hat das Vorzeichen des Brutto und ist höchstens das Brutto, Korrektur 0,00 € ohne Steuer. **Derselbe Betrag ergibt dieselbe Steuer wie ohne Korrektur nur, wenn das Soll nicht erreicht ist oder ein einziges Verhältnis gilt** (I6b prüft beides und beliebige Korrekturen auf Vorzeichen und Betrag); `invoiced` aus
    `prepaymentInvoiced`), und `balanceCents = prepaymentCents − charge.costsCents`. Ohne Steuerstaffel fehlt `charge`
    (Leser nehmen `chargeOf`). **Mietkonto nicht geführt** (keine Mietzahlung des Objekts im Jahr, `ledgerInUse` wie
    beim Rückstandshinweis): Die Vorauszahlung laut Staffel gilt als vereinnahmt, Steuer aus dem Soll, nichts offen; mit
    Rechnung über die Vorauszahlungen sagt das `vat.prepayment-assumed` (Auskunft, beziffert, Gegenstand Mietkonto;
    Durchsicht Geld S1-5, S4); führt
    das Objekt das Mietkonto, ist ein Mieter ohne Buchung ganz offen. **Monate vor dem Beginn des Kontos eines
    Mietverhältnisses** (#929, `ledgerTenancy`: Dauerauftrag zum Monatsende, Erfassung im Laufe des Jahres) gelten ebenso
    laut Staffel als gezahlt (je Bestandteil mit Vorzeichen, Steuer des Solls), denn das Mietkonto führt sie nicht;
    `vat.prepayment-assumed` nennt dann Monate und Betrag. Bei einer Jahreskorrektur zählen sie für die Steuer ebenso, ohne
    Hinweis (den Betrag nennt der Vermieter, #935). Invariante I6b rechnet diese Monate unabhängig mit. Hinweise am Mietverhältnis, wenn Steuer herausgerechnet
    wird (beziffert, Durchsicht Geld S1-5, S3): `vat.not-agreed` bei bewusst „enthalten“ (Auskunft in `INFORMATIONAL`,
    färbt nicht), `vat.on-top-unknown` bei „Weiß ich nicht“ und `vat.staffel-convert` bei „zuzüglich“ mit Beträgen noch
    brutto (beide färben; derselbe Code wie die Zeile im Cockpit, Spezifikation 6.6); gilt im Zeitraum mehr als einer,
    stehen die, die eine Handlung verlangen, bei beiden je beziffert mit der Steuer ihrer Monate (Geldprüfung S1-6a, K3),
    die Auskunft nur ohne sie. Dazu `vat.prepayment-unpaid` (nur mit Rechnung über die Vorauszahlungen und
    offenem Soll, Gegenstand Mietkonto). Alle entstehen nach `charge`, `warnings` wird danach neu gebildet. **Rückfälle
    und Wechsel** (S1-6a.2, Spezifikation 5.3, 6.6): je Rückfall der Auflösung im Zeitraum eine Warnung am Mietverhältnis
    (`vat.status-missing`, `vat.option-small-business`, `vat.option-on-home`, `vat.option-refused`,
    `vat.parking-not-parking` (#890), aus einem Backup auch `vat.option-partial`), beziffert mit der Steuer, die `wouldBeRate` in diesen Monaten ergeben hätte (`splitCharge` einmal
    mit diesen Monaten steuerpflichtig, Differenz der Ausgangssteuer; vor 2007 kein Satz, kein Hinweis). Auskünfte
    (`INFORMATIONAL`): `vat.treatment-changed`, wenn Behandlung oder Satz im Zeitraum wechseln (G1, G3, Rz. 24), und
    `vat.usage-left-option` mit dem Satz aus 15.7, wenn eine Option im Zeitraum endet (Stufe steuerfrei außer
    `endReason 'contractEnd'`, oder Rückfall wegen Umbau oder Antwort „Nein“). **Position ohne Angabe**
    (`vat.input-unknown`, `error` an der Position, nennt die Mieter): `inputVatCents` fehlt, die Zeile eines Mieters mit
    mindestens einem steuerpflichtigen Monat im Zeitraum ist nicht 0, und die Position gilt nicht ohne Angabe als „keine“
    (`inputVatAssumedNone` in shared/vat.ts: Grundsteuer, Versicherung, „laut Gemeinschaftsabrechnung“ ohne
    Einschränkung, also auch eine Gebühr (Geldprüfung S1-6a, S3), sonst nie eine Gebühr; dieselbe Regel belegt das
    Formular vor). In jeder Abrechnung, auch der getrennten Heizkostenabrechnung; Brennstoff,
    Vorrat und Übertrag kommen mit S1-6d. `vat.reverse-charge` fehlt noch: Die Kategorie `AE` einer E-Rechnung kommt nicht
    bis an die Position. **Vorschlag in Staffelart** (Stelle 13): `Statement.prepaymentBasis` im Monat nach dem Zeitraum,
    nur mit `charge`: `'net'` nur, wenn der Monat steuerpflichtig ist und die Steuer hinzukommt (`chargedBasis` in
    shared/vat.ts; `onTop 'yes'` setzt den bestätigten Umstieg voraus. Durchsicht Geld S1-5, S2: eine Stufe am Ende der
    Option erbt `'net'`, der Vorschlag ist dann brutto 209,00 statt 192,00); bei `'net'` rechnet der Vorschlag je Zeile ohne `inputVatCents`. Das
    Anschreiben trägt `adjustment.basis` (im eingefrorenen Auszug `letters.*.adjustment.basis`, gelesen von
    `frozenStepLetters`). Die Übernahme in die Staffel schreibt den Betrag wie bisher, **sperrt aber bei einem Mieter mit
    Steuerstaffel**, wenn `basis` (ohne Angabe brutto) nicht der Art der Staffel im Monat der Stufe entspricht
    (dieselbe Regel `chargedBasis` über die Behandlung des Monats, die `stepInputOf` wie der Schnappschuss auflöst; Durchsicht
    Geld S1-5, M1): brutto 209,00 in eine netto geführte Staffel ergäbe ein Soll von 248,71. **Im Rückfall** (Monat nur
    durch Status fehlt, Kleinunternehmer, keine Gewerbeeinheit oder Antwort „Nein“ steuerfrei) sperrt sie bei netto
    geführter Staffel in jeder Art (Geldprüfung S1-6a, S4): brutto übernommen gälten nach dem Beheben 248,71, netto fehlte
    bis dahin die Steuer; der Vorschlag darf dort brutto sein. Ebenso ein Stellplatz beim Kleinunternehmer (zulässig, kein
    Rückfall, steuerfrei nur durch den Status; `exemptOnlyByStatus` in shared/vat.ts). Das Ende der Option (Stufe `exempt`, netto geerbt) ist kein
    Rückfall, brutto angekündigt wird übernommen.
    Umgerechnet wird nicht, der Vermieter trägt die Stufe selbst ein. **Einzelbeträge mit Steuer je Nutzer** (S1-6d,
    Spezifikation 6.5): `CostItem.tenancyAmountsVat` gilt für die Zeile dieses Mieters (höchstens sein Anteil), die
    übrigen teilen `inputVatCents` der Position; mit Angabe für den Mieter kein `vat.input-unknown` für ihn. Was die übrigen
    mit ihren Anteilen nicht tragen können, sperrt mit `vat.amounts-vat-rest` (Fehler, beziffert, nennt die Angaben je
    Mieter); es geht nie still an den Vermieter.
  - **Zeilenfabrik und Steuer je Quelle** ([rowVat.ts](../../server/src/rowVat.ts), Umbau nach S1-6e): Jede Zeile mit Betrag entsteht
    über `makeRow` bzw. jede synthetische Position über `makeSyntheticItem`, mit einer `RowVat` (`known`, `derived` aus
    Quellen, `none`, `unknown` mit Lücke). Das Ledger je Abrechnung (`createVatLedger`) führt je Quelle (Position,
    synthetische Position, Übertrag, Vorrat, CO₂-Topf, Erstattung) die erwartete Steuer und die Zeilen; `unknown` ist eine
    Lücke, aus der `vat.input-unknown` entsteht (Art `item` an der Position, `stock`/`plant` an der Anlage). Gegenbuchungen
    tragen die Steuer ihrer Überträge mit anderem Vorzeichen, die Zeile des Vermieters zu einem Topf −Σ der Abzüge.
    `landlordRows`, `fuelCounterRows` und `fuelSynthetic` sind gebrandet (`BuiltRow`, `BuiltItem`), ein Objektliteral
    übersetzt dort nicht; für `st.rows` verbietet ein Wächter in row-vat.test.ts `rows.push({` außerhalb der Fabrik
    (erlaubt nur die Kürzung nach § 12 HeizkostenV, `cutOf.rows`). **Ledger nach Objektidentität**: Eine Kopie einer Zeile
    (`{ ...r }`) verlöre ihre Lücke; Weg b übernimmt Zeilen, Lücken und Spuren der Teilabrechnung (`settlementVatLedger`,
    `adoptLedger`); ob eine Lücke sperrt (`vat.input-unknown`), entscheidet die Abrechnung des Objekts mit ihren eigenen
    Monaten, die Teilabrechnung meldet nichts (Durchsicht B1: die Monate der Heizperiode übersahen eine Option, die erst danach
    beginnt). `SettlementOptions.onVatTrace` gibt die Spuren für die
    Invariante I9 heraus (invariant-vat-quelle.test.ts: je Quelle ohne Lücke Σ Steuer der Zeilen = Erwartung, jede Zeile
    in genau einer Spur, jede Lücke mit Anteil bei einem Mieter mit steuerpflichtigem Monat dieser Abrechnung ein sperrender
    Hinweis und keiner ohne, `vatNoticeProblems`; dazu I3 mit Steuer je Lieferung über zwei Heizperioden; fuel-stock-invariant.test.ts prüft die
    Steuer des Vorrats: Übergabe an die Folgeperiode, Teil im Endbestand plus verbrauchter Teil je Lieferung, Heizzeilen
    = Positionen + Anfangs- − Endbestand). **Eingefrorener Übertrag**: Gilt sein
    eingefrorener Betrag, gilt auch seine Steuer (`heating[].fuel.carries[].inputVatCents`); fehlt sie im Stand, wird sie
    aus der Position von heute abgeleitet. Die Steuer der Zeilen steht als optionaler Pfad im Auszug
    (`statements[].rows[].inputVatCents`, `landlord.rows[].inputVatCents`).
  - **Druck und Leser** (S1-6b, Spezifikation Abschnitt 4 „Was wo steht“): Bei `basis 'net'` stehen `{VorauszahlungNeu}`
    und `{VorauszahlungBisher}` mit „zuzüglich Umsatzsteuer“ (`LetterFacts.netBasis`), ebenso „Brief kündigt an“ der
    Übersicht. `{Kosten}` ist `charge.costsCents`; neue Platzhalter `{Rechnungsnummer}` (vor S1-7 leer),
    `{SteuernummerVermieter}` (Objekt vor Einstellungen, Steuernummer vor USt-IdNr.), `{ErgebnisNetto}`,
    `{ErgebnisUmsatzsteuer}`, ohne Umsatzsteuer leer (kein `LetterField` in einer CHECK-Liste, keine Migration;
    vat-neutral nimmt die vier Schlüssel aus). Die Aufstellung eines Mieters mit steuerpflichtigem Monat (`isVatInvoice`)
    ist eine Rechnung mit **einem** Netto (Durchsicht M1): bei „zuzüglich“ ohne steuerfreien Teil die Spalten „abzüglich
    Vorsteuer aus den Rechnungen“ und „Ihr Anteil netto (Entgelt)“ (`invoiceColumns`), darunter Entgelt, Steuer „auf“,
    Rechnungsbetrag; bei „enthalten“ keine Spalten, „Summe Ihrer Kosten (brutto)“, „darin Umsatzsteuer“, „Entgelt netto“;
    mit steuerfreiem Teil oder gemischten Arten ohne Spalten, hergeleitet aus den Kosten brutto (`invoiceSummary`, Satz aus
    `invoiceNotes`). Vorauszahlungen netto/Steuer/brutto nur bei `prepayment.invoiced`, sonst „bereits gezahlt“. Die letzte
    Zeile ist der Saldo wie im Brief; netto und Steuer in verschiedener Richtung tragen je ihr Wort (M2, auch
    `{ErgebnisNetto}`/`{ErgebnisUmsatzsteuer}`); mit offener Vorauszahlung davor der Zahlbetrag „Rechnungsbetrag abzüglich
    gezahlter Vorauszahlungen“ und das offene Soll mit Satz (M3, E22). Vermerk an `!st.invoice` (`invoiceMark`, M4): offen
    „Entwurf, keine Rechnung“, abgeschlossen ohne Nummer „Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)“;
    der Fußsatz (`invoiceFooter`) erst mit Nummer. Kopfzeile „USt-IdNr.“ oder „Steuernummer“ (`vatIdentLabel`). Die vier
    Platzhalter zeigt der Vorlagen-Editor nur mit Steuerstaffel bzw. Regelbesteuerung (`letterVatFieldsFor`,
    `installationVatFields`). Rechenweg je
    Zeile mit „darin Umsatzsteuer“ und „Ihr Anteil netto“, Kachel „Umsatzsteuer berechnet“ (`settlementTotals.vatCents`),
    Kontrollansicht je Mieter, offene Posten mit `dueVatCents`/`openVatCents` und „davon Umsatzsteuer“ je Zahlung
    (`paymentVat`, kumulativ gerundet, Plan E16), Erinnerung und QR-Zweck mit Rechnungsnummer. Wohnungsmieter drucken
    wie bisher; eingefrorene Stände ändern sich nicht. Tests vat-golden.test.ts,
    invariant-vat.test.ts, prepayment-steps.test.ts.
  - **Exporte, Stand, Vergleich, Steuerseite** (S1-6c, Spezifikation 5.7, 5.8): Format 2 des eingefrorenen Stands
    (`FrozenExtract` mit `charge` und `invoice`, db/CLAUDE.md), JSON-Export Fassung 2, Zeilen der Steuer in der
    Abrechnungs-CSV, neun Spalten am Ende der Übersichts-CSV (`vat` an `OverviewSettledRow`, `Kosten (EUR)` ist
    `charge.costsCents`). `compareWithFrozen` meldet auch eine geänderte Steuer im Saldo bei gleichem Betrag
    (`SettlementDeviation.vat`, `differenceCents` 0) und nennt die Rechnungsnummer des Stands (`invoiceNumber`);
    client/src/closedStand.ts nennt die Steuer ohne Vorzeichen in „Nachzahlung“ bzw. „Guthaben“ und sagt „Schließen Sie neu ab, ist die Rechnung Nr. … zu berichtigen.“ `taxReport.vatNotYet`
    speist den Hinweis der Steuerseite (`vatIncomeText`, je Grundlage; nennt Betrag je Mieter und was Mietfuchs nicht kennt:
    Zeilen 28, 79, 84):
    `vatCents` aus denselben Teilen wie die Einnahmen (`receivedIncome` mit `vatSink`: Tag des Eingangs, Zehn-Tage-Regel,
    Monate früherer Jahre; Steuer je Teil `sliceVatsOf` wie im Mietkonto; `sliceBucket` ordnet jeden Teil ein, `book` bucht
    Cent und Steuer zusammen, Invariante in invariant-steuer-zufluss.test.ts) plus die Steuer der Zahlungen aus der Abrechnung
    im Jahr (`settlementVat`, in index.ts aus `claimsOfStock` über `settlementVatInYear`, je Zahlung `paymentVat`),
    `sollVatCents` aus dem Soll des Mietkontos (Durchsicht M2). Tests vat-exporte.test.ts.
    **Eigene Zeile „Vereinnahmte Umsatzsteuer“** (#884, Vordruck 2025 Zeile 27, Kennzahl 09): `book` legt dieselbe Steuer je
    Zeile an das Mietverhältnis (`TaxReceivedTenancy.vat`, `TaxVatParts`: Miete, Umlagen, frühere Jahre samt „davon“),
    `withVatLines` in calc.ts die Steuer der Abrechnungszahlungen (`settlementVat`, Zeile 21/23) und die Steuer im Soll je
    Bestandteil (`received.vatSoll`, aus `claimSollWithVat` wie `sollVatCents`). `tenancyIncome`/`incomeLines`
    (shared/taxIncomeLines.ts) ziehen sie aus ihren Zeilen in `vat`; Zeile 32 und `totalCents` bleiben. Seite
    (`incomeTable`, Zeile `vat`, `unitRows`), Einnahmen.csv (Spalte nur mit Steuer) und Gesamtsicht lesen daraus. Ohne
    Steuerstaffel fehlen alle Felder, keine Zahl ändert sich. Erstattete und gezahlte Umsatzsteuer (Zeilen 28, 79) und die
    abziehbare Vorsteuer (Zeile 84) kennt Mietfuchs nicht; sie stehen nur im Hinweis. Invariante in
    invariant-steuer-zufluss.test.ts (Σ Teile = vereinnahmt, Zeilen + Steuer = Zeile 32, Σ Soll = `sollVatCents`).
  - **Rechnung beim Abschluss** (S1-7.1, Spezifikation 6.3, 15.14; [invoice.ts](../../server/src/invoice.ts)): Je Mieter mit Rechnung
    (`isVatInvoice`) stellt `issueForSettlement` im Vorgang des Abschlusses aus, vor dem Einfrieren, damit Anschreiben und
    Stand die Nummer tragen (`invoice` im Format 2, `{Rechnungsnummer}`). Modell `invoiceModelOf` (Art `B`, offen für
    Berichtigung `corrects`/`K` in S1-7.2), E-Rechnung im Kernformat über `toCii`: je Satz eine Gruppe S, steuerfreier Teil
    als Gruppe E mit `EXEMPTION_REASON` und als Satz in BT-22, Zeilen nach den Anteilen geteilt (`largestRemainder`),
    `seller.id` = Steuernummer (E28), BT-113 = vereinnahmte Vorauszahlungen, Zahlbetrag `invoicePayableCents` (bei Guthaben
    negativ, Art 380), kein Fälligkeitstag, nur Zahlungsbedingungen; bei Lastschrift ohne Zahlungsanweisung (#945, Abschnitt
    Nachzahlung bei Lastschrift). Bei „Ja“ auf Frage 10 immer Endrechnung mit Absetzung
    (E17), bei „Nein“ nur der gezahlte Betrag in BT-22. **Was fehlt, sperrt nur die Rechnung, nie den Abschluss**
    (`invoiceBlockers`, 6.3 Nr. 2): Steuernummer oder USt-IdNr. (`vat.invoice-data-missing`), Frage 10 „Weiß ich nicht“
    oder ohne Antwort (`vat.prepayment-invoice-unknown` mit `PREPAYMENT_UNKNOWN_SENTENCE`; ohne Antwort vorsichtig wie
    „Weiß ich nicht“), Anschrift; ebenso eine Verletzung nach `en16931Violations`. Diese Hinweise stehen nicht im
    Katalog der Berechnung, nur in `invoicePending` der Abrechnung und in der Antwort des Abschlusses
    (`invoices: { issued, pending }`). Bis 250,00 € (`ustdv.small-invoice-limit`) und beim Kleinunternehmer keine
    E-Rechnung (`eInvoiceDue`); dann ist die PDF aus dem Modell die Rechnung (E8). **Archiv**: Zeile in `issued_invoices`
    (Modell als JSON mit SHA-256, gesperrt bis 31.12. des achten Jahres nach `retentionLock`), XML als Dokument
    `e-rechnung` in `dokumente/` mit Sperre, `inTaxZip: false`; die Nummer `{Objekt}-B-{Zeitraum}-{Mietverhältnis}-{Zeit}`
    mit Kurzzeichen, die erst hier entstehen. Die XML entsteht im Vorgang vor dem Festschreiben; rollt die Transaktion danach zurück, räumt `transactionRemovingOnRollback` (um die Transaktion der vier Routen, die ausstellen; „Rechnung ausstellen“ läuft seit Durchsicht B1 ganz in einer) jede geschriebene Datei (N5, wie D1 bei der lesbaren Fassung). Ein Fehler nach dem COMMIT (Nummern der Belege, Ordner, Journal) lässt sie stehen. Wiederöffnen und erneut Abschließen behält eine Rechnung des Archivs (keine
    zweite), GET der Abrechnung legt sie aus dem Archiv über den Stand. Routen: `POST /api/settlement/:period/invoices`
    („Rechnung ausstellen“ nach dem Nachtragen, 409 offen, 201 mit `issued`, sonst 200), `GET /api/invoices/:number/model`
    (`view` aus der abgelegten XML zurückgelesen bzw. aus dem Modell, `intact`, `hasPdf`), `POST …/pdf` (lesbare
    Fassung, nur `%PDF-`, einmal, gesperrt; Verweise auf Mietverhältnis und Wohnung über `reachable` aus retention.ts,
    also `NULL`, wenn es sie nicht mehr gibt; scheitert das Einfügen, geht die Datei wieder weg), `GET …/zip` (XML und
    PDF; ohne eine abgelegte Datei 409 mit Satz statt eines leeren ZIP). Die PDF setzt der Browser
    (client/src/invoiceIssue.ts) mit der Fußzeile „Lesbare Darstellung der E-Rechnung Nr. …; maßgeblich ist die
    XML-Datei.“, sobald die Seite Abrechnung nach dem Ausstellen geöffnet wird, und spätestens „Rechnung als ZIP
    herunterladen“ (nicht beim Abschluss selbst). `GET /api/tenancies/:id/invoices` nennt die geltenden Rechnungen eines
    Mietverhältnisses (`tenancyInvoices`: Zeitraum, ausgewiesene Steuer) für Frage 11 in den Stammdaten. **Jeder Leser
    eines Stands nimmt die geltende Rechnung aus dem Archiv** (D3), nur bei gleichem Inhalt: Abrechnung
    (`withArchivedInvoices`), Anschreiben und Zweck des QR-Codes (`withArchivedLetters`, `{Rechnungsnummer}`),
    JSON-Export, Übersicht und `compareWithFrozen` (`archivedInvoiceMaps`), dazu die offenen Posten (N4: `invoiceFactsIn` in
    `closedBalancesOf` über `Stock.issuedInvoices` und `archiveFromRows`; Zahlungserinnerung, Mietkonto, Kontoauszug, `/api/settlement-claims`). Passt der Stand nicht zur Rechnung (R2), trägt
    die Zeile statt `invoice` `invoiceStanding` (Nummer und Tag der maßgeblichen Rechnung, der Vermerk nennt sie).
    **Zwei Fragen, zwei Schlüssel** (N3): Ob berichtigt wird, entscheidet `invoiceContentKey` über das **Soll** der
    Vorauszahlungen (vereinnahmt und offen, je mit Steuer) samt Antwort auf Frage 10, nicht über das Vereinnahmte (R3:
    eine Zahlung nach dem Ausstellen ist keine Berichtigung, UStAE 14.11 Abs. 4). Ob das Papier des Stands die Rechnung
    ist, entscheidet `invoicePaperKey`: dazu die abgesetzten Vorauszahlungen (gezahlt brutto und Steuer, offen) und der
    Zahlbetrag. Zählt der Stand eine spätere Zahlung mit, trägt er die Nummer nicht, auch nicht direkt nach einer K, die
    mit den Vorauszahlungen zum Tag der berichtigten Rechnung rechnet; nie zwei Papiere mit derselben Nummer und
    verschiedenen Beträgen. Den Rechnungsteil aus dem Modell zu nehmen, wurde verworfen: Ergebniskasten, Anschreiben und
    Zahlbetrag folgen dem Stand. Rechnet eine Berichtigung, setzt sie die bis zum Tag der geltenden Rechnung vereinnahmten
    Vorauszahlungen ab (`SettlementOptions.invoiceReceiptsUntil` aus `invoiceDatesOf`, § 14 Abs. 5 Satz 2 UStG). Frage 10
    liest `prepaymentInvoicedAt` (shared/vat.ts): für die Heizvorauszahlung einer getrennten Heizkostenabrechnung die
    eigene Stufe, ohne sie die Antwort für alle Vorauszahlungen (R4). Geltend ist je Mieter die Zeile, die keine andere
    berichtigt (`currentInvoiceRows`, D6), nicht die mit dem spätesten Zeitpunkt. Die Kurzzeichen der Nummer stehen am
    Objekt und am Mietverhältnis; fehlen sie dort (Sicherung von vor dem Ausstellen eingespielt), nimmt `codesFor` die der
    jüngsten Rechnung im Archiv, ein neues meidet die des Archivs (D5). **Stellplatz mit Umsatzsteuer** (R5):
    `vat.invoice-parking` hält die Rechnung an, bis Frage 4 erfasst, ob der Mieter Unternehmer ist (§ 14 Abs. 2 Satz 2,
    Abs. 4 Satz 1 Nr. 9 UStG); auch für Berichtigungen. **Frist** `invoiceDue` in „Demnächst fällig“ und im Kalender:
    sechs Monate nach Ende des Zeitraums (`ustg.invoice-due-months`, § 14 Abs. 2 Satz 2 UStG), ab 30 Tagen vorher offen,
    der Satz nennt § 26a Abs. 2 Nr. 1 UStG; je Mieter mit Steuerstufe ohne Rechnung im Archiv, für die Rechnung H je
    Anlage und Heizperiode (`plantId`, `plantName`, Weg d, R4; nur Mieter, die die Anlage versorgt). Tests invoice.test.ts, api-rechnung.test.ts,
    fristen-cockpit.test.ts. Getrennte Heizkostenabrechnung als eigene Rechnung H: docs/heizung.md (Weg d).
  - **Berichtigung, Rücknahme, Wegfall** (S1-7.2, Spezifikation 5.6, 15.16, Plan E10; `correctionPlan`, `standingNotices`
    in [invoice.ts](../../server/src/invoice.ts)): **Das Archiv entscheidet, nicht der Verlauf.** Gilt für Mieter und Zeitraum (und Anlage,
    `archivedInvoices`) schon eine Rechnung, ist jede neue Fassung eine Berichtigung (Art `K`, `corrects` = die geltende
    Nummer, `typeCode 384`, BG-3 mit Nummer und Tag, Satz „Berichtigung der Rechnung Nr. … vom …“, § 31 Abs. 5 UStDV);
    sie entsteht nur, wenn sich der Inhalt ändert (`invoiceContentKey`: Beträge, Steuer je Satz, Vorauszahlungen, Zeilen),
    sonst gilt die Rechnung weiter (Wiederöffnen ohne Änderung, Rücksprung oder Sicherung über den Abschluss mit denselben
    Zahlen). Eine E-Rechnung wird als E-Rechnung berichtigt, auch ohne Steuer (vorsichtige Auslegung). Grund `reason`:
    `withdrawn` (Stufe `exempt` mit `endReason 'withdrawn'` im Zeitraum, Steuer sinkt): ohne `consentOn` keine
    Berichtigung, `vat.option-withdrawn` an Abrechnung, Abschluss und im Cockpit, die Rechnung bleibt maßgeblich (§ 14c
    Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5 UStG); mit `consentOn` Berichtigung beim nächsten Abschluss. `usageLeft` (Stufe
    mit `endReason 'usageLeft'` oder Bestätigung „no“ im Zeitraum): sofort, ohne Zustimmung (§ 14c Abs. 1 Satz 2, § 17
    Abs. 1 UStG); solange die abgeschlossene Abrechnung noch Steuer trägt, bietet `vat.option-refused` das Wiederöffnen an.
    Sonst `reopen`. **Ende ohne Grund** (R1): Fällt die Steuer für Monate der Rechnung weg, ohne dass die Stufe einen
    Grund nennt (oder ist die Steuerstaffel entfernt), berichtigt Mietfuchs nicht; `vat.option-end-reason` sagt, dass
    der Grund über den Weg entscheidet (Rücknahme mit Zustimmung oder Wegfall beim Mieter), und Frage 11 in den
    Stammdaten fragt ihn. **Je Monat, nicht nach der Summe** (N1): Das Modell hält die Monate mit Steuer fest (`taxMonths`, `taxedMonthsOf` mit derselben Auflösung wie der Schnappschuss); verliert einer davon die Steuer ohne Grund oder durch eine Rücknahme ohne `consentOn`, sperrt die Berichtigung, auch wenn höhere Kosten die Steuer insgesamt steigen lassen. Ältere Modelle ohne `taxMonths` entscheiden nach der Summe. **Falsch eingetragen** (N2, `endReason 'misentered'`, Schritt 0136): Verliert ein Monat der Rechnung die Steuer, ohne dass die Option endet (Beginn später, Option entfernt), fragt Frage 11 in den Stammdaten auch ohne Ende (`lostTaxOf` aus `taxMonths` von `GET /api/tenancies/:id/invoices`); der Grund steht an einer Stufe `exempt` ab dem ersten solchen Monat vor der Option. Entscheidung: wie die Rücknahme, Berichtigung nur mit `consentOn` (sonst `vat.option-withdrawn` mit eigenem Satz), denn eine Rechnung mit gesondert ausgewiesener Steuer gilt als Ausübung der Option (UStAE 9.1 Abs. 3 Sätze 6, 7), und deren Rückgängigmachen wirkt erst, wenn die Gefährdung des Steueraufkommens beseitigt ist (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG, UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 11); als Berichtigung nach § 14c Abs. 1 Satz 2 ohne Zustimmung stünde der Vermieter mit einer Steuer da, die das Finanzamt weiter verlangt. Fehlten die Voraussetzungen der Option, ist der Grund „Nutzung ohne Vorsteuerabzug“ der Weg ohne Zustimmung. Die K trägt `reason 'misentered'`, BT-22 nennt die Zustimmung, die Steuer aus den Vorauszahlungen wird wie bei `withdrawn` berichtigt, und der Satz dazu sagt, dass die Berichtigung erst mit der Rückzahlung wirkt (UStAE 14c.1 Abs. 5 Satz 4). **Steuer aus den Vorauszahlungen bei Rücknahme oder Wegfall** (V2, `prepaymentVatRefundCents`, `prepaymentRefundNote`): Die K setzt nur das Entgelt der Vorauszahlungen ab (Fall G4: 2.400,00 €, zahlbar 104,00 €); die Steuer, die die berichtigte Rechnung dort absetzte (456,00 €), steht als Guthaben im Mietkonto (Soll ohne Steuer), und BT-22 berichtigt ihren Ausweis mit (UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 5 Satz 4, Abs. 7 Satz 3, Abs. 11). Zahlungen nach dem Abschluss ändern die Abrechnung nicht und sind keine Berichtigung (UStAE 14.11
    Abs. 4). **Anschreiben zur Berichtigung** (Fall G4: der Brief nannte nur „Nachzahlung 104,00 €“, der Mieter hatte mit B 119,00 €
    Guthaben): ein fester Absatz, kein Baustein (die Bausteine stehen per CHECK fest, keine Migration), `correctionParagraph` in
    shared/letter.ts aus `StatementLetter.correction` (eigene Nummer, berichtigte Nummer und Tag, Grund, Ergebnis der berichtigten
    Rechnung `previousBalanceCents` aus ihrem Modell, `prepaymentVatRefundCents`). Decken die Monate der Erstattung nicht den
    ganzen Zeitraum (Ende mitten im Zeitraum, Option erst ab Juli), nennen Brief und BT-22 sie gleich (`prepaymentVatRefundMonths`,
    `refundSpanText`: „ab Juli 2025“). Sind sie unbekannt oder gewinnt die K zugleich Monate mit Steuer, bleibt der Brief beim Satz
    ohne Monate und BT-22 sagt „für die Monate, in denen keine Umsatzsteuer mehr anfällt“. Nie eingefroren: `withArchivedLetters` setzt
    es beim Lesen aus dem Archiv (`letterCorrectionOf`, nur wenn der Stand die K trägt), so auch nach „Rechnung ausstellen“ und
    in der getrennten Heizkostenabrechnung. Die Oberfläche setzt den Absatz nach der Einleitung vor das Ergebnis
    (client/src/letterView.ts, auch unter der Tabelle ohne Anschreiben) und im Kopf der Aufstellung eine Zeile „Berichtigung der
    Rechnung Nr. … vom …: bisher …, jetzt …“ (`correctionLine`). **Kein Rücksprung über „Rechnung ausstellen“** (D4, revert.ts): eine Gruppe mit neuer Zeile in
    `issued_invoices` lehnt der Rücksprung mit Satz ab; der Generator der Invariante nimmt die Route in einem festen
    Schritt. Abgeschlossen mit abweichendem Inhalt und ohne K nennt `vat.invoice-correction-due`, „Rechnung ausstellen“
    stellt die Berichtigung aus. Die Vorschau einer Sicherung nennt Rechnungen, die seitdem ausgestellt wurden
    (`invoiceArchiveNote` in db/snapshotPreview.ts): Sie bleiben (`keepLockedRows`), die Abrechnungen kommen aus der
    Sicherung. Tests vat-golden.test.ts (G4, G4b), api-rechnung-berichtigung.test.ts, api-rechnung-heizung.test.ts.
- **Abschlüsse sind eindeutig je (Objekt, Zeitraum).**
- **Routen nehmen `?property=`**, beim Anlegen einer Wurzel `propertyId` im Rumpf (`propertyOf`).
  **Fehlt die Angabe und gibt es genau ein Objekt, gilt dieses**; bei mehreren 400 statt still
  alle. Belege, Backup, die Gesamtsicht der Steuer (`/api/tax/overview`) und die globale Suche (`/api/search`, #1060:
  `?only=`/`?prefer=` statt `?property=`, Index in [search.ts](../../server/src/search.ts), gemerkt in Teilen je Quelle in [searchIndex.ts](../../server/src/searchIndex.ts)) sind installationsweit.
- **Ändern und Löschen prüfen das genannte Objekt** (#692, `requireInProperty` in [requestProperty.ts](../../server/src/requestProperty.ts)): `PUT` und `DELETE
  /api/<Sammlung>/:id` und `PUT /api/costItems/:id/split` lehnen mit 409 und Satz ab („Diese Wohnung gehört zu „A“, gewählt
  ist „B“. Geändert wurde nichts. Wechseln Sie zu „A“ oder laden Sie die Seite neu.“, ohne Bezeichnung „Ohne Namen“), wenn `?property=` ein anderes Objekt nennt als das des Datensatzes (Wurzel oder geerbt wie
  in `narrowToProperty`). **Ohne `?property=` gilt die Kennung allein, wie bisher**, auch bei mehreren Objekten: Skripte
  und alte Tabs arbeiten weiter, und Seiten über alle Objekte (Ordner der Belege) nennen keines. Beim Verschieben einer
  Wohnung nennt die Adresse das bisherige Objekt, der Rumpf das neue. Die Oberfläche schickt das gewählte Objekt mit
  (Wächter in client/src/pages/objektBeimAendern.test.tsx). **Dieselbe Prüfung als Vorschaltung** (`RECORD_ROUTES`) vor
  jeder Anfrage außer GET an `/api/heating-plants/:id/…` und `/api/heating-settlement/:plant/…` (Heizanlage),
  `/api/fuel-deliveries/:id`, `/api/co2-refunds/:id`, `/api/deposit-entries/:id`, `…/from-payment/:paymentId` (Zahlung),
  `/api/rent-increases/:id` und unter `/api/tenancies/:id/…` (Mieterwechsel, Mieterhöhung) und `/api/units/:id/…`
  (Zwischenablesung); sie liest vor dem Schreiben in einem eigenen Vorgang. Das Objekt eines Datensatzes liest
  `propertyOfRecord` mit einer Abfrage nach Kennung. **Beim Anlegen und Ändern** prüfen `/api/tenancies` (Wohnung), `payments`
  und `/api/deposit-entries`, `/api/co2-refunds` (Mietverhältnis) und `readings` (Zähler) einen Verweis im Rumpf gegen
  `?property=` (`requireReferencesInProperty`, `requireReferenceInProperty`); ein PUT hängt so nichts in ein anderes Objekt
  um. Die Oberfläche nennt das Objekt auch beim Anlegen (dritter Wächter in client/src/pages/objektBeimAendern.test.tsx). Ohne Prüfung, mit Grund: `/api/properties/:id/…` (die Kennung ist das
  Objekt), Auswertungen (am Beleg, Objekt fest nach der ersten Buchung, `placeAssessment`), Belege, Kontoauszug, Rechtswerte, KI, Verlauf,
  Vorversionen, Geräte (installationsweit), `/api/settlement/:period/…` und `/api/rentledger/:year/…` (Objekt nur aus
  `?property=`), Anschreiben je Mietverhältnis (`letterTarget` prüft schon), `/api/rent-increase-group…` (#1044, die
  Mitglieder nennen ihre Mietverhältnisse selbst und gehören oft zu mehreren Objekten), `/api/invoices/:number/*` (die Nummer nennt Objekt und Mietverhältnis selbst, das Archiv gilt installationsweit und bleibt auch nach dem Löschen des Objekts). Eine Ablehnung schreibt nichts und legt
  keinen Schritt im Verlauf an (api-objekte.test.ts, api-mieterhoehung-schreiben.test.ts).
- **Einstellungen**: Name und Adresse gehören zum Objekt (`settings.house_name`/`address` stehen
  nur noch für den eingefrorenen Eingang da). Vermieter, IBAN und Zahlungsfrist sind in `settings`
  die Vorgabe, am Objekt `null` = „Vorgabe gilt“ (`effectiveLandlord` in client/src/landlord.ts). **Geerbt wird
  immer, sichtbar gemacht bei einem anderen Vermieter** (#761, `otherLandlord`, `inheritedForOther` in shared/landlord.ts; Name
  ohne Groß-/Kleinschreibung und Mehrfach-Leerraum verglichen): Feld und Karte des Objekts nennen die geerbten Werte im
  Wortlaut, Speichern fragt einmal nach (`inheritQuestion` in client/src/propertyForm.ts; „Übernehmen“ trägt Anschrift,
  Kontakt und IBAN am Objekt ein, der Druck bleibt gleich), und das Cockpit zeigt für solche Bestände einen Hinweis in der
  Zeile „Vermieter und Bankverbindung“, bis eigene Angaben oder die übernommenen am Objekt stehen.
- **Die db.json kennt keine Objekte** (`LegacyUnit`, `LegacyMeter`, `LegacyCostItem` in store.ts).
  Tests, die einen Bestand in die Datenbank bringen, gehen über `openDatabaseWithStock`.
- **Oberfläche**: `PropertyProvider` (client/src/property.tsx), Abrufe mit `withProperty`. Nach dem
  Wechsel in ein Objekt ohne Wohnungen steht oben „Zurück zu …“ (#157, client/src/propertyView.ts).
