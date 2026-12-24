// Schnittstelle, Thema Kosten und getrennte Heizkostenabrechnung (#1244), nur beschrieben; die Rümpfe stehen in costs.ts.
import * as z from 'zod'
import type { Labor35aKind } from '../../../shared/types.ts'
import type { PeriodMismatch } from '../../../shared/period.ts'
import { describeAction, inputOf, only, text, type Assert, type Same } from './define.ts'
import { cents, CostKeySchema, CostModelSchema, day, HeatingModelSchema, ID, id, LandlordRowSchema, NoticeSchema, period, PeriodSchema, propertyId, stand, sumFields, TenantRowSchema, undistributed } from './specs.ts'

// ---------- Kosten eines Zeitraums ----------
export const AllocationSchema = z.enum(['allocable', 'commercialOnly', 'notAllocable'])
export const Labor35aKindSchema = z.enum(['beschaeftigung', 'dienstleistung', 'handwerk'])
const allocation = AllocationSchema.describe('ob die Kostenart auf Mieter umgelegt werden kann: allocable ja, commercialOnly nur auf Gewerbe laut Vertrag, notAllocable nein, sie bleibt ganz beim Vermieter. Was die Mieter wirklich tragen, steht erst in der Abrechnung')
const category = z.string().describe('Kostenart; ohne das Recht „Namen und Kontaktdaten“ heißt eine frei benannte „Andere Kostenart“')
const recordedPeriod = PeriodSchema.describe('Abrechnungszeitraum des Objekts')
const centsOrNull = (what: string) => z.int().nullable().describe(`${what} in Cent`)
const running = z.boolean().describe('true: Der Zeitraum läuft noch, es können Kosten fehlen; die Summen sind vorläufig')
const closed = z.boolean().describe('true: Die Betriebskostenabrechnung ist abgeschlossen. Sie rechnet mit dem Stand beim Abschluss, hier stehen die heute erfassten Kosten')

export const CostSchema = z.object({
  id: id('der Kostenposition, in der Abrechnung costItemId'),
  category,
  allocation,
  amountCents: cents('Betrag, der in diesen Zeitraum gehört, brutto, also mit der Umsatzsteuer der Rechnung; negativ bei Gutschrift oder Abzug,'),
  inputVatCents: z.int().nullable().describe('in amountCents enthaltene Umsatzsteuer in Cent; 0: keine, null: nicht angegeben'),
  communityTotalCents: z.int().nullable().describe('nur beim Schlüssel external: Kosten der ganzen Eigentümergemeinschaft in Cent; amountCents ist der Anteil des Vermieters daran'),
  key: CostKeySchema.nullable().describe('Umlageschlüssel; null, wenn die Kostenart nicht umlagefähig ist'),
  keyLabel: z.string().nullable().describe('Umlageschlüssel in Worten'),
  unitIds: z.array(z.string()).nullable().describe('nur diese Einheiten betrifft die Position, etwa die eines von mehreren Gebäuden; null: keine Einschränkung an der Position. Bei Heizkosten zählen nur Einheiten, die die Heizung versorgt'),
  serviceFrom: day.nullable().describe('erster Tag des Leistungszeitraums der ganzen Rechnung; null ohne Angabe'),
  serviceTo: day.nullable().describe('letzter Tag des Leistungszeitraums. Reicht er über den Abrechnungszeitraum hinaus, ist amountCents nur der Teil für diesen'),
  heatingPeriod: PeriodSchema.nullable().describe('die eigene Heizperiode, zu der die Position gehört; null, wenn sie dem Abrechnungszeitraum folgt. Sie steht in dem Zeitraum, in dem die Heizperiode endet'),
  heatingSeparate: z.boolean().describe('true: steht nicht in der Betriebskostenabrechnung, sondern in der getrennten Heizkostenabrechnung (get_heating_settlements)'),
  includesWater: z.boolean().describe('true: Der Betrag des Messdienstes enthält auch Kaltwasser und Abwasser'),
  labor35aCents: z.int().nullable().describe('im Betrag enthaltene Arbeitskosten nach § 35a EStG in Cent, für die ganze Position; null ohne gültige Angabe'),
  labor35aKind: Labor35aKindSchema.nullable().describe('Art der Arbeitskosten: beschaeftigung, dienstleistung oder handwerk; null ohne Angabe'),
  hasReceipt: z.boolean().describe('true: Ein Beleg ist abgelegt. Die Datei selbst gibt die Schnittstelle nicht heraus'),
  description: only('names', z.string(), 'Beschreibung'),
  issuer: only('names', z.string(), 'Rechnungssteller'),
}).meta({ id: 'Cost' })
const totals = {
  totalCents: centsOrNull('Summe aller erfassten Kosten, auch der nicht umlagefähigen, brutto; null, wenn in diesem Zeitraum nichts erfasst ist,'),
  allocableCents: centsOrNull('davon umlagefähige Kostenarten (allocable und commercialOnly), nicht der Anteil der Mieter,'),
  notAllocableCents: centsOrNull('davon nicht umlagefähig'),
  heatingSeparateCents: centsOrNull('davon in einer getrennten Heizkostenabrechnung, in allocableCents enthalten,'),
}

export const listCosts = describeAction({
  name: 'list_costs',
  title: 'Kosten eines Zeitraums auflisten',
  description: 'Listet die erfassten Kostenpositionen eines Abrechnungszeitraums mit Betrag, Umlageschlüssel, Arbeitskosten nach § 35a EStG und der Angabe, ob sie umlagefähig sind und ein Beleg vorliegt. Welchen Anteil Mieter und Vermieter tragen, steht in get_settlement.',
  path: '/properties/{propertyId}/costs/{period}',
  permission: 'read',
  input: inputOf({ propertyId, period }),
  output: z.object({ period: recordedPeriod, running, closed, ...totals, costs: z.array(CostSchema) }),
})

// ---------- Vergleich mit dem Zeitraum davor ----------
export const NotComparableSchema = z.enum(['length', 'startMonth'])
const notComparable = NotComparableSchema.nullable().describe('null: vergleichbar. Sonst sagt eine Veränderung nichts aus: length, die Zeiträume (bei Heizkosten die Heizperioden) sind verschieden lang; startMonth, sie beginnen in verschiedenen Monaten')
const sideOf = (what: string) => z.object({
  period: PeriodSchema, running, closed, ...totals,
}).describe(what)
export const getCostComparison = describeAction({
  name: 'get_cost_comparison',
  title: 'Kosten je Kostenart mit Vorjahr',
  description: 'Summen der erfassten Kosten je Kostenart für einen Abrechnungszeitraum und den Zeitraum davor. Nicht erfasst (null) heißt nicht, dass keine Kosten entstanden sind.',
  path: '/properties/{propertyId}/cost-comparison/{period}',
  permission: 'read',
  input: inputOf({ propertyId, period }),
  output: z.object({
    current: sideOf('der gewählte Zeitraum'),
    previous: sideOf('der Zeitraum davor'),
    notComparable,
    categories: z.array(z.object({
      category, allocation,
      currentCents: centsOrNull('Summe im gewählten Zeitraum, brutto; null, wenn nichts erfasst ist,'),
      previousCents: centsOrNull('Summe im Zeitraum davor, brutto; null, wenn nichts erfasst ist,'),
      notComparable,
    }).meta({ id: 'CategoryComparison' })).describe('größte Kostenart des gewählten Zeitraums zuerst'),
  }),
})

// ---------- Getrennte Heizkostenabrechnung ----------
export const HeatingSettlementSchema = z.object({
  plantId: id('der Heizanlage'),
  plantName: only('names', z.string(), 'Bezeichnung der Heizanlage'),
  heatingPeriod: PeriodSchema.describe('die abgerechnete Heizperiode'),
  closed: stand.closed,
  running: z.boolean().describe('true: Die Heizperiode läuft noch'),
  costsRecorded: z.boolean().describe('false: Zu dieser Heizperiode sind keine Kosten erfasst. Ein Guthaben entsteht dann nur aus den Vorauszahlungen und ist kein Ergebnis'),
  draft: z.boolean().describe('true: Die Zahlen sind vorläufig und nicht zum Versenden: Die Heizperiode läuft noch, es sind keine Kosten erfasst, es fehlen Angaben oder etwas ist falsch'),
  closedAt: z.string().nullable().describe('Zeitpunkt des Abschlusses'),
  deadline: day.describe('Ende der Frist, bis zu der diese Heizkostenabrechnung beim Mieter sein muss'),
  totalCostsCents: cents('Gesamtkosten laut Rechnungen, brutto,'),
  statements: z.array(z.object({
    ...sumFields,
    prepaymentCents: cents('angerechnete Vorauszahlungen auf die Heizkosten, wie costsCents bei Umsatzsteuer einschließlich Steuer; Pauschalen zählen nicht dazu,'),
    rows: z.array(TenantRowSchema).nullable().describe('Positionen mit Rechenweg; null, solange tenancyId nicht angegeben ist'),
  }).meta({ id: 'HeatingStatement' })),
  landlord: z.object({ totalCents: cents('Anteil des Vermieters'), rows: z.array(LandlordRowSchema) }),
  undistributed,
  withoutSettlement: z.array(z.object({ tenancyId: id('des Mietverhältnisses'), tenantName: z.string(), costModel: CostModelSchema, heatingModel: HeatingModelSchema.nullable().describe('wie die Heizkosten vereinbart sind; null, wenn der Stand es nicht kennt') }))
    .describe('Mietverhältnisse, die keine Heizkostenabrechnung bekommen, etwa weil sie die Heizkosten mit einer Pauschale oder der Miete zahlen; ihr Anteil bleibt beim Vermieter'),
  notices: z.array(NoticeSchema),
}).meta({ id: 'HeatingSettlement' })

export const getHeatingSettlements = describeAction({
  name: 'get_heating_settlements',
  title: 'Getrennte Heizkostenabrechnung',
  description: 'Die getrennt von den Betriebskosten abgerechneten Heizkosten je Mietverhältnis: alle Heizperioden, die in diesem Abrechnungszeitraum enden. Die Liste ist leer, wenn die Heizkosten in get_settlement enthalten sind. Den Rechenweg eines Mieters gibt es mit tenancyId.',
  path: '/properties/{propertyId}/heating-settlements/{period}',
  permission: 'read',
  input: inputOf({
    propertyId, period,
    tenancyId: text(ID, 'Die Kennung des Mietverhältnisses ist ungültig.').optional().describe('nur dieses Mietverhältnis, dann mit Positionen und Rechenweg; Anteil des Vermieters und Gesamtkosten gelten weiter für alle'),
  }),
  output: z.object({ period: recordedPeriod, settlements: z.array(HeatingSettlementSchema) }),
})

export type Checks = [
  Assert<Same<z.output<typeof Labor35aKindSchema>, Labor35aKind>>,
  Assert<Same<z.output<typeof NotComparableSchema>, PeriodMismatch>>,
]
