// Wie die Heizung am Objekt die Einheiten nennt (#881, #882; Durchsicht M1): die Karte „Heizung“ in ihrer Auswahl und
// Frage, der Hinweis `co2.self-supply-mixed` in calc.ts, wenn er sie zitiert. Beide Seiten brauchen dieselbe Regel, sonst
// zitierte der Hinweis eine Beschriftung, die so nicht dasteht.
//
// Gezählt werden die Arten der Einheiten, die heizen können (ohne Stellplatz und Lager); ohne gewählte Art gilt eine
// Einheit als Wohnung. Eine Art: ihr Wort, mehrere: „Einheit“. Wer nur Wohnungen vermietet oder keine Art gewählt hat,
// liest alles wie bisher.

import type { UnitKind } from './types.ts'
import { unitNounOf } from './unitKind.ts'

export type HeatingUnitWords = { one: string; many: string }
export const FLAT_HEATING_WORDS: HeatingUnitWords = { one: 'Wohnung', many: 'Wohnungen' }
const PLURALS: Record<string, string> = { Wohnung: 'Wohnungen', Gewerbeeinheit: 'Gewerbeeinheiten', Einheit: 'Einheiten' }

export function heatingUnitWordsOf(kinds: readonly (UnitKind | null)[]): HeatingUnitWords {
  const nouns = new Set(kinds.filter((k) => k !== 'stellplatz' && k !== 'lager').map((k) => unitNounOf(k)))
  const one = nouns.size === 0 ? 'Wohnung' : nouns.size === 1 ? [...nouns][0] ?? 'Wohnung' : 'Einheit'
  return { one, many: PLURALS[one] ?? `${one}en` }
}

// Die Option „Womit wird geheizt?“ und die Frage nach dem Vertrag. Der Wortlaut ohne Art steht hier wörtlich, damit die
// Wächter ihn finden (ui-labels.test.ts liest den Quelltext der Oberfläche, die diese Funktionen nutzt).
export const perUnitHeatingLabel = (w: HeatingUnitWords = FLAT_HEATING_WORDS): string =>
  'Jede Wohnung hat eine eigene Heizung'.replace('Wohnung', w.one)
export const perUnitContractQuestion = (w: HeatingUnitWords = FLAT_HEATING_WORDS): string =>
  'Wer hat den Vertrag für die Heizung in der Wohnung?'.replace('Wohnung', w.one)
