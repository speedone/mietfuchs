// „Leerstand und Mietausfall“ über mehrere Objekte (#1144): weglassen und neu addieren, nie neu schätzen. „Nicht berechnet“ und
// „nicht in Mietfuchs geführt“ (#1119) stehen da und sind nie eine 0.
import { describe, expect, test } from 'vitest'
import type { UnitKind } from '../../shared/types.ts'
import type { VacancyReport, VacancyUnit } from '../../shared/vacancy.ts'
import { vacancyCsv } from '../../shared/vacancyCsv.ts'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import { arrearsTotalText, hiddenVacancyText, vacancyPrint, vacancyReportCsv, vacancyView, type VacancyPart } from './vacancyReportView'

const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const unit = (unitId: string, name: string, u: Partial<VacancyUnit> = {}): VacancyUnit => ({
  unitId, name, room: false, parentId: null, rentedDays: 365, selfDays: 0, vacantDays: 0, vacantMonthsTenths: 0, spans: [], lostRentCents: 0, bases: [], withoutBasisDays: 0, coveredByFlatDays: 0, ...u,
})
type Extra = { kinds?: Record<string, UnitKind>; arrears?: [string, string, number][]; over?: Partial<VacancyReport> }
const part = (id: string, name: string, units: VacancyUnit[], { kinds = {}, arrears = [], over = {} }: Extra = {}): VacancyPart => ({
  id, name,
  report: {
    propertyId: id, propertyName: name, year: 2025, window: { from: '2025-01-01', to: '2025-12-31' }, daysInYear: 365, units,
    arrears: arrears.map(([tenancyId, , cents]) => ({ tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: 'EG', cents, movedOut: null })), arrearsAsOf: '2026-02-03', arrearsError: null,
    totals: { lostRentCents: units.reduce((s, u) => s + u.lostRentCents, 0), arrearsCents: arrears.reduce((s, a) => s + a[2], 0) }, ...over,
  },
  units: new Map(units.map((u) => [u.unitId, { kind: kinds[u.unitId] ?? 'wohnung', areaM2: 50 }])), unitOf: new Map(arrears.map(([t, u]) => [t, u])),
})
const A = part('a', 'Haus A', [
  unit('eg', 'EG'), unit('wg', 'WG', { vacantDays: 90, vacantMonthsTenths: 30, lostRentCents: 360000 }),
  unit('z', 'Zimmer 1', { room: true, parentId: 'wg', vacantDays: 90, vacantMonthsTenths: 30, coveredByFlatDays: 90 }),
  unit('gar', 'Garage', { vacantDays: 61, vacantMonthsTenths: 20, lostRentCents: 10000 }),
], { kinds: { gar: 'stellplatz' }, arrears: [['t1', 'eg', 65000], ['t2', 'gar', 5000]] })
const B = part('b', 'Haus B', [unit('b1', 'EG', { vacantDays: 31, vacantMonthsTenths: 10, lostRentCents: 50000 })], { over: { rentElsewhere: true } })
const BROKEN = part('c', 'Haus C', [unit('c1', 'EG')], { over: { arrearsError: 'Einzug ohne Tag.' } })
const LATER = part('d', 'Haus D', [unit('d1', 'EG', { rentedDays: 0 })], { over: { window: null } })

function random(seed: number) {
  let s = seed
  return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}
const STOCKS = Array.from({ length: 60 }, (_, i) => {
  const next = random(i + 1)
  return Array.from({ length: 1 + next(4) }, (_p, p) => {
    const units = Array.from({ length: next(5) }, (_u, u) => { const days = next(3) === 0 ? 0 : next(365); return unit(`${p}u${u}`, `WE ${u}`, { vacantDays: days, lostRentCents: days * next(3000) }) })
    return part(`h${p}`, `Haus ${p}`, units, {
      kinds: Object.fromEntries(units.map((u) => [u.unitId, next(2) === 0 ? 'wohnung' as const : 'gewerbe' as const])),
      arrears: units.filter(() => next(2) === 0).map((u) => [`t${u.unitId}`, u.unitId, next(90000)]),
    })
  })
})

describe('Invarianten', () => {
  test('ohne Filter die Antwort selbst; Datei eines Objekts wie vom Server', () => {
    for (const parts of STOCKS) {
      const v = vacancyView(parts, EMPTY_REPORT_FILTER, 'property')
      expect(v.parts.map((p) => p.report)).toEqual(parts.map((p) => p.report))
      expect(hiddenVacancyText(v)).toBeNull()
      const [first] = parts
      if (parts.length === 1 && first) expect(vacancyReportCsv(v)).toBe(vacancyCsv(first.report))
    }
  })
  test('Gezeigtes und Nicht-Enthaltenes ergeben zusammen alles, bei jeder Gruppierung; das Blatt zeigt dieselben Zeilen', () => {
    for (const parts of STOCKS) for (const f of [EMPTY_REPORT_FILTER, filter({ filters: ['usage:gewerbe'] })]) for (const g of ['none', 'property'] as const) {
      const v = vacancyView(parts, f, g)
      expect(v.total.lostRentCents + v.hidden.lostRentCents).toBe(parts.reduce((s, p) => s + p.report.totals.lostRentCents, 0))
      expect(v.total.arrearsCents + v.hidden.arrearsCents).toBe(parts.reduce((s, p) => s + p.report.totals.arrearsCents, 0))
      expect(v.blocks.reduce((s, b) => s + b.lostRentCents, 0)).toBe(v.total.lostRentCents)
      const rows = v.blocks.reduce((s, b) => s + b.units.length + b.arrears.length, 0)
      expect((vacancyPrint(v, []).sections ?? []).filter((s) => !s.title?.startsWith('Summe je')).flatMap((s) => s.groups.flatMap((x) => x.rows)).length).toBe(rows)
    }
  })
})

test('mehrere Objekte: je Objekt eine Zeile, ein Rückstand ohne Mietkonto oder in einem anderen Programm steht nicht als 0 da', () => {
  const v = vacancyView([A, B, BROKEN, LATER], EMPTY_REPORT_FILTER, 'property')
  expect(v.perProperty.map((p) => p.cells.map(plain))).toEqual([
    ['Haus A', '3', '3.700,00 €', '700,00 €'],
    ['Haus B', '1', '500,00 €', 'anderes Programm'],
    ['Haus C', '0', '0,00 €', 'nicht berechnet'],
    ['Haus D', '-', '-', '0,00 €'],
  ])
  expect(v.foot.map(plain)).toEqual(['Summe über 4 Objekte', '4', '4.200,00 €', '700,00 €'])
  expect(v.gaps).toEqual([
    'In Haus D zählt im Jahr 2025 kein Tag (vor dem Eigentumsübergang oder nach dem Archivieren).',
    'Der Mietrückstand fehlt für Haus C, das Mietkonto 2025 lässt sich nicht rechnen: Einzug ohne Tag.',
    'Ohne die Mieten von Haus B, die Sie in einem anderen Programm einziehen.',
    'Zimmer zählen als eigene Einheit.',
  ])
  expect(plain(arrearsTotalText(v))).toBe('Mietrückstand laut Mietkonto 2025, Stand 03.02.2026: 700,00 €.')
})

test('kein Rückstand bekannt, weil kein Mietkonto zu rechnen ist: nicht „kein Rückstand“ und keine 0', () => {
  const v = vacancyView([BROKEN, { ...BROKEN, id: 'x', name: 'Haus X' }], EMPTY_REPORT_FILTER, 'none')
  expect(v.foot.at(-1)).toBe('nicht berechnet')
  expect(arrearsTotalText(v)).toBe('Der Mietrückstand 2025 ist nicht berechnet.')
})

test('ein Filter nennt, was er weglässt; das Zimmer nennt seine Wohnung auch dann, in Tabelle, Blatt und Datei', () => {
  const v = vacancyView([A], filter({ filters: ['usage:stellplatz'] }), 'none')
  expect(v.blocks[0]?.units.map((u) => u.name)).toEqual(['Garage'])
  expect(plain(hiddenVacancyText(v))).toBe('Nicht enthalten: 3 Einheiten (entgangene Kaltmiete 3.600,00 €) und 1 Mietrückstand (650,00 €).')
  expect(plain(vacancyPrint(v, []).sections?.[0]?.notes?.[0])).toMatch(/^Nicht enthalten: 3 Einheiten/)
  const small = { ...A, units: new Map([...A.units].map(([id, f]) => [id, { ...f, areaM2: id === 'z' ? 15 : 80 }])) }
  const rooms = vacancyView([small], filter({ ranges: { area: { from: '', to: '20' } } }), 'none')
  expect(rooms.blocks[0]?.units.map((u) => [u.name, u.note])).toEqual([['Zimmer 1', 'Zimmer von WG. 90 Tage mit der Miete der Wohnung geschätzt']])
  expect(vacancyReportCsv(rooms)).toContain('Zimmer von WG')
})

test('ohne Gruppen über mehrere Objekte: eine Tabelle, jede Einheit mit ihrem Objekt', () => {
  const v = vacancyView([A, B], EMPTY_REPORT_FILTER, 'none')
  expect(v.blocks).toHaveLength(1)
  expect(v.blocks[0]?.units.at(-1)?.name).toBe('Haus B · EG')
  expect(v.blocks[0]?.arrears[0]?.unit).toBe('Haus A · EG')
})

test('ein Leerstand ohne vereinbarte Miete: Summen sagen „nicht geschätzt“, und die Übersicht nennt die Zahl der Einheiten', () => {
  const free = unit('x', 'X', { rentedDays: 0, vacantDays: 365, vacantMonthsTenths: 120, withoutBasisDays: 365 })
  const parts = [part('a', 'Haus A', [free]), part('b', 'Haus B', [unit('y', 'Y', { vacantDays: 31, lostRentCents: 50000 })])]
  const v = vacancyView(parts, EMPTY_REPORT_FILTER, 'property', true)
  expect(v.perProperty.map((p) => p.cells[2]?.replace(/\u00a0/g, ' '))).toEqual(['nicht geschätzt', '500,00 €'])
  expect(v.blocks[0]?.lostText).toBe('nicht geschätzt')
  expect(v.foot[2]?.replace(/\u00a0/g, ' ')).toBe('500,00 €')
  expect(v.gaps).toContain('Ohne frühere Miete und ohne Leerstandsmiete nicht oder nur zum Teil geschätzt: 1 Einheit.')
})

// ---------- Befunde der Durchsicht zu Teil 2 ----------

const NO_BASIS = part('n', 'Neubau', [unit('n1', 'WE 1', { rentedDays: 0, vacantDays: 365, withoutBasisDays: 365 })], { kinds: { n1: 'gewerbe' } })
const lastOf = (csv: string, name: string) => csv.split('\r\n').find((l) => l.startsWith(`2025;${name};Summe`)) ?? ''

test('S3: gefilterte Datei ohne Objekte, von denen nichts übrig ist; die übrigen Summen sagen, dass gefiltert ist', () => {
  const csv = vacancyReportCsv(vacancyView([A, B], filter({ filters: ['usage:stellplatz'] }), 'property'))
  expect(csv).not.toContain('Haus B')
  expect(lastOf(csv, 'Haus A')).toMatch(/nur die gefilterten Einheiten"?;$/)
  expect(vacancyReportCsv(vacancyView([A, B], EMPTY_REPORT_FILTER, 'property'))).not.toContain('gefilterten')
})
test('S4: die Summenzeile der Datei nennt, warum dort 0,00 steht', () => {
  const csv = vacancyReportCsv(vacancyView([NO_BASIS, LATER], EMPTY_REPORT_FILTER, 'property'))
  expect(lastOf(csv, 'Neubau')).toMatch(/;0,00;0,00;.*Ohne frühere Miete und ohne Leerstandsmiete nicht oder nur zum Teil geschätzt: 1 Einheit"?;$/)
  expect(lastOf(csv, 'Haus D')).toMatch(/Im Jahr 2025 zählt kein Tag \(vor dem Eigentumsübergang oder nach dem Archivieren\)"?;$/)
})
test('K1: mit Filter steht der Satz zum Rückstand einmal da, nicht je Objekt noch einmal', () => {
  const v = vacancyView([B, NO_BASIS, A], filter({ filters: ['usage:gewerbe'] }), 'property')
  expect(v.blocks.map((b) => b.arrearsText)).toEqual([null])
  expect(arrearsTotalText(v)).toMatch(/^Zu dieser Auswahl gehört kein Mietrückstand/)
  expect((vacancyPrint(v, []).notes ?? []).filter((n) => n.includes('kein Mietrückstand'))).toHaveLength(1)
})
test('K3: weggelassene Einheiten ohne vereinbarte Miete: „nicht geschätzt“ statt 0,00 €', () => {
  expect(hiddenVacancyText(vacancyView([NO_BASIS, B], filter({ filters: ['usage:wohnung'] }), 'property'))).toBe('Nicht enthalten: 1 Einheit (entgangene Kaltmiete nicht geschätzt).')
})
test('K4: führen alle Mieten ein anderes Programm, ist das ein Satz und kein „: anderes Programm.“', () => {
  expect(arrearsTotalText(vacancyView([B, { ...B, id: 'x', name: 'Haus X' }], EMPTY_REPORT_FILTER, 'property'))).toBe('Die Mieten 2025 führt ein anderes Programm, einen Rückstand kennt Mietfuchs nicht.')
})
