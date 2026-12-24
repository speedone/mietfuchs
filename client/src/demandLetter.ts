// Die eigenen Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225), ohne DOM. Regeln und Vorgaben in
// shared/demandLetterTexts.ts; eingesetzt in rentLetter.ts, claimLetter.ts und settlementReminder.ts. Ohne eigene Texte
// ergibt jeder Baustein genau, was Mietfuchs schreibt.
import { EPC_PURPOSE_MAX, epcText } from '../../shared/epcQr.ts'
import { DEMAND_LETTER_SETS, mergeDemandLetterTexts, type DemandLetterField, type DemandLetterTexts } from '../../shared/demandLetterTexts.ts'
import { emptyFieldsText } from './letterTextsForm'
import { resolveText } from '../../shared/letterTextSet.ts'
import type { DemandLetterBlock, DemandLetterKind } from './types'

// Was Mietfuchs einsetzt; `Zweck` ist sein eigener Verwendungszweck.
export type DemandValues = Record<DemandLetterField, string>
export type DemandParts = { subject: string; salutation: string; intro: string | null; closing: string | null; greeting: string }

const isBlank = (x: string): boolean => x.trim() === ''

export function demandParts(kind: DemandLetterKind, texts: DemandLetterTexts | undefined, values: DemandValues): DemandParts {
  const set = DEMAND_LETTER_SETS[kind]
  const merged = mergeDemandLetterTexts(kind, texts)
  // Betreff, Anrede und Gruß fehlen nie: Ergibt ein eigener Text eingesetzt nichts, gilt die Vorgabe.
  const required = (b: 'subject' | 'salutation' | 'greeting'): string => {
    const own = resolveText(merged[b], values)
    return isBlank(own) ? resolveText(set.defaults[b], values) : own
  }
  const optional = (b: 'intro' | 'closing'): string | null => {
    const own = resolveText(merged[b], values)
    return isBlank(own) ? null : own
  }
  return { subject: required('subject'), salutation: required('salutation'), intro: optional('intro'), closing: optional('closing'), greeting: required('greeting') }
}

// Nach einer eigenen Einleitung beginnt der feste Satz einen neuen Absatz, also groß; ebenso nach „Hallo Erika!“.
export const afterIntro = (own: Pick<DemandParts, 'intro' | 'salutation'>, sentence: string): string => (own.intro === null && !/[!.?]$/.test(own.salutation.trim()) ? sentence : sentence.charAt(0).toUpperCase() + sentence.slice(1))

export const PURPOSE_TOO_LONG = `Der Verwendungszweck ist mit den eingesetzten Angaben länger als ${EPC_PURPOSE_MAX} Zeichen, mehr übermittelt eine Überweisung nicht. Bitte fassen Sie ihn kürzer.`

// Der Verwendungszweck in Satz und QR-Code. Ohne eigenen Text der von Mietfuchs, unverändert (`build` ohne Umschlag). Mit eigenem
// nur Zeichen einer Überweisung, damit der QR-Code nichts anderes nennt als der Satz; `fits` sagt, ob er hineinpasst. `build`
// baut den Zweck von Mietfuchs so kurz, dass er samt eigenen Worten passt, wo er sich kürzen lässt (claimLetter.ts).
export function demandPurpose(kind: DemandLetterKind, texts: DemandLetterTexts | undefined, values: Omit<DemandValues, 'Zweck'>, build: (wrap: (own: string) => string) => string, fits: (purpose: string) => boolean): { purpose: string; problem: string | null } {
  const template = mergeDemandLetterTexts(kind, texts).purpose
  const plain = (): string => build((x) => x)
  if (template === '{Zweck}') return { purpose: plain(), problem: null }
  const wrap = (x: string): string => epcText(resolveText(template, { ...values, Zweck: x }))
  const purpose = wrap(build(wrap))
  if (purpose === '') return { purpose: plain(), problem: null }
  return { purpose, problem: fits(purpose) ? null : PURPOSE_TOO_LONG }
}

export const DEMAND_FIXED_NOTE = 'Frei formulieren lassen sich Betreff, Anrede, ein Absatz am Anfang, Verwendungszweck, Schluss und Gruß. Den Satz mit dem Stand, Tabelle, Beträge, Zahlungsziel und Bankverbindung schreibt Mietfuchs immer selbst.'
export const DEMAND_LEGAL_NOTE = 'Ob Ihre eigenen Worte eine Mahnung sind oder eine andere Rechtsfolge auslösen, prüft Mietfuchs nicht.'
// Worte, die nach einer Rechtsfolge klingen: derselbe Hinweis am Feld, keine Sperre.
export const demandTextWarnings = (block: DemandLetterBlock, text: string): string[] => [
  ...(/mahn|verzug|zins|gebühr|kündig|gericht|anwalt|inkasso|frist/i.test(text) ? [DEMAND_LEGAL_NOTE] : []),
  ...(block === 'purpose' && !isBlank(text) && epcText(text.replace(/\{[^{}]*\}/g, 'x')) === '' ? [PURPOSE_NOTHING_LEFT] : []),
]
export const PURPOSE_NOTHING_LEFT = 'Keines dieser Zeichen lässt sich mit einer Überweisung übermitteln. Es gilt der Verwendungszweck von Mietfuchs.'

// Platzhalter in den geltenden Texten, für die es bei diesem Schreiben nichts gibt; sie druckten sonst stillschweigend nichts.
export const demandGaps = (kind: DemandLetterKind, texts: DemandLetterTexts | undefined, values: Partial<DemandValues>): string | null =>
  emptyFieldsText(Object.values(mergeDemandLetterTexts(kind, texts)), values, 'im Schreiben')
