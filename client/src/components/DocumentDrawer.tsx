// Das Seitenfenster „Dokument anlegen“ (#802, Entwurf 10.5): Datei (oder Notiz), Art, Datum, Bezug, Titel, „Aufbewahren
// bis“ und der Haken fürs Steuer-ZIP. Logik in documentForm.ts; gespeichert wird über `POST /api/documents`, der Aufrufer
// lädt danach neu. Mit `doc` dasselbe Fenster zum Bearbeiten (Durchsicht S5, Entwurf 12.2): ohne Datei, `PUT` mit dem
// Stand, den das Fenster beim Öffnen gesehen hat (`ifUnchanged`); unter Sperre nur Bezug, Haken und Aufbewahrung.
// Was hier abgelegt wird, ist nie ein Beleg (#765 Punkt 5): Heißt die Datei wie eine Rechnung, sagt es ein Satz mit
// Sprung in den Eingang. Mehrere Dateien (Auswahl oder Ziehen) ergeben je Datei ein Dokument mit gemeinsamer Art und
// gemeinsamem Bezug, der Reihe nach abgelegt; scheitert eine, bleiben nur die gescheiterten ausgewählt (documentBatch.ts).
// Das Datum kommt aus dem Ort (Tag der Arbeit, „bemerkt am“ des Schadens), sonst aus dem Dateinamen, sonst heute.
import { useRef, useState, type DragEvent } from 'react'
import { api, errorText } from '../api'
import {
  DOCUMENT_STALE_FIELDS, documentEditBody, documentFormBody, editKindOptions, emptyDocumentForm, formFromDocument, invoiceHint, lockText,
  newDocumentKindOptions, subjectBody, subjectFields, subjectOf, subjectsWith, withKind, withPermanent, type DocumentField, type SubjectOption,
} from '../documentForm'
import { batchOutcomeText, documentBatch, mixedKindHint, withFiles, type BatchOrigin } from '../documentBatch'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText } from '../staleRecord'
import type { DocumentKind, StoredDocument } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'
import type { DocumentPlace } from '../unterlagenView'

export default function DocumentDrawer({ propertyId: givenPropertyId, subjects: offered, subject: initialSubject, kind: presetKind = '', date: contextDate = null, doc, today = localToday(), onSaved, onClose, onToInbox, onStale, onPartlySaved, place: givenPlace, places, files: dropped, onDelete, deleteReason = null }: {
  propertyId: string | null
  // Die Art beim Ablegen, die der Ort nahelegt (`documentKindFor`); leer heißt zu wählen. Ein Bild wird ohnehin Foto.
  kind?: DocumentKind | ''
  // Der Tag, den der Ort nahelegt (`contextDateOf`): an einer Arbeit ihr Tag, an einem Schaden „bemerkt am“.
  date?: string | null
  // Die wählbaren Bezüge (`subjectOptions`); der gewählte steht immer darin.
  subjects: readonly SubjectOption[]
  subject: string
  // Das gespeicherte Dokument zum Bearbeiten; ohne wird abgelegt.
  doc?: StoredDocument
  // „Löschen …“ im Fuß (#991: gelöscht wird im Fenster, nicht in der Zeile). Fragt selbst, ergibt false bei „Abbrechen“
  // und wirft bei einer Ablehnung; die steht dann in der Sammelmeldung. `deleteReason`: warum gerade nicht (Sperre).
  onDelete?: () => Promise<boolean>
  deleteReason?: string | null
  today?: string
  // Nach einer Ablehnung wegen eines inzwischen geänderten Stands: Die Seite lädt ihre Liste neu.
  onStale?: () => void
  onSaved: (doc: StoredDocument) => void
  onClose: () => void
  // Sprung in den Eingang, für den Satz zur Rechnung; ohne bleibt es beim Satz.
  onToInbox?: () => void
  // Ein Teil der Dateien ist abgelegt, ein anderer nicht: Die Liste lädt neu, das Fenster bleibt mit den übrigen offen.
  onPartlySaved?: () => void
  // Ablegen in genau diesen Ordner (Seite Unterlagen, Entwurf 5.3): statt der Auswahl „Bezug“ der Pfad; `fields` sind
  // Bezug und gegebenenfalls `folderId` (unterlagenView.ts `documentPlaceBody`).
  place?: { label: string; fields: Record<string, string> }
  // Ohne gewählten Ordner (Seite Unterlagen, #1004): die Plätze zur Wahl im Pflichtfeld „Ablage in“; der gewählte gilt
  // wie `place`, sein Objekt statt `propertyId`.
  places?: readonly DocumentPlace[]
  // Schon gewählte Dateien, etwa auf einen Ordner der Unterlagen gezogen
  files?: File[]
}) {
  const [form, setForm] = useState(() => (doc ? formFromDocument(doc) : dropped && dropped.length > 0 ? withFiles(emptyDocumentForm(today, presetKind, contextDate), dropped, today) : emptyDocumentForm(today, presetKind, contextDate)))
  const [subject, setSubject] = useState(() => (doc ? subjectOf(doc) : initialSubject))
  const [placeId, setPlaceId] = useState('')
  const chosenPlace = places?.find((p) => p.id === placeId) ?? null
  const place = givenPlace ?? chosenPlace ?? undefined
  const propertyId = chosenPlace ? chosenPlace.propertyId : givenPropertyId
  // Ohne Platz kein Ablegen: sonst landete das Dokument ohne Bezug beim Objekt der Seite
  const placeMissing = (): boolean => {
    if (!places || givenPlace || chosenPlace) return false
    errors.report([{ field: 'place', short: 'fehlt', text: 'Bitte wählen Sie, wo das Dokument abgelegt wird.' }])
    return true
  }
  // Der Stand beim Öffnen; die Liste lädt nach dem Speichern neu, gesehen ist dieser.
  const seen = useRef(doc)
  const subjects = doc ? subjectsWith(offered, doc) : offered
  const target = (): Record<string, string> => (place ? place.fields : subjectFields(subject))
  const lock = doc ? lockText(doc, today) : null
  const [files, setFiles] = useState<File[]>(dropped ?? [])
  // Nach einem Teilfehler der Zusammenhang der ursprünglichen Auswahl für den erneuten Versuch (Durchsicht S6, documentBatch.ts):
  // Art und Datum je Datei bleiben, was seitdem im Formular geändert wurde, gilt. Neu gewählte Dateien heben ihn auf.
  const [origin, setOrigin] = useState<BatchOrigin | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const errors = useFormError<DocumentField>()
  const saving = useSaving()
  const toast = useToast()
  const note = form.kind === 'notiz'
  const hint = files.map((f) => invoiceHint(form.kind, f.name)).find((h) => h !== null) ?? null
  const mixed = mixedKindHint(files)
  const choose = (chosen: File[]) => {
    if (chosen.length === 0) return
    setOrigin(null)
    setFiles(chosen)
    setForm(withFiles(form, chosen, today))
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    choose([...e.dataTransfer.files])
  }
  const kindOptions: readonly { value: DocumentKind | ''; label: string }[] = doc ? editKindOptions(doc.kind) : newDocumentKindOptions(form.kind)

  async function update(current: StoredDocument) {
    const result = documentEditBody(form)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    try {
      const saved = await api<StoredDocument>(withProperty(`/api/documents/${encodeURIComponent(current.id)}`, propertyId), {
        method: 'PUT', body: JSON.stringify({ ...result.body, ...subjectBody(subject), ...ifUnchanged(seen.current) }),
      })
      toast(note ? 'Notiz gespeichert.' : 'Dokument gespeichert.')
      onSaved(saved)
    } catch (e) {
      errors.show(staleText(e, seen.current, DOCUMENT_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
    }
  }

  async function submit() {
    if (doc) return update(doc)
    if (placeMissing()) return
    if (note) {
      const result = documentFormBody(form, false)
      if ('problems' in result) {
        errors.report(result.problems)
        return
      }
      try {
        const saved = await api<StoredDocument>(withProperty('/api/documents', propertyId), { method: 'POST', body: JSON.stringify({ ...result.body, ...target() }) })
        toast('Notiz angelegt.')
        onSaved(saved)
      } catch (e) {
        errors.show(errorText(e))
      }
      return
    }
    const batch = documentBatch(form, files, today, origin ?? undefined)
    if ('problems' in batch) {
      errors.report(batch.problems)
      return
    }
    // Der Reihe nach: Der Server nimmt je Aufruf eine Datei. Ein Fehler hält die übrigen nicht auf.
    let last: StoredDocument | null = null
    const failed: { file: File; error: string }[] = []
    for (const [i, entry] of batch.bodies.entries()) {
      const chosen = files[i]
      if (!chosen) continue
      const data = new FormData()
      for (const [k, v] of Object.entries({ ...entry.body, ...target() })) data.append(k, v)
      data.append('file', chosen)
      try {
        last = await api<StoredDocument>(withProperty('/api/documents', propertyId), { method: 'POST', body: data })
      } catch (e) {
        failed.push({ file: chosen, error: errorText(e) })
      }
    }
    const savedCount = batch.bodies.length - failed.length
    const text = batchOutcomeText(savedCount, failed.map((f) => ({ name: f.file.name, error: f.error })))
    if (failed.length === 0 && last) {
      toast(text)
      onSaved(last)
      return
    }
    setFiles(failed.map((f) => f.file))
    // Der erste Zusammenhang bleibt, auch wenn ein weiterer Versuch wieder teils scheitert
    setOrigin(origin ?? { files: files.map((f) => ({ name: f.name, type: f.type })), form })
    errors.show(text)
    if (savedCount > 0) onPartlySaved?.()
  }

  return (
    <Drawer open title={`${note ? 'Notiz' : 'Dokument'} ${doc ? 'bearbeiten' : 'anlegen'}`} width={520} onClose={onClose}
      value={{ form, subject, placeId, files: files.map((f) => f.name) }} busy={saving.busy} errors={errors}
      onSubmit={() => void saving.run(submit)}
      remove={doc && onDelete ? { reason: deleteReason, onRemove: () => void onDelete().catch((e: unknown) => errors.show(errorText(e))) } : undefined}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{doc ? 'Speichern' : 'Anlegen'}</button>}>
      <div className="field-group">
        {lock && <p className="m-0"><span aria-hidden="true">🔒 </span>{lock}. Art, Datum und Titel bleiben deshalb, wie sie sind.</p>}
        <Field label="Art" required {...errors.field('kind')}>
          <select value={form.kind} disabled={lock !== null} onChange={(e) => {
            const kind = kindOptions.find((o) => o.value === e.target.value)?.value
            if (kind) setForm(doc ? { ...form, kind } : withKind(form, kind))
          }}>
            {kindOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {!note && !doc && (
          <div onDragOver={(e) => { e.preventDefault(); setDragOver(true) }} onDragLeave={() => setDragOver(false)} onDrop={drop}
            className={dragOver ? 'outline-2 outline-dashed outline-accent' : undefined}>
            <Field label="Datei" required {...errors.field('file')} hint="Eine oder mehrere Dateien, auch per Ziehen hierher: PDF, Bild, Office-Dokument oder Text, je bis 25 MB. Jede Datei wird ein eigenes Dokument; sie liegt danach im Datenordner unter „dokumente“ und kommt mit ins Backup.">
              <input type="file" multiple aria-label="Datei" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = '' }} />
            </Field>
            {files.length > 0 && (
              <ul aria-label="Ausgewählte Dateien" className="m-0">
                {files.map((f, i) => <li key={`${i}:${f.name}`}>{f.name}</li>)}
              </ul>
            )}
          </div>
        )}
        {mixed && <p className="muted m-0">{mixed}</p>}
        {hint && (
          <p className="muted m-0">
            {hint}{' '}
            {onToInbox && <button type="button" className="btn small ghost" onClick={onToInbox}>Zum Eingang</button>}
          </p>
        )}
        <Field label="Datum" required {...errors.field('date')} hint={files.length > 1 && !form.dateTouched && !form.contextDate ? 'Steht im Namen einer Datei ein Datum, gilt es für diese Datei; sonst dieses.' : 'Das Datum des Dokuments, etwa der Tag der Unterschrift.'}>
          <input type="date" value={form.date} disabled={lock !== null} onChange={(e) => setForm({ ...form, date: e.target.value, dateTouched: true })} />
        </Field>
        {places && !givenPlace && !doc
          ? (
            <Field label="Ablage in" required {...errors.field('place')} hint="Ein Mietvertrag gehört zum Mietverhältnis, ein Protokoll zur Wohnung: Dort findet es die Akte.">
              <select value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
                <option value="">Bitte wählen …</option>
                {places.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
          )
          : place && !doc
          ? <p className="m-0"><span className="muted">Ablage in: </span>{place.label}</p>
          : (
            <Field label="Bezug">
              <select value={subject} onChange={(e) => {
                const chosen = subjects.find((s) => s.value === e.target.value)?.value
                if (chosen) setSubject(chosen)
              }}>
                {subjects.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </Field>
          )}
        {files.length > 1
          ? <p className="muted m-0">Jedes Dokument bekommt den Namen seiner Datei als Titel; ändern lässt er sich danach mit „✎ Bearbeiten“.</p>
          : (
            <Field label="Titel" required={doc !== undefined} {...errors.field('title')} hint={doc ? undefined : note ? 'Leer heißt „Notiz“.' : 'Leer heißt der Name der Datei.'}>
              <input value={form.title} disabled={lock !== null} onChange={(e) => setForm({ ...form, title: e.target.value, titleTouched: true })} />
            </Field>
          )}
        {note && (
          <Field label="Text" required {...errors.field('text')} hint="Bis 4.000 Zeichen. Notieren Sie nur, was Sie für die Vermietung brauchen; die Notiz enthält Angaben über Ihre Mieter.">
            <textarea rows={6} value={form.text} disabled={lock !== null} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </Field>
        )}
        <Field label="Aufbewahren bis" {...errors.field('retainUntil')} hint="Bis dahin fragt Mietfuchs vor dem Löschen eigens nach. Leer heißt ohne.">
          <input type="date" value={form.retainUntil} onChange={(e) => setForm({ ...form, retainUntil: e.target.value })} />
        </Field>
        <label className="checkline">
          <input type="checkbox" checked={form.permanent} onChange={(e) => setForm(withPermanent(form, e.target.checked))} />
          {' '}Gilt dauerhaft
        </label>
        {form.permanent && (
          <Field label="Gilt bis" {...errors.field('validUntil')} hint="Leer heißt ohne Ende. Ein Mietvertrag gilt ohnehin bis zum Ende des Mietverhältnisses. Dauerunterlagen stehen in jedem Jahr, in dem sie gelten, in „Belege für die Steuer“ und in der Sicht „Nach Jahr“ der Unterlagen.">
            <input type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
          </Field>
        )}
        <label className="checkline">
          <input type="checkbox" checked={form.inTaxZip} onChange={(e) => setForm({ ...form, inTaxZip: e.target.checked, inTaxZipTouched: true })} />
          {' '}In „Belege für die Steuer“ mitnehmen
        </label>
      </div>
    </Drawer>
  )
}
