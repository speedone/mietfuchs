// „Mietrückstände“ (#1145): was heute an Miete offen ist, je Mieter, für ein Haus oder mehrere, mit Druck und Datei. Lädt je Objekt das
// Mietkonto des laufenden Jahres wie die Karte im Cockpit und was der Bericht daneben nennt; ausgewählt und addiert wird in
// rentArrearsReportView.ts.
import { useMemo } from 'react'
import { api, fmtDate } from '../api'
import { saveBlob } from '../download'
import { useSwitchPropertyYear } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { ARREARS_NOTE, ARREARS_TITLE, rentArrearsCsv, rentArrearsPrint, rentArrearsView, type ArrearsPart } from '../rentArrearsReportView'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { InstallmentPlanView, PaymentListItem, RentLedger, SettlementClaims, Tenancy, TenantClaims, Unit } from '../types'
import { tenancyFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Zahlungen'

export default function RentArrearsReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('rentArrears')
  const { applied, filter, scope, thisYear, grouping, several, chosen } = sel
  const switchPropertyYear = useSwitchPropertyYear()
  const today = localToday()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, String(thisYear), async (id, signal): Promise<Omit<ArrearsPart, 'id' | 'name' | 'archivedOn' | 'ownedFrom' | 'rentElsewhere'>> => {
    const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, id), { signal })
    const [ledger, claims, settlements, plans, payments, units, tenancies] = await Promise.all([
      get<RentLedger>(`/api/rentledger/${thisYear}`), get<TenantClaims>('/api/tenant-claims'), get<SettlementClaims>('/api/settlement-claims'), get<InstallmentPlanView[]>('/api/installment-plans'),
      get<PaymentListItem[]>('/api/payments'), get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'),
    ])
    return { ledger, claims, settlements: settlements.claims, plans, tenancies, units: tenancyFactsOf(units, tenancies, today), rentRecorded: payments.some((p) => p.kind === 'rent' && p.amountCents > 0) }
  })
  const toast = useToast()
  const parts = useMemo((): ArrearsPart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, rentElsewhere: property?.rentElsewhereFrom !== undefined }
  }), [loaded, chosen])
  const view = useMemo(() => rentArrearsView(parts, applied, grouping, several, today), [parts, applied, grouping, several, today])
  const all = useMemo(() => rentArrearsView(parts, EMPTY_REPORT_FILTER, 'none', several, today), [parts, several, today])
  const people = new Map([...all.rows, ...all.claims].map((r) => [`${r.propertyId}:${r.tenancyId}`, r]))
  const facts = [...people.values()].flatMap((r) => parts.find((p) => p.id === r.propertyId)?.units.get(r.tenancyId) ?? [])
  const groups = filterGroups(scope, { usage: facts.map((f) => f.kind) }, filter)
  const csv = () => {
    saveBlob(new Blob([rentArrearsCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('mietrueckstaende', today, sel, failed))
    toast(exportedText(ARREARS_TITLE, sel, failed))
  }
  const print = () => rentArrearsPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(today)}` }]))
  // Der Rückstand zählt bis heute; das Mietkonto steht deshalb danach im laufenden Jahr
  const edit = async (id: string) => { if (await switchPropertyYear(id, thisYear)) onNavigate('mietkonto:zahlungen') }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: !all.empty && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={ARREARS_TITLE} subtitle="Je Mieter die Miete, die heute fällig und noch offen ist." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={people.size} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{ARREARS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Mietkonten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && (v.empty && shown.narrowed
            ? <p className="empty m-0">Zu dieser Auswahl gibt es keinen Rückstand und keine offene Forderung.</p>
            : <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && ` Gerechnet ${missingText(shown.failed)}.`}{v.beside !== null && ` ${v.beside}`}</p>)}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {shown.loaded && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => {
            const tables = (
              <>
                {b.table && <ReportTable table={b.table} />}
                {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                {b.claims && <><p className="m-0"><strong>Sonstige offene Forderungen</strong>, nicht im Rückstand enthalten</p><ReportTable table={b.claims} /></>}
              </>
            )
            return b.title === null ? <div key={b.key} className="stack">{tables}</div> : (
              <ReportSection key={b.key} name={b.title} sum={b.sum} hints={b.notes.length} count={v.blocks.length} className="stack">
                {v.blocks.length < FOLD_FROM && <p className="muted m-0">{b.sum}</p>}
                {tables}
              </ReportSection>
            )
          })}</ReportSections>
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
