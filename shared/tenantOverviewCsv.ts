// Die Übersicht „Ergebnis je Mieter“ (#773): Summen, Filter und Datei aus fertigen Zeilen. In shared/, weil seit #1144 auch die
// Seite „Berichte“ sie für mehrere Objekte und gefiltert schreibt; die Route mit `format=csv` ruft dieselben Funktionen.
//
// Die Datei ist ein Exportformat (docs/daten-backup.md „Exporte und ihre Form“): eine Zeile je Mietverhältnis und
// Abrechnung, flach, ohne Summenzeilen, damit sich filtern und summieren lässt. Wie die übrigen CSV-Dateien (csv.ts):
// UTF-8 mit Byte-Order-Mark, Semikolon, CRLF, Beträge in Euro mit Komma ohne Tausenderpunkt, Datum `TT.MM.JJJJ`. **Die
// Kopfzeile fällt unter die Kompatibilitätszusage** (export-zusage.test.ts): Spalten kommen nur ans Ende.
import { dayOfStamp } from './today.ts'
import {
  type OverviewAdjustment, type OverviewKind, type OverviewPart, type OverviewPrepaymentScope, type OverviewResultFilter, type OverviewRow,
  type OverviewSettledRow, type OverviewSplitSums, type OverviewState, type OverviewSums, type SettlementOverview, UNDISTRIBUTED_NOTE,
} from './tenantOverview.ts'
import { withheldNote } from './adjustRules.ts'
import { csvField, euro, textField } from './csv.ts'
import { monthName } from './monthlyInfo.ts'

// ---------- Summen ----------

export const emptySums = (): OverviewSums => ({ count: 0, costsCents: 0, prepaymentCents: 0, creditCents: 0, backPaymentCents: 0, balanceCents: 0 })

export function addSums(a: OverviewSums, b: OverviewSums): OverviewSums {
  return {
    count: a.count + b.count, costsCents: a.costsCents + b.costsCents, prepaymentCents: a.prepaymentCents + b.prepaymentCents,
    creditCents: a.creditCents + b.creditCents, backPaymentCents: a.backPaymentCents + b.backPaymentCents, balanceCents: a.balanceCents + b.balanceCents,
  }
}

// Nur Zeilen mit Abrechnung zählen; Betriebskosten und Heizkosten getrennt, dazu zusammen.
export const sumsOf = (rows: readonly OverviewRow[]): OverviewSplitSums => resultSums(rows.filter(hasResult))
export function resultSums(rows: readonly Pick<OverviewSettledRow, 'kind' | 'costsCents' | 'prepaymentCents' | 'balanceCents'>[]): OverviewSplitSums {
  const sums: OverviewSplitSums = { operating: emptySums(), heating: emptySums(), total: emptySums() }
  for (const r of rows) {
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
// Eine laufende Heizperiode etwa hat noch kein Ergebnis und zählt nicht.
export const caveatHasResult = (caveat: OverviewSettledRow['caveat']): boolean => caveat !== 'running' && caveat !== 'noCosts' && caveat !== 'undistributed'
export const hasResult = (r: OverviewRow): r is OverviewSettledRow => r.settled && caveatHasResult(r.caveat)
export function filterOverview(o: SettlementOverview, result: OverviewResultFilter): SettlementOverview {
  const keep = (r: OverviewRow): boolean => hasResult(r) && (result === 'credit' ? r.balanceCents > 0 : r.balanceCents < 0)
  const parts = o.parts.map((p) => { const rows = p.rows.filter(keep); return { ...p, rows, sums: sumsOf(rows) } })
  return { ...overviewOf(o.scope, o.year, parts), result }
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
  return [CSV_STAND[state.kind], state.kind === 'draft' ? '' : day(dayOfStamp(state.closedAt)), state.kind === 'sent' ? day(state.sentAt) : '']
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
