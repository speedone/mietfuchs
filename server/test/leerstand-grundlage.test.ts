// Bericht „Leerstand und Mietausfall“ (#1108, server/src/vacancy.ts): womit die entgangene Miete geschätzt wird. Je ein
// gebauter Fall zu einer Stelle in `basisOn`, an der ein kleiner Fehler von keinem Test bemerkt wurde (#1340). Die Tage
// selbst prüft vacancy.test.ts. Jeder Sollwert ist von Hand hergeleitet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vacancyOfUnits } from '../src/vacancy.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import type { VacancyUnit } from '../../shared/vacancy.ts'

const unit = (extra: Partial<Unit> = {}): Unit => ({ id: 'A', propertyId: 'p', name: 'A', areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, start: string, end: string | null, rents: { from: string; monthlyCents: number }[]): Tenancy => ({
  id, unitId: 'A', tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: rents,
})
const YEAR = { from: '2025-01-01', to: '2025-12-31' }
const row = (u: Unit, tenancies: Tenancy[]): VacancyUnit => vacancyOfUnits([u], tenancies, YEAR, 365)[0] ?? assert.fail('Einheit fehlt')

test('Eigene Angabe zur Miete im Leerstand: Es gilt die jüngste Stufe, die im Monat schon gilt', () => {
  // Das ganze Jahr leer. Eingetragen: 500 € ab Juni 2024, 700 € ab März 2025, in verkehrter Reihenfolge.
  // Januar und Februar je 500 €, März bis Dezember je 700 €: 1.000 € + 7.000 € = 8.000 €.
  const a = row(unit({ vacancyRents: [{ from: '2025-03', monthlyCents: 70000 }, { from: '2024-06', monthlyCents: 50000 }] }), [])
  assert.equal(a.vacantDays, 365)
  assert.equal(a.lostRentCents, 800000)
  assert.deepEqual(a.bases, [{ cents: 50000, tenantName: '', inclusive: false, ownFrom: '2024-06' }, { cents: 70000, tenantName: '', inclusive: false, ownFrom: '2025-03' }])
  // Eine Stufe erst ab Juli: Januar bis Juni ohne Grundlage (181 Tage), danach 6 × 700 €.
  const later = row(unit({ vacancyRents: [{ from: '2025-07', monthlyCents: 70000 }] }), [])
  assert.equal(later.withoutBasisDays, 181)
  assert.equal(later.lostRentCents, 420000)
})

test('Zuletzt vereinbarte Miete: das Mietverhältnis mit dem spätesten Beginn, bei gleichem Beginn das mit dem späteren Ende', () => {
  // Leer von April bis Dezember 2025 (275 Tage, neun Monate). Vorher zwei Mietverhältnisse nacheinander.
  const first = tenancy('t1', '2023-01-01', '2024-06-30', [{ from: '2023-01', monthlyCents: 40000 }])
  const second = tenancy('t2', '2024-07-01', '2025-03-31', [{ from: '2024-07', monthlyCents: 60000 }])
  for (const list of [[first, second], [second, first]]) {
    const a = row(unit(), list)
    assert.equal(a.vacantDays, 275)
    assert.equal(a.lostRentCents, 9 * 60000)
    assert.deepEqual(a.bases, [{ cents: 60000, tenantName: 'Mieter t2', inclusive: false, tenancyId: 't2' }])
  }
  // Zwei mit demselben Beginn (doppelt erfasst), das eine endete früher: Es gilt das, das zuletzt lief.
  const short = tenancy('t1', '2024-01-01', '2024-06-30', [{ from: '2024-01', monthlyCents: 40000 }])
  const long = tenancy('t2', '2024-01-01', '2025-03-31', [{ from: '2024-01', monthlyCents: 60000 }])
  for (const list of [[short, long], [long, short]]) assert.deepEqual(row(unit(), list).bases.map((b) => b.tenancyId), ['t2'])
})

test('Zuletzt vereinbarte Miete: Ein Mietverhältnis mit Ende vor Beginn ist keine Grundlage, eines von einem einzigen Tag schon', () => {
  // Falsch erfasst: Beginn 01.03.2024, Ende 01.02.2024. Es lief nie; das Jahr ist leer und ohne Grundlage.
  const wrong = row(unit(), [tenancy('t1', '2024-03-01', '2024-02-01', [{ from: '2024-01', monthlyCents: 50000 }])])
  assert.deepEqual([wrong.vacantDays, wrong.withoutBasisDays, wrong.lostRentCents], [365, 365, 0])
  // Ein Tag, der 10.01.2025, zu 300 €: belegt ist dieser Tag, leer sind 364. Januar 21 von 31 Tagen zu 300 € (203,23 €), dazu elf
  // Monate zu 300 €; die neun Tage davor haben keine Grundlage.
  const day = row(unit(), [tenancy('t1', '2025-01-10', '2025-01-10', [{ from: '2025-01', monthlyCents: 30000 }])])
  assert.deepEqual([day.rentedDays, day.vacantDays, day.withoutBasisDays], [1, 364, 9])
  assert.equal(day.lostRentCents, Math.round(30000 * 21 / 31) + 11 * 30000)
})

test('Zuletzt vereinbarte Miete: Beginnt die erste Stufe im Monat nach dem Einzug, gilt sie; liegt sie später, ist nichts erfasst', () => {
  // Einzug am 15.01.2025, Auszug am 31.01., erste Stufe ab Februar (500 €): Sie gilt schon für den Januar. Leer ab 01.02.
  // (334 Tage, elf Monate), dazu die 14 Tage vor dem Einzug ohne Grundlage.
  const next = row(unit(), [tenancy('t1', '2025-01-15', '2025-01-31', [{ from: '2025-02', monthlyCents: 50000 }])])
  assert.equal(next.lostRentCents, 11 * 50000)
  assert.equal(next.withoutBasisDays, 14)
  // Einzug am 15.01., Auszug am 31.03., erste Stufe erst ab April: Für die Zeit des Mietverhältnisses ist keine Miete
  // erfasst, der Leerstand ab April hat keine Grundlage.
  const none = row(unit(), [tenancy('t1', '2025-01-15', '2025-03-31', [{ from: '2025-04', monthlyCents: 50000 }])])
  assert.equal(none.lostRentCents, 0)
  assert.equal(none.withoutBasisDays, 14 + 275)
})

test('Zuletzt vereinbarte Miete: 0 € ist keine Grundlage, 1 Cent schon', () => {
  const zero = row(unit(), [tenancy('t1', '2024-01-01', '2025-03-31', [{ from: '2024-01', monthlyCents: 0 }])])
  assert.deepEqual([zero.vacantDays, zero.withoutBasisDays, zero.lostRentCents], [275, 275, 0])
  const cent = row(unit(), [tenancy('t1', '2024-01-01', '2025-03-31', [{ from: '2024-01', monthlyCents: 1 }])])
  assert.deepEqual([cent.withoutBasisDays, cent.lostRentCents], [0, 9])
})
