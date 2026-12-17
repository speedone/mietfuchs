// Bestätigung nach einem Lauf, der viele Zeilen auf einmal anlegt, mit „Rückgängig …“ für genau diesen Lauf (#1004,
// zuerst „Monate als bezahlt erfassen“). Vorschau, Rückfrage und Rücksprung wie im Verlauf; kam seitdem etwas dazu,
// nennt die Zeile den Weg über den Verlauf (`undoRunRefusal`), statt mehr zurückzunehmen als diesen Lauf.
import { useState } from 'react'
import { api, errorText } from '../api'
import { useConfirm, useToast } from './feedback'
import { revertedMessage, revertQuestion, undoRunRefusal, type RevertPreview, type SnapshotPreview } from '../journalRevert'

export type UndoableRun = { groupId: number, text: string }

export default function UndoRun({ run, onUndone, onClose }: { run: UndoableRun, onUndone: () => void | Promise<void>, onClose: () => void }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function undo() {
    setBusy(true)
    try {
      const preview = await api<RevertPreview | SnapshotPreview>(`/api/journal/${run.groupId}/revert/preview`, { method: 'POST', body: JSON.stringify({ mode: 'including' }) })
      const refused = undoRunRefusal(preview, run.groupId)
      if (refused !== null || preview.kind !== 'journal') {
        setRefusal(refused)
        return
      }
      const question = revertQuestion(preview)
      const ok = await confirm({
        title: question.title, confirmLabel: question.confirmLabel, danger: true,
        message: <>{[question.intro, ...question.notes].map((n) => <p key={n}>{n}</p>)}</>,
      })
      if (!ok) return
      await api(`/api/journal/${run.groupId}/revert`, { method: 'POST', body: JSON.stringify({ mode: 'including', token: preview.token }) })
      toast(revertedMessage(preview), 'ok')
      await onUndone()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ok no-print" role="status">
      {run.text}{' '}
      <button type="button" className="btn small secondary" disabled={busy} onClick={() => void undo()}>Rückgängig …</button>{' '}
      <button type="button" className="btn small ghost" onClick={onClose}>Schließen</button>
      {refusal !== null && <p className="m-0">{refusal}</p>}
    </div>
  )
}
