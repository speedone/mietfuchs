// Die Übersicht „Ergebnis je Mieter“ (#773): Zeilen und der Leser des eingefrorenen Stands. Die Gestalt (Typen)
// steht in shared/tenantOverview.ts, Summen und Datei in shared/tenantOverviewCsv.ts. **Nichts wird neu gerechnet**: Kosten, Vorauszahlungen und Ergebnis stammen
// aus der Abrechnung (bei einer abgeschlossenen aus dem eingefrorenen Stand, gelesen über `openFrozen`), die neue und die
// bisherige Vorauszahlung aus dem Anschreiben (`adjustment`, die bisherige friert mit dem Abschluss ein).
import type { AdjustWithheldInfo, LetterBlock, NotSettled, Statement, StatementCharge, StatementInvoice, StatementLetter } from '../../shared/types.ts'
import type {
  OverviewKind, OverviewPrepaymentScope, OverviewReasonCode, OverviewRow, OverviewSettledRow, OverviewState, SettlementOverview,
} from '../../shared/tenantOverview.ts'
import { chooseLetterBlocks, endsBefore, LETTER_BLOCK_IDS } from '../../shared/letter.ts'
import { ADJUST_REASONS } from '../../shared/adjustRules.ts'
import { notSettledReason } from '../../shared/notSettledReason.ts'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { exportFilename } from './settlementExport.ts'
import { NewerFrozenFormat, openFrozen } from './frozenStand.ts'

// ---------- Zeilen ----------

// Umsatzsteuer (#316): von `charge` und `invoice` nur, was die Übersicht liest (so steht es auch im eingefrorenen Auszug,
// `FrozenExtract`).
export type OverviewCharge = Pick<StatementCharge, 'costsCents' | 'netCents' | 'exemptCents' | 'outputVatCents'> & {
  prepayment: Pick<StatementCharge['prepayment'], 'vatCents' | 'openVatCents'>; balance: Pick<StatementCharge['balance'], 'netCents' | 'vatCents'>
}
export type StatementFields = Pick<Statement, 'tenancyId' | 'tenantName' | 'unitName' | 'periodStart' | 'periodEnd' | 'totalShareCents' | 'prepaymentCents' | 'balanceCents'>
  & { charge?: OverviewCharge; invoice?: Pick<StatementInvoice, 'number' | 'eInvoiceFile'> }
// `values` nur mit `Mieternummer` (#1011), für die abgeschlossene Zeile.
export type LetterFields = Pick<StatementLetter, 'adjustment' | 'texts'> & Partial<Pick<StatementLetter, 'ended'>> & { values?: { Mieternummer?: string } | undefined }
export type NotSettledFields = Pick<NotSettled, 'tenancyId' | 'tenantName' | 'unitName' | 'costModel' | 'heatingModel' | 'usageConflict'>

// Was jede Zeile einer Abrechnung gemeinsam hat; `stateOf` (#699): der Stand je Mieter, wenn er sie an einem anderen Tag oder
// noch nicht bekommen hat.
export type RowContext = { kind: OverviewKind; plantName: string | null; periodLabel: string; state: OverviewState; stateOf?: (tenancyId: string) => OverviewState; scope: OverviewPrepaymentScope; caveat?: OverviewSettledRow['caveat']
  // Für `openCaveat`: heute und das Ende des Zeitraums bzw. der Heizperiode dieser Abrechnung
  today?: string; periodEnd?: string
  // #760: die Mietverhältnisse, deren Kosten ein Fehler aus der Verteilung nimmt (`Settlement.undistributed` der offenen
  // Abrechnung; ein eingefrorener Stand kennt die Angabe nicht und braucht sie nicht)
  undistributed?: readonly string[] }

// Ist der Zeitraum noch nicht zu Ende (Ende am oder nach heute; auch einer, der erst beginnt)?
export const isRunning = (periodEnd: string, today: string): boolean => periodEnd >= today

// **Die eine Regel für Betriebs- und Heizkostenzeilen**: Eine OFFENE Abrechnung hat kein Ergebnis, solange ihr Zeitraum läuft (Ende
// am oder nach heute) oder noch keine Kosten erfasst sind (Kosten 0 bei Vorauszahlungen über 0). Eine abgeschlossene nie.
// #760: Nimmt ein Fehler Kosten aus der Verteilung, die das Mietverhältnis getragen hätte, ist sein Ergebnis unvollständig
// wie auf der Seite Abrechnung („unvollständig“); es hat dann ebenso kein Ergebnis.
export function openCaveat(ctx: Pick<RowContext, 'state' | 'today' | 'periodEnd' | 'caveat' | 'undistributed'>, st: Pick<StatementFields, 'totalShareCents' | 'prepaymentCents'> & Partial<Pick<StatementFields, 'tenancyId'>>): OverviewSettledRow['caveat'] {
  if (ctx.state.kind !== 'draft') return null
  if (ctx.today !== undefined && ctx.periodEnd !== undefined && isRunning(ctx.periodEnd, ctx.today)) return 'running'
  // Vor „keine Kosten“: Sind alle Kosten des Mieters nicht verteilt, stehen auch 0 € da, und der Grund ist der Fehler der Verteilung
  if (st.tenancyId !== undefined && (ctx.undistributed ?? []).includes(st.tenancyId)) return 'undistributed'
  if (st.totalShareCents === 0 && st.prepaymentCents > 0) return 'noCosts'
  return ctx.caveat ?? null
}

// Kündigt der Brief eine neue Vorauszahlung an? Wie die Seite Abrechnung (`announcedAdjustment`): nur, wenn der Baustein
// gedruckt wird.
const announces = (letter: LetterFields, balanceCents: number): boolean =>
  letter.adjustment.newCents !== null && chooseLetterBlocks(letter, balanceCents, 0).some((b) => b === 'adjustSuggestion' || b === 'adjustCustom')

// #762, Nachtrag Punkt 4: das Ende des Mietverhältnisses laut Stammdaten und, bei einer offenen Abrechnung mit gewählter
// Anpassung, der Monat, den das Anschreiben dafür nähme (eigene Angabe, sonst die Vorgabe). Ohne Angabe bleibt die Zeile wie
// vor #762 (ältere Aufrufer, Fixtures der Leser).
export type TenancyEnd = { end: string | null; from: string | null }
function endNoteOf(letter: LetterFields, ctx: Pick<RowContext, 'state'>, end: TenancyEnd | undefined): OverviewSettledRow['endNote'] {
  if (!end || end.end === null || letter.ended === true) return undefined
  if (ctx.state.kind !== 'draft') return { end: end.end, before: null }
  return end.from !== null && endsBefore(end.end, end.from) ? { end: end.end, before: end.from } : undefined
}

// Die Spalten der Umsatzsteuer einer Zeile (#316, S1-6c).
function vatOfRow(c: OverviewCharge, prepaymentCents: number, invoice: StatementFields['invoice']): NonNullable<OverviewSettledRow['vat']> {
  const prepaymentVatCents = c.prepayment.vatCents + c.prepayment.openVatCents
  return {
    netCents: c.netCents, exemptCents: c.exemptCents, outputVatCents: c.outputVatCents,
    prepaymentNetCents: prepaymentCents - prepaymentVatCents, prepaymentVatCents,
    balanceNetCents: c.balance.netCents, balanceVatCents: c.balance.vatCents,
    invoiceNumber: invoice?.number ?? null, eInvoice: invoice ? invoice.eInvoiceFile !== null : null,
  }
}

export function settledRow(st: StatementFields, letter: LetterFields | undefined, ctx: RowContext, end?: TenancyEnd): OverviewSettledRow {
  const base = {
    settled: true as const, kind: ctx.kind, tenancyId: st.tenancyId, tenantName: st.tenantName, unitName: st.unitName, plantName: ctx.plantName,
    periodLabel: ctx.periodLabel, periodFrom: st.periodStart, periodTo: st.periodEnd, state: ctx.stateOf?.(st.tenancyId) ?? ctx.state, caveat: openCaveat(ctx, st),
    costsCents: st.charge?.costsCents ?? st.totalShareCents, prepaymentCents: st.prepaymentCents, balanceCents: st.balanceCents, prepaymentScope: ctx.scope,
    ...(st.charge ? { vat: vatOfRow(st.charge, st.prepaymentCents, st.invoice) } : {}),
    // #1011, Durchsicht: abgeschlossen die Nummer des eingefrorenen Anschreibens (`overviewCsv`), offen keine
    ...((n) => (ctx.state.kind !== 'draft' && n !== '' ? { tenantNumber: n } : {}))((letter?.values?.Mieternummer ?? '').trim()),
  }
  const none = { beforeMonthlyCents: null, beforeMissing: false, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null, heatingBeforeCents: null, heatingNewCents: null, heatingLabel: null }
  if (!letter) return { ...base, adjustment: 'noLetter', ended: false, ...none }
  const ended = letter.ended === true
  // #760: Der vorläufige Brief kündigt keine Anpassung an (client/src/letterView.ts, `letterParagraphs`).
  if (base.caveat === 'undistributed' || !announces(letter, st.balanceCents)) {
    const endNote = base.caveat === 'undistributed' ? undefined : endNoteOf(letter, ctx, end)
    // #947, S1: der Grund, wenn die Vorgabe der Vorlage zurückhält
    const withheld = base.caveat === 'undistributed' ? undefined : letter.adjustment.withheld?.reason
    return { ...base, adjustment: 'none', ended, ...none, ...(endNote ? { endNote } : {}), ...(withheld ? { withheld } : {}) }
  }
  const cents = letter.adjustment.newCents ?? 0
  // Die bisherige Rate steht im Brief als Zahl, seit sie mit dem Abschluss einfriert; ein früherer Abschluss hat sie nicht
  // (dann keine Änderung, statt sie aus dem Text des Briefs zu raten: Ein Text von vor #762 nennt die Rate am Ende des
  // Zeitraums, und der Brief muss sie gar nicht nennen).
  const before = typeof letter.adjustment.beforeCents === 'number' ? letter.adjustment.beforeCents : null
  const heating = letter.adjustment.heatingCents ?? null
  const heatingBefore = typeof letter.adjustment.heatingBeforeCents === 'number' ? letter.adjustment.heatingBeforeCents : null
  return {
    ...base, adjustment: 'announced', ended, beforeMonthlyCents: before, beforeMissing: before === null, newMonthlyCents: cents,
    changeMonthlyCents: before === null ? null : cents - before, fromMonth: letter.adjustment.from ?? null,
    heatingBeforeCents: heating === null ? null : heatingBefore, heatingNewCents: heating,
    heatingLabel: heating === null ? null : secondPrepaymentLabel(letter.adjustment.coversWater, 'short'),
  }
}

// Der Grund als festes Wort: Nutzungswechsel; sonst Pauschale, wenn eine der beiden Arten pauschal ist, sonst Inklusivmiete.
export function reasonCodeOf(n: Pick<NotSettled, 'costModel' | 'heatingModel' | 'usageConflict'>): OverviewReasonCode {
  if (n.usageConflict) return 'Nutzungswechsel'
  return n.costModel === 'flatRate' || n.heatingModel === 'flatRate' ? 'Pauschale' : 'Inklusivmiete'
}

// Die Zeilen der Betriebskostenabrechnung: erst die Abrechnungen in ihrer Reihenfolge, dann die Mietverhältnisse ohne.
export function operatingRows(
  s: { statements: readonly StatementFields[]; letters?: Record<string, LetterFields> | undefined; notSettled?: readonly NotSettledFields[] | undefined },
  ctx: RowContext,
  ends?: Readonly<Record<string, TenancyEnd>>,
): OverviewRow[] {
  return [
    ...s.statements.map((st) => settledRow(st, s.letters?.[st.tenancyId], ctx, ends?.[st.tenancyId])),
    ...(s.notSettled ?? []).map((n): OverviewRow => ({ settled: false, tenancyId: n.tenancyId, tenantName: n.tenantName, unitName: n.unitName, reasonCode: reasonCodeOf(n), reason: notSettledReason(n) })),
  ]
}

export function heatingRows(s: { statements: readonly StatementFields[]; letters?: Record<string, LetterFields> | undefined }, ctx: RowContext, ends?: Readonly<Record<string, TenancyEnd>>): OverviewSettledRow[] {
  return s.statements.map((st) => settledRow(st, s.letters?.[st.tenancyId], ctx, ends?.[st.tenancyId]))
}

// Die Zeilen der Heizkostenabrechnungen stehen unter der Zeile der Betriebskostenabrechnung desselben Mietverhältnisses,
// ohne diese am Ende.
export function mergeRows(operating: readonly OverviewRow[], heating: readonly OverviewSettledRow[]): OverviewRow[] {
  const out = [...operating]
  for (const h of heating) {
    let at = -1
    out.forEach((r, i) => { if (r.tenancyId === h.tenancyId) at = i })
    if (at < 0) out.push(h)
    else out.splice(at + 1, 0, h)
  }
  return out
}

// ---------- Leser des eingefrorenen Stands ----------

export type FrozenOverview = { statements: StatementFields[]; letters: Record<string, LetterFields>; notSettled: NotSettled[]; withoutHeating: boolean }

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string'
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function statementOf(v: unknown): StatementFields | null {
  if (!isRecord(v)) return null
  const { tenancyId, tenantName, unitName, periodStart, periodEnd, totalShareCents, prepaymentCents, balanceCents } = v
  if (!text(tenancyId) || !text(tenantName) || !text(unitName) || !text(periodStart) || !text(periodEnd) || !num(totalShareCents) || !num(prepaymentCents) || !num(balanceCents)) return null
  const charge = chargeOfStand(v.charge)
  const invoice = isRecord(v.invoice) && text(v.invoice.number) ? { number: v.invoice.number, eInvoiceFile: text(v.invoice.eInvoiceFile) ? v.invoice.eInvoiceFile : null } : null
  return { tenancyId, tenantName, unitName, periodStart, periodEnd, totalShareCents, prepaymentCents, balanceCents, ...(charge ? { charge } : {}), ...(invoice ? { invoice } : {}) }
}

// `charge` aus einem Stand des Formats 2 (#316), nur ganz lesbar; sonst gilt der Mieter als ohne Umsatzsteuer.
function chargeOfStand(v: unknown): OverviewCharge | null {
  if (!isRecord(v) || !isRecord(v.prepayment) || !isRecord(v.balance)) return null
  const { costsCents, netCents, exemptCents, outputVatCents } = v
  const { vatCents, openVatCents } = v.prepayment
  const { netCents: balanceNet, vatCents: balanceVat } = v.balance
  if (!num(costsCents) || !num(netCents) || !num(exemptCents) || !num(outputVatCents) || !num(vatCents) || !num(openVatCents) || !num(balanceNet) || !num(balanceVat)) return null
  return { costsCents, netCents, exemptCents, outputVatCents, prepayment: { vatCents, openVatCents }, balance: { netCents: balanceNet, vatCents: balanceVat } }
}

// Das Anschreiben nur, soweit die Übersicht es braucht: die Anpassung und ob ihr Baustein im Brief steht. Fehlt es oder ist
// es nicht lesbar, gilt „kein Anschreiben“.
function letterOf(v: unknown): LetterFields | null {
  if (!isRecord(v) || !isRecord(v.adjustment) || !isRecord(v.texts)) return null
  const a = v.adjustment
  const written = v.texts
  const newCents = a.newCents
  if (newCents !== null && !num(newCents)) return null
  const mode = a.mode === 'custom' || a.mode === 'suggestion' || a.mode === 'none' ? a.mode : null
  if (mode === null) return null
  const texts = Object.fromEntries(LETTER_BLOCK_IDS.map((b) => [b, b === 'adjustSuggestion' || b === 'adjustCustom' ? (text(written[b]) ? String(written[b]) : '') : ''])) as Record<LetterBlock, string>
  const number = isRecord(v.values) && typeof v.values.Mieternummer === 'string' ? v.values.Mieternummer : null
  return {
    texts, ...(v.ended === true ? { ended: true as const } : {}), ...(number !== null ? { values: { Mieternummer: number } } : {}),
    adjustment: {
      mode, newCents, from: text(a.from) ? a.from : null,
      ...(num(a.heatingCents) ? { heatingCents: a.heatingCents } : {}), ...(a.coversWater === true ? { coversWater: true } : {}),
      ...(num(a.beforeCents) ? { beforeCents: a.beforeCents } : {}), ...(num(a.heatingBeforeCents) ? { heatingBeforeCents: a.heatingBeforeCents } : {}),
      ...withheldOf(a.withheld),
    },
  }
}

// #947, S1: der Grund, wenn die Vorgabe zurückhielt; ein unbekannter oder unvollständiger fehlt
function withheldOf(w: unknown): { withheld?: AdjustWithheldInfo } {
  if (!isRecord(w) || !num(w.suggestedCents) || !num(w.beforeCents) || !num(w.minCents)) return {}
  const reason = ADJUST_REASONS.find((r) => r === w.reason)
  return reason === undefined ? {} : { withheld: { reason, suggestedCents: w.suggestedCents, beforeCents: w.beforeCents, minCents: w.minCents } }
}

function notSettledOf(v: unknown): NotSettled | null {
  if (!isRecord(v) || !text(v.tenancyId) || !text(v.tenantName) || !text(v.unitName)) return null
  const models = ['settlement', 'flatRate', 'inclusive']
  if (!models.includes(String(v.costModel)) || !models.includes(String(v.heatingModel))) return null
  const conflict = isRecord(v.usageConflict) && num(v.usageConflict.prepaymentCents) ? { usageConflict: { prepaymentCents: v.usageConflict.prepaymentCents } } : {}
  return { tenancyId: v.tenancyId, tenantName: v.tenantName, unitName: v.unitName, costModel: v.costModel as NotSettled['costModel'], heatingModel: v.heatingModel as NotSettled['heatingModel'], ...conflict }
}

// Liest, was die Übersicht braucht, und nur das (nicht `landlord`, nicht `totalCostsCents`: Die Übersicht kommt auch mit
// einem Stand aus, dem das fehlt). Ein Stand in neuerem Format oder ohne lesbare Mieterabrechnungen ist ein Satz, kein Fehler.
export function frozenOverviewOf(raw: unknown): FrozenOverview | { problem: string } {
  let stand: object | null
  try {
    stand = openFrozen(raw)
  } catch (err) {
    if (err instanceof NewerFrozenFormat) return { problem: err.message }
    throw err
  }
  if (stand === null) return { problem: 'Der gespeicherte Stand ist leer.' }
  const list: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(list)) return { problem: 'Im gespeicherten Stand fehlen die Mieterabrechnungen.' }
  const statements = list.map(statementOf)
  if (statements.some((s) => s === null)) return { problem: 'Im gespeicherten Stand sind Mieterabrechnungen unvollständig (Zeitraum, Kosten oder Vorauszahlungen fehlen).' }
  const lettersRaw: unknown = Reflect.get(stand, 'letters')
  const letters: Record<string, LetterFields> = {}
  if (isRecord(lettersRaw)) for (const [id, l] of Object.entries(lettersRaw)) { const one = letterOf(l); if (one) letters[id] = one }
  const notSettledRaw: unknown = Reflect.get(stand, 'notSettled')
  const separate: unknown = Reflect.get(stand, 'separateHeating')
  const without: unknown = Reflect.get(stand, 'suggestionWithoutHeating')
  return {
    statements: statements.flatMap((s) => (s === null ? [] : [s])), letters,
    notSettled: Array.isArray(notSettledRaw) ? notSettledRaw.flatMap((n) => { const one = notSettledOf(n); return one ? [one] : [] }) : [],
    withoutHeating: typeof without === 'boolean' ? without : Array.isArray(separate) && separate.length > 0,
  }
}

// ---------- Datei ----------

// Summen und Datei stehen in shared/, weil seit #1144 auch die Seite „Berichte“ sie bildet
export {
  addSplit, addSums, CSV_ABRECHNUNG, CSV_ANPASSUNG, CSV_E_RECHNUNG, CSV_STAND, CSV_UMFASST, emptySums, filterOverview, OVERVIEW_CSV_HEADER, overviewCsv, overviewOf, overviewPart, sumsOf,
} from '../../shared/tenantOverviewCsv.ts'

// `ergebnis-je-mieter-<Objekt oder alle-Objekte>-<Zeitraum oder Jahr>.csv`, die Teile wie `exportFilename`.
export function overviewFilename(overview: SettlementOverview, propertyName: string): string {
  const label = overview.scope === 'all' ? String(overview.year) : overview.parts[0]?.period?.label ?? String(overview.year)
  const name = exportFilename(overview.scope === 'all' ? 'alle Objekte' : propertyName, label, 'csv').replace(/^abrechnung-/, 'ergebnis-je-mieter-')
  // #947: gefiltert mit Zusatz, damit die Teildatei nicht für die ganze gehalten wird
  return overview.result === undefined ? name : name.replace(/\.csv$/, overview.result === 'credit' ? '-guthaben.csv' : '-nachzahlungen.csv')
}
