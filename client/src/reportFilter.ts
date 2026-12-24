// Der gemeinsame Filter der Berichte (#1144), als reine Regel: ein Zustand für alle, je Sitzung gemerkt. Was ein Bericht davon
// versteht, sagt sein `ReportScope` (reportSources.ts). Was er nicht kennt, wirkt nicht und steht als graue Marke mit Grund da,
// nie im Kopf von Blatt oder Datei. Merkmale (`filters`, `ranges`) haben die Form von `FilterValue`, damit Bereich und Marken der
// Listen (FilterTools.tsx) passen; Objekte und Zeitraum laufen dafür als eigene Kennungen mit (`toFilterValue`).
//
// Der Zustand ist reines JSON mit Fassung und bleibt relativ (`current`, `default`, `last`), damit ihn #1147 speichern kann.
import { UNIT_KIND_LABELS, UNIT_KINDS, isUnitKind } from '../../shared/unitKind.ts'
import { isArchived } from '../../shared/archive.ts'
import { METER_TYPE_LABELS } from '../../shared/wording.ts'
import type { Property, ReportTime, UnitKind } from '../../shared/types.ts'
import type { FilterMark, FilterRange, FilterValue } from './filterView'
import { boundsText, compareLabel, setBounds, type FilterGroup, type RangeText } from './tableView'
import { DEPOSIT_STANDINGS } from './depositForm'
import { DEPOSIT_FILTER_GROUPS, DEPOSIT_FORMS, DEPOSIT_HELD_LABELS } from './depositOverview'
import { LEDGER_STANDING } from './ledgerTable'
import { propertyName } from './propertyView'
import type { ReportViewId } from './reports'
import { REPORT_SOURCES, type DimensionId, type GroupingId, type ReportScope } from './reportSources'

export type { GroupingId } from './reportSources'
export type { ReportTime } from '../../shared/types.ts'
export type ReportFilter = {
  v: 1
  // `current`: das Objekt der Seitenleiste
  properties: { kind: 'current' } | { kind: 'all' } | { kind: 'some'; ids: readonly string[] }
  // `default`: wie der Bericht ohne Wahl zählt
  time: ReportTime
  // Kennung `Merkmal:Wert`, etwa `usage:wohnung`, `cost:Grundsteuer`
  filters: readonly string[]
  ranges?: Record<string, RangeText>
  groups?: Partial<Record<ReportViewId, GroupingId>>
}
export const EMPTY_REPORT_FILTER: ReportFilter = { v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [] }

type ReportProperty = Pick<Property, 'id' | 'name' | 'archivedOn'>
// Die Angaben einer Einheit, nach denen gefiltert wird; ohne gewählte Art zählt sie als Wohnung (`unitNounOf`)
export type UnitFacts = { kind: UnitKind; areaM2: number | null }

// ---------- Merkmale ----------

// Art und Alter eines offenen Postens (#1146), für Chips, Spalten und Datei gleich
export type ItemKind = 'rent' | 'settlement' | 'claim' | 'otherRent'
export const ITEM_KINDS: readonly { id: ItemKind; label: string }[] = [
  { id: 'rent', label: 'Miete' }, { id: 'settlement', label: 'Abrechnung' }, { id: 'claim', label: 'Sonstige Forderung' }, { id: 'otherRent', label: 'Mietrückstand aus einem anderen Programm' },
]
export type ItemAge = 'd30' | 'd90' | 'older' | 'notDue'
export const ITEM_AGES: readonly { id: ItemAge; label: string; short: string }[] = [
  { id: 'd30', label: 'bis 30 Tage fällig', short: 'Bis 30 Tage' }, { id: 'd90', label: '31 bis 90 Tage fällig', short: '31 bis 90 Tage' }, { id: 'older', label: 'über 90 Tage fällig', short: 'Über 90 Tage' }, { id: 'notDue', label: 'noch nicht fällig', short: 'Noch nicht fällig' },
]
// Wo ein Zähler hängt (#1262), in der Reihenfolge der Chips
export const METER_PLACES = { main: 'Hauptzähler', part: 'Zähler für einen Teil des Hauses', vacant: 'Zähler leerer Wohnungen', occupied: 'Zähler belegter Wohnungen', plant: 'Zähler der Heizanlage' }
export type MeterPlace = keyof typeof METER_PLACES
const labelsOf = (list: readonly { id: string; label: string }[]): Record<string, string> => Object.fromEntries(list.map((x) => [x.id, x.label]))

// `label` ergibt null für einen Wert, den es nicht gibt; `mark`: der Text der Marke, wo der Wert allein nicht sagt, was er ist.
// `missing`: warum ein Bericht das Merkmal nicht kennt.
type ValueDim = Exclude<DimensionId, 'area'>
const oneOf = (labels: Record<string, string>) => (v: string): string | null => (Object.hasOwn(labels, v) ? labels[v] ?? null : null)
const DIMENSIONS: Record<ValueDim, { group: string; label: (value: string) => string | null; mark?: (label: string) => string; missing: string }> = {
  usage: { group: 'Nutzungsart', label: (v) => (isUnitKind(v) ? UNIT_KIND_LABELS[v] : null), missing: 'ohne einzelne Einheiten' },
  cost: { group: 'Kostenart', label: (v) => v.trim() || null, mark: (l) => `Kostenart: ${l}`, missing: 'ohne Kostenarten' },
  // Dieselbe Trennung wie die Spalten des Berichts (`maintenance`, isMaintenanceCategory) und deshalb dieselben Wörter; „Nicht
  // umlagefähig“ hieße hier wie die Kostenart, die nur ein Teil davon ist.
  alloc: { group: 'Kosten', label: oneOf({ yes: 'Betriebskosten', no: 'Erhaltung und Reparatur' }), missing: 'ohne Kosten' },
  result: { group: 'Ergebnis', label: oneOf({ credit: 'Guthaben', backPayment: 'Nachzahlung' }), missing: 'ohne Abrechnungen' },
  stage: { group: 'Stand der Abrechnung', label: oneOf({ draft: 'Entwurf', closed: 'Abgeschlossen', sent: 'Versendet' }), mark: (l) => `Abrechnung: ${l}`, missing: 'ohne Abrechnungen' },
  free: { group: 'Stand', label: oneOf({ yes: 'Nur freie Einheiten' }), missing: 'ohne Belegung' },
  // Dieselben Stände wie die Chips der Listen, aus denen die Berichte kommen (settlementClaimTableSpec, overviewSpec)
  claim: { group: 'Stand des Postens', label: oneOf({ open: 'Nachzahlung offen', owed: 'zu erstatten', settled: 'ausgeglichen' }), mark: (l) => `Posten: ${l}`, missing: 'ohne offene Posten' },
  increase: { group: 'Stand der Mieterhöhung', label: oneOf({ now: 'Jetzt möglich', later: 'Später möglich', missing: 'Angaben fehlen', open: 'Verlangen offen', not: 'Nicht möglich oder ausgeschlossen' }), mark: (l) => `Mieterhöhung: ${l}`, missing: 'ohne Mieterhöhungen' },
  rent: { group: 'Stand der Miete', label: (v) => (Object.hasOwn(LEDGER_STANDING, v) ? LEDGER_STANDING[v as keyof typeof LEDGER_STANDING].label : null), mark: (l) => `Miete: ${l}`, missing: 'ohne Mietzahlungen' },
  item: { group: 'Art', label: oneOf(labelsOf(ITEM_KINDS)), mark: (l) => `Art: ${l}`, missing: 'ohne offene Posten' },
  age: { group: 'Alter', label: oneOf(labelsOf(ITEM_AGES)), missing: 'ohne offene Posten' },
  deposit: { group: 'Zu tun', label: oneOf({ todo: 'etwas zu tun', quiet: 'nichts zu tun' }), mark: (l) => `Kaution: ${l}`, missing: 'ohne Kautionen' },
  // #1252, dieselben Wörter wie im Reiter „Kautionen“
  depositHeld: { group: DEPOSIT_FILTER_GROUPS.held, label: oneOf(DEPOSIT_HELD_LABELS), mark: (l) => `Kaution: ${l}`, missing: 'ohne Kautionen' },
  depositStatus: { group: DEPOSIT_FILTER_GROUPS.status, label: oneOf(labelsOf(DEPOSIT_STANDINGS)), mark: (l) => `Kaution: ${l}`, missing: 'ohne Kautionen' },
  depositForm: { group: DEPOSIT_FILTER_GROUPS.form, label: oneOf(labelsOf(DEPOSIT_FORMS)), mark: (l) => `Kautionsart: ${l}`, missing: 'ohne Kautionen' },
  // #1147
  meter: { group: 'Zählerart', label: oneOf(METER_TYPE_LABELS), missing: 'ohne Zähler' },
  // #1262: ein Merkmal, damit „Hauptzähler“ und „Zähler leerer Wohnungen“ zusammen beide zeigen
  meterPlace: { group: 'Welche Zähler', label: oneOf(METER_PLACES), missing: 'ohne einzelne Zähler' },
}
const AREA_MISSING = 'ohne einzelne Einheiten'
export const AREA_RANGE: FilterRange = { id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', hint: 'Nutzungsart und Wohnfläche nach den Angaben von heute. Ohne Wohnfläche fällt eine Einheit heraus.' }

function splitId(id: string): { dim: ValueDim; value: string; label: string } | null {
  const at = id.indexOf(':')
  const dim = id.slice(0, at)
  if (at < 0 || !Object.hasOwn(DIMENSIONS, dim)) return null
  const value = id.slice(at + 1)
  const label = DIMENSIONS[dim as ValueDim].label(value)
  return label === null ? null : { dim: dim as ValueDim, value, label }
}
const valuesOf = (filter: Pick<ReportFilter, 'filters'>, dim: ValueDim): string[] => filter.filters.flatMap((id) => { const p = splitId(id); return p?.dim === dim ? [p.value] : [] })

// Nur, was der Bericht kennt: Die übrigen Merkmale stehen als graue Marke da und dürfen nichts weglassen
export function appliedFilter(filter: ReportFilter, scope: Pick<ReportScope, 'dims'>): ReportFilter {
  const { ranges, ...rest } = filter
  return { ...rest, filters: filter.filters.filter((id) => { const p = splitId(id); return p !== null && scope.dims.includes(p.dim) }), ...(ranges && scope.dims.includes('area') ? { ranges } : {}) }
}

// `null`: Der Filter grenzt nichts ein, der Bericht nimmt seine Antwort unverändert.
export function unitTest(filter: Pick<ReportFilter, 'filters' | 'ranges'>): ((u: UnitFacts) => boolean) | null {
  const kinds = valuesOf(filter, 'usage')
  const area = setBounds(AREA_RANGE, filter.ranges?.area)
  if (kinds.length === 0 && area === null) return null
  return (u) => (kinds.length === 0 || kinds.includes(u.kind))
    && (area === null || (u.areaM2 !== null && (area.from === null || u.areaM2 >= area.from) && (area.to === null || u.areaM2 <= area.to)))
}
export function costTest(filter: Pick<ReportFilter, 'filters'>): ((c: { category: string; maintenance: boolean }) => boolean) | null {
  const categories = valuesOf(filter, 'cost')
  const alloc = valuesOf(filter, 'alloc')
  if (categories.length === 0 && alloc.length === 0) return null
  return (c) => (categories.length === 0 || categories.includes(c.category)) && (alloc.length === 0 || alloc.includes(c.maintenance ? 'no' : 'yes'))
}
// Ergebnis und Stand der Abrechnung (`OverviewState`), je Zeile; `result` null: Die Zeile hat keins von beiden
export type SettlementFacts = { result: 'credit' | 'backPayment' | null; stage: 'draft' | 'closed' | 'sent' }
export function settlementTest(filter: Pick<ReportFilter, 'filters'>): ((s: SettlementFacts) => boolean) | null {
  const results = valuesOf(filter, 'result')
  const stages = valuesOf(filter, 'stage')
  if (results.length === 0 && stages.length === 0) return null
  return (s) => (results.length === 0 || (s.result !== null && results.includes(s.result))) && (stages.length === 0 || stages.includes(s.stage))
}
// Ein Merkmal mit genau einem Wert je Zeile, hier der Stand eines Postens, einer Mieterhöhung, der Miete oder einer Kaution
export function stateTest(filter: Pick<ReportFilter, 'filters'>, dim: 'claim' | 'increase' | 'rent' | 'deposit' | 'depositHeld' | 'depositStatus' | 'depositForm' | 'item' | 'age' | 'meterPlace'): ((state: string) => boolean) | null {
  const states = valuesOf(filter, dim)
  return states.length === 0 ? null : (state) => states.includes(state)
}
export const meterTest = (filter: Pick<ReportFilter, 'filters'>): ((type: string) => boolean) | null => { const types = valuesOf(filter, 'meter'); return types.length === 0 ? null : (t) => types.includes(t) }
export const onlyFree = (filter: Pick<ReportFilter, 'filters'>): boolean => valuesOf(filter, 'free').includes('yes')

// Nachzahlung vor Guthaben, der Stand wie der Weg der Abrechnung
const FIXED_ORDER = ['backPayment', 'credit', 'draft', 'closed', 'sent', 'now', 'later', 'missing', 'open', 'owed', 'settled', 'not', 'arrears', 'even', 'unknown', 'elsewhere', 'todo', 'quiet', ...DEPOSIT_STANDINGS.map((s) => s.id), ...DEPOSIT_FORMS.map((f) => f.id), 'rent', 'settlement', 'claim', 'otherRent', 'd30', 'd90', 'older', 'notDue', ...Object.keys(METER_TYPE_LABELS), ...Object.keys(METER_PLACES)]
// Die Chips je Merkmal, das der Bericht kennt; `values`: je Zeile ein Wert, daraus die Anzahl. Wie bei den Listen entfällt eine
// Gruppe mit nur einem Wert (sie ließe alles stehen oder nichts), Gewähltes bleibt stehen.
// `also`: Werte, die zur Wahl stehen, ohne gezählt zu werden
export function filterGroups(scope: ReportScope, values: Partial<Record<ValueDim, readonly string[]>>, filter: ReportFilter, also: typeof values = {}): FilterGroup[] {
  return scope.dims.flatMap((dim): FilterGroup[] => {
    if (dim === 'area') return []
    const chosen = valuesOf(filter, dim)
    const counts = new Map<string, number>()
    for (const v of values[dim] ?? []) counts.set(v, (counts.get(v) ?? 0) + 1)
    for (const v of [...(also[dim] ?? []), ...chosen]) if (!counts.has(v)) counts.set(v, 0)
    const order = (v: string): number => (dim === 'usage' ? UNIT_KINDS.indexOf(v as UnitKind) : dim === 'alloc' || dim === 'depositHeld' ? (v === 'yes' ? 0 : 1) : Math.max(0, FIXED_ORDER.indexOf(v)))
    const chips = [...counts].flatMap(([v, count]) => { const label = DIMENSIONS[dim].label(v); return label === null ? [] : [{ id: `${dim}:${v}`, label, count, pressed: chosen.includes(v), at: order(v) }] })
      .sort((a, b) => a.at - b.at || compareLabel(a.label, b.label)).map(({ at: _at, ...c }) => c)
    return chips.length > (dim === 'free' ? 0 : 1) || chosen.length > 0 ? [{ group: DIMENSIONS[dim].group, chips }] : []
  })
}
// Ob der Bericht „Filter“ schon wegen eines dieser Merkmale zeigt (`filterFrom`)
export const offersEarly = (scope: ReportScope, groups: readonly FilterGroup[]): boolean =>
  (scope.filterFrom ?? []).some((dim) => groups.some((g) => g.chips.filter((c) => c.id.startsWith(`${dim}:`) && c.id !== `${dim}:none`).length > 1))
export function areaRanges(scope: ReportScope, areas: readonly (number | null)[], filter: ReportFilter): FilterRange[] {
  if (!scope.dims.includes('area')) return []
  // Auch leer getippt bleibt das Feld stehen, sonst verschwände es unter dem Fokus
  return filter.ranges?.area !== undefined || new Set(areas.filter((a) => a !== null)).size > 1 ? [AREA_RANGE] : []
}

// ---------- Objekte ----------

// Die Auswahl „Objekte“ erst ab zwei nicht archivierten, wie überall
export const canChooseProperties = (properties: readonly ReportProperty[]): boolean => properties.filter((p) => !isArchived(p)).length >= 2
// Ob der Bericht „Objekte“ zeigt: auch mit nur noch einem Haus, solange andere (archivierte) oder gar keines ausdrücklich gewählt sind.
// Sonst spränge still das Haus der Seitenleiste ein, unter dem Namen einer Ansicht für ein anderes.
export const offersProperties = (filter: Pick<ReportFilter, 'properties'>, properties: readonly ReportProperty[]): boolean =>
  canChooseProperties(properties) || (filter.properties.kind === 'some' && !(properties.length === 1 && filter.properties.ids.includes(properties[0]?.id ?? '')))
// Was der Bericht anbietet und unter „Alle“ versteht: Der Rückblick zählt archivierte mit (ein verkauftes Haus fehlte sonst in
// alten Jahren), der Stand heute nur, wo dort noch etwas offen sein kann (`archived`). Archivierte zuletzt.
export function listedProperties<P extends ReportProperty>(properties: readonly P[], scope: Pick<ReportScope, 'time' | 'archived'>): P[] {
  const active = properties.filter((p) => !isArchived(p))
  return scope.time === 'none' && !scope.archived ? active : [...active, ...properties.filter((p) => isArchived(p))]
}
export function chosenProperties<P extends ReportProperty>(filter: ReportFilter, properties: readonly P[], current: P | null, scope: Pick<ReportScope, 'time' | 'archived' | 'compares'>): P[] {
  const own = current ? [current] : []
  const chosen = filter.properties
  if ((chosen.kind === 'current' && !scope.compares) || !offersProperties(filter, properties)) return own
  const listed = listedProperties(properties, scope)
  return chosen.kind !== 'some' ? listed : listed.filter((p) => chosen.ids.includes(p.id))
}
// Für die Kontextzeile und den Kopf: „Alle Objekte“, „3 Objekte“ oder der Name
export function placeText(filter: ReportFilter, chosen: readonly ReportProperty[]): string {
  // Mehrere ohne Wahl gibt es nur im Vergleich, und dort sind es alle
  if (filter.properties.kind !== 'some' && chosen.length > 1) return 'Alle Objekte'
  const [first] = chosen
  return first === undefined ? 'Kein Objekt gewählt' : chosen.length === 1 ? propertyName(first) : `${chosen.length} Objekte`
}
// Auf dem Blatt mit Namen, solange es wenige sind
const NAMES_UP_TO = 5
export function propertiesFact(chosen: readonly ReportProperty[], listed: number): { label: string; value: string } {
  if (chosen.length <= NAMES_UP_TO) return { label: chosen.length === 1 ? 'Objekt' : 'Objekte', value: chosen.map(propertyName).join(', ') }
  return { label: 'Objekte', value: chosen.length === listed ? `alle ${listed}` : `${chosen.length} von ${listed}` }
}

// ---------- Zeitraum ----------

// Ein Bericht über ein Jahr nimmt vom gewählten Zeitraum das letzte
export function yearOf(filter: Pick<ReportFilter, 'time'>, fallback: number, thisYear: number): number {
  const t = filter.time
  return t.kind === 'default' ? fallback : t.kind === 'year' ? t.year : t.kind === 'years' ? t.to : thisYear
}
// Ein Bericht über mehrere Jahre: die gewählten, einschließlich; `null` alle. „Letzte 5 Jahre“ samt dem laufenden.
export type YearRange = { from: number; to: number }
export function rangeOf(filter: Pick<ReportFilter, 'time'>, thisYear: number): YearRange | null {
  const t = filter.time
  return t.kind === 'default' ? null : t.kind === 'year' ? { from: t.year, to: t.year } : t.kind === 'years' ? { from: t.from, to: t.to } : { from: thisYear - t.years + 1, to: thisYear }
}
export const inRange = (year: number, range: YearRange | null): boolean => range === null || (year >= range.from && year <= range.to)
// „2021 bis 2026“, ein Jahr allein
export const spanText = (r: YearRange): string => (r.from === r.to ? String(r.from) : `${r.from} bis ${r.to}`)
// „Letzte 5 Jahre (mit 2026)“: Das laufende zählt mit, sonst suchte man das fünfte
export const lastYearsText = (years: number, thisYear: number): string => `Letzte ${years} Jahre (mit ${thisYear})`
// Nach der Archivierung lässt der Server Jahre weg, in denen nichts war. Steht danach noch eins da, klafft eine Lücke: der Satz dazu,
// sonst leer.
export function archiveGapText(archivedOn: string | null | undefined, shown: readonly number[], range: YearRange | null, what: string): string {
  if (!archivedOn) return ''
  const gone = Number(archivedOn.slice(0, 4))
  const missing: number[] = []
  for (let year = Math.max(gone + 1, range?.from ?? 0); year < Math.max(gone, ...shown); year++) if (!shown.includes(year)) missing.push(year)
  return missing.length === 0 ? '' : `Archiviert ${gone}; danach ohne ${what} und deshalb nicht gezeigt: ${missing.join(', ')}.`
}
// „Von … bis …“: Die Grenze, die man nicht anfasst, zieht mit, damit nie „2024 bis 2020“ dasteht
export const movedRange = (range: YearRange, side: 'from' | 'to', year: number): YearRange =>
  (side === 'from' ? { from: year, to: Math.max(year, range.to) } : { from: Math.min(range.from, year), to: year })
// Das Jahr ohne eigene Wahl: das der Seitenleiste (Beginn des Abrechnungszeitraums oder Kalenderjahr aus Mietkonto und Steuer),
// wo der Bericht kein anderes braucht
export function defaultYearOf(scope: Pick<ReportScope, 'counts' | 'start'>, period: { year: number; calendarYear: number } | null, thisYear: number): number {
  if (scope.start === 'lastYear') return thisYear - 1
  const year = (scope.counts === 'period' ? period?.year : period?.calendarYear) ?? null
  if (scope.start === 'past') return year === null || year > thisYear ? thisYear - 1 : year
  return year ?? thisYear
}
export function yearsOf(scope: Pick<ReportScope, 'span'>, offered: readonly number[], thisYear: number, needed: readonly number[]): number[] {
  const { span } = scope
  const list = span ? Array.from({ length: span.back + span.ahead + 1 }, (_, i) => thisYear + span.ahead - i) : offered
  return [...new Set([...list, ...needed])].sort((a, b) => b - a)
}
function timeMark(t: ReportTime, scope: ReportScope | null, thisYear: number, defaultYear: number | null): FilterMark | null {
  if (t.kind === 'default' || (t.kind === 'year' && t.year === defaultYear)) return null
  const label = t.kind === 'year' ? `Jahr ${t.year}` : t.kind === 'years' ? spanText(t) : lastYearsText(t.years, thisYear)
  const mark: FilterMark = { kind: 'filter', id: TIME_ID, label }
  if (scope?.time === 'none') return { ...mark, note: `gilt hier nicht: Stand heute` }
  return scope?.time === 'year' && t.kind !== 'year' ? { ...mark, label: `${label}, hier nur ${yearOf({ time: t }, thisYear, thisYear)}` } : mark
}

// ---------- Marken und der Weg über FilterValue ----------

const TIME_ID = 'time:set'
const PROPERTY = 'property:'
const ALL_ID = `${PROPERTY}*`
export const propertyFilterId = (id: string): string => `${PROPERTY}${id}`

const here = (missing: string): string => `gilt hier nicht: ${missing}`

// Die Merkmale allein, ohne Objekte und Zeitraum: die zählt „Filter (n)“, wo sie wirken
function valueMarks(filter: ReportFilter, scope: ReportScope | null): FilterMark[] {
  const known = (dim: DimensionId): boolean => scope === null || scope.dims.includes(dim)
  const area = setBounds(AREA_RANGE, filter.ranges?.area)
  return [
    ...filter.filters.flatMap((id): FilterMark[] => {
      const p = splitId(id)
      if (!p) return []
      const d = DIMENSIONS[p.dim]
      return [{ kind: 'filter', id, label: d.mark ? d.mark(p.label) : p.label, ...(known(p.dim) ? {} : { note: here(scope?.missing?.[p.dim] ?? d.missing) }) }]
    }),
    ...(area ? [{ kind: 'range' as const, id: AREA_RANGE.id, label: boundsText(AREA_RANGE, area), ...(known('area') ? {} : { note: here(scope?.missing?.area ?? AREA_MISSING) }) }] : []),
  ]
}
function allMarks(filter: ReportFilter, scope: ReportScope | null, properties: readonly ReportProperty[], thisYear: number, defaultYear: number | null): FilterMark[] {
  const chosen = filter.properties
  const listed = listedProperties(properties, scope ?? { time: 'years' })
  const time = timeMark(filter.time, scope, thisYear, defaultYear)
  let places: FilterMark[] = []
  if (offersProperties(filter, properties)) {
    if (chosen.kind === 'all') places = [{ kind: 'filter', id: ALL_ID, label: 'Alle Objekte' }]
    else if (chosen.kind === 'some' && chosen.ids.length > NAMES_UP_TO) places = [{ kind: 'filter', id: ALL_ID, label: `${listed.filter((p) => chosen.ids.includes(p.id)).length} von ${listed.length} Objekten` }]
    else if (chosen.kind === 'some') {
      places = properties.filter((p) => chosen.ids.includes(p.id)).map((p) => ({
        kind: 'filter', id: propertyFilterId(p.id), label: propertyName(p), ...(listed.some((l) => l.id === p.id) ? {} : { note: here('archiviert') }),
      }))
    }
  }
  return [...places, ...(time ? [time] : []), ...valueMarks(filter, scope)]
}
// Die Marken. `scope` null: auf den Kacheln, noch ohne Bericht. Im Bericht fehlt, was das Feld darüber wörtlich zeigt („Alle
// Objekte“, das eine Jahr oder die Jahre); grau bleibt es stehen, denn dann gibt es das Feld nicht. `defaultYear`: das Jahr der Vorgabe grenzt
// nichts ein und hat keine Marke.
export function reportMarks(filter: ReportFilter, scope: ReportScope | null, properties: readonly ReportProperty[], thisYear: number, defaultYear: number | null = null): FilterMark[] {
  const shownAbove = (m: FilterMark): boolean => scope !== null && m.note === undefined
    && ((m.id === ALL_ID && filter.properties.kind === 'all') || (m.id === TIME_ID && (filter.time.kind === 'year' || scope.time === 'years')))
  return allMarks(filter, scope, properties, thisYear, defaultYear).filter((m) => !shownAbove(m))
}
// Ist irgendetwas gewählt, auch ohne Marke? Dann braucht es „Alle zurücksetzen“.
export const isReportFilterSet = (filter: ReportFilter): boolean => filter.properties.kind !== 'current' || filter.time.kind !== 'default' || filter.filters.length > 0 || setBounds(AREA_RANGE, filter.ranges?.area) !== null
// Für die Kacheln: in welchen Berichten wenigstens einer der gesetzten Filter wirkt, und ob dort jeder wirkt
export function reportReach(filter: ReportFilter, properties: readonly ReportProperty[], thisYear: number, period: Parameters<typeof defaultYearOf>[1] = null): { views: ReportViewId[]; every: boolean } {
  const hits = Object.entries(REPORT_SOURCES).flatMap(([view, scope]) => {
    const marks = scope ? allMarks(filter, scope, properties, thisYear, scope.time === 'years' && !scope.oneYear ? null : period && defaultYearOf(scope, period, thisYear)) : []
    const works = marks.filter((m) => m.note === undefined).length
    return works > 0 ? [{ view: view as ReportViewId, all: works === marks.length }] : []
  })
  return { views: hits.map((h) => h.view), every: hits.every((h) => h.all) }
}
export const effectiveCount = (filter: ReportFilter, scope: ReportScope): number => valueMarks(filter, scope).filter((m) => m.note === undefined).length
// Für Kopf des Blatts, Dateinamen und Meldung: nur, was wirkt
export const effectiveText = (filter: ReportFilter, scope: ReportScope): string => valueMarks(filter, scope).filter((m) => m.note === undefined).map((m) => m.label).join(', ')

// Bereich und Marken kennen nur `FilterValue`: Objekte und Zeitraum stehen darin als Kennungen neben den Merkmalen.
export function toFilterValue(filter: ReportFilter): FilterValue {
  const p = filter.properties
  const places = p.kind === 'all' ? [ALL_ID] : p.kind === 'some' ? [...(p.ids.length > NAMES_UP_TO ? [ALL_ID] : []), ...p.ids.map(propertyFilterId)] : []
  return { filters: [...places, ...(filter.time.kind === 'default' ? [] : [TIME_ID]), ...filter.filters], ...(filter.ranges ? { ranges: filter.ranges } : {}) }
}
export function fromFilterValue(before: ReportFilter, value: FilterValue): ReportFilter {
  const had = toFilterValue(before).filters
  const gone = (id: string): boolean => had.includes(id) && !value.filters.includes(id)
  const ids = value.filters.filter((id) => id.startsWith(PROPERTY) && id !== ALL_ID).map((id) => id.slice(PROPERTY.length))
  const properties: ReportFilter['properties'] = gone(ALL_ID) ? { kind: 'current' } : before.properties.kind === 'some' ? { kind: 'some', ids } : before.properties
  const { ranges: _old, ...rest } = before
  return {
    ...rest, properties,
    time: gone(TIME_ID) ? { kind: 'default' } : before.time,
    filters: value.filters.filter((id) => !id.startsWith(PROPERTY) && id !== TIME_ID),
    ...(value.ranges ? { ranges: value.ranges } : {}),
  }
}
// Wer das letzte Objekt über seine Marke abwählt, will wieder das der Seitenleiste; im Filterbereich darf die Auswahl leer sein.
export const currentIfNone = (filter: ReportFilter): ReportFilter => (filter.properties.kind === 'some' && filter.properties.ids.length === 0 ? { ...filter, properties: { kind: 'current' } } : filter)
export const resetReportFilter = (filter: ReportFilter): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...(filter.groups ? { groups: filter.groups } : {}) })

// ---------- Gruppen ----------

export const GROUPING_LABELS: Record<GroupingId, string> = { none: 'Keine Gruppen', property: 'Objekt', category: 'Kostenart', status: 'Stand', unit: 'Wohnung', tenant: 'Mieter', kind: 'Art' }
export const groupingsFor = (scope: ReportScope, several: boolean): GroupingId[] => scope.groupings.filter((g) => g !== 'property' || several)
export function groupingOf(filter: ReportFilter, view: ReportViewId, scope: ReportScope, several: boolean): GroupingId {
  const wanted = filter.groups?.[view]
  if (wanted === 'none' || (wanted !== undefined && groupingsFor(scope, several).includes(wanted))) return wanted
  return several && !scope.ungrouped && scope.groupings.includes('property') ? 'property' : !several && scope.single ? scope.single : 'none'
}

// ---------- Merken ----------

const isYear = (y: unknown): y is number => typeof y === 'number' && Number.isInteger(y) && y >= 1900 && y <= 2999
export function readTime(raw: unknown): ReportTime {
  const t = (raw ?? {}) as { kind?: unknown; year?: unknown; from?: unknown; to?: unknown }
  if (t.kind === 'year' && isYear(t.year)) return { kind: 'year', year: t.year }
  if (t.kind === 'years' && isYear(t.from) && isYear(t.to) && t.from <= t.to) return { kind: 'years', from: t.from, to: t.to }
  return t.kind === 'last' ? { kind: 'last', years: 5 } : { kind: 'default' }
}
// Nachsichtig wie `readStoredTable`: Unbekanntes und gelöschte Objekte fallen weg, der Rest gilt.
export function readReportFilter(raw: string | null, propertyIds: readonly string[]): ReportFilter {
  let data: unknown
  try { data = raw === null ? null : JSON.parse(raw) } catch { return EMPTY_REPORT_FILTER }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== 1) return EMPTY_REPORT_FILTER
  const d = data as { properties?: { kind?: unknown; ids?: unknown }; time?: unknown; filters?: unknown; ranges?: Record<string, unknown>; groups?: Record<string, unknown> }
  const ids = Array.isArray(d.properties?.ids) ? propertyIds.filter((id) => (d.properties?.ids as unknown[]).includes(id)) : []
  // Leer gewählt bleibt leer (auch eine Ansicht, deren Objekte es nicht mehr gibt, #1147); nur ein inzwischen gelöschtes fällt auf das gewählte zurück
  const picked = d.properties?.kind === 'some' && (ids.length > 0 || (Array.isArray(d.properties.ids) && d.properties.ids.length === 0))
  const area = d.ranges?.area as Partial<RangeText> | undefined
  const groups = Object.entries(d.groups ?? {}).filter(([view, g]) => Object.hasOwn(REPORT_SOURCES, view) && typeof g === 'string' && Object.hasOwn(GROUPING_LABELS, g))
  return {
    v: 1,
    properties: d.properties?.kind === 'all' ? { kind: 'all' } : picked ? { kind: 'some', ids } : { kind: 'current' },
    time: readTime(d.time),
    filters: Array.isArray(d.filters) ? d.filters.filter((f): f is string => typeof f === 'string' && splitId(f) !== null) : [],
    ...(typeof area?.from === 'string' && typeof area.to === 'string' ? { ranges: { area: { from: area.from, to: area.to } } } : {}),
    ...(groups.length > 0 ? { groups: Object.fromEntries(groups) as ReportFilter['groups'] } : {}),
  }
}
