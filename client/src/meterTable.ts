// Sortierung, Suche und Filter der Zähler (#1051, Entwurf Abschnitt 5). Verbrauch ist nur innerhalb einer Sparte
// vergleichbar (m³, kWh, Einheiten): Der Kopf „Verbrauch“ sortiert nach Sparte, dann Verbrauch.
import type { Meter, MeterType } from '../../shared/types.ts'
import { METER_TYPE_LABELS } from './types'
import type { TableSpec } from './tableView'

// `place`: die Zuordnung, wie die Zeile sie zeigt; `consumption`: `null` bei zu wenig Ablesungen
export type MeterTableRow = { meter: Meter; place: string; consumption: number | null }

const TYPES = Object.keys(METER_TYPE_LABELS) as MeterType[]
const typeLabel = (m: Meter): string => METER_TYPE_LABELS[m.type] ?? m.type
// Unbekannte Sparten (alte Bestände) nach den bekannten
const typeRank = (m: Meter): number => { const i = TYPES.indexOf(m.type); return i < 0 ? TYPES.length : i }

export const meterTableSpec: TableSpec<MeterTableRow> = {
  key: (r) => r.meter.id,
  text: (r) => [r.meter.name, r.meter.meterNumber ?? '', r.place, typeLabel(r.meter)].join(' '),
  columns: [
    { id: 'name', label: 'Zähler', value: (r) => r.meter.name },
    { id: 'place', label: 'Zuordnung', value: (r) => r.place },
    { id: 'type', label: 'Sparte', value: (r) => typeRank(r.meter), then: (r) => r.meter.name },
    // Innerhalb der Sparte nach Einheit (m³ und kWh unter „Sonstiges“, Durchsicht Schritt 2 K2); die Rangzahl ist einstellig
    { id: 'consumption', label: 'Verbrauch', value: (r) => `${typeRank(r.meter)} ${r.meter.unit}`, then: (r) => r.consumption },
  ],
  filters: TYPES.map((t) => ({ id: `type-${t}`, label: METER_TYPE_LABELS[t], group: 'Sparte', test: (r: MeterTableRow) => r.meter.type === t })),
}
