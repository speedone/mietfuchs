// Sortierung, Suche und Filter der Zahlungseingänge (#1051, Entwurf Abschnitt 4). Filter und Sortierung gelten dem
// gespeicherten Wert, nicht dem Entwurf einer Zeile; eine Zeile mit offenem Entwurf hält die Seite fest (`pin`).
import type { PaymentListItem } from '../../shared/types.ts'
import { fmtDate } from './api'
import { monthLabel } from './monthText'
import { PAYMENT_KIND_LABELS, PAYMENT_KIND_OPTIONS } from './paymentForm'
import { centsSearchText, type TableSpec } from './tableView'

// `names`: Mietverhältnis → Name, wie die Zeile ihn zeigt; `purpose`: wofür gezahlt wurde, wo es kein Monat ist (Abrechnung,
// Forderung), derselbe Satz wie in der Zeile
export function paymentTableSpec(names: ReadonlyMap<string, string>, purpose: (p: PaymentListItem) => string | null = () => null): TableSpec<PaymentListItem> {
  const name = (p: PaymentListItem) => names.get(p.tenancyId) ?? '-'
  return {
    key: (p) => p.id,
    text: (p) => [
      fmtDate(p.date), name(p), PAYMENT_KIND_LABELS[p.kind] ?? p.kind, p.note ?? '', centsSearchText(p.amountCents),
      p.designatedMonth ? monthLabel(p.designatedMonth) : '',
    ].join(' '),
    columns: [
      { id: 'date', label: 'Datum', value: (p) => p.date, format: 'date' },
      { id: 'tenancy', label: 'Mietverhältnis', value: (p) => (names.has(p.tenancyId) ? name(p) : null) },
      { id: 'kind', label: 'Art', value: (p) => PAYMENT_KIND_LABELS[p.kind] ?? p.kind },
      { id: 'amount', label: 'Betrag', value: (p) => p.amountCents, format: 'cents' },
      { id: 'month', label: 'Für Monat', value: (p) => (p.designatedMonth ? monthLabel(p.designatedMonth) : null), in: ['print', 'csv'] },
      { id: 'purpose', label: 'Zweck', value: purpose, in: ['print', 'csv'] },
      { id: 'note', label: 'Notiz', value: (p) => p.note ?? null, in: ['print', 'csv'] },
    ],
    groupings: [
      { id: 'tenancy', label: 'Mietverhältnis', none: 'Ohne Mietverhältnis', of: (p) => (names.has(p.tenancyId) ? { key: p.tenancyId, label: name(p) } : null) },
      { id: 'kind', label: 'Art', of: (p) => ({ key: p.kind, label: PAYMENT_KIND_LABELS[p.kind] ?? p.kind }) },
      { id: 'month', label: 'Monat des Eingangs', of: (p) => ({ key: p.date.slice(0, 7), label: monthLabel(p.date.slice(0, 7)), order: p.date.slice(0, 7) }) },
    ],
    sums: [{ label: 'Summe', format: 'cents', of: (list) => list.reduce((a, p) => a + p.amountCents, 0) }],
    filters: PAYMENT_KIND_OPTIONS.map((o) => ({ id: `kind-${o.value}`, label: PAYMENT_KIND_LABELS[o.value], group: 'Art', test: (p: PaymentListItem) => p.kind === o.value })),
  }
}
