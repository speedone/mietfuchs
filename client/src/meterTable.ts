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
  text: (r) => [r.meter.name, r.meter.meterNumber ?? '', r.meter.marketLocation ?? '', r.place, typeLabel(r.meter)].join(' '),
  columns: [
    { id: 'name', label: 'Zähler', value: (r) => r.meter.name },
    { id: 'number', label: 'Zählernummer', value: (r) => r.meter.meterNumber ?? null, in: ['print', 'csv'] },
    { id: 'place', label: 'Zuordnung', value: (r) => r.place },
    { id: 'type', label: 'Sparte', value: (r) => typeRank(r.meter), then: (r) => r.meter.name, show: (r) => typeLabel(r.meter) },
    // Innerhalb der Sparte nach Einheit (m³ und kWh unter „Sonstiges“, Durchsicht Schritt 2 K2); die Rangzahl ist einstellig
    { id: 'consumption', label: 'Verbrauch', value: (r) => `${typeRank(r.meter)} ${r.meter.unit}`, then: (r) => r.consumption, show: (r) => r.consumption, format: 'number' },
    { id: 'unit', label: 'Einheit', value: (r) => r.meter.unit || null, in: ['print', 'csv'] },
    { id: 'calibrated', label: 'geeicht bis Ende', value: (r) => (r.meter.calibratedUntil != null ? String(r.meter.calibratedUntil) : null), in: ['print', 'csv'] },
  ],
  // Keine Summe: Ein Hauptzähler misst, was die Wohnungszähler auch messen, und m³ und kWh lassen sich nicht zusammenzählen.
  groupings: [
    { id: 'type', label: 'Sparte', of: (r) => ({ key: r.meter.type, label: typeLabel(r.meter), order: typeRank(r.meter) }) },
    { id: 'place', label: 'Zuordnung', of: (r) => ({ key: r.meter.unitId ?? `haus:${r.place}`, label: r.place }) },
  ],
  filters: TYPES.map((t) => ({ id: `type-${t}`, label: METER_TYPE_LABELS[t], group: 'Sparte', test: (r: MeterTableRow) => r.meter.type === t })),
}

// #1263: Die Spalte „Marktlokation“ gibt es nur, wo eine eingetragen ist; sonst bleiben Druck und Datei, wie sie sind.
const withMarketLocation: TableSpec<MeterTableRow> = {
  ...meterTableSpec,
  columns: [...meterTableSpec.columns, { id: 'marketLocation', label: 'Marktlokation', value: (r) => r.meter.marketLocation ?? null, in: ['print', 'csv'] }],
}
export const meterTableSpecOf = (rows: readonly MeterTableRow[]): TableSpec<MeterTableRow> =>
  rows.some((r) => r.meter.marketLocation) ? withMarketLocation : meterTableSpec
