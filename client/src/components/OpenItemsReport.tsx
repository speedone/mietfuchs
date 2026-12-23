// „Offene Posten“ (#1146, vorher „Mietrückstände“): was Mieter heute schulden, gleich woraus, mit Fälligkeit und Alter, für ein Haus oder
// mehrere, mit Druck und Datei. Lädt je Objekt das Mietkonto des laufenden Jahres wie die Karte im Cockpit und je Mieter im Rückstand
// seinen Auszug, denn nur der nennt die offenen Monate früherer Jahre. Zerlegt und addiert wird in openItemsView.ts.
import { useMemo } from 'react'
import { api, fmtDate } from '../api'
import { saveBlob } from '../download'
import { useSwitchPropertyYear } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { CREDITS_NOTE, CREDITS_TITLE, OPEN_ITEMS_NOTE, OPEN_ITEMS_TITLE, openItemsCsv, openItemsPrint, openItemsView, type OpenItemsPart } from '../openItemsView'
import { TenantName } from '../tenancyFileContext'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { ITEMS_CHOICE, useStoredChoice } from '../storedChoice'
import { TOOLS_FROM } from '../tableView'
import type { InstallmentPlanView, PaymentListItem, RentLedger, RentStatementView, SettlementClaims, Tenancy, TenantClaims, Unit } from '../types'
import { tenancyFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Zahlungen'

export default function OpenItemsReport({ onClose, onNavigate, settings }: ReportViewProps) {
  const sel = useReportSelection('openItems')
  const { applied, filter, scope, thisYear, grouping, several, chosen } = sel
  const switchPropertyYear = useSwitchPropertyYear()
  const today = localToday()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, String(thisYear), async (id, signal): Promise<Omit<OpenItemsPart, 'id' | 'name' | 'deadlineDays' | 'archivedOn' | 'ownedFrom' | 'rentElsewhere'>> => {
    const get = <T,>(path: string): Promise<T> => api<T>(withProperty(path, id), { signal })
    const [ledger, claims, settlements, plans, payments, units, tenancies] = await Promise.all([
      get<RentLedger>(`/api/rentledger/${thisYear}`), get<TenantClaims>('/api/tenant-claims'), get<SettlementClaims>('/api/settlement-claims'), get<InstallmentPlanView[]>('/api/installment-plans'),
      get<PaymentListItem[]>('/api/payments'), get<Unit[]>('/api/units'), get<Tenancy[]>('/api/tenancies'),
    ])
    const late = [...ledger.rows.filter((r) => r.arrearsCents > 0), ...ledger.carriedOnly.filter((c) => c.openCents > 0)].map((r) => r.tenancyId)
    const openMonths = new Map(await Promise.all(late.map(async (t) => [t, (await get<RentStatementView>(`/api/rentledger/${thisYear}/statement/${t}`)).statement.open] as const)))
    return { ledger, openMonths, claims, settlements: settlements.claims, plans, tenancies, units: tenancyFactsOf(units, tenancies, today), rentRecorded: payments.some((p) => p.kind === 'rent' && p.amountCents > 0) }
  })
  const toast = useToast()
  const parts = useMemo((): OpenItemsPart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, deadlineDays: property?.paymentDeadlineDays ?? settings?.paymentDeadlineDays ?? null, archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, rentElsewhere: property?.rentElsewhereFrom !== undefined }
  }), [loaded, chosen, settings])
  // Ab fünf Objekten zuerst die Kurzfassung: 26 Objekte wären mit jedem Posten 37 Seiten. Wer selbst wählt, behält seine Wahl
  const [wanted, choose] = useStoredChoice(ITEMS_CHOICE)
  const withItems = wanted ?? chosen.length < FOLD_FROM
  const view = useMemo(() => openItemsView(parts, applied, grouping, several, today, withItems), [parts, applied, grouping, several, today, withItems])
  const all = useMemo(() => openItemsView(parts, EMPTY_REPORT_FILTER, 'none', several, today), [parts, several, today])
  const people = new Map([...all.items, ...all.credits].map((r) => [`${r.propertyId}:${r.tenancyId}`, r]))
  const facts = [...people.values()].flatMap((r) => parts.find((p) => p.id === r.propertyId)?.units.get(r.tenancyId) ?? [])
  const groups = filterGroups(scope, { item: all.items.map((i) => i.kind), age: all.items.map((i) => i.age), usage: facts.map((f) => f.kind) }, filter, { item: all.credits.map((c) => c.kind) })
  const csv = () => {
    saveBlob(new Blob([openItemsCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename(withItems ? 'offene-posten' : 'offene-posten-je-mieter', today, sel, failed))
    toast(`${exportedText(OPEN_ITEMS_TITLE, sel, failed)}${withItems ? '' : ' Nur Summen je Mieter, ohne einzelne Posten.'}`)
  }
  const print = () => openItemsPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(today)}` }]))
  // Der Rückstand zählt bis heute; das Mietkonto steht deshalb danach im laufenden Jahr
  const edit = async (id: string) => { if (await switchPropertyYear(id, thisYear)) onNavigate('mietkonto:zahlungen') }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: !all.empty && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  // Der Name in jeder Zeile öffnet die Akte (#1168)
  const persons = new Map([...v.people, ...v.items, ...v.credits].map((r) => [r.key, r]))
  const tenant = (key: string, text: string) => { const r = persons.get(key); return r ? <TenantName tenancyId={r.tenancyId} name={text} propertyId={r.propertyId} /> : text }
  return (
    <ReportFrame title={OPEN_ITEMS_TITLE} subtitle="Was Mieter heute schulden, mit Fälligkeit und Alter." onClose={onClose}>
      <ReportBar sel={sel} choices={{ [ITEMS_CHOICE.id]: withItems }} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={all.items.length + all.credits.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      {(several || all.items.length + all.credits.length >= TOOLS_FROM || wanted !== null) && (
        <label className="checkline">
          <input type="checkbox" checked={withItems} onChange={(e) => choose(e.target.checked)} />
          <span>Einzelne Posten zeigen (sonst nur Summen je Mieter, auch beim Drucken und in der CSV-Datei)</span>
        </label>
      )}
      <p className="muted fine">{OPEN_ITEMS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Mietkonten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && (v.empty && shown.narrowed
            ? <p className="empty m-0">Zu dieser Auswahl gibt es keinen offenen Posten.</p>
            : <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && ` Gerechnet ${missingText(shown.failed)}.`}{v.beside !== null && ` ${v.beside}`}</p>)}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {v.perKind && <><h3 className="m-0">{v.perKind.label}</h3><ReportTable table={v.perKind} /></>}
          {shown.loaded && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => {
            const tables = (
              <>
                {b.tenants && <ReportTable table={b.tenants} name={tenant} />}
                {b.items && <ReportTable table={b.items} name={tenant} />}
                {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                {b.credits && <><p className="m-0"><strong>{CREDITS_TITLE}</strong></p><p className="muted fine m-0">{CREDITS_NOTE}</p><ReportTable table={b.credits} name={tenant} /></>}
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
