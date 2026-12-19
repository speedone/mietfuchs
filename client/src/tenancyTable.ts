// Sortierung und Suche der Mietverhältnisse (#1051, Entwurf 2026-12-19-tabellen-design.md, Abschnitt 2): eine Ansicht für
// beide Tabellen (laufende, frühere). Sortiert wird nach dem Wert, den die Zeile zeigt: heute, nach dem Auszug am letzten
// Tag (`scheduleDay`). Rein, „heute“ kommt herein.
import type { Tenancy, Unit } from '../../shared/types.ts'
import { tenantNumberLine } from './tenantNumber'
import { centsSearchText, type TableSpec } from './tableView'
import { scheduleNow, scheduleDay } from './tenancyModel'
import { rentIn } from './occupancy'

const atDay = <T extends { from: string }>(rows: readonly T[] | undefined, day: string): T | null => scheduleNow(rows ?? [], day).current

// Monatsstaffeln wie die Belegung (`rentIn`, occupancy.ts): im Monat der Zeile, und im Einzugsmonat gilt eine erste Stufe ab
// dem Folgemonat schon (K7: sonst sortierte eine angezeigte Miete als leer). Die Vorauszahlung ist die Summe mit
// Heizung und Pauschale; `null` ohne Staffel.
const monthOf = (t: Tenancy, today: string): string => scheduleDay(t, today).slice(0, 7)
export function tenancyRentAt(t: Tenancy, today: string): number | null {
  return rentIn(t.baseRents, monthOf(t, today), t.start.slice(0, 7))
}
export function tenancyPrepaymentAt(t: Tenancy, today: string): number | null {
  const month = monthOf(t, today)
  const parts = [t.prepayments, t.heatingPrepayments, t.flatRates].map((list) => rentIn(list, month, t.start.slice(0, 7))).filter((x) => x !== null)
  return parts.length === 0 ? null : parts.reduce((a, b) => a + b, 0)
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
