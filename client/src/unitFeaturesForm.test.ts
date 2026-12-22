// Merkmale der Wohnung im Formular (#1156): was ein getippter Text ergibt und welche Vorschläge dazu stehen.
import { describe, expect, test } from 'vitest'
import { FEATURE_MAX_LENGTH, FEATURES_PER_UNIT } from '../../shared/unitFeatures.ts'
import { createdFeaturesText, featureOptions, STARTER_FEATURES, takeFeatures } from './unitFeaturesForm'
import { buildUnitBody, EMPTY_UNIT_FORM, unitToForm } from './unitForm'

const used = [{ name: 'balkon', units: 1 }, { name: 'Große Küche', units: 3 }]

describe('getippter Text wird zu Merkmalen', () => {
  test('neuer Begriff, getrimmt; ein bekannter in seiner Schreibweise, auch aus der Startliste', () => {
    expect(takeFeatures([], '  Kamin   ofen ', used)).toEqual({ features: ['Kamin ofen'], added: ['Kamin ofen'], present: [], problem: null })
    expect(takeFeatures(['Kamin'], 'BALKON', used).features).toEqual(['Kamin', 'balkon'])
    expect(takeFeatures([], 'dusche', used).features).toEqual(['Dusche'])
  })
  test('Komma trennt; schon Eingetragenes kommt nicht doppelt und wird genannt; leer ändert nichts', () => {
    expect(takeFeatures(['balkon'], 'Keller, Balkon,', used)).toEqual({ features: ['balkon', 'Keller'], added: ['Keller'], present: ['balkon'], problem: null })
    expect(takeFeatures(['balkon'], ' , ', used)).toEqual({ features: ['balkon'], added: [], present: [], problem: null })
  })
  test('zu lang oder zu viele: nichts wird übernommen, der Satz sagt warum', () => {
    const long = takeFeatures(['balkon'], `Keller, ${'x'.repeat(FEATURE_MAX_LENGTH + 1)}`, used)
    expect(long.features).toEqual(['balkon'])
    expect(long.problem).toContain(`höchstens ${FEATURE_MAX_LENGTH} Zeichen`)
    const full = Array.from({ length: FEATURES_PER_UNIT }, (_, i) => `M${i}`)
    expect(takeFeatures(full, 'eins mehr', used).problem).toContain(`höchstens ${FEATURES_PER_UNIT} Merkmale`)
    expect(takeFeatures(full, 'm3', used).problem).toBeNull()
  })
})

describe('Vorschläge', () => {
  test('ohne Text: zuerst die benutzten, häufige vorn, dann die Startliste; Gewähltes fehlt', () => {
    const list = featureOptions('', ['Dusche'], used)
    expect(list.slice(0, 2)).toEqual([{ kind: 'used', name: 'Große Küche', units: 3 }, { kind: 'used', name: 'balkon', units: 1 }])
    expect(list.slice(2).every((o) => o.kind === 'start')).toBe(true)
    // „Balkon“ steht als benutzter Begriff da und nicht ein zweites Mal aus der Startliste
    expect(list.filter((o) => o.name.toLowerCase() === 'balkon')).toHaveLength(1)
    expect(list.some((o) => o.name === 'Dusche')).toBe(false)
  })
  test('mit Text: ohne Umlaut und mitten im Wort; ein neuer Begriff steht als letzter da', () => {
    expect(featureOptions('kuche', [], used)).toEqual([{ kind: 'used', name: 'Große Küche', units: 3 }, { kind: 'start', name: 'Einbauküche' }, { kind: 'new', name: 'kuche' }])
    // Genau getroffen: kein „neu anlegen“
    expect(featureOptions('BALKON', [], used)).toEqual([{ kind: 'used', name: 'balkon', units: 1 }])
    expect(featureOptions('balkon', ['balkon'], used)).toEqual([])
    expect(featureOptions('x'.repeat(50), [], used)).toEqual([])
  })
  test('die Startliste ist kurz und hält ihre eigenen Regeln ein', () => {
    expect(STARTER_FEATURES.length).toBeLessThanOrEqual(12)
    expect(takeFeatures([], STARTER_FEATURES.join(','), []).features).toEqual([...STARTER_FEATURES])
  })
})

describe('Formular der Wohnung', () => {
  const form = { ...EMPTY_UNIT_FORM, name: 'EG', areaM2: '50' }
  const body = (f: typeof form) => { const r = buildUnitBody(f); return 'body' in r ? r.body : expect.fail(JSON.stringify(r.problems)) }
  test('hin und zurück; ohne Merkmale eine leere Liste', () => {
    expect(body(form).features).toEqual([])
    const f = unitToForm({ id: 'u', propertyId: 'p', name: 'EG', areaM2: 50, participates: true, features: ['Balkon'] })
    expect(f.features).toEqual(['Balkon'])
    expect(f.featureText).toBe('')
  })
  test('ein getippter, noch nicht übernommener Begriff geht beim Speichern nicht verloren', () => {
    expect(body({ ...form, features: ['Balkon'], featureText: 'keller' }).features).toEqual(['Balkon', 'Keller'])
    const bad = buildUnitBody({ ...form, featureText: 'x'.repeat(41) })
    expect('problems' in bad && bad.problems[0]?.field).toBe('features')
  })
})

describe('beim Speichern noch getippt', () => {
  test('ein neuer Begriff steht in der Meldung, ein benutzter oder schon gewählter nicht', () => {
    expect(createdFeaturesText({ features: [], featureText: 'Kel' }, ['Keller'])).toBe('Merkmal „Kel“ neu angelegt.')
    expect(createdFeaturesText({ features: ['Kel'], featureText: 'keller, kel, Kamin, Sauna' }, ['Keller'])).toBe('Merkmale „Kamin“ und „Sauna“ neu angelegt.')
    expect(createdFeaturesText({ features: ['Kamin'], featureText: '' }, [])).toBeNull()
    expect(createdFeaturesText({ features: [], featureText: 'KELLER' }, ['Keller'])).toBeNull()
  })
})

test('ein Text nur aus unsichtbaren Zeichen ist kein Merkmal und wird nicht still verschluckt', () => {
  expect(takeFeatures([], '\u200b', used).problem).toMatch(/braucht einen Namen/)
  expect(takeFeatures([], 'Kamin,\u200b', used)).toMatchObject({ features: ['Kamin'], problem: null })
})
