// Stellplätze am Mietverhältnis in der Belegung (#1276): was als Zeile dasteht, mit Mieter, Beginn und Miete.
import { expect, test } from 'vitest'
import { monthSoll } from '../../shared/monthRate.ts'
import { vatTreatmentAt } from '../../shared/vat.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { occupancyRows } from './occupancy'
import { parkingLines, withSameNames } from './occupancyParking'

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
  expect(added(1)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter x (Whg A): Ist es derselbe, ist er nicht frei'])
  expect(added(2)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter y (Whg A): Ist es derselbe, ist er doppelt erfasst'])
  expect(added(3)).toEqual(['heißt wie der Stellplatz am Mietverhältnis von Mieter z (Whg A): Ist es derselbe, ist er ab 01.02.2027 vergeben'])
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
