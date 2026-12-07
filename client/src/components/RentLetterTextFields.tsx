// Die freien Texte des Schreibens einer Mieterhöhung (#793): je Baustein ein Feld mit dem geltenden Text, der Ebene, aus
// der er kommt, den Platzhaltern als Chips, „Vorgabe wiederherstellen“ und einer Vorschau. Dieselben Felder im Fenster der
// Mieterhöhung (eigene Texte nur für dieses Schreiben) und im Fenster der Vorlage (alle Objekte, ein Objekt).
import { useRef } from 'react'
import type { RentLetterBlock } from '../types'
import { RENT_LETTER_BLOCKS, RENT_LETTER_FIELDS, RENT_LETTER_REQUIRED, resolveRentTemplate, type RentLetterField } from '../../../shared/rentLetterTexts.ts'
import Field from './Field'
import type { useFormError } from './ErrorSummary'
import { RENT_TEXT_LEVEL_LABELS, setRentText, shownRentText, type RentOwnTexts, type RentTextLevel } from '../rentLetterTextsForm'

type Props = {
  own: RentOwnTexts
  base: Record<RentLetterBlock, string>
  // Welche Ebene je Baustein gilt; die eigene heißt je nach Fenster anders (`ownLabel`).
  levelOf: (b: RentLetterBlock) => RentTextLevel
  ownLabel?: string
  // Was „Vorgabe wiederherstellen“ zurückholt: die Ebene darunter.
  baseLabel: string
  values: Record<RentLetterField, string>
  errors: ReturnType<typeof useFormError<string>>
  onChange: (next: (old: RentOwnTexts) => RentOwnTexts) => void
}

// Fügt einen Platzhalter an der Einfügemarke ein (wie `insertField` des Anschreibens).
function insertToken(text: string, start: number, end: number, token: string): { text: string, caret: number } {
  const a = Math.max(0, Math.min(start, text.length))
  const z = Math.max(a, Math.min(end, text.length))
  return { text: text.slice(0, a) + token + text.slice(z), caret: a + token.length }
}

export default function RentLetterTextFields({ own, base, levelOf, ownLabel, baseLabel, values, errors, onChange }: Props) {
  const refs = useRef<Partial<Record<RentLetterBlock, HTMLTextAreaElement | HTMLInputElement | null>>>({})

  function insert(block: RentLetterBlock, field: RentLetterField) {
    const el = refs.current[block]
    const text = shownRentText(own, base, block)
    const at = el ? { start: el.selectionStart ?? text.length, end: el.selectionEnd ?? text.length } : { start: text.length, end: text.length }
    const result = insertToken(text, at.start, at.end, `{${field}}`)
    onChange((o) => setRentText(o, base, block, result.text))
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
      {RENT_LETTER_BLOCKS.map((b) => {
        const text = shownRentText(own, base, b.id)
        const level = levelOf(b.id)
        const levelText = level === 'own' && ownLabel ? ownLabel : RENT_TEXT_LEVEL_LABELS[level]
        const emptyMeans = RENT_LETTER_REQUIRED.includes(b.id) ? `Leer heißt: ${baseLabel}.` : 'Leer heißt: weglassen.'
        const preview = resolveRentTemplate(text, values)
        const set = (t: string) => { onChange((o) => setRentText(o, base, b.id, t)); errors.clearField(`texts.${b.id}`) }
        return (
          <div key={b.id} className="letter-edit">
            <Field label={b.label} width="full" hint={`Erscheint ${b.when}. Es gilt: ${levelText}. ${emptyMeans}`} {...errors.field(`texts.${b.id}`)}>
              {b.multiline
                ? <textarea ref={(el) => { refs.current[b.id] = el }} rows={3} value={text} onChange={(e) => set(e.target.value)} />
                : <input ref={(el) => { refs.current[b.id] = el }} value={text} onChange={(e) => set(e.target.value)} />}
            </Field>
            <div className="letter-chips" role="group" aria-label={`Platzhalter für ${b.label}`}>
              {RENT_LETTER_FIELDS.map((f) => (
                <button key={f.id} type="button" className="chip-button" title={f.label} onClick={() => insert(b.id, f.id)}>{`{${f.id}}`}</button>
              ))}
              {own[b.id] !== null && (
                <button type="button" className="btn small ghost" onClick={() => { onChange((o) => ({ ...o, [b.id]: null })); errors.clearField(`texts.${b.id}`) }}>
                  Vorgabe wiederherstellen<span className="sr-only">{` (${b.label})`}</span>
                </button>
              )}
            </div>
            {preview !== '' && <p className="letter-preview"><span className="muted">Vorschau: </span>{preview}</p>}
          </div>
        )
      })}
    </>
  )
}
