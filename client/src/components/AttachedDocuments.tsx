// Die Dokumente einer Arbeit bzw. eines Schadens im jeweiligen Fenster (Praxisrunde B zu #801, #802): Liste mit Link zum
// Öffnen und „+ Dokument anlegen“, auch für mehrere Dateien auf einmal (DocumentDrawer). Die Liste holt der Baustein
// selbst (`GET /api/documents?work=` bzw. `?damage=`), die Seite lädt keine Dokumente. Bearbeiten und Löschen bleiben
// auf der Seite „Unterlagen“; hier wird nur gezeigt und abgelegt.
import { useCallback, useState } from 'react'
import { api, fmtDate } from '../api'
import { documentFileUrl, documentKindLabel, sortedDocuments, type SubjectOption } from '../documentForm'
import { withProperty } from '../property'
import { isFiledLetter } from '../../../shared/freeLetter.ts'
import type { DocumentKind, StoredDocument } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import { CardHeader } from './Card'
import DocumentDrawer from './DocumentDrawer'
import FiledLetterDrawer from './FiledLetterDrawer'
import LoadGate from './LoadGate'

export default function AttachedDocuments({ propertyId, subject, subjectLabel, kind = '', date, today }: {
  propertyId: string | null
  // `w:<Arbeit>` oder `d:<Schaden>`
  subject: string
  // Der Bezug in Worten für die Auswahl im Fenster „Dokument anlegen“
  subjectLabel: string
  // Die Art, die der Ort nahelegt (`documentKindFor`), und der Tag aus dem Kontext (`contextDateOf`)
  kind?: DocumentKind | ''
  date: string | null
  today: string
}) {
  const [docs, setDocs] = useState<StoredDocument[]>([])
  const [letter, setLetter] = useState<StoredDocument | null>(null)
  const [adding, setAdding] = useState(false)
  const query = `${subject.startsWith('w:') ? 'work' : 'damage'}=${encodeURIComponent(subject.slice(2))}`
  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const list = await api<StoredDocument[]>(withProperty(`/api/documents?${query}`, propertyId), { signal })
    if (signal.aborted) return
    setDocs(list)
  }, [query, propertyId])
  const { state, retry, reload } = useLoad(fetchAll)
  const subjects: SubjectOption[] = [{ value: subject, label: subjectLabel }]

  return (
    <section aria-label="Dokumente" className="field-group">
      <CardHeader level={3} title={`Dokumente (${docs.length})`} aside={<button type="button" className="btn small secondary" onClick={() => setAdding(true)}>+ Dokument anlegen</button>} />
      <LoadGate state={state} retry={retry} what="die Dokumente">
        {docs.length === 0
          ? <p className="muted m-0">Noch keine Fotos, Protokolle oder Schreiben. Mehrere Dateien lassen sich auf einmal ablegen.</p>
          : (
            <ul aria-label="Abgelegte Dokumente" className="m-0">
              {sortedDocuments(docs).map((d) => (
                <li key={d.id}>
                  {d.file ? <a href={documentFileUrl(d.id)} target="_blank" rel="noopener">{d.title}</a> : d.title}
                  <span className="muted">{` · ${documentKindLabel(d.kind)}, ${fmtDate(d.date)}`}</span>
                  {isFiledLetter(d) && <button type="button" className="btn small secondary ml-2" onClick={() => setLetter(d)}>Brief öffnen<span className="sr-only">{`: ${d.title}`}</span></button>}
                </li>
              ))}
            </ul>
          )}
      </LoadGate>
      {letter && <FiledLetterDrawer key={letter.id} doc={letter} onClose={() => setLetter(null)} />}
      {adding && (
        <DocumentDrawer propertyId={propertyId} subjects={subjects} subject={subject} kind={kind} date={date} today={today}
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload() }} onPartlySaved={() => void reload()} />
      )}
    </section>
  )
}
