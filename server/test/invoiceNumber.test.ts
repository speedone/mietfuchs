// Rechnungsnummer (#316, Spezifikation 5.6, Plan S1-3.2): abgeleitet statt gezählt,
// `{Objekt}-{Art}-{Zeitraum}-{Mietverhältnis}-{JJJJMMTThhmmss}`. Das genügt UStAE 14.5 Abs. 10 und 11 (Buchstaben und
// Ziffern, Lücken erlaubt, eindeutig). Gegen Wiederholung sichert das Archiv; ist eine Nummer vergeben, die nächste Sekunde.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CODE_ALPHABET, invoiceNumber, newCode, nextFreeNumber } from '../../shared/invoiceNumber.ts'

const p = { propertyCode: 'HS4K', kind: 'B' as const, period: '2026', tenancyCode: 'M7K3', issuedOn: '2027-01-15', at: '2027-01-15T09:30:12' }

test('Rechnungsnummer nach Muster 5.6', () => {
  assert.equal(invoiceNumber(p), 'HS4K-B-2026-M7K3-20270115093012')
  // Millisekunden zählen nicht; Tag und Uhrzeit sind örtlich (`at` ohne Zone liest JavaScript so).
  assert.equal(invoiceNumber({ ...p, kind: 'K', issuedOn: '2027-12-31', at: '2027-12-31T23:59:59.987' }), 'HS4K-K-2026-M7K3-20271231235959')
})

test('vergebene Nummer: nächste Sekunde, auch über Tages- und Jahresgrenzen', () => {
  assert.equal(nextFreeNumber(p, new Set()), 'HS4K-B-2026-M7K3-20270115093012')
  const taken = new Set(['HS4K-B-2026-M7K3-20270115093012', 'HS4K-B-2026-M7K3-20270115093013'])
  assert.equal(nextFreeNumber(p, taken), 'HS4K-B-2026-M7K3-20270115093014')
  const late = { ...p, issuedOn: '2027-12-31', at: '2027-12-31T23:59:59' }
  assert.equal(nextFreeNumber(late, new Set([invoiceNumber(late)])), 'HS4K-B-2026-M7K3-20280101000000')
})

test('Kurzzeichen nur aus dem Alphabet, vier Zeichen, eindeutig (1.000 Ziehungen)', () => {
  assert.equal(CODE_ALPHABET, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789')
  let seed = 7
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
  const taken = new Set<string>()
  for (let i = 0; i < 1000; i++) {
    const c = newCode(taken, random)
    assert.match(c, /^[A-Z2-9]{4}$/)
    assert.ok([...c].every((ch) => CODE_ALPHABET.includes(ch)), c)
    assert.ok(!taken.has(c), c)
    taken.add(c)
  }
})

test('Kurzzeichen: ein vergebenes wird übersprungen, auch wenn der Zufall es wieder zieht', () => {
  let n = 0
  // Die ersten vier Züge ergeben „AAAA“, danach „BBBB“.
  const random = () => (n++ < 4 ? 0 : 1 / CODE_ALPHABET.length)
  assert.equal(newCode(new Set(['AAAA']), random), 'BBBB')
})
