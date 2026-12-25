// Konditionen eines Darlehens (#1148, Schritt 5): Sollzins, Art der Tilgung und Monatsrate als Stufen „gültig ab“, ohne React.
// Sie speisen nur die Schätzung (shared/loanEstimate.ts). Das Ende der Zinsbindung der jüngsten Stufe steht im Kopf des
// Fensters (`LoanForm.fixedUntil`, seit Schritt 3), nur die früheren Stufen tragen es hier. **Eine Stufe erbt nichts**: Die
// Schätzung nennt fehlende Angaben, deshalb belegt „+ weitere Konditionen“ die neue Stufe aus der davor.
import { parseEuro } from './api'
import type { Problem } from './formProblems'
import { centsInput } from './installmentForm'
import { parseNumberDe } from '../../shared/numbers.ts'
import { paymentFromInitialRepayment } from '../../shared/loanEstimate.ts'
import { dayAfter, readableOr, rollsToDay } from '../../shared/time/day.ts'
import type { LoanTerm, LoanTermKind } from '../../shared/types.ts'

// `initial`: anfängliche Tilgung in Prozent, nur zum Umrechnen in die Rate; gespeichert wird die Rate.
export type LoanTermForm = { validFrom: string; rate: string; kind: LoanTermKind | ''; payment: string; initial: string; fixedUntil: string }
export type LoanTermField = `term-from-${number}` | `term-rate-${number}` | `term-kind-${number}` | `term-payment-${number}` | `term-initial-${number}` | `term-fixed-${number}`

export const newTermForm = (): LoanTermForm => ({ validFrom: '', rate: '', kind: 'annuity', payment: '', initial: '', fixedUntil: '' })
const rateInput = (milli: number | null): string => (milli === null ? '' : String(milli / 1000).replace('.', ','))
export function termsToForm(terms: readonly LoanTerm[]): LoanTermForm[] {
  const stages = terms.map((t, i): LoanTermForm => ({
    // Einen Tag, den es nicht gibt, zeigt das Datumsfeld leer an (#1394): Leer übernommen fragt das Speichern nach ihm
    validFrom: rollsToDay(t.validFrom) ? t.validFrom : '', rate: rateInput(t.rateMilli), payment: t.paymentCents === null ? '' : centsInput(t.paymentCents), initial: '',
    // Ohne jede Angabe ist die gleichbleibende Rate nur die Vorbelegung (`termsBody`), sonst fehlt die Art sichtbar
    kind: t.repaymentKind ?? (t.rateMilli === null && t.paymentCents === null ? 'annuity' : ''),
    fixedUntil: i === terms.length - 1 ? '' : t.fixedUntil ?? '',
  }))
  // Der erste Abschnitt gilt von Anfang an und zeigt kein „Gilt ab“. Sind nur spätere Konditionen gespeichert, bleibt er leer.
  return terms[0]?.validFrom === null ? stages : [newTermForm(), ...stages]
}
export const hasTerms = (terms: readonly Pick<LoanTerm, 'rateMilli' | 'paymentCents' | 'repaymentKind'>[]): boolean =>
  terms.some((t) => t.rateMilli !== null || t.paymentCents !== null || t.repaymentKind !== null)

// Ein Tag, den es nicht gibt (alter Bestand), belegt nichts vor
const nextDay = (iso: string): string => readableOr(() => dayAfter(iso), '')
type Stages = { terms: LoanTermForm[]; fixedUntil: string }
// Eine neue Stufe schließt an die Zinsbindung der letzten an und übernimmt ihre Werte, auch eine Rate, die erst aus der
// Anfangstilgung gerechnet ist (`amount` wie beim Speichern); ihre eigene Zinsbindung ist offen.
export function addTerm<F extends Stages & { amount: string }>(form: F, amount = form.amount): F {
  const last = form.terms.at(-1) ?? newTermForm()
  const computed = form.terms.length === 1 ? initialPayment(amount, last) : null
  return { ...form, fixedUntil: '', terms: [...form.terms.slice(0, -1), { ...last, fixedUntil: form.fixedUntil }, { ...last, initial: '', payment: computed === null ? last.payment : centsInput(computed), validFrom: form.fixedUntil === '' ? '' : nextDay(form.fixedUntil), fixedUntil: '' }] }
}
export function removeTerm<F extends Stages>(form: F, i: number): F {
  const terms = form.terms.filter((_, k) => k !== i)
  if (i !== form.terms.length - 1) return { ...form, terms }
  // Mit der jüngsten Stufe gilt wieder die Zinsbindung der vorigen
  const last = terms.at(-1) ?? newTermForm()
  return { ...form, fixedUntil: last.fixedUntil, terms: [...terms.slice(0, -1), { ...last, fixedUntil: '' }] }
}
// Rate und Anfangstilgung sind zwei Wege zum selben Wert: Wer das eine tippt, leert das andere. Bei fester Tilgung heißt der
// Betrag etwas anderes als bei gleichbleibender Rate, deshalb leert ihn der Wechsel der Art (nicht das Nachtragen einer fehlenden).
const otherMeaning = (from: LoanTermKind | '', to: LoanTermKind | '' | undefined): boolean => to !== undefined && from !== '' && from !== to && (from === 'linear' || to === 'linear')
export function setTerm<F extends Stages>(form: F, i: number, patch: Partial<LoanTermForm>): F {
  const clear = patch.payment ? { initial: '' } : patch.initial ? { payment: '' } : {}
  return { ...form, terms: form.terms.map((t, k) => (k === i ? { ...t, ...(otherMeaning(t.kind, patch.kind) ? { payment: '', initial: '' } : {}), ...patch, ...clear } : t)) }
}

// Prozent mit höchstens drei Nachkommastellen in Tausendsteln, `null` bei Unlesbarem
function milliOf(text: string): number | null {
  const n = parseNumberDe(text)
  if (n === null || n < 0 || n > 100) return null
  const milli = Math.round(n * 1000)
  return Math.abs(milli - n * 1000) < 1e-6 ? milli : null
}
// Die Monatsrate aus der Anfangstilgung, solange getippt wird; `null`, wenn noch etwas fehlt. Nur bei der ersten Stufe und
// gleichbleibender Rate: Die Anfangstilgung bezieht sich auf den Darlehensbetrag.
export function initialPayment(amount: string, t: LoanTermForm): number | null {
  if (t.kind !== 'annuity' || t.payment.trim() !== '' || t.initial.trim() === '') return null
  const cents = parseEuro(amount)
  const rate = milliOf(t.rate)
  const initial = milliOf(t.initial)
  return cents === null || cents <= 0 || rate === null || initial === null || initial === 0 ? null : paymentFromInitialRepayment(cents, rate, initial)
}

// `report` statt einer Liste: Das Formular sammelt die Meldungen aller Abschnitte.
export function termsBody(form: Stages & { amount: string }, report: (p: Problem<LoanTermField | 'fixedUntil'>) => void): LoanTerm[] {
  const several = form.terms.length > 1
  const seen = new Set<string>()
  return form.terms.map((t, i): LoanTerm => {
    const last = i === form.terms.length - 1
    const name = several ? `${i + 1}. Konditionen: ` : ''
    const fixedUntil = last ? form.fixedUntil : t.fixedUntil
    if (i > 0 && t.validFrom === '') report({ field: `term-from-${i}`, text: `${name}Tragen Sie ein, ab welchem Tag sie gelten.`, short: 'Tag fehlt' })
    else if (seen.has(t.validFrom)) report({ field: `term-from-${i}`, text: `${name}Ab diesem Tag gelten schon andere Konditionen. Ändern Sie einen der Tage.`, short: 'Tag doppelt' })
    seen.add(t.validFrom)
    if (fixedUntil !== '' && t.validFrom !== '' && fixedUntil < t.validFrom) report({ field: last ? 'fixedUntil' : `term-fixed-${i}`, text: `${name}Die Zinsbindung endet, bevor diese Konditionen gelten. Prüfen Sie beide Tage.`, short: 'liegt vor „Gilt ab“' })
    const rateMilli = t.rate.trim() === '' ? null : milliOf(t.rate)
    if (t.rate.trim() !== '' && rateMilli === null) report({ field: `term-rate-${i}`, text: `${name}Geben Sie den Sollzins in Prozent mit Komma ein, höchstens drei Nachkommastellen, etwa 3,125.`, short: 'Sollzins unlesbar' })
    // Endfällig hat keine Rate zu nennen, die Zinsen folgen aus dem Sollzins
    let paymentCents = t.kind === 'bullet' || t.payment.trim() === '' ? null : parseEuro(t.payment)
    if (t.kind !== 'bullet' && t.payment.trim() !== '' && (paymentCents === null || paymentCents <= 0)) report({ field: `term-payment-${i}`, text: `${name}${t.kind === 'linear' ? 'Tilgung im Monat' : 'Monatsrate'}: Geben Sie einen Betrag über null ein.`, short: 'Betrag unlesbar oder null' })
    if (i === 0 && t.kind === 'annuity' && t.payment.trim() === '' && t.initial.trim() !== '') {
      paymentCents = initialPayment(form.amount, t)
      // Ein unlesbarer Sollzins ist schon gemeldet
      if (paymentCents === null && (t.rate.trim() === '' || rateMilli !== null)) report({ field: 'term-initial-0', text: 'Aus der anfänglichen Tilgung wird die Monatsrate gerechnet. Dafür braucht Mietfuchs einen Prozentsatz über null, den Sollzins und den Darlehensbetrag.', short: 'Rate lässt sich nicht rechnen' })
    }
    const empty = rateMilli === null && paymentCents === null
    return { validFrom: t.validFrom || null, rateMilli, paymentCents, repaymentKind: t.kind === '' || (empty && t.kind === 'annuity') ? null : t.kind, fixedUntil: fixedUntil || null }
  }).filter((t) => t.rateMilli !== null || t.paymentCents !== null || t.repaymentKind !== null || t.fixedUntil !== null)
}
