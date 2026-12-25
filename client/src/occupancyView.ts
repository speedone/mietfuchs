// „Belegung“ über mehrere Objekte, gefiltert und gruppiert (#1144), als reine Regel über den Zeilen aus occupancy.ts; dazu Blatt
// und Datei. Den Stand sagt allein occupancy.ts, hier wird nur weggelassen, geordnet und gezählt.
import { csvField, euro, textField } from '../../shared/csv.ts'
import { UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { fmtArea, fmtEuro } from './api'
import { INCLUDED_TEXT, type OccupancyRow, type OccupancyStatus, type OccupancyTenancy } from './occupancy'
import type { ParkingLine } from './occupancyParking'
import { onlyFree, unitTest, type GroupingId, type ReportFilter } from './reportFilter'
import type { PrintList } from './printList'

export type OccupancyPart = { id: string; name: string; rows: readonly OccupancyRow[]; parking?: readonly ParkingLine[] }
// `frame`: Die Wohnung passt selbst nicht und steht nur als Rahmen ihrer Zimmer da; sie zählt nirgends. `indent`: ein Zimmer
// unter seiner Wohnung.
export type OccupancyLine = { key: string; partId: string; property: string; label: string; flat: string | null; indent: boolean; frame: boolean; row: OccupancyRow }
// Ein Stellplatz am Mietverhältnis (#1276), nach den Einheiten; `place` die Einheit seines Mietverhältnisses
export type OccupancyParkingLine = { key: string; partId: string; property: string; place: string; line: ParkingLine }
export type OccupancyCounts = { units: number; free: number }
export type OccupancyBlock = { key: string; title: string | null; rows: OccupancyLine[]; parking: OccupancyParkingLine[]; counts: OccupancyCounts; sum: string }
export type OccupancyView = { blocks: OccupancyBlock[]; counts: OccupancyCounts; sum: string; rooms: boolean; frames: boolean; parking: number; withoutKind: UnkindedUnit[] }
// Eine Einheit ohne gewählte Art und ohne Fläche: Sie zählt als Wohnung, ist aber womöglich ein Stellplatz. Geraten wird nicht, eine
// Wohnung mit vergessener Fläche sieht genauso aus; wer nach Stellplätzen filtert, erfährt, dass sie fehlt.
export type UnkindedUnit = { key: string; unitId: string; partId: string; name: string }
export const maybeParking = (r: OccupancyRow): boolean => r.kind === null && r.areaM2 === null && !r.room && !r.hasRooms
export const WITHOUT_KIND_HEAD = 'Ohne gewählte Art und ohne Fläche, deshalb nicht dabei: '
export const WITHOUT_KIND_TAIL = '. Ist es ein Stellplatz, wählen Sie das in den Stammdaten an der Einheit bei „Was ist diese Einheit?“.'

// Die letzte nur für Stellplätze am Mietverhältnis: Ob der Platz bis dahin frei ist, steht nirgends
const LATER = 'Später vermietet'
const GROUPS = ['Vermietet', 'Selbst genutzt', 'Frei', LATER] as const
const groupOf = (s: OccupancyStatus): (typeof GROUPS)[number] => (s === 'self' ? 'Selbst genutzt' : s === 'free' || s === 'upcoming' ? 'Frei' : 'Vermietet')
const STATUS_WORDS: Record<OccupancyStatus, string> = { rented: 'vermietet', upcoming: 'frei', free: 'frei', self: 'selbst genutzt', rooms: 'über die Zimmer vermietet', withFlat: 'mit der Wohnung vermietet' }

const countsOf = (rows: readonly OccupancyLine[]): OccupancyCounts => ({ units: rows.filter((r) => !r.frame).length, free: rows.filter((r) => !r.frame && r.row.free).length })
const unitsText = (n: number): string => `${n} ${n === 1 ? 'Einheit' : 'Einheiten'}`
export const countsText = (c: OccupancyCounts): string => `${unitsText(c.units)}, ${c.free} frei`

// Laufende und spätere getrennt: Beim Mieterwechsel ist es oft derselbe Platz
function parkingText(lines: readonly OccupancyParkingLine[]): string {
  const later = lines.filter((l) => l.line.later).length
  const now = lines.length - later
  const places = (n: number): string => `${n === 1 ? 'Stellplatz' : 'Stellplätze'} am Mietverhältnis`
  const laterText = `${later} später ${later === 1 ? 'vermieteter' : 'vermietete'}`
  if (now === 0) return `${laterText} ${places(later)}`
  return `${now} ${places(now)}${later > 0 ? ` und ${laterText}` : ''}`
}
// Die Stellplätze am Mietverhältnis neben, nie in der Zahl der Einheiten
const withParking = (text: string, units: number, parking: readonly OccupancyParkingLine[]): string => (parking.length === 0 ? text : units === 0 ? parkingText(parking) : `${text}, dazu ${parkingText(parking)}`)

// Mit „Nur freie“ sind alle gezeigten frei; dann sagt erst die Zahl aller Einheiten (`of`) etwas
const freeText = (free: number, of: number): string => `${free} ${free === 1 ? 'freie Einheit' : 'freie Einheiten'} von ${of}`
export const FRAME_NOTE = 'Eine Wohnung, die nur wegen ihrer passenden Zimmer hier steht, zählt nicht mit.'

export function occupancyView(parts: readonly OccupancyPart[], filter: ReportFilter, grouping: GroupingId, several = parts.length > 1): OccupancyView {
  const unit = unitTest(filter)
  const free = onlyFree(filter)
  const passes = (r: OccupancyRow): boolean => (!free || r.free) && (!unit || unit({ kind: r.kind ?? 'wohnung', areaM2: r.areaM2 }))
  // Stellplätze am Mietverhältnis nur, wer nach Stellplätzen fragt; sie sind nie frei und haben keine Fläche. Steht die Einheit
  // selbst da, nennt sie ihren Stellplatz: So steht jeder genau einmal da (#1276).
  const wantsParking = filter.filters.includes('usage:stellplatz') && !free && unit !== null && unit({ kind: 'stellplatz', areaM2: null })
  const parkingOf = (p: OccupancyPart, withPlace: boolean): OccupancyParkingLine[] => {
    if (!wantsParking) return []
    const rows = new Map(p.rows.map((r) => [r.unitId, r]))
    return (p.parking ?? []).flatMap((line) => {
      const row = rows.get(line.unitId)
      return row !== undefined && passes(row) ? [] : [{ key: `${p.id}:parking:${line.tenancyId}`, partId: p.id, property: p.name, place: withPlace ? `${p.name} · ${line.place}` : line.place, line }]
    })
  }
  // `withFrames`: Wohnungen als Rahmen ihrer Zimmer nur, wo die Zimmer unter ihnen stehen
  const linesOf = (p: OccupancyPart, withPlace: boolean, withFrames: boolean): OccupancyLine[] => {
    const match = new Set(p.rows.filter(passes).map((r) => r.unitId))
    const frames = new Set(withFrames ? p.rows.flatMap((r) => (r.parentId !== null && match.has(r.unitId) && !match.has(r.parentId) ? [r.parentId] : [])) : [])
    const names = new Map(p.rows.map((r) => [r.unitId, r.name]))
    // Ein zugeordneter Stellplatz (#1313) trägt seine Miete selbst. Fehlt seine Einheit in dieser Ansicht, nennt sie die Wohnung
    const withItem = (r: OccupancyRow): OccupancyRow => (r.tenancies.some((t) => t.linkedParking && !match.has(t.linkedParking.unitId))
      ? { ...r, tenancies: r.tenancies.map((t) => (t.linkedParking && !match.has(t.linkedParking.unitId) ? { ...t, parkingItem: t.linkedParking.item } : t)) } : r)
    return p.rows.filter((r) => match.has(r.unitId) || frames.has(r.unitId)).map(withItem).map((row) => {
      const flat = row.parentId === null ? null : names.get(row.parentId) ?? null
      return {
        key: `${p.id}:${row.unitId}`, partId: p.id, property: p.name, flat, row, frame: !match.has(row.unitId), indent: withFrames && row.room,
        label: [...(withPlace ? [p.name] : []), ...(!withFrames && flat !== null ? [flat] : []), row.name].join(' · '),
      }
    })
  }
  // Nach Stand sagt schon die Überschrift, ob frei ist
  const sumOf = (counts: OccupancyCounts, of: number): string => (free ? freeText(counts.free, of) : countsText(counts))
  const block = (key: string, title: string | null, rows: OccupancyLine[], parking: OccupancyParkingLine[], of = 0): OccupancyBlock => {
    const counts = countsOf(rows)
    return { key, title, rows, parking, counts, sum: withParking(grouping === 'status' ? unitsText(counts.units) : sumOf(counts, of), counts.units, parking) }
  }
  let blocks: OccupancyBlock[]
  if (grouping === 'property') blocks = parts.map((p) => block(p.id, p.name, linesOf(p, false, true), parkingOf(p, false), p.rows.length))
  else if (grouping === 'status') {
    const all = parts.flatMap((p) => linesOf(p, several, false))
    const parking = parts.flatMap((p) => parkingOf(p, several))
    blocks = GROUPS.map((g) => block(g, g, all.filter((l) => groupOf(l.row.status) === g), parking.filter((l) => (l.line.later ? LATER : 'Vermietet') === g)))
  } else blocks = [block('alle', null, parts.flatMap((p) => linesOf(p, several, true)), parts.flatMap((p) => parkingOf(p, several)))]
  blocks = blocks.filter((b) => b.rows.length > 0 || b.parking.length > 0)
  const rows = blocks.flatMap((b) => b.rows)
  const counts = countsOf(rows)
  const parking = blocks.flatMap((b) => b.parking)
  // Nicht dabei nur wegen der Art: Als Stellplatz stünde die Einheit da, als Wohnung fällt sie heraus
  const withoutKind = filter.filters.includes('usage:stellplatz') && unit !== null && unit({ kind: 'stellplatz', areaM2: null })
    ? parts.flatMap((p) => p.rows.filter((r) => maybeParking(r) && (!free || r.free) && !passes(r)).map((r) => ({ key: `${p.id}:${r.unitId}`, unitId: r.unitId, partId: p.id, name: several ? `${p.name} · ${r.name}` : r.name })))
    : []
  return { blocks, counts, parking: parking.length, withoutKind, sum: withParking(sumOf(counts, parts.reduce((n, p) => n + p.rows.length, 0)), counts.units, parking), frames: rows.some((r) => r.frame), rooms: rows.some((r) => r.row.room) }
}

const runningTenancies = (r: OccupancyRow) => r.tenancies.filter((t) => t.state === 'current')

// Die Miete eines Stellplatzes steht in der Spalte der Kaltmiete, ist aber keine: Sie sagt es, wie die eigene Spalte der Datei
const PARKING_RENT = 'Stellplatzmiete'
// Die Miete heute, für Seite und Blatt gleich (#1276): je laufendem Mietverhältnis der eingetragene Betrag, darunter, was dazugehört
export type RentCell = { key: string; amount: string; notes: string[] }
const parkingNote = (p: NonNullable<OccupancyTenancy['parkingItem']>): string | null =>
  p.included ? 'Stellplatz in der Miete enthalten' : p.rentCents !== null ? `Stellplatz: ${fmtEuro(p.rentCents)}${p.rentNote ? `, ${p.rentNote}` : ''}` : null
export const unitRentCells = (r: OccupancyRow): RentCell[] => runningTenancies(r).map((t) => ({
  key: t.id, amount: t.asParking?.included ? INCLUDED_TEXT : t.rentCents !== null ? fmtEuro(t.rentCents) : 'nicht erfasst',
  notes: [t.asParking && !t.asParking.included ? PARKING_RENT : null, t.rentNote, t.parkingItem ? parkingNote(t.parkingItem) : null].filter((n) => typeof n === 'string'),
}))
export const parkingRentCell = (l: ParkingLine): RentCell | null =>
  l.later ? null : { key: l.tenancyId, amount: l.included ? INCLUDED_TEXT : l.rentCents !== null ? fmtEuro(l.rentCents) : 'nicht erfasst', notes: [...(l.included ? [] : [PARKING_RENT]), ...(l.rentNote ? [l.rentNote] : [])] }
const cellText = (cells: readonly RentCell[]): string => cells.flatMap((c) => [c.amount, ...c.notes]).join('\n')
export const PARKING_KIND = UNIT_KIND_LABELS.stellplatz
export const parkingPlace = (l: Pick<OccupancyParkingLine, 'place'>): string => `am Mietverhältnis: ${l.place}`

export function occupancyPrint(v: OccupancyView, facts: PrintList['facts'], notes: readonly string[] = []): PrintList {
  return {
    title: 'Belegung', facts, rows: [],
    ...(v.withoutKind.length > 0 ? { intro: [`${WITHOUT_KIND_HEAD}${v.withoutKind.map((u) => u.name).join(', ')}${WITHOUT_KIND_TAIL}`] } : {}),
    columns: [{ label: 'Einheit' }, { label: 'Art' }, { label: 'Fläche', num: true }, { label: 'Stand heute' }, { label: 'Kaltmiete heute', num: true, wraps: true }],
    sections: v.blocks.map((b) => ({
      title: b.title === null ? null : `${b.title} (${b.sum})`,
      groups: [{ head: null, rows: [...b.rows.map((l) => [
        l.indent ? `↳ ${l.label}` : l.label, l.row.kindLabel ?? '', l.row.areaM2 !== null ? fmtArea(l.row.areaM2) : '', [l.row.text, ...l.row.notes].join('\n'),
        cellText(unitRentCells(l.row)),
      ]), ...b.parking.map((l) => {
        const rent = parkingRentCell(l.line)
        return [`${l.line.title}\n${parkingPlace(l)}`, PARKING_KIND, '', [l.line.text, ...l.line.notes].join('\n'), rent ? cellText([rent]) : '']
      })] }],
    })),
    total: v.sum,
    notes: [...(v.frames ? [FRAME_NOTE] : []), ...(v.rooms ? ['Zimmer zählen als eigene Einheit.'] : []), ...notes],
  }
}

// Die Form ist beschrieben in docs/daten-backup.md, „Exporte und ihre Form“: neue Spalten nur am Ende. `Stand` hat feste Werte,
// `Hinweis` ist der Satz der Anzeige. Eine Wohnung, die nur als Rahmen ihrer Zimmer dasteht, fehlt.
// Die beiden Spalten am Ende (#1276) nennen den Stellplatz am Mietverhältnis: in der Zeile der Einheit oder, gefiltert nach
// Stellplätzen, in seiner eigenen. Seine Miete steht nie unter „Kaltmiete (EUR)“ und in jeder Datei nur einmal.
export const OCCUPANCY_CSV_HEADER = 'Objekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis;Stellplatz am Mietverhältnis;Stellplatzmiete (EUR)'
export function occupancyCsv(v: OccupancyView): string {
  const lines = v.blocks.flatMap((b) => [...b.rows.filter((l) => !l.frame).map(({ property, flat, row }) => {
    // Ein zugeordneter Stellplatz (#1313) nennt seine Miete in der Spalte der Stellplätze, wie der Posten in eigener Zeile
    const running = runningTenancies(row)
    const contracts = running.filter((t) => t.asParking === undefined)
    const parking = running.flatMap((t) => (t.asParking ? [{ label: row.name, rentCents: t.rentCents }] : t.parkingItem && (t.parkingItem.included || t.parkingItem.rentCents !== null) ? [t.parkingItem] : []))
    const parkingRents = parking.flatMap((p) => (p.rentCents !== null ? [p.rentCents] : []))
    const rent = contracts.length > 0 && contracts.every((t) => t.rentCents !== null) ? contracts.reduce((sum, t) => sum + (t.rentCents ?? 0), 0) : null
    return [
      textField(property), textField(flat ?? row.name), flat !== null ? textField(row.name) : '', csvField(row.kindLabel ?? ''),
      row.areaM2 !== null ? String(Number(row.areaM2.toFixed(3))).replace('.', ',') : '', STATUS_WORDS[row.status],
      textField(running.map((t) => t.tenantName).join(', ')), rent !== null ? euro(rent) : '', textField([row.text, ...row.notes].join(', ')),
      textField(parking.map((p) => p.label || 'Stellplatz').join(', ')), parkingRents.length > 0 ? euro(parkingRents.reduce((sum, c) => sum + c, 0)) : '',
    ].join(';')
  }), ...b.parking.map(({ property, line }) => [
      textField(property), textField(line.flat ?? line.unitName), line.flat !== null ? textField(line.unitName) : '', csvField(PARKING_KIND), '', line.later ? 'später vermietet' : STATUS_WORDS.rented,
      line.later ? '' : textField(line.tenantName), '', textField([line.text, ...(line.included ? [INCLUDED_TEXT] : []), ...line.notes].join(', ')),
      textField(line.label || 'Stellplatz'), line.rentCents !== null ? euro(line.rentCents) : '',
    ].join(';'))])
  return `\ufeff${[OCCUPANCY_CSV_HEADER, ...lines].join('\r\n')}\r\n`
}
