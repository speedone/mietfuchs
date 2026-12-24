// Was die Aktionen der Schnittstelle liefern (#1244). Nur Lesen: Was hier steht, bekommt den Bestand und die Abrechnung
// gereicht (`Source`) und kennt weder die Datenbank noch Express.
//
// - **Das Objekt prüft `propertyFor`**: Außerhalb des Zugangs gibt es dieselbe Antwort wie bei einem Objekt, das es nicht
//   gibt. Alles Weitere wird über das Objekt gesucht, nie über eine Kennung allein.
// - **Felder mit eigenem Recht füllt jede Aktion immer**; `restrict` (define.ts) nimmt sie danach weg. Nur was in jeder
//   Antwort steht und trotzdem Namen tragen kann, geht über `Caller` (Bezeichnungen) und safeText.ts (Sätze).
import type * as z from 'zod'
import type { KeyPermission } from '../../../shared/accessKeys.ts'
import { effectiveLandlord } from '../../../shared/landlord.ts'
import { addMonths } from '../../../shared/monthlyInfo.ts'
import { blockingErrors } from '../../../shared/notices.ts'
import { periodContaining, previousPeriod, resolvePeriodParam, rulesOf, settlementPeriod } from '../../../shared/period.ts'
import type { BillingPeriod, Notice, Property, Settlement, SettlementRow, Statement, Tenancy, Unit } from '../../../shared/types.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { usageAt } from '../../../shared/unitUsage.ts'
import { chargedBasis, chargeOf } from '../../../shared/vat.ts'
import { conversionContext } from '../../../shared/vatConvert.ts'
import { NOTICE_KINDS } from '../calc.ts'
import type { Stock } from '../db/read.ts'
import { frozenExportable } from '../settlementExport.ts'
import { isRunning, openCaveat } from '../tenantOverview.ts'
import type { ActionSpec } from './define.ts'
import type { LabelKind } from './keys.ts'
import { safeBasis, safeCategory, safeKeyLabel, safeSteps } from './safeText.ts'
import { DraftReasonSchema, getSettlement, getStatement, listProperties, listTenancies, listUnits } from './specs.ts'

export type ApiStock = { properties: Property[], units: Unit[], tenancies: Tenancy[], settings: Stock['settings'] }
export type Source = {
  stock: () => Promise<ApiStock>
  // Die Antwort der internen Route GET /api/settlement/:period
  settlement: (propertyId: string, period: BillingPeriod) => Promise<Record<string, unknown>>
  today: () => string
}
export type Caller = {
  granted: ReadonlySet<KeyPermission>
  properties: 'all' | readonly string[]
  // Neutrale Bezeichnungen, stabil je Zugang (keys.ts)
  labels: (kind: LabelKind, ids: readonly string[]) => ReadonlyMap<string, string>
}

// Ein Satz, der so an das fremde Programm geht: ohne Namen und ohne das, was es geschickt hat
export class ApiProblem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const NO_PROPERTY = 'Dieses Objekt gibt es nicht, oder der Zugang umfasst es nicht.'
const NO_STATEMENT = 'Für dieses Mietverhältnis gibt es in diesem Zeitraum keine Abrechnung.'
export const OLD_STAND = 'Diese abgeschlossene Abrechnung stammt aus einer anderen Version und lässt sich hier nicht lesen. In Mietfuchs steht sie unverändert.'

type Handler<I extends z.ZodObject, O extends z.ZodObject> = (input: z.output<I>, caller: Caller, source: Source) => Promise<z.input<O>>
export type Action = { spec: ActionSpec, run: (input: unknown, caller: Caller, source: Source) => Promise<unknown> }
// Beschreibung und Rumpf gehören zusammen; `run` bekommt nur, was `spec.input` schon geprüft hat (routes.ts)
const action = <I extends z.ZodObject, O extends z.ZodObject>(spec: ActionSpec<I, O>, run: Handler<I, O>): Action => ({ spec, run: (input, caller, source) => run(input as z.output<I>, caller, source) })

const allowed = (caller: Caller, p: Property): boolean => caller.properties === 'all' || caller.properties.includes(p.id)
function propertyFor(stock: ApiStock, caller: Caller, id: string): Property {
  const property = stock.properties.find((p) => p.id === id)
  if (!property || !allowed(caller, property)) throw new ApiProblem(404, NO_PROPERTY)
  return property
}

type Naming = (id: string, name: string) => string
// Mit dem Recht der Name, ohne die Bezeichnung. `ids` ist die ganze Gruppe in fester Reihenfolge, damit die Buchstaben
// nicht davon abhängen, welche Aktion zuerst kam.
function naming(caller: Caller, kind: LabelKind, ids: readonly string[]): Naming {
  if (caller.granted.has('names')) return (_id, name) => name
  const labels = caller.labels(kind, ids)
  return (id) => labels.get(id) ?? ''
}
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const unitsOf = (stock: ApiStock, propertyId: string): Unit[] => stock.units.filter((u) => u.propertyId === propertyId)
function tenanciesOf(stock: ApiStock, propertyId: string): Tenancy[] {
  const units = new Set(unitsOf(stock, propertyId).map((u) => u.id))
  return stock.tenancies.filter((t) => units.has(t.unitId)).sort((a, b) => byText(a.start, b.start) || byText(a.id, b.id))
}
const months = (list: readonly { from: string, monthlyCents: number }[] | undefined) => (list ?? []).map(({ from, monthlyCents }) => ({ from, monthlyCents }))

const properties = action(listProperties, async (_input, caller, source) => {
  const stock = await source.stock()
  const list = stock.properties.filter((p) => allowed(caller, p))
  const nameOf = naming(caller, 'property', list.map((p) => p.id))
  return {
    properties: list.map((p) => {
      const rules = rulesOf(p)
      const current = periodContaining(rules, source.today())
      const landlord = effectiveLandlord(p, stock.settings)
      return {
        id: p.id, name: nameOf(p.id, p.name), kind: p.kind, archivedOn: p.archivedOn ?? null,
        currentPeriod: settlementPeriod(current), previousPeriod: settlementPeriod(previousPeriod(rules, current)),
        address: p.address, landlordName: landlord.landlordName, iban: landlord.iban,
      }
    }),
  }
})

const units = action(listUnits, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const list = unitsOf(stock, propertyFor(stock, caller, propertyId).id)
  const nameOf = naming(caller, 'unit', list.map((u) => u.id))
  const today = source.today()
  return {
    units: list.map((u) => ({
      id: u.id, propertyId: u.propertyId, parentUnitId: u.parentUnitId ?? null, name: nameOf(u.id, u.name),
      kind: kindAt(u, today, list.find((x) => x.id === u.parentUnitId)), usage: usageAt(u, today), areaM2: u.areaM2, rooms: u.rooms ?? null,
      floor: u.floor, address: u.address,
    })),
  }
})

// Eine Staffel mit der Angabe netto oder brutto nach derselben Regel wie der Vorschlag der Abrechnung (`chargedBasis`). Wechselt
// sie mitten in einer Stufe (Option endet, Bestätigung fehlt), gilt derselbe Betrag ab dann anders: eine eigene Stufe.
type BasisAt = { at: (month: string) => 'net' | 'gross', until: string } | null
function basisOf(stock: ApiStock, property: Property, t: Tenancy): BasisAt {
  if ((t.vat ?? []).length === 0) return null
  const unit = stock.units.find((u) => u.id === t.unitId)
  const { treatmentAt, horizon } = conversionContext(t, unit, stock.units.find((u) => u.id === unit?.parentUnitId), property.ownVatEntity === true ? property.vatStatus : stock.settings.vatStatus)
  const last = t.end?.slice(0, 7)
  return { at: (month) => chargedBasis(treatmentAt(month)), until: last !== undefined && last < horizon ? last : horizon }
}
function amounts(list: Parameters<typeof months>[0], basis: BasisAt) {
  const steps = months(list).sort((a, b) => byText(a.from, b.from))
  if (basis === null) return steps.map((s) => ({ ...s, basis: null }))
  return steps.flatMap((step, i) => {
    const out = [{ ...step, basis: basis.at(step.from) }]
    const next = steps[i + 1]?.from
    for (let month = addMonths(step.from, 1); month <= basis.until && (next === undefined || month < next); month = addMonths(month, 1)) {
      if (basis.at(month) !== out.at(-1)?.basis) out.push({ ...step, from: month, basis: basis.at(month) })
    }
    return out
  })
}

const tenancies = action(listTenancies, async ({ propertyId }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const list = tenanciesOf(stock, property.id)
  const nameOf = naming(caller, 'tenancy', list.map((t) => t.id))
  return {
    tenancies: list.map((t) => [t, basisOf(stock, property, t)] as const).map(([t, basis]) => ({
      id: t.id, unitId: t.unitId, tenantName: nameOf(t.id, t.tenantName), start: t.start, end: t.end, persons: t.persons,
      costModel: t.costModel ?? 'settlement', heatingModel: t.heatingModel ?? null,
      baseRents: amounts(t.baseRents, basis), prepayments: amounts(t.prepayments, basis), flatRates: amounts(t.flatRates, basis), heatingPrepayments: amounts(t.heatingPrepayments, basis),
      tenantNumber: t.tenantNumber, email: t.email, phone: t.phone, correspondenceAddress: t.correspondenceAddress, iban: t.iban,
    })),
  }
})

// ---------- Abrechnung ----------

type DraftReason = z.output<typeof DraftReasonSchema>
type Figures = Pick<Settlement, 'statements' | 'landlord' | 'totalCostsCents'> & Partial<Pick<Settlement, 'undistributed' | 'notSettled' | 'separateHeating'>>
export type Stand = {
  settlement: Figures
  notices: Notice[]
  head: { period: ReturnType<typeof settlementPeriod>, closed: boolean, draft: boolean, draftReasons: DraftReason[] }
  closedAt: string | null
  deadline: string
  tenant: Naming
  unitOf: (st: Statement) => { unitId: string | null, unitName: string | null }
}
// `costsRecorded`: ob Kosten erfasst sind, wenn die Summe es nicht sagt; sonst zählt, dass sie nicht 0 ist
export type StandContext = { stock: ApiStock, propertyId: string, period: BillingPeriod, today: string, costsRecorded?: boolean }
// Wann eine offene Abrechnung noch kein Ergebnis hat, entscheidet dieselbe Regel wie im Bericht „Ergebnis je Mieter“
// (`openCaveat`), dazu wie auf der Seite Abrechnung: ohne Kosten nichts abzuschließen, mit Fehlern ein Entwurf. Hier alle
// Gründe statt nur des ersten, für die Abrechnung des ganzen Objekts.
function draftReasonsOf(s: Figures, notices: readonly Notice[], { period, today, costsRecorded = s.totalCostsCents !== 0 }: StandContext): DraftReason[] {
  const undistributed = s.undistributed ?? []
  const missesCosts = s.statements.some((st) => openCaveat({ state: { kind: 'draft' }, undistributed: undistributed.flatMap((u) => u.tenancyIds) }, st) === 'noCosts')
  const found: Record<DraftReason, boolean> = {
    running: isRunning(period.to, today), noCosts: !costsRecorded || missesCosts,
    undistributed: undistributed.length > 0, errors: blockingErrors(notices).length > 0,
  }
  return DraftReasonSchema.options.filter((r) => found[r])
}
async function standOf(input: { propertyId: string, period: string }, caller: Caller, source: Source): Promise<Stand> {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, input.propertyId)
  const resolved = resolvePeriodParam(rulesOf(property), input.period)
  if ('error' in resolved) throw new ApiProblem(resolved.status, resolved.error)
  return standFrom(await source.settlement(property.id, resolved.period), { stock, propertyId: property.id, period: resolved.period, today: source.today() }, caller)
}
// Aus der Antwort einer Abrechnungsroute; die getrennte Heizkostenabrechnung hat dieselbe Form
export function standFrom(answer: Record<string, unknown>, context: StandContext, caller: Caller): Stand {
  const { stock, propertyId, period } = context
  // Ein festgeschriebener Stand ist, was eine frühere Version schrieb: Er wird wie beim Export geprüft, nicht behauptet
  const settlement = frozenExportable(answer)
  if (settlement === null) throw new ApiProblem(409, OLD_STAND)
  const list = <T>(key: keyof Settlement): T[] => (Array.isArray(answer[key]) ? answer[key] as T[] : [])
  const closed = answer.closed as Settlement['closed']
  const notices = list<Notice>('notices')
  const own = tenanciesOf(stock, propertyId)
  const extra = { undistributed: list<NonNullable<Settlement['undistributed']>[number]>('undistributed'), notSettled: list<NonNullable<Settlement['notSettled']>[number]>('notSettled'), separateHeating: list<NonNullable<Settlement['separateHeating']>[number]>('separateHeating') }
  // Ein festgeschriebener Stand kennt auch Mietverhältnisse und Einheiten, die es nicht mehr gibt
  const tenant = naming(caller, 'tenancy', [...own.map((t) => t.id), ...settlement.statements.map((s) => s.tenancyId), ...extra.notSettled.map((n) => n.tenancyId)])
  const unitIdOf = (st: Statement): string | null => (st as Partial<Statement>).unitId ?? own.find((t) => t.id === st.tenancyId)?.unitId ?? null
  const unit = naming(caller, 'unit', [...unitsOf(stock, propertyId).map((u) => u.id), ...settlement.statements.map(unitIdOf).filter((id) => id !== null)])
  const draftReasons = closed === null ? draftReasonsOf({ ...settlement, ...extra }, notices, context) : []
  return {
    settlement: { ...settlement, ...extra }, notices,
    head: { period: settlementPeriod(period), closed: closed !== null, draft: draftReasons.length > 0, draftReasons },
    closedAt: closed?.closedAt ?? null, deadline: String(answer.deadline), tenant,
    unitOf: (st) => {
      const unitId = unitIdOf(st)
      return { unitId, unitName: unitId === null ? (caller.granted.has('names') ? st.unitName : null) : unit(unitId, st.unitName) }
    },
  }
}

const rowOf = (r: SettlementRow, named: boolean) => ({
  costItemId: r.costItemId, category: named ? r.category : safeCategory(r.category), kind: r.kind ?? null, totalCents: r.totalCents, shareCents: r.shareCents, description: r.description,
})
function tenantRow(r: SettlementRow, named: boolean) {
  const all = r.steps ?? []
  const { steps, complete } = named ? { steps: all.map(({ label, value }) => ({ label, value })), complete: true } : safeSteps(all)
  const basisText = r.basisText === undefined ? null : named ? r.basisText : safeBasis(r.basisText)
  return {
    ...rowOf(r, named), key: r.key ?? null, keyLabel: named ? r.keyLabel : safeKeyLabel(r), basisText, steps,
    stepsComplete: complete && all.length > 0 && (basisText !== null || r.basisText === undefined),
  }
}
const sumOf = (st: Statement, stand: Stand) => ({
  tenancyId: st.tenancyId, tenantName: stand.tenant(st.tenancyId, st.tenantName), ...stand.unitOf(st), from: st.periodStart, to: st.periodEnd,
  costsCents: chargeOf(st).costsCents, prepaymentCents: st.prepaymentCents, balanceCents: st.balanceCents,
})

const settlement = action(getSettlement, async (input, caller, source) => {
  const stand = await standOf(input, caller, source)
  const { settlement: s } = stand
  const named = caller.granted.has('names')
  return {
    ...stand.head, closedAt: stand.closedAt, deadline: stand.deadline, heatingSeparate: (s.separateHeating ?? []).length > 0, totalCostsCents: s.totalCostsCents,
    statements: s.statements.map((st) => sumOf(st, stand)),
    landlord: { totalCents: s.landlord.totalCents, rows: s.landlord.rows.map((r) => ({ ...rowOf(r, named), parts: (r.landlordParts ?? []).map(({ reason, cents }) => ({ reason, cents })) })) },
    undistributed: (s.undistributed ?? []).map(({ costItemId, cents, tenancyIds }) => ({ costItemId, cents, tenancyIds })),
    withoutSettlement: (s.notSettled ?? []).map((n) => ({ tenancyId: n.tenancyId, tenantName: stand.tenant(n.tenancyId, n.tenantName), costModel: n.costModel })),
    // Der Titel aus der Liste von Mietfuchs, nicht aus dem Stand; der Text nennt oft Namen und Beschreibungen
    notices: stand.notices.map((n) => ({ code: n.code, level: n.level, title: NOTICE_KINDS[n.code]?.title ?? null, text: n.text })),
  }
})

const statement = action(getStatement, async (input, caller, source) => {
  const stand = await standOf(input, caller, source)
  const st = stand.settlement.statements.find((x) => x.tenancyId === input.tenancyId)
  if (!st) throw new ApiProblem(404, NO_STATEMENT)
  const old: Partial<Statement> = st
  // 0 heißt in der Abrechnung „kein Vorschlag“, ein Programm läse es als neuen Betrag
  const suggested = old.suggestedMonthlyCents || null
  return {
    ...stand.head, ...sumOf(st, stand), days: old.days ?? null, persons: old.persons ?? null,
    rows: st.rows.map((r) => tenantRow(r, caller.granted.has('names'))), totalShareCents: st.totalShareCents, 
    suggestedMonthlyCents: suggested, suggestedMonthlyBasis: suggested === null ? null : old.prepaymentBasis ?? null,
  }
})

export const ACTIONS: readonly Action[] = [properties, units, tenancies, settlement, statement]
