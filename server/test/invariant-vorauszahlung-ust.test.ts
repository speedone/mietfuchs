// I6b (#316, Umbau nach S1-6e, Gemeinsame Stelle B): Die Steuer der Vorauszahlung in der Abrechnung ist die Steuer im
// Gezahlten des Mietkontos, über die Monate und Bestandteile, die die Abrechnung anrechnet: `charge.prepayment.vatCents`
// = Σ `paidVatCents` des Mietkontos (ohne Kaltmiete, damit die Monate des Mietkontos nur die Vorauszahlung tragen) und
// = Σ Steuer je Teil der Tilgung nach `vatInPaid` über das Soll als Forderung (ein negatives Soll ist keine), unabhängig
// von calc.ts nachgerechnet. Ausgenommen: „angenommen gezahlt“ (kein Mietkonto geführt). Eine Jahreskorrektur über den
// angesetzten Betrag ergibt dieselbe Steuer (#935, unten).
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
import { makeRng } from '../../shared/testing/random.ts'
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

const seen = { mixedTreatment: 0, beforeLedger: 0, negative: 0, negativePaid: 0, reversal: 0, withRent: 0, ledgerCompared: 0, nonzero: 0, capped: 0, overpaid: 0, correctionSame: 0, correctionSoll: 0, correctionCapped: 0 }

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
    // Durchsicht #935: das höchste Verhältnis Steuer/Brutto eines Monats und Bestandteils mit Soll über 0.
    let maxVat = 0
    let maxGross = 1
    for (const m of months) {
      const v = vatMonthOf(tenancy, m)
      const taxed = v !== null && v.taxable && v.rate !== 0
      const sv = monthSollWithVat(tenancy, m, v)
      for (const comp of ['prepayment', 'heatingPrepayment'] as const) {
        const g = sv.gross[comp]
        const t = taxed ? sv.vat[comp] : 0
        if (g > 0 && t * maxGross > maxVat * g) { maxVat = t; maxGross = g }
      }
    }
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
    // #935: dieselbe Abrechnung mit einer Jahreskorrektur. Über den Betrag, den sie ohne Korrektur ansetzt, ergibt sie dieselbe
    // Steuer, solange die Klassenregel nicht greift (Soll nicht erreicht) oder ein Verhältnis gilt (dann das Soll mit seiner
    // Steuer); über das Soll bei einem Verhältnis die Steuer des Solls. Immer: Netto + Steuer = Brutto, nichts offen.
    // Der Betrag ohne Korrektur mit seiner Steuer, wo eine Korrektur über ihn dieselbe Steuer ergibt (unten geprüft).
    const base = c.prepayment.grossCents >= 0 && (!reached || oneRatio) ? { gross: c.prepayment.grossCents, vat: c.prepayment.vatCents } : null
    const corrected = (override: number) => {
      const ct: SnapshotTenancy = { ...tenancy, prepaymentOverrides: { [`${YEAR}-01`]: override } }
      const r = computeSettlement({ ...snapshotOf({ ...source, tenancies: [ct] }, YEAR), property: snap.property })
      const s = r.statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung mit Korrektur')
      const k = s.charge ?? assert.fail('charge fehlt mit Korrektur')
      assert.equal(s.prepaymentCents, override, `Korrektur angesetzt ${at}`)
      assert.equal(k.prepayment.grossCents, override, `Korrektur brutto ${at}`)
      assert.equal(k.prepayment.netCents + k.prepayment.vatCents, k.prepayment.grossCents, `Korrektur Netto + Steuer = Brutto ${at}`)
      assert.deepEqual([k.prepayment.openGrossCents, k.prepayment.openVatCents], [0, 0], `Korrektur nichts offen ${at}`)
      assert.ok(!r.notices.some((n) => n.code === 'vat.prepayment-open-vat' || n.code === 'vat.prepayment-assumed'), `Korrektur ohne Hinweis ${at}`)
      // Durchsicht #935, K2: Die Steuer hat das Vorzeichen des Brutto und ist dem Betrag nach höchstens das Brutto.
      const { grossCents: g, vatCents: v } = k.prepayment
      assert.ok(g === 0 ? v === 0 : Math.sign(v) !== -Math.sign(g) && Math.abs(v) <= Math.abs(g), `Korrektur ${override}: Steuer ${v} zu Brutto ${g} ${at}`)
      // Durchsicht #935: Was die Korrektur über den Betrag ohne Korrektur hinaus nennt, trägt höchstens das Verhältnis
      // Steuer/Brutto des höchsten Monats mit Soll über 0 (Rundung: ein Cent je Abschnitt, bis zum offenen Soll und darüber).
      // Für den Betrag bis dahin gilt die Steuer des Gezahlten wie im Mietkonto (oben), mit Rundung je Teil und Gutschriften
      // in steuerfreien Monaten auch über diesem Verhältnis.
      if (base !== null && g > base.gross) {
        assert.ok((v - base.vat) * maxGross <= (g - base.gross) * maxVat + 2 * maxGross, `Korrektur ${override}: Steuer des Mehr ${v - base.vat} über ${maxVat}/${maxGross} von ${g - base.gross} ${at}`)
        seen.correctionCapped++
      }
      return k.prepayment.vatCents
    }
    // Beliebige Korrekturen: 0, klein, gleich dem Soll, das Doppelte, negativ.
    for (const override of [0, int(1, 5000), st.prepaymentCents, 2 * st.prepaymentCents, -int(1, 50000)]) corrected(override)
    if (c.prepayment.grossCents >= 0 && (!reached || oneRatio)) {
      assert.equal(corrected(c.prepayment.grossCents), c.prepayment.vatCents, `Korrektur über den angesetzten Betrag ${at}`)
      seen.correctionSame++
    }
    if (oneRatio && st.prepaymentCents > 0) {
      assert.equal(corrected(st.prepaymentCents), sollVat, `Korrektur über das Soll, ein Verhältnis ${at}`)
      seen.correctionSoll++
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

// #935: Jahreskorrektur („✎ anpassen“) gegen die angenommenen Monate vor dem Beginn des Kontos (#929). Laden mit 300 €
// Vorauszahlung, steuerfrei bis vor `optedFrom`, danach Option; das Mietkonto des Objekts beginnt im Juni (eine Wohnung
// zahlt ab Juni). Dieselbe Abrechnung ohne und mit einer Jahreskorrektur über den Betrag, den die Abrechnung ohne sie als
// gezahlt ansetzt: Gleicher Betrag für dieselben Monate ergibt dieselbe abgesetzte Steuer (§ 14 Abs. 5 Satz 2 UStG).
// Für die Durchsicht frei wählbar: eigene Steuerstaffel (`vat`), Staffel der Vorauszahlung, Beginn des Kontos (`ledgerFrom`,
// Monat, ab dem die Wohnung zahlt) und Zahlungen des Ladens mit Datum und Monat.
type CorrectionCase = {
  optedFrom?: string, onTop?: boolean, vat?: TenancyVatStep[], prepayments?: { from: string, monthlyCents: number }[],
  ledgerFrom?: number, paid?: Record<string, number>, shopPayments?: [string, number, string?][], override?: number,
}
const correctionCase = (o: CorrectionCase) => {
  const vat: TenancyVatStep[] = o.vat ?? [
    { from: '2024-01', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
    { from: o.optedFrom ?? assert.fail('optedFrom fehlt'), treatment: 'opted', onTop: o.onTop ? 'yes' : 'no', amountsBasis: o.onTop ? 'net' : 'gross', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const shopTenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: o.prepayments ?? [{ from: '2024-01', monthlyCents: 30000 }], prepaymentOverrides: o.override === undefined ? {} : { [`${YEAR}-01`]: o.override },
    baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'), prepaymentInvoiced: [{ from: '2024-01', answer: 'yes' }],
  }
  const flat: SnapshotTenancy = {
    id: 'w', unitId: 'w1', tenantName: 'W', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
    prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [],
  }
  const payments: SnapshotPayment[] = [
    ...Array.from({ length: 13 - (o.ledgerFrom ?? 6) }, (_, i) => pad((o.ledgerFrom ?? 6) + i)).map((m) => ({ id: `w${m}`, tenancyId: 'w', date: `${YEAR}-${m}-03`, amountCents: 10000, kind: 'rent' as const })),
    ...Object.entries(o.paid ?? {}).map(([m, amountCents]) => ({ id: `t${m}`, tenancyId: 't', date: `${YEAR}-${m}-03`, amountCents, kind: 'rent' as const })),
    ...(o.shopPayments ?? []).map(([date, amountCents, designatedMonth], i) => ({
      id: `s${pad(i + 1)}`, tenancyId: 't', date, amountCents, kind: 'rent' as const, ...(designatedMonth ? { designatedMonth } : {}),
    })),
  ]
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }, { id: 'w1', name: 'W1', areaM2: 50, participates: true, kind: 'wohnung' }],
    tenancies: [shopTenancy, flat],
    costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const s = computeSettlement({ ...snapshotOf(source, YEAR), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } })
  const st = s.statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung')
  const c = st.charge ?? assert.fail('charge fehlt')
  return { st, c, codes: s.notices.filter((n) => n.code.startsWith('vat.prepayment')).map((n) => n.code) }
}
const monthsPaid = (from: number, to: number, cents: (m: number) => number): Record<string, number> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [pad(from + i), cents(from + i)]))

// Der Fall aus dem Issue: steuerfrei bis März, Option ab April, zuzüglich. Januar bis Mai gelten als gezahlt (1.614,00 €,
// darin 114,00 € Steuer aus April und Mai), Juni bis November gezahlt (2.142,00 €, darin 342,00 €), der Dezember fehlt.
// Mit der Jahreskorrektur über dieselben 3.756,00 € verteilte die Abrechnung den Rest nach dem offenen Soll (mit dem
// steuerpflichtigen Dezember) und setzte 482,03 € statt 456,00 € Steuer ab.
test('#935: Jahreskorrektur über den angenommenen Betrag, Option ab April, zuzüglich: dieselbe Steuer (Fall aus dem Issue)', () => {
  const paid = monthsPaid(6, 11, () => 35700)
  const without = correctionCase({ optedFrom: '2025-04', onTop: true, paid })
  assert.deepEqual(without.c.prepayment, { grossCents: 375600, netCents: 330000, vatCents: 45600, invoiced: true, openGrossCents: 35700, openVatCents: 5700 })
  const corrected = correctionCase({ optedFrom: '2025-04', onTop: true, paid, override: 375600 })
  assert.equal(corrected.st.prepaymentCents, 375600)
  assert.deepEqual(corrected.c.prepayment, { grossCents: 375600, netCents: 330000, vatCents: 45600, invoiced: true, openGrossCents: 0, openVatCents: 0 })
  // Die Korrektur nennt das Gezahlte selbst: kein „als gezahlt angenommen“.
  assert.deepEqual(corrected.codes, [])
})

test('#935: Option ab Juli, Steuer enthalten, Unterzahlung: Jahreskorrektur über den angenommenen Betrag, dieselbe Steuer', () => {
  const paid = monthsPaid(6, 11, () => 30000)
  const without = correctionCase({ optedFrom: '2025-07', onTop: false, paid })
  assert.deepEqual([without.c.prepayment.grossCents, without.c.prepayment.vatCents], [330000, 23950])
  const corrected = correctionCase({ optedFrom: '2025-07', onTop: false, paid, override: 330000 })
  assert.deepEqual(corrected.c.prepayment, { grossCents: 330000, netCents: 306050, vatCents: 23950, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

test('#935: Option ab Juli, zuzüglich, Unterzahlung: Jahreskorrektur unter dem Gezahlten deckt erst das Erfasste', () => {
  // Januar bis Mai angenommen (1.500,00 €, steuerfrei), erfasst Juni 300,00 € und Juli bis Oktober je 357,00 € (1.728,00 €,
  // darin 228,00 €). Eine Korrektur über 2.871,00 € deckt zuerst das Erfasste (belegt, mit seiner Steuer wie im Mietkonto),
  // der Rest von 1.143,00 € die angenommenen steuerfreien Monate: Steuer 228,00 €.
  const paid = monthsPaid(6, 10, (m) => (m === 6 ? 30000 : 35700))
  const without = correctionCase({ optedFrom: '2025-07', onTop: true, paid })
  assert.deepEqual([without.c.prepayment.grossCents, without.c.prepayment.vatCents], [322800, 22800])
  const same = correctionCase({ optedFrom: '2025-07', onTop: true, paid, override: 322800 })
  assert.equal(same.c.prepayment.vatCents, 22800)
  const less = correctionCase({ optedFrom: '2025-07', onTop: true, paid, override: 287100 })
  assert.deepEqual(less.c.prepayment, { grossCents: 287100, netCents: 264300, vatCents: 22800, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

test('#935: Option ab Juli, zuzüglich, Überzahlung: der Rest über dem Erfassten zählt wie die angenommenen Monate', () => {
  // Soll 3.942,00 € (6 × 300,00 € steuerfrei, 6 × 357,00 €), darin 342,00 € Steuer; erfasst Juni bis Dezember (2.442,00 €,
  // darin 342,00 €), Januar bis Mai angenommen (1.500,00 €, steuerfrei). Korrektur 4.100,00 €: Der Rest nach dem Erfassten
  // (1.658,00 €) gehört zu Monaten, die das Mietkonto nicht führt, und zählt im Verhältnis der angenommenen Monate, hier ohne
  // Steuer (Durchsicht #935, M2: auf die Teilentgelte „entfallende“ Steuer, § 14 Abs. 5 Satz 2 UStG). Im Verhältnis des
  // ganzen Solls setzte die Abrechnung 13,71 € Steuer ab, die keinem gezahlten Monat zuzuordnen ist.
  const paid = monthsPaid(6, 12, (m) => (m === 6 ? 30000 : 35700))
  const without = correctionCase({ optedFrom: '2025-07', onTop: true, paid })
  assert.deepEqual([without.c.prepayment.grossCents, without.c.prepayment.vatCents, without.c.prepayment.openGrossCents], [394200, 34200, 0])
  const corrected = correctionCase({ optedFrom: '2025-07', onTop: true, paid, override: 410000 })
  assert.deepEqual(corrected.c.prepayment, { grossCents: 410000, netCents: 375800, vatCents: 34200, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

// Durchsicht #935, M2, zweites Beispiel: Option bis Juni (zuzüglich), steuerfrei ab Juli, Konto ab Juli. Erfasst Juli bis
// Dezember 1.800,00 € ohne Steuer; angenommen Januar bis Juni 2.142,00 €, darin 342,00 €. Korrektur 4.200,00 €: Der Rest von
// 2.400,00 € zählt im Verhältnis der angenommenen Monate, 2.400,00 × 342,00 / 2.142,00 = 383,19 €.
test('#935: Option bis Juni, Konto ab Juli, Korrektur über dem Soll: der Rest im Verhältnis der angenommenen Monate (M2)', () => {
  const vat: TenancyVatStep[] = [
    { from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2025-07', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const paid = monthsPaid(7, 12, () => 30000)
  const without = correctionCase({ vat, ledgerFrom: 7, paid })
  assert.deepEqual([without.c.prepayment.grossCents, without.c.prepayment.vatCents], [394200, 34200])
  const corrected = correctionCase({ vat, ledgerFrom: 7, paid, override: 420000 })
  assert.deepEqual(corrected.c.prepayment, { grossCents: 420000, netCents: 381681, vatCents: 38319, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

// Durchsicht #935, M1: Staffel wie in #934 (155,39 €, ab Februar −153,24 €, ab August 386,89 €), steuerfrei bis Mai, Option ab
// Juni zuzüglich, Zahlungen wie in #934, dazu der Januar (Konto ab Januar, keine angenommenen Monate). Mit der Gutschrift in
// steuerfreien Monaten liegt das Verhältnis Steuer/Brutto des offenen Solls über 1; den ganzen Rest einer Korrektur von
// 10.000,00 € danach gerechnet ergab mehr Steuer als Brutto (11.644,89 €) und ein negatives Netto. Bis zum offenen Soll
// zählt der Rest in dessen Verhältnis, darüber im Verhältnis des ganzen Solls, beides höchstens im Verhältnis des höchsten
// Monats: Die Gutschrift drückt das Brutto des Solls, nicht seine Steuer (309,31 / 1.479,71 = 20,9 % über jedem Monat).
// Erwartet mit Januar: erfasst 1.551,51 € mit 222,92 € Steuer (mehr als das Soll von 1.479,71 €, also kein offenes Soll), der
// Rest von 8.448,49 € im Verhältnis des August (73,51 / 460,40): 1.348,93 €. Steuer 1.571,85 €, Netto 8.428,15 €.
const M1_NET = 842815
const M1_STEPS = [{ from: '2024-01', monthlyCents: 15539 }, { from: '2025-02', monthlyCents: -15324 }, { from: '2025-08', monthlyCents: 38689 }]
const M1_VAT: TenancyVatStep[] = [
  { from: '2024-01', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
  { from: '2025-06', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
]
const M1_PAYMENTS: [string, number, string?][] = [
  ['2025-02-06', 30000], ['2025-03-01', 30000], ['2025-04-24', 11954, '2025-12'], ['2025-06-12', 7432],
  ['2025-08-21', -11985], ['2025-09-03', 30000], ['2025-10-08', 24013], ['2025-12-24', 18198, '2025-09'],
]
test('#935: Korrektur weit über dem Soll mit Gutschrift in steuerfreien Monaten: nie mehr Steuer als Brutto (M1)', () => {
  for (const shopPayments of [M1_PAYMENTS, [['2025-01-03', 15539] as [string, number], ...M1_PAYMENTS]]) {
    const corrected = correctionCase({ vat: M1_VAT, prepayments: M1_STEPS, ledgerFrom: 1, shopPayments, override: 1000000 })
    const p = corrected.c.prepayment
    assert.equal(p.grossCents, 1000000)
    assert.ok(p.vatCents >= 0 && p.vatCents <= p.grossCents && p.netCents >= 0, JSON.stringify(p))
  }
  const fromJanuary = correctionCase({ vat: M1_VAT, prepayments: M1_STEPS, ledgerFrom: 1, shopPayments: [['2025-01-03', 15539], ...M1_PAYMENTS], override: 1000000 })
  // Der Rest nach dem Erfassten (1.551,51 € mit 222,92 €) trägt höchstens das Verhältnis eines Monats zuzüglich 19 %, also
  // 19/119; der Monat selbst ist je Cent gerundet (73,51 € auf 460,40 €), auf 8.448,49 € sind das bis zu 2 Cent mehr.
  const restVat = fromJanuary.c.prepayment.vatCents - 22292
  assert.ok(restVat * 119 <= (1000000 - 155151) * 19 + 2 * 119, `Steuer des Rests ${restVat} über 19/119`)
  assert.deepEqual(fromJanuary.c.prepayment, { grossCents: 1000000, netCents: M1_NET, vatCents: 1000000 - M1_NET, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

// Durchsicht #935, S1: Option bis Januar mit einer Stufe −100,00 € netto im Januar, sonst steuerfrei, Konto ab Juni. Eine
// Korrektur über 0,00 € hat keine Steuer; vorher −19,00 € (die Gutschrift des angenommenen Januar vorweg verrechnet).
test('#935: Korrektur 0,00 €: keine Steuer, auch mit einer Gutschrift in einem angenommenen Monat (S1)', () => {
  const vat: TenancyVatStep[] = [
    { from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2025-02', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const prepayments = [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-01', monthlyCents: -10000 }, { from: '2025-02', monthlyCents: 30000 }]
  const zero = correctionCase({ vat, prepayments, paid: monthsPaid(6, 12, () => 30000), override: 0 })
  assert.deepEqual(zero.c.prepayment, { grossCents: 0, netCents: 0, vatCents: 0, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})

// Absicherung (Durchsicht #935, K1): schon vor #935 grün, hält die Klassenregel für den Korrekturzweig fest.
test('#935: eine Behandlung im Jahr, Soll erreicht: Jahreskorrektur mit der Steuer des Solls, das Mehr im selben Verhältnis', () => {
  // Option ab 2024 (eine Klasse), zuzüglich, 12 × 357,00 €; Teilzahlungen runden je Teil. Korrektur über das Soll: 684,00 €;
  // 357,00 € darüber: 57,00 € mehr.
  const paid = monthsPaid(6, 12, (m) => (m === 9 ? 20000 : m === 10 ? 51400 : 35700))
  const exact = correctionCase({ optedFrom: '2024-01', onTop: true, paid, override: 428400 })
  assert.deepEqual(exact.c.prepayment, { grossCents: 428400, netCents: 360000, vatCents: 68400, invoiced: true, openGrossCents: 0, openVatCents: 0 })
  const more = correctionCase({ optedFrom: '2024-01', onTop: true, paid, override: 464100 })
  assert.deepEqual(more.c.prepayment, { grossCents: 464100, netCents: 390000, vatCents: 74100, invoiced: true, openGrossCents: 0, openVatCents: 0 })
})
