// „Verbrauch je Wohnung“ (#1147), als reine Regel: Tabellen, Hinweise, Datei und Blatt. Den Verbrauch rechnet der Server
// (unitConsumption.ts), hier entsteht keine zweite Zahl außer Summe, Veränderung und je m². Addiert wird nur innerhalb eines Objekts,
// einer Zählerart und einer Einheit und nur, wo jede Wohnung ganz gemessen ist; Heizkostenverteiler und „Sonstiges“ nie. Ohne Wert
// oder ohne Vergleich steht ein Strich, der Grund in „Hinweise“.
import { knownUnit } from '../../shared/meterUnits.ts'
import { periodDays, periodLabel, periodMismatch } from '../../shared/period.ts'
import { METER_TYPE_LABELS } from '../../shared/wording.ts'
import { csvField, textField } from '../../shared/csv.ts'
import { fmtDate } from './api'
import { changeText, mismatchText } from './costComparison'
import type { PrintList } from './printList'
import { meterTest, unitTest, type GroupingId, type ReportFilter, type UnitFacts } from './reportFilter'
import { hintText, NO_AMOUNT, printTable, reportTable, type ReportCell, type ReportColumn, type ReportTable } from './reportList'
import { namesText } from './tenantResultsView'
import type { ConsumptionProblem, ConsumptionValue, MeterType, UnitConsumptionReport, UnitConsumptionRow } from './types'

export const CONSUMPTION_TITLE = 'Verbrauch je Wohnung'
export const CONSUMPTION_NOTE = 'Gerechnet aus den Ablesungen von heute wie auf der Seite „Zähler“ und im Umlageschlüssel „nach Verbrauch“: zwischen zwei Ablesungen gleichmäßig je Tag. Wo Ablesungen fehlen, steht nur, was gemessen ist; auf den ganzen Zeitraum hochgerechnet wird nichts.'
export const WATER_NOTE = 'Kalt- und Warmwasser stehen getrennt. Eine Kostenposition nach Verbrauch mit der Zählerart Kaltwasser verteilt nach beiden zusammen.'
export const HEAT_NOTE = 'Eine eigene Heizkostenabrechnung zählt den Verbrauch ihrer Heizperiode, und was ein Messdienst mitgeteilt hat, steht nur dort.'
export const HCA_NOTE = 'Heizkostenverteiler zählen Einheiten, keine Kilowattstunden. Sie gelten je Heizkörper und werden deshalb nicht über Wohnungen addiert.'

export type ConsumptionUnit = UnitFacts & { id: string; name: string; parentUnitId: string | null }
export type ConsumptionPart = { id: string; name: string; report: UnitConsumptionReport; units: readonly ConsumptionUnit[]; archivedOn: string | null }
export type ConsumptionLine = {
  key: string
  part: ConsumptionPart
  row: UnitConsumptionRow
  // Wohnung oder Name des Hauszählers
  place: string
  label: string
  previousLabel: string
  // Beide Zeiträume vergleichbar (`periodMismatch`) und ganz gemessen; sonst null
  change: { amount: number; text: string } | null
  perM2: number | null
  hints: string[]
}
export type ConsumptionTable = { title: string; table: ReportTable; notes: string[] }
export type ConsumptionBlock = { id: string; name: string; tables: ConsumptionTable[]; notes: string[] }
export type ConsumptionView = { grouped: boolean; lines: ConsumptionLine[]; blocks: ConsumptionBlock[]; notes: string[]; empty: boolean }

const TYPES: readonly MeterType[] = ['kaltwasser', 'warmwasser', 'waerme', 'hkv', 'strom', 'sonstig']
// Wie die Seite „Zähler“: der Verbrauch auf zwei Stellen, bewertete Einheiten auf drei
const digits = (row: Pick<UnitConsumptionRow, 'rated'>): number => (row.rated ? 3 : 2)
const rounded = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places + 0
const numberText = (n: number, places: number): string => rounded(n, places).toLocaleString('de-DE', { maximumFractionDigits: places })
// Mit geschütztem Leerzeichen, sonst bricht das Blatt die Einheit ab
const withUnit = (text: string, unit: string): string => (unit === '' ? text : `${text}\u00a0${unit}`)
const signed = (n: number, places: number): string => `${rounded(n, places) > 0 ? '+' : ''}${numberText(n, places)}`
const dayRange = (s: { from: string; to: string }): string => (s.from === s.to ? `am ${fmtDate(s.from)}` : `vom ${fmtDate(s.from)} bis ${fmtDate(s.to)}`)
const PLACES: Record<UnitConsumptionRow['place'], string> = { unit: 'Wohnung', house: 'Haus (Hauptzähler)', common: 'Haus (Teil des Hauses)', plant: 'Heizanlage' }
const PROBLEM_TEXT: Record<ConsumptionProblem['kind'], string> = {
  negative: 'Stand niedriger als der davor', replacement: 'Zählerwechsel ohne Endstand des alten Zählers', sameDay: 'zwei Ablesungen am selben Tag', future: 'Ablesung mit Datum in der Zukunft',
}

// Nicht ganz gemessen, aber es fehlt kein Tag (bis auf den Spielraum am Rand): Dann ist ein Stand zu prüfen, etwa nach einem Rücklauf
const toCheck = (v: ConsumptionValue): boolean => v.value !== null && !v.full && v.unread.length === 0 && v.gaps.length === 0 &&
  v.periodDays - v.coveredDays <= v.slack.reduce((a, s) => a + periodDays(s), 0)

// Ein getauschtes Gerät mit eigener Zeile: warum es nur einen Teil des Zeitraums gemessen hat oder gar nichts
function exchangeHint(v: ConsumptionValue, p: { from: string; to: string }, row: Pick<UnitConsumptionRow, 'replacedOn' | 'replacesSince'>): string[] {
  const { replacesSince: since, replacedOn: until } = row
  const none = v.value === null
  const parts = [
    ...(since !== null && since.day >= p.from ? [`${none ? 'erst ' : ''}${since.gap ? `ab der ersten Ablesung am ${fmtDate(since.day)}, davor ein anderer Zähler` : `ab dem Tausch am ${fmtDate(since.day)}`}`] : []),
    ...(until !== null && until.day < p.to ? [until.gap ? `bis zur letzten Ablesung am ${fmtDate(until.day)}, danach ein neuer Zähler` : `${none ? 'nur ' : ''}bis zum Tausch am ${fmtDate(until.day)}`] : []),
  ]
  return v.unread.length > 0 ? [] : none ? parts.slice(0, 1) : parts
}

// Was an einem Wert fehlt oder gerechnet ist, je ein Satzteil. Der Zähler steht nur dabei, wo die Zeile mehrere hat.
export function valueHints(v: ConsumptionValue, period: { from: string; to: string }, several: boolean, row: Pick<UnitConsumptionRow, 'replacedOn' | 'replacesSince'>): string[] {
  const exchange = exchangeHint(v, period, row)
  const at = (meter: string): string => (several ? `${meter} ` : '')
  return [
    ...v.unread.map((u) => `${at(u.meter)}${u.readings === 0 ? 'noch nie abgelesen' : u.readings === 1 && u.last ? `nur ein Stand (${fmtDate(u.last)}), kein Verbrauch` : u.last !== null && u.last < period.from ? `seit ${fmtDate(u.last)} nicht abgelesen` : 'für diesen Zeitraum nicht abgelesen'}`),
    ...v.gaps.map((g) => `${at(g.meter)}ohne Ablesung ${dayRange(g)}`),
    ...(v.value !== null && !v.full && !toCheck(v) && v.unread.length === 0 && v.gaps.length === 0 ? [[`gemessen an ${v.coveredDays} von ${v.periodDays} Tagen`, ...exchange].join(', ')] : exchange),
    ...v.problems.map((p) => `${at(p.meter)}${PROBLEM_TEXT[p.kind]}`),
    ...(v.estimated.length > 0 ? [`geschätzter Stand vom ${namesText(v.estimated.map(fmtDate))}`] : []),
    ...v.interpolated.map((e) => `Stand am ${fmtDate(e.day)} gerechnet zwischen den Ablesungen vom ${fmtDate(e.before)} und ${fmtDate(e.after)}`),
    ...v.slack.map((s) => `${dayRange(s)} nicht gemessen`),
  ]
}

function lineOf(part: ConsumptionPart, row: UnitConsumptionRow): ConsumptionLine {
  const { period, previous } = part.report
  const several = row.meters.length > 1
  const places = digits(row)
  const label = periodLabel(period)
  const previousLabel = periodLabel(previous)
  const { current, previous: before } = row
  const comparable = periodMismatch(previous, period) === null && current.full && before.full && current.value !== null && before.value !== null
  // Aus den gezeigten Zahlen, damit die Veränderung zu ihnen passt
  const now = rounded(current.value ?? 0, places)
  const then = rounded(before.value ?? 0, places)
  const facts = row.unitId === null ? undefined : part.units.find((u) => u.id === row.unitId)
  const area = facts?.areaM2 ?? null
  const known = row.type === 'waerme' && knownUnit(row.type, row.unit) !== null
  const said = (v: ConsumptionValue, p: { from: string; to: string }, name: string): string[] => { const h = valueHints(v, p, several, row); return h.length > 0 ? [`${name}: ${h.join('; ')}.`] : [] }
  const split = splitOf(row)
  return {
    key: `${part.id}|${period.key}|${row.key}`, part, row, label, previousLabel,
    place: row.place === 'unit' ? facts?.name ?? 'Unbekannte Wohnung' : row.meters.map((m) => m.name).join(', '),
    change: comparable ? { amount: rounded(now - then, places), text: changeText(then, now) } : null,
    perM2: known && row.place === 'unit' && current.full && current.value !== null && area !== null ? current.value / area : null,
    hints: [
      ...(row.type === 'hkv' && !row.rated ? ['Ohne Angabe zu Skala oder Bewertungsfaktor: der abgelesene Wert, nicht mit anderen Geräten vergleichbar.'] : []),
      ...said(current, period, label), ...said(before, previous, previousLabel),
      ...(split.length > 0 && row.tenants.some((t) => t.value !== null && !t.measured) ? ['Beim Mieterwechsel fehlt eine Zwischenablesung, der Verbrauch ist dort nach Tagen geteilt.'] : []),
    ],
  }
}
// Wer welchen Teil verbraucht hat, nur wo im Zeitraum nicht dasselbe Mietverhältnis durchlief
const VACANT = 'Ohne Mietverhältnis'
type Split = { tenancyId: string | null; name: string; from: string; to: string; value: number | null; measured: boolean }
function splitOf(row: UnitConsumptionRow): Split[] {
  const [first] = row.tenants
  const { current } = row
  if (first === undefined || current.value === null || (row.tenants.length === 1 && Math.abs((first.value ?? 0) - current.value) < 0.005)) return []
  const rest = current.value - row.tenants.reduce((a, t) => a + (t.value ?? 0), 0)
  return [...row.tenants.map((t) => ({ tenancyId: t.tenancyId, name: t.tenantName, from: t.from, to: t.to, value: t.value, measured: t.measured })), ...(Math.abs(rest) >= 0.005 ? [{ tenancyId: null, name: VACANT, from: '', to: '', value: rest, measured: true }] : [])]
}
const valueText = (l: ConsumptionLine, v: number | null): string => (v === null ? NO_AMOUNT : withUnit(numberText(v, digits(l.row)), l.row.unit))
const valueCell = (l: ConsumptionLine, v: ConsumptionValue): ReportCell => [valueText(l, v.value), v.value === null || v.full ? '' : toCheck(v) ? 'bitte prüfen' : 'unvollständig']
const changeCell = (l: ConsumptionLine): ReportCell => {
  if (l.change === null) return [NO_AMOUNT]
  const amount = withUnit(signed(l.change.amount, digits(l.row)), l.row.unit)
  return l.change.text === '' || l.change.text === 'neu' ? [amount] : [l.change.text, amount]
}
const only = (list: readonly string[]): string | null => { const set = new Set(list); return set.size === 1 ? [...set][0] ?? null : null }

function columnsFor(lines: readonly ConsumptionLine[], first: ReportColumn<ConsumptionLine>[]): ReportColumn<ConsumptionLine>[] {
  const current = only(lines.map((l) => l.label))
  const previous = only(lines.map((l) => l.previousLabel))
  return [
    ...first,
    ...(current === null ? [{ label: 'Zeitraum', lines: (l: ConsumptionLine) => [l.label] }] : []),
    { label: previous ?? 'Zeitraum davor', num: true, lines: (l) => valueCell(l, l.row.previous) },
    { label: current ?? 'Verbrauch', num: true, lines: (l) => valueCell(l, l.row.current) },
    { label: 'Veränderung', num: true, lines: changeCell },
    ...(lines.some((l) => l.perM2 !== null) ? [{ label: 'Je m²', num: true as const, lines: (l: ConsumptionLine) => [l.perM2 === null ? NO_AMOUNT : `${numberText(l.perM2, 1)}\u00a0${l.row.unit}/m²`] }] : []),
    ...(lines.some((l) => l.hints.length > 0) ? [{ label: 'Hinweise', lines: (l: ConsumptionLine) => l.hints }] : []),
  ]
}
function noSumText(lines: readonly ConsumptionLine[], key: 'current' | 'previous', label: string): string {
  const names = (check: boolean): string => namesText([...new Set(lines.filter((l) => !l.row[key].full && toCheck(l.row[key]) === check).map((l) => l.place))])
  const [open, check] = [names(false), names(true)]
  return open === '' ? `Keine Summe für ${label}, weil ein Stand zu prüfen ist: ${check}.`
    : `Keine Summe für ${label}, weil nicht der ganze Zeitraum gemessen ist: ${open}.${check === '' ? '' : ` Zu prüfen ist ein Stand bei: ${check}.`}`
}
function footOf(lines: readonly ConsumptionLine[], columns: readonly { label: string }[]): { foot: ReportCell[] | null; note: string | null } {
  const [first] = lines
  if (first === undefined || lines.length < 2 || first.row.type === 'hkv' || first.row.type === 'sonstig') return { foot: null, note: null }
  if (only(lines.map((l) => l.row.unit)) === null) return { foot: null, note: 'Keine Summe, weil sich die Einheiten nicht umrechnen lassen.' }
  const sum = (key: 'current' | 'previous'): number | null => (lines.every((l) => l.row[key].full) ? lines.reduce((a, l) => a + (l.row[key].value ?? 0), 0) : null)
  const current = sum('current')
  const previous = sum('previous')
  const note = current === null ? noSumText(lines, 'current', first.label) : previous === null ? noSumText(lines, 'previous', first.previousLabel) : null
  if (current === null && previous === null) return { foot: null, note }
  const comparable = current !== null && previous !== null && lines.every((l) => l.change !== null)
  const total: ConsumptionLine = { ...first, change: comparable ? { amount: rounded(rounded(current, 2) - rounded(previous, 2), 2), text: changeText(rounded(previous, 2), rounded(current, 2)) } : null }
  const cells: Record<string, ReportCell> = { Wohnung: ['Zusammen'], [first.previousLabel]: [valueText(first, previous)], [first.label]: [valueText(first, current)], Veränderung: changeCell(total) }
  return { foot: columns.map((c) => cells[c.label] ?? ['']), note }
}

export function consumptionView(parts: readonly ConsumptionPart[], filter: ReportFilter, grouping: GroupingId, several: boolean, today: string): ConsumptionView {
  const test = unitTest(filter)
  const type = meterTest(filter)
  const all = parts.flatMap((part) => part.report.rows.map((row) => lineOf(part, row))).filter((l) => type === null || type(l.row.type))
  const lines = all.filter((l) => { const u = l.part.units.find((x) => x.id === l.row.unitId); return test === null || (u !== undefined && test(u)) })
  const house = test !== null && all.some((l) => l.row.place !== 'unit')
  const split = (part: ConsumptionPart): boolean => parts.filter((p) => p.id === part.id).length > 1
  const title = (part: ConsumptionPart): string => (split(part) ? `${part.name}, ${periodLabel(part.report.period)}` : part.name)
  const grouped = parts.length > 1 && (grouping === 'property' || !several)
  const tablesOf = (own: readonly ConsumptionLine[], name: string, across: boolean): ConsumptionTable[] => {
    const objects: ReportColumn<ConsumptionLine>[] = across ? [{ label: 'Objekt', lines: (l) => [l.part.name] }] : []
    const label = (t: string): string => (name === '' ? t : `${t}: ${name}`)
    const flats = TYPES.flatMap((t): ConsumptionTable[] => {
      const list = own.filter((l) => l.row.place === 'unit' && l.row.type === t)
      if (list.length === 0) return []
      // Mehrere Zeilen derselben Wohnung sind einzelne Geräte
      const devices = new Set(list.map((l) => `${l.part.id}|${l.part.report.period.key}|${l.row.unitId}`)).size < list.length
      const head = (l: ConsumptionLine): string[] => [l.place, ...(devices || t === 'sonstig' ? [l.row.meters.map((m) => m.name).join(', ')] : [])]
      const columns = columnsFor(list, [...objects, {
        label: 'Wohnung', lines: (l) => [...head(l), ...splitOf(l.row).map((p) => `${p.name}${p.from === '' ? '' : `, ${fmtDate(p.from)} bis ${fmtDate(p.to)}`}: ${valueText(l, p.value)}`)],
        tenants: (l, line) => { const p = splitOf(l.row)[line - head(l).length]; return p && p.tenancyId !== null ? [{ tenancyId: p.tenancyId, propertyId: l.part.id, name: p.name }] : [] },
      }])
      const { foot, note } = across ? { foot: null, note: null } : footOf(list, columns)
      const without = across || test !== null || t === 'sonstig' ? [] : withoutMeter(list)
      return [{
        title: METER_TYPE_LABELS[t], table: reportTable(label(METER_TYPE_LABELS[t]), columns, list, (l) => l.key, foot),
        notes: [...(note !== null ? [note] : []), ...(without.length > 0 ? [`Ohne Zähler dieser Art: ${namesText(without)}.`] : [])],
      }]
    })
    const shared = own.filter((l) => l.row.place !== 'unit')
    return [...flats, ...(shared.length === 0 ? [] : [{
      title: 'Zähler des Hauses', notes: [],
      table: reportTable(label('Zähler des Hauses'), columnsFor(shared, [...objects, { label: 'Zähler', lines: (l) => [l.place, PLACES[l.row.place]] }, { label: 'Zählerart', lines: (l) => [METER_TYPE_LABELS[l.row.type]] }]), shared, (l) => l.key),
    }])]
  }
  const partNotes = (part: ConsumptionPart): string[] => {
    const { period, previous } = part.report
    const mismatch = mismatchText(previous, period)
    return !lines.some((l) => l.part === part) ? [] : [
      ...(mismatch !== null ? [`Keine Veränderung, weil ${mismatch}.`] : []),
      ...(period.to >= today ? [`Der Zeitraum ${periodLabel(period)} läuft noch.`] : []),
      ...(part.archivedOn !== null ? [`Archiviert seit ${fmtDate(part.archivedOn)}.`] : []),
    ]
  }
  const shown = parts.filter((p) => lines.some((l) => l.part === p))
  const blocks: ConsumptionBlock[] = grouped
    ? shown.map((p) => ({ id: `${p.id}|${p.report.period.key}`, name: title(p), tables: tablesOf(lines.filter((l) => l.part === p), title(p), false), notes: partNotes(p) }))
    : lines.length > 0 ? [{ id: 'all', name: '', tables: tablesOf(lines, '', several), notes: shown.flatMap((p) => partNotes(p).map((n) => (several ? `${title(p)}: ${n}` : n))) }] : []
  const has = (...types: MeterType[]): boolean => lines.some((l) => types.includes(l.row.type))
  const without = several && test === null && type === null ? parts.filter((p) => p.report.rows.length === 0).map(title) : []
  return {
    grouped, lines, blocks, empty: lines.length === 0,
    notes: [
      ...(without.length > 0 ? [`Ohne abgelesenen Zähler und deshalb nicht gezeigt: ${namesText(without)}.`] : []),
      ...(house ? ['Mit einem Filter nach Nutzungsart oder Wohnfläche ohne die Zähler des Hauses.'] : []),
      ...(has('hkv') ? [HCA_NOTE] : []), ...(has('warmwasser') && has('kaltwasser') ? [WATER_NOTE] : []), ...(has('waerme', 'hkv', 'warmwasser') ? [HEAT_NOTE] : []),
    ],
  }
}
// Wohnungen, denen ein Zähler dieser Art fehlt, die andere haben. Zimmer zählen mit ihrer Wohnung, Garagen und Stellplätze gar nicht.
function withoutMeter(lines: readonly ConsumptionLine[]): string[] {
  const measured = new Set(lines.map((l) => l.row.unitId))
  const units = lines[0]?.part.units ?? []
  return units.filter((u) => u.parentUnitId === null && u.kind === 'wohnung' && !measured.has(u.id) && !units.some((r) => r.parentUnitId === u.id && measured.has(r.id))).map((u) => u.name)
}

// ---------- Datei und Blatt ----------

// Die Kopfzeile fällt unter die Zusage der übrigen Dateien (docs/daten-backup.md)
export const CONSUMPTION_CSV_HEADER = 'Objekt;Zeitraum;Zeitraum davor;Art;Wohnung oder Zähler;Mieter;Von;Bis;Zählerart;Zähler;Einheit;Verbrauch davor;Verbrauch;Veränderung;Ganz gemessen;Hinweise'
export function consumptionCsv(v: Pick<ConsumptionView, 'lines'>): string {
  const cell = (n: number | null, places: number): string => (n === null ? '' : String(rounded(n, places)).replace('.', ','))
  const rows = v.lines.flatMap((l) => {
    const { row } = l
    const places = digits(row)
    const { period } = l.part.report
    const line = (art: string, tenant: string, from: string, to: string, before: number | null, now: number | null, change: number | null, full: string, hints: string): string => [
      textField(l.part.name), csvField(l.label), csvField(l.previousLabel), art, textField(l.place), textField(tenant), from && fmtDate(from), to && fmtDate(to), csvField(METER_TYPE_LABELS[row.type]), textField(row.meters.map((m) => m.name).join(', ')), textField(row.unit),
      cell(before, places), cell(now, places), cell(change, places), full, textField(hints),
    ].join(';')
    return [
      line(PLACES[row.place], '', period.from, period.to, row.previous.value, row.current.value, l.change?.amount ?? null, row.current.full ? 'ja' : 'nein', hintText(l.hints)),
      // Der Rest ohne Mietverhältnis kann mehrere Zeiten haben und nennt deshalb kein Datum
      ...splitOf(row).map((t) => (t.from === '' ? line(VACANT, '', '', '', null, t.value, null, '', '') : line('Teil des Mieters', t.name, t.from, t.to, null, t.value, null, '', t.measured ? '' : 'nach Tagen geteilt'))),
    ]
  })
  return `\ufeff${[CONSUMPTION_CSV_HEADER, ...rows].join('\r\n')}\r\n`
}

export function consumptionPrint(v: ConsumptionView, facts: PrintList['facts']): PrintList {
  return {
    title: CONSUMPTION_TITLE, facts, columns: [], rows: [],
    sections: v.blocks.flatMap((b) => b.tables.map((t, i) => printTable(t.table, b.name === '' ? t.title : `${b.name}: ${t.title}`, [...t.notes, ...(i === b.tables.length - 1 ? b.notes : [])]))),
    notes: [...v.notes, CONSUMPTION_NOTE],
  }
}
