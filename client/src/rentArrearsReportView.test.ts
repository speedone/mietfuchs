// „Mietrückstände“ (#1145): derselbe Betrag wie Mietkonto und Cockpit, daneben und nie addiert, was gestundet, nur über die Abrechnung
// oder als Forderung offen ist; was der Bericht nicht wissen kann, steht nicht als 0 da.
import { expect, test } from 'vitest'
import { ledgerTableRows } from './ledgerTable'
import { arrearsOf, arrearsTotalText } from './overviewExtras'
import { rentArrearsCsv, rentArrearsPrint, rentArrearsView, type ArrearsPart } from './rentArrearsReportView'
import { EMPTY_REPORT_FILTER, type GroupingId } from './reportFilter'
import type { InstallmentPlanView, RentLedger, RentLedgerRow, RentMonth, TenantClaimView } from './types'

const TODAY = '2026-12-22'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const months = (patch: (m: number) => Partial<RentMonth> = () => ({})): RentMonth[] => Array.from({ length: 12 }, (_, i) => ({
  month: i + 1, sollCents: 100000, baseRentCents: 100000, prepaymentCents: 0, flatRateCents: 0, paidCents: 100000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0, ...patch(i + 1),
}))
const open = { paidCents: 0, status: 'open', openRentCents: 100000 } as const
const row = (id: string, patch: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, months: months(), sollYearCents: 1200000, baseRentYearCents: 1200000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 1200000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 1200000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0, ...patch,
})
const ledger = (rows: RentLedgerRow[], carriedOnly: RentLedger['carriedOnly'] = []): RentLedger => ({
  year: 2026, asOf: TODAY, rows, settlementOnly: [], carriedOnly, totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
})
const claim = (id: string, patch: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: `forderung:${id}`, tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, kind: 'damage', label: 'Schaden Tür', date: '2026-05-01', amountCents: 20000, paidCents: 0, openCents: 20000, payments: [], ...patch,
} as TenantClaimView)
const plan = (id: string, patch: Partial<InstallmentPlanView> = {}): InstallmentPlanView => ({
  id: `p-${id}`, tenancyId: id, subject: 'arrears', agreedOn: '2026-10-01', createdOn: '2026-10-01', totalCents: 60000, months: [], rates: [], tenantName: '', unitName: '', label: 'Mietrückstand', paidCents: 0, openCents: 60000, overdueCents: 20000, ...patch,
} as unknown as InstallmentPlanView)
const part = (id: string, l: RentLedger, patch: Partial<ArrearsPart> = {}): ArrearsPart => ({
  id, name: `Haus ${id}`, ledger: l, claims: { claims: [], stale: [] }, settlements: [], plans: [], rentRecorded: true, archivedOn: null, ownedFrom: null, rentElsewhere: false,
  tenancies: l.rows.map((r) => ({ id: r.tenancyId, start: '2020-01-01', end: null })), units: new Map(l.rows.map((r) => [r.tenancyId, { kind: 'wohnung' as const, areaM2: 50 }])), ...patch,
})
const view = (parts: ArrearsPart[], filters: string[] = [], grouping: GroupingId = 'property') => plain(rentArrearsView(parts, { ...EMPTY_REPORT_FILTER, filters }, grouping, parts.length > 1, TODAY))
const cells = (t: { rows: readonly { cells: readonly (readonly string[])[] }[] } | null | undefined) => t?.rows.map((r) => r.cells.map((c) => c[0]))

const LATE = row('a', { arrearsCents: 250000, months: months((m) => (m >= 11 ? open : {})), openingBalanceCents: -50000, closingBalanceCents: -250000 })
const HOUSE = part('A', ledger([LATE, row('b')], [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 1000, notDemandable: [] }]))

test('ein Haus: Betrag, Reihenfolge und Summe wie die Karte im Cockpit und das Mietkonto', () => {
  const v = view([HOUSE])
  const card = arrearsOf('A', 'Haus A', HOUSE.ledger)
  expect(v.rows.map((r) => [r.tenancyId, r.arrearsCents])).toEqual(card.map((r) => [r.tenancyId, r.cents]))
  expect(v.total).toBe(plain(arrearsTotalText(card)))
  const account = ledgerTableRows(HOUSE.ledger, { claims: [], plans: [], currentYear: 2026 })
  for (const r of v.rows) expect(account.find((x) => x.tenancyId === r.tenancyId)?.arrearsCents).toBe(r.arrearsCents)
  // Ohne Gestundetes keine Spalte dafür
  expect(v.blocks[0]?.table?.columns.map((c) => c.label)).toEqual(['Mieter', 'Rückstand', 'Nur noch über die Abrechnung', 'Offen sind'])
  expect(v.blocks[0]?.table?.rows[0]?.cells[3]).toEqual(['November bis Dezember 2026: 2.000,00 €', 'aus früheren Jahren: 500,00 €'])
  expect(v.blocks[0]?.table?.rows[1]?.cells[0]).toEqual(['Weg', 'OG', 'ausgezogen am 30.06.2025'])
})

test('Gestundetes, nur über die Abrechnung Offenes und Forderungen stehen daneben und zählen nicht mit', () => {
  const v = view([part('A', ledger([row('a', { arrearsCents: 20000, notDemandableCents: 5000 }), row('b'), row('c')]), {
    plans: [plan('a'), plan('c', { overdueCents: 0 }), plan('b', { openCents: 0, overdueCents: 0 })],
    claims: { claims: [claim('b'), claim('a', { kind: 'arrears', label: 'Mietrückstand Mai 2024', openCents: 70000, amountCents: 70000, designation: 'forderung:x' }), claim('c', { superseded: true, openCents: 0 }), claim('c', { designation: 'z', openCents: -500, paidCents: 20500 })], stale: [{ paymentId: 'q', tenancyId: 'a', date: '2026-02-01', cents: 900, designatedClaim: 'weg' }] },
  })])
  expect(v.total).toBe('1 Mietverhältnis mit Rückstand, zusammen 200,00 €.')
  expect(v.beside).toBe('Daneben, nicht im Rückstand enthalten: in Raten gestundet 1.000,00 €, nur noch über die Abrechnung einforderbar 50,00 €, sonstige Forderungen offen 900,00 €.')
  expect(cells(v.blocks[0]?.table)?.map((r) => r.slice(0, 4))).toEqual([['Mieter a', '200,00 €', '400,00 €', '50,00 €'], ['Mieter c', '-', '600,00 €', '-']])
  expect(v.blocks[0]?.claims?.rows.map((r) => [r.cells[0]?.[0], r.cells[1]?.[0], r.cells[3]?.[0]])).toEqual([
    ['Mieter a', 'Mietrückstand Mai 2024', 'offen 700,00 €'], ['Mieter b', 'Schaden Tür', 'offen 200,00 €'], ['Mieter c', 'Schaden Tür', 'zu viel gezahlt, zu erstatten 5,00 €'],
  ])
  expect(v.notes.join(' ')).toContain('1 Zahlung zu einer Forderung, die es nicht mehr gibt (9,00 € eingegangen)')
})

test('Fälliges, dessen Eingang noch erwartet wird, ist genannt und kein Rückstand', () => {
  const v = view([part('A', ledger([row('a', { months: months((m) => (m === 12 ? { paidCents: 40000, status: 'notDue', openRentCents: 60000, dueOn: '2026-12-20' } : {})) })]))])
  expect(v).toMatchObject({ rows: [], total: 'Kein Mieter ist mit der Miete im Rückstand.' })
  expect(v.notes.join(' ')).toContain('Fällig, aber noch nicht als Rückstand gezählt, weil der Eingang noch erwartet wird: 600,00 € bei 1 Mieter.')
})

test('nichts erfasst oder in einem anderen Programm: kein „kein Rückstand“, je Objekt ein Strich', () => {
  const away = part('A', ledger([row('a', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } })]), { rentElsewhere: true, rentRecorded: false })
  expect(view([away]).total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  expect(view([away]).notes.join(' ')).toContain('Ohne die Mieten, die Sie in einem anderen Programm einziehen.')
  const never = part('B', ledger([row('n', { arrearsCents: 1100000, paidYearCents: 0 })]), { rentRecorded: false })
  const v = view([away, never, HOUSE, part('D', ledger([]))])
  expect(cells(v.perProperty)?.map((r) => r.slice(0, 3))).toEqual([['Haus A', '-', '-'], ['Haus B', '1', '11.000,00 €'], ['Haus A', '2', '2.800,00 €'], ['Haus D', '-', '-']])
  expect(v.notes.join(' ')).toContain('Noch keine Miete erfasst: Haus B.')
  expect(v.notes.join(' ')).toContain('Ohne die Mieten von Haus A, die')
})

test('archiviert: mit Rückstand weiter da, ohne genannt; gekauft: der Satz nur, wenn etwas von davor offen sein kann', () => {
  const v = view([part('A', HOUSE.ledger, { archivedOn: '2026-05-01', ownedFrom: '2025-07-01' }), part('B', ledger([row('b')]), { archivedOn: '2025-01-01', ownedFrom: '2025-07-01' })])
  expect(v.notes.join(' ')).toContain('Archiviert: Haus A (01.05.2026). Was noch offen ist, steht weiter hier.')
  expect(v.notes.join(' ')).toContain('Archiviert und nichts mehr offen, deshalb nicht gezeigt: Haus B (01.01.2025).')
  expect(v.notes.join(' ')).toMatch(/Vor dem Eigentumsübergang sind es die Mieten des vorigen Eigentümers: Haus A \(01\.07\.2025\)/)
  expect(v.perProperty?.rows).toHaveLength(1)
  const only = part('A', ledger([row('a', { arrearsCents: 200000, months: months((m) => (m >= 11 ? open : {})) })]), { ownedFrom: '2026-10-01' })
  expect(view([only]).notes.join(' ')).not.toContain('Eigentumsübergang')
})

test('Verjährung: nur wenn etwas Offenes so alt sein kann, nicht bei einem Mietkonto, das erst später beginnt', () => {
  const has = (r: RentLedgerRow) => view([part('A', ledger([r]))]).notes.some((n) => n.includes('verjähren drei Jahre'))
  expect(has(LATE)).toBe(true)
  expect(has({ ...LATE, ledgerStart: '2025-10-01' })).toBe(false)
  expect(has(row('a', { arrearsCents: 200000, months: LATE.months }))).toBe(false)
})

test('Filter und Gruppen: was fehlt, steht mit Betrag da', () => {
  const v = view([{ ...HOUSE, units: new Map([['a', { kind: 'lager', areaM2: 10 }], ['weg', { kind: 'wohnung', areaM2: 50 }]]) }], ['usage:wohnung'])
  expect(v.rows.map((r) => r.tenancyId)).toEqual(['weg'])
  expect(v.hidden).toBe('Nicht enthalten: 1 Mieter (Rückstand 2.500,00 €).')
  const flat = view([HOUSE, part('B', ledger([row('z', { arrearsCents: 90000 })]))], [], 'none')
  expect(flat.blocks).toHaveLength(1)
  expect(flat.blocks[0]?.table?.rows.map((r) => r.cells[0]?.slice(0, 3))).toEqual([['Mieter a', 'W a', 'Haus A'], ['Mieter z', 'W z', 'Haus B'], ['Weg', 'OG', 'Haus A']])
})

test('viele Objekte: die Sätze bleiben kurz', () => {
  const v = view(Array.from({ length: 25 }, (_, i) => part(String(i), HOUSE.ledger, { archivedOn: '2026-05-01', ownedFrom: '2026-12-01', rentElsewhere: true, rentRecorded: false })))
  for (const n of v.notes) expect(n.length, n).toBeLessThan(480)
})

test('die Datei hat je Mieter eine Zeile mit getrennten Spalten, auch für den, der nur eine Forderung offen hat; das Blatt dieselben Zellen', () => {
  const p = part('A', HOUSE.ledger, { claims: { claims: [claim('b')], stale: [] } })
  const lines = plain(rentArrearsCsv(view([p]))).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Mieter;Wohnung;Ausgezogen am;Rückstand (EUR);In Raten gestundet (EUR);Nur noch über die Abrechnung (EUR);Mietrückstand aus einem anderen Programm (EUR);Sonstige Forderungen offen (EUR);Hinweis')
  expect(lines[1]).toMatch(/^Mieter a;W a;;2500,00;;;;;November bis Dezember 2026: 2.000,00 €/)
  expect(lines[2]).toMatch(/^Weg;OG;.*;300,00;;10,00;;;/)
  expect(lines[3]).toMatch(/^Mieter b;W b;;;;;;200,00;Schaden Tür: offen 200,00 €/)
  expect(rentArrearsCsv(view([p, part('B', ledger([]))])).replace('\ufeff', '')).toMatch(/^Objekt;Mieter;/)
  const v = view([p])
  const sheet = plain(rentArrearsPrint(v, []))
  expect(sheet.sections?.[0]?.groups[0]?.rows).toEqual(v.blocks[0]?.table?.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(sheet.total).toContain('2 Mietverhältnisse mit Rückstand, zusammen 2.800,00 €.')
})

test('verkauft: Rückstand von davor bleibt, ein Satz sagt, dass danach nichts offen ist', () => {
  const v = view([part('A', ledger([{ ...LATE, rentTransfer: { from: '2026-12' } }]), { archivedOn: '2026-12-01' }), HOUSE])
  expect(v.rows[0]?.arrearsCents).toBe(250000)
  expect(v.notes).toContain('Verkauft oder übertragen: Haus A. Miete nach dem Übergang gebührt dem Erwerber und steht nicht als offen da.')
  expect(v.rows.flatMap((r) => r.notes).join(' ')).not.toContain('Erwerber')
})

// Durchsicht #1145 Teil 2, M1: „nichts mehr offen“ und „kein Rückstand“ nur, wo Mieten erfasst sind
test('archiviert ohne erfasste Miete oder mit einem anderen Programm: nicht „nichts mehr offen“, sondern genannt, auch einzeln und auf dem Blatt', () => {
  const never = part('N', ledger([row('n', { paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })]), { archivedOn: '2025-12-31', rentRecorded: false })
  const away = part('W', ledger([row('w', { rentElsewhere: { from: '2026-01', sollCents: 1200000 } })]), { archivedOn: '2026-06-30', rentElsewhere: true })
  const done = part('F', ledger([row('f', { rentTransfer: { from: '2025-01', whole: true } })]), { archivedOn: '2025-01-01' })
  const v = view([HOUSE, never, away, done])
  const notes = v.notes.join(' ')
  expect(notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht: Haus N.')
  expect(notes).toContain('Ohne die Mieten von Haus W, die')
  expect(notes).toContain('Archiviert und nichts mehr offen, deshalb nicht gezeigt: Haus F (01.01.2025).')
  // Der Satz zum Übergang nennt auch Objekte, die nicht gezeigt sind
  expect(notes).toContain('Verkauft oder übertragen: Haus N, Haus F.')
  expect(cells(v.perProperty)?.map((r) => r.slice(0, 3))).toEqual([['Haus A', '2', '2.800,00 €'], ['Haus N', '-', '-'], ['Haus W', '0', '0,00 €']])
  // Auch wenn der Filter keinen ihrer Mieter zeigt
  expect(view([HOUSE, never], ['usage:lager']).notes.join(' ')).not.toContain('nichts mehr offen')
  const single = view([never])
  expect(single.total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  expect(single.notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht.')
  expect(plain(rentArrearsPrint(single, [])).notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht.')
  // Ein archiviertes Haus ohne ein Mietverhältnis hatte nie etwas offen
  expect(view([HOUSE, part('L', ledger([]), { archivedOn: '2025-01-01', rentRecorded: false })]).notes.join(' ')).not.toContain('Keine Miete erfasst')
})
