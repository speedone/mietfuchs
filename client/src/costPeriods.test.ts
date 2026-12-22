import { describe, expect, test } from 'vitest'
import { closedCheckPath, filedUnderSettlement, heatingMismatches, heatingRowTarget, invoiceFileOf, itemsOfFile, itemsOfSettlement, periodCosts, settledInvoiceFiles, settlementKeyOf, statementInvoiceFiles } from './costPeriods'
import { filesByItem, type ReceiptUpload } from './receipts'
import { CALENDAR_RULES, periodKey, periodKey as k } from '../../shared/period.ts'
import type { CostItem, HeatingPlant, HeatingSettlementInfo, PeriodRules } from './types'

// Der Bestand der Sichtprüfung (E32, E48): Kalenderobjekt, Heizanlage mit eigener Heizperiode Mai bis
// April, getrennte Heizkostenabrechnung ab 05/2025.
const plant = (over: Partial<HeatingPlant> = {}): HeatingPlant => ({
  id: 'hp1', propertyId: 'objekt-1', name: '', energy: 'gas', supply: 'central', method: 'service', separateSettlement: true,
  devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
  warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2025-05', until: null }], units: null, newDevicesInstall: null, nonResidential: false, restriction: 'none', districtEtsNew: false, secondPrepaymentCoversWater: false, endsOn: null, replacesPlantId: null, buildingWith: null, takesOverStock: null, hotWater: 'combined', capture: null, areaBasisHeat: 'area', heatPumpInstalledOn: null, heatGeneration: null, heatPumpMajority: null, operatingPowerHandling: null, contracting: false, heatDeliverySince: null, previousSupply: null, switchAnnouncedOn: null, gmodg43InstalledOn: null, emergencyInstall: null, emergencyPriorDuty: null, newBuildingFirstUse: null, buildingApplicationBefore20260513: null, ...over,
})
let n = 0
const item = (period: string, amountCents: number, over: Partial<CostItem> = {}): CostItem => ({
  id: `c${++n}`, propertyId: 'objekt-1', period: k(period), category: 'Grundsteuer', description: 'x', amountCents, key: 'area', ...over,
})
const heating = (period: string, amountCents: number): CostItem => item(period, amountCents, { category: 'Heizung und Warmwasser', heatingPlantId: 'hp1' })

const items = [
  item('2024-01', 100000),
  heating('2023-05', 400000),
  item('2025-01', 856560),
  heating('2024-05', 480000),
  heating('2025-05', 30000),
]

describe('Zu welcher Abrechnung eine Position gehört (E32, E48)', () => {
  test('eine Heizposition gehört in den Zeitraum, in dem ihre Heizperiode endet', () => {
    expect(settlementKeyOf(heating('2024-05', 1), CALENDAR_RULES, [plant()])).toEqual({ key: '2025-01', separate: false })
    // Weg d: getrennt abgerechnet, aber im Jahr 2026, in dem ihre Heizperiode endet
    expect(settlementKeyOf(heating('2025-05', 1), CALENDAR_RULES, [plant()])).toEqual({ key: '2026-01', separate: true })
    expect(settlementKeyOf(item('2025-01', 1), CALENDAR_RULES, [plant()])).toEqual({ key: '2025-01', separate: false })
  })

  test('ohne eigene Heizperiode bleibt der Schlüssel der Position', () => {
    expect(settlementKeyOf(heating('2025-01', 1), CALENDAR_RULES, [plant({ periodStartMonth: null, separateSpans: [] })])).toEqual({ key: '2025-01', separate: false })
    // Anlagen noch nicht geladen: wie bisher
    expect(settlementKeyOf(heating('2024-05', 1), CALENDAR_RULES, [])).toEqual({ key: '2024-05', separate: false })
  })

  test('bei einem Objekt mit eigenem Zeitraum der Zeitraum des Objekts, der das Ende enthält', () => {
    const rules: PeriodRules = { startMonth: 7, changes: [] }
    // Heizperiode 05/2025–04/2026 endet im Zeitraum 07/2025–06/2026
    expect(settlementKeyOf(heating('2025-05', 1), rules, [plant({ separateSpans: [] })])).toEqual({ key: '2025-07', separate: false })
  })

  test('itemsOfSettlement nimmt die Heizpositionen mit, deren Heizperiode im Zeitraum endet', () => {
    expect(itemsOfSettlement(items, k('2025-01'), CALENDAR_RULES, [plant()]).map((c) => c.amountCents)).toEqual([856560, 480000])
  })

  test('der Ordner der Belege führt eine Heizposition im Jahr ihrer Abrechnung', () => {
    const filed = filedUnderSettlement(items, () => CALENDAR_RULES, () => [plant()])
    expect(filed.map((c) => c.period)).toEqual(['2024-01', '2024-01', '2025-01', '2025-01', '2026-01'])
    // Alles andere bleibt, wie es ist
    expect(filed[3]).toEqual({ ...items[3], period: '2025-01' })
  })
})

describe('Kostenvergleich je Abrechnungszeitraum (E48)', () => {
  test('keine technischen Schlüssel als eigene Jahre, Heizung im Jahr ihrer Abrechnung', () => {
    const rows = periodCosts(items, CALENDAR_RULES, [plant()])
    expect(rows.map((r) => [r.key, r.label, r.totalCents, r.separateCents])).toEqual([
      ['2024-01', '2024', 500000, 0],
      ['2025-01', '2025', 1336560, 0],
      ['2026-01', '2026', 30000, 30000],
    ])
    expect(rows[1]?.byCategory.get('Heizung und Warmwasser')).toBe(480000)
  })
})

describe('Belegkopien einer Abrechnung', () => {
  test('die Belege der Positionen, die auf dem Papier stehen, auch die der Heizperiode', () => {
    const row = (costItemId: string) => ({ costItemId, category: 'x', description: 'x', totalCents: 1, keyLabel: 'x', shareCents: 1 })
    const settled = [
      item('2025-01', 1, { invoiceFile: 'a.pdf' }), { ...heating('2024-05', 1), invoiceFile: 'erdgas.pdf' },
      item('2025-01', 1, { invoiceFile: 'a.pdf' }), item('2024-01', 1, { invoiceFile: 'alt.pdf' }),
    ]
    const id = (i: number) => settled[i]?.id ?? ''
    const s = { statements: [{ rows: [row(id(0)), row(id(1))] }], landlord: { rows: [row(id(2))] } }
    expect(settledInvoiceFiles(s, settled)).toEqual(['a.pdf', 'erdgas.pdf'])
  })

  // #455, Durchsicht von Task 8 (I2): Der Beleg einer aufgeteilten Rechnung hängt oft nur an einem Teil, auch an einem
  // im Vorzeitraum. Der Teil auf dem Papier bekommt dann den Beleg seiner Rechnung als Kopie.
  test('ein Teil ohne eigenen Beleg bringt den Beleg seiner Rechnung mit, auch aus einem anderen Zeitraum', () => {
    const row = (costItemId: string) => ({ costItemId, category: 'x', description: 'x', totalCents: 1, keyLabel: 'x', shareCents: 1 })
    const vorher = item('2024-01', 1, { sourceId: 'q1', invoiceFile: 'gs.pdf' })
    const teil = item('2025-01', 1, { sourceId: 'q1' })
    const ohne = item('2025-01', 1)
    const s = { statements: [{ rows: [row(teil.id), row(ohne.id)] }], landlord: { rows: [] } }
    expect(settledInvoiceFiles(s, [vorher, teil, ohne])).toEqual(['gs.pdf'])
    expect(invoiceFileOf(teil, [vorher, teil, ohne])).toBe('gs.pdf')
    expect(invoiceFileOf(ohne, [vorher, teil, ohne])).toBeUndefined()
  })
})

describe('Cockpit → Heizkostenabrechnung (E45)', () => {
  test('führt in den Zeitraum, in dem die Heizperiode endet, und wählt sie aus', () => {
    const h: HeatingSettlementInfo = {
      plantId: 'hp1', plantName: '', deadline: '2027-04-30', closed: null,
      period: { key: k('2025-05'), from: '2025-05-01', to: '2026-04-30', short: false, label: '2025/2026' },
    }
    expect(heatingRowTarget(h, CALENDAR_RULES)).toEqual({ period: '2026-01', focus: { kind: 'heatingSettlement', id: 'hp1|2025-05' } })
  })
})

// Durchsicht N2: „Betrag prüfen“ im Ordner der Seite Belege fragt, ob die Abrechnung der Position abgeschlossen
// ist. Für eine Heizposition nach Weg d ist das ihre Heizkostenabrechnung, nicht die des Objekts.
describe('Welche Abrechnung „abgeschlossen“ beantwortet (N2)', () => {
  test('Weg d: die Heizkostenabrechnung der Heizperiode, sonst die Abrechnung des Zeitraums', () => {
    expect(closedCheckPath(heating('2025-05', 1), CALENDAR_RULES, [plant()])).toBe('/api/heating-settlement/hp1/2025-05')
    expect(closedCheckPath(heating('2024-05', 1), CALENDAR_RULES, [plant()])).toBe('/api/settlement/2025-01')
    expect(closedCheckPath(item('2025-01', 1), CALENDAR_RULES, [plant()])).toBe('/api/settlement/2025-01')
  })
})

// Durchsicht N3: Eine Position über 0 € steht nicht in den Zeilen der Abrechnung, ihr Beleg gehörte
// vorher trotzdem zu den Belegkopien (Auswahl nach Zeitraum). Er bleibt dabei.
describe('Belegkopien mit einer 0-€-Position (N3)', () => {
  test('der Beleg einer Position des Zeitraums ohne Zeile bleibt dabei', () => {
    const null0 = item('2025-01', 0, { invoiceFile: 'null.pdf' })
    const other = item('2024-01', 0, { invoiceFile: 'alt.pdf' })
    const s = { statements: [], landlord: { rows: [] }, period: { key: k('2025-01') } }
    expect(settledInvoiceFiles(s, [null0, other], CALENDAR_RULES, [plant()])).toEqual(['null.pdf'])
  })
})

// #470: Ein Beleg, der nur über eine gebuchte Zeile einer Auswertung an der Position hängt, gehört
// zu den Belegkopien, wie im Ordner der Seite Belege, in der Belegmappe und im Cockpit.
describe('Belegkopien mit gebuchten Zeilen (#470)', () => {
  const row = (costItemId: string) => ({ costItemId, category: 'x', description: 'x', totalCents: 1, keyLabel: 'x', shareCents: 1 })
  const upload = (file: string, bookedItemIds: string[]): ReceiptUpload => ({
    file, size: 10, mtime: '2026-01-02T10:00:00.000Z', originalName: file, mimeType: 'application/pdf', uploadedAt: '2026-01-02T10:00:00.000Z',
    sha256: `sha-${file}`, propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, bookedItemIds,
  })
  const abschlag = item('2025-01', 120000, { invoiceFile: '1_abschlag.pdf' })
  const rest = item('2025-01', 30000)
  // Eine Position eines anderen Objekts, die in dieser Abrechnung nicht steht
  const fremd = item('2025-01', 50000, { propertyId: 'objekt-2' })
  const all = [abschlag, rest, fremd]
  const booked = filesByItem([upload('1_abschlag.pdf', [abschlag.id]), upload('2_rest.pdf', [abschlag.id, rest.id]), upload('3_fremd.pdf', [fremd.id])])
  const rows = [row(abschlag.id), row(rest.id)]
  const s = { statements: [{ rows }], landlord: { rows: [] } }

  test('der nur gebuchte Beleg steht in den Kopien, ohne Doppelte, ohne den einer fremden Position', () => {
    expect(settledInvoiceFiles(s, all, CALENDAR_RULES, [], booked)).toEqual(['1_abschlag.pdf', '2_rest.pdf'])
    expect(statementInvoiceFiles(rows, all, booked)).toEqual(['1_abschlag.pdf', '2_rest.pdf'])
  })

  test('ohne Liste der Belege (Laden fehlgeschlagen) bleibt es bei invoiceFile', () => {
    expect(settledInvoiceFiles(s, all, CALENDAR_RULES, [])).toEqual(['1_abschlag.pdf'])
    expect(statementInvoiceFiles(rows, all)).toEqual(['1_abschlag.pdf'])
  })

  test('die Beschriftung der Anlage kennt auch die Positionen der gebuchten Zeilen', () => {
    expect(itemsOfFile('2_rest.pdf', all, booked).map((c) => c.id)).toEqual([abschlag.id, rest.id])
    expect(itemsOfFile('1_abschlag.pdf', all, booked).map((c) => c.id)).toEqual([abschlag.id])
  })

  // Wie `isItemCovered`: Ein Teil einer aufgeteilten Rechnung (#455) ohne eigenen Beleg bekommt die Belege der übrigen
  // Teile, auch die ihrer gebuchten Zeilen; hat er selbst einen, bleibt es bei seinem.
  test('Teile einer aufgeteilten Rechnung: auch der nur gebuchte Beleg eines anderen Teils (#455, #470)', () => {
    const vorher = item('2025-01', 1, { sourceId: 'q2' })
    const teil = item('2025-01', 1, { sourceId: 'q2' })
    const eigen = item('2025-01', 1, { sourceId: 'q2', invoiceFile: 'eigen.pdf' })
    const parts = [vorher, teil, eigen]
    const b = filesByItem([upload('4_gebucht.pdf', [vorher.id])])
    expect(statementInvoiceFiles([row(teil.id)], parts, b)).toEqual(['4_gebucht.pdf', 'eigen.pdf'])
    expect(statementInvoiceFiles([row(eigen.id)], parts, b)).toEqual(['eigen.pdf'])
    expect(invoiceFileOf(teil, parts)).toBe('eigen.pdf')
  })
})

// #1174: je Kostenart, ob sich zwei Abrechnungen vergleichen lassen; Haus im Kalenderjahr
describe('heatingMismatches', () => {
  type P = Parameters<typeof heatingMismatches>[4][number]
  const HEAT = 'Heizung und Warmwasser'
  const plant = (id: string, periodStartMonth: number | null, changes: string[] = [], patch: Partial<P> = {}): P => ({ id, periodStartMonth, periodChanges: changes.map((k) => periodKey(k)), separateSpans: [], replacesPlantId: null, endsOn: null, ...patch })
  const item = (period: string, heatingPlantId: string | null = 'a', category = HEAT) => ({ period: periodKey(period), category, heatingPlantId })
  const full = (year: number, plants: P[], ...items: ReturnType<typeof item>[]) => heatingMismatches(items, periodKey(`${year}-01`), periodKey(`${year - 1}-01`), CALENDAR_RULES, plants)
  const of = (...args: Parameters<typeof full>) => Object.fromEntries([...full(...args)].map(([category, m]) => [category, m.kind]))
  // Bis April 2025 im Kalenderjahr, danach Mai bis April
  const may = plant('a', 1, ['2025-05'])

  test('Umstellung auf Mai: der Rumpf passt weder zum Jahr davor noch danach, danach ist alles wie sonst', () => {
    const all = [item('2024-01'), item('2025-01'), item('2025-05'), item('2026-05'), item('2024-01', null, 'Grundsteuer'), item('2025-01', null, 'Grundsteuer')]
    expect(of(2025, [may], ...all)).toEqual({ [HEAT]: 'length' })
    expect(of(2026, [may], ...all)).toEqual({ [HEAT]: 'length' })
    expect(of(2027, [may], ...all)).toEqual({})
  })
  test('getrennte Heizkostenabrechnung (Weg d): dieselbe Regel', () => {
    expect(of(2026, [{ ...may, separateSpans: [{ from: '2025-05', until: null }] }], item('2025-01'), item('2025-05'))).toEqual({ [HEAT]: 'length' })
  })
  test('ohne Umstellung nie: ohne Anlage, zwei Anlagen mit verschiedenen Perioden, eine davon erst später, eine Position ohne Anlage dazu', () => {
    const two = [plant('a', 5), plant('b', null)]
    expect(of(2025, [], item('2024-01', null), item('2025-01', null))).toEqual({})
    expect(of(2025, two, item('2023-05'), item('2024-05'), item('2024-01', 'b'), item('2025-01', 'b'))).toEqual({})
    expect(of(2025, two, item('2023-05'), item('2024-05'), item('2025-01', 'b'))).toEqual({})
    expect(of(2025, two, item('2023-05'), item('2024-05'), item('2025-01', null))).toEqual({})
    expect(of(2025, two, item('2023-05'), item('2025-01', null, 'Grundsteuer'))).toEqual({})
  })
  test('zwei Anlagen, eine umgestellt', () => {
    expect(of(2025, [may, plant('b', null)], item('2024-01'), item('2025-01'), item('2024-01', 'b'), item('2025-01', 'b'))).toEqual({ [HEAT]: 'length' })
  })
  test('Anlagentausch bei gleichem Rhythmus: vergleichbar, auch mitten im Monat und mit nur einer Rechnung', () => {
    for (const start of [null, 5]) for (const endsOn of ['2024-12-31', '2025-02-14']) {
      const pair = [plant('a', start, [], { endsOn }), plant('b', start, [], { replacesPlantId: 'a' })]
      const key = (y: number) => (start === null ? `${y}-01` : `${y - 1}-05`)
      for (const y of [2025, 2026]) {
        expect(of(y, pair, item(key(y - 1)), item(key(y)), item(key(y), 'b'))).toEqual({})
        expect(of(y, pair, item(key(y - 1)), item(key(y), 'b'))).toEqual({})
      }
    }
  })
  test('zweimal umgestellt: zwei Heizperioden mit je acht Monaten, nur der Beginn weicht ab', () => {
    const twice = plant('a', 1, ['2025-09', '2026-05'])
    expect(full(2026, [twice], item('2025-01'), item('2025-09')).get(HEAT)).toEqual({ kind: 'startMonth', before: 'Januar bis August 2025', now: 'September 2025 bis April 2026' })
  })
  test('S1: Tausch zum 01.07., nur die neue Anlage rechnet ab Juli', () => {
    const pair = [plant('gas', null, [], { endsOn: '2025-06-30' }), plant('oel', 1, ['2025-07'], { replacesPlantId: 'gas' })]
    const all = [item('2024-01', 'gas'), item('2025-01', 'gas'), item('2025-07', 'oel'), item('2026-07', 'oel')]
    expect(of(2025, pair, ...all)).toEqual({ [HEAT]: 'length' })
    expect(full(2025, pair, ...all).get(HEAT)).toEqual({ kind: 'length', before: 'Januar bis Dezember 2024', now: 'Januar bis Juni 2025' })
    expect(of(2026, pair, ...all)).toEqual({ [HEAT]: 'length' })
    expect(of(2027, pair, ...all)).toEqual({})
  })
  test('S1: alte Anlage im Kalenderjahr bis Silvester, neue von Mai bis April', () => {
    const pair = [plant('a', null, [], { endsOn: '2024-12-31' }), plant('b', 5, [], { replacesPlantId: 'a' })]
    const all = [item('2024-01'), item('2024-05', 'b'), item('2025-05', 'b'), item('2026-05', 'b')]
    expect(of(2025, pair, ...all)).toEqual({ [HEAT]: 'length' })
    expect(of(2026, pair, ...all)).toEqual({ [HEAT]: 'length' })
    expect(of(2027, pair, ...all)).toEqual({})
  })
  test('S2: davor ohne Anlage erfasst, jetzt mit umgestellter Anlage und daneben eine Position ohne', () => {
    expect(of(2025, [may], item('2024-01', null), item('2025-01'))).toEqual({ [HEAT]: 'length' })
    expect(of(2025, [may], item('2024-01', null), item('2025-01'), item('2025-01', null))).toEqual({ [HEAT]: 'length' })
    // Nicht umgestellt, nur später zugeordnet
    expect(of(2025, [plant('a', 5)], item('2024-01', null), item('2024-05'))).toEqual({})
    expect(of(2025, [plant('a', null), plant('b', 5)], item('2024-01', null), item('2025-01'), item('2024-05', 'b'))).toEqual({})
  })
  test('Invariante: ohne Umstellung und Tausch ist jede Kostenart in jedem Jahr vergleichbar, in dem dieselben Anlagen Kosten haben', () => {
    for (let start = 1; start <= 12; start++) for (const other of [null, 1, 7, start]) {
      const plants = [plant('a', start), plant('b', other)]
      const years = [2022, 2023, 2024, 2025]
      const all = years.flatMap((y) => [item(`${y}-${String(start).padStart(2, '0')}`), item(`${y}-${String(other ?? 1).padStart(2, '0')}`, 'b'), item(`${y}-01`, null)])
      for (const y of [2024, 2025]) expect(of(y, plants, ...all)).toEqual({})
    }
  })
})
