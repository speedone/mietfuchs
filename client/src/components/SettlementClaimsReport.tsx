// „Nachzahlungen und Guthaben aus Abrechnungen“ (#1145): der Bericht zur Karte im Mietkonto, über mehrere Objekte, gefiltert, mit Druck
// und Datei. Lädt `GET /api/settlement-claims` je Objekt wie die Karte; ausgewählt und addiert wird in settlementClaimsReportView.ts.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { SETTLEMENT_CLAIMS_TARGET } from '../jumpTargets'
import { useSwitchPropertyYear } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { claimResult, claimState, CLAIMS_NOTE, CLAIMS_TITLE, settlementClaimsCsv, settlementClaimsPrint, settlementClaimsView, type ClaimsPart } from '../settlementClaimsReportView'
import type { SettlementClaims, Tenancy, Unit } from '../types'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Zahlungen'

export default function SettlementClaimsReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('settlementClaims')
  const { applied, filter, scope, year, thisYear, grouping, several, chosen } = sel
  const switchPropertyYear = useSwitchPropertyYear()
  // Die Antwort nennt alle Jahre; ein anderes Jahr lädt nicht neu
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', async (id, signal): Promise<Pick<ClaimsPart, 'claims' | 'units'>> => {
    const [claims, units, tenancies] = await Promise.all([
      api<SettlementClaims>(withProperty('/api/settlement-claims', id), { signal }), api<Unit[]>(withProperty('/api/units', id), { signal }), api<Tenancy[]>(withProperty('/api/tenancies', id), { signal }),
    ])
    const facts = unitFactsOf(units, localToday())
    return { claims, units: new Map(tenancies.flatMap((t) => { const f = facts.get(t.unitId); return f ? [[t.id, f] as const] : [] })) }
  })
  const toast = useToast()
  const parts = useMemo((): ClaimsPart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, rentElsewhere: property?.rentElsewhereFrom !== undefined }
  }), [loaded, chosen])
  const view = useMemo(() => settlementClaimsView(parts, applied, grouping, several, year, thisYear), [parts, applied, grouping, several, year, thisYear])
  const all = useMemo(() => settlementClaimsView(parts, EMPTY_REPORT_FILTER, 'none', several, year, thisYear).rows, [parts, several, year, thisYear])
  const facts = all.flatMap((c) => parts.find((p) => p.id === c.propertyId)?.units.get(c.tenancyId) ?? [])
  const groups = filterGroups(scope, { result: all.flatMap((c) => claimResult(c) ?? []), claim: all.map(claimState), usage: facts.map((f) => f.kind) }, filter)
  const hasRows = view.rows.length > 0
  const csv = () => {
    saveBlob(new Blob([settlementClaimsCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('nachzahlungen-und-guthaben', String(year), sel, failed))
    toast(exportedText(CLAIMS_TITLE, sel, failed))
  }
  const print = () => settlementClaimsPrint(view, year, reportFacts(sel, failed, [{ label: 'Kalenderjahr', value: String(year) }, { label: 'Offene Beträge', value: 'Stand heute' }]))
  const edit = async (id: string) => { if (await switchPropertyYear(id, year)) onNavigate('mietkonto:zahlungen', SETTLEMENT_CLAIMS_TARGET) }
  const shown = useWhenFresh({ view, year, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  const rows = v.rows.length > 0
  return (
    <ReportFrame title={CLAIMS_TITLE} subtitle="Je Mieter das Ergebnis abgeschlossener Abrechnungen und was davon noch offen ist." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={all.length} print={hasRows ? print : null} csv={hasRows ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{CLAIMS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Nachzahlungen und Guthaben${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && !rows && <p className="empty m-0">{shown.narrowed ? 'Zu dieser Auswahl gibt es keinen Posten.' : `Im Kalenderjahr ${shown.year} gibt es keine Nachzahlung und kein Guthaben aus abgeschlossenen Abrechnungen.`}</p>}
          {rows && <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && `, ${missingText(shown.failed)}`}</p>}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {rows && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (b.title === null
            ? <ReportTable key={b.key} table={b.table} />
            : (
              <ReportSection key={b.key} name={b.title} sum={b.sum} hints={b.notes.length} count={v.blocks.length} className="stack">
                {v.blocks.length < FOLD_FROM && <p className="muted m-0">{b.sum}</p>}
                {b.table.rows.length > 0 && <ReportTable table={b.table} />}
                {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
              </ReportSection>
            )))}</ReportSections>
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
