// „Ergebnis je Mieter“ (#773): die Übersicht eines Objekts, seit #1144 auch mehrerer oder aller (vorher ein eigener Bericht
// „Ergebnis aller Objekte“), mit Filter, Gruppen, Druck und Datei aus der Seite. Lädt `GET /api/settlement-overview` und rechnet
// nichts selbst; weggelassen und addiert wird in tenantResultsView.ts. Ohne Wahl steht genau der Abrechnungszeitraum der
// Seitenleiste da, sonst alle, die im gewählten Jahr beginnen.
import { useMemo, useRef } from 'react'
import { api, fmtDate } from '../api'
import { saveBlob } from '../download'
import { effectiveLandlord } from '../landlord'
import { usePeriod } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups, type UnitFacts } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { hiddenResultsText, namesText, RESULTS_NOTE, resultsCsv, resultsPrint, resultsView, settlementFacts, type ResultsPart } from '../tenantResultsView'
import type { Tenancy, Unit } from '../types'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { periodsBetween, rulesOf } from '../../../shared/period.ts'
import type { SettlementOverview } from '../../../shared/tenantOverview.ts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import TenantOverviewTable from './TenantOverviewTable'

type Loaded = Pick<ResultsPart, 'parts' | 'tenancies'> & { numbers: [string, string][] }

// Zeiträume des Objekts, die im Jahr beginnen, außer dem gezeigten: Nach einer Umstellung sind es zwei
export function otherPeriods(property: Parameters<typeof rulesOf>[0], year: number, shownKey: string): string[] {
  return periodsBetween(rulesOf(property), `${year}-01-01`, `${year}-12-31`).filter((p) => p.from.startsWith(`${year}-`) && p.key !== shownKey).map((p) => `${fmtDate(p.from)} bis ${fmtDate(p.to)}`)
}

export default function TenantResultsReport({ onClose, settings = null }: ReportViewProps) {
  const sel = useReportSelection('tenantResults')
  const { filter, scope, year, grouping, several, chosen, current } = sel
  const { key, param } = usePeriod()
  // Der Zeitraum der Seitenleiste, solange weder Objekt noch Jahr gewählt sind
  const own = filter.properties.kind === 'current' && filter.time.kind === 'default'
  // Alle Objekte kommen mit einem Abruf; gleichzeitige Teile desselben Ladens teilen ihn sich
  const shared = useRef<{ signal: AbortSignal; all: Promise<SettlementOverview> } | null>(null)
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, own ? `zeitraum ${param}` : `jahr ${year}`, async (id, signal): Promise<Loaded> => {
    const overview = own
      ? api<SettlementOverview>(withProperty(`/api/settlement-overview?scope=property&period=${encodeURIComponent(param)}`, id), { signal })
      : (shared.current?.signal === signal ? shared.current : (shared.current = { signal, all: api<SettlementOverview>(`/api/settlement-overview?scope=all&year=${year}`, { signal }) })).all
    const [all, units, tenancies] = await Promise.all([overview, api<Unit[]>(withProperty('/api/units', id), { signal }), api<Tenancy[]>(withProperty('/api/tenancies', id), { signal })])
    const facts = unitFactsOf(units, localToday())
    return {
      parts: all.parts.filter((p) => p.propertyId === id),
      tenancies: new Map(tenancies.flatMap((t): [string, UnitFacts][] => { const f = facts.get(t.unitId); return f ? [[t.id, f]] : [] })),
      numbers: tenancies.flatMap((t): [string, string][] => (t.tenantNumber ? [[t.id, t.tenantNumber]] : [])),
    }
  })
  const toast = useToast()
  const parts = useMemo((): ResultsPart[] => loaded.map((p) => ({ id: p.id, name: p.name, parts: p.data.parts, tenancies: p.data.tenancies })), [loaded])
  const view = useMemo(() => resultsView(parts, filter, grouping, year, several), [parts, filter, grouping, year, several])
  const rows = useMemo(() => parts.flatMap((p) => p.parts.flatMap((x) => x.rows.map((r) => ({ ...settlementFacts(r, x), unit: p.tenancies.get(r.tenancyId) })))), [parts])
  const groups = filterGroups(scope, { result: rows.flatMap((r) => r.result ?? []), stage: rows.map((r) => r.stage), usage: rows.flatMap((r) => r.unit?.kind ?? []) }, filter)
  const others = own && current ? otherPeriods(current, year, key) : []
  const othersText = others.length > 0 ? `Im Jahr ${year} beginnt noch ein Abrechnungszeitraum (${others.join(', ')}); er ist hier nicht enthalten. Wählen Sie ihn in der Seitenleiste.` : null
  const periods = [...new Set(parts.flatMap((p) => p.parts.flatMap((x) => (x.period ? [x.period.label] : []))))]
  const csv = () => {
    const name = reportFilename('ergebnis-je-mieter', !several && periods.length === 1 && periods[0] ? periods[0] : String(year), sel, failed)
    saveBlob(new Blob([resultsCsv(view, new Map(loaded.flatMap((p) => p.data.numbers)))], { type: 'text/csv;charset=utf-8' }), name)
    toast(`${exportedText('Ergebnis je Mieter', sel, failed)}${view.notInFile.length > 0 ? ` Ohne Abrechnung und deshalb nicht in der Datei: ${namesText(view.notInFile)}.` : ''}`)
  }
  const landlords = settings ? [...new Set(chosen.map((p) => effectiveLandlord(p, settings).landlordName.trim()).filter((n) => n !== ''))] : []
  const print = () => {
    const sheet = resultsPrint(view, reportFacts(sel, failed, [
      { label: 'Abrechnungsjahr', value: String(year) }, ...(landlords.length > 0 ? [{ label: 'Vermieter', value: landlords.join(', ') }] : []),
    ]))
    return othersText ? { ...sheet, notes: [othersText, ...(sheet.notes ?? [])] } : sheet
  }
  const shown = useWhenFresh({ view, failed, othersText, none: chosen.length === 0, loaded: parts.length > 0, narrowed: rows.length > 0 && effectiveText(filter, scope) !== '' }, fresh)
  const hidden = hiddenResultsText(shown.view)
  return (
    <ReportFrame title="Ergebnis je Mieter" subtitle="Nachzahlung oder Guthaben und neue Vorauszahlung je Mieter." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, rows.map((r) => r.unit?.areaM2 ?? null), filter)} rows={rows.length}
        print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{RESULTS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`das Ergebnis je Mieter${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
        {hidden !== null && <p className="m-0">{hidden}</p>}
        {shown.othersText !== null && <p className="m-0">{shown.othersText}</p>}
        {shown.view.gaps.length > 0 && <ul className="m-0">{shown.view.gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
        {shown.loaded && (shown.view.empty && shown.narrowed
          ? <p className="empty m-0">Zu dieser Auswahl gibt es keine Abrechnung.</p>
          : <TenantOverviewTable view={shown.view} />)}
      </LoadGate>
    </ReportFrame>
  )
}
