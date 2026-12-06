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
import { stampFrozen } from '../src/frozenStand.ts'
import type { Statement } from '../../shared/types.ts'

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

test('Steuerseite 2026 nennt die vereinnahmte Steuer des Ladens', () => {
  const base = caseCOption({ year: 2026 })
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
  const source = {
    ...base,
    tenancies: base.tenancies.map((t) => (t.id === 't-laden' ? { ...t, baseRents: [{ from: '2020-01', monthlyCents: 150000 }] } : t)),
    payments: months.map((m) => ({ id: `p-${m}`, tenancyId: 't-laden', date: `${m}-03`, amountCents: 202300, kind: 'rent' as const, designatedMonth: m })),
  }
  const report = taxReport(snapshotOf(source, 2026))
  assert.deepEqual(report.vatNotYet, [{ tenancyId: 't-laden', tenantName: 't-laden', vatCents: 387600 }])
  // Ohne Umsatzsteuer fehlt das Feld
  const without = taxReport(snapshotOf({ ...source, tenancies: source.tenancies.map(({ vat: _v, vatMonths: _m, ...t }) => t) }, 2026))
  assert.equal('vatNotYet' in without, false)
})
