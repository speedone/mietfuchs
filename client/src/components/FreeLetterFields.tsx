// Die Felder eines freien Briefs (#1226): Betreff, Anrede, Text und Gruß, je mit den Platzhaltern als Chips. Der Text steht
// so im Feld, wie er in der Vorlage gespeichert wird; was der Empfänger bekommt, zeigt die Vorschau des Fensters.
import { useRef } from 'react'
import { freeLetterSet } from '../../../shared/freeLetter.ts'
import { fieldsFor } from '../../../shared/letterTextSet.ts'
import type { FreeLetterAudience, FreeLetterBlock, FreeLetterTexts } from '../../../shared/types.ts'
import { insertToken } from '../letterTextsForm'
import type { useFormError } from './ErrorSummary'
import Field from './Field'

export default function FreeLetterFields({ audience, texts, errors, onChange, subjectRequired = true, offered = () => true }: {
  audience: FreeLetterAudience
  texts: FreeLetterTexts
  errors: ReturnType<typeof useFormError<string>>
  onChange: (next: FreeLetterTexts) => void
  // Eine Vorlage braucht keinen Betreff, ein Brief zum Drucken schon
  subjectRequired?: boolean
  // Welche Platzhalter als Chip angeboten werden; eintippen lässt sich jeder
  offered?: (field: string) => boolean
}) {
  const refs = useRef<Partial<Record<FreeLetterBlock, HTMLTextAreaElement | HTMLInputElement | null>>>({})
  const set = freeLetterSet(audience)
  const change = (b: FreeLetterBlock, text: string) => { onChange({ ...texts, [b]: text }); errors.clearField(`texts.${b}`) }
  function insert(b: FreeLetterBlock, field: string) {
    const el = refs.current[b]
    const at = texts[b].length
    const result = insertToken(texts[b], el?.selectionStart ?? at, el?.selectionEnd ?? at, `{${field}}`)
    change(b, result.text)
    requestAnimationFrame(() => {
      refs.current[b]?.focus()
      refs.current[b]?.setSelectionRange(result.caret, result.caret)
    })
  }
  return (
    <>
      {set.blocks.map((b) => (
        <div key={b.id} className="letter-edit">
          <Field label={b.label} width="full" required={b.id === 'body' || (b.id === 'subject' && subjectRequired)} {...errors.field(`texts.${b.id}`)}
            {...(b.id === 'body' ? { hint: 'Eine Leerzeile beginnt einen neuen Absatz. Die Platzhalter setzt Mietfuchs beim Drucken ein.' } : {})}>
            {b.multiline
              ? <textarea ref={(el) => { refs.current[b.id] = el }} rows={12} value={texts[b.id]} onChange={(e) => change(b.id, e.target.value)} />
              : <input ref={(el) => { refs.current[b.id] = el }} value={texts[b.id]} onChange={(e) => change(b.id, e.target.value)} />}
          </Field>
          {b.id !== 'greeting' && (
            <div className="letter-chips" role="group" aria-label={`Platzhalter für ${b.label}`}>
              {fieldsFor(set, b.id).filter((f) => offered(f.id)).map((f) => (
                <button key={f.id} type="button" className="chip-button" title={f.label} onClick={() => insert(b.id, f.id)}>{`{${f.id}}`}</button>
              ))}
            </div>
          )}
        </div>
      ))}
    </>
  )
}
