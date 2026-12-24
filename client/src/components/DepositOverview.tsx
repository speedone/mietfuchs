// Übersicht der Kautionen (#886): je Mietverhältnis vereinbarte Kaution, Form, Zu- und Abflüsse und Stand, Summe je
// Objekt; ausgezogene Mieter mit noch nicht abgerechneter Kaution stehen vorn und tragen „abrechnen“. Zum Ansehen, rechnet
// nichts selbst (depositOverview.ts über depositState und depositSettlement, dieselben Zahlen wie das Seitenfenster
// „Kaution“). Lädt Wohnungen, Mietverhältnisse und Kautionsbuchungen über die vorhandenen Routen, für „alle Objekte“ je
// nicht archiviertem Objekt. Einstieg: Reiter „Kautionen“ des Mietkontos (#991).
import { Fragment, useCallback, useMemo, useRef, useState } from 'react'
import { useTabRevisit } from './Tabs'
import { api, fmtDate, fmtEuro, loadErrorText } from '../api'
import { TenantName } from '../tenancyFileContext'
import { DEPOSIT_DEADLINE_TEXT } from '../depositForm'
import { DEPOSIT_ATTENTION_LABELS, depositFootnotes, depositOverview, depositScopeShown, depositTotalsText, hasOpenDeposit, isDepositHeld, type DepositMissingRow, type DepositOverviewRow, type DepositOverviewScope, type DepositOverviewTotals } from '../depositOverview'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import type { DepositEntry, DepositStatementInfo, Property, Settings, Tenancy, Unit } from '../types'
import DepositDrawer from './DepositDrawer'
import { isFresh, useLoad } from '../useLoad'
import DisclosureButton from './DisclosureButton'
import EmptyState from './EmptyState'
import Field from './Field'
import InfoTip from './InfoTip'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'
import { depositKey, depositSum, depositTableRows, depositTableSpec, HANDED_OVER_LABEL, hasHandedOver, type DepositTableRow } from '../depositTable'
import { useTableView, type TableView } from '../useTableView'
import { useSwitchTo } from '../period'
import type { JumpTarget } from '../focus'
import { TENANCIES_TARGET } from '../jumpTargets'
import type { NoticeTab } from '../notices'

export type { DepositOverviewScope } from '../depositOverview'
// `error`: Das Objekt ließ sich nicht laden (Satz des Servers); die übrigen stehen trotzdem da.
type Part = {
  id: string; name: string; rows: DepositOverviewRow[]; totals: DepositOverviewTotals | null; error: string | null
  withoutDeposit: DepositMissingRow[]
  // Was das Fenster „Kaution“ im Reiter braucht (#991): dieselben Daten, aus denen die Zeile gerechnet ist
  property: Property; units: Unit[]; tenancies: Tenancy[]; entries: DepositEntry[]
}

const money = (cents: number | null) => (cents === null ? '' : <span className="nowrap">{fmtEuro(cents)}</span>)

// `onOpen`: in die Stammdaten zum Fenster „Kaution“ des Mietverhältnisses (dort wird gebucht).
// `onTenancies`: ohne Kaution in die Mietverhältnisse des Objekts, wo die Kaution eingetragen wird (#991, Leerzustand mit Weg)
// Laufende und künftige Mietverhältnisse ohne eingetragene Kaution (Bedienwege #991): derselbe Knopf wie in der Tabelle
function MissingDeposits({ part, onOpen }: { part: Part; onOpen?: (propertyId: string, tenancyId: string) => void }) {
  if (part.withoutDeposit.length === 0) return null
  return (
    <div>
      <p className="m-0" id={`ohne-kaution-${part.id}`}>Ohne eingetragene Kaution:</p>
      <ul className="m-0" aria-labelledby={`ohne-kaution-${part.id}`}>
        {part.withoutDeposit.map((t) => (
          <li key={t.tenancyId} className="flex flex-wrap items-center gap-2">
            <span><TenantName tenancyId={t.tenancyId} name={t.tenantName} propertyId={part.id} />{t.unitName && ` · ${t.unitName}`}</span>
            {onOpen && (
              <button type="button" className="btn small secondary" onClick={() => onOpen(part.id, t.tenancyId)}>
                Kaution führen{' '}<span className="sr-only">{t.tenantName}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function DepositTable({ part, view, onOpen, onTenancies }: { part: Part; view: TableView<DepositTableRow>; onOpen?: (propertyId: string, tenancyId: string) => void; onTenancies?: (propertyId: string) => void }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  if (part.error !== null) return <NoticeBox level="error" action={`Nicht geladen: ${part.error}`} />
  if (part.rows.length === 0 || part.totals === null) {
    return (
      <>
        <EmptyState action={onTenancies ? { label: 'Zu den Mietverhältnissen', onClick: () => onTenancies(part.id) } : null}>
          Keine Kaution erfasst. Die Kaution tragen Sie am Mietverhältnis ein.
        </EmptyState>
        <MissingDeposits part={part} onOpen={onOpen} />
      </>
    )
  }
  const totals = part.totals
  // Nur mit einer gebuchten Übergabe an den Erwerber (#1169)
  const handedOver = hasHandedOver(part.rows)
  const columns = handedOver ? 9 : 8
  // Eingegrenzt nennt der Fuß die Summe dessen, was dasteht; der Satz darunter gilt weiter dem ganzen Objekt.
  const own = view.rows.filter((r) => r.partId === part.id)
  const narrowed = view.result.narrowed
  const visible = own.filter((r) => view.isShown(depositKey(r)))
  const foot = narrowed ? {
    receivedCents: depositSum(visible, (r) => r.receivedCents), interestCents: depositSum(visible, (r) => r.interestCents),
    outCents: depositSum(visible, (r) => r.outCents), handedOverCents: depositSum(visible, (r) => r.handedOverCents), balanceCents: depositSum(visible, (r) => r.balanceCents), agreedOpenCents: 0,
  } : totals
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return (
    <>
      <Table aria-label={`Kautionen, ${part.name}`} className="stacked">
        <thead>
          <tr>
            <SortHeader view={view} column="tenant">Mieter</SortHeader>
            <SortHeader view={view} column="agreed">Vereinbart</SortHeader>
            <th className="num">Eingegangen</th>
            <th className="num">Erträge</th>
            {/* Mit der Spalte der Übergabe (#1169) brechen die beiden langen Köpfe um, sonst lägen die Knöpfe außerhalb des Bildes */}
            <th className={handedOver ? 'num wraps' : 'num'}>Verrechnet oder ausgezahlt</th>
            {handedOver && <th className="num wraps">{HANDED_OVER_LABEL}</th>}
            <SortHeader view={view} column="balance" className="num">Stand</SortHeader>
            <SortHeader view={view} column="status">Status</SortHeader>
            <th><span className="sr-only">Aktionen</span></th>
          </tr>
        </thead>
        <tbody>
          {groupedRows(view, columns, (r) => {
            const shown = open.has(r.tenancyId)
            const detailId = `kautionen-${part.id}-${r.tenancyId}`
            const nameId = `${detailId}-name`
            return (
              <Fragment key={r.tenancyId}>
                <tr {...view.rowProps(depositKey(r))}>
                  <td data-label="Mieter">
                    <span id={nameId}><TenantName tenancyId={r.tenancyId} name={r.tenantName} propertyId={part.id} /></span>
                    <div className="muted cell-sub">{r.unitName}{r.unitName && ', '}{r.period}</div>
                  </td>
                  <td data-label="Vereinbart">
                    {r.agreedCents !== null ? money(r.agreedCents) : <span className="muted">nicht angegeben</span>}
                    {r.formLabel && <div className="muted cell-sub">{r.formLabel}</div>}
                  </td>
                  <td data-label="Eingegangen" className="num">{money(r.receivedCents)}</td>
                  <td data-label="Erträge" className="num">{money(r.interestCents)}</td>
                  <td data-label="Verrechnet oder ausgezahlt" className="num">{money(r.outCents)}</td>
                  {handedOver && <td data-label={HANDED_OVER_LABEL} className="num">{money(r.handedOverCents)}</td>}
                  <td data-label="Stand" className="num">{r.balanceCents !== null ? money(r.balanceCents) : <span className="muted">keine Buchung</span>}</td>
                  <td data-label="Status">
                    <span className={`badge ${r.statusLabel === 'erhalten' ? 'green' : 'gray'}`}>{r.statusLabel}</span>
                    {r.attention && <>{' '}<span className="badge amber">{DEPOSIT_ATTENTION_LABELS[r.attention]}</span></>}
                    {r.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
                  </td>
                  <td>
                    {onOpen && (
                      <button type="button" className="btn small secondary" onClick={() => onOpen(part.id, r.tenancyId)}>
                        Kaution führen{' '}<span className="sr-only">{r.tenantName}</span>
                      </button>
                    )}{' '}
                    {r.entries.length > 0 && (
                      <DisclosureButton open={shown} onToggle={() => toggle(r.tenancyId)} controls={detailId} describedBy={nameId} className="btn small ghost"
                        closedLabel={`Buchungen (${r.entries.length})`} openLabel="Buchungen schließen" />
                    )}
                  </td>
                </tr>
                {shown && (
                  <tr id={detailId} {...view.rowProps(depositKey(r), 'row-notices')}>
                    <td colSpan={columns}>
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
          }, own)}
        </tbody>
        <tfoot>
          <tr>
            <td data-label="Mieter"><strong>{narrowed ? 'Summe der gezeigten' : 'Summe'}</strong> <span className="muted">laut Buchungen</span></td>
            <td data-label="Vereinbart">{foot.agreedOpenCents > 0 && <><span className="muted">laufend:</span> {money(foot.agreedOpenCents)}</>}</td>
            <td data-label="Eingegangen" className="num">{money(foot.receivedCents)}</td>
            <td data-label="Erträge" className="num">{money(foot.interestCents)}</td>
            <td data-label="Verrechnet oder ausgezahlt" className="num">{money(foot.outCents)}</td>
            {handedOver && <td data-label={HANDED_OVER_LABEL} className="num">{money(foot.handedOverCents)}</td>}
            <td data-label="Stand laut Buchungen" className="num"><strong>{money(foot.balanceCents)}</strong></td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </Table>
      <p className="m-0">{depositTotalsText(totals)}</p>
      {totals.unsettledCount > 0 && <p className="muted m-0">{DEPOSIT_DEADLINE_TEXT}</p>}
      {depositFootnotes(visible).map((n) => <p key={n} className="muted m-0">{n}</p>)}
      <MissingDeposits part={part} onOpen={onOpen} />
    </>
  )
}

// Reiter „Kautionen“ des Mietkontos (#991, Schritt 4; vorher ein Seitenfenster mit zwei Knöpfen in den Stammdaten). „Alle
// Objekte“ wählt das Feld „Objekte“ ab zwei nicht archivierten Objekten; die Wahl hält die Seite, weil die Kontextzeile
// von ihr abhängt.
export default function DepositOverview({ scope, onScopeChange, onNavigate, settings = null, onStockChanged }: {
  scope: DepositOverviewScope
  onScopeChange: (scope: DepositOverviewScope) => void
  onNavigate?: (tab: NoticeTab, focus?: JumpTarget) => void
  // Absender der Aufstellung, wie in den Stammdaten
  settings?: Settings | null
  // Das Fenster ändert auch das Mietverhältnis (Einbehalt): Danach lädt die App ihren Bestand neu, wie aus den Stammdaten.
  onStockChanged?: () => void
}) {
  const { properties, property } = useProperty()
  const switchTo = useSwitchTo()
  // „Kaution führen“ öffnet das Fenster „Kaution“ hier im Reiter (#991, Bedienbarkeit): Man bleibt in der Übersicht, auch
  // bei „Alle Objekte“, denn das Fenster bucht beim Objekt, das es bekommt. Vorher sprang der Knopf in die Stammdaten.
  const [editing, setEditing] = useState<{ partId: string; tenancyId: string } | null>(null)
  // Das Objekt, dessen Fenster zuletzt offen war: Es bleibt stehen, auch wenn nach der Buchung dort keine Kaution mehr liegt
  // (#1169, Übergabe an den Erwerber); sonst verschwänden Zeile und Fenster beim Anlegen.
  const opened = useRef<string | null>(null)
  const [info, setInfo] = useState<DepositStatementInfo[]>([])
  const loadInfo = (propertyId: string) => {
    void api<DepositStatementInfo[]>(withProperty('/api/deposit-entries/statements', propertyId)).then(setInfo, () => setInfo([]))
  }
  const open = (propertyId: string, tenancyId: string) => {
    // Nach dem Buchen passt die Zeile vielleicht nicht mehr zum Filter; der Fokus kommt zu ihr zurück.
    view.pin(depositKey({ partId: propertyId, tenancyId }))
    setInfo([])
    opened.current = propertyId
    setEditing({ partId: propertyId, tenancyId })
    loadInfo(propertyId)
  }
  const toTenancies = onNavigate && (async (propertyId: string) => {
    if (!(await switchTo(propertyId, undefined))) return
    onNavigate('stammdaten', TENANCIES_TARGET)
  })
  const several = properties.filter((p) => !isArchived(p)).length >= 2
  const shown = depositScopeShown(scope, properties)
  // „Alle Objekte“ nimmt archivierte mit; sie stehen nur da, solange dort Kautionsgeld liegt oder etwas zu tun ist.
  const sources = useMemo(() => (shown === 'all' ? properties : property ? [property] : []), [shown, properties, property])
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
        const { rows, totals, withoutDeposit } = depositOverview(tenancies, units, entries, today, p)
        return { id: p.id, name, rows, totals, withoutDeposit, error: null, archived, property: p, units, tenancies, entries }
      } catch (e) {
        if (signal.aborted) throw e
        return { id: p.id, name, rows: [], totals: null, withoutDeposit: [], error: loadErrorText(e), archived, property: p, units: [], tenancies: [], entries: [] }
      }
    }))
    if (signal.aborted) return
    // Das gewählte Objekt steht immer da, auch archiviert und ohne offene Kaution; weggelassen wird nur unter „Alle Objekte“.
    setParts(loaded.filter((part) => !part.archived || shown !== 'all' || part.id === opened.current || hasOpenDeposit(part.rows)))
  }, [sources, shown])
  const { state, retry, reload } = useLoad(load)
  // Als Reiter des Mietkontos: eine im Kontoauszug gebuchte Kaution steht beim Zurückkommen da (Durchsicht Schritt 4, M1)
  useTabRevisit(() => reload().catch(() => {}))
  // Eine Werkzeugzeile über alle gezeigten Objekte (#1139); das Blatt hat je Objekt einen Teil.
  const rows = useMemo(() => depositTableRows(parts), [parts])
  const spec = useMemo(() => depositTableSpec(parts), [parts])
  // „noch bestehend“ (#1252) auch bei wenigen, sobald es beides gibt
  const view = useTableView({ id: 'kautionen', rows, spec, toolsFrom: rows.some(isDepositHeld) && !rows.every(isDepositHeld) ? 2 : undefined })
  const hits = new Set(view.rows.filter((r) => view.isShown(depositKey(r))).map((r) => r.partId))
  const failed = parts.filter((p) => p.error !== null).map((p) => p.name)
  const missing = parts.reduce((n, p) => n + p.withoutDeposit.length, 0)
  const leftOut = [
    failed.length > 0 && `nicht geladen: ${failed.join(', ')}`,
    missing > 0 && `${missing} ${missing === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'} ohne eingetragene Kaution`,
  ].filter(Boolean).join('; ')
  const wait = !isFresh(state) || (state.phase === 'ready' && state.loading) ? 'Drucken und CSV gibt es, sobald die Kautionen geladen sind.' : null
  const editPart = editing ? parts.find((p) => p.id === editing.partId) : undefined
  const editTenancy = editing ? editPart?.tenancies.find((t) => t.id === editing.tenancyId) : undefined
  return (
    <>
      {several && (
        <div className="field-grid no-print">
          <Field label="Objekte">
            <select value={shown} onChange={(e) => onScopeChange(e.target.value === 'all' ? 'all' : 'property')}>
              <option value="property">{property?.name ?? 'Dieses Objekt'}</option>
              <option value="all">Alle Objekte</option>
            </select>
          </Field>
        </div>
      )}
      {/* #999: eine Zeile; was der Untertitel und „Kaution führen“ in der Zeile sagen, steht hier nicht noch einmal */}
      <p className="muted">
        Der Stand folgt den Kautionsbuchungen.{' '}
        <InfoTip label="Woher kommt der Stand?">
          Der Stand ist, was laut den Kautionsbuchungen bei Ihnen liegt, wie im Fenster „Kaution“ des Mietverhältnisses. Ohne
          Kautionsbuchung gilt der Stand aus den Stammdaten, und die Kaution zählt nicht in den Summen; der Satz unter der
          Tabelle nennt die, die laut Stammdaten erhalten sind.
        </InfoTip>
      </p>
      <LoadGate state={state} retry={retry} what="die Kautionen">
        {parts.length === 0 && <p className="muted">Noch keine Mietverhältnisse.</p>}
        <TableTools view={view} noun={{ one: 'Kaution', many: 'Kautionen', none: 'Keine Kaution' }} searchIn="Mieter, Wohnung, Betrag"
          list={{
            title: 'Kautionen', wait, leftOut: leftOut || null, ...(shown === 'all' ? { place: 'Alle Objekte', propertyOf: (r: DepositTableRow) => r.partId } : { place: undefined, propertyOf: undefined }),
            sections: parts.map((p) => ({ title: shown === 'all' ? p.name : null, rows: view.rows.filter((r) => r.partId === p.id) })),
          }} />
        {/* Wer keine eingetragene Kaution hat, steht in keiner Zeile, also auch in keinem Filter: Der Hinweis bleibt stehen. */}
        {parts.map((p) => {
          const whole = !view.result.narrowed || p.error !== null || hits.has(p.id)
          if (!whole && p.withoutDeposit.length === 0) return null
          return (
            <section key={p.id} aria-label={p.name} className="card mb-4">
              {shown === 'all' && <h2>{p.name}</h2>}
              {whole ? <DepositTable part={p} view={view} onOpen={open} onTenancies={toTenancies} /> : <MissingDeposits part={p} onOpen={open} />}
            </section>
          )
        })}
      </LoadGate>
      {editPart && editTenancy && (
        <DepositDrawer key={editTenancy.id} tenancy={editTenancy} entries={editPart.entries.filter((e) => e.tenancyId === editTenancy.id)}
          info={info.find((i) => i.tenancyId === editTenancy.id)} unit={editPart.units.find((u) => u.id === editTenancy.unitId)}
          units={editPart.units} property={editPart.property} settings={settings}
          onChanged={() => { void reload().catch(() => {}); loadInfo(editPart.id); onStockChanged?.() }} onClose={() => setEditing(null)} />
      )}
    </>
  )
}
