// „Eigene Vorlagen“ in der Karte „Vorlagen für Schreiben“ der Einstellungen (#1309): alle Vorlagen aus
// „Brief schreiben“ an einem Ort, zum Anlegen, Ansehen, Ändern, Kopieren und Löschen. Felder, Prüfung und
// Speichern sind dieselben wie dort (FreeLetterFields, LetterTemplateParts, letterTemplates.ts); ohne Empfänger setzt die Vorschau Beispielwerte ein.
import { useCallback, useState } from 'react'
import { EMPTY_FREE_LETTER } from '../../../shared/freeLetter.ts'
import type { FreeLetterAudience, FreeLetterTemplate, FreeLetterTexts } from '../../../shared/types.ts'
import { errorText } from '../api'
import { copyName, FREE_LETTER_UNCHECKED, sampleLetter, templateProblems, textsOf } from '../freeLetter'
import { deleteTemplate, loadTemplates, saveTemplate, useTenantNames } from '../letterTemplates'
import { useReloadAfterRevert } from '../revertReload'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { CardHeader } from './Card'
import Drawer from './Drawer'
import EmptyState from './EmptyState'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import FreeLetterFields from './FreeLetterFields'
import { TemplateNameField, TemplateNamesNotice } from './LetterTemplateParts'
import LoadGate from './LoadGate'
import { RentLetterBody } from './RentLetter'

const AUDIENCE_LABELS: Record<FreeLetterAudience, string> = { tenant: 'An Mieter', contractor: 'An Dienstleister' }

// `id: null`: neu, auch als Kopie
type Editing = { id: string | null; title: string; audience: FreeLetterAudience; name: string; texts: FreeLetterTexts }

export default function OwnLetterTemplates({ landlordName }: { landlordName: string }) {
  const [templates, setTemplates] = useState<FreeLetterTemplate[] | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const { state, retry, reload } = useLoad(useCallback(async (signal) => {
    const list = await loadTemplates(signal)
    if (!signal.aborted) setTemplates(list)
  }, []))
  // Scheitert das, zeigte die Liste Altes, das ein Speichern zurückschriebe: dann mit Fehler und „Erneut versuchen“
  useReloadAfterRevert(retry)
  const create = () => setEditing({ id: null, title: 'Vorlage anlegen', audience: 'tenant', name: '', texts: EMPTY_FREE_LETTER })
  const copy = (t: FreeLetterTemplate) => setEditing({
    id: null, title: `Kopie von „${t.name}“`, audience: t.audience, texts: textsOf(t),
    name: copyName(t.name, (templates ?? []).filter((x) => x.audience === t.audience).map((x) => x.name)),
  })
  return (
    <section aria-label="Eigene Vorlagen" className="mt-4 mb-6">
      <CardHeader title="Eigene Vorlagen" level={3} aside={<button type="button" className="btn small secondary" onClick={create}>+ Vorlage anlegen</button>} />
      <LoadGate state={state} retry={retry} what="Ihre Vorlagen">
        {templates && templates.length === 0 && (
          <EmptyState>
            Noch keine eigene Vorlage. Für einen Brief, den Sie öfter schreiben, etwa den Termin des Schornsteinfegers, legen Sie den Text hier einmal
            an. Bei „Brief schreiben …“ am Mietverhältnis oder Dienstleister wählen Sie ihn unter „Womit beginnen?“.
          </EmptyState>
        )}
        {templates && templates.length > 0 && (
          <>
            <p className="muted">Bei „Brief schreiben …“ stehen sie unter „Womit beginnen?“, für alle Objekte.</p>
            <ul className="list-none m-0 p-0">
              {templates.map((t) => (
                <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3 border-0 border-b border-solid border-line last:border-b-0">
                  <div className="min-w-0 wrap-anywhere">
                    <strong>{t.name}</strong>
                    <p className="muted m-0">{[AUDIENCE_LABELS[t.audience], t.subject].filter((x) => x !== '').join(' · ')}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn secondary small" onClick={() => copy(t)}>Kopieren …<span className="sr-only">: {t.name}</span></button>
                    <button type="button" className="btn secondary small" onClick={() => setEditing({ id: t.id, title: `Vorlage „${t.name}“`, audience: t.audience, name: t.name, texts: textsOf(t) })}>
                      ✎ Bearbeiten<span className="sr-only">: {t.name}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </LoadGate>
      {editing && <TemplateDrawer editing={editing} landlordName={landlordName} onClose={() => setEditing(null)} onChanged={() => void reload()} />}
    </section>
  )
}

function TemplateDrawer({ editing, landlordName, onClose, onChanged }: { editing: Editing; landlordName: string; onClose: () => void; onChanged: () => void }) {
  const { id } = editing
  const [draft, setDraft] = useState({ audience: editing.audience, name: editing.name, texts: editing.texts })
  const { audience, name, texts } = draft
  const errors = useFormError<string>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const tenantNames = useTenantNames()
  function save() {
    void saving.run(async () => {
      const problems = templateProblems(audience, name, texts)
      if (problems.length > 0) { errors.report(problems); return }
      try {
        await saveTemplate(id, audience, name, texts)
        toast(id === null ? 'Vorlage gespeichert.' : 'Vorlage geändert.')
        onChanged()
        onClose()
      } catch (e) {
        errors.set(`Nicht gespeichert: ${errorText(e)}`)
      }
    })
  }
  function remove(template: string) {
    void saving.run(async () => {
      if (!(await confirm({ title: `Vorlage „${editing.name}“ löschen?`, message: 'Abgelegte Briefe bleiben in den Unterlagen. Über den Verlauf lässt sich die Vorlage zurückholen.', confirmLabel: 'Löschen', danger: true }))) return
      try {
        await deleteTemplate(template)
        toast('Vorlage gelöscht. Der Verlauf holt sie zurück.')
        onChanged()
        onClose()
      } catch (e) {
        errors.set(`Nicht gelöscht: ${errorText(e)}`)
      }
    })
  }
  return (
    <Drawer open title={editing.title} width={720} onClose={onClose} onSubmit={save} value={draft} busy={saving.busy} errors={errors} hint="Strg+S speichert · Esc schließt"
      {...(id !== null ? { remove: { onRemove: () => remove(id) } } : {})}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={save}>Speichern</button>}>
      {/* Eine gespeicherte Vorlage behält ihre Empfängerart: Die Platzhalter sind andere */}
      {id === null
        ? (
          <Field label="Für Briefe an" hint="Davon hängen die Platzhalter ab.">
            <select value={audience} onChange={(e) => { setDraft({ ...draft, audience: e.target.value === 'contractor' ? 'contractor' : 'tenant' }); errors.clear() }}>
              <option value="tenant">Mieter</option>
              <option value="contractor">Dienstleister</option>
            </select>
          </Field>
        )
        : <p className="muted m-0">{`Für Briefe an ${audience === 'tenant' ? 'Mieter' : 'Dienstleister'}, für alle Objekte.`}</p>}
      <TemplateNameField required audience={audience} name={name} errors={errors} onChange={(next) => setDraft({ ...draft, name: next })} />
      <FreeLetterFields subjectRequired={false} audience={audience} texts={texts} errors={errors} onChange={(next) => setDraft({ ...draft, texts: next })} />
      <TemplateNamesNotice audience={audience} texts={texts} tenantNames={tenantNames} />
      {audience === 'contractor' && <p className="muted m-0">Was die Arbeit betrifft, füllt sich nur bei einem Brief aus einer Arbeit heraus. Fehlt etwas, nennt es das Fenster vor dem Druck.</p>}
      <p className="muted m-0">{FREE_LETTER_UNCHECKED}</p>
      <section aria-label="Vorschau" className="field-group">
        <h3>Vorschau mit Beispielwerten</h3>
        <div className="letter-body"><RentLetterBody view={{ kind: 'free', letter: sampleLetter(audience, texts, landlordName) }} /></div>
      </section>
    </Drawer>
  )
}
