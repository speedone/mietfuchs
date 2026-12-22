// Gespeicherte Ansichten der Berichte (#1147) als reine Regel. Gespeichert wird nur, was im Bericht wirkt (`appliedFilter`), nie eine
// graue Marke, und nie eine Zahl. Beim Öffnen gilt, was es noch gibt; alles andere nennt `missing`, denn eine Ansicht, die still
// etwas anderes zeigt als ihr Name sagt, ergäbe falsche Summen. Der Server kennt nur die Gestalt (server/src/db/reportViews.ts).
import type { Property, ReportTime, ReportViewSettings, SavedReportView } from '../../shared/types.ts'
import { recordMark } from '../../shared/recordMark.ts'
import { andList } from '../../shared/wording.ts'
import { appliedFilter, AREA_RANGE, canChooseProperties, effectiveText, GROUPING_LABELS, listedProperties, readReportFilter, readTime, spanText, type GroupingId, type ReportFilter } from './reportFilter'
import { REPORT_SOURCES, type ReportScope } from './reportSources'
import { REPORTS, type ReportStock, type ReportView, type ReportViewId } from './reports'
import { choicesOf, isChoiceValue, REPORT_CHOICES, type ReportChoices } from './storedChoice'
import { setBounds, type FilterGroup } from './tableView'
import { propertyName } from './propertyView'
import { namesText } from './tenantResultsView'

type ViewProperty = Pick<Property, 'id' | 'name' | 'archivedOn'>
const isView = (report: string): report is ReportViewId => Object.hasOwn(REPORT_SOURCES, report)
const entryOf = (view: ReportViewId): ReportView | undefined => REPORTS.find((e): e is ReportView => e.kind === 'report' && e.view === view)

// ---------- Speichern ----------

// Archivierte fehlen in einem Bericht zum Stand heute; nur dort merkt sich „Alle Objekte“, welche dabei waren
const dropsArchived = (scope: ReportScope): boolean => scope.time === 'none' && !scope.archived
const allOf = (scope: ReportScope, properties: readonly ViewProperty[]): ReportViewSettings['properties'] =>
  ({ kind: 'all', ...(dropsArchived(scope) ? { known: listedProperties(properties, scope).map((p) => p.id) } : {}) })
export function settingsOf(view: ReportViewId, filter: ReportFilter, properties: readonly ViewProperty[], choices: ReportChoices): ReportViewSettings {
  const scope = REPORT_SOURCES[view]
  const applied = appliedFilter(filter, scope)
  const chosen = filter.properties
  const own = choicesOf(view).flatMap((c) => { const v = choices[c.id]; return v === undefined ? [] : [[c.id, v] as const] })
  const group = filter.groups?.[view]
  const area = applied.ranges?.area
  const t = filter.time
  return {
    v: 1,
    properties: chosen.kind === 'some' ? { kind: 'some', items: properties.filter((p) => chosen.ids.includes(p.id)).map((p) => ({ id: p.id, name: propertyName(p) })) }
        : canChooseProperties(properties) && (scope.compares || chosen.kind === 'all') ? allOf(scope, properties) : { kind: 'current' },
    time: scope.time === 'none' ? { kind: 'default' } : scope.time === 'year' && t.kind === 'years' ? { kind: 'year', year: t.to } : t,
    filters: [...applied.filters],
    ...(area && setBounds(AREA_RANGE, area) !== null ? { area: { from: area.from, to: area.to } } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(own.length > 0 ? { choices: Object.fromEntries(own) } : {}),
  }
}

// ---------- Öffnen ----------

// `choices`: was die Ansicht zu den eigenen Angaben des Berichts sagt; was fehlt, entscheidet der Bericht
export type OpenedView = { filter: ReportFilter; choices: ReportChoices; missing: string[] }
// Waren bei „Alle Objekte“ dabei und sind jetzt archiviert, wo der Bericht nur die übrigen zeigt
function lostOf(saved: ReportViewSettings, properties: readonly ViewProperty[], scope: ReportScope): ViewProperty[] {
  const known = saved.properties.kind === 'all' ? saved.properties.known ?? [] : []
  const listed = listedProperties(properties, scope)
  return dropsArchived(scope) ? properties.filter((p) => known.includes(p.id) && !listed.some((l) => l.id === p.id)) : []
}
export function openSettings(view: ReportViewId, saved: ReportViewSettings, properties: readonly ViewProperty[]): OpenedView {
  const scope = REPORT_SOURCES[view]
  const missing: string[] = []
  const quoted = (names: readonly string[]) => namesText(names.map((n) => `„${n}“`))
  const archivedText = (names: readonly string[]) => `${quoted(names)} ${names.length === 1 ? 'ist archiviert und fehlt' : 'sind archiviert und fehlen'} in diesem Bericht.`
  const listed = listedProperties(properties, scope)
  let places: ReportFilter['properties'] = { kind: 'current' }
  if (saved.properties.kind === 'some') {
    const { items } = saved.properties
    const there = properties.filter((p) => items.some((i) => i.id === p.id))
    const gone = items.filter((i) => !there.some((p) => p.id === i.id)).map((i) => i.name)
    // Genau diese, auch archivierte und auch keines: Nie springt ein anderes ein (`offersProperties`)
    places = { kind: 'some', ids: there.map((p) => p.id) }
    if (gone.length > 0) missing.push(`${quoted(gone)} gibt es nicht mehr.`)
    const hidden = there.filter((p) => !listed.some((l) => l.id === p.id)).map(propertyName)
    if (hidden.length > 0) missing.push(archivedText(hidden))
    if (hidden.length === there.length) missing.push('Kein gewähltes Objekt ist übrig; wählen Sie oben neu.')
  } else if (saved.properties.kind === 'all') {
    // Ist nur noch eines nicht archiviert, gibt es „Alle Objekte“ nicht mehr zur Wahl; gemeint sind trotzdem alle
    places = canChooseProperties(properties) ? { kind: 'all' } : { kind: 'some', ids: listed.map((p) => p.id) }
    const hidden = lostOf(saved, properties, scope).map(propertyName)
    if (hidden.length > 0) missing.push(archivedText(hidden))
  }
  // Derselbe nachsichtige Leser wie für die Sitzung; was er oder dieser Bericht verwirft, zählt als unbekannt
  const read = readReportFilter(JSON.stringify({ v: 1, properties: { kind: 'current' }, time: saved.time, filters: saved.filters, ranges: { area: saved.area }, groups: { [view]: saved.group } }), [])
  const applied = appliedFilter(read, scope)
  const group = read.groups?.[view]
  const knownGroup = group !== undefined && (group === 'none' || (scope.groupings as readonly GroupingId[]).includes(group)) ? group : undefined
  const given = Object.entries(saved.choices ?? {})
  const choices = Object.fromEntries(given.filter(([id, v]) => choicesOf(view).some((c) => c.id === id && isChoiceValue(c, v))))
  const unknown = [
    ...(readTime(saved.time).kind !== saved.time.kind || (scope.time === 'none' && saved.time.kind !== 'default') ? ['Zeitraum'] : []),
    ...(applied.filters.length < saved.filters.length || (saved.area && !applied.ranges) ? ['Filter'] : []),
    ...(saved.group !== undefined && knownGroup === undefined ? ['Gruppen'] : []),
    ...(given.length > Object.keys(choices).length ? ['eigene Angaben'] : []),
  ]
  if (unknown.length > 0) missing.push(`Nicht alles aus dieser Ansicht kennt diese Fassung von Mietfuchs: ${andList(unknown)} gelten hier nur zum Teil.`)
  const { groups: _all, ...rest } = applied
  return { filter: { ...rest, properties: places, ...(knownGroup !== undefined ? { groups: { [view]: knownGroup } } : {}) }, choices, missing }
}

// Eine gewählte Kostenart, zu der es nichts (mehr) gibt: umbenannt, gelöscht oder in anderen Jahren. Der Bericht wäre sonst nur leer.
export function emptyCosts(groups: readonly FilterGroup[]): string | null {
  const none = groups.flatMap((g) => g.chips).filter((c) => c.pressed && c.count === 0 && c.id.startsWith('cost:')).map((c) => `„${c.label}“`)
  return none.length > 0 ? `Kosten der Art ${namesText(none)} gibt es in dieser Auswahl nicht.` : null
}

// ---------- Vergleichen ----------

const sorted = (s: ReportViewSettings): ReportViewSettings => ({ ...s, filters: [...s.filters].sort() })
const markOf = (s: ReportViewSettings): string => recordMark(sorted(s))
// Ein gelöschtes oder aus „Alle“ gefallenes Objekt hat der Nutzer nicht geändert; speichern lässt sich die Ansicht ohne es trotzdem
export const hasGone = (view: ReportViewId, saved: ReportViewSettings, properties: readonly ViewProperty[]): boolean =>
  saved.properties.kind === 'some' ? saved.properties.items.some((i) => !properties.some((p) => p.id === i.id)) : lostOf(saved, properties, REPORT_SOURCES[view]).length > 0
// Die eigenen Angaben: `shown` wie der Bericht sie zeigt, `wanted` wie der Nutzer sie gewählt hat. Was die Ansicht nicht nennt, hat
// erst mit einer eigenen Wahl etwas geändert.
export function isChanged(view: ReportViewId, saved: ReportViewSettings, filter: ReportFilter, properties: readonly ViewProperty[], shown: ReportChoices, wanted: ReportChoices): boolean {
  const opened = openSettings(view, saved, properties)
  const now = Object.fromEntries(choicesOf(view).flatMap((c) => { const v = (Object.hasOwn(opened.choices, c.id) ? shown : wanted)[c.id]; return v === undefined ? [] : [[c.id, v]] }))
  return markOf(settingsOf(view, opened.filter, properties, opened.choices)) !== markOf(settingsOf(view, filter, properties, now))
}
// Für „Änderungen speichern“: Wer die Objekte nicht angefasst hat, behält „Alle Objekte“, auch wenn es sie gerade nicht zu wählen gibt
export function nextSettings(view: ReportViewId, saved: ReportViewSettings, filter: ReportFilter, properties: readonly ViewProperty[], shown: ReportChoices): ReportViewSettings {
  const next = settingsOf(view, filter, properties, shown)
  const same = JSON.stringify(openSettings(view, saved, properties).filter.properties) === JSON.stringify(filter.properties)
  return saved.properties.kind === 'all' && same ? { ...next, properties: allOf(REPORT_SOURCES[view], properties) } : next
}

// ---------- Zeitraum: fest oder mitgehend ----------

export type TimeChoice = { preset: 'moving' | 'fixed'; moving: string; movingHint: string; fixed: { label: string; time: ReportTime }; fixedHint: string }
// Als Satz, wo es nichts zu entscheiden gibt. `year` das gezeigte Jahr, `own` das ohne eigene Wahl. Vorgabe ist das mitgehende; wer
// im Bericht selbst ein anderes gewählt hat, bekommt dieses vorgeschlagen, damit nach dem Speichern dasselbe dasteht.
export function timeChoice(scope: ReportScope, time: ReportTime, year: number, own: number): TimeChoice | string {
  if (scope.time === 'none') return 'Die Ansicht zeigt immer den Stand von heute.'
  const single = scope.time === 'year' || scope.oneYear === true
  if (time.kind === 'last') return scope.time === 'year' ? 'Die Ansicht zeigt immer das laufende Jahr.' : `Die Ansicht zeigt immer die letzten ${time.years} Jahre samt dem laufenden.`
  if (time.kind === 'default' && !single) return 'Die Ansicht zeigt alle Jahre, auch spätere.'
  // Über ein Jahr immer das gezeigte: Ein künftiges aus einem anderen Bericht gilt hier nicht (`selectionOf`)
  const span: ReportTime = scope.time === 'years' && time.kind !== 'default' ? time : { kind: 'year', year }
  const words = span.kind === 'years' ? spanText(span) : span.kind === 'year' ? String(span.year) : String(year)
  const before = scope.start === 'lastYear'
  return {
    preset: time.kind === 'default' || (time.kind === 'year' && scope.time === 'year' && time.year !== year) ? 'moving' : 'fixed',
    moving: !single ? 'Alle Jahre, auch spätere' : `Jeweils das ${before ? 'Vorjahr' : 'Jahr der Seitenleiste'} (gerade ${own})`,
    movingHint: !single ? 'Die Ansicht geht mit: Jedes neue Jahr kommt von selbst dazu.'
      : `Die Ansicht geht mit: Sie zeigt das Jahr${before ? ' vor dem, in dem Sie sie öffnen.' : ', das beim Öffnen in der Seitenleiste gewählt ist, also das, an dem Sie gerade arbeiten.'}`,
    fixed: { label: `Immer ${words}`, time: span },
    fixedHint: `Die Ansicht zeigt auch später ${words}.`,
  }
}

// ---------- In Worten ----------

function timeWords(scope: ReportScope, t: ReportTime): string | null {
  if (scope.time === 'none') return null
  if (t.kind === 'year') return `immer ${t.year}`
  if (t.kind === 'years') return `immer ${spanText(t)}`
  if (t.kind === 'last') return scope.time === 'year' ? 'laufendes Jahr' : `letzte ${t.years} Jahre`
  return scope.time === 'years' && !scope.oneYear ? 'alle Jahre' : scope.start === 'lastYear' ? 'jeweils Vorjahr' : 'Jahr der Seitenleiste'
}
export function placeWords(p: ReportViewSettings['properties']): string {
  return p.kind === 'all' ? 'Alle Objekte' : p.kind === 'current' ? 'Objekt der Seitenleiste' : p.items.length <= 3 ? p.items.map((i) => i.name).join(', ') : `${p.items.length} Objekte`
}
// Eigene Angaben, die nicht der Vorgabe entsprechen
export const choiceNotes = (view: ReportViewId, saved: ReportViewSettings): string[] =>
  choicesOf(view).flatMap((c) => { const v = saved.choices?.[c.id]; return isChoiceValue(c, v) && c.special?.(v) ? [c.words(v)] : [] })
// Unter dem Namen: Bericht, Objekte (erst ab zweien), Zeitraum, Filter
export function summaryText(report: string, saved: ReportViewSettings, properties: readonly ViewProperty[]): string {
  if (!isView(report)) return ''
  const scope = REPORT_SOURCES[report]
  // Mit einem einzigen Haus sagt der Name nichts; war ein anderes gespeichert, steht es da
  const onlyHouse = properties.length <= 1 && (saved.properties.kind !== 'some' || saved.properties.items.every((i) => i.id === properties[0]?.id))
  const filters = effectiveText(openSettings(report, saved, properties).filter, scope)
  return [entryOf(report)?.title, onlyHouse ? null : placeWords(saved.properties), timeWords(scope, saved.time), filters || null, ...choiceNotes(report, saved)].filter(Boolean).join(' · ')
}

// Für den Verlauf, der die Auswahl nur als JSON kennt
export const reportTitle = (report: string): string => (isView(report) ? entryOf(report)?.title : undefined) ?? report
export function settingsWords(json: string): string {
  let s: ReportViewSettings
  try { s = JSON.parse(json) as ReportViewSettings } catch { return 'unlesbar' }
  if (s.v !== 1) return 'aus einer anderen Fassung'
  const t = s.time
  const n = s.filters.length + (s.area ? 1 : 0)
  const time = t.kind === 'year' ? `immer ${t.year}` : t.kind === 'years' ? `immer ${spanText(t)}` : t.kind === 'last' ? `letzte ${t.years} Jahre` : 'ohne festes Jahr'
  const own = [...(s.group !== undefined ? ['eigene Gruppen'] : []), ...Object.values(REPORT_CHOICES).flat().flatMap((c) => { const v = s.choices?.[c.id]; return isChoiceValue(c, v) ? [c.words(v)] : [] })]
  return [placeWords(s.properties), time, n === 0 ? 'ohne Filter' : n === 1 ? '1 Filter' : `${n} Filter`, ...own].join(', ')
}

// Welcher Bericht sich öffnet, sonst warum nicht
// Den Bestand zählt die Seite an den heutigen Objekten; ein ausdrücklich gewähltes kann ein anderes sein, und der Bericht sagt dort selbst, was fehlt
export function viewStanding(saved: Pick<SavedReportView, 'report' | 'settings'>, stock: ReportStock): { report: ReportViewId; reason: string | null } | { report: null; reason: string } {
  const { report } = saved
  if (!isView(report) || saved.settings.v !== 1) return { report: null, reason: 'Diesen Bericht kennt diese Fassung von Mietfuchs nicht. Die Ansicht stammt vermutlich aus einer neueren.' }
  const fit = entryOf(report)?.fits?.(saved.settings.properties.kind === 'some' ? { units: 1, tenancies: 1, meters: 1, properties: stock.properties } : stock) ?? 'show'
  return { report, reason: fit === 'show' ? null : fit === 'hide' ? 'Diesen Bericht gibt es erst ab zwei Objekten.' : fit.reason }
}
