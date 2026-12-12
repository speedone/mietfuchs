import { describe, expect, it } from 'vitest'
import { keepUnitsTogether } from './keepUnits'

const NB = ' '

describe('keepUnitsTogether (#894)', () => {
  it('bindet die Einheit an ihre Zahl und „von“ an die Zahlen', () => {
    expect(keepUnitsTogether('60 von 560 m²')).toBe(`60${NB}von${NB}560${NB}m²`)
  })
  it('bindet Einheiten, Personentage, Zählereinheiten und Prozent', () => {
    expect(keepUnitsTogether('1 von 4 Einheiten')).toBe(`1${NB}von${NB}4${NB}Einheiten`)
    expect(keepUnitsTogether('1.095 von 4.380 Personentagen')).toBe(`1.095${NB}von${NB}4.380${NB}Personentagen`)
    expect(keepUnitsTogether('12,5 von 80 kWh (gemessen)')).toBe(`12,5${NB}von${NB}80${NB}kWh (gemessen)`)
    expect(keepUnitsTogether('50 % vereinbart')).toBe(`50${NB}% vereinbart`)
  })
  it('lässt Datumsbereiche und Text ohne Zahl unberührt', () => {
    expect(keepUnitsTogether('01.01. bis 30.06.')).toBe('01.01. bis 30.06.')
    expect(keepUnitsTogether('laut Einzelabrechnung')).toBe('laut Einzelabrechnung')
    expect(keepUnitsTogether('Direktzuordnung Wohnung 2')).toBe('Direktzuordnung Wohnung 2')
  })
  it('Durchsicht: kein Kleben nach Ordnungszahl oder Datum mit Satzzeichen, ‰ bleibt bei der Zahl', () => {
    expect(keepUnitsTogether('5. Mai 2025')).toBe('5. Mai 2025')
    expect(keepUnitsTogether('bis 30.04., Raum')).toBe('bis 30.04., Raum')
    expect(keepUnitsTogether('12 von 365 ‰ Gradtage')).toBe(`12${NB}von${NB}365${NB}‰ Gradtage`)
  })
})
