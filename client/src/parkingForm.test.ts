// Stellplatz am Mietverhältnis (#829), die Seite der Oberfläche: Auswahl, Formular aus dem Gespeicherten und Rumpf.
import { expect, test } from 'vitest'
import { PARKING_OPTIONS, parkingBody, parkingFormOf } from './parkingForm'
import type { Tenancy } from './types'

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
  expect(parkingFormOf(stored({}))).toEqual({ parking: '', parkingLabel: '', parkingRents: [] })
  expect(parkingFormOf(stored({ parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] }))).toEqual({
    parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '01.2025', amount: '50,00' }],
  })
})

test('#829: der Rumpf: kein Stellplatz ist null, mit der Wohnung ohne Staffel, eigener Posten mit Staffel', () => {
  expect(parkingBody({ parking: '', parkingLabel: 'Garage', parkingRents: [{ from: '01.2025', amount: '50' }] }, '2025-01-01')).toEqual({ body: { parking: null, parkingLabel: null, parkingRents: null } })
  expect(parkingBody({ parking: 'included', parkingLabel: '  Carport ', parkingRents: [{ from: '01.2025', amount: '50' }] }, '2025-01-01')).toEqual({ body: { parking: 'included', parkingLabel: 'Carport', parkingRents: null } })
  expect(parkingBody({ parking: 'separate', parkingLabel: '', parkingRents: [{ from: '', amount: '50,00' }, { from: '07.2025', amount: '55,00' }] }, '2025-03-16')).toEqual({
    body: { parking: 'separate', parkingLabel: null, parkingRents: [{ from: '2025-03', monthlyCents: 5000 }, { from: '2025-07', monthlyCents: 5500 }] },
  })
})

test('#829: ein eigener Posten ohne Betrag wird am Feld gemeldet, ebenso ein falscher Monat', () => {
  const leer = parkingBody({ parking: 'separate', parkingLabel: '', parkingRents: [] }, '2025-01-01')
  expect('problems' in leer && leer.problems.map((p) => p.field)).toEqual(['parkingRent.0.amount'])
  const falsch = parkingBody({ parking: 'separate', parkingLabel: '', parkingRents: [{ from: '', amount: '50' }, { from: '13.2025', amount: '55' }] }, '2025-01-01')
  expect('problems' in falsch && falsch.problems.map((p) => p.field)).toEqual(['parkingRent.1.from'])
  expect('problems' in falsch && falsch.problems[0]?.text).toMatch(/^Stellplatz, Zeile 2: /)
})
