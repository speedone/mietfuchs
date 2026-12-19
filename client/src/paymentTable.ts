// Sortierung, Suche und Filter der Zahlungseingänge (#1051, Entwurf Abschnitt 4). Filter und Sortierung gelten dem
// gespeicherten Wert, nicht dem Entwurf einer Zeile; eine Zeile mit offenem Entwurf hält die Seite fest (`pin`).
import type { PaymentListItem } from '../../shared/types.ts'
import { fmtDate } from './api'
import { monthLabel } from './monthText'
import { PAYMENT_KIND_LABELS, PAYMENT_KIND_OPTIONS } from './paymentForm'
import { centsSearchText, type TableSpec } from './tableView'

// `names`: Mietverhältnis → Name, wie die Zeile ihn zeigt
export function paymentTableSpec(names: ReadonlyMap<string, string>): TableSpec<PaymentListItem> {
  const name = (p: PaymentListItem) => names.get(p.tenancyId) ?? '-'
  return {
    key: (p) => p.id,
    text: (p) => [
      fmtDate(p.date), name(p), PAYMENT_KIND_LABELS[p.kind] ?? p.kind, p.note ?? '', centsSearchText(p.amountCents),
      p.designatedMonth ? monthLabel(p.designatedMonth) : '',
    ].join(' '),
    columns: [
      { id: 'date', label: 'Datum', value: (p) => p.date },
      { id: 'tenancy', label: 'Mietverhältnis', value: (p) => (names.has(p.tenancyId) ? name(p) : null) },
      { id: 'kind', label: 'Art', value: (p) => PAYMENT_KIND_LABELS[p.kind] ?? p.kind },
      { id: 'amount', label: 'Betrag', value: (p) => p.amountCents },
    ],
    filters: PAYMENT_KIND_OPTIONS.map((o) => ({ id: `kind-${o.value}`, label: PAYMENT_KIND_LABELS[o.value], group: 'Art', test: (p: PaymentListItem) => p.kind === o.value })),
  }
}
