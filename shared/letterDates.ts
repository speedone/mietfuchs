// #1038: Termine der Vorlage des Anschreibens, für Server (Anschreiben, `lettersOf`) und Oberfläche (Vorlage, Druck).
// Entwurf mit Rechtslage: docs/superpowers/specs/2026-12-19-vorlage-daten-design.md.
//
// Nachzahlung und Guthaben werden mit Zugang der Abrechnung fällig (BGH VIII ZR 261/07, II. 1 a; § 271 Abs. 1 BGB). Ein Tag
// im Brief ist ein Zahlungsziel bzw. die Ankündigung, wann erstattet wird; einseitig bestimmt setzt er niemanden ohne
// Mahnung in Verzug (BGH III ZR 91/07, Rn. 7). Den Zugang kennt beim Schreiben niemand; gerechnet wird deshalb vom Datum
// des Briefs (Versanddatum, sonst Druck), so liegt jeder Tag nach dem Brief. Der Einzug per Lastschrift bleibt bei
// mindestens 14 Tagen (Vorabankündigung, `DEBIT_MIN_DAYS`).
//
// Die Vorgaben ergeben das Verhalten vor #1038: Erstattung und Einzug nach der Zahlungsfrist, die neue Vorauszahlung ab
// dem übernächsten Monat nach dem Brief.
import type { LetterDates, LetterDatesLayer } from './types.ts'
import { addDaysStrict } from './holidays.ts'

export const DEFAULT_ADJUST_FROM_MONTHS = 2
export const ADJUST_FROM_MONTHS_MAX = 12
export const CREDIT_DAYS_MAX = 365
export const DEBIT_DAYS_MAX = 365
// Wie `DEBIT_MIN_DAYS` in letter.ts (dort für die Rechnung, die auch ältere Anschreiben ohne eigene Tage klemmt).
export const DEBIT_DAYS_MIN = 14
// Wie `{Zahlungsfrist}`: ohne Angabe (oder 0) 30 Tage.
export const FALLBACK_DEADLINE_DAYS = 30

const KEYS = ['creditDays', 'debitDays', 'adjustFromMonths'] as const

// Durchsicht: der Satz „später als …“ zum Versand (Server und Oberfläche), mit dem Monat, den die Vorgabe ergäbe. Die
// Vorgabe von Mietfuchs heißt so, eine eigene heißt „Vorgabe der Vorlage“.
export const adjustRuleText = (months: number, monthLabel: string): string =>
  months === DEFAULT_ADJUST_FROM_MONTHS
    ? `die Vorgabe von Mietfuchs vorsieht (der übernächste Monat nach dem Versand wäre ${monthLabel})`
    : `die Vorgabe der Vorlage vorsieht (der ${months === 1 ? 'nächste' : `${months}.`} Monat nach dem Versand wäre ${monthLabel})`

// Was gilt: je Angabe das Objekt, sonst die Vorlage aller Objekte, sonst die Vorgabe.
export function effectiveLetterDates(installation: LetterDatesLayer | null | undefined, property: LetterDatesLayer | null | undefined): LetterDates {
  return {
    creditDays: property?.creditDays ?? installation?.creditDays ?? null,
    debitDays: property?.debitDays ?? installation?.debitDays ?? null,
    adjustFromMonths: property?.adjustFromMonths ?? installation?.adjustFromMonths ?? DEFAULT_ADJUST_FROM_MONTHS,
  }
}

const deadline = (days: number | null | undefined): number => (days && days > 0 ? days : FALLBACK_DEADLINE_DAYS)
// `{Zahlungstag}`: Datum des Briefs plus Zahlungsfrist.
export const payDateOf = (letterDate: string, deadlineDays: number | null | undefined): string => addDaysStrict(letterDate, deadline(deadlineDays))
// `{Erstattungstag}`: Datum des Briefs plus eigene Tage, sonst die Zahlungsfrist.
export const creditDateOf = (letterDate: string, creditDays: number | null | undefined, deadlineDays: number | null | undefined): string =>
  addDaysStrict(letterDate, creditDays && creditDays > 0 ? creditDays : deadline(deadlineDays))

// Wie die Felder im Fenster heißen (LetterDrawer.tsx), damit eine Meldung das Feld trifft (Durchsicht K2).
const LABELS: Record<(typeof KEYS)[number], string> = {
  creditDays: 'Erstattung nach Tagen',
  debitDays: 'Einzug per Lastschrift nach Tagen',
  adjustFromMonths: 'Neue Vorauszahlung ab',
}
const RANGES: Record<(typeof KEYS)[number], [number, number]> = {
  creditDays: [1, CREDIT_DAYS_MAX],
  debitDays: [DEBIT_DAYS_MIN, DEBIT_DAYS_MAX],
  adjustFromMonths: [1, ADJUST_FROM_MONTHS_MAX],
}
export const letterDatesLabel = (k: (typeof KEYS)[number]): string => LABELS[k]
export const letterDatesRange = (k: (typeof KEYS)[number]): [number, number] => RANGES[k]

// Der Satz zu einer ungültigen Angabe, für Server und Formular.
export function letterDatesProblem(k: (typeof KEYS)[number]): string {
  const [min, max] = RANGES[k]
  if (k === 'debitDays') return `„${LABELS[k]}“ ist eine ganze Zahl von ${min} bis ${max}: Eine Lastschrift muss spätestens 14 Kalendertage vor dem Einzug angekündigt sein.`
  return `„${LABELS[k]}“ ist eine ganze Zahl von ${min} bis ${max}.`
}

// Eine Ebene aus einem Rumpf, geprüft; der Server antwortet bei einer Meldung mit 400. Nach Anwesenheit des Schlüssels:
// `null` nimmt die Angabe der Ebene weg, ein fehlender Schlüssel bleibt, wie er war.
export function parseLetterDates(input: unknown): { dates: LetterDatesLayer } | { error: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Die Termine des Anschreibens fehlen.' }
  const out: LetterDatesLayer = {}
  for (const [key, value] of Object.entries(input)) {
    if (!(KEYS as readonly string[]).includes(key)) return { error: `Einen Termin „${key}“ gibt es im Anschreiben nicht.` }
    const k = key as (typeof KEYS)[number]
    if (value === null) { out[k] = null; continue }
    const [min, max] = RANGES[k]
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return { error: letterDatesProblem(k) }
    out[k] = value
  }
  return { dates: out }
}

// Die Vorgaben in einem Satz, für die Zeile der Vorlage. `null`: alles wie ohne Angabe.
export function letterDatesSummary(d: LetterDates): string | null {
  const parts: string[] = []
  if (d.creditDays !== null) parts.push(`Erstattung ${d.creditDays} Tage nach dem Brief`)
  if (d.debitDays !== null) parts.push(`Einzug ${d.debitDays} Tage nach dem Brief`)
  if (d.adjustFromMonths !== DEFAULT_ADJUST_FROM_MONTHS) parts.push(`neue Vorauszahlung ${d.adjustFromMonths === 1 ? 'ab dem nächsten Monat' : `ab dem ${d.adjustFromMonths}. Monat nach dem Monat des Briefs`}`)
  return parts.length === 0 ? null : parts.join(', ')
}
