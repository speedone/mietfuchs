// „Kautionen“ (#1145): der Bericht zum Reiter im Mietkonto, für ein Haus oder mehrere, mit Druck und Datei. Lädt Wohnungen,
// Mietverhältnisse und Kautionsbuchungen je Objekt wie der Reiter; Zeilen und Summen kommen aus depositOverview.ts.
import { useMemo } from 'react'
import { api, fmtDate } from '../api'
import { depositOverview } from '../depositOverview'
import { DEPOSIT_DIMS, DEPOSITS_NOTE, DEPOSITS_TITLE, depositsCsv, depositsPrint, depositsView, type DepositsPart } from '../depositsReportView'
import { saveBlob } from '../download'
import { useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, EMPTY_REPORT_FILTER, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { DepositEntry, Tenancy, Unit } from '../types'
import { tenancyFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { FOLD_FROM, ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

const PLACE = 'Mietkonto · Kautionen'

export default function DepositsReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('deposits')
  const { applied, filter, scope, grouping, several, chosen } = sel
  const switchTo = useSwitchTo()
  const today = localToday()
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', async (id, signal) => {
    const [units, tenancies, entries] = await Promise.all([
      api<Unit[]>(withProperty('/api/units', id), { signal }), api<Tenancy[]>(withProperty('/api/tenancies', id), { signal }), api<DepositEntry[]>(withProperty('/api/deposit-entries', id), { signal }),
    ])
    return { units, tenancies, entries }
  })
  const toast = useToast()
  const parts = useMemo((): DepositsPart[] => loaded.map(({ id, name, data }) => {
    const property = chosen.find((c) => c.id === id)
    return {
      id, name, overview: depositOverview(data.tenancies, data.units, data.entries, today, property), tenancies: data.tenancies, units: tenancyFactsOf(data.units, data.tenancies, today),
      archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null,
    }
  }), [loaded, chosen, today])
  const view = useMemo(() => depositsView(parts, applied, grouping, several), [parts, applied, grouping, several])
  const all = useMemo(() => depositsView(parts, EMPTY_REPORT_FILTER, 'none', several).rows, [parts, several])
  const facts = all.flatMap((r) => parts.find((p) => p.id === r.partId)?.units.get(r.tenancyId) ?? [])
  const groups = filterGroups(scope, { depositHeld: all.map(DEPOSIT_DIMS.depositHeld), depositStatus: all.map(DEPOSIT_DIMS.depositStatus), depositForm: all.map(DEPOSIT_DIMS.depositForm), deposit: all.map(DEPOSIT_DIMS.deposit), usage: facts.map((f) => f.kind) }, filter)
  const csv = () => {
    saveBlob(new Blob([depositsCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('kautionen', today, sel, failed))
    toast(exportedText(DEPOSITS_TITLE, sel, failed))
  }
  const print = () => depositsPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(today)}` }]))
  const edit = async (id: string) => { if (await switchTo(id, undefined)) onNavigate('mietkonto:kautionen') }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={DEPOSITS_TITLE} subtitle="Je Mieter die vereinbarte Kaution, was einging und was heute bei Ihnen liegt." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((f) => f.areaM2), filter)} rows={all.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{DEPOSITS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Kautionen${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.loaded && !shown.several && <EditButton place={PLACE} name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.narrowed ? 'Zu dieser Auswahl gibt es keine Kaution.' : 'Es ist keine Kaution erfasst. Die Kaution tragen Sie am Mietverhältnis ein.'}</p>}
          {!v.empty && <p className="m-0"><strong>{v.total}</strong>{shown.failed.length > 0 && ` Gerechnet ${missingText(shown.failed)}.`}</p>}
          {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
          {!v.empty && v.perProperty && <><h3 className="m-0">{v.perProperty.label}</h3><ReportTable table={v.perProperty} action={(id) => <EditButton place={PLACE} name={parts.find((p) => p.id === id)?.name ?? ''} onClick={() => void edit(id)} />} /></>}
          {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (b.title === null
            ? <ReportTable key={b.key} table={b.table} />
            : (
              <ReportSection key={b.key} name={b.title} sum={b.sum} count={v.blocks.length} className="stack">
                {v.blocks.length < FOLD_FROM && <p className="muted m-0">{b.sum}</p>}
                <ReportTable table={b.table} />
              </ReportSection>
            )))}</ReportSections>
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
