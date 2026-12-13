// #947: Die Vorgaben der Anpassung der Vorauszahlung in der Vorlage des Anschreibens (shared/adjustRules.ts), als Felder
// im Seitenfenster der Vorlage aller Objekte und eines Objekts. Reine Logik: Entwurf aus der gespeicherten Ebene, die
// Optionen der Auswahlfelder (der gespeicherte Wert steht immer darin, sonst zeigte der Browser einen anderen), Prüfung
// und der Rumpf für `PUT /api/letter-texts` bzw. `PUT /api/properties/:id/letter-texts`.
import type { AdjustRulesLayer } from '../../shared/types.ts'
import { ADJUST_MIN_MAX_CENTS, ADJUST_STEPS } from '../../shared/adjustRules.ts'
import { fmtEuro, parseEuro } from './api'
import type { Problem } from './formProblems'

export type AdjustRulesLevel = 'installation' | 'property'
export type DirectionChoice = 'inherit' | 'yes' | 'no'
// Schwellen als Text in Euro (leer: die Ebene darüber, bei allen Objekten keine Schwelle); Schritt als Cent oder `inherit`.
export type AdjustRulesDraft = { raise: DirectionChoice; lower: DirectionChoice; raiseMin: string; lowerMin: string; step: string }
export type AdjustRulesFieldKey = 'raiseMin' | 'lowerMin'

const centsText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })

export function adjustRulesDraftOf(layer: AdjustRulesLayer | null | undefined, level: AdjustRulesLevel): AdjustRulesDraft {
  const direction = (v: boolean | null | undefined): DirectionChoice => (v == null ? (level === 'installation' ? 'yes' : 'inherit') : v ? 'yes' : 'no')
  return {
    raise: direction(layer?.raise),
    lower: direction(layer?.lower),
    raiseMin: layer?.raiseMinCents == null ? '' : centsText(layer.raiseMinCents),
    lowerMin: layer?.lowerMinCents == null ? '' : centsText(layer.lowerMinCents),
    step: layer?.stepCents == null ? (level === 'installation' ? '100' : 'inherit') : String(layer.stepCents),
  }
}

// Ja oder nein; am Objekt dazu „wie in der Vorlage“ mit dem Wert, der dann gilt.
export function directionOptions(level: AdjustRulesLevel, inherited: boolean): { value: DirectionChoice; label: string }[] {
  return [
    ...(level === 'property' ? [{ value: 'inherit' as const, label: `Wie in der Vorlage (${inherited ? 'ja' : 'nein'})` }] : []),
    { value: 'yes', label: 'Ja' },
    { value: 'no', label: 'Nein' },
  ]
}

// Die Schritte der Rundung; am Objekt dazu „wie in der Vorlage“. Ein gespeicherter Schritt außerhalb der Liste steht mit
// darin (die Datenbank lässt keinen zu, aber ein Auswahlfeld zeigt sonst stumm den ersten Eintrag).
export function stepOptions(level: AdjustRulesLevel, inheritedCents: number, stored: string): { value: string; label: string }[] {
  const steps = [...ADJUST_STEPS.map(String), ...(stored !== 'inherit' && !ADJUST_STEPS.map(String).includes(stored) ? [stored] : [])]
  return [
    ...(level === 'property' ? [{ value: 'inherit', label: `Wie in der Vorlage (${fmtEuro(inheritedCents)})` }] : []),
    ...steps.map((s) => ({ value: s, label: fmtEuro(Number(s)) })),
  ]
}

const minCents = (text: string): number | null | 'invalid' => {
  if (text.trim() === '') return null
  const cents = parseEuro(text)
  return cents === null || cents < 0 || cents > ADJUST_MIN_MAX_CENTS ? 'invalid' : cents
}

export function adjustRulesProblems(d: AdjustRulesDraft): Problem<AdjustRulesFieldKey>[] {
  const out: Problem<AdjustRulesFieldKey>[] = []
  const max = fmtEuro(ADJUST_MIN_MAX_CENTS)
  if (minCents(d.raiseMin) === 'invalid') out.push({ field: 'raiseMin', short: 'Kein gültiger Betrag', text: `Erhöhung erst ab: Geben Sie einen Betrag von 0 bis ${max} ein, etwa 5,00; leer heißt jede Erhöhung.` })
  if (minCents(d.lowerMin) === 'invalid') out.push({ field: 'lowerMin', short: 'Kein gültiger Betrag', text: `Senkung erst ab: Geben Sie einen Betrag von 0 bis ${max} ein, etwa 5,00; leer heißt jede Senkung.` })
  return out
}

// Der Rumpf nennt jede Angabe: `null` nimmt sie von der Ebene, dann gilt die darüber. Nur nach `adjustRulesProblems` ohne Meldung.
export function adjustRulesBody(d: AdjustRulesDraft): AdjustRulesLayer {
  const direction = (c: DirectionChoice): boolean | null => (c === 'inherit' ? null : c === 'yes')
  const min = (t: string): number | null => { const c = minCents(t); return c === 'invalid' ? null : c }
  return { raise: direction(d.raise), lower: direction(d.lower), raiseMinCents: min(d.raiseMin), lowerMinCents: min(d.lowerMin), stepCents: d.step === 'inherit' ? null : Number(d.step) }
}
