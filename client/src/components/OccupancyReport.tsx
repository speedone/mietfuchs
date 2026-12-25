// Belegung der Einheiten (#886): welche Einheiten heute frei oder vermietet sind und ab wann, je Einheit die Mieter mit
// Zeitraum und Kaltmiete. Zum Ansehen, rechnet nichts selbst (occupancy.ts); lädt Wohnungen und Mietverhältnisse über die
// vorhandenen Routen, je gewähltem Objekt. Seit #1128 der Bericht `occupancy` der Seite „Berichte“ (vorher ein Seitenfenster aus
// dem Reiter „Wohnungen“ der Stammdaten, der jetzt hierher führt), seit #1144 mit der gemeinsamen Leiste, Gruppen, Druck und Datei
// (occupancyView.ts).
import { Fragment, useMemo, useState } from 'react'
import { api, fmtDate, fmtEuro } from '../api'
import { TenantName, TenantText, UnitName } from '../tenancyFileContext'
import { saveBlob } from '../download'
import { INCLUDED_TEXT, occupancyRows, type OccupancyRow } from '../occupancy'
import { parkingLines, withSameNames } from '../occupancyParking'
import { FRAME_NOTE, occupancyCsv, occupancyPrint, maybeParking, occupancyView, PARKING_KIND, parkingRentCell, unitRentCells, WITHOUT_KIND_HEAD, WITHOUT_KIND_TAIL, type RentCell, type OccupancyBlock, type OccupancyPart } from '../occupancyView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, filterGroups, placeText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import type { Property, Settings, Tenancy, Unit } from '../types'
import { conversionContext } from '../../../shared/vatConvert.ts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import DisclosureButton from './DisclosureButton'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import Table from './Table'

// Vom Filter ist nur die Rede, wo es ihn gibt; reine Wohnhäuser lesen dasselbe wie vorher
const NOTE = 'Frei heißt: heute ohne Mietverhältnis, auch wenn ein künftiges schon feststeht. Ein Stellplatz, der am Mietverhältnis einer Wohnung eingetragen ist, steht bei dieser Wohnung; ist ihm dort ein angelegter Stellplatz zugeordnet, gilt dieser als vermietet und nennt die Miete, in einer Auswahl ohne ihn die Wohnung'
const FILTER_NOTE = '; mit dem Filter „Stellplatz oder Garage“ steht ein nur eingetragener für sich und zählt nicht als Einheit. Ob noch ein Platz frei ist, zeigt der Bericht nur für Stellplätze, die als eigene Einheit angelegt sind.'

// Der Mieter im Satz des Stands öffnet seine Akte wie in der aufgeklappten Liste
const namedTenants = (r: OccupancyRow) => {
  const t = r.status === 'rented' ? r.tenancies.find((x) => x.state === 'current') : r.status === 'upcoming' ? r.tenancies.filter((x) => x.state === 'future').at(-1) : undefined
  return t ? [t] : []
}

// Ohne Miete bleibt die Zelle ganz leer, damit sie am Handy entfällt; der erste Betrag steht dort neben der Beschriftung
function RentTd({ cells }: { cells: readonly RentCell[] }) {
  return (
    <td data-label="Kaltmiete heute" className="num wraps">
      {cells.map((c, i) => (
        <Fragment key={c.key}>
          {i > 0 && cells[i - 1]?.notes.length === 0 && <br />}
          <span className="nowrap">{c.amount}</span>
          {c.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
        </Fragment>
      ))}
    </td>
  )
}

function OccupancyTable({ block, name }: { block: OccupancyBlock; name: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <Table aria-label={`Belegung, ${name}`} className="stacked">
      <thead>
        <tr><th>Einheit</th><th>Art</th><th>Stand heute</th><th className="num">Kaltmiete heute</th><th><span className="sr-only">Mieter</span></th></tr>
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
                  <TenantText text={r.text} tenants={namedTenants(r).map((t) => ({ tenancyId: t.id, name: t.tenantName, propertyId: partId }))} />
                  {r.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
                </td>
                <RentTd cells={unitRentCells(r)} />
                <td>
                  {r.tenancies.length > 0 && (
                    <DisclosureButton open={shown} onToggle={() => toggle(r.unitId)} controls={detailId} describedBy={nameId} className="btn small ghost nowrap"
                      closedLabel={`Mieter (${r.tenancies.length})`} openLabel="Mieter schließen" />
                  )}
                </td>
              </tr>
              {shown && (
                <tr id={detailId}>
                  <td colSpan={5}>
                    <Table aria-label={`Mieter von ${r.name}`} className="stacked">
                      <thead><tr><th>Mieter</th><th>Zeitraum</th><th className="num">Kaltmiete je Monat</th></tr></thead>
                      <tbody>
                        {r.tenancies.map((t) => (
                          <tr key={`${t.id} ${t.period}`}>
                            <td data-label="Mieter"><TenantName tenancyId={t.id} name={t.tenantName} propertyId={partId} />{t.parking && <div className="muted cell-sub">{t.parking}</div>}</td>
                            <td data-label="Zeitraum">{t.period}</td>
                            <td data-label="Kaltmiete je Monat" className="num">
                              {t.rentCents !== null ? <><span className="muted">{t.rentLabel}:</span> <span className="nowrap">{fmtEuro(t.rentCents)}</span>{t.rentNote && <div className="muted cell-sub">{t.rentNote}</div>}</> : <span className="muted">{t.asParking?.included ? INCLUDED_TEXT : 'nicht erfasst'}</span>}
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
        {block.parking.map(({ key, partId, place, line }) => {
          const rent = parkingRentCell(line)
          return (
            <tr key={key}>
              <td data-label="Einheit">{line.title}<div className="muted cell-sub">am Mietverhältnis: <UnitName unitId={line.unitId} name={place} propertyId={partId} /></div></td>
              <td data-label="Art">{PARKING_KIND}</td>
              <td data-label="Stand heute">
                <TenantText text={line.text} tenants={[{ tenancyId: line.tenancyId, name: line.tenantName, propertyId: partId }]} />
                {line.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
              </td>
              <RentTd cells={rent ? [rent] : []} />
              <td data-label="" />
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}

// Die Umsatzsteuer eines Mietverhältnisses im Monat, wie in den Stammdaten (`conversionContext`): Status am Objekt, sonst der der
// Einstellungen. Die lädt der Bericht nur, wenn ein Mietverhältnis eine Steuerstaffel hat.
async function vatSource(home: Property | undefined, units: readonly Unit[], tenancies: readonly Tenancy[], signal: AbortSignal) {
  if (!tenancies.some((t) => (t.vat ?? []).length > 0)) return undefined
  const steps = home?.ownVatEntity === true ? home.vatStatus : (await api<Settings>('/api/settings', { signal })).vatStatus
  const byId = new Map(units.map((u) => [u.id, u]))
  return (t: Tenancy, month: string) => {
    if ((t.vat ?? []).length === 0) return null
    const unit = byId.get(t.unitId)
    return conversionContext(t, unit, unit?.parentUnitId ? byId.get(unit.parentUnitId) : undefined, steps).treatmentAt(month)
  }
}

export default function OccupancyReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('occupancy')
  const { filter, scope, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, 'heute', async (id, signal) => {
    const [units, tenancies] = await Promise.all([
      api<Unit[]>(withProperty('/api/units', id), { signal }),
      api<Tenancy[]>(withProperty('/api/tenancies', id), { signal }),
    ])
    const today = localToday()
    const vatOf = await vatSource(chosen.find((p) => p.id === id), units, tenancies, signal)
    const parking = parkingLines(units, tenancies, today, vatOf)
    return { rows: withSameNames(occupancyRows(units, tenancies, today, vatOf), parking), parking }
  })
  const toast = useToast()
  const parts = useMemo((): OccupancyPart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data })), [loaded])
  const view = useMemo(() => occupancyView(parts, filter, grouping, several), [parts, filter, grouping, several])
  const all = useMemo(() => parts.flatMap((p) => p.rows), [parts])
  // Unter „Stellplatz oder Garage“ zählen auch die laufenden Posten am Mietverhältnis (#1276), außer dem weiteren Platz an einem
  // Stellplatz, der in dessen Zeile steht. Ohne Zahl steht die Wahl da, wo es nur spätere gibt oder Einheiten, deren Art fehlt.
  const parking = useMemo(() => parts.flatMap((p) => {
    const own = new Set(p.rows.filter((r) => r.kind === 'stellplatz').map((r) => r.unitId))
    return (p.parking ?? []).filter((l) => !own.has(l.unitId))
  }), [parts])
  const groups = filterGroups(scope, { usage: [...all.map((r) => r.kind ?? 'wohnung'), ...parking.filter((l) => !l.later).map(() => 'stellplatz')], free: all.filter((r) => r.free).map(() => 'yes') }, filter, { usage: parking.length > 0 || all.some(maybeParking) ? ['stellplatz'] : [] })
  const note = NOTE + (groups.some((g) => g.chips.some((c) => c.id === 'usage:stellplatz')) ? FILTER_NOTE : '.')
  const place = placeText(filter, chosen)
  const hasData = view.counts.units + view.parking > 0
  const csv = () => {
    // Gruppen ändern die Datei nicht
    saveBlob(new Blob([occupancyCsv(occupancyView(parts, filter, 'property', several))], { type: 'text/csv;charset=utf-8' }), reportFilename('Belegung', localToday(), sel, failed))
    toast(exportedText('Belegung', sel, failed))
  }
  const print = () => occupancyPrint(view, reportFacts(sel, failed, [{ label: 'Stand', value: `heute, ${fmtDate(localToday())}` }]), [note])
  const shown = useWhenFresh({
    view, place, failed, several, grouped: several || grouping !== 'none', none: chosen.length === 0, rows: all.length, hasData, emptyParts: parts.filter((p) => p.rows.length === 0).map((p) => p.name),
  }, fresh)
  return (
    <ReportFrame title="Belegung" subtitle="Welche Einheiten heute frei oder vermietet sind und seit oder ab wann." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, all.map((r) => r.areaM2), filter)} rows={all.length}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{note}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Belegung${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.grouped && shown.hasData && <p className="m-0">{`Zusammen ${shown.view.sum}${shown.failed.length > 0 ? `, ${missingText(shown.failed)}` : ''}.${shown.view.rooms ? ' Zimmer zählen als eigene Einheit.' : ''}`}</p>}
        {shown.view.frames && <p className="muted m-0">{FRAME_NOTE}</p>}
        {shown.view.withoutKind.length > 0 && (
          <p className="m-0 mb-2">
            {WITHOUT_KIND_HEAD}
            {shown.view.withoutKind.map((u, i) => <Fragment key={u.key}>{i > 0 && ', '}<UnitName unitId={u.unitId} name={u.name} propertyId={u.partId} /></Fragment>)}
            {WITHOUT_KIND_TAIL}
          </p>
        )}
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
