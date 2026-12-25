// Das leere Ableseformular zum Ausdrucken (#320). Reine Anzeige: Gruppierung der Zähler, letzter Stand und
// Kennzeichnung der Eichfrist, ohne eigene Datenhaltung. Ein Feld „Einbauort“ gibt es am Zähler nicht, deshalb
// gilt `name` als Bezeichnung und Ort.
import type { HeatingPlant, Meter, Reading, Unit } from './types'
import { METER_TYPE_LABELS } from './types'
import { isRetired, lastReadingOf } from '../../shared/meterState.ts'
import { localDay } from '../../shared/today.ts'

export type SheetOptions = {
  /** Fernablesbare Zähler (`remoteReadable`) aufführen. */
  remote: boolean
  /** Heizkostenverteiler aufführen. */
  hca: boolean
  /** Nur die Zähler dieser Wohnung (Mieterwechsel); `null` heißt das ganze Objekt. */
  unitId: string | null
}

export const DEFAULT_SHEET_OPTIONS: SheetOptions = { remote: true, hca: true, unitId: null }

export type CalibrationMark = { kind: 'overdue' | 'ending'; year: number }

/**
 * Die Eichfrist endet mit dem Ende des Jahres `calibratedUntil` (§ 34 Abs. 2 MessEV; das Feld ist das Ergebnis von
 * `calibrationEnd` in shared/calibration.ts und wird nicht noch einmal gerechnet). Abgelaufen: vor dem laufenden
 * Jahr. „Endet“: im laufenden oder im folgenden Jahr. Heizkostenverteiler sind nicht eichpflichtig.
 */
export function calibrationMark(meter: Pick<Meter, 'type' | 'calibratedUntil'>, year: number): CalibrationMark | null {
  const until = meter.calibratedUntil
  if (meter.type === 'hkv' || until === null || until === undefined) return null
  if (until < year) return { kind: 'overdue', year: until }
  if (until <= year + 1) return { kind: 'ending', year: until }
  return null
}

export type SheetRow = {
  id: string
  name: string
  meterNumber: string
  typeLabel: string
  unit: string
  last: { value: number; lowValue?: number; date: string } | null
  // Zwei Tarife (#1023): zwei Stände zum Eintragen
  twoTariffs: boolean
  mark: CalibrationMark | null
}

export type SheetGroup = { key: string; title: string; rows: SheetRow[] }

export type ReadingSheet = { groups: SheetGroup[]; count: number }

function lastReading(meterId: string, readings: readonly Reading[]): SheetRow['last'] {
  const last = lastReadingOf(meterId, readings)
  return last === null ? null : { value: last.value, ...(last.lowValue != null ? { lowValue: last.lowValue } : {}), date: last.date }
}

/** Die Wohnungen, an denen eigene Zähler hängen (ohne die der Heizanlage): nur für sie gibt es ein Blatt. */
export function unitsWithMeters(units: readonly Unit[], meters: readonly Meter[]): Unit[] {
  return units.filter((u) => meters.some((m) => m.unitId === u.id && !m.heatingPlantId))
}

export function buildReadingSheet(input: {
  meters: readonly Meter[]
  readings: readonly Reading[]
  units: readonly Unit[]
  plants: readonly HeatingPlant[]
  /** Heute (JJJJ-MM-TT): das laufende Jahr für die Eichfrist, Obergrenze der Stände, Betrieb der Anlagen. */
  today: string
  options: SheetOptions
}): ReadingSheet {
  const { options, today } = input
  const year = Number(today.slice(0, 4))
  // Stände nach heute sind kein „letzter Stand“.
  const readings = input.readings.filter((r) => r.date <= today)
  const wanted = input.meters.filter((m) => {
    if (isRetired(m, input.meters, readings, input.plants, today)) return false
    if (options.unitId !== null && (m.unitId !== options.unitId || m.heatingPlantId)) return false
    if (!options.remote && m.remoteReadable === true) return false
    if (!options.hca && m.type === 'hkv') return false
    return true
  })
  const row = (m: Meter): SheetRow => ({
    id: m.id,
    name: m.name,
    meterNumber: m.meterNumber ?? '',
    typeLabel: METER_TYPE_LABELS[m.type],
    unit: m.unit,
    last: lastReading(m.id, readings),
    twoTariffs: m.twoTariffs === true,
    mark: calibrationMark(m, year),
  })
  const groups: SheetGroup[] = []
  const add = (key: string, title: string, list: Meter[]) => {
    if (list.length > 0) groups.push({ key, title, rows: list.map(row) })
  }
  const inPlant = (m: Meter) => !!m.heatingPlantId
  add('house', 'Hauptzähler (Haus)', wanted.filter((m) => m.unitId === null && !inPlant(m)))
  const known = new Set(input.units.map((u) => u.id))
  for (const u of input.units) add(`unit:${u.id}`, u.name, wanted.filter((m) => m.unitId === u.id && !inPlant(m)))
  add('unknown', 'Ohne bekannte Wohnung', wanted.filter((m) => m.unitId !== null && !known.has(m.unitId)))
  const plantIds = new Set(input.plants.map((p) => p.id))
  for (const p of input.plants) add(`plant:${p.id}`, `Heizanlage ${p.name}`, wanted.filter((m) => m.heatingPlantId === p.id && m.unitId === null))
  add('plant', 'Heizanlage', wanted.filter((m) => inPlant(m) && m.unitId === null && !plantIds.has(m.heatingPlantId ?? '')))
  return { groups, count: groups.reduce((n, g) => n + g.rows.length, 0) }
}

/** Heute als JJJJ-MM-TT nach der Ortszeit (nicht UTC), wie der Nutzer den Tag sieht. */
export function todayIso(now: Date = new Date()): string {
  return localDay(now)
}
