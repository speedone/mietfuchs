// „Mehrere übernehmen …“ (#1277): die Namen aus Arbeiten, Schäden und Rechnungen auf einmal ins Verzeichnis. Gespeichert wird
// erst mit „Speichern“, in einem Schritt. Logik in contractorTake.ts.
import { useMemo, useState } from 'react'
import type { ContractorBatchResult } from '../../../shared/contractors.ts'
import type { ContractorList } from '../../../shared/types.ts'
import { api, ApiError, errorText } from '../api'
import { chosenText, doubtNote, doubtText, isDoubtful, SOURCE_TEXT, takeBody, takeRows, takeState, toggleAll, UNDO_TEXT } from '../contractorTake'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import { SelectAllRow } from './InboxBulk'
import Table from './Table'

export default function ContractorTakeDrawer({ list, onSaved, onClose, onStale }: {
  list: ContractorList
  onSaved: () => void
  onClose: () => void
  // Der Bestand ist inzwischen ein anderer: neu laden, das Fenster bleibt offen
  onStale: () => void
}) {
  const rows = useMemo(() => takeRows(list), [list])
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  // Nach dem Nachladen zählt nur, was es noch gibt
  const chosen = useMemo(() => new Set(rows.filter((r) => picked.has(r.key)).map((r) => r.key)), [rows, picked])
  const errors = useFormError<string>()
  const saving = useSaving()
  const toast = useToast()
  const toggle = (key: string) => setPicked((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next })

  async function submit() {
    if (chosen.size === 0) { errors.show('Bitte kreuzen Sie mindestens einen Namen an.'); return }
    try {
      const done = await api<ContractorBatchResult>('/api/contractors/batch', { method: 'POST', body: JSON.stringify(takeBody(rows, chosen)) })
      toast(`${done.sentence} ${UNDO_TEXT}`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) onStale()
    }
  }

  return (
    <Drawer open title="Mehrere übernehmen" width={720} onClose={onClose} value={[...chosen].sort()} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <p>Kreuzen Sie an, wen Sie ins Verzeichnis übernehmen möchten. Telefon und weitere Angaben ergänzen Sie danach am Dienstleister.</p>
      <SelectAllRow count={rows.filter((r) => !isDoubtful(r)).length} state={takeState(rows, chosen)} onToggle={() => setPicked(toggleAll(rows, chosen))} note={doubtNote(rows)} selected={chosen.size} countText={chosenText} disabled={saving.busy} />
      <Table className="stacked" aria-label="Namen zum Übernehmen">
        <thead><tr><th>Name</th><th>Steht an</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td data-label="Name">
                <label className="row center"><input type="checkbox" checked={chosen.has(r.key)} onChange={() => toggle(r.key)} /> {r.name}</label>
                {isDoubtful(r) && <p className="m-0"><span className="badge amber">möglicher Doppeleintrag</span> <span className="muted">{doubtText(r)}</span></p>}
              </td>
              <td data-label="Steht an">{SOURCE_TEXT[r.source]}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="muted" role="status">{chosenText(chosen.size)}.</p>
    </Drawer>
  )
}
