// Der angelegte Stellplatz am Mietverhältnis (#1313): seine Zeit, Belegung und Leerstand, und dass kein Betrag davon abhängt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parkingSpans, spansOverlap, withParkingUse } from '../../shared/parking.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { CostKey, Tenancy, Unit } from '../../shared/types.ts'
import { computeSettlement, rentLedger, taxReport } from '../src/calc.ts'
import { snapshotOf, type SnapshotSource } from '../src/snapshot.ts'
import { vacancyReport } from '../src/vacancy.ts'
import { makeRng } from '../../shared/testing/random.ts'

const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true, ...extra })
const garage = (id: string, extra: Partial<Unit> = {}): Unit => unit(id, { kind: 'stellplatz', areaM2: 0, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 60000 }], ...extra,
})
const separate = (...steps: [string, number][]): Partial<Tenancy> => ({ parking: 'separate', parkingRents: steps.map(([from, monthlyCents]) => ({ from, monthlyCents })) })

test('#1313: Die Zeit des Stellplatzes: ab Einzug oder erster Stufe, bis Auszug oder vor den Monat mit 0 €', () => {
  const spans = (start: string, end: string | null, extra: Partial<Tenancy>) => parkingSpans(tenancy('t', 'A', start, end, extra))
  // Genau ein Abschnitt
  const span = (...args: Parameters<typeof spans>) => { const all = spans(...args); assert.equal(all.length, 1); return all[0] }
  assert.deepEqual(spans('2024-01-01', null, {}), [])
  assert.deepEqual(span('2024-01-15', null, { parking: 'included' }), { start: '2024-01-15', end: null })
  assert.deepEqual(span('2024-01-01', '2025-06-30', separate(['2024-05', 5000])), { start: '2024-05-01', end: '2025-06-30' })
  assert.deepEqual(span('2024-01-01', null, separate(['2024-01', 5000], ['2025-01', 0])), { start: '2024-01-01', end: '2024-12-31' })
  // Danach wieder gemietet: dazwischen gehört er nicht zum Mietverhältnis
  assert.deepEqual(spans('2024-01-01', null, separate(['2024-01', 5000], ['2025-01', 0], ['2025-06', 6000], ['2025-09', 7000])), [{ start: '2024-01-01', end: '2024-12-31' }, { start: '2025-06-01', end: null }])
  assert.deepEqual(spans('2024-01-01', '2025-03-31', separate(['2024-01', 5000], ['2025-01', 0], ['2025-06', 6000])), [{ start: '2024-01-01', end: '2024-12-31' }])
  // Zuerst mit 0 € eingetragen, erst später gemietet; auch bei Einzug mitten im Monat
  assert.deepEqual(spans('2024-01-01', null, separate(['2024-01', 0], ['2024-04', 5000])), [{ start: '2024-04-01', end: null }])
  assert.deepEqual(spans('2024-01-15', null, separate(['2024-01', 0], ['2024-02', 5000])), [{ start: '2024-02-01', end: null }])
  assert.deepEqual(spans('2024-01-15', null, separate(['2024-02', 5000])), [{ start: '2024-01-15', end: null }])
  // Stufen vor dem Einzug zählen nur, soweit sie ihn erreichen
  assert.deepEqual(spans('2024-05-10', null, separate(['2024-01', 5000], ['2024-03', 0], ['2024-07', 6000])), [{ start: '2024-07-01', end: null }])
  // 0 € heißt immer „nicht gemietet“, ohne Ausnahme; eine nachgetragene Miete ändert an der Zeit davor nichts
  assert.deepEqual(spans('2023-01-01', null, separate(['2023-01', 0])), [])
  assert.deepEqual(spans('2023-01-01', null, separate(['2023-01', 0], ['2025-01', 5000])), [{ start: '2025-01-01', end: null }])
  assert.deepEqual(spans('2024-01-01', '2024-03-31', separate(['2024-05', 5000])), [])
  assert.equal(spansOverlap({ start: '2024-01-01', end: '2024-06-30' }, { start: '2024-06-30', end: null }), true)
  assert.equal(spansOverlap({ start: '2024-01-01', end: '2024-06-30' }, { start: '2024-07-01', end: null }), false)
})

test('#1313: Ohne Zuordnung bleiben die Mietverhältnisse, wie sie sind', () => {
  const list = [tenancy('t', 'A', '2024-01-01', null, separate(['2024-01', 5000]))]
  assert.deepEqual(withParkingUse(list), list)
})

test('#1313: Leerstand: zugeordnet vermietet, danach zur Stellplatzmiete geschätzt; in der Miete enthalten ohne Schätzung', () => {
  const report = (extra: Partial<Tenancy>) => vacancyReport({
    property: { id: 'p', name: 'Haus' } as Parameters<typeof vacancyReport>[0]['property'], units: [unit('A'), garage('G')],
    tenancies: [tenancy('t', 'A', '2024-01-01', '2025-06-30', extra)], year: 2025, today: '2026-02-01', ledger: { error: '' },
  }).units.map((u) => [u.unitId, u.rentedDays, u.vacantDays, u.lostRentCents, u.withoutBasisDays])
  assert.deepEqual(report({ ...separate(['2024-01', 5000]), parkingUnitId: 'G' }), [['A', 181, 184, 360000, 0], ['G', 181, 184, 30000, 0]])
  assert.deepEqual(report({ parking: 'included', parkingUnitId: 'G' }), [['A', 181, 184, 360000, 0], ['G', 181, 184, 0, 184]])
  assert.deepEqual(report(separate(['2024-01', 5000]))[1], ['G', 0, 365, 0, 365])
})

test('#1313: Leerstand: zurückgegeben und wieder gemietet ist er dazwischen leer; erst mit 0 €, dann gemietet davor ebenso', () => {
  const report = (year: number, extra: Partial<Tenancy>, more: Tenancy[] = [], end: string | null = null) => vacancyReport({
    property: { id: 'p', name: 'Haus' } as Parameters<typeof vacancyReport>[0]['property'], units: [unit('A'), garage('G')],
    tenancies: [tenancy('t', 'A', '2024-01-01', end, { ...extra, parkingUnitId: 'G' }), ...more], year, today: '2027-02-01', ledger: { error: '' },
  }).units.filter((u) => u.unitId === 'G').map((u) => [u.rentedDays, u.vacantDays, u.lostRentCents, u.withoutBasisDays, u.spans, u.bases.map((b) => [b.tenantName, b.cents])])[0]
  const again = separate(['2025-01', 5000], ['2025-07', 0], ['2026-01', 6000])
  // Januar bis Juni 181 Tage; Juli bis Dezember 6 * 50 €
  assert.deepEqual(report(2025, again), [181, 184, 30000, 0, [{ from: '2025-07-01', to: '2025-12-31' }], [['Mieter t', 5000]]])
  assert.deepEqual(report(2026, again), [365, 0, 0, 0, [], []])
  // Januar bis März 90 Tage, davor gab es keine Miete
  assert.deepEqual(report(2025, separate(['2025-01', 0], ['2025-04', 5000])), [275, 90, 0, 90, [{ from: '2025-01-01', to: '2025-03-31' }], []])
  // In der Lücke an jemand anderen vermietet: Juli bis September 92 Tage; danach dessen Miete, 3 * 70 €
  const between = tenancy('z', 'G', '2025-07-01', '2025-09-30', { baseRents: [{ from: '2025-07', monthlyCents: 7000 }] })
  assert.deepEqual(report(2025, again, [between]), [273, 92, 21000, 0, [{ from: '2025-10-01', to: '2025-12-31' }], [['Mieter z', 7000]]])
  // In der Kaltmiete enthalten hat er keine eigene; zuletzt vereinbart ist die des eigenen Mietverhältnisses davor, 6 * 80 €
  const before = tenancy('w', 'G', '2023-01-01', '2023-12-31', { baseRents: [{ from: '2023-01', monthlyCents: 8000 }] })
  assert.deepEqual(report(2025, { parking: 'included' }, [before], '2025-06-30'), [181, 184, 48000, 0, [{ from: '2025-07-01', to: '2025-12-31' }], [['Mieter w', 8000]]])
})

test('#1313 Invariante: Mit und ohne Zuordnung sind Abrechnung, Mietkonto und Steuer gleich', () => {
  const rnd = makeRng(1313)
  const int = (a: number, b: number): number => a + Math.floor(rnd() * (b - a + 1))
  const KEYS: CostKey[] = ['area', 'units', 'persons']
  let landlord = 0
  for (let n = 0; n < 200; n++) {
    const flats = Array.from({ length: int(1, 4) }, (_, i) => unit(`W${i}`, { areaM2: int(20, 120) }))
    const places = flats.map((_, i) => garage(`G${i}`, { participates: rnd() < 0.7, areaM2: rnd() < 0.3 ? int(8, 20) : 0 }))
    const plain = flats.map((u, i) => {
      const start = `${int(2023, 2025)}-${String(int(1, 12)).padStart(2, '0')}-${rnd() < 0.5 ? '01' : '15'}`
      return tenancy(`t${i}`, u.id, start, rnd() < 0.4 ? '2025-10-31' : null, {
        persons: int(1, 4), prepayments: [{ from: start.slice(0, 7), monthlyCents: int(5000, 30000) }],
        ...(rnd() < 0.5 ? { parking: 'included' as const } : separate([start.slice(0, 7), int(1000, 9000)], ['2025-08', rnd() < 0.5 ? 0 : int(1000, 9000)])),
      })
    }).filter((t) => t.end === null || t.start <= t.end)
    const linked = plain.map((t) => ({ ...t, parkingUnitId: t.unitId.replace('W', 'G') }))
    const source = (tenancies: Tenancy[]): SnapshotSource => ({
      units: [...flats, ...places], tenancies, meters: [], readings: [], closedSettlements: [],
      costItems: KEYS.map((key, i) => ({ id: `k${i}`, period: calendarPeriod(2025), category: 'Grundsteuer', description: key, amountCents: int(1000, 300000) + n, key })),
      payments: plain.map((t, i) => ({ id: `p${i}`, tenancyId: t.id, date: '2025-09-03', amountCents: 50000, kind: 'rent' as const })),
    })
    const seedless = source(plain)
    const [a, b] = [snapshotOf(seedless, 2025), snapshotOf({ ...seedless, tenancies: linked }, 2025)]
    const settled = computeSettlement(a)
    assert.deepEqual(computeSettlement(b), settled, `Lauf ${n}: Abrechnung`)
    assert.deepEqual(rentLedger(b, { asOf: '2026-02-01' }), rentLedger(a, { asOf: '2026-02-01' }), `Lauf ${n}: Mietkonto`)
    assert.deepEqual(taxReport(b), taxReport(a), `Lauf ${n}: Steuer`)
    if (places.some((g) => g.participates) && settled.landlord.totalCents > 0) landlord++
  }
  assert.ok(landlord > 50, 'der Anteil beteiligter Stellplätze kommt vor')
})

test('#1313: Den Anteil eines zugeordneten Stellplatzes trägt der Vermieter', () => {
  const s = computeSettlement(snapshotOf({
    units: [unit('A'), garage('G')], tenancies: [tenancy('t', 'A', '2025-01-01', null, { parking: 'included', parkingUnitId: 'G' })], meters: [], readings: [], payments: [], closedSettlements: [],
    costItems: [{ id: 'k', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'units' }],
  }, 2025))
  assert.equal(s.statements[0]?.totalShareCents, 5000)
  assert.equal(s.landlord.totalCents, 5000)
})
