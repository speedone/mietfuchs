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
  // Für die monatliche Vorauszahlung: die Staffeln der Mietverhältnisse
  tenancies: readonly { id: string; prepayments: readonly PrepaymentEntry[]; heatingPrepayments?: readonly PrepaymentEntry[] | undefined }[]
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
  const monthlyPrepaymentCents = monthlyOf(tenancy, lastMonth)
  return {
    entries: settled.map((r) => ({ kind: r.kind, plantName: r.plantName, periodLabel: r.periodLabel, state: r.state, caveat: r.caveat, costsCents: r.costsCents, prepaymentCents: r.prepaymentCents, balanceCents: r.balanceCents })),
    unsettled: unsettled && !unsettled.settled ? { reasonCode: unsettled.reasonCode, reason: unsettled.reason } : null,
    operatingCents: sumOrNull(counted.filter((r) => r.kind === 'operating').map((r) => r.balanceCents)),
    heatingCents: sumOrNull(counted.filter((r) => r.kind === 'heating').map((r) => r.balanceCents)),
    balanceCents,
    costsCents: sumOrNull(counted.map((r) => r.costsCents)),
    prepaymentCents: sumOrNull(counted.map((r) => r.prepaymentCents)),
    monthlyPrepaymentCents,
    aboveMonthly: balanceCents !== null && balanceCents < 0 && monthlyPrepaymentCents !== null && monthlyPrepaymentCents > 0 && -balanceCents > monthlyPrepaymentCents,
  }
}

// Die jüngste Folge von mindestens zwei Zeiträumen hintereinander mit einer Nachzahlung über einer Monatsrate
function noticeOf(cells: readonly (ResultHistoryCell | null)[], periods: readonly ResultHistoryPeriod[]): ResultHistoryNotice | null {
  let found: ResultHistoryNotice | null = null
  let run: number[] = []
  const close = () => {
    if (run.length >= 2) {
      const picked = run.map((i) => periods[i]).flatMap((p) => (p ? [p] : []))
      found = { fromKey: picked[0]?.key ?? '', toKey: picked.at(-1)?.key ?? '', labels: picked.map((p) => p.label) }
    }
    run = []
  }
  cells.forEach((c, i) => {
    if (c?.aboveMonthly) run.push(i)
    else close()
  })
  close()
  return found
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
  const tenants: ResultHistoryTenant[] = [...names].map(([tenancyId, name]) => {
    const cells = parts.map(({ part }) => cellOf(part, tenancyId, byId.get(tenancyId)))
    return { tenancyId, ...name, cells, notice: noticeOf(cells, periods) }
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
  if (c.aboveMonthly) notes.push('Nachzahlung über einer monatlichen Vorauszahlung')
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
