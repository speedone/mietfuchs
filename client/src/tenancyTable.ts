// Sortierung und Suche der Mietverhältnisse (#1051, Entwurf 2026-12-19-tabellen-design.md, Abschnitt 2): eine Ansicht für
// beide Tabellen (laufende, frühere). Sortiert wird nach dem Wert, den die Zeile zeigt: heute, nach dem Auszug am letzten
// Tag (`scheduleDay`). Rein, „heute“ kommt herein.
import type { Tenancy, Unit } from '../../shared/types.ts'
import { tenantNumberLine } from './tenantNumber'
import { centsSearchText, type TableSpec } from './tableView'
import { costModelBadge, scheduleNow, scheduleDay } from './tenancyModel'
import { tenancyPhase } from './tenancyList'
import { rentIn } from './occupancy'
import { personStages } from '../../shared/personStages.ts'
import { INCLUSIVE_NOTE } from './unitTable'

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
const personsAt = (t: Tenancy, today: string): number | null => atDay(personStages(t), scheduleDay(t, today))?.persons ?? null

// Ob die Miete Nebenkosten enthält: dann zählt sie nicht zur Summe der Kaltmieten (wie in der Tabelle der Wohnungen).
const inclusive = (t: Tenancy): boolean => t.costModel === 'inclusive' || t.heatingModel === 'inclusive'
const sumOf = (list: readonly (number | null)[]): number | null => { const known = list.filter((c) => c !== null); return known.length === 0 ? null : known.reduce((a, b) => a + b, 0) }

export function tenancyTableSpec(units: readonly Unit[], today: string): TableSpec<Tenancy> {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const runningOf = (list: readonly Tenancy[]) => list.filter((t) => tenancyPhase(t, today) === 'current')
  // Was in den Summen von heute fehlt, nur wenn etwas fehlt
  const others = (list: readonly Tenancy[]): (string | null)[] => {
    const count = (phase: string) => list.filter((t) => tenancyPhase(t, today) === phase).length
    const [future, former] = [count('future'), count('former')]
    return [future > 0 ? `ohne ${future} ${future === 1 ? 'künftiges' : 'künftige'}` : null, former > 0 ? `ohne ${former} ${former === 1 ? 'früheres' : 'frühere'}` : null]
  }
  const missing = (n: number): string | null => (n > 0 ? `${n} nicht erfasst` : null)
  const joined = (parts: (string | null)[]): string | null => parts.filter((p) => p !== null).join(', ') || null
  return {
    key: (t) => t.id,
    text: (t) => [
      t.tenantName, tenantNumberLine(t) ?? '', unitName.get(t.unitId) ?? '', t.email ?? '', t.phone ?? '',
      ...[tenancyRentAt(t, today), tenancyPrepaymentAt(t, today)].flatMap((c) => (c === null ? [] : [centsSearchText(c)])),
    ].join(' '),
    columns: [
      { id: 'tenant', label: 'Mieter', value: (t) => t.tenantName },
      { id: 'number', label: 'Mieternummer', value: (t) => t.tenantNumber ?? null, in: ['print', 'csv'] },
      { id: 'unit', label: 'Wohnung', value: (t) => unitName.get(t.unitId) ?? null },
      { id: 'persons', label: 'Personen', value: (t) => personsAt(t, today), format: 'number' },
      { id: 'start', label: 'Zeitraum', value: (t) => t.start, in: ['sort'] },
      { id: 'moveIn', label: 'Einzug', value: (t) => t.start, format: 'date', in: ['print', 'csv'] },
      { id: 'moveOut', label: 'Auszug', value: (t) => t.end ?? null, format: 'date', in: ['print', 'csv'] },
      { id: 'rent', label: 'Kaltmiete je Monat', value: (t) => tenancyRentAt(t, today), format: 'cents' },
      { id: 'prepayment', label: 'Vorauszahlung je Monat', value: (t) => tenancyPrepaymentAt(t, today), format: 'cents' },
      { id: 'costModel', label: 'Betriebskosten', value: (t) => costModelBadge(t.costModel, t.heatingModel), in: ['print', 'csv'] },
      { id: 'email', label: 'E-Mail', value: (t) => t.email ?? null, in: ['print', 'csv'] },
      { id: 'phone', label: 'Telefon', value: (t) => t.phone ?? null, in: ['print', 'csv'] },
    ],
    groupings: [
      { id: 'unit', label: 'Wohnung', none: 'Ohne Wohnung', of: (t) => { const name = unitName.get(t.unitId); return name === undefined ? null : { key: t.unitId, label: name } } },
      { id: 'costModel', label: 'Betriebskosten', of: (t) => { const badge = costModelBadge(t.costModel, t.heatingModel); return { key: badge ?? '', label: badge ?? 'Vorauszahlung mit Abrechnung', order: badge === null ? '' : badge } } },
      { id: 'year', label: 'Jahr des Einzugs', of: (t) => ({ key: t.start.slice(0, 4), label: t.start.slice(0, 4) }) },
    ],
    // Nur, was heute gezahlt wird: Ein beendetes und ein künftiges Mietverhältnis zeigen ihre Miete, sie ist aber keine von heute.
    sums: [
      { label: 'Kaltmiete heute', format: 'cents', of: (list) => sumOf(runningOf(list).filter((t) => !inclusive(t)).map((t) => tenancyRentAt(t, today))),
        note: (list) => {
          const n = runningOf(list).filter(inclusive).length
          return joined([n > 0 ? `ohne ${n} ${n === 1 ? 'Miete' : 'Mieten'} ${INCLUSIVE_NOTE}` : null, ...others(list), missing(runningOf(list).filter((t) => !inclusive(t) && tenancyRentAt(t, today) === null).length)])
        } },
      { label: 'Vorauszahlung heute', format: 'cents', of: (list) => sumOf(runningOf(list).map((t) => tenancyPrepaymentAt(t, today))),
        // Wer eine Inklusivmiete zahlt oder keine Nebenkosten schuldet, dem fehlt keine Vorauszahlung.
        note: (list) => joined([...others(list), missing(runningOf(list).filter((t) => costModelBadge(t.costModel, t.heatingModel) === null && tenancyPrepaymentAt(t, today) === null).length)]) },
    ],
    filters: [
      { id: 'current', label: 'Laufend', group: 'Stand', test: (t) => tenancyPhase(t, today) === 'current' },
      { id: 'future', label: 'Künftig', group: 'Stand', test: (t) => tenancyPhase(t, today) === 'future' },
      { id: 'former', label: 'Beendet', group: 'Stand', test: (t) => tenancyPhase(t, today) === 'former' },
    ],
  }
}
