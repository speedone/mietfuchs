// Die Vorlage des Anschreibens für alle Objekte (#415), in den Einstellungen als Zeile der Liste „Vorlagen für Schreiben“
// (#991). Die Zeile zeigt nur an; bearbeitet wird im Seitenfenster, das auch erklärt, was die Vorlage ist.
import { useCallback, useEffect, useState } from 'react'
import type { LetterTemplates } from '../types'
import { ADJUSTMENT_MODES, LETTER_BLOCK_IDS, SAMPLE_LETTER_VALUES } from '../../../shared/letter.ts'
import { api, errorText } from '../api'
import { adjustRulesSummary, DEFAULT_ADJUST_RULES } from '../../../shared/adjustRules.ts'
import { effectiveLetterDates, letterDatesSummary } from '../../../shared/letterDates.ts'
import { useReloadAfterRevert } from '../revertReload'
import TemplateRow from './TemplateRow'
import { asTemplates } from '../letterView'
import LetterDrawer, { type LetterSave } from './LetterDrawer'
import { useToast } from './feedback'

// Früher der Absatz der Karte, jetzt am Anfang des Fensters (#991).
const LETTER_TEMPLATE_INTRO = 'Jede Abrechnung beginnt mit einem Brief an den Mieter: Betreff, Anrede, Ergebnis mit Zahlungsfrist oder ' +
  'Erstattung, auf Wunsch die Anpassung der Vorauszahlung, Belegeinsicht und Gruß. Welcher Satz erscheint, entscheidet ' +
  'Mietfuchs; Sie schreiben nur den Text. Die Vorlage gilt für alle Objekte, solange ein Objekt (Seite Abrechnung, unter ' +
  '„Mehr“) oder ein Mieter nichts anderes festlegt. Die Vorschau setzt Beispielwerte ein.'

// `paymentDeadlineDays` (#1038, Durchsicht): die Zahlungsfrist der Einstellungen; die Vorschau rechnet {Zahlungstag} und den
// Hinweis zur kurzen Frist damit, nicht mit den 30 Tagen der Beispielwerte.
export default function LetterTemplateCard({ reload, vatFields = false, paymentDeadlineDays }: { reload: () => Promise<void>, vatFields?: boolean, paymentDeadlineDays?: number }) {
  const [templates, setTemplates] = useState<LetterTemplates | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const toast = useToast()
  const load = useCallback(() => api<unknown>('/api/letter-texts').then((t) => { setTemplates(asTemplates(t)); setError('') }).catch((e) => setError(errorText(e))), [])
  useEffect(() => { void load() }, [load])
  useReloadAfterRevert(load, open)

  async function save(s: LetterSave) {
    await api('/api/letter-texts', { method: 'PUT', body: JSON.stringify({ texts: s.texts, ...(s.adjust ? { adjustDefault: s.adjust.mode } : {}), ...(typeof s.printLetter === 'boolean' ? { printLetter: s.printLetter } : {}), ...(s.rules ? { adjustRules: s.rules } : {}), ...(s.dates ? { letterDates: s.dates } : {}) }) })
    setOpen(false)
    await Promise.all([load(), reload()])
    toast('Vorlage des Anschreibens gespeichert.')
  }

  const own = templates ? LETTER_BLOCK_IDS.filter((b) => typeof templates.installation[b] === 'string').length : 0
  const adjustLabel = ADJUSTMENT_MODES.find((m) => m.id === templates?.adjustDefault)?.label ?? ''
  return (
    <TemplateRow title="Anschreiben zur Abrechnung" error={error} onEdit={templates ? () => setOpen(true) : null} status={templates && (
        <>
          {own === 0 ? 'Die Texte sind die von Mietfuchs.' : `${own} von ${LETTER_BLOCK_IDS.length} Bausteinen mit eigenem Text.`}
          {' '}Vorgabe für die Vorauszahlung: {adjustLabel}
          {templates.adjustDefault === 'suggestion' ? ` (${adjustRulesSummary(templates.adjustRules?.effective ?? DEFAULT_ADJUST_RULES)})` : ''}.
          {templates.letterDates && letterDatesSummary(templates.letterDates.effective) ? ` Termine: ${letterDatesSummary(templates.letterDates.effective)}.` : ''}
          {' '}{templates.printLetter === false ? 'Das Anschreiben wird nicht mitgedruckt.' : 'Das Anschreiben wird mitgedruckt.'}
        </>
      )}>
      {templates && (
        <LetterDrawer
          open={open}
          level="installation"
          title="Vorlage: Anschreiben zur Abrechnung"
          intro={LETTER_TEMPLATE_INTRO}
          base={templates.defaults}
          own={templates.installation}
          values={{ ...SAMPLE_LETTER_VALUES, Zahlungsfrist: String(paymentDeadlineDays || 30) }}
          adjust={{ mode: templates.adjustDefault, cents: null }}
          printLetter={{ value: templates.printLetter ?? true }}
          rules={{ own: templates.adjustRules?.installation ?? {}, inherited: DEFAULT_ADJUST_RULES }}
          dates={{ own: templates.letterDates?.installation ?? {}, inherited: effectiveLetterDates(null, null) }}
          vatFields={vatFields}
          onClose={() => setOpen(false)}
          onSave={save}
        />
      )}
    </TemplateRow>
  )
}
