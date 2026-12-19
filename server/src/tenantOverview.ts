// Die Übersicht „Ergebnis je Mieter“ (#773): Zeilen, Summen, Datei und der Leser des eingefrorenen Stands. Die Gestalt
// (Typen) steht in shared/tenantOverview.ts. **Nichts wird neu gerechnet**: Kosten, Vorauszahlungen und Ergebnis stammen
// aus der Abrechnung (bei einer abgeschlossenen aus dem eingefrorenen Stand, gelesen über `openFrozen`), die neue und die
// bisherige Vorauszahlung aus dem Anschreiben (`adjustment`, die bisherige friert mit dem Abschluss ein).
//
// Die Datei ist ein Exportformat (docs/daten-backup.md „Exporte und ihre Form“): eine Zeile je Mietverhältnis und
// Abrechnung, flach, ohne Summenzeilen, damit sich filtern und summieren lässt. Wie die übrigen CSV-Dateien (taxReceipts.ts):
// UTF-8 mit Byte-Order-Mark, Semikolon, CRLF, Beträge in Euro mit Komma ohne Tausenderpunkt, Datum `TT.MM.JJJJ`. **Die
// Kopfzeile fällt unter die Kompatibilitätszusage** (export-zusage.test.ts): Spalten kommen nur ans Ende.
import type { AdjustWithheldInfo, LetterBlock, NotSettled, Statement, StatementCharge, StatementInvoice, StatementLetter } from '../../shared/types.ts'
import {
  type OverviewAdjustment, type OverviewKind, type OverviewPart, type OverviewPrepaymentScope, type OverviewReasonCode, type OverviewRow,
  type OverviewResultFilter, type OverviewSettledRow, type OverviewSplitSums, type OverviewState, type OverviewSums, type SettlementOverview, UNDISTRIBUTED_NOTE,
} from '../../shared/tenantOverview.ts'
import { chooseLetterBlocks, endsBefore, LETTER_BLOCK_IDS } from '../../shared/letter.ts'
import { monthName } from '../../shared/monthlyInfo.ts'
import { ADJUST_REASONS, withheldNote } from '../../shared/adjustRules.ts'
import { notSettledReason } from '../../shared/notSettledReason.ts'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { csvField, euro, textField } from './taxReceipts.ts'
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

// Was jede Zeile einer Abrechnung gemeinsam hat.
export type RowContext = { kind: OverviewKind; plantName: string | null; periodLabel: string; state: OverviewState; scope: OverviewPrepaymentScope; caveat?: OverviewSettledRow['caveat']
  // Für `openCaveat`: heute und das Ende des Zeitraums bzw. der Heizperiode dieser Abrechnung
  today?: string; periodEnd?: string
  // #760: die Mietverhältnisse, deren Kosten ein Fehler aus der Verteilung nimmt (`Settlement.undistributed` der offenen
  // Abrechnung; ein eingefrorener Stand kennt die Angabe nicht und braucht sie nicht)
  undistributed?: readonly string[] }

// **Die eine Regel für Betriebs- und Heizkostenzeilen**: Eine OFFENE Abrechnung hat kein Ergebnis, solange ihr Zeitraum läuft (Ende
// am oder nach heute) oder noch keine Kosten erfasst sind (Kosten 0 bei Vorauszahlungen über 0). Eine abgeschlossene nie.
// #760: Nimmt ein Fehler Kosten aus der Verteilung, die das Mietverhältnis getragen hätte, ist sein Ergebnis unvollständig
// wie auf der Seite Abrechnung („unvollständig“); es hat dann ebenso kein Ergebnis.
export function openCaveat(ctx: Pick<RowContext, 'state' | 'today' | 'periodEnd' | 'caveat' | 'undistributed'>, st: Pick<StatementFields, 'totalShareCents' | 'prepaymentCents'> & Partial<Pick<StatementFields, 'tenancyId'>>): OverviewSettledRow['caveat'] {
  if (ctx.state.kind !== 'draft') return null
  if (ctx.today !== undefined && ctx.periodEnd !== undefined && ctx.periodEnd >= ctx.today) return 'running'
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
    periodLabel: ctx.periodLabel, periodFrom: st.periodStart, periodTo: st.periodEnd, state: ctx.state, caveat: openCaveat(ctx, st),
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

// ---------- Summen ----------

export const emptySums = (): OverviewSums => ({ count: 0, costsCents: 0, prepaymentCents: 0, creditCents: 0, backPaymentCents: 0, balanceCents: 0 })

export function addSums(a: OverviewSums, b: OverviewSums): OverviewSums {
  return {
    count: a.count + b.count, costsCents: a.costsCents + b.costsCents, prepaymentCents: a.prepaymentCents + b.prepaymentCents,
    creditCents: a.creditCents + b.creditCents, backPaymentCents: a.backPaymentCents + b.backPaymentCents, balanceCents: a.balanceCents + b.balanceCents,
  }
}

// Nur Zeilen mit Abrechnung zählen; Betriebskosten und Heizkosten getrennt, dazu zusammen.
export function sumsOf(rows: readonly OverviewRow[]): OverviewSplitSums {
  const sums: OverviewSplitSums = { operating: emptySums(), heating: emptySums(), total: emptySums() }
  for (const r of rows) {
    // Eine laufende Heizperiode hat noch kein Ergebnis und zählt nicht.
    if (!r.settled || r.caveat === 'running' || r.caveat === 'noCosts' || r.caveat === 'undistributed') continue
    const one: OverviewSums = { count: 1, costsCents: r.costsCents, prepaymentCents: r.prepaymentCents, creditCents: Math.max(r.balanceCents, 0), backPaymentCents: Math.max(-r.balanceCents, 0), balanceCents: r.balanceCents }
    sums[r.kind] = addSums(sums[r.kind], one)
    sums.total = addSums(sums.total, one)
  }
  return sums
}

export const addSplit = (a: OverviewSplitSums, b: OverviewSplitSums): OverviewSplitSums => ({ operating: addSums(a.operating, b.operating), heating: addSums(a.heating, b.heating), total: addSums(a.total, b.total) })

export function overviewPart(
  property: { id: string; name: string }, period: OverviewPart['period'], state: OverviewState, rows: OverviewRow[], extra: { problems?: string[]; deviation?: string | null } = {},
): OverviewPart {
  return { propertyId: property.id, propertyName: property.name, period, state, rows, sums: sumsOf(rows), problems: extra.problems ?? [], deviation: extra.deviation ?? null }
}

export function overviewOf(scope: SettlementOverview['scope'], year: number, parts: OverviewPart[]): SettlementOverview {
  return { scope, year, parts, sums: parts.reduce((sum, p) => addSplit(sum, p.sums), { operating: emptySums(), heating: emptySums(), total: emptySums() }) }
}

// #947 Punkt 3: nur die Zeilen mit Guthaben bzw. Nachzahlung, die Summen je Teil und insgesamt nur über sie. Eine Zeile ohne
// Ergebnis (läuft noch, keine Kosten, nicht verteilt, ohne Abrechnung, ausgeglichen) gehört zu keinem von beiden.
const hasResult = (r: OverviewRow): r is OverviewSettledRow => r.settled && r.caveat !== 'running' && r.caveat !== 'noCosts' && r.caveat !== 'undistributed'
export function filterOverview(o: SettlementOverview, result: OverviewResultFilter): SettlementOverview {
  const keep = (r: OverviewRow): boolean => hasResult(r) && (result === 'credit' ? r.balanceCents > 0 : r.balanceCents < 0)
  const parts = o.parts.map((p) => { const rows = p.rows.filter(keep); return { ...p, rows, sums: sumsOf(rows) } })
  return { ...overviewOf(o.scope, o.year, parts), result }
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

export const OVERVIEW_CSV_HEADER = [
  'Objekt', 'Objekt-Kennung', 'Mietverhältnis-Kennung', 'Mieter', 'Wohnung', 'Abrechnung', 'Abrechnungszeitraum', 'Zeitraum von', 'Zeitraum bis', 'Stand', 'abgeschlossen am', 'versendet am',
  'Kosten (EUR)', 'Vorauszahlungen (EUR)', 'Ergebnis (EUR)', 'Guthaben (EUR)', 'Nachzahlung (EUR)',
  'Anpassung', 'Vorauszahlung umfasst', 'Vorauszahlung bisher je Monat (EUR)', 'Vorauszahlung neu je Monat (EUR)', 'Änderung je Monat (EUR)', 'neu ab',
  'davon Heizung bisher je Monat (EUR)', 'davon Heizung neu je Monat (EUR)', 'Bezeichnung des Heizteils', 'Hinweis',
  // Umsatzsteuer (#316, S1-6c, Spezifikation 5.8 Nr. 4): am Ende, ohne Umsatzsteuer leer
  'Kosten netto (EUR)', 'steuerfrei (EUR)', 'Umsatzsteuer auf Kosten (EUR)', 'Vorauszahlungen netto (EUR)', 'Umsatzsteuer auf Vorauszahlungen (EUR)',
  'Ergebnis netto (EUR)', 'Umsatzsteuer im Ergebnis (EUR)', 'Rechnungsnummer', 'E-Rechnung',
] as const
// Die Spalten der Umsatzsteuer am Ende (für die Zeilen ohne Abrechnung und die Sätze zu einem Objekt)
const VAT_COLUMNS = 9

// Die festen Werte der Spalten (docs/daten-backup.md, export-zusage.test.ts): Sie ändern sich in 1.x nicht.
export const CSV_ABRECHNUNG: Record<OverviewKind, string> = { operating: 'Betriebskosten', heating: 'Heizkosten' }
export const CSV_STAND: Record<OverviewState['kind'], string> = { draft: 'Entwurf', closed: 'abgeschlossen', sent: 'versendet' }
export const CSV_ANPASSUNG: Record<OverviewAdjustment, string> = { announced: 'angekündigt', none: 'keine', noLetter: 'kein Anschreiben' }
export const CSV_UMFASST: Record<OverviewPrepaymentScope, string> = { all: 'alle Nebenkosten', withoutHeating: 'ohne Heizung', heating: 'Heizung' }
// Spalte „E-Rechnung“ (#316): ja, nein, leer ohne Rechnung
export const CSV_E_RECHNUNG: Record<'true' | 'false', string> = { true: 'ja', false: 'nein' }

const day = (iso: string): string => iso.split('-').reverse().join('.')
const money = (cents: number | null): string => (cents === null ? '' : csvField(euro(cents)))

function stateCells(state: OverviewState): [string, string, string] {
  return [CSV_STAND[state.kind], state.kind === 'draft' ? '' : day(state.closedAt.slice(0, 10)), state.kind === 'sent' ? day(state.sentAt) : '']
}

// Der Hinweis ist freier Text ohne Zusage zum Wortlaut.
function noteOf(r: OverviewSettledRow): string {
  const notes: string[] = []
  if (r.plantName !== null) notes.push(`Heizanlage ${r.plantName}`)
  if (r.adjustment === 'none' && r.ended) notes.push('Mieter ausgezogen, keine Anpassung angekündigt')
  if (r.withheld) notes.push(withheldNote(r.withheld))
  if (r.endNote) notes.push(r.endNote.before === null ? `Mietverhältnis endet laut Stammdaten am ${day(r.endNote.end)}` : `Mietverhältnis endet am ${day(r.endNote.end)}, vor ${monthName(r.endNote.before)}; keine Anpassung angekündigt`)
  if (r.caveat === 'running') notes.push(`${r.kind === 'heating' ? 'Heizperiode' : 'Zeitraum'} läuft noch, noch kein Ergebnis`)
  if (r.caveat === 'noCosts') notes.push('noch keine Kosten erfasst, noch kein Ergebnis')
  if (r.caveat === 'errors') notes.push('Heizkostenabrechnung enthält noch Fehler, Ergebnis vorläufig')
  if (r.caveat === 'undistributed') notes.push(`${UNDISTRIBUTED_NOTE}, noch kein Ergebnis`)
  if (r.beforeMissing) notes.push('bisherige Vorauszahlung in diesem älteren Abschluss nicht gespeichert')
  return notes.join('; ')
}

// Die Spalten der Umsatzsteuer: leer ohne Umsatzsteuer; ohne Ergebnis nur Rechnungsnummer und E-Rechnung.
function vatCells(r: OverviewSettledRow): string[] {
  const v = r.vat
  if (!v) return Array<string>(VAT_COLUMNS).fill('')
  const invoice = [textField(v.invoiceNumber ?? ''), v.eInvoice === null ? '' : CSV_E_RECHNUNG[v.eInvoice ? 'true' : 'false']]
  if (noResult(r)) return [...Array<string>(VAT_COLUMNS - 2).fill(''), ...invoice]
  return [money(v.netCents), money(v.exemptCents), money(v.outputVatCents), money(v.prepaymentNetCents), money(v.prepaymentVatCents), money(v.balanceNetCents), money(v.balanceVatCents), ...invoice]
}

const noResult = (r: OverviewSettledRow): boolean => r.caveat === 'running' || r.caveat === 'noCosts' || r.caveat === 'undistributed'

function partLines(part: OverviewPart): string[] {
  const { period } = part
  const who = [textField(part.propertyName), textField(part.propertyId)]
  const rows = part.rows.map((r) => {
    const head = [...who, textField(r.tenancyId), textField(r.tenantName), textField(r.unitName)]
    if (!r.settled) {
      // Das Wort der Spalte `Abrechnung` ist der Grund; Zeitraum und Stand sind die der Betriebskostenabrechnung des Objekts.
      return [...head, r.reasonCode, period ? textField(period.label) : '', period ? day(period.from) : '', period ? day(period.to) : '', ...stateCells(part.state), ...Array<string>(14).fill(''), textField(`ohne Abrechnung: ${r.reason}`), ...Array<string>(VAT_COLUMNS).fill('')].join(';')
    }
    return [
      ...head, CSV_ABRECHNUNG[r.kind], textField(r.periodLabel), day(r.periodFrom), day(r.periodTo), ...stateCells(r.state),
      ...(noResult(r) ? ['', '', '', '', ''] : [money(r.costsCents), money(r.prepaymentCents), money(r.balanceCents), money(Math.max(r.balanceCents, 0)), money(Math.max(-r.balanceCents, 0))]),
      noResult(r) ? '' : CSV_ANPASSUNG[r.adjustment], CSV_UMFASST[r.prepaymentScope],
      // bisher, neu, Änderung, neu ab und die Heizteile nur bei `angekündigt`
      ...(r.adjustment === 'announced' && !noResult(r)
        ? [money(r.beforeMonthlyCents), money(r.newMonthlyCents), money(r.changeMonthlyCents), r.fromMonth === null ? '' : `01.${r.fromMonth.slice(5, 7)}.${r.fromMonth.slice(0, 4)}`, money(r.heatingBeforeCents), money(r.heatingNewCents), textField(r.heatingLabel ?? '')]
        : Array<string>(7).fill('')),
      textField(noteOf(r)),
      ...vatCells(r),
    ].join(';')
  })
  // Was an einem Objekt nicht zu lesen war, steht als Zeile mit nur dem Objekt und dem Satz im Hinweis.
  const problems = part.problems.map((p) => [...who, ...Array<string>(OVERVIEW_CSV_HEADER.length - 3 - VAT_COLUMNS).fill(''), textField(p), ...Array<string>(VAT_COLUMNS).fill('')].join(';'))
  return [...rows, ...problems]
}

// Mieternummer (#1011) als letzte Spalte, hinter denen der Umsatzsteuer, nur wenn ein Mietverhältnis der Übersicht eine
// hat; sonst bleibt die Datei wortgleich (Kompatibilitätszusage, docs/daten-backup.md). Offen die des Mietverhältnisses von
// heute (`tenantNumbers`, von der Route aus dem Bestand), abgeschlossen nur die des eingefrorenen Anschreibens
// (`OverviewSettledRow.tenantNumber`), wie im Export der Abrechnung. Zeilen zu einem Objekt ohne Mietverhältnis bleiben leer.
export function overviewCsv(overview: SettlementOverview, tenantNumbers?: ReadonlyMap<string, string>): string {
  const numberOf = (r: OverviewRow | undefined): string =>
    r === undefined ? '' : r.settled && r.state.kind !== 'draft' ? (r.tenantNumber ?? '') : (tenantNumbers?.get(r.tenancyId) ?? '').trim()
  const withNumbers = overview.parts.some((p) => p.rows.some((r) => numberOf(r) !== ''))
  const lines = overview.parts.flatMap((part) => {
    const lines = partLines(part)
    return withNumbers ? lines.map((l, i) => `${l};${i < part.rows.length ? textField(numberOf(part.rows[i])) : ''}`) : lines
  })
  return `﻿${[[...OVERVIEW_CSV_HEADER, ...(withNumbers ? ['Mieternummer'] : [])].join(';'), ...lines].join('\r\n')}\r\n`
}

// `ergebnis-je-mieter-<Objekt oder alle-Objekte>-<Zeitraum oder Jahr>.csv`, die Teile wie `exportFilename`.
export function overviewFilename(overview: SettlementOverview, propertyName: string): string {
  const label = overview.scope === 'all' ? String(overview.year) : overview.parts[0]?.period?.label ?? String(overview.year)
  const name = exportFilename(overview.scope === 'all' ? 'alle Objekte' : propertyName, label, 'csv').replace(/^abrechnung-/, 'ergebnis-je-mieter-')
  // #947: gefiltert mit Zusatz, damit die Teildatei nicht für die ganze gehalten wird
  return overview.result === undefined ? name : name.replace(/\.csv$/, overview.result === 'credit' ? '-guthaben.csv' : '-nachzahlungen.csv')
}
