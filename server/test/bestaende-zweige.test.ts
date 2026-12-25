// Die Zufallsbestände aus server/testing/branchStocks.ts (#1340) erreichen die Zweige, für die sie gebaut sind: eigene
// Heizkostenabrechnung je Art der Anlage, hälftige Teilung nach § 5a CO2KostAufG, Vorwegabzug für Gewerbe, die Abrechnung
// nur über Heizkosten nach einem Auszug vor dem Abrechnungszeitraum, und die Kürzung bei verbilligter Vermietung mit Kauf
// oder Verkauf im Jahr. Geprüft wird hier nicht das Ergebnis (das tun die Handrechnungen und der Vergleich alt gegen
// neu, #1339), sondern dass der Zweig wirklich läuft und jede Position aufgeht. Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rentLedger, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'
import { dayByDay, eachDay, supports } from '../testing/dayByDay.ts'
import { commercialStock, halfSplitStock, heatingPeriodStock, ownershipStock, selfHeatingStock, settleAll, vatStock, BRANCH_STOCK_TODAY, BRANCH_STOCKS, OWNERSHIP_KINDS, SELF_HEATING_KINDS, type BranchStock, type Settled } from '../testing/branchStocks.ts'

const SEEDS = Number(process.env.INV_TO ?? 36)

// Was für jede Abrechnung jedes Bestands gilt: Jede Position geht auf, und jede Abrechnung ist die Summe ihrer Zeilen.
function sound(all: readonly Settled[], where: string): void {
  for (const { label, settlement, traces } of all) {
    for (const t of traces) assert.equal(t.lines.reduce((a, l) => a + l.cents, 0), t.amountCents, `${where}, ${label}: Position ${t.costItemId} geht nicht auf`)
    for (const st of settlement.statements) assert.equal(st.rows.reduce((a, r) => a + r.shareCents, 0), st.totalShareCents, `${where}, ${label}: Abrechnung ${st.tenancyId} ist nicht die Summe ihrer Zeilen`)
  }
}

test('Eigene Heizkostenabrechnung: jede Art der Anlage wird nach der Heizkostenverordnung verteilt', () => {
  const reached = new Map<string, number>()
  const seen = { interim: 0, noInterim: 0, vacancy: 0, selfUse: 0, flatRate: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, kind, year } = selfHeatingStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed} (${kind})`)
    const [{ settlement, traces, snapshot } = assert.fail('keine Abrechnung')] = all
    const own = traces.filter((t) => snapshot.costItems.find((c) => c.id === t.costItemId)?.key === 'heatingSystem')
    assert.ok(own.length > 0, `Startwert ${seed}: keine Position der eigenen Heizkostenabrechnung`)
    const errors = settlement.notices.filter((n) => n.level === 'error').map((n) => `${n.code}: ${n.text}`)
    assert.deepEqual(errors, [], `Startwert ${seed} (${kind}): Der Bestand ist nicht verteilbar`)
    assert.ok(own.every((t) => !t.forced), `Startwert ${seed} (${kind}): Heizpositionen nicht verteilt`)
    assert.ok((settlement.heating ?? []).some((h) => h.self), `Startwert ${seed} (${kind}): kein Ausweis der eigenen Heizkostenabrechnung`)
    reached.set(kind, (reached.get(kind) ?? 0) + 1)
    const reasons = new Set(settlement.landlord.rows.flatMap((r) => (r.landlordParts ?? []).filter((p) => p.cents !== 0).map((p) => p.reason)))
    if (source.readings.some((r) => r.meterId === 'wz-c' && r.date > `${year}-01-01` && r.date < `${year}-12-31`)) seen.interim++
    else seen.noInterim++
    if (reasons.has('vacancy')) seen.vacancy++
    if (reasons.has('selfUse')) seen.selfUse++
    if (reasons.has('flatRate')) seen.flatRate++
  }
  for (const kind of SELF_HEATING_KINDS) assert.ok((reached.get(kind) ?? 0) > 0, `${kind} kommt nicht vor: ${JSON.stringify([...reached])}`)
  assert.ok(Object.values(seen).every((n) => n > 0), `Mieterwechsel mit und ohne Zwischenablesung, Leerstand, Eigennutzung, Pauschale: ${JSON.stringify(seen)}`)
})

test('Hälftige Teilung nach § 5a CO2KostAufG: Die Entlastung steht in den Abrechnungen der Mieter', () => {
  let [relief, change] = [0, 0]
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source } = halfSplitStock(seed)
    const all = settleAll(source, { from: 2026, to: 2028 })
    sound(all, `Startwert ${seed}`)
    const rows = all.flatMap((a) => a.settlement.statements.flatMap((s) => s.rows.filter((r) => r.kind === 'gmodgRelief')))
    assert.ok(rows.every((r) => r.shareCents <= 0), `Startwert ${seed}: Eine Entlastung belastet`)
    relief += rows.filter((r) => r.shareCents < 0).length
    if (source.tenancies.length > 3) change++
  }
  assert.ok(relief > SEEDS && change > 0, `Zeilen der Entlastung ${relief}, Bestände mit Mieterwechsel ${change}`)
})

test('Vorwegabzug für Gewerbe: Gewerbe trägt den Abzug, die Wohnungen den Rest', () => {
  const sides = { commercial: 0, rest: 0, both: 0 }
  let [amount, percent] = [0, 0]
  const checked = { persons: 0, other: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = commercialStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    for (const row of all.flatMap((a) => a.settlement.statements.flatMap((s) => s.rows))) if (row.commercialShare) sides[row.commercialShare.side]++
    // Gegenprobe mit dem unabhängigen Rechner, auch wo eine Einheit im Jahr zum Gewerbe wird (Personentage je Seite).
    const [{ snapshot, traces } = assert.fail('keine Abrechnung')] = all
    for (const item of snapshot.costItems) {
      if (!item.commercialShare || !supports(snapshot, item)) continue
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      if (own.kind !== 'shares') { assert.ok(trace.forced, `Startwert ${seed}, ${item.id}: Der Rechner findet keine Basis, der Kern verteilt`); continue }
      checked[item.key === 'persons' ? 'persons' : 'other']++
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, Position ${item.id} (${item.key}, ${JSON.stringify(item.commercialShare)}): ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct\n${JSON.stringify([...own.exact])}\n${JSON.stringify(trace.lines.map((l) => [l.recipient, l.exact]))}\n${JSON.stringify(snapshot.units)}\n${JSON.stringify(snapshot.tenancies.map((t) => [t.id, t.unitId, t.start, t.end, t.persons]))}`)
      }
    }
    for (const c of source.costItems) { if (c.commercialShare?.mode === 'amount') amount++; if (c.commercialShare?.mode === 'percent') percent++ }
  }
  assert.ok(sides.commercial > 0 && sides.rest > 0 && sides.both > 0 && amount > 0 && percent > 0, `Seiten ${JSON.stringify(sides)}, fester Betrag ${amount}, Prozent ${percent}`)
  assert.ok(checked.persons > SEEDS / 3 && checked.other > SEEDS / 3, `mit dem Rechner verglichen: ${JSON.stringify(checked)}`)
})

test('Abweichende Heizperiode: Wer vor dem Abrechnungszeitraum auszieht, bekommt eine Abrechnung nur über seine Heizkosten', () => {
  const seen = { own: 0, separate: 0, heatingOnly: 0, heatingSettlements: 0, movedOutInHeatingSettlement: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, way } = heatingPeriodStock(seed)
    const all = settleAll(source)
    sound(all, `Startwert ${seed}`)
    seen[way]++
    const movedOut = source.tenancies[0]?.id ?? assert.fail('kein Mietverhältnis')
    for (const a of all) {
      seen.heatingOnly += a.settlement.statements.filter((s) => s.heatingOnly).length
      if (!a.label.startsWith('Heizung')) continue
      seen.heatingSettlements++
      if (a.settlement.statements.some((s) => s.tenancyId === movedOut && s.totalShareCents !== 0)) seen.movedOutInHeatingSettlement++
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen))
})

test('Kauf und Verkauf mit verbilligter Vermietung: Die Anlage V kürzt, und jede Abrechnung geht auf', () => {
  const cut = new Map<string, number>()
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, kind } = ownershipStock(seed)
    sound(settleAll(source), `Startwert ${seed} (${kind})`)
    for (const year of [2024, 2025, 2026, 2027, 2028]) {
      const report = taxReportFor(source, TAX_STOCK_PROPERTY, year)
      for (const item of report.expenses.items) assert.equal(item.privateCents + (item.gratuitousCents ?? 0) + (item.deferredCents ?? 0) + item.deductibleCents, item.amountCents, `Startwert ${seed}, ${year}: Zeile ${item.costItemId} der Werbungskosten geht nicht auf`)
      if (report.expenses.items.some((i) => (i.gratuitousCents ?? 0) !== 0)) cut.set(kind, (cut.get(kind) ?? 0) + 1)
    }
  }
  for (const kind of OWNERSHIP_KINDS) assert.ok((cut.get(kind) ?? 0) > 0, `${kind}: keine gekürzte Zeile: ${JSON.stringify([...cut])}`)
})

// Umsatzsteuer auf die Miete je Monat, eigens gerechnet: Der Regelsatz ist 19 % (§ 12 Abs. 1 UStG). Bemessungsgrundlage ist
// das Entgelt (§ 10 Abs. 1 UStG): Bei „zuzüglich Umsatzsteuer“ kommt die Steuer zur Rate hinzu (Rate × 19 %), sonst steckt
// sie in der Rate (Rate × 19/119, UStAE 10.1 Abs. 3). Je Bestandteil und Monat kaufmännisch auf den Cent, im angebrochenen
// Monat von der Rate nach Kalendertagen (docs/entwicklung/verteilung.md, „Die Monatsregel“).
test('Umsatzsteuer auf die Miete: Die Steuer im Soll jedes Monats ist 19 % der Rate, hinzu oder darin, auf den Cent gerundet', () => {
  const seen = { onTop: 0, included: 0, partialMonth: 0, months: 0, roundsUp: 0 }
  const rateIn = (steps: readonly { from: string, monthlyCents: number }[], month: string): number => steps.reduce((a, x) => (x.from <= month ? x.monthlyCents : a), 0)
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = vatStock(seed)
    const period = calendarYearPeriod(year)
    const ledger = rentLedger(snapshotFor(source, TAX_STOCK_PROPERTY, period), { asOf: BRANCH_STOCK_TODAY })
    for (const t of source.tenancies) {
      const step = t.vat?.[0]
      if (!step) continue
      const row = ledger.rows.find((r) => r.tenancyId === t.id) ?? assert.fail(`Startwert ${seed}: keine Zeile im Mietkonto für ${t.id}`)
      for (const m of row.months) {
        const month = `${year}-${String(m.month).padStart(2, '0')}`
        const all = eachDay(`${month}-01`, period.to).filter((d) => d.startsWith(month))
        const mine = all.filter((d) => t.start <= d && (t.end === null || d <= t.end))
        let [vat, gross] = [0, 0]
        for (const steps of [t.baseRents ?? [], t.prepayments ?? []]) {
          const net = Math.round((rateIn(steps, month) * mine.length) / all.length)
          const tax = step.onTop === 'yes' ? Math.round((net * 19) / 100) : Math.round((net * 19) / 119)
          if (tax > (step.onTop === 'yes' ? (net * 19) / 100 : (net * 19) / 119)) seen.roundsUp++
          vat += tax
          gross += step.onTop === 'yes' ? net + tax : net
        }
        const where: string = `Startwert ${seed}, ${t.id}, ${month} (${mine.length} von ${all.length} Tagen, ${step.onTop === 'yes' ? 'zuzüglich' : 'enthalten'}, Kaltmiete ${JSON.stringify(t.baseRents)}, Vorauszahlung ${JSON.stringify(t.prepayments)})`
        assert.equal(m.sollVatCents ?? 0, vat, `${where}: Umsatzsteuer im Soll`)
        assert.equal(m.sollCents, gross, `${where}: Soll brutto`)
        seen.months++
        if (mine.length > 0 && mine.length < all.length) seen.partialMonth++
        if (mine.length > 0) seen[step.onTop === 'yes' ? 'onTop' : 'included']++
      }
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen))
})

// Tilgung unter einer Ratenvereinbarung über einen Mietrückstand, von Hand nach der Regel (docs/entwicklung/
// kaution-raten.md, „Stundung in der Tilgung“; § 366 Abs. 2 BGB: die fällige Schuld zuerst): Miete 500,00 € ab Januar 2025,
// gezahlt nur der Januar. Am 01.04. Vereinbarung über Februar und März, zwei Raten zu 500,00 € am 15.05. und 15.06.
//   - Zahlung am 03.04.: Keine Rate ist fällig, also tilgt sie die Miete für April, nicht den Februar.
//   - Zahlung am 16.05.: Die Rate vom 15.05. ist fällig, die Miete für Mai auch; unter fälligen Schulden die ältere: der Februar.
//   - Zahlung am 20.05.: Die zweite Rate ist erst im Juni fällig, also die Miete für Mai.
//   - Zahlung am 16.06. über 1.000,00 €: die Rate für März, dann die Miete für Juni.
// Maßgeblich ist der Tag der Fälligkeit der Rate, nicht ihr Monat (§ 366 Abs. 2 BGB).
test('Ratenvereinbarung: Eine Zahlung tilgt gestundete Monate erst mit ihrer Rate, vorher die laufende Miete', () => {
  const period = calendarYearPeriod(2025)
  const pay = (id: string, date: string, amountCents: number) => ({ id, tenancyId: 't', date, amountCents, kind: 'rent' as const })
  const paidAt = (asOf: string, payments: ReturnType<typeof pay>[]): number[] => {
    const source: BranchStock = {
      properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null }],
      units: [{ id: 'w', propertyId: TAX_STOCK_PROPERTY, name: 'Wohnung', areaM2: 60, participates: true }],
      tenancies: [{ id: 't', unitId: 'w', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }],
      costItems: [], meters: [], readings: [], payments, closedSettlements: [],
      installmentPlans: [{
        id: 'raten', tenancyId: 't', subject: 'arrears', agreedOn: '2025-04-01', createdOn: '2025-04-01', totalCents: 100000, acceleration: false,
        rates: [{ dueOn: '2025-05-15', cents: 50000 }, { dueOn: '2025-06-15', cents: 50000 }], months: [{ month: '2025-02', cents: 50000 }, { month: '2025-03', cents: 50000 }],
      }],
    }
    const row = rentLedger(snapshotFor(source, TAX_STOCK_PROPERTY, period), { asOf }).rows.find((r) => r.tenancyId === 't') ?? assert.fail('keine Zeile im Mietkonto')
    return row.months.slice(0, 6).map((m) => m.paidCents)
  }
  const january = pay('p1', '2025-01-03', 50000)
  const april = pay('p2', '2025-04-03', 50000)
  const may = pay('p3', '2025-05-16', 50000)
  const may2 = pay('p4', '2025-05-20', 50000)
  const june = pay('p5', '2025-06-16', 100000)
  //                                                                      Jan    Feb    Mär    Apr    Mai    Jun
  assert.deepEqual(paidAt('2025-04-30', [january, april]), [50000, 0, 0, 50000, 0, 0])
  assert.deepEqual(paidAt('2025-05-17', [january, april, may]), [50000, 50000, 0, 50000, 0, 0])
  assert.deepEqual(paidAt('2025-05-31', [january, april, may, may2]), [50000, 50000, 0, 50000, 50000, 0])
  assert.deepEqual(paidAt('2025-06-30', [january, april, may, may2, june]), [50000, 50000, 50000, 50000, 50000, 50000])
})

test('Jeder Erzeuger steht in der Liste für den Vergleich alt gegen neu, mit dem einen Objekt', () => {
  assert.deepEqual(Object.values(BRANCH_STOCKS), [selfHeatingStock, halfSplitStock, commercialStock, heatingPeriodStock, ownershipStock, vatStock])
  for (const [name, make] of Object.entries(BRANCH_STOCKS)) {
    const { source } = make(1)
    assert.deepEqual((source.properties ?? []).map((p) => p.id), [TAX_STOCK_PROPERTY], name)
    assert.ok(source.units.every((u) => u.propertyId === TAX_STOCK_PROPERTY) && source.costItems.every((c) => c.propertyId === TAX_STOCK_PROPERTY), name)
  }
})
