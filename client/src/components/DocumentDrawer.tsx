// Das Seitenfenster „Dokument ablegen“ (#802, Entwurf 10.5): Datei (oder Notiz), Art, Datum, Bezug, Titel, „Aufbewahren
// bis“ und der Haken fürs Steuer-ZIP. Logik in documentForm.ts; gespeichert wird über `POST /api/documents`, der Aufrufer
// lädt danach neu. Mit `doc` dasselbe Fenster zum Bearbeiten (Durchsicht S5, Entwurf 12.2): ohne Datei, `PUT` mit dem
// Stand, den das Fenster beim Öffnen gesehen hat (`ifUnchanged`); unter Sperre nur Bezug, Haken und Aufbewahrung.
// Was hier abgelegt wird, ist nie ein Beleg (#765 Punkt 5): Heißt die Datei wie eine Rechnung, sagt es ein Satz mit
// Sprung in den Eingang.
import { useRef, useState } from 'react'
import { api, errorText } from '../api'
import {
  DOCUMENT_STALE_FIELDS, documentEditBody, documentFormBody, editKindOptions, emptyDocumentForm, formFromDocument, invoiceHint, lockText,
  newDocumentKindOptions, subjectBody, subjectFields, subjectOf, subjectsWith, withFile, withKind, type DocumentField, type SubjectOption,
} from '../documentForm'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText } from '../staleRecord'
import type { DocumentKind, StoredDocument } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'

export default function DocumentDrawer({ propertyId, subjects: offered, subject: initialSubject, kind: presetKind = '', doc, today = localToday(), onSaved, onClose, onToInbox, onStale }: {
  propertyId: string | null
  // Die Art beim Ablegen, die der Ort nahelegt (`documentKindFor`); leer heißt zu wählen. Ein Bild wird ohnehin Foto.
  kind?: DocumentKind | ''
  // Die wählbaren Bezüge (`subjectOptions`); der gewählte steht immer darin.
  subjects: readonly SubjectOption[]
  subject: string
  // Das gespeicherte Dokument zum Bearbeiten; ohne wird abgelegt.
  doc?: StoredDocument
  today?: string
  // Nach einer Ablehnung wegen eines inzwischen geänderten Stands: Die Seite lädt ihre Liste neu.
  onStale?: () => void
  onSaved: (doc: StoredDocument) => void
  onClose: () => void
  // Sprung in den Eingang der Seite Belege, für den Satz zur Rechnung; ohne bleibt es beim Satz.
  onToInbox?: () => void
}) {
  const [form, setForm] = useState(() => (doc ? formFromDocument(doc) : emptyDocumentForm(today, presetKind)))
  const [subject, setSubject] = useState(() => (doc ? subjectOf(doc) : initialSubject))
  // Der Stand beim Öffnen; die Liste lädt nach dem Speichern neu, gesehen ist dieser.
  const seen = useRef(doc)
  const subjects = doc ? subjectsWith(offered, doc) : offered
  const lock = doc ? lockText(doc, today) : null
  const [file, setFile] = useState<File | null>(null)
  const errors = useFormError<DocumentField>()
  const saving = useSaving()
  const toast = useToast()
  const note = form.kind === 'notiz'
  const hint = invoiceHint(form.kind, file?.name ?? null)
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
    const result = documentFormBody(form, file !== null)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    const fields: Record<string, string> = { ...result.body, ...subjectFields(subject) }
    try {
      let saved: StoredDocument
      if (!note && file) {
        const data = new FormData()
        for (const [k, v] of Object.entries(fields)) data.append(k, v)
        data.append('file', file)
        saved = await api<StoredDocument>(withProperty('/api/documents', propertyId), { method: 'POST', body: data })
      } else {
        saved = await api<StoredDocument>(withProperty('/api/documents', propertyId), { method: 'POST', body: JSON.stringify(fields) })
      }
      toast(note ? 'Notiz abgelegt.' : 'Dokument abgelegt.')
      onSaved(saved)
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={`${note ? 'Notiz' : 'Dokument'} ${doc ? 'bearbeiten' : 'ablegen'}`} width={520} onClose={onClose}
      value={{ form, subject, file: file?.name ?? null }} busy={saving.busy} errors={errors}
      onSubmit={() => void saving.run(submit)}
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
          <Field label="Datei" required {...errors.field('file')} hint="PDF, Bild, Office-Dokument oder Text, bis 25 MB. Die Datei liegt danach im Datenordner unter „dokumente“ und kommt mit ins Backup.">
            <input type="file" aria-label="Datei" onChange={(e) => {
              const chosen = e.target.files?.[0] ?? null
              setFile(chosen)
              if (chosen) setForm(withFile(form, chosen.name, chosen.type))
            }} />
          </Field>
        )}
        {hint && (
          <p className="muted m-0">
            {hint}{' '}
            {onToInbox && <button type="button" className="btn small ghost" onClick={onToInbox}>Zum Eingang</button>}
          </p>
        )}
        <Field label="Datum" required {...errors.field('date')} hint="Das Datum des Dokuments, etwa der Tag der Unterschrift.">
          <input type="date" value={form.date} disabled={lock !== null} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label="Bezug">
          <select value={subject} onChange={(e) => {
            const chosen = subjects.find((s) => s.value === e.target.value)?.value
            if (chosen) setSubject(chosen)
          }}>
            {subjects.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Titel" required={doc !== undefined} {...errors.field('title')} hint={doc ? undefined : note ? 'Leer heißt „Notiz“.' : 'Leer heißt der Name der Datei.'}>
          <input value={form.title} disabled={lock !== null} onChange={(e) => setForm({ ...form, title: e.target.value, titleTouched: true })} />
        </Field>
        {note && (
          <Field label="Text" required {...errors.field('text')} hint="Bis 4.000 Zeichen. Notieren Sie nur, was Sie für die Vermietung brauchen; die Notiz enthält Angaben über Ihre Mieter.">
            <textarea rows={6} value={form.text} disabled={lock !== null} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </Field>
        )}
        <Field label="Aufbewahren bis" {...errors.field('retainUntil')} hint="Bis dahin fragt Mietfuchs vor dem Löschen eigens nach. Leer heißt ohne.">
          <input type="date" value={form.retainUntil} onChange={(e) => setForm({ ...form, retainUntil: e.target.value })} />
        </Field>
        <label className="checkline">
          <input type="checkbox" checked={form.inTaxZip} onChange={(e) => setForm({ ...form, inTaxZip: e.target.checked, inTaxZipTouched: true })} />
          {' '}In „Belege für die Steuer“ mitnehmen
        </label>
      </div>
    </Drawer>
  )
}
