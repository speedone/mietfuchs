// Bericht „Zähler“ (#1262), als reine Regel: alle Zähler eines oder mehrerer Objekte, je Zählerart eine Tabelle, mit letztem Stand.
// Keine Summe: Ein Hauptzähler misst, was die Wohnungszähler auch messen. Sind HT und NT als zwei Zähler angelegt, sind es zwei
// Zeilen; ein Zähler mit zwei Tarifen (#1023) nennt beide Stände unter der Summe.
import { csvField, textField } from '../../shared/csv.ts'
import { isRetired, lastReadingOf } from '../../shared/meterState.ts'
import { METER_TYPE_LABELS } from '../../shared/wording.ts'
import { fmtDate } from './api'
import { occupancyRows } from './occupancy'
import type { PrintList } from './printList'
import { meterTest, stateTest, unitTest, type GroupingId, type MeterPlace, type ReportFilter, type UnitFacts } from './reportFilter'
import { printTable, reportTable, type ReportColumn, type ReportTable } from './reportList'
import { namesText } from './tenantResultsView'
import { tariffNote } from './tariffInput'
import type { HeatingPlant, Meter, MeterType, Reading, Tenancy, Unit } from './types'
import { unitFactsOf } from './unitFacts'

export const HOUSE_MAIN = 'Haus (Hauptzähler)'
export const HOUSE_PART = 'Haus (Teil des Hauses)'
export const METERS_TITLE = 'Zähler'
export const METERS_VACANT_NOTE = 'Hauptzähler und Zähler leerer Wohnungen melden meist Sie selbst dem Versorger; beides wählen Sie unter „Filter“ zusammen. Ist der Allgemeinstrom als „Teil des Hauses“ eingetragen, wählen Sie „Zähler für einen Teil des Hauses“ dazu. Leer ist, was heute weder vermietet noch selbst genutzt ist, auch ein Laden oder eine Garage.'

export type MetersPart = {
  id: string; name: string; units: readonly Unit[]; tenancies: readonly Tenancy[]; meters: readonly Meter[]; readings: readonly Reading[]; plants: readonly HeatingPlant[]
  archivedOn: string | null
}
// `place`: genau einer je Zähler; `room`: „Zimmer von …“, denn „Zimmer 1“ gibt es in mehreren Wohnungen (wie der Leerstandsbericht)
export type MeterLine = { key: string; part: MetersPart; meter: Meter; place: MeterPlace; where: string; room: string | null; facts: UnitFacts | null; last: Reading | null; retired: boolean }
export type MetersTable = { title: string; table: ReportTable; lines: readonly MeterLine[]; across: boolean }
export type MetersBlock = { id: string; name: string; count: string; tables: MetersTable[] }
export type MetersView = { grouped: boolean; lines: MeterLine[]; blocks: MetersBlock[]; notes: string[]; empty: boolean }

const TYPES: readonly MeterType[] = ['kaltwasser', 'warmwasser', 'waerme', 'hkv', 'strom', 'sonstig']
const countText = (n: number): string => `${n} Zähler`

// Alle Zähler in der Reihenfolge des Blatts: Objekt, dann Hauptzähler, Teile des Hauses, Einheiten in ihrer Reihenfolge, Heizanlage
export function meterLines(parts: readonly MetersPart[], today: string): MeterLine[] {
  return parts.flatMap((part) => {
    const facts = unitFactsOf(part.units, today)
    const free = new Map(occupancyRows(part.units, part.tenancies, today).map((r) => [r.unitId, r.free]))
    const order = new Map(part.units.map((u, i) => [u.id, i]))
    const names = new Map(part.units.map((u) => [u.id, u.name]))
    const flats = new Map(part.units.flatMap((u) => (u.parentUnitId ? [[u.id, `Zimmer von ${names.get(u.parentUnitId) ?? ''}`] as const] : [])))
    const plants = new Map(part.plants.map((p) => [p.id, p.name]))
    // Stände nach heute sind kein letzter Stand
    const readings = part.readings.filter((r) => r.date <= today)
    const placeOf = (m: Meter): [MeterPlace, string, number] => {
      if (m.heatingPlantId) return ['plant', ['Heizanlage', plants.get(m.heatingPlantId)].filter(Boolean).join(' '), 1e6]
      if (m.unitId === null) return m.scope === 'common' ? ['part', HOUSE_PART, -1] : ['main', HOUSE_MAIN, -2]
      return [free.get(m.unitId) === true ? 'vacant' : 'occupied', names.get(m.unitId) ?? 'Unbekannte Wohnung', order.get(m.unitId) ?? 1e5]
    }
    return part.meters.map((meter, i) => {
      const [place, where, rank] = placeOf(meter)
      const line: MeterLine = {
        key: `${part.id}|${meter.id}`, part, meter, place, where, room: flats.get(meter.unitId ?? '') ?? null, facts: meter.unitId === null ? null : facts.get(meter.unitId) ?? null,
        last: lastReadingOf(meter.id, readings), retired: isRetired(meter, part.meters, readings, part.plants, today),
      }
      return { line, rank, i }
    }).sort((a, b) => TYPES.indexOf(a.line.meter.type) - TYPES.indexOf(b.line.meter.type) || a.rank - b.rank || a.i - b.i).map((x) => x.line)
  })
}

// Der Wert, wie er abgelesen wurde, mit geschütztem Leerzeichen vor der Einheit
const lastCell = (l: MeterLine): string[] => {
  const { last, meter } = l
  if (last === null) return ['noch nicht abgelesen', meter.unit ? `zählt ${meter.unit}` : '']
  return [`${last.value.toLocaleString('de-DE', { maximumFractionDigits: 3 })}${meter.unit ? `\u00a0${meter.unit}` : ''}`, tariffNote(last) ?? '', `${fmtDate(last.date)}${last.estimated ? ', geschätzt' : ''}`]
}
const columnsFor = (lines: readonly MeterLine[], across: boolean): ReportColumn<MeterLine>[] => [
  ...(across ? [{ label: 'Objekt', lines: (l: MeterLine) => [l.part.name] }] : []),
  { label: 'Zähler', lines: (l) => [l.meter.name, l.retired ? 'ausgebaut' : ''] },
  { label: 'Zählernummer', lines: (l) => [l.meter.meterNumber ?? ''] },
  ...(lines.some((l) => l.meter.marketLocation) ? [{ label: 'Marktlokation', lines: (l: MeterLine) => [l.meter.marketLocation ?? ''] }] : []),
  { label: 'Zuordnung', lines: (l) => [l.where, l.room ?? '', l.place === 'vacant' ? 'steht leer' : ''] },
  { label: 'Letzter Stand', num: true, wraps: true, lines: lastCell },
]
// Zum Eintragen von Hand, nur auf dem Blatt
const FILL_COLUMNS: readonly ReportColumn<MeterLine>[] = ['Abgelesen am', 'Neuer Stand'].map((label) => ({ label, fill: true, lines: () => [] }))

export function metersView(parts: readonly MetersPart[], all: readonly MeterLine[], filter: ReportFilter, grouping: GroupingId, several: boolean, withRetired: boolean): MetersView {
  const [type, place, unit] = [meterTest(filter), stateTest(filter, 'meterPlace'), unitTest(filter)]
  const matching = all.filter((l) => (type === null || type(l.meter.type)) && (place === null || place(l.place)))
  const wanted = matching.filter((l) => unit === null || (l.facts !== null && unit(l.facts)))
  const lines = wanted.filter((l) => withRetired || !l.retired)
  const retired = withRetired ? [] : wanted.filter((l) => l.retired)
  // Den Allgemeinstromzähler rät das Formular als „Teil des Hauses“ einzutragen; wer nur Hauptzähler wählt, vermisste ihn sonst still
  const partLeft = place !== null && place('main') && !place('part') && unit === null ? all.filter((l) => l.place === 'part' && !l.retired && (type === null || type(l.meter.type))) : []
  const nameOf = (l: MeterLine): string => (several ? `${l.meter.name} (${l.part.name})` : l.meter.name)
  const grouped = parts.length > 1 && (grouping === 'property' || !several)
  const tablesOf = (own: readonly MeterLine[], name: string, across: boolean): MetersTable[] => TYPES.flatMap((t) => {
    const list = own.filter((l) => l.meter.type === t)
    const title = METER_TYPE_LABELS[t]
    return list.length === 0 ? [] : [{ title, lines: list, across, table: reportTable(name === '' ? title : `${title}: ${name}`, columnsFor(list, across), list, (l) => l.key) }]
  })
  const blocks: MetersBlock[] = grouped
    ? parts.flatMap((p) => { const own = lines.filter((l) => l.part === p); return own.length === 0 ? [] : [{ id: p.id, name: p.name, count: countText(own.length), tables: tablesOf(own, p.name, false) }] })
    : lines.length > 0 ? [{ id: 'all', name: '', count: countText(lines.length), tables: tablesOf(lines, '', several) }] : []
  const without = several && filter.filters.length === 0 && unit === null ? parts.filter((p) => p.meters.length === 0).map((p) => p.name) : []
  return {
    grouped, lines, blocks, empty: lines.length === 0,
    notes: [
      ...(partLeft.length > 0 ? [`Zähler für einen Teil des Hauses sind keine Hauptzähler und deshalb nicht dabei: ${namesText(partLeft.map(nameOf))}. Wählen Sie dazu „Zähler für einen Teil des Hauses“.`] : []),
      ...(retired.length > 0 ? [`Ausgebaute Zähler sind nicht dabei: ${namesText(retired.map(nameOf))}.`] : []),
      ...(without.length > 0 ? [`Ohne Zähler und deshalb nicht gezeigt: ${namesText(without)}.`] : []),
      ...(unit !== null && matching.some((l) => l.facts === null) ? ['Mit einem Filter nach Nutzungsart oder Wohnfläche ohne die Zähler des Hauses.'] : []),
      ...parts.filter((p) => p.archivedOn !== null && lines.some((l) => l.part === p)).map((p) => `${several ? `${p.name}: ` : ''}Archiviert seit ${fmtDate(p.archivedOn ?? '')}.`),
    ],
  }
}

// ---------- Datei und Blatt ----------

// Die Kopfzeile fällt unter die Zusage der übrigen Dateien (docs/daten-backup.md)
export const METERS_CSV_HEADER = 'Objekt;Zählerart;Zähler;Zählernummer;Zuordnung;Belegung;Letzter Stand;Einheit;Abgelesen am;Geschätzt;Ausgebaut;Marktlokation;Davon NT'
export function metersCsv(v: Pick<MetersView, 'lines'>): string {
  const rows = v.lines.map((l) => [
    textField(l.part.name), csvField(METER_TYPE_LABELS[l.meter.type]), textField(l.meter.name), textField(l.meter.meterNumber ?? ''), textField([l.where, l.room].filter(Boolean).join(', ')),
    l.place === 'vacant' ? 'leer' : l.place === 'occupied' ? 'belegt' : '', l.last === null ? '' : String(l.last.value).replace('.', ','), textField(l.meter.unit),
    l.last === null ? '' : fmtDate(l.last.date), l.last?.estimated ? 'ja' : '', l.retired ? 'ja' : '', textField(l.meter.marketLocation ?? ''),
    l.last?.lowValue == null ? '' : String(l.last.lowValue).replace('.', ','),
  ].join(';'))
  return `\ufeff${[METERS_CSV_HEADER, ...rows].join('\r\n')}\r\n`
}

export function metersPrint(v: MetersView, facts: PrintList['facts'], fill: boolean): PrintList {
  return {
    title: METERS_TITLE, facts, columns: [], rows: [], notes: v.notes,
    sections: v.blocks.flatMap((b) => b.tables.map((t) => {
      const title = b.name === '' ? t.title : `${b.name}: ${t.title}`
      return printTable(fill ? reportTable(t.table.label, [...columnsFor(t.lines, t.across), ...FILL_COLUMNS], t.lines, (l) => l.key) : t.table, title)
    })),
  }
}
