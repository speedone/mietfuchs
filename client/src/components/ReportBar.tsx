// Die Leiste eines Berichts (#1144): Objekte, Zeitraum, „Filter“, „Gruppieren nach“, rechts Drucken und CSV, darunter die Marken der
// gesetzten Filter und wie gezählt wird. Gebaut wie die Werkzeugzeile der Listen (TableTools.tsx) aus denselben Teilen
// (FilterTools.tsx) und Klassen. Der Zustand gilt für alle angeschlossenen Berichte (reportFilterState.tsx); was dieser nicht
// kennt, steht grau da. Mit einem Haus und wenigen Zeilen bleiben Zeitraum, Drucken und CSV.
import { namesText } from '../tenantResultsView'
import { useEffect, useId, useRef } from 'react'
import { fmtDate } from '../api'
import type { FilterRange } from '../filterView'
import { localToday } from '../periodForm'
import { REPORT_PDF } from '../pdfExport'
import type { PrintList } from '../printList'
import { propertyName } from '../propertyView'
import { canChooseProperties, currentIfNone, effectiveCount, isReportFilterSet, fromFilterValue, GROUPING_LABELS, groupingsFor, lastYearsText, movedRange, offersEarly, propertyFilterId, reportMarks, resetReportFilter, toFilterValue, type GroupingId, type ReportFilter, type ReportTime } from '../reportFilter'
import type { ReportSelection } from '../reportFilterState'
import { compareLabel, TOOLS_FROM, type FilterGroup } from '../tableView'
import { isArchived } from '../../../shared/archive.ts'
import Field from './Field'
import { FilterButton, FilterMarks, FilterPanel, useFilterPanel } from './FilterTools'
import ListPrint from './ListPrint'
import { useAfterDelay } from './LoadGate'
import { NoticeBox } from './Notice'
import { OpenViewRow, SaveViewButton } from './SavedReportViews'
import { useSavedViews } from '../savedReportViews'
import type { ReportChoices } from '../storedChoice'
import type { FailedPart } from '../useReportParts'

const COUNTS_TEXT = {
  calendar: () => 'Zählt nach Kalenderjahr: Jahr der Zahlung, wie in der Steuer.',
  period: () => 'Zählt nach Abrechnungszeitraum; er gehört zu dem Jahr, in dem er beginnt.',
  day: () => `Stand heute, ${fmtDate(localToday())}.`,
  each: () => 'Jede Spalte nennt, wie sie zählt.',
}
const YEAR_LABEL = { calendar: 'Kalenderjahr', period: 'Abrechnungsjahr', day: 'Jahr', each: 'Jahr' }

export default function ReportBar({ sel, choices = {}, groups, ranges, rows, dataYears = [], print, csv, wait }: {
  sel: ReportSelection
  // Die eigenen Angaben des Berichts (`REPORT_CHOICES`), wie er sie gerade zeigt
  choices?: ReportChoices
  // Chips und Grenzen der Merkmale, die der Bericht kennt (`filterGroups`, `areaRanges`)
  groups: readonly FilterGroup[]
  ranges: readonly FilterRange[]
  // Zeilen ohne Filter: „Filter“ und „Gruppieren nach“ erst ab `TOOLS_FROM`, bei mehreren Objekten oder solange ein Merkmal
  // wirkt (Jahr und graue Marken haben ihr „×“ schon in der Marke)
  rows: number
  // Jahre mit Zahlen, die ein Bericht über mehrere Jahre zur Wahl stellt
  dataYears?: readonly number[]
  // Fehlen beide, gibt es nichts auszugeben
  print: (() => PrintList) | null
  csv: (() => void) | null
  // Warum beides gerade nicht geht (es wird geladen)
  wait: string | null
}) {
  const { filter, setFilter, scope, view, several, canChoose, current, listed, properties, thisYear, grouping } = sel
  const panel = useFilterPanel()
  const savable = useSavedViews() !== null
  const reasonId = useId()
  const marks = reportMarks(filter, scope, properties, thisYear, scope.time === 'years' && !scope.oneYear ? null : sel.defaultYear)
  // Mit einem einzigen Haus ist „dieses Haus“ keine Wahl, die man zurücksetzt
  const isSet = isReportFilterSet(canChoose ? filter : { ...filter, properties: { kind: 'current' } })
  const chosen = filter.properties
  const picking = canChoose && chosen.kind === 'some'
  const shown = [
    ...(picking ? [{ group: 'Objekte', first: true as const, chips: [...listed].sort((a, b) => Number(isArchived(a)) - Number(isArchived(b)) || compareLabel(propertyName(a), propertyName(b))).map((p) => ({ id: propertyFilterId(p.id), label: `${propertyName(p)}${isArchived(p) ? ' (archiviert)' : ''}`, pressed: chosen.ids.includes(p.id) })) }] : []),
    ...groups,
  ]
  // Ein offener Bereich bleibt offen, auch wenn das Feld beim Tippen gerade leer ist
  const areaText = filter.ranges?.area
  // Über mehrere Jahre fragt auch ein kleines Haus, was je Wohnung einkam
  const large = rows >= TOOLS_FROM || several || (scope.oneYear === true && sel.range !== null && sel.range.from < sel.range.to) || picking || filter.groups?.[view] !== undefined
  const early = offersEarly(scope, groups)
  const filtering = panel.open || effectiveCount(filter, scope) > 0 || !!(areaText && `${areaText.from}${areaText.to}`.trim())
  const tools = large || early || filtering
  const groupings = groupingsFor(scope, several)
  const value = toFilterValue(filter)
  const pickProperties = (kind: string) => {
    const next: ReportFilter['properties'] = kind === 'all' ? { kind: 'all' } : kind === 'some' ? { kind: 'some', ids: scope.compares ? sel.chosen.map((p) => p.id) : current && listed.some((p) => p.id === current.id) ? [current.id] : [] } : { kind: 'current' }
    setFilter({ ...filter, properties: next })
    // Die Liste der Objekte steht im Filterbereich
    if (kind === 'some' && !panel.open) panel.toggle()
  }
  // Mit der letzten Wahl können „Filter“ und „Alle zurücksetzen“ verschwinden; der Fokus geht dann auf den Titel statt ins Leere.
  const had = useRef(false)
  useEffect(() => {
    const has = isSet || tools
    if (had.current && !has && (document.activeElement === null || document.activeElement === document.body)) focusReportTitle()
    had.current = has
  }, [isSet, tools])
  const slow = useAfterDelay(wait !== null)
  return (
    <div role="group" aria-label="Auswahl für den Bericht" className="table-tools no-print" onKeyDown={panel.onKeyDown}>
      <OpenViewRow sel={sel} choices={choices} groups={groups} loaded={wait === null && rows > 0} />
      <div className="table-bar">
        {canChoose && (
          <Field label="Objekte" className="table-scope">
            <select value={scope.compares && chosen.kind === 'current' ? 'all' : chosen.kind} onChange={(e) => pickProperties(e.target.value)}>
              {!scope.compares && <option value="current">{current ? propertyName(current) : 'Dieses Objekt'}</option>}
              {canChooseProperties(properties) && <option value="all">Alle Objekte</option>}
              <option value="some">{chosen.kind === 'some' ? `Mehrere (${sel.chosen.length})` : 'Mehrere auswählen …'}</option>
            </select>
          </Field>
        )}
        {scope.time === 'year' && (
          <Field label={YEAR_LABEL[scope.counts]}>
            <select aria-label={YEAR_LABEL[scope.counts]} value={sel.year}
              onChange={(e) => { const year = Number(e.target.value); setFilter({ ...filter, time: year === sel.defaultYear ? { kind: 'default' } : { kind: 'year', year } }) }}>
              {sel.years.map((y) => <option key={y} value={y}>{y === sel.defaultYear ? `${y} (Vorgabe)` : y}</option>)}
            </select>
          </Field>
        )}
        {scope.time === 'years' && <YearsField sel={sel} dataYears={dataYears} />}
        {tools && (shown.length > 0 || ranges.length > 0) && <FilterButton panel={panel} count={effectiveCount(filter, scope)} />}
        {(large || (filtering && !early)) && groupings.length > 0 && (
          <Field label="Gruppieren nach">
            <select value={grouping} onChange={(e) => setFilter({ ...filter, groups: { ...filter.groups, [view]: e.target.value as GroupingId } })}>
              <option value="none">{GROUPING_LABELS.none}</option>
              {groupings.map((g) => <option key={g} value={g}>{GROUPING_LABELS[g]}</option>)}
            </select>
          </Field>
        )}
        {(print || csv || savable) && (
          <span className="table-list-actions">
            {print && <ListPrint list={print} about={sel.chosen.map((p) => p.id)} quiet name="Drucken" noun={REPORT_PDF} disabled={wait !== null} describedBy={wait !== null ? reasonId : undefined} />}
            {csv && <button type="button" className="btn ghost" aria-label="Als CSV exportieren" disabled={wait !== null} aria-describedby={wait !== null ? reasonId : undefined} onClick={csv}>Als CSV</button>}
            <SaveViewButton sel={sel} choices={choices} />
          </span>
        )}
      </div>
      {tools && <FilterPanel panel={panel} groups={shown} ranges={ranges} value={value} onChange={(v) => setFilter(fromFilterValue(filter, v))} />}
      {wait !== null && (print || csv) && <p id={reasonId} className={slow ? 'muted text-s m-0' : 'sr-only'}>{wait}</p>}
      <FilterMarks panel={panel} marks={marks} value={value} resettable={isSet} onReset={() => setFilter(resetReportFilter(filter))}
        onChange={(v) => setFilter(currentIfNone(fromFilterValue(filter, v)))} />
      <p className="muted text-s m-0">{scope.countsText?.(sel.range) ?? COUNTS_TEXT[scope.counts]()}</p>
    </div>
  )
}

// „Alle Jahre“, die letzten fünf, ein Jahr oder „Von … bis …“ mit zwei Feldern daneben. Mit nur einem Jahr gibt es nichts zu wählen.
function YearsField({ sel, dataYears }: { sel: ReportSelection; dataYears: readonly number[] }) {
  const { filter, setFilter, scope, range, thisYear } = sel
  const time = filter.time
  const one = scope.oneYear === true
  const years = [...new Set([...dataYears, ...(one ? sel.years : []), ...(time.kind === 'last' ? [] : [range?.from, range?.to])])].filter((y) => y !== undefined).sort((a, b) => b - a)
  const [newest, oldest] = [years[0], years.at(-1)]
  if (newest === undefined || oldest === undefined || (years.length < 2 && time.kind === 'default')) return null
  const set = (next: ReportTime) => setFilter({ ...filter, time: next })
  const pick = (value: string) => set(value === 'all' || (one && value === String(sel.defaultYear)) ? { kind: 'default' } : value === 'last' ? { kind: 'last', years: 5 } : value === 'span' ? { kind: 'years', from: oldest, to: newest } : { kind: 'year', year: Number(value) })
  const label = YEAR_LABEL[scope.counts]
  return (
    <>
      <Field label={label}>
        <select value={time.kind === 'default' ? (one ? String(sel.defaultYear) : 'all') : time.kind === 'last' ? 'last' : time.kind === 'years' ? 'span' : String(time.year)} onChange={(e) => pick(e.target.value)}>
          {!one && <option value="all">Alle Jahre</option>}
          <option value="last">{lastYearsText(5, thisYear)}</option>
          <option value="span">Von … bis …</option>
          {years.map((y) => <option key={y} value={y}>{one && y === sel.defaultYear ? `${y} (Vorgabe)` : y}</option>)}
        </select>
      </Field>
      {time.kind === 'years' && (['from', 'to'] as const).map((side) => (
        <Field key={side} label={side === 'from' ? 'Von' : 'Bis'}>
          <select value={time[side]} onChange={(e) => set({ kind: 'years', ...movedRange(time, side, Number(e.target.value)) })}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
      ))}
    </>
  )
}

const focusReportTitle = () => document.querySelector<HTMLElement>('[data-report-title]')?.focus()
// „Erneut versuchen“ verschwindet mit dem Klick; der Fokus geht an den Titel des Berichts statt ins Leere.
export const retryFrom = (retry: () => void) => () => { focusReportTitle(); retry() }
export const NO_PROPERTY_TEXT = 'Wählen Sie oben in der Liste „Objekte“ (unter „Filter“) mindestens ein Objekt.'

// Was sich nicht laden ließ, vor den Zahlen und mit dem Weg zurück; die Summen nennen es ebenfalls (`missingText`).
export function ReportFailures({ failed, retry }: { failed: readonly FailedPart[]; retry: () => void }) {
  // Derselbe Grund einmal: Ist der Server fort, stünden sonst fünfundzwanzig gleiche Kästen über den Zahlen
  return [...new Set(failed.map((f) => f.error))].map((error) => ({ error, names: failed.filter((f) => f.error === error).map((f) => f.name) })).map(({ error, names }) => (
    <section key={error} aria-label={names.join(', ')}>
      <NoticeBox level="error" title={`Nicht geladen: ${names.join(', ')}`} action={`${error} Alle Zahlen darunter sind ohne ${names.length === 1 ? 'dieses Objekt' : 'diese Objekte'}.`} fix={{ label: 'Erneut versuchen', onClick: retry }} />
    </section>
  ))
}
export const missingText = (failed: readonly FailedPart[]): string | null => (failed.length > 0 ? `ohne ${namesText(failed.map((f) => f.name))} (nicht geladen)` : null)
export const WAIT_TEXT = 'Drucken und CSV gehen, sobald alles geladen ist.'
