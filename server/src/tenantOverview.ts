// Die Datei zur Übersicht „Ergebnis je Mieter“ (#773): eine Zeile je Mietverhältnis, flach, damit sich in einer
// Tabellenkalkulation filtern und summieren lässt. Zusammengestellt wird in shared/tenantOverview.ts (dieselben Zahlen wie
// Seite und Druck); hier nur die Form der Datei. Wie die übrigen CSV-Dateien (taxReceipts.ts): UTF-8 mit Byte-Order-Mark,
// Semikolon, CRLF, Beträge in Euro mit Komma ohne Tausenderpunkt, Datum `TT.MM.JJJJ`. **Die Kopfzeile fällt unter die
// Kompatibilitätszusage** (docs/daten-backup.md „Exporte und ihre Form“, export-zusage.test.ts): Spalten kommen nur ans Ende.
import type { NotSettled } from '../../shared/types.ts'
import type { OverviewAdjustment, OverviewPart, OverviewState, SettlementOverview } from '../../shared/tenantOverview.ts'
import { csvField, euro, textField } from './taxReceipts.ts'
import { exportFilename } from './settlementExport.ts'

export const OVERVIEW_CSV_HEADER = [
  'Objekt', 'Mieter', 'Wohnung', 'Zeitraum von', 'Zeitraum bis', 'Stand', 'abgeschlossen am', 'versendet am',
  'Kosten (EUR)', 'Vorauszahlungen (EUR)', 'Guthaben (EUR)', 'Nachzahlung (EUR)',
  'Anpassung', 'Vorauszahlung bisher je Monat (EUR)', 'Vorauszahlung neu je Monat (EUR)', 'Änderung je Monat (EUR)', 'neu ab Monat',
  'davon Heizung neu je Monat (EUR)', 'Bezeichnung des Heizteils', 'Hinweis',
] as const

const day = (iso: string): string => iso.split('-').reverse().join('.')
const STATE: Record<OverviewState['kind'], string> = { draft: 'Entwurf', closed: 'abgeschlossen', sent: 'versendet' }
const ADJUSTMENT: Record<OverviewAdjustment, string> = { announced: 'angekündigt', none: 'keine', noLetter: 'kein Anschreiben' }
const money = (cents: number | null): string => (cents === null ? '' : csvField(euro(cents)))

function partLines(part: OverviewPart): string[] {
  const { period, state } = part
  const closedAt = state.kind === 'draft' ? '' : day(state.closedAt.slice(0, 10))
  const sentAt = state.kind === 'sent' ? day(state.sentAt) : ''
  return part.rows.map((r) => {
    const head = [textField(part.propertyName), textField(r.tenantName), textField(r.unitName)]
    if (!r.settled) {
      return [...head, period ? day(period.from) : '', period ? day(period.to) : '', STATE[state.kind], closedAt, sentAt, '', '', '', '', '', '', '', '', '', '', '', textField(`ohne Abrechnung: ${r.reason}`)].join(';')
    }
    return [
      ...head, day(r.periodFrom), day(r.periodTo), STATE[state.kind], closedAt, sentAt,
      money(r.costsCents), money(r.prepaymentCents), money(Math.max(r.balanceCents, 0)), money(Math.max(-r.balanceCents, 0)),
      ADJUSTMENT[r.adjustment], money(r.beforeMonthlyCents), money(r.newMonthlyCents), money(r.changeMonthlyCents), r.fromMonth ?? '',
      money(r.heatingNewCents), textField(r.heatingLabel ?? ''), '',
    ].join(';')
  })
}

// Am Ende nach einer Leerzeile, damit die Kopfzeile Zeile 1 und der Block darüber eine reine Tabelle bleibt (wie die
// Hinweise der Abrechnung): die Summe der Zeilen und der Saldo (Guthaben abzüglich Nachzahlung).
export function overviewCsv(overview: SettlementOverview): string {
  const width = OVERVIEW_CSV_HEADER.length
  const lines = overview.parts.flatMap(partLines)
  const row = (label: string, cells: Record<number, string>): string => Array.from({ length: width }, (_, i) => (i === 0 ? label : cells[i] ?? '')).join(';')
  const s = overview.sums
  const out = [OVERVIEW_CSV_HEADER.join(';'), ...lines]
  if (s.count > 0) {
    out.push('', row('Summe', { 8: money(s.costsCents), 9: money(s.prepaymentCents), 10: money(s.creditCents), 11: money(s.backPaymentCents) }), row('Saldo (Guthaben abzüglich Nachzahlung)', { 10: money(s.balanceCents) }))
  }
  return `﻿${out.join('\r\n')}\r\n`
}

// `ergebnis-je-mieter-<Objekt oder alle-Objekte>-<Zeitraum oder Jahr>.csv`, die Teile wie `exportFilename`.
export function overviewFilename(overview: SettlementOverview, propertyName: string): string {
  const label = overview.scope === 'all' ? String(overview.year) : overview.parts[0]?.period?.label ?? String(overview.year)
  return exportFilename(overview.scope === 'all' ? 'alle Objekte' : propertyName, label, 'csv').replace(/^abrechnung-/, 'ergebnis-je-mieter-')
}

// Der eingefrorene Stand ist `unknown` (eine frühere Version hat ihn geschrieben): nur die Mietverhältnisse ohne
// Abrechnung, die ihre Felder tragen; ein Stand vor #93 kennt sie nicht.
export function notSettledOf(stand: unknown): NotSettled[] {
  const list: unknown = stand !== null && typeof stand === 'object' ? Reflect.get(stand, 'notSettled') : undefined
  if (!Array.isArray(list)) return []
  return list.filter((n): n is NotSettled => n !== null && typeof n === 'object'
    && typeof Reflect.get(n, 'tenancyId') === 'string' && typeof Reflect.get(n, 'tenantName') === 'string' && typeof Reflect.get(n, 'unitName') === 'string'
    && ['settlement', 'flatRate', 'inclusive'].includes(Reflect.get(n, 'costModel')) && ['settlement', 'flatRate', 'inclusive'].includes(Reflect.get(n, 'heatingModel')))
}
