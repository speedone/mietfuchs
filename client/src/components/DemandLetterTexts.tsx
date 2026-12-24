// Eigene Texte im Druckfenster einer Zahlungserinnerung oder des Schreibens zur Forderung (#1225): lädt die Vorlagen der Art
// (alle Objekte, Objekt) und zeigt zugeklappt die Felder für dieses Schreiben, wie das Fenster der Mieterhöhung. Gedruckt wird
// erst mit geladenen Vorlagen (`blocked`), sonst stünde still ein anderer Text im Brief.
import { useCallback, useEffect, useState } from 'react'
import { DEMAND_LETTER_SETS, mergeDemandLetterTexts, type DemandLetterField, type DemandLetterTemplates, type DemandLetterTexts } from '../../../shared/demandLetterTexts.ts'
import { blockLabel } from '../../../shared/letterTextSet.ts'
import { api, errorText } from '../api'
import { demandGaps, DEMAND_FIXED_NOTE, DEMAND_LEGAL_NOTE, demandTextWarnings } from '../demandLetter'
import type { Problem } from '../formProblems'
import { asTextTemplates, emptyTexts, ownTextProblems, ownTextsBody, textLevel, type OwnTexts } from '../letterTextsForm'
import { withProperty } from '../property'
import type { DemandLetterBlock, DemandLetterKind } from '../types'
import type { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import LetterTextFields from './LetterTextFields'
import { NoticeBox } from './Notice'

export type DemandOwnTexts = OwnTexts<DemandLetterBlock>
export const emptyDemandTexts = (kind: DemandLetterKind): DemandOwnTexts => emptyTexts(DEMAND_LETTER_SETS[kind])

export type DemandTextState = {
  kind: DemandLetterKind
  templates: DemandLetterTemplates | null
  error: string
  reload: () => Promise<void>
  // Warum noch nicht gedruckt werden kann, sonst `null`
  blocked: string | null
}
// `kind` ist `null`, solange das Fenster ein Schreiben ohne eigene Texte zeigt (Auszug, Stand).
export function useDemandTemplates(kind: DemandLetterKind | null, propertyId: string | undefined): DemandTextState | null {
  const [loaded, setLoaded] = useState<{ key: string; templates: DemandLetterTemplates | null; error: string } | null>(null)
  const key = `${kind}|${propertyId ?? ''}`
  const load = useCallback(async (alive: () => boolean = () => true) => {
    if (kind === null) return
    try {
      const templates = asTextTemplates<DemandLetterBlock>(await api<unknown>(withProperty(`/api/demand-letter-texts/${kind}`, propertyId)))
      if (alive()) setLoaded({ key, templates, error: templates ? '' : 'Der Server hat unerwartet geantwortet. Bitte laden Sie die Seite neu.' })
    } catch (e) {
      if (alive()) setLoaded({ key, templates: null, error: errorText(e) })
    }
  }, [kind, propertyId, key])
  useEffect(() => {
    let alive = true
    void load(() => alive)
    return () => { alive = false }
  }, [load])
  if (kind === null) return null
  const now = loaded?.key === key ? loaded : null
  return {
    kind, templates: now?.templates ?? null, error: now?.error ?? '', reload: () => load(),
    blocked: now?.templates ? null : now ? 'Die Vorlagen der Texte ließen sich nicht laden.' : 'Die Vorlagen der Texte werden geladen …',
  }
}

// Was im Schreiben gilt: Vorlagen und darüber die eigenen Texte dieses Schreibens.
export const demandTextsOf = (state: DemandTextState | null, own: DemandOwnTexts): DemandLetterTexts | undefined =>
  state === null ? undefined : mergeDemandLetterTexts(state.kind, state.templates?.installation, state.templates?.property, ownTextsBody(DEMAND_LETTER_SETS[state.kind], own))

// Was vor dem Druck an den Texten nicht stimmt, am Feld; `purposeProblem` aus dem fertigen Schreiben.
export const demandTextProblems = (kind: DemandLetterKind, own: DemandOwnTexts, purposeProblem: string | null): Problem<string>[] => {
  const problems = ownTextProblems(DEMAND_LETTER_SETS[kind], own)
  return purposeProblem !== null && !problems.some((p) => p.field === 'texts.purpose')
    ? [...problems, { field: 'texts.purpose', short: purposeProblem, text: `Verwendungszweck: ${purposeProblem}` }] : problems
}

export default function DemandLetterTextsSection({ state, propertyId, own, values, purposeValues, errors, onChange }: {
  state: DemandTextState
  propertyId: string | undefined
  own: DemandOwnTexts
  values: Record<DemandLetterField, string>
  // Am Feld „Verwendungszweck“, wenn dort etwas anderes eingesetzt wird (#1250)
  purposeValues?: Record<DemandLetterField, string>
  errors: ReturnType<typeof useFormError<string>>
  onChange: (f: (old: DemandOwnTexts) => DemandOwnTexts) => void
}) {
  const { kind, templates, error } = state
  const set = DEMAND_LETTER_SETS[kind]
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const base = mergeDemandLetterTexts(kind, templates?.installation, templates?.property)
  const layers = { installation: templates?.installation ?? {}, property: templates?.property ?? null }
  const mine = ownTextsBody(set, own)
  const gaps = templates ? demandGaps(kind, mergeDemandLetterTexts(kind, base, mine), values) : null
  const omitted = set.blocks.filter((b) => mine[b.id] === '').map((b) => b.label)
  // An das Objekt; danach gelten sie dort, und das Schreiben führt keinen eigenen Text mehr.
  async function saveProperty(texts: Partial<Record<DemandLetterBlock, string | null>>, text: string, done?: () => void) {
    if (busy || propertyId === undefined) return
    const problems = ownTextProblems(set, own)
    if (done && problems.length > 0) { errors.report(problems); return }
    setBusy(true)
    try {
      await api(`/api/properties/${propertyId}/demand-letter-texts/${kind}`, { method: 'PUT', body: JSON.stringify({ texts }) })
      done?.()
      await state.reload()
      toast(text)
    } catch (e) {
      errors.set(`Nicht gespeichert: ${errorText(e)}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {error && (
        <NoticeBox level="error" action={`Die Vorlagen der Texte ließen sich nicht laden. ${error}`}>
          <div><button type="button" className="btn small secondary" onClick={() => void state.reload()}>Erneut versuchen</button></div>
        </NoticeBox>
      )}
      {gaps && <NoticeBox level="warning" title="Es fehlen Angaben" action={gaps} />}
      {templates && (
        <details className="extra-details">
          <summary>Texte des Schreibens ändern</summary>
          <p className="muted">{`${DEMAND_FIXED_NOTE} Was Sie hier ändern, gilt nur für diesen Druck, außer Sie speichern es als Vorlage. Die Vorlage für alle Objekte steht in den Einstellungen unter „Vorlagen für Schreiben“.`}</p>
          <p className="muted">{DEMAND_LEGAL_NOTE}</p>
          <LetterTextFields set={set} own={own} base={base} levelOf={(b) => textLevel(set, own, layers, b)}
            baseLabel="es gilt die Vorlage" restoreLabel="Vorlage wiederherstellen"
            omittedNote="Der Absatz entfällt in diesem Schreiben. Soll die Vorlage gelten, wählen Sie „Vorlage wiederherstellen“."
            warningsOf={demandTextWarnings}
            extra={(b, level) => level === 'property' && propertyId !== undefined && (
              <button type="button" className="btn small ghost" disabled={busy} onClick={() => void saveProperty({ [b]: null }, 'Vorlage des Objekts entfernt.')}>
                Vorlage des Objekts entfernen<span className="sr-only">{` (${blockLabel(set, b)})`}</span>
              </button>
            )}
            values={values} valuesOf={(b) => (b === 'purpose' ? purposeValues : undefined)} errors={errors} onChange={onChange} />
          {propertyId !== undefined && (
            <div className="flex gap-2 flex-wrap items-center">
              <button type="button" className="btn secondary" disabled={busy || Object.keys(mine).length === 0}
                onClick={() => void saveProperty(mine, 'Als Vorlage für dieses Objekt gespeichert.', () => onChange(() => emptyDemandTexts(kind)))}>Als Vorlage für dieses Objekt speichern</button>
              {Object.keys(mine).length === 0 && <span className="muted">Erst mit eigenem Text in einem Feld.</span>}
              {omitted.length > 0 && <span className="muted">{`Geleert entfällt ${omitted.join(' und ')} dann in allen Schreiben dieser Art für dieses Objekt.`}</span>}
            </div>
          )}
        </details>
      )}
    </>
  )
}
