// Kleinreparaturen eines Mietverhältnisses je Kalenderjahr (#982, Durchsicht S6), im Abschnitt der Klausel in den
// Stammdaten: angerechnet, bezahlt, offen, was bis zur Jahresgrenze bleibt, und je Reparatur Anteil, Grund und Zahlung.
// Gerechnet hat der Server (`GET /api/small-repairs`); ruhig, wenn es im Jahr weder Klausel noch Reparatur gibt.
import { useCallback, useState } from 'react'
import { api, fmtDate } from '../api'
import LoadGate from './LoadGate'
import { TextNotice } from './Notice'
import Table from './Table'
import { withProperty } from '../property'
import { localToday } from '../periodForm'
import { useLoad } from '../useLoad'
import { smallRepairOverview } from '../smallRepairForm'
import type { SmallRepairOverviewRow } from '../../../shared/smallRepair.ts'

export default function SmallRepairYearView({ tenancyId, propertyId }: { tenancyId: string; propertyId: string | undefined }) {
  const [year, setYear] = useState(() => Number(localToday().slice(0, 4)))
  const [row, setRow] = useState<SmallRepairOverviewRow | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const r = await api<{ year: number; rows: SmallRepairOverviewRow[] }>(withProperty(`/api/small-repairs?year=${year}`, propertyId), { signal })
    if (signal.aborted) return
    setRow(r.rows.find((x) => x.tenancyId === tenancyId) ?? null)
  }, [year, propertyId, tenancyId])
  const { state, retry } = useLoad(load)
  const view = row === null ? null : smallRepairOverview(row)
  return (
    <section className="basis-full grid gap-2" aria-label={`Kleinreparaturen ${year}`}>
      <div className="flex items-center gap-2">
        <button type="button" className="btn small ghost" aria-label="Voriges Jahr" onClick={() => setYear(year - 1)}>‹</button>
        <strong>{`Kleinreparaturen ${year}`}</strong>
        <button type="button" className="btn small ghost" aria-label="Nächstes Jahr" onClick={() => setYear(year + 1)}>›</button>
      </div>
      <LoadGate state={state} retry={retry} what="die Kleinreparaturen des Jahres">
        {view === null || row === null || row.lines.length === 0
          ? <p className="muted m-0">{`Im Jahr ${year} ist diesem Mieter keine Reparatur zugeordnet.`}</p>
          : (
            <>
              <p className="m-0">{view.summary}</p>
              <Table aria-label={`Kleinreparaturen ${year}`} className="stacked">
                <thead><tr><th>Reparatur</th><th>Am</th><th className="num">Anteil des Mieters</th><th>Grund</th><th>Bezahlt</th></tr></thead>
                <tbody>
                  {view.lines.map((l) => (
                    <tr key={l.costItemId}>
                      <td data-label="Reparatur">{l.description}{l.notes.map((n) => <TextNotice key={n} level="warning" text={n} />)}</td>
                      <td data-label="Am">{fmtDate(l.repairedOn)}</td>
                      <td data-label="Anteil des Mieters" className="num">{l.share}</td>
                      <td data-label="Grund">{l.reason}</td>
                      <td data-label="Bezahlt">{l.paid}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </>
          )}
      </LoadGate>
    </section>
  )
}
