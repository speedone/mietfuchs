// Stellplätze am Mietverhältnis in der Belegung (#1276): was als Zeile dasteht, mit Mieter, Beginn und Miete.
import { expect, test } from 'vitest'
import { monthSoll } from '../../shared/monthRate.ts'
import { vatTreatmentAt } from '../../shared/vat.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { occupancyRows } from './occupancy'
import { parkingLines, withSameNames } from './occupancyParking'
import { occupancyCsv, occupancyPrint, occupancyView, unitRentCells } from './occupancyView'
import { EMPTY_REPORT_FILTER } from './reportFilter'
import { unitTableRows } from './unitTable'

const TODAY = '2026-12-12'
const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'a', name: `Whg ${id}`, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const separate = (label: string | undefined, ...steps: [string, number][]): Partial<Tenancy> => ({ parking: 'separate', ...(label !== undefined ? { parkingLabel: label } : {}), parkingRents: steps.map(([from, monthlyCents]) => ({ from, monthlyCents })) })

test('eigener Posten: Mieter, Beginn und die Stufe von heute; in der Miete enthalten ohne Betrag', () => {
  const lines = parkingLines([unit('A'), unit('B')], [
    tenancy('x', 'A', '2021-01-01', null, separate(' Garage 3 ', ['2021-01', 5000], ['2026-01', 6000], ['2027-01', 7000])),
    tenancy('y', 'B', '2022-02-01', '2026-12-31', { parking: 'included' }),
  ], TODAY)
  expect(lines).toEqual([
    { tenancyId: 'x', tenantName: 'Mieter x', unitId: 'A', unitName: 'Whg A', flat: null, place: 'Whg A', label: 'Garage 3', title: 'Stellplatz „Garage 3“', start: '2021-01-01', later: false, included: false, text: 'vermietet an Mieter x seit 01.01.2021', notes: [], rentCents: 6000 },
    { tenancyId: 'y', tenantName: 'Mieter y', unitId: 'B', unitName: 'Whg B', flat: null, place: 'Whg B', label: '', title: 'Stellplatz', start: '2022-02-01', later: false, included: true, text: 'vermietet an Mieter y seit 01.02.2022, bis 31.12.2026', notes: [], rentCents: null },
  ])
})
test('beendete Mietverhältnisse fehlen; was erst beginnt, heißt „vermietet ab“ und nennt noch keine Miete', () => {
  const lines = parkingLines([unit('A'), unit('B')], [
    tenancy('alt', 'A', '2020-01-01', '2026-12-11', { parking: 'included' }),
    tenancy('neu', 'A', '2027-02-01', null, separate('P1', ['2027-02', 5000])),
    // Die Wohnung läuft, der Stellplatz kommt erst später dazu
    tenancy('spaeter', 'B', '2020-01-01', null, separate('P2', ['2027-03', 5000])),
  ], TODAY)
  expect(lines.map((l) => [l.label, l.later, l.text, l.rentCents])).toEqual([
    ['P1', true, 'vermietet ab 01.02.2027 an Mieter neu', null],
    ['P2', true, 'vermietet ab 01.03.2027 an Mieter spaeter', null],
  ])
})
test('Beginn ist der des Stellplatzes: später dazugemietet ab seiner ersten Stufe, bei Einzug mitten im Monat der Einzug', () => {
  const lines = parkingLines([unit('A'), unit('B')], [
    tenancy('x', 'A', '2020-01-01', null, separate('P1', ['2024-05', 5000])),
    tenancy('y', 'B', '2024-04-15', null, separate('P2', ['2024-05', 5000])),
  ], TODAY)
  expect(lines.map((l) => l.text)).toEqual(['vermietet an Mieter x seit 01.05.2024', 'vermietet an Mieter y seit 15.04.2024'])
})
test('Stufe 0: Der Posten bleibt stehen, mit Betrag 0 und dem Tag', () => {
  const [line] = parkingLines([unit('A')], [tenancy('x', 'A', '2020-01-01', null, separate('P1', ['2020-01', 5000], ['2026-06', 0]))], TODAY)
  expect(line).toMatchObject({ rentCents: 0, notes: ['seit 01.06.2026 mit 0 € eingetragen'] })
})
test('ein Zimmer nennt seine Wohnung; ein Mietverhältnis ohne bekannte Einheit fehlt', () => {
  const lines = parkingLines([unit('W', { name: 'WG' }), unit('Z', { name: 'Zimmer 1', parentUnitId: 'W' })], [
    tenancy('z', 'Z', '2024-01-01', null, { parking: 'included' }), tenancy('weg', 'fehlt', '2024-01-01', null, { parking: 'included' }),
  ], TODAY)
  expect(lines.map((l) => l.place)).toEqual(['WG · Zimmer 1'])
})

test('Umsatzsteuer: hinzukommend oder enthalten, gerechnet wie im Mietkonto; Inklusivmiete heißt so, der Posten nicht', () => {
  const step = (amountsBasis: 'net' | 'gross') => ({ from: '2024-01', treatment: 'opted' as const, onTop: 'yes' as const, optedAreaM2: null, endReason: null, consentOn: null, amountsBasis })
  const base = { baseRents: [{ from: '2024-01', monthlyCents: 100000 }], ...separate('P', ['2024-01', 6000]), vatConfirmations: [{ year: 2026, answer: 'yes' as const, areaM2: null, confirmedOn: '2026-01-01' }] }
  const units = [unit('L', { kind: 'gewerbe' }), unit('M', { kind: 'gewerbe' }), unit('I')]
  const tenancies = [
    tenancy('net', 'L', '2024-01-01', null, { ...base, vat: [step('net')] }), tenancy('gross', 'M', '2024-01-01', null, { ...base, vat: [step('gross')] }),
    tenancy('inkl', 'I', '2024-01-01', null, { baseRents: [{ from: '2024-01', monthlyCents: 90000 }], costModel: 'inclusive', ...separate('Q', ['2024-01', 4000]) }),
  ]
  const vatOf = (t: Tenancy, month: string) => vatTreatmentAt(t, t.unitId === 'I' ? 'wohnung' : 'gewerbe', 'regular', month)
  const clean = (s: string | undefined) => s?.replace(/\u00a0/g, ' ')
  expect(parkingLines(units, tenancies, TODAY, vatOf).map((l) => clean(l.rentNote))).toEqual(['zzgl. 11,40 € Umsatzsteuer', 'inkl. 9,58 € Umsatzsteuer', undefined])
  expect(occupancyRows(units, tenancies, TODAY, vatOf).map((r) => clean(r.tenancies[0]?.rentNote))).toEqual(['zzgl. 190,00 € Umsatzsteuer', 'inkl. 159,66 € Umsatzsteuer', 'inkl. Nebenkosten'])
  // Ohne Angabe zum Status des Vermieters steht nichts von Steuer da
  expect(occupancyRows(units, tenancies, TODAY).map((r) => r.tenancies[0]?.rentNote)).toEqual([undefined, undefined, 'inkl. Nebenkosten'])
})

test('gleicher Name: Eine Einheit, die heißt wie ein Posten, bekommt einen Hinweis; ihr Stand und die Zahlen bleiben', () => {
  const units = [unit('A'), unit('G', { name: 'garage  3', kind: 'stellplatz' }), unit('H', { name: 'Garage 4', kind: 'stellplatz' }), unit('J', { name: 'P9', kind: 'stellplatz' }), unit('K', { name: 'Stellplatz', kind: 'stellplatz' })]
  const tenancies = [
    tenancy('x', 'A', '2021-01-01', null, separate('Garage 3', ['2021-01', 5000])), tenancy('y', 'A', '2021-01-01', null, { parking: 'included', parkingLabel: 'Garage 4' }), tenancy('h', 'H', '2021-01-01', null),
    tenancy('z', 'A', '2027-02-01', null, { parking: 'included', parkingLabel: 'P9' }), tenancy('ohne', 'A', '2021-01-01', null, { parking: 'included' }),
  ]
  const rows = occupancyRows(units, tenancies, TODAY)
  const marked = withSameNames(rows, parkingLines(units, tenancies, TODAY))
  expect(marked.map((r) => [r.status, r.free])).toEqual(rows.map((r) => [r.status, r.free]))
  const added = (i: number) => marked[i]?.notes.slice(rows[i]?.notes.length)
  expect(added(0)).toEqual([])
  expect(added(1)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter x (Whg A): Ist es derselbe, ist er nicht frei; zuordnen können Sie ihn am Mietverhältnis'])
  expect(added(2)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter y (Whg A): Ist es derselbe, ist er doppelt erfasst; zuordnen können Sie ihn am Mietverhältnis'])
  expect(added(3)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter z (Whg A): Ist es derselbe, ist er ab 01.02.2027 vergeben; zuordnen können Sie ihn am Mietverhältnis'])
  // Ein Posten ohne Bezeichnung sagt nichts über eine Einheit
  expect(added(4)).toEqual([])
})

// Durchsicht #1276
const clean = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ')
test('S4: ein Posten, der erst beginnt, steht bei der Wohnung mit seinem Tag, in der Mieterliste ebenso', () => {
  const [row] = occupancyRows([unit('A')], [tenancy('x', 'A', '2020-01-01', null, separate('TG 9', ['2027-02', 5000]))], TODAY)
  expect(row?.notes).toEqual(['ab 01.02.2027 mit Stellplatz „TG 9“ am Mietverhältnis'])
  expect(row?.tenancies[0]?.parking).toBe('Stellplatz „TG 9“ als eigener Posten ab 01.02.2027')
  expect(row?.tenancies[0]?.parkingItem?.rentCents).toBeNull()
})
test('K1: Die Wohnungszeile nennt die Umsatzsteuer auf den Stellplatz wie seine eigene Zeile', () => {
  const t = tenancy('x', 'L', '2024-01-01', null, { baseRents: [{ from: '2024-01', monthlyCents: 100000 }], ...separate('P', ['2024-01', 6000]), vatConfirmations: [{ year: 2026, answer: 'yes', areaM2: null, confirmedOn: '2026-01-01' }],
    vat: [{ from: '2024-01', treatment: 'opted', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null, amountsBasis: 'net' }] })
  const vatOf = (x: Tenancy, month: string) => vatTreatmentAt(x, 'gewerbe', 'regular', month)
  const [row] = occupancyRows([unit('L', { kind: 'gewerbe' })], [t], TODAY, vatOf)
  expect(clean(row?.tenancies[0]?.parkingItem?.rentNote)).toBe('zzgl. 11,40 € Umsatzsteuer')
})
test('K2: Einzug am Ersten, Stellplatz ab dem Folgemonat: davor keine Miete; bei Einzug mitten im Monat gilt die Stufe ab dem Einzug', () => {
  const at = (start: string, today: string) => {
    const t = tenancy('x', 'A', start, null, { baseRents: [{ from: '2027-01', monthlyCents: 65000 }], ...separate('P', ['2027-01', 5000]) })
    const row = occupancyRows([unit('A')], [t], today)[0]?.tenancies[0]
    const line = parkingLines([unit('A')], [t], today)[0]
    return [line?.start, line?.rentCents, row?.parkingItem?.rentCents, row?.rentCents]
  }
  expect(at('2026-12-01', TODAY)).toEqual(['2027-01-01', null, null, 65000])
  expect(at('2026-12-10', TODAY)).toEqual(['2026-12-10', 5000, 5000, 65000])
})
test('K2: ab dem ersten vollen Monat nennt der Posten den Betrag des Mietkontos (monthSoll)', () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']
  for (const start of ['2025-06-01', '2026-01-01', '2026-01-10', '2026-02-01']) for (const first of months) for (const second of months) {
    if (first >= second) continue
    const t = tenancy('x', 'A', start, null, separate('P', [first, 5000], [second, 6000]))
    for (const month of months) {
      if (`${month}-01` < start) continue
      const line = parkingLines([unit('A')], [t], `${month}-15`)[0]
      expect(line?.rentCents ?? 0, `${start} ${first} ${second} ${month}`).toBe(monthSoll(t, month).parkingRent)
    }
  }
})

// #1313: Der Stellplatz ist einer angelegten Einheit zugeordnet
const flat = unit('A', { kind: 'wohnung' })
const garage = unit('G', { name: 'Garage 3', kind: 'stellplatz', areaM2: 0 })
const rent = { baseRents: [{ from: '2021-01', monthlyCents: 65000 }] }
const report = (tenancies: Tenancy[], filters: string[], today = TODAY) => {
  const units = [flat, garage]
  const parking = parkingLines(units, tenancies, today)
  return occupancyView([{ id: 'a', name: 'Haus', rows: withSameNames(occupancyRows(units, tenancies, today), parking), parking }], { ...EMPTY_REPORT_FILTER, filters }, 'none')
}
test('#1313: Zugeordnet steht der Stellplatz genau einmal da, vermietet mit Mieter, Beginn und Miete, und nicht als frei', () => {
  const t = tenancy('x', 'A', '2021-01-01', null, { ...rent, ...separate('Garage 3', ['2024-05', 5000]), parkingUnitId: 'G' })
  const v = report([t], ['usage:stellplatz'])
  expect([v.counts, v.parking]).toEqual([{ units: 1, free: 0 }, 0])
  const [row] = v.blocks[0]?.rows ?? []
  expect(row?.row).toMatchObject({ name: 'Garage 3', status: 'rented', free: false, text: 'vermietet an Mieter x seit 01.05.2024', notes: ['als Stellplatz am Mietverhältnis: Whg A'] })
  expect(row && unitRentCells(row.row).map((c) => [clean(c.amount), c.notes])).toEqual([['50,00 €', ['Stellplatzmiete']]])
  // Auch im Druck; die Wohnung trägt die Kennzeichnung nicht
  expect(occupancyPrint(report([t], []), []).sections?.[0]?.groups[0]?.rows.map((r) => clean(String(r[4])))).toEqual(['650,00 €', '50,00 €\nStellplatzmiete'])
  expect(report([t], ['free:yes']).counts.units).toBe(0)
  // Ohne Filter: beide Einheiten, die Stellplatzmiete einmal und nie als Kaltmiete
  const all = report([t], [])
  expect(all.counts).toEqual({ units: 2, free: 0 })
  expect(all.blocks[0]?.rows[0]?.row.tenancies[0]).toMatchObject({ rentCents: 65000, parking: 'Stellplatz „Garage 3“, steht als eigene Einheit da' })
  const cells = occupancyCsv(all).trim().split('\r\n').slice(1).map((l) => l.split(';'))
  expect(cells.map((c) => [c[7], c[10]])).toEqual([['650,00', ''], ['', '50,00']])
})
test('#1313: In der Miete enthalten nennt der Stellplatz das statt eines Betrags', () => {
  const v = report([tenancy('x', 'A', '2021-01-01', null, { ...rent, parking: 'included', parkingUnitId: 'G' })], ['usage:stellplatz'])
  const row = v.blocks[0]?.rows[0]?.row
  expect(row && unitRentCells(row)).toEqual([{ key: 'x', amount: 'in der Miete enthalten', notes: [] }])
})
test('#1313: Zurückgegeben (0 €), beendet oder erst später: außerhalb der Zeit ist er frei', () => {
  const at = (extra: Partial<Tenancy>, end: string | null = null) => report([tenancy('x', 'A', '2021-01-01', end, { ...extra, parkingUnitId: 'G' })], ['usage:stellplatz']).blocks[0]?.rows[0]?.row
  expect(at(separate('P', ['2021-01', 5000], ['2026-06', 0]))).toMatchObject({ free: true, text: 'frei seit 01.06.2026' })
  expect(at({ parking: 'included' }, '2026-10-31')).toMatchObject({ free: true, text: 'frei seit 01.11.2026' })
  expect(at(separate('P', ['2027-03', 5000]))).toMatchObject({ free: true, text: 'vermietet ab 01.03.2027 an Mieter x' })
})
test('#1313: In der Tabelle der Einheiten zählt seine Miete in keiner Kaltmiete', () => {
  const rows = unitTableRows([{ propertyId: 'a', propertyName: 'Haus', units: [flat, garage], tenancies: [tenancy('x', 'A', '2021-01-01', null, { ...rent, costModel: 'inclusive', ...separate('P', ['2021-01', 5000]), parkingUnitId: 'G' })] }], TODAY)
  expect(rows.map((r) => [r.rentCents, r.rentMissing, r.rentInclusive, r.tenants])).toEqual([[65000, false, true, ['Mieter x']], [null, false, false, ['Mieter x']]])
  expect(rows[1]?.statusNotes.map(clean)).toEqual(['als Stellplatz am Mietverhältnis: Whg A', 'Stellplatzmiete 50,00 €'])
})
test('#1313: Umsatzsteuer nach dem Vertrag, auch an der Zeile des Stellplatzes', () => {
  const t = tenancy('x', 'A', '2024-01-01', null, { ...separate('P', ['2024-01', 6000]), parkingUnitId: 'G' })
  const seen: string[] = []
  occupancyRows([flat, garage], [t], TODAY, (x) => { seen.push(x.unitId); return null })
  expect([...new Set(seen)]).toEqual(['A'])
})
test('#1313: Zurückgegeben und wieder gemietet: dazwischen frei, danach seit dem neuen Beginn', () => {
  const t = tenancy('x', 'A', '2024-01-01', null, { ...rent, ...separate('Garage 3', ['2025-01', 5000], ['2025-07', 0], ['2026-01', 6000]), parkingUnitId: 'G' })
  const at = (today: string) => report([t], [], today).blocks[0]?.rows.map((r) => r.row)
  const gap = at('2025-09-15')
  expect(gap?.[1]).toMatchObject({ free: true, status: 'upcoming', text: 'vermietet ab 01.01.2026 an Mieter x', notes: ['bis dahin frei seit 01.07.2025'] })
  expect(gap?.[1]?.tenancies.map((x) => [x.period, x.state, x.rentLabel, x.rentCents])).toEqual([
    ['ab 01.01.2026', 'future', 'Stellplatzmiete zu Beginn', 6000], ['01.01.2025 bis 30.06.2025', 'former', 'Stellplatzmiete am Ende', 5000],
  ])
  // Bei der Wohnung steht er in der Lücke mit dem Tag, ab dem er wieder dazugehört
  expect(gap?.[0]?.notes).toEqual(['ab 01.01.2026 mit Stellplatz „Garage 3“ am Mietverhältnis'])
  expect(at('2024-06-01')?.[1]).toMatchObject({ free: true, text: 'vermietet ab 01.01.2025 an Mieter x' })
  expect(at('2026-02-01')?.map((r) => [r.text, r.notes])).toEqual([
    ['vermietet an Mieter x seit 01.01.2024', ['mit Stellplatz „Garage 3“ am Mietverhältnis']],
    ['vermietet an Mieter x seit 01.01.2026', ['als Stellplatz am Mietverhältnis: Whg A']],
  ])
})
test('#1313: Die Stellplatzmiete steht je Ansicht genau einmal: am Stellplatz oder, ist er weggefiltert, an der Wohnung', () => {
  const linked = (extra: Partial<Tenancy>) => tenancy('x', 'A', '2021-01-01', null, { ...rent, ...extra, parkingUnitId: 'G' })
  // Spalten Einheit, Kaltmiete, Stellplatz am Mietverhältnis, Stellplatzmiete
  const cells = (t: Tenancy, filters: string[], today = TODAY) => occupancyCsv(report([t], filters, today)).trim().split('\r\n').slice(1).map((l) => l.split(';')).map((c) => [c[1], c[7], c[9], c[10]])
  const own = linked(separate('P', ['2021-01', 10000]))
  expect(cells(own, [])).toEqual([['Whg A', '650,00', '', ''], ['Garage 3', '', 'Garage 3', '100,00']])
  expect(cells(own, ['usage:wohnung'])).toEqual([['Whg A', '650,00', 'Garage 3', '100,00']])
  expect(cells(own, ['usage:stellplatz'])).toEqual([['Garage 3', '', 'Garage 3', '100,00']])
  // Auch Seite und Blatt; ohne Filter bleibt die Wohnung ohne Betrag
  const flatCell = (filters: string[]) => { const row = report([own], filters).blocks[0]?.rows[0]?.row; return row && unitRentCells(row).map((c) => [clean(c.amount), c.notes.map(clean)]) }
  expect(flatCell([])).toEqual([['650,00 €', []]])
  expect(flatCell(['usage:wohnung'])).toEqual([['650,00 €', ['Stellplatz: 100,00 €']]])
  // Enthalten: ohne Betrag; zurückgegeben: nichts
  expect(cells(linked({ parking: 'included' }), ['usage:wohnung'])).toEqual([['Whg A', '650,00', 'Garage 3', '']])
  expect(cells(linked(separate('P', ['2021-01', 10000], ['2026-06', 0], ['2027-02', 10000])), ['usage:wohnung'])).toEqual([['Whg A', '650,00', '', '']])
})
