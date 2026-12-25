// Vorbehalt je Kostenart beim Abschließen (#1021): Die Rechnung steht noch aus, der Rest wird endgültig abgerechnet
// (BGH VIII ZR 264/12, Leitsatz und Rn. 10). Der Satz im Anschreiben ist fest und kein Baustein mit eigenem Text: Er
// nennt die Kostenarten ausdrücklich, und ohne ihn wäre die Nachberechnung angreifbar.
import { CATEGORIES, GEWERBE_ONLY_CATEGORY, isNotAllocable } from './categories.ts'
import { andList } from './wording.ts'

// Kostenarten, die ein Vorbehalt nennen kann: umlagefähige. „Nur Gewerbe laut Vertrag“ nicht, denn der Satz steht bei jedem
// Mieter, und für Wohnraum gibt es diese Kosten nicht.
export const RESERVABLE_CATEGORIES: readonly string[] = CATEGORIES.filter((c) => !isNotAllocable(c) && c !== GEWERBE_ONLY_CATEGORY)

// Die Kostenarten aus einem Rumpf, je einmal und in der Reihenfolge der Liste; `null` bei etwas anderem.
export function parseReservations(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  if (!value.every((v) => typeof v === 'string' && RESERVABLE_CATEGORIES.includes(v))) return null
  return RESERVABLE_CATEGORIES.filter((c) => value.includes(c))
}

export function reservationParagraph(categories: readonly string[]): string {
  const one = categories.length === 1
  return `Für ${one ? 'die Kostenart' : 'die Kostenarten'} ${andList(categories.map((c) => `„${c}“`))} liegt noch nicht jede Rechnung bzw. jeder Bescheid für diesen Zeitraum vor. ` +
    `Die Abrechnung dieser Kosten bleibt deshalb insoweit vorbehalten: Sobald die Unterlagen vorliegen, erhalten Sie dazu eine Nachberechnung. Daraus kann sich eine Nachzahlung oder ein Guthaben ergeben.`
}
