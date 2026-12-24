// „Zähler“ (#1262): alle Zähler eines oder mehrerer Objekte je Zählerart, mit letztem Stand, zum Drucken auf Wunsch mit leeren
// Spalten. Lädt je Objekt, was auch die Seite „Zähler“ und das Ableseformular lesen; Tabellen und Sätze stehen in metersReportView.ts.
import { useMemo } from 'react'
import { api, fmtDate } from '../api'
import { saveBlob } from '../download'
import { METERS_TITLE, METERS_VACANT_NOTE, meterLines, metersCsv, metersPrint, metersView, type MetersPart } from '../metersReportView'
import { useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { METERS_FILL_CHOICE, METERS_RETIRED_CHOICE, useStoredFlag } from '../storedChoice'
import type { HeatingPlant, Meter, Reading, Tenancy, Unit } from '../types'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

export default function MetersReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('meters')
  const { applied, filter, scope, grouping, several, chosen } = sel
  const [fill, setFill] = useStoredFlag(METERS_FILL_CHOICE)
  const [withRetired, setWithRetired] = useStoredFlag(METERS_RETIRED_CHOICE)
  const switchTo = useSwitchTo()
  const toast = useToast()
  const today = localToday()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', async (id, signal) => {
    const get = <T,>(path: string) => api<T>(withProperty(path, id), { signal })
    const [units, tenancies, meters, readings, plants] = await Promise.all([
      get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'), get<Meter[]>('/api/meters'), get<Reading[]>('/api/readings'), get<HeatingPlant[]>('/api/heating-plants'),
    ])
    return { units, tenancies, meters, readings, plants }
  })
  const parts = useMemo((): MetersPart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data, archivedOn: chosen.find((c) => c.id === p.id)?.archivedOn ?? null })), [loaded, chosen])
  const all = useMemo(() => meterLines(parts, today), [parts, today])
  const view = useMemo(() => metersView(parts, all, applied, grouping, several, withRetired), [parts, all, applied, grouping, several, withRetired])
  // Gezählt wird, was ohne Filter dasteht
  const listed = all.filter((l) => withRetired || !l.retired)
  const facts = listed.flatMap((l) => l.facts ?? [])
  const groups = filterGroups(scope, { meter: listed.map((l) => l.meter.type), meterPlace: listed.map((l) => l.place), usage: facts.map((f) => f.kind) }, filter)
  const csv = () => {
    saveBlob(new Blob([metersCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('zaehler', today, sel, failed))
    toast(exportedText(METERS_TITLE, sel, failed))
  }
  const print = () => metersPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(today)}` }]), fill)
  const edit = async (id: string) => { if (await switchTo(id, undefined)) onNavigate('zaehler') }
  const shown = useWhenFresh({ view, failed, none: chosen.length === 0, loaded: parts.length > 0, only: parts.length === 1 ? parts[0]?.id ?? null : null, any: listed.length > 0, exist: all.length > 0, narrowed: effectiveText(filter, scope) !== '', retired: all.some((l) => l.retired) }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={METERS_TITLE} subtitle="Je Zählerart alle Zähler mit Nummer, Zuordnung und letztem Stand." onClose={onClose}>
      <ReportBar sel={sel} choices={{ ...(fill ? { [METERS_FILL_CHOICE.id]: true } : {}), ...(withRetired ? { [METERS_RETIRED_CHOICE.id]: true } : {}) }} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={listed.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <label className="checkline">
        <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
        <span>Beim Drucken leere Spalten zum Eintragen (Datum und neuer Stand)</span>
      </label>
      {(shown.retired || withRetired) && (
        <label className="checkline">
          <input type="checkbox" checked={withRetired} onChange={(e) => setWithRetired(e.target.checked)} />
          <span>Auch ausgebaute Zähler zeigen</span>
        </label>
      )}
      <p className="muted fine">{METERS_VACANT_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Zähler${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.only !== null && <EditButton place="Zähler" name={null} onClick={() => void edit(shown.only ?? '')} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.any && shown.narrowed ? 'Zu dieser Auswahl gibt es keinen Zähler.' : shown.exist ? 'Alle Zähler sind ausgebaut.' : 'Noch kein Zähler angelegt. Zähler und Ablesungen erfassen Sie auf der Seite „Zähler“.'}</p>}
          <ReportSections count={v.grouped ? v.blocks.length : 0}>{v.blocks.map((b) => {
            const tables = b.tables.map((t) => (
              <div key={t.title} className="stack">
                {v.grouped ? <h4 className="m-0 text-s">{t.title}</h4> : <h3 className="m-0">{t.title}</h3>}
                <ReportTable table={t.table} />
              </div>
            ))
            return v.grouped
              ? <ReportSection key={b.id} name={b.name} sum={b.count} count={v.blocks.length} className="stack"><EditButton place="Zähler" name={b.name} onClick={() => void edit(b.id)} />{tables}</ReportSection>
              : <div key={b.id} className="stack">{tables}</div>
          })}</ReportSections>
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
