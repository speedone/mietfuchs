// #1038: Die Termine der Vorlage des Anschreibens (shared/letterDates.ts) als Felder im Seitenfenster der Vorlage aller
// Objekte und eines Objekts. Reine Logik wie adjustRulesForm.ts: Entwurf aus der gespeicherten Ebene, Optionen des
// Monats (der gespeicherte Wert steht immer darin), Prüfung und der Rumpf für `PUT /api/letter-texts` bzw.
// `PUT /api/properties/:id/letter-texts`. Leere Tage heißen: wie die Ebene darüber, zuletzt die Zahlungsfrist.
import type { LetterDates, LetterDatesLayer } from '../../shared/types.ts'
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

// Durchsicht: gezählt ab dem Monat des Briefs, nicht ab seinem Tag („3 Monate nach dem Brief“ war mehrdeutig).
export const monthsText = (months: number): string =>
  months === 1 ? 'Nächster Monat nach dem Monat des Briefs' : months === 2 ? 'Übernächster Monat nach dem Monat des Briefs' : `${months}. Monat nach dem Monat des Briefs`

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

export function letterDatesProblems(d: LetterDatesDraft, level: LetterDatesLevel = 'installation'): Problem<LetterDatesFieldKey>[] {
  const out: Problem<LetterDatesFieldKey>[] = []
  const empty = level === 'property' ? 'Leer heißt: wie in der Vorlage.' : 'Leer heißt: nach der Zahlungsfrist.'
  for (const key of ['creditDays', 'debitDays'] as const) {
    if (days(d[key], key) === 'invalid') out.push({ field: key, short: 'Keine gültige Zahl', text: `${letterDatesProblem(key)} ${empty}` })
  }
  return out
}

// Die Tage, mit denen der Entwurf rechnet: eigene, sonst (leer oder ungültig) die geerbten. Für Vorschau und Hinweise.
export function draftDays(d: LetterDatesDraft, inherited: LetterDates): { creditDays: number | null; debitDays: number | null } {
  const pick = (key: LetterDatesFieldKey): number | null => { const n = days(d[key], key); return n === null || n === 'invalid' ? inherited[key] : n }
  return { creditDays: pick('creditDays'), debitDays: pick('debitDays') }
}

// Durchsicht: Woher die Vorgabe für „Ab Monat“ beim Mieter kommt (Objekt, Vorlage, Mietfuchs), und der Satz dazu.
export type AdjustFromRule = { months: number; source: 'property' | 'installation' | 'default' }
export function adjustFromSource(dates: { installation?: LetterDatesLayer | null; property?: LetterDatesLayer | null } | null | undefined): AdjustFromRule {
  const own = dates?.property?.adjustFromMonths
  if (own != null) return { months: own, source: 'property' }
  const all = dates?.installation?.adjustFromMonths
  if (all != null) return { months: all, source: 'installation' }
  return { months: DEFAULT_ADJUST_FROM_MONTHS, source: 'default' }
}
// § 560 Abs. 4 BGB nennt keine Frist; die Anpassung wirkt nur für die Zukunft (BGH VIII ZR 271/10, Leitsatz 2). Der nächste
// Monat geht deshalb nur, wenn der Brief vor der nächsten fälligen Miete ankommt.
export const NEXT_MONTH_HINT = 'Der nächste Monat gilt nur, wenn der Brief dem Mieter vor der nächsten fälligen Miete zugeht; sonst wirkt die Anpassung zurück, und das ist nicht wirksam (§ 560 Abs. 4 BGB, BGH VIII ZR 271/10). Verschicken Sie den Brief dann früh im Monat, oder wählen Sie den übernächsten.'
const SOURCE_LABEL: Record<AdjustFromRule['source'], string> = { default: 'Vorgabe von Mietfuchs', installation: 'Vorgabe der Vorlage', property: 'Vorgabe dieses Objekts' }
export function adjustFromHintText(rule: AdjustFromRule): string {
  const month = rule.months === 1 ? 'der nächste Monat' : rule.months === 2 ? 'der übernächste Monat' : `der ${rule.months}. Monat`
  return `${SOURCE_LABEL[rule.source]}: ${month} nach dem Monat des Briefs. § 560 Abs. 4 BGB nennt keine Frist; früher geht nach AG Mannheim, 8 C 552/06, schon der nächste Fälligkeitstermin.`
}
// Ist im Entwurf der nächste Monat gewählt (selbst oder geerbt)?
export const nextMonthChosen = (d: LetterDatesDraft, inherited: number): boolean => (d.adjustFromMonths === 'inherit' ? inherited : Number(d.adjustFromMonths)) === 1

// Durchsicht: Tage in der Vorlage, die kein Text nutzt (wie der Monat ohne {AnpassungAb}). Erstattung: {Erstattungstag} in
// „Guthaben“ oder „Guthaben nach dem Auszug“; Einzug: {Einzugstag} in „Nachzahlung bei Lastschrift“.
type DatesTexts = { credit: string; creditMovedOut: string; backPaymentDebit: string }
export function datesWithoutPlaceholder(d: { creditDays: number | null; debitDays: number | null }, texts: DatesTexts): LetterDatesFieldKey[] {
  const out: LetterDatesFieldKey[] = []
  if (d.creditDays !== null && !texts.credit.includes('{Erstattungstag}') && !texts.creditMovedOut.includes('{Erstattungstag}')) out.push('creditDays')
  if (d.debitDays !== null && !texts.backPaymentDebit.includes('{Einzugstag}')) out.push('debitDays')
  return out
}
export const DATES_WITHOUT_PLACEHOLDER: Record<LetterDatesFieldKey, string> = {
  creditDays: 'Ihr Text zum Guthaben nennt den Tag der Erstattung nicht. Mit dem Platzhalter {Erstattungstag} steht er im Brief; sonst wirken die Tage der Erstattung nicht.',
  debitDays: 'Ihr Text zur Nachzahlung bei Lastschrift nennt den Tag des Einzugs nicht. Mit dem Platzhalter {Einzugstag} steht er im Brief; sonst wirken die Tage des Einzugs nicht.',
}

// Durchsicht: {Zahlungstag} rechnet ab dem Datum des Briefs, nicht ab dem Zugang. Unter zwei Wochen kann der Tag kurz nach
// dem Zugang oder davor liegen; der Entwurf rät zu einer großzügigen Zahlungsfrist.
export const SHORT_PAY_DAYS = 14
export function shortPayDayHint(deadlineDays: number | null, backPaymentText: string): string | null {
  if (!backPaymentText.includes('{Zahlungstag}')) return null
  const n = deadlineDays && deadlineDays > 0 ? deadlineDays : 30
  if (n >= SHORT_PAY_DAYS) return null
  return `Ihre Zahlungsfrist beträgt ${n} Tage. {Zahlungstag} rechnet ab dem Datum des Briefs; kommt er später an, kann der Tag kurz nach dem Zugang oder sogar vor dem Zugang liegen. Wählen Sie bei einem festen Tag eine großzügige Zahlungsfrist, etwa 30 Tage.`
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
