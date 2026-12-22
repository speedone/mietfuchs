// „Verbrauch je Wohnung“ (#1147): Verbrauch aus den Ablesungen je Zählerart, daneben der Zeitraum davor. Der Server rechnet
// (`/api/unit-consumption`, dieselbe Rechnung wie Zähler-Seite und Umlageschlüssel), Tabellen und Sätze stehen in consumptionView.ts.
import { useMemo } from 'react'
import { periodLabel, periodOfKey, periodStartingIn, rulesOf, periodsBetween } from '../../../shared/period.ts'
import { api } from '../api'
import { CONSUMPTION_NOTE, CONSUMPTION_TITLE, consumptionCsv, consumptionPrint, consumptionView, type ConsumptionPart } from '../consumptionView'
import { saveBlob } from '../download'
import { usePeriod, useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { Unit, UnitConsumptionReport } from '../types'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import ReportTable, { EditButton } from './ReportTable'

type Loaded = { units: Unit[]; reports: UnitConsumptionReport[] }

export default function ConsumptionReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('consumption')
  const { applied, filter, scope, year, grouping, several, chosen } = sel
  const { key } = usePeriod()
  const switchTo = useSwitchTo()
  // Wie „Kosten im Überblick und zum Vorjahr“: ohne Wahl der Zeitraum der Seitenleiste, sonst je Objekt alle, die im Jahr beginnen
  const own = filter.properties.kind === 'current' && filter.time.kind === 'default'
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, own ? `zeitraum ${key}` : `jahr ${year}`, async (id, signal): Promise<Loaded> => {
    const rules = rulesOf(chosen.find((p) => p.id === id))
    const chosenPeriod = own ? periodOfKey(rules, key) : null
    const starting = periodsBetween(rules, `${year}-01-01`, `${year}-12-31`).filter((p) => p.from.startsWith(`${year}-`))
    const periods = chosenPeriod ? [chosenPeriod] : starting.length > 0 ? starting : [periodStartingIn(rules, year)]
    const [units, reports] = await Promise.all([
      api<Unit[]>(withProperty('/api/units', id), { signal }), Promise.all(periods.map((p) => api<UnitConsumptionReport>(withProperty(`/api/unit-consumption/${p.key}`, id), { signal }))),
    ])
    return { units, reports }
  })
  const toast = useToast()
  const parts = useMemo((): ConsumptionPart[] => loaded.flatMap((p) => {
    const facts = unitFactsOf(p.data.units, localToday())
    const units = p.data.units.map((u) => ({ id: u.id, name: u.name, parentUnitId: u.parentUnitId ?? null, ...(facts.get(u.id) ?? { kind: 'wohnung' as const, areaM2: null }) }))
    return p.data.reports.map((report) => ({ id: p.id, name: p.name, report, units, archivedOn: chosen.find((c) => c.id === p.id)?.archivedOn ?? null }))
  }), [loaded, chosen])
  const view = useMemo(() => consumptionView(parts, applied, grouping, several, localToday()), [parts, applied, grouping, several])
  const full = useMemo(() => consumptionView(parts, { ...applied, filters: [], ranges: {} }, 'none', several, localToday()), [parts, applied, several])
  const facts = full.lines.flatMap((l) => l.part.units.find((u) => u.id === l.row.unitId) ?? [])
  const groups = filterGroups(scope, { meter: full.lines.map((l) => l.row.type), usage: facts.map((u) => u.kind) }, filter)
  const periods = [...new Set(parts.map((p) => periodLabel(p.report.period)))]
  const tag = periods.length === 1 && periods[0] ? periods[0] : String(year)
  const csv = () => {
    saveBlob(new Blob([consumptionCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('verbrauch-je-wohnung', tag, sel, failed))
    toast(exportedText(CONSUMPTION_TITLE, sel, failed))
  }
  const print = () => consumptionPrint(view, reportFacts(sel, failed, [{ label: periods.length === 1 ? 'Abrechnungszeitraum' : 'Abrechnungsjahr', value: periods.length === 1 ? tag : `${year} (Beginn des Zeitraums)` }]))
  const edit = async (part: ConsumptionPart | undefined) => {
    if (part && await switchTo(part.id, part.report.period.key)) onNavigate('zaehler')
  }
  const shown = useWhenFresh({ view, parts, failed, none: chosen.length === 0, any: !full.empty, narrowed: effectiveText(filter, scope) !== '' }, fresh)
  const v = shown.view
  const single = shown.parts.length === 1 ? shown.parts[0] : undefined
  return (
    <ReportFrame title={CONSUMPTION_TITLE} subtitle="Was je Wohnung und Zählerart gemessen ist, neben dem Zeitraum davor." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((u) => u.areaM2), filter)} rows={full.lines.length} print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Verbrauch${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {single && <EditButton place="Zähler" name={null} onClick={() => void edit(single)} />}
          {shown.parts.length > 0 && v.empty && <p className="empty m-0">{shown.any && shown.narrowed ? 'Zu dieser Auswahl gibt es keinen Zähler.' : 'Noch kein Zähler angelegt. Zähler und Ablesungen erfassen Sie auf der Seite „Zähler“.'}</p>}
          {!v.empty && (
            <>
              <ReportSections count={v.grouped ? v.blocks.length : 0}>{v.blocks.map((b) => {
                const body = (
                  <>
                    {v.grouped && <EditButton place="Zähler" name={b.name} onClick={() => void edit(shown.parts.find((p) => `${p.id}|${p.report.period.key}` === b.id))} />}
                    {b.tables.map((t) => (
                      <div key={t.title} className="stack">
                        {v.grouped ? <h4 className="m-0 text-s">{t.title}</h4> : <h3 className="m-0">{t.title}</h3>}
                        <ReportTable table={t.table} />
                        {t.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                      </div>
                    ))}
                    {b.notes.map((n) => <p key={n} className="muted fine m-0">{n}</p>)}
                  </>
                )
                return v.grouped
                  ? <ReportSection key={b.id} name={b.name} sum="" hints={b.notes.length} count={v.blocks.length} className="stack">{body}</ReportSection>
                  : <div key={b.id} className="stack">{body}</div>
              })}</ReportSections>
              {v.notes.length > 0 && <ul className="m-0">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
              <p className="muted fine m-0">{CONSUMPTION_NOTE}</p>
            </>
          )}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
