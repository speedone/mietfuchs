// I6b (#316, Umbau nach S1-6e, Gemeinsame Stelle B): Die Steuer der Vorauszahlung in der Abrechnung ist die Steuer im
// Gezahlten des Mietkontos, über die Monate und Bestandteile, die die Abrechnung anrechnet: `charge.prepayment.vatCents`
// = Σ `paidVatCents` des Mietkontos (ohne Kaltmiete, damit die Monate des Mietkontos nur die Vorauszahlung tragen) und
// = Σ Steuer je Teil der Tilgung nach `vatInPaid` über das Soll als Forderung (ein negatives Soll ist keine), unabhängig
// von calc.ts nachgerechnet. Ausgenommen: „angenommen gezahlt“ (kein Mietkonto geführt) und eine Jahreskorrektur.
// #929: Monate vor dem Beginn des Kontos (`ledgerTenancy`) führt das Mietkonto nicht; sie gelten laut Staffel als gezahlt
// (je Bestandteil mit Vorzeichen und der Steuer des Solls) und kommen zum Gezahlten hinzu, auch beim Vergleich mit dem
// Mietkonto. Ihre Stufen unter 0 sind dort mit Vorzeichen verrechnet; die Steuer des Mehr kommt nur aus den Stufen ab dem
// Beginn (Durchsicht #929, M1; der Generator hat dafür auch steuerfreie Monate vor einer Option).
// Zufallsbestände mit festem Startwert: Staffel der Vorauszahlung mit Stufen, auch unter 0, Kaltmiete oder keine,
// „zuzüglich“ oder „enthalten“, Zahlungen ganz, teilweise, mit Monat, Rücknahmen. Mehr Startwerte mit INV_FROM/INV_TO.
//
// Durchsicht B4: Mit einer Stufe unter 0 kann mehr gezahlt sein als das Soll der Abrechnung (`prepaymentCents`). Was darüber
// liegt, ist keine Vorauszahlung auf diese Abrechnung (Guthaben im Mietkonto); seine Steuer gehört nicht in
// `prepayment.vatCents`. Ist das Soll erreicht, zählt es mit seiner Steuer; die Steuer des Mehr ist der Rest (#934). Dazu gilt
// immer: Netto + Steuer = Brutto, Brutto + offen = Soll und Steuer + offene Steuer = Steuer des Solls (jede Stufe mit ihrem
// Vorzeichen, nur steuerpflichtige Monate), und offen brutto und offene Steuer passen zusammen (#934: nichts offen, keine
// Steuer offen; bei einer Behandlung im Jahr kein entgegengesetztes Vorzeichen).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { allocateRentPayments, ledgerTenancy } from '../src/rentAllocation.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { monthSollWithVat, vatMonthOf, type MonthSollVat, type SollComponent } from '../../shared/monthRate.ts'
import { vatInPaid } from '../../shared/vat.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { TenancyVatStep } from '../../shared/types.ts'
import { makeRng } from '../testing/rentStock.ts'
import { vatMonthsFor } from '../testing/vatCases.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 120)
const YEAR = 2025
const pad = (n: number): string => String(n).padStart(2, '0')
const COMPONENTS: readonly SollComponent[] = ['prepayment', 'heatingPrepayment', 'baseRent', 'flatRate', 'parkingRent']

// Das Soll mit Steuer als Forderung: ein negatives Soll eines Bestandteils zählt als 0, mit seiner Steuer.
const claimWithVat = (t: SnapshotTenancy, month: string): MonthSollVat => {
  const sv = monthSollWithVat(t, month, vatMonthOf(t, month))
  const gross = { ...sv.gross }
  const vat = { ...sv.vat }
  for (const c of COMPONENTS) if (gross[c] <= 0) { gross[c] = 0; vat[c] = 0 }
  return { gross, vat }
}

const seen = { mixedTreatment: 0, beforeLedger: 0, negative: 0, negativePaid: 0, reversal: 0, withRent: 0, ledgerCompared: 0, nonzero: 0, capped: 0, overpaid: 0 }

for (let seed = FROM; seed <= TO; seed++) {
  test(`I6b: Steuer der Vorauszahlung = Steuer im Gezahlten des Mietkontos (Startwert ${seed})`, () => {
    const rnd = makeRng(seed * 7919 + 13)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    // Stufen der Vorauszahlung, manche unter 0 (eine Gutschrift in der Staffel, keine Forderung).
    const prepayments = [{ from: '2024-01', monthlyCents: int(50, 400) * 100 + int(0, 99) }]
    for (let m = 1; m <= 12; m++) {
      if (rnd() < 0.2) prepayments.push({ from: `${YEAR}-${pad(m)}`, monthlyCents: rnd() < 0.35 ? -int(1, 300) * 100 - int(0, 99) : int(10, 400) * 100 + int(0, 99) })
    }
    const negative = prepayments.some((p) => p.monthlyCents < 0)
    const withRent = rnd() < 0.5
    const onTop = rnd() < 0.5
    // Durchsicht #929, M1: manche Läden steuerfrei bis zu einem Monat im Jahr, dann mit Option (zwei Arten im Zeitraum).
    const optedFromMonth = rnd() < 0.3 ? `${YEAR}-${pad(int(2, 11))}` : null
    const opted: TenancyVatStep = { from: optedFromMonth ?? '2024-01', treatment: 'opted', onTop: onTop ? 'yes' : 'no', amountsBasis: onTop ? 'net' : 'gross', optedAreaM2: null, endReason: null, consentOn: null }
    const vat: TenancyVatStep[] = optedFromMonth === null ? [opted]
      : [{ from: '2024-01', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null }, opted]
    if (optedFromMonth !== null) seen.mixedTreatment++
    const tenancy: SnapshotTenancy = {
      id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
      prepayments, prepaymentOverrides: {}, baseRents: withRent ? [{ from: '2024-01', monthlyCents: int(500, 2000) * 100 }] : [],
      vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
    }
    let seq = 0
    const payments: SnapshotPayment[] = []
    const pay = (date: string, amountCents: number, designatedMonth?: string): void => {
      payments.push({ id: `p${pad(++seq)}`, tenancyId: 't', date, amountCents, kind: 'rent', ...(designatedMonth ? { designatedMonth } : {}) })
    }
    const monthly = (withRent ? 150000 : 0) + 30000
    for (let m = 1; m <= 12; m++) {
      const r = rnd()
      const day = `${YEAR}-${pad(m)}-${pad(int(1, 28))}`
      if (r < 0.08) { pay(day, monthly + int(1, 40000)); seen.overpaid++ } else if (r < 0.5) pay(day, monthly)
      else if (r < 0.75) pay(day, int(1, monthly), rnd() < 0.4 ? `${YEAR}-${pad(int(1, 12))}` : undefined)
      else if (r < 0.85 && payments.length > 0) { pay(day, -int(1, 20000)); seen.reversal++ }
    }
    const source: SnapshotSource = {
      units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }],
      tenancies: [tenancy],
      costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
      meters: [], readings: [], payments, closedSettlements: [],
    }
    const snap = { ...snapshotOf(source, YEAR), property: { kind: 'mfh' as const, cableBuiltBeforeDec2021: false, state: 'NW' as const } }
    const result = computeSettlement(snap)
    const st = result.statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung')
    const c = st.charge ?? assert.fail('charge fehlt')

    // Unabhängig nachgerechnet: die Teile der Tilgung im Zeitraum, Bestandteil Vorauszahlung, Steuer kumulativ je Monat und
    // Bestandteil über das Soll als Forderung.
    const tracked = ledgerTenancy(tenancy, payments, YEAR, [tenancy])
    const keyed = allocateRentPayments(tracked, payments).filter((x): x is typeof x & { month: string } => x.month !== null && x.component !== 'unallocated')
    const soll = new Map<string, MonthSollVat>()
    for (const x of keyed) if (!soll.has(x.month)) soll.set(x.month, claimWithVat(tenancy, x.month))
    const expected = vatInPaid(keyed, soll)
      .filter((x) => x.month !== null && x.month.startsWith(`${YEAR}-`) && (x.component === 'prepayment' || x.component === 'heatingPrepayment'))
      .reduce((a, x) => a + x.vatCents, 0)
    // #929: Monate vor dem Beginn des Kontos laut Staffel, Steuer nur in steuerpflichtigen Monaten.
    const ledgerFrom = tracked.start.slice(0, 7)
    let assumedGross = 0
    let assumedVat = 0
    for (let i = 1; i <= 12; i++) {
      const m = `${YEAR}-${pad(i)}`
      if (m >= ledgerFrom) continue
      const v = vatMonthOf(tenancy, m)
      const sv = monthSollWithVat(tenancy, m, v)
      for (const comp of ['prepayment', 'heatingPrepayment'] as const) {
        assumedGross += sv.gross[comp]
        if (v !== null && v.taxable && v.rate !== 0) assumedVat += sv.vat[comp]
      }
    }
    if (assumedGross !== 0) seen.beforeLedger++
    const at = JSON.stringify({ seed, prepayments, withRent, onTop })
    // Das Mehr über dem Soll (Durchsicht B4, #934). R: die Steuer im Gezahlten, unabhängig nachgerechnet (oben). Ist das Soll
    // nicht erreicht, ist die Steuer genau R. Ist es erreicht, gilt bei einem Verhältnis Steuer/Brutto im Jahr das Soll mit seiner
    // Steuer (nichts offen, keine Steuer offen). Sonst liegt sie zwischen R abzüglich der Steuer der Gutschriften ab dem Beginn
    // des Kontos (die Steuer des Mehr stammt höchstens aus ihnen) und R; abgesetzt wird nie mehr als vereinnahmt (§ 14 Abs. 5
    // Satz 2 UStG), bis auf einen Cent je angebrochenem Teil (Rundung je Teil gegen die je Monat).
    const prepaidComponents = (x: { component: string }): boolean => x.component === 'prepayment' || x.component === 'heatingPrepayment'
    const inYear = keyed.filter((x) => x.month.startsWith(`${YEAR}-`) && prepaidComponents(x))
    const paidGross = assumedGross + inYear.reduce((a, x) => a + x.cents, 0)
    const reached = paidGross >= st.prepaymentCents
    const months = Array.from({ length: 12 }, (_, i) => `${YEAR}-${pad(i + 1)}`)
    let sollVat = 0
    let creditVat = 0
    const ratios = new Set<string>()
    for (const m of months) {
      const v = vatMonthOf(tenancy, m)
      const taxed = v !== null && v.taxable && v.rate !== 0
      const sv = monthSollWithVat(tenancy, m, v)
      for (const comp of ['prepayment', 'heatingPrepayment'] as const) {
        if (taxed) sollVat += sv.vat[comp]
        if (sv.gross[comp] !== 0) ratios.add(taxed ? `${v.rate}|${v.share}` : 'ohne')
        if (taxed && sv.gross[comp] < 0 && m >= ledgerFrom) creditVat -= sv.vat[comp]
      }
    }
    const oneRatio = ratios.size <= 1
    const partial = inYear.filter((x) => x.cents !== claimWithVat(tenancy, x.month).gross[x.component as 'prepayment' | 'heatingPrepayment']).length
    const R = expected + assumedVat
    const vatCents = c.prepayment.vatCents
    if (!reached) assert.equal(vatCents, R, `Soll nicht erreicht: Steuer im Gezahlten ${at}`)
    else if (oneRatio) assert.equal(vatCents, sollVat, `Soll erreicht, ein Verhältnis: Steuer des Solls ${at}`)
    assert.ok(vatCents <= R + partial, `nicht mehr als vereinnahmt: ${vatCents} > ${R} + ${partial} ${at}`)
    assert.ok(vatCents >= R - creditVat - partial, `Steuer des Mehr höchstens die der Gutschriften: ${vatCents} < ${R} − ${creditVat} ${at}`)
    assert.equal(c.prepayment.netCents + c.prepayment.vatCents, c.prepayment.grossCents, `Netto + Steuer = Brutto ${at}`)
    assert.equal(c.prepayment.grossCents + c.prepayment.openGrossCents, st.prepaymentCents, `Brutto + offen = Soll ${at}`)
    assert.equal(c.prepayment.vatCents + c.prepayment.openVatCents, sollVat, `Steuer + offene Steuer = Steuer des Solls ${at}`)
    // #934: offen brutto und offene Steuer gemeinsam. Bei einem Verhältnis im Jahr: nichts offen, keine Steuer offen, sonst
    // kein entgegengesetztes Vorzeichen. Mit steuerfreien und steuerpflichtigen Monaten kann eine Gutschrift der einen Art
    // brutto einen Fehlbetrag der anderen ausgleichen; dann bleibt Steuer offen, und ein Hinweis sagt es.
    if (oneRatio) {
      if (c.prepayment.openGrossCents === 0) assert.equal(c.prepayment.openVatCents, 0, `nichts offen, keine Steuer offen ${at}`)
      else assert.ok(Math.sign(c.prepayment.openVatCents) !== -Math.sign(c.prepayment.openGrossCents), `Vorzeichen offen ${c.prepayment.openGrossCents}/${c.prepayment.openVatCents} ${at}`)
    }
    const openVatNotice = result.notices.some((n) => n.code === 'vat.prepayment-open-vat')
    // Selten im Generator (über 1..6000 nur einzelne Startwerte); fest geprüft im Fall A unten.
    assert.equal(openVatNotice, c.prepayment.openGrossCents === 0 && c.prepayment.openVatCents !== 0, `Hinweis offene Steuer ${at}`)
    if (reached && paidGross > st.prepaymentCents) seen.capped++
    if (!withRent) {
      const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't') ?? assert.fail('Zeile des Mietkontos fehlt')
      const ledgerVat = row.months.reduce((a, m) => a + (m.paidVatCents ?? 0), 0)
      assert.equal(ledgerVat + assumedVat, R, `Mietkonto ${at}`)
      seen.ledgerCompared++
    }
    if (negative) seen.negative++
    if (negative && keyed.some((x) => x.month.startsWith(`${YEAR}-`) && claimWithVat(tenancy, x.month).gross.prepayment === 0)) seen.negativePaid++
    if (withRent) seen.withRent++
    if (c.prepayment.vatCents !== 0) seen.nonzero++
  })
}

test('I6b: Abdeckung des Generators', () => {
  if (TO - FROM < 100) return
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `keine Lage ${k}`)
})

// Durchsicht B4, der Fall der Durchsicht: „zuzüglich“, 300 € netto, im Juni −100 €, elf Zahlungen zu 357 €. Gezahlt sind
// 3.927 €, das Soll ist 3.808 €; die 119 € darüber sind keine Vorauszahlung auf diese Abrechnung.
test('I6b: Stufe unter 0 und mehr gezahlt als das Soll, die Steuer des Mehr zählt nicht (Durchsicht B4)', () => {
  const vat: TenancyVatStep[] = [{ from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
  const tenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-06', monthlyCents: -10000 }, { from: '2025-07', monthlyCents: 30000 }],
    prepaymentOverrides: {}, baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
  }
  const payments: SnapshotPayment[] = []
  for (let m = 1; m <= 12; m++) if (m !== 6) payments.push({ id: `p${pad(m)}`, tenancyId: 't', date: `${YEAR}-${pad(m)}-03`, amountCents: 35700, kind: 'rent' })
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }], tenancies: [tenancy],
    costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const st = computeSettlement({ ...snapshotOf(source, YEAR), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } }).statements[0] ?? assert.fail('keine Abrechnung')
  const c = st.charge ?? assert.fail('charge fehlt')
  assert.equal(st.prepaymentCents, 380800)
  assert.deepEqual(c.prepayment, { grossCents: 380800, netCents: 320000, vatCents: 60800, invoiced: false, openGrossCents: 0, openVatCents: 0 })
  assert.deepEqual(c.balance, { grossCents: 261800, netCents: 220000, vatCents: 41800 })
})

// #934: „zuzüglich“, netto, eine Stufe unter 0 und mehr gezahlt als das Soll. Die Steuer des Mehr (Stufen unter 0, anteilig)
// und die Steuer im Gezahlten rundeten getrennt; der Rest stand als offene Steuer −0,03 € bei offen 0,00 €.
test('I6b: Stufe unter 0, mehr gezahlt als das Soll, ist nichts offen, ist auch keine Steuer offen (#934)', () => {
  const vat: TenancyVatStep[] = [{ from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
  const tenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 15539 }, { from: '2025-02', monthlyCents: -15324 }, { from: '2025-08', monthlyCents: 38689 }],
    prepaymentOverrides: {}, baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
  }
  const payments: SnapshotPayment[] = [
    ['2025-02-06', 30000], ['2025-03-01', 30000], ['2025-04-24', 11954, '2025-12'], ['2025-06-12', 7432],
    ['2025-08-21', -11985], ['2025-09-03', 30000], ['2025-10-08', 24013], ['2025-12-24', 18198, '2025-09'],
  ].map(([date, amountCents, designatedMonth], i) => ({
    id: `p${pad(i + 1)}`, tenancyId: 't', date: String(date), amountCents: Number(amountCents), kind: 'rent' as const,
    ...(designatedMonth ? { designatedMonth: String(designatedMonth) } : {}),
  }))
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }], tenancies: [tenancy],
    costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const st = computeSettlement({ ...snapshotOf(source, YEAR), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } }).statements[0] ?? assert.fail('keine Abrechnung')
  const c = st.charge ?? assert.fail('charge fehlt')
  assert.equal(c.prepayment.openGrossCents, 0)
  assert.equal(c.prepayment.openVatCents, 0)
  assert.equal(c.prepayment.grossCents, st.prepaymentCents)
  assert.equal(c.prepayment.netCents + c.prepayment.vatCents, c.prepayment.grossCents)
})

// #934, Durchsicht M1 (Fall A): Option ab April, Gutschrift −100 € im steuerfreien Februar, im Dezember 50 € zu wenig. Brutto
// ist nichts offen (die Gutschrift gleicht den Fehlbetrag aus), die Steuer auf die 50 € ist aber nicht vereinnahmt. Abgesetzt
// wird nur die vereinnahmte Steuer (§ 14 Abs. 5 Satz 2 UStG), Σ `paidVatCents` des Mietkontos; der Rest bleibt offen, mit
// Hinweis. Über die Klassen aufgerechnet setzte die Rechnung 7,98 € Steuer ab, die nie gezahlt wurde.
test('I6b: Gutschrift im steuerfreien Monat gleicht einen Fehlbetrag mit Steuer aus, die Steuer bleibt offen (#934, Fall A)', () => {
  const vat: TenancyVatStep[] = [
    { from: '2024-01', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2025-04', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const tenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-02', monthlyCents: -10000 }, { from: '2025-03', monthlyCents: 30000 }],
    prepaymentOverrides: {}, baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
    prepaymentInvoiced: [{ from: '2025-01', answer: 'yes' }],
  }
  const payments: SnapshotPayment[] = [{ id: 'p01', tenancyId: 't', date: '2025-01-03', amountCents: 30000, kind: 'rent' }, { id: 'p03', tenancyId: 't', date: '2025-03-03', amountCents: 30000, kind: 'rent' }]
  for (let m = 4; m <= 12; m++) payments.push({ id: `p${pad(m)}`, tenancyId: 't', date: `${YEAR}-${pad(m)}-03`, amountCents: m === 12 ? 30700 : 35700, kind: 'rent' })
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }], tenancies: [tenancy],
    costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 476000, key: 'area', inputVatCents: 76000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const snap = { ...snapshotOf(source, YEAR), property: { kind: 'mfh' as const, cableBuiltBeforeDec2021: false, state: 'NW' as const } }
  const result = computeSettlement(snap)
  const st = result.statements[0] ?? assert.fail('keine Abrechnung')
  const c = st.charge ?? assert.fail('charge fehlt')
  const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't') ?? assert.fail('Zeile des Mietkontos fehlt')
  assert.equal(row.months.reduce((a, m) => a + (m.paidVatCents ?? 0), 0), 50502)
  assert.equal(st.prepaymentCents, 371300)
  assert.deepEqual(c.prepayment, { grossCents: 371300, netCents: 320798, vatCents: 50502, invoiced: true, openGrossCents: 0, openVatCents: 798 })
  const [notice, ...more] = result.notices.filter((n) => n.code === 'vat.prepayment-open-vat')
  if (notice === undefined) return assert.fail('Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.deepEqual(notice.subject, { kind: 'rentLedger', id: 't' })
  assert.equal(notice.level, 'hint')
  assert.match(notice.text, /7,98 €/)
  assert.match(notice.text, /§ 14 Abs\. 5 Satz 2 UStG/)
})

// #934, Durchsicht M1, Gegenstück zu Fall A: Die Option endet im Oktober, die Gutschrift −100 € netto liegt im
// steuerpflichtigen Juni, im steuerfreien Dezember fehlen 50 €. Brutto ist nichts offen, die Steuer der Gutschrift mindert die
// des Solls, ist aber in keiner Zahlung enthalten: offene Steuer −7,98 € (Steuer im Gezahlten 456,00 € abzüglich der Steuer des Mehr, 69,00 € anteilig aus der Gutschrift: 11,02 €), der Hinweis in seiner zweiten Fassung.
test('I6b: Gutschrift im steuerpflichtigen Monat gleicht einen Fehlbetrag ohne Steuer aus, offene Steuer negativ (#934, Fall B)', () => {
  const vat: TenancyVatStep[] = [
    { from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2025-10', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const tenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-06', monthlyCents: -10000 }, { from: '2025-07', monthlyCents: 30000 }],
    prepaymentOverrides: {}, baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
    prepaymentInvoiced: [{ from: '2025-01', answer: 'yes' }],
  }
  const payments: SnapshotPayment[] = []
  for (let m = 1; m <= 12; m++) {
    if (m === 6) continue
    payments.push({ id: `p${pad(m)}`, tenancyId: 't', date: `${YEAR}-${pad(m)}-03`, amountCents: m <= 9 ? 35700 : m === 12 ? 25000 : 30000, kind: 'rent' })
  }
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }], tenancies: [tenancy],
    costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 476000, key: 'area', inputVatCents: 76000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const result = computeSettlement({ ...snapshotOf(source, YEAR), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } })
  const st = result.statements[0] ?? assert.fail('keine Abrechnung')
  const c = st.charge ?? assert.fail('charge fehlt')
  assert.equal(st.prepaymentCents, 363700)
  assert.deepEqual(c.prepayment, { grossCents: 363700, netCents: 319202, vatCents: 44498, invoiced: true, openGrossCents: 0, openVatCents: -798 })
  const [notice, ...more] = result.notices.filter((n) => n.code === 'vat.prepayment-open-vat')
  if (notice === undefined) return assert.fail('Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(notice.text, 'Laden: Von den Vorauszahlungen ist brutto nichts offen, die Umsatzsteuer darauf liegt aber um 7,98 € unter der Steuer des Solls. Eine Gutschrift in der Staffel in einem Monat mit Umsatzsteuer gleicht einen Fehlbetrag in einem Monat ohne Umsatzsteuer aus. Die Steuer der Gutschrift mindert die Steuer des Solls, in den Zahlungen ist sie nicht enthalten. Die Rechnung setzt bei den Vorauszahlungen nur die vereinnahmte Steuer ab (§ 14 Abs. 5 Satz 2 UStG). Ist der Fehlbetrag gezahlt, erfassen Sie die Zahlung im Mietkonto.')
})
