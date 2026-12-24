// Schnittstelle, Thema Fristen, Hinweise und Berichte (#1244): die Rümpfe; beschrieben in reportsSpecs.ts. Anleitung in actions.ts.
//
// - **Titel einer Frist ist ein fester Text je Art** (`TITLES`), nie der des Eintrags: `label` einer Heizperiode trägt den Namen
//   der Anlage, `title` eines eigenen Termins ist Freitext. Was der Vermieter benannt hat, steht nur in `subject`.
// - **`propertyIds` eines Darlehens gehen nicht hinaus**, sie nennen Objekte außerhalb des Zugangs. Freitext zu einem Eintrag,
//   der mehrere Objekte betrifft, bekommt nur ein Zugang für alle.
import { CASH_LABELS, cashRows, COST_LINES, INCOME_LINES, type CashFlowYear, type CashLine } from '../../../shared/cashFlow.ts'
import { DUTY_SPECS } from '../../../shared/maintenance/catalog.ts'
import { blockingErrors, closeBlocks, INFORMATIONAL } from '../../../shared/notices.ts'
import { statesOn } from '../../../shared/occupancy.ts'
import type { UpcomingDeadline, UpcomingDeadlines } from '../../../shared/types.ts'
import { NOTICE_KINDS } from '../calc.ts'
import { TenancyStartMissing } from '../snapshot.ts'
import { vacancyReport } from '../vacancy.ts'
import { action, ApiProblem, byText, naming, propertyFor, tenanciesOf, unitsOf, type Action } from './action.ts'
import { basisOf, standOf } from './handlers.ts'
import { getCashFlow, getVacancy, listDeadlines, listNotices } from './reportsSpecs.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.reports`)
export type ReportSource = {
  // „Demnächst fällig“ (GET /api/upcoming); `unitOf`: die Einheit eines Geräts bzw. eigenen Termins, die der Eintrag nur beim Namen nennt
  deadlines: (propertyId: string, days: number) => Promise<UpcomingDeadlines & { unitOf: ReadonlyMap<string, string | null> }>
  // Der Geldfluss aus GET /api/property-return
  cashFlow: (propertyId: string) => Promise<readonly CashFlowYear[]>
}

const NO_START = 'Bei einem Mietverhältnis dieses Objekts fehlt der Tag des Einzugs, deshalb lässt sich das nicht rechnen. Mietfuchs nennt es im Cockpit des Objekts.'
// Der Satz des Fehlers nennt den Mieter
async function withStarts<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (e instanceof TenancyStartMissing) throw new ApiProblem(409, NO_START)
    throw e
  }
}

// ---------- Fristen ----------

type Meaning = 'due' | 'ends' | 'from' | 'since'
const TITLES: Record<UpcomingDeadline['kind'], [title: string, meaning: Meaning | null]> = {
  settlement: ['Abrechnung an die Mieter versenden', 'due'],
  objection: ['Einwendungsfrist der Mieter endet', 'ends'],
  openObjection: ['Offene Einwendung gegen eine Abrechnung', 'since'],
  deposit: ['Kaution nach dem Auszug abrechnen', 'since'],
  calibration: ['Eichfrist eines Zählers endet', 'ends'],
  loanFixedRate: ['Zinsbindung eines Darlehens endet', 'ends'],
  rentStep: ['Neue Stufe der Staffelmiete', 'from'],
  rentIncrease: ['Mieterhöhung möglich', 'from'],
  rentConsent: ['Zustimmungsfrist zur Mieterhöhung endet', 'ends'],
  duty: ['Prüfung oder Wartung', 'due'],
  dutiesMissingDate: ['Gesetzliche Prüfungen ohne Datum der letzten Prüfung', null],
  requestsOpen: ['Offene Meldungen von Mietern', 'since'],
  custom: ['Eigener Termin', 'due'],
  invoiceDue: ['Rechnung mit Umsatzsteuer ausstellen', 'due'],
  claimLimitation: ['Forderung gegen den Mieter verjährt', 'ends'],
  installment: ['Rate einer Ratenvereinbarung fällig', 'due'],
  depositRate: ['Rate der Kaution fällig', 'due'],
}
function titleOf(i: UpcomingDeadline): string {
  const [title] = TITLES[i.kind]
  switch (i.kind) {
    case 'settlement': return i.heating ? 'Heizkostenabrechnung an die Mieter versenden' : title
    case 'deposit': return i.acquirer ? 'Kaution abrechnen oder dem Erwerber übergeben' : title
    case 'rentIncrease': return i.increaseKind === 'index' ? 'Anpassung der Indexmiete möglich' : title
    case 'rentConsent': return i.stage === 'running' && !i.answer ? title : i.stage === 'lapsed' ? 'Klagefrist zur Mieterhöhung verstrichen' : 'Klagefrist zur Mieterhöhung endet'
    case 'claimLimitation': return i.rule === 'either' ? 'Forderung gegen den Mieter verjährt möglicherweise' : title
    case 'duty': {
      const known = Object.entries(DUTY_SPECS).find(([key]) => i.dutyId === `${i.equipmentId}:${key}`)?.[1].title ?? title
      return i.byCommunity ? `Nachweis der Gemeinschaft: ${known}` : known
    }
    default: return title
  }
}

const NONE = {
  latestDate: null, guidelineOnly: false, stage: null, periodKey: null, heatingPeriodKey: null, heatingPlantId: null, meterId: null, dutyRank: null, norm: null,
  effectiveFrom: null, newRentCents: null, newRentBasis: null, openCents: null, heldCents: null, count: null,
}
// Zeitraum des Objekts und, bei einer getrennten Heizkostenabrechnung, `Anlage|Heizperiode`
function periodsOf(i: { period: string, heating?: string }) {
  const cut = i.heating?.lastIndexOf('|') ?? -1
  return { periodKey: i.period, heatingPlantId: i.heating?.slice(0, cut) ?? null, heatingPeriodKey: i.heating?.slice(cut + 1) ?? null }
}
// `all`: Der Zugang umfasst alle Objekte
function detailsOf(i: UpcomingDeadline, all: boolean) {
  switch (i.kind) {
    case 'settlement': return { ...NONE, ...periodsOf(i), guidelineOnly: i.nonResidential === true, stage: i.missing ? 'partlySent' as const : i.closed ? 'notSent' as const : 'notClosed' as const, tenantNames: i.missing }
    case 'objection': return { ...NONE, ...periodsOf(i), guidelineOnly: i.nonResidential === true, tenantNames: i.tenants }
    case 'openObjection': return { ...NONE, ...periodsOf(i), stage: i.late ? 'receivedLate' as const : 'received' as const }
    case 'deposit': return { ...NONE, heldCents: i.balanceCents, stage: i.acquirer ? 'settleOrHandOver' as const : 'settle' as const }
    case 'calibration': return { ...NONE, meterId: i.meterId, subject: i.meterName }
    case 'loanFixedRate': return { ...NONE, subject: all || i.propertyIds.length === 1 ? i.label : undefined }
    case 'rentStep': return { ...NONE, newRentCents: i.cents }
    case 'rentIncrease': return { ...NONE, effectiveFrom: i.effectiveFrom, stage: i.exclusionOpen ? 'exclusionOpen' as const : null }
    case 'rentConsent': return { ...NONE, stage: i.answer?.status ?? ({ running: 'consentRunning', suit: 'suitRunning', lapsed: 'lapsed' } as const)[i.stage] }
    case 'duty': return { ...NONE, latestDate: i.latest, dutyRank: i.rank, norm: i.norm, subject: i.equipmentLabel }
    case 'dutiesMissingDate': return { ...NONE, count: i.count }
    case 'requestsOpen': return { ...NONE, count: i.count }
    case 'custom': return { ...NONE, subject: all || !i.allProperties ? i.title : undefined }
    // Mit `plantId` ist `period` die Heizperiode
    case 'invoiceDue': return i.plantId === undefined ? { ...NONE, periodKey: i.period } : { ...NONE, heatingPeriodKey: i.period, heatingPlantId: i.plantId }
    case 'claimLimitation': return { ...NONE, openCents: i.openCents, subject: i.label }
    case 'installment': return { ...NONE, openCents: i.openCents, latestDate: i.lastDay ?? null, stage: i.lapsedOn !== undefined ? 'planLapsed' as const : i.capped ? 'planToCheck' as const : null, subject: i.label }
    case 'depositRate': return { ...NONE, openCents: i.openCents, latestDate: i.expectedBy, stage: i.termination ? 'arrearsThreshold' as const : null }
  }
}

const deadlines = action(listDeadlines, async ({ propertyId, days }, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, propertyId)
  const found = await withStarts(() => source.reports.deadlines(property.id, Number(days ?? '90')))
  const own = tenanciesOf(stock, property.id)
  const units = unitsOf(stock, property.id)
  const tenant = naming(caller, 'tenancy', own.map((t) => t.id))
  const unit = naming(caller, 'unit', units.map((u) => u.id))
  const list = found.items.map((i) => {
    const tenancy = 'tenancyId' in i ? own.find((t) => t.id === i.tenancyId) : undefined
    const unitId = tenancy?.unitId ?? (i.kind === 'calibration' ? stock.meters.find((m) => m.id === i.meterId)?.unitId : found.unitOf.get(i.id)) ?? null
    const home = units.find((u) => u.id === unitId)
    return {
      id: i.id, kind: i.kind, title: titleOf(i), date: i.kind === 'dutiesMissingDate' ? null : i.kind === 'requestsOpen' ? i.oldest : i.date, dateMeaning: TITLES[i.kind][1],
      tenancyId: tenancy?.id ?? null, tenantName: tenancy ? tenant(tenancy.id, tenancy.tenantName) : null,
      unitId: home?.id ?? null, unitName: home ? unit(home.id, home.name) : null, ...detailsOf(i, caller.properties === 'all'),
      ...(i.kind === 'rentStep' && tenancy ? { newRentBasis: basisOf(stock, property, tenancy)?.at(i.date.slice(0, 7)) ?? null } : {}),
    }
  })
  return { asOf: found.today, until: found.until, deadlines: list.sort((a, b) => byText(a.date ?? found.today, b.date ?? found.today) || byText(a.id, b.id)) }
})

// ---------- Hinweise ----------

const notices = action(listNotices, async (input, caller, source) => {
  // Der Stand kommt geprüft aus `frozenExportable` (standOf)
  const { head, notices: list } = await withStarts(() => standOf(input, caller, source))
  return {
    ...head,
    blocking: head.closed ? 0 : new Set([...blockingErrors(list), ...closeBlocks(list)]).size,
    // Titel aus der Liste von Mietfuchs, nicht aus dem Stand (handlers.ts). Vor #1014 festgeschriebene Hinweise kennen nur `text`.
    notices: list.map((n) => ({
      code: n.code, level: n.level, title: NOTICE_KINDS[n.code]?.title ?? null, informational: INFORMATIONAL.has(n.code),
      subjectKind: n.subject?.kind ?? null, subjectId: n.subject?.id || null, finding: n.finding ?? n.text, todo: n.todo, reason: n.reason,
    })),
  }
})

// ---------- Leerstand ----------

const vacancy = action(getVacancy, async (input, caller, source) => {
  const stock = await source.stock()
  const property = propertyFor(stock, caller, input.propertyId)
  const year = Number(input.year)
  const today = source.today()
  if (year > Number(today.slice(0, 4))) throw new ApiProblem(400, 'Das Jahr liegt in der Zukunft.')
  const units = unitsOf(stock, property.id)
  const own = tenanciesOf(stock, property.id)
  // Ohne Mietkonto: Der Rückstand gehört zum Thema Mietkonto und bleibt hier weg
  const report = vacancyReport({ property, units, tenancies: own, year, today, ledger: { error: '' } })
  const states = statesOn(units, own, today)
  const nameOf = naming(caller, 'unit', units.map((u) => u.id))
  return {
    year, asOf: today, running: year === Number(today.slice(0, 4)), counted: report.window, lostRentCents: report.totals.lostRentCents,
    units: report.units.map((u) => ({
      unitId: u.unitId, unitName: nameOf(u.unitId, u.name), parentUnitId: u.parentId, stateToday: states.get(u.unitId) ?? 'free',
      nextTenancyStart: own.find((t) => t.unitId === u.unitId && t.start > today)?.start ?? null,
      rentedDays: u.rentedDays, selfUsedDays: u.selfDays, vacantDays: u.vacantDays, vacantSpans: u.spans,
      lostRentCents: u.lostRentCents, estimateInclusive: u.bases.some((b) => b.inclusive), daysWithoutEstimate: u.withoutBasisDays, daysCountedWithFlat: u.coveredByFlatDays,
    })),
  }
})

// ---------- Einnahmen und Ausgaben ----------

const cashFlow = action(getCashFlow, async ({ propertyId }, caller, source) => {
  const property = propertyFor(await source.stock(), caller, propertyId)
  const years = await withStarts(() => source.reports.cashFlow(property.id))
  const byYear = new Map(years.map((y) => [y.year, y]))
  return {
    years: cashRows([{ name: property.name, years }]).map((r) => {
      const y = byYear.get(r.year)
      const known = y?.ok ? y : undefined
      const linesOf = <K extends CashLine>(keys: readonly K[]) => keys.flatMap((key) => { const cents = r.lines?.[key] ?? 0; return cents === 0 ? [] : [{ key, label: CASH_LABELS[key], amountCents: cents }] })
      return {
        year: r.year, available: known !== undefined, running: known?.running === true, incomeCents: r.incomeCents, expensesCents: r.costsCents, resultCents: r.flowCents,
        income: linesOf(INCOME_LINES), expenses: linesOf(COST_LINES),
        financing: r.withLoans && r.after ? { interestCents: r.after.interestCents, principalCents: r.after.principalCents, extraCents: r.after.extraCents, otherCents: r.after.otherCents, leftCents: r.after.leftCents } : null,
        tenanciesWithoutPayment: known?.withoutPayment ?? 0, rentElsewhere: known?.rentElsewhere === true, includesVat: known?.vat === true,
        hints: caller.properties === 'all' ? r.notes : undefined,
      }
    }),
  }
})

export const REPORT_ACTIONS: readonly Action[] = [deadlines, notices, vacancy, cashFlow]
