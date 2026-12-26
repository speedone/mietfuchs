// „Offene Posten“ (#1146, vorher „Mietrückstände“) über mehrere Objekte, als reine Regel: Miete, Nachzahlungen aus Abrechnungen und
// Forderungen je Mieter in einer Liste, mit Fälligkeit und Alter. Gerechnet hat der Server, dieselben Beträge wie das Blatt „Stand des
// Mietverhältnisses“ (tenancyStanding.ts) und bei der Miete wie die Karte im Cockpit; hier wird gewählt, zerlegt und addiert.
//
// **Eine Rate ist kein eigener Posten.** Sie sagt nur, wann ein Teil des Postens fällig ist, den sie abzahlt: je offener Rate eine Zeile
// mit ihrem Tag. Zusammen ergeben sie den Posten, nie mehr.
// **0,00 € heißt: nichts offen.** Wo Mietfuchs die Mieten nicht kennt (`RentState`), steht ein Strich.
// **Ein Guthaben mindert nichts.** Es steht in einer eigenen Tabelle: Aufrechnen müsste der Vermieter erklären (§ 388 BGB).
import { everyClaim } from '../../shared/claims.ts'
import { claimDueCents, settlementDue, tenantClaimDue, withoutRates } from '../../shared/claimDue.ts'
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { elsewhereArrearsNote, ledgerArrears } from '../../shared/rentArrears.ts'
import { lastPaymentDay } from '../../shared/rentDue.ts'
import { dayText, fmtDate, fmtEuro } from './api'
import { overallLabel } from './costsByUnitView'
import { claimKey, claimTableSpec, ledgerTableRows, ledgerTableSpec, loosePaymentsText, type LedgerTableRow } from './ledgerTable'
import { deferredCents, rateOpenCents, ratePaidParts } from '../../shared/installments.ts'
import { creditYearsText, deferredText, possiblyMoreText, rentTransferNote, rentTransferText } from './ledgerView'
import { listCsv } from './listExport'
import { ownershipNotes, ownershipSummary } from './ownershipNote'
import type { PrintList } from './printList'
import { ITEM_AGES, ITEM_KINDS, stateTest, unitTest, type GroupingId, type ItemAge, type ItemKind, type ReportFilter, type UnitFacts } from './reportFilter'
import { hintText, NO_AMOUNT, printTable, reportTable, tenantIn, type ReportColumn, type ReportTable } from './reportList'
import { archivedNotes, neverRecordedNote, rentMissingNote, unknownArrearsNote } from './reportNotes'
import { claimView } from './settlementClaimsView'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec } from './tableView'
import { claimRowView, unreadableClaimText } from './tenantClaimsView'
import { unsent } from './tenancyStanding'
import { namesText } from './tenantResultsView'
import type { InstallmentPlanView, RentLedger, RentMonth, RentStatementOpenMonth, SettlementClaim, Tenancy, TenantClaims } from './types'

export const OPEN_ITEMS_TITLE = 'Offene Posten'
export const OPEN_ITEMS_NOTE = 'Miete zählt, sobald ihr Eingang zu erwarten war, wie im Mietkonto. Eine Nachzahlung zählt nach dem Ende der Zahlungsfrist ab dem Versand der Abrechnung, eine Forderung ab dem Tag, an dem sie entstand. Ist etwas in Raten vereinbart, zählt eine Rate nach ihrem Tag. Fällt der letzte Tag auf ein Wochenende oder einen Feiertag, reicht die Zahlung am nächsten Werktag. Ob ein Mieter in Verzug ist, prüft Mietfuchs nicht.'
export const CREDITS_TITLE = 'Guthaben der Mieter'
export const CREDITS_NOTE = 'Guthaben sind hier mit nichts verrechnet. Kautionen stehen im Bericht „Kautionen“.'

export type OpenItemsPart = {
  id: string; name: string
  // Das Mietkonto des laufenden Jahres: Nur dort zählt der Rückstand bis heute
  ledger: RentLedger
  // Je Mietverhältnis im Rückstand die offenen Monate aller Jahre (`RentStatement.open`)
  openMonths: ReadonlyMap<string, readonly RentStatementOpenMonth[]>
  claims: TenantClaims; settlements: readonly SettlementClaim[]; plans: readonly InstallmentPlanView[]
  tenancies: readonly Pick<Tenancy, 'id' | 'start' | 'end'>[]
  // Nutzungsart und Fläche je Mietverhältnis
  units: ReadonlyMap<string, UnitFacts>
  // Im Objekt ist je eine Mietzahlung erfasst; ohne sie steht das ganze laufende Jahr offen
  rentRecorded: boolean
  // #1293: Im laufenden Jahr ist Miete im Rückstand, aber keine Zahlung erfasst (`rentMissingIn`)
  rentMissing: boolean
  // Zahlungsfrist der Abrechnung in Tagen; `null` die übliche
  deadlineDays: number | null
  archivedOn: string | null; ownedFrom: string | null; rentElsewhere: boolean
}
type Person = { propertyId: string; propertyName: string; tenancyId: string; tenantName: string; unitName: string; movedOut: string | null }
// `dueOn` null: ohne Tag (noch nicht versandt). `from`: aus welcher Zeit der Posten stammt
export type OpenItem = Person & { key: string; kind: ItemKind; label: string; lines: string[]; dueOn: string | null; age: ItemAge; openCents: number; from: string
  // Mehrere Monate in einer Zeile: `dueOn` ist der älteste
  first?: true
  // Was `dueOn` und das Alter hier bedeuten, wo es nicht der übliche Tag ist
  dueHint?: string; ageHint?: string }
export type Credit = Person & { key: string; kind: ItemKind; label: string; lines: string[]; cents: number }

// Was an einem Monat Rückstand ist: das Offene ohne Gestundetes und ohne das, was nur noch über die Abrechnung geht
export const monthArrears = (mo: RentMonth): number =>
  (mo.status !== 'open' && mo.status !== 'partial' ? 0 : Math.max(0, mo.openPrepaymentCents + mo.openRentCents - (mo.deferredCents ?? 0) - (mo.notDemandableCents ?? 0)))
const isAwaited = (mo: RentMonth, asOf: string): boolean => mo.status === 'notDue' && mo.dueOn !== undefined && mo.dueOn <= asOf && mo.paidCents + (mo.deferredCents ?? 0) < mo.sollCents

// Die Hinweise des Mietkontos zu einem Mieter. Den Übergang eines verkauften Objekts sagt ein Satz je Objekt; hier steht er nur, wenn
// eine Zahlung danach ältere Monate getilgt hat.
export const tenantHints = (spec: TableSpec<LedgerTableRow>, r: LedgerTableRow): string[] =>
  hintParts(spec)(r).filter((n) => r.row === null || (r.row.rentTransfer?.olderCents ?? 0) > 0 || n !== rentTransferText(r.row))
const hintParts = <R,>(spec: TableSpec<R>) => (r: R): readonly string[] => spec.columns.find((c) => c.parts !== undefined)?.parts?.(r) ?? []

// ---------- Fälligkeit und Alter ----------

const DAY = 86_400_000
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
// Tage seit der Fälligkeit; am Tag selbst 0
export function ageOf(dueOn: string | null, today: string): ItemAge {
  if (dueOn === null || dueOn > today) return 'notDue'
  const days = daysBetween(dueOn, today)
  return days <= 30 ? 'd30' : days <= 90 ? 'd90' : 'older'
}
const daysText = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Tag' : 'Tage'}`
// Bis zu welchem Tag die Zahlung pünktlich ist, sagt `lastPaymentDay` (§ 193 BGB), dieselbe Stelle wie im Mietkonto
function ageText(i: OpenItem, today: string): string {
  if (i.dueOn === null) return i.age === 'notDue' ? 'noch nicht fällig' : 'nicht bekannt'
  if (i.age === 'notDue') {
    const last = lastPaymentDay(i.dueOn)
    return last === today ? 'heute fällig' : i.dueOn <= today && today < last ? `pünktlich bis ${fmtDate(last)}` : 'noch nicht fällig'
  }
  const days = daysBetween(i.dueOn, today)
  return days <= 0 ? 'heute fällig' : `${i.first ? 'bis zu ' : ''}${daysText(days)}`
}
// Was der Server als überfällig zählt, ist fällig, auch wenn die Uhr dieses Rechners einen Tag nachgeht
const ageLate = (dueOn: string, today: string): ItemAge => { const age = ageOf(dueOn, today); return age === 'notDue' ? 'd30' : age }

type Slice = Pick<OpenItem, 'dueOn' | 'openCents' | 'lines' | 'dueHint' | 'age'>
// Ein Posten in Raten: je offener Rate eine Zeile mit ihrem eigenen Tag, was gezahlt ist, mindert die älteste (der Server verteilt es
// so). **Fällig ist genau `lateCents`**, der Betrag, den das Mietkonto als überfällig nennt; eine Rate gehört dazu, sobald der Server
// sie überfällig nennt. Was davon in keiner Rate steht, behält den Tag des Postens (`own`), wenn der schon war. Zusammen `openCents`.
function rateSlices(plan: InstallmentPlanView, openCents: number, lateCents: number, own: Slice | null, today: string): Slice[] {
  const left = { late: claimDueCents(openCents, false, lateCents), ahead: Math.max(0, openCents - lateCents) }
  const parts = ratePaidParts(plan)
  const rates = plan.rates.flatMap((r, i): Slice[] => {
    if (r.dueOnUnreadable && plan.subject === 'arrears') return []
    const part = r.state === 'overdue' ? 'late' : 'ahead'
    const cents = Math.min(left[part], rateOpenCents(r))
    if (cents <= 0) return []
    left[part] -= cents
    const state = (parts[i]?.otherwise ?? 0) > 0 ? ', zum Teil erledigt' : r.paidCents > 0 ? ', zum Teil gezahlt' : part === 'late' ? ', nicht gezahlt' : ''
    return [{ dueOn: r.dueOnUnreadable ? null : r.dueOn, openCents: cents, lines: [`Rate ${i + 1} von ${plan.rates.length}${state}${r.dueOnUnreadable ? `, als Tag ist ${dayText(r.dueOn)} gespeichert, den es nicht gibt` : ''}`], age: part === 'late' ? ageLate(r.dueOn, today) : 'notDue' }]
  })
  const outside = (cents: number, late: boolean): Slice[] => {
    if (cents <= 0) return []
    if (own && (own.age !== 'notDue') === late) return [{ ...own, openCents: cents }]
    if (plan.agreedOnUnreadable) return [{ dueOn: null, openCents: cents, lines: ['in keiner Rate'], age: late ? 'older' : 'notDue' }]
    return [{ dueOn: plan.agreedOn, openCents: cents, lines: ['in keiner Rate'], age: late ? ageLate(plan.agreedOn, today) : 'notDue' }]
  }
  return [...outside(left.late, true), ...outside(left.ahead, false), ...rates]
}

// Aufeinanderfolgende offene Monate desselben Alters in einer Zeile: Eine Spanne über eine Lücke hinweg wäre falsch
type MonthRun = { months: string[]; cents: number; dueOn: string; age: ItemAge }
function monthRuns(open: readonly RentStatementOpenMonth[], today: string): MonthRun[] {
  const at = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))
  const runs: MonthRun[] = []
  for (const o of open) {
    const dueOn = o.dueOn ?? `${o.month}-01`
    const age = ageOf(dueOn, today)
    const run = runs.at(-1)
    if (run && run.age === age && at(run.months.at(-1) ?? '') + 1 === at(o.month)) { run.months.push(o.month); run.cents += o.openCents } else runs.push({ months: [o.month], cents: o.openCents, dueOn, age })
  }
  return runs
}
// ---------- Was Mietfuchs über die Mieten eines Objekts weiß ----------

// `none`: kein Mietverhältnis, `ahead`: es beginnt erst, `filtered`: keins in der Auswahl
type RentState = 'known' | 'unknown' | 'none' | 'ahead' | 'filtered'
const RENT_STATE_TEXT: Record<RentState, string> = { known: '', unknown: 'Mieten hier nicht bekannt', none: 'kein Mietverhältnis', ahead: 'noch kein Mietverhältnis', filtered: 'kein Mieter in dieser Auswahl' }

// ---------- Summen ----------

type Sums = Record<ItemAge, number> & { due: number; credit: number }
const sumsOf = (items: readonly OpenItem[], credits: readonly Credit[] = []): Sums => {
  const of = (age: ItemAge): number => items.reduce((a, i) => a + (i.age === age ? i.openCents : 0), 0)
  const [d30, d90, older, notDue] = [of('d30'), of('d90'), of('older'), of('notDue')]
  return { d30, d90, older, notDue, due: d30 + d90 + older, credit: credits.reduce((a, c) => a + c.cents, 0) }
}
// `zero`: was statt eines fälligen Betrags dasteht, wo es keinen gibt
const sumsLine = (s: Sums, zero: string | null = `Fällig ${fmtEuro(0)}`): string => [...(s.due > 0 ? [`Fällig ${fmtEuro(s.due)}`] : zero !== null ? [zero] : []), ...(s.notDue > 0 ? [`noch nicht fällig ${fmtEuro(s.notDue)}`] : []), ...(s.credit > 0 ? [`Guthaben ${fmtEuro(s.credit)}`] : [])].join(', ')
const some = (cents: number): string => (cents > 0 ? fmtEuro(cents) : NO_AMOUNT)
const AGE_COLUMNS = [...ITEM_AGES.filter((a) => a.id !== 'notDue').map((a) => a.short), 'Fällig zusammen', 'Noch nicht fällig']
const ageCells = (s: Sums): string[] => [some(s.d30), some(s.d90), some(s.older), fmtEuro(s.due), some(s.notDue)]
const sumColumns = <R,>(labels: readonly string[], sums: (r: R) => string[]): ReportColumn<R>[] => labels.map((label, i) => ({ label, num: true as const, lines: (r: R) => [sums(r)[i] ?? NO_AMOUNT] }))

export type OpenItemsBlock = { key: string; title: string | null; tenants: ReportTable | null; items: ReportTable | null; credits: ReportTable | null; sum: string; notes: string[] }
export type OpenItemsView = {
  several: boolean
  // Falsch: nur Summen je Mieter (Kurzfassung), auf Schirm, Blatt und in der Datei
  withItems: boolean
  // Je Mieter die Summen; `due` null, wo Mietfuchs seine Miete nicht kennt
  people: (Person & { key: string; sums: Sums; due: number | null })[]
  items: OpenItem[]
  credits: Credit[]
  blocks: OpenItemsBlock[]
  // Nach Art und Alter, ab zwei Posten
  perKind: ReportTable | null
  // Ab zwei Objekten: je Objekt die Summen
  perProperty: ReportTable | null
  total: string
  // Was daneben offen ist und in keiner Zahl steckt
  beside: string | null
  hidden: string | null
  // #1297: Es kann mehr offen sein, weil Kaltmiete fehlt; in keiner Zahl enthalten
  gaps: (Person & { key: string; text: string })[]
  // Davon, was an keinem Posten steht: auf dem Schirm als Warnung, auf dem Blatt vor den Hinweisen
  warnings: { key: string; who: string; text: string }[]
  notes: string[]
  empty: boolean
}

const kindLabel = (kind: ItemKind): string => ITEM_KINDS.find((k) => k.id === kind)?.label ?? ''
const who = (r: Person, withProperty: boolean): string[] => [r.tenantName, r.unitName, withProperty ? r.propertyName : '', r.movedOut !== null ? `ausgezogen am ${fmtDate(r.movedOut)}` : '']
const personKey = (r: Pick<Person, 'propertyId' | 'tenancyId'>): string => `${r.propertyId}:${r.tenancyId}`
const OVERPAID_LABEL = 'Mehr Miete gezahlt als bis zum Mietende vereinbart'
const STALE = 'zu einer Forderung, die es nicht mehr gibt'

export function openItemsView(parts: readonly OpenItemsPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, today: string, withItems = true): OpenItemsView {
  const test = unitTest(filter)
  const byKind = stateTest(filter, 'item')
  const byAge = stateTest(filter, 'age')
  const year = Number(today.slice(0, 4))
  const accountSpec = ledgerTableSpec(year)
  const claimHints = hintParts(claimTableSpec(today))
  const list = parts.map((p) => {
    const kept = (tenancyId: string): boolean => { const facts = p.units.get(tenancyId); return !test || (facts !== undefined && test(facts)) }
    const ends = new Map(p.tenancies.map((t) => [t.id, t.end]))
    const planOf = (id: string | undefined): InstallmentPlanView | null => (id === undefined ? null : p.plans.find((x) => x.id === id) ?? null)
    // #1184: Ein vor dem Jahr Ausgezogener, dessen Rückstand ganz in Raten steht und nirgends überfällig ist, fehlt im
    // Mietkonto (`carriedOnly` führt nur Fälliges). Seine Vereinbarung ist trotzdem offen, also bekommt er hier eine Zeile.
    const inLedger = new Set([...p.ledger.rows, ...p.ledger.carriedOnly, ...p.ledger.settlementOnly].map((r) => r.tenancyId))
    const byPlan = new Map(p.plans.filter((x) => x.subject === 'arrears' && x.openCents > 0 && !inLedger.has(x.tenancyId)).map((x) => [x.tenancyId, { tenancyId: x.tenancyId, tenantName: x.tenantName, unitName: x.unitName, settlementYearCents: 0 }]))
    // Ohne Rückstand haben sie hier keine Zeile, nur ihren Hinweis (`gaps`)
    const late = new Set(ledgerArrears(p.ledger).map((a) => a.tenancyId))
    const account = ledgerTableRows({ ...p.ledger, rentGaps: (p.ledger.rentGaps ?? []).filter((g) => late.has(g.tenancyId)), settlementOnly: [...p.ledger.settlementOnly, ...byPlan.values()] }, { claims: p.settlements, currentYear: year, plans: [] })
    const person = (x: { tenancyId: string; tenantName: string; unitName: string }): Person => {
      const end = ends.get(x.tenancyId) ?? p.ledger.carriedOnly.find((c) => c.tenancyId === x.tenancyId)?.end ?? null
      return { propertyId: p.id, propertyName: p.name, tenancyId: x.tenancyId, tenantName: x.tenantName, unitName: x.unitName, movedOut: end !== null && end <= today ? end : null }
    }
    const item = (who: Person, id: string, kind: ItemKind, label: string, s: Slice, extra: readonly string[], from: string): OpenItem =>
      ({ ...who, ...(s.dueHint !== undefined ? { dueHint: s.dueHint } : {}), key: `${personKey(who)}:${id}`, kind, label, lines: [...s.lines, ...extra].filter((l) => l !== ''), dueOn: s.dueOn, openCents: s.openCents, from, age: s.age })

    const rent = account.flatMap((r): OpenItem[] => {
      const own = person(r)
      const plans = p.plans.filter((x) => x.subject === 'arrears' && x.tenancyId === r.tenancyId)
      const arrears = Math.max(0, r.arrearsCents ?? 0)
      const { months, planned } = withoutRates(arrears > 0 ? p.openMonths.get(r.tenancyId) ?? [] : [], plans, arrears)
      const items = monthRuns(months, today).map((run) => ({ ...(run.months.length > 1 ? { first: true as const } : {}), ...item(own, `miete:${run.months[0]}`, 'rent', `Miete ${monthSpanText(run.months)}`, { dueOn: run.dueOn, openCents: run.cents, lines: [], age: run.age }, [], `${run.months[0]}-01`) }))
      const inRates = [...planned.values()].reduce((a, c) => a + c, 0)
      // Die Monate ergeben den Rückstand; fehlen sie, steht er als eine Zeile da, statt zu verschwinden
      const missing = arrears - inRates - items.reduce((a, i) => a + i.openCents, 0)
      if (missing > 0) items.push(item(own, 'miete:alt', 'rent', 'Mietrückstand, Monate nicht bekannt', { dueOn: null, openCents: missing, lines: [], age: 'older' }, [], ''))
      // Der überfällige Teil gehört zum Rückstand, die übrigen Raten sind gestundet
      for (const plan of plans) rateSlices(plan, (planned.get(plan.id) ?? 0) + deferredCents(plan), planned.get(plan.id) ?? 0, null, today).forEach((s, i) => {
        const first = plan.months?.[0]?.month
        items.push(item(own, `rate:${plan.id}:${i}`, 'rent', plan.label, s, [], first !== undefined && s.age !== 'notDue' ? `${first}-01` : ''))
      })
      const deferred = deferredText({ deferredCents: (r.row?.months ?? []).reduce((a, m) => a + (m.deferredCents ?? 0), 0) })
      const [first, ...rest] = items
      return first ? [{ ...first, lines: [...first.lines, ...tenantHints(accountSpec, r).filter((n) => n !== `${deferred}.`)] }, ...rest] : []
    })
    const settlements = p.settlements.filter((c) => c.openCents > 0).flatMap((c): OpenItem[] => {
      const plan = planOf(c.installmentPlanId)
      const v = claimView(c)
      const extra = [v.result, v.paid ?? '', v.later ?? '']
      const { dueOn: payBy, due } = settlementDue(c.sentAt, p.deadlineDays, today)
      const own: Slice = unsent(c, today) || c.sentAt === null
        ? { dueOn: null, age: 'notDue', openCents: c.openCents, lines: [c.sentAt === null ? 'kein Versand eingetragen, deshalb noch nicht fällig' : `wird am ${fmtDate(c.sentAt)} versandt`] }
        : { dueOn: payBy, age: due ? ageOf(payBy, today) : 'notDue', openCents: c.openCents, lines: [`versandt am ${fmtDate(c.sentAt)}`], dueHint: 'Ende der Zahlungsfrist' }
      const parts = plan ? rateSlices(plan, c.openCents, c.installmentOverdueCents ?? 0, own, today) : [own]
      return parts.map((s, i) => item(person(c), `abrechnung:${c.key}:${i}`, 'settlement', c.label, s, i === 0 ? extra : [], c.periodTo))
    })
    const live = everyClaim(p.claims).filter((c) => !c.superseded)
    const claims = live.filter((c) => c.openCents > 0).flatMap((c): OpenItem[] => {
      const plan = planOf(c.installmentPlanId)
      const { dueOn, due } = tenantClaimDue(c.date, today)
      const own: Slice = { dueOn, age: dueOn === null ? 'older' : due ? ageOf(dueOn, today) : 'notDue', openCents: c.openCents, lines: [] }
      const parts = plan ? rateSlices(plan, c.openCents, c.installmentOverdueCents ?? 0, own, today) : [own]
      return parts.map((s, i) => ({ ...item(person(c), `forderung:${claimKey(c)}:${i}`, c.kind === 'arrears' ? 'otherRent' : 'claim', c.label, s, i === 0 ? claimHints(c) : [], c.dateUnreadable ? '' : c.date), ...(c.kind === 'arrears' && s.dueOn === c.date ? { ageHint: 'ab dem Tag des Stands, die Mieten können älter sein' } : {}) }))
    })
    const allItems = [...rent, ...settlements, ...claims]
    const allCredits: Credit[] = [
      // Vorausbezahlte Miete eines laufenden Vertrags ist kein Guthaben, das jemand zurückverlangt
      ...account.flatMap((r): Credit[] => { const own = person(r); const cents = r.row === null ? 0 : r.closingCents ?? 0; return own.movedOut !== null && cents > 0 && (r.arrearsCents ?? 0) <= 0 ? [{ ...own, key: `${personKey(own)}:miete`, kind: 'rent', label: OVERPAID_LABEL, lines: [], cents }] : [] }),
      // #1288: Wer in einem früheren Jahr auszog, hat im Mietkonto von heute keine Zeile
      ...(p.ledger.creditOnly ?? []).map((c): Credit => { const own = person(c); return { ...own, movedOut: c.end, key: `${personKey(own)}:miete`, kind: 'rent', label: OVERPAID_LABEL, lines: [creditYearsText(c)], cents: c.creditCents } }),
      ...p.settlements.filter((c) => c.openCents < 0).map((c): Credit => { const v = claimView(c); const own = person(c); return { ...own, key: `${personKey(own)}:abrechnung:${c.key}`, kind: 'settlement', label: c.label, lines: [v.result, v.paid ?? '', v.later ?? '', v.offset ?? '', unsent(c, today) ? 'noch nicht versandt' : ''].filter((l) => l !== ''), cents: -c.openCents } }),
      ...live.filter((c) => c.openCents < 0).map((c): Credit => { const own = person(c); return { ...own, key: `${personKey(own)}:forderung:${claimKey(c)}`, kind: c.kind === 'arrears' ? 'otherRent' : 'claim', label: c.label, lines: [claimRowView(c).badge.text], cents: -c.openCents } }),
    ]
    const started = p.tenancies.filter((t) => t.start <= today)
    // Nie eine Miete erfasst und auch kein Rückstand daraus (etwa verkauft, bevor Mietfuchs etwas führte): Dann ist nichts bekannt
    const blind = !p.rentRecorded && !p.rentElsewhere && rent.length === 0 && started.length > 0
    const rentState = (of: (tenancyId: string) => boolean): RentState => {
      // Ein geklärtes Konto eines früheren Mieters (auch mit Guthaben, #1288) sagt nichts darüber, was andere schulden
      const settled = new Set(account.filter((r) => r.row === null && (r.arrearsCents ?? r.closingCents) !== null).map((r) => r.tenancyId))
      const own = account.filter((r) => of(r.tenancyId) && !settled.has(r.tenancyId))
      if (rent.some((i) => of(i.tenancyId))) return 'known'
      if (started.length + account.length === 0) return p.tenancies.length === 0 ? 'none' : 'ahead'
      if (own.length === 0 && !started.some((t) => of(t.id))) return 'filtered'
      if (blind) return 'unknown'
      // Ohne Zeile im Mietkonto ist, wer früher auszog und nichts schuldet
      return own.some((r) => r.arrearsCents !== null) || started.filter((t) => of(t.id)).every((t) => settled.has(t.id)) || (own.length === 0 && !p.rentElsewhere) ? 'known' : 'unknown'
    }
    return {
      gaps: (p.ledger.rentGaps ?? []).filter((g) => kept(g.tenancyId)).map((g) => { const own = person(g); return { ...own, movedOut: g.end ?? own.movedOut, key: `${personKey(own)}:luecke`, text: possiblyMoreText(g) } }),
      p, blind, allItems, allCredits, whole: rentState(() => true), state: rentState(kept),
      items: allItems.filter((i) => kept(i.tenancyId) && (!byKind || byKind(i.kind)) && (!byAge || byAge(i.age))),
      // Ein Guthaben hat kein Alter: Wer danach filtert, fragt nur nach Offenem
      credits: allCredits.filter((c) => kept(c.tenancyId) && (!byKind || byKind(c.kind)) && !byAge),
      account: account.filter((r) => kept(r.tenancyId)),
      // #1395: Mietrückstände ohne lesbaren Tag zählen nicht mit, der Hinweis sagt es
      uncounted: everyClaim(p.claims).filter((c) => c.uncounted && kept(c.tenancyId)).map((c) => ({ ...person(c), key: `${claimKey(c)}:ohneTag`, text: `${c.label}, ${fmtEuro(c.amountCents)}. ${unreadableClaimText(c) ?? ''}` })),
      stale: p.claims.stale.filter((s) => kept(s.tenancyId)),
      awaited: p.ledger.rows.filter((r) => kept(r.tenancyId)).map((r) => r.months.filter((m) => isAwaited(m, p.ledger.asOf ?? today)).reduce((a, m) => a + m.sollCents - m.paidCents - (m.deferredCents ?? 0), 0)).filter((c) => c > 0),
    }
  })
  // „Alle Objekte“ nimmt archivierte mit; ohne Offenes stehen sie nur als Name da. „Nichts mehr offen“ gilt nur, wo Mietfuchs die Mieten
  // kennt: Ein Objekt mit anderem Programm oder ohne je erfasste Miete bleibt in der Tabelle, mit Strich
  const quiet = (x: (typeof list)[number]): boolean => several && x.p.archivedOn !== null && x.uncounted.length === 0 && x.allItems.length + x.allCredits.length === 0 && x.whole !== 'unknown' && !x.p.rentElsewhere
  const shown = list.filter((x) => !quiet(x))
  // Der Mieter mit dem höchsten fälligen Betrag zuerst, seine Posten beieinander, der älteste zuerst
  const sorted = (items: readonly OpenItem[]): OpenItem[] => {
    const total = new Map<string, number>()
    for (const i of items) total.set(personKey(i), (total.get(personKey(i)) ?? 0) + (i.age === 'notDue' ? 0 : i.openCents))
    const day = (i: OpenItem): string => (i.dueOn ?? (i.age === 'older' ? '' : '9999'))
    return [...items].sort((a, b) => (total.get(personKey(b)) ?? 0) - (total.get(personKey(a)) ?? 0) || (personKey(a) < personKey(b) ? -1 : personKey(a) > personKey(b) ? 1 : 0) || (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0))
  }
  const items = sorted(shown.flatMap((x) => x.items))
  const credits = shown.flatMap((x) => x.credits)
  const all = sumsOf(items, credits)
  const tenants = (own: readonly Pick<Person, 'propertyId' | 'tenancyId'>[]): number => new Set(own.map(personKey)).size
  const itemColumns = (withProperty: boolean): ReportColumn<OpenItem>[] => [
    { label: 'Mieter', lines: (i) => who(i, withProperty), tenants: tenantIn(0) },
    { label: 'Wofür', lines: (i) => [i.label, ...(i.kind === 'rent' ? [] : [i.kind === 'settlement' ? 'Nachzahlung' : kindLabel(i.kind)]), ...i.lines] },
    { label: 'Fällig am', lines: (i) => [i.dueOn === null ? NO_AMOUNT : `${i.first ? 'ab ' : ''}${fmtDate(i.dueOn)}`, i.dueHint ?? ''] },
    { label: 'Alter', lines: (i) => [ageText(i, today), i.ageHint ?? ''] },
    { label: 'Offen', num: true, lines: (i) => [fmtEuro(i.openCents)] },
  ]
  const creditColumns = (withProperty: boolean): ReportColumn<Credit>[] => [
    { label: 'Mieter', lines: (c) => who(c, withProperty), tenants: tenantIn(0) }, { label: 'Woraus', lines: (c) => [c.label, ...c.lines] }, { label: 'Guthaben', num: true, lines: (c) => [fmtEuro(c.cents)] },
  ]
  const withRent = !byKind || byKind('rent')
  const stateOf = new Map(shown.map((x) => [x.p.id, x.state]))
  // Wo Mietfuchs die Miete nicht kennt und auch sonst nichts fällig ist, wäre 0,00 € geraten
  const isOpenKnown = (state: RentState | undefined): boolean => state === 'known' || (state === 'unknown' && !withRent)
  const cellsOf = (s: Sums, known: boolean): string[] => [...(s.due === 0 && !known ? [...Array.from({ length: 4 }, () => NO_AMOUNT), some(s.notDue)] : ageCells(s)), some(s.credit)]
  const WITH_CREDIT = [...AGE_COLUMNS, 'Guthaben']
  const peopleOf = (own: readonly OpenItem[], owed: readonly Credit[]): OpenItemsView['people'] => [...new Map([...own, ...owed].map((x): [string, Person] => [personKey(x), x])).entries()].map(([key, x]) => {
    const sums = sumsOf(own.filter((i) => personKey(i) === key), owed.filter((c) => personKey(c) === key))
    const { propertyId, propertyName, tenancyId, tenantName, unitName, movedOut } = x
    return { propertyId, propertyName, tenancyId, tenantName, unitName, movedOut, key, sums, due: sums.due > 0 || isOpenKnown(stateOf.get(propertyId)) ? sums.due : null }
  })
  const block = (key: string, title: string | null, own: readonly OpenItem[], owed: readonly Credit[], accounts: readonly LedgerTableRow[], withProperty: boolean, known: boolean): OpenItemsBlock => {
    const at = title === null ? '' : `: ${title}`
    const people = peopleOf(own, withItems ? [] : owed)
    return {
      key, title, sum: sumsLine(sumsOf(own, owed), known ? undefined : 'Miete nicht bekannt'),
      tenants: !withItems || (people.length > 1 && own.length > people.length)
        ? reportTable(`Je Mieter${at}`, [{ label: 'Mieter', lines: (x: OpenItemsView['people'][number]) => who(x, withProperty), tenants: tenantIn(0) }, ...sumColumns(withItems ? AGE_COLUMNS : WITH_CREDIT, (x: OpenItemsView['people'][number]) => cellsOf(x.sums, x.due !== null))], people, (x) => x.key) : null,
      items: withItems && own.length > 0 ? reportTable(`${OPEN_ITEMS_TITLE}${at}`, itemColumns(withProperty), own, (i) => i.key) : null,
      credits: withItems && owed.length > 0 ? reportTable(`${CREDITS_TITLE}${at}`, creditColumns(withProperty), owed, (c) => c.key) : null,
      notes: [...(accountSpec.footnotes?.(accounts.filter((a) => own.some((i) => i.kind === 'rent' && i.tenancyId === a.tenancyId))) ?? [])],
    }
  }
  const accounts = shown.flatMap((x) => x.account)
  const unknown = withRent ? shown.filter((x) => x.state === 'unknown') : []
  const blocks = several && grouping === 'property'
    ? shown.filter((x) => x.items.length + x.credits.length > 0).map((x) => block(x.p.id, x.p.name, sorted(x.items), x.credits, x.account, false, isOpenKnown(x.state) || x.state === 'filtered'))
    : grouping === 'kind'
      ? ITEM_KINDS.flatMap((k) => { const own = items.filter((i) => i.kind === k.id); const owed = credits.filter((c) => c.kind === k.id); return own.length + owed.length > 0 ? [block(k.id, k.label, own, owed, accounts, several, k.id !== 'rent' || unknown.length === 0)] : [] })
      : items.length + credits.length > 0 ? [block('alle', null, items, credits, accounts, several, unknown.length === 0)] : []
  // Über alle Objekte, auch die nur als Name genannten
  const names = (pick: (x: (typeof list)[number]) => boolean): string[] => list.filter(pick).map((x) => x.p.name)
  const never = names((x) => !x.p.rentRecorded && x.items.some((i) => i.kind === 'rent'))
  const missing = names((x) => x.p.rentRecorded && x.p.rentMissing && x.items.some((i) => i.kind === 'rent'))
  const unsure = withRent ? names((x) => x.blind && x.state === 'unknown') : []
  const away = withRent ? names((x) => x.p.rentElsewhere) : []
  const sold = withRent ? names((x) => x.account.some((r) => r.row?.rentTransfer !== undefined)) : []
  const awaited = withRent ? shown.flatMap((x) => x.awaited) : []
  const stale = !byKind || byKind('claim') ? loosePaymentsText(shown.flatMap((x) => x.stale), STALE) : null
  const noDispatch = shown.flatMap((x) => x.items).filter((i) => i.kind === 'settlement' && i.dueOn === null && i.age === 'notDue')
  const old = items.some((i) => i.kind === 'rent' && i.from !== '' && i.from < `${year - 3}-01-01`)
  const spans = (own: readonly OpenItem[]) => own.filter((i) => i.kind === 'rent' && i.from !== '').map((i) => ({ label: '', from: i.from, to: i.from }))
  const gaps = withRent && !byAge ? shown.flatMap((x) => x.gaps) : []
  // Wer mit Miete in der Liste steht, trägt den Hinweis an seinem Posten; in der Kurzfassung stehen alle hier
  const uncounted = !byKind || byKind('otherRent') ? shown.flatMap((x) => x.uncounted) : []
  const warnings = [...gaps.filter((g) => !withItems || !items.some((i) => i.kind === 'rent' && personKey(i) === personKey(g))), ...uncounted]
    .map((g) => ({ key: g.key, who: who(g, several).filter((t) => t !== '').join(', '), text: g.text }))
  const notes = [
    ...(awaited.length > 0 ? [`Miete, die schon fällig ist, deren Eingang aber noch erwartet wird, steht nicht in der Liste: ${fmtEuro(awaited.reduce((a, c) => a + c, 0))} bei ${awaited.length} ${awaited.length === 1 ? 'Mieter' : 'Mietern'}.`] : []),
    ...(noDispatch.length > 0 ? [`Bei ${noDispatch.length === 1 ? 'einer Nachzahlung' : `${noDispatch.length} Nachzahlungen`} ist die Abrechnung nicht als versandt eingetragen; ${noDispatch.length === 1 ? 'sie zählt' : 'sie zählen'} als noch nicht fällig. Den Tag des Versands tragen Sie auf der Seite „Abrechnung“ ein.`] : []),
    ...(away.length > 0 ? [elsewhereArrearsNote(several ? [namesText(away)] : [])] : []),
    ...(sold.length > 0 ? [rentTransferNote(several ? [namesText(sold)] : [])] : []),
    ...(never.length > 0 ? [neverRecordedNote(several ? never : [])] : []),
    ...(missing.length > 0 ? [rentMissingNote(several ? missing : [], year, true)] : []),
    ...(unsure.length > 0 ? [unknownArrearsNote(several ? unsure : [])] : []),
    ...(stale !== null ? [`${stale}, in keiner Zahl enthalten.`] : []),
    ...(old ? ['Mietforderungen verjähren drei Jahre nach Ende des Jahres, in dem sie fällig waren (§§ 195, 199 BGB). Mietfuchs prüft das für die Monate im Mietkonto nicht.'] : []),
    ...(several ? ownershipSummary('Mieten', shown.map((x) => ({ name: x.p.name, ownedFrom: x.p.ownedFrom, spans: spans(x.items) })), true) : shown.flatMap((x) => ownershipNotes('Mieten', x.p.ownedFrom, spans(x.items)))),
    ...archivedNotes(shown.map((x) => ({ ...x.p, unknown: x.allItems.length + x.allCredits.length === 0 && x.whole === 'unknown' })), list.filter(quiet).map((x) => x.p), several),
  ]
  const left = {
    items: shown.flatMap((x) => { const own = new Set(x.items); return x.allItems.filter((i) => !own.has(i)) }),
    credits: shown.flatMap((x) => { const own = new Set(x.credits); return x.allCredits.filter((c) => !own.has(c)) }),
  }
  const leftCount = left.items.length + left.credits.length
  const via = withRent && !byAge ? accounts.filter((r) => (r.notDemandableCents ?? 0) > 0) : []
  const due = items.filter((i) => i.age !== 'notDue')
  const isKnown = shown.some((x) => x.state === 'known')
  const nobody = shown.length > 0 && shown.every((x) => x.state === 'none' || x.state === 'ahead')
  const nothing = nobody ? (several ? 'In diesen Objekten gibt es kein laufendes Mietverhältnis.' : shown[0]?.state === 'none' ? 'Dieses Objekt hat kein Mietverhältnis.' : 'In diesem Objekt hat noch kein Mietverhältnis begonnen.')
    : unknown.length > 0 && isKnown ? 'Soweit Mietfuchs es weiß, hat kein Mieter etwas offen, das fällig ist.' : gaps.length > 0 ? 'Nach dem Mietkonto hat kein Mieter etwas offen, das fällig ist; es kann aber mehr offen sein.' : unknown.length > 0 ? '' : 'Kein Mieter hat etwas offen, das fällig ist.'
  return {
    several, withItems, people: peopleOf(items, credits), items, credits, blocks, gaps, warnings, notes, empty: items.length + credits.length + gaps.length === 0,
    total: [due.length > 0 ? `Fällig und offen: ${fmtEuro(all.due)} bei ${tenants(due) === 1 ? 'einem Mieter' : `${tenants(due)} Mietern`}.` : nothing, unknown.length > 0 && !isKnown ? 'Ob Miete offen ist, weiß Mietfuchs hier nicht.' : ''].filter((t) => t !== '').join(' '),
    beside: [
      all.notDue > 0 ? `Noch nicht fällig: ${fmtEuro(all.notDue)}.` : '', all.credit > 0 ? `Guthaben der Mieter, nicht verrechnet: ${fmtEuro(all.credit)}.` : '',
      via.length > 0 ? `Nicht enthalten, weil nur noch über die Abrechnung einforderbar: ${fmtEuro(via.reduce((a, r) => a + (r.notDemandableCents ?? 0), 0))} Vorauszahlungen (${namesText(via.map((r) => r.tenantName))}).` : '',
    ].filter((t) => t !== '').join(' ') || null,
    hidden: leftCount > 0 ? `Nicht enthalten: ${leftCount} Posten (${sumsLine(sumsOf(left.items, left.credits), null).replace('Fällig', 'fällig')}).` : null,
    perKind: items.length < 2 ? null : reportTable('Nach Art und Alter', [{ label: 'Art', lines: (k: ItemKind) => [kindLabel(k)] }, ...sumColumns(AGE_COLUMNS, (k: ItemKind) => ageCells(sumsOf(items.filter((i) => i.kind === k))))],
      ITEM_KINDS.map((k) => k.id).filter((k) => items.some((i) => i.kind === k)), (k) => k, [['Zusammen'], ...ageCells(all).map((c) => [c])]),
    perProperty: !several ? null : reportTable('Summe je Objekt', [
      { label: 'Objekt', lines: (x: (typeof list)[number]) => [x.p.name, x.p.archivedOn !== null ? 'archiviert' : '', x.state === 'unknown' && !withRent ? '' : RENT_STATE_TEXT[x.state]] },
      ...sumColumns(WITH_CREDIT, (x: (typeof list)[number]) => cellsOf(sumsOf(x.items, x.credits), isOpenKnown(x.state))),
    ], shown, (x) => x.p.id, [
      [overallLabel(shown.length), unknown.length > 0 ? `ohne die Mieten von ${unknown.length} ${unknown.length === 1 ? 'Objekt' : 'Objekten'}` : ''].filter((l) => l !== ''),
      ...cellsOf(all, shown.some((x) => isOpenKnown(x.state))).map((c) => [c]),
    ]),
  }
}

// Je Posten eine Zeile. Guthaben haben ihre eigene Spalte, damit eine Summe sie nicht verrechnet.
type CsvRow = Person & { key: string; kind: ItemKind; label: string; dueOn: string | null; age: string | null; openCents: number | null; creditCents: number | null; hint: string }
export function openItemsCsv(v: Pick<OpenItemsView, 'items' | 'credits' | 'gaps' | 'people' | 'several' | 'withItems'>): string {
  if (!v.withItems) return peopleCsv(v)
  const rows: CsvRow[] = [
    ...v.items.map((i): CsvRow => ({ ...i, age: ITEM_AGES.find((a) => a.id === i.age)?.label ?? null, creditCents: null, hint: hintText([...i.lines, i.dueHint !== undefined ? `fällig: ${i.dueHint}` : '', i.ageHint !== undefined ? `Alter ${i.ageHint}` : '']) })),
    ...v.credits.map((c): CsvRow => ({ ...c, dueOn: null, age: null, openCents: null, creditCents: c.cents, hint: hintText(c.lines) })),
    // Wer im Rückstand ist, trägt den Hinweis schon an seinem Posten
    ...v.gaps.filter((g) => !v.items.some((i) => i.kind === 'rent' && personKey(i) === personKey(g))).map((g): CsvRow => ({ ...g, kind: 'rent', label: 'Möglicherweise offen, Kaltmiete fehlt', dueOn: null, age: null, openCents: null, creditCents: null, hint: g.text })),
  ]
  const spec: TableSpec<CsvRow> = {
    key: (r) => r.key, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: CsvRow) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'movedOut', label: 'Ausgezogen am', value: (r) => r.movedOut, format: 'date' },
      { id: 'kind', label: 'Art', value: (r) => kindLabel(r.kind) },
      { id: 'label', label: 'Wofür', value: (r) => r.label },
      { id: 'due', label: 'Fällig am', value: (r) => r.dueOn, format: 'date' },
      { id: 'age', label: 'Alter', value: (r) => r.age },
      { id: 'open', label: 'Offen', value: (r) => r.openCents, format: 'cents' },
      { id: 'credit', label: 'Guthaben des Mieters', value: (r) => r.creditCents, format: 'cents' },
      { id: 'hint', label: 'Hinweis', value: (r) => r.hint || null },
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

// Die Kurzfassung: je Mieter eine Zeile
function peopleCsv(v: Pick<OpenItemsView, 'people' | 'gaps' | 'several'>): string {
  type Row = OpenItemsView['people'][number]
  const gapOf = new Map(v.gaps.map((g) => [personKey(g), g.text]))
  const rows: Row[] = [...v.people, ...v.gaps.filter((g) => !v.people.some((p) => personKey(p) === personKey(g))).map((g): Row => ({ ...g, sums: sumsOf([]), due: null }))]
  const cents = (id: string, label: string, of: (r: Row) => number | null) => ({ id, label, value: of, format: 'cents' as const })
  const spec: TableSpec<Row> = {
    key: (r) => r.key, text: (r) => r.tenantName,
    columns: [
      ...(v.several ? [{ id: 'property', label: 'Objekt', value: (r: Row) => r.propertyName }] : []),
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName },
      { id: 'movedOut', label: 'Ausgezogen am', value: (r) => r.movedOut, format: 'date' },
      ...ITEM_AGES.filter((a) => a.id !== 'notDue').map((a) => cents(a.id, a.short, (r) => r.sums[a.id] || null)),
      cents('due', 'Fällig zusammen', (r) => r.due), cents('notDue', 'Noch nicht fällig', (r) => r.sums.notDue || null), cents('credit', 'Guthaben des Mieters', (r) => r.sums.credit || null),
      ...(v.gaps.length > 0 ? [{ id: 'hint', label: 'Hinweis', value: (r: Row) => gapOf.get(personKey(r)) ?? null }] : []),
    ],
  }
  return listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })
}

export function openItemsPrint(v: OpenItemsView, facts: PrintList['facts']): PrintList {
  return {
    title: OPEN_ITEMS_TITLE, facts: v.withItems ? facts : [...facts, { label: 'Umfang', value: 'nur Summen je Mieter, ohne einzelne Posten' }], columns: [], rows: [],
    sections: [
      ...(v.perKind ? [printTable(v.perKind, 'Nach Art und Alter')] : []),
      ...(v.perProperty ? [printTable(v.perProperty, 'Summe je Objekt')] : []),
      ...v.blocks.flatMap((b) => {
        const under = b.title === null ? b.notes : [`${b.sum}.`, ...b.notes]
        const tables = [b.tenants, b.items, b.credits].filter((t): t is ReportTable => t !== null)
        return tables.map((t, i) => printTable(t, t.label, i === 0 ? under : []))
      }),
    ],
    total: [v.total, ...(v.beside !== null ? [v.beside] : [])].join(' '), notes: [...(v.hidden !== null ? [v.hidden] : []), ...v.warnings.map((w) => `${w.who}: ${w.text}`), ...v.notes, OPEN_ITEMS_NOTE, CREDITS_NOTE],
  }
}
