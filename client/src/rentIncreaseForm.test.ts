// Formularlogik des Seitenfensters „Mieterhöhung“ (#191, PR 2): Vorgaben, Rumpf der Rechnung, Meldungen, Zustand als Wort.
import { describe, expect, it } from 'vitest'
import type { Property, Tenancy, Unit } from './types'
import { FEATURES_HINT, RENT_INCREASE_STATE_BADGES, RENT_INCREASE_STATE_LABELS, emptyFeature, featureDirectionOptions, featureKindOptions, rentCapOptions, tenancyGap, keptValue, rentIncreaseKindOptions, rentIncreaseRequest, rentIncreaseStart, type RentIncreaseValue } from './rentIncreaseForm'

const tenancy = (over: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2020-01', monthlyCents: 50000 }], rentKind: 'free', rentIncreaseExcluded: false, ...over,
})
const unit: Pick<Unit, 'areaM2'> = { areaM2: 61.5 }
const property: Pick<Property, 'rentCapReduced'> = { rentCapReduced: false }

describe('Mieterhöhung: Vorgaben', () => {
  it('nimmt Art nach der Miete, Kappungsgrenze vom Objekt und Fläche der Wohnung', () => {
    const v = rentIncreaseStart(tenancy(), unit, property)
    expect(v.kind).toBe('comparison')
    expect(v.rentCap).toBe('no')
    expect(v.area).toBe('61,5')
    expect(v.receivedOn).toBe('')
    expect(rentIncreaseStart(tenancy({ rentKind: 'index' }), unit, property).kind).toBe('index')
    expect(rentIncreaseStart(tenancy(), unit, { rentCapReduced: null }).rentCap).toBe('unknown')
    expect(rentIncreaseStart(tenancy(), unit, null).rentCap).toBe('unknown')
  })
  it('Auswahllisten enthalten jeden möglichen Wert', () => {
    expect(rentCapOptions().map((o) => o.value)).toEqual(['yes', 'no', 'unknown'])
    expect(rentIncreaseKindOptions().map((o) => o.value)).toEqual(['comparison', 'index'])
    expect(RENT_INCREASE_STATE_LABELS).toEqual({ possible: 'Möglich', notYet: 'Noch nicht möglich', incomplete: 'Angaben fehlen', blocked: 'Nicht möglich', notApplicable: 'Gilt nicht für diese Einheit' })
  })
})

describe('Mieterhöhung: fehlende Angaben sind keine Ablehnung (#793)', () => {
  it('„Angaben fehlen“ steht nicht rot da, nur „Nicht möglich“', () => {
    expect(RENT_INCREASE_STATE_BADGES).toEqual({ possible: 'green', notYet: 'amber', incomplete: 'amber', blocked: 'red', notApplicable: 'amber' })
  })
  it('die Angaben am Mietverhältnis: was fehlt und welches Feld der Sprung zuerst nimmt', () => {
    expect(tenancyGap(tenancy())).toBeNull()
    const both = tenancyGap(tenancy({ rentKind: null, rentIncreaseExcluded: null }))
    expect(both?.field).toBe('rentKind')
    expect(both?.text).toMatch(/„Art der Miete“.*„Schließt der Vertrag Mieterhöhungen aus\?“/)
    expect(tenancyGap(tenancy({ rentKind: undefined }))?.field).toBe('rentKind')
    const exclusion = tenancyGap(tenancy({ rentIncreaseExcluded: undefined }))
    expect(exclusion?.field).toBe('exclusion')
    expect(exclusion?.text).toMatch(/„Schließt der Vertrag Mieterhöhungen aus\?“/)
    expect(exclusion?.text).not.toMatch(/Art der Miete/)
  })
  it('beide Angaben fehlen: „nicht angegeben“ passt zu beiden Feldern (Bedienprüfung B7)', () => {
    expect(tenancyGap(tenancy({ rentKind: null, rentIncreaseExcluded: null }))?.text).toMatch(/nicht angegeben/)
    expect(tenancyGap(tenancy({ rentKind: null, rentIncreaseExcluded: null }))?.text).not.toMatch(/beantwortet/)
    // Nachprüfung K-c: auch wenn nur die Antwort zum Ausschluss fehlt, wie die Auswahl „Nicht angegeben“.
    expect(tenancyGap(tenancy({ rentIncreaseExcluded: null }))?.text).toMatch(/nicht angegeben/)
    expect(tenancyGap(tenancy({ rentIncreaseExcluded: null }))?.text).not.toMatch(/beantwortet/)
  })
  it('schließt der Vertrag Erhöhungen aus, führt der Sprung an diese Antwort, falls sie versehentlich gewählt ist (B5)', () => {
    const excluded = tenancyGap(tenancy({ rentIncreaseExcluded: true }))
    expect(excluded?.field).toBe('exclusion')
    expect(excluded?.title).toMatch(/schließt Mieterhöhungen aus/)
    expect(excluded?.text).toMatch(/Stimmt das nicht/)
    // Fehlt zugleich die Art der Miete, geht der Sprung zuerst dorthin.
    expect(tenancyGap(tenancy({ rentIncreaseExcluded: true, rentKind: null }))?.field).toBe('rentKind')
  })
  it('zurück aus dem Mietverhältnis: Die Art der Erhöhung folgt der neuen Art der Miete, außer sie war eigens gewählt (S2)', () => {
    const before = rentIncreaseStart(tenancy({ rentKind: null }), unit, property)
    const kept = { value: { ...before, comparison: '9,50' }, startKind: before.kind }
    expect(keptValue(kept, tenancy({ rentKind: 'index' }))).toMatchObject({ kind: 'index', comparison: '9,50' })
    expect(keptValue(kept, tenancy({ rentKind: 'free' })).kind).toBe('comparison')
    // Eigens gewählt: bleibt.
    expect(keptValue({ ...kept, value: { ...kept.value, kind: 'index' } }, tenancy({ rentKind: 'free' })).kind).toBe('index')
    const fromIndex = { value: { ...before, kind: 'index' as const }, startKind: 'index' as const }
    expect(keptValue(fromIndex, tenancy({ rentKind: 'free' })).kind).toBe('comparison')
  })
  it('der Zustand des Fensters merkt sich, welche Vergleichsmiete das Formular selbst gesetzt hat', () => {
    expect(rentIncreaseStart(tenancy(), unit, property).comparisonAuto).toBe('')
  })
})

describe('Mieterhöhung: Rumpf der Rechnung', () => {
  const start = (over: Partial<RentIncreaseValue> = {}): RentIncreaseValue => ({ ...rentIncreaseStart(tenancy(), unit, property), ...over })
  it('liest Beträge, Monat und Fläche in deutscher Schreibweise; leer heißt Vorgabe', () => {
    const r = rentIncreaseRequest(start({ comparison: '9,05', rangeHigh: '9,50', requested: '1.050,00', effectiveFrom: '3.2027', receivedOn: '2026-11-20', allStepsEntered: true }))
    expect('body' in r && r.body).toEqual({
      kind: 'comparison', receivedOn: '2026-11-20', effectiveFrom: '2027-03', allStepsEntered: true, residential: false, noThirdPartyFunds: false,
      rentCap: 'no', comparisonCentsPerM2: 905, rangeHighCentsPerM2: 950, areaM2: 61.5, requestedCents: 105000,
    })
  })
  it('meldet unlesbare Angaben am Feld', () => {
    const r = rentIncreaseRequest(start({ comparison: 'neun', area: '0', effectiveFrom: '13.2027' }))
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['effectiveFrom', 'comparison', 'area'])
  })
  it('Indexmiete: Monat, Wert mit höchstens einer Nachkommastelle, Basis leer heißt aktuelle Reihe', () => {
    const r = rentIncreaseRequest(start({ kind: 'index', toMonth: '10.2026', toValue: '106,1', toBase: '' }))
    expect('body' in r && r.body.toIndex).toEqual({ month: '2026-10', value: 106.1, base: 2020 })
    expect('body' in r && r.body.fromIndex).toBeUndefined()
    const bad = rentIncreaseRequest(start({ kind: 'index', toMonth: '10.2026', toValue: '106,15' }))
    expect('problems' in bad && bad.problems.map((p) => p.field)).toEqual(['toValue'])
    const half = rentIncreaseRequest(start({ kind: 'index', fromMonth: '12.2014' }))
    expect('problems' in half && half.problems.map((p) => p.field)).toEqual(['fromValue'])
  })
})

describe('Mieterhöhung: Durchsicht K1, K2', () => {
  const start = (over: Partial<RentIncreaseValue> = {}): RentIncreaseValue => ({ ...rentIncreaseStart(tenancy(), unit, property), ...over })
  it('die Miete am Stichtag geht mit ihrem Tag an den Server', () => {
    const r = rentIncreaseRequest(start({ rentAtCapDate: '480,00', rentAtCapDateOn: '2024-02-01' }))
    expect('body' in r && r.body).toMatchObject({ rentAtCapDateCents: 48000, rentAtCapDateOn: '2024-02-01' })
    const none = rentIncreaseRequest(start())
    expect('body' in none && 'rentAtCapDateOn' in none.body).toBe(false)
  })
  it('ein leeres Basisjahr des Ausgangsindex gilt nicht still als 2020, wenn die Stufe eine andere Basis trägt', () => {
    const v = start({ kind: 'index', fromMonth: '12.2014', fromValue: '106,6', fromBase: '' })
    const r = rentIncreaseRequest(v, { stepBase: 2015 })
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['fromBase'])
    expect('problems' in r && r.problems[0]?.text).toMatch(/2015/)
    const same = rentIncreaseRequest(v, { stepBase: 2020 })
    expect('body' in same && same.body.fromIndex).toEqual({ month: '2014-12', value: 106.6, base: 2020 })
    const given = rentIncreaseRequest({ ...v, fromBase: '2015' }, { stepBase: 2015 })
    expect('body' in given && given.body.fromIndex?.base).toBe(2015)
  })
})

describe('Mieterhöhung: Merkmale mit Zu- und Abschlag (#831)', () => {
  const start = (over: Partial<RentIncreaseValue> = {}): RentIncreaseValue => ({ ...rentIncreaseStart(tenancy(), unit, property), comparison: '9,00', ...over })
  it('beginnt ohne Merkmale; ohne Merkmale und mit leerer Zeile geht nichts davon an den Server', () => {
    expect(start().features).toEqual([])
    const none = rentIncreaseRequest(start())
    expect('body' in none && 'features' in none.body).toBe(false)
    const blank = rentIncreaseRequest(start({ features: [emptyFeature()] }))
    expect('body' in blank && 'features' in blank.body).toBe(false)
  })
  it('liest Prozent mit bis zu zwei Nachkommastellen und Euro je m², das Vorzeichen aus Zuschlag oder Abschlag', () => {
    const r = rentIncreaseRequest(start({ features: [
      { ...emptyFeature(), label: ' Bad 2024 modernisiert ', direction: 'surcharge', kind: 'percent', amount: '2,5' },
      { ...emptyFeature(), label: 'Einfachverglasung', direction: 'deduction', kind: 'perM2', amount: '0,30' },
      { ...emptyFeature(), label: 'Bad vom Mieter', direction: 'surcharge', kind: 'percent', amount: '10', byTenant: true },
    ] }))
    expect('body' in r && r.body.features).toEqual([
      { label: 'Bad 2024 modernisiert', kind: 'percent', amount: 250, byTenant: false },
      { label: 'Einfachverglasung', kind: 'perM2', amount: -30, byTenant: false },
      { label: 'Bad vom Mieter', kind: 'percent', amount: 1000, byTenant: true },
    ])
  })
  it('meldet halbe Zeilen und unlesbare Werte am Feld der Zeile', () => {
    const r = rentIncreaseRequest(start({ features: [
      { ...emptyFeature(), label: '', amount: '5' },
      { ...emptyFeature(), label: 'Aufzug', amount: '' },
      { ...emptyFeature(), label: 'Lärm', amount: '2,555' },
      { ...emptyFeature(), label: 'Garten', kind: 'perM2', amount: 'viel' },
      { ...emptyFeature(), label: 'Keller', amount: '0' },
    ] }))
    expect('problems' in r && r.problems.map((p) => p.field)).toEqual(['features.0.label', 'features.1.amount', 'features.2.amount', 'features.3.amount', 'features.4.amount'])
    expect('problems' in r && r.problems[0]?.text).toMatch(/^Merkmal 1, Bezeichnung: /)
  })
  it('nur bei der Vergleichsmiete; bei der Indexmiete bleiben die Merkmale im Fenster, gehen aber nicht mit', () => {
    const r = rentIncreaseRequest(start({ kind: 'index', features: [{ ...emptyFeature(), label: 'Balkon', amount: '5' }] }))
    expect('problems' in r || 'features' in r.body).toBe(false)
  })
  it('vom Mieter geschaffen: der Wert darf fehlen und geht als 0 mit (Durchsicht S3)', () => {
    const r = rentIncreaseRequest(start({ features: [{ ...emptyFeature(), label: 'Bad', amount: '', byTenant: true }] }))
    if (!('body' in r)) throw new Error(JSON.stringify(r.problems))
    expect(r.body.features).toEqual([{ label: 'Bad', kind: 'percent', amount: 0, byTenant: true }])
    const typed = rentIncreaseRequest(start({ features: [{ ...emptyFeature(), label: 'Bad', amount: 'viel', byTenant: true }] }))
    expect('problems' in typed && typed.problems.map((p) => p.field)).toEqual(['features.0.amount'])
  })
  it('der Hinweis sagt, dass auch der Ausgangswert die Wohnung ohne die Ausstattung des Mieters betrifft (Durchsicht S2)', () => {
    expect(FEATURES_HINT).toMatch(/Ausgangswert[^.]*ohne/)
    expect(FEATURES_HINT).toMatch(/prüft Mietfuchs nicht/)
  })
  it('Auswahllisten enthalten jeden möglichen Wert', () => {
    expect(featureDirectionOptions().map((o) => o.value)).toEqual(['surcharge', 'deduction'])
    expect(featureKindOptions().map((o) => o.value)).toEqual(['percent', 'perM2'])
  })
})
