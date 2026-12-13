// #947: Vorgaben der Anpassung in der Vorlage des Anschreibens (alle Objekte, Objekt): Entwurf, Auswahl, Prüfung, Rumpf.
import { describe, expect, test } from 'vitest'
import { adjustRulesBody, adjustRulesDraftOf, adjustRulesProblems, directionOptions, stepOptions } from './adjustRulesForm'
import { DEFAULT_ADJUST_RULES } from '../../shared/adjustRules.ts'

describe('Vorgaben der Anpassung (#947)', () => {
  test('alle Objekte: ohne Angabe Ja, Ja, keine Schwelle, 1 €; Optionen ohne „wie in der Vorlage“', () => {
    const d = adjustRulesDraftOf({}, 'installation')
    expect(d).toEqual({ raise: 'yes', lower: 'yes', raiseMin: '', lowerMin: '', step: '100' })
    expect(directionOptions('installation', DEFAULT_ADJUST_RULES.raise).map((o) => o.value)).toEqual(['yes', 'no'])
    expect(stepOptions('installation', DEFAULT_ADJUST_RULES.stepCents, '100').map((o) => o.label.replace(/\u00a0/g, ' '))).toEqual(['1,00 €', '5,00 €', '10,00 €', '20,00 €', '50,00 €'])
  })

  test('Objekt: ohne Angabe „wie in der Vorlage“ mit dem geerbten Wert in der Beschriftung', () => {
    const d = adjustRulesDraftOf({ lower: false, stepCents: 1000 }, 'property')
    expect(d).toEqual({ raise: 'inherit', lower: 'no', raiseMin: '', lowerMin: '', step: '1000' })
    expect(directionOptions('property', false)[0]).toEqual({ value: 'inherit', label: 'Wie in der Vorlage (nein)' })
    expect(stepOptions('property', 500, 'inherit')[0]?.label.replace(/ /g, ' ')).toBe('Wie in der Vorlage (5,00 €)')
  })

  test('der gespeicherte Schritt steht immer in den Optionen', () => {
    expect(stepOptions('property', 100, '3000').map((o) => o.value)).toContain('3000')
  })

  test('Schwellen als Betrag in Euro, leer heißt „Ebene darüber“; Rumpf nennt jede Angabe, `null` für geerbt', () => {
    const d = { raise: 'no' as const, lower: 'inherit' as const, raiseMin: '', lowerMin: '5', step: 'inherit' }
    expect(adjustRulesProblems(d)).toEqual([])
    expect(adjustRulesBody(d)).toEqual({ raise: false, lower: null, raiseMinCents: null, lowerMinCents: 500, stepCents: null })
    expect(adjustRulesBody(adjustRulesDraftOf({ raiseMinCents: 250 }, 'installation'))).toEqual({ raise: true, lower: true, raiseMinCents: 250, lowerMinCents: null, stepCents: 100 })
    expect(adjustRulesDraftOf({ raiseMinCents: 250 }, 'installation').raiseMin).toBe('2,50')
  })

  test('ungültige Schwelle wird am Feld gemeldet', () => {
    const p = adjustRulesProblems({ raise: 'yes', lower: 'yes', raiseMin: 'viel', lowerMin: '2000', step: '100' })
    expect(p.map((x) => x.field)).toEqual(['raiseMin', 'lowerMin'])
  })
})
