import type { Unit, UnitKind } from './types'
import { kindAt, unitNounOf, type KindUnit } from '../../shared/unitKind.ts'

// Das Wort für eine Einheit nach ihrer Art (#881) mit dem, was die Sätze der Oberfläche brauchen: Geschlecht für die
// Artikel, Genitiv und die Präposition für „in der Wohnung“, „im Lager“, „auf dem Stellplatz“. Das Nomen kommt aus
// `unitNounOf` (shared/unitKind.ts). Ohne gewählte Art „Wohnung“, damit wer nur Wohnungen vermietet nichts merkt.
// Eigenes Modul, weil tenancyModel.ts, unitForm.ts, parkingForm.ts und tenantChange.ts es brauchen und tenancyModel.ts
// selbst aus unitForm.ts liest.
export type UnitWord = { noun: string; gender: 'f' | 'm' | 'n'; genitive: string; prep: 'in' | 'auf' }
const word = (noun: string, gender: UnitWord['gender'], genitive: string, prep: UnitWord['prep'] = 'in'): UnitWord => ({ noun, gender, genitive, prep })
export const UNIT_WORDS: Record<UnitKind, UnitWord> = {
  wohnung: word(unitNounOf('wohnung'), 'f', unitNounOf('wohnung')),
  gewerbe: word(unitNounOf('gewerbe'), 'f', unitNounOf('gewerbe')),
  stellplatz: word(unitNounOf('stellplatz'), 'm', `${unitNounOf('stellplatz')}es`, 'auf'),
  lager: word(unitNounOf('lager'), 'n', `${unitNounOf('lager')}s`),
}
export const FLAT_WORD: UnitWord = UNIT_WORDS.wohnung
// #1097 (Durchsicht C2): Stellplatz, Lager und Gewerbe sind kein Wohnraum; § 556 BGB und die BetrKV gelten dort nicht, die
// Kosten heißen wie im Lexikon „Nebenkosten“. Wohnung und eine Einheit ohne bekannte Art: „Betriebskosten“.
export const nonResidential = (w: UnitWord): boolean => w === UNIT_WORDS.stellplatz || w === UNIT_WORDS.lager || w === UNIT_WORDS.gewerbe
// Ohne gewählte Einheit in einem Objekt mit Einheiten anderer Art.
export const ANY_UNIT_WORD: UnitWord = word('Einheit', 'f', 'Einheit')

export const unitWordOf = (kind: UnitKind | null | undefined): UnitWord => (kind ? UNIT_WORDS[kind] : FLAT_WORD)
// Das Wort einer Einheit am Tag `day`; ein Zimmer hat die Art seiner Wohnung.
export function unitWordAt(units: readonly (Pick<Unit, 'id'> & KindUnit)[], u: KindUnit, day: string): UnitWord {
  const parent = u.parentUnitId ? units.find((x) => x.id === u.parentUnitId) : undefined
  return unitWordOf(kindAt(u, day, parent))
}

// „die Wohnung“, „der Stellplatz“, „das Lager“
export const nominative = (w: UnitWord): string => `${{ f: 'die', m: 'der', n: 'das' }[w.gender]} ${w.noun}`
// „die Wohnung“, „den Stellplatz“, „das Lager“
export const accusative = (w: UnitWord): string => `${{ f: 'die', m: 'den', n: 'das' }[w.gender]} ${w.noun}`
// „der Wohnung“, „dem Stellplatz“, „dem Lager“
export const dative = (w: UnitWord): string => `${w.gender === 'f' ? 'der' : 'dem'} ${w.noun}`
// „der Wohnung“, „des Stellplatzes“, „des Lagers“
export const genitive = (w: UnitWord): string => `${w.gender === 'f' ? 'der' : 'des'} ${w.genitive}`
// „dieser Wohnung“, „diesem Stellplatz“, „diesem Lager“
export const thisDative = (w: UnitWord): string => `${w.gender === 'f' ? 'dieser' : 'diesem'} ${w.noun}`
// „in der Wohnung“, „im Lager“, „auf dem Stellplatz“
export const located = (w: UnitWord): string => (w.prep === 'in' && w.gender !== 'f' ? `im ${w.noun}` : `${w.prep} ${dative(w)}`)
// Der Stamm des Possessivs: „ihr“ (die Wohnung), „sein“ (der Stellplatz, das Lager)
export const its = (w: UnitWord): string => (w.gender === 'f' ? 'ihr' : 'sein')
// Das Pronomen im Dativ: „mit ihr“, „mit ihm“
export const itDative = (w: UnitWord): string => (w.gender === 'f' ? 'ihr' : 'ihm')
// „An der Wohnung“, „Am Stellplatz“, „Am Lager“ (Satzanfang)
export const atDative = (w: UnitWord): string => (w.gender === 'f' ? `An der ${w.noun}` : `Am ${w.noun}`)
// Großer Anfangsbuchstabe für den Satzanfang: „Die Wohnung“, „Der Stellplatz“
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
