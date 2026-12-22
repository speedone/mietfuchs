// „Zahlungen je Monat“ (#1145): je Mieter das Kalenderjahr aus dem Mietkonto, darunter seine zwölf Monate, für ein Haus oder mehrere,
// mit Druck und Datei. Lädt `GET /api/rentledger/:year` je Objekt wie die Seite; was ein Monat sagt, steht in paymentsReportView.ts.
import { useMemo, useState } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { PAYMENTS_NOTE, PAYMENTS_TITLE, paymentsCsv, paymentsPrint, paymentsView, type PaymentsPart, type TenantMonths } from '../paymentsReportView'
import { useSwitchPropertyYear } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { InstallmentPlanView, PaymentListItem, RentLedger, SettlementClaims, Tenancy, Unit } from '../types'
import { tenancyFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import { MOBILE_QUERY, useMediaQuery } from './MobileNav'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import { TOOLS_FROM } from '../tableView'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Zahlungen'

// „Monate zeigen“ gilt je Sitzung weiter wie die Filter, auch nach „← Alle Berichte“ und „Bearbeiten“
const MONTHS_KEY = 'mietfuchs.berichte.monate'
const storedMonths = (): boolean | null => {
  try { const v = sessionStorage.getItem(MONTHS_KEY); return v === null ? null : v === '1' } catch { return null }
}

// Die Monate eines Mieters, erst beim Öffnen gezeichnet: zwanzig Mieter wären sonst 240 Zeilen. Offen, solange es wenige sind
function Months({ tenant, few }: { tenant: TenantMonths; few: boolean }) {
  const [open, setOpen] = useState(few)
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Monate von {tenant.name}</summary>
      {open && <div className="stack mt-2"><ReportTable table={tenant.months} />{tenant.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}</div>}
    </details>
  )
}

export default function PaymentsReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('payments')
  const { applied, filter, scope, year, grouping, several, chosen } = sel
  const switchPropertyYear = useSwitchPropertyYear()
  const today = localToday()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, String(year), async (id, signal): Promise<Pick<PaymentsPart, 'ledger' | 'settlements' | 'plans' | 'tenancies' | 'units' | 'rentRecorded'>> => {
    const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, id), { signal })
    const [ledger, settlements, plans, units, tenancies, payments] = await Promise.all([
      get<RentLedger>(`/api/rentledger/${year}`), get<SettlementClaims>('/api/settlement-claims'), get<InstallmentPlanView[]>('/api/installment-plans'), get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'),
      get<PaymentListItem[]>('/api/payments'),
    ])
    return { ledger, settlements: settlements.claims, plans, tenancies, units: tenancyFactsOf(units, tenancies, today), rentRecorded: payments.some((p) => p.kind === 'rent' && p.amountCents > 0) }
  })
  const toast = useToast()
  // Am Handy ist jeder Monat eine eigene Karte: dort zugeklappt
  const mobile = useMediaQuery(MOBILE_QUERY)
  const parts = useMemo((): PaymentsPart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, rentElsewhere: property?.rentElsewhereFrom !== undefined }
  }), [loaded, chosen])
  // Ab fünf Objekten zuerst die Kurzfassung: 26 Objekte wären mit den Monaten 68 Seiten. Wer selbst wählt, behält seine Wahl
  const [wanted, setWanted] = useState<boolean | null>(storedMonths)
  const choose = (on: boolean) => {
    try { sessionStorage.setItem(MONTHS_KEY, on ? '1' : '0') } catch { /* ohne Speicher gilt es bis zum Verlassen des Berichts */ }
    setWanted(on)
  }
  const withMonths = wanted ?? chosen.length < FOLD_FROM
  const view = useMemo(() => paymentsView(parts, applied, grouping, several, today, withMonths), [parts, applied, grouping, several, today, withMonths])
  const all = useMemo(() => paymentsView(parts, EMPTY_REPORT_FILTER, 'none', several, today).rows, [parts, several, today])
  const facts = all.flatMap((r) => parts.find((p) => p.id === r.propertyId)?.units.get(r.tenancyId) ?? [])
  const groups = filterGroups(scope, { rent: all.map((r) => r.standing), usage: facts.map((f) => f.kind) }, filter)
  const csv = () => {
    saveBlob(new Blob([paymentsCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename(withMonths ? 'zahlungen-je-monat' : 'zahlungen-je-mieter', String(year), sel, failed))
    toast(`${exportedText(PAYMENTS_TITLE, sel, failed)}${withMonths ? '' : ' Nur Summen je Mieter, ohne einzelne Monate.'}`)
  }
  const print = () => paymentsPrint(view, view.year, reportFacts(sel, failed, [{ label: 'Kalenderjahr', value: String(view.year) }]))
  const edit = async (id: string) => { if (await switchPropertyYear(id, year)) onNavigate('mietkonto:zahlungen') }
  const shown = useWhenFresh({ view, year, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={PAYMENTS_TITLE} subtitle="Vereinbarte, gezahlte und offene Miete je Mieter und Monat." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={all.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      {(several || all.length >= TOOLS_FROM || wanted !== null) && (
        <label className="checkline">
          <input type="checkbox" checked={withMonths} onChange={(e) => choose(e.target.checked)} />
          <span>Monate zeigen (sonst nur die Summen je Mieter, auch beim Drucken und in der CSV-Datei)</span>
        </label>
      )}
      <p className="muted fine">{PAYMENTS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Mietkonten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.narrowed ? 'Zu dieser Auswahl gibt es keinen Mieter.' : `Im Kalenderjahr ${shown.year} gibt es kein Mietverhältnis.`}</p>}
          {!v.empty && <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && `, ${missingText(shown.failed)}`}</p>}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {!v.empty && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => {
            const content = (
              <>
                <ReportTable table={b.table} />
                {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                {b.tenants.map((t) => <Months key={`${shown.year}:${t.key}`} tenant={t} few={!mobile && !shown.several && b.tenants.length < FOLD_FROM} />)}
              </>
            )
            return b.title === null ? <div key={b.key} className="stack">{content}</div> : (
              <ReportSection key={b.key} name={b.title} sum={b.sum} hints={b.notes.length} count={v.blocks.length} className="stack">
                {v.blocks.length < FOLD_FROM && <p className="muted m-0">{b.sum}</p>}
                {content}
              </ReportSection>
            )
          })}</ReportSections>
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
