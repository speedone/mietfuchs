// Die Hinweise der Berechnung (#112): die Tabelle der Codes und der eine Weg, auf dem ein Hinweis entsteht. Eigene
// Datei seit Schritt 7 des Umbaus (#1344), weil schon die Ablesungen eines Zählers Hinweise bilden (kernel/readings.ts)
// und kein Baustein des Kerns calc.ts einbinden darf.
import type { Notice, NoticeLevel, NoticeSubject } from '../../../shared/types.ts'
import type { TermId } from '../../../shared/glossary.ts'
import { LAW_AS_OF, onlyVersion, valueAt } from '../../../shared/law/register.ts'
import { betrkvTvSignal } from '../../../shared/law/bgb-betrkv.ts'
import { hkvConsumptionShare } from '../../../shared/law/heizkostenv.ts'
import { checkedParts } from '../noticeParts.ts'

// Ein Datum in den Meldungen der Zähler deutsch, wie überall in der Oberfläche (#142): Der
// Vermieter liest „am 01.07.2025“ und nicht „am 2025-07-01“. Aus der Zeichenkette gebaut und nicht
// über `Date`, damit keine Zeitzone einen Tag verschiebt.
export function fmtDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso
}

// Jede Meldung der Berechnung hat einen festen Code, und Stufe, Titel und Regel hängen am Code
// und nicht an der Stelle, die sie ausgibt. So kann derselbe Code nie mit zwei Stufen
// erscheinen, und wer eine Meldung ergänzt, muss sie hier eintragen: `warn` nimmt nur Codes aus
// dieser Tabelle. Der Text bleibt an der Stelle, weil er die Einzelheiten des Falls nennt.
// Die Stufen sind in shared/types.ts (`NoticeLevel`) fachlich bestimmt.
// `terms`: die Begriffe des Lexikons (#113), die den Hinweis erklären, mindestens einer.
type NoticeKind = { level: NoticeLevel, title: string, rule?: string, terms: [TermId, ...TermId[]] }
const noticeKinds = {
  'meter.replacement-without-end': { level: 'warning', title: 'Zählerwechsel ohne Endstand', terms: ['meterReading'] },
  'meter.negative': { level: 'warning', title: 'Negativer Verbrauch', terms: ['meterReading'] },
  'meter.tariff-negative': { level: 'warning', title: 'Negativer Verbrauch in einem Tarif', terms: ['meterReading'] },
  'meter.same-day': { level: 'warning', title: 'Mehrere Ablesungen am selben Tag', terms: ['meterReading'] },
  // Systemprüfung: Geht ein negativer Verbrauch in den Verteilschlüssel einer Position ein, steht das an der Abrechnung
  // (eigener Code, weil die Stufe am Code hängt; `meter.negative` bleibt die Warnung, wenn er sich aufhebt).
  'meter.negative-in-key': { level: 'error', title: 'Negativer Verbrauch im Verteilschlüssel', terms: ['meterReading', 'consumptionKey'] },
  // Eine benutzte Ablesung mit Datum nach dem Stichtag: gerechnet wird wie erfasst (tagesanteilig), deshalb Warnung.
  // #1363: krumm gespeicherter Tag aus altem Bestand, gelesen (Warnung) oder weggelassen (Fehler: die Beträge stimmen dann nicht).
  'stock.day-read': { level: 'warning', title: 'Datum im Bestand prüfen', terms: ['billingPeriod'] },
  'stock.day-dropped': { level: 'error', title: 'Datum im Bestand unlesbar', terms: ['billingPeriod'] },
  'stock.day-ignored': { level: 'warning', title: 'Angabe ohne lesbares Datum', terms: ['billingPeriod'] },
  'meter.reading-future': { level: 'warning', title: 'Ablesung mit Datum in der Zukunft', terms: ['meterReading'] },
  // #1023: Umstellung auf zwei Tarife im oder nach dem Zeitraum: davor zählt nur HT, ein Mieter zahlt womöglich zu viel.
  'meter.tariffs-mixed': { level: 'warning', title: 'Stand NT erst ab einem späteren Tag', terms: ['twoTariffs', 'consumptionKey'] },
  // #342: error, denn nach dem Zählertyp wird nicht verteilt (Verbrauchsschlüssel) bzw. die Anlage nicht (eigene
  // Heizkostenabrechnung); der Betrag steht beim Vermieter.
  'meter.units-mixed': { level: 'error', title: 'Zähler in verschiedenen Einheiten', terms: ['meterUnit', 'consumptionKey'] },
  // Durchsicht von #342 (E1): Eine unbekannte Einheit neben anderen rechnet wie vor #342 mit Faktor 1; ob das stimmt,
  // weiß nur der Vermieter. warning, weil ein Mieter zu viel zahlen kann, aber nichts gesperrt ist.
  'meter.unit-unknown': { level: 'warning', title: 'Einheit eines Zählers unbekannt', terms: ['meterUnit', 'consumptionKey'] },
  // E2: Bei gemischt bekannten Einheiten rechnet ein Topf der eigenen Abrechnung in der Grundeinheit, und eine
  // Schätzung nach § 9a gilt dann in ihr. Ein Hinweis, weil die Zahl womöglich in der Einheit der Zähler gemeint war.
  'heating.estimate-base-unit': { level: 'hint', title: 'Schätzung in der Grundeinheit', terms: ['meterUnit', 'heatingEstimate'] },
  // Heizung PR 21 (#98): eine Warnung, keine Sperre; die Werte werden verwendet (Entwurf 3.12, #91). Nur auf der
  // Zähler-Seite und im Cockpit, nie auf der Abrechnung (wie die übrigen Zählerhinweise).
  'meter.calibration-overdue': { level: 'warning', title: 'Eichfrist abgelaufen', rule: 'meter-calibration', terms: ['meterCalibration', 'meterReading'] },
  // Geschätzte Ablesung (#98): eine Angabe, keine Sperre und keine andere Rechnung. Wie die Eichfrist nur auf der
  // Zähler-Seite; beim Mieter steht die Schätzung im Text seiner Zeile.
  // #1022: Der Versorgungszähler einer Gasheizung ergibt eine Menge, die nur in der anderen Einheit zur Rechnung passt.
  'meter.gas-unit-m3': { level: 'hint', title: 'Zählt der Gaszähler in m³?', terms: ['meterUnit', 'fuelDelivery'] },
  'meter.gas-unit-kwh': { level: 'hint', title: 'Zählt der Gaszähler in kWh?', terms: ['meterUnit', 'fuelDelivery'] },
  'meter.reading-estimated': { level: 'hint', title: 'Ablesung geschätzt', rule: 'meter-estimate', terms: ['meterReading'] },
  // § 9a Abs. 2 HeizkostenV bei geschätzten Ablesungen (#98): Mietfuchs stellt nicht still um, sondern warnt mit der Quote;
  // umgestellt wird über die Schätzung nach § 9a auf der Seite Heizkosten. warning, weil eine Rechtsregel verletzt sein kann.
  'heating.reading-estimate-over-25': { level: 'warning', title: 'Geschätzte Ablesungen über der Grenze des § 9a Abs. 2', rule: 'heating-estimate', terms: ['heatingEstimate', 'meterReading'] },
  // § 556a Abs. 1 Satz 2 BGB (#98): Wasser nicht nach Verbrauch, obwohl jede vermietete Wohnung einen Zähler hat. Ein
  // Hinweis: Eine abweichende Vereinbarung geht vor, und ob es sie gibt, weiß Mietfuchs nicht.
  'key.water-not-by-meter': { level: 'hint', title: 'Wasser nicht nach Zählern', terms: ['consumptionKey'] },
  'basis.self-no-persons': { level: 'warning', title: 'Personenzahl der eigenen Wohnung fehlt', terms: ['ownShare', 'personDays'] },
  'basis.self-no-area': { level: 'warning', title: 'Wohnfläche der eigenen Wohnung fehlt', terms: ['ownShare', 'distributionBasis'] },
  'basis.unit-no-area': { level: 'warning', title: 'Wohnfläche fehlt', terms: ['distributionBasis'] },
  'basis.tenancy-no-persons': { level: 'warning', title: 'Personenzahl fehlt', terms: ['personDays'] },
  // #204: Stufe `error`, obwohl verteilt wird: Die Angaben widersprechen sich, und die Mieter der
  // Wohnung tragen für dieselben Tage doppelt. Verweigert wird nicht (Zielbild #91), beziffert schon.
  'tenancy.overlap': { level: 'error', title: 'Mietverhältnisse überschneiden sich', terms: ['tenancyOverlap'] },
  // #1426: ein älterer Bestand mit Auszug vor dem Einzug. Der Mieter fehlt in der Abrechnung, sein Anteil liegt beim Vermieter.
  'tenancy.end-before-start': { level: 'error', title: 'Auszug vor dem Einzug', terms: ['vacancy'] },
  // Bewusst eingetragene 0 bei einer Einheit ohne Fläche und Bewohner (Garage, Stellplatz, #135)
  'basis.unit-zero': { level: 'hint', title: 'Einheit ohne Fläche', terms: ['distributionBasis'] },
  'basis.tenancy-zero': { level: 'hint', title: 'Mietverhältnis ohne Personen', terms: ['personDays'] },
  // #880: Gewerbe, Stellplatz oder Lager mit Fläche und 0 Personen. Dort ist die Personenzahl keine Pflicht (leer = 0),
  // die 0 also eine Angabe und keine vergessene Zahl; eine Auskunft (INFORMATIONAL), wie `basis.tenancy-zero`.
  'basis.tenancy-nonresidential-no-persons': { level: 'hint', title: 'Einheit ohne Personen', terms: ['personDays'] },
  // Ein Hinweis und keine Warnung (#177): Nichts ist falsch erfasst, und das Geld landet, wo es nach
  // dem Grundsatz hingehört. Zu prüfen ist nur, ob der Ansatz für die leere Wohnung, eine Auslegung,
  // zum Mietvertrag passt.
  'basis.vacancy-persons': { level: 'hint', title: 'Leerstand beim Personenschlüssel', terms: ['vacancy', 'personDays'] },
  // Eine leere Einheit ohne Fläche ist beim Personenschlüssel kein Leerstand (#177); wie bei
  // `basis.unit-zero` ist die 0 meist eine Angabe (Garage, Stellplatz).
  'basis.vacancy-no-area': { level: 'hint', title: 'Leere Einheit ohne Fläche', terms: ['vacancy', 'personDays'] },
  // Zimmer einer Wohnung (#573): Ohne Fläche der Wohnung gelten die Zimmerflächen, wie sie stehen. Fehlen darin Küche,
  // Bad und Flur, tragen die übrigen Mieter im Haus zu viel; das Geld landet vermutlich anders als gewollt.
  'unit.rooms-area': { level: 'warning', title: 'Wohnfläche der Wohnung mit Zimmern fehlt', terms: ['roomOfFlat', 'distributionBasis'] },
  // Ein Zimmer außerhalb der Verteilbasis einer Position: Sein Teil bleibt beim Vermieter, obwohl vielleicht ein Mieter
  // ihn tragen sollte; das Geld landet vermutlich anders als gewollt.
  // Ein Zimmer mit Fläche 0 neben Zimmern mit Fläche bei „laut Gemeinschaftsabrechnung“: Sein Anteil an der Wohnung geht
  // an die übrigen Zimmer; vermutlich ist die Fläche vergessen (Nachprüfung C1). Am Zähler der Wohnung, der nach Fläche geteilt wird, zählt es
  // stattdessen geschätzt mit der durchschnittlichen Fläche der übrigen (#1615).
  'rooms.zero-area': { level: 'warning', title: 'Zimmer ohne Fläche', terms: ['roomOfFlat', 'distributionBasis'] },
  // Dort nicht mitgezählt, weil es das ganze Jahr nicht beteiligt ist und kein Mietverhältnis hat: eine Auskunft (INFORMATIONAL), denn beim
  // Abstellraum ist die 0 eine Angabe und nichts zu beheben.
  'rooms.zero-area-outside': { level: 'hint', title: 'Nicht beteiligtes Zimmer ohne Fläche', terms: ['roomOfFlat', 'distributionBasis'] },
  'rooms.outside-basis': { level: 'warning', title: 'Zimmer außerhalb der Verteilbasis', terms: ['roomOfFlat', 'distributionBasis'] },
  // Kosten nur einer Wohnung mit Zimmern (Strom, Internet der WG) sind keine Betriebskosten (#573, Entwurf „Rechtliche Grundlage“).
  'rooms.household-cost': { level: 'warning', title: 'Kosten nur der Wohnung mit Zimmern', terms: ['roomOfFlat', 'distributionBasis'] },
  // Nutzungswechsel (#259): eine Auskunft, nichts ist falsch erfasst; färbt das Cockpit nicht.
  'usage.changed': { level: 'hint', title: 'Nutzung wechselt im Zeitraum', terms: ['usageChange', 'ownShare'] },
  // Ein Mietverhältnis in einer Zeit, in der die Einheit nicht vermietet ist: Die Angaben widersprechen sich, und
  // für diese Tage trägt der Mieter nichts. `error` wie #204, denn nur der Vermieter weiß, welche Angabe stimmt.
  'usage.tenancy-conflict': { level: 'error', title: 'Mietverhältnis in einer Zeit ohne Vermietung', terms: ['usageChange'] },
  // #1287: dieselbe Lage in einer durchgehend selbstgenutzten Einheit, aber ohne Vorauszahlung im Zeitraum, etwa Angehörige
  // oder Untermieter mit der Voreinstellung „Vorauszahlung mit Abrechnung“. Meist ist nichts abzurechnen, also kein
  // Fehler; ist die Einheit doch vermietet, kann eine Nachzahlung verfallen, deshalb nennt der Text die Abrechnungsfrist.
  'usage.tenancy-self-use': { level: 'warning', title: 'Mietverhältnis in einer selbstgenutzten Einheit', terms: ['usageChange', 'flatRate', 'inclusiveRent'] },
  // #1287: Mietverhältnis in einer Wohnung, die im ganzen Zeitraum außerhalb der Abrechnungseinheit steht. Das kann gewollt
  // sein (gesondert abgerechnet), deshalb eine Auskunft (INFORMATIONAL) und kein Widerspruch.
  'usage.tenancy-outside': { level: 'hint', title: 'Mietverhältnis außerhalb der Abrechnungseinheit', terms: ['billingUnit', 'usageChange'] },
  'tv-signal.partial-year': { level: 'warning', title: `Kabelfernsehen nur bis ${fmtDay(onlyVersion(betrkvTvSignal).validTo ?? '')} umlagefähig`, rule: 'tv-signal', terms: ['cableTv', 'notAllocable'] },
  'tv-signal.ended': { level: 'warning', title: 'Kabelfernsehen nicht mehr umlagefähig', rule: 'tv-signal', terms: ['cableTv', 'notAllocable'] },
  'tv-signal.new-system': { level: 'warning', title: 'Kabelfernsehen bei neuer Anlage nie umlagefähig', rule: 'tv-signal', terms: ['cableTv', 'notAllocable'] },
  'item.no-basis': { level: 'warning', title: 'Position geht ganz an den Vermieter', terms: ['distributionBasis'] },
  // #316 (Durchsicht M2): Umbau im Zeitraum bei einer Position „nur Gewerbe laut Vertrag“; eine Auskunft, nichts ist falsch.
  'gewerbe.only-kind-changed': { level: 'hint', title: 'Position nur für Gewerbe bei einem Umbau im Zeitraum', terms: ['distributionBasis'] },
  // #316 (E26): eine Position „nur Gewerbe laut Vertrag“ ohne gewählte Gewerbeeinheit unter den Beteiligten.
  'gewerbe.only-no-unit': { level: 'warning', title: 'Position nur für Gewerbe, aber kein Gewerbe beteiligt', terms: ['distributionBasis'] },
  // Vorwegabzug für Gewerbe (#1015)
  'commercial-share.no-unit': { level: 'error', title: 'Vorwegabzug für Gewerbe ohne Gewerbeeinheit', terms: ['commercialPreDeduction'] },
  'commercial-share.no-rest': { level: 'error', title: 'Rest nach dem Vorwegabzug ohne übrige Einheiten', terms: ['commercialPreDeduction'] },
  'commercial-share.kind-changed': { level: 'hint', title: 'Vorwegabzug für Gewerbe bei einem Umbau im Zeitraum', terms: ['commercialPreDeduction'] },
  'commercial-share.capped': { level: 'warning', title: 'Vorwegabzug für Gewerbe über dem Betrag des Teils', terms: ['commercialPreDeduction'] },
  // #316 (S1-5, Spezifikation 6.1 Nr. 3a, 6.6; Plan E21): Zuschlag nicht vereinbart; die Steuer wird aus dem Betrag
  // herausgerechnet, beziffert. Bei „Nein, sie ist enthalten“ eine Auskunft, die Zahl ist richtig (INFORMATIONAL, färbt
  // nicht; Durchsicht Geld S1-5, S3).
  'vat.not-agreed': { level: 'hint', title: 'Umsatzsteuer nicht als Zuschlag vereinbart', terms: ['vatOption', 'inputVat'] },
  // #316 (Durchsicht Geld S1-5, S3): gerechnet wie `vat.not-agreed`, aber die Antwort auf die Frage nach dem Zuschlag ist
  // „Weiß ich nicht“; der Vermieter klärt sie am Mietvertrag. Eigener Code, weil er färbt.
  'vat.on-top-unknown': { level: 'hint', title: 'Umsatzsteuer: Zuschlag im Vertrag nicht geklärt', terms: ['vatOption', 'inputVat'] },
  // #316 (Spezifikation 6.6, 15.11; Durchsicht Geld S1-5, S3): „Umsatzsteuer kommt hinzu“ gesetzt, die Beträge stehen aber
  // noch brutto in den Staffeln; gerechnet wie `vat.not-agreed`, bis der Umstieg bestätigt ist. Färbt.
  'vat.staffel-convert': { level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', terms: ['vatOption', 'inputVat'] },
  // #316 (S1-5, Spezifikation 6.1 Nr. 5, 6.6; Plan E22): Rechnung über die Vorauszahlungen besteht, ein Teil des Solls ist
  // nicht vereinnahmt und wird in der Rechnung nicht abgesetzt, beziffert.
  'vat.prepayment-unpaid': { level: 'hint', title: 'Vorauszahlungen mit Umsatzsteuer nicht ganz gezahlt', terms: ['prepayment', 'prepaymentInvoice'] },
  // #316 (Durchsicht Geld S1-5, S4): Ohne geführtes Mietkonto gilt die Vorauszahlung als vereinnahmt, und die Rechnung über
  // die Vorauszahlungen setzt sie ab (§ 14 Abs. 5 Satz 2 UStG). Eine Auskunft (INFORMATIONAL), beziffert.
  'vat.prepayment-assumed': { level: 'hint', title: 'Vorauszahlungen mit Umsatzsteuer als gezahlt angenommen', terms: ['prepayment', 'prepaymentInvoice'] },
  // #934 (Durchsicht M1): Brutto ist von den Vorauszahlungen nichts offen, die Steuer darauf aber nicht ganz vereinnahmt, weil
  // eine Gutschrift in der Staffel einen Fehlbetrag in einem Monat anderer Behandlung ausgleicht. Beziffert.
  'vat.prepayment-open-vat': { level: 'hint', title: 'Vorauszahlungen: Umsatzsteuer offen, obwohl nichts offen ist', terms: ['prepayment', 'prepaymentInvoice'] },
  // #316 (S1-6a.2, Spezifikation 6.1, 6.3 Nr. 1, 6.6): eine Position ohne Angabe zur enthaltenen Steuer, verteilt auf einen
  // Mieter mit Umsatzsteuer. Ohne sie ist dessen Netto falsch; sie sperrt den Abschluss ohne „trotzdem“ (shared/notices.ts).
  'vat.input-unknown': { level: 'error', title: 'Enthaltene Umsatzsteuer nicht angegeben', terms: ['inputVat', 'municipalFees'] },
  // #316 (S1-6d, Durchsicht Geld S1): Umsatzsteuer je Nutzer laut Messdienst. Über der Steuer der Position sperrt sie, über dem
  // Anteil des Satzes am Einzelbetrag warnt sie (beziffert).
  'vat.amounts-vat-exceeds': { level: 'error', title: 'Umsatzsteuer je Mieter höher als die der Position', terms: ['inputVat'] },
  'vat.amounts-vat-rest': { level: 'error', title: 'Umsatzsteuer der Position nicht ganz verteilt', terms: ['inputVat'] },
  'vat.amounts-vat-high': { level: 'warning', title: 'Umsatzsteuer je Mieter höher als möglich', terms: ['inputVat'] },
  // #316 (Spezifikation 5.3, 6.6): Rückfälle der Auflösung, je beziffert mit der Steuer, die ohne Rückfall angefallen wäre.
  // `vat.status-missing` sperrt den Abschluss (6.3 Nr. 1), die übrigen nicht.
  'vat.status-missing': { level: 'warning', title: 'Status zur Umsatzsteuer fehlt', terms: ['vatOption'] },
  'vat.option-small-business': { level: 'warning', title: 'Option zur Umsatzsteuer beim Kleinunternehmer', terms: ['vatOption'] },
  'vat.option-on-home': { level: 'warning', title: 'Option zur Umsatzsteuer an einer Einheit, die kein Gewerbe ist', terms: ['vatOption'] },
  'vat.option-refused': { level: 'warning', title: 'Option zur Umsatzsteuer laut Antwort nicht zulässig', terms: ['vatConfirmation', 'optionEnd', 'invoiceCorrection'] },
  'vat.option-partial': { level: 'warning', title: 'Option nur für einen Teil der Räume', terms: ['vatOption', 'vatConfirmation'] },
  // #890, Durchsicht M1: Stellplatz mit Umsatzsteuer an einer Einheit, die nicht die Art Stellplatz hat.
  'vat.parking-not-parking': { level: 'warning', title: 'Stellplatz mit Umsatzsteuer an einer Einheit, die kein Stellplatz ist', terms: ['garageVat'] },
  // #316 (Spezifikation 6.6, 2.3): Auskünfte ohne Handlungsbedarf in Mietfuchs (INFORMATIONAL), die Zahl ist richtig.
  'vat.treatment-changed': { level: 'hint', title: 'Umsatzsteuer wechselt im Zeitraum', terms: ['vatOption'] },
  'vat.usage-left-option': { level: 'hint', title: 'Umsatzsteuer der Miete endet: Vorsteuer prüfen', terms: ['optionEnd'] },
  'external.value-missing': { level: 'warning', title: 'Miteigentumsanteil oder Wohnfläche fehlt', terms: ['mea', 'homeownersStatement'] },
  'external.amount-mismatch': { level: 'hint', title: 'Betrag passt nicht zum Anteil', terms: ['homeownersStatement', 'mea'] },
  'amounts.exceed': { level: 'error', title: 'Einzelbeträge über dem Rechnungsbetrag', terms: ['individualAmounts'] },
  'amounts.forfeited': { level: 'warning', title: 'Einzelbetrag ohne Mietverhältnis', terms: ['individualAmounts'] },
  'amounts.missing': { level: 'warning', title: 'Einzelbetrag fehlt', terms: ['individualAmounts'] },
  'amounts.self-hidden': { level: 'hint', title: 'Eigenanteil nicht ausgewiesen', terms: ['individualAmounts', 'ownShare'] },
  'amounts.self-forfeited': { level: 'warning', title: 'Eigenbetrag ohne selbstgenutzte Wohnung', terms: ['individualAmounts', 'ownShare'] },
  // #704: Eine Zeile aus Heizung und Wasser ist formell angreifbar (Rechtslage in shared/includesWater.ts). Kein
  // INFORMATIONAL: Getrennte Positionen stellen die Warnung ab.
  'amounts.combined-line': { level: 'warning', title: 'Sammelzeile aus Heizung und Wasser: formell angreifbar', terms: ['combinedLine', 'individualAmounts'] },
  // #704: Der Sammelbetrag des Messdienstes enthält Wasser, und daneben steht eine Position „Wasser/Abwasser“.
  'amounts.water-twice': { level: 'warning', title: 'Wasser möglicherweise doppelt umgelegt', terms: ['individualAmounts'] },
  'custom.forfeited': { level: 'warning', title: 'Vereinbarter Anteil entfällt', terms: ['agreedShares', 'billingUnit'] },
  'custom.none': { level: 'warning', title: 'Keine vereinbarten Anteile', terms: ['agreedShares'] },
  'custom.over-100': { level: 'error', title: 'Vereinbarte Anteile über 100 %', terms: ['agreedShares'] },
  'meter.no-consumption': { level: 'warning', title: 'Kein Verbrauch erfasst', terms: ['consumptionKey'] },
  'meter.unit-without-meter': { level: 'warning', title: 'Wohnung ohne Zähler', terms: ['mainMeter', 'consumptionKey'] },
  // Die Wohnung hat einen Zähler der Sparte, nur deckt keine Ablesung den Zeitraum: derselbe Rechenweg wie ohne Zähler,
  // aber eigener Text und das Ziel Zähler (Systemprüfung).
  'meter.unit-not-read': { level: 'warning', title: 'Zähler im Zeitraum nicht abgelesen', terms: ['meterReading', 'consumptionKey'] },
  'meter.sub-exceeds-main': { level: 'warning', title: 'Wohnungszähler über dem Hauptzähler', terms: ['mainMeter'] },
  'meter.former': { level: 'hint', title: 'Früherer Zähler ohne neue Ablesung', terms: ['meterReading', 'consumptionKey'] },
  'meter.replaced-assumed': { level: 'hint', title: 'Zähler gilt als ausgetauscht', terms: ['meterReading', 'consumptionKey'] },
  // #1496: Abstand zwischen beiden; ob der alte vergessen ist, weiß nur der Vermieter, und dann zahlt ein Mieter womöglich zu viel.
  'meter.replaced-late': { level: 'warning', title: 'Ausgetauscht oder vergessen?', terms: ['meterReading', 'consumptionKey'] },
  'meter.main-partial': { level: 'warning', title: 'Hauptzähler deckt nicht das ganze Jahr ab', terms: ['mainMeter', 'meterReading'] },
  'meter.main-gap': { level: 'hint', title: 'Wohnungszähler erfassen wenig vom Hauptzähler', terms: ['mainMeter'] },
  // #761: Ohne Angabe zum Verbrauch ohne eigenen Zähler geht die Differenz zum Hauptzähler im Verhältnis der Wohnungszähler
  // an die Wohnungen; vorher ohne Hinweis (unter der Schwelle von `meter.main-gap`).
  'meter.main-rest-shared': { level: 'hint', title: 'Differenz zum Hauptzähler auf die Wohnungen verteilt', terms: ['mainMeter', 'meterRest'] },
  'meter.unit-partial': { level: 'warning', title: 'Zähler deckt nicht die ganze Zeit ab', terms: ['mainMeter', 'meterReading'] },
  // Bezugszähler und verteilter Rest (#98): `error`, wo die Position nicht verteilt wird, weil sich der Rest nicht ohne
  // Schaden für eine der Seiten bilden oder zuordnen lässt; `warning` bei einer Messdifferenz über der Schwelle.
  'meter.rest-mixed': { level: 'error', title: 'Allgemeinverbrauch lässt sich nicht trennen', terms: ['meterRest', 'referenceMeter'] },
  'meter.rest-unavailable': { level: 'error', title: 'Allgemeinverbrauch lässt sich nicht bilden', terms: ['meterRest', 'referenceMeter'] },
  'meter.sub-incomplete': { level: 'error', title: 'Zwischenzähler deckt nicht den ganzen Zeitraum ab', terms: ['meterRest', 'meterReading'] },
  'meter.rest-high': { level: 'warning', title: 'Hoher Allgemeinverbrauch', terms: ['meterRest', 'referenceMeter'] },
  // Der Rest soll Eigenanteil sein, ist aber eine Messdifferenz (keine Einheit ohne Zähler): Er bleibt abziehbar beim
  // Vermieter. `warning`, weil sonst Privates in der Steuer fehlte bzw. Abziehbares privat stünde.
  'meter.rest-not-self': { level: 'warning', title: 'Allgemeinverbrauch ist kein Eigenanteil', terms: ['meterRest', 'ownShare'] },
  'direct.unit-gone': { level: 'warning', title: 'Zugeordnete Wohnung gibt es nicht mehr', terms: ['directAssignment'] },
  'labor35a.invalid': { level: 'warning', title: 'Lohnanteil nach § 35a ungültig', terms: ['labor35a'] },
  'heating.not-by-consumption': { level: 'warning', title: 'Heizkosten nicht nach Verbrauch verteilt', rule: 'heating-consumption', terms: ['heatingCostOrdinance', 'consumptionKey'] },
  'heating.consumption-share': { level: 'hint', title: `Verbrauchsanteil der Heizkosten außerhalb ${hkvConsumptionShare.describe(valueAt(hkvConsumptionShare, LAW_AS_OF))}`, rule: 'heating-consumption', terms: ['heatingCostOrdinance', 'consumptionKey'] },
  // Durchsicht des Zweigs: ganz nach Zählern, ohne Grundkosten. Ein eigener Code, weil er anders als der Mischfall das
  // Cockpit nicht färbt (`INFORMATIONAL`): Mit einer Bestimmung nach § 10 ist nichts zu tun, abstellen ließe er sich nicht.
  'heating.all-by-consumption': { level: 'hint', title: 'Heizkosten ganz nach Verbrauch verteilt', rule: 'heating-consumption', terms: ['heatingCostOrdinance', 'consumptionKey'] },
  'heating.may-agree-otherwise': { level: 'hint', title: 'Heizkosten nicht nach Verbrauch verteilt (Zweifamilienhaus)', rule: 'heating-consumption', terms: ['heatingCostOrdinance', 'consumptionKey'] },
  // #180, Entwurf 8.9: Die Objektart ist eine Beschreibung; die Ausnahme des § 2 hängt an den Wohnungen.
  'property.kind-mismatch': { level: 'hint', title: 'Art des Objekts passt nicht zu den Wohnungen', rule: 'heating-consumption', terms: ['heatingCostOrdinance', 'heatingSystem'] },
  'heating.flat-rate': { level: 'warning', title: 'Heizkosten pauschal vereinbart', rule: 'heating-flat-rate', terms: ['heatingCostOrdinance', 'inclusiveRent'] },
  'heating.remote-reading': { level: 'hint', title: 'Zähler der Heizung fernablesbar?', rule: 'heating-remote-reading', terms: ['heatingCostOrdinance'] },
  // Heizung PR 4 (#214): ein Gerät ist nicht fernablesbar, obwohl es das sein muss. Eine eigene Stufe
  // und damit ein eigener Code: `heating.remote-reading` bleibt der Hinweis, wenn es nur sein kann.
  'heating.remote-reading-missing': { level: 'warning', title: 'Geräte der Heizung nicht fernablesbar', rule: 'heating-remote-reading', terms: ['heatingCostOrdinance', 'heatCostAllocator'] },
  // Heizung PR 6 (#97, #209): CO₂ beim Messdienst (Entwurf 7.3, 10.1). Die Probe ist ein Fehler,
  // denn dann wird für die Heizperiode nichts gebucht; mit geschätztem S nur ein Hinweis (R6).
  'co2.sum-check': { level: 'error', title: 'CO₂-Angaben passen nicht zu den Positionen', rule: 'co2-split', terms: ['co2Deducted', 'co2Split'] },
  'co2.sum-check-approx': { level: 'hint', title: 'CO₂-Angaben mit geschätzter Summe', rule: 'co2-split', terms: ['co2Deducted', 'co2Split'] },
  // #704: Der Messdienst hat aufgeteilt, seine Abrechnung liegt bei; Mietfuchs prüft und bucht nichts.
  'co2.service-enclosed': { level: 'hint', title: 'CO₂-Aufteilung laut beiliegender Abrechnung des Messdienstes', rule: 'co2-split', terms: ['co2Split', 'individualAmounts'] },
  'co2.pool-foreign-item': { level: 'hint', title: 'Position ohne Einzelbeträge bei der Heizanlage', terms: ['individualAmounts', 'co2Split'] },
  'co2.share-capped': { level: 'hint', title: 'CO₂-Anteil des Vermieters passt nicht in die Position', rule: 'co2-split', terms: ['co2Deducted', 'co2Split'] },
  'co2.reliefs-invalid': { level: 'error', title: 'Beträge „vom Vermieter übernommen“ passen nicht', rule: 'co2-split', terms: ['co2Split'] },
  'co2.reliefs-missing': { level: 'warning', title: 'Betrag „vom Vermieter übernommen“ fehlt', rule: 'co2-split', terms: ['co2Split'] },
  'co2.probably-deducted': { level: 'warning', title: 'CO₂-Anteil vermutlich schon abgezogen', rule: 'co2-split', terms: ['co2Deducted', 'co2Split'] },
  // Ohne Angaben oder ohne Aufteilung (Entwurf 9.1, 10.1). `co2.missing` und `co2.fuel-unknown`
  // färben die Ampel; angekündigt im CHANGELOG.
  'co2.missing': { level: 'warning', title: 'CO₂-Kosten nicht aufgeteilt', rule: 'co2-split', terms: ['co2Split', 'heatingSystem'] },
  'co2.missing-first-year': { level: 'hint', title: 'CO₂-Kosten im ersten Zeitraum der Aufteilung', rule: 'co2-split', terms: ['co2Split', 'heatingSystem'] },
  'co2.fuel-unknown': { level: 'hint', title: 'Energieträger der Heizung unbekannt', rule: 'co2-split', terms: ['co2Split', 'heatingSystem'] },
  // Heizung PR 14, Durchsicht von #243, G-K3.
  'co2.exempt-deducted': { level: 'warning', title: 'CO₂-Abzug trotz Ausnahme nach § 11', rule: 'heating-exemption', terms: ['co2Deducted', 'heatingCostOrdinance'] },
  // Heizung PR 17 (#97, Entwurf 15.2 F6): kg oder CO₂-Kosten einer Rechnung passen nicht zum Gesetz.
  'co2.cost-implausible': { level: 'hint', title: 'CO₂-Angaben der Rechnung prüfen', terms: ['co2Split', 'ebev'] },
  'co2.service-unsplit': { level: 'warning', title: 'Messdienst hat die CO₂-Kosten nicht aufgeteilt', rule: 'co2-split', terms: ['co2Split'] },
  'co2.incomplete': { level: 'warning', title: 'Angaben für den CO₂-Ausweis fehlen', rule: 'co2-split', terms: ['co2Split', 'co2Stage'] },
  'co2.stage-mismatch': { level: 'hint', title: 'Einstufung laut Abrechnung weicht ab', rule: 'co2-split', terms: ['co2Stage', 'co2Area'] },
  // Heizung PR 7 (#97): Lieferungen (Entwurf 3.2, 3.3, 8.2, 10.1).
  'fuel.share-by-degree-days': { level: 'hint', title: 'Rechnung nach Gradtagen aufgeteilt', rule: 'heating-consumed-fuel', terms: ['degreeDays', 'accrualPrinciple'] },
  // #1023: Der Zähler wurde im Rechnungszeitraum auf zwei Tarife umgestellt; geteilt wird nach HT allein (fuel.ts)
  'fuel.share-by-high-tariff': { level: 'hint', title: 'Rechnung nach dem Stand HT aufgeteilt', rule: 'heating-consumed-fuel', terms: ['twoTariffs', 'accrualPrinciple'] },
  'fuel.fixed-unknown': { level: 'hint', title: 'Fester Preisbestandteil fehlt', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'degreeDays'] },
  'fuel.uncovered': { level: 'warning', title: 'Rechnung für einen Teil der Heizperiode fehlt', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'degreeDays'] },
  'fuel.manual-beyond-period': { level: 'warning', title: 'Heizrechnung reicht über die Heizperiode', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'heatingSystem'] },
  'fuel.closed-period-part': { level: 'hint', title: 'Teil einer abgeschlossenen Heizperiode beim Vermieter', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'settlementDeadline'] },
  'fuel.zero-invoice': { level: 'hint', title: 'Rechnung ergibt 0 €', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  // #251: Gutschrift ohne Rechnung; bestätigt (`creditNoteKind`), dass die Rechnung dazu nicht in Mietfuchs steht, nur ein Hinweis.
  'fuel.credit-only': { level: 'warning', title: 'Gutschrift ohne Rechnung', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  'fuel.credit-only-confirmed': { level: 'hint', title: 'Gutschrift ohne Rechnung', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  'fuel.estimate-undistributed': { level: 'warning', title: 'Schätzung wird nicht verteilt', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  'fuel.estimated': { level: 'hint', title: 'Brennstoffkosten geschätzt', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'degreeDays'] },
  'fuel.estimate-settled': { level: 'warning', title: 'Schätzung durch die Rechnung ersetzt', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'settlementDeadline'] },
  'fuel.estimate-overcharged': { level: 'warning', title: 'Schätzung war zu hoch', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'settlementDeadline'] },
  'fuel.loose-item': { level: 'hint', title: 'Heizposition ohne Lieferung neben einer Lücke', rule: 'heating-consumed-fuel', terms: ['accrualPrinciple', 'fuelDelivery'] },
  // #722: Die Lieferung steht auf der Seite Heizkosten, ihr Betrag als Position auf der Seite Kosten, die Verknüpfung fehlt.
  'fuel.delivery-unlinked': { level: 'warning', title: 'Lieferung ohne Kostenposition', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  'fuel.cancelled-after-close': { level: 'warning', title: 'Rechnung nach dem Abschluss storniert', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'settlementDeadline'] },
  // #251 (R-4): Der heutige Teil einer abgeschlossenen Heizperiode liegt unter dem eingefrorenen, bis unter 0 €.
  'fuel.reduced-after-close': { level: 'warning', title: 'Rechnung nach dem Abschluss gemindert', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'settlementDeadline'] },
  'fuel.owner-closed-unlinked': { level: 'hint', title: 'Rechnung nach dem Abschluss verknüpft', rule: 'heating-consumed-fuel', terms: ['fuelDelivery', 'accrualPrinciple'] },
  'co2.district-ets-exempt': { level: 'hint', title: 'CO₂-Kosten nicht aufzuteilen (Emissionshandel)', rule: 'co2-split', terms: ['districtEts', 'co2Split'] },
  // Heizung PR 7: eigene CO₂-Aufteilung (Entwurf 7.6, 9, 10.1).
  'co2.service-unsplit-healed': { level: 'hint', title: 'CO₂-Kosten nachträglich aufgeteilt', rule: 'co2-split', terms: ['co2Split'] },
  'co2.service-fuel-mismatch': { level: 'hint', title: 'Messdienst hat andere Brennstoffkosten angesetzt', rule: 'co2-split', terms: ['co2Split'] },
  'co2.share-approximated': { level: 'hint', title: 'CO₂-Abzug nach einer Näherung verteilt', rule: 'co2-split', terms: ['co2Split'] },
  'co2.fuel-unclear': { level: 'warning', title: 'Unklar, welche Position Brennstoff ist', rule: 'co2-split', terms: ['co2Split', 'allocationKey'] },
  'co2.exceeds-heating': { level: 'error', title: 'CO₂-Kosten höher als die Brennstoffkosten', rule: 'co2-split', terms: ['co2Split'] },
  'co2.pool-keys': { level: 'hint', title: 'Brennstoff nach verschiedenen Schlüsseln verteilt', rule: 'co2-split', terms: ['co2Split', 'allocationKey'] },
  'co2.restriction': { level: 'hint', title: 'CO₂-Anteil wegen Beschränkungen gekürzt', rule: 'co2-restriction', terms: ['co2Split', 'co2Stage'] },
  'co2.non-residential': { level: 'hint', title: 'CO₂-Kosten im Nichtwohngebäude', rule: 'co2-non-residential', terms: ['co2Split', 'co2Stage'] },
  'co2.short-period-agreed': { level: 'hint', title: 'Stufentabelle für einen kurzen Zeitraum gekürzt', rule: 'co2-split', terms: ['co2Stage'] },
  // Heizung PR 9 (#97, Entwurf 9.3 F9): Eine Position, deren Verteilbasis in zwei Anlagen reicht,
  // gehört zu keinem Topf. Verteilt wird sie weiter; ein Fehler, weil ihre CO₂-Kosten sich keiner
  // Einstufung zuordnen lassen.
  // Heizung PR 9: Kesseltausch in der Heizperiode; eingestuft wird über beide Anlagen.
  'co2.plant-replaced': { level: 'hint', title: 'Heizanlage im Zeitraum getauscht', rule: 'co2-split', terms: ['boilerSwap', 'co2Stage'] },
  // Heizung PR 9 (Recht I3 der Durchsicht von #238): mehrere Anlagen im selben Gebäude, gemeinsam eingestuft.
  // Heizung PR 9 (Recht I4 der Durchsicht von #238): Grundlage der Umlage bei einer Etagenheizung ungeklärt.
  'heating.per-unit-basis': { level: 'hint', title: 'Etagenheizung: Grundlage der Umlage prüfen', terms: ['perUnitHeating'] },
  'co2.building-joint': { level: 'hint', title: 'Anlagen im selben Gebäude gemeinsam eingestuft', rule: 'co2-split', terms: ['co2Stage', 'co2Area'] },
  // Heizung PR 9 (Durchsicht von #238, I2): Eine Anlage desselben Gebäudes heizt mit, ihr Ausstoß fehlt.
  'co2.classification-incomplete': { level: 'warning', title: 'Einstufung ohne eine Anlage des Gebäudes', rule: 'co2-split', terms: ['co2Stage', 'heatingSystem'] },
  // #1627: Zimmer mit 0 m² in der Einstufung.
  'co2.room-area-missing': { level: 'warning', title: 'CO₂-Einstufung mit fehlender Zimmerfläche', rule: 'co2-split', terms: ['co2Stage', 'co2Area', 'roomOfFlat'] },
  'co2.item-spans-plants': { level: 'error', title: 'Heizposition über mehrere Heizanlagen', rule: 'co2-split', terms: ['co2Split', 'heatingSystem'] },
  // #211, Entwurf 7.7: Warmwasser nach einer Formel ohne bestätigten unzumutbaren Aufwand.
  // Heizung PR 8 (#97, #99): Brennstoffvorrat (Entwurf 8.2, 10.1). `fuel.stock-missing` ist hier eine
  // Warnung (Messdienst ohne Aufteilung, 3 %); den Fehler bei der eigenen Heizkostenabrechnung bringt
  // PR 10 mit eigenem Code, denn eine Stufe hängt am Code (#112).
  'fuel.stock-missing': { level: 'warning', title: 'Vorrat fehlt für die CO₂-Aufteilung', rule: 'co2-split', terms: ['fuelStock', 'co2Split'] },
  'fuel.stock-invalid': { level: 'error', title: 'Bestandsrechnung geht nicht auf', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  'fuel.before-2023': { level: 'hint', title: 'Altbestand mit Rechnung vor 2023', rule: 'co2-split', terms: ['fuelStock', 'co2Split'] },
  'fuel.stock-date-differs': { level: 'hint', title: 'Tank nicht am Ende der Heizperiode gepeilt', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  'fuel.manual-by-delivery': { level: 'warning', title: 'Heizkosten nach Lieferung statt nach Verbrauch', rule: 'heating-consumed-fuel', terms: ['fuelStock', 'co2Stage'] },
  // #1557: Der Vorrat ist eingetragen, aber an einer Rechnung der Anlage fehlt die Angabe, ob sie Brennstoff ist. Ein Fehler, weil ein
  // Kennzeichen ihn löst und die Abrechnung bis dahin nach Lieferung statt nach Verbrauch verteilt.
  'fuel.stock-unmarked': { level: 'error', title: 'Rechnung neben dem Vorrat ohne Angabe', rule: 'heating-consumed-fuel', terms: ['fuelStock', 'fuelDelivery'] },
  // Durchsicht von #237: Bestand, den keine Abrechnung übernimmt (I2), schon umgelegter Anfangsbestand
  // (C1), Brennstoffposition ohne Lieferung neben dem Vorrat (I2a).
  // Kesseltausch (Heizung PR 9): Der Restbestand einer stillgelegten Anlage bleibt beim Vermieter.
  'fuel.stock-remaining': { level: 'hint', title: 'Restbestand nach Stilllegung der Heizanlage', rule: 'heating-consumed-fuel', terms: ['boilerSwap', 'fuelStock'] },
  'fuel.stock-not-taken-over': { level: 'warning', title: 'Endbestand wird nicht übernommen', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  'fuel.opening-settled': { level: 'hint', title: 'Anfangsbestand schon umgelegt', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  // Nachprüfung von #237 (N2): „nicht umgelegt“, obwohl die Vorperiode Heizkosten nach Lieferung verteilt hat.
  // Nachprüfung von 7ce5958, Befund 1: Vorbelegung nur nach Heizpositionen ohne Kennzeichen „Brennstoff“.
  'fuel.opening-settled-assumed': { level: 'warning', title: 'Anfangsbestand als umgelegt angenommen', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  // Nachprüfung von 819398e: Heizkosten ohne Kennzeichen unter dem Wert des Anfangsbestands, ohne Antwort.
  'fuel.opening-check-loose': { level: 'hint', title: 'Heizkosten ohne Kennzeichen im Vorjahr', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  'fuel.opening-not-settled': { level: 'warning', title: 'Anfangsbestand womöglich doppelt', rule: 'heating-consumed-fuel', terms: ['fuelStock'] },
  'fuel.stock-unlinked': { level: 'warning', title: 'Brennstoffposition ohne Lieferung', rule: 'heating-consumed-fuel', terms: ['fuelStock', 'fuelDelivery'] },
  // Heizung PR 10 (#99): eigene Heizkostenabrechnung (Entwurf 8, 10.1; Abweichungen 4 bis 6). Ein
  // Fehler heißt hier: Die Anlage wird nicht verteilt, ihre Positionen stehen beim Vermieter.
  'heating.self-incomplete': { level: 'error', title: 'Heizkostenabrechnung unvollständig', rule: 'heating-own-settlement', terms: ['heatingSystem', 'heatMeter'] },
  // #690: Anteil nach Verbrauch fehlt oder liegt außerhalb der Grenzen (§ 7 Abs. 1, § 8 Abs. 1, § 10 HeizkostenV); ein
  // eigener Code, damit „Was fehlt noch“ ihn der Zeile „Anteil nach Verbrauch“ zuordnet, ohne den Wortlaut zu lesen.
  'heating.share-invalid': { level: 'error', title: 'Anteil nach Verbrauch ungültig', rule: 'heating-own-settlement', terms: ['consumptionCosts', 'heatingSystem'] },
  'heating.dhw-share-invalid': { level: 'error', title: 'Warmwasseranteil nicht bestimmbar', rule: 'heating-dhw-split', terms: ['hotWaterShare'] },
  'heating.heat-pump-dhw-basis': { level: 'error', title: 'Wärmepumpe ohne Gesamtwärmezähler', rule: 'heating-dhw-split', terms: ['hotWaterShare', 'heatMeter'] },
  'heating.target-invalid': { level: 'error', title: 'Ziel der Heizposition passt nicht', rule: 'heating-own-settlement', terms: ['heatingSystem', 'hotWaterShare'] },
  'fuel.stock-missing-self': { level: 'error', title: 'Vorrat fehlt bei der eigenen Heizkostenabrechnung', rule: 'heating-consumed-fuel', terms: ['fuelStock', 'heatingSystem'] },
  // Ablesungen und Nutzerwechsel (Entwurf 3.5, 15.2 F2, F3); eine Stufe je Code (Abweichungen 2, 3).
  'heating.interim-reading-off': { level: 'hint', title: 'Zwischenablesung neben dem Wechsel', rule: 'heating-tenant-change', terms: ['interimReading', 'degreeDays'] },
  'heating.interim-reading-far': { level: 'warning', title: 'Zwischenablesung weit neben dem Wechsel', rule: 'heating-tenant-change', terms: ['interimReading', 'degreeDays'] },
  'heating.no-interim-reading': { level: 'hint', title: 'Zwischenablesung nicht möglich', rule: 'heating-tenant-change', terms: ['interimReading', 'degreeDays'] },
  'heating.no-interim-reading-missed': { level: 'warning', title: 'Zwischenablesung nicht durchgeführt', rule: 'heating-tenant-change', terms: ['interimReading'] },
  'heating.reading-dates-differ': { level: 'hint', title: 'Ablesung neben dem Stichtag', rule: 'heating-reading-date', terms: ['heatMeter', 'degreeDays'] },
  'heating.reading-dates-far': { level: 'warning', title: 'Ablesung weit neben dem Stichtag', rule: 'heating-reading-date', terms: ['heatMeter', 'degreeDays'] },
  'heating.no-consumption': { level: 'warning', title: 'Kein Verbrauch erfasst', rule: 'heating-consumption', terms: ['consumptionCosts', 'heatMeter'] },
  // #690: Eine Wohnung ohne Gerät, die übrigen mit; der Topf geht nur nach Fläche, statt die Anlage zu sperren.
  'heating.unit-without-device': { level: 'warning', title: 'Wohnung ohne Gerät', rule: 'heating-consumption', terms: ['consumptionCosts', 'heatMeter'] },
  // #690 (Nachtrag zu #749): Keine versorgte Wohnung hat einen Anschluss an das Warmwasser; die Heizung wird verteilt.
  'heating.water-unconnected': { level: 'warning', title: 'Warmwasser ohne angeschlossene Wohnung', rule: 'heating-own-settlement', terms: ['hotWaterShare', 'noConnection'] },
  // Durchsicht von #239: „Weiß ich nicht“ beim Wärmeschutz und weniger als der Pflichtanteil (C1), die
  // Angaben nach § 6a Abs. 3 bis PR 14 (I1).
  'heating.share-forced-unsure': { level: 'warning', title: 'Pflichtanteil nach Verbrauch ungeklärt', rule: 'heating-own-settlement', terms: ['forcedConsumptionShare', 'consumptionCosts'] },
  // Heizung PR 14 (#99, Entwurf 8.8, 8.9, 10.1); ersetzt `heating.self-6a-missing` aus der Durchsicht von #239.
  'heating.info-incomplete': { level: 'warning', title: 'Angaben zur Heizkostenabrechnung unvollständig', rule: 'heating-info', terms: ['billingInfo'] },
  'heating.info-open': { level: 'hint', title: 'Angaben zur Heizkostenabrechnung prüfen', rule: 'heating-info', terms: ['billingInfo'] },
  'heating.monthly-info': { level: 'warning', title: 'Monatliche Verbrauchsinformation', rule: 'heating-info', terms: ['billingInfo', 'monthlyConsumptionInfo'] },
  'heating.exemption': { level: 'hint', title: 'Ausnahme von der Heizkostenverordnung', rule: 'heating-exemption', terms: ['heatingCostOrdinance'] },
  'heating.key-change': { level: 'hint', title: 'Anteil nach Verbrauch geändert', rule: 'heating-key-change', terms: ['consumptionCosts', 'keyChange'] },
  'heating.change-split-time': { level: 'hint', title: 'Mieterwechsel zeitanteilig statt nach Gradtagen', rule: 'heating-tenant-change', terms: ['interimReading', 'degreeDays'] },
  // #314: Auskunft (INFORMATIONAL), die Gegenrichtung zu `heating.change-split-time`.
  'heating.change-split-degree-days': { level: 'hint', title: 'Leerstand oder Wechsel nach Gradtagen geteilt', rule: 'heating-tenant-change', terms: ['degreeDays', 'vacancy'] },
  'heating.change-fee': { level: 'hint', title: 'Kosten der Zwischenablesung', rule: 'heating-tenant-change', terms: ['interimReading'] },
  'meter.change-fee': { level: 'hint', title: 'Kosten der Zwischenablesung', terms: ['changeFee', 'meterReading'] },
  'heating.heat-pump-capture': { level: 'hint', title: 'Wärmepumpe: Heizkostenverordnung gilt noch nicht', rule: 'heating-own-settlement', terms: ['heatingSystem', 'heatMeter'] },
  // Warmwasseranteil auf der Schätzung beim Abschluss (Abweichung 11).
  'heating.dhw-share-estimated': { level: 'hint', title: 'Warmwasseranteil aus geschätzter Energie', rule: 'heating-own-settlement', terms: ['hotWaterShare'] },
  'heating.dhw-not-metered': { level: 'warning', title: 'Warmwasser ohne Wärmezähler abgerechnet', rule: 'heating-dhw-split', terms: ['hotWaterShare', 'heatingCostOrdinance'] },
  // Heizung PR 11 (Entwurf 8.3, 10.1; Abweichung 9 des Plans).
  'heating.heating-value-from-table': { level: 'hint', title: 'Heizwert aus der Tabelle der Heizkostenverordnung', rule: 'heating-dhw-split', terms: ['hotWaterShare'] },
  // Plausibilität ohne Rechtsfolge (Entwurf 15.2 F6), deshalb ohne Regel.
  'heating.dhw-share-implausible': { level: 'hint', title: 'Warmwasseranteil ungewöhnlich', terms: ['hotWaterShare'] },
  'heating.heat-pump-majority-open': { level: 'warning', title: 'Wärmepumpe: Ausnahme der Heizkostenverordnung ungeklärt', rule: 'heating-own-settlement', terms: ['heatingSystem', 'heatingCostOrdinance'] },
  'heating.heat-pump-old-exemption': { level: 'hint', title: 'Wärmepumpe: Heizkostenverordnung galt in diesem Zeitraum nicht', rule: 'heating-own-settlement', terms: ['heatingSystem', 'heatingCostOrdinance'] },
  // Heizung PR 12 (Entwurf 8.1, 10.1)
  // Ein Hinweis (Durchsicht von #241, Minor 6): Gerechnet wird mit den Ständen an den Grenzen; fehlt einer,
  // sperrt `heating.self-incomplete`.
  'heating.device-cutoff': { level: 'hint', title: 'Stichtag eines Heizkostenverteilers mitten in der Heizperiode', rule: 'heating-own-settlement', terms: ['heatCostAllocator'] },
  'heating.mixed-capture': { level: 'error', title: 'Verschiedene Geräte in einer Heizanlage', rule: 'heating-own-settlement', terms: ['heatCostAllocator'] },
  'heating.pipe-heat': { level: 'hint', title: 'Rohrwärme', rule: 'heating-own-settlement', terms: ['pipeHeat', 'heatCostAllocator'] },
  'heating.pre-capture': { level: 'hint', title: 'Vorerfassung nach Nutzergruppen möglich', rule: 'heating-own-settlement', terms: ['preCapture'] },
  'heating.hca-factor-missing': { level: 'error', title: 'Skala oder Bewertungsfaktor fehlt', rule: 'heating-own-settlement', terms: ['heatCostAllocator'] },
  // Heizung PR 13 (#99, Entwurf 8.7, 10.1): Schätzung nach § 9a.
  'heating.estimate-unconfirmed': { level: 'warning', title: 'Schätzung nicht bestätigt', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  'heating.estimated': { level: 'hint', title: 'Verbrauch geschätzt', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  'heating.estimate-over-25': { level: 'hint', title: 'Geschätzte Fläche über der Grenze: nur nach Fläche', rule: 'heating-estimate', terms: ['heatingEstimate', 'baseCosts'] },
  // Prüfbericht vom 05.10.2026, A9 (Abweichung 11 des Plans).
  // Durchsicht von #242, R-I7: bestätigt, also vom Vermieter als unbrauchbar markiert; eine Auskunft, kein Fehler.
  'heating.estimate-complete': { level: 'hint', title: 'Schätzung ersetzt vollständige Ablesung', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  // Durchsicht von #242: G-I1, G-M1, G-M2, G-M7.
  'heating.estimate-stale': { level: 'error', title: 'Schätzung passt nicht zur Erfassung', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  // Durchsicht Runde 2, N-I1: dieselbe Lage neben vollständiger Ablesung; es gilt die Ablesung.
  'heating.estimate-stale-unused': { level: 'warning', title: 'Veraltete Schätzung nicht verwendet', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  'heating.estimate-no-device': { level: 'warning', title: 'Schätzung ohne Gerät', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  'heating.estimate-below-measured': { level: 'hint', title: 'Schätzung unter dem abgelesenen Verbrauch', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  // #1174: nach einer vorigen Heizperiode geschätzt, die nicht vergleichbar ist; vor #1173 schlug Mietfuchs den Wert noch vor.
  // Gerechnet wird unverändert.
  'heating.estimate-period-differs': { level: 'hint', title: 'Schätzung nach einer anders liegenden Heizperiode', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  'heating.estimate-same-day': { level: 'warning', title: 'Schätzung neben zwei Ständen am selben Tag', rule: 'heating-estimate', terms: ['heatingEstimate'] },
  // Heizung PR 15 (#212): Betriebsstrom, der auch im Allgemeinstrom steckt, ohne Abzug in gleicher Höhe.
  // Durchsicht von #252, G-K3: ein Abzug, der anders verteilt ist als seine Stromrechnung.
  'heating.operating-power-key': { level: 'warning', title: 'Abzug anders verteilt als die Stromrechnung', terms: ['operatingPower', 'allocationKey'] },
  // Durchsicht von #252, G-W1: mehr Abzug als Stromrechnung.
  'heating.operating-power-exceeds': { level: 'warning', title: 'Mehr Abzug als Stromrechnung', terms: ['operatingPower'] },
  // Durchsicht von #252, N1: Den Hinweis `heating.operating-power-tax-year` (Betriebsstrom und Abzug in verschiedenen
  // Steuerjahren) gibt es seit #268 nicht mehr: Die Steuerübersicht gleicht je Steuerjahr aus, es verschiebt sich nichts.
  'heating.operating-power-double': { level: 'warning', title: 'Betriebsstrom und Abzug beim Allgemeinstrom passen nicht zusammen', terms: ['operatingPower', 'heatingCostOrdinance'] },
  // Folge-PR zu #252: Betriebsstrom fehlt (#224; färbt die Ampel nicht, Entscheidung F6) und Strom zur
  // Wärmeerzeugung einer Wärmepumpe oder eines Elektrokessels womöglich im Allgemeinstrom (#253).
  'heating.operating-power-missing': { level: 'hint', title: 'Betriebsstrom der Heizung fehlt', terms: ['operatingPower', 'heatingCostOrdinance'] },
  // Heizung PR 16 (#213): Umstellung auf Wärmelieferung im laufenden Mietverhältnis. Ein Hinweis, denn Mietfuchs
  // kann die Voraussetzungen des § 556c BGB nicht prüfen und nichts beziffern. Der Titel nennt § 556c nicht, denn
  // der Text sagt auch, wann er nicht gilt (Prüfung R-S3).
  'heating.contracting': { level: 'hint', title: 'Umstellung auf Wärmelieferung', terms: ['heatDelivery', 'heatingCostOrdinance'] },
  // Integrationsdurchsicht 0.13.0: Bis 0.12 legte ein Kesseltausch die Liste der Wohnungen fest; eine später angelegte
  // Wohnung hing an keiner Anlage, und ihre Heizkosten trugen die übrigen Mieter. Ob eine Liste vom Vermieter oder vom
  // Tausch stammt, lässt sich nicht unterscheiden, deshalb kein Datenschritt, sondern dieser Hinweis.
  'heating.unit-unserved': { level: 'warning', title: 'Wohnung an keiner Heizanlage', terms: ['heatingSystem'] },
  // #1315: Eine Heizposition ohne Anlage neben mehreren Anlagen: Die Wohnungen der anderen Anlagen zahlen mit. Welche gemeint
  // ist, weiß nur der Vermieter; die Verteilung bleibt.
  'heating.item-without-plant': { level: 'warning', title: 'Heizposition ohne Heizanlage', terms: ['heatingSystem', 'allocationKey'] },
  'heating.generation-power-missing': { level: 'hint', title: 'Strom zur Wärmeerzeugung womöglich im Allgemeinstrom', terms: ['operatingPower', 'heatingCostOrdinance'] },
  // #266: mit Angabe an der Anlage. Fehlt der Abzug trotz Angabe, ist das der Fall aus BGH V ZR 166/15 und VIII ZR 27/07
  // und färbt die Ampel; fehlt nur die Rechnung des eigenen Stromvertrags, trägt der Vermieter eigenes Geld (INFORMATIONAL).
  'heating.operating-power-deduction-missing': { level: 'hint', title: 'Abzug des Betriebsstroms fehlt', terms: ['operatingPower', 'heatingCostOrdinance'] },
  // #724: Rechnung des Schornsteinfegers unter „Schornsteinfeger“ neben einer zentralen Heizanlage, die nach der
  // Heizkostenverordnung abgerechnet wird. Nur eine Frage: Ob die Rechnung die Heizung betrifft, weiß der Vermieter.
  'heating.chimney-sweep-central': { level: 'hint', title: 'Schornsteinfeger bei zentraler Heizung', terms: ['heatingCostOrdinance', 'heatingSystem'] },
  // Heizung PR 19, Durchsicht S-2: zentrale Heizung mit Brennstoff beim Mieter, ohne Heizanlage.
  'heating.self-supply-operating-power': { level: 'hint', title: 'Betriebsstrom der Heizung des Mieters im Allgemeinstrom?', terms: ['operatingPower', 'co2Refund'] },
  'heating.operating-power-bill-missing': { level: 'hint', title: 'Rechnung des Heizungsstromzählers fehlt', terms: ['operatingPower'] },
  // #270: Abzug ohne Verweis, nach Angabe des Vermieters dem Messdienst nicht gemeldet; er trägt ihn selbst (INFORMATIONAL).
  'heating.operating-power-not-reported': { level: 'hint', title: 'Betriebsstrom dem Messdienst nicht gemeldet', terms: ['operatingPower'] },
  // Heizung PR 17 (Entwurf 4.5, 10.1): ein Rechtswert, den der Vermieter eingetragen hat.
  'law.value-overridden': { level: 'hint', title: 'Selbst eingetragener Rechtswert', terms: ['legalBasis'] },
  'model.prepayment-unsettled': { level: 'warning', title: 'Vorauszahlung ohne Abrechnung', terms: ['prepayment', 'flatRate'] },
  'prepayment.arrears': { level: 'warning', title: 'Rückstand im Mietkonto', terms: ['prepayment', 'paymentOrder'] },
  // #1119: Ein anderes Programm führt die Mieten, und aus ihm ist ein Rückstand übernommen.
  'prepayment.elsewhere-arrears': { level: 'warning', title: 'Übernommener Mietrückstand', terms: ['prepayment', 'rentElsewhere'] },
  // #1161: Auskunft, nichts zu beheben (INFORMATIONAL).
  'prepayment.transfer': { level: 'hint', title: 'Objekt im Zeitraum verkauft oder übertragen', terms: ['prepayment', 'archiving'] },
  'prepayment.override-below-paid': { level: 'warning', title: 'Angepasste Vorauszahlung unter dem Gezahlten', terms: ['prepayment', 'paymentOrder'] },
  // #311: ein Hinweis, denn nichts ist falsch erfasst; die Monatsregel ist eine Auslegung und der
  // Vermieter prüft sie am tatsächlich Gezahlten (INFORMATIONAL, färbt die Ampel nicht).
  'prepayment.partial-month': { level: 'hint', title: 'Vorauszahlung im angebrochenen Monat', terms: ['prepayment', 'partialMonth'] },
  // #258 (Entwurf Entscheidungen 5 und 6): eine Auskunft, kein Fehler. Der Mietvertrag legt eine Position nicht um,
  // ihr Anteil bleibt beim Vermieter; bei „Sonstige Betriebskosten“ fehlt die Antwort, ob der Vertrag sie benennt.
  'allocation.not-agreed': { level: 'hint', title: 'Im Mietvertrag nicht vereinbart', terms: ['notAgreedCosts', 'allocable'] },
  'allocation.other-unanswered': { level: 'hint', title: 'Sonstige Betriebskosten im Mietvertrag benannt?', terms: ['namedOtherCosts', 'notAgreedCosts'] },
  // #316, S1-9: dieselben Fälle bei Gewerbe, Stellplatz oder Lager mit gewählter Art. § 556 BGB und die BetrKV gelten dort
  // nicht; maßgeblich ist, was der Vertrag bestimmt (BGH XII ZR 120/18). Gleiche Stufe, `not-agreed-commercial` färbt nicht.
  'allocation.not-agreed-commercial': { level: 'hint', title: 'Nicht vereinbart (Gewerbe, Stellplatz oder Lager)', rule: 'commercial-allocation', terms: ['commercialAllocation', 'notAgreedCosts'] },
  'allocation.other-unanswered-commercial': { level: 'hint', title: 'Sonstige Betriebskosten vom Mietvertrag erfasst? (Gewerbe, Stellplatz oder Lager)', rule: 'commercial-allocation', terms: ['commercialAllocation', 'notAgreedCosts'] },
  // #830: Auskünfte, keine Fehler. Der Mieter erledigt eine Arbeit selbst und trägt ihre Kosten nicht; eine verrechnete
  // Vergütung ist als Kosten für den Hauswart zu erfassen.
  'caretaker.exempt': { level: 'hint', title: 'Hauswarttätigkeit des Mieters', terms: ['caretakerTenant', 'notAgreedCosts'] },
  'caretaker.fee': { level: 'hint', title: 'Vergütung für Hauswarttätigkeiten', terms: ['caretakerTenant'] },
  // #141: ein Hinweis und kein Fehler, denn eine vereinbarte Änderung ist zulässig.
  'key.changed-from-previous-year': { level: 'hint', title: 'Umlageschlüssel anders als im Vorjahr', terms: ['keyChange', 'allocationKey'] },
  // Dieselbe Rechnung zweimal erfasst? (Zusammenspiel #141 und #170, shared/duplicates.ts) Ein
  // Hinweis, denn zwei Rechnungen derselben Kostenart gibt es; zu prüfen ist es trotzdem, deshalb
  // zählt er in der Ampel des Cockpits mit.
  'cost.possible-duplicate': { level: 'hint', title: 'Dieselbe Rechnung zweimal erfasst?', terms: ['allocable'] },
  // #714: Die Stufe hängt am Code, deshalb zwei: Miete genannt (Warnung) oder unklar (Hinweis).
  'cost.smoke-detector-rent': { level: 'warning', title: 'Miete von Rauchwarnmeldern umgelegt', terms: ['smokeDetectors'] },
  'cost.smoke-detector-unclear': { level: 'hint', title: 'Rauchwarnmelder: Miete enthalten?', terms: ['smokeDetectors'] },
  // Schlüssel nach Anzahl der Geräte (#801, Entwurf 7.3). Ohne Vereinbarung gilt die Fläche (§ 556a Abs. 1 Satz 1 BGB):
  // verteilt wird trotzdem wie gewählt, mit dem Betrag, den ein Mieter kürzen könnte (E6).
  'devices.key-unconfirmed': { level: 'warning', title: 'Verteilung nach Geräten nicht vereinbart', terms: ['deviceKey', 'allocationKey'] },
  'devices.none': { level: 'error', title: 'Keine Geräte für den Schlüssel eingetragen', terms: ['deviceKey', 'equipment'] },
  'devices.common': { level: 'hint', title: 'Geräte im Gemeinschaftsbereich zählen nicht', terms: ['deviceKey'] },
  'devices.date-imprecise': { level: 'hint', title: 'Einbau oder Ausbau ohne Tag', terms: ['deviceKey', 'equipment'] },
  // Ein Abschnitt gleicher Basis ohne Geräte, während andere welche haben: sein Teil geht an den Vermieter (`noDevices`).
  'devices.gap': { level: 'warning', title: 'Zeitraum ohne Geräte', terms: ['deviceKey', 'equipment'] },
  // #1421: Personenschlüssel, Tage, an denen keine Einheit der Position Personen trägt; ihr Teil bleibt beim Vermieter.
  'persons.gap': { level: 'warning', title: 'Zeit ohne Personen in der Abrechnung', terms: ['personDays', 'vacancy'] },
  // Abrechnungszeitraum (#208, Entwurf 3.4, 3.6, 10.1)
  'period.short': { level: 'hint', title: 'Rumpfzeitraum', terms: ['shortPeriod', 'billingPeriod'] },
  'period.item-outside': { level: 'warning', title: 'Leistungszeitraum außerhalb des Abrechnungszeitraums', terms: ['accrualPrinciple', 'billingPeriod'] },
  'period.heating-mismatch': { level: 'warning', title: 'Heizkosten aus einem anderen Zeitraum', terms: ['accrualPrinciple', 'heatingCostOrdinance'] },
  'period.short-heating-whole': { level: 'warning', title: 'Heizrechnung ganz im Rumpfzeitraum', terms: ['shortPeriod', 'accrualPrinciple'] },
  'period.split-by-days-meter': { level: 'hint', title: 'Verbrauch nach Tagen aufgeteilt', terms: ['accrualPrinciple', 'meterReading'] },
  'prepayment.no-suggestion': { level: 'hint', title: 'Kein Vorschlag für die Vorauszahlung', terms: ['prepayment', 'degreeDays'] },
  'prepayment.without-heating': { level: 'hint', title: 'Vorschlag ohne Heizkosten', terms: ['prepayment'] },
  'prepayment.heating-part-assumed': { level: 'hint', title: 'Heizposition ohne Angabe im Rumpf', terms: ['prepayment', 'shortPeriod', 'degreeDays'] },
  'prepayment.annual-assumed': { level: 'hint', title: 'Rechnung ohne Leistungszeitraum im Rumpf', terms: ['prepayment', 'shortPeriod', 'accrualPrinciple'] },
  'period.heating-differs': { level: 'hint', title: 'Eigene Heizperiode', terms: ['heatingPeriod', 'billingPeriod'] },
  'period.heating-only-statement': { level: 'warning', title: 'Abrechnung nur mit Heizkosten', terms: ['heatingPeriod', 'settlementDeadline'] },
  'period.no-heating-period': { level: 'warning', title: 'Keine Heizperiode in diesem Zeitraum', terms: ['heatingPeriod'] },
  'prepayment.heating-share-missing': { level: 'hint', title: 'Heizvorauszahlung nicht aufgeteilt', terms: ['heatingPeriod', 'prepayment'] },
  'prepayment.heating-share-unchanged': { level: 'hint', title: 'Heizvorauszahlung unverändert', terms: ['prepayment'] },
  'prepayment.heating-override-pending': { level: 'warning', title: 'Heizkorrektur vorläufig', terms: ['heatingPeriod', 'prepayment'] },
  // Heizung PR 18 (#215): §§ 5a, 5b, 5d CO2KostAufG (Entwurf 10.1; `co2.half-split-missing` nach Abweichung 9 des Plans).
  'co2.half-split': { level: 'hint', title: 'Hälftige Teilung nach § 5a', rule: 'co2-half-split', terms: ['co2HalfSplit', 'co2Split'] },
  'co2.half-split-two-family': { level: 'hint', title: 'Zweifamilienhaus: Teilung nach § 5d Abs. 3', rule: 'co2-half-split', terms: ['co2HalfSplit'] },
  'co2.half-split-exceeds': { level: 'error', title: 'Netzentgelte und Biobrennstoff höher als die Brennstoffkosten', rule: 'co2-half-split', terms: ['co2HalfSplit'] },
  'co2.half-split-approximated': { level: 'hint', title: 'Abzug nach § 5a nach einer Näherung verteilt', rule: 'co2-half-split', terms: ['co2HalfSplit'] },
  'co2.half-split-missing': { level: 'warning', title: 'Angaben für die Teilung nach § 5a fehlen', rule: 'co2-half-split', terms: ['co2HalfSplit'] },
  // Heizung PR 19 (#97): Mieter, die selbst heizen (Prüfung M3).
  'co2.self-supply-items': { level: 'hint', title: 'Heizkosten bei einem Mieter, der selbst heizt', rule: 'co2-self-supply', terms: ['co2Refund', 'co2Split'] },
  // Durchsicht von #720 (M1): eine Brennstoff- oder Energierechnung bei Mietern, die selbst heizen. Färbt das Cockpit.
  'heating.fuel-for-self-supply': { level: 'warning', title: 'Brennstoffrechnung bei Mietern, die selbst heizen', terms: ['co2Refund'] },
  'co2.self-supply-mixed': { level: 'error', title: 'Mieter heizt selbst und hängt an Ihrer Heizanlage', rule: 'co2-self-supply', terms: ['co2Refund', 'heatingSystem'] },
  'co2.refund-late': { level: 'hint', title: 'CO₂-Erstattung nach Ablauf der Frist verlangt', rule: 'co2-self-supply', terms: ['co2Refund'] },
  'co2.refund-not-next': { level: 'hint', title: 'CO₂-Erstattung nicht in der nächsten Abrechnung', rule: 'co2-self-supply', terms: ['co2Refund'] },
  'co2.refund-due': { level: 'warning', title: 'CO₂-Erstattung fällig', rule: 'co2-self-supply', terms: ['co2Refund'] },
  'co2.refund-differs': { level: 'hint', title: 'CO₂-Erstattung weicht von der Nachrechnung ab', rule: 'co2-self-supply', terms: ['co2Refund'] },
  'co2.refund-not-self': { level: 'error', title: 'CO₂-Erstattung bei einem Mieter, der nicht selbst heizt', rule: 'co2-self-supply', terms: ['co2Refund'] },
} satisfies Record<string, NoticeKind>
export type NoticeCode = keyof typeof noticeKinds
// Für Fragen mit einem Code von außen (Routen, eingefrorene Stände): Der Code muss nicht (mehr) in der Tabelle stehen.
export const NOTICE_KINDS: Readonly<Record<string, NoticeKind | undefined>> = noticeKinds
// Die Stufe eines Codes der Tabelle.
export const noticeLevel = (code: NoticeCode): NoticeLevel => noticeKinds[code].level

// #1014: Der Text trägt Marken an den Satzanfängen, ab denen „zu tun“ (`TODO`) oder die Begründung (`REASON`) beginnt;
// `FINDING` kehrt zum Befund zurück (shared/noticeParts.ts). `text` ist der Text ohne Marken, wortgleich wie vor #1014;
// `finding`, `todo` und `reason` sind dieselben Sätze, aufgeteilt. Unter `node --test` wirft ein Hinweis, dessen
// Gliederung nicht stimmt (`noticePartsProblems`), damit jeder Test des Servers jeden seiner Hinweise prüft; im Betrieb nie.
// Ein Text mit Marken wird nie mit `notice.text` verglichen, ohne die Marken abzuziehen (`stripMarks`).
export function makeNotice(code: NoticeCode, marked: string, subject: NoticeSubject | undefined): Notice {
  const kind: NoticeKind = noticeKinds[code]
  const { text, finding, todo, reason } = checkedParts(code, marked)
  return {
    code, level: kind.level, title: kind.title, text, finding, ...(todo ? { todo } : {}), ...(reason ? { reason } : {}),
    ...(subject ? { subject } : {}), ...(kind.rule ? { rule: kind.rule } : {}), terms: kind.terms,
  }
}
