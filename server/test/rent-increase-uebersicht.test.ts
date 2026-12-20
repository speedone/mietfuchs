// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md):
// dieselbe Rechnung wie das Fenster. Jede Zeile gleicht dem Plan, den `planRentIncrease` mit denselben Eingaben und dem
// Zugang der Zeile ergibt; dazu die Stände und die Fälle, in denen die Übersicht nichts raten darf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, RentEntry, RentIncrease, Tenancy, Unit } from '../../shared/types.ts'
import { nextRentEvents, planEarliestRentIncrease, planRentIncrease, type RentIncreaseInput } from '../src/rentIncrease.ts'
import { overviewRequest, rentIncreaseOverviewRows, withIncreases } from '../src/rentIncreaseOverview.ts'

const TODAY = '2026-11-20'
const property: Property = { id: 'p1', name: 'Haus A', kind: 'mfh', address: '', rentCapReduced: false, state: 'BY', tightMarket: null } as Property
const unitOf = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: `W ${id}`, areaM2: 60, participates: true, ...over }) as Unit
const tenancyOf = (id: string, unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, personHistory: [],
  baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }], rentKind: 'free', rentIncreaseExcluded: false,
  costModel: 'settlement', heatingModel: 'settlement', ...over,
}) as Tenancy

function rowsOf(units: Unit[], tenancies: Tenancy[], comparison: number | null = null, today = TODAY) {
  return rentIncreaseOverviewRows({ today, property, units, tenancies, comparisonCentsPerM2: comparison })
}
const one = (t: Partial<Tenancy>, comparison: number | null = null, u: Partial<Unit> = {}) => {
  const { rows } = rowsOf([unitOf('u1', u)], [tenancyOf('t1', 'u1', t)], comparison)
  return rows[0] ?? assert.fail('keine Zeile')
}

// Das Fenster mit denselben Eingaben und dem Zugang (und Monat) der Zeile
function windowPlan(t: Tenancy, u: Unit, comparison: number | null, receivedOn: string, effectiveFrom: string | null) {
  return planRentIncrease({ today: TODAY, tenancy: t, unit: u, property, request: { ...overviewRequest(t.rentKind ?? null, comparison), receivedOn, ...(effectiveFrom ? { effectiveFrom } : {}) } })
}

test('#1067 Plan: Die Kappungsgrenze steht im Plan auch ohne Vergleichsmiete; der Plan bleibt „Angaben fehlen“', () => {
  const t = tenancyOf('t1', 'u1')
  const p = planRentIncrease({ today: TODAY, tenancy: t, unit: unitOf('u1'), property, request: overviewRequest('free', null) })
  assert.equal(p.state, 'incomplete')
  assert.deepEqual(p.needs, ['comparisonRent'])
  assert.equal(p.cap?.limitCents, 60000, '500 € + 20 %')
  assert.equal(p.maxCents, null)
})

test('#1067 Frühester Plan: Ist es heute zu früh, rechnet er zum frühesten Zugang, wie das Fenster mit diesem Zugang', () => {
  const t = tenancyOf('t1', 'u1', { start: '2025-11-15', baseRents: [{ from: '2025-11', monthlyCents: 50000 }] })
  const input: RentIncreaseInput = { today: TODAY, tenancy: t, unit: unitOf('u1'), property, request: overviewRequest('free', 1000) }
  const p = planEarliestRentIncrease(input)
  assert.equal(p.receivedOn, '2026-12-02')
  assert.equal(p.state, 'possible', p.reasons.join(' '))
  assert.equal(p.effectiveFrom, '2027-03')
  assert.deepEqual(p, planRentIncrease({ ...input, request: { ...input.request, receivedOn: '2026-12-02' } }))
})

test('#1067 Frühester Plan: Eine eingetragene künftige Modernisierung zählt nicht für die Fristen, das Wirksamwerden kommt nach ihr, sie kommt zur Kappungsgrenze hinzu', () => {
  const rents: RentEntry[] = [
    { from: '2020-01', monthlyCents: 50000, reason: 'agreement' },
    { from: '2027-03', monthlyCents: 55000, reason: 'modernization' },
  ]
  const t = tenancyOf('t1', 'u1', { baseRents: rents })
  const p = planEarliestRentIncrease({ today: TODAY, tenancy: t, unit: unitOf('u1'), property, request: overviewRequest('free', 1100) })
  assert.equal(p.state, 'possible', p.reasons.join(' '))
  assert.equal(p.effectiveFrom, '2027-04', 'nach der Stufe, nicht schon 02.2027')
  assert.equal(p.currentSince, '2020-01-01', 'die Modernisierung setzt die Fristen nicht neu in Gang')
  assert.equal(p.cap?.modernizationCents, 5000)
  assert.equal(p.cap?.limitCents, 50000 * 1.2 + 5000)
  assert.equal(p.currentCents, 55000)
  assert.equal(p.maxCents, 65000, 'Kappungsgrenze 650 € unter der Vergleichsmiete von 11 € × 60 m²')
  const row = one({ baseRents: rents }, 1100)
  assert.equal(row.status, 'now')
  assert.equal(row.increaseCents, 10000)
})

test('#1067 Zeilen: Stand jetzt möglich, später, mit Mehrbetrag aus dem Kleineren von Kappungsgrenze und Vergleichsmiete', () => {
  const now = one({}, 900)
  assert.equal(now.status, 'now')
  assert.equal(now.cap?.limitCents, 60000)
  assert.equal(now.comparisonLimitCents, 54000)
  assert.equal(now.maxCents, 54000)
  assert.equal(now.increaseCents, 4000)
  assert.equal(now.currentSince, '2020-01-01')
  const noComparison = one({})
  assert.equal(noComparison.status, 'now')
  assert.equal(noComparison.maxCents, null)
  assert.equal(noComparison.increaseCents, 10000, 'Spielraum bis zur Kappungsgrenze')
  const later = one({ start: '2025-11-15', baseRents: [{ from: '2025-11', monthlyCents: 50000 }] }, 900)
  assert.equal(later.status, 'later')
  assert.equal(later.earliestReceivedOn, '2026-12-02')
  assert.equal(later.effectiveFrom, '2027-03')
})

test('#1067 Zeilen: Vergleichsmiete nicht über der bisherigen Miete → „nicht möglich“, ebenso eine Kappungsgrenze darunter', () => {
  const low = one({}, 800)
  assert.equal(low.status, 'notAbove')
  assert.equal(low.increaseCents, 0, 'nie ein negativer Betrag (Integrationsdurchsicht S1)')
  assert.match(low.reason ?? '', /nicht über der bisherigen Miete/)
  // Erhöhung um 25 % vor einem Jahr: Ohne Vergleichsmiete liegt die Kappungsgrenze unter der Miete.
  const rents: RentEntry[] = [{ from: '2020-01', monthlyCents: 40000, reason: 'agreement' }, { from: '2025-08', monthlyCents: 50000, reason: 'agreement' }]
  const capped = one({ baseRents: rents })
  assert.equal(capped.status, 'notAbove')
  assert.ok((capped.increaseCents ?? 1) <= 0)
})

test('#1067 Zeilen: Beginnt die Staffel nach dem Stichtag, fehlt die Miete am Stichtag; keine Kappungsgrenze geraten', () => {
  const row = one({ start: '2019-01-01', baseRents: [{ from: '2024-06', monthlyCents: 50000 }] }, 1000)
  assert.equal(row.status, 'missing')
  assert.deepEqual(row.needs, ['rentAtCapDate'])
  assert.equal(row.cap, null)
  assert.equal(row.maxCents, null)
  assert.equal(row.increaseCents, null)
})

test('#1067 Zeilen: ohne Art der Miete oder Antwort zum Ausschluss fehlt eine Angabe, und es steht kein Betrag da', () => {
  for (const over of [{ rentKind: null }, { rentIncreaseExcluded: null }] as Partial<Tenancy>[]) {
    const row = one(over, 1000)
    assert.equal(row.status, 'missing')
    assert.equal(row.increaseCents, null)
    assert.equal(row.cap, null)
  }
})

test('#1067 Zeilen: Inklusivmiete ohne Vergleichsmiete fehlt nichts; mit ihr fehlt der Betriebskostenanteil', () => {
  assert.equal(one({ costModel: 'inclusive' }).status, 'now')
  const withCmp = one({ costModel: 'inclusive' }, 1000)
  assert.equal(withCmp.status, 'missing')
  assert.deepEqual(withCmp.needs, ['operatingCosts'])
  assert.equal(withCmp.inclusive, true)
})

test('#1067 Zeilen: Indexmiete nennt nur die Termine; Vertrag schließt aus; Staffelmiete erst nach der letzten Stufe', () => {
  const index = one({ rentKind: 'index', baseRents: [{ from: '2024-01', monthlyCents: 50000, reason: 'agreement', index: { month: '2023-10', value: 94.2, base: 2020 } }] })
  assert.equal(index.status, 'index')
  assert.equal(index.cap, null)
  assert.equal(index.increaseCents, null)
  assert.equal(index.earliestReceivedOn, '2025-01-02')
  const excluded = one({ rentIncreaseExcluded: true }, 1000)
  assert.equal(excluded.status, 'excluded')
  assert.match(excluded.reason ?? '', /schließt Mieterhöhungen aus/)
  const staggered = one({ rentKind: 'staggered', baseRents: [{ from: '2024-01', monthlyCents: 50000, reason: 'staggered' }, { from: '2026-01', monthlyCents: 52000, reason: 'staggered' }, { from: '2027-01', monthlyCents: 54000, reason: 'staggered' }] }, 1000)
  assert.equal(staggered.status, 'later')
  assert.equal(staggered.staggeredLastFrom, '2027-01')
  assert.equal(staggered.effectiveFrom, '2028-04', '15 Monate nach der letzten Stufe')
})

test('#1067 Zeilen: nur laufende Mietverhältnisse über Wohnraum des Objekts; Gewerbe wird gezählt; gekündigt bleibt mit Sperre', () => {
  const units = [unitOf('u1'), unitOf('u2', { kind: 'gewerbe' }), unitOf('u3'), unitOf('u4'), unitOf('fremd', { propertyId: 'p2' })]
  const tenancies = [
    tenancyOf('t1', 'u1'),
    tenancyOf('t2', 'u2'),
    tenancyOf('t3', 'u3', { end: '2026-10-31' }),
    tenancyOf('t4', 'u4', { start: '2027-01-01', baseRents: [{ from: '2027-01', monthlyCents: 50000 }] }),
    tenancyOf('t5', 'u3', { start: '2026-11-01', end: '2027-01-31', baseRents: [{ from: '2026-11', monthlyCents: 50000 }] }),
    tenancyOf('t6', 'fremd'),
  ]
  const { rows, notResidential } = rowsOf(units, tenancies, 1000)
  assert.deepEqual(rows.map((r) => r.tenancyId), ['t1', 't5'])
  assert.equal(notResidential, 1)
  assert.equal(rows[1]?.status, 'excluded')
  assert.match(rows[1]?.reason ?? '', /endet am 31\.01\.2027/)
})

test('#1067 Zeilen: offenes Verlangen und Wohnung als Vergleichswohnung in einem offenen Verlangen', () => {
  const { rows } = rowsOf([unitOf('u1'), unitOf('u2')], [tenancyOf('t1', 'u1'), tenancyOf('t2', 'u2')], 1000)
  const increase = (id: string, tenancyId: string, status: RentIncrease['status'], comparableUnit?: string): RentIncrease => ({
    id, tenancyId, kind: 'comparison', createdOn: TODAY, receivedOn: null, effectiveFrom: '2027-02', fromCents: 50000, toCents: 55000, status, agreedCents: null, decidedOn: null,
    basis: { letter: { comparables: comparableUnit ? [{ unitId: comparableUnit }, { address: 'x' }] : [] } } as unknown as RentIncrease['basis'],
  })
  const out = withIncreases(rows, [increase('a', 't1', 'draft', 'u2'), increase('b', 't2', 'agreed', 'u1')])
  assert.equal(out[0]?.status, 'open')
  assert.deepEqual(out[0]?.openIncrease, { status: 'draft', effectiveFrom: '2027-02' })
  assert.equal(out[0]?.comparableIn, 0, 'ein entschiedenes Verlangen zählt nicht')
  assert.equal(out[1]?.status, 'now')
  assert.equal(out[1]?.comparableIn, 1)
})

// Invariante über zufällige Staffeln mit festem Startwert: Jede Zeile gleicht dem Fenster mit ihrem Zugang und Monat.
test('#1067 Invariante: frühester Termin, Kappungsgrenze und Höchstbetrag der Übersicht gleichen dem Plan des Fensters', () => {
  let seed = 1067
  const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const reasons = ['agreement', 'comparison', 'modernization', 'agreement'] as const
  let compared = 0
  for (let i = 0; i < 300; i++) {
    const startYear = 2016 + Math.floor(rnd() * 10)
    const start = `${startYear}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${rnd() < 0.5 ? '01' : '15'}`
    const rents: RentEntry[] = []
    let month = start.slice(0, 7)
    let cents = 30000 + Math.floor(rnd() * 50000)
    for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
      rents.push({ from: month, monthlyCents: cents, reason: k === 0 ? 'agreement' : reasons[Math.floor(rnd() * reasons.length)] ?? 'agreement' })
      const y = Number(month.slice(0, 4)) + 1 + Math.floor(rnd() * 3)
      month = `${y}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}`
      cents += Math.floor(rnd() * 8000)
    }
    const comparison = rnd() < 0.3 ? null : 600 + Math.floor(rnd() * 900)
    const parking = rnd() < 0.2 ? { parking: 'separate' as const, parkingRents: [{ from: start.slice(0, 7), monthlyCents: 3000 }] } : {}
    const t = tenancyOf(`t${i}`, 'u1', { start, baseRents: rents, rentKind: rnd() < 0.15 ? 'staggered' : 'free', costModel: rnd() < 0.1 ? 'inclusive' : 'settlement', ...parking })
    const u = unitOf('u1', { areaM2: 30 + Math.floor(rnd() * 900) / 10 })
    const row = rowsOf([u], [t], comparison).rows[0] ?? assert.fail('keine Zeile')
    const w = windowPlan(t, u, comparison, row.receivedOn, row.effectiveFrom)
    const at = `Startwert ${i}: ${JSON.stringify(t.baseRents)}`
    assert.equal(row.earliestReceivedOn, w.earliestReceivedOn, at)
    assert.equal(row.effectiveFrom, w.effectiveFrom, at)
    assert.equal(row.currentCents, w.currentCents, at)
    if (row.cap !== null) assert.deepEqual(row.cap, w.cap, at)
    if (row.maxCents !== null) assert.equal(row.maxCents, w.maxCents, at)
    if (row.status === 'now' || row.status === 'later') {
      assert.ok(w.state === 'possible' || (comparison === null && w.state === 'incomplete'), `${at}: ${w.state} ${w.reasons.join(' ')}`)
      compared++
    }
    // Ohne Zeit zu warten: Was die Übersicht „jetzt“ nennt, geht heute zu.
    if (row.status === 'now') assert.ok(row.receivedOn <= '2026-11-20', at)
  }
  assert.ok(compared > 50, `genug mögliche Fälle (${compared})`)
})

// ---------- Durchsicht ----------

test('#1067 Durchsicht M1: Eine ausgeschlossene Zeile nennt keinen Betrag, keine Kappungsgrenze', () => {
  for (const over of [{ rentIncreaseExcluded: true }, { end: '2027-01-31' }] as Partial<Tenancy>[]) {
    for (const comparison of [null, 1000]) {
      const row = one(over, comparison)
      assert.equal(row.status, 'excluded', JSON.stringify(over))
      assert.equal(row.increaseCents, null)
      assert.equal(row.cap, null)
      assert.equal(row.maxCents, null)
      assert.equal(row.comparisonLimitCents, null)
    }
  }
})

test('#1067 Durchsicht S2: Auch das Fenster legt „frühestmöglich“ hinter eine eingetragene künftige Modernisierung', () => {
  const rents: RentEntry[] = [
    { from: '2020-01', monthlyCents: 50000, reason: 'agreement' },
    { from: '2027-03', monthlyCents: 55000, reason: 'modernization' },
  ]
  const p = planRentIncrease({ today: TODAY, tenancy: tenancyOf('t1', 'u1', { baseRents: rents }), unit: unitOf('u1'), property, request: overviewRequest('free', 1100) })
  assert.equal(p.state, 'possible', p.reasons.join(' '))
  assert.equal(p.effectiveFrom, '2027-04')
  // Ein gewählter Monat vor der Stufe sperrt weiter
  const chosen = planRentIncrease({ today: TODAY, tenancy: tenancyOf('t1', 'u1', { baseRents: rents }), unit: unitOf('u1'), property, request: { ...overviewRequest('free', 1100), effectiveFrom: '2027-02' } })
  assert.equal(chosen.state, 'blocked')
})

test('#1067 Durchsicht S3: Ohne Angabe zur Kappungsgrenzen-Verordnung sagt die Zeile, dass sicher mit 15 % gerechnet ist', () => {
  const unknown = rentIncreaseOverviewRows({ today: TODAY, property: { ...property, rentCapReduced: null }, units: [unitOf('u1')], tenancies: [tenancyOf('t1', 'u1')], comparisonCentsPerM2: null }).rows[0]
  assert.equal(unknown?.rentCapUnknown, true)
  assert.equal(unknown?.cap?.percent, 15)
  assert.equal(one({}).rentCapUnknown, false)
})

// Integrationsdurchsicht S1: Eine andere Sperre neben dem Höchstbetrag (Ausschluss im Vertrag, Ende vor dem
// Wirksamwerden) bleibt „ausgeschlossen“ mit ihrem Satz, auch wenn die Vergleichsmiete der Übersicht unter der bisherigen
// liegt; nie ein negativer Betrag. Nur der Höchstbetrag allein ist „nicht über der bisherigen Miete“.
test('#1067 Integrationsdurchsicht S1: ausgeschlossen bleibt ausgeschlossen, auch unter der bisherigen Miete; nie ein negativer Betrag', () => {
  const excluded = one({ rentIncreaseExcluded: true }, 500)
  assert.equal(excluded.status, 'excluded')
  assert.match(excluded.reason ?? '', /§ 557 Abs\. 3 BGB/)
  assert.equal(excluded.increaseCents, null)
  const ending = one({ end: '2027-01-31' }, 500)
  assert.equal(ending.status, 'excluded')
  assert.doesNotMatch(ending.reason ?? '', /Höchstbetrag/)
  assert.equal(ending.increaseCents, null)
  const below = one({}, 500)
  assert.equal(below.status, 'notAbove')
  assert.match(below.reason ?? '', /Höchstbetrag/)
  assert.ok(below.increaseCents === null || below.increaseCents >= 0, `Betrag ${below.increaseCents}`)
})

// Integrationsdurchsicht S1, Nebenpunkt: Die Indexmiete legt wie das Cockpit (`monthAfterSteps`) und die Vergleichsmiete
// das Wirksamwerden ohne gewählten Monat hinter eine eingetragene künftige Modernisierung. Danach beruht die Miete auf
// der Modernisierung; wie eine Indexanpassung dann zu rechnen ist, prüft Mietfuchs nicht. Übersicht, Fenster und Cockpit
// sagen dasselbe: ausgeschlossen mit diesem Satz, und das Cockpit nennt keinen frühesten Termin.
test('#1067 Integrationsdurchsicht S1: Indexmiete mit künftiger Modernisierung in Übersicht, Fenster und Cockpit gleich', () => {
  const rents: RentEntry[] = [
    { from: '2024-01', monthlyCents: 50000, reason: 'agreement', index: { month: '2023-10', value: 94.2, base: 2020 } },
    { from: '2027-03', monthlyCents: 55000, reason: 'modernization' },
  ]
  const t = tenancyOf('t1', 'u1', { rentKind: 'index', baseRents: rents })
  const row = one({ rentKind: 'index', baseRents: rents })
  assert.equal(row.status, 'excluded')
  assert.equal(row.effectiveFrom, '2027-04')
  assert.match(row.reason ?? '', /beruht auf einer Erhöhung wegen Modernisierung/)
  const window = planRentIncrease({ today: TODAY, tenancy: t, unit: unitOf('u1'), property, request: overviewRequest('index', null) })
  assert.equal(window.effectiveFrom, '2027-04')
  assert.equal(window.state, 'blocked')
  assert.equal(nextRentEvents({ today: TODAY, tenancy: t, state: 'BY', increases: [] }).earliest, null)
  // Ohne Modernisierung nennt das Cockpit den Termin wie bisher
  assert.notEqual(nextRentEvents({ today: TODAY, tenancy: tenancyOf('t1', 'u1', { rentKind: 'index', baseRents: rents.slice(0, 1) }), state: 'BY', increases: [] }).earliest, null)
})
