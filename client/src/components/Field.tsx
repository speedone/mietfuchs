import { cloneElement, createContext, isValidElement, useContext, useId, useLayoutEffect, type ReactElement, type ReactNode } from 'react'

// Ein Feld (#346, Schritt 3; Spezifikation Abschnitt 3 „Feld“, nach GOV.UK). Von oben nach unten:
// Beschriftung (fett, in Textfarbe, am Pflichtfeld ein Sternchen), Hinweis (grau,
// ein Satz), Fehler (rot, mit ⚠ und für Vorleser „Fehler:“), dann das Eingabefeld. Das Feld vergibt `id`,
// `aria-labelledby`, `aria-describedby` (Hinweis und Fehler) und `aria-invalid` selbst, damit keine Seite
// sie vergisst. Vorbild war das IBAN-Feld (IbanInput.tsx), das selbst darauf aufbaut.
//
// Das Ganze ist ein `<label class="field">` wie bisher, damit Raster, Zeilen und Seitenfenster es wie jedes
// andere Feld setzen; benannt wird das Eingabefeld aber nur durch die Beschriftung (`aria-labelledby`), sonst
// gehörten Hinweis und Fehler zu seinem Namen und würden doppelt vorgelesen.
//
// Das Kind ist ein Eingabefeld (`<input>`, `<select>`, `<textarea>`), dem die Angaben angehängt werden, oder
// eine Funktion, die sie bekommt und selbst weiterreicht (für Bausteine wie MonthField). Mit `onFix` (aus
// `useFormError().field(…)`) verschwindet die Meldung, sobald der Nutzer das Feld ändert.
//
// Pflichtfelder (`required`) tragen ein Sternchen hinter der Beschriftung: Das ist das Muster, das Vermieter aus
// Formularen kennen, und die Legende „* Pflichtangabe“ erklärt es (WCAG 3.3.2). Das Sternchen ist für Vorleser
// ausgeblendet und steht außerhalb der Beschriftung, die das Feld benennt; ihnen sagt das HTML-Attribut
// `required` am Eingabefeld, dass es Pflicht ist. Die Prüfung des Browsers greift dadurch nicht vor unserer:
// Ein `<form>` trägt immer `noValidate` (Wächter in uiRules.test.ts), ohne `<form>` prüft der Browser nie.
// Gestaltet wird nie über `:invalid` oder `:required`, sonst stünden leere Pflichtfelder beim Öffnen rot da;
// markiert wird nur über `aria-invalid`.
export type FieldControlProps = {
  id: string
  'aria-labelledby': string
  'aria-describedby'?: string
  'aria-invalid'?: true
  required?: true
}

// Die Legende zum Sternchen. Ein Seitenfenster zeigt sie selbst, sobald darin ein Pflichtfeld steht (die Felder
// melden sich über `RequiredScope` an); eine Karte mit Pflichtfeld setzt `<RequiredLegend />` über ihre Felder.
export const RequiredScope = createContext<(() => () => void) | null>(null)
export function RequiredLegend({ className }: { className?: string }) {
  return <p className={className ? `muted text-xs m-0 ${className}` : 'muted text-xs m-0'}><span aria-hidden="true" className="text-red">*</span> Pflichtangabe</p>
}

// Das Sternchen an der Legende einer Gruppe, die kein `<Field>` ist (Auswahlknöpfe); meldet sich wie ein Pflichtfeld am Fenster an.
// Die Auswahlknöpfe selbst tragen `required`.
export function RequiredMark() {
  const register = useContext(RequiredScope)
  useLayoutEffect(() => register?.(), [register])
  return <span aria-hidden="true" className="text-red"> *</span>
}

export type FieldWidth = 's' | 'm' | 'l' | 'full'

// Die Vorgabe nach Feldart, dieselbe wie die Regeln in tw.css (`.field:has(…)`), die auch für ein `label.field` von
// Hand gelten: Datum, Uhrzeit, Beträge und Zahlen kurz, ein Textfeld (`<textarea>`) voll, ein Auswahlfeld so breit
// wie sein längster Eintrag (mindestens kurz), alles andere lang. Ein Baustein als Funktion (MonthField,
// IbanInput) nennt seine Stufe selbst (Wächter in uiRules.test.ts).
export function widthOf(width: FieldWidth | undefined, children: Props['children']): FieldWidth | 'select' {
  if (width) return width
  if (!isValidElement(children)) return 'l'
  const props = children.props as { type?: unknown; inputMode?: unknown }
  if (children.type === 'textarea') return 'full'
  if (children.type === 'select') return 'select'
  if (children.type === 'input' && (props.type === 'date' || props.type === 'time' || props.inputMode === 'decimal' || props.inputMode === 'numeric')) return 's'
  return 'l'
}

type Props = {
  label: ReactNode
  /** Pflichtangabe: Sternchen hinter der Beschriftung und `required` am Eingabefeld; genau die Felder, die die Prüfung verlangt. */
  required?: boolean
  hint?: ReactNode
  /** Ein Hinweis zum Eingetragenen, der nicht hindert (etwa dieselbe Mieternummer an einem anderen Mietverhältnis, #902):
   *  hervorgehoben wie eine Warnung (`field-message is-notice`, Farbe der Hinweise), angesagt über `aria-describedby`. */
  notice?: string
  /** Die kurze Meldung am Feld („Datum fehlt“), am besten aus `useFormError().field(…)`. */
  error?: string
  /** Die `id` des Eingabefelds; aus `useFormError().field(…)`, damit die Sammelmeldung darauf zeigen kann. */
  id?: string
  onFix?: () => void
  /** Liest der Bildschirmleser die Meldung sofort vor, auch ohne Sammelmeldung (Prüfung beim Verlassen). */
  announce?: boolean
  /** Breitenstufe (#346 Schritt 7b): `s` kurz (Betrag, Datum, Monat, PLZ, Fläche, Zählerstand), `m` mittel,
   *  `l` lang (Adresse, Name, Bezeichnung), `full` volle Breite. Ohne Angabe die Vorgabe nach Feldart (`widthOf`);
   *  bei einem Auswahlfeld ist die Stufe nur die Mindestbreite, es wird so breit wie sein längster Eintrag. */
  width?: FieldWidth
  className?: string
  children: ReactElement<Record<string, unknown>> | ((props: FieldControlProps) => ReactNode)
}

export default function Field({ label, required, hint, notice, error, id, onFix, announce, width, className, children }: Props) {
  const own = useId()
  const inputId = id ?? `${own}-input`
  const labelId = `${own}-label`
  const hintId = hint ? `${own}-hint` : undefined
  const noticeId = notice ? `${own}-notice` : undefined
  const errorId = error ? `${own}-error` : undefined
  const extra = isValidElement(children) ? (children.props['aria-describedby'] as string | undefined) : undefined
  const describedBy = [hintId, noticeId, errorId, extra].filter(Boolean).join(' ') || undefined
  const control: FieldControlProps = {
    id: inputId,
    'aria-labelledby': labelId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(required ? { required: true as const } : {}),
  }
  const register = useContext(RequiredScope)
  useLayoutEffect(() => (required && register ? register() : undefined), [required, register])
  const stage = widthOf(width, children)
  const classes = ['field', stage === 'select' ? '' : `width-${stage}`, className ?? ''].filter(Boolean).join(' ')
  return (
    <label className={classes} onChange={onFix ? () => onFix() : undefined}>
      <span>
        <span id={labelId}>{label}</span>
        {required && <span aria-hidden="true" className="text-red"> *</span>}
      </span>
      {hint && <small id={hintId} className="muted">{hint}</small>}
      {notice && <span id={noticeId} className="field-message is-notice"><span aria-hidden="true">⚠ </span><span className="sr-only">Hinweis: </span>{notice}</span>}
      {error && <FieldMessage id={errorId} error={error} announce={announce} />}
      {typeof children === 'function' ? children(control) : cloneElement(children, control)}
    </label>
  )
}

// Die Meldung am Feld allein, für ein Eingabefeld ohne eigenes `<Field>` mitten im Text (der Entwurf am Feld,
// etwa „✎ anpassen“ der Vorauszahlung, UI-Durchsicht H4). Dort gibt es keine Sammelmeldung; mit `announce`
// liest der Bildschirmleser die Meldung sofort vor.
export function FieldMessage({ id, error, announce, className }: { id?: string; error: string; announce?: boolean; className?: string }) {
  return (
    <span id={id} className={className ? `field-message is-error ${className}` : 'field-message is-error'} role={announce ? 'alert' : undefined}>
      <span aria-hidden="true">⚠ </span><span className="sr-only">Fehler: </span>{error}
    </span>
  )
}
