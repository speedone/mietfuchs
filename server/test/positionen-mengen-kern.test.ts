// Die Mengenrechnung in der Positionsschleife von `computeSettlement` (#1340, #1347): gebaute Fälle zu Stellen, an denen ein
// kleiner eingebauter Fehler von keinem Test bemerkt wurde. Nur öffentliche Einstiege, jeder Sollwert von Hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotEquipment, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'

const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id.toUpperCase(), areaM2: 50, participates: true, ...over })
const own = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => unit(id, { participates: false, selfUsed: true, ...over })
const tenancy = (id: string, unitId: string, start = '2020-01-01', end: string | null = null, persons = 1): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const item = (over: Partial<SnapshotCostItem> & Pick<SnapshotCostItem, 'key'>): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Probe', amountCents: 100000, ...over,
})
const settle = (s: Partial<SnapshotSource>, equipment?: SnapshotEquipment[]): ComputedSettlement => computeSettlement({
  ...snapshotOf({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s }, 2025),
  ...(equipment ? { equipment } : {}),
})
const rowOf = (s: ComputedSettlement, tenancyId: string) => s.statements.find((x) => x.tenancyId === tenancyId)?.rows.find((r) => r.costItemId === 'k')
const shareOf = (s: ComputedSettlement, tenancyId: string): number | undefined => rowOf(s, tenancyId)?.shareCents
const parts = (s: ComputedSettlement): Record<string, number> =>
  Object.fromEntries((s.landlord.rows.find((r) => r.costItemId === 'k')?.landlordParts ?? []).map((p) => [p.reason, p.cents]))
const codes = (s: ComputedSettlement): string[] => s.notices.map((n) => n.code)
const AB = { units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')] }

// ---------- Einzelbeträge ----------

test('Einzelbeträge: ein Betrag von 0 € zählt nichts, bekommt keine Zeile und verfällt nicht', () => {
  // 900 €: A 600 €, B 0 €, dazu 0 € für ein Mietverhältnis, das es nicht gibt; Eigenbetrag 300 € für E, 0 € für die zweite
  // selbstgenutzte Wohnung F und 0 € für die vermietete A. Zusammen genau 900 €: nichts übersteigt den Rechnungsbetrag.
  const s = settle({
    units: [...AB.units, own('e'), own('f')], tenancies: AB.tenancies,
    costItems: [item({ key: 'amounts', amountCents: 90000, tenancyAmounts: { A: 60000, B: 0, X: 0 }, selfAmounts: { e: 30000, f: 0, a: 0 } })],
  })
  assert.equal(shareOf(s, 'A'), 60000)
  assert.equal(rowOf(s, 'B'), undefined)
  assert.deepEqual(parts(s), { selfUse: 30000 })
  assert.equal(s.selfUsedShareCents, 30000)
  assert.deepEqual(codes(s), [])
})

test('Einzelbeträge: ein Betrag von 1 Cent ohne Mietverhältnis oder ohne Eigennutzung verfällt mit Hinweis', () => {
  // 900 €: A 600 €, 1 Cent für ein Mietverhältnis, das es nicht gibt; Eigenbetrag 299,99 € für E, 1 Cent für die vermietete A.
  // Verteilt sind 600 € + 299,99 €, der eine Cent des fehlenden Mietverhältnisses bleibt als Rest beim Vermieter.
  const s = settle({
    units: [...AB.units, own('e')], tenancies: AB.tenancies,
    costItems: [item({ key: 'amounts', amountCents: 90000, tenancyAmounts: { A: 60000, B: 0, X: 1 }, selfAmounts: { e: 29999, a: 1 } })],
  })
  assert.equal(shareOf(s, 'A'), 60000)
  assert.deepEqual(parts(s), { selfUse: 29999, amountsRest: 1 })
  assert.deepEqual(codes(s), ['amounts.forfeited', 'amounts.self-forfeited'])
})

// ---------- Vereinbarte Anteile ----------

test('Vereinbarte Anteile: 1 % insgesamt wird verteilt, 100,0001 % ebenso', () => {
  // 1.000 €, nur A mit 1 %: 10 €, die übrigen 99 % sind nicht vergeben.
  const s = settle({ ...AB, costItems: [item({ key: 'custom', customShares: { a: 1 } })] })
  assert.equal(shareOf(s, 'A'), 1000)
  assert.deepEqual(parts(s), { customRest: 99000 })
  assert.deepEqual(codes(s), [])
  // Die Grenze „über 100 %“ lässt 100,0001 % noch zu (Rundung der Eingabe): A trägt den ganzen Betrag.
  const full = settle({ ...AB, costItems: [item({ key: 'custom', customShares: { a: 100.0001 } })] })
  assert.equal(shareOf(full, 'A'), 100000)
  assert.deepEqual(codes(full), [])
})

test('Vereinbarte Anteile: 1 % für eine Einheit außerhalb der Abrechnung verfällt mit Hinweis und steht unter „außerhalb“', () => {
  // 1.000 €: A 50 % = 500 €, X (außerhalb) 1 % = 10 €, nicht vergeben 49 % = 490 €.
  const s = settle({ units: [...AB.units, unit('x', { participates: false })], tenancies: AB.tenancies, costItems: [item({ key: 'custom', customShares: { a: 50, x: 1 } })] })
  assert.equal(shareOf(s, 'A'), 50000)
  assert.deepEqual(parts(s), { outsideUnit: 1000, customRest: 49000 })
  assert.deepEqual(codes(s), ['custom.forfeited'])
})

// ---------- Laut Gemeinschaftsabrechnung ----------
const ext = (over: Partial<SnapshotCostItem> = {}, basis: Partial<NonNullable<SnapshotCostItem['externalBasis']>> = {}) =>
  item({ key: 'external', externalBasis: { measure: 'units', total: 10, totalCents: 500000, ...basis }, ...over })

test('Gemeinschaft: ohne Summe in der Anlage keine Basis, mit Summe 1 wird verteilt', () => {
  const none = settle({ ...AB, costItems: [ext({}, { total: 0, totalCents: 100000 })] })
  assert.deepEqual(parts(none), { noBasis: 100000 })
  assert.deepEqual(codes(none), ['item.no-basis'])
  // Summe 1 bei zwei eigenen Einheiten passt nicht zusammen (Hinweis), verteilt wird der eingetragene Betrag je zur Hälfte.
  const one = settle({ ...AB, costItems: [ext({}, { total: 1, totalCents: 100000 })] })
  assert.deepEqual([shareOf(one, 'A'), shareOf(one, 'B')], [50000, 50000])
  assert.deepEqual(codes(one), ['external.amount-mismatch'])
})

test('Gemeinschaft: der rechnerische Anteil ist auf Cent gerundet; eine Abweichung bis 1,00 € bleibt ohne Hinweis, ab 1,01 € mit', () => {
  // 1 von 3 Einheiten aus 1.000 €: 333,33 € (333,333… gerundet).
  const of = (amountCents: number) => settle({ units: [unit('a')], tenancies: [tenancy('A', 'a')], costItems: [ext({ amountCents }, { total: 3, totalCents: 100000 })] })
  const applied = (s: ComputedSettlement) => rowOf(s, 'A')?.steps?.find((x) => x.label === 'Angesetzt laut Hausgeldabrechnung')?.value
  // Genau der gerundete Anteil: kein „angesetzt“.
  assert.equal(applied(of(33333)), undefined)
  assert.deepEqual(codes(of(33333)), [])
  for (const cents of [33433, 33233]) { assert.deepEqual(codes(of(cents)), [], String(cents)); assert.equal(shareOf(of(cents), 'A'), cents) }
  assert.equal(applied(of(33433)), '334,33 €')
  for (const cents of [33434, 33232]) assert.deepEqual(codes(of(cents)), ['external.amount-mismatch'], String(cents))
})

test('Gemeinschaft nach Fläche: ein Zimmer mit Fläche 0 neben einem mit Fläche bekommt den eigenen Hinweis, eine zweite Wohnung mit Zimmern keinen', () => {
  // 140 € für 140 m²: Wohnung W (80 m²) mit Z1 (20 m²) und Z2 (0 m²), Wohnung V (60 m²) mit Y1 (10 m²) und Y2 (20 m²).
  // W geht ganz an Z1 (80 €), V nach 10 zu 20 an Y1 (20 €) und Y2 (40 €).
  const s = settle({
    units: [unit('w', { areaM2: 80, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 0, parentUnitId: 'w' }),
      unit('v', { areaM2: 60, participates: false }), unit('y1', { areaM2: 10, parentUnitId: 'v' }), unit('y2', { areaM2: 20, parentUnitId: 'v' })],
    tenancies: [tenancy('Z1', 'z1'), tenancy('Z2', 'z2'), tenancy('Y1', 'y1'), tenancy('Y2', 'y2')],
    costItems: [ext({ amountCents: 14000 }, { measure: 'area', total: 1000, totalCents: 100000 })],
  })
  assert.deepEqual(['Z1', 'Z2', 'Y1', 'Y2'].map((t) => shareOf(s, t)), [8000, 0, 2000, 4000])
  assert.deepEqual(codes(s), ['rooms.zero-area'])
  assert.match(s.notices[0]?.text ?? '', /^„Probe“: Z2 in der Wohnung W hat die Zimmerfläche 0 m²/)
})

// ---------- Zähler einer Wohnung auf ihre Zimmer ----------
const used = (meterId: string, amount: number) => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: amount }]
const wmeter = (id: string, unitId: string | null, over: object = {}) => ({ id, name: id, unitId, type: 'kaltwasser' as const, ...over })
const water = (over: Partial<SnapshotCostItem> = {}) => item({ key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', ...over })
// Wohnung A mit eigenem Zähler (8 m³), Wohnung W mit zwei Zimmern und einem Zähler für die Wohnung.
const flat = (flatUse: number, z1: Partial<SnapshotUnit>, z2: Partial<SnapshotUnit>, tenancies: SnapshotTenancy[], over: Partial<SnapshotCostItem> = {}, aUse = 8) => settle({
  units: [unit('a'), unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w', ...z1 }), unit('z2', { areaM2: 20, parentUnitId: 'w', ...z2 })],
  tenancies: [tenancy('A', 'a'), ...tenancies],
  meters: [wmeter('za', 'a'), wmeter('zw', 'w')], readings: [...used('za', aUse), ...used('zw', flatUse)],
  costItems: [water(over)],
})
const shares = (s: ComputedSettlement, ...ids: string[]) => ids.map((id) => shareOf(s, id))

test('Zimmer: der Teil eines Zimmers außerhalb der Verteilbasis bleibt beim Vermieter, auch wenn er genau 1 m³ ist', () => {
  // 1.000 € Wasser, A 8 m³, Wohnung W 2 m³ auf zwei gleich große Zimmer: je 1 m³ = 100 €. Z2 nimmt an der Position nicht teil.
  const s = flat(2, {}, {}, [tenancy('Z1', 'z1'), tenancy('Z2', 'z2')], { participantUnitIds: ['a', 'z1'] })
  assert.deepEqual(shares(s, 'A', 'Z1', 'Z2'), [80000, 10000, undefined])
  assert.deepEqual(parts(s), { outsideUnit: 10000 })
  assert.deepEqual(codes(s), ['rooms.outside-basis'])
})

test('Zimmer nach Fläche: die Zeit außerhalb eines leeren Zimmers steht unter „außerhalb“, der Rest ist Leerstand, auch bei 1 m³', () => {
  // Wie oben, Z2 ohne Mieter und ab 01.07. außerhalb der Abrechnung: von seinen 100 € sind 184/365 = 50,41 € außerhalb und
  // 181/365 = 49,59 € Leerstand.
  const half = flat(2, {}, { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }, [tenancy('Z1', 'z1')])
  assert.deepEqual(shares(half, 'A', 'Z1'), [80000, 10000])
  assert.deepEqual(parts(half), { outsideUnit: 5041, vacancy: 4959 })
  // A 10 m³, W 10 m³, Z2 ab 20.10. außerhalb (73 von 365 Tagen, ein Fünftel): von seinen 5 m³ = 250 € ist genau 1 m³ = 50 €
  // außerhalb, 200 € Leerstand.
  const fifth = flat(10, {}, { usageChanges: [{ from: '2025-10-20', usage: 'ausgenommen' }] }, [tenancy('Z1', 'z1')], {}, 10)
  assert.deepEqual(shares(fifth, 'A', 'Z1'), [50000, 25000])
  assert.deepEqual(parts(fifth), { outsideUnit: 5000, vacancy: 20000 })
})

test('Zimmer nach Personentagen: ein leerer Tag ist Leerstand, ein leerer Tag außerhalb steht unter „außerhalb“', () => {
  // 2.190 € für 2.190 m³, also 1 € je m³: A 1.095, Wohnung W 1.095 nach Personentagen. Z1 zwei Personen (730), Z2 eine
  // Person ab 02.01. (364), der 01.01. ist ein Tag Leerstand mit einer Person: zusammen 1.095, je Personentag 1 €.
  const p = { roomSplit: 'persons' as const, amountCents: 219000 }
  const vacant = flat(1095, {}, {}, [tenancy('Z1', 'z1', '2020-01-01', null, 2), tenancy('Z2', 'z2', '2025-01-02')], p, 1095)
  assert.deepEqual(shares(vacant, 'A', 'Z1', 'Z2'), [109500, 73000, 36400])
  assert.deepEqual(parts(vacant), { vacancy: 100 })
  assert.match(rowOf(vacant, 'Z2')?.basisText ?? '', /364 von 1\.095 \(davon 1 Leerstand\)$/)
  // Z2 bis 30.12. vermietet, am 31.12. außerhalb der Abrechnung: derselbe eine Tag, jetzt „außerhalb“.
  const outside = flat(1095, {}, { usageChanges: [{ from: '2025-12-31', usage: 'ausgenommen' }] }, [tenancy('Z1', 'z1', '2020-01-01', null, 2), tenancy('Z2', 'z2', '2020-01-01', '2025-12-30')], p, 1095)
  assert.deepEqual(shares(outside, 'A', 'Z1', 'Z2'), [109500, 73000, 36400])
  assert.deepEqual(parts(outside), { outsideUnit: 100 })
})

test('Zimmer nach Personentagen: ein selbstgenutztes Zimmer trägt seine Personentage als Eigenanteil', () => {
  // 1.000 €, A 12 m³, W 12 m³: Z1 eine Person (365), Z2 selbstgenutzt mit zwei Personen (730). Z1 4 m³ = 166,67 €, eigen 8 m³ = 333,33 €.
  const s = flat(12, {}, { participates: false, selfUsed: true, selfPersons: 2 }, [tenancy('Z1', 'z1')], { roomSplit: 'persons' }, 12)
  assert.deepEqual(shares(s, 'A', 'Z1'), [50000, 16667])
  assert.deepEqual(parts(s), { selfUse: 33333 })
})

test('Zimmer nach Fläche: eine Wohnung mit 1 m² teilt weiter nach den Zimmerflächen', () => {
  // Zimmerflächen 20 und 0 m²: Z1 trägt die ganze Wohnung (2 von 10 m³ = 200 €), Z2 nichts. Nach gleichen Teilen wären es je 100 €.
  const s = settle({
    units: [unit('a'), unit('w', { areaM2: 1, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 0, parentUnitId: 'w' })],
    tenancies: [tenancy('A', 'a'), tenancy('Z1', 'z1'), tenancy('Z2', 'z2')],
    meters: [wmeter('za', 'a'), wmeter('zw', 'w')], readings: [...used('za', 8), ...used('zw', 2)], costItems: [water()],
  })
  assert.deepEqual(shares(s, 'A', 'Z1', 'Z2'), [80000, 20000, 0])
})

const out = (from: string): Partial<SnapshotUnit> => ({ usageChanges: [{ from, usage: 'ausgenommen' }] })
const late = (from: string): Partial<SnapshotUnit> => ({ participates: false, usageChanges: [{ from, usage: 'vermietet' }] })
const shop = (id: string, over: Partial<SnapshotUnit> = {}) => unit(id, { kind: 'gewerbe', ...over })
const device = (unitId: string, quantity = 1, installedOn = '2018', removedOn: string | null = null) => ({ id: `e-${unitId}-${installedOn}`, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', unitId, quantity, installedOn, removedOn, ownership: null, responsible: null })
const dev = (over: Partial<SnapshotCostItem> = {}) => item({ key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents: 36500, ...over })
const pct30 = { commercialShare: { mode: 'percent' as const, basisPoints: 3000 } }
// ---------- Fläche, Einheiten, Personen: kleinste Mengen ----------

test('Personen: ein einziger Personentag im Zeitraum trägt seinen Teil, der Rest ist Leerstand', () => {
  // 365 €, eine Wohnung, eine Person nur am 01.01.: 1 von 365 Personentagen (364 Leerstand mit einer Person) = 1 €.
  const s = settle({ units: [unit('a')], tenancies: [tenancy('A', 'a', '2020-01-01', '2025-01-01')], costItems: [item({ key: 'persons', amountCents: 36500 })] })
  assert.equal(shareOf(s, 'A'), 100)
  assert.equal(rowOf(s, 'A')?.basisText, '1 von 365 Personentagen (davon 364 Leerstand)')
  assert.deepEqual(parts(s), { vacancy: 36400 })
})

test('Personen: ein einziger Personentag der Eigennutzung trägt die Position', () => {
  // Nur eine selbstgenutzte Wohnung mit einer Person, ab 02.01. außerhalb der Abrechnung: Der Schlüssel teilt nach den
  // Personentagen des Zeitraums, und es gibt nur diesen einen.
  const s = settle({ units: [own('e', { selfPersons: 1, ...out('2025-01-02') })], tenancies: [], costItems: [item({ key: 'persons', amountCents: 36500 })] })
  assert.deepEqual(parts(s), { selfUse: 36500 })
})

test('Fläche und Einheiten: eine einzige Einheit, die nur einen Teil des Zeitraums zur Abrechnung gehört, trägt nur ihre Tage', () => {
  // 365 € nach Fläche, die Wohnung gehört nur am 01.01. zur Abrechnung: 1 €. Die Fläche der Basis über das Jahr ist 50/365 m².
  const day = settle({ units: [unit('a', out('2025-01-02'))], tenancies: [tenancy('A', 'a')], costItems: [item({ key: 'area', amountCents: 36500 })] })
  assert.equal(shareOf(day, 'A'), 100)
  assert.equal(day.landlord.totalCents, 36400)
  // 365 € nach Einheiten, bis 30.06. in der Abrechnung: 181 €.
  const half = settle({ units: [unit('a', out('2025-07-01'))], tenancies: [tenancy('A', 'a')], costItems: [item({ key: 'units', amountCents: 36500 })] })
  assert.equal(shareOf(half, 'A'), 18100)
  assert.equal(half.landlord.totalCents, 18400)
})

// ---------- Geräte ----------

test('Geräte: ein einziges Gerät im Haus trägt die Position', () => {
  const s = settle({ ...AB, costItems: [dev()] }, [device('a')])
  assert.deepEqual(shares(s, 'A', 'B'), [36500, 0])
  assert.ok(!codes(s).includes('devices.none'))
})

test('Geräte: ein Abschnitt mit nur einer Einheit in der Basis und ohne Gerät ist eine Lücke, kein Leerstand', () => {
  // 365 €. B gehört erst ab 01.07. zur Abrechnung, das Gerät in A wird am 01.07. eingebaut. Januar bis Juni (181 Tage): nur A
  // in der Basis, kein Gerät, 181 € mit dem Grund „keine Geräte“. Ab Juli je ein Gerät: je 92 €.
  const s = settle({ units: [unit('a'), unit('b', late('2025-07-01'))], tenancies: [tenancy('A', 'a'), tenancy('B', 'b', '2025-07-01')], costItems: [dev()] }, [device('a', 1, '2025-07-01'), device('b')])
  assert.deepEqual(shares(s, 'A', 'B'), [9200, 9200])
  assert.deepEqual(parts(s), { noDevices: 18100 })
  assert.ok(codes(s).includes('devices.gap'))
})

// ---------- Vorwegabzug für Gewerbe ----------

test('Vorwegabzug mit Geräten: die Lücke ohne Geräte gehört zum Rest der übrigen Einheiten', () => {
  // Wie oben, dazu Gewerbe G mit 30 % vorweg (109,50 €). Rest 255,50 €: Lücke 181/365 = 126,70 €, A und B je 92/365 = 64,40 €.
  const s = settle({ units: [shop('g'), unit('a'), unit('b', late('2025-07-01'))], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('B', 'b', '2025-07-01')], costItems: [dev({ ...pct30 })] },
    [device('g'), device('a', 1, '2025-07-01'), device('b')])
  assert.deepEqual(shares(s, 'G', 'A', 'B'), [10950, 6440, 6440])
  assert.deepEqual(parts(s), { noDevices: 12670 })
})

test('Vorwegabzug nach Einheiten: der Teil eines Zimmers außerhalb der Verteilbasis bleibt „außerhalb“', () => {
  // 1.000 €, 30 % vorweg an G. Rest 700 € auf eine Wohnung mit zwei gleich großen Zimmern: Z1 350 €, Z2 nimmt nicht teil, 350 € außerhalb.
  const s = settle({ units: [shop('g'), unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w', participates: false })],
    tenancies: [tenancy('G', 'g'), tenancy('Z1', 'z1'), tenancy('Z2', 'z2')], costItems: [item({ key: 'units', ...pct30 })] })
  assert.deepEqual(shares(s, 'G', 'Z1'), [30000, 35000])
  assert.deepEqual(parts(s), { outsideUnit: 35000 })
})

const turn = (from: string) => unit('a', { kind: 'wohnung', kindChanges: [{ from, kind: 'gewerbe' }] })
test('Vorwegabzug mit Umbau am letzten Tag des Zeitraums: der eine Tag als Gewerbe zählt, nach Fläche und nach Geräten', () => {
  // 1.000 €, 30 % vorweg. G ist Gewerbe, A wird am 31.12. Gewerbe, B Wohnung; je 50 m².
  // Gewerbe 300 € nach Flächentagen: G 50 × 365 = 18.250, A 50 × 1 = 50, zusammen 18.300: G 299,18 €, A 0,82 €.
  // Rest 700 € nach Flächentagen ohne Gewerbe: A 50 × 364 = 18.200, B 18.250, zusammen 36.450: A 349,52 €, B 350,48 €.
  const stock = { units: [shop('g'), turn('2025-12-31'), unit('b')], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('B', 'b')] }
  const area = settle({ ...stock, costItems: [item({ key: 'area', ...pct30 })] })
  assert.deepEqual(shares(area, 'G', 'A', 'B'), [29918, 35034, 35048])
  // Nach Geräten, je eines: Gewerbe wie oben nach Fläche; Rest nach Gerätetagen ohne Gewerbe, A 364 und B 365 von 729.
  const devices = settle({ ...stock, costItems: [dev({ amountCents: 100000, ...pct30 })] }, [device('g'), device('a'), device('b')])
  assert.deepEqual(shares(devices, 'G', 'A', 'B'), [29918, 35034, 35048])
  assert.match(rowOf(devices, 'B')?.basisText ?? '', /1 von 1 Rauchwarnmeldern 31\.12\.2025 \(1 von 729 Gerätetagen\)$/)
})

test('Vorwegabzug mit Umbau und einer Einheit, die im Zeitraum die Abrechnung verlässt: jede zählt nur ihre Tage in der Basis', () => {
  // 1.000 €, 30 % vorweg, je 50 m². G Gewerbe, A ab 01.04. Gewerbe (90 Tage Wohnung, 275 Gewerbe), B Wohnung, C bis 30.06. in
  // der Abrechnung (181 Tage). Gewerbe 300 €: G 365, A 275 von 640 Tagen: 171,09 € und 128,91 €.
  // Rest 700 €: A 90, B 365, C 181 von 636 Tagen: 99,06 €, 401,73 €, 199,21 €. A zusammen 227,97 €.
  const s = settle({ units: [shop('g'), turn('2025-04-01'), unit('b'), unit('c', out('2025-07-01'))], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('B', 'b'), tenancy('C', 'c')], costItems: [item({ key: 'area', ...pct30 })] })
  assert.deepEqual(shares(s, 'G', 'A', 'B', 'C'), [17109, 22797, 40173, 19921])
  assert.deepEqual(parts(s), {})
})

// ---------- Verbrauch mit Rest des Hauptzählers und Zwischenzählern ----------
type Rest = NonNullable<SnapshotCostItem['meterRest']>
const rest = (over: Partial<Rest> = {}): Rest => ({ referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [], ...over })
const sub = (id: string) => wmeter(id, null, { scope: 'common' as const })
// A (400 m³) und B (500 m³) mit Zähler, Hauptzähler `main`; `more` ergänzt Einheiten, Mietverhältnisse, Zähler und Stände.
const house = (main: number, mr: Rest, more: Partial<SnapshotSource> = {}, amountCents = main * 100, b = 500) => settle({
  units: [...AB.units, ...(more.units ?? [])], tenancies: [...AB.tenancies, ...(more.tenancies ?? [])],
  meters: [wmeter('za', 'a'), wmeter('zb', 'b'), wmeter('zm', null), ...(more.meters ?? [])],
  readings: [...used('za', 400), ...used('zb', b), ...used('zm', main), ...(more.readings ?? [])],
  costItems: [water({ amountCents, meterRest: mr })],
})
const stepsOf = (s: ComputedSettlement, tenancyId: string): string[] => (rowOf(s, tenancyId)?.steps ?? []).map((x) => `${x.label}: ${x.value}`)

test('Zwischenzähler direkt an eine Einheit mit Nutzungswechsel: Mieter, Eigennutzung und Zeit außerhalb je nach ihren Tagen', () => {
  // 1.000 € für 1.000 m³ am Hauptzähler: A 400, B 500, C 0, Zwischenzähler 100 direkt an C, kein Rest.
  // C ist bis 30.06. vermietet (181 Tage), bis 31.08. selbstgenutzt (62), danach außerhalb (122): 49,59 €, 16,99 €, 33,42 €.
  const c = unit('c', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }, { from: '2025-09-01', usage: 'ausgenommen' }] })
  const s = house(1000, rest({ key: 'landlord', subMeters: [{ meterId: 'zs', target: { key: 'direct', unitIds: ['c'] } }] }),
    { units: [c], tenancies: [tenancy('C', 'c', '2020-01-01', '2025-06-30')], meters: [wmeter('zc', 'c'), sub('zs')], readings: [...used('zc', 0), ...used('zs', 100)] })
  assert.deepEqual(shares(s, 'A', 'B', 'C'), [40000, 50000, 4959])
  assert.deepEqual(parts(s), { selfUse: 1699, outsideUnit: 3342 })
  // Ohne Rest nennt der Rechenweg keine Verteilung des Allgemeinverbrauchs.
  assert.ok(stepsOf(s, 'A').includes('Allgemeinverbrauch: 1.000 − 900 − 100 = 0'))
  assert.ok(!stepsOf(s, 'A').some((x) => x.startsWith('Allgemeinverbrauch verteilt')))
})

test('Rest des Hauptzählers als Eigenanteil bei Nutzungswechsel: der Teil der übrigen Tage steht als Rest des Hauptzählers beim Vermieter', () => {
  // 1.000 € für 1.000 m³: A und B je 400, Rest 200 m³ = 200 €. E ohne Zähler ist bis 30.06. selbstgenutzt (181 Tage), danach
  // vermietet: 200 € × 181/365 = 99,18 € Eigenanteil, 100,82 € Rest des Hauptzählers. Gewählt „Eigenanteil“ oder „wie bisher“.
  const e = own('e', { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })
  for (const key of ['selfUse', 'standard'] as const) {
    const s = house(1000, rest({ key }), { units: [e] }, 100000, 400)
    assert.deepEqual(shares(s, 'A', 'B'), [40000, 40000], key)
    assert.deepEqual(parts(s), { selfUse: 9918, mainMeterRest: 10082 }, key)
  }
})

const flatW = {
  units: [unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w', participates: false })],
  tenancies: [tenancy('Z1', 'z1'), tenancy('Z2', 'z2')], meters: [wmeter('zw', 'w')], readings: used('zw', 200),
}
test('Rest „wie bisher“ mit einem Zimmer außerhalb der Verteilbasis: sein Teil am Zähler der Wohnung und am Rest bleibt außerhalb, mit und ohne Zwischenzähler', () => {
  // A 400, B 200, Wohnung W 200 (Z1 und Z2 je 100, Z2 nimmt nicht teil), Hauptzähler 1.000: Rest 200 im Verhältnis der Zähler
  // (800). 1.000 €: A 400 + 100 = 500 €, B 250 €, Z1 125 €, Z2 außerhalb 100 + 25 = 125 €.
  const plain = house(1000, rest({ key: 'standard' }), flatW, 100000, 200)
  assert.deepEqual(shares(plain, 'A', 'B', 'Z1'), [50000, 25000, 12500])
  assert.deepEqual(parts(plain), { outsideUnit: 12500 })
  assert.match(plain.notices.find((n) => n.code === 'rooms.outside-basis')?.text ?? '', /der Teil dieses Zimmers von 125,00 € bleibt bei Ihnen/)
  // Dazu ein Zwischenzähler mit 100 m³, den der Vermieter trägt, Hauptzähler 1.100, 1.100 €: dieselben Beträge, dazu 100 €.
  const withSub = house(1100, rest({ key: 'standard', subMeters: [{ meterId: 'zs', target: 'landlord' }] }), { ...flatW, meters: [...flatW.meters, sub('zs')], readings: [...flatW.readings, ...used('zs', 100)] }, 110000, 200)
  assert.deepEqual(shares(withSub, 'A', 'B', 'Z1'), [50000, 25000, 12500])
  assert.deepEqual(parts(withSub), { outsideUnit: 12500, mainMeterRest: 10000 })
  assert.match(withSub.notices.find((n) => n.code === 'rooms.outside-basis')?.text ?? '', /der Teil dieses Zimmers von 125,00 € bleibt bei Ihnen/)
})

test('Zwischenzähler, der in der Position nicht zählt: der Rechenweg nennt ihn im Allgemeinverbrauch und in der Verteilbasis; Rest von 1 m³', () => {
  // Hauptzähler 1.000, Gartenwasser 99 zählt nicht, A 400, B 500: Rest 1 m³, Verteilbasis 901. 1.000 €, Rest nach Fläche je 0,5 m³:
  // A 400,5/901 = 444,51 €, B 500,5/901 = 555,49 €.
  const s = house(1000, rest({ key: 'area', subMeters: [{ meterId: 'zs', target: 'excluded' }] }), { meters: [sub('zs')], readings: used('zs', 99) }, 100000)
  assert.deepEqual(shares(s, 'A', 'B'), [44451, 55549])
  const steps = stepsOf(s, 'A')
  assert.ok(steps.includes('Allgemeinverbrauch: 1.000 − 99 − 900 = 1'), steps.join(' | '))
  assert.ok(steps.includes('Allgemeinverbrauch verteilt: verteilt nach Wohnfläche'), steps.join(' | '))
  assert.ok(steps.includes('Verteilbasis: 901 (Bezugszähler ohne 99, die hier nicht zählen)'), steps.join(' | '))
})

test('Hoher Allgemeinverbrauch: der Hinweis nennt je Mieter nur den Teil aus dem Rest, nicht den aus einem Zwischenzähler', () => {
  // Hauptzähler 1.200, A und B je 400, Zwischenzähler 100 nach Fläche an A und B, Rest 300 (25 %) nach Fläche. 1.200 €:
  // je 400 € + 150 € Rest + 50 € Zwischenzähler = 600 €. Im Hinweis stehen die 150 €.
  const s = house(1200, rest({ key: 'area', subMeters: [{ meterId: 'zs', target: { key: 'area', unitIds: ['a', 'b'] } }] }), { meters: [sub('zs')], readings: used('zs', 100) }, 120000, 400)
  assert.deepEqual(shares(s, 'A', 'B'), [60000, 60000])
  const text = s.notices.find((n) => n.code === 'meter.rest-high')?.text ?? assert.fail(codes(s).join(', '))
  assert.match(text, /A \(A\) rund 150,00 € und B \(B\) rund 150,00 €/)
})

test('„Wie bisher“ ohne verwendbaren Hauptzähler: genannt wird nur die bewohnte Einheit ohne Zähler', () => {
  // Die Wohnungszähler zeigen mehr als der Hauptzähler; C ist vermietet und ohne Zähler, D steht leer und ohne Zähler.
  const s = house(800, rest({ key: 'standard' }), { units: [unit('c'), unit('d')], tenancies: [tenancy('C', 'c')] }, 100000)
  assert.deepEqual(shares(s, 'A', 'B', 'C'), [44444, 55556, 0])
  assert.match(s.notices.find((n) => n.code === 'meter.unit-without-meter')?.text ?? '', /^„Probe“: für C gibt es keinen abgelesenen Zähler/)
})

test('Zimmer nach Fläche: ein selbstgenutztes Zimmer mit genau 1 m³ trägt ihn als Eigenanteil', () => {
  const s = flat(2, {}, { participates: false, selfUsed: true }, [tenancy('Z1', 'z1')])
  assert.deepEqual(shares(s, 'A', 'Z1'), [80000, 10000])
  assert.deepEqual(parts(s), { selfUse: 10000 })
})

test('Zimmer nach Personentagen: ein einziger Personentag in der Wohnung trägt ihren ganzen Zähler', () => {
  // Z1 ist mit 0 Personen vermietet, Z2 mit einer Person, aber ab 02.01. selbstgenutzt ohne eingetragene Personen: Es gibt
  // genau einen Personentag, den von Z2 am 01.01. Er trägt die 2 von 10 m³ der Wohnung, 200 €.
  const s = flat(2, {}, { usageChanges: [{ from: '2025-01-02', usage: 'eigen' }] }, [tenancy('Z1', 'z1', '2020-01-01', null, 0), tenancy('Z2', 'z2')], { roomSplit: 'persons' })
  assert.deepEqual(shares(s, 'A', 'Z1', 'Z2'), [80000, 0, 20000])
  assert.ok(!codes(s).includes('item.no-basis'))
})

const rooms = [unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w', participates: false })]
test('Vorwegabzug mit Umbau und einem Zimmer außerhalb der Verteilbasis: nach Einheiten zählt das Zimmer daneben mit, nach Fläche nicht', () => {
  // 1.000 €, 30 % vorweg. G Gewerbe, A ab 01.07. Gewerbe (181 Tage Wohnung, 184 Gewerbe), Wohnung W mit Z1 und Z2 (je die
  // Hälfte, Z2 nimmt nicht teil). Gewerbe 300 €: G 365, A 184 von 549 Tagen: 199,45 € und 100,55 €.
  const stock = { units: [shop('g'), turn('2025-07-01'), ...rooms], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('Z1', 'z1'), tenancy('Z2', 'z2')] }
  // Nach Einheiten, Rest 700 €: A 181, W 365 (Z1 und Z2 je 182,5) von 546 Einheitentagen: A 232,05 €, Z1 233,97 €, Z2 außerhalb 233,98 €.
  const units = settle({ ...stock, costItems: [item({ key: 'units', ...pct30 })] })
  assert.deepEqual(shares(units, 'G', 'A', 'Z1'), [19945, 33260, 23397])
  assert.deepEqual(parts(units), { outsideUnit: 23398 })
  assert.match(units.notices.find((n) => n.code === 'rooms.outside-basis')?.text ?? '', /der Teil dieses Zimmers von 233,9[78] € bleibt bei Ihnen/)
  // Nach Fläche, Rest 700 €: A 50 × 181 = 9.050, Z1 20 × 365 = 7.300 von 16.350 Flächentagen: A 387,46 €, Z1 312,54 €; Z2 zählt nicht.
  const area = settle({ ...stock, costItems: [item({ key: 'area', ...pct30 })] })
  assert.deepEqual(shares(area, 'G', 'A', 'Z1'), [19945, 48801, 31254])
  assert.deepEqual(parts(area), {})
})

test('Gemeinschaft mit einer Einheit, die im Zeitraum die Abrechnung verlässt, und einem Zimmer außerhalb der Verteilbasis', () => {
  // 365 €, je Tag 1 €. C ist bis 30.06. in der Abrechnung (181 Tage), Wohnung W mit Z1 und Z2 (Z2 nimmt nicht teil).
  const stock = { units: [...rooms, unit('c', out('2025-07-01'))], tenancies: [tenancy('Z1', 'z1'), tenancy('Z2', 'z2'), tenancy('C', 'c')] }
  // Nach Wohneinheiten: bis 30.06. W und C je 1 (Z1 und Z2 je 0,5): Z1 45,25 €, Z2 45,25 €, C 90,50 €; danach Z1 und Z2 je 92 €.
  const units = settle({ ...stock, costItems: [ext({ amountCents: 36500 }, { measure: 'units', total: 1000, totalCents: 1000000 })] })
  assert.deepEqual(shares(units, 'Z1', 'C'), [13725, 9050])
  assert.deepEqual(parts(units), { outsideUnit: 13725 })
  assert.ok(codes(units).includes('rooms.outside-basis'))
  // Nach Fläche: bis 30.06. Z1 20 und C 50 von 70 m²: 51,71 € und 129,29 €; danach Z1 allein 184 €. Z2 zählt nicht.
  const area = settle({ ...stock, costItems: [ext({ amountCents: 36500 }, { measure: 'area', total: 1000, totalCents: 1000000 })] })
  assert.deepEqual(shares(area, 'Z1', 'C'), [23571, 12929])
  assert.deepEqual(parts(area), {})
})

test('Gemeinschaft nach Fläche in Abschnitten: ein Mieter, dessen Abschnitte keine Fläche haben, bekommt keine Zeile', () => {
  // A (0 m²) ist bis 30.06. vermietet, C (50 m²) gehört ab 01.10. zur Abrechnung: Bis dahin hat die Basis keine Fläche, es
  // wird nichts verteilt. So steht es heute da; ohne Abschnitte bekäme A eine Zeile über 0 €.
  const s = settle({ units: [unit('a', { areaM2: 0 }), unit('c', late('2025-10-01'))], tenancies: [tenancy('A', 'a', '2020-01-01', '2025-06-30'), tenancy('C', 'c', '2025-10-01')], costItems: [ext({ amountCents: 36500 }, { measure: 'area', total: 1000, totalCents: 1000000 })] })
  assert.equal(rowOf(s, 'A'), undefined)
  assert.equal(shareOf(s, 'C'), 9200)
})

test('Rest des Hauptzählers als Eigenanteil neben Leerstand mit Zähler: jeder Grund behält seinen Teil', () => {
  // Wie oben mit B 300 und einer leeren Wohnung C mit Zähler (100 m³): Eigenanteil 99,18 €, Rest des Hauptzählers 100,82 €, Leerstand 100 €.
  const e = own('e', { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })
  const s = house(1000, rest({ key: 'selfUse' }), { units: [e, unit('c')], meters: [wmeter('zc', 'c')], readings: used('zc', 100) }, 100000, 300)
  assert.deepEqual(parts(s), { selfUse: 9918, mainMeterRest: 10082, vacancy: 10000 })
})

test('Zwischenzähler direkt an eine Einheit mit Nutzungswechsel und Leerstand: vier Teile nach Tagen', () => {
  // Wie oben, C nur bis 31.05. vermietet (151 Tage), Juni leer (30), Juli und August selbstgenutzt (62), danach außerhalb (122):
  // 41,37 €, 8,22 €, 16,99 €, 33,42 €.
  const c = unit('c', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }, { from: '2025-09-01', usage: 'ausgenommen' }] })
  const s = house(1000, rest({ key: 'landlord', subMeters: [{ meterId: 'zs', target: { key: 'direct', unitIds: ['c'] } }] }),
    { units: [c], tenancies: [tenancy('C', 'c', '2020-01-01', '2025-05-31')], meters: [wmeter('zc', 'c'), sub('zs')], readings: [...used('zc', 0), ...used('zs', 100)] })
  assert.equal(shareOf(s, 'C'), 4137)
  assert.deepEqual(parts(s), { selfUse: 1699, outsideUnit: 3342, vacancy: 822 })
})

// ---------- „Nur Heizung“ nach Gradtagen ----------
const heat = (key: 'area' | 'units', units: Unit[], tenancies: Tenancy[]) => computeSettlement(selfSnapshot({
  plant: { method: 'manual', changeSplit: 'degreeDays', hotWater: 'none' }, units, tenancies, meters: [], readings: [], deliveries: [],
  costItems: [{ id: 'k', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 100000, key, heatingPlantId: 'hp', heatingTarget: 'heating' }],
}))
const selfThenRented = { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' as const }] }
// Gradtage nach der Tabelle: Januar bis Mai 570 ‰, Juni bis August zusammen 40 ‰ nach Tagen (92), September bis Dezember 390 ‰.
// Bis 30.06.: 570 + 40 × 30/92 = 583,04 ‰; ab 01.07.: 40 × 62/92 + 390 = 416,96 ‰.

test('„Nur Heizung“ nach Einheiten: ein Zimmer, das erst selbstgenutzt und dann vermietet ist, zählt mit seinem Gewicht und den Gradtagen', () => {
  // 1.000 € auf zwei Einheiten, A und die Wohnung W mit zwei gleich großen Zimmern: A 500 €, Z1 250 €. Z2 ist bis 30.06.
  // selbstgenutzt: 250 € × 583,04 ‰ = 145,76 € Eigenanteil; ab 01.07. vermietet: 250 € × 416,96 ‰ = 104,24 €.
  const s = heat('units', [selfUnit('a', 50), selfUnit('w', 40, { participates: false }), selfUnit('z1', 20, { parentUnitId: 'w' }), selfUnit('z2', 20, { parentUnitId: 'w', ...selfThenRented })],
    [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('Z1', 'z1', '2020-01-01', null), selfTenancy('Z2', 'z2', '2025-07-01', null)])
  assert.deepEqual(shares(s, 'A', 'Z1', 'Z2'), [50000, 25000, 10424])
  assert.deepEqual(parts(s), { selfUse: 14576 })
})

test('„Nur Heizung“ nach Fläche: eine zeitweise selbstgenutzte Einheit ohne Fläche trägt nichts', () => {
  const s = heat('area', [selfUnit('a', 50), selfUnit('e', 0, selfThenRented)], [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('E', 'e', '2025-07-01', null)])
  assert.deepEqual(shares(s, 'A', 'E'), [100000, 0])
  assert.deepEqual(parts(s), {})
  assert.equal(s.selfUsedShareCents, 0)
})

// ---------- Schwellen ----------

test('Fläche: eine Basis von 1 m² wird verteilt', () => {
  const s = settle({ units: [unit('a', { areaM2: 1 })], tenancies: [tenancy('A', 'a')], costItems: [item({ key: 'area' })] })
  assert.equal(shareOf(s, 'A'), 100000)
  assert.deepEqual(codes(s), [])
})

test('Vorwegabzug mit Umbau: ein Wechsel der Art vor dem Zeitraum teilt den Zeitraum nicht', () => {
  // 1.000 €, 30 % vorweg, je 50 m². G ist seit 01.07.2024 Gewerbe (im ganzen Zeitraum), A ab 01.07.2025, B Wohnung.
  // Gewerbe 300 €: G 365, A 184 von 549 Tagen: 199,45 € und 100,55 €. Rest 700 €: A 181, B 365 von 546 Tagen: 232,05 € und 467,95 €.
  const g = unit('g', { kind: 'wohnung', kindChanges: [{ from: '2024-07-01', kind: 'gewerbe' }] })
  const s = settle({ units: [g, turn('2025-07-01'), unit('b')], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('B', 'b')], costItems: [item({ key: 'area', ...pct30 })] })
  assert.deepEqual(shares(s, 'G', 'A', 'B'), [19945, 33260, 46795])
})

test('Zwischenzähler „direkt“ an zwei Einheiten: der Teil bleibt mit Hinweis beim Vermieter', () => {
  // 1.000 € für 1.000 m³: A 400, B 500, Zwischenzähler 100 „direkt an A und B“ geht an keine von beiden.
  const s = house(1000, rest({ key: 'landlord', subMeters: [{ meterId: 'zs', target: { key: 'direct', unitIds: ['a', 'b'] } }] }), { meters: [sub('zs')], readings: used('zs', 100) })
  assert.deepEqual(shares(s, 'A', 'B'), [40000, 50000])
  assert.deepEqual(parts(s), { mainMeterRest: 10000 })
  assert.match(s.notices.find((n) => n.code === 'item.no-basis')?.text ?? '', /eine Direktzuordnung geht an genau eine Wohnung/)
})

test('Hoher Allgemeinverbrauch: die Grenze liegt bei 20 % der Verteilbasis, 20,1 % wird genannt, 20 % nicht', () => {
  const of = (b: number) => house(1000, rest({ key: 'area' }), {}, 100000, b)
  assert.ok(codes(of(399)).includes('meter.rest-high'))
  assert.ok(!codes(of(400)).includes('meter.rest-high'))
})

// ---------- Nachträge: überschneidende Mietverhältnisse, Hinweise zu den Zählern im Schlüssel, Einheiten ----------

test('Zimmer nach Fläche mit überschneidenden Mietverhältnissen und Zeit außerhalb: die Zeit außerhalb bekommt höchstens, was übrig ist', () => {
  // 1.100 € für 11 m³, 100 € je m³: A 8, die leere Wohnung C 1 (Leerstand 100 €), Wohnung W 2, also Z1 100 € und Z2 100 €.
  // Z2 ist ab 01.10. außerhalb der Abrechnung (92 Tage).
  const over = (y: SnapshotTenancy[]) => settle({
    units: [unit('a'), unit('c'), unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w', ...out('2025-10-01') })],
    tenancies: [tenancy('A', 'a'), tenancy('Z1', 'z1'), ...y], meters: [wmeter('za', 'a'), wmeter('zc', 'c'), wmeter('zw', 'w')], readings: [...used('za', 8), ...used('zc', 1), ...used('zw', 2)], costItems: [water({ amountCents: 110000 })],
  })
  // Y1 bis 30.09. (273 Tage) und Y2 vom 01.04. bis 30.09. (183 Tage) überschneiden sich: 74,79 € und 50,14 €, zusammen mehr
  // als das Zimmer. Für die Zeit außerhalb bleibt nichts; der Mehrbetrag von 24,93 € mindert den Vermieteranteil (#204): 75,07 €.
  const more = over([tenancy('Y1', 'z2', '2020-01-01', '2025-09-30'), tenancy('Y2', 'z2', '2025-04-01', '2025-09-30')])
  assert.deepEqual(shares(more, 'A', 'Z1', 'Y1', 'Y2'), [80000, 10000, 7479, 5014])
  assert.deepEqual(parts(more), { vacancy: 7507 })
  // Y1 bis 30.06. (181 Tage), Y2 vom 01.06. bis 15.09. (107 Tage): 49,59 € und 29,31 €, übrig 77/365 = 21,10 €. Die Zeit
  // außerhalb wären 92/365 = 25,21 €; sie bekommt nur, was übrig ist.
  const less = over([tenancy('Y1', 'z2', '2020-01-01', '2025-06-30'), tenancy('Y2', 'z2', '2025-06-01', '2025-09-15')])
  assert.deepEqual(shares(less, 'A', 'Z1', 'Y1', 'Y2'), [80000, 10000, 4959, 2931])
  assert.deepEqual(parts(less), { outsideUnit: 2110, vacancy: 10000 })
})

test('Zwischenzähler direkt an eine selbstgenutzte Wohnung: auch 1 Cent ist Eigenanteil', () => {
  // 10 € für 1.000 m³: A 400, B 500, E selbstgenutzt 99, Zwischenzähler 1 m³ = 1 Cent direkt an E. Eigenanteil 99 + 1 Cent.
  const s = house(1000, rest({ key: 'landlord', subMeters: [{ meterId: 'zs', target: { key: 'direct', unitIds: ['e'] } }] }), { units: [own('e')], meters: [wmeter('ze', 'e'), sub('zs')], readings: [...used('ze', 99), ...used('zs', 1)] }, 1000)
  assert.deepEqual(shares(s, 'A', 'B'), [400, 500])
  assert.deepEqual(parts(s), { selfUse: 100 })
})

test('Gemeinschaft nach Fläche: ein Zimmer mit Fläche 0 neben einem Zimmer mit 1 m² bekommt den eigenen Hinweis', () => {
  const s = settle({ units: [unit('w', { areaM2: 80, participates: false }), unit('z1', { areaM2: 1, parentUnitId: 'w' }), unit('z2', { areaM2: 0, parentUnitId: 'w' })], tenancies: [tenancy('Z1', 'z1'), tenancy('Z2', 'z2')], costItems: [ext({ amountCents: 8000 }, { measure: 'area', total: 1000, totalCents: 100000 })] })
  assert.deepEqual(shares(s, 'Z1', 'Z2'), [8000, 0])
  assert.deepEqual(codes(s), ['rooms.zero-area'])
})

const power = (id: string, unitId: string | null, unitName?: string) => ({ id, name: id, unitId, type: 'strom' as const, ...(unitName ? { unit: unitName } : {}) })
const commonPower = (mr: Rest) => item({ key: 'meter', meterType: 'strom', category: 'Beleuchtung/Allgemeinstrom', meterRest: mr })
test('Rest des Hauptzählers: ein Hauptzähler in MWh neben Wohnungszählern in kWh wird umgerechnet', () => {
  // Hauptzähler 1 MWh = 1.000 kWh, A 400 kWh, B 500 kWh, Rest 100 kWh nach Fläche: 1.000 €, A 450 €, B 550 €.
  const s = settle({ ...AB, meters: [power('za', 'a', 'kWh'), power('zb', 'b', 'kWh'), power('zm', null, 'MWh')], readings: [...used('za', 400), ...used('zb', 500), ...used('zm', 1)], costItems: [commonPower(rest({ key: 'area' }))] })
  assert.deepEqual(shares(s, 'A', 'B'), [45000, 55000])
  assert.ok(stepsOf(s, 'A').includes('Allgemeinverbrauch: 1.000 − 900 = 100 kWh'), stepsOf(s, 'A').join(' | '))
})

test('Rest des Hauptzählers: die Umstellung des Bezugszählers auf zwei Tarife im Zeitraum wird gemeldet', () => {
  // Hauptzähler: 0 am 31.12., am 30.06. Umstellung bei 500 (NT ab da), 1.000 am 31.12.: 1.000 kWh. A 400, B 500, Rest 100 nach Fläche.
  const s = settle({ ...AB, meters: [power('za', 'a'), power('zb', 'b'), power('zm', null)],
    readings: [...used('za', 400), ...used('zb', 500), { meterId: 'zm', date: '2024-12-31', value: 0 }, { meterId: 'zm', date: '2025-06-30', value: 500, replacement: true, lowValue: 0, oldEndValue: 500 }, { meterId: 'zm', date: '2025-12-31', value: 1000, lowValue: 200 }],
    costItems: [commonPower(rest({ key: 'area' }))] })
  assert.deepEqual(shares(s, 'A', 'B'), [45000, 55000])
  assert.match(s.notices.find((n) => n.code === 'meter.tariffs-mixed')?.text ?? '', /^„Probe“: Beim Zähler „zm“ steht der Stand NT erst seit dem 30\.06\.2025\./)
})

const at = (s: Partial<SnapshotSource>, asOf: string) => computeSettlement(snapshotOf({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s }, 2025), { asOf })
// A 400, B 500; der Hauptzähler ist erst am 01.02.2026 abgelesen (1.000 in 397 Tagen, im Zeitraum 1.000 × 365/397 = 919,395).
const lateMain = { meters: [wmeter('za', 'a'), wmeter('zb', 'b'), wmeter('zm', null)], readings: [...used('za', 400), ...used('zb', 500), { meterId: 'zm', date: '2024-12-31', value: 0 }, { meterId: 'zm', date: '2026-02-01', value: 1000 }] }
test('Verbrauch: eine künftige Ablesung des Hauptzählers wird nur gemeldet, wenn die Position nach ihm fragt', () => {
  // Alle Wohnungen haben Zähler: Der Hauptzähler verteilt nichts, kein Hinweis zur Ablesung.
  const all = at({ ...AB, ...lateMain, costItems: [water()] }, '2026-01-15')
  assert.deepEqual(shares(all, 'A', 'B'), [44444, 55556])
  assert.ok(!codes(all).includes('meter.reading-future'))
  // Eine bewohnte Wohnung C ohne Zähler: Verteilt wird am Hauptzähler, 400/919,395 = 435,07 €, 500/919,395 = 543,83 €, Rest 21,10 €.
  const one = at({ units: [...AB.units, unit('c')], tenancies: [...AB.tenancies, tenancy('C', 'c')], ...lateMain, costItems: [water()] }, '2026-01-15')
  assert.deepEqual(shares(one, 'A', 'B', 'C'), [43507, 54383, 0])
  assert.deepEqual(parts(one), { mainMeterRest: 2110 })
  assert.deepEqual(codes(one), ['meter.reading-future', 'meter.unit-without-meter'])
  assert.match(one.notices[0]?.text ?? '', /^„Probe“: Die Ablesung des Zählers „zm“ vom 01\.02\.2026 liegt in der Zukunft/)
})

test('Rest des Hauptzählers: eine künftige Ablesung des Bezugszählers wird gemeldet', () => {
  // Rest 19,395 nach Fläche je 9,6975: A 409,6975/919,395 = 445,62 €, B 554,38 €.
  const s = at({ ...AB, ...lateMain, costItems: [water({ meterRest: rest({ key: 'area' }) })] }, '2026-01-15')
  assert.deepEqual(shares(s, 'A', 'B'), [44562, 55438])
  assert.deepEqual(codes(s), ['meter.reading-future'])
  assert.match(s.notices[0]?.text ?? '', /^„Probe“: Die Ablesung des Zählers „zm“ vom 01\.02\.2026 liegt in der Zukunft/)
})

test('Rest des Hauptzählers: der Rechenweg nennt den Stand vor dem Zeitraum, auch wenn am ersten Tag abgelesen wurde', () => {
  const s = house(1000, rest({ key: 'area' }), { readings: [{ meterId: 'zm', date: '2025-01-01', value: 3 }] }, 100000)
  assert.deepEqual(shares(s, 'A', 'B'), [45000, 55000])
  assert.ok(stepsOf(s, 'A').includes('Bezugszähler: „zm“ (Stand 0 am 31.12.2024, 1.000 am 31.12.2025): 1.000'), stepsOf(s, 'A').join(' | '))
})

test('Rest des Hauptzählers: ein Zähler, der nur einen Tag abdeckt, gilt als gemessen mit Lücke', () => {
  // C ist vermietet, sein Zähler ist nur am 31.12. und am 01.01. abgelesen (1 m³). Hauptzähler 1.000, A 400, B 500: Rest 99.
  const c = { units: [unit('c')], tenancies: [tenancy('C', 'c')], meters: [wmeter('zc', 'c')], readings: [{ meterId: 'zc', date: '2024-12-31', value: 0 }, { meterId: 'zc', date: '2025-01-01', value: 1 }] }
  // Nach Fläche je 33 m³: A 433 €, B 533 €, C 34 €.
  const area = house(1000, rest({ key: 'area' }), c, 100000)
  assert.deepEqual(shares(area, 'A', 'B', 'C'), [43300, 53300, 3400])
  assert.deepEqual(codes(area), ['meter.unit-partial'])
  assert.match(area.notices[0]?.text ?? '', /der Zähler von C \(1 von 365 Tagen\)/)
  // Als Eigenanteil gewählt: alle haben einen Zähler, der Rest bleibt abziehbar beim Vermieter.
  const self = house(1000, rest({ key: 'selfUse' }), c, 100000)
  assert.deepEqual(shares(self, 'A', 'B', 'C'), [40000, 50000, 100])
  assert.deepEqual(parts(self), { mainMeterRest: 9900 })
  assert.deepEqual(codes(self), ['meter.unit-partial', 'meter.rest-not-self'])
})

test('Rest als Eigenanteil mit anderem Bezugszähler: zwei selbstgenutzte Einheiten mit Zähler, der nicht dahinter hängt, werden in der Mehrzahl genannt', () => {
  const s = settle({
    units: [unit('a', { areaM2: 40 }), own('s1'), own('s2')], tenancies: [tenancy('A', 'a')],
    meters: [wmeter('za', 'a'), wmeter('z1', 's1'), wmeter('z2', 's2'), wmeter('ref', null, { scope: 'common' as const })],
    readings: [...used('za', 400), ...used('z1', 300), ...used('z2', 100), ...used('ref', 1000)],
    costItems: [water({ meterRest: rest({ referenceMeterId: 'ref', behindMeterIds: ['za'], key: 'selfUse' }) })],
  })
  assert.equal(shareOf(s, 'A'), 40000)
  assert.deepEqual(parts(s), { mainMeterRest: 60000 })
  assert.ok(s.notices.some((n) => n.code === 'meter.unit-without-meter' && /S1 und S2 haben einen Zähler „Kaltwasser“, der nicht hinter dem Bezugszähler hängt/.test(n.text)), s.notices.map((n) => n.text).join(' | '))
})

const oneDay = (meterId: string) => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-01-01', value: 1 }]
test('Rest des Hauptzählers: auch der Zähler einer Wohnung mit Zimmern und ein Zähler, der nicht hinter dem Bezug hängt, zählen mit einem abgedeckten Tag', () => {
  // Zähler der Wohnung W nur einen Tag abgelesen (1 m³): beide Zimmer gelten als gemessen mit Lücke. Hauptzähler 1.000, A 400,
  // Rest 599 nach Fläche (A 50, Z1 und Z2 je 20 von 90 m²): A 400 + 332,78 = 732,78 €, die Zimmer je 0,5 + 133,11 = 133,61 €.
  const flatDay = settle({ units: [unit('a'), unit('w', { areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'w' }), unit('z2', { areaM2: 20, parentUnitId: 'w' })], tenancies: [tenancy('A', 'a'), tenancy('Z1', 'z1'), tenancy('Z2', 'z2')],
    meters: [wmeter('za', 'a'), wmeter('zw', 'w'), wmeter('zm', null)], readings: [...used('za', 400), ...oneDay('zw'), ...used('zm', 1000)], costItems: [water({ meterRest: rest({ key: 'area' }) })] })
  assert.deepEqual(shares(flatDay, 'A', 'Z1', 'Z2'), [73278, 13361, 13361])
  assert.match(flatDay.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /der Zähler von Z1 in der Wohnung W \(1 von 365 Tagen\) und Z2 in der Wohnung W \(1 von 365 Tagen\)/)
  // Anderer Bezugszähler mit A dahinter; C hat einen eigenen Zähler mit einem Tag, der nicht dahinter hängt: genannt als
  // „hat einen Zähler, der nicht hinter dem Bezugszähler hängt“, nicht als Einheit ohne Zähler. Rest 600 € beim Vermieter.
  const notBehind = settle({ units: [unit('a', { areaM2: 40 }), unit('c')], tenancies: [tenancy('A', 'a'), tenancy('C', 'c')], meters: [wmeter('za', 'a'), wmeter('zc', 'c'), wmeter('ref', null, { scope: 'common' as const })], readings: [...used('za', 400), ...oneDay('zc'), ...used('ref', 1000)],
    costItems: [water({ meterRest: rest({ referenceMeterId: 'ref', behindMeterIds: ['za'], key: 'selfUse' }) })] })
  assert.deepEqual(shares(notBehind, 'A', 'C'), [40000, 0])
  assert.deepEqual(parts(notBehind), { mainMeterRest: 60000 })
  assert.match(notBehind.notices.find((n) => n.code === 'meter.unit-without-meter')?.text ?? '', /^„Probe“: C hat einen Zähler „Kaltwasser“, der nicht hinter dem Bezugszähler hängt/)
})

test('Rest des Hauptzählers: eine unbekannte Einheit zählt erst, wenn der Zähler abgelesen ist', () => {
  const pw = (readings: { meterId: string, date: string, value: number }[]) => settle({ units: [...AB.units, unit('c')], tenancies: [...AB.tenancies, tenancy('C', 'c')],
    meters: [power('za', 'a', 'kWh'), power('zb', 'b', 'kWh'), power('zc', 'c', 'Ampere'), power('zm', null, 'kWh')], readings: [...used('za', 400), ...used('zb', 500), ...used('zm', 1000), ...readings], costItems: [commonPower(rest({ key: 'area' }))] })
  // Ohne Ablesung ist C eine Einheit ohne Zähler; von der Einheit „Ampere“ ist keine Rede.
  assert.deepEqual(codes(pw([])), ['meter.rest-mixed'])
  // Mit einem abgedeckten Tag (1) zählt der Zähler, und die unbekannte Einheit wird gemeldet. Rest 99 nach Fläche je 33: 433 €, 533 €, 34 €.
  const read = pw(oneDay('zc'))
  assert.deepEqual(shares(read, 'A', 'B', 'C'), [43300, 53300, 3400])
  assert.deepEqual(codes(read), ['meter.unit-unknown', 'meter.unit-partial'])
})

// ---------- Hinweise des Schlüssels nach Geräten ----------
const commonDevice = (installedOn: string, removedOn: string | null = null) => ({ id: `e-haus-${installedOn}`, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', unitId: null, quantity: 2, installedOn, removedOn, ownership: null, responsible: null })
const deviceCodes = (s: ComputedSettlement) => codes(s).filter((c) => c.startsWith('devices.'))

test('Geräte im Gemeinschaftsbereich werden genannt, wenn sie an einem Tag des Zeitraums eingebaut sind', () => {
  const of = (d: ReturnType<typeof commonDevice>) => deviceCodes(settle({ ...AB, costItems: [dev()] }, [device('a'), device('b'), d]))
  assert.deepEqual(of(commonDevice('2025-12-31')), ['devices.common', 'devices.key-unconfirmed'])
  assert.deepEqual(of(commonDevice('2018', '2025-01-01')), ['devices.common', 'devices.key-unconfirmed'])
  assert.deepEqual(of(commonDevice('2026-01-01')), ['devices.key-unconfirmed'])
  assert.deepEqual(of(commonDevice('2018', '2024-12-31')), ['devices.key-unconfirmed'])
})

test('Geräte: Ausbau und Einbau im selben Monat ohne Tag werden im Januar und im Dezember des Zeitraums gemeldet, davor nicht', () => {
  // 365 €, A und B je ein Gerät; in A wird im genannten Monat getauscht, ohne Tag: In dem Monat zählen beide Geräte.
  // Januar oder Dezember (31 Tage): A 365 + 31 = 396, B 365 von 761 Gerätetagen: 189,93 € und 175,07 €.
  const swap = (month: string) => settle({ ...AB, costItems: [dev()] }, [device('b'), { ...device('a', 1, '2018', month), id: 'alt' }, { ...device('a', 1, month), id: 'neu' }])
  for (const month of ['2025-01', '2025-12']) {
    const s = swap(month)
    assert.deepEqual(shares(s, 'A', 'B'), [18993, 17507], month)
    assert.deepEqual(deviceCodes(s), ['devices.date-imprecise', 'devices.key-unconfirmed'], month)
  }
  // Ein Tausch im Dezember davor berührt den Zeitraum nicht: je 182,50 €, kein Hinweis zum Datum.
  const before = swap('2024-12')
  assert.deepEqual(shares(before, 'A', 'B'), [18250, 18250])
  assert.deepEqual(deviceCodes(before), ['devices.key-unconfirmed'])
})

test('Geräte: auch eine Lücke von 1 Cent wird gemeldet, und ein Kürzungsbetrag von 1 Cent wird genannt', () => {
  // 2 Cent, Lücke Januar bis Juni (181/365 = 0,99 Cent, gerundet 1 Cent).
  const gap = settle({ units: [unit('a'), unit('b', late('2025-07-01'))], tenancies: [tenancy('A', 'a'), tenancy('B', 'b', '2025-07-01')], costItems: [dev({ amountCents: 2 })] }, [device('a', 1, '2025-07-01'), device('b')])
  assert.deepEqual(parts(gap), { noDevices: 1 })
  assert.match(gap.notices.find((n) => n.code === 'devices.gap')?.text ?? '', /Den Teil dieser Zeit, 0,01 €, trägt der Vermieter/)
  // 14,58 €, das Gerät in A ab 02.01.: A 364, B 365 von 729 Gerätetagen, 7,28 € und 7,30 €; nach Fläche je 7,29 €: B könnte 1 Cent kürzen.
  const cut = settle({ ...AB, costItems: [dev({ amountCents: 1458 })] }, [device('a', 1, '2025-01-02'), device('b')])
  assert.deepEqual(shares(cut, 'A', 'B'), [728, 730])
  assert.match(cut.notices.find((n) => n.code === 'devices.key-unconfirmed')?.text ?? '', /Nach Fläche trüge weniger: B \(B\) 7,29 € statt 7,30 €, kürzbar 0,01 €\. Zusammen kürzbar: 0,01 €\./)
})

// ---------- Vorwegabzug: Ränder des Plans ----------

test('Vorwegabzug: bleibt 1 Cent für die übrigen Einheiten und nimmt keine teil, wird nicht verteilt', () => {
  const s = settle({ units: [shop('g')], tenancies: [tenancy('G', 'g')], costItems: [item({ key: 'area', amountCents: 10000, commercialShare: { mode: 'amount', amountCents: 9999 } })] })
  assert.deepEqual(parts(s), { noBasis: 10000 })
  assert.deepEqual(codes(s), ['commercial-share.no-rest'])
})

test('Abzug des Betriebsstroms bei festem Vorwegabzug: eine Stromrechnung über 0 € gibt nichts vorweg, eine über 1 Cent alles', () => {
  const of = (amountCents: number) => settle({ units: [shop('g'), unit('a'), unit('b')], tenancies: [tenancy('G', 'g'), tenancy('A', 'a'), tenancy('B', 'b')], costItems: [
    item({ id: 'strom', key: 'area', category: 'Beleuchtung/Allgemeinstrom', description: 'Allgemeinstrom', amountCents, commercialShare: { mode: 'amount', amountCents: 25000 } }),
    item({ key: 'area', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -20000, operatingPower: 'deduction', operatingPowerGeneralId: 'strom' })] })
  // Rechnung 0 €: Vom festen Betrag geht nichts vorweg, der Abzug von 200 € geht je zur Hälfte an die Wohnungen.
  assert.deepEqual(shares(of(0), 'G', 'A', 'B'), [undefined, -10000, -10000])
  // Rechnung 1 Cent: Der feste Betrag ist auf 1 Cent begrenzt, das ist die ganze Rechnung; der Abzug folgt im selben Verhältnis ganz dem Gewerbe.
  assert.deepEqual(shares(of(1), 'G', 'A', 'B'), [-20000, undefined, undefined])
})

test('Kosten nur für Gewerbe nach vereinbarten Anteilen: 1 % wird verteilt, 0 % ist keine beteiligte Einheit', () => {
  const of = (pct: number) => settle({ units: [shop('g'), unit('a')], tenancies: [tenancy('G', 'g'), tenancy('A', 'a')], costItems: [item({ key: 'custom', category: 'Sonstige, nur Gewerbe laut Vertrag', customShares: { g: pct } })] })
  assert.equal(shareOf(of(1), 'G'), 1000)
  assert.deepEqual(parts(of(1)), { customRest: 99000 })
  assert.deepEqual(parts(of(0)), { noBasis: 100000 })
  assert.deepEqual(codes(of(0)), ['gewerbe.only-no-unit'])
})
