// Garage und Stellplatz mit 0 m² und 0 Personen (#135). Das Formular lässt beides jetzt zu; hier
// steht, dass Datenbank und Berechnung damit umgehen: Die Datenbank nimmt die 0 an, und eine
// Verteilbasis, in der alle Einheiten 0 haben, teilt nicht durch null, sondern gibt die Position
// mit einer Meldung an den Vermieter.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { NOTICE_KINDS } from '../src/kernel/notices.ts'
import { INFORMATIONAL } from '../../shared/notices.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity } from '../src/db/repository.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

// Eine Auskunft: Stufe hint und in INFORMATIONAL, damit sie die Ampel nicht färbt.
const INFORMATIONAL_HAS = (code: string): boolean => INFORMATIONAL.has(code) && NOTICE_KINDS[code]?.level === 'hint'

const unit = (id: string, areaM2: number): SnapshotUnit => ({ id, name: id, areaM2, participates: true })
const tenancy = (id: string, unitId: string, persons: number): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: '2020-01-01', persons }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const item = (id: string, key: SnapshotCostItem['key']): SnapshotCostItem => ({ id, period: calendarPeriod(2025), category: 'Grundsteuer', description: id, amountCents: 100000, key })
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))

// Jeder Betrag eine endliche ganze Zahl, und Mieter plus Vermieter ergeben die Kosten.
function assertSound(s: ComputedSettlement): void {
  for (const st of s.statements) {
    for (const r of st.rows) assert.ok(Number.isInteger(r.shareCents), `${st.tenancyId}: ${r.shareCents}`)
    assert.ok(Number.isInteger(st.totalShareCents) && Number.isInteger(st.suggestedMonthlyCents) && Number.isInteger(st.balanceCents))
  }
  const tenants = s.statements.reduce((a, st) => a + st.totalShareCents, 0)
  assert.equal(tenants + s.landlord.totalCents, s.totalCostsCents)
}

test('Garage mit 0 m² neben einer Wohnung: zählt beim Flächenschlüssel nicht mit', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('garage', 0)],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('tg', 'garage', 0)],
    costItems: [item('fläche', 'area'), item('personen', 'persons')],
  })
  assertSound(s)
  const garage = s.statements.find((x) => x.tenancyId === 'tg')
  assert.equal(garage?.totalShareCents, 0)
  const wohnung = s.statements.find((x) => x.tenancyId === 'tw')
  assert.equal(wohnung?.totalShareCents, 200000)
  // Die 0 ist eine Angabe: je ein Hinweis, keine Warnung (Durchsicht zu #135).
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.unit-zero', 'hint'], ['basis.tenancy-zero', 'hint']])
})

test('Vermietete Wohnung mit 2 Personen und 0 m²: die Fläche ist vergessen, das bleibt eine Warnung', () => {
  const s = settle({
    units: [unit('eg', 80), unit('og', 0)],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('t2', 'og', 2)],
    costItems: [item('fläche', 'area')],
  })
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.unit-no-area', 'warning']])
})

test('0 Personen in einer Wohnung mit Fläche: die Personenzahl ist vergessen, das bleibt eine Warnung', () => {
  const s = settle({
    units: [unit('eg', 80), unit('og', 60)],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('t2', 'og', 0)],
    costItems: [item('personen', 'persons')],
  })
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.tenancy-no-persons', 'warning']])
})

test('Gemeinschaftsabrechnung nach Fläche: eine Garage ohne Fläche und Bewohner ist kein Alarm, eine Wohnung mit Bewohnern schon', () => {
  const external = (id: string): SnapshotCostItem => ({ ...item(id, 'external'), externalBasis: { measure: 'area', total: 500, totalCents: 500000 } })
  const garage = settle({
    units: [unit('wohnung', 100), unit('garage', 0)],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('tg', 'garage', 0)],
    costItems: [external('hausgeld')],
  })
  assert.ok(!garage.notices.some((n) => n.code === 'external.value-missing'), garage.warnings.join(' | '))
  const vergessen = settle({
    units: [unit('wohnung', 100), unit('og', 0)],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('to', 'og', 1)],
    costItems: [external('hausgeld')],
  })
  assert.ok(vergessen.notices.some((n) => n.code === 'external.value-missing' && n.level === 'warning'), vergessen.warnings.join(' | '))
})

test('Alle Einheiten mit 0 m² und 0 Personen: keine Division durch null, die Kosten trägt der Vermieter', () => {
  const s = settle({
    units: [unit('g1', 0), unit('g2', 0)],
    tenancies: [tenancy('t1', 'g1', 0), tenancy('t2', 'g2', 0)],
    costItems: [item('fläche', 'area'), item('personen', 'persons')],
  })
  assertSound(s)
  assert.equal(s.landlord.totalCents, 200000)
  for (const st of s.statements) assert.equal(st.totalShareCents, 0)
  assert.ok(s.notices.some((n) => n.code === 'item.no-basis'), s.notices.map((n) => n.code).join(', '))
})

test('Datenbank: 0 m² und 0 Personen werden angenommen', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-garage-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    const u = await opened.write((db) => createEntity(db, 'units', 'g', { propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true }))
    assert.equal(Reflect.get(u, 'areaM2'), 0)
    const t = await opened.write((db) => createEntity(db, 'tenancies', 't', {
      unitId: 'g', tenantName: 'Mieter', persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }], start: '2025-01-01', end: null,
      prepayments: [], prepaymentOverrides: {}, baseRents: [],
    }))
    assert.equal(Reflect.get(t, 'persons'), 0)
    assert.deepEqual(Reflect.get(t, 'personHistory'), [{ from: '2025-01-01', persons: 0 }])
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Einstufung Garage-artig: auch mit Inklusivmiete, ohne Flächenposition; nicht bei Leerstand oder Bewohnern', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('garage', 0), unit('leer', 0), unit('og', 0)],
    tenancies: [tenancy('tw', 'wohnung', 2), { ...tenancy('tg', 'garage', 0), costModel: 'inclusive', heatingModel: 'inclusive' }, tenancy('to', 'og', 1)],
    costItems: [item('personen', 'persons')],
  })
  assert.deepEqual(s.garageLikeUnitIds, ['garage'])
})

// #880: Bei einer Einheit ohne Wohnzweck ist die Personenzahl keine Pflicht (leer = 0). Hat sie Fläche, ist die 0 eine
// Angabe und keine vergessene Personenzahl: eine Auskunft statt der Warnung. Maßgeblich ist die Art am letzten Tag des
// Mietverhältnisses im Zeitraum (wie `Statement.unitKind`); Wohnung und nicht gewählte Art warnen wie bisher.
test('#880 Büro mit Fläche und 0 Personen bei einer Position nach Personen: Auskunft statt Warnung', () => {
  const s = settle({
    units: [unit('eg', 80), { ...unit('büro', 60), kind: 'gewerbe' }],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('Kanzlei', 'büro', 0)],
    costItems: [item('personen', 'persons')],
  })
  assertSound(s)
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.tenancy-nonresidential-no-persons', 'hint']])
  const text = s.notices[0]?.text ?? assert.fail('kein Hinweis')
  assert.match(text, /^Für Kanzlei \(büro\) sind keine Personen eingetragen; bei „personen“ trägt die Einheit nichts, ihr Anteil verteilt sich auf die übrigen\./)
  assert.match(text, /nach Fläche/)
  assert.ok(!INFORMATIONAL_HAS('basis.tenancy-no-persons'))
  assert.ok(INFORMATIONAL_HAS('basis.tenancy-nonresidential-no-persons'), 'die Auskunft färbt die Ampel nicht')
})

test('#880 Art am letzten Tag zählt: Büro, das im Jahr zur Wohnung wird, warnt; Wohnung, die zum Büro wird, nicht', () => {
  const toFlat = settle({
    units: [unit('eg', 80), { ...unit('og', 60), kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] }],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('t2', 'og', 0)],
    costItems: [item('personen', 'persons')],
  })
  assert.deepEqual(toFlat.notices.filter((n) => n.code.startsWith('basis.')).map((n) => [n.code, n.level]), [['basis.tenancy-no-persons', 'warning']])
  const toOffice = settle({
    units: [unit('eg', 80), { ...unit('og', 60), kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('t2', 'og', 0)],
    costItems: [item('personen', 'persons')],
  })
  assert.deepEqual(toOffice.notices.filter((n) => n.code.startsWith('basis.')).map((n) => [n.code, n.level]), [['basis.tenancy-nonresidential-no-persons', 'hint']])
})

test('#880 ausdrücklich Wohnung mit Fläche und 0 Personen: bleibt eine Warnung', () => {
  const s = settle({
    units: [unit('eg', 80), { ...unit('og', 60), kind: 'wohnung' }],
    tenancies: [tenancy('t1', 'eg', 2), tenancy('t2', 'og', 0)],
    costItems: [item('personen', 'persons')],
  })
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.tenancy-no-persons', 'warning']])
})
