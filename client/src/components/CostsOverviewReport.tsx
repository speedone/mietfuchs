// „Kosten im Überblick und zum Vorjahr“ (#1145): der Bericht zum Reiter „Überblick & Vorjahr“ der Kosten, über mehrere Objekte,
// gefiltert, mit Druck und Datei. Lädt dieselben Routen wie der Reiter; gerechnet wird in costsOverviewView.ts.
import { useMemo } from 'react'
import { periodLabel, periodOfKey, periodStartingIn, rulesOf, periodsBetween } from '../../../shared/period.ts'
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

type Loaded = Pick<CostsPart, 'items' | 'plants'> & { settled: { period: BillingPeriod; settlement: Settlement }[] }

export default function CostsOverviewReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('costsOverview')
  const { applied, filter, scope, year, grouping, several, chosen } = sel
  const { key } = usePeriod()
  const switchTo = useSwitchTo()
  // Der Zeitraum der Seitenleiste, solange weder Objekt noch Jahr gewählt sind; sonst je Objekt alle, die im Jahr beginnen
  // (nach einer Umstellung zwei), wie „Ergebnis je Mieter“
  const own = filter.properties.kind === 'current' && filter.time.kind === 'default'
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, own ? `zeitraum ${key}` : `jahr ${year}`, async (id, signal): Promise<Loaded> => {
    const rules = rulesOf(chosen.find((p) => p.id === id))
    const chosenPeriod = own ? periodOfKey(rules, key) : null
    const starting = periodsBetween(rules, `${year}-01-01`, `${year}-12-31`).filter((p) => p.from.startsWith(`${year}-`))
    const periods = chosenPeriod ? [chosenPeriod] : starting.length > 0 ? starting : [periodStartingIn(rules, year)]
    const [items, settlements, plants] = await Promise.all([
      api<CostItem[]>(withProperty('/api/costItems', id), { signal }), Promise.all(periods.map((p) => api<Settlement>(withProperty(`/api/settlement/${p.key}`, id), { signal }))),
      // Wie im Reiter: Fehlen die Anlagen (älterer Server), bleibt jede Position bei ihrem Schlüssel
      api<HeatingPlant[]>(withProperty('/api/heating-plants', id), { signal }).catch((e: unknown): HeatingPlant[] => { if (signal.aborted) throw e; return [] }),
    ])
    return { items, plants, settled: periods.flatMap((period, i) => { const settlement = settlements[i]; return settlement ? [{ period, settlement }] : [] }) }
  })
  const toast = useToast()
  const parts = useMemo((): CostsPart[] => loaded.flatMap((p) => {
    const property = chosen.find((c) => c.id === p.id)
    return p.data.settled.map(({ period, settlement }) => ({
      id: p.id, name: p.name, items: p.data.items, plants: p.data.plants, period, settlement, rules: rulesOf(property), archivedOn: property?.archivedOn ?? null, ownedFrom: property?.ownershipTransferOn ?? null,
      otherPeriods: own ? otherPeriods(property, year, period.key) : [],
    }))
  }), [loaded, chosen, year, own])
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
  const edit = async (key: string) => {
    const part = view.lines.find((l) => l.key === key)?.part
    if (part && await switchTo(part.id, part.period.key)) onNavigate('kosten:vergleich')
  }
  const shown = useWhenFresh({ view, failed, several, none: chosen.length === 0, loaded: parts.length > 0, any: !full.empty, narrowed: effectiveText(filter, scope) !== '', id: view.lines[0]?.key ?? '' }, fresh)
  const v = shown.view
  return (
    <ReportFrame title={COSTS_OVERVIEW_TITLE} subtitle="Je Kostenart der Abrechnungszeitraum neben dem davor, mit dem Anteil von Mietern und Vermieter." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={[]} rows={categories.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Kosten${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.failed.length > 0 && !v.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
          {shown.loaded && !v.multi && <EditButton place="Kosten · Überblick & Vorjahr" name={null} onClick={() => void edit(shown.id)} />}
          {shown.loaded && v.empty && <p className="empty m-0">{shown.any && shown.narrowed ? 'Zu dieser Auswahl gibt es keine Kosten.' : v.multi ? 'In diesem Abrechnungsjahr sind noch keine Kosten erfasst.' : v.lines[0]?.notes[0] ?? 'Noch keine Kosten erfasst.'}</p>}
          {!v.empty && (
            <>
              {v.hidden !== null && <p className="m-0">{v.hidden}</p>}
              {v.notable !== null && <p className="m-0">{v.notable}</p>}
              {v.total && (v.chart
                ? <Chart kind="grouped" title={v.totalTitle} categories={v.chart.categories} series={v.chart.series} categoryHeader="Kostenart" table={<ReportTable table={v.total} />} />
                : <><h3 className="m-0">{v.totalTitle}</h3><ReportTable table={v.total} /></>)}
              {(v.multi || !v.narrowed) && <><h3 className="m-0">{v.shares.label}</h3><ReportTable table={v.shares} action={v.multi ? (id) => <EditButton place="Kosten · Überblick & Vorjahr" name={v.lines.find((l) => l.key === id)?.title ?? ''} onClick={() => void edit(id)} /> : undefined} /></>}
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
