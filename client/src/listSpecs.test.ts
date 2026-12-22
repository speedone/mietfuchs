// Was die einzelnen Listen für Gruppen, Grenzen, Druck und Datei anbieten (#1139, #1140).
import { describe, expect, test } from 'vitest'
import type { CostItem, Meter, PaymentListItem, RentIncreaseOverviewRow, Tenancy, Unit } from '../../shared/types.ts'
import { costTableSpec } from './costTable'
import { listCsv, listPlan, listPrint } from './listExport'
import { meterTableSpec } from './meterTable'
import { paymentTableSpec } from './paymentTable'
import { overviewProperties, overviewSpec, overviewViewRows } from './rentIncreaseOverview'
import { applyTable, EMPTY_TABLE_STATE, groupTable, visibleFilters, type TableSpec, type TableState } from './tableView'
import { tenancyTableSpec } from './tenancyTable'
import { unitChoices, unitTableRows, unitTableSpec } from './unitTable'

const TODAY = '2026-12-22'
const view = <R>(rows: readonly R[], spec: TableSpec<R>, s: Partial<TableState> = {}) => {
  const state = { ...EMPTY_TABLE_STATE, ...s }
  return { spec, state, result: applyTable(rows, spec, state) }
}
const heads = <R>(v: ReturnType<typeof view<R>>) => (groupTable(v.spec, v.state, v.result) ?? []).map((g) => `${g.label} (${g.count})${g.sums ? ` ${g.sums}` : ''}`.replace(/\u00a0/g, ' '))
const csvLines = <R>(v: ReturnType<typeof view<R>>) => listCsv(v).replace('\ufeff', '').trimEnd().split('\r\n')
const tenancy = (id: string, unitId: string, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 2 }], start: '2020-01-01', end: null, prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2020-01', monthlyCents: 50000 }], ...patch,
})

describe('Wohnungen', () => {
  const unit = (id: string, propertyId: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId, name: id, areaM2: 50, participates: true, ...patch })
  const rows = unitTableRows([
    { propertyId: 'p1', propertyName: 'Süd', units: [unit('A', 'p1', { rooms: 2 }), unit('B', 'p1', { rooms: 2, areaM2: 60 }), unit('C', 'p1', { rooms: 2.5 }), unit('WG', 'p1', { areaM2: 90 }), unit('Z1', 'p1', { parentUnitId: 'WG', areaM2: 20 })],
      tenancies: [tenancy('1', 'A'), tenancy('2', 'Z1', { costModel: 'inclusive', heatingModel: 'inclusive' })] },
    { propertyId: 'p2', propertyName: 'Nord', units: [unit('D', 'p2', { rooms: 2 })], tenancies: [] },
  ], TODAY)
  const spec = unitTableSpec({ all: true, floor: false, choices: unitChoices(rows) })
  test('alle freien 2-Zimmer-Wohnungen über alle Objekte mit zwei Chips, dann nur ein Objekt', () => {
    expect([...view(rows, spec, { filters: ['free', 'rooms-2'] }).result.shown]).toEqual(['p1:B', 'p2:D'])
    expect([...view(rows, spec, { filters: ['free', 'rooms-2', 'property-p2'] }).result.shown]).toEqual(['p2:D'])
    const chips = visibleFilters(rows, spec.filters ?? [], [])
    expect(chips.map((g) => g.group).slice(0, 3)).toEqual(['Objekt', 'Stand', 'Zimmer'])
    expect(chips[2]?.chips.map((c) => `${c.label} ${c.count}`)).toEqual(['2 Zimmer 3', '2,5 Zimmer 1'])
  })
  test('ein Objekt: kein Filter und keine Gruppe nach Objekt', () => {
    const one = rows.filter((r) => r.propertyId === 'p1')
    const s = unitTableSpec({ all: false, floor: false, choices: unitChoices(one) })
    expect(s.filters?.some((f) => f.group === 'Objekt')).toBe(false)
    expect(s.groupings?.some((g) => g.id === 'property')).toBe(false)
  })
  test('Gruppen nach Objekt: ein Zimmer zählt nicht noch einmal zur Fläche, eine Inklusivmiete nicht zur Kaltmiete', () => {
    expect(heads(view(rows, spec, { group: 'property' }))).toEqual(['Nord (1) Wohnfläche 50 m²', 'Süd (5) Wohnfläche 250 m² · Kaltmiete 500,00 € (ohne 1 Miete inkl. Nebenkosten)'])
  })
  test('Gruppen nach Stand, Zimmerzahl und Größe', () => {
    expect(heads(view(rows, spec, { group: 'status' })).map((h) => h.split(' (')[0])).toEqual(['Vermietet', 'Frei'])
    expect(heads(view(rows, spec, { group: 'rooms' })).map((h) => h.split(')')[0])).toEqual(['2 Zimmer (3', '2,5 Zimmer (1', 'Ohne Zimmerzahl (2'])
    expect(heads(view(rows, spec, { group: 'size' })).map((h) => h.split(' (')[0])).toEqual(['40 bis unter 60 m²', '60 bis unter 80 m²', '80 bis unter 100 m²', 'Ohne Größenklasse'])
  })
  test('Blatt: was im Kopf der Gruppe steht, wiederholt keine Spalte', () => {
    expect(listPlan(view(rows, spec)).columns[0]?.label).toBe('Objekt')
    expect(listPlan(view(rows, spec, { group: 'property' })).columns.map((c) => c.label)).not.toContain('Objekt')
  })
  test('nach Stand gruppiert bleibt „vermietet seit …“ auf Blatt und in der Datei, die Gruppe hat ihre eigene Spalte', () => {
    const v = view(rows, spec, { group: 'status' })
    expect(listPlan(v).columns.map((c) => c.label)).toContain('Stand')
    const lines = csvLines(v)
    expect(lines[0]).toMatch(/^Gruppe \(Stand\);Objekt;.*;Stand;/)
    expect(lines[1]).toMatch(/^Vermietet;Süd;A;.*;vermietet seit 01\.01\.2020;/)
    expect(csvLines(view(rows, spec, { group: 'property' }))[0]).toMatch(/^Objekt;Name;/)
  })
  test('Datei: Stand als Wort, die Inklusivmiete gekennzeichnet, das Zimmer mit seiner Wohnung', () => {
    const lines = csvLines(view(rows, spec))
    expect(lines[0]).toBe('Objekt;Name;Art;Zimmer;Wohnfläche (m²);Mieter;Kaltmiete heute (EUR);Kaltmiete je m² (EUR);Stand;Hinweis;Notiz')
    expect(lines[1]).toBe('Süd;A;Wohnung;2;50;Mieter 1;500,00;10,00;vermietet seit 01.01.2020;;')
    expect(lines.find((l) => l.includes('Z1'))).toMatch(/^Süd;Z1 \(Zimmer in WG\);[^;]*;;20;Mieter 2;500,00;;vermietet seit 01\.01\.2020;Miete inkl\. Nebenkosten;$/)
  })
})

test('Mietverhältnisse: Summen nur über laufende, Einzug und Auszug statt Zeitraum', () => {
  const list = [tenancy('1', 'u1'), tenancy('2', 'u1', { end: '2021-05-31' }), tenancy('3', 'u2', { costModel: 'inclusive' })]
  const spec = tenancyTableSpec([{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }] as Unit[], TODAY)
  expect(heads(view(list, spec, { group: 'unit' }))[0]).toBe('EG (2) Kaltmiete heute 500,00 € (ohne 1 früheres) · Vorauszahlung heute 100,00 € (ohne 1 früheres)')
  expect(heads(view(list, spec, { group: 'unit' }))[1]).toContain('Vorauszahlung')
  expect(csvLines(view(list, spec))[2]).toBe('Mieter 2;;EG;2;01.01.2020;31.05.2021;500,00;100,00;;;')
  expect(listPlan(view(list, spec)).columns.map((c) => c.label)).not.toContain('Zeitraum')
})

test('Kosten: Summe je Gruppe ohne laufende Heizperiode', () => {
  const item = (id: string, category: string, amountCents: number, patch: Partial<CostItem> = {}): CostItem => ({ id, propertyId: 'p', period: '2025', category, description: id, amountCents, key: 'area', ...patch } as CostItem)
  const spec = costTableSpec([], (i) => i.id === 'laufend')
  const list = [item('a', 'Müllabfuhr', 1000), item('laufend', 'Heizung und Warmwasser', 9000), item('b', 'Müllabfuhr', 550)]
  expect(heads(view(list, spec, { group: 'category' }))).toEqual(['Heizung und Warmwasser (1) Summe 0,00 € (ohne laufende Heizperiode)', 'Müllabfuhr (2) Summe 15,50 €'])
})

test('Zahlungen: Gruppen nach Monat in der Folge der Monate, mit Summe', () => {
  const pay = (id: string, date: string, amountCents: number) => ({ id, tenancyId: 't', date, amountCents, kind: 'rent' }) as PaymentListItem
  const spec = paymentTableSpec(new Map([['t', 'Becker']]))
  expect(heads(view([pay('1', '2025-10-02', 100), pay('2', '2025-02-01', 200), pay('3', '2025-10-05', 300)], spec, { group: 'month' }))).toEqual(['Februar 2025 (1) Summe 2,00 €', 'Oktober 2025 (2) Summe 4,00 €'])
})

test('Zähler: Verbrauch als Zahl mit Einheit daneben, Sparte als Wort, keine Summe', () => {
  const m = { id: 'm', name: 'Haupt', type: 'kaltwasser', unit: 'm³', unitId: null, meterNumber: '007' } as Meter
  const v = view([{ meter: m, place: 'Haus', consumption: 1234.5 }], meterTableSpec, { group: 'type' })
  expect(csvLines(v)).toEqual(['Zähler;Zählernummer;Zuordnung;Sparte;Verbrauch;Einheit;geeicht bis Ende', 'Haupt;007;Haus;Kaltwasser;1234,5;m³;'])
  expect(heads(v)).toEqual(['Kaltwasser (1)'])
})

test('Mieterhöhungen: je m² von/bis und Objekt; die Summe nur über gezeigte Mehrbeträge', () => {
  const base = {
    unitId: 'u', unitName: 'EG', room: false, unitKind: null, areaM2: 50, inclusive: false, rentCapUnknown: false, currentSince: '2020-01-01', currentCents: 40000, receivedOn: '2026-12-22', effectiveFrom: '2027-03',
    earliestReceivedOn: null, cap: { limitCents: 46000, percent: 15, modernizationCents: 0 }, maxCents: null, needs: [], reason: null, rentKind: 'free', openIncrease: null, staggeredLastFrom: null, comparableIn: 0, notes: [],
  }
  const raw = [
    { ...base, tenancyId: 'a', propertyId: 'p1', propertyName: 'Süd', tenantName: 'A', rentTodayCents: 40000, status: 'now', increaseCents: 6000 },
    { ...base, tenancyId: 'b', propertyId: 'p2', propertyName: 'Nord', tenantName: 'B', rentTodayCents: 60000, status: 'excluded', increaseCents: 7000 },
  ] as unknown as RentIncreaseOverviewRow[]
  const rows = overviewViewRows(raw, null)
  const spec = overviewSpec({ all: true, properties: overviewProperties(raw) })
  expect([...view(rows, spec, { ranges: { perM2: { from: '', to: '8,00' } } }).result.shown]).toEqual(['a'])
  expect([...view(rows, spec, { filters: ['property-p2'] }).result.shown]).toEqual(['b'])
  expect(heads(view(rows, spec, { group: 'status' }))).toEqual(['Jetzt möglich (1) Mehrbetrag 60,00 €', 'Nicht möglich oder ausgeschlossen (1)'])
  expect(listPlan(view(rows, spec)).total?.replace(/\u00a0/g, ' ')).toBe('Mehrbetrag 60,00 €')
})

describe('Befunde der Durchsicht', () => {
  const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
  test('S1: eine Position der laufenden Heizperiode ist auf Blatt und in der Datei gekennzeichnet', () => {
    const list = [{ id: 'a', propertyId: 'p', period: '2025-01', category: 'Heizung', description: 'Gas', amountCents: 100, key: 'area' }, { id: 'b', propertyId: 'p', period: '2025-01', category: 'Müllabfuhr', description: 'Tonne', amountCents: 50, key: 'area' }] as CostItem[]
    const v = view(list, costTableSpec([], (i) => i.id === 'a'))
    const plan = listPlan(v)
    const at = plan.columns.findIndex((c) => c.label === 'Hinweis')
    expect(plan.sections[0]?.groups[0]?.rows.map((r) => r.cells[at])).toEqual(['Laufende Heizperiode: zählt erst in der Abrechnung des Zeitraums, in dem sie endet.', ''])
    expect(csvLines(v)[1]).toContain('Laufende Heizperiode')
    // Ohne laufende Heizperiode keine leere Spalte auf dem Papier
    expect(listPlan(view(list, costTableSpec([]))).columns.map((c) => c.label)).not.toContain('Hinweis')
  })
  test('S2: Mieten von heute, mit Vermerk über künftige, frühere und nicht erfasste, nur bei Bedarf', () => {
    const spec = tenancyTableSpec([{ id: 'u1', name: 'EG' }] as Unit[], TODAY)
    const now = tenancy('1', 'u1')
    expect(plain(listPlan(view([now], spec)).total)).toBe('Kaltmiete heute 500,00 € · Vorauszahlung heute 100,00 €')
    const list = [now, tenancy('2', 'u1', { end: '2021-05-31' }), tenancy('3', 'u1', { start: '2027-02-01' }), tenancy('4', 'u1', { start: '2027-03-01' }), tenancy('5', 'u1', { baseRents: [], prepayments: [] })]
    expect(plain(listPlan(view(list, spec)).total)).toBe('Kaltmiete heute 500,00 € (ohne 2 künftige, ohne 1 früheres, 1 nicht erfasst) · Vorauszahlung heute 100,00 € (ohne 2 künftige, ohne 1 früheres, 1 nicht erfasst)')
  })
  test('S2: Mietverhältnisse filtern nach Stand', () => {
    const spec = tenancyTableSpec([{ id: 'u1', name: 'EG' }] as Unit[], TODAY)
    const list = [tenancy('1', 'u1'), tenancy('2', 'u1', { end: '2021-05-31' }), tenancy('3', 'u1', { start: '2027-02-01' })]
    expect(visibleFilters(list, spec.filters ?? [], [])[0]?.chips.map((c) => `${c.label} ${c.count}`)).toEqual(['Laufend 1', 'Künftig 1', 'Beendet 1'])
    expect([...view(list, spec, { filters: ['future'] }).result.shown]).toEqual(['3'])
  })
  test('S2: bei mehreren Teilen steht das Gesamt im Kopf des Blatts, nicht unter dem letzten Teil', () => {
    const spec = tenancyTableSpec([{ id: 'u1', name: 'EG' }] as Unit[], TODAY)
    const list = [tenancy('1', 'u1'), tenancy('2', 'u1', { end: '2021-05-31' })]
    const v = view(list, spec)
    const two = listPrint('Mietverhältnisse', listPlan(v, [{ title: 'Laufende und künftige', rows: list.slice(0, 1) }, { title: 'Frühere', rows: list.slice(1) }]), [])
    expect(two.total).toBeNull()
    expect(two.facts.at(-1)?.label).toBe('Gesamt')
    expect(plain(two.facts.at(-1)?.value)).toContain('Kaltmiete heute 500,00 € (ohne 1 früheres)')
    expect(listPrint('Mietverhältnisse', listPlan(v), []).total).not.toBeNull()
  })
  test('S3: Zimmer und Wohnung in verschiedenen Gruppen: Vermerk an der Fläche', () => {
    const u = (id: string, patch: Partial<Unit>): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true, ...patch })
    const rows = unitTableRows([{ propertyId: 'p', propertyName: 'Süd', units: [u('WG', { areaM2: 90, rooms: 4 }), u('Z1', { parentUnitId: 'WG', areaM2: 20 }), u('Z2', { parentUnitId: 'WG', areaM2: 15 })], tenancies: [] }], TODAY)
    const spec = unitTableSpec({ all: false, floor: false, choices: unitChoices(rows) })
    expect(heads(view(rows, spec, { group: 'rooms' }))).toEqual(['4 Zimmer (1) Wohnfläche 90 m²', 'Ohne Zimmerzahl (2) Wohnfläche 35 m² (2 Zimmer, auch in der Fläche ihrer Wohnung enthalten)'])
    expect(plain(listPlan(view(rows, spec)).total)).toBe('Wohnfläche 90 m²')
  })
  test('S6: der Zweck einer Zahlung steht auf Blatt und in der Datei', () => {
    const p = [{ id: '1', tenancyId: 't', date: '2025-10-02', amountCents: 100, kind: 'tenantClaim' }, { id: '2', tenancyId: 't', date: '2025-10-03', amountCents: 100, kind: 'rent' }] as PaymentListItem[]
    const v = view(p, paymentTableSpec(new Map([['t', 'Becker']]), (x) => (x.kind === 'tenantClaim' ? 'für Schaden: Tür' : null)))
    expect(csvLines(v)[0]).toContain(';Für Monat;Zweck;Notiz')
    expect(csvLines(v)[1]).toContain('für Schaden: Tür')
    expect(listPlan(v).columns.map((c) => c.label)).toContain('Zweck')
  })
  test('je m²: ein Satz sagt, dass Inklusivmieten herausfallen', () => {
    for (const ranges of [unitTableSpec({ all: false, floor: false }).ranges, overviewSpec({ all: false }).ranges]) {
      expect(ranges?.find((r) => r.id === 'perM2')?.hint).toBe('Mieten inkl. Nebenkosten haben keinen Wert je m² und fallen heraus.')
    }
  })
})

