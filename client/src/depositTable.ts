// Suche, Filter, Gruppen, Druck und CSV der Kautionen (#1139, #1140) über alle gezeigten Objekte. Zahlen und Vermerke kommen
// aus depositOverview.ts; ohne Kautionsbuchung steht kein Betrag da, sondern der Vermerk.
import { DEPOSIT_STANDINGS } from './depositForm'
import { DEPOSIT_ATTENTION_LABELS, DEPOSIT_FILTER_GROUPS, DEPOSIT_FORMS, DEPOSIT_HELD_LABELS, depositFootnotes, isDepositHeld, type DepositOverviewRow } from './depositOverview'
import { centsSearchText, type TableSpec } from './tableView'

export type DepositPart = { id: string; name: string; rows: readonly DepositOverviewRow[] }
export type DepositTableRow = DepositOverviewRow & { partId: string; partName: string }
export const depositKey = (r: Pick<DepositTableRow, 'partId' | 'tenancyId'>): string => `${r.partId}:${r.tenancyId}`
export const depositTableRows = (parts: readonly DepositPart[]): DepositTableRow[] => parts.flatMap((p) => p.rows.map((r) => ({ ...r, partId: p.id, partName: p.name })))

const todo = (r: DepositTableRow): string | null => (r.attention ? DEPOSIT_ATTENTION_LABELS[r.attention] : null)
const remarks = (r: DepositTableRow): string[] => [todo(r), ...r.notes, r.derived ? null : 'keine Kautionsbuchung'].filter((x): x is string => x !== null)
export const depositSum = (rows: readonly DepositOverviewRow[], pick: (r: DepositOverviewRow) => number | null): number => rows.reduce((s, r) => s + (pick(r) ?? 0), 0)

// Die Spalte „Dem Erwerber übergeben“ (#1169) gibt es nur, wo eine Übergabe gebucht ist; sonst bleiben Tabelle, Blatt und Datei,
// wie sie sind. `handedOver` gibt an, wer die Zeilen getrennt übergibt (depositsReportView.ts).
export const HANDED_OVER_LABEL = 'Dem Erwerber übergeben'
export const hasHandedOver = (rows: readonly Pick<DepositOverviewRow, 'handedOverCents'>[]): boolean => rows.some((r) => (r.handedOverCents ?? 0) > 0)

export function depositTableSpec(parts: readonly DepositPart[], handedOver = parts.some((p) => hasHandedOver(p.rows))): TableSpec<DepositTableRow> {
  const several = parts.filter((p) => p.rows.length > 0).length > 1
  return {
    key: depositKey,
    text: (r) => [r.tenantName, r.unitName, several ? r.partName : '', r.formLabel, r.statusLabel, ...[r.agreedCents, r.balanceCents].flatMap((c) => (c === null ? [] : [centsSearchText(c)]))].filter(Boolean).join(' '),
    columns: [
      { id: 'property', label: 'Objekt', value: (r) => r.partName, in: parts.length > 1 ? ['print', 'csv'] : ['csv'] },
      { id: 'tenant', label: 'Mieter', value: (r) => r.tenantName },
      { id: 'unit', label: 'Wohnung', value: (r) => r.unitName || null, in: ['print', 'csv'] },
      { id: 'period', label: 'Mietverhältnis', value: (r) => r.period, in: ['print', 'csv'] },
      { id: 'agreed', label: 'Vereinbart', value: (r) => r.agreedCents, format: 'cents' },
      { id: 'form', label: 'Form', value: (r) => r.formLabel, in: ['print', 'csv'] },
      { id: 'received', label: 'Eingegangen', value: (r) => r.receivedCents, format: 'cents', in: ['print', 'csv'] },
      { id: 'interest', label: 'Erträge', value: (r) => r.interestCents, format: 'cents', in: ['print', 'csv'] },
      { id: 'out', label: 'Verrechnet oder ausgezahlt', value: (r) => r.outCents, format: 'cents', in: ['print', 'csv'] },
      ...(handedOver ? [{ id: 'handedOver', label: HANDED_OVER_LABEL, value: (r: DepositTableRow) => r.handedOverCents, format: 'cents' as const, in: ['print' as const, 'csv' as const] }] : []),
      { id: 'balance', label: 'Stand laut Buchungen', value: (r) => r.balanceCents, format: 'cents' },
      { id: 'status', label: 'Status', value: (r) => r.statusLabel, then: (r) => r.tenantName },
      { id: 'hint', label: 'Hinweis', value: (r) => remarks(r).join('. ') || null, in: ['print', 'csv'] },
    ],
    footnotes: depositFootnotes,
    groupings: [
      { id: 'status', label: 'Status', of: (r) => ({ key: r.statusLabel, label: r.statusLabel }) },
      { id: 'form', label: 'Form', none: 'Ohne Angabe', of: (r) => (r.formLabel ? { key: r.formLabel, label: r.formLabel } : null) },
    ],
    sums: [{
      label: 'Stand laut Buchungen', format: 'cents',
      of: (rows) => (rows.some((r) => r.balanceCents !== null) ? depositSum(rows, (r) => r.balanceCents) : null),
      note: (rows) => {
        const n = rows.filter((r) => r.balanceCents === null).length
        return n === 0 ? null : `${n} ${n === 1 ? 'Kaution ohne Buchung zählt' : 'Kautionen ohne Buchung zählen'} nicht mit`
      },
    }],
    filters: [
      ...(several ? parts.map((p) => ({ id: `property-${p.id}`, label: p.name, group: 'Objekt', test: (r: DepositTableRow) => r.partId === p.id })) : []),
      { id: 'held', label: DEPOSIT_HELD_LABELS.yes, group: DEPOSIT_FILTER_GROUPS.held, test: isDepositHeld },
      { id: 'gone', label: DEPOSIT_HELD_LABELS.no, group: DEPOSIT_FILTER_GROUPS.held, test: (r) => !isDepositHeld(r) },
      ...DEPOSIT_STANDINGS.map((s) => ({ id: `status-${s.id}`, label: s.label, group: DEPOSIT_FILTER_GROUPS.status, test: (r: DepositTableRow) => r.standing === s.id })),
      ...DEPOSIT_FORMS.map((f) => ({ id: `form-${f.id}`, label: f.label, group: DEPOSIT_FILTER_GROUPS.form, test: (r: DepositTableRow) => (r.form ?? 'none') === f.id })),
      { id: 'todo', label: 'etwas zu tun', group: 'Zu tun', test: (r) => r.attention !== null },
      { id: 'quiet', label: 'nichts zu tun', group: 'Zu tun', test: (r) => r.attention === null },
      { id: 'booked', label: 'mit Buchung', group: 'Buchungen', test: (r) => r.derived },
      { id: 'unbooked', label: 'ohne Buchung', group: 'Buchungen', test: (r) => !r.derived },
    ],
  }
}
