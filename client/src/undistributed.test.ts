// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt (undistributed.ts). Was nicht verteilt ist,
// mit Betrag und den betroffenen Mietverhältnissen, sagt die Berechnung (`undistributed`, Durchsicht A6).
import { expect, test } from 'vitest'
import type { Notice, Settlement, UndistributedItem } from './types'
import { undistributedOf, undistributedSentence } from './undistributed'

const plain = (s: string) => s.replace(/[  ]/g, ' ')
const FEHLER: Notice = { code: 'heating.hca-factor-missing', level: 'error', title: 'Skala oder Bewertungsfaktor fehlt', text: 'Heizanlage, Heizperiode 2025: …', subject: { kind: 'heatingPlant', id: 'hp' } }
const ANDERER: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Mietverhältnisse überschneiden sich', text: 'EG: zugleich.' }
const item = (costItemId: string, description: string, cents: number, tenancyIds = ['t-eg', 't-og'], codes = ['heating.hca-factor-missing']): UndistributedItem => ({ costItemId, description, cents, codes, tenancyIds })
// Der Stand aus dem Lauf: Heizöl, Wartung und Ablesung samt Vorrat nicht verteilt, weil der Bewertungsfaktor fehlt.
const blocked = (over: Partial<Pick<Settlement, 'undistributed' | 'notices' | 'closed'>> = {}): Pick<Settlement, 'undistributed' | 'notices' | 'warnings' | 'closed'> => ({
  undistributed: [
    item('oel', 'Heizöl', 300000), item('wartung', 'Wartung', 30000), item('ablesung', 'Ablesung', 12000),
    item('stock:hp:2025-01:in', 'Heizöl aus dem Vorrat', 180000), item('stock:hp:2025-01:out', 'Heizöl im Vorrat', -150000),
  ],
  notices: [FEHLER, ANDERER], warnings: [], closed: null, ...over,
})

test('Nicht verteilt: Summe der Positionen, die die Berechnung nennt, samt Vorrat; nur die Fehler dieser Positionen', () => {
  const u = undistributedOf(blocked()) ?? expect.fail('nichts erkannt')
  expect(u.cents).toBe(372000)
  expect(u.items).toEqual(['Heizöl', 'Wartung', 'Ablesung'])
  expect(u.errors).toEqual([FEHLER])
  expect(plain(undistributedSentence(u))).toBe('Wegen dieser Fehler sind Kosten von 3.720,00 € nicht auf die Mieter verteilt („Heizöl“, „Wartung“, „Ablesung“). Sie stehen beim Vermieter, und das Ergebnis der betroffenen Mieter ist um diesen Teil zu günstig.')
})

test('Nicht verteilt: ohne Angabe der Berechnung (keine solchen Fehler, älterer Stand) oder abgeschlossen nichts', () => {
  expect(undistributedOf(blocked({ undistributed: undefined }))).toBeNull()
  expect(undistributedOf(blocked({ closed: { closedAt: '2026-01-10T00:00:00Z', sentAt: null } }))).toBeNull()
})

// Durchsicht A6: Ein Fehler an einer Position, die nur das EG trägt, macht nur das EG vorläufig.
test('Nicht verteilt je Mieter: nur, wen die Position beteiligt hätte', () => {
  const nurEg = blocked({ undistributed: [item('eg', 'Nur EG', 50000, ['t-eg'], ['amounts.exceed'])] })
  expect(undistributedOf(nurEg, 't-eg')?.cents).toBe(50000)
  expect(undistributedOf(nurEg, 't-og')).toBeNull()
  expect(undistributedOf(nurEg)?.cents).toBe(50000)
})

test('Nicht verteilt: mehr als drei Positionen werden gezählt', () => {
  const many = blocked()
  many.undistributed = [...(many.undistributed ?? []), item('a', 'A', 100), item('b', 'B', 100)]
  expect(undistributedSentence(undistributedOf(many) ?? expect.fail('nichts erkannt'))).toContain('(„Heizöl“, „Wartung“, „Ablesung“ und 2 weitere)')
})
