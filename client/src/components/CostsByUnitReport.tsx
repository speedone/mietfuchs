// „Kosten je Wohnung“ (#801, PR 5, Entwurf 6.5, E11, E19, E29): je Wohnung und „Ganzes Haus“ die im Kalenderjahr
// abgeflossenen Kosten, getrennt nach Betriebskosten und Erhaltung, davon aus Arbeiten. Seit #1128 ein Bericht der Seite
// „Berichte“ (`costsByUnit`); vorher ein Reiter der Kosten (#1010), davor eine Karte im Kostenvergleich bzw. ein Reiter der
// Wartung. Die Zahlen rechnet allein der Server (`GET /api/costs-by-unit`, aus dem Bericht der Steuer); die Seite zeigt sie als
// Grafik mit Tabelle (Baustein Chart), nennt die Positionen je Einheit mit Rechnungssteller und Beleg und bietet die CSV-Datei an.
import { useCallback, useState } from 'react'
import { api, fmtDate, fmtEuro } from '../api'
import Chart from './Chart'
import LoadGate from './LoadGate'
import { CalendarYearSelect } from './PeriodSelect'
import Table from './Table'
import { useOptionalPeriod } from '../period'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import type { ReportViewProps } from '../reportViews'
import ReportFrame from './ReportFrame'
import type { CostsByUnit } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import { costsByUnitCsvPath, costsChartOf, workKindLabel } from '../workForm'

export const COSTS_BY_UNIT_INTRO = 'Was im Kalenderjahr bezahlt wurde, wie in der Steuerübersicht: einer Wohnung zugeordnet, wenn die Position nur sie betrifft (direkt zugeordnet, nur sie beteiligt oder „Betrifft“ in der Steuer), sonst beim ganzen Haus. Nichts wird nach Fläche verteilt.'

export const COSTS_BY_UNIT_SUBTITLE = 'Was je Wohnung im Kalenderjahr bezahlt wurde, mit den Kosten aus eingetragenen Arbeiten.'

export default function CostsByUnitReport({ onClose }: ReportViewProps) {
  const { property } = useProperty()
  const propertyId = property?.id ?? null
  const period = useOptionalPeriod()
  const year = period?.calendarYear ?? Number(localToday().slice(0, 4))
  const [report, setReport] = useState<CostsByUnit | null>(null)
  const fetchReport = useCallback(async (signal: AbortSignal) => {
    const r = await api<CostsByUnit>(withProperty(`/api/costs-by-unit?year=${year}`, propertyId), { signal })
    if (signal.aborted) return
    setReport(r)
  }, [propertyId, year])
  const { state, retry } = useLoad(fetchReport)

  const chart = report ? costsChartOf(report) : null
  const fromWorks = report?.rows.reduce((sum, r) => sum + r.fromWorksCents, 0) ?? 0
  const empty = report !== null && report.totalCents === 0 && report.rows.every((r) => r.items.length === 0)
  // Die Grafik zählt das Jahr der Zahlung wie die Steuer, nicht den Abrechnungszeitraum (deshalb bei abweichendem
  // Zeitraum die eigene Wahl des Kalenderjahrs).
  return (
    <ReportFrame title="Kosten je Wohnung" subtitle={COSTS_BY_UNIT_SUBTITLE} onClose={onClose}
      actions={report && report.year === year && !empty && <a className="btn secondary" href={withProperty(costsByUnitCsvPath(year), propertyId)} download>Als CSV exportieren</a>}>
      {period && <CalendarYearSelect />}
      <LoadGate state={state} retry={retry} what="die Kosten je Wohnung">
        {report && chart && (empty
          ? <p className="muted m-0">{`Im Jahr ${year} sind in diesem Objekt keine Kosten bezahlt worden. Gezählt wird das Jahr der Zahlung, wie in der Steuer.`}</p>
          : (
            <>
              <p className="muted m-0">{COSTS_BY_UNIT_INTRO}</p>
              <Chart kind="stacked" title={`Kosten je Wohnung ${year}`} categories={chart.categories} series={chart.series} categoryHeader="Einheit" />
              <p className="m-0">{`Summe ${fmtEuro(report.totalCents)}, davon aus eingetragenen Arbeiten ${fmtEuro(fromWorks)}.`}</p>
              {/* Abstand zwischen den Aufklappern: Ohne lägen die Zeilen „Positionen: …“ dicht aufeinander, und axe meldete
                  target-size (24 px, WCAG 2.5.8). */}
              <div className="grid gap-2">
              {report.rows.filter((r) => r.items.length > 0).map((row) => {
                const key = row.unitId ?? 'ganzes-haus'
                return (
                  <details key={key}>
                    <summary>{`Positionen: ${row.name} (${fmtEuro(row.totalCents)})`}</summary>
                    <Table aria-label={`Positionen: ${row.name}`} className="stacked">
                      <thead>
                        <tr><th>Position</th><th>Rechnungssteller</th><th>Kostenart</th><th>Arbeit</th><th>Beleg</th><th className="num">Betrag</th></tr>
                      </thead>
                      <tbody>
                        {row.items.map((item) => (
                          <tr key={item.costItemId}>
                            <td data-label="Position">{item.description}</td>
                            <td data-label="Rechnungssteller">{item.vendor ?? '-'}</td>
                            <td data-label="Kostenart">{item.category}</td>
                            <td data-label="Arbeit">{item.works.map((w) => `${workKindLabel(w.kind)} am ${fmtDate(w.doneOn)}`).join(', ') || '-'}</td>
                            <td data-label="Beleg">
                              {item.invoiceFile
                                ? <a href={`/uploads/${encodeURIComponent(item.invoiceFile)}`} target="_blank" rel="noopener noreferrer"
                                  aria-label={`Beleg zu ${item.description}`}>Öffnen</a>
                                : '-'}
                            </td>
                            <td data-label="Betrag" className="num">{fmtEuro(item.amountCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </details>
                )
              })}
              </div>
            </>
          ))}
      </LoadGate>
    </ReportFrame>
  )
}
