// Ergebnis der abgeschlossenen Abrechnung als offener Posten (#763): die eine Stelle, settlementClaims.ts.
// Beispiele und Invarianten über zufällige Bestände mit festem Startwert.
import assert from 'node:assert/strict'
import test from 'node:test'
import { periodKey } from '../../shared/period.ts'
import type { Payment, Property } from '../../shared/types.ts'
import { closedBalancesOf, designationOf, settlementClaimsView, settlementLedgerOf, settlementVatInYear, type ClosedBalance } from '../src/settlementClaims.ts'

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

// #1021: Eine Nachberechnung steht neben ihrer Abrechnung, entsteht aber oft erst nach der Abrechnung des Folgejahrs.
test('#1021: eine Zahlung ohne Zuordnung tilgt zuerst, was bei ihrem Eingang schon offen war, nicht die spätere Nachberechnung', () => {
  const y25 = balance({ dueCents: 40000, sentAt: '2026-03-01' })
  const y26 = balance({ key: 'objekt:h|2026-01|t1', label: 'Abrechnung 2026', periodTo: '2026-12-31', sentAt: '2027-03-01', closedOn: '2027-02-20', dueCents: 40000 })
  const extra = (dueCents: number) => balance({ key: 'objekt:h|supplement-1|2025-01|t1', label: 'Nachberechnung', dueCents, sentAt: null, closedOn: '2027-06-01', supplement: true })
  const open = (list: ClosedBalance[], payments: Payment[]) => {
    const r = settlementLedgerOf(list, payments)
    return [...list.map((b) => r.open.find((o) => o.key === b.key)?.openCents), r.unassigned.reduce((a, u) => a + u.cents, 0)]
  }
  const both = [pay('a', '2026-04-01', 40000), pay('b', '2027-04-01', 40000)]
  assert.deepEqual(open([y25, extra(15000), y26], both), [0, 15000, 0, 0])
  // Auch eine Zahlung vor dem Versand der Abrechnung 2026 gehört zu ihr: Beide Posten gab es noch nicht, es bleibt beim Bisherigen
  assert.deepEqual(open([y25, extra(15000), y26], [both[0] ?? assert.fail(), pay('b', '2027-02-01', 40000)]), [0, 15000, 0, 0])
  // Überzahlt: Erst wenn sonst nichts offen ist, deckt der Rest die Nachberechnung (50 € auf 150 €)
  assert.deepEqual(open([y25, extra(15000), y26], [both[0] ?? assert.fail(), pay('b', '2027-04-01', 45000)]), [0, 10000, 0, 0])
  // Nach der Nachberechnung gezahlt: Die Abrechnung 2026 ist die ältere Schuld (§ 366 Abs. 2 BGB)
  assert.deepEqual(open([y25, extra(15000), y26], [both[0] ?? assert.fail(), pay('b', '2027-06-20', 45000)]), [0, 10000, 0, 0])
  // Ein Versanddatum vor dem Anlegen macht sie nicht älter
  assert.deepEqual(open([y25, { ...extra(15000), sentAt: '2027-02-01' }, y26], both), [0, 15000, 0, 0])
  // Entsteht die Nachberechnung vor der Abrechnung 2026, ist sie die ältere
  const early = { ...extra(15000), closedOn: '2026-11-01' }
  assert.deepEqual(open([y25, early, y26], [both[0] ?? assert.fail(), pay('b', '2026-12-01', 15000), pay('c', '2027-04-01', 40000)]), [0, 0, 0, 0])
  assert.deepEqual(open([y25, early, y26], [both[0] ?? assert.fail(), pay('c', '2027-04-01', 40000)]), [0, 0, 15000, 0])
  // Guthaben: Die Auszahlung zu 2026 deckt nicht das spätere Guthaben der Nachberechnung
  assert.deepEqual(open([{ ...y25, dueCents: -5000 }, extra(-7000), { ...y26, dueCents: -9000 }], [pay('a', '2026-04-01', -5000), pay('b', '2027-04-01', -9000)]), [0, -7000, 0, 0])
  // Nachzahlung und Guthaben nebeneinander: Eine Zahlung des Mieters mindert kein Guthaben
  assert.deepEqual(open([y25, extra(-10000)], [pay('a', '2026-04-01', 30000)]), [10000, -10000, 0])
})

// #1336: dieselbe Regel für gewöhnliche Abrechnungen. Zuerst zählt, was es beim Eingang der Zahlung gab.
const older = (over: Partial<ClosedBalance> = {}) => balance({ key: 'objekt:h|2024-01|t1', label: 'Abrechnung 2024', periodTo: '2024-12-31', sentAt: null, closedOn: '2026-06-01', dueCents: 15000, ...over })
const younger = (over: Partial<ClosedBalance> = {}) => balance({ sentAt: '2026-03-01', closedOn: '2026-02-20', dueCents: 20000, ...over })
const restOf = (list: ClosedBalance[], payments: Payment[]) => {
  const r = settlementLedgerOf(list, payments)
  return [...list.map((b) => r.open.find((o) => o.key === b.key)?.openCents), r.unassigned.reduce((a, u) => a + u.cents, 0)]
}

test('#1336: 2025 ist bezahlt, danach wird 2024 abgeschlossen: 2025 bleibt bezahlt, 2024 ist offen', () => {
  const paid = [pay('a', '2026-03-10', 20000)]
  assert.deepEqual(restOf([older(), younger()], paid), [15000, 0, 0])
  // Überzahlt: Der Rest deckt die spätere Abrechnung
  assert.deepEqual(restOf([older(), younger()], [pay('a', '2026-03-10', 25000)]), [10000, 0, 0])
  // Guthaben ebenso: Die Auszahlung zu 2025 deckt nicht das später entstandene Guthaben 2024
  assert.deepEqual(restOf([older({ dueCents: -15000 }), younger({ dueCents: -20000 })], [pay('a', '2026-03-10', -20000)]), [-15000, 0, 0])
  // 2024 war schon abgeschlossen: die ältere Schuld zuerst, wie bisher
  assert.deepEqual(restOf([older({ closedOn: '2025-05-01' }), younger()], paid), [0, 15000, 0])
  // Beide am selben Tag abgeschlossen (Einrichtung), Zahlung davor oder danach: nach dem Zeitraum, wie bisher
  for (const date of ['2026-03-10', '2026-07-10']) assert.deepEqual(restOf([older(), younger({ sentAt: null, closedOn: '2026-06-01' })], [pay('a', date, 20000)]), [0, 15000, 0], date)
})

test('#1336: außerhalb verschickt und erst nach der Zahlung abgeschlossen', () => {
  const paid = [pay('a', '2026-03-10', 20000)]
  // 2025 versandt am 01.03., bezahlt am 10.03., abgeschlossen erst am 15.03.; 2024 am 12.03. abgeschlossen und nie versandt
  assert.deepEqual(restOf([older({ closedOn: '2026-03-12' }), younger({ closedOn: '2026-03-15' })], paid), [15000, 0, 0])
  // 2024 nachgetragen und mit früherem Versand: Die beim Eingang abgeschlossene 2025 bleibt bezahlt
  assert.deepEqual(restOf([older({ sentAt: '2026-02-01' }), younger()], paid), [15000, 0, 0])
  // Eine neue Zahlung nach beiden tilgt die früher versandte zuerst (§ 366 Abs. 2 BGB)
  assert.deepEqual(restOf([older({ sentAt: '2025-05-01' }), younger()], [pay('a', '2026-07-01', 15000)]), [0, 20000, 0])
})

test('#1336: wieder geöffnet und neu abgeschlossen: Es zählt der erste Abschluss, für den Mieter, der damals eine Abrechnung hatte', () => {
  const stand = (cents: number, ids = ['t1']) => ({ statements: ids.map((tenancyId) => ({ tenancyId, balanceCents: -cents })) })
  const of = (tenancyIds: string[]) => closedBalancesOf({
    properties: [{ id: 'h', periodRules: { startMonth: 1, changes: [] } }], heatingPlants: [], closedHeating: [],
    closed: [
      { propertyId: 'h', period: periodKey('2024-01'), closedAt: '2026-06-01T08:00:00.000Z', sentAt: null, settlement: stand(15000) },
      { propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-08-01T08:00:00.000Z', sentAt: null, settlement: stand(20000) },
    ],
    earlierClosings: [{ owner: 'objekt:h', period: periodKey('2025-01'), closedAt: '2026-02-20T08:00:00.000Z', sentAt: '2026-03-01', tenancyIds }],
  })
  assert.deepEqual(restOf(of(['t1']), [pay('a', '2026-03-10', 20000)]), [15000, 0, 0])
  assert.deepEqual(restOf(of(['t2']), [pay('a', '2026-03-10', 20000)]), [0, 15000, 0])
})

test('#1336: Die Umsatzsteuer einer Zahlung bleibt bei der Abrechnung, die sie bezahlt hat', () => {
  const vat = (list: ClosedBalance[]) => settlementVatInYear(settlementLedgerOf(list, [pay('a', '2026-03-10', 20000)]).open, 2026).get('t1')
  const y25 = younger({ dueVatCents: 3193 })
  assert.equal(vat([y25]), 3193)
  // Die später abgeschlossene 2024 trägt keine Steuer; sie nimmt der vereinnahmten Steuer nichts weg
  assert.equal(vat([older(), y25]), 3193)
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
    // #1021: Eine Nachberechnung ändert nichts daran, was die Zahlungen vor ihr getilgt haben, und die übrigen Posten bekommen nie
    // weniger als zuvor aus Zahlungen vor ihr. Sie entsteht nach allen Abrechnungen des Bestands.
    const since = `${2026 + (run % 2)}-06-15`
    const extra = balance({ key: 'objekt:h|supplement-1|2023-01|t1', periodTo: '2023-12-31', dueCents: run % 3 === 0 ? -20000 : 20000, sentAt: null, closedOn: since, supplement: true })
    const withExtra = settlementLedgerOf([...balances, extra], payments).open
    const early = (o: { payments: { date: string; cents: number }[] } | undefined) => (o?.payments ?? []).filter((x) => x.date < since)
    for (const o of open) assert.deepEqual(early(withExtra.find((x) => x.key === o.key)), early(o), `Lauf ${run}: Nachberechnung verdrängt frühere Tilgung`)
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

test('#763 M1: Überschuss einer bestimmten Zahlung geht nicht still an einen anderen Posten, er ist beim eigenen zu erstatten; unbekannte Bestimmung gilt als unbestimmt', () => {
  // Durchsicht des Zweigs, B1: Eine zugeordnete Zahlung zählt immer ganz bei ihrem Posten; zu viel Gezahltes ist dort zu
  // erstatten (Rest mit anderem Vorzeichen), statt als nicht zugeordnet zu verschwinden.
  const over = settlementLedgerOf([y2024, y2025], [designated('p', '2026-03-10', 8000, 'objekt:h|2025-01')])
  assert.deepEqual(over.open.map((o) => o.openCents), [10000, -3000])
  assert.deepEqual(over.unassigned, [])
  const stale = settlementLedgerOf([y2024, y2025], [designated('p', '2026-03-10', 5000, 'objekt:h|2023-01')])
  assert.deepEqual(stale.open.map((o) => o.openCents), [5000, 5000])
  assert.deepEqual(stale.stale, [{ paymentId: 'p', designatedSettlement: 'objekt:h|2023-01' }])
  // für ein anderes Mietverhältnis bestimmt: dessen Posten gibt es hier nicht, also unbestimmt
  assert.deepEqual(settlementLedgerOf([y2024], [designated('q', '2026-03-10', 1000, 'objekt:h|2024-01', 't2')]).stale.map((s) => s.paymentId), ['q'])
})

// Wiedereröffnet mit umgekehrtem Ergebnis: Eine der Abrechnung zugeordnete Zahlung gegen die Richtung ihres Ergebnisses
// gehört weiter zu ihr (die Auszahlung des alten Guthabens erhöht die neue Nachzahlung, die gezahlte alte Nachzahlung das
// neue Guthaben). Eine Zahlung in Richtung des Ergebnisses, die darüber hinausgeht, bleibt nicht zugeordnet (#763 M1).
test('Wiedereröffnet: eine zugeordnete Zahlung gegen die Richtung ihres Ergebnisses zählt beim Posten, in beide Richtungen', () => {
  const back = balance({ dueCents: 10400 })
  const payout = settlementLedgerOf([back], [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01')])
  assert.deepEqual([payout.open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), payout.unassigned], [[[22300, [-11900]]], []])
  // Danach zahlt der Mieter ohne Zuordnung: Er tilgt die ganzen 223 €, nicht nur die 104 €.
  const settled = settlementLedgerOf([back], [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01'), pay('b', '2026-05-10', 22300)])
  assert.deepEqual([settled.open.map((o) => o.openCents), settled.unassigned], [[0], []])
  const credit = balance({ dueCents: -11900 })
  const paidIn = settlementLedgerOf([credit], [designated('a', '2026-04-01', 10400, 'objekt:h|2025-01')])
  assert.deepEqual([paidIn.open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), paidIn.unassigned], [[[-22300, [10400]]], []])
  // Ohne Zuordnung wie bisher: mehrdeutig, also nicht zugeordnet.
  const plain = settlementLedgerOf([back], [pay('a', '2026-04-01', -11900)])
  assert.deepEqual([plain.open.map((o) => o.openCents), plain.unassigned.map((u) => u.cents)], [[10400], [-11900]])
  // Guthaben 280 €, zugeordnet 420 € ausgezahlt, der Mieter gibt 140 € zugeordnet zurück: beglichen, nichts übrig, auch wenn
  // die Rückzahlung erst nach der Auszahlung kommt.
  const back280 = balance({ dueCents: -28000 })
  for (const dates of [['2026-04-01', '2026-04-05'], ['2026-04-05', '2026-04-01']]) {
    const l = settlementLedgerOf([back280], [designated('a', dates[0] ?? '', -42000, 'objekt:h|2025-01'), designated('b', dates[1] ?? '', 14000, 'objekt:h|2025-01')])
    assert.deepEqual([l.open.map((o) => o.openCents), l.unassigned], [[0], []], `Auszahlung am ${dates[0]}`)
  }
  // #790: Nachzahlung 300 € und 100 € nachgezahlt; 150 € zugeordnet ausgezahlt: 100 € stehen dem Mieter zu, die übrigen
  // 50 € schuldet er zusätzlich zur Nachzahlung (offen 350 €).
  const later = settlementLedgerOf([balance({ dueCents: 30000, laterPrepaymentCents: 10000 })], [designated('a', '2026-04-01', -15000, 'objekt:h|2025-01')])
  assert.deepEqual([later.open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), later.unassigned], [[[35000, [-15000]]], []])
})

// Durchsicht des Zweigs, B1: Verkleinert sich das Ergebnis nach dem Wiederöffnen in derselben Richtung, bleibt die
// zugeordnete Zahlung ganz beim Posten. Zu viel ausgezahltes Guthaben ist zurückzufordern, zu viel gezahlte Nachzahlung zu
// erstatten; nichts steht als nicht zugeordnet da.
test('B1: verkleinertes Guthaben und verkleinerte Nachzahlung: die zugeordnete Zahlung zählt ganz, der Rest wechselt das Vorzeichen', () => {
  const credit = settlementLedgerOf([balance({ dueCents: -5000 })], [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01')])
  assert.deepEqual([credit.open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), credit.unassigned], [[[6900, [-11900]]], []])
  const back = settlementLedgerOf([balance({ dueCents: 10000 })], [designated('a', '2026-04-01', 30000, 'objekt:h|2025-01')])
  assert.deepEqual([back.open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), back.unassigned], [[[-20000, [30000]]], []])
  // Danach gleicht eine Zahlung ohne Zuordnung den Rest aus, in seiner Richtung: der Mieter zahlt 69 € zurück.
  const repaid = settlementLedgerOf([balance({ dueCents: -5000 })], [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01'), pay('b', '2026-05-01', 6900)])
  assert.deepEqual([repaid.open.map((o) => o.openCents), repaid.unassigned], [[0], []])
  // Ohne Zuordnung wie bisher: nur bis zur Höhe des Guthabens, der Rest nicht zugeordnet.
  const plain = settlementLedgerOf([balance({ dueCents: -5000 })], [pay('a', '2026-04-01', -11900)])
  assert.deepEqual([plain.open.map((o) => o.openCents), plain.unassigned.map((u) => u.cents)], [[0], [-6900]])
})

test('B1: mehrere Posten, Zahlungen ohne Zuordnung nach § 366 Abs. 2 BGB unverändert neben einer zugeordneten', () => {
  // 2024 Nachzahlung 100 €, 2025 Guthaben 50 € (vorher 119 € ausgezahlt und 2025 zugeordnet): 2025 sind 69 € zurückzufordern.
  // Eine Zahlung des Mieters ohne Zuordnung über 120 € tilgt zuerst 2024 (100 €); die übrigen 20 € gehen an 2025, wo der
  // Mieter 69 € schuldet (seine Richtung). Offen bleiben dort 49 €.
  const l = settlementLedgerOf([y2024, balance({ dueCents: -5000 })], [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01'), pay('b', '2026-05-01', 12000)])
  assert.deepEqual(l.open.map((o) => [o.label, o.openCents]), [['Abrechnung 2024', 0], ['Abrechnung 2025', 4900]])
  assert.deepEqual(l.unassigned, [])
})

test('B4: Ergebnis 0 nach Wiederöffnen: der Posten bleibt, solange eine zugeordnete Zahlung auf ihn zeigt', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const input = {
    properties: [house], heatingPlants: [], closedHeating: [],
    closed: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-05-02T08:00:00.000Z', sentAt: null, settlement: { statements: [{ tenancyId: 't1', balanceCents: 0 }] } }],
  }
  assert.deepEqual(closedBalancesOf(input).map((b) => b.key), [], 'ohne Zahlung kein Posten')
  const kept = closedBalancesOf({ ...input, designated: new Set(['objekt:h|2025-01|t1']) })
  assert.deepEqual(kept.map((b) => [b.key, b.dueCents]), [['objekt:h|2025-01|t1', 0]])
  const l = settlementLedgerOf(kept, [designated('a', '2026-04-01', -11900, 'objekt:h|2025-01')])
  assert.deepEqual([l.open.map((o) => o.openCents), l.unassigned, l.stale], [[11900], [], []])
})

test('B1: Weg d (Schlüssel anlage:) mit Umkehr: die zugeordnete Auszahlung zählt bei der Heizkostenabrechnung', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const view = settlementClaimsView({
    properties: [house],
    heatingPlants: [{ id: 'p', propertyId: 'h', periodStartMonth: 10, periodChanges: [], separateSpans: [{ from: '2024-01', until: null }] }],
    closedSettlements: [],
    // wieder geöffnet und neu abgeschlossen: vorher Guthaben 45 € (ausgezahlt), jetzt Nachzahlung 30 €
    closedHeatingSettlements: [{ plantId: 'p', period: periodKey('2024-10'), closedAt: '2025-12-03T10:00:00.000Z', sentAt: null, settlement: { statements: [{ tenancyId: 't1', balanceCents: -3000, scope: 'heating' }] } }],
    payments: [designated('a', '2025-11-10', -4500, 'anlage:p|2024-10')],
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Jonas Hartmann', end: null }],
    units: [{ id: 'u1', name: 'EG', propertyId: 'h' }],
  }, 'h')
  assert.deepEqual(view.claims.map((c) => [c.designation, c.dueCents, c.openCents]), [['anlage:p|2024-10', 3000, 7500]])
  assert.deepEqual([view.unassigned, view.staleDesignations], [[], []])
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
        // B1: Eine zugeordnete Zahlung zählt immer ganz bei ihrem Posten, in jeder Richtung; nichts nicht zugeordnet.
        assert.equal(rest, 0, `Lauf ${run}: ${p.id} ganz beim Posten`)
      }
    }
    for (const o of open) {
      assert.equal(o.openCents, o.dueCents - o.payments.reduce((a, x) => a + x.cents, 0), `Lauf ${run}: offen = Ergebnis − Zahlungen`)
    }
    // Nicht zugeordnet ist nur der Überschuss von Zahlungen ohne (gültige) Zuordnung.
    for (const u of unassigned) {
      const p = designatedPayments.find((x) => x.id === u.paymentId)
      assert.ok(!p?.designatedSettlement || stale.some((x) => x.paymentId === u.paymentId), `Lauf ${run}: ${u.paymentId} zugeordnet und doch nicht zugeordnet`)
    }
    // Zweite Durchsicht, Testlücken: Ein Posten ohne zugeordnete Zahlung (und ohne Regel 3) steht nie falsch herum. Ein
    // Rest ohne Zuordnung lässt bei keinem Posten seines Mietverhältnisses, der vorher endete, Platz in seiner Richtung;
    // der Platz ist, was nach den zugeordneten Zahlungen je Seite bleibt (mit Übertrag, wenn eine Seite unter null geht).
    const validDesignation = (p: Payment) => p.designatedSettlement && !stale.some((x) => x.paymentId === p.id) ? `${p.designatedSettlement}|${p.tenancyId}` : null
    const roomOf = (o: (typeof open)[number]) => {
      const own = designatedPayments.filter((p) => p.kind === 'settlement' && validDesignation(p) === o.key)
      const ownIds = new Set(own.map((p) => p.id))
      let by = Math.max(0, o.dueCents) - own.filter((p) => p.amountCents > 0).reduce((a, p) => a + p.amountCents, 0)
      let to = Math.max(0, -o.dueCents) + (o.laterPrepaymentCents ?? 0) + own.filter((p) => p.amountCents < 0).reduce((a, p) => a + p.amountCents, 0)
      if (by < 0) { to -= by; by = 0 }
      if (to < 0) { by -= to; to = 0 }
      const others = o.payments.filter((x) => !ownIds.has(x.paymentId))
      return { designated: own.length > 0, by: by - others.filter((x) => x.cents > 0).reduce((a, x) => a + x.cents, 0), to: to + others.filter((x) => x.cents < 0).reduce((a, x) => a + x.cents, 0) }
    }
    for (const o of open) {
      const r = roomOf(o)
      assert.ok(r.by >= 0 && r.to >= 0, `Lauf ${run}: ${o.key} ohne Zuordnung über das Offene hinaus getilgt`)
      if (!r.designated && (o.laterPrepaymentCents ?? 0) === 0) assert.ok(o.openCents === 0 || Math.sign(o.openCents) === Math.sign(o.dueCents), `Lauf ${run}: ${o.key} falsch herum ohne Zuordnung`)
    }
    for (const u of unassigned) {
      for (const o of open.filter((x) => x.tenancyId === u.tenancyId && x.periodTo < u.date)) {
        const r = roomOf(o)
        assert.equal(u.cents > 0 ? r.by : r.to, 0, `Lauf ${run}: ${u.paymentId} übrig, obwohl ${o.key} noch Platz hat`)
      }
    }
    // Das Geld bleibt dasselbe: angerechnet plus nicht zugeordnet ist die Summe der Zahlungen, mit und ohne Bestimmung.
    const total = (l: ReturnType<typeof settlementLedgerOf>) => l.open.reduce((a, o) => a + o.dueCents - o.openCents, 0) + l.unassigned.reduce((a, u) => a + u.cents, 0)
    assert.equal(total({ open, unassigned, stale }), total(plain), `Lauf ${run}: Summe unverändert`)
  }
})

// ---------- Später gezahlte Vorauszahlungen (#790, Regel 3, dritte Durchsicht M1) ----------

test('#790 M1: Nachzahlung voll gezahlt und die Vorauszahlung nachgezahlt: der Vermieter schuldet sie, nichts bleibt unzugeordnet', () => {
  const b = balance({ dueCents: 30000, laterPrepaymentCents: 10000 })
  for (const designation of [undefined, designationOf(b)]) {
    const p: Payment = { ...pay('n', '2026-03-10', 30000), ...(designation ? { designatedSettlement: designation } : {}) }
    const { open, unassigned } = settlementLedgerOf([b], [p])
    assert.deepEqual(open.map((o) => [o.openCents, o.payments.map((x) => x.cents)]), [[-10000, [30000]]], designation ?? 'ohne Bestimmung')
    assert.deepEqual(unassigned, [])
  }
  // Nur das Richtige gezahlt (200 €): beglichen.
  assert.deepEqual(settlementLedgerOf([b], [pay('n', '2026-03-10', 20000)]).open.map((o) => o.openCents), [0])
  // Nichts gezahlt: 200 € offen.
  assert.deepEqual(settlementLedgerOf([b], []).open.map((o) => o.openCents), [20000])
  // Guthaben 100 € und 100 € nachgezahlt: 200 € ausgezahlt heißt beglichen, ohne Rest.
  const credit = balance({ dueCents: -10000, laterPrepaymentCents: 10000 })
  const paidOut = settlementLedgerOf([credit], [pay('a', '2026-04-01', -20000)])
  assert.deepEqual([paidOut.open.map((o) => o.openCents), paidOut.unassigned], [[0], []])
  // Ergebnis 0 und 100 € nachgezahlt: die Auszahlung von 100 € gehört zum Posten.
  const zero = settlementLedgerOf([balance({ dueCents: 0, laterPrepaymentCents: 10000 })], [pay('a', '2026-04-01', -10000)])
  assert.deepEqual([zero.open.map((o) => o.openCents), zero.unassigned], [[0], []])
})

// Ohne Zuordnung (world() bestimmt nichts); mit Zuordnung darf der Rest das Vorzeichen wechseln (B1).
test(`#790 M1 Invarianten (${RUNS} Bestände, Startwert 790): offen = Ergebnis − nachgezahlt − Zahlungen, jede Zahlung genau einmal, nie über das Geschuldete`, () => {
  const r = random(790)
  for (let run = 0; run < RUNS; run++) {
    const { balances: plain, payments } = world(r)
    const balances = plain.map((b) => (r() < 0.5 ? { ...b, laterPrepaymentCents: 1 + Math.floor(r() * 40000) } : b))
    const { open, unassigned } = settlementLedgerOf(balances, payments)
    for (const o of open) {
      const later = o.laterPrepaymentCents ?? 0
      const toLandlord = o.payments.filter((x) => x.cents > 0).reduce((a, x) => a + x.cents, 0)
      const toTenant = -o.payments.filter((x) => x.cents < 0).reduce((a, x) => a + x.cents, 0)
      assert.equal(o.openCents, o.dueCents - later - toLandlord + toTenant, `Lauf ${run}: offen = Ergebnis − nachgezahlt − Zahlungen`)
      assert.ok(toLandlord <= Math.max(0, o.dueCents), `Lauf ${run}: der Mieter zahlt nie mehr als die Nachzahlung`)
      assert.ok(toTenant <= later + Math.max(0, -o.dueCents), `Lauf ${run}: der Vermieter zahlt nie mehr als Guthaben und Nachgezahltes`)
    }
    for (const p of payments.filter((x) => x.kind === 'settlement')) {
      const used = open.flatMap((o) => o.payments).filter((x) => x.paymentId === p.id).reduce((a, x) => a + x.cents, 0)
      const rest = unassigned.filter((u) => u.paymentId === p.id).reduce((a, u) => a + u.cents, 0)
      assert.equal(used + rest, p.amountCents, `Lauf ${run}: Zahlung ${p.id} zählt genau einmal`)
    }
    // Vierte Durchsicht: Bleibt von einer Zahlung ohne Bestimmung etwas übrig, ist die Seite ihrer Richtung bei jedem Posten
    // ihres Mietverhältnisses, dessen Zeitraum vorher endete, ausgeschöpft (sonst hätte sie ihn tilgen müssen).
    const side = (o: (typeof open)[number], sign: number) => {
      const sum = Math.abs(o.payments.filter((x) => Math.sign(x.cents) === sign).reduce((a, x) => a + x.cents, 0))
      return sign > 0 ? Math.max(0, o.dueCents) - sum : Math.max(0, -o.dueCents) + (o.laterPrepaymentCents ?? 0) - sum
    }
    for (const u of unassigned) {
      for (const o of open.filter((x) => x.tenancyId === u.tenancyId && x.periodTo < u.date)) {
        assert.equal(side(o, Math.sign(u.cents)), 0, `Lauf ${run}: ${u.paymentId} übrig, obwohl ${o.key} noch Platz hat`)
      }
    }
  }
})

// #790, vierte Durchsicht S3: Nach „Gezahlte ansetzen“ und gezahlter Nachzahlung tilgt eine Miete ohne Monat zuerst die
// alte Vorauszahlung; dann steht ein Rückstand im Mietkonto neben dem Betrag zugunsten des Mieters. Beides gleicht sich
// aus, bis zur Höhe des Rückstands, je Mietverhältnis nur einmal (die jüngste Abrechnung zuerst).
test('#790 S3: Betrag zugunsten des Mieters und Rückstand im Mietkonto gleichen sich aus, bis zur Höhe des Rückstands', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const stand = (cents: number) => ({ statements: [{ tenancyId: 't1', balanceCents: cents }] })
  const base = {
    properties: [house], heatingPlants: [], closedHeatingSettlements: [],
    closedSettlements: [
      { propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15', settlement: stand(-20000) },
      { propertyId: 'h', period: periodKey('2024-01'), closedAt: '2025-02-10T08:00:00.000Z', sentAt: '2025-02-15', settlement: stand(3000) },
    ],
    payments: [pay('s', '2026-02-25', 20000)],
    laterPrepayments: new Map([['objekt:h|2025-01|t1', 10000]]),
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Jonas Hartmann', end: null }],
    units: [{ id: 'u1', name: 'EG', propertyId: 'h' }],
  }
  const offsets = (arrears: number | null) => settlementClaimsView({ ...base, ...(arrears === null ? {} : { rentArrears: new Map([['t1', arrears]]) }) }, 'h')
    .claims.map((c) => [c.label, c.openCents, c.rentArrearsOffsetCents])
  // Fünfte Durchsicht S1: nur Nachgezahltes gleicht sich aus; das Guthaben 2024 bleibt auszuzahlen (§ 388 BGB: eine
  // Aufrechnung braucht eine Erklärung, die Mietfuchs nicht unterstellt).
  assert.deepEqual(offsets(60000), [['Abrechnung 2025', -10000, 10000], ['Abrechnung 2024', -3000, undefined]])
  assert.deepEqual(offsets(4000), [['Abrechnung 2025', -10000, 4000], ['Abrechnung 2024', -3000, undefined]], 'nur bis zur Höhe des Rückstands')
  assert.deepEqual(offsets(0), [['Abrechnung 2025', -10000, undefined], ['Abrechnung 2024', -3000, undefined]])
  assert.deepEqual(offsets(null), [['Abrechnung 2025', -10000, undefined], ['Abrechnung 2024', -3000, undefined]])
})

// Dieselbe Verteilung des Rückstands für den Kontoauszug (`withArrearsOffsets`): je Mietverhältnis einmal, jüngste zuerst.
test('#790: withArrearsOffsets verteilt den Rückstand wie die Posten, nur auf Beträge zugunsten des Mieters', async () => {
  const { withArrearsOffsets } = await import('../src/settlementClaims.ts')
  const open = [
    { ...balance({ key: 'a', periodTo: '2024-12-31' }), openCents: -3000 },
    { ...balance({ key: 'b', laterPrepaymentCents: 6000 }), openCents: -10000 },
    { ...balance({ key: 'c', tenancyId: 't2' }), openCents: 5000 },
  ]
  const got = withArrearsOffsets(open, new Map([['t1', 12000], ['t2', 9000]]))
  // Fünfte Durchsicht S1: höchstens das Nachgezahlte; „a“ ist ein Guthaben ohne Nachgezahltes und bleibt wie es ist.
  assert.deepEqual(got.map((o) => [o.key, o.rentArrearsOffsetCents]), [['a', undefined], ['b', 6000], ['c', undefined]])
  assert.deepEqual(withArrearsOffsets(open, new Map()).map((o) => o.rentArrearsOffsetCents), [undefined, undefined, undefined])
})

// Fünfte Durchsicht S1, Rückschritt gegen main: Ein Guthaben ohne nachgezahlte Vorauszahlungen und ein späterer Rückstand
// der Miete bleiben getrennt; der Posten verlangt die volle Auszahlung, wie vorher.
test('#790 fünfte Durchsicht S1: Guthaben ohne Nachgezahltes und Rückstand im Mietkonto gleichen sich nicht von selbst aus', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const view = settlementClaimsView({
    properties: [house], heatingPlants: [], closedHeatingSettlements: [],
    closedSettlements: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15', settlement: { statements: [{ tenancyId: 't1', balanceCents: 20000 }] } }],
    payments: [], laterPrepayments: new Map(), rentArrears: new Map([['t1', 5000]]),
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'A', end: null }], units: [{ id: 'u1', name: 'EG', propertyId: 'h' }],
  }, 'h')
  assert.deepEqual(view.claims.map((c) => [c.openCents, c.rentArrearsOffsetCents]), [[-20000, undefined]])
})

// Achte Durchsicht: Der Ausgleich ist Anzeige. Ohne Buchung bleibt „offen −X, Ausgleich X“ stehen; eine Auszahlung von
// Hand mindert den Ausgleich erst, wenn das offene Guthaben unter das Nachgezahlte sinkt (keine Schleife).
test('#790 achte Durchsicht: Ausgleich als Anzeige, Auszahlung von Hand mindert ihn über das offene Guthaben', () => {
  const house: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
  const view = (payments: { id: string; tenancyId: string; date: string; amountCents: number; kind: 'settlement'; designatedSettlement?: string }[]) => settlementClaimsView({
    properties: [house], heatingPlants: [], closedHeatingSettlements: [],
    closedSettlements: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15', settlement: { statements: [{ tenancyId: 't1', balanceCents: 44000 }] } }],
    payments, laterPrepayments: new Map([['objekt:h|2025-01|t1', 4000]]), rentArrears: new Map([['t1', 100000]]),
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'A', end: null }], units: [{ id: 'u1', name: 'EG', propertyId: 'h' }],
  }, 'h').claims.map((c) => [c.openCents, c.rentArrearsOffsetCents])
  assert.deepEqual(view([]), [[-48000, 4000]])
  const payout = (cents: number) => view([{ id: 'v', tenancyId: 't1', date: '2026-05-15', amountCents: -cents, kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' }])
  assert.deepEqual(payout(4000), [[-44000, 4000]], 'das Briefguthaben ausgezahlt: das Nachgezahlte bleibt offen')
  assert.deepEqual(payout(46000), [[-2000, 2000]])
  assert.deepEqual(payout(48000), [[0, undefined]])
})

// ---------- Umsatzsteuer (#316, S1-6b, Plan E16) ----------
// Der offene Rest kommt aus `chargeOf(...).balance.grossCents` (= `balanceCents`, I4a); „davon Umsatzsteuer“ teilt die
// Steuer des Saldos (`charge.balance.vatCents`) im Verhältnis auf jede Zahlung, mit deren Datum. Fall C5: Nachzahlung
// 1.071,00 €, darin 171,00 € Umsatzsteuer.
const c5Stand = (balanceVatCents: number | null) => ({
  statements: [{ tenancyId: 't1', balanceCents: -107100, ...(balanceVatCents === null ? {} : { charge: { balance: { grossCents: -107100, netCents: -107100 - balanceVatCents, vatCents: balanceVatCents } } }) }],
})
const c5View = (payments: Payment[], balanceVatCents: number | null = -17100) => settlementClaimsView({
  properties: [{ id: 'h', periodRules: { startMonth: 1, changes: [] } }],
  heatingPlants: [],
  closedSettlements: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-10T08:00:00.000Z', sentAt: '2026-02-15', settlement: c5Stand(balanceVatCents) }],
  closedHeatingSettlements: [],
  payments,
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Laden GmbH', end: null }],
  units: [{ id: 'u1', name: 'Laden', propertyId: 'h' }],
}, 'h')

test('USt: offener Rest C5 1.071,00, darin 171,00 Umsatzsteuer; Teilzahlung 500,00 trägt 79,83', () => {
  const [open] = c5View([]).claims
  assert.equal(open?.openCents, 107100)
  assert.equal(open?.dueVatCents, 17100)
  assert.equal(open?.openVatCents, 17100)
  const [paid] = c5View([pay('a', '2026-03-05', 50000)]).claims
  assert.deepEqual(paid?.payments, [{ paymentId: 'a', date: '2026-03-05', cents: 50000, vatCents: 7983 }])
  assert.equal(paid?.openCents, 57100)
  assert.equal(paid?.openVatCents, 17100 - 7983)
})

test('USt: Steuer der Nachzahlung hängt am Zahlungstag, je Zahlung mit deren Datum; Summe = Steuer des Saldos', () => {
  const [c] = c5View([pay('a', '2026-03-05', 50000), pay('b', '2027-01-10', 57100)]).claims
  assert.deepEqual(c?.payments.map((p) => [p.date, p.cents, p.vatCents]), [['2026-03-05', 50000, 7983], ['2027-01-10', 57100, 9117]])
  assert.equal(c?.openVatCents, 0)
})

test('USt: ohne Steuer im Stand (Wohnung, alter Abschluss) keine Felder der Umsatzsteuer, Posten wie bisher', () => {
  const [c] = c5View([pay('a', '2026-03-05', 50000)], null).claims
  assert.equal(c?.dueVatCents, undefined)
  assert.equal(c?.openVatCents, undefined)
  assert.deepEqual(c?.payments, [{ paymentId: 'a', date: '2026-03-05', cents: 50000 }])
})

// ---------- #1336: Reihenfolge nach dem Entstehen ----------

const day = (r: () => number, from: number, years: number) => `${from + Math.floor(r() * years)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
const minDay = (...d: (string | null | undefined)[]): string => d.filter((x): x is string => typeof x === 'string').sort()[0] ?? assert.fail()
const closedFirst = (b: ClosedBalance): string => minDay(b.closedOn, b.firstClosedOn)
const arisen = (b: ClosedBalance): string => minDay(b.closedOn, b.firstClosedOn, b.sentAt, b.firstSentAt)
function datedWorld(r: () => number): { balances: ClosedBalance[]; payments: Payment[] } {
  const { balances, payments } = world(r)
  return {
    payments,
    balances: balances.map((b): ClosedBalance => {
      const year = Number(b.periodTo.slice(0, 4)) + 1
      return { ...b, closedOn: day(r, year, 3), sentAt: r() < 0.4 ? null : day(r, year, 2), ...(r() < 0.2 ? { firstClosedOn: `${year}-01-02` } : {}) }
    }),
  }
}
// Die Reihenfolge bis 0.29.0: nur nach dem Zeitraum. So rechnet die Regel, wenn alle Posten am selben Tag entstanden sind
// (einmalig gegen den Stand v0.29.0 geprüft).
const byPeriod = (list: readonly ClosedBalance[]): ClosedBalance[] => list.map((b) => ({ ...b, closedOn: '2000-01-01', firstClosedOn: '2000-01-01', sentAt: null }))
const openOf = (list: readonly ClosedBalance[], payments: readonly Payment[]) => new Map(settlementLedgerOf(list, payments).open.map((o) => [o.key, o.openCents]))

test('#1336 Invarianten (4.000 Bestände): Ein später hinzukommender Posten öffnet keinen bezahlten; anders als bisher nur, wenn die ältere später entstand', () => {
  const r = random(1336)
  let differing = 0
  let added = 0
  for (let run = 0; run < 4000; run++) {
    const { balances, payments } = datedWorld(r)
    const now = openOf(balances, payments)
    // Alt gegen neu
    const before = openOf(byPeriod(balances), payments)
    const same = [...now].every(([k, v]) => before.get(k) === v)
    const inverted = balances.some((a) => balances.some((b) => a.tenancyId === b.tenancyId && a.periodTo < b.periodTo && (closedFirst(a) > closedFirst(b) || arisen(a) > arisen(b))))
    if (!inverted) assert.ok(same, `Lauf ${run}: in der Folge der Zeiträume entstanden, also wie bisher`)
    if (!same) differing++
    // Unter dem Strich ändert die Reihenfolge nichts: je Mietverhältnis und Richtung ist dieselbe Summe offen, solange jede Zahlung
    // nach allen Zeiträumen liegt (sonst entscheidet das Ende des Zeitraums mit).
    const late = payments.map((p) => ({ ...p, date: `2027${p.date.slice(4)}` }))
    const sum = (m: Map<string, number>) => [...m.values()].reduce((a, v) => a + v, 0)
    assert.equal(sum(openOf(balances, late)), sum(openOf(byPeriod(balances), late)), `Lauf ${run}: Summe`)
    // Neu entstanden nach allen Zahlungen: Kein anderer Posten wird offener, in keiner Richtung.
    const q = balance({ key: 'objekt:h|2022-01|t1', periodTo: '2022-12-31', dueCents: (run % 2 === 0 ? 1 : -1) * (1 + Math.floor(r() * 90000)), sentAt: null, closedOn: '2030-06-01' })
    const withQ = openOf([...balances, q], payments)
    for (const [k, v] of now) assert.equal(withQ.get(k), v, `Lauf ${run}: ${k} bleibt`)
    added++
    // Mit nachgetragenem früherem Versand: gilt, wenn die anderen Posten bei den Zahlungen schon versandt waren.
    const sent = balances.map((b) => ({ ...b, sentAt: `${Number(b.periodTo.slice(0, 4)) + 1}-01-01` }))
    const sentNow = openOf(sent, payments)
    const sentQ = openOf([...sent, { ...q, sentAt: day(r, 2023, 4) }], payments)
    for (const [k, v] of sentNow) assert.equal(sentQ.get(k), v, `Lauf ${run}: ${k} bleibt, auch mit früherem Versand`)
    // Wieder geöffnet und neu abgeschlossen: nichts verschiebt sich.
    const again = balances.map((b, i) => (i === run % balances.length ? { ...b, closedOn: '2031-01-01', firstClosedOn: closedFirst(b), sentAt: null, ...(b.sentAt === null ? {} : { firstSentAt: b.sentAt }) } : b))
    assert.deepEqual(openOf(again, payments), now, `Lauf ${run}: neu abgeschlossen`)
  }
  assert.ok(differing > 100 && added === 4000, `nur ${differing} Bestände mit Unterschied`)
})
