// Belegung der Einheiten (#886): welche Einheiten heute frei oder vermietet sind und ab wann, je Einheit die Mieter mit
// Zeitraum und Kaltmiete. Zum Ansehen, rechnet nichts selbst (occupancy.ts); lädt Wohnungen und Mietverhältnisse über die
// vorhandenen Routen, für „alle Objekte“ je nicht archiviertem Objekt. Einstieg: Karte „Wohnungen“ der Stammdaten.
import { Fragment, useCallback, useMemo, useRef, useState } from 'react'
import { focusOpener, useDrawerTarget, type FocusProps } from '../focus'
import { api, fmtEuro, loadErrorText } from '../api'
import { filterOccupancy, occupancyRows, OCCUPANCY_KIND_OPTIONS, type OccupancyFilter, type OccupancyRow } from '../occupancy'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import type { Tenancy, Unit, UnitKind } from '../types'
import { useLoad } from '../useLoad'
import DisclosureButton from './DisclosureButton'
import Drawer from './Drawer'
import Field from './Field'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'
import Table from './Table'
import { WasteReportLauncher } from './WasteReportDrawer'

export type OccupancyScope = 'property' | 'all'
// `error`: Das Objekt ließ sich nicht laden (Satz des Servers); die übrigen stehen trotzdem da.
type Part = { id: string; name: string; rows: OccupancyRow[]; error: string | null }

function OccupancyTable({ part, filter }: { part: Part; filter: OccupancyFilter }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const rows = filterOccupancy(part.rows, filter)
  if (part.error !== null) return <NoticeBox level="error" action={`Nicht geladen: ${part.error}`} />
  if (part.rows.length === 0) return <p className="muted m-0">Noch keine Einheiten angelegt.</p>
  if (rows.length === 0) return <p className="muted m-0">Keine Einheit passt zur Auswahl.</p>
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <Table aria-label={`Belegung, ${part.name}`} className="stacked">
      <thead>
        <tr><th>Einheit</th><th>Art</th><th>Stand heute</th><th><span className="sr-only">Mieter</span></th></tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const shown = open.has(r.unitId)
          const detailId = `belegung-${part.id}-${r.unitId}`
          const nameId = `${detailId}-name`
          return (
            <Fragment key={r.unitId}>
              <tr>
                <td data-label="Einheit" className={r.room ? 'pl-6' : undefined}>{r.room && <span aria-hidden="true">↳ </span>}<span id={nameId}>{r.name}</span></td>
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
                            <td data-label="Mieter">{t.tenantName}{t.parking && <div className="muted cell-sub">{t.parking}</div>}</td>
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

export default function OccupancyDrawer({ scope: initialScope, onClose }: { scope: OccupancyScope; onClose: () => void }) {
  const { properties, property } = useProperty()
  // #991 Schritt 3: „Alle Objekte“ ist eine Wahl im Fenster (ab zwei nicht archivierten Objekten), kein eigener Knopf.
  // Eine Ansicht wie die Filter, deshalb nicht Teil von `value`.
  const [scope, setScope] = useState<OccupancyScope>(initialScope)
  const several = properties.filter((p) => !isArchived(p)).length >= 2
  const sources = useMemo(() => (scope === 'all' ? properties.filter((p) => !isArchived(p)) : property ? [property] : []), [scope, properties, property])
  const [parts, setParts] = useState<Part[]>([])
  const [filter, setFilter] = useState<OccupancyFilter>({ freeOnly: false, kind: '' })
  const load = useCallback(async (signal: AbortSignal) => {
    const today = localToday()
    // Je Objekt für sich: Ein Objekt, das sich nicht laden lässt, steht mit seinem Satz da (Durchsicht).
    const loaded = await Promise.all(sources.map(async (p): Promise<Part> => {
      try {
        const [units, tenancies] = await Promise.all([
          api<Unit[]>(withProperty('/api/units', p.id), { signal }),
          api<Tenancy[]>(withProperty('/api/tenancies', p.id), { signal }),
        ])
        return { id: p.id, name: p.name, rows: occupancyRows(units, tenancies, today), error: null }
      } catch (e) {
        if (signal.aborted) throw e
        return { id: p.id, name: p.name, rows: [], error: loadErrorText(e) }
      }
    }))
    if (signal.aborted) return
    setParts(loaded)
  }, [sources])
  const { state, retry } = useLoad(load)
  return (
    <Drawer open title="Belegung" subtitle={scope === 'all' ? 'Alle Objekte, Stand heute.' : 'Dieses Objekt, Stand heute.'}
      hint="Esc schließt" cancelLabel="Schließen" width={880} onClose={onClose} value={initialScope}>
      <div className="field-grid" role="search" aria-label="Belegung filtern">
        {several && (
          <Field label="Objekte">
            <select value={scope} onChange={(e) => setScope(e.target.value === 'all' ? 'all' : 'property')}>
              <option value="property">{property?.name ?? 'Dieses Objekt'}</option>
              <option value="all">Alle Objekte</option>
            </select>
          </Field>
        )}
        <Field label="Art">
          <select value={filter.kind} onChange={(e) => setFilter({ ...filter, kind: (OCCUPANCY_KIND_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '') as UnitKind | '' })}>
            {OCCUPANCY_KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <label className="checkline self-end">
          <input type="checkbox" checked={filter.freeOnly} onChange={(e) => setFilter({ ...filter, freeOnly: e.target.checked })} />{' '}Nur freie Einheiten
        </label>
      </div>
      <p className="muted fine">Frei heißt: heute ohne Mietverhältnis, auch wenn ein künftiges schon feststeht. Ein Stellplatz, der am Mietverhältnis einer Wohnung eingetragen ist, steht bei dieser Wohnung.</p>
      <LoadGate state={state} retry={retry} what="die Belegung">
        {parts.map((p) => (
          <section key={p.id} aria-label={p.name} className="mb-4">
            {scope === 'all' && <h3>{p.name}</h3>}
            <OccupancyTable part={p} filter={filter} />
          </section>
        ))}
      </LoadGate>
    </Drawer>
  )
}

// Ein Knopf, der die Belegung öffnet; „alle Objekte“ nur ab zwei nicht archivierten Objekten.
// `focus`: ein Sprung aus der Seite „Auswertungen“ (#1099) öffnet die Belegung dieses Objekts wie der Knopf.
export function OccupancyLauncher({ scope, label, className = 'btn small secondary', focus, onFocusDone }: { scope: OccupancyScope; label: string; className?: string } & FocusProps) {
  const { properties } = useProperty()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  useDrawerTarget(scope === 'property' ? focus : null, 'occupancy', true, () => { focusOpener(button.current); setOpen(true) }, onFocusDone)
  if (scope === 'all' && properties.filter((p) => !isArchived(p)).length < 2) return null
  return (
    <>
      <button ref={button} type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && <OccupancyDrawer scope={scope} onClose={() => setOpen(false)} />}
    </>
  )
}

// Die Zeile unter der Tabelle der Wohnungen.
// Im Seitenkopf des Reiters „Wohnungen“ (#991, siebte Durchsicht): beide gelten dem ganzen Reiter, sekundär neben
// „+ Wohnung anlegen“. Ohne Erklärsatz; was die Belegung zeigt, sagt ihr Fenster, „Alle Objekte“ wählt man dort.
export function OccupancyEntry({ focus, onFocusDone }: FocusProps = {}) {
  return (
    <>
      <OccupancyLauncher scope="property" label="Belegung ansehen" className="btn secondary" focus={focus} onFocusDone={onFocusDone} />
      <WasteReportLauncher className="btn secondary" focus={focus} onFocusDone={onFocusDone} />
    </>
  )
}
