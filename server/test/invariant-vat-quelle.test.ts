// I9: Umsatzsteuer je Quelle (#316, Umbau nach S1-6e, server/src/rowVat.ts). Für jede Quelle einer Abrechnung (Position,
// synthetische Übertragsposition, Übertrag einer Lieferung, Vorrat, CO₂-Topf, Erstattung) ohne Lücke gilt: Σ Steuer ihrer
// Zeilen (und der Erwartung ihrer Teilquellen) = erwartete Steuer; jede Zeile gehört genau einer Quelle an. Über
// Zufallsbestände mit festem Startwert: Fall C wie invariant-vat.test.ts, Einzelbeträge mit Steuer je Nutzer wie
// vat-heizung-abgeleitet.test.ts und Heizbestände mit Vorrat, Übertrag einer Gasrechnung, CO₂-Topf und Erstattung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement, type SettlementOptions } from '../src/calc.ts'
import { frozenSettlementOf, snapshotFor, snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotHeatingPlant } from '../src/snapshot.ts'
import type { VatTrace } from '../src/rowVat.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import { CALENDAR_RULES as CALENDAR, calendarPeriod, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import type { BillingPeriod, FuelDelivery, PeriodRules, PersonEntry, TenancyVatStep } from '../../shared/types.ts'
import type { StockDeliveryInput, StockPeriodInput } from '../src/fuelStock.ts'
import { caseCOption, vatMonthsFor } from '../testing/vatCases.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { taxableTenancies, vatNoticeProblems, vatSourceProblems } from '../testing/vatSources.ts'

// Rechnet und prüft I9; gibt die Zahl der geprüften Quellen mit Steuer zurück.
function checked(snapshot: Snapshot, where: string, options: SettlementOptions = {}): { s: ComputedSettlement; withVat: number } {
  let traces: readonly VatTrace[] = []
  const s = computeSettlement(snapshot, { ...options, onVatTrace: (t) => { traces = t } })
  assert.ok(traces.length > 0, `${where}: keine Spur`)
  assert.deepEqual(vatSourceProblems(traces, s), [], where)
  const taxable = taxableTenancies(snapshot.tenancies, s.period.from, s.period.to)
  assert.deepEqual(vatNoticeProblems(traces, s, (id) => taxable.has(id)), [], where)
  return { s, withVat: traces.filter((t) => !t.gap && t.rows.some((r) => (r.cents ?? 0) !== 0)).length }
}

test('I9 Fall C: Positionen mit Steuer, Gutschriften, Option ab einem zufälligen Monat', () => {
  let withVat = 0
  for (let seed = 1; seed <= 200; seed++) {
    const rnd = makeRng(seed)
    const int = (n: number): number => Math.floor(rnd() * n)
    const year = 2025
    const items: SnapshotCostItem[] = Array.from({ length: 1 + int(5) }, (_, i) => {
      const amount = (rnd() < 0.15 ? -1 : 1) * (1 + int(300000))
      const keys: SnapshotCostItem['key'][] = ['area', 'units', 'persons']
      const vat = rnd() < 0.2 ? undefined : rnd() < 0.3 ? 0 : Math.trunc(amount * rnd() * 0.2)
      return { id: `z${i}`, period: calendarPeriod(year), category: 'Hauswart', description: `z${i}`, amountCents: amount, key: keys[int(3)] ?? 'area', ...(vat === undefined ? {} : { inputVatCents: vat }) }
    })
    const from = `${year}-${String(1 + int(12)).padStart(2, '0')}`
    const source = caseCOption({
      year, items, unpaid: [], prepaymentCents: 1000 * (1 + int(40)),
      vat: [{ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }],
    })
    withVat += checked(snapshotOf(source, year), `Startwert ${seed}`).withVat
  }
  assert.ok(withVat > 300, `zu wenige Quellen mit Steuer (${withVat})`)
})

const Y = calendarYearPeriod(2025)
const vatSteps: TenancyVatStep[] = [{ from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
const unit = (id: string, kind: string) => ({ id, name: id, areaM2: 100, participates: true, kind })
const ten = (id: string, u: string, vat: boolean) => ({
  id, unitId: u, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 0 }], prepaymentOverrides: {}, baseRents: [],
  ...(vat ? { vat: vatSteps, vatMonths: vatMonthsFor(vatSteps, '2020-01', '2026-12'), prepaymentInvoiced: [{ from: '2020-01', scope: 'operating', answer: 'yes' }] } : {}),
})

test('I9 Einzelbeträge mit Steuer je Nutzer: Angabe des Ladens, Rest an die übrigen', () => {
  const rnd = makeRng(316)
  for (let i = 0; i < 200; i++) {
    const a = 1 + Math.floor(rnd() * 100000)
    const b = 1 + Math.floor(rnd() * 100000)
    const amount = a + b + Math.floor(rnd() * 20000)
    const vat = Math.floor(amount * 19 / 119)
    const low = Math.max(0, vat - Math.floor((amount - a) * 19 / 119))
    const high = Math.min(vat, Math.round(a * 19 / 119))
    const own = low + Math.floor(rnd() * (high - low + 1))
    const src = {
      units: [unit('a', 'gewerbe'), unit('b', 'wohnung'), unit('c', 'wohnung')],
      tenancies: [ten('ta', 'a', true), ten('tb', 'b', false), ten('tc', 'c', false)],
      costItems: [{ id: 'm', period: Y.key, category: HEATING_CATEGORY, description: 'Messdienst', key: 'amounts', amountCents: amount, tenancyAmounts: { ta: a, tb: b }, inputVatCents: vat, tenancyAmountsVat: { ta: own } }],
      meters: [], readings: [], payments: [], closedSettlements: [],
    }
    checked(snapshotOf(src as never, 2025), `Fall ${i}`)
  }
})

// ---------- Heizung: Vorrat, CO₂-Topf, Erstattung ----------
const lief = (id: string, date: string, q: number, c: number, kg: number, co2: number, vatCents: number | undefined): StockDeliveryInput =>
  ({ id, label: id, date, invoiceDate: date, quantity: q, quantityUnit: 'l', costCents: c, emissionsKg: kg, co2Cents: co2, ...(vatCents !== undefined ? { vatCents } : {}) })
const plantOf = (method: string, endsOn: string | null) => ({ id: 'hp', name: 'Öl', energy: 'oil', method, source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, ...(endsOn ? { endsOn } : {}) })
const co2 = { heatingPeriodId: 'h', plantId: 'hp', period: Y.key, method: 'selfAfterService', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null,
  serviceKgPerM2: null, serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null,
  serviceUsersTotalApprox: false, serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null,
  serviceFuelNetCents: null, reliefs: [] }

test('I9 Heizung: Vorrat mit und ohne Steuer, Stilllegung, Messdienst mit CO₂-Topf, Erstattung', () => {
  const rnd = makeRng(9)
  let withVat = 0
  for (let i = 0; i < 150; i++) {
    const int = (n: number): number => Math.floor(rnd() * n)
    const maybe = (v: number): number | undefined => (rnd() < 0.15 ? undefined : v)
    const service = rnd() < 0.35
    const c1 = 100000 + int(400000)
    const c2 = 100000 + int(300000)
    const v1 = maybe(Math.round(c1 * 19 / 119))
    const v2 = maybe(Math.round(c2 * 19 / 119))
    const open = 50000 + int(250000)
    const endsOn = !service && rnd() < 0.2 ? '2025-12-31' : null
    const vatShop = rnd() < 0.8
    const chain: StockPeriodInput = {
      key: Y.key, label: '2025', from: Y.from, to: Y.to, unit: 'l',
      ownOpening: { quantity: 2000, costCents: open, emissionsKg: 5352.6, co2Cents: service ? 0 : 0, invoicedBefore2023: true, ...(rnd() < 0.85 ? { vatCents: Math.round(open * 19 / 119) } : {}) },
      closingQuantity: 1000 + int(1500), closingMeasuredOn: endsOn ?? '2025-12-31',
      deliveries: service
        ? [lief('d1', '2025-03-15', 3000, null as never, 8028.9, 52549, undefined), lief('d2', '2025-10-10', 2500, null as never, 6690.75, 43791, undefined)]
        : [lief('d1', '2025-03-15', 3000, c1, 8028.9, 0, v1), lief('d2', '2025-10-10', 2000, c2, 5352.6, 0, v2)],
      laterDeliveries: [], frozenClosing: null,
    }
    const fuelItem = (id: string, a: number, d: string, vat: number | undefined) => ({
      id, period: Y.key, category: HEATING_CATEGORY, description: id, amountCents: a, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: d, ...(vat !== undefined ? { inputVatCents: vat } : {}),
    })
    const items = service
      ? [{ id: 'hz', period: Y.key, category: HEATING_CATEGORY, description: 'Messdienst', amountCents: 575000, key: 'amounts', tenancyAmounts: { ta: 230000, tb: 172500, tc: 172500 }, heatingPlantId: 'hp', ...(rnd() < 0.85 ? { inputVatCents: int(91807) } : {}) }]
      : [fuelItem('r1', c1, 'd1', v1), fuelItem('r2', c2, 'd2', v2)]
    const refund = rnd() < 0.3
    const src = {
      units: [unit('a', 'gewerbe'), unit('b', 'wohnung'), unit('c', 'wohnung')],
      tenancies: [{ ...ten('ta', 'a', vatShop), ...(refund ? { heatingModel: 'selfSupply' } : {}) }, ten('tb', 'b', false), ten('tc', 'c', false)],
      costItems: items, meters: [], readings: [], payments: [], closedSettlements: [],
    }
    const refunds = refund ? [{
      id: 'e1', tenancyId: 'ta', supplierBilledAt: '2025-01-20', claimedAt: '2025-03-01', amountCents: 1000 + int(20000), settlePeriod: Y.key, paidOutOn: null,
      billedFrom: '2025-01-01', billedTo: '2025-12-31', emissionsKg: null, co2CostCents: null, areaM2: null, ownAppliances: false, commercialUse: false,
      commercialMetered: false, nonResidential: false, restriction: 'none', halfSplitFrom: null, gridFeeCents: null, bioCostCents: null,
    }] : []
    const s = { ...snapshotOf(src as never, 2025), heatingPlants: [plantOf(service ? 'service' : 'manual', endsOn)], co2Statements: service ? [co2] : [], co2Refunds: refunds, settlementsSent: [], stockChains: [{ plantId: 'hp', period: Y.key, chain: [chain] }] }
    withVat += checked(s as never, `Heizbestand ${i}`).withVat
  }
  assert.ok(withVat > 150, `zu wenige Quellen mit Steuer (${withVat})`)
})

// ---------- Übertrag einer Gasrechnung über zwei Heizperioden ----------
const MAI: PeriodRules = { startMonth: 5, changes: [] }
const P = (key: string): BillingPeriod => periodOfKey(MAI, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)
const anlage: SnapshotHeatingPlant & { propertyId: string } = {
  id: 'hp', name: 'Gas', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
  propertyId: 'objekt-1',
}
const lieferung = (id: string, from: string, to: string): FuelDelivery => ({
  id, plantId: 'hp', label: id, invoiceDate: null, deliveredAt: null, invoiceFrom: from, invoiceTo: to, unitId: null,
  amountCents: null, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: null, co2CostCents: null,
  emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null,
})
const mieter = (id: string, unitId: string) => ({
  id, unitId, tenantName: `Mieter ${unitId.toUpperCase()}`, persons: 1, personHistory: [] as PersonEntry[], start: '2020-01-01', end: null as string | null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})

test('I9 Übertrag: Gasrechnungen über zwei Heizperioden, Abschlag und Gutschrift, Steuer zufällig', () => {
  const rnd = makeRng(77)
  for (let i = 0; i < 60; i++) {
    const int = (n: number): number => Math.floor(rnd() * n)
    const vat = (a: number): number | undefined => (rnd() < 0.15 ? undefined : Math.round(a * 19 / 119))
    const a1 = 200000 + int(600000)
    const a2 = -int(50000)
    const v1 = vat(a1)
    const items: (SnapshotCostItem & { propertyId: string })[] = [
      { id: 'gas', propertyId: 'objekt-1', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: 'Gas', amountCents: a1, key: 'area', heatingPlantId: 'hp', fuelDeliveryId: 'd', ...(v1 !== undefined ? { inputVatCents: v1 } : {}) },
      ...(a2 !== 0 ? [{ id: 'gut', propertyId: 'objekt-1', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: 'Gutschrift', amountCents: a2, key: 'units' as const, heatingPlantId: 'hp', fuelDeliveryId: 'd', inputVatCents: Math.round(a2 * 19 / 119) }] : []),
    ]
    const quelle = {
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: MAI }],
      units: [
        { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' },
        { id: 'b', name: 'B', areaM2: 40, participates: true, propertyId: 'objekt-1' },
      ],
      tenancies: [mieter('ta', 'a'), mieter('tb', 'b')],
      costItems: items, meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: [anlage],
      fuelDeliveries: [lieferung('d', `2025-0${1 + int(4)}-15`, '2026-03-14')],
    }
    for (const key of ['2024-05', '2025-05']) checked(snapshotFor(quelle as never, 'objekt-1', P(key)), `Übertrag ${i}, ${key}`)
  }
})

// ---------- Weg b: Teilabrechnung einer eigenen Heizperiode (Commit 9) ----------
// Die Zeilen der Teilabrechnung werden übernommen, ihre Lücken und Spuren mit (`adoptLedger`). Vorher fehlten sie im Ledger
// der Abrechnung: I9 sah die Zeilen nicht. Ob eine Lücke sperrt, entscheidet die Abrechnung des Objekts mit ihren eigenen
// Monaten (Durchsicht B1): Die Teilabrechnung prüfte über die Monate der Heizperiode 2025/2026 und übersah eine Option ab
// Mai 2026 (600 € galten als netto) bzw. sperrte bei einer, die im Dezember 2025 endete.
const wegB = (steps: TenancyVatStep[], vat: number | undefined) => {
  const tenant = (id: string, unitId: string, withVat: boolean) => ({
    id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [],
    ...(withVat ? { vat: steps, prepaymentInvoiced: [{ from: '2020-01', answer: 'yes' as const }] } : {}),
  })
  return {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR }],
    units: [
      { id: 'laden', propertyId: 'objekt-1', name: 'Laden', areaM2: 60, participates: true, kind: 'gewerbe' },
      { id: 'w', propertyId: 'objekt-1', name: 'W', areaM2: 40, participates: true, kind: 'wohnung' },
    ],
    tenancies: [tenant('L', 'laden', true), tenant('W', 'w', false)],
    costItems: [
      { id: 'messdienst', propertyId: 'objekt-1', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: 'Messdienst', amountCents: 100000, key: 'area', heatingPlantId: 'hp1', taxYear: 2026, ...(vat !== undefined ? { inputVatCents: vat } : {}) },
      { id: 'hauswart', propertyId: 'objekt-1', period: periodKey('2026-01'), category: 'Hauswart', description: 'Hauswart', amountCents: 119000, key: 'area', inputVatCents: 19000 },
    ],
    meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [{
      id: 'hp1', propertyId: 'objekt-1', name: '', method: 'service', source: 'building', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown',
      newDevicesInstall: null, units: null, periodStartMonth: 5, periodChanges: [], separateSpans: [], separateSettlement: false,
    }],
    landlordVatStatus: [{ from: '2020-01-01', status: 'regular' }],
  }
}
const opted = (from: string): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null })
const optionEnds = (from: string): TenancyVatStep => ({ from, treatment: 'exempt', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: 'usageLeft', consentOn: null })
const P2026 = periodOfKey(CALENDAR, periodKey('2026-01')) ?? assert.fail('kein Zeitraum')

test('I9 Weg b: Lücke in der Teilabrechnung bleibt eine Lücke, ein Hinweis, jede Zeile in einer Spur', () => {
  for (const vat of [undefined, 15966]) {
    const { s } = checked(snapshotFor(wegB([opted('2020-01')], vat) as never, 'objekt-1', P2026), `Weg b, Steuer ${vat ?? 'ohne Angabe'}`)
    assert.deepEqual(s.heatingPeriods?.map((h) => h.period.key), ['2025-05'])
    const hits = s.notices.filter((n) => n.code === 'vat.input-unknown')
    assert.equal(hits.length, vat === undefined ? 1 : 0, hits.map((n) => n.text).join('\n'))
    if (vat === undefined) assert.match(hits[0]?.text ?? '', /Messdienst/)
  }
})

test('I9 Weg b: Die Monate der Abrechnung des Objekts entscheiden, nicht die der Heizperiode (Durchsicht B1)', () => {
  // Option erst ab Mai 2026, nach dem Ende der Heizperiode 2025/2026: In 2026 ist der Laden steuerpflichtig, der Messdienst sperrt.
  const late = checked(snapshotFor(wegB([opted('2026-05')], undefined) as never, 'objekt-1', P2026), 'Option ab Mai 2026').s
  assert.equal(late.notices.filter((n) => n.code === 'vat.input-unknown' && n.level === 'error').length, 1)
  // Option bis Dezember 2025, ab Januar 2026 steuerfrei: In 2026 kein steuerpflichtiger Monat, nichts sperrt.
  const ended = checked(snapshotFor(wegB([opted('2020-01'), optionEnds('2026-01')], undefined) as never, 'objekt-1', P2026), 'Option bis Dezember 2025').s
  assert.deepEqual(ended.notices.filter((n) => n.code === 'vat.input-unknown').map((n) => n.text), [])
})

test('I9 Weg b: Option beginnt oder endet zu einem zufälligen Monat, mit und ohne Angabe am Messdienst', () => {
  const rnd = makeRng(5316)
  const month = (n: number): string => `${2025 + Math.floor(n / 12)}-${String(1 + (n % 12)).padStart(2, '0')}`
  let blocked = 0
  let free = 0
  for (let i = 0; i < 120; i++) {
    const int = (n: number): number => Math.floor(rnd() * n)
    const begin = int(30)
    const steps = [opted(month(begin)), ...(rnd() < 0.5 ? [optionEnds(month(begin + 1 + int(20)))] : [])]
    const vat = rnd() < 0.6 ? undefined : int(15967)
    const { s } = checked(snapshotFor(wegB(steps, vat) as never, 'objekt-1', P2026), `Weg b ${i}: ${steps.map((x) => `${x.treatment} ab ${x.from}`).join(', ')}, Steuer ${vat ?? 'ohne Angabe'}`)
    if (s.notices.some((n) => n.code === 'vat.input-unknown')) blocked++
    else if (vat === undefined) free++
  }
  assert.ok(blocked > 10 && free > 10, `zu einseitig: ${blocked} gesperrt, ${free} ohne Angabe frei`)
})

// ---------- I3 mit Steuer: je Lieferung über die Heizperioden, die erste abgeschlossen (Commit 11) ----------
// Wie (s2) in fuel-invariant.test.ts, aber für die Steuer: Ohne Lücke gilt je Lieferung Σ Steuer der Zeilen ihrer
// Positionen und Überträge (ohne Gegenbuchungen) über beide Heizperioden = Σ `inputVatCents` ihrer Positionen. Die erste
// Heizperiode wird dazwischen abgeschlossen; die zweite rechnet mit ihrem eingefrorenen Stand und den eingefrorenen
// Überträgen, wie `freezeFuelCarries` sie schreibt. Die Steuer der abgeschlossenen kommt aus dem gestempelten Stand
// (`statements[].rows[].inputVatCents`, `landlord.rows[].inputVatCents`).
function frozenCarriesOf(s: ComputedSettlement): { deliveryId: string; plantId: string; period: ReturnType<typeof periodKey>; cents: number; emissionsKg: number; co2Cents: number }[] {
  return (s.heating ?? []).flatMap((h) => {
    const fuel = h.fuel
    if (!fuel) return []
    const ids = [...new Set([...fuel.deliveries.map((d) => d.deliveryId), ...fuel.carries.map((c) => c.deliveryId)])]
    return ids.map((deliveryId) => ({
      deliveryId, plantId: h.plantId, period: h.period, emissionsKg: 0, co2Cents: 0,
      cents: fuel.carries.filter((c) => c.deliveryId === deliveryId).reduce((a, c) => a + c.cents, 0),
    }))
  })
}
const vatOfDelivery = (s: unknown, deliveryId: string, own: ReadonlySet<string>): number => {
  const rows: unknown[] = []
  const stand = Object(s)
  for (const st of Reflect.get(stand, 'statements') ?? []) rows.push(...(Reflect.get(Object(st), 'rows') ?? []))
  rows.push(...(Reflect.get(Object(Reflect.get(stand, 'landlord')), 'rows') ?? []))
  return rows.reduce<number>((a, r) => {
    const id = String(Reflect.get(Object(r), 'costItemId'))
    const belongs = own.has(id) || (id.startsWith(`fuel:${deliveryId}:`) && id.split(':').length > 4)
    const v: unknown = Reflect.get(Object(r), 'inputVatCents')
    return belongs && typeof v === 'number' ? a + v : a
  }, 0)
}

test('I3 mit Steuer: je Lieferung über zwei Heizperioden, die erste abgeschlossen', () => {
  const rnd = makeRng(4242)
  let checkedDeliveries = 0
  for (let run = 0; run < 80; run++) {
    const int = (n: number): number => Math.floor(rnd() * n)
    const iso = (t: number): string => new Date(t).toISOString().slice(0, 10)
    const DAY = 86400000
    const deliveries: FuelDelivery[] = []
    const items: (SnapshotCostItem & { propertyId: string })[] = []
    for (let k = 0; k < 1 + int(3); k++) {
      const from = Date.parse('2024-05-01T00:00:00Z') + int(320) * DAY
      // Die erste Lieferung reicht in die zweite Heizperiode, sonst rechnete diese nichts.
      const reach = k === 0 ? Date.parse('2025-06-15T00:00:00Z') : 0
      const to = Math.max(reach, Math.min(from + (60 + int(380)) * DAY, Date.parse('2026-04-30T00:00:00Z')))
      const d = lieferung(`d${k}`, iso(from), iso(to))
      deliveries.push(d)
      const owner = iso(to) >= '2025-05-01' ? '2025-05' : '2024-05'
      for (let j = 0; j < 1 + int(2); j++) {
        const amount = j === 0 ? 50000 + int(400000) : -int(40000)
        if (amount === 0) continue
        const vat = rnd() < 0.15 ? undefined : Math.round(amount * (rnd() < 0.8 ? 19 : 7) / (rnd() < 0.8 ? 119 : 107))
        items.push({
          id: `d${k}i${j}`, propertyId: 'objekt-1', period: periodKey(owner), category: HEATING_CATEGORY, description: `d${k}i${j}`, amountCents: amount,
          key: j === 0 ? 'area' : 'units', heatingPlantId: 'hp', fuelDeliveryId: d.id, ...(vat !== undefined ? { inputVatCents: vat } : {}),
        })
      }
    }
    const quelle = (over: Record<string, unknown> = {}) => ({
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: MAI }],
      units: [
        { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' },
        { id: 'b', name: 'B', areaM2: 40, participates: true, propertyId: 'objekt-1' },
      ],
      tenancies: [mieter('ta', 'a'), mieter('tb', 'b')],
      costItems: items, meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: [anlage], fuelDeliveries: deliveries, ...over,
    })
    const { s: first } = checked(snapshotFor(quelle() as never, 'objekt-1', P('2024-05')), `I3 ${run}, 2024-05`)
    const stand: unknown = JSON.parse(JSON.stringify(stampFrozen(first, 'test')))
    const closed = { period: periodKey('2024-05'), propertyId: 'objekt-1', closedAt: '2026-01-15T10:00:00.000Z', ...frozenSettlementOf(stand) }
    const { s: second } = checked(snapshotFor(quelle({ closedSettlements: [closed], fuelCarryFrozen: frozenCarriesOf(first) }) as never, 'objekt-1', P('2025-05')), `I3 ${run}, 2025-05`)
    // Ohne Abweichung vom eingefrorenen Teil (unverändert seit dem Abschluss) steht nichts als ausgewiesener Teil beim Vermieter.
    const flagged = second.landlord.rows.some((r) => (r.landlordParts ?? []).some((p) => (p.reason === 'fuelClosedPeriod' || p.reason === 'fuelEstimateDiff') && p.cents !== 0))
    assert.equal(flagged, false, `I3 ${run}: unerwartet ausgewiesene Abweichung`)
    for (const d of deliveries) {
      const ownItems = items.filter((c) => c.fuelDeliveryId === d.id)
      if (ownItems.some((c) => c.inputVatCents == null)) continue
      const own = new Set(ownItems.map((c) => c.id))
      const expected = ownItems.reduce((a, c) => a + (c.inputVatCents ?? 0), 0)
      assert.equal(vatOfDelivery(stand, d.id, own) + vatOfDelivery(second, d.id, own), expected, `I3 ${run}: Lieferung ${d.id} ${d.invoiceFrom}–${d.invoiceTo}`)
      checkedDeliveries++
    }
  }
  assert.ok(checkedDeliveries > 80, `nur ${checkedDeliveries} Lieferungen geprüft`)
})
