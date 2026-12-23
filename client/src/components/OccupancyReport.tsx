// Belegung der Einheiten (#886): welche Einheiten heute frei oder vermietet sind und ab wann, je Einheit die Mieter mit
// Zeitraum und Kaltmiete. Zum Ansehen, rechnet nichts selbst (occupancy.ts); lädt Wohnungen und Mietverhältnisse über die
// vorhandenen Routen, je gewähltem Objekt. Seit #1128 der Bericht `occupancy` der Seite „Berichte“ (vorher ein Seitenfenster aus
// dem Reiter „Wohnungen“ der Stammdaten, der jetzt hierher führt), seit #1144 mit der gemeinsamen Leiste, Gruppen, Druck und Datei
// (occupancyView.ts).
import { Fragment, useMemo, useState } from 'react'
import { api, fmtDate, fmtEuro } from '../api'
import { TenantName, UnitName } from '../tenancyFileContext'
import { saveBlob } from '../download'
import { occupancyRows } from '../occupancy'
import { FRAME_NOTE, occupancyCsv, occupancyPrint, occupancyView, type OccupancyBlock, type OccupancyPart } from '../occupancyView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, filterGroups, placeText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { Tenancy, Unit } from '../types'
import { useReportParts, useWhenFresh } from '../useReportParts'
import DisclosureButton from './DisclosureButton'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import Table from './Table'

export const OCCUPANCY_NOTE = 'Frei heißt: heute ohne Mietverhältnis, auch wenn ein künftiges schon feststeht. Ein Stellplatz, der am Mietverhältnis einer Wohnung eingetragen ist, steht bei dieser Wohnung.'

function OccupancyTable({ block, name }: { block: OccupancyBlock; name: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <Table aria-label={`Belegung, ${name}`} className="stacked">
      <thead>
        <tr><th>Einheit</th><th>Art</th><th>Stand heute</th><th><span className="sr-only">Mieter</span></th></tr>
      </thead>
      <tbody>
        {block.rows.map(({ key, partId, label, indent, row: r }) => {
          const shown = open.has(r.unitId)
          const detailId = `belegung-${partId}-${r.unitId}`
          const nameId = `${detailId}-name`
          return (
            <Fragment key={key}>
              <tr>
                <td data-label="Einheit" className={indent ? 'pl-6' : undefined}>{indent && <span aria-hidden="true">↳ </span>}<span id={nameId}><UnitName unitId={r.unitId} name={label} propertyId={partId} /></span></td>
                <td data-label="Art">{r.kindLabel ?? ''}</td>
                <td data-label="Stand heute">
                  {r.text}
                  {r.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
                </td>
                <td>
                  {r.tenancies.length > 0 && (
                    <DisclosureButton open={shown} onToggle={() => toggle(r.unitId)} controls={detailId} describedBy={nameId} className="btn small ghost"
                      closedLabel={`Mieter (${r.tenancies.length})`} openLabel="Mieter schließen" />
                  )}
                </td>
              </tr>
              {shown && (
                <tr id={detailId}>
                  <td colSpan={4}>
                    <Table aria-label={`Mieter von ${r.name}`} className="stacked">
                      <thead><tr><th>Mieter</th><th>Zeitraum</th><th className="num">Kaltmiete je Monat</th></tr></thead>
                      <tbody>
                        {r.tenancies.map((t) => (
                          <tr key={t.id}>
                            <td data-label="Mieter"><TenantName tenancyId={t.id} name={t.tenantName} propertyId={partId} />{t.parking && <div className="muted cell-sub">{t.parking}</div>}</td>
                            <td data-label="Zeitraum">{t.period}</td>
                            <td data-label="Kaltmiete je Monat" className="num">
                              {t.rentCents !== null ? <><span className="muted">{t.rentLabel}:</span> <span className="nowrap">{fmtEuro(t.rentCents)}</span></> : <span className="muted">nicht erfasst</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
      </tbody>
    </Table>
  )
}

export default function OccupancyReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('occupancy')
  const { filter, scope, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, 'heute', async (id, signal) => {
    const [units, tenancies] = await Promise.all([
      api<Unit[]>(withProperty('/api/units', id), { signal }),
      api<Tenancy[]>(withProperty('/api/tenancies', id), { signal }),
    ])
    return occupancyRows(units, tenancies, localToday())
  })
  const toast = useToast()
  const parts = useMemo((): OccupancyPart[] => loaded.map((p) => ({ id: p.id, name: p.name, rows: p.data })), [loaded])
  const view = useMemo(() => occupancyView(parts, filter, grouping, several), [parts, filter, grouping, several])
  const all = useMemo(() => parts.flatMap((p) => p.rows), [parts])
  const groups = filterGroups(scope, { usage: all.map((r) => r.kind ?? 'wohnung'), free: all.filter((r) => r.free).map(() => 'yes') }, filter)
  const place = placeText(filter, chosen)
  const hasData = view.counts.units > 0
  const csv = () => {
    // Gruppen ändern die Datei nicht
    saveBlob(new Blob([occupancyCsv(occupancyView(parts, filter, 'property', several))], { type: 'text/csv;charset=utf-8' }), reportFilename('Belegung', localToday(), sel, failed))
    toast(exportedText('Belegung', sel, failed))
  }
  const print = () => occupancyPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(localToday())}` }]), [OCCUPANCY_NOTE])
  const shown = useWhenFresh({
    view, place, failed, several, grouped: several || grouping !== 'none', none: chosen.length === 0, rows: all.length, hasData, emptyParts: parts.filter((p) => p.rows.length === 0).map((p) => p.name),
  }, fresh)
  return (
    <ReportFrame title="Belegung" subtitle="Welche Einheiten heute frei oder vermietet sind und seit oder ab wann." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, all.map((r) => r.areaM2), filter)} rows={all.length}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{OCCUPANCY_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Belegung${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.grouped && shown.hasData && <p className="m-0">{`Zusammen ${shown.view.sum}${shown.failed.length > 0 ? `, ${missingText(shown.failed)}` : ''}.${shown.view.rooms ? ' Zimmer zählen als eigene Einheit.' : ''}`}</p>}
        {shown.view.frames && <p className="muted m-0">{FRAME_NOTE}</p>}
        {shown.view.blocks.map((b) => (
          <section key={b.key} aria-label={b.title ?? shown.place} className="mb-4">
            {b.title !== null && <h3>{b.title} <span className="muted font-normal text-s">{b.sum}</span></h3>}
            <OccupancyTable block={b} name={b.title ?? shown.place} />
          </section>
        ))}
        {shown.rows > 0 && !shown.hasData && <p className="empty m-0">Zu dieser Auswahl gibt es keine Einheit.</p>}
        {shown.emptyParts.length > 0 && <p className="muted m-0">{shown.several ? `Noch keine Einheiten angelegt: ${shown.emptyParts.join(', ')}.` : 'Noch keine Einheiten angelegt.'}</p>}
      </LoadGate>
    </ReportFrame>
  )
}
