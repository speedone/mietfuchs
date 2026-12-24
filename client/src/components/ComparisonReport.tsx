// „Objektvergleich“ (#1146): die Objekte nebeneinander mit den Zahlen aus fünf Berichten, für ein Jahr. Jede Spalte lädt für sich und
// steht da, sobald sie vollständig ist; die Betriebskosten rechnen am längsten (je Objekt alle Abrechnungen) und fangen deshalb erst an,
// wenn die übrigen da sind. Welche Zahl in welche Zelle kommt, steht in comparisonView.ts. Gedruckt und gespeichert wird erst das Ganze.
import { useCallback, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { COMPARISON_COLUMNS, COMPARISON_NOTE, COMPARISON_TITLE, comparisonCsv, comparisonPrint, comparisonView, type ComparisonProperty, type ComparisonSources, type Source } from '../comparisonView'
import { costPerAreaPath } from '../costPerAreaView'
import { saveBlob } from '../download'
import { maintenancePath } from '../maintenanceHistoryView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { propertyName } from '../propertyView'
import { rentHistoryPath } from '../rentHistoryView'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import { REPORTS } from '../reports'
import type { ReportViewProps } from '../reportViews'
import { SURPLUS_PATH } from '../surplusView'
import { isFresh, useLoad, type LoadState } from '../useLoad'
import { useReportParts, type FailedPart, type ReportParts } from '../useReportParts'
import type { CostPerAreaReport } from '../../../shared/costPerArea.ts'
import type { MaintenanceHistory } from '../../../shared/maintenanceHistory.ts'
import type { RentHistoryReport } from '../../../shared/rentHistory.ts'
import type { SurplusYears } from '../../../shared/surplusYears.ts'
import type { VacancyReport } from '../../../shared/vacancy.ts'
import { useToast } from './feedback'
import { NoticeBox } from './Notice'
import ReportBar, { NO_PROPERTY_TEXT, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportTable from './ReportTable'

const get = <T,>(path: string, signal: AbortSignal): Promise<T> => api<T>(path, { signal })
// Fertig, auch wenn alles scheiterte: Dann fehlt die Spalte, und die übrigen gelten
const failureOf = (s: LoadState): string | null => (s.phase === 'failed' ? s.message : s.phase === 'ready' && s.inert && !s.loading ? s.error ?? '' : null)

function sourceOf<T>(p: ReportParts<T>, chosen: readonly ComparisonProperty[], started = true): { source: Source<T>; failed: FailedPart[] } {
  const error = failureOf(p.state)
  if (!started || (!p.fresh && error === null)) return { source: { ready: false, data: new Map(), failed: new Set() }, failed: [] }
  const failed = error === null ? p.failed : chosen.map((c) => ({ id: c.id, name: c.name, error }))
  return { source: { ready: true, data: new Map(error === null ? p.parts.map((x) => [x.id, x.data]) : []), failed: new Set(failed.map((f) => f.id)) }, failed }
}

export default function ComparisonReport({ onClose, onOpenReport }: ReportViewProps) {
  const sel = useReportSelection('comparison')
  const { chosen, year } = sel
  const today = localToday()
  const toast = useToast()
  const properties = useMemo(() => chosen.map((p): ComparisonProperty => ({ id: p.id, name: propertyName(p), archivedOn: p.archivedOn ?? null, ownedFrom: p.ownershipTransferOn ?? null })), [chosen])
  const rent = useReportParts(chosen, '', (id, signal) => get<RentHistoryReport>(rentHistoryPath(id), signal))
  const vacancy = useReportParts(chosen, String(year), (id, signal) => get<VacancyReport>(withProperty(`/api/vacancy/${year}`, id), signal))
  const maintenance = useReportParts(chosen, '', (id, signal) => get<MaintenanceHistory>(maintenancePath(id), signal))
  // Die Steuer antwortet einmal für alle Objekte und Jahre
  const [tax, setTax] = useState<SurplusYears | null>(null)
  const { state: taxState, retry: retryTax } = useLoad(useCallback(async (signal: AbortSignal) => { const data = await get<SurplusYears>(SURPLUS_PATH, signal); if (!signal.aborted) setTax(data) }, []))
  const settled = [rent.state, vacancy.state, maintenance.state, taxState].every((s) => isFresh(s) || failureOf(s) !== null)
  const started = useRef(false)
  if (settled) started.current = true
  const costs = useReportParts(started.current ? chosen : [], '', (id, signal) => get<CostPerAreaReport>(costPerAreaPath(id), signal))

  const taxError = failureOf(taxState)
  const loads = {
    rent: sourceOf(rent, properties), costs: sourceOf(costs, properties, started.current), vacancy: sourceOf(vacancy, properties), maintenance: sourceOf(maintenance, properties),
    surplus: {
      source: { ready: isFresh(taxState) || taxError !== null, data: new Map((tax?.properties ?? []).map((p) => [p.propertyId, p])), failed: new Set(taxError !== null ? properties.map((p) => p.id) : []) },
      failed: taxError !== null ? properties.map((p) => ({ id: p.id, name: p.name, error: taxError })) : [],
    },
  }
  const sources: ComparisonSources = { rent: loads.rent.source, costs: loads.costs.source, vacancy: loads.vacancy.source, maintenance: loads.maintenance.source, surplus: loads.surplus.source }
  const view = comparisonView(properties, sources, year, today)
  const missing = COMPARISON_COLUMNS.flatMap((c) => { const { failed } = loads[c.id]; const [first] = failed; return first ? [{ label: c.label, text: `${failed.length === properties.length ? 'alle Objekte' : failed.map((f) => f.name).join(', ')}. ${first.error}` }] : [] })
  const failed = [...new Map(COMPARISON_COLUMNS.flatMap((c) => loads[c.id].failed).map((f) => [f.id, f])).values()]
  const retry = () => { for (const p of [rent, vacancy, maintenance, costs]) if (p.failed.length > 0 || failureOf(p.state) !== null) p.retry(); if (taxError !== null) retryTax() }
  const ready = view.pending.length === 0
  const csv = () => {
    saveBlob(new Blob([comparisonCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('objektvergleich', String(year), sel, failed))
    toast(exportedText(COMPARISON_TITLE, sel, []) + (failed.length > 0 ? ' Nicht alle Zahlen waren geladen; sie fehlen in der Datei.' : ''))
  }
  const print = () => comparisonPrint(view, [...reportFacts(sel, [], [{ label: 'Jahr', value: String(year) }]), ...missing.map((m) => ({ label: `Nicht geladen: ${m.label}`, value: m.text }))])
  const title = (id: string): string => REPORTS.find((r) => r.id === id)?.title ?? ''
  return (
    <ReportFrame title={COMPARISON_TITLE} subtitle="Ihre Objekte nebeneinander, für ein Jahr." onClose={onClose}>
      <ReportBar sel={sel} groups={[]} ranges={[]} rows={properties.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={ready ? null : WAIT_TEXT} />
      <p className="muted fine">{COMPARISON_NOTE}</p>
      <div className="stack">
        {view.empty && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        {missing.length > 0 && (
          <NoticeBox level="error" title="Nicht alle Zahlen geladen" action="Wo eine fehlt, steht ein Strich." fix={{ label: 'Erneut versuchen', onClick: retryFrom(retry) }}>
            <ul className="m-0">{missing.map((m) => <li key={m.label}>{m.label}: {m.text}</li>)}</ul>
          </NoticeBox>
        )}
        {!view.empty && <ReportTable table={view.table} />}
        {/* Steht immer da, sonst liest ein Bildschirmleser die Änderung nicht vor; unter der Tabelle, damit sie nicht rückt, wenn er kürzer wird (#1273) */}
        <p className="muted m-0" role="status">{view.empty || ready ? '' : `Wird noch geladen: ${view.pending.join(', ')}${started.current && costs.progress ? ` (${costs.progress})` : ''}.`}</p>
        {view.notes.length > 0 && <ul className="m-0">{view.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        {/* Erst mit fertigen Zahlen: Bis dahin wächst die Tabelle, und die Knöpfe rückten mit (#1273) */}
        {!view.empty && ready && (
          <div className="no-print">
            <h3 className="m-0">Mehr zu einer Spalte</h3>
            <p className="muted fine m-0">Öffnet den Bericht mit denselben Objekten und demselben Jahr.</p>
            <div className="row mt-2">
              {COMPARISON_COLUMNS.map((c) => <button key={c.id} type="button" className="btn small secondary" onClick={() => onOpenReport(c.view, year)}>{title(c.view)}</button>)}
            </div>
          </div>
        )}
      </div>
    </ReportFrame>
  )
}
