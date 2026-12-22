// „Merkmale verwalten“ (#1156): jeder benutzte Begriff mit der Zahl seiner Einheiten, umbenennen, zusammenführen, löschen.
// Ein Begriff gilt über alle Objekte, also wirkt jeder Schritt auf alle und steht als eine Änderung im Verlauf; „Rückgängig …“
// nimmt genau ihn zurück (UndoRun).
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from '../api'
import type { UnitFeatureCount } from '../../../shared/types.ts'
import { featureProblem } from '../../../shared/unitFeatures.ts'
import { unitCountText } from '../unitFeaturesForm'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import Term from './Term'
import UndoRun, { type UndoableRun } from './UndoRun'
import { useConfirm } from './feedback'

type Changed = { name: string; units: number; merged: boolean; groupId: number }
const post = (path: string, body: unknown) => api<Changed>(`/api/unit-features/${path}`, { method: 'POST', body: JSON.stringify(body) })

export default function UnitFeaturesDrawer({ features, onClose, onChanged }: {
  features: readonly UnitFeatureCount[]
  onClose: () => void
  // Begriffe und Wohnungen neu laden
  onChanged: () => void | Promise<void>
}) {
  const confirm = useConfirm()
  const errors = useFormError<'name'>()
  const saving = useSaving()
  const [edit, setEdit] = useState<{ from: string; to: string } | null>(null)
  const [done, setDone] = useState<UndoableRun | null>(null)
  const result = useRef<HTMLDivElement>(null)
  // Das Feld oder der Knopf, der den Fokus hatte, ist nach dem Schritt weg
  useEffect(() => { if (done !== null) result.current?.focus() }, [done])
  const nameId = errors.idFor('name')
  const editing = edit?.from
  useEffect(() => {
    if (editing === undefined) return
    const field = document.getElementById(nameId)
    field?.focus()
    if (field instanceof HTMLInputElement) field.select()
  }, [editing, nameId])

  const start = (name: string | null) => { errors.clear(); setEdit(name === null ? null : { from: name, to: name }) }
  const finish = async (run: UndoableRun) => { start(null); setDone(run); await onChanged() }

  async function rename() {
    if (edit === null) return
    const problem = featureProblem(edit.to)
    if (problem !== null) { errors.show(problem, 'name'); return }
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
      await finish({ groupId: r.groupId, text: r.merged ? `„${edit.from}“ ist mit „${r.name}“ zusammengeführt (${unitCountText(r.units)} geändert).` : `„${edit.from}“ heißt jetzt „${r.name}“ (${unitCountText(r.units)}).` })
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  async function remove(f: UnitFeatureCount) {
    errors.clear()
    const ok = await confirm({ title: `Merkmal „${f.name}“ löschen?`, message: `Es verschwindet an ${unitCountText(f.units)}, auch in anderen Objekten. Die Einheiten selbst bleiben.`, confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      const r = await post('delete', { name: f.name })
      await finish({ groupId: r.groupId, text: `„${f.name}“ ist gelöscht (${unitCountText(r.units)}).` })
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title="Merkmale verwalten" onClose={onClose} value={edit} busy={saving.busy} errors={errors} cancelLabel="Schließen" onSubmit={() => void saving.run(rename)}>
      <div className="flex flex-col gap-4">
        <p className="muted m-0">Umbenennen und Löschen gilt für die <Term id="unitFeatures">Merkmale</Term> aller Objekte. Einen Begriff, den es schon gibt, führen Sie so mit ihm zusammen.</p>
        {done !== null && (
          <div ref={result} tabIndex={-1} className="outline-none">
            <UndoRun key={done.groupId} run={done} onClose={() => setDone(null)} onUndone={async () => { setDone(null); await onChanged() }} />
          </div>
        )}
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
                    <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => start(null)}>Abbrechen</button>
                  </>
                ) : (
                  <>
                    <span className="flex-1">{f.name}<span className="muted block">{unitCountText(f.units)}</span></span>
                    <button type="button" className="btn small secondary" disabled={saving.busy} aria-label={`Umbenennen: ${f.name}`} onClick={() => start(f.name)}>Umbenennen …</button>
                    <button type="button" className="btn ghost small danger-ghost" disabled={saving.busy} aria-label={`Löschen: ${f.name}`} onClick={() => void saving.run(() => remove(f))}>Löschen …</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  )
}
