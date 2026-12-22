// „Mieterhöhungen im Überblick“ (#1145): der Bericht zum Fenster im Reiter „Mietverhältnisse“, über mehrere Objekte, gefiltert, mit Druck
// und Datei. Lädt `GET /api/rent-increase-overview` je Objekt wie das Fenster, ohne Vergleichsmiete; Zeilen und Summen in
// rentIncreaseReportView.ts.
import { useMemo, useState } from 'react'
import { api, fmtDate } from '../api'
import { saveBlob } from '../download'
import { drawerTarget } from '../jumpTargets'
import { useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import { increaseState, minimumCents, storedMinimum } from '../rentIncreaseOverview'
import { increaseRows, INCREASES_NOTE, INCREASES_TITLE, minimumNote, rentIncreaseCsv, rentIncreasePrint, rentIncreaseView, type IncreasePart } from '../rentIncreaseReportView'
import type { ReportViewProps } from '../reportViews'
import type { RentIncreaseOverview } from '../types'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Stammdaten · Mietverhältnisse'

export default function RentIncreaseReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('rentIncreases')
  const { applied, filter, scope, grouping, several, chosen } = sel
  const switchTo = useSwitchTo()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, 'heute', (id, signal) => api<RentIncreaseOverview>(withProperty('/api/rent-increase-overview?scope=property', id), { signal }))
  const [minimum] = useState(() => minimumNote(minimumCents(storedMinimum())))
  const toast = useToast()
  const parts = useMemo((): IncreasePart[] => loaded.map((p) => ({ id: p.id, name: p.name, data: p.data, archivedOn: chosen.find((c) => c.id === p.id)?.archivedOn ?? null })), [loaded, chosen])
  const view = useMemo(() => rentIncreaseView(parts, applied, grouping, several), [parts, applied, grouping, several])
  const all = useMemo(() => parts.flatMap(increaseRows), [parts])
  const groups = filterGroups(scope, { increase: all.map(increaseState) }, filter)
  const csv = () => {
    saveBlob(new Blob([rentIncreaseCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('mieterhoehungen', localToday(), sel, failed))
    toast(exportedText(INCREASES_TITLE, sel, failed))
  }
  const print = () => rentIncreasePrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(localToday())}` }]))
  const edit = async (id: string) => { if (await switchTo(id, undefined)) onNavigate('stammdaten:mietverhaeltnisse', drawerTarget('rentIncreaseOverview')) }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={INCREASES_TITLE} subtitle="Je Mietverhältnis, ab wann eine Erhöhung möglich ist und wie viel die Kappungsgrenze zulässt." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, all.map((r) => (r.areaM2 > 0 ? r.areaM2 : null)), filter)} rows={all.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{INCREASES_NOTE}</p>
      {minimum !== null && <p className="muted fine">{minimum}</p>}
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Mieterhöhungen${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.narrowed ? 'Zu dieser Auswahl gibt es kein Mietverhältnis.' : shown.several ? 'In keinem gewählten Objekt läuft ein Mietverhältnis über Wohnraum.' : 'In diesem Objekt läuft kein Mietverhältnis über Wohnraum.'}</p>}
          {!v.empty && <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && `, ${missingText(shown.failed)}`}</p>}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {!v.empty && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (b.title === null
            ? <ReportTable key={b.key} table={b.table} />
            : (
              <ReportSection key={b.key} name={b.title} sum={b.sum} count={v.blocks.length} className="stack">
                {v.blocks.length < FOLD_FROM && <p className="muted m-0">{b.sum}</p>}
                <ReportTable table={b.table} />
              </ReportSection>
            )))}</ReportSections>
          {v.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
