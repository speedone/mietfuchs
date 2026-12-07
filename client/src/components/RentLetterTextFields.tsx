// Die freien Texte des Schreibens einer Mieterhöhung (#793): je Baustein ein Feld mit dem geltenden Text, der Ebene, aus
// der er kommt, den Platzhaltern als Chips, dem Knopf, der die Ebene darunter zurückholt, und einer Vorschau. Dieselben
// Felder im Fenster der Mieterhöhung (eigene Texte nur für dieses Schreiben; „Vorlage wiederherstellen“, „Vorlage des
// Objekts entfernen“) und im Fenster der Vorlage in den Einstellungen („Vorgabe wiederherstellen“, Durchsicht K2). Ein
// Betrag, ein Monat oder ein Jahr ohne Platzhalter ist eine Warnung am Feld (`rentTextWarnings`, Durchsicht S2); ein
// geleerter Absatz sagt, dass er entfällt und wie die Ebene darunter zurückkommt (Durchsicht S4).
import { useRef, type ReactNode } from 'react'
import type { RentLetterBlock } from '../types'
import { RENT_LETTER_BLOCKS, RENT_LETTER_FIELDS, RENT_LETTER_REQUIRED, resolveRentTemplate, type RentLetterField } from '../../../shared/rentLetterTexts.ts'
import Field from './Field'
import type { useFormError } from './ErrorSummary'
import { RENT_TEXT_LEVEL_LABELS, rentTextWarnings, setRentText, shownRentText, type RentOwnTexts, type RentTextLevel } from '../rentLetterTextsForm'
import { NoticeBox } from './Notice'

type Props = {
  own: RentOwnTexts
  base: Record<RentLetterBlock, string>
  // Welche Ebene je Baustein gilt; die eigene heißt je nach Fenster anders (`ownLabel`).
  levelOf: (b: RentLetterBlock) => RentTextLevel
  ownLabel?: string
  // Was ein leeres Pflichtfeld zurückholt: die Ebene darunter.
  baseLabel: string
  // Der Knopf, der den eigenen Text verwirft („Vorlage wiederherstellen“ im Fenster, „Vorgabe wiederherstellen“ in den
  // Einstellungen), und der Satz an einem geleerten Absatz (er entfällt; wie die Ebene darunter zurückkommt).
  restoreLabel: string
  omittedNote: string
  // Weitere Knöpfe je Baustein neben den Platzhaltern (im Fenster: „Vorlage des Objekts entfernen“).
  extra?: (b: RentLetterBlock, level: RentTextLevel) => ReactNode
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

export default function RentLetterTextFields({ own, base, levelOf, ownLabel, baseLabel, restoreLabel, omittedNote, extra, values, errors, onChange }: Props) {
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
        const warnings = rentTextWarnings(text)
        const omitted = own[b.id] === '' && !RENT_LETTER_REQUIRED.includes(b.id)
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
