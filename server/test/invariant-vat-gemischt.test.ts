// Invarianten der Umsatzsteuer über gemischte Bestände (Integrationsdurchsicht Geld S1-10, S1): Zufallsbestände mit festem
// Startwert aus Gewerbe, Wohnungen, Stellplätzen (mit und ohne Fläche, mit Steuer), Einheiten ohne Art und Eigennutzung;
// Ein- und Auszug im Jahr, Ende der Option im Jahr (mit und ohne Grund), „Weiß ich nicht“ und „enthalten“, Hauswart des
// Mieters (#830, Tätigkeiten und Vergütung), Stellplatzmiete (#829), nicht vereinbarte Positionen (#258), alle Schlüssel
// ohne Zähler (Fläche, Einheiten, Personen, direkt, Anteile, Einzelbeträge), Gutschriften und offene Vorauszahlungen.
// invariant-vat.test.ts prüft dasselbe an Fall C allein; die schiefen Konstellationen findet nur die Mischung.
//
// I1 Σ Mieteranteile + Vermieteranteil = Gesamtkosten je Position. I2 (alle Stufen „zuzüglich“) costs − Σ Anteile −
// (Steuer − zugeordnete Vorsteuer) = 0. I3 Steuer je Zeile zwischen 0 und Anteil (Vorzeichen wie der Anteil); mit der Zeile
// des Vermieters ergibt sie genau die der Position. I4 Saldo = Soll − costs. Dazu `chargeInvariantProblems` und
// costs = netto + steuerfrei + Steuer.
//
// Bewusst nicht geprüft: `assignedInputVatCents` kann bei einer Summe der Anteile über 0 negativ sein. Das ist eine
// Gutschrift mit Steuer (Position mit negativem Betrag und negativer Steuer), die den Mieter mehr Vorsteuer kostet, als
// die übrigen Positionen ihm zuordnen; ihre Steuer ist richtig mit Vorzeichen verteilt (I3), die Summe darf das
// Vorzeichen wechseln. Netto, steuerfrei und Steuer bleiben bei einer Summe über 0 nie negativ.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { chargeInvariantProblems } from '../../shared/vat.ts'
import type { CaretakerTask, TenancyVatStep, UnitKind } from '../../shared/types.ts'
import { vatMonthsFor } from '../testing/vatCases.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 400)
const YEAR = 2025
const month = (m: number): string => `${YEAR}-${String(m).padStart(2, '0')}`

function mixedStock(seed: number): SnapshotSource {
  const rnd = makeRng(seed)
  const int = (n: number): number => Math.floor(rnd() * n)
  const pick = <T>(list: readonly T[]): T => {
    const i = int(list.length)
    return i < list.length ? list[i] as T : assert.fail('leere Auswahl')
  }
  const units: SnapshotUnit[] = Array.from({ length: 2 + int(4) }, (_, i) => {
    const kind = pick<UnitKind | null>(['gewerbe', 'gewerbe', 'wohnung', 'stellplatz', null])
    const selfUsed = rnd() < 0.1
    const areaM2 = kind === 'stellplatz' ? (rnd() < 0.5 ? 0 : 15) : 20 + int(100)
    return { id: `u${i}`, name: `u${i}`, areaM2, participates: !selfUsed, selfUsed, ...(kind ? { kind } : {}) }
  })
  const tenancies: SnapshotTenancy[] = []
  for (const u of units) {
    if (u.selfUsed || rnd() < 0.1) continue
    const start = rnd() < 0.3 ? `${month(1 + int(11))}-${pick(['01', '15'])}` : '2020-01-01'
    const end = rnd() < 0.25 ? `${month(Math.max(Number(start.slice(5, 7)), 1 + int(12)))}-28` : null
    const persons = 1 + int(3)
    const t: SnapshotTenancy = {
      id: `t${tenancies.length}`, unitId: u.id, tenantName: `t${tenancies.length}`, persons, personHistory: [{ from: start, persons }],
      start, end, prepayments: [{ from: '2020-01', monthlyCents: 1000 * int(30) }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
    }
    if ((u.kind === 'gewerbe' || u.kind === 'stellplatz') && rnd() < 0.8) {
      const from = rnd() < 0.5 ? '2020-01' : month(1 + int(12))
      const onTop = pick(['yes', 'yes', 'no', 'unknown'] as const)
      const steps: TenancyVatStep[] = [{ from, treatment: 'opted', onTop, amountsBasis: onTop === 'yes' ? 'net' : 'gross', optedAreaM2: rnd() < 0.2 ? Math.max(1, Math.floor(u.areaM2 / 2)) : null, endReason: null, consentOn: null }]
      // Ende der Option im Jahr, mit und ohne Grund.
      if (rnd() < 0.2) {
        const endFrom = month(Math.min(12, Number(from.slice(5)) + 1 + int(6)))
        if (endFrom > from) steps.push({ from: endFrom, treatment: 'exempt', onTop: 'no', amountsBasis: 'gross', optedAreaM2: null, endReason: pick(['contractEnd', 'usageLeft', null] as const), consentOn: null })
      }
      t.vat = steps
      t.vatMonths = vatMonthsFor(steps, '2020-01', `${YEAR + 1}-12`, { kind: u.kind })
      if (rnd() < 0.7) t.prepaymentInvoiced = [{ from: '2020-01', answer: pick(['yes', 'no'] as const) }]
    }
    if (rnd() < 0.25) t.caretakerTasks = [{ task: pick<CaretakerTask>(['Gebäudereinigung', 'Gartenpflege']), from: pick(['2020-01', month(4)]), ...(rnd() < 0.3 ? { until: month(9) } : {}) }]
    if (rnd() < 0.2) t.caretakerFees = [{ from: '2020-01', monthlyCents: 1000 * int(60) }]
    if (rnd() < 0.2) { t.parking = 'separate'; t.parkingRents = [{ from: '2020-01', monthlyCents: 3000 + int(5000) }] }
    tenancies.push(t)
  }
  const costItems: SnapshotCostItem[] = Array.from({ length: 1 + int(6) }, (_, i) => {
    const key = pick<SnapshotCostItem['key']>(['area', 'units', 'persons', 'direct', 'custom', 'amounts'])
    const amount = (rnd() < 0.15 ? -1 : 1) * (1 + int(400000))
    const category = pick(['Hauswart', 'Gebäudereinigung', 'Gartenpflege', 'Wasser/Abwasser', 'Grundsteuer', 'Allgemeinstrom'])
    const item: SnapshotCostItem = { id: `c${i}`, period: calendarPeriod(YEAR), category, description: `c${i}`, amountCents: amount, key }
    if (category === 'Grundsteuer') item.inputVatCents = 0
    else if (rnd() < 0.8) item.inputVatCents = Math.trunc(amount * rnd() * 0.19)
    if (key === 'direct') item.directUnitId = pick(units).id
    if (key === 'custom') item.customShares = Object.fromEntries(units.filter(() => rnd() < 0.7).map((u) => [u.id, Math.round(rnd() * 4000) / 100]))
    if (key === 'amounts') {
      let rest = Math.abs(amount)
      const amounts: Record<string, number> = {}
      for (const t of tenancies) if (rnd() < 0.7) { const v = int(Math.max(1, Math.floor(rest / 2))); amounts[t.id] = Math.sign(amount) * v; rest -= v }
      item.tenancyAmounts = amounts
    }
    if (rnd() < 0.2 && tenancies.length > 0) item.notAgreedTenancyIds = [pick(tenancies).id]
    if ((category === 'Gebäudereinigung' || category === 'Gartenpflege') && rnd() < 0.6) item.doneByCaretaker = true
    return item
  })
  // Vorauszahlungen teils offen, teils mit Monat laut Verwendungszweck.
  const payments: SnapshotPayment[] = tenancies.flatMap((t) => Array.from({ length: 12 }, (_, i) => i + 1).filter(() => rnd() < 0.8).map((m) => ({
    id: `p${t.id}-${m}`, tenancyId: t.id, date: `${month(m)}-0${1 + int(8)}`, amountCents: int(100) < 80 ? 60000 + int(30000) : int(50000), kind: 'rent' as const,
    ...(rnd() < 0.3 ? { designatedMonth: month(m) } : {}),
  })))
  return { units, tenancies, costItems, meters: [], readings: [], payments, closedSettlements: [] }
}

test('I1 bis I4 und chargeInvariantProblems über gemischte Bestände mit Umsatzsteuer', () => {
  let withCharge = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const source = mixedStock(seed)
    const s = computeSettlement(snapshotOf(source, YEAR))
    const where = `Startwert ${seed}`
    for (const c of source.costItems) {
      const rows = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === c.id))
      const landlordRows = s.landlord.rows.filter((r) => r.costItemId === c.id)
      // I1
      assert.equal([...rows, ...landlordRows].reduce((a, r) => a + r.shareCents, 0), c.amountCents, `${where}: I1 ${c.id}`)
      // I3
      for (const r of rows) {
        const v = r.inputVatCents ?? 0
        assert.ok(r.shareCents >= 0 ? v >= 0 && v <= r.shareCents : v <= 0 && v >= r.shareCents, `${where}: I3 Zeile ${c.id}: Anteil ${r.shareCents}, Steuer ${v}`)
      }
      if (c.inputVatCents !== undefined) {
        assert.equal([...rows, ...landlordRows].reduce((a, r) => a + (r.inputVatCents ?? 0), 0), c.inputVatCents, `${where}: I3 Summe mit Vermieter ${c.id}`)
      }
    }
    for (const st of s.statements) {
      // I4
      assert.equal(st.balanceCents, st.prepaymentCents - (st.charge?.costsCents ?? st.totalShareCents), `${where}: I4 ${st.tenancyId}`)
      const c = st.charge
      if (!c) continue
      withCharge++
      assert.deepEqual(chargeInvariantProblems({ ...st, charge: c }), [], `${where}: charge ${st.tenancyId}`)
      assert.equal(c.costsCents, c.netCents + c.exemptCents + c.outputVatCents, `${where}: Teile ${st.tenancyId}`)
      const t = source.tenancies.find((x) => x.id === st.tenancyId) ?? assert.fail(`${where}: Mietverhältnis ${st.tenancyId} fehlt`)
      // I2
      if ((t.vat ?? []).every((x) => x.onTop !== 'no' && x.onTop !== 'unknown')) {
        assert.equal(c.costsCents - st.totalShareCents - (c.outputVatCents - c.assignedInputVatCents), 0, `${where}: I2 ${st.tenancyId}`)
      }
      if (st.totalShareCents >= 0) for (const k of ['netCents', 'exemptCents', 'outputVatCents'] as const) assert.ok(c[k] >= 0, `${where}: ${k} negativ bei ${st.tenancyId}`)
    }
  }
  assert.ok(withCharge > 200, `zu wenige Mieter mit Umsatzsteuer: ${withCharge}`)
})
