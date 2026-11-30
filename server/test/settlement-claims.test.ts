// Ergebnis der abgeschlossenen Abrechnung als offener Posten (#763): die eine Stelle, settlementClaims.ts.
// Beispiele und Invarianten über zufällige Bestände mit festem Startwert.
import assert from 'node:assert/strict'
import test from 'node:test'
import { periodKey } from '../../shared/period.ts'
import type { Payment, Property } from '../../shared/types.ts'
import { closedBalancesOf, designationOf, settlementClaimsView, settlementLedgerOf, type ClosedBalance } from '../src/settlementClaims.ts'

const balance = (over: Partial<ClosedBalance> = {}): ClosedBalance =>
  ({ key: 'objekt:h|2025-01|t1', tenancyId: 't1', label: 'Abrechnung 2025', periodTo: '2025-12-31', sentAt: '2026-02-15', closedOn: '2026-02-10', dueCents: 30000, ...over })
const pay = (id: string, date: string, amountCents: number, tenancyId = 't1', kind: Payment['kind'] = 'settlement'): Payment => ({ id, tenancyId, date, amountCents, kind })

test('#763: Teilzahlung und Rest, angerechnete Teile je Zahlung, Überzahlung nicht zugeordnet', () => {
  const { open, unassigned } = settlementLedgerOf([balance()], [pay('a', '2026-03-01', 10000), pay('b', '2026-04-01', 25000)])
  assert.deepEqual(open.map((o) => [o.openCents, o.payments]), [[0, [{ paymentId: 'a', date: '2026-03-01', cents: 10000 }, { paymentId: 'b', date: '2026-04-01', cents: 20000 }]]])
  assert.deepEqual(unassigned, [{ paymentId: 'b', tenancyId: 't1', date: '2026-04-01', cents: 5000 }], 'zu viel gezahlt: der Rest steht für sich')
})

test('#763: Guthaben bleibt Guthaben; ausgezahlt heißt beglichen, eine Zahlung des Mieters mindert es nicht', () => {
  const credit = balance({ dueCents: -12000 })
  assert.deepEqual(settlementLedgerOf([credit], [pay('a', '2026-03-01', -12000)]).open.map((o) => o.openCents), [0])
  const wrong = settlementLedgerOf([credit], [pay('a', '2026-03-01', 5000)])
  assert.deepEqual(wrong.open.map((o) => o.openCents), [-12000])
  assert.deepEqual(wrong.unassigned.map((u) => u.cents), [5000])
})

test('#763: Miete zählt nie; eine Zahlung vor dem Ende des Zeitraums gehört nicht zu dieser Abrechnung', () => {
  const { open, unassigned } = settlementLedgerOf([balance()], [pay('m', '2026-03-01', 30000, 't1', 'rent'), pay('f', '2025-12-31', 30000)])
  assert.deepEqual(open.map((o) => o.openCents), [30000])
  assert.deepEqual(unassigned.map((u) => u.paymentId), ['f'])
})

test('#763: ein ausgezogener Mieter steht im Posten seines Objekts, mit Namen, Ende und Quelle; ein anderes Objekt nicht', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const other: Pick<Property, 'id' | 'periodRules'> = { id: 'o', periodRules: { startMonth: 1, changes: [] } }
  const stand = (rows: { tenancyId: string; balanceCents: number }[]) => ({ statements: rows })
  const view = settlementClaimsView({
    properties: [house, other],
    heatingPlants: [],
    closedSettlements: [
      { propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15', settlement: stand([{ tenancyId: 't1', balanceCents: -30000 }, { tenancyId: 't2', balanceCents: 4000 }]) },
      { propertyId: 'o', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: null, settlement: stand([{ tenancyId: 't9', balanceCents: -100 }]) },
    ],
    closedHeatingSettlements: [],
    payments: [pay('a', '2026-03-01', 10000), pay('z', '2026-03-01', 999, 't9'), pay('w', '2026-01-01', 700, 't2')],
    tenancies: [
      { id: 't1', unitId: 'u1', tenantName: 'Jonas Hartmann', end: '2025-06-30' },
      { id: 't2', unitId: 'u2', tenantName: 'Anna Becker', end: null },
      { id: 't9', unitId: 'u9', tenantName: 'Fremd', end: null },
    ],
    units: [{ id: 'u1', name: 'EG rechts', propertyId: 'h' }, { id: 'u2', name: 'EG links', propertyId: 'h' }, { id: 'u9', name: 'X', propertyId: 'o' }],
  }, 'h')
  assert.deepEqual(view.claims.map((c) => [c.tenantName, c.unitName, c.tenancyEnd, c.dueCents, c.openCents, c.source.kind]), [
    ['Anna Becker', 'EG links', null, -4000, -4000, 'property'],
    ['Jonas Hartmann', 'EG rechts', '2025-06-30', 30000, 20000, 'property'],
  ])
  assert.deepEqual(view.unassigned.map((u) => [u.tenantName, u.cents]), [['Anna Becker', 700]], 'nur Zahlungen des Objekts; vor dem Zeitraumende')
})

// Integrationsdurchsicht vor 0.20.0: Ein gelöschtes Mietverhältnis verliert seine Zahlungen (Kaskade); sein Ergebnis im
// eingefrorenen Abschluss bliebe sonst als Posten ohne Namen und mit vollem Betrag in Cockpit, Mietkonto und Übersicht.
test('#763: der Posten eines gelöschten Mietverhältnisses steht nicht mehr in der Liste', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const view = settlementClaimsView({
    properties: [house],
    heatingPlants: [],
    closedSettlements: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15',
      settlement: { statements: [{ tenancyId: 't1', balanceCents: -30000 }, { tenancyId: 'geloescht', balanceCents: -130651 }] } }],
    closedHeatingSettlements: [],
    payments: [],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Jonas Hartmann', end: null }],
    units: [{ id: 'u1', name: 'EG rechts', propertyId: 'h' }],
  }, 'h')
  assert.deepEqual(view.claims.map((c) => [c.tenantName, c.openCents]), [['Jonas Hartmann', 30000]])
})

test('#763: Heizkostenabrechnung (Weg d) mit eigener Quelle und dem Objekt der Anlage', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const balances = closedBalancesOf({
    properties: [house],
    heatingPlants: [{ id: 'p', propertyId: 'h', periodStartMonth: 10, periodChanges: [], separateSpans: [{ from: '2024-01', until: null }] }],
    closed: [],
    closedHeating: [{ plantId: 'p', period: periodKey('2024-10'), closedAt: '2025-11-03T10:00:00.000Z', sentAt: null, settlement: { statements: [{ tenancyId: 't1', balanceCents: -4500, scope: 'heating' }] } }],
  })
  assert.deepEqual(balances.map((b) => b.source), [{ kind: 'heating', plantId: 'p', propertyId: 'h', period: '2024-10' }])
})

// ---------- Invarianten ----------

function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const RUNS = 500

function world(r: () => number) {
  const int = (n: number) => Math.floor(r() * n)
  const tenancies = ['t1', 't2', 't3'].slice(0, 1 + int(3))
  const balances: ClosedBalance[] = []
  for (const t of tenancies) {
    for (const year of [2023, 2024, 2025]) {
      if (r() < 0.35) continue
      const cents = (int(2) === 0 ? 1 : -1) * (1 + int(90000))
      balances.push(balance({ key: `objekt:h|${year}-01|${t}`, tenancyId: t, label: `Abrechnung ${year}`, periodTo: `${year}-12-31`, dueCents: cents }))
    }
  }
  const payments: Payment[] = []
  const n = int(8)
  for (let i = 0; i < n; i++) {
    const t = tenancies[int(tenancies.length)] ?? 't1'
    const date = `${2023 + int(4)}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const sign = int(3) === 0 ? -1 : 1
    payments.push(pay(`p${i}`, date, sign * (1 + int(60000)), t, int(5) === 0 ? 'rent' : 'settlement'))
  }
  return { balances, payments }
}

test(`#763 Invarianten (${RUNS} Bestände, Startwert 763): Rest = Ergebnis minus Zahlungen, Richtung, jede Zahlung genau einmal`, () => {
  const r = random(763)
  for (let run = 0; run < RUNS; run++) {
    const { balances, payments } = world(r)
    const { open, unassigned } = settlementLedgerOf(balances, payments)
    for (const o of open) {
      const paid = o.payments.reduce((a, p) => a + p.cents, 0)
      assert.equal(o.openCents, o.dueCents - paid, `Lauf ${run}: offen = Ergebnis − Zahlungen`)
      assert.ok(o.openCents === 0 || Math.sign(o.openCents) === Math.sign(o.dueCents), `Lauf ${run}: nie falsch herum`)
      assert.ok(Math.abs(o.openCents) <= Math.abs(o.dueCents), `Lauf ${run}: nie mehr offen als das Ergebnis`)
      for (const p of o.payments) assert.ok(p.date > o.periodTo, `Lauf ${run}: nur Zahlungen nach dem Zeitraum`)
    }
    for (const p of payments.filter((x) => x.kind === 'settlement')) {
      const used = open.flatMap((o) => o.payments).filter((x) => x.paymentId === p.id).reduce((a, x) => a + x.cents, 0)
      const rest = unassigned.filter((u) => u.paymentId === p.id).reduce((a, u) => a + u.cents, 0)
      assert.equal(used + rest, p.amountCents, `Lauf ${run}: Zahlung ${p.id} zählt genau einmal`)
    }
    assert.ok(open.every((o) => o.payments.every((x) => payments.find((p) => p.id === x.paymentId)?.kind === 'settlement')), `Lauf ${run}: Miete zählt nie`)
    // Lösen oder Löschen der jüngsten Zahlung stellt genau ihre Anteile wieder offen; die übrigen bleiben, wie sie waren.
    const latest = [...payments].filter((p) => p.kind === 'settlement' && p.amountCents !== 0).sort((x, y) => (x.date === y.date ? (x.id < y.id ? -1 : 1) : x.date < y.date ? -1 : 1)).at(-1)
    if (latest) {
      const without = settlementLedgerOf(balances, payments.filter((p) => p.id !== latest.id)).open
      for (const o of open) {
        const share: number = o.payments.filter((x) => x.paymentId === latest.id).reduce((sum, x) => sum + x.cents, 0)
        assert.equal(without.find((w) => w.key === o.key)?.openCents, o.openCents + share, `Lauf ${run}: ohne ${latest.id} wieder offen`)
      }
    }
    assert.deepEqual(settlementLedgerOf(balances, []).open.map((o) => o.openCents), balances.map((b) => b.dueCents), `Lauf ${run}: ohne Zahlung alles offen`)
    // Reihenfolge der Eingabe ändert nichts (dieselbe Zahlung tilgt in jeder Ansicht dasselbe).
    const shuffled = settlementLedgerOf([...balances].reverse(), [...payments].reverse())
    const byKey = new Map(shuffled.open.map((o) => [o.key, o.openCents]))
    for (const o of open) assert.equal(byKey.get(o.key), o.openCents, `Lauf ${run}: unabhängig von der Reihenfolge`)
    // Neu abgeschlossen mit anderem Ergebnis: Dieselben Zahlungen rechnen gegen den neuen Stand.
    const first = balances[0]
    if (first) {
      const changed = settlementLedgerOf([{ ...first, dueCents: first.dueCents * 2 }, ...balances.slice(1)], payments).open.find((o) => o.key === first.key)
      const before = open.find((o) => o.key === first.key)
      assert.ok(changed && before)
      const paidChanged = changed.payments.reduce((a, p) => a + p.cents, 0)
      assert.equal(changed.openCents, first.dueCents * 2 - paidChanged, `Lauf ${run}: neuer Abschluss, neuer Rest`)
    }
  }
})

// ---------- Bestimmung durch den Mieter (§ 366 Abs. 1 BGB, Durchsicht M1) ----------

const designated = (id: string, date: string, cents: number, designation: string, tenancyId = 't1'): Payment =>
  ({ id, tenancyId, date, amountCents: cents, kind: 'settlement', designatedSettlement: designation })
const y2024 = balance({ key: 'objekt:h|2024-01|t1', label: 'Abrechnung 2024', periodTo: '2024-12-31', dueCents: 10000 })
const y2025 = balance({ key: 'objekt:h|2025-01|t1', label: 'Abrechnung 2025', periodTo: '2025-12-31', dueCents: 5000 })

test('#763 M1: eine für 2025 bestimmte Zahlung tilgt 2025, nicht die ältere 2024', () => {
  const { open } = settlementLedgerOf([y2024, y2025], [designated('p', '2026-03-10', 5000, 'objekt:h|2025-01')])
  assert.deepEqual(open.map((o) => [o.label, o.openCents]), [['Abrechnung 2024', 10000], ['Abrechnung 2025', 0]])
  // ohne Bestimmung wie bisher: die ältere zuerst
  assert.deepEqual(settlementLedgerOf([y2024, y2025], [pay('p', '2026-03-10', 5000)]).open.map((o) => o.openCents), [5000, 5000])
})

test('#763 M1: Überschuss einer bestimmten Zahlung geht nicht still an einen anderen Posten; unbekannte Bestimmung gilt als unbestimmt', () => {
  const over = settlementLedgerOf([y2024, y2025], [designated('p', '2026-03-10', 8000, 'objekt:h|2025-01')])
  assert.deepEqual(over.open.map((o) => o.openCents), [10000, 0])
  assert.deepEqual(over.unassigned.map((u) => [u.paymentId, u.cents, u.designatedSettlement]), [['p', 3000, 'objekt:h|2025-01']])
  const stale = settlementLedgerOf([y2024, y2025], [designated('p', '2026-03-10', 5000, 'objekt:h|2023-01')])
  assert.deepEqual(stale.open.map((o) => o.openCents), [5000, 5000])
  assert.deepEqual(stale.stale, [{ paymentId: 'p', designatedSettlement: 'objekt:h|2023-01' }])
  // für ein anderes Mietverhältnis bestimmt: dessen Posten gibt es hier nicht, also unbestimmt
  assert.deepEqual(settlementLedgerOf([y2024], [designated('q', '2026-03-10', 1000, 'objekt:h|2024-01', 't2')]).stale.map((s) => s.paymentId), ['q'])
})

// Die Regel vor der Bestimmung (#308): die älteste Abrechnung zuerst, als Orakel für „ohne Bestimmung wie vorher“.
function fifoOracle(balances: readonly ClosedBalance[], payments: readonly Payment[]): Map<string, number> {
  const open = new Map(balances.map((b) => [b.key, b.dueCents]))
  const order = [...balances].sort((a, b) => (a.periodTo === b.periodTo ? (a.key < b.key ? -1 : 1) : a.periodTo < b.periodTo ? -1 : 1))
  for (const p of [...payments].filter((x) => x.kind === 'settlement' && x.amountCents !== 0).sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1))) {
    const sign = Math.sign(p.amountCents)
    let rest = Math.abs(p.amountCents)
    for (const b of order) {
      const o = open.get(b.key) ?? 0
      if (rest === 0 || b.tenancyId !== p.tenancyId || b.periodTo >= p.date || Math.sign(o) !== sign) continue
      const t = Math.min(rest, Math.abs(o))
      open.set(b.key, o - sign * t)
      rest -= t
    }
  }
  return open
}

test(`#763 M1 Invarianten mit Bestimmung (${RUNS} Bestände, Startwert 3661): genau einmal, nie bei einem anderen Posten, ohne Bestimmung wie vorher`, () => {
  const r = random(3661)
  for (let run = 0; run < RUNS; run++) {
    const { balances, payments } = world(r)
    // ohne Bestimmung: dasselbe wie die bisherige Regel
    const plain = settlementLedgerOf(balances, payments)
    const oracle = fifoOracle(balances, payments)
    for (const o of plain.open) assert.equal(o.openCents, oracle.get(o.key), `Lauf ${run}: ohne Bestimmung wie vorher`)
    // jede zweite Zahlung der Art Abrechnung bekommt eine Bestimmung: einen Posten ihres Mietverhältnisses oder einen, den es nicht gibt
    const designatedPayments: Payment[] = payments.map((p, i) => {
      if (p.kind !== 'settlement' || i % 2 === 1) return p
      const own = balances.filter((b) => b.tenancyId === p.tenancyId)
      const pick = own[Math.floor(r() * (own.length + 1))]
      return { ...p, designatedSettlement: pick ? designationOf(pick) : 'objekt:h|1999-01' }
    })
    const { open, unassigned, stale } = settlementLedgerOf(balances, designatedPayments)
    for (const p of designatedPayments.filter((x) => x.kind === 'settlement' && x.amountCents !== 0)) {
      const parts = open.flatMap((o) => o.payments.filter((x) => x.paymentId === p.id).map((x) => ({ key: o.key, cents: x.cents })))
      const rest = unassigned.filter((u) => u.paymentId === p.id).reduce((a, u) => a + u.cents, 0)
      assert.equal(parts.reduce((a, x) => a + x.cents, 0) + rest, p.amountCents, `Lauf ${run}: ${p.id} genau einmal`)
      const d = p.designatedSettlement
      if (d && !stale.some((s) => s.paymentId === p.id)) {
        for (const x of parts) assert.equal(x.key, `${d}|${p.tenancyId}`, `Lauf ${run}: ${p.id} nur beim bestimmten Posten`)
      }
    }
    for (const o of open) {
      assert.equal(o.openCents, o.dueCents - o.payments.reduce((a, x) => a + x.cents, 0), `Lauf ${run}: offen = Ergebnis − Zahlungen`)
      assert.ok(o.openCents === 0 || Math.sign(o.openCents) === Math.sign(o.dueCents), `Lauf ${run}: nie falsch herum`)
    }
    // Das Geld bleibt dasselbe: angerechnet plus nicht zugeordnet ist die Summe der Zahlungen, mit und ohne Bestimmung.
    const total = (l: ReturnType<typeof settlementLedgerOf>) => l.open.reduce((a, o) => a + o.dueCents - o.openCents, 0) + l.unassigned.reduce((a, u) => a + u.cents, 0)
    assert.equal(total({ open, unassigned, stale }), total(plain), `Lauf ${run}: Summe unverändert`)
  }
})
