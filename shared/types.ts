// Das Datenmodell von Mietfuchs, gemeinsam für Server und Client (#48). Was hier steht, hat
// keinen Laufzeitanteil: nur Typen. Oberflächentexte und Helfer stehen in client/src/types.ts.
// Einzige Ausnahme ist der Verweis auf die Begriffe des Lexikons (glossary.ts, #113), und auch
// der nur als Typ.

import type { BankTablePreview } from './bankTable.ts'
import type { TermId } from './glossary.ts'
import type { Allocation } from './allocation.ts'
import type { IncomeLineAmounts } from './taxIncomeLines.ts'

// Beteiligung einer Wohnung an der Kostenverteilung:
//   'vermietet'  → participates: true - Anteil trägt der Mieter
//   'eigen'      → selfUsed: true - zählt in die Verteilbasis, Anteil trägt der Vermieter
//   'ausgenommen'→ beides false - gehört nicht zur Abrechnungseinheit, bleibt außen vor
export type UnitUsage = 'vermietet' | 'eigen' | 'ausgenommen'

// Ein Nutzungswechsel (#259): ab `from` ('JJJJ-MM-TT') gilt `usage`. Die erste Stufe der Staffel ist
// die Angabe an der Einheit (`participates`/`selfUsed`), sie gilt vor dem ersten Wechsel. Gelesen wird
// nur über shared/unitUsage.ts.
export type UsageChange = { from: string; usage: UnitUsage }

// Die Art eines Objekts (#92): Mehrfamilienhaus, vermietete Eigentumswohnung, Einfamilienhaus,
// Zweifamilienhaus (#180, Heizung PR 4; nur Beschreibung, die Ausnahme des § 2 HeizkostenV hängt an
// den Wohnungen), Sonstiges (etwa ein Garagenhof).
export type PropertyKind = 'mfh' | 'etw' | 'efh' | 'zfh' | 'sonstiges'

// Fälligkeit der Miete am Mietverhältnis (#334); die Rechnung steht in shared/rentDue.ts.
export type RentDueRule = 'startWorkday' | 'dayOfMonth' | 'inArrears'
// Die 16 Länder mit ihren üblichen Kürzeln (Namen und Feiertage in shared/holidays.ts).
export type FederalState = 'BW' | 'BY' | 'BE' | 'BB' | 'HB' | 'HH' | 'HE' | 'MV' | 'NI' | 'NW' | 'RP' | 'SL' | 'SN' | 'ST' | 'SH' | 'TH'

// Ein Objekt ist zugleich die Abrechnungseinheit. Wohnungen, Zähler, Kostenpositionen und
// abgeschlossene Abrechnungen gehören zu genau einem; Mietverhältnisse, Zahlungen und
// Ablesungen erben es.
export type Property = {
  id: string
  name: string
  kind: PropertyKind
  address: string
  // Schlüssel des Hauses (#1198), etwa Generalschlüssel oder Heizungsraum; fehlt ohne Eintrag.
  lockKeys?: LockKey[]
  // Abweichend von den Einstellungen, etwa beim Haus der Eltern. `null` heißt „die Vorgabe aus
  // den Einstellungen gilt“, eine leere Zeichenkette „bewusst keine“.
  landlordName: string | null
  iban: string | null
  paymentDeadlineDays: number | null
  // Anschrift und Kontakt des Vermieters für Rücksendeangabe und Fußzeile des Briefs (#415, Teil 2), am
  // Objekt abweichend wie Vermieter und IBAN: `null` oder fehlend heißt „die Vorgabe gilt“, leer „keine“.
  landlordAddress?: string | null
  landlordContact?: string | null
  // Das Anschreiben mitdrucken (#415, Teil 2); `null` oder fehlend heißt „wie in den Einstellungen“.
  printLetter?: boolean | null
  // Positionen gleicher Kostenart in der Aufstellung des Mieters zusammenfassen (#946); `null`, fehlend oder `false`
  // heißt nein (bisheriges Verhalten). Liest die Abrechnung über den Schnappschuss, das Ergebnis friert mit ein.
  combineSameCategory?: boolean | null
  // Ab diesem Monat ('JJJJ-MM') zieht der Vermieter die Mieten in einem anderen Programm ein (#1119): Mietkonto, Rückstand
  // und Zahlungserinnerung enden mit dem Monat davor. Setzt der Server (rentElsewhere.ts); fehlt es, wie bisher.
  rentElsewhereFrom?: string
  // Kabel- oder Antennenanlage vor dem 01.12.2021 errichtet (#121, § 2 Satz 2 BetrKV)? `null` heißt
  // unbekannt. Bei einer späteren Anlage war das TV-Signal nie umlagefähig.
  cableBuiltBeforeDec2021?: boolean | null
  // Liegt das Gebäude in einem Gebiet, das eine Verordnung nach § 556d Abs. 2 Satz 1, § 558 Abs. 3 Satz 3 oder
  // § 577a Abs. 2 Satz 2 BGB als angespannten Wohnungsmarkt bestimmt? Für § 5d CO2KostAufG (Heizung PR 18).
  // `null`: unbekannt. Die Verordnungen sind befristet (Abweichung 4 des Plans): bei `true` ihre Geltung,
  // `null` heißt ohne bekannten Beginn bzw. ohne bekanntes Ende.
  tightMarket?: boolean | null
  tightMarketFrom?: string | null
  tightMarketTo?: string | null
  // Das Bundesland, in dem das Objekt liegt, für Fristen nach Werktagen und die gesetzlichen Feiertage am Ort
  // (shared/holidays.ts, shared/deadlines.ts). `null` oder fehlend heißt unbekannt; dann gelten nur die
  // Feiertage, die in allen Ländern gelten.
  state?: FederalState | null
  // Kopf der Anlage V (#96, Entwurf 2026-10-30-steuer-objekt-ruecklage-design.md, B2), alle freiwillig; `null` oder
  // fehlend heißt „nicht eingetragen“. Z. 6: das Aktenzeichen laut Grundsteuermessbescheid, gespeichert wie eingegeben
  // (höchstens 40 Zeichen), angezeigt ohne Sonderzeichen. Z. 7 (ab dem Vordruck 2025): Notar-/Kaufvertrag vom,
  // Eigentumsübergang am, Bauantrag/Bauanzeige/Baubeginnsanzeige vom, fertiggestellt am, je 'JJJJ-MM-TT'. Gelesen wird nur
  // der Eigentumsübergang (fehlt er, großzügig der Kaufvertrag) für den Hinweis zu anschaffungsnahen Herstellungskosten.
  groundTaxFileNumber?: string | null
  purchaseContractOn?: string | null
  ownershipTransferOn?: string | null
  buildingApplicationOn?: string | null
  completedOn?: string | null
  // Der Rhythmus der Abrechnungszeiträume (#208). Der Server liefert ihn immer mit; fehlt er, gilt
  // das Kalenderjahr (`rulesOf` in shared/period.ts). Ändern lässt er sich in dieser Version nicht.
  periodRules?: PeriodRules
  // Vorzeitiges Ende der Verteilungen nach § 82b Abs. 2 EStDV (#262): das Jahr, in dem der noch nicht abgezogene Rest
  // aller verteilten Positionen des Objekts abgezogen wird (Verkauf, Schenkung, Erbfall, Ende der Vermietung). `null`
  // oder fehlend heißt nicht eingetragen; dann gilt beim Verkauf das Jahr des Übergangs (`spreadEndYears` in
  // shared/archive.ts, #1521), sonst kein Ende. Die Abrechnung liest es nie.
  spreadRestYear?: number | null
  // Gilt in der Gemeinde eine Verordnung nach § 558 Abs. 3 Satz 2, 3 BGB (Kappungsgrenze 15 %, #191)? `true` ja, `false`
  // nein (20 %), `null` oder fehlend unbekannt; die Rechnung nimmt dann sicher 15 % (Entwurf R12). Getrennt von
  // `tightMarket`, denn das ist eine andere Verordnung. Mietkonto, Abrechnung und Steuer lesen es nie.
  rentCapReduced?: boolean | null
  // Für den Hinweis zu anschaffungsnahen Herstellungskosten (#261, #801 PR 7, Entwurf 8.3, 10.7), beide freiwillig;
  // `null` oder fehlend heißt nicht eingetragen, dann bleibt der Hinweis der Steuerübersicht wie bisher ohne Summe.
  // Die Anschaffungskosten des **Gebäudes** ohne Grund und Boden und ohne Umsatzsteuer, in Cent; dazu der Anteil der
  // Grenze in Prozent, ab dem gewarnt wird (fehlend: `ACQUISITION_WARN_PERCENT_DEFAULT`, 80). Abrechnung, Mietkonto und
  // die Zahlen der Steuer lesen beides nie.
  buildingAcquisitionCostCents?: number | null
  acquisitionWarnPercent?: number | null
  // Kauf (#1148), alle freiwillig, in Cent; `null` oder fehlend heißt nicht eingetragen. `purchasePriceCents`: das ganze Objekt
  // mit Grund und Boden, ohne Nebenkosten (also nicht `buildingAcquisitionCostCents`); `rentedPurchasePriceCents`: der Teil
  // davon, der auf die vermieteten Räume entfällt, nur bei Eigennutzung. Gelesen nur vom Bericht „Rendite und Geldfluss“
  // (server/src/propertyReturn.ts), nie von Abrechnung, Mietkonto oder Steuer.
  purchasePriceCents?: number | null
  purchaseCostsCents?: number | null
  rentedPurchasePriceCents?: number | null
  // Archiviert (#802, Entwurf 2026-12-05 Abschnitt 15): Übergang von Nutzen und Lasten am (`archivedOn`, nicht der
  // Wechsel des Vermieters, der kommt erst mit dem Grundbuch), Grund und beim Verkauf freiwillig der Tag des
  // Kaufvertrags. `null` oder fehlend heißt nicht archiviert. Wirkt auf Auswahllisten und Erinnerungen nach dem
  // Übergang und begrenzt den gezählten Zeitraum der Auswertung „Leerstand und Mietausfall“ (#1108, `countWindow` in
  // server/src/vacancy.ts: gezählt bis vor dem Übergang). Bei „verkauft“ und „übertragen“ endet damit das Mietkonto
  // (#1161, `rentTransferMonth` in shared/archive.ts); Abrechnung und Steuer lesen es nie selbst.
  archivedOn?: string | null
  archiveReason?: ArchiveReason | null
  saleContractOn?: string | null
  // Umsatzsteuer (#316, Stufe 1): Steuernummer und USt-IdNr. am Objekt (`null` oder fehlend: die der Einstellungen),
  // eigener Status (`ownVatEntity`: dann gilt `vatStatus` des Objekts statt dem der Einstellungen, E6) und das
  // Kurzzeichen für die Rechnungsnummer.
  taxNumber?: string | null
  vatId?: string | null
  ownVatEntity?: boolean
  vatStatus?: LandlordVatStep[]
  code?: string
}
export type ArchiveReason = 'verkauft' | 'uebertragen' | 'selbstgenutzt' | 'sonstiges'

export type Unit = {
  id: string
  propertyId: string
  name: string
  areaM2: number
  participates: boolean
  // Selbstgenutzt: kein Mietverhältnis, aber Teil der Verteilbasis - der Anteil fällt dem
  // Vermieter zu (Eigenanteil). Kosten für das ganze Haus dürfen nur anteilig auf die
  // Mieter umgelegt werden; siehe UnitUsage.
  selfUsed?: boolean
  selfPersons?: number // Personen im eigenen Haushalt - nur für den Personenschlüssel
  // Miteigentumsanteile (#94), für den Schlüssel „laut Gemeinschaftsabrechnung“ bei einer
  // vermieteten Eigentumswohnung.
  mea?: number
  // Zählertypen, für die die Einheit keinen Anschluss hat (#117), etwa eine Garage ohne Wasser.
  // Sie gilt dann beim Verbrauchsschlüssel nicht als Wohnung ohne Zähler.
  noConnection?: MeterType[]
  // Nutzungswechsel nach Datum (#259); ohne Einträge gilt die Angabe oben für immer.
  usageChanges?: UsageChange[]
  // Art der Einheit (#316, #697; shared/unitKind.ts): fehlend oder `null` heißt nicht gewählt, dann gilt die Vermutung
  // von #135 wie bisher. Keine Voreinstellung, auch nicht bei neuen Einheiten. `kindChanges` ist die Staffel „ab Tag“
  // (Umbau); die Art oben gilt bis zum ersten Eintrag. Ein Zimmer (#573) hat die Art seiner Wohnung.
  kind?: UnitKind | null
  kindChanges?: UnitKindChange[]
  // Erweiterte Stammdaten (optional, ohne Einfluss auf die Berechnung)
  rooms?: number // Zimmerzahl
  // Die Wohnung, in der diese Einheit als Zimmer liegt (#573); fehlend oder null: keine. Eine Einheit, auf die
  // andere verweisen, heißt Wohnung mit Zimmern. Eine Ebene, im selben Objekt.
  parentUnitId?: string | null
  floor?: string // Etage, z. B. „EG“, „1. OG“
  // Anschrift des Eingangs (#964), etwa „Lindenweg 12a“, wenn das Objekt mehrere Hausnummern hat. Fehlend oder leer: die
  // Anschrift des Objekts (das bisherige Verhalten). Gelesen nur über `unitAddress` (shared/landlord.ts): Briefanschrift
  // nach der abweichenden Anschrift am Mietverhältnis, Mietsache im Kopf der Schreiben, Eingänge der Müllmeldung.
  address?: string
  notes?: string // freie Notiz zur Wohnung
  // Merkmale (#1156, shared/unitFeatures.ts): freie Begriffe zum Suchen und Filtern, nach Namen; fehlend heißt keine.
  features?: string[]
  // Ortsübliche Warmmiete für die Steuer (§ 21 Abs. 2 EStG, #257), als Staffel „ab Monat gilt Wert“. An der Wohnung
  // und nicht am Mietverhältnis: Sie hängt an Art, Lage und Ausstattung der Wohnung und an der Zeit, nicht am Mieter,
  // und gilt über einen Mieterwechsel hinweg weiter. Die vereinbarte Miete steht dagegen am Mietverhältnis. Ohne
  // Eintrag prüft Mietfuchs nichts, und keine Zahl ändert sich.
  localRents?: LocalRentEntry[]
  // Leerstandsmiete (#1199): die Kaltmiete, mit der der Bericht „Leerstand und Mietausfall“ freie Tage schätzt, als Staffel
  // „ab Monat gilt Wert“. Sie geht der zuletzt vereinbarten Miete vor; davor und ohne Eintrag gilt diese. Nur dieser
  // Bericht (und der Objektvergleich daraus) liest sie, nie Mietkonto, Abrechnung oder Steuer.
  vacancyRents?: VacancyRentEntry[]
  // Schlüssel der Einheit (#1198): Art und Anzahl, in der eingegebenen Reihenfolge; nur eine Merkhilfe.
  lockKeys?: LockKey[]
}

// Schlüssel einer Art (#1198), an der Einheit und am Objekt; Regeln in shared/lockKeys.ts
export type LockKey = {
  kind: string // „Haustür“, frei benannt
  count: number // ganze Zahl über 0
}

export type VacancyRentEntry = {
  from: string // 'YYYY-MM': ab diesem Monat gilt der Wert
  monthlyCents: number // Kaltmiete im Monat, über 0
}

// Ein Wert der ortsüblichen Warmmiete (#257): Kaltmiete laut Mietspiegel zuzüglich der nach der BetrKV umlagefähigen
// Kosten, auch der, die der Mieter unmittelbar an Dritte zahlt (BFH, Urteil vom 22.02.2021, IX R 7/20, Rz. 12 bis 14
// und 21). Monatlich in Cent, mit Quelle und Datum der Quelle, denn das Finanzamt fragt danach.
export type LocalRentEntry = {
  from: string // 'YYYY-MM': ab diesem Monat gilt der Wert
  monthlyCents: number
  source: string // etwa „Mietspiegel Musterstadt 2025, Spanne 7,10 bis 8,40 €/m²“
  sourceDate: string // 'YYYY-MM-DD': Stand der Quelle
}

export type PrepaymentEntry = {
  from: string // 'YYYY-MM' - ab diesem Monat gilt der Betrag
  monthlyCents: number
}

// Kaltmiete-Staffel - gleiche „ab Monat gilt Betrag“-Mechanik wie die Vorauszahlung.
// Bruttomiete = Kaltmiete + NK-Vorauszahlung des jeweiligen Monats.
export type RentEntry = {
  from: string // 'YYYY-MM'
  monthlyCents: number
  // Art der Stufe (#191): wie die Kaltmiete zu diesem Betrag kam. Nur die Rechnung einer Mieterhöhung liest sie (Wartefrist,
  // Sperrfrist, Kappungsgrenze); Mietkonto, Abrechnung und Steuer nie. Fehlt sie, gilt `agreement`: Die Stufe zählt für die
  // Fristen und erhöht die Kappungsgrenze nicht, für jede unbekannte alte Stufe die sichere Seite.
  reason?: RentChangeReason
  // Der Indexwert dieser Stufe bei einer Indexmiete (#191): bei der ersten Stufe der Ausgangsindex laut Vertrag, bei jeder
  // Anpassung der neue. Nur bei `Tenancy.rentKind === 'index'`.
  index?: RentIndexValue
}

// Woher eine Stufe der Kaltmiete kommt (#191, Entwurf Datenmodell 1): Vertragsbeginn oder Vereinbarung nach § 557 Abs. 1
// BGB (`agreement`), Stufe einer Staffelmiete (§ 557a), Anpassung einer Indexmiete (§ 557b), Zustimmung zur Vergleichsmiete
// (§ 558) oder Erhöhung nach §§ 559 bis 559e, auch einvernehmlich, soweit § 559 sie getragen hätte (`modernization`).
// § 560 betrifft nur Betriebskosten und berührt die Kaltmiete nicht.
export type RentChangeReason = 'agreement' | 'staggered' | 'index' | 'comparison' | 'modernization'

// Ein Wert des Verbraucherpreisindex (#191): Monat 'JJJJ-MM', Wert mit höchstens einer Nachkommastelle, Basisjahr der Reihe
// (2020 heißt 2020 = 100). Gespeichert in Zehnteln, damit kein Rundungsfehler einer Gleitkommazahl entsteht.
export type RentIndexValue = { month: string; value: number; base: number }

// Wie die Miete laut Vertrag steigen kann (#191): `free` nach Vertrag, Erhöhung über § 558 BGB; Staffelmiete (§ 557a);
// Indexmiete (§ 557b).
export type RentKind = 'free' | 'staggered' | 'index'

export type PersonEntry = {
  from: string // 'YYYY-MM-DD' - ab diesem Tag gilt die Personenzahl
  persons: number
}

// Wie die Nebenkosten eines Mietverhältnisses geregelt sind (#93): Vorauszahlung mit Abrechnung,
// Betriebskostenpauschale (§ 556 Abs. 2 BGB) oder Inklusivmiete.
export type CostModel = 'settlement' | 'flatRate' | 'inclusive'

// Wie ein Stellplatz am Mietverhältnis vermietet ist (#829): mit der Wohnung, in der Miete enthalten, oder als eigener
// Posten mit eigenem Betrag.
export type ParkingMode = 'included' | 'separate'

// Für Heizung und Warmwasser zusätzlich `selfSupply` (Heizung PR 19, #97): Der Mieter versorgt sich selbst mit
// Wärme, er bezieht den Brennstoff oder die Wärme über einen eigenen Vertrag (Etagenheizung oder zentrale
// Heizung mit Brennstoffvertrag beim Mieter; § 5 Abs. 3, § 6 Abs. 2 CO2KostAufG). Was der Vermieter dafür
// selbst trägt, etwa Wartung und Betriebsstrom, wird abgerechnet wie bei `settlement` (`allocationModel` in
// shared/heatingModel.ts); gegen die CO₂-Kosten des Mieters steht die Erstattung nach § 6 Abs. 2.
export type HeatingModel = CostModel | 'selfSupply'
// Welche Heizung der Mieter selbst betreibt (Durchsicht S-2): eine Heizung in der Wohnung (`perUnit`, etwa eine
// Gastherme; ihr Strom läuft in der Regel über den Zähler der Wohnung) oder eine zentrale Heizung im Haus, deren
// Brennstoff er bezieht (`central`; ihr Betriebsstrom kann über den Zähler des Hauses laufen). Nur bei `selfSupply`.
export type SelfSupplyKind = 'perUnit' | 'central'

export type Tenancy = {
  id: string
  unitId: string
  // Getrennt für kalte Kosten und für Heizung und Warmwasser (#93); fehlend heißt `settlement`.
  costModel?: CostModel
  heatingModel?: HeatingModel
  selfSupplyKind?: SelfSupplyKind
  // Die Pauschale je Monat (#93), eine eigene Staffel und nicht die der Vorauszahlung: Das
  // Mietkonto führt sie im Soll, die Abrechnung rechnet sie nie an. Stünde sie in der Staffel
  // der Vorauszahlung, würde sie bei einem gemischten Modell gegen die abgerechneten Kosten
  // gutgeschrieben.
  flatRates?: PrepaymentEntry[]
  // Umlagefähige Kosten, die der Mieter unmittelbar an Dritte zahlt (eigener Gas- oder Wärmevertrag, Müll direkt an die
  // Gemeinde), je Monat als Staffel (#257). Nur für die Quote der verbilligten Vermietung (§ 21 Abs. 2 EStG): Sie gehören
  // zum Entgelt (BFH, Urteil vom 22.02.2021, IX R 7/20, Rz. 21; OFD Frankfurt am Main, Rundverfügung vom 17.06.2025,
  // Tz. 3), nie in die Werbungskosten, das Mietkonto oder die Abrechnung. Am Mietverhältnis, weil der Mieter sie zahlt.
  directCharges?: PrepaymentEntry[]
  // Stellplatz am Mietverhältnis (#829): Garage, Carport oder Außenstellplatz, den derselbe Mieter mit der Wohnung mietet.
  // `included`: mit der Wohnung vermietet, die Kaltmiete schließt ihn ein (keine eigene Zahl). `separate`: eigener Posten
  // mit eigener Staffel `parkingRents`, im Soll des Mietkontos, in der Steuer bei der Miete ohne Umlagen. Fehlt die
  // Angabe, gibt es keinen Stellplatz am Mietverhältnis (das bisherige Verhalten); eine Garage mit eigenem Vertrag bleibt
  // eine eigene Einheit mit eigenem Mietverhältnis. Die Abrechnung der Nebenkosten liest keines der drei Felder: Umlagen
  // auf den Stellplatz gibt es nur über eine Einheit, an der die Kostenposition sie vereinbart.
  // Für die Umsatzsteuer (#316) ist die Angabe die Grundlage: Der Stellplatz wird von demselben Mieter wie die Wohnung
  // gemietet; ob er im selben Haus oder unmittelbar daneben liegt, fragt erst die Umsatzsteuer.
  parking?: ParkingMode
  parkingLabel?: string // etwa „Garage 3“ oder „Stellplatz hinter dem Haus“
  parkingRents?: PrepaymentEntry[] // nur bei `separate`
  // Der Stellplatz als angelegte Einheit desselben Objekts (#1313), nur mit `parking`. Sagt allein, dass sie in dieser Zeit belegt
  // ist (shared/parking.ts); Abrechnung, Mietkonto und Steuer lesen es nie.
  parkingUnitId?: string
  tenantName: string
  // Mieternummer (#902): eine Kennung, die der Vermieter selbst nach seinem Muster vergibt, etwa für den Abgleich mit
  // Buchhaltung und eigenen Tabellen. Freier Text ohne Format und ohne Zähler; fehlend heißt keine. Keine Rechnung liest
  // sie. Dieselbe Nummer an zwei Mietverhältnissen ist erlaubt, das Formular sagt es nur an (`TenantNumberEntry`).
  tenantNumber?: string
  // Zahlungsweg (#945): `lastschrift`, wenn der Mieter dem Vermieter ein SEPA-Lastschriftmandat erteilt hat; fehlend heißt
  // Überweisung (wie bisher). Das Anschreiben der Abrechnung kündigt dann den Einzug einer Nachzahlung an.
  paymentMethod?: PaymentMethod
  persons: number // Personenzahl der letzten Stufe von personHistory (`personsOf` im Server), ohne Staffel die angegebene
  personHistory: PersonEntry[]
  start: string
  end: string | null
  // Tag, an dem der Vermieter die Wohnung zurückerhalten hat (#1071): Beginn der Verjährung von Ersatzansprüchen wegen
  // Veränderung oder Verschlechterung (§ 548 Abs. 1 Satz 2 BGB), auch vor dem Mietende. Fehlt er, gilt das Mietende.
  // Keine Rechnung außer der Verjährung liest ihn.
  returnedOn?: string
  prepayments: PrepaymentEntry[]
  prepaymentOverrides: Record<string, number> // Zeitraum ('JJJJ-MM', #208) → tatsächlich gezahlter Betrag
  // Die Heizvorauszahlung, getrennt von den übrigen (Heizung PR 5, Entwurf 3.1, 5.3): Bei getrennter
  // Heizkostenabrechnung steht hier ab dem Umstellen der Heizanteil, in `prepayments` der Rest; je
  // Monat bleibt die Summe gleich. Fehlt die Staffel, ist die ganze Vorauszahlung in `prepayments`.
  heatingPrepayments?: PrepaymentEntry[]
  // Was an Heizvorauszahlungen einer Heizperiode tatsächlich gezahlt wurde, endgültig oder vorläufig
  // für einige Monate (D2). Je Anlage und Heizperiode höchstens eine.
  heatingPrepaymentOverrides?: HeatingPrepaymentOverride[]
  baseRents: RentEntry[] // Kaltmiete-Staffel (leer = nicht erfasst)
  // Erweiterte Stammdaten (optional, ohne Einfluss auf die Berechnung) - Kontakt, Kaution, Vertrag
  email?: string
  phone?: string
  correspondenceAddress?: string // abweichende Anschrift für Schriftverkehr (z. B. nach Auszug)
  // Die Anrede im Anschreiben (#415, Teil 2), etwa „Sehr geehrte Frau Becker“; ohne Angabe „Guten Tag {Name},“.
  letterSalutation?: string
  iban?: string // Mieter-IBAN (für Lastschrift/Guthaben-Rückzahlung)
  contractDate?: string // 'YYYY-MM-DD' - Datum des Mietvertrags
  // Tag, an dem dem Mieter die Umstände nach § 5d CO2KostAufG in Textform mitgeteilt wurden (Heizung PR 18,
  // Abweichung 3 des Plans). Je Mieter, denn die Information ist „dem Mieter“ geschuldet (§ 5d Abs. 4 Satz 1, 3).
  halfSplitNoticeOn?: string
  // An Angehörige zu Wohnzwecken vermietet (#96, Anlage V Zeile 10, Kennzahl 62). Fehlt es, heißt das „nein“, also das
  // bisherige Verhalten; gespeichert wird nur `true`. Die Abrechnung liest es nicht.
  relative?: boolean
  // Fälligkeit der Miete laut Mietvertrag (#334, Entwurf E1). Fehlt sie, gilt das Gesetz: zu Beginn, spätestens am dritten
  // Werktag (§ 556b Abs. 1 BGB), für ein am 01.09.2001 bestehendes Mietverhältnis nach Ablauf des Monats (Art. 229 § 3
  // Abs. 1 Nr. 7 EGBGB). `rentDueDay` (1 bis 31) nur bei `dayOfMonth`. `firstRentAtStart`: die erste Miete ist schon bei
  // Mietbeginn fällig; gespeichert wird nur `true`. Gelesen vom Mietkonto (Rückstand) und der Zehn-Tage-Regel der Steuer.
  rentDue?: RentDueRule
  rentDueDay?: number
  firstRentAtStart?: boolean
  depositCents?: number // vereinbarte Kaution
  depositStatus?: DepositStatus // Stand der Kaution
  // Form der Sicherheit (#228). Eine Auskunft: Sie steuert nur einen Satz im Seitenfenster der Kaution. Fehlt sie, ist
  // nichts angegeben.
  depositForm?: DepositForm
  // Einbehalt beim Auszug (#228, Teil 2): Betrag und Grund, den der Vermieter von der Kaution vorerst zurückhält, etwa
  // bis zur nächsten Nebenkostenabrechnung. Keine Buchung, denn es fließt kein Geld; die Aufstellung zum Auszug zieht ihn
  // vom Stand ab. Betrag nur mit Grund.
  depositHoldCents?: number
  depositHoldNote?: string
  // Art der Miete (#191, Entwurf Datenmodell 3). Fehlend oder `null` heißt nicht beantwortet: Eine Rechnung der
  // Mieterhöhung ist dann gesperrt und fragt danach (Entwurf R14). Mietkonto, Abrechnung und Steuer lesen es nie.
  rentKind?: RentKind | null
  // Schließt der Vertrag Mieterhöhungen aus (§ 557 Abs. 3 BGB)? Fehlend oder `null` heißt nicht beantwortet (gesperrt wie oben).
  rentIncreaseExcluded?: boolean | null
  // Hauswarttätigkeiten des Mieters (#830). `caretakerTasks`: welche Arbeiten der Mieter ab wann (und bis wann) selbst
  // erledigt. Er trägt Positionen dieser Kostenart nur nicht, wenn die Position als vom Mieter erledigt markiert ist
  // (`CostItem.doneByCaretaker`), und nur für die Tage der Tätigkeit; sein Anteil bleibt beim Vermieter, nie bei den
  // übrigen Mietern (calc.ts, wie `notAgreedTenancyIds`). Fehlend oder leer heißt keine.
  caretakerTasks?: CaretakerTaskSpan[]
  // Die Vergütung dafür je Monat als Staffel, **mit der Miete verrechnet**: Das Mietkonto führt sie als Tilgung, die
  // Steuer als zugeflossene Miete (server/src/caretaker.ts). Umgelegt wird sie nur als Kostenposition „Hauswart“, die der
  // Vermieter erfasst (§ 2 Nr. 14 BetrKV); daran erinnert der Hinweis `caretaker.fee`. Fehlend heißt keine Vergütung.
  caretakerFees?: PrepaymentEntry[]
  // Kleinreparaturklausel (#982): die Grenzen, wie sie im Vertrag stehen. Fehlend heißt keine Klausel, und nichts ändert
  // sich. Gerechnet in shared/smallRepair.ts.
  smallRepair?: SmallRepairClause
  // Umsatzsteuer (#316, Stufe 1): die Steuerstaffel ab Monat, die jährliche Bestätigung der Nutzung (Frage 3) und ob
  // über die Vorauszahlungen Rechnungen bestehen (Frage 10); fehlend heißt keine Angabe und rechnet wie bisher. Ein
  // Mieterwechsel übernimmt nichts davon (Spezifikation, Stelle 58). `code`: Kurzzeichen für die Rechnungsnummer
  // (shared/invoiceNumber.ts), entsteht mit der ersten Rechnung.
  vat?: TenancyVatStep[]
  vatConfirmations?: VatConfirmation[]
  prepaymentInvoiced?: PrepaymentInvoicedStep[]
  code?: string
  notes?: string // freie Notiz zum Mietverhältnis
}

// Zahlungsweg des Mieters (#945): Überweisung (Voreinstellung) oder SEPA-Lastschrift.
export type PaymentMethod = 'ueberweisung' | 'lastschrift'

// Eine vergebene Mieternummer (#902), über alle Objekte (`GET /api/tenant-numbers`): Das Formular des Mietverhältnisses
// sagt damit an, wenn dieselbe Nummer schon an einem anderen steht.
export type TenantNumberEntry = {
  tenancyId: string
  tenantNumber: string
  tenantName: string
  propertyId: string
  propertyName: string
  unitName: string
}

// Ein benutztes Merkmal (#1156) mit der Zahl seiner Einheiten über alle Objekte (`GET /api/unit-features`): Vorschläge im
// Formular der Wohnung und die Liste in „Merkmale verwalten“.
export type UnitFeatureCount = { name: string; units: number }

// Was ein Mieter als Hauswarttätigkeit übernehmen kann (#830): die Kostenart der Arbeit (§ 2 Nr. 8, 9, 10 BetrKV),
// gespeichert als ihr Name. Die Liste steht in shared/caretaker.ts.
export type CaretakerTask = 'Gebäudereinigung' | 'Straßenreinigung' | 'Gartenpflege'
// Eine Tätigkeit mit Zeitraum (#830, Durchsicht M3): ab dem Monat `from` ('JJJJ-MM'), bis einschließlich `until`; fehlt
// `until`, gilt sie offen. Mehrere Einträge derselben Tätigkeit überschneiden sich nicht (Prüfung beim Speichern).
export type CaretakerTaskSpan = { task: CaretakerTask; from: string; until?: string }

// Ein Mieterhöhungsverlangen nach § 558 BGB oder eine Erklärung nach § 557b BGB (#191, Entwurf Datenmodell 5), Tabelle
// `rent_increases`, geschrieben ab PR 3 (server/src/rentIncreaseSave.ts).
export type RentIncreaseKind = 'comparison' | 'index'
export type RentIncreaseStatus = 'draft' | 'sent' | 'agreed' | 'partial' | 'refused' | 'withdrawn'
// Begründungsmittel nach § 558a Abs. 2 BGB: Mietspiegel, Gutachten eines Sachverständigen, drei Vergleichswohnungen,
// Auskunft aus einer Mietdatenbank.
export type RentJustification = 'survey' | 'expert' | 'comparables' | 'database'
// Ein Mietspiegel, wie das Schreiben ihn nennt (Entwurf R7, Gegenprüfung M6, S5): Name, Stand ('JJJJ-MM'), Feld bzw.
// Einordnung der Wohnung, Spanne je m² (empfohlen), wo er allgemein zugänglich ist (leer: Er liegt dem Schreiben bei).
export type RentSurveyInfo = {
  name: string
  asOf: string
  field: string
  rangeLowCentsPerM2: number | null
  rangeHighCentsPerM2: number | null
  availableAt: string
}
// Eine Vergleichswohnung (Gegenprüfung M7): auffindbar mit Anschrift und Geschoss bzw. Lage im Haus.
// #1041: `equipment` ist die Ausstattung als freier Text, freiwillig (keine Pflichtangabe, Register
// `bgb.rent-comparables-equipment`); fehlt ohne Angabe, und das Schreiben bleibt wie vorher. `unitId`: die Wohnung des
// eigenen Bestands, aus der die Angaben übernommen sind; nie gedruckt, nur für den Hinweis, wenn sie selbst erhöht wird.
export type RentComparable = { address: string; location: string; areaM2: number; centsPerM2: number; equipment?: string; unitId?: string }
// Eine Wohnung des eigenen Bestands, die das Fenster „Mieterhöhung“ als Vergleichswohnung anbietet (#793,
// `GET /api/tenancies/:id/rent-increase/comparables`, server/src/rentComparables.ts): Anschrift des Objekts, als Lage
// das Geschoss oder ohne Geschoss der Name der Wohnung, Wohnfläche und die Kaltmiete des laufenden Monats, je m² auf den Cent abgerundet, mit dem
// Monat ihrer Stufe. Ob sie vergleichbar ist, entscheidet der Vermieter; übernommen wird sie als `RentComparable`.
export type RentComparableCandidate = {
  unitId: string
  propertyName: string
  sameProperty: boolean // im Objekt der Wohnung, deren Miete steigen soll
  unitName: string
  address: string
  location: string
  areaM2: number
  centsPerM2: number
  rentSince: string // 'JJJJ-MM', Monat der geltenden Stufe; an der Auswahl „seit MM.JJJJ“ (§ 558 Abs. 2: letzte sechs Jahre)
  // #1041: die Ausstattung aus „Ausstattung & Wartung“ als Vorschlag ('' ohne Einträge), übernommen in das freie Feld
  equipment: string
  // #1041: Für diese Wohnung ist selbst ein Verlangen offen (Entwurf oder versandt ohne Antwort).
  increaseOpen: boolean
  // #1044: in der Auswahl einer Gruppe die Wohnung eines Mitglieds; genannt wird ihre laufende Miete
  groupMember?: true
}
// Eine vermietete Wohnung, die nicht angeboten wird, mit dem Grund als Satz (Inklusivmiete, keine Fläche, keine Kaltmiete).
export type RentComparableSkipped = { unitId: string; label: string; reason: string }
export type RentComparableOffer = { candidates: RentComparableCandidate[]; skipped: RentComparableSkipped[] }
// #1041: ein offenes Verlangen eines anderen Mietverhältnisses, das die Wohnung als Vergleichswohnung nennt (übernommen „Aus
// Ihrem Bestand“), `GET /api/tenancies/:id/rent-increase/comparable-uses`. `label`: Objekt und Wohnung.
export type RentComparableUse = { increaseId: string; tenancyId: string; tenantName: string; label: string; status: 'draft' | 'sent'; effectiveFrom: string }
// Ein Gutachten (liegt bei) oder eine Auskunft aus einer Mietdatenbank: von wem bzw. welche, vom welchem Tag ('JJJJ-MM-TT').
export type RentSource = { name: string; date: string }
export type RentQualifiedSurveyAnswer = 'yes' | 'no' | 'unknown'
// Die Eingaben für das Schreiben (shared/rentIncreaseLetter.ts prüft sie). Bei einer Indexmiete gelten nur Empfänger,
// Bestätigungen und Zusatzabsatz; die übrigen Felder sind dann leer (`justification` und `qualifiedSurvey` `null`).
export type RentIncreaseLetterInput = {
  justification: RentJustification | null
  survey: RentSurveyInfo | null // bei `survey`
  expert: RentSource | null // bei `expert`
  database: RentSource | null // bei `database`
  comparables: RentComparable[] // bei `comparables` genau drei, sonst leer
  // Gibt es für die Gemeinde einen qualifizierten Mietspiegel (§ 558a Abs. 3 BGB, Gegenprüfung M6)? Bei „ja“ stehen seine
  // Angaben im Schreiben, auch bei einem anderen Begründungsmittel; „weiß nicht“ lässt kein Schreiben zu. Bei `survey` ist
  // der genannte Mietspiegel dann der qualifizierte.
  qualifiedSurvey: RentQualifiedSurveyAnswer | null
  qualified: RentSurveyInfo | null // bei „ja“ und einem anderen Begründungsmittel
  // An wen das Schreiben geht: alle Mieter laut Vertrag (Gegenprüfung S4), vorbelegt mit `tenantName`.
  recipientName: string
  // Gehen vom Schreiben mehrere Vermieter aus (Eheleute, Erbengemeinschaft; Recherche 7.2)? Dann spricht es in der Mehrzahl.
  // Eine ausdrückliche Angabe im Formular (Durchsicht S3), nicht aus dem Namen erraten.
  severalLandlords: boolean
  allLandlordsNamed: boolean
  allTenantsNamed: boolean
  // Ein freier Absatz am Ende; er darf kein Angebot zur Änderung der Mietstruktur enthalten (VIII ZR 108/20 Rn. 18).
  // Ohne Platzhalter, wörtlich gedruckt.
  extraParagraph: string
  // #1041: Aufschlüsselung des Monatsbetrags vorher und nachher (Kaltmiete, Stellplatz, Vorauszahlungen, Vergütung als
  // Hauswart) zum Einschalten; fehlt ausgeschaltet, und das Schreiben bleibt wie vorher.
  breakdown?: true
  // #793: eigene Texte nur für dieses Schreiben (Betreff, Anrede, Einleitung, Schluss, Gruß), je Baustein über der Vorlage
  // des Objekts und der für alle Objekte. Fehlt ohne eigene Texte (der Rumpf bleibt wie vor #793).
  texts?: RentLetterTexts
  // #1052: die gewählte Ausstattung der Wohnung (nur Vergleichsmiete); fehlt ohne Wahl, und das Schreiben bleibt wie vorher.
  equipment?: RentLetterEquipment[]
}
// Die frei formulierbaren Teile des Schreibens einer Mieterhöhung (#793, shared/rentLetterTexts.ts). Alles andere trägt
// das Verlangen nach § 558a, § 558b bzw. § 557b BGB und steht fest.
// #1052: ein Punkt der Ausstattung der eigenen Wohnung im Schreiben, eingefroren beim Anlegen (`text`, wie gedruckt).
// `fittings`: Ausstattung mit Wohnwert (§ 558 Abs. 2 Satz 1 BGB), `devices`: Geräte und Anlagen, nur zur Übersicht.
// `byTenant`: von diesem Mieter eingebaut und nicht erstattet, bleibt außer Betracht (VIII ZR 52/18); `atHouse`: am Haus
// (Gebäude), nicht in der Wohnung.
export type RentEquipmentGroup = 'fittings' | 'devices'
export type RentLetterEquipment = { group: RentEquipmentGroup; label: string; text: string; byTenant?: true; atHouse?: true }
export type RentLetterBlock = 'subject' | 'salutation' | 'intro' | 'closing' | 'greeting'
export type RentLetterTexts = Partial<Record<RentLetterBlock, string>>
// Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225, shared/demandLetterTexts.ts).
// Freie Briefe (#1226, #1227, #1228): für wen, welche Texte, und der fertige Brief, wie er gedruckt wurde.
export type FreeLetterAudience = 'tenant' | 'contractor'
export type FreeLetterBlock = 'subject' | 'salutation' | 'body' | 'greeting'
export type FreeLetterTexts = Record<FreeLetterBlock, string>
export type FreeLetterTemplate = { id: string; audience: FreeLetterAudience; name: string } & FreeLetterTexts
export type FreeLetterContent = FreeLetterTexts & {
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: { label: string | null; value: string }[] }
  signature: string
}
// An wen ein abgelegter Brief ging (#1228). Nur danach wird er als Ausgangstext angeboten, nie nach dem Bezug in den Unterlagen:
// Der verliert das Mietverhältnis, wenn es gelöscht wird. Ohne sicheren Empfänger wird nichts angeboten.
export type LetterAddressee = { audience: 'tenant'; tenancyId: string } | { audience: 'contractor'; id: string | null; name: string }
// `texts`: der Text mit Platzhaltern, aus dem er entstand. Nur damit beginnt ein neuer Brief oder eine Vorlage; der fertige Text
// nennt schon einen bestimmten Mieter. Beim Ablegen für den ganzen Lauf einmal, gespeichert an jedem Brief.
export type FiledLetterContent = FreeLetterContent & { addressee?: LetterAddressee; texts?: FreeLetterTexts }
export type FiledLetterRef = { id: string; title: string; date: string }

export type DemandLetterKind = 'rentReminder' | 'settlementReminder' | 'claimStatement' | 'claimReminder'
export type DemandLetterBlock = 'subject' | 'salutation' | 'intro' | 'purpose' | 'closing' | 'greeting'
// Die Vorlagen, wie `GET /api/rent-letter-texts` sie liefert: Vorgaben von Mietfuchs, Vorlage für alle Objekte, die des
// Objekts (`null` ohne Objekt in der Anfrage).
export type RentLetterTemplates = {
  defaults: Record<RentLetterBlock, string>
  installation: RentLetterTexts
  property: RentLetterTexts | null
}
// Die eingefrorenen Eingaben und die Rechnung eines Verlangens (JSON wie ein Abschluss), für Nachdruck und Prüfung: Das
// Schreiben druckt nur hieraus, nie aus dem heutigen Bestand.
// Durchsicht 2 zu #1041, M1: `coversHeating` sagt, ob der angekündigte Betrag die Heizvorauszahlung enthält (abgeleitet
// wie bei der Übernahme in die Staffel: Vorschlag ohne Heizung oder getrennte Heizung heißt nein). Nur neue Grundlagen
// tragen es; ohne bleibt der Satz von vorher (Nachdruck wortgleich).
// Durchsicht 4 zu #1041, K1: `coversWater` nur neben `heatingCents`: Der Teil gilt auch Wasser/Abwasser (#712).
export type AnnouncedPrepayment = { cents: number; from: string; heatingCents?: number; coversWater?: true; coversHeating?: boolean } | { neutral: true }
export type FlatRateCovers = 'operating' | 'heating' | 'both'
export type RentIncreaseBasis = {
  version: 1
  letterDate: string // 'JJJJ-MM-TT', der Tag des Entwurfs und Datum des Briefs
  request: RentIncreaseRequest // die Eingaben der Rechnung des Entwurfs
  // Die Rechnung des Entwurfs samt Registerstand (`legalValues`): die Grundlage des gedruckten Schreibens, auch nach dem
  // Versand unverändert, damit ein Nachdruck Wort für Wort das verschickte Schreiben ergibt (Durchsicht M1).
  plan: RentIncreasePlan
  letter: RentIncreaseLetterInput
  // Die Angabe zur Kappungsgrenzen-Verordnung mit dem Tag, an dem sie gemacht wurde (Gegenprüfung S2); nur Vergleichsmiete.
  rentCap: { answer: RentCapAnswer; answeredOn: string } | null
  sender: { name: string; address: string; contact: string; returnLine: string; footer: string }
  recipient: string[]
  salutation: string
  premises: { propertyName: string; address: string; unitName: string; areaM2: number }
  inclusive: boolean // die Kaltmiete enthält Betriebskosten (`costModel` oder `heatingModel` `inclusive`)
  // Monatliche Vorauszahlungen bzw. Pauschale im Monat des Wirksamwerdens; das Schreiben nennt sie als unverändert.
  // Stellplatz als eigener Posten (#829): seine Miete im Monat des Wirksamwerdens; fehlt ohne eigenen Posten.
  // Durchsicht S2: `heatingCents` ist der Teil für die Heizung, wenn die Ankündigung ihn nannte; `{ neutral: true }`: die
  // Ankündigung ist erst nach dem Wirksamwerden übernommen, der Satz nennt dann keinen Betrag.
  // Praxistest 0.22: `announced` ist eine mit der Abrechnung angekündigte Anpassung der Vorauszahlung (Betrag insgesamt, ab
  // Monat), die beim Anlegen noch nicht in der Staffel stand oder erst nach dem Wirksamwerden beginnt; dann nennt das
  // Schreiben sie statt „bleiben unverändert“.
  // #1041: `caretakerCents` ist die Vergütung als Hauswart im Monat des Wirksamwerdens (mit der Miete verrechnet), nur über 0;
  // gedruckt nur in der Aufschlüsselung (`letter.breakdown`).
  // Durchsicht #1041 M1: `flatRateCovers` sagt, wofür die Pauschale gilt (kalte Betriebskosten, Heizung und Warmwasser oder
  // beides); nur neue Grundlagen tragen es, und nur mit Pauschale. Ohne bleibt der Satz von vorher (Nachdruck wortgleich).
  // Durchsicht 3 zu #1041: `announcedHeating` ist die mit der getrennten Heizkostenabrechnung (Weg d) angekündigte
  // Heizvorauszahlung; nur neue Grundlagen tragen sie.
  // Durchsicht 7 zu #1041, K3: `stepsUntilEffective` sagt, dass eine Staffel (Vorauszahlungen, Pauschale, Stellplatz)
  // zwischen dem Monat des Anlegens und dem Wirksamwerden eine Stufe führt; die Sätze sagen dann nicht „bleibt
  // unverändert“, sondern nennen den Monat. Ohne die Angabe (ältere Grundlagen) die Sätze von vorher.
  prepayments: { operatingCents: number; heatingCents: number; flatRateCents: number; flatRateCovers?: FlatRateCovers; parkingCents?: number; parkingLabel?: string; announced?: AnnouncedPrepayment; announcedHeating?: AnnouncedPrepayment; caretakerCents?: number; stepsUntilEffective?: true }
  // Die Rechnung zum tatsächlichen Zugang, eingefroren beim Versand (vorher `null`). Sie nennt dieselben Zahlen und Fristen
  // wie `plan`, sonst lehnt der Versand ab (rentIncreaseSave.ts); nur Zugang und Tag der Rechnung weichen ab.
  sentPlan: RentIncreasePlan | null
  // #793: die freien Texte, wie sie beim Anlegen galten (Vorgabe, Vorlagen und eigene Texte übereinander, mit
  // Platzhaltern); ein Nachdruck folgt keiner späteren Änderung der Vorlage. Fehlt bei Schreiben von vor #793: Vorgaben.
  texts?: Record<RentLetterBlock, string>
}
export type RentIncrease = {
  id: string
  tenancyId: string
  kind: RentIncreaseKind
  createdOn: string // 'JJJJ-MM-TT'
  receivedOn: string | null // Zugang beim Mieter; ohne Angabe noch nicht versandt
  effectiveFrom: string // 'JJJJ-MM', erster Monat der neuen Miete
  fromCents: number
  toCents: number
  basis: RentIncreaseBasis
  status: RentIncreaseStatus
  agreedCents: number | null // nur bei `partial`
  decidedOn: string | null
}
// Ein Verlangen, wie die Routen es liefern: mit der Marke seines Stands, die Versand, Statuswechsel und Löschen mitschicken.
export type RentIncreaseView = RentIncrease & { token: string }
// Was `POST /api/rent-increases/:id/status` setzt: die Antwort des Mieters oder die Rücknahme.
export type RentIncreaseDecision = 'agreed' | 'partial' | 'refused' | 'withdrawn'

// ---------- Rechnung einer Mieterhöhung (#191, PR 2: server/src/rentIncrease.ts, POST /api/tenancies/:id/rent-increase/plan)
// Die Eingaben des Vermieters im Seitenfenster „Mieterhöhung“. Fehlt eine Angabe, gilt die Vorgabe der Rechnung (Zugang
// heute, nie am Monatsersten; Wirksamwerden frühestmöglich; Kappungsgrenzen-Verordnung wie am Objekt; Fläche der Wohnung;
// verlangt wird der Höchstbetrag). Geld in Cent, Vergleichsmiete und Spanne in Cent je m².
export type RentCapAnswer = 'yes' | 'no' | 'unknown'
// Ein Merkmal der Wohnung, das bei der Vergleichsmiete einen Zu- oder Abschlag rechtfertigt (#831; § 558 Abs. 2 Satz 1 BGB:
// Art, Größe, Ausstattung, Beschaffenheit, Lage, energetische Ausstattung und Beschaffenheit), etwa aus der Orientierungshilfe
// eines Mietspiegels. `amount` ist ganzzahlig mit Vorzeichen (Zuschlag positiv, Abschlag negativ): bei `percent` in Hundertstel
// Prozent des Ausgangswerts (250 = 2,5 %), bei `perM2` in Cent je m². `byTenant`: vom Mieter auf eigene Kosten geschaffen,
// bleibt außer Betracht (BGH, Urteil vom 24.10.2018, VIII ZR 52/18, Rn. 16 und 21 bis 23; Register `bgb.tenant-fixtures-excluded`).
export type RentFeatureKind = 'percent' | 'perM2'
export type RentFeature = { label: string; kind: RentFeatureKind; amount: number; byTenant: boolean }
// Ein Merkmal in der Herleitung: seine Wirkung in Cent je m² (zugunsten des Mieters gerundet), `null` wenn außer Betracht.
export type RentFeatureEffect = RentFeature & { centsPerM2: number | null }
export type RentIncreaseRequest = {
  kind: RentIncreaseKind
  receivedOn?: string | null // geplanter Zugang beim Mieter, 'JJJJ-MM-TT'
  effectiveFrom?: string | null // gewünschter erster Monat der neuen Miete, 'JJJJ-MM'
  // Bestätigungen (Entwurf R13, R14): alle Änderungen der Kaltmiete sind in der Staffel eingetragen (bei Staffelmiete auch
  // die künftigen Stufen); Wohnraum, nicht preisgebunden und nicht nach § 549 Abs. 2, 3 BGB ausgenommen.
  allStepsEntered?: boolean
  residential?: boolean
  // Nur Vergleichsmiete: keine Drittmittel (§ 558 Abs. 5 BGB), Kappungsgrenzen-Verordnung, Miete am Stichtag (Entwurf M3),
  // Vergleichsmiete mit Spanne, tatsächliche Fläche, enthaltener Betriebskostenanteil, gewünschte neue Miete.
  noThirdPartyFunds?: boolean
  rentCap?: RentCapAnswer | null
  rentAtCapDateCents?: number | null
  // Der Tag, zu dem die eingegebene Miete am Stichtag gehört ('JJJJ-MM-TT', aus `capBaseDay` des Plans). Weicht er vom
  // Stichtag der Rechnung ab, sperrt sie (Durchsicht K1): Die Eingabe gehört dann zu einem anderen Tag.
  rentAtCapDateOn?: string | null
  comparisonCentsPerM2?: number | null
  rangeLowCentsPerM2?: number | null
  rangeHighCentsPerM2?: number | null
  areaM2?: number | null
  operatingCostsCents?: number | null
  requestedCents?: number | null
  // Merkmale der Wohnung mit Zu- oder Abschlag auf `comparisonCentsPerM2` als Ausgangswert (#831); fehlend oder leer
  // heißt: keine, gerechnet wie bisher.
  features?: RentFeature[] | null
  // Nur Indexmiete: Ausgangsindex (ohne Angabe der Wert an der Stufe der bisherigen Miete) und neuer Index.
  fromIndex?: RentIndexValue | null
  toIndex?: RentIndexValue | null
}
// `possible`: zum geplanten Zugang möglich; `notYet`: erst später (frühester Zugang und Wirksamwerden stehen dabei);
// `incomplete`: es fehlt nur eine Angabe (`needs`), sonst spricht nichts dagegen (#793); `blocked`: nicht möglich, weil das
// Gesetz oder der Bestand die Erhöhung ausschließt (die Gründe sagen, was). Eine Sperre geht fehlenden Angaben vor. Ein
// Schreiben entsteht nur aus `possible` oder `notYet`.
// `notApplicable` (#316, E26): Die Einheit ist als Gewerbe, Stellplatz oder Lager gewählt; die Vorschriften über die
// Mieterhöhung von Wohnraum gelten nicht, eine Erhöhung richtet sich nach dem Vertrag.
export type RentIncreaseState = 'possible' | 'notYet' | 'incomplete' | 'blocked' | 'notApplicable'
// Was der Vermieter noch angeben muss, damit gerechnet werden kann; die Oberfläche hebt das Feld hervor.
export type RentIncreaseNeed =
  | 'baseRents' | 'rentKind' | 'exclusion' | 'allStepsEntered' | 'residential' | 'thirdPartyFunds' | 'rentAtCapDate'
  | 'comparisonRent' | 'operatingCosts' | 'fromIndex' | 'toIndex'
// Fristen nach § 558b BGB (Entwurf R6, Recherche O2): Ende der Zustimmungsfrist am Monatsende und nach § 193 BGB auf den
// nächsten Werktag verschoben; Klage frühestens am Tag danach, spätestens drei Monate nach dem nicht verschobenen Ende.
export type RentIncreaseConsent = { consentEnd: string; consentEndOnWorkday: string; suitFrom: string; suitEnd: string }
// Die Kappungsgrenze mit Herleitung (§ 558 Abs. 3 BGB): Ausgangsmiete am Stichtag (oder bei Mietbeginn, wenn das
// Mietverhältnis jünger ist), Prozentsatz, Modernisierungserhöhungen nach dem Stichtag, Grenze.
export type RentCapDerivation = {
  capDate: string // drei Jahre vor dem Wirksamwerden
  baseDay: string // der Tag der Ausgangsmiete: Stichtag oder Mietbeginn
  baseCents: number
  baseSource: 'schedule' | 'entered'
  percent: number
  reduced: boolean
  modernizationCents: number
  limitCents: number
}
// `centsPerM2` ist die Vergleichsmiete je m², mit der gerechnet wird; nur mit Merkmalen (#831) stehen der Ausgangswert und
// die Merkmale dabei, sonst fehlen beide Felder (der Plan ohne Merkmale bleibt, wie er war).
export type RentComparisonDerivation = {
  centsPerM2: number; areaM2: number; rentCents: number; operatingCostsCents: number | null; limitCents: number
  baseCentsPerM2?: number
  features?: RentFeatureEffect[]
}
// Übersicht einer Staffelmiete (§ 557a BGB): die Stufen mit Art, die nächste und die letzte, Hinweise.
export type RentStaggeredOverview = { steps: { from: string; cents: number; reason: RentChangeReason }[]; nextFrom: string | null; lastFrom: string | null; notes: string[] }
export type RentIncreasePlan = {
  kind: RentIncreaseKind
  state: RentIncreaseState
  reasons: string[] // ganze Sätze mit Norm
  refusals: string[] // die Sätze aus `reasons`, die `blocked`, `incomplete` oder `notYet` begründen
  warnings: string[]
  needs: RentIncreaseNeed[]
  currentCents: number | null // die bisherige Miete laut Staffel
  currentSince: string | null // Bezugstag der letzten Änderung, die für die Fristen zählt
  receivedOn: string // der gerechnete Zugang
  today: string // der Tag des Servers, an dem gerechnet wurde ('JJJJ-MM-TT')
  capBaseDay: string | null // der Tag, dessen Miete die Kappungsgrenze trägt (Stichtag oder Mietbeginn), sobald er feststeht
  earliestReceivedOn: string | null
  effectiveFrom: string | null // 'JJJJ-MM'
  earliestEffectiveFrom: string | null
  consent: RentIncreaseConsent | null
  cap: RentCapDerivation | null
  comparison: RentComparisonDerivation | null
  index: { from: RentIndexValue; to: RentIndexValue } | null
  maxCents: number | null
  newCents: number | null
  steps: CalcStep[] // Herleitung zum Anzeigen
  staggered: RentStaggeredOverview | null
  legalValues: AppliedValue[]
}
// Die Antwort von `POST /api/tenancies/:id/rent-increase/plan` (PR 3): der Plan mit der Marke, die das Anlegen eines
// Entwurfs mitschickt; sie ändert sich mit dem Plan und mit jedem Verlangen des Mietverhältnisses.
export type RentIncreasePlanView = RentIncreasePlan & { token: string }
// Mieterhöhung für eine Gruppe von Wohnungen (#1044, server/src/rentIncreaseGroup.ts): die gemeinsamen Angaben aller
// Schreiben (Zugang, Bestätigungen, Kappungsgrenzen-Verordnung je Objekt, die Vergleichsmiete aus den drei
// Vergleichswohnungen) und je Mitglied nur die Merkmale mit Zu- oder Abschlag. Die Gruppe steht nirgends gespeichert; jedes
// Schreiben wird ein eigenes Verlangen mit eigener Grundlage.
export type RentIncreaseGroupShared = {
  receivedOn: string | null // leer: je Mietverhältnis der früheste Zugang
  allStepsEntered: boolean
  residential: boolean
  noThirdPartyFunds: boolean
  rentCaps: Record<string, RentCapAnswer> // je Objekt (Kennung); fehlt eines, gilt die Angabe am Objekt
  comparisonCentsPerM2: number | null
}
// Je Mitglied: Merkmale (#831), ob es ein Schreiben bekommt (`include`; nur diese zählen für die Sperre der
// Vergleichswohnungen), der Empfänger (vorbelegt mit `tenantName`) und, wo die Rechnung sie vermisst, Miete am Stichtag
// und enthaltene Betriebskosten wie im Fenster.
export type RentIncreaseGroupMember = {
  tenancyId: string
  features: RentFeature[]
  include: boolean
  recipientName: string | null // null: `tenantName`
  rentAtCapDateCents: number | null
  rentAtCapDateOn: string | null
  operatingCostsCents: number | null
  // #1075: die verlangte Miete unter dem Höchstbetrag; `null` verlangt den Höchstbetrag (wie bisher). Geprüft wie im Fenster
  requestedCents: number | null
  // #1052: die angehakte Ausstattung der Wohnung (Kennungen), Voreinstellung keine; der Server friert ihren Text ein
  equipmentIds: string[]
}
// Was am Ort oder am Absender hängt, gilt je Objekt der Gruppe (Gegenprüfung M1, M2): qualifizierter Mietspiegel
// (§ 558a Abs. 3 BGB) und die Angaben zu den Vermietern.
export type RentIncreaseGroupPropertyLetter = Pick<RentIncreaseLetterInput, 'qualifiedSurvey' | 'qualified' | 'severalLandlords' | 'allLandlordsNamed'>
// Antwort von POST /api/rent-increase-group/plan: je Mitglied der Plan mit Marke (eine ungleiche Gruppe gibt 400).
// `senders`: je Objekt der Gruppe der Satz, wenn Name des Vermieters und Briefpapier fehlen (`rentSenderWarning`; die
// Bestätigung zum Briefkopf ist dann nicht verlangt), sonst `null`.
// `open`: Für das Mitglied ist schon ein Verlangen offen (das Anlegen lehnte es ab).
// `comparableProblem`: Die eigene Wohnung des Mitglieds ist eine der Vergleichswohnungen; sein Schreiben geht nur einzeln.
export type RentIncreaseGroupPlan = { members: { tenancyId: string; plan: RentIncreasePlanView; open: boolean; comparableProblem: string | null }[]; senders: Record<string, string | null> }
// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md,
// `GET /api/rent-increase-overview`, server/src/rentIncreaseOverview.ts): je laufendem Mietverhältnis über Wohnraum der
// Plan zum frühesten Zugang (`planEarliestRentIncrease`, dieselbe Rechnung wie das Fenster „Mieterhöhung“), mit den
// Annahmen der Übersicht (Bestätigungen erteilt, Vergleichsmiete der Übersicht oder keine).
// `status`: `open` ein Verlangen ist offen (Entwurf oder versandt ohne Antwort); `index` Indexmiete (nur Termine);
// `excluded` die Rechnung sperrt aus einem anderen Grund als dem Betrag (`reason`); `missing` es fehlt eine Angabe am
// Mietverhältnis (`needs`); `notAbove` der Höchstbetrag liegt nicht über der bisherigen Miete; `now` der früheste Zugang
// ist heute oder vorbei; `later` er liegt in der Zukunft.
export type RentIncreaseOverviewStatus = 'open' | 'index' | 'excluded' | 'missing' | 'notAbove' | 'now' | 'later'
export type RentIncreaseOverviewRow = {
  tenancyId: string
  propertyId: string
  propertyName: string
  unitId: string
  unitName: string
  areaM2: number
  // Für die Größenklassen: Art der Einheit heute (`null` ohne Wahl) und ob sie ein Zimmer einer Wohnung ist
  unitKind: UnitKind | null
  room: boolean
  parentUnitId?: string // nur bei einem Zimmer: seine Wohnung (#1074)
  tenantName: string
  rentKind: RentKind | null
  inclusive: boolean // Inklusiv- oder Warmmiete: kein Wert je m²
  rentTodayCents: number | null // Kaltmiete laut Staffel im laufenden Monat
  currentCents: number | null // die bisherige Miete vor dem Wirksamwerden (`plan.currentCents`)
  currentSince: string | null // letzte für die Fristen zählende Änderung (Modernisierung zählt nicht)
  receivedOn: string // der gerechnete Zugang: heute oder der früheste
  earliestReceivedOn: string | null
  effectiveFrom: string | null // 'JJJJ-MM', bei diesem Zugang
  cap: RentCapDerivation | null
  // Am Objekt ist nicht angegeben, ob eine Verordnung die Kappungsgrenze senkt: gerechnet sicher mit dem gesenkten Satz
  rentCapUnknown: boolean
  comparisonLimitCents: number | null // Vergleichsmiete × Fläche (bei Inklusivmiete mit Betriebskostenanteil)
  maxCents: number | null // das Kleinere aus Kappungsgrenze und Vergleichsmiete
  // Höchstbetrag minus bisherige Miete, ohne Vergleichsmiete Kappungsgrenze minus bisherige Miete; kann 0 oder kleiner sein
  increaseCents: number | null
  staggeredLastFrom: string | null // Staffelmiete: Monat der letzten Stufe
  status: RentIncreaseOverviewStatus
  needs: RentIncreaseNeed[]
  reason: string | null // der Satz der Rechnung zu `excluded`, `missing` oder `notAbove`
  openIncrease: { status: 'draft' | 'sent'; effectiveFrom: string } | null
  comparableIn: number // in so vielen offenen Verlangen anderer Mietverhältnisse dient die Wohnung als Vergleichswohnung
}
// Die Runde einer Mieterhöhung (#1154): ein Vorgang mit Tag und Namen, zu dem Schreiben gehören. Sie hängt am Schreiben und
// nicht am Mieter, der über die Jahre in mehreren stehen kann; ein Schreiben gehört zu höchstens einer.
export type RentIncreaseRound = { id: string; name: string; createdOn: string }
// Ein Schreiben mit dem, was sein Stand und seine Runde zeigen, ohne die Grundlage. `GET /api/rent-increase-rounds` nennt die
// Schreiben aller Objekte, auch die ohne Runde (zum Zuordnen), archivierter Objekte und Ausgezogener.
export type RentIncreaseRoundLetter = Pick<RentIncrease, 'id' | 'tenancyId' | 'kind' | 'createdOn' | 'receivedOn' | 'effectiveFrom' | 'fromCents' | 'toCents' | 'status' | 'agreedCents' | 'decidedOn'> & {
  roundId: string | null
  tenantName: string
  unitName: string
  // Das Objekt, in dem die Wohnung heute steht
  propertyId: string
  propertyName: string
  tenancyEnd: string | null
  archivedOn: string | null
  // Die Fristen des versandten Verlangens nach § 558 BGB, wie das Schreiben sie eingefroren hat; `null`, wenn keine
  // Zustimmung mehr fehlt (`consentMissing`, shared/rentConsent.ts)
  consent: RentIncreaseConsent | null
}
// Die Antwort jeder Änderung an einer Runde: `id` ist `null`, wenn es sie danach nicht mehr gibt, `count` die betroffenen
// Schreiben, `groupId` der Schritt im Verlauf für „Rückgängig“.
export type RentIncreaseRoundChange = { id: string | null; name: string; count: number; groupId: number | null }
export type RentIncreaseRounds = { today: string; rounds: RentIncreaseRound[]; letters: RentIncreaseRoundLetter[] }
// In der Übersicht: die Runde mit ihren Schreiben, nur Mietverhältnis und Stand
export type RentIncreaseRoundMembers = RentIncreaseRound & { letters: Pick<RentIncrease, 'tenancyId' | 'status'>[] }
export type RentIncreaseOverview = {
  today: string
  comparisonCentsPerM2: number | null
  rows: RentIncreaseOverviewRow[]
  // Laufende Mietverhältnisse über Gewerbe, Stellplatz oder Lager: Für sie gelten die §§ 557 bis 561 BGB nicht.
  notResidential: number
  // #1154: die Runden aller Objekte, die jüngste zuerst; fehlt ohne Runde
  rounds?: RentIncreaseRoundMembers[]
  // Noch keine Runde, aber mindestens zwei Schreiben über alle Objekte: Aus ihnen lässt sich die erste bilden
  canFormRound?: true
}
// Für das Cockpit (PR 4): nächste Stufe, frühester Zugang einer Erhöhung, Fristen offener Verlangen.
export type RentEvents = {
  // Nächste Stufe, die keine Modernisierung ist; `previousCents`: die Miete davor (null bei der ersten Stufe); `last`:
  // danach folgt keine Stufe mehr außer wegen Modernisierung.
  nextStep: { from: string; cents: number; previousCents: number | null; reason: RentChangeReason; last: boolean } | null
  // `receivedOn` der früheste Zugang (auch schon vergangen), `effectiveFrom` der früheste Monat der neuen Miete bei Zugang
  // frühestens heute (nie am Monatsersten, wie die Vorgabe der Rechnung), nach jeder schon eingetragenen Stufe.
  earliest: { kind: RentIncreaseKind; receivedOn: string; effectiveFrom: string } | null
  // Verlangen, denen die Zustimmung ganz oder zum Teil fehlt (`consentMissing`, shared/rentConsent.ts)
  open: ({ id: string } & RentIncreaseConsent)[]
}

export type DepositStatus = 'offen' | 'erhalten' | 'teilweise' | 'zurückgezahlt'

// Kautionsbuchungen (#228): was mit der Sicherheit eines Mietverhältnisses geschehen ist. Jede Buchung bewegt Geld,
// der Betrag ist immer größer 0, die Richtung ergibt die Art: `received` (vom Mieter eingegangen, auch jede Rate) und
// `interest` (Ertrag der Anlage, § 551 Abs. 3 Satz 3 BGB) erhöhen den Stand, `applied` (mit einer eigenen Forderung
// verrechnet), `refunded` (an den Mieter ausgezahlt) und `handedOver` (#1169, nach Verkauf oder Übertragung dem Erwerber
// übergeben, § 566a BGB; keine Rückzahlung) mindern ihn. Die Kaution ist keine Einnahme und steht deshalb
// nie in `payments`; der Stand ist `depositState` (shared/deposit.ts).
export type DepositEntryKind = 'received' | 'interest' | 'applied' | 'refunded' | 'handedOver'
// Womit verrechnet wurde, nur bei `applied`.
export type DepositPurpose = 'rent' | 'settlement' | 'damage' | 'other'
// `account`: Kautionskonto oder Sparbuch auf den Namen des Vermieters; `pledged`: verpfändetes Sparbuch des Mieters;
// `guarantee`: Bürgschaft oder Versicherung.
export type DepositForm = 'account' | 'pledged' | 'guarantee' | 'other'
// Für die Aufstellung zum Auszug (#228, GET /api/deposit-entries/statements): die jüngste abgeschlossene Abrechnung
// des Mietverhältnisses mit ihrem Saldo (über 0 Guthaben), ebenso die jüngste getrennte Heizkostenabrechnung einer
// Anlage (Weg d, docs/heizung.md), und die Zeiträume, in denen es wohnte und die noch nicht abgeschlossen sind, je als
// Bezeichnung des Zeitraums (getrennte Heizperioden als „Heizkosten …“). `openRentCents`: was laut Mietkonto des laufenden
// Jahres bis zu seinem Ende geschuldet ist, auch noch nicht Fälliges (Endsaldo als Schuld, ohne die offenen
// Vorauszahlungen, die eine erteilte Abrechnung schon im Saldo führt, Grund `inStatement`), für die Warnung vor einer
// Verrechnung mit Miete darüber hinaus. `openCents` (#791): was davon laut offenen Posten (#763) noch offen ist, im
// Vorzeichen von `balanceCents` (über 0 schuldet der Vermieter); 0, wenn bezahlt bzw. ausgezahlt. Mit den nach dem
// Abschluss gezahlten Vorauszahlungen (#790) kann es das Vorzeichen wechseln: Nachzahlung bezahlt, der Vermieter schuldet
// das Nachgezahlte.
// `laterCents`: nach dem Abschluss gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet (#790); `offsetCents`: Teil
// des offenen Guthabens, der sich mit dem Rückstand im Mietkonto ausgleicht (`rentArrearsOffsetCents`). Beide fehlen ohne.
export type DepositStatementLast = { label: string; balanceCents: number; openCents: number; laterCents?: number; offsetCents?: number }
export type DepositStatementInfo = {
  tenancyId: string
  last: DepositStatementLast | null
  lastHeating: DepositStatementLast | null
  pending: string[]
  openRentCents: number
  // #1288: nach dem Auszug mehr Miete gezahlt als bis zum Mietende vereinbart. Fehlt ohne Guthaben.
  rentCreditCents?: number
}
export type DepositEntry = {
  id: string
  tenancyId: string
  date: string // 'JJJJ-MM-TT'
  kind: DepositEntryKind
  amountCents: number
  purpose?: DepositPurpose
  // Die Zahlung, die eine Verrechnung mit Miete oder Abrechnung erzeugt hat (Teil 2 von #228), oder bei Schaden und
  // Sonstigem mit gewählter Forderung (#900) eine Zahlung der Art „Forderung“.
  paymentId?: string
  // #900: die Forderung, mit der verrechnet wurde (`Payment.designatedClaim` der gebundenen Zahlung). Wahlweise
  // bei Schaden und Sonstigem, bei Mietrückstand nur einer aus einem anderen Programm (#1119).
  designatedClaim?: string
  note?: string
}

// ---------- Ratenvereinbarung (#988) ----------

// Worüber die Raten vereinbart sind: die Nachzahlung aus einer abgeschlossenen Abrechnung (`settlement`, mit dem Schlüssel
// des Postens wie `Payment.designatedSettlement`) oder ein Mietrückstand bestimmter Monate (`arrears`, mit den Monaten und
// dem beim Anlegen offenen Betrag je Monat). Eine Stundung: Jede Rate wird an ihrem Tag fällig (Entwurf
// docs/superpowers/specs/2026-12-18-ratenzahlung-design.md).
// Seit #1036 auch eine sonstige Forderung gegen den Mieter (`claim`, Schaden, Schlüssel, Sonstiges, Kleinreparatur), mit
// ihrer Bestimmung wie `Payment.designatedClaim` (`forderung:<id>`, `kleinreparatur:<Position>`) in `designation`.
export type InstallmentSubject = 'settlement' | 'arrears' | 'claim'
export type InstallmentRate = { dueOn: string; cents: number }
export type InstallmentMonth = { month: string; cents: number }
export type InstallmentPlan = {
  id: string
  tenancyId: string
  subject: InstallmentSubject
  // Nur bei `settlement`: der Schlüssel des Postens ohne Mietverhältnis (`SettlementClaim.designation`); bei `claim` die
  // Bestimmung der Forderung (`TenantClaimView.designation`).
  designation?: string
  // Tag der Vereinbarung ('JJJJ-MM-TT'), wie er im Ausdruck steht; darf vor dem Anlegen liegen.
  agreedOn: string
  // Tag, an dem die Vereinbarung in Mietfuchs angelegt wurde ('JJJJ-MM-TT'), vom Server gesetzt, nicht änderbar. Ab ihm
  // zählen Zahlungen auf die Raten und stundet die Tilgung (Durchsicht M2: ab `agreedOn` kämen Zahlungen zweimal an,
  // die schon den beim Anlegen offenen Betrag gemindert hatten).
  createdOn: string
  totalCents: number
  // Aufsteigend nach Fälligkeit; Summe = `totalCents`.
  rates: InstallmentRate[]
  // Nur bei `arrears`: die Monate, älteste zuerst; Summe = `totalCents`.
  months?: InstallmentMonth[]
  // Verfallklausel im Ausdruck (nie vorgewählt); Mietfuchs rechnet nicht selbst mit dem Verfall.
  acceleration: boolean
  note?: string
}
// `overdue`: ab dem Tag nach dem Fälligkeitstag nicht ganz gezahlt; `partial`: zum Teil gezahlt und noch nicht fällig.
// `untracked` (#1185): Der ganze Rest der Rate liegt auf Monaten, die das Mietkonto nicht mehr führt.
export type UndatedClaim = { tenantName: string; reason: string; stored: string }
export type InstallmentRateState = 'paid' | 'partial' | 'open' | 'overdue' | 'untracked' | 'undetermined' | 'superseded'
// `untrackedCents` (#1185): dieser Teil der Rate, weder gezahlt noch offen; offen ist `rateOpenCents` (shared/installments.ts).
// `dueOnUnreadable` (#1395): `dueOn` ist kein Tag des Kalenders und steht wie gespeichert da; die Rate ist dann nie überfällig.
export type InstallmentRateView = InstallmentRate & { paidCents: number; untrackedCents?: number; state: InstallmentRateState; dueOnUnreadable?: true }
// #1185: Monate einer Vereinbarung ab `from` ('JJJJ-MM'), die das Mietkonto nicht mehr führt, und was davon nicht gezahlt ist:
// die Miete gebührt dem Erwerber (#1161), läuft in einem anderen Programm (#1119) oder liegt vor der Erfassung (#1188).
export type InstallmentUntracked = { reason: 'acquirer' | 'elsewhere' | 'unrecorded'; from: string; cents: number }
// Wie GET /api/installment-plans eine Vereinbarung liefert: der Stand heute (server/src/installments.ts, `planStatus`).
// `lapsedOn`: mit Verfallklausel der Fälligkeitstag der ersten überfälligen Rate; nach der Klausel kann der Vermieter dann den
// ganzen offenen Rest verlangen. Fehlt sonst.
export type InstallmentPlanView = Omit<InstallmentPlan, 'rates'> & {
  rates: InstallmentRateView[]
  // #1395: `agreedOn` ist kein Tag des Kalenders und steht wie gespeichert da
  agreedOnUnreadable?: true
  tenantName: string
  unitName: string
  label: string
  paidCents: number
  openCents: number
  overdueCents: number
  lapsedOn?: string
  // Der Gegenstand ist weniger offen, als die Raten noch verlangen (Durchsicht S1): offen und überfällig sind darauf
  // gedeckelt, die Oberfläche bittet, die Vereinbarung zu prüfen. Fehlt sonst.
  capped?: true
  // #1395: Raten über einen Mietrückstand, der ohne lesbaren Tag nicht zählt (`TenantClaimView.uncounted`). Offen und überfällig
  // sind 0, `paidCents` sind die Zahlungen seit der Vereinbarung, und jede Rate steht auf `undetermined`.
  undetermined?: true
  // #1400: Raten über einen Mietrückstand, den das Mietkonto abgelöst hat (`TenantClaimView.superseded`). Beträge wie bei
  // `undetermined`, jede Rate steht auf `superseded`.
  superseded?: true
  // Nur mit `capped`: was Zahlungen seit der Vereinbarung davon belegen, weniger als `paidCents`
  explainedCents?: number
  // Nur mit `capped` und bei `arrears` (#1289): der Teil, der nicht gezahlt ist und sich nur noch über die Abrechnung verlangen lässt
  viaStatementCents?: number
  // #1185, nur bei `arrears`: vereinbart = `paidCents` + `openCents` + Summe hier. Fehlt sonst.
  untracked?: InstallmentUntracked[]
  // Nur bei `arrears` (#1094, Durchsicht M1): je Monat der Vereinbarung, älteste zuerst, was heute noch offen ist (höchstens
  // der vereinbarte Betrag); Summe = `openCents`. „Zahlung erfassen“ bestimmt die Zahlung auf den ältesten offenen Monat.
  openMonths?: InstallmentMonth[]
  // Nur bei `arrears` (#1552): was in diesen Monaten neben der Vereinbarung offen ist, etwa nach einer Rücklastschrift. Fehlt bei 0.
  outsideCents?: number
}
// Vorschlag für eine fällige, nicht gedeckte Rate eines Mietrückstands (#1094, Durchsicht M1, auf Anfrage über
// GET /api/installment-plans/:id/rates/:index/proposal): die Zahlungen, die sie ganz auf die Monate der Vereinbarung
// bringen, vom Server mit derselben Tilgung nachgerechnet; je Mietzahlung mit dem Tag von heute, mit Monat laut
// Verwendungszweck oder ohne. Leer: kein sicherer Vorschlag, die Rate ist von Hand zuzuordnen.
export type RatePaymentProposal = { rate: number; payments: { designatedMonth?: string; cents: number }[] }
// Was sich für ein Mietverhältnis vereinbaren lässt (GET /api/installment-plans/options): offene Nachzahlungen ohne
// Vereinbarung und die Monate mit mahnfähigem Rückstand, die in keiner Vereinbarung stehen.
export type InstallmentOptions = {
  settlements: { designation: string; label: string; openCents: number }[]
  months: InstallmentMonth[]
  // #1036: offene Forderungen (`TenantClaimView` mit offen über 0, nicht abgelöst) ohne Vereinbarung; `arrears`: ein
  // Mietrückstand aus einem anderen Programm, der Zahlungen annimmt (#1119).
  claims: { designation: string; label: string; openCents: number; arrears?: true }[]
}

// „Demnächst fällig“ im Cockpit (#190): Fristen und Erinnerungen eines Objekts, aus den Daten gerechnet
// (server/src/upcomingDeadlines.ts, GET /api/upcoming). `date` ist der Tag, nach dem die Liste ordnet: das Fristende,
// bei der Kaution der Tag des Auszugs (eine feste Frist gibt es dort nicht). Die Texte setzt die Oberfläche
// (client/src/upcomingView.ts).
export type UpcomingDeadline =
  // Abrechnungsfrist (§ 556 Abs. 3 Satz 2 BGB) eines Zeitraums ohne Versanddatum; `closed`: abgeschlossen, aber nicht
  // als versendet markiert. `missing` (#699): Einige Mieter haben die Abrechnung, diese (Namen) noch nicht; die Frist läuft je Mieter.
  // `nonResidential` (#316, E19): alle abzurechnenden Einheiten sind als Gewerbe, Stellplatz oder Lager gewählt; dann gilt
  // § 556 Abs. 3 BGB nicht, und das Datum ist nur ein Anhalt (angemessene Frist, BGH XII ZR 22/07). Sonst fehlt das Feld.
  // `heating` (#1233): die getrennte Heizkostenabrechnung (`Anlage|Heizperiode`), `label` nennt die Heizperiode, und `period` ist
  // der Zeitraum des Objekts, in dem sie endet; dort steht sie auf der Seite „Abrechnung“.
  | { kind: 'settlement'; id: string; date: string; period: PeriodKey; label: string; closed: boolean; nonResidential?: true; missing?: string[]; heating?: string }
  // Einwendungsfrist des Mieters (§ 556 Abs. 3 Satz 5 BGB), gerechnet ab dem Versanddatum statt ab dem Zugang.
  // `tenants` (#699): die Mieter dieses Versanddatums, nur wenn die Abrechnung an verschiedenen Tagen hinausging.
  // `nonResidential` (#316, Durchsicht S2): wie bei der Abrechnungsfrist; § 556 Abs. 3 Satz 5 BGB gilt dann nicht.
  // `heating` (#1234) wie bei `settlement`: die getrennte Heizkostenabrechnung, `Anlage|Heizperiode`
  // `supplement` (#1021): die Einwendungsfrist einer Nachberechnung, ab deren Versand
  | { kind: 'objection'; id: string; date: string; period: PeriodKey; label: string; sentAt: string; nonResidential?: true; tenants?: string[]; heating?: string; supplement?: true }
  // Abrechnung unter Vorbehalt (#1021): Kostenarten ohne Nachberechnung, `date` ist die Abrechnungsfrist. `unsent`: die
  // Nachberechnung ist angelegt, aber ohne Versanddatum; `date` ist dann ihre eigene Grenze (`SupplementStand.limit`).
  | { kind: 'reservation'; id: string; date: string; period: PeriodKey; label: string; categories: string[]; unsent?: true }
  // Offene Einwendung eines Mieters gegen eine Abrechnung (#1016), kein Termin: `date` ist der Tag des Eingangs. `period` ist
  // der Zeitraum des Objekts, in dem sie steht, `late`: vermutlich nach dem Ende der Einwendungsfrist eingegangen (§ 556 Abs. 3 Satz 6
  // BGB). `heating`: gegen eine getrennte Heizkostenabrechnung (`Anlage|Heizperiode`, Ziel wie im Cockpit).
  | { kind: 'openObjection'; id: string; date: string; period: PeriodKey; label: string; tenancyId: string; tenantName: string; late: boolean; heating?: string }
  // Kaution nach Auszug, solange laut den Buchungen noch Geld beim Vermieter liegt; `date` ist das Mietende. `acquirer`:
  // Mietende am oder nach dem Übergang eines verkauften oder übertragenen Objekts (#802, `depositMayPassToAcquirer`);
  // abrechnen oder dem Erwerber übergeben, je nachdem, ob der Mieter vor der Eintragung auszog.
  | { kind: 'deposit'; id: string; date: string; tenancyId: string; tenantName: string; balanceCents: number; acquirer?: true }
  // Ende der Eichfrist eines Zählers (§ 34 Abs. 2 MessEV), der 31.12. des eingetragenen Jahres.
  | { kind: 'calibration'; id: string; date: string; meterId: string; meterName: string }
  // Ende der Zinsbindung eines Darlehens (#1148), zwölf Monate vorher. `propertyIds`: die Objekte, die an diesem Tag beteiligt
  // sind; der Eintrag steht in der Liste jedes von ihnen und in Übersicht und Kalender einmal. Kein Betrag.
  | { kind: 'loanFixedRate'; id: string; date: string; loanId: string; label: string; propertyIds: string[] }
  // Mieterhöhung (#191, PR 4). Je Mietverhältnis mit der Wohnung (`unitName`, für den Titel) und dem Mieter (nur im Text).
  // Stufe einer Staffelmiete (§ 557a BGB), die in den nächsten 90 Tagen beginnt; `date` ist der Erste ihres Monats,
  // `fromCents` die Miete davor. `last`: die letzte vereinbarte Stufe; `comparisonFrom`: frühester Zugang eines
  // Verlangens nach § 558 BGB danach, nur wenn eines möglich ist (Vertrag schließt Erhöhungen ausdrücklich nicht aus).
  | { kind: 'rentStep'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; fromCents: number; cents: number; last: boolean; comparisonFrom: string | null }
  // Frühester Zugang eines Verlangens (§ 558 BGB) bzw. einer Indexerklärung (§ 557b BGB), in den nächsten 90 Tagen oder
  // schon erreicht (`date`); `effectiveFrom` der früheste Monat der neuen Miete bei Zugang frühestens heute.
  // `exclusionOpen`: Ob der Vertrag Erhöhungen ausschließt, ist noch nicht beantwortet. `staggered`: Staffelmiete, § 558
  // erst nach der letzten vereinbarten Stufe (§ 557a Abs. 2 BGB).
  | { kind: 'rentIncrease'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; increaseKind: RentIncreaseKind; effectiveFrom: string; exclusionOpen: boolean; staggered: boolean }
  // Versandtes Verlangen nach § 558 BGB ohne eingetragene Antwort: Zustimmungsfrist läuft (`running`, `date` ihr Ende),
  // ist abgelaufen und die Klagefrist läuft (`suit`, `date` deren Ende), oder beide sind verstrichen (`lapsed`).
  // Während sie läuft, ist `date` das nach § 193 BGB verschobene Ende `consentEndOnWorkday`.
  // `answer` (#1178): Der Mieter hat abgelehnt oder nur teilweise zugestimmt; dann ist `date` immer das Ende der Klagefrist,
  // `suitFrom` der Tag nach der Zustimmungsfrist, und `lapsed` gibt es nicht.
  | { kind: 'rentConsent'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; increaseId: string; stage: 'running' | 'suit' | 'lapsed'; receivedOn: string; consentEnd: string; consentEndOnWorkday: string; suitEnd: string; answer?: { status: 'refused' | 'partial'; agreedCents: number | null; toCents: number; suitFrom: string } }
  // Prüfpflicht eines Geräts (#801, PR 4, Entwurf 9.1), gerechnet mit `dutiesOf`: nur Pflichten, die zutreffen, mit
  // Termin, nicht ausgeschaltet und nicht beim Mieter. `date` ist der Termin; bei „durch die Gemeinschaft“
  // (`byCommunity`, vermietete Eigentumswohnung) drei Monate danach, denn erinnert wird erst an den fehlenden Nachweis
  // (Entwurf 5.4). `latest`: spätester Termin einer Empfehlung. `norm`: Fundstelle aus dem Register.
  | { kind: 'duty'; id: string; date: string; dutyId: string; equipmentId: string; equipmentLabel: string; unitName: string | null; title: string; rank: 'due' | 'dutyNoInterval' | 'recommended'; latest: string | null; byCommunity: boolean; norm: string | null }
  // Gesetzliche Prüfungen ohne Datum der letzten Prüfung, deren aus dem Einbau gerechneter Termin vorbei ist (Durchsicht S1
  // zu #801): eine Sammelzeile je Objekt mit ihrer Zahl statt einer Mahnung je Gerät. `date` ist heute; kein Termin, kein
  // Ereignis für eine Kalenderdatei. Empfehlungen ohne Datum stehen nur im Reiter „Anstehend“.
  | { kind: 'dutiesMissingDate'; id: string; date: string; count: number }
  // Offene Meldungen von Mietern (#893, Entwurf 2026-12-19-meldungen-design.md, E9): eine Sammelzeile je Objekt mit ihrer
  // Zahl und dem Tag der ältesten (`oldest`). Das Gesetz nennt keine Frist; `date` ist heute, kein Ereignis der Kalenderdatei.
  | { kind: 'requestsOpen'; id: string; date: string; count: number; oldest: string }
  // Eigener Termin (#801, PR 4, Entwurf 9.2), solange nicht erledigt; `allProperties`: gilt für alle Objekte und steht
  // in der Übersicht über alle Objekte nur einmal.
  | { kind: 'custom'; id: string; date: string; reminderId: string; title: string; unitName: string | null; repeatMonths: number | null; allProperties: boolean; note: string | null }
  // Frist der Rechnung an einen Mieter mit Umsatzsteuer (#316, S1-7.1; § 14 Abs. 2 Satz 2 UStG): `date` sechs Monate nach
  // dem Ende des Zeitraums, solange keine Rechnung im Archiv steht; `warning` ab 30 Tagen davor und danach.
  // `plantId`/`plantName`: die Rechnung H der getrennten Heizkostenabrechnung dieser Anlage (`period` ist dann die
  // Heizperiode; Durchsicht Recht S1-7, R4), sonst die Rechnung der Abrechnung des Objekts.
  | { kind: 'invoiceDue'; id: string; date: string; period: PeriodKey; label: string; tenancyId: string; tenantName: string; warning: boolean; plantId?: string; plantName?: string }
  // Verjährung einer offenen Forderung gegen den Mieter nach § 548 Abs. 1 BGB (#1071): `date` ist das Ende
  // (`ClaimLimitation.returnUntil`), gerechnet ab dem Tag der Rückgabe oder dem Mietende (`returnBasis`). `either`: Ob die
  // Forderung den Zustand der Wohnung betrifft, entscheidet der Einzelfall (Kleinreparatur, Sonstiges). `label` nennt Art,
  // Grund und Tag, wie im Mietkonto; im Kalender nur mit Namen.
  | { kind: 'claimLimitation'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; label: string; designation: string; openCents: number; rule: 'return' | 'either'; returnBasis: 'returned' | 'end' }
  // Rate einer Ratenvereinbarung (#1036) mit offenem Betrag (`openCents`, nur dieser Rate), überfällig oder im Fenster;
  // `date` ist ihr Fälligkeitstag, `rate` ihre Stelle (ab 0) unter `count` Raten. `label` nennt den Gegenstand wie das
  // Fenster „Ratenvereinbarung“; im Kalender nur mit Namen. `lastDay` nur, wenn der Tag kein Werktag ist: bis dahin ist die
  // Zahlung pünktlich (§ 193 BGB).
  | { kind: 'installment'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; planId: string; label: string; rate: number; count: number; openCents: number; lastDay?: string; lapsedOn?: string; capped?: true }
  // Rate der Kaution (#1036, shared/depositRates.ts) mit offenem Betrag; `expectedBy` ist der letzte Tag, an dem eine
  // pünktlich beauftragte Überweisung ankommt, überfällig ist sie erst danach. `termination`: § 569 Abs. 2a BGB erreicht.
  | { kind: 'depositRate'; id: string; date: string; tenancyId: string; unitName: string; tenantName: string; rate: number; count: number; openCents: number; expectedBy: string; termination?: true }
  // Offene Forderung, offene Rate, eigener Termin oder Zinsbindung mit einem gespeicherten Tag, den es nicht gibt (#1395, #1398): `stored` nennt ihn
  // wörtlich. Kein Termin, kein Ereignis der Kalenderdatei; `date` ist heute.
  | { kind: 'unreadableDay'; id: string; date: string; stored: string } & (
    | { about: 'claim'; tenancyId: string; unitName: string; tenantName: string; label: string; openCents: number; uncounted?: true }
    | { about: 'installment'; tenancyId: string; unitName: string; tenantName: string; planId: string; label: string; rate: number; count: number; openCents: number }
    | { about: 'custom'; reminderId: string; title: string; unitName: string | null; allProperties: boolean }
    // #1398: das Ende einer Zinsbindung; gehört wie `loanFixedRate` keinem Objekt allein
    | { about: 'loan'; loanId: string; label: string; propertyIds: string[] }
  )
export type UpcomingDeadlineKind = UpcomingDeadline['kind']
// `today` ist der Tag des Servers (NKA_TEST_TODAY in Tests), `until` das Ende des Fensters für Abrechnungs- und
// Einwendungsfrist; die Oberfläche rechnet „in N Tagen“ gegen `today`, damit Server und Anzeige denselben Tag meinen.
export type UpcomingDeadlines = { today: string; until: string; items: UpcomingDeadline[] }

// Wann zuletzt ein Backup heruntergeladen wurde (`GET /api/backup/status`, server/src/backupMark.ts). `reminder`: Das
// Cockpit erinnert, wenn es Daten gibt und noch nie ein Backup heruntergeladen wurde (`never`), das letzte älter als die
// feste Spanne ist (`old`) oder seither eine Abrechnung abgeschlossen wurde (`closed`). Das Alter in Tagen rechnet die Oberfläche selbst, in Kalendertagen.
export type BackupReminder = 'never' | 'old' | 'closed'
// `missing` (#1294): Dateien, die der Bestand nennt, die im Datenordner aber fehlen oder sich nicht lesen lassen, und deshalb
// im Backup fehlen: Anzahl und die ersten davon, was sich austragen lässt zuerst. `folders`: Ordner, in denen alles oder ein
// großer Teil fehlt, vermutlich ein Datenträger; ihre Dateien sind `doubtful`, austragen geht nur mit `lost=1`. `failure`: Das letzte Backup brach beim Lesen dieser
// Datei ab. Fehlt ein Feld, gibt es nichts zu melden.
// `uses`: woran die Datei hängt, in Worten. `note`: warum sich der Eintrag nicht austragen lässt und was stattdessen hilft.
export type MissingFile = { store: 'uploads' | 'briefpapier' | 'dokumente'; file: string; label: string; uses: string[]; removable: boolean; doubtful?: boolean; note?: string; retainUntil?: string }
// Ein gespeicherter Tag, den es nicht gibt (#1363): was er bezeichnet und auf welcher Seite man ihn berichtigt.
export type ImpossibleDay = { day: string; field: string; subject: string; page: string }
export type BackupStatus = { lastDownloadAt: string | null; reminder: BackupReminder | null; missing?: { count: number; files: MissingFile[]; folders?: string[] }; failure?: { at: string; file: string }; days?: { count: number; items: ImpossibleDay[] } }

// Die Art einer Zahlung (#280). `rent`: Miete (Kaltmiete, Vorauszahlungen, Pauschale), die das
// Mietkonto von Januar an auf das Monats-Soll verteilt. `settlement`: Nachzahlung oder Guthaben aus
// der Nebenkostenabrechnung, ein Guthaben negativ; das Mietkonto führt sie gesondert. Die Kaution
// gehört nicht dazu, sie steht am Mietverhältnis (`depositCents`, `depositStatus`).
// `tenantClaim` (#1035, #900): Zahlung auf eine sonstige Forderung gegen den Mieter (Kleinreparatur, Schaden, Schlüssel,
// Sonstiges), immer mit `designatedClaim`. Weder Miete noch Abrechnung: Der Bestand führt sie getrennt
// (`Stock.claimPayments`), Tilgung, Mietkonto und Abrechnung sehen sie nicht (Entwurf
// docs/superpowers/specs/2026-12-19-forderungen-design.md).
export type PaymentKind = 'rent' | 'settlement' | 'tenantClaim'

// Eine gebuchte Zahlung (Geldeingang). Pro Mietverhältnis, datiert.
export type Payment = {
  id: string
  tenancyId: string
  date: string // 'YYYY-MM-DD'
  amountCents: number
  note?: string
  kind: PaymentKind
  // Der Monat, den der Mieter bei der Zahlung bestimmt hat (Verwendungszweck, § 366 Abs. 1 BGB; #281), als 'JJJJ-MM'.
  // Fehlt er, verteilt die Tilgung nach § 366 Abs. 2 BGB (server/src/rentAllocation.ts). Nur an Mietzahlungen; `null`
  // im Rumpf eines PUT entfernt ihn.
  designatedMonth?: string | null
  // Die Abrechnung, für die der Mieter eine Zahlung der Art „Abrechnung“ bestimmt hat (#763, § 366 Abs. 1 BGB): der
  // Schlüssel des Postens ohne Mietverhältnis, `objekt:<Objekt>|<Zeitraum>` bzw. `anlage:<Anlage>|<Heizperiode>`
  // (`SettlementClaim.designation`). Fehlt er, gilt die älteste Abrechnung zuerst. Nur an Zahlungen der Art
  // „Abrechnung“; `null` im Rumpf eines PUT entfernt ihn.
  designatedSettlement?: string | null
  // #1035, #900: Die Forderung, für die eine Zahlung der Art „Forderung“ bestimmt ist: `kleinreparatur:<Kostenposition>`
  // oder `forderung:<Forderung>` (`TenantClaimView.designation`). Nur an der Art `tenantClaim`, dort Pflicht; `null` im Rumpf
  // eines PUT entfernt sie (dann lehnt der Server ab, solange die Art `tenantClaim` ist).
  designatedClaim?: string | null
  // #1013: Nur an der gebundenen Buchung einer Aufrechnung im Anschreiben: Sie tilgt im bestimmten Monat nur die
  // Grundmiete (die Aufrechnung gilt ihr, § 396 Abs. 1 BGB). Wird nie aus einem Rumpf gelesen.
  designatedComponent?: 'baseRent'
}

// Eine Zahlung, wie GET /api/payments sie liefert (#228): `fromDeposit` heißt, sie stammt aus einer Verrechnung der
// Kaution und ist gebunden; Betrag, Datum und Art ändert nur die Kautionsbuchung. Keine Spalte, gelesen aus dem Verweis
// der Buchung; deshalb nicht am Modell `Payment`, das die Berechnung liest.
// `fromBank`: einem Kontoumsatz zugeordnet (#188).
// `fromOffset` (#1013): eine gebundene Buchung der Aufrechnung im Anschreiben; sie ändert sich nur mit dem Versanddatum.
export type PaymentListItem = Payment & { fromDeposit?: true; fromBank?: true; fromOffset?: true }

// ---------- Ergebnis der abgeschlossenen Abrechnung als offener Posten (#763) ----------

// Woher ein Posten stammt: die Abrechnung des Objekts oder die getrennte Heizkostenabrechnung einer Anlage (Weg d).
// `supplement` (#1021): die wievielte Nachberechnung dazu (ab 1); ohne das Feld die Abrechnung selbst.
export type SettlementClaimSource =
  | { kind: 'property'; propertyId: string; period: PeriodKey; supplement?: number }
  | { kind: 'heating'; plantId: string; propertyId: string; period: PeriodKey }

// Je Mietverhältnis und aktuellem Abschluss: Nachzahlung (`dueCents` positiv) oder Guthaben (negativ), die angerechneten
// Zahlungen der Art „Abrechnung“ (Betrag mit Vorzeichen der Zahlung) und der offene Rest mit demselben Vorzeichen wie
// `dueCents`, 0 heißt beglichen. Gerechnet in server/src/settlementClaims.ts, der einen Stelle (`GET /api/settlement-claims`).
export type SettlementClaim = {
  key: string
  // Der Schlüssel ohne Mietverhältnis: der Wert für `Payment.designatedSettlement`, der diese Abrechnung bestimmt.
  designation: string
  tenancyId: string
  tenantName: string
  unitName: string
  // Endet das Mietverhältnis, steht der Tag hier; die Seite nennt ihn („ausgezogen am …“).
  tenancyEnd: string | null
  label: string
  source: SettlementClaimSource
  periodTo: string
  sentAt: string | null
  closedOn: string
  dueCents: number
  // #790: gezahlte Vorauszahlungen des Zeitraums, die die Abrechnung nicht anrechnet (angesetzt war das damals Gezahlte,
  // der Rest ging danach ein). Sie stehen dem Mieter zu und mindern den offenen Rest; fehlt ohne sie.
  laterPrepaymentCents?: number
  openCents: number
  // Umsatzsteuer (#316, S1-6b, Plan E16): je Zahlung „davon Umsatzsteuer“ mit ihrem Datum, im Verhältnis der Steuer im
  // Saldo; dazu die Steuer im Saldo (`dueVatCents`, Vorzeichen wie `dueCents`) und im offenen Rest. Nur bei einem Stand mit
  // Steuer (`charge.balance.vatCents` ungleich 0); sonst fehlen die Felder.
  payments: { paymentId: string; date: string; cents: number; vatCents?: number }[]
  dueVatCents?: number
  openVatCents?: number
  // Nummer der ausgestellten Rechnung aus dem Stand (`Statement.invoice.number`, ab S1-7); fehlt ohne Rechnung.
  invoiceNumber?: string
  // #790, vierte Durchsicht S3: Teil eines Betrags zugunsten des Mieters (`openCents` < 0), der sich mit dem heutigen
  // Rückstand im Mietkonto desselben Mietverhältnisses ausgleicht (höchstens dessen Höhe, je Mietverhältnis einmal
  // verteilt, die jüngste Abrechnung zuerst). Auszuzahlen ist nur der Rest. Fehlt ohne Rückstand oder ohne Guthaben.
  rentArrearsOffsetCents?: number
  // Eine Zahlung ist diesem Posten zugeordnet. Ein Posten lässt sich bestimmen, wenn er ein Ergebnis hat oder dies gilt
  // (Ergebnis 0 nach dem Wiederöffnen, zweite Durchsicht 1). Fehlt sonst.
  designatedPayment?: true
  // #988: Die Nachzahlung ist in Raten vereinbart (`InstallmentPlan.id`); anzumahnen ist dann nur, was an überfälligen
  // Raten offen ist (`installmentOverdueCents`), der Rest ist gestundet. Beide fehlen ohne Vereinbarung.
  installmentPlanId?: string
  installmentOverdueCents?: number
  // Was eine Zahlung zum Posten einsetzt: alles bis heute Fällige, sonst die nächste Rate (0: alles bezahlt).
  installmentSuggestedCents?: number
}

// Teile von Zahlungen der Art „Abrechnung“, die keiner abgeschlossenen Abrechnung zuzuordnen sind (die Abrechnung ist
// wieder geöffnet, liegt vor Mietfuchs oder der Mieter hat mehr gezahlt). Nur Zahlungen ohne Zuordnung: Eine zugeordnete
// zählt immer ganz bei ihrer Abrechnung.
export type UnassignedSettlementPayment = { paymentId: string; tenancyId: string; tenantName: string; unitName: string; date: string; cents: number }

// Zahlungen, die für eine Abrechnung bestimmt sind, die es (so) nicht mehr gibt: wieder geöffnet, Zeitraum gelöscht oder
// ohne Posten für dieses Mietverhältnis. Sie gelten als unbestimmt (älteste Abrechnung zuerst).
export type StaleSettlementDesignation = { paymentId: string; designatedSettlement: string }

export type SettlementClaims = { claims: SettlementClaim[]; unassigned: UnassignedSettlementPayment[]; staleDesignations: StaleSettlementDesignation[] }

// ---------- Sonstige Forderungen gegen den Mieter (#1035, #900) ----------

// Woher eine Forderung stammt: die einem Mieter zugeordnete Kleinreparatur (abgeleitet, der gerechnete Anteil) oder eine
// gespeicherte Forderung (#900): Schaden, verlorener Schlüssel, Mietrückstand aus einem anderen Programm, Sonstiges.
export type StoredClaimKind = 'damage' | 'key' | 'arrears' | 'other'
export type TenantClaimKind = 'smallRepair' | StoredClaimKind
// Eine gespeicherte Forderung (Tabelle `tenant_claims`, #900). Der Betrag ist frei (ein Abzug „neu für alt“ wird nicht
// gerechnet). `taxable`: ob Zahlungen darauf Einnahmen aus Vermietung sind (Ersatz von Kosten, die als Werbungskosten
// abgezogen werden, Vorgabe) oder nicht (reiner Schadensersatz für einen Wertverlust, der nicht beseitigt wird; Entwurf,
// Abschnitt 1); beim Mietrückstand ohne Bedeutung, auf ihn wird nichts gezahlt. `damageId`: wahlweise ein Schaden desselben Objekts (Seite „Ausstattung & Wartung“).
export type StoredTenantClaim = {
  id: string
  tenancyId: string
  kind: StoredClaimKind
  date: string
  amountCents: number
  reason: string
  damageId?: string
  taxable: boolean
  note?: string
}
// Je Forderung, gerechnet in server/src/tenantClaims.ts (der einen Stelle, GET /api/tenant-claims): Betrag, die Zahlungen
// der Art „Forderung“ mit dieser Bestimmung und der offene Rest (Betrag minus Zahlungen; unter 0 heißt zu viel gezahlt).
// `designation` ist der Wert für `Payment.designatedClaim`. Bei der Kleinreparatur ist der Betrag der Anteil des Mieters
// laut Klausel (`SmallRepairLine.tenantCents`); er kann sich nachträglich verschieben, wenn eine früher erledigte
// Reparatur desselben Jahres dazukommt.
export type TenantClaimView = {
  designation: string
  tenancyId: string
  tenantName: string
  unitName: string
  kind: TenantClaimKind
  label: string
  // Mit `dateUnreadable` (#1395) der gespeicherte Text, kein Tag; das Label nennt dann keinen
  date: string
  dateUnreadable?: true
  amountCents: number
  paidCents: number
  openCents: number
  // `fromDeposit` (#1083): die Zahlung ist eine Verrechnung mit der Kaution (gebundene Zahlung aus „Kaution führen“).
  payments: { paymentId: string; date: string; cents: number; fromDeposit?: true }[]
  // Nur bei der Kleinreparatur: die Kostenposition.
  costItemId?: string
  // Nur bei einer gespeicherten Forderung (#900): ihre Kennung, Grund, Schaden, Steuer, Notiz.
  claimId?: string
  reason?: string
  damageId?: string
  taxable?: boolean
  note?: string
  // #1250: ihre Nummer (shared/claimNumber.ts); fehlt ohne
  number?: string
  // Mietrückstand aus einem anderen Programm, seit das Objekt ein Mietkonto führt: Der Rückstand kommt aus dem Mietkonto,
  // diese Forderung zählt in keiner Summe mehr (offen 0) und steht nur noch zum Löschen da.
  superseded?: true
  // #1395: Mietrückstand aus einem anderen Programm ohne lesbaren Tag. Vielleicht enthält ihn das Mietkonto schon; bis der Tag
  // stimmt, zählt er in keiner Summe (offen 0) und nimmt keine Zahlung an. Zahlungen darauf bleiben ihm zugeordnet.
  uncounted?: true
  // #1119: ein Mietrückstand aus einem anderen Programm, der Zahlung, Raten und Verrechnung annimmt (`takesPayment` in
  // shared/claims.ts): nur mit der Angabe am Objekt und nicht abgelöst.
  payable?: true
  // Verjährung (#1071, shared/claimLimitation.ts): nur, solange etwas offen ist und die Forderung zählt.
  limitation?: ClaimLimitation
  // #1036: Die Forderung ist in Raten vereinbart (`InstallmentPlan.id`); einzufordern ist nur, was an überfälligen Raten
  // offen ist (`installmentOverdueCents`), der Rest ist gestundet. Beide fehlen ohne Vereinbarung.
  installmentPlanId?: string
  installmentOverdueCents?: number
  // Was eine Zahlung zur Forderung einsetzt, wie an der Nachzahlung.
  installmentSuggestedCents?: number
}
// Wann eine Forderung gegen den Mieter verjährt (#1071), gerechnet in shared/claimLimitation.ts. `return`: Ersatzanspruch
// wegen Veränderung oder Verschlechterung der Mietsache, sechs Monate ab Rückgabe (§ 548 Abs. 1 BGB). `regular`: drei Jahre
// ab Schluss des Jahres der Entstehung (§§ 195, 199 Abs. 1 BGB). `either`: je nachdem, ob die Forderung den Zustand der
// Wohnung betrifft; beide Daten. `returnFrom`: Beginn nach § 548 Abs. 1 Satz 2 BGB, der eingetragene Tag der Rückgabe
// (`returnBasis` `returned`), sonst das Mietende (`end`); `null` ohne beides. `regularUntil` nur bei `either`. Ohne Hemmung
// und Neubeginn (§§ 203, 204, 212 BGB), also das früheste Ende.
export type ClaimLimitation = {
  rule: 'return' | 'regular' | 'either'
  returnFrom: string | null
  returnBasis: 'returned' | 'end' | null
  returnUntil: string | null
  regularUntil: string | null
}
// Zahlungen der Art „Forderung“, deren Ziel es nicht (mehr) gibt (Position gelöscht, Zuordnung entfernt). Sie bleiben
// gebucht; die Seite bittet, sie einer Forderung zuzuordnen.
export type StaleClaimPayment = { paymentId: string; tenancyId: string; date: string; cents: number; designatedClaim: string }
// `unreadable` (#1395): Forderungen, deren gespeicherter Tag keiner ist. Sie stehen für sich, damit
// niemand ihren Tag für einen hält; wo der Tag nicht zählt, gehören sie dazu (`everyClaim`). Fehlt ohne solche.
export type TenantClaims = { claims: TenantClaimView[]; stale: StaleClaimPayment[]; unreadable?: TenantClaimView[] }

// ---------- Mietkonto / Zahlungs-Tracking ----------

// `notDue`: noch nicht Rückstand, bis zum spätesten erwarteten Eingang der Miete (#334, vorher #133: ab dem aktuellen Monat).
// `notRecorded` (#281): vor dem Beginn der Erfassung im Objekt (`ledgerStart`), weder bezahlt noch offen.
export type RentMonthStatus = 'paid' | 'partial' | 'open' | 'notDue' | 'notRecorded'

export type RentMonth = {
  month: number // 1..12
  // Nur im angebrochenen Ein- oder Auszugsmonat (#311): Tage des Mietverhältnisses im Monat und Tage
  // des Monats. Kaltmiete, Vorauszahlung und Pauschale sind dann nach Kalendertagen angesetzt.
  share?: { days: number, of: number }
  baseRentCents: number
  prepaymentCents: number
  flatRateCents: number // Pauschale (#93)
  heatingPrepaymentCents?: number // Heizvorauszahlung (Heizung PR 5), nur mit Heizstaffel
  parkingRentCents?: number // Stellplatz als eigener Posten (#829), nur mit seiner Staffel
  sollCents: number // Bruttomiete = Kaltmiete + Vorauszahlung + Heizvorauszahlung + Pauschale + Stellplatz
  // Dem Monat nach § 366 BGB zugeordnete Zahlungen mit Datum bis zum 31.12. des Jahres (#281), auch aus Vorjahren: eine
  // Dezemberzahlung für Januar zählt im Januar.
  paidCents: number
  status: RentMonthStatus
  // Offen zum 31.12. des Jahres (#281): Vorauszahlung und Heizvorauszahlung (`openPrepaymentCents`) bzw. Kaltmiete und
  // Pauschale (`openRentCents`). Die Reihenfolge der Tilgung wird so sichtbar.
  openPrepaymentCents: number
  openRentCents: number
  // Zum 31.12. offen, später gedeckt: der Tag, ab dem der Monat gedeckt ist (nur Auskunft).
  paidLaterOn?: string
  // Davon nicht mehr einzeln einforderbare Vorauszahlung (Abrechnungsreife, E5), nur wenn > 0.
  notDemandableCents?: number
  // #988: davon gestundet durch eine Ratenvereinbarung (wird erst mit einer späteren Rate fällig), nur wenn > 0. Ist alles
  // Offene gestundet, ist der Status `notDue`.
  deferredCents?: number
  // Fälligkeit (#334), nur mit Stichtag und Soll und ab 1995: Fälligkeitstag nach der Regel des Mietverhältnisses und den
  // Feiertagen am Ort (ohne Land der späteste aller Länder), spätester erwarteter Eingang (vierter Bankgeschäftstag danach)
  // und der Tag, ab dem der Monat Rückstand ist. `arrearsFrom` ist der Tag nach `creditExpectedBy`, solange die Feiertage
  // dafür geprüft sind, sonst die sichere Grenze ohne Feiertage (Entwurf E6). `notDue` gilt bis zum Tag davor.
  dueOn?: string
  creditExpectedBy?: string
  arrearsFrom?: string
  // Gedeckt erst nach dem erwarteten Eingang: der Tag der Deckung, nur Auskunft („zur Prüfung“, nie Verzug).
  paidAfterExpected?: string
  // Umsatzsteuer (#316, S1-5), nur bei einem Mietverhältnis mit Steuerstaffel: davon Umsatzsteuer im Soll, und die Steuer
  // im Gezahlten (`vatInPaid`, kumulativ je Monat und Bestandteil) mit Datum bis zum 31.12. des Jahres.
  sollVatCents?: number
  paidVatCents?: number
  // Die Zahlungen, die den Monat bis zum Stichtag tilgen (#1004), in der Reihenfolge der Tilgung; fehlt ohne Zahlung.
  paymentIds?: string[]
}

// Warum eine offene Vorauszahlung nicht mehr einzeln einforderbar ist (#281, E5; BGH VIII ZR 84/17 Rn. 53):
// `inStatement` die erteilte Abrechnung rechnet höchstens das Gezahlte an, `creditedAsPaid` sie rechnet mehr an
// (`differenceCents`), `deadlinePassed` die Abrechnungsfrist ist ohne erteilte Abrechnung abgelaufen.
export type NotDemandableReason = 'inStatement' | 'creditedAsPaid' | 'deadlinePassed'
export type NotDemandable = { reason: NotDemandableReason; label: string; cents: number; differenceCents?: number }

// Die Regel der Fälligkeit eines Mietverhältnisses für die Auskunft im Mietkonto (#334): die wirksame Regel, ob sie
// vereinbart ist (sonst gesetzlich), der feste Tag und die erste Miete bei Mietbeginn.
export type RentDueInfo = { rule: RentDueRule; agreed: boolean; day?: number; firstRentAtStart?: boolean }

export type RentLedgerRow = {
  // Nur mit Stichtag (#334).
  dueRule?: RentDueInfo
  tenancyId: string
  tenantName: string
  unitName: string
  months: RentMonth[]
  sollYearCents: number // Brutto-Soll des Jahres
  baseRentYearCents: number // davon Kaltmiete (Netto)
  prepaymentYearCents: number // davon NK-Vorauszahlung
  flatRateYearCents: number // davon Pauschale (#93)
  heatingPrepaymentYearCents?: number // davon Heizvorauszahlung (Heizung PR 5), nur mit Heizstaffel
  parkingRentYearCents?: number // davon Stellplatz als eigener Posten (#829), nur mit seiner Staffel
  paidYearCents: number // Mietzahlungen (`rent`) des Jahres, verteilt auf die Monate
  // Nachzahlungen (positiv) und ausgezahlte Guthaben (negativ) aus der Abrechnung im Jahr (#280),
  // gesondert und nicht im Soll-Ist-Vergleich der Monate.
  settlementYearCents: number
  balanceCents: number // paid − soll des ganzen Jahres: >0 Guthaben/Überzahlung
  // Soll der Monate des Jahres, die zum Stichtag Rückstand sein können (#334: ab dem Tag nach dem erwarteten Eingang),
  // ohne Stichtag das ganze Jahr.
  dueSollCents: number
  // Mahnfähiger Rückstand zum Stand der Ansicht über alle Jahre ab Beginn (#281): offene Teile fälliger Monate, ohne
  // die nicht mehr einzeln einforderbaren Vorauszahlungen (`notDemandableCents`, je Grund in `notDemandable`).
  arrearsCents: number
  notDemandableCents: number
  notDemandable: NotDemandable[]
  openMonths: number // fällige Monate des Jahres, die nicht bezahlt sind
  // Saldo zum 01.01. und zum 31.12. (#281): Mietzahlungen bis dahin − Soll aller Monate davor; positiv vorausbezahlt,
  // negativ Rückstand. Endsaldo eines Jahres = Anfangssaldo des nächsten.
  openingBalanceCents: number
  closingBalanceCents: number
  // #1599: aus Monaten vor dem Jahr gestundet (Ratenvereinbarung), kein Rückstand; steckt im Anfangssaldo. Nur > 0.
  deferredEarlierCents?: number
  // #1288, #1295: rechnerisch mehr gezahlt (jetzt oder zum Jahresbeginn), aber für einen geführten Monat ist keine Kaltmiete eingetragen,
  // auch nicht 0 € (Pauschale und Stellplatz ersetzen sie nicht). Der Saldo ist dann kein Guthaben; Anzeige, Blatt, Datei und Schnittstelle nennen ihn nicht. Fehlt sonst.
  rentUnknown?: true
  // #1295: Das Soll des Jahres ist 0, und das ist eingetragen (Kaltmiete ausdrücklich 0 €). Fehlt sonst.
  zeroRent?: true
  // Zahlungen, deren Monat laut Verwendungszweck außerhalb des Mietverhältnisses liegt (wirkt wie keine Bestimmung).
  designatedOutside?: string[]
  // #1013, Durchsicht S2: Aufrechnungen im Anschreiben, die ihren Monat nicht getilgt haben (er war beim Versand schon
  // bezahlt), je Buchung mit dem Betrag, der dort ins Leere ging.
  offsetMissed?: { month: string; cents: number }[]
  // #1119: Monate der Zeile, deren Mieten ein anderes Programm führt (Status `notRecorded`, ganz hier bezahlte `paid`), mit ihrem Soll; es steckt in
  // `sollYearCents` (die Steuer liest das vereinbarte Soll), nicht in Saldo und Rückstand. `from: null`: Im Objekt ist
  // keine Miete erfasst, dann führt Mietfuchs keinen Monat. Fehlt ohne solche Monate. Was eine hier erfasste Zahlung davon
  // tilgt, steht in `paidCents` des Monats und nicht in `sollCents`. `unclaimedCents`: im Jahr gezahlt, aber keinem Monat
  // zugeordnet; es zählt nicht im Saldo. Nur ≠ 0.
  rentElsewhere?: { from: string | null; sollCents: number; unclaimedCents?: number }
  // #1161: Monate der Zeile ab `from`, deren Miete nach dem Übergang eines verkauften oder übertragenen Objekts dem
  // Erwerber gebührt. Ihr Soll ist, was trotzdem noch hier einging, sonst 0; offen ist dort nie etwas. `unclaimedCents` wie
  // bei `rentElsewhere` (steht dort, wenn die Zeile beides hat). `whole`: Das gilt für jeden Monat des Mietverhältnisses im
  // Jahr. Fehlt ohne solche Monate.
  // `olderCents`: was Zahlungen des Jahres ab `from` ohne genannten Monat an älteren Monaten getilgt haben (§ 366 Abs. 2 BGB). Nur > 0.
  rentTransfer?: { from: string; whole?: true; unclaimedCents?: number; olderCents?: number }
  // Geführt ab (#281): Beginn des Kontos, wenn er nach dem Mietbeginn liegt. In der Regel der Monatserste der frühesten
  // erfassten Mietzahlung des Objekts; je Mietverhältnis der Folgemonat (Dauerauftrag zum Monatsende, `ledgerStartPaidOn`)
  // oder ein Monat, den eine eigene Zahlung laut Verwendungszweck nennt (`ledgerStartNamed`). Frühere Monate sind
  // nicht erfasst und weder Soll noch offen.
  ledgerStart?: string
  // Liegt die erste erfasste Mietzahlung in den letzten zehn Tagen des Vormonats von `ledgerStart` (Dauerauftrag zum
  // Monatsende, Integrationsdurchsicht 0.14): ihr Datum. Sie gilt als Miete des Monats `ledgerStart`; nennt sie ihn laut
  // Verwendungszweck, steht daneben `ledgerStartNamed` (#913).
  ledgerStartPaidOn?: string
  // `ledgerStart` ist ein Monat, den eine erfasste Mietzahlung des Mietverhältnisses laut Verwendungszweck nennt, nicht der
  // Monat der ersten erfassten Zahlung: ein Monat davor (#911) oder der Folgemonat (#913). Fehlt sonst.
  ledgerStartNamed?: true
  // `ledgerStart` ist der erste Monat, dessen Miete ganz mit der Vergütung für Hauswarttätigkeiten verrechnet ist (#915):
  // Das Konto reicht über solche Monate vor der ersten Überweisung zurück, aber nicht bis zum Mietbeginn. Fehlt sonst.
  ledgerStartOffset?: true
  // `ledgerStart` ist der Folgemonat, weil jede Mietzahlung im ersten erfassten Monat des Objekts nach der Regel zum
  // Dauerauftrag die Miete dieses Monats ist (#925), das Mietverhältnis selbst aber im ersten Monat nichts gezahlt hat:
  // das Datum der ersten Zahlung des Objekts, für den Satz an der Zeile. Fehlt sonst.
  ledgerStartObjectPaidOn?: string
  // Die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten im Jahr (#830); sie steckt schon in `paidYearCents`.
  // Fehlt ohne Vergütung.
  caretakerOffsetCents?: number
  // Umsatzsteuer (#316, S1-5), nur bei einem Mietverhältnis mit Steuerstaffel: Summen der Monate (`RentMonth`).
  sollVatCents?: number
  paidVatCents?: number
  // #890, Durchsicht M1: Monate (1..12), in denen eine Stufe „Stellplatz mit Umsatzsteuer“ an einer Einheit gilt, die nicht
  // die Art Stellplatz hat (Rückfall `parking-not-parking`), und die Steuer, die das Soll dort mit der Angabe trüge. Fehlt sonst.
  vatParkingNotParking?: { months: number[]; vatCents: number }
}

// Ein Mietverhältnis ohne Tag im Jahr, das zum 31.12. noch schuldet (#281): Sein Rückstand verschwindet nicht.
export type RentLedgerCarried = {
  tenancyId: string
  tenantName: string
  unitName: string
  end: string
  openCents: number
  notDemandableCents: number
  notDemandable: NotDemandable[]
}

// Wer vor dem Jahr auszog und mehr Miete gezahlt hat als bis zum Mietende vereinbart (#1288), bis es zurückgezahlt ist.
// Ohne durchgehend eingetragene Kaltmiete fehlt der Eintrag (`RentLedgerRow.rentUnknown`).
// `years`: die Jahre der Zahlungen, aus denen das Guthaben stammt, aufsteigend.
export type RentLedgerCredit = { tenancyId: string; tenantName: string; unitName: string; end: string; creditCents: number; years: number[] }

// #1297: geführte Monate ohne eingetragene Kaltmiete ('JJJJ-MM'); `possiblyMoreCents`: so viel kann etwa mehr offen sein, weil
// Geld aus dieser Zeit spätere Monate deckt, die sonst offen stünden. Schätzung, weder Ober- noch Untergrenze; 0 ohne Anhalt dafür. Nur Warnung: Es steht in keinem
// Rückstand, keiner Summe, keiner Erinnerung und keiner Steuer.
export type RentGapInfo = { from: string; to: string; possiblyMoreCents: number }
// `end` nur, wer vor dem Jahr auszog (dann ohne Zeile), sonst null
export type RentLedgerGap = RentGapInfo & { tenancyId: string; tenantName: string; unitName: string; end: string | null }

export type RentLedger = {
  year: number
  // Der Stichtag, mit dem gerechnet ist (#334; die Route setzt heute), damit die Oberfläche „fällig am“ und „fällig seit“
  // am selben Tag entscheidet wie der Server.
  asOf?: string
  rows: RentLedgerRow[]
  // Mietverhältnisse ohne Tag im Jahr, für die eine Zahlung aus der Abrechnung im Jahr erfasst ist
  // (#280): Nachzahlung und Guthaben kommen oft erst nach dem Auszug.
  settlementOnly: { tenancyId: string; tenantName: string; unitName: string; settlementYearCents: number }[]
  carriedOnly: RentLedgerCarried[]
  // Fehlt, wenn es keines gibt; steht in keiner Summe.
  creditOnly?: RentLedgerCredit[]
  // Nur, wo etwas mehr offen sein kann; fehlt sonst.
  rentGaps?: RentLedgerGap[]
  totals: {
    sollYearCents: number
    paidYearCents: number
    settlementYearCents: number // Zahlungen aus der Abrechnung (#280)
    openCents: number // Summe der mahnfähigen Rückstände, auch der Ausgezogenen (`carriedOnly`)
    notDemandableCents: number // Summe der nicht mehr einzeln einforderbaren Vorauszahlungen
  }
}

// Auszug des Mietkontos und Zahlungserinnerung für ein Mietverhältnis (#696, `rentStatement` in server/src/calc.ts).
// Alle Zahlen kommen aus dem Mietkonto; die Oberfläche rechnet nichts nach und setzt nur den Text darum.
// `caretakerOffset` (#830): die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten, keine erfasste Zahlung.
// `fromOffset` (#1013, Durchsicht D-S1): eine Buchung aus der Aufrechnung im Anschreiben, mit dem Zeitraum der Abrechnung.
// `rebooked` (#1532): Eine Rückgabe mit Monat hat eine spätere Miete auf diesen Monat umgebucht; an dem Tag ging nichts ein.
export type RentStatementPayment = { date: string; cents: number; paymentId: string; fromDeposit?: true; caretakerOffset?: true; fromOffset?: string; rebooked?: true }
export type RentStatementMonth = {
  month: string // 'JJJJ-MM'
  sollCents: number
  paidCents: number // getilgt laut Mietkonto (Teile mit Datum bis zum 31.12. des Jahres)
  openCents: number // Soll − getilgt, nie unter 0; ein nicht erfasster Monat 0
  status: RentMonthStatus
  dueOn?: string
  // #988: Teil des Solls, der zum Stand des Auszugs laut Ratenvereinbarung gestundet ist (wie `RentMonth.deferredCents`).
  deferredCents?: number
  // Die Teile der Tilgung für diesen Monat je Zahlung mit ihrem Tag bis zum 31.12. des Jahres; eine Rücknahme
  // (Rücklastschrift) negativ. `fromDeposit` setzt die Route an eine Zahlung aus einer Verrechnung der Kaution (#228).
  payments: RentStatementPayment[]
  // Teile derselben Tilgung aus Zahlungen nach dem 31.12. (Durchsicht S1): nur Auskunft, nicht in `paidCents`/`openCents`.
  laterPayments: RentStatementPayment[]
}
export type RentStatementOpenMonth = { month: string; dueOn?: string; openCents: number }
export type RentStatement = {
  year: number
  asOf?: string
  tenancyId: string
  tenantName: string
  unitName: string
  // Die Zeile des Mietkontos, unverändert; `null` ohne Tag des Mietverhältnisses im Jahr.
  row: RentLedgerRow | null
  months: RentStatementMonth[]
  // Die Summanden von `arrearsCents` (bzw. `openCents` eines Ausgezogenen) je Monat, über alle Jahre, aufsteigend.
  open: RentStatementOpenMonth[]
  openTotalCents: number
  // #1297: Kaltmiete fehlt für einen Teil der Zeit, auch ohne `possiblyMoreCents`; der Rückstand ist dann unsicher. Fehlt sonst.
  rentGap?: RentGapInfo
  // #1140, „Stand des Mietverhältnisses“: was dasselbe Konto außer dem Rückstand sagt, auch ohne Zeile im Jahr (vor dem Jahr
  // ausgezogen): nicht mehr einzeln einforderbar, laut Ratenvereinbarung gestundet, Endsaldo zum 31.12. (positiv: mehr gezahlt
  // als Soll). `null`: kein geführtes Konto, dann ist auch „kein Rückstand“ keine Auskunft.
  // `notDemandable` (#1213): derselbe Betrag je Grund wie in `row`, auch ohne sie; `inStatement` steckt schon im Saldo einer
  // Abrechnung und darf neben ihr nicht noch einmal stehen.
  account: { notDemandableCents: number; notDemandable?: NotDemandable[]; deferredCents: number; closingBalanceCents: number; rentUnknown?: true } | null
  // #1140, was dasselbe Blatt über die Erfassung sagt, auch ohne geführtes Konto. Gezählt sind wie im Konto Buchungen bis zum
  // 31.12. des Jahres.
  recording: {
    rentRecorded: boolean // eine Mietzahlung im Objekt; ohne sie zählt nur das gezeigte Jahr, und offen ist, was niemand erfasst hat
    from: string | null // erster geführter Monat, wenn er nach dem Mietbeginn liegt ('JJJJ-MM'); sonst und ohne Konto `null`
    rentReceivedCents: number // alle Mietzahlungen dieses Mietverhältnisses, auch vor seinem Beginn
    afterAsOf: boolean // darunter eine mit einem Tag nach dem Stichtag
    prepaid: { month: string; cents: number }[] // je Monat nach dem des Stichtags, was dafür schon gezahlt ist
  }
}
// Antwort von `GET /api/rentledger/:year/statement/:tenancyId`: der Auszug des Jahres und, für die Zahlungserinnerung,
// die offenen Monate aus der Ansicht des laufenden Jahres (nur sie zählt jede Zahlung bis heute).
export type RentStatementView = {
  statement: RentStatement
  // #1140: der Teil von `row.paidYearCents`, der aus einer Verrechnung der Kaution stammt.
  depositRentCents: number
  // `arrearsOffset` (Integrationsdurchsicht 0.21 S1): Teil von `totalCents`, der sich mit nachgezahlten Vorauszahlungen aus
  // Abrechnungen ausgleicht (`SettlementClaim.rentArrearsOffsetCents` der Posten des Mieters, `labels` ihre Bezeichnungen);
  // die Erinnerung verrechnet ihn und fordert `remainingCents`. `creditCents`: das ganze offene Guthaben dieser Posten
  // (Durchsicht S-a), mindestens `cents`. Fehlt ohne Ausgleich.
  reminder: { asOf: string; open: RentStatementOpenMonth[]; totalCents: number; rentGap?: RentGapInfo; arrearsOffset?: { cents: number; labels: string[]; remainingCents: number; creditCents: number } }
}

// „Monate als bezahlt erfassen“ (#608, server/src/markPaid.ts): je offenem Monat bis `through` eine Mietzahlung
// über den offenen Rest, für den Monat laut Verwendungszweck, am Fälligkeitstag. Die Vorschau trägt eine Marke; angelegt
// wird nur mit ihr.
export type MarkPaidPayment = {
  tenancyId: string
  tenantName: string
  unitName: string
  month: string // 'JJJJ-MM', zugleich der Monat laut Verwendungszweck
  date: string // 'JJJJ-MM-TT'
  amountCents: number
}
// Ein geplanter Monat, der nach der Nachprüfung (Mietkonto mit den neuen Zahlungen) nicht bezahlt ist.
export type MarkPaidUnresolved = { tenancyId: string; tenantName: string; unitName: string; month: string; status: RentMonthStatus; openCents: number }
// Ein Mietverhältnis, bei dem die neuen Zahlungen außerhalb der geplanten Monate etwas ändern, im Jahr der Ansicht oder
// einem späteren bis heute (`year`). `recordingStart`: Das Konto beginnt mit der frühesten erfassten Mietzahlung des
// Objekts (je Mietverhältnis verschoben durch den Dauerauftrag zum Monatsende, auch mit genanntem Folgemonat, #913, oder
// einen genannten Monat davor, #911),
// rückwirkende Zahlungen lassen bisher nicht erfasste Monate zählen. `shifted`: Zahlungen tilgen danach andere
// Monate (§ 366 BGB), ein Monat steht schlechter oder ein späterer ist besser gedeckt (Geld wandert in die Zukunft).
// `earlierBookings`: Ein Monat ist weniger getilgt und der Rückstand steigt, weil Buchungen vor dem bisherigen Beginn (etwa
// eine Rückzahlung an den Mieter) jetzt im Konto stehen (#918).
// `beforeCents`/`afterCents`: der Rückstand (`arrearsCents`) in diesem Jahr vorher und nachher.
export type MarkPaidAffectedReason = 'recordingStart' | 'shifted' | 'earlierBookings'
export type MarkPaidAffected = { tenancyId: string; tenantName: string; unitName: string; year: number; reason: MarkPaidAffectedReason; beforeCents: number; afterCents: number }
// Ein Monat bis „Bis Monat“, den erst eine spätere Zahlung getilgt hat (§ 366 Abs. 2 BGB, #888): Der Plan lässt ihn aus,
// außer die Anfrage trägt `includePaidLater` (die Miete wurde damals bezahlt, nur nicht erfasst).
export type MarkPaidLater = { tenancyId: string; month: string }
export type MarkPaidPlan = {
  payments: MarkPaidPayment[]
  totalCents: number
  unresolved: MarkPaidUnresolved[]
  othersAffected: MarkPaidAffected[]
  paidLater: MarkPaidLater[]
  token: string
}

export type MeterType = 'kaltwasser' | 'warmwasser' | 'strom' | 'waerme' | 'hkv' | 'sonstig'

// Die Skala eines Heizkostenverteilers (Heizung PR 12, Entwurf 8.1): Einheitsskala, der Ablesewert zählt
// mal dem Bewertungsfaktor des Heizkörpers; Produktskala, der Faktor ist eingerechnet.
export type HcaScale = 'unit' | 'product'

export type Meter = {
  id: string
  // Eigens und nicht über die Wohnung: Ein Hauptzähler hat keine.
  propertyId: string
  name: string
  unitId: string | null // null = Hauptzähler (ganzes Objekt)
  type: MeterType
  meterNumber?: string
  // Marktlokation (#1263), nur beim Strom: gehört zur Verbrauchsstelle und bleibt beim Zählerwechsel (shared/marketLocation.ts)
  marketLocation?: string | null
  // Zwei Zählwerke, HT und NT (#1023), nur beim Strom; fehlt bei einem Tarif (shared/tariffs.ts)
  twoTariffs?: boolean
  unit: string // Maßeinheit, z. B. m³
  // Zähler der Heizanlage selbst (Heizung PR 4): ohne Wohnung, mit seiner Rolle (Versorgungszähler,
  // Wärmezähler am Warmwasserspeicher, Gesamtwärmezähler). Ohne Anlage keine Rolle.
  heatingPlantId?: string | null
  heatingRole?: HeatingRole | null
  // Fernablesbar und eingebaut am (§ 5 Abs. 2, 3 HeizkostenV, Entwurf 3.13). Fehlt die Angabe, ist
  // sie unbekannt.
  remoteReadable?: boolean | null
  installedOn?: string | null // 'YYYY-MM-DD'
  // Nur beim Heizkostenverteiler (Heizung PR 12): Skala und Bewertungsfaktor des Heizkörpers.
  hcaScale?: HcaScale | null
  ratingFactor?: number | null
  // Bis zu welchem Jahr der Zähler geeicht ist (Heizung PR 21, #98): Die Eichfrist endet mit dem Ende
  // dieses Jahres (§ 34 Abs. 2 MessEV). Fehlt die Angabe, ist sie nicht eingetragen. Nie bei `hkv`, denn
  // Heizkostenverteiler sind nicht eichpflichtig (Entwurf 3.12, Z-B10).
  calibratedUntil?: number | null
  // Was ein Zähler ohne Wohnung misst (#98): `property` (fehlend, das bisherige Verhalten) ist der Hauptzähler des
  // Objekts, `common` ein Zähler, der nur einen Teil des Hauses misst (Allgemeinstrom, der Zähler einer WG-Wohnung).
  // Gibt es nur bei `unitId: null` und wird nur als `common` gespeichert; `common` zählt nie als Hauptzähler.
  scope?: 'property' | 'common'
}

// Bericht „Verbrauch je Wohnung“ (#1147), `GET /api/unit-consumption/:period`: je Wohnung und Zählerart der Verbrauch im
// Abrechnungszeitraum und im Zeitraum davor (server/src/unitConsumption.ts). Der Name des Zählers steht bei jeder Lücke.
export type ConsumptionProblem = { kind: 'negative' | 'replacement' | 'sameDay' | 'future'; meter: string }
export type ConsumptionValue = {
  // null: An keinem Tag gemessen. Sonst, was die Ablesungen hergeben; nie auf den Zeitraum hochgerechnet
  value: number | null
  // An wie vielen Tagen jede Messstelle gemessen hat, und wie lang der Zeitraum ist
  coveredDays: number
  periodDays: number
  // Gemessen über den ganzen Zeitraum (mit dem Spielraum am Rand, den auch das Cockpit lässt) und ohne Widerspruch: Nur dann
  // taugt der Wert für einen Vergleich
  full: boolean
  gaps: { meter: string; from: string; to: string }[]
  // Zähler ohne einen gemessenen Tag; `last` die jüngste Ablesung, `readings` wie viele es überhaupt gibt
  unread: { meter: string; last: string | null; readings: number }[]
  // Tage am Rand ohne Ablesung, im Spielraum
  slack: { from: string; to: string }[]
  // Der Stand an einer Grenze des Zeitraums ist zwischen zwei Ablesungen tagesanteilig gerechnet
  interpolated: { day: string; before: string; after: string }[]
  // Geschätzte Stände, aus denen der Wert entsteht
  estimated: string[]
  problems: ConsumptionProblem[]
}
export type UnitConsumptionTenant = {
  tenancyId: string; tenantName: string; from: string; to: string
  value: number | null
  // An jedem Wechsel dieser Zeit liegt eine Ablesung; sonst ist tagesanteilig geteilt
  measured: boolean
}
export type MeterExchange = { day: string; gap: boolean }
export type UnitConsumptionRow = {
  key: string
  // `house` Hauptzähler, `common` ein Teil des Hauses, `plant` die Heizanlage
  place: 'unit' | 'house' | 'common' | 'plant'
  unitId: string | null
  type: MeterType
  meters: { id: string; name: string }[]
  // Leer, wo keine angegeben ist; beim Heizkostenverteiler `rated`: mit dem Bewertungsfaktor malgenommen
  unit: string
  rated: boolean
  // Ein Gerät mit eigener Zeile, das getauscht wurde oder ein anderes ersetzt (als eigener Zähler angelegt): der Tag des Tauschs;
  // mit `gap` seine letzte bzw. erste Ablesung, wenn zwischen beiden Geräten einige Tage fehlen
  replacedOn: MeterExchange | null
  replacesSince: MeterExchange | null
  current: ConsumptionValue
  previous: ConsumptionValue
  // Wer im Zeitraum dort wohnte, mit seinem Teil
  tenants: UnitConsumptionTenant[]
}
export type UnitConsumptionReport = { period: BillingPeriod; previous: BillingPeriod; rows: UnitConsumptionRow[] }

// Bezugszähler und verteilter Rest einer Position nach Verbrauch (#98, Entwurf 2026-11-04-virtuelle-zaehler-design.md).
export type MeterRestKey = 'area' | 'persons' | 'units'
export type MeterRestTarget = 'landlord' | 'selfUse' | 'excluded' | { key: MeterRestKey | 'direct'; unitIds: string[] }
export type MeterRest = {
  // null: der Hauptzähler der Sparte (`unitId: null`, `scope: 'property'`).
  referenceMeterId: string | null
  // Zähler von Einheiten hinter dem Bezugszähler; null nur beim Hauptzähler (alle Zähler von Einheiten des Objekts).
  behindMeterIds: string[] | null
  // Wie der Rest verteilt wird; 'meter' im Verhältnis der Zähler, 'landlord' abziehbar, 'selfUse' Eigenanteil,
  // 'standard' wie ohne Angabe („tragen Sie (wie bisher)“, #116): ganz gemessen nach den Zählern, sonst beim Vermieter
  // oder als Eigenanteil nach den Regeln von #116. Die Oberfläche speichert es, sobald ein Zwischenzähler dazukommt.
  key: MeterRestKey | 'meter' | 'landlord' | 'selfUse' | 'standard'
  // Empfänger des Rests; null: die Verteilbasis der Position.
  unitIds: string[] | null
  // Zwischenzähler ohne Wohnung (`scope: 'common'`) hinter dem Bezugszähler.
  subMeters: { meterId: string; target: MeterRestTarget }[]
}

export type Reading = {
  id: string
  meterId: string
  date: string
  value: number
  replacement?: boolean // Zählerwechsel: value = Startstand des neuen Geräts
  oldEndValue?: number // Endstand des alten Geräts
  // Zähler mit zwei Tarifen (#1023): der Teil NT von `value` und `oldEndValue`, die dann die Summe HT + NT sind
  lowValue?: number
  oldEndLowValue?: number
  note?: string
  // Bei einer Ablesung aus dem Mieterwechsel (#150) die Grenze, zu der sie gehört: der letzte Tag des
  // bisherigen Nutzers (Heizung PR 10). Fehlt bei allen übrigen Ablesungen.
  interimFor?: string
  // Geschätzte Ablesung (#98): Der Stand ist nicht abgelesen, sondern geschätzt, mit Begründung (Pflicht). Eine
  // Angabe, keine andere Rechnung: Mietfuchs rechnet mit dem Stand wie mit einem abgelesenen und nennt die
  // Schätzung auf der Zähler-Seite und beim Verbrauch des Mieters. Fehlt die Angabe, ist der Stand abgelesen.
  estimated?: boolean
  estimateReason?: string
}

// `devices` (#801, Entwurf 2026-12-04-wartung-design.md, 7): nach Anzahl der Geräte einer Art je Wohnung, zeitanteilig in
// Gerätetagen aus der Ausstattung (`CostItem.deviceKind`).
export type CostKey = 'area' | 'persons' | 'units' | 'direct' | 'meter' | 'custom' | 'external' | 'amounts' | 'heatingSystem' | 'devices'

// Der Maßstab einer Gemeinschaft (#94): Miteigentumsanteile, Fläche oder Einheiten.
export type ExternalMeasure = 'mea' | 'area' | 'units'

// Die Angaben aus der Abrechnung der Gemeinschaft zu einer Kostenart: Summe des Maßstabs in der
// Anlage und Gesamtkosten. Sie stehen neben dem Betrag der Kostenposition, der der eigene Anteil
// ist, und dienen dem Rechenweg auf der Abrechnung und der Plausibilitätsprüfung.
export type ExternalBasis = {
  measure: ExternalMeasure
  total: number
  totalCents: number
}

// Teil der Heizkosten (#208, Entwurf 5.3, A1): Brennstoff/Energie, Betrieb, Messdienst. Mit PR 3
// bietet die Oberfläche nur „Brennstoff/Energie“ an; der Vorschlag nach § 560 BGB im Rumpf rechnet
// Brennstoff nach Gradtagen hoch. Pflicht wird die Angabe mit der eigenen Heizkostenabrechnung.
export type HeatingPart = 'fuel' | 'operating' | 'metering'

// Wie aus einer aufgeteilten Rechnung ihre Teile entstehen (#455): heute nur nach Tagen je Abrechnungszeitraum (#208).
// Weitere Regeln (#95, #141, #262, #292) kommen in 1.x als zusätzliche Werte dazu.
export type SourceRule = 'days'

// Kleinreparaturklausel am Mietverhältnis (#982, Entwurf docs/superpowers/specs/2026-12-18-kleinreparatur-design.md):
// Grenze je Reparatur und Jahresgrenze, so wie sie im Vertrag stehen. Die Jahresgrenze als Betrag (`yearCents`), als
// Anteil der Jahresmiete (`yearPercentTenths` in Zehntelprozent, 80 = 8 %, mit `yearBasis`: `cold` Nettokaltmiete,
// `gross` Miete samt Vorauszahlungen) oder beides (dann gilt der kleinere Wert). Ohne beides ist die Klausel unwirksam
// (BGH, Urteil vom 07.06.1989, VIII ZR 91/88), gespeichert wird sie trotzdem.
export type SmallRepairYearBasis = 'cold' | 'gross'
export type SmallRepairClause = {
  perRepairCents: number
  yearCents?: number
  yearPercentTenths?: number
  yearBasis?: SmallRepairYearBasis
}
// Zuordnung einer Reparatur an den Mieter (#982): Mietverhältnis und Tag der Reparatur (bestimmt das Jahr der
// Jahresgrenze). Was der Mieter zahlt, ist seit #1035 eine Zahlung der Art „Forderung“ im Mietkonto mit der Bestimmung
// `kleinreparatur:<Position>`; Tag und Betrag der Zahlung standen bis Schritt 0156 hier (`paidOn`, `paidCents`).
export type SmallRepairAssignment = {
  tenancyId: string
  repairedOn: string
}
// Vorwegabzug für Gewerbeeinheiten (#1015, shared/commercialShare.ts): ein fester Betrag in Cent (mit dem Vorzeichen der
// Position) oder ein Anteil in Hundertstel Prozent (2.500 = 25 %), der vorweg auf die Einheiten entfällt, die im Zeitraum
// als Gewerbe gewählt sind.
export type CommercialShare =
  | { mode: 'amount'; amountCents: number }
  | { mode: 'percent'; basisPoints: number }

export type CostItem = {
  id: string
  propertyId: string
  // Der Abrechnungszeitraum (#208), dem die Position ganz gehört.
  period: PeriodKey
  // Der Leistungszeitraum der Rechnung (#208, Entwurf 3.4): beide oder keines, je 'JJJJ-MM-TT' mit
  // inklusiven Grenzen. Eine kalte Rechnung über zwei Abrechnungszeiträume ist in je eine Position
  // aufgeteilt; jeder Teil trägt den ganzen Leistungszeitraum der Rechnung, sein Betrag ist der
  // Anteil seines Zeitraums.
  serviceFrom?: string
  serviceTo?: string
  // Das Jahr der Zahlung für die Steuer (#208, Entwurf 3.10). Fehlt es, liegt der Zeitraum der
  // Position in einem Kalenderjahr, und es ist dieses. Ein Zahlungsdatum (`paidOn`) geht vor, siehe server/src/CLAUDE.md
  // („Dem Abflussprinzip folgen die Werbungskosten nur mit Zahlungsdatum“).
  taxYear?: number
  // Das Zahlungsdatum für die Steuer (#255, PR 3), 'JJJJ-MM-TT': der Tag, an dem die ganze Position bezahlt (bei
  // einer Gutschrift: erstattet) wurde, § 11 Abs. 2 EStG. Geht dem Jahr der Zahlung und dem Abrechnungsjahr vor
  // (server/src/outflow.ts); fehlt es, gilt die Regel ohne Datum. Nicht an einem Abzug beim Betriebsstrom und nicht
  // bei „laut Gemeinschaftsabrechnung“ (shared/paidOn.ts). Die Abrechnung liest es nie.
  paidOn?: string
  // Nur bei der Kostenart „Heizung und Warmwasser“ (#208, A1).
  heatingPart?: HeatingPart
  // Wohin die Position bei der eigenen Heizkostenabrechnung gehört (Heizung PR 10, Entwurf 5.3):
  // Heizung und Warmwasser zusammen, nur Heizung oder nur Warmwasser. Pflicht beim Schlüssel
  // `heatingSystem`; bei freien Schlüsseln heißt „nur Heizung“, dass beim Mieterwechsel die Gradtage
  // gelten (§ 9b Abs. 2, A2, B7). Nur bei der Kostenart „Heizung und Warmwasser“. Wie `heatingPart`
  // (PR 3): fehlt, wenn nicht gesetzt.
  heatingTarget?: HeatingTarget
  category: string
  description: string
  vendor?: string
  amountCents: number
  key: CostKey
  // null = beim Schlüsselwechsel bewusst zurückgesetzt (siehe saveItem in Kosten.tsx)
  directUnitId?: string | null
  meterType?: MeterType | null
  // Vereinbarter Schlüssel: Wohnungs-ID → Prozentanteil. Die Anteile gelten absolut;
  // summieren sie unter 100 %, bleibt der Rest beim Vermieter.
  customShares?: Record<string, number> | null
  // Nur diese Wohnungen bilden die Verteilbasis (#94); fehlend oder null heißt alle.
  participantUnitIds?: string[] | null
  // Schlüssel „laut Gemeinschaftsabrechnung“ (#94).
  externalBasis?: ExternalBasis | null
  // Schlüssel „Einzelbeträge je Mietverhältnis“ (#94): Mietverhältnis-ID → Betrag in Cent, etwa
  // aus der Abrechnung eines Messdienstes.
  tenancyAmounts?: Record<string, number> | null
  // Umsatzsteuer (#316, S1-6d): die Steuer im Einzelbetrag je Mietverhältnis laut Messdienst (Spezifikation 6.5), nur für
  // Mietverhältnisse aus `tenancyAmounts`, höchstens deren Betrag. Ohne Eintrag gilt `inputVatCents` der Position,
  // verteilt nach den Beträgen.
  tenancyAmountsVat?: Record<string, number> | null
  // Dazu die Beträge selbstgenutzter Wohnungen (#104): Wohnungs-ID → Betrag in Cent. Sie sind der
  // Eigenanteil des Vermieters und in der Steuer privat.
  selfAmounts?: Record<string, number> | null
  // Sammelbetrag des Messdienstes (#704): Die Einzelbeträge enthalten neben Heizung und Warmwasser auch Kaltwasser und
  // Abwasser, weil der Messdienst alles in einem Betrag je Nutzer abrechnet. Nur bei der Kostenart „Heizung und
  // Warmwasser“ mit dem Schlüssel `amounts`; fehlt, wenn nicht gesetzt. Ändert nur Bezeichnung und Hinweise, nie eine
  // Zahl (`categoryLabelOf` in shared/includesWater.ts).
  includesWater?: boolean
  // Die Umlagevereinbarung je Mietverhältnis (#258, Entwurf Entscheidung 1): Mietverhältnis-Kennungen derselben
  // Position. `notAgreedTenancyIds`: Der Mietvertrag legt diese Position nicht um, ihr Anteil bleibt beim
  // Vermieter. `namedTenancyIds`: Der Vertrag nennt die Position ausdrücklich (bestätigt, bei „Sonstige“).
  // Fehlen beide, rechnet Mietfuchs wie ohne Angabe. Nicht bei Heizung, nicht umlagefähig und Rücklage.
  notAgreedTenancyIds?: string[] | null
  namedTenancyIds?: string[] | null
  // Vom Mieter als Hauswart erledigt (#830, Durchsicht M2): Nur eine so markierte Position befreit einen Mieter mit
  // passender Hauswarttätigkeit (`Tenancy.caretakerTasks`). Ein Gebührenbescheid oder eine Firma für andere Arbeiten
  // derselben Kostenart befreit ihn nicht. Fehlend heißt nicht markiert.
  doneByCaretaker?: true
  // Kleinreparatur (#982): Die Reparatur ist dem Mieter im Rahmen seiner Kleinreparaturklausel zugeordnet. Was er davon
  // trägt, rechnet shared/smallRepair.ts aus Klausel, Betrag und den übrigen Reparaturen des Jahres. Fehlend heißt nicht
  // zugeordnet.
  smallRepair?: SmallRepairAssignment
  // Bezugszähler und verteilter Rest (#98), nur beim Schlüssel `meter`; fehlend heißt wie bisher.
  meterRest?: MeterRest | null
  // Wie der Zähler einer Wohnung auf ihre Zimmer geht (#573), nur beim Schlüssel `meter`; fehlend heißt `area`.
  roomSplit?: 'area' | 'persons'
  // Schlüssel „nach Anzahl der Geräte“ (#801, Entwurf 7.1): die Art der Geräte, Pflicht genau beim Schlüssel `devices`
  // (Tabelle `cost_item_device`); fehlt sonst.
  deviceKind?: EquipmentKind
  // Mietverhältnisse, deren Vertrag die Verteilung nach Anzahl der Geräte vorsieht (#801, Entwurf 7.2, Tabelle
  // `cost_item_key_agreed`), nur beim Schlüssel `devices`. Fehlt ein Mietverhältnis, warnt die Berechnung mit dem
  // Betrag, den es kürzen könnte (`devices.key-unconfirmed`); fehlend heißt keine Angabe.
  keyAgreedTenancyIds?: string[] | null
  // Vorwegabzug für Gewerbeeinheiten (#1015, Tabelle `cost_item_commercial_share`), nur bei den Schlüsseln aus
  // `COMMERCIAL_SHARE_KEYS`; fehlend heißt kein Vorwegabzug, und alles rechnet wie vorher.
  commercialShare?: CommercialShare
  labor35aCents?: number // Lohnanteil nach §35a EStG
  // Art dieser Arbeitskosten (#698), siehe `Labor35aKind`. Fehlend heißt nicht angegeben; ohne Lohnanteil ohne Wirkung.
  labor35aKind?: Labor35aKind
  invoiceFile?: string
  // Die Heizanlage, zu der die Position gehört (Heizung PR 4), nur bei der Kostenart „Heizung und
  // Warmwasser“. Fehlt sie bei einer neuen Position, setzt der Server die einzige Anlage des Objekts.
  heatingPlantId?: string | null
  // Die Lieferung, deren Rechnung die Position ist (Heizung PR 7, Entwurf 5.4, G-C4): Abschläge,
  // Schlussrechnung und Gutschrift zeigen auf dieselbe Lieferung und werden im selben Verhältnis
  // abgegrenzt. Nur bei der Kostenart „Heizung und Warmwasser“ einer Anlage mit freien Schlüsseln.
  fuelDeliveryId?: string | null
  // Betriebsstrom der Heizung (Heizung PR 15): siehe `OperatingPower`. `operatingPowerItemId` nur am
  // Abzug: die Betriebsstrom-Position, zu der er gehört. `operatingPowerBasis` (P-W1): die Grundlage
  // der Schätzung, Zeile für Zeile, an Betriebsstrom und Abzug; bestreitet ein Mieter den Betrag, muss
  // der Vermieter sie darlegen (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Leitsatz c).
  operatingPower?: OperatingPower
  operatingPowerItemId?: string
  operatingPowerBasis?: string
  // Nur am Abzug: die Stromrechnung („Beleuchtung/Allgemeinstrom“), aus der er gerechnet wurde
  // (Durchsicht von #252, G-K3). Sie lässt sich nicht löschen, solange Abzüge auf sie zeigen.
  operatingPowerGeneralId?: string
  // #270: Nur am Abzug ohne Verweis auf eine Heizposition. `true`: dem Messdienst als Betriebsstrom gemeldet, `false`:
  // nicht gemeldet, der Vermieter trägt ihn selbst. Fehlt die Angabe, gilt er als gemeldet, wo im Zeitraum eine Anlage
  // mit Messdienst heizt (`deductionReported` in shared/operatingPower.ts).
  operatingPowerReported?: boolean
  // Die aufgeteilte Rechnung, zu der dieser Teil gehört (#455, `cost_sources`): Alle Teile einer Rechnung tragen
  // dieselbe Kennung. Fehlt sie, ist die Position keine aufgeteilte Rechnung oder ein alter Teil ohne eindeutige
  // Zuordnung. Gesetzt wird sie nur von den Schreibwegen der Teile im Server, nie aus dem Rumpf einer Anfrage.
  sourceId?: string
  // Größeren Erhaltungsaufwand für die Steuer verteilen (§ 82b EStDV, #262): auf 2 bis 5 Jahre ab dem Jahr des
  // Abflusses. Fehlt es, wird nicht verteilt. Nur, wo `allowsSpread` gilt (shared/spread.ts: „Nicht umlagefähig“ oder
  // „Entnahme Erhaltungsrücklage“, Betrag über 0, kein Abzug beim Betriebsstrom); alle Teile einer Quelle tragen
  // dieselbe Wahl (`syncSourceSpread` in server/src/db/repository.ts). Die Abrechnung liest es nie.
  spreadYears?: SpreadYears
  // Umsatzsteuer (#316, Stufe 1): die im Betrag enthaltene Steuer in Cent (`null` oder fehlend: nicht angegeben, 0:
  // keine), wahlweise je Satz (Summe der Steuer = `inputVatCents`), und das Rechnungsdatum (Satz der Knöpfe, E25).
  inputVatCents?: number | null
  inputVatByRate?: VatByRate[] | null
  invoiceDate?: string | null
  // Notiz des Vermieters (Discussion #703): Herleitung, Aufteilung, „wie wird das nächstes Jahr gebucht?“. Höchstens
  // `COST_NOTE_MAX` Zeichen (shared/costItem.ts), getrimmt; fehlt, wenn keine eingetragen ist (im Rumpf leert `null`).
  // Kommt mit der Übernahme ins Folgejahr mit und steht in jedem Teil einer aufgeteilten Rechnung. Keine Rechnung liest
  // sie: nicht in Abrechnung, Anschreiben, eingefrorenem Stand, Export oder Steuer (api-kosten-notiz.test.ts).
  note?: string
}

// Die Jahre einer Verteilung nach § 82b EStDV (#262). „1 Jahr“ ist keine Verteilung und hat keinen eigenen Wert.
export type SpreadYears = 2 | 3 | 4 | 5

// Ein Teil einer aufgeteilten Rechnung in der Vorschau (#208, Entwurf 3.4). `needsTaxYear`: Der
// Zeitraum reicht über zwei Kalenderjahre, das Jahr der Zahlung ist dort Pflicht. `closed`: Die
// Abrechnung des Zeitraums ist abgeschlossen; gespeichert wird dann nicht (409).
export type SplitPreviewPart = {
  period: PeriodKey
  label: string
  days: number
  amountCents: number
  labor35aCents: number | null
  description: string
  needsTaxYear: boolean
  closed: boolean
  // Die Kalenderjahre von Beginn und Ende des Zeitraums dieses Teils (#255 PR 3, Durchsicht M1): Mit ihnen fragt das
  // Formular nach dem Zahlungsdatum wie der Server (`splitPaidOnQuestions` in shared/paidOn.ts).
  startYear: number
  endYear: number
}

// Die Vorschau eines Wechsels des Abrechnungszeitraums (#208, Entwurf 3.6). `blocked`: Gründe, aus
// denen nicht gewechselt wird (abgeschlossene Abrechnungen). `moves`: kalte Rechnungen mit
// Leistungszeitraum, die nach Tagen auf die neuen Zeiträume aufgeteilt werden oder in einen
// anderen wandern. `groups`: Positionen ohne Leistungszeitraum und Heizkosten je bisherigem
// Zeitraum, die der Vermieter zuordnet. `overrides`: Jahreskorrekturen, die neu erfasst werden,
// je Mietverhältnis mit den Zeiträumen, für die gefragt wird. `assessments`: Belegauswertungen,
// deren gewählter Zeitraum entfällt.
export type PeriodChangePreview = {
  rules: PeriodRules
  periods: { key: PeriodKey; label: string; short: boolean }[]
  newShort: { key: PeriodKey; label: string }[]
  blocked: string[]
  // `mergedInto` (#455): Das Ergebnis kommt zum stehenden Teil derselben Rechnung im Zeitraum (seine Beschreibung),
  // statt dort eine zweite Zeile anzulegen. `mergeDependsOnYear`: Die Vorschau fragt in diesem Zeitraum ein Jahr der
  // Zahlung, und zusammengefasst wird nur mit den vorbelegten Jahren (bei verschiedenen bleibt es eine eigene Zeile).
  // `mergeWithYear` (#471), der umgekehrte Fall: Mit den vorbelegten Jahren bleibt der Anteil eine eigene Zeile, mit dem
  // Jahr `year` für beide käme er zur Zeile `into` (die dann `renamedTo` hieße). `renamedTo` (#471): Der Quelle bleibt eine Zeile, die die ganze
  // Rechnung trägt; sie verliert den Zusatz „(anteilig …)“ und heißt danach so. `mergedAs` (Befund 3 zu #455): der Name
  // der Zeile `mergedInto` nach dem Zusammenfassen, wenn ihr Zusatz „(anteilig …)“ danach eine längere Spanne nennt (nicht
  // neben `renamedTo`, das ihn ganz streicht); ebenso `mergeWithYear.mergedAs` für das Zusammenfassen mit dem Jahr `year`.
  // `taxShift` (#478, E3): Wechselt mit den vorbelegten Jahren Geld der Rechnung das Steuerjahr (nur Teile ohne Datum
  // und ohne Jahr), der Satz dazu mit Betrag, altem und neuem Jahr.
  moves: {
    // `note` (#982): Die Position wird nicht geteilt, sondern ganz verschoben (Kleinreparatur); der Satz dazu ersetzt den
    // zum Teilen nach Tagen.
    costItemId: string; description: string; amountCents: number; renamedTo?: string; taxShift?: string; note?: string
    parts: { period: PeriodKey; label: string; amountCents: number; mergedInto?: string; mergedAs?: string; mergeDependsOnYear?: true; mergeWithYear?: { into: string; year: number; renamedTo?: string; mergedAs?: string } }[]
  }[]
  // Je bisherigem Zeitraum eine Gruppe für kalte Kosten und eine für Heizkosten (Laienprobe B2);
  // geantwortet wird unter `id`. Kalte Kosten ohne Leistungszeitraum lassen sich nach Tagen auf die
  // neuen Zeiträume aufteilen (`split`, Antwort 'split', Vorgabe): Die Rechnung stand im bisherigen
  // Zeitraum und gilt als dessen Kosten (Leistungsprinzip, Entwurf 3.4). Heizkosten teilt Mietfuchs
  // nie nach Tagen (VIII ZR 156/11); dort wählt der Vermieter, und die Oberfläche warnt mit Betrag.
  groups: {
    id: string
    from: PeriodKey
    fromLabel: string
    heating: boolean
    // Einzelbeträge (#454): wie Heizkosten nie nach Tagen geteilt, der Vermieter wählt den Zeitraum.
    individualAmounts?: true
    items: { costItemId: string; description: string; amountCents: number }[]
    options: { key: PeriodKey; label: string }[]
    // `notes` (Review der Laienprobe, Runde 1): warum das Aufteilen nicht vorbelegt ist (gebuchte
    // Belegzeilen, anderes Jahr der Zahlung) und wie viel Euro es zwischen Steuerjahren verschöbe.
    split: { range: string; items: { costItemId: string; parts: { period: PeriodKey; label: string; amountCents: number }[] }[]; notes: string[] } | null
    // Je Ziel „ganz nach …“, das Werbungskosten in ein anderes Jahr der Zahlung verschöbe, der Satz dazu.
    taxShifts: { key: PeriodKey; text: string }[]
    suggested: string
  }[]
  // Fristen und Ergebnisse der Zeiträume, die der Wechsel verändert und die schon begonnen haben
  // (Laienprobe B3). Bei abgelaufener Frist ist eine Nachforderung ausgeschlossen (§ 556 Abs. 3 S. 3 BGB).
  effects: PeriodEffect[]
  overrides: { tenancyId: string; tenantName: string; from: { key: PeriodKey; label: string; cents: number }[]; ask: { period: PeriodKey; label: string; months: string }[] }[]
  assessments: { assessmentId: string; file: string; from: PeriodKey; to: PeriodKey; toLabel: string }[]
  // Integrationsdurchsicht zu #415: je Zeitraum, dessen eigene Anschreiben je Mieter entfallen, ein Satz. Optional,
  // weil ein älterer Server ihn nicht kennt.
  letters?: string[]
  // Das Jahr der Zahlung (Entwurf 3.10) je Position und Zeitraum über zwei Kalenderjahre, in den sie
  // gelangt (Durchsicht von #226, I1, M4). `key` ist 'Kennung|Zeitraum'; vorbelegt mit dem bisherigen
  // Jahr, in die erlaubte Spanne geklemmt. Bei einer Gruppe steht je wählbarem Zeitraum ein Eintrag.
  // Den Satz `notes` je Jahr (Folge-PR zu #252, Geld H2: ein Teil eines Abzugs bleibt in einem festen Steuerjahr) gibt
  // es seit #268 nicht mehr: Die Steuerübersicht gleicht je Steuerjahr aus, in der Anlage V verschiebt sich nichts.
  // `reserveWithdrawal`: die Position ist eine Entnahme aus der Erhaltungsrücklage (#96); gefragt wird dann nach dem Jahr,
  // in dem die Gemeinschaft bezahlt hat.
  taxYears: { key: string; costItemId: string; description: string; period: PeriodKey; label: string; suggested: number; options: number[]; reserveWithdrawal?: true }[]
  // Positionen mit angegebenem Jahr der Zahlung, das sie behalten (#478, E1), und das danach außerhalb der Kalenderjahre
  // ihres Zeitraums liegt: Für die Steuer stehen sie dann als verschoben. Je Position und Zeitraum (bei einer Gruppe je
  // wählbarem Zeitraum) ein Eintrag mit dem Satz der Vorschau (`text`).
  keptTaxYears: { costItemId: string; description: string; taxYear: number; period: PeriodKey; label: string; text: string }[]
  // Die Marke dieser Vorschau (M2): Stimmt sie beim Wechsel nicht mehr, hat sich der Bestand
  // inzwischen geändert, und der Server antwortet mit 409 und der neuen Vorschau.
  token: string
}

// Was eine Änderung an Zeiträumen oder Vorauszahlungen mit einer Abrechnung macht, die schon
// begonnen hat (Laienprobe B3, B3a): Frist, Ergebnis je Mieter vorher und nachher (> 0 Guthaben,
// < 0 Nachzahlung; `beforeCents` null, wenn es den Zeitraum vorher so nicht gab) und, bei
// abgelaufener Frist, die Nachzahlungen, die nicht mehr verlangt werden dürfen (§ 556 Abs. 3 S. 3 BGB).
// Gerechnet nach den Vorschlägen der Vorschau; `tenants` leer, wenn sich nichts rechnen ließ.
export type PeriodEffect = {
  label: string
  deadline: string
  passed: boolean
  replaces: { label: string; deadline: string }[]
  tenants: { tenantName: string; beforeCents: number | null; afterCents: number }[]
  lostClaimsCents: number
}

// Die Antworten zur Vorschau: je Gruppe (bisheriger Zeitraum) der neue Zeitraum; je
// Mietverhältnis und gefragtem Zeitraum der tatsächlich gezahlte Betrag in Cent, `null` heißt
// „keine Korrektur, es gilt die Staffel“. Eine fehlende Antwort ist keine Antwort (409).
export type PeriodChangeAnswers = {
  groups?: Record<string, string>
  overrides?: Record<string, Record<string, number | null>>
  // Das Jahr der Zahlung je Eintrag aus `taxYears`; fehlt es, gilt der Vorschlag.
  taxYears?: Record<string, number>
  token?: string
  // Bestätigung, dass eine Abrechnung mit abgelaufener Frist entsteht oder sich ändert (Review, Runde 1).
  understood?: boolean
}

// Die Vorschau eines Wechsels der eigenen Heizperiode (Heizung PR 5, Entwurf 3.0, 3.6, B2).
// `rules` null heißt „wie das Objekt“. `moves`: Heizpositionen, die in eine andere Heizperiode
// kommen; `groups`: solche, bei denen der Vermieter wählt; `overrides`: Korrekturen, die neu erfasst
// werden, je Mietverhältnis mit den bisherigen (`from`) und den gefragten (`ask`): `heating` je
// getrennt abgerechneter Heizperiode, `total` je Abrechnung P für alles, was sie anrechnet (3.7);
// `endsSeparate`: Heizperioden, die danach in der Gesamtabrechnung stehen.
export type HeatingPeriodChangePreview = {
  rules: PeriodRules | null
  periods: { key: PeriodKey; label: string; short: boolean; separate: boolean }[]
  newShort: { key: PeriodKey; label: string }[]
  blocked: string[]
  // Laienprobe B12, B13: `to` ist vorbelegt mit der Heizperiode, die im bisherigen Abrechnungszeitraum
  // endet (Entwurf 3.0, BGH VIII ZR 240/07); `options` sind alle Heizperioden, die den bisherigen
  // Zeitraum berühren, gewählt wird unter `answers.moves`. `range` nennt die Tage, denn „2024/2025“
  // heißt bei der Heizung etwas anderes als beim Objekt. `check`: Die Position hat keinen
  // Leistungszeitraum; ob sie zur Heizperiode passt, weiß nur der Vermieter.
  moves: {
    costItemId: string; description: string; amountCents: number; from: PeriodKey; fromLabel: string; to: PeriodKey; toLabel: string
    fromRange: string; toRange: string; options: { key: PeriodKey; label: string; range: string }[]; check: boolean
  }[]
  groups: { from: PeriodKey; fromLabel: string; items: { costItemId: string; description: string; amountCents: number }[]; options: { key: PeriodKey; label: string; range: string }[]; suggested: PeriodKey }[]
  overrides: {
    tenancyId: string
    tenantName: string
    from: { kind: 'heating' | 'total'; key: PeriodKey; label: string; cents: number }[]
    ask: { kind: 'heating' | 'total'; period: PeriodKey; label: string; months: string }[]
  }[]
  endsSeparate: { key: PeriodKey; label: string }[]
  // Integrationsdurchsicht zu #415: je Heizperiode, deren eigene Anschreiben je Mieter entfallen, ein Satz.
  letters?: string[]
  // Fristen und Ergebnisse schon begonnener Abrechnungen vorher und nachher (Review Runde 2, wie beim
  // Wechsel des Abrechnungszeitraums und beim Aufteilen).
  effects: PeriodEffect[]
  // Die Marke dieser Vorschau, wie beim Wechsel des Objektzeitraums (PR 3): Stimmt sie beim Wechsel
  // nicht mehr, hat sich der Bestand geändert, und es gibt 409 mit der neuen Vorschau.
  token: string
}

// Die Antworten: je Gruppe die neue Heizperiode; je Mietverhältnis und gefragter Heizperiode die
// tatsächlich gezahlte Heizvorauszahlung (`overrides`) und je gefragter Abrechnung P die tatsächlich
// gezahlten Vorauszahlungen insgesamt (`totals`), in Cent; `null` heißt „keine Korrektur, die
// Staffel gilt“.
export type HeatingPeriodChangeAnswers = {
  groups?: Record<string, string>
  understood?: boolean
  // Laienprobe B12: je verschobener Position die gewählte Heizperiode; fehlt sie, gilt die vorbelegte.
  moves?: Record<string, string>
  overrides?: Record<string, Record<string, number | null>>
  totals?: Record<string, Record<string, number | null>>
  token?: string
}

// Die Vorschau zum Ein- und Ausschalten der getrennten Heizkostenabrechnung (Heizung PR 5, Entwurf
// 3.1). `way`: 'separate' bei eigener Heizperiode, die kein Abrechnungszeitraum ist (Weg d), sonst
// 'samePeriod' (H = P, nur getrennter Ausweis). Einschalten: `month` ist X, `steps` jede Stufe ab X
// mit dem vorgeschlagenen Heizanteil, `overrides` die Jahreskorrekturen offener Abrechnungen mit
// Monaten ab X, `deadlines` die Fristen der getrennten Heizperioden (R-g). Ausschalten: `until` ist
// W, `keep` die Heizperioden, die getrennt bleiben, `merge` die zusammengeführte Staffel ab `month`,
// `overrides` die Jahreskorrekturen, die neu erfasst werden.
export type SeparatePreview = {
  separate: boolean
  way: 'separate' | 'samePeriod'
  month: string | null
  earliestMonth: string | null
  until: PeriodKey | null
  earliestUntil: PeriodKey | null
  // `coversWater` (#712): Der Anteil zählt neben der Heizung auch Wasser/Abwasser, weil die zweite Vorauszahlung es deckt.
  share: { permille: number; source: string; coversWater?: true; waterPermille?: number } | null
  steps: { tenancyId: string; tenantName: string; rows: { from: string; totalCents: number; heatingCents: number }[] }[]
  overrides: {
    tenancyId: string
    tenantName: string
    period: PeriodKey
    label: string
    cents: number | null
    asks: { kind: 'total' | 'heating' | 'provisional'; period: PeriodKey; label: string; months: string }[]
    remainder: { period: PeriodKey; label: string; months: string } | null
  }[]
  deadlines: { period: PeriodKey; label: string; deadline: string; passed: boolean }[]
  // Die Abrechnungen, deren Ergebnis sich durch das Aufteilen ändert und die schon begonnen haben
  // (Laienprobe B3a), vorher und nachher nach den Vorschlägen dieser Vorschau.
  effects: PeriodEffect[]
  keep: { period: PeriodKey; label: string; deadline: string }[]
  // `heatingCents` (#760): in Monaten einer getrennt abgerechneten Heizperiode bleibt die Heizvorauszahlung daneben stehen.
  merge: { tenancyId: string; tenantName: string; rows: { from: string; prepaymentCents: number; heatingCents?: number }[] }[]
  // #760 (Nachprüfung K-a): Beim Zusammenführen bei gleichem Zeitraum der früheste offene Monat mit Heizstufe, wenn er vor
  // dem gewählten liegt; erst ab ihm zusammengeführt lässt sich die Anlage entfernen.
  openFrom?: string
  blocked: string[]
  // Die Marke dieser Vorschau (wie beim Wechsel des Zeitraums): Stimmt sie beim Speichern nicht
  // mehr, gibt es 409 mit der neuen Vorschau.
  token: string
}

// Die Antworten, Beträge in Cent: je Mietverhältnis und Stufe der Heizanteil (`steps`), je
// Heizperiode die Heizkorrektur (`overrides`, endgültig; bei einer Frage der Art `provisional`
// vorläufig für deren Monate), je Abrechnung P die Jahreskorrektur (`totals`; beim Einschalten
// „davon übrige“, beim Ausschalten „insgesamt“; `null` heißt keine Korrektur). `merge` false lässt
// beim Ausschalten beide Staffeln stehen.
export type SeparateAnswers = {
  steps?: Record<string, Record<string, number>>
  overrides?: Record<string, Record<string, number>>
  totals?: Record<string, Record<string, number | null>>
  merge?: boolean
  token?: string
  // Bestätigung, dass eine Abrechnung mit abgelaufener Frist betroffen ist (Review der Laienprobe, Runde 1).
  understood?: boolean
}

export type Settings = {
  houseName: string
  address: string
  landlordName: string
  iban: string
  paymentDeadlineDays: number
  ollamaUrl: string
  ollamaModel: string
  printAdjustSuggestion?: boolean // Vorgabe des Anschreibens (#415): Anpassung nach § 560 Abs. 4 BGB ankündigen (Standard: ja)
  printAttachments?: boolean // Belegkopien als Anlage mit andrucken (Standard: nein)
  printFoldMarks?: boolean // Falz- und Lochmarken auf dem Anschreiben (#415, Standard: nein)
  printLetter?: boolean // das Anschreiben mitdrucken (#415, Teil 2, Standard: ja); am Objekt abweichend
  printFooter?: boolean // Fußzeile mit Kontakt und Bank (#415, Teil 2, Standard: nein)
  printPaymentQr?: boolean // QR-Code zum Bezahlen bei Nachzahlung (#624, Standard: nein); nur Druck, nicht eingefroren
  printTenantNumber?: boolean // Mieternummer auf Brief und Aufstellung (#1011, Standard: nein); nur Druck, nicht eingefroren
  // Vermieter mit Anschrift im Kopf gedruckter Berichte und Listen (#1223, Standard: nein); `sheetLandlord` in shared/landlord.ts
  printLandlord?: boolean
  // Anschrift („Straße, PLZ Ort“) und Kontakt (Telefon, E-Mail) des Vermieters (#415, Teil 2): Rücksendeangabe
  // und Fußzeile des Briefs. Ohne Anschrift steht dort wie bisher die Adresse des Objekts.
  landlordAddress?: string
  landlordContact?: string
  // Update-Hinweis: ohne Wert wurde noch nicht gefragt, 'on' erlaubt die Abfrage bei GitHub
  updateCheck?: 'on' | 'off'
  updateDismissed?: string // Version, deren Hinweis mit „Später“ ausgeblendet wurde
  loanStatementsLater?: string // „Prüfe ich später“ an der Karte „Jahresauszüge der Bank“ (#1148): ab diesem Tag fragt sie wieder
  desktopHintDismissed?: string // installierte Version, bei der der Hinweis auf das Programmfenster (#517) „Später“ bekam
  // Womit sich Mietfuchs beim Start öffnet (#735): ein auf dem Rechner gefundener Browser, ohne Angabe der Standardbrowser.
  // Nur die Kennung, nie ein Pfad (server/src/browser.ts).
  openWith?: BrowserId
  // KI-Belegauswertung (#18), siehe server/src/ai/settings.ts. ollamaUrl und ollamaModel oben
  // spiegeln Adresse und Modell, solange Ollama der Standard-Anbieter ist.
  ai?: AiSettings
  // Per Umgebungsvariable festgelegt: Pfade wie 'ai.text.url' oder 'ai.timeoutSeconds', dazu
  // für ältere Tabs 'ollamaUrl' und 'ollamaModel'. Nur anzeigen, der Server übernimmt beim
  // Speichern keine Änderung daran.
  fixedByEnv?: string[]
  // Nur vom Server, nie gespeichert: ob je Platz ein API-Schlüssel gesetzt ist und ob die
  // Adresse aus dem Haus zeigt
  aiKeys?: Record<AiSlotName, AiKeyInfo>
  aiExternal?: Record<AiSlotName, boolean>
  // Nur vom Server, nie gespeichert: die Browser, die Mietfuchs auf diesem Rechner gefunden hat, und ob BROWSER gesetzt
  // ist. Fehlt, wo Mietfuchs beim Start keinen Browser öffnet (Programmfenster, Docker, npm).
  browsers?: BrowserChoice
  // Umsatzsteuer (#316, Stufe 1): der Status des Vermieters ab Tag (fehlend oder leer: `none`, wie bisher), Steuernummer
  // und USt-IdNr. für die Rechnung (`null` oder fehlend: keine).
  vatStatus?: LandlordVatStep[]
  taxNumber?: string | null
  vatId?: string | null
}

// ---------- Womit sich Mietfuchs öffnet (#735) ----------

export type BrowserId = 'firefox' | 'chromium' | 'chrome' | 'edge' | 'brave'
// `fromEnv`: BROWSER nennt ein Programm, das Mietfuchs findet. `atThisComputer`: Die Anfrage kommt vom Rechner selbst;
// nur dort lässt sich die Wahl ändern.
export type BrowserChoice = { found: { id: BrowserId, label: string }[], fromEnv: boolean, atThisComputer: boolean }

// ---------- KI-Anbieter (#18) ----------

export type AiSlotName = 'text' | 'images'
export type AiProviderKind = 'ollama' | 'openai' // 'openai' für alle OpenAI-kompatiblen Dienste
export type AiSlot = {
  provider: AiProviderKind
  preset: string // Kennung einer Vorlage aus /api/ai/presets
  url: string
  model: string
  vision: boolean | null // null: unbekannt (Ollama meldet es selbst), sonst Angabe des Nutzers
}
export type AiJsonMode = 'auto' | 'schema' | 'object' | 'prompt'
export type AiConsent = { url: string; model: string; date: string }
export type AiSettings = {
  text: AiSlot
  images: AiSlot | null // eigener Anbieter für Fotos und Scans
  // Für Fortgeschrittene, null = Standard
  timeoutSeconds: number | null
  numCtx: number | null // nur Ollama
  maxOutputTokens: number | null // nur OpenAI-kompatible Dienste
  pageImageEdge: number | null // lange Kante der Seitenbilder eines Scans, in Bildpunkten
  jsonMode: AiJsonMode
  reasoningEffort: string | null
  extraInstructions: string
  consent: Partial<Record<AiSlotName, AiConsent>> // ändert nur POST/DELETE /api/ai/consent
}
// `url`: die Adresse, zu der ein gespeicherter Schlüssel gehört (`addressId`); an eine andere geht er nicht (#1527)
export type AiKeyInfo = { set: boolean; hint: string; fromEnv: string | null; url?: string }
export type AiPreset = {
  id: string
  provider: AiProviderKind
  label: string
  url: string // leer: der Nutzer trägt die Adresse selbst ein
  key: 'none' | 'optional' | 'required'
  tokenField: string
  temperature: boolean
  jsonObject: boolean
  keyUrl: string | null
  privacyUrl: string | null
  notice: string | null
}

// Eine Empfehlung aus /api/ai/recommendations (server/src/ai/recommendations.ts). Sie belegt nur
// vor: Jedes andere Modell lässt sich weiterhin eintragen.
export type AiRecommendation = {
  name: string
  provider: AiProviderKind
  preset?: string // nur für einen bestimmten Dienst gedacht
  sizeGb?: number
  vision: boolean
  note: string
  scores?: { text?: number; scan?: number; photo?: number } // Treffer im KI-Prüflauf, in Prozent
}
export type AiRecommendations = { models: AiRecommendation[]; updated: string | null; source: 'mitgeliefert' | 'netz' }

// Ein Modell zur Auswahl (aus /api/ai/status, listOllamaModels und listOpenAiModels im Server).
// Fehlt eine Angabe beim Anbieter, ist sie null.
export type AiModel = {
  name: string
  sizeBytes: number | null
  vision: boolean | null // null: unbekannt, etwa bei älteren Ollama-Versionen
  remote: boolean // läuft bei einem Cloud-Dienst, nicht auf diesem Rechner
}
export type AiStatus = {
  ok: boolean
  models?: AiModel[]
  error?: string
  // Warum es nicht geht, wie bei einem gescheiterten Beleg (#487, #490)
  reason?: AiFailureReason
  found?: string // Adresse, unter der ein lokales Ollama stattdessen antwortet
}
// Antwort von /api/ollama/status, bleibt für Tabs von vor #18
export type OllamaStatus = {
  ok: boolean
  models?: string[] // nur die Namen, für Tabs von vor dem Update
  modelDetails?: AiModel[]
  error?: string
  found?: string // Adresse, unter der Ollama stattdessen antwortet
}

// ---------- Die Datenbank beim Start (#55) ----------

// Was beim Start mit der Datenbank geschehen ist. Steht im Zustandsbericht (GET /healthz,
// server/src/health.ts), und zwar nicht nur für Container-Orchestratoren: **Die Oberfläche liest
// genau diesen Eintrag**, weil sie dem Nutzer einmal sagen muss, was mit seinen Daten geschehen
// ist. Beim Start aus einem Linux-Paket gibt es keine Konsole, auf der es sonst stünde.
//
//   'none'   Es gab nichts zu übernehmen (keine db.json, keine Datenbank). Der stumme Normalfall.
//   'done'   Die Daten liegen jetzt in der Datenbank.
//   'failed' Der Umstieg ist nicht gelungen; Mietfuchs arbeitet mit der db.json weiter.
//   'stale'  Unterblieben mit Hinweis (#89): Die Datenbank trägt schon Daten, und daneben liegt
//            eine db.json. Weder Erfolg noch Fehler, sondern eine Feststellung mit einem Weg.
export type ChangeoverState = 'none' | 'done' | 'failed' | 'stale'

export type DatabaseState = {
  open: boolean
  file: string
  migrations: number
  detail: string
  // Nur bei geschlossener Datenbank: Ein Update hat Schritte festgeschrieben und ist nicht fertig (#1523); `detail` nennt
  // die Sicherung und den Weg zurück.
  updateUnfinished?: true
  // Nur bei geschlossener Datenbank: Ein Einspielen wurde unterbrochen, und welcher Stand gelten soll, ist unklar (#1533)
  restoreUnfinished?: true
  changeover: {
    state: ChangeoverState
    // Ein Satz für die Oberfläche.
    message: string
    // Was sich dadurch für den Nutzer ändert, etwa am Mietkonto.
    notes: string[]
    // Nur bei 'stale': Die Datenbank trägt nur Einstellungen, der Bestand liegt noch ganz in der
    // db.json. Dann sperren die Datenrouten wie bei 'failed' (#89).
    pending?: boolean
  }
  // Hat ein Update Schritte am Aufbau einer vorhandenen Datenbank nachgeholt, nennt das die
  // Sicherung davor (#154): nur ihr Name, sie liegt im Datenordner. Das gilt auch nach einem
  // Neustart, bis die Oberfläche den Hinweis wegklickt (#180, POST /api/database/migrated/seen).
  // Sonst null, auch nach einem Umstieg aus der db.json (deren Rückweg ist db.json.abgeloest)
  // und nach dem Wiederherstellen eines Backups (dort ist es mietfuchs.sqlite.vor-restore).
  // `at` ist der Zeitpunkt der Sicherung (ISO): Er unterscheidet sie von einer früheren gleichen
  // Namens, die beiseitegelegt wurde, und daran merkt sich die Oberfläche das Wegklicken.
  // `version` (#318): die Version, auf die das Update ging, wenn der Server eine veröffentlichte ist (sonst fehlt sie);
  // daraus nennt der Verlauf die Sicherung „Vor dem Update auf Version …“.
  migrated: { steps: number, backup: string, at: string, version?: string } | null
}

// Antwort von /api/update (server/src/update.ts)
export type UpdateStatus = {
  enabled: boolean // nur mit Zustimmung
  current: string
  // 'package': aus einem Linux-Paket installiert, 'store': aus dem Microsoft Store (#500)
  mode: 'binary' | 'package' | 'store' | 'desktop' | 'docker' | 'npm'
  // Hinweis auf das eigene Programmfenster (#517): nur bei der Programmdatei unter Windows bzw. macOS, sonst null.
  desktopOffer: 'windows' | 'macos' | null
  latest: string | null
  available: boolean
  releaseUrl: string | null
  downloadUrl: string | null // nur bei der Programmdatei
  checkedAt: string | null
  error: string | null
  // Die Oberfläche läuft auf einem anderen Gerät als Mietfuchs (Handy, Tablet, zweiter Rechner im Heimnetz). Dann ohne
  // Download und ohne Umstiegshinweis: Die Datei gehört auf den Rechner, nicht auf dieses Gerät.
  otherDevice?: true
}

// Die Art von Arbeitskosten nach § 35a EStG (#698), wie das Muster des BMF sie trennt: sozialversicherungspflichtige
// Beschäftigung, haushaltsnahe Dienstleistung (auch der Minijob beim Vermieter), Handwerkerleistung. Fundstellen in
// shared/law/labor35a.ts, Beschriftungen und Vorschlag in shared/labor35a.ts.
export type Labor35aKind = 'beschaeftigung' | 'dienstleistung' | 'handwerk'
export type Labor35aGroup = Labor35aKind | 'ohneAngabe'

export type SettlementRow = {
  costItemId: string
  category: string
  description: string
  totalCents: number
  // Umlageschlüssel der Position. `keyLabel` daneben ist seine Beschriftung für die Abrechnung.
  // Die Zeilen des Vermieteranteils führen den Schlüssel nicht mit, dort wird nichts verteilt -
  // deshalb optional.
  key?: CostKey
  keyLabel: string
  basisText?: string
  shareCents: number
  // §35a-Lohnanteil dieser Zeile. Auch ihn gibt es nur in den Zeilen der Mieter.
  labor35aCents?: number
  // Art dieses Lohnanteils (#698), nur bei einem Lohnanteil über 0 und einer Angabe an der Position.
  labor35aKind?: Labor35aKind
  // Umsatzsteuer (#316, S1-6a): die enthaltene Steuer der Position in diesem Anteil (`distributeWithinShares`). Fehlt
  // ohne Angabe an der Position.
  inputVatCents?: number
  // Der Rechenweg dieser Zeile (#114), mit den Zahlen der Abrechnung. Nur in den Zeilen der
  // Mieter, und optional, weil eine vorher abgeschlossene Abrechnung ihn nicht kennt.
  steps?: CalcStep[]
  // Woraus der Vermieteranteil dieser Position besteht (#142), zusammen genau `shareCents`. Nur
  // in den Zeilen des Vermieteranteils, und optional, weil eine vorher abgeschlossene Abrechnung
  // sie nicht kennt; die Oberfläche nennt die Gründe dann pauschal wie zuvor.
  landlordParts?: LandlordPart[]
  // Nur an der Zeile des Vermieters einer Position nach Personen, die nicht verteilt werden konnte (Grund `noBasis`), wenn für
  // die selbstgenutzte Wohnung die Personenzahl fehlt (#1424): der Teil für die Zeit der Eigennutzung. Er liest sich nur in der
  // Anlage V, dort ist er privat; die Abrechnung nennt weiter „keine Verteilbasis“.
  selfWithoutBasisCents?: number
  // Eine Zeile ohne Kostenposition (Heizung PR 6): `co2Relief` ist der CO₂-Anteil des Vermieters,
  // der dem Mieter als eigene Zeile abgezogen wird (Entwurf 7.5, 9.4). `costItemId` trägt dann die
  // Kennung des Topfs (`co2:<Anlage>:<Heizperiode>`), die keiner Position gehört. `fuelCarry`
  // (Heizung PR 7): der Teil einer Brennstoffrechnung aus einer anderen Heizperiode, verteilt mit
  // dem Schlüssel ihrer Position; `costItemId` ist `fuel:<Lieferung>:<Heizperiode>:<andere Heizperiode>:<Position>`.
  // `gmodgRelief` (Heizung PR 18): der Anteil des Vermieters an Netzentgelten und Biobrennstoff nach § 5a
  // CO2KostAufG, ohne Kostenposition; `costItemId` ist `gmodg:<Anlage>:<Heizperiode>`. `co2Refund` (Heizung PR 19): die
  // Erstattung an einen Mieter, der selbst heizt (§ 6 Abs. 2 CO2KostAufG), mit der Abrechnung verrechnet, ohne
  // Kostenposition; `costItemId` ist `co2refund:<Erstattung>`.
  kind?: 'co2Relief' | 'fuelCarry' | 'gmodgRelief' | 'co2Refund'
  // Sammelbetrag des Messdienstes (#704): Die Position enthält nach Angabe des Vermieters auch Kaltwasser und Abwasser.
  // Die Kostenart bleibt „Heizung und Warmwasser“; gedruckt wird sie mit Zusatz (`categoryLabelOf` in
  // shared/includesWater.ts). Fehlt ohne die Angabe, also auch in jeder vorher abgeschlossenen Abrechnung.
  includesWater?: true
  // Zu welcher Heizanlage die Position beim Abschluss gehörte (#1021), nur in einem Abschluss mit Vorbehalt
  heatingPlant?: RowHeatingPlant
  // Positionen gleicher Kostenart in einer Zeile (#946): nur in `Statement.combinedRows`, die Kennungen der Positionen,
  // die diese Zeile zusammenfasst (mindestens zwei, in der Reihenfolge von `rows`). `costItemId` ist dann die erste davon.
  combines?: string[]
  // Vorwegabzug für Gewerbe (#1015): `deductedCents` entfiel vorweg auf die Gewerbeeinheiten, der Rest auf die übrigen
  // Einheiten. `side` sagt, aus welchem Teil diese Zeile ihren Anteil hat; `both`, wenn die Einheit im Zeitraum Gewerbe und
  // etwas anderes war und derselbe Mieter blieb (Durchsicht M1). Fehlt ohne Vorwegabzug, also auch in jeder vorher
  // abgeschlossenen Abrechnung.
  commercialShare?: { side: 'commercial' | 'rest' | 'both'; deductedCents: number }
}

// Die Gründe, aus denen ein Teil einer Position beim Vermieter bleibt (#142):
//   `notAllocable`  die Kostenart ist nicht umlagefähig
//   `noBasis`       die Position ließ sich nicht verteilen (siehe die Hinweise der Abrechnung)
//   `selfUse`       Anteil selbstgenutzter Wohnungen (der Eigenanteil)
//   `vacancy`       Leerstand: Zeit oder Wohnung ohne Mietverhältnis
//   `flatRate`      Mietverhältnis mit Betriebskostenpauschale für diese Kostenart
//   `inclusive`     Mietverhältnis mit Inklusivmiete für diese Kostenart
//   `outsideUnit`   Wohnung außerhalb der Abrechnungseinheit (ihr Mietverhältnis, ihr Zähler, ihr
//                   vereinbarter Anteil)
//   `amountsRest`   bei Einzelbeträgen der Rest, den kein Mietverhältnis trägt
//   `customRest`    bei vereinbarten Anteilen, was unter 100 % fehlt
//   `mainMeterRest` beim Verbrauch der Teil des Hauptzählers, den kein Wohnungszähler misst
//   `co2Share`      CO₂-Anteil des Vermieters (Heizung PR 6): beim Vorwegabzug der abziehbare Teil
//                   in der Position des Messdienstes, beim reinen Ausweis die Summe der Abzugszeilen
//   `fuelCarry`        Gegenzeile zu einem Übertrag (Heizung PR 7): der Teil einer Rechnung, der in
//                      eine andere Heizperiode gehört; über die Zeiträume hinweg null
//   `fuelClosedPeriod` der Teil für eine abgeschlossene Heizperiode, die ohne Schätzung abgeschlossen wurde
//   `fuelEstimateDiff` tatsächlicher Teil minus Schätzung einer abgeschlossenen Heizperiode, mit Vorzeichen
//   `stockRemaining`   Restbestand im Vorrat einer stillgelegten Heizanlage (Kesseltausch, Heizung PR 9): Er
//                      gehört dem Vermieter, die Mieter tragen nur den verbrauchten Brennstoff
//   `gmodgShare`    Anteil des Vermieters an Netzentgelten und Biobrennstoff (§ 5a Abs. 3, § 7 Abs. 5
//                   CO2KostAufG, Heizung PR 18): die Summe der Abzugszeilen `gmodgRelief`
//   `co2Refund`     Erstattung an einen Mieter, der selbst heizt (§ 6 Abs. 2 CO2KostAufG, Heizung PR 19), mit
//                   der Abrechnung verrechnet: die Gegenzeile zur Gutschrift beim Mieter, ohne Kostenposition
//   `notAgreed`     der Mietvertrag legt diese Position nicht auf das Mietverhältnis um (#258)
//   `rounding`      Rundungsrest (nur in Abrechnungen, die vor #202 abgeschlossen wurden)
//   `noWaterConnection` eigene Heizkostenabrechnung: der Teil Warmwasser, wenn keine versorgte Wohnung einen Anschluss
//                   an das Warmwasser hat (#690); er geht an niemanden
//   `noDevices`     Schlüssel nach Geräten (#801): der Teil eines Abschnitts gleicher Basis, in dem keine Wohnung der Basis
//                   Geräte der Art hat, während andere Abschnitte welche haben (Hinweis `devices.gap`)
//   `notCommercial` „Sonstige, nur Gewerbe laut Vertrag“ (#316): die Tage, an denen die Einheit des Mieters nicht Gewerbe ist
export type LandlordReason =
  | 'notAllocable' | 'noBasis' | 'selfUse' | 'vacancy' | 'flatRate' | 'inclusive'
  | 'outsideUnit' | 'amountsRest' | 'customRest' | 'mainMeterRest' | 'co2Share'
  | 'fuelCarry' | 'fuelClosedPeriod' | 'fuelEstimateDiff' | 'stockRemaining' | 'gmodgShare' | 'co2Refund' | 'notAgreed' | 'rounding' | 'noWaterConnection' | 'noDevices' | 'notCommercial'
export type LandlordPart = { reason: LandlordReason; cents: number }
export type UndistributedItem = { costItemId: string; description: string; cents: number; codes: string[]; tenancyIds: string[] }

// Ein Schritt des Rechenwegs: Beschriftung, Wert als fertiger Text, auf Wunsch mit dem Begriff
// des Lexikons, der ihn erklärt.
export type CalcStep = { label: string; value: string; term?: TermId }

export type Statement = {
  tenancyId: string
  // Die Wohnung des Mietverhältnisses. Die Abrechnung zeigt `unitName` an; die Kennung braucht,
  // wer die Zeilen einer Wohnung zuordnet (etwa der Prüfkatalog).
  unitId: string
  tenantName: string
  unitName: string
  // Art der Einheit am Ende des Zeitraums (#316, shared/unitKind.ts), nur wenn gewählt: Gewerbe, Stellplatz und Lager
  // bekommen kein Anschreiben nach § 560 BGB und Gewerbe keine Bescheinigung nach § 35a EStG. Ohne Wahl fehlt das Feld.
  unitKind?: UnitKind
  // Durchsicht S3: Beschriftungen des Kopfs, eingefroren mit dem Abschluss, nur bei Gewerbe, Stellplatz und Lager
  // (Praxistest 0.22): das Wort für die Einheit, das für die Fläche, und Personen nur, wenn eine Zeile nach Personen
  // verteilt. Ein Stand ohne das Feld druckt den Kopf wie bisher („Wohnung“, „Wohnfläche“, Personen).
  headLabels?: { unit: string; area: string; persons: boolean }
  // Was der Mieter trägt, netto, steuerfrei und mit Steuer (#316, Spezifikation 5.5). Noch ohne Erzeuger (ab Plan S1-5);
  // Leser nehmen `chargeOf` aus shared/vat.ts, das für einen Stand ohne das Feld aus den alten Feldern liest.
  charge?: StatementCharge
  // Die ausgestellte Rechnung zu dieser Abrechnung (#316, 5.6, 5.7): nur, wenn der Stand ihrem Inhalt entspricht
  // (server/src/invoice.ts, `withArchivedInvoice`).
  invoice?: StatementInvoice
  // Weicht der Stand von der geltenden Rechnung ab (Rücknahme ohne Zustimmung, Berichtigung wartet; Durchsicht Recht
  // S1-7, R2), ist das Papier keine Rechnung: die Rechnung, die maßgeblich bleibt. Nie zusammen mit `invoice`.
  invoiceStanding?: { number: string; issuedOn: string }
  persons: number
  days: number
  // Personentage des Zeitraums: die Rechengrundlage des Personenschlüssels. `basisText` der
  // einzelnen Zeile beschreibt sie im Klartext, hier steht die Zahl dahinter.
  personDays: number
  periodStart: string
  periodEnd: string
  rows: SettlementRow[]
  // Positionen gleicher Kostenart zusammengefasst (#946, Schalter `Property.combineSameCategory`): die Zeilen der
  // Aufstellung, wie sie gedruckt werden; Positionen mit gleicher Kostenart, gleichem Schlüssel und gleicher Verteilung
  // stehen in einer Zeile (`combines`), die übrigen wie in `rows`. Fehlt ohne Schalter und wenn nichts zusammenzufassen
  // ist; dann druckt die Aufstellung `rows`. Friert mit dem Abschluss ein, so druckt ein abgeschlossener Stand wie versandt.
  combinedRows?: SettlementRow[]
  totalShareCents: number
  total35aCents: number
  // `total35aCents` nach Art getrennt (#698), zusammen genau diese Summe; Zeilen ohne Angabe stehen unter `ohneAngabe`.
  // Fehlt, wenn keine Zeile eine Art trägt, also auch in jedem früheren Abschluss: Dann druckt die Bescheinigung wie damals.
  total35aByKind?: Partial<Record<Labor35aGroup, number>>
  prepaymentCents: number
  prepaymentOverridden: boolean
  suggestedMonthlyCents: number
  // Umsatzsteuer (#316, Stelle 13, Spezifikation 5.8 Nr. 3): In welcher Art die Staffel der Vorauszahlung im Monat nach dem
  // Zeitraum steht (`amountsBasisAt`), und damit `suggestedMonthlyCents`: `'net'` nach bestätigtem Umstieg auf netto
  // („zuzüglich Umsatzsteuer“), sonst `'gross'`. Nur bei einem Mieter mit `charge`; ohne Steuerstaffel fehlt das Feld.
  prepaymentBasis?: 'net' | 'gross'
  // #704: der Teil von `suggestedMonthlyCents` für Heizung und Warmwasser, nur in einer Gesamtabrechnung, deren Vorschlag
  // die Heizung enthält, und nur bei einem Mietverhältnis mit eigener Heizstaffel (aufgeteilte Vorauszahlung). Aus denselben
  // Zeilen und derselben Hochrechnung wie der Vorschlag, auf volle Euro, nie über ihm; der Rest gilt den übrigen Nebenkosten.
  // Über 0 und unter dem Vorschlag oder gar nicht: Ohne Heizkosten beim Mieter und ohne Rest für die übrigen fehlt das Feld.
  suggestedHeatingMonthlyCents?: number
  // #712: Die zweite Vorauszahlung dieses Mietverhältnisses (Heizstaffel) deckt laut Heizanlage auch „Wasser/Abwasser“.
  // Nur gesetzt (`true`) in einer gemeinsamen Abrechnung bei einem Mietverhältnis mit Heizstaffel; dann zählen die Zeilen
  // dieser Kostenart zu `suggestedHeatingMonthlyCents`, und der zweite Teil heißt „Heizung, Warmwasser und
  // Wasser/Abwasser“ (`secondPrepaymentLabel`). Steht am Stand der Abrechnung, damit eine abgeschlossene ihren Wortlaut
  // behält, wenn die Angabe an der Anlage später geändert wird.
  secondPrepaymentCoversWater?: boolean
  // Wie der Vorschlag gerechnet ist (#691), damit der Satz im Anschreiben sagt, was geschah (`suggestionBasis` in
  // shared/letter.ts): `none` = ein Zwölftel der Kosten, nichts hochgerechnet; `days` = alle Kosten im selben Maß von den
  // Tagen des Mieters auf ein volles Jahr; `mixed` = Positionen in verschiedenem Maß (im Rumpf je Position nach ihrem
  // Leistungszeitraum, eine Heizperiode als Rumpf, Nutzungswechsel). Nur gesetzt, wo es einen Vorschlag gibt; ein vorher
  // eingefrorener Stand kennt es nicht, dann gilt die frühere Regel nach den Tagen.
  suggestionScaling?: SuggestionScaling
  balanceCents: number
  // Heizung PR 5 (Entwurf 5.7). `scope`: 'heating' in der Heizkostenabrechnung einer Heizperiode
  // (Weg d); fehlt es, ist es die Betriebskostenabrechnung. `heatingOnly`: Das Mietverhältnis hat im
  // Abrechnungszeitraum nicht mehr gewohnt, die Abrechnung enthält nur seine Heizkosten (3.1, R-A4);
  // `recommendedDeadline` ist dann die empfohlene, frühere Frist. `heatingPrepaymentCents`: der in
  // `prepaymentCents` enthaltene Teil der Heizvorauszahlung, nur wenn es eine Heizstaffel gibt.
  // `prepaymentNote`: wo Vorauszahlungen von Monaten dieser Abrechnung angerechnet sind (C3).
  scope?: 'all' | 'heating'
  heatingOnly?: boolean
  recommendedDeadline?: string
  heatingPrepaymentCents?: number
  prepaymentNote?: string
}

export type NotSettled = {
  tenancyId: string
  tenantName: string
  unitName: string
  costModel: CostModel
  // Wie abgerechnet wird; `selfSupply` erscheint hier nie, es wird abgerechnet wie `settlement` (Heizung PR 19).
  heatingModel: CostModel
  // Nutzungswechsel (#259, Integrationsdurchsicht 0.13.0, S1): Das Mietverhältnis liegt ganz in einer Zeit, in der die
  // Einheit laut ihrer Nutzung nicht vermietet ist, und bekommt deshalb keine Abrechnung. Seine Vorauszahlungen im
  // Zeitraum werden in keiner Abrechnung angerechnet; `usage.tenancy-conflict` (error) nennt sie ebenfalls.
  usageConflict?: { prepaymentCents: number }
}

// Ein Hinweis der Berechnung (#112), in fester Gestalt statt als loser Satz. Die Stufe ist
// fachlich bestimmt: `error` heißt, die Angaben widersprechen sich und eine Position wird gar
// nicht verteilt; `warning`, Geld landet anders als vermutlich gewollt oder eine Rechtsregel ist
// verletzt; `hint`, etwas zum Prüfen ohne sicheren Fehler; `info` ist reine Auskunft.
export type NoticeLevel = 'info' | 'hint' | 'warning' | 'error'
// Wo man den Hinweis behebt. Daraus wird der Knopf „Hier beheben →“.
// `rentLedger` (#133): das Mietkonto eines Mietverhältnisses, `id` ist die Kennung des Mietverhältnisses.
// `heatingPlant` (Heizung PR 5): die Heizanlage in den Stammdaten; `id` leer heißt, es gibt noch keine,
// und der Knopf führt zur Einrichtung (PR 6). `heatingCosts` (Heizung PR 6): die CO₂-Angaben und das
// Warmwasser einer Anlage auf der Seite Heizkosten; `id` ist die Anlage. `heatingDevices` (#761): die Geräte und Ablesungen
// einer Anlage mit eigener Heizkostenabrechnung, behoben auf der Seite „Zähler“; `id` ist die Anlage.
export type NoticeSubject = { kind: 'costItem' | 'unit' | 'tenancy' | 'meter' | 'rentLedger' | 'heatingPlant' | 'heatingCosts' | 'heatingDevices' | 'heatingSettlement'; id: string }
export type Notice = {
  code: string
  level: NoticeLevel
  title: string
  // Der ganze Text, wie er vor #1014 stand; ihn lesen Warnungen, Cockpit, Gruppen je Mieter und eingefrorene Stände.
  text: string
  // #1014: dieselben Sätze wie `text`, aufgeteilt in Befund, was zu tun ist (fehlt, wenn nichts) und Begründung mit
  // Fundstellen (fehlt, wenn keine). Optional, weil Hinweise einer vorher abgeschlossenen Abrechnung und die übrigen
  // Quellen (Rechnung, Seite Abrechnung) sie nicht tragen; die Oberfläche zerlegt dann `text` wie bisher.
  finding?: string
  todo?: string
  reason?: string
  subject?: NoticeSubject
  // Code im Regelverzeichnis, wenn der Hinweis auf einer Rechtsregel beruht
  rule?: string
  // Begriffe des Lexikons, die den Hinweis erklären (#113). Optional, weil Hinweise einer
  // vorher abgeschlossenen Abrechnung sie nicht tragen.
  terms?: TermId[]
}
// Eine Regel, wie sie in einer Abrechnung als Rechtsstand steht: ohne Kurzfassung, denn die
// gehört zur Erklärung und nicht zum Archivstück.
export type AppliedRule = { code: string; title: string; norm: string; validFrom?: string; validTo?: string }
// Ausstattung eines Objekts oder einer Wohnung (#801, Entwurf 2026-12-04-wartung-design.md, 4.1), Tabelle
// `equipment` (Schritt 0118, server/src/db/equipment.ts), Regeln für beide Seiten in shared/equipment.ts. Unbekannte
// Arten liest das Repository als `other` (Entwurf 4.2).
export type EquipmentKind = 'smokeAlarm' | 'heating' | 'gasHeater' | 'heatPump' | 'stove' | 'hotWater' | 'drinkingWater'
  | 'elevator' | 'oilTank' | 'backflow' | 'liftingStation' | 'playground' | 'extinguisher' | 'lightning' | 'electrical'
  | 'gasPipe' | 'garageVentilation' | 'gutter' | 'tree' | 'bathroom' | 'windows' | 'doors' | 'kitchen' | 'flooring'
  | 'roof' | 'facade' | 'energyCertificate' | 'other'
// gekauft, gemietet, vom Mieter eingebaut
export type EquipmentOwnership = 'owned' | 'rented' | 'tenant'
// wer Prüfung und Wartung veranlasst
export type EquipmentResponsible = 'landlord' | 'community' | 'tenant'
export type EquipmentCondition = 'good' | 'fair' | 'poor'
// Brennstoff einer Heizung, soweit er die Prüfpflichten bestimmt (1. BImSchV, KÜO); Fernwärme und Strom ohne Feuerung.
export type EquipmentFuel = 'gas' | 'oil' | 'solid' | 'district' | 'electric'
// Verfahren der Inspektion von Rauchwarnmeldern: A vor Ort, B Teil-Ferninspektion, C vollständige Ferninspektion.
export type SmokeAlarmMode = 'A' | 'B' | 'C'
// #1052: Energieausweis (§ 85 Abs. 1 Nr. 2 GModG): Bedarfs- oder Verbrauchsausweis; Effizienzklasse nach Anlage 10 GModG.
export type EnergyCertificateBasis = 'demand' | 'consumption'
export type EnergyClass = 'A+' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H'
// Antworten zu den Voraussetzungen der Prüfungen (Entwurf 4.3). Fehlt eine, gilt „unbekannt“, und die Pflicht
// steht als Frage da, nie als fällig. Welche Art welche Frage stellt, sagt der Katalog (shared/maintenance/catalog.ts).
export type EquipmentAnswers = {
  // Trinkwasser (§ 31 TrinkwV)
  storageOver400l?: boolean | null
  pipeOver3l?: boolean | null
  showers?: boolean | null
  // Heizung, Therme, Wärmepumpe
  fuel?: EquipmentFuel | null
  nominalKw4Plus?: boolean | null
  // als Brennwertgerät eingerichtet (§ 14 Abs. 3 Nr. 4 1. BImSchV)
  condensing?: boolean | null
  selfCalibrating?: boolean | null
  condensingOverpressureOrSealed?: boolean | null
  buildingUnits6Plus?: boolean | null
  // Gebäude mit mehr als zwei Wohnungen, also kein Ein- oder Zweifamilienhaus (§ 31 Abs. 1 Nr. 3 TrinkwV)
  buildingUnits3Plus?: boolean | null
  remoteMonitored?: boolean | null
  airToAir?: boolean | null
  gmodgExempt?: boolean | null
  // Rauchwarnmelder
  inspectionMode?: SmokeAlarmMode | null
  // Heizöltank (AwSV)
  litres?: number | null
  underground?: boolean | null
  protectedArea?: boolean | null
  // Aufzug: vom Betreiber festgelegte Frist der Hauptprüfung in Monaten
  mainIntervalMonths?: number | null
  // #1052: Angaben aus dem Energieausweis (§ 87 Abs. 1 GModG): Art, Endenergie in kWh/(m²·a), Effizienzklasse; der
  // wesentliche Energieträger ist `fuel`. Keine Prüfung hängt daran.
  energyBasis?: EnergyCertificateBasis | null
  energyKwh?: number | null
  energyClass?: EnergyClass | null
}
export type Equipment = {
  id: string
  propertyId: string
  // null: Objekt bzw. Gemeinschaftsbereich
  unitId: string | null
  kind: EquipmentKind
  label: string
  quantity: number
  manufacturer?: string | null
  model?: string | null
  // 'JJJJ', 'JJJJ-MM' oder 'JJJJ-MM-TT'; null: unbekannt
  installedOn?: string | null
  removedOn?: string | null
  replacesId?: string | null
  // null: nicht angegeben (wirkt wie 'owned')
  ownership?: EquipmentOwnership | null
  tenantTenancyId?: string | null
  tenantReimbursed?: boolean | null
  // null: Voreinstellung (Vermieter; bei vermieteter Eigentumswohnung am Objekt die Gemeinschaft)
  responsible?: EquipmentResponsible | null
  condition?: EquipmentCondition | null
  heatingPlantId?: string | null
  answers?: EquipmentAnswers
  note?: string | null
  // Nur am Energieausweis (#1074): die Wohnungen seines Gebäudes. Fehlt die Angabe, gilt er für das ganze Objekt; eine
  // leere Liste (alle genannten Wohnungen gelöscht) gilt für keine.
  forUnitIds?: string[] | null
}

// Abweichung je Prüfpflicht eines Geräts (#801, PR 4, Entwurf 5.2, `equipment_duty_settings`; Entwurf E3: Pflichten
// werden berechnet, gespeichert ist nur, was der Vermieter abweichend angibt). Ohne Zeile gilt der Katalog.
// `intervalMonths`: eigener Abstand (Empfehlung frei, gesetzliche Frist nur kürzer); `dueOverride`: Fristende etwa aus
// dem Feuerstättenbescheid; `disabledReason`: „trifft nicht zu“ mit Grund; `lastDoneOn`: letzte Prüfung (bis die
// erledigten Arbeiten kommen, die einzige Angabe dazu); `lastDueMonth` ('JJJJ-MM'): Fälligkeitsmonat dieser Prüfung laut
// Prüfbuch (Aufzug, § 14 Abs. 5 BetrSichV); `optimizationNeeded`: die Prüfung nach § 60a oder § 60b GModG hat
// Optimierungsbedarf festgestellt (Entwurf E18).
export type EquipmentDutySetting = {
  equipmentId: string
  dutyKey: string
  intervalMonths?: number | null
  dueOverride?: string | null
  disabledReason?: string | null
  lastDoneOn?: string | null
  lastDueMonth?: string | null
  optimizationNeeded?: boolean | null
}

// Ein eigener Termin (#801, PR 4, Entwurf 9.2, `custom_reminders`): am Objekt, an einer Wohnung oder einem Gerät, oder
// für alle Objekte (`propertyId` null, dann ohne Wohnung und Gerät). `repeatMonths` (1 bis 120) lässt „Erledigt“ den
// Termin weiterrücken, auf den Tag `anchorDay` bzw. den Monatsletzten; ohne Wiederholung setzt „Erledigt“ `doneOn`.
// `damageId` (#1224): die Meldung oder der Schaden desselben Objekts, für den der Termin steht; er schließt sie nie von selbst.
export type CustomReminder = {
  id: string
  propertyId: string | null
  unitId: string | null
  equipmentId: string | null
  title: string
  dueOn: string
  anchorDay: number
  repeatMonths: number | null
  note: string | null
  doneOn: string | null
  damageId: string | null
}

// Eine gespeicherte Ansicht der Seite „Berichte“ (#1147, `report_views`): ein Bericht samt Auswahl unter einem Namen des Nutzers,
// für alle Objekte zusammen. Der Server prüft nur die Gestalt; welche Berichte, Merkmale, Gruppen und Haken es gibt, weiß die
// Oberfläche (reportViewState.ts). Was dort oder im Bestand fehlt, nennt sie beim Öffnen.
// `default`: ohne eigene Wahl, je Bericht das Jahr der Seitenleiste, das Vorjahr oder alle Jahre (`defaultYearOf`, `rangeOf`).
export type ReportTime = { kind: 'default' } | { kind: 'year'; year: number } | { kind: 'years'; from: number; to: number } | { kind: 'last'; years: 5 }
export type ReportViewSettings = {
  v: 1
  // `current`: das Objekt der Seitenleiste; `all` schließt später angelegte ein; der Name nur, um ein gelöschtes zu nennen
  // `known` nur in einem Bericht ohne archivierte Objekte: welche beim Speichern dabei waren, damit er sagt, wenn eines fehlt
  properties: { kind: 'current' } | { kind: 'all'; known?: string[] } | { kind: 'some'; items: { id: string; name: string }[] }
  time: ReportTime
  filters: string[]
  area?: { from: string; to: string }
  group?: string
  // Eigene Angaben des Berichts, die nicht im Filter stehen (`REPORT_CHOICES` in client/src/storedChoice.ts)
  choices?: Record<string, boolean | number>
}
export type SavedReportView = { id: string; name: string; report: string; settings: ReportViewSettings }

// Eine erledigte Arbeit (#801, PR 5, Entwurf 2026-12-04-wartung-design.md, 6): am Haus (`unitId` und `equipmentId`
// null), an einer Wohnung oder an einem Gerät. **Kein Betrag** (Entwurf 6.2, E4): Geld steht nur an den verknüpften
// Kostenpositionen (`WorkEntry.costItemIds`, Tabelle `work_cost_items`). `dutyKey` nur bei Prüfung und Wartung an einem
// Gerät: die Prüfpflicht, die sie erledigt (setzt deren letzte Prüfung, Entwurf 6.4). `contractor`: wer sie ausgeführt
// hat; fehlt er, zeigt die Oberfläche den Rechnungssteller der Positionen. `byCommunity`: durch die Gemeinschaft der
// Eigentümer (vermietete Eigentumswohnung, Entwurf 5.4).
export type WorkKind = 'inspection' | 'maintenance' | 'repair' | 'renewal' | 'installation' | 'other'
export type Work = {
  id: string
  propertyId: string
  unitId: string | null
  equipmentId: string | null
  dutyKey: string | null
  kind: WorkKind
  doneOn: string
  contractor: string | null
  byCommunity: boolean
  description: string | null
  note: string | null
  // Der Schaden, zu dem die Arbeit gehört (#801, PR 7, Entwurf 8.1); ohne Fremdschlüssel (Schritt 0122), das
  // Repository leert den Verweis, wenn der Schaden wegfällt.
  damageId: string | null
}
// Die Arbeit, wie die Routen sie liefern: mit den Kennungen der verknüpften Kostenpositionen und, bei einer Prüfung
// oder Wartung für mehrere Geräte (Sammelerledigung, Tabelle `work_equipment`), den Geräten, für die sie `dutyKey`
// erledigt; dann ist `equipmentId` null. Ein einzelnes Gerät steht wie bisher in `equipmentId`, die Liste ist leer.
export type WorkEntry = Work & { costItemIds: string[], dutyEquipmentIds: string[] }

// Ein Schaden (#801, PR 7, Entwurf 8.1): am Haus, an einer Wohnung oder an einem Gerät (das Gerät bestimmt die Wohnung),
// wahlweise mit dem betroffenen bzw. verursachenden Mietverhältnis. **Kein Betrag und keine Erstattung am Schaden**
// (E4, E30): Kosten sind die Positionen seiner Arbeiten (`Work.damageId`), eine Erstattung der Versicherung eine
// Gutschrift auf demselben Weg. `reportedBy` ist ein freier Text (wer ihn gemeldet hat); eine Meldung durch den Mieter
// selbst gibt es nicht. `cause` mit Voreinstellung `unknown`; `insurance` `null` heißt nicht angegeben.
export type DamageCause = 'wear' | 'tenant' | 'thirdParty' | 'chance' | 'unknown'
export type DamageInsurance = 'none' | 'claimed' | 'paid' | 'refused'
export type DamageStatus = 'open' | 'commissioned' | 'done' | 'declined'
// Meldung (#893, Entwurf 2026-12-19-meldungen-design.md, E1): ein offenes Anliegen des Mieters, gespeichert als Zeile der
// Schäden mit `kind: 'request'`; `null` heißt Schaden. Eine Meldung hat keine Ursache (`unknown`) und keine Versicherung.
export type DamageKind = 'request'
export type Damage = {
  id: string
  propertyId: string
  unitId: string | null
  equipmentId: string | null
  tenancyId: string | null
  noticedOn: string
  reportedBy: string | null
  title: string
  description: string | null
  cause: DamageCause
  insurance: DamageInsurance | null
  status: DamageStatus
  doneOn: string | null
  kind: DamageKind | null
  // #901: wer beauftragt ist, freier Text wie an der Arbeit
  contractor: string | null
}

// Dienstleister (#901, shared/contractors.ts), für den ganzen Bestand
export type Contractor = {
  id: string
  name: string
  trade: string | null
  contactPerson: string | null
  address: string | null
  phone: string | null
  emergencyPhone: string | null
  email: string | null
  // Die Nummer, unter der die Firma den Vermieter führt
  customerNumber: string | null
  note: string | null
}
// `suggestions`: Namen, die an Arbeiten, Schäden und Meldungen schon stehen, ohne die angelegten;
// `vendors` die, die nur als Rechnungssteller an Kosten stehen (Versorger, Versicherung), und nicht noch einmal in `suggestions`
export type ContractorList = { contractors: Contractor[]; suggestions: string[]; vendors: string[] }

// Die Summe für die 15-%-Grenze nach § 6 Abs. 1 Nr. 1a EStG (#261, #801 PR 7, Entwurf 8.3), gerechnet vom Server
// (server/src/taxAcquisition.ts), nur mit Anschaffungskosten des Gebäudes und Eigentumsübergang bzw. Kaufvertrag am
// Objekt und nur in den Steuerjahren, die der Hinweis betrifft. Summiert wird nach Leistung, nicht nach Zahlung, in
// Cent und brutto (`totalCents`, mit Gutschriften); `exemptCents` ist der Teil aus Schäden durch Dritte, den Mieter oder
// Zufall, der nur bei Nachweis ausgenommen ist (BMF-Schreiben vom 26.01.2026, Rn. 61). `level`: `over` über der
// Grenze, `warn` ab `warnPercent` der Grenze, sonst `below`.
export type AcquisitionSum = {
  from: string
  until: string
  basis: 'transfer' | 'contract'
  buildingCostCents: number
  limitCents: number
  warnPercent: number
  totalCents: number
  exemptCents: number
  // Davon an Arbeiten der Art „Einbau“: kann Herstellungsaufwand sein (Erweiterung, § 255 Abs. 2 Satz 1 HGB), das
  // erkennt Mietfuchs nicht.
  installationCents: number
  items: number
  level: 'below' | 'warn' | 'over'
}

// Kosten je Wohnung (#801, PR 5, Entwurf 6.5, E11): je Wohnung bzw. „Ganzes Haus“ (`unitId` null) die im Steuerjahr
// abgeflossenen Beträge aus der Steuerübersicht, getrennt nach Betriebskosten und Erhaltung („Nicht umlagefähig“,
// „Entnahme Erhaltungsrücklage“), davon aus Arbeiten. Die Summe aller Zeilen ist die Bruttosumme der Positionen der
// Steuerübersicht (`totalCents`), vor Eigennutzung und vor der Verteilung nach § 82b EStDV.
export type CostsByUnitItem = {
  costItemId: string
  category: string
  description: string
  vendor: string | null
  invoiceFile: string | null
  amountCents: number
  maintenance: boolean
  // Die Arbeiten, auf die die Position verweist (Datum, Art, Ausführender)
  works: { id: string; doneOn: string; kind: WorkKind; contractor: string | null }[]
}
export type CostsByUnitRow = {
  unitId: string | null
  name: string
  runningCents: number
  maintenanceCents: number
  fromWorksCents: number
  totalCents: number
  items: CostsByUnitItem[]
}
export type CostsByUnit = {
  year: number
  rows: CostsByUnitRow[]
  totalCents: number
}

// Ein Wert aus dem Rechtsregister (shared/law/), wie ihn JSON speichern kann.
export type LawValue = number | string | boolean | null | readonly LawValue[] | { readonly [key: string]: LawValue }
// Ein Rechtswert, mit dem eine Abrechnung gerechnet hat (Heizung PR 1, Entwurf 4.4). `text` ist
// der Wert in Worten („15 %“), so wie er beim Rechnen dastand; er friert mit ein, damit eine
// spätere Fassung des Registers eine versandte Abrechnung nicht anders beschreibt.
export type AppliedValue = {
  id: string
  title: string
  norm: string
  cite: string
  value: LawValue
  text: string
  validFrom?: string
  validTo?: string
  // Vom Vermieter eingetragen, weil der amtliche Wert noch nicht im Programm stand (Heizung PR 17,
  // Entwurf 4.5); `source` ist seine Angabe, `enteredAt` der Tag des Eintrags.
  overridden?: { source: string; enteredAt: string }
  // Mit dem Wert wurde nur geprüft, nicht gerechnet (Durchsicht von S1-3, #316; `law(…, { check: true })`). Fehlt das Feld,
  // gilt die Art des Parameters (`frozenCheckOnly` in shared/law/register.ts).
  checkOnly?: boolean
}
// Ein vom Vermieter eingetragener Rechtswert (Heizung PR 17, Entwurf 4.5, 5.9): nur für überschreibbare
// Parameter und nur für ein Jahr, in dem das Register `null` hat. `validFrom` ist der 1. Januar.
export type LawOverride = { paramId: string; validFrom: string; value: number; source: string; enteredAt: string }
export type LawOverrideStatus = 'open' | 'entered' | 'superseded'
// Eine Zeile der Einstellungen: ein überschreibbarer Wert eines Jahres, amtlich oder eingetragen.
export type LawOverrideSlot = {
  paramId: string
  title: string
  norm: string
  reason: string
  year: number
  // Wie das Jahr zu lesen ist („2027“, beim Emissionshandel „für Rechnungen aus 2027 (Durchschnitt der
  // Versteigerungen 2026)“, Durchsicht von #246, R-W4).
  yearLabel: string
  validFrom: string
  official: number | null
  override: LawOverride | null
  status: LawOverrideStatus
}
// Datum des Rechtsregisters, die Regeln, die im Abrechnungsjahr gelten, und die Rechtswerte, mit
// denen gerechnet wurde. Wird mit der Abrechnung eingefroren, damit eine spätere Rechtsänderung
// eine versandte Abrechnung nicht rückwirkend anders erklärt. `values` ist optional, weil eine vor
// 0.11.0 abgeschlossene Abrechnung es nicht kennt.
export type LegalBasis = { asOf: string; rules: AppliedRule[]; values?: AppliedValue[] }

export type SuggestionScaling = 'none' | 'days' | 'mixed'

// #790: Vereinbarte (`agreedCents`, angerechnet ohne Jahreskorrektur) und gezahlte Vorauszahlungen eines Mieters im
// Zeitraum; `openCents` = vereinbart − gezahlt, nach der Tilgung des Mietkontos (§ 366 BGB). Die Wahl beim Abschließen:
// `paid` setzt die Jahreskorrektur auf `paidCents`, `agreed` lässt die Abrechnung bei `agreedCents`.
// `vatInvoice` (Integrationsdurchsicht Geld S1-10, M2): Der Mieter bekommt eine Rechnung mit Umsatzsteuer; dann gilt nur
// `paid`, denn die Rechnung darf nur Gezahltes als gezahlt ausweisen (BT-113, § 14 Abs. 5 Satz 2 UStG).
// `assumedCents` (#1119): der Teil von `paidCents` aus Monaten ab `assumedFrom`, die ein anderes Programm führt; er ist laut
// Vertrag angenommen, nicht erfasst. `recordedCents`: im Mietkonto erfasst. Alle drei nur, wenn es solche Monate gibt.
export type PrepaymentArrear = { tenancyId: string; tenantName: string; unitName: string; agreedCents: number; paidCents: number; openCents: number; vatInvoice?: true; recordedCents?: number; assumedCents?: number; assumedFrom?: string; assumedBy?: 'acquirer' }
export type PrepaymentChoice = 'paid' | 'agreed'

export type Settlement = {
  // Kalenderjahr, in dem der Abrechnungszeitraum beginnt (#208); bei einem Kalenderobjekt das
  // Abrechnungsjahr wie bisher.
  year: number
  // Tage des Abrechnungszeitraums (#208). Der Name stammt aus der Zeit, als jeder Zeitraum ein Jahr
  // war; ältere Tabs lesen ihn.
  daysInYear: number
  // Der Abrechnungszeitraum und das Ende der Frist nach § 556 Abs. 3 S. 2 BGB (#208). Eine vorher
  // abgeschlossene Abrechnung kennt beide nicht; die Route ergänzt sie aus dem Zeitraum.
  period: SettlementPeriod
  deadline: string
  // #1050: das Ende des folgenden Zeitraums (nach dem Rhythmus des Objekts bzw. der Anlage), für den Hinweis zum Monat der
  // neuen Vorauszahlung (`afterNextPeriodHint`). Wie `period` aus der Route, nie eingefroren; optional, weil der Server
  // `Settlement` auch ohne Route baut (calc.ts, Export, Testdaten) und dort kein folgender Zeitraum gefragt ist.
  nextPeriodTo?: string
  // Heizung PR 5. `heatingPeriods`: die eigenen Heizperioden, deren Heizkosten in dieser Abrechnung
  // stehen (Weg b). `separateHeating`: Heizperioden, die in diesem Zeitraum enden, aber getrennt
  // abgerechnet werden (Weg d), mit ihrer Frist. `scope`: gesetzt in der Heizkostenabrechnung.
  heatingPeriods?: HeatingPeriodRef[]
  separateHeating?: SeparateHeatingRef[]
  // Durchsicht #297 S-C: Lässt der Vorschlag nach § 560 Abs. 4 BGB die Heizkosten aus, weil die Heizung nach diesem
  // Zeitraum getrennt abgerechnet wird? Dann heißt er „für die übrigen Nebenkosten (ohne Heizung)“. Fehlt bei einer
  // vorher abgeschlossenen Abrechnung und in der Heizkostenabrechnung.
  suggestionWithoutHeating?: boolean
  // Nur gesetzt, wenn eine getrennte Heizkostenabrechnung in diesem Zeitraum endet und der Vorschlag die Heizung trotzdem enthält
  // (#1506: nur die alte Anlage rechnete getrennt ab, oder sie heizte darin nicht mehr). Abgeschlossene Abrechnungen von früher tragen es nicht.
  suggestionIncludesHeating?: true
  scope?: HeatingScopeRef
  statements: Statement[]
  landlord: { rows: SettlementRow[]; totalCents: number }
  // im Vermieteranteil enthaltener Eigenanteil selbstgenutzter Wohnungen
  selfUsedShareCents: number
  totalCostsCents: number
  // #1101: die Fläche, durch die eine Position nach Wohnfläche ohne Einschränkung der Teilnehmer geteilt wird (Summe
  // `areaM2 × Anteil am Zeitraum` über alle Einheiten der Abrechnungseinheit, `basisArea` in calc.ts). Für die Auswertung
  // „Betriebskosten je m²“. Optional, weil ein vorher abgeschlossener Stand sie nicht kennt.
  areaBasisM2?: number
  // Durchsicht #1101 (5): Einheiten dieser Basis ohne Wohnfläche (Garagen und Stellplätze ohne Bewohner ausgenommen), nur
  // wenn es welche gibt; sie fehlen im Nenner.
  areaBasisMissingUnits?: string[]
  // #760: Positionen, die ein Fehler der Berechnung aus der Verteilung nimmt (Betrag beim Vermieter mit Grund `noBasis`,
  // die Codes der Fehler, die Mietverhältnisse, die sie beteiligt hätte). Reine Anzeige der offenen Abrechnung; fehlt
  // ohne solchen Fehler und in jedem älteren Stand.
  undistributed?: UndistributedItem[]
  // #790: Mieter, deren Vorauszahlungen dieses Zeitraums laut Mietkonto nicht ganz gezahlt sind, ohne Jahreskorrektur
  // (dieselbe Bedingung wie der Hinweis `prepayment.arrears`). Das Abschließen verlangt je Mieter eine Wahl zwischen
  // `paidCents` und `agreedCents`. Fehlt ohne solchen Mieter und in jedem älteren Stand.
  prepaymentArrears?: PrepaymentArrear[]
  // die Texte der Hinweise, für ältere Tabs und für Abrechnungen, die vor #112 abgeschlossen wurden
  warnings: string[]
  // Optional, weil eine vor #112 abgeschlossene Abrechnung beide Felder nicht kennt.
  notices?: Notice[]
  legalBasis?: LegalBasis
  // Mietverhältnisse ohne Abrechnung (#93), mit ihrem Modell. Optional, weil eine vor #93
  // abgeschlossene Abrechnung das Feld nicht kennt.
  notSettled?: NotSettled[]
  // Einheiten ohne Fläche, die ausdrücklich mit 0 Personen genutzt werden (Garage, Stellplatz,
  // #135). Der Server entscheidet das (isGarageLike in calc.ts), das Cockpit übernimmt es.
  // Optional, weil eine vorher abgeschlossene Abrechnung das Feld nicht kennt.
  garageLikeUnitIds?: string[]
  // #316 (Durchsicht S2): alle Mietverhältnisse sind an ihrem letzten Tag im Zeitraum Gewerbe, Stellplatz oder Lager; § 556
  // Abs. 3 BGB gilt nicht, die Frist ist ein Anhalt (BGH XII ZR 22/07). Sonst fehlt das Feld.
  nonResidential?: true
  // Je Heizanlage und Heizperiode dieser Abrechnung, was der Druckblock braucht (Heizung PR 6,
  // Entwurf 5.7, 9.5). Optional, weil eine vorher abgeschlossene Abrechnung es nicht kennt und eine
  // Abrechnung ohne Heizanlage es nicht hat.
  heating?: HeatingStatement[]
  // gesetzt, wenn die Abrechnung abgeschlossen (eingefroren) ist
  closed: ClosedInfo | null
  // Nur abgeschlossen: die Version, die eingefroren hat (frozenStand.ts, `FROZEN_VERSION_FIELD`, seit #759); die Route
  // breitet den Stand aus. Der Druck entscheidet daran über den Wortlaut von damals (#1081, `printedSettlementTitle`).
  mietfuchsVersion?: string
  // Nur bei einer abgeschlossenen Abrechnung (#56): Was die heutige Berechnung je Mieter anders
  // ergäbe. Der eingefrorene Stand bleibt davon unberührt.
  deviation?: SettlementComparison
  // Das Anschreiben je Mietverhältnis (#415), nach Kennung des Mietverhältnisses. Die Route setzt es,
  // die Berechnung kennt es nicht; mit dem Abschluss friert es im Stand ein. Optional, weil eine vorher
  // abgeschlossene Abrechnung es nicht kennt (dann setzt die Route es aus den Vorgaben von Mietfuchs).
  letters?: Record<string, StatementLetter>
  // #762, Durchsicht M1: nur bei einer offenen Abrechnung, nur Anzeige (friert nie ein). Je Mietverhältnis, dessen Anschreiben
  // heute etwas anderes ankündigt als die schon in die Staffel übernommene Stufe dieser Abrechnung, oder deren Stufe nicht mehr
  // in der Staffel steht; der Brief nennt dann nicht den Monat der Übernahme (sonst wäre die Erhöhung rückwirkend).
  takenConflicts?: TakenConflict[]
  // #1013, Durchsicht D-S3: nur bei einer offenen Abrechnung, nur Anzeige. Je Mieter mit Guthaben die heute offene
  // Grundmiete fälliger Monate (Cent, über 0), wenn Mietfuchs das Mietkonto führt; danach bietet das Fenster die Aufrechnung an.
  offsetOpen?: Record<string, number>
  // #316 (S1-7.1): Mieter mit Umsatzsteuer, deren Rechnung (noch) nicht ausgestellt ist, mit dem Grund als Hinweis
  // (`vat.invoice-data-missing`, `vat.prepayment-invoice-unknown`). Offen: was beim Abschluss fehlen würde. Nur Anzeige.
  invoicePending?: PendingInvoice[]
  // #1021: Kostenarten, deren Abrechnung beim Abschließen vorbehalten wurde (shared/reservation.ts); fehlt ohne Vorbehalt.
  reservations?: string[]
}

// ---------- Nachberechnung zu einer Abrechnung unter Vorbehalt (#1021) ----------

// Eine Position der vorbehaltenen Kostenarten bei einem Mieter: was bisher abgerechnet war (Abrechnung und frühere
// Nachberechnungen), was die heutige Berechnung ergibt, und der Unterschied (positiv: der Mieter trägt mehr).
// `id` null: Heizkosten ohne Anlage. `part`: ob die Position der Brennstoff ist, die Heizkosten im Ganzen oder anderes.
export type RowHeatingPlant = { id: string | null; part: 'fuel' | 'whole' | 'other' }
export type SupplementRow = {
  costItemId: string
  category: string
  description: string
  keyLabel: string
  // Nur wenn bisher nach einem anderen Schlüssel umgelegt war
  beforeKeyLabel?: string
  basisText?: string
  totalCents: number
  beforeCents: number
  nowCents: number
  differenceCents: number
  // Lohnanteil nach § 35a EStG im heutigen Anteil und sein Unterschied zu bisher; fehlt ohne
  labor35aCents?: number
  laborDifferenceCents?: number
  labor35aKind?: Labor35aKind
  // Wie `SettlementRow.heatingPlant`, für die nächste Nachberechnung
  heatingPlant?: RowHeatingPlant
}
export type SupplementStatement = {
  tenancyId: string
  unitId: string
  tenantName: string
  unitName: string
  unitKind?: UnitKind
  rows: SupplementRow[]
  // Kostenarten mit Erhöhungen, die wegen der abgelaufenen Frist nicht gefordert werden, und deren Betrag; die Zeilen dieser
  // Erhöhungen stehen nicht im Schreiben und zählen nicht im Ergebnis
  withheld?: { categories: string[]; cents: number }
  // Wie `Statement.balanceCents`: positiv ein Guthaben des Mieters
  balanceCents: number
}
export type SupplementLetter = {
  subject: string
  salutation: string
  intro: string
  // Sätze nach der Aufstellung: Ergebnis, Verzicht wegen Frist, § 35a EStG, Belege, Schluss
  result: string
  after: string[]
  greeting: string
  signature: string
  purpose: string
  debit?: true
  printDays: { deadlineDays: number | null; creditDays?: number; debitDays?: number }
  values: Pick<StatementLetter['values'], 'IBAN' | 'Vermieter'>
  sender?: StatementLetter['sender']
  recipient?: string[]
}
// Der Stand, der mit der Nachberechnung einfriert.
export type SupplementStand = {
  title: string
  categories: string[]
  // Eingang der Unterlagen, wenn angegeben, und der Tag, bis zu dem eine Nachzahlung zugehen muss (nur Wohnraum)
  receivedOn: string | null
  limit: string
  statements: SupplementStatement[]
  letters: Record<string, SupplementLetter>
}
// `keep`: warum sie sich gerade nicht löschen lässt (zugeordnete Zahlung oder Ratenvereinbarung)
export type Supplement = { id: string; createdAt: string; sentAt: string | null; stand: SupplementStand; keep?: string }
export type SupplementPreview = {
  stand: SupplementStand
  // Was der Vermieter vorher wissen soll, als ganze Sätze
  notes: string[]
  // Erhöhungen, die nach Ablauf der Frist kämen (Wohnraum), gleich ob sie zurückgehalten sind
  lateCents: number
  // Was davon schon bei einer früheren Nachberechnung zurückblieb, je Mieter. Fehlt ohne.
  lateEarlier?: { tenantName: string; cents: number }[]
  // Guthaben, das nicht in der Nachberechnung steht und gesondert zu erstatten ist (`notes` sagt warum), vor dem CO₂-Abzug. Fehlt ohne.
  separate?: { categories: string[]; cents: number }
  // Nach Ablauf der Frist: neue Positionen, die eine entfallene derselben Kostenart ersetzen können. Fehlt, wenn es keine gibt.
  replacements?: SupplementReplacement[]
  // #1373: woher der Unterschied kommt, und welcher Teil des Ergebnisses aller Mieter aus der Rechnung von Mietfuchs stammt
  // (positiv: zu ihren Gunsten). Fehlt ohne Unterschied; `calculationCents` fehlt, wenn es sich nicht feststellen lässt.
  cause?: { kind: DeviationCause; calculationCents?: number; unknownReason?: 'tooManyChanges' }
  token: string
}
// `suggested`: die einzige mit passender Bezeichnung; gerechnet wird damit erst, wenn der Vermieter sie bestätigt (`replaces` im Rumpf)
export type SupplementReplacement = {
  costItemId: string
  category: string
  description: string
  totalCents: number
  // `lessCents`: um so viel sinkt das Guthaben aller Mieter zusammen, wenn sie zugeordnet wird
  options: { costItemId: string; description: string; totalCents: number; lessCents: number }[]
  suggested?: string
}
// Antwort von `GET /api/settlement/:period/supplements`
export type SupplementsAnswer = {
  reservations: string[]
  // noch in keiner Nachberechnung
  open: string[]
  deadline: string
  deadlinePassed: boolean
  supplements: Supplement[]
}

export type PendingInvoice = { tenancyId: string; tenantName: string; notices: Notice[] }

// Was „In die Staffel übernehmen“ für ein Mietverhältnis und eine Abrechnung übernommen hat (#762): Monat und Betrag, bei zwei
// Staffeln der Teil für Heizung. Getrennt von der Wahl des Nutzers (`LetterAdjustment`).
export type TakenStep = { from: string; cents: number; heatingCents: number | null }
export type TakenConflict = {
  tenancyId: string
  tenantName: string
  unitName: string
  takenFrom: string
  takenCents: number
  // Was das Anschreiben heute ankündigt (Betrag und, aus dem heutigen Tag, Monat)
  newCents: number
  newFrom: string
  // Die übernommene Stufe steht in diesem Monat nicht mehr so in der Staffel
  stageGone: boolean
}

// ---------- Anschreiben zur Abrechnung (#415) ----------

// Die Bausteine des Anschreibens. Welcher erscheint, entscheidet Mietfuchs (`chooseLetterBlocks` in
// shared/letter.ts): Guthaben nur bei Guthaben, die Anpassung nur, wenn eine gewählt ist.
export type LetterBlock =
  | 'subject' | 'salutation' | 'intro'
  | 'credit' | 'backPayment' | 'balanced'
  // #691: Guthaben bei beendetem Mietverhältnis (fragt nach der Bankverbindung statt „mit der nächsten Mietzahlung verrechnet“)
  | 'creditMovedOut'
  // #945: Nachzahlung eines Mieters, der per SEPA-Lastschrift zahlt (kündigt den Einzug an statt um Überweisung zu bitten)
  | 'backPaymentDebit'
  // #1013: Guthaben, mit dem der Vermieter gegen offene Grundmiete fälliger Monate aufrechnet (nur gewählt, nie vorgewählt)
  | 'creditOffset'
  | 'adjustSuggestion' | 'adjustCustom'
  | 'receipts' | 'attachments'
  // Verwendungszweck des Zahlungs-QR-Codes (#624): kein Absatz, nur im Code und im Kasten daneben
  | 'paymentPurpose'
  | 'closing' | 'greeting' | 'signature'
// Die Platzhalter, die ein Baustein enthalten darf, geschrieben als `{Name}`.
export type LetterField =
  | 'Name' | 'Wohnung' | 'Objekt' | 'Abrechnung' | 'Zeitraum'
  | 'Kosten' | 'Vorauszahlungen' | 'Betrag' | 'Zahlungsfrist'
  | 'IBAN' | 'Konto' | 'Vermieter' | 'Anrede'
  | 'Vorauszahlungsart' | 'VorauszahlungBisher' | 'VorauszahlungNeu' | 'Grundlage' | 'AnpassungAb'
  | 'AnzahlBelege' | 'Datum'
  // #316 (S1-6b): Rechnung bei einem Mieter mit Umsatzsteuer; ohne Steuer leer
  | 'Rechnungsnummer' | 'SteuernummerVermieter' | 'ErgebnisNetto' | 'ErgebnisUmsatzsteuer'
  // #704: der Satz zu den beiden Teilen der neuen Vorauszahlung, leer ohne Aufteilung
  | 'Aufteilung'
  // #903: zum Guthaben nach dem Auszug die Endung der IBAN des Mieters oder die Bitte um seine Bankverbindung
  | 'BankverbindungMieter'
  // #897: der Satz zur Kaution nach dem Auszug, leer ohne eine Kaution in Geld, die noch nicht abgerechnet ist
  | 'Kaution'
  // #945: bei Lastschrift der Tag des Einzugs (setzt erst der Druck ein, wie `Datum`) und das Konto des Mieters (IBAN-Endung)
  | 'Einzugstag' | 'Einzugskonto'
  // #1013: die aufgerechneten Monate mit Beträgen und der Satz zum Rest, nur im Baustein `creditOffset`
  | 'Aufrechnung' | 'AufrechnungRest'
  // #1038: Tag der Zahlung einer Nachzahlung und Tag der Erstattung eines Guthabens; setzt erst der Druck ein, wie `Datum`
  | 'Zahlungstag' | 'Erstattungstag'
  // #1011: die Mieternummer beim Mietverhältnis, leer ohne
  | 'Mieternummer'
// Die Platzhalter, deren Wert ein Anschreiben nur trägt, wenn er vom Druck ohne Angabe abweicht (`StatementLetter.values`).
// `Einzugstag` (#945) trägt es nie: Ihn setzt der Druck aus dem Datum des Briefs ein.
// `Zahlungstag` und `Erstattungstag` (#1038) ebenso nie.
export type LaterLetterField = 'BankverbindungMieter' | 'Kaution' | 'Einzugstag' | 'Einzugskonto' | 'Aufrechnung' | 'AufrechnungRest' | 'Zahlungstag' | 'Erstattungstag' | 'Mieternummer'
// Eigene Texte einer Ebene: ein fehlender Baustein heißt „die Ebene darüber gilt“, ein leerer Text
// „bewusst weggelassen“.
export type LetterTexts = Partial<Record<LetterBlock, string>>
// Die Anpassung der Vorauszahlung nach § 560 Abs. 4 BGB je Mieter: keine, der Vorschlag von Mietfuchs
// oder ein eigener Betrag (Cent je Monat).
export type LetterAdjustmentMode = 'none' | 'suggestion' | 'custom'
// `from` (#317): der Monat ('JJJJ-MM'), ab dem die neue Vorauszahlung gilt; `null` oder fehlend heißt die Vorgabe
// von Mietfuchs, der übernächste Monat nach dem Tag des Briefs.
// `heatingCents` (#704): beim eigenen Betrag der Teil für Heizung und Warmwasser, wenn das Mietverhältnis zwei Staffeln
// führt; fehlt er, nennt das Schreiben keine Teile.
export type LetterAdjustment = { mode: LetterAdjustmentMode; cents: number | null; from?: string | null; heatingCents?: number | null }
// Das Anschreiben eines Mietverhältnisses, wie es gedruckt wird. `texts`: jeder Baustein mit
// eingesetzten Werten; nur `{Datum}` und `{AnzahlBelege}` stehen noch darin, denn sie gehören zum
// Druck (Versanddatum, mitgedruckte Belege). `adjustment`: die gewählte Anpassung mit dem neuen Betrag
// (`newCents` null, wenn keine angekündigt wird). `values`: die eingesetzten Werte, für die Vorschau
// beim Bearbeiten.
export type StatementLetter = {
  texts: Record<LetterBlock, string>
  // `from` (#317): der Monat, den das Schreiben nennt ('JJJJ-MM', `null` ohne Anpassung). Fehlt er, ist das Anschreiben
  // vor #317 eingefroren und nannte „ab dem übernächsten Monat“.
  // `heatingCents` (#704): der Teil von `newCents` für Heizung und Warmwasser, wenn das Schreiben die Anpassung je Teil
  // nennt (zwei Staffeln in einer Gesamtabrechnung); sonst `null` oder fehlend.
  // `coversWater` (#712): `heatingCents` gilt Heizung, Warmwasser und Wasser/Abwasser; nur neben `heatingCents`, nur `true`.
  // `beforeCents` und `heatingBeforeCents` (#773): die monatliche Vorauszahlung (und ihr Teil für Heizung und Warmwasser) im
  // Monat vor `from`, also was der Mieter zuletzt zahlt; nur bei einer angekündigten Anpassung, mit dem Abschluss
  // eingefroren. Ein früher abgeschlossenes Anschreiben trägt sie nicht.
  // `basis` (#316, Stelle 13): netto oder brutto wie die Staffel (`Statement.prepaymentBasis`); nur bei einem Mieter mit
  // Umsatzsteuer, sonst fehlt es (brutto wie bisher).
  adjustment: { mode: LetterAdjustmentMode; newCents: number | null; from?: string | null; heatingCents?: number | null; coversWater?: boolean; beforeCents?: number | null; heatingBeforeCents?: number | null; basis?: 'net' | 'gross'; withheld?: AdjustWithheldInfo }
  // `BankverbindungMieter` (#903) und `Kaution` (#897) stehen nur, wo sie vom Druck ohne Angabe abweichen (Endung einer IBAN,
  // offene Kaution): So bleiben Anschreiben ohne ausgezogenen Mieter Wert für Wert wie vorher. Vorher eingefrorene tragen sie nie.
  values: Omit<Record<LetterField, string>, LaterLetterField> & Partial<Record<LaterLetterField, string>>
  // Absender, Rücksendeangabe und Anschrift, wie gedruckt; mit dem Abschluss eingefroren (Durchsicht S2).
  // Optional, weil Abschlüsse aus der ersten Fassung von #415 sie nicht kennen.
  // `address` und `footer` (Teil 2): Anschrift des Vermieters unter dem Namen im Kopf und die Fußzeile mit
  // Kontakt und Bank; fehlen sie (Abschluss aus Teil 1), gilt der heutige Stand.
  // `contact` (Druck, #415): Telefon und E-Mail des Vermieters für den Informationsblock; fehlt es, ist das Anschreiben vorher
  // eingefroren, und der Block nennt nur Ansprechpartner und Datum.
  sender?: { name: string; returnLine: string; address?: string; contact?: string; footer?: string }
  recipient?: string[]
  // Druck (#415): Anschrift des Objekts und Wohnfläche der Wohnung für den Kopf der Aufstellung (`areaM2` null ohne Fläche),
  // dazu je Position mit Lohnanteil nach § 35a EStG Rechnungsbetrag und Lohnanteil der Rechnung. Mit dem Anschreiben
  // eingefroren; fehlen sie (vorher abgeschlossen), druckt die Aufstellung ohne diese Angaben.
  // `areaEstimated` (#1627): Die Fläche rechnet mit einer Schätzung für ein Zimmer mit 0 m²; fehlt in einem früheren Abschluss.
  premises?: { address: string; areaM2: number | null; areaEstimated?: true }
  labor35a?: Record<string, { amountCents: number; laborCents: number }>
  // #691: Das Mietverhältnis endet im abgerechneten Zeitraum oder vor dem Tag des Briefs; ein Guthaben steht dann im
  // Baustein `creditMovedOut`. Nur gesetzt, wenn es so ist; ein vorher eingefrorenes Anschreiben kennt die Angabe nicht.
  ended?: true
  // #945: Der Mieter zahlt per SEPA-Lastschrift; eine Nachzahlung steht dann im Baustein `backPaymentDebit` (Einzug statt
  // Überweisung, kein Zahlungs-QR-Code). Nur gesetzt, wenn es so ist; friert mit ein, ein vorher eingefrorenes kennt es nicht.
  debit?: true
  // #1013: Die gewählte Aufrechnung, wenn sie möglich war (Guthaben, offene Grundmiete am Tag des Briefs); das Guthaben steht
  // dann im Baustein `creditOffset`. Friert mit ein; ein vorher eingefrorenes Anschreiben kennt es nicht.
  offset?: LetterOffset
  // #1038: die Tage bis zur Erstattung und bis zum Einzug, wenn die Vorlage sie festlegt (`LetterDates`); fehlt eine Angabe,
  // gilt wie bisher die Zahlungsfrist (`values.Zahlungsfrist`). Friert mit ein; ein vorher eingefrorenes kennt es nicht.
  // `adjustFromMonths` nur, wenn die Vorgabe vom übernächsten Monat abweicht: Gegen sie prüft der Versand (prepaymentSteps).
  dates?: { creditDays?: number; debitDays?: number; adjustFromMonths?: number }
  // #316 (S1-7.2): Trägt der Stand eine Berichtigung (Art K), die Angaben für den festen Absatz dazu. Kein Baustein mit
  // eigenem Text und nie eingefroren: Der Server liest sie beim Lesen eines Abschlusses aus dem Archiv
  // (`withArchivedLetters`), wie die Nummer in `{Rechnungsnummer}`.
  correction?: LetterCorrection
  // #1021: Der feste Satz zu den vorbehaltenen Kostenarten (`reservationParagraph`), mit dem Abschluss eingefroren; fehlt ohne.
  reservation?: string
}
// ---------- Anpassung in die Staffel übernehmen (#317) ----------

// Je Mieter einer abgeschlossenen Abrechnung, deren Anschreiben eine neue Vorauszahlung ankündigt: in welche Staffel sie
// gehört (`prepayments`, bei der Heizkostenabrechnung nach Weg d `heatingPrepayments`), ab welchem Monat, und ob sie
// dort schon steht. `announcedFrom`: der Monat im Schreiben, `null` bei einem Anschreiben von vor #317 („ab dem
// übernächsten Monat“). `existing`: Stufen der Staffel ab diesem Monat. `notes`: ganze Sätze zum Monat (Versand,
// Zugang, Abweichung vom Schreiben). `overdue`: der Monat hat begonnen, und die Staffel nennt einen anderen Betrag.
export type PrepaymentStepSchedule = 'prepayments' | 'heatingPrepayments'
export type PrepaymentStepItem = {
  tenancyId: string
  tenantName: string
  unitName: string
  schedule: PrepaymentStepSchedule
  cents: number
  from: string
  announcedFrom: string | null
  currentCents: number
  state: 'taken' | 'pending' | 'blocked'
  blocked?: string
  // Durchsicht zu PR #435: gesperrt, weil der Monat im abgerechneten Zeitraum liegt; mit „Ab Monat“ zu beheben.
  fixMonth?: boolean
  existing: PrepaymentEntry[]
  // Stufen zwischen dem Ende des abgerechneten Zeitraums und dem Monat (S2): womöglich schon eine Anpassung aus ihr.
  earlier: PrepaymentEntry[]
  notes: string[]
  overdue: boolean
  // #704: Nennt das Schreiben einer Gesamtabrechnung die Teile für zwei Staffeln, ist `cents` der Teil der übrigen
  // Nebenkosten (Staffel `prepayments`) und `heating` der für Heizung und Warmwasser, mit Stand und Stufen der Heizstaffel.
  // Übernommen (`taken`) ist erst, wenn beide Staffeln ihren Betrag tragen.
  // `coversWater` (#712): Der zweite Teil gilt laut dem abgeschlossenen Schreiben auch Wasser/Abwasser.
  heating?: { cents: number; currentCents: number; existing: PrepaymentEntry[]; earlier: PrepaymentEntry[]; coversWater?: boolean }
}
// `errors`: Titel der Fehler der eingefrorenen Abrechnung (`blockingErrors`). `token`: Marke des Plans; übernommen
// wird nur mit der Marke des Plans, den der Vermieter gesehen hat.
export type PrepaymentStepPlan = { items: PrepaymentStepItem[]; errors: string[]; sentAt: string | null; token: string }

// Was ein Mieter beim Drucken einmalig abweichend festgelegt hat, für diese Abrechnung (#415).
// `offset` (#1013): Der Vermieter will ein Guthaben gegen offene Grundmiete aufrechnen (Baustein `creditOffset`); nur
// gesetzt, wenn gewählt.
export type TenancyLetter = { texts: LetterTexts; adjustment: LetterAdjustment | null; offset?: true }
// #1013: Die Aufrechnung im Anschreiben, wie sie mit ihm einfriert: je Monat ('JJJJ-MM') der aufgerechnete Teil der offenen
// Grundmiete, älteste zuerst; `cents` die Summe, `creditCents` das Guthaben, `openAfterCents` die Grundmiete fälliger Monate,
// die danach offen bleibt. Was dem Mieter bleibt, ist `creditCents - cents`. Mit dem Versanddatum entstehen daraus die
// gebundenen Buchungen im Mietkonto (server/src/letterOffset.ts).
export type LetterOffset = { months: { month: string; cents: number }[]; cents: number; creditCents: number; openAfterCents: number }
// #947: Vorgaben der Vorlage für die Anpassung der Vorauszahlung, die gelten, solange am Mieter nichts gewählt ist:
// Erhöhungen bzw. Senkungen überhaupt vorschlagen, erst ab einer Änderung von mindestens so viel Cent im Monat, und der
// Schritt, auf den der Vorschlag gerundet wird. Regeln und Vorgaben in shared/adjustRules.ts.
export type AdjustRules = { raise: boolean; lower: boolean; raiseMinCents: number; lowerMinCents: number; stepCents: number }
// Eine Ebene (alle Objekte, Objekt): `null` oder fehlend heißt „die Ebene darüber gilt“.
export type AdjustRulesLayer = { [K in keyof AdjustRules]?: AdjustRules[K] | null }
// #1038: Termine der Vorlage des Anschreibens (shared/letterDates.ts): Tage vom Datum des Briefs bis zur Erstattung eines
// Guthabens (`{Erstattungstag}`) und bis zum Einzug per Lastschrift (`{Einzugstag}`, mindestens 14), je `null` heißt „wie
// die Zahlungsfrist“; Monate vom Brief bis zur neuen Vorauszahlung (Vorgabe 2, der übernächste Monat).
export type LetterDates = { creditDays: number | null; debitDays: number | null; adjustFromMonths: number }
// Eine Ebene (alle Objekte, Objekt): `null` oder fehlend heißt „die Ebene darüber gilt“.
export type LetterDatesLayer = { creditDays?: number | null; debitDays?: number | null; adjustFromMonths?: number | null }
// Warum die Vorgabe den Vorschlag zurückhält (`withheldBy`), und am Brief (`StatementLetter.adjustment.withheld`, nur dann)
// mit dem gerundeten Vorschlag, dem „bisher“ und der Schwelle der Richtung: Seitenfenster, Tabelle der Seite Abrechnung und
// „Ergebnis je Mieter“ nennen so die Entscheidung des Servers, statt sie nachzurechnen. Friert mit dem Brief ein.
export type AdjustWithheld = 'raiseOff' | 'lowerOff' | 'raiseBelow' | 'lowerBelow'
export type AdjustWithheldInfo = { reason: AdjustWithheld; suggestedCents: number; beforeCents: number; minCents: number }
// Die Ebenen für das Bearbeiten: Vorgaben von Mietfuchs, die der Installation, die des Objekts.
export type LetterTemplates = {
  defaults: Record<LetterBlock, string>
  installation: LetterTexts
  property: LetterTexts | null
  // Vorgabe für die Anpassung der Vorauszahlung (Einstellungen, früher `printAdjustSuggestion`)
  adjustDefault: 'none' | 'suggestion'
  // Teil 2: „Anschreiben mitdrucken“ der Installation und am Objekt (`null`: wie die Vorgabe). Optional, weil ein
  // älterer Server sie nicht kennt; dann wird mitgedruckt.
  printLetter?: boolean
  propertyPrintLetter?: boolean | null
  // #947: die Vorgaben der Anpassung je Ebene und was für die gefragte Ebene gilt. Optional, weil ein älterer Server sie
  // nicht kennt; dann gelten die Vorgaben von Mietfuchs.
  adjustRules?: { installation: AdjustRulesLayer; property: AdjustRulesLayer | null; effective: AdjustRules }
  // #1038: die Termine je Ebene und was für die gefragte Ebene gilt; optional wie `adjustRules`.
  letterDates?: { installation: LetterDatesLayer; property: LetterDatesLayer | null; effective: LetterDates }
}

// Teil 2b von #415: Logo und Briefpapier. Die Dateien liegen im Datenordner (`briefpapier/`), Namen vergibt der Server
// (shared/letterDesign.ts). Druck, kein Inhalt: Die Gestaltung friert mit dem Abschluss nicht ein.
export type LetterDesignFileType = 'png' | 'jpg' | 'pdf'
export type LetterDesignFile = { file: string; type: LetterDesignFileType }
// Briefpapier der Folgeseiten: dasselbe wie die erste Seite, ein zweites oder keines
export type LetterPaperNext = 'same' | 'other' | 'none'
// Ränder des Textbereichs in Millimetern ab der Blattkante, nur mit Briefpapier
export type LetterMargins = { top: number; right: number; bottom: number; left: number }
export type LetterDesign = {
  logo: LetterDesignFile | null
  paper: LetterDesignFile | null
  paperNext: LetterPaperNext
  paperNextFile: LetterDesignFile | null
  margins: LetterMargins
}
// Die Vorgabe der Installation und, falls das Objekt eine eigene hat, die des Objekts (`null`: die Vorgabe gilt).
// `missing`: Dateien, die eine Gestaltung nennt, die im Datenordner aber fehlen (nach einer Vorversion, aus einem Archiv
// ohne sie oder von Hand gelöscht); sie stehen dann als `null` darin, gedruckt wird ohne sie (Durchsicht M2).
export type LetterDesigns = { installation: LetterDesign; property: LetterDesign | null; missing?: string[] }

// Abweichung eines Mietverhältnisses zwischen eingefrorenem und heutigem Saldo (#56). Salden wie
// in der Abrechnung: über null Guthaben des Mieters, unter null Nachzahlung. `null` heißt, das
// Mietverhältnis steht nur auf einer der beiden Seiten.
export type SettlementDeviation = {
  tenancyId: string
  tenantName: string
  unitName: string
  frozenBalanceCents: number | null
  currentBalanceCents: number | null
  // heute minus eingefroren; über null zugunsten des Mieters
  differenceCents: number
  // `added` und `removed`: nur auf einer Seite, also nichts nachgerechnet (etwa eine Wohnung, die
  // das Objekt gewechselt hat). Eine Richtung wäre dort kein Befund.
  direction: 'tenant' | 'landlord' | 'added' | 'removed'
  // Umsatzsteuer (#316, S1-6c): netto und Steuer im Saldo (`charge.balance`) beider Stände, nur wenn der Mieter auf beiden
  // Seiten steht und eine davon Umsatzsteuer trägt. Weicht nur die Steuer ab, ist `differenceCents` 0.
  vat?: { frozenNetCents: number; frozenVatCents: number; currentNetCents: number; currentVatCents: number }
  // Die Nummer der Rechnung im abgeschlossenen Stand: Eine neue Fassung ist dann eine Berichtigung (Spezifikation 5.6).
  invoiceNumber?: string
  // #1373: höchstens ein Cent bei denselben Kosten und Vorauszahlungen, also nur gerundet; keine Warnung, keine Nachberechnung
  rounding?: true
  // #1373: woher der Unterschied kommt, und welcher Teil von `differenceCents` aus der Rechnung von Mietfuchs stammt (der Rest
  // aus geänderten Angaben). Fehlt, wenn es sich nicht feststellen lässt.
  cause?: 'calculation' | 'inputs' | 'both'
  calculationCents?: number
}
// #1373: `calculation` nur die Rechnung von Mietfuchs, `inputs` nur geänderte Angaben, `unknown`: nicht feststellbar
export type DeviationCause = 'calculation' | 'inputs' | 'both' | 'unknown'
// Ein Rechtswert, der heute anders lautet als beim Abschluss (Heizung PR 1, Entwurf 4.4): Das
// Register hat eine neue Fassung bekommen, etwa nach einer Berichtigung. Die Texte stammen aus der
// eingefrorenen und aus der heutigen Abrechnung.
// `checkOnly`: ein Wert, mit dem die Abrechnung nur geprüft und nichts gerechnet hat (Heizung PR 17,
// Durchsicht von #246, G-K6); fehlt bei allen übrigen.
export type LawValueChange = { id: string; title: string; frozenText: string; currentText: string; checkOnly?: true }
export type SettlementComparison = {
  // false, wenn sich der eingefrorene Stand nicht lesen ließ; dann ist „keine Abweichung“ keine
  // Auskunft, und die Oberfläche sagt das.
  comparable: boolean
  deviations: SettlementDeviation[]
  // Leer, wenn nichts abweicht oder der eingefrorene Stand keine Rechtswerte kennt (vor 0.11.0).
  valueChanges: LawValueChange[]
  // Ende der Abrechnungsfrist nach § 556 Abs. 3 BGB und ob es vorbei ist
  deadline: string
  deadlinePassed: boolean
  // #1373: der Grund über alle Abweichungen (ohne die gerundeten, solange es andere gibt); fehlt ohne Abweichung. Dazu die
  // Versionen von Mietfuchs beim Abschluss (`null`: vor 0.20.0, der Stand nennt keine) und heute.
  cause?: DeviationCause
  // nur bei `unknown`: Seit dem Abschluss wurde mehr geändert, als Mietfuchs dafür nachrechnet
  unknownReason?: 'tooManyChanges'
  versions?: { closed: string | null; current: string }
}

// ---------- Umsatzsteuer (#316, Spezifikation docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, 5.2 bis 5.6) ----------
//
// Stufe 0: nur die Typen, noch an keinem Mietverhältnis und keiner Einheit (Plan, Entscheidung E1). Die Felder kommen
// mit dem Speicher in Stufe 1; bis dahin liest sie nur die reine Regel in shared/vat.ts.

// Art der Einheit; `null` an der Einheit heißt „nicht angegeben“ und rechnet wie bisher.
export type UnitKind = 'wohnung' | 'gewerbe' | 'stellplatz' | 'lager'
// Eine Stufe der Art, gilt ab dem Tag `from` (JJJJ-MM-TT).
export type UnitKindChange = { from: string; kind: UnitKind }
// Wie das Mietverhältnis umsatzsteuerlich vermietet: steuerfrei (§ 4 Nr. 12 UStG), Stellplatz an Dritte (steuerpflichtig
// kraft Gesetzes) oder mit Option (§ 9 UStG).
export type VatTreatmentKind = 'exempt' | 'parking' | 'opted'
// Ob der Mietvertrag die Umsatzsteuer zusätzlich vereinbart.
export type VatOnTop = 'yes' | 'no' | 'unknown'
// Warum die Umsatzsteuer endet: Nutzung entfällt, Option zurückgenommen, Vertrag endet (15.16).
export type VatEndReason = 'usageLeft' | 'withdrawn' | 'contractEnd' | 'misentered'
// Eine Stufe der Steuerstaffel eines Mietverhältnisses, gilt ab dem Monat `from` (JJJJ-MM).
export type TenancyVatStep = {
  from: string
  treatment: VatTreatmentKind
  onTop: VatOnTop
  optedAreaM2: number | null
  endReason: VatEndReason | null
  consentOn: string | null
  // Ob die Beträge der Staffeln netto erfasst sind (`net`, Umstieg bestätigt) oder noch brutto wie bisher (`gross`, 15.11).
  // Bei `gross` kommt keine Steuer hinzu, auch wenn `onTop` „zuzüglich“ sagt (Plan E21; `vatTreatmentAt`). Fehlt das Feld,
  // gilt `net`. Noch ohne Formular (S1-4).
  amountsBasis?: 'gross' | 'net'
}
// Die jährliche Bestätigung des Mieters, dass er die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen.
// `partial` gehört zur Teiloption (Stufe 2).
export type VatConfirmation = { year: number; answer: 'yes' | 'partial' | 'no'; areaM2: number | null; confirmedOn: string }
// Status des Vermieters; `none` ist die Voreinstellung und rechnet wie bisher.
export type LandlordVatStatus = 'none' | 'smallBusiness' | 'regular'
// Eine Stufe des Status, gilt ab dem Tag `from` (JJJJ-MM-TT).
export type LandlordVatStep = { from: string; status: LandlordVatStatus }
// Ob über die Vorauszahlungen Rechnungen bestehen (§ 14 Abs. 5 Satz 2 UStG, 15.14), ab dem Monat `from`.
// `scope` (Plan E27): `heating` für die Heizvorauszahlung einer getrennten Heizkostenabrechnung, sonst (fehlt oder `all`)
// alle Vorauszahlungen, ohne eigene Stufe `heating` also auch die Heizvorauszahlung (`prepaymentInvoicedAt` in shared/vat.ts).
export type PrepaymentInvoicedStep = { from: string; answer: 'yes' | 'no' | 'unknown'; scope?: 'all' | 'heating' }
// Warum ein Monat trotz Angabe steuerfrei bleibt (Tabelle 5.3); jeder Rückfall wird mit Betrag gemeldet. Dazu
// `option-partial` (Bestätigung nur für einen Teil der Räume, Teiloption erst Stufe 2) und `before-register` (Monat vor
// der ersten Fassung des Regelsatzes im Rechtsregister, vor 2007; ohne Betrag, weil der Satz fehlt).
// `parking-not-parking` (#890, Durchsicht M1): Stufe `parking` an einer Einheit, die nicht die Art Stellplatz hat.
export type VatFallback = 'status-missing' | 'option-small-business' | 'option-on-home' | 'option-refused' | 'option-partial' | 'parking-not-parking' | 'before-register'
// Die Behandlung eines Monats (JJJJ-MM). `rate` in Prozent, 0 wenn steuerfrei; `share` der steuerpflichtige Anteil
// (Stufe 1 immer 1); `wouldBeRate` der Satz, den der Monat ohne Rückfall hätte, für bezifferte Hinweise.
export type MonthVat = { month: string; taxable: boolean; rate: number; share: number; onTop: VatOnTop; fallback: VatFallback | null; wouldBeRate: number }
// Entgelt und Steuer eines Satzes, in Cent, getrennt nach Art (Durchsicht von S1-3, S4): `included` heißt, die Steuer ist
// aus dem Betrag herausgerechnet (Zuschlag nicht vereinbart, E21); sonst kam sie hinzu. Je Eintrag einmal gerundet.
export type VatByRate = { rate: number; included: boolean; netCents: number; vatCents: number }
// Was der Mieter trägt, in genau einem Feld am Statement (5.5), alle Beträge in Cent. `assignedInputVatCents`: die
// zugeordnete Vorsteuer, für Rechenweg und Invariante I2.
//
// Vorauszahlungen und Saldo (Plan E22, Entscheidung aus der Durchsicht von S1-3):
// - `balance` ist der zivilrechtliche Saldo wie bisher: `balance.grossCents = Statement.balanceCents = prepaymentCents −
//   costsCents`, mit `prepaymentCents` aus dem Soll (I4a; Spezifikation 5.5, 6.1 Nr. 5). `balance.netCents +
//   balance.vatCents = balance.grossCents`.
// - `prepayment` ist nur das Vereinnahmte (§ 14 Abs. 5 Satz 2 UStG: „vereinnahmten“), mit der Steuer im Gezahlten
//   (`vatInPaid`); das offene Soll steht in `openGrossCents`/`openVatCents`: `prepayment.grossCents + openGrossCents =
//   prepaymentCents` (I4b). Der offene Rest bleibt Forderung, Hinweis `vat.prepayment-unpaid` (ab S1-6a).
// - Die Rechnung fordert `costsCents − prepayment.grossCents` (`invoicePayableCents`); mit offenem Soll ist das mehr als
//   der Saldo, um genau das Offene. Prüfen: `chargeInvariantProblems` in shared/vat.ts.
export type StatementCharge = {
  costsCents: number
  netCents: number
  exemptCents: number
  outputVatCents: number
  assignedInputVatCents: number
  byRate: VatByRate[]
  prepayment: { grossCents: number; netCents: number; vatCents: number; invoiced: boolean; openGrossCents: number; openVatCents: number }
  balance: { grossCents: number; netCents: number; vatCents: number }
}
// Art der Rechnung in der Nummer (5.6): Betriebskosten, Heizkosten, Dauerrechnung, Berichtigung.
export type InvoiceKind = 'B' | 'H' | 'D' | 'K'
export type StatementInvoice = { number: string; kind: InvoiceKind; issuedAt: string; corrects: string | null; eInvoiceFile: string | null }
// Grund einer Berichtigung (S1-7.2, Spezifikation 5.6): Rücknahme der Option (§ 14c Abs. 1 Satz 3 UStG), Wegfall der
// Voraussetzungen beim Mieter (Satz 2), falsch eingetragene Monate (N2, behandelt wie die Rücknahme) oder eine andere
// Änderung nach dem Wiederöffnen. Die erste Rechnung trägt `null`.
export type InvoiceReason = 'withdrawn' | 'usageLeft' | 'misentered' | 'reopen'
// Was das Anschreiben einer Berichtigung (Art K) dem Mieter dazu sagt (`correctionParagraph` in shared/letter.ts): die eigene
// Nummer, die berichtigte Rechnung mit Tag, der Grund, das Ergebnis der berichtigten Rechnung (wie `balanceCents`: positiv
// Guthaben) und die Steuer aus den Vorauszahlungen, die zurückgeht (`prepaymentVatRefundCents` des Modells, sonst 0).
export type LetterCorrection = { number: string; corrects: string; correctsOn: string
  // Durchsicht F3: Tag der Berichtigung; das Anschreiben datiert nicht davor (`letterDateOf` im Client).
  issuedOn: string; reason: InvoiceReason | null; previousBalanceCents: number; prepaymentVatRefundCents: number
  // Durchsicht F1: Trägt die Berichtigung in den Vorauszahlungen weiter Steuer, die Monate der Erstattung („ab Juli 2025“).
  prepaymentVatRefundSpan?: string | null }

// ---------- Steuer-Export (Anlage V) ----------

// Bei teilweiser Eigennutzung (#163): `privateCents` entfällt auf selbstgenutzte Wohnungen und ist
// nicht abziehbar, `deductibleCents` ist der Rest. Zusammen immer `amountCents`. Ohne
// selbstgenutzte Wohnung ist `privateCents` 0.
// `gratuitousCents` (#257): der unentgeltliche Teil bei verbilligter Vermietung nach § 21 Abs. 2 EStG, nicht abziehbar
// und nicht privat. Fehlt das Feld, gibt es keinen. Abziehbar ist Betrag − privat − unentgeltlich.
// `deferredCents` (§ 82b EStDV, #262): der in Folgejahre verschobene Teil einer verteilten Position, mit Vorzeichen (im Jahr
// des Abflusses positiv, in den Folgejahren der übernommene Anteil negativ). Fehlt das Feld, ist er 0. Dann gilt
// Betrag = privat + unentgeltlich + verschoben + abziehbar.
export type TaxExpenseCategory = { category: string; amountCents: number; labor35aCents: number; privateCents: number; deductibleCents: number; gratuitousCents?: number; deferredCents?: number }
// Das Zugeflossene eines Kalenderjahres nach Zeilen der Anlage V (#312 PR 2, Entwurf
// docs/superpowers/specs/2026-10-30-steuer-zufluss-design.md, E4). Jede Mietzahlung mit Datum im Jahr ist nach der
// gesetzlichen Tilgungsreihenfolge (§ 366 BGB, BGH VIII ZR 84/17 Rn. 56, 57) auf Monat und Bestandteil verteilt; die
// Teile zählen im Jahr ihres Datums (§ 11 Abs. 1 Satz 1 EStG), außer nach der Zehn-Tage-Regel (`turnOfYear`). Es gilt
// rentCents + allocationsCents + formerYearsCents + (settlementBackPaymentsCents − settlementRefundsCents)
//   = paidCents − turnOfYear.forwardCents + turnOfYear.fromPreviousCents.
// Die Summenfelder umfassen alle Mietverhältnisse, `relatives` dieselben nur über die an Angehörige (Zeilen 19, 22, 23).
export type TaxReceived = {
  rentCents: number // Zeilen 15/18: Kaltmiete und Inklusivmiete des Jahres und später, dazu Überzahlung ohne Forderung
  inclusiveRentCents: number // davon Inklusivmiete (Nebenkosten eingeschlossen, kalt oder warm)
  unallocatedCents: number // davon ohne Forderung (mit Vorzeichen)
  allocationsCents: number // Zeile 20: Vorauszahlungen, Heizvorauszahlungen und Pauschalen des Jahres und später
  flatRateCents: number // davon Pauschalen
  // davon Stellplatz als eigener Posten (#829, in `rentCents`), nur wenn es ihn gibt
  parkingCents?: number
  formerYearsCents: number // Zeile 25: Mieten für frühere Jahre, brutto
  formerYearsAllocationsCents: number // davon Umlagen, nur Auskunft
  // Die Zehn-Tage-Regel (§ 11 Abs. 1 Satz 2 EStG, Entwurf E8): Zahlung und Fälligkeit in den zehn Tagen um den
  // Jahreswechsel. Bei Fälligkeit zu Beginn des Monats (§ 556b Abs. 1 BGB, Mietverhältnisse ab 02.09.2001) zählt die Ende
  // Dezember gezahlte Januarmiete im Folgejahr; bei älteren Mietverhältnissen (§ 551 BGB a. F., Monatsende) wird nichts
  // verschoben, nur beziffert.
  turnOfYear: {
    forwardCents: number // Ende Dezember dieses Jahres für den Januar gezahlt, zählt im Folgejahr (nicht in den Zeilen hier)
    forwardAllocationsCents: number // davon Umlagen
    fromPreviousCents: number // Ende Dezember des Vorjahres für den Januar gezahlt, zählt hier (in Zeile 15/20 enthalten)
    fromPreviousAllocationsCents: number // davon Umlagen
    forwardOldLeaseCents: number // wie forwardCents bei Mietverhältnissen, die am 01.09.2001 bestanden: bleibt hier, Vorbehalt
    // Anfang Januar für den Dezember des Vorjahres gezahlt, nur bei Mietverhältnissen, die am 01.09.2001 bestanden (sonst 0): bleibt in
    // diesem Jahr (Zeile 25); ins Vorjahr gehörte er nur, wenn die Miete laut Vertrag am Monatsende fällig ist.
    lateDecemberCents: number
  }
  byUnit: TaxReceivedUnit[]
  byTenancy: TaxReceivedTenancy[]
  // Teilsummen über Mietverhältnisse an Angehörige (`Tenancy.relative`); ohne solche überall 0. Dazu die „davon“-Teile und
  // das Soll derselben Mietverhältnisse (aus dem Mietkonto, Angehörige wie Kennzahl 62), damit die Seite die Zeilen der
  // übrigen Mietverhältnisse samt Soll ohne die Angehörigen zeigen kann (Durchsicht von #312 PR 3, S4).
  relatives: TaxReceivedRelatives
  // Die Umsatzsteuer im Soll des Jahres (#884), getrennt nach Miete ohne Umlagen und Umlagen, die Angehörigen eigens
  // (wie `relatives`); sie steckt im Soll von `income`. Nur mit Steuerstaffel.
  vatSoll?: TaxVatSoll
  // Erstattungen der Mieter für Kleinreparaturen (#982), zugeflossen im Jahr (Zahlungen der Art „Forderung“ auf die
  // Reparatur, #1035): sonstige Einnahme nach § 8 Abs. 1 Satz 2 EStG, in `totalCents` enthalten. Nur ≠ 0.
  smallRepairCents?: number
  // Zahlungen auf gespeicherte Forderungen (#900), die als Einnahme zählen (steuerbar markiert, oder die Forderung gibt
  // es nicht mehr), auch aus der Kaution verrechnet; in `totalCents` enthalten. Nur ≠ 0.
  claimCents?: number
  // #1119: Zahlungen und Verrechnungen auf Mietrückstände aus einem anderen Programm; in `totalCents` enthalten. Dazu, wie
  // viel Umsatzsteuer darin höchstens steckt, wenn der Rückstand ganz aus Miete mit Steuer besteht. Nur ≠ 0.
  arrearsClaimCents?: number
  arrearsClaimVatCents?: number
  // Zahlungen auf Forderungen, die als nicht steuerbar markiert sind (Ersatz eines Substanzschadens); nicht in
  // `totalCents`, nur für den Hinweis. Nur ≠ 0.
  claimsNotTaxedCents?: number
  // #1397: davon Forderungen, deren gespeicherter Tag keiner ist; setzt die Route, nicht der Rechenkern
  claimsNotTaxedUndated?: UndatedClaim[]
  // Zeile 32: die Summe der Zeilen, `paidCents` − `turnOfYear.forwardCents` + `turnOfYear.fromPreviousCents` +
  // `smallRepairCents` + `claimCents` + `arrearsClaimCents` (Durchsicht von #312 PR 3, S1: eine Quelle für die maßgebliche Summe;
  // Kleinreparaturen #982, Forderungen #900).
  totalCents: number
  // Mietzahlungen an ein Mietverhältnis, das der Schnappschuss nicht führt (in `rentCents` und `unallocatedCents`
  // enthalten, aber in keiner Zeile von `byTenancy`); nach `snapshotFor` immer 0.
  unassignedCents: number
  // Mietzahlungen, die die Kaution sein könnten (Entwurf E9): Betrag gleich der vereinbarten Kaution, nah am Beginn.
  // `paymentId` (#228): die Zahlung, damit die Seite Steuer sie als Kaution umbuchen kann.
  possibleDeposits: { tenancyId: string; tenantName: string; paidOn: string; cents: number; paymentId: string }[]
}
export type TaxReceivedRelatives = {
  rentCents: number; allocationsCents: number; settlementCents: number
  inclusiveRentCents: number; unallocatedCents: number; flatRateCents: number
  sollRentCents: number; sollInclusiveRentCents: number; sollAllocationsCents: number; sollFlatRateCents: number
}
// Je Wohnung für die Zeilen 13 und 14 (Summe der Mietverhältnisse der Einheit); Fläche die der Einheit.
// `areaEstimated` (#1627): In der Fläche steckt eine Schätzung für ein Zimmer mit 0 m².
export type TaxReceivedUnit = { unitId: string; unitName: string; areaM2: number | null; areaEstimated?: true; rentCents: number; allocationsCents: number; settlementCents: number; formerYearsCents: number }
// Je Mietverhältnis mit einer Zahlung im Jahr, auch ohne Zeile im Mietkonto. `settlementCents`: Saldo der Zahlungen aus
// der Abrechnung (Nachzahlung plus, Erstattung minus).
export type TaxReceivedTenancy = {
  tenancyId: string; unitId: string; tenantName: string; unitName: string; start: string; end: string | null
  relative: boolean
  rentCents: number; inclusiveRentCents: number; allocationsCents: number; settlementCents: number
  formerYearsCents: number; unallocatedCents: number; forwardCents: number
  // davon Pauschale (in `allocationsCents`); aus dem Vorjahr hierher nach der Zehn-Tage-Regel (in `rentCents`/`allocationsCents`)
  flatRateCents: number; fromPreviousCents: number
  parkingCents?: number // davon Stellplatz als eigener Posten (#829, in `rentCents`), nur wenn es ihn gibt
  // Die vereinnahmte Umsatzsteuer (#884) je Zeile, enthalten in `rentCents`, `allocationsCents`, `settlementCents` bzw.
  // `formerYearsCents`; die Anlage V will die Zeilen ohne sie und sie eigens (`incomeLines`). Nur mit Steuerstaffel.
  vat?: TaxVatParts
}
// Die Umsatzsteuer im Soll (#884), je Zeile und „davon“ wie `income` und `relatives`; `parkingCents` nur der übrigen.
export type TaxVatSoll = {
  rentCents: number; inclusiveRentCents: number; parkingCents: number; allocationsCents: number; flatRateCents: number
  relativesRentCents: number; relativesInclusiveRentCents: number; relativesAllocationsCents: number; relativesFlatRateCents: number
}
// Die Steuer in den Teilen einer Einnahme, je Zeile und je „davon“ (#884), wie die Felder gleichen Namens.
export type TaxVatParts = {
  rentCents: number; inclusiveRentCents: number; parkingCents: number
  allocationsCents: number; flatRateCents: number
  settlementCents: number
  formerYearsCents: number; formerYearsAllocationsCents: number
}

export type TaxExpenseGroup = {
  group: string // Anlage-V-nahe Gruppierung (z. B. „Laufende Betriebskosten“)
  amountCents: number
  labor35aCents: number
  privateCents: number
  deductibleCents: number
  gratuitousCents?: number // #257, wie bei TaxExpenseCategory
  deferredCents?: number // #262, wie bei TaxExpenseCategory
  categories: TaxExpenseCategory[]
}

// Wie der private Teil einer Position zustande kommt (#163, Regeln in calc.ts `taxReport`):
//   `settlement`     umlagefähig: der Eigenanteil laut Nebenkostenabrechnung
//   `direct-self`    direkt der selbstgenutzten Einheit zugeordnet
//   `direct-rented`  direkt einer vermieteten oder leeren Einheit zugeordnet, voll abziehbar
//   `direct-outside` direkt einer Einheit außerhalb der Abrechnungseinheit; abziehbar, Mietfuchs
//                    kann die Einheit aber nicht einordnen
//   `area`           nach der Fläche der betroffenen Einheiten (BFH-Regelmaßstab)
//   `unsplittable`   nicht aufteilbar, weil eine Fläche fehlt; ungekürzt abziehbar und gemeldet
export type TaxAllocation = 'settlement' | 'direct-self' | 'direct-rented' | 'direct-outside' | 'area' | 'unsplittable'
export type TaxExpenseItem = {
  costItemId: string
  category: string
  group: string
  description: string
  amountCents: number
  privateCents: number
  deductibleCents: number
  labor35aCents: number
  allocation: TaxAllocation
  // „abzugsfähiger Anteil (in %)“ der Anlage V, auf zwei Stellen, nur bei verhältnismäßiger
  // Zuordnung (`settlement`, `area`) und einem Betrag ungleich 0.
  deductiblePercent: number | null
  // Zum Vergleich der private Teil nach der Fläche des ganzen Gebäudes, wo die Abrechnung nach
  // einem anderen Maßstab als Fläche oder Verbrauch verteilt (Personen, Einheiten, vereinbart,
  // Gemeinschaft). Sonst null.
  areaPrivateCents: number | null
  // Zum Vergleich der Eigenanteil laut Abrechnung, wo die Steuer trotzdem über das ganze
  // Gebäude rechnet, weil es Einheiten außerhalb der Abrechnungseinheit gibt. Sonst null.
  settlementPrivateCents: number | null
  // Der Rechenweg (#114), als „gesonderte Aufstellung“ der Anleitung zur Anlage V.
  steps: CalcStep[]
  // Nur bei „Nicht umlagefähig“: die Einheiten, denen die Position unter „Betrifft (für die
  // Steuer)“ zugeordnet ist, sonst null (ganzes Gebäude, oder umlagefähig). Die Seite nennt sie in
  // einem Hinweis, denn Positionen aus 0.8.0 oder älter können eine solche Zuordnung noch aus dem
  // damaligen Umlageschlüssel tragen (Integrationsdurchsicht vor 0.10). Mit Kennung und Namen
  // unter `unitName`, damit die Regression des Umstiegs den Namen wie überall als Beschriftung
  // ausnimmt (regression.ts): Eine Wohnung ohne Namen in der db.json heißt danach ''.
  taxUnits: { unitId: string; unitName: string }[] | null
  // Die abgeleitete Zeile „Betriebsstrom der Heizung“ (#268): keine Kostenposition, sondern der Ausgleich zwischen
  // Abzügen beim Allgemeinstrom und Heizpositionen, die auch in der Stromrechnung stecken. `costItemId` ist dann
  // `operating-power-balance:<Jahr>`.
  operatingPowerBalance?: true
  // Eine ausgezahlte CO₂-Erstattung an einen Mieter, der selbst heizt (Heizung PR 19, Nachprüfung N-4): keine
  // Kostenposition, aber eine Zeile der Werbungskosten. `costItemId` ist dann `co2refund-paid:<Erstattung>`.
  co2RefundPaidOut?: true
  // Das Jahr der Zahlung und woher es kommt (#255, PR 4), aus `outflowShares` (server/src/outflow.ts), also genau das,
  // nach dem die Position in diesem Steuerjahr steht: `paid` Zahlungsdatum, `stated` angegebenes Jahr der Zahlung,
  // `period` ohne Angabe das Jahr der Abrechnung, `bill` ein Abzug beim Betriebsstrom mit seiner Stromrechnung. Nur
  // Auskunft; fehlt bei den abgeleiteten Zeilen.
  outflow?: TaxOutflow
  // Nur bei einer Position aus einem Abrechnungszeitraum, der dieses Steuerjahr nicht berührt („aus Abrechnung 2025,
  // bezahlt 2026“): dieser Zeitraum.
  settlementPeriod?: { key: PeriodKey; label: string }
  // Das Zahlungsdatum liegt außerhalb von Beginn − 1 bis Ende + 3 des Zeitraums (R-4). Beim Eintragen fragt Mietfuchs
  // nach, ein späterer Wechsel des Zeitraums aber nicht (Durchsicht von #255 PR 3, K8); die Übersicht nennt es deshalb.
  outsideSpan?: true
  // Der unentgeltliche Teil bei verbilligter Vermietung (§ 21 Abs. 2 EStG, #257), schon aus `deductibleCents`
  // herausgenommen. Fehlt das Feld, gibt es keinen.
  gratuitousCents?: number
  // Verteilung nach § 82b EStDV (#262, Entwurf 2026-10-30-erhaltungsaufwand-verteilen-design.md, E-5). Im Jahr des
  // Abflusses: der in Folgejahre verschobene Teil (D − erste Rate) und die Verteilung selbst. In einem Folgejahr steht
  // die Position als abgeleitete Zeile `spread:<Position>:<Jahr des Abflusses>` mit Betrag 0, `deferredCents` = −Rate
  // und `spreadFrom`. Fehlen die Felder, wird nicht verteilt.
  deferredCents?: number
  spread?: TaxItemSpread
  spreadFrom?: TaxSpreadFrom
}
// Die Verteilung einer Position im Jahr ihres Abflusses: `baseCents` = D = Betrag − privat, `years` die gewählte Zahl
// der Jahre, je Jahr die Rate von D (`cents`, vor der Kürzung bei verbilligter Vermietung) und der Bruttoanteil
// (`grossCents`, Betrag auf dieselben Jahre, den Zeile 57/59 als Gesamtbetrag fragt); `rest` am Jahr eines vorzeitigen
// Endes nach § 82b Abs. 2 EStDV, das den ganzen Rest trägt.
export type TaxItemSpread = { years: SpreadYears; baseCents: number; rates: { year: number; cents: number; grossCents: number; rest?: true }[] }
// Die Herkunft einer abgeleiteten Zeile eines Folgejahres: Anteil `index` von `of` aus dem Jahr `outflowYear`, die
// Grundlage D, der Bruttoanteil dieses Jahres und was danach noch abzuziehen bleibt.
export type TaxSpreadFrom = { costItemId: string; outflowYear: number; index: number; of: SpreadYears; baseCents: number; grossRateCents: number; restAfterCents: number; rest?: true }
// Der Block der Anlage V „Auf bis zu 5 Jahre zu verteilende Erhaltungsaufwendungen“ (Zeilen 57 bis 72, E-5): die in
// diesem Jahr begonnenen Verteilungen (57 bis 60) und die Anteile aus Vorjahren (61 bis 72, je Ursprungsjahr). `direct`
// = kein privater Teil (die erste der Zeilen eines Ursprungsjahres), sonst verhältnismäßig mit Gesamtbetrag
// (`grossRateCents`) und abzugsfähigem Anteil in Prozent, auf zwei Stellen abgeschnitten. Die Kürzung bei verbilligter
// Vermietung steht nicht hier, sondern wie jede andere bei den Zeilen 87/88; `thisYearCents` ist vor ihr.
export type TaxSpread = {
  started: { costItemId: string; description: string; amountCents: number; privateCents: number; baseCents: number; deductiblePercent: number | null; years: SpreadYears;
    grossRateCents: number; rateCents: number; remainingCents: number; direct: boolean }[]
  carried: { costItemId: string; description: string; outflowYear: number; index: number; of: SpreadYears; baseCents: number; deductiblePercent: number | null;
    grossRateCents: number; rateCents: number; remainingCents: number; direct: boolean; rest?: true }[]
  thisYearCents: number
}
export type TaxOutflowSource = 'paid' | 'stated' | 'period' | 'bill'
export type TaxOutflow = { year: number; source: TaxOutflowSource; paidOn?: string }
// Eine Position einer Abrechnung, die in diesem Jahr beginnt, die aber in einem anderen Steuerjahr abgeflossen ist
// (#255, PR 4). Nur Auskunft, sie zählt nicht in den Werbungskosten dieses Jahres.
export type TaxMovedOut = {
  costItemId: string
  category: string
  description: string
  amountCents: number
  settlementPeriod: { key: PeriodKey; label: string }
  outflow: TaxOutflow
  outsideSpan?: true
}

export type TaxReport = {
  year: number
  // Umsatzsteuer (#316, S1-6c): je Mietverhältnis mit Steuerstaffel die Umsatzsteuer, die bis Stufe 2 noch in den
  // Einnahmen steckt (Hinweis der Steuerseite): `vatCents` im Jahr vereinnahmt (wie die Einnahmen nach dem Tag des
  // Eingangs, mit den Zahlungen aus der Abrechnung), `sollVatCents` im Soll des Jahres. Fehlt ohne Umsatzsteuer.
  vatNotYet?: { tenancyId: string; tenantName: string; unitName: string; vatCents: number; sollVatCents: number }[]
  income: {
    baseRentSollCents: number // Kaltmiete (netto), vereinbart
    // davon Mieten, die Nebenkosten einschließen (Inklusivmiete kalt oder warm, #142). Sie stehen in
    // `baseRentSollCents` mit drin; die Übersicht nennt sie eigens, weil sie nicht „ohne Umlagen“ sind.
    inclusiveRentSollCents: number
    prepaymentSollCents: number // NK-Vorauszahlungen, vereinbart
    flatRateSollCents: number // Betriebskostenpauschalen, vereinbart (#93)
    // davon Stellplatz als eigener Posten (#829), in `baseRentSollCents` enthalten; nur wenn es ihn gibt
    parkingRentSollCents?: number
    // Was die Abrechnung desselben Jahres bei den Vorauszahlungen ansetzt, bei abgeschlossener
    // Abrechnung ihr eingefrorener Stand. Das ist nicht dasselbe wie `prepaymentSollCents`, und
    // der Unterschied ist gewollt: Die Abrechnung nimmt die Jahreskorrektur, wenn sie erfasst ist,
    // denn maßgeblich ist das tatsächlich Geleistete (BGH VIII ZR 240/10, Rn. 16), und sie verteilt
    // nur über Wohnungen, die zur Abrechnungseinheit gehören. Die Übersicht führt beide, damit
    // der Unterschied dasteht, statt dass jeder Nutzer ihn selbst herleitet (#70). `null`, wenn
    // kein Abrechnungszeitraum dem Kalenderjahr gleicht (#208, Entwurf 3.10): Eine Zahl aus zwei
    // halben Abrechnungen wäre eine erfundene.
    prepaymentSettlementCents: number | null
    // **Setzt die Abrechnung eine Jahreskorrektur an?** Bewusst nicht „ist eine erfasst“: Eine
    // Korrektur auf einem Mietverhältnis außerhalb der Abrechnungseinheit ist erfasst, geht aber
    // in keine Abrechnung ein. Gelesen wird deshalb dieselbe Quelle wie bei der Zahl darüber.
    prepaymentOverridden: boolean
    // #1161: Übergang eines verkauften oder übertragenen Objekts bis zum Ende des Jahres: ab diesem Monat kein Soll mehr, die
    // Abrechnung rechnet weiter. `lateCents`: Miete, die im Jahr ab dort noch einging (sie zählt als Einnahme), ohne getilgte Rückstände davor. Fehlt sonst.
    rentTransfer?: { from: string; lateCents: number }
    // Stammt `prepaymentSettlementCents` aus einer abgeschlossenen Abrechnung? Dann steht ihr Ansatz,
    // wie er beim Abschluss gerechnet wurde, während das Soll heute neu gerechnet wird (Durchsicht
    // #311, K3). Fehlt das Feld, ist es die heutige Rechnung.
    prepaymentSettlementClosed?: true
    sollCents: number // Summe Soll (brutto)
    // Tatsächlich zugeflossen (§ 11 Abs. 1 Satz 1 EStG): alle Zahlungen mit Datum im Jahr,
    // unabhängig davon, ob das Mietkonto für sie eine Zeile führt. Siehe calc.ts.
    paidCents: number
    // Davon Zahlungen aus der Nebenkostenabrechnung (#280), nach Richtung getrennt und je als Betrag
    // über null: vereinnahmte Nachzahlungen und ausgezahlte Erstattungen (Guthaben). In `paidCents`
    // stecken sie schon (Nachzahlung plus, Erstattung minus).
    settlementBackPaymentsCents: number
    settlementRefundsCents: number
    // Mietverhältnisse des Jahres mit einem Soll über null, und wie viele davon keine einzige
    // Zahlung haben. Nicht für eine Rechnung, sondern für den Hinweis: Eine unvollständige
    // Erfassung ergibt eine zu niedrige Einnahme, und die fällt sonst niemandem auf.
    tenanciesWithSoll: number
    tenanciesWithoutPayment: number
    // Das Zugeflossene nach Zeilen der Anlage V (#312 PR 2), aus der Tilgung jeder Mietzahlung nach § 366 BGB
    // (server/src/rentAllocation.ts, dieselbe wie im Mietkonto). Fehlt nur mit der Option `received: false` der
    // Berechnung (Rückgriffe, die nur Werbungskosten brauchen).
    received?: TaxReceived
  }
  expenses: {
    groups: TaxExpenseGroup[]
    // Die Bruttosumme aller Positionen, ohne die Rücklage. Abziehbar ist `deductibleCents` (#163).
    totalCents: number
    privateCents: number
    deductibleCents: number
    labor35aCents: number // Summe der §35a-Arbeitskosten (Lohnanteile)
    // Der unentgeltliche Teil bei verbilligter Vermietung (#257). `deductibleCents` = Bruttosumme − privat − dieser
    // Teil. Fehlt das Feld, gibt es keinen.
    gratuitousCents?: number
    // In Folgejahre verschoben, mit Vorzeichen (§ 82b EStDV, #262). `deductibleCents` = Bruttosumme − privat −
    // unentgeltlich − dieser Teil. Fehlt das Feld, ist er 0.
    deferredCents?: number
    // Der Block der Zeilen 57 bis 72, nur, wenn in diesem Jahr ein Anteil einer Verteilung abgezogen wird.
    spread?: TaxSpread
    // Heizung PR 8: Eigenanteil am Übertrag aus dem Brennstoffvorrat in den Abrechnungen dieses Jahres.
    // Die Abrechnung zeigt den Verbrauch, die Steuerübersicht das Bezahlte (Entwurf 8.2, N8); um diesen
    // Betrag liegen beide beim Eigenanteil auseinander. Fehlt das Feld, gibt es keinen Übertrag.
    stockCarrySelfCents?: number
    // Jede Position mit ihrer Aufteilung, in der Reihenfolge der Erfassung (#163)
    items: TaxExpenseItem[]
    // Positionen dieses Jahres ohne Zahlungsdatum und ohne angegebenes Jahr der Zahlung (#255, PR 4), die deshalb im
    // Jahr ihrer Abrechnung stehen. Nicht gezählt: wo es kein Datum gibt (Hausgeld laut Gemeinschaftsabrechnung, Abzug
    // beim Betriebsstrom). Für einen ruhigen Hinweis, kein Fehler.
    unstatedCount: number
  }
  // Positionen der Abrechnungen, die in diesem Jahr beginnen, aber in einem anderen Steuerjahr stehen (#255, PR 4)
  movedOut: TaxMovedOut[]
  // Die Abrechnungen, aus denen die Eigenanteile stammen (#208): bei einem Kalenderobjekt die des
  // Jahres, bei Mai bis April die beiden, die das Jahr berühren.
  settlementPeriods: { key: PeriodKey; label: string }[]
  // Hatte eine selbstgenutzte Einheit im Jahr ein Mietverhältnis? Dann ist die Aufteilung nach
  // Fläche nicht nach Tagen gerechnet (#163).
  selfUseChangedInYear: boolean
  // Einheiten, deren Nutzung im Jahr wechselt (#259). Umlagefähige Kosten folgen dem Eigenanteil der Abrechnung
  // und sind tagesgenau; was nach Fläche geteilt wird, gilt noch nach der Nutzung am Jahresende. Fehlt ohne Wechsel.
  usageChangedUnits?: string[]
  // Davon die Einheiten, deren Nutzung von „vermietet“ weg wechselt (#262, Durchsicht K2); nur sie können bei verteiltem
  // Erhaltungsaufwand das Ende nach § 82b Abs. 2 EStDV auslösen. Fehlt ohne Treffer.
  usageLeftRentalUnits?: string[]
  // Abgeschlossene Abrechnung, deren eingefrorene Eigenanteile von der heutigen Rechnung abweichen
  // oder je Position gar nicht vorliegen (Archivstück von vor #142).
  closedSelfUseDiffers: boolean
  // Positionen, die nach dem Abschluss erfasst oder im Betrag geändert wurden; sie rechnet die
  // Übersicht heute statt aus dem eingefrorenen Stand.
  closedItemsChanged: number
  // Zuführung zur Erhaltungsrücklage des Jahres (#143), nicht in den Werbungskosten: abziehbar
  // erst, wenn und soweit die Gemeinschaft sie verausgabt (BFH, Urteil vom 14.01.2025, IX R 19/24).
  reserveContributionCents: number
  // Positionen „Nicht umlagefähig“, deren Beschreibung nach Rücklage aussieht; sie stehen weiter
  // in den Werbungskosten, die Seite rät zur eigenen Kostenart.
  reserveSuspects: { costItemId: string; description: string; amountCents: number }[]
  // Positionen, deren Beschreibung nach Tilgung oder Kreditrate aussieht (#1207); sie zählen mit dem ganzen Betrag, die
  // Seite rät zum Zinsanteil. Fehlt ohne Treffer.
  repaymentSuspects?: { costItemId: string; description: string; amountCents: number }[]
  // Positionen „Nicht umlagefähig“, deren Beschreibung nach einer Entnahme aus der Rücklage aussieht (#96); die Seite rät
  // zur Kostenart „Entnahme Erhaltungsrücklage“. `paidOn`, wenn die Position ein Zahlungsdatum trägt. Fehlt ohne Treffer.
  reserveWithdrawalSuspects?: { costItemId: string; description: string; amountCents: number; paidOn?: string }[]
  // Sonderumlagen unter „Nicht umlagefähig“ mit Zahlungsdatum oder gewählter Verteilung (#262) oder als Zuführung erfasst
  // (#96): Die eigene Zahlung zählt nicht, erst die Ausgabe durch die Gemeinschaft. Fehlt ohne Treffer.
  specialLevySuspects?: { costItemId: string; description: string; amountCents: number; category: string }[]
  // Positionen mit einer Wahl nach § 82b EStDV, an denen nicht verteilt werden kann (`allowsSpread`, etwa aus einer
  // Ablage von Hand): nicht verteilt (#262, E-8 `spreadIgnored`). Fehlt ohne Treffer.
  spreadIgnored?: { costItemId: string; description: string }[]
  // In diesem Jahr wird ein Anteil nach § 82b EStDV abgezogen, aber keine Wohnung ist auch nur einen Tag vermietet (Leerstand
  // zählt als vermietet): Dann kann die Verteilung schon geendet haben (Abs. 2 Satz 2, #1521). Fehlt sonst.
  spreadWithoutRental?: true
  // Positionen mit einer Wahl nach § 82b EStDV, die in diesem Jahr abgeflossen sind, während das Ende am Objekt
  // (`spreadEndYears`, § 82b Abs. 2) in diesem Jahr liegt: nicht verteilt, ganz in diesem Jahr
  // (#262 PR 4, E-8 `spreadRestBeforeStart`). Fehlt ohne Treffer.
  spreadRestBeforeStart?: { costItemId: string; description: string; restYear: number }[]
  // Verteilungen, die der Verkauf vor diesem Jahr beendet hat und die sonst in diesem Jahr noch einen Anteil hätten (#1521);
  // `restYear` ist das Jahr des Übergangs, in dem der Rest abgezogen ist. Nur eine Auskunft. Fehlt ohne Treffer.
  spreadEndedBySale?: { costItemId: string; description: string; outflowYear: number; restYear: number }[]
  // Gesamtfläche des Gebäudes und der selbstgenutzte Teil davon, in Quadratmetern. Genau die
  // beiden Zahlen fragt die Anlage V im Kopf ab. Gemessen wird das **Private** und nicht das
  // Vermietete: Nur das ist eindeutig, denn ob eine Wohnung außerhalb der Abrechnungseinheit
  // vermietet ist, weiß Mietfuchs nicht. Die Grundmenge ist das ganze Gebäude und damit eine
  // andere als die Verteilbasis der Abrechnung (#68), siehe calc.ts.
  totalAreaM2: number
  estimatedRooms?: string[] // #1627: Zimmer mit 0 m², deren Fläche geschätzt ist, soweit sie in Gesamt- oder eigener Wohnfläche steckt
  selfUsedAreaM2: number
  selfOccupiedExists: boolean // gibt es selbstgenutzte Einheiten (`selfUsed`, nicht vermietet)?
  // Gibt es Wohnungen außerhalb der Abrechnungseinheit? Mietfuchs kann sie nicht einordnen: Es
  // können getrennt abgerechnete Gewerbeeinheiten sein oder eine eigene Wohnung aus einem
  // Bestand von vor der dreiwertigen Unterscheidung.
  excludedExists: boolean
  selfUsedShareCents: number // auf selbstgenutzte Wohnungen entfallender Kostenanteil (privat)
  // Einkünfte = Einnahmen − abziehbare Werbungskosten (`expenses.deductibleCents`, #163)
  surplusSollCents: number // auf Soll-Basis
  // nach Datum, ohne Zehn-Tage-Regel; maßgeblich ist `surplusReceivedCents`
  surplusPaidCents: number
  // #1119: Mieten dieses Jahres, die ein anderes Programm führt (`from`: ab diesem Monat, `null`: alle), mit ihrem Soll. Sie
  // fehlen in den Einnahmen, wenn der Vermieter sie nicht dazurechnet. Fehlt ohne solche Monate.
  rentElsewhere?: { from: string | null; sollCents: number }
  // Überschuss aus Zeile 32 (`income.received.totalCents` − abziehbare Werbungskosten); nur, wenn `received` gerechnet ist
  surplusReceivedCents?: number
  // Mietverhältnisse des Jahres, davon mit Inklusivmiete und mit Pauschale (#96, Zeilen 24 und 20
  // der Anlage V).
  // `inclusive`: kalt und warm inklusiv; `partlyInclusive`: nur eines von beiden.
  // `relativeTenancies` (#96 PR 2): **Anzahl** der Mietverhältnisse des Jahres an Angehörige, in denen im Jahr jemand
  // wohnt (Zeile 10, Kennzahl 62, „zu Wohnzwecken“; eine Garage hat 0 Personen);
  // fehlt ohne eines (Durchsicht X11: nicht `relatives`, das ist bei #312 ein Betrag in Cent).
  costModels: { tenancies: number; inclusive: number; partlyInclusive: number; flatRate: number; relativeTenancies?: number }
  // Verbilligte Vermietung nach § 21 Abs. 2 EStG (#257), nur wenn an einer vermieteten Wohnung eine ortsübliche
  // Warmmiete eingetragen ist. Regeln in server/src/cheapRent.ts.
  cheapRent?: CheapRentReport
  // Ausgleich beim Betriebsstrom der Heizung (#268): Σ Abzüge beim Allgemeinstrom − Σ Heizpositionen, die auch in der
  // Stromrechnung stecken, im Steuerjahr, mit Vorzeichen. Steht als eigene Zeile beim Allgemeinstrom, damit der Strom
  // genau die bezahlte Stromrechnung ist. Nur ≠ 0.
  operatingPowerBalanceCents?: number
  // Woher der Ausgleich kommt (Durchsicht S1 zu #268), für den Text der Seite: `kept` Abzüge ohne Verweis (selbst
  // getragen), `otherYear` Abzug und Betriebsstrom in verschiedenen Steuerjahren, `mixed` beides, `mismatch` im selben
  // Steuerjahr verschieden hoch. Nur zusammen mit `operatingPowerBalanceCents`.
  operatingPowerBalanceKind?: 'kept' | 'otherYear' | 'mixed' | 'mismatch'
  // Davon Abzüge ohne Verweis, selbst getragen (Nachprüfung N2 zu #268). Nur zusammen mit `operatingPowerBalanceCents`
  // und nur ≠ 0; bei `mismatch` sagt der Text, dass dieser Teil richtig erfasst ist.
  operatingPowerKeptCents?: number
  // Abzüge ohne Verweis, die als dem Messdienst gemeldet gelten, obwohl im Zeitraum zugleich eine Anlage ohne
  // Messdienst heizt (R-6 zu #268). Nur, wenn es welche gibt.
  operatingPowerAmbiguous?: { costItemId: string; description: string; amountCents: number }[]
  // Negativer Allgemeinstrom ohne Kennzeichnung neben einer zentralen Anlage ohne Messdienst (#268). Nur, wenn es
  // welche gibt.
  unmarkedPowerCredits?: { costItemId: string; description: string; amountCents: number }[]
  // Die Summe zur 15-%-Grenze (#261, #801 PR 7), nur aus der Route `/api/taxreport/:year` und nur mit eingetragenen
  // Anschaffungskosten des Gebäudes; die Berechnung der Steuer setzt sie nie.
  acquisitionSum?: AcquisitionSum
}

// Gesamtsicht über alle Objekte (#96 PR 3, Entwurf 2026-10-30-steuer-objekt-ruecklage-design.md, Teil C): summiert die
// Steuerübersichten je Objekt, rechnet nichts Neues. **Dieselben Felder wie die Seite je Objekt** (Durchsicht S1):
// Einnahmen = Zeile 32 (`income.received.totalCents`, Zehn-Tage-Regel angewandt), Werbungskosten nach Raten
// (`expenses.deductibleCents`, § 82b EStDV), Überschuss `surplusReceivedCents`; nie `paidCents` oder `surplusPaidCents`
// (nach Datum). Gerechnet in server/src/taxOverview.ts, gezeigt unten auf der Steuerseite.
export type TaxOverviewSums = {
  incomeCents: number // Zeile 32
  incomeLines: IncomeLineAmounts // die Zeilen dazu (shared/taxIncomeLines.ts), Summe = `incomeCents`
  sollCents: number // vereinbart, nur zum Abgleich
  expensesTotalCents: number // Bruttosumme der Werbungskosten
  privateCents: number
  gratuitousCents: number // verbilligte Vermietung (#257)
  deferredCents: number // § 82b EStDV, mit Vorzeichen (+ in Folgejahre, − aus Vorjahren)
  deductibleCents: number // abziehbar, nach Raten und Kürzung
  reserveContributionCents: number // Zuführung zur Erhaltungsrücklage, keine Werbungskosten
  surplusCents: number // `surplusReceivedCents`
  surplusSollCents: number
  // #900 (K6): Zahlungen auf als nicht steuerbar markierte Forderungen, nicht in den Einnahmen, nur für den Hinweis. Nur ≠ 0.
  claimsNotTaxedCents?: number
  // #1119: Soll der Mieten, die ein anderes Programm führt; sie fehlen in den Einnahmen. Nur ≠ 0.
  rentElsewhereCents?: number
  // #1119: Umsatzsteuer, die höchstens in den gezahlten Mietrückständen steckt (`incomeLines.arrearsClaims`). Nur ≠ 0.
  arrearsClaimVatCents?: number
}
export type TaxOverviewRow = { propertyId: string; name: string; kind: PropertyKind; archivedOn?: string } & (
  // `number`: laufende Nummer der Anlage V, nur mit `hasRental` (Mietverhältnis im Jahr, Einnahmen nach Zeile 32 oder
  // abziehbare Werbungskosten, auch bei Leerstand) und nur vor dem ersten Objekt mit Fehler; ohne `hasRental` steht das
  // Objekt neutral in der Liste und zählt nicht in `totals`.
  | { ok: true; hasRental: boolean; number: number | null; sums: TaxOverviewSums }
  // Die Steuerübersicht des Objekts ist gescheitert: Die Zeile nennt die Meldung und zählt nicht in die Summe.
  | { ok: false; error: string }
)
// `totals`: Summe der Objekte mit `hasRental` ohne Fehler, also genau der Zeilen mit Beträgen.
export type TaxOverview = { year: number; rows: TaxOverviewRow[]; totals: TaxOverviewSums }

// Verbilligte Vermietung (#257). `verdict` je Mietverhältnis:
//   `split`        Quote unter der Grenze von § 21 Abs. 2 Satz 1 EStG: Mietfuchs kürzt die Werbungskosten der Wohnung
//   `forecast`     zwischen den Grenzen (ab 2021: 50 bis unter 66 %): Totalüberschussprognose, Mietfuchs kürzt nicht
//   `paid`         ab der Grenze von Satz 2: entgeltlich
//   `lowerBound`   der Mieter heizt selbst, und am Mietverhältnis sind keine direkt an Dritte gezahlten Kosten
//                  eingetragen; oder die Wohnung gehörte zeitweise nicht zur Abrechnung, und die Umlagen dieser Zeit
//                  fehlen (`unbilled`) und könnten die Quote über eine Grenze heben. Die Quote ist deshalb nur eine Untergrenze, und unter der Grenze von Satz 2 kürzt es nicht
//   `incomplete`   für einen Monat des Mietverhältnisses im Jahr fehlt die ortsübliche Miete; nicht gerechnet
export type CheapRentVerdict = 'split' | 'forecast' | 'paid' | 'lowerBound' | 'incomplete'
export type CheapRentTenancy = {
  tenancyId: string
  tenantName: string
  days: number // Tage des Mietverhältnisses im Jahr, bei Kauf oder Verkauf in der Besitzzeit
  baseRentCents: number // vereinbarte Kaltmiete im Jahr (Soll)
  // Umlagen: laut Abrechnung des Kalenderjahres der Anteil des Mieters an den Kosten (`settlement`), sonst das Soll
  // der Vorauszahlungen (`soll`); dazu immer die Pauschale.
  chargesCents: number
  chargesSource: 'settlement' | 'soll'
  // Davon das Soll der Vorauszahlungen für Tage, die nicht in der Abrechnung stehen; nur wenn es sie gibt (#1423).
  prepaidOutsideCents?: number
  // Vom Mieter unmittelbar an Dritte gezahlte umlagefähige Kosten im Jahr (`Tenancy.directCharges`), 0 ohne Eintrag.
  directChargesCents: number
  // Stellplatz als eigener Posten (#829) im Jahr (Soll); nur wenn das Mietverhältnis eine Staffel dafür hat.
  parkingRentCents?: number
  entgeltCents: number // Kaltmiete + Stellplatz + Umlagen + direkt an Dritte gezahlte Kosten
  comparisonCents: number // ortsübliche Warmmiete für dieselben Monate, im angebrochenen Monat nach Tagen
  quotePercent: number | null // auf zwei Stellen; null bei `incomplete`
  verdict: CheapRentVerdict
  missingMonths: number[] // Monate (1..12) ohne ortsübliche Miete
  // Zeiten, für die weder die Abrechnung noch eine Vorauszahlung noch ein Eintrag die Umlagen nennt (#1423), auch die Zeit nach einer
  // Unterbrechung (#1452). Mit `split` und `forecast`: Auch die höchsten denkbaren Umlagen ändern die Einordnung nicht.
  // `until`: der Monat (JJJJ-MM), ab dem wieder die Abrechnung gilt; ein Betrag für diese Zeit muss dort enden.
  unbilled?: { from: string; to: string; until?: string }[]
  // Direkt gezahlte Beträge, die für eine Zeit außerhalb der Abrechnung eingetragen sind, in der auch vereinbarte Vorauszahlungen zählen:
  // Ist es dieselbe Zahlung, zählt sie doppelt, und die Seite sagt es. Nur wenn es sie gibt.
  directWithPrepaidCents?: number
  // Direkt gezahlte Beträge, die in einer Zeit außerhalb der Abrechnung begonnen haben und weitergelten, obwohl wieder die Abrechnung zählt:
  // `from` ist der Monat (JJJJ-MM), ab dem beide zählen. Nur wenn es sie gibt.
  directAfterReturn?: { from: string; cents: number }
  // Der Mieter heizt selbst, und für die Zeit in der Abrechnung ist nicht eingetragen, was er dem Versorger zahlt: der Monat (JJJJ-MM), ab
  // dem der Eintrag fehlt. Nur neben einer Zeit ohne Umlagen laut Abrechnung.
  heatingFrom?: string
}
export type CheapRentUnit = {
  unitId: string
  unitName: string
  // Der entgeltliche Anteil der Werbungskosten dieser Wohnung im Jahr (1 = ungekürzt): 1 − Σ (1 − Quote) × Tage /
  // Tage des Jahres (bzw. der Besitzzeit), nur über Mietverhältnisse mit `split`.
  paidFactor: number
  gratuitousCents: number
  // Positionen, die Mietfuchs der Wohnung nicht zuordnen kann, weil eine Fläche fehlt; sie bleiben ungekürzt.
  unallocated: { costItemId: string; description: string }[]
  // Sätze zu Positionen, die nach Fläche und Tagen statt nach der Abrechnung gekürzt sind (#1441); nur, wenn es solche gibt.
  notes?: string[]
  tenancies: CheapRentTenancy[]
  sources: LocalRentEntry[] // die Einträge, die im Jahr gelten
  // Der Teil von `gratuitousCents`, der auf Mietverhältnisse entfällt, die es im Steuerjahr nicht gab, je mit dem Jahr und der Quote, die für sie
  // gilt (#1604): Kosten, deren Abrechnung nicht ganz im Steuerjahr liegt. Für die Abschreibung des Steuerjahrs zählen sie nicht.
  earlier?: { tenancyId: string; tenantName: string; year: number; quotePercent: number | null; gratuitousCents: number }[]
}
export type CheapRentReport = {
  // Die Grenzen des Jahres aus dem Rechtsregister; `null`, wenn das Register für das Jahr keine Fassung führt (vor 2012).
  law: { split: number; paid: number; cite: string; text: string } | null
  units: CheapRentUnit[]
  // Kauf oder Verkauf im Jahr (#1161, #1167): die Zeit des Besitzes, für die Quote und Kürzung gelten; sonst fehlt es.
  owned?: { from: string; to: string }
  // Im ganzen Jahr nicht mehr im Besitz (verkauft oder übertragen): das Jahr, aus dem die Quoten stammen; `null`: keines, ungekürzt.
  quoteYear?: number | null
}

// Ein Beleg im Belegordner (#170). `mtime` ist die Zeit der Datei und nur noch für ältere Tabs
// da; maßgeblich ist `uploadedAt` (siehe server/src/uploads.ts). `sha256` erkennt einen Beleg,
// der mit gleichem Inhalt zweimal hochgeladen wurde, auch unter anderem Namen.
export type UploadInfo = {
  file: string
  size: number
  mtime: string
  originalName: string
  mimeType: string
  uploadedAt: string
  sha256: string
  // Nur für einen Beleg im **Posteingang**, also an keiner Position: Objekt und Jahr, denen er
  // zugedacht ist. Hängt er an einer Position, ergeben sie sich aus ihr; diese Felder sagen dann
  // nichts mehr, damit es keine zweite Wahrheit gibt. `null` heißt „noch nicht zugeordnet“.
  propertyId: string | null
  year: number | null
  // Der Abrechnungszeitraum, dem der Beleg im Posteingang zugedacht ist (#1029), nach den Regeln seines Objekts: gesetzt
  // beim Ablegen auf einer Seite und bei der Wahl am Beleg. Er unterscheidet zwei Zeiträume, die im selben Jahr beginnen
  // (Rumpf und neuer Rhythmus). `null` oder fehlend (älterer Server): aus Jahr und Rechnungsdatum abgeleitet
  // (`inboxPeriodKey` in client/src/belegeView.ts).
  period?: PeriodKey | null
  // Rechnungsdatum, wie es die KI-Auswertung gelesen hat oder jemand eingetragen hat (JJJJ-MM-TT)
  invoiceDate: string | null
  // Ein Beleg oder ein Zählerfoto aus der Schnellerfassung. Ein Zählerfoto belegt keine Kosten und
  // gehört deshalb weder in den Posteingang noch zum „Nachreichen“.
  kind: UploadKind
  // Unterlagen (#802): der eigene Ordner (`null`: dort, wo die Kostenposition hingehört) und die Belegnummer, vergeben
  // beim ersten Verknüpfen mit einer Position bzw. der ersten Buchung (`null` im Posteingang und beim Zählerfoto).
  folderId: string | null
  serial: number | null
}
// Ein Darlehen (#1148, Schritt 3), Regeln in shared/loans.ts, Anteile in shared/loanShares.ts. Es gehört keinem Objekt;
// wohin es zählt, sagt die Aufteilung. Beträge in Cent, alles außer der Bezeichnung freiwillig, `null` heißt „keine Angabe“.
export type LoanPart = {
  propertyId: string
  unitId: string | null
  // Teil des ursprünglichen Darlehensbetrags; `null`: das ganze Darlehen (dann der einzige Teil)
  amountCents: number | null
}
// `validFrom: null` nur bei der ersten Stufe: von Anfang an. Ohne Teile ist alles „privat oder nicht zugeordnet“.
export type LoanSplit = { validFrom: string | null; parts: LoanPart[] }
export type LoanTermKind = 'annuity' | 'linear' | 'bullet'
export type LoanTerm = {
  validFrom: string | null
  // Sollzins im Jahr in Tausendstel Prozent (3,45 % = 3450)
  rateMilli: number | null
  // Die Rate aus Zins und Tilgung; bei `linear` die feste Tilgung ohne Zinsen
  paymentCents: number | null
  repaymentKind: LoanTermKind | null
  fixedUntil: string | null
}
// Jahreswerte der Bank: Tilgung ohne Sondertilgung und Tilgungszuschuss, Restschuld am 31.12. Fehlend ist nicht null.
export type LoanYear = { year: number; interestCents: number | null; principalCents: number | null; balanceCents: number | null }
// Sondertilgung aus eigenem Geld, Tilgungszuschuss, Ablösung durch ein neues Darlehen. **Geld fließt nur bei `extra`**
// (Bedeutung in shared/loans.ts).
export type LoanRepaymentKind = 'extra' | 'grant' | 'payoff'
// `newLoanId`: das neue Darlehen, nur bei einer Ablösung und auch dort freiwillig.
export type LoanRepayment = { id: string; kind: LoanRepaymentKind; date: string; amountCents: number; newLoanId: string | null }
// Was eine Kostenposition mit der Finanzierung zu tun hat (#1148, Schritt 4), nur für den Bericht „Rendite und Geldfluss“:
// `interest` enthält die Zinsen dieses Darlehens (gezählt wird der Jahreswert der Bank), `other` sind andere Kosten der
// Finanzierung, `none` sind gewöhnliche Kosten. Ohne Zuordnung entscheidet die Beschreibung (`looksLikeFinancing`).
// Steht nicht an `CostItem`: Steuer, Abrechnung und Mietkonto lesen es nicht.
export type FinancingDecision = 'interest' | 'other' | 'none'
export type ItemFinancing = { costItemId: string; decision: FinancingDecision; loanId: string | null }
// Ein Beleg aus `uploads/` am Darlehen: mit Jahr der Jahresauszug, ohne Jahr etwa der Vertrag. Derselbe Beleg darf an einer
// Kostenposition oder einem weiteren Darlehen hängen (`inUse`, nur beim Lesen); dann bleibt er, wenn er hier entfernt wird.
export type LoanFile = { file: string; year: number | null; originalName: string; inUse: boolean }
export type Loan = {
  id: string
  label: string
  lender: string | null
  iban: string | null
  amountCents: number | null
  paidOutOn: string | null
  // Tag der ersten vollen Rate, für Ratentag und Beginn der Raten in der Schätzung; Anteile und Jahreswerte lesen ihn nicht
  firstPaymentOn: string | null
  // Getilgt, abgelöst oder das vereinbarte Ende eines endfälligen Darlehens
  endsOn: string | null
  note: string | null
  splits: LoanSplit[]
  terms: LoanTerm[]
  years: LoanYear[]
  repayments: LoanRepayment[]
  files: LoanFile[]
}

export type UploadKind = 'receipt' | 'meterPhoto'

// Ein Dokument der Ablage (#802, #192, Entwurf docs/superpowers/specs/2026-12-04-wartung-design.md, Abschnitt 11),
// Tabelle `documents`, Dateien in `dokumente/` des Datenordners, nie in `uploads/`: Ein Dokument ist nie ein Beleg.
// Die Arten `rechnung`, `e-rechnung` und `dauerrechnung` legt erst die Umsatzsteuer an (#316); sie stehen schon in der
// Liste, damit dafür kein Neubau der Tabelle nötig ist. Listen und Regeln in shared/documents.ts.
export type DocumentKind =
  | 'mietvertrag' | 'nachtrag' | 'kuendigung' | 'stellplatzvertrag' | 'uebergabeprotokoll' | 'schreiben'
  | 'zustellnachweis' | 'kautionsnachweis' | 'pruefnachweis' | 'angebot' | 'versicherung' | 'foto' | 'notiz'
  | 'sonstiges' | 'rechnung' | 'e-rechnung' | 'dauerrechnung'
  // Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 6): Haus und Finanzierung; `abrechnung` legt nur Mietfuchs an
  // (Einträge „von Mietfuchs“, `generatedRef`), sie wird nicht angeboten.
  | 'kaufvertrag' | 'grundbuch' | 'teilungserklaerung' | 'darlehen' | 'energieausweis' | 'bescheid' | 'abrechnung'
export type StoredDocument = {
  id: string
  // NULL nur nach der Übernahme eines gesperrten Dokuments, dessen Objekt der eingespielte Stand nicht hat
  propertyId: string | null
  unitId: string | null
  tenancyId: string | null
  // Der Bezug in Worten, beim Ablegen gesetzt, ohne Mieternamen („Wohnung 1. OG, Mietverhältnis ab 01.03.2021“)
  subjectLabel: string
  kind: DocumentKind
  date: string // JJJJ-MM-TT, Datum des Dokuments
  title: string
  // Name in `dokumente/`; `null` nur bei einer Notiz
  file: string | null
  originalName: string | null
  mimeType: string | null
  sizeBytes: number | null
  sha256: string | null
  // Nur bei einer Notiz
  text: string | null
  // Umsatzsteuer (#316), in 0.22 immer `null`
  issuedInvoiceNumber: string | null
  // Harte Sperre (§ 14b UStG), in 0.22 setzt sie nichts außer Testhelfern; Regel eine Kennung des Rechtsregisters
  lockedUntil: string | null
  lockRule: string | null
  // Weiche Aufbewahrung: Löschen davor fragt nach
  retainUntil: string | null
  retainRule: string | null
  inTaxZip: boolean
  createdAt: string
  // Gerät oder Arbeit, an dem das Dokument hängt (#801, PR 5): Nachweis einer Prüfung, Foto, Rechnungskopie. Ohne
  // Fremdschlüssel (Schritt 0120): Das Repository leert beide, wenn Gerät, Arbeit oder Wohnung gelöscht werden; das
  // Dokument bleibt an Wohnung bzw. Objekt, `subjectLabel` nennt den Bezug weiter.
  equipmentId: string | null
  workId: string | null
  // Der Schaden, an dem das Dokument hängt (#801, PR 7): Foto, Gutachten, Schreiben der Versicherung. Ohne Fremdschlüssel
  // wie Gerät und Arbeit (Schritt 0122); das Repository leert ihn, wenn der Schaden wegfällt.
  damageId: string | null
  // Unterlagen (#802, Entwurf 2026-12-05 Abschnitte 6, 7): eigener Ordner (`null`: direkt im Mietfuchs-Ordner des
  // Bezugs), Belegnummer (fortlaufend je Installation, nie neu vergeben), „gilt dauerhaft“ mit optionalem Ende
  // ('JJJJ-MM-TT'; beim Mietvertrag endet die Geltung mit dem Mietverhältnis) und der Verweis eines Eintrags „von
  // Mietfuchs“ ('<Art>:<Kennung>:<Zeitpunkt>', dann ohne Datei, bis ein PDF dazugelegt ist).
  folderId: string | null
  serial: number | null
  permanent: boolean
  validUntil: string | null
  generatedRef: string | null
}

// Ein eigener Ordner der Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 5.1, 11). Liegt unter `parentFolderId` oder,
// ohne ihn, direkt im Mietfuchs-Ordner seines Ankers: Objekt (`propertyId`, `null` = ganz oben, zu keinem Objekt) und
// höchstens eines von Wohnung, Mietverhältnis, Gerät, Schaden, Arbeit. Ein Unterordner trägt den Anker seines
// Elternordners.
export type DocumentFolder = {
  id: string
  parentFolderId: string | null
  propertyId: string | null
  unitId: string | null
  tenancyId: string | null
  equipmentId: string | null
  damageId: string | null
  workId: string | null
  name: string
  createdAt: string
}

// Was ein Beleg mit der Belegbuchung (#170) zu tun hat: an welchen Positionen er über gebuchte
// Zeilen hängt (zusätzlich zu `cost_items.invoice_file`) und ob er eine Auswertung hat. Der
// Belegordner liest beides aus `GET /api/uploads`.
export type UploadLinks = {
  bookedItemIds: string[]
  // Je Position die Summe der gebuchten Zeilen dieses Belegs, in Cent (eine nicht gelesene Zeile zählt 0)
  bookedCents: Record<string, number>
  // `period`: der Zeitraum, in den die Auswertung bucht (`bookingPeriod`, #1029/#1030), ohne Objekt `null`. `periods`: die
  // Zeiträume, deren Positionen beim Zuordnen in Frage kommen: dieser, der gewählte, wenn nur das Rechnungsdatum woandershin
  // bucht (`chosenOtherPeriod`), und bei einem Leistungszeitraum über mehrere Zeiträume jeder davon (#1027). Beide fehlen
  // bei einem älteren Server. `placement`: was die Oberfläche braucht, um wie der Server vorauszusagen, ob die Auswertung in
  // einen am Beleg gewählten Zeitraum mitzieht (`periodAfterPlacing` in shared/assessment.ts), nur ohne gebuchte Zeile.
  assessment: {
    id: string; propertyId: string | null; open: boolean; period?: PeriodKey | null; periods?: PeriodKey[]
    placement?: Pick<StoredAssessment, 'propertyId' | 'year' | 'requestedYear' | 'requestedPeriod' | 'invoiceDate' | 'serviceFrom' | 'serviceTo'> & Partial<Pick<StoredAssessment, 'serviceStart' | 'byPayment' | 'paidOn'>>
  } | null
  // Liegt bei einem Darlehen (#1148): Dann steht der Beleg auch ohne Kostenposition nicht im Eingang.
  atLoan?: boolean
  // Die Darlehen dazu, mit dem Jahr des Auszugs (`null`: ein anderes Dokument): Der Auszug steht damit unter seinem Namen an
  // der Zinsposition jedes beteiligten Objekts zur Wahl.
  loanLinks?: UploadLoanLink[]
}
export type UploadLoanLink = { label: string; year: number | null; propertyIds: string[] }
// `archive` (#1246): der Beleg kommt aus Paperless-ngx (`matched: false`) oder gleicht einem Dokument dort. `url` führt
// dorthin und fehlt, wenn keine Verbindung mehr besteht.
export type UploadEntry = UploadInfo & UploadLinks & { archive?: { title: string, url: string | null, matched: boolean } }

// Die Verbindung zu Paperless-ngx (#1246), wie die Oberfläche sie sieht: vom Schlüssel nur seine letzten Zeichen.
export type DocumentArchiveTag = { id: number, name: string }
export type DocumentArchiveRefusal = { title: string, reason: string }
export type DocumentArchiveResult = {
  at: string
  auto: boolean
  // Neu im Eingang; was sich noch nicht ablegen ließ, zählt erst mit, wenn es dort liegt
  taken: number
  stuck: number
  // Dieselbe Datei gab es in Mietfuchs schon
  matched: number
  // Schon einmal geholt und hier gelöscht
  deleted: number
  refused: DocumentArchiveRefusal[]
  notes: string[]
  // Vom Nutzer beendet, auch durch eine neue Auswahl oder Verbindung; der Satz dazu steht in `notes`
  cancelled: boolean
  error: string | null
}
export type DocumentArchiveView = { connected: false } | {
  connected: true
  url: string
  keyHint: string
  // http zu einem Rechner außerhalb des Heimnetzes: Schlüssel und Belege gehen unverschlüsselt
  unencrypted: boolean
  tagId: number | null
  tagName: string
  doneTagId: number | null
  doneTagName: string
  autoFetch: boolean
  running: { auto: boolean, done: number, total: number | null } | null
  last: DocumentArchiveResult | null
  // Einmal geholt, hier inzwischen gelöscht und dort noch mit dem Schlagwort
  removed: number
  // Abgelehnte Dokumente, solange sie dort das Schlagwort tragen
  refused: DocumentArchiveRefusal[]
}
// `GET /api/uploads?fields=coverage` (#1079): je Beleg nur, was „Belege vollständig“ braucht (Übersicht aller Objekte).
export type UploadCoverage = Pick<UploadEntry, 'file' | 'bookedItemIds'>

// Ein Energieausweis, der die Wohnung unter „Gilt für“ nennt (#1074): `name` mit Ausstellungsdatum, `sole`: Er nennt nur sie.
export type UnitCertificate = { name: string; sole: boolean }

// Was mit einer Wohnung gelöscht würde (#142), für die Löschfrage der Oberfläche. Die Kaskade
// erledigen die Fremdschlüssel (db/schema.ts); hier steht nur, wie viel sie träfe.
// `costItemLinks`: vereinbarte Anteile, Teilnahmen und Einzel- oder Eigenbeträge an
// Kostenpositionen, die mit der Wohnung entfallen. `directCostItems`: direkt zugeordnete
// Rechnungen; sie bleiben (`ON DELETE SET NULL`) und gehen danach an den Vermieter.
export type UnitDependents = {
  tenancies: number
  meters: number
  readings: number
  payments: number
  costItemLinks: number
  directCostItems: number
  // Rechnungen einer Etagenheizung an der Wohnung; solange es welche gibt, lehnt das Löschen ab (S1).
  fuelDeliveries: number
  // Zimmer, die in dieser Wohnung liegen (#573); solange es welche gibt, lehnt das Löschen ab.
  rooms: number
  // Dokumente an der Wohnung und ihren Mietverhältnissen (#802); sie bleiben zusammen im Ordner „<Wohnung> (gelöscht)“
  // unter Haus allgemein, mit „mitlöschen“ nur, was gesperrt oder aufzubewahren ist (`documentsKeptAnyway`).
  documents: number
  documentsKeptAnyway: number
  // Mietverhältnisse anderer Einheiten, die sie als ihren Stellplatz nennen (#1313); nur, wenn es welche gibt
  parkingLinks?: number
  // Ausstattung der Wohnung (#801); sie fällt mit der Wohnung weg.
  equipment: number
  // Eigene Termine an der Wohnung (#801, PR 4); sie fallen mit der Wohnung weg.
  reminders: number
  // Erledigte Arbeiten an der Wohnung (#801, PR 5); sie fallen mit der Wohnung weg, ihre Kostenpositionen bleiben.
  works: number
  // Schäden an der Wohnung (#801, PR 7); sie fallen mit der Wohnung weg, ihre Arbeiten bleiben ohne Verweis.
  damages: number
  // Darlehen mit einem Anteil dieser Wohnung (#1148); der Anteil bleibt am Objekt.
  loans: number
  // Energieausweise für einzelne Wohnungen (#1074); sie bleiben, die Zuordnung fällt weg.
  certificates: UnitCertificate[]
}

// Was die Oberfläche aus einer KI-Belegauswertung bekommt: das Ergebnis, nicht die rohe Antwort
// des Modells. Die beschreibt `RawExtraction` in server/src/invoiceAmounts.ts, und dort ist alles
// `unknown`; `toExtraction` in server/src/extract.ts ist die eine Stelle, an der daraus diese
// Zusage wird.
//
// `amountEur` fehlt, wenn das Modell den Betrag nicht lesen konnte. Das ist der ehrliche Fall:
// Die KI füllt ein Formular vor, ein Mensch prüft es, und ein leeres Feld kann er ausfüllen.
// `description` und `category` sind dagegen Pflicht, weil toExtraction dort im Zweifel eine
// leere Zeichenkette liefert.
export type Extraction = {
  vendor?: string
  invoiceDate?: string
  periodStart?: string | null
  periodEnd?: string | null
  totalGrossEur?: number
  positions?: { description: string; category: string; amountEur?: number; labor35aEur?: number | null }[]
  // Vom Server gerechnet (#34, server/src/invoiceAmounts.ts): 'netto' heißt, die Positionen
  // standen ohne Umsatzsteuer da und wurden auf den Rechnungsbetrag hochgerechnet
  amountsAdjusted?: 'netto'
  // Der Lohnanteil nach §35a stand nur als ein Betrag da und wurde auf die Positionen verteilt
  laborFromTotal?: boolean
}

// KI-Auswertung eines Zählerfotos (universeller Eingang)
export type MeterReadingExtraction = {
  meterNumber?: string | null
  value?: number | null
  dateOnImage?: string | null
}

// Fehler mit Ausweg: Scheitert die KI an einem Beleg, der schon im Belegordner liegt, sagt die Antwort neben dem
// Satz des Servers (`error`) den Grund in einem Wort, damit die Oberfläche den passenden Ausweg anbietet, und dass
// der Beleg gespeichert ist (`kept`, mit seinem Namen in `file`). `service`: bei fehlender Bestätigung der Dienst,
// an den die Belege gingen. Gilt für /api/extract, /api/intake und die beiden Routen der Heizung.
// 'address': Unter der eingestellten Adresse antwortet keine passende Schnittstelle. `provider`: bei 'unreachable'
// die Art des Anbieters, damit der Satz Ollama nur nennt, wo es um Ollama geht.
// `e-invoice` (#189): eine E-Rechnung als XML-Datei, die Mietfuchs nicht übernimmt; gefragt wurde keine KI.
export type AiFailureReason = 'unreachable' | 'address' | 'model' | 'key' | 'quota' | 'consent' | 'timeout' | 'other' | 'e-invoice'
// `meterPhoto`: Der Schuhkarton hat ein Zählerfoto erkannt und ist am Ablesen gescheitert.
// `eInvoiceRefusal` (#189): Das PDF trug eine E-Rechnung, die Mietfuchs nicht übernimmt, und warum.
export type AiFailure = { error: string; file: string; reason: AiFailureReason; kept: true; service?: string; provider?: 'ollama' | 'openai'; meterPhoto?: true; eInvoiceRefusal?: string }

// Antwort von /api/extract. `assessment` ist die gespeicherte Auswertung (Belegbuchung, #170);
// `null`, wenn sie sich nicht speichern ließ.
export type ExtractResult = { file: string; extraction: Extraction; assessment: AssessmentView | null; eInvoiceRefusal?: string }

// Antwort von /api/intake: erkennt automatisch Rechnung vs. Zählerfoto
export type IntakeResult = { file: string } & (
  | { kind: 'rechnung'; extraction: Extraction; assessment: AssessmentView | null }
  | { kind: 'zaehler'; reading: MeterReadingExtraction }
) & { eInvoiceRefusal?: string }

// ---------- KI: Messdienstabrechnung und Lieferantenrechnung (Heizung PR 20, #103) ----------
//
// Was der Browser aus der Auswertung bekommt, mit engen Typen. Die rohe Antwort des Modells sieht der
// Browser nie; die Zusage entsteht in server/src/extractHeating.ts (`toServiceExtraction`,
// `toFuelExtraction`). Alles ist ein Vorschlag: Ein Mensch prüft und speichert über die bestehenden Routen.

// Eine Nutzerzeile eines Kostenblocks: Name und Lage, wie gedruckt, der Nutzungszeitraum, falls gedruckt,
// und der Betrag („Ihre Kosten“). `vacancy`: die Abrechnung nennt die Zeile Leerstand. `changeFeeEur` (#713): die
// Nutzerwechselgebühr oder die Kosten der Zwischenablesung, die **in** `amountEur` stecken; nur gesetzt, wenn größer als
// null und nicht höher als der Betrag.
export type ServiceUserLine = { label: string; unitLabel: string | null; from: string | null; to: string | null; amountEur?: number; vacancy: boolean; changeFeeEur?: number }

// Ein Kostenblock der Abrechnung (Heizung und Warmwasser, Kaltwasser, …) mit der Kostenart aus der Liste
// der Kostenarten (leer, wenn das Modell keine aus der Liste nannte) und der gedruckten Summe des Blocks.
export type ServiceBlock = { title: string; category: string; totalEur?: number; lines: ServiceUserLine[] }

// Der CO₂-Block (§ 7 Abs. 3 CO2KostAufG), wie der Messdienst ihn druckt. `landlordPercent` in Prozent.
export type ServiceCo2Extraction = { emissionsKg: number | null; areaM2: number | null; kgPerM2: number | null; landlordPercent: number | null; totalEur: number | null; landlordEur: number | null }

// Die Heiz- und Warmwasserkostenabrechnung eines Messdienstes oder einer Gemeinschaft. `usersTotalEur` ist S,
// die gedruckte Summe der zu verteilenden Heiz- und Warmwasserkosten (Entwurf 5.5); `deductionEur` der Betrag
// der Zeile „Abzüglich CO₂-Kosten Vermieter“, positiv, oder null ohne eine solche Zeile. `fuelGrossEur` und
// `fuelNetEur` sind G und V: die Brennstoffkosten der Kostenaufstellung vor und nach einem Abzug.
export type ServiceStatementExtraction = {
  vendor?: string
  periodStart?: string
  periodEnd?: string
  unitsCount: number | null
  usersTotalEur: number | null
  deductionEur: number | null
  fuelGrossEur: number | null
  fuelNetEur: number | null
  co2: ServiceCo2Extraction | null
  dhwMethod: DhwMethod | null
  blocks: ServiceBlock[]
}

// Eine Teilmenge laut Rechnung (Entwurf 3.2 Stufe 3): Teilzeitraum mit Energie und Betrag, brutto.
export type FuelInvoicePartExtraction = { from: string; to: string; energyKwh: number | null; amountEur: number | null; fixedEur: number | null; emissionsKg: number | null; co2CostEur: number | null }

// Die Rechnung eines Brennstoff- oder Wärmelieferanten mit den Angaben nach § 3 Abs. 1 Nr. 1–4 und 6
// CO2KostAufG. `co2CostNet`: die Rechnung nennt den Preisbestandteil ohne Umsatzsteuer (§ 3 Abs. 3 verlangt
// ihn mit). `bioCostEur`: der Preisbestandteil für den nach § 43 Abs. 1 GModG anteilig zu nutzenden Brennstoff
// (§ 3 Abs. 1 Nr. 6). `amountsAdjusted`: Mietfuchs hat Netto-Teilmengen anteilig auf den Rechnungsbetrag
// hochgerechnet; `amountsNetUnadjusted`: das Modell meldete netto, hochgerechnet wurde aber nicht.
export type FuelInvoiceExtraction = {
  vendor?: string
  invoiceDate?: string
  deliveredAt?: string
  periodStart?: string
  periodEnd?: string
  totalGrossEur: number | null
  fixedEur: number | null
  quantity: number | null
  quantityUnit: FuelQuantityUnit | null
  energyKwh: number | null
  gasBasis: GasBasis | null
  heatingValue: number | null
  emissionsKg: number | null
  co2CostEur: number | null
  co2CostNet: boolean
  emissionFactor: number | null
  bioCostEur: number | null
  parts: FuelInvoicePartExtraction[]
  amountsAdjusted?: 'netto'
  amountsNetUnadjusted: boolean
}

export type ServiceExtractResult = { file: string; extraction: ServiceStatementExtraction }
export type FuelExtractResult = { file: string; extraction: FuelInvoiceExtraction }

// Die Ampel einer ausgewerteten Rechnungsposition (Schnellerfassung, Belegbuchung #170): grün
// heißt sicher, gelb prüfen, rot fehlt etwas. Steht hier, weil Server und Browser sie zeigen.
export type TrafficLight = 'gruen' | 'gelb' | 'rot'

// ---------- Belegbuchung (#170) ----------
//
// Eine Auswertung ist das gespeicherte Ergebnis der KI zu einem Beleg, eine je Datei. Ihre Zeilen
// sind die Positionen der Rechnung. Ob eine Zeile gebucht ist, steht an ihr und nur dort; der
// Zustand wird abgeleitet (server/src/assessment.ts, `lineState`): ohne `costItemId` offen oder
// verworfen, mit ihr angelegt oder verknüpft. Löscht jemand die Position, macht der Fremdschlüssel
// (`ON DELETE SET NULL`) die Zeile von selbst wieder offen.
export type AssessmentBooking = 'created' | 'linked'
export type AssessmentLineState = 'open' | 'dismissed' | 'created' | 'linked'

export type AssessmentSource = 'ki' | 'e-rechnung'

export type StoredAssessment = {
  id: string
  file: string
  propertyId: string | null
  // Zieljahr der Buchung: das Jahr aus dem Beleg, sonst das gewählte; änderbar
  year: number
  // Das Jahr, das die KI aus dem Beleg gelesen hat (Leistungszeitraum, sonst Rechnungsdatum)
  detectedYear: number | null
  // Das gewählte Kalenderjahr: beim Auswerten mitgeschickt (die Seite, von der aus ausgewertet
  // wurde), danach das von Hand gesetzte; `null`, wenn keines mitkam. Es bleibt auch ohne Objekt
  // stehen (Durchsicht von #222, I1). Weicht `year` davon ab, steht die Ampel auf gelb und nichts ist
  // vorab angehakt.
  requestedYear: number | null
  // Der gewählte Abrechnungszeitraum (#208), aus `requestedYear` gebildet, sobald es ein Objekt gibt;
  // ohne Objekt `null`, denn ein Zeitraum ist nur am Objekt bestimmt (G-B7).
  requestedPeriod: PeriodKey | null
  // Der Leistungszeitraum, den die KI oder die E-Rechnung (BT-73/74) aus dem Beleg gelesen hat (#983), beide oder
  // keiner, je 'JJJJ-MM-TT'. Er entscheidet über den Zielzeitraum (`bookingPeriod`); vorher galt nur das Jahr.
  serviceFrom: string | null
  serviceTo: string | null
  // Der Leistungsbeginn, wenn die Auswertung nur ihn und kein Ende gelesen hat (#1028), sonst null. Er entscheidet über
  // den Zielzeitraum statt des Rechnungsdatums (`dayOfAssessment`).
  serviceStart: string | null
  // Nach Zahlung statt nach Leistungszeitraum buchen (#1033): alle Zeilen außer den Heizkosten kommen in das Jahr der
  // Buchung, gleich was die Rechnung als Leistungszeitraum nennt (`placeLine` in shared/assessment.ts). Fehlt oder `false`: nach Leistung.
  byPayment?: boolean
  // Der Tag der Zahlung, vom Nutzer angegeben, nur mit `byPayment` ('JJJJ-MM-TT'). Gefragt wird er bei abweichendem
  // Abrechnungsjahr: Dort bestimmt erst der Tag den Zeitraum, das Jahr der Buchung führte in einen falschen. Fehlt er: das Rechnungsdatum.
  paidOn?: string | null
  vendor: string | null
  invoiceDate: string | null
  totalGrossCents: number | null
  // Vom Server gerechnet (#34): Positionen ohne Umsatzsteuer hochgerechnet, Lohnanteil verteilt
  amountsAdjusted: 'netto' | null
  laborFromTotal: boolean
  // Woher die Angaben stammen (#189): aus der KI oder aus dem XML einer E-Rechnung
  source: AssessmentSource
  // Rechnungsnummer (BT-1) einer E-Rechnung, um dieselbe Rechnung ein zweites Mal zu erkennen
  invoiceNumber: string | null
  // Was der Vermieter zu einer E-Rechnung wissen muss (eInvoice/check.ts); jede macht die Zeilen rot
  eInvoiceNotes: string[]
  // Die nächste Zeilennummer, die es in dieser Auswertung noch nie gab (Hochwassermarke)
  nextIdx: number
  createdAt: string
}

export type StoredAssessmentLine = {
  assessmentId: string
  idx: number
  description: string
  category: string
  // Die Kostenart kam nur über die Beschreibung zustande (Ampel gelb)
  categoryGuessed: boolean
  // `null` heißt „nicht gelesen“, 0 ist eine Angabe
  amountCents: number | null
  labor35aCents: number | null
  booking: AssessmentBooking | null
  costItemId: string | null
  dismissed: boolean
  // Bei einer erneuten Auswertung dazugekommen, als aus dem Beleg schon Zeilen gebucht waren: Die
  // schon gebuchten Positionen dieses Belegs sind dann mögliche Doppelungen (Integrationsdurchsicht, H1).
  reassessed: boolean
  // Der §35a-Lohnanteil ist nur aus der Art der Position vorgeschlagen (E-Rechnung, #189): gelb, nicht vorab angehakt
  laborGuessed: boolean
  // Die enthaltene Umsatzsteuer der Zeile aus der E-Rechnung (#316, BG-23 nach dem Netto der Positionen), passend zu
  // `amountCents`; `null` oder fehlend: nicht bekannt (KI, berichtigter Betrag, Zuschlag auf Dokumentebene).
  inputVatCents?: number | null
  inputVatByRate?: VatByRate[] | null
  // Der Leistungszeitraum dieser Zeile laut E-Rechnung (#1033); ohne ihn gilt der des Belegs (`placeLine` in
  // shared/assessment.ts). Nennt sie nur eine Seite oder ein Ende vor dem Beginn, stehen die Angaben so da: Dann gilt
  // ebenfalls der des Belegs, und die Ampel ist gelb (`unclearService`).
  serviceFrom?: string | null
  serviceTo?: string | null
}

// Die Angaben, die der Nutzer an einer Zeile vor dem Anlegen ändern kann.
export type LineFields = {
  description: string
  category: string
  amountCents: number | null
  labor35aCents: number | null
  // Art der Arbeitskosten (#698); fehlt ohne Lohnanteil und ohne Angabe.
  labor35aKind?: Labor35aKind
  key: CostKey
  // Der gemerkte Schlüssel (shared/allocation.ts), wenn die Zeile ihn übernimmt
  allocation: Allocation | null
  // Kosten der Gemeinschaft bei „laut Gemeinschaftsabrechnung“
  externalTotalCents: number | null
  // Nicht umlagefähig (#932): die Einheit, die die Position betrifft („Betrifft (für die Steuer)“, #163), beim Buchen
  // gewählt. Fehlt sie, gilt das ganze Gebäude wie bisher. Nur bei `showsTaxUnitField`, bei anderen Kostenarten fällt sie weg.
  taxUnitId?: string | null
}

// Was der Browser je Zeile entscheidet. `despiteCandidates`: angelegt, obwohl es eine Position
// gibt, die dieselbe Rechnung sein könnte; der Nutzer hat die Rückfrage bestätigt. Beim
// Verknüpfen darf er einen falsch gelesenen Betrag berichtigen; `despiteCandidates` bestätigt dort
// das Verknüpfen einer erneut ausgewerteten Zeile mit einer schon aus diesem Beleg gebuchten
// Position (Integrationsdurchsicht, H1).
export type LineDecision =
  // `joined` (#1315): weitere Zeilen derselben neuen Position („Alle Zeilen als eine Position anlegen“). `fields` nennt dann
  // Betrag und Lohnanteil der ganzen Position, also die Summe aller Zeilen; der Planer bucht alle oder keine.
  | { idx: number; action: 'create'; fields: LineFields; despiteCandidates?: boolean; joined?: number[]; besides?: string }
  // `besides` (#1360): bewusst zusätzlich zu dieser Position; nach ihr fragt der Planer dann nicht mehr, nach jeder anderen schon.
  // `labor35aKind` (#698): nur für eine Position, die noch keine Art und keine verknüpfte Zeile hat (`laborKindOpen`).
  | { idx: number; action: 'link'; costItemId: string; amountCents?: number | null; labor35aCents?: number | null; labor35aKind?: Labor35aKind; despiteCandidates?: boolean }
  | { idx: number; action: 'dismiss' }
  // `despiteCandidates` (#1360): bestätigt, dass sich der Betrag einer abgerechneten Position ändert.
  | { idx: number; action: 'release'; despiteCandidates?: boolean }

// Eine Position, die dieselbe Rechnung sein könnte (shared/duplicates.ts). `formOnly`: Ihr Betrag
// hängt an weiteren Angaben (Einzelbeträge, Gemeinschaft, Teil einer aufgeteilten Rechnung), sie wird im Formular gepflegt.
// `part`: Sie ist ein Teil einer aufgeteilten Rechnung (#455), ihr Betrag nur der Anteil ihres Zeitraums.
// `laborKindOpen`: Die Position nennt keine Art der Arbeitskosten und trägt noch keine Zeile, etwa eine Schätzung (#698); die Wahl der
// Zeile gilt dann für sie.
// `splitLine`: Die Zeile selbst wird nach Tagen geteilt (#1027) und nur neu angelegt; die Position wird dann nur geöffnet.
export type LineCandidate = { id: string; description: string; amountCents: number; invoiceFile: string | null; key: CostKey; formOnly: boolean; part?: boolean; splitLine?: boolean; laborKindOpen?: boolean }

export type LineSuggestion = {
  fields: LineFields
  candidates: LineCandidate[]
  // Die aus **dieser** Auswertung schon gebuchten Positionen, mit denen sich die Zeile verknüpfen lässt (eine Rechnung
  // mit vielen Zeilen als eine Position). Keine Kandidaten: Sie färben nicht und fragen nicht nach. Fehlt bei einer
  // älteren Fassung des Servers.
  sameReceipt?: LineCandidate[]
  level: TrafficLight
  reasons: string[]
  preselected: boolean
}

// Eine Zeile, wie der Server sie zeigt: mit Zustand, der Beschreibung der Position, an der sie
// hängt, und für offene und verworfene Zeilen dem Vorschlag.
export type AssessmentLine = Omit<StoredAssessmentLine, 'assessmentId'> & {
  state: AssessmentLineState
  itemDescription: string | null
  // Hängt die Zeile an einem Teil einer nach Tagen geteilten Rechnung (#1027, Durchsicht S4): alle Teile der Quelle mit
  // ihrem Zeitraum, der Reihe nach. Fehlt das Feld, hängt sie an einer ungeteilten Position.
  itemParts?: { id: string; description: string; amountCents: number; periodLabel: string }[]
  // Sind Teile dieser Quelle gelöscht (weniger Teile als Zeiträume): Die Ansicht nennt dann die übrigen statt des
  // Betrags der Zeile.
  partsDeleted?: true
  // Wohin die offene Zeile gebucht wird, nur wenn eine Zeile des Belegs einen eigenen Leistungszeitraum hat (#1033): Zeilen mit
  // verschiedener Angabe werden nicht zusammen eine Position.
  place?: string
  // Ob die Umsatzsteuer dieser Zeile gebucht wird, wenn sie woandershin kommt als der Beleg (#1033); sonst gilt die Angabe der Ansicht.
  inputVatApplies?: boolean
  suggestion: LineSuggestion | null
}

export type AssessmentView = StoredAssessment & {
  originalName: string
  lines: AssessmentLine[]
  // Hat die Auswertung noch offene Zeilen?
  open: boolean
  sumWarning: string | null
  // Der Zeitraum, in den die Auswertung bucht, und seine Bezeichnung (#208, `bookingPeriod`).
  // Optional, weil Testattrappen und ältere Antworten ihn nicht tragen.
  targetPeriod?: PeriodKey
  targetLabel?: string
  // Nur bei einer reinen Heizrechnung für eine Anlage mit eigener Heizperiode (#1315): die Heizperiode, in die sie kommt.
  // `targetPeriod` ist dann der Zeitraum, in dem diese abgerechnet wird.
  heatingPeriodLabel?: string
  // Bei einem gemischten Beleg, dessen Heizzeilen in einen anderen Zeitraum kommen als er: ihre Heizperiode und dieser Zeitraum
  heatingElsewhere?: { heatingPeriodLabel: string; targetLabel: string }
  // Die Wahl „nach Leistungszeitraum“ oder „nach Zahlung“ (#1033), nur wenn sie etwas ändert und noch nichts gebucht ist.
  // `label`: wohin „nach Zahlung“ bucht; `heating`: eine Zeile sind Heizkosten, für sie gilt die Wahl nicht.
  // `paidOn`: nur bei abweichendem Abrechnungsjahr da, dann fragt die Karte das Zahlungsdatum statt des Jahres; der Wert ist
  // der Tag, nach dem gebucht wird oder würde (das angegebene, sonst das Rechnungsdatum), null ohne beides.
  paymentChoice?: { active: boolean; label: string; heating: boolean; paidOn?: string | null }
  // Hat das Objekt im Zeitraum der Buchung ein Mietverhältnis mit Umsatzsteuer (#316)? Nur dann zeigt der Eingang die
  // enthaltene Umsatzsteuer der Zeilen, und nur dann bucht er sie an die Position.
  inputVatApplies?: boolean
}

// Je Position, die eine Buchung anlegt (`costItemId: null`) oder ändert: Betrag und Lohnanteil
// vorher und nachher.
export type PreviewItem = {
  costItemId: string | null
  lines: number[]
  description: string
  category: string
  year: number
  // Der Zeitraum der Position, nur bei abweichendem Rhythmus (#985, Gegenprüfung): Das Jahr allein sagt dort nicht, wohin
  // gebucht wird. Beim Kalenderobjekt fehlt es, die Vorschau nennt das Jahr wie bisher.
  periodLabel?: string
  // Nur bei einer neuen Heizposition mit eigener Heizperiode (#1315): `year` und `periodLabel` nennen dann den Zeitraum, in dem
  // sie endet und abgerechnet wird.
  heatingPeriodLabel?: string
  beforeCents: number | null
  afterCents: number
  beforeLabor35aCents: number | null
  afterLabor35aCents: number | null
}
// `topic`: worum eine Rückfrage geht, danach heißt der Dialog (`confirmTitle` in client/src/assessment.ts)
// `besides` (#1360): Statt den Betrag dieser Position zu ersetzen, lassen sich die Zeilen zusätzlich anlegen (`LineDecision.besides`).
export type PreviewProblem = { idx: number | null; message: string; openItemId?: string; topic?: 'duplicate' | 'taxYear' | 'replace'; besides?: string }

// Die Vorschau des Servers. `token` bindet eine Buchung an genau diesen Stand: Hat er sich bis
// zum Buchen geändert, antwortet der Server mit 409 und einer neuen Vorschau.
export type BookingPreview = {
  items: PreviewItem[]
  notices: string[]
  errors: PreviewProblem[]
  confirm: PreviewProblem[]
  token: string
  // Zieht eine Verknüpfung den Beleg in den gewählten Zeitraum (#985, Durchsicht S1), der Zeitraum nach den
  // Entscheidungen; sonst fehlt es und es gilt `targetPeriod` der Ansicht.
  targetPeriod?: PeriodKey
  targetLabel?: string
  // Ob die enthaltene Umsatzsteuer gebucht wird, nach diesem Zeitraum (wie `AssessmentView.inputVatApplies`).
  inputVatApplies?: boolean
}

// ---------- Abrechnungszeitraum (#208) ----------

// Der Schlüssel eines Abrechnungszeitraums: der Monat seines Beginns als 'JJJJ-MM'. Kein Zeitraum
// beginnt im selben Monat wie ein anderer, auch nicht über einen Rumpfzeitraum hinweg; deshalb ist
// der Beginnmonat eindeutig. Ein Markentyp über `string`: Eine Jahreszahl passt nicht hinein, und
// jede Stelle, die noch mit `year - 1` rechnet, fällt beim Übersetzen auf. Aus Text wird er nur in
// shared/period.ts.
export type PeriodKey = string & { readonly __periodKey: unique symbol }

// Der Rhythmus eines Objekts: der Beginnmonat von Anfang an (1 heißt Kalenderjahr) und die Wechsel
// als 'JJJJ-MM', ab denen jeder Zeitraum in diesem Monat beginnt. Die Zeiträume selbst werden daraus
// berechnet und nie gespeichert.
export type PeriodRules = { startMonth: number; changes: string[] }

// Ein Abrechnungszeitraum mit inklusiven Grenzen als 'JJJJ-MM-TT'. `short` heißt Rumpfzeitraum:
// kürzer als zwölf Monate, weil danach ein Wechsel kommt.
export type BillingPeriod = { key: PeriodKey; from: string; to: string; short: boolean }

// Der Zeitraum, wie eine Abrechnung ihn trägt, mit der Bezeichnung für Kopf und Druck
// („2025“, „2025/2026“, „01.01.–30.04.2025“).
export type SettlementPeriod = BillingPeriod & { label: string }

// ---------- Heizanlage (Heizung PR 4, Entwurf 5.3) ----------

// Womit geheizt wird. Pellets und Holz stehen getrennt, weil ihre Heizwerte verschieden sind
// (§ 9 Abs. 3 HeizkostenV, W8); Fernwärme heißt nicht pauschal „fossil“ (R-A28).
export type HeatingEnergy = 'gas' | 'oil' | 'lpg' | 'pellets' | 'wood' | 'districtHeating' | 'heatPump' | 'electric' | 'coal' | 'other'
// `perUnit`: Etagenheizungen mit Vertrag auf den Vermieter (§ 5 Abs. 1 Satz 2 CO2KostAufG); kommt mit PR 9.
export type HeatingSupply = 'central' | 'perUnit'
// Wer die Heizkostenabrechnung erstellt: Messdienst oder Gemeinschaft (`service`), Mietfuchs nach der
// Heizkostenverordnung (`self`, PR 10), niemand, also freie Schlüssel wie bisher (`manual`).
export type HeatingMethod = 'service' | 'self' | 'manual'
// Fernablesbarkeit und Einbau der Geräte als Angabe an der Anlage, wenn Mietfuchs die Zähler nicht
// kennt (G-C2, R-A1).
export type DevicesRemote = 'all' | 'none' | 'partial' | 'unknown'
export type DevicesInstalledAfter = 'all' | 'some' | 'none' | 'unknown'
// Wie die nicht fernablesbaren Geräte nach dem Stichtag eingebaut wurden (§ 5 Abs. 2 HeizkostenV,
// Nachprüfung von #230): einzeln als Ersatz oder Ergänzung in ein bestehendes, nicht fernablesbares
// System (Satz 4, dann Frist nach Abs. 3) oder als Ganzes neu (Satz 1). `null` heißt unbeantwortet.
export type NewDevicesInstall = 'single' | 'whole'
// `homeowners`: vermietete Eigentumswohnung, die Gemeinschaft liefert die Abrechnung (§ 1 Abs. 2 Nr. 3
// HeizkostenV, D-F2); nur mit `service`.
export type HeatingSource = 'building' | 'homeowners'
// Mieterwechsel: übrige Wärmekosten nach Gradtagen oder zeitanteilig (§ 9b Abs. 2 HeizkostenV). Wirkt
// bei `manual` erst auf Positionen „nur Heizung“ (PR 10, A2).
export type ChangeSplit = 'degreeDays' | 'time'
export type HeatingRole = 'supply' | 'dhwHeat' | 'totalHeat'
export type InsulationRule = 'applies' | 'notApplies' | 'unknown'
export type DhwMethod = 'heatMeter' | 'volumeFormula' | 'areaFormula'

// Wie der Betriebsstrom einer Zentralheizung mit Brenner erfasst ist (#266), eine freiwillige Angabe an der
// Anlage. Entscheidend ist der Stromvertrag, nicht der Zähler (Rechtsprüfung des Plans, M-1):
// - `ownMeter`: Die Heizung hat einen eigenen Stromvertrag mit eigenem Zähler und eigener Rechnung; diese
//   Rechnung wird als Heizposition mit dem Teil „Betrieb“ erfasst und umgelegt.
// - `deducted`: Der Strom läuft über die Stromrechnung des Hauses und wird beim Allgemeinstrom abgezogen
//   (gemessen mit Zwischenzähler oder geschätzt), gleich ob er danach über die Heizkosten umgelegt oder
//   selbst getragen wird. Ein Zwischenzähler hinter dem Hauszähler fällt hierunter, denn er ersetzt nur das
//   Schätzen, nicht den Abzug (BGH, Versäumnisurteil vom 20.02.2008, VIII ZR 27/07, Rn. 32).
// - `landlordPays`: eigener Stromvertrag mit eigenem Zähler und eigener Rechnung, deren Kosten der Vermieter
//   selbst trägt; in Mietfuchs steht davon nichts. Das schadet den Mietern nicht, vorausgesetzt, der Strom
//   steht auch nicht im Allgemeinstrom (BGH, Beschluss vom 13.09.2011, VIII ZR 45/11, Rn. 3; vgl. BGH, Urteil
//   vom 03.06.2016, V ZR 166/15, Rn. 15: „trägt er diese selbst, so dass der Mieter in seinen Rechten nicht
//   beeinträchtigt wird“).
// `null` an der Anlage heißt keine Angabe; der Hinweis verhält sich dann wie vor #266.
export type OperatingPowerHandling = 'ownMeter' | 'deducted' | 'landlordPays'

// Wer vor der Umstellung auf Wärmelieferung versorgte (Heizung PR 16, #213): der Vermieter mit eigener Anlage
// (die Mieter trugen die Heizkosten als Betriebskosten, § 556c BGB) oder die Mieter selbst, etwa mit
// Einzelöfen (BGH, Urteil vom 20.05.2026, VIII ZR 46/25: § 556c gilt dann nicht).
export type PreviousSupply = 'landlord' | 'tenant'

// Eine angeschlossene Wohnung. Die beheizte Fläche (§ 7 Abs. 1 Satz 5) kommt mit PR 10, der umbaute Raum in m³
// mit #322 (ein Wert, ganzer Raum oder beheizte Räume, wie der Vermieter ihn bestimmt hat). Fehlt `volumeM3`, ist
// keiner eingetragen.
export type HeatingPlantUnit = { unitId: string; heatedAreaM2: number | null; volumeM3?: number | null }

export type HeatingPlant = {
  id: string
  // #760 (Durchsicht A4): Nur in der Liste der Route: In einem noch nicht abgeschlossenen Zeitraum gilt an einem
  // Mietverhältnis der versorgten Wohnungen eine Heizstufe über 0. Dann bietet die Karte „Vorauszahlung wieder
  // zusammenführen“ an, auch wenn die Anlage nicht mehr „aufgeteilt“ sagt; `from` ist der früheste solche Monat.
  openHeatingSplit?: { from: string; tenancies: { tenantName: string; unitName: string }[] }
  propertyId: string
  name: string
  energy: HeatingEnergy
  supply: HeatingSupply
  method: HeatingMethod
  // Werden die Heizkosten getrennt abgerechnet, mit eigener Vorauszahlung (3.1)? `null` unbekannt.
  separateSettlement: boolean | null
  devicesRemote: DevicesRemote
  devicesInstalledAfter2021: DevicesInstalledAfter
  newDevicesInstall: NewDevicesInstall | null
  source: HeatingSource
  // Wärmepumpe (§ 12 Abs. 3 HeizkostenV): Verbrauch am 01.10.2024 schon erfasst? Sonst seit wann.
  captureInstalledOn: string | null
  capturedOnOct2024: boolean | null
  // Durchschnittliche Heizkosten 2022 bis 2024 bei Bruttowarmmiete (§ 12 Abs. 3 Satz 3), in Cent.
  warmRentAverageCents: number | null
  changeSplit: ChangeSplit
  // CO₂-Merkmale (Heizung PR 7, Entwurf 5.3): Nichtwohngebäude (§ 8 CO2KostAufG), Beschränkungen bei
  // energetischen Verbesserungen (§ 9) und Wärme aus dem Emissionshandel bei erstem Anschluss nach
  // dem Stichtag (§ 2 Abs. 4 Satz 2, nur bei Fernwärme).
  nonResidential: boolean
  restriction: Co2Restriction
  districtEtsNew: boolean
  // #712: Deckt die zweite Vorauszahlung (Heizstaffel) neben Heizung und Warmwasser auch die Kostenart „Wasser/Abwasser“
  // (was der Messdienst abrechnet)? Wirkt nur bei gemeinsamer Abrechnung, also wo die Anlage im Zeitraum des Objekts
  // abrechnet und die Vorauszahlung aufgeteilt ist: auf den Ausweis und auf den Anteil je Teil bei der Anpassung nach
  // § 560 Abs. 4 BGB, nie auf eine Summe. `false` ist das bisherige Verhalten (Heizung und Warmwasser).
  secondPrepaymentCoversWater: boolean
  // Eigene Heizperiode (#217, Heizung PR 5); `null` heißt wie das Objekt. Gesetzt nur über den Wechsel mit Vorschau.
  periodStartMonth: number | null
  // Die Wechsel der eigenen Heizperiode als 'JJJJ-MM', aufsteigend, wie beim Objekt (Heizung PR 5).
  // Ohne eigene Heizperiode leer.
  periodChanges: string[]
  // Die Zeitspannen, in denen die Heizkosten getrennt abgerechnet werden (Weg d), aufsteigend.
  separateSpans: SeparateSpan[]
  // `null`: alle Wohnungen des Objekts ohne „kein Anschluss: Wärme“ (#117). Eine Liste, auch eine
  // leere, nennt die angeschlossenen.
  units: HeatingPlantUnit[] | null
  // #322 (Durchsicht M1): Ohne Liste (`units` null) stehen beheizte Fläche und umbauter Raum je Wohnung hier, damit die
  // Werte die Liste „alle“ nicht in eine feste Liste verwandeln. Mit Liste stehen sie an deren Einträgen. Lesen über
  // `unitBasisOf` (shared/heatingPeriod.ts). Fehlt: keine Werte.
  basisValues?: HeatingPlantUnit[]
  // Kesseltausch (Heizung PR 9): der letzte Betriebstag einer stillgelegten Anlage und an der neuen die
  // Anlage, die sie ersetzt. Gesetzt nur über den Kesseltausch; sonst `null`.
  endsOn: string | null
  replacesPlantId: string | null
  // Gebäude (Heizung PR 9, § 5 Abs. 1 CO2KostAufG): Heizen zwei Anlagen gleichzeitig, sagt die zweite,
  // ob sie im selben Gebäude steht wie eine andere (deren Kennung) oder in einem eigenen (`'own'`).
  // `null`: nicht gefragt (die erste Anlage, oder sie ersetzt eine andere und übernimmt deren Angabe).
  buildingWith: string | null
  // Kesseltausch mit demselben Vorratsbrennstoff (Öl → Öl, Nachprüfung von #238): Verheizt die neue
  // Anlage den Brennstoff im Tank weiter? Dann ist der Restbestand der alten ihr Anfangsbestand; sonst
  // bleibt er beim Vermieter. `null`: nicht gefragt, weil die Anlage keine mit demselben Brennstoff ersetzt.
  takesOverStock: boolean | null
  // Eigene Heizkostenabrechnung (Heizung PR 10, Entwurf 5.3). Wird das Warmwasser mit derselben
  // Anlage bereitet (`combined`, dann wird nach § 9 aufgeteilt), getrennt (`separate`) oder gar nicht
  // (`none`)? Womit wird erfasst (bei `self` Pflicht; Heizkostenverteiler und Werte eines
  // Ablesedienstes kommen mit PR 12)? Grundkosten Heizung nach Wohnfläche oder beheizter Fläche
  // (§ 7 Abs. 1 Satz 5; Warmwasser immer nach Wohnfläche, § 8 Abs. 1). Und bei einer Wärmepumpe, wann
  // sie eingebaut wurde (§ 12 Abs. 3, Abweichung 1 des Plans).
  hotWater: HotWater
  capture: CaptureMethod | null
  areaBasisHeat: AreaBasisHeat
  heatPumpInstalledOn: string | null
  // Erzeugt die Anlage die Wärme allein oder mit einem weiteren Erzeuger? (Heizung PR 11, § 9 Abs. 1
  // Satz 5 und Abs. 2 Satz 6 Nr. 3 HeizkostenV). Nur für den Warmwasseranteil nach einer Formel gefragt.
  heatGeneration: HeatGeneration | null
  // Wärmepumpe: mehr als die Hälfte der Wärme des Gebäudes (Heizung PR 11, § 11 Abs. 1 Nr. 3 Buchst. a a. F.).
  heatPumpMajority: HeatPumpMajority | null
  // Wie der Betriebsstrom erfasst ist (#266); `null` heißt keine Angabe. Ausgewertet nur, wo Mietfuchs danach fragt
  // (`asksOperatingPowerHandling` in shared/operatingPower.ts); eine Anlage ohne Frage behält den Wert unbeachtet.
  operatingPowerHandling: OperatingPowerHandling | null
  // Wärmelieferung (Heizung PR 16, #213). `contracting`: Ein Dritter betreibt die Anlage im Haus und liefert
  // Wärme (eigenständig gewerbliche Wärmelieferung, § 1 Abs. 1 Nr. 2 HeizkostenV); `energy` ist dann der
  // Brennstoff seines Kessels. Fernwärme ist es ohne Merkmal. Bei beiden: Tag einer Umstellung während
  // laufender Mietverhältnisse, wer vorher versorgte, und wann die Umstellungsankündigung zuging (§ 556c Abs. 2
  // BGB, § 11 WärmeLV). Gesetzt oder entfernt wird das Merkmal an einer Anlage mit Lieferungen, Vorrat oder
  // CO₂-Angaben nur über den Kesseltausch.
  contracting: boolean
  heatDeliverySince: string | null
  previousSupply: PreviousSupply | null
  switchAnnouncedOn: string | null
  // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18, #215). `gmodg43InstalledOn`: Tag des Einbaus einer Gas-, Öl-
  // oder Flüssiggasheizung nach § 43 Abs. 1 GModG (im Neubau: Tag der Inbetriebnahme); gesetzt heißt, die
  // hälftige Teilung kann greifen. `emergencyInstall`: eingebaut nach irreparablem Ausfall der bisherigen
  // Heizung; `emergencyPriorDuty`: für die ausgefallene galt beim Ausfall schon eine Pflicht nach § 43 Abs. 1,
  // gefragt als „war sie eine Gas-, Öl- oder Flüssiggasheizung, nach dem 29.07.2026 in das bestehende Gebäude
  // eingebaut?“ (§ 5a Abs. 4; Prüfung M8). `newBuildingFirstUse`: Neubau, Tag der ersten Nutzung (§ 5b);
  // `buildingApplicationBefore20260513`: Bauantrag, Antrag auf Zustimmung oder Bauanzeige vor dem 13.05.2026.
  // `null` heißt jeweils unbekannt bzw. nicht angegeben. Die Mitteilung nach § 5d Abs. 4 steht am
  // Mietverhältnis (`Tenancy.halfSplitNoticeOn`).
  gmodg43InstalledOn: string | null
  emergencyInstall: boolean | null
  emergencyPriorDuty: boolean | null
  newBuildingFirstUse: string | null
  buildingApplicationBefore20260513: boolean | null
  // Die Zeiträume der eigenen Heizkostenabrechnung (Durchsicht von #239), aufsteigend; `until` NULL beim
  // laufenden.
  selfSpans?: SelfSpanRange[]
}
// Ein Zeitraum der eigenen Heizkostenabrechnung, Schlüssel von Heizperioden; `until` ist die erste ohne.
// `capture` und `hotWater` (Heizung PR 12, Durchsicht von #241, I2): womit der Verbrauch in diesem Zeitraum
// erfasst wird und wie das Warmwasser bereitet wird; eine Änderung beginnt einen neuen Zeitraum. Fehlt die
// Angabe (Zeitraum von vor PR 12), gilt die der Anlage.
export type SelfSpanRange = { from: string; until: string | null; capture?: CaptureMethod | null; hotWater?: HotWater | null }

// Die Angaben einer Heizperiode (Entwurf 5.3; den Vorrat seit Heizung PR 8). Geschrieben werden sie ab PR 6 (Warmwasser
// laut Messdienst), PR 10 (Verteilung) und PR 14 (§ 6a); PR 4 legt nur die Tabelle an.
export type HeatingPeriodData = {
  id: string
  plantId: string
  period: PeriodKey
  heatConsumptionPct: number | null
  waterConsumptionPct: number | null
  above70Agreed: boolean | null
  insulationRule: InsulationRule | null
  dhwMethod: DhwMethod | null
  dhwHeatKwh: number | null
  totalHeatKwh: number | null
  dhwVolumeM3: number | null
  dhwTempC: number | null
  dhwUnmeasurable: boolean | null
  infoTaxesText: string | null
  infoDistrictGhg: number | null
  infoDistrictPef: number | null
  climateFactor: number | null
  climateFactorPrev: number | null
  consumerContract: string | null
  infoContactsConfirmed: boolean | null
  // § 6a Abs. 3 Nr. 4 und 5 (Heizung PR 14): der Vergleichswert eines Durchschnittsnutzers in kWh je m²
  // Wohnfläche für die Heizperiode, mit Quelle (etwa die Vergleichswerte des Ablesedienstes; kein Durchschnitt
  // des eigenen Hauses, BR-Drs. 643/21, S. 19, 21), und die Quelle der beiden Klimafaktoren.
  infoReferenceKwhPerM2: number | null
  infoReferenceSource: string | null
  climateFactorSource: string | null
  // Ausnahme nach § 11, Vereinbarung nach § 2 und die monatliche Verbrauchsinformation (Heizung PR 14). Sie
  // stehen **je Heizperiode** und gelten ab ihr für die folgenden der Linie, bis eine spätere etwas anderes sagt
  // (`periodRulesOf` in server/src/heatingInfo.ts); `null` heißt: nicht beantwortet, es gilt die vorige.
  // So ändert eine Antwort keine frühere Heizperiode, weder eine offene noch eine abgeschlossene.
  // `exemptionScope`: nur die Wärme (`heat`) oder auch das Warmwasser (`both`, § 11 Abs. 2); ohne Antwort
  // nur die Wärme. `exemptionBillingAgreed`: § 2 Abs. 7 CO2KostAufG. `agreedOtherwise`: `none` heißt
  // ausdrücklich keine Vereinbarung.
  exemption: HeatingExemption | null
  exemptionScope: ExemptionScope | null
  exemptionBillingAgreed: boolean | null
  agreedOtherwise: AgreedOtherwise | null
  monthlyInfoElsewhere: boolean | null
  // Durchsicht von #243, R-W1: Quelle des beigelegten Vergleichs des Ablesedienstes (§ 6a Abs. 3 Nr. 4, bei
  // freien Schlüsseln Nr. 4 und 5), wo Mietfuchs ihn nicht rechnet; `null`: nicht bestätigt.
  infoComparisonSource: string | null
  // Vorrat (Heizung PR 8, Entwurf 5.3, 8.2): Einheit, Anfangsbestand mit Wert, kg und CO₂-Kosten, ob
  // er vor dem 01.01.2023 in Rechnung gestellt wurde, Endbestand und Tag der Peilung. Eingetragen wird
  // der Anfangsbestand nur in der ersten Heizperiode mit Vorrat; danach ist er der Endbestand der
  // Vorperiode.
  stockUnit: StockUnit | null
  openingQuantity: number | null
  openingCostCents: number | null
  openingEmissionsKg: number | null
  openingCo2Cents: number | null
  openingInvoicedBefore2023: boolean | null
  // Schon mit einer früheren Abrechnung umgelegt (nach Lieferung, vor dem ersten Vorrat): Dann zählt
  // der Anfangsbestand mit 0 € und ohne CO₂-Kosten, seine kg zählen für die Einstufung. `null`: keine
  // Antwort; dann gilt „ja“, wenn die Vorperiode Brennstoff dieser Anlage abgerechnet hat.
  openingAlreadySettled: boolean | null
  // Umsatzsteuer (#316, S1-6d): die im Wert des Anfangsbestands enthaltene Steuer; `null`: nicht angegeben.
  openingVatCents: number | null
  closingQuantity: number | null
  closingMeasuredOn: string | null
}

// Ein Wert eines Ablesedienstes für eine Wohnung und einen Nutzungszeitraum (Heizung PR 12, Entwurf
// 5.6). `heatValue` sind bewertete Einheiten für die Heizung, `waterValue` für das Warmwasser (optional:
// ohne ihn zählen die Warmwasserzähler). Die Grenzen gelten einschließlich. `heatUnit`: worin der Dienst
// die Heizung nennt, bewertete Einheiten (Heizkostenverteiler) oder kWh (Wärmezähler); das Warmwasser in m³.
export type ServiceHeatUnit = 'units' | 'kWh'
export type HeatingServiceValue = { plantId: string; period: PeriodKey; unitId: string; from: string; to: string; heatValue: number; waterValue: number | null; heatUnit: ServiceHeatUnit }

// Ein Heizkostenverteiler im Ausweis (Heizung PR 12, Entwurf 8.8): abgelesene Einheiten in der
// Heizperiode, Skala, Faktor und die bewerteten Einheiten, mit denen verteilt wird.
// `userKeys`, `from`, `to` (Durchsicht von #241, Recht-I1): der Nutzer bzw. die Gruppe nach § 9b Abs. 3 und
// ihr Zeitraum; jeder Mieter bekommt nur seine Zeilen.
export type HcaDeviceLine = { unitId: string; meterId: string; name: string; scale: HcaScale; factor: number; raw: number; rated: number; userKeys: string[]; from: string; to: string }

// ---------- Warmwasser ohne Wärmezähler (Heizung PR 11, Entwurf 8.3, #211) ----------

// Die Zeile der Heizwerttabelle des § 9 Abs. 3 HeizkostenV, nach der ein Brennstoff ohne Heizwert auf
// der Rechnung hilfsweise bewertet wird. Die Tabelle unterscheidet feiner als der Energieträger der
// Anlage (Erdgas H oder L, leichtes oder schweres Heizöl, drei Kohlen, Brennholz oder Hackschnitzel);
// deshalb wählt der Vermieter die Zeile an der Lieferung.
export type FuelGrade =
  | 'heatingOilEL' | 'heavyFuelOil' | 'naturalGasH' | 'naturalGasL' | 'lpg' | 'coke' | 'lignite' | 'hardCoal'
  | 'firewood' | 'woodPellets' | 'woodChips'
// Erzeugt die Anlage die Wärme allein (ein Kessel, eine Wärmepumpe, Fernwärme) oder zusammen mit einem
// zweiten Erzeuger (Solaranlage, Heizstab, zweiter Kessel)? § 9 Abs. 1 Satz 5 und Abs. 2 Satz 6 Nr. 3
// HeizkostenV („monovalente Wärmepumpe“). `null` heißt: nicht beantwortet.
export type HeatGeneration = 'single' | 'mixed'
// Liefert die Wärmepumpe mehr als die Hälfte der Wärme des Gebäudes? Nur für Abrechnungszeiträume, die vor
// dem 01.10.2024 beginnen (§ 11 Abs. 1 Nr. 3 Buchst. a HeizkostenV a. F.). `null` heißt: nicht beantwortet.
export type HeatPumpMajority = 'yes' | 'no' | 'unknown'
// Die Einheit eines Heizwerts und einer Brennstoffmenge im Sinne des § 9 Abs. 3.
export type HeatingValueUnit = 'l' | 'm3' | 'kg' | 'srm'
export type HeatingValueRow = { readonly kwh: number; readonly per: HeatingValueUnit }
// Die Heizwerttabelle einer Fassung: die Einheiten, in denen § 9 Abs. 3 Satz 1 den
// Brennstoffverbrauch bestimmt, und je Zeile Heizwert und Einheit. Schlüssel sind `FuelGrade`.
export type HeatingValueTable = {
  readonly units: readonly HeatingValueUnit[]
  readonly values: { readonly [grade: string]: HeatingValueRow }
}
// Ein Heizwert, mit dem der Warmwasseranteil gerechnet wurde: laut Rechnung oder hilfsweise aus der
// Tabelle des § 9 Abs. 3 HeizkostenV.
export type DhwHeatingValue = { label: string; kwh: number; per: HeatingValueUnit; source: 'invoice' | 'table'; grade: FuelGrade | null }
// Womit ein Formelwert umgerechnet wurde (§ 9 Abs. 2 Satz 6 Nr. 1 bis 3).
export type DhwFactorKind = 'gasCalorific' | 'heatSupply' | 'heatPump'
// Wogegen die Wärme für das Warmwasser gestellt wurde: Brennstoff in kWh laut Rechnung, Brennstoff als
// Menge (B = Q / Hᵢ), gelieferte Wärme (Fernwärme), Strom (Wärmepumpe mit Formel, Stromheizung
// gemessen), gemessene Gesamtwärme.
export type DhwDenominator = 'fuelKwh' | 'fuelQuantity' | 'deliveredHeat' | 'electricity' | 'measuredTotalHeat'
// Der Warmwasseranteil α einer Anlage in einer Heizperiode samt Rechenweg (Entwurf 8.3, 8.8 „α mit
// Methode“). `heatKwh` ist Q, wie es in den Bruch eingeht (bei einer Formel nach dem Faktor),
// `formulaKwh` das Ergebnis der Zahlenwertgleichung davor.
export type DhwStatement = {
  method: DhwMethod
  alpha: number
  heatKwh: number
  formulaKwh: number | null
  factor: { kind: DhwFactorKind; value: number } | null
  denominator: { kind: DhwDenominator; value: number; unit: 'kWh' | HeatingValueUnit }
  // Die Energie des Nenners in kWh, auch bei Brennstoff als Menge (Menge · Heizwert); für `self.alpha`
  // (PR 10: `referenceKwh`).
  energyKwh: number
  fuelForDhw: { quantity: number; unit: HeatingValueUnit; heatingValue: number } | null
  heatingValues: DhwHeatingValue[]
  // α beruht auf der Schätzung beim Abschluss (PR 7, PR 10 Abweichung 11).
  estimated: boolean
  steps: string[]
}

// Eine Heizposition, die beim Anlegen der Anlage zugeordnet werden kann (Vorschau, 11.2).
export type AssignableHeatingItem = Pick<CostItem, 'id' | 'period' | 'description' | 'amountCents'>

// ---------- Eigene Heizperiode und getrennte Heizkostenabrechnung (Heizung PR 5) ----------

// Ein Zeitraum, in dem die Heizkosten einer Anlage getrennt abgerechnet werden (Weg d, Entwurf 3.1).
// `from` ist der Monat X ('JJJJ-MM'), ab dem die Heizstaffel der getrennten Abrechnung gehört;
// `until` die erste Heizperiode, die wieder in der Gesamtabrechnung steht (W), `null` heißt: bis auf
// Weiteres. Getrennt abgerechnet wird jede Heizperiode, die in diese Spanne reicht und kein
// Abrechnungszeitraum des Objekts ist (`settledSeparately` in shared/heatingPeriod.ts). Gespeichert,
// weil Ein- und Ausschalten nicht rückwirkend wirken dürfen (C3, D1).
export type SeparateSpan = { from: string; until: PeriodKey | null }

// Die Korrektur der Heizvorauszahlung einer Heizperiode (Entwurf 3.1, D2 der achten Fassung).
// Endgültig (`provisional` false, ohne Monate) ersetzt sie die Anrechnung der ganzen Heizperiode;
// vorläufig gilt sie nur für die Monate `fromMonth` bis `toMonth`, die übrigen rechnen nach der
// Staffel. Eine vorläufige entsteht beim Aufteilen der Korrektur eines Abrechnungszeitraums und wird
// beim Abrechnen der Heizperiode durch die endgültige ersetzt.
export type HeatingPrepaymentOverride = {
  plantId: string
  period: PeriodKey
  cents: number
  provisional: boolean
  fromMonth: string | null
  toMonth: string | null
}

// Der Abschluss einer Abrechnung: wann, und wann sie an die Mieter ging (`sentAt`, gemeinsam für alle).
export type ClosedInfo = {
  closedAt: string
  sentAt: string | null
  // Versand je Mieter (#699), nur wo er abweicht oder die Zustellung notiert ist; fehlt sonst. Gelesen über
  // `tenantSentAt` und `dispatchOverview` (shared/sentAt.ts).
  dispatches?: SettlementDispatch[]
}
// `ownDate`: Für diesen Mieter gilt statt des gemeinsamen Datums `sentAt`, `null` heißt „noch nicht versendet“. Ohne
// `ownDate` gilt das gemeinsame, und `sentAt` ist `null`. `delivery`: „Wie zugestellt“, freier Text.
export type SettlementDispatch = { tenancyId: string; ownDate: boolean; sentAt: string | null; delivery: string | null }

// Einwendung des Mieters gegen eine versendete Abrechnung (#1016). `sentAt`: wann er diese Fassung bekam; `deadline`: Ende der
// Einwendungsfrist, gerechnet ab dem Versand (`objectionDeadline`), `null` ohne Versanddatum oder wo § 556 Abs. 3 BGB nicht
// gilt (Gewerbe, Stellplatz, Lager). `earlier`: gegen eine frühere, wieder geöffnete Fassung.
export type ObjectionStatus = 'open' | 'done'
export type SettlementObjection = {
  id: string; tenancyId: string; tenantName: string; receivedOn: string; status: ObjectionStatus; note: string | null
  sentAt: string | null; deadline: string | null; lastDay: string | null; earlier: boolean
  // Das gespeicherte Versanddatum lässt sich nicht als Tag lesen (alter oder bearbeiteter Bestand): keine Frist, die
  // Oberfläche sagt es (#1374)
  sentAtUnreadable?: true
}
// `tenants`: für wen sich eine Einwendung eintragen lässt, je Mieter die Fassungen, die er bekommen hat, die jüngste zuerst;
// welche gilt, sagt der Tag des Eingangs (`versionFor` in shared/objection.ts)
export type ObjectionVersion = Pick<SettlementObjection, 'deadline' | 'lastDay' | 'earlier' | 'sentAtUnreadable'> & { sentAt: string }
export type ObjectionTenant = Pick<SettlementObjection, 'tenancyId' | 'tenantName'> & { versions: ObjectionVersion[] }
// Eine Einwendung in der Akte ihres Mieters, offen oder erledigt; die übrigen Felder wie `openObjection` in „Demnächst fällig“
export type TenancyObjection = Omit<Extract<UpcomingDeadline, { kind: 'openObjection' }>, 'kind'> & { status: ObjectionStatus }
export type SettlementObjections = { objections: SettlementObjection[]; tenants: ObjectionTenant[] }

export type HeatingPeriodRef = { plantId: string; period: SettlementPeriod }
export type SeparateHeatingRef = { plantId: string; plantName: string; period: SettlementPeriod; deadline: string }
export type HeatingScopeRef = { kind: 'heating'; plantId: string; plantName: string }
// Eine Heizkostenabrechnung nach Weg d in der Liste für Cockpit und Abrechnungsseite (Heizung PR 5).
// `notSentTo` (#699): die Namen der Mieter, an die sie noch nicht versendet ist, während andere sie schon haben; `sentAt` ist
// dann das gemeinsame Datum. `lastSentAt`: das späteste Datum, nur wenn die Mieter sie an verschiedenen Tagen bekamen.
export type HeatingSettlementInfo = SeparateHeatingRef & { closed: (ClosedInfo & { notSentTo?: string[]; lastSentAt?: string }) | null }

// ---------- CO₂ (Heizung PR 6, Entwurf 5.5, 7, 9.5) ----------

// Wie die CO₂-Kosten in der Heizkostenabrechnung stehen. `serviceDeducted`: Der Messdienst hat den
// Anteil des Vermieters in der Kostenaufstellung abgezogen („Abzüglich CO₂-Kosten Vermieter“);
// `serviceShown`: nur ausgewiesen; `selfAfterService`: gar nicht aufgeteilt; `self`: Mietfuchs teilt
// selbst auf (PR 7). `serviceEnclosed` (#704): Der Messdienst hat aufgeteilt und weist es in seiner Abrechnung aus, die
// der Vermieter jedem Mieter beilegt; Mietfuchs prüft und bucht dann nichts und druckt statt des Blocks einen Verweis.
export type Co2Method = 'serviceDeducted' | 'serviceShown' | 'selfAfterService' | 'self' | 'serviceEnclosed'

// Ein Betrag „vom Vermieter übernommen“ laut Messdienst, je Mietverhältnis.
export type Co2TenantRelief = { tenancyId: string; cents: number }

// Ein Erstattungsanspruch eines Mieters, der selbst heizt (Heizung PR 19, #97; § 5 Abs. 3, § 6 Abs. 2, 3, § 8
// Abs. 2 CO2KostAufG). `amountCents`: der angezeigte Betrag; `settlePeriod`: der Abrechnungszeitraum des Objekts,
// in dem er verrechnet wird; `paidOutOn`: ausgezahlt am (nicht im Mietkonto; die Steuerübersicht
// führt die Auszahlung im Jahr als Werbungskosten). Die übrigen Felder sind die Grundlagen aus der Rechnung des Lieferanten für die Nachrechnung:
// `billedFrom`/`billedTo` der Zeitraum, für den der Lieferant abgerechnet hat (bei Öl oder Flüssiggas der Zeitraum,
// für den die Lieferung reicht); `ownAppliances` ein Gerät zu anderen Zwecken, das der Mieter selbst angeschafft
// hat und das ihm gehört (§ 6 Abs. 3 Satz 2); `commercialUse`/`commercialMetered` gewerbliche Nutzung und ob der
// Wärmeverbrauch getrennt gemessen und nachgewiesen ist (Satz 1); `halfSplitFrom` der Tag, ab dem § 5a für die
// Heizung des Mieters gilt, mit Netzentgelten und Biobrennstoff laut Rechnung.
export type Co2Refund = {
  id: string
  tenancyId: string
  supplierBilledAt: string
  claimedAt: string
  amountCents: number
  settlePeriod: PeriodKey | null
  paidOutOn: string | null
  billedFrom: string | null
  billedTo: string | null
  emissionsKg: number | null
  co2CostCents: number | null
  areaM2: number | null
  ownAppliances: boolean
  commercialUse: boolean
  commercialMetered: boolean
  nonResidential: boolean
  restriction: Co2Restriction
  halfSplitFrom: string | null
  gridFeeCents: number | null
  bioCostCents: number | null
}

// Die CO₂-Angaben einer Heizperiode. Die Felder `service*` stehen so in der Abrechnung des
// Messdienstes oder der Gemeinschaft. S (`serviceUsersTotalCents`) ist die gedruckte Zeile der zu
// verteilenden Kosten Heizung und Warmwasser, beim Vorwegabzug also nach dem Abzug (G-B3);
// `serviceUsersTotalApprox`: Die Zeile war nicht zu finden, S ist die Summe der Einzelbeträge
// aller Nutzeinheiten (Entwurf 7.3, R6). L ist `serviceLandlordCents`, L_self
// `serviceSelfLandlordCents`, G und V `serviceFuelGrossCents` und `serviceFuelNetCents`.
export type Co2Statement = {
  heatingPeriodId: string
  plantId: string
  period: PeriodKey
  method: Co2Method
  areaM2: number | null
  serviceEmissionsKg: number | null
  serviceAreaM2: number | null
  serviceKgPerM2: number | null
  serviceLandlordPermille: number | null
  serviceTotalCents: number | null
  serviceLandlordCents: number | null
  serviceUsersTotalCents: number | null
  serviceUsersTotalApprox: boolean
  serviceUnitsCount: number | null
  serviceCostItemId: string | null
  serviceSelfLandlordCents: number | null
  serviceFuelGrossCents: number | null
  serviceFuelNetCents: number | null
  reliefs: Co2TenantRelief[]
}

// Eine Zeile des Ausweises je Mieter: „vom Vermieter übernommen“ und „in Ihren Heizkosten
// enthalten“. `approximated`: nach dem Anteil an den Messdienstbeträgen gerechnet, weil die
// Abrechnung keinen Wert je Mieter nennt; `tenantCents` ist null ohne die CO₂-Kosten insgesamt.
// `tenantApproximated`: der Anteil des Mieters ist genähert ((C − L) · x / S); `false` heißt aus dem
// Betrag laut Messdienst berechnet (r · (1000 − ‰) / ‰), wegen des gerundeten r ebenfalls nicht
// centgenau. Ohne Angabe (ältere abgeschlossene Abrechnung) gilt er als genähert.
export type Co2TenantLine = { tenancyId: string; landlordCents: number; tenantCents: number | null; approximated: boolean; tenantApproximated?: boolean }

// Die Stufe als Spanne, für den Druckblock: von `from` bis unter `to` kg je m² (ohne `to`: ab).
export type Co2StageRange = { from: number; to: number | null; landlordPercent: number }

// Was die Abrechnung zur CO₂-Aufteilung einer Heizperiode weiß (Entwurf 9.5). `booked`: die
// Aufteilung ist gebucht (Probe bestanden oder S geschätzt); `deducted`: beim Messdienst schon
// abgezogen. `stage` ist die Stufe, in die Mietfuchs den Wert laut Messdienst einordnet, `table`
// die Tabelle (bei kurzer Heizperiode mit gekürzten Grenzen, `shortened`).
// Was die Einstufung bei der eigenen Aufteilung verändert hat (Heizung PR 7): § 8 (Nichtwohngebäude,
// 500 ‰ statt der Stufe), § 9 Abs. 1 (halber Anteil) und § 9 Abs. 2 (keine Aufteilung); seit Heizung PR 18
// § 5a (hälftige Teilung nach Anfall) und § 5d Abs. 3 (Zweifamilienhaus, nur Stufen).
export type Co2Adjustment = 'nonResidential' | 'restrictionHalf' | 'restrictionNone' | 'halfSplit' | 'twoFamily'

// § 5a CO2KostAufG im Ausweis (Heizung PR 18, Entwurf 9.5 „§ 5a anteilig“): der Anteil der CO₂-Kosten, der
// in die hälftige Teilung fällt (‰ der Heizperiode nach Anfall), die Anteile des Vermieters an Netzentgelten
// und Biobrennstoff (`null`, wenn eine Angabe fehlt) und ob § 5d Abs. 3 (Zweifamilienhaus) griff. `refused`: Der
// Abzug ist ganz oder für einzelne Wohnungen abgelehnt, weil die Brennstoffkosten ihn nicht tragen (#1624).
// `refusedVacant`: Alle oder einige der abgelehnten Wohnungen stehen leer; dort ist nichts abzuziehen.
export type Co2HalfSplit = { co2SharePermille: number; landlordGridFeeCents: number | null; landlordBioCents: number | null; basis: 'existing' | 'newBuilding'; twoFamily: 'excepted' | 'split' | null; refused?: 'all' | 'some'; refusedVacant?: 'all' | 'some' }

export type Co2Assessment = {
  method: Co2Method
  booked: boolean
  deducted: boolean
  totalCents: number | null
  landlordCents: number | null
  landlordPermille: number | null
  kgPerM2: number | null
  emissionsKg: number | null
  areaM2: number | null
  stage: Co2StageRange | null
  table: Co2StageRange[]
  shortened: boolean
  // Passt der Anteil laut Abrechnung zur Stufe des Werts (Nachstufung, Entwurf 9.2)? `null`: nicht zu
  // prüfen. Optional, weil eine vorher abgeschlossene Abrechnung es nicht kennt.
  stageMatches?: boolean | null
  selfLandlordCents: number | null
  selfApproximated: boolean
  tenants: Co2TenantLine[]
  // Verteilt nach den Positionen, die Brennstoff sein können, also ohne Betrieb und Messung (#1626). Fehlt, wenn nach allen
  // Heizkosten oder nach dem gekennzeichneten Brennstoff verteilt ist, und in einer vorher abgeschlossenen Abrechnung.
  shareBasis?: 'possibleFuel'
  // Woher die Angaben stammen (Heizung PR 7): laut Messdienst oder von Mietfuchs aus den Lieferungen,
  // dann mit der Abdeckung der Heizperiode durch die Rechnungen in Promille der Gradtage. Fehlt das
  // Feld (vor PR 7 abgeschlossen), sind es Angaben laut Messdienst.
  // `stock`: aus der Bestandsrechnung des Vorrats (Heizung PR 8).
  basis?: 'service' | 'deliveries' | 'stock'
  coveragePermille?: number | null
  // Bei der eigenen Aufteilung: § 8 und § 9, und woher die Fläche der Einstufung stammt (eingetragen
  // oder die Wohnfläche der versorgten Wohnungen, Entwurf 9.2, 9.5).
  adjustments?: Co2Adjustment[]
  areaSource?: 'entered' | 'served'
  // `building`: die gemeinsame Fläche mehrerer Anlagen eines Gebäudes (§ 5 Abs. 1 Satz 2 CO2KostAufG);
  // `plant`: die der Anlage. Fehlt in einer vorher abgeschlossenen Abrechnung.
  areaScope?: 'plant' | 'building'
  // Hälftige Teilung nach § 5a CO2KostAufG (Heizung PR 18); fehlt ohne Heizung nach § 43 Abs. 1 GModG.
  halfSplit?: Co2HalfSplit
  // Nur bei `method: 'serviceEnclosed'` (#704): die Mietverhältnisse mit einer Zeile aus den Messdienstpositionen dieser
  // Heizperiode. Ihre Abrechnung verweist anstelle des Blocks auf die beiliegende Heizkostenabrechnung des Messdienstes.
  enclosedFor?: string[]
  // Wer abgerechnet hat, für den Wortlaut des Verweises: der Messdienst oder, bei einer Eigentumswohnung, die Gemeinschaft.
  enclosedBy?: 'service' | 'homeowners'
}

// Eine Heizanlage in einer Abrechnung, mit der Heizperiode, die darin abgerechnet wird.
export type HeatingStatement = {
  plantId: string
  plantName: string
  energy: HeatingEnergy
  period: PeriodKey
  from: string
  to: string
  co2: Co2Assessment | null
  // Wärmelieferung durch einen Contractor (Heizung PR 16): `energy` ist dann `districtHeating` (die Energie der
  // Abrechnung), `fuelEnergy` der Brennstoff des Lieferanten, für die Beschriftung. Fehlen beide ohne Contracting.
  contracting?: boolean
  fuelEnergy?: HeatingEnergy
  // Lieferungen, Abgrenzung, Überträge und Lücken dieser Heizperiode (Heizung PR 7); fehlt ohne Lieferungen.
  fuel?: FuelAssessment
  // Die Bestandsrechnung dieser Heizperiode (Heizung PR 8). Sie friert mit dem Abschluss ein; die
  // Folgeperiode liest daraus ihren Anfangsbestand, die Vorperiode ihren Endbestand (G-A4). Fehlt
  // sie, gibt es keinen Vorrat oder er ließ sich nicht rechnen.
  stock?: HeatingStockStatement | null
  // Die eigene Heizkostenabrechnung dieser Heizperiode (Heizung PR 10), nur bei `method = 'self'`.
  self?: SelfHeatingStatement
  // Die Informationen nach § 6a (Heizung PR 14), bei eigener Abrechnung und bei freien Schlüsseln (dort ohne
  // die Vergleiche); nicht beim Messdienst, bei einer Etagenheizung und wenn Wärme und Warmwasser nach § 11
  // ausgenommen sind. Nach einem Kesseltausch einmal je Linie. Fehlt in älteren Abrechnungen.
  info?: HeatingInfoStatement
  // Die Prüfung der CO₂-Angaben nach dem CO2KostAufG (Heizung PR 17, #246): ob das Gesetz für diese Heizperiode
  // gilt (`applies`; nicht bei Wärme aus dem Emissionshandel mit Anschluss nach dem Stichtag, § 2 Abs. 4 Satz 2,
  // und nicht unter einer Ausnahme nach § 11 HeizkostenV für Wärme und Warmwasser ohne vereinbarte Abrechnung,
  // § 2 Abs. 7), die Ausnahme im Wortlaut der Abrechnung (`exemption`) und die Befunde je Rechnung. Anzeige und
  // Blatt für den Messdienst lesen sie von hier. Fehlt in älteren Abrechnungen.
  co2Check?: { applies: boolean; exemption: string | null; findings: { deliveryId: string; texts: string[] }[] }
  // Zweifamilienhaus nach § 5d Abs. 3 CO2KostAufG (Heizung PR 18, Durchsicht M2), gleich wer verteilt: `excepted`
  // ohne hälftige Teilung, `split` mit ihr trotz Zweifamilienhaus. Fehlt, wenn die Ausnahme nicht in Frage kommt.
  halfSplitTwoFamily?: 'excepted' | 'split'
}

// Was die Seite Heizkosten zu einer Heizperiode lädt (Heizung PR 6): die Angabe zum Warmwasser, die
// CO₂-Angaben und die Positionen der Anlage in dieser Heizperiode für die Probe.
export type HeatingPeriodView = {
  plantId: string
  period: PeriodKey
  label: string
  from: string
  to: string
  short: boolean
  closed: boolean
  // #690: Die laufende Heizperiode, die erst nach dem gefragten Zeitraum endet (`runningHeatingPeriod`). Sie steht hier
  // nur zum Erfassen; abgerechnet wird sie in dem Zeitraum, in dem sie endet.
  current?: boolean
  hotWater: Pick<HeatingPeriodData, 'dhwMethod' | 'dhwUnmeasurable' | 'dhwHeatKwh' | 'totalHeatKwh' | 'dhwVolumeM3' | 'dhwTempC'>
  // Für die Formeln (Heizung PR 11): Σ der Warmwasserzähler der angeschlossenen Wohnungen in der
  // Heizperiode als Vorschlag für V (null ohne solche Zähler) und die mit Warmwasser versorgte Fläche.
  // Beim Kesseltausch (Durchsicht von #240) gelten Vorschlag und Beschriftung der Laufzeit der Anlage
  // (`running`, sonst null); fehlt ein Stand, sagt `volumeMissing`, welcher.
  hotWaterBasis: { volumeFromMetersM3: number | null; volumeMissing: string | null; running: { from: string; to: string } | null; suppliedAreaM2: number }
  co2: Co2Statement | null
  items: Pick<CostItem, 'id' | 'description' | 'amountCents' | 'key' | 'tenancyAmounts' | 'selfAmounts' | 'fuelDeliveryId' | 'includesWater'>[]
  // Der Vorrat dieser Heizperiode (Heizung PR 8); `null` bei einer Anlage ohne Vorratsenergie.
  stock: StockView | null
  // Anteil nach Verbrauch dieser Heizperiode (Heizung PR 10), nur bei `method = 'self'`.
  distribution?: HeatingDistribution | null
  // Heizung PR 12: womit der Verbrauch in dieser Heizperiode erfasst wird (`null` ohne eigene Abrechnung) und
  // die Werte des Ablesedienstes dieser Heizperiode (leer bei anderer Erfassung).
  capture?: CaptureMethod | null
  serviceValues?: HeatingServiceValue[]
  // Die Warmwasserbereitung dieser Heizperiode bei eigener Abrechnung (Durchsicht von #241, I2), sonst `null`.
  selfHotWater?: HotWater | null
  // Heizung PR 14: die Eingaben zu § 6a dieser Heizperiode (eigene Zeile), die geltenden Angaben zu § 11, § 2,
  // monatlicher Information und Verbrauchervertrag und die Antworten der eigenen Zeile (`null`: keine).
  info: HeatingInfoInputs
  rules: HeatingRules
  ownRules: Pick<HeatingPeriodData, 'exemption' | 'exemptionScope' | 'exemptionBillingAgreed' | 'agreedOtherwise' | 'monthlyInfoElsewhere' | 'consumerContract'>
  // Durchsicht von #243: bereitet die Anlage Warmwasser (R-K6), und erlaubt das Haus eine Vereinbarung nach § 2 (R-K7)?
  centralHotWater: boolean
  agreeable: boolean
  // #891: die gespeicherte Schätzung des Betriebsstroms dieser Heizperiode und die Geräte zum Vorbelegen.
  operatingPower?: OperatingPowerEstimateView
}

// ---------- Brennstofflieferungen (Heizung PR 7, Entwurf 5.4, 8.2) ----------

export type FuelQuantityUnit = 'l' | 'kg' | 'm3' | 'kWh' | 'srm'
// Gas nach Brennwert (Hₛ) oder Heizwert (Hᵢ) abgerechnet.
export type GasBasis = 'hs' | 'hi'
// § 9 CO2KostAufG: Vorgaben stehen einer Verbesserung des Gebäudes, der Wärmeversorgung oder beidem entgegen.
export type Co2Restriction = 'none' | 'building' | 'supply' | 'both'

// Eine Teilmenge laut Rechnung (Stufe 3 in 3.2): ein Teilzeitraum mit eigener Menge und eigenem Betrag,
// etwa bei einer Preisänderung. `fixedCents` ist sein fester Preisbestandteil.
export type FuelDeliveryPart = {
  from: string
  to: string
  energyKwh: number | null
  amountCents: number
  fixedCents: number | null
  emissionsKg: number | null
  co2CostCents: number | null
}

// Eine Rechnung des Versorgers an der Heizanlage. `amountCents` steht nur bei einer Anlage mit
// Messdienst (dort zeigt keine Position auf die Lieferung) und bei einer Schätzung; sonst ist der Betrag
// die Summe der verknüpften Positionen. `sharePermille` ist ein eingetragener Anteil des
// verbrauchsabhängigen Teils an der Heizperiode, in der die Rechnung endet (Stufe 0). `estimated`:
// beim Abschluss geschätzt, weil die Rechnung fehlte (8.2). `usedByService`: der Messdienst hat die
// Rechnung in seinen Brennstoffkosten angesetzt (7.6).
export type FuelDelivery = {
  id: string
  plantId: string
  label: string
  invoiceDate: string | null
  deliveredAt: string | null
  invoiceFrom: string | null
  invoiceTo: string | null
  unitId: string | null
  amountCents: number | null
  quantity: number | null
  quantityUnit: FuelQuantityUnit | null
  energyKwh: number | null
  gasBasis: GasBasis | null
  heatingValue: number | null
  // Die Zeile der Heizwerttabelle (§ 9 Abs. 3 HeizkostenV), falls die Rechnung keinen Heizwert nennt
  // (Heizung PR 11). Der Heizwert laut Rechnung geht vor.
  fuelGrade: FuelGrade | null
  emissionsKg: number | null
  co2CostCents: number | null
  emissionFactor: number | null
  gridFeeCents: number | null
  bioCostCents: number | null
  sharePermille: number | null
  fixedCents: number | null
  estimated: boolean
  usedByService: boolean
  parts: FuelDeliveryPart[]
  // #251: Ergeben die Positionen zusammen weniger als 0 € (Gutschrift ohne Rechnung), hat der Vermieter angegeben,
  // dass die Rechnung dazu nicht in Mietfuchs steht (`standalone`); `null` heißt nicht beantwortet.
  creditNoteKind: CreditNoteKind | null
}
export type CreditNoteKind = 'standalone'

// Das Blatt „CO₂-Angaben für den Messdienst“ (Heizung PR 17, #210): je Rechnung, die die Heizperiode
// berührt, die Angaben des § 3 Abs. 1 Nr. 1–4 CO2KostAufG samt Menge, Zeitraum, Rechnungsdatum und Betrag,
// und die Hinweise der Plausibilitätsprüfung als fertige Sätze. Abgegrenzt wird nicht: Der Messdienst
// rechnet über seinen Zeitraum selbst.
export type Co2SheetDelivery = {
  id: string
  label: string
  invoiceDate: string | null
  from: string | null
  to: string | null
  deliveredAt: string | null
  quantity: number | null
  quantityUnit: FuelQuantityUnit | null
  energyKwh: number | null
  gasBasis: GasBasis | null
  emissionFactor: number | null
  emissionsKg: number | null
  co2CostCents: number | null
  amountCents: number | null
  estimated: boolean
  // Was davon in der Summe zählt (Durchsicht von #246, G-W1), nach denselben Regeln wie die Abrechnung:
  // `full` kg und CO₂-Kosten, `partial` beides mit `factor` (eine Schätzung für die Tage ohne Rechnung),
  // `kgOnly` nur die kg (§ 11 Abs. 2 Satz 2), `none` nichts (storniert, abgedeckte Schätzung). `note` sagt
  // es in der dritten Person, für den Empfänger des Blatts.
  counted: 'full' | 'partial' | 'kgOnly' | 'none'
  // Netzentgelte und Kosten des Pflichtanteils an Biobrennstoff laut Rechnung (§ 5a CO2KostAufG, Heizung PR 18);
  // fehlen in einem Blatt ohne Heizung nach § 43 Abs. 1 GModG.
  gridFeeCents?: number | null
  bioCostCents?: number | null
  factor: number
  note: string | null
  // Der Teil dieser Rechnung, den die Abrechnung der Heizperiode zuordnet (`fuel.deliveries`), mit Anteil in
  // Promille und Verfahren; `null` ohne Abgrenzung (Vorrat, Messdienst ohne Lieferzeilen).
  inPeriod: { emissionsKg: number | null; co2Cents: number | null; sharePermille: number; method: FuelMethod } | null
  findings: string[]
}
export type Co2SheetStock = Pick<HeatingPeriodData, 'stockUnit' | 'openingQuantity' | 'openingEmissionsKg' | 'openingCo2Cents' | 'openingInvoicedBefore2023' | 'openingAlreadySettled' | 'closingQuantity' | 'closingMeasuredOn'>
// Der Anfangsbestand als Zeile des Blatts (G-W2): seine kg zählen immer, seine CO₂-Kosten nur, wenn er
// nicht vor 2023 in Rechnung gestellt und nicht schon umgelegt wurde.
// Seit der Nachprüfung von #246 (O2a/O2b) die Entscheidung der Bestandsrechnung der Abrechnung: `co2CostCents`
// sind die dort berücksichtigten CO₂-Kosten; rechnet die Abrechnung den Vorrat nicht, die eingetragenen.
// `co2CostCents` ist der Betrag laut Rechnung bzw. Eintrag (wie bei den Rechnungen), `countedCents` der davon
// berücksichtigte Teil (Durchsicht von #246, Runde 3, S-K1). `adminNote`: die genauen Gründe einer
// unvollständigen Bestandsrechnung für den Vermieter, nicht gedruckt (W-N4).
export type Co2SheetOpening = {
  quantity: number | null
  emissionsKg: number | null
  co2CostCents: number | null
  countedCents: number
  kgCounted: boolean
  co2Counted: boolean
  note: string | null
  adminNote: string | null
  // `entered`: in dieser Heizperiode eingetragen; `carried`: aus dem Endbestand der Vorperiode übernommen,
  // dann gibt es keine Rechnung, und die CO₂-Kosten sind die übernommenen (Runde 4, S-K1).
  source: 'entered' | 'carried'
}
// Was die Abrechnung der Heizperiode daraus macht (Durchsicht von #246, Runde 3, S-W1): gelesen aus ihrem
// Ergebnis (`heating[]`), nicht vom Blatt gerechnet. `closing`/`consumed` aus der Bestandsrechnung des
// Vorrats, `inPeriod` die Summe der auf die Heizperiode abgegrenzten Rechnungen (`fuel.deliveries`) samt
// Abdeckung, `basis` die Grundlage der CO₂-Aufteilung mit kg/m² und Stufe (`co2`). Jede Angabe fehlt, wo
// die Abrechnung sie nicht hat.
export type Co2SheetBilling = {
  closing: { quantity: number; emissionsKg: number; co2Cents: number; measuredOn: string | null } | null
  consumed: { quantity: number; emissionsKg: number; co2Cents: number } | null
  inPeriod: { emissionsKg: number; co2Cents: number; coveragePermille: number } | null
  basis: {
    source: 'stock' | 'deliveries'
    emissionsKg: number | null
    co2Cents: number | null
    kgPerM2: number | null
    areaM2: number | null
    landlordPermille: number | null
    stage: Co2StageRange | null
  } | null
}
// `areaM2`: die Fläche der Einstufung, eingetragen (`entered`) oder die Wohnfläche der Wohnungen, die die
// Anlage versorgt (`served`); `null`, wenn keine bekannt ist.
export type Co2Sheet = {
  propertyName: string
  address: string
  landlordName: string
  plantName: string
  energy: HeatingEnergy
  // Wärmelieferung durch einen Contractor (Heizung PR 16): `energy` ist `districtHeating`, `fuelEnergy` der
  // Brennstoff des Lieferanten.
  contracting?: boolean
  fuelEnergy?: HeatingEnergy
  period: { key: string; from: string; to: string }
  areaM2: number | null
  // `building`: die gemeinsame Fläche mehrerer Anlagen eines Gebäudes, wie die Abrechnung sie einstuft.
  areaSource: 'entered' | 'served' | 'building' | null
  nonResidential: boolean
  restriction: Co2Restriction
  districtEtsNew: boolean
  stock: Co2SheetStock | null
  opening: Co2SheetOpening | null
  billing: Co2SheetBilling
  deliveries: Co2SheetDelivery[]
  totals: { emissionsKg: number; co2CostCents: number }
  // Der Tag, an dem das Blatt erstellt wurde (R-K6), und ob geprüft wurde: nicht bei Wärme aus dem
  // Emissionshandel mit Anschluss nach dem Stichtag (§ 2 Abs. 4 Satz 2, R-W1).
  createdOn: string
  checked: boolean
  // Die Ausnahme nach § 11 HeizkostenV, unter der das CO2KostAufG nicht gilt (§ 2 Abs. 7), im Wortlaut der
  // Abrechnung (`co2Check.exemption`); `null` sonst.
  exemption: string | null
  // Heizung nach § 43 Abs. 1 GModG (Heizung PR 18): was der Messdienst für die hälftige Teilung nach § 5a
  // braucht. Fehlt ohne Merkmal und für Heizperioden ganz vor dem ersten Tag der Teilung.
  halfSplit?: Co2SheetHalfSplit
}

// `sharePermille`: Anteil der Heizperiode nach Gradtagen, in dem die CO₂-Kosten hälftig geteilt werden (0 im
// Zweifamilienhaus mit Ausnahme oder während der Ruhezeit nach § 5a Abs. 4); `excluded`: diese Ruhezeiten. Die
// Anteile des Vermieters an Netzentgelten und Biobrennstoff nur, wo die Abrechnung sie rechnet, sonst `null`.
export type Co2SheetHalfSplit = {
  installedOn: string
  status: 'applies' | 'excluded'
  newBuilding: boolean
  excluded: { from: string; to: string; rule: 'emergency1' | 'emergency2' | 'emergency3' }[]
  sharePermille: number
  landlordGridFeeCents: number | null
  landlordBioCents: number | null
  twoFamily: 'excepted' | 'split' | null
  // Wie in `Co2HalfSplit`.
  refused?: 'all' | 'some'
  refusedVacant?: 'all' | 'some'
}

// Eine Gradtagzahl des Deutschen Wetterdienstes für den Ort des Objekts und einen Monat ('JJJJ-MM').
export type DegreeDayValue = { month: string; value: number }

// Was eine abgeschlossene Heizperiode je Lieferung herein- (+) oder hinausgebucht (−) hat, dazu Ausstoß
// und CO₂-Kosten dieser Lieferung in der Heizperiode (G-A4).
export type FrozenFuelCarry = { deliveryId: string; plantId: string; period: PeriodKey; cents: number; emissionsKg: number; co2Cents: number }

// Wie der Teil einer Lieferung bestimmt ist (Stufen in 3.2).
export type FuelMethod = 'entered' | 'measured' | 'inside' | 'parts' | 'localDegreeDays' | 'degreeDays'

// Eine Lieferung in der Bewertung einer Heizperiode: ihr Anteil am Verbrauch (‰), ob sie geteilt ist,
// ihr Betrag und der Teil dieser Heizperiode, Ausstoß und CO₂-Kosten darin.
export type FuelDeliveryLine = {
  deliveryId: string
  label: string
  from: string | null
  to: string | null
  estimated: boolean
  method: FuelMethod
  sharePermille: number
  fixedKnown: boolean
  // #1023: geteilt nach dem Stand HT allein, weil der Zähler an diesem Tag im Rechnungszeitraum auf zwei Tarife umgestellt wurde
  highOnly?: string
  split: boolean
  amountCents: number | null
  inPeriodCents: number | null
  emissionsKg: number | null
  co2Cents: number | null
  // Energie in der Heizperiode in kWh, wie abgerechnet (Heizung PR 10); `null` ohne Angabe.
  energyKwh: number | null
}

// Ein Übertrag der Mieterseite dieser Heizperiode aus oder in die Heizperiode `period`.
// `totalCents`: die Summe der Positionen der Rechnung, aus der der Übertrag gerechnet ist (Nachprüfung von
// 47f2373: Wird sie nach dem Abschluss storniert, nennt die andere Heizperiode, was die Mieter zu viel trugen).
// `landlordBorne`: Der hinausgebuchte Teil steht beim Vermieter (`fuelClosedPeriod`), weil die andere Heizperiode
// beim Abschluss schon ohne ihn abgeschlossen war; sie hat ihn also nie hereingebucht, und eine Gegenbuchung
// dort gäbe es zweimal (Invariante, Startwert 509).
// `bookedCents` (#251, R-2): Die andere Heizperiode war schon mit einem anderen Teil abgeschlossen und hat diesen
// hereingebucht; hinausgebucht ist der heutige (`cents`), der Unterschied steht beim Vermieter.
// `inputVatCents` (#316, S1-6d): die im Übertrag enthaltene Steuer, abgeleitet aus seinen Positionen; fehlt ohne Angabe.
export type FuelCarryLine = { deliveryId: string; period: PeriodKey; cents: number; totalCents?: number; landlordBorne?: true; bookedCents?: number; inputVatCents?: number }

// Der Vorschlag einer geschätzten Lieferung für eine Lücke (8.2 Nr. 2), aus der letzten Rechnung.
export type FuelEstimateProposal = {
  from: string
  to: string
  amountCents: number
  emissionsKg: number | null
  co2CostCents: number | null
  // kWh im selben Verhältnis (Heizung PR 10, Abweichung 11); `null`, wenn die Vorlage keine nennt.
  energyKwh: number | null
  basedOn: string
  byMeter: boolean
  // Der Anteil der Rechnung `basedOn`, der für die Lücke angesetzt ist, in Promille (Durchsicht von #233,
  // Recht I2: Die Abrechnung nennt die Grundlage der Schätzung).
  factorPermille: number
}

// `zeroInvoices`: Rechnungen im Zeitraum der Lücke, deren Positionen zusammen 0 € ergeben (als storniert behandelt).
// `creditOnly` (#251): Lieferungen im Zeitraum der Lücke, deren Positionen zusammen weniger als 0 € ergeben
// (Gutschrift ohne Rechnung); sie decken keine Tage ab. `shortTemplate` (Durchsicht #277, S1): Es gibt eine Rechnung als
// Vorlage, aber keine deckt mindestens 100 ‰ der Gradtage der Lücke ab; geschätzt wird nicht.
export type FuelGap = { from: string; to: string; days: number; permille: number; estimate: FuelEstimateProposal | null; zeroInvoices?: string[]; creditOnly?: string[]; shortTemplate?: string }

export type FuelAssessment = {
  coveragePermille: number
  emissionsKg: number | null
  co2Cents: number | null
  deliveries: FuelDeliveryLine[]
  carries: FuelCarryLine[]
  gaps: FuelGap[]
  // Lieferungen, deren Positionen zusammen 0 € ergeben (als storniert behandelt) und die die Heizperiode
  // berühren. Eingefroren sagt das einer anderen Heizperiode, dass die Rechnung beim Abschluss verknüpft, aber
  // storniert war, und nicht unverknüpft (Runde 2 zu Startwert 515). Fehlt das Feld, gab es keine.
  zeroInvoiceIds?: string[]
}

// Die Rückfrage beim Abschluss (8.2, Dialog „Trotzdem abschließen?“).
// `deadline`: bis wann die Abrechnung, die abgeschlossen werden soll, den Mietern zugehen muss (Abwarten).
export type FuelGapQuestion = { plantId: string; plantName: string; period: PeriodKey; from: string; to: string; amountCents: number; deadline: string; zeroInvoices?: string[] }

// ---------- Brennstoffvorrat (Heizung PR 8, Entwurf 5.3, 8.2) ----------

// Die Einheit eines Vorrats: Liter (Heizöl, Flüssiggas), Kilogramm (Flüssiggas, Pellets, Holz, Kohle),
// Schüttraummeter (Holzhackschnitzel).
export type StockUnit = 'l' | 'kg' | 'srm'

// Ein Teil eines Vorrats mit seiner Herkunft. `costCents` null: Der Betrag ist unbekannt (Messdienst
// ohne Rechnungsbetrag). `co2Counted` false: in Rechnung gestellt vor dem 01.01.2023; die kg zählen,
// die CO₂-Kosten nicht (§ 11 Abs. 2 Satz 2 CO2KostAufG). `co2Cents` ist der Betrag laut Rechnung.
export type StockLayer = {
  label: string
  date: string | null
  quantity: number
  costCents: number | null
  emissionsKg: number
  co2Cents: number
  co2Counted: boolean
  // Umsatzsteuer (#316, Spezifikation 6.5): die im Wert der Schicht enthaltene Steuer, im Verhältnis ihres Werts zur
  // Lieferung (`layerVat` in server/src/fuelStock.ts). Fehlt das Feld, ist sie nicht bekannt: keine Angabe an den Positionen
  // der Lieferung oder ein Stand von vor der Steuer. Eine Schicht ohne Wert trägt keine Steuer.
  vatCents?: number
}

// Ein bewerteter Bestand, zusammen und je Teil. `co2Cents` zählt nur die berücksichtigten CO₂-Kosten;
// `costCents` ist null, wenn ein Teil keinen Betrag hat.
export type StockValue = {
  quantity: number
  costCents: number | null
  emissionsKg: number
  co2Cents: number
  layers: StockLayer[]
}

// Die Bestandsrechnung einer Heizperiode.
export type HeatingStockStatement = {
  unit: StockUnit
  opening: StockValue
  // Woher der Anfangsbestand kommt: eingetragen (erste Heizperiode mit Vorrat), aus dem Endbestand
  // der offenen Vorperiode oder aus dem eingefrorenen einer abgeschlossenen.
  openingSource: 'own' | 'previous' | 'frozen'
  deliveries: StockLayer[]
  closing: StockValue
  // Der Endbestand ist der eingefrorene Anfangsbestand der abgeschlossenen Folgeperiode (G-A4).
  closingFrozen?: boolean
  // Was diese Heizperiode an die nächste weitergibt: der Endbestand, wenn sie ihn als „im Vorrat“
  // gutschreibt; sonst (Verteilung nach Lieferung, ohne Schlüssel) derselbe Bestand mit 0 € und ohne
  // CO₂-Kosten, denn die Mieter haben ihn dann schon bezahlt (Befunde C1, I1 der Durchsicht von #237).
  // Fehlt das Feld (ältere Stände), ist es der Endbestand.
  handover?: StockValue
  // Der eingetragene Anfangsbestand war schon umgelegt und zählt mit 0 €; hier sein Wert laut Eintrag,
  // und ob der Vermieter es angegeben hat oder Mietfuchs es nach der Vorperiode annimmt.
  openingSettledCents?: number | null
  // `defaultLoose`: vorbelegt nur nach Heizpositionen ohne Kennzeichen „Brennstoff“ (Nachprüfung von 7ce5958).
  openingSettledSource?: 'entered' | 'default' | 'defaultLoose'
  closingMeasuredOn: string | null
  consumed: { quantity: number; costCents: number | null; emissionsKg: number; co2Cents: number }
  // Σ der Lieferungen dieser Heizperiode; null, wenn eine keinen Betrag hat.
  paidCents: number | null
  // kg aus Brennstoff mit Rechnung vor dem 01.01.2023, die in dieser Heizperiode verbraucht wurden.
  oldStockKg: number
}

// Was die Karte „Vorrat“ zu einer Heizperiode lädt.
export type StockRow = Pick<
  HeatingPeriodData,
  'stockUnit' | 'openingQuantity' | 'openingCostCents' | 'openingEmissionsKg' | 'openingCo2Cents' | 'openingInvoicedBefore2023' | 'openingAlreadySettled' | 'openingVatCents' | 'closingQuantity' | 'closingMeasuredOn'
>
export type StockView = {
  row: StockRow
  // Der Anfangsbestand aus der Vorperiode; dann ist keiner einzutragen. `frozen`: aus einer
  // abgeschlossenen Vorperiode.
  derived: { value: StockValue; period: PeriodKey; label: string; frozen: boolean } | null
  // Die Folgeperiode ist abgeschlossen und hat diesen Endbestand als Anfangsbestand übernommen;
  // dann ist der Endbestand gesperrt (G-A4).
  closingLockedBy: { period: PeriodKey; label: string } | null
  // Die Vorperiode hat Brennstoff dieser Anlage nach Lieferung abgerechnet (oder ist ohne Vorrat
  // abgeschlossen): Dann fragt die Karte, ob der Anfangsbestand schon umgelegt wurde (C1).
  askAlreadySettled: boolean
  // Die Vorbelegung des Servers ohne Antwort (Nachprüfung von 819398e): Nur bei `default` (ausdrücklich
  // Brennstoff in der Vorperiode) belegt die Karte „Ja“ vor; sonst bleibt die Auswahl leer und der Server
  // entscheidet nach der Schwelle.
  defaultAlreadySettled: 'default' | 'defaultLoose' | null
  statement: HeatingStockStatement | null
  // Bei einer abgeschlossenen Heizperiode die eingefrorene Bestandsrechnung, wie sie abgerechnet ist.
  frozen: HeatingStockStatement | null
  // Was fehlt oder nicht passt, als Satz für die Karte.
  problem: string | null
}

// ---------- Eigene Heizkostenabrechnung (Heizung PR 10, Entwurf 5.3, 8) ----------

export type HeatingTarget = 'both' | 'heating' | 'water'
export type HotWater = 'combined' | 'separate' | 'none'
export type CaptureMethod = 'heatMeter' | 'hca' | 'serviceValues'
// `volume` (#322): umbauter Raum in m³, nur für die Grundkosten der Heizung (§ 7 Abs. 1 Satz 5 HeizkostenV).
export type AreaBasisHeat = 'area' | 'heatedArea' | 'volume'

// Antwort des Vermieters zur Zwischenablesung an einer Grenze (Entwurf 3.5): keine, weil „nicht
// möglich“ (§ 9b Abs. 3 Alt. 1) oder „nicht durchgeführt“; oder eine Ablesung ab der Warngrenze, die
// er nach § 9b Abs. 3 Alt. 2 als ungenau behandelt (`imprecise`) oder bewusst verwendet
// (`useReading`). `date` ist der letzte Tag des bisherigen Nutzers (Abweichungen 8 und 22 des Plans).
export type InterimGapStatus = 'impossible' | 'missed' | 'imprecise' | 'useReading'
export type InterimGap = { unitId: string; date: string; status: InterimGapStatus; reason: string }

// Der Anteil nach Verbrauch einer Heizperiode, wie ihn die Seite Heizkosten zeigt (§ 6 Abs. 4, § 7
// Abs. 1 Satz 2). `own`: eigene Zeile dieser Heizperiode; `effective`: was gilt, eigen oder aus der
// Vorperiode; `begun`: die Heizperiode hat begonnen, ein anderer Anteil ist gesperrt; `first`: es
// gibt noch keinen Anteil.
export type HeatingDistribution = {
  own: { heating: number | null; water: number | null; insulationRule: InsulationRule | null; above70Agreed?: boolean }
  // `water` ist null, wenn es kein zentrales Warmwasser gibt oder der Wert fehlt (§ 8 Abs. 1 verlangt
  // eine eigene Wahl, Abweichung 14).
  // `above70Agreed` (Heizung PR 14): mehr als 70 % nach Verbrauch sind vereinbart (§ 10).
  effective: { heating: number; water: number | null; insulationRule: InsulationRule | null; above70Agreed?: boolean } | null
  inherited: boolean
  begun: boolean
  first: boolean
  forcedPercent: number | null
}

export type SelfPot = 'heating' | 'water'
export type SelfRole = 'tenancy' | 'vacancy' | 'self' | 'outside'
// Ein Topf im Ausweis (Entwurf 8.8): Kosten, Anteil nach Verbrauch, Gesamteinheiten, Preis je
// Einheit. `byAreaOnly`: kein Verbrauch erfasst, nur nach Fläche verteilt.
export type SelfPotView = {
  pot: SelfPot
  costCents: number
  consumptionPct: number
  byAreaOnly: boolean
  areaM2: number
  consumption: number
  // Heizkostenverteiler und Ablesedienste zählen Einheiten, keine Kilowattstunden (Heizung PR 12). Stehen alle Zähler
  // einheitlich in MWh oder Litern, ist es diese Einheit (#342, Durchsicht E2), sonst kWh bzw. m³.
  consumptionUnit: string
  baseCentsPerM2: number
  consumptionCentsPerUnit: number | null
  // Schätzung (Heizung PR 13): geschätzte Fläche des Topfs und ob sie die Grenze des § 9a Abs. 2
  // überschreitet; dann ist `consumptionPct` 0 und der Topf nur nach Fläche verteilt. Fehlen in einer
  // Abrechnung, die vor Heizung PR 13 abgeschlossen wurde.
  overThreshold?: boolean
  estimatedAreaM2?: number
  // Der Teil von `consumption`, der aus Schätzungen kommt (Durchsicht von #242, R-M9).
  estimatedConsumption?: number
  // #322: Steht der Topf Heizung nach umbautem Raum, sind `areaM2`, `estimatedAreaM2` und `baseCentsPerM2`
  // Kubikmeter; dann steht hier 'm³'. Fehlt: Quadratmeter.
  basisUnit?: 'm³'
  // Systemprüfung: Für diesen Topf ist an keiner Wohnung ein Gerät angelegt (bei einem Ablesedienst: kein Wert
  // eingetragen); er geht deshalb nur nach Fläche. Fehlt sonst und in älteren Abrechnungen.
  noDevices?: true
  // #690: Die Wohnungen (Namen), die für diesen Topf kein Gerät haben, während andere eins haben. Sie tragen den
  // Durchschnitt je m² der abgelesenen (`substitutedConsumption`); über der Grenze des § 9a Abs. 2 (`overThreshold`) oder
  // ohne abgelesene Wohnung (`byAreaOnly`) geht der Topf nur nach Fläche. Fehlt sonst und in älteren Abrechnungen (dort
  // sperrte eine solche Wohnung die Anlage).
  unequippedUnits?: string[]
  // #690: der Teil von `consumption`, den diese Wohnungen als Durchschnitt je m² der abgelesenen tragen (0 ohne Durchschnitt).
  substitutedConsumption?: number
}
// Eine Ablesung an einer Grenze: `date` null heißt, es gibt keine.
// `oldEndValue` (Durchsicht von #241, Recht-I2): bei einem Wechsel oder Stichtag an der Grenze der Stand davor; beim
// Heizkostenverteiler der Stichtagswert.
// `meterUnit` ist die Einheit des Zählers (UI-Durchsicht H5): Ein Wärmezähler in MWh erschien sonst als kWh.
// Ältere eingefrorene Stände haben sie nicht; dann gilt die Einheit des Topfes.
export type SelfReadingView = { meterId: string; meterName: string; meterUnit?: string; pot: SelfPot; boundary: string; date: string | null; value: number | null; oldEndValue?: number }
// Eine Grenze einer Wohnung für die Ampel der Seite Heizkosten.
export type SelfBoundaryView = {
  date: string
  kind: 'start' | 'end' | 'change'
  status: 'read' | 'off' | 'missing'
  offDays: number
  // Kein Mieterwechsel, sondern der Rand einer Überschneidung (#1444): Sie beginnt am Tag nach `date` oder endet an ihm.
  // Fehlt in älteren Abrechnungen.
  overlapEdge?: 'start' | 'end'
  // ab der Warngrenze neben dem Wechsel (`practice.reading-off-warning`); dann wählt der Vermieter, auch wenn `status`
  // 'missing' ist, weil am selben Wechsel der Stand des anderen Topfs fehlt (#1479)
  far: boolean
  gap: InterimGapStatus | null
  // Der Grund, wenn die Zwischenablesung nicht möglich war (Durchsicht von #239, I3).
  gapReason?: string
  // Die Zähler ohne Stand an dieser Grenze, mit Zählernummer, wenn eingetragen (Befund M7 aus #341);
  // fehlt in älteren Abrechnungen.
  missingMeters?: { name: string; number?: string }[]
  // Systemprüfung: Die Töpfe, für die an dieser Wohnung kein Gerät angelegt ist, obwohl die Verordnung eine Erfassung
  // verlangt. `status` beschreibt nur die Zähler, die es gibt (ohne einen ist es 'read'); die Oberfläche zeigt für diese
  // Töpfe den fehlenden Schritt. Fehlt, wenn nichts fehlt, und in älteren Abrechnungen.
  noDevicePots?: SelfPot[]
}
// Ein Nutzer einer Wohnung (Mieter, Leerstand, Eigennutzung, außerhalb) mit seinen Werten.
export type SelfUserView = {
  key: string
  role: SelfRole
  tenancyId: string | null
  label: string
  from: string
  to: string
  days: number
  degreeDayPermille: number
  heatingConsumption: number | null
  waterConsumption: number | null
  heatingGroup: boolean
  waterGroup: boolean
  // Der Betrag des Nutzers im Topf: die Summe seiner verteilten Zeilen (beim Mieter seine Kostenzeilen, sonst sein
  // Teil der Zeilen des Vermieters), nicht Topf mal Gewicht einmal gerundet. Eine Zeile für Heizung und Warmwasser
  // ist auf beide Töpfe geteilt; beide Beträge zusammen sind genau die Zeilen.
  heatingCents: number
  waterCents: number
  // Die Zahl der verteilten Zeilen (Positionen und Überträge), aus denen der Betrag des Topfs summiert ist; eine
  // Zeile für Heizung und Warmwasser zählt in beiden. Jede ist für sich gerundet: Um so viele Cent kann der Betrag
  // von Topf mal Gewicht abweichen, dazu einer für das Teilen solcher Zeilen auf die Töpfe (Grenze der Invarianten in
  // fuel-invariant.test.ts, gemessen, nicht bewiesen). Fehlt in Ständen, die vor dieser Angabe eingefroren wurden, und
  // ohne Verteilung.
  heatingRows?: number
  waterRows?: number
  // Der Teil seines CO₂-Abzugs, der auf den Topf entfällt (Abweichung 15): Topfbetrag nach Abzug =
  // heatingCents − heatingCo2Cents. 0 ohne Abzug.
  heatingCo2Cents: number
  waterCo2Cents: number
  // Der Verbrauch dieses Nutzers beruht auf einer Schätzung nach § 9a (Heizung PR 13).
  heatingEstimated?: boolean
  waterEstimated?: boolean
}
export type SelfUnitView = {
  unitId: string
  unitName: string
  areaM2: number
  heatAreaM2: number
  readings: SelfReadingView[]
  boundaries: SelfBoundaryView[]
  users: SelfUserView[]
}
export type SelfHeatingStatement = {
  ok: boolean
  // #690 (Nachprüfung S1): Hat keine versorgte Wohnung einen Anschluss an das Warmwasser, die Summe der Teile Warmwasser,
  // die beim Vermieter stehen (Grund `noWaterConnection`); eine eigene Zeile neben den Nutzern. Fehlt sonst.
  unconnectedWaterCents?: number
  // #1445: Überschneiden sich zwei Mietverhältnisse, tragen beide ihren Anteil voll; der doppelt berechnete Teil, der mit Minus
  // im Anteil des Vermieters steht, eine eigene Zeile neben den Nutzern. Fehlt sonst und in älteren Abrechnungen.
  overlapCents?: number
  // Die Erfassung der Heizperiode (Durchsicht von #242 Runde 3, N2-M1); fehlt in älteren Abrechnungen.
  capture?: CaptureMethod
  heatPump: 'applies' | 'notYet' | 'missing' | null
  changeSplit: ChangeSplit
  areaBasisHeat: AreaBasisHeat
  hotWater: HotWater
  alpha: { percent: number; dhwHeatKwh: number; referenceKwh: number; reference: 'fuel' | 'totalHeat'; estimated: boolean } | null
  // Der Rechenweg zum Warmwasseranteil (Heizung PR 11, Entwurf 8.8 „α mit Methode“); fehlt ohne α.
  dhw?: DhwStatement
  shares: { heating: number; water: number | null; forced: boolean; previous: { heating: number; water: number | null } | null; above70Agreed?: boolean } | null
  // Verteilt nach einer Vereinbarung nach § 2 HeizkostenV „nach Wohnfläche“ (Durchsicht von #243, G-W3).
  agreedArea?: true
  pots: SelfPotView[]
  units: SelfUnitView[]
  // Heizkostenverteiler je Gerät mit Skala und Faktor (Heizung PR 12, Entwurf 8.8) bzw. die Werte des
  // Ablesedienstes; nur bei dieser Erfassung.
  devices?: HcaDeviceLine[]
  serviceValues?: HeatingServiceValue[]
  // Schätzungen nach § 9a (Heizung PR 13), die Wohnungen und Töpfe, für die der Dialog eine anbietet, und
  // die Grenze des § 9a Abs. 2 (null, wenn nicht gefragt). Fehlen in einer Abrechnung, die vor Heizung PR 13
  // abgeschlossen wurde.
  estimates?: SelfEstimateView[]
  estimateOptions?: SelfEstimateOption[]
  threshold?: number | null
}

// ---------- Schätzung nach § 9a HeizkostenV (Heizung PR 13, Entwurf 5.6, 8.7) ----------

// Topf der Schätzung in der Schreibweise der Tabelle (Entwurf 5.6); die Rechnung nennt die Töpfe
// `heating` und `water` (shared/heating.ts ordnet zu).
export type EstimatePart = 'heat' | 'water'
// Die drei Wege des § 9a Abs. 1: Verbrauch der betroffenen Räume in vergleichbaren Zeiträumen,
// vergleichbarer anderer Räume im selben Zeitraum, Durchschnittsverbrauch des Gebäudes.
export type EstimateMethod = 'previousPeriod' | 'comparableUnit' | 'buildingAverage'
// Der Grund nach § 9a Abs. 1 Satz 1 (Durchsicht von #242, R-I1): Geräteausfall oder ein anderer zwingender Grund,
// aus dem der Verbrauch nicht ordnungsgemäß erfasst werden kann.
export type EstimateCause = 'deviceFailure' | 'wrongReading' | 'readingImpossible' | 'otherReason'
// Die Einheit des geschätzten Werts: die des Topfs bei der Erfassung, unter der geschätzt wurde.
export type EstimateValueUnit = 'kWh' | 'm³' | 'Einheiten'
// Eine Schätzung: der Verbrauch einer Wohnung in einem Topf für die ganze Heizperiode, in der Einheit
// der Erfassung (kWh, m³ oder Einheiten). Begründung ist Pflicht; `confirmed` heißt, der Vermieter hat
// bestätigt, dass der Verbrauch nicht ordnungsgemäß erfasst werden konnte. `capture` und `valueUnit`
// (Durchsicht von #242, G-I1): die Erfassung und Einheit beim Speichern; passt eine von beiden nicht mehr zur
// Heizperiode, rechnet Mietfuchs die Schätzung nicht (`heating.estimate-stale`).
export type HeatingEstimate = {
  plantId: string
  period: PeriodKey
  unitId: string
  part: EstimatePart
  value: number
  method: EstimateMethod
  reason: string
  confirmed: boolean
  cause: EstimateCause
  capture: CaptureMethod
  valueUnit: EstimateValueUnit
}
// Ein Vorschlag je Weg. `value` null mit Grund: keine Vorperiode, andere Länge, kein erfasster
// Verbrauch der übrigen Wohnungen.
export type EstimateProposal = { method: EstimateMethod; value: number | null; perM2: number | null; why: 'ok' | 'noPrevious' | 'lengthDiffers' | 'startMonthDiffers' | 'noMeasured' }
export type ComparableUnit = { unitId: string; unitName: string; perM2: number; value: number }
// Im Ausweis (Entwurf 8.8: „Schätzungen mit Methode“). `plantId`: die Anlage, an der die Schätzung steht (nach
// einem Kesseltausch auch die Vorgängerin der Linie); `users`: Zahl der Nutzer der Wohnung, deren Verbrauch
// aus der Schätzung kommt (mehr als einer heißt: wie nach § 9b Abs. 3 geteilt); `kept`: Zahl der Nutzer, die
// ihren abgelesenen Verbrauch behalten; `complete`: Die Ablesungen waren vollständig, die Schätzung ersetzt
// alle (`heating.estimate-complete`).
// `stale` (Durchsicht von #242, G-I1): eingetragen unter einer anderen Erfassung oder Einheit, wird nicht gerechnet.
export type SelfEstimateView = {
  plantId: string; unitId: string; unitName: string; part: EstimatePart; value: number; method: EstimateMethod; reason: string; confirmed: boolean
  cause: EstimateCause; capture: CaptureMethod; valueUnit: EstimateValueUnit
  users: number; kept: number; complete: boolean; stale?: boolean
  // Die Schätzung ersetzt bei einem Nutzer ein gemessenes Teilstück (Durchsicht von #242 Runde 2, N-I2); fehlt in älteren Abrechnungen.
  replacesMeasured?: boolean
  // Unverändert aus einer vorigen Heizperiode, die nicht vergleichbar ist (#1174)
  periodDiffers?: true
}
// Für den Dialog der Seite Heizkosten: je Wohnung und Topf mit Gerät, was fehlt (`why`, null heißt:
// nichts, eine Schätzung wäre die Markierung „unbrauchbar“; `noValues`: der Ablesedienst hat für die Wohnung
// keine Werte), die Fläche des Topfs und die Vorschläge.
export type SelfEstimateOption = {
  unitId: string
  unitName: string
  part: EstimatePart
  areaM2: number
  why: 'noReading' | 'replacement' | 'negative' | 'noValues' | null
  boundary: string | null
  estimated: boolean
  // Ein Teil der Heizperiode der Wohnung ist gültig abgelesen (etwa beim Vormieter); gezählt wird für § 9a Abs. 2
  // trotzdem die ganze Fläche (Durchsicht von #242, R-I5). Fehlt in älteren Antworten.
  partlyMeasured?: boolean
  proposals: EstimateProposal[]
  comparable: ComparableUnit[]
}

// ---------- Informationen nach § 6a HeizkostenV (Heizung PR 14) ----------

export type InfoContact = { name: string; url: string; what: string }
// `renewable`: § 11 Abs. 1 Nr. 3 Buchst. a (Wärmerückgewinnung, Solar; bis 30.09.2024 auch Wärmepumpen); `chp`:
// Buchst. b (Kraft-Wärme-Kopplung, Abwärme), nur wenn der Wärmeverbrauch des Gebäudes nicht erfasst wird.
export type HeatingExemption = 'none' | 'lowDemand' | 'disproportionate' | 'pre1981' | 'renewable' | 'chp' | 'authority'
// Welche Töpfe eine Ausnahme nach § 11 betrifft: nur die Wärme (Abs. 1) oder auch das Warmwasser (Abs. 2,
// „entsprechend“).
export type ExemptionScope = 'heat' | 'both'
// Vereinbarung nach § 2 HeizkostenV über die Verteilung; `none`: ausdrücklich keine.
export type AgreedOtherwise = 'none' | 'area' | 'fixedPercent' | 'consumption'
// Die Nummern des § 6a Abs. 3 Satz 1 HeizkostenV.
export type InfoItem = '1a' | '1b' | '1c' | '2' | '3' | '4' | '5'
// Was der Vermieter je Heizperiode zu § 6a einträgt, und die Postleitzahl des Objekts für den Hinweis zum
// Klimafaktor (Heizung PR 14).
export type HeatingInfoInputs = Pick<HeatingPeriodData, 'infoTaxesText' | 'infoDistrictGhg' | 'infoDistrictPef' | 'climateFactor' | 'climateFactorPrev' | 'climateFactorSource' | 'infoReferenceKwhPerM2' | 'infoReferenceSource' | 'infoComparisonSource'> & { postalCode: string | null }
// Ausnahme, Vereinbarung, monatliche Information und Verbrauchervertrag einer Heizperiode, wie sie gelten
// (eigene Zeile oder geerbt von der vorigen der Linie). `fromPeriod` je Angabe: die Heizperiode, aus der sie
// stammt (`null`: keine Antwort, es gilt die Vorgabe).
export type HeatingRules = {
  exemption: HeatingExemption
  // Mit Ausnahme der geltende Umfang (ohne Antwort `heat`); ohne Ausnahme null.
  exemptionScope: ExemptionScope | null
  exemptionBillingAgreed: boolean
  agreedOtherwise: AgreedOtherwise
  monthlyInfoElsewhere: boolean
  consumerContract: string | null
  fromPeriod: { exemption: string | null; agreedOtherwise: string | null; monthlyInfoElsewhere: string | null; consumerContract: string | null }
}
// Vergleich je Mieter (Nr. 4 und 5). Verbrauch in der Einheit des Topfs; `null`: nicht erfasst.
// `referenceKwh`: der Vergleichswert des Durchschnittsnutzers, umgerechnet auf Wohnfläche und Tage des
// Mieters; kein Hausdurchschnitt.
export type InfoComparison = {
  tenancyId: string
  label: string
  days: number
  prevDays: number | null
  heating: { now: number | null; estimated: boolean; referenceKwh: number | null; prev: number | null; nowAdjusted: number | null; prevAdjusted: number | null } | null
  water: { now: number | null; prev: number | null } | null
  // Der Mieter wohnte im vorhergehenden Zeitraum nicht in der Wohnung (Entwurf 15.1 Nr. 14).
  firstPeriod: boolean
  // Er wohnte dort, aber Mietfuchs kennt seinen Verbrauch im vorhergehenden Zeitraum nicht (keine
  // vergleichbare Ablesung, andere Erfassung, Werte eines Ablesedienstes).
  prevUnknown: boolean
  // Sein Verbrauch ist nach § 9a geschätzt: Die Vergleiche nach § 6a Abs. 3 gehören dann nicht dazu
  // (BR-Drs. 643/21, S. 19), und Mietfuchs nennt für ihn keine Kürzung dafür (Durchsicht von #243, R-W5).
  estimated: boolean
  // Was nur ihm fehlt (Nr. 4 ohne Wohnfläche, Nr. 5 ohne bekannten Vorjahresverbrauch; Durchsicht von #243, R-W2).
  missing: InfoItem[]
  // Sein Anteil an den jährlichen Treibhausgasemissionen der Fernwärme in kg CO₂-Äquivalent.
  ghgKg: number | null
}
// Die Informationen nach § 6a einer Anlage (bei einem Kesseltausch: ihrer Linie) und Heizperiode.
export type HeatingInfoStatement = {
  // `full`: § 6a Abs. 3; `minimal`: Abs. 5, nur Nr. 2 und 3.
  scope: 'full' | 'minimal'
  // Nr. 1 a: die Energieträger mit ihrem Anteil in Prozent (`null`: nicht bekannt).
  carriers: { energy: HeatingEnergy; percent: number | null }[]
  // Bei Fernwärme: Faktor laut Versorger (g CO₂-Äquivalent je kWh), Primärenergiefaktor und die jährliche
  // Menge in kg CO₂-Äquivalent (Faktor mal gelieferte kWh der Heizperiode).
  district: { ghg: number | null; pef: number | null; annualKg: number | null } | null
  taxesText: string | null
  // Nr. 1 c: die Entgelte aus den Positionen mit dem Teil „Erfassung“, für das ganze Gebäude; `null`: keine
  // Position trägt ihn (Durchsicht von #243, R-W6).
  meteringCents: number | null
  // Der beigelegte Vergleich des Ablesedienstes mit Quelle (R-W1); `null`: nicht bestätigt.
  comparisonSource: string | null
  // Er deckt auch Nr. 5 (Werte des Ablesedienstes, Runde 2).
  comparisonCoversPrev?: true
  // Nr. 4: der eingetragene Vergleichswert mit Quelle (`null`: fehlt) und ob Mietfuchs ihn mit dem Verbrauch
  // vergleichen kann (Wärme in kWh; nicht bei Heizkostenverteilern oder ausgenommener Wärme).
  reference: { kwhPerM2: number; source: string } | null
  referenceComparable: boolean
  contacts: InfoContact[]
  contactsChecked: string
  // Nr. 3: `none` kein Verbrauchervertrag, `text` die Information, `unknown` unbeantwortet.
  dispute: { kind: 'none' } | { kind: 'text'; text: string } | { kind: 'unknown' }
  climate: { factor: number | null; factorPrev: number | null; source: string | null }
  units: { heating: string; water: string }
  users: InfoComparison[]
  // Sicher fehlend, und vielleicht fehlend (Fernwärme vor 2022, Verbrauchervertrag unbeantwortet, erstes Jahr
  // eines Mieters).
  missing: InfoItem[]
  uncertain: InfoItem[]
  // Was für jeden Mieter fehlt (die Angaben zur Anlage); was nur einzelnen fehlt, steht bei `users[].missing`
  // (Durchsicht von #243, R-W2). Fehlt in Abrechnungen, die vorher abgeschlossen wurden.
  missingCommon?: InfoItem[]
  // Ob Mietfuchs die Vergleiche Nr. 4 und 5 gerechnet hat (nur aus der eigenen Abrechnung), ob die Anlage
  // einen weiteren Erzeuger hat und ob die Wärme nach § 11 ausgenommen ist (die Angaben betreffen dann das
  // Warmwasser).
  comparisons: boolean
  mixedGeneration: boolean
  heatExempt: boolean
  // Die Mietverhältnisse, die über diese Anlage abgerechnet werden; nur sie bekommen den Block gedruckt. Fehlt in
  // einer Abrechnung, die vor diesem Feld abgeschlossen wurde.
  tenancyIds?: string[]
}

// ---------- Betriebsstrom der Heizung (Heizung PR 15, #212) ----------

// An einer Position „Heizung und Warmwasser“ heißt `included`: Dieser Betriebsstrom (Brenner,
// Umwälzpumpe, Regelung) steckt auch in der Stromrechnung des Allgemeinstroms, weil er über den Zähler
// des Hauses läuft, gemessen mit Zwischenzähler oder geschätzt. An einer Position
// „Beleuchtung/Allgemeinstrom“ heißt `deduction`: der Abzug dieses Stroms. Ohne Angabe ist eine
// Position weder das eine noch das andere.
export type OperatingPower = 'included' | 'deduction'

// Ein Gerät der Heizung für die Schätzung nach Leistung und Heiztagen (BGH, Urteil vom 03.06.2016,
// V ZR 166/15, Rn. 14: „Stromverbrauchswert der angeschlossenen Geräte und … Heiztage“). `days`: eigene
// Betriebstage des Geräts (P-K8, etwa die Warmwasserpumpe das ganze Jahr); fehlt die Angabe, gelten die
// Heiztage.
export type OperatingPowerDevice = { label: string; watts: number; hoursPerDay: number; days?: number | null }

// #891: Die Schätzung des Betriebsstroms einer Anlage für eine Heizperiode, wie die Karte „Betriebsstrom“ sie zuletzt
// gebucht hat: der Weg, die Eingaben und die Geräte (nur beim Weg `estimate`, sonst leer). `deductionId` ist der Abzug,
// den diese Schätzung gebucht hat und den ein erneutes Buchen ändert; `null`, wenn er gelöscht ist oder nicht mehr zu
// Anlage und Heizperiode passt. Die Eingaben ändern keine Zahl, sie sind die Vorlage fürs Wiederöffnen.
export type OperatingPowerMethod = 'estimate' | 'measured' | 'own'
export type OperatingPowerEstimate = {
  method: OperatingPowerMethod
  generalItemId: string | null
  billKwh: number | null
  heatingDays: number | null
  measuredKwh: number | null
  ownCents: number | null
  basis: string | null
  devices: OperatingPowerDevice[]
  deductionId: string | null
}
// #891: was die Karte „Betriebsstrom“ einer Heizperiode zum Vorbelegen bekommt: die Schätzung dieser Heizperiode und die
// Geräte, mit denen sie vorbelegt ist (die dieser Heizperiode, sonst die der zuletzt nach Geräten geschätzten).
// Durchsicht S2: `locked` nennt, warum die gebuchte Schätzung nicht zu ändern ist (eine Position steht in einer
// abgeschlossenen Abrechnung); fehlt, wenn sie es ist.
export type OperatingPowerEstimateView = { estimate: OperatingPowerEstimate | null; devices: OperatingPowerDevice[]; locked?: string }

// Was ein Abzug in einer abgeschlossenen Abrechnung den Mietern gebracht hat (P-W3, R2-W2), gelesen am
// eingefrorenen Stand (`itemTotals`):
// - `credited`: Er steht dort mit seinem heutigen Betrag, ist also gutgeschrieben.
// - `changed`: Er steht dort, aber mit einem anderen Betrag (`frozenCents`), weil er nach dem Abschluss
//   geändert wurde; gutgeschrieben ist der eingefrorene Betrag.
// - `missing`: Er steht nicht darin, wurde also nach dem Abschluss angelegt; gutgeschrieben ist nichts.
// - `unknown`: Der eingefrorene Stand führt keine Beträge je Position (ältere oder unlesbare
//   Abrechnung); ob er gutgeschrieben ist, lässt sich nicht lesen.
export type OperatingPowerCredit =
  | { label: string; state: 'credited' | 'missing' | 'unknown' }
  | { label: string; state: 'changed'; frozenCents: number }

// Ein Abzug beim Allgemeinstrom, wie der Schnappschuss ihn führt: aus allen Zeiträumen des Objekts,
// denn er gehört zu der Betriebsstrom-Position, auf die er zeigt, und nicht zum Zeitraum. `itemId` ist
// null bei einer Anlage mit Messdienst, dessen Beträge den Betriebsstrom enthalten. `closed`: `null`,
// wenn sein Zeitraum offen ist; sonst die abgeschlossene Abrechnung und was er dort gebracht hat.
export type OperatingPowerDeduction = {
  id: string
  itemId: string | null
  period: PeriodKey
  description: string
  amountCents: number
  closed: OperatingPowerCredit | null
  // Das Steuerjahr des Abzugs (Durchsicht von #252, N1), zum Vergleich mit seinem Betriebsstrom. Fehlt es
  // (ein von Hand gebauter Schnappschuss), wird nicht verglichen.
  taxYear?: number
}

// ---------- Monatliche Verbrauchsinformation (Heizung PR 22, § 6a Abs. 1 Nr. 2, Abs. 2 HeizkostenV) ----------

// Je Anlage und Monat ('JJJJ-MM'): der Vergleichswert eines Durchschnittsnutzers in kWh je m² Wohnfläche
// mit seiner Quelle (Abs. 2 Nr. 3; nicht aus dem eigenen Haus, BR-Drs. 643/21, S. 19) und der Tag, an dem
// die Information den Mietern mitgeteilt wurde. Gespeichert an der Anlage, die am Monatsende heizt;
// gelesen über die ganze Linie (Kesseltausch).
export type MonthlyInfoRow = { plantId: string; month: string; referenceKwhPerM2: number | null; referenceSource: string | null; sentOn: string | null }

// Warum eine Information unvollständig ist: keine Ablesung genau an den Monatsgrenzen (auch bei einem
// ausgefallenen Gerät), negativer Verbrauch, Heizkostenverteiler (keine kWh), Warmwasser ohne
// Temperatur für die Umrechnung, kein Vergleichswert.
export type MonthlyInfoGap = 'noReading' | 'negative' | 'hca' | 'dhwTemp' | 'reference'

// Was in einem Monat gemessen bzw. gerechnet ist, je Größe für sich: Wärme in kWh (gemessen), Warmwasser
// in m³ (gemessen) und in kWh (umgerechnet, angelehnt an § 9 Abs. 2 Satz 2 HeizkostenV; Auslegung). Keine
// Summe, weil die umgerechnete Warmwasserwärme die Verluste der Erzeugung enthält und die gemessene Wärme
// nicht. `null`: nicht erhoben bzw. nicht umrechenbar.
export type MonthlyInfoAmounts = { heatKwh: number | null; dhwM3: number | null; dhwKwh: number | null }

// Die Information eines Mieters für einen Monat (`from`/`to`: seine Tage in diesem Monat). `remote`: Alle
// Geräte seiner Wohnung sind am Monatsende fernablesbar (für die Kürzung; bei gemischter Ausstattung ist
// im Einzelfall zu prüfen, BR-Drs. 643/21, S. 18). Vormonat und Vorjahresmonat nur aus demselben
// Mietverhältnis und nur, soweit erhoben (sonst null).
export type MonthlyInfoUser = MonthlyInfoAmounts & {
  tenancyId: string
  tenantName: string
  unitName: string
  areaM2: number
  from: string
  to: string
  remote: boolean
  previousMonth: MonthlyInfoAmounts | null
  previousYear: MonthlyInfoAmounts | null
  referenceKwh: number | null
  gaps: MonthlyInfoGap[]
}

// Ein Monat einer Heizperiode. `due`: der Monat ist abgelaufen (Folgemonat erreicht); `complete`: jede
// Information enthält alles nach Abs. 2; `sent`: als mitgeteilt vermerkt; `mixed`: im Haus ist am Monatsende
// mindestens ein Gerät nicht fernablesbar (gemischte Ausstattung, BR-Drs. 643/21, S. 18).
export type MonthlyInfoMonth = { month: string; due: boolean; row: MonthlyInfoRow | null; users: MonthlyInfoUser[]; complete: boolean; sent: boolean; mixed: boolean }

// Was die Karte der Seite Heizkosten zu einer Heizperiode lädt. `managed`: Mietfuchs erstellt die
// Information (eigene Abrechnung mit eigenen Zählern, mindestens ein Gerät als fernablesbar eingetragen);
// `elsewhere`: der Vermieter hat bestätigt, dass die Mieter sie anders mitgeteilt bekommen (PR 14).
// `periodReference`: der Vergleichswert der Heizperiode für die Angaben nach § 6a Abs. 3 Nr. 4 (PR 14), nur
// als Hinweis für die Karte; er gilt für die ganze Heizperiode und wird nicht auf Monate übertragen.
export type MonthlyInfoView = {
  plantId: string
  period: PeriodKey
  managed: boolean
  elsewhere: boolean
  months: MonthlyInfoMonth[]
  periodReference: { kwhPerM2: number; source: string | null } | null
  // Die mittlere Warmwassertemperatur der Heizperiode für die Umrechnung in kWh; `here`: Sie wird in dieser Karte
  // eingetragen (getrenntes Warmwasser), sonst in der Karte „Warmwasser“.
  dhwTemp: { tempC: number | null; here: boolean }
}

// ---------- E-Rechnung (#189) ----------
//
// Das gemeinsame Modell einer E-Rechnung, gleich ob sie als UBL oder CII kam. Der Server liest es
// (server/src/eInvoice/read.ts), die Oberfläche zeigt es (Rechnungsansicht einer reinen XML-Datei).
// Entwurf: docs/superpowers/specs/2026-11-09-e-rechnung-design.md

export type EInvoiceSyntax = 'ubl-invoice' | 'ubl-credit-note' | 'cii'

// Umsatzsteuerkategorie (BT-118/151/95/102: S, Z, E, AE, K, G, O, L, M) und Satz in
// Hundertstel-Prozent (19 % → 1900), damit kein Gleitkomma im Schlüssel steht. Fehlt der Satz
// (Kategorie E, O, AE …), gilt 0.
export type VatKey = { category: string; rateBasisPoints: number }

// Eine Position (BG-25). `netCents` ist BT-131, wie im XML: bei einer Gutschrift positiv. Menge (BT-129) und
// Einzelpreis (BT-146) nur zum Anzeigen, als Text, wie sie dastehen (ein Preis darf mehr als zwei Nachkommastellen haben).
export type EInvoiceLine = {
  id: string; name: string; description: string | null; netCents: number; unitCode: string | null; vat: VatKey
  quantity: string | null; unitPrice: string | null
  // Leistungszeitraum der Position (BT-134, BT-135), nur wenn die Rechnung ihn nennt; beide oder einer
  periodStart?: string; periodEnd?: string
}

// Ein Abschlag (BG-20, `charge: false`) oder Zuschlag (BG-21) auf Dokumentebene, netto.
export type EInvoiceDocCharge = { charge: boolean; cents: number; reason: string | null; vat: VatKey }

// Eine Zeile der Umsatzsteuer-Aufschlüsselung (BG-23): BT-116 und BT-117, dazu der Befreiungsgrund als Text (BT-120),
// den die eigene E-Rechnung für den steuerfreien Teil schreibt (#316).
export type EInvoiceVatGroup = { vat: VatKey; basisCents: number; taxCents: number; exemptionReason: string | null }

export type EInvoiceTotals = {
  lineNet: number | null        // BT-106
  allowances: number | null     // BT-107
  charges: number | null        // BT-108
  taxExclusive: number | null   // BT-109
  tax: number | null            // BT-110, in der Rechnungswährung
  taxInclusive: number | null   // BT-112
  prepaid: number | null        // BT-113
  rounding: number | null       // BT-114
  payable: number | null        // BT-115
}

// Anschrift eines Beteiligten (BG-5, BG-8), nur zum Anzeigen: Straßenzeilen (BT-35, 36, 162), PLZ, Ort, Land.
export type EInvoiceAddress = { lines: string[]; postcode: string | null; city: string | null; country: string | null }

// Eine E-Rechnung, gleich in welcher Schreibweise. Beträge in Cent, so wie sie dastehen (eine
// Gutschrift trägt positive Beträge; das Vorzeichen setzt toRaw.ts). Daten als 'JJJJ-MM-TT'.
export type EInvoice = {
  syntax: EInvoiceSyntax
  typeCode: string | null          // BT-3
  number: string | null            // BT-1
  issueDate: string | null         // BT-2
  currency: string | null          // BT-5
  seller: string | null            // BT-27
  sellerAddress: EInvoiceAddress | null
  sellerVatId: string | null       // BT-31
  sellerTaxNumber: string | null   // BT-32, Steuernummer (#316)
  buyer: string | null             // BT-44
  buyerAddress: EInvoiceAddress | null
  periodStart: string | null       // BT-73
  periodEnd: string | null         // BT-74
  deliveryDate: string | null      // BT-72
  dueDate: string | null           // BT-9
  paymentTerms: string | null      // BT-20
  iban: string | null              // BT-84, nicht bei Lastschrift
  precedingInvoice: { number: string; date: string | null } | null   // BG-3
  notes: string[]                  // BT-22, Bemerkungen im Kopf, wie sie dastehen (#316)
  specificationId: string | null   // BT-24, Spezifikationskennung (#316)
  lines: EInvoiceLine[]
  charges: EInvoiceDocCharge[]
  vatGroups: EInvoiceVatGroup[]
  totals: EInvoiceTotals
  // Angaben, die dastehen, aber nicht lesbar sind (Betrag mit drei Nachkommastellen, Datum in
  // fremdem Format). Eine solche Rechnung wird nicht übernommen (check.ts).
  unreadable: string[]
}

// Antwort von GET /api/e-invoice/:file: die gelesene Rechnung, die Hinweise der Prüfung (check.ts) und, wenn sie nicht
// übernommen wird, warum.
export type EInvoiceView = { invoice: EInvoice; notes: string[]; refusal: string | null }

// ---------- Kontoauszug (#188) ----------
// Was zwischen Server und Seite „Kontoauszug“ über die Leitung geht. Die gespeicherten Zeilen kennt nur der Server
// (server/src/bank/model.ts).

export type BankSetAside = 'transfer' | 'notRental' | 'other'

// `designatedMonth` (#693): der Monat laut Verwendungszweck ('JJJJ-MM'), nur an einer Mietzahlung. Im Vorschlag der im
// Zweck erkannte Monat (dann immer gelb), in der Entscheidung der vom Vermieter bestätigte oder selbst eingetragene.
// `designatedSettlement` (#763): die Abrechnung, für die eine Zahlung der Art „Abrechnung“ bestimmt ist (`Payment.designatedSettlement`).
export type BankLinkTarget =
  // `designatedClaim` (#1035, #900): nur mit `kind: 'tenantClaim'`, die Forderung wie an der Zahlung (shared/claims.ts).
  | { type: 'newPayment'; kind: PaymentKind; designatedMonth?: string; designatedSettlement?: string; designatedClaim?: string }
  | { type: 'existingPayment'; paymentId: string }
  | { type: 'deposit'; kind: 'received' | 'refunded' | 'handedOver' }
  | { type: 'existingDeposit'; depositEntryId: string }

// `parts` (#308): Der Vorschlag teilt den Umsatz auf, etwa Miete und Nachzahlung in einer Überweisung; die Teile ergeben
// den offenen Betrag. `target` ist dann die Art des Teils, um den es geht. Ein Teil gehört zu `tenancyId`, außer er nennt
// ein eigenes (#769: die Monatsmieten mehrerer Mietverhältnisse mit derselben IBAN in einer Überweisung; `tenancyId` ist
// dann das des ersten Teils).
export type BankSuggestion = {
  tenancyId: string
  target: BankLinkTarget
  light: 'green' | 'yellow'
  reason: string
  parts?: { amountCents: number; target: BankLinkTarget; tenancyId?: string }[]
  // #769 (Nachprüfung 3): gelb, weil der Betrag auch zu anderen Mietverhältnissen mit dieser IBAN gehören kann. `reason` ist
  // der Grund ohne diesen Zweifel, `tenancyIds` die anderen in der Reihenfolge der Mietverhältnisse; die Seite nennt das
  // erste mit seiner Beschriftung. `reason` oben bleibt der vollständige Satz ohne Namen.
  doubt?: { reason: string; tenancyIds: string[] }
}

// Warum ein offener Umsatz keinen Vorschlag trägt (#769): der Umsatz nennt keine IBAN, die IBAN steht bei keinem
// Mietverhältnis und keinem gemerkten Zahler, oder sie steht bei mehreren und der Betrag entscheidet nicht.
// `returned` (#1512): Der Ausgang ist laut Bank oder Zweck eine Rückgabe, das Mietverhältnis aber offen
export type BankNoSuggestion = { reason: 'noIban'; returned?: true } | { reason: 'unknownIban'; returned?: true } | { reason: 'ambiguous'; tenancyIds: string[]; returned?: true }
  // #1119: Der Betrag wäre eine Miete, die ein anderes Programm führt.
  | { reason: 'rentElsewhere'; tenancyIds: string[] }
  // #1374: Der Umsatz könnte zu einem Mietverhältnis gehören, dessen Objekt sich nicht rechnen lässt (unlesbarer Einzug).
  | { reason: 'unreadableStart'; tenancyIds: string[] }
  // #1512: Eine frühere Zahlung ging zurück (oder die eigene Überweisung kam zurück), aber keine erfasste Miete passt eindeutig.
  // `rest`: Die Miete ist schon zurückgenommen, offen ist nur noch ein kleiner Rest, meist das Entgelt der Bank.
  // `recordedRentOn`: Tag einer erfassten Miete über denselben Betrag; mit ihr wird die eigene Überweisung nicht verknüpft.
  | { reason: 'returned'; tenancyIds: string[]; rest?: true; recordedRentOn?: string }

export type BankLinkView = { id: string; paymentId: string | null; depositEntryId: string | null; created: boolean; cents: number; tenancyId: string | null }

export type BankTransactionView = {
  id: string
  bookingDate: string
  valueDate: string | null
  amountCents: number
  counterpartyName: string | null
  counterpartyIban: string | null
  ultimatePartyName: string | null
  purpose: string
  reversal: boolean
  setAside: BankSetAside | null
  openCents: number
  links: BankLinkView[]
  suggestion: BankSuggestion | null
  // Nur ohne Vorschlag und mit offenem Rest.
  noSuggestion?: BankNoSuggestion
}

// `unbalanced` (#1384): Die Auszüge schließen aneinander an (`chain`), in einem ergeben Anfangssaldo plus eingelesene Umsätze aber
// nicht den Endsaldo; `differenceCents`: Eingelesenes minus Erwartetes. Das Vorzeichen sagt nicht, ob etwas fehlt oder doppelt
// dasteht (ein fehlender Ausgang macht es positiv). `candidate`: derselbe eingelesene Umsatz über genau diesen Betrag, `count`-mal (mindestens zweimal);
// mit `fileName` (#1404) kam er mindestens einmal aus dieser CSV-Datei oder diesem Tagesbericht.
// `lost` (#1403): Tage, die nur ein inzwischen zurückgenommener Import gebracht hatte; die Datei `fileName` enthält sie.
export type BankCoverage = { from: string; to: string } | { gapAfter: string; gapBefore: string; overlapping?: true }
  | { unbalanced: { fromDate: string; toDate: string; fileName: string; differenceCents: number; candidate?: { bookingDate: string; count: number; fileName?: string } }; chain: { from: string; to: string } }
  | { lost: { days: string[]; fileName: string } }

// Tage, die beim Einlesen einer CSV-Datei der Bank ausblieben und noch in keiner Datei kamen (#1018); `from`: ab wann die nächste
// Datei beginnen muss; `late` (nur unter „Konten“): Ein anderer Import beginnt schon danach
export type BankOpenDays = { days: string[]; from: string; late?: true }

// Tage mit Buchungen in fremder Währung, die nicht übernommen sind (#1387). `rest`: was laut den Salden eines Auszugs darauf
// entfällt (Ausgang negativ), mit `shared` für alle seine fremden Buchungen zusammen. `done`: vom Vermieter erledigt
export type BankForeignDay = { day: string; count: number; rest?: { fromDate: string; toDate: string; cents: number; shared?: true }; done?: true }

export type BankImportInfo = { id: string; fileName: string; format: string; fromDate: string; toDate: string; importedAt: string }

// Umsätze eines Imports, die durch einen früheren Fehler doppelt dastehen (#1324, bank/duplicates.ts). `certain`: Die Salden
// zeigen es, sonst ist es eine Frage. `booked`: so viele Umsätze des Imports sind zugeordnet, vor dem Zurücknehmen zu lösen.
export type BankDuplicates = {
  importId: string
  fileName: string
  fromDate: string
  toDate: string
  certain: boolean
  booked: number
  // `ids`: alle gespeicherten Fassungen; ihr Vorschlag ist nie grün, damit „Alle grünen übernehmen“ keine bucht
  transactions: { id: string; ids: string[]; bookingDate: string; amountCents: number; counterpartyName: string | null; purpose: string; times: number }[]
}

// Umsätze einer Datei, bei denen offen ist, ob sie schon dastehen (#1324); eingelesen sind sie nicht. `amountCents` fehlt, wenn der
// Umsatz auf einem Mischkonto nicht zur Vermietung gehört: Privates steht nirgends einzeln.
export type BankOpenLineInfo = { id: string; bookingDate: string; amountCents: number | null; count: number; fileName: string }

// Ein Auszug, den das Einlesen abgelehnt hat und dessen Zeitraum noch kein Auszug mit Salden deckt (#1409)
export type BankRefusedInfo = { id: string; fileName: string; innerName: string | null; fromDate: string; toDate: string }

export type BankAccountInfo = {
  id: string
  iban: string | null
  otherId: string | null
  label: string
  kind: 'mixed' | 'rental'
  rentalConfirmedAt: string | null
  coverage: BankCoverage | null
  openDays?: BankOpenDays
  foreignDays?: BankForeignDay[]
  duplicates?: BankDuplicates[]
  openLines?: BankOpenLineInfo[]
  refused?: BankRefusedInfo[]
  imports: BankImportInfo[]
}

export type BankImportQuestion =
  | { type: 'account'; iban: string | null; otherId: string | null }
  | { type: 'entry'; key: string; bookingDate: string; amountCents: number; counterpartyName: string | null; counterpartyIban: string | null; purpose: string; suggestion?: { tenancyId: string; reason: string } }
  // #1324: Zwei Auszüge zeigen vielleicht denselben Umsatz. `other`: der andere; ohne ihn steht die Zeile nur in einem von zwei
  // Auszügen, die denselben Tag zeigen. Sie hält das Einlesen der übrigen nicht auf. `count`: so viele
  // gleiche Zeilen meint die Frage. `counted`: so oft ist die Zahlung schon übernommen oder kommt sicher dazu (#1449); fehlt sie, ist das
  // nicht bekannt. `also`: weitere Stellen, an denen sie steht. `privateSum`: Die Zahlung eines Mieters oder
  // eines unbekannten Zahlers passt in die Tagessumme des Privaten; mehr weiß Mietfuchs nicht (#1459). `others`: Umsätze der anderen
  // Datei, mit denen der Betrag als Sammelbuchung aufginge (#1570): ihre Summe oder ihre einzelnen Posten.
  | ({ type: 'line'; key: string; bookingDate: string; amountCents: number; count: number; counted?: number; other: BankImportLine | null; also?: BankImportLine[]; privateSum?: true; others?: (BankImportLine & { amountCents: number })[] } & BankImportLine)
// `parts`: Posten einer Sammelbuchung, sonst 0; `place`: wo die Zeile steht; `batchCents`: Die Zeile ist selbst ein Posten der
// Sammelbuchung über diesen Betrag (#1570)
export type BankImportLine = { counterpartyName: string | null; counterpartyIban: string | null; purpose: string; parts: number; place: string; batchCents?: number }

// Ein gemerkter Zahler eines Mietverhältnisses (Rückfrage beim Einlesen, „Dieses Konto als Zahler merken“).
export type BankPayerView = { id: string; tenancyId: string; iban: string; name: string | null }

export type BankImportDecision =
  | { type: 'account'; iban: string; accept: boolean; rental?: boolean }
  | { type: 'entry'; key: string; as: 'rent' | 'deposit' | 'private'; tenancyId?: string; rememberPayer?: boolean }
  // `separate`: Die Zeilen kommen dazu. Von mehreren gleichen nur `extra`, ohne die Angabe alle
  | { type: 'line'; key: string; separate: boolean; extra?: number }

// `error`: verhindert das Einlesen des Auszugs; `warning`: gut zu wissen
export type BankImportFinding = { where: string; message: string; level: 'error' | 'warning' }
export type BankImportPreview = {
  questions: BankImportQuestion[]
  findings: BankImportFinding[]
  summary: { stored: number; knownDays: number; pending: number; open?: number; settled?: number; alreadyImportedOn?: string; openDays?: BankOpenDays; foreign?: number; refused?: number; balances?: true }
  sentence: string
  ready: boolean
  token: string
  // #1018: nur bei einer CSV-Datei der Bank
  table?: BankTablePreview
}

export type BankLinkPart = { tenancyId: string; amountCents: number; target: BankLinkTarget }
export type BankLinkDecision = { transactionId: string; parts: BankLinkPart[] } | { transactionId: string; setAside: BankSetAside }
export type BankLinkPreview = { problems: { transactionId: string; message: string }[]; sentence: string; token: string }

// ---------- Einlesen aus einer Tabelle (#695) ----------
// Zählerstände aus einer CSV-Datei: Die Vorschau nennt je Zeile, was geschähe. `new` wird eingelesen; `question`
// trägt die Rückfrage der Ablesung (#663) und wird nur mit Bestätigung eingelesen (`confirmed`); `choose` wartet auf
// die Wahl des Zählers (`choiceKey`); `ambiguous` trägt einen Stand, der sich auf zwei Arten lesen lässt („123.456“),
// und wartet auf die Schreibweise der Datei (`numberQuestion`); `skipped` ist vom Vermieter ausgenommen; `duplicate` steht schon im Bestand
// oder weiter oben in der Datei; `rejected` nennt Zeile und Grund in einem Satz.
export type ReadingImportStatus = 'new' | 'question' | 'choose' | 'ambiguous' | 'skipped' | 'duplicate' | 'rejected'
export type ReadingImportRow = {
  line: number
  // Wie die Zeile den Zähler nennt (Nummer, Name, Wohnung, was davon dasteht), Datum und Stand wie in der Datei.
  meterText: string
  dateText: string
  valueText: string
  // Nur an einer Zeile mit Stand NT (#1023): wie in der Datei. `value` ist dann die Summe, `valueText` der Stand HT.
  lowText?: string
  status: ReadingImportStatus
  meterId?: string
  date?: string
  value?: number
  lowValue?: number
  message?: string
  choiceKey?: string
  confirmed?: boolean
  // Die Zeile einer Ableseliste, die per KI gelesen wurde (#896): aus dem Text der Datei (Spalte „Text aus der Datei“)
  // oder, mit `sourceRead`, wie die KI sie auf einem Bild gelesen hat (Spalte „Von der KI gelesene Zeile“); nur dann.
  sourceText?: string
  sourceRead?: true
}
// Ein Zähler der Tabelle, den der Bestand nicht eindeutig kennt: `candidates` sind die Zähler zur Wahl (mehrere
// passende, sonst alle des Objekts), `lines` die Zeilen, die daran hängen.
export type ReadingImportChoice = { key: string; text: string; reason: string; candidates: string[]; lines: number[] }
export type ReadingImportSummary = { total: number; write: number; unconfirmed: number; open: number; ambiguous: number; skipped: number; duplicates: number; rejected: number }
// Stände, die sich deutsch (Komma für Nachkommastellen) oder technisch (Punkt) lesen lassen, ohne dass die übrigen
// Werte der Spalte es entscheiden: ein Beispiel mit beiden Lesarten und die betroffenen Zeilen. `conflict`: Die Spalte
// trägt eindeutige Werte beider Schreibweisen.
export type ReadingImportNumberQuestion = { example: string; german: number; technical: number; lines: number[]; conflict: boolean }
export type ReadingImportPreview = {
  rows: ReadingImportRow[]
  choices: ReadingImportChoice[]
  // `unit`: die Einheit des Zählers, für den gelesenen Stand in der Vorschau.
  meters: { id: string; label: string; unit: string }[]
  numberQuestion?: ReadingImportNumberQuestion
  // Zwei Tarife (#1023): wie die Spalten gelesen sind, als Sätze über der Tabelle
  tariffHints?: string[]
  summary: ReadingImportSummary
  ready: boolean
  token: string
}
// Die Antworten: je Zähler der Tabelle (`ReadingImportChoice.key`) die Kennung des gewählten Zählers oder leer für
// „nicht einlesen“, die Zeilen, deren Rückfrage bestätigt ist, und die Schreibweise mehrdeutiger Stände.
export type ReadingImportDecisions = { meters: Record<string, string>; confirmed: number[]; numbers?: 'german' | 'technical' }
// Eine Ableseliste als PDF oder Bild, per KI gelesen (#896): `csv` ist die Tabelle mit den Spalten der Vorlage und dem
// Text aus der Datei, die danach denselben Weg geht wie eine eigene CSV-Datei (`/api/import/readings/plan`). `dropped`
// nennt verworfene Zeilen mit Seite, gelesenem Text und Grund (Stand keine Zahl, nicht in der Zeile).
export type ReadingListDropped = { page: number; text: string; reason: string }
// `shortened`: Seiten, deren Text gekürzt gelesen wurde; dort können Zeilen fehlen.
export type ReadingListResult = { csv: string; rows: number; pages: number; dropped: ReadingListDropped[]; shortened: number[] }

// Mietverhältnisse aus einer CSV-Datei (#695, zweite Stufe). Zeilen mit derselben Wohnung, demselben Mieter und demselben
// Einzug sind ein Mietverhältnis; jede Zeile nennt, was ab „Gilt ab“ gilt (ohne Angabe ab Einzug). Die Vorschau nennt je
// Mietverhältnis, was angelegt würde: `new` wird angelegt; `question` überschneidet sich mit einem anderen derselben
// Wohnung und wird nur mit Bestätigung angelegt (`confirmed`, Schlüssel ist die erste Zeile); `choose` wartet auf die
// Wahl der Wohnung (`choiceKey`); `skipped` ist vom Vermieter ausgenommen; `duplicate` gibt es schon genau so;
// `rejected` nennt Zeile und Grund in ganzen Sätzen.
export type TenancyImportStatus = 'new' | 'question' | 'choose' | 'skipped' | 'duplicate' | 'rejected'
export type TenancyImportEntry = {
  // Die Zeilen der Datei, die zu diesem Mietverhältnis gehören; die erste ist seine Kennung in den Antworten.
  lines: number[]
  // Wie die Datei Wohnung, Mieter und Einzug nennt.
  unitText: string
  tenantName: string
  startText: string
  status: TenancyImportStatus
  message?: string
  // Ein Hinweis, der nichts sperrt (Integrationsdurchsicht 0.21 K4): Die Anlage der Wohnung rechnet die Heizkosten mit
  // eigener Heizvorauszahlung ab, die Vorauszahlung der Tabelle wird aber als NK-Vorauszahlung angelegt.
  note?: string
  choiceKey?: string
  confirmed?: boolean
  // Was gelesen wurde (fehlt, wo die Zeilen es nicht hergeben).
  unitId?: string
  start?: string
  end?: string | null
  personHistory?: PersonEntry[]
  baseRents?: PrepaymentEntry[]
  prepayments?: PrepaymentEntry[]
}
export type TenancyImportSummary = { total: number; write: number; unconfirmed: number; open: number; skipped: number; duplicates: number; rejected: number }
// Eine Wohnung der Tabelle, die der Bestand nicht eindeutig kennt: `candidates` sind die Wohnungen des Objekts zur Wahl,
// `lines` die Zeilen, die daran hängen.
export type TableImportChoice = { key: string; text: string; reason: string; candidates: string[]; lines: number[] }
export type TenancyImportPreview = {
  entries: TenancyImportEntry[]
  choices: TableImportChoice[]
  units: { id: string; label: string }[]
  // Zahl der Zeilen der Datei ohne Kopfzeile.
  rows: number
  summary: TenancyImportSummary
  ready: boolean
  token: string
}
// Die Antworten: je Wohnung der Tabelle die Kennung der gewählten Wohnung oder leer für „nicht einlesen“, und die
// Mietverhältnisse (erste Zeile), deren Rückfrage bestätigt ist.
export type TenancyImportDecisions = { units: Record<string, string>; confirmed: number[] }
