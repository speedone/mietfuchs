// Die freien Texte eines Schreibens (#793, #1225): je Baustein ein Feld mit dem geltenden Text, der Ebene, aus der er
// kommt, den Platzhaltern als Chips, dem Knopf, der die Ebene darunter zurückholt, und einer Vorschau. Dieselben Felder im
// Fenster des Schreibens (eigene Texte nur für dieses Schreiben) und im Fenster der Vorlage in den Einstellungen. Ein
// geleerter Absatz sagt, dass er entfällt und wie die Ebene darunter zurückkommt (Durchsicht S4).
import { useRef, type ReactNode } from 'react'
import { fieldsFor, resolveText, type LetterTextSet } from '../../../shared/letterTextSet.ts'
import { insertToken, setText, shownText, TEXT_LEVEL_LABELS, type OwnTexts, type TextLevel } from '../letterTextsForm'
import type { useFormError } from './ErrorSummary'
import Field from './Field'
import { NoticeBox } from './Notice'

export type LetterTextFieldsProps<B extends string, F extends string> = {
  set: LetterTextSet<B, F>
  own: OwnTexts<B>
  base: Record<B, string>
  // Welche Ebene je Baustein gilt; die eigene heißt je nach Fenster anders (`ownLabel`).
  levelOf: (b: B) => TextLevel
  ownLabel?: string
  // Was ein leeres Pflichtfeld zurückholt: die Ebene darunter.
  baseLabel: string
  // Der Knopf, der den eigenen Text verwirft („Vorlage wiederherstellen“ im Fenster, „Vorgabe wiederherstellen“ in den
  // Einstellungen), und der Satz an einem geleerten Absatz (er entfällt; wie die Ebene darunter zurückkommt).
  restoreLabel: string
  omittedNote: string
  // Weitere Knöpfe je Baustein neben den Platzhaltern (im Fenster: „Vorlage des Objekts entfernen“).
  extra?: (b: B, level: TextLevel) => ReactNode
  warningsOf?: (b: B, text: string) => string[]
  values: Record<F, string>
  // Was an einem Baustein anders eingesetzt wird als im übrigen Schreiben, für seine Vorschau
  valuesOf?: (b: B) => Record<F, string> | undefined
  errors: ReturnType<typeof useFormError<string>>
  onChange: (next: (old: OwnTexts<B>) => OwnTexts<B>) => void
}

export default function LetterTextFields<B extends string, F extends string>({ set: texts, own, base, levelOf, ownLabel, baseLabel, restoreLabel, omittedNote, extra, warningsOf, values, valuesOf, errors, onChange }: LetterTextFieldsProps<B, F>) {
  const refs = useRef<Partial<Record<B, HTMLTextAreaElement | HTMLInputElement | null>>>({})

  function insert(block: B, field: F) {
    const el = refs.current[block]
    const text = shownText(own, base, block)
    const at = el ? { start: el.selectionStart ?? text.length, end: el.selectionEnd ?? text.length } : { start: text.length, end: text.length }
    const result = insertToken(text, at.start, at.end, `{${field}}`)
    onChange((o) => setText(o, base, block, result.text))
    errors.clearField(`texts.${block}`)
    requestAnimationFrame(() => {
      const node = refs.current[block]
      if (!node) return
      node.focus()
      node.setSelectionRange(result.caret, result.caret)
    })
  }

  return (
    <>
      {texts.blocks.map((b) => {
        const text = shownText(own, base, b.id)
        const level = levelOf(b.id)
        const levelText = level === 'own' && ownLabel ? ownLabel : TEXT_LEVEL_LABELS[level]
        const emptyMeans = texts.required.includes(b.id) ? `Leer heißt: ${baseLabel}.` : 'Leer heißt: weglassen.'
        const resolved = resolveText(text, valuesOf?.(b.id) ?? values)
        const preview = texts.shown?.(b.id, resolved) ?? resolved
        const warnings = warningsOf?.(b.id, text) ?? []
        const omitted = own[b.id] === '' && !texts.required.includes(b.id)
        const set = (t: string) => { onChange((o) => setText(o, base, b.id, t)); errors.clearField(`texts.${b.id}`) }
        return (
          <div key={b.id} className="letter-edit">
            <Field label={b.label} width="full" hint={`Erscheint ${b.when}. Es gilt: ${levelText}. ${emptyMeans}${b.note ? ` ${b.note}` : ''}`} {...errors.field(`texts.${b.id}`)}>
              {b.multiline
                ? <textarea ref={(el) => { refs.current[b.id] = el }} rows={3} value={text} onChange={(e) => set(e.target.value)} />
                : <input ref={(el) => { refs.current[b.id] = el }} value={text} onChange={(e) => set(e.target.value)} />}
            </Field>
            <div className="letter-chips" role="group" aria-label={`Platzhalter für ${b.label}`}>
              {fieldsFor(texts, b.id).map((f) => (
                <button key={f.id} type="button" className="chip-button" title={f.label} onClick={() => insert(b.id, f.id)}>{`{${f.id}}`}</button>
              ))}
              {own[b.id] !== null && (
                <button type="button" className="btn small ghost" onClick={() => { onChange((o) => ({ ...o, [b.id]: null })); errors.clearField(`texts.${b.id}`) }}>
                  {restoreLabel}<span className="sr-only">{` (${b.label})`}</span>
                </button>
              )}
              {extra?.(b.id, level)}
            </div>
            {omitted && <p className="muted m-0">{omittedNote}</p>}
            {warnings.map((w) => <NoticeBox key={w} level="warning" action={w} />)}
            {preview !== '' && <p className="letter-preview"><span className="muted">Vorschau: </span>{preview}</p>}
          </div>
        )
      })}
    </>
  )
}
