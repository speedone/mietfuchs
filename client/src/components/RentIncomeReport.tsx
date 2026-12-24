// „Mieteinnahmen“ (#1146, vorher „Zahlungen je Monat“): vereinbarte, gezahlte und offene Miete je Monat oder Jahr, nach Objekt, Wohnung
// oder Mieter, für ein Haus oder mehrere, mit Druck und Datei. Lädt `GET /api/rentledger/:year` je Objekt und gewähltem Jahr wie das
// Mietkonto; ohne Wahl nur das Jahr der Seitenleiste. Was ein Monat sagt und was sich addieren lässt, steht in rentIncomeView.ts.
import { useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { INCOME_NOTE, INCOME_TAX_NOTE, INCOME_TITLE, rentIncomeCsv, rentIncomePrint, rentIncomeView, type IncomeDetail, type IncomePart } from '../rentIncomeView'
import { useSwitchPropertyYear } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { MONTHS_CHOICE, useStoredChoice } from '../storedChoice'
import type { InstallmentPlanView, PaymentListItem, RentLedger, SettlementClaims, Tenancy, Unit } from '../types'
import { tenancyFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import { MOBILE_QUERY, useMediaQuery } from './MobileNav'
import { rentMissingIn, rentRecorded } from '../../../shared/rentRecorded.ts'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import { TOOLS_FROM } from '../tableView'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Zahlungen'

// Jahre und Monate eines Mieters oder einer Wohnung, erst beim Öffnen gezeichnet: zwanzig wären sonst 240 Zeilen
function Details({ detail, few, months }: { detail: IncomeDetail; few: boolean; months: boolean }) {
  const [open, setOpen] = useState(few)
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{months ? 'Monate' : 'Jahre'} von {detail.name}</summary>
      {open && <div className="stack mt-2">{detail.tables.map((t) => <ReportTable key={t.label} table={t} />)}{detail.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}</div>}
    </details>
  )
}

export default function RentIncomeReport({ onClose, onNavigate, onOpenReport }: ReportViewProps) {
  const sel = useReportSelection('rentIncome')
  const { applied, filter, scope, thisYear, defaultYear, grouping, several, chosen } = sel
  const from = sel.range?.from ?? defaultYear
  const to = sel.range?.to ?? defaultYear
  const multi = from < to
  const switchPropertyYear = useSwitchPropertyYear()
  const today = localToday()
  // Ein weiteres Jahr lädt nur sich selbst
  const ledgers = useRef(new Map<string, RentLedger>())
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, `${from}-${to}`, async (id, signal): Promise<Pick<IncomePart, 'ledgers' | 'settlements' | 'plans' | 'tenancies' | 'units' | 'rentRecorded' | 'rentMissingYears'> & { firstPaid: number | null }> => {
    const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, id), { signal })
    const ledgerOf = async (year: number): Promise<RentLedger> => {
      const key = `${id}:${year}`
      const known = ledgers.current.get(key) ?? await get<RentLedger>(`/api/rentledger/${year}`)
      ledgers.current.set(key, known)
      return known
    }
    const [own, settlements, plans, units, tenancies, payments] = await Promise.all([
      Promise.all(Array.from({ length: to - from + 1 }, (_, i) => ledgerOf(from + i))),
      get<SettlementClaims>('/api/settlement-claims'), get<InstallmentPlanView[]>('/api/installment-plans'), get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'), get<PaymentListItem[]>('/api/payments'),
    ])
    const days = payments.filter((p) => p.kind === 'rent').map((p) => p.date).sort()
    return { ledgers: own, settlements: settlements.claims, plans, tenancies, units: tenancyFactsOf(units, tenancies, today), rentRecorded: rentRecorded(payments), rentMissingYears: own.filter((l) => rentMissingIn(l, payments)).map((l) => l.year), firstPaid: days[0] === undefined ? null : Number(days[0].slice(0, 4)) }
  })
  const toast = useToast()
  // Am Handy ist jeder Monat eine eigene Karte: dort zugeklappt
  const mobile = useMediaQuery(MOBILE_QUERY)
  const parts = useMemo((): IncomePart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, rentElsewhere: property?.rentElsewhereFrom !== undefined }
  }), [loaded, chosen])
  // Zur Wahl die Jahre ab der ersten erfassten Miete
  const dataYears = useMemo(() => { const first = Math.min(thisYear, ...loaded.flatMap((p) => p.data.firstPaid ?? [])); return Array.from({ length: thisYear - first + 1 }, (_, i) => first + i) }, [loaded, thisYear])
  // Ab fünf Objekten oder über mehrere Jahre zuerst die Kurzfassung: 26 Objekte wären mit den Monaten eines Jahres 68 Seiten. Wer
  // selbst wählt, behält seine Wahl
  const [wanted, choose] = useStoredChoice(MONTHS_CHOICE)
  const withMonths = wanted ?? (chosen.length < FOLD_FROM && !multi)
  const view = useMemo(() => rentIncomeView(parts, applied, grouping, several, today, withMonths), [parts, applied, grouping, several, today, withMonths])
  const all = useMemo(() => rentIncomeView(parts, EMPTY_REPORT_FILTER, 'none', several, today, false).rows, [parts, several, today])
  const facts = all.flatMap((r) => parts.find((p) => p.id === r.propertyId)?.units.get(r.cells[0]?.tenancyId ?? '') ?? [])
  const groups = filterGroups(scope, { rent: all.flatMap((r) => r.cells.at(-1)?.standing ?? []), usage: facts.map((f) => f.kind) }, filter)
  const span = spanText({ from, to })
  const csv = () => {
    saveBlob(new Blob([rentIncomeCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename(withMonths ? 'mieteinnahmen-je-monat' : 'mieteinnahmen-je-jahr', span.replace(' bis ', '-'), sel, failed))
    toast(`${exportedText(INCOME_TITLE, sel, failed)}${withMonths ? '' : ' Nur Summen je Mieter und Jahr, ohne einzelne Monate.'}`)
  }
  const print = () => rentIncomePrint(view, reportFacts(sel, failed, [{ label: multi ? 'Kalenderjahre' : 'Kalenderjahr', value: span }]))
  const edit = async (id: string) => { if (await switchPropertyYear(id, to)) onNavigate('mietkonto:zahlungen') }
  const shown = useWhenFresh({ view, span, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={INCOME_TITLE} subtitle="Vereinbarte, gezahlte und offene Miete laut Mietkonto, je Monat oder Jahr." onClose={onClose}>
      <ReportBar sel={sel} choices={{ [MONTHS_CHOICE.id]: withMonths }} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={all.length} dataYears={dataYears} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      {(several || multi || all.length >= TOOLS_FROM || wanted !== null) && (
        <label className="checkline">
          <input type="checkbox" checked={withMonths} onChange={(e) => choose(e.target.checked)} />
          <span>Monate zeigen (sonst nur Summen je Jahr, auch beim Drucken und in der CSV-Datei)</span>
        </label>
      )}
      <p className="muted fine">{INCOME_NOTE}</p>
      <p className="muted fine">{INCOME_TAX_NOTE} <button type="button" className="btn small ghost no-print" onClick={() => onOpenReport('surplus')}>Zum Überschuss</button></p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Mietkonten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.narrowed ? 'Zu dieser Auswahl gibt es keinen Mieter.' : `${shown.span.includes(' ') ? 'In den Kalenderjahren' : 'Im Kalenderjahr'} ${shown.span} gibt es kein Mietverhältnis.`}</p>}
          {!v.empty && <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && `, ${missingText(shown.failed)}`}</p>}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {!v.empty && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.periods.map((t) => <div key={t.label} className="stack"><h3 className="m-0">{t.label}</h3><ReportTable table={t} /></div>)}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => {
            const content = (
              <>
                <ReportTable table={b.table} />
                {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                {b.details.map((d) => <Details key={`${shown.span}:${d.key}`} detail={d} months={v.withMonths} few={!mobile && !shown.several && b.details.length < FOLD_FROM} />)}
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
