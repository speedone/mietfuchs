// Umsatzsteuer abgeleiteter Heizzeilen (#316, Plan S1-6d Teil 2, Durchsicht Geld zu Teil 1, M1): Überträge aus dem und in
// den Vorrat, Überträge einer Lieferung aus einer anderen Heizperiode und die Abzugszeilen der CO₂-Aufteilung tragen Steuer im
// Verhältnis ihrer Quellen. Vorher trugen sie keine, und ein Mieter mit Umsatzsteuer bekam still falsche Kosten.
// Laden „zuzüglich“ neben zwei Wohnungen, drei Einheiten je 100 m², Heizöl. Die Erwartungen sind von Hand hergeleitet
// (Kommentare je Fall); gerundet wie Spezifikation 6.1: Anteile nach Hare, Steuer darin innerhalb der Anteile, Ausgangssteuer
// einmal je Satz auf das Netto.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import type { TenancyVatStep } from '../../shared/types.ts'
import { vatMonthsFor } from '../testing/vatCases.ts'
import { CLOSE_BLOCKS } from '../../shared/notices.ts'
import type { StockDeliveryInput, StockPeriodInput } from '../src/fuelStock.ts'

const P = calendarYearPeriod(2025)
const vatSteps: TenancyVatStep[] = [{ from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
const unit = (id: string, kind: string) => ({ id, name: id, areaM2: 100, participates: true, kind })
const ten = (id: string, u: string, vat: boolean) => ({
  id, unitId: u, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 0 }], prepaymentOverrides: {}, baseRents: [],
  ...(vat ? { vat: vatSteps, vatMonths: vatMonthsFor(vatSteps, '2020-01', '2026-12'), prepaymentInvoiced: [{ from: '2020-01', scope: 'operating', answer: 'yes' }] } : {}),
})
const lief = (id: string, date: string, q: number, c: number | null, kg: number, co2: number, vatCents?: number): StockDeliveryInput =>
  ({ id, label: id, date, invoiceDate: date, quantity: q, quantityUnit: 'l', costCents: c, emissionsKg: kg, co2Cents: co2, ...(vatCents !== undefined ? { vatCents } : {}) })
const vorrat = (open: number, openVat: number | undefined, del: StockDeliveryInput[]): StockPeriodInput => ({
  key: P.key, label: '2025', from: P.from, to: P.to, unit: 'l',
  ownOpening: { quantity: 2000, costCents: open, emissionsKg: 5352.6, co2Cents: 0, invoicedBefore2023: true, ...(openVat !== undefined ? { vatCents: openVat } : {}) },
  closingQuantity: 1800, closingMeasuredOn: '2025-12-31', deliveries: del, laterDeliveries: [], frozenClosing: null,
})
const plantOf = (method: string) => ({ id: 'hp', name: 'Öl', energy: 'oil', method, source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null })
const item = (id: string, a: number, d: string, vat: number | undefined) => ({
  id, period: P.key, category: HEATING_CATEGORY, description: id, amountCents: a, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: d,
  ...(vat !== undefined ? { inputVatCents: vat } : {}),
})
const units = [unit('a', 'gewerbe'), unit('b', 'wohnung'), unit('c', 'wohnung')]
const tenancies = [ten('ta', 'a', true), ten('tb', 'b', false), ten('tc', 'c', false)]

function settle(costItems: unknown[], chain: StockPeriodInput, method = 'manual', co2Statements: unknown[] = []) {
  const src = { units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [] }
  // Der Schnappschuss von Hand wie im Prüfskript der Durchsicht; die Typen des Modells deckt er nicht ab.
  const s = { ...snapshotOf(src as never, 2025), heatingPlants: [plantOf(method)], co2Statements, stockChains: [{ plantId: 'hp', period: P.key, chain: [chain] }] }
  return computeSettlement(s as never)
}
const shop = (res: ReturnType<typeof computeSettlement>) => res.statements.find((x) => x.tenancyId === 'ta') ?? assert.fail('kein Laden')
const vatOf = (res: ReturnType<typeof computeSettlement>, id: string) => shop(res).rows.find((r) => r.costItemId === id || r.costItemId.startsWith(id))?.inputVatCents

const D1 = lief('d1', '2025-03-15', 3000, 357000, 8028.9, 0, 57000)
const D2 = lief('d2', '2025-10-10', 2000, 238000, 5352.6, 0, 38000)

test('M1 Vorrat: Lieferungen 3.570 € (570 €) und 2.380 € (380 €), aus dem Vorrat +793,34, im Vorrat −714,00: Kosten 2.062,67', () => {
  const res = settle([item('r1', 357000, 'd1', 57000), item('r2', 238000, 'd2', 38000)], vorrat(238000, 38000, [D1, D2]))
  // Anteile des Ladens: r1 1.190,00 (190,00), r2 793,34 (126,67), aus dem Vorrat 793,34 (126,67; Schlüssel der größten
  // Brennstoffposition), im Vorrat −714,00 (−114,00: 1.800 l der Lieferung vom 10.10. = 2.142,00 mit 342,00, je ein Drittel).
  assert.equal(vatOf(res, 'stock:hp:2025-01:in'), 12667)
  assert.equal(vatOf(res, 'stock:hp:2025-01:out'), -11400)
  const c = shop(res).charge ?? assert.fail('kein charge')
  // Brutto 2.062,68, darin Steuer 329,34; netto 1.733,34; 19 % darauf 329,33 (einmal gerundet); Kosten 2.062,67.
  assert.equal(shop(res).totalShareCents, 206268)
  assert.equal(c.netCents, 173334)
  assert.equal(c.outputVatCents, 32933)
  assert.equal(c.costsCents, 206267)
  assert.deepEqual(res.notices.filter((n) => n.code === 'vat.input-unknown'), [])
})

test('M1 Vorrat ohne Anfangsbestand, nur im Vorrat −714,00: Kosten 1.269,34', () => {
  const res = settle([item('r1', 357000, 'd1', 57000), item('r2', 238000, 'd2', 38000)], vorrat(0, undefined, [D1, D2]))
  // Brutto 1.190,00 + 793,34 − 714,00 = 1.269,34, Steuer 190,00 + 126,67 − 114,00 = 202,67; netto 1.066,67, 19 % = 202,67.
  assert.equal(vatOf(res, 'stock:hp:2025-01:out'), -11400)
  const c = shop(res).charge ?? assert.fail('kein charge')
  assert.equal(c.netCents, 106667)
  assert.equal(c.costsCents, 126934)
})

test('M1 Vorrat ohne Angabe zur Steuer einer Lieferung: Fehler vat.input-unknown statt still 0', () => {
  const res = settle([item('r1', 357000, 'd1', undefined), item('r2', 238000, 'd2', 38000)],
    vorrat(238000, 38000, [lief('d1', '2025-03-15', 3000, 357000, 8028.9, 0), D2]))
  // Der Endbestand stammt aus d2 (mit Steuer), aber r1 selbst nennt keine; dazu der Übertrag „aus dem Vorrat“ mit dem
  // Schlüssel von r1, dessen Steuer der Anfangsbestand trägt.
  assert.ok(res.notices.some((n) => n.code === 'vat.input-unknown'))
  // Anfangsbestand ohne Steuer: Der Übertrag hat keine bestimmbare Steuer.
  const ohne = settle([item('r1', 357000, 'd1', 57000), item('r2', 238000, 'd2', 38000)], vorrat(238000, undefined, [D1, D2]))
  const hits = ohne.notices.filter((n) => n.code === 'vat.input-unknown')
  assert.equal(hits.length, 1)
  assert.match(hits[0]?.text ?? '', /Vorrat/)
  assert.equal(vatOf(ohne, 'stock:hp:2025-01:in'), undefined)
})

test('M1 Vorrat ohne Mieter mit Umsatzsteuer: kein Hinweis, keine Steuer an den Zeilen', () => {
  const src = { units, tenancies: [ten('ta', 'a', false), ten('tb', 'b', false), ten('tc', 'c', false)], costItems: [item('r1', 357000, 'd1', undefined), item('r2', 238000, 'd2', undefined)], meters: [], readings: [], payments: [], closedSettlements: [] }
  const s = { ...snapshotOf(src as never, 2025), heatingPlants: [plantOf('manual')], co2Statements: [], stockChains: [{ plantId: 'hp', period: P.key, chain: [vorrat(238000, undefined, [lief('d1', '2025-03-15', 3000, 357000, 8028.9, 0), lief('d2', '2025-10-10', 2000, 238000, 5352.6, 0)])] }] }
  const res = computeSettlement(s as never)
  assert.deepEqual(res.notices.filter((n) => n.code.startsWith('vat.')), [])
  assert.ok(res.statements.every((st) => st.rows.every((r) => r.inputVatCents === undefined)))
})

const co2 = (over: Record<string, unknown>) => ({
  heatingPeriodId: 'h', plantId: 'hp', period: P.key, method: 'selfAfterService', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null,
  serviceKgPerM2: null, serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null,
  serviceUsersTotalApprox: false, serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null,
  serviceFuelNetCents: null, reliefs: [], ...over,
})
const MESS = (vat: number | undefined) => ({
  id: 'hz', period: P.key, category: HEATING_CATEGORY, description: 'Heizung laut Messdienst', amountCents: 575000, key: 'amounts',
  tenancyAmounts: { ta: 230000, tb: 172500, tc: 172500 }, heatingPlantId: 'hp', ...(vat !== undefined ? { inputVatCents: vat } : {}),
})
const OEL = { ...vorrat(190000, undefined, [lief('d1', '2025-03-15', 3000, null, 8028.9, 52549), lief('d2', '2025-10-10', 2500, null, 6690.75, 43791)]) }

test('M1 CO₂: Messdienst 5.750 € mit 918,07 € Steuer, CO₂-Abzug des Ladens −207,39 trägt Steuer im Verhältnis seiner Quelle', () => {
  const res = settle([MESS(91807)], OEL, 'service', [co2({})])
  const relief = shop(res).rows.find((r) => r.kind === 'co2Relief') ?? assert.fail('keine Abzugszeile')
  assert.equal(relief.shareCents, -20739)
  // Zeile des Ladens 2.300,00 mit 367,23 (918,07 × 2.300/5.750 = 367,228, Restcent); Abzug −207,39 × 367,23/2.300,00 = −33,11.
  assert.equal(vatOf(res, 'hz'), 36723)
  assert.equal(relief.inputVatCents, -3311)
  const c = shop(res).charge ?? assert.fail('kein charge')
  // Brutto 2.092,61, Steuer 334,12, netto 1.758,49, 19 % = 334,11; Kosten 2.092,60.
  assert.equal(c.netCents, 175849)
  assert.equal(c.costsCents, 209260)
})

test('M1 CO₂ ohne Angabe an der Quelle: Abzugszeile ohne bestimmbare Steuer sperrt (vat.input-unknown an der Anlage)', () => {
  const res = settle([MESS(undefined)], OEL, 'service', [co2({})])
  const hits = res.notices.filter((n) => n.code === 'vat.input-unknown')
  // Die Position selbst und die Abzugszeile.
  assert.ok(hits.some((n) => /CO₂/.test(n.text)), hits.map((n) => n.text).join('\n'))
})

test('M1 CO₂-Erstattung an einen Gewerbemieter mit Umsatzsteuer mindert das Entgelt samt Steuer (Stelle 55)', () => {
  const src = {
    units: [{ id: 'w', name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' }],
    tenancies: [{ ...ten('t', 'w', true), heatingModel: 'selfSupply' }],
    costItems: [{ id: 'gs', period: P.key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
  const refund = {
    id: 'e1', tenancyId: 't', supplierBilledAt: '2025-01-20', claimedAt: '2025-03-01', amountCents: 11900, settlePeriod: P.key, paidOutOn: null,
    billedFrom: '2025-01-01', billedTo: '2025-12-31', emissionsKg: null, co2CostCents: null, areaM2: null, ownAppliances: false, commercialUse: false,
    commercialMetered: false, nonResidential: false, restriction: 'none', halfSplitFrom: null, gridFeeCents: null, bioCostCents: null,
  }
  const res = computeSettlement({ ...snapshotOf(src as never, 2025), co2Refunds: [refund], settlementsSent: [] } as never)
  const st = res.statements.find((x) => x.tenancyId === 't') ?? assert.fail('kein Mieter')
  const row = st.rows.find((r) => r.kind === 'co2Refund') ?? assert.fail('keine Erstattung')
  // 119,00 brutto: darin 19,00 Umsatzsteuer (19/119); netto 100,00 weniger, Steuer darauf 19,00 weniger.
  assert.equal(row.inputVatCents, -1900)
  const c = st.charge ?? assert.fail('kein charge')
  // Grundsteuer 600,00 ohne Steuer, Erstattung −119,00 mit −19,00: netto 600,00 − 100,00 = 500,00; 19 % = 95,00.
  assert.equal(c.netCents, 50000)
  assert.equal(c.costsCents, 59500)
})

// S1 (Durchsicht Geld zu Teil 1): Einzelbeträge mit Steuer je Nutzer. Mieter mit Angabe tragen sie (höchstens ihr Anteil),
// den Rest der Steuer der Position teilen alle übrigen Empfänger nach Beträgen, der Vermieter eingeschlossen. Σ = Steuer der Position.
function mess(item: Record<string, unknown>, vatB = false) {
  const src = {
    units: [unit('a', 'gewerbe'), unit('b', vatB ? 'gewerbe' : 'wohnung'), unit('c', 'wohnung')],
    tenancies: [ten('ta', 'a', true), ten('tb', 'b', vatB), ten('tc', 'c', false)],
    costItems: [{ id: 'm', period: P.key, category: 'Heizung und Warmwasser', description: 'Messdienst', key: 'amounts', ...item }],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
  const res = computeSettlement(snapshotOf(src as never, 2025) as never)
  const vatOfT = (id: string) => res.statements.find((s) => s.tenancyId === id)?.rows.find((r) => r.costItemId === 'm')?.inputVatCents ?? 0
  const landlord = res.landlord.rows.filter((r) => r.costItemId === 'm').reduce((a, r) => a + (r.inputVatCents ?? 0), 0)
  return { res, ta: vatOfT('ta'), tb: vatOfT('tb'), tc: vatOfT('tc'), landlord }
}
const amounts = { ta: 48790, tb: 41210 }

test('S1 Messdienst: Position 900,00 mit 143,70, Laden-Angabe 77,90: der Rest 65,80 geht an die übrigen, Σ = 143,70', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 14370, tenancyAmountsVat: { ta: 7790 } })
  assert.equal(r.ta, 7790)
  assert.equal(r.ta + r.tb + r.tc + r.landlord, 14370)
  assert.deepEqual(r.res.notices.filter((n) => n.code.startsWith('vat.amounts')), [])
})

test('S1 Messdienst: Angabe 90,00 über 19/119 des Einzelbetrags (77,90): Warnung, der Rest geht an die übrigen', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 14370, tenancyAmountsVat: { ta: 9000 } })
  assert.equal(r.ta, 9000)
  assert.equal(r.tb, 5370)
  assert.equal(r.ta + r.tb + r.tc + r.landlord, 14370)
  const w = r.res.notices.find((n) => n.code === 'vat.amounts-vat-high') ?? assert.fail('keine Warnung')
  assert.equal(w.level, 'warning')
  assert.match(w.text, /90,00 €/)
  assert.match(w.text, /77,90 €/)
})

test('S1 Messdienst: Angaben über der Steuer der Position (77,90 bei 50,00) sperren mit Fehler', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 5000, tenancyAmountsVat: { ta: 7790 } })
  const e = r.res.notices.find((n) => n.code === 'vat.amounts-vat-exceeds') ?? assert.fail('kein Fehler')
  assert.equal(e.level, 'error')
  assert.match(e.text, /Messdienst/)
  assert.match(e.text, /77,90 €/)
  assert.match(e.text, /50,00 €/)
  assert.ok(CLOSE_BLOCKS.has('vat.amounts-vat-exceeds'))
})

test('S1 Messdienst: zwei Mieter mit Umsatzsteuer, nur der Laden mit Angabe 90,00: der zweite trägt den Rest 53,70', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 14370, tenancyAmountsVat: { ta: 9000 } }, true)
  assert.equal(r.ta, 9000)
  assert.equal(r.tb, 5370)
  assert.equal(r.ta + r.tb + r.tc + r.landlord, 14370)
})

test('S1 Messdienst: Rest beim Vermieter (Summe der Einzelbeträge unter der Rechnung) trägt seine Steuer', () => {
  const r = mess({ amountCents: 100000, tenancyAmounts: amounts, inputVatCents: 15966, tenancyAmountsVat: { ta: 7790 } })
  assert.equal(r.ta, 7790)
  assert.ok(r.landlord > 0)
  assert.equal(r.ta + r.tb + r.tc + r.landlord, 15966)
})

test('S1 Invariante: Einzelbeträge mit Angaben je Nutzer, Σ Steuer der Zeilen = Steuer der Position (Zufall, fester Startwert)', () => {
  let seed = 316
  const rnd = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let i = 0; i < 200; i++) {
    const a = 1 + Math.floor(rnd() * 100000)
    const b = 1 + Math.floor(rnd() * 100000)
    const rest = Math.floor(rnd() * 20000)
    const amount = a + b + rest
    const vat = Math.floor(amount * 19 / 119)
    // Wirklichkeitsnah: Die Angabe liegt zwischen dem, was die übrigen höchstens tragen können, und 19/119 des Einzelbetrags.
    const low = Math.max(0, vat - Math.floor((amount - a) * 19 / 119))
    const high = Math.min(vat, Math.round(a * 19 / 119))
    const own = low + Math.floor(rnd() * (high - low + 1))
    const r = mess({ amountCents: amount, tenancyAmounts: { ta: a, tb: b }, inputVatCents: vat, tenancyAmountsVat: { ta: own } }, rnd() < 0.5)
    assert.equal(r.ta, own, `Fall ${i}`)
    assert.equal(r.ta + r.tb + r.tc + r.landlord, vat, `Fall ${i}`)
  }
})

// Umbau nach S1-6e (Commit 6): Die Zeile des Vermieters zum CO₂-Topf und die Gegenzeile der Erstattung trugen keine Steuer;
// Σ Steuer über die Zeilen eines Topfs bzw. einer Erstattung ging nicht auf 0.
const rowsOf = (res: ReturnType<typeof computeSettlement>, id: string) =>
  [...res.statements.flatMap((s) => s.rows), ...res.landlord.rows].filter((r) => r.costItemId === id)

test('CO₂-Topf mit Steuer: die Zeile des Vermieters trägt die Steuer der Abzüge mit anderem Vorzeichen, Σ = 0', () => {
  const res = settle([MESS(91807)], OEL, 'service', [co2({})])
  const key = shop(res).rows.find((r) => r.kind === 'co2Relief')?.costItemId ?? assert.fail('keine Abzugszeile')
  const landlord = res.landlord.rows.find((r) => r.costItemId === key) ?? assert.fail('keine Zeile des Vermieters')
  // Jeder Abzug trägt Steuer im Verhältnis seiner Zeilen des Topfs (der Laden −33,11); der Vermieter die Summe mit anderem Vorzeichen.
  const reliefs = res.statements.flatMap((s) => s.rows).filter((r) => r.costItemId === key).reduce((a, r) => a + (r.inputVatCents ?? 0), 0)
  assert.ok(reliefs < -3311)
  assert.equal(landlord.inputVatCents, -reliefs)
  assert.equal(rowsOf(res, key).reduce((a, r) => a + (r.inputVatCents ?? 0), 0), 0)
})

test('CO₂-Erstattung mit Steuer: Gegenzeile beim Vermieter +19,00, Σ = 0', () => {
  const src = {
    units: [{ id: 'w', name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' }],
    tenancies: [{ ...ten('t', 'w', true), heatingModel: 'selfSupply' }],
    costItems: [{ id: 'gs', period: P.key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }],
    meters: [], readings: [], payments: [], closedSettlements: [],
  }
  const refund = {
    id: 'e1', tenancyId: 't', supplierBilledAt: '2025-01-20', claimedAt: '2025-03-01', amountCents: 11900, settlePeriod: P.key, paidOutOn: null,
    billedFrom: '2025-01-01', billedTo: '2025-12-31', emissionsKg: null, co2CostCents: null, areaM2: null, ownAppliances: false, commercialUse: false,
    commercialMetered: false, nonResidential: false, restriction: 'none', halfSplitFrom: null, gridFeeCents: null, bioCostCents: null,
  }
  const res = computeSettlement({ ...snapshotOf(src as never, 2025), co2Refunds: [refund], settlementsSent: [] } as never)
  const rows = rowsOf(res, 'co2refund:e1')
  assert.equal(res.landlord.rows.find((r) => r.costItemId === 'co2refund:e1')?.inputVatCents, 1900)
  assert.equal(rows.reduce((a, r) => a + (r.inputVatCents ?? 0), 0), 0)
})

// Umbau nach S1-6e (Commit 8, offener Punkt aus S1-6e): Was nach den Angaben je Nutzer von der Steuer der Position bleibt,
// tragen die übrigen nur bis zu ihren Anteilen. Bleibt darüber hinaus etwas (die übrigen tragen zu wenig oder nichts), ging
// es bisher still verloren, und Σ Steuer der Zeilen war kleiner als die der Position.
test('S1 Messdienst: Rest der Steuer, den die übrigen nicht tragen können, sperrt mit beziffertem Fehler', () => {
  // Position 900,00 mit 600,00 Steuer, Laden-Angabe 50,00: Rest 550,00, die Wohnung B trägt höchstens ihren Anteil 412,10.
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 60000, tenancyAmountsVat: { ta: 5000 } })
  const e = r.res.notices.find((n) => n.code === 'vat.amounts-vat-rest') ?? assert.fail('kein Fehler')
  assert.equal(e.level, 'error')
  assert.ok(CLOSE_BLOCKS.has('vat.amounts-vat-rest'))
  assert.match(e.text, /Messdienst/)
  assert.match(e.text, /137,90 €/)
  assert.match(e.text, /ta.*50,00 €/)
  // Nichts geht still an den Vermieter: Er trägt keine Steuer, die er nicht hat.
  assert.equal(r.landlord, 0)
})

test('S1 Messdienst: ohne übrige Empfänger (alles als Einzelbetrag des Ladens) sperrt der Rest ebenso', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: { ta: 90000 }, inputVatCents: 14370, tenancyAmountsVat: { ta: 1000 } })
  const e = r.res.notices.find((n) => n.code === 'vat.amounts-vat-rest') ?? assert.fail('kein Fehler')
  assert.match(e.text, /133,70 €/)
})

test('S1 Messdienst: Rest, den die übrigen tragen können, ergibt keinen Fehler', () => {
  const r = mess({ amountCents: 90000, tenancyAmounts: amounts, inputVatCents: 14370, tenancyAmountsVat: { ta: 7790 } })
  assert.deepEqual(r.res.notices.filter((n) => n.code === 'vat.amounts-vat-rest'), [])
})
