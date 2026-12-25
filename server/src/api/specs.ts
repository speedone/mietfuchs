// Die Aktionen der Schnittstelle (#1244), nur beschrieben; was sie tun, steht in handlers.ts. Geldbeträge sind Cent als ganze
// Zahlen, Tage 'JJJJ-MM-TT', Monate 'JJJJ-MM'.
//
// **Gleiches heißt in jeder Aktion gleich**, auch in den Themendateien:
// - Wer wem schuldet, steht im Namen: `tenantOwes…Cents` ist positiv, wenn der Mieter schuldet, und negativ bei einem Guthaben des
//   Mieters. `arrears…`, `due…`, `open…` (schuldet der Mieter) und `credit…` (Guthaben des Mieters) sind nie negativ.
// - Ein Betrag heißt nie nur `cents`. `totalCostsCents` sind Kosten, `shareCents` und `totalShareCents` ein Anteil daran.
// - `running`: Der Zeitraum ist noch nicht zu Ende. `draft`: Eine Abrechnung hat noch kein Ergebnis, `draftReasons` sagt warum.
// - `asOf` ist der Stichtag einer Antwort, `period` ein Zeitraum mit `from` und `to`, `…PeriodKey` nur dessen Beginn.
// - `null` heißt nicht bekannt oder nicht erfasst, nie 0. Beträge sind brutto, wo ein Feld nichts anderes sagt.
import * as z from 'zod'
import type {
  CalcStep, CostKey, CostModel, HeatingModel, LandlordPart, LandlordReason, NoticeLevel, PrepaymentEntry, Property, PropertyKind, SettlementPeriod, SettlementRow, Statement, Tenancy, Unit, UnitKind, UnitUsage,
} from '../../../shared/types.ts'
import { describeAction, inputOf, only, text, type Assert, type Flat, type Same } from './define.ts'

export const cents = (what: string) => z.int().describe(`${what} in Cent`)
export const day = z.iso.date()
export const id = (what: string) => z.string().describe(`Kennung ${what}`)
export const ID = /^[^\s/]{1,200}$/

// ---------- Eingabe ----------
export const propertyId = text(ID, 'Die Kennung des Objekts ist ungültig.').describe('Kennung des Objekts aus list_properties')
export const period = text(/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/, 'Der Zeitraum ist ungültig: Erwartet wird der Monat des Beginns als JJJJ-MM, etwa 2025-01.')
  .describe('Beginn des Abrechnungszeitraums als JJJJ-MM; rechnet das Objekt nach dem Kalenderjahr ab, auch JJJJ')

export const calendarYear = text(/^(?:19[5-9]\d|2\d{3})$/, 'Das Jahr ist ungültig: Erwartet wird ein Kalenderjahr als JJJJ, etwa 2025.')
export const SpanSchema = z.object({ from: day.describe('erster Tag'), to: day.describe('letzter Tag') }).meta({ id: 'DaySpan' })
export const asOf = day.describe('Stichtag: der Tag der Abfrage')

// ---------- Objekte ----------
export const PropertyKindSchema = z.enum(['mfh', 'etw', 'efh', 'zfh', 'sonstiges'])
  .describe('mfh Mehrfamilienhaus, etw vermietete Eigentumswohnung, efh Einfamilienhaus, zfh Zweifamilienhaus, sonstiges anderes, etwa ein Garagenhof')
export const PeriodSchema = z.object({
  key: z.string().describe('Beginn als JJJJ-MM, zugleich die Angabe period der Abrechnung'),
  from: day.describe('erster Tag'), to: day.describe('letzter Tag'), short: z.boolean().describe('kürzer als ein Jahr'), label: z.string(),
}).meta({ id: 'Period' })
export const PropertySchema = z.object({
  id: id('des Objekts'),
  name: z.string().describe('Bezeichnung'),
  kind: PropertyKindSchema,
  archivedOn: day.nullable().describe('aus der Verwaltung genommen am'),
  currentPeriod: PeriodSchema.describe('der laufende Abrechnungszeitraum'),
  previousPeriod: PeriodSchema.describe('der zuletzt beendete Abrechnungszeitraum'),
  address: z.string().optional().describe('Anschrift'),
  landlordName: z.string().optional().describe('Name des Vermieters'),
  iban: only('bank', z.string(), 'IBAN des Vermieters für dieses Objekt'),
}).meta({ id: 'Property' })

export const listProperties = describeAction({
  name: 'list_properties',
  title: 'Objekte auflisten',
  description: 'Listet die Objekte (Häuser, Eigentumswohnungen), die dieser Zugang sehen darf. Die Kennung eines Objekts brauchen die übrigen Aktionen.',
  path: '/properties',
  permission: 'read',
  input: inputOf({}),
  output: z.object({ properties: z.array(PropertySchema) }),
})

// ---------- Wohnungen ----------
export const UnitKindSchema = z.enum(['wohnung', 'gewerbe', 'stellplatz', 'lager'])
export const UnitUsageSchema = z.enum(['vermietet', 'eigen', 'ausgenommen'])
export const UnitSchema = z.object({
  id: id('der Einheit'),
  propertyId: id('des Objekts'),
  parentUnitId: z.string().nullable().describe('bei einem Zimmer die Kennung der Wohnung'),
  name: z.string().describe('Bezeichnung'),
  kind: UnitKindSchema.nullable().describe('Art heute: wohnung Wohnung, gewerbe Gewerbe, stellplatz Stellplatz oder Garage, lager Lager oder Keller; null ohne Angabe'),
  usage: UnitUsageSchema.describe('Nutzung heute: vermietet zum Vermieten bestimmt, auch wenn sie leer steht, eigen (selbst genutzt), ausgenommen (nicht in der Abrechnung)'),
  areaM2: z.number().describe('Wohn- oder Nutzfläche in m²'),
  rooms: z.number().nullable().describe('Zimmerzahl'),
  floor: z.string().optional().describe('Etage'),
  address: z.string().optional().describe('eigene Anschrift, falls sie von der des Objekts abweicht'),
}).meta({ id: 'Unit' })

export const listUnits = describeAction({
  name: 'list_units',
  title: 'Wohnungen auflisten',
  description: 'Listet die Wohnungen und übrigen Einheiten eines Objekts mit Fläche, Art und Nutzung am heutigen Tag.',
  path: '/properties/{propertyId}/units',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ units: z.array(UnitSchema) }),
})

// ---------- Mietverhältnisse ----------
export const CostModelSchema = z.enum(['settlement', 'flatRate', 'inclusive'])
  .describe('settlement Vorauszahlung mit Abrechnung, flatRate Pauschale, inclusive in der Miete enthalten')
export const HeatingModelSchema = z.enum(['settlement', 'flatRate', 'inclusive', 'selfSupply'])
  .describe('settlement Vorauszahlung mit Abrechnung, flatRate Pauschale, inclusive in der Miete enthalten, selfSupply der Mieter heizt auf eigene Rechnung')
// Umsatzsteuer: dieselbe Angabe wie `prepaymentBasis` im Export der Abrechnung (docs/daten-backup.md)
export const AmountBasisSchema = z.enum(['net', 'gross']).nullable()
export const MonthlySchema = z.object({
  from: z.string().describe('ab diesem Monat (JJJJ-MM)'), monthlyCents: cents('Betrag je Monat'),
  basis: AmountBasisSchema.describe('net: zuzüglich Umsatzsteuer; gross: Endbetrag; null: Mietverhältnis ohne Umsatzsteuer'),
}).meta({ id: 'MonthlyAmount' })
export const TenancySchema = z.object({
  id: id('des Mietverhältnisses'),
  unitId: id('der Einheit'),
  tenantName: z.string().describe('Name'),
  start: day.describe('erster Tag'),
  end: day.nullable().describe('letzter Tag; null, solange es läuft'),
  persons: z.number().describe('Personenzahl nach der letzten Änderung'),
  costModel: CostModelSchema.describe('wie die Betriebskosten vereinbart sind: settlement Vorauszahlung mit Abrechnung, flatRate Pauschale, inclusive in der Miete enthalten'),
  heatingModel: HeatingModelSchema.nullable().describe('Heizkosten, falls anders vereinbart als costModel: settlement Vorauszahlung mit Abrechnung, flatRate Pauschale, inclusive in der Miete enthalten, selfSupply der Mieter heizt auf eigene Rechnung; null: wie costModel'),
  baseRents: z.array(MonthlySchema).describe('Kaltmiete je Stufe'),
  prepayments: z.array(MonthlySchema).describe('Vorauszahlung auf die Betriebskosten je Stufe'),
  flatRates: z.array(MonthlySchema).describe('Pauschale für Betriebs- oder Heizkosten je Stufe; leer ohne Pauschale'),
  heatingPrepayments: z.array(MonthlySchema).describe('eigene Vorauszahlung auf die Heizkosten je Stufe; leer, wenn es nur eine Vorauszahlung gibt'),
  parkingRents: z.array(MonthlySchema).describe('Miete für einen Stellplatz als eigener Posten je Stufe, zusätzlich zu baseRents; leer, wenn es keinen gibt oder die Kaltmiete ihn einschließt'),
  parkingUnitId: id('der Einheit').nullable().describe('Einheit, die dieses Mietverhältnis als Stellplatz mitbelegt, mit parkingRents nur in den Monaten mit einer Miete über 0 (mindestens eine Stufe); null, wenn keine zugeordnet ist'),
  parkingLabel: z.string().optional().describe('Bezeichnung des Stellplatzes'),
  tenantNumber: z.string().optional().describe('Mieternummer'),
  email: only('bank', z.string(), 'E-Mail-Adresse'),
  phone: only('bank', z.string(), 'Telefonnummer'),
  correspondenceAddress: only('bank', z.string(), 'abweichende Anschrift für Schreiben'),
  iban: only('bank', z.string(), 'IBAN des Mieters'),
}).meta({ id: 'Tenancy' })

export const listTenancies = describeAction({
  name: 'list_tenancies',
  title: 'Mietverhältnisse auflisten',
  description: 'Listet laufende und beendete Mietverhältnisse eines Objekts mit Dauer, Miete, Stellplatz, Vorauszahlungen und Pauschalen.',
  path: '/properties/{propertyId}/tenancies',
  permission: 'read',
  input: inputOf({ propertyId }),
  output: z.object({ tenancies: z.array(TenancySchema) }),
})

// ---------- Abrechnung ----------
export const CostKeySchema = z.enum(['area', 'persons', 'units', 'direct', 'meter', 'custom', 'external', 'amounts', 'heatingSystem', 'devices'])
  .describe('area nach Fläche, persons nach Personen, units nach Einheiten, direct ganz einer Einheit zugeordnet, meter nach Verbrauch laut Zähler, custom nach vereinbarten Anteilen, '
    + 'external laut Abrechnung der Eigentümergemeinschaft, amounts mit einem eigenen Betrag je Mietverhältnis, heatingSystem nach der Heizkostenverordnung, devices nach Anzahl der Geräte')
// Warum eine offene Abrechnung noch kein Ergebnis hat, das man verwenden darf
export const DraftReasonSchema = z.enum(['running', 'noCosts', 'undistributed', 'errors'])
  .describe('running der Zeitraum ist noch nicht zu Ende oder beginnt erst, noCosts keine Kosten erfasst, insgesamt oder für einen Mieter mit Vorauszahlung, undistributed Kosten lassen sich noch nicht verteilen, errors Angaben widersprechen sich')
export const RowKindSchema = z.enum(['co2Relief', 'fuelCarry', 'gmodgRelief', 'co2Refund'])
  .describe('co2Relief Anteil des Vermieters an den CO₂-Kosten, den Mietern abgezogen, fuelCarry Teil einer Brennstoffrechnung aus einer anderen Heizperiode, '
    + 'gmodgRelief Anteil des Vermieters an Netzentgelten und Biobrennstoff (§ 5a CO2KostAufG), den Mietern abgezogen, co2Refund CO₂-Erstattung an einen Mieter, der selbst heizt (§ 6 Abs. 2 CO2KostAufG)')
export const NoticeLevelSchema = z.enum(['info', 'hint', 'warning', 'error'])
  .describe('error Angaben widersprechen sich, das Ergebnis ist falsch oder unvollständig; warning vermutlich zu ändern; hint zu prüfen; info nur zur Kenntnis')
export const LandlordReasonSchema = z.enum([
  'notAllocable', 'noBasis', 'selfUse', 'vacancy', 'flatRate', 'inclusive', 'outsideUnit', 'amountsRest', 'customRest', 'mainMeterRest', 'co2Share',
  'fuelCarry', 'fuelClosedPeriod', 'fuelEstimateDiff', 'stockRemaining', 'gmodgShare', 'co2Refund', 'notAgreed', 'rounding', 'noWaterConnection', 'noDevices', 'notCommercial',
]).describe('notAllocable Kostenart nicht umlagefähig, noBasis Position ließ sich nicht verteilen (siehe Hinweise), selfUse Anteil selbst genutzter Wohnungen, vacancy Leerstand, '
  + 'flatRate Mieter mit Pauschale für diese Kosten, inclusive Mieter mit Inklusivmiete, outsideUnit Wohnung außerhalb der Abrechnungseinheit, amountsRest Rest, den bei Einzelbeträgen kein Mieter trägt, '
  + 'customRest was bei vereinbarten Anteilen unter 100 % fehlt, mainMeterRest Verbrauch am Hauptzähler, den kein Wohnungszähler misst, co2Share CO₂-Anteil des Vermieters, '
  + 'fuelCarry Teil einer Brennstoffrechnung, der in eine andere Heizperiode gehört (Gegenzeile, gleicht sich über die Zeiträume aus), fuelClosedPeriod Brennstoff einer schon abgeschlossenen Heizperiode, '
  + 'fuelEstimateDiff Abweichung von der Schätzung einer abgeschlossenen Heizperiode, auch negativ, stockRemaining Restbestand im Vorrat einer stillgelegten Heizanlage, '
  + 'gmodgShare Anteil an Netzentgelten und Biobrennstoff (§ 5a CO2KostAufG), co2Refund CO₂-Erstattung an einen Mieter, der selbst heizt, notAgreed laut Mietvertrag nicht umgelegt, '
  + 'rounding Rundungsrest, noWaterConnection Warmwasser, an das keine Wohnung angeschlossen ist, noDevices Zeit ohne Geräte der Art, nach der verteilt wird, '
  + 'notCommercial Tage, an denen die Einheit kein Gewerbe war, bei Kosten nur für Gewerbe')
export const StepSchema = z.object({ label: z.string(), value: z.string() }).meta({ id: 'CalcStep' })
export const LandlordPartSchema = z.object({ reason: LandlordReasonSchema, amountCents: cents('Betrag') }).meta({ id: 'LandlordPart' })
const rowFields = {
  costItemId: id('der Kostenposition'),
  category: z.string().describe('Kostenart'),
  kind: RowKindSchema.nullable().describe('Zeile ohne eigene Kostenposition; null bei einer Kostenposition'),
  totalCents: cents('Gesamtbetrag der Position'),
  shareCents: cents('Anteil'),
  description: z.string().optional().describe('Beschreibung der Kostenposition'),
}
export const TenantRowSchema = z.object({
  ...rowFields,
  key: CostKeySchema.nullable().describe('Umlageschlüssel'),
  keyLabel: z.string().describe('Umlageschlüssel in Worten'),
  basisText: z.string().nullable().describe('Anteil an der Verteilbasis in Worten'),
  steps: z.array(StepSchema).describe('Rechenweg; leer, wenn ein früher festgeschriebener Stand ihn nicht kennt'),
}).meta({ id: 'StatementRow' })
export const LandlordRowSchema = z.object({
  ...rowFields,
  parts: z.array(LandlordPartSchema).describe('warum der Anteil beim Vermieter bleibt'),
}).meta({ id: 'LandlordRow' })
export const sumFields = {
  tenancyId: id('des Mietverhältnisses'),
  tenantName: z.string().describe('wie in list_tenancies'),
  unitId: z.string().nullable().describe('Kennung der Einheit; null, wenn sie nicht mehr zu ermitteln ist'),
  unitName: z.string().nullable().describe('wie in list_units'),
  from: day.describe('erster abgerechneter Tag'),
  to: day.describe('letzter abgerechneter Tag'),
  costsCents: cents('Kosten des Mieters, bei Umsatzsteuer einschließlich Steuer: Summe seiner Anteile minus inputVatDeductedCents plus vatAddedCents,'),
  vatCents: cents('in costsCents enthaltene Umsatzsteuer; 0 ohne Umsatzsteuer,'),
  vatAddedCents: cents('davon auf die Anteile aufgeschlagen; 0 ohne Umsatzsteuer oder wenn die vereinbarten Beträge sie schon enthalten,'),
  inputVatDeductedCents: cents('Vorsteuer des Vermieters, die in seinen Rechnungen steckt und dem Mieter vor dem Aufschlag abgezogen ist; sonst 0,'),
  prepaymentCents: cents('angerechnete Vorauszahlungen, bei Umsatzsteuer einschließlich Steuer,'),
  tenantOwesCents: cents('Ergebnis: Kosten minus Vorauszahlungen; positiv schuldet der Mieter eine Nachzahlung, negativ ist es sein Guthaben,'),
}
export const StatementSumSchema = z.object(sumFields).meta({ id: 'StatementSummary' })
export const noticeCode = z.string().describe('gleichbleibende Kennung der Art des Hinweises; unknown bei einer Art, die diese Version nicht kennt')
export const NoticeSchema = z.object({
  code: noticeCode,
  level: NoticeLevelSchema,
  title: z.string().nullable().describe('fester Titel; null bei einer Art, die diese Version nicht kennt'),
  text: z.string().optional().describe('voller Text'),
}).meta({ id: 'Notice' })
export const undistributed = z.array(z.object({ costItemId: id('der Kostenposition'), amountCents: cents('Betrag'), tenancyIds: z.array(z.string()).describe('betroffene Mietverhältnisse') }))
  .describe('Positionen, die sich noch nicht verteilen lassen; das Ergebnis der betroffenen Mieter ist so lange falsch')
export const stand = {
  period: PeriodSchema,
  closed: z.boolean().describe('true: abgeschlossen, die Zahlen sind der festgeschriebene Stand; false: heutige Berechnung, die sich noch ändern kann, auch wenn draft false ist'),
  draft: z.boolean().describe('true: Die Zahlen sind vorläufig, ein Guthaben oder eine Nachzahlung steht noch nicht fest; warum, sagt draftReasons. Bei closed immer false'),
  draftReasons: z.array(DraftReasonSchema)
    .describe('warum die Zahlen vorläufig sind; leer, wenn draft false ist'),
  heatingSeparate: z.boolean().describe('true: Für eine Heizperiode, die in diesem Zeitraum endet, werden die Heizkosten getrennt abgerechnet. Sie fehlen hier, das Ergebnis eines Mieters ist dann nicht vollständig; der Rest steht in get_heating_settlements'),
}

export const getSettlement = describeAction({
  name: 'get_settlement',
  title: 'Abrechnung eines Zeitraums',
  description: 'Übersicht der Betriebskostenabrechnung eines Objekts: Summen je Mieter, Anteil des Vermieters und Hinweise. Die Positionen eines Mieters mit Rechenweg liefert get_statement. Getrennt abgerechnete Heizkosten fehlen (heatingSeparate) und stehen in get_heating_settlements.',
  path: '/properties/{propertyId}/settlements/{period}',
  permission: 'read',
  input: inputOf({ propertyId, period }),
  output: z.object({
    ...stand,
    closedAt: z.string().nullable().describe('Zeitpunkt des Abschlusses'),
    supplementCount: z.int().describe('Zahl der Nachberechnungen zu dieser abgeschlossenen Abrechnung. Ihre Beträge stehen nicht in diesen Zahlen, sondern je Mieter als eigene Forderung der Art supplement in den offenen Posten'),
    deadline: day.describe('Ende der Frist, bis zu der die Abrechnung beim Mieter sein muss'),
    totalCostsCents: cents('Gesamtkosten laut Rechnungen, brutto. Sie ergeben sich aus dem Anteil des Vermieters, undistributed und je Mieter costsCents minus vatAddedCents plus inputVatDeductedCents,'),
    statements: z.array(StatementSumSchema),
    landlord: z.object({ totalShareCents: cents('Anteil des Vermieters'), rows: z.array(LandlordRowSchema) }),
    undistributed,
    withoutSettlement: z.array(z.object({ tenancyId: id('des Mietverhältnisses'), tenantName: z.string(), costModel: CostModelSchema }))
      .describe('Mietverhältnisse mit Pauschale oder Inklusivmiete, die keine Abrechnung bekommen'),
    notices: z.array(NoticeSchema),
  }),
})

export const getStatement = describeAction({
  name: 'get_statement',
  title: 'Abrechnung eines Mieters mit Rechenweg',
  description: 'Die Betriebskostenabrechnung eines Mieters für einen Zeitraum: jede Position mit Umlageschlüssel, Anteil und Rechenweg. Getrennt abgerechnete Heizkosten fehlen (heatingSeparate) und stehen in get_heating_settlements.',
  path: '/properties/{propertyId}/settlements/{period}/statements/{tenancyId}',
  permission: 'read',
  input: inputOf({ propertyId, period, tenancyId: text(ID, 'Die Kennung des Mietverhältnisses ist ungültig.').describe('Kennung des Mietverhältnisses aus get_settlement') }),
  output: z.object({
    ...stand,
    ...sumFields,
    days: z.int().nullable().describe('abgerechnete Tage'),
    persons: z.number().nullable().describe('Personenzahl'),
    rows: z.array(TenantRowSchema),
    totalShareCents: cents('Summe der Anteile, wie auf den Rechnungen; bei Umsatzsteuer zählt für das Ergebnis costsCents,'),
    suggestedMonthlyCents: z.int().nullable().describe('Vorschlag für die neue monatliche Vorauszahlung in Cent; null: kein Vorschlag, die Vorauszahlung bleibt'),
    suggestedMonthlyBasis: AmountBasisSchema.describe('ob suggestedMonthlyCents net (zuzüglich Umsatzsteuer) oder gross (Endbetrag) ist; null: ohne Umsatzsteuer oder kein Vorschlag'),
  }),
})

// ---------- Übereinstimmung mit shared/types.ts, zur Übersetzungszeit ----------
type Shape<S extends z.ZodType> = Flat<z.output<S>>
type Fields<S extends z.ZodObject, K extends keyof z.output<S>> = Flat<Pick<z.output<S>, K>>
export type Checks = [
  Assert<Same<z.output<typeof PropertyKindSchema>, PropertyKind>>,
  Assert<Same<z.output<typeof UnitKindSchema>, UnitKind>>,
  Assert<Same<z.output<typeof UnitUsageSchema>, UnitUsage>>,
  Assert<Same<z.output<typeof CostModelSchema>, CostModel>>,
  Assert<Same<z.output<typeof HeatingModelSchema>, HeatingModel>>,
  Assert<Same<z.output<typeof CostKeySchema>, CostKey>>,
  Assert<Same<z.output<typeof RowKindSchema>, NonNullable<SettlementRow['kind']>>>,
  Assert<Same<z.output<typeof LandlordReasonSchema>, LandlordReason>>,
  Assert<Same<z.output<typeof NoticeLevelSchema>, NoticeLevel>>,
  Assert<Same<Shape<typeof PeriodSchema>, Flat<SettlementPeriod>>>,
  Assert<Same<Fields<typeof MonthlySchema, 'from' | 'monthlyCents'>, Flat<PrepaymentEntry>>>,
  Assert<Same<Shape<typeof StepSchema>, Flat<Pick<CalcStep, 'label' | 'value'>>>>,
  Assert<Same<Fields<typeof LandlordPartSchema, 'reason'>, Flat<Pick<LandlordPart, 'reason'>>>>,
  Assert<Same<Fields<typeof PropertySchema, 'id' | 'name' | 'kind'>, Flat<Pick<Property, 'id' | 'name' | 'kind'>>>>,
  Assert<Same<Fields<typeof UnitSchema, 'id' | 'propertyId' | 'name' | 'areaM2'>, Flat<Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2'>>>>,
  Assert<Same<Fields<typeof TenancySchema, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'persons'>, Flat<Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'persons'>>>>,
  Assert<Same<Fields<typeof TenantRowSchema, 'costItemId' | 'category' | 'totalCents' | 'shareCents' | 'keyLabel'>, Flat<Pick<SettlementRow, 'costItemId' | 'category' | 'totalCents' | 'shareCents' | 'keyLabel'>>>>,
  Assert<Same<Fields<typeof StatementSumSchema, 'tenancyId' | 'tenantName' | 'prepaymentCents'>, Flat<Pick<Statement, 'tenancyId' | 'tenantName' | 'prepaymentCents'>>>>,
]
