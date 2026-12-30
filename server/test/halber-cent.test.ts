// Der halbe Cent (#1432): Ein Betrag, der mit einem schon geteilten Bruch gerechnet ist, liegt als Gleitkommazahl manchmal
// knapp unter dem halben Cent und fiel dann auf den Cent darunter. Sollwerte von Hand; in der Reihe rechnet BigInt genau.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReport } from '../src/calc.ts'
import { plantFuel, type FuelDeliveryInput } from '../src/fuel.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { BRANCH_STOCKS, settleAll } from '../testing/branchStocks.ts'
import { compareCases } from '../testing/kernelStocks.ts'
import { roundShare } from '../../shared/numbers.ts'
import { operatingPowerShare } from '../../shared/operatingPower.ts'
import { CALENDAR_RULES, calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { onlyVersion } from '../../shared/law/register.ts'
import { splitCharge } from '../../shared/vat.ts'
import type { MonthVat } from '../../shared/types.ts'

const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const cheap = unit('a', { localRents: [{ from: '2010-01', monthlyCents: 200000, source: 'Mietspiegel Musterstadt', sourceDate: '2024-04-01' }] })
const tenancy = (over: Partial<SnapshotTenancy>): SnapshotTenancy => ({
  id: 'A', unitId: 'a', tenantName: 'A', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const item = (over: Partial<SnapshotCostItem>): SnapshotCostItem => ({ id: 'k', period: calendarPeriod(2025), category: 'Nicht umlagefähig', description: 'k', amountCents: 100000, key: 'area', ...over })
const tax = (units: SnapshotUnit[], tenancies: SnapshotTenancy[], costItems: SnapshotCostItem[], year = 2025, bought?: string) => taxReport({
  ...snapshotOf({ units, tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [] }, year), ...(bought ? { ownership: { from: bought } } : {}),
})

test('Kauf im Monat: Jeder Bestandteil der Miete zählt im angebrochenen Monat kaufmännisch gerundet', () => {
  // 467,65 € im Monat, Kauf am 10.04.2025: April 21 von 30 Tagen, 467,65 € × 21 / 30 = 327,355 € → 327,36 €. Dazu acht volle
  // Monate, 8 × 467,65 € = 3.741,20 €, zusammen 4.068,56 €.
  const steps = [{ from: '2020-01', monthlyCents: 46765 }]
  const of = (over: Partial<SnapshotTenancy>, own: SnapshotUnit = cheap) => {
    const report = tax([own], [tenancy(over)], [], 2025, '2025-04-10')
    return report.cheapRent?.units[0]?.tenancies[0] ?? assert.fail('keine Prüfung der verbilligten Vermietung')
  }
  assert.equal(of({ baseRents: steps }).baseRentCents, 406856)
  assert.equal(of({ parking: 'separate', parkingRents: steps }).parkingRentCents, 406856)
  assert.equal(of({ costModel: 'flatRate', flatRates: steps }).entgeltCents, 406856)
  // Die Umlagen aus dem Soll: ein Zeitraum ohne Abrechnung des Kalenderjahres
  const soll = (over: Partial<SnapshotTenancy>): number => of(over, { ...cheap, participates: false }).chargesCents
  assert.equal(soll({ prepayments: steps }), 406856)
  assert.equal(soll({ prepayments: steps, heatingPrepayments: steps }), 2 * 406856)
})

test('Eigennutzung einen Teil des Schaltjahres: die Direktzuordnung wird kaufmännisch geteilt', () => {
  // 16,47 € direkt für eine Wohnung, die 13 von 366 Tagen selbstgenutzt ist: 1647 × 13 / 366 = 58,5 Cent → 59 Cent.
  const flat = unit('a', { selfUsed: true, participates: false, usageChanges: [{ from: '2024-01-14', usage: 'vermietet' }] })
  const r = tax([flat], [], [item({ period: calendarPeriod(2024), amountCents: 1647, key: 'direct', directUnitId: 'a' })], 2024)
  assert.equal(r.expenses.items.find((x) => x.costItemId === 'k')?.privateCents, 59)
})

test('Unentgeltlicher Teil: Die Quote ist ein Bruch, der halbe Cent wird aufgerundet', () => {
  // Ortsüblich 2.000,00 €, Miete 140,00 €: 7 %, unentgeltlich 93 %. Direkt zugeordnet 2,50 €: 250 × 93 / 100 = 232,5 → 2,33 €.
  // Dazu jede Rechnung bis 100 €, bei der genau ein halber Cent herauskommt (ungerade Vielfache von 50 Cent).
  for (let cents = 50; cents <= 10000; cents += 100) {
    const r = tax([cheap], [tenancy({ baseRents: [{ from: '2020-01', monthlyCents: 14000 }] })], [item({ amountCents: cents, key: 'direct', directUnitId: 'a' })])
    assert.equal(r.expenses.items[0]?.gratuitousCents, (cents * 93 + 50) / 100, `${cents} Cent`)
  }
})

test('Brennstoff und Betriebsstrom: Anteile einer Rechnung werden kaufmännisch gerundet', () => {
  // Rechnung vom 29.12.2024 bis 07.01.2025 (10 Tage), 0,45 €, ganz nach Tagen (fester Preis): 7 von 10 Tagen in 2025, 45 × 7 / 10
  // = 31,5 Cent → 32 Cent.
  const h = calendarYearPeriod(2025)
  const delivery: FuelDeliveryInput = {
    id: 'd', label: 'Gas', invoiceFrom: '2024-12-29', invoiceTo: '2025-01-07', deliveredAt: null, amountCents: 45, fixedCents: 45, sharePermille: null, emissionsKg: null,
    co2CostCents: null, estimated: false, usedByService: true, parts: [],
  }
  const fuel = plantFuel({
    h, rules: CALENDAR_RULES, ctx: { table: onlyVersion(hkvDegreeDays).value, local: new Map(), readings: null }, method: 'manual', deliveries: [delivery],
    items: [{ id: 'i', fuelDeliveryId: 'd', amountCents: 45, period: '2025-01' }], closed: new Set(), frozen: [],
  } as unknown as Parameters<typeof plantFuel>[0])
  assert.equal(fuel?.lines[0]?.inPeriodCents, 32)
  // 4,00 € Strom, 87 von 2.400 kWh für die Heizung: 400 × 87 / 2400 = 14,5 Cent → 15 Cent.
  const power = operatingPowerShare({ billCents: 400, billKwh: 2400, measuredKwh: 87, devices: null, heatingDays: null } as unknown as Parameters<typeof operatingPowerShare>[0])
  assert.equal('cents' in power ? power.cents : power.error, 15)
})

test('Umsatzsteuer: Der steuerpflichtige Teil nach Monaten wird kaufmännisch gerundet', () => {
  // Zwölf Monate, k davon steuerpflichtig: Betrag × k / 12. Jeder Betrag bis 30 €, bei dem ein halber Cent herauskommt.
  const month = (i: number, taxable: boolean): MonthVat => ({ month: `2025-${String(i + 1).padStart(2, '0')}`, taxable, rate: taxable ? 19 : 0, share: 1, onTop: 'no', fallback: null, wouldBeRate: 19 } as MonthVat)
  for (let k = 1; k < 12; k++) for (let cents = 1; cents <= 3000; cents++) {
    if ((cents * k * 2) % 12 !== 0 || ((cents * k * 2) / 12) % 2 !== 1) continue
    const r = splitCharge([{ shareCents: cents, inputVatCents: 0 }], Array.from({ length: 12 }, (_, i) => ({ weight: 1, vat: month(i, i < k) })))
    assert.equal(cents - r.exemptCents, (cents * k + 6) / 12, `${cents} Cent, ${k} Monate`)
  }
})

test('Der gerundete Anteil: genau der halbe Cent geht hinauf, knapp darunter bleibt darunter, Gutschriften spiegelbildlich', () => {
  let halves = 0
  for (let of = 2; of <= 400; of++) for (let part = 1; part < of; part++) for (const cents of [1, 45, 75, 1647, 46765, 99999, 1234567, 98765431]) {
    const twice = BigInt(cents) * BigInt(part) * 2n
    const exact = Number((twice + BigInt(of)) / (2n * BigInt(of)))
    if (twice % BigInt(of) === 0n && (twice / BigInt(of)) % 2n === 1n) halves++
    // Der dritte Weg ist der unentgeltliche Teil: Gekürzt wird nur, wenn er über der Hälfte liegt.
    for (const x of [cents * (part / of), (cents * part) / of, ...(2 * part > of ? [cents * (1 - (of - part) / of)] : [])]) {
      assert.equal(roundShare(x), exact, `${cents} × ${part}/${of}`)
      assert.equal(roundShare(-x), -exact + 0, `−${cents} × ${part}/${of}`)
    }
  }
  assert.ok(halves > 4000, `${halves}`)
  assert.equal(roundShare(0.4999999), 0)
  assert.equal(roundShare(12345678.4999999), 12345678)
  assert.ok(Object.is(roundShare(-0.2), 0))
})

test('Etagenheizung: Anteil des Vermieters und der Mieter an den CO₂-Kosten ergeben zusammen genau die CO₂-Kosten', () => {
  // 323,42 € CO₂-Kosten, Vermieter 30 %. Wohnung 2: 112,65 € × 30 % = 33,795 € und × 70 % = 78,855 €, beide auf einem halben Cent. Der
  // gebuchte Abzug ist 33,80 €, also bleiben dem Mieter 78,85 €, nicht 78,86 €.
  const stock = BRANCH_STOCKS['Etagenheizungen auf Vertrag des Vermieters']
  if (!stock) assert.fail('Bestand fehlt')
  let checked = 0
  for (let i = 0; i < 40; i++) for (const r of settleAll(stock(i).source)) {
    if (!('settlement' in r) || !r.settlement) continue
    for (const h of r.settlement.heating ?? []) {
      if (!h.co2?.booked) continue
      const sum = h.co2.tenants.reduce((a, t) => a + t.landlordCents + (t.tenantCents ?? 0), 0)
      if (Math.abs(sum - (h.co2.totalCents ?? 0)) > 3) continue // ein Teil fällt auf Leerstand oder Eigennutzung
      checked++
      assert.equal(sum, h.co2.totalCents, `Bestand ${i}`)
      if (i === 2) assert.deepEqual(h.co2.tenants.map((t) => [t.landlordCents, t.tenantCents]), [[6323, 14754], [3380, 7885]])
    }
  }
  assert.ok(checked > 20, `${checked}`)
})

test('Etagenheizung mit Leerstand: Die Mieter einer Wohnung tragen mit dem Vermieter genau den gerundeten Teil der CO₂-Kosten, der auf sie entfällt', () => {
  // Der Abzug auf dem Blatt nennt „CO₂-Kosten der Wohnung × Satz“ und „× Heizkosten des Mieters ÷ Heizkosten der Wohnung“; daraus der genaue Teil.
  const euro = (text: unknown): number[] => [...String(text).matchAll(/([\d.]+,\d+) €/g)].map((m) => Number((m[1] ?? '').replaceAll('.', '').replace(',', '.')))
  const stock = BRANCH_STOCKS['Etagenheizungen auf Vertrag des Vermieters'] ?? assert.fail('Bestand fehlt')
  let up = 0
  for (let i = 0; i < 60; i++) {
    const { source } = stock(i)
    for (const { settlement } of settleAll(source)) for (const h of settlement?.heating ?? []) {
      if (!h.co2?.booked) continue
      const exactOf = (tenancyId: string): number => {
        const steps = settlement.statements.filter((s) => s.tenancyId === tenancyId).flatMap((s) => s.rows).find((r) => r.kind === 'co2Relief')?.steps ?? []
        const [costs, share] = [euro(steps[0]?.value), euro(steps[1]?.value)]
        return ((costs[0] ?? NaN) * 100 * (share[1] ?? NaN)) / (share[2] ?? NaN)
      }
      for (const u of source.units) {
        const flat = h.co2.tenants.filter((t) => source.tenancies.find((x) => x.id === t.tenancyId)?.unitId === u.id)
        const exact: number = flat.reduce((a, t) => a + exactOf(t.tenancyId), 0)
        const cents = flat.reduce((a, t) => a + t.landlordCents + (t.tenantCents ?? 0), 0)
        if (flat.length === 0 || Number.isNaN(exact)) continue
        if (exact % 1 > 0.5 && exact % 1 < 0.99) up++
        assert.ok(Math.abs(cents - exact) < 0.501, `Bestand ${i}, ${u.id}: ${cents} statt ${exact}`)
      }
    }
  }
  assert.ok(up > 3, `aufgerundet nur ${up}`)
})

test('Etagenheizung ohne vollständige CO₂-Angaben: Der genannte Anteil der Mieter ist kaufmännisch gerundet', () => {
  // Bei einer Wohnung fehlen die CO₂-Angaben, deshalb bucht Mietfuchs keinen Abzug. Vermieter 30 %, Wohnung 1 mit 204,85 € CO₂-Kosten:
  // 204,85 € × 70 % = 143,395 € → 143,40 €. Als Gleitkommazahl liegt das knapp unter dem halben Cent.
  const { source } = (BRANCH_STOCKS['Etagenheizungen auf Vertrag des Vermieters'] ?? assert.fail('Bestand fehlt'))(2)
  const fuelDeliveries = (source.fuelDeliveries ?? []).map((d) => (d.unitId === 'w0' ? { ...d, co2CostCents: 20485, emissionsKg: Math.round((d.emissionsKg ?? 0) * 1.5) } : d.unitId === 'w2' ? { ...d, emissionsKg: null, co2CostCents: null } : d))
  const co2 = settleAll({ ...source, fuelDeliveries }).flatMap((x) => x.settlement?.heating ?? [])[0]?.co2
  assert.deepEqual([co2?.booked, co2?.landlordPermille, co2?.tenants.find((t) => t.tenancyId === 't0')?.tenantCents], [false, 300, 14340])
})

test('Etagenheizung mit hälftiger Teilung nach § 5a: Der Mieteranteil passt zum gebuchten Abzug (#1455)', () => {
  // Zwei Wohnungen mit Heizung nach § 43 GModG im Jahr 2028: Vermieter 50 % der CO₂-Kosten jeder Wohnung, nach der Stufentabelle wären es 60 %. Wohnung 1:
  // 288,71 €, gebucht 144,36 €, also bleiben 144,35 €; genannt waren 288,71 € × 40 % = 115,48 €.
  const stock = compareCases(104).find((x) => x.label === 'Etagenheizungen auf Vertrag des Vermieters')?.stock ?? assert.fail('Bestand fehlt')
  const r = settleAll(stock as unknown as Parameters<typeof settleAll>[0]).flatMap((x) => (x.label.includes('2028') ? x.settlement.heating ?? [] : []))[0]?.co2
  assert.deepEqual([r?.totalCents, r?.tenants.map((t) => [t.landlordCents, t.tenantCents])], [55816, [[14436, 14435], [13472, 13473]]])
})

test('Umsatzsteuer: Zugeordnete Vorsteuer genau auf dem halben Cent wird aufgerundet, auch wenn der Anteil der Monate ein Bruch ist', () => {
  // Sieben von zehn Monaten steuerpflichtig, 45 Cent Vorsteuer in den Kosten: 45 × 7 / 10 = 31,5 → 32 Cent. Als Gleitkommazahl sind es 31,499….
  const month = (taxable: boolean): { weight: number; vat: MonthVat } => ({ weight: 1, vat: { taxable, rate: 19, onTop: 'yes', share: 1 } as MonthVat })
  assert.equal(splitCharge([{ shareCents: 1000, inputVatCents: 45 }], Array.from({ length: 10 }, (_, i) => month(i < 7))).assignedInputVatCents, 32)
})

test('CO₂-Abzug der Mieter genau auf dem halben Cent: Er wird aufgerundet, zugunsten der Mieter', () => {
  // Etagenheizung, 45 kg CO₂ je m²: Der Vermieter trägt 70 %. 204,85 € CO₂-Kosten × 70 % = 143,395 € → 143,40 € Abzug. Als Gleitkommazahl sind es
  // 143,39499…, abgezogen waren 143,39 €.
  const { source } = (BRANCH_STOCKS['Etagenheizungen auf Vertrag des Vermieters'] ?? assert.fail('Bestand fehlt'))(2)
  const area = (unitId: string | null | undefined): number => source.units.find((u) => u.id === unitId)?.areaM2 ?? 0
  const s = { ...source, costItems: source.costItems.filter((c) => c.id !== 'gas-w1'),
    fuelDeliveries: (source.fuelDeliveries ?? []).filter((d) => d.unitId !== 'w1').map((d) => ({ ...d, co2CostCents: d.unitId === 'w0' ? 20485 : 0, emissionsKg: 45 * area(d.unitId) })) }
  const settled = settleAll(s).find((x) => x.settlement?.heating?.[0]?.co2)
  const co2 = settled?.settlement?.heating?.[0]?.co2
  assert.deepEqual([co2?.landlordPermille, co2?.landlordCents, co2?.tenants.find((t) => t.tenancyId === 't0')], [700, 14340, { tenancyId: 't0', landlordCents: 14340, tenantCents: 6145, approximated: false }])
  assert.equal(settled?.settlement?.statements.find((x) => x.tenancyId === 't0')?.rows.find((r) => r.kind === 'co2Relief')?.shareCents, -14340)
})

test('Zentrale Heizung: Anteil des Vermieters und der Mieter an den CO₂-Kosten ergeben zusammen genau die CO₂-Kosten (#1460)', () => {
  // 299,14 € CO₂-Kosten nach den Heizkosten 1.133,63 €, 885,67 €, 687,80 € und 1.200,89 €, Vermieter 10 %, gebucht 8,68 + 6,78 + 5,26 + 9,19 = 29,91 €.
  // Den Mietern bleiben 269,23 €. Genau sind es 78,097, 61,015, 47,383 und 82,731 € (90 %); abgerundet 269,21 €, die zwei fehlenden Cent gehen an die
  // größten Reste: 78,10 €, 61,02 €, 47,38 €, 82,73 €. Jeder für sich gerundet, ergäben sie 269,22 €.
  const stock = BRANCH_STOCKS['eigene Heizkostenabrechnung'] ?? assert.fail('Bestand fehlt')
  let checked = 0
  for (let i = 0; i < 40; i++) for (const { settlement } of settleAll(stock(i).source)) for (const h of settlement?.heating ?? []) {
    if (!h.co2?.booked || h.co2.totalCents === null) continue
    const sum = h.co2.tenants.reduce((a, t) => a + t.landlordCents + (t.tenantCents ?? 0), 0)
    if (Math.abs(sum - h.co2.totalCents) > 3) continue // ein Teil fällt auf Leerstand oder Eigennutzung
    checked++
    assert.equal(sum, h.co2.totalCents, `Bestand ${i}`)
    if (i === 1) assert.deepEqual(h.co2.tenants.map((t) => [t.landlordCents, t.tenantCents]), [[868, 7810], [678, 6102], [526, 4738], [919, 8273]])
  }
  assert.ok(checked > 10, `${checked}`)
})
