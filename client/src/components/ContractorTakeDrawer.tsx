// „Mehrere übernehmen …“ (#1277): die Namen aus Arbeiten, Schäden und Rechnungen auf einmal ins Verzeichnis, mit der Anschrift
// aus ihren E-Rechnungen. Dasselbe Fenster ergänzt fehlende Anschriften im Verzeichnis. Gespeichert wird erst mit „Speichern“, in einem Schritt,
// und nur, was angekreuzt ist. Logik in contractorTake.ts.
import { useMemo, useState } from 'react'
import type { ContractorBatchResult } from '../../../shared/contractors.ts'
import type { ContractorList } from '../../../shared/types.ts'
import { api, ApiError, errorText } from '../api'
import { addressesOf, addressIn, addressRows, chosenText, doubtNote, doubtText, fillTargets, isDoubtful, plainKeys, SOURCE_TEXT, sourceText, type RowAddress, takeBody, takeRows, takeState, toggleAll, UNDO_TEXT } from '../contractorTake'
import { useInvoiceAddresses } from '../useInvoiceAddresses'
import { useSaving } from '../useSaving'
import AddressAiReader from './AddressAiReader'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import { SelectAllRow } from './InboxBulk'
import { NoticeBox } from './Notice'
import Table from './Table'

export default function ContractorTakeDrawer({ mode, list, onSaved, onClose, onStale, onOpenAiSettings }: {
  // `names`: „Mehrere übernehmen …“; `addresses`: „Anschriften ergänzen …“ bei denen, die schon im Verzeichnis stehen
  mode: 'names' | 'addresses'
  list: ContractorList
  onSaved: () => void
  onClose: () => void
  // Der Bestand ist inzwischen ein anderer: neu laden, das Fenster bleibt offen
  onStale: () => void
  onOpenAiSettings?: () => void
}) {
  const { state, retry, reload, invoices, fromPdf, pending } = useInvoiceAddresses()
  const rows = useMemo(() => (mode === 'names' ? takeRows(list) : addressRows(list, invoices)), [mode, list, invoices])
  const [fromAi, setFromAi] = useState<Record<string, RowAddress>>({})
  const [aiNotes, setAiNotes] = useState<Record<string, string>>({})
  const [aiBusy, setAiBusy] = useState(false)
  const found = useMemo(() => addressesOf(invoices, fromPdf, fromAi), [invoices, fromPdf, fromAi])
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [targets, setTargets] = useState<Record<string, string>>({})
  // Nach dem Nachladen zählt nur, was es noch gibt
  const chosen = useMemo(() => new Set(rows.filter((r) => picked.has(r.key)).map((r) => r.key)), [rows, picked])
  const address = (key: string) => addressIn(key, typed, found)
  const plain = plainKeys(rows, address)
  const errors = useFormError<string>()
  const saving = useSaving()
  const toast = useToast()
  const toggle = (key: string) => setPicked((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next })
  // Das Lesen vieler PDFs hält das Speichern nicht auf: Gespeichert wird, was gerade zu sehen ist
  const reading = state.phase === 'loading' || pending > 0
  const blocked = saving.busy || aiBusy
  const receipts = new Map(invoices.flatMap((i) => (i.receipt ? [[i.key, i.receipt] as const] : [])))
  const unread = reading ? [] : rows.flatMap((r) => { const receipt = receipts.get(r.key); return receipt && address(r.key).trim() === '' ? [{ key: r.key, name: r.name, ...receipt }] : [] })

  // Kein Dienstleister ohne Anschrift hat eine Rechnung: nichts anzukreuzen, nichts zu speichern
  const nothing = rows.length === 0 && state.phase === 'ready'

  async function submit() {
    if (nothing) return
    if (aiBusy) return
    const result = takeBody(rows, chosen, address, targets)
    if ('problems' in result) { errors.show(result.problems.join(' ')); return }
    try {
      const done = await api<ContractorBatchResult>('/api/contractors/batch', { method: 'POST', body: JSON.stringify(result.body) })
      toast(`${done.sentence} ${UNDO_TEXT}`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) { onStale(); void reload().catch(() => undefined) }
    }
  }

  return (
    <Drawer open title={mode === 'names' ? 'Mehrere übernehmen' : 'Anschriften ergänzen'} width={860} onClose={onClose} value={{ chosen: [...chosen].sort(), typed, targets }} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={nothing ? null : <button type="button" className="btn" disabled={blocked} aria-describedby={aiBusy ? 'contractor-take-why' : undefined} onClick={() => void saving.run(submit)}>Speichern</button>}>
      {!nothing && <p>
        {mode === 'names' ? 'Kreuzen Sie an, wen Sie ins Verzeichnis übernehmen möchten.' : 'Diese Dienstleister haben noch keine Anschrift. Kreuzen Sie an, bei wem Sie eine ergänzen möchten.'}{' '}
        Mietfuchs schlägt Anschriften aus E-Rechnungen vor; bitte prüfen Sie sie. Was im Verzeichnis schon eingetragen ist, bleibt, wie es ist.
      </p>}
      {reading && <p className="muted" role="status">{`Mietfuchs sucht Anschriften in E-Rechnungen${pending > 0 ? `, noch ${pending.toLocaleString('de-DE')}` : ''} … Sie müssen darauf nicht warten: Gespeichert wird, was gerade dasteht${mode === 'names' ? '; was fehlt, holen Sie später mit „Anschriften ergänzen …“ nach' : ''}.`}</p>}
      {aiBusy && <p id="contractor-take-why" className="muted" role="status">Speichern können Sie, sobald die KI fertig ist oder Sie das Lesen abbrechen.</p>}
      {state.phase === 'failed' && <NoticeBox level="warning" title="Anschriften nicht geladen" action={state.message} fix={{ label: 'Erneut versuchen', onClick: retry }} />}
      {nothing && <p>Zu keinem Dienstleister ohne Anschrift gibt es eine Rechnung in Mietfuchs. Tragen Sie die Anschrift mit „✎ Bearbeiten“ ein.</p>}
      {rows.length > 0 && (
        <div className="stack">
          <SelectAllRow count={plain.length} state={takeState(plain, chosen)} onToggle={() => setPicked(toggleAll(plain, chosen))} note={doubtNote(rows)} selected={chosen.size} countText={chosenText} disabled={saving.busy} />
          <Table className="stacked" aria-label={mode === 'names' ? 'Namen zum Übernehmen' : 'Dienstleister ohne Anschrift'}>
            <thead><tr><th>Name</th><th>Steht an</th><th>Anschrift</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const suggestion = found.get(r.key)
                const options = address(r.key).trim() === '' ? [] : fillTargets(r)
                return (
                  <tr key={r.key}>
                    <td data-label="Name">
                      <label className="flex gap-2 items-center"><input type="checkbox" checked={chosen.has(r.key)} onChange={() => toggle(r.key)} /> {r.name}</label>
                      {isDoubtful(r) && <p className="m-0"><span className="badge amber">möglicher Doppeleintrag</span> <span className="muted">{doubtText(r, options.find((c) => c.id === targets[r.key]) ?? null)}</span></p>}
                      {options.length > 0 && (
                        <select className="w-full max-w-sm" aria-label={`Was mit „${r.name}“ geschehen soll`} value={options.some((c) => c.id === targets[r.key]) ? targets[r.key] : ''} onChange={(e) => setTargets((now) => ({ ...now, [r.key]: e.target.value }))}>
                          <option value="">Zusätzlich anlegen</option>
                          {options.map((c) => <option key={c.id} value={c.id}>{`Nur die Anschrift bei „${c.name}“ ergänzen`}</option>)}
                        </select>
                      )}
                    </td>
                    <td data-label="Steht an">{SOURCE_TEXT[r.source]}</td>
                    <td data-label="Anschrift">
                      <input className="w-full" aria-label={`Anschrift von ${r.name}`} value={address(r.key)} placeholder="Straße 1, 12345 Ort" onChange={(e) => setTyped((now) => ({ ...now, [r.key]: e.target.value }))} />
                      {suggestion && address(r.key) === suggestion.address && (
                        <p className="muted m-0">
                          {sourceText(r.name, suggestion)}{' '}
                          <a href={`/uploads/${encodeURIComponent(suggestion.file)}`} target="_blank" rel="noopener">Rechnung öffnen<span className="sr-only">{`: ${r.name}`}</span></a>
                        </p>
                      )}
                      {!suggestion && aiNotes[r.key] && <p className="muted m-0">{aiNotes[r.key]}</p>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
          <p className="muted" role="status">{chosenText(chosen.size)}.</p>
          {(unread.length > 0 || aiBusy) && (
            <AddressAiReader onOpenAiSettings={onOpenAiSettings} targets={unread.filter((u) => chosen.has(u.key))} disabled={saving.busy} onBusy={setAiBusy} onFound={(key, result) => {
              if (typeof result === 'string') { setAiNotes((now) => ({ ...now, [key]: result })); return }
              const { issuer, image, ...rest } = result
              setFromAi((now) => ({ ...now, [key]: { ...rest, other: null, ai: { issuer, image } } }))
              // Ein geleertes Feld gilt als leer, sonst bliebe der Vorschlag unsichtbar. Was inzwischen eingetippt ist, bleibt
              setTyped((now) => {
                const { [key]: before, ...others } = now
                return (before ?? '').trim() === '' ? others : now
              })
            }} />
          )}
        </div>
      )}
    </Drawer>
  )
}
