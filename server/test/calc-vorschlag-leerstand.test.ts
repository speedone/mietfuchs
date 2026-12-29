// Der Vorschlag nach § 560 Abs. 4 BGB beim Personenschlüssel, wenn in der Wohnung nicht das ganze Jahr gleich viele Personen zählten, etwa
// nach einem Leerstand (#1511): Der Anteil des Mieters gilt, als hätte er das ganze Jahr dort gewohnt. Vorher trug er seinen Tagessatz aus einem Jahr, in dem der Nachbar
// ein halbes Jahr fast allein war, und der war zu hoch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'

const unit = (id: string, over: Record<string, unknown> = {}) => ({ id, propertyId: 'objekt-1', name: id, areaM2: 60, participates: true, ...over })
const lives = (id: string, unitId: string, persons: number, start = '2024-01-01', end: string | null = null) => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end,
  prepayments: [{ from: start.slice(0, 7), monthlyCents: 5000 }], prepaymentOverrides: {}, baseRents: [],
})
const cost = (id: string, amountCents: number, over: Record<string, unknown> = {}) =>
  ({ id, propertyId: 'objekt-1', period: periodKey('2025-01'), category: 'Müllabfuhr', description: id, amountCents, key: 'persons', ...over })
const settle = (over: Record<string, unknown>, rules: typeof CALENDAR_RULES = CALENDAR_RULES): ComputedSettlement => computeSettlement(snapshotFor({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: [unit('EG'), unit('OG')],
  tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [], landlordVatStatus: [{ from: '2015-01-01', status: 'regular' }], ...over,
} as unknown as Parameters<typeof snapshotFor>[0], 'objekt-1', periodOfKey(rules, periodKey('2025-01')) ?? assert.fail()))
const N = (s: ComputedSettlement) => s.statements.find((x) => x.tenancyId === 'N') ?? assert.fail('N fehlt')
const suggested = (s: ComputedSettlement): number => N(s).suggestedMonthlyCents
const BIN = cost('muell', 60000)

test('#1511: Nach Leerstand vor dem Einzug zählt der Anteil nach Personen, als hätte der Mieter schon dort gewohnt', () => {
  const next = lives('X', 'EG', 1)
  const july = lives('N', 'OG', 2, '2025-07-01')
  // Zwei von drei Personen: 400 € im Jahr, 33 €. Vorher 600 € × 368 von 914 Personentagen × 365/184 = 479 €, also 40 €.
  const s = settle({ tenancies: [next, july], costItems: [BIN] })
  assert.deepEqual([N(s).totalShareCents, suggested(s), N(s).suggestionScaling], [24157, 3300, 'mixed'])
  // Dazu 1.825 € je Wohnung nach Fläche: 2.225 € / 12 = 185 €, vorher 192 €
  assert.equal(suggested(settle({ tenancies: [next, july], costItems: [BIN, cost('steuer', 365000, { category: 'Grundsteuer', key: 'area' })] })), 18500)
  // Allein im Haus: Er trägt künftig alles, 50 €. Vorher 600 € × 368 von 549 × 365/184 = 798 €, also 66 €.
  assert.equal(suggested(settle({ units: [unit('OG')], tenancies: [july], costItems: [BIN] })), 5000)
  // Vormieter allein bis März, leer bis Juni: ebenso zwei Drittel, vorher 40 €
  assert.equal(suggested(settle({ tenancies: [next, lives('V', 'OG', 1, '2024-01-01', '2025-03-31'), july], costItems: [BIN] })), 3300)
})

test('#1511: Vormieter mit anderer Personenzahl und geänderte eigene: Es zählt die am Ende des Zeitraums', () => {
  const run = (before: ReturnType<typeof lives>[], n: ReturnType<typeof lives>, over: Record<string, unknown> = {}) => settle({ tenancies: [lives('X', 'EG', 1), ...before, n], costItems: [BIN], ...over })
  const moved = (was: number, now: number, day: string, eve: string) => run([lives('V', 'OG', was, '2024-01-01', eve)], lives('N', 'OG', now, day))
  // Daneben wohnt eine Person: 5 von 6 sind 500 € im Jahr, 2 von 3 sind 400 €, 1 von 2 sind 300 €. Nach Tagen waren es 94, 40 und 9 €.
  assert.equal(suggested(moved(1, 5, '2025-11-01', '2025-10-31')), 4200)
  assert.equal(suggested(moved(1, 2, '2025-07-01', '2025-06-30')), 3300)
  assert.equal(suggested(moved(5, 1, '2025-11-01', '2025-10-31')), 2500)
  // Gleich viele Personen wie der Vormieter: nach Tagen, wie bisher
  assert.deepEqual([suggested(moved(2, 2, '2025-07-01', '2025-06-30')), N(moved(2, 2, '2025-07-01', '2025-06-30')).suggestionScaling], [3300, 'days'])
  // Aus fünf Personen wird nach dem Einzug im Juli am 01.10. eine: 300 €. Eine Änderung erst 2026 zählt noch nicht. Wer das ganze Jahr da
  // war, für den wird nichts hochgerechnet: ein Zwölftel der 480 €, die er trug.
  const fewer = (start: string, day: string) => ({ ...lives('N', 'OG', 5, start), persons: 1, personHistory: [{ from: start, persons: 5 }, { from: day, persons: 1 }] })
  assert.deepEqual([suggested(run([], fewer('2025-07-01', '2025-10-01'))), suggested(run([], fewer('2025-07-01', '2026-01-01')))], [2500, 4200])
  assert.deepEqual([suggested(run([], fewer('2024-01-01', '2025-10-01'))), N(run([], fewer('2024-01-01', '2025-10-01'))).suggestionScaling], [4000, 'none'])
  // Steht am Ende die Personenzahl 0, sagt sie nichts über das nächste Jahr: nach Tagen, 600 € × 184 von 730 Personentagen × 365/184 = 300 €, 25 €.
  const nobody = run([], { ...lives('N', 'OG', 2, '2025-07-01'), persons: 0, personHistory: [{ from: '2025-07-01', persons: 2 }, { from: '2025-10-01', persons: 0 }] })
  assert.deepEqual([suggested(nobody), N(nobody).suggestionScaling], [2500, 'days'])
  // Bis Juni wohnte der Eigentümer dort: ebenso zwei von drei
  const owner = { units: [unit('EG'), unit('OG', { selfPersons: 4, usageChanges: [{ from: '2025-01-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] })] }
  assert.equal(suggested(run([], lives('N', 'OG', 2, '2025-07-01'), owner)), 3300)
  // Ebenso ohne Personenzahl des Eigentümers, und wenn die Wohnung bis dahin nicht zur Abrechnung gehörte (Umbau)
  const from = (usage: string) => ({ usageChanges: [{ from: '2025-01-01', usage }, { from: '2025-07-01', usage: 'vermietet' }] })
  for (const usage of ['eigen', 'ausgenommen']) assert.equal(suggested(run([], lives('N', 'OG', 2, '2025-07-01'), { units: [unit('EG'), unit('OG', from(usage))] })), 3300, usage)
  // Allein im Haus, bis Juni der Eigentümer ohne Personenzahl: An diesen Tagen trägt niemand Personen, künftig er alles, 50 €.
  assert.equal(suggested(settle({ units: [unit('OG', from('eigen'))], tenancies: [lives('N', 'OG', 2, '2025-07-01')], costItems: [BIN] })), 5000)
  // Nach seinem Einzug wird die Nachbarwohnung leer: Sie zählt, wie abgerechnet, im Leerstand mit einer Person.
  assert.equal(suggested(settle({ tenancies: [lives('X', 'EG', 1, '2024-01-01', '2025-08-31'), lives('N', 'OG', 2, '2025-07-01')], costItems: [BIN] })), 3300)
  // Leer steht der Nachbar, nicht seine Wohnung: 730 von 1.095 Personentagen, 400 €
  assert.equal(suggested(settle({ tenancies: [lives('N', 'OG', 2)], costItems: [BIN] })), 3300)
  // Die Abrechnung selbst bleibt: 61 Tage zu fünft, 305 von 974 Personentagen sind 187,885 €; die beiden Rest-Cent gehen an die anderen
  assert.equal(N(moved(1, 5, '2025-11-01', '2025-10-31')).totalShareCents, 18788)
})

test('#1511: Einzug nach Leerstand ergibt bei jedem Schlüssel nach Personen denselben Vorschlag wie seit Jahresbeginn', () => {
  const flat = [unit('WG', { areaM2: 90 }), unit('Z1', { areaM2: 30, parentUnitId: 'WG' }), unit('Z2', { areaM2: 60, parentUnitId: 'WG' }), unit('EG')]
  const water = { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }
  const meters = ['WG', 'EG'].map((id) => ({ id: `m${id}`, propertyId: 'objekt-1', name: id, unitId: id, type: 'kaltwasser', unit: 'm³' }))
  const readings = meters.flatMap((m) => [['2024-12-31', 0], ['2025-12-31', 100]].map(([date, value]) => ({ id: `${m.id}-${date}`, meterId: m.id, date, value })))
  const rest = { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', meterRest: { referenceMeterId: 'haupt', behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } }
  const main = { meters: [{ id: 'haupt', propertyId: 'objekt-1', name: 'Haupt', unitId: null, type: 'kaltwasser', unit: 'm³' }], readings: [['2024-12-31', 0], ['2025-12-31', 100]].map(([date, value]) => ({ id: `h-${date}`, meterId: 'haupt', date, value })) }
  // Hauptzähler 300, davon je 100 an WG und EG gemessen; der Rest nach Personen. `both`: dazu der Zähler der WG nach Personen auf ihre Zimmer
  const both = { meters: [...meters, ...main.meters], readings: [...readings, ...main.readings.map((r) => ({ ...r, value: Number(r.value) * 3 }))] }
  const own = { meters: [...main.meters, ...['OG', 'EG'].map((id) => ({ id: `m${id}`, propertyId: 'objekt-1', name: id, unitId: id, type: 'kaltwasser', unit: 'm³' }))],
    readings: [...main.readings.map((r) => ({ ...r, value: Number(r.value) * 3 })), ...['OG', 'EG'].flatMap((id) => [['2024-12-31', 0], ['2025-12-31', 100]].map(([date, value]) => ({ id: `${id}-${date}`, meterId: `m${id}`, date, value })))] }
  const shop = [unit('EG'), unit('OG'), unit('Laden', { kind: 'gewerbe' })]
  const cases: [string, string, Record<string, unknown>, ReturnType<typeof lives>[]][] = [
    ['Müll', 'OG', { costItems: [BIN] }, [lives('X', 'EG', 1)]],
    ['Heizung', 'OG', { costItems: [cost('heizung', 90000, { category: HEATING_CATEGORY })] }, [lives('X', 'EG', 3)]],
    ['Zähler der Wohnung auf die Zimmer', 'Z2', { units: flat, meters, readings, costItems: [cost('wasser', 80000, water)] }, [lives('Y', 'Z1', 1), lives('X', 'EG', 2)]],
    ['Rest des Hauptzählers', 'OG', { ...main, costItems: [cost('wasser', 80000, rest)] }, [lives('X', 'EG', 1)]],
    ['Hauptzähler und Zähler der Wohnung auf die Zimmer', 'Z2', { units: flat, ...both, costItems: [cost('wasser', 80000, { ...rest, roomSplit: 'persons' })] }, [lives('Y', 'Z1', 1), lives('X', 'EG', 2)]],
    ['Eigener Verbrauch und Rest nach Personen in einer Zeile', 'OG', { ...own, costItems: [cost('wasser', 80000, rest)] }, [lives('X', 'EG', 1)]],
    ['Vorwegabzug', 'OG', { units: shop, costItems: [cost('muell', 90000, { commercialShare: { mode: 'percent', basisPoints: 3000 } })] }, [lives('X', 'EG', 1), lives('L', 'Laden', 1)]],
  ]
  for (const [name, unitId, over, others] of cases) for (const persons of [1, 2, 4]) {
    const run = (start: string) => settle({ ...over, tenancies: [...others, lives('N', unitId, persons, start)] })
    const whole = suggested(run('2024-01-01'))
    assert.ok(whole > 0, name)
    for (const start of ['2025-02-01', '2025-07-01', '2025-10-15']) assert.ok(Math.abs(suggested(run(start)) - whole) <= 100, `${name}, ${persons} Personen, Einzug ${start}: ${suggested(run(start))} statt ${whole}`)
  }
})

test('#1511: Auch im Rumpfzeitraum, und neben einem Umbau der Nachbarwohnung zum Laden', () => {
  // Januar bis September: 600 € für diese Zeit sind 802 € im Jahr, zwei Drittel davon 535 €, 45 €
  const rumpf = (start: string) => settle({ tenancies: [lives('X', 'EG', 1), lives('N', 'OG', 2, start)], costItems: [cost('muell', 60000, { serviceFrom: '2025-01-01', serviceTo: '2025-09-30' })] }, { startMonth: 1, changes: ['2025-10'] })
  assert.deepEqual([suggested(rumpf('2024-01-01')), suggested(rumpf('2025-07-01'))], [4500, 4500])
  // EG ist ab Juli ein Laden, für den vorweg 30 % abgehen; die übrigen 630 € teilen sich OG und DG, die ganze Zeit bewohnt
  // oder ab April: Der Vorschlag ist gleich.
  const units = [unit('EG', { kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }), unit('OG'), unit('DG')]
  const mixed = (start: string) => suggested(settle({ units, tenancies: [lives('X', 'DG', 1), lives('N', 'OG', 2, start)], costItems: [cost('muell', 90000, { commercialShare: { mode: 'percent', basisPoints: 3000 } })] }))
  assert.ok(mixed('2024-01-01') > 0)
  assert.equal(mixed('2025-04-01'), mixed('2024-01-01'))
})
