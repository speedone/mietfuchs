// Welche offenen Vorauszahlungen eine abgeschlossene Abrechnung in ihren Saldo genommen hat (#790, absorbedPrepayments.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { absorbedPrepaymentsOf } from '../src/absorbedPrepayments.ts'
import { periodKey, rulesOf } from '../../shared/period.ts'
import { rentTenancy } from '../testing/rentStock.ts'

// Durchsicht von e91a2ef6 K1: Kesseltausch. Beide Anlagen versorgen die Wohnung, die alte ohne eigene Heizperiode, die neue
// mit Juli bis Juni und getrennter Heizkostenabrechnung. Deren Abschluss rechnet 300 € von 600 € an; maßgeblich ist die
// Anlage dieser Abrechnung, nicht die erste, die die Wohnung versorgt.
test('Kesseltausch: die getrennte Heizkostenabrechnung der neuen Anlage nimmt ihre offenen Heizvorauszahlungen (#790)', () => {
  const t = rentTenancy({ id: 't', unitId: 'w', start: '2024-01-01', heatingPrepayments: [{ from: '2024-01', monthlyCents: 5000 }] })
  const old = { id: 'alt', units: null, periodStartMonth: null, periodChanges: [], separateSpans: [] }
  const next = { id: 'neu', units: null, periodStartMonth: 7, periodChanges: [], separateSpans: [{ from: '2024-07', until: null }] }
  const period = periodKey('2024-07')
  // Wie ein gelesener Abschluss: Stand und Tag des Abschlusses liest absorbedPrepaymentsOf über `Reflect.get`.
  const closedHeating = { plantId: 'neu', period, closedAt: '2025-08-01T10:00:00.000Z', settlement: { statements: [{ tenancyId: 't', prepaymentCents: 30000, scope: 'heating' }] } }
  const out = absorbedPrepaymentsOf({ tenancies: [t], units: [{ id: 'w' }], plants: [old, next], rules: rulesOf(null), closed: [], closedHeating: [closedHeating] })
  const own = out.get('t') ?? assert.fail('keine Angabe für das Mietverhältnis')
  assert.equal(own.length, 1)
  assert.deepEqual([own[0]?.creditedCents, own[0]?.parts.length, own[0]?.parts[0]?.month, own[0]?.parts.at(-1)?.month], [30000, 12, '2024-07', '2025-06'])
})

// Durchsicht von 0e56d579, S1: Ein Abschluss, dessen Tag sich nicht lesen lässt, verliert die Regel nicht still (dann tilgte
// eine Zahlung ohne Monat die Vorauszahlungen im Brief ein zweites Mal), sondern sagt es. Ohne Unterdeckung ändert der Tag
// nichts; dort bleibt es ruhig.
test('Abschluss ohne lesbaren Tag: laut, sobald die Regel greift (#790)', () => {
  const t = rentTenancy({ id: 't', unitId: 'w', start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 10000 }] })
  const closedOf = (closedAt: string, prepaymentCents: number) =>
    ({ period: periodKey('2024-01'), closedAt, settlement: { statements: [{ tenancyId: 't', prepaymentCents }] } })
  const run = (closedAt: string, prepaymentCents: number) =>
    absorbedPrepaymentsOf({ tenancies: [t], units: [{ id: 'w' }], plants: [], rules: rulesOf(null), closed: [closedOf(closedAt, prepaymentCents)], closedHeating: [] })
  for (const kaputt of ['', 'gestern', '2025-02-30T10:00:00.000Z']) {
    assert.throws(() => run(kaputt, 100000), /Abrechnung 01\.01\.2024 bis 31\.12\.2024 trägt keinen lesbaren Tag des Abschlusses/, `closedAt „${kaputt}“`)
  }
  assert.equal(run('gestern', 120000).size, 0, 'voll angerechnet: der Tag ändert nichts')
  assert.equal(run('2025-01-02T10:00:00.000Z', 100000).get('t')?.[0]?.after, '2025-01-02')
})
