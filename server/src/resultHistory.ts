// Ergebnisse der Abrechnungen über die Jahre (#1109, Seite „Auswertungen“, Entwurf
// docs/superpowers/specs/2026-12-21-auswertungen-design.md): je Objekt, Mietverhältnis und Abrechnungszeitraum das Ergebnis,
// Betriebs- und Heizkosten getrennt, je Zeitraum die Summen und die Deckung der Kosten durch die Vorauszahlungen.
//
// **Keine zweite Rechnung.** Je Zeitraum nimmt die Auswertung den Teil der Übersicht „Ergebnis je Mieter“
// (`overviewPartFor` in index.ts, dieselbe Stelle wie `GET /api/settlement-overview`): abgeschlossen aus dem eingefrorenen
// Stand (`frozenOverviewOf`), offen gerechnet wie die Seite Abrechnung. Hier wird nur zusammengezählt, was die Zeilen eines
// Mieters tragen, nach derselben Regel wie die Summen der Übersicht (`sumsOf`: ohne Ergebnis zählt nicht). Gleichheit je
// Zelle: api-ergebnisse-verlauf.test.ts.
//
// **Welche Zeiträume**: die mit einer Kostenposition (eine Heizposition im Zeitraum, in dem ihre Heizperiode endet,
// `settlementKeyOf`, wie die Abrechnung sie einsammelt) oder einem Abschluss, die spätestens heute beginnen; ein Zeitraum,
// dessen Teil keine Zeile und keinen Satz trägt, fehlt. Nicht der Beginn eines Mietverhältnisses: Ein Mietverhältnis seit 1985
// kostete sonst 40 Abrechnungen (Durchsicht #1100, S1).
import type { BillingPeriod, PeriodKey, PeriodRules, PrepaymentEntry } from '../../shared/types.ts'
import type { OverviewPart, OverviewSettledRow } from '../../shared/tenantOverview.ts'
import { parsePeriodKey, periodOfKey, rulesOf } from '../../shared/period.ts'
import { settlementKeyOf, type PlantWay } from '../../shared/heatingPeriod.ts'
import { rateAtMonth } from '../../shared/monthRate.ts'
import { isNonResidential, kindAt, type KindUnit } from '../../shared/unitKind.ts'
import {
  RESULT_HISTORY_CSV_HEADER, coverageOf, coverageText, periodStand,
  type ResultHistoryCell, type ResultHistoryNotice, type ResultHistoryPeriod, type ResultHistoryReport, type ResultHistoryTenant,
} from '../../shared/resultHistory.ts'
import { euro, textField } from './taxReceipts.ts'

export type ResultHistoryInput = {
  property: { id: string; name: string; periodRules?: PeriodRules }
  // Die Kostenpositionen des Objekts und die Heizanlagen mit ihrem Rhythmus (für den Zeitraum einer Heizposition)
  costItems: readonly { period: string; heatingPlantId?: string | null }[]
  plants: readonly (PlantWay & { id: string })[]
  // Die Abschlüsse des Objekts
  closed: readonly { period: string }[]
  // Für die monatliche Vorauszahlung: die Staffeln der Mietverhältnisse (heute), für die Art der Einheit ihre Wohnung
  tenancies: readonly { id: string; unitId: string; prepayments: readonly PrepaymentEntry[]; heatingPrepayments?: readonly PrepaymentEntry[] | undefined }[]
  // Die Einheiten des Objekts mit ihrer Art (shared/unitKind.ts): Gewerbe, Stellplatz und Lager sind kein Wohnraum
  units: readonly (KindUnit & { id: string })[]
  today: string
  // Der Teil der Übersicht „Ergebnis je Mieter“ für einen Zeitraum des Objekts
  partOf: (period: BillingPeriod) => Promise<OverviewPart>
}

// Wie `sumsOf` der Übersicht: Diese Zeilen haben kein Ergebnis und zählen nicht.
const hasResult = (r: Pick<OverviewSettledRow, 'caveat'>): boolean => r.caveat !== 'running' && r.caveat !== 'noCosts' && r.caveat !== 'undistributed'

export function periodKeysOf(input: Pick<ResultHistoryInput, 'property' | 'costItems' | 'plants' | 'closed'>): PeriodKey[] {
  const rules = rulesOf(input.property)
  const fromCosts = input.costItems.flatMap((c) => {
    const period = parsePeriodKey(c.period)
    return period ? [settlementKeyOf({ period, heatingPlantId: c.heatingPlantId ?? null }, rules, input.plants).key] : []
  })
  return [...new Set<string>([...fromCosts, ...input.closed.map((c) => c.period)])].flatMap((k): PeriodKey[] => { const key = parsePeriodKey(k); return key ? [key] : [] }).sort()
}

// Die Rate beider Staffeln im Monat; ohne eine Stufe bis dahin `null`
function monthlyOf(t: ResultHistoryInput['tenancies'][number] | undefined, month: string): number | null {
  if (!t) return null
  const schedules = [t.prepayments, t.heatingPrepayments ?? []].filter((s) => s.some((e) => e.from <= month))
  return schedules.length === 0 ? null : schedules.reduce((sum, s) => sum + rateAtMonth(s, month), 0)
}

const sumOrNull = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0))

function cellOf(part: OverviewPart, tenancyId: string, tenancy: ResultHistoryInput['tenancies'][number] | undefined): ResultHistoryCell | null {
  const rows = part.rows.filter((r) => r.tenancyId === tenancyId)
  if (rows.length === 0) return null
  const settled = rows.flatMap((r) => (r.settled ? [r] : []))
  const unsettled = rows.find((r) => !r.settled)
  const counted = settled.filter(hasResult)
  const balanceCents = sumOrNull(counted.map((r) => r.balanceCents))
  const lastMonth = settled.map((r) => r.periodTo.slice(0, 7)).sort().at(-1) ?? part.period?.to.slice(0, 7) ?? ''
  // Durchsicht S3: abgeschlossen die bisherige Rate des eingefrorenen Briefs, wenn jede Zeile sie trägt (die Staffel von
  // heute kann seitdem geändert sein); sonst die heutige Staffel, als solche benannt.
  const fromLetters = settled.length > 0 && settled.every((r) => r.state.kind !== 'draft' && r.beforeMonthlyCents !== null)
    ? settled.reduce((sum, r) => sum + (r.beforeMonthlyCents ?? 0), 0) : null
  const today = fromLetters === null ? monthlyOf(tenancy, lastMonth) : null
  const monthlyPrepaymentCents = fromLetters ?? today
  return {
    entries: settled.map((r) => ({
      kind: r.kind, plantName: r.plantName, periodLabel: r.periodLabel, state: r.state, caveat: r.caveat, costsCents: r.costsCents, prepaymentCents: r.prepaymentCents, balanceCents: r.balanceCents,
      adjustment: r.adjustment, beforeMonthlyCents: r.beforeMonthlyCents,
    })),
    unsettled: unsettled && !unsettled.settled ? { reasonCode: unsettled.reasonCode, reason: unsettled.reason } : null,
    operatingCents: sumOrNull(counted.filter((r) => r.kind === 'operating').map((r) => r.balanceCents)),
    heatingCents: sumOrNull(counted.filter((r) => r.kind === 'heating').map((r) => r.balanceCents)),
    balanceCents,
    costsCents: sumOrNull(counted.map((r) => r.costsCents)),
    prepaymentCents: sumOrNull(counted.map((r) => r.prepaymentCents)),
    monthlyPrepaymentCents,
    monthlySource: fromLetters !== null ? 'letter' : today !== null ? 'today' : null,
    aboveMonthly: balanceCents !== null && balanceCents < 0 && monthlyPrepaymentCents !== null && monthlyPrepaymentCents > 0 && -balanceCents > monthlyPrepaymentCents,
  }
}

// Der Tag nach `day` (JJJJ-MM-TT), in UTC
const dayAfter = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

// Der Hinweis zur Vorauszahlung (Durchsicht #1109, S1, S2, C1, C2): nur abgeschlossene Zeiträume mit Ergebnis zählen, denn
// § 560 Abs. 4 BGB knüpft an eine Abrechnung an. Die Folge endet im jüngsten solchen Zeitraum des Mieters, und dieser hat
// keine Anpassung angekündigt; sie umfasst mindestens zwei lückenlos aufeinanderfolgende Zeiträume (der nächste beginnt am
// Tag nach dem Ende des vorigen), jeder mit einer Nachzahlung über der Monatsrate. Gewerbe, Stellplatz und Lager am Ende des
// jüngsten Zeitraums: nur die Tatsache, ohne Norm.
function noticeOf(cells: readonly (ResultHistoryCell | null)[], periods: readonly ResultHistoryPeriod[], nonResidentialAt: (day: string) => boolean): ResultHistoryNotice | null {
  const closed = cells.flatMap((c, i) => {
    const p = periods[i]
    return c && p && !p.provisional && c.balanceCents !== null ? [{ c, p }] : []
  })
  const last = closed.at(-1)
  if (!last || !last.c.aboveMonthly || last.c.entries.some((e) => e.adjustment === 'announced')) return null
  const run = [last]
  for (let i = closed.length - 2; i >= 0; i--) {
    const prev = closed[i]
    const next = run[0]
    if (!prev || !next || !prev.c.aboveMonthly || dayAfter(prev.p.to) !== next.p.from) break
    run.unshift(prev)
  }
  if (run.length < 2) return null
  return {
    fromKey: run[0]?.p.key ?? '', toKey: last.p.key, labels: run.map((x) => x.p.label),
    basis: nonResidentialAt(last.p.to) ? 'contract' : 'law', todaysSchedule: run.some((x) => x.c.monthlySource === 'today'),
  }
}

export async function resultHistoryReport(input: ResultHistoryInput): Promise<ResultHistoryReport> {
  const rules = rulesOf(input.property)
  const parts: { period: BillingPeriod; part: OverviewPart }[] = []
  for (const key of periodKeysOf(input)) {
    const period = periodOfKey(rules, key)
    if (!period || period.from > input.today) continue
    const part = await input.partOf(period)
    if (part.rows.length === 0 && part.problems.length === 0) continue
    parts.push({ period, part })
  }
  const periods: ResultHistoryPeriod[] = parts.map(({ period, part }) => ({
    key: period.key, label: part.period?.label ?? period.key, from: period.from, to: period.to, state: part.state,
    provisional: part.state.kind === 'draft', running: part.state.kind === 'draft' && period.to >= input.today,
    sums: part.sums, coverageTenths: coverageOf(part.sums.total.prepaymentCents, part.sums.total.costsCents), problems: part.problems,
  }))
  // Mietverhältnisse in der Reihenfolge ihres ersten Auftretens; Name und Wohnung aus dem jüngsten Zeitraum
  const names = new Map<string, { tenantName: string; unitName: string }>()
  for (const { part } of parts) for (const r of part.rows) names.set(r.tenancyId, { tenantName: r.tenantName, unitName: r.unitName })
  const byId = new Map(input.tenancies.map((t) => [t.id, t]))
  const units = new Map(input.units.map((u) => [u.id, u]))
  const tenants: ResultHistoryTenant[] = [...names].map(([tenancyId, name]) => {
    const cells = parts.map(({ part }) => cellOf(part, tenancyId, byId.get(tenancyId)))
    const unit = units.get(byId.get(tenancyId)?.unitId ?? '')
    const parent = unit?.parentUnitId ? units.get(unit.parentUnitId) : undefined
    return { tenancyId, ...name, cells, notice: noticeOf(cells, periods, (day) => (unit ? isNonResidential(kindAt(unit, day, parent)) : false)) }
  })
  return { propertyId: input.property.id, propertyName: input.property.name, today: input.today, periods, tenants }
}

// ---------- CSV ----------

const day = (iso: string): string => iso.split('-').reverse().join('.')
const money = (cents: number | null): string => (cents === null ? '' : euro(cents))


// Der Hinweis einer Zelle: ohne Abrechnung, ohne Ergebnis, Fehler, Nachzahlung über einer Monatsrate
export function cellNotes(c: ResultHistoryCell): string[] {
  const notes: string[] = []
  if (c.unsettled) notes.push(`ohne Abrechnung: ${c.unsettled.reason}`)
  for (const e of c.entries) {
    const what = e.kind === 'heating' ? `Heizkosten${e.plantName ? ` ${e.plantName}` : ''}` : 'Betriebskosten'
    if (e.caveat === 'running') notes.push(`${what}: ${e.kind === 'heating' ? 'Heizperiode' : 'Zeitraum'} läuft noch`)
    if (e.caveat === 'noCosts') notes.push(`${what}: noch keine Kosten erfasst`)
    if (e.caveat === 'undistributed') notes.push(`${what}: Kosten noch nicht verteilt`)
    if (e.caveat === 'errors') notes.push(`${what}: Abrechnung enthält noch Fehler, Ergebnis vorläufig`)
  }
  if (c.aboveMonthly) notes.push(`Nachzahlung über einer monatlichen Vorauszahlung${c.monthlySource === 'today' ? ' (laut heutiger Staffel)' : ''}`)
  return notes
}

// BOM, Semikolon, CRLF, deutsche Beträge, Textfelder gegen Formeln entschärft. Je Zeitraum eine Zeile je Mietverhältnis der
// Übersicht, dann die Summe des Zeitraums mit der Deckung. Ergebnis mit dem Vorzeichen der Abrechnung (positiv Guthaben).
export function resultHistoryCsv(r: ResultHistoryReport): string {
  const lines = [RESULT_HISTORY_CSV_HEADER]
  r.periods.forEach((p, i) => {
    const head = [textField(p.label), day(p.from), day(p.to), periodStand(p)]
    for (const t of r.tenants) {
      const c = t.cells[i]
      if (!c) continue
      lines.push([
        ...head, textField(t.tenancyId), textField(t.tenantName), textField(t.unitName), money(c.costsCents), money(c.prepaymentCents),
        money(c.operatingCents), money(c.heatingCents), money(c.balanceCents), money(c.unsettled ? null : c.monthlyPrepaymentCents), '', textField(cellNotes(c).join('; ')),
      ].join(';'))
    }
    const s = p.sums
    lines.push([
      ...head, '', 'Summe', '', money(s.total.costsCents), money(s.total.prepaymentCents), money(s.operating.count > 0 ? s.operating.balanceCents : null),
      money(s.heating.count > 0 ? s.heating.balanceCents : null), money(s.total.balanceCents), '', coverageText(p.coverageTenths).replace(/ %$/, ''), textField(p.problems.join(' ')),
    ].join(';'))
  })
  return `\ufeff${lines.join('\r\n')}\r\n`
}
