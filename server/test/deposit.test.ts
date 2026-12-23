// Der Stand der Kaution aus den Kautionsbuchungen und die Höchstgrenze nach § 551 Abs. 1 BGB (#228).
import assert from 'node:assert/strict'
import test from 'node:test'
import { depositLimit, depositProblem, depositState } from '../../shared/deposit.ts'
import type { DepositEntry, DepositEntryKind, Tenancy } from '../../shared/types.ts'
import { rngOf } from '../testing/revertFlows.ts'

let seq = 0
const entry = (kind: DepositEntryKind, amountCents: number, date = '2025-03-01'): DepositEntry => ({
  id: `d${++seq}`, tenancyId: 't1', date, kind, amountCents, ...(kind === 'applied' ? { purpose: 'damage' as const } : {}),
})

const tenancy = (patch: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [], start: '2025-03-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-03', monthlyCents: 80000 }], ...patch,
})

test('Stand der Kaution: ohne Buchung gilt der gespeicherte Stand', () => {
  assert.deepEqual(depositState({ depositCents: 240000, depositStatus: 'erhalten' }, []), {
    derived: false, status: 'erhalten', receivedCents: 0, interestCents: 0, appliedCents: 0, refundedCents: 0, handedOverCents: 0, balanceCents: 0,
  })
  assert.equal(depositState({ depositCents: 240000 }, []).status, 'offen')
})

test('Stand der Kaution: drei Raten ergeben erst teilweise, dann erhalten', () => {
  const t = { depositCents: 240000, depositStatus: 'offen' as const }
  const rates = [entry('received', 80000), entry('received', 80000, '2025-04-01'), entry('received', 80000, '2025-05-01')]
  assert.equal(depositState(t, rates.slice(0, 1)).status, 'teilweise')
  assert.equal(depositState(t, rates.slice(0, 2)).status, 'teilweise')
  const all = depositState(t, rates)
  assert.equal(all.status, 'erhalten')
  assert.equal(all.balanceCents, 240000)
  assert.equal(all.derived, true)
})

test('Stand der Kaution: ohne vereinbarte Kaution ist ein Eingang erhalten', () => {
  assert.equal(depositState({}, [entry('received', 50000)]).status, 'erhalten')
})

test('Stand der Kaution: Ertrag erhöht den Stand, vollständig ausgezahlt ist zurückgezahlt', () => {
  const t = { depositCents: 240000 }
  const withInterest = [entry('received', 240000), entry('interest', 1234, '2025-12-31')]
  const state = depositState(t, withInterest)
  assert.equal(state.balanceCents, 241234)
  assert.equal(state.status, 'erhalten')
  const paidOut = depositState(t, [...withInterest, entry('refunded', 241234, '2026-06-30')])
  assert.equal(paidOut.status, 'zurückgezahlt')
  assert.equal(paidOut.balanceCents, 0)
})

test('Stand der Kaution: dem Erwerber übergeben mindert den Stand, ist aber keine Rückzahlung (#1169)', () => {
  const base = [entry('received', 240000)]
  const part = depositState({ depositCents: 240000 }, [...base, entry('handedOver', 100000, '2026-07-01')])
  assert.deepEqual([part.status, part.balanceCents, part.handedOverCents, part.refundedCents], ['erhalten', 140000, 100000, 0])
  const all = depositState({ depositCents: 240000 }, [...base, entry('handedOver', 240000, '2026-07-01')])
  assert.deepEqual([all.status, all.balanceCents, all.refundedCents], ['zurückgezahlt', 0, 0])
  assert.deepEqual(depositProblem([...base, entry('handedOver', 240001, '2026-07-01')]), { date: '2026-07-01', balanceCents: -1 })
})

test('Stand der Kaution: nur Ertrag ohne Eingang bleibt offen', () => {
  assert.equal(depositState({ depositCents: 240000 }, [entry('interest', 100)]).status, 'offen')
})

test('Stand der Kaution: verrechnet und ausgezahlt bis null ist zurückgezahlt, mit Rest erhalten', () => {
  const t = { depositCents: 100000 }
  const base = [entry('received', 100000), entry('applied', 30000, '2026-01-10')]
  assert.equal(depositState(t, base).status, 'erhalten')
  const done = depositState(t, [...base, entry('refunded', 70000, '2026-02-01')])
  assert.equal(done.status, 'zurückgezahlt')
  assert.equal(done.appliedCents, 30000)
})

test('depositProblem: der erste Tag, an dem der Stand unter null fiele', () => {
  const wrong = [entry('received', 100000, '2025-03-01'), entry('refunded', 100000, '2025-02-01')]
  assert.deepEqual(depositProblem(wrong), { date: '2025-02-01', balanceCents: -100000 })
  assert.equal(depositProblem([entry('received', 100000, '2025-02-01'), entry('refunded', 100000, '2025-03-01')]), null)
  // Am selben Tag entscheidet die Reihenfolge der Liste.
  assert.equal(depositProblem([entry('received', 100000), entry('refunded', 100000)]), null)
  assert.deepEqual(depositProblem([entry('refunded', 100000), entry('received', 100000)]), { date: '2025-03-01', balanceCents: -100000 })
})

test('Höchstgrenze der Kaution: das Dreifache der Kaltmiete am Mietbeginn', () => {
  assert.equal(depositLimit(tenancy()), 240000)
  // Eine spätere Staffel ändert nichts: Maßgeblich ist die Miete, mit der das Mietverhältnis beginnt.
  assert.equal(depositLimit(tenancy({ baseRents: [{ from: '2025-03', monthlyCents: 80000 }, { from: '2026-03', monthlyCents: 90000 }] })), 240000)
  // Eine Staffel, die vor dem Beginn anfängt, gilt am Beginn.
  assert.equal(depositLimit(tenancy({ baseRents: [{ from: '2024-01', monthlyCents: 70000 }] })), 210000)
  // Inklusivmiete: die ganze Miete steht in der Staffel der Kaltmiete.
  assert.equal(depositLimit(tenancy({ costModel: 'inclusive', heatingModel: 'inclusive', baseRents: [{ from: '2025-03', monthlyCents: 100000 }] })), 300000)
  // Pauschale: ohne die als Pauschale ausgewiesenen Betriebskosten.
  assert.equal(depositLimit(tenancy({ costModel: 'flatRate' })), 240000)
})

test('#829 Höchstgrenze der Kaution: ein Stellplatz als eigener Posten zählt zur Monatsmiete, ein Mietverhältnis', () => {
  // 600 € Kaltmiete und 50 € Stellplatz am Beginn: höchstens 3 × 650 € = 1.950 €.
  const t = tenancy({ baseRents: [{ from: '2025-03', monthlyCents: 60000 }] })
  assert.equal(depositLimit({ ...t, parking: 'separate', parkingRents: [{ from: '2025-03', monthlyCents: 5000 }, { from: '2026-03', monthlyCents: 6000 }] }), 195000)
  // In der Kaltmiete enthalten oder eine übrig gebliebene Staffel ohne eigenen Posten: nichts dazu.
  assert.equal(depositLimit({ ...t, parking: 'included', parkingRents: [{ from: '2025-03', monthlyCents: 5000 }] }), 180000)
  assert.equal(depositLimit({ ...t, parkingRents: [{ from: '2025-03', monthlyCents: 5000 }] }), 180000)
})

test('Höchstgrenze der Kaution: kein Wert bei teilweise inklusiver Miete oder ohne Kaltmiete am Beginn', () => {
  assert.equal(depositLimit(tenancy({ costModel: 'inclusive' })), null)
  assert.equal(depositLimit(tenancy({ heatingModel: 'inclusive' })), null)
  assert.equal(depositLimit(tenancy({ baseRents: [] })), null)
  assert.equal(depositLimit(tenancy({ baseRents: [{ from: '2025-06', monthlyCents: 80000 }] })), null)
})

test('Stand der Kaution, Invariante: der Stand ist die Summe der Buchungen', () => {
  const rng = rngOf(228)
  const kinds: DepositEntryKind[] = ['received', 'interest', 'applied', 'refunded', 'handedOver']
  for (let run = 0; run < 200; run++) {
    const entries: DepositEntry[] = []
    const count = 1 + Math.floor(rng() * 8)
    for (let i = 0; i < count; i++) {
      const kind = kinds[Math.floor(rng() * kinds.length)]
      if (!kind) assert.fail('keine Art gezogen')
      entries.push(entry(kind, 1 + Math.floor(rng() * 300000), `2025-${String(1 + Math.floor(rng() * 12)).padStart(2, '0')}-15`))
    }
    const s = depositState({ depositCents: 240000 }, entries)
    assert.equal(s.balanceCents, s.receivedCents + s.interestCents - s.appliedCents - s.refundedCents - s.handedOverCents, `Lauf ${run}`)
    const sum = (k: DepositEntryKind) => entries.filter((e) => e.kind === k).reduce((a, e) => a + e.amountCents, 0)
    assert.equal(s.receivedCents, sum('received'), `Lauf ${run}`)
    assert.equal(s.refundedCents, sum('refunded'), `Lauf ${run}`)
    // Was depositProblem durchlässt, ist an keinem Tag negativ: Jeder Anfang der nach Datum geordneten Folge (am selben
    // Tag in Listenreihenfolge) hat einen Stand ab 0. Was es meldet, ist der erste Tag, an dem einer darunter fällt.
    const ordered = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    let running = 0
    let firstNegative: { date: string; balanceCents: number } | null = null
    for (const e of ordered) {
      running += e.kind === 'received' || e.kind === 'interest' ? e.amountCents : -e.amountCents
      if (running < 0 && firstNegative === null) firstNegative = { date: e.date, balanceCents: running }
    }
    assert.deepEqual(depositProblem(entries), firstNegative, `Lauf ${run}`)
  }
})

// #899: Schreiben zur Freigabe nur bei verpfändetem Sparbuch oder Bürgschaft und erst ab dem Mietende; Barkaution nie.
test('Freigabe der Kaution: nur Sparbuch und Bürgschaft, erst ab dem Mietende; Titel voll oder teilweise', async () => {
  const { depositReleaseForm, depositReleaseTitle } = await import('../../shared/deposit.ts')
  const ended = { end: '2025-12-31' }
  assert.equal(depositReleaseForm({ ...ended, depositForm: 'pledged' }, '2025-12-31'), 'pledged')
  assert.equal(depositReleaseForm({ ...ended, depositForm: 'guarantee' }, '2026-01-15'), 'guarantee')
  assert.equal(depositReleaseForm({ ...ended, depositForm: 'pledged' }, '2025-12-30'), null, 'vor dem Mietende')
  assert.equal(depositReleaseForm({ end: null, depositForm: 'pledged' }, '2026-01-15'), null, 'ohne Mietende')
  for (const depositForm of ['account', 'other', undefined] as const) assert.equal(depositReleaseForm({ ...ended, depositForm }, '2026-01-15'), null, String(depositForm))
  assert.equal(depositReleaseTitle('pledged', {}), 'Freigabe des verpfändeten Sparbuchs')
  assert.equal(depositReleaseTitle('pledged', { depositHoldCents: 30000 }), 'Teilfreigabe des verpfändeten Sparbuchs')
  assert.equal(depositReleaseTitle('guarantee', {}), 'Rückgabe der Bürgschaft')
  assert.equal(depositReleaseTitle('guarantee', { depositHoldCents: 30000 }), 'Bürgschaft: Begrenzung und spätere Rückgabe')
})
