// Das Feld „Merkmale“ der Wohnung (#1156): eine Combobox mit Vorschlägen (Muster der APG, `aria-activedescendant` erst nach
// einer Pfeiltaste, wie SearchDialog.tsx) und den gewählten Begriffen als Marken darunter. Zustand hinein, Änderung heraus;
// was ein Text ergibt und was vorgeschlagen wird, steht in unitFeaturesForm.ts.
//
// Beim Verlassen übernimmt das Feld nichts: Die neue Marke schöbe die Felder darunter weg, während jemand sie anklickt. Der
// Text bleibt stehen und zählt beim Speichern mit (`featureText` in unitForm.ts).
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import type { UnitFeatureCount } from '../../../shared/types.ts'
import { andList } from '../../../shared/wording.ts'
import { featureOptions, takeFeatures, unitCountText, type FeatureOption } from '../unitFeaturesForm'
import Field from './Field'
import Term from './Term'

export type FeatureValue = { features: string[]; text: string }
const countText = (n: number): string => (n === 1 ? '1 Merkmal' : `${n} Merkmale`)
const quoted = (names: readonly string[]): string => andList(names.map((n) => `„${n}“`))

export default function FeatureField({ value, used, onChange, error, onFix, id }: {
  value: FeatureValue
  used: readonly UnitFeatureCount[]
  onChange: (value: FeatureValue) => void
  // Aus `useFormError().field('features')`
  error?: string
  onFix?: () => void
  id?: string
}) {
  const uid = useId()
  const input = useRef<HTMLInputElement>(null)
  const pills = useRef<HTMLUListElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [problem, setProblem] = useState<string | null>(null)
  const [status, setStatus] = useState<{ text: string; shown: boolean }>({ text: '', shown: false })
  const options = open ? featureOptions(value.text, value.features, used) : []
  const showList = options.length > 0
  const current = options[active]
  const optionId = (i: number): string => `${uid}-option-${i}`

  // `rest`: was nach dem letzten Komma noch getippt wird
  const take = (text: string, rest = '') => {
    const r = takeFeatures(value.features, text, used)
    setActive(-1)
    setProblem(r.problem)
    if (r.problem !== null) { onChange({ ...value, text: rest === '' ? text : `${text},${rest}` }); return }
    onFix?.()
    if (r.added.length > 0) setStatus({ text: `${quoted(r.added)} hinzugefügt, ${countText(r.features.length)}.`, shown: false })
    else if (r.present.length > 0) setStatus({ text: `${quoted(r.present)} ${r.present.length === 1 ? 'steht' : 'stehen'} schon da.`, shown: true })
    onChange({ features: r.features, text: rest.trimStart() })
  }
  const type = (text: string) => {
    setOpen(true)
    setActive(-1)
    setProblem(null)
    setStatus({ text: '', shown: false })
    const at = text.lastIndexOf(',')
    // Am Handy meldet die Tastatur das Komma nicht als Taste, sondern nur als Text
    if (at >= 0) take(text.slice(0, at), text.slice(at + 1))
    else onChange({ ...value, text })
  }
  // Eine kopierte Spalte oder Aufzählung: Zeilenumbruch, Tab und Semikolon trennen beim Einfügen wie ein Komma. Ein einzeiliges
  // Feld ließe die Umbrüche sonst weg, und aus drei Begriffen würde einer.
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!/[\r\n\t;]/.test(text)) return
    e.preventDefault()
    const { selectionStart, selectionEnd, value: old } = e.currentTarget
    type(old.slice(0, selectionStart ?? old.length) + text.replace(/[\r\n\t;]+/g, ',') + old.slice(selectionEnd ?? old.length))
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = (showList ? options : featureOptions(value.text, value.features, used)).length
      setOpen(true)
      if (n > 0) setActive(e.key === 'ArrowDown' ? (active + 1) % n : active <= 0 ? n - 1 : active - 1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (current) take(current.name)
      else if (value.text.trim() !== '') take(value.text)
    } else if (e.key === 'Escape' && showList) {
      // Sonst schlösse das Seitenfenster darum herum (Drawer.tsx)
      e.preventDefault()
      setOpen(false)
      setActive(-1)
    }
  }
  // Der gewählte Eintrag und die eben geöffnete Liste im Bild, auch über der Tastatur am Handy; jsdom kennt es nicht.
  useEffect(() => { if (showList) list.current?.scrollIntoView?.({ block: 'nearest' }) }, [showList])
  useEffect(() => { if (active >= 0) document.getElementById(`${uid}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' }) }, [active, uid])

  // Verschwindet die Marke unter dem Fokus, geht er an die nächste, sonst ins Feld (wie FilterMarks).
  const removed = useRef<number | null>(null)
  useEffect(() => {
    const at = removed.current
    if (at === null) return
    removed.current = null
    const buttons = [...(pills.current?.querySelectorAll('button') ?? [])]
    ;(buttons[Math.min(at, buttons.length - 1)] ?? input.current)?.focus()
  }, [value.features])
  const remove = (name: string, at: number) => {
    removed.current = at
    const features = value.features.filter((x) => x !== name)
    setStatus({ text: `„${name}“ entfernt, ${features.length === 0 ? 'kein Merkmal' : countText(features.length)}.`, shown: false })
    onFix?.()
    onChange({ ...value, features })
  }
  const noteOf = (o: FeatureOption): string => (o.kind === 'used' ? unitCountText(o.units) : 'Vorschlag')

  return (
    <div className="feature-field">
      <div className="feature-anchor">
        <Field label={<Term id="unitFeatures">Merkmale</Term>} width="l" {...(id ? { id } : {})} onFix={onFix} error={problem ?? error} announce={problem !== null}
          hint="Freiwillig, zum Suchen und Filtern, etwa Balkon oder Einbauküche. Neues mit Enter oder Komma. Ohne Einfluss auf Abrechnung und Miete.">
          {(p) => (
            <input {...p} ref={input} type="text" role="combobox" autoComplete="off" autoCapitalize="none" enterKeyHint="enter" placeholder="z. B. Balkon"
              aria-autocomplete="list" aria-expanded={showList} aria-controls={showList ? `${uid}-list` : undefined} aria-activedescendant={current ? optionId(active) : undefined}
              value={value.text} onChange={(e) => type(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} onClick={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }} />
          )}
        </Field>
        {showList && (
          // Der Fokus bleibt im Feld, auch beim Antippen eines Eintrags
          <div ref={list} role="listbox" id={`${uid}-list`} aria-label="Vorschläge" className="feature-options" onMouseDown={(e) => e.preventDefault()}>
            {options.map((o, i) => (
              <div key={`${o.kind}:${o.name}`} id={optionId(i)} role="option" aria-selected={i === active} className="feature-option" onClick={() => take(o.name)}>
                {o.kind === 'new' ? <span>{`„${o.name}“ neu anlegen`}</span> : <><span>{o.name}</span>{' '}<span className="muted text-s">{noteOf(o)}</span></>}
              </div>
            ))}
          </div>
        )}
      </div>
      {value.features.length > 0 && (
        <ul ref={pills} aria-label="Gewählte Merkmale" className="feature-pills">
          {value.features.map((name, i) => (
            <li key={name}>
              <button type="button" className="btn secondary small rounded-full bg-accent-soft text-accent-strong border-accent" aria-label={`${name}: Merkmal entfernen`} onClick={() => remove(name, i)}>
                {name} <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className={status.shown ? 'muted text-s m-0' : 'sr-only'}>{status.text}</p>
    </div>
  )
}
