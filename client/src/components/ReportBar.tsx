// Die Leiste eines Berichts (#1144): Objekte, Zeitraum, „Gruppieren nach“, „Filter“, rechts Drucken und CSV, darunter die Marken der
// gesetzten Filter und wie gezählt wird. Gebaut wie die Werkzeugzeile der Listen (TableTools.tsx) aus denselben Teilen
// (FilterTools.tsx) und Klassen. Der Zustand gilt für alle angeschlossenen Berichte (reportFilterState.tsx); was dieser nicht
// kennt, steht grau da. Mit einem Haus und wenigen Zeilen bleiben Zeitraum, Drucken und CSV.
import { useEffect, useId, useRef } from 'react'
import { fmtDate } from '../api'
import type { FilterRange } from '../filterView'
import { localToday } from '../periodForm'
import type { PrintList } from '../printList'
import { propertyName } from '../propertyView'
import { currentIfNone, effectiveCount, fromFilterValue, GROUPING_LABELS, groupingsFor, propertyFilterId, reportMarks, resetReportFilter, toFilterValue, type GroupingId, type ReportFilter } from '../reportFilter'
import type { ReportSelection } from '../reportFilterState'
import { TOOLS_FROM, type FilterGroup } from '../tableView'
import { isArchived } from '../../../shared/archive.ts'
import Field from './Field'
import { FilterButton, FilterMarks, FilterPanel, useFilterPanel } from './FilterTools'
import ListPrint from './ListPrint'
import { useAfterDelay } from './LoadGate'
import { NoticeBox } from './Notice'
import type { FailedPart } from '../useReportParts'

const COUNTS_TEXT = {
  calendar: () => 'Zählt nach Kalenderjahr: Jahr der Zahlung, wie in der Steuer.',
  period: () => 'Zählt nach Abrechnungszeitraum; er gehört zu dem Jahr, in dem er beginnt.',
  day: () => `Stand heute, ${fmtDate(localToday())}.`,
}
const YEAR_LABEL = { calendar: 'Kalenderjahr', period: 'Abrechnungsjahr', day: 'Jahr' }

export default function ReportBar({ sel, groups, ranges, rows, print, csv, wait }: {
  sel: ReportSelection
  // Chips und Grenzen der Merkmale, die der Bericht kennt (`filterGroups`, `areaRanges`)
  groups: readonly FilterGroup[]
  ranges: readonly FilterRange[]
  // Zeilen ohne Filter: „Filter“ und „Gruppieren nach“ erst ab `TOOLS_FROM`, bei mehreren Objekten oder solange ein Merkmal
  // wirkt (Jahr und graue Marken haben ihr „×“ schon in der Marke)
  rows: number
  // Fehlen beide, gibt es nichts auszugeben
  print: (() => PrintList) | null
  csv: (() => void) | null
  // Warum beides gerade nicht geht (es wird geladen)
  wait: string | null
}) {
  const { filter, setFilter, scope, view, several, canChoose, current, listed, properties, thisYear, grouping } = sel
  const panel = useFilterPanel()
  const reasonId = useId()
  const marks = reportMarks(filter, scope, properties, thisYear)
  const chosen = filter.properties
  const picking = canChoose && chosen.kind === 'some'
  const shown = [
    ...(picking ? [{ group: 'Objekte', chips: listed.map((p) => ({ id: propertyFilterId(p.id), label: `${propertyName(p)}${isArchived(p) ? ' (archiviert)' : ''}`, pressed: chosen.ids.includes(p.id) })) }] : []),
    ...groups,
  ]
  const tools = rows >= TOOLS_FROM || several || picking || effectiveCount(filter, scope) > 0 || filter.groups?.[view] !== undefined
  const groupings = groupingsFor(scope, several)
  const value = toFilterValue(filter)
  const pickProperties = (kind: string) => {
    const next: ReportFilter['properties'] = kind === 'all' ? { kind: 'all' } : kind === 'some' ? { kind: 'some', ids: current && listed.some((p) => p.id === current.id) ? [current.id] : [] } : { kind: 'current' }
    setFilter({ ...filter, properties: next })
    // Die Liste der Objekte steht im Filterbereich
    if (kind === 'some' && !panel.open) panel.toggle()
  }
  // Mit der letzten Marke kann „Filter“ verschwinden; der Fokus geht dann auf den Titel statt ins Leere.
  const hadMarks = useRef(false)
  useEffect(() => {
    if (hadMarks.current && marks.length === 0 && (document.activeElement === null || document.activeElement === document.body)) document.querySelector<HTMLElement>('[data-report-title]')?.focus()
    hadMarks.current = marks.length > 0
  }, [marks.length])
  const slow = useAfterDelay(wait !== null)
  return (
    <div role="group" aria-label="Auswahl für den Bericht" className="table-tools no-print" onKeyDown={panel.onKeyDown}>
      <div className="table-bar">
        {canChoose && (
          <Field label="Objekte">
            <select value={chosen.kind} onChange={(e) => pickProperties(e.target.value)}>
              <option value="current">{current ? propertyName(current) : 'Dieses Objekt'}</option>
              <option value="all">Alle Objekte</option>
              <option value="some">{chosen.kind === 'some' ? `Mehrere (${sel.chosen.length})` : 'Mehrere auswählen …'}</option>
            </select>
          </Field>
        )}
        {scope.time === 'year' && (
          <Field label={YEAR_LABEL[scope.counts]}>
            <select aria-label={YEAR_LABEL[scope.counts]} value={filter.time.kind === 'default' ? '' : String(sel.year)}
              onChange={(e) => setFilter({ ...filter, time: e.target.value === '' ? { kind: 'default' } : { kind: 'year', year: Number(e.target.value) } })}>
              <option value="">{`${sel.defaultYear} (wie ${sel.defaultYearFrom})`}</option>
              {sel.years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
        )}
        {tools && groupings.length > 0 && (
          <Field label="Gruppieren nach">
            <select value={grouping} onChange={(e) => setFilter({ ...filter, groups: { ...filter.groups, [view]: e.target.value as GroupingId } })}>
              <option value="none">{GROUPING_LABELS.none}</option>
              {groupings.map((g) => <option key={g} value={g}>{GROUPING_LABELS[g]}</option>)}
            </select>
          </Field>
        )}
        {tools && (shown.length > 0 || ranges.length > 0) && <FilterButton panel={panel} count={effectiveCount(filter, scope)} />}
        {(print || csv) && (
          <span className="table-list-actions">
            {print && <ListPrint list={print} quiet name="Drucken" disabled={wait !== null} describedBy={wait !== null ? reasonId : undefined} />}
            {csv && <button type="button" className="btn ghost" aria-label="Als CSV exportieren" disabled={wait !== null} aria-describedby={wait !== null ? reasonId : undefined} onClick={csv}>Als CSV</button>}
          </span>
        )}
      </div>
      {tools && <FilterPanel panel={panel} groups={shown} ranges={ranges} value={value} onChange={(v) => setFilter(fromFilterValue(filter, v))} />}
      {wait !== null && (print || csv) && <p id={reasonId} className={slow ? 'muted text-s m-0' : 'sr-only'}>{wait}</p>}
      <FilterMarks panel={panel} marks={marks} value={value} onReset={() => setFilter(resetReportFilter(filter))}
        onChange={(v) => setFilter(currentIfNone(fromFilterValue(filter, v)))} />
      <p className="muted text-s m-0">{COUNTS_TEXT[scope.counts]()}</p>
    </div>
  )
}

// Was sich nicht laden ließ, vor den Zahlen und mit dem Weg zurück; die Summen nennen es ebenfalls (`missingText`).
export function ReportFailures({ failed, retry }: { failed: readonly FailedPart[]; retry: () => void }) {
  return failed.map((f) => (
    <section key={f.id} aria-label={f.name}>
      <NoticeBox level="error" title={`Nicht geladen: ${f.name}`} action={`${f.error} Alle Zahlen darunter sind ohne dieses Objekt.`} fix={{ label: 'Erneut versuchen', onClick: retry }} />
    </section>
  ))
}
export const missingText = (failed: readonly FailedPart[]): string | null => (failed.length > 0 ? `ohne ${failed.map((f) => f.name).join(', ')} (nicht geladen)` : null)
export const WAIT_TEXT = 'Drucken und CSV gehen, sobald alles geladen ist.'

// Nichts übrig: Satz und Weg zurück
export function NothingLeft({ sel, text = 'Zu dieser Auswahl gibt es keine Zahlen.' }: { sel: ReportSelection; text?: string }) {
  return (
    <div>
      <p className="empty m-0">{text}</p>
      <button type="button" className="btn small secondary no-print" onClick={() => sel.setFilter({ ...resetReportFilter(sel.filter), properties: sel.filter.properties, time: sel.filter.time })}>Filter zurücksetzen</button>
    </div>
  )
}
