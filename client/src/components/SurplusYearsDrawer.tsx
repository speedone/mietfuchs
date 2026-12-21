// „Überschuss je Objekt über die Jahre“ (#1100, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): das
// Seitenfenster der Seite „Auswertungen“. Lädt `GET /api/tax/overview/years` einmal (installationsweit, dieselbe Rechnung
// wie die Steuer) und rechnet nichts selbst; Umfang „dieses Objekt“ oder „alle Objekte“ (ab zwei nicht archivierten) wählt
// nur aus. Diagramm über `Chart` mit eigener Tabelle (Veränderung zum Vorjahr, Jahre mit Fehler), Druck als Blatt am Ende
// von body (tenant-overview.css, `print-surplus`), die CSV-Datei vom Server. „Steuer {Jahr} ansehen“ je Jahr stellt das
// Kalenderjahr ein (beim Kalenderobjekt den Zeitraum) und springt auf die Seite Steuer, bei allen Objekten zu deren Karte
// „Alle Objekte {Jahr}“; das Objekt bleibt, denn „dieses Objekt“ ist immer das gewählte.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, errorText, fmtEuro } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { useSwitchCalendarYear } from '../period'
import { isArchived } from '../../../shared/archive.ts'
import { SURPLUS_NOTE, surplusCsvFilename, type SurplusScope, type SurplusYears } from '../../../shared/surplusYears.ts'
import { localToday } from '../periodForm'
import { startPrint } from '../printJob'
import { useLoad } from '../useLoad'
import {
  scopeName, surplusChartOf, surplusCsvPath, surplusHead, surplusViewRows, SURPLUS_EMPTY, SURPLUS_PATH, yearsText, type SurplusViewRow,
} from '../surplusView'
import type { ReportViewProps } from '../reportViews'
import Chart from './Chart'
import Drawer from './Drawer'
import Field from './Field'
import LoadGate from './LoadGate'
import Table from './Table'
import { useToast } from './feedback'

export const SURPLUS_TITLE = 'Überschuss je Objekt über die Jahre'

/** Die Tabelle je Jahr; ein Jahr mit Fehler nennt den Grund statt der Beträge. */
/** `onOpenYear`: der Knopf „Steuer {Jahr} ansehen“ je Jahr (nicht im Blatt). */
export function SurplusTable({ rows, caption, onOpenYear }: { rows: readonly SurplusViewRow[]; caption: string; onOpenYear?: (year: number) => void }) {
  const open = (year: number) => onOpenYear && (
    <div className="no-print">
      <button type="button" className="btn small ghost" onClick={() => onOpenYear(year)}>Steuer {year} ansehen</button>
    </div>
  )
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Jahr</th>
          <th scope="col" className="num">Einnahmen</th>
          <th scope="col" className="num">Werbungskosten</th>
          <th scope="col" className="num">Überschuss</th>
          <th scope="col" className="num">Veränderung zum Vorjahr</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (r.ok
          ? (
            <tr key={r.year}>
              <th scope="row" data-label="Jahr">
                {r.year}
                {r.note && <div className="muted cell-sub whitespace-normal">{r.note}</div>}
                {open(r.year)}
              </th>
              <td className="num" data-label="Einnahmen">{fmtEuro(r.sums.incomeCents)}</td>
              <td className="num" data-label="Werbungskosten">{fmtEuro(r.sums.deductibleCents)}</td>
              <td className="num" data-label="Überschuss">{fmtEuro(r.sums.surplusCents)}</td>
              <td className="num" data-label="Veränderung zum Vorjahr">
                {r.changeAmount}
                {r.changePercent && <div className="muted cell-sub">{r.changePercent}</div>}
              </td>
            </tr>
          )
          : (
            <tr key={r.year}>
              <th scope="row" data-label="Jahr">{r.year}{open(r.year)}</th>
              <td colSpan={4} className="whitespace-normal" data-label="Hinweis">{r.note}</td>
            </tr>
          )))}
      </tbody>
    </Table>
  )
}

/** Das Blatt: Kopf, Tabelle, Satz zur Herkunft. Am Bildschirm unsichtbar. */
export function SurplusSheet({ data, scope }: { data: SurplusYears; scope: SurplusScope }) {
  const rows = surplusViewRows(data, scope)
  return (
    <div className="surplus-print">
      <h2>{SURPLUS_TITLE}</h2>
      <dl className="overview-head">
        {surplusHead(data, scope, rows, localToday()).map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{h.value}</dd></div>)}
      </dl>
      <SurplusTable rows={rows} caption={`Überschuss nach Anlage V je Kalenderjahr: ${scopeName(data, scope)}`} />
      <p className="fine">{SURPLUS_NOTE}</p>
    </div>
  )
}

function SurplusPrinter({ data, scope, onDone }: { data: SurplusYears; scope: SurplusScope; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-surplus')
    document.body.classList.add('print-surplus')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `Überschuss je Jahr ${scopeName(data, scope)}`, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [data, scope])
  return createPortal(<SurplusSheet data={data} scope={scope} />, document.body)
}

// Nur Ansicht: Der Umfang ist eine Auswahl, keine Eingabe, die beim Schließen verloren ginge (wie die Mieterhöhungen im Überblick).
const VIEW_ONLY = 'ueberschuss'

export default function SurplusYearsDrawer({ onClose, onNavigate }: ReportViewProps) {
  const toast = useToast()
  const switchCalendarYear = useSwitchCalendarYear()
  const { properties, property } = useProperty()
  const several = properties.filter((p) => !isArchived(p)).length >= 2
  const [wantAll, setWantAll] = useState(false)
  const all = several && wantAll
  const [data, setData] = useState<SurplusYears | null>(null)
  const [printing, setPrinting] = useState<{ data: SurplusYears; scope: SurplusScope } | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const next = await api<SurplusYears>(SURPLUS_PATH, { signal })
    if (!signal.aborted) setData(next)
  }, [])
  const { state, retry } = useLoad(load)

  // Ohne gewähltes Objekt die Summe aller (Durchsicht C3), sonst stünde nach dem Laden nichts da
  const scope: SurplusScope = all || !property ? { kind: 'all' } : { kind: 'property', propertyId: property.id }
  const rows = data ? surplusViewRows(data, scope) : []
  const chart = surplusChartOf(rows)
  const ready = data !== null && rows.length > 0

  async function openYear(year: number) {
    if (!(await switchCalendarYear(year))) return
    onNavigate('steuer', scope.kind === 'all' ? { kind: 'section', section: 'taxOverview' } : undefined)
  }

  async function csv() {
    if (!data) return
    try {
      await saveDownload(surplusCsvPath(scope), surplusCsvFilename(data, scope))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <>
      <Drawer open title={SURPLUS_TITLE} subtitle={all ? 'Alle Objekte, je Kalenderjahr.' : 'Dieses Objekt, je Kalenderjahr.'}
        hint="Esc schließt" cancelLabel="Schließen" width={880} onClose={onClose} value={VIEW_ONLY}
        actions={<>
          <button type="button" className="btn" disabled={!ready} onClick={() => data && setPrinting({ data, scope })}>Drucken</button>
          <button type="button" className="btn secondary" disabled={!ready} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}>
        <p className="muted fine">{SURPLUS_NOTE}</p>
        {several && (
          <div className="field-grid">
            <Field label="Objekte">
              <select value={all ? 'all' : 'property'} onChange={(e) => setWantAll(e.target.value === 'all')}>
                <option value="property">{property?.name ?? 'Dieses Objekt'}</option>
                <option value="all">Alle Objekte</option>
              </select>
            </Field>
          </div>
        )}
        <LoadGate state={state} retry={retry} what="den Überschuss je Jahr">
          <div className="stack">
          {data && (rows.length === 0
            ? <p className="muted">{SURPLUS_EMPTY}</p>
            : (
              <Chart kind="grouped" title={`Überschuss je Kalenderjahr: ${scopeName(data, scope)}`} categories={chart.categories} series={chart.series}
                categoryHeader="Jahr"
                table={<SurplusTable rows={rows} caption={`Überschuss nach Anlage V je Kalenderjahr, ${yearsText(rows)}: ${scopeName(data, scope)}`} onOpenYear={(y) => void openYear(y)} />} />
            ))}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <SurplusPrinter data={printing.data} scope={printing.scope} onDone={() => setPrinting(null)} />}
    </>
  )
}
