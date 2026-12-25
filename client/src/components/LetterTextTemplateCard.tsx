// Eine Vorlage eigener Texte für alle Objekte (#793, #1225): eine Zeile der Liste „Vorlagen für Schreiben“ in den
// Einstellungen (#991). Sie zeigt nur den Stand an; bearbeitet und erklärt wird im Seitenfenster. Ein Objekt weicht im Fenster
// des Schreibens ab („Als Vorlage für dieses Objekt speichern“).
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { LetterTextSet, LetterTextTemplates } from '../../../shared/letterTextSet.ts'
import { api, errorText } from '../api'
import { asTextTemplates, ownTextProblems, ownTextsOf, textChanges, textLevel, type OwnTexts } from '../letterTextsForm'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import LetterTextFields from './LetterTextFields'
import { useReloadAfterRevert } from '../revertReload'
import TemplateRow from './TemplateRow'

type Props<B extends string, F extends string> = {
  title: string
  set: LetterTextSet<B, F>
  // `GET` und `PUT` der Vorlage für alle Objekte
  url: string
  values: Record<F, string>
  savedText: string
  // Was frei ist und was fest bleibt, über den Feldern
  children: ReactNode
  warningsOf?: (b: B, text: string) => string[]
}

export default function LetterTextTemplateCard<B extends string, F extends string>(props: Props<B, F>) {
  const { title, set, url, savedText } = props
  const [templates, setTemplates] = useState<LetterTextTemplates<B> | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const toast = useToast()
  const load = useCallback(() => api<unknown>(url).then((t) => { setTemplates(asTextTemplates<B>(t)); setError('') }).catch((e) => setError(errorText(e))), [url])
  useEffect(() => { void load() }, [load])
  useReloadAfterRevert(load, open)

  const own = templates ? set.blocks.filter((b) => typeof templates.installation[b.id] === 'string').length : 0
  return (
    <TemplateRow title={title} error={error} onEdit={templates ? () => setOpen(true) : null}
      status={templates && (own === 0 ? 'Es gelten die Vorgaben von Mietfuchs.' : `${own} von ${set.blocks.length} Texten mit eigener Vorlage.`)}>
      {templates && open && (
        <TemplateDrawer {...props} saved={ownTextsOf(set, templates.installation)} onClose={() => setOpen(false)}
          onSave={async (texts) => {
            await api(url, { method: 'PUT', body: JSON.stringify({ texts }) })
            setOpen(false)
            await load()
            toast(savedText)
          }} />
      )}
    </TemplateRow>
  )
}

function TemplateDrawer<B extends string, F extends string>({ title, set, values, children, warningsOf, saved, onClose, onSave }: Props<B, F> & {
  saved: OwnTexts<B>
  onClose: () => void
  onSave: (texts: Partial<Record<B, string | null>>) => Promise<void>
}) {
  const [draft, setDraft] = useState<OwnTexts<B>>(saved)
  const errors = useFormError<string>()
  const saving = useSaving()
  function save() {
    void saving.run(async () => {
      const problems = ownTextProblems(set, draft)
      if (problems.length > 0) { errors.report(problems); return }
      try {
        await onSave(textChanges(set, saved, draft))
      } catch (e) {
        errors.set(`Nicht gespeichert: ${errorText(e)}`)
      }
    })
  }
  return (
    <Drawer open title={`Vorlage: ${title}`} width={720} onClose={onClose} onSubmit={save} value={draft} busy={saving.busy}
      errors={errors} hint="Strg+S speichert · Esc schließt"
      actions={<button className="btn" onClick={save} disabled={saving.busy}>Speichern</button>}>
      {children}
      <LetterTextFields set={set} own={draft} base={set.defaults}
        levelOf={(b) => textLevel(set, draft, { installation: {}, property: null }, b) === 'own' ? 'installation' : 'default'}
        baseLabel="die Vorgabe von Mietfuchs" restoreLabel="Vorgabe wiederherstellen"
        omittedNote="Der Absatz entfällt in allen Schreiben dieser Art, für deren Objekt keine eigene Vorlage gilt. Soll die Vorgabe von Mietfuchs gelten, wählen Sie „Vorgabe wiederherstellen“."
        {...(warningsOf ? { warningsOf } : {})} values={values} errors={errors} onChange={setDraft} />
    </Drawer>
  )
}
