// Nachberechnung (#1021) nach der Frist bei Heizkosten: Der CO₂-Abzug, der Teil einer Rechnung für eine andere Heizperiode
// und der Endbestand im Vorrat sind Abzüge von einer Kostenposition und stehen nur als eigene Zeile da. Gemessen wird mit
// dieser Position; sonst ergäbe eine teurere Gasrechnung mit höherem Abzug ein Guthaben. Gerechnet mit echten Anlagen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotFor, snapshotOf, type Snapshot, type SnapshotCostItem } from '../src/snapshot.ts'
import { supplementOf, withHeatingPlants } from '../src/supplement.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { lettersOf } from '../../shared/letter.ts'
import { calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'

type Stock = Parameters<typeof snapshotFor>[0]
type Item = SnapshotCostItem & { propertyId: string }
type Settled = ReturnType<typeof computeSettlement>

const MAY = { startMonth: 5, changes: [] }
const period = periodOfKey(MAY, periodKey('2025-05')) ?? assert.fail()
const tenancy = (id: string, unitId: string) => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
const plant = { id: 'hp', name: 'Gas', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, propertyId: 'h' }
const item = (over: Partial<Item> & { id: string }): Item => ({ propertyId: 'h', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: over.id, amountCents: 0, key: 'area', heatingPlantId: 'hp', ...over })
const delivery = (over: object) => ({
  id: 'd', plantId: 'hp', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-05-01', invoiceTo: '2026-04-30', unitId: null, amountCents: null, quantity: null, quantityUnit: null, energyKwh: null,
  gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: null, co2CostCents: null, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false,
  usedByService: true, parts: [], creditNoteKind: null, ...over,
})
// 600 m² (50, 30, 20 %), Gas ganz in der Heizperiode, 24.105,6 kg CO₂: 40,2 kg/m², der Vermieter trägt 60 % der CO₂-Kosten.
const house = (gasCents: number, co2Cents: number, over: { meteringCents?: number; items?: Item[]; delivery?: object } = {}): Stock => ({
  properties: [{ id: 'h', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: MAY }],
  units: ([['a', 300], ['b', 180], ['c', 120]] as const).map(([id, areaM2]) => ({ id, name: id, areaM2, participates: true, propertyId: 'h' })),
  tenancies: ['a', 'b', 'c'].map((u) => tenancy(`t${u}`, u)),
  costItems: over.items ?? [item({ id: 'gas', amountCents: gasCents, fuelDeliveryId: 'd' }), item({ id: 'metering', amountCents: over.meteringCents ?? 90000, key: 'units' })],
  meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [plant], fuelDeliveries: [delivery({ emissionsKg: 24105.6, co2CostCents: co2Cents, ...over.delivery })],
} as unknown as Stock)
const settled = (s: Stock): Settled => computeSettlement(snapshotFor(s, 'h', period))

function late(before: Settled, now: Settled, heatingItems: readonly Pick<SnapshotCostItem, 'id' | 'heatingPlantId' | 'heatingPart' | 'fuelDeliveryId'>[], replaces: Record<string, string> = {}) {
  const letters = lettersOf(now, { settings: { landlordName: 'V', iban: '', paymentDeadlineDays: 30 }, property: null, tenancies: [], installation: {}, propertyTexts: {}, own: {}, asOf: '2030-01-01' })
  const r = supplementOf({
    frozen: { ...before, reservations: [HEATING_CATEGORY] }, earlier: [], current: now, letters, categories: [HEATING_CATEGORY], title: 'T', period: 'P', deadline: '2029-12-31', today: '2030-01-01',
    receivedOn: null, claimLate: false, sentAtOf: () => null, heatingItems, replaces,
  })
  return typeof r === 'string' ? assert.fail(r) : { ...r, of: r.stand.statements.map((s) => [s.balanceCents, s.withheld?.cents ?? 0]) }
}
const lateHouse = (before: Stock, now: Stock, replaces?: Record<string, string>) => late(settled(before), settled(now), now.costItems, replaces)
const reliefOf = (s: Settled) => s.statements.map((st) => st.rows.find((r) => r.kind === 'co2Relief')?.shareCents)

test('Gas und CO₂-Abzug steigen: kein Guthaben, zurück bleibt der Unterschied beider zusammen', () => {
  const before = house(900000, 77379)
  const now = house(960000, 84000)
  // Abzug: 60 % von 773,79 € = 464,27 €, dann 60 % von 840 € = 504 €, je nach Fläche
  assert.deepEqual([reliefOf(settled(before)), reliefOf(settled(now))], [[-23214, -13928, -9285], [-25200, -15120, -10080]])
  // Gas +300, +180, +120 €; Abzug −19,86, −11,92, −7,95 €
  const r = lateHouse(before, now)
  assert.deepEqual(r.of, [[0, 28014], [0, 16808], [0, 11205]])
  assert.equal(r.lateCents, 56027)
})

test('Gas und Abzug sinken: Guthaben ist der Unterschied beider; der Abzug allein gestiegen ist eines', () => {
  // Gas −500, −300, −200 €; Abzug 60 % von 600 € = 360 €: +52,14, +31,28, +20,85 €
  assert.deepEqual(lateHouse(house(900000, 77379), house(800000, 60000)).of, [[44786, 0], [26872, 0], [17915, 0]])
  // Gas +5, +3, +2 €, der Abzug steigt stärker (19,86, 11,92, 7,95 €)
  assert.deepEqual(lateHouse(house(900000, 77379), house(901000, 84000)).of, [[1486, 0], [892, 0], [595, 0]])
})

test('Andere Kosten der Anlage zählen für sich: gesunkene Messkosten bleiben Guthaben, gestiegene mindern den Abzug nicht', () => {
  assert.deepEqual(lateHouse(house(900000, 77379), house(960000, 84000, { meteringCents: 60000 })).of, [[10000, 28014], [10000, 16808], [10000, 11205]])
  assert.deepEqual(lateHouse(house(900000, 77379), house(900000, 84000, { meteringCents: 120000 })).of, [[1986, 10000], [1192, 10000], [795, 10000]])
})

test('Die Schätzung ist durch die Gasrechnung ersetzt: Der Abzug zählt mit der zugeordneten Position', () => {
  const now = house(0, 84000, { items: [item({ id: 'bill', amountCents: 960000, fuelDeliveryId: 'd' }), item({ id: 'metering', amountCents: 90000, key: 'units' })] })
  assert.deepEqual(lateHouse(house(900000, 77379), now, { bill: 'gas' }).of, [[0, 28014], [0, 16808], [0, 11205]])
  // Ohne Zuordnung ist die neue Rechnung nicht zu fordern (4.800 € − 252 € bei A). Zurück gibt es, was der Mieter für die
  // Schätzung gezahlt hat: 4.500 € − 232,14 €, nicht 4.500 €
  const r = lateHouse(house(900000, 77379), now)
  assert.deepEqual(r.of, [[426786, 454800], [256072, 272880], [170715, 181920]])
  assert.deepEqual(r.stand.statements[0]?.rows.filter((x) => x.differenceCents !== 0).map((x) => [x.costItemId, x.beforeCents, x.nowCents, x.totalCents]), [['co2:hp:2025-05', -23214, 0, 0], ['gas', 450000, 0, 0]])
  assert.deepEqual(r.replacements?.map((x) => [x.costItemId, x.options.map((o) => o.costItemId)]), [['bill', ['gas']]], 'ein Abzug ist nichts, was sich zuordnen lässt')
})

test('Rechnung über zwei Heizperioden: Der Anteil für die andere steigt mit und ergibt kein Guthaben', () => {
  const spanning = { delivery: { invoiceFrom: '2025-03-15', invoiceTo: '2026-03-14', emissionsKg: null, co2CostCents: null } }
  const [before, now] = [settled(house(650000, 0, spanning)), settled(house(700000, 0, spanning))]
  const carry = (s: Settled) => s.statements.map((st) => st.rows.filter((r) => r.costItemId.startsWith('fuel:')).reduce((a, r) => a + r.shareCents, 0))
  assert.ok(carry(before).every((c, k) => c < 0 && (carry(now)[k] ?? 0) < c), 'der Abzug für die andere Heizperiode steigt')
  const difference = now.statements.map((st, k) => st.totalShareCents - (before.statements[k]?.totalShareCents ?? 0))
  assert.deepEqual(late(before, now, house(700000, 0, spanning).costItems).of, difference.map((d) => [0, d]))
})

test('Heizöl: Der Endbestand ist mit dem höheren Preis mehr wert und ergibt kein Guthaben', () => {
  const p = calendarYearPeriod(2025)
  const oil = (secondCents: number): Snapshot => {
    const load = (id: string, date: string, quantity: number, costCents: number) => ({ id, label: id, date, invoiceDate: date, quantity, quantityUnit: 'l', costCents, emissionsKg: 0, co2Cents: 0 })
    const units = ['a', 'b', 'c'].map((id) => ({ id, name: id, areaM2: 100, participates: true }))
    const costItems = [['d1', 315000], ['d2', secondCents]].map(([id, amountCents]) => ({ id, period: p.key, category: HEATING_CATEGORY, description: id, amountCents, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: id }))
    const chain = [{
      key: p.key, label: '2025', from: p.from, to: p.to, unit: 'l', ownOpening: { quantity: 2000, costCents: 190000, emissionsKg: 5352.6, co2Cents: 0, invoicedBefore2023: true }, closingQuantity: 1800, closingMeasuredOn: '2025-12-31',
      deliveries: [load('d1', '2025-03-15', 3000, 315000), load('d2', '2025-10-10', 2500, secondCents)], laterDeliveries: [], frozenClosing: null,
    }]
    const base = snapshotOf({ units, tenancies: ['a', 'b', 'c'].map((u) => tenancy(`t${u}`, u)), costItems, meters: [], readings: [], payments: [], closedSettlements: [] } as unknown as Parameters<typeof snapshotOf>[0], 2025)
    return { ...base, heatingPlants: [{ ...plant, energy: 'oil' }], co2Statements: [], stockChains: [{ plantId: 'hp', period: p.key, chain }] } as unknown as Snapshot
  }
  const [cheap, dear] = [oil(250000), oil(300000)]
  const [before, now] = [computeSettlement(cheap), computeSettlement(dear)]
  // 1.800 l zu 1,00 €, dann zu 1,20 €: im Vorrat 1.800 €, dann 2.160 €
  const left = (s: Settled) => s.statements.reduce((a, st) => a + (st.rows.find((r) => r.costItemId === `stock:hp:${p.key}:out`)?.shareCents ?? 0), 0)
  assert.deepEqual([left(before), left(now)], [-180000, -216000])
  const r = late(before, now, dear.costItems)
  assert.deepEqual(r.of.map(([b]) => b), [0, 0, 0])
  assert.equal(r.lateCents, 14000, '500 € mehr für die Rechnung, 360 € mehr im Vorrat')
})

// Zwei Häuser unter einem Objekt: Anlage „hp“ für a, b und c, Anlage „hp2“ für d und e, beide mit CO₂-Aufteilung
const twoPlants = (gas: Item[]): Stock => {
  const s = house(0, 77379, { items: [] })
  const supplied = { hp: ['a', 'b', 'c'], hp2: ['d', 'e'] }
  return {
    ...s,
    units: [...s.units, ...['d', 'e'].map((id) => ({ id, name: id, areaM2: 100, participates: true, propertyId: 'h' }))],
    tenancies: [...s.tenancies, tenancy('td', 'd'), tenancy('te', 'e')],
    costItems: gas.map((c) => ({ ...c, participantUnitIds: supplied[c.heatingPlantId === 'hp2' ? 'hp2' : 'hp'] })),
    heatingPlants: [{ ...plant, units: supplied.hp.map((unitId) => ({ unitId, heatedAreaM2: null })) }, { ...plant, id: 'hp2', name: 'Gas 2', units: supplied.hp2.map((unitId) => ({ unitId, heatedAreaM2: null })) }],
    fuelDeliveries: [...(s.fuelDeliveries ?? []), delivery({ id: 'd2', plantId: 'hp2', emissionsKg: 8035.2, co2CostCents: 26000 })],
  } as unknown as Stock
}

test('Zwei Anlagen, eine Gasposition gelöscht: Zurück gibt es den gezahlten Betrag nach ihrem CO₂-Abzug', () => {
  const [gas, gas2] = [item({ id: 'gas', amountCents: 900000, fuelDeliveryId: 'd' }), item({ id: 'gas2', amountCents: 300000, heatingPlantId: 'hp2', fuelDeliveryId: 'd2' })]
  const before = settled(twoPlants([gas, gas2]))
  assert.deepEqual(before.statements.map((s) => s.rows.filter((r) => r.kind === 'co2Relief').map((r) => [r.costItemId, r.shareCents])), [
    [['co2:hp:2025-05', -23214]], [['co2:hp:2025-05', -13928]], [['co2:hp:2025-05', -9285]], [['co2:hp2:2025-05', -7800]], [['co2:hp2:2025-05', -7800]],
  ])
  const now = settled(twoPlants([gas2]))
  // 4.500 € − 232,14 €, 2.700 € − 139,28 €, 1.800 € − 92,85 €; an der zweiten Anlage ändert sich nichts
  const kept = late({ ...before, statements: withHeatingPlants(before.statements, [gas, gas2]) }, now, [gas2])
  assert.deepEqual(kept.of, [[426786, 0], [256072, 0], [170715, 0], [0, 0], [0, 0]])
  assert.deepEqual([kept.lateCents, kept.notes.filter((n) => n.includes('Heizanlage'))], [0, []])
  // Hält der Abschluss die Anlage nicht fest, wird nichts still erstattet: Hinweis mit Betrag
  const old = late(before, now, [gas2])
  assert.deepEqual(old.of, [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]])
  assert.equal(old.lateCents, 0)
  assert.match(old.notes.join(' '), /„gas“.*welcher Heizanlage.*9\.000,00/)
  // #1525: Auch als Feld, und daneben behauptet kein Hinweis, es habe sich nichts geändert
  assert.deepEqual([old.separate, kept.separate], [{ categories: [HEATING_CATEGORY], cents: 900000 }, undefined])
  assert.doesNotMatch(old.notes.join(' '), /nichts geändert/)
})

test('Die Gasposition ist seit dem Abschluss einer anderen Heizanlage zugeordnet: Der Abzug wandert mit und ist kein neues Guthaben', () => {
  const before = house(900000, 77379)
  const moved = { ...house(0, 77379, { items: before.costItems.map((c) => ({ ...c, heatingPlantId: 'neu' })) as Item[], delivery: { plantId: 'neu' } }), heatingPlants: [{ ...plant, id: 'neu' }] } as unknown as Stock
  const old = settled(before)
  const r = late({ ...old, statements: withHeatingPlants(old.statements, before.costItems) }, settled(moved), moved.costItems)
  assert.deepEqual([r.of, r.lateCents], [[[0, 0], [0, 0], [0, 0]], 0])
})

test('Eine von zwei Rechnungen entfällt, die andere steigt: Der frei werdende CO₂-Abzug wird beim halben Cent aufgerundet (#1432)', () => {
  // Wohnung a trägt 350 € und 150 €, ihr CO₂-Abzug ist 12,85 €. Entfällt die Rechnung über 350 €, wird davon 12,85 € × 350 / 500 = 8,995 € frei,
  // aufgerundet 9,00 €: Guthaben 350 € − 9 € = 341,00 €. Mit dem schon geteilten Bruch wären es 8,99 € und 341,01 €.
  const other = (amountCents: number) => item({ id: 'gas2', amountCents, heatingPart: 'fuel' })
  const before = house(0, 4283, { items: [item({ id: 'gas', amountCents: 70000, heatingPart: 'fuel', fuelDeliveryId: 'd' }), other(30000)] })
  const now = house(0, 4283, { items: [other(60000)] })
  const old = settled(before)
  assert.equal(reliefOf(old)[0], -1285)
  const r = late({ ...old, statements: withHeatingPlants(old.statements, before.costItems) }, settled(now), now.costItems)
  assert.equal(r.of[0]?.[0], 34100)
})
