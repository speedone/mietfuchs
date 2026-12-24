// „Mieteinnahmen“ (#1146): je Mieter dieselben Beträge wie die Liste des Mietkontos, je Monat vereinbart, gezahlt und offen; ein
// Monat, den Mietfuchs nicht führt, hat Worte und einen Strich, nie 0,00 €.
import { expect, test } from 'vitest'
import { ledgerTableRows } from './ledgerTable'
import { ownSollCents } from './ledgerView'
import { INCOME_NOTE, INCOME_TAX_NOTE, monthFacts, rentIncomeCsv, rentIncomePrint, rentIncomeView, type IncomePart } from './rentIncomeView'
import { EMPTY_REPORT_FILTER, type GroupingId } from './reportFilter'
import { REPORT_SOURCES } from './reportSources'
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
const part = (id: string, l: RentLedger, patch: Partial<IncomePart> = {}): IncomePart => ({
  id, name: `Haus ${id}`, ledgers: [l], settlements: [], plans: [], archivedOn: null, ownedFrom: null, rentElsewhere: false, rentRecorded: true, rentMissingYears: [],
  tenancies: l.rows.map((r) => ({ id: r.tenancyId, unitId: `u-${r.tenancyId}`, start: '2020-01-01', end: null })), units: new Map(l.rows.map((r) => [r.tenancyId, { kind: 'wohnung' as const, areaM2: 50 }])), ...patch,
})
const view = (parts: IncomePart[], filters: string[] = [], grouping: GroupingId = parts.length > 1 ? 'property' : 'tenant', today = TODAY) => plain(rentIncomeView(parts, { ...EMPTY_REPORT_FILTER, filters }, grouping, parts.length > 1, today))
const fact = (r: RentLedgerRow, m: number) => plain(monthFacts(r, r.months[m - 1] as RentMonth, 2026, TODAY))

const LATE = row('a', { paidYearCents: 1040000, arrearsCents: 160000, closingBalanceCents: -160000, months: months((m) => (m === 10 ? { paidCents: 40000, status: 'partial', openRentCents: 60000 } : m === 12 ? { paidCents: 0, status: 'open', openRentCents: 90000, openPrepaymentCents: 10000 } : {})) })

test('je Mieter dieselben Beträge wie die Liste des Mietkontos; die Monate ergeben Vereinbartes und Rückstand', () => {
  const l = ledger([LATE, row('b')])
  const v = view([part('A', l)])
  const account = ledgerTableRows(l, { claims: [], plans: [], currentYear: 2026 })
  expect(v.rows.map((r) => [r.agreed, r.paid, r.arrears])).toEqual(account.map((r) => [r.sollCents, r.paidCents, r.arrearsCents]))
  expect(v.blocks[0]?.details[0]?.tables[0]?.rows).toHaveLength(12)
  expect(v.blocks[0]?.details[0]?.tables[0]?.rows[9]?.cells).toEqual([['Oktober'], ['1.000,00 €'], ['400,00 €'], ['600,00 €'], ['teilweise bezahlt']])
  expect(v.blocks[0]?.details[0]?.tables[0]?.foot).toEqual([['Summe'], ['12.000,00 €'], ['10.400,00 €'], ['1.600,00 €'], ['']])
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
  expect(v.blocks[0]?.details[0]?.notes.join(' ')).toMatch(/2 Monate nicht erfasst\..*Mietkonto geführt ab März 2026/)
})

test('nur Monate mit Mietverhältnis; ohne Miete steht das da; wer vor dem Jahr auszog und noch schuldet, fehlt nicht', () => {
  const l = ledger([row('a', { months: months((m) => (m > 3 ? { sollCents: 0, paidCents: 0 } : {})), sollYearCents: 300000, paidYearCents: 300000 }), row('k', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0 })],
    { carriedOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] }], settlementOnly: [{ tenancyId: 's', tenantName: 'Nur', unitName: 'DG', settlementYearCents: 5000 }] })
  const v = view([part('A', l, { tenancies: [{ id: 'a', unitId: 'ua', start: '2020-01-01', end: '2026-03-31' }, { id: 'k', unitId: 'uk', start: '2020-01-01', end: null }] })])
  expect(v.blocks[0]?.details.map((t) => [t.name, t.tables[0]?.rows.length])).toEqual([['Mieter a, W a', 3], ['Mieter k, W k', 12]])
  expect(v.blocks[0]?.details[1]?.tables[0]?.rows[0]?.cells).toEqual([['Januar'], ['-'], ['-'], ['-'], ['keine Kaltmiete hinterlegt']])
  expect(v.blocks[0]?.table.rows.map((r) => [r.cells[0]?.[0], r.cells[3]?.[0]])).toEqual([['Mieter a', '0,00 €'], ['Mieter k', '-'], ['Weg', '300,00 €']])
  expect(v.notes.join(' ')).toContain('Zahlungen aus Abrechnungen stehen nicht hier')
})

test('ein früheres Jahr nennt den 31.12., mehrere Objekte haben je eine Summe, ein leeres einen Strich', () => {
  const v = view([part('A', ledger([LATE])), part('B', ledger([])), part('C', ledger([row('c')]), { archivedOn: '2026-08-01', ownedFrom: '2026-04-01' })])
  expect(v.perProperty?.rows.map((r) => r.cells.map((c) => c[0]))).toEqual([['Haus A', '1', '12.000,00 €', '10.400,00 €', '1.600,00 €'], ['Haus B', '0', '-', '-', '-'], ['Haus C', '1', '12.000,00 €', '12.000,00 €', '0,00 €']])
  expect(v.blocks.map((b) => b.title)).toEqual(['Haus A', 'Haus C'])
  expect(v.notes.join(' ')).toMatch(/Mieten des vorigen Eigentümers: Haus C \(01\.04\.2026\)/)
  expect(v.notes.join(' ')).toContain('Archiviert: Haus C (01.08.2026).')
  const past = view([part('A', ledger([LATE], { asOf: '2026-12-31' }))], [], 'tenant', '2027-02-01')
  expect(past.total).toContain('Rückstand zum 31.12.2026 1.600,00 €')
})

test('Filter nach Stand und Nutzung: was fehlt, steht mit Betrag da; nach Mieter gruppiert steht das Objekt beim Mieter', () => {
  const v = view([part('A', ledger([LATE, row('b')]))], ['rent:arrears'])
  expect(v.rows.map((r) => r.cells[0]?.tenancyId)).toEqual(['a'])
  expect(v.hidden).toBe('Nicht enthalten: 1 Mieter (vereinbart 12.000,00 €, im Jahr 2026 gezahlt 12.000,00 €, Rückstand 0,00 €).')
  const flat = view([part('A', ledger([LATE])), part('B', ledger([row('b')]))], [], 'tenant')
  expect(flat.blocks).toHaveLength(1)
  expect(flat.blocks[0]?.details.map((t) => t.name)).toEqual(['Mieter a, W a, Haus A', 'Mieter b, W b, Haus B'])
})

test('Datei je Monat eine Zeile, leer statt 0; das Blatt hat je Mieter eine Gruppe mit denselben Zellen', () => {
  const v = view([part('A', ledger([LATE], { carriedOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] }] }))])
  const lines = plain(rentIncomeCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Mieter;Wohnung;Monat;Vereinbart (EUR);Gezahlt bis heute (EUR);Offen heute (EUR);Stand')
  expect(lines[10]).toBe('Mieter a;W a;2026-10;1000,00;400,00;600,00;teilweise bezahlt')
  expect(lines[12]).toBe('Mieter a;W a;2026-12;1000,00;;1000,00;offen')
  // Der Rückstand aus früheren Jahren hat seine eigene Zeile, sonst fehlte der Ausgezogene
  expect(lines[13]).toBe('Weg;OG;vor 2026;;;300,00;im Rückstand, ausgezogen am 30.06.2025')
  expect(lines).toHaveLength(14)
  const sheet = plain(rentIncomePrint(v, []))
  const group = sheet.sections?.find((s) => s.title === 'Je Monat')?.groups[0]
  expect(group?.head).toBe('Mieter a, W a')
  expect(group?.rows).toEqual(v.blocks[0]?.details[0]?.tables[0]?.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(rentIncomeCsv(view([part('A', ledger([LATE])), part('B', ledger([]))])).replace('\ufeff', '')).toMatch(/^Objekt;Mieter;/)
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
  expect(v.blocks[0]?.details[0]?.notes.join(' ')).not.toContain('Erwerber')
  // Hat eine Zahlung danach Älteres getilgt, bleibt der Hinweis beim Mieter
  const older = view([part('A', ledger([{ ...r, rentTransfer: { from: '2026-08', olderCents: 5000 } }]))])
  expect(older.blocks[0]?.details[0]?.notes.join(' ')).toContain('50,00 € aus Zahlungen ab August 2026 haben ältere offene Monate getilgt')
  // Ein ganzes Jahr danach
  const whole = row('w', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })
  const after = view([part('A', ledger([whole]))])
  expect(after.blocks[0]?.table.rows[0]?.cells[4]?.[0]).toBe('nach dem Übergang')
  expect(after.blocks[0]?.details[0]?.tables[0]?.rows.every((m) => m.cells[4]?.[0] === 'nach dem Übergang')).toBe(true)
})

test('Kurzfassung: dieselben Summen ohne Monate, die Hinweise beim Mieter, auf dem Blatt genannt, in der Datei eine Zeile je Mieter', () => {
  const parts = [part('A', ledger([{ ...LATE, ledgerStart: '2026-01-01' }]), {}), part('B', ledger([row('b')]))]
  const full = view(parts)
  const v = plain(rentIncomeView(parts, EMPTY_REPORT_FILTER, 'property', true, TODAY, false))
  expect([v.total, v.perProperty, v.blocks.map((b) => b.sum)]).toEqual([full.total, full.perProperty, full.blocks.map((b) => b.sum)])
  expect(v.blocks.every((b) => b.details.length === 0)).toBe(true)
  for (const n of full.rows[0]?.cells[0]?.hints ?? expect.fail('Hinweis fehlt')) expect(v.blocks[0]?.table.rows[0]?.cells[4]).toContain(n)
  const sheet = rentIncomePrint(v, [])
  expect(sheet.facts).toEqual([{ label: 'Umfang', value: 'nur Summen je Jahr, ohne einzelne Monate' }])
  expect(sheet.sections?.map((s) => s.title)).toEqual(['Summe je Objekt', 'Je Mieter: Haus A', 'Je Mieter: Haus B'])
  expect(rentIncomePrint(full, []).facts).toEqual([])
  const lines = plain(rentIncomeCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Objekt;Mieter;Wohnung;Jahr;Vereinbart (EUR);Gezahlt im Jahr (EUR);Rückstand (EUR);Stand;Hinweis')
  expect(lines[1]).toMatch(/^Haus A;Mieter a;W a;2026;12000,00;10400,00;1600,00;im Rückstand;/)
  expect(lines).toHaveLength(3)
})

// Drei Jahre: Der Rückstand von 2025 steht 2026 als Übertrag noch einmal im Mietkonto
const Y25 = ledger([row('a', { paidYearCents: 1100000, arrearsCents: 100000, closingBalanceCents: -100000, months: months((m) => (m === 12 ? { paidCents: 0, status: 'open', openRentCents: 90000, openPrepaymentCents: 10000 } : {})) }), row('alt', { unitName: 'W b', months: months((m) => (m > 6 ? { sollCents: 0, paidCents: 0 } : {})), sollYearCents: 600000, paidYearCents: 600000 })], { year: 2025, asOf: '2025-12-31' })
const Y26 = ledger([row('a', { arrearsCents: 100000, openingBalanceCents: -100000, closingBalanceCents: -100000 }), row('b', { months: months((m) => (m < 4 ? { status: 'notRecorded', paidCents: 0 } : {})), paidYearCents: 900000, ledgerStart: '2026-04-01' })])
const TWO = part('A', Y26, { ledgers: [Y25, Y26], tenancies: [{ id: 'a', unitId: 'ua', start: '2020-01-01', end: null }, { id: 'alt', unitId: 'ub', start: '2020-01-01', end: '2025-06-30' }, { id: 'b', unitId: 'ub', start: '2026-01-01', end: null }] })

test('mehrere Jahre: Vereinbartes und Gezahltes addiert, der Rückstand nie; die Jahre ergeben die Summe', () => {
  const v = view([TWO], [], 'tenant')
  expect(v.total).toBe('Vereinbart 42.000,00 €, 2025 bis 2026 gezahlt 38.000,00 €, Rückstand heute 1.000,00 €')
  expect(v.periods.map((t) => t.label)).toEqual(['Je Jahr', 'Je Monat'])
  expect(v.periods[0]?.rows.map((r) => r.cells.slice(0, 4).map((c) => c[0]))).toEqual([['2025', '18.000,00 €', '17.000,00 €', '1.000,00 €'], ['2026', '24.000,00 €', '21.000,00 €', '1.000,00 €']])
  expect(v.periods[0]?.foot).toEqual([['Summe'], ['42.000,00 €'], ['38.000,00 €'], ['nicht addiert'], ['']])
  expect(v.periods[1]?.rows).toHaveLength(24)
  expect(v.notes.join(' ')).toContain('Er wird deshalb nicht zusammengezählt.')
  const own = v.blocks[0]?.details.find((d) => d.name.startsWith('Mieter a,'))
  expect(own?.tables.map((t) => t.label)).toEqual(['Mieteinnahmen je Jahr: Mieter a, W a', 'Mieteinnahmen je Monat: Mieter a, W a'])
  expect(own?.tables[1]?.rows[11]?.cells[0]).toEqual(['Dezember 2025'])
})

test('nach Wohnung: alle Mieter nacheinander in einer Zeile, dieselbe Gesamtsumme', () => {
  const v = view([TWO], [], 'unit')
  expect(v.blocks[0]?.table.label).toBe('Je Wohnung')
  expect(v.blocks[0]?.table.rows.map((r) => r.cells.slice(0, 4))).toEqual([
    [['W a', 'Mieter a'], ['24.000,00 €'], ['23.000,00 €'], ['1.000,00 €']], [['W b', 'Mieter alt, Mieter b'], ['18.000,00 €'], ['15.000,00 €'], ['0,00 €']],
  ])
  expect(v.total).toBe(view([TWO], [], 'tenant').total)
})

test('ohne Gruppen nur die Summen je Monat; nicht Erfasstes ist gezählt und kein Rückstand', () => {
  const v = view([part('A', Y26)], [], 'none')
  expect(v.blocks).toEqual([])
  const january = v.periods.find((t) => t.label === 'Je Monat')?.rows[0]?.cells
  expect(january?.[3]).toEqual(['-'])
  expect(january?.[4]).toEqual(['1 nicht erfasst'])
  expect(v.notes.join(' ')).toContain('Bei 1 Mieter sind nicht alle Monate hier erfasst')
})

test('Datei und Blatt über mehrere Jahre: je Mieter und Jahr eine Zeile, „am Jahresende“ im Kopf, der Satz zur Steuer dabei', () => {
  const v = plain(rentIncomeView([TWO], EMPTY_REPORT_FILTER, 'tenant', false, TODAY, false))
  const lines = plain(rentIncomeCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toContain('Rückstand am Jahresende (EUR)')
  expect(lines.slice(1).map((l) => l.split(';').slice(0, 3).join(';'))).toEqual(['Mieter a;W a;2025', 'Mieter a;W a;2026', 'Mieter alt;W b;2025', 'Mieter b;W b;2026'])
  expect(plain(rentIncomeCsv(view([TWO], [], 'tenant'))).split('\r\n')[0]).toContain('Offen am Jahresende (EUR)')
  expect(rentIncomePrint(v, []).notes).toContain(INCOME_TAX_NOTE)
  expect(INCOME_TAX_NOTE).toContain('nicht die der Steuer')
})

test('derselbe Hinweis in mehreren Jahren steht einmal da, mit den Jahren', () => {
  const since = (year: number) => ledger([row('a', { ledgerStart: '2025-04-01', months: months((m) => (year === 2025 && m < 4 ? { status: 'notRecorded', paidCents: 0 } : {})) })], { year })
  const v = view([part('A', since(2026), { ledgers: [since(2025), since(2026)] })], [], 'tenant')
  const said = (v.blocks[0]?.details[0]?.notes ?? []).filter((n) => n.includes('Mietkonto geführt ab'))
  expect(said).toEqual([expect.stringMatching(/^2025 bis 2026: Mietkonto geführt ab April 2025/)])
})

test('nie eine Miete erfasst: derselbe Satz wie in „Offene Posten“, warum alles offen steht', () => {
  const never = part('N', ledger([LATE]), { rentRecorded: false })
  expect(view([never]).notes.join(' ')).toMatch(/^Noch keine Miete erfasst\. Als Rückstand stehen dort alle fälligen Mieten des laufenden Jahres\./)
  expect(view([never, part('B', ledger([row('b')]))]).notes.join(' ')).toContain('Noch keine Miete erfasst: Haus N.')
  expect(view([part('A', ledger([LATE]))]).notes.join(' ')).not.toContain('Noch keine Miete')
  // Im früheren Jahr sind es dessen Mieten
  expect(view([never], [], 'tenant', '2027-02-01').notes.join(' ')).toContain('alle fälligen Mieten des Jahres 2026.')
})

test('nur andere Jahre erfasst: der Hinweis nennt das Jahr ohne Mietzahlung (#1293)', () => {
  const p = part('A', ledger([LATE]), { rentMissingYears: [2026] })
  expect(view([p]).notes.join(' ')).toMatch(/^Im Jahr 2026 ist noch keine Mietzahlung erfasst\./)
  expect(view([p], [], 'tenant', '2027-02-01').notes.join(' ')).toMatch(/^Im Jahr 2026 ist keine Mietzahlung erfasst\./)
  expect(view([{ ...p, rentRecorded: false }]).notes.join(' ')).not.toContain('keine Mietzahlung erfasst')
})

test('ein ganzes Jahr nach dem Übergang: beim Mieter ein Strich wie in seinen Monaten, nicht 0,00 €', () => {
  const whole = row('w', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })
  expect(view([part('A', ledger([whole]))]).blocks[0]?.table.rows[0]?.cells.slice(1, 3)).toEqual([['-'], ['-']])
})

// Gegenprüfung #1146, S1: „Offene Posten“ sagt dort, dass Mietfuchs es nicht weiß
test('verkauft und nie eine Miete erfasst: kein Rückstand von 0,00 €, sondern ein Strich mit Satz', () => {
  const whole = row('w', { months: months(() => ({ sollCents: 0, paidCents: 0 })), sollYearCents: 0, paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })
  const before = ledger([row('w', { months: months(() => ({ paidCents: 0, status: 'open', openRentCents: 90000, openPrepaymentCents: 10000 })), paidYearCents: 0, arrearsCents: 1200000 })], { year: 2025, asOf: '2025-12-31' })
  const v = view([part('A', ledger([whole]), { rentRecorded: false })])
  expect(v.blocks[0]?.table.rows[0]?.cells[3]).toEqual(['-'])
  expect(v.total).toMatch(/Rückstand -$/)
  expect(v.notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht.')
  const years = view([part('A', before, { rentRecorded: false, ledgers: [before, ledger([whole])] })])
  expect(years.total).toMatch(/Rückstand heute -$/)
  // Mit einer erfassten Miete ist 0,00 € belegt
  const known = view([part('A', ledger([whole]))])
  expect(known.total).toMatch(/Rückstand 0,00 €$/)
  expect(known.notes.join(' ')).not.toContain('weiß Mietfuchs nicht')
})

test('Blatt: die Monate eines Mieters bleiben zusammen, ein Satz für alle Mieter steht einmal', () => {
  const start = { ledgerStart: '2026-01-01', months: months((m) => (m === 1 ? { status: 'notRecorded' as const, paidCents: 0 } : {})) }
  const v = view([part('A', ledger([row('a', start), row('b', start)]))])
  const shared = v.blocks[0]?.details[0]?.notes[0] ?? ''
  expect(shared).not.toBe('')
  const section = plain(rentIncomePrint(v, [])).sections?.find((s) => s.title === 'Je Monat')
  expect(section?.keepGroups).toBe(true)
  expect(section?.notes?.filter((n) => n.includes(shared))).toEqual([`Alle Mieter: ${shared}`])
})

// Durchsicht #1146, M2: Je Jahr steht eine Zahlung bei ihrem Monat, soweit sie bis zum Jahresende einging. Die Novembermiete 2025 kam
// erst im Juni 2026, die Januarmiete 2027 schon im Dezember 2026, die Januarmiete 2025 im Dezember 2024.
const LATE25 = ledger([row('a', { paidYearCents: 1000000, arrearsCents: 100000, closingBalanceCents: -100000, months: months((m) => (m === 11 ? { paidCents: 0, status: 'open', openRentCents: 90000, openPrepaymentCents: 10000, paidLaterOn: '2026-06-01' } : {})) })], { year: 2025, asOf: '2025-12-31' })
const LATE26 = ledger([row('a', { paidYearCents: 1400000, openingBalanceCents: -100000, closingBalanceCents: 100000 }), row('b')])
const SPAN = part('A', LATE26, { ledgers: [LATE25, LATE26] })
const paidOf = (t: { rows: readonly { cells: readonly (readonly string[])[] }[]; foot: readonly (readonly string[])[] | null } | undefined) => [...(t?.rows.map((r) => [r.cells[0]?.[0], r.cells[2]?.[0]]) ?? []), t?.foot?.[2]?.[0]]
const cents = (text: string | undefined): number => (text === undefined || text === '-' ? 0 : Math.round(Number(text.replace(/[^\d,-]/g, '').replace(',', '.')) * 100))

test('mehrere Jahre: Die Monate ergeben das Gezahlte des Jahres; was für andere Jahre kam oder schon da war, hat seine Zeile', () => {
  const v = view([SPAN])
  const tables = v.blocks[0]?.details.find((d) => d.name.startsWith('Mieter a,'))?.tables ?? []
  const own = paidOf(tables[1])
  expect(own.at(-1)).toBe('24.000,00 €')
  expect(tables[0]?.foot?.[2]).toEqual(['24.000,00 €'])
  expect(own.slice(0, -1).filter((r) => r?.[0]?.startsWith('Für andere'))).toEqual([['Für andere Jahre 2025', '-1.000,00 €'], ['Für andere Jahre 2026', '2.000,00 €']])
  expect(own[10]).toEqual(['November 2025', '-'])
  expect(tables[1]?.columns.map((c) => c.label)).toEqual(['Monat', 'Vereinbart', 'Gezahlt bis Jahresende', 'Offen am Jahresende', 'Stand'])
  const rows = tables[1]?.rows ?? []
  expect(rows[12]?.cells[4]).toEqual(['vor 2025 eingegangen, oben schon bei den Monaten'])
  expect(rows.at(-1)?.cells[4]).toEqual(['2026 eingegangen für Monate davor oder danach'])
  // Auch zusammen über alle Mieter und auf dem Blatt
  expect(v.periods.find((t) => t.label === 'Je Monat')?.foot?.[2]).toEqual(['36.000,00 €'])
  expect(plain(rentIncomePrint(v, [])).sections?.find((s) => s.title === 'Je Monat')?.groups[0]?.foot?.[2]).toBe('24.000,00 €')
  // Der Hinweis sagt den Stichtag, und der Satz der Leiste widerspricht ihm nicht
  expect(REPORT_SOURCES.rentIncome.countsText?.(null)).not.toContain('später')
  expect(INCOME_NOTE).toContain('soweit sie bis zum Jahresende einging')
})

test('ein Jahr zählt genauso: vergangen bis Jahresende, das laufende bis heute, dieselbe Zeile', () => {
  const past = view([part('A', LATE25)], [], 'tenant').blocks[0]?.details[0]?.tables[0]
  expect(past?.columns.map((c) => c.label)).toEqual(['Monat', 'Vereinbart', 'Gezahlt bis Jahresende', 'Offen am Jahresende', 'Stand'])
  expect(paidOf(past).slice(-2)).toEqual([['Für andere Jahre', '-1.000,00 €'], '10.000,00 €'])
  const now = view([part('A', LATE26)], [], 'tenant').blocks[0]?.details[0]?.tables[0]
  expect(now?.columns.map((c) => c.label)).toEqual(['Monat', 'Vereinbart', 'Gezahlt bis heute', 'Offen heute', 'Stand'])
  expect(paidOf(now).slice(-2)).toEqual([['Für andere Jahre', '2.000,00 €'], '14.000,00 €'])
})

test('Datei: die Spalte „Gezahlt“ ergibt je Mieter und Jahr das Gezahlte des Mietkontos', () => {
  for (const parts of [[SPAN], [part('A', LATE25)], [part('A', LATE26)]]) {
    const v = view(parts, [], 'tenant')
    const [head = '', ...lines] = plain(rentIncomeCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
    const at = head.split(';').findIndex((h) => h.startsWith('Gezahlt'))
    for (const r of v.rows) for (const c of r.cells) {
      const own = lines.map((l) => l.split(';')).filter((l) => l[0] === r.tenantName && l[2]?.includes(String(c.year)))
      expect(own.reduce((a, l) => a + cents(l[at]), 0), `${r.tenantName} ${c.year}`).toBe(c.paidCents)
    }
  }
  expect(plain(rentIncomeCsv(view([SPAN], [], 'tenant')))).toContain('Mieter a;W a;2026 für andere Jahre;;2000,00;;2026 eingegangen für Monate davor oder danach')
})

// #1253: der Stellplatz als eigener Posten, Teil von „Vereinbart“
const PARKED = row('p', { parkingRentYearCents: 60000, months: months((m) => ({ baseRentCents: 85000, parkingRentCents: 5000, ...(m === 12 ? { paidCents: 0, status: 'open' as const, openRentCents: 90000, openPrepaymentCents: 10000 } : {}) })), paidYearCents: 1100000, arrearsCents: 100000, closingBalanceCents: -100000 })
const csvLines = (v: Parameters<typeof rentIncomeCsv>[0]) => plain(rentIncomeCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')

test('Stellplatz als eigener Posten: „davon Stellplatz“ beim Mieter und in den Summen der Monate, die Beträge bleiben', () => {
  const without = row('p', { months: PARKED.months.map(({ parkingRentCents: _p, ...m }) => ({ ...m, baseRentCents: 90000 })), paidYearCents: 1100000, arrearsCents: 100000, closingBalanceCents: -100000 })
  const v = view([part('A', ledger([PARKED, row('b')]))])
  const before = view([part('A', ledger([without, row('b')]))])
  expect(v.blocks[0]?.table.rows.map((r) => r.cells[1])).toEqual([['12.000,00 €', 'davon Stellplatz 600,00 €'], ['12.000,00 €']])
  expect(v.blocks[0]?.details[0]?.tables[0]?.foot?.[1]).toEqual(['12.000,00 €', 'davon Stellplatz 600,00 €'])
  expect(v.periods[0]?.foot?.[1]).toEqual(['24.000,00 €', 'davon Stellplatz 600,00 €'])
  expect(v.total).toBe(before.total)
  // Auf dem Blatt dieselbe Zelle
  expect(JSON.stringify(plain(rentIncomePrint(v, [])))).toContain('12.000,00 €\\ndavon Stellplatz 600,00 €')
  // Ohne solchen Posten kein Wort davon, auch nicht in den Spalten
  expect(JSON.stringify([before, rentIncomePrint(before, []), rentIncomeCsv(before)])).not.toContain('Stellplatz')
  expect(before.blocks[0]?.table.columns[1]).toEqual({ label: 'Vereinbart', num: true })
})

test('Stellplatz über mehrere Jahre und nach Wohnung: je Jahr und zusammen', () => {
  const p = part('A', ledger([PARKED]), { ledgers: [ledger([{ ...PARKED, arrearsCents: 0, months: months((m) => ({ parkingRentCents: m > 6 ? 5000 : 0 })) }], { year: 2025, asOf: '2025-12-31' }), ledger([PARKED])] })
  const v = view([p], [], 'unit')
  expect(v.blocks[0]?.table.rows[0]?.cells[1]?.[1]).toBe('davon Stellplatz 900,00 €')
  expect(v.periods[0] ?? v.blocks[0]?.details[0]?.tables[0]).toMatchObject({ rows: [{ cells: [['2025'], ['12.000,00 €', 'davon Stellplatz 300,00 €'], expect.anything(), expect.anything(), expect.anything()] }, { cells: [['2026'], ['12.000,00 €', 'davon Stellplatz 600,00 €'], expect.anything(), expect.anything(), expect.anything()] }] })
})

test('Stellplatz zählt nur, wo „Vereinbart“ den Monat zählt', () => {
  const away = row('p', { rentElsewhere: { from: '2026-07', sollCents: 600000 }, months: months((m) => ({ parkingRentCents: 5000, ...(m >= 7 ? { status: 'notRecorded' as const, paidCents: 0 } : {}) })), paidYearCents: 600000 })
  expect(view([part('A', ledger([away]))]).blocks[0]?.table.rows[0]?.cells[1]).toEqual(['6.000,00 €', 'davon Stellplatz 300,00 €'])
})

test('Datei: „davon Stellplatz“ als letzte Spalte, nur wo es einen gibt; die Summe ist die des Berichts', () => {
  const v = view([part('A', ledger([PARKED, row('b')]))])
  const lines = csvLines(v)
  expect(lines[0]).toBe('Mieter;Wohnung;Monat;Vereinbart (EUR);Gezahlt bis heute (EUR);Offen heute (EUR);Stand;davon Stellplatz (EUR)')
  expect(lines[1]).toBe('Mieter p;W p;2026-01;1000,00;1000,00;;bezahlt;50,00')
  expect(lines[13]).toBe('Mieter b;W b;2026-01;1000,00;1000,00;;bezahlt;')
  const short = plain(rentIncomeView([part('A', ledger([PARKED, row('b')]))], EMPTY_REPORT_FILTER, 'tenant', false, TODAY, false))
  const years = csvLines(short)
  expect(years[0]).toBe('Mieter;Wohnung;Jahr;Vereinbart (EUR);Gezahlt im Jahr (EUR);Rückstand (EUR);Stand;Hinweis;davon Stellplatz (EUR)')
  expect(years[1]).toMatch(/;600,00$/)
  // Gefiltert auf Mieter ohne Stellplatz: die Spalten von bisher
  expect(csvLines(view([part('A', ledger([row('b')]))]))[0]).toBe('Mieter;Wohnung;Monat;Vereinbart (EUR);Gezahlt bis heute (EUR);Offen heute (EUR);Stand')
})
