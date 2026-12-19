// #1038: Die Termine der Vorlage des Anschreibens (shared/letterDates.ts) als Felder im Seitenfenster der Vorlage aller
// Objekte und eines Objekts. Reine Logik wie adjustRulesForm.ts: Entwurf aus der gespeicherten Ebene, Optionen des
// Monats (der gespeicherte Wert steht immer darin), Prüfung und der Rumpf für `PUT /api/letter-texts` bzw.
// `PUT /api/properties/:id/letter-texts`. Leere Tage heißen: wie die Ebene darüber, zuletzt die Zahlungsfrist.
import type { LetterDatesLayer } from '../../shared/types.ts'
import { ADJUST_FROM_MONTHS_MAX, DEFAULT_ADJUST_FROM_MONTHS, letterDatesProblem, letterDatesRange } from '../../shared/letterDates.ts'
import type { Problem } from './formProblems'

export type LetterDatesLevel = 'installation' | 'property'
export type LetterDatesDraft = { creditDays: string; debitDays: string; adjustFromMonths: string }
export type LetterDatesFieldKey = 'creditDays' | 'debitDays'

export function letterDatesDraftOf(layer: LetterDatesLayer | null | undefined, level: LetterDatesLevel): LetterDatesDraft {
  return {
    creditDays: layer?.creditDays == null ? '' : String(layer.creditDays),
    debitDays: layer?.debitDays == null ? '' : String(layer.debitDays),
    adjustFromMonths: layer?.adjustFromMonths == null ? (level === 'installation' ? String(DEFAULT_ADJUST_FROM_MONTHS) : 'inherit') : String(layer.adjustFromMonths),
  }
}

export const monthsText = (months: number): string =>
  months === 1 ? 'Nächster Monat nach dem Brief' : months === 2 ? 'Übernächster Monat nach dem Brief' : `${months} Monate nach dem Brief`

export function monthOptions(level: LetterDatesLevel, inherited: number): { value: string; label: string }[] {
  const months = Array.from({ length: ADJUST_FROM_MONTHS_MAX }, (_, i) => i + 1)
  return [
    ...(level === 'property' ? [{ value: 'inherit', label: `Wie in der Vorlage (${monthsText(inherited).replace(/^Nächster|^Übernächster/, (w) => w.toLowerCase())})` }] : []),
    ...months.map((m) => ({ value: String(m), label: `${monthsText(m)}${m === DEFAULT_ADJUST_FROM_MONTHS ? ' (Vorgabe)' : ''}` })),
  ]
}

const days = (text: string, key: LetterDatesFieldKey): number | null | 'invalid' => {
  const t = text.trim()
  if (t === '') return null
  if (!/^\d+$/.test(t)) return 'invalid'
  const n = Number(t)
  const [min, max] = letterDatesRange(key)
  return n < min || n > max ? 'invalid' : n
}

export function letterDatesProblems(d: LetterDatesDraft): Problem<LetterDatesFieldKey>[] {
  const out: Problem<LetterDatesFieldKey>[] = []
  for (const key of ['creditDays', 'debitDays'] as const) {
    if (days(d[key], key) === 'invalid') out.push({ field: key, short: 'Keine gültige Zahl', text: `${letterDatesProblem(key)} Leer heißt: nach der Zahlungsfrist.` })
  }
  return out
}

// Der Rumpf nennt jede Angabe: `null` nimmt sie von der Ebene. Bei allen Objekten ist der Monat der Vorgabe keine Angabe.
// Nur nach `letterDatesProblems` ohne Meldung.
export function letterDatesBody(d: LetterDatesDraft, level: LetterDatesLevel): LetterDatesLayer {
  const value = (key: LetterDatesFieldKey): number | null => { const n = days(d[key], key); return n === 'invalid' ? null : n }
  const months = d.adjustFromMonths === 'inherit' ? null : Number(d.adjustFromMonths)
  return {
    creditDays: value('creditDays'),
    debitDays: value('debitDays'),
    adjustFromMonths: level === 'installation' && months === DEFAULT_ADJUST_FROM_MONTHS ? null : months,
  }
}
