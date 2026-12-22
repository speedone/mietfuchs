// „Belegung“ über mehrere Objekte, gefiltert und gruppiert (#1144), als reine Regel über den Zeilen aus occupancy.ts; dazu Blatt
// und Datei. Den Stand sagt allein occupancy.ts, hier wird nur weggelassen, geordnet und gezählt.
import { csvField, euro, textField } from '../../shared/csv.ts'
import { fmtArea, fmtEuro } from './api'
import type { OccupancyRow, OccupancyStatus } from './occupancy'
import { onlyFree, unitTest, type GroupingId, type ReportFilter } from './reportFilter'
import type { PrintList } from './printList'

export type OccupancyPart = { id: string; name: string; rows: readonly OccupancyRow[] }
// `frame`: Die Wohnung passt selbst nicht und steht nur als Rahmen ihrer Zimmer da; sie zählt nirgends. `indent`: ein Zimmer
// unter seiner Wohnung.
export type OccupancyLine = { key: string; partId: string; property: string; label: string; flat: string | null; indent: boolean; frame: boolean; row: OccupancyRow }
export type OccupancyCounts = { units: number; free: number }
export type OccupancyBlock = { key: string; title: string | null; rows: OccupancyLine[]; counts: OccupancyCounts; sum: string }
export type OccupancyView = { blocks: OccupancyBlock[]; counts: OccupancyCounts; sum: string; rooms: boolean; frames: boolean }

const GROUPS = ['Vermietet', 'Selbst genutzt', 'Frei'] as const
const groupOf = (s: OccupancyStatus): (typeof GROUPS)[number] => (s === 'self' ? 'Selbst genutzt' : s === 'free' || s === 'upcoming' ? 'Frei' : 'Vermietet')
const STATUS_WORDS: Record<OccupancyStatus, string> = { rented: 'vermietet', upcoming: 'frei', free: 'frei', self: 'selbst genutzt', rooms: 'über die Zimmer vermietet', withFlat: 'mit der Wohnung vermietet' }

const countsOf = (rows: readonly OccupancyLine[]): OccupancyCounts => ({ units: rows.filter((r) => !r.frame).length, free: rows.filter((r) => !r.frame && r.row.free).length })
const unitsText = (n: number): string => `${n} ${n === 1 ? 'Einheit' : 'Einheiten'}`
export const countsText = (c: OccupancyCounts): string => `${unitsText(c.units)}, ${c.free} frei`

// Mit „Nur freie“ sind alle gezeigten frei; dann sagt erst die Zahl aller Einheiten (`of`) etwas
const freeText = (free: number, of: number): string => `${free} ${free === 1 ? 'freie Einheit' : 'freie Einheiten'} von ${of}`
export const FRAME_NOTE = 'Eine Wohnung, die nur wegen ihrer passenden Zimmer hier steht, zählt nicht mit.'

export function occupancyView(parts: readonly OccupancyPart[], filter: ReportFilter, grouping: GroupingId, several = parts.length > 1): OccupancyView {
  const unit = unitTest(filter)
  const free = onlyFree(filter)
  const passes = (r: OccupancyRow): boolean => (!free || r.free) && (!unit || unit({ kind: r.kind ?? 'wohnung', areaM2: r.areaM2 }))
  // `withFrames`: Wohnungen als Rahmen ihrer Zimmer nur, wo die Zimmer unter ihnen stehen
  const linesOf = (p: OccupancyPart, withPlace: boolean, withFrames: boolean): OccupancyLine[] => {
    const match = new Set(p.rows.filter(passes).map((r) => r.unitId))
    const frames = new Set(withFrames ? p.rows.flatMap((r) => (r.parentId !== null && match.has(r.unitId) && !match.has(r.parentId) ? [r.parentId] : [])) : [])
    const names = new Map(p.rows.map((r) => [r.unitId, r.name]))
    return p.rows.filter((r) => match.has(r.unitId) || frames.has(r.unitId)).map((row) => {
      const flat = row.parentId === null ? null : names.get(row.parentId) ?? null
      return {
        key: `${p.id}:${row.unitId}`, partId: p.id, property: p.name, flat, row, frame: !match.has(row.unitId), indent: withFrames && row.room,
        label: [...(withPlace ? [p.name] : []), ...(!withFrames && flat !== null ? [flat] : []), row.name].join(' · '),
      }
    })
  }
  // Nach Stand sagt schon die Überschrift, ob frei ist
  const sumOf = (counts: OccupancyCounts, of: number): string => (free ? freeText(counts.free, of) : countsText(counts))
  const block = (key: string, title: string | null, rows: OccupancyLine[], of = 0): OccupancyBlock => {
    const counts = countsOf(rows)
    return { key, title, rows, counts, sum: grouping === 'status' ? unitsText(counts.units) : sumOf(counts, of) }
  }
  let blocks: OccupancyBlock[]
  if (grouping === 'property') blocks = parts.map((p) => block(p.id, p.name, linesOf(p, false, true), p.rows.length))
  else if (grouping === 'status') {
    const all = parts.flatMap((p) => linesOf(p, several, false))
    blocks = GROUPS.map((g) => block(g, g, all.filter((l) => groupOf(l.row.status) === g)))
  } else blocks = [block('alle', null, parts.flatMap((p) => linesOf(p, several, true)))]
  blocks = blocks.filter((b) => b.rows.length > 0)
  const rows = blocks.flatMap((b) => b.rows)
  const counts = countsOf(rows)
  return { blocks, counts, sum: sumOf(counts, parts.reduce((n, p) => n + p.rows.length, 0)), frames: rows.some((r) => r.frame), rooms: rows.some((r) => r.row.room) }
}

const runningTenancies = (r: OccupancyRow) => r.tenancies.filter((t) => t.state === 'current')

export function occupancyPrint(v: OccupancyView, facts: PrintList['facts'], notes: readonly string[] = []): PrintList {
  return {
    title: 'Belegung', facts, rows: [],
    columns: [{ label: 'Einheit' }, { label: 'Art' }, { label: 'Fläche', num: true }, { label: 'Stand heute' }, { label: 'Kaltmiete heute', num: true }],
    sections: v.blocks.map((b) => ({
      title: b.title === null ? null : `${b.title} (${b.sum})`,
      groups: [{ head: null, rows: b.rows.map((l) => [
        l.indent ? `↳ ${l.label}` : l.label, l.row.kindLabel ?? '', l.row.areaM2 !== null ? fmtArea(l.row.areaM2) : '', [l.row.text, ...l.row.notes].join('\n'),
        runningTenancies(l.row).map((t) => (t.rentCents !== null ? fmtEuro(t.rentCents) : 'nicht erfasst')).join('\n'),
      ]) }],
    })),
    total: v.sum,
    notes: [...(v.frames ? [FRAME_NOTE] : []), ...(v.rooms ? ['Zimmer zählen als eigene Einheit.'] : []), ...notes],
  }
}

// Die Form ist beschrieben in docs/daten-backup.md, „Exporte und ihre Form“: neue Spalten nur am Ende. `Stand` hat feste Werte,
// `Hinweis` ist der Satz der Anzeige. Eine Wohnung, die nur als Rahmen ihrer Zimmer dasteht, fehlt.
export const OCCUPANCY_CSV_HEADER = 'Objekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis'
export function occupancyCsv(v: OccupancyView): string {
  const lines = v.blocks.flatMap((b) => b.rows.filter((l) => !l.frame).map(({ property, flat, row }) => {
    const running = runningTenancies(row)
    const rent = running.length > 0 && running.every((t) => t.rentCents !== null) ? running.reduce((sum, t) => sum + (t.rentCents ?? 0), 0) : null
    return [
      textField(property), textField(flat ?? row.name), flat !== null ? textField(row.name) : '', csvField(row.kindLabel ?? ''),
      row.areaM2 !== null ? String(Number(row.areaM2.toFixed(3))).replace('.', ',') : '', STATUS_WORDS[row.status],
      textField(running.map((t) => t.tenantName).join(', ')), rent !== null ? euro(rent) : '', textField([row.text, ...row.notes].join(', ')),
    ].join(';')
  }))
  return `\ufeff${[OCCUPANCY_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}
