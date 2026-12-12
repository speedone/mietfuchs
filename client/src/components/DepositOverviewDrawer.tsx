// Übersicht der Kautionen (#886): je Mietverhältnis vereinbarte Kaution, Form, Zu- und Abflüsse und Stand, Summe je
// Objekt; ausgezogene Mieter mit noch nicht abgerechneter Kaution stehen vorn und tragen „abrechnen“. Zum Ansehen, rechnet
// nichts selbst (depositOverview.ts über depositState und depositSettlement, dieselben Zahlen wie das Seitenfenster
// „Kaution“). Lädt Wohnungen, Mietverhältnisse und Kautionsbuchungen über die vorhandenen Routen, für „alle Objekte“ je
// nicht archiviertem Objekt. Einstieg: Karte „Mietverhältnisse“ der Stammdaten.
import { Fragment, useCallback, useMemo, useState } from 'react'
import { api, fmtDate, fmtEuro, loadErrorText } from '../api'
import { DEPOSIT_DEADLINE_TEXT } from '../depositForm'
import { DEPOSIT_ATTENTION_LABELS, depositOverview, type DepositOverviewRow, type DepositOverviewTotals } from '../depositOverview'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import type { DepositEntry, Tenancy, Unit } from '../types'
import { useLoad } from '../useLoad'
import DisclosureButton from './DisclosureButton'
import Drawer from './Drawer'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'
import Table from './Table'

export type DepositOverviewScope = 'property' | 'all'
// `error`: Das Objekt ließ sich nicht laden (Satz des Servers); die übrigen stehen trotzdem da.
type Part = { id: string; name: string; rows: DepositOverviewRow[]; totals: DepositOverviewTotals | null; error: string | null }

const tenants = (n: number): string => (n === 1 ? 'Mieter' : 'Mietern')
const money = (cents: number | null) => (cents === null ? '' : <span className="nowrap">{fmtEuro(cents)}</span>)

function DepositTable({ part }: { part: Part }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  if (part.error !== null) return <NoticeBox level="error" action={`Nicht geladen: ${part.error}`} />
  if (part.rows.length === 0 || part.totals === null) return <p className="muted m-0">Keine Kaution erfasst.</p>
  const totals = part.totals
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <>
      <Table aria-label={`Kautionen, ${part.name}`} className="stacked">
        <thead>
          <tr>
            <th>Mieter</th><th>Vereinbart</th><th className="num">Eingegangen</th><th className="num">Erträge</th>
            <th className="num">Verrechnet oder ausgezahlt</th><th className="num">Stand</th><th>Status</th><th><span className="sr-only">Buchungen</span></th>
          </tr>
        </thead>
        <tbody>
          {part.rows.map((r) => {
            const shown = open.has(r.tenancyId)
            const detailId = `kautionen-${part.id}-${r.tenancyId}`
            const nameId = `${detailId}-name`
            return (
              <Fragment key={r.tenancyId}>
                <tr>
                  <td data-label="Mieter">
                    <span id={nameId}>{r.tenantName}</span>
                    <div className="muted cell-sub">{r.unitName}{r.unitName && ', '}{r.period}</div>
                  </td>
                  <td data-label="Vereinbart">
                    {r.agreedCents !== null ? money(r.agreedCents) : <span className="muted">nicht angegeben</span>}
                    {r.formLabel && <div className="muted cell-sub">{r.formLabel}</div>}
                  </td>
                  <td data-label="Eingegangen" className="num">{money(r.receivedCents)}</td>
                  <td data-label="Erträge" className="num">{money(r.interestCents)}</td>
                  <td data-label="Verrechnet oder ausgezahlt" className="num">{money(r.outCents)}</td>
                  <td data-label="Stand" className="num">{r.balanceCents !== null ? money(r.balanceCents) : <span className="muted">keine Buchung</span>}</td>
                  <td data-label="Status">
                    <span className={`badge ${r.statusLabel === 'erhalten' ? 'green' : 'gray'}`}>{r.statusLabel}</span>
                    {r.attention && <>{' '}<span className="badge amber">{DEPOSIT_ATTENTION_LABELS[r.attention]}</span></>}
                    {r.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
                  </td>
                  <td>
                    {r.entries.length > 0 && (
                      <DisclosureButton open={shown} onToggle={() => toggle(r.tenancyId)} controls={detailId} describedBy={nameId} className="btn small ghost"
                        closedLabel={`Buchungen (${r.entries.length})`} openLabel="Buchungen schließen" />
                    )}
                  </td>
                </tr>
                {shown && (
                  <tr id={detailId} className="row-notices">
                    <td colSpan={8}>
                      <Table aria-label={`Kautionsbuchungen von ${r.tenantName}`} className="stacked">
                        <thead><tr><th>Datum</th><th>Art</th><th className="num">Betrag</th><th>Notiz</th></tr></thead>
                        <tbody>
                          {r.entries.map((e) => (
                            <tr key={e.id}>
                              <td data-label="Datum">{fmtDate(e.date)}</td>
                              <td data-label="Art">{e.label}</td>
                              <td data-label="Betrag" className="num">{money(e.cents)}</td>
                              <td data-label="Notiz">{e.note}</td>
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
        <tfoot>
          <tr>
            <td data-label="Mieter"><strong>Summe</strong> <span className="muted">laut Buchungen</span></td>
            <td data-label="Vereinbart">{totals.agreedOpenCents > 0 && <><span className="muted">laufend:</span> {money(totals.agreedOpenCents)}</>}</td>
            <td data-label="Eingegangen" className="num">{money(totals.receivedCents)}</td>
            <td data-label="Erträge" className="num">{money(totals.interestCents)}</td>
            <td data-label="Verrechnet oder ausgezahlt" className="num">{money(totals.outCents)}</td>
            <td data-label="Stand laut Buchungen" className="num"><strong>{money(totals.balanceCents)}</strong></td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </Table>
      <p className="m-0">
        Laut den Kautionsbuchungen liegen bei Ihnen {money(totals.balanceCents)}.
        {totals.unsettledCount > 0 && <> Davon bei {totals.unsettledCount} ausgezogenen {tenants(totals.unsettledCount)} noch nicht abgerechnet: {money(totals.unsettledCents)}{totals.uncertainCount > 0 ? <>; bei {totals.uncertainCount} weiteren ohne Buchung ungewiss.</> : '.'}</>}
        {totals.unsettledCount === 0 && totals.uncertainCount > 0 && <> Bei {totals.uncertainCount} ausgezogenen {tenants(totals.uncertainCount)} ohne Buchung ist ungewiss, ob die Kaution abgerechnet ist.</>}
        {totals.storedHeldCount > 0 && <> Dazu {totals.storedHeldCount} {totals.storedHeldCount === 1 ? 'Kaution' : 'Kautionen'} ohne Buchung, laut Stammdaten erhalten oder teilweise erhalten (vereinbart {money(totals.storedHeldAgreedCents)}).</>}
      </p>
      {totals.unsettledCount > 0 && <p className="muted m-0">{DEPOSIT_DEADLINE_TEXT}</p>}
    </>
  )
}

export default function DepositOverviewDrawer({ scope, onClose }: { scope: DepositOverviewScope; onClose: () => void }) {
  const { properties, property } = useProperty()
  // „Alle Objekte“ nimmt archivierte mit; sie stehen nur da, solange dort Kautionsgeld liegt oder etwas zu tun ist.
  const sources = useMemo(() => (scope === 'all' ? properties : property ? [property] : []), [scope, properties, property])
  const [parts, setParts] = useState<Part[]>([])
  const load = useCallback(async (signal: AbortSignal) => {
    const today = localToday()
    // Je Objekt für sich: Ein Objekt, das sich nicht laden lässt, steht mit seinem Satz da.
    const loaded = await Promise.all(sources.map(async (p): Promise<Part & { archived: boolean }> => {
      const archived = isArchived(p)
      const name = archived ? `${p.name} (archiviert)` : p.name
      try {
        const [units, tenancies, entries] = await Promise.all([
          api<Unit[]>(withProperty('/api/units', p.id), { signal }),
          api<Tenancy[]>(withProperty('/api/tenancies', p.id), { signal }),
          api<DepositEntry[]>(withProperty('/api/deposit-entries', p.id), { signal }),
        ])
        const { rows, totals } = depositOverview(tenancies, units, entries, today, p)
        return { id: p.id, name, rows, totals, error: null, archived }
      } catch (e) {
        if (signal.aborted) throw e
        return { id: p.id, name, rows: [], totals: null, error: loadErrorText(e), archived }
      }
    }))
    if (signal.aborted) return
    setParts(loaded.filter((part) => !part.archived || part.rows.some((r) => (r.balanceCents ?? 0) > 0 || r.attention !== null)))
  }, [sources])
  const { state, retry } = useLoad(load)
  return (
    <Drawer open title="Kautionen" subtitle={scope === 'all' ? 'Alle Objekte, Stand heute.' : 'Dieses Objekt, Stand heute.'}
      hint="Esc schließt" cancelLabel="Schließen" width={1040} onClose={onClose} value={scope}>
      <p className="muted fine">
        Der Stand ist, was laut den Kautionsbuchungen bei Ihnen liegt, wie im Fenster „Kaution“ des Mietverhältnisses. Ohne
        Kautionsbuchung gilt der Stand aus den Stammdaten, und die Kaution zählt nicht in den Summen. Buchen und ändern Sie
        in den Stammdaten in der Zeile des Mietverhältnisses unter „Mehr“ bei „Kaution führen“.
      </p>
      <LoadGate state={state} retry={retry} what="die Kautionen">
        {parts.map((p) => (
          <section key={p.id} aria-label={p.name} className="mb-4">
            {scope === 'all' && <h3>{p.name}</h3>}
            <DepositTable part={p} />
          </section>
        ))}
      </LoadGate>
    </Drawer>
  )
}

// Ein Knopf, der die Übersicht öffnet; „alle Objekte“ nur ab zwei nicht archivierten Objekten.
export function DepositOverviewLauncher({ scope, label }: { scope: DepositOverviewScope; label: string }) {
  const { properties } = useProperty()
  const [open, setOpen] = useState(false)
  if (scope === 'all' && properties.filter((p) => !isArchived(p)).length < 2) return null
  return (
    <>
      <button type="button" className="btn small secondary" onClick={() => setOpen(true)}>{label}</button>
      {open && <DepositOverviewDrawer scope={scope} onClose={() => setOpen(false)} />}
    </>
  )
}

// Die Zeile unter den Tabellen der Mietverhältnisse. „Kautionen ansehen“ nur mit Mietverhältnissen im gewählten Objekt,
// „aller Objekte“ ab zwei nicht archivierten Objekten auch ohne.
export function DepositOverviewEntry({ hasTenancies }: { hasTenancies: boolean }) {
  const { properties } = useProperty()
  if (!hasTenancies && properties.filter((p) => !isArchived(p)).length < 2) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 no-print">
      <p className="muted m-0 min-w-0 flex-1 basis-80">Alle Kautionen mit Ein- und Auszahlungen und dem Stand heute.</p>
      <div className="flex flex-wrap gap-2">
        {hasTenancies && <DepositOverviewLauncher scope="property" label="Kautionen ansehen" />}
        <DepositOverviewLauncher scope="all" label="Kautionen aller Objekte ansehen" />
      </div>
    </div>
  )
}
