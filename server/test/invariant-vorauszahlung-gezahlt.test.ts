// Invariante zu #790 (zweite Durchsicht M1): Keine Zahlung wird zweimal angerechnet, keine geht verloren, gleich ob die
// Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen ansetzt, ob vor oder nach dem Ende des Zeitraums
// abgeschlossen wird und ob der Mieter danach noch zahlt (auch mit Monat laut Verwendungszweck, § 366 Abs. 1 BGB).
//
// Zufällige Bestände mit festem Startwert: ein Mietverhältnis über 2025, Zahlungen ganz, teilweise oder gar nicht,
// Abschluss mit Wahl (oder einer Jahreskorrektur von Hand unter dem Gezahlten), Versand, danach weitere Zahlungen. Dann gilt für jeden Mieter:
//   Σ Zahlungen (Miete und Abrechnung, Auszahlungen negativ) − nicht zugeordnete + offen aus der Abrechnung (Guthaben negativ) + Rückstand im Mietkonto + nicht einforderbare, aber
//   angerechnete Vorauszahlungen (`creditedAsPaid`, angerechnet − gezahlt) = Kaltmiete des Zeitraums + Anteil an den Kosten.
// Mehr Startwerte mit INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { ledgerStatementsFor } from '../src/ledgerStatements.ts'
import { laterPrepayments } from '../src/laterPrepayments.ts'
import { claimsOfStock, withArrearsOffsets } from '../src/settlementClaims.ts'
import { makeRng } from '../testing/rentStock.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 150)
const PERIOD = calendarPeriod(2025)
const pad = (n: number): string => String(n).padStart(2, '0')

for (let seed = FROM; seed <= TO; seed++) {
  test(`#790 Invariante: keine Zahlung doppelt oder verloren (Startwert ${seed})`, () => {
    const rnd = makeRng(seed * 104729 + 7)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const base = int(30, 80) * 1000
    const prepay = int(5, 20) * 1000
    const cost = int(0, 30) * 10000
    // Fünfte Durchsicht KANN: auch ein laufendes Mietverhältnis, das 2026 weiter Miete zahlt (bis Juni, mit oder ohne Monat).
    const running = rnd() < 0.4
    const tenancy: SnapshotTenancy = {
      id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-01-01', end: running ? null : '2025-12-31',
      prepayments: [{ from: '2025-01', monthlyCents: prepay }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: base }],
    }
    // Vierte Durchsicht M1: Erfasst wird manchmal erst ab einem späteren Monat. Die Monate davor hat der Mieter außerhalb
    // von Mietfuchs bezahlt (`outside`); das Mietkonto kennt sie nicht und darf aus ihnen kein Geld machen.
    const first = rnd() < 0.3 ? int(2, 9) : 1
    const outside = (first - 1) * (base + prepay)
    const later2026 = running ? 6 * (base + prepay) : 0
    const limit = 12 * (base + prepay) - outside + later2026
    let total = 0
    let seq = 0
    const payments: SnapshotPayment[] = []
    const pay = (date: string, wanted: number, designatedMonth?: string): void => {
      const cents = Math.min(wanted, limit - total)
      if (cents <= 0) return
      total += cents
      payments.push({ id: `p${pad(++seq)}`, tenancyId: 't', date, amountCents: cents, kind: 'rent', ...(designatedMonth ? { designatedMonth } : {}) })
    }
    // Der erste erfasste Monat ist gezahlt: Das Mietkonto führt erst ab der ersten erfassten Zahlung (`ledgerStart`), davor
    // weiß es nichts.
    pay(`2025-${pad(first)}-03`, base + prepay)
    for (let m = first + 1; m <= 12; m++) {
      const r = rnd()
      if (r < 0.6) pay(`2025-${pad(m)}-03`, base + prepay)
      else if (r < 0.8) pay(`2025-${pad(m)}-03`, int(1, base + prepay - 1))
    }
    // Abschluss nach dem Ende oder schon im Oktober (Durchsicht S2, P5).
    const early = rnd() < 0.3
    const closeDay = early ? '2025-10-20' : '2026-02-15'
    const source = (list: SnapshotPayment[], t: SnapshotTenancy): SnapshotSource => ({
      units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
      tenancies: [t],
      costItems: cost === 0 ? [] : [{ id: 'g', period: PERIOD, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: cost, key: 'area' }],
      meters: [], readings: [], payments: list, closedSettlements: [],
    })
    const known = payments.filter((p) => p.date <= closeDay)
    const live = computeSettlement(snapshotOf(source(known, tenancy), 2025), { asOf: closeDay })
    // „hand“: eine Jahreskorrektur von Hand unter dem Gezahlten (Hinweis `prepayment.override-below-paid`).
    const r = rnd()
    const choice = r < 0.45 ? 'paid' : r < 0.85 ? 'agreed' : 'hand'
    const arrear = live.prepaymentArrears?.find((a) => a.tenancyId === 't')
    const overrideCents = choice === 'hand' ? Math.max(0, (arrear?.paidCents ?? 12 * prepay) - int(1, prepay)) : arrear && choice === 'paid' ? arrear.paidCents : null
    const closedTenancy: SnapshotTenancy = overrideCents === null ? tenancy : { ...tenancy, prepaymentOverrides: { [PERIOD]: overrideCents } }
    const frozen = computeSettlement(snapshotOf(source(known, closedTenancy), 2025), { asOf: closeDay })
    const st = frozen.statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung')
    const share = st.prepaymentCents - st.balanceCents
    // Danach zahlt der Mieter noch, mit oder ohne Monat laut Verwendungszweck; läuft das Mietverhältnis, auch die Mieten 2026.
    if (running) {
      for (let m = 1; m <= 6; m++) if (rnd() < 0.8) pay(`2026-${pad(m)}-02`, base + prepay, rnd() < 0.5 ? `2026-${pad(m)}` : undefined)
    }
    for (let k = int(0, 3); k > 0; k--) {
      pay(`2026-03-${pad(int(1, 28))}`, int(1, base + prepay), rnd() < 0.4 ? `2025-${pad(int(first, 12))}` : undefined)
    }
    // Zahlungen der Art „Abrechnung“ (dritte Durchsicht M1): Nachzahlung gezahlt oder Guthaben ausgezahlt, ganz, zur Hälfte
    // oder zu viel, selten in der anderen Richtung, mit oder ohne Bestimmung (§ 366 Abs. 1 BGB).
    const due = -st.balanceCents
    const settlementPayments: (SnapshotPayment & { designatedSettlement?: string })[] = []
    for (let k = int(0, 2); k > 0; k--) {
      const factor = [0.5, 1, 1.3][int(0, 2)] ?? 1
      const sign = (due < 0 ? -1 : 1) * (rnd() < 0.15 ? -1 : 1)
      const cents = sign * Math.max(1, Math.round(Math.abs(due === 0 ? prepay : due) * factor))
      settlementPayments.push({ id: `s${k}`, tenancyId: 't', date: `2026-04-${pad(int(1, 28))}`, amountCents: cents, kind: 'settlement', ...(rnd() < 0.5 ? { designatedSettlement: 'objekt:h|2025-01' } : {}) })
    }
    const settled = settlementPayments.reduce((a, p) => a + p.amountCents, 0)
    payments.push(...settlementPayments)
    payments.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const asOf = '2026-06-30'
    const now = snapshotOf(source(payments, closedTenancy), 2026)
    const closed = [{ period: PERIOD, sentAt: '2026-02-20', settlement: frozen }]
    const statements = ledgerStatementsFor(now, closed, [], asOf, 'h')
    const claims = claimsOfStock({
      properties: [{ id: 'h' }],
      heatingPlants: [],
      closedSettlements: [{ ...closed[0]!, propertyId: 'h', closedAt: `${closeDay}T10:00:00.000Z` }],
      closedHeatingSettlements: [],
      payments: payments.map((p) => ({ ...p, kind: p.kind ?? 'rent' })),
      laterPrepayments: laterPrepayments(now, statements, asOf),
    })
    const claimOpen = claims.open.reduce((a, o) => a + o.openCents, 0)
    const unassigned = claims.unassigned.reduce((a, u) => a + u.cents, 0)
    // Nicht zugeordnet ist nur, was über das Geschuldete hinausgeht: Der Mieter schuldet die Nachzahlung, der Vermieter
    // Guthaben und nachgezahlte Vorauszahlungen (`laterPrepaymentCents`); jede Seite für sich.
    const later = claims.open[0]?.laterPrepaymentCents ?? 0
    const sum = (list: typeof settlementPayments) => list.reduce((a, p) => a + Math.abs(p.amountCents), 0)
    const byTenant = sum(settlementPayments.filter((p) => p.amountCents > 0))
    const toTenant = sum(settlementPayments.filter((p) => p.amountCents < 0))
    // Eine dieser Abrechnung zugeordnete Zahlung gegen die Richtung des Ergebnisses (etwa nach Wiederöffnen umgekehrt)
    // zählt ganz beim Posten und schafft der Gegenseite Platz; eine Auszahlung bei einer Nachzahlung erst, nachdem sie das
    // Nachgezahlte getilgt hat. Ohne Zuordnung zählt nur die Richtung.
    const designatedBy = sum(settlementPayments.filter((p) => p.amountCents > 0 && p.designatedSettlement))
    const designatedTo = sum(settlementPayments.filter((p) => p.amountCents < 0 && p.designatedSettlement))
    const againstBy = due < 0 ? designatedBy : 0
    const againstTo = due > 0 ? Math.max(0, designatedTo - later) : 0
    const capBy = Math.max(0, due) + againstTo
    const capTo = Math.max(0, -due) + later + againstBy
    assert.equal(unassigned, Math.max(0, byTenant - againstBy - capBy) - Math.max(0, toTenant - againstTo - capTo),
      `nicht zugeordnet nur das Zuviel (Ergebnis ${due}, nachgezahlt ${later}, vom Mieter ${byTenant}, an den Mieter ${toTenant}, davon zugeordnet ${designatedBy}/${designatedTo})`)
    const ledger = rentLedger(now, { asOf, statements })
    // Der Ausgleich mit dem Rückstand (fünfte Durchsicht S1) ist höchstens das Nachgezahlte und höchstens der Rückstand.
    const arrearsOfT = [...ledger.rows.map((x) => [x.tenancyId, x.arrearsCents] as const), ...ledger.carriedOnly.map((x) => [x.tenancyId, x.openCents] as const)]
      .find(([id]) => id === 't')?.[1] ?? 0
    const offset = withArrearsOffsets(claims.open, new Map([['t', Math.max(0, arrearsOfT)]])).reduce((a, o) => a + (o.rentArrearsOffsetCents ?? 0), 0)
    assert.ok(offset <= later && offset <= Math.max(0, arrearsOfT) && offset <= Math.max(0, -claimOpen), `Ausgleich ${offset} über Nachgezahltem ${later}, Rückstand ${arrearsOfT} oder Guthaben ${claimOpen}`)
    const creditedAsPaid = [...ledger.rows, ...ledger.carriedOnly].flatMap((c) => c.notDemandable).filter((n) => n.reason === 'creditedAsPaid').reduce((a, n) => a + (n.differenceCents ?? 0), 0)
    assert.equal(outside + total + settled - unassigned + claimOpen + ledger.totals.openCents + creditedAsPaid, 12 * base + share + later2026,
      `${running ? 'laufend, ' : ''}Wahl ${choice}${early ? ', früh' : ''}, erfasst ab Monat ${first}: gezahlt ${total}, Abrechnung ${settled}, nicht zugeordnet ${unassigned}, offen ${claimOpen}, Rückstand ${ledger.totals.openCents}, angerechnet ohne Zahlung ${creditedAsPaid}`)
  })
}

// Vierte Durchsicht M1: Abschluss vor dem Beginn der Erfassung. Das Mietkonto wird erst ab März 2026 geführt; die
// Abrechnung 2025 setzt die vereinbarten Vorauszahlungen oder eine Jahreskorrektur von Hand darunter an. Zahlt der Mieter
// danach genau das Geschuldete (die Mieten ab März, mit oder ohne Monat laut Verwendungszweck, und das Ergebnis der
// Abrechnung, mit oder ohne Bestimmung), ist nichts nachgezahlt und nichts offen: kein Rückstand, kein offener Posten,
// nichts nicht zugeordnet. Monate vor der Erfassung sind kein Geld, das der Mieter gezahlt hätte.
for (let seed = FROM; seed <= TO; seed++) {
  test(`#790 Invariante: Abschluss vor der Erfassung, genau das Geschuldete gezahlt, nichts offen (Startwert ${seed})`, () => {
    const rnd = makeRng(seed * 7919 + 790)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const base = int(30, 80) * 1000
    const prepay = int(5, 20) * 1000
    const cost = int(0, 30) * 10000
    const override = rnd() < 0.5 ? null : 12 * prepay - int(1, 3) * prepay
    const tenancy: SnapshotTenancy = {
      id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2024-01-01', end: null,
      prepayments: [{ from: '2024-01', monthlyCents: prepay }], prepaymentOverrides: override === null ? {} : { [PERIOD]: override },
      baseRents: [{ from: '2024-01', monthlyCents: base }],
    }
    const source = (list: SnapshotPayment[]): SnapshotSource => ({
      units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
      tenancies: [tenancy],
      costItems: cost === 0 ? [] : [{ id: 'g', period: PERIOD, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: cost, key: 'area' }],
      meters: [], readings: [], payments: list, closedSettlements: [],
    })
    const closeDay = '2026-02-15'
    const frozen = computeSettlement(snapshotOf(source([]), 2025), { asOf: closeDay })
    const st = frozen.statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung')
    const due = -st.balanceCents
    const payments: (SnapshotPayment & { designatedSettlement?: string })[] = []
    for (let m = 3; m <= 6; m++) {
      payments.push({ id: `r${m}`, tenancyId: 't', date: `2026-${pad(m)}-02`, amountCents: base + prepay, kind: 'rent', ...(rnd() < 0.5 ? { designatedMonth: `2026-${pad(m)}` } : {}) })
    }
    if (due !== 0) {
      payments.push({ id: 's', tenancyId: 't', date: `2026-04-${pad(int(10, 28))}`, amountCents: due, kind: 'settlement', ...(rnd() < 0.5 ? { designatedSettlement: 'objekt:h|2025-01' } : {}) })
    }
    payments.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const asOf = '2026-06-30'
    const now = snapshotOf(source(payments), 2026)
    const closed = [{ period: PERIOD, sentAt: '2026-02-20', settlement: frozen }]
    const statements = ledgerStatementsFor(now, closed, [], asOf, 'h')
    const later = laterPrepayments(now, statements, asOf)
    const claims = claimsOfStock({
      properties: [{ id: 'h' }], heatingPlants: [],
      closedSettlements: [{ ...closed[0]!, propertyId: 'h', closedAt: `${closeDay}T10:00:00.000Z` }],
      closedHeatingSettlements: [],
      payments: payments.map((p) => ({ ...p, kind: p.kind ?? 'rent' })),
      laterPrepayments: later,
    })
    const ledger = rentLedger(now, { asOf, statements })
    const what = `Korrektur ${override ?? 'keine'}, Ergebnis ${due}`
    assert.deepEqual([...later], [], `${what}: nichts nachgezahlt`)
    assert.deepEqual(claims.open.map((o) => o.openCents).filter((c) => c !== 0), [], `${what}: kein offener Posten`)
    assert.deepEqual(claims.unassigned, [], `${what}: nichts nicht zugeordnet`)
    assert.equal(ledger.totals.openCents, 0, `${what}: kein Rückstand`)
  })
}
