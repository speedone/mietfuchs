// „Nachzahlungen und Guthaben aus Abrechnungen“ (#1145): dieselben Posten und Summen wie die Karte im Mietkonto, gefiltert, gruppiert,
// mit allem, was in keiner Summe steckt.
import { expect, test } from 'vitest'
import { periodKey } from '../../shared/period.ts'
import { settlementClaimTableSpec } from './ledgerTable'
import { listCsv } from './listExport'
import { EMPTY_REPORT_FILTER, type GroupingId, type ReportFilter } from './reportFilter'
import { claimState, settlementClaimsCsv, settlementClaimsPrint, settlementClaimsView, type ClaimsPart } from './settlementClaimsReportView'
import { claimsForYear } from './settlementClaimsView'
import { applyTable, EMPTY_TABLE_STATE, sumsText } from './tableView'
import type { SettlementClaim, UnassignedSettlementPayment } from './types'

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const claim = (id: string, over: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: `h|2025-01|${id}`, designation: 'h|2025-01', tenancyId: id, tenantName: `Mieter ${id}`, unitName: 'EG', tenancyEnd: null, label: 'Abrechnung 2025',
  source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31', sentAt: '2026-02-20', closedOn: '2026-02-18', dueCents: 30000, openCents: 30000, payments: [], ...over,
})
const loose: UnassignedSettlementPayment = { paymentId: 'x', tenancyId: 'a', tenantName: 'Mieter a', unitName: 'EG', date: '2026-04-01', cents: 5000 }
const part = (id: string, claims: SettlementClaim[], patch: Partial<ClaimsPart> = {}, unassigned: UnassignedSettlementPayment[] = []): ClaimsPart => ({
  id, name: `Haus ${id}`, claims: { claims, unassigned, staleDesignations: [] }, archivedOn: null, ownedFrom: null, rentElsewhere: false,
  units: new Map(claims.map((c) => [c.tenancyId, { kind: 'wohnung' as const, areaM2: 50 }])), ...patch,
})
const OPEN = claim('a')
const CREDIT = claim('b', { dueCents: -12000, openCents: -12000 })
const PAID = claim('c', { openCents: 0, payments: [{ paymentId: 'p', date: '2026-03-10', cents: 30000 }] })
const OFFSET = claim('d', { dueCents: -5000, openCents: -5000, rentArrearsOffsetCents: 5000 })
const HOUSE = part('A', [OPEN, CREDIT, PAID, OFFSET])
const view = (parts: ClaimsPart[], filters: string[] = [], grouping: GroupingId = 'property', year = 2026) => {
  const filter: ReportFilter = { ...EMPTY_REPORT_FILTER, filters }
  return plain(settlementClaimsView(parts, filter, grouping, parts.length > 1, year, 2026))
}

test('ein Haus: Zeilen und Summen wie die Karte des Mietkontos', () => {
  const v = view([HOUSE])
  expect(v.blocks[0]?.table.rows.map((r) => r.cells.at(-1)?.[0])).toEqual(['300,00 € offen', '120,00 € zu erstatten', 'beglichen', 'gleicht Rückstand aus'])
  expect(v.total).toBe('Nachzahlungen offen 300,00 €, Guthaben zu erstatten 120,00 €')
  const card = plain(sumsText(settlementClaimTableSpec, claimsForYear(HOUSE.claims.claims, 2026, 2026)) ?? '')
  for (const amount of ['300,00 €', '120,00 €']) expect(card).toContain(amount)
  expect(v.perProperty).toBeNull()
})

test('der Stand eines Postens folgt den Chips der Karte', () => {
  for (const c of [OPEN, CREDIT, PAID, OFFSET]) for (const f of settlementClaimTableSpec.filters ?? []) expect(f.test(c), `${c.tenancyId} ${f.id}`).toBe(claimState(c) === f.id)
})

test('mehrere Häuser: je Objekt ein Abschnitt, ein Haus ohne Posten hat einen Strich', () => {
  const v = view([HOUSE, part('B', [claim('e', { openCents: 10000 })]), part('C', [])])
  expect(v.blocks.map((b) => b.title)).toEqual(['Haus A', 'Haus B'])
  expect(v.perProperty?.rows.map((r) => r.cells.map((c) => c[0]))).toEqual([['Haus A', '4', '300,00 €', '120,00 €'], ['Haus B', '1', '100,00 €', '0,00 €'], ['Haus C', '0', '-', '-']])
  expect(v.perProperty?.foot?.map((c) => c[0])).toEqual(['Summe über 3 Objekte', '5', '400,00 €', '120,00 €'])
  expect(view([HOUSE, part('B', [OPEN])], [], 'status').blocks.map((b) => [b.title, b.table.rows.length])).toEqual([['Nachzahlung offen', 2], ['Zu erstatten', 1], ['Ausgeglichen', 2]])
})

test('Filter: was fehlt, steht mit Betrag da', () => {
  const v = view([HOUSE], ['claim:open'])
  expect(v.rows.map((r) => r.tenancyId)).toEqual(['a'])
  expect(v.hidden).toBe('Nicht enthalten: 3 Posten (Nachzahlungen offen 0,00 €, Guthaben zu erstatten 120,00 €).')
  expect(view([HOUSE], ['result:credit']).rows.map((r) => r.tenancyId)).toEqual(['b', 'd'])
  expect(view([HOUSE], ['usage:lager'])).toMatchObject({ rows: [], blocks: [] })
})

test('das Jahr: Ausgeglichenes nur in seinem Jahr, Offenes auch danach', () => {
  expect(view([HOUSE], [], 'none', 2024).rows).toEqual([])
  expect(view([part('A', [claim('alt', { periodTo: '2022-12-31', sentAt: '2023-03-01' })])]).rows).toHaveLength(1)
})

test('erst nach dem gewählten Jahr versandt: nicht in der Summe, aber mit Betrag und Jahr genannt', () => {
  const late = claim('spaet', { periodTo: '2024-12-31', sentAt: '2026-03-01', openCents: 12000 })
  const one = view([part('A', [late, PAID], { archivedOn: '2026-05-01' })], [], 'none', 2025)
  expect(one.rows.map((r) => r.tenancyId)).not.toContain('spaet')
  expect(one.notes).toContain('Weitere offene Posten, erst nach 2025 versandt oder abgeschlossen: Nachzahlungen offen 120,00 €, Guthaben zu erstatten 0,00 €, siehe Kalenderjahr 2026.')
  expect(one.notes.join(' ')).not.toContain('steht weiter hier')
  expect(view([part('A', [late]), part('B', [])], [], 'none', 2025).notes.join(' ')).toContain('0,00 € (Haus A), siehe Kalenderjahr 2026.')
  expect(view([part('A', [late])]).notes).toEqual([])
  expect(view([part('A', [late])], ['claim:owed'], 'none', 2025).notes).toEqual([])
})

test('Zahlungen ohne Abrechnung, anderes Programm, archiviert und gekauft sind genannt, bei vielen Häusern gekürzt', () => {
  const one = view([part('A', [OPEN], { rentElsewhere: true, archivedOn: '2026-05-01', ownedFrom: '2026-01-15' }, [loose])]).notes.join(' ')
  for (const t of ['gehören zu keiner abgeschlossenen Abrechnung', 'in einem anderen Programm', 'Archiviert seit 01.05.2026', 'Eigentumsübergang am 15.01.2026']) expect(one).toContain(t)
  const many = view(Array.from({ length: 25 }, (_, i) => part(String(i), [OPEN, claim('a', { key: 'h|2024', dueCents: -100, openCents: -100 })], { rentElsewhere: true, archivedOn: '2026-05-01', ownedFrom: '2026-01-15' }, [loose])))
  for (const n of many.notes) expect(n.length, n).toBeLessThan(420)
  expect(many.notes.join(' ')).toContain('und 17 weitere')
  expect(many.blocks[0]?.notes.length).toBeGreaterThan(1)
})

test('die Datei ist die der Karte, mit mehreren Häusern davor das Objekt; das Blatt hat dieselben Zellen', () => {
  const rows = claimsForYear(HOUSE.claims.claims, 2026, 2026)
  expect(plain(settlementClaimsCsv(view([HOUSE])))).toBe(plain(listCsv({ spec: settlementClaimTableSpec, state: EMPTY_TABLE_STATE, result: applyTable(rows, settlementClaimTableSpec, EMPTY_TABLE_STATE) })))
  const v = view([HOUSE, part('B', [OPEN])])
  expect(settlementClaimsCsv(v).split('\r\n')[0]).toMatch(/^\ufeffObjekt;Mieter;/)
  // Derselbe Schlüssel in zwei Häusern verschluckt keine Zeile
  expect(settlementClaimsCsv(v).trimEnd().split('\r\n')).toHaveLength(6)
  const sheet = plain(settlementClaimsPrint(v, 2026, []))
  expect(sheet.sections?.[1]?.groups[0]?.rows).toEqual(v.blocks[0]?.table.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(sheet.total).toBe(v.total)
})
