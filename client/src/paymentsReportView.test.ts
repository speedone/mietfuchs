// „Zahlungen je Monat“ (#1145): je Mieter dieselben Beträge wie die Liste des Mietkontos, je Monat vereinbart, gezahlt und offen; ein
// Monat, den Mietfuchs nicht führt, hat Worte und einen Strich, nie 0,00 €.
import { expect, test } from 'vitest'
import { ledgerTableRows } from './ledgerTable'
import { ownSollCents } from './ledgerView'
import { paymentsCsv, paymentsPrint, paymentsView, monthFacts, type PaymentsPart } from './paymentsReportView'
import { EMPTY_REPORT_FILTER, type GroupingId } from './reportFilter'
import type { RentLedger, RentLedgerRow, RentMonth } from './types'

const TODAY = '2026-12-22'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const months = (patch: (m: number) => Partial<RentMonth> = () => ({})): RentMonth[] => Array.from({ length: 12 }, (_, i) => ({
  month: i + 1, sollCents: 100000, baseRentCents: 90000, prepaymentCents: 10000, flatRateCents: 0, paidCents: 100000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0, ...patch(i + 1),
}))
const row = (id: string, patch: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, months: months(), sollYearCents: 1200000, baseRentYearCents: 1080000, prepaymentYearCents: 120000, flatRateYearCents: 0,
  paidYearCents: 1200000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 1200000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0, ...patch,
})
const ledger = (rows: RentLedgerRow[], patch: Partial<RentLedger> = {}): RentLedger => ({
  year: 2026, asOf: TODAY, rows, settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 }, ...patch,
})
const part = (id: string, l: RentLedger, patch: Partial<PaymentsPart> = {}): PaymentsPart => ({
  id, name: `Haus ${id}`, ledger: l, settlements: [], plans: [], archivedOn: null, ownedFrom: null, rentElsewhere: false, rentRecorded: true,
  tenancies: l.rows.map((r) => ({ id: r.tenancyId, start: '2020-01-01', end: null })), units: new Map(l.rows.map((r) => [r.tenancyId, { kind: 'wohnung' as const, areaM2: 50 }])), ...patch,
})
const view = (parts: PaymentsPart[], filters: string[] = [], grouping: GroupingId = 'property', today = TODAY) => plain(paymentsView(parts, { ...EMPTY_REPORT_FILTER, filters }, grouping, parts.length > 1, today))
const fact = (r: RentLedgerRow, m: number) => plain(monthFacts(r, r.months[m - 1] as RentMonth, 2026, TODAY))

const LATE = row('a', { paidYearCents: 1040000, arrearsCents: 160000, closingBalanceCents: -160000, months: months((m) => (m === 10 ? { paidCents: 40000, status: 'partial', openRentCents: 60000 } : m === 12 ? { paidCents: 0, status: 'open', openRentCents: 90000, openPrepaymentCents: 10000 } : {})) })

test('je Mieter dieselben Beträge wie die Liste des Mietkontos; die Monate ergeben Vereinbartes und Rückstand', () => {
  const l = ledger([LATE, row('b')])
  const v = view([part('A', l)])
  const account = ledgerTableRows(l, { claims: [], plans: [], currentYear: 2026 })
  expect(v.rows.map((r) => [r.sollCents, r.paidCents, r.arrearsCents])).toEqual(account.map((r) => [r.sollCents, r.paidCents, r.arrearsCents]))
  expect(v.blocks[0]?.tenants[0]?.months.rows).toHaveLength(12)
  expect(v.blocks[0]?.tenants[0]?.months.rows[9]?.cells).toEqual([['Oktober'], ['1.000,00 €'], ['400,00 €'], ['600,00 €'], ['teilweise bezahlt']])
  expect(v.blocks[0]?.tenants[0]?.months.foot).toEqual([['Summe'], ['12.000,00 €'], ['10.400,00 €'], ['1.600,00 €'], ['']])
  expect(v.total).toBe('Vereinbart 24.000,00 €, im Jahr 2026 gezahlt 22.400,00 €, Rückstand 1.600,00 €')
})

test('ein Monat in Worten: gestundet, über die Abrechnung, noch nicht fällig, Eingang erwartet, später gezahlt', () => {
  const r = row('x', { months: months((m) => [
    { paidCents: 20000, status: 'partial' as const, openRentCents: 70000, openPrepaymentCents: 10000, deferredCents: 50000, notDemandableCents: 10000 },
    { paidCents: 0, status: 'notDue' as const, openRentCents: 90000, openPrepaymentCents: 10000, dueOn: '2026-12-30' },
    { paidCents: 0, status: 'notDue' as const, openRentCents: 90000, openPrepaymentCents: 10000, dueOn: '2026-12-20' },
    { paidCents: 0, status: 'open' as const, openRentCents: 90000, openPrepaymentCents: 10000, paidLaterOn: '2027-01-04' },
    { paidCents: 0, status: 'notDue' as const, openRentCents: 90000, openPrepaymentCents: 10000, deferredCents: 100000, dueOn: '2026-05-04' },
    { share: { days: 10, of: 30 }, sollCents: 30000, paidCents: 30000 },
  ][m - 1] ?? {}) })
  expect(fact(r, 1)).toEqual({ agreed: 100000, paid: 20000, open: 20000, lines: ['teilweise bezahlt', 'gestundet (Ratenvereinbarung) 500,00 €', 'über die Abrechnung 100,00 €'] })
  expect(fact(r, 2)).toEqual({ agreed: 100000, paid: null, open: null, lines: ['fällig am 30.12.2026'] })
  expect(fact(r, 3)).toEqual({ agreed: 100000, paid: null, open: null, lines: ['fällig seit 20.12.2026, zählt noch nicht als Rückstand'] })
  expect(fact(r, 4)).toEqual({ agreed: 100000, paid: null, open: 100000, lines: ['offen', 'bezahlt am 04.01.2027'] })
  expect(fact(r, 5)).toEqual({ agreed: 100000, paid: null, open: null, lines: ['gestundet (Ratenvereinbarung) 1.000,00 €'] })
  expect(fact(r, 6)).toEqual({ agreed: 30000, paid: 30000, open: null, lines: ['bezahlt', 'anteilig 10/30 Tage'] })
})

test('nicht geführte Monate: vor der ersten erfassten Miete und in einem anderen Programm, kein Betrag statt 0', () => {
  const r = row('g', { months: months((m) => (m < 3 ? { status: 'notRecorded', paidCents: 0 } : m === 7 ? { status: 'notRecorded', paidCents: 30000 } : m > 7 ? { status: 'notRecorded', paidCents: 0 } : {})), rentElsewhere: { from: '2026-07', sollCents: 570000 }, paidYearCents: 430000, ledgerStart: '2026-03-01' })
  expect(fact(r, 1)).toEqual({ agreed: 100000, paid: null, open: null, lines: ['nicht erfasst'] })
  expect(fact(r, 7)).toEqual({ agreed: 30000, paid: 30000, open: null, lines: ['in einem anderen Programm, hier ein Teil gezahlt'] })
  expect(fact(r, 8)).toEqual({ agreed: null, paid: null, open: null, lines: ['in einem anderen Programm'] })
  // Das Vereinbarte der Monate ist das der Liste
  expect(r.months.reduce((a, mo) => a + (monthFacts(r, mo, 2026, TODAY).agreed ?? 0), 0)).toBe(ownSollCents(r))
  const v = view([part('A', ledger([r]), { rentElsewhere: true })])
  expect(v.notes.join(' ')).toContain('Ohne die Mieten, die Sie in einem anderen Programm einziehen.')
  expect(v.blocks[0]?.tenants[0]?.notes.join(' ')).toMatch(/2 Monate nicht erfasst\..*Mietkonto geführt ab März 2026/)
})

test('nur Monate mit Mietverhältnis; ohne Miete steht das da; wer vor dem Jahr auszog und noch schuldet, fehlt nicht', () => {
  const l = ledger([row('a', { months: months((m) => (m > 3 ? { sollCents: 0, paidCents: 0 } : {})), sollYearCents: 300000 }), row('k', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0 })],
    { carriedOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] }], settlementOnly: [{ tenancyId: 's', tenantName: 'Nur', unitName: 'DG', settlementYearCents: 5000 }] })
  const v = view([part('A', l, { tenancies: [{ id: 'a', start: '2020-01-01', end: '2026-03-31' }, { id: 'k', start: '2020-01-01', end: null }] })])
  expect(v.blocks[0]?.tenants.map((t) => [t.name, t.months.rows.length])).toEqual([['Mieter a, W a', 3], ['Mieter k, W k', 12]])
  expect(v.blocks[0]?.tenants[1]?.months.rows[0]?.cells).toEqual([['Januar'], ['-'], ['-'], ['-'], ['keine Kaltmiete hinterlegt']])
  expect(v.blocks[0]?.table.rows.map((r) => [r.cells[0]?.[0], r.cells[3]?.[0]])).toEqual([['Mieter a', '0,00 €'], ['Mieter k', '-'], ['Weg', '300,00 €']])
  expect(v.notes.join(' ')).toContain('Zahlungen aus Abrechnungen stehen nicht hier')
})

test('ein früheres Jahr nennt den 31.12., mehrere Objekte haben je eine Summe, ein leeres einen Strich', () => {
  const v = view([part('A', ledger([LATE])), part('B', ledger([])), part('C', ledger([row('c')]), { archivedOn: '2026-08-01', ownedFrom: '2026-04-01' })])
  expect(v.perProperty?.rows.map((r) => r.cells.map((c) => c[0]))).toEqual([['Haus A', '1', '12.000,00 €', '10.400,00 €', '1.600,00 €'], ['Haus B', '0', '-', '-', '-'], ['Haus C', '1', '12.000,00 €', '12.000,00 €', '0,00 €']])
  expect(v.blocks.map((b) => b.title)).toEqual(['Haus A', 'Haus C'])
  expect(v.notes.join(' ')).toMatch(/Mieten des vorigen Eigentümers: Haus C \(01\.04\.2026\)/)
  expect(v.notes.join(' ')).toContain('Archiviert: Haus C (01.08.2026).')
  const past = view([part('A', ledger([LATE], { asOf: '2026-12-31' }))], [], 'property', '2027-02-01')
  expect(past.total).toContain('Rückstand zum 31.12.2026 1.600,00 €')
})

test('Filter nach Stand und Nutzung: was fehlt, steht mit Betrag da; ohne Gruppen steht das Objekt beim Mieter', () => {
  const v = view([part('A', ledger([LATE, row('b')]))], ['rent:arrears'])
  expect(v.rows.map((r) => r.tenancyId)).toEqual(['a'])
  expect(v.hidden).toBe('Nicht enthalten: 1 Mieter (vereinbart 12.000,00 €, im Jahr 2026 gezahlt 12.000,00 €, Rückstand 0,00 €).')
  const flat = view([part('A', ledger([LATE])), part('B', ledger([row('b')]))], [], 'none')
  expect(flat.blocks).toHaveLength(1)
  expect(flat.blocks[0]?.tenants.map((t) => t.name)).toEqual(['Mieter a, W a, Haus A', 'Mieter b, W b, Haus B'])
})

test('Datei je Monat eine Zeile, leer statt 0; das Blatt hat je Mieter eine Gruppe mit denselben Zellen', () => {
  const v = view([part('A', ledger([LATE], { carriedOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] }] }))])
  const lines = plain(paymentsCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Mieter;Wohnung;Monat;Vereinbart (EUR);Gezahlt (EUR);Offen (EUR);Stand')
  expect(lines[10]).toBe('Mieter a;W a;2026-10;1000,00;400,00;600,00;teilweise bezahlt')
  expect(lines[12]).toBe('Mieter a;W a;2026-12;1000,00;;1000,00;offen')
  // Der Rückstand aus früheren Jahren hat seine eigene Zeile, sonst fehlte der Ausgezogene
  expect(lines[13]).toBe('Weg;OG;vor 2026;;;300,00;im Rückstand, ausgezogen am 30.06.2025')
  expect(lines).toHaveLength(14)
  const sheet = plain(paymentsPrint(v, 2026, []))
  const group = sheet.sections?.[1]?.groups[0]
  expect(group?.head).toBe('Mieter a, W a')
  expect(group?.rows).toEqual(v.blocks[0]?.tenants[0]?.months.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(paymentsCsv(view([part('A', ledger([LATE])), part('B', ledger([]))])).replace('\ufeff', '')).toMatch(/^Objekt;Mieter;/)
})

test('viele Objekte: die Sätze bleiben kurz', () => {
  const v = view(Array.from({ length: 25 }, (_, i) => part(String(i), ledger([LATE]), { archivedOn: '2026-05-01', ownedFrom: '2026-12-01', rentElsewhere: true })))
  for (const n of v.notes) expect(n.length, n).toBeLessThan(420)
})

test('verkauft: Monate nach dem Übergang in Worten, was dort noch einging mit Betrag, ein Satz je Objekt', () => {
  const r = row('v', { months: months((m) => (m < 8 ? {} : m === 9 ? { sollCents: 40000, paidCents: 40000 } : { sollCents: 0, paidCents: 0 })), sollYearCents: 740000, paidYearCents: 740000, rentTransfer: { from: '2026-08' } })
  expect(fact(r, 8)).toEqual({ agreed: null, paid: null, open: null, lines: ['nach dem Übergang'] })
  expect(fact(r, 9)).toEqual({ agreed: 40000, paid: 40000, open: null, lines: ['nach dem Übergang, trotzdem hier eingegangen'] })
  expect(r.months.reduce((a, mo) => a + (monthFacts(r, mo, 2026, TODAY).agreed ?? 0), 0)).toBe(ownSollCents(r))
  const v = view([part('A', ledger([r]), { archivedOn: '2026-08-01' })])
  expect(v.notes).toContain('Verkauft oder übertragen. Miete nach dem Übergang gebührt dem Erwerber und steht nicht als offen da.')
  expect(v.notes.join(' ')).not.toContain('nicht alle Monate')
  expect(v.blocks[0]?.tenants[0]?.notes.join(' ')).not.toContain('Erwerber')
  // Hat eine Zahlung danach Älteres getilgt, bleibt der Hinweis beim Mieter
  const older = view([part('A', ledger([{ ...r, rentTransfer: { from: '2026-08', olderCents: 5000 } }]))])
  expect(older.blocks[0]?.tenants[0]?.notes.join(' ')).toContain('50,00 € aus Zahlungen ab August 2026 haben ältere offene Monate getilgt')
  // Ein ganzes Jahr danach
  const whole = row('w', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })
  const after = view([part('A', ledger([whole]))])
  expect(after.blocks[0]?.table.rows[0]?.cells[4]?.[0]).toBe('nach dem Übergang')
  expect(after.blocks[0]?.tenants[0]?.months.rows.every((m) => m.cells[4]?.[0] === 'nach dem Übergang')).toBe(true)
})

test('Kurzfassung: dieselben Summen ohne Monate, die Hinweise beim Mieter, auf dem Blatt genannt, in der Datei eine Zeile je Mieter', () => {
  const parts = [part('A', ledger([{ ...LATE, ledgerStart: '2026-01-01' }]), {}), part('B', ledger([row('b')]))]
  const full = view(parts)
  const v = plain(paymentsView(parts, EMPTY_REPORT_FILTER, 'property', true, TODAY, false))
  expect([v.total, v.perProperty, v.blocks.map((b) => b.sum)]).toEqual([full.total, full.perProperty, full.blocks.map((b) => b.sum)])
  expect(v.blocks.every((b) => b.tenants.length === 0)).toBe(true)
  for (const n of full.rows[0]?.hints ?? expect.fail('Hinweis fehlt')) expect(v.blocks[0]?.table.rows[0]?.cells[4]).toContain(n)
  const sheet = paymentsPrint(v, 2026, [])
  expect(sheet.facts).toEqual([{ label: 'Umfang', value: 'nur Summen je Mieter, ohne einzelne Monate' }])
  expect(sheet.sections?.map((s) => s.title)).toEqual(['Summe je Objekt', 'Je Mieter: Haus A', 'Je Mieter: Haus B'])
  expect(paymentsPrint(full, 2026, []).facts).toEqual([])
  const lines = plain(paymentsCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Objekt;Mieter;Wohnung;Jahr;Vereinbart (EUR);Gezahlt im Jahr (EUR);Rückstand (EUR);Stand;Hinweis')
  expect(lines[1]).toMatch(/^Haus A;Mieter a;W a;2026;12000,00;10400,00;1600,00;im Rückstand;/)
  expect(lines).toHaveLength(3)
})

test('nie eine Miete erfasst: derselbe Satz wie in „Mietrückstände“, warum alles offen steht', () => {
  const never = part('N', ledger([LATE]), { rentRecorded: false })
  expect(view([never]).notes.join(' ')).toMatch(/^Noch keine Miete erfasst\. Als Rückstand stehen dort alle fälligen Mieten des laufenden Jahres\./)
  expect(view([never, part('B', ledger([row('b')]))]).notes.join(' ')).toContain('Noch keine Miete erfasst: Haus N.')
  expect(view([part('A', ledger([LATE]))]).notes.join(' ')).not.toContain('Noch keine Miete')
  // Im früheren Jahr sind es dessen Mieten
  expect(view([never], [], 'property', '2027-02-01').notes.join(' ')).toContain('alle fälligen Mieten des Jahres 2026.')
})

test('ein ganzes Jahr nach dem Übergang: beim Mieter ein Strich wie in seinen Monaten, nicht 0,00 €', () => {
  const whole = row('w', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })
  expect(view([part('A', ledger([whole]))]).blocks[0]?.table.rows[0]?.cells.slice(1, 3)).toEqual([['-'], ['-']])
})

test('Blatt: die Monate eines Mieters bleiben zusammen, ein Satz für alle Mieter steht einmal', () => {
  const start = { ledgerStart: '2026-01-01', months: months((m) => (m === 1 ? { status: 'notRecorded' as const, paidCents: 0 } : {})) }
  const v = view([part('A', ledger([row('a', start), row('b', start)]))])
  const shared = v.blocks[0]?.tenants[0]?.notes[0] ?? ''
  expect(shared).not.toBe('')
  const section = plain(paymentsPrint(v, 2026, [])).sections?.[1]
  expect(section?.keepGroups).toBe(true)
  expect(section?.notes?.filter((n) => n.includes(shared))).toEqual([`Alle Mieter: ${shared}`])
})
