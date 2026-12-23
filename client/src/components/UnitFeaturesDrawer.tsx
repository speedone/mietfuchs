// „Merkmale verwalten“ (#1156): jeder benutzte Begriff mit der Zahl seiner Einheiten, umbenennen, zusammenführen, löschen.
// Ein Begriff gilt über alle Objekte, also wirkt jeder Schritt auf alle und steht als eine Änderung im Verlauf; „Rückgängig …“
// nimmt genau ihn zurück (UndoRun).
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from '../api'
import type { UnitFeatureCount } from '../../../shared/types.ts'
import { cleanFeature, featureProblem } from '../../../shared/unitFeatures.ts'
import { unitCountText } from '../unitFeaturesForm'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import Term from './Term'
import UndoRun, { type UndoableRun } from './UndoRun'
import { useConfirm } from './feedback'

type Changed = { name: string; units: number; merged: boolean; groupId: number | null }
// Damit ein gewählter Filter mitgeht (UnitsTable)
export type FeatureRenamed = { from: string; to: string }
type Done = { run: UndoableRun; back?: FeatureRenamed }
const post = (path: string, body: unknown) => api<Changed>(`/api/unit-features/${path}`, { method: 'POST', body: JSON.stringify(body) })

const renameLabel = (name: string): string => `Umbenennen: ${name}`

export default function UnitFeaturesDrawer({ features, onClose, onChanged }: {
  features: readonly UnitFeatureCount[]
  onClose: () => void
  // Begriffe und Wohnungen neu laden; `renamed`, wenn ein Begriff jetzt anders heißt
  onChanged: (renamed?: FeatureRenamed) => void | Promise<void>
}) {
  const confirm = useConfirm()
  const errors = useFormError<'name'>()
  const saving = useSaving()
  const [edit, setEdit] = useState<{ from: string; to: string } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const result = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Das Feld oder der Knopf, der den Fokus hatte, ist nach dem Schritt weg
  // Ohne Meldung zurück auf die Liste, die immer stehen bleibt. Beides im selben Effekt: Ein Fokus gleich beim Klick auf
  // „Schließen“ verlöre gegen den noch ausstehenden auf die Meldung, und die ist dann weg.
  const dismissed = useRef(false)
  useEffect(() => {
    if (done !== null) result.current?.focus()
    // Ein inzwischen geöffnetes Feld behält den Fokus (#1196)
    else if (dismissed.current) { dismissed.current = false; if (edit === null) list.current?.focus() }
  }, [done])
  const nameId = errors.idFor('name')
  const editing = edit?.from
  useEffect(() => {
    if (editing === undefined) return
    const field = document.getElementById(nameId)
    field?.focus()
    if (field instanceof HTMLInputElement) field.select()
  }, [editing, nameId])

  const start = (name: string) => { errors.clear(); setEdit({ from: name, to: name }) }
  // Ohne Änderung zu: zurück an den Knopf, der das Feld geöffnet hat
  const closed = useRef<string | null>(null)
  const cancel = () => { errors.clear(); closed.current = edit?.from ?? null; setEdit(null) }
  // Erst nach dem Lauf: Bis dahin sind die Knöpfe gesperrt und nehmen keinen Fokus
  useEffect(() => {
    if (editing !== undefined || saving.busy || closed.current === null) return
    const label = renameLabel(closed.current)
    closed.current = null
    const button = [...(list.current?.querySelectorAll('button') ?? [])].find((b) => b.getAttribute('aria-label') === label)
    ;(button ?? list.current)?.focus()
  }, [editing, saving.busy])
  // Ohne `groupId` hat der Server nichts geschrieben, zurückzunehmen gibt es dann nichts.
  const finish = async (groupId: number | null, text: string, renamed?: FeatureRenamed, back?: FeatureRenamed) => {
    if (groupId === null) cancel()
    else { errors.clear(); setEdit(null); setDone({ run: { groupId, text }, ...(back ? { back } : {}) }) }
    await onChanged(renamed)
  }
  const dismiss = () => { dismissed.current = true; setDone(null) }
  // Ein anderes Fenster war schneller: Der veraltete Begriff bleibt nicht in der Liste stehen.
  const failed = async (e: unknown, name: string) => {
    if (!(e instanceof ApiError && e.status === 404)) { errors.show(errorText(e)); return }
    setEdit(null)
    errors.show(`Das Merkmal „${name}“ gibt es nicht mehr. Geändert wurde nichts, die Liste wird neu geladen.`)
    await onChanged()
  }

  async function rename() {
    if (edit === null) return
    const problem = featureProblem(edit.to)
    if (problem !== null) { errors.show(problem, 'name'); return }
    if (cleanFeature(edit.to) === edit.from) { cancel(); return }
    const body = { from: edit.from, to: edit.to }
    try {
      let r: Changed
      try {
        r = await post('rename', body)
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409 && e.data.question === 'mergeFeature')) throw e
        if (!(await confirm({ title: 'Merkmale zusammenführen?', message: e.message, confirmLabel: 'Zusammenführen' }))) return
        r = await post('rename', { ...body, merge: true })
      }
      const renamed = { from: edit.from, to: r.name }
      if (r.merged) await finish(r.groupId, `„${edit.from}“ ist mit „${r.name}“ zusammengeführt (${unitCountText(r.units)} geändert).`, renamed)
      // Nach dem Zusammenführen wäre nicht zu sagen, welcher der beiden Filter gewählt war; beim Umbenennen geht er zurück.
      else await finish(r.groupId, `„${edit.from}“ heißt jetzt „${r.name}“ (${unitCountText(r.units)}).`, renamed, { from: r.name, to: edit.from })
    } catch (e) {
      await failed(e, edit.from)
    }
  }

  async function remove(f: UnitFeatureCount) {
    errors.clear()
    const ok = await confirm({ title: `Merkmal „${f.name}“ löschen?`, message: `Es verschwindet an ${unitCountText(f.units)}, auch in anderen und in archivierten Objekten. Die Einheiten selbst bleiben.`, confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      const r = await post('delete', { name: f.name })
      await finish(r.groupId, `„${f.name}“ ist gelöscht (${unitCountText(r.units)}).`)
    } catch (e) {
      await failed(e, f.name)
    }
  }

  return (
    <Drawer open title="Merkmale verwalten" onClose={onClose} value={edit} busy={saving.busy} errors={errors} cancelLabel="Schließen" {...(edit !== null ? { onSubmit: () => void saving.run(rename) } : {})}>
      <div className="flex flex-col gap-4">
        <p className="muted m-0">Umbenennen und Löschen gilt für die <Term id="unitFeatures">Merkmale</Term> aller Objekte, auch archivierter. Einen Begriff, den es schon gibt, führen Sie so mit ihm zusammen.</p>
        {done !== null && (
          <div ref={result} tabIndex={-1} className="outline-none">
            <UndoRun key={done.run.groupId} run={done.run} onClose={dismiss} onUndone={async (shown) => {
              if (shown) dismiss()
              const back = done.back
              // Ein offenes Feld an diesem Begriff zieht mit um, samt Eingabe (#1196)
              if (back) setEdit((e) => (e?.from === back.from ? { ...e, from: back.to } : e))
              await onChanged(back)
            }} />
          </div>
        )}
        <div ref={list} role="group" aria-label="Benutzte Merkmale" tabIndex={-1} className="outline-none">
          {features.length === 0 && <div className="empty">Keine Wohnung hat ein Merkmal. Neue tragen Sie an der Wohnung unter „Bearbeiten“ ein.</div>}
          {features.length > 0 && (
            <ul className="feature-list">
              {features.map((f) => (
                <li key={f.name}>
                  {edit?.from === f.name ? (
                    <>
                      <Field label={`Neuer Name für „${f.name}“`} width="l" {...errors.field('name')}>
                        <input value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void saving.run(rename) } }} />
                      </Field>
                      <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(rename)}>Speichern</button>
                      <button type="button" className="btn small secondary" disabled={saving.busy} onClick={cancel}>Abbrechen</button>
                    </>
                  ) : (
                    <>
                      <span className="flex-1">{f.name}<span className="muted block">{unitCountText(f.units)}</span></span>
                      <button type="button" className="btn small secondary" disabled={saving.busy} aria-label={renameLabel(f.name)} onClick={() => start(f.name)}>Umbenennen …</button>
                      <button type="button" className="btn ghost small danger-ghost" disabled={saving.busy} aria-label={`Löschen: ${f.name}`} onClick={() => void saving.run(() => remove(f))}>Löschen …</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Drawer>
  )
}
