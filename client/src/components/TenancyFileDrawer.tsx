// Die Akte eines Mietverhältnisses (#192, #802, #1168): alles zu einem Mieter an einem Ort. Oben, was offen ist, dann
// Eckdaten, Kaution, Notiz, Verlauf und Dokumente. Sie zeigt nur; bearbeitet wird im gewohnten Fenster, zu dem jede Zeile
// führt. Das Fenster lädt alles selbst, damit es von jeder Seite und für jedes Objekt gleich aussieht (tenancyFileContext.tsx).
import { useCallback, useId, useState } from 'react'
import { api, fmtDate } from '../api'
import { depositStateText } from '../depositForm'
import { documentKindFor, subjectOptions } from '../documentForm'
import { localToday } from '../periodForm'
import { useOptionalProperty, withProperty } from '../property'
import { INCOMPLETE_ANSWER, loadStanding } from '../standingLoad'
import { fileFacts, fileHistory, fileOpenItems, fileRentNote, type FileJump, type TenancyFileInput } from '../tenancyFile'
import type { TenancyFileTarget } from '../tenancyFileContext'
import { tenancyUnitWord } from '../tenancyModel'
import { depositState } from '../../../shared/deposit.ts'
import type { Damage, RentIncrease, StoredDocument, WorkEntry } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import { isFresh, useLoad } from '../useLoad'
import DocumentDrawer from './DocumentDrawer'
import DocumentList from './DocumentList'
import Drawer from './Drawer'
import { CardHeader } from './Card'
import DisclosureButton from './DisclosureButton'
import LoadGate from './LoadGate'

const HISTORY_SHOWN = 8

export default function TenancyFileDrawer({ tenancyId, propertyId, name, onJump, onClose }: TenancyFileTarget & {
  onJump: (jump: FileJump) => void
  onClose: () => void
}) {
  const property = useOptionalProperty()?.properties.find((p) => p.id === propertyId) ?? null
  const today = localToday()
  const [base, setBase] = useState<{ tenancy: Tenancy; units: Unit[] } | null>(null)
  const [data, setData] = useState<Omit<TenancyFileInput, 'tenancy' | 'property'> | null>(null)
  const [docs, setDocs] = useState<StoredDocument[]>([])
  const [adding, setAdding] = useState(false)
  const [whole, setWhole] = useState(false)
  const historyId = useId()
  // Drei Teile je für sich: Scheitert der Stand, bleiben Notiz und Dokumente erreichbar.
  const loadBase = useCallback(async (signal: AbortSignal) => {
    const [tenancies, units] = await Promise.all([
      api<Tenancy[]>(withProperty('/api/tenancies', propertyId), { signal }), api<Unit[]>(withProperty('/api/units', propertyId), { signal }),
    ])
    const tenancy = tenancies.find((t) => t.id === tenancyId)
    if (!tenancy) throw new Error('Dieses Mietverhältnis gibt es nicht mehr.')
    if (!signal.aborted) setBase({ tenancy, units })
  }, [tenancyId, propertyId])
  const loadData = useCallback(async (signal: AbortSignal) => {
    const [standing, increases, damages, works] = await Promise.all([
      loadStanding(tenancyId, propertyId, today, signal),
      api<RentIncrease[]>(withProperty(`/api/tenancies/${encodeURIComponent(tenancyId)}/rent-increases`, propertyId), { signal }), api<Damage[]>(withProperty('/api/damages', propertyId), { signal }),
      api<WorkEntry[]>(withProperty('/api/works', propertyId), { signal }),
    ])
    if (![increases, damages, works].every((x) => Array.isArray(x))) throw new Error(INCOMPLETE_ANSWER)
    if (!signal.aborted) setData({ ...standing, increases, damages, works })
  }, [tenancyId, propertyId, today])
  const loadDocs = useCallback(async (signal: AbortSignal) => {
    const all = await api<StoredDocument[]>(withProperty(`/api/documents?tenancy=${encodeURIComponent(tenancyId)}`, propertyId), { signal })
    if (!signal.aborted) setDocs(all)
  }, [tenancyId, propertyId])
  const baseLoad = useLoad(loadBase)
  const dataLoad = useLoad(loadData)
  const docLoad = useLoad(loadDocs)

  const tenancy = base?.tenancy
  const unit = base?.units.find((u) => u.id === tenancy?.unitId)
  const noun = base && tenancy ? tenancyUnitWord(base.units, tenancy.unitId, tenancy.start, today).noun : 'Wohnung'
  const place = [property?.name, unit ? `${noun} ${unit.name}` : undefined].filter((x): x is string => !!x)
  const subjects = tenancy ? subjectOptions(property?.name ?? '', unit ? [unit] : [], [tenancy]) : []
  const input: TenancyFileInput | null = tenancy && data ? { tenancy, property, ...data } : null
  const open = input ? fileOpenItems(input) : []
  const rentNote = input ? fileRentNote(input) : null
  const history = input ? fileHistory(input) : []
  const shown = whole ? history : history.slice(0, HISTORY_SHOWN)
  const tenant = tenancy?.tenantName ?? name
  // Nach dem Auszug das letzte Jahr mit einem Mietkonto dieses Mieters
  const ledgerYear = Number((tenancy?.end != null && tenancy.end < today ? tenancy.end : today).slice(0, 4))

  return (
    <Drawer open title={`Akte: ${tenant}`} subtitle={place.length > 0 ? place.join(' › ') : undefined} width={680} cancelLabel="Schließen" onClose={onClose} value={adding}>
      <LoadGate state={baseLoad.state} retry={baseLoad.retry} what="das Mietverhältnis">
        {tenancy && (
          <div className="stack">
            <LoadGate state={dataLoad.state} retry={dataLoad.retry} what="den Stand des Mietverhältnisses">
              {input && (
                <div className="stack">
                  <section aria-label="Was ist offen?" className="field-group">
                    <CardHeader level={3} title="Was ist offen?" aside={<span className="muted">{`Stand heute, ${fmtDate(input.view.reminder.asOf)}`}</span>} />
                    {open.length === 0
                      ? <p>{rentNote === null ? 'Nichts offen.' : 'Sonst ist nichts offen.'}</p>
                      : (
                        <ul className="flex list-none flex-col gap-2 p-0">
                          {open.map((o) => (
                            <li key={o.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="min-w-0 flex-1 basis-64"><strong>{o.title}</strong>: <span className={o.tone === 'red' ? 'text-red' : undefined}>{o.text}</span></span>
                              <button type="button" className="btn small secondary" onClick={() => onJump(o.jump)}>{o.jump.label}<span className="sr-only">{`: ${o.title}`}</span></button>
                            </li>
                          ))}
                        </ul>
                      )}
                    {rentNote !== null && <p className="muted">{rentNote}</p>}
                  </section>
                </div>
              )}
            </LoadGate>
            <section aria-label="Eckdaten" className="field-group">
              <CardHeader level={3} title="Eckdaten" aside={<button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'stammdaten', focus: { kind: 'tenancy', id: tenancyId } })}>✎ Bearbeiten<span className="sr-only">: Mietverhältnis</span></button>} />
              <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                {fileFacts(tenancy, today).map((f) => (
                  <div key={f.label}>
                    <dt className="text-xs text-muted">{f.label}</dt>
                    <dd className="m-0 wrap-anywhere">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {data && (
              <section aria-label="Kaution" className="field-group">
                <CardHeader level={3} title="Kaution" aside={<button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'stammdaten', focus: { kind: 'deposit', tenancyId } })}>Kaution führen</button>} />
                <p>{depositStateText(depositState(tenancy, data.deposits.filter((e) => e.tenancyId === tenancyId)), tenancy)}</p>
              </section>
            )}
            {(tenancy.notes ?? '').trim() !== '' && (
              <section aria-label="Notiz" className="field-group">
                <CardHeader level={3} title="Notiz" aside={<button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'stammdaten', focus: { kind: 'tenancyNote', tenancyId } })}>✎ Bearbeiten<span className="sr-only">: Notiz</span></button>} />
                <p className="whitespace-pre-wrap">{tenancy.notes}</p>
              </section>
            )}
            {input && (
              <section aria-label="Verlauf" className="field-group">
                <CardHeader level={3} title="Verlauf" aside={<button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'mietkonto:zahlungen', focus: { kind: 'rentLedger', id: tenancyId }, year: ledgerYear })}>Mietkonto öffnen</button>} />
                <p className="muted">Die einzelnen Mietzahlungen stehen im Mietkonto.</p>
                <ul id={historyId} className="flex list-none flex-col gap-2 p-0">
                  {shown.map((e) => (
                    <li key={e.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="muted nowrap w-24">{fmtDate(e.date)}</span>
                      <span className="min-w-0 flex-1 basis-48">{e.text}</span>
                      {e.jump && <button type="button" className="btn small ghost" onClick={() => { if (e.jump) onJump(e.jump) }}>Öffnen<span className="sr-only">{`: ${e.text} vom ${fmtDate(e.date)}`}</span></button>}
                    </li>
                  ))}
                </ul>
                {history.length > HISTORY_SHOWN && (
                  <div><DisclosureButton open={whole} controls={historyId} className="btn small ghost" closedLabel={`Alle ${history.length} Einträge zeigen`} openLabel="Weniger zeigen" onToggle={() => setWhole(!whole)} /></div>
                )}
              </section>
            )}
            <section aria-label="Dokumente" className="field-group">
              <CardHeader level={3} title={`Dokumente (${docs.length})`} aside={<button type="button" className="btn small secondary" onClick={() => setAdding(true)}>+ Dokument anlegen</button>} />
              <LoadGate state={docLoad.state} retry={docLoad.retry} what="die Dokumente">
                {docs.length === 0
                  ? <p className="muted">Noch keine Dokumente zu diesem Mietverhältnis, etwa Mietvertrag, Übergabeprotokoll oder Schriftwechsel.</p>
                  : <DocumentList docs={docs} today={today} propertyId={propertyId} subjects={subjects} onChanged={() => void docLoad.reload()} label={`Dokumente von ${tenant}`} />}
              </LoadGate>
            </section>
          </div>
        )}
      </LoadGate>
      {adding && (
        <DocumentDrawer propertyId={propertyId} subjects={subjects} subject={`t:${tenancyId}`}
          kind={documentKindFor(`t:${tenancyId}`, { contractFiled: isFresh(docLoad.state) ? docs.some((d) => d.kind === 'mietvertrag' && d.tenancyId === tenancyId) : undefined })}
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void docLoad.reload() }} />
      )}
    </Drawer>
  )
}
