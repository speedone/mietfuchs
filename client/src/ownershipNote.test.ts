// Der Satz zum Eigentumsübergang (#1144): ab zwei Objekten einer für alle, damit dreizehn gekaufte Häuser nicht dreizehn Sätze ergeben.
import { expect, test } from 'vitest'
import { ownershipNotes, ownershipSummary } from './ownershipNote'

const spans = [{ label: '2024', from: '2024-01-01', to: '2024-12-31' }, { label: '2025', from: '2025-01-01', to: '2025-12-31' }]
const house = (i: number, ownedFrom: string | null = '2025-01-15') => ({ name: `Haus ${i}`, ownedFrom, spans })

test('ein Objekt: mit Tag und Zeitraum', () => {
  expect(ownershipNotes('Kosten', '2025-01-15', spans)).toEqual(['Vor dem Eigentumsübergang am 15.01.2025 sind es die Kosten des vorigen Eigentümers. Der Übergang fällt in den Zeitraum 2025.'])
  expect(ownershipNotes('Kosten', '2024-01-01', spans)).toEqual([])
})

test('mehrere Objekte: ein Satz, nur die betroffenen, gruppiert höchstens acht mit Namen', () => {
  expect(ownershipSummary('Kosten', [house(1), house(2, null), house(3, '2025-03-15')], true)).toEqual(['Vor dem Eigentumsübergang sind es die Kosten des vorigen Eigentümers: Haus 1 (15.01.2025), Haus 3 (15.03.2025).'])
  expect(ownershipSummary('Kosten', [house(2, null)], true)).toEqual([])
  const many = Array.from({ length: 25 }, (_, i) => house(i + 1))
  expect(ownershipSummary('Mieten', many, true)[0]).toMatch(/Haus 8 \(15\.01\.2025\) und 17 weitere\.$/)
  // Ohne Abschnitte je Objekt gibt es keinen anderen Ort für die übrigen
  expect(ownershipSummary('Mieten', many, false)[0]).toContain('Haus 25 (15.01.2025).')
})
