// Dokumente im Eingang bestätigen (#802, Entwurf 8, 14.3, 14.5). Jede Datei ist beim Ablegen schon gespeichert (als Beleg
// ohne Position); was der Eingang für ein Dokument hält, steht hier mit Art, Platz und Datum. „Passt“ legt es in die
// Unterlagen (`POST /api/uploads/:file/as-document`), erst dann bekommt es seine Nummer. „Ist eine Rechnung oder ein
// Zählerfoto“ gibt es an die Auswertung zurück. Nichts davon geht an eine KI. Fehler stehen je Zeile, die übrigen
// bleiben. Die Entscheidungen stehen in intakeClassify.ts.
import { useRef } from 'react'
import { DOCUMENT_KIND_LABELS, OFFERED_DOCUMENT_KINDS } from '../../../shared/documents.ts'
import type { DocumentFolder, DocumentKind, StoredDocument, Unit } from '../../../shared/types.ts'
import { api, errorText } from '../api'
import { anchorOfKey, asDocumentBody, folderChainOf, intakeRowProblem, placeOptions, type IntakeTenancy } from '../intakeClassify'
import { plural } from '../../../shared/wording.ts'
import Field, { FieldMessage, RequiredLegend } from './Field'
import { useOpenForm } from '../property'

export type IntakeDocRow = {
  file: string
  name: string
  kind: DocumentKind | null
  date: string
  title: string
  place: string
  folders: string[]
  error: string
  busy: boolean
}

type Props = {
  rows: IntakeDocRow[]
  onRows: (update: (rows: IntakeDocRow[]) => IntakeDocRow[]) => void
  units: readonly Unit[]
  tenancies: readonly IntakeTenancy[]
  propertyId: string | null
  adoptFolders: boolean
  onFiled: (rows: IntakeDocRow[]) => void
  onInvoice: (row: IntakeDocRow) => void
}

export default function IntakeDocuments({ rows, onRows, units, tenancies, propertyId, adoptFolders, onFiled, onInvoice }: Props) {
  // Solange etwas zu bestätigen ist, fragt ein Wechsel von Seite, Objekt oder Zeitraum: Die Dateien sind gespeichert
  // (unter „Ohne Position“, „Ist keine Rechnung“ holt sie zurück), aber Art, Platz und Datum gingen verloren.
  useOpenForm(rows.length > 0)
  const ctx = { units, tenancies }
  const options = placeOptions(ctx)
  const patch = (file: string, change: Partial<IntakeDocRow>) => onRows((list) => list.map((r) => (r.file === file ? { ...r, ...change } : r)))
  // Ordner, die dieser Eingang schon angelegt oder gefunden hat (je Platz und Pfad), damit zwei Dateien desselben Pfads
  // denselben Ordner nehmen und ein zweites Einlesen keinen doppelten anlegt.
  const known = useRef<DocumentFolder[] | null>(null)

  async function folderFor(row: IntakeDocRow): Promise<string | null> {
    if (!adoptFolders || row.folders.length === 0) return null
    const place = anchorOfKey(row.place, ctx, propertyId)
    if (!place) return null
    // Ein Ordner liegt an genau einem Platz: am Mietverhältnis ohne Wohnung (so speichert ihn der Server)
    const anchor = { propertyId: place.propertyId, unitId: place.tenancyId ? null : place.unitId, tenancyId: place.tenancyId }
    known.current ??= await api<DocumentFolder[]>('/api/document-folders')
    let parent: DocumentFolder | null = null
    for (const level of folderChainOf(row.folders)) {
      const sameAnchor = (f: DocumentFolder) => f.propertyId === anchor.propertyId && f.unitId === anchor.unitId && f.tenancyId === anchor.tenancyId
        && f.equipmentId === null && f.damageId === null && f.workId === null
      const found = known.current.find((f) => f.name === level.name && (parent ? f.parentFolderId === parent.id : f.parentFolderId === null && sameAnchor(f)))
      if (found) { parent = found; continue }
      const created: DocumentFolder = await api<DocumentFolder>('/api/document-folders', {
        method: 'POST',
        body: JSON.stringify(parent ? { name: level.name, parentFolderId: parent.id } : { name: level.name, anchor }),
      })
      known.current = [...known.current, created]
      parent = created
    }
    return parent?.id ?? null
  }

  async function confirm(row: IntakeDocRow): Promise<boolean> {
    const problem = intakeRowProblem(row)
    if (problem) { patch(row.file, { error: problem }); return false }
    patch(row.file, { busy: true, error: '' })
    try {
      const folderId = await folderFor(row)
      const body = asDocumentBody({ kind: row.kind, date: row.date, title: row.title, place: anchorOfKey(row.place, ctx, propertyId), folderId }, propertyId)
      await api<StoredDocument>(`/api/uploads/${encodeURIComponent(row.file)}/as-document`, { method: 'POST', body: JSON.stringify(body) })
      onRows((list) => list.filter((r) => r.file !== row.file))
      return true
    } catch (e) {
      patch(row.file, { busy: false, error: errorText(e) })
      return false
    }
  }

  async function confirmOne(row: IntakeDocRow) {
    if (await confirm(row)) onFiled([row])
  }

  async function confirmAll() {
    const done: IntakeDocRow[] = []
    for (const row of rows.filter((r) => !r.busy && intakeRowProblem(r) === null)) {
      if (await confirm(row)) done.push(row)
    }
    if (done.length > 0) onFiled(done)
  }

  const ready = rows.filter((r) => !r.busy && intakeRowProblem(r) === null).length
  return (
    <>
      <p className="muted">Diese Dateien hält Mietfuchs für Dokumente, nicht für Rechnungen. Sie sind gespeichert und gehen an keine KI. Prüfen Sie Art, Platz und Datum; mit „Passt“ liegen sie in den Unterlagen.</p>
      {ready > 1 && (
        <div className="row">
          <button type="button" className="btn secondary" onClick={() => void confirmAll()}>Alle bestätigen ({ready})</button>
        </div>
      )}
      <RequiredLegend />
      <ul className="receipt-list" aria-label="Dokumente bestätigen">
        {rows.map((row) => {
          const kindValue = row.kind ?? ''
          return (
            <li key={row.file} className="card" data-intake-file={row.file}>
              <div className="row center">
                <strong>📄 {row.name}</strong>
                {row.folders.length > 0 && <span className="muted">Ordner: {row.folders.join(' / ')}</span>}
              </div>
              <div className="field-grid">
                <Field label={<>Art<span className="sr-only"> für {row.name}</span></>} required>
                  <select value={kindValue} onChange={(e) => patch(row.file, { kind: e.target.value === '' ? null : e.target.value as DocumentKind, error: '' })}>
                    <option value="">Bitte wählen …</option>
                    {OFFERED_DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{DOCUMENT_KIND_LABELS[k]}</option>)}
                  </select>
                </Field>
                <Field label={<>Platz<span className="sr-only"> für {row.name}</span></>}>
                  <select value={row.place} onChange={(e) => patch(row.file, { place: e.target.value })}>
                    {options.some((o) => o.value === row.place) ? null : <option value={row.place}>(nicht mehr vorhanden)</option>}
                    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label={<>Datum<span className="sr-only"> für {row.name}</span></>} required>
                  <input type="date" value={row.date} onChange={(e) => patch(row.file, { date: e.target.value, error: '' })} />
                </Field>
                <Field label={<>Titel<span className="sr-only"> für {row.name}</span></>} width="l">
                  <input value={row.title} onChange={(e) => patch(row.file, { title: e.target.value })} />
                </Field>
              </div>
              <div className="row center">
                <button type="button" className="btn small secondary" disabled={row.busy} aria-label={`${row.name}: Passt, in die Unterlagen legen`} onClick={() => void confirmOne(row)}>
                  {row.busy ? 'Wird abgelegt …' : 'Passt'}
                </button>
                <button type="button" className="btn secondary" disabled={row.busy} aria-label={`${row.name} ist eine Rechnung oder ein Zählerfoto`} onClick={() => onInvoice(row)}>
                  Ist eine Rechnung oder ein Zählerfoto
                </button>
                {row.error && <FieldMessage error={row.error} announce />}
              </div>
            </li>
          )
        })}
      </ul>
      {rows.length > 0 && <span className="sr-only" role="status">{rows.length} {plural(rows.length, 'Dokument', 'Dokumente')} zu bestätigen</span>}
    </>
  )
}
