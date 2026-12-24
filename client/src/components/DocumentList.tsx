// Die Liste abgelegter Dokumente (#802, Entwurf 10.5), in der Akte eines Mietverhältnisses.
// Ein gesperrtes Dokument trägt ein Schloss mit Satz und kein „Löschen“; Löschen fragt immer, bei einer Aufbewahrung mit
// ihrem Datum, und schickt dann `confirm=1`. „Bearbeiten“ öffnet das Seitenfenster des Dokuments (Durchsicht S5).
import { useState } from 'react'
import { api, fmtDate } from '../api'
import { documentDeleteQuestion, documentFileUrl, documentKindLabel, lockText, sortedDocuments, type SubjectOption } from '../documentForm'
import { withProperty } from '../property'
import type { StoredDocument } from '../../../shared/types.ts'
import { isFiledLetter } from '../../../shared/freeLetter.ts'
import FiledLetterDrawer from './FiledLetterDrawer'
import DocumentDrawer from './DocumentDrawer'
import { useConfirm, useToast } from './feedback'
import Table from './Table'

export default function DocumentList({ docs, today, propertyId, subjects, onChanged, subjectNote, label = 'Dokumente' }: {
  docs: readonly StoredDocument[]
  // Die wählbaren Bezüge beim Bearbeiten (`subjectOptions`).
  subjects: readonly SubjectOption[]
  today: string
  propertyId: string | null
  onChanged: () => void
  // Ein Zusatz zum Bezug, etwa das Mietende (Entwurf 11.6); ohne Zusatz `null`.
  subjectNote?: (doc: StoredDocument) => string | null
  label?: string
}) {
  const confirm = useConfirm()
  const toast = useToast()
  const [letter, setLetter] = useState<StoredDocument | null>(null)
  const [editing, setEditing] = useState<StoredDocument | null>(null)

  // Gelöscht wird im Fenster „Dokument bearbeiten“ (#991); eine Ablehnung zeigt das Fenster
  async function remove(doc: StoredDocument): Promise<boolean> {
    const ok = await confirm({ title: 'Dokument löschen?', message: documentDeleteQuestion(doc, today), confirmLabel: 'Löschen', danger: true })
    if (!ok) return false
    await api(withProperty(`/api/documents/${encodeURIComponent(doc.id)}?confirm=1`, propertyId), { method: 'DELETE' })
    setEditing(null)
    toast('Dokument gelöscht.')
    onChanged()
    return true
  }

  return (
    <>
    <Table aria-label={label} className="stacked">
      <thead>
        <tr><th>Datum</th><th>Art</th><th>Titel</th><th>Bezug</th><th><span className="sr-only">Aktionen</span></th></tr>
      </thead>
      <tbody>
        {sortedDocuments(docs).map((d) => {
          const lock = lockText(d, today)
          const extra = subjectNote?.(d) ?? null
          return (
            <tr key={d.id}>
              <td data-label="Datum">{fmtDate(d.date)}</td>
              <td data-label="Art">{documentKindLabel(d.kind)}</td>
              <td data-label="Titel">
                {d.file ? <a href={documentFileUrl(d.id)} target="_blank" rel="noopener">{d.title}</a> : d.title}
                {d.text && <p className="muted m-0 whitespace-pre-wrap">{d.text}</p>}
              </td>
              <td data-label="Bezug">{d.subjectLabel}{extra && <span className="muted">{` · ${extra}`}</span>}</td>
              <td>
                {isFiledLetter(d) && <button type="button" className="btn small secondary" onClick={() => setLetter(d)}>Brief öffnen<span className="sr-only">{`: ${d.title}`}</span></button>}{' '}
                <button className="btn small secondary" onClick={() => setEditing(d)}>✎ Bearbeiten<span className="sr-only">{`: ${d.title}`}</span></button>{' '}
                {lock && <span><span aria-hidden="true">🔒 </span>{lock}</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </Table>
    {letter && <FiledLetterDrawer key={letter.id} doc={letter} onClose={() => setLetter(null)} />}
    {editing && (
      <DocumentDrawer key={editing.id} propertyId={propertyId} subjects={subjects} subject="p" doc={editing} today={today}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} onStale={onChanged}
        onDelete={() => remove(editing)} deleteReason={lockText(editing, today)} />
    )}
    </>
  )
}
