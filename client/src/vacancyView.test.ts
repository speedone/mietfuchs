// „Leerstand und Mietausfall“ (#1108): Texte des Fensters aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import { arrearsLine, vacancyArrearsRows, vacancyUnitRows } from './vacancyView'
import type { VacancyReport, VacancyUnit } from '../../shared/vacancy.ts'

const plain = (t: string) => t.replace(/\u00a0/g, ' ')
const unit = (u: Partial<VacancyUnit> & Pick<VacancyUnit, 'unitId' | 'name'>): VacancyUnit => ({
  room: false, parentId: null, rentedDays: 365, selfDays: 0, vacantDays: 0, vacantMonthsTenths: 0, spans: [], lostRentCents: 0,
  bases: [], withoutBasisDays: 0, coveredByFlatDays: 0, ...u,
})
const REPORT: VacancyReport = {
  propertyId: 'p1', propertyName: 'Haus Eins', year: 2025, window: { from: '2025-01-01', to: '2025-12-31' }, daysInYear: 365,
  units: [
    unit({ unitId: 'eg', name: 'EG' }),
    unit({ unitId: 'og', name: 'OG', rentedDays: 181, vacantDays: 184, vacantMonthsTenths: 60, spans: [{ from: '2025-07-01', to: '2025-12-31' }], lostRentCents: 240000, bases: [{ cents: 40000, tenantName: 'Kaya', inclusive: false }, { cents: 45000, tenantName: 'Ott', inclusive: true }] }),
    unit({ unitId: 'z1', name: 'Zimmer 1', room: true, parentId: 'og', rentedDays: 0, vacantDays: 365, vacantMonthsTenths: 120, spans: [{ from: '2025-01-01', to: '2025-12-31' }], withoutBasisDays: 1, coveredByFlatDays: 184 }),
  ],
  arrears: [{ tenancyId: 't1', tenantName: 'Meier', unitName: 'EG', cents: 100000, movedOut: null }, { tenancyId: 't2', tenantName: 'Alt', unitName: 'OG', cents: 5000, movedOut: '2024-06-30' }],
  arrearsAsOf: '2025-12-31', arrearsError: null,
  totals: { lostRentCents: 240000, arrearsCents: 105000 },
}

test('Zeilen je Einheit: Tage, Monate, Zeiträume, Miete der Schätzung und Hinweise', () => {
  const rows = vacancyUnitRows(REPORT).map((r) => ({ ...r, basis: plain(r.basis), lost: plain(r.lost) }))
  expect(rows[0]).toMatchObject({ name: 'EG', vacant: 'kein Leerstand', months: '', lost: '', note: '' })
  expect(rows[1]).toMatchObject({ vacant: '184 Tage', months: '6,0 Monate', spans: '01.07.2025 bis 31.12.2025', basis: '400,00 € (Kaya), 450,00 € Inklusivmiete (Ott)', lost: '2.400,00 €' })
  expect(rows[2]?.note).toBe('Zimmer von OG. 1 Tag ohne frühere Miete und ohne Leerstandsmiete, nicht geschätzt. 184 Tage mit der Miete der Wohnung geschätzt')
})

test('Rückstände je Mietverhältnis und Satz darüber; ohne Mietkonto der Grund', () => {
  expect(vacancyArrearsRows(REPORT).map((r) => [r.tenant, plain(r.amount), r.note])).toEqual([['Meier', '1.000,00 €', ''], ['Alt', '50,00 €', 'ausgezogen am 30.06.2024']])
  expect(plain(arrearsLine(REPORT))).toBe('Mietrückstand laut Mietkonto 2025, Stand 31.12.2025: 1.050,00 €.')
  expect(arrearsLine({ ...REPORT, arrears: [], totals: { ...REPORT.totals, arrearsCents: 0 } })).toBe('Kein Mieter ist mit der Miete im Rückstand (laut Mietkonto 2025, Stand 31.12.2025).')
  expect(arrearsLine({ ...REPORT, arrears: [], arrearsError: 'Einzug ohne Tag.' })).toBe('Das Mietkonto 2025 lässt sich nicht rechnen: Einzug ohne Tag.')
})

test('ließ sich kein freier Tag schätzen, steht das Wort da und kein „0,00 €“; teilweise geschätzt bleibt der Betrag', () => {
  const free = { rentedDays: 0, vacantDays: 10, vacantMonthsTenths: 3 }
  const rows = vacancyUnitRows({ ...REPORT, units: [unit({ unitId: 'a', name: 'A', ...free, withoutBasisDays: 10 }), unit({ unitId: 'b', name: 'B', ...free, withoutBasisDays: 4, lostRentCents: 5000 })] })
  expect(rows.map((r) => plain(r.lost))).toEqual(['nicht geschätzt', '50,00 €'])
})

test('#1199: die Grundlage nennt die Leerstandsmiete mit ihrem Monat, sonst den Mieter', () => {
  const bases = [{ cents: 40000, tenantName: 'Kaya', inclusive: false }, { cents: 65000, tenantName: '', inclusive: false, ownFrom: '2025-10' }]
  const [row] = vacancyUnitRows({ ...REPORT, units: [unit({ unitId: 'a', name: 'A', vacantDays: 184, bases })] })
  expect(plain(row?.basis ?? '')).toBe('400,00 € (Kaya), 650,00 € (Leerstandsmiete ab Oktober 2025)')
})
