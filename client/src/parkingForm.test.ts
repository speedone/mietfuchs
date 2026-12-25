// Stellplatz am Mietverhältnis (#829), die Seite der Oberfläche: Auswahl, Formular aus dem Gespeicherten und Rumpf.
import { describe, expect, test } from 'vitest'
import { PARKING_HINTS, PARKING_OPTIONS, parkingBody, parkingFormOf, parkingHints, parkingNoneHint, parkingOptions, parkingUnitChoices, parkingUnitHint, parkingUnitSuggestion, withParkingUnit } from './parkingForm'
import { unitWordOf } from './unitWord'
import type { Tenancy, Unit } from './types'

const stored = (patch: Partial<Tenancy>): Pick<Tenancy, 'parking' | 'parkingLabel' | 'parkingRents'> => patch

test('#829: jede Art, die das Formular halten kann, steht in der Auswahl; ohne Angabe „Kein Stellplatz“', () => {
  expect(PARKING_OPTIONS.map((o) => o.value)).toEqual(['', 'included', 'separate'])
  expect(PARKING_OPTIONS[0]?.label).toBe('Kein Stellplatz')
  for (const t of [stored({}), stored({ parking: 'included' }), stored({ parking: 'separate', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] })]) {
    const form = parkingFormOf(t)
    expect(PARKING_OPTIONS.some((o) => o.value === form.parking)).toBe(true)
  }
})

test('#829: das Formular aus dem Gespeicherten zeigt Art, Bezeichnung und Staffel', () => {
  expect(parkingFormOf(stored({}))).toEqual({ parking: '', parkingLabel: '', parkingUnitId: '', parkingRents: [] })
  expect(parkingFormOf(stored({ parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] }))).toEqual({
    parking: 'separate', parkingLabel: 'Garage 3', parkingUnitId: '', parkingRents: [{ from: '01.2025', amount: '50,00' }],
  })
})

test('#829: der Rumpf: kein Stellplatz ist null, mit der Wohnung ohne Staffel, eigener Posten mit Staffel', () => {
  expect(parkingBody({ parking: '', parkingLabel: 'Garage', parkingUnitId: '', parkingRents: [{ from: '01.2025', amount: '50' }] }, '2025-01-01')).toEqual({ body: { parking: null, parkingLabel: null, parkingUnitId: null, parkingRents: null } })
  expect(parkingBody({ parking: 'included', parkingLabel: '  Carport ', parkingUnitId: '', parkingRents: [{ from: '01.2025', amount: '50' }] }, '2025-01-01')).toEqual({ body: { parking: 'included', parkingLabel: 'Carport', parkingUnitId: null, parkingRents: null } })
  expect(parkingBody({ parking: 'separate', parkingLabel: '', parkingUnitId: '', parkingRents: [{ from: '', amount: '50,00' }, { from: '07.2025', amount: '55,00' }] }, '2025-03-16')).toEqual({
    body: { parking: 'separate', parkingLabel: null, parkingUnitId: null, parkingRents: [{ from: '2025-03', monthlyCents: 5000 }, { from: '2025-07', monthlyCents: 5500 }] },
  })
})

test('#829: ein eigener Posten ohne Betrag wird am Feld gemeldet, ebenso ein falscher Monat', () => {
  const leer = parkingBody({ parking: 'separate', parkingLabel: '', parkingUnitId: '', parkingRents: [] }, '2025-01-01')
  expect('problems' in leer && leer.problems.map((p) => p.field)).toEqual(['parkingRent.0.amount'])
  const falsch = parkingBody({ parking: 'separate', parkingLabel: '', parkingUnitId: '', parkingRents: [{ from: '', amount: '50' }, { from: '13.2025', amount: '55' }] }, '2025-01-01')
  expect('problems' in falsch && falsch.problems.map((p) => p.field)).toEqual(['parkingRent.1.from'])
  expect('problems' in falsch && falsch.problems[0]?.text).toMatch(/^Stellplatz, Zeile 2: /)
})

// #890, #881: Der Stellplatz am Mietverhältnis nennt die Einheit nach ihrer Art; ohne Art wörtlich wie bisher.
describe('#890: Stellplatz am Mietverhältnis nach der Art der Einheit', () => {
  test('Auswahl: „Mit der … vermietet“, Werte unverändert', () => {
    expect(parkingOptions()).toEqual(PARKING_OPTIONS)
    expect(PARKING_OPTIONS[1]?.label).toBe('Mit der Wohnung vermietet, in der Kaltmiete enthalten')
    expect(parkingOptions(unitWordOf('gewerbe'))[1]?.label).toBe('Mit der Gewerbeeinheit vermietet, in der Kaltmiete enthalten')
    expect(parkingOptions(unitWordOf('lager'))[1]?.label).toBe('Mit dem Lager vermietet, in der Kaltmiete enthalten')
    expect(parkingOptions(unitWordOf('stellplatz'))[1]?.label).toBe('Mit dem Stellplatz vermietet, in der Kaltmiete enthalten')
    for (const k of ['gewerbe', 'stellplatz', 'lager'] as const) expect(parkingOptions(unitWordOf(k)).map((o) => o.value)).toEqual(['', 'included', 'separate'])
  })
  test('Hinweise: Mieterhöhung der Einheit nach Art, ohne Art wie bisher', () => {
    expect(parkingHints()).toEqual(PARKING_HINTS)
    // Durchsicht S2: Der Vergleich bei einer Mieterhöhung gilt nur für Wohnraum (§ 558 BGB); ohne Wohnzweck entfällt er.
    for (const k of ['gewerbe', 'lager', 'stellplatz'] as const) {
      expect(parkingHints(unitWordOf(k)).included).toBe('Die Kaltmiete schließt den Stellplatz ein. Mietfuchs rechnet nichts zusätzlich.')
    }
    expect(parkingHints(unitWordOf('gewerbe')).separate).toMatch(/eine Mieterhöhung der Gewerbeeinheit lässt sie unverändert\.$/)
    expect(parkingHints(unitWordOf('lager')).separate).toMatch(/eine Mieterhöhung des Lagers lässt sie unverändert\.$/)
    // Ist die Einheit selbst ein Stellplatz, wäre „mit einem Stellplatz mit Stellplatz“ schief.
    expect(parkingHints(unitWordOf('stellplatz')).separate).toMatch(/eine Erhöhung der Kaltmiete lässt sie unverändert\.$/)
  })
  test('Hinweis ohne Stellplatz: derselbe Mieter, bei einem Stellplatz als Einheit ein weiterer', () => {
    expect(parkingNoneHint()).toBe('Nur für einen Stellplatz, den derselbe Mieter mit der Wohnung mietet. Eine Garage mit eigenem Vertrag ist eine eigene Einheit.')
    expect(parkingNoneHint(unitWordOf('lager'))).toBe('Nur für einen Stellplatz, den derselbe Mieter mit dem Lager mietet. Eine Garage mit eigenem Vertrag ist eine eigene Einheit.')
    expect(parkingNoneHint(unitWordOf('stellplatz'))).toBe('Nur für einen weiteren Stellplatz, den derselbe Mieter zusammen mit diesem Stellplatz mietet. Eine Garage mit eigenem Vertrag ist eine eigene Einheit.')
  })
  test('Meldung ohne Betrag nennt die Auswahl, wie sie dasteht', () => {
    const form = { parking: 'separate' as const, parkingLabel: '', parkingUnitId: '', parkingRents: [{ from: '', amount: '' }] }
    const plain = parkingBody(form, '2025-01-01')
    expect('problems' in plain && plain.problems[0]?.text).toMatch(/oder wählen Sie „Mit der Wohnung vermietet“\.$/)
    const lager = parkingBody(form, '2025-01-01', unitWordOf('lager'))
    expect('problems' in lager && lager.problems[0]?.text).toMatch(/oder wählen Sie „Mit dem Lager vermietet“\.$/)
  })
})

describe('#1313: angelegter Stellplatz', () => {
  const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2: 0, participates: true, ...extra })
  const units = [unit('EG', { areaM2: 60 }), unit('Garage 1', { kind: 'stellplatz' }), unit('Garage 2', { kind: 'stellplatz' }), unit('Keller', { kind: 'lager' })]
  const form = { parking: 'included' as const, parkingLabel: '', parkingUnitId: '', parkingRents: [] }
  const choices = parkingUnitChoices(units, 'EG', '2025-01-01', '2026-12-12', '')

  test('zur Wahl stehen die Stellplätze, nie die eigene Einheit; der gespeicherte steht immer dabei', () => {
    expect(choices.map((c) => c.value)).toEqual(['Garage 1', 'Garage 2'])
    expect(parkingUnitChoices(units, 'Garage 1', '2025-01-01', '2026-12-12', '').map((c) => c.value)).toEqual(['Garage 2'])
    expect(parkingUnitChoices(units, 'EG', '2025-01-01', '2026-12-12', 'Keller').map((c) => c.value)).toEqual(['Garage 1', 'Garage 2', 'Keller'])
  })
  test('die Wahl füllt eine leere Bezeichnung und die der vorigen Wahl, eine eigene bleibt', () => {
    const one = withParkingUnit(form, 'Garage 1', units)
    expect([one.parkingUnitId, one.parkingLabel]).toEqual(['Garage 1', 'Garage 1'])
    expect(withParkingUnit(one, 'Garage 2', units).parkingLabel).toBe('Garage 2')
    expect(withParkingUnit(one, '', units)).toMatchObject({ parkingUnitId: '', parkingLabel: 'Garage 1' })
    expect(withParkingUnit({ ...form, parkingLabel: 'hinten links' }, 'Garage 1', units).parkingLabel).toBe('hinten links')
  })
  test('gleiche Bezeichnung ist nur ein Vorschlag, und nur ein eindeutiger', () => {
    expect(parkingUnitSuggestion({ ...form, parkingLabel: ' garage  1 ' }, choices)?.value).toBe('Garage 1')
    expect(parkingUnitSuggestion({ ...form, parkingLabel: 'Garage' }, choices)).toBeNull()
    expect(parkingUnitSuggestion({ ...form, parkingLabel: 'Garage 1', parkingUnitId: 'Garage 2' }, choices)).toBeNull()
    expect(parkingUnitSuggestion({ ...form, parkingLabel: 'Garage 1' }, [...choices, { value: 'x', label: 'Garage 1' }])).toBeNull()
    expect(parkingFormOf({ parking: 'included', parkingLabel: 'Garage 1' }).parkingUnitId).toBe('')
  })
  test('Rumpf und Hinweis', () => {
    expect(parkingBody({ ...form, parkingUnitId: 'g' }, '2025-01-01')).toEqual({ body: { parking: 'included', parkingLabel: null, parkingUnitId: 'g', parkingRents: null } })
    expect(parkingBody({ ...form, parking: '', parkingUnitId: 'g' }, '2025-01-01')).toMatchObject({ body: { parkingUnitId: null } })
    // 0 € heißt nicht gemietet: Zugeordnet braucht der eigene Posten eine Miete, ohne Zuordnung nicht
    const zero = { ...form, parking: 'separate' as const, parkingRents: [{ from: '', amount: '0' }] }
    expect(parkingBody({ ...zero, parkingUnitId: 'g' }, '2025-01-01')).toMatchObject({ problems: [{ field: 'parkingRent.0.amount', text: expect.stringMatching(/über 0 €.*„Mit der Wohnung vermietet, in der Kaltmiete enthalten“/) }] })
    expect(parkingBody(zero, '2025-01-01')).toMatchObject({ body: { parkingRents: [{ from: '2025-01', monthlyCents: 0 }] } })
    expect(parkingBody({ ...zero, parkingUnitId: 'g', parkingRents: [...zero.parkingRents, { from: '07.2025', amount: '50' }] }, '2025-01-01')).toHaveProperty('body')
    expect(parkingUnitHint({ parking: 'separate', parkingUnitId: 'g' })).toMatch(/An der Abrechnung ändert die Auswahl nichts.*0 €/)
    expect(parkingUnitHint({ parking: 'included', parkingUnitId: 'g' })).not.toMatch(/0 €/)
    expect(parkingUnitHint({ parking: 'included', parkingUnitId: 'g' })).toMatch(/vom Einzug bis zum Auszug/)
  })
})
