// „Kosten im Überblick und zum Vorjahr“ (#1145): der Bericht zum Reiter „Überblick & Vorjahr“ der Kosten, über mehrere Objekte,
// gefiltert, mit Druck und Datei. Lädt dieselben Routen wie der Reiter; gerechnet wird in costsOverviewView.ts.
import { useMemo } from 'react'
import { periodLabel, periodOfKey, periodStartingIn, rulesOf } from '../../../shared/period.ts'
import { isMaintenanceCategory } from '../../../shared/works.ts'
import { api } from '../api'
import { COSTS_OVERVIEW_NOTE, COSTS_OVERVIEW_TITLE, costsOverviewCsv, costsOverviewPrint, costsOverviewView, type CostsPart } from '../costsOverviewView'
import { saveBlob } from '../download'
import { usePeriod, useSwitchTo } from '../period'
import { localToday, otherPeriods } from '../periodForm'
import { withProperty } from '../property'
import { effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { BillingPeriod, CostItem, HeatingPlant, Settlement } from '../types'
import { useReportParts, useWhenFresh } from '../useReportParts'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

type Loaded = Pick<CostsPart, 'items' | 'settlement' | 'plants'> & { period: BillingPeriod }

export default function CostsOverviewReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('costsOverview')
  const { applied, filter, scope, year, grouping, several, chosen } = sel
  const { key } = usePeriod()
  const switchTo = useSwitchTo()
  // Der Zeitraum der Seitenleiste, solange weder Objekt noch Jahr gewählt sind; sonst je Objekt der, der im Jahr beginnt
  const own = filter.properties.kind === 'current' && filter.time.kind === 'default'
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, own ? `zeitraum ${key}` : `jahr ${year}`, async (id, signal): Promise<Loaded> => {
    const rules = rulesOf(chosen.find((p) => p.id === id))
    const period = (own ? periodOfKey(rules, key) : null) ?? periodStartingIn(rules, year)
    const [items, settlement, plants] = await Promise.all([
      api<CostItem[]>(withProperty('/api/costItems', id), { signal }), api<Settlement>(withProperty(`/api/settlement/${period.key}`, id), { signal }),
      // Wie im Reiter: Fehlen die Anlagen (älterer Server), bleibt jede Position bei ihrem Schlüssel
      api<HeatingPlant[]>(withProperty('/api/heating-plants', id), { signal }).catch((e: unknown): HeatingPlant[] => { if (signal.aborted) throw e; return [] }),
    ])
    return { items, settlement, plants, period }
  })
  const toast = useToast()
  const parts = useMemo((): CostsPart[] => loaded.map((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return { id: p.id, name: p.name, ...p.data, rules: rulesOf(property), archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null, otherPeriods: otherPeriods(property, year, p.data.period.key) }
  }), [loaded, chosen, year])
  const view = useMemo(() => costsOverviewView(parts, applied, grouping, several, year, localToday()), [parts, applied, grouping, several, year])
  const full = useMemo(() => costsOverviewView(parts, { ...applied, filters: [] }, 'none', several, year, localToday()), [parts, applied, several, year])
  const categories = full.lines.flatMap((l) => l.comparison.lines.map((c) => c.category))
  const groups = filterGroups(scope, { cost: categories, alloc: categories.map((c) => (isMaintenanceCategory(c) ? 'no' : 'yes')) }, filter)
  const periods = [...new Set(parts.map((p) => periodLabel(p.period)))]
  const tag = periods.length === 1 && periods[0] ? periods[0] : String(year)
  const csv = () => {
    saveBlob(new Blob([costsOverviewCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('kosten-zum-vorjahr', tag, sel, failed))
    toast(exportedText(COSTS_OVERVIEW_TITLE, sel, failed))
  }
  const print = () => costsOverviewPrint(view, reportFacts(sel, failed, [{ label: periods.length === 1 ? 'Abrechnungszeitraum' : 'Abrechnungsjahr', value: periods.length === 1 ? tag : `${year} (Beginn des Zeitraums)` }]))
  const edit = async (id: string) => {
    const part = parts.find((p) => p.id === id)
    if (part && await switchTo(id, part.period.key)) onNavigate('kosten:vergleich')
  }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, any: !full.empty, narrowed: effectiveText(filter, scope) !== '', id: parts[0]?.id ?? '', name: parts[0]?.name ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={COSTS_OVERVIEW_TITLE} subtitle="Je Kostenart der Abrechnungszeitraum neben dem davor, mit dem Anteil von Mietern und Vermieter." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={[]} rows={categories.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Kosten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.failed.length > 0 && !v.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
          {shown.loaded && !shown.several && <EditButton place="Kosten · Überblick & Vorjahr" name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.any && shown.narrowed ? 'Zu dieser Auswahl gibt es keine Kosten.' : shown.several ? 'In diesem Abrechnungsjahr sind noch keine Kosten erfasst.' : v.lines[0]?.notes[0] ?? 'Noch keine Kosten erfasst.'}</p>}
          {!v.empty && (
            <>
              {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
              {v.notable !== null && <p className="m-0">{v.notable}</p>}
              {v.total && (v.chart
                ? <Chart kind="grouped" title={shown.several ? 'Kosten je Kostenart über alle Objekte' : 'Kosten je Kostenart'} categories={v.chart.categories} series={v.chart.series} categoryHeader="Kostenart" table={<ReportTable table={v.total} />} />
                : <><h3 className="m-0">{shown.several ? 'Kosten je Kostenart über alle Objekte' : 'Kosten je Kostenart'}</h3><ReportTable table={v.total} /></>)}
              {(shown.several || !v.narrowed) && <><h3 className="m-0">{v.shares.label}</h3><ReportTable table={v.shares} action={shown.several ? (id) => <EditButton place="Kosten · Überblick & Vorjahr" name={v.lines.find((l) => l.part.id === id)?.part.name ?? ''} onClick={() => void edit(id)} /> : undefined} /></>}
              {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
              <ReportSections count={v.blocks.length}>{v.blocks.map((b) => (
                <ReportSection key={b.id} name={b.name} sum={b.sum} hints={b.notes.length} count={v.blocks.length} className="stack">
                  {b.table && <ReportTable table={b.table} />}
                  {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                </ReportSection>
              ))}</ReportSections>
              <p className="muted fine m-0">{COSTS_OVERVIEW_NOTE}</p>
            </>
          )}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
