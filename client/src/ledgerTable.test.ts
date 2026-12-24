// Die Listen des Mietkontos (#1139, #1140): Mietkonto je Mieter, sonstige Forderungen, Posten aus Abrechnungen und Kautionen.
// Alle Zahlen kommen aus der vorhandenen Rechnung; geprüft ist, dass Blatt und Datei nichts verschweigen, was die Seite sagt.
import { describe, expect, test } from 'vitest'
import type { RentLedger, RentLedgerRow, RentMonth, SettlementClaim, TenantClaimView } from './types'
import { depositTableRows, depositTableSpec } from './depositTable'
import type { DepositOverviewRow } from './depositOverview'
import { listCsv, listPlan } from './listExport'
import { claimTableSpec, ledgerTableRows, ledgerTableSpec, loosePaymentsText, openWithoutRow, settlementClaimTableSpec } from './ledgerTable'
import { carryText, closingLines, gapSpanText, possiblyMoreText, rentUnknownText } from './ledgerView'
import { foldSummary, needsAttention } from './ledgerFold'
import { applyTable, EMPTY_TABLE_STATE, groupTable, sumsText, type TableSpec, type TableState } from './tableView'

const plain = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')
const view = <R>(rows: readonly R[], spec: TableSpec<R>, s: Partial<TableState> = {}) => {
  const state = { ...EMPTY_TABLE_STATE, ...s }
  return { spec, state, result: applyTable(rows, spec, state) }
}
const records = <R>(v: ReturnType<typeof view<R>>): Record<string, string>[] => {
  const [head = '', ...body] = listCsv(v).replace('\ufeff', '').trimEnd().split('\r\n')
  const names = head.split(';')
  return body.map((l) => Object.fromEntries(l.split(';').map((c, i) => [names[i] ?? '', plain(c)])))
}

const month = (m: number, patch: Partial<RentMonth> = {}): RentMonth => ({
  month: m, sollCents: 100000, baseRentCents: 100000, prepaymentCents: 0, flatRateCents: 0, paidCents: 100000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0, ...patch,
}) as RentMonth
const months = (patch: (m: number) => Partial<RentMonth> = () => ({})) => Array.from({ length: 12 }, (_, i) => month(i + 1, patch(i + 1)))
const row = (id: string, patch: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: id, tenantName: `Mieter ${id}`, unitName: `Wohnung ${id}`, months: months(), sollYearCents: 1200000, baseRentYearCents: 1200000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 1200000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 1200000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0, ...patch,
})
const ledger: RentLedger = {
  year: 2026, asOf: '2026-12-31',
  rows: [
    row('A'),
    row('B', { paidYearCents: 1000000, arrearsCents: 200000, closingBalanceCents: -230000, openingBalanceCents: -30000, notDemandableCents: 30000 }),
    row('C', { paidYearCents: 1250000, closingBalanceCents: 50000, settlementYearCents: -4000 }),
    row('D', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0 }),
    row('E', { months: months((m) => (m < 4 ? { status: 'notRecorded', paidCents: 0 } : m === 12 ? { status: 'notDue', paidCents: 0, deferredCents: 100000 } : {})), paidYearCents: 800000, closingBalanceCents: -100000, ledgerStart: '2026-04-01' }),
    row('F', { sollYearCents: 0, paidYearCents: 0, months: [] }),
  ],
  settlementOnly: [{ tenancyId: 'S', tenantName: 'Alt', unitName: 'EG', settlementYearCents: 7000 }, { tenancyId: 'T', tenantName: 'Weg', unitName: 'OG', settlementYearCents: 1000 }],
  carriedOnly: [{ tenancyId: 'T', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 12300, notDemandableCents: 0, notDemandable: [] }],
  totals: { sollYearCents: 6000000, paidYearCents: 4250000, settlementYearCents: 4000, openCents: 212300, notDemandableCents: 30000 },
}

// #1119: ab Juli führt ein anderes Programm die Mieten; G hat davor alles gezahlt, H noch 500 € offen, bei I ist nichts geführt
test('Mieten in einem anderen Programm: nur das eigene Soll, kein „nicht erfasst“ und kein „bezahlt“', () => {
  const away = (from: number) => months((m) => (m >= from ? { status: 'notRecorded', paidCents: 0 } : {}))
  const rows = ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [
    row('G', { months: away(7), paidYearCents: 620000, rentElsewhere: { from: '2026-07', sollCents: 600000, unclaimedCents: 20000 } }),
    row('H', { months: away(7), paidYearCents: 550000, arrearsCents: 50000, closingBalanceCents: -50000, rentElsewhere: { from: '2026-07', sollCents: 600000 } }),
    row('I', { months: away(1), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } }),
  ] }, { claims: [], plans: [], currentYear: 2026 })
  const spec = ledgerTableSpec(2026)
  const [g, h, i] = records(view(rows, spec))
  expect(g).toMatchObject({ 'Soll 2026 (EUR)': '6000,00', 'gezahlt (EUR)': '6200,00', 'Rückstand (EUR)': '0,00', Status: 'nichts offen erfasst' })
  expect(g?.['Hinweis']).toBe('Die Mieten ab Juli 2026 führen Sie in einem anderen Programm. Bis dahin gilt dieses Mietkonto. 200,00 € aus Zahlungen dieses Jahres sind keinem Monat zugeordnet, denn das Soll dieser Zeit führt das andere Programm. Sie zählen hier nicht als Guthaben.')
  expect(h).toMatchObject({ 'Soll 2026 (EUR)': '6000,00', 'Rückstand (EUR)': '500,00', Status: 'im Rückstand' })
  expect(i).toMatchObject({ 'Soll 2026 (EUR)': '', 'gezahlt (EUR)': '', 'Rückstand (EUR)': '', Status: 'in einem anderen Programm', 'Hinweis': 'Die Mieten führen Sie in einem anderen Programm.' })
  expect(rows.map((r) => r.standing)).toEqual(['even', 'arrears', 'elsewhere'])
})

// Die Januarmiete kam am 30.12. des Vorjahrs, ab Januar führt ein anderes Programm: Übertrag und Soll bleiben stehen
test('Mieten ab Januar in einem anderen Programm, Januar im Dezember gezahlt: Übertrag und Soll verschwinden nicht', () => {
  const paidBefore = row('J', {
    months: months((m) => (m > 1 ? { sollCents: 80000, status: 'notRecorded', paidCents: 0 } : { sollCents: 80000, paidCents: 80000 })), sollYearCents: 960000, paidYearCents: 0,
    openingBalanceCents: 80000, closingBalanceCents: 0, rentElsewhere: { from: '2026-01', sollCents: 880000 },
  })
  const [r] = records(view(ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [paidBefore] }, { claims: [], plans: [], currentYear: 2026 }), ledgerTableSpec(2026)))
  expect(r).toMatchObject({ 'Übertrag aus 2025 (EUR)': '800,00', 'Soll 2026 (EUR)': '800,00', 'gezahlt (EUR)': '0,00', Status: 'nichts offen erfasst' })
  expect(r?.['Hinweis']).toBe('Die Mieten führen Sie in einem anderen Programm. Hier stehen nur die 800,00 € Soll der Monate, die in diesem Mietkonto schon gezahlt sind.')
})

test('Verkauftes Objekt (#1161): Status und Hinweis nennen den Übergang, Geld ohne Monat wird gesagt', () => {
  const gone = row('V', { sollYearCents: 0, paidYearCents: 0, months: months(() => ({ sollCents: 0, paidCents: 0 })), rentTransfer: { from: '2025-07', whole: true } })
  const late = row('W', { sollYearCents: 600000, paidYearCents: 620000, rentTransfer: { from: '2026-07', unclaimedCents: 20000, olderCents: 30000 } })
  const [v, w] = records(view(ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [gone, late] }, { claims: [], plans: [], currentYear: 2026 }), ledgerTableSpec(2026)))
  expect(v).toMatchObject({ 'Rückstand (EUR)': '0,00', Status: 'nach dem Übergang' })
  expect(v?.['Hinweis']).toContain('Ab Juli 2025 gebührt die Miete dem Erwerber')
  expect(w).toMatchObject({ 'Soll 2026 (EUR)': '6000,00', 'gezahlt (EUR)': '6200,00', 'Rückstand (EUR)': '0,00' })
  expect(w?.['Hinweis']).toContain('200,00 € aus Zahlungen dieses Jahres sind keinem Monat zugeordnet, denn die Mieten nach dem Übergang gebühren dem Erwerber.')
  expect(w?.['Hinweis']).toContain('300,00 € aus Zahlungen ab Juli 2026 haben ältere offene Monate getilgt.')
  expect(w?.['Hinweis']).toContain('unter „Für Monat“')
  expect(v?.['Hinweis']).not.toContain('getilgt')
})

test('Ausdrücklich 0 € vereinbart, aber gezahlt: Das Guthaben steht da', () => {
  const rows = ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [row('K', { sollYearCents: 0, months: [], paidYearCents: 50000, closingBalanceCents: 50000 })] }, { claims: [], plans: [], currentYear: 2026 })
  expect(rows[0]).toMatchObject({ standing: 'credit', closingCents: 50000, paidCents: 50000, status: 'vorausbezahlt' })
})

describe('Wer schuldet mir gerade wie viel?', () => {
  const post = (tenancyId: string, openCents: number): SettlementClaim => ({
    key: `p${tenancyId}`, designation: 'a', tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: 'EG', tenancyEnd: null, label: 'Abrechnung 2025', source: {} as SettlementClaim['source'],
    periodTo: '2025-12-31', sentAt: '2026-03-01', closedOn: '2026-02-20', dueCents: openCents, openCents, payments: [],
  })
  const demand = (tenancyId: string, openCents: number, patch: Partial<TenantClaimView> = {}): TenantClaimView => ({
    designation: `f${tenancyId}`, tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: 'OG', kind: 'damage', label: 'Tür', date: '2026-02-01', amountCents: openCents, paidCents: 0, openCents, payments: [], ...patch,
  })
  const statements = [post('A', 30000), post('B', -12000), post('Z', 7000)]
  const demands = [demand('A', 5000), demand('C', 9900, { superseded: true }), demand('Y', 2500)]
  const rows = ledgerTableRows({ ...ledger, rows: ledger.rows.map((r) => (r.tenancyId === 'B' ? { ...r, notDemandable: [{ reason: 'creditedAsPaid' as const, label: '2024', cents: 30000 }] } : r)) }, { claims: [], yearStatements: statements, yearClaims: demands, plans: [], currentYear: 2026 })
  test('Nachzahlungen und sonstige Forderungen stehen je Mieter in eigenen Spalten und Summen', () => {
    const by = Object.fromEntries(records(view(rows, ledgerTableSpec(2026))).map((r) => [r['Mieter'], r]))
    expect(by['Mieter A']).toMatchObject({ 'Nachzahlungen offen (EUR)': '300,00', 'Forderungen offen (EUR)': '50,00' })
    expect(by['Mieter B']?.['Hinweis']).toContain('Zu erstatten: 120,00 €')
    expect(by['Mieter C']).toMatchObject({ 'Forderungen offen (EUR)': '' })
    expect(plain(sumsText(ledgerTableSpec(2026), rows))).toContain('Nachzahlungen offen 300,00 € · Forderungen offen 50,00 €')
  })
  test('wer keine Zeile hat, wird mit Betrag genannt, ebenso Zahlungen ohne Zeile', () => {
    expect(openWithoutRow(rows, statements, demands).map(plain)).toEqual(['Mieter Z, EG (70,00 € aus Abrechnungen offen)', 'Mieter Y, OG (25,00 € aus sonstigen Forderungen offen)'])
    expect(plain(loosePaymentsText([{ cents: 5000 }, { cents: -2000 }], 'ohne Abrechnung'))).toBe('2 Zahlungen ohne Abrechnung (50,00 € eingegangen, 20,00 € ausgezahlt)')
    expect(loosePaymentsText([], 'x')).toBeNull()
  })
  test('Blatt eines früheren Jahres sagt, von wann die Beträge sind; Mieter und Wohnung teilen sich eine Spalte', () => {
    const plan = listPlan(view(rows, ledgerTableSpec(2026, 2027)))
    expect(plan.notes[0]).toBe('Rückstand zum 31.12.2026; offene Nachzahlungen und Forderungen nach dem heutigen Stand.')
    expect(plan.columns.map((c) => c.label)).not.toContain('Wohnung')
    expect(plan.sections[0]?.groups[0]?.rows[0]?.cells[0]).toBe('Mieter A\nWohnung A')
  })
  test('Blatt: die Warnung kurz in der Zeile, die Erläuterung einmal darunter; kein Betrag im Status', () => {
    const plan = listPlan(view(rows, ledgerTableSpec(2026)))
    const labels = plan.columns.map((c) => c.label)
    expect(labels.filter((l) => l === 'Hinweis')).toHaveLength(1)
    expect(plan.notes).toHaveLength(1)
    expect(plan.notes[0]).toContain('§ 556 Abs. 3 Satz 3 BGB')
    const b = plan.sections[0]?.groups[0]?.rows.find((r) => r.key === 'B')?.cells ?? []
    expect(plain(b.at(-1))).toContain('Die Abrechnung 2024 rechnet 300,00 € Vorauszahlung als gezahlt an')
    expect(b.at(-1)).not.toContain('§ 556')
    expect(b.filter((c) => plain(c).startsWith('2.000,00'))).toHaveLength(1)
  })
})

describe('Mietkonto je Mieter', () => {
  const rows = ledgerTableRows(ledger, { claims: [], plans: [{ tenancyId: 'B', text: 'Ratenvereinbarung: Rest 50 €' }], currentYear: 2026 })
  const spec = ledgerTableSpec(2026)
  const by = Object.fromEntries(records(view(rows, spec)).map((r) => [r['Mieter'], r]))
  test('Soll, gezahlt, Rückstand, vorausbezahlt und Stand wie auf der Karte', () => {
    expect(by['Mieter B']).toMatchObject({ 'Übertrag aus 2025 (EUR)': '-300,00', 'Soll 2026 (EUR)': '12000,00', 'gezahlt (EUR)': '10000,00', 'Rückstand (EUR)': '2000,00', 'nicht mehr einzeln einforderbar (EUR)': '300,00', 'Stand 31.12.2026 (EUR)': '-2300,00', 'Status': 'im Rückstand', 'Hinweis': 'Ratenvereinbarung: Rest 50 €' })
    expect(by['Mieter C']).toMatchObject({ 'vorausbezahlt (EUR)': '500,00', 'gezahlt aus Abrechnungen (EUR)': '-40,00', 'Status': 'vorausbezahlt' })
    expect(by['Mieter A']).toMatchObject({ 'Rückstand (EUR)': '0,00', 'Status': 'vollständig bezahlt', 'Hinweis': '' })
  })
  test('„nicht erfasst“ bleibt „nicht erfasst“: keine 0 und kein „bezahlt“', () => {
    expect(by['Mieter D']).toMatchObject({ 'gezahlt (EUR)': '', 'Rückstand (EUR)': '', 'Stand 31.12.2026 (EUR)': '', 'Status': 'nicht erfasst' })
    const note = plain(rows.find((r) => r.tenancyId === 'E')?.notes.join(' '))
    expect(note).toContain('3 Monate nicht erfasst')
    expect(note).toContain('gestundet (Ratenvereinbarung) 1.000,00 €')
    expect(by['Mieter F']).toMatchObject({ 'Soll 2026 (EUR)': '', 'Status': 'keine Kaltmiete hinterlegt' })
  })
  test('Ausgezogene mit offenem Saldo oder Zahlung aus einer Abrechnung stehen dabei, jeder einmal', () => {
    expect(rows.map((r) => r.tenancyId)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'T', 'S'])
    expect(by['Weg']).toMatchObject({ 'Soll 2026 (EUR)': '', 'Rückstand (EUR)': '123,00', 'gezahlt aus Abrechnungen (EUR)': '10,00', 'Status': 'im Rückstand, ausgezogen am 30.06.2025' })
  })
  test('die Summe des Rückstands ist die der Kachel, und die Summe nennt, was nicht erfasst ist', () => {
    const sums = plain(sumsText(spec, rows))
    expect(sums).toContain('Rückstand 2.123,00 €')
    expect(sums).toContain('gezahlt 42.500,00 € (bei 2 Mietverhältnissen nicht oder nur teilweise erfasst)')
  })
  test('nur Mieter im Rückstand; gruppiert nach Stand', () => {
    expect([...view(rows, spec, { filters: ['arrears'] }).result.shown]).toEqual(['B', 'T'])
    const v = view(rows, spec, { group: 'standing' })
    expect((groupTable(spec, v.state, v.result) ?? []).map((g) => `${g.label} ${g.count}`)).toEqual(['Im Rückstand 2', 'Vorausbezahlt 1', 'Kein Rückstand 3', 'Nicht erfasst 2'])
  })
})

// Durchsicht zu #1288
test('Ausgezogen ohne durchgehende Kaltmiete: weder Stand noch „vorausbezahlt“', () => {
  const one = (r: RentLedgerRow) => ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [r] }, { claims: [], currentYear: 2026, plans: [] })[0]
  const base = { ...(ledger.rows[0] ?? expect.fail()), arrearsCents: 0, notDemandableCents: 0, months: [], openingBalanceCents: 600000, closingBalanceCents: 1200000, rentUnknown: true as const }
  expect(one(base)).toMatchObject({ standing: 'unknown', status: 'Kaltmiete nicht durchgehend hinterlegt', openingCents: null, closingCents: null })
  expect(one({ ...base, sollYearCents: 0 })).toMatchObject({ standing: 'unknown', status: 'keine Kaltmiete hinterlegt', closingCents: null })
  // Ausdrücklich 0 €: nichts fehlt, also weder Aufforderung noch „keine Kaltmiete hinterlegt“
  const zero = { ...base, sollYearCents: 0, openingBalanceCents: 0, closingBalanceCents: 0, rentUnknown: undefined, zeroRent: true as const }
  expect(one(zero)).toMatchObject({ standing: 'even', status: '0 € Kaltmiete hinterlegt' })
  expect([needsAttention(zero, undefined), needsAttention({ ...zero, zeroRent: undefined }, undefined)]).toEqual([false, true])
  expect(one({ ...zero, rentUnknown: true })).toMatchObject({ standing: 'unknown' })
  expect([closingLines(base, 2026), carryText(base, 2026)]).toEqual([[], null])
  expect(foldSummary(base, 2026)).not.toContain('Stand')
  // Aufgeklappt, damit der Weg zum Eintragen zu sehen ist
  expect(needsAttention(base, undefined)).toBe(true)
})

// #1288
test('Zu viel gezahlte Miete eines früher Ausgezogenen steht mit Stand und Herkunftsjahr in der Liste, nicht als Rückstand', () => {
  const [r] = records(view(ledgerTableRows({ ...ledger, settlementOnly: [], carriedOnly: [], rows: [], creditOnly: [{ tenancyId: 'W', tenantName: 'Weg', unitName: 'OG', end: '2025-04-30', creditCents: 59000, years: [2024, 2025] }] }, { claims: [], plans: [], currentYear: 2026 }), ledgerTableSpec(2026)))
  expect(r).toMatchObject({ 'Rückstand (EUR)': '', 'Stand 31.12.2026 (EUR)': '590,00', 'Status': 'zu viel gezahlt, ausgezogen am 30.04.2025', 'Hinweis': 'Mehr Miete gezahlt als bis zum Mietende vereinbart, aus den Jahren 2024 und 2025.' })
})

test('Sonstige Forderungen: Zahlungen, Raten, Verjährung und „abgelöst“ stehen dabei; Abgelöstes zählt nicht', () => {
  const claim = (patch: Partial<TenantClaimView>): TenantClaimView => ({
    designation: 'forderung:1', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', kind: 'damage', label: 'Schaden: Tür', date: '2026-02-01', amountCents: 30000, paidCents: 10000, openCents: 20000,
    payments: [{ paymentId: 'p', date: '2026-03-01', cents: 10000 }], ...patch,
  })
  const rows = [claim({ limitation: { rule: 'regular' } as TenantClaimView['limitation'] }), claim({ designation: 'forderung:2', label: 'Alt', kind: 'arrears', amountCents: 50000, openCents: 0, payments: [], superseded: true }), claim({ designation: 'forderung:3', label: 'Schlüssel', openCents: -500, payments: [] })]
  const spec = claimTableSpec('2026-04-20')
  const [first, second] = records(view(rows, spec))
  expect(first).toMatchObject({ Mieter: 'Becker', Forderung: 'Schaden: Tür', 'Betrag (EUR)': '300,00', 'noch offen (EUR)': '200,00', Stand: 'offen 200,00 €' })
  expect(first?.['Hinweis']).toContain('gezahlt 100,00 € am 01.03.2026')
  expect(first?.['Hinweis']).toContain('Verjährt je Monat')
  expect(second).toMatchObject({ Stand: 'abgelöst', 'noch offen (EUR)': '' })
  // #1250: die Nummer als letzte Spalte der CSV, im Druck im Hinweis; ohne Nummern druckt die Liste wie bisher
  const numbered = view([claim({ number: 'RE 12' }), claim({ designation: 'forderung:4' })], spec)
  expect(Object.keys(records(numbered)[0] ?? {}).at(-1)).toBe('Nummer')
  expect(records(numbered).map((r) => r['Nummer'])).toEqual(['RE 12', ''])
  expect(listPlan(numbered).columns.map((c) => c.label)).not.toContain('Nummer')
  expect(JSON.stringify(listPlan(numbered))).toContain('Nummer RE 12.')
  expect(JSON.stringify(listPlan(view(rows, spec)))).not.toContain('Nummer')
  // Zu viel Gezahltes mindert nicht, was andere schulden (wie im Ordner des Mieters)
  expect(plain(sumsText(spec, rows))).toBe('Noch offen 200,00 € · Zu erstatten 5,00 €')
})

test('Nachzahlungen und Guthaben: was offen ist und was zu erstatten ist, getrennt', () => {
  const claim = (patch: Partial<SettlementClaim>): SettlementClaim => ({
    key: 'a', designation: 'a', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', tenancyEnd: null, label: 'Betriebskostenabrechnung 2025', source: { kind: 'property', period: '2025-01' } as unknown as SettlementClaim['source'],
    periodTo: '2025-12-31', sentAt: '2026-03-01', closedOn: '2026-02-20', dueCents: 30000, openCents: 30000, payments: [], ...patch,
  })
  const rows = [claim({}), claim({ key: 'b', tenantName: 'Alt', dueCents: -12000, openCents: -12000, rentArrearsOffsetCents: 2000 })]
  const [a, b] = records(view(rows, settlementClaimTableSpec))
  expect(a).toMatchObject({ Mieter: 'Becker', Abrechnung: 'Betriebskostenabrechnung 2025', 'versandt am': '01.03.2026', 'Ergebnis (EUR)': '300,00', Stand: '300,00 € offen' })
  expect(b).toMatchObject({ 'Ergebnis (EUR)': '-120,00', Stand: '100,00 € zu erstatten' })
  expect(b?.['Hinweis']).toContain('gleichen sich mit dem Rückstand')
  const printed = listPlan(view(rows, settlementClaimTableSpec))
  expect(plain(JSON.stringify(printed)).split('Guthaben 120,00 €')).toHaveLength(2)
  expect(plain(sumsText(settlementClaimTableSpec, rows))).toBe('Nachzahlungen offen 300,00 € · Guthaben zu erstatten 100,00 €')
})

describe('Kautionen', () => {
  const deposit = (id: string, patch: Partial<DepositOverviewRow> = {}): DepositOverviewRow => ({
    tenancyId: id, tenantName: `Mieter ${id}`, unitName: 'EG', period: 'seit 01.01.2020', agreedCents: 150000, formLabel: 'Barkaution', form: 'other', derived: true, statusLabel: 'erhalten', standing: 'received', receivedCents: 150000, interestCents: 0, outCents: 0, handedOverCents: 0,
    balanceCents: 150000, missingCents: null, hold: null, payoutCents: null, unsettled: false, ended: false, attention: null, storedHeld: false, liable: false, notes: [], entries: [], ...patch,
  })
  const parts = [
    { id: 'p1', name: 'Süd', rows: [deposit('1'), deposit('2', { attention: 'settle', notes: ['ausgezogen am 01.02.2026, Kaution noch nicht abgerechnet'] })] },
    { id: 'p2', name: 'Nord', rows: [deposit('3', { derived: false, receivedCents: null, interestCents: null, outCents: null, balanceCents: null, storedHeld: true })] },
  ]
  const rows = depositTableRows(parts)
  const spec = depositTableSpec(parts)
  test('Stand laut Buchungen; ohne Buchung keine Zahl, sondern der Vermerk, und die Summe sagt es', () => {
    const [, two, three] = records(view(rows, spec))
    expect(two?.['Hinweis']).toBe('abrechnen. ausgezogen am 01.02.2026, Kaution noch nicht abgerechnet')
    expect(three).toMatchObject({ Objekt: 'Nord', 'Vereinbart (EUR)': '1500,00', 'Stand laut Buchungen (EUR)': '', Hinweis: 'keine Kautionsbuchung' })
    expect(plain(sumsText(spec, rows))).toBe('Stand laut Buchungen 3.000,00 € (1 Kaution ohne Buchung zählt nicht mit)')
    expect(sumsText(spec, rows.slice(2))).toBeNull()
  })
  test('nach Objekt geteilt steht das Objekt nur in der Überschrift', () => {
    const v = view(rows, spec)
    const plan = listPlan(v, parts.map((p) => ({ title: p.name, rows: v.result.rows.filter((r) => r.partId === p.id) })))
    expect(plan.columns.map((c) => c.label)).not.toContain('Objekt')
    expect(plan.sections.map((s) => s.title)).toEqual(['Süd', 'Nord'])
  })
  test('bei einem Objekt steht es nur im Kopf des Blatts, in der CSV weiter in jeder Zeile', () => {
    const one = depositTableSpec(parts.slice(0, 1))
    const v = view(depositTableRows(parts.slice(0, 1)), one)
    expect(listPlan(v).columns.map((c) => c.label)).not.toContain('Objekt')
    expect(records(v)[0]?.['Objekt']).toBe('Süd')
  })
  test('was zu tun ist, als Filter', () => {
    expect([...view(rows, spec, { filters: ['todo'] }).result.shown]).toEqual(['p1:2'])
  })
})

const GAP = { from: '2024-01', to: '2024-12', possiblyMoreCents: 720000 }
test('#1297: Möglicher Mehrbetrag steht als Hinweis in Blatt und Datei, in keiner Zahl; Ausgezogene bekommen dafür eine Zeile', () => {
  const l: RentLedger = { ...ledger, rentGaps: [
    { ...GAP, tenancyId: 'A', tenantName: 'Mieter A', unitName: 'Wohnung A', end: null }, { ...GAP, tenancyId: 'T', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30' },
    { ...GAP, tenancyId: 'Z', tenantName: 'Fort', unitName: 'DG', end: '2025-09-30' },
  ] }
  const rows = ledgerTableRows(l, { claims: [], plans: [], currentYear: 2026 })
  const spec = ledgerTableSpec(2026)
  const text = 'Es können etwa 7.200,00 € mehr offen sein, weil für 2024 keine Kaltmiete eingetragen ist.'
  const hints = Object.fromEntries(records(view(rows, spec)).filter((r) => r['Hinweis']?.includes(text)).map((r) => [r['Mieter'], [r['Rückstand (EUR)'], r['Status']]]))
  expect(hints).toEqual({ 'Mieter A': ['0,00', 'vollständig bezahlt'], Weg: ['123,00', 'im Rückstand, ausgezogen am 30.06.2025'], Fort: ['', 'Rückstand möglich, ausgezogen am 30.09.2025'] })
  const sums = (r: typeof rows) => plain(sumsText(spec, r))
  expect(sums(rows)).toBe(sums(ledgerTableRows(ledger, { claims: [], plans: [], currentYear: 2026 })))
})

test('#1297: Zeitraum ohne Kaltmiete in Worten; neben einem Rückstand ist der Rückstand unsicher', () => {
  expect([['2024-01', '2024-12'], ['2023-01', '2024-12'], ['2024-03', '2024-03'], ['2024-03', '2025-02']].map(([from = '', to = '']) => gapSpanText({ from, to }))).toEqual(['2024', '2023 bis 2024', 'März 2024', 'März 2024 bis Februar 2025'])
  // Keine Obergrenze: Zu 800 € im Monat, Kaltmiete ab 2026 und Zahlungen nur 2024 nennt sie im Februar 2027 4.800 €, offen sind
  // neben dem Rückstand von 6.400 € noch 14.400 € (Zahlen in calc-mietkonto-uebertrag.test.ts)
  const text = plain(possiblyMoreText({ from: '2024-01', to: '2025-12', possiblyMoreCents: 480000 }))
  expect(text).toBe('Es können etwa 4.800,00 € mehr offen sein, weil für 2024 bis 2025 keine Kaltmiete eingetragen ist. Genau lässt es sich erst sagen, wenn Sie sie nachtragen: Stammdaten → Mietverhältnis bearbeiten, ohne vereinbarte Kaltmiete mit 0 €.')
  expect(text).not.toMatch(/bis zu|höchstens/)
  expect(rentUnknownText(0)).toContain('Ob mehr Miete gezahlt ist als vereinbart')
  expect(rentUnknownText(5)).toBe('Die Kaltmiete ist nicht für die ganze Mietzeit hinterlegt. Der Rückstand ist deshalb unsicher.')
})
