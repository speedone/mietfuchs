// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt (undistributed.ts).
import { expect, test } from 'vitest'
import type { Notice, Settlement, SettlementRow } from './types'
import { undistributedOf, undistributedSentence } from './undistributed'

const plain = (s: string) => s.replace(/[  ]/g, ' ')
const FEHLER: Notice = { code: 'heating.hca-factor-missing', level: 'error', title: 'Skala oder Bewertungsfaktor fehlt', text: 'Heizanlage, Heizperiode 2025: …', subject: { kind: 'heatingPlant', id: 'hp' } }
const WARNUNG: Notice = { code: 'item.no-basis', level: 'warning', title: 'Position geht ganz an den Vermieter', text: '„Garten“: keine Wohnung nimmt teil.' }
const row = (costItemId: string, description: string, cents: number, reason: 'noBasis' | 'vacancy' | 'fuelCarry' = 'noBasis'): SettlementRow => ({
  costItemId, category: 'Heizung und Warmwasser', description, totalCents: cents, keyLabel: '', shareCents: cents, landlordParts: [{ reason, cents }],
})
// Der Stand aus dem Lauf: Heizöl, Wartung und Ablesung samt Vorrat nicht verteilt, weil der Bewertungsfaktor fehlt.
const blocked = (over: Partial<Pick<Settlement, 'notices' | 'closed'>> = {}): Pick<Settlement, 'landlord' | 'notices' | 'warnings' | 'closed'> => ({
  landlord: {
    rows: [
      row('oel', 'Heizöl', 300000), row('wartung', 'Wartung', 30000), row('ablesung', 'Ablesung', 12000),
      row('stock:hp:2025-01:in', 'Heizöl aus dem Vorrat', 180000), row('stock:hp:2025-01:out', 'Heizöl im Vorrat', -150000),
      row('stock:hp:2025-01', 'Gegenbuchung: Übertrag aus dem Brennstoffvorrat', -30000, 'fuelCarry'),
    ],
    totalCents: 342000,
  },
  notices: [FEHLER], warnings: [], closed: null, ...over,
})

test('Nicht verteilt: Summe der Teile „keine Verteilbasis“ samt Vorrat, die Positionen ohne Übertragszeilen, die Fehler', () => {
  const u = undistributedOf(blocked()) ?? expect.fail('nichts erkannt')
  expect(u.cents).toBe(372000)
  expect(u.items).toEqual(['Heizöl', 'Wartung', 'Ablesung'])
  expect(u.errors).toEqual([FEHLER])
  expect(plain(undistributedSentence(u))).toBe('Wegen dieser Fehler sind Kosten von 3.720,00 € nicht auf die Mieter verteilt („Heizöl“, „Wartung“, „Ablesung“). Sie stehen beim Vermieter, und das Ergebnis der Mieter ist um diesen Teil zu günstig.')
})

test('Nicht verteilt: ohne Fehler, abgeschlossen oder ohne Teil „keine Verteilbasis“ nichts', () => {
  // Ein Vermieter ohne Fehler merkt nichts, auch wenn eine Warnung eine Position ganz an ihn gibt.
  expect(undistributedOf(blocked({ notices: [WARNUNG] }))).toBeNull()
  expect(undistributedOf(blocked({ closed: { closedAt: '2026-01-10T00:00:00Z', sentAt: null } }))).toBeNull()
  expect(undistributedOf({ ...blocked(), landlord: { rows: [row('grund', 'Grundsteuer', 1000, 'vacancy')], totalCents: 1000 } })).toBeNull()
})

test('Nicht verteilt: mehr als drei Positionen werden gezählt', () => {
  const many = blocked()
  many.landlord.rows.push(row('a', 'A', 100), row('b', 'B', 100))
  expect(undistributedSentence(undistributedOf(many) ?? expect.fail('nichts erkannt'))).toContain('(„Heizöl“, „Wartung“, „Ablesung“ und 2 weitere)')
})
