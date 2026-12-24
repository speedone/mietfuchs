// „Leerstand und Mietausfall“ (#1108, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): der Bericht der Seite
// „Berichte“ für ein Kalenderjahr, seit #1144 über mehrere Objekte und gefiltert, mit Druck und Datei aus der Seite. Lädt
// `GET /api/vacancy/:year` je Objekt und rechnet nichts selbst: Leerstand je Einheit nach der Regel der Belegung, entgangene
// Kaltmiete als Schätzung, Rückstand laut Mietkonto. Weggelassen und addiert wird in vacancyReportView.ts.
import { useMemo } from 'react'
import { api, fmtEuro } from '../api'
import { saveBlob } from '../download'
import { useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { TenantName, TenantText } from '../tenancyFileContext'
import type { Tenancy, Unit } from '../types'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { arrearsTotalText, hiddenVacancyText, VACANCY_SUM_COLUMNS, vacancyPrint, vacancyReportCsv, vacancyView, type VacancyBlock, type VacancyPart, type VacancyView } from '../vacancyReportView'
import { windowText } from '../vacancyView'
import { VACANCY_NOTE, type VacancyReport as VacancyAnswer } from '../../../shared/vacancy.ts'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import Table from './Table'

export const VACANCY_TITLE = 'Leerstand und Mietausfall'

/** Leerstand je Einheit, Zimmer unter ihrer Wohnung; die Summe der Schätzung im Fuß. */
type Fill = (at: { propertyId: string; unitId: string }) => void

function UnitsTable({ block, name, year, onFill }: { block: VacancyBlock; name: string; year: number; onFill: Fill }) {
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">Leerstand je Einheit {year}: {name}</caption>
      <thead>
        <tr>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Leerstand</th>
          <th scope="col">Zeiträume</th>
          <th scope="col" className="num">Angesetzte Kaltmiete</th>
          <th scope="col" className="num">Entgangene Kaltmiete (Schätzung)</th>
        </tr>
      </thead>
      <tbody>
        {block.units.map((r) => (
          <tr key={r.key}>
            <td data-label="Einheit" className={r.room ? 'vacancy-room' : undefined}>
              {r.name}
              {r.note && <div className="muted cell-sub whitespace-normal">{r.note}</div>}
              {r.fill !== null && <button type="button" className="btn small ghost" aria-label={`Leerstandsmiete eintragen: ${r.name}`} onClick={() => { if (r.fill) onFill(r.fill) }}>Leerstandsmiete eintragen …</button>}
            </td>
            <td className="num" data-label="Leerstand">
              {r.vacant}
              {r.months && <div className="muted cell-sub">{r.months}</div>}
            </td>
            <td className="whitespace-normal" data-label="Zeiträume">{r.spans}</td>
            <td className="num wraps" data-label="Angesetzte Kaltmiete"><TenantText text={r.basis} tenants={r.basisTenants} /></td>
            <td className="num" data-label="Entgangene Kaltmiete (Schätzung)">{r.lost}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={4} data-label="Summe"><strong>Summe der Schätzung</strong></td>
          <td className="num" data-label="Entgangene Kaltmiete (Schätzung)">{block.lostText}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

/** Rückstand je Mietverhältnis, wie das Mietkonto des Jahres (Stand heute). */
function ArrearsTable({ block, name }: { block: VacancyBlock; name: string | null }) {
  if (block.arrears.length === 0) return null
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">Mietrückstand je Mietverhältnis{name !== null && `: ${name}`}</caption>
      <thead>
        <tr>
          <th scope="col">Mieter</th>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Rückstand</th>
        </tr>
      </thead>
      <tbody>
        {block.arrears.map((r) => (
          <tr key={r.key}>
            <td data-label="Mieter">
              <TenantName tenancyId={r.tenancyId} name={r.tenant} propertyId={r.propertyId} />
              {r.note && <div className="muted cell-sub">{r.note}</div>}
            </td>
            <td data-label="Einheit">{r.unit}</td>
            <td className="num" data-label="Rückstand">{r.amount}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2} data-label="Summe"><strong>Summe</strong></td>
          <td className="num" data-label="Rückstand">{fmtEuro(block.arrearsCents)}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

function SumTable({ view }: { view: VacancyView }) {
  const line = (cells: readonly string[], key: string, strong: boolean) => (
    <tr key={key}>{cells.map((c, i) => {
      const [first, ...rest] = c.split('\n')
      return <td key={i} className={i > 0 ? 'num wraps' : undefined} data-label={i === 0 ? 'Objekt' : VACANCY_SUM_COLUMNS[i - 1]}>{strong ? <strong>{first}</strong> : first}{rest.map((l) => <div key={l} className="muted cell-sub">{l}</div>)}</td>
    })}</tr>
  )
  return (
    <Table aria-label="Summe je Objekt" className="stacked">
      <thead><tr><th scope="col">Objekt</th>{VACANCY_SUM_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>{view.perProperty.map((p) => line(p.cells, p.id, false))}{line(view.foot, 'summe', true)}</tbody>
    </Table>
  )
}

function Block({ view, b, name, onFill }: { view: VacancyView; b: VacancyBlock; name: string; onFill: Fill }) {
  const Heading = b.title !== null ? 'h4' : 'h3'
  return (
    <section aria-label={name} className="stack">
      {b.title !== null && <h3 className="m-0">{b.title}</h3>}
      {b.counted !== null && <p className="muted m-0">{b.counted}</p>}
      {b.units.length > 0 && <UnitsTable block={b} name={name} year={view.year ?? 0} onFill={onFill} />}
      {b.arrearsText !== null && <><Heading>Mietrückstand laut Mietkonto</Heading><p className="m-0">{b.arrearsText}</p></>}
      <ArrearsTable block={b} name={view.several ? name : null} />
    </section>
  )
}

export default function VacancyReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('vacancy')
  const { filter, scope, year, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, String(year), async (id, signal): Promise<Omit<VacancyPart, 'id' | 'name'>> => {
    const [report, units, tenancies] = await Promise.all([
      api<VacancyAnswer>(withProperty(`/api/vacancy/${year}`, id), { signal }), api<Unit[]>(withProperty('/api/units', id), { signal }), api<Tenancy[]>(withProperty('/api/tenancies', id), { signal }),
    ])
    return { report, units: unitFactsOf(units, localToday()), unitOf: new Map(tenancies.map((t) => [t.id, t.unitId])) }
  })
  const toast = useToast()
  const switchTo = useSwitchTo()
  const fill: Fill = ({ propertyId, unitId }) => void switchTo(propertyId, undefined).then((ok) => { if (ok) onNavigate('stammdaten', { kind: 'unit', id: unitId }) })
  const parts = useMemo((): VacancyPart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data })), [loaded])
  const view = useMemo(() => vacancyView(parts, filter, grouping, several), [parts, filter, grouping, several])
  const facts = useMemo(() => parts.flatMap((p) => p.report.units.flatMap((u) => p.units.get(u.unitId) ?? [])), [parts])
  const groups = filterGroups(scope, { usage: facts.map((u) => u.kind) }, filter)
  const csv = () => {
    saveBlob(new Blob([vacancyReportCsv(view)], { type: 'text/csv;charset=utf-8' }), reportFilename('leerstand-und-mietausfall', String(year), sel, failed))
    toast(exportedText(VACANCY_TITLE, sel, failed))
  }
  const windows = [...new Set(parts.map((p) => windowText(p.report)))]
  const print = () => vacancyPrint(view, reportFacts(sel, failed, [
    { label: 'Kalenderjahr', value: String(year) }, { label: 'Gezählt', value: windows.length === 1 ? windows[0] ?? '' : 'je Objekt, siehe unten' },
  ]))
  const shown = useWhenFresh({
    view, year, failed, several, none: chosen.length === 0, loaded: parts.length > 0, name: parts[0]?.name ?? '', narrowed: effectiveText(filter, scope) !== '',
    noUnits: parts.filter((p) => p.report.units.length === 0).map((p) => p.name),
  }, fresh)
  const hidden = hiddenVacancyText(shown.view)
  return (
    <ReportFrame title={VACANCY_TITLE} subtitle="Freie Tage je Einheit, entgangene Kaltmiete als Schätzung und Mietrückstand." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, facts.map((u) => u.areaM2), filter)} rows={facts.length}
        print={view.empty ? null : print} csv={view.empty ? null : csv} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{VACANCY_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Leerstand${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
          {hidden !== null && <p className="m-0">{hidden}</p>}
          {shown.view.gaps.length > 0 && <ul className="m-0">{shown.view.gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
          {shown.loaded && (shown.view.empty && shown.narrowed
            ? <p className="empty m-0">Zu dieser Auswahl gibt es keine Einheit.</p>
            : (
              <>
                {shown.several && <SumTable view={shown.view} />}
                {shown.several && shown.view.grouping === 'property' && <p className="m-0">{arrearsTotalText(shown.view)}</p>}
                {shown.view.blocks.map((b) => <Block key={b.key} view={shown.view} b={b} onFill={fill} name={b.title ?? (shown.several ? 'alle gewählten Objekte' : shown.name)} />)}
              </>
            ))}
          {shown.noUnits.length > 0 && <p className="muted m-0">{shown.several ? `Noch keine Einheiten angelegt: ${shown.noUnits.join(', ')}.` : 'In diesem Objekt gibt es keine Wohnung.'}</p>}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
