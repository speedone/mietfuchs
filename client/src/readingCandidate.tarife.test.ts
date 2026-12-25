// Ein Zählerfoto zu einem Zähler mit zwei Tarifen (#1023): Die KI liest einen Stand, den zweiten trägt der Vermieter ein.
// Ohne ihn ist der Vorschlag nie grün und geht nicht an den Server.
import { expect, test } from 'vitest'
import { candidateTariffs, initialCandidate, readingBody, scoreCandidate } from './readingCandidate'
import type { Meter, Reading } from './types'

const meters: Meter[] = [
  { id: 's1', propertyId: 'o', name: 'Strom', unitId: null, type: 'strom', unit: 'kWh', meterNumber: 'ST-4711', twoTariffs: true },
  { id: 'w1', propertyId: 'o', name: 'Wasser', unitId: null, type: 'kaltwasser', unit: 'm³', meterNumber: 'KW-2200' },
]
const readings: Reading[] = [
  { id: 'a', meterId: 's1', date: '2024-12-31', value: 1500, lowValue: 500 },
  { id: 'b', meterId: 'w1', date: '2024-12-31', value: 50 },
]
const photo = (meterNumber: string, value: number) => initialCandidate({ meterNumber, value, dateOnImage: '2025-12-31' }, null, meters, readings)
const tariffs = (r: ReturnType<typeof photo>) => candidateTariffs(r, meters, readings)

test('Foto mit zwei Tarifen: ohne Stand NT rot und nicht zu übernehmen, kein geratener Zählerwechsel', () => {
  const r = photo('ST-4711', 1400)
  expect(r).toMatchObject({ matchedMeterId: 's1', value: '1400', replacement: false, oldEndValue: '', checked: false })
  expect(tariffs(r)).toEqual({ both: true, oldEnd: true })
  expect(scoreCandidate(r, readings, tariffs(r))).toMatchObject({ level: 'rot', reasons: ['Zähler mit zwei Tarifen: Stand HT und Stand NT eintragen'] })
  expect(readingBody(r, tariffs(r))).toBeNull()
})

test('Foto mit zwei Tarifen: mit beiden Ständen geht die Summe hinaus, verglichen wird Summe mit Summe', () => {
  const r = { ...photo('ST-4711', 1400), lowValue: '700,5' }
  expect(scoreCandidate(r, readings, tariffs(r)).level).toBe('gruen')
  expect(readingBody(r, tariffs(r))).toEqual({ meterId: 's1', date: '2025-12-31', value: 2100.5, lowValue: 700.5 })
  // Zählerwechsel: Auch der Endstand des alten Zählers hat zwei Stände
  const swap = { ...r, replacement: true, oldEndValue: '1200' }
  expect(readingBody(swap, tariffs(swap))).toBeNull()
  expect(readingBody({ ...swap, oldEndLowValue: '600' }, tariffs(swap))).toEqual({ meterId: 's1', date: '2025-12-31', value: 2100.5, lowValue: 700.5, replacement: true, oldEndValue: 1800, oldEndLowValue: 600 })
})

test('Foto zu einem Zähler mit einem Tarif: alles wie bisher, ein liegengebliebenes NT zählt nicht', () => {
  const r = photo('KW-2200', 60)
  expect(tariffs(r)).toEqual({ both: false, oldEnd: false })
  expect(readingBody({ ...r, lowValue: '5' }, tariffs(r))).toEqual({ meterId: 'w1', date: '2025-12-31', value: 60 })
  expect(photo('KW-2200', 5)).toMatchObject({ replacement: true, oldEndValue: '50', checked: false })
})
