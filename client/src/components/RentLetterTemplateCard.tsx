// Die Vorlage der freien Texte im Schreiben zur Mieterhöhung für alle Objekte (#793), in den Einstellungen neben der des
// Anschreibens, je Art eine Karte (Durchsicht S1): Verlangen bis zur Vergleichsmiete und Erklärung bei Indexmiete. Die Karte zeigt nur an, bearbeitet wird im Seitenfenster. Ein Objekt weicht im Fenster der Mieterhöhung ab
// („Als Vorlage für dieses Objekt speichern“).
import { useCallback, useEffect, useState } from 'react'
import type { RentIncreaseKind, RentLetterTemplates } from '../types'
import { DEFAULT_RENT_LETTER_TEXTS, RENT_LETTER_BLOCK_IDS, SAMPLE_RENT_LETTER_VALUES } from '../../../shared/rentLetterTexts.ts'
import { api, errorText } from '../api'
import Card from './Card'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { NoticeBox } from './Notice'
import { useToast } from './feedback'
import { useSaving } from '../useSaving'
import RentLetterTextFields from './RentLetterTextFields'
import { asRentTemplates, fixedPartsNote, freeTextHint, ownRentTextsOf, rentTextChanges, rentTextLevel, rentTextProblems, type RentOwnTexts } from '../rentLetterTextsForm'

export const RENT_TEMPLATE_TITLES: Record<RentIncreaseKind, string> = {
  comparison: 'Schreiben zur Mieterhöhung bis zur Vergleichsmiete',
  index: 'Schreiben zur Mieterhöhung bei Indexmiete',
}

export default function RentLetterTemplateCard({ kind }: { kind: RentIncreaseKind }) {
  const [templates, setTemplates] = useState<RentLetterTemplates | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const toast = useToast()
  const load = useCallback(() => api<unknown>(`/api/rent-letter-texts/${kind}`).then((t) => { setTemplates(asRentTemplates(t)); setError('') }).catch((e) => setError(errorText(e))), [kind])
  useEffect(() => { void load() }, [load])

  const own = templates ? RENT_LETTER_BLOCK_IDS.filter((b) => typeof templates.installation[b] === 'string').length : 0
  return (
    <Card title={RENT_TEMPLATE_TITLES[kind]} aside={templates ? <button className="btn secondary" onClick={() => setOpen(true)}>Vorlage bearbeiten</button> : undefined}>
      {error && <NoticeBox level="error" action={`Die Vorlage ließ sich nicht laden. ${error}`} />}
      <p className="muted">
        Betreff, Anrede, ein Absatz am Anfang, einer am Ende und der Gruß lassen sich frei formulieren.
        {kind === 'comparison' ? ' Was das Verlangen trägt' : ' Was die Erklärung trägt'}, schreibt Mietfuchs immer selbst. Ein Objekt und jedes einzelne Schreiben können abweichen (Fenster
        „Mieterhöhung“).
      </p>
      {templates && <p className="m-0">{own === 0 ? 'Es gelten die Vorgaben von Mietfuchs.' : `${own} von ${RENT_LETTER_BLOCK_IDS.length} Texten mit eigener Vorlage.`}</p>}
      {templates && open && (
        <RentTemplateDrawer kind={kind} saved={ownRentTextsOf(templates.installation)} onClose={() => setOpen(false)}
          onSave={async (texts) => {
            await api(`/api/rent-letter-texts/${kind}`, { method: 'PUT', body: JSON.stringify({ texts }) })
            setOpen(false)
            await load()
            toast('Vorlage des Schreibens zur Mieterhöhung gespeichert.')
          }} />
      )}
    </Card>
  )
}

function RentTemplateDrawer({ kind, saved, onClose, onSave }: {
  kind: RentIncreaseKind
  saved: RentOwnTexts
  onClose: () => void
  onSave: (texts: ReturnType<typeof rentTextChanges>) => Promise<void>
}) {
  const [draft, setDraft] = useState<RentOwnTexts>(saved)
  const errors = useFormError<string>()
  const saving = useSaving()
  function save() {
    void saving.run(async () => {
      const problems = rentTextProblems(draft)
      if (problems.length > 0) { errors.report(problems); return }
      try {
        await onSave(rentTextChanges(saved, draft))
      } catch (e) {
        errors.set(`Nicht gespeichert: ${errorText(e)}`)
      }
    })
  }
  return (
    <Drawer open title={`Vorlage: ${RENT_TEMPLATE_TITLES[kind]}`} width={720} onClose={onClose} onSubmit={save} value={draft} busy={saving.busy}
      errors={errors} hint="Strg+S speichert · Esc schließt"
      actions={<button className="btn" onClick={save} disabled={saving.busy}>Speichern</button>}>
      <p className="muted">Gilt für alle Objekte, solange ein Objekt oder ein Schreiben nichts anderes festlegt. Die Vorschau setzt Beispielwerte ein.</p>
      <p className="muted">{fixedPartsNote(kind)}</p>
      <p className="muted">{freeTextHint(kind)}</p>
      <RentLetterTextFields own={draft} base={DEFAULT_RENT_LETTER_TEXTS}
        levelOf={(b) => rentTextLevel(draft, { installation: {}, property: null }, b) === 'own' ? 'installation' : 'default'}
        baseLabel="die Vorgabe von Mietfuchs" restoreLabel="Vorgabe wiederherstellen"
        omittedNote="Der Absatz entfällt in allen Schreiben dieser Art, für deren Objekt keine eigene Vorlage gilt. Soll die Vorgabe von Mietfuchs gelten, wählen Sie „Vorgabe wiederherstellen“."
        values={SAMPLE_RENT_LETTER_VALUES} errors={errors} onChange={(f) => setDraft(f)} />
    </Drawer>
  )
}
