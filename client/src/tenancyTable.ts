// Sortierung und Suche der Mietverhältnisse (#1051, Entwurf 2026-12-19-tabellen-design.md, Abschnitt 2): eine Ansicht für
// beide Tabellen (laufende, frühere). Sortiert wird nach dem Wert, den die Zeile zeigt: heute, nach dem Auszug am letzten
// Tag (`scheduleDay`). Rein, „heute“ kommt herein.
import type { Tenancy, Unit } from '../../shared/types.ts'
import { tenantNumberLine } from './tenantNumber'
import { centsSearchText, type TableSpec } from './tableView'
import { scheduleNow, scheduleDay } from './tenancyModel'

const atDay = <T extends { from: string }>(rows: readonly T[] | undefined, day: string): T | null => scheduleNow(rows ?? [], day).current

// Monatsstaffeln („JJJJ-MM“) vergleichen wie in `scheduleText` mit dem Tag. Die Kaltmiete und die Summe der Vorauszahlungen (mit Heizung und Pauschale) am Tag der Zeile; `null` ohne Staffel.
export function tenancyRentAt(t: Tenancy, today: string): number | null {
  return atDay(t.baseRents, scheduleDay(t, today))?.monthlyCents ?? null
}
export function tenancyPrepaymentAt(t: Tenancy, today: string): number | null {
  const day = scheduleDay(t, today)
  const parts = [atDay(t.prepayments, day), atDay(t.heatingPrepayments, day), atDay(t.flatRates, day)].filter((x) => x !== null)
  return parts.length === 0 ? null : parts.reduce((a, b) => a + b.monthlyCents, 0)
}
const personsAt = (t: Tenancy, today: string): number | null => atDay(t.personHistory, scheduleDay(t, today))?.persons ?? null

export function tenancyTableSpec(units: readonly Unit[], today: string): TableSpec<Tenancy> {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  return {
    key: (t) => t.id,
    text: (t) => [
      t.tenantName, tenantNumberLine(t) ?? '', unitName.get(t.unitId) ?? '', t.email ?? '', t.phone ?? '',
      ...[tenancyRentAt(t, today), tenancyPrepaymentAt(t, today)].flatMap((c) => (c === null ? [] : [centsSearchText(c)])),
    ].join(' '),
    columns: [
      { id: 'tenant', label: 'Mieter', value: (t) => t.tenantName },
      { id: 'unit', label: 'Wohnung', value: (t) => unitName.get(t.unitId) ?? null },
      { id: 'persons', label: 'Personen', value: (t) => personsAt(t, today) },
      { id: 'start', label: 'Zeitraum', value: (t) => t.start },
      { id: 'rent', label: 'Kaltmiete je Monat', value: (t) => tenancyRentAt(t, today) },
      { id: 'prepayment', label: 'Vorauszahlung je Monat', value: (t) => tenancyPrepaymentAt(t, today) },
    ],
  }
}
