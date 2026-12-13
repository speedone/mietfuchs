// Umsatzsteuer S1-6c (#316, Spezifikation 5.7, 5.8, 0.3 Nr. 1): Exporte, eingefrorener Stand, Vergleich und Steuerseite
// an Fall C1 (Laden mit Option, zuzüglich Umsatzsteuer, Vorauszahlungen in Rechnung gestellt; W1 und W2 Wohnungen).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'
import { EXPORT_VERSION, settlementExportCsv, settlementExportJson, frozenExportable } from '../src/settlementExport.ts'
import { OVERVIEW_CSV_HEADER, operatingRows, overviewCsv, overviewOf, overviewPart, frozenOverviewOf } from '../src/tenantOverview.ts'
import { compareWithFrozen } from '../src/settlementDiff.ts'
import { incomeCsv } from '../src/taxReceipts.ts'
import { settlementLedgerOf, settlementVatInYear } from '../src/settlementClaims.ts'
import type { SnapshotSource } from '../src/snapshot.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import type { Statement, TaxVatParts, TaxVatSoll, TenancyVatStep } from '../../shared/types.ts'
import { incomeLines, parkingIncome, type IncomeLineAmounts } from '../../shared/taxIncomeLines.ts'

const c1 = () => computeSettlement(snapshotOf(caseCOption(), VAT_CASE_YEAR))
const statementOf = (s: { statements: readonly Statement[] }, id: string): Statement => s.statements.find((st) => st.tenancyId === id) ?? assert.fail(`${id} fehlt`)
const frame = { closed: null, letters: {} }
const property = { id: 'objekt-1', name: 'Haus C' }

test('JSON version 2: totalShareCents bleibt Summe der Zeilen, balance aus charge', () => {
  assert.equal(EXPORT_VERSION, 2)
  const json = settlementExportJson({ ...c1(), ...frame }, property)
  assert.equal(json.version, 2)
  const laden = json.statements.find((st) => st.tenancyId === 't-laden') ?? assert.fail('Laden fehlt')
  assert.equal(laden.totalShareCents, 250400)
  assert.equal(laden.totalShareCents, laden.rows.reduce((a, r) => a + r.shareCents, 0))
  assert.equal(laden.balanceCents, 11900)
  assert.equal(laden.charge.costsCents, 273700)
  assert.equal(laden.balanceCents, laden.prepaymentCents - laden.charge.costsCents)
  assert.deepEqual([laden.charge.balance.netCents, laden.charge.balance.vatCents], [10000, 1900])
  assert.equal(laden.rows.find((r) => r.costItemId === 'hauswart')?.inputVatCents, 15200)
  assert.equal(laden.invoice, null)
  // Ein Wohnungsmieter: charge aus den alten Feldern (`chargeOf`), keine Steuer an den Zeilen
  const w1 = json.statements.find((st) => st.tenancyId === 't-w1') ?? assert.fail('W1 fehlt')
  assert.equal(w1.charge.costsCents, w1.totalShareCents)
  assert.equal(w1.charge.outputVatCents, 0)
  // Die enthaltene Steuer steht an jeder Zeile, wie in der Abrechnung (`distributeWithinShares`); ohne Angabe null.
  assert.equal(w1.rows.find((r) => r.costItemId === 'hauswart')?.inputVatCents, 12160)
  assert.equal(w1.rows.find((r) => r.costItemId === 'grundsteuer')?.inputVatCents, null)
})

test('Stand der Fassung 1 druckt über chargeOf: Export aus einem Abschluss ohne charge', () => {
  const s = c1()
  const old = { ...s, statements: s.statements.map(({ charge: _c, ...st }) => st) }
  const body = frozenExportable(old) ?? assert.fail('nicht exportierbar')
  const json = settlementExportJson({ ...body, period: s.period, deadline: s.deadline, closed: { closedAt: '2026-03-01T00:00:00.000Z', sentAt: null } }, property)
  const laden = json.statements.find((st) => st.tenancyId === 't-laden') ?? assert.fail('Laden fehlt')
  assert.equal(laden.charge.costsCents, laden.totalShareCents)
  assert.deepEqual(laden.charge.balance, { grossCents: laden.balanceCents, netCents: laden.balanceCents, vatCents: 0 })
})

test('Abrechnungs-CSV: Zeile Summe netto und Umsatzsteuer 19 %', () => {
  const csv = settlementExportCsv({ ...c1(), ...frame })
  const lines = csv.replace(/^﻿/, '').split('\r\n')
  const of = (tenant: string) => lines.filter((l) => l.startsWith(`${tenant};`)).map((l) => { const c = l.split(';'); return [c[4], c[10]] })
  const laden = of('t-laden').filter(([kind]) => kind !== 'Position')
  assert.deepEqual(laden, [
    ['Summe Ihrer Kosten', '2504,00'], ['Summe netto', '2300,00'], ['Umsatzsteuer 19 %', '437,00'], ['Summe brutto', '2737,00'],
    ['Geleistete Vorauszahlungen', '2856,00'], ['Vorauszahlungen netto', '2400,00'], ['Umsatzsteuer auf Vorauszahlungen', '456,00'], ['Guthaben', '119,00'],
  ])
  // Die Wohnung wie bisher
  assert.deepEqual(of('t-w1').filter(([kind]) => kind !== 'Position').map(([kind]) => kind), ['Summe Ihrer Kosten', 'Geleistete Vorauszahlungen', 'Nachzahlung'])
})

const OLD_HEAD = 'Objekt;Objekt-Kennung;Mietverhältnis-Kennung;Mieter;Wohnung;Abrechnung;Abrechnungszeitraum;Zeitraum von;Zeitraum bis;Stand;abgeschlossen am;versendet am;' +
  'Kosten (EUR);Vorauszahlungen (EUR);Ergebnis (EUR);Guthaben (EUR);Nachzahlung (EUR);Anpassung;Vorauszahlung umfasst;Vorauszahlung bisher je Monat (EUR);' +
  'Vorauszahlung neu je Monat (EUR);Änderung je Monat (EUR);neu ab;davon Heizung bisher je Monat (EUR);davon Heizung neu je Monat (EUR);Bezeichnung des Heizteils;Hinweis'
const NEW_COLUMNS = ['Kosten netto (EUR)', 'steuerfrei (EUR)', 'Umsatzsteuer auf Kosten (EUR)', 'Vorauszahlungen netto (EUR)', 'Umsatzsteuer auf Vorauszahlungen (EUR)',
  'Ergebnis netto (EUR)', 'Umsatzsteuer im Ergebnis (EUR)', 'Rechnungsnummer', 'E-Rechnung']

const overviewFile = (s: { statements: readonly Statement[] }) => {
  const rows = operatingRows({ statements: s.statements }, { kind: 'operating', plantName: null, periodLabel: '2025', state: { kind: 'closed', closedAt: '2026-03-01T00:00:00.000Z' }, scope: 'all' })
  return overviewCsv(overviewOf('property', 2025, [overviewPart(property, { key: '2025', from: '2025-01-01', to: '2025-12-31', label: '2025' }, { kind: 'closed', closedAt: '2026-03-01T00:00:00.000Z' }, rows)]))
}

test('CSV je Mieter: alte Kopfzeile ist Präfix der neuen', () => {
  assert.equal(OVERVIEW_CSV_HEADER.join(';'), [OLD_HEAD, ...NEW_COLUMNS].join(';'))
  assert.ok(OVERVIEW_CSV_HEADER.join(';').startsWith(`${OLD_HEAD};`))
})

test('CSV je Mieter: Kosten (EUR) des Ladens 2.737,00, neue Spalten leer bei W1', () => {
  const lines = overviewFile(c1()).replace(/^﻿/, '').split('\r\n').filter(Boolean)
  const head = (lines[0] ?? '').split(';')
  const cell = (tenant: string, column: string): string => {
    const line = lines.find((l) => l.split(';')[2] === tenant) ?? assert.fail(`${tenant} fehlt`)
    const cells = line.split(';')
    assert.equal(cells.length, head.length, 'gleich viele Spalten wie die Kopfzeile')
    return cells[head.indexOf(column)] ?? assert.fail(`${column} fehlt`)
  }
  assert.equal(cell('t-laden', 'Kosten (EUR)'), '2737,00')
  assert.equal(cell('t-laden', 'Ergebnis (EUR)'), '119,00')
  assert.deepEqual(NEW_COLUMNS.map((c) => cell('t-laden', c)), ['2300,00', '0,00', '437,00', '2400,00', '456,00', '100,00', '19,00', '', ''])
  assert.equal(cell('t-w1', 'Kosten (EUR)'), '1852,80')
  assert.deepEqual(NEW_COLUMNS.map((c) => cell('t-w1', c)), NEW_COLUMNS.map(() => ''))
})

test('Übersicht aus dem eingefrorenen Stand: Kosten aus charge, Steuer der Spalten aus dem Stand', () => {
  const stand = stampFrozen({ ...c1(), letters: {} }, 'test')
  const read = frozenOverviewOf(stand)
  if ('problem' in read) assert.fail(read.problem)
  const lines = overviewFile({ statements: read.statements as Statement[] }).split('\r\n')
  const laden = (lines.find((l) => l.split(';')[2] === 't-laden') ?? assert.fail('Laden fehlt')).split(';')
  assert.equal(laden[12], '2737,00')
  assert.deepEqual(laden.slice(-9), ['2300,00', '0,00', '437,00', '2400,00', '456,00', '100,00', '19,00', '', ''])
})

test('Vergleich: geänderte Steuer mit ausgestellter Rechnung nennt Berichtigung', () => {
  const s = c1()
  const frozen = stampFrozen({ ...s, letters: {}, statements: s.statements.map((st) => (st.tenancyId === 't-laden' ? { ...st, invoice: { number: 'HC-B-2025-L1-20260301100000', kind: 'B' as const, issuedAt: '2026-03-01T10:00:00.000Z', corrects: null, eInvoiceFile: null } } : st)) }, 'test')
  const laden = statementOf(s, 't-laden')
  const charge = laden.charge ?? assert.fail('ohne charge')
  // Heute: gleicher Saldo, aber andere Steuer darin (etwa eine berichtigte Vorsteuer)
  const current = { statements: s.statements.map((st) => (st.tenancyId === 't-laden' ? { ...st, charge: { ...charge, balance: { grossCents: 11900, netCents: 9900, vatCents: 2000 } } } : st)) }
  const cmp = compareWithFrozen(frozen, current, '2026-12-31', '2026-06-01')
  assert.equal(cmp.comparable, true)
  assert.equal(cmp.deviations.length, 1)
  const d = cmp.deviations[0] ?? assert.fail('keine Abweichung')
  assert.equal(d.tenancyId, 't-laden')
  assert.equal(d.differenceCents, 0)
  assert.deepEqual(d.vat, { frozenNetCents: 10000, frozenVatCents: 1900, currentNetCents: 9900, currentVatCents: 2000 })
  assert.equal(d.invoiceNumber, 'HC-B-2025-L1-20260301100000')
  // Ohne Änderung keine Abweichung, auch nicht der Wohnungen
  assert.deepEqual(compareWithFrozen(frozen, s, '2026-12-31', '2026-06-01').deviations, [])
  // Eine Wohnung ohne Steuer trägt kein `vat`
  const w1 = { statements: s.statements.map((st) => (st.tenancyId === 't-w1' ? { ...st, balanceCents: st.balanceCents - 100 } : st)) }
  const dw = compareWithFrozen(frozen, w1, '2026-12-31', '2026-06-01').deviations
  assert.equal(dw.length, 1)
  assert.equal('vat' in (dw[0] ?? {}), false)
  assert.equal('invoiceNumber' in (dw[0] ?? {}), false)
})

// Der Laden 2026: Kaltmiete 1.500,00 und Vorauszahlung 200,00 zuzüglich 19 %, je Monat 2.023,00 mit 323,00 Steuer.
const ladenYear = (payments?: (m: string) => SnapshotSource['payments']) => {
  const base = caseCOption({ year: 2026 })
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
  const monthly = (m: string): SnapshotSource['payments'] => [{ id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }]
  return {
    ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-laden' ? { ...t, baseRents: [{ from: '2020-01', monthlyCents: 150000 }] } : t)),
    payments: months.flatMap(payments ?? monthly),
  }
}

test('Steuerseite 2026 nennt die vereinnahmte Steuer des Ladens', () => {
  const source = ladenYear()
  const report = taxReport(snapshotOf(source, 2026))
  assert.deepEqual(report.vatNotYet, [{ tenancyId: 't-laden', tenantName: 't-laden', unitName: 'laden', vatCents: 387600, sollVatCents: 387600 }])
  // Ohne Umsatzsteuer fehlt das Feld
  const without = taxReport(snapshotOf({ ...source, tenancies: source.tenancies.map(({ vat: _v, vatMonths: _m, ...t }) => t) }, 2026))
  assert.equal('vatNotYet' in without, false)
})

test('M2: Januar am 01.12. des Vorjahres bezahlt, seine 323,00 zählen im Vorjahr (wie die Einnahmen nach dem Tag des Eingangs)', () => {
  const source = ladenYear((m) => [{ id: `p-${m}`, tenancyId: 't-laden', date: m === '2026-01' ? '2025-12-01' : `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }])
  const [entry] = taxReport(snapshotOf(source, 2026)).vatNotYet ?? assert.fail('kein Eintrag')
  assert.equal(entry.vatCents, 11 * 32300)
  assert.equal(entry.sollVatCents, 387600)
  const [before] = taxReport(snapshotOf(source, 2025)).vatNotYet ?? assert.fail('kein Eintrag 2025')
  assert.equal(before.vatCents, 32300, 'im Vorjahr vereinnahmt')
})

test('N1: Januar am 28.12. des Vorjahres bezahlt (Zehn-Tage-Regel), seine Steuer zählt genau einmal in diesem Jahr', () => {
  const late = ladenYear((m) => [{ id: `p-${m}`, tenancyId: 't-laden', date: m === '2026-01' ? '2025-12-28' : `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }])
  const report = taxReport(snapshotOf(late, 2026))
  const [entry] = report.vatNotYet ?? assert.fail('kein Eintrag')
  assert.equal(entry.vatCents, 387600)
  // Die Einnahmen bleiben, wie sie sind: dieselben wie bei Zahlung am 03.01.
  const onTime = taxReport(snapshotOf(ladenYear(), 2026))
  const income = (r: typeof report) => {
    const row = r.income.received?.byTenancy.find((b) => b.tenancyId === 't-laden') ?? assert.fail('keine Zeile')
    return [row.rentCents, row.allocationsCents, row.formerYearsCents]
  }
  assert.deepEqual(income(report), income(onTime))
  assert.equal(report.income.received?.totalCents, onTime.income.received?.totalCents)
  const [before] = taxReport(snapshotOf(late, 2025)).vatNotYet ?? [{ vatCents: 0 }]
  assert.equal(before?.vatCents, 0, 'im Vorjahr nichts')
})

test('M2: Zahlung im Jahr für einen Monat des Vorjahres trägt ihre Steuer in dieses Jahr', () => {
  const source = ladenYear((m) => m === '2026-02'
    ? [{ id: 'p-alt', tenancyId: 't-laden', date: '2026-02-03', amountCents: 202300, kind: 'rent' as const, designatedMonth: '2025-12' }, { id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }]
    : [{ id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }])
  const [entry] = taxReport(snapshotOf(source, 2026)).vatNotYet ?? assert.fail('kein Eintrag')
  // Der Dezember 2025 des Falls C: Vorauszahlung 200,00 + 38,00 Steuer; die Kaltmiete gilt ab 2020 ebenso (1.500,00 + 285,00).
  assert.equal(entry.vatCents, 387600 + 32300)
})

test('M2: Steuer der Nachzahlung und des ausgezahlten Guthabens aus der Abrechnung zählt mit dem Tag der Zahlung', () => {
  const source = ladenYear()
  const settlementVat = new Map([['t-laden', 1900 - 950]])
  const [entry] = taxReport(snapshotOf(source, 2026), undefined, { settlementVat }).vatNotYet ?? assert.fail('kein Eintrag')
  assert.equal(entry.vatCents, 387600 + 950)
})

test('M2: Grundlage „Soll“ ohne Zahlungen nennt die Steuer im Soll, vereinnahmt 0', () => {
  const source = ladenYear(() => [])
  const [entry] = taxReport(snapshotOf(source, 2026)).vatNotYet ?? assert.fail('kein Eintrag ohne Zahlungen')
  assert.equal(entry.vatCents, 0)
  assert.equal(entry.sollVatCents, 387600)
})

test('M2: Steuer der Abrechnungszahlungen je Jahr aus den Posten (Nachzahlung plus, Guthaben ausgezahlt minus)', () => {
  const due = { key: 'objekt:h|2025-01|t-laden', tenancyId: 't-laden', label: 'Abrechnung 2025', periodTo: '2025-12-31', sentAt: '2026-02-15', closedOn: '2026-02-10' }
  const { open } = settlementLedgerOf([
    { ...due, dueCents: 11900, dueVatCents: 1900 },
    { ...due, key: 'objekt:h|2024-01|t-laden', periodTo: '2024-12-31', dueCents: -5950, dueVatCents: -950 },
  ], [
    { id: 'n', tenancyId: 't-laden', date: '2026-03-05', amountCents: 11900, kind: 'settlement' },
    { id: 'g', tenancyId: 't-laden', date: '2026-01-20', amountCents: -5950, kind: 'settlement' },
    { id: 'spaet', tenancyId: 't-laden', date: '2027-01-02', amountCents: 100, kind: 'settlement' },
  ])
  assert.deepEqual([...settlementVatInYear(open, 2026)], [['t-laden', 1900 - 950]])
  assert.deepEqual([...settlementVatInYear(open, 2027)], [])
})

// #884: Die vereinnahmte Umsatzsteuer steht als eigene Einnahme (Anlage V 2025, Zeile 27 „Vereinnahmte Umsatzsteuer“), die
// Zeilen der Mieten, Umlagen, Abrechnung und früheren Jahre ohne sie. Die Summe der Einnahmen (Zeile 32) bleibt gleich.
const ladenRow = (r: ReturnType<typeof taxReport>) => r.income.received?.byTenancy.find((b) => b.tenancyId === 't-laden') ?? assert.fail('keine Zeile des Ladens')
const parts = (o: Partial<TaxVatParts>): TaxVatParts => ({ rentCents: 0, inclusiveRentCents: 0, parkingCents: 0, allocationsCents: 0, flatRateCents: 0, settlementCents: 0, formerYearsCents: 0, formerYearsAllocationsCents: 0, ...o })
const soll = (o: Partial<TaxVatSoll>): TaxVatSoll => ({ rentCents: 0, inclusiveRentCents: 0, parkingCents: 0, allocationsCents: 0, flatRateCents: 0, relativesRentCents: 0, relativesInclusiveRentCents: 0, relativesAllocationsCents: 0, relativesFlatRateCents: 0, ...o })
const lineSum = (l: IncomeLineAmounts) => l.homes + l.relatives + l.allocations + l.settlement + l.relativesAllocations + l.relativesSettlement + l.formerYears + (l.vat ?? 0)

test('#884: Option ganzjährig, die Steuer je Zeile am Mietverhältnis und als eigene Zeile, Zeile 32 unverändert', () => {
  const report = taxReport(snapshotOf(ladenYear(), 2026))
  // Kaltmiete 1.500,00 + 285,00, Vorauszahlung 200,00 + 38,00, zwölf Monate
  assert.deepEqual(ladenRow(report).vat, parts({ rentCents: 12 * 28500, allocationsCents: 12 * 3800 }))
  const lines = incomeLines(report) ?? assert.fail('ohne Zeilen')
  assert.equal(lines.vat, 387600)
  assert.equal(lines.homes, 12 * 150000)
  assert.equal(lines.allocations, 12 * 20000)
  assert.equal(lines.totalCents, report.income.received?.totalCents)
  assert.equal(lineSum(lines), lines.totalCents)
  // Im Soll: Kaltmiete und Vorauszahlung je mit ihrer Steuer
  assert.deepEqual(report.income.received?.vatSoll, soll({ rentCents: 12 * 28500, allocationsCents: 12 * 3800 }))
})

test('#884: Option ab Jahresmitte, Steuer nur aus den Monaten mit Option', () => {
  const vat: TenancyVatStep[] = [
    { from: '2020-01', treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2026-07', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const base = caseCOption({ year: 2026, vat })
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
  const source: SnapshotSource = {
    ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-laden' ? { ...t, baseRents: [{ from: '2020-01', monthlyCents: 150000 }] } : t)),
    payments: months.map((m) => ({ id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: m >= '2026-07' ? 202300 : 170000, kind: 'rent' as const, designatedMonth: m })),
  }
  const report = taxReport(snapshotOf(source, 2026))
  assert.deepEqual(ladenRow(report).vat, parts({ rentCents: 6 * 28500, allocationsCents: 6 * 3800 }))
  const lines = incomeLines(report) ?? assert.fail('ohne Zeilen')
  assert.equal(lines.vat, 6 * 32300)
  assert.equal(lines.homes, 12 * 150000)
  assert.equal(lineSum(lines), report.income.received?.totalCents)
  assert.deepEqual(report.income.received?.vatSoll, soll({ rentCents: 6 * 28500, allocationsCents: 6 * 3800 }))
})

test('#884: Dezember erst im Folgejahr gezahlt, seine Steuer zählt dort (Zufluss) und kommt aus Zeile 25', () => {
  const source = ladenYear((m) => [{ id: `p-${m}`, tenancyId: 't-laden', date: m === '2026-12' ? '2027-01-15' : `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m }])
  const now = taxReport(snapshotOf(source, 2026))
  assert.deepEqual(ladenRow(now).vat, parts({ rentCents: 11 * 28500, allocationsCents: 11 * 3800 }))
  const next = taxReport(snapshotOf(source, 2027))
  assert.deepEqual(ladenRow(next).vat, parts({ formerYearsCents: 32300, formerYearsAllocationsCents: 3800 }))
  assert.equal((incomeLines(next) ?? assert.fail('ohne Zeilen')).formerYearsAllocations, 20000)
  const lines = incomeLines(next) ?? assert.fail('ohne Zeilen')
  assert.equal(lines.vat, 32300)
  assert.equal(lines.formerYears, 170000)
  assert.equal(lineSum(lines), next.income.received?.totalCents)
})

test('#884: Steuer der Zahlungen aus der Abrechnung kommt aus Zeile 21', () => {
  const source = ladenYear()
  const withSettlement = { ...source, payments: [...source.payments, { id: 'n', tenancyId: 't-laden', date: '2026-03-05', amountCents: 11900, kind: 'settlement' as const }] }
  const report = taxReport(snapshotOf(withSettlement, 2026), undefined, { settlementVat: new Map([['t-laden', 1900]]) })
  assert.equal(ladenRow(report).vat?.settlementCents, 1900)
  const lines = incomeLines(report) ?? assert.fail('ohne Zeilen')
  assert.equal(lines.settlement, 10000)
  assert.equal(lines.vat, 387600 + 1900)
  assert.equal(lineSum(lines), report.income.received?.totalCents)
})

test('#884: Ohne Umsatzsteuer kein Feld und keine Zeile', () => {
  const source = ladenYear()
  const report = taxReport(snapshotOf({ ...source, tenancies: source.tenancies.map(({ vat: _v, vatMonths: _m, ...t }) => t) }, 2026))
  assert.equal('vat' in ladenRow(report), false)
  assert.equal('vatSoll' in (report.income.received ?? assert.fail('ohne Zufluss')), false)
  assert.equal('vat' in (incomeLines(report) ?? assert.fail('ohne Zeilen')), false)
})

test('#884: Stellplatz als eigener Posten, auch das „davon“ ohne Steuer (Ist und Soll)', () => {
  const base = ladenYear()
  const source: SnapshotSource = {
    ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-laden' ? { ...t, parking: 'separate' as const, parkingRents: [{ from: '2020-01', monthlyCents: 5000 }] } : t)),
    payments: base.payments.map((p) => ({ ...p, amountCents: p.amountCents + 5950 })),
  }
  const report = taxReport(snapshotOf(source, 2026))
  assert.deepEqual(ladenRow(report).vat, parts({ rentCents: 12 * (28500 + 950), parkingCents: 12 * 950, allocationsCents: 12 * 3800 }))
  assert.equal(parkingIncome(report), 12 * 5000)
  assert.equal(report.income.received?.vatSoll?.parkingCents, 12 * 950)
  const lines = incomeLines(report) ?? assert.fail('ohne Zeilen')
  assert.equal(lines.homes, 12 * 155000)
  assert.equal(lineSum(lines), report.income.received?.totalCents)
})

test('#884: Einnahmen.csv mit Spalte „Vereinnahmte Umsatzsteuer“, die Summe bleibt; ohne Umsatzsteuer keine Spalte', () => {
  const report = taxReport(snapshotOf(ladenYear(), 2026))
  const rows = incomeCsv(report).replace(/^﻿/, '').split('\r\n').filter(Boolean).map((l) => l.split(';'))
  const head = rows[0] ?? assert.fail('ohne Kopf')
  const laden = rows.find((r) => r[1] === 't-laden') ?? assert.fail('ohne Laden')
  const cell = (name: string) => laden[head.indexOf(name)]
  assert.equal(cell('Miete ohne Umlagen (EUR)'), '18000,00')
  assert.equal(cell('Umlagen laufend (EUR)'), '2400,00')
  assert.equal(cell('Vereinnahmte Umsatzsteuer (EUR)'), '3876,00')
  assert.equal(cell('Einnahmen 2026, Summe der Zeilen (EUR)'), '24276,00')
  const source = ladenYear()
  const plain = incomeCsv(taxReport(snapshotOf({ ...source, tenancies: source.tenancies.map(({ vat: _v, vatMonths: _m, ...t }) => t) }, 2026)))
  assert.equal(plain.includes('Umsatzsteuer'), false)
})
