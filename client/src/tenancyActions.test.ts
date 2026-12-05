// Seltene Aktionen eines Mietverhältnisses in einem Menü (#765, Punkt 6): Welche dastehen, welche gesperrt sind und
// mit welchem Grund, entscheidet dieses Modul; die Seite rendert nur.
import { expect, test } from 'vitest'
import { tenancyActions } from './tenancyActions'

const TODAY = '2026-06-15'

test('laufendes Mietverhältnis: Mieterwechsel, Akte, Kaution, Mieterhöhung, Löschen, alle wählbar, in dieser Reihenfolge', () => {
  const a = tenancyActions({ end: null }, TODAY)
  expect(a.map((x) => x.label)).toEqual(['Mieterwechsel', 'Akte (Dokumente)', 'Kaution führen', 'Mieterhöhung', 'Mietverhältnis löschen …'])
  expect(a.every((x) => x.reason === null)).toBe(true)
  expect(a.find((x) => x.id === 'delete')?.danger).toBe(true)
})

test('gekündigt, Auszug noch nicht erreicht: Mieterhöhung bleibt, der Mieterwechsel ist gesperrt und sagt warum', () => {
  const a = tenancyActions({ end: '2026-09-30' }, TODAY)
  expect(a.find((x) => x.id === 'rentIncrease')?.reason).toBeNull()
  expect(a.find((x) => x.id === 'change')?.reason).toBe('Das Mietverhältnis hat schon ein Ende (30.09.2026). Den nächsten Mieter legen Sie mit „+ Mietverhältnis anlegen“ an.')
})

test('nach dem Auszug: Mieterhöhung gesperrt mit Grund, Kaution führen bleibt (Abrechnung der Kaution)', () => {
  const a = tenancyActions({ end: '2026-01-31' }, TODAY)
  expect(a.find((x) => x.id === 'rentIncrease')?.reason).toBe('Nach dem Auszug ist keine Mieterhöhung mehr möglich.')
  expect(a.find((x) => x.id === 'deposit')?.reason).toBeNull()
  expect(a.find((x) => x.id === 'delete')?.reason).toBeNull()
})

test('am Tag des Auszugs ist eine Mieterhöhung noch wählbar (wie vorher der Knopf)', () => {
  expect(tenancyActions({ end: TODAY }, TODAY).find((x) => x.id === 'rentIncrease')?.reason).toBeNull()
})
